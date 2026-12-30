import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import * as Haptics from "@/utils/haptics";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import React, { type ComponentRef, useEffect, useRef, useState } from "react";
import {
  Image,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  BlurredSheetModal,
  BlurredSheetSurface,
  useAppBlurTarget,
} from "@/components/BlurredSheet";
import { ChatDatePicker } from "@/components/ChatDatePicker";
import { ChatWallpaper } from "@/components/ChatWallpaper";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useChatColors } from "@/hooks/useChatColors";
import {
  AWAY_REPLY_PRESETS,
  AWAY_RETURN_OPTIONS,
  composeAwayReplyText,
  useAwayReplySettings,
} from "@/utils/chatAwayReply";
import {
  CHAT_TEXT_SIZE_OPTIONS,
  COMFORT_CHAT_THEMES,
  VIBRANT_CHAT_THEMES,
  useChatAppearance,
  type ChatTheme,
  type ChatThemeId,
} from "@/utils/chatThemes";

function OpacitySlider({
  value,
  onChange,
  accent,
  trackColor,
}: {
  value: number;
  onChange: (next: number) => void;
  accent: string;
  trackColor: string;
}) {
  const trackWidthRef = useRef(0);
  const trackPageXRef = useRef(0);
  const trackRef = useRef<ComponentRef<typeof View>>(null);

  const emitFromPageX = (pageX: number) => {
    const width = trackWidthRef.current;
    if (width <= 0) return;
    const ratio = (pageX - trackPageXRef.current) / width;
    const clamped = Math.max(0, Math.min(1, Math.round(ratio * 100) / 100));
    onChange(clamped);
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (evt) => {
        const pageX = evt.nativeEvent.pageX;
        trackRef.current?.measureInWindow((x, _y, w) => {
          trackPageXRef.current = x;
          if (w > 0) trackWidthRef.current = w;
          emitFromPageX(pageX);
        });
      },
      onPanResponderMove: (evt) => {
        emitFromPageX(evt.nativeEvent.pageX);
      },
    }),
  ).current;

  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);

  return (
    <View
      ref={trackRef}
      onLayout={(e) => {
        trackWidthRef.current = e.nativeEvent.layout.width;
      }}
      accessibilityRole="adjustable"
      accessibilityLabel={`Wallpaper opacity ${pct} percent`}
      accessibilityValue={{ min: 0, max: 100, now: pct }}
      style={styles.sliderTouchArea}
      {...panResponder.panHandlers}
    >
      <View style={[styles.sliderTrack, { backgroundColor: trackColor }]}>
        <View
          style={[
            styles.sliderFill,
            {
              backgroundColor: accent,
              width: `${pct}%`,
            },
          ]}
        />
      </View>
      <View
        pointerEvents="none"
        style={[
          styles.sliderThumb,
          {
            left: `${pct}%`,
            backgroundColor: accent,
          },
        ]}
      />
    </View>
  );
}

export type ChatSettingsSection = "menu" | "appearance" | "away";

const MAX_AWAY_LENGTH = 500;

export function ChatSettingsModal({
  visible,
  initialSection = "menu",
  onClose,
}: {
  visible: boolean;
  initialSection?: ChatSettingsSection;
  onClose: () => void;
}) {
  const colors = useChatColors();
  const insets = useAppSafeAreaInsets();
  const blurTarget = useAppBlurTarget();

  const {
    appearance,
    theme,
    textMetrics,
    setThemeId,
    setShowWallpaperPattern,
    setTextSize,
    setCustomWallpaper,
    setWallpaperOpacity,
  } = useChatAppearance();
  const { settings: away, composedMessage, update: updateAway } =
    useAwayReplySettings();

  const [section, setSection] = useState<ChatSettingsSection>(initialSection);
  const [awayDraft, setAwayDraft] = useState(away.message);
  const [phoneDraft, setPhoneDraft] = useState(away.emergencyPhone);
  const [awaySavedNotice, setAwaySavedNotice] = useState(false);

  const wasVisibleRef = useRef(false);
  useEffect(() => {
    if (visible && !wasVisibleRef.current) {
      setSection(initialSection);
      setAwayDraft(away.message);
      setPhoneDraft(away.emergencyPhone);
      setAwaySavedNotice(false);
    }
    wasVisibleRef.current = visible;
  }, [visible, initialSection, away.message, away.emergencyPhone]);

  const hapticSelect = () => {
    if (Platform.OS !== "web") {
      void Haptics.selectionAsync().catch(() => {});
    }
  };

  const awayDirty =
    (awayDraft.trim() !== away.message.trim() && awayDraft.trim().length > 0) ||
    phoneDraft.trim() !== away.emergencyPhone.trim();

  const livePreviewReply = composeAwayReplyText({
    ...away,
    message: awayDraft.trim() || away.message,
    emergencyPhone: phoneDraft.trim(),
  });

  const handleSaveAwayMessage = () => {
    const trimmed = awayDraft.trim();
    if (!trimmed) return;
    hapticSelect();
    updateAway({ message: trimmed, emergencyPhone: phoneDraft.trim() });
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

  const handlePickWallpaperPhoto = async () => {
    hapticSelect();
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: false,
        quality: 0.85,
      });
      if (!result.canceled && result.assets?.[0]?.uri) {
        setCustomWallpaper(result.assets[0].uri);
        if ((appearance.wallpaperOpacity ?? 0.08) < 0.25) {
          setWallpaperOpacity(0.48);
        }
      }
    } catch {
      // Picker cancelled or permission denied.
    }
  };

  const headerTitle =
    section === "appearance"
      ? "Chat Appearance"
      : section === "away"
        ? "Away Message"
        : "Chat Settings";

  const flushAwayDrafts = () => {
    const trimmedMsg = awayDraft.trim();
    const trimmedPhone = phoneDraft.trim();
    const msgChanged = trimmedMsg.length > 0 && trimmedMsg !== away.message.trim();
    const phoneChanged = trimmedPhone !== away.emergencyPhone.trim();
    if (msgChanged || phoneChanged) {
      updateAway({
        ...(msgChanged ? { message: trimmedMsg } : {}),
        ...(phoneChanged ? { emergencyPhone: trimmedPhone } : {}),
      });
    }
  };

  const handleClose = () => {
    flushAwayDrafts();
    onClose();
  };

  const handleBackOrClose = () => {
    flushAwayDrafts();
    if (section !== "menu") {
      hapticSelect();
      setSection("menu");
    } else {
      onClose();
    }
  };

  return (
    <BlurredSheetModal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleBackOrClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior="padding"
        automaticOffset={Platform.OS !== "web"}
      >
        {Platform.OS === "ios" ? (
          <BlurView
            intensity={28}
            tint="dark"
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
        ) : Platform.OS === "android" && blurTarget ? (
          <BlurView
            intensity={26}
            blurTarget={blurTarget}
            blurMethod="dimezisBlurViewSdk31Plus"
            blurReductionFactor={4}
            tint="dark"
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
        ) : null}
        <Pressable
          style={[StyleSheet.absoluteFill, styles.backdropScrim]}
          onPress={handleClose}
          accessibilityLabel="Close chat settings"
        />

        <BlurredSheetSurface
          style={[
            styles.sheet,
            {
              paddingBottom: Math.max(insets.bottom, 16) + 8,
            },
          ]}
        >
          <View
            style={[
              styles.handle,
              { backgroundColor: "rgba(255, 255, 255, 0.22)" },
            ]}
          />

          {/* Header */}
          <View style={styles.header}>
            {section !== "menu" ? (
              <Pressable
                onPress={() => {
                  flushAwayDrafts();
                  hapticSelect();
                  setSection("menu");
                }}
                accessibilityRole="button"
                accessibilityLabel="Back to chat settings"
                hitSlop={8}
                style={({ pressed }) => [
                  styles.iconCircle,
                  {
                    backgroundColor: colors.secondary,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                <Ionicons
                  name="chevron-back"
                  size={18}
                  color={colors.foreground}
                />
              </Pressable>
            ) : null}
            <Text style={[styles.headerTitle, { color: colors.foreground }]}>
              {headerTitle}
            </Text>
            <Pressable
              onPress={handleClose}
              accessibilityRole="button"
              accessibilityLabel="Close chat settings"
              hitSlop={8}
              style={({ pressed }) => [
                styles.iconCircle,
                {
                  backgroundColor: colors.secondary,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <Ionicons name="close" size={18} color={colors.foreground} />
            </Pressable>
          </View>

          {/* ================= MENU CHOOSER (Appearance vs Away Message) ================= */}
          {section === "menu" ? (
            <View style={styles.menuList}>
              <Text
                style={[styles.menuHint, { color: colors.mutedForeground }]}
              >
                Chat preferences
              </Text>

              <Pressable
                onPress={() => {
                  hapticSelect();
                  setSection("appearance");
                }}
                accessibilityRole="button"
                accessibilityLabel="Chat Appearance"
                style={({ pressed }) => [
                  styles.menuRow,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    opacity: pressed ? 0.82 : 1,
                    transform: [{ scale: pressed ? 0.99 : 1 }],
                  },
                ]}
              >
                <View style={styles.menuIconWrap}>
                  <Ionicons
                    name="color-palette-outline"
                    size={24}
                    color={colors.primary}
                  />
                </View>
                <View style={styles.menuCopy}>
                  <Text
                    style={[styles.menuTitle, { color: colors.foreground }]}
                  >
                    Chat Appearance
                  </Text>
                  <Text
                    style={[styles.menuSub, { color: colors.mutedForeground }]}
                  >
                    Themes & wallpaper
                  </Text>
                </View>
              </Pressable>

              <Pressable
                onPress={() => {
                  hapticSelect();
                  setSection("away");
                }}
                accessibilityRole="button"
                accessibilityLabel="Away Message"
                style={({ pressed }) => [
                  styles.menuRow,
                  {
                    backgroundColor: colors.card,
                    borderColor: away.enabled
                      ? "rgba(10, 132, 255, 0.35)"
                      : colors.border,
                    opacity: pressed ? 0.82 : 1,
                    transform: [{ scale: pressed ? 0.99 : 1 }],
                  },
                ]}
              >
                <View style={styles.menuIconWrap}>
                  <Ionicons
                    name="moon-outline"
                    size={23}
                    color={colors.primary}
                  />
                </View>
                <View style={styles.menuCopy}>
                  <View style={styles.menuTitleRow}>
                    <Text
                      style={[styles.menuTitle, { color: colors.foreground }]}
                    >
                      Away Message
                    </Text>
                    <View
                      style={[
                        styles.statusChip,
                        !away.enabled && {
                          backgroundColor: "rgba(255, 255, 255, 0.08)",
                        },
                      ]}
                    >
                      {away.enabled ? <View style={styles.activeDot} /> : null}
                      <Text
                        style={[
                          styles.statusChipText,
                          {
                            color: away.enabled
                              ? colors.primary
                              : colors.mutedForeground,
                          },
                        ]}
                      >
                        {away.enabled ? "Active" : "Off"}
                      </Text>
                    </View>
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[styles.menuSub, { color: colors.mutedForeground }]}
                  >
                    {away.enabled ? composedMessage : "Auto-reply when away"}
                  </Text>
                </View>
              </Pressable>
            </View>
          ) : section === "appearance" ? (
            /* ================= APPEARANCE VIEW ================= */
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.sectionScroll}
            >
              {/* Live Mini Chat Preview */}
              <View
                style={[styles.previewFrame, { borderColor: colors.border }]}
              >
                <ChatWallpaper
                  theme={theme}
                  showPattern={appearance.showWallpaperPattern}
                  customWallpaperUri={appearance.customWallpaperUri}
                  wallpaperDim={appearance.wallpaperDim}
                  wallpaperOpacity={appearance.wallpaperOpacity}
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
                        {
                          color: theme.incomingText,
                          fontSize: textMetrics.previewFontSize,
                          lineHeight: Math.round(textMetrics.previewFontSize * 1.35),
                        },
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
                        {
                          color: theme.outgoingText,
                          fontSize: textMetrics.previewFontSize,
                          lineHeight: Math.round(textMetrics.previewFontSize * 1.35),
                        },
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

              {/* Group 1: Eye Comfort (Calm, low-glare & high-legibility) */}
              <View style={styles.themeGroupHeader}>
                <Ionicons name="eye-outline" size={14} color={colors.primary} />
                <Text
                  style={[styles.fieldLabel, { color: colors.foreground }]}
                >
                  Eye Comfort
                </Text>
                <Text
                  style={[
                    styles.themeGroupSub,
                    { color: colors.mutedForeground },
                  ]}
                >
                  Low glare
                </Text>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.themeStrip}
              >
                {COMFORT_CHAT_THEMES.map((item: ChatTheme) => {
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
                            ? "rgba(10, 132, 255, 0.12)"
                            : colors.card,
                          borderColor: selected
                            ? colors.primary
                            : colors.border,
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
                            color: selected
                              ? colors.primary
                              : colors.foreground,
                          },
                        ]}
                      >
                        {item.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {/* Group 2: Gradients (Expressive & Vibrant) */}
              <View style={styles.themeGroupHeader}>
                <Ionicons
                  name="sparkles-outline"
                  size={14}
                  color={colors.primary}
                />
                <Text
                  style={[styles.fieldLabel, { color: colors.foreground }]}
                >
                  Gradients
                </Text>
                <Text
                  style={[
                    styles.themeGroupSub,
                    { color: colors.mutedForeground },
                  ]}
                >
                  Vibrant glow
                </Text>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.themeStrip}
              >
                {VIBRANT_CHAT_THEMES.map((item: ChatTheme) => {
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
                            ? "rgba(10, 132, 255, 0.12)"
                            : colors.card,
                          borderColor: selected
                            ? colors.primary
                            : colors.border,
                          borderWidth: selected ? 1.5 : 1,
                          opacity: pressed ? 0.82 : 1,
                        },
                      ]}
                    >
                      <View style={styles.swatchCluster}>
                        <LinearGradient
                          colors={[
                            item.previewSwatches[0],
                            item.previewSwatches[1],
                          ]}
                          start={{ x: 0, y: 0 }}
                          end={{ x: 1, y: 1 }}
                          style={styles.swatchBg}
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
                        </LinearGradient>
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
                            color: selected
                              ? colors.primary
                              : colors.foreground,
                          },
                        ]}
                      >
                        {item.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {/* Text Size & Wallpaper Controls */}
              <View
                style={[
                  styles.inlineCard,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <View style={styles.cooldownWrap}>
                  <Text
                    style={[styles.switchTitle, { color: colors.foreground }]}
                  >
                    Text size
                  </Text>
                  <View style={styles.textSizeRow}>
                    {CHAT_TEXT_SIZE_OPTIONS.map((opt) => {
                      const active = appearance.textSize === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          onPress={() => {
                            hapticSelect();
                            setTextSize(opt.id);
                          }}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active }}
                          style={({ pressed }) => [
                            styles.textSizePill,
                            {
                              backgroundColor: active
                                ? colors.primary
                                : colors.secondary,
                              borderColor: active
                                ? colors.primary
                                : colors.border,
                              opacity: pressed ? 0.8 : 1,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.textSizeLabel,
                              {
                                color: active
                                  ? colors.primaryForeground
                                  : colors.foreground,
                              },
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View
                  style={[styles.divider, { backgroundColor: colors.border }]}
                />

                {/* Custom Photo Wallpaper */}
                <View style={styles.cooldownWrap}>
                  <View style={styles.wallpaperHeaderRow}>
                    <View style={styles.switchCopy}>
                      <Text
                        style={[styles.switchTitle, { color: colors.foreground }]}
                      >
                        Custom wallpaper
                      </Text>
                      <Text
                        style={[
                          styles.switchSub,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        {appearance.customWallpaperUri
                          ? "Using your own photo"
                          : "Set a photo from your gallery"}
                      </Text>
                    </View>
                    {appearance.customWallpaperUri ? (
                      <View style={styles.wallpaperBtnGroup}>
                        <Pressable
                          onPress={() => void handlePickWallpaperPhoto()}
                          accessibilityRole="button"
                          accessibilityLabel="Change wallpaper photo"
                          style={({ pressed }) => [
                            styles.wallpaperActionPill,
                            {
                              backgroundColor: colors.secondary,
                              borderColor: colors.border,
                              opacity: pressed ? 0.78 : 1,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.wallpaperActionText,
                              { color: colors.foreground },
                            ]}
                          >
                            Change
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => {
                            hapticSelect();
                            setCustomWallpaper(null);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel="Remove custom wallpaper"
                          style={({ pressed }) => [
                            styles.wallpaperActionPill,
                            {
                              backgroundColor: "rgba(239, 68, 68, 0.14)",
                              borderColor: "rgba(239, 68, 68, 0.30)",
                              opacity: pressed ? 0.78 : 1,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.wallpaperActionText,
                              { color: "#F87171" },
                            ]}
                          >
                            Remove
                          </Text>
                        </Pressable>
                      </View>
                    ) : (
                      <Pressable
                        onPress={() => void handlePickWallpaperPhoto()}
                        accessibilityRole="button"
                        accessibilityLabel="Choose wallpaper photo from gallery"
                        style={({ pressed }) => [
                          styles.choosePhotoBtn,
                          {
                            backgroundColor: colors.primary,
                            opacity: pressed ? 0.85 : 1,
                          },
                        ]}
                      >
                        <Ionicons
                          name="image-outline"
                          size={15}
                          color={colors.primaryForeground}
                        />
                        <Text
                          style={[
                            styles.choosePhotoText,
                            { color: colors.primaryForeground },
                          ]}
                        >
                          Choose
                        </Text>
                      </Pressable>
                    )}
                  </View>

                  {appearance.customWallpaperUri ? (
                    <View style={styles.dimControlsWrap}>
                      <Image
                        source={{ uri: appearance.customWallpaperUri }}
                        style={[
                          styles.wallpaperThumb,
                          { borderColor: colors.border },
                        ]}
                        resizeMode="cover"
                      />
                      <Text
                        style={[
                          styles.switchSub,
                          { color: colors.mutedForeground, flex: 1 },
                        ]}
                      >
                        Adjust opacity below so messages stay crisp over your photo.
                      </Text>
                    </View>
                  ) : null}
                </View>

                <View
                  style={[styles.divider, { backgroundColor: colors.border }]}
                />

                {/* Unified Wallpaper Opacity Slider (works for both themes & custom photo) */}
                <View style={styles.cooldownWrap}>
                  <View style={styles.opacityHeaderRow}>
                    <Text
                      style={[styles.switchTitle, { color: colors.foreground }]}
                    >
                      Wallpaper opacity
                    </Text>
                    <Text
                      style={[styles.opacityPctText, { color: colors.primary }]}
                    >
                      {Math.round(appearance.wallpaperOpacity * 100)}%
                    </Text>
                  </View>
                  <OpacitySlider
                    value={appearance.wallpaperOpacity}
                    onChange={setWallpaperOpacity}
                    accent={colors.primary}
                    trackColor={colors.secondary}
                  />
                </View>

                {!appearance.customWallpaperUri ? (
                  <>
                    <View
                      style={[
                        styles.divider,
                        { backgroundColor: colors.border },
                      ]}
                    />

                    <View style={styles.switchRow}>
                      <View style={styles.switchCopy}>
                        <Text
                          style={[
                            styles.switchTitle,
                            { color: colors.foreground },
                          ]}
                        >
                          Wallpaper pattern
                        </Text>
                        <Text
                          style={[
                            styles.switchSub,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          Subtle chat background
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
                          true: "rgba(10, 132, 255, 0.45)",
                        }}
                        thumbColor={
                          appearance.showWallpaperPattern
                            ? colors.primary
                            : "#9CA3AF"
                        }
                      />
                    </View>
                  </>
                ) : null}
              </View>
            </ScrollView>
          ) : (
            /* ================= AWAY MESSAGE & QUICK REPLIES VIEW ================= */
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.sectionScroll}
            >
              {/* Live Auto-Reply Preview */}
              <View
                style={[styles.awayPreviewBox, { borderColor: colors.border }]}
              >
                <ChatWallpaper
                  theme={theme}
                  showPattern={appearance.showWallpaperPattern}
                  customWallpaperUri={appearance.customWallpaperUri}
                  wallpaperDim={appearance.wallpaperDim}
                  wallpaperOpacity={appearance.wallpaperOpacity}
                />
                <View style={styles.awayPreviewInner}>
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
                      Hi
                    </Text>
                  </LinearGradient>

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
                        styles.autoReplyTag,
                        { color: theme.outgoingReceipt },
                      ]}
                    >
                      Away auto-reply
                    </Text>
                    <Text
                      style={[
                        styles.previewBubbleText,
                        { color: theme.outgoingText },
                      ]}
                    >
                      {livePreviewReply}
                    </Text>
                    <View style={styles.previewOutMetaRow}>
                      <Text
                        style={[
                          styles.previewMetaText,
                          { color: theme.outgoingMeta },
                        ]}
                      >
                        Just now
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

              <View
                style={[
                  styles.inlineCard,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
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
                      updateAway({
                        enabled: next,
                        ...(awayDraft.trim() ? { message: awayDraft.trim() } : {}),
                        emergencyPhone: phoneDraft.trim(),
                      });
                    }}
                    trackColor={{
                      false: "rgba(255, 255, 255, 0.14)",
                      true: "rgba(10, 132, 255, 0.45)",
                    }}
                    thumbColor={away.enabled ? colors.primary : "#9CA3AF"}
                  />
                </View>

                <View
                  style={[styles.divider, { backgroundColor: colors.border }]}
                />

                <View style={styles.awayInputHeader}>
                  <Text
                    style={[
                      styles.fieldLabel,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    Away message
                  </Text>
                  {awaySavedNotice ? (
                    <Text
                      style={[styles.savedBadge, { color: colors.primary }]}
                    >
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
                  placeholder="Write your away message…"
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
                              ? "rgba(10, 132, 255, 0.16)"
                              : colors.secondary,
                            borderColor: isCurrent
                              ? colors.primary
                              : colors.border,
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

                {/* Back in… ETA selector */}
                <View style={styles.cooldownWrap}>
                  <Text
                    style={[
                      styles.fieldLabel,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    Back in
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.presetRow}
                  >
                    {AWAY_RETURN_OPTIONS.map((opt) => {
                      const active = away.returnEta === opt.id;
                      return (
                        <Pressable
                          key={opt.id || "none"}
                          onPress={() => {
                            hapticSelect();
                            updateAway({ returnEta: opt.id });
                          }}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active }}
                          style={({ pressed }) => [
                            styles.etaChip,
                            {
                              backgroundColor: active
                                ? colors.primary
                                : colors.secondary,
                              borderColor: active
                                ? colors.primary
                                : colors.border,
                              opacity: pressed ? 0.8 : 1,
                            },
                          ]}
                        >
                          <View style={styles.etaChipInner}>
                            {opt.id === "date" ? (
                              <Ionicons
                                name="calendar-outline"
                                size={13}
                                color={
                                  active
                                    ? colors.primaryForeground
                                    : colors.primary
                                }
                              />
                            ) : null}
                            <Text
                              style={[
                                styles.etaChipText,
                                {
                                  color: active
                                    ? colors.primaryForeground
                                    : colors.foreground,
                                },
                              ]}
                            >
                              {opt.label}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                  {away.returnEta === "date" ? (
                    <View style={styles.datePickerWrap}>
                      <ChatDatePicker
                        value={away.returnDate}
                        onChange={(iso) => {
                          updateAway({ returnEta: "date", returnDate: iso });
                        }}
                        showQuickChips
                        compact
                      />
                    </View>
                  ) : null}
                </View>

                {/* Optional Emergency Phone Number */}
                <View style={styles.cooldownWrap}>
                  <Text
                    style={[
                      styles.fieldLabel,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    Emergency phone (optional)
                  </Text>
                  <View
                    style={[
                      styles.phoneInputWrap,
                      {
                        backgroundColor: colors.background,
                        borderColor:
                          phoneDraft.trim() !== away.emergencyPhone.trim()
                            ? colors.primary
                            : colors.border,
                      },
                    ]}
                  >
                    <Ionicons
                      name="call-outline"
                      size={16}
                      color={colors.primary}
                    />
                    <TextInput
                      value={phoneDraft}
                      onChangeText={(val) =>
                        setPhoneDraft(val.replace(/[^\d+ ]/g, "").slice(0, 16))
                      }
                      onBlur={() => {
                        if (phoneDraft.trim() !== away.emergencyPhone.trim()) {
                          updateAway({ emergencyPhone: phoneDraft.trim() });
                        }
                      }}
                      keyboardType="phone-pad"
                      placeholder="e.g. 0781234567"
                      placeholderTextColor="rgba(161, 161, 170, 0.50)"
                      style={[styles.phoneInput, { color: colors.foreground }]}
                    />
                    {phoneDraft.length > 0 ? (
                      <Pressable
                        onPress={() => {
                          setPhoneDraft("");
                          updateAway({ emergencyPhone: "" });
                        }}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel="Clear emergency phone"
                      >
                        <Ionicons
                          name="close-circle"
                          size={16}
                          color={colors.mutedForeground}
                        />
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              </View>
            </ScrollView>
          )}
        </BlurredSheetSurface>
      </KeyboardAvoidingView>
    </BlurredSheetModal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdropScrim: {
    backgroundColor: "rgba(6, 6, 10, 0.70)",
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 10,
    paddingHorizontal: 18,
    maxHeight: "86%",
    overflow: "hidden",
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
    alignItems: "center",
    gap: 10,
    marginBottom: 14,
  },
  iconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    flex: 1,
    fontSize: 19,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  menuList: {
    gap: 11,
    paddingBottom: 8,
  },
  menuHint: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginBottom: 2,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  menuIconWrap: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  menuCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  menuTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  menuTitle: {
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  menuSub: {
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    lineHeight: 17,
  },
  statusChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
    backgroundColor: "rgba(10, 132, 255, 0.14)",
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#0A84FF",
  },
  statusChipText: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  sectionScroll: {
    gap: 12,
    paddingBottom: 14,
  },
  previewFrame: {
    height: 162,
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
    position: "relative",
  },
  awayPreviewBox: {
    minHeight: 132,
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
    position: "relative",
  },
  awayPreviewInner: {
    padding: 12,
    gap: 8,
  },
  autoReplyTag: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    marginBottom: 1,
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
  themeGroupHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
  },
  themeGroupSub: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    marginLeft: "auto",
  },
  textSizeRow: {
    flexDirection: "row",
    gap: 8,
  },
  textSizePill: {
    flex: 1,
    height: 36,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  textSizeLabel: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  wallpaperHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  wallpaperBtnGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  wallpaperActionPill: {
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  wallpaperActionText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  choosePhotoBtn: {
    height: 34,
    paddingHorizontal: 13,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  choosePhotoText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  dimControlsWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    marginTop: 4,
  },
  wallpaperThumb: {
    width: 48,
    height: 58,
    borderRadius: 10,
    borderWidth: 1,
  },
  opacityHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  opacityPctText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  sliderTouchArea: {
    height: 32,
    justifyContent: "center",
    position: "relative",
    marginHorizontal: 8,
  },
  sliderTrack: {
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
  },
  sliderFill: {
    height: "100%",
    borderRadius: 3,
  },
  sliderThumb: {
    position: "absolute",
    width: 20,
    height: 20,
    borderRadius: 10,
    marginLeft: -10,
    borderWidth: 2,
    borderColor: "#FFFFFF",
    shadowColor: "#000000",
    shadowOpacity: 0.35,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  themeStrip: {
    gap: 9,
    paddingVertical: 2,
  },
  themeChip: {
    width: 108,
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
  inlineCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 13,
    gap: 11,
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
    minHeight: 80,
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
  etaChip: {
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  etaChipText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  etaChipInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  datePickerWrap: {
    marginTop: 4,
  },
  phoneInputWrap: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1.25,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  phoneInput: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  cooldownWrap: {
    gap: 7,
  },
});
