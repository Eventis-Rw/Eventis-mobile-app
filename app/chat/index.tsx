import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import React, { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { BlurredSheetModal, BlurredSheetSurface } from "@/components/BlurredSheet";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { ChatListRow } from "@/components/ChatListRow";
import { ChatPeekModal, type ChatPeekAction, type PeekMessageItem } from "@/components/ChatPeekModal";
import {
  ChatPopupMenu,
  type ChatMenuAnchor,
} from "@/components/ChatPopupMenu";
import {
  ChatSettingsModal,
  type ChatSettingsSection,
} from "@/components/ChatSettingsModal";
import {
  SwipeableInboxRow,
  type InboxSwipeAction,
} from "@/components/SwipeableInboxRow";
import { useAuth } from "@/context/AuthContext";
import { useChat } from "@/context/ChatContext";
import { useChatColors } from "@/hooks/useChatColors";
import {
  chatMessagePreview,
  type ChatContact,
  type ChatConversation,
  type ChatGroupSummary,
} from "@/services/chatService";
import { useAwayReplySettings } from "@/utils/chatAwayReply";
import { hapticLight, hapticRefreshDone, hapticRefreshStart } from "@/utils/haptics";

function formatPeekTime(iso?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

const InboxConversationRow = React.memo(function InboxConversationRow({
  item,
  contact,
  activityHint,
  rowBackgroundColor,
  activeSwipeId,
  onSwipeOpen,
  onOpen,
  onPeek,
  onMarkRead,
  onToggleMute,
  onDelete,
}: {
  item: ChatConversation;
  contact: ChatContact;
  activityHint?: ReturnType<ReturnType<typeof useChat>["getActivityHint"]>;
  rowBackgroundColor: string;
  activeSwipeId: string | null;
  onSwipeOpen: (id: string | null) => void;
  onOpen: (id: string) => void;
  onPeek: (conversation: ChatConversation) => void;
  onMarkRead: (conversation: ChatConversation) => void;
  onToggleMute: (conversation: ChatConversation) => void;
  onDelete: (conversation: ChatConversation) => void;
}) {
  const rowContact = useMemo(
    () =>
      item.avatarUrl && !contact.avatarUrl
        ? { ...contact, avatarUrl: item.avatarUrl }
        : contact,
    [contact, item.avatarUrl],
  );
  const handlePress = useCallback(() => {
    if (activeSwipeId === item.id) {
      onSwipeOpen(null);
      return;
    }
    onOpen(item.id);
  }, [activeSwipeId, item.id, onOpen, onSwipeOpen]);
  const handleLongPress = useCallback(() => {
    onSwipeOpen(null);
    onPeek(item);
  }, [item, onPeek, onSwipeOpen]);

  const leftActions = useMemo<InboxSwipeAction[]>(() => {
    if (item.unreadCount > 0) {
      return [
        {
          key: "read",
          label: "Read",
          icon: "checkmark-done-outline",
          backgroundColor: "#0A84FF",
          onPress: () => onMarkRead(item),
        },
      ];
    }
    return [
      {
        key: "mute",
        label: item.muted ? "Unmute" : "Mute",
        icon: item.muted ? "notifications-outline" : "notifications-off-outline",
        backgroundColor: "#0A84FF",
        onPress: () => onToggleMute(item),
      },
    ];
  }, [item, onMarkRead, onToggleMute]);

  const rightActions = useMemo<InboxSwipeAction[]>(
    () => [
      {
        key: "more",
        label: "More",
        icon: "ellipsis-horizontal",
        backgroundColor: "#2C2C2E",
        onPress: () => onPeek(item),
      },
      {
        key: "mute",
        label: item.muted ? "Unmute" : "Mute",
        icon: item.muted ? "notifications-outline" : "notifications-off-outline",
        backgroundColor: "#0A84FF",
        onPress: () => onToggleMute(item),
      },
      {
        key: "delete",
        label: "Delete",
        icon: "trash-outline",
        backgroundColor: "#FF453A",
        onPress: () => onDelete(item),
      },
    ],
    [item, onDelete, onPeek, onToggleMute],
  );

  return (
    <SwipeableInboxRow
      rowId={item.id}
      activeOpenId={activeSwipeId}
      onSwipeOpen={onSwipeOpen}
      leftActions={leftActions}
      rightActions={rightActions}
      rowBackgroundColor={rowBackgroundColor}
    >
      <ChatListRow
        contact={rowContact}
        subtitle={item.lastMessage || "Start a conversation"}
        activityHint={activityHint}
        lastMessageStatus={item.lastMessageStatus}
        time={item.lastMessageAt}
        unreadCount={item.unreadCount}
        muted={item.muted}
        onPress={handlePress}
        onLongPress={handleLongPress}
      />
    </SwipeableInboxRow>
  );
});

export default function ChatScreen() {
  const colors = useChatColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const chat = useChat();
  const { settings: awayReply, update: updateAwayReply } = useAwayReplySettings();
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsInitialSection, setSettingsInitialSection] =
    useState<ChatSettingsSection>("menu");

  const openChatSettingsModal = (initial: ChatSettingsSection = "menu") => {
    setSettingsInitialSection(initial);
    setSettingsModalOpen(true);
  };
  const menuButton = useRef<ComponentRef<typeof View>>(null);
  const [filter, setFilter] = useState<"all" | "unread" | "groups">("all");
  const [refreshing, setRefreshing] = useState(false);
  const [options, setOptions] = useState<ChatConversation | null>(null);
  const [peekLoading, setPeekLoading] = useState(false);
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ChatConversation | null>(
    null,
  );
  const [about, setAbout] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<ChatMenuAnchor>();
  const [actionError, setActionError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  // Group creation & joining state
  const [actionSheetOpen, setActionSheetOpen] = useState(false);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [joinGroupOpen, setJoinGroupOpen] = useState(false);
  const [groupTitle, setGroupTitle] = useState("");
  const [groupIsPublic, setGroupIsPublic] = useState(true);
  const [groupAvatarUri, setGroupAvatarUri] = useState<string | null>(null);
  const [titleFocused, setTitleFocused] = useState(false);
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [searchGroupQuery, setSearchGroupQuery] = useState("");
  const [inviteCodeInput, setInviteCodeInput] = useState("");
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupModalError, setGroupModalError] = useState<string | null>(null);
  const [joinSuccessNotice, setJoinSuccessNotice] = useState<string | null>(null);

  // Real group discovery: searches the actual backend, debounced as the user types.
  const [groupResults, setGroupResults] = useState<ChatGroupSummary[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [groupsSearchError, setGroupsSearchError] = useState<string | null>(null);

  const searchGroupsFn = chat.searchGroups;
  const searchUsersFn = chat.searchUsers;

  useEffect(() => {
    if (!joinGroupOpen) return;
    let active = true;
    setGroupsLoading(true);
    setGroupsSearchError(null);
    const timeout = setTimeout(() => {
      void searchGroupsFn({ query: searchGroupQuery.trim() || undefined, limit: 30 })
        .then((result) => {
          if (active) setGroupResults(result.items);
        })
        .catch((err) => {
          if (active)
            setGroupsSearchError(
              err instanceof Error ? err.message : "Could not load groups.",
            );
        })
        .finally(() => {
          if (active) setGroupsLoading(false);
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [joinGroupOpen, searchGroupQuery, searchGroupsFn]);

  // Add Members search: looks up every Eventis account, not just existing contacts.
  const [memberSearchQuery, setMemberSearchQuery] = useState("");
  const [memberSearchResults, setMemberSearchResults] = useState<ChatContact[]>([]);
  const [memberSearchLoading, setMemberSearchLoading] = useState(false);
  const [memberSearchError, setMemberSearchError] = useState<string | null>(null);
  const [selectedMemberProfiles, setSelectedMemberProfiles] = useState<Map<string, ChatContact>>(new Map());

  useEffect(() => {
    if (!createGroupOpen) return;
    const needle = memberSearchQuery.trim();
    if (!needle) {
      setMemberSearchResults([]);
      setMemberSearchLoading(false);
      setMemberSearchError(null);
      return;
    }
    let active = true;
    setMemberSearchLoading(true);
    setMemberSearchError(null);
    const timeout = setTimeout(() => {
      void searchUsersFn(needle, 1)
        .then((result) => {
          if (active) setMemberSearchResults(result.items);
        })
        .catch((err) => {
          if (active)
            setMemberSearchError(
              err instanceof Error ? err.message : "Could not search Eventis users.",
            );
        })
        .finally(() => {
          if (active) setMemberSearchLoading(false);
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [createGroupOpen, memberSearchQuery, searchUsersFn]);

  const availableContacts = useMemo(
    () =>
      chat.contacts.filter(
        (c) =>
          (!user?.id || c.id !== user.id) &&
          !c.blocked &&
          !c.isGroup &&
          !c.id.startsWith("group:") &&
          !c.id.startsWith("phone:") &&
          c.isEventisUser !== false,
      ),
    [chat.contacts, user?.id],
  );

  // Known contacts by default; once the admin searches, show every matching Eventis account.
  const memberPickerContacts = useMemo(() => {
    const needle = memberSearchQuery.trim().toLowerCase();
    if (!needle) return availableContacts;
    const known = new Set(availableContacts.map((c) => c.id));
    return [
      ...availableContacts.filter((c) =>
        c.name.toLowerCase().includes(needle) ||
        (c.username && c.username.toLowerCase().includes(needle)) ||
        (c.phone && c.phone.includes(needle)),
      ),
      ...memberSearchResults.filter(
        (c) => (!user?.id || c.id !== user.id) && !c.blocked && !known.has(c.id),
      ),
    ];
  }, [availableContacts, memberSearchQuery, memberSearchResults, user?.id]);

  const pickGroupAvatar = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]?.uri) {
        setGroupAvatarUri(result.assets[0].uri);
      }
    } catch (e) {
      console.warn("Avatar picker cancelled or error:", e);
    }
  };

  const resetCreateGroupForm = useCallback(() => {
    setCreateGroupOpen(false);
    setMemberSearchQuery("");
    setMemberSearchResults([]);
    setMemberSearchError(null);
    setGroupTitle("");
    setGroupIsPublic(true);
    setGroupAvatarUri(null);
    setTitleFocused(false);
    setSelectedMembers([]);
    setSelectedMemberProfiles(new Map());
    setGroupModalError(null);
  }, []);

  const handleCreateGroup = async () => {
    const trimmedTitle = groupTitle.trim();
    if (!trimmedTitle) {
      setGroupModalError("Please enter a group name.");
      return;
    }
    if (trimmedTitle.length < 3) {
      setGroupModalError("Group name must be at least 3 characters.");
      return;
    }
    if (trimmedTitle.length > 50) {
      setGroupModalError("Group name cannot exceed 50 characters.");
      return;
    }
    setGroupBusy(true);
    setGroupModalError(null);
    try {
      const convo = await chat.createGroup(trimmedTitle, selectedMembers, {
        isPublic: groupIsPublic,
        requiresApproval: false,
      });
      if (groupAvatarUri) {
        try {
          await chat.updateGroupAvatar(convo.id, groupAvatarUri);
        } catch (avatarErr) {
          console.warn("Could not set group avatar:", avatarErr);
        }
      }
      resetCreateGroupForm();
      setTimeout(() => {
        router.push({
          pathname: "/chat/[id]",
          params: { id: convo.id },
        });
      }, 100);
    } catch (err) {
      setGroupModalError(err instanceof Error ? err.message : "Could not create group.");
    } finally {
      setGroupBusy(false);
    }
  };

  const openCreateGroupWithName = (name: string) => {
    setJoinGroupOpen(false);
    resetCreateGroupForm();
    setGroupTitle(name);
    setTimeout(() => setCreateGroupOpen(true), Platform.OS === "ios" ? 180 : 0);
  };

  const handleJoinByInviteCode = async () => {
    const code = inviteCodeInput.trim();
    if (!code) {
      setGroupModalError("Enter an invite code first.");
      return;
    }
    setGroupBusy(true);
    setGroupModalError(null);
    setJoinSuccessNotice(null);
    try {
      const convo = await chat.joinGroupByInviteCode(code);
      if (convo.myStatus === "PENDING_APPROVAL") {
        setInviteCodeInput("");
        setJoinSuccessNotice(`Your request to join "${convo.title || "the group"}" was sent for approval.`);
        return;
      }
      setJoinGroupOpen(false);
      setInviteCodeInput("");
      setSearchGroupQuery("");
      setJoinSuccessNotice(null);
      setTimeout(() => {
        router.push({
          pathname: "/chat/[id]",
          params: { id: convo.id },
        });
      }, 100);
    } catch (err) {
      setGroupModalError(
        err instanceof Error ? err.message : "Could not join with that invite code.",
      );
    } finally {
      setGroupBusy(false);
    }
  };

  const handleJoinGroup = async (group: ChatGroupSummary) => {
    setGroupBusy(true);
    setGroupModalError(null);
    try {
      const convo = await chat.joinGroupById(group.id);
      if (convo.myStatus === "PENDING_APPROVAL") {
        setJoinSuccessNotice(`Your request to join "${group.title}" was sent for approval.`);
        return;
      }
      setJoinGroupOpen(false);
      setSearchGroupQuery("");
      setJoinSuccessNotice(null);
      setTimeout(() => {
        router.push({
          pathname: "/chat/[id]",
          params: { id: convo.id },
        });
      }, 100);
    } catch (err) {
      setGroupModalError(err instanceof Error ? err.message : "Could not join group.");
    } finally {
      setGroupBusy(false);
    }
  };

  const toggleMemberSelection = (contact: ChatContact) => {
    setSelectedMembers((prev) => {
      const isSelected = prev.includes(contact.id);
      if (isSelected) {
        setSelectedMemberProfiles((map) => {
          const next = new Map(map);
          next.delete(contact.id);
          return next;
        });
        return prev.filter((id) => id !== contact.id);
      } else {
        setSelectedMemberProfiles((map) => {
          const next = new Map(map);
          next.set(contact.id, contact);
          return next;
        });
        return [...prev, contact.id];
      }
    });
  };

  const removeSelectedMember = (contactId: string) => {
    setSelectedMembers((prev) => prev.filter((id) => id !== contactId));
    setSelectedMemberProfiles((map) => {
      const next = new Map(map);
      next.delete(contactId);
      return next;
    });
  };

  const totalUnread = useMemo(
    () => chat.conversations.filter((curr) => (curr.unreadCount || 0) > 0).length,
    [chat.conversations],
  );
  const totalGroups = useMemo(
    () => chat.conversations.filter((curr) => Boolean(curr.isGroup)).length,
    [chat.conversations],
  );

  // Real data: only include other contacts who are genuinely online and not blocked
  const activeContacts = useMemo(() => {
    const list: ChatContact[] = [];
    const seen = new Set<string>();
    const selfId = user?.id;

    for (const c of chat.contacts) {
      if (
        c.isOnline &&
        !c.blocked &&
        !c.isGroup &&
        !c.id.startsWith("group:") &&
        (!selfId || c.id !== selfId) &&
        !seen.has(c.id)
      ) {
        seen.add(c.id);
        list.push(c);
      }
    }

    for (const conv of chat.conversations) {
      if (conv.isGroup) continue;
      const c = chat.getContact(conv.contactId);
      if (
        c &&
        c.isOnline &&
        !c.blocked &&
        !c.isGroup &&
        !c.id.startsWith("group:") &&
        (!selfId || c.id !== selfId) &&
        !seen.has(c.id)
      ) {
        seen.add(c.id);
        list.push(c);
      }
    }

    return list;
  }, [chat.contacts, chat.conversations, chat.getContact, user?.id]);

  const syncContacts = async () => {
    if (syncing) return;
    setSyncing(true);
    setActionError(null);
    setSyncNotice(null);
    try {
      const count = await chat.syncDeviceContacts();
      setSyncNotice(
        count
          ? `Found ${count} phone contact${count === 1 ? "" : "s"}.`
          : "Your phone contacts are already up to date.",
      );
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : "Contacts could not be synced.",
      );
    } finally {
      setSyncing(false);
    }
  };

  const run = async (action: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await action();
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : "Please try again.",
      );
    }
  };

  const conversations = useMemo(() => {
    const base = chat.conversations.filter(
      (item) => item.isGroup || !user?.id || item.contactId !== user.id,
    );
    if (filter === "unread") return base.filter((item) => item.unreadCount > 0);
    if (filter === "groups") return base.filter((item) => Boolean(item.isGroup));
    return base;
  }, [chat.conversations, filter, user?.id]);

  const {
    getContact: chatGetContact,
    getActivityHint: chatGetActivityHint,
    loadMessages: chatLoadMessages,
    markConversationRead: chatMarkConversationRead,
    setMuted: chatSetMuted,
  } = chat;

  const openConversation = useCallback(
    (conversationId: string) => {
      setOpenSwipeId(null);
      router.navigate({
        pathname: "/chat/[id]",
        params: { id: conversationId },
      });
    },
    [router],
  );

  const handlePeekConversation = useCallback(
    (conversation: ChatConversation) => {
      hapticLight();
      setOpenSwipeId(null);
      setOptions(conversation);
      setPeekLoading(true);
      void chatLoadMessages(conversation.id)
        .catch(() => {})
        .finally(() => setPeekLoading(false));
    },
    [chatLoadMessages],
  );

  const handleSwipeMarkRead = useCallback(
    (conversation: ChatConversation) => {
      void chatMarkConversationRead(conversation.id).catch((err) => {
        setActionError(err instanceof Error ? err.message : "Could not mark as read.");
      });
    },
    [chatMarkConversationRead],
  );

  const handleSwipeToggleMute = useCallback(
    (conversation: ChatConversation) => {
      void chatSetMuted(conversation.id, !conversation.muted).catch((err) => {
        setActionError(err instanceof Error ? err.message : "Could not update mute setting.");
      });
    },
    [chatSetMuted],
  );

  const keyExtractorConversation = useCallback(
    (item: ChatConversation) => item.id,
    [],
  );

  const renderConversationItem = useCallback(
    ({ item }: { item: ChatConversation }) => {
      const contact = chatGetContact(item.contactId);
      if (!contact) return null;
      return (
        <InboxConversationRow
          item={item}
          contact={contact}
          activityHint={chatGetActivityHint(item.id, Boolean(item.isGroup))}
          rowBackgroundColor={colors.background}
          activeSwipeId={openSwipeId}
          onSwipeOpen={setOpenSwipeId}
          onOpen={openConversation}
          onPeek={handlePeekConversation}
          onMarkRead={handleSwipeMarkRead}
          onToggleMute={handleSwipeToggleMute}
          onDelete={setConfirmDelete}
        />
      );
    },
    [
      chatGetActivityHint,
      chatGetContact,
      colors.background,
      handlePeekConversation,
      handleSwipeMarkRead,
      handleSwipeToggleMute,
      openConversation,
      openSwipeId,
    ],
  );

  const handleInboxScrollBeginDrag = useCallback(() => {
    setOpenSwipeId((current) => (current ? null : current));
  }, []);

  const peekContact = options ? chatGetContact(options.contactId) : undefined;
  const peekIsGroup = Boolean(
    options?.isGroup || peekContact?.isGroup || peekContact?.id.startsWith("group:"),
  );
  const peekMessages = useMemo<PeekMessageItem[]>(() => {
    if (!options) return [];
    const list = chat.messagesByConversation[options.id] ?? [];
    // ChatContext stores messages oldest->newest (or newest->oldest depending on source); sort chronologically so bottom is latest.
    const sorted = [...list].sort(
      (a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt),
    );
    return sorted.slice(-7).map((msg) => {
      const sender =
        peekIsGroup && msg.direction === "incoming" && msg.senderId
          ? chatGetContact(msg.senderId)?.name
          : undefined;
      return {
        id: msg.id,
        text: msg.deleted ? "This message was deleted" : chatMessagePreview(msg),
        own: msg.direction === "outgoing",
        timeLabel: formatPeekTime(msg.sentAt),
        senderName: sender,
      };
    });
  }, [chat.messagesByConversation, chatGetContact, options, peekIsGroup]);

  const peekActions = useMemo<ChatPeekAction[]>(() => {
    if (!options) return [];
    const target = options;
    const list: ChatPeekAction[] = [
      {
        label: "Open chat",
        icon: "chatbubble-outline",
        onPress: () => openConversation(target.id),
      },
    ];
    if (target.unreadCount > 0) {
      list.push({
        label: "Mark as read",
        icon: "checkmark-done-outline",
        onPress: () => void run(() => chat.markConversationRead(target.id)),
      });
    }
    list.push({
      label: target.muted ? "Unmute notifications" : "Mute notifications",
      icon: target.muted ? "notifications-outline" : "notifications-off-outline",
      onPress: () => void run(() => chat.setMuted(target.id, !target.muted)),
    });
    if (peekContact) {
      list.push({
        label: peekIsGroup ? "Group info" : "View contact",
        icon: peekIsGroup ? "people-outline" : "person-circle-outline",
        onPress: () =>
          peekIsGroup
            ? router.push({ pathname: "/chat/group-info", params: { id: target.id } })
            : router.push({
                pathname: "/chat/contact/[id]",
                params: { id: peekContact.id, conversationId: target.id },
              }),
      });
    }
    if (chat.isDemoMode) {
      list.push({
        label: "Receive a demo message",
        icon: "flask-outline",
        onPress: () => void run(() => chat.simulateIncoming(target.id)),
      });
    }
    list.push({
      label: "Delete conversation",
      icon: "trash-outline",
      destructive: true,
      onPress: () => setConfirmDelete(target),
    });
    return list;
  }, [chat, openConversation, options, peekContact, peekIsGroup, router]);

  const inboxListContentStyle = useMemo(
    () => ({
      paddingTop: 4,
      paddingBottom: insets.bottom + 98,
      flexGrow: 1,
    }),
    [insets.bottom],
  );

  const onRefreshInbox = useCallback(async () => {
    hapticRefreshStart();
    setRefreshing(true);
    let succeeded = false;
    try {
      await chat.refresh();
      succeeded = true;
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Could not refresh chats.");
    } finally {
      setRefreshing(false);
      if (succeeded) hapticRefreshDone();
    }
  }, [chat]);
  const search = () => router.push("/chat/search");
  const back = () =>
    router.canGoBack() ? router.back() : router.replace("/(tabs)");
  const openMenu = () => {
    if (!menuButton.current) {
      setAbout(true);
      return;
    }
    menuButton.current.measureInWindow((x, y, width, height) => {
      setMenuAnchor({ x, y, width, height });
      setAbout(true);
    });
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={styles.workspace}>
        {/* Unified Social Media Navigation Header */}
        <View
          style={[
            styles.header,
            {
              paddingTop: insets.top + 6,
              backgroundColor: colors.background,
            },
          ]}
        >
          <View style={styles.topNavRow}>
            <View style={styles.navLeft}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Return to Eventis"
                onPress={back}
                style={[
                  styles.headerIconBtn,
                  {
                    backgroundColor: colors.secondary,
                    borderWidth: 1,
                    borderColor: colors.border,
                  },
                ]}
                hitSlop={8}
              >
                <Ionicons
                  name="chevron-back"
                  size={20}
                  color={colors.foreground}
                />
              </Pressable>
              <View style={styles.titleWrap}>
                <Text style={[styles.headerTitle, { color: colors.foreground }]}>
                  Messages
                </Text>
                {totalUnread > 0 ? (
                  <View style={[styles.unreadCountBadge, { backgroundColor: colors.primary }]}>
                    <Text style={[styles.unreadCountBadgeText, { color: colors.primaryForeground }]}>
                      {totalUnread > 99 ? "99+" : totalUnread}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            <View style={styles.navRight}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Chat settings"
                onPress={() => openChatSettingsModal("menu")}
                style={({ pressed }) => [
                  styles.headerIconBtn,
                  {
                    backgroundColor: colors.secondary,
                    borderWidth: 1,
                    borderColor: awayReply.enabled
                      ? "rgba(10, 132, 255, 0.45)"
                      : colors.border,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
              >
                <Ionicons
                  name="settings-outline"
                  size={19}
                  color={awayReply.enabled ? colors.primary : colors.foreground}
                />
                {awayReply.enabled ? (
                  <View
                    style={[
                      styles.settingsActiveDot,
                      {
                        backgroundColor: colors.primary,
                        borderColor: colors.background,
                      },
                    ]}
                  />
                ) : null}
              </Pressable>
              <Pressable
                ref={menuButton}
                accessibilityRole="button"
                accessibilityLabel="Chat options"
                onPress={openMenu}
                style={({ pressed }) => [
                  styles.headerIconBtn,
                  {
                    backgroundColor: colors.secondary,
                    borderWidth: 1,
                    borderColor: colors.border,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
              >
                <Ionicons
                  name="ellipsis-horizontal"
                  size={19}
                  color={colors.foreground}
                />
              </Pressable>
            </View>
          </View>

          {/* Integrated Search Bar sharing the page */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search contacts and messages"
            onPress={search}
            style={[
              styles.search,
              {
                backgroundColor: colors.secondary,
              },
            ]}
          >
            <Ionicons
              name="search-outline"
              size={18}
              color={colors.mutedForeground}
            />
            <Text
              numberOfLines={1}
              style={[styles.searchText, { color: colors.mutedForeground }]}
            >
              Search chats or people...
            </Text>
          </Pressable>

          {/* Filter Chips Bar */}
          <View style={styles.filters}>
            {(
              [
                { key: "all", label: "All" },
                { key: "unread", label: totalUnread > 0 ? `Unread (${totalUnread > 99 ? "99+" : totalUnread})` : "Unread" },
                { key: "groups", label: totalGroups > 0 ? `Groups (${totalGroups})` : "Groups" },
              ] as const
            ).map((tab) => {
              const selected = filter === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  onPress={() => setFilter(tab.key)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  style={({ pressed }) => [
                    styles.chip,
                    {
                      backgroundColor: selected ? colors.primary : colors.secondary,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: selected ? colors.primary : colors.border,
                      opacity: pressed ? 0.82 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      {
                        color: selected ? colors.primaryForeground : colors.mutedForeground,
                        fontFamily: selected ? "Inter_700Bold" : "Inter_500Medium",
                      },
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
            {chat.isDemoMode ? (
              <Text style={[styles.demoLabel, { color: colors.mutedForeground }]}>
                Local demo
              </Text>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Sync phone contacts"
                disabled={syncing}
                onPress={() => void syncContacts()}
                style={({ pressed }) => [
                  styles.chip,
                  {
                    backgroundColor: colors.secondary,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: colors.border,
                    marginLeft: "auto",
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                {syncing ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Ionicons name="sync-outline" size={14} color={colors.primary} />
                )}
                <Text style={[styles.chipText, { color: colors.primary, fontFamily: "Inter_600SemiBold" }]}>
                  Sync
                </Text>
              </Pressable>
            )}
          </View>
        </View>

        {awayReply.enabled ? (
          <View
            style={[
              styles.awayBanner,
              {
                backgroundColor: "rgba(10, 132, 255, 0.11)",
                borderColor: "rgba(10, 132, 255, 0.28)",
              },
            ]}
          >
            <Pressable
              onPress={() => openChatSettingsModal("away")}
              accessibilityRole="button"
              accessibilityLabel="Manage away quick reply"
              style={styles.awayBannerMain}
            >
              <Ionicons name="moon" size={14} color={colors.primary} />
              <Text
                numberOfLines={1}
                style={[styles.awayBannerText, { color: colors.foreground }]}
              >
                Away auto-reply is on
              </Text>
            </Pressable>
            <Pressable
              onPress={() => updateAwayReply({ enabled: false })}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Turn off away auto-reply"
            >
              <Text style={[styles.awayBannerOff, { color: colors.primary }]}>
                Turn off
              </Text>
            </Pressable>
          </View>
        ) : null}

        {syncNotice ? (
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.notice, { color: colors.mutedForeground }]}
          >
            {syncNotice}
          </Text>
        ) : null}
        {actionError || chat.error ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry loading chats"
            onPress={() => void run(chat.refresh)}
            style={styles.notice}
          >
            <Text
              accessibilityLiveRegion="polite"
              style={{ color: colors.destructive }}
            >
              {actionError ?? chat.error} Tap to retry.
            </Text>
          </Pressable>
        ) : null}

        {chat.isLoading ? (
          <View style={styles.skeletonList}>
            {[0, 1, 2, 3, 4].map((idx) => (
              <View key={idx} style={styles.skeletonRow}>
                <View style={styles.skeletonAvatar} />
                <View style={styles.skeletonCopy}>
                  <View style={[styles.skeletonLine, { width: idx % 2 === 0 ? "44%" : "56%" }]} />
                  <View style={[styles.skeletonLine, { width: idx % 2 === 0 ? "78%" : "64%", height: 11 }]} />
                </View>
              </View>
            ))}
          </View>
        ) : (
          <FlatList
            data={conversations}
            extraData={openSwipeId}
            keyExtractor={keyExtractorConversation}
            initialNumToRender={16}
            maxToRenderPerBatch={14}
            updateCellsBatchingPeriod={16}
            windowSize={11}
            removeClippedSubviews={Platform.OS === "android"}
            onScrollBeginDrag={handleInboxScrollBeginDrag}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => void onRefreshInbox()}
                tintColor={colors.primary}
                colors={[colors.primary]}
                progressBackgroundColor="#151519"
              />
            }
            contentContainerStyle={inboxListContentStyle}
            renderItem={renderConversationItem}
            ListHeaderComponent={
              chat.justJoinedContacts.length > 0 ? (
                <View style={[styles.newlyJoinedSection, { borderBottomColor: colors.border }]}>
                  <View style={styles.newlyJoinedHeader}>
                    <Ionicons name="person-add" size={12} color={colors.primary} />
                    <Text style={[styles.newlyJoinedTitle, { color: colors.mutedForeground }]}>
                      Newly joined ({chat.justJoinedContacts.length})
                    </Text>
                  </View>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.newlyJoinedScroll}
                  >
                    {chat.justJoinedContacts.map((contact) => (
                      <Pressable
                        key={contact.id}
                        style={styles.newlyJoinedItem}
                        onPress={() => {
                          void chat.startConversation(contact.id).then((convo) => {
                            router.navigate({ pathname: "/chat/[id]", params: { id: convo.id } });
                          });
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`Chat with ${contact.name}, just joined Eventis`}
                      >
                        <View style={styles.activeAvatarBox}>
                          {contact.avatarUrl ? (
                            <Image source={{ uri: contact.avatarUrl }} style={styles.activeAvatarImg} resizeMode="cover" />
                          ) : (
                            <View
                              style={[
                                styles.activeAvatarImg,
                                styles.activeAvatarFallback,
                                { backgroundColor: colors.secondary },
                              ]}
                            >
                              <Ionicons name="person" size={20} color={colors.mutedForeground} />
                            </View>
                          )}
                          <View
                            style={[
                              styles.newlyJoinedBadge,
                              { backgroundColor: colors.primary, borderColor: colors.card },
                            ]}
                          >
                            <Ionicons name="people" size={8} color={colors.primaryForeground} />
                          </View>
                        </View>
                        <Text
                          style={[styles.activeContactName, { color: colors.foreground }]}
                          numberOfLines={1}
                        >
                          {contact.name.split(" ")[0]}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                </View>
              ) : undefined
            }
            ListEmptyComponent={
              <View style={styles.empty}>
                <View style={styles.emptyIconCircle}>
                  <Ionicons
                    name={
                      filter === "unread"
                        ? "checkmark-done-outline"
                        : filter === "groups"
                          ? "people-outline"
                          : "chatbubbles-outline"
                    }
                    size={32}
                    color={colors.primary}
                  />
                </View>
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  {filter === "unread"
                    ? "You're all caught up"
                    : filter === "groups"
                      ? "No group chats yet"
                      : "Start a conversation"}
                </Text>
                <Text
                  style={[styles.emptyText, { color: colors.mutedForeground }]}
                >
                  {filter === "unread"
                    ? "Your unread chats will appear here."
                    : filter === "groups"
                      ? "Create a group or discover public event communities."
                      : "Find a contact on Eventis and say hello."}
                </Text>
                <Pressable
                  onPress={filter === "groups" ? () => setActionSheetOpen(true) : search}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.emptyCtaBtn,
                    { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
                  ]}
                >
                  <Ionicons
                    name={filter === "groups" ? "people" : "search"}
                    size={16}
                    color={colors.primaryForeground}
                  />
                  <Text style={[styles.emptyCtaText, { color: colors.primaryForeground }]}>
                    {filter === "groups" ? "Create or Join Group" : "Find a contact"}
                  </Text>
                </Pressable>
              </View>
            }
          />
        )}

        {/* Large Floating '+' New Chat / Group Button */}
        <Pressable
          onPress={() => setActionSheetOpen(true)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="New chat or group"
          style={({ pressed }) => [
            styles.fab,
            {
              bottom: Math.max(insets.bottom, 16) + 14,
              backgroundColor: "#0A84FF",
              opacity: pressed ? 0.86 : 1,
              transform: [{ scale: pressed ? 0.94 : 1 }],
            },
          ]}
        >
          <Ionicons name="add" size={34} color="#FFFFFF" />
        </Pressable>
      </View>

      {/* Start Chat / Group Action Sheet Bottom Sheet */}
      <BlurredSheetModal
        visible={actionSheetOpen}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setActionSheetOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setActionSheetOpen(false)}
            accessibilityLabel="Dismiss actions"
          />
          <BlurredSheetSurface
            style={[
              styles.modalSheet,
              {
                paddingBottom: Math.max(insets.bottom, 16) + 12,
              },
            ]}
          >
            <View style={styles.sheetHandle} />
            <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
              Start a Conversation
            </Text>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New direct message"
              onPress={() => {
                setActionSheetOpen(false);
                search();
              }}
              style={[styles.actionOption, { borderBottomColor: colors.border }]}
            >
              <View
                style={[
                  styles.actionOptionIcon,
                  { backgroundColor: colors.secondary },
                ]}
              >
                <Ionicons
                  name="chatbubble-ellipses-outline"
                  size={22}
                  color={colors.primary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.actionOptionTitle, { color: colors.foreground }]}>
                  New Direct Message
                </Text>
                <Text
                  style={[styles.actionOptionDesc, { color: colors.mutedForeground }]}
                >
                  Chat with one person privately
                </Text>
              </View>
              <Ionicons
                name="chevron-forward"
                size={18}
                color={colors.mutedForeground}
              />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Create a new group"
              onPress={() => {
                setActionSheetOpen(false);
                resetCreateGroupForm();
                setTimeout(() => setCreateGroupOpen(true), Platform.OS === "ios" ? 180 : 0);
              }}
              style={[styles.actionOption, { borderBottomColor: colors.border }]}
            >
              <View
                style={[
                  styles.actionOptionIcon,
                  { backgroundColor: colors.secondary },
                ]}
              >
                <Ionicons name="people-outline" size={22} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.actionOptionTitle, { color: colors.foreground }]}>
                  New Group Chat
                </Text>
                <Text
                  style={[styles.actionOptionDesc, { color: colors.mutedForeground }]}
                >
                  Create a group and add friends
                </Text>
              </View>
              <Ionicons
                name="chevron-forward"
                size={18}
                color={colors.mutedForeground}
              />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Explore and join groups"
              onPress={() => {
                setActionSheetOpen(false);
                setSearchGroupQuery("");
                setGroupModalError(null);
                setJoinSuccessNotice(null);
                setTimeout(() => setJoinGroupOpen(true), Platform.OS === "ios" ? 180 : 0);
              }}
              style={[styles.actionOption, { borderBottomColor: "transparent" }]}
            >
              <View
                style={[
                  styles.actionOptionIcon,
                  { backgroundColor: colors.secondary },
                ]}
              >
                <Ionicons name="compass-outline" size={22} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.actionOptionTitle, { color: colors.foreground }]}>
                  Explore & Join Groups
                </Text>
                <Text
                  style={[styles.actionOptionDesc, { color: colors.mutedForeground }]}
                >
                  Search group name (e.g. Chelsea, Arsenal, Fiesta)
                </Text>
              </View>
              <Ionicons
                name="chevron-forward"
                size={18}
                color={colors.mutedForeground}
              />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              onPress={() => setActionSheetOpen(false)}
              style={[styles.cancelBtn, { backgroundColor: colors.secondary }]}
            >
              <Text style={[styles.cancelBtnText, { color: colors.foreground }]}>
                Cancel
              </Text>
            </Pressable>
          </BlurredSheetSurface>
        </View>
      </BlurredSheetModal>

      {/* Create Group Modal */}
      <BlurredSheetModal
        visible={createGroupOpen}
        animationType="slide"
        transparent
        statusBarTranslucent
        onRequestClose={resetCreateGroupForm}
      >
        <KeyboardAvoidingView
          behavior="padding"
          automaticOffset={Platform.OS !== "web"}
          style={styles.modalOverlay}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={resetCreateGroupForm}
            accessibilityLabel="Close modal"
          />

          <BlurredSheetSurface style={styles.customGroupSheet}>
            {/* Sheet Handle */}
            <View style={styles.sheetHandle} />

            {/* Top Bar with Title & Close */}
            <View style={styles.sheetTopBar}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.customSheetTitle, { color: colors.foreground }]}>
                  New Group
                </Text>
                <Text style={{ color: colors.mutedForeground, fontSize: 12, fontFamily: "Inter_400Regular" }}>
                  Create a community or event chat
                </Text>
              </View>
              <Pressable
                onPress={resetCreateGroupForm}
                style={[styles.customCloseBtn, { backgroundColor: colors.isDark ? "#22232A" : "#F1F5F9" }]}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <Ionicons name="close" size={18} color={colors.foreground} />
              </Pressable>
            </View>

            {/* Group Identity Hero Card - ALWAYS VISIBLE */}
            <View
              style={[
                styles.groupHeroCard,
                {
                  backgroundColor: colors.isDark ? "#181920" : "#F8FAFC",
                  borderColor: titleFocused
                    ? colors.primary
                    : groupModalError && !groupTitle.trim()
                      ? colors.destructive
                      : colors.isDark
                        ? "#272832"
                        : "#E2E8F0",
                },
              ]}
            >
              <Pressable
                onPress={() => void pickGroupAvatar()}
                accessibilityRole="button"
                accessibilityLabel="Choose group photo"
                style={styles.avatarPickerWrap}
              >
                {groupAvatarUri ? (
                  <View style={styles.avatarPickerCircle}>
                    <Image source={{ uri: groupAvatarUri }} style={styles.avatarPickerImg} />
                    <View style={[styles.avatarEditBadge, { backgroundColor: colors.primary }]}>
                      <Ionicons name="pencil" size={10} color={colors.primaryForeground} />
                    </View>
                  </View>
                ) : (
                  <View
                    style={[
                      styles.avatarPickerCircle,
                      {
                        backgroundColor: colors.isDark ? "#242530" : "#EEF2F6",
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Ionicons name="camera" size={22} color={colors.primary} />
                    <View style={[styles.avatarEditBadge, { backgroundColor: colors.primary }]}>
                      <Ionicons name="add" size={11} color={colors.primaryForeground} />
                    </View>
                  </View>
                )}
                <Text style={[styles.avatarPickerLabel, { color: colors.mutedForeground }]}>
                  {groupAvatarUri ? "Change photo" : "Group photo"}
                </Text>
              </Pressable>

              <View style={styles.groupHeroInputCol}>
                <View style={styles.groupNameHeaderRow}>
                  <Text style={[styles.heroInputLabel, { color: colors.primary }]}>
                    GROUP NAME <Text style={{ color: colors.destructive }}>*</Text>
                  </Text>
                  <Text style={[styles.charCountText, { color: colors.mutedForeground }]}>
                    {groupTitle.length}/50
                  </Text>
                </View>

                <TextInput
                  value={groupTitle}
                  onChangeText={(text) => {
                    setGroupTitle(text);
                    if (groupModalError) setGroupModalError(null);
                  }}
                  onFocus={() => setTitleFocused(true)}
                  onBlur={() => setTitleFocused(false)}
                  placeholder="e.g. Kigali Nightlife, Tech Kigali"
                  placeholderTextColor={colors.isDark ? "#71717A" : "#94A3B8"}
                  maxLength={50}
                  style={[
                    styles.heroTitleInput,
                    {
                      color: colors.foreground,
                      backgroundColor: colors.isDark ? "#121318" : "#FFFFFF",
                      borderColor: titleFocused
                        ? colors.primary
                        : colors.isDark
                          ? "#2E303D"
                          : "#CBD5E1",
                    },
                  ]}
                />
              </View>
            </View>

            {/* Privacy: Public or Private */}
            <View
              style={[
                styles.privacyCard,
                {
                  backgroundColor: colors.isDark ? "#181920" : "#F8FAFC",
                  borderColor: colors.isDark ? "#282935" : "#E2E8F0",
                  marginTop: 14,
                },
              ]}
            >
              <Pressable
                onPress={() => setGroupIsPublic((v) => !v)}
                style={styles.privacyRow}
              >
                <View
                  style={[
                    styles.privacyIconWrap,
                    {
                      backgroundColor: groupIsPublic
                        ? "rgba(10, 132, 255,0.12)"
                        : colors.isDark
                          ? "#262732"
                          : "#E2E8F0",
                    },
                  ]}
                >
                  <Ionicons
                    name={groupIsPublic ? "globe" : "lock-closed"}
                    size={18}
                    color={groupIsPublic ? colors.primary : colors.mutedForeground}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.privacyTitle, { color: colors.foreground }]}>
                    {groupIsPublic ? "Public Group" : "Private Group"}
                  </Text>
                  <Text style={[styles.privacySubtitle, { color: colors.mutedForeground }]}>
                    {groupIsPublic
                      ? "Anyone can discover & join via search"
                      : "Invite-only, hidden from search results"}
                  </Text>
                </View>
                <View
                  style={[
                    styles.checkbox,
                    {
                      borderColor: groupIsPublic ? colors.primary : colors.mutedForeground,
                      backgroundColor: groupIsPublic ? colors.primary : "transparent",
                    },
                  ]}
                >
                  {groupIsPublic ? <Ionicons name="checkmark" size={14} color={colors.primaryForeground} /> : null}
                </View>
              </Pressable>
            </View>

            {/* Members Selection */}
            <View style={{ flex: 1 }}>
                {/* Notice when no members are selected yet */}
                {selectedMembers.length === 0 ? (
                  <View
                    style={[
                      styles.memberRequirementCard,
                      {
                        backgroundColor: colors.isDark ? "#181920" : "#F8FAFC",
                        borderColor: colors.isDark ? "#282935" : "#E2E8F0",
                      },
                    ]}
                  >
                    <Ionicons name="people-outline" size={18} color={colors.primary} />
                    <Text
                      style={[
                        styles.memberRequirementText,
                        { color: colors.isDark ? "#CBD5E1" : "#475569" },
                      ]}
                    >
                      Optional — select contacts now or invite people after creating.
                    </Text>
                  </View>
                ) : null}

                {/* Selected members chips */}
                {selectedMembers.length > 0 ? (
                  <View style={styles.selectedMembersContainer}>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.selectedMembersScroll}
                      keyboardShouldPersistTaps="handled"
                    >
                      {selectedMembers.map((memberId) => {
                        const profile =
                          selectedMemberProfiles.get(memberId) || chat.getContact(memberId);
                        const name = profile?.name || "Member";
                        return (
                          <View
                            key={memberId}
                            style={[
                              styles.selectedMemberChip,
                              {
                                backgroundColor: colors.isDark ? "#181920" : "#F1F5F9",
                                borderColor: colors.isDark ? "#282935" : "#CBD5E1",
                              },
                            ]}
                          >
                            {profile?.avatarUrl ? (
                              <Image source={{ uri: profile.avatarUrl }} style={styles.selectedMemberAvatar} />
                            ) : (
                              <View
                                style={[
                                  styles.selectedMemberAvatar,
                                  {
                                    backgroundColor: colors.primary,
                                    alignItems: "center",
                                    justifyContent: "center",
                                  },
                                ]}
                              >
                                <Ionicons name="person" size={12} color={colors.primaryForeground} />
                              </View>
                            )}
                            <Text numberOfLines={1} style={[styles.selectedMemberName, { color: colors.foreground }]}>
                              {name}
                            </Text>
                            <Pressable
                              onPress={() => removeSelectedMember(memberId)}
                              hitSlop={6}
                              style={[
                                styles.removeMemberBtn,
                                { backgroundColor: colors.isDark ? "#3F3F46" : "#CBD5E1" },
                              ]}
                              accessibilityLabel={`Remove ${name}`}
                            >
                              <Ionicons name="close" size={10} color={colors.isDark ? "#FFFFFF" : "#334155"} />
                            </Pressable>
                          </View>
                        );
                      })}
                    </ScrollView>
                  </View>
                ) : null}

                {/* Member Search input */}
                <View
                  style={[
                    styles.customSearchBox,
                    {
                      backgroundColor: colors.isDark ? "#181920" : "#F8FAFC",
                      borderColor: colors.isDark ? "#282935" : "#E2E8F0",
                    },
                  ]}
                >
                  <Ionicons name="search" size={18} color={colors.mutedForeground} />
                  <TextInput
                    value={memberSearchQuery}
                    onChangeText={setMemberSearchQuery}
                    placeholder="Search Eventis users by name or @username..."
                    placeholderTextColor={colors.isDark ? "#71717A" : "#94A3B8"}
                    style={[styles.customSearchInput, { color: colors.foreground }]}
                  />
                  {memberSearchLoading ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : memberSearchQuery ? (
                    <Pressable onPress={() => setMemberSearchQuery("")} hitSlop={8}>
                      <Ionicons name="close-circle" size={18} color={colors.mutedForeground} />
                    </Pressable>
                  ) : null}
                </View>

                {memberSearchError ? (
                  <Text style={[styles.modalErrorText, { color: colors.destructive }]}>
                    {memberSearchError}
                  </Text>
                ) : null}

                <FlatList
                  data={memberPickerContacts}
                  keyExtractor={(contact) => contact.id}
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={{ paddingBottom: 16 }}
                  keyboardShouldPersistTaps="always"
                  ListEmptyComponent={
                    <View style={{ paddingVertical: 24, alignItems: "center" }}>
                      <Ionicons
                        name="people-outline"
                        size={32}
                        color={colors.mutedForeground}
                        style={{ marginBottom: 8 }}
                      />
                      <Text style={[styles.emptyPrompt, { color: colors.mutedForeground }]}>
                        {memberSearchQuery.trim()
                          ? `No Eventis users matching "${memberSearchQuery.trim()}"`
                          : "Type in the search box to find and invite Eventis users."}
                      </Text>
                    </View>
                  }
                  renderItem={({ item: contact }) => {
                    const isSelected = selectedMembers.includes(contact.id);
                    return (
                      <Pressable
                        key={contact.id}
                        onPress={() => toggleMemberSelection(contact)}
                        style={[
                          styles.contactRowSelect,
                          { borderBottomColor: colors.isDark ? "#1F2028" : "#F1F5F9" },
                        ]}
                      >
                        <View style={styles.contactSelectAvatarBox}>
                          {contact.avatarUrl ? (
                            <Image
                              source={{ uri: contact.avatarUrl }}
                              style={styles.contactSelectAvatar}
                            />
                          ) : (
                            <View
                              style={[
                                styles.contactSelectAvatar,
                                {
                                  backgroundColor: colors.isDark ? "#27272A" : "#EEF2F6",
                                  alignItems: "center",
                                  justifyContent: "center",
                                },
                              ]}
                            >
                              <Ionicons name="person" size={16} color={colors.mutedForeground} />
                            </View>
                          )}
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.contactSelectName,
                              { color: colors.foreground },
                            ]}
                          >
                            {contact.name}
                          </Text>
                          {contact.headline ? (
                            <Text
                              numberOfLines={1}
                              style={{ color: colors.mutedForeground, fontSize: 12 }}
                            >
                              {contact.headline}
                            </Text>
                          ) : null}
                        </View>
                        <View
                          style={[
                            styles.checkbox,
                            {
                              borderColor: isSelected ? colors.primary : colors.mutedForeground,
                              backgroundColor: isSelected ? colors.primary : "transparent",
                            },
                          ]}
                        >
                          {isSelected ? (
                            <Ionicons name="checkmark" size={14} color={colors.primaryForeground} />
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  }}
                />
              </View>

            {/* Error Banner */}
            {groupModalError ? (
              <View style={[styles.errorBanner, { backgroundColor: "rgba(239, 68, 68, 0.12)" }]}>
                <Ionicons name="alert-circle" size={16} color={colors.destructive} />
                <Text style={[styles.modalErrorText, { color: colors.destructive, flex: 1, marginTop: 0 }]}>
                  {groupModalError}
                </Text>
              </View>
            ) : null}

            {/* Sticky Action Footer */}
            <View style={styles.sheetFooterWrap}>
              <Pressable
                onPress={() => {
                  const trimmed = groupTitle.trim();
                  if (!trimmed) {
                    setGroupModalError("Please enter a group name.");
                    return;
                  }
                  if (trimmed.length < 3) {
                    setGroupModalError("Group name must be at least 3 characters.");
                    return;
                  }
                  void handleCreateGroup();
                }}
                disabled={groupBusy}
                style={[
                  styles.createGroupSubmitBtn,
                  {
                    backgroundColor:
                      !groupTitle.trim() || groupTitle.trim().length < 3
                        ? colors.isDark
                          ? "#27272A"
                          : "#CBD5E1"
                        : colors.primary,
                    opacity: groupBusy ? 0.7 : 1,
                  },
                ]}
              >
                {groupBusy ? (
                  <ActivityIndicator size="small" color={colors.primaryForeground} />
                ) : (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Ionicons
                      name={
                        !groupTitle.trim() || groupTitle.trim().length < 3
                          ? "alert-circle-outline"
                          : "checkmark-circle"
                      }
                      size={18}
                      color={
                        !groupTitle.trim() || groupTitle.trim().length < 3
                          ? colors.isDark
                            ? "#71717A"
                            : "#94A3B8"
                          : colors.primaryForeground
                      }
                    />
                    <Text
                      style={[
                        styles.createGroupSubmitText,
                        {
                          color:
                            !groupTitle.trim() || groupTitle.trim().length < 3
                              ? colors.isDark
                                ? "#71717A"
                                : "#94A3B8"
                              : colors.primaryForeground,
                        },
                      ]}
                    >
                      {!groupTitle.trim()
                        ? "Enter Group Name"
                        : groupTitle.trim().length < 3
                          ? "Name Too Short (Min 3 Chars)"
                          : selectedMembers.length === 0
                            ? "Create Group"
                            : `Create Group with ${selectedMembers.length} Member${selectedMembers.length === 1 ? "" : "s"}`}
                    </Text>
                  </View>
                )}
              </Pressable>
            </View>
          </BlurredSheetSurface>
        </KeyboardAvoidingView>
      </BlurredSheetModal>

      {/* Explore & Search Groups Modal */}
      <BlurredSheetModal
        visible={joinGroupOpen}
        animationType="slide"
        transparent
        statusBarTranslucent
        onRequestClose={() => setJoinGroupOpen(false)}
      >
        <KeyboardAvoidingView
          behavior="padding"
          automaticOffset={Platform.OS !== "web"}
          style={styles.modalOverlay}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setJoinGroupOpen(false)}
            accessibilityLabel="Close explore groups"
          />
          <BlurredSheetSurface style={[styles.modalSheet, { maxHeight: "90%" }]}>
            <View style={styles.sheetHandle} />
            <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
              Explore & Join Groups
            </Text>
            <Text style={[styles.modalSubDesc, { color: colors.mutedForeground }]}>
              Enter an invite code or search public groups to join.
            </Text>

            <View style={styles.inviteCodeRow}>
              <View
                style={[
                  styles.inviteCodeBox,
                  {
                    backgroundColor: colors.input,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Ionicons name="key-outline" size={16} color={colors.mutedForeground} />
                <TextInput
                  value={inviteCodeInput}
                  onChangeText={(text) => {
                    setInviteCodeInput(text);
                    if (groupModalError) setGroupModalError(null);
                  }}
                  placeholder="Paste invite code"
                  placeholderTextColor={colors.mutedForeground}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="go"
                  onSubmitEditing={() => void handleJoinByInviteCode()}
                  style={[styles.modalSearchInput, { color: colors.foreground }]}
                />
              </View>
              <Pressable
                onPress={() => void handleJoinByInviteCode()}
                disabled={groupBusy || !inviteCodeInput.trim()}
                accessibilityRole="button"
                accessibilityLabel="Join group by invite code"
                style={[
                  styles.inviteJoinBtn,
                  {
                    backgroundColor: inviteCodeInput.trim()
                      ? colors.primary
                      : colors.secondary,
                    opacity: groupBusy ? 0.65 : 1,
                  },
                ]}
              >
                {groupBusy && inviteCodeInput.trim() ? (
                  <ActivityIndicator size="small" color={colors.primaryForeground} />
                ) : (
                  <Text
                    style={{
                      color: inviteCodeInput.trim()
                        ? colors.primaryForeground
                        : colors.mutedForeground,
                      fontFamily: "Inter_700Bold",
                      fontSize: 13.5,
                    }}
                  >
                    Join
                  </Text>
                )}
              </Pressable>
            </View>

            <View
              style={[
                styles.modalSearchBox,
                {
                  backgroundColor: colors.input,
                  borderColor: colors.border,
                },
              ]}
            >
              <Ionicons name="search" size={18} color={colors.mutedForeground} />
              <TextInput
                value={searchGroupQuery}
                onChangeText={setSearchGroupQuery}
                placeholder="Search public groups..."
                placeholderTextColor={colors.mutedForeground}
                style={[styles.modalSearchInput, { color: colors.foreground }]}
              />
              {searchGroupQuery ? (
                <Pressable onPress={() => setSearchGroupQuery("")} hitSlop={8}>
                  <Ionicons name="close-circle" size={18} color={colors.mutedForeground} />
                </Pressable>
              ) : null}
            </View>

            {joinSuccessNotice ? (
              <View style={[styles.noticeBadge, { backgroundColor: "#DCFCE7" }]}>
                <Ionicons name="checkmark-circle" size={16} color="#16A34A" />
                <Text style={{ color: "#166534", fontSize: 13, fontFamily: "Inter_600SemiBold", flex: 1 }}>
                  {joinSuccessNotice}
                </Text>
              </View>
            ) : null}

            <Text style={[styles.sectionHeading, { color: colors.mutedForeground, marginTop: 10, marginBottom: 8 }]}>
              {searchGroupQuery.trim()
                ? `Results for "${searchGroupQuery.trim()}" (${groupResults.length})`
                : "Discover Public Groups"}
            </Text>

            <ScrollView style={{ maxHeight: 270 }} showsVerticalScrollIndicator={false}>
              {groupsLoading ? (
                <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />
              ) : groupsSearchError ? (
                <Text style={{ color: colors.destructive, fontSize: 13, textAlign: "center", paddingVertical: 18 }}>
                  {groupsSearchError}
                </Text>
              ) : groupResults.length === 0 ? (
                <View style={{ paddingVertical: 18, alignItems: "center", gap: 10 }}>
                  <Text style={{ color: colors.mutedForeground, fontSize: 14, textAlign: "center" }}>
                    {searchGroupQuery.trim()
                      ? `No group matching "${searchGroupQuery.trim()}"`
                      : "No public groups yet."}
                  </Text>
                  {searchGroupQuery.trim() ? (
                    <Pressable
                      onPress={() => openCreateGroupWithName(searchGroupQuery.trim())}
                      style={[styles.createAndJoinBtn, { backgroundColor: colors.primary }]}
                    >
                      <Ionicons name="add" size={16} color={colors.primaryForeground} />
                      <Text style={{ color: colors.primaryForeground, fontFamily: "Inter_700Bold", fontSize: 13 }}>
                        Create "{searchGroupQuery.trim()}"
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : (
                groupResults.map((group) => (
                  <View
                    key={group.id}
                    style={[styles.featuredGroupCard, { backgroundColor: colors.secondary }]}
                  >
                    <View style={[styles.featuredGroupIcon, { backgroundColor: colors.primary }]}>
                      {group.avatarUrl ? (
                        <Image source={{ uri: group.avatarUrl }} style={{ width: 40, height: 40, borderRadius: 20 }} />
                      ) : (
                        <Ionicons name="people" size={20} color={colors.primaryForeground} />
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.featuredGroupName, { color: colors.foreground }]}>
                        {group.title}
                      </Text>
                      <Text style={[styles.featuredGroupDesc, { color: colors.mutedForeground }]}>
                        {group.memberCount} member{group.memberCount === 1 ? "" : "s"}
                        {group.description ? ` · ${group.description}` : ""}
                      </Text>
                      <View style={styles.groupBadgeRow}>
                        <View
                          style={[
                            styles.groupBadge,
                            {
                              backgroundColor: group.requiresApproval
                                ? "rgba(10, 132, 255, 0.15)"
                                : "rgba(34, 197, 94, 0.15)",
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.groupBadgeText,
                              {
                                color: group.requiresApproval
                                  ? "#64B5FF"
                                  : "#32D74B",
                              },
                            ]}
                          >
                            {group.requiresApproval
                              ? "Admin Approval"
                              : "Instant Join"}
                          </Text>
                        </View>
                      </View>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={group.isMember ? `Open ${group.title}` : `Join ${group.title}`}
                      onPress={() => {
                        if (group.isMember) {
                          setJoinGroupOpen(false);
                          router.navigate({ pathname: "/chat/[id]", params: { id: group.id } });
                        } else {
                          void handleJoinGroup(group);
                        }
                      }}
                      disabled={groupBusy || group.hasPendingRequest}
                      style={[
                        styles.joinPillBtn,
                        { backgroundColor: group.hasPendingRequest ? colors.secondary : colors.primary },
                      ]}
                    >
                      {groupBusy ? (
                        <ActivityIndicator size="small" color={colors.primaryForeground} />
                      ) : (
                        <Text
                          style={[
                            styles.joinPillBtnText,
                            { color: group.hasPendingRequest ? colors.mutedForeground : colors.primaryForeground },
                          ]}
                        >
                          {group.isMember ? "Open" : group.hasPendingRequest ? "Pending" : "Join"}
                        </Text>
                      )}
                    </Pressable>
                  </View>
                ))
              )}
            </ScrollView>

            {groupModalError ? (
              <Text style={[styles.modalErrorText, { color: colors.destructive }]}>
                {groupModalError}
              </Text>
            ) : null}

            <View style={styles.modalBtnRow}>
              <Pressable
                onPress={() => setJoinGroupOpen(false)}
                disabled={groupBusy}
                style={[styles.modalActionBtn, { backgroundColor: colors.secondary }]}
              >
                <Text style={{ color: colors.foreground, fontFamily: "Inter_600SemiBold" }}>
                  Close
                </Text>
              </Pressable>
            </View>
          </BlurredSheetSurface>
        </KeyboardAvoidingView>
      </BlurredSheetModal>

      <ChatPopupMenu
        visible={about}
        anchor={menuAnchor}
        align="right"
        actions={[
          { label: "New chat", icon: "chatbubble-outline", onPress: search },
          { label: "Search", icon: "search-outline", onPress: search },
          {
            label: "Chat settings",
            icon: "settings-outline",
            onPress: () => {
              setAbout(false);
              setTimeout(() => openChatSettingsModal("menu"), Platform.OS === "ios" ? 180 : 0);
            },
          },
        ]}
        onClose={() => setAbout(false)}
      />
      <ChatPeekModal
        visible={Boolean(options)}
        title={
          peekIsGroup
            ? options?.title || peekContact?.name || "Group chat"
            : peekContact?.isInAddressBook === false && peekContact.phone
              ? peekContact.phone
              : peekContact?.name || "Conversation"
        }
        subtitle={
          peekIsGroup
            ? `${options?.memberCount ?? options?.memberIds?.length ?? 0} members`
            : peekContact?.isOnline
              ? "Online"
              : "Offline"
        }
        avatarUrl={options?.avatarUrl || peekContact?.avatarUrl}
        isGroup={peekIsGroup}
        isOnline={Boolean(peekContact?.isOnline)}
        showPresenceDot={!peekIsGroup && !peekContact?.blocked}
        accentColor={colors.primary}
        outgoingBubbleColor={colors.primary}
        outgoingTextColor="#FFFFFF"
        messages={peekMessages}
        loading={peekLoading}
        actions={peekActions}
        onOpenChat={() => {
          if (options) openConversation(options.id);
        }}
        onClose={() => setOptions(null)}
      />
      <ChatConfirmDialog
        visible={Boolean(confirmDelete)}
        title="Delete conversation?"
        description="This removes the chat and messages from this device. You can still start a new conversation with this contact."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          const selected = confirmDelete;
          setConfirmDelete(null);
          if (selected)
            void run(() => chat.clearConversation(selected.id, true));
        }}
        onClose={() => setConfirmDelete(null)}
      />
      <ChatSettingsModal
        visible={settingsModalOpen}
        initialSection={settingsInitialSection}
        onClose={() => setSettingsModalOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center" },
  workspace: { flex: 1, width: "100%", maxWidth: 820 },
  header: {
    paddingBottom: 6,
  },
  topNavRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  navLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: -6,
  },
  titleWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerTitle: {
    fontFamily: "Inter_700Bold",
    fontSize: 24,
    lineHeight: 30,
  },
  unreadCountBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadCountBadgeText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  navRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  settingsActiveDot: {
    position: "absolute",
    top: 7,
    right: 7,
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1.5,
  },
  awayBanner: {
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 2,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 13,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  awayBannerMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minWidth: 0,
  },
  awayBannerText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
  },
  awayBannerOff: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  search: {
    height: 42,
    marginHorizontal: 16,
    marginTop: 6,
    paddingHorizontal: 14,
    borderRadius: 21,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  searchText: { flex: 1, fontFamily: "Inter_500Medium", fontSize: 14 },
  filters: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 4,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    height: 32,
    justifyContent: "center",
    borderRadius: 16,
  },
  chipText: { fontSize: 13 },
  demoLabel: { marginLeft: "auto", fontSize: 11 },
  notice: { padding: 16 },
  loading: { marginTop: 50 },
  skeletonList: { paddingHorizontal: 16, paddingTop: 12, gap: 18 },
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: 13 },
  skeletonAvatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  skeletonCopy: { flex: 1, gap: 8 },
  skeletonLine: {
    height: 13,
    borderRadius: 7,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  emptyIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: "rgba(10, 132, 255, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.28)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  emptyCtaBtn: {
    marginTop: 6,
    height: 44,
    paddingHorizontal: 22,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  emptyCtaText: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  activeTray: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.08)",
  },
  activeTrayHeading: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    paddingHorizontal: 16,
    marginBottom: 8,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  activeTrayScroll: {
    paddingHorizontal: 12,
    gap: 12,
  },
  activeContactItem: {
    alignItems: "center",
    width: 58,
    gap: 5,
  },
  activeAvatarBox: {
    position: "relative",
  },
  activeAvatarImg: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  activeAvatarFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  activeOnlineDot: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 13,
    height: 13,
    borderRadius: 7,
    borderWidth: 2,
  },
  activeContactName: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    textAlign: "center",
  },
  empty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
    gap: 12,
  },
  emptyTitle: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 20,
    textAlign: "center",
  },
  emptyText: { fontSize: 14, textAlign: "center", lineHeight: 21 },
  fab: {
    position: "absolute",
    right: 20,
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#0A84FF",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.36,
    shadowRadius: 12,
    elevation: 20,
    zIndex: 30,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: Platform.OS === "ios" ? 36 : 24,
  },
  customGroupSheet: {
    height: "90%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: Platform.OS === "ios" ? 34 : 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 20,
  },
  customSheetTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
  },
  customCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  groupHeroCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    borderRadius: 18,
    borderWidth: 1.5,
    gap: 14,
    marginTop: 10,
    marginBottom: 12,
  },
  avatarPickerWrap: {
    alignItems: "center",
    gap: 4,
  },
  avatarPickerCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    borderWidth: 1,
  },
  avatarPickerImg: {
    width: 60,
    height: 60,
    borderRadius: 30,
  },
  avatarEditBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#151519",
  },
  avatarPickerLabel: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  groupHeroInputCol: {
    flex: 1,
    gap: 6,
  },
  groupNameHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  heroInputLabel: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.6,
  },
  charCountText: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  heroTitleInput: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    paddingHorizontal: 12,
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  privacyCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  privacyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  privacyIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  privacyTitle: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  privacySubtitle: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  customSearchBox: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
    marginBottom: 10,
  },
  customSearchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  sheetFooterWrap: {
    paddingTop: 12,
  },
  createGroupSubmitBtn: {
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#0A84FF",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  createGroupSubmitText: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  sheetTopBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  sheetCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  createGroupTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 10,
  },
  createGroupAvatarBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  inputLabel: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    marginBottom: 6,
    marginTop: 4,
  },
  modalTextarea: {
    height: 64,
    paddingTop: 10,
    textAlignVertical: "top",
  },
  selectedMembersContainer: {
    marginBottom: 10,
  },
  selectedMembersScroll: {
    gap: 8,
    paddingVertical: 2,
  },
  selectedMemberChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 4,
    paddingRight: 8,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  selectedMemberAvatar: {
    width: 22,
    height: 22,
    borderRadius: 11,
  },
  selectedMemberName: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    maxWidth: 80,
  },
  removeMemberBtn: {
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderRadius: 10,
    marginTop: 6,
    marginBottom: 2,
  },
  memberRequirementCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginHorizontal: 18,
    marginTop: 8,
    marginBottom: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  memberRequirementText: {
    fontFamily: "Inter_500Medium",
    fontSize: 13,
    lineHeight: 18,
    flex: 1,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(150,150,150,0.4)",
    alignSelf: "center",
    marginBottom: 16,
  },
  sheetTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    marginBottom: 12,
  },
  sheetActiveSection: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(150, 150, 150, 0.18)",
    marginBottom: 8,
  },
  sheetActiveHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  sheetOnlineDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: "#22C55E",
  },
  sheetActiveTitle: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  sheetActiveScroll: {
    gap: 12,
    paddingHorizontal: 2,
  },
  sheetActiveItem: {
    alignItems: "center",
    width: 58,
    gap: 4,
  },
  newlyJoinedSection: {
    paddingTop: 10,
    paddingBottom: 14,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  newlyJoinedHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 10,
  },
  newlyJoinedTitle: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  newlyJoinedScroll: {
    gap: 12,
  },
  newlyJoinedItem: {
    alignItems: "center",
    width: 58,
    gap: 4,
  },
  newlyJoinedBadge: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 15,
    height: 15,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
  },
  modalSubDesc: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginBottom: 14,
    lineHeight: 18,
  },
  actionOption: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    gap: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  actionOptionIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  actionOptionTitle: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
  actionOptionDesc: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  cancelBtn: {
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 16,
  },
  cancelBtnText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 15,
  },
  modalInput: {
    height: 46,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 15,
    fontFamily: "Inter_500Medium",
    borderWidth: 1,
    marginBottom: 10,
  },
  sectionHeaderRow: {
    marginTop: 6,
    marginBottom: 6,
  },
  sectionHeading: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  emptyPrompt: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    paddingVertical: 16,
    textAlign: "center",
  },
  contactRowSelect: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  contactSelectAvatarBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    overflow: "hidden",
  },
  contactSelectAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  contactSelectName: {
    fontSize: 15,
    fontFamily: "Inter_500Medium",
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  groupToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginTop: 4,
  },
  modalErrorText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    marginTop: 6,
    marginBottom: 2,
  },
  inviteCodeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 10,
  },
  inviteCodeBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  inviteJoinBtn: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  modalBtnRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 16,
  },
  modalActionBtn: {
    flex: 1,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  featuredGroupCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 14,
    gap: 12,
    marginBottom: 8,
  },
  featuredGroupIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  featuredGroupName: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  featuredGroupDesc: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  modalSearchBox: {
    height: 44,
    borderRadius: 12,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    marginBottom: 6,
  },
  modalSearchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    minHeight: 40,
  },
  noticeBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    marginVertical: 4,
  },
  groupBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 4,
  },
  groupBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    alignSelf: "flex-start",
  },
  groupBadgeText: {
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
  },
  joinPillBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 6,
  },
  joinPillBtnText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    color: "#FFFFFF",
  },
  createAndJoinBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
  },
});
