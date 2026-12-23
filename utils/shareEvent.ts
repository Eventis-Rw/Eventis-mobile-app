import * as Haptics from "@/utils/haptics";
import { Share } from "react-native";

import { formatEventLocation } from "@/constants/eventPresentation";
import type { Event } from "@/constants/events";

/** Matches the event link shareEvent()/eventShareText() embed in a message, wherever it falls in the text. */
export const EVENT_SHARE_LINK_REGEX = /https?:\/\/eventis\.app\/event\/([a-zA-Z0-9_-]+)/i;

export function extractSharedEventId(text: string): string | null {
  return EVENT_SHARE_LINK_REGEX.exec(text)?.[1] ?? null;
}

/**
 * Strips the auto-generated boilerplate lines & raw URL from an event-share message
 * so the bubble renders only the rich ChatEventCard (plus any custom note the user typed).
 */
export function stripSharedEventBoilerplate(text: string): string {
  if (!extractSharedEventId(text)) return text;
  const cleanedLines = text
    .split(/\r?\n/)
    .map((line) => line.replace(EVENT_SHARE_LINK_REGEX, "").trim())
    .filter((line) => {
      if (!line) return false;
      if (/^Check out this event:/i.test(line)) return false;
      if (/^Check out ".+" on /i.test(line)) return false;
      if (/^📍\s*/.test(line)) return false;
      if (/^📅\s*/.test(line)) return false;
      return true;
    });
  return cleanedLines.join("\n").trim();
}

/** The message text sent when sharing an event into an Eventis chat (as opposed to the OS share sheet). */
export function eventShareText(event: Event): string {
  const date = new Date(event.date).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  return `Check out this event: ${event.title}\n📍 ${formatEventLocation(event)}\n📅 ${date} · ${event.time}\nhttps://eventis.app/event/${encodeURIComponent(event.id)}`;
}

// Shared by the event cards and Event Details so both send the same message.
export async function shareEvent(event: Event): Promise<boolean> {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  const date = new Date(event.date).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  try {
    const result = await Share.share({
      title: event.title,
      message: `Check out "${event.title}" on ${date} at ${event.location}, ${event.city}\nhttps://eventis.app/event/${encodeURIComponent(event.id)}`,
    });
    return result.action === Share.sharedAction;
  } catch (error) {
    console.warn("shareEvent: native share failed", error);
    return false;
  }
}
