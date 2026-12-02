/**
 * Pure helpers for formatting and parsing Eventis group / multi-party call
 * invite messages sent over standard chat conversations.
 */

export type GroupCallInvite = {
  type: "VOICE" | "VIDEO";
  roomName: string;
};

const INVITE_TAG_RE = /\[eventis-call:(VOICE|VIDEO):([a-zA-Z0-9_-]{6,96})\]/;

/** Maximum age (ms) for a group call invite to appear in the top "Join ongoing call" banner. */
export const ACTIVE_GROUP_CALL_WINDOW_MS = 45 * 60 * 1000;

export function makeGroupCallRoomName(seed: string): string {
  const safeSeed = seed.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 28) || "room";
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return `evcall-${safeSeed}-${suffix}`;
}

export function formatGroupCallInvite(type: "VOICE" | "VIDEO", roomName: string): string {
  const label = type === "VIDEO" ? "Group video call · Tap to join" : "Group voice call · Tap to join";
  return `${type === "VIDEO" ? "🎥" : "📞"} ${label}\n[eventis-call:${type}:${roomName}]`;
}

export function parseGroupCallInvite(text: string | undefined | null): GroupCallInvite | null {
  if (!text) return null;
  const match = INVITE_TAG_RE.exec(text);
  if (!match) return null;
  return {
    type: match[1] as "VOICE" | "VIDEO",
    roomName: match[2],
  };
}

export function stripGroupCallTag(text: string | undefined | null): string {
  if (!text) return "";
  const invite = parseGroupCallInvite(text);
  if (!invite) return text;
  return invite.type === "VIDEO" ? "🎥 Group video call" : "📞 Group voice call";
}

export type MinimalInviteMessage = {
  id: string;
  text: string;
  createdAt: string;
  deleted?: boolean;
  senderName?: string;
};

/**
 * Finds the most recent group call invite message within the active window.
 * Works regardless of whether `messages` is newest-first or oldest-first.
 */
export function findRecentGroupCallInvite<T extends MinimalInviteMessage>(
  messages: T[],
  now: number = Date.now(),
): (GroupCallInvite & { message: T }) | null {
  let newest: (GroupCallInvite & { message: T; ts: number }) | null = null;
  for (const message of messages) {
    if (message.deleted) continue;
    const invite = parseGroupCallInvite(message.text);
    if (!invite) continue;
    const ts = Date.parse(message.createdAt);
    if (Number.isNaN(ts) || now - ts > ACTIVE_GROUP_CALL_WINDOW_MS) continue;
    if (!newest || ts > newest.ts) {
      newest = { ...invite, message, ts };
    }
  }
  if (!newest) return null;
  return { type: newest.type, roomName: newest.roomName, message: newest.message };
}
