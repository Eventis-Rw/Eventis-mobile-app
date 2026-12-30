import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { FlatList, Image, Platform, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";

import type { LoveProfile } from "@/constants/loveProfiles";
import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { ChatPeekModal, type ChatPeekAction, type PeekMessageItem } from "@/components/ChatPeekModal";
import { SwipeableInboxRow, type InboxSwipeAction } from "@/components/SwipeableInboxRow";
import { useFindLoveChat } from "@/context/FindLoveChatContext";
import { useFindLoveDemo } from "@/context/FindLoveDemoContext";
import { useLoveProfiles } from "@/context/LoveProfilesContext";
import { LoveAtmosphere } from "@/components/love/LoveAtmosphere";
import { LoveVerifiedBadge } from "@/components/love/MembershipBadge";
import { mainTabBarHeight } from "@/constants/tabLayout";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import {
  formatInboxTime,
  formatMessageTime,
  loveMessagePreview,
  summarizeConversations,
  type LoveChatMessage,
} from "@/utils/findLoveChat";
import { lastSeenLabel } from "@/utils/findLoveDiscovery";

type InboxFilter = "all" | "unread" | "online";

/** FindLove Inbox tab: chats with connected members. Connection requests live in the Connections tab. */
export default function LoveInboxScreen() {
  const { tab, at } = useLocalSearchParams<{ tab?: string; at?: string }>();
  const router = useRouter();
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const { connections } = useFindLoveDemo();
  const { refreshProfiles, unconnect } = useLoveProfiles();
  const { threads, refreshChats, markRead, peekChat, error: chatError } = useFindLoveChat();
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const [peekProfile, setPeekProfile] = useState<LoveProfile | null>(null);
  const [peekLoading, setPeekLoading] = useState(false);
  const [disconnectTarget, setDisconnectTarget] = useState<LoveProfile | null>(null);
  const deferredQuery = useDeferredValue(query.trim().toLowerCase());

  // Backward compatibility: any legacy link targeting Inbox request tabs redirects to Connections.
  useEffect(() => {
    if (tab === "pending" || tab === "received" || tab === "sent") {
      router.replace({
        pathname: "/love/connections",
        params: { tab, at: at ?? String(Date.now()) },
      } as any);
    }
  }, [tab, at, router]);

  // Keep presence/last-seen labels ticking cleanly every minute while on Inbox.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
      void Promise.all([refreshChats().catch(() => {}), refreshProfiles().catch(() => {})]);
    }, [refreshChats, refreshProfiles]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([refreshChats(), refreshProfiles()]);
      setNow(Date.now());
    } catch {
      // Error banner handles display.
    } finally {
      setRefreshing(false);
    }
  }, [refreshChats, refreshProfiles]);

  // Newest chat first; connections with no messages yet go last.
  const conversations = useMemo(() => {
    const byId = new Map(connections.map((profile) => [profile.id, profile]));
    return summarizeConversations(connections.map((profile) => profile.id), threads).map((summary) => ({
      ...summary,
      profile: byId.get(summary.profileId) as LoveProfile,
    }));
  }, [connections, threads]);

  const totalUnreadMessages = useMemo(
    () => conversations.reduce((sum, item) => sum + item.unreadCount, 0),
    [conversations],
  );

  const unreadChatsCount = useMemo(
    () => conversations.filter((item) => item.unreadCount > 0).length,
    [conversations],
  );

  const onlineChatsCount = useMemo(
    () => conversations.filter((item) => Boolean(lastSeenLabel(item.profile, now)?.online)).length,
    [conversations, now],
  );

  const visibleConversations = useMemo(() => {
    return conversations.filter((item) => {
      if (filter === "unread" && item.unreadCount === 0) return false;
      if (filter === "online" && !lastSeenLabel(item.profile, now)?.online) return false;
      if (deferredQuery) {
        const preview = item.lastMessage ? loveMessagePreview(item.lastMessage) : "";
        const hay = `${item.profile.username} ${item.profile.city ?? ""} ${item.profile.neighborhood ?? ""} ${preview}`.toLowerCase();
        if (!hay.includes(deferredQuery)) return false;
      }
      return true;
    });
  }, [conversations, deferredQuery, filter, now]);

  const toggleSearch = useCallback(() => {
    if (Platform.OS !== "web") void Haptics.selectionAsync();
    setSearchOpen((prev) => {
      if (prev) setQuery("");
      return !prev;
    });
  }, []);

  const selectFilter = useCallback((next: InboxFilter) => {
    if (Platform.OS !== "web") void Haptics.selectionAsync();
    setFilter(next);
  }, []);

  const openChat = useCallback(
    (profileId: string) => {
      setOpenSwipeId(null);
      router.push({ pathname: "/love/chat/[id]", params: { id: profileId } } as any);
    },
    [router],
  );

  const openProfile = useCallback(
    (profileId: string) => {
      setOpenSwipeId(null);
      router.push({ pathname: "/love/[id]", params: { id: profileId } } as any);
    },
    [router],
  );

  const handlePeekChat = useCallback(
    (profile: LoveProfile) => {
      if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setOpenSwipeId(null);
      setPeekProfile(profile);
      setPeekLoading(true);
      void peekChat(profile.id).finally(() => setPeekLoading(false));
    },
    [peekChat],
  );

  const handleMarkRead = useCallback(
    (profileId: string) => {
      markRead(profileId);
    },
    [markRead],
  );

  const handleDisconnect = useCallback((profile: LoveProfile) => {
    setOpenSwipeId(null);
    setDisconnectTarget(profile);
  }, []);

  const handleConfirmDisconnect = useCallback(async () => {
    const target = disconnectTarget;
    setDisconnectTarget(null);
    if (!target) return;
    await unconnect(target.id);
    if (Platform.OS !== "web") void Haptics.selectionAsync();
  }, [disconnectTarget, unconnect]);

  const handleScrollBeginDrag = useCallback(() => {
    setOpenSwipeId((current) => (current ? null : current));
  }, []);

  const keyExtractor = useCallback(
    (item: (typeof conversations)[number]) => item.profile.id,
    [],
  );

  const renderConversation = useCallback(
    ({ item, index }: { item: (typeof conversations)[number]; index: number }) => (
      <ConversationRow
        profile={item.profile}
        lastMessage={item.lastMessage}
        unreadCount={item.unreadCount}
        now={now}
        last={index === visibleConversations.length - 1}
        rowBackgroundColor={colors.background}
        activeSwipeId={openSwipeId}
        onSwipeOpen={setOpenSwipeId}
        onOpen={openChat}
        onOpenProfile={openProfile}
        onPeek={handlePeekChat}
        onMarkRead={handleMarkRead}
        onDisconnect={handleDisconnect}
      />
    ),
    [
      colors.background,
      handleDisconnect,
      handleMarkRead,
      handlePeekChat,
      now,
      openChat,
      openProfile,
      openSwipeId,
      visibleConversations.length,
    ],
  );

  const peekThread = peekProfile ? threads[peekProfile.id] : undefined;
  const peekUnreadCount = useMemo(() => {
    if (!peekProfile) return 0;
    return conversations.find((c) => c.profile.id === peekProfile.id)?.unreadCount ?? 0;
  }, [conversations, peekProfile]);

  const peekMessages = useMemo<PeekMessageItem[]>(() => {
    const raw = peekThread?.messages ?? [];
    return raw.slice(-7).map((msg) => ({
      id: msg.id,
      text: loveMessagePreview(msg).replace(/^You:\s*/, ""),
      own: msg.own,
      timeLabel: formatMessageTime(msg.sentAt),
    }));
  }, [peekThread?.messages]);

  const peekPresence = peekProfile ? lastSeenLabel(peekProfile, now) : null;

  const peekActions = useMemo<ChatPeekAction[]>(() => {
    if (!peekProfile) return [];
    const target = peekProfile;
    const list: ChatPeekAction[] = [
      {
        label: "Open chat",
        icon: "chatbubble-outline",
        onPress: () => openChat(target.id),
      },
    ];
    if (peekUnreadCount > 0) {
      list.push({
        label: "Mark as read",
        icon: "checkmark-done-outline",
        onPress: () => handleMarkRead(target.id),
      });
    }
    list.push({
      label: "View profile",
      icon: "person-circle-outline",
      onPress: () => openProfile(target.id),
    });
    list.push({
      label: "Disconnect",
      icon: "person-remove-outline",
      destructive: true,
      onPress: () => setDisconnectTarget(target),
    });
    return list;
  }, [handleMarkRead, openChat, openProfile, peekProfile, peekUnreadCount]);

  const listContentStyle = useMemo(
    () => [
      styles.content,
      { paddingBottom: mainTabBarHeight(insets.bottom) + 24, flexGrow: 1 },
    ],
    [insets.bottom],
  );

  const listHeader = useMemo(
    () =>
      chatError ? (
        <Pressable
          onPress={() => void refreshChats()}
          accessibilityRole="button"
          accessibilityLabel="Retry loading chats"
          style={[styles.chatErrorBanner, { backgroundColor: colors.secondary }]}
        >
          <Text accessibilityLiveRegion="polite" style={{ color: colors.destructive }}>
            {chatError} Tap to retry.
          </Text>
        </Pressable>
      ) : undefined,
    [chatError, colors.destructive, colors.secondary, refreshChats],
  );

  const listEmpty = useMemo(() => {
    if (chatError) return undefined;
    if (deferredQuery) {
      return (
        <EmptyState
          icon="search-outline"
          title="No matching chats"
          body={`No conversations match "${query.trim()}".`}
          colors={colors}
        />
      );
    }
    if (filter === "unread") {
      return (
        <EmptyState
          icon="checkmark-done-outline"
          title="All caught up"
          body="You have no unread messages right now."
          colors={colors}
        />
      );
    }
    if (filter === "online") {
      return (
        <EmptyState
          icon="radio-outline"
          title="No one online right now"
          body="Connections who are active right now will show up here."
          colors={colors}
        />
      );
    }
    return (
      <EmptyState
        icon="chatbubbles-outline"
        title="No chats yet"
        body="When you connect with someone, your conversation with them will appear here."
        colors={colors}
      />
    );
  }, [chatError, colors, deferredQuery, filter, query]);

  const filterTabs = useMemo(
    () => [
      { id: "all" as const, label: "All", count: conversations.length },
      { id: "unread" as const, label: "Unread", count: unreadChatsCount },
      { id: "online" as const, label: "Online", count: onlineChatsCount },
    ],
    [conversations.length, onlineChatsCount, unreadChatsCount],
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <LoveAtmosphere />

      {/* Minimal Editorial Header (matches Connect tab) */}
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={styles.headerTitleRow}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Inbox</Text>
          {totalUnreadMessages > 0 ? (
            <View style={[styles.headerUnreadPill, { backgroundColor: colors.primary }]}>
              <Text style={styles.headerUnreadPillText}>
                {totalUnreadMessages > 99 ? "99+" : totalUnreadMessages}
              </Text>
            </View>
          ) : null}
        </View>
        <Pressable
          onPress={toggleSearch}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={searchOpen ? "Close search" : "Search chats"}
          style={({ pressed }) => [
            styles.headerIconBtn,
            {
              backgroundColor: searchOpen
                ? colors.primary
                : "rgba(255, 255, 255, 0.06)",
              borderColor: searchOpen
                ? colors.primary
                : "rgba(255, 255, 255, 0.10)",
              opacity: pressed ? 0.78 : 1,
            },
          ]}
        >
          <Ionicons
            name={searchOpen ? "close" : "search-outline"}
            size={19}
            color="#FFFFFF"
          />
        </Pressable>
      </View>

      {/* Collapsible Search Bar */}
      {searchOpen ? (
        <View style={styles.searchWrap}>
          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={17} color={colors.mutedForeground} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search people or messages"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.searchInput, { color: colors.foreground }]}
              autoFocus
              returnKeyType="search"
            />
            {query ? (
              <Pressable onPress={() => setQuery("")} hitSlop={8} accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={17} color={colors.mutedForeground} />
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Open-Canvas Underline Filter Bar: All · Unread · Online */}
      <View style={styles.tabBarWrap}>
        <View accessibilityRole="tablist" style={styles.tabBar}>
          {filterTabs.map((item) => {
            const selected = filter === item.id;
            return (
              <Pressable
                key={item.id}
                onPress={() => selectFilter(item.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                style={styles.tabItem}
              >
                <View style={styles.tabLabelRow}>
                  {item.id === "online" && item.count > 0 ? (
                    <View style={styles.tabOnlineDot} />
                  ) : null}
                  <Text
                    style={[
                      styles.tabLabel,
                      {
                        color: selected ? "#FFFFFF" : "rgba(255, 255, 255, 0.48)",
                        fontFamily: selected ? "Inter_700Bold" : "Inter_500Medium",
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {item.label}
                  </Text>
                  {item.id === "unread" && item.count > 0 ? (
                    <View style={[styles.tabAccentBadge, { backgroundColor: colors.primary }]}>
                      <Text style={styles.tabAccentBadgeText}>
                        {item.count > 99 ? "99+" : item.count}
                      </Text>
                    </View>
                  ) : item.count > 0 ? (
                    <View style={[styles.tabMutedBadge, selected && styles.tabMutedBadgeActive]}>
                      <Text
                        style={[
                          styles.tabMutedBadgeText,
                          selected && styles.tabMutedBadgeTextActive,
                        ]}
                      >
                        {item.count > 99 ? "99+" : item.count}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <View
                  style={[
                    styles.tabIndicator,
                    { backgroundColor: selected ? colors.primary : "transparent" },
                  ]}
                />
              </Pressable>
            );
          })}
        </View>
      </View>

      <FlatList
        data={visibleConversations}
        extraData={openSwipeId}
        keyExtractor={keyExtractor}
        renderItem={renderConversation}
        initialNumToRender={16}
        maxToRenderPerBatch={14}
        updateCellsBatchingPeriod={16}
        windowSize={11}
        removeClippedSubviews={Platform.OS === "android"}
        onScrollBeginDrag={handleScrollBeginDrag}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        contentContainerStyle={listContentStyle}
        showsVerticalScrollIndicator={false}
      />

      <ChatPeekModal
        visible={Boolean(peekProfile)}
        title={peekProfile?.username ?? "Chat"}
        subtitle={peekPresence?.label ?? peekProfile?.city ?? "Connected"}
        avatarUrl={peekProfile?.imageUrl}
        isOnline={Boolean(peekPresence?.online)}
        showPresenceDot
        accentColor={colors.primary}
        outgoingBubbleColor="#4C102B"
        outgoingTextColor="#FFFFFF"
        messages={peekMessages}
        loading={peekLoading}
        actions={peekActions}
        onOpenChat={() => {
          if (peekProfile) openChat(peekProfile.id);
        }}
        onClose={() => setPeekProfile(null)}
      />

      <ChatConfirmDialog
        visible={Boolean(disconnectTarget)}
        title={`Disconnect from ${disconnectTarget?.username ?? "this member"}?`}
        description="You will no longer be connected, and this chat will be removed from your inbox."
        confirmLabel="Disconnect"
        destructive
        onConfirm={() => void handleConfirmDisconnect()}
        onClose={() => setDisconnectTarget(null)}
      />
    </View>
  );
}

/** One chat in the Inbox: photo + online/offline dot, name, last message, time and unread count. */
const ConversationRow = React.memo(function ConversationRow({
  profile,
  lastMessage,
  unreadCount,
  now,
  last,
  rowBackgroundColor,
  activeSwipeId,
  onSwipeOpen,
  onOpen,
  onOpenProfile,
  onPeek,
  onMarkRead,
  onDisconnect,
}: {
  profile: LoveProfile;
  lastMessage?: LoveChatMessage;
  unreadCount: number;
  now: number;
  last: boolean;
  rowBackgroundColor: string;
  activeSwipeId: string | null;
  onSwipeOpen: (id: string | null) => void;
  onOpen: (profileId: string) => void;
  onOpenProfile: (profileId: string) => void;
  onPeek: (profile: LoveProfile) => void;
  onMarkRead: (profileId: string) => void;
  onDisconnect: (profile: LoveProfile) => void;
}) {
  const colors = useColors();
  const [imageFailed, setImageFailed] = useState(false);
  const unread = unreadCount > 0;
  const preview = lastMessage ? loveMessagePreview(lastMessage) : "New connection · Say hello";
  const isOnline = Boolean(lastSeenLabel(profile, now)?.online);
  const handleOpen = useCallback(() => {
    if (activeSwipeId === profile.id) {
      onSwipeOpen(null);
      return;
    }
    onOpen(profile.id);
  }, [activeSwipeId, onOpen, onSwipeOpen, profile.id]);
  const handleOpenProfile = useCallback(
    () => onOpenProfile(profile.id),
    [onOpenProfile, profile.id],
  );
  const handleLongPress = useCallback(() => {
    onSwipeOpen(null);
    onPeek(profile);
  }, [onPeek, onSwipeOpen, profile]);

  const leftActions = useMemo<InboxSwipeAction[]>(() => {
    if (unread) {
      return [
        {
          key: "read",
          label: "Read",
          icon: "checkmark-done-outline",
          backgroundColor: colors.primary,
          onPress: () => onMarkRead(profile.id),
        },
      ];
    }
    return [
      {
        key: "profile",
        label: "Profile",
        icon: "person-outline",
        backgroundColor: colors.primary,
        onPress: () => onOpenProfile(profile.id),
      },
    ];
  }, [colors.primary, onMarkRead, onOpenProfile, profile.id, unread]);

  const rightActions = useMemo<InboxSwipeAction[]>(
    () => [
      {
        key: "more",
        label: "More",
        icon: "ellipsis-horizontal",
        backgroundColor: "#334155",
        onPress: () => onPeek(profile),
      },
      {
        key: "profile",
        label: "Profile",
        icon: "person-outline",
        backgroundColor: "#4F46E5",
        onPress: () => onOpenProfile(profile.id),
      },
      {
        key: "remove",
        label: "Remove",
        icon: "person-remove-outline",
        backgroundColor: "#DC2626",
        onPress: () => onDisconnect(profile),
      },
    ],
    [onDisconnect, onOpenProfile, onPeek, profile],
  );

  return (
    <SwipeableInboxRow
      rowId={profile.id}
      activeOpenId={activeSwipeId}
      onSwipeOpen={onSwipeOpen}
      leftActions={leftActions}
      rightActions={rightActions}
      rowBackgroundColor={rowBackgroundColor}
    >
      <Pressable
        onPress={handleOpen}
        onLongPress={handleLongPress}
        delayLongPress={300}
        accessibilityRole={Platform.OS === "web" ? undefined : "button"}
        accessibilityLabel={`Chat with ${profile.username}. ${isOnline ? "Online" : "Offline"}. ${unread ? `${unreadCount} unread. ` : ""}${preview}`}
        accessibilityHint="Hold to peek without marking read, or swipe for shortcuts"
        style={({ pressed }) => [
          styles.chatRow,
          pressed && { backgroundColor: colors.secondary },
        ]}
      >
      <Pressable onPress={handleOpenProfile} hitSlop={4} accessibilityRole="imagebutton" accessibilityLabel={`View ${profile.username}'s profile`}>
        {profile.imageUrl && !imageFailed ? (
          <Image source={{ uri: profile.imageUrl }} style={styles.chatAvatar} onError={() => setImageFailed(true)} />
        ) : (
          <View style={[styles.chatAvatar, styles.avatarFallback, { backgroundColor: colors.secondary }]}>
            <Text style={[styles.avatarInitials, { color: colors.primary }]}>{profile.username.slice(0, 2).toUpperCase()}</Text>
          </View>
        )}
        <View
          style={[
            styles.onlineDot,
            {
              backgroundColor: isOnline ? "#22C55E" : "#EF4444",
              borderColor: colors.background,
            },
          ]}
        />
      </Pressable>
      <View
        style={[
          styles.profileCopy,
          !last && { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
        ]}
      >
        <View style={styles.chatTopRow}>
          <View style={styles.chatName}>
            <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>{profile.username}</Text>
            {profile.verified ? <LoveVerifiedBadge type={profile.accountType} size="sm" /> : null}
          </View>
          {lastMessage ? (
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              style={[styles.chatTime, { color: unread ? colors.primary : colors.mutedForeground }, unread && styles.chatTimeUnread]}
            >
              {formatInboxTime(lastMessage.sentAt)}
            </Text>
          ) : null}
        </View>
        <View style={styles.chatBottomRow}>
          <Text
            numberOfLines={1}
            style={[styles.chatPreview, { color: unread ? colors.foreground : colors.mutedForeground }, unread && styles.chatPreviewUnread]}
          >
            {preview}
          </Text>
          {unread ? (
            <View style={[styles.unreadBadge, { backgroundColor: colors.primary }]}>
              <Text style={styles.unreadText}>{unreadCount > 99 ? "99+" : unreadCount}</Text>
            </View>
          ) : null}
        </View>
      </View>
      </Pressable>
    </SwipeableInboxRow>
  );
});

function EmptyState({ icon, title, body, colors }: { icon: keyof typeof Ionicons.glyphMap; title: string; body: string; colors: ReturnType<typeof useColors> }) {
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: colors.secondary }]}><Ionicons name={icon} size={32} color={colors.primary} /></View>
      <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{title}</Text>
      <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 10,
    gap: 12,
  },
  headerTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerTitle: {
    fontSize: 26,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.6,
  },
  headerUnreadPill: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6.5,
    alignItems: "center",
    justifyContent: "center",
  },
  headerUnreadPillText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
    lineHeight: 14,
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  searchWrap: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 42,
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderColor: "rgba(255, 255, 255, 0.10)",
    paddingHorizontal: 14,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    paddingVertical: 0,
  },
  tabBarWrap: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.08)",
    paddingHorizontal: 16,
  },
  tabBar: {
    flexDirection: "row",
    alignItems: "center",
  },
  tabItem: {
    flex: 1,
    alignItems: "center",
    paddingTop: 6,
  },
  tabLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    height: 22,
    gap: 6,
    marginBottom: 8,
  },
  tabOnlineDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.25,
    backgroundColor: "#22C55E",
  },
  tabLabel: {
    fontSize: 14,
    letterSpacing: -0.1,
  },
  tabAccentBadge: {
    minWidth: 19,
    height: 19,
    borderRadius: 9.5,
    paddingHorizontal: 5.5,
    alignItems: "center",
    justifyContent: "center",
  },
  tabAccentBadgeText: {
    color: "#FFFFFF",
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
    lineHeight: 13,
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  tabMutedBadge: {
    minWidth: 19,
    height: 19,
    borderRadius: 9.5,
    paddingHorizontal: 5.5,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  tabMutedBadgeActive: {
    backgroundColor: "rgba(255, 255, 255, 0.16)",
  },
  tabMutedBadgeText: {
    color: "rgba(255, 255, 255, 0.52)",
    fontSize: 10.5,
    fontFamily: "Inter_600SemiBold",
    lineHeight: 13,
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  tabMutedBadgeTextActive: {
    color: "rgba(255, 255, 255, 0.92)",
  },
  tabIndicator: {
    height: 2.5,
    width: "56%",
    borderRadius: 2,
  },
  content: { width: "100%", maxWidth: 760, alignSelf: "center", paddingVertical: 4 },
  chatErrorBanner: { marginHorizontal: 16, marginBottom: 8, padding: 12, borderRadius: 10 },
  chatList: { width: "100%" },
  chatRow: { flexDirection: "row", alignItems: "center", gap: 13, paddingHorizontal: 16, paddingVertical: 10, minHeight: 74 },
  chatAvatar: { width: 54, height: 54, borderRadius: 27, backgroundColor: "#E5E7EB" },
  avatarFallback: { alignItems: "center", justifyContent: "center" },
  avatarInitials: { fontSize: 17, fontFamily: "Inter_700Bold" },
  onlineDot: { position: "absolute", right: 1, bottom: 1, width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  chatTopRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  chatName: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 5 },
  chatTime: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: "Inter_500Medium",
    flexShrink: 0,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  chatTimeUnread: { fontFamily: "Inter_700Bold" },
  lastSeenText: {
    fontSize: 11.5,
    lineHeight: 15,
    marginTop: 1.5,
  },
  chatBottomRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 3 },
  chatPreview: { flex: 1, fontSize: 13.5, fontFamily: "Inter_400Regular" },
  chatPreviewUnread: { fontFamily: "Inter_600SemiBold" },
  unreadBadge: { minWidth: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  unreadText: { color: "#FFFFFF", fontSize: 11, fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"], includeFontPadding: false },
  profileCopy: { flex: 1, minWidth: 0, minHeight: 74, justifyContent: "center" },
  name: { flexShrink: 1, fontSize: 16, fontFamily: "Inter_700Bold" },
  empty: { alignItems: "center", paddingVertical: 70, paddingHorizontal: 24 },
  emptyIcon: { width: 68, height: 68, borderRadius: 23, alignItems: "center", justifyContent: "center" },
  emptyTitle: { fontSize: 18, fontFamily: "Inter_700Bold", marginTop: 16 },
  emptyBody: { fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center", marginTop: 5 },
});
