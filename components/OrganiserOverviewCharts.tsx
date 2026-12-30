import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from "react-native";
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient as SvgLinearGradient,
  Path,
  Stop,
} from "react-native-svg";

import {
  OrganiserAllPostsModal,
  PostPerformanceRow,
  type PostAnalyticsSummary,
} from "@/components/OrganiserAllPostsModal";
import { getEventImage } from "@/constants/eventImages";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import type { EventAnalyticsOverview } from "@/services/eventAnalyticsService";
import { getEventInteractions } from "@/services/eventInteractionService";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VIEWS_COLOR = "#0A84FF";

interface OrganiserOverviewChartsProps {
  days: 7 | 14 | 30;
  onChangeDays: (days: 7 | 14 | 30) => void;
  overview: EventAnalyticsOverview | null;
  events: {
    id: string;
    title: string;
    image?: string;
    category?: string;
    date?: string;
    createdAt?: string;
    viewCount?: number;
    savesCount?: number;
    interactions?: { commentCount: number; likeCount: number; liked: boolean };
  }[];
  isLoading: boolean;
  error: string | null;
  refreshSignal?: number;
  onRetry: () => void;
  onOpenEvent: (eventId: string) => void;
}

const PERIOD_OPTIONS: readonly (7 | 14 | 30)[] = [7, 14, 30];

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return n.toLocaleString();
}

/** Build a smooth Catmull-Rom / cubic Bezier SVG path through points. */
function buildSmoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function OrganiserOverviewCharts({
  days,
  onChangeDays,
  overview,
  events,
  isLoading,
  error,
  refreshSignal = 0,
  onRetry,
  onOpenEvent,
}: OrganiserOverviewChartsProps) {
  const palette = useOrganiserPalette();
  const insets = useAppSafeAreaInsets();
  const [chartWidth, setChartWidth] = useState(296);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [postPickerOpen, setPostPickerOpen] = useState(false);
  const [postPickerQuery, setPostPickerQuery] = useState("");
  const [allPostsOpen, setAllPostsOpen] = useState(false);
  const [interactionsById, setInteractionsById] = useState<
    Record<string, { comments: number; likes: number }>
  >({});

  // Fetch live database comment & like counts for every organiser post.
  const interactionFetchIds = useMemo(() => {
    const ids = new Set<string>();
    for (const ev of events) {
      if (UUID.test(ev.id)) ids.add(ev.id);
    }
    for (const row of overview?.events ?? []) {
      if (UUID.test(row.eventId)) ids.add(row.eventId);
    }
    return [...ids];
  }, [events, overview?.events]);
  const interactionIdsKey = interactionFetchIds.join(",");

  useEffect(() => {
    if (!interactionIdsKey) return;
    const ids = interactionIdsKey.split(",");
    let cancelled = false;
    (async () => {
      const updates: Record<string, { comments: number; likes: number }> = {};
      const batchSize = 6;
      for (let i = 0; i < ids.length; i += batchSize) {
        if (cancelled) return;
        const chunk = ids.slice(i, i + batchSize);
        const results = await Promise.all(
          chunk.map(async (id) => {
            try {
              const summary = await getEventInteractions(id);
              return [id, { comments: summary.commentCount, likes: summary.likeCount }] as const;
            } catch {
              return null;
            }
          }),
        );
        for (const entry of results) {
          if (entry) updates[entry[0]] = entry[1];
        }
      }
      if (!cancelled && Object.keys(updates).length > 0) {
        setInteractionsById((prev) => ({ ...prev, ...updates }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [interactionIdsKey, overview?.to, refreshSignal]);

  const onChartLayout = (e: LayoutChangeEvent) => {
    const w = Math.floor(e.nativeEvent.layout.width);
    if (w > 40 && Math.abs(w - chartWidth) > 2) setChartWidth(w);
  };

  // Build continuous daily views series padded with zero days so graphs always have clean X axes.
  const series = useMemo(() => {
    const byDate = new Map((overview?.daily ?? []).map((row) => [row.date, row] as const));
    const now = new Date();
    const endUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    return Array.from({ length: days }, (_, index) => {
      const date = new Date(endUtc - (days - index - 1) * 86_400_000);
      const key = date.toISOString().slice(0, 10);
      const row = byDate.get(key);
      return {
        date: key,
        label: date.toLocaleDateString(undefined, {
          day: "numeric",
          month: "short",
          timeZone: "UTC",
        }),
        views: row?.views ?? 0,
      };
    });
  }, [overview, days]);

  const values = useMemo(() => series.map((item) => item.views), [series]);
  const periodTotal = useMemo(() => values.reduce((sum, v) => sum + v, 0), [values]);
  const peakValue = useMemo(() => Math.max(0, ...values), [values]);
  const activeColor = VIEWS_COLOR;

  // Chart geometry
  const chartHeight = 148;
  const padTop = 14;
  const padBottom = 10;
  const padX = 8;
  const innerW = Math.max(40, chartWidth - padX * 2);
  const innerH = chartHeight - padTop - padBottom;
  const scaleMax = Math.max(1, peakValue);

  const points = useMemo(() => {
    const count = values.length;
    return values.map((val, i) => {
      const x =
        count <= 1
          ? padX + innerW / 2
          : padX + (i / (count - 1)) * innerW;
      const y =
        peakValue === 0
          ? padTop + innerH
          : padTop + innerH - (val / scaleMax) * innerH;
      return { x, y, value: val };
    });
  }, [values, innerW, innerH, peakValue, scaleMax]);

  const linePath = useMemo(() => buildSmoothPath(points), [points]);
  const areaPath = useMemo(() => {
    if (points.length === 0) return "";
    const first = points[0];
    const last = points[points.length - 1];
    const baseline = padTop + innerH;
    return `${linePath} L ${last.x.toFixed(1)} ${baseline.toFixed(1)} L ${first.x.toFixed(1)} ${baseline.toFixed(1)} Z`;
  }, [linePath, points, innerH]);

  const clampedSelected =
    selectedIndex !== null && selectedIndex < series.length ? selectedIndex : null;
  const activePoint = clampedSelected !== null ? points[clampedSelected] : null;
  const activeDay = clampedSelected !== null ? series[clampedSelected] : null;

  // All posts views horizontal bar chart (merges workspace events + server analytics rows so no post is missed)
  const allPosts = useMemo(() => {
    const byId = new Map<
      string,
      PostAnalyticsSummary & { likes: number; shares: number; sortTimestamp: number }
    >();
    const parseTime = (value?: string) => {
      if (!value) return 0;
      const ms = Date.parse(value);
      return Number.isFinite(ms) ? ms : 0;
    };
    for (const ev of events) {
      const liveInteractions = interactionsById[ev.id];
      const comments = liveInteractions?.comments ?? ev.interactions?.commentCount ?? 0;
      const likes = liveInteractions?.likes ?? ev.interactions?.likeCount ?? 0;
      byId.set(ev.id, {
        id: ev.id,
        title: ev.title,
        image: ev.image,
        category: ev.category,
        views: ev.viewCount ?? 0,
        periodViews: 0,
        clicks: 0,
        comments,
        likes,
        shares: 0,
        saves: ev.savesCount ?? 0,
        sortTimestamp: parseTime(ev.createdAt) || parseTime(ev.date),
      });
    }
    for (const row of overview?.events ?? []) {
      const existing = byId.get(row.eventId);
      const liveInteractions = interactionsById[row.eventId];
      const comments = liveInteractions?.comments ?? existing?.comments ?? 0;
      const likes = liveInteractions?.likes ?? existing?.likes ?? 0;
      byId.set(row.eventId, {
        id: row.eventId,
        title: existing?.title || row.title,
        image: existing?.image,
        category: existing?.category,
        views: Math.max(existing?.views ?? 0, row.viewsCount),
        periodViews: row.counts.VIEW ?? 0,
        clicks: (row.counts.CLICK ?? 0) + (row.counts.WEBSITE_CLICK ?? 0),
        comments,
        likes,
        shares: row.counts.SHARE ?? 0,
        saves: Math.max(existing?.saves ?? 0, row.saves),
        sortTimestamp: existing?.sortTimestamp ?? 0,
      });
    }
    const items = [...byId.values()];
    const ranked = [...items].sort(
      (a, b) =>
        b.views - a.views ||
        b.clicks - a.clicks ||
        b.comments - a.comments ||
        b.saves - a.saves ||
        a.title.localeCompare(b.title),
    );
    const latestFirst = [...items].sort(
      (a, b) => b.sortTimestamp - a.sortTimestamp || a.title.localeCompare(b.title),
    );
    const maxViews = Math.max(1, ...ranked.map((r) => r.views));
    const summedViews = ranked.reduce((sum, r) => sum + r.views, 0);
    const totalViews = Math.max(overview?.eventViews ?? 0, summedViews);
    const summedSaves = ranked.reduce((sum, r) => sum + r.saves, 0);
    const totalSaves = Math.max(overview?.savedEvents ?? 0, summedSaves);
    const totalComments = ranked.reduce((sum, r) => sum + r.comments, 0);
    const totalLikes = ranked.reduce((sum, r) => sum + r.likes, 0);
    const avgViews = ranked.length > 0 ? Math.round(totalViews / ranked.length) : 0;
    return {
      ranked,
      latestFirst,
      topFive: ranked.slice(0, 5),
      maxViews,
      totalViews,
      totalSaves,
      totalComments,
      totalLikes,
      avgViews,
    };
  }, [events, overview, interactionsById]);

  const selectedPost = useMemo(
    () => (selectedPostId ? allPosts.ranked.find((p) => p.id === selectedPostId) ?? null : null),
    [allPosts.ranked, selectedPostId],
  );

  // Dropdown always shows the latest published posts at the top.
  const pickerPosts = useMemo(() => {
    const q = postPickerQuery.trim().toLowerCase();
    if (!q) return allPosts.latestFirst;
    return allPosts.latestFirst.filter((p) => p.title.toLowerCase().includes(q));
  }, [allPosts.latestFirst, postPickerQuery]);

  // Engagement breakdown: switches cleanly between ALL posts combined and any single selected post
  const engagementSegments = useMemo(() => {
    const totals = overview?.totals;
    const views = selectedPost ? selectedPost.views : allPosts.totalViews;
    const likes = selectedPost ? selectedPost.likes : allPosts.totalLikes;
    const saves = selectedPost
      ? selectedPost.saves
      : Math.max(allPosts.totalSaves, totals?.SAVE ?? 0);
    const comments = selectedPost ? selectedPost.comments : allPosts.totalComments;
    const shares = selectedPost ? selectedPost.shares : totals?.SHARE ?? 0;
    const clicks = selectedPost
      ? selectedPost.clicks
      : (totals?.CLICK ?? 0) + (totals?.WEBSITE_CLICK ?? 0);
    const raw = [
      { key: "views", label: "Views", value: views, color: "#0A84FF" },
      { key: "likes", label: "Likes", value: likes, color: "#F43F5E" },
      { key: "comments", label: "Comments", value: comments, color: "#EC4899" },
      { key: "saves", label: "Saves", value: saves, color: "#10B981" },
      { key: "shares", label: "Shares", value: shares, color: "#A855F7" },
      { key: "clicks", label: "Clicks", value: clicks, color: "#0A84FF" },
    ];
    const total = raw.reduce((sum, item) => sum + item.value, 0);
    return { items: raw, total };
  }, [
    overview,
    selectedPost,
    allPosts.totalViews,
    allPosts.totalLikes,
    allPosts.totalSaves,
    allPosts.totalComments,
  ]);

  // Donut SVG math
  const donutSize = 116;
  const strokeWidth = 14;
  const radius = (donutSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  const surfaceStyle = {
    backgroundColor: palette.surface,
    borderColor: palette.line,
  };

  return (
    <View style={styles.wrapper}>
      {/* Section Header + Period selector pills */}
      <View style={styles.sectionHeaderRow}>
        <Text accessibilityRole="header" style={[styles.sectionTitle, { color: palette.text }]}>
          Performance
        </Text>
        <View style={styles.periodRow}>
          {PERIOD_OPTIONS.map((p) => {
            const active = p === days;
            return (
              <Pressable
                key={p}
                onPress={() => {
                  setSelectedIndex(null);
                  onChangeDays(p);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[
                  styles.periodPill,
                  {
                    backgroundColor: active
                      ? palette.dark
                        ? "#FFFFFF"
                        : "#0A1022"
                      : palette.surfaceRaised,
                    borderColor: active
                      ? palette.dark
                        ? "#FFFFFF"
                        : "#0A1022"
                      : palette.line,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.periodText,
                    {
                      color: active
                        ? palette.dark
                          ? "#09090B"
                          : "#FFFFFF"
                        : palette.muted,
                    },
                  ]}
                >
                  {p}D
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Error banner */}
      {error && !overview ? (
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          style={[styles.card, surfaceStyle, styles.errorCard]}
        >
          <Ionicons name="cloud-offline-outline" size={22} color={palette.danger} />
          <Text style={[styles.errorText, { color: palette.muted }]}>{error}</Text>
          <Text style={[styles.retryText, { color: palette.blue }]}>Tap to retry</Text>
        </Pressable>
      ) : null}

      {/* Card 1: Overall Views Area/Line Graph */}
      <View style={[styles.card, surfaceStyle]}>
        <View style={styles.cardTopRow}>
          <View style={styles.flex}>
            <Text style={[styles.cardEyebrow, { color: palette.muted }]}>
              {activeDay ? activeDay.label.toUpperCase() : "OVERALL VIEWS"}
            </Text>
            <View style={styles.headlineRow}>
              <Text style={[styles.bigValue, { color: palette.text }]}>
                {isLoading && !overview
                  ? "—"
                  : formatCompact(activePoint ? activePoint.value : allPosts.totalViews)}
              </Text>
              <Text style={[styles.bigUnit, { color: palette.muted }]}>views</Text>
            </View>
            {allPosts.ranked.length > 0 ? (
              <Text style={[styles.postsSummary, { color: palette.muted }]}>
                {formatCompact(periodTotal)} in last {days}d ·{" "}
                {allPosts.ranked.length}{" "}
                {allPosts.ranked.length === 1 ? "post" : "posts"} (avg{" "}
                {formatCompact(allPosts.avgViews)}/post)
              </Text>
            ) : null}
          </View>
          {isLoading && overview ? (
            <ActivityIndicator size="small" color={palette.blue} />
          ) : null}
        </View>

        {/* SVG Smooth Area Chart */}
        <View style={styles.chartCanvas} onLayout={onChartLayout}>
          {isLoading && !overview ? (
            <View style={styles.chartLoader}>
              <ActivityIndicator color={palette.blue} />
            </View>
          ) : (
            <>
              <Svg width={chartWidth} height={chartHeight}>
                <Defs>
                  <SvgLinearGradient id="overviewAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0%" stopColor={activeColor} stopOpacity={0.34} />
                    <Stop offset="100%" stopColor={activeColor} stopOpacity={0.01} />
                  </SvgLinearGradient>
                </Defs>

                {/* Horizontal dashed gridlines */}
                {[0, 0.5, 1].map((ratio) => {
                  const y = padTop + innerH * ratio;
                  return (
                    <Line
                      key={ratio}
                      x1={padX}
                      x2={chartWidth - padX}
                      y1={y}
                      y2={y}
                      stroke={palette.dark ? "rgba(255,255,255,0.08)" : "rgba(10,16,34,0.07)"}
                      strokeWidth={1}
                      strokeDasharray={ratio === 1 ? undefined : "4 4"}
                    />
                  );
                })}

                {/* Area fill */}
                {areaPath ? <Path d={areaPath} fill="url(#overviewAreaGrad)" /> : null}

                {/* Smooth spline line */}
                {linePath ? (
                  <Path
                    d={linePath}
                    fill="none"
                    stroke={activeColor}
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : null}

                {/* Selected vertical guide + active point halo */}
                {activePoint ? (
                  <G>
                    <Line
                      x1={activePoint.x}
                      x2={activePoint.x}
                      y1={padTop}
                      y2={padTop + innerH}
                      stroke={`${activeColor}66`}
                      strokeWidth={1}
                      strokeDasharray="3 3"
                    />
                    <Circle
                      cx={activePoint.x}
                      cy={activePoint.y}
                      r={7}
                      fill={`${activeColor}33`}
                    />
                    <Circle
                      cx={activePoint.x}
                      cy={activePoint.y}
                      r={4}
                      fill={activeColor}
                      stroke={palette.dark ? "#0A0A0C" : "#FFFFFF"}
                      strokeWidth={2}
                    />
                  </G>
                ) : points.length > 0 && peakValue > 0 ? (
                  <Circle
                    cx={points[points.length - 1].x}
                    cy={points[points.length - 1].y}
                    r={4}
                    fill={activeColor}
                    stroke={palette.dark ? "#0A0A0C" : "#FFFFFF"}
                    strokeWidth={2}
                  />
                ) : null}
              </Svg>

              {/* Invisible tap columns for inspecting any day */}
              <View style={styles.tapOverlay}>
                {series.map((day, idx) => (
                  <Pressable
                    key={day.date}
                    onPress={() =>
                      setSelectedIndex((current) => (current === idx ? null : idx))
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`${day.label}: ${day.views} views`}
                    style={styles.tapColumn}
                  />
                ))}
              </View>
            </>
          )}
        </View>

        {/* X-Axis Labels */}
        <View style={styles.axisRow}>
          <Text style={[styles.axisLabel, { color: palette.muted }]}>{series[0]?.label}</Text>
          <Text style={[styles.axisLabel, { color: palette.muted }]}>
            {series[Math.floor(series.length / 2)]?.label}
          </Text>
          <Text style={[styles.axisLabel, { color: palette.muted }]}>
            {series[series.length - 1]?.label}
          </Text>
        </View>
      </View>

      {/* Card 2: Engagement Mix Donut Chart (All Posts or Single Post) */}
      <View style={[styles.card, surfaceStyle]}>
        <View style={styles.cardHeaderSimple}>
          <Text style={[styles.cardTitle, { color: palette.text }]}>Engagement breakdown</Text>
          {selectedPost ? (
            <Pressable
              onPress={() => onOpenEvent(selectedPost.id)}
              accessibilityRole="button"
              accessibilityLabel={`Open ${selectedPost.title}`}
              style={({ pressed }) => [styles.openPostLink, pressed && { opacity: 0.7 }]}
            >
              <Text style={[styles.openPostLinkText, { color: palette.blue }]}>Open post</Text>
              <Ionicons name="chevron-forward" size={12} color={palette.blue} />
            </Pressable>
          ) : (
            <Text style={[styles.cardSubtitle, { color: palette.muted }]}>
              All {allPosts.ranked.length} {allPosts.ranked.length === 1 ? "post" : "posts"}
            </Text>
          )}
        </View>

        {allPosts.ranked.length > 0 ? (
          <Pressable
            onPress={() => {
              setPostPickerQuery("");
              setPostPickerOpen(true);
            }}
            accessibilityRole="button"
            accessibilityLabel={
              selectedPost
                ? `Selected post: ${selectedPost.title}. Tap to change post.`
                : `Selected: All ${allPosts.ranked.length} posts. Tap to select a single post.`
            }
            style={({ pressed }) => [
              styles.dropdownTrigger,
              {
                backgroundColor: palette.surfaceRaised,
                borderColor: palette.line,
                opacity: pressed ? 0.82 : 1,
              },
            ]}
          >
            <View style={styles.dropdownLeft}>
              {selectedPost?.image ? (
                <Image
                  source={getEventImage(selectedPost.image)}
                  style={styles.dropdownThumb}
                  resizeMode="cover"
                />
              ) : (
                <View
                  style={[
                    styles.dropdownIconWrap,
                    { backgroundColor: palette.blueSoft },
                  ]}
                >
                  <Ionicons
                    name={selectedPost ? "calendar-outline" : "layers-outline"}
                    size={14}
                    color={palette.blue}
                  />
                </View>
              )}
              <Text numberOfLines={1} style={[styles.dropdownLabel, { color: palette.text }]}>
                {selectedPost
                  ? selectedPost.title
                  : `All posts (${allPosts.ranked.length})`}
              </Text>
            </View>
            <Ionicons name="chevron-down" size={16} color={palette.muted} />
          </Pressable>
        ) : null}

        <View style={styles.donutLayout}>
          <View style={styles.donutWrap}>
            <Svg width={donutSize} height={donutSize}>
              {/* Background track */}
              <Circle
                cx={donutSize / 2}
                cy={donutSize / 2}
                r={radius}
                fill="none"
                stroke={palette.dark ? "rgba(255,255,255,0.08)" : "rgba(10,16,34,0.07)"}
                strokeWidth={strokeWidth}
              />
              {engagementSegments.total > 0
                ? (() => {
                    let accumulated = 0;
                    return engagementSegments.items.map((seg) => {
                      if (seg.value <= 0) return null;
                      const fraction = seg.value / engagementSegments.total;
                      const segmentLen = Math.max(2, fraction * circumference - 3);
                      const dashOffset = circumference * (1 - accumulated);
                      accumulated += fraction;
                      return (
                        <Circle
                          key={seg.key}
                          cx={donutSize / 2}
                          cy={donutSize / 2}
                          r={radius}
                          fill="none"
                          stroke={seg.color}
                          strokeWidth={strokeWidth}
                          strokeDasharray={`${segmentLen} ${circumference - segmentLen}`}
                          strokeDashoffset={dashOffset}
                          strokeLinecap="round"
                          // On web, react-native-svg turns origin into an attribute React rejects
                          {...(Platform.OS === "web"
                            ? { transform: `rotate(-90 ${donutSize / 2} ${donutSize / 2})` }
                            : { rotation: -90, origin: `${donutSize / 2}, ${donutSize / 2}` })}
                        />
                      );
                    });
                  })()
                : null}
            </Svg>
            <View style={styles.donutCenter} pointerEvents="none">
              <Text style={[styles.donutCenterValue, { color: palette.text }]}>
                {isLoading && !overview ? "—" : engagementSegments.total.toLocaleString()}
              </Text>
              <Text style={[styles.donutCenterLabel, { color: palette.muted }]}>total</Text>
            </View>
          </View>

          <View style={styles.legendCol}>
            {engagementSegments.items.map((seg) => {
              const pct =
                engagementSegments.total > 0
                  ? Math.round((seg.value / engagementSegments.total) * 100)
                  : 0;
              return (
                <View key={seg.key} style={styles.legendRow}>
                  <View style={styles.legendLeft}>
                    <View style={[styles.legendDot, { backgroundColor: seg.color }]} />
                    <Text style={[styles.legendLabel, { color: palette.muted }]}>{seg.label}</Text>
                  </View>
                  <View style={styles.legendRight}>
                    <Text style={[styles.legendValue, { color: palette.text }]}>
                      {isLoading && !overview ? "—" : seg.value.toLocaleString()}
                    </Text>
                    <Text style={[styles.legendPct, { color: palette.muted }]}>
                      {isLoading && !overview ? "—" : `${pct}%`}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      </View>

      {/* Card 3: Top 5 Posts List + Top-Right View More */}
      <View style={[styles.card, surfaceStyle]}>
        <View style={styles.cardHeaderSimple}>
          <Text style={[styles.cardTitle, { color: palette.text }]}>All posts views</Text>
          {allPosts.ranked.length > 0 ? (
            <Pressable
              onPress={() => setAllPostsOpen(true)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="View more posts with search, filters, and pagination"
              style={({ pressed }) => [styles.openPostLink, pressed && { opacity: 0.7 }]}
            >
              <Text style={[styles.openPostLinkText, { color: palette.blue }]}>View more</Text>
              <Ionicons name="chevron-forward" size={13} color={palette.blue} />
            </Pressable>
          ) : null}
        </View>

        {allPosts.topFive.length === 0 ? (
          <Text style={[styles.emptyBarText, { color: palette.muted }]}>
            Publish an event to see how each one performs.
          </Text>
        ) : (
          <View style={styles.topFiveList}>
            {allPosts.topFive.map((item, idx) => {
              const paletteColors = ["#0A84FF", "#FACC15", "#8B5CF6", "#10B981", "#0A84FF"];
              const barColor = paletteColors[idx % paletteColors.length];
              return (
                <PostPerformanceRow
                  key={item.id}
                  item={item}
                  rank={idx + 1}
                  maxMetric={allPosts.maxViews}
                  highlightMetric="views"
                  barColor={barColor}
                  showDivider={idx < allPosts.topFive.length - 1}
                  onPress={() => onOpenEvent(item.id)}
                />
              );
            })}
          </View>
        )}
      </View>

      <OrganiserAllPostsModal
        visible={allPostsOpen}
        posts={allPosts.ranked}
        days={days}
        onChangeDays={onChangeDays}
        onClose={() => setAllPostsOpen(false)}
        onOpenEvent={onOpenEvent}
      />

      {/* Dropdown Post Picker Bottom Sheet */}
      <Modal
        visible={postPickerOpen}
        transparent
        presentationStyle="overFullScreen"
        statusBarTranslucent
        animationType="slide"
        onRequestClose={() => setPostPickerOpen(false)}
      >
        <View style={styles.pickerOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setPostPickerOpen(false)}
            accessibilityRole="button"
            accessibilityLabel="Close post selector"
          />
          <View
            style={[
              styles.pickerSheet,
              {
                backgroundColor: palette.canvas,
                borderColor: palette.line,
                paddingBottom: Math.max(insets.bottom, 16) + 8,
              },
            ]}
          >
            <View style={[styles.pickerHandle, { backgroundColor: palette.line }]} />
            <View style={styles.pickerHeader}>
              <Text style={[styles.pickerTitle, { color: palette.text }]}>Select post</Text>
              <Pressable
                onPress={() => setPostPickerOpen(false)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={[styles.pickerCloseBtn, { backgroundColor: palette.surfaceRaised }]}
              >
                <Ionicons name="close" size={18} color={palette.text} />
              </Pressable>
            </View>

            {allPosts.ranked.length > 4 ? (
              <View
                style={[
                  styles.pickerSearch,
                  { backgroundColor: palette.surface, borderColor: palette.line },
                ]}
              >
                <Ionicons name="search-outline" size={16} color={palette.muted} />
                <TextInput
                  value={postPickerQuery}
                  onChangeText={setPostPickerQuery}
                  placeholder="Search your posts..."
                  placeholderTextColor={palette.muted}
                  style={[styles.pickerSearchInput, { color: palette.text }]}
                  autoCorrect={false}
                />
                {postPickerQuery ? (
                  <Pressable onPress={() => setPostPickerQuery("")} hitSlop={8}>
                    <Ionicons name="close-circle" size={16} color={palette.muted} />
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            <FlatList
              data={pickerPosts}
              keyExtractor={(item) => item.id}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={styles.pickerList}
              ListHeaderComponent={
                !postPickerQuery.trim() ? (
                  <Pressable
                    onPress={() => {
                      setSelectedPostId(null);
                      setPostPickerOpen(false);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: !selectedPost }}
                    style={({ pressed }) => [
                      styles.pickerRow,
                      {
                        backgroundColor: !selectedPost
                          ? palette.blueSoft
                          : "transparent",
                        borderBottomColor: palette.line,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.pickerThumb,
                        { backgroundColor: palette.blueSoft, borderColor: palette.line },
                      ]}
                    >
                      <Ionicons name="layers-outline" size={18} color={palette.blue} />
                    </View>
                    <View style={styles.flex}>
                      <Text style={[styles.pickerRowTitle, { color: palette.text }]}>
                        All posts
                      </Text>
                      <Text style={[styles.pickerRowSub, { color: palette.muted }]}>
                        All {allPosts.ranked.length}{" "}
                        {allPosts.ranked.length === 1 ? "post" : "posts"} ·{" "}
                        {formatCompact(allPosts.totalViews)} views
                      </Text>
                    </View>
                    {!selectedPost ? (
                      <Ionicons name="checkmark-circle" size={20} color={palette.blue} />
                    ) : null}
                  </Pressable>
                ) : undefined
              }
              ListEmptyComponent={
                <Text style={[styles.pickerEmpty, { color: palette.muted }]}>
                  No posts match "{postPickerQuery}".
                </Text>
              }
              renderItem={({ item }) => {
                const active = selectedPost?.id === item.id;
                return (
                  <Pressable
                    onPress={() => {
                      setSelectedPostId(item.id);
                      setPostPickerOpen(false);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [
                      styles.pickerRow,
                      {
                        backgroundColor: active ? palette.blueSoft : "transparent",
                        borderBottomColor: palette.line,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.pickerThumb,
                        { backgroundColor: palette.surfaceRaised, borderColor: palette.line },
                      ]}
                    >
                      {item.image ? (
                        <Image
                          source={getEventImage(item.image)}
                          style={styles.pickerThumbImg}
                          resizeMode="cover"
                        />
                      ) : (
                        <Ionicons name="calendar-outline" size={17} color={palette.muted} />
                      )}
                    </View>
                    <View style={styles.flex}>
                      <Text
                        numberOfLines={1}
                        style={[styles.pickerRowTitle, { color: palette.text }]}
                      >
                        {item.title}
                      </Text>
                      <Text style={[styles.pickerRowSub, { color: palette.muted }]}>
                        {formatCompact(item.views)} views · {formatCompact(item.comments)} comments
                      </Text>
                    </View>
                    {active ? (
                      <Ionicons name="checkmark-circle" size={20} color={palette.blue} />
                    ) : null}
                  </Pressable>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 12 },
  flex: { flex: 1, minWidth: 0 },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  sectionTitle: {
    fontSize: 19,
    lineHeight: 24,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  sectionSubtitle: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  insightsChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 11,
    height: 32,
    borderRadius: 999,
  },
  insightsChipText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  periodRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  periodPill: {
    height: 32,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  periodText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  card: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
  errorCard: {
    alignItems: "center",
    gap: 8,
    paddingVertical: 20,
  },
  errorText: { fontSize: 13, textAlign: "center", fontFamily: "Inter_400Regular" },
  retryText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  cardEyebrow: {
    fontSize: 10.5,
    letterSpacing: 0.7,
    fontFamily: "Inter_600SemiBold",
  },
  headlineRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
    marginTop: 2,
  },
  bigValue: {
    fontSize: 28,
    lineHeight: 34,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.5,
  },
  bigUnit: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  postsSummary: {
    fontSize: 11.5,
    lineHeight: 16,
    fontFamily: "Inter_500Medium",
    marginTop: 2,
  },
  peakBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  peakBadgeText: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  metricRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  metricChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 30,
    paddingHorizontal: 11,
    borderRadius: 999,
    borderWidth: 1,
  },
  metricDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  metricChipText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  chartCanvas: {
    width: "100%",
    height: 148,
    position: "relative",
  },
  chartLoader: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  tapOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
  },
  tapColumn: {
    flex: 1,
    height: "100%",
  },
  axisRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: -6,
  },
  axisLabel: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  cardHeaderSimple: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cardTitle: {
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  cardSubtitle: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  openPostLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  openPostLinkText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  dropdownTrigger: {
    height: 40,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingLeft: 8,
    paddingRight: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  dropdownLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  dropdownThumb: {
    width: 26,
    height: 26,
    borderRadius: 13,
  },
  dropdownIconWrap: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  dropdownLabel: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  pickerOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0, 0, 0, 0.55)",
  },
  pickerSheet: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    maxHeight: "72%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    paddingHorizontal: 18,
    gap: 12,
  },
  pickerHandle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  pickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pickerTitle: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  pickerCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  pickerSearch: {
    height: 40,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  pickerSearchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    paddingVertical: 6,
  },
  pickerList: {
    flexGrow: 0,
  },
  pickerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pickerThumb: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  pickerThumbImg: {
    width: "100%",
    height: "100%",
  },
  pickerRowTitle: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  pickerRowSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  pickerEmpty: {
    textAlign: "center",
    paddingVertical: 28,
    fontSize: 13.5,
    fontFamily: "Inter_400Regular",
  },
  donutLayout: {
    flexDirection: "row",
    alignItems: "center",
    gap: 18,
  },
  donutWrap: {
    width: 116,
    height: 116,
    alignItems: "center",
    justifyContent: "center",
  },
  donutCenter: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
  },
  donutCenterValue: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  donutCenterLabel: {
    fontSize: 10.5,
    fontFamily: "Inter_500Medium",
  },
  legendCol: {
    flex: 1,
    gap: 9,
  },
  legendRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  legendLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendLabel: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  legendRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  legendValue: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  legendPct: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    minWidth: 28,
    textAlign: "right",
  },
  topFiveList: {
    marginTop: -4,
  },
  barList: {
    gap: 12,
  },
  barItem: {
    gap: 6,
  },
  barLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  barTitle: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  barCount: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  barTrack: {
    height: 8,
    borderRadius: 999,
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: 999,
  },
  emptyBarText: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
  },
  viewMoreBtn: {
    marginTop: 4,
    height: 40,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  viewMoreText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
});
