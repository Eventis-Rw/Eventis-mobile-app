import { API_BASE, api, getToken } from "@/utils/apiClient";
import { appendLocalFile } from "@/utils/formDataFile";
import {
  canDeleteForEveryone,
  canEditMessage,
  hideMessageForMe,
  readHiddenMessageIds,
} from "@/utils/messageActions";
import { replaceReaction, subscribeMessageReactions, type MessageReaction } from "@/utils/messageReactions";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { io, type Socket } from "socket.io-client";

import { useMyLoveProfileState } from "@/context/MyLoveProfileContext";
import { isAgeVerified } from "@/utils/findLoveAgeVerification";
import { useAuth } from "@/context/AuthContext";
import {
  apiChatMessages,
  apiListChats,
  apiMarkChatRead,
  apiSendChatMessage,
  type ApiLoveChatMessage,
} from "@/services/findLoveApi";
import { loadLoveChats, saveLoveChats, type LoveChatThreads } from "@/services/findLoveChatService";
import { USE_FINDLOVE_API } from "@/services/findLoveService";
import { countUnread, type LoveChatContent, type LoveChatMessage, type LoveChatReplyRef } from "@/utils/findLoveChat";

/** How often the Inbox checks for new chats, and an open chat for new messages (fallback to Socket.IO). */
const INBOX_POLL_MS = 20_000;
const OPEN_CHAT_POLL_MS = 5_000;

export interface SendLoveMessageOptions {
  replyTo?: LoveChatReplyRef;
  peerUserId?: string;
}

export type LovePeerActivityKind = "typing" | "recording";

interface FindLoveChatContextValue {
  threads: LoveChatThreads;
  isLoading: boolean;
  /** Set when the chat list failed to load after retrying; cleared on the next successful load. */
  error: string | null;
  /** Unread messages across every FindLove chat, for the Inbox badge. */
  totalUnread: number;
  /** Sends a message (text, photo, video, voice note, document) with optional reply quote. */
  reactToMessage: (profileId: string, messageId: string, emoji: string | null) => Promise<void>;
  sendMessage: (profileId: string, content: LoveChatContent, options?: SendLoveMessageOptions) => Promise<void>;
  editMessage: (profileId: string, messageId: string, text: string) => Promise<void>;
  deleteMessage: (profileId: string, messageId: string) => Promise<void>;
  deleteMessageForMe: (profileId: string, messageId: string) => Promise<void>;
  /**
   * Keeps the message another member sent with their request in the chat, at
   * the start, once. Safe to call again. (The server does this itself in API mode.)
   */
  keepRequestMessage: (profileId: string, text: string) => void;
  /** Called while a chat is open so its messages stop counting as unread. */
  markRead: (profileId: string) => void;
  /** Silently loads a chat's recent messages for peek preview without marking as read. */
  peekChat: (profileId: string) => Promise<void>;
  /**
   * Loads a chat's messages and keeps checking for new ones until the returned
   * cleanup runs. Call it while the chat screen is open.
   */
  watchChat: (profileId: string) => () => void;
  /** Reloads the chat list now (for pull to refresh). */
  refreshChats: () => Promise<boolean>;
  /** Emit live typing or voice-recording activity to the peer over Socket.IO. */
  emitActivity: (profileId: string, kind: LovePeerActivityKind, active: boolean, peerUserId?: string) => void;
  /** Returns active live typing/recording status for a FindLove peer userId. */
  getPeerActivity: (peerUserId?: string) => LovePeerActivityKind | null;
}

const FindLoveChatContext = createContext<FindLoveChatContextValue | null>(null);

function extensionOf(uri: string) {
  return /\.([a-z0-9]{1,8})(?:[?#]|$)/i.exec(uri)?.[1]?.toLowerCase();
}

function inferMimeType(uri: string, fallback: string) {
  const ext = extensionOf(uri);
  if (ext === "mp4" || ext === "mov" || ext === "m4v") return "video/mp4";
  if (ext === "m4a" || ext === "aac") return "audio/mp4";
  if (ext === "mp3") return "audio/mpeg";
  if (ext === "wav") return "audio/wav";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "heic" || ext === "heif") return "image/heic";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "pdf") return "application/pdf";
  return fallback;
}

export function FindLoveChatProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { myProfile, canInteract, verification } = useMyLoveProfileState();
  const userId = myProfile && canInteract && isAgeVerified(verification) ? user?.id : undefined;
  const activeUserId = useRef(userId);
  activeUserId.current = userId;
  const [threads, setThreads] = useState<LoveChatThreads>({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** The chat the member has open; the Inbox poll leaves its full history alone. */
  const openChatId = useRef<string | null>(null);
  /** Chats behind a waiting request: shown under Received/Sent, so not counted in the badge. */
  const [pendingChatIds, setPendingChatIds] = useState<Set<string>>(() => new Set());
  const threadsRef = useRef(threads);
  threadsRef.current = threads;
  /** Cached backend chat conversation ID per FindLove profileId for attachments/replies/calls. */
  const conversationIdByProfile = useRef<Map<string, string>>(new Map());
  /** Local metadata preserved across server polls (e.g. reply quotes & local media previews). */
  const localExtrasByMsgId = useRef<Map<string, { replyTo?: LoveChatReplyRef; editedAt?: string }>>(new Map());
  /** Media messages sent in this session keyed by profileId so polling doesn't drop them if FindLove text endpoint omits attachments. */
  const mediaMessagesByProfile = useRef<Map<string, LoveChatMessage[]>>(new Map());
  /** Active Socket.IO client for real-time FindLove messages & typing/recording events. */
  const socketRef = useRef<Socket | null>(null);
  /** Live peer typing/recording status keyed by peer userId. */
  const [peerActivities, setPeerActivities] = useState<
    Record<string, { kind: LovePeerActivityKind; expiresAt: number }>
  >({});
  const lastEmitRef = useRef<Map<string, number>>(new Map());

  // ---- Loading ------------------------------------------------------------------

  const listRevision = useRef(0);
  /** Returns whether the load succeeded, so the initial mount effect below can
   * retry automatically on a flaky connection instead of silently leaving the
   * chat list empty with no error and nothing to retry. */
  const refreshChats = useCallback(async (): Promise<boolean> => {
    const revision = ++listRevision.current;
    if (!USE_FINDLOVE_API || !userId) return true;
    try {
      const summaries = await apiListChats();
      const pending = summaries.filter(summary => summary.connectionStatus !== "ACCEPTED");
      const pendingMessages = new Map(
        await Promise.all(
          pending.map(async ({ profileId, pendingMessages }) => [profileId, pendingMessages ?? (await apiChatMessages(profileId, { limit: 10 })).items] as const),
        ),
      );
      if (revision !== listRevision.current) return true;
      setError(null);
      setPendingChatIds(new Set(pendingMessages.keys()));
      setThreads((current) => {
        const next: LoveChatThreads = {};
        for (const summary of summaries) {
          const existing = current[summary.profileId];
          if (summary.profileId === openChatId.current && existing) {
            next[summary.profileId] = existing;
            continue;
          }
          const full = pendingMessages.get(summary.profileId);
          next[summary.profileId] = full
            ? { messages: full.map(toChatMessage), readAt: summary.readAt ?? undefined }
            : {
                messages: summary.lastMessage ? [toChatMessage(summary.lastMessage)] : [],
                readAt: summary.readAt ?? undefined,
                unreadCount: summary.unreadCount,
              };
        }
        const open = openChatId.current;
        if (open && current[open] && !next[open]) next[open] = current[open];
        return next;
      });
      return true;
    } catch (cause) {
      if (revision !== listRevision.current) return true;
      setError(cause instanceof Error ? cause.message : "Your chats could not be loaded.");
      return false;
    }
  }, [userId]);

  useEffect(() => {
    listRevision.current++;
    setThreads({});
    setPendingChatIds(new Set());
    openChatId.current = null;
    conversationIdByProfile.current.clear();
    mediaMessagesByProfile.current.clear();
    if (!userId) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    if (!USE_FINDLOVE_API) {
      loadLoveChats(userId)
        .then((loaded) => {
          if (!cancelled) setThreads(loaded);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setIsLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }
    // A flaky connection can fail the first attempt; retry once more after a
    // short pause before settling into the error state (which the Inbox lets
    // the member retry manually). Kept to just one extra round: apiClient.ts
    // already retries each individual request once, so stacking more here
    // would turn a genuine outage into a long stuck-loading wait instead of
    // a quick, clear error.
    void (async () => {
      for (const delayMs of [0, 2000]) {
        if (cancelled) return;
        if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
        if (cancelled) return;
        setIsLoading(true);
        if (await refreshChats()) break;
      }
      if (!cancelled) setIsLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, refreshChats]);

  // Keep the Inbox badge fresh while the app is in the foreground.
  useEffect(() => {
    if (!USE_FINDLOVE_API || !userId) return;
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void refreshChats().catch(() => {});
    }, INBOX_POLL_MS);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshChats().catch(() => {});
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [userId, refreshChats]);

  const hiddenMessageIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    void readHiddenMessageIds("findlove", userId).then((ids) => {
      if (!active) return;
      hiddenMessageIdsRef.current = ids;
      if (ids.size > 0) {
        setThreads((current) => {
          const next: LoveChatThreads = {};
          for (const [profileId, thread] of Object.entries(current)) {
            next[profileId] = {
              ...thread,
              messages: thread.messages.filter((m) => !ids.has(m.id)),
            };
          }
          return next;
        });
      }
    });
    return () => {
      active = false;
    };
  }, [userId]);

  const loadChat = useCallback(async (profileId: string) => {
    const reply = await apiChatMessages(profileId);
    const otherReadMs = reply.otherReadAt ? Date.parse(reply.otherReadAt) : Number.NEGATIVE_INFINITY;
    const hidden = hiddenMessageIdsRef.current;
    setThreads((current) => {
      const existing = current[profileId];
      const visibleItems = reply.items.filter((item) => !hidden.has(item.id));
      const serverIds = new Set(reply.items.flatMap((message) => [message.id, message.clientMessageId ?? ""]));
      const mapped = visibleItems.map((item) => {
        const base = toChatMessage(item);
        const extra = localExtrasByMsgId.current.get(item.id);
        const read = base.own && Date.parse(base.sentAt) <= otherReadMs;
        return {
          ...base,
          ...(extra?.replyTo ? { replyTo: extra.replyTo } : {}),
          ...(extra?.editedAt ? { editedAt: extra.editedAt } : {}),
          ...(base.own ? { deliveredAt: base.sentAt } : {}),
          ...(read && reply.otherReadAt ? { readAt: reply.otherReadAt } : {}),
          status: base.own ? (read ? ("read" as const) : ("sent" as const)) : undefined,
        };
      });
      // Preserve session media messages not echoed by the text-only endpoint.
      const mediaOnly = (mediaMessagesByProfile.current.get(profileId) ?? []).filter(
        (m) => !serverIds.has(m.id) && !hidden.has(m.id),
      );
      // Messages still on their way to the server stay at the end.
      const sending = (existing?.messages ?? []).filter(
        (message) =>
          message.id.startsWith("local-") &&
          !serverIds.has(message.id.slice("local-".length)) &&
          !hidden.has(message.id),
      );
      const merged = [...mapped, ...mediaOnly].sort(
        (a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt),
      );
      return {
        ...current,
        [profileId]: {
          messages: [...merged, ...sending],
          readAt: existing?.readAt,
          otherReadAt: reply.otherReadAt ?? existing?.otherReadAt,
        },
      };
    });
  }, []);

  // Real-time Socket.IO sync so FindLove messages, edits, deletions, and typing/recording arrive instantly.
  useEffect(() => {
    if (!USE_FINDLOVE_API || !userId) return;
    let cancelled = false;
    let socket: Socket | null = null;
    void getToken().then((token) => {
      if (cancelled || !token) return;
      socket = io(API_BASE, { path: "/socket.io", transports: ["websocket"], auth: { token } });
      socketRef.current = socket;
      const syncOpen = () => {
        const active = openChatId.current;
        if (active) void loadChat(active).catch(() => {});
        else void refreshChats().catch(() => {});
      };
      const handlePeerActivity = (
        payload: {
          userId?: string;
          senderId?: string;
          activity?: string;
          kind?: string;
          active?: boolean;
          isTyping?: boolean;
          isRecording?: boolean;
        } | null | undefined,
        fallbackKind?: LovePeerActivityKind,
      ) => {
        const actorId = payload?.userId ?? payload?.senderId;
        if (!actorId || actorId === userId) return;
        const rawKind = (payload?.activity ?? payload?.kind ?? fallbackKind ?? "").toLowerCase();
        const kind: LovePeerActivityKind | null =
          rawKind === "recording" || rawKind === "recording_audio" || rawKind === "audio"
            ? "recording"
            : rawKind === "typing"
              ? "typing"
              : payload?.isRecording
                ? "recording"
                : payload?.isTyping
                  ? "typing"
                  : fallbackKind ?? null;
        const isActive =
          payload?.active !== undefined
            ? Boolean(payload.active)
            : payload?.isRecording !== undefined
              ? Boolean(payload.isRecording)
              : payload?.isTyping !== undefined
                ? Boolean(payload.isTyping)
                : Boolean(kind);
        setPeerActivities((current) => {
          if (!isActive || !kind) {
            if (!current[actorId]) return current;
            const next = { ...current };
            delete next[actorId];
            return next;
          }
          return {
            ...current,
            [actorId]: { kind, expiresAt: Date.now() + 6500 },
          };
        });
      };
      socket.on("chat:message:new", (payload?: { senderId?: string; userId?: string }) => {
        const actorId = payload?.senderId ?? payload?.userId;
        if (actorId) {
          setPeerActivities((current) => {
            if (!current[actorId]) return current;
            const next = { ...current };
            delete next[actorId];
            return next;
          });
        }
        syncOpen();
      });
      socket.on("chat:message:updated", syncOpen);
      socket.on("chat:message:deleted", syncOpen);
      socket.on("chat:conversation:read", syncOpen);
      socket.on("chat:activity", (p) => handlePeerActivity(p));
      socket.on("chat:typing", (p) => handlePeerActivity(p, "typing"));
      socket.on("chat:recording", (p) => handlePeerActivity(p, "recording"));
    });
    const pruneTimer = setInterval(() => {
      const now = Date.now();
      setPeerActivities((current) => {
        let changed = false;
        const next: Record<string, { kind: LovePeerActivityKind; expiresAt: number }> = {};
        for (const [key, entry] of Object.entries(current)) {
          if (entry.expiresAt > now) next[key] = entry;
          else changed = true;
        }
        return changed ? next : current;
      });
    }, 2000);
    return () => {
      cancelled = true;
      clearInterval(pruneTimer);
      socketRef.current = null;
      socket?.disconnect();
    };
  }, [userId, loadChat, refreshChats]);

  const watchChat = useCallback(
    (profileId: string) => {
      if (!USE_FINDLOVE_API || !userId) return () => {};
      openChatId.current = profileId;
      void loadChat(profileId).catch(() => {});
      const timer = setInterval(() => {
        if (AppState.currentState === "active") void loadChat(profileId).catch(() => {});
      }, OPEN_CHAT_POLL_MS);
      return () => {
        clearInterval(timer);
        if (openChatId.current === profileId) openChatId.current = null;
        void refreshChats().catch(() => {});
      };
    },
    [userId, loadChat, refreshChats],
  );

  // ---- Changes ------------------------------------------------------------------

  /** Demo mode: change the threads and save them on the device. */
  const update = useCallback(
    (change: (current: LoveChatThreads) => LoveChatThreads) => {
      setThreads((current) => {
        const next = change(current);
        if (next !== current && userId && !USE_FINDLOVE_API) void saveLoveChats(userId, next).catch(() => {});
        return next;
      });
    },
    [userId],
  );

  const ensureFindLoveConversationId = useCallback(async (profileId: string, peerUserId?: string): Promise<string> => {
    const cached = conversationIdByProfile.current.get(profileId);
    if (cached) return cached;
    if (!peerUserId) {
      throw new Error("Could not start a media chat with this member.");
    }
    const created = await api.post<{ id?: string }>("/api/v1/chat/conversations", {
      userIds: [peerUserId],
      service: "FINDLOVE",
    });
    if (!created?.id) throw new Error("Could not open conversation.");
    conversationIdByProfile.current.set(profileId, created.id);
    return created.id;
  }, []);

  const reactToMessage = useCallback(async (profileId: string, messageId: string, emoji: string | null) => {
    if (!userId) throw new Error("Complete age verification and any required payment first.");
    const existing = threadsRef.current[profileId]?.messages.find(message => message.id === messageId);
    if (!existing) throw new Error("Message unavailable.");
    const reactions = USE_FINDLOVE_API
      ? (await api.put<{ reactions: MessageReaction[] }>(`/api/v1/chat/messages/${encodeURIComponent(messageId)}/reaction`, { emoji }).catch(cause => {
          if (cause instanceof Error && cause.message.startsWith("Cannot PUT /api/v1/chat/messages/")) {
            throw new Error("Message reactions are temporarily unavailable. Please try again later.");
          }
          throw cause;
        })).reactions
      : replaceReaction(existing.reactions, userId, emoji);
    if (activeUserId.current !== userId) return;
    update(current => {
      const thread = current[profileId];
      if (!thread) return current;
      return { ...current, [profileId]: { ...thread, messages: thread.messages.map(message => message.id === messageId ? { ...message, reactions } : message) } };
    });
  }, [userId, update]);

  useEffect(() => {
    if (!userId) return;
    return subscribeMessageReactions(({ messageId, reactions }) => {
      setThreads(current => {
        const entry = Object.entries(current).find(([, thread]) => thread.messages.some(message => message.id === messageId));
        if (!entry) return current;
        const [profileId, thread] = entry;
        return { ...current, [profileId]: { ...thread, messages: thread.messages.map(message => message.id === messageId ? { ...message, reactions } : message) } };
      });
    });
  }, [userId]);

  const editMessage = useCallback(
    async (profileId: string, messageId: string, text: string) => {
      const trimmed = text.trim();
      if (!trimmed) throw new Error("Enter a message.");
      if (!userId) throw new Error("Complete age verification and any required payment first.");
      const target = threads[profileId]?.messages.find((m) => m.id === messageId);
      if (target && !canEditMessage(target.sentAt)) {
        throw new Error("Messages can only be edited within 15 minutes of sending.");
      }
      const editedAt = new Date().toISOString();
      if (USE_FINDLOVE_API) {
        await api.patch(`/api/v1/chat/messages/${encodeURIComponent(messageId)}`, { content: trimmed });
      }
      const prevExtra = localExtrasByMsgId.current.get(messageId) ?? {};
      localExtrasByMsgId.current.set(messageId, { ...prevExtra, editedAt });
      update((current) => {
        const thread = current[profileId];
        if (!thread) return current;
        return {
          ...current,
          [profileId]: {
            ...thread,
            messages: thread.messages.map((message) =>
              message.id === messageId && message.kind === "text"
                ? { ...message, text: trimmed, editedAt }
                : message,
            ),
          },
        };
      });
    },
    [threads, update, userId],
  );

  const deleteMessage = useCallback(
    async (profileId: string, messageId: string) => {
      if (!userId) throw new Error("Complete age verification and any required payment first.");
      const target = threads[profileId]?.messages.find((m) => m.id === messageId);
      if (target && !canDeleteForEveryone(target.sentAt)) {
        throw new Error("Messages can only be deleted for everyone within 1 hour of sending.");
      }
      if (USE_FINDLOVE_API && !messageId.startsWith("local-")) {
        await api.delete(`/api/v1/chat/messages/${encodeURIComponent(messageId)}`);
      }
      const mediaList = mediaMessagesByProfile.current.get(profileId);
      if (mediaList) {
        mediaMessagesByProfile.current.set(
          profileId,
          mediaList.filter((m) => m.id !== messageId),
        );
      }
      update((current) => {
        const thread = current[profileId];
        if (!thread) return current;
        return {
          ...current,
          [profileId]: {
            ...thread,
            messages: thread.messages.filter((message) => message.id !== messageId),
          },
        };
      });
    },
    [threads, update, userId],
  );

  const deleteMessageForMe = useCallback(
    async (profileId: string, messageId: string) => {
      hiddenMessageIdsRef.current = await hideMessageForMe("findlove", userId, messageId);
      const mediaList = mediaMessagesByProfile.current.get(profileId);
      if (mediaList) {
        mediaMessagesByProfile.current.set(
          profileId,
          mediaList.filter((m) => m.id !== messageId),
        );
      }
      update((current) => {
        const thread = current[profileId];
        if (!thread) return current;
        return {
          ...current,
          [profileId]: {
            ...thread,
            messages: thread.messages.filter((message) => message.id !== messageId),
          },
        };
      });
    },
    [update, userId],
  );

  const sendMessage = useCallback(
    async (profileId: string, content: LoveChatContent, options?: SendLoveMessageOptions) => {
      if (!userId) throw new Error("Complete age verification and any required payment to chat.");
      const sentAt = new Date().toISOString();
      if (!USE_FINDLOVE_API) {
        const message = {
          ...content,
          id: `love-message-${Date.now()}`,
          sentAt,
          own: true,
          status: "sent" as const,
          ...(options?.replyTo ? { replyTo: options.replyTo } : {}),
        } as LoveChatMessage;
        update((current) => ({
          ...current,
          [profileId]: { messages: [...(current[profileId]?.messages ?? []), message], readAt: sentAt },
        }));
        return;
      }

      const clientMessageId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const localId = `local-${clientMessageId}`;
      const pending = {
        ...content,
        id: localId,
        sentAt,
        own: true,
        status: "pending" as const,
        ...(options?.replyTo ? { replyTo: options.replyTo } : {}),
      } as LoveChatMessage;

      setThreads((current) => ({
        ...current,
        [profileId]: {
          ...current[profileId],
          messages: [...(current[profileId]?.messages ?? []), pending],
          readAt: sentAt,
        },
      }));

      try {
        if (content.kind === "text") {
          let saved: LoveChatMessage;
          if (options?.replyTo && options.peerUserId) {
            try {
              const conversationId = await ensureFindLoveConversationId(profileId, options.peerUserId);
              const raw = await api.post<{ id: string; content?: string | null; createdAt?: string }>(
                `/api/v1/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
                {
                  content: content.text,
                  replyToId: options.replyTo.id,
                  clientMessageId,
                },
              );
              saved = {
                id: raw.id,
                kind: "text",
                text: raw.content ?? content.text,
                sentAt: raw.createdAt ?? sentAt,
                own: true,
                status: "sent",
                replyTo: options.replyTo,
              };
            } catch {
              // Fall back to FindLove endpoint if FINDLOVE service conversation isn't allowed for direct posting.
              const reply = await apiSendChatMessage(profileId, content.text, clientMessageId);
              saved = { ...toChatMessage(reply), status: "sent", replyTo: options.replyTo };
            }
          } else {
            const reply = await apiSendChatMessage(profileId, content.text, clientMessageId);
            saved = {
              ...toChatMessage(reply),
              status: "sent",
              ...(options?.replyTo ? { replyTo: options.replyTo } : {}),
            };
          }

          if (options?.replyTo) {
            localExtrasByMsgId.current.set(saved.id, { replyTo: options.replyTo });
          }

          setThreads((current) => {
            const thread = current[profileId];
            if (!thread) return current;
            const messages = thread.messages.some((message) => message.id === saved.id)
              ? thread.messages.filter((message) => message.id !== localId)
              : thread.messages.map((message) => (message.id === localId ? saved : message));
            return { ...current, [profileId]: { ...thread, messages } };
          });
          return;
        }

        // Media attachment (photo, video, voice note, document) via Eventis chat attachments endpoint.
        const fileUri = content.uri;
        if (!fileUri) throw new Error("Selected file could not be read.");
        const conversationId = await ensureFindLoveConversationId(profileId, options?.peerUserId);
        const fallbackType =
          content.kind === "video"
            ? "video/mp4"
            : content.kind === "image"
              ? "image/jpeg"
              : content.kind === "voice"
                ? "audio/mp4"
                : content.mimeType || "application/octet-stream";
        const mimeType = inferMimeType(fileUri, fallbackType);
        const ext = extensionOf(fileUri);
        const fileName =
          content.kind === "document"
            ? content.name
            : `${content.kind}-${Date.now()}.${ext ?? (content.kind === "video" ? "mp4" : content.kind === "image" ? "jpg" : "m4a")}`;

        const form = new FormData();
        await appendLocalFile(form, "file", fileUri, fileName, mimeType);
        if ((content.kind === "image" || content.kind === "video") && content.caption?.trim()) {
          form.append("content", content.caption.trim());
        }
        if (options?.replyTo) form.append("replyToId", options.replyTo.id);
        if (content.kind === "voice") form.append("durationMs", String(content.durationMs));
        if (content.kind === "video" && content.durationMs !== undefined) {
          form.append("durationMs", String(content.durationMs));
        }
        if (content.kind === "image") {
          if (content.width !== undefined) form.append("width", String(content.width));
          if (content.height !== undefined) form.append("height", String(content.height));
        }
        form.append("clientMessageId", clientMessageId);

        const uploaded = await api.postForm<{ id: string; createdAt?: string }>(
          `/api/v1/chat/conversations/${encodeURIComponent(conversationId)}/messages/attachments`,
          form,
        );
        const saved: LoveChatMessage = {
          ...content,
          id: uploaded.id,
          sentAt: uploaded.createdAt ?? sentAt,
          own: true,
          status: "sent",
          ...(options?.replyTo ? { replyTo: options.replyTo } : {}),
        } as LoveChatMessage;

        if (options?.replyTo) {
          localExtrasByMsgId.current.set(saved.id, { replyTo: options.replyTo });
        }
        const existingMedia = mediaMessagesByProfile.current.get(profileId) ?? [];
        mediaMessagesByProfile.current.set(profileId, [...existingMedia, saved]);

        setThreads((current) => {
          const thread = current[profileId];
          if (!thread) return current;
          return {
            ...current,
            [profileId]: {
              ...thread,
              messages: thread.messages.map((message) => (message.id === localId ? saved : message)),
            },
          };
        });
      } catch (error) {
        setThreads((current) => {
          const thread = current[profileId];
          if (!thread) return current;
          return { ...current, [profileId]: { ...thread, messages: thread.messages.filter((message) => message.id !== localId) } };
        });
        throw error instanceof Error ? error : new Error("Your message wasn't sent. Please try again.");
      }
    },
    [ensureFindLoveConversationId, update, userId],
  );

  const keepRequestMessage = useCallback(
    (profileId: string, text: string) => {
      if (USE_FINDLOVE_API) return;
      const id = `love-request-${profileId}`;
      update((current) => {
        const messages = current[profileId]?.messages ?? [];
        if (messages.some((message) => message.id === id)) return current;
        const first = messages[0] ? Date.parse(messages[0].sentAt) - 1000 : Date.now();
        const message: LoveChatMessage = { id, kind: "text", text, own: false, sentAt: new Date(first).toISOString() };
        return { ...current, [profileId]: { messages: [message, ...messages], readAt: current[profileId]?.readAt ?? new Date().toISOString() } };
      });
    },
    [update],
  );

  const markRead = useCallback(
    (profileId: string) => {
      const thread = threadsRef.current[profileId];
      if (!thread || countUnread(thread) === 0) return;
      const readAt = new Date().toISOString();
      update((current) => {
        const latest = current[profileId];
        if (!latest) return current;
        return {
          ...current,
          [profileId]: { ...latest, readAt, ...(latest.unreadCount !== undefined ? { unreadCount: 0 } : {}) },
        };
      });
      if (USE_FINDLOVE_API) void apiMarkChatRead(profileId).catch(() => {});
    },
    [update],
  );

  const emitActivity = useCallback(
    (profileId: string, kind: LovePeerActivityKind, active: boolean, peerUserId?: string) => {
      if (!USE_FINDLOVE_API || !userId) return;
      const socket = socketRef.current;
      if (!socket?.connected) return;
      const throttleKey = `${profileId}:${kind}:${active ? "1" : "0"}`;
      const now = Date.now();
      if (active && now - (lastEmitRef.current.get(throttleKey) ?? 0) < 2200) {
        return;
      }
      lastEmitRef.current.set(throttleKey, now);

      const sendWithConversation = (conversationId: string) => {
        const payload = {
          conversationId,
          userId,
          activity: kind,
          kind,
          active,
          isTyping: kind === "typing" ? active : false,
          isRecording: kind === "recording" ? active : false,
        };
        socket.emit("chat:activity", payload);
        socket.emit(kind === "recording" ? "chat:recording" : "chat:typing", payload);
      };

      const cached = conversationIdByProfile.current.get(profileId);
      if (cached) {
        sendWithConversation(cached);
        return;
      }
      if (peerUserId) {
        void ensureFindLoveConversationId(profileId, peerUserId)
          .then(sendWithConversation)
          .catch(() => {});
      }
    },
    [ensureFindLoveConversationId, userId],
  );

  const getPeerActivity = useCallback(
    (peerUserId?: string): LovePeerActivityKind | null => {
      if (!peerUserId) return null;
      const entry = peerActivities[peerUserId];
      if (!entry || entry.expiresAt <= Date.now()) return null;
      return entry.kind;
    },
    [peerActivities],
  );

  const totalUnread = useMemo(
    () =>
      Object.entries(threads).reduce(
        (sum, [profileId, thread]) =>
          pendingChatIds.has(profileId)
            ? sum
            : sum + (countUnread(thread) > 0 ? 1 : 0),
        0,
      ),
    [threads, pendingChatIds],
  );

  const peekChat = useCallback(
    async (profileId: string) => {
      if (!USE_FINDLOVE_API || !profileId) return;
      try {
        await loadChat(profileId);
      } catch {
        // Keep whatever cached thread preview exists.
      }
    },
    [loadChat],
  );

  const value = useMemo(
    () => ({
      threads,
      isLoading,
      error,
      totalUnread,
      reactToMessage,
      sendMessage,
      editMessage,
      deleteMessage,
      deleteMessageForMe,
      keepRequestMessage,
      markRead,
      peekChat,
      watchChat,
      refreshChats,
      emitActivity,
      getPeerActivity,
    }),
    [
      threads,
      isLoading,
      error,
      totalUnread,
      reactToMessage,
      sendMessage,
      editMessage,
      deleteMessage,
      deleteMessageForMe,
      keepRequestMessage,
      markRead,
      peekChat,
      watchChat,
      refreshChats,
      emitActivity,
      getPeerActivity,
    ],
  );

  return <FindLoveChatContext.Provider value={value}>{children}</FindLoveChatContext.Provider>;
}

function toChatMessage(message: ApiLoveChatMessage): LoveChatMessage {
  return { reactions: message.reactions, id: message.id, kind: "text", text: message.text, own: message.own, sentAt: message.sentAt };
}

export function useFindLoveChat() {
  const context = useContext(FindLoveChatContext);
  if (!context) throw new Error("useFindLoveChat must be used within FindLoveChatProvider");
  return context;
}

export function useFindLoveChatOptional() {
  return useContext(FindLoveChatContext);
}
