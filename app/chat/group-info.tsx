import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import { ChatActionSheet, type ChatAction } from "@/components/ChatActionSheet";
import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { EventisShareIcon } from "@/components/icons/EventisActionIcons";
import { useAuth } from "@/context/AuthContext";
import { useCall } from "@/context/CallContext";
import { useChat } from "@/context/ChatContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useChatColors } from "@/hooks/useChatColors";
import {
  DEMO_SELF_ID,
  type ChatConversation,
  type ChatGroupMember,
} from "@/services/chatService";
import { mediaUnavailableReason } from "@/services/liveMedia";
import { buildGroupInviteMessage, shareViaWhatsApp } from "@/utils/inviteShare";
import { isViewOnceContent } from "@/utils/viewOnce";

const INITIAL_VISIBLE_MEMBERS = 6;
const URL_REGEX = /(?:https?:\/\/|www\.)[^\s<>()]+/gi;

function formatVideoDuration(ms?: number): string {
  if (!ms || ms <= 0) return "";
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

export default function GroupInfoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const colors = useChatColors();
  const chat = useChat();
  const { refreshGroup, listJoinRequests } = chat;
  const callActions = useCall();
  const { user } = useAuth();
  const yourUserId = chat.isDemoMode ? DEMO_SELF_ID : user?.id;

  const [conversation, setConversation] = useState<ChatConversation | null>(null);
  const [members, setMembers] = useState<ChatGroupMember[]>([]);
  const [requests, setRequests] = useState<ChatGroupMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [selectedMember, setSelectedMember] = useState<ChatGroupMember | null>(null);
  const [confirmMemberAction, setConfirmMemberAction] = useState<{
    kind: "remove" | "ban";
    member: ChatGroupMember;
  } | null>(null);
  const [confirmAction, setConfirmAction] = useState<"leave" | "clear" | "delete" | null>(null);

  const [inviteSheetOpen, setInviteSheetOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editIsPublic, setEditIsPublic] = useState(true);
  const [editRequiresApproval, setEditRequiresApproval] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [avatarFailed, setAvatarFailed] = useState(false);
  const [showToolsButton, setShowToolsButton] = useState(true);
  const [showAllMembers, setShowAllMembers] = useState(false);
  const [memberSearchOpen, setMemberSearchOpen] = useState(false);
  const [memberQuery, setMemberQuery] = useState("");
  const [mediaModalOpen, setMediaModalOpen] = useState(false);
  const [mediaTab, setMediaTab] = useState<"media" | "docs" | "links">("media");
  const [previewImageUri, setPreviewImageUri] = useState<string | null>(null);
  const [hydratedMediaUris, setHydratedMediaUris] = useState<Record<string, string>>({});

  const loadMessagesFn = chat.loadMessages;
  const loadAttachmentFn = chat.loadAttachment;
  const loadedMessagesForIdRef = useRef<string | null>(null);
  const hydratingIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!id) return;
    if (loadedMessagesForIdRef.current === id) return;
    loadedMessagesForIdRef.current = id;
    void loadMessagesFn(id).catch(() => {});
  }, [id, loadMessagesFn]);

  const groupMessages = useMemo(
    () => (id ? chat.messagesByConversation[id] ?? [] : []),
    [chat.messagesByConversation, id],
  );

  const { sharedMedia, sharedDocs, sharedLinks } = useMemo(() => {
    const media: Array<{
      id: string;
      kind: "image" | "video";
      uri?: string;
      durationMs?: number;
      sentAt: string;
    }> = [];
    const docs: Array<{
      id: string;
      name: string;
      sizeBytes?: number;
      sentAt: string;
    }> = [];
    const links: Array<{
      id: string;
      url: string;
      host: string;
      sentAt: string;
    }> = [];

    const ordered = [...groupMessages].sort(
      (a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt),
    );
    for (const msg of ordered) {
      if (msg.deleted) continue;
      const mime = (msg.attachmentMimeType || "").toLowerCase();
      const isImage =
        (Boolean(msg.imageUri) || mime.startsWith("image/")) &&
        !isViewOnceContent(msg.text);
      const isVideo = Boolean(msg.videoUri) || mime.startsWith("video/");
      const isAudio = Boolean(msg.audioUri) || mime.startsWith("audio/");

      if (isImage) {
        media.push({
          id: msg.id,
          kind: "image",
          uri: msg.imageUri || hydratedMediaUris[msg.id],
          sentAt: msg.sentAt,
        });
      } else if (isVideo) {
        media.push({
          id: msg.id,
          kind: "video",
          uri: msg.videoUri || hydratedMediaUris[msg.id],
          durationMs: msg.videoDurationMs,
          sentAt: msg.sentAt,
        });
      } else if (
        msg.fileUri ||
        (msg.attachmentName && !isAudio) ||
        (mime && !isAudio && !mime.startsWith("image/") && !mime.startsWith("video/"))
      ) {
        docs.push({
          id: msg.id,
          name: msg.attachmentName || "Document",
          sizeBytes: msg.attachmentSizeBytes,
          sentAt: msg.sentAt,
        });
      }
      if (msg.text && !msg.groupEvent && !msg.callInfo) {
        const found = msg.text.match(URL_REGEX);
        if (found) {
          for (const rawUrl of found) {
            const trimmed = rawUrl.replace(/[.,;!?)]+$/, "");
            const cleanUrl = /^https?:\/\//i.test(trimmed)
              ? trimmed
              : `https://${trimmed}`;
            let host = trimmed;
            try {
              host = new URL(cleanUrl).hostname.replace(/^www\./, "");
            } catch {}
            links.push({
              id: `${msg.id}:${cleanUrl}`,
              url: cleanUrl,
              host,
              sentAt: msg.sentAt,
            });
          }
        }
      }
    }
    return { sharedMedia: media, sharedDocs: docs, sharedLinks: links };
  }, [groupMessages, hydratedMediaUris]);

  // Hydrate deferred photo/video thumbnails automatically for the preview strip & full Media browser.
  useEffect(() => {
    if (!id) return;
    const limit = mediaModalOpen ? 24 : 10;
    const pending = sharedMedia
      .filter((item) => !item.uri && !hydratingIdsRef.current.has(item.id))
      .slice(0, limit);
    for (const item of pending) {
      hydratingIdsRef.current.add(item.id);
      void loadAttachmentFn(item.id)
        .then((resolved) => {
          const uri = resolved.imageUri || resolved.videoUri;
          if (uri) {
            setHydratedMediaUris((prev) =>
              prev[item.id] === uri ? prev : { ...prev, [item.id]: uri },
            );
          }
        })
        .catch(() => {})
        .finally(() => {
          hydratingIdsRef.current.delete(item.id);
        });
    }
  }, [id, loadAttachmentFn, mediaModalOpen, sharedMedia]);

  const totalSharedCount =
    sharedMedia.length + sharedDocs.length + sharedLinks.length;

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem("@eventis_group_tools_fab_hidden_v1")
      .then((raw) => {
        if (active) setShowToolsButton(raw !== "1");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const toggleToolsButton = useCallback((nextVisible: boolean) => {
    setShowToolsButton(nextVisible);
    if (nextVisible) {
      void AsyncStorage.removeItem("@eventis_group_tools_fab_hidden_v1").catch(() => {});
    } else {
      void AsyncStorage.setItem("@eventis_group_tools_fab_hidden_v1", "1").catch(() => {});
    }
  }, []);

  useEffect(() => {
    setAvatarFailed(false);
  }, [conversation?.avatarUrl]);

  const load = useCallback(async () => {
    if (!id) return;
    setError(null);
    try {
      const result = await refreshGroup(id);
      setConversation(result.conversation);
      setMembers(
        result.members.filter(
          (m) => !m.status || m.status === "ACTIVE",
        ),
      );
      const self = result.members.find((m) => m.userId === yourUserId);
      const isAdmin = self?.role === "OWNER" || self?.role === "ADMIN";
      if (isAdmin && result.conversation.requiresApproval) {
        setRequests(await listJoinRequests(id));
      } else {
        setRequests([]);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load this group.");
    } finally {
      setLoading(false);
    }
  }, [id, listJoinRequests, refreshGroup, yourUserId]);

  const startGroupCall = (type: "VOICE" | "VIDEO") => {
    if (!id || !conversation) return;
    const isExpoGo =
      __DEV__ &&
      (Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
        Constants.appOwnership === "expo" ||
        Boolean(mediaUnavailableReason()));
    if (chat.isDemoMode && !isExpoGo) {
      setError("Sign in with an Eventis account to call people in the app.");
      return;
    }
    void callActions
      .startGroupCall(id, type, conversation.title || "Group Chat", {
        avatarUrl: conversation.avatarUrl,
        service: "EVENTIS",
      })
      .catch((cause) => {
        setError(
          cause instanceof Error
            ? cause.message
            : "The group call could not be started.",
        );
      });
  };

  useEffect(() => {
    void load();
  }, [load]);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/chat"));

  const self = members.find((m) => m.userId === yourUserId);
  const isOwner = self?.role === "OWNER";
  const isAdmin = isOwner || self?.role === "ADMIN";

  const resolveMemberPresence = useCallback(
    (member: ChatGroupMember) => {
      if (member.userId === yourUserId) {
        return { isOnline: true, lastSeenAt: new Date().toISOString() };
      }
      const live = chat.presenceByUserId[member.userId];
      const peer = chat.getContact(member.userId);
      const isOnline =
        live !== undefined
          ? live.isOnline
          : peer?.isOnline !== undefined
            ? peer.isOnline
            : Boolean(member.isOnline);
      const lastSeenAt = live?.lastSeenAt ?? peer?.lastSeenAt ?? member.lastSeenAt ?? null;
      return { isOnline, lastSeenAt };
    },
    [chat, yourUserId],
  );

  const sortedMembers = useMemo(() => {
    const roleRank = (role: ChatGroupMember["role"]) =>
      role === "OWNER" ? 0 : role === "ADMIN" ? 1 : 2;
    return [...members].sort((a, b) => {
      if (a.userId === yourUserId) return -1;
      if (b.userId === yourUserId) return 1;
      const roleDiff = roleRank(a.role) - roleRank(b.role);
      if (roleDiff !== 0) return roleDiff;
      const aOnline = resolveMemberPresence(a).isOnline ? 0 : 1;
      const bOnline = resolveMemberPresence(b).isOnline ? 0 : 1;
      if (aOnline !== bOnline) return aOnline - bOnline;
      return a.name.localeCompare(b.name);
    });
  }, [members, resolveMemberPresence, yourUserId]);

  const filteredMembers = useMemo(() => {
    const q = memberQuery.trim().toLowerCase();
    if (!q) return sortedMembers;
    return sortedMembers.filter((m) =>
      (m.userId === yourUserId ? "you" : m.name).toLowerCase().includes(q),
    );
  }, [memberQuery, sortedMembers, yourUserId]);

  const displayedMembers = useMemo(() => {
    if (showAllMembers || memberQuery.trim()) return filteredMembers;
    return filteredMembers.slice(0, INITIAL_VISIBLE_MEMBERS);
  }, [filteredMembers, memberQuery, showAllMembers]);

  const onlineOthersCount = useMemo(
    () =>
      members.filter(
        (m) => m.userId !== yourUserId && resolveMemberPresence(m).isOnline,
      ).length,
    [members, resolveMemberPresence, yourUserId],
  );

  async function run(action: () => Promise<void>, skipReload = false) {
    setBusy(true);
    setError(null);
    try {
      await action();
      if (!skipReload) await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That action could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  const openEdit = () => {
    if (!conversation) return;
    setEditTitle(conversation.title ?? "");
    setEditDescription(conversation.description ?? "");
    setEditCategory(conversation.category ?? "");
    setEditIsPublic(conversation.isPublic ?? false);
    setEditRequiresApproval(conversation.requiresApproval ?? false);
    setEditError(null);
    setEditOpen(true);
  };

  async function saveEdit() {
    if (!id) return;
    const trimmedTitle = editTitle.trim();
    if (trimmedTitle.length < 3) {
      setEditError("Group name must be at least 3 characters.");
      return;
    }
    if (trimmedTitle.length > 50) {
      setEditError("Group name cannot exceed 50 characters.");
      return;
    }
    setBusy(true);
    setEditError(null);
    try {
      await chat.updateGroupSettings(id, {
        title: trimmedTitle,
        description: editDescription.trim() || null,
        category: editCategory.trim() || null,
        isPublic: editIsPublic,
        requiresApproval: editIsPublic ? editRequiresApproval : false,
      });
      setEditOpen(false);
      await load();
    } catch (cause) {
      setEditError(cause instanceof Error ? cause.message : "Could not save group settings.");
    } finally {
      setBusy(false);
    }
  }

  async function changeAvatar() {
    if (!id) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      quality: 0.7,
    });
    if (result.canceled) return;
    await run(() => chat.updateGroupAvatar(id, result.assets[0].uri).then(() => undefined));
  }

  const memberActions = (member: ChatGroupMember): ChatAction[] => {
    if (member.userId === yourUserId) return [];
    const actions: ChatAction[] = [
      {
        label: `Message ${member.name}`,
        icon: "chatbubble-outline",
        onPress: () => {
          void run(async () => {
            const convo = await chat.startConversation(member.userId);
            router.push({ pathname: "/chat/[id]", params: { id: convo.id } });
          });
        },
      },
    ];
    if (isAdmin && member.role !== "OWNER") {
      if (member.role === "MEMBER") {
        actions.push({
          label: "Make admin",
          icon: "shield-checkmark-outline",
          onPress: () =>
            void run(() =>
              chat.setGroupMemberRole(id!, member.userId, "ADMIN", member.name),
            ),
        });
      } else if (isOwner) {
        actions.push({
          label: "Remove admin",
          icon: "shield-outline",
          onPress: () =>
            void run(() =>
              chat.setGroupMemberRole(id!, member.userId, "MEMBER", member.name),
            ),
        });
      }
    }
    if (isOwner && member.role !== "OWNER") {
      actions.push({
        label: "Make group owner",
        icon: "ribbon-outline",
        onPress: () =>
          void run(() =>
            chat.transferGroupOwnership(id!, member.userId, member.name),
          ),
      });
    }
    if (isAdmin && (member.role === "MEMBER" || isOwner)) {
      actions.push({
        label: "Remove from group",
        icon: "person-remove-outline",
        destructive: true,
        onPress: () => {
          setTimeout(() => setConfirmMemberAction({ kind: "remove", member }), 160);
        },
      });
      actions.push({
        label: "Ban from group",
        icon: "ban-outline",
        destructive: true,
        onPress: () => {
          setTimeout(() => setConfirmMemberAction({ kind: "ban", member }), 160);
        },
      });
    }
    return actions;
  };

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!conversation) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background, gap: 16, paddingHorizontal: 24 }]}>
        <Text style={{ color: colors.foreground, textAlign: "center", fontFamily: "Inter_500Medium" }}>
          {error ?? "Group not found."}
        </Text>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Pressable
            onPress={back}
            style={{
              paddingHorizontal: 18,
              paddingVertical: 10,
              borderRadius: 999,
              backgroundColor: colors.secondary,
            }}
          >
            <Text style={{ color: colors.foreground, fontFamily: "Inter_600SemiBold" }}>Back</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setLoading(true);
              void load();
            }}
            style={{
              paddingHorizontal: 18,
              paddingVertical: 10,
              borderRadius: 999,
              backgroundColor: colors.primary,
            }}
          >
            <Text style={{ color: colors.primaryForeground, fontFamily: "Inter_600SemiBold" }}>Retry</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const cardBg = colors.isDark ? "#131318" : colors.card;
  const cardBorder = colors.isDark
    ? "rgba(255, 255, 255, 0.07)"
    : colors.border;
  const dividerColor = colors.isDark
    ? "rgba(255, 255, 255, 0.07)"
    : colors.border;
  const hiddenMembersCount = Math.max(
    0,
    filteredMembers.length - displayedMembers.length,
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Compact Top Bar */}
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable
          onPress={back}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={({ pressed }) => [
            styles.headerCircleBtn,
            {
              backgroundColor: colors.secondary,
              borderColor: cardBorder,
              opacity: pressed ? 0.78 : 1,
            },
          ]}
        >
          <Ionicons name="chevron-back" size={20} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>
          Group info
        </Text>
        {isAdmin ? (
          <Pressable
            onPress={openEdit}
            accessibilityRole="button"
            accessibilityLabel="Edit group"
            style={({ pressed }) => [
              styles.headerCircleBtn,
              {
                backgroundColor: colors.secondary,
                borderColor: cardBorder,
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            <Ionicons name="create-outline" size={18} color={colors.primary} />
          </Pressable>
        ) : (
          <View style={{ width: 40, height: 40 }} />
        )}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 28 },
        ]}
      >
        {/* Hero Identity (WhatsApp-clean: avatar, name, 1-line meta) */}
        <View style={styles.profile}>
          <Pressable
            onPress={isAdmin ? () => void changeAvatar() : undefined}
            disabled={!isAdmin}
          >
            {conversation.avatarUrl && !avatarFailed ? (
              <View style={[styles.avatar, { overflow: "hidden", backgroundColor: colors.secondary }]}>
                <Image
                  source={{ uri: conversation.avatarUrl }}
                  style={styles.avatarImg}
                  resizeMode="cover"
                  onError={() => setAvatarFailed(true)}
                />
              </View>
            ) : (
              <View
                style={[
                  styles.avatar,
                  styles.avatarFallback,
                  {
                    backgroundColor: "rgba(10, 132, 255, 0.13)",
                    borderWidth: 1,
                    borderColor: "rgba(10, 132, 255, 0.28)",
                  },
                ]}
              >
                <Ionicons name="people" size={32} color={colors.primary} />
              </View>
            )}
            {isAdmin ? (
              <View style={[styles.avatarEditBadge, { backgroundColor: colors.primary }]}>
                <Ionicons name="camera" size={12} color={colors.primaryForeground} />
              </View>
            ) : null}
          </Pressable>

          <Text style={[styles.title, { color: colors.foreground }]}>
            {conversation.title}
          </Text>
          <Text style={[styles.metaLine, { color: colors.mutedForeground }]}>
            {conversation.isPublic ? "Public group" : "Group"} · {members.length} member
            {members.length === 1 ? "" : "s"}
            {onlineOthersCount > 0 ? ` · ${onlineOthersCount} online` : ""}
          </Text>
          {conversation.description ? (
            <Text
              numberOfLines={2}
              style={[styles.description, { color: colors.mutedForeground }]}
            >
              {conversation.description}
            </Text>
          ) : null}
        </View>

        {/* WhatsApp-style Quick Actions */}
        <View style={styles.quickGrid}>
          <Pressable
            onPress={() => startGroupCall("VOICE")}
            accessibilityRole="button"
            accessibilityLabel="Group audio call"
            style={({ pressed }) => [
              styles.quickTile,
              { backgroundColor: cardBg, borderColor: cardBorder, opacity: pressed ? 0.72 : 1 },
            ]}
          >
            <Ionicons name="call-outline" size={20} color={colors.primary} />
            <Text style={[styles.quickLabel, { color: colors.foreground }]}>Audio</Text>
          </Pressable>

          <Pressable
            onPress={() => startGroupCall("VIDEO")}
            accessibilityRole="button"
            accessibilityLabel="Group video call"
            style={({ pressed }) => [
              styles.quickTile,
              { backgroundColor: cardBg, borderColor: cardBorder, opacity: pressed ? 0.72 : 1 },
            ]}
          >
            <Ionicons name="videocam-outline" size={20} color={colors.primary} />
            <Text style={[styles.quickLabel, { color: colors.foreground }]}>Video</Text>
          </Pressable>

          {isAdmin ? (
            <Pressable
              onPress={() =>
                router.replace({
                  pathname: "/chat/[id]",
                  params: { id: id!, openAddMembers: String(Date.now()) },
                } as never)
              }
              accessibilityRole="button"
              accessibilityLabel="Add members"
              style={({ pressed }) => [
                styles.quickTile,
                { backgroundColor: cardBg, borderColor: cardBorder, opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <Ionicons name="person-add-outline" size={20} color={colors.primary} />
              <Text style={[styles.quickLabel, { color: colors.foreground }]}>Add</Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={() =>
              router.replace({
                pathname: "/chat/[id]",
                params: { id: id!, openSearch: String(Date.now()) },
              } as never)
            }
            accessibilityRole="button"
            accessibilityLabel="Search messages"
            style={({ pressed }) => [
              styles.quickTile,
              { backgroundColor: cardBg, borderColor: cardBorder, opacity: pressed ? 0.72 : 1 },
            ]}
          >
            <Ionicons name="search-outline" size={20} color={colors.primary} />
            <Text style={[styles.quickLabel, { color: colors.foreground }]}>Search</Text>
          </Pressable>
        </View>

        {notice ? (
          <Text style={[styles.noticeText, { color: colors.primary }]}>{notice}</Text>
        ) : null}
        {error ? (
          <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
        ) : null}

        {/* Category 0: WhatsApp-style Media, links, and docs */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
          <Pressable
            onPress={() => {
              setMediaTab(
                sharedMedia.length > 0
                  ? "media"
                  : sharedDocs.length > 0
                    ? "docs"
                    : sharedLinks.length > 0
                      ? "links"
                      : "media",
              );
              setMediaModalOpen(true);
            }}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.mediaHeaderRow,
              { opacity: pressed ? 0.72 : 1 },
            ]}
          >
            <Text style={[styles.mediaHeaderLabel, { color: colors.foreground }]}>
              Media, links, and docs
            </Text>
            <View style={styles.mediaHeaderRight}>
              <Text style={[styles.mediaHeaderCount, { color: colors.mutedForeground }]}>
                {totalSharedCount}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
            </View>
          </Pressable>

          {sharedMedia.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.mediaStrip}
            >
              {sharedMedia.slice(0, 10).map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() => {
                    if (item.kind === "image") {
                      if (item.uri) {
                        setMediaTab("media");
                        setMediaModalOpen(true);
                        setPreviewImageUri(item.uri);
                      } else {
                        void loadAttachmentFn(item.id)
                          .then((resolved) => {
                            if (resolved.imageUri) {
                              setHydratedMediaUris((prev) => ({
                                ...prev,
                                [item.id]: resolved.imageUri!,
                              }));
                              setMediaTab("media");
                              setMediaModalOpen(true);
                              setPreviewImageUri(resolved.imageUri);
                            }
                          })
                          .catch(() => {});
                      }
                    } else {
                      router.replace({
                        pathname: "/chat/[id]",
                        params: { id: id!, messageId: item.id },
                      } as never);
                    }
                  }}
                  style={({ pressed }) => [
                    styles.mediaThumbTile,
                    { backgroundColor: colors.secondary, opacity: pressed ? 0.8 : 1 },
                  ]}
                >
                  {item.kind === "image" ? (
                    item.uri ? (
                      <Image
                        source={{ uri: item.uri }}
                        style={styles.mediaThumbImg}
                        resizeMode="cover"
                      />
                    ) : (
                      <View style={styles.mediaVideoThumb}>
                        <ActivityIndicator size="small" color={colors.primary} />
                      </View>
                    )
                  ) : (
                    <View style={styles.mediaVideoThumb}>
                      <Ionicons name="videocam" size={22} color="#FFFFFF" />
                      {item.durationMs ? (
                        <Text style={styles.mediaVideoDur}>
                          {formatVideoDuration(item.durationMs)}
                        </Text>
                      ) : null}
                    </View>
                  )}
                </Pressable>
              ))}
              {sharedMedia.length > 10 ? (
                <Pressable
                  onPress={() => {
                    setMediaTab("media");
                    setMediaModalOpen(true);
                  }}
                  style={[styles.mediaMoreTile, { backgroundColor: colors.secondary }]}
                >
                  <Ionicons name="chevron-forward" size={20} color={colors.mutedForeground} />
                </Pressable>
              ) : null}
            </ScrollView>
          ) : null}
        </View>

        {/* Category 1: Tools & Invite */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
          <Pressable
            onPress={() =>
              router.push({
                pathname: "/chat/create-poll",
                params: { conversationId: id! },
              } as never)
            }
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.row,
              { borderBottomColor: dividerColor, opacity: pressed ? 0.72 : 1 },
            ]}
          >
            <Ionicons name="bar-chart-outline" size={19} color="#22C55E" />
            <Text style={[styles.rowLabel, { color: colors.foreground }]}>Polls</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
          </Pressable>

          <Pressable
            onPress={() =>
              router.replace({
                pathname: "/chat/[id]",
                params: { id: id!, openCreateList: String(Date.now()) },
              } as never)
            }
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.row,
              {
                borderBottomWidth: conversation.inviteCode ? StyleSheet.hairlineWidth : 0,
                borderBottomColor: dividerColor,
                opacity: pressed ? 0.72 : 1,
              },
            ]}
          >
            <Ionicons name="checkbox-outline" size={19} color={colors.primary} />
            <Text style={[styles.rowLabel, { color: colors.foreground }]}>Lists</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
          </Pressable>

          {conversation.inviteCode ? (
            <Pressable
              onPress={() => setInviteSheetOpen(true)}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.row,
                styles.rowLast,
                { opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <Ionicons name="link-outline" size={19} color={colors.primary} />
              <Text style={[styles.rowLabel, { color: colors.foreground }]}>
                Invite via code
              </Text>
              <Text style={[styles.rowValue, { color: colors.mutedForeground }]}>
                {conversation.inviteCode}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
            </Pressable>
          ) : null}
        </View>

        {/* Category 2: Preferences */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
          <View style={[styles.row, { borderBottomColor: dividerColor }]}>
            <Ionicons
              name={conversation.muted ? "notifications-off-outline" : "notifications-outline"}
              size={19}
              color={colors.mutedForeground}
            />
            <Text style={[styles.rowLabel, { color: colors.foreground }]}>
              Mute notifications
            </Text>
            <Switch
              value={Boolean(conversation.muted)}
              disabled={busy}
              onValueChange={(nextMuted) =>
                void run(() => chat.setMuted(id!, nextMuted))
              }
              trackColor={{ false: colors.secondary, true: `${colors.primary}88` }}
              thumbColor={conversation.muted ? colors.primary : colors.mutedForeground}
            />
          </View>

          <View
            style={[
              styles.row,
              !isAdmin && styles.rowLast,
              { borderBottomColor: dividerColor },
            ]}
          >
            <Ionicons name="grid-outline" size={19} color={colors.mutedForeground} />
            <Text style={[styles.rowLabel, { color: colors.foreground }]}>
              Floating tools button
            </Text>
            <Switch
              value={showToolsButton}
              onValueChange={toggleToolsButton}
              trackColor={{ false: colors.secondary, true: `${colors.primary}88` }}
              thumbColor={showToolsButton ? colors.primary : colors.mutedForeground}
            />
          </View>

          {isAdmin ? (
            <Pressable
              onPress={openEdit}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.row,
                styles.rowLast,
                { opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <Ionicons name="settings-outline" size={19} color={colors.mutedForeground} />
              <Text style={[styles.rowLabel, { color: colors.foreground }]}>
                Group settings
              </Text>
              <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
            </Pressable>
          ) : null}
        </View>

        {/* Category 3: Pending Requests (Admin only, when any exist) */}
        {requests.length > 0 ? (
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <View style={styles.cardHeaderRow}>
              <Text style={[styles.cardHeaderTitle, { color: colors.mutedForeground }]}>
                Pending requests ({requests.length})
              </Text>
            </View>
            {requests.map((request, idx) => (
              <View
                key={request.userId}
                style={[
                  styles.memberRow,
                  idx === requests.length - 1 && styles.rowLast,
                  { borderBottomColor: dividerColor },
                ]}
              >
                {request.avatarUrl ? (
                  <Image source={{ uri: request.avatarUrl }} style={styles.memberAvatar} />
                ) : (
                  <View
                    style={[
                      styles.memberAvatar,
                      styles.avatarFallback,
                      { backgroundColor: colors.secondary },
                    ]}
                  >
                    <Ionicons name="person" size={15} color={colors.mutedForeground} />
                  </View>
                )}
                <Text
                  numberOfLines={1}
                  style={[styles.memberName, { color: colors.foreground, flex: 1 }]}
                >
                  {request.name}
                </Text>
                <Pressable
                  disabled={busy}
                  onPress={() =>
                    void run(() =>
                      chat.approveJoinRequest(id!, request.userId, request.name),
                    )
                  }
                  style={[styles.pillBtn, { backgroundColor: colors.primary }]}
                >
                  <Text style={styles.pillBtnText}>Approve</Text>
                </Pressable>
                <Pressable
                  disabled={busy}
                  onPress={() =>
                    void run(() => chat.rejectJoinRequest(id!, request.userId))
                  }
                  style={[styles.pillBtn, { backgroundColor: colors.secondary }]}
                >
                  <Text style={[styles.pillBtnText, { color: colors.foreground }]}>
                    Reject
                  </Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

        {/* Category 4: Members (Clean WhatsApp-style single-line rows) */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
          <View style={styles.cardHeaderRow}>
            <Text style={[styles.cardHeaderTitle, { color: colors.mutedForeground }]}>
              {members.length} member{members.length === 1 ? "" : "s"}
            </Text>
            {members.length > INITIAL_VISIBLE_MEMBERS ? (
              <Pressable
                onPress={() => {
                  setMemberSearchOpen((open) => {
                    if (open) setMemberQuery("");
                    return !open;
                  });
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Search members"
              >
                <Ionicons
                  name={memberSearchOpen ? "close" : "search-outline"}
                  size={18}
                  color={colors.mutedForeground}
                />
              </Pressable>
            ) : null}
          </View>

          {memberSearchOpen ? (
            <View
              style={[
                styles.memberSearchBox,
                { backgroundColor: colors.secondary, borderColor: dividerColor },
              ]}
            >
              <Ionicons name="search" size={15} color={colors.mutedForeground} />
              <TextInput
                value={memberQuery}
                onChangeText={setMemberQuery}
                placeholder="Search members"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.memberSearchInput, { color: colors.foreground }]}
                autoFocus
              />
            </View>
          ) : null}

          {displayedMembers.map((member, idx) => {
            const isSelf = member.userId === yourUserId;
            const isLast =
              idx === displayedMembers.length - 1 && hiddenMembersCount === 0 && !showAllMembers;
            return (
              <Pressable
                key={member.userId}
                onPress={() => setSelectedMember(member)}
                disabled={isSelf}
                style={({ pressed }) => [
                  styles.memberRow,
                  isLast && styles.rowLast,
                  { borderBottomColor: dividerColor, opacity: pressed && !isSelf ? 0.72 : 1 },
                ]}
              >
                {member.avatarUrl ? (
                  <Image source={{ uri: member.avatarUrl }} style={styles.memberAvatar} />
                ) : (
                  <View
                    style={[
                      styles.memberAvatar,
                      styles.avatarFallback,
                      { backgroundColor: colors.secondary },
                    ]}
                  >
                    <Text style={[styles.memberInitials, { color: colors.foreground }]}>
                      {initialsOf(isSelf ? "You" : member.name)}
                    </Text>
                  </View>
                )}

                <Text
                  numberOfLines={1}
                  style={[styles.memberName, { color: colors.foreground, flex: 1 }]}
                >
                  {isSelf ? "You" : member.name}
                </Text>

                {member.role !== "MEMBER" ? (
                  <Text style={[styles.roleText, { color: colors.primary }]}>
                    {member.role === "OWNER" ? "Owner" : "Admin"}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}

          {hiddenMembersCount > 0 ? (
            <Pressable
              onPress={() => setShowAllMembers(true)}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.viewAllRow,
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Text style={[styles.viewAllText, { color: colors.primary }]}>
                View all ({filteredMembers.length})
              </Text>
              <Ionicons name="chevron-down" size={15} color={colors.primary} />
            </Pressable>
          ) : showAllMembers && filteredMembers.length > INITIAL_VISIBLE_MEMBERS && !memberQuery.trim() ? (
            <Pressable
              onPress={() => setShowAllMembers(false)}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.viewAllRow,
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Text style={[styles.viewAllText, { color: colors.mutedForeground }]}>
                Show less
              </Text>
              <Ionicons name="chevron-up" size={15} color={colors.mutedForeground} />
            </Pressable>
          ) : null}
        </View>

        {/* Category 5: Danger Actions */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
          <Pressable
            onPress={() => setConfirmAction("leave")}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.row,
              { borderBottomColor: dividerColor, opacity: pressed ? 0.72 : 1 },
            ]}
          >
            <Ionicons name="exit-outline" size={19} color={colors.destructive} />
            <Text style={[styles.rowLabel, { color: colors.destructive }]}>
              Leave group
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setConfirmAction("clear")}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.row,
              { borderBottomColor: dividerColor, opacity: pressed ? 0.72 : 1 },
            ]}
          >
            <Ionicons name="trash-outline" size={19} color={colors.destructive} />
            <Text style={[styles.rowLabel, { color: colors.destructive }]}>
              Clear chat
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setConfirmAction("delete")}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.row,
              styles.rowLast,
              { opacity: pressed ? 0.72 : 1 },
            ]}
          >
            <Ionicons name="close-circle-outline" size={19} color={colors.destructive} />
            <Text style={[styles.rowLabel, { color: colors.destructive }]}>
              Delete chat
            </Text>
          </Pressable>
        </View>
      </ScrollView>

      {/* Media, Links, and Docs Browser Modal */}
      <Modal
        visible={mediaModalOpen}
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setMediaModalOpen(false)}
      >
        <View style={[styles.mediaModalRoot, { backgroundColor: colors.background }]}>
          <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
            <Pressable
              onPress={() => setMediaModalOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="Close media"
              style={({ pressed }) => [
                styles.headerCircleBtn,
                {
                  backgroundColor: colors.secondary,
                  borderColor: cardBorder,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <Ionicons name="chevron-back" size={20} color={colors.foreground} />
            </Pressable>
            <Text style={[styles.headerTitle, { color: colors.foreground }]} numberOfLines={1}>
              {conversation.title || "Media"}
            </Text>
            <View style={{ width: 40, height: 40 }} />
          </View>

          <View style={[styles.mediaTabBar, { borderBottomColor: dividerColor }]}>
            {(
              [
                { id: "media", label: `Media (${sharedMedia.length})` },
                { id: "docs", label: `Docs (${sharedDocs.length})` },
                { id: "links", label: `Links (${sharedLinks.length})` },
              ] as const
            ).map((tab) => {
              const active = mediaTab === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  onPress={() => setMediaTab(tab.id)}
                  style={styles.mediaTabBtn}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                >
                  <Text
                    style={[
                      styles.mediaTabText,
                      {
                        color: active ? colors.foreground : colors.mutedForeground,
                        fontFamily: active ? "Inter_700Bold" : "Inter_500Medium",
                      },
                    ]}
                  >
                    {tab.label}
                  </Text>
                  {active ? (
                    <View
                      style={[styles.mediaTabIndicator, { backgroundColor: colors.primary }]}
                    />
                  ) : null}
                </Pressable>
              );
            })}
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: insets.bottom + 24, flexGrow: 1 }}
          >
            {mediaTab === "media" ? (
              sharedMedia.length === 0 ? (
                <View style={styles.mediaEmpty}>
                  <Ionicons name="images-outline" size={30} color={colors.mutedForeground} />
                  <Text style={[styles.mediaEmptyTitle, { color: colors.foreground }]}>
                    No media yet
                  </Text>
                  <Text style={[styles.mediaEmptySub, { color: colors.mutedForeground }]}>
                    Photos and videos shared in this group appear here.
                  </Text>
                </View>
              ) : (
                <View style={styles.mediaGrid}>
                  {sharedMedia.map((item) => (
                    <Pressable
                      key={item.id}
                      onPress={() => {
                        if (item.kind === "image") {
                          if (item.uri) {
                            setPreviewImageUri(item.uri);
                          } else {
                            void loadAttachmentFn(item.id)
                              .then((resolved) => {
                                if (resolved.imageUri) {
                                  setHydratedMediaUris((prev) => ({
                                    ...prev,
                                    [item.id]: resolved.imageUri!,
                                  }));
                                  setPreviewImageUri(resolved.imageUri);
                                }
                              })
                              .catch(() => {});
                          }
                        } else {
                          setMediaModalOpen(false);
                          router.replace({
                            pathname: "/chat/[id]",
                            params: { id: id!, messageId: item.id },
                          } as never);
                        }
                      }}
                      style={[styles.mediaGridCell, { backgroundColor: colors.secondary }]}
                    >
                      {item.kind === "image" ? (
                        item.uri ? (
                          <Image
                            source={{ uri: item.uri }}
                            style={styles.mediaThumbImg}
                            resizeMode="cover"
                          />
                        ) : (
                          <View style={styles.mediaVideoThumb}>
                            <ActivityIndicator size="small" color={colors.primary} />
                          </View>
                        )
                      ) : (
                        <View style={styles.mediaVideoThumb}>
                          <Ionicons name="videocam" size={26} color="#FFFFFF" />
                          {item.durationMs ? (
                            <Text style={styles.mediaVideoDur}>
                              {formatVideoDuration(item.durationMs)}
                            </Text>
                          ) : null}
                        </View>
                      )}
                    </Pressable>
                  ))}
                </View>
              )
            ) : mediaTab === "docs" ? (
              sharedDocs.length === 0 ? (
                <View style={styles.mediaEmpty}>
                  <Ionicons name="document-text-outline" size={30} color={colors.mutedForeground} />
                  <Text style={[styles.mediaEmptyTitle, { color: colors.foreground }]}>
                    No documents yet
                  </Text>
                  <Text style={[styles.mediaEmptySub, { color: colors.mutedForeground }]}>
                    PDFs and files shared in this group appear here.
                  </Text>
                </View>
              ) : (
                <View style={styles.mediaListWrap}>
                  {sharedDocs.map((doc) => (
                    <Pressable
                      key={doc.id}
                      onPress={() => {
                        setMediaModalOpen(false);
                        router.replace({
                          pathname: "/chat/[id]",
                          params: { id: id!, messageId: doc.id },
                        } as never);
                      }}
                      style={({ pressed }) => [
                        styles.mediaListRow,
                        { borderBottomColor: dividerColor, opacity: pressed ? 0.72 : 1 },
                      ]}
                    >
                      <View
                        style={[
                          styles.mediaDocIcon,
                          { backgroundColor: "rgba(99, 102, 241, 0.14)" },
                        ]}
                      >
                        <Ionicons name="document-text-outline" size={19} color="#818CF8" />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text
                          numberOfLines={1}
                          style={[styles.rowLabel, { color: colors.foreground }]}
                        >
                          {doc.name}
                        </Text>
                        {doc.sizeBytes ? (
                          <Text style={[styles.mediaItemMeta, { color: colors.mutedForeground }]}>
                            {formatFileSize(doc.sizeBytes)}
                          </Text>
                        ) : null}
                      </View>
                      <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
                    </Pressable>
                  ))}
                </View>
              )
            ) : sharedLinks.length === 0 ? (
              <View style={styles.mediaEmpty}>
                <Ionicons name="link-outline" size={30} color={colors.mutedForeground} />
                <Text style={[styles.mediaEmptyTitle, { color: colors.foreground }]}>
                  No links yet
                </Text>
                <Text style={[styles.mediaEmptySub, { color: colors.mutedForeground }]}>
                  Links shared in this group appear here.
                </Text>
              </View>
            ) : (
              <View style={styles.mediaListWrap}>
                {sharedLinks.map((link) => (
                  <Pressable
                    key={link.id}
                    onPress={() => void Linking.openURL(link.url).catch(() => {})}
                    style={({ pressed }) => [
                      styles.mediaListRow,
                      { borderBottomColor: dividerColor, opacity: pressed ? 0.72 : 1 },
                    ]}
                  >
                    <View
                      style={[
                        styles.mediaDocIcon,
                        { backgroundColor: "rgba(10, 132, 255, 0.14)" },
                      ]}
                    >
                      <Ionicons name="link-outline" size={19} color={colors.primary} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        numberOfLines={1}
                        style={[styles.rowLabel, { color: colors.foreground }]}
                      >
                        {link.host}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[styles.mediaItemMeta, { color: colors.mutedForeground }]}
                      >
                        {link.url}
                      </Text>
                    </View>
                    <Ionicons name="open-outline" size={16} color={colors.mutedForeground} />
                  </Pressable>
                ))}
              </View>
            )}
          </ScrollView>
          {/* In-Modal Full-Screen Shared Image Preview (avoids stacked iOS Modal freeze) */}
          {previewImageUri ? (
            <View
              style={[
                StyleSheet.absoluteFill,
                styles.imagePreviewBackdrop,
                { zIndex: 50, elevation: 50 },
              ]}
            >
              <Pressable
                onPress={() => setPreviewImageUri(null)}
                accessibilityRole="button"
                accessibilityLabel="Close preview"
                style={[styles.imagePreviewClose, { top: insets.top + 12 }]}
              >
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </Pressable>
              <Image
                source={{ uri: previewImageUri }}
                style={styles.imagePreviewFull}
                resizeMode="contain"
              />
            </View>
          ) : null}
        </View>
      </Modal>

      {/* Member Actions Sheet */}
      <ChatActionSheet
        visible={Boolean(selectedMember)}
        layout="list"
        title={selectedMember?.name}
        actions={selectedMember ? memberActions(selectedMember) : []}
        onClose={() => setSelectedMember(null)}
      />

      {/* Invite via Code Bottom Sheet (replaces 3 cluttered rows) */}
      <Modal
        visible={inviteSheetOpen}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setInviteSheetOpen(false)}
      >
        <View style={styles.sheetOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setInviteSheetOpen(false)}
            accessibilityLabel="Close invite sheet"
          />
          <View
            style={[
              styles.obsidianSheet,
              { paddingBottom: Math.max(insets.bottom, 16) + 12 },
            ]}
          >
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Invite to group</Text>
            {conversation.inviteCode ? (
              <View style={styles.inviteCodePill}>
                <Ionicons name="key-outline" size={16} color={colors.primary} />
                <Text selectable style={styles.inviteCodeValue}>
                  {conversation.inviteCode}
                </Text>
              </View>
            ) : null}

            <Pressable
              onPress={() => {
                if (!conversation.inviteCode) return;
                void Clipboard.setStringAsync(conversation.inviteCode).then(() => {
                  setInviteSheetOpen(false);
                  setNotice(`Invite code copied: ${conversation.inviteCode}`);
                });
              }}
              style={({ pressed }) => [
                styles.sheetRow,
                { opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <Ionicons name="copy-outline" size={19} color={colors.primary} />
              <Text style={styles.sheetRowLabel}>Copy invite code</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                if (!conversation.inviteCode) return;
                setInviteSheetOpen(false);
                void shareViaWhatsApp(
                  buildGroupInviteMessage(
                    conversation.title || "Group Chat",
                    conversation.inviteCode,
                  ),
                );
              }}
              style={({ pressed }) => [
                styles.sheetRow,
                { opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <Ionicons name="logo-whatsapp" size={19} color="#25D366" />
              <Text style={styles.sheetRowLabel}>Share via WhatsApp</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                if (!conversation.inviteCode) return;
                setInviteSheetOpen(false);
                void Share.share({
                  title: "Invite to Eventis Group",
                  message: buildGroupInviteMessage(
                    conversation.title || "Group Chat",
                    conversation.inviteCode,
                  ),
                }).catch(() => {});
              }}
              style={({ pressed }) => [
                styles.sheetRow,
                styles.rowLast,
                { opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <EventisShareIcon size={19} color={colors.primary} />
              <Text style={styles.sheetRowLabel}>Share via other apps</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Confirm Member Remove / Ban */}
      <ChatConfirmDialog
        visible={Boolean(confirmMemberAction)}
        title={
          confirmMemberAction?.kind === "ban"
            ? `Ban ${confirmMemberAction.member.name}?`
            : `Remove ${confirmMemberAction?.member.name ?? "member"}?`
        }
        description={
          confirmMemberAction?.kind === "ban"
            ? "They will be removed and blocked from rejoining this group."
            : "They will be removed from this group chat."
        }
        confirmLabel={confirmMemberAction?.kind === "ban" ? "Ban" : "Remove"}
        destructive
        busy={busy}
        onConfirm={() => {
          const pending = confirmMemberAction;
          setConfirmMemberAction(null);
          if (!pending) return;
          if (pending.kind === "ban") {
            void run(() =>
              chat.setGroupMemberBan(
                id!,
                pending.member.userId,
                true,
                pending.member.name,
              ),
            );
          } else {
            void run(() =>
              chat.removeGroupMember(
                id!,
                pending.member.userId,
                pending.member.name,
              ),
            );
          }
        }}
        onClose={() => setConfirmMemberAction(null)}
      />

      {/* Confirm Leave / Clear / Delete */}
      <ChatConfirmDialog
        visible={confirmAction === "leave"}
        title="Leave group?"
        description="You will need to be re-invited or re-request to join."
        confirmLabel="Leave"
        destructive
        busy={busy}
        onConfirm={() => {
          setConfirmAction(null);
          void run(
            () => chat.leaveGroup(id!).then(() => router.dismissTo("/chat")),
            true,
          );
        }}
        onClose={() => setConfirmAction(null)}
      />

      <ChatConfirmDialog
        visible={confirmAction === "clear"}
        title="Clear this conversation?"
        description="All messages will be removed from this device. You stay in this group."
        confirmLabel="Clear"
        destructive
        busy={busy}
        onConfirm={() => {
          setConfirmAction(null);
          void run(async () => {
            await chat.clearConversation(id!);
            setNotice("Chat cleared");
          });
        }}
        onClose={() => setConfirmAction(null)}
      />

      <ChatConfirmDialog
        visible={confirmAction === "delete"}
        title="Delete this conversation?"
        description="This removes the group chat and its messages from this device."
        confirmLabel="Delete"
        destructive
        busy={busy}
        onConfirm={() => {
          setConfirmAction(null);
          void run(
            async () => {
              await chat.clearConversation(id!, true);
              router.dismissTo("/chat");
            },
            true,
          );
        }}
        onClose={() => setConfirmAction(null)}
      />

      {/* Edit Group Settings Bottom Sheet */}
      <Modal
        visible={editOpen}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setEditOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.sheetOverlay}
          behavior="padding"
          automaticOffset={Platform.OS !== "web"}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setEditOpen(false)}
            accessibilityLabel="Close edit group"
          />
          <View
            style={[
              styles.obsidianSheet,
              { paddingBottom: Math.max(insets.bottom, 16) + 12 },
            ]}
          >
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Group settings</Text>
            <TextInput
              value={editTitle}
              onChangeText={setEditTitle}
              placeholder="Group name"
              placeholderTextColor="rgba(255, 255, 255, 0.36)"
              style={styles.sheetInput}
            />
            <TextInput
              value={editDescription}
              onChangeText={setEditDescription}
              placeholder="Description"
              placeholderTextColor="rgba(255, 255, 255, 0.36)"
              style={styles.sheetInput}
            />
            <TextInput
              value={editCategory}
              onChangeText={setEditCategory}
              placeholder="Category"
              placeholderTextColor="rgba(255, 255, 255, 0.36)"
              style={styles.sheetInput}
            />
            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>Public group</Text>
              <Switch
                value={editIsPublic}
                onValueChange={setEditIsPublic}
                trackColor={{ false: "#2A2A34", true: `${colors.primary}88` }}
                thumbColor={editIsPublic ? colors.primary : "#8E8E98"}
              />
            </View>
            {editIsPublic ? (
              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>Require approval to join</Text>
                <Switch
                  value={editRequiresApproval}
                  onValueChange={setEditRequiresApproval}
                  trackColor={{ false: "#2A2A34", true: `${colors.primary}88` }}
                  thumbColor={editRequiresApproval ? colors.primary : "#8E8E98"}
                />
              </View>
            ) : null}
            {editError ? (
              <Text style={{ color: colors.destructive, fontSize: 12.5 }}>
                {editError}
              </Text>
            ) : null}
            <View style={styles.editActions}>
              <Pressable
                onPress={() => setEditOpen(false)}
                disabled={busy}
                style={[styles.modalActionBtn, { backgroundColor: "#23232C" }]}
              >
                <Text style={{ color: "#FFFFFF", fontFamily: "Inter_600SemiBold" }}>
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void saveEdit()}
                disabled={busy}
                style={[styles.modalActionBtn, { backgroundColor: colors.primary }]}
              >
                {busy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={{ color: "#FFFFFF", fontFamily: "Inter_700Bold" }}>
                    Save
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  headerCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: { fontFamily: "Inter_700Bold", fontSize: 17 },
  scrollContent: {
    paddingHorizontal: 16,
    gap: 12,
  },
  profile: {
    alignItems: "center",
    paddingTop: 10,
    paddingBottom: 6,
    gap: 4,
  },
  avatar: { width: 84, height: 84, borderRadius: 42 },
  avatarImg: { width: "100%", height: "100%", borderRadius: 42 },
  avatarFallback: { alignItems: "center", justifyContent: "center" },
  avatarEditBadge: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontFamily: "Inter_700Bold",
    fontSize: 20,
    marginTop: 8,
    textAlign: "center",
  },
  metaLine: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  description: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 2,
    paddingHorizontal: 16,
  },
  quickGrid: {
    flexDirection: "row",
    gap: 8,
    marginTop: 2,
  },
  quickTile: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  quickLabel: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 12,
  },
  noticeText: {
    fontSize: 12.5,
    textAlign: "center",
    fontFamily: "Inter_500Medium",
  },
  errorText: {
    fontSize: 12.5,
    textAlign: "center",
    fontFamily: "Inter_500Medium",
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    overflow: "hidden",
  },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 12,
    paddingBottom: 6,
  },
  cardHeaderTitle: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  membersHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  onlineCountPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  onlineMiniDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#22C55E",
  },
  onlineCountText: {
    color: "#22C55E",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  memberSearchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 36,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    marginBottom: 6,
  },
  memberSearchInput: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: "Inter_400Regular",
    paddingVertical: 0,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLast: {
    borderBottomWidth: 0,
  },
  rowLabel: {
    flex: 1,
    fontSize: 14.5,
    fontFamily: "Inter_500Medium",
  },
  rowValue: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  memberAvatar: { width: 38, height: 38, borderRadius: 19 },
  memberInitials: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  memberName: {
    fontSize: 14.5,
    fontFamily: "Inter_500Medium",
  },
  roleText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  mediaHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 46,
  },
  mediaHeaderLabel: {
    fontSize: 14.5,
    fontFamily: "Inter_500Medium",
  },
  mediaHeaderRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  mediaHeaderCount: {
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  mediaStrip: {
    gap: 6,
    paddingBottom: 12,
  },
  mediaThumbTile: {
    width: 72,
    height: 72,
    borderRadius: 10,
    overflow: "hidden",
  },
  mediaThumbImg: {
    width: "100%",
    height: "100%",
  },
  mediaVideoThumb: {
    flex: 1,
    backgroundColor: "#1B1B24",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  mediaVideoDur: {
    color: "#FFFFFF",
    fontSize: 10.5,
    fontFamily: "Inter_600SemiBold",
  },
  mediaMoreTile: {
    width: 48,
    height: 72,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  mediaModalRoot: {
    flex: 1,
  },
  mediaTabBar: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
  },
  mediaTabBtn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 11,
    position: "relative",
  },
  mediaTabText: {
    fontSize: 13.5,
  },
  mediaTabIndicator: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 0,
    height: 2,
    borderRadius: 1,
  },
  mediaGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    padding: 2,
  },
  mediaGridCell: {
    width: "33.3333%",
    aspectRatio: 1,
    padding: 2,
  },
  mediaListWrap: {
    paddingHorizontal: 16,
  },
  mediaListRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  mediaDocIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  mediaItemMeta: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  mediaEmpty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    paddingVertical: 64,
    gap: 6,
  },
  mediaEmptyTitle: {
    fontSize: 15.5,
    fontFamily: "Inter_600SemiBold",
    marginTop: 4,
  },
  mediaEmptySub: {
    fontSize: 13,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
  },
  imagePreviewBackdrop: {
    flex: 1,
    backgroundColor: "#000000",
    alignItems: "center",
    justifyContent: "center",
  },
  imagePreviewClose: {
    position: "absolute",
    right: 16,
    zIndex: 10,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  imagePreviewFull: {
    width: "100%",
    height: "100%",
  },
  viewAllRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingVertical: 11,
  },
  viewAllText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  pillBtn: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  pillBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  sheetOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.72)",
    justifyContent: "flex-end",
  },
  obsidianSheet: {
    backgroundColor: "#141418",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 10,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255, 255, 255, 0.24)",
    alignSelf: "center",
    marginBottom: 4,
  },
  sheetTitle: {
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    marginBottom: 2,
  },
  inviteCodePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: "#1D1D24",
    marginBottom: 4,
  },
  inviteCodeValue: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.4,
  },
  sheetRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.08)",
  },
  sheetRowLabel: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_500Medium",
  },
  sheetInput: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
    backgroundColor: "#1D1D24",
    color: "#FFFFFF",
    paddingHorizontal: 14,
    fontSize: 14.5,
    fontFamily: "Inter_400Regular",
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 4,
  },
  switchLabel: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_500Medium",
    flex: 1,
  },
  editActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 6,
  },
  modalActionBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
});
