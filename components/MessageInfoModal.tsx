import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import React from "react";
import {
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";

export type MessageInfoRecipientItem = {
  id: string;
  name: string;
  avatarUrl?: string | null;
  timestamp?: string | null;
};

export type MessageInfoReceiptSummary = {
  readCount: number;
  deliveredCount: number;
  totalRecipients: number;
  latestReadAt?: string | null;
  latestDeliveredAt?: string | null;
  readBy?: MessageInfoRecipientItem[];
  deliveredTo?: MessageInfoRecipientItem[];
};

export type MessageInfoPayload = {
  text: string;
  sentAt: string;
  deliveredAt?: string | null;
  readAt?: string | null;
  editedAt?: string | null;
  status: "pending" | "sent" | "delivered" | "read";
  recipientLabel?: string;
  recipientAvatarUrl?: string | null;
  isGroup?: boolean;
  groupReceipts?: MessageInfoReceiptSummary;
};

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** Formats an ISO timestamp as a crisp WhatsApp-style date + time (e.g. "Today, 21:48", "Yesterday, 18:10", "23 Dec 2026, 14:05"). */
export function formatInfoDateTime(iso?: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;

  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const timeStr = `${hh}:${mm}`;

  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const startOfTarget = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
  const dayDiff = Math.round((startOfToday - startOfTarget) / 86_400_000);

  if (dayDiff === 0) return `Today, ${timeStr}`;
  if (dayDiff === 1) return `Yesterday, ${timeStr}`;
  const sameYear = date.getFullYear() === now.getFullYear();
  const dayLabel = sameYear
    ? `${date.getDate()} ${MONTHS[date.getMonth()]}`
    : `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
  return `${dayLabel}, ${timeStr}`;
}

function formatShortTime(iso?: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getHours()).padStart(2, "0")}:${String(
    date.getMinutes(),
  ).padStart(2, "0")}`;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
  }
  return (parts[0]?.slice(0, 2) || "?").toUpperCase();
}

function RecipientReceiptRow({
  person,
  accentColor,
  fallbackStatus,
  showDivider,
}: {
  person: MessageInfoRecipientItem;
  accentColor: string;
  fallbackStatus: string;
  showDivider: boolean;
}) {
  const formatted = formatInfoDateTime(person.timestamp) ?? fallbackStatus;
  return (
    <>
      {showDivider ? <View style={styles.rowDivider} /> : null}
      <View style={styles.recipientRow}>
        {person.avatarUrl ? (
          <Image
            source={{ uri: person.avatarUrl }}
            style={styles.recipientAvatar}
            resizeMode="cover"
          />
        ) : (
          <View
            style={[
              styles.recipientAvatar,
              styles.recipientAvatarFallback,
              { backgroundColor: `${accentColor}22` },
            ]}
          >
            <Text style={[styles.recipientInitials, { color: accentColor }]}>
              {initialsOf(person.name)}
            </Text>
          </View>
        )}
        <View style={styles.infoCopy}>
          <Text style={styles.recipientName} numberOfLines={1}>
            {person.name}
          </Text>
          <Text style={styles.recipientTime} numberOfLines={1}>
            {formatted}
          </Text>
        </View>
      </View>
    </>
  );
}

/**
 * WhatsApp-style Message Info modal showing the sent message bubble alongside
 * exact Read, Delivered, Sent, and Edited dates & times — including individual
 * member names, avatars, and timestamps in group chats.
 */
export function MessageInfoModal({
  visible,
  info,
  accentColor,
  readTickColor = "#38BDF8",
  outgoingBubbleColor,
  outgoingTextColor = "#FFFFFF",
  onClose,
}: {
  visible: boolean;
  info: MessageInfoPayload | null;
  accentColor: string;
  readTickColor?: string;
  outgoingBubbleColor: string;
  outgoingTextColor?: string;
  onClose: () => void;
}) {
  const insets = useAppSafeAreaInsets();
  if (!info) return null;

  const isRead = info.status === "read" || Boolean(info.readAt);
  const isDelivered =
    isRead || info.status === "delivered" || Boolean(info.deliveredAt);

  const sentLabel = formatInfoDateTime(info.sentAt) ?? "Just now";
  const deliveredLabel =
    formatInfoDateTime(info.deliveredAt) ??
    (isDelivered ? formatInfoDateTime(info.readAt ?? info.sentAt) : null);
  const readLabel = formatInfoDateTime(info.readAt);
  const editedLabel = formatInfoDateTime(info.editedAt);

  const groupSummary = info.isGroup ? info.groupReceipts : undefined;
  const readByList = groupSummary?.readBy ?? [];
  const deliveredToList = groupSummary?.deliveredTo ?? [];
  const remainingRead = groupSummary
    ? Math.max(0, groupSummary.totalRecipients - groupSummary.readCount)
    : 0;
  const remainingDelivered = groupSummary
    ? Math.max(0, groupSummary.totalRecipients - groupSummary.deliveredCount)
    : 0;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        {Platform.OS === "ios" ? (
          <BlurView
            tint="systemChromeMaterialDark"
            intensity={64}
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
                  ? "rgba(5, 6, 10, 0.52)"
                  : "rgba(5, 6, 10, 0.78)",
            },
          ]}
          onPress={onClose}
          accessibilityLabel="Close message info"
        />

        <View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, 18) + 8 },
          ]}
        >
          <View style={styles.handle} />

          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleWrap}>
              <Text style={styles.headerTitle}>Message info</Text>
              {info.recipientLabel ? (
                <Text style={styles.headerSub} numberOfLines={1}>
                  {info.isGroup ? info.recipientLabel : `To ${info.recipientLabel}`}
                </Text>
              ) : null}
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close message info"
              style={({ pressed }) => [
                styles.closeBtn,
                pressed && { opacity: 0.74 },
              ]}
            >
              <Ionicons name="close" size={18} color="#FFFFFF" />
            </Pressable>
          </View>

          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.body}
          >
            {/* Message Preview Stage */}
            <View style={styles.previewStage}>
              <View
                style={[
                  styles.bubble,
                  { backgroundColor: outgoingBubbleColor },
                ]}
              >
                <Text
                  style={[styles.bubbleText, { color: outgoingTextColor }]}
                  numberOfLines={6}
                >
                  {info.text || "Message"}
                </Text>
                <View style={styles.bubbleMeta}>
                  {info.editedAt ? (
                    <Text style={styles.bubbleMetaText}>edited</Text>
                  ) : null}
                  <Text style={styles.bubbleMetaText}>
                    {formatShortTime(info.sentAt)}
                  </Text>
                  <MaterialCommunityIcons
                    name={
                      info.status === "pending"
                        ? "clock-outline"
                        : info.status === "sent"
                          ? "check"
                          : "check-all"
                    }
                    size={14}
                    color={
                      info.status === "read"
                        ? readTickColor
                        : "rgba(255, 255, 255, 0.65)"
                    }
                  />
                </View>
              </View>
            </View>

            {info.isGroup && groupSummary ? (
              <>
                {/* Group "Read by" card with individual names & timestamps */}
                <View style={styles.infoCard}>
                  <View style={styles.sectionHeader}>
                    <View style={styles.sectionTitleRow}>
                      <MaterialCommunityIcons
                        name="check-all"
                        size={17}
                        color={readTickColor}
                      />
                      <Text style={styles.sectionTitle}>Read by</Text>
                    </View>
                    <Text style={styles.sectionCount}>
                      {groupSummary.readCount} of {groupSummary.totalRecipients}
                    </Text>
                  </View>

                  {readByList.length > 0 ? (
                    readByList.map((person, index) => (
                      <RecipientReceiptRow
                        key={person.id}
                        person={person}
                        accentColor={accentColor}
                        fallbackStatus="Read"
                        showDivider={index > 0}
                      />
                    ))
                  ) : (
                    <View style={styles.emptySectionRow}>
                      <Text style={styles.infoValueMuted}>
                        {groupSummary.readCount > 0
                          ? `Read by ${groupSummary.readCount} ${
                              groupSummary.readCount === 1 ? "member" : "members"
                            }${
                              formatInfoDateTime(groupSummary.latestReadAt)
                                ? ` · ${formatInfoDateTime(groupSummary.latestReadAt)}`
                                : ""
                            }`
                          : "Not read yet"}
                      </Text>
                    </View>
                  )}

                  {remainingRead > 0 && readByList.length > 0 ? (
                    <>
                      <View style={styles.rowDivider} />
                      <View style={styles.remainingRow}>
                        <Text style={styles.remainingText}>
                          {remainingRead} remaining
                        </Text>
                      </View>
                    </>
                  ) : null}
                </View>

                {/* Group "Delivered to" card with individual names & timestamps */}
                <View style={styles.infoCard}>
                  <View style={styles.sectionHeader}>
                    <View style={styles.sectionTitleRow}>
                      <MaterialCommunityIcons
                        name="check-all"
                        size={17}
                        color="rgba(255, 255, 255, 0.78)"
                      />
                      <Text style={styles.sectionTitle}>Delivered to</Text>
                    </View>
                    <Text style={styles.sectionCount}>
                      {groupSummary.deliveredCount} of {groupSummary.totalRecipients}
                    </Text>
                  </View>

                  {deliveredToList.length > 0 ? (
                    deliveredToList.map((person, index) => (
                      <RecipientReceiptRow
                        key={person.id}
                        person={person}
                        accentColor={accentColor}
                        fallbackStatus="Delivered"
                        showDivider={index > 0}
                      />
                    ))
                  ) : (
                    <View style={styles.emptySectionRow}>
                      <Text style={styles.infoValueMuted}>
                        {groupSummary.deliveredCount > 0
                          ? `Delivered to ${groupSummary.deliveredCount} ${
                              groupSummary.deliveredCount === 1 ? "member" : "members"
                            }${
                              formatInfoDateTime(groupSummary.latestDeliveredAt)
                                ? ` · ${formatInfoDateTime(groupSummary.latestDeliveredAt)}`
                                : ""
                            }`
                          : "Waiting for delivery"}
                      </Text>
                    </View>
                  )}

                  {remainingDelivered > 0 && deliveredToList.length > 0 ? (
                    <>
                      <View style={styles.rowDivider} />
                      <View style={styles.remainingRow}>
                        <Text style={styles.remainingText}>
                          {remainingDelivered} remaining
                        </Text>
                      </View>
                    </>
                  ) : null}
                </View>

                {/* Sent & Edited metadata */}
                <View style={styles.infoCard}>
                  <View style={styles.infoRow}>
                    <View style={styles.infoIconBox}>
                      <MaterialCommunityIcons
                        name="check"
                        size={18}
                        color={accentColor}
                      />
                    </View>
                    <View style={styles.infoCopy}>
                      <Text style={styles.infoLabel}>Sent</Text>
                      <Text style={styles.infoValue}>{sentLabel}</Text>
                    </View>
                  </View>

                  {editedLabel ? (
                    <>
                      <View style={styles.rowDivider} />
                      <View style={styles.infoRow}>
                        <View style={styles.infoIconBox}>
                          <Ionicons
                            name="pencil-outline"
                            size={16}
                            color="rgba(255, 255, 255, 0.72)"
                          />
                        </View>
                        <View style={styles.infoCopy}>
                          <Text style={styles.infoLabel}>Edited</Text>
                          <Text style={styles.infoValue}>{editedLabel}</Text>
                        </View>
                      </View>
                    </>
                  ) : null}
                </View>
              </>
            ) : (
              /* 1:1 Direct Chat Receipt Timeline */
              <View style={styles.infoCard}>
                {/* Read Row */}
                <View style={styles.infoRow}>
                  <View
                    style={[
                      styles.infoIconBox,
                      {
                        backgroundColor: isRead
                          ? `${readTickColor}22`
                          : "rgba(255, 255, 255, 0.06)",
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name="check-all"
                      size={18}
                      color={
                        isRead ? readTickColor : "rgba(255, 255, 255, 0.42)"
                      }
                    />
                  </View>
                  <View style={styles.infoCopy}>
                    <Text style={styles.infoLabel}>
                      {isRead && info.recipientLabel
                        ? `Read by ${info.recipientLabel}`
                        : "Read"}
                    </Text>
                    <Text
                      style={[
                        styles.infoValue,
                        !isRead && styles.infoValueMuted,
                      ]}
                    >
                      {readLabel ?? (isRead ? "Read" : "Not read yet")}
                    </Text>
                  </View>
                </View>

                <View style={styles.rowDivider} />

                {/* Delivered Row */}
                <View style={styles.infoRow}>
                  <View style={styles.infoIconBox}>
                    <MaterialCommunityIcons
                      name="check-all"
                      size={18}
                      color={
                        isDelivered
                          ? "rgba(255, 255, 255, 0.82)"
                          : "rgba(255, 255, 255, 0.36)"
                      }
                    />
                  </View>
                  <View style={styles.infoCopy}>
                    <Text style={styles.infoLabel}>
                      {isDelivered && info.recipientLabel
                        ? `Delivered to ${info.recipientLabel}`
                        : "Delivered"}
                    </Text>
                    <Text
                      style={[
                        styles.infoValue,
                        !isDelivered && styles.infoValueMuted,
                      ]}
                    >
                      {deliveredLabel ??
                        (info.status === "pending"
                          ? "Sending…"
                          : "Waiting for delivery")}
                    </Text>
                  </View>
                </View>

                <View style={styles.rowDivider} />

                {/* Sent Row */}
                <View style={styles.infoRow}>
                  <View style={styles.infoIconBox}>
                    <MaterialCommunityIcons
                      name="check"
                      size={18}
                      color={accentColor}
                    />
                  </View>
                  <View style={styles.infoCopy}>
                    <Text style={styles.infoLabel}>Sent</Text>
                    <Text style={styles.infoValue}>{sentLabel}</Text>
                  </View>
                </View>

                {editedLabel ? (
                  <>
                    <View style={styles.rowDivider} />
                    <View style={styles.infoRow}>
                      <View style={styles.infoIconBox}>
                        <Ionicons
                          name="pencil-outline"
                          size={16}
                          color="rgba(255, 255, 255, 0.72)"
                        />
                      </View>
                      <View style={styles.infoCopy}>
                        <Text style={styles.infoLabel}>Edited</Text>
                        <Text style={styles.infoValue}>{editedLabel}</Text>
                      </View>
                    </View>
                  </>
                ) : null}
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#11131B",
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    maxHeight: "84%",
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255, 255, 255, 0.22)",
    alignSelf: "center",
    marginTop: 10,
    marginBottom: 4,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.08)",
  },
  headerTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  headerSub: {
    color: "rgba(255, 255, 255, 0.52)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    marginTop: 1,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  body: {
    padding: 16,
    gap: 12,
  },
  previewStage: {
    backgroundColor: "#0A0C12",
    borderRadius: 18,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
    alignItems: "flex-end",
  },
  bubble: {
    maxWidth: "88%",
    borderRadius: 16,
    borderBottomRightRadius: 5,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  bubbleText: {
    fontSize: 14,
    lineHeight: 19.5,
    fontFamily: "Inter_400Regular",
  },
  bubbleMeta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 5,
    marginTop: 4,
  },
  bubbleMetaText: {
    color: "rgba(255, 255, 255, 0.65)",
    fontSize: 10.5,
    fontFamily: "Inter_500Medium",
    fontVariant: ["tabular-nums"],
  },
  infoCard: {
    backgroundColor: "#171A24",
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.10)",
    overflow: "hidden",
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 15,
    paddingVertical: 11,
    backgroundColor: "rgba(255, 255, 255, 0.03)",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.07)",
  },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sectionTitle: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  sectionCount: {
    color: "rgba(255, 255, 255, 0.52)",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    fontVariant: ["tabular-nums"],
  },
  recipientRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 15,
    paddingVertical: 11,
  },
  recipientAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  recipientAvatarFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  recipientInitials: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  recipientName: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  recipientTime: {
    color: "rgba(255, 255, 255, 0.58)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    marginTop: 1.5,
    fontVariant: ["tabular-nums"],
  },
  emptySectionRow: {
    paddingHorizontal: 15,
    paddingVertical: 13,
  },
  remainingRow: {
    paddingHorizontal: 15,
    paddingVertical: 10,
  },
  remainingText: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 15,
    paddingVertical: 13,
  },
  infoIconBox: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    alignItems: "center",
    justifyContent: "center",
  },
  infoCopy: {
    flex: 1,
    minWidth: 0,
  },
  infoLabel: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  infoValue: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
    marginTop: 2,
    fontVariant: ["tabular-nums"],
  },
  infoValueMuted: {
    color: "rgba(255, 255, 255, 0.42)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    marginLeft: 61,
  },
});
