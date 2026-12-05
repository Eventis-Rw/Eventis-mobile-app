/**
 * Collaborative, copy-paste-free Group Lists for Eventis Chats.
 *
 * Architecture:
 * - Creating a list sends one structured `[[EVENTIS_LIST:...]]` message.
 * - Any member adding their name, updating an amount, toggling Paid/Pending,
 *   or removing an entry sends a compact `[[EVENTIS_LIST_OP:...]]` operation
 *   message referencing `listId`.
 * - Clients deterministically fold all ops chronologically into the live list
 *   state (CRDT-style last-write-wins per entry), so concurrent edits from
 *   multiple group members NEVER overwrite each other and require zero new
 *   backend tables.
 */

export type ChatListMode = "contribution" | "attendance" | "checklist";

export type ChatListEntryStatus = "paid" | "pending" | "declined";

export type ChatListEntry = {
  id: string;
  name: string;
  avatarUrl?: string;
  amount?: number;
  status: ChatListEntryStatus;
  note?: string;
  userId?: string;
  addedById?: string;
  updatedAt: string;
  updatedByName?: string;
};

export type ChatListDefinition = {
  id: string;
  title: string;
  mode: ChatListMode;
  currency: string;
  targetAmount?: number;
  suggestedAmount?: number;
  description?: string;
  createdById?: string;
  createdByName?: string;
  createdAt: string;
  initialEntries?: Array<{
    id: string;
    name: string;
    avatarUrl?: string;
    amount?: number;
    status: ChatListEntryStatus;
    note?: string;
    userId?: string;
  }>;
};

export type ChatListOp = {
  listId: string;
  op: "upsert" | "status" | "remove";
  entryId: string;
  name?: string;
  avatarUrl?: string;
  amount?: number;
  status?: ChatListEntryStatus;
  note?: string;
  userId?: string;
  actorName?: string;
};

export type ResolvedChatList = ChatListDefinition & {
  messageId: string;
  /** "api" when stored in dedicated backend ChatList tables; "message" when using message-op fallback. */
  source?: "api" | "message";
  entries: ChatListEntry[];
  paidCount: number;
  pendingCount: number;
  declinedCount: number;
  totalCollected: number;
  totalPledged: number;
  remainingBalance: number;
  progressPercent: number;
  lastUpdatedAt: string;
  lastActivityLabel?: string;
};

export type CreateChatListInput = {
  title: string;
  currency?: string;
  targetAmount?: number;
  includeSelf?: boolean;
  selfName?: string;
  selfUserId?: string;
  selfAvatarUrl?: string;
  selfAmount?: number;
  selfStatus?: ChatListEntryStatus;
};

export type UpsertChatListEntryInput = {
  entryId?: string;
  name?: string;
  userId?: string;
  avatarUrl?: string;
  amount?: number;
  status: ChatListEntryStatus;
  note?: string;
  actorName?: string;
};

export type UpdateChatListEntryInput = {
  amount?: number;
  status?: ChatListEntryStatus;
  note?: string;
  actorName?: string;
};

export type ApiChatListEntryPayload = {
  id: string;
  userId?: string | null;
  name?: string | null;
  displayName?: string | null;
  avatarUrl?: string | null;
  amount?: number | null;
  status?: string | null;
  note?: string | null;
  updatedAt?: string | null;
};

export type ApiChatListPayload = {
  id: string;
  title: string;
  mode?: string | null;
  currency?: string | null;
  targetAmount?: number | null;
  suggestedAmount?: number | null;
  description?: string | null;
  createdById?: string | null;
  createdByName?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  totalCollected?: number | null;
  totalPledged?: number | null;
  remainingBalance?: number | null;
  paidCount?: number | null;
  pendingCount?: number | null;
  entries?: ApiChatListEntryPayload[] | null;
};

export type MinimalListMessage = {
  id: string;
  text: string;
  sentAt: string;
  senderId?: string;
  senderName?: string;
  senderAvatarUrl?: string;
  direction?: "incoming" | "outgoing";
  deleted?: boolean;
  list?: ResolvedChatList;
};

const LIST_TAG_REGEX = /\r?\n?\[\[EVENTIS_LIST:([A-Za-z0-9_+/=-]+)\]\]/;
const LIST_OP_TAG_REGEX = /\r?\n?\[\[EVENTIS_LIST_OP:([A-Za-z0-9_+/=-]+)\]\]/;

const B64_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function encodeUtf8Base64Url(input: string): string {
  const bytes = encodeURIComponent(input).replace(/%([0-9A-F]{2})/g, (_, p1) =>
    String.fromCharCode(parseInt(p1, 16)),
  );
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes.charCodeAt(i);
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes.charCodeAt(i + 1) : 0;
    const b2 = has2 ? bytes.charCodeAt(i + 2) : 0;
    out += B64_CHARS[b0 >> 2];
    out += B64_CHARS[((b0 & 3) << 4) | (b1 >> 4)];
    if (has1) out += B64_CHARS[((b1 & 15) << 2) | (b2 >> 6)];
    if (has2) out += B64_CHARS[b2 & 63];
  }
  return out;
}

function decodeUtf8Base64Url(encoded: string): string | null {
  try {
    const clean = encoded
      .replace(/=+$/g, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
    let binary = "";
    for (let i = 0; i < clean.length; i += 4) {
      const c0 = B64_CHARS.indexOf(clean[i]);
      const c1 = B64_CHARS.indexOf(clean[i + 1]);
      if (c0 < 0 || c1 < 0) return null;
      const c2 = i + 2 < clean.length ? B64_CHARS.indexOf(clean[i + 2]) : -1;
      const c3 = i + 3 < clean.length ? B64_CHARS.indexOf(clean[i + 3]) : -1;
      binary += String.fromCharCode((c0 << 2) | (c1 >> 4));
      if (c2 >= 0) binary += String.fromCharCode(((c1 & 15) << 4) | (c2 >> 2));
      if (c3 >= 0) binary += String.fromCharCode(((c2 & 3) << 6) | c3);
    }
    const percentEncoded = Array.from(binary)
      .map((ch) => `%${ch.charCodeAt(0).toString(16).padStart(2, "0")}`)
      .join("");
    return decodeURIComponent(percentEncoded);
  } catch {
    return null;
  }
}

export function createListId(): string {
  return `lst_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createListEntryId(): string {
  return `ent_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function formatListAmount(amount: number | undefined, currency = "RWF"): string {
  if (amount === undefined || !Number.isFinite(amount) || amount <= 0) return "";
  const rounded = Math.round(amount);
  const formatted = rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const code = (currency || "RWF").toUpperCase();
  if (code === "USD") return `$${formatted}`;
  if (code === "EUR") return `€${formatted}`;
  return `${formatted} ${code}`;
}

export function statusLabelForMode(
  mode: ChatListMode,
  status: ChatListEntryStatus,
): string {
  if (mode === "attendance") {
    if (status === "paid") return "Going";
    if (status === "declined") return "Can't go";
    return "Maybe";
  }
  if (mode === "checklist") {
    if (status === "paid") return "Done";
    if (status === "declined") return "Skipped";
    return "Pending";
  }
  if (status === "paid") return "Paid";
  if (status === "declined") return "Not going";
  return "Pending";
}

export function modeLabel(mode: ChatListMode): string {
  if (mode === "attendance") return "RSVP List";
  if (mode === "checklist") return "Checklist";
  return "Contribution";
}

export function nextToggleStatus(
  current: ChatListEntryStatus,
): ChatListEntryStatus {
  return current === "paid" ? "pending" : "paid";
}

function sanitizeAmount(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return Math.round(value);
}

function sanitizeMode(raw: unknown): ChatListMode {
  if (raw === "attendance" || raw === "checklist") return raw;
  return "contribution";
}

function sanitizeStatus(raw: unknown): ChatListEntryStatus {
  const normalized = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (normalized === "paid") return "paid";
  if (normalized === "declined") return "declined";
  return "pending";
}

function statusRank(status: ChatListEntryStatus): number {
  return status === "paid" ? 0 : status === "pending" ? 1 : 2;
}

/**
 * Maps a dedicated backend `ApiChatListPayload` (from REST or `chat:list:updated` Socket.IO)
 * into the normalized `ResolvedChatList` shape used by `ChatListCard` and `ChatListSheetModal`.
 */
export function mapApiChatList(
  raw: ApiChatListPayload,
  messageId: string,
  resolveAvatar?: (url?: string | null) => string,
): ResolvedChatList {
  const mode = sanitizeMode(raw.mode?.toLowerCase?.());
  const currency = (raw.currency || "RWF").trim().toUpperCase() || "RWF";
  const targetAmount = sanitizeAmount(raw.targetAmount ?? undefined);
  const suggestedAmount = sanitizeAmount(raw.suggestedAmount ?? undefined);

  const rawEntries = Array.isArray(raw.entries) ? raw.entries : [];
  const mappedEntries: ChatListEntry[] = rawEntries
    .map((entry) => {
      const resolvedAvatar = entry.avatarUrl
        ? resolveAvatar
          ? resolveAvatar(entry.avatarUrl)
          : entry.avatarUrl
        : undefined;
      return {
        id: entry.id,
        name: (entry.name || entry.displayName || "Member").trim() || "Member",
        avatarUrl: resolvedAvatar || undefined,
        amount: sanitizeAmount(entry.amount ?? undefined),
        status: sanitizeStatus(entry.status),
        note: entry.note?.trim() || undefined,
        userId: entry.userId || undefined,
        updatedAt: entry.updatedAt || raw.updatedAt || raw.createdAt || new Date().toISOString(),
      };
    })
    .sort((a, b) => statusRank(a.status) - statusRank(b.status));

  let paidCount = 0;
  let pendingCount = 0;
  let declinedCount = 0;
  let totalCollected = 0;
  let totalPledged = 0;

  for (const entry of mappedEntries) {
    const amt = entry.amount && entry.amount > 0 ? entry.amount : 0;
    if (entry.status === "paid") {
      paidCount += 1;
      totalCollected += amt;
      totalPledged += amt;
    } else if (entry.status === "declined") {
      declinedCount += 1;
    } else {
      pendingCount += 1;
      totalPledged += amt;
    }
  }

  const finalCollected =
    typeof raw.totalCollected === "number" && Number.isFinite(raw.totalCollected)
      ? Math.max(0, Math.round(raw.totalCollected))
      : totalCollected;
  const finalPledged =
    typeof raw.totalPledged === "number" && Number.isFinite(raw.totalPledged)
      ? Math.max(0, Math.round(raw.totalPledged))
      : totalPledged;
  const finalRemaining =
    typeof raw.remainingBalance === "number" && Number.isFinite(raw.remainingBalance)
      ? Math.max(0, Math.round(raw.remainingBalance))
      : mode === "contribution"
        ? targetAmount && targetAmount > 0
          ? Math.max(0, targetAmount - finalCollected)
          : Math.max(0, finalPledged - finalCollected)
        : 0;

  let progressPercent = 0;
  if (mode === "contribution" && targetAmount && targetAmount > 0) {
    progressPercent = Math.min(100, Math.round((finalCollected / targetAmount) * 100));
  } else if (mode === "contribution" && finalPledged > 0) {
    progressPercent = Math.min(100, Math.round((finalCollected / finalPledged) * 100));
  } else if (mappedEntries.length > 0) {
    const activeTotal = paidCount + pendingCount;
    progressPercent = activeTotal > 0 ? Math.round((paidCount / activeTotal) * 100) : 0;
  }

  return {
    id: raw.id,
    messageId,
    source: "api",
    title: (raw.title || "Contribution List").trim(),
    mode,
    currency,
    targetAmount,
    suggestedAmount,
    description: raw.description?.trim() || undefined,
    createdById: raw.createdById || undefined,
    createdByName: raw.createdByName?.trim() || undefined,
    createdAt: raw.createdAt || new Date().toISOString(),
    entries: mappedEntries,
    paidCount:
      typeof raw.paidCount === "number" && Number.isFinite(raw.paidCount)
        ? raw.paidCount
        : paidCount,
    pendingCount:
      typeof raw.pendingCount === "number" && Number.isFinite(raw.pendingCount)
        ? raw.pendingCount
        : pendingCount,
    declinedCount,
    totalCollected: finalCollected,
    totalPledged: finalPledged,
    remainingBalance: finalRemaining,
    progressPercent,
    lastUpdatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
  };
}

/** Encodes a new shared list into standard chat message content. */
export function encodeChatListMessage(def: Omit<ChatListDefinition, "createdAt">): string {
  const compact: Record<string, unknown> = {
    id: def.id,
    t: def.title.trim().slice(0, 100),
    m: def.mode,
    c: (def.currency || "RWF").toUpperCase().slice(0, 6),
  };
  if (def.targetAmount && def.targetAmount > 0) compact.g = Math.round(def.targetAmount);
  if (def.suggestedAmount && def.suggestedAmount > 0) compact.p = Math.round(def.suggestedAmount);
  if (def.description?.trim()) compact.d = def.description.trim().slice(0, 180);
  if (def.createdByName?.trim()) compact.cb = def.createdByName.trim().slice(0, 50);
  if (def.initialEntries?.length) {
    compact.e = def.initialEntries.slice(0, 20).map((entry) => {
      const item: Record<string, unknown> = {
        i: entry.id,
        n: entry.name.trim().slice(0, 60),
        s: entry.status,
      };
      if (entry.amount && entry.amount > 0) item.a = Math.round(entry.amount);
      if (entry.note?.trim()) item.o = entry.note.trim().slice(0, 60);
      if (entry.userId) item.u = entry.userId;
      if (entry.avatarUrl?.trim()) item.av = entry.avatarUrl.trim().slice(0, 300);
      return item;
    });
  }
  const encoded = encodeUtf8Base64Url(JSON.stringify(compact));
  const summary = `📋 ${def.title.trim()} · ${modeLabel(def.mode)}`;
  return `${summary}\n[[EVENTIS_LIST:${encoded}]]`;
}

/** Encodes a single collaborative list operation (add/update/status/remove) into chat message content. */
export function encodeChatListOp(
  op: ChatListOp,
  context?: { listTitle?: string; mode?: ChatListMode; currency?: string },
): string {
  const mode = context?.mode ?? "contribution";
  const currency = context?.currency ?? "RWF";
  const compact: Record<string, unknown> = {
    l: op.listId,
    op: op.op,
    e: op.entryId,
  };
  if (op.name?.trim()) compact.n = op.name.trim().slice(0, 60);
  if (op.amount !== undefined && op.amount >= 0) compact.a = Math.round(op.amount);
  if (op.status) compact.s = op.status;
  if (op.note !== undefined) compact.o = op.note.trim().slice(0, 60);
  if (op.userId) compact.u = op.userId;
  if (op.avatarUrl?.trim()) compact.av = op.avatarUrl.trim().slice(0, 300);
  if (op.actorName?.trim()) compact.an = op.actorName.trim().slice(0, 50);

  const encoded = encodeUtf8Base64Url(JSON.stringify(compact));
  const actor = op.name?.trim() || op.actorName?.trim() || "Someone";
  const listSuffix = context?.listTitle ? ` (${context.listTitle})` : "";

  let preview = `📋 ${actor} updated list${listSuffix}`;
  if (op.op === "remove") {
    preview = `📋 Removed ${actor} from list${listSuffix}`;
  } else if (op.op === "status" && op.status) {
    const label = statusLabelForMode(mode, op.status);
    const amountBit =
      mode === "contribution" && op.amount && op.amount > 0
        ? ` · ${formatListAmount(op.amount, currency)}`
        : "";
    preview = `${op.status === "paid" ? "✅" : "⏳"} ${actor} marked ${label}${amountBit}${listSuffix}`;
  } else if (op.op === "upsert") {
    const label = op.status ? statusLabelForMode(mode, op.status) : "";
    const amountBit =
      mode === "contribution" && op.amount && op.amount > 0
        ? ` · ${formatListAmount(op.amount, currency)}`
        : "";
    const statusBit = label ? ` (${label})` : "";
    preview = `📋 ${actor}${amountBit}${statusBit}${listSuffix}`;
  }
  return `${preview}\n[[EVENTIS_LIST_OP:${encoded}]]`;
}

export function parseChatListMessage(
  raw: string | null | undefined,
  fallbackMeta?: { sentAt?: string; senderId?: string; senderName?: string },
): ChatListDefinition | null {
  if (!raw) return null;
  const match = LIST_TAG_REGEX.exec(raw);
  if (!match) return null;
  const decoded = decodeUtf8Base64Url(match[1]);
  if (!decoded) return null;
  try {
    const parsed = JSON.parse(decoded) as Record<string, any>;
    if (!parsed || typeof parsed.id !== "string" || typeof parsed.t !== "string") {
      return null;
    }
    const rawEntries = Array.isArray(parsed.e) ? parsed.e : [];
    const initialEntries = rawEntries
      .filter((item: any) => item && typeof item.i === "string" && typeof item.n === "string")
      .map((item: any) => ({
        id: item.i as string,
        name: String(item.n).trim(),
        amount: sanitizeAmount(item.a),
        status: sanitizeStatus(item.s),
        note: typeof item.o === "string" && item.o.trim() ? item.o.trim() : undefined,
        userId: typeof item.u === "string" ? item.u : undefined,
        avatarUrl: typeof item.av === "string" && item.av.trim() ? item.av.trim() : undefined,
      }));
    return {
      id: parsed.id,
      title: parsed.t.trim() || "Group List",
      mode: sanitizeMode(parsed.m),
      currency: typeof parsed.c === "string" && parsed.c.trim() ? parsed.c.trim().toUpperCase() : "RWF",
      targetAmount: sanitizeAmount(parsed.g),
      suggestedAmount: sanitizeAmount(parsed.p),
      description: typeof parsed.d === "string" && parsed.d.trim() ? parsed.d.trim() : undefined,
      createdById: fallbackMeta?.senderId,
      createdByName:
        (typeof parsed.cb === "string" && parsed.cb.trim()) ||
        fallbackMeta?.senderName,
      createdAt: fallbackMeta?.sentAt || new Date().toISOString(),
      initialEntries,
    };
  } catch {
    return null;
  }
}

export function parseChatListOp(raw: string | null | undefined): ChatListOp | null {
  if (!raw) return null;
  const match = LIST_OP_TAG_REGEX.exec(raw);
  if (!match) return null;
  const decoded = decodeUtf8Base64Url(match[1]);
  if (!decoded) return null;
  try {
    const parsed = JSON.parse(decoded) as Record<string, any>;
    if (
      !parsed ||
      typeof parsed.l !== "string" ||
      typeof parsed.e !== "string" ||
      (parsed.op !== "upsert" && parsed.op !== "status" && parsed.op !== "remove")
    ) {
      return null;
    }
    return {
      listId: parsed.l,
      op: parsed.op,
      entryId: parsed.e,
      name: typeof parsed.n === "string" ? parsed.n.trim() : undefined,
      amount: parsed.a === undefined ? undefined : sanitizeAmount(parsed.a),
      status: parsed.s ? sanitizeStatus(parsed.s) : undefined,
      note: typeof parsed.o === "string" ? parsed.o.trim() : undefined,
      userId: typeof parsed.u === "string" ? parsed.u : undefined,
      avatarUrl: typeof parsed.av === "string" && parsed.av.trim() ? parsed.av.trim() : undefined,
      actorName: typeof parsed.an === "string" ? parsed.an.trim() : undefined,
    };
  } catch {
    return null;
  }
}

export function isChatListOpMessage(raw: string | null | undefined): boolean {
  return Boolean(raw && LIST_OP_TAG_REGEX.test(raw));
}

export function isChatListMessage(raw: string | null | undefined): boolean {
  return Boolean(raw && LIST_TAG_REGEX.test(raw));
}

/** Strips hidden EVENTIS_LIST / EVENTIS_LIST_OP tags for clean conversation & notification previews. */
export function stripChatListTags(raw: string | null | undefined): string {
  if (!raw) return "";
  if (LIST_TAG_REGEX.test(raw)) {
    const clean = raw.replace(LIST_TAG_REGEX, "").trim();
    return clean || "📋 Group list";
  }
  if (LIST_OP_TAG_REGEX.test(raw)) {
    const clean = raw.replace(LIST_OP_TAG_REGEX, "").trim();
    return clean || "📋 List updated";
  }
  return raw;
}

/**
 * Deterministically folds all `EVENTIS_LIST` creations and `EVENTIS_LIST_OP` updates
 * across a conversation's message history into live, merged `ResolvedChatList` objects.
 * Accepts messages in any order (newest-first or oldest-first).
 */
export function resolveChatLists<T extends MinimalListMessage>(
  messages: T[],
): {
  listsByMessageId: Record<string, ResolvedChatList>;
  listsById: Record<string, ResolvedChatList>;
  latestActiveList: ResolvedChatList | null;
  visibleMessages: T[];
} {
  // Sort chronologically (oldest -> newest) so ops replay cleanly in order.
  const chronological = [...messages].sort((a, b) => {
    const diff = Date.parse(a.sentAt) - Date.parse(b.sentAt);
    return Number.isNaN(diff) ? 0 : diff;
  });

  type MutableState = {
    def: ChatListDefinition;
    messageId: string;
    entries: Map<string, ChatListEntry>;
    order: string[];
    lastUpdatedAt: string;
    lastActivityLabel?: string;
  };

  const stateByListId = new Map<string, MutableState>();
  const apiLists: ResolvedChatList[] = [];
  const hiddenOpIds = new Set<string>();

  for (const msg of chronological) {
    if (msg.deleted) continue;

    // 1. Dedicated backend-hydrated list (source === "api") takes priority directly.
    if (msg.list) {
      apiLists.push({
        ...msg.list,
        messageId: msg.id,
        source: "api",
      });
      continue;
    }

    const listDef = parseChatListMessage(msg.text, {
      sentAt: msg.sentAt,
      senderId: msg.senderId,
      senderName: msg.senderName,
    });
    if (listDef) {
      const entries = new Map<string, ChatListEntry>();
      const order: string[] = [];
      for (const init of listDef.initialEntries ?? []) {
        entries.set(init.id, {
          id: init.id,
          name: init.name,
          avatarUrl:
            init.avatarUrl ||
            (init.userId && init.userId === msg.senderId
              ? msg.senderAvatarUrl
              : undefined),
          amount: init.amount,
          status: init.status,
          note: init.note,
          userId: init.userId,
          addedById: msg.senderId,
          updatedAt: msg.sentAt,
          updatedByName: listDef.createdByName,
        });
        order.push(init.id);
      }
      stateByListId.set(listDef.id, {
        def: listDef,
        messageId: msg.id,
        entries,
        order,
        lastUpdatedAt: msg.sentAt,
      });
      continue;
    }

    const op = parseChatListOp(msg.text);
    if (op) {
      hiddenOpIds.add(msg.id);
      const state = stateByListId.get(op.listId);
      if (!state) continue;

      const actorName = op.actorName || msg.senderName || "Member";
      if (op.op === "remove") {
        const existing = state.entries.get(op.entryId);
        state.entries.delete(op.entryId);
        state.order = state.order.filter((eid) => eid !== op.entryId);
        state.lastUpdatedAt = msg.sentAt;
        if (existing) {
          state.lastActivityLabel = `${actorName} removed ${existing.name}`;
        }
      } else if (op.op === "status") {
        const existing = state.entries.get(op.entryId);
        if (existing && op.status) {
          const nextAmount =
            op.amount !== undefined ? op.amount : existing.amount;
          state.entries.set(op.entryId, {
            ...existing,
            status: op.status,
            amount: nextAmount,
            updatedAt: msg.sentAt,
            updatedByName: actorName,
          });
          state.lastUpdatedAt = msg.sentAt;
          const lbl = statusLabelForMode(state.def.mode, op.status);
          const amtText =
            state.def.mode === "contribution" && nextAmount && nextAmount > 0
              ? ` · ${formatListAmount(nextAmount, state.def.currency)}`
              : "";
          state.lastActivityLabel = `${existing.name} marked ${lbl}${amtText}`;
        }
      } else if (op.op === "upsert") {
        const existing = state.entries.get(op.entryId);
        const name = op.name || existing?.name || actorName;
        const status = op.status ?? existing?.status ?? "pending";
        const amount = op.amount !== undefined ? op.amount : existing?.amount;
        const note = op.note !== undefined ? (op.note || undefined) : existing?.note;
        const nextEntry: ChatListEntry = {
          id: op.entryId,
          name,
          avatarUrl:
            op.avatarUrl ??
            existing?.avatarUrl ??
            ((op.userId ?? existing?.userId ?? msg.senderId) === msg.senderId
              ? msg.senderAvatarUrl
              : undefined),
          amount,
          status,
          note,
          userId: op.userId ?? existing?.userId ?? msg.senderId,
          addedById: existing?.addedById ?? msg.senderId,
          updatedAt: msg.sentAt,
          updatedByName: actorName,
        };
        if (!existing) state.order.push(op.entryId);
        state.entries.set(op.entryId, nextEntry);
        state.lastUpdatedAt = msg.sentAt;
        const lbl = statusLabelForMode(state.def.mode, status);
        const amtText =
          state.def.mode === "contribution" && amount && amount > 0
            ? ` · ${formatListAmount(amount, state.def.currency)}`
            : "";
        state.lastActivityLabel = existing
          ? `${name} updated (${lbl}${amtText})`
          : `${name} joined${amtText}`;
      }
    }
  }

  const listsByMessageId: Record<string, ResolvedChatList> = {};
  const listsById: Record<string, ResolvedChatList> = {};
  let latestActiveList: ResolvedChatList | null = null;
  let latestTs = -Infinity;

  for (const apiList of apiLists) {
    listsByMessageId[apiList.messageId] = apiList;
    listsById[apiList.id] = apiList;
    const ts = Date.parse(apiList.lastUpdatedAt) || 0;
    if (ts >= latestTs) {
      latestTs = ts;
      latestActiveList = apiList;
    }
  }

  for (const state of stateByListId.values()) {
    const ordered = state.order
      .map((eid) => state.entries.get(eid))
      .filter((e): e is ChatListEntry => Boolean(e));

    // Display paid members first, followed by pending members (preserving relative order within each group).
    const entries = [...ordered].sort(
      (a, b) => statusRank(a.status) - statusRank(b.status),
    );

    let paidCount = 0;
    let pendingCount = 0;
    let declinedCount = 0;
    let totalCollected = 0;
    let totalPledged = 0;

    for (const entry of entries) {
      const amt = entry.amount && entry.amount > 0 ? entry.amount : 0;
      if (entry.status === "paid") {
        paidCount += 1;
        totalCollected += amt;
        totalPledged += amt;
      } else if (entry.status === "declined") {
        declinedCount += 1;
      } else {
        pendingCount += 1;
        totalPledged += amt;
      }
    }

    const remainingBalance =
      state.def.mode === "contribution"
        ? state.def.targetAmount && state.def.targetAmount > 0
          ? Math.max(0, state.def.targetAmount - totalCollected)
          : Math.max(0, totalPledged - totalCollected)
        : 0;

    let progressPercent = 0;
    if (state.def.mode === "contribution" && state.def.targetAmount && state.def.targetAmount > 0) {
      progressPercent = Math.min(
        100,
        Math.round((totalCollected / state.def.targetAmount) * 100),
      );
    } else if (state.def.mode === "contribution" && totalPledged > 0) {
      progressPercent = Math.min(
        100,
        Math.round((totalCollected / totalPledged) * 100),
      );
    } else if (entries.length > 0) {
      const activeTotal = paidCount + pendingCount;
      progressPercent =
        activeTotal > 0 ? Math.round((paidCount / activeTotal) * 100) : 0;
    }

    const resolved: ResolvedChatList = {
      ...state.def,
      messageId: state.messageId,
      source: "message",
      entries,
      paidCount,
      pendingCount,
      declinedCount,
      totalCollected,
      totalPledged,
      remainingBalance,
      progressPercent,
      lastUpdatedAt: state.lastUpdatedAt,
      lastActivityLabel: state.lastActivityLabel,
    };

    listsByMessageId[state.messageId] = resolved;
    listsById[state.def.id] = resolved;

    const ts = Date.parse(state.lastUpdatedAt) || 0;
    if (ts >= latestTs) {
      latestTs = ts;
      latestActiveList = resolved;
    }
  }

  // Keep caller's exact message ordering while folding out raw op messages cleanly.
  const visibleMessages = messages.filter((msg) => !hiddenOpIds.has(msg.id));

  return {
    listsByMessageId,
    listsById,
    latestActiveList,
    visibleMessages,
  };
}

/** Formats a crisp numbered plain-text summary (for sharing outside Eventis or copying). */
export function formatChatListSummaryText(list: ResolvedChatList): string {
  const lines: string[] = [`📋 ${list.title}`];
  if (list.description) lines.push(list.description);
  if (list.mode === "contribution") {
    const collected = formatListAmount(list.totalCollected, list.currency) || `0 ${list.currency}`;
    const goalBit = list.targetAmount
      ? ` / ${formatListAmount(list.targetAmount, list.currency)}`
      : "";
    const remainingBit =
      list.remainingBalance > 0
        ? ` · Remaining: ${formatListAmount(list.remainingBalance, list.currency)}`
        : "";
    lines.push(`Collected: ${collected}${goalBit}${remainingBit} (${list.paidCount} paid · ${list.pendingCount} pending)`);
  } else {
    lines.push(
      `${list.paidCount} ${statusLabelForMode(list.mode, "paid").toLowerCase()} · ${list.pendingCount} ${statusLabelForMode(list.mode, "pending").toLowerCase()}`,
    );
  }
  lines.push("");
  if (list.entries.length === 0) {
    lines.push("No entries yet.");
  } else {
    list.entries.forEach((entry, index) => {
      const icon =
        entry.status === "paid" ? "✅" : entry.status === "declined" ? "❌" : "⏳";
      const amt =
        list.mode === "contribution" && entry.amount && entry.amount > 0
          ? ` — ${formatListAmount(entry.amount, list.currency)}`
          : "";
      const note = entry.note ? ` (${entry.note})` : "";
      lines.push(
        `${index + 1}. ${entry.name}${amt} ${icon} ${statusLabelForMode(list.mode, entry.status)}${note}`,
      );
    });
  }
  return lines.join("\n");
}
