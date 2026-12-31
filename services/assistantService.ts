import { api } from "@/utils/apiClient";

/** Evie, the support assistant. Contract: Eventis-api docs/guides/assistant.md. */

export type AssistantPlatform = "EVENTIS" | "FINDLOVE";

export type AssistantAction =
  | { type: "link"; label: string; url: string }
  | { type: "contact_support"; label: string };

export interface AssistantConfig {
  available: boolean;
  welcome: string;
  suggestions: string[];
}

export interface AssistantReply {
  conversationId: string;
  messageId: string;
  reply: string;
  outcome: "ANSWERED" | "UNANSWERED" | "NEEDS_SUPPORT" | "UNAVAILABLE";
  actions: AssistantAction[];
}

export const ASSISTANT_MESSAGE_MAX = 1000;
/** The server gives up on the AI after 25 seconds; wait a little longer than that. */
const REPLY_TIMEOUT_MS = 35_000;

/** Shown until the server's own copy arrives, and when it can't be reached. */
export const ASSISTANT_DEFAULTS: Record<AssistantPlatform, AssistantConfig> = {
  EVENTIS: {
    available: true,
    welcome:
      "Hey there! 👋 I'm Evie, your personal assistant. I'm here to help you discover events, make connections and get the most out of Eventis and FindLove. What can I help you with today?",
    suggestions: [
      "How do I book a ticket?",
      "Where are my tickets?",
      "How do refunds work?",
      "How do I publish an event?",
    ],
  },
  FINDLOVE: {
    available: true,
    welcome:
      "Hey there! 👋 I'm Evie, your personal assistant. I'm here to help you discover events, make connections and get the most out of Eventis and FindLove. What can I help you with today?",
    suggestions: [
      "How does FindLove work?",
      "Why do you need my ID?",
      "How do I connect with someone?",
      "How do I stay safe?",
    ],
  },
};

export function getAssistantConfig(platform: AssistantPlatform): Promise<AssistantConfig> {
  return api.get<AssistantConfig>(`/api/v1/assistant/config?platform=${platform}`);
}

export function askAssistant(input: {
  platform: AssistantPlatform;
  message: string;
  conversationId?: string;
}): Promise<AssistantReply> {
  return api.post<AssistantReply>("/api/v1/assistant/messages", input, REPLY_TIMEOUT_MS);
}
