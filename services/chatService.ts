import {
  createListEntryId,
  createListId,
  createNextIkibinaPeriod,
  createPaymentId,
  encodeChatListMessage,
  encodeChatListOp,
  stripChatListTags,
  type ChatListEntry,
  type CreateChatListInput,
  type ResolvedChatList,
  type ReviewIkibinaPaymentInput,
  type SubmitIkibinaPaymentInput,
  type UpdateChatListEntryInput,
  type UpdateChatListSettingsInput,
  type UpsertChatListEntryInput,
} from "@/utils/chatLists";
import { replaceReaction, type MessageReaction } from "@/utils/messageReactions";
import AsyncStorage from "@react-native-async-storage/async-storage";

export interface ChatContact {
  id: string;
  name: string;
  phone: string;
  avatarUrl: string;
  headline: string;
  isEventisUser: boolean;
  username?: string;
  isOnline?: boolean;
  lastSeenAt?: string | null;
  invited?: boolean;
  blocked?: boolean;
  firstName?: string;
  lastName?: string;
  isInAddressBook?: boolean;
  deviceContactId?: string;
  /** Present after the server creates an invitation that can be shared. */
  inviteUrl?: string;
  isGroup?: boolean;
  memberCount?: number;
}

export interface ChatContactUpdate {
  firstName: string;
  lastName: string;
  phone: string;
  isInAddressBook?: boolean;
  deviceContactId?: string;
}

export type GroupMemberRole = "OWNER" | "ADMIN" | "MEMBER";
export type GroupMemberStatus =
  | "ACTIVE"
  | "PENDING_APPROVAL"
  | "REMOVED"
  | "LEFT"
  | "BANNED";

export interface ChatConversation {
  id: string;
  contactId: string;
  lastMessage: string;
  lastMessageStatus?: ChatMessage["status"];
  lastMessageAt: string;
  unreadCount: number;
  muted?: boolean;
  isGroup?: boolean;
  title?: string;
  description?: string;
  category?: string;
  isPublic?: boolean;
  requiresApproval?: boolean;
  avatarUrl?: string;
  memberCount?: number;
  memberIds?: string[];
  inviteCode?: string;
  myRole?: GroupMemberRole;
  myStatus?: GroupMemberStatus;
}

export interface ChatGroupMember {
  userId: string;
  name: string;
  avatarUrl?: string;
  role: GroupMemberRole;
  status: GroupMemberStatus;
  joinedAt: string;
  isOnline?: boolean;
  lastSeenAt?: string | null;
}

export type GroupEventAction =
  | "member_added"
  | "joined_by_code"
  | "joined_group"
  | "member_removed"
  | "member_banned"
  | "member_left"
  | "role_promoted"
  | "role_demoted"
  | "ownership_transferred"
  | "group_updated";

export interface GroupEventInfo {
  action: GroupEventAction;
  actorName: string;
  actorId?: string;
  targetNames?: string[];
  targetIds?: string[];
  customText?: string;
}

export interface ChatGroupSummary {
  id: string;
  title: string;
  description?: string;
  category?: string;
  isPublic: boolean;
  requiresApproval: boolean;
  avatarUrl?: string;
  memberCount: number;
  isMember: boolean;
  hasPendingRequest: boolean;
}

export interface GroupSearchInput {
  query?: string;
  category?: string;
  page?: number;
  limit?: number;
}

export interface GroupSettingsInput {
  title?: string;
  description?: string | null;
  category?: string | null;
  isPublic?: boolean;
  requiresApproval?: boolean;
}

export interface ChatPollOption {
  id: string;
  text: string;
  position: number;
  /** Who voted for this option — visible to every participant, like WhatsApp's default poll. */
  voterIds: string[];
}

export interface ChatPoll {
  id: string;
  question: string;
  createdAt: string;
  options: ChatPollOption[];
  totalVotes: number;
}

export interface ChatMessageReceipt {
  participantId: string;
  userId?: string | null;
  name?: string | null;
  avatarUrl?: string | null;
  status: "SENT" | "DELIVERED" | "READ";
  deliveredAt?: string | null;
  readAt?: string | null;
}

export interface ChatMessage {
  reactions?: MessageReaction[];
  deleted?: boolean;
  id: string;
  conversationId: string;
  text: string;
  sentAt: string;
  deliveredAt?: string | null;
  readAt?: string | null;
  receipts?: ChatMessageReceipt[];
  direction: "incoming" | "outgoing";
  status: "pending" | "sent" | "delivered" | "read";
  senderId?: string;
  senderName?: string;
  senderAvatarUrl?: string;
  replyTo?: { id: string; text: string; direction: "incoming" | "outgoing" };
  editedAt?: string;
  forwarded?: boolean;
  imageUri?: string;
  audioUri?: string;
  audioDurationMs?: number;
  videoUri?: string;
  videoDurationMs?: number;
  fileUri?: string;
  attachmentName?: string;
  attachmentMimeType?: string;
  attachmentSizeBytes?: number;
  attachmentError?: string;
  attachmentDeferred?: boolean;
  attachmentWidth?: number;
  attachmentHeight?: number;
  poll?: ChatPoll;
  list?: ResolvedChatList;
  callInfo?: {
    type: "VOICE" | "VIDEO";
    status: "MISSED" | "ENDED" | "REJECTED" | "CANCELLED";
    durationSec?: number;
  };
  storyReply?: {
    storyId?: string;
    mediaUrl?: string;
    mediaType?: "image" | "video" | "text";
    ownerName?: string;
    storyText?: string;
    reaction?: string;
    expiresAt?: number;
  };
  groupEvent?: GroupEventInfo;
  privateReply?: {
    groupName: string;
    senderName: string;
    quotedText: string;
    groupId?: string;
    messageId?: string;
  };
}

export interface SendMessageOptions {
  replyTo?: ChatMessage["replyTo"];
  forwarded?: boolean;
  imageUri?: string;
  audioUri?: string;
  audioDurationMs?: number;
  videoUri?: string;
  videoDurationMs?: number;
  fileUri?: string;
  attachmentName?: string;
  attachmentMimeType?: string;
  attachmentSizeBytes?: number;
  attachmentWidth?: number;
  attachmentHeight?: number;
  callInfo?: ChatMessage["callInfo"];
  storyReply?: ChatMessage["storyReply"];
  groupEvent?: GroupEventInfo;
  privateReply?: {
    groupName: string;
    senderName: string;
    quotedText: string;
    groupId?: string;
    messageId?: string;
  };
}

export function chatMessagePreview(
  message: Pick<
    ChatMessage,
    | "text"
    | "imageUri"
    | "audioUri"
    | "videoUri"
    | "fileUri"
    | "attachmentName"
    | "attachmentMimeType"
    | "callInfo"
    | "storyReply"
    | "groupEvent"
    | "poll"
    | "list"
  > & { direction?: ChatMessage["direction"] },
  currentUserId?: string,
) {
  if (message.groupEvent) {
    if (message.groupEvent.customText?.trim()) return message.groupEvent.customText.trim();
    const isMe = Boolean(
      message.direction === "outgoing" ||
        (currentUserId &&
          message.groupEvent.actorId &&
          message.groupEvent.actorId === currentUserId),
    );
    const actor = isMe ? "You" : message.groupEvent.actorName || "Someone";
    const targets = (message.groupEvent.targetNames ?? [])
      .map((name, idx) =>
        currentUserId && message.groupEvent?.targetIds?.[idx] === currentUserId
          ? "you"
          : name,
      )
      .filter(Boolean);
    const targetLabel =
      targets.length === 0
        ? "someone"
        : targets.length === 1
          ? targets[0]
          : targets.length === 2
            ? `${targets[0]} and ${targets[1]}`
            : `${targets[0]}, ${targets[1]} and ${targets.length - 2} others`;
    switch (message.groupEvent.action) {
      case "member_added":
        return `${actor} added ${targetLabel}`;
      case "joined_by_code":
        return `${actor} joined using the invite code`;
      case "joined_group":
        return `${actor} joined the group`;
      case "member_removed":
        return `${actor} removed ${targetLabel}`;
      case "member_banned":
        return `${actor} banned ${targetLabel} from the group`;
      case "member_left":
        return `${actor} left the group`;
      case "role_promoted":
        return `${actor} made ${targetLabel} an admin`;
      case "role_demoted":
        return `${actor} removed ${targetLabel} as admin`;
      case "ownership_transferred":
        return `${actor} made ${targetLabel} the group owner`;
      default:
        return `${actor} updated the group info`;
    }
  }
  if (message.callInfo?.status === "MISSED") {
    return message.callInfo.type === "VIDEO"
      ? "Missed video call"
      : "Missed voice call";
  }
  if (message.callInfo) {
    const base = message.callInfo.type === "VIDEO" ? "Video call" : "Voice call";
    if (message.callInfo.status === "ENDED" && message.callInfo.durationSec) {
      const m = Math.floor(message.callInfo.durationSec / 60);
      const s = message.callInfo.durationSec % 60;
      return `${base} · ${m > 0 ? `${m}m ${s}s` : `${s}s`}`;
    }
    if (message.callInfo.status === "CANCELLED") return `${base} · No answer`;
    if (message.callInfo.status === "REJECTED") return `${base} · Declined`;
    return base;
  }
  if (message.storyReply) {
    if (message.storyReply.reaction) {
      return `Reacted ${message.storyReply.reaction} to story`;
    }
    return `Replied to story: ${message.text || "Photo"}`;
  }
  if (message.poll) return `📊 ${message.poll.question}`;
  if (message.list) return `📋 ${message.list.title}`;
  if (message.text) {
    if (message.text.includes("[[eventis_view_once]]")) return "① Photo";
    const callEnded = /\[eventis-call-ended:(VOICE|VIDEO):[a-zA-Z0-9_-]{6,96}(?::(\d+))?\]/.exec(message.text);
    if (callEnded) {
      const base = callEnded[1] === "VIDEO" ? "Group video call ended" : "Group voice call ended";
      const dur = callEnded[2] ? parseInt(callEnded[2], 10) : 0;
      if (dur > 0) {
        const m = Math.floor(dur / 60);
        const s = dur % 60;
        return `${base} · ${m > 0 ? (s > 0 ? `${m}m ${s}s` : `${m}m`) : `${s}s`}`;
      }
      return base;
    }
    const callInvite = /\[eventis-call:(VOICE|VIDEO):[a-zA-Z0-9_-]{6,96}\]/.exec(message.text);
    if (callInvite) {
      return callInvite[1] === "VIDEO" ? "🎥 Group video call" : "📞 Group voice call";
    }
    const liveCard = /\[eventis-live:(invite|share|joined):(video|voice):[^\]]+\]/i.exec(message.text);
    if (liveCard) {
      const icon = liveCard[2].toLowerCase() === "voice" ? "🎙️" : "🎥";
      const label = liveCard[2].toLowerCase() === "voice" ? "Audio Live" : "Live";
      const kind = liveCard[1].toLowerCase();
      return kind === "invite"
        ? `${icon} Invited to ${label}`
        : kind === "joined"
          ? `${icon} Joined ${label}`
          : `${icon} Shared ${label}`;
    }
    const withoutPrivateTag = message.text.replace(/\n?\[\[EVENTIS_PRIVATE_REPLY:[^\]]+\]\]\s*$/, "");
    return stripChatListTags(withoutPrivateTag).replace("[[eventis_view_once]]", "").trim();
  }
  if (message.audioUri) return "Voice message";
  if (message.videoUri) return "Video";
  if (message.imageUri) return "Photo";
  if (message.fileUri) return `📄 ${message.attachmentName || "Document"}`;
  if (message.attachmentMimeType?.startsWith("audio/")) return "Voice message";
  if (message.attachmentMimeType?.startsWith("video/")) return "Video";
  if (message.attachmentMimeType?.startsWith("image/")) return "Photo";
  if (message.attachmentMimeType) return `📄 ${message.attachmentName || "Document"}`;
  return "Message";
}

export interface ChatReport {
  id: string;
  contactId: string;
  messageId?: string;
  reason: string;
  createdAt: string;
  status: "saved_locally" | "submitted";
}

export interface ChatSnapshot {
  contacts: ChatContact[];
  conversations: ChatConversation[];
  messages: ChatMessage[];
}

export type PhoneLookupResult =
  | { kind: "eventis"; contact: ChatContact }
  | { kind: "invite"; contact: ChatContact }
  | { kind: "not_found"; phone: string };

export interface ChatUserSearchPage {
  items: ChatContact[];
  page: number;
  hasMore: boolean;
}

export interface ChatService {
  load(reuseDirectory?: boolean): Promise<ChatSnapshot>;
  getCachedContact?(contactId: string): ChatContact | undefined;
  getMessages(conversationId: string, deferAttachments?: boolean): Promise<ChatMessage[]>;
  loadAttachment?(messageId: string): Promise<Partial<ChatMessage>>;
  startConversation(contactId: string): Promise<ChatConversation>;
  sendMessage(
    conversationId: string,
    text: string,
    options?: SendMessageOptions,
  ): Promise<ChatMessage>;
  editMessage(
    conversationId: string,
    messageId: string,
    text: string,
  ): Promise<void>;
  deleteMessage(conversationId: string, messageId: string): Promise<void>;
  reactToMessage(conversationId: string, messageId: string, emoji: string | null): Promise<MessageReaction[]>;
  createPoll(
    conversationId: string,
    question: string,
    options: string[],
  ): Promise<ChatMessage>;
  votePoll(messageId: string, pollOptionId: string): Promise<ChatMessage>;
  retractPollVote(messageId: string): Promise<ChatMessage>;
  createList(
    conversationId: string,
    input: CreateChatListInput,
  ): Promise<ChatMessage>;
  upsertMyListEntry(
    conversationId: string,
    list: ResolvedChatList,
    input: UpsertChatListEntryInput,
  ): Promise<ChatMessage>;
  updateListEntry(
    conversationId: string,
    list: ResolvedChatList,
    entry: ChatListEntry,
    patch: UpdateChatListEntryInput,
  ): Promise<ChatMessage>;
  removeListEntry(
    conversationId: string,
    list: ResolvedChatList,
    entry: ChatListEntry,
  ): Promise<ChatMessage>;
  updateListSettings(
    conversationId: string,
    list: ResolvedChatList,
    patch: UpdateChatListSettingsInput,
  ): Promise<ChatMessage>;
  submitIkibinaPayment(
    conversationId: string,
    list: ResolvedChatList,
    input: SubmitIkibinaPaymentInput,
  ): Promise<ChatMessage>;
  reviewIkibinaPayment(
    conversationId: string,
    list: ResolvedChatList,
    input: ReviewIkibinaPaymentInput,
  ): Promise<ChatMessage>;
  openNextIkibinaPeriod(
    conversationId: string,
    list: ResolvedChatList,
    actorName?: string,
  ): Promise<ChatMessage>;
  setListTreasurer(
    conversationId: string,
    list: ResolvedChatList,
    userId: string,
    isTreasurer: boolean,
    actorName?: string,
  ): Promise<ChatMessage>;
  clearConversation(conversationId: string, remove?: boolean): Promise<void>;
  setMuted(conversationId: string, muted: boolean): Promise<void>;
  setBlocked(contactId: string, blocked: boolean): Promise<void>;
  reportContact(
    contactId: string,
    reason: string,
    messageId?: string,
  ): Promise<ChatReport>;
  simulateIncoming(conversationId: string): Promise<ChatMessage>;
  inviteContact(contactId: string): Promise<ChatContact>;
  updateContactName(contactId: string, name: string): Promise<ChatContact>;
  updateContact(
    contactId: string,
    update: ChatContactUpdate,
  ): Promise<ChatContact>;
  lookupPhone(phone: string): Promise<PhoneLookupResult>;
  markConversationRead(conversationId: string): Promise<void>;
  syncContacts(
    contacts: Array<{ name?: string; phoneNumber: string }>,
  ): Promise<ChatContact[]>;
  searchUsers(query: string, page?: number): Promise<ChatUserSearchPage>;
  acceptInvitation(token: string): Promise<ChatConversation>;
  createGroup(
    title: string,
    memberContactIds: string[],
    settings?: GroupSettingsInput,
  ): Promise<ChatConversation>;
  addMembersToGroup(conversationId: string, contactIds: string[]): Promise<ChatConversation>;
  searchGroups(input: GroupSearchInput): Promise<{ items: ChatGroupSummary[]; total: number }>;
  joinGroupById(groupId: string): Promise<ChatConversation>;
  joinGroupByInviteCode(inviteCode: string): Promise<ChatConversation>;
  leaveGroup(conversationId: string): Promise<void>;
  listJoinRequests(conversationId: string): Promise<ChatGroupMember[]>;
  approveJoinRequest(conversationId: string, userId: string): Promise<void>;
  rejectJoinRequest(conversationId: string, userId: string): Promise<void>;
  removeGroupMember(conversationId: string, userId: string): Promise<void>;
  setGroupMemberBan(
    conversationId: string,
    userId: string,
    banned: boolean,
  ): Promise<void>;
  setGroupMemberRole(
    conversationId: string,
    userId: string,
    role: Extract<GroupMemberRole, "ADMIN" | "MEMBER">,
  ): Promise<void>;
  transferGroupOwnership(conversationId: string, userId: string): Promise<void>;
  updateGroupSettings(
    conversationId: string,
    input: GroupSettingsInput,
  ): Promise<ChatConversation>;
  updateGroupAvatar(conversationId: string, imageUri: string): Promise<ChatConversation>;
  refreshGroup(
    conversationId: string,
  ): Promise<{ conversation: ChatConversation; members: ChatGroupMember[] }>;
  logCall(
    conversationId: string,
    type: "VOICE" | "VIDEO",
    status: "MISSED" | "ENDED" | "REJECTED" | "CANCELLED",
    durationSec?: number,
  ): Promise<ChatMessage>;
}

interface StoredChatState extends ChatSnapshot {
  reports?: ChatReport[];
}

const CHAT_STATE_KEY = "@eventis_chat_demo_v1";
/** Demo mode simulates a single device, so poll votes are tracked under this fixed id. */
export const DEMO_SELF_ID = "me";
let idSequence = 0;
function localId(prefix: string) {
  return `${prefix}-${Date.now()}-${++idSequence}`;
}

// Synthetic demo contacts. These are not real people or phone numbers.
const DEMO_CONTACTS: ChatContact[] = [
  {
    id: "contact-aline",
    name: "Aline Mutesi",
    phone: "+250 700 100 001",
    avatarUrl:
      "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=240&auto=format&fit=crop&q=80",
    headline: "Creative director · Kigali",
    isEventisUser: true,
    isOnline: true,
    isInAddressBook: true,
  },
  {
    id: "contact-kevin",
    name: "Kevin Ishimwe",
    phone: "+250 700 100 002",
    avatarUrl:
      "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=240&auto=format&fit=crop&q=80",
    headline: "Product designer · Kigali",
    isEventisUser: true,
    isInAddressBook: true,
  },
  {
    id: "contact-diane",
    name: "Diane Uwase",
    phone: "+250 700 100 003",
    avatarUrl:
      "https://images.unsplash.com/photo-1531123897727-8f129e1688ce?w=240&auto=format&fit=crop&q=80",
    headline: "Event host · Musanze",
    isEventisUser: true,
    isOnline: true,
    isInAddressBook: false,
  },
  {
    id: "contact-patrick",
    name: "Patrick Niyonzima",
    phone: "+250 700 100 004",
    avatarUrl:
      "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=240&auto=format&fit=crop&q=80",
    headline: "Photographer · Rubavu",
    isEventisUser: true,
    isInAddressBook: false,
  },
  {
    id: "contact-claudine",
    name: "Claudine Mukamana",
    phone: "+250 700 100 005",
    avatarUrl:
      "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=240&auto=format&fit=crop&q=80",
    headline: "Saved in your contacts",
    isEventisUser: false,
    isInAddressBook: true,
  },
  {
    id: "contact-eric",
    name: "Eric Habimana",
    phone: "+250 700 100 006",
    avatarUrl:
      "https://images.unsplash.com/photo-1530268729831-4b0b9e170218?w=240&auto=format&fit=crop&q=80",
    headline: "Saved in your contacts",
    isEventisUser: false,
    isInAddressBook: true,
  },
];

const DEMO_CONVERSATIONS: ChatConversation[] = [
  {
    id: "conversation-aline",
    contactId: "contact-aline",
    lastMessage: "The rooftop event was such a good time!",
    lastMessageAt: "2026-10-02T08:41:00.000Z",
    unreadCount: 2,
  },
  {
    id: "conversation-kevin",
    contactId: "contact-kevin",
    lastMessage: "I will send you the event link.",
    lastMessageAt: "2026-10-01T17:12:00.000Z",
    unreadCount: 0,
  },
  {
    id: "conversation-diane",
    contactId: "contact-diane",
    lastMessage: "See you there 👋",
    lastMessageAt: "2026-09-30T13:05:00.000Z",
    unreadCount: 0,
  },
];

const DEMO_MESSAGES: ChatMessage[] = [
  {
    id: "message-a1",
    conversationId: "conversation-aline",
    text: "Hey! It was lovely meeting you at Kigali Creatives.",
    sentAt: "2026-10-02T08:28:00.000Z",
    direction: "incoming",
    status: "read",
  },
  {
    id: "message-a2",
    conversationId: "conversation-aline",
    text: "You too! Did you stay for the last set?",
    sentAt: "2026-10-02T08:34:00.000Z",
    direction: "outgoing",
    status: "read",
  },
  {
    id: "message-a3",
    conversationId: "conversation-aline",
    text: "Yes, and it was amazing.",
    sentAt: "2026-10-02T08:39:00.000Z",
    direction: "incoming",
    status: "read",
  },
  {
    id: "message-a4",
    conversationId: "conversation-aline",
    text: "The rooftop event was such a good time!",
    sentAt: "2026-10-02T08:41:00.000Z",
    direction: "incoming",
    status: "read",
  },
  {
    id: "message-k1",
    conversationId: "conversation-kevin",
    text: "Any good events this weekend?",
    sentAt: "2026-10-01T17:04:00.000Z",
    direction: "outgoing",
    status: "read",
  },
  {
    id: "message-k2",
    conversationId: "conversation-kevin",
    text: "I will send you the event link.",
    sentAt: "2026-10-01T17:12:00.000Z",
    direction: "incoming",
    status: "read",
  },
  {
    id: "message-d1",
    conversationId: "conversation-diane",
    text: "I booked my ticket for Saturday.",
    sentAt: "2026-09-30T13:02:00.000Z",
    direction: "outgoing",
    status: "read",
  },
  {
    id: "message-d2",
    conversationId: "conversation-diane",
    text: "See you there 👋",
    sentAt: "2026-09-30T13:05:00.000Z",
    direction: "incoming",
    status: "read",
  },
];

function createInitialState(): StoredChatState {
  return {
    contacts: DEMO_CONTACTS.map((contact) => ({ ...contact })),
    conversations: DEMO_CONVERSATIONS.map((conversation) => ({
      ...conversation,
    })),
    messages: DEMO_MESSAGES.map((message) => ({ ...message })),
  };
}

function normalizePhone(phone: string) {
  return phone.replace(/\D/g, "");
}

function hydrateContact(contact: ChatContact): ChatContact {
  const parts = contact.name.trim().split(/\s+/);
  return {
    ...contact,
    firstName: contact.firstName ?? parts[0] ?? "",
    lastName: contact.lastName ?? parts.slice(1).join(" "),
    isInAddressBook:
      contact.isInAddressBook ??
      !["contact-diane", "contact-patrick"].includes(contact.id),
  };
}

function sortConversations(conversations: ChatConversation[]) {
  return [...conversations].sort(
    (first, second) =>
      Date.parse(second.lastMessageAt) - Date.parse(first.lastMessageAt),
  );
}

export class MockChatService implements ChatService {
  private state: StoredChatState | null = null;
  private writes: Promise<void> = Promise.resolve();

  private async getState() {
    if (this.state) return this.state;
    const stored = await AsyncStorage.getItem(CHAT_STATE_KEY);
    if (stored) {
      try {
        const parsed = JSON.parse(stored) as StoredChatState;
        this.state =
          parsed &&
          Array.isArray(parsed.contacts) &&
          Array.isArray(parsed.conversations) &&
          Array.isArray(parsed.messages)
            ? { ...parsed, contacts: parsed.contacts.map(hydrateContact) }
            : createInitialState();
      } catch {
        this.state = createInitialState();
      }
    } else {
      this.state = createInitialState();
    }
    return this.state;
  }

  private async persist(state: StoredChatState) {
    const serialized = JSON.stringify(state);
    if (serialized.length > 1500000)
      throw new Error(
        "Local demo storage is full. Clear old conversations before adding more photos.",
      );
    const write = this.writes
      .catch(() => {})
      .then(() => AsyncStorage.setItem(CHAT_STATE_KEY, serialized));
    this.writes = write;
    await write;
    this.state = state;
  }

  async load(): Promise<ChatSnapshot> {
    const state = await this.getState();
    const latest = new Map(state.messages.map(message => [message.conversationId, message]));
    return {
      contacts: state.contacts.map(hydrateContact),
      conversations: sortConversations(state.conversations).map(conversation => {
        const last = latest.get(conversation.id);
        return { ...conversation, lastMessageStatus: last?.direction === "outgoing" ? last.status : undefined };
      }),
      messages: state.messages.map((message) => ({ ...message })),
    };
  }

  async getMessages(conversationId: string) {
    const state = await this.getState();
    return state.messages
      .filter((message) => message.conversationId === conversationId)
      .sort(
        (first, second) => Date.parse(first.sentAt) - Date.parse(second.sentAt),
      )
      .map((message) => ({ ...message }));
  }

  async startConversation(contactId: string) {
    const state = await this.getState();
    const contact = state.contacts.find((item) => item.id === contactId);
    if (!contact?.isEventisUser)
      throw new Error("Only Eventis users can receive messages.");

    const existing = state.conversations.find(
      (item) => item.contactId === contactId,
    );
    if (existing) return { ...existing };

    const conversation: ChatConversation = {
      id: localId(`conversation-${contactId}`),
      contactId,
      lastMessage: "Start a conversation",
      lastMessageAt: new Date().toISOString(),
      unreadCount: 0,
    };
    const nextState = {
      ...state,
      conversations: [conversation, ...state.conversations],
    };
    await this.persist(nextState);
    return { ...conversation };
  }

  async createGroup(
    title: string,
    memberContactIds: string[],
    settings?: GroupSettingsInput,
  ): Promise<ChatConversation> {
    const state = await this.getState();
    const groupName = title.trim() || "Eventis Group";
    const groupId = localId(`group-${Date.now()}`);
    const code = `EVENTIS-${groupName.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4) || "KGL"}-${Math.floor(1000 + Math.random() * 9000)}`;
    const groupContact: ChatContact = {
      id: `group:${groupId}`,
      name: groupName,
      phone: "",
      avatarUrl: "https://images.unsplash.com/photo-1543269865-cbf427effbad?w=150",
      headline: `${memberContactIds.length + 1} members`,
      isEventisUser: true,
      isOnline: true,
      isGroup: true,
      memberCount: memberContactIds.length + 1,
    };
    const conversation: ChatConversation = {
      id: groupId,
      contactId: groupContact.id,
      lastMessage: `Group created with ${memberContactIds.length + 1} members`,
      lastMessageAt: new Date().toISOString(),
      unreadCount: 0,
      isGroup: true,
      title: groupName,
      description: settings?.description ?? undefined,
      category: settings?.category ?? undefined,
      isPublic: settings?.isPublic ?? false,
      requiresApproval: settings?.requiresApproval ?? false,
      memberCount: memberContactIds.length + 1,
      memberIds: memberContactIds,
      inviteCode: code,
      myRole: "OWNER",
    };
    const initialMessage: ChatMessage = {
      id: localId("msg"),
      conversationId: groupId,
      text: `🎉 Welcome to ${groupName}! Group invite code: ${code}`,
      sentAt: new Date().toISOString(),
      direction: "outgoing",
      status: "read",
    };
    const nextState = {
      ...state,
      contacts: [groupContact, ...state.contacts],
      conversations: [conversation, ...state.conversations],
      messages: [initialMessage, ...state.messages],
    };
    await this.persist(nextState);
    return { ...conversation };
  }

  async addMembersToGroup(conversationId: string, contactIds: string[]): Promise<ChatConversation> {
    const state = await this.getState();
    const conversation = state.conversations.find((item) => item.id === conversationId);
    if (!conversation) throw new Error("Conversation not found.");
    const existingIds = new Set(conversation.memberIds ?? []);
    contactIds.forEach((id) => existingIds.add(id));
    const updatedMemberIds = Array.from(existingIds);
    const newCount = updatedMemberIds.length + 1;
    const addedNames = contactIds.map(
      (cid) => state.contacts.find((c) => c.id === cid)?.name?.trim() || "a member",
    );
    const addedLabel =
      addedNames.length === 1
        ? addedNames[0]
        : addedNames.length === 2
          ? `${addedNames[0]} and ${addedNames[1]}`
          : `${addedNames[0]}, ${addedNames[1]} and ${addedNames.length - 2} other${addedNames.length - 2 === 1 ? "" : "s"}`;
    const addedText = `You added ${addedLabel}`;
    const updatedConversation: ChatConversation = {
      ...conversation,
      memberIds: updatedMemberIds,
      memberCount: newCount,
      lastMessage: addedText,
      lastMessageAt: new Date().toISOString(),
    };
    const updatedContacts = state.contacts.map((c) =>
      c.id === conversation.contactId
        ? { ...c, headline: `${newCount} members`, memberCount: newCount }
        : c,
    );
    const systemMsg: ChatMessage = {
      id: localId("msg"),
      conversationId,
      text: addedText,
      sentAt: new Date().toISOString(),
      direction: "outgoing",
      status: "read",
      groupEvent: {
        action: "member_added",
        actorName: "You",
        actorId: DEMO_SELF_ID,
        targetNames: addedNames,
        targetIds: contactIds,
      },
    };
    const nextState = {
      ...state,
      contacts: updatedContacts,
      conversations: state.conversations.map((item) =>
        item.id === conversationId ? updatedConversation : item,
      ),
      messages: [systemMsg, ...state.messages],
    };
    await this.persist(nextState);
    return { ...updatedConversation };
  }

  async searchGroups(
    input: GroupSearchInput,
  ): Promise<{ items: ChatGroupSummary[]; total: number }> {
    const state = await this.getState();
    const query = input.query?.trim().toLowerCase() ?? "";
    const matches = state.conversations.filter(
      (item) =>
        item.isGroup &&
        item.isPublic &&
        (!query ||
          item.title?.toLowerCase().includes(query) ||
          item.description?.toLowerCase().includes(query)) &&
        (!input.category || item.category?.toLowerCase() === input.category.toLowerCase()),
    );
    return {
      items: matches.map((item) => ({
        id: item.id,
        title: item.title ?? "Group chat",
        description: item.description,
        category: item.category,
        isPublic: item.isPublic ?? false,
        requiresApproval: item.requiresApproval ?? false,
        avatarUrl: item.avatarUrl,
        memberCount: item.memberCount ?? 0,
        isMember: true,
        hasPendingRequest: false,
      })),
      total: matches.length,
    };
  }

  private findGroupOrThrow(state: StoredChatState, conversationId: string) {
    const conversation = state.conversations.find(
      (item) => item.id === conversationId && item.isGroup,
    );
    if (!conversation) throw new Error("This group is no longer available.");
    return conversation;
  }

  async joinGroupById(groupId: string): Promise<ChatConversation> {
    const state = await this.getState();
    const conversation = this.findGroupOrThrow(state, groupId);
    return { ...conversation };
  }

  async joinGroupByInviteCode(inviteCode: string): Promise<ChatConversation> {
    const state = await this.getState();
    const code = inviteCode.trim().toUpperCase();
    const existing = state.conversations.find(
      (item) => item.isGroup && item.inviteCode?.toUpperCase() === code,
    );
    if (!existing) throw new Error("No group matches that invite code.");
    return { ...existing };
  }

  async leaveGroup(conversationId: string): Promise<void> {
    const state = await this.getState();
    this.findGroupOrThrow(state, conversationId);
    await this.persist({
      ...state,
      conversations: state.conversations.filter((item) => item.id !== conversationId),
    });
  }

  async listJoinRequests(_conversationId: string): Promise<ChatGroupMember[]> {
    return [];
  }

  async approveJoinRequest(_conversationId: string, _userId: string): Promise<void> {}

  async rejectJoinRequest(_conversationId: string, _userId: string): Promise<void> {}

  async removeGroupMember(conversationId: string, userId: string): Promise<void> {
    const state = await this.getState();
    const conversation = this.findGroupOrThrow(state, conversationId);
    const memberIds = (conversation.memberIds ?? []).filter((id) => id !== userId);
    await this.persist({
      ...state,
      conversations: state.conversations.map((item) =>
        item.id === conversationId
          ? { ...item, memberIds, memberCount: memberIds.length + 1 }
          : item,
      ),
    });
  }

  async setGroupMemberBan(
    conversationId: string,
    userId: string,
  ): Promise<void> {
    await this.removeGroupMember(conversationId, userId);
  }

  async setGroupMemberRole(_conversationId: string, _userId: string): Promise<void> {}

  async transferGroupOwnership(_conversationId: string, _userId: string): Promise<void> {}

  async updateGroupSettings(
    conversationId: string,
    input: GroupSettingsInput,
  ): Promise<ChatConversation> {
    const state = await this.getState();
    const conversation = this.findGroupOrThrow(state, conversationId);
    const updated: ChatConversation = {
      ...conversation,
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.description !== undefined ? { description: input.description ?? undefined } : {}),
      ...(input.category !== undefined ? { category: input.category ?? undefined } : {}),
      ...(input.isPublic !== undefined ? { isPublic: input.isPublic } : {}),
      ...(input.requiresApproval !== undefined
        ? { requiresApproval: input.requiresApproval }
        : {}),
    };
    await this.persist({
      ...state,
      conversations: state.conversations.map((item) =>
        item.id === conversationId ? updated : item,
      ),
    });
    return { ...updated };
  }

  async updateGroupAvatar(conversationId: string, imageUri: string): Promise<ChatConversation> {
    const state = await this.getState();
    const conversation = this.findGroupOrThrow(state, conversationId);
    const updated: ChatConversation = { ...conversation, avatarUrl: imageUri };
    await this.persist({
      ...state,
      conversations: state.conversations.map((item) =>
        item.id === conversationId ? updated : item,
      ),
    });
    return { ...updated };
  }

  async refreshGroup(
    conversationId: string,
  ): Promise<{ conversation: ChatConversation; members: ChatGroupMember[] }> {
    const state = await this.getState();
    const conversation = this.findGroupOrThrow(state, conversationId);
    const memberIds = conversation.memberIds ?? [];
    const members: ChatGroupMember[] = [
      {
        userId: DEMO_SELF_ID,
        name: "You",
        role: conversation.myRole ?? "OWNER",
        status: "ACTIVE",
        joinedAt: conversation.lastMessageAt,
        isOnline: true,
      },
      ...memberIds.map((id) => {
        const member = state.contacts.find((c) => c.id === id);
        return {
          userId: id,
          name: member?.name ?? "Eventis user",
          avatarUrl: member?.avatarUrl,
          role: "MEMBER" as const,
          status: "ACTIVE" as const,
          joinedAt: conversation.lastMessageAt,
          isOnline: member?.isOnline ?? false,
          lastSeenAt: member?.lastSeenAt ?? null,
        };
      }),
    ];
    return { conversation: { ...conversation }, members };
  }

  async sendMessage(
    conversationId: string,
    text: string,
    options?: SendMessageOptions,
  ) {
    const state = await this.getState();
    const conversation = state.conversations.find(
      (item) => item.id === conversationId,
    );
    if (!conversation) throw new Error("Conversation not found.");
    if (
      state.contacts.find((item) => item.id === conversation.contactId)?.blocked
    )
      throw new Error("Unblock this contact to send a message.");
    if (
      !text.trim() &&
      !options?.imageUri &&
      !options?.audioUri &&
      !options?.videoUri &&
      !options?.groupEvent
    )
      throw new Error("Enter a message.");

    const message: ChatMessage = {
      id: localId("message"),
      conversationId,
      text: text.trim(),
      sentAt: new Date().toISOString(),
      direction: "outgoing",
      status: "sent",
      ...options,
    };
    const conversations = state.conversations.map((item) =>
      item.id === conversationId
        ? {
            ...item,
            lastMessage: chatMessagePreview(message),
            lastMessageAt: message.sentAt,
            unreadCount: 0,
          }
        : item,
    );
    await this.persist({
      ...state,
      messages: [...state.messages, message],
      conversations,
    });
    return { ...message };
  }

  async logCall(
    conversationId: string,
    type: "VOICE" | "VIDEO",
    status: "MISSED" | "ENDED" | "REJECTED" | "CANCELLED",
    durationSec?: number,
  ): Promise<ChatMessage> {
    const text =
      status === "MISSED"
        ? type === "VIDEO"
          ? "Missed video call"
          : "Missed voice call"
        : type === "VIDEO"
          ? "Video call"
          : "Voice call";
    return this.sendMessage(conversationId, text, {
      callInfo: { type, status, durationSec },
    });
  }

  async createPoll(
    conversationId: string,
    question: string,
    options: string[],
  ): Promise<ChatMessage> {
    const state = await this.getState();
    const conversation = state.conversations.find(
      (item) => item.id === conversationId,
    );
    if (!conversation) throw new Error("Conversation not found.");
    const poll: ChatPoll = {
      id: localId("poll"),
      question: question.trim(),
      createdAt: new Date().toISOString(),
      options: options.map((text, position) => ({
        id: localId("poll-option"),
        text: text.trim(),
        position,
        voterIds: [],
      })),
      totalVotes: 0,
    };
    const message: ChatMessage = {
      id: localId("message"),
      conversationId,
      text: "",
      sentAt: new Date().toISOString(),
      direction: "outgoing",
      status: "sent",
      poll,
    };
    const conversations = state.conversations.map((item) =>
      item.id === conversationId
        ? {
            ...item,
            lastMessage: chatMessagePreview(message),
            lastMessageAt: message.sentAt,
            unreadCount: 0,
          }
        : item,
    );
    await this.persist({
      ...state,
      messages: [...state.messages, message],
      conversations,
    });
    return { ...message };
  }

  private applyPollVote(
    poll: ChatPoll,
    pollOptionId: string | null,
    userId: string,
  ): ChatPoll {
    const options = poll.options.map((option) => ({
      ...option,
      voterIds: option.voterIds
        .filter((id) => id !== userId)
        .concat(pollOptionId === option.id ? [userId] : []),
    }));
    return {
      ...poll,
      options,
      totalVotes: options.reduce((sum, option) => sum + option.voterIds.length, 0),
    };
  }

  async votePoll(messageId: string, pollOptionId: string): Promise<ChatMessage> {
    const state = await this.getState();
    const message = state.messages.find((item) => item.id === messageId);
    if (!message?.poll) throw new Error("This poll is no longer available.");
    if (!message.poll.options.some((option) => option.id === pollOptionId))
      throw new Error("That option does not belong to this poll.");
    const updated: ChatMessage = {
      ...message,
      poll: this.applyPollVote(message.poll, pollOptionId, DEMO_SELF_ID),
    };
    const messages = state.messages.map((item) =>
      item.id === messageId ? updated : item,
    );
    await this.persist({ ...state, messages });
    return { ...updated };
  }

  async retractPollVote(messageId: string): Promise<ChatMessage> {
    const state = await this.getState();
    const message = state.messages.find((item) => item.id === messageId);
    if (!message?.poll) throw new Error("This poll is no longer available.");
    const updated: ChatMessage = {
      ...message,
      poll: this.applyPollVote(message.poll, null, DEMO_SELF_ID),
    };
    const messages = state.messages.map((item) =>
      item.id === messageId ? updated : item,
    );
    await this.persist({ ...state, messages });
    return { ...updated };
  }

  async createList(
    conversationId: string,
    input: CreateChatListInput,
  ): Promise<ChatMessage> {
    const title = input.title.trim();
    if (title.length < 2) throw new Error("Enter a list title.");
    const mode = input.mode ?? "contribution";
    const isAttendance = mode === "attendance";
    if (!isAttendance) {
      if (input.selfAmount !== undefined && input.selfAmount < 0) {
        throw new Error("Contribution amount cannot be negative.");
      }
      if (
        input.initialMembers?.some(
          (m) => m.amount !== undefined && m.amount < 0,
        )
      ) {
        throw new Error("Member contribution amounts cannot be negative.");
      }
    }
    const creatorUserId = input.selfUserId || DEMO_SELF_ID;
    const shareUnit =
      mode === "ikibina" && input.ikibina?.amountPerMember
        ? Math.max(0, Math.round(input.ikibina.amountPerMember))
        : mode === "contribution" && input.suggestedAmount
          ? Math.max(0, Math.round(input.suggestedAmount))
          : 0;
    const initialEntries: Array<{
      id: string;
      name: string;
      avatarUrl?: string;
      amount?: number;
      shares?: number;
      status: "paid" | "pending" | "declined";
      userId?: string;
    }> = [];
    const seenUserIds = new Set<string>();

    if (input.includeSelf && input.selfName?.trim()) {
      seenUserIds.add(creatorUserId);
      const selfShares =
        mode === "ikibina"
          ? Math.max(1, Math.round(input.selfShares || 1))
          : mode === "contribution" && input.selfShares && input.selfShares > 0
            ? Math.max(1, Math.round(input.selfShares))
            : undefined;
      initialEntries.push({
        id: createListEntryId(),
        name: input.selfName.trim(),
        avatarUrl: input.selfAvatarUrl,
        amount: isAttendance
          ? undefined
          : selfShares && shareUnit > 0
            ? selfShares * shareUnit
            : mode === "ikibina"
              ? input.selfAmount && input.selfAmount > 0
                ? Math.round(input.selfAmount)
                : shareUnit
              : input.selfAmount && input.selfAmount > 0
                ? Math.round(input.selfAmount)
                : undefined,
        shares: selfShares,
        status: input.selfStatus || (isAttendance ? "paid" : "pending"),
        userId: creatorUserId,
      });
    }

    for (const member of input.initialMembers ?? []) {
      const cleanName = member.name?.trim();
      if (!cleanName) continue;
      if (member.userId && seenUserIds.has(member.userId)) continue;
      if (member.userId) seenUserIds.add(member.userId);
      const memberShares =
        mode === "ikibina"
          ? Math.max(1, Math.round(member.shares || 1))
          : mode === "contribution" && member.shares && member.shares > 0
            ? Math.max(1, Math.round(member.shares))
            : undefined;
      initialEntries.push({
        id: createListEntryId(),
        name: cleanName,
        avatarUrl: member.avatarUrl,
        amount: isAttendance
          ? undefined
          : memberShares && shareUnit > 0
            ? memberShares * shareUnit
            : mode === "ikibina"
              ? member.amount && member.amount > 0
                ? Math.round(member.amount)
                : shareUnit
              : member.amount && member.amount > 0
                ? Math.round(member.amount)
                : undefined,
        shares: memberShares,
        status: isAttendance ? "paid" : "pending",
        userId: member.userId,
      });
    }

    const encoded = encodeChatListMessage({
      id: createListId(),
      title,
      mode,
      description: input.description?.trim() || undefined,
      eventDate: isAttendance ? input.eventDate : undefined,
      attendanceLabels: isAttendance ? input.attendanceLabels : undefined,
      currency: isAttendance ? "" : (input.currency || "RWF").toUpperCase(),
      targetAmount:
        !isAttendance && input.targetAmount && input.targetAmount > 0
          ? Math.round(input.targetAmount)
          : undefined,
      suggestedAmount: isAttendance
        ? undefined
        : input.ikibina?.amountPerMember ??
          (input.suggestedAmount && input.suggestedAmount > 0
            ? Math.round(input.suggestedAmount)
            : undefined),
      createdById: creatorUserId,
      createdByName: input.selfName?.trim() || "You",
      treasurerIds: isAttendance ? undefined : input.treasurerIds,
      ikibina: isAttendance ? undefined : input.ikibina,
      paymentDetails: isAttendance ? undefined : input.paymentDetails,
      initialEntries,
    });
    return this.sendMessage(conversationId, encoded);
  }

  async upsertMyListEntry(
    conversationId: string,
    list: ResolvedChatList,
    input: UpsertChatListEntryInput,
  ): Promise<ChatMessage> {
    if (
      list.mode !== "attendance" &&
      input.amount !== undefined &&
      input.amount < 0
    ) {
      throw new Error("Contribution amount cannot be negative.");
    }
    const content = encodeChatListOp(
      {
        listId: list.id,
        op: "upsert",
        entryId: input.entryId || createListEntryId(),
        name: input.name?.trim() || input.actorName || "You",
        avatarUrl: input.avatarUrl,
        amount: input.amount,
        shares: input.shares,
        status: input.status,
        note: input.note,
        userId: input.userId,
        actorName: input.actorName || "You",
      },
      { listTitle: list.title, mode: list.mode, currency: list.currency },
    );
    return this.sendMessage(conversationId, content);
  }

  async updateListEntry(
    conversationId: string,
    list: ResolvedChatList,
    entry: ChatListEntry,
    patch: UpdateChatListEntryInput,
  ): Promise<ChatMessage> {
    if (
      list.mode !== "attendance" &&
      patch.amount !== undefined &&
      patch.amount < 0
    ) {
      throw new Error("Contribution amount cannot be negative.");
    }
    const content = encodeChatListOp(
      {
        listId: list.id,
        op:
          patch.name !== undefined ||
          patch.amount !== undefined ||
          patch.note !== undefined
            ? "upsert"
            : "status",
        entryId: entry.id,
        name: patch.name?.trim() || entry.name,
        avatarUrl: entry.avatarUrl,
        amount: patch.amount !== undefined ? patch.amount : entry.amount,
        status: patch.status ?? entry.status,
        note: patch.note !== undefined ? patch.note : entry.note,
        userId: entry.userId,
        actorName: patch.actorName || "You",
      },
      { listTitle: list.title, mode: list.mode, currency: list.currency },
    );
    return this.sendMessage(conversationId, content);
  }

  async removeListEntry(
    conversationId: string,
    list: ResolvedChatList,
    entry: ChatListEntry,
  ): Promise<ChatMessage> {
    const content = encodeChatListOp(
      {
        listId: list.id,
        op: "remove",
        entryId: entry.id,
        name: entry.name,
      },
      { listTitle: list.title, mode: list.mode, currency: list.currency },
    );
    return this.sendMessage(conversationId, content);
  }

  async updateListSettings(
    conversationId: string,
    list: ResolvedChatList,
    patch: UpdateChatListSettingsInput,
  ): Promise<ChatMessage> {
    const content = encodeChatListOp(
      {
        listId: list.id,
        op: "update_settings",
        entryId: "_settings",
        title: patch.title,
        description: patch.description,
        eventDate: patch.eventDate,
        attendanceLabels: patch.attendanceLabels,
        currency: patch.currency,
        ikibina: patch.ikibina,
        paymentDetails: patch.paymentDetails,
        treasurerIds: patch.treasurerIds,
        actorName: patch.actorName || "You",
      },
      { listTitle: patch.title || list.title, mode: list.mode, currency: patch.currency || list.currency },
    );
    return this.sendMessage(conversationId, content);
  }

  async submitIkibinaPayment(
    conversationId: string,
    list: ResolvedChatList,
    input: SubmitIkibinaPaymentInput,
  ): Promise<ChatMessage> {
    const amount = Math.round(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Enter a valid payment amount.");
    }
    const content = encodeChatListOp(
      {
        listId: list.id,
        op: "submit_payment",
        entryId: input.entryId,
        actorName: input.actorName || input.memberName,
        payment: {
          id: createPaymentId(),
          periodId: input.periodId,
          entryId: input.entryId,
          userId: input.userId,
          memberName: input.memberName,
          amount,
          status: "submitted",
          reference: input.reference?.trim() || undefined,
          proofNote: input.proofNote?.trim() || undefined,
          proofUrl: input.proofUrl?.trim() || undefined,
          submittedAt: new Date().toISOString(),
          submittedById: DEMO_SELF_ID,
          submittedByName: input.actorName || "You",
        },
      },
      { listTitle: list.title, mode: list.mode, currency: list.currency },
    );
    return this.sendMessage(conversationId, content);
  }

  async reviewIkibinaPayment(
    conversationId: string,
    list: ResolvedChatList,
    input: ReviewIkibinaPaymentInput,
  ): Promise<ChatMessage> {
    const content = encodeChatListOp(
      {
        listId: list.id,
        op: "review_payment",
        entryId: "_payment",
        paymentId: input.paymentId,
        paymentDecision: input.decision,
        rejectionReason: input.rejectionReason?.trim() || undefined,
        actorName: input.actorName || "You",
      },
      { listTitle: list.title, mode: list.mode, currency: list.currency },
    );
    return this.sendMessage(conversationId, content);
  }

  async openNextIkibinaPeriod(
    conversationId: string,
    list: ResolvedChatList,
    actorName?: string,
  ): Promise<ChatMessage> {
    const nextPeriod = createNextIkibinaPeriod(list);
    if (!nextPeriod) throw new Error("Contribution schedule is not configured.");
    const content = encodeChatListOp(
      {
        listId: list.id,
        op: "open_period",
        entryId: nextPeriod.id,
        period: nextPeriod,
        actorName: actorName || "You",
      },
      { listTitle: list.title, mode: list.mode, currency: list.currency },
    );
    return this.sendMessage(conversationId, content);
  }

  async setListTreasurer(
    conversationId: string,
    list: ResolvedChatList,
    userId: string,
    isTreasurer: boolean,
    actorName?: string,
  ): Promise<ChatMessage> {
    const content = encodeChatListOp(
      {
        listId: list.id,
        op: "set_treasurer",
        entryId: userId,
        treasurerUserId: userId,
        isTreasurer,
        actorName: actorName || "You",
      },
      { listTitle: list.title, mode: list.mode, currency: list.currency },
    );
    return this.sendMessage(conversationId, content);
  }

  private updatePreview(
    state: StoredChatState,
    conversationId: string,
  ): StoredChatState {
    const last = state.messages
      .filter((item) => item.conversationId === conversationId)
      .at(-1);
    return {
      ...state,
      conversations: state.conversations.map((item) =>
        item.id === conversationId
          ? {
              ...item,
              lastMessage: last
                ? chatMessagePreview(last)
                : "Start a conversation",
              lastMessageAt: last?.sentAt ?? item.lastMessageAt,
            }
          : item,
      ),
    };
  }

  async reactToMessage(conversationId: string, messageId: string, emoji: string | null) {
    const state = await this.getState();
    const message = state.messages.find(item => item.id === messageId && item.conversationId === conversationId);
    if (!message) throw new Error("Message unavailable.");
    const conversation = state.conversations.find(item => item.id === conversationId);
    if (state.contacts.find(item => item.id === conversation?.contactId)?.blocked) throw new Error("Unblock this contact to react.");
    const reactions = replaceReaction(message.reactions, DEMO_SELF_ID, emoji);
    await this.persist({ ...state, messages: state.messages.map(item => item.id === messageId ? { ...item, reactions } : item) });
    return reactions;
  }

  async editMessage(conversationId: string, messageId: string, text: string) {
    const state = await this.getState();
    const message = state.messages.find(
      (item) => item.id === messageId && item.conversationId === conversationId,
    );
    if (!message || message.direction !== "outgoing")
      throw new Error("Only your own messages can be edited.");
    if (!text.trim()) throw new Error("Enter a message.");
    const messages = state.messages.map((item) =>
      item.id === messageId
        ? { ...item, text: text.trim(), editedAt: new Date().toISOString() }
        : item,
    );
    await this.persist(
      this.updatePreview({ ...state, messages }, conversationId),
    );
  }

  async deleteMessage(conversationId: string, messageId: string) {
    const state = await this.getState();
    const messages = state.messages.filter(
      (item) =>
        !(item.id === messageId && item.conversationId === conversationId),
    );
    await this.persist(
      this.updatePreview({ ...state, messages }, conversationId),
    );
  }

  async clearConversation(conversationId: string, remove = false) {
    const state = await this.getState();
    const messages = state.messages.filter(
      (item) => item.conversationId !== conversationId,
    );
    const conversations = remove
      ? state.conversations.filter((item) => item.id !== conversationId)
      : state.conversations;
    await this.persist(
      this.updatePreview({ ...state, messages, conversations }, conversationId),
    );
  }

  async setMuted(conversationId: string, muted: boolean) {
    const state = await this.getState();
    await this.persist({
      ...state,
      conversations: state.conversations.map((item) =>
        item.id === conversationId ? { ...item, muted } : item,
      ),
    });
  }

  async setBlocked(contactId: string, blocked: boolean) {
    const state = await this.getState();
    await this.persist({
      ...state,
      contacts: state.contacts.map((item) =>
        item.id === contactId ? { ...item, blocked } : item,
      ),
    });
  }

  async reportContact(
    contactId: string,
    reason: string,
    messageId?: string,
  ): Promise<ChatReport> {
    const state = await this.getState();
    const report: ChatReport = {
      id: localId("report"),
      contactId,
      messageId,
      reason,
      createdAt: new Date().toISOString(),
      status: "saved_locally",
    };
    await this.persist({
      ...state,
      reports: [...(state.reports ?? []), report],
    });
    return report;
  }

  // Explicit demo control; a real implementation will use server message events.
  async simulateIncoming(conversationId: string) {
    const state = await this.getState();
    const conversation = state.conversations.find(
      (item) => item.id === conversationId,
    );
    if (!conversation) throw new Error("Conversation not found.");
    if (
      state.contacts.find((item) => item.id === conversation.contactId)?.blocked
    )
      throw new Error("This contact is blocked.");
    const message: ChatMessage = {
      id: localId("incoming"),
      conversationId,
      text: "That sounds great! Which Eventis event should we check out next?",
      sentAt: new Date().toISOString(),
      direction: "incoming",
      status: "read",
    };
    const messages = state.messages.map((item) =>
      item.conversationId === conversationId && item.direction === "outgoing"
        ? { ...item, status: "read" as const }
        : item,
    );
    const conversations = state.conversations.map((item) =>
      item.id === conversationId
        ? {
            ...item,
            lastMessage: message.text,
            lastMessageAt: message.sentAt,
            unreadCount: item.unreadCount + 1,
          }
        : item,
    );
    await this.persist({
      ...state,
      messages: [...messages, message],
      conversations,
    });
    return message;
  }

  async inviteContact(contactId: string) {
    const state = await this.getState();
    const contact = state.contacts.find((item) => item.id === contactId);
    if (!contact) throw new Error("Contact not found.");
    const updated = { ...contact, invited: true };
    const contacts = state.contacts.map((item) =>
      item.id === contactId ? updated : item,
    );
    await this.persist({ ...state, contacts });
    return { ...updated };
  }

  async updateContactName(contactId: string, name: string) {
    const state = await this.getState();
    const contact = state.contacts.find((item) => item.id === contactId);
    if (!contact) throw new Error("Contact not found.");
    const [firstName = "", ...rest] = name.trim().split(/\s+/);
    const updated = {
      ...contact,
      name: name.trim(),
      firstName,
      lastName: rest.join(" "),
    };
    const contacts = state.contacts.map((item) =>
      item.id === contactId ? updated : item,
    );
    await this.persist({ ...state, contacts });
    return { ...updated };
  }

  async updateContact(contactId: string, update: ChatContactUpdate) {
    const state = await this.getState();
    const contact = state.contacts.find((item) => item.id === contactId);
    if (!contact) throw new Error("Contact not found.");
    const firstName = update.firstName.trim();
    const lastName = update.lastName.trim();
    const phone = update.phone.trim();
    if (!firstName) throw new Error("Enter a first name.");
    if (!phone) throw new Error("Enter a phone number.");
    const updated: ChatContact = {
      ...contact,
      ...update,
      firstName,
      lastName,
      phone,
      name: [firstName, lastName].filter(Boolean).join(" "),
    };
    await this.persist({
      ...state,
      contacts: state.contacts.map((item) =>
        item.id === contactId ? updated : item,
      ),
    });
    return { ...updated };
  }

  async lookupPhone(phone: string): Promise<PhoneLookupResult> {
    const state = await this.getState();
    const normalized = normalizePhone(phone);
    const contact = state.contacts.find(
      (item) => normalizePhone(item.phone) === normalized,
    );
    if (!contact) return { kind: "not_found", phone };
    return contact.isEventisUser
      ? { kind: "eventis", contact: { ...contact } }
      : { kind: "invite", contact: { ...contact } };
  }

  async searchUsers(query: string, page = 1): Promise<ChatUserSearchPage> {
    const state = await this.getState();
    const term = query.trim().replace(/^@+/, "").toLowerCase();
    const matches = state.contacts.filter((contact) => contact.isEventisUser &&
      `${contact.username ?? ""} ${contact.name}`.toLowerCase().includes(term));
    const start = (page - 1) * 20;
    return { items: matches.slice(start, start + 20), page, hasMore: matches.length > start + 20 };
  }

  async markConversationRead(conversationId: string) {
    const state = await this.getState();
    const conversations = state.conversations.map((item) =>
      item.id === conversationId ? { ...item, unreadCount: 0 } : item,
    );
    await this.persist({ ...state, conversations });
  }

  async syncContacts(
    contacts: Array<{ name?: string; phoneNumber: string }>,
  ): Promise<ChatContact[]> {
    const state = await this.getState();
    const known = new Set(state.contacts.map((item) => normalizePhone(item.phone)));
    const added: ChatContact[] = [];
    for (const input of contacts) {
      const phone = input.phoneNumber.trim();
      const normalized = normalizePhone(phone);
      if (!normalized || known.has(normalized)) continue;
      const parts = (input.name ?? "").trim().split(/\s+/).filter(Boolean);
      const firstName = parts[0] ?? "Contact";
      const lastName = parts.slice(1).join(" ");
      added.push({
        id: localId("contact"),
        name: input.name?.trim() || phone,
        phone,
        avatarUrl: "",
        headline: "Saved in your contacts",
        isEventisUser: false,
        firstName,
        lastName,
        isInAddressBook: true,
      });
      known.add(normalized);
    }
    if (added.length)
      await this.persist({
        ...state,
        contacts: [...state.contacts, ...added],
      });
    return added.map((contact) => ({ ...contact }));
  }

  async acceptInvitation(): Promise<ChatConversation> {
    throw new Error(
      "Invitations can only be accepted with a signed-in Eventis account.",
    );
  }
}

// Serialize local operations so concurrent actions cannot overwrite each other's snapshots.
// A real service keeps this same interface and supplies server transactions/events instead.
export function serializeChatService(service: ChatService, independentReads: (keyof ChatService)[] = []): ChatService {
  let queue: Promise<unknown> = Promise.resolve();
  return new Proxy(service, {
    get(target, property) {
      const method = Reflect.get(target, property);
      if (typeof method !== "function") return method;
      if (independentReads.includes(property as keyof ChatService)) return method.bind(target);
      return (...args: unknown[]) => {
        const task = queue.then(() => method.apply(target, args));
        queue = task.catch(() => {});
        return task;
      };
    },
  });
}

export const chatService: ChatService = serializeChatService(
  new MockChatService(),
);
