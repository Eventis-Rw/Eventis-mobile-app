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
import { getEventImage } from "@/constants/eventImages";
import type { Event } from "@/constants/events";
import { useChatOptional } from "@/context/ChatContext";
import { useEvents } from "@/context/EventsContext";
import { useNotificationsOptional } from "@/context/NotificationsContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { resolveAvatarUrl } from "@/services/apiChatService";
import { USE_NOTIFICATIONS_API } from "@/services/notificationService";

export type NotificationCategory = "all" | "events" | "activity" | "organizers";

export interface AppNotification {
  id: string;
  category: "events" | "activity" | "organizers";
  title: string;
  message: string;
  createdAtMs: number;
  timeAgo: string;
  isRead: boolean;
  iconName: React.ComponentProps<typeof Ionicons>["name"];
  badgeIconName: React.ComponentProps<typeof Ionicons>["name"];
  badgeBg: string;
  eventId?: string;
  actorAvatarUrl?: string;
  contactId?: string;
}

type NotificationSection = {
  title: string;
  data: AppNotification[];
};

const CATEGORY_TABS: { label: string; value: NotificationCategory }[] = [
  { label: "All", value: "all" },
  { label: "Events", value: "events" },
  { label: "Activity", value: "activity" },
  { label: "Organisers", value: "organizers" },
];

function shortTimeAgo(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const diff = Math.max(0, Date.now() - t);
  const m = Math.floor(diff / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  return `${Math.floor(d / 7)}w`;
}

function mapBackendCategory(cat: string): "events" | "activity" | "organizers" {
  const c = String(cat || "").toUpperCase();
  if (c === "EVENTS") return "events";
  if (c === "ORGANIZERS") return "organizers";
  return "activity";
}

function visualFor(
  cat: "events" | "activity" | "organizers",
  type?: string,
): {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  badgeIcon: React.ComponentProps<typeof Ionicons>["name"];
  badgeBg: string;
} {
  const t = String(type || "").toUpperCase();
  if (t.includes("LIKE")) {
    return { icon: "heart", badgeIcon: "heart", badgeBg: "#F43F5E" };
  }
  if (t.includes("COMMENT") || t.includes("REPLY")) {
    return { icon: "chatbubble", badgeIcon: "chatbubble", badgeBg: "#3B82F6" };
  }
  if (cat === "events" || t.includes("TICKET") || t.includes("BOOKING")) {
    return { icon: "ticket", badgeIcon: "ticket", badgeBg: "#F5B82E" };
  }
  if (cat === "organizers") {
    return { icon: "megaphone", badgeIcon: "megaphone", badgeBg: "#F5B82E" };
  }
  if (t.includes("REMINDER")) {
    return { icon: "calendar", badgeIcon: "calendar", badgeBg: "#F5B82E" };
  }
  if (t.includes("CONTACT_JOINED")) {
    return { icon: "person-add", badgeIcon: "person-add", badgeBg: "#22C55E" };
  }
  return { icon: "notifications", badgeIcon: "notifications", badgeBg: "#F5B82E" };
}

function groupByTime(items: AppNotification[]): NotificationSection[] {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const startOfWeek = startOfToday - 6 * 86_400_000;

  const buckets: Record<string, AppNotification[]> = {
    New: [],
    Today: [],
    Yesterday: [],
    "This week": [],
    Earlier: [],
  };

  for (const item of items) {
    if (!item.isRead && item.createdAtMs >= startOfToday) {
      buckets.New.push(item);
    } else if (item.createdAtMs >= startOfToday) {
      buckets.Today.push(item);
    } else if (item.createdAtMs >= startOfYesterday) {
      buckets.Yesterday.push(item);
    } else if (item.createdAtMs >= startOfWeek) {
      buckets["This week"].push(item);
    } else {
      buckets.Earlier.push(item);
    }
  }

  return Object.entries(buckets)
    .filter(([, list]) => list.length > 0)
    .map(([title, data]) => ({ title, data }));
}

export default function NotificationsScreen() {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const ctx = useNotificationsOptional();
  const chat = useChatOptional();
  const { events } = useEvents(false);
  const refreshNotifications = ctx?.refresh;

  const apiMode = Boolean(ctx && USE_NOTIFICATIONS_API);
  const [selectedCategory, setSelectedCategory] = useState<NotificationCategory>("all");
  const [refreshing, setRefreshing] = useState(false);
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});
  const [selectedNotification, setSelectedNotification] = useState<AppNotification | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (apiMode) void refreshNotifications?.();
    }, [apiMode, refreshNotifications]),
  );

  const eventsById = useMemo(() => {
    const map = new Map<string, Event>();
    for (const ev of events) map.set(ev.id, ev);
    return map;
  }, [events]);

  const notifications: AppNotification[] = useMemo(() => {
    if (!ctx) return [];
    return (ctx.notifications || []).map((n) => {
      const category = mapBackendCategory(n.category);
      const vis = visualFor(category, n.type);
      const eventId =
        typeof n.data?.eventId === "string"
          ? n.data.eventId
          : typeof n.data?.event_id === "string"
            ? n.data.event_id
            : undefined;
      const contactId =
        typeof n.data?.contactId === "string"
          ? n.data.contactId
          : typeof n.data?.actorId === "string"
            ? n.data.actorId
            : typeof n.data?.actor_id === "string"
              ? n.data.actor_id
              : typeof n.data?.senderId === "string"
                ? n.data.senderId
                : undefined;
      const rawActorAvatar =
        (typeof n.data?.actorAvatarUrl === "string" && n.data.actorAvatarUrl) ||
        (typeof n.data?.actor_avatar_url === "string" && n.data.actor_avatar_url) ||
        (typeof n.data?.avatarUrl === "string" && n.data.avatarUrl) ||
        (typeof n.data?.avatar_url === "string" && n.data.avatar_url) ||
        (contactId ? chat?.getContact(contactId)?.avatarUrl : undefined);
      const actorAvatarUrl = resolveAvatarUrl(rawActorAvatar) || undefined;
      const parsedMs = Date.parse(n.createdAt);
      return {
        id: n.id,
        category,
        title: n.title || "Notification",
        message: n.body || "",
        createdAtMs: Number.isFinite(parsedMs) ? parsedMs : 0,
        timeAgo: shortTimeAgo(n.createdAt),
        isRead: Boolean(n.readAt),
        iconName: vis.icon,
        badgeIconName: vis.badgeIcon,
        badgeBg: vis.badgeBg,
        eventId,
        actorAvatarUrl,
        contactId,
      };
    });
  }, [chat, ctx]);

  const unreadCount = useMemo(
    () => (apiMode ? (ctx?.unreadCount ?? 0) : notifications.filter((n) => !n.isRead).length),
    [apiMode, ctx?.unreadCount, notifications],
  );

  const unreadByCategory = useMemo(() => {
    const set = new Set<NotificationCategory>();
    for (const n of notifications) {
      if (!n.isRead) {
        set.add("all");
        set.add(n.category);
      }
    }
    return set;
  }, [notifications]);

  const filteredNotifications = useMemo(() => {
    if (selectedCategory === "all") return notifications;
    return notifications.filter((n) => n.category === selectedCategory);
  }, [notifications, selectedCategory]);

  const sections = useMemo(() => groupByTime(filteredNotifications), [filteredNotifications]);

  const handleMarkAllRead = useCallback(() => {
    if (Platform.OS !== "web") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
    void ctx?.markAllRead();
  }, [ctx]);

  const openTarget = useCallback(
    (item: AppNotification) => {
      setSelectedNotification(null);
      if (item.eventId) {
        router.push(`/event/${item.eventId}` as any);
      } else if (item.contactId) {
        void chat
          ?.startConversation(item.contactId)
          .then((convo) => router.navigate({ pathname: "/chat/[id]", params: { id: convo.id } }))
          .catch(() => undefined);
      } else if (item.category === "organizers") {
        router.push("/organiser" as any);
      }
    },
    [chat, router],
  );

  const handlePressNotification = useCallback(
    (item: AppNotification) => {
      if (Platform.OS !== "web") {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
      if (!item.isRead) void ctx?.markRead(item.id);
      const hasTarget = Boolean(item.eventId || item.contactId || item.category === "organizers");
      if (item.message.length > 95 || !hasTarget) {
        setSelectedNotification({ ...item, isRead: true });
      } else {
        openTarget(item);
      }
    },
    [ctx, openTarget],
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await ctx?.refresh();
    } finally {
      setRefreshing(false);
    }
  }, [ctx]);

  const loadingInitial = Boolean(ctx?.isLoading && notifications.length === 0);
  const selectedEvent = selectedNotification?.eventId
    ? eventsById.get(selectedNotification.eventId)
    : undefined;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <EventisHeader
        title="Notifications"
        align="center"
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)" as any))}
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

      {loadingInitial ? (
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
              progressBackgroundColor="#141418"
            />
          }
          renderSectionHeader={({ section }) => (
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionHeaderText}>{section.title}</Text>
            </View>
          )}
          renderItem={({ item }) => {
            const showAvatar = Boolean(item.actorAvatarUrl && !failedAvatars[item.id]);
            const linkedEvent = item.eventId ? eventsById.get(item.eventId) : undefined;
            const badgeIconColor = item.badgeBg === "#F5B82E" ? "#141108" : "#FFFFFF";

            return (
              <Pressable
                onPress={() => handlePressNotification(item)}
                accessibilityRole="button"
                accessibilityLabel={`${item.title}. ${item.message}`}
                style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
              >
                {/* Subtle unread gutter indicator */}
                <View style={styles.unreadGutter}>
                  {!item.isRead ? (
                    <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} />
                  ) : null}
                </View>

                {/* Left Avatar or Tonal Icon */}
                <View style={styles.avatarWrap}>
                  {showAvatar ? (
                    <>
                      <Image
                        source={{ uri: item.actorAvatarUrl! }}
                        style={styles.avatarImg}
                        resizeMode="cover"
                        onError={() =>
                          setFailedAvatars((prev) =>
                            prev[item.id] ? prev : { ...prev, [item.id]: true },
                          )
                        }
                      />
                      <View
                        style={[
                          styles.microBadge,
                          { backgroundColor: item.badgeBg },
                        ]}
                      >
                        <Ionicons name={item.badgeIconName} size={9.5} color={badgeIconColor} />
                      </View>
                    </>
                  ) : (
                    <View
                      style={[
                        styles.iconCircle,
                        !item.isRead && styles.iconCircleUnread,
                      ]}
                    >
                      <Ionicons
                        name={item.iconName}
                        size={20}
                        color={item.isRead ? "rgba(255, 255, 255, 0.72)" : colors.primary}
                      />
                    </View>
                  )}
                </View>

                {/* Editorial Text Column */}
                <View style={styles.rowBody}>
                  <Text
                    style={[
                      styles.rowTitle,
                      !item.isRead && styles.rowTitleUnread,
                    ]}
                    numberOfLines={1}
                  >
                    {item.title}
                  </Text>
                  <Text
                    style={[
                      styles.rowMessage,
                      !item.isRead && styles.rowMessageUnread,
                    ]}
                    numberOfLines={2}
                  >
                    {item.message}
                    {item.timeAgo ? (
                      <Text style={styles.inlineTime}>{"  "}{item.timeAgo}</Text>
                    ) : null}
                  </Text>
                </View>

                {/* Right Event Poster Thumbnail (Instagram-style visual anchor) */}
                {linkedEvent ? (
                  <Image
                    source={getEventImage(linkedEvent.image)}
                    style={styles.eventThumb}
                    resizeMode="cover"
                  />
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
                Tickets, event reminders, and replies will appear here.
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
          {selectedNotification ? (
            <View
              style={[
                styles.sheet,
                { paddingBottom: Math.max(insets.bottom, 16) + 12 },
              ]}
            >
              <View style={styles.sheetHandle} />
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle}>{selectedNotification.title}</Text>
                {selectedNotification.timeAgo ? (
                  <Text style={styles.sheetTime}>{selectedNotification.timeAgo}</Text>
                ) : null}
              </View>

              {selectedEvent ? (
                <Pressable
                  onPress={() => openTarget(selectedNotification)}
                  style={({ pressed }) => [styles.sheetEventRow, pressed && { opacity: 0.78 }]}
                >
                  <Image
                    source={getEventImage(selectedEvent.image)}
                    style={styles.sheetEventThumb}
                    resizeMode="cover"
                  />
                  <View style={styles.sheetEventCopy}>
                    <Text style={styles.sheetEventTitle} numberOfLines={1}>
                      {selectedEvent.title}
                    </Text>
                    <Text style={styles.sheetEventMeta} numberOfLines={1}>
                      {selectedEvent.location}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" />
                </Pressable>
              ) : null}

              <ScrollView style={styles.sheetBody} showsVerticalScrollIndicator={false}>
                <Text selectable style={styles.sheetMessage}>
                  {selectedNotification.message || "No additional details."}
                </Text>
              </ScrollView>

              <View style={styles.sheetActions}>
                {selectedNotification.eventId ||
                selectedNotification.contactId ||
                selectedNotification.category === "organizers" ? (
                  <Pressable
                    onPress={() => openTarget(selectedNotification)}
                    style={({ pressed }) => [
                      styles.sheetPrimaryBtn,
                      { backgroundColor: colors.primary, opacity: pressed ? 0.86 : 1 },
                    ]}
                    accessibilityRole="button"
                  >
                    <Text style={styles.sheetPrimaryText}>
                      {selectedNotification.eventId
                        ? "View event"
                        : selectedNotification.contactId
                          ? "Open chat"
                          : "Open"}
                    </Text>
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
          ) : null}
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
    borderColor: "#08080A",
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
  iconCircleUnread: {
    backgroundColor: "rgba(245, 184, 46, 0.13)",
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
  eventThumb: {
    width: 46,
    height: 46,
    borderRadius: 10,
    backgroundColor: "#16161C",
    flexShrink: 0,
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
  sheetEventRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  sheetEventThumb: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: "#1D1D24",
  },
  sheetEventCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  sheetEventTitle: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  sheetEventMeta: {
    color: "rgba(255, 255, 255, 0.5)",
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
    color: "#141108",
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
