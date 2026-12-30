import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Image,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { notificationPalette } from "@/constants/colors";
import { useChatOptional } from "@/context/ChatContext";
import { useNotificationsOptional } from "@/context/NotificationsContext";
import { useTheme } from "@/context/ThemeContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import {
  dismissNotificationsForConversation,
  getCachedDeviceNotificationPrefs,
  loadDeviceNotificationPrefs,
  subscribeDeviceNotificationPrefs,
  type DeviceNotificationPrefs,
} from "@/services/notificationEngine";
import { stripChatListTags } from "@/utils/chatLists";

function initialsOf(name?: string): string {
  if (!name?.trim()) return "E";
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p.charAt(0).toUpperCase())
      .join("") || "E"
  );
}

/**
 * Senior-grade unlocked/foreground heads-up notification host:
 * - Rich avatar/initials + Group Name · Sender Name context + "now" timestamp
 * - Subtle haptic feedback (respecting user device preferences)
 * - Smart 5s auto-dismiss (paused while typing an inline Quick Reply)
 * - Inline Quick Reply directly inside the banner without leaving the current screen
 * - Swipe up or sideways with spring physics to dismiss
 * - Deep-links directly to chats, events, live rooms, or notifications
 */
export function NotificationPopupHost() {
  const ctx = useNotificationsOptional();
  const chat = useChatOptional();
  const [devicePrefs, setDevicePrefs] = useState<DeviceNotificationPrefs>(
    getCachedDeviceNotificationPrefs,
  );
  useEffect(() => {
    void loadDeviceNotificationPrefs().then(setDevicePrefs);
    return subscribeDeviceNotificationPrefs(setDevicePrefs);
  }, []);

  const bannersEnabled = devicePrefs.inAppBanners;
  const popup = bannersEnabled ? ctx?.popup : null;
  const message = bannersEnabled ? chat?.notification : null;
  const joined = bannersEnabled && !message ? chat?.contactJoined : null;
  const visible = Boolean(message || joined || popup);

  const colors = useColors();
  const { scheme } = useTheme();
  const palette = notificationPalette[scheme];
  const insets = useAppSafeAreaInsets();
  const router = useRouter();

  const translate = useRef(new Animated.Value(-140)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const swipeX = useRef(new Animated.Value(0)).current;
  const swipeY = useRef(new Animated.Value(0)).current;

  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);

  const conversation = message
    ? chat?.getConversation(message.conversationId)
    : undefined;
  const isGroup = conversation?.isGroup === true;
  const senderContact = message?.senderId
    ? chat?.contacts.find((c) => c.id === message.senderId)
    : undefined;
  const convoContact = conversation
    ? chat?.getContact(conversation.contactId)
    : undefined;

  const senderPhoto =
    senderContact?.avatarUrl ?? convoContact?.avatarUrl ?? undefined;
  const senderName = senderContact?.name ?? convoContact?.name;
  const groupTitle = isGroup
    ? conversation?.title || convoContact?.name || "Group"
    : undefined;

  const bannerKey = message
    ? `msg:${message.conversationId}:${message.previews?.length ?? 1}:${message.text}`
    : joined
      ? `join:${joined.contactId}`
      : popup
        ? `pop:${popup.id}`
        : "";

  const dismiss = message
    ? () => chat?.dismissNotification()
    : joined
      ? () => chat?.dismissContactJoined()
      : () => ctx?.dismissPopup();

  // Reset inline reply state when a different conversation or banner appears
  useEffect(() => {
    swipeX.setValue(0);
    swipeY.setValue(0);
    if (!message) {
      setReplyOpen(false);
      setReplyText("");
      setSendingReply(false);
    }
  }, [message?.conversationId, joined?.contactId, popup?.id, swipeX, swipeY]);

  // Subtle haptic tap when a fresh foreground banner arrives
  const lastHapticKeyRef = useRef("");
  useEffect(() => {
    if (!bannerKey || bannerKey === lastHapticKeyRef.current) return;
    lastHapticKeyRef.current = bannerKey;
    if (Platform.OS !== "web" && devicePrefs.inAppHaptics) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
  }, [bannerKey, devicePrefs.inAppHaptics]);

  // Smart auto-dismiss for chat messages (5.2s) & joined notices (4.5s); paused while replying
  useEffect(() => {
    if (replyOpen) return;
    if (message) {
      const timer = setTimeout(() => {
        chat?.dismissNotification(message);
      }, 5200);
      return () => clearTimeout(timer);
    }
    if (joined) {
      const timer = setTimeout(() => {
        chat?.dismissContactJoined();
      }, 4500);
      return () => clearTimeout(timer);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message, joined?.contactId, replyOpen]);

  const swipeResponder = useMemo(() => {
    const reset = () =>
      Animated.parallel(
        [swipeX, swipeY].map((value) =>
          Animated.spring(value, { toValue: 0, useNativeDriver: true }),
        ),
      ).start();
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) =>
        !replyOpen && (g.dy < -8 || Math.abs(g.dx) > 14),
      onPanResponderMove: (_, g) => {
        swipeX.setValue(g.dx);
        swipeY.setValue(Math.min(0, g.dy));
      },
      onPanResponderRelease: (_, g) => {
        if (
          g.dy < -32 ||
          g.vy < -0.55 ||
          Math.abs(g.dx) > 65 ||
          Math.abs(g.vx) > 0.55
        ) {
          dismiss?.();
        } else {
          reset();
        }
      },
      onPanResponderTerminate: reset,
    });
  }, [dismiss, replyOpen, swipeX, swipeY]);

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.spring(translate, {
          toValue: 0,
          useNativeDriver: true,
          tension: 85,
          friction: 11,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(translate, {
          toValue: -140,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0,
          duration: 150,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [visible, translate, opacity]);

  if (!ctx && !chat) return null;

  const handleOpenBanner = () => {
    setReplyOpen(false);
    setReplyText("");
    dismiss?.();

    if (message) {
      void dismissNotificationsForConversation(message.conversationId);
      router.navigate({
        pathname: "/chat/[id]",
        params: { id: message.conversationId },
      });
      return;
    }

    if (joined) {
      void chat
        ?.startConversation(joined.contactId)
        .then((convo) =>
          router.navigate({
            pathname: "/chat/[id]",
            params: { id: convo.id },
          }),
        )
        .catch(() => undefined);
      return;
    }

    if (popup) {
      void ctx?.markRead(popup.id);
      const data = (popup.data ?? {}) as {
        conversationId?: string;
        eventId?: string;
        type?: string;
        service?: string;
      };
      if (data.service === "FINDLOVE") {
        router.push(
          data.conversationId ? "/love/(tabs)/messages" : "/love/notifications",
        );
      } else if (data.type === "live_host_request") {
        router.push("/(tabs)/live");
      } else if (typeof data.conversationId === "string" && data.conversationId) {
        router.navigate({
          pathname: "/chat/[id]",
          params: { id: data.conversationId },
        });
      } else if (typeof data.eventId === "string" && data.eventId) {
        router.push({
          pathname: "/event/[id]",
          params: { id: data.eventId },
        });
      } else {
        router.push("/notifications");
      }
    }
  };

  const handleSendQuickReply = async () => {
    const clean = replyText.trim();
    if (!message || !chat || !clean || sendingReply) return;
    setSendingReply(true);
    try {
      await chat.sendMessage(message.conversationId, clean);
      await chat.markConversationRead(message.conversationId).catch(() => {});
      void dismissNotificationsForConversation(message.conversationId);
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
      }
      setReplyText("");
      setReplyOpen(false);
      chat.dismissNotification();
    } catch {
      // Keep input open so user doesn't lose text on a flaky network
    } finally {
      setSendingReply(false);
    }
  };

  const previewLines = message
    ? (message.previews?.map((p) => stripChatListTags(p)) ?? [
        stripChatListTags(message.text),
      ])
    : [];
  const extraCount =
    previewLines.length > 1 ? previewLines.length - 1 : 0;
  const primaryTitle = message
    ? isGroup
      ? groupTitle || "Group chat"
      : senderName || "New message"
    : joined
      ? "New on Eventis"
      : popup?.title || "Eventis";
  const secondaryMeta =
    message && isGroup && senderName && senderName !== groupTitle
      ? senderName
      : undefined;
  const bodyText = message
    ? previewLines[previewLines.length - 1] || "New message"
    : joined
      ? `${joined.name} has joined Eventis!`
      : popup?.body || "";
  const avatarUri = message ? senderPhoto : joined?.avatarUrl;
  const placeholderColor =
    scheme === "dark"
      ? "rgba(161, 161, 170, 0.48)"
      : "rgba(100, 116, 139, 0.5)";

  return (
    <View
      pointerEvents="box-none"
      style={[StyleSheet.absoluteFill, { zIndex: 120 }]}
    >
      <Animated.View
        {...swipeResponder.panHandlers}
        pointerEvents={visible ? "auto" : "none"}
        style={[
          styles.wrap,
          {
            top: insets.top + 8,
            transform: [
              { translateY: Animated.add(translate, swipeY) },
              { translateX: swipeX },
            ],
            opacity,
          },
        ]}
      >
        {message || joined || popup ? (
          <View
            style={[
              styles.card,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Pressable
              accessibilityRole={Platform.OS === "web" ? undefined : "button"}
              accessibilityLabel={
                message
                  ? `Open chat with ${primaryTitle}`
                  : joined
                    ? `Start chat with ${joined.name}`
                    : "Open notification"
              }
              onPress={handleOpenBanner}
              style={styles.row}
            >
              {/* Avatar / Branded Badge */}
              <View style={styles.avatarWrap}>
                <View style={[styles.icon, { backgroundColor: palette.input }]}>
                  {avatarUri ? (
                    <Image
                      source={{ uri: avatarUri }}
                      style={styles.avatarImg}
                    />
                  ) : message ? (
                    <Text
                      style={[styles.avatarInitials, { color: colors.primary }]}
                    >
                      {initialsOf(primaryTitle)}
                    </Text>
                  ) : (
                    <Ionicons
                      name={
                        joined
                          ? "person-add"
                          : popup?.category === "BOOKING"
                            ? "ticket-outline"
                            : "notifications-outline"
                      }
                      size={20}
                      color={colors.primary}
                    />
                  )}
                </View>
                <View
                  style={[
                    styles.miniTypeDot,
                    {
                      backgroundColor: message
                        ? colors.primary
                        : joined
                          ? "#16A34A"
                          : colors.primary,
                      borderColor: palette.surface,
                    },
                  ]}
                >
                  <Ionicons
                    name={
                      message
                        ? "chatbubble"
                        : joined
                          ? "person"
                          : "notifications"
                    }
                    size={9}
                    color="#FFFFFF"
                  />
                </View>
              </View>

              {/* Title + Sender + Message Preview */}
              <View style={styles.body}>
                <View style={styles.titleRow}>
                  <Text
                    style={[styles.title, { color: colors.foreground }]}
                    numberOfLines={1}
                  >
                    {primaryTitle}
                  </Text>
                  {extraCount > 0 ? (
                    <View
                      style={[
                        styles.countBadge,
                        { backgroundColor: `${colors.primary}1C` },
                      ]}
                    >
                      <Text
                        style={[
                          styles.countBadgeText,
                          { color: colors.primary },
                        ]}
                      >
                        +{extraCount}
                      </Text>
                    </View>
                  ) : null}
                  <Text
                    style={[styles.nowLabel, { color: colors.mutedForeground }]}
                  >
                    now
                  </Text>
                </View>

                <Text
                  style={[styles.text, { color: colors.mutedForeground }]}
                  numberOfLines={2}
                >
                  {secondaryMeta ? `${secondaryMeta}: ` : ""}
                  {bodyText}
                </Text>
              </View>

              {/* Quick Actions: Reply (for messages) + Close */}
              <View style={styles.rightActions}>
                {message && !replyOpen ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Quick reply"
                    onPress={(e) => {
                      e.stopPropagation?.();
                      setReplyOpen(true);
                    }}
                    hitSlop={6}
                    style={[
                      styles.replyChip,
                      { backgroundColor: `${colors.primary}16` },
                    ]}
                  >
                    <Text
                      style={[styles.replyChipText, { color: colors.primary }]}
                    >
                      Reply
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Dismiss notification"
                  onPress={(e) => {
                    e.stopPropagation?.();
                    setReplyOpen(false);
                    setReplyText("");
                    dismiss?.();
                  }}
                  hitSlop={8}
                  style={styles.close}
                >
                  <Ionicons
                    name="close"
                    size={17}
                    color={colors.mutedForeground}
                  />
                </Pressable>
              </View>
            </Pressable>

            {/* Inline Quick Reply Bar (reply directly without leaving current screen) */}
            {message && replyOpen ? (
              <View
                style={[
                  styles.replyBar,
                  { borderTopColor: palette.border },
                ]}
              >
                <TextInput
                  autoFocus
                  value={replyText}
                  onChangeText={setReplyText}
                  onSubmitEditing={() => void handleSendQuickReply()}
                  returnKeyType="send"
                  placeholder={`Reply to ${primaryTitle}…`}
                  placeholderTextColor={placeholderColor}
                  maxLength={500}
                  style={[
                    styles.replyInput,
                    {
                      color: colors.foreground,
                      backgroundColor: palette.input,
                      borderColor: palette.border,
                    },
                  ]}
                />
                <Pressable
                  disabled={!replyText.trim() || sendingReply}
                  onPress={() => void handleSendQuickReply()}
                  accessibilityRole="button"
                  accessibilityLabel="Send reply"
                  style={({ pressed }) => [
                    styles.sendBtn,
                    {
                      backgroundColor: colors.primary,
                      opacity:
                        !replyText.trim() || sendingReply
                          ? 0.45
                          : pressed
                            ? 0.85
                            : 1,
                    },
                  ]}
                >
                  {sendingReply ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Ionicons name="send" size={14} color="#FFFFFF" />
                  )}
                </Pressable>
              </View>
            ) : null}

            {/* Subtle swipe-up pill hint */}
            <View
              style={[
                styles.swipePill,
                { backgroundColor: palette.border },
              ]}
            />
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 12, right: 12 },
  card: {
    borderWidth: 1,
    borderRadius: 22,
    paddingHorizontal: 13,
    paddingTop: 11,
    paddingBottom: 7,
    gap: 8,
    ...(Platform.OS === "web"
      ? { boxShadow: "0 10px 28px rgba(0,0,0,0.16)" }
      : {
          elevation: 10,
          shadowColor: "#000",
          shadowOpacity: 0.18,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: 6 },
        }),
  },
  row: { flexDirection: "row", alignItems: "center", gap: 11 },
  avatarWrap: {
    position: "relative",
    width: 42,
    height: 42,
  },
  icon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarImg: {
    width: 42,
    height: 42,
    borderRadius: 21,
  },
  avatarInitials: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  miniTypeDot: {
    position: "absolute",
    bottom: -1,
    right: -1,
    width: 17,
    height: 17,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  body: { flex: 1, minWidth: 0, gap: 2 },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  title: {
    flexShrink: 1,
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  countBadge: {
    paddingHorizontal: 6,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  countBadgeText: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  nowLabel: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  text: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 17.5 },
  rightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  replyChip: {
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  replyChipText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  close: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  replyBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
  },
  replyInput: {
    flex: 1,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 13,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
  },
  sendBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  swipePill: {
    width: 32,
    height: 3,
    borderRadius: 2,
    alignSelf: "center",
    opacity: 0.7,
  },
});
