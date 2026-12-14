import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { OrganiserAtmosphere } from "@/components/OrganiserAtmosphere";
import { OrganiserPortalHeader } from "@/components/OrganiserPortalHeader";
import { getEventImage } from "@/constants/eventImages";
import { formatEventLocation, getEventTiming } from "@/constants/eventPresentation";
import { useEventAnalytics } from "@/hooks/useEventAnalytics";
import { useEventClock } from "@/hooks/useEventClock";
import { useOrganiserEvents } from "@/hooks/useOrganiserEvents";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import { getEventInteractions } from "@/services/eventInteractionService";
import type { PublisherEvent } from "@/services/publisherService";
import { admissionLabel } from "@/utils/admission";

type EventFilter = "all" | "active" | "paused" | "past";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function formatDate(value: string) {
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export default function OrganiserEventsScreen() {
  const palette = useOrganiserPalette();
  const router = useRouter();
  const now = useEventClock();
  const { events, isLoading, hasLoaded, error, refresh } = useOrganiserEvents();
  const analytics = useEventAnalytics(30);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<EventFilter>("all");
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [interactionsById, setInteractionsById] = useState<
    Record<string, { likes: number; comments: number }>
  >({});

  const interactionIdsKey = useMemo(
    () =>
      events
        .map((e) => e.id)
        .filter((id) => UUID.test(id))
        .sort()
        .join(","),
    [events],
  );

  useEffect(() => {
    if (!interactionIdsKey) return;
    let active = true;
    const ids = interactionIdsKey.split(",");
    void Promise.allSettled(
      ids.map(async (id) => {
        const res = await getEventInteractions(id);
        return [id, { likes: res.likeCount ?? 0, comments: res.commentCount ?? 0 }] as const;
      }),
    ).then((results) => {
      if (!active) return;
      const next: Record<string, { likes: number; comments: number }> = {};
      for (const r of results) {
        if (r.status === "fulfilled") {
          next[r.value[0]] = r.value[1];
        }
      }
      if (Object.keys(next).length > 0) {
        setInteractionsById((prev) => ({ ...prev, ...next }));
      }
    });
    return () => {
      active = false;
    };
  }, [interactionIdsKey, refreshTick]);

  const create = () => router.push("/business/create-event");

  const handleRefresh = async () => {
    setRefreshing(true);
    setRefreshTick((t) => t + 1);
    try {
      await Promise.all([refresh(), analytics.refresh()]);
    } finally {
      setRefreshing(false);
    }
  };

  // Sort newest events first and compute real status counts.
  const enriched = useMemo(() => {
    return [...events]
      .sort((a, b) => {
        const aTime = Date.parse(a.createdAt || a.date) || 0;
        const bTime = Date.parse(b.createdAt || b.date) || 0;
        return bTime - aTime;
      })
      .map((event) => {
        const timing = getEventTiming(event, now);
        const isPast = timing.kind === "ended";
        const isPaused = event.status === "paused";
        const bucket: Exclude<EventFilter, "all"> = isPaused
          ? "paused"
          : isPast
          ? "past"
          : "active";
        return { event, timing, bucket };
      });
  }, [events, now]);

  const counts = useMemo(() => {
    let active = 0;
    let paused = 0;
    let past = 0;
    for (const row of enriched) {
      if (row.bucket === "active") active++;
      else if (row.bucket === "paused") paused++;
      else past++;
    }
    return { all: enriched.length, active, paused, past };
  }, [enriched]);

  const visibleRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enriched.filter(({ event, bucket }) => {
      if (filter !== "all" && bucket !== filter) return false;
      if (!q) return true;
      return (
        event.title.toLowerCase().includes(q) ||
        event.category.toLowerCase().includes(q) ||
        formatEventLocation(event).toLowerCase().includes(q)
      );
    });
  }, [enriched, filter, query]);

  const filterTabs: { key: EventFilter; label: string; count: number }[] = [
    { key: "all", label: "All", count: counts.all },
    { key: "active", label: "Active", count: counts.active },
    { key: "paused", label: "Paused", count: counts.paused },
    { key: "past", label: "Past", count: counts.past },
  ];

  const activePillBg = palette.blue;
  const activePillText = palette.onBlue;
  const hasFilters = filter !== "all" || query.trim().length > 0;

  return (
    <View style={[styles.root, { backgroundColor: palette.canvas }]} testID="organiser-events-screen">
      <OrganiserAtmosphere />
      <OrganiserPortalHeader title="My events" />

      <FlatList
        data={visibleRows}
        keyExtractor={({ event }) => event.id}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing || (isLoading && hasLoaded)}
            onRefresh={() => void handleRefresh()}
            tintColor={palette.accent}
          />
        }
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            {/* Search + New Event row */}
            <View style={styles.searchRow}>
              <View
                style={[
                  styles.searchPill,
                  { backgroundColor: palette.surface, borderColor: palette.line },
                ]}
              >
                <Ionicons name="search-outline" size={16} color={palette.muted} />
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search events..."
                  placeholderTextColor={palette.muted}
                  returnKeyType="search"
                  autoCorrect={false}
                  style={[styles.searchInput, { color: palette.text }]}
                  accessibilityLabel="Search your events"
                />
                {query.length > 0 ? (
                  <Pressable
                    onPress={() => setQuery("")}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Clear search"
                  >
                    <Ionicons name="close-circle" size={16} color={palette.muted} />
                  </Pressable>
                ) : null}
              </View>

              <Pressable
                onPress={create}
                accessibilityRole="button"
                accessibilityLabel="Create another event"
                style={({ pressed }) => [
                  styles.newPill,
                  {
                    backgroundColor: palette.blue,
                    opacity: pressed ? 0.85 : 1,
                    transform: [{ scale: pressed ? 0.96 : 1 }],
                  },
                ]}
              >
                <Ionicons name="add" size={18} color={palette.onBlue} />
                <Text style={[styles.newPillText, { color: palette.onBlue }]}>New</Text>
              </Pressable>
            </View>

            {/* Full-width 4-way status filter (no horizontal scroll) */}
            <View
              style={[
                styles.segmentedWrap,
                { backgroundColor: palette.surface, borderColor: palette.line },
              ]}
            >
              {filterTabs.map((tab) => {
                const selected = filter === tab.key;
                return (
                  <Pressable
                    key={tab.key}
                    onPress={() => setFilter(tab.key)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    style={[
                      styles.segmentBtn,
                      selected && { backgroundColor: activePillBg },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.82}
                      style={[
                        styles.segmentText,
                        { color: selected ? activePillText : palette.muted },
                      ]}
                    >
                      {tab.label}
                      {hasLoaded ? ` ${tab.count}` : ""}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        }
        ListEmptyComponent={
          isLoading && !hasLoaded ? (
            <View style={styles.state}>
              <ActivityIndicator color={palette.accent} />
              <Text style={[styles.stateText, { color: palette.muted }]}>Loading events…</Text>
            </View>
          ) : hasFilters && events.length > 0 ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: palette.surface, borderColor: palette.line },
              ]}
            >
              <View style={[styles.emptyIconWrap, { backgroundColor: palette.surfaceRaised }]}>
                <Ionicons name="search-outline" size={24} color={palette.muted} />
              </View>
              <Text style={[styles.emptyTitle, { color: palette.text }]}>No matching events</Text>
              <Text style={[styles.emptyText, { color: palette.muted }]}>
                Try another keyword or switch back to All events.
              </Text>
              <Pressable
                onPress={() => {
                  setQuery("");
                  setFilter("all");
                }}
                accessibilityRole="button"
                style={[styles.emptyBtn, { backgroundColor: palette.blueSoft }]}
              >
                <Text style={[styles.emptyBtnText, { color: palette.blue }]}>Reset filters</Text>
              </Pressable>
            </View>
          ) : (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: palette.surface, borderColor: palette.line },
              ]}
            >
              <View style={[styles.emptyIconWrap, { backgroundColor: palette.blueSoft }]}>
                <Ionicons
                  name={error ? "cloud-offline-outline" : "calendar-outline"}
                  size={26}
                  color={palette.blue}
                />
              </View>
              <Text style={[styles.emptyTitle, { color: palette.text }]}>
                {error ? "Couldn't load your events" : "Create your first event"}
              </Text>
              <Text style={[styles.emptyText, { color: palette.muted }]}>
                {error ??
                  "Add the date, venue and public details. Your event will appear here once published."}
              </Text>
              <Pressable
                onPress={error ? () => void handleRefresh() : create}
                accessibilityRole="button"
                style={[styles.emptyBtn, { backgroundColor: palette.blue }]}
              >
                <Text style={[styles.emptyBtnText, { color: palette.onBlue }]}>
                  {error ? "Try again" : "Post event"}
                </Text>
              </Pressable>
            </View>
          )
        }
        ListFooterComponent={
          error && events.length ? (
            <Pressable
              onPress={() => void handleRefresh()}
              accessibilityRole="button"
              style={styles.state}
            >
              <Text style={[styles.stateText, { color: palette.danger }]}>
                {error} Tap to retry.
              </Text>
            </Pressable>
          ) : undefined
        }
        renderItem={({ item: { event, bucket } }) => {
          const stats = analytics.stats.get(event.id);
          const liveInteractions = interactionsById[event.id];
          const views = Math.max(event.viewCount ?? 0, stats?.viewsCount ?? 0);
          const likes = liveInteractions?.likes ?? event.interactions?.likeCount ?? null;
          const comments = liveInteractions?.comments ?? event.interactions?.commentCount ?? null;
          const saves = Math.max(event.savesCount ?? 0, stats?.saves ?? 0);
          return (
            <EventWorkspaceCard
              event={event}
              bucket={bucket}
              views={views}
              likes={likes}
              comments={comments}
              saves={saves}
              onEdit={() =>
                router.push({ pathname: "/business/create-event", params: { id: event.id } })
              }
              onGuests={() =>
                router.push({ pathname: "/business/guests/[id]", params: { id: event.id } })
              }
              onManage={() =>
                router.push({ pathname: "/business/event/[id]", params: { id: event.id } })
              }
            />
          );
        }}
      />
    </View>
  );
}

function EventWorkspaceCard({
  event,
  bucket,
  views,
  likes,
  comments,
  saves,
  onEdit,
  onGuests,
  onManage,
}: {
  event: PublisherEvent;
  bucket: "active" | "paused" | "past";
  views: number;
  likes: number | null;
  comments: number | null;
  saves: number;
  onEdit: () => void;
  onGuests: () => void;
  onManage: () => void;
}) {
  const palette = useOrganiserPalette();
  const [imgFailed, setImgFailed] = useState(false);

  const statusMeta =
    bucket === "paused"
      ? { label: "Paused", dot: palette.warning }
      : bucket === "past"
      ? { label: "Ended", dot: palette.muted }
      : { label: "Published", dot: palette.positive };

  const locationText = formatEventLocation(event);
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
      value: comments !== null ? comments.toLocaleString() : "—",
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

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: palette.surface, borderColor: palette.line },
      ]}
    >
      {/* Hero Poster Cover */}
      <Pressable
        onPress={onManage}
        accessibilityRole="button"
        accessibilityLabel={`Manage ${event.title}`}
        style={({ pressed }) => [styles.coverWrap, pressed && { opacity: 0.94 }]}
      >
        {event.image && !imgFailed ? (
          <Image
            source={getEventImage(event.image)}
            style={styles.coverImg}
            resizeMode="cover"
            onError={() => setImgFailed(true)}
            accessibilityLabel={`${event.title} poster`}
          />
        ) : (
          <LinearGradient
            colors={palette.dark ? ["#1E293B", "#0F172A"] : ["#CBD5E1", "#94A3B8"]}
            style={styles.coverImg}
          />
        )}

        <LinearGradient
          colors={["rgba(0,0,0,0.42)", "rgba(0,0,0,0.08)", "rgba(0,0,0,0.82)"]}
          locations={[0, 0.42, 1]}
          style={StyleSheet.absoluteFill}
        />

        {/* Top badges */}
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

        {/* Bottom title + date/location over dark gradient */}
        <View style={styles.coverBottom}>
          <Text numberOfLines={1} style={styles.coverTitle}>
            {event.title}
          </Text>
          <View style={styles.coverMetaRow}>
            <Ionicons name="calendar-outline" size={12} color="rgba(255,255,255,0.86)" />
            <Text numberOfLines={1} style={styles.coverMetaText}>
              {formatDate(event.date)}
              {event.time ? ` · ${event.time}` : ""}
              {locationText ? ` · ${locationText}` : ""}
            </Text>
          </View>
        </View>
      </Pressable>

      {/* Card Body: All 4 exact live stats + full-rounded Edit / Manage pills */}
      <View style={styles.cardBody}>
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

        <View style={styles.actionsRow}>
          <Pressable
            onPress={onEdit}
            accessibilityRole="button"
            accessibilityLabel={`Edit ${event.title}`}
            style={({ pressed }) => [
              styles.actionBtn,
              {
                backgroundColor: palette.blue,
                opacity: pressed ? 0.85 : 1,
                transform: [{ scale: pressed ? 0.97 : 1 }],
              },
            ]}
          >
            <Ionicons name="create-outline" size={15} color={palette.onBlue} />
            <Text style={[styles.actionBtnPrimaryText, { color: palette.onBlue }]}>Edit</Text>
          </Pressable>

          <Pressable
            onPress={onGuests}
            accessibilityRole="button"
            accessibilityLabel={`Guests and check-in for ${event.title}`}
            style={({ pressed }) => [
              styles.actionBtn,
              {
                backgroundColor: "rgba(245, 184, 46, 0.14)",
                borderColor: "rgba(245, 184, 46, 0.34)",
                borderWidth: 1,
                opacity: pressed ? 0.8 : 1,
                transform: [{ scale: pressed ? 0.97 : 1 }],
              },
            ]}
          >
            <Ionicons name="scan-outline" size={15} color="#F5B82E" />
            <Text style={[styles.actionBtnSecondaryText, { color: "#F5B82E" }]}>
              Guests
            </Text>
          </Pressable>

          <Pressable
            onPress={onManage}
            accessibilityRole="button"
            accessibilityLabel={`Manage ${event.title}`}
            style={({ pressed }) => [
              styles.actionBtn,
              {
                backgroundColor: palette.surfaceRaised,
                borderColor: palette.line,
                borderWidth: StyleSheet.hairlineWidth,
                opacity: pressed ? 0.8 : 1,
                transform: [{ scale: pressed ? 0.97 : 1 }],
              },
            ]}
          >
            <Ionicons name="options-outline" size={15} color={palette.text} />
            <Text style={[styles.actionBtnSecondaryText, { color: palette.text }]}>
              Manage
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 118, gap: 14 },
  headerBlock: { gap: 10 },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchPill: {
    flex: 1,
    height: 42,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    paddingVertical: 6,
  },
  newPill: {
    height: 42,
    borderRadius: 999,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  newPillText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  segmentedWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 999,
    borderWidth: 1,
    padding: 3,
    gap: 2,
  },
  segmentBtn: {
    flex: 1,
    height: 32,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  segmentText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  state: {
    minHeight: 120,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  stateText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  emptyCard: {
    marginTop: 12,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 24,
    paddingVertical: 30,
    alignItems: "center",
    gap: 10,
  },
  emptyIconWrap: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  emptyTitle: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  emptyText: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    maxWidth: 280,
  },
  emptyBtn: {
    marginTop: 4,
    height: 40,
    borderRadius: 999,
    paddingHorizontal: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyBtnText: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  card: {
    borderRadius: 22,
    borderWidth: 1,
    overflow: "hidden",
  },
  coverWrap: {
    width: "100%",
    height: 158,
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
    paddingBottom: 12,
    gap: 4,
  },
  coverTitle: {
    color: "#FFFFFF",
    fontSize: 17,
    lineHeight: 22,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.25,
  },
  coverMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  coverMetaText: {
    flex: 1,
    color: "rgba(255, 255, 255, 0.85)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  cardBody: {
    padding: 13,
    gap: 12,
  },
  metricsBar: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 9,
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
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  metricLabel: {
    fontSize: 10.5,
    fontFamily: "Inter_500Medium",
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  actionBtn: {
    flex: 1,
    height: 38,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  actionBtnPrimaryText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  actionBtnSecondaryText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
});
