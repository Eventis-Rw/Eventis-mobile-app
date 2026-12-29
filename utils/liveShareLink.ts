import { EVENTIS_WEB_ORIGIN } from "@/utils/openEventisWeb";

export type LiveChatKind = "invite" | "share" | "joined";
export type LiveChatMode = "video" | "voice";

export interface ParsedLiveChatMessage {
  roomId: string;
  kind: LiveChatKind;
  mode: LiveChatMode;
  hostName: string;
  title: string;
}

const LIVE_URL_RE = /https?:\/\/(?:www\.)?eventis\.(?:today|app)\/live\/([a-zA-Z0-9._~%-]+)/i;
const LIVE_TAG_RE = /\[eventis-live:(invite|share|joined):(video|voice):([^\]]+)\]/i;

function encodeMeta(hostName: string, title: string): string {
  const cleanHost = (hostName || "Host").replace(/[|\[\]\r\n]/g, " ").trim().slice(0, 48);
  const cleanTitle = (title || "Live").replace(/[|\[\]\r\n]/g, " ").trim().slice(0, 80);
  return `${cleanHost}|${cleanTitle}`;
}

export function formatLiveChatMessage({
  roomId,
  hostName,
  title,
  mode,
  intent,
}: {
  roomId: string;
  hostName: string;
  title: string;
  mode: LiveChatMode;
  intent: LiveChatKind;
}): string {
  const url = `${EVENTIS_WEB_ORIGIN}/live/${encodeURIComponent(roomId)}`;
  const kindLabel = mode === "voice" ? "Audio Live" : "Video Live";
  const cleanTitle = title?.trim() || `${hostName}'s ${kindLabel}`;
  const headline =
    intent === "invite"
      ? `${hostName} invited you to ${kindLabel} · ${cleanTitle}`
      : intent === "joined"
        ? `Joined ${hostName}'s ${kindLabel} · ${cleanTitle}`
        : `Shared ${hostName}'s ${kindLabel} · ${cleanTitle}`;
  return `${headline}\n${url}\n[eventis-live:${intent}:${mode}:${encodeMeta(hostName, cleanTitle)}]`;
}

export function parseLiveChatMessage(
  text: string | undefined | null,
): ParsedLiveChatMessage | null {
  if (!text) return null;
  const urlMatch = LIVE_URL_RE.exec(text);
  if (!urlMatch) return null;
  let roomId = urlMatch[1];
  try {
    roomId = decodeURIComponent(roomId);
  } catch {
    // Keep raw token if percent-decoding fails
  }
  const tagMatch = LIVE_TAG_RE.exec(text);
  if (tagMatch) {
    const kind = tagMatch[1].toLowerCase() as LiveChatKind;
    const mode = tagMatch[2].toLowerCase() as LiveChatMode;
    const [hostRaw, ...titleParts] = tagMatch[3].split("|");
    return {
      roomId,
      kind,
      mode,
      hostName: (hostRaw || "Host").trim(),
      title: (titleParts.join("|") || "Live").trim(),
    };
  }
  // Fallback for plain https://eventis.today/live/... links
  const lower = text.toLowerCase();
  const mode: LiveChatMode = lower.includes("audio live") ? "voice" : "video";
  const kind: LiveChatKind = lower.includes("joined")
    ? "joined"
    : lower.includes("invited")
      ? "invite"
      : "share";
  return {
    roomId,
    kind,
    mode,
    hostName: "Eventis Live",
    title: mode === "voice" ? "Audio Live" : "Video Live",
  };
}

export function stripLiveChatBoilerplate(text: string): string {
  if (!parseLiveChatMessage(text)) return text;
  const cleaned = text
    .split(/\r?\n/)
    .map((line) => line.replace(LIVE_URL_RE, "").replace(LIVE_TAG_RE, "").trim())
    .filter((line) => {
      if (!line) return false;
      if (/invited you to (?:Audio|Video)?\s*Live/i.test(line)) return false;
      if (/^(?:Joined|Shared|Watch)\s+.+(?:Audio|Video)?\s*Live/i.test(line)) return false;
      return true;
    });
  return cleaned.join("\n").trim();
}

export function formatLiveChatPreview(text: string | undefined | null): string | null {
  const parsed = parseLiveChatMessage(text);
  if (!parsed) return null;
  const icon = parsed.mode === "voice" ? "🎙️" : "🎥";
  const kindLabel = parsed.mode === "voice" ? "Audio Live" : "Live";
  if (parsed.kind === "invite") return `${icon} Invited to ${kindLabel}`;
  if (parsed.kind === "joined") return `${icon} Joined ${kindLabel}`;
  return `${icon} Shared ${kindLabel}`;
}
