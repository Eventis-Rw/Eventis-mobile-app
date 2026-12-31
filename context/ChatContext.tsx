import { publishMessageReactionUpdate, type MessageReaction, type MessageReactionUpdate } from "@/utils/messageReactions";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Contacts from "expo-contacts";
import { useRouter } from "expo-router";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState, Linking, Platform, Share } from "react-native";
import { io, type Socket } from "socket.io-client";

import { useAuth } from "@/context/AuthContext";
import { useNotificationsOptional } from "@/context/NotificationsContext";
import { createApiChatService, resolveAvatarUrl } from "@/services/apiChatService";
import {
  getCachedDeviceNotificationPrefs,
  presentBackgroundChatNotification,
  setActiveNotificationConversation,
  syncAppBadgeCount,
} from "@/services/notificationEngine";
import {
  mapApiChatList,
  stripChatListTags,
  type ApiChatListPayload,
  type ChatListEntry,
  type CreateChatListInput,
  type ResolvedChatList,
  type ReviewIkibinaPaymentInput,
  type SubmitIkibinaPaymentInput,
  type UpdateChatListEntryInput,
  type UpdateChatListSettingsInput,
  type UpsertChatListEntryInput,
} from "@/utils/chatLists";
import { parseGroupCallEnded, parseGroupCallInvite } from "@/utils/groupCallInvite";
import {
  chatMessagePreview,
  chatService,
  serializeChatService,
  type ChatContact,
  type ChatConversation,
  type ChatContactUpdate,
  type ChatGroupMember,
  type ChatGroupSummary,
  type ChatMessage,
  type ChatService,
  type ChatUserSearchPage,
  type GroupMemberRole,
  type GroupSearchInput,
  type GroupSettingsInput,
  type PhoneLookupResult,
  type SendMessageOptions,
} from "@/services/chatService";
import { API_BASE, getToken, refreshSession } from "@/utils/apiClient";

const LAST_SEEN_STORAGE_KEY = "@eventis_chat_last_seen_v1";

function pickLatestIso(...values: (string | null | undefined)[]): string | null {
  let best: string | null = null;
  let bestMs = -Infinity;
  for (const val of values) {
    if (!val) continue;
    const ms = Date.parse(val);
    if (Number.isFinite(ms) && ms > bestMs) {
      bestMs = ms;
      best = val;
    }
  }
  return best;
}
import {
  formatChatActivityLabel,
  pruneExpiredActivities,
  type ChatActivityEntry,
  type ChatActivityKind,
} from "@/utils/chatActivity";
import {
  composeAwayReplyText,
  getCachedAwayReplySettings,
  hasAwayRepliedInSession,
  markAwayRepliedInSession,
  syncAwayReplyFromServer,
  unmarkAwayRepliedInSession,
} from "@/utils/chatAwayReply";
import {
  formatGroupEventText,
  stripRichMessageTags,
  type RichGroupEvent,
} from "@/utils/chatRichMessages";
import { stripGroupCallTag } from "@/utils/groupCallInvite";
import {
  canDeleteForEveryone,
  canEditMessage,
  hideMessageForMe,
  readHiddenMessageIds,
} from "@/utils/messageActions";
import { extractSharedEventId } from "@/utils/shareEvent";

const PENDING_INVITE_KEY = "@eventis_pending_invite";
const REALTIME_SYNC_EVENTS = [
  "chat:message:updated",
  "chat:message:deleted",
  "chat:receipts:read",
  "chat:receipts:delivered",
  "chat:conversation:updated",
] as const;

interface IncomingRealtimeMessage {
  id?: string;
  conversationId?: string;
  senderId?: string;
  service?: string;
  type?: string;
  content?: string | null;
}

interface IncomingContactJoined {
  userId: string;
  firstName?: string | null;
  lastName?: string | null;
  displayName?: string | null;
  avatarUrl?: string | null;
}

interface IncomingRealtimeActivity {
  conversationId?: string;
  chatId?: string;
  roomId?: string;
  userId?: string;
  senderId?: string;
  actorId?: string;
  userName?: string;
  senderName?: string;
  actorName?: string;
  displayName?: string;
  name?: string;
  user?: {
    id?: string;
    name?: string;
    displayName?: string;
    username?: string;
  } | null;
  activity?: string | null;
  type?: string | null;
  state?: string | null;
  status?: string | null;
  mediaType?: string | null;
  isTyping?: boolean;
  isRecording?: boolean;
  isRecordingVideo?: boolean;
  active?: boolean;
}

function realtimePreview(payload: IncomingRealtimeMessage) {
  const content = payload.content?.trim();
  if (content) {
    const clean = stripChatListTags(
      stripRichMessageTags(stripGroupCallTag(content)),
    );
    if (extractSharedEventId(clean)) return "📅 Shared an event";
    return clean || "New message";
  }
  if (payload.type === "IMAGE") return "Photo";
  if (payload.type === "VOICE") return "Voice message";
  if (payload.type === "FILE") return "Attachment";
  return "New message";
}

interface ChatContextValue {
  contacts: ChatContact[];
  conversations: ChatConversation[];
  allMessages: ChatMessage[];
  messagesByConversation: Record<string, ChatMessage[]>;
  isLoading: boolean;
  error: string | null;
  isDemoMode: boolean;
  refresh: () => Promise<boolean>;
  getContact: (contactId: string) => ChatContact | undefined;
  getConversation: (conversationId: string) => ChatConversation | undefined;
  loadAttachment: (messageId: string) => Promise<Partial<ChatMessage>>;
  loadMessages: (conversationId: string) => Promise<void>;
  startConversation: (contactId: string) => Promise<ChatConversation>;
  sendMessage: (
    conversationId: string,
    text: string,
    options?: SendMessageOptions,
  ) => Promise<void>;
  reactToMessage: (conversationId: string, messageId: string, emoji: string | null) => Promise<void>;
  editMessage: (
    conversationId: string,
    messageId: string,
    text: string,
  ) => Promise<void>;
  deleteMessage: (conversationId: string, messageId: string) => Promise<void>;
  deleteMessageForMe: (conversationId: string, messageId: string) => Promise<void>;
  createPoll: (
    conversationId: string,
    question: string,
    options: string[],
  ) => Promise<void>;
  votePoll: (
    conversationId: string,
    messageId: string,
    pollOptionId: string,
  ) => Promise<void>;
  retractPollVote: (conversationId: string, messageId: string) => Promise<void>;
  createList: (
    conversationId: string,
    input: CreateChatListInput,
  ) => Promise<void>;
  upsertMyListEntry: (
    conversationId: string,
    list: ResolvedChatList,
    input: UpsertChatListEntryInput,
  ) => Promise<void>;
  updateListEntry: (
    conversationId: string,
    list: ResolvedChatList,
    entry: ChatListEntry,
    patch: UpdateChatListEntryInput,
  ) => Promise<void>;
  removeListEntry: (
    conversationId: string,
    list: ResolvedChatList,
    entry: ChatListEntry,
  ) => Promise<void>;
  updateListSettings: (
    conversationId: string,
    list: ResolvedChatList,
    patch: UpdateChatListSettingsInput,
  ) => Promise<void>;
  submitIkibinaPayment: (
    conversationId: string,
    list: ResolvedChatList,
    input: SubmitIkibinaPaymentInput,
  ) => Promise<void>;
  reviewIkibinaPayment: (
    conversationId: string,
    list: ResolvedChatList,
    input: ReviewIkibinaPaymentInput,
  ) => Promise<void>;
  openNextIkibinaPeriod: (
    conversationId: string,
    list: ResolvedChatList,
    actorName?: string,
  ) => Promise<void>;
  setListTreasurer: (
    conversationId: string,
    list: ResolvedChatList,
    userId: string,
    isTreasurer: boolean,
    actorName?: string,
  ) => Promise<void>;
  clearConversation: (
    conversationId: string,
    remove?: boolean,
  ) => Promise<void>;
  setMuted: (conversationId: string, muted: boolean) => Promise<void>;
  setBlocked: (contactId: string, blocked: boolean) => Promise<void>;
  reportContact: (
    contactId: string,
    reason: string,
    messageId?: string,
  ) => Promise<void>;
  simulateIncoming: (conversationId: string) => Promise<void>;
  typingConversationId: string | null;
  activityByConversation: Record<string, ChatActivityEntry[]>;
  presenceByUserId: Record<string, { isOnline: boolean; lastSeenAt?: string | null }>;
  getActivityEntries: (conversationId: string) => ChatActivityEntry[];
  getActivityHint: (
    conversationId: string,
    isGroup?: boolean,
    resolveName?: (userId: string, fallback?: string) => string,
  ) => { label: string; kind: ChatActivityKind } | null;
  setChatActivity: (
    conversationId: string,
    kind: ChatActivityKind | null,
  ) => void;
  notification: { conversationId: string; text: string; senderId?: string; previews?: string[] } | null;
  dismissNotification: (expected?: NonNullable<ChatContextValue["notification"]>) => void;
  /** Telegram-style "X joined Eventis" top banner, for a just-registered contact. */
  contactJoined: { contactId: string; name: string; avatarUrl?: string } | null;
  dismissContactJoined: () => void;
  /** Contacts who joined during this session, with no conversation yet — for a "newly joined" chat-list row. */
  justJoinedContacts: ChatContact[];
  setActiveConversation: (id: string | null, expectedPreviousId?: string) => void;
  inviteContact: (
    contactId: string,
    channel?: "share" | "whatsapp" | "sms",
  ) => Promise<void>;
  updateContactName: (contactId: string, name: string) => Promise<void>;
  updateContact: (
    contactId: string,
    update: ChatContactUpdate,
  ) => Promise<ChatContact>;
  lookupPhone: (phone: string) => Promise<PhoneLookupResult>;
  searchUsers: (query: string, page?: number) => Promise<ChatUserSearchPage>;
  markConversationRead: (conversationId: string) => Promise<void>;
  syncDeviceContacts: () => Promise<number>;
  acceptInvitation: (token: string) => Promise<ChatConversation>;
  createGroup: (
    title: string,
    memberContactIds: string[],
    settings?: GroupSettingsInput,
  ) => Promise<ChatConversation>;
  addMembersToGroup: (
    conversationId: string,
    contactIds: string[],
    targetNames?: string[],
  ) => Promise<ChatConversation>;
  searchGroups: (
    input: GroupSearchInput,
  ) => Promise<{ items: ChatGroupSummary[]; total: number }>;
  joinGroupById: (groupId: string) => Promise<ChatConversation>;
  joinGroupByInviteCode: (inviteCode: string) => Promise<ChatConversation>;
  leaveGroup: (conversationId: string) => Promise<void>;
  listJoinRequests: (conversationId: string) => Promise<ChatGroupMember[]>;
  approveJoinRequest: (
    conversationId: string,
    userId: string,
    targetName?: string,
  ) => Promise<void>;
  rejectJoinRequest: (conversationId: string, userId: string) => Promise<void>;
  removeGroupMember: (
    conversationId: string,
    userId: string,
    targetName?: string,
  ) => Promise<void>;
  setGroupMemberBan: (
    conversationId: string,
    userId: string,
    banned: boolean,
    targetName?: string,
  ) => Promise<void>;
  setGroupMemberRole: (
    conversationId: string,
    userId: string,
    role: Extract<GroupMemberRole, "ADMIN" | "MEMBER">,
    targetName?: string,
  ) => Promise<void>;
  transferGroupOwnership: (
    conversationId: string,
    userId: string,
    targetName?: string,
  ) => Promise<void>;
  updateGroupSettings: (
    conversationId: string,
    input: GroupSettingsInput,
  ) => Promise<ChatConversation>;
  updateGroupAvatar: (conversationId: string, imageUri: string) => Promise<ChatConversation>;
  refreshGroup: (
    conversationId: string,
  ) => Promise<{ conversation: ChatConversation; members: ChatGroupMember[] }>;
  logCall: (
    conversationId: string,
    type: "VOICE" | "VIDEO",
    status: "MISSED" | "ENDED" | "REJECTED" | "CANCELLED",
    durationSec?: number,
  ) => Promise<ChatMessage>;
}

const ChatContext = createContext<ChatContextValue | null>(null);

function sortConversations(conversations: ChatConversation[]) {
  return [...conversations].sort(
    (first, second) =>
      Date.parse(second.lastMessageAt) - Date.parse(first.lastMessageAt),
  );
}

export function ChatProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const router = useRouter();
  const isDemoMode = !user || Boolean(user.isDemo);
  const service = useMemo<ChatService>(() => {
    if (user && !user.isDemo) {
      return serializeChatService(createApiChatService(() => user.id), [
        "load",
        "getMessages",
        "loadAttachment",
        "sendMessage",
        "markConversationRead",
        "reactToMessage",
        "editMessage",
        "deleteMessage",
        "startConversation",
        "searchUsers",
        "lookupPhone",
        "searchGroups",
        "refreshGroup",
        "listJoinRequests",
        "addMembersToGroup",
        "createGroup",
        "joinGroupById",
        "joinGroupByInviteCode",
        "leaveGroup",
        "approveJoinRequest",
        "rejectJoinRequest",
        "removeGroupMember",
        "setGroupMemberBan",
        "setGroupMemberRole",
        "transferGroupOwnership",
        "updateGroupSettings",
        "updateGroupAvatar",
      ]);
    }
    return chatService;
  }, [user?.id, user?.isDemo]);
  const serviceRef = useRef(service);
  useEffect(() => {
    serviceRef.current = service;
  }, [service]);
  const [contacts, setContacts] = useState<ChatContact[]>([]);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [allMessages, setAllMessages] = useState<ChatMessage[]>([]);
  const [messagesByConversation, setMessagesByConversation] = useState<
    Record<string, ChatMessage[]>
  >({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [typingConversationId, setTypingConversationId] = useState<
    string | null
  >(null);
  const [activityByConversation, setActivityByConversation] = useState<
    Record<string, ChatActivityEntry[]>
  >({});
  const [presenceByUserId, setPresenceByUserId] = useState<
    Record<string, { isOnline: boolean; lastSeenAt?: string | null }>
  >({});
  const memberNamesRef = useRef<Map<string, string>>(new Map());
  const socketRef = useRef<Socket | null>(null);
  const lastActivityEmitRef = useRef<{
    conversationId: string;
    kind: ChatActivityKind | null;
    at: number;
  } | null>(null);
  const [notification, setNotification] = useState<{
    conversationId: string;
    text: string;
    senderId?: string;
    previews?: string[];
  } | null>(null);
  const [contactJoined, setContactJoined] = useState<{
    contactId: string;
    name: string;
    avatarUrl?: string;
  } | null>(null);
  const [justJoinedContactIds, setJustJoinedContactIds] = useState<Set<string>>(new Set());
  const seenContactJoined = useRef<Set<string>>(new Set());
  const dismissContactJoined = useCallback(() => setContactJoined(null), []);
  const activeConversation = useRef<string | null>(null);
  const conversationsRef = useRef<ChatConversation[]>(conversations);
  const contactsRef = useRef<ChatContact[]>(contacts);
  const lastSeenCacheRef = useRef<Map<string, string>>(new Map());
  const lastSeenPersistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const persistLastSeenCache = useCallback(() => {
    if (lastSeenPersistTimerRef.current) clearTimeout(lastSeenPersistTimerRef.current);
    lastSeenPersistTimerRef.current = setTimeout(() => {
      const entries = Array.from(lastSeenCacheRef.current.entries())
        .sort((a, b) => Date.parse(b[1]) - Date.parse(a[1]))
        .slice(0, 300);
      void AsyncStorage.setItem(
        LAST_SEEN_STORAGE_KEY,
        JSON.stringify(Object.fromEntries(entries)),
      ).catch(() => {});
    }, 500);
  }, []);

  const rememberLastSeen = useCallback(
    (userId: string, ...candidates: (string | null | undefined)[]): string | null => {
      const merged = pickLatestIso(lastSeenCacheRef.current.get(userId), ...candidates);
      if (merged && merged !== lastSeenCacheRef.current.get(userId)) {
        lastSeenCacheRef.current.set(userId, merged);
        persistLastSeenCache();
      }
      return merged;
    },
    [persistLastSeenCache],
  );

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(LAST_SEEN_STORAGE_KEY)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (!parsed || typeof parsed !== "object") return;
        for (const [uid, iso] of Object.entries(parsed)) {
          if (typeof iso === "string" && Number.isFinite(Date.parse(iso))) {
            const best = pickLatestIso(lastSeenCacheRef.current.get(uid), iso);
            if (best) lastSeenCacheRef.current.set(uid, best);
          }
        }
        setContacts((current) =>
          current.map((c) => {
            const merged = pickLatestIso(c.lastSeenAt, lastSeenCacheRef.current.get(c.id));
            return merged && merged !== c.lastSeenAt ? { ...c, lastSeenAt: merged } : c;
          }),
        );
      })
      .catch(() => {});
    return () => {
      active = false;
      if (lastSeenPersistTimerRef.current) clearTimeout(lastSeenPersistTimerRef.current);
    };
  }, []);
  const notificationsCtx = useNotificationsOptional();
  useEffect(() => {
    if (user && !user.isDemo) {
      void syncAwayReplyFromServer();
    }
  }, [user?.id, user?.isDemo]);
  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);
  useEffect(() => {
    contactsRef.current = contacts;
  }, [contacts]);

  // Keep OS app icon badge (iOS & Android launchers) in sync with real unread count
  useEffect(() => {
    if (!user) {
      void syncAppBadgeCount(0);
      return;
    }
    const chatUnread = conversations.reduce(
      (sum, c) => sum + (c.muted ? 0 : Math.max(0, c.unreadCount || 0)),
      0,
    );
    const generalUnread = Math.max(0, notificationsCtx?.unreadCount ?? 0);
    void syncAppBadgeCount(chatUnread + generalUnread);
  }, [conversations, notificationsCtx?.unreadCount, user]);

  const setActiveConversation = useCallback(
    (id: string | null, expectedPreviousId?: string) => {
      if (
        id === null &&
        expectedPreviousId &&
        activeConversation.current !== expectedPreviousId
      ) {
        return;
      }
      activeConversation.current = id;
      setActiveNotificationConversation(id);
      if (id) setNotification(current => current?.conversationId === id ? null : current);
    },
    [],
  );
  const dismissNotification = useCallback((expected?: NonNullable<ChatContextValue["notification"]>) => {
    setNotification(current => !expected || current === expected ? null : current);
  }, []);

  /** Returns whether the load succeeded, so the initial mount effect below can
   * retry automatically on a flaky connection instead of leaving the chat
   * list empty until the user notices and taps the "tap to retry" banner. */
  const refresh = useCallback(async (reuseDirectory = false): Promise<boolean> => {
    if (!user) {
      setContacts([]);
      setConversations([]);
      setMessagesByConversation({});
      setAllMessages([]);
      setIsLoading(false);
      setError(null);
      return true;
    }
    const source = serviceRef.current;
    setError(null);
    try {
      const snapshot = await source.load(reuseDirectory);
      if (source !== serviceRef.current) return true;
      const nowIso = new Date().toISOString();
      const prevById = new Map(contactsRef.current.map((c) => [c.id, c]));
      const selfId = user?.id;
      const mergedContacts = snapshot.contacts
        .filter((c) => !selfId || c.id !== selfId)
        .map((c) => {
        const prev = prevById.get(c.id);
        const transitionedOffline = Boolean(prev?.isOnline && !c.isOnline);
        const bestLastSeen = rememberLastSeen(
          c.id,
          c.lastSeenAt,
          prev?.lastSeenAt,
          c.isOnline || transitionedOffline ? nowIso : null,
        );
        return bestLastSeen !== c.lastSeenAt ? { ...c, lastSeenAt: bestLastSeen } : c;
      });
      const snapshotContactIds = new Set(mergedContacts.map((c) => c.id));
      const activeId = activeConversation.current;
      const retainedConvos = conversationsRef.current.filter(
        (c) =>
          (c.id === activeId || c.lastMessageStatus === "pending") &&
          !snapshot.conversations.some((s) => s.id === c.id),
      );
      for (const rc of retainedConvos) {
        if (!snapshotContactIds.has(rc.contactId)) {
          const retainedContact = prevById.get(rc.contactId);
          if (retainedContact) {
            mergedContacts.push(retainedContact);
            snapshotContactIds.add(retainedContact.id);
          }
        }
      }
      setContacts(mergedContacts);
      setPresenceByUserId((current) => {
        let changed = false;
        const next = { ...current };
        for (const c of mergedContacts) {
          if (c.isGroup || c.id.startsWith("group:") || c.id.startsWith("phone:")) continue;
          if (c.name) memberNamesRef.current.set(c.id, c.name);
          const prev = next[c.id];
          const isOnline = Boolean(c.isOnline);
          const lastSeenAt = c.lastSeenAt ?? prev?.lastSeenAt ?? null;
          if (!prev || prev.isOnline !== isOnline || prev.lastSeenAt !== lastSeenAt) {
            next[c.id] = { isOnline, lastSeenAt };
            changed = true;
          }
        }
        return changed ? next : current;
      });
      const visibleConversations = snapshot.conversations.filter(
        (item) => item.isGroup || !selfId || item.contactId !== selfId,
      );
      setConversations(current => {
        const pending = new Map(current.filter(item => item.lastMessageStatus === "pending").map(item => [item.id, item]));
        const snapshotIds = new Set(visibleConversations.map(item => item.id));
        const activeOrPendingMissing = current.filter(
          item => (item.id === activeConversation.current || item.lastMessageStatus === "pending") && !snapshotIds.has(item.id),
        );
        if (!pending.size && !activeOrPendingMissing.length) return visibleConversations;
        const updated = visibleConversations.map(item => {
          const sending = pending.get(item.id);
          return sending ? { ...item, lastMessage: sending.lastMessage, lastMessageAt: sending.lastMessageAt, lastMessageStatus: sending.lastMessageStatus } : item;
        });
        return sortConversations([...activeOrPendingMissing, ...updated]);
      });
      setAllMessages(snapshot.messages);

      // Catch-up Away auto-reply for any unread 1-on-1 messages that arrived
      // while the app was offline/backgrounded during an active Away session.
      const away = getCachedAwayReplySettings();
      const awayText = composeAwayReplyText(away);
      if (away.enabled && away.enabledAt > 0 && awayText) {
        const contactMap = new Map(snapshot.contacts.map((c) => [c.id, c]));
        for (const item of snapshot.conversations) {
          if (
            item.isGroup ||
            item.unreadCount <= 0 ||
            item.lastMessageStatus !== undefined ||
            activeConversation.current === item.id ||
            hasAwayRepliedInSession(item.id, away.sessionId)
          ) {
            continue;
          }
          const peer = contactMap.get(item.contactId);
          if (peer?.blocked) continue;
          const lastAt = item.lastMessageAt ? Date.parse(item.lastMessageAt) : 0;
          if (!Number.isFinite(lastAt) || lastAt < away.enabledAt) continue;
          markAwayRepliedInSession(item.id, away.sessionId);
          void source
            .sendMessage(item.id, awayText)
            .catch(() => unmarkAwayRepliedInSession(item.id));
        }
      }
      return true;
    } catch (cause) {
      if (source !== serviceRef.current) return true;
      setError(
        cause instanceof Error
          ? cause.message
          : "Your conversations could not be loaded.",
      );
      return false;
    } finally {
      if (source === serviceRef.current) setIsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    setNotification(null);
    setContacts([]);
    setConversations([]);
    setMessagesByConversation({});
    setAllMessages([]);
    setError(null);
    if (!user) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    let cancelled = false;
    // A flaky connection can fail the first attempt; retry once more after a
    // short pause before falling back to the manual "tap to retry" banner.
    // Kept to just one extra round: apiClient.ts already retries each
    // individual request once, so stacking more here would turn a genuine
    // outage into a long stuck-loading wait instead of a quick, clear error.
    void (async () => {
      for (const delayMs of [0, 2000]) {
        if (cancelled) return;
        if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
        if (cancelled) return;
        setIsLoading(true);
        if (await refresh()) return;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, service, refresh]);

  const contactsById = useMemo(() => new Map(contacts.map(contact => [contact.id, contact])), [contacts]);
  const getContact = useCallback(
    (contactId: string) => contactsById.get(contactId),
    [contactsById],
  );

  const getConversation = useCallback(
    (conversationId: string) =>
      conversations.find((conversation) => conversation.id === conversationId),
    [conversations],
  );

  const justJoinedContacts = useMemo(
    () => contacts.filter((contact) => justJoinedContactIds.has(contact.id)),
    [contacts, justJoinedContactIds],
  );

  const hiddenMessageIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    void readHiddenMessageIds("eventis", user?.id).then((ids) => {
      if (!active) return;
      hiddenMessageIdsRef.current = ids;
      if (ids.size > 0) {
        setAllMessages((current) => current.filter((m) => !ids.has(m.id)));
        setMessagesByConversation((current) => {
          const next: Record<string, ChatMessage[]> = {};
          for (const [convId, list] of Object.entries(current)) {
            next[convId] = list.filter((m) => !ids.has(m.id));
          }
          return next;
        });
      }
    });
    return () => {
      active = false;
    };
  }, [user?.id]);

  const historyRequests = useRef(new Map<string, Set<string>>());
  const loadAttachment = useCallback(async (messageId: string) => {
    return await serviceRef.current.loadAttachment?.(messageId) ?? {};
  }, []);
  const loadMessages = useCallback(async (conversationId: string) => {
    const source = serviceRef.current;
    const sentDuringRequest = new Set<string>();
    historyRequests.current.set(conversationId, sentDuringRequest);
    const isCurrent = () => source === serviceRef.current && historyRequests.current.get(conversationId) === sentDuringRequest;
    try {
      const fetched = await source.getMessages(conversationId, true);
      if (!isCurrent()) return;
      const hidden = hiddenMessageIdsRef.current;
      const messages = hidden.size > 0 ? fetched.filter((m) => !hidden.has(m.id)) : fetched;
      const ids = new Set(fetched.map(message => message.id));
      setError(null);
      setMessagesByConversation(current => {
        const existing = current[conversationId] ?? [];
        const existingById = new Map(existing.map((m) => [m.id, m]));
        // Preserve already-hydrated local media URIs so background syncs never flash
        // a freshly sent or viewed photo/video back to "Loading...".
        const mergedMessages = messages.map((msg) => {
          const prev = existingById.get(msg.id);
          if (!prev) return msg;
          if (!msg.attachmentDeferred) return msg;
          const hasHydratedPrev = Boolean(
            prev.imageUri || prev.videoUri || prev.audioUri || prev.fileUri,
          );
          if (!hasHydratedPrev) return msg;
          return {
            ...msg,
            attachmentDeferred: false,
            ...(prev.imageUri && !msg.imageUri ? { imageUri: prev.imageUri } : {}),
            ...(prev.videoUri && !msg.videoUri ? { videoUri: prev.videoUri } : {}),
            ...(prev.audioUri && !msg.audioUri ? { audioUri: prev.audioUri } : {}),
            ...(prev.fileUri && !msg.fileUri ? { fileUri: prev.fileUri } : {}),
          };
        });
        const local = existing.filter((item) => {
          if (ids.has(item.id) || hidden.has(item.id)) return false;
          if (item.status !== "pending" && !sentDuringRequest.has(item.id)) return false;
          // Drop optimistic pending duplicate if the server message already arrived over socket.
          if (item.status === "pending" && item.direction === "outgoing") {
            const pendingMs = Date.parse(item.sentAt);
            const matchedOnServer = mergedMessages.some(
              (srv) =>
                srv.direction === "outgoing" &&
                srv.text.trim() === item.text.trim() &&
                Math.abs(Date.parse(srv.sentAt) - pendingMs) < 20_000,
            );
            if (matchedOnServer) return false;
          }
          return true;
        });
        return { ...current, [conversationId]: [...mergedMessages, ...local] };
      });
    } catch {
      if (!isCurrent()) return;
      setError("Messages could not be loaded.");
      throw new Error("Messages could not be loaded. Please try again.");
    } finally {
      if (isCurrent()) historyRequests.current.delete(conversationId);
    }
  }, []);

  const upsertContacts = useCallback((incoming: ChatContact[]) => {
    if (!incoming.length) return;
    const selfId = user?.id;
    setContacts((current) => {
      const byId = new Map(current.map((c) => [c.id, c]));
      let changed = false;
      for (const next of incoming) {
        if (selfId && next.id === selfId) continue;
        const existing = byId.get(next.id);
        if (!existing) {
          byId.set(next.id, next);
          changed = true;
        } else {
          const merged: ChatContact = {
            ...next,
            ...existing,
            // Preserve richer address-book name/phone while hydrating newly fetched username/avatar/status
            name:
              existing.isInAddressBook && existing.name
                ? existing.name
                : next.name || existing.name,
            phone: existing.phone || next.phone,
            username: next.username ?? existing.username,
            avatarUrl:
              existing.avatarUrl && !existing.avatarUrl.startsWith("data:")
                ? existing.avatarUrl
                : next.avatarUrl || existing.avatarUrl,
            headline: existing.headline || next.headline,
            isEventisUser: existing.isEventisUser || next.isEventisUser,
            isOnline:
              typeof next.isOnline === "boolean"
                ? next.isOnline
                : existing.isOnline,
            lastSeenAt: pickLatestIso(existing.lastSeenAt, next.lastSeenAt),
          };
          if (
            merged.name !== existing.name ||
            merged.username !== existing.username ||
            merged.avatarUrl !== existing.avatarUrl ||
            merged.isOnline !== existing.isOnline ||
            merged.lastSeenAt !== existing.lastSeenAt ||
            merged.isEventisUser !== existing.isEventisUser
          ) {
            byId.set(next.id, merged);
            changed = true;
          }
        }
      }
      return changed ? Array.from(byId.values()) : current;
    });
  }, [user?.id]);

  const startConversation = useCallback(async (contactId: string) => {
    const conversation = await serviceRef.current.startConversation(contactId);
    const cachedContact =
      serviceRef.current.getCachedContact?.(conversation.contactId) ??
      serviceRef.current.getCachedContact?.(contactId);
    if (cachedContact) {
      upsertContacts([cachedContact]);
    } else if (
      !contactsRef.current.some((c) => c.id === conversation.contactId)
    ) {
      upsertContacts([
        {
          id: conversation.contactId,
          name: conversation.title?.trim() || "Eventis user",
          phone: "",
          avatarUrl: conversation.avatarUrl || "",
          headline: "On Eventis",
          isEventisUser: true,
          isInAddressBook: false,
        },
      ]);
    }
    setConversations((current) =>
      current.some((item) => item.id === conversation.id)
        ? current
        : sortConversations([conversation, ...current]),
    );
    setJustJoinedContactIds((current) => {
      if (!current.has(contactId)) return current;
      const next = new Set(current);
      next.delete(contactId);
      return next;
    });
    return conversation;
  }, [upsertContacts]);

  const createGroup = useCallback(
    async (title: string, memberContactIds: string[], settings?: GroupSettingsInput) => {
      const conversation = await serviceRef.current.createGroup(
        title,
        memberContactIds,
        settings,
      );
      const cachedGroup = serviceRef.current.getCachedContact?.(
        conversation.contactId,
      );
      if (cachedGroup) {
        upsertContacts([cachedGroup]);
      } else {
        upsertContacts([
          {
            id: conversation.contactId,
            name: conversation.title?.trim() || title.trim() || "Group chat",
            phone: "",
            avatarUrl: conversation.avatarUrl || "",
            headline: `${conversation.memberCount ?? memberContactIds.length + 1} members`,
            isEventisUser: true,
            isGroup: true,
            memberCount: conversation.memberCount ?? memberContactIds.length + 1,
          },
        ]);
      }
      // The mutation response already is the authoritative new conversation;
      // upsert it locally (like startConversation) instead of blocking on a
      // full-list refetch.
      setConversations((current) =>
        current.some((item) => item.id === conversation.id)
          ? sortConversations(current.map((item) => (item.id === conversation.id ? conversation : item)))
          : sortConversations([conversation, ...current]),
      );
      return conversation;
    },
    [upsertContacts],
  );

  const myActorName = useCallback(() => {
    const raw = user?.username?.trim();
    if (raw) return raw;
    return "Someone";
  }, [user?.username]);

  const isPlaceholderMemberName = (value?: string | null) => {
    const clean = value?.trim().toLowerCase() ?? "";
    return !clean || clean === "a member" || clean === "member" || clean === "someone" || clean === "eventis user";
  };

  const resolveMemberLabel = useCallback((userId: string, explicit?: string) => {
    if (explicit?.trim() && !isPlaceholderMemberName(explicit)) {
      return explicit.trim();
    }
    const fromService = serviceRef.current.getCachedContact?.(userId)?.name?.trim();
    if (fromService && !isPlaceholderMemberName(fromService)) return fromService;
    const fromContact = contactsRef.current.find((c) => c.id === userId)?.name?.trim();
    if (fromContact && !isPlaceholderMemberName(fromContact)) return fromContact;
    const fromCache = memberNamesRef.current.get(userId)?.trim();
    if (fromCache && !isPlaceholderMemberName(fromCache)) return fromCache;
    return explicit?.trim() || fromService || fromContact || fromCache || "a member";
  }, []);

  const postGroupEvent = useCallback(
    async (conversationId: string, event: RichGroupEvent) => {
      try {
        const message = await serviceRef.current.sendMessage(
          conversationId,
          formatGroupEventText(event),
          { groupEvent: event },
        );
        setAllMessages((current) =>
          current.some((item) => item.id === message.id) ? current : [...current, message],
        );
        setMessagesByConversation((current) => {
          const list = current[conversationId];
          if (!list) return current;
          if (list.some((item) => item.id === message.id)) return current;
          return { ...current, [conversationId]: [...list, message] };
        });
      } catch {
        // Best-effort system announcement; never break the primary group action.
      }
    },
    [],
  );

  const addMembersToGroup = useCallback(
    async (conversationId: string, contactIds: string[], targetNames?: string[]) => {
      const previous = conversationsRef.current.find((item) => item.id === conversationId);
      if (previous) {
        const mergedIds = Array.from(new Set([...(previous.memberIds ?? []), ...contactIds]));
        const addedCount = mergedIds.length - (previous.memberIds?.length ?? 0);
        const optimistic: ChatConversation = {
          ...previous,
          memberIds: mergedIds,
          memberCount: (previous.memberCount ?? mergedIds.length) + Math.max(0, addedCount),
        };
        setConversations((current) =>
          current.map((item) => (item.id === conversationId ? optimistic : item)),
        );
      }
      try {
        const conversation = await serviceRef.current.addMembersToGroup(conversationId, contactIds);
        const freshContacts = contactIds
          .map((cid) => serviceRef.current.getCachedContact?.(cid))
          .filter((c): c is ChatContact => Boolean(c));
        if (freshContacts.length > 0) upsertContacts(freshContacts);
        setConversations((current) =>
          current.some((item) => item.id === conversation.id)
            ? current.map((item) => (item.id === conversation.id ? conversation : item))
            : sortConversations([conversation, ...current]),
        );
        const resolvedTargets = contactIds.map((cid, idx) =>
          resolveMemberLabel(cid, targetNames?.[idx]),
        );
        await postGroupEvent(conversationId, {
          action: "member_added",
          actorId: user?.id,
          actorName: myActorName(),
          targetNames: resolvedTargets,
          targetIds: contactIds,
        });
        return conversation;
      } catch (err) {
        if (previous) {
          setConversations((current) =>
            current.map((item) => (item.id === conversationId ? previous : item)),
          );
        }
        throw err;
      }
    },
    [myActorName, postGroupEvent, resolveMemberLabel, upsertContacts, user?.id],
  );

  const searchGroups = useCallback(
    (input: GroupSearchInput) => serviceRef.current.searchGroups(input),
    [],
  );

  const joinGroupById = useCallback(
    async (groupId: string) => {
      const conversation = await serviceRef.current.joinGroupById(groupId);
      if (conversation.myStatus !== "PENDING_APPROVAL") {
        await postGroupEvent(conversation.id, {
          action: "joined_group",
          actorId: user?.id,
          actorName: myActorName(),
        });
      }
      await refresh(true);
      return conversation;
    },
    [myActorName, postGroupEvent, refresh, user?.id],
  );

  const joinGroupByInviteCode = useCallback(
    async (inviteCode: string) => {
      const conversation = await serviceRef.current.joinGroupByInviteCode(inviteCode);
      if (conversation.myStatus !== "PENDING_APPROVAL") {
        await postGroupEvent(conversation.id, {
          action: "joined_by_code",
          actorId: user?.id,
          actorName: myActorName(),
        });
      }
      await refresh(true);
      return conversation;
    },
    [myActorName, postGroupEvent, refresh, user?.id],
  );

  const leaveGroup = useCallback(
    async (conversationId: string) => {
      await postGroupEvent(conversationId, {
        action: "member_left",
        actorId: user?.id,
        actorName: myActorName(),
      });
      await serviceRef.current.leaveGroup(conversationId);
      await refresh(true);
    },
    [myActorName, postGroupEvent, refresh, user?.id],
  );

  const listJoinRequests = useCallback(
    (conversationId: string) => serviceRef.current.listJoinRequests(conversationId),
    [],
  );

  const approveJoinRequest = useCallback(
    async (conversationId: string, userId: string, targetName?: string) => {
      await serviceRef.current.approveJoinRequest(conversationId, userId);
      await postGroupEvent(conversationId, {
        action: "member_added",
        actorId: user?.id,
        actorName: myActorName(),
        targetNames: [resolveMemberLabel(userId, targetName)],
        targetIds: [userId],
      });
      await refresh(true);
    },
    [myActorName, postGroupEvent, refresh, resolveMemberLabel, user?.id],
  );

  const rejectJoinRequest = useCallback(
    async (conversationId: string, userId: string) => {
      await serviceRef.current.rejectJoinRequest(conversationId, userId);
      await refresh(true);
    },
    [refresh],
  );

  const removeGroupMember = useCallback(
    async (conversationId: string, userId: string, targetName?: string) => {
      const label = resolveMemberLabel(userId, targetName);
      await serviceRef.current.removeGroupMember(conversationId, userId);
      await postGroupEvent(conversationId, {
        action: "member_removed",
        actorId: user?.id,
        actorName: myActorName(),
        targetNames: [label],
        targetIds: [userId],
      });
      await refresh(true);
    },
    [myActorName, postGroupEvent, refresh, resolveMemberLabel, user?.id],
  );

  const setGroupMemberBan = useCallback(
    async (conversationId: string, userId: string, banned: boolean, targetName?: string) => {
      const label = resolveMemberLabel(userId, targetName);
      await serviceRef.current.setGroupMemberBan(conversationId, userId, banned);
      if (banned) {
        await postGroupEvent(conversationId, {
          action: "member_banned",
          actorId: user?.id,
          actorName: myActorName(),
          targetNames: [label],
          targetIds: [userId],
        });
      }
      await refresh(true);
    },
    [myActorName, postGroupEvent, refresh, resolveMemberLabel, user?.id],
  );

  const setGroupMemberRole = useCallback(
    async (
      conversationId: string,
      userId: string,
      role: Extract<GroupMemberRole, "ADMIN" | "MEMBER">,
      targetName?: string,
    ) => {
      const label = resolveMemberLabel(userId, targetName);
      await serviceRef.current.setGroupMemberRole(conversationId, userId, role);
      await postGroupEvent(conversationId, {
        action: role === "ADMIN" ? "role_promoted" : "role_demoted",
        actorId: user?.id,
        actorName: myActorName(),
        targetNames: [label],
        targetIds: [userId],
      });
      await refresh(true);
    },
    [myActorName, postGroupEvent, refresh, resolveMemberLabel, user?.id],
  );

  const transferGroupOwnership = useCallback(
    async (conversationId: string, userId: string, targetName?: string) => {
      const label = resolveMemberLabel(userId, targetName);
      await serviceRef.current.transferGroupOwnership(conversationId, userId);
      await postGroupEvent(conversationId, {
        action: "ownership_transferred",
        actorId: user?.id,
        actorName: myActorName(),
        targetNames: [label],
        targetIds: [userId],
      });
      await refresh(true);
    },
    [myActorName, postGroupEvent, refresh, resolveMemberLabel, user?.id],
  );

  const updateGroupSettings = useCallback(
    async (conversationId: string, input: GroupSettingsInput) => {
      const conversation = await serviceRef.current.updateGroupSettings(conversationId, input);
      await refresh(true);
      return conversation;
    },
    [refresh],
  );

  const updateGroupAvatar = useCallback(
    async (conversationId: string, imageUri: string) => {
      const conversation = await serviceRef.current.updateGroupAvatar(conversationId, imageUri);
      await refresh(true);
      return conversation;
    },
    [refresh],
  );

  const refreshGroup = useCallback(async (conversationId: string) => {
    const result = await serviceRef.current.refreshGroup(conversationId);
    setPresenceByUserId((current) => {
      let changed = false;
      const next = { ...current };
      for (const m of result.members) {
        if (m.name && m.name !== "You") memberNamesRef.current.set(m.userId, m.name);
        if (typeof m.isOnline === "boolean" || m.lastSeenAt) {
          const prev = next[m.userId];
          const isOnline = typeof m.isOnline === "boolean" ? m.isOnline : Boolean(prev?.isOnline);
          const lastSeenAt = m.lastSeenAt ?? prev?.lastSeenAt ?? null;
          if (!prev || prev.isOnline !== isOnline || prev.lastSeenAt !== lastSeenAt) {
            next[m.userId] = { isOnline, lastSeenAt };
            changed = true;
          }
        }
      }
      return changed ? next : current;
    });
    return result;
  }, []);

  const logCall = useCallback(
    async (
      conversationId: string,
      type: "VOICE" | "VIDEO",
      status: "MISSED" | "ENDED" | "REJECTED" | "CANCELLED",
      durationSec?: number,
    ) => {
      const message = await serviceRef.current.logCall(
        conversationId,
        type,
        status,
        durationSec,
      );
      setAllMessages((curr) => [...curr, message]);
      setMessagesByConversation((curr) => ({
        ...curr,
        [conversationId]: [...(curr[conversationId] ?? []), message],
      }));
      setConversations((curr) =>
        sortConversations(
          curr.map((c) =>
            c.id === conversationId
              ? {
                  ...c,
                  lastMessage: chatMessagePreview(message),
                  lastMessageAt: message.sentAt,
                }
              : c,
          ),
        ),
      );
      return message;
    },
    [],
  );

  const pendingId = useRef(0);
  const sendMessage = useCallback(
    async (
      conversationId: string,
      text: string,
      options?: SendMessageOptions,
    ) => {
      const source = serviceRef.current;
      const pendingMessage: ChatMessage = {
        id: `pending-${Date.now()}-${++pendingId.current}`,
        conversationId,
        text: text.trim(),
        sentAt: new Date().toISOString(),
        direction: "outgoing",
        status: "pending",
        ...options,
      };
      setMessagesByConversation((current) => ({
        ...current,
        [conversationId]: [...(current[conversationId] ?? []), pendingMessage],
      }));
      setConversations((current) =>
        sortConversations(
          current.map((conversation) =>
            conversation.id === conversationId
              ? {
                  ...conversation,
                  lastMessage: chatMessagePreview(pendingMessage),
                  lastMessageAt: pendingMessage.sentAt,
                  lastMessageStatus: "pending",
                }
              : conversation,
          ),
        ),
      );
      try {
        const message = await source.sendMessage(
          conversationId,
          text,
          options,
        );
        if (source !== serviceRef.current) return;
        historyRequests.current.get(conversationId)?.add(message.id);
        setConversations(current => current.map(item =>
          item.id === conversationId && item.lastMessageAt === pendingMessage.sentAt && item.lastMessageStatus === "pending"
            ? { ...item, lastMessageAt: message.sentAt, lastMessageStatus: message.status }
            : item));
        setAllMessages((current) => [...current, message]);
        setMessagesByConversation((current) => ({
          ...current,
          [conversationId]: [...(current[conversationId] ?? []).filter(item => item.id !== pendingMessage.id && item.id !== message.id), message]
            .sort((a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt)),
        }));
      } catch (error) {
        if (source !== serviceRef.current) throw error;
        setMessagesByConversation((current) => ({
          ...current,
          [conversationId]: (current[conversationId] ?? []).filter(
            (item) => item.id !== pendingMessage.id,
          ),
        }));
        setConversations(current => current.map(item =>
          item.id === conversationId && item.lastMessageAt === pendingMessage.sentAt
            ? { ...item, lastMessageStatus: undefined } : item));
        await refresh();
        throw error;
      }
    },
    [refresh],
  );

  const reactToMessage = useCallback(async (conversationId: string, messageId: string, emoji: string | null) => {
    const source = serviceRef.current;
    const reactions: MessageReaction[] = await source.reactToMessage(conversationId, messageId, emoji);
    if (source !== serviceRef.current) return;
    const apply = (items: ChatMessage[]) => items.map(item => item.id === messageId ? { ...item, reactions } : item);
    setMessagesByConversation(current => ({ ...current, [conversationId]: apply(current[conversationId] ?? []) }));
    setAllMessages(apply);
  }, []);

  const editMessage = useCallback(
    async (conversationId: string, messageId: string, text: string) => {
      const existing = (messagesByConversation[conversationId] ?? []).find(
        (m) => m.id === messageId,
      );
      if (existing && !canEditMessage(existing.sentAt)) {
        throw new Error("Messages can only be edited within 15 minutes of sending.");
      }
      await serviceRef.current.editMessage(conversationId, messageId, text);
      await Promise.all([loadMessages(conversationId), refresh()]);
    },
    [loadMessages, messagesByConversation, refresh],
  );
  const deleteMessage = useCallback(
    async (conversationId: string, messageId: string) => {
      await serviceRef.current.deleteMessage(conversationId, messageId);
      const markDeleted = (items: ChatMessage[]) =>
        items.map((m) =>
          m.id === messageId
            ? {
                ...m,
                deleted: true,
                text: "",
                editedAt: undefined,
                forwarded: undefined,
                reactions: [],
                replyTo: undefined,
                storyReply: undefined,
                callInfo: undefined,
                poll: undefined,
                list: undefined,
                imageUri: undefined,
                videoUri: undefined,
                audioUri: undefined,
                fileUri: undefined,
                attachmentName: undefined,
                attachmentMimeType: undefined,
                attachmentDeferred: undefined,
                attachmentError: undefined,
              }
            : m,
        );
      setAllMessages(markDeleted);
      setMessagesByConversation((current) => ({
        ...current,
        [conversationId]: markDeleted(current[conversationId] ?? []),
      }));
      await Promise.all([loadMessages(conversationId), refresh()]).catch(() => undefined);
    },
    [loadMessages, refresh],
  );
  const deleteMessageForMe = useCallback(
    async (conversationId: string, messageId: string) => {
      hiddenMessageIdsRef.current = await hideMessageForMe("eventis", user?.id, messageId);
      setAllMessages((current) => current.filter((m) => m.id !== messageId));
      setMessagesByConversation((current) => ({
        ...current,
        [conversationId]: (current[conversationId] ?? []).filter((m) => m.id !== messageId),
      }));
    },
    [user?.id],
  );
  const createPoll = useCallback(
    async (conversationId: string, question: string, options: string[]) => {
      await serviceRef.current.createPoll(conversationId, question, options);
      await Promise.all([loadMessages(conversationId), refresh()]);
    },
    [loadMessages, refresh],
  );
  const votePoll = useCallback(
    async (conversationId: string, messageId: string, pollOptionId: string) => {
      const updated = await serviceRef.current.votePoll(messageId, pollOptionId);
      if (updated) {
        const apply = (items: ChatMessage[]) =>
          items.map((item) => (item.id === messageId ? { ...item, poll: updated.poll } : item));
        setMessagesByConversation((current) => ({
          ...current,
          [conversationId]: apply(current[conversationId] ?? []),
        }));
        setAllMessages(apply);
      } else {
        await loadMessages(conversationId);
      }
    },
    [loadMessages],
  );
  const retractPollVote = useCallback(
    async (conversationId: string, messageId: string) => {
      const updated = await serviceRef.current.retractPollVote(messageId);
      if (updated) {
        const apply = (items: ChatMessage[]) =>
          items.map((item) => (item.id === messageId ? { ...item, poll: updated.poll } : item));
        setMessagesByConversation((current) => ({
          ...current,
          [conversationId]: apply(current[conversationId] ?? []),
        }));
        setAllMessages(apply);
      } else {
        await loadMessages(conversationId);
      }
    },
    [loadMessages],
  );

  const applyUpdatedListMessage = useCallback(
    async (conversationId: string, updated: ChatMessage | undefined) => {
      if (updated?.list) {
        const apply = (items: ChatMessage[]) =>
          items.map((item) =>
            item.id === updated.id ? { ...item, list: updated.list } : item,
          );
        setMessagesByConversation((current) => ({
          ...current,
          [conversationId]: apply(current[conversationId] ?? []),
        }));
        setAllMessages(apply);
        return;
      }
      await Promise.all([loadMessages(conversationId), refresh()]);
    },
    [loadMessages, refresh],
  );

  const createList = useCallback(
    async (conversationId: string, input: CreateChatListInput) => {
      await serviceRef.current.createList(conversationId, input);
      await Promise.all([loadMessages(conversationId), refresh()]);
    },
    [loadMessages, refresh],
  );

  const upsertMyListEntry = useCallback(
    async (
      conversationId: string,
      list: ResolvedChatList,
      input: UpsertChatListEntryInput,
    ) => {
      const updated = await serviceRef.current.upsertMyListEntry(
        conversationId,
        list,
        input,
      );
      await applyUpdatedListMessage(conversationId, updated);
    },
    [applyUpdatedListMessage],
  );

  const updateListEntry = useCallback(
    async (
      conversationId: string,
      list: ResolvedChatList,
      entry: ChatListEntry,
      patch: UpdateChatListEntryInput,
    ) => {
      const updated = await serviceRef.current.updateListEntry(
        conversationId,
        list,
        entry,
        patch,
      );
      await applyUpdatedListMessage(conversationId, updated);
    },
    [applyUpdatedListMessage],
  );

  const removeListEntry = useCallback(
    async (
      conversationId: string,
      list: ResolvedChatList,
      entry: ChatListEntry,
    ) => {
      const updated = await serviceRef.current.removeListEntry(
        conversationId,
        list,
        entry,
      );
      await applyUpdatedListMessage(conversationId, updated);
    },
    [applyUpdatedListMessage],
  );
  const updateListSettings = useCallback(
    async (
      conversationId: string,
      list: ResolvedChatList,
      patch: UpdateChatListSettingsInput,
    ) => {
      const updated = await serviceRef.current.updateListSettings(
        conversationId,
        list,
        patch,
      );
      await applyUpdatedListMessage(conversationId, updated);
    },
    [applyUpdatedListMessage],
  );
  const submitIkibinaPayment = useCallback(
    async (
      conversationId: string,
      list: ResolvedChatList,
      input: SubmitIkibinaPaymentInput,
    ) => {
      const updated = await serviceRef.current.submitIkibinaPayment(
        conversationId,
        list,
        input,
      );
      await applyUpdatedListMessage(conversationId, updated);
    },
    [applyUpdatedListMessage],
  );
  const reviewIkibinaPayment = useCallback(
    async (
      conversationId: string,
      list: ResolvedChatList,
      input: ReviewIkibinaPaymentInput,
    ) => {
      const updated = await serviceRef.current.reviewIkibinaPayment(
        conversationId,
        list,
        input,
      );
      await applyUpdatedListMessage(conversationId, updated);
    },
    [applyUpdatedListMessage],
  );
  const openNextIkibinaPeriod = useCallback(
    async (
      conversationId: string,
      list: ResolvedChatList,
      actorName?: string,
    ) => {
      const updated = await serviceRef.current.openNextIkibinaPeriod(
        conversationId,
        list,
        actorName,
      );
      await applyUpdatedListMessage(conversationId, updated);
    },
    [applyUpdatedListMessage],
  );
  const setListTreasurer = useCallback(
    async (
      conversationId: string,
      list: ResolvedChatList,
      userId: string,
      isTreasurer: boolean,
      actorName?: string,
    ) => {
      const updated = await serviceRef.current.setListTreasurer(
        conversationId,
        list,
        userId,
        isTreasurer,
        actorName,
      );
      await applyUpdatedListMessage(conversationId, updated);
    },
    [applyUpdatedListMessage],
  );
  const clearConversation = useCallback(
    async (conversationId: string, remove = false) => {
      await serviceRef.current.clearConversation(conversationId, remove);
      setMessagesByConversation((current) => ({
        ...current,
        [conversationId]: [],
      }));
      await refresh();
    },
    [refresh],
  );
  const setMuted = useCallback(
    async (conversationId: string, muted: boolean) => {
      setConversations((current) =>
        current.map((c) => (c.id === conversationId ? { ...c, muted } : c)),
      );
      try {
        await serviceRef.current.setMuted(conversationId, muted);
        await refresh();
      } catch (err) {
        setConversations((current) =>
          current.map((c) =>
            c.id === conversationId ? { ...c, muted: !muted } : c,
          ),
        );
        throw err;
      }
    },
    [refresh],
  );
  const setBlocked = useCallback(
    async (contactId: string, blocked: boolean) => {
      await serviceRef.current.setBlocked(contactId, blocked);
      await refresh();
    },
    [refresh],
  );
  const reportContact = useCallback(
    async (contactId: string, reason: string, messageId?: string) => {
      await serviceRef.current.reportContact(contactId, reason, messageId);
    },
    [],
  );
  const simulateIncoming = useCallback(
    async (conversationId: string) => {
      setTypingConversationId(conversationId);
      try {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        const message = await serviceRef.current.simulateIncoming(conversationId);
        const snapshot = await serviceRef.current.load();
        if (activeConversation.current === conversationId) {
          await serviceRef.current.markConversationRead(conversationId);
        } else if (
          !snapshot.conversations.find((item) => item.id === conversationId)
            ?.muted
        ) {
          setNotification({ conversationId, text: message.text });
        }
        await Promise.all([loadMessages(conversationId), refresh()]);
      } finally {
        setTypingConversationId(null);
      }
    },
    [loadMessages, refresh],
  );

  const inviteContact = useCallback(
    async (contactId: string, channel: "share" | "whatsapp" | "sms" = "share") => {
      const contact = await serviceRef.current.inviteContact(contactId);
      setContacts((current) =>
        current.map((item) => (item.id === contactId ? contact : item)),
      );
      const link = contact.inviteUrl || "https://eventis.app";
      const message = `Join me on Eventis so we can discover events and chat: ${link}`;
      const digits = contact.phone.replace(/\D/g, "");
      const encoded = encodeURIComponent(message);

      if (channel === "whatsapp") {
        const waAppUrl = digits
          ? `whatsapp://send?phone=${digits}&text=${encoded}`
          : `whatsapp://send?text=${encoded}`;
        const waWebUrl = digits
          ? `https://wa.me/${digits}?text=${encoded}`
          : `https://wa.me/?text=${encoded}`;
        try {
          const canOpenApp = Platform.OS !== "web" && (await Linking.canOpenURL(waAppUrl).catch(() => false));
          if (canOpenApp) {
            await Linking.openURL(waAppUrl);
            return;
          }
          const canOpenWeb = await Linking.canOpenURL(waWebUrl).catch(() => false);
          if (canOpenWeb) {
            await Linking.openURL(waWebUrl);
            return;
          }
        } catch {
          // Fall through to native share sheet below.
        }
        await Share.share({ title: "Invite to Eventis", message, url: link }).catch(() => undefined);
        return;
      }

      if (channel === "sms" && contact.phone) {
        const separator = Platform.OS === "ios" ? "&" : "?";
        const smsUrl = `sms:${contact.phone.replace(/[^+\d]/g, "")}${separator}body=${encoded}`;
        const opened = await Linking.openURL(smsUrl).then(() => true).catch(() => false);
        if (opened) return;
      }

      await Share.share({
        title: "Invite to Eventis",
        message,
        url: link,
      }).catch(() => undefined);
    },
    [],
  );

  const updateContactName = useCallback(
    async (contactId: string, name: string) => {
      const contact = await serviceRef.current.updateContactName(contactId, name);
      setContacts((current) =>
        current.map((item) => (item.id === contactId ? contact : item)),
      );
    },
    [],
  );

  const updateContact = useCallback(
    async (contactId: string, update: ChatContactUpdate) => {
      const contact = await serviceRef.current.updateContact(contactId, update);
      setContacts((current) =>
        current.map((item) => (item.id === contactId ? contact : item)),
      );
      return contact;
    },
    [],
  );

  const lookupPhone = useCallback(async (phone: string) => {
    const result = await serviceRef.current.lookupPhone(phone);
    if (result.kind !== "not_found") {
      const found = result.contact;
      setContacts((current) =>
        current.some((contact) => contact.id === found.id)
          ? current.map((contact) =>
              contact.id === found.id ? { ...contact, ...found } : contact,
            )
          : [found, ...current],
      );
    }
    return result;
  }, []);

  const searchUsers = useCallback(
    async (query: string, page = 1) => {
      const result = await serviceRef.current.searchUsers(query, page);
      if (result.items.length > 0) {
        upsertContacts(result.items);
      }
      return result;
    },
    [upsertContacts],
  );

  const markConversationRead = useCallback(async (conversationId: string) => {
    await serviceRef.current.markConversationRead(conversationId);
    setConversations((current) =>
      current.map((conversation) =>
        conversation.id === conversationId
          ? { ...conversation, unreadCount: 0 }
          : conversation,
      ),
    );
  }, []);

  const syncDeviceContacts = useCallback(async () => {
    if (Platform.OS === "web") {
      throw new Error(
        "Contact sync is available in the installed Android and iOS app.",
      );
    }
    const permission = await Contacts.requestPermissionsAsync();
    if (!permission.granted) {
      throw new Error(
        "Allow Contacts access in your phone settings to find your friends.",
      );
    }
    const DEVICE_CONTACT_PAGE_SIZE = 500;
    const MAX_CONTACT_SYNC = 5000;
    const fields = [
      Contacts.ContactField.FULL_NAME,
      Contacts.ContactField.GIVEN_NAME,
      Contacts.ContactField.FAMILY_NAME,
      Contacts.ContactField.PHONES,
    ] as const;
    const seen = new Set<string>();
    const payload: Array<{ name?: string; phoneNumber: string }> = [];
    for (
      let offset = 0;
      offset < MAX_CONTACT_SYNC && payload.length < MAX_CONTACT_SYNC;
      offset += DEVICE_CONTACT_PAGE_SIZE
    ) {
      const records = await Contacts.Contact.getAllDetails(fields, {
        limit: DEVICE_CONTACT_PAGE_SIZE,
        offset,
      });
      for (const record of records) {
        const name =
          record.fullName?.trim() ||
          [record.givenName, record.familyName]
            .filter((part): part is string => Boolean(part?.trim()))
            .join(" ");
        for (const phone of record.phones ?? []) {
          const number = phone.number?.trim();
          if (!number) continue;
          const normalized = number.replace(/\D/g, "");
          if (normalized.length < 7 || seen.has(normalized)) continue;
          seen.add(normalized);
          payload.push({
            ...(name ? { name } : {}),
            phoneNumber: number,
          });
          if (payload.length >= MAX_CONTACT_SYNC) break;
        }
        if (payload.length >= MAX_CONTACT_SYNC) break;
      }
      if (records.length < DEVICE_CONTACT_PAGE_SIZE) break;
    }
    if (!payload.length) return 0;
    await serviceRef.current.syncContacts(payload);
    await refresh();
    return payload.length;
  }, [refresh]);

  const acceptInvitation = useCallback(
    async (token: string) => {
      const conversation = await serviceRef.current.acceptInvitation(token);
      await refresh();
      return conversation;
    },
    [refresh],
  );

  const setChatActivity = useCallback(
    (conversationId: string, kind: ChatActivityKind | null) => {
      if (!conversationId || isDemoMode) return;
      const socket = socketRef.current;
      if (!socket?.connected) return;
      const now = Date.now();
      const prev = lastActivityEmitRef.current;
      // Throttle identical active heartbeats to once every 2.0s; state changes and stop events always send immediately.
      if (
        kind !== null &&
        prev &&
        prev.conversationId === conversationId &&
        prev.kind === kind &&
        now - prev.at < 2000
      ) {
        return;
      }
      // Skip redundant stop events when already stopped for this conversation.
      if (
        kind === null &&
        (!prev || (prev.conversationId === conversationId && prev.kind === null))
      ) {
        return;
      }
      const previousKind = prev?.conversationId === conversationId ? prev.kind : null;
      lastActivityEmitRef.current = { conversationId, kind, at: now };
      const actorMeta = {
        conversationId,
        ...(user?.id ? { userId: user.id, senderId: user.id } : {}),
        ...(user?.username ? { userName: user.username, displayName: user.username, name: user.username } : {}),
      };
      const payload = {
        ...actorMeta,
        activity: kind,
        type: kind,
        isTyping: kind === "typing",
        isRecording: kind === "recording" || kind === "recording_video",
        isRecordingVideo: kind === "recording_video",
        mediaType:
          kind === "recording_video"
            ? "video"
            : kind === "recording"
              ? "audio"
              : null,
        active: kind !== null,
      };
      socket.emit("chat:activity", payload);
      if (kind === "recording_video") {
        if (previousKind === "typing") {
          socket.emit("chat:typing:stop", { ...actorMeta, isTyping: false, activity: null });
        }
        if (previousKind === "recording") {
          socket.emit("chat:recording:stop", { ...actorMeta, isRecording: false, activity: null });
        }
        const videoPayload = {
          ...actorMeta,
          activity: "recording_video",
          isRecording: true,
          isRecordingVideo: true,
          mediaType: "video",
          active: true,
        };
        socket.emit("chat:recording_video", videoPayload);
        socket.emit("chat:recording:start", videoPayload);
      } else if (kind === "recording") {
        if (previousKind === "typing") {
          socket.emit("chat:typing:stop", { ...actorMeta, isTyping: false, activity: null });
        }
        socket.emit("chat:recording", {
          ...actorMeta,
          isRecording: true,
          isRecordingVideo: false,
          mediaType: "audio",
          active: true,
          activity: "recording",
        });
        socket.emit("chat:recording:start", {
          ...actorMeta,
          isRecording: true,
          isRecordingVideo: false,
          mediaType: "audio",
          active: true,
          activity: "recording",
        });
      } else if (kind === "typing") {
        if (previousKind === "recording" || previousKind === "recording_video") {
          socket.emit("chat:recording:stop", {
            ...actorMeta,
            isRecording: false,
            isRecordingVideo: false,
            activity: null,
          });
        }
        socket.emit("chat:typing", {
          ...actorMeta,
          isTyping: true,
          isRecording: false,
          isRecordingVideo: false,
          active: true,
          activity: "typing",
        });
        socket.emit("chat:typing:start", {
          ...actorMeta,
          isTyping: true,
          isRecording: false,
          isRecordingVideo: false,
          active: true,
          activity: "typing",
        });
      } else {
        socket.emit("chat:typing", { ...actorMeta, isTyping: false, isRecording: false, isRecordingVideo: false, active: false, activity: null });
        socket.emit("chat:typing:stop", { ...actorMeta, isTyping: false, active: false, activity: null });
        socket.emit("chat:recording", { ...actorMeta, isRecording: false, isRecordingVideo: false, active: false, activity: null });
        socket.emit("chat:recording_video", { ...actorMeta, isRecording: false, isRecordingVideo: false, active: false, activity: null });
        socket.emit("chat:recording:stop", { ...actorMeta, isRecording: false, isRecordingVideo: false, active: false, activity: null });
      }
    },
    [isDemoMode, user?.id, user?.username],
  );

  // Automatically clear stale typing/recording hints if a peer disconnects mid-activity.
  useEffect(() => {
    if (Object.keys(activityByConversation).length === 0) return;
    const timer = setInterval(() => {
      setActivityByConversation((current) => pruneExpiredActivities(current));
    }, 1500);
    return () => clearInterval(timer);
  }, [activityByConversation]);

  const realtimeActive = Boolean(user && !user.isDemo);
  useEffect(() => {
    if (!realtimeActive || !user) return;
    let cancelled = false;
    let socket: Socket | null = null;
    // A burst of messages and receipts needs one catch-up after the current fetch.
    let syncing = false;
    let dirty = false;
    const sync = async () => {
      dirty = true;
      if (syncing) return;
      syncing = true;
      try {
        while (dirty && !cancelled) {
          dirty = false;
          const active = activeConversation.current;
          await Promise.all([
            active ? loadMessages(active).catch(() => undefined) : undefined,
            refresh(true),
          ]);
        }
      } finally {
        syncing = false;
      }
    };
    const onNewMessage = (payload: IncomingRealtimeMessage) => {
      if (payload.service && payload.service !== "EVENTIS") return;
      const conversationId = payload.conversationId;
      const fromSelf = payload.senderId === user.id;
      const active = activeConversation.current;
      const muted = conversationId
        ? conversationsRef.current.find(
            (conversation) => conversation.id === conversationId,
          )?.muted
        : undefined;
      if (!conversationId) return;
      // Clear any typing/recording hint for the sender immediately when their message lands.
      if (payload.senderId) {
        const senderId = payload.senderId;
        if (!fromSelf) {
          const seenAt = rememberLastSeen(senderId, new Date().toISOString()) ?? new Date().toISOString();
          setPresenceByUserId((current) => ({
            ...current,
            [senderId]: { isOnline: true, lastSeenAt: seenAt },
          }));
          setContacts((current) =>
            current.map((c) =>
              c.id === senderId ? { ...c, isOnline: true, lastSeenAt: seenAt } : c,
            ),
          );
        }
        setActivityByConversation((current) => {
          const existing = current[conversationId];
          if (!existing?.some((item) => item.userId === senderId)) return current;
          const remaining = existing.filter((item) => item.userId !== senderId);
          if (remaining.length === 0) {
            const copy = { ...current };
            delete copy[conversationId];
            return copy;
          }
          return { ...current, [conversationId]: remaining };
        });
      }
      void sync();
      if (!fromSelf) {
        if (active === conversationId && AppState.currentState === "active") {
          void markConversationRead(conversationId).catch(() => undefined);
        } else {
          if (payload.id) socket?.emit("chat:receipt:delivered", { conversationId, messageId: payload.id });
          // Group call invites are handled directly by CallContext (ringtone + MAX-priority incoming call alert);
          // skip firing a duplicate chat message notification on top of the incoming call.
          if (!muted && !parseGroupCallInvite(payload.content) && !parseGroupCallEnded(payload.content)) {
            const text = realtimePreview(payload);
            const convo = conversationsRef.current.find(
              (c) => c.id === conversationId,
            );
            const isGroup = convo?.isGroup === true;
            const senderContact = payload.senderId
              ? contactsRef.current.find((c) => c.id === payload.senderId)
              : undefined;
            const convoContact = convo
              ? contactsRef.current.find((c) => c.id === convo.contactId)
              : undefined;
            const senderName = senderContact?.name || convoContact?.name;
            const title = isGroup
              ? convo?.title || convoContact?.name || "Group chat"
              : senderName || "New message";

            if (AppState.currentState !== "active") {
              // Phone is locked or app is backgrounded -> deliver native lock-screen alert
              void presentBackgroundChatNotification({
                messageId: payload.id,
                conversationId,
                title,
                body: payload.content || text,
                senderName,
                isGroup,
                userId: user.id,
              });
            } else if (getCachedDeviceNotificationPrefs().inAppBanners) {
              setNotification((previous) => ({
                conversationId,
                senderId: payload.senderId,
                text,
                previews:
                  previous?.conversationId === conversationId
                    ? [...(previous.previews ?? [previous.text]), text].slice(-3)
                    : [text],
              }));
            }
          }

          // Away quick-reply auto-responder (runs when Away mode is enabled in Chat Settings)
          if (!parseGroupCallInvite(payload.content) && !parseGroupCallEnded(payload.content)) {
            const away = getCachedAwayReplySettings();
            const awayText = composeAwayReplyText(away);
            if (away.enabled && awayText) {
              const convo = conversationsRef.current.find(
                (c) => c.id === conversationId,
              );
              const isGroup = convo?.isGroup === true;
              const senderContact = payload.senderId
                ? contactsRef.current.find((c) => c.id === payload.senderId)
                : undefined;
              const isBlocked = Boolean(senderContact?.blocked);
              if (!isBlocked && !isGroup) {
                if (!hasAwayRepliedInSession(conversationId, away.sessionId)) {
                  markAwayRepliedInSession(conversationId, away.sessionId);
                  void serviceRef.current
                    .sendMessage(conversationId, awayText)
                    .then(() => sync())
                    .catch(() => {
                      unmarkAwayRepliedInSession(conversationId);
                    });
                }
              }
            }
          }
        }
      }

    };
    void getToken().then((token) => {
      if (cancelled || !token) return;
      const client = io(API_BASE, {
        path: "/socket.io",
        transports: ["websocket"],
        auth: { token },
      });
      socket = client;
      socketRef.current = client;
      const applyActivityEvent = (
        raw: IncomingRealtimeActivity,
        forcedKind?: ChatActivityKind | null,
      ) => {
        if (cancelled) return;
        const conversationId = raw?.conversationId ?? raw?.chatId ?? raw?.roomId;
        const actorId = raw?.userId ?? raw?.senderId ?? raw?.actorId ?? raw?.user?.id;
        if (!conversationId || !actorId || actorId === user.id) return;
        const actorName =
          raw.userName?.trim() ||
          raw.senderName?.trim() ||
          raw.actorName?.trim() ||
          raw.displayName?.trim() ||
          raw.name?.trim() ||
          raw.user?.displayName?.trim() ||
          raw.user?.name?.trim() ||
          raw.user?.username?.trim() ||
          undefined;

        const normalizedToken = String(
          raw.activity ?? raw.type ?? raw.state ?? raw.status ?? "",
        )
          .trim()
          .toLowerCase();
        const normalizedMedia = String(raw.mediaType ?? "").trim().toLowerCase();
        const isVideoRecording =
          normalizedToken === "recording_video" ||
          normalizedToken === "recording-video" ||
          normalizedToken === "video" ||
          normalizedToken === "video_note" ||
          normalizedMedia === "video" ||
          raw.isRecordingVideo === true;

        let nextKind: ChatActivityKind | null = null;
        if (forcedKind !== undefined) {
          nextKind =
            forcedKind === "recording" && isVideoRecording
              ? "recording_video"
              : forcedKind;
        } else if (isVideoRecording) {
          nextKind = "recording_video";
        } else if (
          normalizedToken === "recording" ||
          normalizedToken === "recording_audio" ||
          normalizedToken === "voice" ||
          normalizedToken === "audio" ||
          raw.isRecording === true
        ) {
          nextKind = "recording";
        } else if (
          normalizedToken === "typing" ||
          raw.isTyping === true ||
          raw.active === true
        ) {
          nextKind = "typing";
        }

        if (nextKind && actorId) {
          const seenAt = rememberLastSeen(actorId, new Date().toISOString()) ?? new Date().toISOString();
          setPresenceByUserId((current) => ({
            ...current,
            [actorId]: { isOnline: true, lastSeenAt: seenAt },
          }));
          setContacts((current) =>
            current.map((c) =>
              c.id === actorId ? { ...c, isOnline: true, lastSeenAt: seenAt } : c,
            ),
          );
        }

        setActivityByConversation((current) => {
          const existing = current[conversationId] ?? [];
          const withoutActor = existing.filter((item) => item.userId !== actorId);
          if (!nextKind) {
            if (withoutActor.length === existing.length) return current;
            if (withoutActor.length === 0) {
              const copy = { ...current };
              delete copy[conversationId];
              return copy;
            }
            return { ...current, [conversationId]: withoutActor };
          }
          return {
            ...current,
            [conversationId]: [
              ...withoutActor,
              {
                conversationId,
                userId: actorId,
                userName: actorName,
                kind: nextKind,
                updatedAt: Date.now(),
              },
            ],
          };
        });
      };
      let authRetries = 0;
      client.on("connect", () => {
        authRetries = 0;
        void sync();
      });
      client.on("connect_error", () => {
        if (cancelled || authRetries >= 3) return;
        authRetries += 1;
        void refreshSession()
          .catch(() => getToken())
          .then((next) => {
            if (cancelled || !next) return;
            client.auth = { token: next };
            client.connect();
          });
      });
      client.on("chat:avatar:updated", () => {
        if (!cancelled) void refresh();
      });
      client.on(
        "chat:presence",
        (payload: { userId?: string; isOnline?: boolean; lastSeenAt?: string | null }) => {
          if (cancelled || !payload?.userId) return;
          const uid = payload.userId;
          const nowIso = new Date().toISOString();
          setPresenceByUserId((current) => {
            const prev = current[uid];
            const nextOnline =
              typeof payload.isOnline === "boolean" ? payload.isOnline : Boolean(prev?.isOnline);
            const wentOffline = Boolean(prev?.isOnline && nextOnline === false);
            const bestLastSeen = rememberLastSeen(
              uid,
              payload.lastSeenAt,
              prev?.lastSeenAt,
              nextOnline || wentOffline ? nowIso : null,
            );
            return {
              ...current,
              [uid]: { isOnline: nextOnline, lastSeenAt: bestLastSeen },
            };
          });
          setContacts((current) =>
            current.map((c) => {
              if (c.id !== uid) return c;
              const nextOnline =
                typeof payload.isOnline === "boolean" ? payload.isOnline : c.isOnline;
              const wentOffline = Boolean(c.isOnline && nextOnline === false);
              const bestLastSeen = rememberLastSeen(
                uid,
                payload.lastSeenAt,
                c.lastSeenAt,
                nextOnline || wentOffline ? nowIso : null,
              );
              return {
                ...c,
                isOnline: nextOnline,
                ...(bestLastSeen ? { lastSeenAt: bestLastSeen } : {}),
              };
            }),
          );
        },
      );
      client.on("chat:contact:joined", (payload: IncomingContactJoined) => {
        if (cancelled || !payload.userId) return;
        if (seenContactJoined.current.has(payload.userId)) return;
        seenContactJoined.current.add(payload.userId);
        const name =
          [payload.firstName, payload.lastName].filter(Boolean).join(" ").trim() ||
          payload.displayName ||
          "Someone";
        setJustJoinedContactIds((current) => {
          const next = new Set(current);
          next.add(payload.userId);
          return next;
        });
        setContactJoined({
          contactId: payload.userId,
          name,
          ...(payload.avatarUrl ? { avatarUrl: payload.avatarUrl } : {}),
        });
        // Picks up the now-matched ContactAlias (and the new user as a contact).
        void refresh();
      });
      client.on("chat:message:reactions", (update: MessageReactionUpdate & { conversationId: string }) => {
        if (cancelled || !Array.isArray(update.reactions)) return;
        const apply = (items: ChatMessage[]) => items.map(item => item.id === update.messageId && !item.deleted ? { ...item, reactions: update.reactions } : item);
        setAllMessages(apply);
        setMessagesByConversation(current => current[update.conversationId]
          ? { ...current, [update.conversationId]: apply(current[update.conversationId]) } : current);
        publishMessageReactionUpdate(update);
      });
      client.on(
        "chat:list:updated",
        (payload: {
          conversationId?: string;
          messageId?: string;
          list?: ApiChatListPayload;
        }) => {
          if (cancelled || !payload?.conversationId || !payload?.messageId || !payload?.list) {
            return;
          }
          const mapped = mapApiChatList(
            payload.list,
            payload.messageId,
            resolveAvatarUrl,
          );
          const apply = (items: ChatMessage[]) =>
            items.map((item) =>
              item.id === payload.messageId && !item.deleted
                ? { ...item, list: mapped }
                : item,
            );
          setAllMessages(apply);
          setMessagesByConversation((current) =>
            current[payload.conversationId!]
              ? {
                  ...current,
                  [payload.conversationId!]: apply(
                    current[payload.conversationId!],
                  ),
                }
              : current,
          );
        },
      );
      client.on("chat:activity", (raw: IncomingRealtimeActivity) => applyActivityEvent(raw));
      client.on("chat:typing", (raw: IncomingRealtimeActivity) => applyActivityEvent(raw));
      client.on("chat:user:typing", (raw: IncomingRealtimeActivity) => applyActivityEvent(raw));
      client.on("typing", (raw: IncomingRealtimeActivity) => applyActivityEvent(raw));
      client.on("chat:recording", (raw: IncomingRealtimeActivity) =>
        applyActivityEvent(raw, raw?.isRecording === false || raw?.active === false ? null : "recording"),
      );
      client.on("chat:user:recording", (raw: IncomingRealtimeActivity) =>
        applyActivityEvent(raw, raw?.isRecording === false || raw?.active === false ? null : "recording"),
      );
      client.on("chat:recording_video", (raw: IncomingRealtimeActivity) =>
        applyActivityEvent(
          raw,
          raw?.isRecordingVideo === false || raw?.isRecording === false || raw?.active === false
            ? null
            : "recording_video",
        ),
      );
      client.on("chat:user:recording_video", (raw: IncomingRealtimeActivity) =>
        applyActivityEvent(
          raw,
          raw?.isRecordingVideo === false || raw?.isRecording === false || raw?.active === false
            ? null
            : "recording_video",
        ),
      );
      client.on("chat:video:recording", (raw: IncomingRealtimeActivity) =>
        applyActivityEvent(
          raw,
          raw?.isRecordingVideo === false || raw?.isRecording === false || raw?.active === false
            ? null
            : "recording_video",
        ),
      );
      client.on("chat:recording:video", (raw: IncomingRealtimeActivity) =>
        applyActivityEvent(
          raw,
          raw?.isRecordingVideo === false || raw?.isRecording === false || raw?.active === false
            ? null
            : "recording_video",
        ),
      );
      client.on("chat:typing:start", (raw: IncomingRealtimeActivity) =>
        applyActivityEvent(
          raw,
          raw?.activity === "recording_video" || raw?.isRecordingVideo
            ? "recording_video"
            : raw?.activity === "recording" || raw?.isRecording
              ? "recording"
              : "typing",
        ),
      );
      client.on("chat:typing:stop", (raw: IncomingRealtimeActivity) =>
        applyActivityEvent(raw, null),
      );
      client.on("chat:recording:start", (raw: IncomingRealtimeActivity) =>
        applyActivityEvent(raw, "recording"),
      );
      client.on("chat:recording:stop", (raw: IncomingRealtimeActivity) =>
        applyActivityEvent(raw, null),
      );
      client.on("chat:message:new", onNewMessage);
      const onServiceSync = (payload?: { service?: string }) => {
        if (payload?.service && payload.service !== "EVENTIS") return;
        void sync();
      };
      for (const event of REALTIME_SYNC_EVENTS) client.on(event, onServiceSync);
    });
    const appStateSub = AppState.addEventListener("change", (nextState) => {
      if (cancelled || nextState !== "active") return;
      void sync();
      if (socket && !socket.connected) {
        void refreshSession()
          .catch(() => getToken())
          .then((next) => {
            if (cancelled || !socket || socket.connected) return;
            if (next) socket.auth = { token: next };
            socket.connect();
          });
      }
    });
    const poll = setInterval(() => {
      if (AppState.currentState === "active") sync();
    }, 20_000);
    return () => {
      cancelled = true;
      appStateSub.remove();
      if (socketRef.current === socket) socketRef.current = null;
      socket?.disconnect();
      clearInterval(poll);
      setActivityByConversation({});
    };
  }, [
    realtimeActive,
    user?.id,
    refresh,
    loadMessages,
    markConversationRead,
  ]);

  useEffect(() => {
    if (!realtimeActive) return;
    let cancelled = false;
    void AsyncStorage.getItem(PENDING_INVITE_KEY)
      .then(async (token) => {
        if (!token || cancelled) return;
        await AsyncStorage.removeItem(PENDING_INVITE_KEY);
        const conversation = await serviceRef.current.acceptInvitation(token);
        await refresh();
        if (!cancelled) {
          router.push({
            pathname: "/chat/[id]",
            params: { id: conversation.id },
          });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [realtimeActive, user?.id, refresh, router]);

  const getActivityEntries = useCallback(
    (conversationId: string): ChatActivityEntry[] => {
      if (!conversationId) return [];
      return activityByConversation[conversationId] ?? [];
    },
    [activityByConversation],
  );

  const getActivityHint = useCallback(
    (
      conversationId: string,
      isGroup?: boolean,
      resolveName?: (userId: string, fallback?: string) => string,
    ) => {
      if (!conversationId) return null;
      const entries = activityByConversation[conversationId];
      const groupFlag =
        isGroup ??
        Boolean(conversationsRef.current.find((c) => c.id === conversationId)?.isGroup);
      if (entries && entries.length > 0) {
        return formatChatActivityLabel(entries, groupFlag, (actorId, fallback) => {
          const custom = resolveName?.(actorId, fallback);
          if (custom && custom !== "Someone") return custom;
          const matched = getContact(actorId);
          return (
            matched?.name ||
            memberNamesRef.current.get(actorId) ||
            fallback ||
            "Someone"
          );
        });
      }
      if (typingConversationId === conversationId) {
        return { label: "Typing…", kind: "typing" as const };
      }
      return null;
    },
    [activityByConversation, getContact, typingConversationId],
  );

  const value = useMemo(
    () => ({
      contacts,
      conversations,
      allMessages,
      messagesByConversation,
      isLoading,
      error,
      isDemoMode,
      refresh,
      getContact,
      getConversation,
      loadAttachment,
      loadMessages,
      startConversation,
      sendMessage,
      reactToMessage,
      editMessage,
      deleteMessage,
      deleteMessageForMe,
      createPoll,
      votePoll,
      retractPollVote,
      createList,
      upsertMyListEntry,
      updateListEntry,
      removeListEntry,
      updateListSettings,
      submitIkibinaPayment,
      reviewIkibinaPayment,
      openNextIkibinaPeriod,
      setListTreasurer,
      clearConversation,
      setMuted,
      setBlocked,
      reportContact,
      simulateIncoming,
      typingConversationId,
      activityByConversation,
      presenceByUserId,
      getActivityEntries,
      getActivityHint,
      setChatActivity,
      notification,
      dismissNotification,
      contactJoined,
      dismissContactJoined,
      justJoinedContacts,
      setActiveConversation,
      inviteContact,
      updateContactName,
      updateContact,
      lookupPhone,
      searchUsers,
      markConversationRead,
      syncDeviceContacts,
      acceptInvitation,
      createGroup,
      addMembersToGroup,
      searchGroups,
      joinGroupById,
      joinGroupByInviteCode,
      leaveGroup,
      listJoinRequests,
      approveJoinRequest,
      rejectJoinRequest,
      removeGroupMember,
      setGroupMemberBan,
      setGroupMemberRole,
      transferGroupOwnership,
      updateGroupSettings,
      updateGroupAvatar,
      refreshGroup,
      logCall,
    }),
    [
      contacts,
      conversations,
      allMessages,
      messagesByConversation,
      isLoading,
      error,
      isDemoMode,
      refresh,
      getContact,
      getConversation,
      loadAttachment,
      loadMessages,
      startConversation,
      sendMessage,
      reactToMessage,
      editMessage,
      deleteMessage,
      deleteMessageForMe,
      createPoll,
      votePoll,
      retractPollVote,
      createList,
      upsertMyListEntry,
      updateListEntry,
      removeListEntry,
      updateListSettings,
      submitIkibinaPayment,
      reviewIkibinaPayment,
      openNextIkibinaPeriod,
      setListTreasurer,
      clearConversation,
      setMuted,
      setBlocked,
      reportContact,
      simulateIncoming,
      typingConversationId,
      activityByConversation,
      presenceByUserId,
      getActivityEntries,
      getActivityHint,
      setChatActivity,
      notification,
      dismissNotification,
      contactJoined,
      dismissContactJoined,
      justJoinedContacts,
      setActiveConversation,
      inviteContact,
      updateContactName,
      updateContact,
      lookupPhone,
      searchUsers,
      markConversationRead,
      syncDeviceContacts,
      acceptInvitation,
      createGroup,
      addMembersToGroup,
      searchGroups,
      joinGroupById,
      joinGroupByInviteCode,
      leaveGroup,
      listJoinRequests,
      approveJoinRequest,
      rejectJoinRequest,
      removeGroupMember,
      setGroupMemberBan,
      setGroupMemberRole,
      transferGroupOwnership,
      updateGroupSettings,
      updateGroupAvatar,
      refreshGroup,
      logCall,
    ],
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat() {
  const context = useContext(ChatContext);
  if (!context) throw new Error("useChat must be used within ChatProvider");
  return context;
}

export function useChatOptional() {
  return useContext(ChatContext);
}
