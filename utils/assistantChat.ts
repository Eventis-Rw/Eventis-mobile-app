import {
  ASSISTANT_MESSAGE_MAX,
  askAssistant,
  type AssistantAction,
  type AssistantPlatform,
} from "@/services/assistantService";

export interface AssistantMessage {
  id: string;
  role: "user" | "evie";
  text: string;
  actions?: AssistantAction[];
}

export interface AssistantChatState {
  messages: AssistantMessage[];
  sending: boolean;
  /** Set when the last question got no reply; it can be sent again with retry(). */
  error: string | null;
}

const EMPTY: AssistantChatState = { messages: [], sending: false, error: null };

export type AssistantChat = ReturnType<typeof createAssistantChat>;

/** One conversation, held in memory so closing and reopening the chat keeps it. */
export function createAssistantChat(platform: AssistantPlatform, ask = askAssistant) {
  let state = EMPTY;
  let conversationId: string | undefined;
  let nextId = 0;
  // Bumped by reset() so a reply to the previous conversation is ignored.
  let generation = 0;
  const listeners = new Set<() => void>();

  function set(next: Partial<AssistantChatState>) {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  }

  function append(message: Omit<AssistantMessage, "id">): AssistantMessage[] {
    nextId += 1;
    return [...state.messages, { ...message, id: String(nextId) }];
  }

  async function request(message: string) {
    const current = generation;
    set({ sending: true, error: null });
    try {
      const reply = await ask({ platform, message, conversationId });
      if (current !== generation) return;
      if (!reply?.reply) throw new Error("Evie couldn't reply. Please try again.");
      conversationId = reply.conversationId;
      set({ sending: false, messages: append({ role: "evie", text: reply.reply, actions: reply.actions }) });
    } catch (error) {
      if (current !== generation) return;
      set({
        sending: false,
        error: error instanceof Error && error.message ? error.message : "Evie couldn't reply. Please try again.",
      });
    }
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Returns false when there is nothing to send or a reply is still on its way. */
    send(text: string): boolean {
      const message = text.trim().slice(0, ASSISTANT_MESSAGE_MAX);
      if (!message || state.sending) return false;
      set({ messages: append({ role: "user", text: message }) });
      void request(message);
      return true;
    },
    retry() {
      const last = state.messages.at(-1);
      if (state.sending || !state.error || last?.role !== "user") return;
      void request(last.text);
    },
    reset() {
      generation += 1;
      conversationId = undefined;
      set(EMPTY);
    },
  };
}

const chats = new Map<AssistantPlatform, AssistantChat>();
let chatOwner: string | null = null;

/** Each platform has its own chat. Switching account drops them, so nobody sees another person's. */
export function getAssistantChat(platform: AssistantPlatform, userId: string | null): AssistantChat {
  if (chatOwner !== userId) {
    chatOwner = userId;
    chats.clear();
  }
  let chat = chats.get(platform);
  if (!chat) {
    chat = createAssistantChat(platform);
    chats.set(platform, chat);
  }
  return chat;
}
