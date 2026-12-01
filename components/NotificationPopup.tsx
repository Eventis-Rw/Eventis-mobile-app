import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef } from "react";
import {
  Animated,
  Image,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { notificationPalette } from "@/constants/colors";
import { useTheme } from "@/context/ThemeContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { useNotificationsOptional } from "@/context/NotificationsContext";
import { useChatOptional } from "@/context/ChatContext";

export function NotificationPopupHost() {
  const ctx = useNotificationsOptional();
  const chat = useChatOptional();
  const popup = ctx?.popup;
  const message = chat?.notification;
  const joined = !message ? chat?.contactJoined : null;
  const visible = Boolean(message || joined || popup);
  const colors = useColors();
  const { scheme } = useTheme();
  const palette = notificationPalette[scheme];
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const translate = useRef(new Animated.Value(-120)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const swipeX = useRef(new Animated.Value(0)).current;
  const swipeY = useRef(new Animated.Value(0)).current;

  const conversation = message
    ? chat?.getConversation(message.conversationId)
    : undefined;
  const senderPhoto = chat?.contacts.find(
    (c) => c.id === (message?.senderId ?? conversation?.contactId),
  )?.avatarUrl;
  const senderName =
    (message?.senderId
      ? chat?.contacts.find((contact) => contact.id === message.senderId)?.name
      : undefined) ??
    (conversation ? chat?.getContact(conversation.contactId)?.name : undefined);

  const dismiss = message
    ? chat?.dismissNotification
    : joined
      ? chat?.dismissContactJoined
      : ctx?.dismissPopup;
  const swipeResponder = useMemo(() => {
    const reset = () =>
      Animated.parallel(
        [swipeX, swipeY].map((value) =>
          Animated.spring(value, { toValue: 0, useNativeDriver: true }),
        ),
      ).start();
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) =>
        g.dy < -8 || Math.abs(g.dx) > 12,
      onPanResponderMove: (_, g) => {
        swipeX.setValue(g.dx);
        swipeY.setValue(Math.min(0, g.dy));
      },
      onPanResponderRelease: (_, g) => {
        if (
          g.dy < -32 ||
          g.vy < -0.6 ||
          Math.abs(g.dx) > 65 ||
          Math.abs(g.vx) > 0.6
        ) {
          dismiss?.();
        } else reset();
      },
      onPanResponderTerminate: reset,
    });
  }, [dismiss, swipeX, swipeY]);

  useEffect(() => {
    swipeX.setValue(0);
    swipeY.setValue(0);
  }, [message, joined, popup, swipeX, swipeY]);

  // Ambient, non-actionable banner — auto-dismiss like the generic popup does.
  useEffect(() => {
    if (!joined) return;
    const timer = setTimeout(() => {
      chat?.dismissContactJoined();
    }, 4500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined?.contactId]);

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.spring(translate, {
          toValue: 0,
          useNativeDriver: true,
          tension: 80,
          friction: 10,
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
          toValue: -120,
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

  return (
    <View
      pointerEvents="box-none"
      style={[StyleSheet.absoluteFill, { zIndex: 100 }]}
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
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              message
                ? `Open chat with ${senderName || "user"}`
                : joined
                  ? `Start chat with ${joined.name}`
                  : "Open notification"
            }
            onPress={() => {
              dismiss?.();
              if (message) {
                router.navigate({
                  pathname: "/chat/[id]",
                  params: { id: message.conversationId },
                });
              } else if (joined) {
                void chat
                  ?.startConversation(joined.contactId)
                  .then((convo) =>
                    router.navigate({
                      pathname: "/chat/[id]",
                      params: { id: convo.id },
                    }),
                  )
                  .catch(() => undefined);
              } else {
                router.push("/notifications");
              }
            }}
            style={[
              styles.card,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <View style={styles.row}>
              <View style={[styles.icon, { backgroundColor: palette.input }]}>
                {(message && senderPhoto) || (joined && joined.avatarUrl) ? (
                  <Image
                    source={{ uri: (message ? senderPhoto : joined?.avatarUrl)! }}
                    style={styles.avatarImg}
                  />
                ) : (
                  <Ionicons
                    name={
                      message
                        ? "chatbubble-ellipses"
                        : joined
                          ? "person-add"
                          : "notifications-outline"
                    }
                    size={20}
                    color={colors.primary}
                  />
                )}
              </View>
              <View style={styles.body}>
                <Text
                  style={[styles.title, { color: colors.foreground }]}
                  numberOfLines={1}
                >
                  {message
                    ? senderName || "New message"
                    : joined
                      ? "New on Eventis"
                      : popup?.title}
                </Text>
                <Text
                  style={[styles.text, { color: colors.mutedForeground }]}
                  numberOfLines={2}
                >
                  {message
                    ? (message.previews?.join("\n") ?? message.text)
                    : joined
                      ? `${joined.name} has joined Eventis!`
                      : popup?.body}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Dismiss notification"
                onPress={(e) => {
                  e.stopPropagation?.();
                  dismiss?.();
                }}
                hitSlop={8}
                style={styles.close}
              >
                <Ionicons
                  name="close"
                  size={18}
                  color={colors.mutedForeground}
                />
              </Pressable>
            </View>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 16, right: 16 },
  card: {
    borderWidth: 1,
    borderRadius: 26,
    paddingHorizontal: 16,
    paddingVertical: 12,
    ...(Platform.OS === "web"
      ? { boxShadow: "0 6px 20px rgba(0,0,0,0.12)" }
      : {
          elevation: 6,
          shadowColor: "#000",
          shadowOpacity: 0.15,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
        }),
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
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
  body: { flex: 1, gap: 2 },
  title: { fontSize: 14, fontFamily: "Inter_700Bold" },
  text: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18 },
  close: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
});
