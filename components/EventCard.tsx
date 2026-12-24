import { useRequireAccount } from "@/context/AccountPromptContext";
import { formatEventLocation, getEventTiming } from "@/constants/eventPresentation";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "@/utils/haptics";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  ImageBackground,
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
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { useAuth } from "@/context/AuthContext";
import { useChat } from "@/context/ChatContext";
import { useFindLoveChatOptional } from "@/context/FindLoveChatContext";
import { useFindLoveDemoOptional } from "@/context/FindLoveDemoContext";
import { BlurredSheetBackdrop, BlurredSheetModal } from "@/components/BlurredSheet";
import { useTheme } from "@/context/ThemeContext";
import { useColors } from "@/hooks/useColors";
import type { Event } from "@/constants/events";
import { shareEvent } from "@/utils/shareEvent";
import { getEventImage } from "@/constants/eventImages";
import { useAnalytics } from "@/context/AnalyticsContext";
import type { AnalyticsSource } from "@/services/analyticsService";
import { EventInteractions } from "@/components/EventInteractions";
import {
  EventisImpressionsIcon,
  EventisSaveIcon,
  EventisShareIcon,
} from "@/components/icons/EventisActionIcons";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

let lastOpenedEventId: string | null = null;
let lastOpenedEventAt = 0;

function formatOrganizerHandle(name: string): string {
  const cleaned = (name || "")
    .trim()
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9._]+/g, "");
  return `@${cleaned || "eventis"}`;
}

function parseCountdownTargetMs(date: string, time: string): number | null {
  const trimmedDate = (date || "").trim();
  if (!trimmedDate) return null;
  const match = (time || "").trim().match(/^(\d{1,2}):(\d{2})/);
  const hhmm = match ? `${match[1].padStart(2, "0")}:${match[2]}` : "00:00";
  const parsed = new Date(`${trimmedDate}T${hhmm}:00`);
  if (!Number.isNaN(parsed.getTime())) return parsed.getTime();
  const fallback = new Date(trimmedDate);
  return Number.isNaN(fallback.getTime()) ? null : fallback.getTime();
}

function computeCountdownParts(targetMs: number | null, nowMs: number) {
  if (targetMs === null) return null;
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) return null;
  const totalMinutes = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  return {
    days: String(days).padStart(2, "0"),
    hours: String(hours).padStart(2, "0"),
    mins: String(mins).padStart(2, "0"),
  };
}

interface EventCardProps {
  event: Event;
  variant?: "featured" | "standard" | "compact" | "feed";
  // Feed posts span the screen; the details line up with the page padding.
  inset?: number;
  source?: AnalyticsSource;
  onMediaReady?: (id: string, ready?: boolean) => void;
  onTrackingBlocked?: (blocked: boolean) => void;
}

export function EventCard({ event, variant = "standard", inset = 20, source = "home", onMediaReady, onTrackingBlocked }: EventCardProps) {
  const { records, trackEvent } = useAnalytics();
  const colors = useColors();
  const { scheme } = useTheme();
  const router = useRouter();
  const { user, toggleSaveEvent } = useAuth();
  const requireAccount = useRequireAccount();
  const scale = useSharedValue(1);
  const isSaved = user?.savedEvents.includes(event.id) ?? false;
  const [saveCount, setSaveCount] = useState(event.savesCount ?? 0);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [mediaAspectRatio, setMediaAspectRatio] = useState(0.8);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const saving = useRef(false);
  const resolvedOrganizerAvatar = useMemo(() => {
    const direct = event.organizerAvatarUrl?.trim();
    if (direct) return direct;
    if (user && event.ownerId && event.ownerId === user.id) {
      return user.organisation?.logoUrl || user.avatarUrl || undefined;
    }
    return undefined;
  }, [event.organizerAvatarUrl, event.ownerId, user]);
  useEffect(() => {
    setAvatarFailed(false);
  }, [resolvedOrganizerAvatar]);
  useEffect(() => {
    setMediaAspectRatio(0.8);
  }, [event.image]);
  useEffect(() => {
    if (variant !== "feed" && variant !== "standard") return;
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    if (typeof (timer as any)?.unref === "function") (timer as any).unref();
    return () => clearInterval(timer);
  }, [variant]);
  const postSurface = "#151519";
  const postDividerColor = "rgba(255, 255, 255, 0.10)";

  const countdownTargetMs = useMemo(
    () => parseCountdownTargetMs(event.date, event.time),
    [event.date, event.time],
  );
  const countdown = useMemo(
    () => computeCountdownParts(countdownTargetMs, nowMs),
    [countdownTargetMs, nowMs],
  );
  const eventTiming = useMemo(
    () => getEventTiming(event, new Date(nowMs)),
    [event, nowMs],
  );

  const formattedPrice = useMemo(() => {
    if (!event.isPaid || !event.price || event.price <= 0) return "Free";
    const cur = (event.currency || "RWF").toUpperCase();
    const formatted = Number(event.price).toLocaleString();
    if (cur === "USD" || cur === "$") return `$${formatted}`;
    return `${cur} ${formatted}`;
  }, [event.isPaid, event.price, event.currency]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      {
        scale:
          variant === "feed" || variant === "standard"
            ? 1
            : scale.value,
      },
    ],
  }));

  const handlePressIn = useCallback(() => {
    scale.value = withSpring(0.97, { damping: 15, stiffness: 300 });
  }, [scale]);

  const handlePressOut = useCallback(() => {
    scale.value = withSpring(1, { damping: 15, stiffness: 300 });
  }, [scale]);

  const [doubleTapLikeSignal, setDoubleTapLikeSignal] = useState(0);
  const lastTapRef = useRef(0);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handlePress = useCallback(() => {
    if (singleTapTimerRef.current) {
      clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }
    const now = Date.now();
    if (lastOpenedEventId === event.id && now - lastOpenedEventAt < 800) {
      return;
    }
    lastOpenedEventId = event.id;
    lastOpenedEventAt = now;
    router.push({ pathname: "/event/[id]", params: { id: event.id, source } });
  }, [router, event.id, source]);

  const heartScale = useSharedValue(0);
  const heartOpacity = useSharedValue(0);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    };
  }, []);

  const heartBurstStyle = useAnimatedStyle(() => ({
    opacity: heartOpacity.value,
    transform: [{ scale: heartScale.value }],
  }));

  const triggerDoubleTapLike = useCallback(() => {
    if (Platform.OS !== "web") {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
    heartScale.value = 0.4;
    heartOpacity.value = 1;
    heartScale.value = withSequence(
      withSpring(1.15, { damping: 10, stiffness: 260 }),
      withTiming(1, { duration: 120 }),
      withDelay(280, withTiming(0.85, { duration: 220 })),
    );
    heartOpacity.value = withSequence(
      withTiming(1, { duration: 80 }),
      withDelay(380, withTiming(0, { duration: 240 })),
    );
    setDoubleTapLikeSignal((n) => n + 1);
  }, [heartOpacity, heartScale]);

  const handleCardTap = useCallback(() => {
    const now = Date.now();
    if (now - lastTapRef.current < 260) {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapRef.current = 0;
      triggerDoubleTapLike();
      return;
    }
    lastTapRef.current = now;
    if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    singleTapTimerRef.current = setTimeout(() => {
      singleTapTimerRef.current = null;
      handlePress();
    }, 240);
  }, [handlePress, triggerDoubleTapLike]);

  const handleSave = useCallback(
    async (e: any) => {
      e.stopPropagation();
      if (!requireAccount("save")) return;
      if (saving.current) return;
      saving.current = true;
      try {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        if (await toggleSaveEvent(event.id)) {
          setSaveCount((count) => Math.max(0, count + (isSaved ? -1 : 1)));
          trackEvent(event, isSaved ? "unsave" : "save", source);
        }
      } finally { saving.current = false; }
    },
    [toggleSaveEvent, event, isSaved, source, trackEvent, requireAccount]
  );

  const [showShareModal, setShowShareModal] = useState(false);
  const [showOptionsModal, setShowOptionsModal] = useState(false);
  const [showInsightsModal, setShowInsightsModal] = useState(false);
  const [reportState, setReportState] = useState<"idle" | "reported">("idle");
  const [hidden, setHidden] = useState(false);
  const [sentChatIds, setSentChatIds] = useState<Record<string, boolean>>({});
  const [copyFeedback, setCopyFeedback] = useState(false);
  const [sendingAll, setSendingAll] = useState(false);
  const [shareError, setShareError] = useState("");
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const captionCanExpand = event.description.trim().length > 110;

  const localActivity = records.filter((record) => record.entityType === "event" && record.entityId === event.id);
  const localViewCount = localActivity.filter((record) => record.type === "detail_view").length;
  // API-backed events carry the server's qualified view total, so the count is the
  // same on every device. Mock/demo events have no server total and fall back to
  // detail opens measured on this device.
  const viewsCount = event.ownerId
    ? Math.max(event.viewCount ?? 0, localViewCount)
    : localViewCount;
  const shareCount = localActivity.filter((record) => record.type === "share").length;
  const savesCount = localActivity.filter((record) => record.type === "save").length;
  useEffect(() => {
    setSaveCount(event.savesCount ?? 0);
  }, [event.savesCount]);
  const reached = new Set(localActivity.filter((record) => record.type === "feed_view").map((record) => record.viewerId));
  const engaged = new Set(localActivity.filter((record) => ["share", "save", "link_copy"].includes(record.type) && reached.has(record.viewerId)).map((record) => record.viewerId));
  const overlayOpen = showShareModal || showOptionsModal || showInsightsModal;
  useEffect(() => {
    if (!overlayOpen) return;
    onTrackingBlocked?.(true);
    return () => onTrackingBlocked?.(false);
  }, [overlayOpen, onTrackingBlocked]);
  useEffect(() => {
    if (hidden) onMediaReady?.(event.id, false);
    return () => onMediaReady?.(event.id, false);
  }, [hidden, event.id, onMediaReady]);

  const handleShare = useCallback((e?: any) => {
    e?.stopPropagation?.();
    if (!requireAccount("share")) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setShowShareModal(true);
  }, [requireAccount]);

  const handleReport = useCallback(() => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    setReportState("reported");
    setTimeout(() => {
      setShowOptionsModal(false);
      setReportState("idle");
    }, 1600);
  }, []);

  const handleGoToPost = useCallback(() => {
    setShowOptionsModal(false);
    handlePress();
  }, [handlePress]);

  const handleOptionsSave = useCallback(
    (e: any) => {
      handleSave(e);
    },
    [handleSave]
  );

  const handleOptionsShare = useCallback(() => {
    if (!requireAccount("share")) return;
    setShowOptionsModal(false);
    setTimeout(() => {
      setShowShareModal(true);
    }, 200);
  }, [requireAccount]);

  const handleCopyLink = useCallback(async () => {
    if (!requireAccount("share")) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await Clipboard.setStringAsync(`https://eventis.app/event/${event.id}`);
    trackEvent(event, "link_copy", source);
    setCopyFeedback(true);
    setTimeout(() => setCopyFeedback(false), 2000);
  }, [event, source, trackEvent, requireAccount]);

  const handleOptionsCopyLink = useCallback(async () => {
    await handleCopyLink();
    setTimeout(() => {
      setShowOptionsModal(false);
    }, 900);
  }, [handleCopyLink]);

  const handleHidePost = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setShowOptionsModal(false);
    setHidden(true);
  }, []);

  const shareModal = showShareModal ? (
    <EventShareSheet event={event} source={source} onClose={() => setShowShareModal(false)}
      handleCopyLink={handleCopyLink} copyFeedback={copyFeedback}
      sentChatIds={sentChatIds} setSentChatIds={setSentChatIds} />
  ) : null;

  const optionsModal = showOptionsModal && (
    <BlurredSheetModal
      visible={showOptionsModal}
      transparent
      animationType="slide"
      onRequestClose={() => setShowOptionsModal(false)}
    >
      <Pressable
        style={styles.optionsOverlay}
        onPress={() => setShowOptionsModal(false)}
      >
        <Pressable
          style={[
            styles.optionsCard,
            {
              backgroundColor: "transparent",
              borderColor:
                scheme === "dark"
                  ? "rgba(255, 255, 255, 0.18)"
                  : "rgba(255, 255, 255, 0.85)",
            },
          ]}
        >
          <BlurredSheetBackdrop />
          <View
            style={[
              styles.optionsHandle,
              {
                backgroundColor:
                  scheme === "dark"
                    ? "rgba(255, 255, 255, 0.28)"
                    : "rgba(0, 0, 0, 0.2)",
              },
            ]}
          />

          {reportState === "reported" ? (
            <View style={styles.reportFeedbackBox}>
              <Ionicons name="checkmark-circle" size={44} color="#10B981" />
              <Text style={[styles.reportFeedbackTitle, { color: colors.foreground }]}>
                Report Submitted
              </Text>
              <Text style={[styles.reportFeedbackSub, { color: colors.mutedForeground }]}>
                Thank you for letting us know. We will review this event within 24 hours.
              </Text>
            </View>
          ) : (
            <>
              <View style={styles.optionsHeader}>
                <Text style={[styles.optionsEventTitle, { color: colors.foreground }]} numberOfLines={1}>
                  {event.title}
                </Text>
                <Text style={[styles.optionsOrganizer, { color: colors.mutedForeground }]}>
                  Organized by {event.organizer}
                </Text>
              </View>

              {/* Group 1: Moderation */}
              <View
                style={[
                  styles.optionsGroup,
                  {
                    backgroundColor:
                      scheme === "dark"
                        ? "rgba(255, 255, 255, 0.07)"
                        : "rgba(255, 255, 255, 0.60)",
                    borderColor:
                      scheme === "dark"
                        ? "rgba(255, 255, 255, 0.12)"
                        : "rgba(255, 255, 255, 0.60)",
                  },
                ]}
              >
                {/* Report (Red) */}
                <Pressable
                  style={[
                    styles.optionsItem,
                    {
                      borderBottomColor:
                        scheme === "dark"
                          ? "rgba(255, 255, 255, 0.08)"
                          : "rgba(0, 0, 0, 0.06)",
                    },
                  ]}
                  onPress={handleReport}
                  accessibilityRole="button"
                  accessibilityLabel="Report post"
                >
                  <View style={styles.optionsItemLeft}>
                    <Ionicons name="alert-circle-outline" size={20} color="#EF4444" />
                    <Text style={[styles.optionsItemText, { color: "#EF4444" }]}>Report</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color="#EF4444" />
                </Pressable>

                {/* Not interested / Hide */}
                <Pressable
                  style={[styles.optionsItem, { borderBottomWidth: 0 }]}
                  onPress={handleHidePost}
                  accessibilityRole="button"
                  accessibilityLabel="Not interested in this post"
                >
                  <View style={styles.optionsItemLeft}>
                    <Ionicons name="eye-off-outline" size={20} color={colors.foreground} />
                    <Text style={[styles.optionsItemText, { color: colors.foreground }]}>
                      Not interested
                    </Text>
                  </View>
                </Pressable>
              </View>

              {/* Group 2: Engagement & Navigation */}
              <View
                style={[
                  styles.optionsGroup,
                  {
                    backgroundColor:
                      scheme === "dark"
                        ? "rgba(255, 255, 255, 0.07)"
                        : "rgba(255, 255, 255, 0.60)",
                    borderColor:
                      scheme === "dark"
                        ? "rgba(255, 255, 255, 0.12)"
                        : "rgba(255, 255, 255, 0.60)",
                  },
                ]}
              >
                {/* Go to post */}
                <Pressable
                  style={[
                    styles.optionsItem,
                    {
                      borderBottomColor:
                        scheme === "dark"
                          ? "rgba(255, 255, 255, 0.08)"
                          : "rgba(0, 0, 0, 0.06)",
                    },
                  ]}
                  onPress={handleGoToPost}
                  accessibilityRole="button"
                  accessibilityLabel="Go to event details"
                >
                  <View style={styles.optionsItemLeft}>
                    <Ionicons name="open-outline" size={20} color={colors.foreground} />
                    <Text style={[styles.optionsItemText, { color: colors.foreground }]}>
                      Go to post
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
                </Pressable>

                {/* Save / Saved */}
                <Pressable
                  style={[
                    styles.optionsItem,
                    {
                      borderBottomColor:
                        scheme === "dark"
                          ? "rgba(255, 255, 255, 0.08)"
                          : "rgba(0, 0, 0, 0.06)",
                    },
                  ]}
                  onPress={handleOptionsSave}
                  accessibilityRole="button"
                  accessibilityLabel={isSaved ? "Saved post" : "Save post"}
                >
                  <View style={styles.optionsItemLeft}>
                    <EventisSaveIcon
                      saved={isSaved}
                      size={20}
                      color={isSaved ? colors.primary : colors.foreground}
                      checkColor={colors.primaryForeground}
                    />
                    <Text
                      style={[
                        styles.optionsItemText,
                        { color: isSaved ? colors.primary : colors.foreground },
                      ]}
                    >
                      {isSaved ? "Saved" : "Save"}
                    </Text>
                  </View>
                  {isSaved && (
                    <Ionicons name="checkmark" size={16} color={colors.primary} />
                  )}
                </Pressable>

                {/* Share */}
                <Pressable
                  style={[
                    styles.optionsItem,
                    {
                      borderBottomColor:
                        scheme === "dark"
                          ? "rgba(255, 255, 255, 0.08)"
                          : "rgba(0, 0, 0, 0.06)",
                    },
                  ]}
                  onPress={handleOptionsShare}
                  accessibilityRole="button"
                  accessibilityLabel="Share event"
                >
                  <View style={styles.optionsItemLeft}>
                    <EventisShareIcon size={20} color={colors.foreground} />
                    <Text style={[styles.optionsItemText, { color: colors.foreground }]}>
                      Share to...
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
                </Pressable>

                {/* Copy link */}
                <Pressable
                  style={[styles.optionsItem, { borderBottomWidth: 0 }]}
                  onPress={handleOptionsCopyLink}
                  accessibilityRole="button"
                  accessibilityLabel="Copy event link"
                >
                  <View style={styles.optionsItemLeft}>
                    <Ionicons
                      name={copyFeedback ? "checkmark" : "link-outline"}
                      size={20}
                      color={copyFeedback ? colors.primary : colors.foreground}
                    />
                    <Text
                      style={[
                        styles.optionsItemText,
                        { color: copyFeedback ? colors.primary : colors.foreground },
                      ]}
                    >
                      {copyFeedback ? "Link Copied!" : "Copy link"}
                    </Text>
                  </View>
                </Pressable>
              </View>

              {/* Cancel Button */}
              <Pressable
                style={[
                  styles.optionsCancelBtn,
                  {
                    backgroundColor:
                      scheme === "dark"
                        ? "rgba(255, 255, 255, 0.09)"
                        : "rgba(255, 255, 255, 0.70)",
                    borderColor:
                      scheme === "dark"
                        ? "rgba(255, 255, 255, 0.14)"
                        : "rgba(255, 255, 255, 0.70)",
                  },
                ]}
                onPress={() => setShowOptionsModal(false)}
                accessibilityRole="button"
                accessibilityLabel="Cancel"
              >
                <Text style={[styles.optionsCancelText, { color: colors.foreground }]}>
                  Cancel
                </Text>
              </Pressable>
            </>
          )}
        </Pressable>
      </Pressable>
    </BlurredSheetModal>
  );

  const insightsModal = showInsightsModal && (
    <BlurredSheetModal
      visible={showInsightsModal}
      transparent
      animationType="slide"
      onRequestClose={() => setShowInsightsModal(false)}
    >
      <Pressable
        style={styles.optionsOverlay}
        onPress={() => setShowInsightsModal(false)}
      >
        <Pressable
          style={[
            styles.optionsCard,
            {
              backgroundColor: "transparent",
              borderColor:
                scheme === "dark"
                  ? "rgba(255, 255, 255, 0.18)"
                  : "rgba(255, 255, 255, 0.85)",
            },
          ]}
        >
          <BlurredSheetBackdrop />
          <View
            style={[
              styles.optionsHandle,
              {
                backgroundColor:
                  scheme === "dark"
                    ? "rgba(255, 255, 255, 0.28)"
                    : "rgba(0, 0, 0, 0.2)",
              },
            ]}
          />

          {/* Header */}
          <View style={styles.optionsHeader}>
            <View style={styles.insightsHeaderRow}>
              <View style={[styles.insightsIconWrap, { backgroundColor: `${colors.primary}18` }]}>
                <Ionicons name="stats-chart" size={18} color={colors.primary} />
              </View>
              <View style={styles.flexText}>
                <Text style={[styles.optionsEventTitle, { color: colors.foreground }]} numberOfLines={1}>
                  Event Insights
                </Text>
                <Text style={[styles.optionsOrganizer, { color: colors.mutedForeground }]} numberOfLines={1}>
                  {event.title}
                </Text>
              </View>
            </View>
          </View>

          {/* Metrics Grid (2x2) */}
          <View style={styles.insightsGrid}>
            {/* Views */}
            <View
              style={[
                styles.insightsMetricCard,
                {
                  backgroundColor:
                    scheme === "dark"
                      ? "rgba(255, 255, 255, 0.07)"
                      : "rgba(255, 255, 255, 0.60)",
                  borderColor:
                    scheme === "dark"
                      ? "rgba(255, 255, 255, 0.12)"
                      : "rgba(255, 255, 255, 0.60)",
                },
              ]}
            >
              <Ionicons name="eye-outline" size={20} color={colors.primary} />
              <Text style={[styles.insightsMetricValue, { color: colors.foreground }]}>
                {formatCount(localViewCount)}
              </Text>
              <Text style={[styles.insightsMetricLabel, { color: colors.mutedForeground }]}>
                Event views on this device
              </Text>
            </View>

            {/* Shares */}
            <View
              style={[
                styles.insightsMetricCard,
                {
                  backgroundColor:
                    scheme === "dark"
                      ? "rgba(255, 255, 255, 0.07)"
                      : "rgba(255, 255, 255, 0.60)",
                  borderColor:
                    scheme === "dark"
                      ? "rgba(255, 255, 255, 0.12)"
                      : "rgba(255, 255, 255, 0.60)",
                },
              ]}
            >
              <EventisShareIcon size={20} color="#10B981" />
              <Text style={[styles.insightsMetricValue, { color: colors.foreground }]}>
                {formatCount(shareCount)}
              </Text>
              <Text style={[styles.insightsMetricLabel, { color: colors.mutedForeground }]}>
                Post Shares
              </Text>
            </View>

            {/* Saves */}
            <View
              style={[
                styles.insightsMetricCard,
                {
                  backgroundColor:
                    scheme === "dark"
                      ? "rgba(255, 255, 255, 0.07)"
                      : "rgba(255, 255, 255, 0.60)",
                  borderColor:
                    scheme === "dark"
                      ? "rgba(255, 255, 255, 0.12)"
                      : "rgba(255, 255, 255, 0.60)",
                },
              ]}
            >
              <EventisSaveIcon size={20} color="#F59E0B" />
              <Text style={[styles.insightsMetricValue, { color: colors.foreground }]}>
                {formatCount(savesCount)}
              </Text>
              <Text style={[styles.insightsMetricLabel, { color: colors.mutedForeground }]}>
                Save actions
              </Text>
            </View>

            {/* Attendees / Capacity */}
            <View
              style={[
                styles.insightsMetricCard,
                {
                  backgroundColor:
                    scheme === "dark"
                      ? "rgba(255, 255, 255, 0.07)"
                      : "rgba(255, 255, 255, 0.60)",
                  borderColor:
                    scheme === "dark"
                      ? "rgba(255, 255, 255, 0.12)"
                      : "rgba(255, 255, 255, 0.60)",
                },
              ]}
            >
              <Ionicons name="people-outline" size={20} color="#8B5CF6" />
              <Text style={[styles.insightsMetricValue, { color: colors.foreground }]}>
                {formatCount(reached.size)}
              </Text>
              <Text style={[styles.insightsMetricLabel, { color: colors.mutedForeground }]}>
                Reached on this device
              </Text>
            </View>
          </View>

          {/* Engagement rate row */}
          <View
            style={[
              styles.insightsEngagementRow,
              {
                backgroundColor:
                  scheme === "dark"
                    ? "rgba(255, 255, 255, 0.05)"
                    : "rgba(255, 255, 255, 0.55)",
                borderColor:
                  scheme === "dark"
                    ? "rgba(255, 255, 255, 0.10)"
                    : "rgba(255, 255, 255, 0.60)",
              },
            ]}
          >
            <View style={styles.insightsEngagementLeft}>
              <Ionicons name="trending-up" size={18} color={colors.primary} />
              <Text style={[styles.insightsEngagementText, { color: colors.foreground }]}>
                Local engagement rate
              </Text>
            </View>
            <Text style={[styles.insightsEngagementValue, { color: colors.primary }]}>
              {reached.size ? `${(engaged.size / reached.size * 100).toFixed(1)}%` : "—"}
            </Text>
          </View>

          {/* Dismiss button */}
          <Pressable
            style={[
              styles.optionsCancelBtn,
              {
                backgroundColor:
                  scheme === "dark"
                    ? "rgba(255, 255, 255, 0.09)"
                    : "rgba(255, 255, 255, 0.70)",
                borderColor:
                  scheme === "dark"
                    ? "rgba(255, 255, 255, 0.14)"
                    : "rgba(255, 255, 255, 0.70)",
              },
            ]}
            onPress={() => setShowInsightsModal(false)}
            accessibilityRole="button"
            accessibilityLabel="Close insights"
          >
            <Text style={[styles.optionsCancelText, { color: colors.foreground }]}>
              Close
            </Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </BlurredSheetModal>
  );

  if (hidden) {
    return (
      <View
        style={[
          styles.hiddenPostCard,
          {
            backgroundColor: postSurface,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <Ionicons name="eye-off-outline" size={20} color={colors.mutedForeground} />
        <Text style={[styles.hiddenPostText, { color: colors.mutedForeground }]}>
          Post hidden. You won't see this post again in your feed.
        </Text>
        <Pressable
          onPress={() => setHidden(false)}
          style={[styles.undoBtn, { borderColor: colors.border }]}
          accessibilityRole="button"
          accessibilityLabel="Undo hide post"
        >
          <Text style={[styles.undoBtnText, { color: colors.primary }]}>Undo</Text>
        </Pressable>
      </View>
    );
  }

  if (variant === "featured") {
    return (
      <>
        <AnimatedPressable
          style={[styles.featured, animatedStyle]}
          onPress={handlePress}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
        >
          <ImageBackground
            source={getEventImage(event.image)}
            style={styles.featuredImage}
            imageStyle={styles.featuredImageStyle}
          >
            <View
              style={[
                styles.featuredOverlay,
                { backgroundColor: colors.overlay },
              ]}
            />
            {event.isSponsored && (
              <View
                style={[styles.sponsoredBadge, { backgroundColor: colors.accent }]}
              >
                <Text style={[styles.sponsoredText, { color: colors.accentForeground }]}>
                  Sponsored
                </Text>
              </View>
            )}
            <Pressable
              style={({ pressed }) => [
                styles.saveBtn,
                { backgroundColor: colors.surface, opacity: pressed ? 0.75 : 1 },
              ]}
              onPress={handleSave}
            >
              <EventisSaveIcon
                saved={isSaved}
                size={18}
                color={isSaved ? colors.primary : colors.foreground}
                checkColor={colors.primaryForeground}
              />
            </Pressable>
            <View style={styles.featuredContent}>
              <View style={[styles.categoryBadge, { backgroundColor: colors.glass }]}>
                <Text style={[styles.categoryText, { color: "#fff" }]}>
                  {event.category}
                </Text>
              </View>
              <Text style={styles.featuredTitle} numberOfLines={2}>
                {event.title}
              </Text>
              <View style={styles.featuredMeta}>
                <View style={styles.metaRow}>
                  <Ionicons name="calendar-outline" size={13} color="rgba(255,255,255,0.8)" />
                  <Text style={[styles.metaText, styles.flexText]} numberOfLines={1}>
                    {formatDate(event.date)} · {event.time}
                  </Text>
                </View>
                <View style={styles.metaRow}>
                  <Ionicons name="location-outline" size={13} color="rgba(255,255,255,0.8)" />
                  <Text style={[styles.metaText, styles.flexText]} numberOfLines={1}>
                    {formatEventLocation(event)}
                  </Text>
                </View>
              </View>
              <View style={styles.featuredBottom}>
                <View style={styles.featuredStats}>
                  <View style={styles.attendeeRow}>
                    <EventisImpressionsIcon size={14} color="rgba(255,255,255,0.88)" />
                    <Text style={styles.attendeeText}>{formatCount(viewsCount)} views</Text>
                  </View>
                </View>
                <Pressable
                  style={[styles.sharePill, { backgroundColor: colors.surface }]}
                  onPress={handleShare}
                  accessibilityRole="button"
                  accessibilityLabel="Share event"
                >
                  <EventisShareIcon size={14} color={colors.foreground} />
                  <Text style={[styles.sharePillText, { color: colors.foreground }]}>Share</Text>
                </Pressable>
              </View>
            </View>
          </ImageBackground>
        </AnimatedPressable>
        {shareModal}
        {optionsModal}
        {insightsModal}
      </>
    );
  }

  if (variant === "compact") {
    return (
      <>
        <AnimatedPressable
          style={[styles.compact, animatedStyle, { backgroundColor: colors.card }]}
          onPress={handlePress}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
        >
          <ImageBackground
            source={getEventImage(event.image)}
            style={styles.compactImage}
            imageStyle={styles.compactImageStyle}
          />
          <View style={styles.compactContent}>
            <Text style={[styles.compactCategory, { color: colors.primary }]}>
              {event.category}
            </Text>
            <Text
              style={[styles.compactTitle, { color: colors.foreground }]}
              numberOfLines={2}
            >
              {event.title}
            </Text>
            <Text
              style={[styles.compactDate, { color: colors.mutedForeground }]}
              numberOfLines={1}
            >
              {getEventTiming(event).kind === "ended" ? "Ended · " : ""}{formatDate(event.date)} · {event.time}
            </Text>
            <View style={styles.compactMetaRow}>
              <Ionicons name="location-sharp" size={11} color={colors.primary} />
              <Text
                style={[styles.compactMeta, { color: colors.mutedForeground }]}
                numberOfLines={1}
              >
                {formatEventLocation(event)}
              </Text>
            </View>
            <View style={styles.compactFooter}>
              <View style={styles.ratingRow}>
                <EventisImpressionsIcon size={13} color={colors.primary} />
                <Text style={[styles.ratingText, { color: colors.mutedForeground }]}>
                  {formatCount(viewsCount)} views
                </Text>
              </View>
              <Pressable
                style={styles.compactShareBtn}
                onPress={handleShare}
                accessibilityRole="button"
                accessibilityLabel="Share event"
              >
                <EventisShareIcon size={15} color={colors.mutedForeground} />
              </Pressable>
            </View>
          </View>
        </AnimatedPressable>
        {shareModal}
        {optionsModal}
        {insightsModal}
      </>
    );
  }

  // Full-bleed Luxury Obsidian + Amber-Gold poster event card with live countdown, Save (bookmark) & View More CTA
  return (
    <>
      <AnimatedPressable
        testID={`event-card-${event.id}`}
        style={[
          styles.posterCard,
          {
            backgroundColor: postSurface,
            borderColor: postDividerColor,
          },
          animatedStyle,
        ]}
        onPress={handleCardTap}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
      >
        <View style={[styles.posterCardCanvas, { aspectRatio: mediaAspectRatio }]}>
          <Image
            onLoad={(loadEvent) => {
              const src = loadEvent?.nativeEvent?.source;
              if (src && src.width > 0 && src.height > 0) {
                const ratio = src.width / src.height;
                const clamped = Math.min(1.02, Math.max(0.74, ratio));
                if (Math.abs(clamped - mediaAspectRatio) > 0.03) {
                  setMediaAspectRatio(clamped);
                }
              }
              onMediaReady?.(event.id);
            }}
            onError={() => onMediaReady?.(event.id, false)}
            source={getEventImage(event.image)}
            style={styles.posterCardImage}
            resizeMode="cover"
          />

          {/* Smooth dark obsidian legibility scrim */}
          <LinearGradient
            colors={[
              "rgba(8, 8, 10, 0.28)",
              "rgba(8, 8, 10, 0.0)",
              "rgba(8, 8, 10, 0.56)",
              "rgba(8, 8, 10, 0.92)",
              "rgba(8, 8, 10, 0.98)",
            ]}
            locations={[0, 0.28, 0.58, 0.80, 1]}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />

          {/* Double-tap heart burst feedback */}
          <Animated.View
            pointerEvents="none"
            style={[styles.doubleTapHeartOverlay, heartBurstStyle]}
          >
            <Ionicons name="heart" size={86} color={colors.primary} />
          </Animated.View>

          {/* Foreground overlay layer */}
          <View style={styles.posterOverlayLayer} pointerEvents="box-none">
            {/* Top Row: Frosted Live Countdown Pill (left) + Frosted Bookmark Save (right) */}
            <View style={styles.posterTopOverlay} pointerEvents="box-none">
              <View style={styles.countdownPill}>
                {Platform.OS !== "web" ? (
                  <BlurView
                    intensity={38}
                    tint="dark"
                    style={StyleSheet.absoluteFill}
                    pointerEvents="none"
                  />
                ) : null}
                <View style={styles.countdownPillVeil} pointerEvents="none" />

                {countdown ? (
                  <View style={styles.countdownRow}>
                    <Ionicons
                      name="time-outline"
                      size={20}
                      color="rgba(255, 255, 255, 0.92)"
                    />
                    <View style={styles.countdownUnits}>
                      <View style={styles.countdownUnit}>
                        <Text style={styles.countdownNum}>{countdown.days}</Text>
                        <Text style={styles.countdownLabel}>Days</Text>
                      </View>
                      <Text style={styles.countdownColon}>:</Text>
                      <View style={styles.countdownUnit}>
                        <Text style={styles.countdownNum}>{countdown.hours}</Text>
                        <Text style={styles.countdownLabel}>Hrs</Text>
                      </View>
                      <Text style={styles.countdownColon}>:</Text>
                      <View style={styles.countdownUnit}>
                        <Text style={styles.countdownNum}>{countdown.mins}</Text>
                        <Text style={styles.countdownLabel}>Min</Text>
                      </View>
                    </View>
                  </View>
                ) : eventTiming.kind === "live" ? (
                  <View style={styles.countdownStatusRow}>
                    <View style={styles.countdownLiveDot} />
                    <Text style={styles.countdownStatusText}>HAPPENING NOW</Text>
                  </View>
                ) : (
                  <View style={styles.countdownStatusRow}>
                    <Ionicons
                      name="calendar-outline"
                      size={14}
                      color={colors.primary}
                    />
                    <Text style={styles.countdownStatusText}>
                      {eventTiming.label}
                    </Text>
                  </View>
                )}
              </View>

              <View style={styles.posterTopActions}>
                <Pressable
                  style={({ pressed }) => [
                    styles.floatingSaveCircle,
                    isSaved && styles.floatingSaveCircleActive,
                    pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
                  ]}
                  onPress={handleSave}
                  accessibilityRole="button"
                  accessibilityLabel={`${isSaved ? "Saved post" : "Save post"}, ${saveCount} ${saveCount === 1 ? "save" : "saves"}`}
                >
                  {Platform.OS !== "web" ? (
                    <BlurView
                      intensity={38}
                      tint="dark"
                      style={StyleSheet.absoluteFill}
                      pointerEvents="none"
                    />
                  ) : null}
                  <View style={styles.floatingSaveVeil} pointerEvents="none" />
                  <EventisSaveIcon
                    saved={isSaved}
                    size={19}
                    color={isSaved ? colors.primary : "#FFFFFF"}
                    checkColor={colors.primaryForeground}
                  />
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    styles.floatingSaveCircle,
                    pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
                  ]}
                  onPress={(e) => {
                    e.stopPropagation();
                    if (requireAccount("continue")) setShowOptionsModal(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="More options"
                >
                  {Platform.OS !== "web" ? (
                    <BlurView
                      intensity={38}
                      tint="dark"
                      style={StyleSheet.absoluteFill}
                      pointerEvents="none"
                    />
                  ) : null}
                  <View style={styles.floatingSaveVeil} pointerEvents="none" />
                  <Ionicons name="ellipsis-horizontal" size={19} color="#FFFFFF" />
                </Pressable>
              </View>
            </View>

            {/* Bottom Content Block: Bold Title, Location directly under Title, @Organizer + Price, Action Bar */}
            <View style={styles.posterBottomContent}>
              <Text style={styles.posterTitle} numberOfLines={2}>
                {event.title}
              </Text>

              <View style={styles.posterLocationRow}>
                <Ionicons
                  name="location-outline"
                  size={14}
                  color="rgba(255, 255, 255, 0.84)"
                />
                <Text style={styles.posterLocationText} numberOfLines={1}>
                  {formatEventLocation(event)}
                </Text>
                {event.isSponsored ? (
                  <View style={styles.posterSponsoredBadge}>
                    <Text style={styles.posterSponsoredText}>Sponsored</Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.posterHostPriceRow}>
                <View style={styles.posterHostGroup}>
                  <View style={[styles.posterHostAvatar, { backgroundColor: colors.primary }]}>
                    {resolvedOrganizerAvatar && !avatarFailed ? (
                      <Image
                        source={{ uri: resolvedOrganizerAvatar }}
                        style={styles.posterHostAvatarImg}
                        resizeMode="cover"
                        onError={() => setAvatarFailed(true)}
                      />
                    ) : (
                      <Text style={styles.posterHostAvatarLetter}>
                        {event.organizer.charAt(0).toUpperCase()}
                      </Text>
                    )}
                  </View>
                  <Text style={styles.posterHostName} numberOfLines={1}>
                    {formatOrganizerHandle(event.organizer)}
                  </Text>
                </View>

                <Text style={styles.posterPriceText} numberOfLines={1}>
                  {formattedPrice}
                </Text>
              </View>

              {/* Bottom Controls: Like, Comment, Share icon (left) + View More Gold Pill (right) */}
              <View style={styles.posterFooterRow}>
                <View style={styles.posterFooterLeft}>
                  {event.ownerId ? (
                    <EventInteractions
                      event={
                        resolvedOrganizerAvatar
                          ? { ...event, organizerAvatarUrl: resolvedOrganizerAvatar }
                          : event
                      }
                      viewer={user}
                      doubleTapLikeSignal={doubleTapLikeSignal}
                    />
                  ) : null}

                  <Pressable
                    style={({ pressed }) => [
                      styles.posterImpressionsBtn,
                      pressed && { opacity: 0.7 },
                    ]}
                    hitSlop={8}
                    onPress={(e) => {
                      e.stopPropagation();
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      setShowInsightsModal(true);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${formatCount(viewsCount)} impressions`}
                  >
                    <EventisImpressionsIcon size={18} color="rgba(255, 255, 255, 0.90)" />
                    <Text style={styles.posterImpressionsText}>{formatCount(viewsCount)}</Text>
                  </Pressable>

                  <Pressable
                    style={({ pressed }) => [
                      styles.posterShareIconBtn,
                      pressed && { opacity: 0.7 },
                    ]}
                    hitSlop={8}
                    onPress={handleShare}
                    accessibilityRole="button"
                    accessibilityLabel={`Share event, ${shareCount} shares`}
                  >
                    <EventisShareIcon size={20} color="#FFFFFF" />
                  </Pressable>
                </View>

                <Pressable
                  onPress={(pressEvent) => {
                    pressEvent.stopPropagation();
                    handlePress();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`View more about ${event.title}`}
                  style={({ pressed }) => [
                    styles.joinCtaPill,
                    { backgroundColor: colors.primary },
                    pressed && { opacity: 0.88, transform: [{ scale: 0.97 }] },
                  ]}
                >
                  <Text style={[styles.joinCtaText, { color: colors.primaryForeground }]}>
                    View More
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </View>
      </AnimatedPressable>
      {shareModal}
      {optionsModal}
      {insightsModal}
    </>
  );
}

function EventShareSheet({ event, source, onClose, handleCopyLink, copyFeedback, sentChatIds, setSentChatIds }: {
  event: Event;
  source: AnalyticsSource;
  onClose: () => void;
  handleCopyLink: () => Promise<void>;
  copyFeedback: boolean;
  sentChatIds: Record<string, boolean>;
  setSentChatIds: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
}) {
  const colors = useColors();
  const { scheme } = useTheme();
  const { trackEvent } = useAnalytics();
  const router = useRouter();
  const { conversations, getContact, sendMessage } = useChat();
  const findLoveChat = useFindLoveChatOptional();
  const findLoveDemo = useFindLoveDemoOptional();
  const loveConnections = findLoveDemo?.connections ?? [];
  const [chatSearch, setChatSearch] = useState("");
  const [sendingAll, setSendingAll] = useState(false);
  const [shareError, setShareError] = useState("");
  const handleSendToChat = useCallback(
    async (convId: string) => {
      if (sentChatIds[convId]) return;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setSentChatIds((prev) => ({ ...prev, [convId]: true }));
      const shareText = `Check out this event: ${event.title}\n📍 ${formatEventLocation(event)}\n📅 ${formatDate(event.date)} · ${event.time}\nhttps://eventis.app/event/${event.id}`;
      try {
        setShareError("");
        await sendMessage(convId, shareText);
        trackEvent(event, "share", source);
      } catch {
        setSentChatIds((prev) => ({ ...prev, [convId]: false }));
        setShareError("Couldn't send this event. Please try again.");
      }
    },
    [event, sendMessage, sentChatIds, source, trackEvent]
  );

  const handleSendToFindLove = useCallback(
    async (profileId: string) => {
      const key = `love:${profileId}`;
      if (!findLoveChat || sentChatIds[key]) return;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setSentChatIds((prev) => ({ ...prev, [key]: true }));
      const shareText = `Check out this event: ${event.title}\n📍 ${formatEventLocation(event)}\n📅 ${formatDate(event.date)} · ${event.time}\nhttps://eventis.app/event/${event.id}`;
      try {
        setShareError("");
        await findLoveChat.sendMessage(profileId, { kind: "text", text: shareText });
        trackEvent(event, "share", source);
      } catch {
        setSentChatIds((prev) => ({ ...prev, [key]: false }));
        setShareError("Couldn't send this event to FindLove. Please try again.");
      }
    },
    [event, findLoveChat, sentChatIds, source, trackEvent]
  );

  const handleSendToAllChats = useCallback(async () => {
    if (!conversations.length || sendingAll) return;
    setSendingAll(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const shareText = `Check out this event: ${event.title}\n📍 ${formatEventLocation(event)}\n📅 ${formatDate(event.date)} · ${event.time}\nhttps://eventis.app/event/${event.id}`;
    try {
      setShareError("");
      for (const conv of conversations) {
        if (sentChatIds[conv.id]) continue;
        await sendMessage(conv.id, shareText);
        setSentChatIds((prev) => ({ ...prev, [conv.id]: true }));
        trackEvent(event, "share", source);
      }
    } catch { setShareError("Some events couldn't be sent. Try again to send the remaining ones."); }
    finally { setSendingAll(false); }
  }, [conversations, sendingAll, event, sendMessage, sentChatIds, source, trackEvent]);

  const handleNativeShare = useCallback(() => {
    onClose();
    // Let the share-sheet modal finish its dismiss animation before handing off
    // to the native share Intent — firing it in the same tick races the modal's
    // closing window transition on Android release builds and gets swallowed.
    setTimeout(async () => {
      if (await shareEvent(event)) trackEvent(event, "share", source);
    }, 300);
  }, [event, source, trackEvent, onClose]);

  const handleShareToChat = useCallback(() => {
    onClose();
    router.push({
      pathname: "/chat",
      params: { eventId: event.id, eventTitle: event.title },
    } as any);
  }, [router, event, onClose]);

  const filteredConversations = useMemo(() => {
    if (!chatSearch.trim()) return conversations;
    const q = chatSearch.toLowerCase();
    return conversations.filter((c) => {
      const contact = getContact(c.contactId);
      return (
        contact?.name.toLowerCase().includes(q) ||
        contact?.headline.toLowerCase().includes(q) ||
        c.lastMessage.toLowerCase().includes(q)
      );
    });
  }, [conversations, chatSearch, getContact]);

  const filteredLoveConnections = useMemo(() => {
    if (!chatSearch.trim()) return loveConnections;
    const q = chatSearch.toLowerCase();
    return loveConnections.filter(
      (p) =>
        p.username.toLowerCase().includes(q) ||
        (p.city ?? "").toLowerCase().includes(q) ||
        (p.neighborhood ?? "").toLowerCase().includes(q),
    );
  }, [loveConnections, chatSearch]);

  return (
    <BlurredSheetModal
      visible
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={() => onClose()}
    >
      <View style={styles.shareOverlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => onClose()}
          accessibilityLabel="Dismiss share"
        />
        <View
          style={[
            styles.shareCard,
            {
              backgroundColor: "transparent",
              borderColor:
                scheme === "dark"
                  ? "rgba(255, 255, 255, 0.18)"
                  : "rgba(255, 255, 255, 0.85)",
            },
          ]}
        >
          <BlurredSheetBackdrop />
          <View
            style={[
              styles.shareHandle,
              {
                backgroundColor:
                  scheme === "dark"
                    ? "rgba(255, 255, 255, 0.28)"
                    : "rgba(0, 0, 0, 0.2)",
              },
            ]}
          />

          {/* Header */}
          <View style={styles.shareHeaderRow}>
            <Text style={[styles.shareTitle, { color: colors.foreground }]}>Share Event</Text>
            <Pressable
              onPress={() => onClose()}
              style={[styles.shareCloseBtn, { backgroundColor: colors.secondary }]}
              hitSlop={8}
            >
              <Ionicons name="close" size={18} color={colors.foreground} />
            </Pressable>
          </View>

          {/* Search bar */}
          <View
            style={[
              styles.shareSearchBox,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Ionicons name="search" size={16} color={colors.mutedForeground} />
            <TextInput
              placeholder="Search chats..."
              placeholderTextColor={colors.mutedForeground}
              value={chatSearch}
              onChangeText={setChatSearch}
              style={[styles.shareSearchInput, { color: colors.foreground }]}
            />
            {chatSearch.length > 0 && (
              <Pressable onPress={() => setChatSearch("")}>
                <Ionicons name="close-circle" size={16} color={colors.mutedForeground} />
              </Pressable>
            )}
          </View>

          {/* Send to all chats button */}
          {shareError ? <Text accessibilityRole="alert" style={{ color: colors.destructive, paddingVertical: 8 }}>{shareError}</Text> : null}
          {conversations.length > 0 && (
            <Pressable
              style={[
                styles.shareSendAllBtn,
                {
                  backgroundColor: sendingAll ? colors.card : `${colors.primary}18`,
                  borderColor: colors.primary,
                },
              ]}
              onPress={handleSendToAllChats}
              disabled={sendingAll}
            >
              {sendingAll ? (
                <Ionicons name="checkmark-circle" size={16} color={colors.primary} />
              ) : (
                <EventisShareIcon size={16} color={colors.primary} />
              )}
              <Text style={[styles.shareSendAllText, { color: colors.primary }]}>
                {sendingAll
                  ? "Sent to all chats!"
                  : `Send to all chats (${conversations.length})`}
              </Text>
            </Pressable>
          )}

          {/* Chats & FindLove Connections List */}
          <ScrollView
            style={styles.shareChatsList}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {filteredLoveConnections.length > 0 && findLoveChat ? (
              <View style={{ marginBottom: 8 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 6 }}>
                  <Ionicons name="heart" size={13} color="#DB2777" />
                  <Text style={{ fontSize: 11.5, fontFamily: "Inter_700Bold", color: "#DB2777", letterSpacing: 0.4 }}>
                    FINDLOVE CONNECTIONS
                  </Text>
                </View>
                {filteredLoveConnections.map((profile) => {
                  const isSent = sentChatIds[`love:${profile.id}`];
                  return (
                    <View
                      key={`love-${profile.id}`}
                      style={[
                        styles.shareChatItem,
                        { borderBottomColor: colors.border },
                      ]}
                    >
                      <View style={styles.shareChatLeft}>
                        {profile.imageUrl ? (
                          <Image source={{ uri: profile.imageUrl }} style={styles.shareChatAvatar} />
                        ) : (
                          <View style={[styles.shareChatAvatarFallback, { backgroundColor: "#DB2777" }]}>
                            <Text style={styles.shareChatAvatarLetter}>
                              {profile.username.charAt(0).toUpperCase()}
                            </Text>
                          </View>
                        )}
                        <View style={styles.shareChatInfo}>
                          <Text style={[styles.shareChatName, { color: colors.foreground }]} numberOfLines={1}>
                            {profile.username}
                          </Text>
                          <Text style={[styles.shareChatDesc, { color: colors.mutedForeground }]} numberOfLines={1}>
                            {profile.neighborhood || profile.city || "FindLove connection"}
                          </Text>
                        </View>
                      </View>

                      <Pressable
                        style={[
                          styles.shareChatSendBtn,
                          isSent
                            ? { backgroundColor: colors.secondary, borderColor: colors.border }
                            : { backgroundColor: "#DB2777", borderColor: "#DB2777" },
                        ]}
                        onPress={() => void handleSendToFindLove(profile.id)}
                      >
                        {isSent ? (
                          <View style={styles.shareSentRow}>
                            <Ionicons name="checkmark" size={13} color={colors.foreground} />
                            <Text style={[styles.shareChatSendText, { color: colors.foreground }]}>
                              Sent
                            </Text>
                          </View>
                        ) : (
                          <Text style={[styles.shareChatSendText, { color: "#FFFFFF" }]}>
                            Send
                          </Text>
                        )}
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            ) : null}

            {filteredConversations.length > 0 ? (
              filteredConversations.map((conv) => {
                const contact = getContact(conv.contactId);
                const isSent = sentChatIds[conv.id];
                return (
                  <View
                    key={conv.id}
                    style={[
                      styles.shareChatItem,
                      { borderBottomColor: colors.border },
                    ]}
                  >
                    <View style={styles.shareChatLeft}>
                      {contact?.avatarUrl ? (
                        <Image source={{ uri: contact.avatarUrl }} style={styles.shareChatAvatar} />
                      ) : (
                        <View style={[styles.shareChatAvatarFallback, { backgroundColor: colors.primary }]}>
                          <Text style={styles.shareChatAvatarLetter}>
                            {(contact?.name || "U").charAt(0).toUpperCase()}
                          </Text>
                        </View>
                      )}
                      <View style={styles.shareChatInfo}>
                        <Text style={[styles.shareChatName, { color: colors.foreground }]} numberOfLines={1}>
                          {contact?.name || "Attendee"}
                        </Text>
                        <Text style={[styles.shareChatDesc, { color: colors.mutedForeground }]} numberOfLines={1}>
                          {contact?.headline || conv.lastMessage || "Active on Eventis"}
                        </Text>
                      </View>
                    </View>

                    <Pressable
                      style={[
                        styles.shareChatSendBtn,
                        isSent
                          ? { backgroundColor: colors.secondary, borderColor: colors.border }
                          : { backgroundColor: colors.primary, borderColor: colors.primary },
                      ]}
                      onPress={() => handleSendToChat(conv.id)}
                    >
                      {isSent ? (
                        <View style={styles.shareSentRow}>
                          <Ionicons name="checkmark" size={13} color={colors.foreground} />
                          <Text style={[styles.shareChatSendText, { color: colors.foreground }]}>
                            Sent
                          </Text>
                        </View>
                      ) : (
                        <Text style={[styles.shareChatSendText, { color: "#FFFFFF" }]}>
                          Send
                        </Text>
                      )}
                    </Pressable>
                  </View>
                );
              })
            ) : filteredLoveConnections.length === 0 ? (
              <View style={styles.shareEmptyChats}>
                <Text style={[styles.shareEmptyChatsText, { color: colors.mutedForeground }]}>
                  {chatSearch ? "No chats match your search." : "No chat history yet."}
                </Text>
              </View>
            ) : null}
          </ScrollView>

          {/* Quick Instagram-style circular action icons */}
          <View style={[styles.shareQuickActionsRow, { borderTopColor: colors.border }]}>
            {/* Share to external apps */}
            <Pressable
              style={styles.shareQuickAction}
              onPress={handleNativeShare}
            >
              <View style={[styles.shareQuickActionCircle, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <EventisShareIcon size={20} color={colors.foreground} />
              </View>
              <Text style={[styles.shareQuickActionLabel, { color: colors.mutedForeground }]}>
                Share to Apps
              </Text>
            </Pressable>

            {/* Copy Link */}
            <Pressable
              style={styles.shareQuickAction}
              onPress={handleCopyLink}
            >
              <View
                style={[
                  styles.shareQuickActionCircle,
                  {
                    backgroundColor: copyFeedback ? `${colors.primary}22` : colors.card,
                    borderColor: copyFeedback ? colors.primary : colors.border,
                  },
                ]}
              >
                <Ionicons
                  name={copyFeedback ? "checkmark" : "link"}
                  size={20}
                  color={copyFeedback ? colors.primary : colors.foreground}
                />
              </View>
              <Text
                style={[
                  styles.shareQuickActionLabel,
                  { color: copyFeedback ? colors.primary : colors.mutedForeground },
                ]}
              >
                {copyFeedback ? "Copied!" : "Copy link"}
              </Text>
            </Pressable>

            {/* Open in Chat */}
            <Pressable
              style={styles.shareQuickAction}
              onPress={handleShareToChat}
            >
              <View style={[styles.shareQuickActionCircle, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Ionicons name="chatbubbles-outline" size={20} color={colors.foreground} />
              </View>
              <Text style={[styles.shareQuickActionLabel, { color: colors.mutedForeground }]}>
                Event Chat
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </BlurredSheetModal>
  );

}

function formatDate(dateStr: string): string {
  const date = new Date(dateStr);
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(n);
}

const styles = StyleSheet.create({
  // Width comes from the container (BannerCarousel sizes each slide).
  featured: {
    width: "100%",
    height: 220,
    borderRadius: 20,
    overflow: "hidden",
  },
  flexText: {
    flexShrink: 1,
  },
  featuredStats: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  featuredImage: {
    flex: 1,
    justifyContent: "flex-end",
  },
  featuredImageStyle: {
    borderRadius: 20,
  },
  featuredOverlay: {
    ...StyleSheet.absoluteFill,
    opacity: 0.4,
  },
  sponsoredBadge: {
    position: "absolute",
    top: 12,
    left: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  sponsoredText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  saveBtn: {
    position: "absolute",
    top: 12,
    right: 12,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtn2: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  featuredContent: {
    padding: 14,
  },
  categoryBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
  },
  categoryText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  featuredTitle: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    color: "#fff",
    marginBottom: 8,
    lineHeight: 22,
  },
  featuredMeta: {
    gap: 4,
    marginBottom: 10,
  },
  featuredBottom: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  metaText: {
    fontSize: 12,
    color: "rgba(255,255,255,0.8)",
    fontFamily: "Inter_400Regular",
  },
  attendeeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  attendeeText: {
    fontSize: 12,
    color: "rgba(255,255,255,0.7)",
    fontFamily: "Inter_400Regular",
  },
  compact: {
    width: 160,
    borderRadius: 16,
    overflow: "hidden",
    marginRight: 12,
  },
  compactImage: {
    width: "100%",
    height: 110,
  },
  compactImageStyle: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  compactContent: {
    padding: 10,
    gap: 2,
  },
  compactCategory: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  compactTitle: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    lineHeight: 18,
  },
  compactDate: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  compactMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  compactMeta: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  compactFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
  },
  posterCard: {
    marginHorizontal: 14,
    marginBottom: 16,
    borderRadius: 24,
    borderWidth: 1,
    overflow: "hidden",
    backgroundColor: "#141418",
  },
  posterCardCanvas: {
    width: "100%",
    position: "relative",
    backgroundColor: "#0D0D10",
  },
  posterCardImage: {
    width: "100%",
    height: "100%",
  },
  posterOverlayLayer: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: "space-between",
  },
  posterTopOverlay: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    padding: 14,
    gap: 10,
  },
  countdownPill: {
    borderRadius: 16,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  countdownPillVeil: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(18, 15, 10, 0.56)",
  },
  countdownRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  countdownUnits: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  countdownUnit: {
    alignItems: "center",
    minWidth: 26,
  },
  countdownNum: {
    color: "#FFFFFF",
    fontSize: 16,
    lineHeight: 19,
    fontFamily: "Inter_700Bold",
    fontVariant: ["tabular-nums"],
  },
  countdownLabel: {
    color: "rgba(255, 255, 255, 0.80)",
    fontSize: 10,
    lineHeight: 13,
    fontFamily: "Inter_500Medium",
    marginTop: 1,
  },
  countdownColon: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    marginBottom: 8,
  },
  countdownStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 2,
  },
  countdownLiveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: "#EF4444",
  },
  countdownStatusText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.4,
  },
  posterTopActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  floatingSaveCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  floatingSaveCircleActive: {
    borderColor: "rgba(245, 184, 46, 0.65)",
  },
  floatingSaveVeil: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(18, 15, 10, 0.52)",
  },
  posterBottomContent: {
    paddingHorizontal: 16,
    paddingBottom: 15,
    gap: 8,
  },
  posterLocationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: -2,
  },
  posterLocationText: {
    flex: 1,
    color: "rgba(255, 255, 255, 0.90)",
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  posterSponsoredBadge: {
    backgroundColor: "rgba(245, 184, 46, 0.18)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(245, 184, 46, 0.40)",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  posterSponsoredText: {
    color: "#FDE047",
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  posterTitle: {
    color: "#FFFFFF",
    fontSize: 21,
    lineHeight: 26,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: -0.4,
  },
  posterHostPriceRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginTop: 2,
  },
  posterHostGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    flex: 1,
    minWidth: 0,
  },
  posterHostAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.45)",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  posterHostAvatarImg: {
    width: "100%",
    height: "100%",
    borderRadius: 15,
  },
  posterHostAvatarLetter: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    color: "#141108",
  },
  posterHostName: {
    flex: 1,
    color: "rgba(255, 255, 255, 0.92)",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  posterPriceText: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.1,
  },
  posterFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingTop: 10,
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.12)",
  },
  posterFooterLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    flexShrink: 1,
  },
  posterImpressionsBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  posterImpressionsText: {
    color: "rgba(255, 255, 255, 0.90)",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  posterShareIconBtn: {
    paddingVertical: 4,
    paddingHorizontal: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  instaCard: {
    marginHorizontal: 16,
    marginBottom: 16,
    borderRadius: 24,
    borderWidth: 1,
    overflow: "hidden",
    padding: 12,
  },
  instaHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
    paddingBottom: 10,
  },
  instaOrganizerInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  instaOrganizerAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1.5,
    borderColor: "rgba(245, 184, 46, 0.36)",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  instaOrganizerAvatarImg: {
    width: "100%",
    height: "100%",
    borderRadius: 19,
  },
  instaOrganizerAvatarLetter: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    color: "#141108",
  },
  instaOrganizerTextCol: {
    flex: 1,
    gap: 1,
  },
  instaOrganizerNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  instaOrganizerName: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.1,
  },
  instaSponsoredBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  instaSponsoredText: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  instaLocationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  instaLocationText: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
    flexShrink: 1,
  },
  instaMoreBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  instaCategoryText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  instaMediaWrap: {
    width: "100%",
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: "#0D0D10",
    position: "relative",
  },
  instaMediaFull: {
    width: "100%",
    height: "100%",
  },
  instaMediaImage: {
    width: "100%",
    height: "100%",
    justifyContent: "space-between",
  },
  instaMediaInnerImage: {
    borderRadius: 18,
    resizeMode: "cover",
  },
  floatingDateBadge: {
    minWidth: 44,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: "rgba(12, 12, 16, 0.78)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  floatingDateMonth: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    textTransform: "uppercase",
    letterSpacing: 0.4,
    lineHeight: 12,
  },
  floatingDateDay: {
    fontSize: 15,
    fontFamily: "Inter_800ExtraBold",
    color: "#FFFFFF",
    lineHeight: 18,
  },
  floatingSaveBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(12, 12, 16, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  posterBottomOverlay: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    padding: 10,
  },
  posterViewsChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(12, 12, 16, 0.68)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  posterViewsText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    color: "rgba(255, 255, 255, 0.90)",
  },
  instaActionBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 12,
    marginTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.08)",
    gap: 10,
  },
  instaLeftActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flexShrink: 1,
  },
  joinCtaPill: {
    height: 36,
    paddingHorizontal: 18,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  joinCtaText: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.1,
  },
  instaInsightItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  instaInsightCount: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  instaInsightLabel: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  instaActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  instaDetails: {
    paddingTop: 12,
    paddingHorizontal: 2,
    gap: 6,
  },
  titlePriceRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  instaTitle: {
    flex: 1,
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    lineHeight: 22,
    letterSpacing: -0.3,
  },
  priceBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(245, 184, 46, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.28)",
    alignSelf: "flex-start",
  },
  priceText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.1,
  },
  metaDot: {
    fontSize: 12,
    opacity: 0.6,
  },
  instaMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  instaMetaItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 1,
  },
  instaMetaText: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  instaCaptionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  instaCaption: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    lineHeight: 21,
  },
  instaCaptionOwner: {
    fontFamily: "Inter_700Bold",
  },
  captionToggle: {
    alignSelf: "flex-start",
    paddingVertical: 2,
  },
  captionToggleText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  standard: {
    borderRadius: 16,
    overflow: "hidden",
    marginBottom: 14,
    borderWidth: 1,
  },
  feed: {
    marginBottom: 28,
  },
  feedImage: {
    width: "100%",
    aspectRatio: 16 / 9,
    justifyContent: "flex-end",
    overflow: "hidden",
  },
  standardImage: {
    height: 150,
    justifyContent: "flex-end",
  },
  standardImageStyle: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  overlay2: {
    ...StyleSheet.absoluteFill,
    opacity: 0.25,
  },
  standardContent: {
    padding: 14,
    gap: 4,
  },
  standardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  standardCategory: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  statsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  ratingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  ratingText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  standardTitle: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    lineHeight: 22,
  },
  metaRow2: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  standardMeta: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
  },
  topActionsRow: {
    position: "absolute",
    top: 10,
    right: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  actionBtnCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  viewsInsightBadge: {
    position: "absolute",
    bottom: 10,
    left: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  viewsInsightBadgeText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  sharePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  sharePillText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  compactShareBtn: {
    padding: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  shareOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.48)",
    justifyContent: "flex-end",
  },
  shareCard: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 24,
    maxHeight: "82%",
    gap: 12,
    overflow: "hidden",
  },
  shareHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 4,
  },
  shareHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  shareTitle: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
  },
  shareCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  shareSearchBox: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
  },
  shareSearchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    padding: 0,
  },
  shareSendAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  shareSendAllText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  shareChatsList: {
    maxHeight: 220,
  },
  shareChatItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  shareChatLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  shareChatAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
  },
  shareChatAvatarFallback: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  shareChatAvatarLetter: {
    color: "#141108",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  shareChatInfo: {
    flex: 1,
    gap: 2,
  },
  shareChatName: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  shareChatDesc: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  shareChatSendBtn: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    minWidth: 64,
    alignItems: "center",
  },
  shareChatSendText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  shareSentRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  shareEmptyChats: {
    paddingVertical: 24,
    alignItems: "center",
  },
  shareEmptyChatsText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
  },
  shareQuickActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 14,
    paddingBottom: 4,
  },
  shareQuickAction: {
    alignItems: "center",
    gap: 6,
  },
  shareQuickActionCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  shareQuickActionLabel: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  optionsOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.48)",
    justifyContent: "flex-end",
  },
  optionsCard: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 32,
    gap: 10,
    overflow: "hidden",
  },
  optionsHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 4,
  },
  optionsHeader: {
    paddingHorizontal: 6,
    paddingBottom: 4,
  },
  optionsEventTitle: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  optionsOrganizer: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  optionsGroup: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  optionsItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  optionsItemLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flex: 1,
  },
  optionsItemText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  optionsCancelBtn: {
    marginTop: 4,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  optionsCancelText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  reportFeedbackBox: {
    alignItems: "center",
    paddingVertical: 24,
    gap: 10,
  },
  reportFeedbackTitle: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
  },
  reportFeedbackSub: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    paddingHorizontal: 20,
    lineHeight: 18,
  },
  hiddenPostCard: {
    width: "100%",
    paddingVertical: 18,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  hiddenPostText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    lineHeight: 18,
  },
  undoBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  undoBtnText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  instaActionPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 6,
    paddingVertical: 6,
    borderRadius: 8,
  },
  instaActionCount: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  insightsHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  insightsIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  insightsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginVertical: 4,
  },
  insightsMetricCard: {
    width: "48%",
    flexGrow: 1,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 4,
  },
  insightsMetricValue: {
    fontSize: 20,
    fontFamily: "Inter_800ExtraBold",
    marginTop: 2,
  },
  insightsMetricLabel: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  insightsEngagementRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 2,
  },
  insightsEngagementLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  insightsEngagementText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  insightsEngagementValue: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  doubleTapHeartOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 8,
  },
});
