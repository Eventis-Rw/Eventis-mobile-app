import AsyncStorage from "@react-native-async-storage/async-storage";

export const VIEW_ONCE_TAG = "[[eventis_view_once]]";

const STORAGE_PREFIX = "@eventis:view_once_opened:v1:";

function storageKey(userId?: string | null) {
  return `${STORAGE_PREFIX}${userId ?? "anon"}`;
}

export function isViewOnceContent(text?: string | null): boolean {
  return Boolean(text && text.includes(VIEW_ONCE_TAG));
}

export function encodeViewOnceContent(caption?: string): string {
  const clean = (caption ?? "").replace(VIEW_ONCE_TAG, "").trim();
  return clean ? `${VIEW_ONCE_TAG} ${clean}` : VIEW_ONCE_TAG;
}

export function stripViewOnceTag(text?: string | null): string {
  if (!text) return "";
  return text.replace(VIEW_ONCE_TAG, "").trim();
}

export async function readOpenedViewOnceIds(
  userId?: string | null,
): Promise<Set<string>> {
  try {
    const raw = await AsyncStorage.getItem(storageKey(userId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((v): v is string => typeof v === "string"))
      : new Set();
  } catch {
    return new Set();
  }
}

export async function markViewOnceOpened(
  userId: string | null | undefined,
  messageId: string,
): Promise<Set<string>> {
  const current = await readOpenedViewOnceIds(userId);
  current.add(messageId);
  const next = [...current].slice(-500);
  try {
    await AsyncStorage.setItem(storageKey(userId), JSON.stringify(next));
  } catch {
    // Non-fatal; in-memory set still prevents reopening in this session.
  }
  return new Set(next);
}
