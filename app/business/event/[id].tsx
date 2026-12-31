import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { OrganiserAtmosphere } from "@/components/OrganiserAtmosphere";
import { PortalScreenHeader } from "@/components/PortalScreenHeader";
import { InlineError, SectionState } from "@/components/profile/ProfileSection";
import { PromotionSheet } from "@/components/profile/PromotionSheet";
import { VenueMapCanvas } from "@/components/ticketing/VenueMapCanvas";
import { getEventImage } from "@/constants/eventImages";
import { formatEventLocation } from "@/constants/eventPresentation";
import { useAuth } from "@/context/AuthContext";
import { useEvents } from "@/context/EventsContext";
import { useAccountCapabilities } from "@/hooks/useAccountCapabilities";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useEventAnalytics } from "@/hooks/useEventAnalytics";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import {
  commentAuthor,
  createEventComment,
  deleteEventComment,
  getEventInteractions,
  listEventComments,
  setCommentLike,
  updateEventComment,
  type EventComment,
} from "@/services/eventInteractionService";
import { describeProfileError } from "@/services/profileService";
import {
  deletePublisherEvent,
  fetchPublisherEvent,
  requestPromotion,
  setPublisherEventStatus,
  type PublisherEvent,
} from "@/services/publisherService";
import {
  getEventTicketingConfig,
  type EventTicketingConfig,
} from "@/services/ticketingService";
import {
  getEventVenueLayout,
  summarizeVenueLayout,
  type VenueLayout,
} from "@/services/venueLayoutService";
import { admissionLabel } from "@/utils/admission";
import { localToday } from "@/utils/dates";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const INITIAL_VISIBLE_COMMENTS = 5;

function formatDate(date: string) {
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatRelativeTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d`;
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "E";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function renderMentionText(
  body: string,
  textColor: string,
  mentionColor: string,
): React.ReactNode {
  const match = body.match(/^(@[^\s]+(?:\s+[^\s]+)?)\s+([\s\S]+)$/);
  // Highlight leading @mention token in Eventis brand blue.
  const singleMatch = body.match(/^(@\S+)([\s\S]*)$/);
  const chosen =
    body.startsWith("@") && singleMatch ? singleMatch : match;
  if (!chosen) {
    return <Text style={[styles.commentBody, { color: textColor }]}>{body}</Text>;
  }
  return (
    <Text style={[styles.commentBody, { color: textColor }]}>
      <Text style={{ color: mentionColor, fontFamily: "Inter_600SemiBold" }}>{chosen[1]}</Text>
      {chosen[2]}
    </Text>
  );
}

/** Publisher's workspace for one event: live performance, quick controls, and admin comment replies. */
export default function ManageEventScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const palette = useOrganiserPalette();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const { refreshEvents } = useEvents(false);
  const { canPromote } = useAccountCapabilities();
  const analytics = useEventAnalytics(30);

  const [event, setEvent] = useState<PublisherEvent | undefined>();
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"status" | "delete" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [ticketingConfig, setTicketingConfig] = useState<EventTicketingConfig | null>(null);
  const [venueLayout, setVenueLayout] = useState<VenueLayout | null>(null);

  // Live engagement & comments state
  const [liveLikes, setLiveLikes] = useState<number | null>(null);
  const [liveCommentCount, setLiveCommentCount] = useState<number | null>(null);
  const [comments, setComments] = useState<EventComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [showAllComments, setShowAllComments] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [replyingTo, setReplyingTo] = useState<{ id: string; name: string } | null>(null);
  const [editingComment, setEditingComment] = useState<EventComment | null>(null);
  const [postingComment, setPostingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const [likedCommentIds, setLikedCommentIds] = useState<Record<string, boolean>>({});
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const loadCommentsAndInteractions = useCallback(async (eventId: string) => {
    if (!UUID.test(eventId)) return;
    setLoadingComments(true);
    setCommentError(null);
    try {
      const [interactionsRes, commentsRes] = await Promise.allSettled([
        getEventInteractions(eventId),
        listEventComments(eventId, 1),
      ]);
      if (interactionsRes.status === "fulfilled") {
        setLiveLikes(interactionsRes.value.likeCount ?? 0);
        setLiveCommentCount(interactionsRes.value.commentCount ?? 0);
      }
      if (commentsRes.status === "fulfilled") {
        // Show newest comments first so admins immediately see recent attendee questions.
        const sorted = [...commentsRes.value.items].sort(
          (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0),
        );
        setComments(sorted);
        setLiveCommentCount(commentsRes.value.total);
        const initialLiked: Record<string, boolean> = {};
        for (const c of sorted) {
          if (c.liked) initialLiked[c.id] = true;
        }
        setLikedCommentIds((prev) => ({ ...initialLiked, ...prev }));
      } else {
        setCommentError("Couldn't load comments right now.");
      }
    } finally {
      setLoadingComments(false);
    }
  }, []);

  const load = useCallback(async () => {
    if (!user || !id) {
      setIsLoading(false);
      return;
    }
    setLoadError(null);
    try {
      const loaded = await fetchPublisherEvent(user.id, id);
      setEvent(loaded);
      if (loaded) {
        void loadCommentsAndInteractions(loaded.id);
        void Promise.all([
          getEventTicketingConfig(loaded.id),
          getEventVenueLayout(loaded.id),
        ]).then(([cfg, layout]) => {
          setTicketingConfig(cfg);
          setVenueLayout(layout);
        });
      }
    } catch (err) {
      setLoadError(describeProfileError(err, "We couldn't load this event."));
    } finally {
      setIsLoading(false);
    }
  }, [user, id, loadCommentsAndInteractions]);

  // Reload after returning from the edit screen.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        load(),
        analytics.refresh(),
        id ? loadCommentsAndInteractions(id) : Promise.resolve(),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const visibleComments = useMemo(
    () => (showAllComments ? comments : comments.slice(0, INITIAL_VISIBLE_COMMENTS)),
    [comments, showAllComments],
  );
  const venueSummary = useMemo(
    () => (venueLayout ? summarizeVenueLayout(venueLayout) : null),
    [venueLayout],
  );
  const effectiveSeatingType =
    ticketingConfig?.seatingType ??
    (venueLayout && venueSummary && venueSummary.totalBookable > 0 ? "reserved" : "standard");
  const showSeatingSection = Boolean(
    event?.isPaid &&
      (effectiveSeatingType === "reserved" ||
        effectiveSeatingType === "mixed" ||
        (venueLayout && venueSummary && venueSummary.totalBookable > 0)),
  );

  if (isLoading || loadError || !event) {
    return (
      <View style={[styles.root, { backgroundColor: palette.canvas }]}>
        <OrganiserAtmosphere />
        <PortalScreenHeader title="Manage event" />
        <View style={styles.state}>
          {isLoading ? (
            <SectionState kind="loading" message="Loading event…" />
          ) : loadError ? (
            <SectionState kind="error" message={loadError} onRetry={() => void load()} />
          ) : (
            <SectionState
              kind="empty"
              icon="calendar-outline"
              title="Event not found"
              message="It may have been deleted, or it isn't one of yours."
              actionLabel="Back to organiser overview"
              onAction={() => router.replace("/business/dashboard" as any)}
            />
          )}
        </View>
      </View>
    );
  }

  const today = localToday();
  const isPast = event.date < today;
  const isPaused = event.status === "paused";
  const fill = event.capacity ? Math.min(100, Math.round((event.attendees / event.capacity) * 100)) : 0;
  const locationText = formatEventLocation(event);

  const stats = analytics.stats.get(event.id);
  const views = Math.max(event.viewCount ?? 0, stats?.viewsCount ?? 0);
  const saves = Math.max(event.savesCount ?? 0, stats?.saves ?? 0);
  const likes = liveLikes ?? event.interactions?.likeCount ?? null;
  const totalComments = liveCommentCount ?? event.interactions?.commentCount ?? comments.length;

  const statusMeta = isPaused
    ? { label: "Paused", dot: palette.warning }
    : isPast
    ? { label: "Ended", dot: palette.muted }
    : { label: "Live", dot: palette.positive };

  const metrics = [
    {
      key: "views",
      label: "Views",
      value: views.toLocaleString(),
      icon: "eye-outline" as const,
      color: palette.blue,
    },
    {
      key: "likes",
      label: "Likes",
      value: likes !== null ? likes.toLocaleString() : "—",
      icon: "heart-outline" as const,
      color: palette.danger,
    },
    {
      key: "comments",
      label: "Comments",
      value: totalComments.toLocaleString(),
      icon: "chatbubble-outline" as const,
      color: palette.accent,
    },
    {
      key: "saves",
      label: "Saved",
      value: saves.toLocaleString(),
      icon: "bookmark-outline" as const,
      color: palette.positive,
    },
  ];

  const toggleStatus = async () => {
    if (!user) return;
    setBusy("status");
    setActionError(null);
    try {
      setEvent(
        await setPublisherEventStatus(user.id, event.id, isPaused ? "published" : "paused"),
      );
      void refreshEvents();
      if (Platform.OS !== "web") {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
    } catch (err) {
      setActionError(describeProfileError(err, "We couldn't update this event."));
    } finally {
      setBusy(null);
    }
  };

  const removeEvent = async () => {
    if (!user) return;
    setConfirmDelete(false);
    setBusy("delete");
    setActionError(null);
    try {
      await deletePublisherEvent(user.id, event.id);
      void refreshEvents();
      if (router.canGoBack()) router.back();
      else router.replace("/business/dashboard" as any);
    } catch (err) {
      setActionError(describeProfileError(err, "We couldn't delete this event."));
      setBusy(null);
    }
  };

  const startReply = (comment: EventComment, authorName: string) => {
    if (replyingTo?.id === comment.id) {
      cancelComposerMode();
      return;
    }
    setEditingComment(null);
    setCommentError(null);
    setReplyingTo({ id: comment.id, name: authorName });
    setReplyText("");
    setTimeout(() => inputRef.current?.focus(), 60);
  };

  const startEditComment = (comment: EventComment) => {
    if (editingComment?.id === comment.id) {
      cancelComposerMode();
      return;
    }
    setReplyingTo(null);
    setCommentError(null);
    setEditingComment(comment);
    setReplyText(comment.body);
    setTimeout(() => inputRef.current?.focus(), 60);
  };

  const cancelComposerMode = () => {
    setReplyingTo(null);
    setEditingComment(null);
    setReplyText("");
    setCommentError(null);
  };

  const submitReply = async () => {
    const raw = replyText.trim();
    if (!raw || postingComment) return;
    if (!editingComment && !replyingTo) return;
    setPostingComment(true);
    setCommentError(null);
    try {
      if (editingComment) {
        const updated = await updateEventComment(editingComment.id, raw);
        setComments((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        setEditingComment(null);
      } else if (replyingTo) {
        const mention = `@${replyingTo.name}`;
        const finalBody = raw.toLowerCase().startsWith(mention.toLowerCase())
          ? raw
          : `${mention} ${raw}`;
        const created = await createEventComment(event.id, finalBody);
        // Place the reply right below the comment being replied to so the thread stays readable.
        setComments((prev) => {
          const idx = prev.findIndex((c) => c.id === replyingTo.id);
          if (idx === -1) return [created, ...prev];
          const copy = [...prev];
          copy.splice(idx + 1, 0, created);
          return copy;
        });
        setLiveCommentCount((c) => (c ?? comments.length) + 1);
        setReplyingTo(null);
      }
      setReplyText("");
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    } catch (err) {
      setCommentError(
        describeProfileError(
          err,
          editingComment ? "Couldn't save your edit." : "Couldn't post your reply.",
        ),
      );
    } finally {
      setPostingComment(false);
    }
  };

  const handleToggleCommentLike = (comment: EventComment) => {
    const wasLiked = !!likedCommentIds[comment.id];
    const nextLiked = !wasLiked;
    setLikedCommentIds((prev) => ({ ...prev, [comment.id]: nextLiked }));
    setComments((prev) =>
      prev.map((c) =>
        c.id === comment.id
          ? { ...c, likeCount: Math.max(0, (c.likeCount ?? 0) + (nextLiked ? 1 : -1)) }
          : c,
      ),
    );
    if (Platform.OS !== "web") {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    void setCommentLike(comment.id, nextLiked);
  };

  const handleDeleteComment = async (commentId: string) => {
    if (deletingCommentId) return;
    setDeletingCommentId(commentId);
    setCommentError(null);
    try {
      await deleteEventComment(commentId);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      setLiveCommentCount((c) => Math.max(0, (c ?? comments.length) - 1));
      if (editingComment?.id === commentId) {
        cancelComposerMode();
      }
    } catch (err) {
      setCommentError(describeProfileError(err, "Couldn't delete this comment."));
    } finally {
      setDeletingCommentId(null);
    }
  };

  const previewPill =
    !isPaused && !isPast ? (
      <Pressable
        onPress={() => router.push({ pathname: "/event/[id]", params: { id: event.id } } as any)}
        disabled={!!busy}
        accessibilityRole="button"
        accessibilityLabel="View public event page"
        style={({ pressed }) => [
          styles.headerPreviewPill,
          {
            backgroundColor: palette.blueSoft,
            borderColor: `${palette.blue}38`,
            opacity: pressed ? 0.78 : 1,
          },
        ]}
      >
        <Ionicons name="open-outline" size={14} color={palette.blue} />
        <Text style={[styles.headerPreviewText, { color: palette.blue }]}>Preview</Text>
      </Pressable>
    ) : undefined;

  return (
    <View style={[styles.root, { backgroundColor: palette.canvas }]}>
      <OrganiserAtmosphere />
      <PortalScreenHeader
        title="Manage event"
        subtitle={event.title}
        disabled={!!busy}
        rightSlot={previewPill}
      />

      <KeyboardAvoidingView
        style={styles.kav}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        automaticOffset={Platform.OS === "ios"}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void handleRefresh()}
              tintColor={palette.blue}
            />
          }
        >
          {/* Hero Poster & Live Metrics Card */}
          <View
            style={[
              styles.heroCard,
              { backgroundColor: palette.surface, borderColor: palette.line },
            ]}
          >
            <View style={styles.coverWrap}>
              {event.image && !imgFailed ? (
                <Image
                  source={getEventImage(event.image)}
                  style={styles.coverImg}
                  resizeMode="cover"
                  onError={() => setImgFailed(true)}
                />
              ) : (
                <LinearGradient
                  colors={palette.dark ? ["#1E293B", "#0F172A"] : ["#CBD5E1", "#94A3B8"]}
                  style={styles.coverImg}
                />
              )}

              <LinearGradient
                colors={["rgba(0,0,0,0.40)", "rgba(0,0,0,0.08)", "rgba(0,0,0,0.86)"]}
                locations={[0, 0.4, 1]}
                style={StyleSheet.absoluteFill}
              />

              <View style={styles.coverTopRow}>
                <View style={styles.statusGlassPill}>
                  <View style={[styles.statusDot, { backgroundColor: statusMeta.dot }]} />
                  <Text style={styles.statusGlassText}>{statusMeta.label}</Text>
                </View>

                <View style={styles.coverTopRight}>
                  <View style={styles.categoryGlassPill}>
                    <Text style={styles.categoryGlassText}>{admissionLabel(event)}</Text>
                  </View>
                  {event.category ? (
                    <View style={styles.categoryGlassPill}>
                      <Text style={styles.categoryGlassText}>{event.category}</Text>
                    </View>
                  ) : null}
                </View>
              </View>

              <View style={styles.coverBottom}>
                <Text numberOfLines={2} style={styles.coverTitle}>
                  {event.title}
                </Text>
                <View style={styles.coverMetaRow}>
                  <Ionicons name="calendar-outline" size={12} color="rgba(255,255,255,0.88)" />
                  <Text numberOfLines={1} style={styles.coverMetaText}>
                    {formatDate(event.date)}
                    {event.time ? ` · ${event.time}` : ""}
                  </Text>
                </View>
                {locationText ? (
                  <View style={styles.coverMetaRow}>
                    <Ionicons name="location-outline" size={12} color="rgba(255,255,255,0.82)" />
                    <Text numberOfLines={1} style={styles.coverMetaText}>
                      {locationText}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            <View style={styles.heroBody}>
              {/* 4-column exact live engagement metrics */}
              <View
                style={[
                  styles.metricsBar,
                  { backgroundColor: palette.surfaceRaised, borderColor: palette.line },
                ]}
              >
                {metrics.map((metric, idx) => (
                  <React.Fragment key={metric.key}>
                    {idx > 0 ? (
                      <View style={[styles.metricDivider, { backgroundColor: palette.line }]} />
                    ) : null}
                    <View style={styles.metricCell}>
                      <View style={styles.metricValueRow}>
                        <Ionicons name={metric.icon} size={13} color={metric.color} />
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.8}
                          style={[styles.metricVal, { color: palette.text }]}
                        >
                          {metric.value}
                        </Text>
                      </View>
                      <Text numberOfLines={1} style={[styles.metricLabel, { color: palette.muted }]}>
                        {metric.label}
                      </Text>
                    </View>
                  </React.Fragment>
                ))}
              </View>

              {/* Capacity progress bar when capacity is configured */}
              {event.capacity > 0 ? (
                <View style={styles.capacityBlock}>
                  <View style={styles.capacityHeader}>
                    <Text style={[styles.capacityLabel, { color: palette.muted }]}>
                      Attendance capacity
                    </Text>
                    <Text style={[styles.capacityVal, { color: palette.text }]}>
                      {event.attendees.toLocaleString()} / {event.capacity.toLocaleString()} ({fill}%)
                    </Text>
                  </View>
                  <View style={[styles.capacityTrack, { backgroundColor: palette.surfaceRaised }]}>
                    <View
                      style={[
                        styles.capacityFill,
                        { backgroundColor: palette.blue, width: `${fill}%` },
                      ]}
                    />
                  </View>
                </View>
              ) : null}
            </View>
          </View>

          {actionError ? <InlineError message={actionError} /> : null}

          {/* Compact Quick Controls Grid */}
          <View style={styles.controlsGrid}>
            {!isPast ? (
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: "/business/create-event",
                    params: { id: event.id },
                  } as any)
                }
                disabled={!!busy}
                accessibilityRole="button"
                accessibilityLabel="Edit event details"
                style={({ pressed }) => [
                  styles.controlBtn,
                  {
                    backgroundColor: palette.blue,
                    opacity: pressed ? 0.86 : busy ? 0.55 : 1,
                    transform: [{ scale: pressed ? 0.98 : 1 }],
                  },
                ]}
              >
                <Ionicons name="create-outline" size={16} color={palette.onBlue} />
                <Text style={[styles.controlBtnText, { color: palette.onBlue }]}>Edit details</Text>
              </Pressable>
            ) : null}

            {!isPast ? (
              <Pressable
                onPress={() => void toggleStatus()}
                disabled={!!busy}
                accessibilityRole="button"
                accessibilityLabel={isPaused ? "Resume event" : "Pause event"}
                style={({ pressed }) => [
                  styles.controlBtn,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.line,
                    borderWidth: 1,
                    opacity: pressed ? 0.82 : busy && busy !== "status" ? 0.55 : 1,
                    transform: [{ scale: pressed ? 0.98 : 1 }],
                  },
                ]}
              >
                {busy === "status" ? (
                  <ActivityIndicator size="small" color={palette.blue} />
                ) : (
                  <Ionicons
                    name={isPaused ? "play-outline" : "pause-outline"}
                    size={16}
                    color={isPaused ? palette.positive : palette.warning}
                  />
                )}
                <Text style={[styles.controlBtnText, { color: palette.text }]}>
                  {isPaused ? "Resume" : "Pause"}
                </Text>
              </Pressable>
            ) : null}

            {canPromote && !isPaused && !isPast ? (
              <Pressable
                onPress={() => setPromoting(true)}
                disabled={!!busy}
                accessibilityRole="button"
                accessibilityLabel="Promote event on Home"
                style={({ pressed }) => [
                  styles.controlBtn,
                  {
                    backgroundColor: palette.blueSoft,
                    borderColor: `${palette.blue}38`,
                    borderWidth: 1,
                    opacity: pressed ? 0.82 : busy ? 0.55 : 1,
                    transform: [{ scale: pressed ? 0.98 : 1 }],
                  },
                ]}
              >
                <Ionicons name="megaphone-outline" size={16} color={palette.blue} />
                <Text style={[styles.controlBtnText, { color: palette.blue }]}>Promote</Text>
              </Pressable>
            ) : null}

            <Pressable
              onPress={() =>
                router.push({
                  pathname: "/business/guests/[id]",
                  params: { id: event.id, tab: "venue" },
                } as any)
              }
              disabled={!!busy}
              accessibilityRole="button"
              accessibilityLabel="Open live venue seating dashboard"
              style={({ pressed }) => [
                styles.controlBtn,
                {
                  backgroundColor: "rgba(10, 132, 255, 0.14)",
                  borderColor: "rgba(10, 132, 255, 0.38)",
                  borderWidth: 1,
                  opacity: pressed ? 0.82 : busy ? 0.55 : 1,
                  transform: [{ scale: pressed ? 0.98 : 1 }],
                },
              ]}
            >
              <Ionicons name="cube-outline" size={16} color="#0A84FF" />
              <Text style={[styles.controlBtnText, { color: "#0A84FF" }]}>Venue & Seating</Text>
            </Pressable>

            <Pressable
              onPress={() =>
                router.push({
                  pathname: "/business/guests/[id]",
                  params: { id: event.id },
                } as any)
              }
              disabled={!!busy}
              accessibilityRole="button"
              accessibilityLabel="Open guest list and QR check-in"
              style={({ pressed }) => [
                styles.controlBtn,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.line,
                  borderWidth: 1,
                  opacity: pressed ? 0.82 : busy ? 0.55 : 1,
                  transform: [{ scale: pressed ? 0.98 : 1 }],
                },
              ]}
            >
              <Ionicons name="scan-outline" size={16} color={palette.text} />
              <Text style={[styles.controlBtnText, { color: palette.text }]}>Guests & Check-in</Text>
            </Pressable>

            <Pressable
              onPress={() => setConfirmDelete(true)}
              disabled={!!busy}
              accessibilityRole="button"
              accessibilityLabel="Delete event"
              style={({ pressed }) => [
                styles.controlBtn,
                {
                  backgroundColor: `${palette.danger}16`,
                  borderColor: `${palette.danger}38`,
                  borderWidth: 1,
                  opacity: pressed ? 0.82 : busy && busy !== "delete" ? 0.55 : 1,
                  transform: [{ scale: pressed ? 0.98 : 1 }],
                },
              ]}
            >
              {busy === "delete" ? (
                <ActivityIndicator size="small" color={palette.danger} />
              ) : (
                <Ionicons name="trash-outline" size={16} color={palette.danger} />
              )}
              <Text style={[styles.controlBtnText, { color: palette.danger }]}>Delete</Text>
            </Pressable>
          </View>

          {/* Reserved / Mixed Seating & 3D Floor Plan Preview */}
          {showSeatingSection ? (
            <View
              style={[
                styles.seatingCard,
                { backgroundColor: palette.surface, borderColor: palette.line },
              ]}
            >
              <View style={styles.seatingHeader}>
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={styles.seatingBadgeRow}>
                    <Ionicons name="cube-outline" size={14} color="#0A84FF" />
                    <View style={styles.seatingModePill}>
                      <Text style={styles.seatingModePillText}>
                        {effectiveSeatingType === "mixed"
                          ? "Mixed Seating · Reserved + GA"
                          : "Reserved Seating"}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.seatingTitle, { color: palette.text }]} numberOfLines={1}>
                    {venueLayout?.name || "3D Venue Seating"}
                  </Text>
                  <Text style={[styles.seatingSub, { color: palette.muted }]}>
                    {venueSummary && venueSummary.totalBookable > 0
                      ? `${venueSummary.availableSeats.toLocaleString()} / ${venueSummary.totalSeats.toLocaleString()} seats open · ${venueSummary.availableTables} of ${venueSummary.totalBookable} units available${venueSummary.lowestPrice ? ` · From ${event.currency || "RWF"} ${venueSummary.lowestPrice.toLocaleString()}` : ""}`
                      : "No 3D floor plan attached yet — add one so buyers can pick seats."}
                  </Text>
                </View>
              </View>

              {effectiveSeatingType === "mixed" &&
              ticketingConfig &&
              ticketingConfig.tiers.length > 0 ? (
                <View style={styles.gaTiersBlock}>
                  <Text style={[styles.gaTiersLabel, { color: palette.muted }]}>
                    GENERAL ADMISSION TIERS
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.gaTiersRow}
                  >
                    {ticketingConfig.tiers.map((tier) => (
                      <View
                        key={tier.id}
                        style={[
                          styles.gaTierChip,
                          { backgroundColor: palette.surfaceRaised, borderColor: palette.line },
                        ]}
                      >
                        <Text style={[styles.gaTierName, { color: palette.text }]} numberOfLines={1}>
                          {tier.name}
                        </Text>
                        <Text style={styles.gaTierPrice}>
                          {tier.price > 0
                            ? `${tier.currency || event.currency || "RWF"} ${tier.price.toLocaleString()}`
                            : "Free"}
                        </Text>
                      </View>
                    ))}
                  </ScrollView>
                </View>
              ) : null}

              {venueLayout && venueSummary && venueSummary.totalBookable > 0 ? (
                <VenueMapCanvas
                  layout={venueLayout}
                  mode="select"
                  confirmSelection
                  legendVariant="compact"
                  height={320}
                  showLegend
                />
              ) : null}

              <View style={styles.seatingActionsRow}>
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: "/business/venue-builder",
                      params: { eventId: event.id },
                    } as any)
                  }
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.seatingActionBtn,
                    { backgroundColor: palette.blue, opacity: pressed ? 0.85 : 1 },
                  ]}
                >
                  <Ionicons name="create-outline" size={15} color="#FFFFFF" />
                  <Text style={styles.seatingActionPrimaryText}>
                    {venueLayout ? "Edit 3D Floor Plan" : "Design 3D Venue"}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: "/business/guests/[id]",
                      params: { id: event.id, tab: "venue" },
                    } as any)
                  }
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.seatingActionBtn,
                    {
                      backgroundColor: palette.surfaceRaised,
                      borderColor: palette.line,
                      borderWidth: 1,
                      opacity: pressed ? 0.82 : 1,
                    },
                  ]}
                >
                  <Ionicons name="grid-outline" size={15} color={palette.text} />
                  <Text style={[styles.seatingActionSecondaryText, { color: palette.text }]}>
                    Live Seating
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {/* Comments & Admin Replies Section */}
          <View
            style={[
              styles.commentsCard,
              { backgroundColor: palette.surface, borderColor: palette.line },
            ]}
          >
            <View style={styles.commentsHeader}>
              <View style={styles.commentsTitleRow}>
                <Ionicons name="chatbubbles-outline" size={18} color={palette.blue} />
                <Text style={[styles.commentsTitle, { color: palette.text }]}>
                  Comments &amp; replies
                </Text>
                <View style={[styles.countPill, { backgroundColor: palette.blueSoft }]}>
                  <Text style={[styles.countPillText, { color: palette.blue }]}>
                    {totalComments.toLocaleString()}
                  </Text>
                </View>
              </View>

              <Pressable
                onPress={() => void loadCommentsAndInteractions(event.id)}
                disabled={loadingComments}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Refresh comments"
                style={({ pressed }) => [
                  styles.refreshBtn,
                  { backgroundColor: palette.surfaceRaised, opacity: pressed ? 0.72 : 1 },
                ]}
              >
                {loadingComments ? (
                  <ActivityIndicator size="small" color={palette.blue} />
                ) : (
                  <Ionicons name="refresh-outline" size={15} color={palette.muted} />
                )}
              </Pressable>
            </View>

            {commentError ? (
              <Text style={[styles.commentErrorText, { color: palette.danger }]}>
                {commentError}
              </Text>
            ) : null}

            {/* Comments List (strictly one-by-one inline reply per message) */}
            {loadingComments && comments.length === 0 ? (
              <View style={styles.commentsEmpty}>
                <ActivityIndicator color={palette.blue} />
                <Text style={[styles.commentsEmptySub, { color: palette.muted }]}>
                  Loading comments…
                </Text>
              </View>
            ) : comments.length === 0 ? (
              <View style={styles.commentsEmpty}>
                <Ionicons name="chatbubble-ellipses-outline" size={20} color={palette.muted} />
                <Text style={[styles.commentsEmptySub, { color: palette.muted }]}>
                  No comments yet.
                </Text>
              </View>
            ) : (
              <View style={styles.commentsList}>
                {visibleComments.map((comment, idx) => {
                  const author = commentAuthor(comment, event, user);
                  const isHost = comment.userId === event.ownerId || comment.userId === user?.id;
                  const isOwn = comment.userId === user?.id;
                  const liked = !!likedCommentIds[comment.id];
                  const likeCount = comment.likeCount ?? 0;
                  const isReplyingHere = replyingTo?.id === comment.id;
                  const isEditingHere = editingComment?.id === comment.id;

                  return (
                    <View
                      key={comment.id}
                      style={[
                        styles.commentBlock,
                        idx > 0 && {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: palette.line,
                        },
                      ]}
                    >
                      <View style={styles.commentRow}>
                        {author.photo ? (
                          <Image source={{ uri: author.photo }} style={styles.commentAvatar} />
                        ) : (
                          <View
                            style={[
                              styles.commentAvatarFallback,
                              { backgroundColor: isHost ? palette.blueSoft : palette.surfaceRaised },
                            ]}
                          >
                            <Text
                              style={[
                                styles.commentAvatarInitials,
                                { color: isHost ? palette.blue : palette.muted },
                              ]}
                            >
                              {getInitials(author.name)}
                            </Text>
                          </View>
                        )}

                        <View style={styles.commentMain}>
                          <View style={styles.commentTopLine}>
                            <Text
                              numberOfLines={1}
                              style={[styles.commentAuthor, { color: palette.text }]}
                            >
                              {author.name}
                            </Text>
                            {isHost ? (
                              <View style={[styles.hostBadge, { backgroundColor: palette.blueSoft }]}>
                                <Text style={[styles.hostBadgeText, { color: palette.blue }]}>
                                  Host
                                </Text>
                              </View>
                            ) : null}
                            <Text style={[styles.commentTime, { color: palette.muted }]}>
                              {formatRelativeTime(comment.createdAt)}
                            </Text>
                          </View>

                          {!isEditingHere
                            ? renderMentionText(comment.body, palette.text, palette.blue)
                            : null}

                          <View style={styles.commentActionsRow}>
                            <Pressable
                              onPress={() => startReply(comment, author.name)}
                              hitSlop={6}
                              accessibilityRole="button"
                              accessibilityLabel={
                                isReplyingHere ? "Cancel reply" : `Reply to ${author.name}`
                              }
                              style={({ pressed }) => [
                                styles.commentActionBtn,
                                { opacity: pressed ? 0.7 : 1 },
                              ]}
                            >
                              <Ionicons
                                name={isReplyingHere ? "close-outline" : "return-down-forward-outline"}
                                size={14}
                                color={isReplyingHere ? palette.muted : palette.blue}
                              />
                              <Text
                                style={[
                                  styles.commentActionText,
                                  { color: isReplyingHere ? palette.muted : palette.blue },
                                ]}
                              >
                                {isReplyingHere ? "Cancel" : "Reply"}
                              </Text>
                            </Pressable>

                            <Pressable
                              onPress={() => handleToggleCommentLike(comment)}
                              hitSlop={6}
                              accessibilityRole="button"
                              accessibilityLabel={liked ? "Unlike comment" : "Like comment"}
                              style={({ pressed }) => [
                                styles.commentActionBtn,
                                { opacity: pressed ? 0.7 : 1 },
                              ]}
                            >
                              <Ionicons
                                name={liked ? "heart" : "heart-outline"}
                                size={14}
                                color={liked ? palette.danger : palette.muted}
                              />
                              {likeCount > 0 ? (
                                <Text
                                  style={[
                                    styles.commentActionText,
                                    { color: liked ? palette.danger : palette.muted },
                                  ]}
                                >
                                  {likeCount.toLocaleString()}
                                </Text>
                              ) : null}
                            </Pressable>

                            {isOwn ? (
                              <>
                                <Pressable
                                  onPress={() => startEditComment(comment)}
                                  hitSlop={6}
                                  accessibilityRole="button"
                                  accessibilityLabel={
                                    isEditingHere ? "Cancel edit" : "Edit your comment"
                                  }
                                  style={({ pressed }) => [
                                    styles.commentActionBtn,
                                    { opacity: pressed ? 0.7 : 1 },
                                  ]}
                                >
                                  <Ionicons
                                    name={isEditingHere ? "close-outline" : "create-outline"}
                                    size={14}
                                    color={palette.muted}
                                  />
                                  <Text style={[styles.commentActionText, { color: palette.muted }]}>
                                    {isEditingHere ? "Cancel" : "Edit"}
                                  </Text>
                                </Pressable>

                                <Pressable
                                  onPress={() => void handleDeleteComment(comment.id)}
                                  disabled={deletingCommentId === comment.id}
                                  hitSlop={6}
                                  accessibilityRole="button"
                                  accessibilityLabel="Delete your comment"
                                  style={({ pressed }) => [
                                    styles.commentActionBtn,
                                    { opacity: pressed ? 0.7 : 1 },
                                  ]}
                                >
                                  {deletingCommentId === comment.id ? (
                                    <ActivityIndicator size="small" color={palette.danger} />
                                  ) : (
                                    <Ionicons name="trash-outline" size={13} color={palette.danger} />
                                  )}
                                </Pressable>
                              </>
                            ) : null}
                          </View>

                          {/* Inline composer anchored strictly to this single message */}
                          {isReplyingHere || isEditingHere ? (
                            <View style={styles.inlineReplyWrap}>
                              <View
                                style={[
                                  styles.inlineThreadBar,
                                  { backgroundColor: palette.blue },
                                ]}
                              />
                              <View
                                style={[
                                  styles.composerRow,
                                  {
                                    backgroundColor: palette.surfaceRaised,
                                    borderColor: `${palette.blue}55`,
                                  },
                                ]}
                              >
                                <TextInput
                                  ref={inputRef}
                                  value={replyText}
                                  onChangeText={(v) => {
                                    setCommentError(null);
                                    setReplyText(v);
                                  }}
                                  placeholder={
                                    isEditingHere
                                      ? "Edit your reply…"
                                      : `Reply to ${author.name}…`
                                  }
                                  placeholderTextColor={palette.muted}
                                  multiline
                                  maxLength={500}
                                  style={[styles.composerInput, { color: palette.text }]}
                                  accessibilityLabel={
                                    isEditingHere
                                      ? "Edit your reply"
                                      : `Reply to ${author.name}`
                                  }
                                />

                                <Pressable
                                  onPress={() => void submitReply()}
                                  disabled={!replyText.trim() || postingComment}
                                  accessibilityRole="button"
                                  accessibilityLabel={isEditingHere ? "Save reply" : "Send reply"}
                                  style={({ pressed }) => [
                                    styles.sendBtn,
                                    {
                                      backgroundColor: replyText.trim()
                                        ? palette.blue
                                        : palette.line,
                                      opacity: pressed ? 0.8 : 1,
                                    },
                                  ]}
                                >
                                  {postingComment ? (
                                    <ActivityIndicator size="small" color={palette.onBlue} />
                                  ) : (
                                    <Ionicons
                                      name={isEditingHere ? "checkmark" : "arrow-up"}
                                      size={16}
                                      color={replyText.trim() ? palette.onBlue : palette.muted}
                                    />
                                  )}
                                </Pressable>
                              </View>
                            </View>
                          ) : null}
                        </View>
                      </View>
                    </View>
                  );
                })}

                {comments.length > INITIAL_VISIBLE_COMMENTS ? (
                  <Pressable
                    onPress={() => setShowAllComments((v) => !v)}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.toggleMoreBtn,
                      {
                        backgroundColor: palette.surfaceRaised,
                        borderColor: palette.line,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <Text style={[styles.toggleMoreText, { color: palette.blue }]}>
                      {showAllComments
                        ? "Show fewer comments"
                        : `View all ${comments.length} comments`}
                    </Text>
                    <Ionicons
                      name={showAllComments ? "chevron-up" : "chevron-down"}
                      size={14}
                      color={palette.blue}
                    />
                  </Pressable>
                ) : null}
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <ChatConfirmDialog
        visible={confirmDelete}
        title="Delete this event?"
        description={`"${event.title}" will be removed from your profile and from discovery. This can't be undone.`}
        confirmLabel="Delete event"
        destructive
        onConfirm={() => void removeEvent()}
        onClose={() => setConfirmDelete(false)}
      />

      {canPromote ? (
        <PromotionSheet
          visible={promoting}
          events={[event]}
          initialEventId={event.id}
          onSubmit={(input) => requestPromotion(user!.id, input)}
          onClose={() => setPromoting(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  kav: { flex: 1 },
  state: { padding: 18 },
  content: { paddingHorizontal: 18, paddingTop: 14, gap: 14 },

  headerPreviewPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  headerPreviewText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },

  heroCard: {
    borderRadius: 22,
    borderWidth: 1,
    overflow: "hidden",
  },
  coverWrap: {
    width: "100%",
    height: 176,
    position: "relative",
    justifyContent: "space-between",
  },
  coverImg: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: "100%",
    height: "100%",
  },
  coverTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingTop: 12,
    gap: 8,
  },
  coverTopRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 1,
  },
  statusGlassPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(10, 12, 18, 0.68)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusGlassText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.2,
  },
  categoryGlassPill: {
    backgroundColor: "rgba(10, 12, 18, 0.58)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.16)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  categoryGlassText: {
    color: "rgba(255, 255, 255, 0.92)",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  coverBottom: {
    paddingHorizontal: 14,
    paddingBottom: 13,
    gap: 4,
  },
  coverTitle: {
    color: "#FFFFFF",
    fontSize: 19,
    lineHeight: 24,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  coverMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  coverMetaText: {
    flex: 1,
    color: "rgba(255, 255, 255, 0.86)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },

  heroBody: {
    padding: 13,
    gap: 12,
  },
  metricsBar: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  metricCell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    paddingHorizontal: 2,
  },
  metricDivider: {
    width: StyleSheet.hairlineWidth,
    height: 24,
  },
  metricValueRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  metricVal: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  metricLabel: {
    fontSize: 10.5,
    fontFamily: "Inter_500Medium",
  },

  capacityBlock: { gap: 6 },
  capacityHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  capacityLabel: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  capacityVal: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  capacityTrack: {
    height: 6,
    borderRadius: 999,
    overflow: "hidden",
  },
  capacityFill: {
    height: "100%",
    borderRadius: 999,
  },

  controlsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  controlBtn: {
    flexGrow: 1,
    flexBasis: "46%",
    height: 44,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 14,
  },
  controlBtnText: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },

  commentsCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 15,
    gap: 12,
  },
  commentsHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  commentsTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  commentsTitle: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  countPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  countPillText: {
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  refreshBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },

  inlineReplyWrap: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 8,
    marginTop: 8,
  },
  inlineThreadBar: {
    width: 2.5,
    borderRadius: 999,
    marginVertical: 4,
  },
  composerRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    borderRadius: 20,
    borderWidth: 1,
    paddingLeft: 12,
    paddingRight: 5,
    paddingVertical: 5,
  },
  composerInput: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
    maxHeight: 88,
    paddingTop: 5,
    paddingBottom: 5,
  },
  sendBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  commentErrorText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },

  commentsEmpty: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 20,
    gap: 8,
  },
  commentsEmptyIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  commentsEmptyTitle: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  commentsEmptySub: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    maxWidth: 260,
  },

  commentsList: {
    gap: 0,
  },
  commentBlock: {
    paddingVertical: 12,
  },
  commentRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  commentAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
  },
  commentAvatarFallback: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  commentAvatarInitials: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  commentMain: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  commentTopLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  commentAuthor: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    flexShrink: 1,
  },
  hostBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  hostBadgeText: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.2,
  },
  commentTime: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    marginLeft: "auto",
  },
  commentBody: {
    fontSize: 13.5,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
  },
  commentActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    marginTop: 4,
  },
  commentActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  commentActionText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },

  toggleMoreBtn: {
    marginTop: 6,
    height: 38,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  toggleMoreText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  seatingCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
  seatingHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  seatingBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  seatingModePill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: "rgba(10, 132, 255, 0.16)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.38)",
  },
  seatingModePillText: {
    color: "#64B5FF",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.2,
  },
  seatingTitle: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  seatingSub: {
    fontSize: 12.5,
    lineHeight: 17,
    fontFamily: "Inter_500Medium",
  },
  gaTiersBlock: {
    gap: 6,
  },
  gaTiersLabel: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.7,
  },
  gaTiersRow: {
    flexDirection: "row",
    gap: 8,
  },
  gaTierChip: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 7,
    gap: 2,
    minWidth: 110,
  },
  gaTierName: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  gaTierPrice: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    color: "#64B5FF",
  },
  seatingActionsRow: {
    flexDirection: "row",
    gap: 10,
  },
  seatingActionBtn: {
    flex: 1,
    height: 42,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  seatingActionPrimaryText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  seatingActionSecondaryText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
});
