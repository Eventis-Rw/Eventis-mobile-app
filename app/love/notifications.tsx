import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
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
  View,
} from "react-native";

import { notificationPalette } from "@/constants/colors";
import { type LoveActivityType } from "@/context/FindLoveDemoContext";
import {
  notificationTimeLabel,
  useFindLoveNotifications,
  type LoveNotification,
} from "@/context/FindLoveNotificationsContext";
import { useLoveProfiles } from "@/context/LoveProfilesContext";
import { useTheme } from "@/context/ThemeContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";

type LoveNotificationCategory = "all" | "requests" | "activity" | "wallet";

const CATEGORY_TABS: { label: string; value: LoveNotificationCategory }[] = [
  { label: "All", value: "all" },
  { label: "Requests", value: "requests" },
  { label: "Activity", value: "activity" },
  { label: "Wallet", value: "wallet" },
];

function categoryFor(type: LoveActivityType): Exclude<LoveNotificationCategory, "all"> {
  if (type === "request") return "requests";
  if (type === "gift" || type === "purchase") return "wallet";
  return "activity";
}

function toneFor(
  type: LoveActivityType,
  primary: string,
): { icon: keyof typeof Ionicons.glyphMap; color: string; bg: string } {
  switch (type) {
    case "request":
      return { icon: "mail-unread", color: primary, bg: `${primary}1A` };
    case "connection":
      return { icon: "heart", color: "#EC4899", bg: "rgba(236, 72, 153, 0.16)" };
    case "gift":
      return { icon: "gift", color: "#F59E0B", bg: "rgba(245, 158, 11, 0.16)" };
    case "purchase":
      return { icon: "card", color: "#10B981", bg: "rgba(16, 185, 129, 0.16)" };
    case "message":
      return { icon: "chatbubble", color: "#8B5CF6", bg: "rgba(139, 92, 246, 0.16)" };
  }
}

function actionLabelFor(entry: LoveNotification): string | null {
  if (entry.type === "request") return "Answer request";
  if (entry.type === "connection" && entry.profileId) return "Say hello";
  if (entry.type === "message" && entry.profileId) return "Open chat";
  if (entry.type === "purchase" || entry.type === "gift") return "Open wallet";
  return null;
}

/** FindLove notifications page matching Eventis's notification experience with FindLove pink accents. */
export default function LoveNotificationsScreen() {
  const { scheme } = useTheme();
  const palette = notificationPalette[scheme];
  const baseColors = useColors();
  const colors = { ...baseColors, card: palette.surface, border: palette.border };
  const unreadRowBg = scheme === "dark" ? palette.unread : "#FDF2F8";
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { getProfileById } = useLoveProfiles();
  const {
    notifications,
    unreadCount,
    isLoading,
    error,
    refresh,
    markRead,
    markAllRead,
  } = useFindLoveNotifications();

  const [selectedCategory, setSelectedCategory] = useState<LoveNotificationCategory>("all");
  const [refreshing, setRefreshing] = useState(false);

  // Fetch the latest each time the page opens.
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const filteredNotifications = useMemo(() => {
    if (selectedCategory === "all") return notifications;
    return notifications.filter((entry) => categoryFor(entry.type) === selectedCategory);
  }, [notifications, selectedCategory]);

  const back = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/love" as any);
  }, [router]);

  const handleMarkAllRead = useCallback(() => {
    if (Platform.OS !== "web") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
    markAllRead();
  }, [markAllRead]);

  const handleToggleRead = useCallback(
    (e: any, item: LoveNotification) => {
      e?.stopPropagation?.();
      if (Platform.OS !== "web") {
        Haptics.selectionAsync().catch(() => {});
      }
      markRead(item.id);
    },
    [markRead],
  );

  const handlePressNotification = useCallback(
    (entry: LoveNotification) => {
      if (Platform.OS !== "web") {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
      markRead(entry.id);
      if (entry.type === "request") {
        router.navigate({
          pathname: "/love/connections",
          params: { tab: entry.tab ?? "received", at: String(Date.now()) },
        } as any);
      } else if (entry.type === "purchase" || entry.type === "gift") {
        router.push("/love/wallet" as any);
      } else if ((entry.type === "connection" || entry.type === "message") && entry.profileId) {
        router.push({ pathname: "/love/chat/[id]", params: { id: entry.profileId } } as any);
      }
    },
    [markRead, router],
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Fixed Header Bar matching Eventis Notifications */}
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + 8,
            backgroundColor: palette.surface,
            borderColor: colors.border,
          },
        ]}
      >
        <View style={styles.headerRow}>
          <Pressable
            onPress={back}
            style={[styles.backBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="chevron-back" size={20} color={colors.foreground} />
          </Pressable>

          <View style={styles.titleWrap}>
            <Text style={[styles.headerTitle, { color: colors.foreground }]}>Notifications</Text>
            {unreadCount > 0 ? (
              <View style={[styles.unreadBadge, { backgroundColor: colors.primary }]}>
                <Text style={styles.unreadBadgeText}>{unreadCount} new</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.headerRightActions}>
            {unreadCount > 0 ? (
              <Pressable
                onPress={handleMarkAllRead}
                style={({ pressed }) => [
                  styles.markReadBtn,
                  {
                    backgroundColor: pressed ? `${colors.primary}24` : `${colors.primary}14`,
                    borderColor: `${colors.primary}35`,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Mark all as read"
              >
                <Ionicons name="checkmark-done" size={15} color={colors.primary} />
                <Text style={[styles.markReadText, { color: colors.primary }]}>Mark all read</Text>
              </Pressable>
            ) : (
              <View style={styles.allReadIndicator}>
                <Ionicons
                  name="checkmark-circle-outline"
                  size={15}
                  color={colors.mutedForeground}
                  style={{ opacity: 0.65 }}
                />
                <Text style={[styles.allReadText, { color: colors.mutedForeground }]}>All read</Text>
              </View>
            )}
          </View>
        </View>

        {/* Category Filter Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryRow}
        >
          {CATEGORY_TABS.map((tab) => {
            const isSelected = selectedCategory === tab.value;
            const count =
              tab.value === "all"
                ? notifications.length
                : notifications.filter((n) => categoryFor(n.type) === tab.value).length;
            return (
              <Pressable
                key={tab.value}
                onPress={() => {
                  if (Platform.OS !== "web") {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  }
                  setSelectedCategory(tab.value);
                }}
                style={[
                  styles.categoryPill,
                  isSelected
                    ? { backgroundColor: colors.primary, borderColor: colors.primary }
                    : { backgroundColor: colors.secondary, borderColor: "transparent" },
                ]}
                accessibilityRole="tab"
                accessibilityState={{ selected: isSelected }}
              >
                <Text
                  style={[
                    styles.categoryPillText,
                    { color: isSelected ? "#FFFFFF" : colors.mutedForeground },
                  ]}
                >
                  {tab.label}
                </Text>
                {count > 0 ? (
                  <View
                    style={[
                      styles.categoryCountBadge,
                      {
                        backgroundColor: isSelected
                          ? "rgba(255,255,255,0.25)"
                          : `${colors.mutedForeground}20`,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.categoryCountText,
                        { color: isSelected ? "#FFFFFF" : colors.mutedForeground },
                      ]}
                    >
                      {count}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Notifications List */}
      {isLoading && !notifications.length ? (
        <View style={[styles.loadingWrap, { paddingTop: insets.top + 140 }]}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={filteredNotifications}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[
            styles.listContent,
            { paddingTop: insets.top + 112, paddingBottom: insets.bottom + 24 },
          ]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
            />
          }
          ListHeaderComponent={
            error ? (
              <View style={styles.errorWrap}>
                <Ionicons name="alert-circle-outline" size={16} color={colors.destructive} />
                <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
              </View>
            ) : undefined
          }
          ItemSeparatorComponent={() => (
            <View style={[styles.separator, { backgroundColor: colors.border }]} />
          )}
          renderItem={({ item }) => {
            const tone = toneFor(item.type, colors.primary);
            const actionLabel = actionLabelFor(item);
            const actorAvatarUrl = item.profileId
              ? getProfileById(item.profileId)?.imageUrl
              : undefined;
            const timeText = item.timeLabel ?? notificationTimeLabel(item.createdAt);

            return (
              <Pressable
                onPress={() => handlePressNotification(item)}
                accessibilityRole="button"
                accessibilityLabel={`${!item.read ? "New. " : ""}${item.title}. ${item.description}`}
                style={({ pressed }) => [
                  styles.notifRow,
                  {
                    backgroundColor: item.read ? "transparent" : unreadRowBg,
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                {/* Left Avatar / Icon */}
                <View style={styles.notifLeftWrap}>
                  {actorAvatarUrl ? (
                    <Image source={{ uri: actorAvatarUrl }} style={styles.notifActorAvatar} />
                  ) : (
                    <View style={[styles.notifIconWrap, { backgroundColor: tone.bg }]}>
                      <Ionicons name={tone.icon} size={22} color={tone.color} />
                    </View>
                  )}
                </View>

                {/* Content Column */}
                <View style={styles.notifCenterCol}>
                  <View style={styles.notifTopRow}>
                    <Text
                      style={[
                        styles.notifTitle,
                        {
                          color: colors.foreground,
                          fontFamily: item.read ? "Inter_600SemiBold" : "Inter_700Bold",
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {item.title}
                    </Text>
                    <Text style={[styles.notifTime, { color: colors.mutedForeground }]}>
                      {timeText}
                    </Text>
                  </View>

                  <Text
                    style={[
                      styles.notifMessage,
                      { color: item.read ? colors.mutedForeground : colors.foreground },
                    ]}
                    numberOfLines={2}
                  >
                    {item.description}
                  </Text>

                  {actionLabel ? (
                    <View style={styles.actionRow}>
                      <Text style={[styles.actionLink, { color: colors.primary }]}>
                        {actionLabel}
                      </Text>
                      <Ionicons name="arrow-forward" size={11} color={colors.primary} />
                    </View>
                  ) : null}
                </View>

                {/* Read / Unread interactive dot */}
                <Pressable
                  onPress={(e) => handleToggleRead(e, item)}
                  hitSlop={14}
                  style={styles.unreadDotTouch}
                  accessibilityRole="button"
                  accessibilityLabel={item.read ? "Notification read" : "Mark as read"}
                >
                  {!item.read ? (
                    <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} />
                  ) : (
                    <View style={styles.readDotSpacer} />
                  )}
                </Pressable>
              </Pressable>
            );
          }}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <View style={[styles.emptyIconCircle, { backgroundColor: `${colors.primary}18` }]}>
                <Ionicons name="notifications-off-outline" size={38} color={colors.primary} />
              </View>
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                {selectedCategory === "all"
                  ? "No notifications yet"
                  : `No ${selectedCategory} updates`}
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>
                {selectedCategory === "all"
                  ? "You're all caught up. Connection requests, matches, and FindLove updates will appear here."
                  : "Nothing in this category yet. Switch back to All to view your other updates."}
              </Text>
              <Pressable
                style={[styles.emptyCtaBtn, { backgroundColor: colors.primary }]}
                onPress={() => {
                  if (selectedCategory !== "all") setSelectedCategory("all");
                  else router.replace("/love" as any);
                }}
              >
                <Ionicons
                  name={selectedCategory !== "all" ? "list" : "heart"}
                  size={16}
                  color="#FFFFFF"
                />
                <Text style={styles.emptyCtaBtnText}>
                  {selectedCategory !== "all" ? "Show All" : "Explore FindLove"}
                </Text>
              </Pressable>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  titleWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
  },
  unreadBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
  },
  unreadBadgeText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  headerRightActions: {
    minWidth: 95,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  markReadBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
  },
  markReadText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: -0.1,
  },
  allReadIndicator: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  allReadText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  categoryRow: {
    flexDirection: "row",
    gap: 8,
  },
  categoryPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
  },
  categoryPillText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  categoryCountBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 8,
  },
  categoryCountText: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  loadingWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-start",
  },
  listContent: {
    paddingTop: 0,
  },
  errorWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 74,
    opacity: 0.6,
  },
  notifRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  notifLeftWrap: {
    justifyContent: "center",
    alignItems: "center",
  },
  notifIconWrap: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  notifActorAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
  },
  notifCenterCol: {
    flex: 1,
    marginLeft: 13,
    marginRight: 8,
    gap: 2,
  },
  notifTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  notifTitle: {
    fontSize: 14.5,
    flex: 1,
  },
  notifTime: {
    fontSize: 11.5,
    fontFamily: "Inter_400Regular",
  },
  notifMessage: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    lineHeight: 18,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 3,
  },
  actionLink: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  unreadDotTouch: {
    padding: 6,
    alignItems: "center",
    justifyContent: "center",
    minWidth: 22,
    minHeight: 22,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  readDotSpacer: {
    width: 8,
    height: 8,
  },
  emptyContainer: {
    alignItems: "center",
    paddingTop: 80,
    paddingHorizontal: 24,
    gap: 12,
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  emptyTitle: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
  },
  emptySubtitle: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 19,
    maxWidth: 300,
  },
  emptyCtaBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 999,
    marginTop: 10,
  },
  emptyCtaBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
});
