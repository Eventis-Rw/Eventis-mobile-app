import AsyncStorage from "@react-native-async-storage/async-storage";

/** Sent messages can be edited within 15 minutes of sending. */
export const EDIT_MESSAGE_WINDOW_MS = 15 * 60 * 1000;

/** Sent messages can be deleted for everyone within 1 hour of sending. */
export const DELETE_FOR_EVERYONE_WINDOW_MS = 60 * 60 * 1000;

export function messageAgeMs(sentAt?: string | null, now = Date.now()): number {
  if (!sentAt) return Number.POSITIVE_INFINITY;
  const ts = Date.parse(sentAt);
  if (Number.isNaN(ts)) return Number.POSITIVE_INFINITY;
  return Math.max(0, now - ts);
}

export function canEditMessage(sentAt?: string | null, now = Date.now()): boolean {
  return messageAgeMs(sentAt, now) <= EDIT_MESSAGE_WINDOW_MS;
}

export function canDeleteForEveryone(sentAt?: string | null, now = Date.now()): boolean {
  return messageAgeMs(sentAt, now) <= DELETE_FOR_EVERYONE_WINDOW_MS;
}

export function formatRemainingTimeWindow(
  sentAt: string | undefined | null,
  windowMs: number,
  now = Date.now(),
): string | null {
  const remaining = windowMs - messageAgeMs(sentAt, now);
  if (remaining <= 0) return null;
  const mins = Math.ceil(remaining / 60_000);
  if (mins >= 60) return "1h left";
  return `${mins}m left`;
}

// ---------------------------------------------------------------------------
// Per-user persisted "Delete for me" hidden message IDs
// ---------------------------------------------------------------------------

const HIDDEN_STORAGE_PREFIX = "@eventis:hidden_messages:v1:";

function storageKey(scope: "eventis" | "findlove", userId?: string | null): string {
  return `${HIDDEN_STORAGE_PREFIX}${scope}:${userId ?? "anon"}`;
}

export async function readHiddenMessageIds(
  scope: "eventis" | "findlove",
  userId?: string | null,
): Promise<Set<string>> {
  try {
    const raw = await AsyncStorage.getItem(storageKey(scope, userId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((v): v is string => typeof v === "string")) : new Set();
  } catch {
    return new Set();
  }
}

export async function hideMessageForMe(
  scope: "eventis" | "findlove",
  userId: string | null | undefined,
  messageId: string,
): Promise<Set<string>> {
  const current = await readHiddenMessageIds(scope, userId);
  current.add(messageId);
  try {
    await AsyncStorage.setItem(storageKey(scope, userId), JSON.stringify([...current]));
  } catch {
    // Keep in-memory hiding active even if storage quota is tight.
  }
  return current;
}
