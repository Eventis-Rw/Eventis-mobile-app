import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useChatColors } from "@/hooks/useChatColors";
import {
  createListEntryId,
  formatChatListSummaryText,
  formatListAmount,
  modeLabel,
  nextToggleStatus,
  statusLabelForMode,
  type ChatListEntry,
  type ChatListEntryStatus,
  type ResolvedChatList,
} from "@/utils/chatLists";

const RWF_PRESETS = [5000, 10000, 20000, 50000];
const SMALL_CURRENCY_PRESETS = [10, 25, 50, 100];

export interface ChatListSheetModalProps {
  visible: boolean;
  list: ResolvedChatList | null;
  currentUserId?: string;
  currentUserName?: string;
  currentUserAvatarUrl?: string;
  resolveAvatar?: (userId?: string) => string | undefined;
  initialMode?: "view" | "add" | "edit";
  initialEntry?: ChatListEntry | null;
  busy?: boolean;
  onClose: () => void;
  onUpsertEntry: (payload: {
    entryId: string;
    name: string;
    avatarUrl?: string;
    amount?: number;
    status: ChatListEntryStatus;
    note?: string;
  }) => Promise<void>;
  onToggleStatus: (entry: ChatListEntry, nextStatus: ChatListEntryStatus) => Promise<void>;
  onRemoveEntry: (entry: ChatListEntry) => Promise<void>;
}

export function ChatListSheetModal({
  visible,
  list,
  currentUserId,
  currentUserName,
  currentUserAvatarUrl,
  resolveAvatar,
  initialMode = "view",
  initialEntry = null,
  busy = false,
  onClose,
  onUpsertEntry,
  onToggleStatus,
  onRemoveEntry,
}: ChatListSheetModalProps) {
  const colors = useChatColors();
  const insets = useAppSafeAreaInsets();

  const [filter, setFilter] = useState<"all" | ChatListEntryStatus>("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<ChatListEntry | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [statusInput, setStatusInput] = useState<ChatListEntryStatus>("paid");
  const [noteInput, setNoteInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [copiedBanner, setCopiedBanner] = useState(false);

  useEffect(() => {
    if (!visible || !list) return;
    setFilter("all");
    setCopiedBanner(false);
    if (initialMode === "add") {
      setEditingEntry(null);
      setNameInput(currentUserName || "");
      setAmountInput(
        list.mode === "contribution" && list.suggestedAmount
          ? String(list.suggestedAmount)
          : "",
      );
      setStatusInput(list.mode === "contribution" ? "pending" : "paid");
      setNoteInput("");
      setFormOpen(true);
    } else if (initialMode === "edit" && initialEntry) {
      setEditingEntry(initialEntry);
      setNameInput(initialEntry.name);
      setAmountInput(
        initialEntry.amount && initialEntry.amount > 0
          ? String(initialEntry.amount)
          : "",
      );
      setStatusInput(initialEntry.status);
      setNoteInput(initialEntry.note || "");
      setFormOpen(true);
    } else {
      setEditingEntry(null);
      setFormOpen(false);
    }
  }, [visible, list?.id, initialMode, initialEntry?.id, currentUserName]);

  const filteredEntries = useMemo(() => {
    if (!list) return [];
    if (filter === "all") return list.entries;
    return list.entries.filter((item) => item.status === filter);
  }, [filter, list]);

  // Hooks must run unconditionally on every render, so this is computed
  // before the `!list` early return below rather than after it — otherwise
  // the hook count differs between a render with no list and one with a
  // list, which React reports as "Rendered more hooks than during the
  // previous render."
  const presets = useMemo(() => {
    if (!list) return RWF_PRESETS;
    const base =
      list.currency === "USD" || list.currency === "EUR"
        ? SMALL_CURRENCY_PRESETS
        : RWF_PRESETS;
    if (list.suggestedAmount && !base.includes(list.suggestedAmount)) {
      return [list.suggestedAmount, ...base.slice(0, 3)];
    }
    return base;
  }, [list]);

  if (!list) return null;

  const isContribution = list.mode === "contribution";

  const openNewForm = (prefillMe = true) => {
    setEditingEntry(null);
    setNameInput(prefillMe ? currentUserName || "" : "");
    setAmountInput(
      isContribution && list.suggestedAmount ? String(list.suggestedAmount) : "",
    );
    setStatusInput(isContribution ? "pending" : "paid");
    setNoteInput("");
    setFormOpen(true);
  };

  const openEditForm = (entry: ChatListEntry) => {
    setEditingEntry(entry);
    setNameInput(entry.name);
    setAmountInput(entry.amount && entry.amount > 0 ? String(entry.amount) : "");
    setStatusInput(entry.status);
    setNoteInput(entry.note || "");
    setFormOpen(true);
  };

  const handleSave = async () => {
    const cleanName = nameInput.trim();
    if (!cleanName || submitting) return;
    const digits = amountInput.replace(/[^\d.]/g, "");
    const parsedAmount = digits ? Math.round(Number(digits)) : undefined;
    setSubmitting(true);
    try {
      await onUpsertEntry({
        entryId: editingEntry?.id ?? createListEntryId(),
        name: cleanName,
        avatarUrl:
          currentUserName &&
          cleanName.toLowerCase() === currentUserName.trim().toLowerCase()
            ? currentUserAvatarUrl || editingEntry?.avatarUrl
            : editingEntry?.avatarUrl,
        amount:
          isContribution && parsedAmount && Number.isFinite(parsedAmount) && parsedAmount > 0
            ? parsedAmount
            : undefined,
        status: statusInput,
        note: noteInput.trim(),
      });
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      setFormOpen(false);
      setEditingEntry(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemove = async () => {
    if (!editingEntry || submitting) return;
    setSubmitting(true);
    try {
      await onRemoveEntry(editingEntry);
      setFormOpen(false);
      setEditingEntry(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopySummary = async () => {
    const summary = formatChatListSummaryText(list);
    await Clipboard.setStringAsync(summary).catch(() => {});
    setCopiedBanner(true);
    setTimeout(() => setCopiedBanner(false), 2200);
  };

  const handleShareSummary = async () => {
    const summary = formatChatListSummaryText(list);
    await Share.share({ message: summary }).catch(() => {});
  };

  const paidLabel = statusLabelForMode(list.mode, "paid");
  const pendingLabel = statusLabelForMode(list.mode, "pending");
  const declinedLabel = statusLabelForMode(list.mode, "declined");

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Close list"
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 16) + 12,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: colors.border }]} />

          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={2}>
                {list.title}
              </Text>
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]} numberOfLines={1}>
                {modeLabel(list.mode)}
                {list.createdByName ? ` · Started by ${list.createdByName}` : ""}
              </Text>
            </View>
            <View style={styles.headerActions}>
              <Pressable
                onPress={() => void handleCopySummary()}
                accessibilityRole="button"
                accessibilityLabel="Copy list summary"
                style={[styles.iconBtn, { backgroundColor: colors.secondary }]}
              >
                <Ionicons
                  name={copiedBanner ? "checkmark" : "copy-outline"}
                  size={18}
                  color={copiedBanner ? "#16A34A" : colors.foreground}
                />
              </Pressable>
              <Pressable
                onPress={() => void handleShareSummary()}
                accessibilityRole="button"
                accessibilityLabel="Share list summary"
                style={[styles.iconBtn, { backgroundColor: colors.secondary }]}
              >
                <Ionicons name="share-outline" size={18} color={colors.foreground} />
              </Pressable>
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={[styles.iconBtn, { backgroundColor: colors.secondary }]}
              >
                <Ionicons name="close" size={20} color={colors.foreground} />
              </Pressable>
            </View>
          </View>

          {copiedBanner ? (
            <View style={[styles.toastPill, { backgroundColor: "rgba(22, 163, 74, 0.14)" }]}>
              <Ionicons name="checkmark-circle" size={15} color="#16A34A" />
              <Text style={[styles.toastText, { color: "#16A34A" }]}>
                Formatted summary copied
              </Text>
            </View>
          ) : null}

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {/* Summary Dashboard */}
            <View style={[styles.kpiCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
              {isContribution ? (
                <View style={styles.kpiRow}>
                  <View style={styles.kpiCol}>
                    <Text style={[styles.kpiLabel, { color: colors.mutedForeground }]}>
                      Collected
                    </Text>
                    <Text style={[styles.kpiValue, { color: "#16A34A" }]} numberOfLines={1}>
                      {formatListAmount(list.totalCollected, list.currency) || `0 ${list.currency}`}
                    </Text>
                  </View>
                  <View style={[styles.kpiDivider, { backgroundColor: colors.border }]} />
                  <View style={styles.kpiCol}>
                    <Text style={[styles.kpiLabel, { color: colors.mutedForeground }]}>
                      Remaining
                    </Text>
                    <Text style={[styles.kpiValue, { color: colors.foreground }]} numberOfLines={1}>
                      {list.remainingBalance === 0 && list.totalCollected > 0
                        ? "Settled ✓"
                        : formatListAmount(list.remainingBalance, list.currency) ||
                          `0 ${list.currency}`}
                    </Text>
                  </View>
                </View>
              ) : (
                <View style={styles.kpiRow}>
                  <View style={styles.kpiCol}>
                    <Text style={[styles.kpiLabel, { color: colors.mutedForeground }]}>
                      {paidLabel}
                    </Text>
                    <Text style={[styles.kpiValue, { color: "#16A34A" }]}>
                      {list.paidCount}
                    </Text>
                  </View>
                  <View style={[styles.kpiDivider, { backgroundColor: colors.border }]} />
                  <View style={styles.kpiCol}>
                    <Text style={[styles.kpiLabel, { color: colors.mutedForeground }]}>
                      {pendingLabel}
                    </Text>
                    <Text style={[styles.kpiValue, { color: "#D97706" }]}>
                      {list.pendingCount}
                    </Text>
                  </View>
                </View>
              )}

              <View style={styles.kpiBarWrap}>
                <View style={[styles.progressTrack, { backgroundColor: colors.border }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${Math.max(4, list.progressPercent)}%`,
                        backgroundColor:
                          list.progressPercent >= 100 ? "#16A34A" : colors.primary,
                      },
                    ]}
                  />
                </View>
                <Text style={[styles.kpiPct, { color: colors.mutedForeground }]}>
                  {list.progressPercent}% · {list.paidCount} {paidLabel.toLowerCase()} · {list.pendingCount} {pendingLabel.toLowerCase()}
                </Text>
              </View>
            </View>

            {/* Add / Edit Entry Form */}
            {formOpen ? (
              <View style={[styles.formCard, { backgroundColor: colors.background, borderColor: colors.primary }]}>
                <View style={styles.formHeader}>
                  <Text style={[styles.formTitle, { color: colors.foreground }]}>
                    {editingEntry ? `Update ${editingEntry.name}` : "Add to list"}
                  </Text>
                  <Pressable
                    onPress={() => {
                      setFormOpen(false);
                      setEditingEntry(null);
                    }}
                    hitSlop={8}
                  >
                    <Text style={[styles.cancelLink, { color: colors.mutedForeground }]}>
                      Cancel
                    </Text>
                  </Pressable>
                </View>

                <View style={styles.fieldGroup}>
                  <View style={styles.labelRow}>
                    <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                      Name
                    </Text>
                    {currentUserName &&
                    nameInput.trim().toLowerCase() !== currentUserName.trim().toLowerCase() ? (
                      <Pressable onPress={() => setNameInput(currentUserName)}>
                        <Text style={[styles.quickLink, { color: colors.primary }]}>
                          Use my name ({currentUserName})
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                  <TextInput
                    value={nameInput}
                    onChangeText={setNameInput}
                    placeholder="Enter name…"
                    placeholderTextColor={colors.mutedForeground}
                    maxLength={60}
                    style={[
                      styles.input,
                      {
                        color: colors.foreground,
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                      },
                    ]}
                  />
                </View>

                {isContribution ? (
                  <View style={styles.fieldGroup}>
                    <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                      Amount ({list.currency}) — contribute what you have
                    </Text>
                    <TextInput
                      value={amountInput}
                      onChangeText={(t) => setAmountInput(t.replace(/[^\d]/g, ""))}
                      placeholder={`e.g. ${list.suggestedAmount || 10000}`}
                      placeholderTextColor={colors.mutedForeground}
                      keyboardType="number-pad"
                      maxLength={12}
                      style={[
                        styles.input,
                        {
                          color: colors.foreground,
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                        },
                      ]}
                    />
                    <View style={styles.presetRow}>
                      {presets.map((val) => {
                        const selected = Number(amountInput) === val;
                        return (
                          <Pressable
                            key={val}
                            onPress={() => setAmountInput(String(val))}
                            style={[
                              styles.presetChip,
                              {
                                backgroundColor: selected
                                  ? `${colors.primary}20`
                                  : colors.secondary,
                                borderColor: selected ? colors.primary : colors.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.presetText,
                                { color: selected ? colors.primary : colors.foreground },
                              ]}
                            >
                              {formatListAmount(val, list.currency)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ) : null}

                <View style={styles.fieldGroup}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                    Status
                  </Text>
                  <View style={styles.statusChoices}>
                    {(
                      [
                        { id: "paid", label: paidLabel, icon: "checkmark-circle", color: "#16A34A" },
                        { id: "pending", label: pendingLabel, icon: "time-outline", color: "#D97706" },
                      ] as const
                    ).map((opt) => {
                      const active = statusInput === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          onPress={() => setStatusInput(opt.id)}
                          style={[
                            styles.statusChoiceChip,
                            {
                              backgroundColor: active ? `${opt.color}20` : colors.card,
                              borderColor: active ? opt.color : colors.border,
                            },
                          ]}
                        >
                          <Ionicons name={opt.icon} size={15} color={active ? opt.color : colors.mutedForeground} />
                          <Text
                            style={[
                              styles.statusChoiceText,
                              { color: active ? opt.color : colors.foreground },
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                    Note (optional)
                  </Text>
                  <TextInput
                    value={noteInput}
                    onChangeText={setNoteInput}
                    placeholder={isContribution ? "e.g. Sent via MoMo, Cash…" : "Optional short note…"}
                    placeholderTextColor={colors.mutedForeground}
                    maxLength={60}
                    style={[
                      styles.input,
                      {
                        color: colors.foreground,
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                      },
                    ]}
                  />
                </View>

                <View style={styles.formButtons}>
                  {editingEntry ? (
                    <Pressable
                      disabled={submitting}
                      onPress={() => void handleRemove()}
                      style={[
                        styles.removeBtn,
                        { backgroundColor: "rgba(239, 68, 68, 0.12)" },
                      ]}
                    >
                      <Ionicons name="trash-outline" size={17} color="#EF4444" />
                    </Pressable>
                  ) : null}
                  <Pressable
                    disabled={!nameInput.trim() || submitting}
                    onPress={() => void handleSave()}
                    style={({ pressed }) => [
                      styles.saveBtn,
                      {
                        backgroundColor: colors.primary,
                        opacity: !nameInput.trim() || submitting ? 0.5 : pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    {submitting ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <>
                        <Ionicons name="checkmark" size={17} color="#FFFFFF" />
                        <Text style={styles.saveBtnText}>
                          {editingEntry ? "Save changes" : "Add to list"}
                        </Text>
                      </>
                    )}
                  </Pressable>
                </View>
              </View>
            ) : null}

            {/* Filter Chips */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}
            >
              {(
                [
                  { id: "all", label: `All (${list.entries.length})` },
                  { id: "paid", label: `${paidLabel} (${list.paidCount})` },
                  { id: "pending", label: `${pendingLabel} (${list.pendingCount})` },
                  ...(list.declinedCount > 0
                    ? [{ id: "declined" as const, label: `${declinedLabel} (${list.declinedCount})` }]
                    : []),
                ] as const
              ).map((tab) => {
                const active = filter === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => setFilter(tab.id)}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor: active ? colors.primary : colors.secondary,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        { color: active ? "#FFFFFF" : colors.foreground },
                      ]}
                    >
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* Entries List */}
            {filteredEntries.length === 0 ? (
              <View style={styles.emptyWrap}>
                <Ionicons name="list-outline" size={30} color={colors.mutedForeground} />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  {list.entries.length === 0
                    ? "Nobody on this list yet"
                    : "No matching entries"}
                </Text>
                <Text style={[styles.emptyHint, { color: colors.mutedForeground }]}>
                  Tap below to add your name and status in seconds.
                </Text>
              </View>
            ) : (
              <View style={[styles.listBox, { borderColor: colors.border }]}>
                {filteredEntries.map((entry, idx) => {
                  const isPaid = entry.status === "paid";
                  const isDeclined = entry.status === "declined";
                  const isMe = Boolean(currentUserId && entry.userId === currentUserId);
                  const avatarUri =
                    (isMe ? currentUserAvatarUrl : undefined) ||
                    resolveAvatar?.(entry.userId) ||
                    entry.avatarUrl;
                  const initials =
                    entry.name
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((p) => p.charAt(0).toUpperCase())
                      .join("") || "?";
                  const pillColor = isPaid
                    ? "#15803D"
                    : isDeclined
                      ? "#DC2626"
                      : "#B45309";
                  const pillBg = isPaid
                    ? "rgba(22, 163, 74, 0.14)"
                    : isDeclined
                      ? "rgba(239, 68, 68, 0.12)"
                      : "rgba(245, 158, 11, 0.14)";
                  const amountText =
                    isContribution && entry.amount && entry.amount > 0
                      ? formatListAmount(entry.amount, list.currency)
                      : "";

                  return (
                    <View
                      key={entry.id}
                      style={[
                        styles.listRow,
                        idx > 0 && {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: colors.border,
                        },
                      ]}
                    >
                      <Pressable
                        onPress={() => openEditForm(entry)}
                        style={styles.listRowMain}
                        accessibilityRole="button"
                        accessibilityLabel={`Edit ${entry.name}`}
                      >
                        {avatarUri ? (
                          <Image source={{ uri: avatarUri }} style={styles.memberAvatar} />
                        ) : (
                          <View
                            style={[
                              styles.indexBadge,
                              {
                                backgroundColor: isMe
                                  ? `${colors.primary}20`
                                  : colors.secondary,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.indexBadgeText,
                                { color: isMe ? colors.primary : colors.mutedForeground },
                              ]}
                            >
                              {initials}
                            </Text>
                          </View>
                        )}
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <View style={styles.nameLine}>
                            <Text
                              style={[styles.entryName, { color: colors.foreground }]}
                              numberOfLines={1}
                            >
                              {entry.name}
                            </Text>
                            {isMe ? (
                              <Text style={[styles.youTag, { color: colors.primary }]}>
                                You
                              </Text>
                            ) : null}
                          </View>
                          {amountText || entry.note ? (
                            <Text
                              style={[styles.entryMeta, { color: colors.mutedForeground }]}
                              numberOfLines={1}
                            >
                              {[amountText, entry.note].filter(Boolean).join(" · ")}
                            </Text>
                          ) : null}
                        </View>
                      </Pressable>

                      <Pressable
                        disabled={busy || submitting}
                        onPress={() => {
                          if (Platform.OS !== "web") {
                            void Haptics.selectionAsync().catch(() => {});
                          }
                          void onToggleStatus(entry, nextToggleStatus(entry.status));
                        }}
                        style={({ pressed }) => [
                          styles.rowStatusPill,
                          {
                            backgroundColor: pillBg,
                            opacity: busy || submitting ? 0.55 : pressed ? 0.72 : 1,
                          },
                        ]}
                      >
                        <Ionicons
                          name={
                            isPaid
                              ? "checkmark-circle"
                              : isDeclined
                                ? "close-circle"
                                : "time-outline"
                          }
                          size={14}
                          color={pillColor}
                        />
                        <Text style={[styles.rowStatusText, { color: pillColor }]}>
                          {statusLabelForMode(list.mode, entry.status)}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            )}
          </ScrollView>

          {/* Sticky Bottom Add CTA */}
          {!formOpen ? (
            <View style={[styles.bottomBar, { borderTopColor: colors.border }]}>
              <Pressable
                onPress={() => openNewForm(true)}
                accessibilityRole="button"
                accessibilityLabel="Add a name to the list"
                style={({ pressed }) => [
                  styles.addFooterBtn,
                  {
                    backgroundColor: colors.primary,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Ionicons name="person-add-outline" size={18} color="#FFFFFF" />
                <Text style={styles.addFooterBtnText}>Add me to the list</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0, 0, 0, 0.52)",
  },
  sheet: {
    maxHeight: "88%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingTop: 10,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 10,
    gap: 10,
  },
  title: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
  },
  subtitle: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
    marginTop: 2,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  toastPill: {
    marginHorizontal: 18,
    marginBottom: 8,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 7,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  toastText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingBottom: 16,
    gap: 14,
  },
  kpiCard: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 12,
  },
  kpiRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  kpiCol: {
    flex: 1,
    gap: 2,
  },
  kpiDivider: {
    width: StyleSheet.hairlineWidth,
    height: 34,
    marginHorizontal: 12,
  },
  kpiLabel: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  kpiValue: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
  },
  kpiBarWrap: {
    gap: 5,
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 999,
  },
  kpiPct: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  formCard: {
    borderRadius: 18,
    borderWidth: 1.5,
    padding: 14,
    gap: 12,
  },
  formHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  formTitle: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  cancelLink: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  fieldGroup: {
    gap: 6,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  fieldLabel: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  quickLink: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  input: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14.5,
    fontFamily: "Inter_500Medium",
  },
  presetRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  presetChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  presetText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  statusChoices: {
    flexDirection: "row",
    gap: 8,
  },
  statusChoiceChip: {
    flex: 1,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  statusChoiceText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  formButtons: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 2,
  },
  removeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtn: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  saveBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  filterRow: {
    flexDirection: "row",
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterChipText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  emptyWrap: {
    alignItems: "center",
    paddingVertical: 28,
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  emptyHint: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  listBox: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 10,
  },
  listRowMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  memberAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  indexBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  indexBadgeText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  nameLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  entryName: {
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
  },
  youTag: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  entryMeta: {
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  rowStatusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  rowStatusText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  bottomBar: {
    paddingHorizontal: 18,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  addFooterBtn: {
    height: 48,
    borderRadius: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  addFooterBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
});
