import { isViewOnceContent, stripViewOnceTag } from "@/utils/viewOnce";
import type { MessageReaction } from "@/utils/messageReactions";
import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";

import { ApiError, API_BASE, api, getToken, refreshSession } from "@/utils/apiClient";
import {
  createListEntryId,
  createListId,
  createNextIkibinaPeriod,
  createPaymentId,
  encodeChatListMessage,
  encodeChatListOp,
  mapApiChatList,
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
import {
  encodeCallLogContent,
  encodeGroupEventContent,
  encodeStoryReplyContent,
  parseRichMessageContent,
  stripRichMessageTags,
} from "@/utils/chatRichMessages";
import { stripGroupCallTag } from "@/utils/groupCallInvite";
import { extractSharedEventId } from "@/utils/shareEvent";

import type {
  ChatContact,
  ChatContactUpdate,
  ChatConversation,
  ChatGroupMember,
  ChatGroupSummary,
  ChatMessage,
  ChatReport,
  ChatUserSearchPage,
  ChatService,
  ChatSnapshot,
  GroupMemberRole,
  GroupSearchInput,
  GroupSettingsInput,
  PhoneLookupResult,
} from "./chatService";

interface ApiProfile {
  id: string;
  displayName: string | null;
  firstName: string | null;
  lastName: string | null;
  avatarUrl: string | null;
}

interface ApiParticipant {
  userId: string;
  role: string;
  status: string;
  joinedAt: string;
  lastReadAt?: string | null;
  isOnline?: boolean;
  lastSeenAt?: string | null;
  isArchived: boolean;
  isMuted: boolean;
  hiddenAt: string | null;
  profile: ApiProfile | null;
}

interface ApiAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  downloadPath: string;
}

interface ApiReceipt {
  participantId: string;
  userId?: string | null;
  name?: string | null;
  avatarUrl?: string | null;
  status: string;
  deliveredAt?: string | null;
  readAt?: string | null;
}

interface ApiPollOption {
  id: string;
  text: string;
  position: number;
  voterIds: string[];
}

interface ApiPoll {
  id: string;
  question: string;
  createdAt: string;
  options: ApiPollOption[];
  totalVotes: number;
}

interface ApiMessage {
  storyReply?: ChatMessage["storyReply"] | null;
  reactions?: MessageReaction[];
  id: string;
  conversationId: string;
  senderId: string;
  type: string;
  content: string | null;
  replyToId: string | null;
  forwardedFromId: string | null;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  attachments: ApiAttachment[];
  receipts: ApiReceipt[];
  poll: ApiPoll | null;
  list?: ApiChatListPayload | null;
}

interface ApiConversation {
  id: string;
  type: string;
  service: string;
  title: string | null;
  description: string | null;
  category: string | null;
  isPublic: boolean;
  requiresApproval: boolean;
  avatarUrl: string | null;
  inviteCode: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  unreadCount: number;
  lastMessage: ApiMessage | null;
  participants: ApiParticipant[];
}

interface ApiAlias {
  phone: string;
  contactUserId: string | null;
  firstName: string;
  lastName: string | null;
  updatedAt: string;
}

interface ApiContact {
  name: string | null;
  phoneNumber: string;
  isRegistered: boolean;
  userId: string | null;
  action: "MESSAGE" | "INVITE" | "INVALID";
  profile: ApiProfile | null;
}

interface ApiInvitation {
  id: string;
  phoneNumber: string;
  status: string;
  expiresAt: string;
  createdAt: string;
  shareUrl: string;
}

interface ConversationPage {
  items: ApiConversation[];
  page: number;
  limit: number;
  total: number;
}

interface ApiDiscoverableUser {
  id: string;
  username: string | null;
  displayName: string | null;
  firstName: string | null;
  lastName: string | null;
  avatarUrl: string | null;
}

const FALLBACK_AVATAR = "";

export function resolveAvatarUrl(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed) || /^(file|content|blob|data):/i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith("/")) {
    return `${API_BASE}${trimmed}`;
  }
  return `${API_BASE}/${trimmed}`;
}

export function extractAvatarFromProfile(profile: any): string {
  if (!profile || typeof profile !== "object") return "";
  const raw =
    profile.avatarUrl ??
    profile.avatar_url ??
    profile.avatar ??
    profile.photoUrl ??
    profile.photo_url ??
    profile.photo ??
    profile.profileImageUrl ??
    profile.profile_image_url ??
    profile.profileImage ??
    profile.image ??
    profile.imageUrl ??
    profile.image_url;
  return resolveAvatarUrl(raw);
}

function normalizePhone(phone: string) {
  return phone.replace(/\D/g, "");
}

function displayName(profile: ApiProfile | null, fallback: string) {
  const name = profile?.displayName?.trim();
  if (name) return name;
  const full = [profile?.firstName, profile?.lastName]
    .filter((part): part is string => Boolean(part && part.trim()))
    .join(" ");
  return full || fallback;
}

function messagePreview(message: ApiMessage | null, currentUserId?: string) {
  if (!message) return "Start a conversation";
  if (message.deletedAt) return "This message was deleted";
  if (isViewOnceContent(message.content)) return "① Photo";
  if (message.content?.trim()) {
    const cleaned = stripViewOnceTag(
      stripRichMessageTags(stripGroupCallTag(message.content), {
        currentUserId,
        isOutgoing: Boolean(currentUserId && message.senderId === currentUserId),
      }),
    );
    if (extractSharedEventId(cleaned)) return "📅 Shared an event";
    return cleaned || "Message";
  }
  if (message.type === "POLL") return `📊 ${message.poll?.question ?? "Poll"}`;
  if (message.type === "LIST") return `📋 ${message.list?.title ?? "Contribution list"}`;
  if (message.type === "IMAGE") return "Photo";
  if (message.type === "VOICE") return "Voice message";
  if (message.attachments.some((item) => item.mimeType.startsWith("video/")))
    return "Video";
  if (message.type === "FILE") return "Attachment";
  return "Message";
}

function extensionOf(uri: string) {
  return /\.([a-z0-9]{1,8})(?:[?#]|$)/i.exec(uri)?.[1]?.toLowerCase();
}

function inferMimeType(uri: string, fallback: string) {
  const extension = extensionOf(uri);
  if (extension === "mp4" || extension === "mov" || extension === "m4v")
    return "video/mp4";
  if (extension === "m4a" || extension === "aac") return "audio/mp4";
  if (extension === "mp3") return "audio/mpeg";
  if (extension === "wav") return "audio/wav";
  if (extension === "png") return "image/png";
  if (extension === "webp") return "image/webp";
  if (extension === "heic" || extension === "heif") return "image/heic";
  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (extension === "pdf") return "application/pdf";
  if (extension === "doc") return "application/msword";
  if (extension === "docx")
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (extension === "xls") return "application/vnd.ms-excel";
  if (extension === "xlsx")
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (extension === "ppt") return "application/vnd.ms-powerpoint";
  if (extension === "pptx")
    return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  if (extension === "txt") return "text/plain";
  if (extension === "csv") return "text/csv";
  if (extension === "zip") return "application/zip";
  return fallback;
}

async function appendChatFile(
  form: FormData,
  uri: string,
  name: string,
  type: string,
) {
  if (Platform.OS === "web") {
    const response = await fetch(uri);
    if (!response.ok) throw new Error("This attachment could not be opened.");
    const blob = await response.blob();
    const actualType = blob.type || type;
    form.append("file", blob, name);
    return;
  }

  const isImage =
    type.toLowerCase().startsWith("image/") ||
    /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp)$/i.test(name);

  let bytes: Uint8Array | null = null;
  try {
    const file = new File(uri);
    const read = await file.bytes();
    if (read && read.length > 0) bytes = read;
  } catch {
    try {
      const response = await fetch(uri);
      if (response.ok) {
        const buf = await response.arrayBuffer();
        if (buf.byteLength > 0) bytes = new Uint8Array(buf);
      }
    } catch {
      // Handled below via image normalization or fallback.
    }
  }

  let resolvedType = type.toLowerCase() === "image/jpg" ? "image/jpeg" : type;
  let resolvedName = name;

  if (isImage) {
    // Detect real image format from magic bytes (prevents PNG screenshots failing JPEG validation)
    if (bytes && bytes.length >= 12) {
      if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        resolvedType = "image/jpeg";
      } else if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
        resolvedType = "image/png";
      } else if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45) {
        resolvedType = "image/webp";
      } else if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
        resolvedType = "image/heic";
      }
    }

    // Chat backend allows jpeg/png/webp up to 15 MB — convert HEIC/unreadable/oversized photos to crisp JPEG
    const needsJpeg =
      !bytes ||
      bytes.length > 4.5 * 1024 * 1024 ||
      !["image/jpeg", "image/png", "image/webp"].includes(resolvedType.toLowerCase());

    if (needsJpeg) {
      try {
        const mod = await import("expo-image-manipulator");
        const ctx = mod.ImageManipulator.manipulate(uri);
        try {
          ctx.resize({ width: 1600 });
          const rendered = await ctx.renderAsync();
          try {
            const saved = await rendered.saveAsync({
              format: mod.SaveFormat.JPEG,
              compress: 0.84,
            });
            const savedFile = new File(saved.uri);
            const savedBytes = await savedFile.bytes();
            if (savedBytes && savedBytes.length > 0) {
              bytes = savedBytes;
              resolvedType = "image/jpeg";
            }
          } finally {
            rendered.release?.();
          }
        } finally {
          ctx.release?.();
        }
      } catch {
        // Keep original bytes if manipulator is unavailable (e.g. test VM).
      }
    }

    const extMap: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
    };
    const desiredExt = extMap[resolvedType.toLowerCase()];
    if (desiredExt) {
      resolvedName = `${resolvedName.replace(/\.[a-z0-9]+$/i, "")}.${desiredExt}`;
    }
  }

  if (bytes) {
    const finalBytes = bytes;
    form.append(
      "file",
      {
        name: resolvedName,
        type: resolvedType,
        bytes: () => finalBytes,
      } as unknown as Blob,
    );
    return;
  }

  const file = new File(uri);
  form.append(
    "file",
    {
      name: resolvedName,
      type: resolvedType,
      bytes: () => file.bytes(),
    } as unknown as Blob,
  );
}

function aliasContact(alias: ApiAlias): ChatContact {
  const name =
    [alias.firstName, alias.lastName].filter(Boolean).join(" ") || alias.phone;
  return {
    id: alias.contactUserId ?? `phone:${alias.phone}`,
    name,
    phone: alias.phone,
    avatarUrl: FALLBACK_AVATAR,
    headline: alias.contactUserId
      ? "On Eventis"
      : "Saved in your contacts",
    isEventisUser: Boolean(alias.contactUserId),
    firstName: alias.firstName,
    lastName: alias.lastName ?? "",
    isInAddressBook: true,
  };
}

export class ApiChatService implements ChatService {
  private readonly aliases = new Map<string, ApiAlias>();
  private readonly aliasByUserId = new Map<string, ApiAlias>();
  private readonly contacts = new Map<string, ChatContact>();
  private readonly messageCache = new Map<string, ApiMessage>();
  private readonly invitedPhones = new Set<string>();
  private readonly blockedIds = new Set<string>();
  private readonly attachmentDownloads = new Map<string, Promise<string>>();
  private readonly webAttachmentUrls = new Map<string, string>();
  private readonly userSearchCache = new Map<string, { result: ChatUserSearchPage; ts: number }>();
  private readonly userSearchInFlight = new Map<string, Promise<ChatUserSearchPage>>();
  private static readonly USER_SEARCH_CACHE_MS = 60_000;
  private selfId = "";
  private directoryLoadedAt = 0;

  constructor(private readonly getSelfId: () => string) {}

  private currentUserId(): string {
    if (!this.selfId) this.selfId = this.getSelfId();
    return this.selfId;
  }

  async load(reuseDirectory = false): Promise<ChatSnapshot> {
    if (reuseDirectory && Date.now() - this.directoryLoadedAt < 120_000) {
      return this.mapInbox(await this.fetchConversations());
    }
    const [aliases, invitations, blocks, conversations] = await Promise.all([
      api
        .get<{ items: ApiAlias[] }>("/api/v1/chat/contacts/aliases")
        .catch(() => ({ items: [] as ApiAlias[] })),
      api.get<ApiInvitation[]>("/api/v1/chat/invitations").catch(() => []),
      api
        .get<{ userIds: string[] }>("/api/v1/chat/blocks")
        .catch(() => ({ userIds: [] as string[] })),
      this.fetchConversations(),
    ]);
    this.directoryLoadedAt = Date.now();
    this.aliases.clear();
    this.aliasByUserId.clear();
    this.contacts.clear();
    this.blockedIds.clear();
    this.invitedPhones.clear();
    for (const invitation of invitations) {
      if (invitation.status === "PENDING") {
        this.invitedPhones.add(normalizePhone(invitation.phoneNumber));
      }
    }
    for (const blockedId of blocks.userIds) this.blockedIds.add(blockedId);
    for (const alias of aliases.items) {
      if (alias.contactUserId && alias.contactUserId === this.currentUserId()) {
        continue;
      }
      const contact = aliasContact(alias);
      if (this.invitedPhones.has(normalizePhone(alias.phone))) {
        contact.invited = true;
      }
      if (this.blockedIds.has(contact.id)) contact.blocked = true;
      this.aliases.set(contact.id, alias);
      if (alias.contactUserId) this.aliasByUserId.set(alias.contactUserId, alias);
      this.contacts.set(contact.id, contact);
    }

    return this.mapInbox(conversations);
  }

  private mapInbox(conversations: ApiConversation[]): ChatSnapshot {
    const selfId = this.currentUserId();
    const mapped = conversations
      .filter((conversation) => {
        if (conversation.type === "GROUP") return true;
        if (!selfId) return true;
        // Hide accidental self-only direct conversations from the chat list
        return conversation.participants.some((p) => p.userId !== selfId);
      })
      .map((conversation) => this.mapConversation(conversation));
    mapped.sort(
      (first, second) =>
        Date.parse(second.lastMessageAt) - Date.parse(first.lastMessageAt),
    );
    return {
      contacts: [...this.contacts.values()],
      conversations: mapped,
      messages: [],
    };
  }

  async getMessages(conversationId: string, deferAttachments = false): Promise<ChatMessage[]> {
    const result = await api.get<{ items: ApiMessage[] }>(
      `/api/v1/chat/conversations/${conversationId}/messages?limit=100`,
    );
    const ascending = [...result.items];
    for (const message of ascending) {
      this.messageCache.set(message.id, message);
    }
    return Promise.all(
      ascending.map((message) =>
        this.mapMessage(message, undefined, deferAttachments),
      ),
    );
  }

  getCachedContact(contactId: string): ChatContact | undefined {
    return this.contacts.get(contactId);
  }

  async startConversation(contactId: string): Promise<ChatConversation> {
    if (contactId.startsWith("phone:") || contactId.startsWith("group:")) {
      throw new Error(
        "This person needs to join Eventis before you can message them.",
      );
    }
    const conversation = await api.post<ApiConversation>(
      "/api/v1/chat/conversations",
      { userIds: [contactId], service: "EVENTIS" },
    );
    return this.mapConversation(conversation);
  }

  async createGroup(
    title: string,
    memberContactIds: string[],
    settings?: GroupSettingsInput,
  ): Promise<ChatConversation> {
    const groupName = title.trim() || "Eventis Group";
    const selfId = this.currentUserId();
    const userIds = memberContactIds.filter(
      (id) => !id.startsWith("phone:") && !id.startsWith("group:") && id !== selfId,
    );

    if (memberContactIds.length > 0 && userIds.length === 0) {
      throw new Error("Selected contacts are not registered on Eventis yet.");
    }

    try {
      const result = await api.post<ApiConversation>("/api/v1/chat/conversations", {
        type: "GROUP",
        isGroup: true,
        title: groupName,
        userIds,
        participantIds: userIds,
        service: "EVENTIS",
        ...(settings?.description !== undefined ? { description: settings.description } : {}),
        ...(settings?.category !== undefined ? { category: settings.category } : {}),
        ...(settings?.isPublic !== undefined ? { isPublic: settings.isPublic } : {}),
        ...(settings?.requiresApproval !== undefined
          ? { requiresApproval: settings.requiresApproval }
          : {}),
      });
      return this.mapConversation(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.toLowerCase().includes("too_small") ||
        msg.toLowerCase().includes("too small") ||
        msg.toLowerCase().includes("must contain at least")
      ) {
        if (msg.toLowerCase().includes("title") || msg.toLowerCase().includes("string") || msg.toLowerCase().includes("character")) {
          throw new Error("Group name must be at least 3 characters.");
        }
      }
      throw err;
    }
  }

  async addMembersToGroup(conversationId: string, contactIds: string[]): Promise<ChatConversation> {
    const selfId = this.currentUserId();
    const userIds = contactIds.filter(
      (id) => !id.startsWith("phone:") && !id.startsWith("group:") && id !== selfId,
    );
    if (userIds.length === 0) {
      throw new Error("Select at least one Eventis user to add to the group.");
    }
    const result = await api.post<ApiConversation>(
      `/api/v1/chat/conversations/${conversationId}/participants`,
      { userIds },
    );
    return this.mapConversation(result);
  }

  async searchGroups(
    input: GroupSearchInput,
  ): Promise<{ items: ChatGroupSummary[]; total: number }> {
    const query = new URLSearchParams({
      page: String(input.page ?? 1),
      limit: String(input.limit ?? 20),
    });
    if (input.query) query.set("query", input.query);
    if (input.category) query.set("category", input.category);
    const result = await api.get<{
      items: {
        id: string;
        title: string | null;
        description: string | null;
        category: string | null;
        isPublic: boolean;
        requiresApproval: boolean;
        avatarUrl: string | null;
        createdAt: string;
        memberCount: number;
        isMember: boolean;
        hasPendingRequest: boolean;
      }[];
      total: number;
    }>(`/api/v1/chat/groups/search?${query}`);
    return {
      items: result.items.map((item) => ({
        id: item.id,
        title: item.title?.trim() || "Group chat",
        description: item.description ?? undefined,
        category: item.category ?? undefined,
        isPublic: item.isPublic,
        requiresApproval: item.requiresApproval,
        avatarUrl: item.avatarUrl ?? undefined,
        memberCount: item.memberCount,
        isMember: item.isMember,
        hasPendingRequest: item.hasPendingRequest,
      })),
      total: result.total,
    };
  }

  async joinGroupById(groupId: string): Promise<ChatConversation> {
    const result = await api.post<ApiConversation>(
      `/api/v1/chat/conversations/${groupId}/join`,
      {},
    );
    return this.mapConversation(result);
  }

  async joinGroupByInviteCode(inviteCode: string): Promise<ChatConversation> {
    const result = await api.post<ApiConversation>("/api/v1/chat/groups/join-by-code", {
      inviteCode: inviteCode.trim(),
    });
    return this.mapConversation(result);
  }

  async leaveGroup(conversationId: string): Promise<void> {
    await api.post(`/api/v1/chat/conversations/${conversationId}/leave`, {});
  }

  async listJoinRequests(conversationId: string): Promise<ChatGroupMember[]> {
    const rows = await api.get<
      { userId: string; requestedAt: string; profile: ApiProfile | null }[]
    >(`/api/v1/chat/conversations/${conversationId}/requests`);
    return rows.map((row) => ({
      userId: row.userId,
      name: displayName(row.profile, "Eventis user"),
      avatarUrl: row.profile?.avatarUrl ?? undefined,
      role: "MEMBER",
      status: "PENDING_APPROVAL",
      joinedAt: row.requestedAt,
    }));
  }

  async approveJoinRequest(conversationId: string, userId: string): Promise<void> {
    await api.post(
      `/api/v1/chat/conversations/${conversationId}/requests/${userId}/approve`,
      {},
    );
  }

  async rejectJoinRequest(conversationId: string, userId: string): Promise<void> {
    await api.post(
      `/api/v1/chat/conversations/${conversationId}/requests/${userId}/reject`,
      {},
    );
  }

  async removeGroupMember(conversationId: string, userId: string): Promise<void> {
    await api.delete(`/api/v1/chat/conversations/${conversationId}/participants/${userId}`);
  }

  async setGroupMemberBan(
    conversationId: string,
    userId: string,
    banned: boolean,
  ): Promise<void> {
    await api.post(
      `/api/v1/chat/conversations/${conversationId}/participants/${userId}/${banned ? "ban" : "unban"}`,
      {},
    );
  }

  async setGroupMemberRole(
    conversationId: string,
    userId: string,
    role: Extract<GroupMemberRole, "ADMIN" | "MEMBER">,
  ): Promise<void> {
    await api.patch(
      `/api/v1/chat/conversations/${conversationId}/participants/${userId}/role`,
      { role },
    );
  }

  async transferGroupOwnership(conversationId: string, userId: string): Promise<void> {
    await api.post(`/api/v1/chat/conversations/${conversationId}/transfer-ownership`, {
      userId,
    });
  }

  async updateGroupSettings(
    conversationId: string,
    input: GroupSettingsInput,
  ): Promise<ChatConversation> {
    const result = await api.patch<ApiConversation>(
      `/api/v1/chat/conversations/${conversationId}/group`,
      input,
    );
    return this.mapConversation(result);
  }

  async updateGroupAvatar(conversationId: string, imageUri: string): Promise<ChatConversation> {
    const form = new FormData();
    await appendChatFile(form, imageUri, `avatar-${Date.now()}.jpg`, inferMimeType(imageUri, "image/jpeg"));
    const result = await api.postForm<ApiConversation>(
      `/api/v1/chat/conversations/${conversationId}/group/avatar`,
      form,
    );
    return this.mapConversation(result);
  }

  async refreshGroup(
    conversationId: string,
  ): Promise<{ conversation: ChatConversation; members: ChatGroupMember[] }> {
    const result = await api.get<ApiConversation>(
      `/api/v1/chat/conversations/${conversationId}`,
    );
    const members = result.participants
      .filter((participant) => participant.status !== "REMOVED" && participant.status !== "LEFT")
      .map((participant) => {
        const pProfile = participant.profile || (participant as any).user;
        const avatarUrl =
          extractAvatarFromProfile(pProfile) ||
          extractAvatarFromProfile(participant) ||
          undefined;
        const lastSeenAt = this.pickLatestIso(
          participant.lastSeenAt,
          participant.lastReadAt,
          participant.isOnline ? new Date().toISOString() : null,
        );
        return {
          userId: participant.userId,
          name: displayName(pProfile, "Eventis user"),
          avatarUrl,
          role: participant.role as GroupMemberRole,
          status: participant.status as ChatGroupMember["status"],
          joinedAt: participant.joinedAt,
          isOnline: participant.isOnline ?? false,
          lastSeenAt,
        };
      });
    return { conversation: this.mapConversation(result), members };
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

  async sendMessage(
    conversationId: string,
    text: string,
    options?: Parameters<ChatService["sendMessage"]>[2],
  ): Promise<ChatMessage> {
    const clientMessageId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const mediaUri =
      options?.videoUri ?? options?.imageUri ?? options?.audioUri ?? options?.fileUri;
    if (mediaUri) {
      const fallbackType = options?.videoUri
        ? "video/mp4"
        : options?.imageUri
          ? "image/jpeg"
          : options?.audioUri
            ? "audio/mp4"
            : "application/octet-stream";
      const type =
        options?.attachmentMimeType ??
        inferMimeType(options?.attachmentName || mediaUri, fallbackType);
      const extension = extensionOf(options?.attachmentName || mediaUri);
      const defaultPrefix = options?.videoUri
        ? "video"
        : options?.imageUri
          ? "photo"
          : options?.audioUri
            ? "voice"
            : "document";
      const defaultExt = options?.videoUri
        ? "mp4"
        : options?.imageUri
          ? "jpg"
          : options?.audioUri
            ? "m4a"
            : "pdf";
      const name =
        options?.attachmentName ??
        `${defaultPrefix}-${Date.now()}.${extension ?? defaultExt}`;
      const form = new FormData();
      await appendChatFile(form, mediaUri, name, type);
      if (text.trim()) form.append("content", text.trim());
      if (options?.replyTo) form.append("replyToId", options.replyTo.id);
      const durationMs = options?.videoDurationMs ?? options?.audioDurationMs;
      if (durationMs !== undefined) form.append("durationMs", String(durationMs));
      if (options?.attachmentWidth !== undefined)
        form.append("width", String(options.attachmentWidth));
      if (options?.attachmentHeight !== undefined)
        form.append("height", String(options.attachmentHeight));
      form.append("clientMessageId", clientMessageId);
      const message = await api.postForm<ApiMessage>(
        `/api/v1/chat/conversations/${conversationId}/messages/attachments`,
        form,
      );
      this.messageCache.set(message.id, message);
      return this.mapMessage(message, mediaUri);
    }
    let wireContent = text.trim();
    if (options?.groupEvent) {
      wireContent = encodeGroupEventContent(options.groupEvent);
    } else if (options?.storyReply) {
      wireContent = encodeStoryReplyContent(wireContent, {
        storyId: options.storyReply.storyId || "story",
        mediaUrl: options.storyReply.mediaUrl,
        mediaType: options.storyReply.mediaType ?? "image",
        ownerName: options.storyReply.ownerName || "Story",
        storyText: options.storyReply.storyText,
        reaction: options.storyReply.reaction,
        expiresAt: options.storyReply.expiresAt,
      });
    } else if (options?.callInfo) {
      wireContent = encodeCallLogContent(options.callInfo);
    }
    if (!wireContent) throw new Error("Enter a message.");
    const message = await api.post<ApiMessage>(
      `/api/v1/chat/conversations/${conversationId}/messages`,
      {
        content: wireContent,
        ...(options?.storyReply ? { storyReply: options.storyReply } : {}),
        ...(options?.replyTo ? { replyToId: options.replyTo.id } : {}),
        clientMessageId,
      },
    );
    this.messageCache.set(message.id, message);
    return this.mapMessage(message);
  }

  async createPoll(
    conversationId: string,
    question: string,
    options: string[],
  ): Promise<ChatMessage> {
    const message = await api.post<ApiMessage>(
      `/api/v1/chat/conversations/${conversationId}/messages/poll`,
      { question, options },
    );
    this.messageCache.set(message.id, message);
    return this.mapMessage(message);
  }

  private pollIdFor(messageId: string): string {
    const pollId = this.messageCache.get(messageId)?.poll?.id;
    if (!pollId) throw new Error("This poll is no longer available.");
    return pollId;
  }

  async votePoll(messageId: string, pollOptionId: string): Promise<ChatMessage> {
    const message = await api.post<ApiMessage>(
      `/api/v1/chat/polls/${this.pollIdFor(messageId)}/vote`,
      { pollOptionId },
    );
    this.messageCache.set(message.id, message);
    return this.mapMessage(message);
  }

  async retractPollVote(messageId: string): Promise<ChatMessage> {
    const message = await api.delete<ApiMessage>(
      `/api/v1/chat/polls/${this.pollIdFor(messageId)}/vote`,
    );
    this.messageCache.set(message.id, message);
    return this.mapMessage(message);
  }

  private isListEndpointUnavailable(error: unknown): boolean {
    if (error instanceof ApiError && [404, 405, 501].includes(error.status)) {
      return true;
    }
    const msg = error instanceof Error ? error.message : String(error ?? "");
    return /cannot (post|put|patch|delete) \/api\/v\d+\/chat\/|temporarily unavailable|not found/i.test(
      msg,
    );
  }

  private toApiEntryStatus(status?: string): "PAID" | "PENDING" | "DECLINED" {
    if (status === "paid") return "PAID";
    if (status === "declined") return "DECLINED";
    return "PENDING";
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
      if (input.targetAmount !== undefined && input.targetAmount < 0) {
        throw new Error("Target amount cannot be negative.");
      }
      if (
        input.ikibina?.amountPerMember !== undefined &&
        input.ikibina.amountPerMember <= 0
      ) {
        throw new Error("Amount per share must be greater than zero.");
      }
      if (
        input.initialMembers?.some(
          (m) => m.amount !== undefined && m.amount < 0,
        )
      ) {
        throw new Error("Member contribution amounts cannot be negative.");
      }
    }
    const currency = (input.currency || "RWF").toUpperCase();
    const targetAmount =
      !isAttendance && input.targetAmount && input.targetAmount > 0
        ? Math.round(input.targetAmount)
        : undefined;
    const selfAmount =
      !isAttendance && input.selfAmount && input.selfAmount > 0
        ? Math.round(input.selfAmount)
        : undefined;
    const selfStatus = this.toApiEntryStatus(
      input.selfStatus || (isAttendance ? "paid" : "pending"),
    );

    // If the backend only supports legacy Contribution lists (without Attendance / Group Savings / Payment Info / pre-selected members),
    // gracefully fall back to the structured CRDT message format so Attendance NEVER turns into a money list.
    const needsExtendedListSupport =
      mode === "attendance" ||
      mode === "ikibina" ||
      Boolean(input.paymentDetails) ||
      Boolean(input.initialMembers?.length) ||
      Boolean(input.selfShares);

    if (!needsExtendedListSupport) {
      try {
        const message = await api.post<ApiMessage>(
          `/api/v1/chat/conversations/${conversationId}/messages/list`,
          {
            title,
            mode,
            category: mode,
            ...(input.description?.trim()
              ? { description: input.description.trim() }
              : {}),
            currency,
            ...(targetAmount !== undefined ? { targetAmount } : {}),
            includeSelf: Boolean(input.includeSelf),
            ...(input.includeSelf && selfAmount !== undefined ? { selfAmount } : {}),
            ...(input.includeSelf ? { selfStatus } : {}),
          },
        );
        this.messageCache.set(message.id, message);
        return this.mapMessage(message);
      } catch (error) {
        if (!this.isListEndpointUnavailable(error)) throw error;
      }
    }

    const creatorUserId = input.selfUserId || this.currentUserId();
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
      if (creatorUserId) seenUserIds.add(creatorUserId);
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
              ? selfAmount ?? shareUnit
              : selfAmount,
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
      currency: isAttendance ? "" : currency,
      targetAmount,
      suggestedAmount: isAttendance
        ? undefined
        : input.ikibina?.amountPerMember ?? input.suggestedAmount,
      createdById: creatorUserId,
      createdByName: input.selfName?.trim() || undefined,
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
    const isAttendance = list.mode === "attendance";
    if (!isAttendance && input.amount !== undefined && input.amount < 0) {
      throw new Error("Contribution amount cannot be negative.");
    }
    const safeAmount = isAttendance ? undefined : input.amount;
    const isSelf = !input.userId || input.userId === this.currentUserId();
    if (list.source === "api") {
      try {
        const body = {
          ...(safeAmount !== undefined ? { amount: Math.round(safeAmount) } : {}),
          status: this.toApiEntryStatus(input.status),
          ...(input.note !== undefined ? { note: input.note.trim() || null } : {}),
          ...(input.name?.trim() ? { displayName: input.name.trim() } : {}),
          ...(input.userId ? { userId: input.userId } : {}),
        };
        const existingEntry = input.entryId
          ? list.entries.some((e) => e.id === input.entryId)
          : false;
        const message =
          !isSelf && existingEntry && input.entryId
            ? await api.patch<ApiMessage>(
                `/api/v1/chat/lists/${list.id}/entries/${input.entryId}`,
                body,
              )
            : !isSelf
              ? await api.post<ApiMessage>(
                  `/api/v1/chat/lists/${list.id}/entries`,
                  body,
                )
              : await api.put<ApiMessage>(
                  `/api/v1/chat/lists/${list.id}/entries/me`,
                  body,
                );
        this.messageCache.set(message.id, message);
        return this.mapMessage(message);
      } catch (error) {
        if (!this.isListEndpointUnavailable(error)) throw error;
      }
    }

    const content = encodeChatListOp(
      {
        listId: list.id,
        op: "upsert",
        entryId: input.entryId || createListEntryId(),
        name: input.name?.trim() || input.actorName || "Member",
        avatarUrl: input.avatarUrl,
        amount: safeAmount,
        shares: isAttendance ? undefined : input.shares,
        status: input.status,
        note: input.note,
        userId: input.userId,
        actorName: input.actorName,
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
    if (list.source === "api") {
      try {
        const message = await api.patch<ApiMessage>(
          `/api/v1/chat/lists/${list.id}/entries/${entry.id}`,
          {
            ...(patch.name?.trim() ? { displayName: patch.name.trim() } : {}),
            ...(patch.amount !== undefined ? { amount: Math.round(patch.amount) } : {}),
            ...(patch.status
              ? { status: this.toApiEntryStatus(patch.status) }
              : {}),
            ...(patch.note !== undefined ? { note: patch.note.trim() || null } : {}),
          },
        );
        this.messageCache.set(message.id, message);
        return this.mapMessage(message);
      } catch (error) {
        if (!this.isListEndpointUnavailable(error)) throw error;
      }
    }

    const content = encodeChatListOp(
      {
        listId: list.id,
        op:
          patch.name !== undefined ||
          patch.amount !== undefined ||
          patch.shares !== undefined ||
          patch.note !== undefined
            ? "upsert"
            : "status",
        entryId: entry.id,
        name: patch.name?.trim() || entry.name,
        avatarUrl: entry.avatarUrl,
        amount: patch.amount !== undefined ? patch.amount : entry.amount,
        shares: patch.shares !== undefined ? patch.shares : entry.shares,
        status: patch.status ?? entry.status,
        note: patch.note !== undefined ? patch.note : entry.note,
        userId: entry.userId,
        actorName: patch.actorName,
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
    if (list.source === "api") {
      try {
        const message = await api.delete<ApiMessage>(
          `/api/v1/chat/lists/${list.id}/entries/${entry.id}`,
        );
        this.messageCache.set(message.id, message);
        return this.mapMessage(message);
      } catch (error) {
        if (!this.isListEndpointUnavailable(error)) throw error;
      }
    }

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
    if (list.source === "api") {
      try {
        const message = await api.patch<ApiMessage>(
          `/api/v1/chat/lists/${list.id}`,
          {
            ...(patch.title?.trim() ? { title: patch.title.trim() } : {}),
            ...(patch.description !== undefined
              ? { description: patch.description.trim() || null }
              : {}),
            ...(patch.eventDate !== undefined ? { eventDate: patch.eventDate || null } : {}),
            ...(patch.attendanceLabels
              ? { attendanceLabels: patch.attendanceLabels }
              : {}),
            ...(patch.currency ? { currency: patch.currency.toUpperCase() } : {}),
            ...(patch.ikibina ? { ikibina: patch.ikibina } : {}),
            ...(patch.paymentDetails !== undefined
              ? { paymentDetails: patch.paymentDetails }
              : {}),
            ...(patch.treasurerIds ? { treasurerIds: patch.treasurerIds } : {}),
          },
        );
        this.messageCache.set(message.id, message);
        return this.mapMessage(message);
      } catch (error) {
        if (!this.isListEndpointUnavailable(error)) throw error;
      }
    }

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
        actorName: patch.actorName,
      },
      {
        listTitle: patch.title || list.title,
        mode: list.mode,
        currency: patch.currency || list.currency,
      },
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
    if (list.source === "api") {
      try {
        const message = await api.post<ApiMessage>(
          `/api/v1/chat/lists/${list.id}/payments`,
          {
            periodId: input.periodId,
            entryId: input.entryId,
            amount,
            ...(input.reference?.trim()
              ? { reference: input.reference.trim() }
              : {}),
            ...(input.proofNote?.trim()
              ? { proofNote: input.proofNote.trim() }
              : {}),
            ...(input.proofUrl?.trim() ? { proofUrl: input.proofUrl.trim() } : {}),
          },
        );
        this.messageCache.set(message.id, message);
        return this.mapMessage(message);
      } catch (error) {
        if (!this.isListEndpointUnavailable(error)) throw error;
      }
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
          submittedById: this.currentUserId(),
          submittedByName: input.actorName,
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
    if (list.source === "api") {
      try {
        const message = await api.patch<ApiMessage>(
          `/api/v1/chat/lists/${list.id}/payments/${input.paymentId}`,
          {
            status: input.decision.toUpperCase(),
            ...(input.rejectionReason?.trim()
              ? { rejectionReason: input.rejectionReason.trim() }
              : {}),
          },
        );
        this.messageCache.set(message.id, message);
        return this.mapMessage(message);
      } catch (error) {
        if (!this.isListEndpointUnavailable(error)) throw error;
      }
    }

    const content = encodeChatListOp(
      {
        listId: list.id,
        op: "review_payment",
        entryId: "_payment",
        paymentId: input.paymentId,
        paymentDecision: input.decision,
        rejectionReason: input.rejectionReason?.trim() || undefined,
        actorName: input.actorName,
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
    if (list.source === "api") {
      try {
        const message = await api.post<ApiMessage>(
          `/api/v1/chat/lists/${list.id}/periods`,
          {},
        );
        this.messageCache.set(message.id, message);
        return this.mapMessage(message);
      } catch (error) {
        if (!this.isListEndpointUnavailable(error)) throw error;
      }
    }

    const nextPeriod = createNextIkibinaPeriod(list);
    if (!nextPeriod) throw new Error("Contribution schedule is not configured.");
    const content = encodeChatListOp(
      {
        listId: list.id,
        op: "open_period",
        entryId: nextPeriod.id,
        period: nextPeriod,
        actorName,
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
    if (list.source === "api") {
      try {
        const message = await api.patch<ApiMessage>(
          `/api/v1/chat/lists/${list.id}/treasurers`,
          { userId, isTreasurer },
        );
        this.messageCache.set(message.id, message);
        return this.mapMessage(message);
      } catch (error) {
        if (!this.isListEndpointUnavailable(error)) throw error;
      }
    }

    const content = encodeChatListOp(
      {
        listId: list.id,
        op: "set_treasurer",
        entryId: userId,
        treasurerUserId: userId,
        isTreasurer,
        actorName,
      },
      { listTitle: list.title, mode: list.mode, currency: list.currency },
    );
    return this.sendMessage(conversationId, content);
  }

  async reactToMessage(_conversationId: string, messageId: string, emoji: string | null) {
    const result = await api.put<{ reactions: MessageReaction[] }>(
      `/api/v1/chat/messages/${encodeURIComponent(messageId)}/reaction`, { emoji },
    ).catch(cause => {
      if (cause instanceof Error && cause.message.startsWith("Cannot PUT /api/v1/chat/messages/")) {
        throw new Error("Message reactions are temporarily unavailable. Please try again later.");
      }
      throw cause;
    });
    return result.reactions;
  }

  async editMessage(
    conversationId: string,
    messageId: string,
    text: string,
  ): Promise<void> {
    if (!text.trim()) throw new Error("Enter a message.");
    await api.patch(`/api/v1/chat/messages/${messageId}`, {
      content: text.trim(),
    });
    this.messageCache.delete(messageId);
    void conversationId;
  }

  async deleteMessage(
    conversationId: string,
    messageId: string,
  ): Promise<void> {
    await api.delete(`/api/v1/chat/messages/${messageId}`);
    this.messageCache.delete(messageId);
    void conversationId;
  }

  async clearConversation(
    conversationId: string,
    remove = false,
  ): Promise<void> {
    await api.delete(`/api/v1/chat/conversations/${conversationId}`);
    if (!remove) {
      await api
        .post(`/api/v1/chat/conversations/${conversationId}/unhide`)
        .catch(() => undefined);
    }
  }

  async setMuted(conversationId: string, muted: boolean): Promise<void> {
    await api.patch(`/api/v1/chat/conversations/${conversationId}/settings`, {
      isMuted: muted,
    });
  }

  async setBlocked(contactId: string, blocked: boolean): Promise<void> {
    if (blocked) {
      await api.post("/api/v1/chat/blocks", { userId: contactId });
      this.blockedIds.add(contactId);
      return;
    }
    await api.delete(`/api/v1/chat/blocks/${contactId}`);
    this.blockedIds.delete(contactId);
  }

  async reportContact(
    contactId: string,
    reason: string,
    messageId?: string,
  ): Promise<ChatReport> {
    const conversation = [...this.messageCache.values()].find(
      (message) => message.id === messageId,
    );
    const trimmedReason = reason.trim().slice(0, 80) || "Inappropriate content";
    const resolvedUserId =
      conversation?.senderId && !conversation.senderId.startsWith("group:")
        ? conversation.senderId
        : contactId;
    const result = await api.post<{ id: string }>("/api/v1/chat/reports", {
      userId: resolvedUserId,
      reason: trimmedReason,
      ...(messageId ? { messageId } : {}),
      ...(conversation ? { conversationId: conversation.conversationId } : {}),
    });
    return {
      id: result.id,
      contactId,
      messageId,
      reason,
      createdAt: new Date().toISOString(),
      status: "submitted",
    };
  }

  async simulateIncoming(): Promise<ChatMessage> {
    throw new Error("Demo messages are only available in demo mode.");
  }

  async inviteContact(contactId: string): Promise<ChatContact> {
    const contact = this.contacts.get(contactId);
    if (!contact) throw new Error("Contact not found.");
    if (!contact.phone) {
      throw new Error("This contact does not have a phone number to invite.");
    }
    const invitation = await api.post<ApiInvitation>(
      "/api/v1/chat/invitations",
      { phoneNumber: contact.phone, service: "EVENTIS" },
    );
    this.invitedPhones.add(normalizePhone(contact.phone));
    const updated: ChatContact = {
      ...contact,
      invited: true,
      inviteUrl: invitation.shareUrl,
    };
    this.contacts.set(contactId, updated);
    return updated;
  }

  async updateContactName(
    contactId: string,
    name: string,
  ): Promise<ChatContact> {
    const contact = this.contacts.get(contactId);
    if (!contact) throw new Error("Contact not found.");
    const [firstName = "", ...rest] = name.trim().split(/\s+/);
    return this.updateContact(contactId, {
      firstName,
      lastName: rest.join(" "),
      phone: contact.phone,
      isInAddressBook: contact.isInAddressBook,
      deviceContactId: contact.deviceContactId,
    });
  }

  async updateContact(
    contactId: string,
    update: ChatContactUpdate,
  ): Promise<ChatContact> {
    const existing = this.contacts.get(contactId);
    if (!existing) throw new Error("Contact not found.");
    const firstName = update.firstName.trim();
    if (!firstName) throw new Error("Enter a first name.");
    const nextPhone = update.phone.trim();
    if (!nextPhone) throw new Error("Enter a phone number.");
    const currentAlias = this.aliases.get(contactId);
    if (!currentAlias) {
      throw new Error(
        "This contact is not saved on the server yet. Sync your phone contacts and try again.",
      );
    }
    const alias = await api.patch<ApiAlias>("/api/v1/chat/contacts/aliases", {
      phoneNumber: currentAlias.phone,
      firstName,
      lastName: update.lastName.trim(),
      ...(normalizePhone(nextPhone) !== normalizePhone(currentAlias.phone)
        ? { newPhoneNumber: nextPhone }
        : {}),
    });
    const contact = aliasContact(alias);
    const updated: ChatContact = {
      ...contact,
      id: contactId,
      avatarUrl: alias.contactUserId === existing.id ? existing.avatarUrl : contact.avatarUrl,
      isInAddressBook: update.isInAddressBook ?? true,
      deviceContactId: update.deviceContactId,
    };
    this.contacts.set(contactId, updated);
    this.aliases.set(contactId, alias);
    if (alias.contactUserId) this.aliasByUserId.set(alias.contactUserId, alias);
    return updated;
  }

  async lookupPhone(phone: string): Promise<PhoneLookupResult> {
    const result = await api.post<{ contacts: ApiContact[] }>(
      "/api/v1/chat/contacts/sync",
      { contacts: [{ phoneNumber: phone }] },
    );
    const match = result.contacts[0];
    if (!match || match.action === "INVALID" || match.userId === this.currentUserId()) {
      return { kind: "not_found", phone };
    }
    const contact = this.contactFromSync(match);
    this.contacts.set(contact.id, contact);
    this.aliases.set(contact.id, {
      phone: match.phoneNumber,
      contactUserId: match.userId,
      firstName: contact.firstName ?? contact.name,
      lastName: contact.lastName ?? null,
      updatedAt: new Date().toISOString(),
    });
    if (match.action === "MESSAGE") return { kind: "eventis", contact };
    return {
      kind: "invite",
      contact: {
        ...contact,
        invited: this.invitedPhones.has(normalizePhone(match.phoneNumber)),
      },
    };
  }

  async markConversationRead(conversationId: string): Promise<void> {
    await api.patch(`/api/v1/chat/conversations/${conversationId}/read`);
  }

  async syncContacts(
    contacts: Array<{ name?: string; phoneNumber: string }>,
  ): Promise<ChatContact[]> {
    if (!contacts.length) return [];
    const result = await api.post<{ contacts: ApiContact[] }>(
      "/api/v1/chat/contacts/sync",
      { contacts },
    );
    return result.contacts.map((contact) => {
      const mapped = this.contactFromSync(contact);
      this.contacts.set(mapped.id, mapped);
      return mapped;
    });
  }

  async searchUsers(query: string, page = 1): Promise<ChatUserSearchPage> {
    const key = `${query.trim().toLowerCase()}|${page}`;
    const cached = this.userSearchCache.get(key);
    if (cached && Date.now() - cached.ts < ApiChatService.USER_SEARCH_CACHE_MS) {
      return cached.result;
    }
    // Shares one request across callers searching the same term at once
    // (e.g. the same debounce tick from multiple mounted search screens).
    const inFlight = this.userSearchInFlight.get(key);
    if (inFlight) return inFlight;

    const request = (async (): Promise<ChatUserSearchPage> => {
      const result = await api.get<{
        items: ApiDiscoverableUser[];
        page: number;
        limit: number;
        hasMore: boolean;
      }>(`/api/v1/chat/users/search?query=${encodeURIComponent(query)}&page=${page}&limit=20`);
      const items = result.items.map((profile): ChatContact => {
        const username = profile.username?.trim() || undefined;
        return {
          id: profile.id,
          username,
          name: displayName(profile, username ? `@${username}` : "Eventis user"),
          phone: "",
          avatarUrl: extractAvatarFromProfile(profile) || FALLBACK_AVATAR,
          headline: username ? `@${username} · On Eventis` : "On Eventis",
          isEventisUser: true,
          firstName: profile.firstName ?? undefined,
          lastName: profile.lastName ?? undefined,
          isInAddressBook: false,
        };
      });
      for (const contact of items) this.contacts.set(contact.id, contact);
      const page_: ChatUserSearchPage = { items, page: result.page, hasMore: result.hasMore };
      this.userSearchCache.set(key, { result: page_, ts: Date.now() });
      return page_;
    })();
    this.userSearchInFlight.set(key, request);
    try {
      return await request;
    } finally {
      this.userSearchInFlight.delete(key);
    }
  }

  async acceptInvitation(token: string): Promise<ChatConversation> {
    const result = await api.post<{ conversation: ApiConversation }>(
      "/api/v1/chat/invitations/accept",
      { token },
    );
    return this.mapConversation(result.conversation);
  }

  private async fetchConversations(): Promise<ApiConversation[]> {
    const all: ApiConversation[] = [];
    for (let page = 1; page <= 10; page += 1) {
      const result = await api.get<ConversationPage>(
        `/api/v1/chat/conversations?page=${page}&limit=100`,
      );
      all.push(...result.items);
      if (all.length >= result.total || result.items.length === 0) break;
    }
    return all;
  }

  private contactFromSync(contact: ApiContact): ChatContact {
    const profile = contact.profile;
    const id = contact.userId ?? `phone:${contact.phoneNumber}`;
    return {
      id,
      name: contact.name?.trim() || displayName(profile, contact.phoneNumber),
      phone: contact.phoneNumber,
      avatarUrl: extractAvatarFromProfile(profile) || extractAvatarFromProfile(contact) || FALLBACK_AVATAR,
      headline: contact.isRegistered ? "On Eventis" : "Saved in your contacts",
      isEventisUser: contact.isRegistered,
      firstName: profile?.firstName ?? undefined,
      lastName: profile?.lastName ?? undefined,
      isInAddressBook: true,
    };
  }

  private pickLatestIso(...values: (string | null | undefined)[]): string | null {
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

  private mapConversation(conversation: ApiConversation): ChatConversation {
    const contact = this.contactForConversation(conversation);
    this.contacts.set(contact.id, contact);
    const self = conversation.participants.find(
      (participant) => participant.userId === this.currentUserId(),
    );
    const isGroup = conversation.type === "GROUP";
    const activeParticipants = conversation.participants.filter(
      (participant) => participant.status === "ACTIVE",
    );
    // Index other participants into contacts cache so avatars & names are accessible everywhere
    // (never index the current user into contacts, otherwise self appears in member pickers & online lists)
    const selfUserId = this.currentUserId();
    for (const participant of conversation.participants) {
      if (participant.userId && participant.userId !== selfUserId) {
        const pProfile = participant.profile || (participant as any).user;
        const pAvatar = extractAvatarFromProfile(pProfile) || extractAvatarFromProfile(participant);
        const pLastSeen = this.pickLatestIso(
          participant.lastSeenAt,
          participant.lastReadAt,
          conversation.lastMessage?.senderId === participant.userId
            ? conversation.lastMessage.createdAt
            : null,
          participant.isOnline ? new Date().toISOString() : null,
        );
        const existing = this.contacts.get(participant.userId);
        if (existing) {
          if (!existing.avatarUrl && pAvatar) existing.avatarUrl = pAvatar;
          const wasOnline = existing.isOnline;
          if (participant.isOnline !== undefined) existing.isOnline = participant.isOnline;
          const transitionedOffline = wasOnline && participant.isOnline === false;
          const mergedLastSeen = this.pickLatestIso(
            existing.lastSeenAt,
            pLastSeen,
            transitionedOffline ? new Date().toISOString() : null,
          );
          if (mergedLastSeen) existing.lastSeenAt = mergedLastSeen;
        } else {
          this.contacts.set(participant.userId, {
            id: participant.userId,
            name: displayName(pProfile, "Eventis user"),
            phone: "",
            avatarUrl: pAvatar,
            headline: "On Eventis",
            isEventisUser: true,
            isOnline: participant.isOnline ?? false,
            lastSeenAt: pLastSeen,
          });
        }
      }
    }
    return {
      id: conversation.id,
      contactId: contact.id,
      lastMessage: messagePreview(conversation.lastMessage, this.currentUserId()),
      lastMessageStatus: conversation.lastMessage && conversation.lastMessage.senderId === this.currentUserId()
        ? this.receiptStatus(conversation.lastMessage) : undefined,
      lastMessageAt:
        conversation.lastMessage?.createdAt ?? conversation.updatedAt,
      unreadCount: conversation.unreadCount,
      muted: self?.isMuted ?? false,
      isGroup,
      ...(isGroup
        ? {
            title: conversation.title ?? undefined,
            description: conversation.description ?? undefined,
            category: conversation.category ?? undefined,
            isPublic: conversation.isPublic,
            requiresApproval: conversation.requiresApproval,
            avatarUrl: resolveAvatarUrl(conversation.avatarUrl ?? (conversation as any).avatar_url) || undefined,
            memberCount: activeParticipants.length,
            memberIds: activeParticipants.map((participant) => participant.userId),
            inviteCode: conversation.inviteCode ?? undefined,
            ...(self?.role ? { myRole: self.role as ChatConversation["myRole"] } : {}),
            ...(self?.status
              ? { myStatus: self.status as ChatConversation["myStatus"] }
              : {}),
          }
        : {}),
    };
  }

  private contactForConversation(conversation: ApiConversation): ChatContact {
    if (conversation.type === "GROUP") {
      const activeCount = conversation.participants.filter(
        (participant) => participant.status === "ACTIVE",
      ).length;
      const groupAvatar = resolveAvatarUrl(conversation.avatarUrl ?? (conversation as any).avatar_url);
      return {
        id: `group:${conversation.id}`,
        name: conversation.title?.trim() || "Group chat",
        phone: "",
        avatarUrl: groupAvatar || FALLBACK_AVATAR,
        headline: `${activeCount} member${activeCount === 1 ? "" : "s"}`,
        isEventisUser: true,
        isGroup: true,
        memberCount: activeCount,
      };
    }
    const peer =
      conversation.participants.find(
        (participant) => participant.userId !== this.currentUserId(),
      ) ?? conversation.participants[0];
    const profile = peer?.profile ?? (peer as any)?.user ?? null;
    const alias = profile ? this.aliasByUserId.get(profile.id) : undefined;
    const id = peer?.userId ?? `conversation:${conversation.id}`;
    const peerAvatar = extractAvatarFromProfile(profile) || extractAvatarFromProfile(peer) || resolveAvatarUrl((peer as any)?.avatarUrl);
    const existingContact = this.contacts.get(id);
    const transitionedOffline = Boolean(existingContact?.isOnline && peer?.isOnline === false);
    const peerLastSeen = this.pickLatestIso(
      peer?.lastSeenAt,
      peer?.lastReadAt,
      conversation.lastMessage?.senderId === id
        ? conversation.lastMessage.createdAt
        : null,
      existingContact?.lastSeenAt,
      peer?.isOnline || transitionedOffline ? new Date().toISOString() : null,
    );
    return {
      id,
      name: displayName(profile, conversation.title ?? "Eventis user"),
      phone: alias?.phone ?? "",
      avatarUrl: peerAvatar || FALLBACK_AVATAR,
      headline: "On Eventis",
      isEventisUser: true,
      isOnline: peer?.isOnline ?? false,
      lastSeenAt: peerLastSeen,
      firstName: profile?.firstName ?? alias?.firstName ?? undefined,
      lastName: profile?.lastName ?? alias?.lastName ?? undefined,
      isInAddressBook: Boolean(alias),
      ...(this.blockedIds.has(id) ? { blocked: true } : {}),
    };
  }

  private async resolveAttachment(
    attachment: ApiAttachment,
  ): Promise<string> {
    const pending = this.attachmentDownloads.get(attachment.id);
    if (pending) return pending;
    const download = this.downloadAttachment(attachment);
    this.attachmentDownloads.set(attachment.id, download);
    try {
      return await download;
    } finally {
      this.attachmentDownloads.delete(attachment.id);
    }
  }

  private async downloadAttachment(attachment: ApiAttachment): Promise<string> {
    if (Platform.OS === "web") {
      const cached = this.webAttachmentUrls.get(attachment.id);
      if (cached) return cached;
      const blob = await api.getBlob(attachment.downloadPath);
      if (!blob.size) {
        throw new Error("The attachment download was incomplete.");
      }
      const uri = URL.createObjectURL(blob);
      this.webAttachmentUrls.set(attachment.id, uri);
      return uri;
    }
    const extension = extensionOf(attachment.fileName);
    const file = new File(
      Paths.cache,
      `chat-v2-${this.currentUserId()}-${attachment.id}${extension ? `.${extension}` : ""}`,
    );
    if (file.exists && file.size > 0) return file.uri;
    if (file.exists) file.delete();
    try {
      let token = await getToken();
      if (!token) throw new Error("Please sign in again to download this attachment.");
      const download = (accessToken: string) => File.downloadFileAsync(
        `${API_BASE}${attachment.downloadPath}`, file,
        { headers: { Authorization: `Bearer ${accessToken}` }, idempotent: true },
      );
      let downloaded: File;
      try {
        downloaded = await download(token);
      } catch (error) {
        if (!(error instanceof Error) || !/\b401\b/.test(error.message)) throw error;
        token = await refreshSession();
        downloaded = await download(token);
      }
      if (downloaded.size === 0) {
        throw new Error("The attachment download was incomplete.");
      }
      return downloaded.uri;
    } catch (error) {
      if (file.exists) file.delete();
      throw error;
    }
  }

  async loadAttachment(messageId: string): Promise<Partial<ChatMessage>> {
    const message = this.messageCache.get(messageId);
    if (!message?.attachments.length) throw new Error("This attachment is unavailable.");
    const {
      imageUri,
      audioUri,
      videoUri,
      fileUri,
      attachmentName,
      attachmentMimeType,
      attachmentSizeBytes,
      attachmentError,
      audioDurationMs,
      videoDurationMs,
    } = await this.mapMessage(message);
    return {
      imageUri,
      audioUri,
      videoUri,
      fileUri,
      attachmentName,
      attachmentMimeType,
      attachmentSizeBytes,
      attachmentError,
      audioDurationMs,
      videoDurationMs,
    };
  }

  private async mapMessage(
    message: ApiMessage,
    localMediaUri?: string,
    deferAttachments = false,
  ): Promise<ChatMessage> {
    const reply = message.replyToId
      ? this.messageCache.get(message.replyToId)
      : undefined;
    const isDeleted = Boolean(message.deletedAt);
    const attachment = isDeleted ? undefined : message.attachments[0];
    let uri = isDeleted ? undefined : localMediaUri;
    let attachmentError: string | undefined;
    if (!isDeleted && !uri && attachment && !deferAttachments) {
      try {
        uri = await this.resolveAttachment(attachment);
      } catch (error) {
        console.warn("Chat attachment download failed:", error);
        attachmentError = "Attachment could not be downloaded. Tap to retry.";
      }
    }
    const mimeType = attachment?.mimeType ?? "";
    const sender = (message as any).sender || (message as any).user;
    const senderContact = this.contacts.get(message.senderId);
    const senderAvatar = extractAvatarFromProfile(sender) || senderContact?.avatarUrl;
    const senderName = displayName(sender, senderContact?.name || "");

    const rich = isDeleted
      ? { text: "", storyReply: undefined, callInfo: undefined, groupEvent: undefined }
      : parseRichMessageContent(message.content);

    const resolvedGroupEvent =
      !isDeleted
        ? rich.groupEvent ??
          (String(message.type || "").toUpperCase() === "SYSTEM" && rich.text
            ? {
                action: "group_updated" as const,
                actorName: senderName || "",
                customText: rich.text,
              }
            : undefined)
        : undefined;

    const resolvedStoryReply = !isDeleted
      ? rich.storyReply ?? message.storyReply
      : undefined;

    const mappedReceipts = (message.receipts ?? []).map((r) => ({
      participantId: r.participantId,
      ...(r.userId ? { userId: r.userId } : {}),
      ...(r.name ? { name: r.name } : {}),
      ...(r.avatarUrl ? { avatarUrl: resolveAvatarUrl(r.avatarUrl) } : {}),
      status: (r.status === "READ"
        ? "READ"
        : r.status === "DELIVERED"
          ? "DELIVERED"
          : "SENT") as "SENT" | "DELIVERED" | "READ",
      deliveredAt: r.deliveredAt ?? null,
      readAt: r.readAt ?? null,
    }));
    const readTimestamps = mappedReceipts
      .map((r) => r.readAt)
      .filter((v): v is string => Boolean(v))
      .sort();
    const deliveredTimestamps = mappedReceipts
      .map((r) => r.deliveredAt ?? r.readAt)
      .filter((v): v is string => Boolean(v))
      .sort();
    const resolvedReadAt = readTimestamps.length
      ? readTimestamps[readTimestamps.length - 1]
      : null;
    const resolvedDeliveredAt = deliveredTimestamps.length
      ? deliveredTimestamps[deliveredTimestamps.length - 1]
      : null;

    const result: ChatMessage = {
      reactions: isDeleted ? [] : (message.reactions ?? []),
      deleted: isDeleted,
      id: message.id,
      conversationId: message.conversationId,
      text: isDeleted ? "" : rich.text,
      sentAt: message.createdAt,
      ...(resolvedDeliveredAt ? { deliveredAt: resolvedDeliveredAt } : {}),
      ...(resolvedReadAt ? { readAt: resolvedReadAt } : {}),
      ...(mappedReceipts.length ? { receipts: mappedReceipts } : {}),
      direction:
        message.senderId === this.currentUserId() ? "outgoing" : "incoming",
      status: this.receiptStatus(message),
      senderId: message.senderId,
      ...(senderName ? { senderName } : {}),
      ...(senderAvatar ? { senderAvatarUrl: senderAvatar } : {}),
      ...(!isDeleted && message.editedAt ? { editedAt: message.editedAt } : {}),
      ...(!isDeleted && message.forwardedFromId ? { forwarded: true } : {}),
      ...(resolvedStoryReply ? { storyReply: resolvedStoryReply } : {}),
      ...(rich.callInfo ? { callInfo: rich.callInfo } : {}),
      ...(resolvedGroupEvent ? { groupEvent: resolvedGroupEvent } : {}),
      ...(rich.privateReply ? { privateReply: rich.privateReply } : {}),
      ...(!isDeleted && reply
        ? {
            replyTo: {
              id: reply.id,
              text: reply.deletedAt
                ? "This message was deleted"
                : isViewOnceContent(reply.content)
                  ? "① Photo"
                  : stripRichMessageTags(reply.content ?? ""),
              direction:
                reply.senderId === this.currentUserId()
                  ? ("outgoing" as const)
                  : ("incoming" as const),
            },
          }
        : {}),
      ...(!isDeleted && message.poll ? { poll: message.poll } : {}),
      ...(!isDeleted && message.list
        ? { list: mapApiChatList(message.list, message.id, resolveAvatarUrl) }
        : {}),
    };
    if (attachment) {
      if (deferAttachments) result.attachmentDeferred = true;
      result.attachmentName = attachment.fileName;
      result.attachmentMimeType = attachment.mimeType;
      if (typeof attachment.sizeBytes === "number" && attachment.sizeBytes > 0) {
        result.attachmentSizeBytes = attachment.sizeBytes;
      }
      if (attachmentError) result.attachmentError = attachmentError;
      if (attachment.width !== null) result.attachmentWidth = attachment.width;
      if (attachment.height !== null) result.attachmentHeight = attachment.height;
      if (uri) {
        if (message.type === "IMAGE" || mimeType.startsWith("image/")) {
          result.imageUri = uri;
        } else if (message.type === "VOICE" || mimeType.startsWith("audio/")) {
          result.audioUri = uri;
          if (attachment.durationMs !== null)
            result.audioDurationMs = attachment.durationMs;
        } else if (mimeType.startsWith("video/")) {
          result.videoUri = uri;
          if (attachment.durationMs !== null)
            result.videoDurationMs = attachment.durationMs;
        } else {
          result.fileUri = uri;
        }
      }
    }
    return result;
  }

  private receiptStatus(
    message: ApiMessage,
  ): "sent" | "delivered" | "read" {
    if (message.senderId !== this.currentUserId()) return "read";
    const receipts = message.receipts;
    if (!receipts.length) return "sent";
    if (receipts.every(receipt => receipt.status === "READ")) return "read";
    if (receipts.every(receipt => receipt.status === "DELIVERED" || receipt.status === "READ")) return "delivered";
    return "sent";
  }
}

export function createApiChatService(getSelfId: () => string) {
  return new ApiChatService(getSelfId);
}
