/**
 * Collaborative Group Lists for Eventis Chats — Attendance & Ikibina.
 *
 * Architecture:
 * - Primary mode (`source: "api"`): backed by dedicated Eventis-api endpoints
 *   with server-enforced roles, period ledgers, and real-time `chat:list:updated`
 *   Socket.IO broadcasts.
 * - Fallback mode (`source: "message"`): deterministic CRDT message-op folding
 *   (`[[EVENTIS_LIST:...]]` + `[[EVENTIS_LIST_OP:...]]`) so lists remain fully
 *   functional even before/while backend endpoints roll out.
 * - Preserves 100% backward compatibility with existing `contribution`,
 *   `attendance`, and `checklist` lists and records.
 */

export type ChatListMode = "contribution" | "attendance" | "checklist" | "ikibina";

export type ChatListCategory = "attendance" | "ikibina";

export type ChatListEntryStatus = "paid" | "pending" | "declined";

export type IkibinaFrequency = "daily" | "weekly" | "monthly";

export type IkibinaPaymentStatus =
  | "pending"
  | "submitted"
  | "verification"
  | "paid"
  | "overdue"
  | "rejected";

export type ListPaymentMethod = "mobile_money" | "bank_account" | "other";

export type GroupRoleHint = "OWNER" | "ADMIN" | "MEMBER";

export type IkibinaSettings = {
  frequency: IkibinaFrequency;
  amountPerMember: number;
  startDate: string; // YYYY-MM-DD
  paymentDeadline?: string;
  rules?: string;
  payoutRotationEnabled?: boolean;
  payoutOrder?: string[];
};

export type ListPaymentDetails = {
  method: ListPaymentMethod;
  provider: string;
  accountNumber: string;
  accountHolderName: string;
  branch?: string;
  currency?: string;
};

export type IkibinaPeriod = {
  id: string;
  index: number;
  label: string;
  startDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  expectedAmountPerMember: number;
  payoutRecipientEntryId?: string;
  payoutRecipientName?: string;
  closed?: boolean;
};

export type IkibinaPaymentSubmission = {
  id: string;
  periodId: string;
  entryId: string;
  userId?: string;
  memberName: string;
  amount: number;
  status: "submitted" | "verification" | "paid" | "rejected";
  reference?: string;
  proofNote?: string;
  proofUrl?: string;
  submittedAt: string;
  submittedById?: string;
  submittedByName?: string;
  reviewedAt?: string;
  reviewedById?: string;
  reviewedByName?: string;
  rejectionReason?: string;
};

export type IkibinaMemberPeriodRecord = {
  periodId: string;
  entryId: string;
  userId?: string;
  memberName: string;
  avatarUrl?: string;
  shares: number;
  expectedAmount: number;
  verifiedPaidAmount: number;
  pendingSubmittedAmount: number;
  outstandingBalance: number;
  status: IkibinaPaymentStatus;
  submissions: IkibinaPaymentSubmission[];
};

export type IkibinaPeriodSummary = {
  period: IkibinaPeriod;
  records: IkibinaMemberPeriodRecord[];
  totalExpected: number;
  totalConfirmedCollected: number;
  totalOutstanding: number;
  awaitingVerificationAmount: number;
  awaitingVerificationCount: number;
  paidMembersCount: number;
  totalMembersCount: number;
  progressPercent: number;
};

export type IkibinaDashboardSummary = {
  currentPeriodId: string;
  currentPeriodLabel: string;
  currentPeriodDueDate: string;
  totalExpected: number;
  totalConfirmedCollected: number;
  totalOutstanding: number;
  awaitingVerificationAmount: number;
  awaitingVerificationCount: number;
  paidMembersCount: number;
  totalMembersCount: number;
  allTimeExpected: number;
  allTimeConfirmedCollected: number;
  allTimeOutstanding: number;
  payoutRecipientName?: string;
};

export type AttendanceStatusLabels = {
  positive: string;
  negative: string;
};

export type ChatListEntry = {
  id: string;
  name: string;
  avatarUrl?: string;
  amount?: number;
  shares?: number;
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
  eventDate?: string;
  attendanceLabels?: AttendanceStatusLabels;
  createdById?: string;
  createdByName?: string;
  createdAt: string;
  treasurerIds?: string[];
  ikibina?: IkibinaSettings;
  paymentDetails?: ListPaymentDetails;
  periods?: IkibinaPeriod[];
  payments?: IkibinaPaymentSubmission[];
  initialEntries?: Array<{
    id: string;
    name: string;
    avatarUrl?: string;
    amount?: number;
    shares?: number;
    status: ChatListEntryStatus;
    note?: string;
    userId?: string;
  }>;
};

export type ChatListOp = {
  listId: string;
  op:
    | "upsert"
    | "status"
    | "remove"
    | "update_settings"
    | "submit_payment"
    | "review_payment"
    | "open_period"
    | "set_treasurer";
  entryId: string;
  name?: string;
  avatarUrl?: string;
  amount?: number;
  shares?: number;
  status?: ChatListEntryStatus;
  note?: string;
  userId?: string;
  actorName?: string;
  // Extended Ikibina / settings fields
  title?: string;
  description?: string;
  eventDate?: string;
  attendanceLabels?: AttendanceStatusLabels;
  currency?: string;
  ikibina?: IkibinaSettings;
  paymentDetails?: ListPaymentDetails | null;
  treasurerIds?: string[];
  treasurerUserId?: string;
  isTreasurer?: boolean;
  payment?: IkibinaPaymentSubmission;
  paymentId?: string;
  periodId?: string;
  paymentDecision?: "paid" | "verification" | "rejected";
  rejectionReason?: string;
  period?: IkibinaPeriod;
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
  /** Ikibina computed periods, ledger records, and dashboard summary (only present for Ikibina lists). */
  resolvedPeriods?: IkibinaPeriodSummary[];
  ikibinaDashboard?: IkibinaDashboardSummary;
};

export type ChatListActorContext = {
  userId?: string;
  groupRole?: GroupRoleHint;
};

export type ChatListPermissions = {
  isCreator: boolean;
  isGroupAdmin: boolean;
  isAdminOrCreator: boolean;
  isTreasurer: boolean;
  canManageParticipants: boolean;
  canManageSettings: boolean;
  canVerifyPayments: boolean;
  canEditEntry: (entry: ChatListEntry) => boolean;
  canRemoveEntry: (entry: ChatListEntry) => boolean;
  canSubmitPaymentFor: (entry: ChatListEntry) => boolean;
};

export type CreateChatListInput = {
  title: string;
  mode?: ChatListMode;
  description?: string;
  eventDate?: string;
  attendanceLabels?: AttendanceStatusLabels;
  currency?: string;
  targetAmount?: number;
  suggestedAmount?: number;
  includeSelf?: boolean;
  selfName?: string;
  selfUserId?: string;
  selfAvatarUrl?: string;
  selfAmount?: number;
  selfShares?: number;
  selfStatus?: ChatListEntryStatus;
  initialMembers?: Array<{
    userId?: string;
    name: string;
    avatarUrl?: string;
    amount?: number;
    shares?: number;
  }>;
  ikibina?: IkibinaSettings;
  paymentDetails?: ListPaymentDetails;
  treasurerIds?: string[];
};

export type UpdateChatListSettingsInput = {
  title?: string;
  description?: string;
  eventDate?: string;
  attendanceLabels?: AttendanceStatusLabels;
  currency?: string;
  ikibina?: IkibinaSettings;
  paymentDetails?: ListPaymentDetails | null;
  treasurerIds?: string[];
  actorName?: string;
};

export type SubmitIkibinaPaymentInput = {
  periodId: string;
  entryId: string;
  userId?: string;
  memberName: string;
  amount: number;
  reference?: string;
  proofNote?: string;
  proofUrl?: string;
  actorName?: string;
};

export type ReviewIkibinaPaymentInput = {
  paymentId: string;
  decision: "paid" | "verification" | "rejected";
  rejectionReason?: string;
  actorName?: string;
};

export type UpsertChatListEntryInput = {
  entryId?: string;
  name?: string;
  userId?: string;
  avatarUrl?: string;
  amount?: number;
  shares?: number;
  status: ChatListEntryStatus;
  note?: string;
  actorName?: string;
};

export type UpdateChatListEntryInput = {
  name?: string;
  amount?: number;
  shares?: number;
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
  shares?: number | null;
  status?: string | null;
  note?: string | null;
  updatedAt?: string | null;
};

export type ApiChatListPayload = {
  id: string;
  title: string;
  mode?: string | null;
  category?: string | null;
  currency?: string | null;
  targetAmount?: number | null;
  suggestedAmount?: number | null;
  description?: string | null;
  eventDate?: string | null;
  attendanceLabels?: AttendanceStatusLabels | null;
  createdById?: string | null;
  createdByName?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  totalCollected?: number | null;
  totalPledged?: number | null;
  remainingBalance?: number | null;
  paidCount?: number | null;
  pendingCount?: number | null;
  treasurerIds?: string[] | null;
  ikibina?: IkibinaSettings | null;
  paymentDetails?: ListPaymentDetails | null;
  periods?: IkibinaPeriod[] | null;
  payments?: IkibinaPaymentSubmission[] | null;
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

export function createPaymentId(): string {
  return `pay_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function todayIsoDate(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseIsoDate(iso?: string | null): Date | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso.trim())) return null;
  const [y, m, d] = iso.trim().slice(0, 10).split("-").map(Number);
  if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function addDaysUtc(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function addMonthsUtc(date: Date, months: number): Date {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + months;
  const d = date.getUTCDate();
  const firstOfTarget = new Date(Date.UTC(y, m, 1));
  const lastDayOfMonth = new Date(
    Date.UTC(firstOfTarget.getUTCFullYear(), firstOfTarget.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return new Date(
    Date.UTC(
      firstOfTarget.getUTCFullYear(),
      firstOfTarget.getUTCMonth(),
      Math.min(d, lastDayOfMonth),
    ),
  );
}

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function formatShortIsoDate(iso: string): string {
  const dt = parseIsoDate(iso);
  if (!dt) return iso;
  return `${SHORT_MONTHS[dt.getUTCMonth()]} ${dt.getUTCDate()}, ${dt.getUTCFullYear()}`;
}

export function addDaysIsoDate(days: number, now: Date = new Date()): string {
  const base = parseIsoDate(todayIsoDate(now)) ?? now;
  const target = addDaysUtc(base, days);
  return todayIsoDate(target);
}

export type EventDateCountdown = {
  isoDate: string;
  dateLabel: string;
  countdownLabel: string;
  daysRemaining: number;
  isToday: boolean;
  isPast: boolean;
};

/**
 * Formats a planned event date + live day countdown (using the event's planned date,
 * never the list creation timestamp).
 */
export function formatEventCountdown(
  eventDate?: string | null,
  now: Date = new Date(),
): EventDateCountdown | null {
  const dt = parseIsoDate(eventDate);
  if (!dt) return null;
  const isoDate = todayIsoDate(dt);
  const todayDt = parseIsoDate(todayIsoDate(now)) ?? now;
  const daysRemaining = Math.round(
    (dt.getTime() - todayDt.getTime()) / (24 * 60 * 60 * 1000),
  );
  const dateLabel = `${SHORT_MONTHS[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
  let countdownLabel: string;
  if (daysRemaining === 0) {
    countdownLabel = "Today";
  } else if (daysRemaining === 1) {
    countdownLabel = "Tomorrow";
  } else if (daysRemaining > 1) {
    countdownLabel = `In ${daysRemaining} days`;
  } else if (daysRemaining === -1) {
    countdownLabel = "1 day ago";
  } else {
    countdownLabel = `${Math.abs(daysRemaining)} days ago`;
  }
  return {
    isoDate,
    dateLabel,
    countdownLabel,
    daysRemaining,
    isToday: daysRemaining === 0,
    isPast: daysRemaining < 0,
  };
}

export function attendanceLabelsOf(
  labels?: AttendanceStatusLabels | null,
): AttendanceStatusLabels {
  return {
    positive: labels?.positive?.trim().slice(0, 24) || "Present",
    negative: labels?.negative?.trim().slice(0, 24) || "Absent",
  };
}

function formatPeriodLabel(
  index: number,
  frequency: IkibinaFrequency,
  startIso: string,
  dueIso: string,
): string {
  const start = parseIsoDate(startIso);
  const due = parseIsoDate(dueIso);
  if (!start || !due) return `Period ${index}`;
  if (frequency === "daily") {
    return `Day ${index} · ${SHORT_MONTHS[start.getUTCMonth()]} ${start.getUTCDate()}`;
  }
  if (frequency === "weekly") {
    const sameMonth = start.getUTCMonth() === due.getUTCMonth();
    const range = sameMonth
      ? `${SHORT_MONTHS[start.getUTCMonth()]} ${start.getUTCDate()}–${due.getUTCDate()}`
      : `${SHORT_MONTHS[start.getUTCMonth()]} ${start.getUTCDate()}–${SHORT_MONTHS[due.getUTCMonth()]} ${due.getUTCDate()}`;
    return `Week ${index} · ${range}`;
  }
  return `Period ${index} · ${SHORT_MONTHS[start.getUTCMonth()]} ${start.getUTCFullYear()}`;
}

export function createPeriodForIndex(
  index: number,
  settings: IkibinaSettings,
  entries: ChatListEntry[] = [],
): IkibinaPeriod {
  const baseDate = parseIsoDate(settings.startDate) ?? parseIsoDate(todayIsoDate())!;
  const offset = Math.max(0, index - 1);
  let periodStart: Date;
  let periodDue: Date;
  if (settings.frequency === "daily") {
    periodStart = addDaysUtc(baseDate, offset);
    periodDue = periodStart;
  } else if (settings.frequency === "weekly") {
    periodStart = addDaysUtc(baseDate, offset * 7);
    periodDue = addDaysUtc(periodStart, 6);
  } else {
    periodStart = addMonthsUtc(baseDate, offset);
    const nextStart = addMonthsUtc(baseDate, offset + 1);
    periodDue = addDaysUtc(nextStart, -1);
  }
  const startIso = todayIsoDate(periodStart);
  const dueIso = todayIsoDate(periodDue);

  let payoutRecipientEntryId: string | undefined;
  let payoutRecipientName: string | undefined;
  if (settings.payoutRotationEnabled && entries.length > 0) {
    const order = settings.payoutOrder?.length
      ? settings.payoutOrder
          .map((id) => entries.find((e) => e.id === id || e.userId === id))
          .filter((e): e is ChatListEntry => Boolean(e))
      : entries;
    const pool = order.length > 0 ? order : entries;
    const recipient = pool[offset % pool.length];
    if (recipient) {
      payoutRecipientEntryId = recipient.id;
      payoutRecipientName = recipient.name;
    }
  }

  return {
    id: `per_${index}`,
    index,
    label: formatPeriodLabel(index, settings.frequency, startIso, dueIso),
    startDate: startIso,
    dueDate: dueIso,
    expectedAmountPerMember: Math.max(0, Math.round(settings.amountPerMember || 0)),
    payoutRecipientEntryId,
    payoutRecipientName,
  };
}

/**
 * Generates all contribution periods from `startDate` up through `now` (and merges
 * any explicitly persisted/opened periods without ever deleting or overwriting prior periods).
 */
export function generateIkibinaPeriods(
  settings: IkibinaSettings,
  existingPeriods: IkibinaPeriod[] = [],
  entries: ChatListEntry[] = [],
  now: Date = new Date(),
): IkibinaPeriod[] {
  const byId = new Map<string, IkibinaPeriod>();
  for (const p of existingPeriods) {
    byId.set(p.id, { ...p });
  }

  const start = parseIsoDate(settings.startDate) ?? parseIsoDate(todayIsoDate(now))!;
  const todayUtc = parseIsoDate(todayIsoDate(now))!;
  const MAX_AUTO_PERIODS = 60;

  let index = 1;
  while (index <= MAX_AUTO_PERIODS) {
    const candidate = createPeriodForIndex(index, settings, entries);
    const candStart = parseIsoDate(candidate.startDate)!;
    if (index > 1 && candStart.getTime() > todayUtc.getTime()) {
      break;
    }
    const existing = byId.get(candidate.id);
    if (!existing) {
      byId.set(candidate.id, candidate);
    } else {
      // Preserve historical period's original dates/expected amount; only backfill payout label if missing.
      byId.set(candidate.id, {
        ...existing,
        payoutRecipientEntryId:
          existing.payoutRecipientEntryId ?? candidate.payoutRecipientEntryId,
        payoutRecipientName:
          existing.payoutRecipientName ?? candidate.payoutRecipientName,
      });
    }
    if (candStart.getTime() > start.getTime() && index >= MAX_AUTO_PERIODS) break;
    index += 1;
  }

  return [...byId.values()].sort((a, b) => a.index - b.index);
}

export function createNextIkibinaPeriod(
  list: Pick<ResolvedChatList, "ikibina" | "periods" | "entries">,
): IkibinaPeriod | null {
  if (!list.ikibina) return null;
  const current = generateIkibinaPeriods(
    list.ikibina,
    list.periods ?? [],
    list.entries,
  );
  const maxIndex = current.reduce((max, p) => Math.max(max, p.index), 0);
  return createPeriodForIndex(maxIndex + 1, list.ikibina, list.entries);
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

export function formatListAmountOrZero(amount: number | undefined, currency = "RWF"): string {
  if (amount !== undefined && Number.isFinite(amount) && amount > 0) {
    return formatListAmount(amount, currency);
  }
  const code = (currency || "RWF").toUpperCase();
  if (code === "USD") return "$0";
  if (code === "EUR") return "€0";
  return `0 ${code}`;
}

export function statusLabelForMode(
  mode: ChatListMode,
  status: ChatListEntryStatus,
  attendanceLabels?: AttendanceStatusLabels | null,
): string {
  if (mode === "attendance") {
    const labels = attendanceLabelsOf(attendanceLabels);
    if (status === "paid") return labels.positive;
    if (status === "declined") return labels.negative;
    return "Pending";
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

export function ikibinaStatusLabel(status: IkibinaPaymentStatus): string {
  switch (status) {
    case "paid":
      return "Paid";
    case "submitted":
    case "verification":
      return "Pending Review";
    case "overdue":
      return "Unpaid";
    case "rejected":
      return "Rejected";
    default:
      return "Unpaid";
  }
}

export function ikibinaFrequencyLabel(frequency: IkibinaFrequency): string {
  if (frequency === "daily") return "Daily";
  if (frequency === "weekly") return "Weekly";
  return "Monthly";
}

export function modeLabel(mode: ChatListMode): string {
  if (mode === "attendance") return "Attendance";
  if (mode === "ikibina") return "Group Savings";
  if (mode === "checklist") return "Checklist";
  return "Contribution";
}

export function nextToggleStatus(
  current: ChatListEntryStatus,
  mode?: ChatListMode,
): ChatListEntryStatus {
  if (mode === "attendance") {
    return current === "paid" ? "declined" : "paid";
  }
  return current === "paid" ? "pending" : "paid";
}

export function getChatListPermissions(
  list: Pick<ChatListDefinition, "createdById" | "treasurerIds" | "mode">,
  actor?: ChatListActorContext,
): ChatListPermissions {
  const uid = actor?.userId?.trim() || "";
  const isCreator = Boolean(uid && list.createdById && uid === list.createdById);
  const isGroupAdmin =
    actor?.groupRole === "OWNER" || actor?.groupRole === "ADMIN";
  const isAdminOrCreator = isCreator || isGroupAdmin;
  const isTreasurer = Boolean(uid && list.treasurerIds?.includes(uid));

  const isOwnEntry = (entry: ChatListEntry) =>
    Boolean(uid && entry.userId && entry.userId === uid);

  return {
    isCreator,
    isGroupAdmin,
    isAdminOrCreator,
    isTreasurer,
    canManageParticipants: isAdminOrCreator || isTreasurer,
    canManageSettings: isAdminOrCreator || isTreasurer,
    canVerifyPayments: isAdminOrCreator || isTreasurer,
    canEditEntry: (entry) => isAdminOrCreator || isTreasurer || isOwnEntry(entry),
    canRemoveEntry: () => isAdminOrCreator,
    canSubmitPaymentFor: (entry) => isAdminOrCreator || isTreasurer || isOwnEntry(entry),
  };
}

export function paymentMethodLabel(method: ListPaymentMethod): string {
  if (method === "bank_account") return "Bank";
  if (method === "other") return "Other";
  return "Mobile Money";
}

export type RwandaMobileAccountKind = "phone" | "code";

export type PaymentValidationResult =
  | { valid: true; normalizedAccount: string }
  | { valid: false; error: string };

export const RWANDA_BANK_DIGIT_HINTS: Record<string, string> = {
  "Bank of Kigali": "15 digits (e.g. 000400012345678)",
  "Equity Bank": "13 digits (e.g. 4002100123456)",
  "I&M Bank": "10–16 digits",
  "BPR Bank": "11–16 digits",
  "Access Bank": "10–16 digits",
  "NCBA Bank": "10–16 digits",
};

/**
 * Validates Rwandan payment details strictly before publishing a Contribution or Group Savings list:
 * - Mobile Money Phone: digits only, exactly 10 digits (MTN: 078/079, Airtel: 072/073)
 * - Mobile Money Code: telecom-specific pay/merchant code, 4–16 alphanumeric characters (letters + digits allowed)
 * - Bank Account: digits only, 10–16 digits following Rwandan bank account format
 */
export function validateRwandaPaymentDetails(input: {
  method: ListPaymentMethod;
  provider: string;
  mobileAccountKind?: RwandaMobileAccountKind;
  accountNumber: string;
  accountHolderName: string;
}): PaymentValidationResult {
  const provider = input.provider.trim();
  const holder = input.accountHolderName.trim();
  const rawAccount = input.accountNumber.trim();

  if (!provider) {
    return { valid: false, error: "Select a payment provider." };
  }
  if (holder.length < 2) {
    return { valid: false, error: "Enter the receiver name." };
  }
  if (!rawAccount) {
    return {
      valid: false,
      error:
        input.method === "bank_account"
          ? "Enter the bank account number (digits only)."
          : input.mobileAccountKind === "code"
            ? `Enter the ${provider} merchant/pay code.`
            : `Enter a 10-digit ${provider} phone number.`,
    };
  }

  if (input.method === "bank_account") {
    if (/[^\d]/.test(rawAccount)) {
      return {
        valid: false,
        error: "Bank account number must contain digits only.",
      };
    }
    if (rawAccount.length < 10 || rawAccount.length > 16) {
      return {
        valid: false,
        error: "Enter a valid Rwandan bank account number (10 to 16 digits).",
      };
    }
    return { valid: true, normalizedAccount: rawAccount };
  }

  const isMtn = /mtn|momo/i.test(provider);
  const isAirtel = /airtel/i.test(provider);
  const kind: RwandaMobileAccountKind =
    input.mobileAccountKind ??
    (/[A-Za-z]/.test(rawAccount) || rawAccount.length < 10 ? "code" : "phone");

  if (kind === "phone") {
    if (/[^\d]/.test(rawAccount)) {
      return {
        valid: false,
        error: "Phone number must contain digits only (no spaces or letters).",
      };
    }
    if (rawAccount.length !== 10) {
      return {
        valid: false,
        error: "Rwandan phone number must be exactly 10 digits.",
      };
    }
    if (isMtn && !/^07[89]\d{7}$/.test(rawAccount)) {
      return {
        valid: false,
        error: "MTN MoMo number must be 10 digits starting with 078 or 079.",
      };
    }
    if (isAirtel && !/^07[23]\d{7}$/.test(rawAccount)) {
      return {
        valid: false,
        error: "Airtel Money number must be 10 digits starting with 072 or 073.",
      };
    }
    if (!isMtn && !isAirtel && !/^07[2389]\d{7}$/.test(rawAccount)) {
      return {
        valid: false,
        error: "Enter a valid 10-digit Rwandan mobile money number (078/079/073/072).",
      };
    }
    return { valid: true, normalizedAccount: rawAccount };
  }

  // Mobile Money Merchant / Pay Code (alphanumeric characters allowed, adapts to telecom)
  const normalizedCode = rawAccount.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z0-9]{4,16}$/.test(normalizedCode)) {
    return {
      valid: false,
      error: `${provider} code must be 4 to 16 letters or digits.`,
    };
  }
  return { valid: true, normalizedAccount: normalizedCode };
}

export type ListPayOption = {
  id: string;
  brand: "mtn" | "airtel" | "bank" | "other";
  title: string;
  badge?: string;
  ussdCode?: string;
  copyValue: string;
  copyLabel: string;
  subtitle: string;
  viaEkash?: boolean;
};

function normalizeRwandaPhoneDigits(raw: string): string {
  const digits = raw.replace(/[^\d]/g, "");
  if (digits.startsWith("250") && digits.length === 12) {
    return `0${digits.slice(3)}`;
  }
  return digits;
}

/**
 * Builds dialable MTN MoMo, Airtel Money, eKash cross-network, Bank, or Other
 * payment options dynamically from the list's configured payment details.
 */
export function buildListPayOptions(
  details: ListPaymentDetails,
  amount?: number,
  fallbackCurrency = "RWF",
): ListPayOption[] {
  const cleanAccount = details.accountNumber.trim();
  const provider = details.provider.trim();
  const holder = details.accountHolderName.trim();
  const cur = (details.currency || fallbackCurrency || "RWF").toUpperCase();
  const roundedAmount =
    amount && Number.isFinite(amount) && amount > 0 ? Math.round(amount) : undefined;
  const amtPart = roundedAmount ? `*${roundedAmount}` : "";
  const isRawUssd = cleanAccount.startsWith("*") && cleanAccount.endsWith("#");
  const isAlphanumericCode =
    /^[A-Za-z0-9]{4,16}$/.test(cleanAccount) &&
    (/[A-Za-z]/.test(cleanAccount) || cleanAccount.length !== 10);
  const localDigits = normalizeRwandaPhoneDigits(cleanAccount);
  const isMtnPhone = !isAlphanumericCode && /^07[89]\d{7}$/.test(localDigits);
  const isAirtelPhone =
    !isAlphanumericCode && /^07[23]\d{7}$/.test(localDigits);
  const isNumericShortCode = !isAlphanumericCode && /^\d{4,8}$/.test(localDigits);
  const codeToken = isAlphanumericCode
    ? cleanAccount.toUpperCase()
    : isNumericShortCode
      ? localDigits
      : "";

  if (details.method === "mobile_money") {
    const isMtn =
      /mtn|momo/i.test(provider) || (isMtnPhone && !/airtel/i.test(provider));
    const isAirtel =
      /airtel/i.test(provider) || (isAirtelPhone && !/mtn|momo/i.test(provider));

    if (isMtn) {
      const directUssd = isRawUssd
        ? cleanAccount
        : isMtnPhone
          ? `*182*1*1*${localDigits}${amtPart}#`
          : codeToken
            ? `*182*8*1*${codeToken}${amtPart}#`
            : "*182#";
      return [
        {
          id: "mtn-direct",
          brand: "mtn",
          title: "MTN MoMo",
          ussdCode: directUssd,
          copyValue: isRawUssd ? cleanAccount : directUssd,
          copyLabel: "USSD code",
          subtitle: `${holder} · ${cleanAccount}`,
        },
        {
          id: "airtel-ekash",
          brand: "airtel",
          title: "Airtel Money",
          badge: "eKash",
          ussdCode: "*500*1*2#",
          copyValue: cleanAccount,
          copyLabel: "recipient number",
          subtitle: `Pay ${cleanAccount} via eKash`,
          viaEkash: true,
        },
      ];
    }

    if (isAirtel) {
      const directUssd = isRawUssd
        ? cleanAccount
        : isAirtelPhone
          ? `*500*1*1*${localDigits}${amtPart}#`
          : codeToken
            ? `*185*9*${codeToken}${amtPart}#`
            : "*500#";
      return [
        {
          id: "airtel-direct",
          brand: "airtel",
          title: "Airtel Money",
          ussdCode: directUssd,
          copyValue: isRawUssd ? cleanAccount : directUssd,
          copyLabel: "USSD code",
          subtitle: `${holder} · ${cleanAccount}`,
        },
        {
          id: "mtn-ekash",
          brand: "mtn",
          title: "MTN MoMo",
          badge: "eKash",
          ussdCode: "*182*1*2#",
          copyValue: cleanAccount,
          copyLabel: "recipient number",
          subtitle: `Pay ${cleanAccount} via eKash`,
          viaEkash: true,
        },
      ];
    }

    return [
      {
        id: "momo-generic",
        brand: "other",
        title: provider || "Mobile Money",
        ussdCode: isRawUssd ? cleanAccount : undefined,
        copyValue: cleanAccount,
        copyLabel: "payment number",
        subtitle: `${holder} · ${cleanAccount}`,
      },
    ];
  }

  if (details.method === "bank_account") {
    const options: ListPayOption[] = [
      {
        id: "bank-transfer",
        brand: "bank",
        title: provider || "Bank Account",
        copyValue: cleanAccount,
        copyLabel: "account number",
        subtitle: `${holder}${details.branch ? ` · ${details.branch}` : ""}`,
      },
    ];
    if (cur === "RWF") {
      options.push(
        {
          id: "bank-mtn-ekash",
          brand: "mtn",
          title: "MTN MoMo",
          badge: "eKash",
          ussdCode: "*182*1*2#",
          copyValue: cleanAccount,
          copyLabel: "account number",
          subtitle: `Send to ${provider || "bank"} via eKash`,
          viaEkash: true,
        },
        {
          id: "bank-airtel-ekash",
          brand: "airtel",
          title: "Airtel Money",
          badge: "eKash",
          ussdCode: "*500*1*2#",
          copyValue: cleanAccount,
          copyLabel: "account number",
          subtitle: `Send to ${provider || "bank"} via eKash`,
          viaEkash: true,
        },
      );
    }
    return options;
  }

  return [
    {
      id: "other-direct",
      brand: "other",
      title: provider || "Other Payment",
      copyValue: cleanAccount,
      copyLabel: "payment info",
      subtitle: `${holder} · ${cleanAccount}`,
    },
  ];
}

export function formatPaymentDetailsCopyText(
  details: ListPaymentDetails,
  fallbackCurrency = "RWF",
): string {
  const parts: string[] = [
    paymentMethodLabel(details.method),
    details.provider,
    details.accountNumber,
    details.accountHolderName,
  ];
  if (details.branch?.trim()) parts.push(`Branch: ${details.branch.trim()}`);
  const cur = (details.currency || fallbackCurrency || "").trim().toUpperCase();
  if (cur) parts.push(cur);
  return parts.filter(Boolean).join(" · ");
}

function sanitizeAmount(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return Math.round(value);
}

function sanitizeMode(raw: unknown): ChatListMode {
  const normalized = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (normalized === "attendance") return "attendance";
  if (normalized === "ikibina") return "ikibina";
  if (normalized === "checklist") return "checklist";
  return "contribution";
}

function sanitizeStatus(raw: unknown): ChatListEntryStatus {
  const normalized = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (normalized === "paid" || normalized === "present") return "paid";
  if (normalized === "declined" || normalized === "absent") return "declined";
  return "pending";
}

function sanitizeFrequency(raw: unknown): IkibinaFrequency {
  const normalized = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (normalized === "daily" || normalized === "weekly") return normalized;
  return "monthly";
}

function sanitizeIkibinaSettings(raw: unknown): IkibinaSettings | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  const amount = sanitizeAmount(
    typeof obj.amountPerMember === "number"
      ? obj.amountPerMember
      : typeof obj.a === "number"
        ? obj.a
        : undefined,
  );
  const startDateRaw =
    typeof obj.startDate === "string"
      ? obj.startDate
      : typeof obj.sd === "string"
        ? obj.sd
        : "";
  const startDate = parseIsoDate(startDateRaw)
    ? startDateRaw.slice(0, 10)
    : todayIsoDate();
  const paymentDeadline =
    typeof obj.paymentDeadline === "string" && obj.paymentDeadline.trim()
      ? obj.paymentDeadline.trim().slice(0, 80)
      : typeof obj.dl === "string" && obj.dl.trim()
        ? obj.dl.trim().slice(0, 80)
        : undefined;
  const rules =
    typeof obj.rules === "string" && obj.rules.trim()
      ? obj.rules.trim().slice(0, 500)
      : typeof obj.r === "string" && obj.r.trim()
        ? obj.r.trim().slice(0, 500)
        : undefined;
  const payoutRotationEnabled = Boolean(
    obj.payoutRotationEnabled ?? obj.pr ?? false,
  );
  const rawOrder = Array.isArray(obj.payoutOrder)
    ? obj.payoutOrder
    : Array.isArray(obj.po)
      ? obj.po
      : undefined;
  const payoutOrder = rawOrder
    ?.filter((x): x is string => typeof x === "string" && Boolean(x.trim()))
    .slice(0, 60);

  return {
    frequency: sanitizeFrequency(obj.frequency ?? obj.f),
    amountPerMember: amount ?? 0,
    startDate,
    paymentDeadline,
    rules,
    payoutRotationEnabled,
    ...(payoutOrder?.length ? { payoutOrder } : {}),
  };
}

function sanitizeAttendanceLabels(
  raw: unknown,
): AttendanceStatusLabels | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  const positive = String(obj.positive ?? obj.p ?? "").trim().slice(0, 24);
  const negative = String(obj.negative ?? obj.n ?? "").trim().slice(0, 24);
  if (!positive && !negative) return undefined;
  return {
    positive: positive || "Present",
    negative: negative || "Absent",
  };
}

function sanitizePaymentDetails(raw: unknown): ListPaymentDetails | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  const methodRaw = String(obj.method ?? obj.m ?? "").toLowerCase();
  const method: ListPaymentMethod =
    methodRaw === "bank_account" || methodRaw === "bank"
      ? "bank_account"
      : methodRaw === "other"
        ? "other"
        : "mobile_money";
  const provider = String(obj.provider ?? obj.pv ?? "").trim().slice(0, 80);
  const accountNumber = String(obj.accountNumber ?? obj.an ?? "")
    .trim()
    .slice(0, 60);
  const accountHolderName = String(obj.accountHolderName ?? obj.ah ?? "")
    .trim()
    .slice(0, 80);
  if (!provider && !accountNumber && !accountHolderName) return undefined;
  const branch = String(obj.branch ?? obj.br ?? "").trim().slice(0, 80) || undefined;
  const currency =
    String(obj.currency ?? obj.cu ?? "").trim().toUpperCase().slice(0, 6) ||
    undefined;
  return {
    method,
    provider,
    accountNumber,
    accountHolderName,
    branch,
    currency,
  };
}

function sanitizePaymentSubmission(
  raw: unknown,
): IkibinaPaymentSubmission | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" ? obj.id : typeof obj.i === "string" ? obj.i : "";
  const periodId =
    typeof obj.periodId === "string"
      ? obj.periodId
      : typeof obj.pi === "string"
        ? obj.pi
        : "";
  const entryId =
    typeof obj.entryId === "string"
      ? obj.entryId
      : typeof obj.ei === "string"
        ? obj.ei
        : "";
  const amount = sanitizeAmount(
    typeof obj.amount === "number" ? obj.amount : typeof obj.a === "number" ? obj.a : undefined,
  );
  if (!id || !periodId || !entryId || !amount || amount <= 0) return null;
  const statusRaw = String(obj.status ?? obj.s ?? "submitted").toLowerCase();
  const status: IkibinaPaymentSubmission["status"] =
    statusRaw === "paid" || statusRaw === "verified"
      ? "paid"
      : statusRaw === "verification"
        ? "verification"
        : statusRaw === "rejected"
          ? "rejected"
          : "submitted";
  return {
    id,
    periodId,
    entryId,
    userId:
      typeof obj.userId === "string"
        ? obj.userId
        : typeof obj.u === "string"
          ? obj.u
          : undefined,
    memberName:
      String(obj.memberName ?? obj.mn ?? "Member").trim().slice(0, 60) || "Member",
    amount,
    status,
    reference:
      String(obj.reference ?? obj.rf ?? "").trim().slice(0, 80) || undefined,
    proofNote:
      String(obj.proofNote ?? obj.pn ?? "").trim().slice(0, 140) || undefined,
    proofUrl:
      String(obj.proofUrl ?? obj.pu ?? "").trim().slice(0, 400) || undefined,
    submittedAt:
      typeof obj.submittedAt === "string"
        ? obj.submittedAt
        : typeof obj.sa === "string"
          ? obj.sa
          : new Date().toISOString(),
    submittedById:
      typeof obj.submittedById === "string" ? obj.submittedById : undefined,
    submittedByName:
      typeof obj.submittedByName === "string" ? obj.submittedByName : undefined,
    reviewedAt:
      typeof obj.reviewedAt === "string" ? obj.reviewedAt : undefined,
    reviewedById:
      typeof obj.reviewedById === "string" ? obj.reviewedById : undefined,
    reviewedByName:
      typeof obj.reviewedByName === "string" ? obj.reviewedByName : undefined,
    rejectionReason:
      String(obj.rejectionReason ?? obj.rr ?? "").trim().slice(0, 140) ||
      undefined,
  };
}

function sanitizePeriod(raw: unknown): IkibinaPeriod | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" ? obj.id : typeof obj.i === "string" ? obj.i : "";
  const index =
    typeof obj.index === "number"
      ? Math.max(1, Math.round(obj.index))
      : typeof obj.idx === "number"
        ? Math.max(1, Math.round(obj.idx))
        : 0;
  const startDate = String(obj.startDate ?? obj.sd ?? "").slice(0, 10);
  const dueDate = String(obj.dueDate ?? obj.dd ?? startDate).slice(0, 10);
  if (!id || !index || !parseIsoDate(startDate)) return null;
  return {
    id,
    index,
    label: String(obj.label ?? obj.lb ?? `Period ${index}`).trim().slice(0, 80),
    startDate,
    dueDate: parseIsoDate(dueDate) ? dueDate : startDate,
    expectedAmountPerMember:
      sanitizeAmount(
        typeof obj.expectedAmountPerMember === "number"
          ? obj.expectedAmountPerMember
          : typeof obj.ea === "number"
            ? obj.ea
            : 0,
      ) ?? 0,
    payoutRecipientEntryId:
      typeof obj.payoutRecipientEntryId === "string"
        ? obj.payoutRecipientEntryId
        : undefined,
    payoutRecipientName:
      typeof obj.payoutRecipientName === "string"
        ? obj.payoutRecipientName
        : undefined,
    closed: Boolean(obj.closed),
  };
}

function statusRank(status: ChatListEntryStatus): number {
  return status === "paid" ? 0 : status === "pending" ? 1 : 2;
}

function ikibinaStatusRank(status: IkibinaPaymentStatus): number {
  switch (status) {
    case "paid":
      return 0;
    case "verification":
      return 1;
    case "submitted":
      return 2;
    case "overdue":
      return 3;
    case "rejected":
      return 4;
    default:
      return 5;
  }
}

/**
 * Computes complete Ikibina period ledgers and dashboard KPIs.
 * Only verified (`status === "paid"`) payments count toward confirmed collections
 * and reduce outstanding balances.
 */
export function computeIkibinaSummary(
  settings: IkibinaSettings,
  entries: ChatListEntry[],
  periodsInput: IkibinaPeriod[] = [],
  payments: IkibinaPaymentSubmission[] = [],
  now: Date = new Date(),
): {
  periods: IkibinaPeriod[];
  resolvedPeriods: IkibinaPeriodSummary[];
  dashboard: IkibinaDashboardSummary;
} {
  const periods = generateIkibinaPeriods(settings, periodsInput, entries, now);
  const todayIso = todayIsoDate(now);

  const paymentsByPeriodEntry = new Map<string, IkibinaPaymentSubmission[]>();
  for (const payment of payments) {
    const key = `${payment.periodId}::${payment.entryId}`;
    const bucket = paymentsByPeriodEntry.get(key) ?? [];
    bucket.push(payment);
    paymentsByPeriodEntry.set(key, bucket);
  }

  let allTimeExpected = 0;
  let allTimeConfirmedCollected = 0;

  const resolvedPeriods: IkibinaPeriodSummary[] = periods.map((period) => {
    const shareValue = Math.max(
      0,
      Math.round(period.expectedAmountPerMember || settings.amountPerMember || 0),
    );
    const isPastDue = period.dueDate < todayIso;

    const records: IkibinaMemberPeriodRecord[] = entries
      .map((entry) => {
        const explicitShares =
          entry.shares && Number.isFinite(entry.shares) && entry.shares > 0
            ? Math.max(1, Math.round(entry.shares))
            : undefined;
        const shares =
          explicitShares ??
          (shareValue > 0 && entry.amount && entry.amount > 0
            ? Math.max(1, Math.round(entry.amount / shareValue))
            : 1);
        const expected =
          explicitShares && shareValue > 0
            ? explicitShares * shareValue
            : entry.amount && entry.amount > 0
              ? Math.round(entry.amount)
              : shares * shareValue;
        const key = `${period.id}::${entry.id}`;
        const subs = [...(paymentsByPeriodEntry.get(key) ?? [])].sort((a, b) =>
          b.submittedAt.localeCompare(a.submittedAt),
        );
        let verifiedPaidAmount = 0;
        let pendingSubmittedAmount = 0;
        let hasVerification = false;
        let hasSubmitted = false;

        for (const sub of subs) {
          if (sub.status === "paid") {
            verifiedPaidAmount += sub.amount;
          } else if (sub.status === "verification") {
            pendingSubmittedAmount += sub.amount;
            hasVerification = true;
          } else if (sub.status === "submitted") {
            pendingSubmittedAmount += sub.amount;
            hasSubmitted = true;
          }
        }

        const outstandingBalance = Math.max(0, expected - verifiedPaidAmount);
        let status: IkibinaPaymentStatus = "pending";
        if (expected > 0 && verifiedPaidAmount >= expected) {
          status = "paid";
        } else if (hasVerification) {
          status = "verification";
        } else if (hasSubmitted) {
          status = "submitted";
        } else if (subs.length > 0 && subs[0].status === "rejected") {
          status = "rejected";
        } else if (isPastDue && outstandingBalance > 0) {
          status = "overdue";
        } else {
          status = "pending";
        }

        return {
          periodId: period.id,
          entryId: entry.id,
          userId: entry.userId,
          memberName: entry.name,
          avatarUrl: entry.avatarUrl,
          shares,
          expectedAmount: expected,
          verifiedPaidAmount,
          pendingSubmittedAmount,
          outstandingBalance,
          status,
          submissions: subs,
        };
      })
      .sort((a, b) => ikibinaStatusRank(a.status) - ikibinaStatusRank(b.status));

    const totalExpected = records.reduce((sum, rec) => sum + rec.expectedAmount, 0);
    let totalConfirmedCollected = 0;
    let awaitingVerificationAmount = 0;
    let awaitingVerificationCount = 0;
    let paidMembersCount = 0;

    for (const rec of records) {
      totalConfirmedCollected += rec.verifiedPaidAmount;
      awaitingVerificationAmount += rec.pendingSubmittedAmount;
      for (const sub of rec.submissions) {
        if (sub.status === "submitted" || sub.status === "verification") {
          awaitingVerificationCount += 1;
        }
      }
      if (rec.status === "paid") paidMembersCount += 1;
    }

    const totalOutstanding = Math.max(0, totalExpected - totalConfirmedCollected);
    const progressPercent =
      totalExpected > 0
        ? Math.min(100, Math.round((totalConfirmedCollected / totalExpected) * 100))
        : 0;

    allTimeExpected += totalExpected;
    allTimeConfirmedCollected += totalConfirmedCollected;

    return {
      period,
      records,
      totalExpected,
      totalConfirmedCollected,
      totalOutstanding,
      awaitingVerificationAmount,
      awaitingVerificationCount,
      paidMembersCount,
      totalMembersCount: entries.length,
      progressPercent,
    };
  });

  // Current period is the latest non-closed period (or the most recent period).
  const activeSummary =
    [...resolvedPeriods].reverse().find((s) => !s.period.closed) ??
    resolvedPeriods[resolvedPeriods.length - 1];

  const dashboard: IkibinaDashboardSummary = {
    currentPeriodId: activeSummary?.period.id ?? "per_1",
    currentPeriodLabel: activeSummary?.period.label ?? "Period 1",
    currentPeriodDueDate: activeSummary?.period.dueDate ?? settings.startDate,
    totalExpected: activeSummary?.totalExpected ?? 0,
    totalConfirmedCollected: activeSummary?.totalConfirmedCollected ?? 0,
    totalOutstanding: activeSummary?.totalOutstanding ?? 0,
    awaitingVerificationAmount: activeSummary?.awaitingVerificationAmount ?? 0,
    awaitingVerificationCount: activeSummary?.awaitingVerificationCount ?? 0,
    paidMembersCount: activeSummary?.paidMembersCount ?? 0,
    totalMembersCount: activeSummary?.totalMembersCount ?? entries.length,
    allTimeExpected,
    allTimeConfirmedCollected,
    allTimeOutstanding: Math.max(0, allTimeExpected - allTimeConfirmedCollected),
    payoutRecipientName: activeSummary?.period.payoutRecipientName,
  };

  return { periods, resolvedPeriods, dashboard };
}

/**
 * Maps a dedicated backend `ApiChatListPayload` (from REST or `chat:list:updated` Socket.IO)
 * into the normalized `ResolvedChatList` shape used by `ChatListCard` and `ChatListSheetModal`.
 */
export function mapApiChatList(
  raw: ApiChatListPayload,
  messageId: string,
  resolveAvatar?: (url?: string | null) => string,
  now: Date = new Date(),
): ResolvedChatList {
  const mode = sanitizeMode(raw.category || raw.mode);
  const currency = (raw.currency || "RWF").trim().toUpperCase() || "RWF";
  const targetAmount = sanitizeAmount(raw.targetAmount ?? undefined);
  const suggestedAmount = sanitizeAmount(raw.suggestedAmount ?? undefined);
  const treasurerIds = Array.isArray(raw.treasurerIds)
    ? raw.treasurerIds.filter((x): x is string => typeof x === "string" && Boolean(x.trim()))
    : [];
  const ikibina =
    mode === "ikibina"
      ? sanitizeIkibinaSettings(raw.ikibina) ?? {
          frequency: "monthly",
          amountPerMember: suggestedAmount ?? targetAmount ?? 0,
          startDate: todayIsoDate(now),
        }
      : sanitizeIkibinaSettings(raw.ikibina);
  const paymentDetails = sanitizePaymentDetails(raw.paymentDetails);
  const rawPeriods = Array.isArray(raw.periods)
    ? raw.periods.map(sanitizePeriod).filter((p): p is IkibinaPeriod => Boolean(p))
    : [];
  const rawPayments = Array.isArray(raw.payments)
    ? raw.payments
        .map(sanitizePaymentSubmission)
        .filter((p): p is IkibinaPaymentSubmission => Boolean(p))
    : [];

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
        shares:
          typeof entry.shares === "number" &&
          Number.isFinite(entry.shares) &&
          entry.shares > 0
            ? Math.max(1, Math.round(entry.shares))
            : undefined,
        status: sanitizeStatus(entry.status),
        note: entry.note?.trim() || undefined,
        userId: entry.userId || undefined,
        updatedAt:
          entry.updatedAt || raw.updatedAt || raw.createdAt || new Date().toISOString(),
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

  let resolvedPeriods: IkibinaPeriodSummary[] | undefined;
  let ikibinaDashboard: IkibinaDashboardSummary | undefined;
  let periods = rawPeriods;

  if (mode === "ikibina" && ikibina) {
    const computed = computeIkibinaSummary(
      ikibina,
      mappedEntries,
      rawPeriods,
      rawPayments,
      now,
    );
    periods = computed.periods;
    resolvedPeriods = computed.resolvedPeriods;
    ikibinaDashboard = computed.dashboard;
    paidCount = computed.dashboard.paidMembersCount;
    pendingCount = Math.max(0, mappedEntries.length - paidCount);
    totalCollected = computed.dashboard.totalConfirmedCollected;
    totalPledged = computed.dashboard.totalExpected;
  }

  const finalCollected =
    mode === "ikibina"
      ? totalCollected
      : typeof raw.totalCollected === "number" && Number.isFinite(raw.totalCollected)
        ? Math.max(0, Math.round(raw.totalCollected))
        : totalCollected;
  const finalPledged =
    mode === "ikibina"
      ? totalPledged
      : typeof raw.totalPledged === "number" && Number.isFinite(raw.totalPledged)
        ? Math.max(0, Math.round(raw.totalPledged))
        : totalPledged;
  const finalRemaining =
    mode === "ikibina" && ikibinaDashboard
      ? ikibinaDashboard.totalOutstanding
      : typeof raw.remainingBalance === "number" && Number.isFinite(raw.remainingBalance)
        ? Math.max(0, Math.round(raw.remainingBalance))
        : mode === "contribution"
          ? targetAmount && targetAmount > 0
            ? Math.max(0, targetAmount - finalCollected)
            : Math.max(0, finalPledged - finalCollected)
          : 0;

  let progressPercent = 0;
  if (mode === "ikibina" && ikibinaDashboard) {
    progressPercent =
      ikibinaDashboard.totalExpected > 0
        ? Math.min(
            100,
            Math.round(
              (ikibinaDashboard.totalConfirmedCollected /
                ikibinaDashboard.totalExpected) *
                100,
            ),
          )
        : 0;
  } else if (mode === "contribution" && targetAmount && targetAmount > 0) {
    progressPercent = Math.min(100, Math.round((finalCollected / targetAmount) * 100));
  } else if (mode === "contribution" && finalPledged > 0) {
    progressPercent = Math.min(100, Math.round((finalCollected / finalPledged) * 100));
  } else if (mappedEntries.length > 0) {
    const activeTotal =
      mode === "attendance" ? mappedEntries.length : paidCount + pendingCount;
    progressPercent = activeTotal > 0 ? Math.round((paidCount / activeTotal) * 100) : 0;
  }

  return {
    id: raw.id,
    messageId,
    source: "api",
    title: (raw.title || (mode === "ikibina" ? "Group Savings" : "Group List")).trim(),
    mode,
    currency,
    targetAmount,
    suggestedAmount:
      mode === "ikibina" ? ikibina?.amountPerMember ?? suggestedAmount : suggestedAmount,
    description: raw.description?.trim() || undefined,
    eventDate: parseIsoDate(raw.eventDate) ? raw.eventDate!.slice(0, 10) : undefined,
    attendanceLabels: sanitizeAttendanceLabels(raw.attendanceLabels),
    createdById: raw.createdById || undefined,
    createdByName: raw.createdByName?.trim() || undefined,
    createdAt: raw.createdAt || new Date().toISOString(),
    treasurerIds,
    ikibina,
    paymentDetails,
    periods,
    payments: rawPayments,
    resolvedPeriods,
    ikibinaDashboard,
    entries: mappedEntries,
    paidCount:
      mode === "ikibina"
        ? paidCount
        : typeof raw.paidCount === "number" && Number.isFinite(raw.paidCount)
          ? raw.paidCount
          : paidCount,
    pendingCount:
      mode === "ikibina"
        ? pendingCount
        : typeof raw.pendingCount === "number" && Number.isFinite(raw.pendingCount)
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

function compactIkibina(ikibina?: IkibinaSettings): Record<string, unknown> | undefined {
  if (!ikibina) return undefined;
  const out: Record<string, unknown> = {
    f: ikibina.frequency,
    a: Math.max(0, Math.round(ikibina.amountPerMember || 0)),
    sd: ikibina.startDate.slice(0, 10),
  };
  if (ikibina.paymentDeadline?.trim()) out.dl = ikibina.paymentDeadline.trim().slice(0, 80);
  if (ikibina.rules?.trim()) out.r = ikibina.rules.trim().slice(0, 400);
  if (ikibina.payoutRotationEnabled) out.pr = true;
  if (ikibina.payoutOrder?.length) out.po = ikibina.payoutOrder.slice(0, 60);
  return out;
}

function compactPaymentDetails(
  details?: ListPaymentDetails | null,
): Record<string, unknown> | null | undefined {
  if (details === null) return null;
  if (!details) return undefined;
  const out: Record<string, unknown> = {
    m: details.method,
    pv: details.provider.trim().slice(0, 80),
    an: details.accountNumber.trim().slice(0, 60),
    ah: details.accountHolderName.trim().slice(0, 80),
  };
  if (details.branch?.trim()) out.br = details.branch.trim().slice(0, 80);
  if (details.currency?.trim()) out.cu = details.currency.trim().toUpperCase().slice(0, 6);
  return out;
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
  if (def.eventDate && parseIsoDate(def.eventDate)) compact.ed = def.eventDate.slice(0, 10);
  if (def.attendanceLabels) {
    const cleanLabels = attendanceLabelsOf(def.attendanceLabels);
    compact.al = { p: cleanLabels.positive, n: cleanLabels.negative };
  }
  if (def.createdById?.trim()) compact.ci = def.createdById.trim();
  if (def.createdByName?.trim()) compact.cb = def.createdByName.trim().slice(0, 50);
  if (def.treasurerIds?.length) compact.tr = def.treasurerIds.slice(0, 12);
  const ik = compactIkibina(def.ikibina);
  if (ik) compact.ik = ik;
  const pd = compactPaymentDetails(def.paymentDetails);
  if (pd) compact.pd = pd;
  if (def.initialEntries?.length) {
    const capped = def.initialEntries.slice(0, 100);
    const keepAvatars = capped.length <= 25;
    compact.e = capped.map((entry) => {
      const item: Record<string, unknown> = {
        i: entry.id,
        n: entry.name.trim().slice(0, 60),
        s: entry.status,
      };
      if (entry.amount && entry.amount > 0) item.a = Math.round(entry.amount);
      if (entry.shares && entry.shares > 0) item.sh = Math.max(1, Math.round(entry.shares));
      if (entry.note?.trim()) item.o = entry.note.trim().slice(0, 60);
      if (entry.userId) item.u = entry.userId;
      if (keepAvatars && entry.avatarUrl?.trim()) item.av = entry.avatarUrl.trim().slice(0, 300);
      return item;
    });
  }
  const encoded = encodeUtf8Base64Url(JSON.stringify(compact));
  const summary = `📋 ${def.title.trim()} · ${modeLabel(def.mode)}`;
  return `${summary}\n[[EVENTIS_LIST:${encoded}]]`;
}

/** Encodes a single collaborative list operation into chat message content. */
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
  if (op.shares !== undefined && op.shares > 0) compact.sh = Math.max(1, Math.round(op.shares));
  if (op.status) compact.s = op.status;
  if (op.note !== undefined) compact.o = op.note.trim().slice(0, 60);
  if (op.userId) compact.u = op.userId;
  if (op.avatarUrl?.trim()) compact.av = op.avatarUrl.trim().slice(0, 300);
  if (op.actorName?.trim()) compact.an = op.actorName.trim().slice(0, 50);

  if (op.title?.trim()) compact.t = op.title.trim().slice(0, 100);
  if (op.description !== undefined) compact.d = op.description.trim().slice(0, 180);
  if (op.eventDate !== undefined) {
    compact.ed = op.eventDate && parseIsoDate(op.eventDate) ? op.eventDate.slice(0, 10) : "";
  }
  if (op.attendanceLabels) {
    const cleanLabels = attendanceLabelsOf(op.attendanceLabels);
    compact.al = { p: cleanLabels.positive, n: cleanLabels.negative };
  }
  if (op.currency?.trim()) compact.c = op.currency.trim().toUpperCase().slice(0, 6);
  const ik = compactIkibina(op.ikibina);
  if (ik) compact.ik = ik;
  if (op.paymentDetails !== undefined) compact.pd = compactPaymentDetails(op.paymentDetails);
  if (op.treasurerIds) compact.tr = op.treasurerIds.slice(0, 12);
  if (op.treasurerUserId) compact.tu = op.treasurerUserId;
  if (op.isTreasurer !== undefined) compact.it = op.isTreasurer;
  if (op.payment) {
    compact.pm = {
      i: op.payment.id,
      pi: op.payment.periodId,
      ei: op.payment.entryId,
      u: op.payment.userId,
      mn: op.payment.memberName.slice(0, 60),
      a: Math.round(op.payment.amount),
      s: op.payment.status,
      ...(op.payment.reference ? { rf: op.payment.reference.slice(0, 80) } : {}),
      ...(op.payment.proofNote ? { pn: op.payment.proofNote.slice(0, 140) } : {}),
      ...(op.payment.proofUrl ? { pu: op.payment.proofUrl.slice(0, 400) } : {}),
      sa: op.payment.submittedAt,
    };
  }
  if (op.paymentId) compact.pid = op.paymentId;
  if (op.periodId) compact.per = op.periodId;
  if (op.paymentDecision) compact.dec = op.paymentDecision;
  if (op.rejectionReason?.trim()) compact.rr = op.rejectionReason.trim().slice(0, 140);
  if (op.period) {
    compact.np = {
      i: op.period.id,
      idx: op.period.index,
      lb: op.period.label.slice(0, 80),
      sd: op.period.startDate,
      dd: op.period.dueDate,
      ea: Math.round(op.period.expectedAmountPerMember),
      ...(op.period.payoutRecipientEntryId
        ? { payoutRecipientEntryId: op.period.payoutRecipientEntryId }
        : {}),
      ...(op.period.payoutRecipientName
        ? { payoutRecipientName: op.period.payoutRecipientName }
        : {}),
    };
  }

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
  } else if (op.op === "submit_payment" && op.payment) {
    preview = `💳 ${op.payment.memberName} submitted ${formatListAmount(op.payment.amount, currency)}${listSuffix}`;
  } else if (op.op === "review_payment" && op.paymentDecision) {
    preview =
      op.paymentDecision === "paid"
        ? `✅ ${actor} verified a payment${listSuffix}`
        : op.paymentDecision === "rejected"
          ? `❌ ${actor} rejected a payment${listSuffix}`
          : `🔎 ${actor} marked payment under verification${listSuffix}`;
  } else if (op.op === "update_settings") {
    preview = `⚙️ ${actor} updated list settings${listSuffix}`;
  } else if (op.op === "open_period" && op.period) {
    preview = `📅 ${actor} opened ${op.period.label}${listSuffix}`;
  } else if (op.op === "set_treasurer") {
    preview = `🛡️ ${actor} updated Treasurer role${listSuffix}`;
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
        shares:
          typeof item.sh === "number" && Number.isFinite(item.sh) && item.sh > 0
            ? Math.max(1, Math.round(item.sh))
            : undefined,
        status: sanitizeStatus(item.s),
        note: typeof item.o === "string" && item.o.trim() ? item.o.trim() : undefined,
        userId: typeof item.u === "string" ? item.u : undefined,
        avatarUrl: typeof item.av === "string" && item.av.trim() ? item.av.trim() : undefined,
      }));
    const mode = sanitizeMode(parsed.m);
    const ikibina = sanitizeIkibinaSettings(parsed.ik);
    const paymentDetails = sanitizePaymentDetails(parsed.pd);
    const treasurerIds = Array.isArray(parsed.tr)
      ? parsed.tr.filter((x: unknown): x is string => typeof x === "string" && Boolean(x.trim()))
      : [];

    return {
      id: parsed.id,
      title: parsed.t.trim() || "Group List",
      mode,
      currency:
        typeof parsed.c === "string" && parsed.c.trim()
          ? parsed.c.trim().toUpperCase()
          : "RWF",
      targetAmount: sanitizeAmount(parsed.g),
      suggestedAmount: sanitizeAmount(parsed.p) ?? ikibina?.amountPerMember,
      description:
        typeof parsed.d === "string" && parsed.d.trim() ? parsed.d.trim() : undefined,
      eventDate:
        typeof parsed.ed === "string" && parseIsoDate(parsed.ed)
          ? parsed.ed.slice(0, 10)
          : undefined,
      attendanceLabels: sanitizeAttendanceLabels(parsed.al),
      createdById:
        (typeof parsed.ci === "string" && parsed.ci.trim()) ||
        fallbackMeta?.senderId,
      createdByName:
        (typeof parsed.cb === "string" && parsed.cb.trim()) ||
        fallbackMeta?.senderName,
      createdAt: fallbackMeta?.sentAt || new Date().toISOString(),
      treasurerIds,
      ikibina,
      paymentDetails,
      initialEntries,
    };
  } catch {
    return null;
  }
}

const VALID_OPS = new Set([
  "upsert",
  "status",
  "remove",
  "update_settings",
  "submit_payment",
  "review_payment",
  "open_period",
  "set_treasurer",
]);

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
      !VALID_OPS.has(parsed.op)
    ) {
      return null;
    }
    const payment = parsed.pm ? sanitizePaymentSubmission(parsed.pm) : null;
    const period = parsed.np ? sanitizePeriod(parsed.np) : null;
    return {
      listId: parsed.l,
      op: parsed.op,
      entryId: parsed.e,
      name: typeof parsed.n === "string" ? parsed.n.trim() : undefined,
      amount: parsed.a === undefined ? undefined : sanitizeAmount(parsed.a),
      shares:
        typeof parsed.sh === "number" &&
        Number.isFinite(parsed.sh) &&
        parsed.sh > 0
          ? Math.max(1, Math.round(parsed.sh))
          : undefined,
      status: parsed.s ? sanitizeStatus(parsed.s) : undefined,
      note: typeof parsed.o === "string" ? parsed.o.trim() : undefined,
      userId: typeof parsed.u === "string" ? parsed.u : undefined,
      avatarUrl:
        typeof parsed.av === "string" && parsed.av.trim()
          ? parsed.av.trim()
          : undefined,
      actorName: typeof parsed.an === "string" ? parsed.an.trim() : undefined,
      title: typeof parsed.t === "string" ? parsed.t.trim() : undefined,
      description: typeof parsed.d === "string" ? parsed.d.trim() : undefined,
      eventDate:
        typeof parsed.ed === "string"
          ? parseIsoDate(parsed.ed)
            ? parsed.ed.slice(0, 10)
            : ""
          : undefined,
      attendanceLabels: sanitizeAttendanceLabels(parsed.al),
      currency:
        typeof parsed.c === "string" && parsed.c.trim()
          ? parsed.c.trim().toUpperCase()
          : undefined,
      ikibina: sanitizeIkibinaSettings(parsed.ik),
      paymentDetails:
        parsed.pd === null ? null : sanitizePaymentDetails(parsed.pd),
      treasurerIds: Array.isArray(parsed.tr)
        ? parsed.tr.filter((x: unknown): x is string => typeof x === "string")
        : undefined,
      treasurerUserId: typeof parsed.tu === "string" ? parsed.tu : undefined,
      isTreasurer: typeof parsed.it === "boolean" ? parsed.it : undefined,
      payment: payment ?? undefined,
      paymentId: typeof parsed.pid === "string" ? parsed.pid : undefined,
      periodId: typeof parsed.per === "string" ? parsed.per : undefined,
      paymentDecision:
        parsed.dec === "paid" ||
        parsed.dec === "verification" ||
        parsed.dec === "rejected"
          ? parsed.dec
          : undefined,
      rejectionReason: typeof parsed.rr === "string" ? parsed.rr.trim() : undefined,
      period: period ?? undefined,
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
  now: Date = new Date(),
): {
  listsByMessageId: Record<string, ResolvedChatList>;
  listsById: Record<string, ResolvedChatList>;
  latestActiveList: ResolvedChatList | null;
  visibleMessages: T[];
} {
  const chronological = [...messages].sort((a, b) => {
    const diff = Date.parse(a.sentAt) - Date.parse(b.sentAt);
    return Number.isNaN(diff) ? 0 : diff;
  });

  type MutableState = {
    def: ChatListDefinition;
    messageId: string;
    entries: Map<string, ChatListEntry>;
    order: string[];
    periods: Map<string, IkibinaPeriod>;
    payments: Map<string, IkibinaPaymentSubmission>;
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
          shares: init.shares,
          status: init.status,
          note: init.note,
          userId: init.userId,
          addedById: msg.senderId,
          updatedAt: msg.sentAt,
          updatedByName: listDef.createdByName,
        });
        order.push(init.id);
      }
      const periods = new Map<string, IkibinaPeriod>();
      for (const p of listDef.periods ?? []) periods.set(p.id, p);
      const payments = new Map<string, IkibinaPaymentSubmission>();
      for (const pm of listDef.payments ?? []) payments.set(pm.id, pm);

      stateByListId.set(listDef.id, {
        def: listDef,
        messageId: msg.id,
        entries,
        order,
        periods,
        payments,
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
        const shares = op.shares !== undefined ? op.shares : existing?.shares;
        const note =
          op.note !== undefined ? op.note || undefined : existing?.note;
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
          shares,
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
      } else if (op.op === "update_settings") {
        state.def = {
          ...state.def,
          ...(op.title ? { title: op.title } : {}),
          ...(op.description !== undefined
            ? { description: op.description || undefined }
            : {}),
          ...(op.eventDate !== undefined
            ? {
                eventDate:
                  op.eventDate && parseIsoDate(op.eventDate)
                    ? op.eventDate.slice(0, 10)
                    : undefined,
              }
            : {}),
          ...(op.attendanceLabels
            ? { attendanceLabels: op.attendanceLabels }
            : {}),
          ...(op.currency ? { currency: op.currency } : {}),
          ...(op.ikibina
            ? {
                ikibina: op.ikibina,
                suggestedAmount: op.ikibina.amountPerMember,
              }
            : {}),
          ...(op.paymentDetails !== undefined
            ? { paymentDetails: op.paymentDetails ?? undefined }
            : {}),
          ...(op.treasurerIds ? { treasurerIds: op.treasurerIds } : {}),
        };
        state.lastUpdatedAt = msg.sentAt;
        state.lastActivityLabel = `${actorName} updated list settings`;
      } else if (op.op === "set_treasurer" && op.treasurerUserId) {
        const current = new Set(state.def.treasurerIds ?? []);
        if (op.isTreasurer === false) current.delete(op.treasurerUserId);
        else current.add(op.treasurerUserId);
        state.def = { ...state.def, treasurerIds: [...current] };
        state.lastUpdatedAt = msg.sentAt;
        state.lastActivityLabel = `${actorName} updated Treasurer role`;
      } else if (op.op === "open_period" && op.period) {
        // Never overwrite an existing period — only add if new.
        if (!state.periods.has(op.period.id)) {
          state.periods.set(op.period.id, op.period);
          state.lastUpdatedAt = msg.sentAt;
          state.lastActivityLabel = `${actorName} opened ${op.period.label}`;
        }
      } else if (op.op === "submit_payment" && op.payment) {
        const submitted: IkibinaPaymentSubmission = {
          ...op.payment,
          submittedAt: op.payment.submittedAt || msg.sentAt,
          submittedById: op.payment.submittedById || msg.senderId,
          submittedByName: op.payment.submittedByName || actorName,
        };
        state.payments.set(submitted.id, submitted);
        state.lastUpdatedAt = msg.sentAt;
        state.lastActivityLabel = `${submitted.memberName} submitted ${formatListAmount(submitted.amount, state.def.currency)}`;
      } else if (op.op === "review_payment" && op.paymentId && op.paymentDecision) {
        const existing = state.payments.get(op.paymentId);
        if (existing) {
          state.payments.set(op.paymentId, {
            ...existing,
            status: op.paymentDecision,
            reviewedAt: msg.sentAt,
            reviewedById: msg.senderId,
            reviewedByName: actorName,
            rejectionReason:
              op.paymentDecision === "rejected"
                ? op.rejectionReason || undefined
                : undefined,
          });
          state.lastUpdatedAt = msg.sentAt;
          state.lastActivityLabel =
            op.paymentDecision === "paid"
              ? `${actorName} verified ${existing.memberName}'s payment`
              : op.paymentDecision === "rejected"
                ? `${actorName} rejected ${existing.memberName}'s payment`
                : `${actorName} marked ${existing.memberName}'s payment under verification`;
        }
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

    let resolvedPeriods: IkibinaPeriodSummary[] | undefined;
    let ikibinaDashboard: IkibinaDashboardSummary | undefined;
    let periods: IkibinaPeriod[] | undefined = [...state.periods.values()];
    const payments = [...state.payments.values()];

    if (state.def.mode === "ikibina") {
      const settings: IkibinaSettings = state.def.ikibina ?? {
        frequency: "monthly",
        amountPerMember: state.def.suggestedAmount ?? 0,
        startDate: todayIsoDate(now),
      };
      const computed = computeIkibinaSummary(
        settings,
        entries,
        periods,
        payments,
        now,
      );
      periods = computed.periods;
      resolvedPeriods = computed.resolvedPeriods;
      ikibinaDashboard = computed.dashboard;
      paidCount = computed.dashboard.paidMembersCount;
      pendingCount = Math.max(0, entries.length - paidCount);
      totalCollected = computed.dashboard.totalConfirmedCollected;
      totalPledged = computed.dashboard.totalExpected;
    }

    const remainingBalance =
      state.def.mode === "ikibina" && ikibinaDashboard
        ? ikibinaDashboard.totalOutstanding
        : state.def.mode === "contribution"
          ? state.def.targetAmount && state.def.targetAmount > 0
            ? Math.max(0, state.def.targetAmount - totalCollected)
            : Math.max(0, totalPledged - totalCollected)
          : 0;

    let progressPercent = 0;
    if (state.def.mode === "ikibina" && ikibinaDashboard) {
      progressPercent =
        ikibinaDashboard.totalExpected > 0
          ? Math.min(
              100,
              Math.round(
                (ikibinaDashboard.totalConfirmedCollected /
                  ikibinaDashboard.totalExpected) *
                  100,
              ),
            )
          : 0;
    } else if (
      state.def.mode === "contribution" &&
      state.def.targetAmount &&
      state.def.targetAmount > 0
    ) {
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
      const activeTotal =
        state.def.mode === "attendance" ? entries.length : paidCount + pendingCount;
      progressPercent =
        activeTotal > 0 ? Math.round((paidCount / activeTotal) * 100) : 0;
    }

    const resolved: ResolvedChatList = {
      ...state.def,
      messageId: state.messageId,
      source: "message",
      entries,
      periods,
      payments,
      resolvedPeriods,
      ikibinaDashboard,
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
  if (list.mode === "ikibina" && list.ikibinaDashboard) {
    const d = list.ikibinaDashboard;
    lines.push(
      `Group Savings · ${d.currentPeriodLabel} (Due ${formatShortIsoDate(d.currentPeriodDueDate)})`,
    );
    lines.push(
      `Confirmed: ${formatListAmountOrZero(d.totalConfirmedCollected, list.currency)} / ${formatListAmountOrZero(d.totalExpected, list.currency)} · Outstanding: ${formatListAmountOrZero(d.totalOutstanding, list.currency)}`,
    );
    if (d.awaitingVerificationCount > 0) {
      lines.push(
        `Awaiting verification: ${formatListAmountOrZero(d.awaitingVerificationAmount, list.currency)} (${d.awaitingVerificationCount})`,
      );
    }
    if (list.paymentDetails) {
      lines.push(
        `Pay via: ${formatPaymentDetailsCopyText(list.paymentDetails, list.currency)}`,
      );
    }
    lines.push("");
    const activePeriod = list.resolvedPeriods?.find(
      (p) => p.period.id === d.currentPeriodId,
    );
    if (!activePeriod || activePeriod.records.length === 0) {
      lines.push("No participants yet.");
    } else {
      activePeriod.records.forEach((rec, index) => {
        const icon =
          rec.status === "paid"
            ? "✅"
            : rec.status === "overdue" || rec.status === "rejected"
              ? "❌"
              : "⏳";
        lines.push(
          `${index + 1}. ${rec.memberName} — ${formatListAmountOrZero(rec.verifiedPaidAmount, list.currency)} / ${formatListAmountOrZero(rec.expectedAmount, list.currency)} ${icon} ${ikibinaStatusLabel(rec.status)}`,
        );
      });
    }
    return lines.join("\n");
  }

  if (list.mode === "contribution") {
    const collected =
      formatListAmount(list.totalCollected, list.currency) || `0 ${list.currency}`;
    const goalBit = list.targetAmount
      ? ` / ${formatListAmount(list.targetAmount, list.currency)}`
      : "";
    const remainingBit =
      list.remainingBalance > 0
        ? ` · Remaining: ${formatListAmount(list.remainingBalance, list.currency)}`
        : "";
    lines.push(
      `Collected: ${collected}${goalBit}${remainingBit} (${list.paidCount} paid · ${list.pendingCount} pending)`,
    );
    if (list.paymentDetails) {
      lines.push(
        `Pay via: ${formatPaymentDetailsCopyText(list.paymentDetails, list.currency)}`,
      );
    }
  } else if (list.mode === "attendance") {
    const labels = attendanceLabelsOf(list.attendanceLabels);
    const cd = formatEventCountdown(list.eventDate);
    if (cd) {
      lines.push(`Event date: ${cd.dateLabel} (${cd.countdownLabel})`);
    }
    const pendingBit =
      list.pendingCount > 0 ? ` · ${list.pendingCount} pending` : "";
    lines.push(
      `${list.paidCount} ${labels.positive.toLowerCase()} · ${list.declinedCount} ${labels.negative.toLowerCase()}${pendingBit}`,
    );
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
        `${index + 1}. ${entry.name}${amt} ${icon} ${statusLabelForMode(list.mode, entry.status, list.attendanceLabels)}${note}`,
      );
    });
  }
  return lines.join("\n");
}
