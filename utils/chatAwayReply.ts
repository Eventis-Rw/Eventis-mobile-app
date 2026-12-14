import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";

import { api } from "@/utils/apiClient";
import { addDaysIsoDate, parseIsoDate } from "@/utils/chatLists";

export type AwayReturnEta =
  | ""
  | "15m"
  | "30m"
  | "1h"
  | "2h"
  | "tomorrow"
  | "date";

export interface ChatAwayReplySettings {
  enabled: boolean;
  message: string;
  /** Optional quick ETA or custom calendar date appended cleanly to the outgoing away message. */
  returnEta: AwayReturnEta;
  /** ISO date string (YYYY-MM-DD) used when returnEta === "date". */
  returnDate: string;
  /** Optional emergency phone number appended cleanly for urgent calls. */
  emergencyPhone: string;
  /** Strictly 1-on-1 direct chats only. */
  onlyDirectChats: boolean;
  /** Increments each time Away mode is turned on so each person is replied to once per away session. */
  sessionId: number;
  /** Epoch ms when the current away session was enabled (used for offline catch-up). */
  enabledAt: number;
}

export const AWAY_RETURN_OPTIONS: ReadonlyArray<{
  id: AwayReturnEta;
  label: string;
  phrase: string;
}> = [
  { id: "", label: "None", phrase: "" },
  { id: "15m", label: "15 min", phrase: "I will be back in 15 minutes." },
  { id: "30m", label: "30 min", phrase: "I will be back in 30 minutes." },
  { id: "1h", label: "1 hour", phrase: "I will be back in 1 hour." },
  { id: "2h", label: "2 hours", phrase: "I will be back in 2 hours." },
  { id: "tomorrow", label: "Tomorrow", phrase: "I will be back tomorrow." },
  { id: "date", label: "Pick date", phrase: "" },
];

export const AWAY_REPLY_PRESETS = [
  {
    id: "away",
    label: "Not available",
    text: "Not available at the moment.",
  },
  {
    id: "meeting",
    label: "In a meeting",
    text: "I'm currently in a meeting and can't reply right now.",
  },
  {
    id: "event",
    label: "At an event",
    text: "I'm currently busy at an event.",
  },
] as const;

const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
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

function formatReturnDateLabel(iso?: string): string {
  const dt = iso ? parseIsoDate(iso) : null;
  if (!dt) return "";
  const dow = SHORT_DAYS[dt.getUTCDay()];
  const mon = SHORT_MONTHS[dt.getUTCMonth()];
  const day = dt.getUTCDate();
  const year = dt.getUTCFullYear();
  const currentYear = new Date().getUTCFullYear();
  return year === currentYear
    ? `${dow}, ${mon} ${day}`
    : `${dow}, ${mon} ${day}, ${year}`;
}

const STORAGE_KEY = "@eventis_chat_away_reply_v1";
const REPLIED_STORAGE_KEY = "@eventis_chat_away_replied_v1";
const SERVER_ENDPOINT = "/api/v1/chat/away-reply";

const DEFAULT_AWAY_REPLY: ChatAwayReplySettings = {
  enabled: false,
  message: "Not available at the moment.",
  returnEta: "30m",
  returnDate: addDaysIsoDate(1),
  emergencyPhone: "",
  onlyDirectChats: true,
  sessionId: 1,
  enabledAt: 0,
};

let cachedAwayReply: ChatAwayReplySettings = DEFAULT_AWAY_REPLY;
let hydrated = false;
let repliedSessionState: { sessionId: number; ids: Set<string> } = {
  sessionId: 1,
  ids: new Set(),
};
const listeners = new Set<(next: ChatAwayReplySettings) => void>();

function notify(next: ChatAwayReplySettings) {
  cachedAwayReply = next;
  listeners.forEach((fn) => fn(next));
}

function normalizeReturnEta(value: unknown): AwayReturnEta {
  const valid: AwayReturnEta[] = [
    "",
    "15m",
    "30m",
    "1h",
    "2h",
    "tomorrow",
    "date",
  ];
  return typeof value === "string" && valid.includes(value as AwayReturnEta)
    ? (value as AwayReturnEta)
    : DEFAULT_AWAY_REPLY.returnEta;
}

function normalizeSettings(
  parsed: Partial<ChatAwayReplySettings> | null | undefined,
): ChatAwayReplySettings {
  return {
    enabled: Boolean(parsed?.enabled),
    message:
      typeof parsed?.message === "string" && parsed.message.trim().length > 0
        ? parsed.message
        : DEFAULT_AWAY_REPLY.message,
    returnEta:
      parsed?.returnEta !== undefined
        ? normalizeReturnEta(parsed.returnEta)
        : DEFAULT_AWAY_REPLY.returnEta,
    returnDate:
      typeof parsed?.returnDate === "string" && parseIsoDate(parsed.returnDate)
        ? parsed.returnDate.trim().slice(0, 10)
        : addDaysIsoDate(1),
    emergencyPhone:
      typeof parsed?.emergencyPhone === "string"
        ? parsed.emergencyPhone.trim()
        : "",
    onlyDirectChats: true,
    sessionId:
      typeof parsed?.sessionId === "number" && parsed.sessionId >= 1
        ? parsed.sessionId
        : DEFAULT_AWAY_REPLY.sessionId,
    enabledAt:
      typeof parsed?.enabledAt === "number" && parsed.enabledAt >= 0
        ? parsed.enabledAt
        : 0,
  };
}

export function hasAwayRepliedInSession(
  conversationId: string,
  sessionId: number,
): boolean {
  if (repliedSessionState.sessionId !== sessionId) return false;
  return repliedSessionState.ids.has(conversationId);
}

export function markAwayRepliedInSession(
  conversationId: string,
  sessionId: number,
): void {
  if (repliedSessionState.sessionId !== sessionId) {
    repliedSessionState = { sessionId, ids: new Set([conversationId]) };
  } else {
    repliedSessionState.ids.add(conversationId);
  }
  void AsyncStorage.setItem(
    REPLIED_STORAGE_KEY,
    JSON.stringify({
      sessionId: repliedSessionState.sessionId,
      ids: Array.from(repliedSessionState.ids),
    }),
  ).catch(() => {});
}

export function unmarkAwayRepliedInSession(conversationId: string): void {
  if (!repliedSessionState.ids.delete(conversationId)) return;
  void AsyncStorage.setItem(
    REPLIED_STORAGE_KEY,
    JSON.stringify({
      sessionId: repliedSessionState.sessionId,
      ids: Array.from(repliedSessionState.ids),
    }),
  ).catch(() => {});
}

/**
 * Builds the final formatted message sent automatically to incoming 1-on-1 senders.
 */
export function composeAwayReplyText(settings: ChatAwayReplySettings): string {
  const base = settings.message.trim();
  const parts: string[] = [];
  if (base) {
    parts.push(/[.!?]$/.test(base) ? base : `${base}.`);
  }
  if (settings.returnEta === "date") {
    const formattedDate = formatReturnDateLabel(settings.returnDate);
    if (formattedDate && !base.toLowerCase().includes("back on")) {
      parts.push(`I will be back on ${formattedDate}.`);
    }
  } else {
    const etaPhrase = AWAY_RETURN_OPTIONS.find(
      (opt) => opt.id === settings.returnEta,
    )?.phrase;
    if (
      etaPhrase &&
      !base.toLowerCase().includes("back in") &&
      !base.toLowerCase().includes("tomorrow")
    ) {
      parts.push(etaPhrase);
    }
  }
  const phone = settings.emergencyPhone.trim();
  if (phone && !base.includes(phone)) {
    parts.push(`If it is an emergency, call me on ${phone}.`);
  }
  return parts.join(" ").trim();
}

export function getCachedAwayReplySettings(): ChatAwayReplySettings {
  return cachedAwayReply;
}

export async function loadAwayReplySettings(): Promise<ChatAwayReplySettings> {
  if (hydrated) return cachedAwayReply;
  try {
    const [raw, repliedRaw] = await Promise.all([
      AsyncStorage.getItem(STORAGE_KEY),
      AsyncStorage.getItem(REPLIED_STORAGE_KEY),
    ]);
    if (repliedRaw) {
      const parsedReplied = JSON.parse(repliedRaw) as {
        sessionId?: number;
        ids?: string[];
      };
      if (
        typeof parsedReplied?.sessionId === "number" &&
        Array.isArray(parsedReplied.ids)
      ) {
        repliedSessionState = {
          sessionId: parsedReplied.sessionId,
          ids: new Set(parsedReplied.ids.filter((v) => typeof v === "string")),
        };
      }
    }
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ChatAwayReplySettings>;
      const next = normalizeSettings(parsed);
      hydrated = true;
      notify(next);
      return next;
    }
  } catch {
    // Ignore corrupt local cache and fall back to default.
  }
  hydrated = true;
  return cachedAwayReply;
}

/**
 * Pulls the user's away-reply settings from Eventis-api when the backend endpoint
 * is deployed, keeping offline auto-reply synced across devices.
 */
export async function syncAwayReplyFromServer(): Promise<ChatAwayReplySettings> {
  await loadAwayReplySettings();
  try {
    const remote = await api.get<Partial<ChatAwayReplySettings>>(SERVER_ENDPOINT);
    if (remote && typeof remote === "object") {
      const next = normalizeSettings({
        ...cachedAwayReply,
        ...remote,
      });
      notify(next);
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    }
  } catch {
    // Backend endpoint not deployed yet or offline; local settings remain active.
  }
  return cachedAwayReply;
}

async function pushAwayReplyToServer(settings: ChatAwayReplySettings): Promise<void> {
  try {
    await api.put(SERVER_ENDPOINT, {
      ...settings,
      onlyDirectChats: true,
      replyOncePerSender: true,
      composedMessage: composeAwayReplyText(settings),
    });
  } catch {
    // Backend endpoint not deployed yet or offline; local settings are already saved.
  }
}

export async function updateAwayReplySettings(
  patch: Partial<ChatAwayReplySettings>,
): Promise<ChatAwayReplySettings> {
  const turningOn = patch.enabled === true && !cachedAwayReply.enabled;
  const nextSessionId = turningOn
    ? (cachedAwayReply.sessionId || 0) + 1
    : cachedAwayReply.sessionId;
  const nextEnabledAt = turningOn
    ? Date.now()
    : patch.enabled === false
      ? 0
      : cachedAwayReply.enabledAt;
  const next: ChatAwayReplySettings = {
    ...cachedAwayReply,
    ...patch,
    onlyDirectChats: true,
    sessionId: nextSessionId,
    enabledAt: nextEnabledAt,
  };
  if (turningOn) {
    repliedSessionState = { sessionId: nextSessionId, ids: new Set() };
    void AsyncStorage.setItem(
      REPLIED_STORAGE_KEY,
      JSON.stringify({ sessionId: nextSessionId, ids: [] }),
    ).catch(() => {});
  }
  hydrated = true;
  notify(next);
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Keep in-memory state even if storage write fails.
  }
  void pushAwayReplyToServer(next);
  return next;
}

export function useAwayReplySettings() {
  const [settings, setSettings] = useState<ChatAwayReplySettings>(
    cachedAwayReply,
  );

  useEffect(() => {
    listeners.add(setSettings);
    void loadAwayReplySettings();
    return () => {
      listeners.delete(setSettings);
    };
  }, []);

  const update = useCallback((patch: Partial<ChatAwayReplySettings>) => {
    void updateAwayReplySettings(patch);
  }, []);

  return {
    settings,
    composedMessage: composeAwayReplyText(settings),
    update,
  };
}
