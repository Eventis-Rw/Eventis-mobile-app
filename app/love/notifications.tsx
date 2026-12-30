import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { EventisHeader } from "@/components/EventisHeader";
import { type LoveActivityType } from "@/context/FindLoveDemoContext";
import {
  notificationTimeLabel,
  useFindLoveNotifications,
  type LoveNotification,
} from "@/context/FindLoveNotificationsContext";
import { useLoveProfiles } from "@/context/LoveProfilesContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";

type LoveNotificationCategory = "all" | "requests" | "activity" | "wallet";

type LoveSection = {
  title: string;
  data: LoveNotification[];
};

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

function visualFor(
  type: LoveActivityType,
  primary: string,
): { icon: keyof typeof Ionicons.glyphMap; badgeBg: string } {
  switch (type) {
    case "request":
      return { icon: "mail-unread", badgeBg: primary };
    case "connection":
      return { icon: "heart", badgeBg: primary };
    case "gift":
      return { icon: "gift", badgeBg: "#F59E0B" };
    case "purchase":
      return { icon: "card", badgeBg: "#22C55E" };
    case "message":
      return { icon: "chatbubble", badgeBg: "#8B5CF6" };
  }
}

function actionLabelFor(entry: LoveNotification): string | null {
  if (entry.type === "request") return "View";
  if (entry.type === "connection" && entry.profileId) return "Chat";
  if (entry.type === "message" && entry.profileId) return "Reply";
  if (entry.type === "purchase" || entry.type === "gift") return "Wallet";
  return null;
}

function groupByTime(items: LoveNotification[]): LoveSection[] {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const startOfWeek = startOfToday - 6 * 86_400_000;

  const buckets: Record<string, LoveNotification[]> = {
    New: [],
    Today: [],
    Yesterday: [],
    "This week": [],
    Earlier: [],
  };

  for (const item of items) {
    const ms = item.createdAt ? Date.parse(item.createdAt) : NaN;
    if (!Number.isFinite(ms)) {
      if (!item.read) buckets.New.push(item);
      else buckets.Today.push(item);
    } else if (!item.read && ms >= startOfToday) {
      buckets.New.push(item);
    } else if (ms >= startOfToday) {
      buckets.Today.push(item);
    } else if (ms >= startOfYesterday) {
      buckets.Yesterday.push(item);
    } else if (ms >= startOfWeek) {
      buckets["This week"].push(item);
    } else {
      buckets.Earlier.push(item);
    }
  }

  return Object.entries(buckets)
    .filter(([, list]) => list.length > 0)
    .map(([title, data]) => ({ title, data }));
}

export default function LoveNotificationsScreen() {
  const colors = useColors();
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
  const [selectedNotification, setSelectedNotification] = useState<LoveNotification | null>(null);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const unreadByCategory = useMemo(() => {
    const set = new Set<LoveNotificationCategory>();
    for (const item of notifications) {
      if (!item.read) {
        set.add("all");
        set.add(categoryFor(item.type));
      }
    }
    return set;
  }, [notifications]);

  const filteredNotifications = useMemo(() => {
    if (selectedCategory === "all") return notifications;
    return notifications.filter((entry) => categoryFor(entry.type) === selectedCategory);
  }, [notifications, selectedCategory]);

  const sections = useMemo(() => groupByTime(filteredNotifications), [filteredNotifications]);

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

  const openTarget = useCallback(
    (entry: LoveNotification) => {
      setSelectedNotification(null);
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
    [router],
  );

  const handlePressNotification = useCallback(
    (entry: LoveNotification) => {
      if (Platform.OS !== "web") {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
      markRead(entry.id);
      if (entry.description.length > 95 || !actionLabelFor(entry)) {
        setSelectedNotification({ ...entry, read: true });
      } else {
        openTarget(entry);
      }
    },
    [markRead, openTarget],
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
      <EventisHeader
        title="Notifications"
        align="center"
        onBack={back}
        right={
          unreadCount > 0 ? (
            <Pressable
              onPress={handleMarkAllRead}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Mark all notifications as read"
              style={({ pressed }) => [styles.markReadTap, pressed && { opacity: 0.65 }]}
            >
              <Text style={[styles.markReadLabel, { color: colors.primary }]}>Mark read</Text>
            </Pressable>
          ) : undefined
        }
      />

      {/* Symmetrical Full-Width Underline Tab Strip */}
      <View style={styles.tabBar}>
        {CATEGORY_TABS.map((tab) => {
          const active = selectedCategory === tab.value;
          const hasUnread = tab.value !== "all" && unreadByCategory.has(tab.value);
          return (
            <Pressable
              key={tab.value}
              onPress={() => {
                if (Platform.OS !== "web") {
                  Haptics.selectionAsync().catch(() => {});
                }
                setSelectedCategory(tab.value);
              }}
              style={styles.tabBtn}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <View style={styles.tabLabelRow}>
                <Text style={[styles.tabText, active && styles.tabTextActive]} numberOfLines={1}>
                  {tab.label}
                </Text>
                {hasUnread && !active ? (
                  <View style={[styles.tabDot, { backgroundColor: colors.primary }]} />
                ) : null}
              </View>
              <View
                style={[
                  styles.tabIndicator,
                  { backgroundColor: active ? colors.primary : "transparent" },
                ]}
              />
            </Pressable>
          );
        })}
      </View>

      {isLoading && !notifications.length ? (
        <View style={styles.emptyWrap}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          stickySectionHeadersEnabled={false}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.listContent,
            sections.length === 0 && styles.listEmptyGrow,
            { paddingBottom: Math.max(insets.bottom, 16) + 28 },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
              progressBackgroundColor="#14151B"
            />
          }
          ListHeaderComponent={
            error ? (
              <View style={styles.errorRow}>
                <Ionicons name="alert-circle-outline" size={16} color={colors.destructive} />
                <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
              </View>
            ) : undefined
          }
          renderSectionHeader={({ section }) => (
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionHeaderText}>{section.title}</Text>
            </View>
          )}
          renderItem={({ item }) => {
            const actorAvatarUrl = item.profileId
              ? getProfileById(item.profileId)?.imageUrl
              : undefined;
            const timeText = item.timeLabel ?? notificationTimeLabel(item.createdAt);
            const vis = visualFor(item.type, colors.primary);
            const actionLabel = item.type === "request" ? "View" : null;

            return (
              <Pressable
                onPress={() => handlePressNotification(item)}
                accessibilityRole={Platform.OS === "web" ? undefined : "button"}
                accessibilityLabel={`${item.title}. ${item.description}`}
                style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
              >
                <View style={styles.unreadGutter}>
                  {!item.read ? (
                    <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} />
                  ) : null}
                </View>

                <View style={styles.avatarWrap}>
                  {actorAvatarUrl ? (
                    <>
                      <Image
                        source={{ uri: actorAvatarUrl }}
                        style={styles.avatarImg}
                        resizeMode="cover"
                      />
                      <View style={[styles.microBadge, { backgroundColor: vis.badgeBg }]}>
                        <Ionicons name={vis.icon} size={9.5} color="#FFFFFF" />
                      </View>
                    </>
                  ) : (
                    <View
                      style={[
                        styles.iconCircle,
                        !item.read && { backgroundColor: `${colors.primary}20` },
                      ]}
                    >
                      <Ionicons
                        name={vis.icon}
                        size={20}
                        color={item.read ? "rgba(255, 255, 255, 0.72)" : colors.primary}
                      />
                    </View>
                  )}
                </View>

                <View style={styles.rowBody}>
                  <Text
                    style={[styles.rowTitle, !item.read && styles.rowTitleUnread]}
                    numberOfLines={1}
                  >
                    {item.title}
                  </Text>
                  <Text
                    style={[styles.rowMessage, !item.read && styles.rowMessageUnread]}
                    numberOfLines={2}
                  >
                    {item.description}
                    {timeText ? (
                      <Text style={styles.inlineTime}>{"  "}{timeText}</Text>
                    ) : null}
                  </Text>
                </View>

                {actionLabel ? (
                  <Pressable
                    onPress={() => openTarget(item)}
                    style={({ pressed }) => [
                      styles.rowActionPill,
                      { backgroundColor: colors.primary, opacity: pressed ? 0.82 : 1 },
                    ]}
                    accessibilityRole="button"
                  >
                    <Text style={styles.rowActionText}>{actionLabel}</Text>
                  </Pressable>
                ) : null}
              </Pressable>
            );
          }}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Ionicons
                name="notifications-outline"
                size={30}
                color="rgba(255, 255, 255, 0.26)"
              />
              <Text style={styles.emptyTitle}>
                {selectedCategory === "all"
                  ? "All caught up"
                  : `No ${selectedCategory} updates`}
              </Text>
              <Text style={styles.emptySub}>
                Requests, matches, and messages will appear here.
              </Text>
            </View>
          }
        />
      )}

      {/* Clean Solid Obsidian Detail Bottom Sheet */}
      <Modal
        visible={selectedNotification !== null}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setSelectedNotification(null)}
      >
        <View style={styles.sheetOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setSelectedNotification(null)}
            accessibilityLabel="Close"
          />
          {selectedNotification ? (() => {
            const actionLabel = actionLabelFor(selectedNotification);
            const timeText =
              selectedNotification.timeLabel ??
              notificationTimeLabel(selectedNotification.createdAt);
            return (
              <View
                style={[
                  styles.sheet,
                  { paddingBottom: Math.max(insets.bottom, 16) + 12 },
                ]}
              >
                <View style={styles.sheetHandle} />
                <View style={styles.sheetHeader}>
                  <Text style={styles.sheetTitle}>{selectedNotification.title}</Text>
                  {timeText ? <Text style={styles.sheetTime}>{timeText}</Text> : null}
                </View>

                <ScrollView style={styles.sheetBody} showsVerticalScrollIndicator={false}>
                  <Text selectable style={styles.sheetMessage}>
                    {selectedNotification.description || "No additional details."}
                  </Text>
                </ScrollView>

                <View style={styles.sheetActions}>
                  {actionLabel ? (
                    <Pressable
                      onPress={() => openTarget(selectedNotification)}
                      style={({ pressed }) => [
                        styles.sheetPrimaryBtn,
                        { backgroundColor: colors.primary, opacity: pressed ? 0.86 : 1 },
                      ]}
                      accessibilityRole="button"
                    >
                      <Text style={styles.sheetPrimaryText}>{actionLabel}</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    onPress={() => setSelectedNotification(null)}
                    style={({ pressed }) => [
                      styles.sheetSecondaryBtn,
                      { opacity: pressed ? 0.78 : 1 },
                    ]}
                    accessibilityRole="button"
                  >
                    <Text style={styles.sheetSecondaryText}>Close</Text>
                  </Pressable>
                </View>
              </View>
            );
          })() : null}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  markReadTap: {
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  markReadLabel: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  tabBar: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.08)",
    paddingHorizontal: 8,
  },
  tabBtn: {
    flex: 1,
    alignItems: "center",
    paddingTop: 6,
    paddingBottom: 11,
    position: "relative",
  },
  tabLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  tabText: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  tabTextActive: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
  },
  tabDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  tabIndicator: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: 0,
    height: 2,
    borderRadius: 1,
  },
  listContent: {
    paddingTop: 4,
  },
  listEmptyGrow: {
    flexGrow: 1,
  },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  sectionHeader: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 6,
  },
  sectionHeaderText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 6,
    paddingRight: 18,
    paddingVertical: 11,
    gap: 11,
  },
  rowPressed: {
    backgroundColor: "rgba(255, 255, 255, 0.04)",
  },
  unreadGutter: {
    width: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  avatarWrap: {
    width: 46,
    height: 46,
    position: "relative",
    flexShrink: 0,
  },
  avatarImg: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "#1B1B22",
  },
  microBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 19,
    height: 19,
    borderRadius: 9.5,
    borderWidth: 2,
    borderColor: "#07070B",
    alignItems: "center",
    justifyContent: "center",
  },
  iconCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "#15151B",
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowTitle: {
    color: "rgba(255, 255, 255, 0.88)",
    fontSize: 14.5,
    lineHeight: 19,
    fontFamily: "Inter_600SemiBold",
  },
  rowTitleUnread: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
  },
  rowMessage: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 13.5,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
  },
  rowMessageUnread: {
    color: "rgba(255, 255, 255, 0.78)",
  },
  inlineTime: {
    color: "rgba(255, 255, 255, 0.4)",
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
  },
  rowActionPill: {
    height: 32,
    paddingHorizontal: 14,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  rowActionText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  emptyWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 36,
    gap: 8,
  },
  emptyTitle: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    marginTop: 4,
  },
  emptySub: {
    color: "rgba(255, 255, 255, 0.46)",
    fontSize: 13.5,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  sheetOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.7)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#141418",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
    paddingHorizontal: 20,
    paddingTop: 10,
    maxHeight: "75%",
    gap: 14,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255, 255, 255, 0.24)",
    alignSelf: "center",
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 10,
  },
  sheetTitle: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 17,
    lineHeight: 23,
    fontFamily: "Inter_700Bold",
  },
  sheetTime: {
    color: "rgba(255, 255, 255, 0.45)",
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
  },
  sheetBody: {
    maxHeight: 240,
  },
  sheetMessage: {
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 14.5,
    lineHeight: 22,
    fontFamily: "Inter_400Regular",
  },
  sheetActions: {
    gap: 10,
    marginTop: 4,
  },
  sheetPrimaryBtn: {
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetPrimaryText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  sheetSecondaryBtn: {
    height: 46,
    borderRadius: 23,
    backgroundColor: "#23232B",
    alignItems: "center",
    justifyContent: "center",
  },
  sheetSecondaryText: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
  },
});
