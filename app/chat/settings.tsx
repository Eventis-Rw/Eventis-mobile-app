import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import { ChatWallpaper } from "@/components/ChatWallpaper";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useChatColors } from "@/hooks/useChatColors";
import { useQuickReplies } from "@/hooks/useQuickReplies";
import {
  AWAY_REPLY_PRESETS,
  useAwayReplySettings,
} from "@/utils/chatAwayReply";
import {
  CHAT_THEMES,
  useChatAppearance,
  type ChatThemeId,
} from "@/utils/chatThemes";

const MAX_AWAY_LENGTH = 500;

export default function ChatSettingsScreen() {
  const colors = useChatColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();

  const { appearance, theme, setThemeId, setShowWallpaperPattern } =
    useChatAppearance();
  const { settings: away, update: updateAway } = useAwayReplySettings();
  const { replies, addReply, updateReply, removeReply } = useQuickReplies();

  const [awayDraft, setAwayDraft] = useState(away.message);
  const [awaySavedNotice, setAwaySavedNotice] = useState(false);

  const [addingReply, setAddingReply] = useState(false);
  const [editingReplyId, setEditingReplyId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");

  useEffect(() => {
    setAwayDraft(away.message);
  }, [away.message]);

  const hapticSelect = () => {
    if (Platform.OS !== "web") {
      void Haptics.selectionAsync().catch(() => {});
    }
  };

  const awayDirty = awayDraft.trim() !== away.message.trim() && awayDraft.trim().length > 0;

  const handleSaveAwayMessage = () => {
    const trimmed = awayDraft.trim();
    if (!trimmed) return;
    hapticSelect();
    updateAway({ message: trimmed });
    setAwaySavedNotice(true);
    setTimeout(() => setAwaySavedNotice(false), 1800);
  };

  const handlePickAwayPreset = (text: string) => {
    hapticSelect();
    setAwayDraft(text);
    updateAway({ message: text });
    setAwaySavedNotice(true);
    setTimeout(() => setAwaySavedNotice(false), 1800);
  };

  const handleSelectTheme = (id: ChatThemeId) => {
    hapticSelect();
    setThemeId(id);
  };

  const startAddQuickReply = () => {
    setAddingReply(true);
    setEditingReplyId(null);
    setReplyDraft("");
  };

  const startEditQuickReply = (id: string, text: string) => {
    setEditingReplyId(id);
    setAddingReply(false);
    setReplyDraft(text);
  };

  const cancelQuickReply = () => {
    setAddingReply(false);
    setEditingReplyId(null);
    setReplyDraft("");
  };

  const saveQuickReply = () => {
    const trimmed = replyDraft.trim();
    if (!trimmed) {
      cancelQuickReply();
      return;
    }
    hapticSelect();
    if (editingReplyId) {
      updateReply(editingReplyId, trimmed);
    } else {
      addReply(trimmed);
    }
    cancelQuickReply();
  };

  const back = () =>
    router.canGoBack() ? router.back() : router.replace("/chat");

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Clean Header */}
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + 8,
            borderBottomColor: colors.border,
            backgroundColor: colors.background,
          },
        ]}
      >
        <Pressable
          onPress={back}
          accessibilityRole="button"
          accessibilityLabel="Back to messages"
          hitSlop={8}
          style={({ pressed }) => [
            styles.backBtn,
            {
              backgroundColor: colors.secondary,
              borderColor: colors.border,
              opacity: pressed ? 0.78 : 1,
            },
          ]}
        >
          <Ionicons name="chevron-back" size={20} color={colors.foreground} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>
            Chat Settings
          </Text>
          <Text
            style={[styles.headerSubtitle, { color: colors.mutedForeground }]}
          >
            Appearance & away quick replies
          </Text>
        </View>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
        automaticOffset={Platform.OS !== "web"}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 20) + 24 },
          ]}
        >
          {/* ================= 1. CHAT APPEARANCE ================= */}
          <View style={styles.sectionHeader}>
            <View style={styles.sectionTitleRow}>
              <Ionicons
                name="color-palette-outline"
                size={16}
                color={colors.primary}
              />
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                Chat Appearance
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.card,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            {/* Live Mini Chat Preview */}
            <View
              style={[
                styles.previewFrame,
                { borderColor: colors.border },
              ]}
            >
              <ChatWallpaper
                theme={theme}
                showPattern={appearance.showWallpaperPattern}
              />
              <View style={styles.previewInner}>
                <View
                  style={[
                    styles.previewDatePill,
                    {
                      backgroundColor: theme.datePillBg,
                      borderColor: theme.datePillBorder,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.previewDateText,
                      { color: theme.datePillText },
                    ]}
                  >
                    Today
                  </Text>
                </View>

                {/* Incoming bubble */}
                <LinearGradient
                  colors={theme.incomingGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[
                    styles.previewIncoming,
                    { borderColor: theme.incomingBorder },
                  ]}
                >
                  <Text
                    style={[
                      styles.previewBubbleText,
                      { color: theme.incomingText },
                    ]}
                  >
                    Are we still on for tonight’s event?
                  </Text>
                  <Text
                    style={[
                      styles.previewMetaText,
                      { color: theme.incomingMeta },
                    ]}
                  >
                    14:02
                  </Text>
                </LinearGradient>

                {/* Outgoing bubble */}
                <LinearGradient
                  colors={theme.outgoingGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[
                    styles.previewOutgoing,
                    { borderColor: theme.outgoingBorder },
                  ]}
                >
                  <Text
                    style={[
                      styles.previewBubbleText,
                      { color: theme.outgoingText },
                    ]}
                  >
                    Yes! See you at the VIP gate ✨
                  </Text>
                  <View style={styles.previewOutMetaRow}>
                    <Text
                      style={[
                        styles.previewMetaText,
                        { color: theme.outgoingMeta },
                      ]}
                    >
                      14:03
                    </Text>
                    <MaterialCommunityIcons
                      name="check-all"
                      size={13}
                      color={theme.outgoingReceipt}
                    />
                  </View>
                </LinearGradient>
              </View>
            </View>

            {/* Theme Swatch Picker */}
            <Text
              style={[styles.fieldLabel, { color: colors.mutedForeground }]}
            >
              Chat theme
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.themeStrip}
            >
              {CHAT_THEMES.map((item) => {
                const selected = item.id === appearance.themeId;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => handleSelectTheme(item.id)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`${item.name} chat theme`}
                    style={({ pressed }) => [
                      styles.themeChip,
                      {
                        backgroundColor: selected
                          ? "rgba(245, 184, 46, 0.12)"
                          : colors.secondary,
                        borderColor: selected ? colors.primary : colors.border,
                        borderWidth: selected ? 1.5 : 1,
                        opacity: pressed ? 0.82 : 1,
                      },
                    ]}
                  >
                    <View style={styles.swatchCluster}>
                      <View
                        style={[
                          styles.swatchBg,
                          { backgroundColor: item.previewSwatches[0] },
                        ]}
                      >
                        <View
                          style={[
                            styles.swatchBubble,
                            { backgroundColor: item.previewSwatches[1] },
                          ]}
                        />
                        <View
                          style={[
                            styles.swatchAccentDot,
                            { backgroundColor: item.previewSwatches[2] },
                          ]}
                        />
                      </View>
                      {selected ? (
                        <View
                          style={[
                            styles.swatchCheck,
                            { backgroundColor: colors.primary },
                          ]}
                        >
                          <Ionicons
                            name="checkmark"
                            size={10}
                            color={colors.primaryForeground}
                          />
                        </View>
                      ) : null}
                    </View>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.themeName,
                        {
                          color: selected ? colors.primary : colors.foreground,
                        },
                      ]}
                    >
                      {item.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View
              style={[styles.divider, { backgroundColor: colors.border }]}
            />

            {/* Wallpaper Doodle Toggle */}
            <View style={styles.switchRow}>
              <View style={styles.switchCopy}>
                <Text
                  style={[styles.switchTitle, { color: colors.foreground }]}
                >
                  Wallpaper pattern
                </Text>
                <Text
                  style={[
                    styles.switchSub,
                    { color: colors.mutedForeground },
                  ]}
                >
                  Show subtle tone-on-tone Eventis doodles behind chats
                </Text>
              </View>
              <Switch
                value={appearance.showWallpaperPattern}
                onValueChange={(next) => {
                  hapticSelect();
                  setShowWallpaperPattern(next);
                }}
                trackColor={{
                  false: "rgba(255, 255, 255, 0.14)",
                  true: "rgba(245, 184, 46, 0.45)",
                }}
                thumbColor={
                  appearance.showWallpaperPattern ? colors.primary : "#9CA3AF"
                }
              />
            </View>
          </View>

          {/* ================= 2. AWAY AUTO-REPLY ================= */}
          <View style={styles.sectionHeader}>
            <View style={styles.sectionTitleRow}>
              <Ionicons name="moon-outline" size={16} color={colors.primary} />
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                Away Quick Reply
              </Text>
            </View>
            {away.enabled ? (
              <View style={styles.activePill}>
                <View style={styles.activeDot} />
                <Text style={[styles.activePillText, { color: colors.primary }]}>
                  Active
                </Text>
              </View>
            ) : (
              <Text
                style={[styles.sectionMeta, { color: colors.mutedForeground }]}
              >
                Off
              </Text>
            )}
          </View>

          <View
            style={[
              styles.card,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            {/* Master Away Switch */}
            <View style={styles.switchRow}>
              <View style={styles.switchCopy}>
                <Text
                  style={[styles.switchTitle, { color: colors.foreground }]}
                >
                  Auto-reply when away
                </Text>
                <Text
                  style={[
                    styles.switchSub,
                    { color: colors.mutedForeground },
                  ]}
                >
                  1-on-1 chats · sent once per person
                </Text>
              </View>
              <Switch
                value={away.enabled}
                onValueChange={(next) => {
                  hapticSelect();
                  updateAway({ enabled: next });
                }}
                trackColor={{
                  false: "rgba(255, 255, 255, 0.14)",
                  true: "rgba(245, 184, 46, 0.45)",
                }}
                thumbColor={away.enabled ? colors.primary : "#9CA3AF"}
              />
            </View>

            <View
              style={[styles.divider, { backgroundColor: colors.border }]}
            />

            {/* Editable Away Message */}
            <View style={styles.awayInputHeader}>
              <Text
                style={[styles.fieldLabel, { color: colors.mutedForeground }]}
              >
                Away message
              </Text>
              {awaySavedNotice ? (
                <Text style={[styles.savedBadge, { color: colors.primary }]}>
                  Saved
                </Text>
              ) : (
                <Text
                  style={[
                    styles.charCount,
                    { color: colors.mutedForeground },
                  ]}
                >
                  {awayDraft.length}/{MAX_AWAY_LENGTH}
                </Text>
              )}
            </View>

            <TextInput
              value={awayDraft}
              onChangeText={setAwayDraft}
              placeholder="Write the message sent automatically while you're away…"
              placeholderTextColor="rgba(161, 161, 170, 0.50)"
              multiline
              maxLength={MAX_AWAY_LENGTH}
              textAlignVertical="top"
              style={[
                styles.awayInput,
                {
                  color: colors.foreground,
                  backgroundColor: colors.background,
                  borderColor: awayDirty ? colors.primary : colors.border,
                },
              ]}
            />

            {awayDirty ? (
              <Pressable
                onPress={handleSaveAwayMessage}
                accessibilityRole="button"
                accessibilityLabel="Save away message"
                style={({ pressed }) => [
                  styles.saveAwayBtn,
                  {
                    backgroundColor: colors.primary,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Ionicons
                  name="checkmark"
                  size={15}
                  color={colors.primaryForeground}
                />
                <Text
                  style={[
                    styles.saveAwayBtnText,
                    { color: colors.primaryForeground },
                  ]}
                >
                  Save away message
                </Text>
              </Pressable>
            ) : null}

            {/* Quick Away Presets */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.presetRow}
            >
              {AWAY_REPLY_PRESETS.map((preset) => {
                const isCurrent = awayDraft.trim() === preset.text;
                return (
                  <Pressable
                    key={preset.id}
                    onPress={() => handlePickAwayPreset(preset.text)}
                    accessibilityRole="button"
                    accessibilityLabel={`Use preset: ${preset.label}`}
                    style={({ pressed }) => [
                      styles.presetChip,
                      {
                        backgroundColor: isCurrent
                          ? "rgba(245, 184, 46, 0.16)"
                          : colors.secondary,
                        borderColor: isCurrent ? colors.primary : colors.border,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        {
                          color: isCurrent
                            ? colors.primary
                            : colors.foreground,
                        },
                      ]}
                    >
                      {preset.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {/* ================= 3. SAVED QUICK REPLIES ================= */}
          <View style={styles.sectionHeader}>
            <View style={styles.sectionTitleRow}>
              <Ionicons name="flash-outline" size={16} color={colors.primary} />
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                Saved Quick Replies
              </Text>
            </View>
            <Pressable
              onPress={startAddQuickReply}
              accessibilityRole="button"
              accessibilityLabel="Add quick reply"
              hitSlop={8}
              style={styles.addHeaderBtn}
            >
              <Ionicons name="add" size={16} color={colors.primary} />
              <Text
                style={[styles.addHeaderBtnText, { color: colors.primary }]}
              >
                Add
              </Text>
            </Pressable>
          </View>

          <View
            style={[
              styles.card,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            {addingReply || editingReplyId ? (
              <View
                style={[
                  styles.replyEditor,
                  {
                    backgroundColor: colors.background,
                    borderColor: colors.primary,
                  },
                ]}
              >
                <TextInput
                  autoFocus
                  value={replyDraft}
                  onChangeText={setReplyDraft}
                  placeholder="Type a reusable quick reply…"
                  placeholderTextColor="rgba(161, 161, 170, 0.50)"
                  multiline
                  maxLength={500}
                  style={[styles.replyEditorInput, { color: colors.foreground }]}
                />
                <View style={styles.replyEditorActions}>
                  <Pressable
                    onPress={cancelQuickReply}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel quick reply"
                    style={styles.replyEditorCancel}
                  >
                    <Text
                      style={[
                        styles.replyEditorCancelText,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      Cancel
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={saveQuickReply}
                    accessibilityRole="button"
                    accessibilityLabel="Save quick reply"
                    style={[
                      styles.replyEditorSave,
                      { backgroundColor: colors.primary },
                    ]}
                  >
                    <Text
                      style={[
                        styles.replyEditorSaveText,
                        { color: colors.primaryForeground },
                      ]}
                    >
                      {editingReplyId ? "Update" : "Save"}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {replies.length === 0 ? null : (
              replies.map((reply, idx) => {
                const isLast = idx === replies.length - 1;
                const isUsedAsAway = awayDraft.trim() === reply.text.trim();
                return (
                  <View
                    key={reply.id}
                    style={[
                      styles.replyRow,
                      !isLast && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.replyText, { color: colors.foreground }]}
                    >
                      {reply.text}
                    </Text>
                    <View style={styles.replyFooter}>
                      <Pressable
                        onPress={() => handlePickAwayPreset(reply.text)}
                        accessibilityRole="button"
                        accessibilityLabel={`Use as away message: ${reply.text}`}
                        style={({ pressed }) => [
                          styles.useAsAwayPill,
                          {
                            backgroundColor: isUsedAsAway
                              ? "rgba(245, 184, 46, 0.16)"
                              : colors.secondary,
                            borderColor: isUsedAsAway
                              ? colors.primary
                              : colors.border,
                            opacity: pressed ? 0.78 : 1,
                          },
                        ]}
                      >
                        <Ionicons
                          name={isUsedAsAway ? "checkmark-circle" : "moon-outline"}
                          size={12}
                          color={
                            isUsedAsAway
                              ? colors.primary
                              : colors.mutedForeground
                          }
                        />
                        <Text
                          style={[
                            styles.useAsAwayText,
                            {
                              color: isUsedAsAway
                                ? colors.primary
                                : colors.mutedForeground,
                            },
                          ]}
                        >
                          {isUsedAsAway ? "Away message" : "Use as away"}
                        </Text>
                      </Pressable>

                      <View style={styles.replyIconActions}>
                        <Pressable
                          onPress={() => startEditQuickReply(reply.id, reply.text)}
                          hitSlop={8}
                          accessibilityRole="button"
                          accessibilityLabel="Edit quick reply"
                          style={styles.replyIconBtn}
                        >
                          <Ionicons
                            name="pencil-outline"
                            size={16}
                            color={colors.mutedForeground}
                          />
                        </Pressable>
                        <Pressable
                          onPress={() => {
                            hapticSelect();
                            removeReply(reply.id);
                          }}
                          hitSlop={8}
                          accessibilityRole="button"
                          accessibilityLabel="Delete quick reply"
                          style={styles.replyIconBtn}
                        >
                          <Ionicons
                            name="trash-outline"
                            size={16}
                            color={colors.destructive}
                          />
                        </Pressable>
                      </View>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCopy: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    fontSize: 19,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 12,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
    marginTop: 6,
  },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  sectionTitle: {
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  sectionMeta: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  activePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: "rgba(245, 184, 46, 0.16)",
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#F5B82E",
  },
  activePillText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  previewFrame: {
    height: 168,
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
    position: "relative",
  },
  previewInner: {
    flex: 1,
    padding: 12,
    justifyContent: "space-between",
  },
  previewDatePill: {
    alignSelf: "center",
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  previewDateText: {
    fontSize: 10.5,
    fontFamily: "Inter_600SemiBold",
  },
  previewIncoming: {
    alignSelf: "flex-start",
    maxWidth: "82%",
    borderRadius: 15,
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 7,
    gap: 2,
  },
  previewOutgoing: {
    alignSelf: "flex-end",
    maxWidth: "82%",
    borderRadius: 15,
    borderBottomRightRadius: 4,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 7,
    gap: 2,
  },
  previewBubbleText: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
    lineHeight: 17,
  },
  previewOutMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 3,
  },
  previewMetaText: {
    fontSize: 10,
    fontFamily: "Inter_400Regular",
    alignSelf: "flex-end",
  },
  fieldLabel: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  themeStrip: {
    gap: 9,
    paddingVertical: 2,
  },
  themeChip: {
    width: 110,
    borderRadius: 14,
    padding: 9,
    alignItems: "center",
    gap: 7,
  },
  swatchCluster: {
    position: "relative",
  },
  swatchBg: {
    width: 56,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
    padding: 5,
    justifyContent: "space-between",
  },
  swatchBubble: {
    width: 30,
    height: 11,
    borderRadius: 5,
    alignSelf: "flex-end",
  },
  swatchAccentDot: {
    width: 16,
    height: 7,
    borderRadius: 3.5,
    alignSelf: "flex-start",
  },
  swatchCheck: {
    position: "absolute",
    top: -4,
    right: -4,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  themeName: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  switchCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  switchTitle: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  switchSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    lineHeight: 16.5,
  },
  awayInputHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  savedBadge: {
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  charCount: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  awayInput: {
    minHeight: 84,
    borderRadius: 13,
    borderWidth: 1.25,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    fontFamily: "Inter_400Regular",
    lineHeight: 19,
  },
  saveAwayBtn: {
    alignSelf: "flex-end",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 999,
  },
  saveAwayBtnText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  presetRow: {
    gap: 8,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  presetChipText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  cooldownWrap: {
    gap: 8,
  },
  cooldownRow: {
    flexDirection: "row",
    gap: 8,
  },
  cooldownPill: {
    flex: 1,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  cooldownText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  addHeaderBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(245, 184, 46, 0.14)",
  },
  addHeaderBtnText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  replyEditor: {
    borderRadius: 13,
    borderWidth: 1.25,
    padding: 10,
    gap: 8,
  },
  replyEditorInput: {
    minHeight: 54,
    fontSize: 13.5,
    fontFamily: "Inter_400Regular",
    lineHeight: 19,
  },
  replyEditorActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: 8,
  },
  replyEditorCancel: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  replyEditorCancelText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  replyEditorSave: {
    paddingHorizontal: 16,
    height: 32,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  replyEditorSaveText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  emptyReplies: {
    paddingVertical: 10,
  },
  emptyRepliesText: {
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    lineHeight: 18,
    textAlign: "center",
  },
  replyRow: {
    paddingVertical: 10,
    gap: 8,
  },
  replyText: {
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
    lineHeight: 19,
  },
  replyFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  useAsAwayPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  useAsAwayText: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  replyIconActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  replyIconBtn: {
    padding: 5,
  },
});
