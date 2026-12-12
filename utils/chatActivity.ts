export type ChatActivityKind = "typing" | "recording" | "recording_video";

export interface ChatActivityEntry {
  conversationId: string;
  userId: string;
  userName?: string;
  kind: ChatActivityKind;
  updatedAt: number;
}

export const CHAT_ACTIVITY_TTL_MS = 6000;

export function firstNameOf(name?: string | null): string {
  const trimmed = name?.trim();
  if (!trimmed) return "Someone";
  return trimmed.split(/\s+/)[0] || trimmed;
}

/**
 * Removes expired activity entries and drops empty conversation keys.
 */
export function pruneExpiredActivities(
  map: Record<string, ChatActivityEntry[]>,
  now = Date.now(),
  ttlMs = CHAT_ACTIVITY_TTL_MS,
): Record<string, ChatActivityEntry[]> {
  let changed = false;
  const next: Record<string, ChatActivityEntry[]> = {};
  for (const [conversationId, entries] of Object.entries(map)) {
    const fresh = entries.filter((entry) => now - entry.updatedAt < ttlMs);
    if (fresh.length !== entries.length) changed = true;
    if (fresh.length > 0) {
      next[conversationId] = fresh;
    } else if (entries.length > 0) {
      changed = true;
    }
  }
  return changed ? next : map;
}

/**
 * Formats a concise WhatsApp-style status hint for typing, recording voice notes,
 * or recording videos in both 1-on-1 chats and group chats.
 */
export function formatChatActivityLabel(
  entries: readonly ChatActivityEntry[] | undefined,
  isGroup: boolean,
  resolveName?: (userId: string, fallback?: string) => string,
): { label: string; kind: ChatActivityKind } | null {
  if (!entries || entries.length === 0) return null;

  const recordingVideo = entries.filter((e) => e.kind === "recording_video");
  const recording = entries.filter((e) => e.kind === "recording");
  const typing = entries.filter((e) => e.kind === "typing");

  if (!isGroup) {
    if (recordingVideo.length > 0) {
      return { label: "Recording video…", kind: "recording_video" };
    }
    if (recording.length > 0) {
      return { label: "Recording voice note…", kind: "recording" };
    }
    if (typing.length > 0) {
      return { label: "Typing…", kind: "typing" };
    }
    return null;
  }

  const nameOf = (entry: ChatActivityEntry) =>
    firstNameOf(resolveName ? resolveName(entry.userId, entry.userName) : entry.userName);

  const formatNames = (list: ChatActivityEntry[], singularVerb: string, pluralVerb: string) => {
    if (list.length === 1) {
      return `${nameOf(list[0])} ${singularVerb}`;
    }
    if (list.length === 2) {
      return `${nameOf(list[0])} and ${nameOf(list[1])} ${pluralVerb}`;
    }
    return `${nameOf(list[0])} and ${list.length - 1} others ${pluralVerb}`;
  };

  if (recordingVideo.length > 0 && recording.length > 0) {
    return {
      label: `${nameOf(recordingVideo[0])} is recording a video, ${nameOf(recording[0])} is recording a voice note…`,
      kind: "recording_video",
    };
  }
  if (recordingVideo.length > 0 && typing.length > 0) {
    return {
      label: `${nameOf(recordingVideo[0])} is recording a video, ${nameOf(typing[0])} is typing…`,
      kind: "recording_video",
    };
  }
  if (recordingVideo.length > 0) {
    return {
      label: formatNames(recordingVideo, "is recording a video…", "are recording videos…"),
      kind: "recording_video",
    };
  }
  if (recording.length > 0 && typing.length > 0) {
    return {
      label: `${nameOf(recording[0])} is recording a voice note, ${nameOf(typing[0])} is typing…`,
      kind: "recording",
    };
  }
  if (recording.length > 0) {
    return {
      label: formatNames(recording, "is recording a voice note…", "are recording voice notes…"),
      kind: "recording",
    };
  }
  if (typing.length > 0) {
    return {
      label: formatNames(typing, "is typing…", "are typing…"),
      kind: "typing",
    };
  }
  return null;
}
