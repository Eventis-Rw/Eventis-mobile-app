import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";

import type { LoveProfile } from "@/constants/loveProfiles";
import { useFindLoveChat } from "@/context/FindLoveChatContext";
import { useFindLoveDemo } from "@/context/FindLoveDemoContext";
import { LoveAtmosphere } from "@/components/love/LoveAtmosphere";
import { LoveHeader } from "@/components/love/LoveHeader";
import { MembershipBadge } from "@/components/love/MembershipBadge";
import { mainTabBarHeight } from "@/constants/tabLayout";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { formatInboxTime, loveMessagePreview, summarizeConversations, type LoveChatMessage } from "@/utils/findLoveChat";
import { presenceOf } from "@/utils/findLoveDiscovery";

/** FindLove Inbox tab: chats with connected members. Connection requests live in the Connections tab. */
export default function LoveInboxScreen() {
  const { tab, at } = useLocalSearchParams<{ tab?: string; at?: string }>();
  const router = useRouter();
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const { connections } = useFindLoveDemo();
  const { threads, refreshChats, error: chatError } = useFindLoveChat();
  const [refreshing, setRefreshing] = useState(false);

  // Backward compatibility: any legacy link targeting Inbox request tabs redirects to Connections.
  useEffect(() => {
    if (tab === "pending" || tab === "received" || tab === "sent") {
      router.replace({
        pathname: "/love/connections",
        params: { tab, at: at ?? String(Date.now()) },
      } as any);
    }
  }, [tab, at, router]);

  useEffect(() => {
    void refreshChats().catch(() => {});
  }, [refreshChats]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshChats();
    } catch {
      // Error banner handles display.
    } finally {
      setRefreshing(false);
    }
  }, [refreshChats]);

  // Newest chat first; connections with no messages yet go last.
  const conversations = useMemo(() => {
    const byId = new Map(connections.map((profile) => [profile.id, profile]));
    return summarizeConversations(connections.map((profile) => profile.id), threads).map((summary) => ({
      ...summary,
      profile: byId.get(summary.profileId) as LoveProfile,
    }));
  }, [connections, threads]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <LoveAtmosphere />
      <LoveHeader title="Inbox" showExit={false} />

      <ScrollView
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        contentContainerStyle={[
          styles.content,
          { paddingBottom: mainTabBarHeight(insets.bottom) + 24 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {chatError ? (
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
        ) : null}

        {conversations.length ? (
          <View style={styles.chatList}>
            {conversations.map(({ profile, lastMessage, unreadCount }, index) => (
              <ConversationRow
                key={profile.id}
                profile={profile}
                lastMessage={lastMessage}
                unreadCount={unreadCount}
                last={index === conversations.length - 1}
                onOpen={() => router.push({ pathname: "/love/chat/[id]", params: { id: profile.id } } as any)}
                onOpenProfile={() => router.push({ pathname: "/love/[id]", params: { id: profile.id } } as any)}
              />
            ))}
          </View>
        ) : chatError ? null : (
          <EmptyState
            icon="chatbubbles-outline"
            title="No chats yet"
            body="When you connect with someone, your conversation with them will appear here."
            colors={colors}
          />
        )}
      </ScrollView>
    </View>
  );
}

/** One chat in the Inbox: photo, name, last message, time and unread count. */
function ConversationRow({
  profile,
  lastMessage,
  unreadCount,
  last,
  onOpen,
  onOpenProfile,
}: {
  profile: LoveProfile;
  lastMessage?: LoveChatMessage;
  unreadCount: number;
  last: boolean;
  onOpen: () => void;
  onOpenProfile: () => void;
}) {
  const colors = useColors();
  const [imageFailed, setImageFailed] = useState(false);
  const unread = unreadCount > 0;
  const preview = lastMessage ? loveMessagePreview(lastMessage) : "New connection · Say hello 👋";
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`Chat with ${profile.username}. ${unread ? `${unreadCount} unread. ` : ""}${preview}`}
      style={({ pressed }) => [
        styles.chatRow,
        pressed && { backgroundColor: colors.secondary },
      ]}
    >
      <Pressable onPress={onOpenProfile} hitSlop={4} accessibilityRole="imagebutton" accessibilityLabel={`View ${profile.username}'s profile`}>
        {profile.imageUrl && !imageFailed ? (
          <Image source={{ uri: profile.imageUrl }} style={styles.chatAvatar} onError={() => setImageFailed(true)} />
        ) : (
          <View style={[styles.chatAvatar, styles.avatarFallback, { backgroundColor: colors.secondary }]}>
            <Text style={[styles.avatarInitials, { color: colors.primary }]}>{profile.username.slice(0, 2).toUpperCase()}</Text>
          </View>
        )}
        {presenceOf(profile) === "online" ? <View style={[styles.onlineDot, { backgroundColor: colors.success, borderColor: colors.card }]} /> : null}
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
            {profile.verified ? <Ionicons name="checkmark-circle" size={15} color={colors.primary} /> : null}
            <MembershipBadge type={profile.accountType} size="sm" iconOnly />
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
  );
}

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
  chatBottomRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  chatPreview: { flex: 1, fontSize: 14, fontFamily: "Inter_400Regular" },
  chatPreviewUnread: { fontFamily: "Inter_600SemiBold" },
  unreadBadge: { minWidth: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  unreadText: { color: "#FFFFFF", fontSize: 11, fontFamily: "Inter_700Bold" },
  profileCopy: { flex: 1, minWidth: 0, minHeight: 74, justifyContent: "center" },
  name: { flexShrink: 1, fontSize: 16, fontFamily: "Inter_700Bold" },
  empty: { alignItems: "center", paddingVertical: 70, paddingHorizontal: 24 },
  emptyIcon: { width: 68, height: 68, borderRadius: 23, alignItems: "center", justifyContent: "center" },
  emptyTitle: { fontSize: 18, fontFamily: "Inter_700Bold", marginTop: 16 },
  emptyBody: { fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center", marginTop: 5 },
});
