import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { useChatColors } from "@/hooks/useChatColors";
import {
  createListEntryId,
  formatListAmount,
  nextToggleStatus,
  statusLabelForMode,
  type ChatListEntry,
  type ChatListEntryStatus,
  type ResolvedChatList,
} from "@/utils/chatLists";

const MAX_INLINE_ROWS = 6;
const QUICK_RWF = [5000, 10000, 20000];
const QUICK_SMALL = [10, 25, 50];

function initialsOf(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p.charAt(0).toUpperCase())
      .join("") || "?"
  );
}

export interface ChatListCardProps {
  list: ResolvedChatList;
  currentUserId?: string;
  currentUserName?: string;
  currentUserAvatarUrl?: string;
  resolveAvatar?: (userId?: string) => string | undefined;
  onPrimary?: boolean;
  busy?: boolean;
  onQuickToggleStatus: (entry: ChatListEntry) => void;
  onInlineSave: (payload: {
    entryId: string;
    name: string;
    avatarUrl?: string;
    amount?: number;
    status: ChatListEntryStatus;
  }) => Promise<void>;
  onOpenSheet: (initialAction?: {
    mode: "view" | "add" | "edit";
    entry?: ChatListEntry;
  }) => void;
}

export function ChatListCard({
  list,
  currentUserId,
  currentUserName,
  currentUserAvatarUrl,
  resolveAvatar,
  onPrimary = false,
  busy = false,
  onQuickToggleStatus,
  onInlineSave,
  onOpenSheet,
}: ChatListCardProps) {
  const colors = useChatColors();

  const myEntry = list.entries.find(
    (entry) =>
      (currentUserId && entry.userId === currentUserId) ||
      (currentUserName &&
        entry.name.trim().toLowerCase() === currentUserName.trim().toLowerCase()),
  );

  const [inlineEditing, setInlineEditing] = useState(false);
  const [amountDraft, setAmountDraft] = useState("");
  const [statusDraft, setStatusDraft] = useState<ChatListEntryStatus>("pending");
  const [savingInline, setSavingInline] = useState(false);

  const fg = onPrimary ? "#FFFFFF" : colors.foreground;
  const muted = onPrimary ? "rgba(255,255,255,0.78)" : colors.mutedForeground;
  const surfaceBg = onPrimary ? "rgba(0,0,0,0.16)" : colors.secondary;
  const rowBorder = onPrimary ? "rgba(255,255,255,0.14)" : colors.border;
  const accent = onPrimary ? "#FFFFFF" : colors.primary;
  const trackBg = onPrimary ? "rgba(255,255,255,0.2)" : colors.border;
  const fillColor = onPrimary ? "#FFFFFF" : colors.primary;

  const isContribution = list.mode === "contribution";
  const previewEntries = list.entries.slice(0, MAX_INLINE_ROWS);
  const hiddenCount = Math.max(0, list.entries.length - MAX_INLINE_ROWS);

  const paidLabel = statusLabelForMode(list.mode, "paid");
  const pendingLabel = statusLabelForMode(list.mode, "pending");

  const collectedText =
    formatListAmount(list.totalCollected, list.currency) || `0 ${list.currency}`;
  const remainingText =
    formatListAmount(list.remainingBalance, list.currency) || `0 ${list.currency}`;

  const presets =
    list.currency === "USD" || list.currency === "EUR"
      ? QUICK_SMALL
      : QUICK_RWF;

  const openInlineEditor = () => {
    setAmountDraft(
      myEntry?.amount && myEntry.amount > 0
        ? String(myEntry.amount)
        : list.suggestedAmount
          ? String(list.suggestedAmount)
          : "",
    );
    setStatusDraft(myEntry?.status === "paid" ? "paid" : "pending");
    setInlineEditing(true);
  };

  const handleSaveInline = async () => {
    const displayName = (myEntry?.name || currentUserName || "Member").trim();
    if (!displayName || savingInline) return;
    const digits = amountDraft.replace(/[^\d]/g, "");
    const parsed = digits ? Math.round(Number(digits)) : undefined;
    setSavingInline(true);
    try {
      await onInlineSave({
        entryId: myEntry?.id ?? createListEntryId(),
        name: displayName,
        avatarUrl: currentUserAvatarUrl || myEntry?.avatarUrl,
        amount:
          isContribution && parsed && Number.isFinite(parsed) && parsed > 0
            ? parsed
            : undefined,
        status: statusDraft,
      });
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      setInlineEditing(false);
    } finally {
      setSavingInline(false);
    }
  };

  const showProgressBar =
    (isContribution &&
      Boolean(
        (list.targetAmount && list.targetAmount > 0) || list.totalPledged > 0,
      )) ||
    list.entries.length > 0;

  return (
    <View style={styles.container}>
      {/* Compact Header */}
      <View style={styles.header}>
        <View
          style={[
            styles.iconWrap,
            {
              backgroundColor: onPrimary
                ? "rgba(255,255,255,0.18)"
                : `${colors.primary}18`,
            },
          ]}
        >
          <Ionicons
            name={isContribution ? "wallet-outline" : "checkbox-outline"}
            size={16}
            color={accent}
          />
        </View>
        <View style={styles.headerCopy}>
          <Text style={[styles.title, { color: fg }]} numberOfLines={2}>
            {list.title}
          </Text>
          <Text style={[styles.countLine, { color: muted }]} numberOfLines={1}>
            {list.paidCount} {paidLabel.toLowerCase()} · {list.pendingCount}{" "}
            {pendingLabel.toLowerCase()}
            {list.targetAmount
              ? ` · Goal ${formatListAmount(list.targetAmount, list.currency)}`
              : ""}
          </Text>
        </View>
      </View>

      {/* Live Totals: Collected & Remaining Balance */}
      {isContribution ? (
        <View style={[styles.summaryBox, { backgroundColor: surfaceBg }]}>
          <View style={styles.totalsRow}>
            <View style={styles.totalCol}>
              <Text style={[styles.totalLabel, { color: muted }]}>Collected</Text>
              <Text style={[styles.totalValue, { color: fg }]} numberOfLines={1}>
                {collectedText}
              </Text>
            </View>
            <View style={[styles.totalDivider, { backgroundColor: rowBorder }]} />
            <View style={styles.totalCol}>
              <Text style={[styles.totalLabel, { color: muted }]}>Remaining</Text>
              <Text
                style={[
                  styles.totalValue,
                  {
                    color:
                      list.remainingBalance === 0 && list.totalCollected > 0
                        ? onPrimary
                          ? "#BBF7D0"
                          : "#15803D"
                        : fg,
                  },
                ]}
                numberOfLines={1}
              >
                {list.remainingBalance === 0 && list.totalCollected > 0
                  ? "Settled ✓"
                  : remainingText}
              </Text>
            </View>
          </View>
          {showProgressBar ? (
            <View style={[styles.progressTrack, { backgroundColor: trackBg }]}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.max(list.totalCollected > 0 ? 5 : 0, list.progressPercent)}%`,
                    backgroundColor:
                      list.progressPercent >= 100
                        ? onPrimary
                          ? "#86EFAC"
                          : "#16A34A"
                        : fillColor,
                  },
                ]}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Paid Members First, Followed by Pending Members */}
      {previewEntries.length > 0 ? (
        <View style={[styles.rowsWrap, { borderColor: rowBorder }]}>
          {previewEntries.map((entry, idx) => {
            const isPaid = entry.status === "paid";
            const isMe = Boolean(
              (currentUserId && entry.userId === currentUserId) ||
                (myEntry && entry.id === myEntry.id),
            );
            const avatarUri =
              (isMe ? currentUserAvatarUrl : undefined) ||
              resolveAvatar?.(entry.userId) ||
              entry.avatarUrl;
            const statusLabel = statusLabelForMode(list.mode, entry.status);
            const pillBg = isPaid
              ? onPrimary
                ? "rgba(134, 239, 172, 0.24)"
                : "rgba(22, 163, 74, 0.14)"
              : onPrimary
                ? "rgba(253, 224, 71, 0.22)"
                : "rgba(245, 158, 11, 0.14)";
            const pillColor = isPaid
              ? onPrimary
                ? "#BBF7D0"
                : "#15803D"
              : onPrimary
                ? "#FEF08A"
                : "#B45309";
            const amountText =
              isContribution && entry.amount && entry.amount > 0
                ? formatListAmount(entry.amount, list.currency)
                : "";

            return (
              <View
                key={entry.id}
                style={[
                  styles.entryRow,
                  idx > 0 && {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: rowBorder,
                  },
                ]}
              >
                <Pressable
                  onPress={() =>
                    isMe
                      ? openInlineEditor()
                      : onOpenSheet({ mode: "edit", entry })
                  }
                  style={styles.entryMainPress}
                  accessibilityRole="button"
                  accessibilityLabel={`Update ${entry.name}`}
                >
                  {avatarUri ? (
                    <Image source={{ uri: avatarUri }} style={styles.avatar} />
                  ) : (
                    <View
                      style={[
                        styles.avatarFallback,
                        {
                          backgroundColor: onPrimary
                            ? "rgba(255,255,255,0.22)"
                            : `${colors.primary}20`,
                        },
                      ]}
                    >
                      <Text style={[styles.avatarInitial, { color: accent }]}>
                        {initialsOf(entry.name)}
                      </Text>
                    </View>
                  )}

                  <View style={styles.entryCopy}>
                    <View style={styles.nameRow}>
                      <Text
                        style={[styles.entryName, { color: fg }]}
                        numberOfLines={1}
                      >
                        {entry.name}
                      </Text>
                      {isMe ? (
                        <Text style={[styles.youBadge, { color: muted }]}>
                          (You)
                        </Text>
                      ) : null}
                    </View>
                    {amountText ? (
                      <Text
                        style={[styles.entryAmount, { color: muted }]}
                        numberOfLines={1}
                      >
                        {amountText}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>

                <Pressable
                  disabled={busy || savingInline}
                  onPress={() => {
                    if (Platform.OS !== "web") {
                      void Haptics.selectionAsync().catch(() => {});
                    }
                    onQuickToggleStatus(entry);
                  }}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={`Mark ${entry.name} as ${statusLabelForMode(list.mode, nextToggleStatus(entry.status))}`}
                  style={({ pressed }) => [
                    styles.statusPill,
                    {
                      backgroundColor: pillBg,
                      opacity: busy || savingInline ? 0.55 : pressed ? 0.72 : 1,
                    },
                  ]}
                >
                  <Ionicons
                    name={isPaid ? "checkmark-circle" : "time-outline"}
                    size={12}
                    color={pillColor}
                  />
                  <Text style={[styles.statusPillText, { color: pillColor }]}>
                    {statusLabel}
                  </Text>
                </Pressable>
              </View>
            );
          })}
        </View>
      ) : (
        <View style={[styles.emptyBox, { borderColor: rowBorder }]}>
          <Text style={[styles.emptyText, { color: muted }]}>
            No one joined yet — tap below to add yourself.
          </Text>
        </View>
      )}

      {/* Inline Self-Join / Amount Editor (stays right inside the chat bubble!) */}
      {inlineEditing ? (
        <View
          style={[
            styles.inlineForm,
            {
              backgroundColor: surfaceBg,
              borderColor: rowBorder,
            },
          ]}
        >
          <View style={styles.inlineHeader}>
            <View style={styles.inlineIdentity}>
              {currentUserAvatarUrl ? (
                <Image
                  source={{ uri: currentUserAvatarUrl }}
                  style={styles.inlineAvatar}
                />
              ) : (
                <View
                  style={[
                    styles.inlineAvatarFallback,
                    {
                      backgroundColor: onPrimary
                        ? "rgba(255,255,255,0.24)"
                        : `${colors.primary}22`,
                    },
                  ]}
                >
                  <Text style={[styles.avatarInitial, { color: accent }]}>
                    {initialsOf(currentUserName || "You")}
                  </Text>
                </View>
              )}
              <Text style={[styles.inlineName, { color: fg }]} numberOfLines={1}>
                {myEntry ? "Update your contribution" : currentUserName || "Add yourself"}
              </Text>
            </View>
            <Pressable
              onPress={() => setInlineEditing(false)}
              hitSlop={8}
              accessibilityLabel="Cancel"
            >
              <Ionicons name="close" size={17} color={muted} />
            </Pressable>
          </View>

          {isContribution ? (
            <>
              <TextInput
                autoFocus
                value={amountDraft}
                onChangeText={(t) => setAmountDraft(t.replace(/[^\d]/g, ""))}
                placeholder={`Contribution (${list.currency})`}
                placeholderTextColor={muted}
                keyboardType="number-pad"
                maxLength={12}
                style={[
                  styles.inlineInput,
                  {
                    color: fg,
                    borderColor: rowBorder,
                    backgroundColor: onPrimary
                      ? "rgba(255,255,255,0.12)"
                      : colors.card,
                  },
                ]}
              />
              <View style={styles.presetRow}>
                {presets.map((val) => {
                  const selected = Number(amountDraft) === val;
                  return (
                    <Pressable
                      key={val}
                      onPress={() => setAmountDraft(String(val))}
                      style={[
                        styles.presetChip,
                        {
                          backgroundColor: selected
                            ? onPrimary
                              ? "#FFFFFF"
                              : `${colors.primary}22`
                            : onPrimary
                              ? "rgba(255,255,255,0.12)"
                              : colors.card,
                          borderColor: selected ? accent : rowBorder,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          {
                            color: selected
                              ? onPrimary
                                ? colors.primary
                                : colors.primary
                              : fg,
                          },
                        ]}
                      >
                        {formatListAmount(val, list.currency)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : null}

          <View style={styles.inlineStatusRow}>
            {(
              [
                { id: "paid", label: paidLabel, icon: "checkmark-circle" },
                { id: "pending", label: pendingLabel, icon: "time-outline" },
              ] as const
            ).map((opt) => {
              const active = statusDraft === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => setStatusDraft(opt.id)}
                  style={[
                    styles.inlineStatusOption,
                    {
                      backgroundColor: active
                        ? opt.id === "paid"
                          ? onPrimary
                            ? "rgba(134, 239, 172, 0.28)"
                            : "rgba(22, 163, 74, 0.18)"
                          : onPrimary
                            ? "rgba(253, 224, 71, 0.25)"
                            : "rgba(245, 158, 11, 0.18)"
                        : "transparent",
                      borderColor: active
                        ? opt.id === "paid"
                          ? onPrimary
                            ? "#86EFAC"
                            : "#16A34A"
                          : onPrimary
                            ? "#FDE047"
                            : "#D97706"
                        : rowBorder,
                    },
                  ]}
                >
                  <Ionicons
                    name={opt.icon}
                    size={14}
                    color={
                      active
                        ? opt.id === "paid"
                          ? onPrimary
                            ? "#BBF7D0"
                            : "#15803D"
                          : onPrimary
                            ? "#FEF08A"
                            : "#B45309"
                        : muted
                    }
                  />
                  <Text
                    style={[
                      styles.inlineStatusOptionText,
                      {
                        color: active ? fg : muted,
                      },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            disabled={savingInline || busy}
            onPress={() => void handleSaveInline()}
            accessibilityRole="button"
            accessibilityLabel="Save contribution"
            style={({ pressed }) => [
              styles.inlineSaveBtn,
              {
                backgroundColor: onPrimary ? "#FFFFFF" : colors.primary,
                opacity: savingInline || busy ? 0.55 : pressed ? 0.85 : 1,
              },
            ]}
          >
            {savingInline ? (
              <ActivityIndicator
                size="small"
                color={onPrimary ? colors.primary : "#FFFFFF"}
              />
            ) : (
              <>
                <Ionicons
                  name="checkmark"
                  size={16}
                  color={onPrimary ? colors.primary : "#FFFFFF"}
                />
                <Text
                  style={[
                    styles.inlineSaveText,
                    { color: onPrimary ? colors.primary : "#FFFFFF" },
                  ]}
                >
                  {myEntry ? "Save changes" : "Join list"}
                </Text>
              </>
            )}
          </Pressable>
        </View>
      ) : (
        /* Compact Footer Actions */
        <View style={styles.actionsRow}>
          <Pressable
            disabled={busy}
            onPress={openInlineEditor}
            accessibilityRole="button"
            accessibilityLabel={
              myEntry ? "Update my contribution" : "Add me to the list"
            }
            style={({ pressed }) => [
              styles.primaryBtn,
              {
                backgroundColor: onPrimary ? "#FFFFFF" : colors.primary,
                opacity: busy ? 0.6 : pressed ? 0.85 : 1,
              },
            ]}
          >
            <Ionicons
              name={myEntry ? "create-outline" : "person-add-outline"}
              size={15}
              color={onPrimary ? colors.primary : "#FFFFFF"}
            />
            <Text
              style={[
                styles.primaryBtnText,
                { color: onPrimary ? colors.primary : "#FFFFFF" },
              ]}
            >
              {myEntry ? "Update mine" : "Add me to the list"}
            </Text>
          </Pressable>

          {list.entries.length > 0 ? (
            <Pressable
              disabled={busy}
              onPress={() => onOpenSheet({ mode: "view" })}
              accessibilityRole="button"
              accessibilityLabel={`View all ${list.entries.length} participants`}
              style={({ pressed }) => [
                styles.secondaryBtn,
                {
                  backgroundColor: surfaceBg,
                  borderColor: rowBorder,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <Text style={[styles.secondaryBtnText, { color: fg }]}>
                {hiddenCount > 0 ? `+${hiddenCount} more` : `All (${list.entries.length})`}
              </Text>
            </Pressable>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: 274,
    maxWidth: "100%",
    gap: 8,
    paddingTop: 2,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  title: {
    fontSize: 15,
    lineHeight: 19,
    fontFamily: "Inter_700Bold",
  },
  countLine: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  summaryBox: {
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 7,
  },
  totalsRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  totalCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  totalDivider: {
    width: StyleSheet.hairlineWidth,
    height: 26,
    marginHorizontal: 10,
  },
  totalLabel: {
    fontSize: 10.5,
    fontFamily: "Inter_500Medium",
  },
  totalValue: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  progressTrack: {
    height: 4.5,
    borderRadius: 999,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 999,
  },
  rowsWrap: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  entryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    paddingVertical: 6.5,
    gap: 8,
  },
  entryMainPress: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  avatarFallback: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  entryCopy: {
    flex: 1,
    minWidth: 0,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  entryName: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
  },
  youBadge: {
    fontSize: 10.5,
    fontFamily: "Inter_500Medium",
  },
  entryAmount: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
    marginTop: 0.5,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3.5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  emptyBox: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderStyle: "dashed",
    paddingVertical: 11,
    paddingHorizontal: 10,
    alignItems: "center",
  },
  emptyText: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  inlineForm: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 8,
  },
  inlineHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  inlineIdentity: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flex: 1,
    minWidth: 0,
  },
  inlineAvatar: {
    width: 22,
    height: 22,
    borderRadius: 11,
  },
  inlineAvatarFallback: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  inlineName: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
    flex: 1,
  },
  inlineInput: {
    height: 38,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  presetRow: {
    flexDirection: "row",
    gap: 6,
  },
  presetChip: {
    flex: 1,
    height: 28,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  presetChipText: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  inlineStatusRow: {
    flexDirection: "row",
    gap: 6,
  },
  inlineStatusOption: {
    flex: 1,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  inlineStatusOptionText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  inlineSaveBtn: {
    height: 36,
    borderRadius: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  inlineSaveText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  primaryBtn: {
    flex: 1,
    height: 36,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 12,
  },
  primaryBtnText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  secondaryBtn: {
    height: 36,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  secondaryBtnText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
});
