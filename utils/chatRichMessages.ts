import type { ChatMessage } from "@/services/chatService";
import { stripChatListTags } from "@/utils/chatLists";

export type RichCallStatus = "MISSED" | "ENDED" | "REJECTED" | "CANCELLED";

export type RichCallInfo = {
  type: "VOICE" | "VIDEO";
  status: RichCallStatus;
  durationSec?: number;
};

export type RichStoryReply = NonNullable<ChatMessage["storyReply"]> & {
  storyText?: string;
};

export type GroupEventAction =
  | "member_added"
  | "joined_by_code"
  | "joined_group"
  | "member_removed"
  | "member_banned"
  | "member_left"
  | "role_promoted"
  | "role_demoted"
  | "ownership_transferred"
  | "group_updated";

export type RichGroupEvent = {
  action: GroupEventAction;
  actorName: string;
  actorId?: string;
  targetNames?: string[];
  targetIds?: string[];
  customText?: string;
};

export type FormatGroupEventOptions = {
  currentUserId?: string;
  isOutgoing?: boolean;
};

export type RichPrivateReply = {
  groupName: string;
  senderName: string;
  quotedText: string;
  groupId?: string;
  messageId?: string;
};

const STORY_TAG_REGEX = /\n?\[\[EVENTIS_STORY:([^\]]+)\]\]\s*$/;
const CALL_TAG_REGEX = /\n?\[\[EVENTIS_CALL:(VOICE|VIDEO):(MISSED|ENDED|REJECTED|CANCELLED)(?::(\d+))?\]\]\s*$/;
const GROUP_EVENT_TAG_REGEX = /\n?\[\[EVENTIS_GROUP_EVENT:([^\]]+)\]\]\s*$/;
const PRIVATE_REPLY_TAG_REGEX = /\n?\[\[EVENTIS_PRIVATE_REPLY:([^\]]+)\]\]\s*$/;

const B64_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** Slices a string by Unicode code points so we never split a UTF-16 surrogate pair (emojis). */
function safeSlice(input: string, maxCodePoints: number): string {
  if (input.length <= maxCodePoints) return input;
  return Array.from(input).slice(0, maxCodePoints).join("");
}

/** Strips any lone UTF-16 surrogates so encodeURIComponent never throws URIError. */
function stripLoneSurrogates(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += input[i] + input[i + 1];
        i += 1;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      // Skip stray low surrogate.
    } else {
      out += input[i];
    }
  }
  return out;
}

function encodeUtf8Base64Url(input: string): string {
  const safeInput = stripLoneSurrogates(input);
  const bytes = encodeURIComponent(safeInput).replace(/%([0-9A-F]{2})/g, (_, p1) =>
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
    const clean = encoded.replace(/=+$/g, "").replace(/\+/g, "-").replace(/\//g, "_");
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

export function formatCallDurationLabel(durationSec?: number): string {
  if (!durationSec || durationSec <= 0) return "";
  const mins = Math.floor(durationSec / 60);
  const secs = durationSec % 60;
  if (mins === 0) return `${secs} sec`;
  if (secs === 0) return `${mins} min`;
  return `${mins} min ${secs} sec`;
}

/** Encodes a story reply into message content so both sender and story owner render the full story card. */
export function encodeStoryReplyContent(
  text: string,
  storyReply: RichStoryReply,
): string {
  const cleanText = text.trim() || storyReply.reaction || "Replied to story";
  const compact: Record<string, string> = {
    i: storyReply.storyId || "story",
    t: storyReply.mediaType || "image",
    o: storyReply.ownerName || "Story",
  };
  if (storyReply.mediaUrl) compact.u = storyReply.mediaUrl;
  if (storyReply.reaction) compact.r = storyReply.reaction;
  if (storyReply.storyText) compact.s = storyReply.storyText.slice(0, 140);
  if (typeof storyReply.expiresAt === "number" && Number.isFinite(storyReply.expiresAt)) {
    compact.e = String(Math.round(storyReply.expiresAt));
  }
  const encoded = encodeUtf8Base64Url(JSON.stringify(compact));
  return `${cleanText}\n[[EVENTIS_STORY:${encoded}]]`;
}

export function formatTargetList(names?: string[]): string {
  const clean = (names ?? []).map((n) => n.trim()).filter(Boolean);
  if (clean.length === 0) return "someone";
  if (clean.length === 1) return clean[0];
  if (clean.length === 2) return `${clean[0]} and ${clean[1]}`;
  return `${clean[0]}, ${clean[1]} and ${clean.length - 2} other${clean.length - 2 === 1 ? "" : "s"}`;
}

export function formatGroupEventText(
  event: RichGroupEvent,
  options?: FormatGroupEventOptions,
): string {
  if (event.customText?.trim()) return event.customText.trim();
  const currentUserId = options?.currentUserId?.trim();
  const actorIsMe = Boolean(
    options?.isOutgoing ||
      (currentUserId && event.actorId && event.actorId === currentUserId),
  );
  const actor = actorIsMe ? "You" : event.actorName?.trim() || "Someone";
  const resolvedTargetNames = (event.targetNames ?? []).map((name, idx) => {
    const tid = event.targetIds?.[idx];
    if (currentUserId && tid && tid === currentUserId) return "you";
    return name;
  });
  const targets = formatTargetList(resolvedTargetNames);
  switch (event.action) {
    case "member_added":
      return `${actor} added ${targets}`;
    case "joined_by_code":
      return `${actor} joined using the invite code`;
    case "joined_group":
      return `${actor} joined the group`;
    case "member_removed":
      return `${actor} removed ${targets}`;
    case "member_banned":
      return `${actor} banned ${targets} from the group`;
    case "member_left":
      return `${actor} left the group`;
    case "role_promoted":
      return `${actor} made ${targets} an admin`;
    case "role_demoted":
      return `${actor} removed ${targets} as admin`;
    case "ownership_transferred":
      return `${actor} made ${targets} the group owner`;
    case "group_updated":
      return `${actor} updated the group info`;
    default:
      return `${actor} updated the group`;
  }
}

/** Encodes a group membership/admin activity event so every participant sees it in the chat timeline. */
export function encodeGroupEventContent(event: RichGroupEvent): string {
  const humanText = formatGroupEventText(event);
  const compact: Record<string, unknown> = {
    a: event.action,
    n: safeSlice(event.actorName || "Someone", 60),
  };
  if (event.actorId) {
    compact.ai = event.actorId;
  }
  if (event.targetNames && event.targetNames.length > 0) {
    compact.t = event.targetNames.slice(0, 8).map((v) => safeSlice(v, 60));
  }
  if (event.targetIds && event.targetIds.length > 0) {
    compact.ti = event.targetIds.slice(0, 8);
  }
  if (event.customText) {
    compact.c = safeSlice(event.customText, 140);
  }
  const encoded = encodeUtf8Base64Url(JSON.stringify(compact));
  return `${humanText}\n[[EVENTIS_GROUP_EVENT:${encoded}]]`;
}

/** Encodes a voice/video call record into message content so missed, declined, and answered calls render like WhatsApp. */
export function encodeCallLogContent(callInfo: RichCallInfo): string {
  const typeLabel = callInfo.type === "VIDEO" ? "Video call" : "Voice call";
  const humanText =
    callInfo.status === "MISSED"
      ? callInfo.type === "VIDEO"
        ? "Missed video call"
        : "Missed voice call"
      : callInfo.status === "ENDED" && callInfo.durationSec
        ? `${typeLabel} · ${formatCallDurationLabel(callInfo.durationSec)}`
        : callInfo.status === "CANCELLED"
          ? `${typeLabel} · No answer`
          : callInfo.status === "REJECTED"
            ? `${typeLabel} · Declined`
            : typeLabel;
  const dur =
    callInfo.durationSec && callInfo.durationSec > 0
      ? `:${Math.round(callInfo.durationSec)}`
      : "";
  return `${humanText}\n[[EVENTIS_CALL:${callInfo.type}:${callInfo.status}${dur}]]`;
}

/** In-memory one-shot handoff for "Reply privately" so arbitrary quoted text never breaks URL query params. */
const pendingPrivateReplies = new Map<string, RichPrivateReply>();

export function setPendingPrivateReply(
  conversationId: string,
  payload: RichPrivateReply,
): void {
  pendingPrivateReplies.set(conversationId, payload);
}

export function consumePendingPrivateReply(
  conversationId: string,
): RichPrivateReply | null {
  const item = pendingPrivateReplies.get(conversationId) ?? null;
  if (item) pendingPrivateReplies.delete(conversationId);
  return item;
}

/** Encodes a private reply to a group message so both sender and recipient see the quoted group message card in their 1:1 chat. */
export function encodePrivateReplyContent(
  text: string,
  privateReply: RichPrivateReply,
): string {
  const cleanText = text.trim();
  const compact: Record<string, string> = {
    g: safeSlice(privateReply.groupName || "Group", 60),
    s: safeSlice(privateReply.senderName || "Member", 60),
    q: safeSlice(privateReply.quotedText || "Message", 180),
  };
  if (privateReply.groupId) compact.gid = privateReply.groupId;
  if (privateReply.messageId) compact.mid = privateReply.messageId;
  const encoded = encodeUtf8Base64Url(JSON.stringify(compact));
  return `${cleanText}\n[[EVENTIS_PRIVATE_REPLY:${encoded}]]`;
}

/** Extracts structured storyReply, callInfo, groupEvent, or privateReply metadata from raw server message content and returns clean display text. */
export function parseRichMessageContent(raw: string | null | undefined): {
  text: string;
  storyReply?: RichStoryReply;
  callInfo?: RichCallInfo;
  groupEvent?: RichGroupEvent;
  privateReply?: RichPrivateReply;
} {
  if (!raw) return { text: "" };

  const privateReplyMatch = PRIVATE_REPLY_TAG_REGEX.exec(raw);
  if (privateReplyMatch) {
    const cleanText = raw.replace(PRIVATE_REPLY_TAG_REGEX, "").trim();
    const decoded = decodeUtf8Base64Url(privateReplyMatch[1]);
    if (decoded) {
      try {
        const parsed = JSON.parse(decoded) as Record<string, string>;
        if (parsed && typeof parsed.q === "string") {
          return {
            text: cleanText,
            privateReply: {
              groupName: parsed.g || "Group",
              senderName: parsed.s || "Member",
              quotedText: parsed.q || "Message",
              ...(parsed.gid ? { groupId: parsed.gid } : {}),
              ...(parsed.mid ? { messageId: parsed.mid } : {}),
            },
          };
        }
      } catch {
        // Ignore malformed tag.
      }
    }
    return { text: cleanText };
  }

  const groupEventMatch = GROUP_EVENT_TAG_REGEX.exec(raw);
  if (groupEventMatch) {
    const cleanText = raw.replace(GROUP_EVENT_TAG_REGEX, "").trim();
    const decoded = decodeUtf8Base64Url(groupEventMatch[1]);
    if (decoded) {
      try {
        const parsed = JSON.parse(decoded) as {
          a?: string;
          n?: string;
          ai?: string;
          t?: unknown;
          ti?: unknown;
          c?: string;
        };
        if (parsed && typeof parsed.a === "string") {
          const targets = Array.isArray(parsed.t)
            ? parsed.t.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
            : undefined;
          const targetIds = Array.isArray(parsed.ti)
            ? parsed.ti.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
            : undefined;
          const groupEvent: RichGroupEvent = {
            action: parsed.a as GroupEventAction,
            actorName: typeof parsed.n === "string" && parsed.n.trim() ? parsed.n.trim() : "Someone",
            ...(typeof parsed.ai === "string" && parsed.ai.trim() ? { actorId: parsed.ai.trim() } : {}),
            ...(targets && targets.length > 0 ? { targetNames: targets } : {}),
            ...(targetIds && targetIds.length > 0 ? { targetIds } : {}),
            ...(typeof parsed.c === "string" && parsed.c.trim() ? { customText: parsed.c.trim() } : {}),
          };
          return {
            text: formatGroupEventText(groupEvent),
            groupEvent,
          };
        }
      } catch {
        // Ignore malformed tag.
      }
    }
    return { text: cleanText };
  }

  const storyMatch = STORY_TAG_REGEX.exec(raw);
  if (storyMatch) {
    const cleanText = raw.replace(STORY_TAG_REGEX, "").trim();
    const decoded = decodeUtf8Base64Url(storyMatch[1]);
    if (decoded) {
      try {
        const parsed = JSON.parse(decoded) as Record<string, string>;
        if (parsed && typeof parsed.i === "string") {
          const mediaType =
            parsed.t === "video" || parsed.t === "text" ? parsed.t : "image";
          const parsedExpires = parsed.e ? Number(parsed.e) : NaN;
          return {
            text: cleanText,
            storyReply: {
              storyId: parsed.i,
              mediaType,
              ownerName: parsed.o || "Story",
              ...(parsed.u ? { mediaUrl: parsed.u } : {}),
              ...(parsed.r ? { reaction: parsed.r } : {}),
              ...(parsed.s ? { storyText: parsed.s } : {}),
              ...(Number.isFinite(parsedExpires) && parsedExpires > 0
                ? { expiresAt: parsedExpires }
                : {}),
            },
          };
        }
      } catch {
        // Ignore malformed tag.
      }
    }
    return { text: cleanText };
  }

  const callMatch = CALL_TAG_REGEX.exec(raw);
  if (callMatch) {
    const type = callMatch[1] as "VOICE" | "VIDEO";
    const status = callMatch[2] as RichCallStatus;
    const durationSec = callMatch[3] ? parseInt(callMatch[3], 10) : undefined;
    return {
      text: "",
      callInfo: {
        type,
        status,
        ...(durationSec && Number.isFinite(durationSec) ? { durationSec } : {}),
      },
    };
  }

  return { text: raw };
}

/** Strips any hidden Eventis rich-message tags for clean notification and chat-list previews. */
export function stripRichMessageTags(
  raw: string | null | undefined,
  options?: FormatGroupEventOptions,
): string {
  if (!raw) return "";
  const parsed = parseRichMessageContent(raw);
  if (parsed.privateReply) {
    return parsed.text || parsed.privateReply.quotedText;
  }
  if (parsed.groupEvent) {
    return formatGroupEventText(parsed.groupEvent, options);
  }
  if (parsed.storyReply) {
    if (parsed.storyReply.reaction && parsed.text === parsed.storyReply.reaction) {
      return `Reacted ${parsed.storyReply.reaction} to story`;
    }
    return parsed.text ? `Replied to story: ${parsed.text}` : "Replied to story";
  }
  if (parsed.callInfo) {
    const c = parsed.callInfo;
    if (c.status === "MISSED") {
      return c.type === "VIDEO" ? "Missed video call" : "Missed voice call";
    }
    const base = c.type === "VIDEO" ? "Video call" : "Voice call";
    if (c.status === "ENDED" && c.durationSec) {
      return `${base} · ${formatCallDurationLabel(c.durationSec)}`;
    }
    if (c.status === "CANCELLED") return `${base} · No answer`;
    if (c.status === "REJECTED") return `${base} · Declined`;
    return base;
  }
  return stripChatListTags(raw);
}
