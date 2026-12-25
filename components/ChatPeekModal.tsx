import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import React from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";

export type PeekMessageItem = {
  id: string;
  text: string;
  own: boolean;
  timeLabel: string;
  senderName?: string;
};

export type ChatPeekAction = {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  destructive?: boolean;
  onPress: () => void;
};

/**
 * WhatsApp-style long-press Chat Peek Modal:
 * - Lets the user read the latest messages right over the inbox WITHOUT opening the chat
 *   and WITHOUT marking the conversation as read.
 * - Intentionally non-scrollable: users must tap the preview (or "Open chat") to read older history.
 * - Shows a crisp iOS/WhatsApp context menu card directly below the preview.
 */
export function ChatPeekModal({
  visible,
  title,
  subtitle,
  avatarUrl,
  isGroup = false,
  isOnline = false,
  showPresenceDot = true,
  accentColor,
  outgoingBubbleColor,
  outgoingTextColor = "#FFFFFF",
  messages,
  loading = false,
  actions,
  onOpenChat,
  onClose,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  avatarUrl?: string | null;
  isGroup?: boolean;
  isOnline?: boolean;
  showPresenceDot?: boolean;
  accentColor: string;
  outgoingBubbleColor: string;
  outgoingTextColor?: string;
  messages: PeekMessageItem[];
  loading?: boolean;
  actions: ChatPeekAction[];
  onOpenChat: () => void;
  onClose: () => void;
}) {
  const insets = useAppSafeAreaInsets();
  const visibleMessages = messages.slice(-7);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        {Platform.OS === "ios" ? (
          <BlurView
            tint="systemChromeMaterialDark"
            intensity={75}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
        ) : null}
        <Pressable
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor:
                Platform.OS === "ios"
                  ? "rgba(5, 6, 10, 0.56)"
                  : "rgba(5, 6, 10, 0.84)",
            },
          ]}
          onPress={onClose}
          accessibilityLabel="Dismiss chat preview"
        />

        <View
          pointerEvents="box-none"
          style={[
            styles.sheetContainer,
            {
              paddingTop: insets.top + 18,
              paddingBottom: Math.max(insets.bottom, 16) + 12,
            },
          ]}
        >
          {/* Non-scrollable WhatsApp-style Peek Preview Card */}
          <Pressable
            onPress={() => {
              onClose();
              onOpenChat();
            }}
            accessibilityRole="button"
            accessibilityLabel={`Open chat with ${title}`}
            style={({ pressed }) => [
              styles.previewCard,
              pressed && { transform: [{ scale: 0.992 }] },
            ]}
          >
            {/* Mini Chat Header */}
            <View style={styles.previewHeader}>
              <View style={styles.avatarWrap}>
                {avatarUrl ? (
                  <Image
                    source={{ uri: avatarUrl }}
                    style={styles.avatar}
                    resizeMode="cover"
                  />
                ) : (
                  <View
                    style={[
                      styles.avatar,
                      styles.avatarFallback,
                      { backgroundColor: "rgba(255, 255, 255, 0.08)" },
                    ]}
                  >
                    <Ionicons
                      name={isGroup ? "people" : "person"}
                      size={18}
                      color={isGroup ? accentColor : "rgba(255, 255, 255, 0.65)"}
                    />
                  </View>
                )}
                {showPresenceDot && !isGroup ? (
                  <View
                    style={[
                      styles.presenceDot,
                      { backgroundColor: isOnline ? "#22C55E" : "#EF4444" },
                    ]}
                  />
                ) : null}
              </View>

              <View style={styles.headerCopy}>
                <Text style={styles.headerTitle} numberOfLines={1}>
                  {title}
                </Text>
                {subtitle ? (
                  <Text
                    style={[
                      styles.headerSubtitle,
                      isOnline && { color: "#22C55E" },
                    ]}
                    numberOfLines={1}
                  >
                    {subtitle}
                  </Text>
                ) : null}
              </View>

              <View style={styles.peekPill}>
                <Ionicons
                  name="eye-off-outline"
                  size={12}
                  color="rgba(255, 255, 255, 0.68)"
                />
                <Text style={styles.peekPillText}>Peek</Text>
              </View>
            </View>

            {/* Static (non-scrollable) Latest Messages Canvas */}
            <View style={styles.messagesCanvas} pointerEvents="none">
              {loading && visibleMessages.length === 0 ? (
                <View style={styles.emptyPreview}>
                  <ActivityIndicator size="small" color={accentColor} />
                  <Text style={styles.emptyPreviewText}>Loading preview…</Text>
                </View>
              ) : visibleMessages.length === 0 ? (
                <View style={styles.emptyPreview}>
                  <Ionicons
                    name="chatbubble-ellipses-outline"
                    size={26}
                    color="rgba(255, 255, 255, 0.34)"
                  />
                  <Text style={styles.emptyPreviewText}>No messages yet</Text>
                </View>
              ) : (
                <View style={styles.bubbleList}>
                  {visibleMessages.map((msg) => (
                    <View
                      key={msg.id}
                      style={[
                        styles.bubbleRow,
                        msg.own ? styles.bubbleRowOwn : styles.bubbleRowIncoming,
                      ]}
                    >
                      <View
                        style={[
                          styles.bubble,
                          msg.own
                            ? {
                                backgroundColor: outgoingBubbleColor,
                                borderBottomRightRadius: 5,
                              }
                            : {
                                backgroundColor: "rgba(32, 35, 48, 0.96)",
                                borderBottomLeftRadius: 5,
                              },
                        ]}
                      >
                        {!msg.own && msg.senderName ? (
                          <Text
                            style={[styles.senderName, { color: accentColor }]}
                            numberOfLines={1}
                          >
                            {msg.senderName}
                          </Text>
                        ) : null}
                        <Text
                          style={[
                            styles.bubbleText,
                            { color: msg.own ? outgoingTextColor : "#F3F4F6" },
                          ]}
                          numberOfLines={3}
                        >
                          {msg.text}
                        </Text>
                        {msg.timeLabel ? (
                          <Text
                            style={[
                              styles.bubbleTime,
                              {
                                color: msg.own
                                  ? "rgba(255, 255, 255, 0.68)"
                                  : "rgba(255, 255, 255, 0.48)",
                              },
                            ]}
                          >
                            {msg.timeLabel}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* Footer hint */}
            <View style={styles.previewFooter}>
              <Text style={styles.previewFooterText}>
                Tap preview to open chat
              </Text>
            </View>
          </Pressable>

          {/* Compact WhatsApp/iOS Action Menu */}
          {actions.length > 0 ? (
            <View style={styles.actionCard}>
              {actions.map((action, index) => (
                <Pressable
                  key={action.label}
                  onPress={() => {
                    onClose();
                    action.onPress();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={action.label}
                  style={({ pressed }) => [
                    styles.actionRow,
                    index > 0 && styles.actionDivider,
                    pressed && { backgroundColor: "rgba(255, 255, 255, 0.06)" },
                  ]}
                >
                  <Text
                    style={[
                      styles.actionLabel,
                      action.destructive && { color: "#EF4444" },
                    ]}
                    numberOfLines={1}
                  >
                    {action.label}
                  </Text>
                  <Ionicons
                    name={action.icon}
                    size={19}
                    color={action.destructive ? "#EF4444" : "rgba(255, 255, 255, 0.84)"}
                  />
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  sheetContainer: {
    width: "100%",
    maxWidth: 420,
    paddingHorizontal: 18,
    gap: 12,
  },
  previewCard: {
    borderRadius: 24,
    backgroundColor: "#11131B",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOpacity: 0.48,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 16,
  },
  previewHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: "rgba(255, 255, 255, 0.04)",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.08)",
  },
  avatarWrap: {
    position: "relative",
    width: 38,
    height: 38,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
  },
  avatarFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  presenceDot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 11,
    height: 11,
    borderRadius: 5.5,
    borderWidth: 2,
    borderColor: "#11131B",
  },
  headerCopy: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  headerSubtitle: {
    color: "rgba(255, 255, 255, 0.54)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
    marginTop: 1,
  },
  peekPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  peekPillText: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  messagesCanvas: {
    height: 310,
    paddingHorizontal: 14,
    paddingVertical: 12,
    justifyContent: "flex-end",
    overflow: "hidden",
    backgroundColor: "#0B0D14",
  },
  emptyPreview: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  emptyPreviewText: {
    color: "rgba(255, 255, 255, 0.45)",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  bubbleList: {
    gap: 7,
  },
  bubbleRow: {
    flexDirection: "row",
    width: "100%",
  },
  bubbleRowOwn: {
    justifyContent: "flex-end",
  },
  bubbleRowIncoming: {
    justifyContent: "flex-start",
  },
  bubble: {
    maxWidth: "82%",
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  senderName: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    marginBottom: 2,
  },
  bubbleText: {
    fontSize: 13.5,
    lineHeight: 18.5,
    fontFamily: "Inter_400Regular",
  },
  bubbleTime: {
    fontSize: 10,
    fontFamily: "Inter_500Medium",
    alignSelf: "flex-end",
    marginTop: 3,
    fontVariant: ["tabular-nums"],
  },
  previewFooter: {
    paddingVertical: 9,
    alignItems: "center",
    backgroundColor: "rgba(255, 255, 255, 0.03)",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.07)",
  },
  previewFooterText: {
    color: "rgba(255, 255, 255, 0.46)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  actionCard: {
    width: "76%",
    minWidth: 230,
    alignSelf: "flex-start",
    borderRadius: 18,
    backgroundColor: "#161822",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOpacity: 0.42,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    minHeight: 46,
    gap: 12,
  },
  actionDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.08)",
  },
  actionLabel: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_500Medium",
    flex: 1,
  },
});
