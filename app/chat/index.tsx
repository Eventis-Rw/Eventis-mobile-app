import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { ChatListRow } from "@/components/ChatListRow";
import {
  ChatPopupMenu,
  type ChatMenuAnchor,
} from "@/components/ChatPopupMenu";
import { useChat } from "@/context/ChatContext";
import { useChatColors } from "@/hooks/useChatColors";
import type { ChatContact, ChatConversation, ChatGroupSummary } from "@/services/chatService";

const QUICK_CATEGORIES = [
  { label: "Nightlife", emoji: "🌙" },
  { label: "Music & Festivals", emoji: "🎵" },
  { label: "Tech & AI", emoji: "💻" },
  { label: "Sports & Fitness", emoji: "⚽" },
  { label: "Social & Hangouts", emoji: "🥂" },
  { label: "Business & Career", emoji: "💼" },
  { label: "Arts & Culture", emoji: "🎨" },
  { label: "Community", emoji: "🤝" },
];

export default function ChatScreen() {
  const colors = useChatColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const chat = useChat();
  const menuButton = useRef<ComponentRef<typeof View>>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [options, setOptions] = useState<ChatConversation | null>(null);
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
  const [groupDescription, setGroupDescription] = useState("");
  const [groupCategory, setGroupCategory] = useState("");
  const [groupIsPublic, setGroupIsPublic] = useState(true);
  const [groupRequiresApproval, setGroupRequiresApproval] = useState(false);
  const [groupAvatarUri, setGroupAvatarUri] = useState<string | null>(null);
  const [groupSheetTab, setGroupSheetTab] = useState<"details" | "members">("details");
  const [titleFocused, setTitleFocused] = useState(false);
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [searchGroupQuery, setSearchGroupQuery] = useState("");
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupModalError, setGroupModalError] = useState<string | null>(null);
  const [joinSuccessNotice, setJoinSuccessNotice] = useState<string | null>(null);

  // Real group discovery: searches the actual backend, debounced as the user types.
  const [groupResults, setGroupResults] = useState<ChatGroupSummary[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [groupsSearchError, setGroupsSearchError] = useState<string | null>(null);

  useEffect(() => {
    if (!joinGroupOpen) return;
    let active = true;
    setGroupsLoading(true);
    setGroupsSearchError(null);
    const timeout = setTimeout(() => {
      void chat
        .searchGroups({ query: searchGroupQuery.trim() || undefined, limit: 30 })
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
  }, [joinGroupOpen, searchGroupQuery, chat]);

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
      void chat
        .searchUsers(needle, 1)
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
  }, [createGroupOpen, memberSearchQuery, chat]);

  const availableContacts = useMemo(
    () => chat.contacts.filter((c) => !c.blocked && !c.isGroup && !c.id.startsWith("group:")),
    [chat.contacts],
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
      ...memberSearchResults.filter((c) => !c.blocked && !known.has(c.id)),
    ];
  }, [availableContacts, memberSearchQuery, memberSearchResults]);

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
    setGroupDescription("");
    setGroupCategory("");
    setGroupIsPublic(true);
    setGroupRequiresApproval(false);
    setGroupAvatarUri(null);
    setGroupSheetTab("details");
    setTitleFocused(false);
    setSelectedMembers([]);
    setSelectedMemberProfiles(new Map());
    setGroupModalError(null);
  }, []);

  const handleCreateGroup = async () => {
    const trimmedTitle = groupTitle.trim();
    if (!trimmedTitle) {
      setGroupModalError("Please enter a group name.");
      setGroupSheetTab("details");
      return;
    }
    if (trimmedTitle.length < 3) {
      setGroupModalError("Group name must be at least 3 characters.");
      setGroupSheetTab("details");
      return;
    }
    if (trimmedTitle.length > 50) {
      setGroupModalError("Group name cannot exceed 50 characters.");
      setGroupSheetTab("details");
      return;
    }
    if (selectedMembers.length === 0) {
      setGroupModalError("Please select at least 1 member to add to the group.");
      setGroupSheetTab("members");
      return;
    }
    setGroupBusy(true);
    setGroupModalError(null);
    try {
      const convo = await chat.createGroup(trimmedTitle, selectedMembers, {
        description: groupDescription.trim() || undefined,
        category: groupCategory.trim() || undefined,
        isPublic: groupIsPublic,
        requiresApproval: groupIsPublic ? groupRequiresApproval : false,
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
    setCreateGroupOpen(true);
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
    () => chat.conversations.reduce((acc, curr) => acc + (curr.unreadCount || 0), 0),
    [chat.conversations],
  );

  // Real data: only include contacts who are genuinely online and not blocked
  const activeContacts = useMemo(() => {
    const list: ChatContact[] = [];
    const seen = new Set<string>();

    for (const c of chat.contacts) {
      if (c.isOnline && !c.blocked && !seen.has(c.id)) {
        seen.add(c.id);
        list.push(c);
      }
    }

    for (const conv of chat.conversations) {
      const c = chat.getContact(conv.contactId);
      if (c && c.isOnline && !c.blocked && !seen.has(c.id)) {
        seen.add(c.id);
        list.push(c);
      }
    }

    return list;
  }, [chat.contacts, chat.conversations, chat.getContact]);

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

  const conversations = chat.conversations.filter(
    (item) => !unreadOnly || item.unreadCount > 0,
  );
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
                style={styles.backBtn}
                hitSlop={8}
              >
                <Ionicons
                  name="chevron-back"
                  size={26}
                  color={colors.foreground}
                />
              </Pressable>
              <View style={styles.titleWrap}>
                <Text style={[styles.headerTitle, { color: colors.foreground }]}>
                  Messages
                </Text>
                {totalUnread > 0 ? (
                  <View style={[styles.unreadCountBadge, { backgroundColor: colors.primary }]}>
                    <Text style={styles.unreadCountBadgeText}>{totalUnread}</Text>
                  </View>
                ) : null}
              </View>
            </View>

            <View style={styles.navRight}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="New chat or group"
                onPress={() => setActionSheetOpen(true)}
                style={[styles.headerIconBtn, { backgroundColor: colors.secondary }]}
              >
                <Ionicons name="add" size={24} color={colors.foreground} />
              </Pressable>
              <Pressable
                ref={menuButton}
                accessibilityRole="button"
                accessibilityLabel="Chat options"
                onPress={openMenu}
                style={[styles.headerIconBtn, { backgroundColor: colors.secondary }]}
              >
                <Ionicons
                  name="ellipsis-horizontal"
                  size={20}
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
            {[false, true].map((unread) => {
              const selected = unreadOnly === unread;
              return (
                <Pressable
                  key={String(unread)}
                  onPress={() => setUnreadOnly(unread)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: selected ? colors.primary : colors.secondary,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      {
                        color: selected ? "#FFFFFF" : colors.mutedForeground,
                        fontFamily: selected ? "Inter_700Bold" : "Inter_500Medium",
                      },
                    ]}
                  >
                    {unread ? `Unread (${totalUnread})` : "All"}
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
                style={[
                  styles.chip,
                  { backgroundColor: colors.secondary, marginLeft: "auto" },
                ]}
              >
                {syncing ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Ionicons name="sync-outline" size={14} color={colors.primary} />
                )}
                <Text style={[styles.chipText, { color: colors.primary }]}>
                  Sync
                </Text>
              </Pressable>
            )}
          </View>
        </View>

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
          <ActivityIndicator style={styles.loading} color={colors.primary} />
        ) : (
          <FlatList
            data={conversations}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{
              paddingTop: 4,
              paddingBottom: insets.bottom + 92,
              flexGrow: 1,
            }}
            renderItem={({ item }) => {
              const contact = chat.getContact(item.contactId);
              if (!contact) return null;
              const rowContact = item.avatarUrl && !contact.avatarUrl ? { ...contact, avatarUrl: item.avatarUrl } : contact;
              return (
                <ChatListRow
                  contact={rowContact}
                  subtitle={item.lastMessage || "Start a conversation"}
                  activityHint={chat.getActivityHint(item.id, Boolean(item.isGroup))}
                  lastMessageStatus={item.lastMessageStatus}
                  time={item.lastMessageAt}
                  unreadCount={item.unreadCount}
                  muted={item.muted}
                  onPress={() =>
                    router.navigate({
                      pathname: "/chat/[id]",
                      params: { id: item.id },
                    })
                  }
                  onLongPress={() => setOptions(item)}
                />
              );
            }}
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
                            <Image source={{ uri: contact.avatarUrl }} style={styles.activeAvatarImg} />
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
                            <Ionicons name="sparkles" size={8} color="#FFFFFF" />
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
                <Ionicons
                  name={
                    unreadOnly
                      ? "checkmark-done-outline"
                      : "chatbubbles-outline"
                  }
                  size={44}
                  color={colors.primary}
                />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  {unreadOnly ? "You're all caught up" : "Start a conversation"}
                </Text>
                <Text
                  style={[styles.emptyText, { color: colors.mutedForeground }]}
                >
                  {unreadOnly
                    ? "Your unread chats will appear here."
                    : "Find a contact and say hello."}
                </Text>
                <Pressable
                  onPress={search}
                  accessibilityRole="button"
                  style={styles.notice}
                >
                  <Text style={{ color: colors.primary }}>Find a contact</Text>
                </Pressable>
              </View>
            }
          />
        )}
      </View>
      {/* Floating Action Button for Starting Chat or Group */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Start chat, group, or join"
        onPress={() => setActionSheetOpen(true)}
        style={[
          styles.fab,
          {
            backgroundColor: colors.primary,
            bottom: insets.bottom + 20,
          },
        ]}
      >
        <Ionicons name="add" size={28} color="#FFFFFF" />
      </Pressable>

      {/* Start Chat / Group Action Sheet Bottom Sheet */}
      <Modal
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
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: colors.card,
                paddingBottom: Math.max(insets.bottom, 16) + 12,
              },
            ]}
          >
            <View style={styles.sheetHandle} />
            <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
              Start a Conversation
            </Text>

            {/* Active / Online users row inside the bottom sheet */}
            {activeContacts.length > 0 ? (
              <View style={styles.sheetActiveSection}>
                <View style={styles.sheetActiveHeader}>
                  <View style={styles.sheetOnlineDot} />
                  <Text style={[styles.sheetActiveTitle, { color: colors.mutedForeground }]}>
                    Active Now ({activeContacts.length})
                  </Text>
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.sheetActiveScroll}
                >
                  {activeContacts.map((contact) => (
                    <Pressable
                      key={contact.id}
                      style={styles.sheetActiveItem}
                      onPress={() => {
                        setActionSheetOpen(false);
                        void chat.startConversation(contact.id).then((convo) => {
                          router.navigate({
                            pathname: "/chat/[id]",
                            params: { id: convo.id },
                          });
                        });
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Chat with ${contact.name}`}
                    >
                      <View style={styles.activeAvatarBox}>
                        {contact.avatarUrl ? (
                          <Image
                            source={{ uri: contact.avatarUrl }}
                            style={styles.activeAvatarImg}
                          />
                        ) : (
                          <View
                            style={[
                              styles.activeAvatarImg,
                              styles.activeAvatarFallback,
                              { backgroundColor: colors.secondary },
                            ]}
                          >
                            <Ionicons name="person" size={19} color={colors.mutedForeground} />
                          </View>
                        )}
                        <View
                          style={[
                            styles.activeOnlineDot,
                            { backgroundColor: "#22C55E", borderColor: colors.card },
                          ]}
                        />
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
            ) : null}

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
                setCreateGroupOpen(true);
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
                setJoinGroupOpen(true);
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
          </View>
        </View>
      </Modal>

      {/* Create Group Modal */}
      <Modal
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

          <View
            style={[
              styles.customGroupSheet,
              { backgroundColor: colors.isDark ? "#121318" : "#FFFFFF" },
            ]}
          >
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
                      <Ionicons name="pencil" size={10} color="#FFFFFF" />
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
                      <Ionicons name="add" size={11} color="#FFFFFF" />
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

            {/* Segmented Switcher */}
            <View
              style={[
                styles.tabSwitcher,
                { backgroundColor: colors.isDark ? "#181920" : "#F1F5F9" },
              ]}
            >
              <Pressable
                onPress={() => setGroupSheetTab("details")}
                style={[
                  styles.tabSwitchBtn,
                  groupSheetTab === "details" && [
                    styles.tabSwitchBtnActive,
                    { backgroundColor: colors.isDark ? "#262732" : "#FFFFFF" },
                  ],
                ]}
              >
                <Ionicons
                  name="options-outline"
                  size={15}
                  color={groupSheetTab === "details" ? colors.primary : colors.mutedForeground}
                />
                <Text
                  style={[
                    styles.tabSwitchText,
                    {
                      color: groupSheetTab === "details" ? colors.foreground : colors.mutedForeground,
                      fontFamily: groupSheetTab === "details" ? "Inter_700Bold" : "Inter_500Medium",
                    },
                  ]}
                >
                  Settings & Details
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setGroupSheetTab("members")}
                style={[
                  styles.tabSwitchBtn,
                  groupSheetTab === "members" && [
                    styles.tabSwitchBtnActive,
                    { backgroundColor: colors.isDark ? "#262732" : "#FFFFFF" },
                  ],
                ]}
              >
                <Ionicons
                  name="people-outline"
                  size={15}
                  color={groupSheetTab === "members" ? colors.primary : colors.mutedForeground}
                />
                <Text
                  style={[
                    styles.tabSwitchText,
                    {
                      color: groupSheetTab === "members" ? colors.foreground : colors.mutedForeground,
                      fontFamily: groupSheetTab === "members" ? "Inter_700Bold" : "Inter_500Medium",
                    },
                  ]}
                >
                  Members {selectedMembers.length > 0 ? `(${selectedMembers.length})` : "(Min 1)"}
                </Text>
              </Pressable>
            </View>

            {/* Tab 1: Details & Settings */}
            {groupSheetTab === "details" ? (
              <ScrollView
                style={styles.createGroupScroll}
                contentContainerStyle={{ paddingBottom: 16 }}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                showsVerticalScrollIndicator={false}
              >
                {/* Description */}
                <Text style={[styles.customSectionLabel, { color: colors.foreground }]}>
                  Description <Text style={{ color: colors.mutedForeground, fontSize: 11, fontFamily: "Inter_400Regular" }}>(optional)</Text>
                </Text>
                <TextInput
                  value={groupDescription}
                  onChangeText={setGroupDescription}
                  placeholder="What is this group about? (rules, vibes, topics)"
                  placeholderTextColor={colors.isDark ? "#71717A" : "#94A3B8"}
                  multiline
                  maxLength={240}
                  style={[
                    styles.customTextarea,
                    {
                      backgroundColor: colors.isDark ? "#181920" : "#F8FAFC",
                      borderColor: colors.isDark ? "#282935" : "#E2E8F0",
                      color: colors.foreground,
                    },
                  ]}
                />

                {/* Category suggestions */}
                <Text style={[styles.customSectionLabel, { color: colors.foreground, marginTop: 14 }]}>
                  Category
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.categoryPillsScroll}
                >
                  {QUICK_CATEGORIES.map((cat) => {
                    const isSelected = groupCategory.toLowerCase() === cat.label.toLowerCase();
                    return (
                      <Pressable
                        key={cat.label}
                        onPress={() => setGroupCategory(isSelected ? "" : cat.label)}
                        style={[
                          styles.categoryPill,
                          {
                            backgroundColor: isSelected
                              ? colors.primary
                              : colors.isDark
                                ? "#181920"
                                : "#F8FAFC",
                            borderColor: isSelected
                              ? colors.primary
                              : colors.isDark
                                ? "#282935"
                                : "#E2E8F0",
                          },
                        ]}
                      >
                        <Text style={{ fontSize: 13, marginRight: 4 }}>{cat.emoji}</Text>
                        <Text
                          style={[
                            styles.categoryPillText,
                            {
                              color: isSelected ? "#FFFFFF" : colors.foreground,
                              fontFamily: isSelected ? "Inter_700Bold" : "Inter_500Medium",
                            },
                          ]}
                        >
                          {cat.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {/* Privacy Card */}
                <Text style={[styles.customSectionLabel, { color: colors.foreground, marginTop: 14 }]}>
                  Privacy & Access
                </Text>
                <View
                  style={[
                    styles.privacyCard,
                    {
                      backgroundColor: colors.isDark ? "#181920" : "#F8FAFC",
                      borderColor: colors.isDark ? "#282935" : "#E2E8F0",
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
                            ? "rgba(2,132,199,0.12)"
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
                      {groupIsPublic ? <Ionicons name="checkmark" size={14} color="#FFFFFF" /> : null}
                    </View>
                  </Pressable>

                  {groupIsPublic ? (
                    <Pressable
                      onPress={() => setGroupRequiresApproval((v) => !v)}
                      style={[
                        styles.privacyRow,
                        {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: colors.isDark ? "#282935" : "#E2E8F0",
                          marginTop: 8,
                          paddingTop: 12,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.privacyIconWrap,
                          {
                            backgroundColor: groupRequiresApproval
                              ? "rgba(245,158,11,0.15)"
                              : colors.isDark
                                ? "#262732"
                                : "#E2E8F0",
                          },
                        ]}
                      >
                        <Ionicons
                          name="shield-checkmark"
                          size={18}
                          color={groupRequiresApproval ? "#F59E0B" : colors.mutedForeground}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.privacyTitle, { color: colors.foreground }]}>
                          Require Admin Approval
                        </Text>
                        <Text style={[styles.privacySubtitle, { color: colors.mutedForeground }]}>
                          Admins review requests before new members can enter
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.checkbox,
                          {
                            borderColor: groupRequiresApproval ? "#F59E0B" : colors.mutedForeground,
                            backgroundColor: groupRequiresApproval ? "#F59E0B" : "transparent",
                          },
                        ]}
                      >
                        {groupRequiresApproval ? <Ionicons name="checkmark" size={14} color="#FFFFFF" /> : null}
                      </View>
                    </Pressable>
                  ) : null}
                </View>
              </ScrollView>
            ) : (
              /* Tab 2: Members Selection */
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
                      Select at least 1 contact below to add to your group.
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
                                <Ionicons name="person" size={12} color="#FFFFFF" />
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
                  keyboardShouldPersistTaps="handled"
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
                            <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  }}
                />
              </View>
            )}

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
                    setGroupSheetTab("details");
                    return;
                  }
                  if (trimmed.length < 3) {
                    setGroupModalError("Group name must be at least 3 characters.");
                    setGroupSheetTab("details");
                    return;
                  }
                  if (selectedMembers.length === 0) {
                    setGroupModalError("Please select at least 1 member to add to the group.");
                    setGroupSheetTab("members");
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
                        : selectedMembers.length === 0
                          ? colors.isDark
                            ? "#1E293B"
                            : "#E2E8F0"
                          : colors.primary,
                    opacity: groupBusy ? 0.7 : 1,
                  },
                ]}
              >
                {groupBusy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Ionicons
                      name={
                        !groupTitle.trim() || groupTitle.trim().length < 3
                          ? "alert-circle-outline"
                          : selectedMembers.length === 0
                            ? "people"
                            : "sparkles"
                      }
                      size={18}
                      color={
                        !groupTitle.trim() || groupTitle.trim().length < 3
                          ? colors.isDark
                            ? "#71717A"
                            : "#94A3B8"
                          : selectedMembers.length === 0
                            ? colors.primary
                            : "#FFFFFF"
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
                              : selectedMembers.length === 0
                                ? colors.primary
                                : "#FFFFFF",
                        },
                      ]}
                    >
                      {!groupTitle.trim()
                        ? "Enter Group Name"
                        : groupTitle.trim().length < 3
                          ? "Name Too Short (Min 3 Chars)"
                          : selectedMembers.length === 0
                            ? "Next: Select Members (1+ Required)"
                            : `Create Group with ${selectedMembers.length} Member${selectedMembers.length === 1 ? "" : "s"}`}
                    </Text>
                  </View>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Explore & Search Groups Modal */}
      <Modal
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
          <View style={[styles.modalSheet, { backgroundColor: colors.card, maxHeight: "90%" }]}>
            <View style={styles.sheetHandle} />
            <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
              Explore & Join Groups
            </Text>
            <Text style={[styles.modalSubDesc, { color: colors.mutedForeground }]}>
              Search for groups by name, team, or event and join directly.
            </Text>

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
                placeholder="Search group name (e.g. Chelsea, Arsenal, Tech)..."
                placeholderTextColor={colors.mutedForeground}
                style={[styles.modalSearchInput, { color: colors.foreground }]}
                autoFocus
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
                      <Ionicons name="add" size={16} color="#FFFFFF" />
                      <Text style={{ color: "#FFFFFF", fontFamily: "Inter_600SemiBold", fontSize: 13 }}>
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
                        <Ionicons name="people" size={20} color="#FFFFFF" />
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
                                ? "rgba(245, 158, 11, 0.15)"
                                : "rgba(34, 197, 94, 0.15)",
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.groupBadgeText,
                              {
                                color: group.requiresApproval
                                  ? "#D97706"
                                  : "#16A34A",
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
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text
                          style={[
                            styles.joinPillBtnText,
                            group.hasPendingRequest ? { color: colors.mutedForeground } : null,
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
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <ChatPopupMenu
        visible={about}
        anchor={menuAnchor}
        align="right"
        actions={[
          { label: "New chat", icon: "chatbubble-outline", onPress: search },
          { label: "Search", icon: "search-outline", onPress: search },
        ]}
        onClose={() => setAbout(false)}
      />
      <ChatPopupMenu
        visible={Boolean(options)}
        actions={
          options
            ? [
                {
                  label: options.muted ? "Unmute" : "Mute",
                  icon: "notifications-off-outline",
                  onPress: () =>
                    void run(() => chat.setMuted(options.id, !options.muted)),
                },
                ...(chat.isDemoMode
                  ? [
                      {
                        label: "Receive a demo message",
                        icon: "flask-outline" as const,
                        onPress: () =>
                          void run(() => chat.simulateIncoming(options.id)),
                      },
                    ]
                  : []),
                {
                  label: "Delete conversation",
                  icon: "trash-outline",
                  destructive: true,
                  onPress: () => setConfirmDelete(options),
                },
              ]
            : []
        }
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
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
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
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 6,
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
    borderColor: "#FFFFFF",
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
  tabSwitcher: {
    flexDirection: "row",
    borderRadius: 12,
    padding: 3,
    marginBottom: 12,
  },
  tabSwitchBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 8,
    borderRadius: 10,
  },
  tabSwitchBtnActive: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 2,
    elevation: 2,
  },
  tabSwitchText: {
    fontSize: 13,
  },
  customSectionLabel: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    marginBottom: 6,
  },
  customTextarea: {
    minHeight: 64,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlignVertical: "top",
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
    shadowColor: "#00A3FF",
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
  categoryPillsScroll: {
    gap: 8,
    paddingBottom: 10,
  },
  categoryPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
  },
  categoryPillText: {
    fontSize: 12,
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
  createGroupScroll: {
    flex: 1,
    marginVertical: 6,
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
    fontFamily: "Inter_600SemiBold",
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
