import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
import {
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

import { EventisHeader, EventisIconButton } from "@/components/EventisHeader";
import { useChatOptional } from "@/context/ChatContext";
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
  timeAgo: string;
  isRead: boolean;
  iconName: React.ComponentProps<typeof Ionicons>["name"];
  iconColor: string;
  iconBg: string;
  eventId?: string;
  actorAvatarUrl?: string;
  contactId?: string;
}

const DEMO_NOTIFICATIONS: AppNotification[] = [
  {
    id: "notif_1",
    category: "events",
    title: "Upcoming Event Tomorrow",
    message: "Neon Pulse Music Festival starts tomorrow at 18:00 at BK Arena. Digital pass ready at Gate 2.",
    timeAgo: "25m ago",
    isRead: false,
    iconName: "calendar",
    iconColor: "#F5B82E",
    iconBg: "rgba(245, 184, 46, 0.16)",
    eventId: "evt_1",
  },
  {
    id: "notif_2",
    category: "events",
    title: "Ticket Confirmed",
    message: "Your VIP pass for FutureTech Summit 2026 has been issued. Tap to view QR barcode.",
    timeAgo: "1h ago",
    isRead: false,
    iconName: "ticket",
    iconColor: "#F5B82E",
    iconBg: "rgba(245, 184, 46, 0.14)",
    eventId: "evt_2",
  },
  {
    id: "notif_3",
    category: "activity",
    title: "Sarah K. liked your comment",
    message: '"Can\'t wait for this festival! See you all there 🔥"',
    timeAgo: "2h ago",
    isRead: false,
    iconName: "heart",
    iconColor: "#F5B82E",
    iconBg: "rgba(245, 184, 46, 0.16)",
    actorAvatarUrl: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200",
  },
  {
    id: "notif_4",
    category: "organizers",
    title: "Kigali Jazz Junction",
    message: "Posted 3 backstage moments for tonight's Jazz Under The Stars live stream.",
    timeAgo: "4h ago",
    isRead: true,
    iconName: "megaphone",
    iconColor: "#F5B82E",
    iconBg: "rgba(245, 184, 46, 0.14)",
    actorAvatarUrl: "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=200",
  },
  {
    id: "notif_5",
    category: "activity",
    title: "David M. replied to your comment",
    message: '"Are you going to the VIP backstage area before the show?"',
    timeAgo: "1d ago",
    isRead: true,
    iconName: "chatbubble",
    iconColor: "#F5B82E",
    iconBg: "rgba(245, 184, 46, 0.14)",
    actorAvatarUrl: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200",
  },
];

const CATEGORY_TABS: { label: string; value: NotificationCategory }[] = [
  { label: "All", value: "all" },
  { label: "Events", value: "events" },
  { label: "Activity", value: "activity" },
  { label: "Organizers", value: "organizers" },
];

function timeAgo(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const diff = Math.max(0, Date.now() - t);
  const m = Math.floor(diff / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function mapBackendCategory(cat: string): "events" | "activity" | "organizers" {
  const c = String(cat || "").toUpperCase();
  if (c === "EVENTS") return "events";
  if (c === "ORGANIZERS") return "organizers";
  return "activity";
}

function iconFor(cat: "events" | "activity" | "organizers", type?: string): { name: React.ComponentProps<typeof Ionicons>["name"]; color: string; bg: string } {
  const t = String(type || "").toUpperCase();
  const brand = { color: "#F5B82E", bg: "rgba(245, 184, 46, 0.14)" };
  if (t.includes("LIKE")) return { name: "heart", ...brand };
  if (t.includes("COMMENT")) return { name: "chatbubble", ...brand };
  if (cat === "events" || t.includes("TICKET") || t.includes("BOOKING")) return { name: "ticket", ...brand };
  if (cat === "organizers") return { name: "megaphone", ...brand };
  if (t.includes("REMINDER")) return { name: "calendar", ...brand };
  if (t.includes("CONTACT_JOINED")) return { name: "person-add", ...brand };
  return { name: "notifications", ...brand };
}

export default function NotificationsScreen() {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const ctx = useNotificationsOptional();
  const chat = useChatOptional();
  const refreshNotifications = ctx?.refresh;

  const apiMode = !!ctx && USE_NOTIFICATIONS_API;
  const [selectedCategory, setSelectedCategory] = useState<NotificationCategory>("all");
  const [refreshing, setRefreshing] = useState(false);
  const [demoNotifications, setDemoNotifications] = useState<AppNotification[]>(DEMO_NOTIFICATIONS);
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});
  const [headerHeight, setHeaderHeight] = useState(insets.top + 110);

  useFocusEffect(useCallback(() => {
    if (apiMode) void refreshNotifications?.();
  }, [apiMode, refreshNotifications]));

  const apiNotifications: AppNotification[] = useMemo(() => {
    if (!apiMode || !ctx) return [];
    return (ctx.notifications || []).map((n) => {
      const category = mapBackendCategory(n.category);
      const icon = iconFor(category, n.type);
      const eventId = typeof n.data?.eventId === "string" ? n.data.eventId : typeof n.data?.event_id === "string" ? n.data.event_id : undefined;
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
      return {
        id: n.id,
        category,
        title: n.title || "Notification",
        message: n.body || "",
        timeAgo: timeAgo(n.createdAt),
        isRead: !!n.readAt,
        iconName: icon.name,
        iconColor: icon.color,
        iconBg: icon.bg,
        eventId,
        actorAvatarUrl,
        contactId,
      };
    });
  }, [apiMode, chat, ctx]);

  const notifications = apiMode && apiNotifications.length > 0 ? apiNotifications : demoNotifications;

  const unreadCount = useMemo(
    () => apiMode && apiNotifications.length > 0
      ? (ctx?.unreadCount ?? 0)
      : notifications.filter((n) => !n.isRead).length,
    [apiMode, apiNotifications.length, ctx?.unreadCount, notifications]
  );

  const filteredNotifications = useMemo(() => {
    if (selectedCategory === "all") return notifications;
    return notifications.filter((n) => n.category === selectedCategory);
  }, [notifications, selectedCategory]);

  const handleMarkAllRead = useCallback(() => {
    if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    if (apiMode && apiNotifications.length > 0) {
      void ctx?.markAllRead();
    }
    setDemoNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  }, [apiMode, apiNotifications.length, ctx]);

  const handleToggleRead = useCallback(
    (e: any, item: AppNotification) => {
      e?.stopPropagation?.();
      if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
      if (apiMode && apiNotifications.length > 0) {
        void ctx?.markRead(item.id);
      }
      setDemoNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, isRead: !n.isRead } : n))
      );
    },
    [apiMode, apiNotifications.length, ctx]
  );

  const handlePressNotification = useCallback(
    (item: AppNotification) => {
      if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      if (apiMode && apiNotifications.length > 0) {
        void ctx?.markRead(item.id);
      }
      setDemoNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)));
      if (item.eventId) router.push(`/event/${item.eventId}` as any);
      else if (item.contactId) {
        void chat
          ?.startConversation(item.contactId)
          .then((convo) => router.navigate({ pathname: "/chat/[id]", params: { id: convo.id } }))
          .catch(() => undefined);
      }
    },
    [apiMode, apiNotifications.length, chat, ctx, router]
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      if (apiMode) await ctx?.refresh();
      else await new Promise((r) => setTimeout(r, 400));
    } finally {
      setRefreshing(false);
    }
  }, [apiMode, chat, ctx]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <EventisHeader
        title="Notifications"
        align="center"
        translucent
        onLayout={(e) => {
          const next = Math.round(e.nativeEvent.layout.height);
          if (next > 0 && Math.abs(next - headerHeight) > 1) {
            setHeaderHeight(next);
          }
        }}
        onBack={() => router.back()}
        right={
          unreadCount > 0 ? (
            <EventisIconButton
              icon="checkmark-done"
              onPress={handleMarkAllRead}
              accessibilityLabel="Mark all as read"
              active
            />
          ) : (
            <View style={styles.headerSpacer} />
          )
        }
        bottom={
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.categoryScroll}
            contentContainerStyle={styles.categoryRow}
          >
            {CATEGORY_TABS.map((tab) => {
              const isSelected = selectedCategory === tab.value;
              const count =
                tab.value === "all"
                  ? notifications.length
                  : notifications.filter((n) => n.category === tab.value).length;
              return (
                <Pressable
                  key={tab.value}
                  onPress={() => {
                    if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                    setSelectedCategory(tab.value);
                  }}
                  style={[
                    styles.categoryPill,
                    isSelected
                      ? { backgroundColor: colors.primary, borderColor: colors.primary }
                      : { backgroundColor: "#151519", borderColor: "rgba(255, 255, 255, 0.09)" },
                  ]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isSelected }}
                >
                  <Text
                    style={[
                      styles.categoryPillText,
                      {
                        color: isSelected ? colors.primaryForeground : "rgba(255, 255, 255, 0.82)",
                        fontFamily: isSelected ? "Inter_700Bold" : "Inter_500Medium",
                      },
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
                            ? "rgba(20, 17, 8, 0.18)"
                            : "rgba(255, 255, 255, 0.09)",
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.categoryCountText,
                          {
                            color: isSelected
                              ? colors.primaryForeground
                              : colors.mutedForeground,
                          },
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
        }
      />

      {/* Notifications Card List */}
      <FlatList
        data={filteredNotifications}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[
          styles.listContent,
          {
            paddingTop: headerHeight + 10,
            paddingBottom: Math.max(insets.bottom, 16) + 24,
          },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            progressViewOffset={headerHeight}
            tintColor={colors.primary}
          />
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => handlePressNotification(item)}
            style={({ pressed }) => [
              styles.notifCard,
              {
                backgroundColor: item.isRead ? "#131317" : "#181714",
                borderColor: item.isRead
                  ? "rgba(255, 255, 255, 0.08)"
                  : "rgba(245, 184, 46, 0.34)",
                opacity: pressed ? 0.84 : 1,
                transform: [{ scale: pressed ? 0.99 : 1 }],
              },
            ]}
          >
            {/* Left Avatar / Icon with Micro Category Badge */}
            <View style={styles.notifLeftWrap}>
              {item.actorAvatarUrl && !failedAvatars[item.id] ? (
                <View style={styles.avatarContainer}>
                  <Image
                    source={{ uri: item.actorAvatarUrl }}
                    style={styles.notifActorAvatar}
                    resizeMode="cover"
                    onError={() =>
                      setFailedAvatars((prev) =>
                        prev[item.id] ? prev : { ...prev, [item.id]: true },
                      )
                    }
                  />
                  <View
                    style={[
                      styles.avatarMicroBadge,
                      { backgroundColor: "#151519", borderColor: "#08080A" },
                    ]}
                  >
                    <Ionicons name={item.iconName} size={10} color={item.iconColor} />
                  </View>
                </View>
              ) : (
                <View
                  style={[
                    styles.notifIconWrap,
                    {
                      backgroundColor: item.iconBg,
                      borderColor: `${item.iconColor}33`,
                      borderWidth: 1,
                    },
                  ]}
                >
                  <Ionicons name={item.iconName} size={21} color={item.iconColor} />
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
                      fontFamily: item.isRead ? "Inter_600SemiBold" : "Inter_700Bold",
                    },
                  ]}
                  numberOfLines={1}
                >
                  {item.title}
                </Text>
                <View style={styles.metaRight}>
                  <Text style={[styles.notifTime, { color: colors.mutedForeground }]}>
                    {item.timeAgo}
                  </Text>
                  <Pressable
                    onPress={(e) => handleToggleRead(e, item)}
                    hitSlop={12}
                    style={styles.unreadDotTouch}
                    accessibilityRole="button"
                    accessibilityLabel={item.isRead ? "Mark as unread" : "Mark as read"}
                  >
                    {!item.isRead ? (
                      <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} />
                    ) : (
                      <View style={styles.readDotSpacer} />
                    )}
                  </Pressable>
                </View>
              </View>

              <Text
                style={[
                  styles.notifMessage,
                  { color: item.isRead ? colors.mutedForeground : "rgba(255, 255, 255, 0.88)" },
                ]}
                numberOfLines={2}
              >
                {item.message}
              </Text>

              {item.eventId ? (
                <View style={styles.viewEventRow}>
                  <Text style={[styles.viewEventLink, { color: colors.primary }]}>
                    View event details
                  </Text>
                  <Ionicons name="arrow-forward" size={12} color={colors.primary} />
                </View>
              ) : null}
            </View>
          </Pressable>
        )}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <View
              style={[
                styles.emptyIconCircle,
                {
                  backgroundColor: "#151519",
                  borderColor: "rgba(245, 184, 46, 0.28)",
                  borderWidth: 1,
                },
              ]}
            >
              <Ionicons name="notifications-off-outline" size={38} color={colors.primary} />
            </View>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No notifications yet</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>
              {apiMode
                ? "You're all caught up. Event reminders, tickets, and activity updates will appear here."
                : "Notifications will appear here when they are available."}
            </Text>
            <Pressable
              style={({ pressed }) => [
                styles.emptyCtaBtn,
                { backgroundColor: colors.primary },
                pressed && { opacity: 0.88, transform: [{ scale: 0.98 }] },
              ]}
              onPress={() => router.push("/(tabs)" as any)}
            >
              <Ionicons name="compass" size={17} color={colors.primaryForeground} />
              <Text style={[styles.emptyCtaBtnText, { color: colors.primaryForeground }]}>
                EXPLORE EVENTS
              </Text>
            </Pressable>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  headerSpacer: {
    width: 40,
    height: 40,
  },
  categoryScroll: {
    marginHorizontal: -16,
  },
  categoryRow: {
    flexDirection: "row",
    paddingHorizontal: 16,
    gap: 8,
  },
  categoryPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 999,
    borderWidth: 1,
  },
  categoryPillText: {
    fontSize: 13,
  },
  categoryCountBadge: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  categoryCountText: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
    gap: 10,
  },
  notifCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
    gap: 12,
  },
  notifLeftWrap: {
    justifyContent: "center",
    alignItems: "center",
    paddingTop: 2,
  },
  avatarContainer: {
    position: "relative",
  },
  avatarMicroBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  notifIconWrap: {
    width: 46,
    height: 46,
    borderRadius: 16,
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
    minWidth: 0,
    gap: 4,
  },
  notifTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  notifTitle: {
    fontSize: 15,
    flex: 1,
    letterSpacing: -0.2,
  },
  metaRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  notifTime: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  notifMessage: {
    fontSize: 13.5,
    fontFamily: "Inter_400Regular",
    lineHeight: 19,
  },
  viewEventRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 4,
  },
  viewEventLink: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  unreadDotTouch: {
    padding: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  readDotSpacer: {
    width: 0,
    height: 0,
  },
  emptyContainer: {
    alignItems: "center",
    paddingTop: 72,
    paddingHorizontal: 16,
    gap: 12,
  },
  emptyIconCircle: {
    width: 88,
    height: 88,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
  },
  emptyTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  emptySubtitle: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
    maxWidth: 310,
  },
  emptyCtaBtn: {
    width: "100%",
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 999,
    marginTop: 14,
  },
  emptyCtaBtnText: {
    color: "#141108",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.5,
  },
});
