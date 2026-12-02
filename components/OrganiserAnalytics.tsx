import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from "react-native";
import Svg, {
  Circle,
  Defs,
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
import { useEventAnalytics } from "@/hooks/useEventAnalytics";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import { getEventInteractions } from "@/services/eventInteractionService";

type PeriodDays = 7 | 14 | 30;
type ChartMetric = "views" | "impressions" | "actions";

const PERIODS: readonly PeriodDays[] = [7, 14, 30];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const SOURCE_META: Record<
  string,
  { label: string; icon: keyof typeof Ionicons.glyphMap }
> = {
  home: { label: "Home feed", icon: "home-outline" },
  category: { label: "Categories", icon: "grid-outline" },
  search: { label: "Search", icon: "search-outline" },
  details: { label: "Event details", icon: "document-text-outline" },
  stories: { label: "Stories", icon: "camera-outline" },
  direct: { label: "Direct & links", icon: "link-outline" },
};

function formatPercent(numerator: number, denominator: number): string {
  if (denominator <= 0) return "—";
  const pct = (numerator / denominator) * 100;
  return `${pct >= 10 ? pct.toFixed(0) : pct.toFixed(1)}%`;
}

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

export interface OrganiserAnalyticsEventInput {
  id: string;
  title: string;
  image?: string;
  category?: string;
  viewCount?: number;
  savesCount?: number;
  interactions?: { commentCount: number; likeCount: number; liked: boolean };
}

export function OrganiserAnalytics({
  events,
  refreshSignal = 0,
}: {
  events: OrganiserAnalyticsEventInput[];
  refreshSignal?: number;
}) {
  const palette = useOrganiserPalette();
  const router = useRouter();
  const [days, setDays] = useState<PeriodDays>(7);
  const [chartMetric, setChartMetric] = useState<ChartMetric>("views");
  const [selectedDayIdx, setSelectedDayIdx] = useState<number | null>(null);
  const [chartWidth, setChartWidth] = useState(296);
  const [allPostsOpen, setAllPostsOpen] = useState(false);
  const [interactionsById, setInteractionsById] = useState<
    Record<string, { likes: number; comments: number }>
  >({});

  const live = useEventAnalytics(days);
  const seenRefreshSignal = useRef(refreshSignal);

  useEffect(() => {
    if (seenRefreshSignal.current === refreshSignal) return;
    seenRefreshSignal.current = refreshSignal;
    void live.refresh();
  }, [live.refresh, refreshSignal]);

  // Reset selected day highlight whenever timeframe or chart metric changes.
  useEffect(() => {
    setSelectedDayIdx(null);
  }, [days, chartMetric]);

  const overview = live.overview;

  // Fetch live DB likes & comments across all organiser events.
  const interactionIdsKey = useMemo(() => {
    const ids = new Set<string>();
    for (const ev of events) {
      if (UUID.test(ev.id)) ids.add(ev.id);
    }
    for (const row of overview?.events ?? []) {
      if (UUID.test(row.eventId)) ids.add(row.eventId);
    }
    return [...ids].sort().join(",");
  }, [events, overview]);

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
  }, [interactionIdsKey, refreshSignal]);

  const eventStatsMap = useMemo(
    () => new Map((overview?.events ?? []).map((row) => [row.eventId, row] as const)),
    [overview],
  );

  // Exact live DB totals for likes and comments across all organiser posts.
  const socialTotals = useMemo(() => {
    let likes = 0;
    let comments = 0;
    let loaded = 0;
    const ids = new Set<string>();
    for (const ev of events) ids.add(ev.id);
    for (const row of overview?.events ?? []) ids.add(row.eventId);

    for (const id of ids) {
      const liveRow = interactionsById[id];
      const ev = events.find((e) => e.id === id);
      if (liveRow) {
        likes += liveRow.likes;
        comments += liveRow.comments;
        loaded++;
      } else if (ev?.interactions) {
        likes += ev.interactions.likeCount ?? 0;
        comments += ev.interactions.commentCount ?? 0;
        loaded++;
      }
    }
    return {
      likes,
      comments,
      hasData: loaded > 0 || ids.size === 0,
    };
  }, [events, overview, interactionsById]);

  // Daily time series for the interactive SVG spline chart.
  const dailySeries = useMemo(() => {
    const byDate = new Map((overview?.daily ?? []).map((row) => [row.date, row] as const));
    const today = new Date();
    const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    return Array.from({ length: days }, (_, index) => {
      const date = new Date(end - (days - index - 1) * 86_400_000);
      const key = date.toISOString().slice(0, 10);
      const row = byDate.get(key);
      const views = row?.views ?? 0;
      const impressions = row?.impressions ?? 0;
      const actions =
        (row?.clicks ?? 0) +
        (row?.saves ?? 0) +
        (row?.shares ?? 0) +
        (row?.websiteClicks ?? 0);
      return {
        date: key,
        label: date.toLocaleDateString(undefined, {
          day: "numeric",
          month: "short",
          timeZone: "UTC",
        }),
        views,
        impressions,
        actions,
      };
    });
  }, [overview, days]);

  const activeSeriesValues = useMemo(
    () => dailySeries.map((d) => d[chartMetric]),
    [dailySeries, chartMetric],
  );
  const seriesTotal = useMemo(
    () => activeSeriesValues.reduce((sum, n) => sum + n, 0),
    [activeSeriesValues],
  );
  const seriesAvg = days > 0 ? Math.round((seriesTotal / days) * 10) / 10 : 0;

  const chartColor =
    chartMetric === "impressions"
      ? palette.accent
      : chartMetric === "actions"
      ? palette.positive
      : palette.blue;

  const chartHeight = 148;
  const padTop = 16;
  const padBottom = 14;
  const padX = 10;
  const innerWidth = Math.max(120, chartWidth - padX * 2);
  const innerHeight = chartHeight - padTop - padBottom;
  const maxVal = Math.max(1, ...activeSeriesValues);

  const chartPoints = useMemo(() => {
    const count = activeSeriesValues.length;
    return activeSeriesValues.map((val, i) => {
      const x = count <= 1 ? padX + innerWidth / 2 : padX + (i / (count - 1)) * innerWidth;
      const y = padTop + innerHeight - (val / maxVal) * innerHeight;
      return { x, y, value: val };
    });
  }, [activeSeriesValues, innerWidth, innerHeight, maxVal]);

  const linePath = useMemo(() => buildSmoothPath(chartPoints), [chartPoints]);
  const areaPath = useMemo(() => {
    if (chartPoints.length === 0) return "";
    const first = chartPoints[0];
    const last = chartPoints[chartPoints.length - 1];
    const baseline = padTop + innerHeight;
    return `${linePath} L ${last.x.toFixed(1)} ${baseline.toFixed(1)} L ${first.x.toFixed(1)} ${baseline.toFixed(1)} Z`;
  }, [linePath, chartPoints, innerHeight]);

  // Funnel numbers for the selected period.
  const periodImpressions = overview?.totals.IMPRESSION ?? 0;
  const periodViews = overview?.totals.VIEW ?? 0;
  const periodClicks = overview?.totals.CLICK ?? 0;
  const periodSaves = overview?.totals.SAVE ?? 0;
  const periodShares = overview?.totals.SHARE ?? 0;
  const periodWebsiteClicks = overview?.totals.WEBSITE_CLICK ?? 0;
  const periodActions = periodClicks + periodSaves + periodShares + periodWebsiteClicks;

  // Discovery sources sorted highest total first.
  const sourcesList = useMemo(() => {
    const rows = (overview?.sources ?? []).map((src) => {
      const key = (src.source ?? "direct").toLowerCase();
      const meta = SOURCE_META[key] ?? {
        label: src.source ? src.source : "Direct & links",
        icon: "compass-outline" as const,
      };
      const total = src.impressions + src.views;
      return {
        key: src.source ?? "direct",
        label: meta.label,
        icon: meta.icon,
        impressions: src.impressions,
        views: src.views,
        total,
      };
    });
    rows.sort((a, b) => b.total - a.total || b.views - a.views);
    const grandTotal = rows.reduce((s, r) => s + r.total, 0);
    return rows.map((r) => ({
      ...r,
      share: grandTotal > 0 ? Math.round((r.total / grandTotal) * 100) : 0,
    }));
  }, [overview]);

  // Combined PostAnalyticsSummary list for Top 5 + full filterable modal.
  const postSummaries = useMemo<PostAnalyticsSummary[]>(() => {
    const byId = new Map<string, OrganiserAnalyticsEventInput>();
    for (const ev of events) byId.set(ev.id, ev);

    const ids = new Set<string>([...byId.keys(), ...eventStatsMap.keys()]);
    const list: PostAnalyticsSummary[] = [];

    for (const id of ids) {
      const ev = byId.get(id);
      const stats = eventStatsMap.get(id);
      const inter = interactionsById[id];
      const title = ev?.title ?? stats?.title ?? "Untitled event";
      const views = Math.max(ev?.viewCount ?? 0, stats?.viewsCount ?? 0);
      const periodEventViews = stats?.counts.VIEW ?? 0;
      const clicks = (stats?.counts.CLICK ?? 0) + (stats?.counts.WEBSITE_CLICK ?? 0);
      const saves = Math.max(ev?.savesCount ?? 0, stats?.saves ?? 0);
      const comments = inter?.comments ?? ev?.interactions?.commentCount ?? 0;

      list.push({
        id,
        title,
        image: ev?.image,
        category: ev?.category,
        views,
        periodViews: periodEventViews,
        clicks,
        comments,
        saves,
      });
    }

    list.sort((a, b) => b.views - a.views || a.title.localeCompare(b.title));
    return list;
  }, [events, eventStatsMap, interactionsById]);

  const topFive = useMemo(() => postSummaries.slice(0, 5), [postSummaries]);
  const maxTopViews = useMemo(
    () => Math.max(1, ...topFive.map((item) => item.views)),
    [topFive],
  );

  const handleChartLayout = (e: LayoutChangeEvent) => {
    const w = Math.floor(e.nativeEvent.layout.width);
    if (w > 60 && w !== chartWidth) setChartWidth(w);
  };

  const selectedDay = selectedDayIdx !== null ? dailySeries[selectedDayIdx] : null;
  const openEvent = (eventId: string) =>
    router.push({ pathname: "/business/event/[id]", params: { id: eventId } });

  return (
    <View style={styles.root} testID="organiser-analytics">
      {/* Top Range Bar: 7D / 14D / 30D + Refresh */}
      <View style={styles.topControlRow}>
        <View
          style={[
            styles.segmentedWrap,
            { backgroundColor: palette.surface, borderColor: palette.line },
          ]}
        >
          {PERIODS.map((period) => {
            const active = period === days;
            return (
              <Pressable
                key={period}
                onPress={() => setDays(period)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                style={[
                  styles.segmentBtn,
                  active && { backgroundColor: palette.blue },
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    { color: active ? palette.onBlue : palette.muted },
                  ]}
                >
                  {period} Days
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Pressable
          onPress={() => void live.refresh()}
          disabled={live.isLoading}
          accessibilityRole="button"
          accessibilityLabel="Refresh analytics"
          style={({ pressed }) => [
            styles.refreshBtn,
            {
              backgroundColor: palette.surface,
              borderColor: palette.line,
              opacity: pressed ? 0.72 : 1,
            },
          ]}
        >
          {live.isLoading ? (
            <ActivityIndicator size="small" color={palette.blue} />
          ) : (
            <Ionicons name="refresh-outline" size={18} color={palette.blue} />
          )}
        </Pressable>
      </View>

      {live.error ? (
        <Pressable
          onPress={() => void live.refresh()}
          accessibilityRole="button"
          style={[
            styles.errorCard,
            { backgroundColor: palette.surface, borderColor: `${palette.danger}44` },
          ]}
        >
          <Ionicons name="cloud-offline-outline" size={20} color={palette.danger} />
          <View style={styles.flex}>
            <Text style={[styles.errorTitle, { color: palette.text }]}>
              Couldn&apos;t refresh insights
            </Text>
            <Text style={[styles.errorBody, { color: palette.muted }]}>{live.error}</Text>
          </View>
          <View style={[styles.retryPill, { backgroundColor: palette.blueSoft }]}>
            <Text style={[styles.retryPillText, { color: palette.blue }]}>Retry</Text>
          </View>
        </Pressable>
      ) : null}

      {live.isLoading && !overview ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator accessibilityLabel="Loading analytics" color={palette.blue} />
          <Text style={[styles.loadingLabel, { color: palette.muted }]}>
            Loading live analytics…
          </Text>
        </View>
      ) : !overview ? (
        <View
          style={[
            styles.emptyCard,
            { backgroundColor: palette.surface, borderColor: palette.line },
          ]}
        >
          <View style={[styles.emptyIconWrap, { backgroundColor: palette.blueSoft }]}>
            <Ionicons name="analytics-outline" size={24} color={palette.blue} />
          </View>
          <Text style={[styles.emptyTitle, { color: palette.text }]}>Analytics unavailable</Text>
          <Text style={[styles.emptyBody, { color: palette.muted }]}>
            We couldn&apos;t load your live stats right now. Pull down to try again.
          </Text>
        </View>
      ) : (
        <>
          {/* Compact 2x2 Brand-Coded Live KPI Grid */}
          <View style={styles.kpiGrid}>
            <KpiCard
              icon="eye-outline"
              tint={palette.blue}
              label="Total views"
              value={overview.eventViews.toLocaleString()}
              palette={palette}
            />
            <KpiCard
              icon="layers-outline"
              tint={palette.accent}
              label="Impressions"
              value={periodImpressions.toLocaleString()}
              palette={palette}
            />
            <KpiCard
              icon="bookmark-outline"
              tint={palette.positive}
              label="Saved"
              value={overview.savedEvents.toLocaleString()}
              palette={palette}
            />
            <KpiCard
              icon="heart-outline"
              tint={palette.danger}
              label="Likes & comments"
              value={
                socialTotals.hasData
                  ? (socialTotals.likes + socialTotals.comments).toLocaleString()
                  : "—"
              }
              palette={palette}
            />
          </View>

          {/* Interactive Daily Trend SVG Chart + Period Action Strip */}
          <View
            style={[
              styles.card,
              { backgroundColor: palette.surface, borderColor: palette.line },
            ]}
          >
            <View style={styles.cardHeaderRow}>
              <View style={styles.flex}>
                <Text style={[styles.cardTitle, { color: palette.text }]}>Activity trend</Text>
                <Text style={[styles.cardSub, { color: palette.muted }]}>
                  {selectedDay
                    ? `${selectedDay.label} · ${selectedDay[chartMetric].toLocaleString()} ${chartMetric}`
                    : `${seriesTotal.toLocaleString()} in ${days}d · avg ${seriesAvg}/day`}
                </Text>
              </View>
            </View>

            {/* Metric Switcher */}
            <View
              style={[
                styles.miniSegmented,
                { backgroundColor: palette.surfaceRaised, borderColor: palette.line },
              ]}
            >
              {(
                [
                  { key: "views", label: "Views" },
                  { key: "impressions", label: "Impressions" },
                  { key: "actions", label: "Actions" },
                ] as const
              ).map((tab) => {
                const active = chartMetric === tab.key;
                return (
                  <Pressable
                    key={tab.key}
                    onPress={() => setChartMetric(tab.key)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    style={[
                      styles.miniSegBtn,
                      active && { backgroundColor: palette.blue },
                    ]}
                  >
                    <Text
                      style={[
                        styles.miniSegText,
                        { color: active ? palette.onBlue : palette.muted },
                      ]}
                    >
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View onLayout={handleChartLayout} style={styles.chartCanvasWrap}>
              <Svg width={chartWidth} height={chartHeight}>
                <Defs>
                  <SvgLinearGradient id="insightsAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={chartColor} stopOpacity={0.30} />
                    <Stop offset="1" stopColor={chartColor} stopOpacity={0.01} />
                  </SvgLinearGradient>
                </Defs>

                {[0.25, 0.5, 0.75, 1].map((frac) => {
                  const y = padTop + innerHeight * frac;
                  return (
                    <Line
                      key={frac}
                      x1={padX}
                      y1={y}
                      x2={chartWidth - padX}
                      y2={y}
                      stroke={palette.line}
                      strokeWidth={1}
                      strokeDasharray={frac < 1 ? "3,4" : undefined}
                    />
                  );
                })}

                {areaPath ? <Path d={areaPath} fill="url(#insightsAreaGrad)" /> : null}
                {linePath ? (
                  <Path
                    d={linePath}
                    fill="none"
                    stroke={chartColor}
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : null}

                {selectedDayIdx !== null && chartPoints[selectedDayIdx] ? (
                  <>
                    <Line
                      x1={chartPoints[selectedDayIdx].x}
                      y1={padTop}
                      x2={chartPoints[selectedDayIdx].x}
                      y2={padTop + innerHeight}
                      stroke={chartColor}
                      strokeWidth={1}
                      strokeDasharray="3,3"
                    />
                    <Circle
                      cx={chartPoints[selectedDayIdx].x}
                      cy={chartPoints[selectedDayIdx].y}
                      r={6}
                      fill={palette.surface}
                      stroke={chartColor}
                      strokeWidth={2.5}
                    />
                  </>
                ) : chartPoints.length > 0 ? (
                  <Circle
                    cx={chartPoints[chartPoints.length - 1].x}
                    cy={chartPoints[chartPoints.length - 1].y}
                    r={4}
                    fill={chartColor}
                  />
                ) : null}
              </Svg>

              <View style={styles.touchOverlay} pointerEvents="box-none">
                {dailySeries.map((day, idx) => (
                  <Pressable
                    key={day.date}
                    onPress={() => setSelectedDayIdx((prev) => (prev === idx ? null : idx))}
                    accessibilityRole="button"
                    accessibilityLabel={`${day.label}: ${day[chartMetric]} ${chartMetric}`}
                    style={styles.touchColumn}
                  />
                ))}
              </View>
            </View>

            <View style={styles.axisRow}>
              <Text style={[styles.axisText, { color: palette.muted }]}>
                {dailySeries[0]?.label}
              </Text>
              <Text style={[styles.axisText, { color: palette.muted }]}>
                {dailySeries[Math.floor(dailySeries.length / 2)]?.label}
              </Text>
              <Text style={[styles.axisText, { color: palette.muted }]}>
                {dailySeries[dailySeries.length - 1]?.label}
              </Text>
            </View>

            {/* Compact 4-way period action breakdown */}
            <View
              style={[
                styles.actionStrip,
                { backgroundColor: palette.surfaceRaised, borderColor: palette.line },
              ]}
            >
              {[
                { label: "Saves", value: periodSaves, icon: "bookmark-outline" as const, color: palette.positive },
                { label: "Shares", value: periodShares, icon: "share-social-outline" as const, color: palette.accent },
                { label: "Clicks", value: periodClicks, icon: "hand-left-outline" as const, color: palette.warning },
                { label: "Website", value: periodWebsiteClicks, icon: "globe-outline" as const, color: palette.blue },
              ].map((item, idx) => (
                <React.Fragment key={item.label}>
                  {idx > 0 ? (
                    <View style={[styles.stripDivider, { backgroundColor: palette.line }]} />
                  ) : null}
                  <View style={styles.stripCell}>
                    <Ionicons name={item.icon} size={13} color={item.color} />
                    <Text style={[styles.stripVal, { color: palette.text }]}>
                      {item.value.toLocaleString()}
                    </Text>
                    <Text numberOfLines={1} style={[styles.stripLabel, { color: palette.muted }]}>
                      {item.label}
                    </Text>
                  </View>
                </React.Fragment>
              ))}
            </View>
          </View>

          {/* Discovery Sources (shown only when traffic sources exist) */}
          {sourcesList.length > 0 ? (
            <View
              style={[
                styles.card,
                { backgroundColor: palette.surface, borderColor: palette.line },
              ]}
            >
              <View style={styles.cardHeaderRow}>
                <View style={styles.titleWithIcon}>
                  <Ionicons name="compass-outline" size={17} color={palette.blue} />
                  <Text style={[styles.cardTitle, { color: palette.text }]}>Traffic sources</Text>
                </View>
                <Text style={[styles.periodTag, { color: palette.muted }]}>Last {days}d</Text>
              </View>

              <View style={styles.sourcesList}>
                {sourcesList.map((src) => (
                  <View key={src.key} style={styles.sourceRow}>
                    <View style={styles.sourceTop}>
                      <View style={styles.sourceLeft}>
                        <Ionicons name={src.icon} size={14} color={palette.blue} />
                        <Text numberOfLines={1} style={[styles.sourceLabel, { color: palette.text }]}>
                          {src.label}
                        </Text>
                      </View>
                      <Text style={[styles.sourceNumbers, { color: palette.muted }]}>
                        <Text style={{ color: palette.text, fontFamily: "Inter_700Bold" }}>
                          {src.views.toLocaleString()}
                        </Text>{" "}
                        views · {src.share}%
                      </Text>
                    </View>
                    <View style={[styles.barTrack, { backgroundColor: palette.surfaceRaised }]}>
                      <View
                        style={[
                          styles.barFill,
                          {
                            backgroundColor: palette.blue,
                            width: `${src.share > 0 ? Math.max(4, src.share) : 0}%`,
                          },
                        ]}
                      />
                    </View>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {/* Top Events Leaderboard (Top 5 + View More Modal) */}
          <View
            style={[
              styles.card,
              { backgroundColor: palette.surface, borderColor: palette.line },
            ]}
          >
            <View style={styles.cardHeaderRow}>
              <View style={styles.titleWithIcon}>
                <Ionicons name="trophy-outline" size={17} color={palette.blue} />
                <Text style={[styles.cardTitle, { color: palette.text }]}>Top events</Text>
              </View>

              {postSummaries.length > 0 ? (
                <Pressable
                  onPress={() => setAllPostsOpen(true)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="View all event performance"
                  style={({ pressed }) => [
                    styles.viewMoreBtn,
                    { opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <Text style={[styles.viewMoreText, { color: palette.blue }]}>View more</Text>
                  <Ionicons name="chevron-forward" size={14} color={palette.blue} />
                </Pressable>
              ) : null}
            </View>

            {topFive.length === 0 ? (
              <View style={styles.inlineEmpty}>
                <Ionicons name="calendar-outline" size={20} color={palette.muted} />
                <Text style={[styles.inlineEmptyText, { color: palette.muted }]}>
                  Publish an event to track its views, saves, comments and clicks here.
                </Text>
              </View>
            ) : (
              <View style={styles.leaderboardList}>
                {topFive.map((item, idx) => (
                  <PostPerformanceRow
                    key={item.id}
                    item={item}
                    rank={idx + 1}
                    maxMetric={maxTopViews}
                    highlightMetric="views"
                    barColor={palette.blue}
                    showDivider={idx > 0}
                    onPress={() => openEvent(item.id)}
                  />
                ))}
              </View>
            )}
          </View>
        </>
      )}

      <OrganiserAllPostsModal
        visible={allPostsOpen}
        days={days}
        onChangeDays={setDays}
        posts={postSummaries}
        onOpenEvent={(eventId) => {
          setAllPostsOpen(false);
          openEvent(eventId);
        }}
        onClose={() => setAllPostsOpen(false)}
      />
    </View>
  );
}

function KpiCard({
  icon,
  tint,
  label,
  value,
  palette,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  tint: string;
  label: string;
  value: string;
  palette: ReturnType<typeof useOrganiserPalette>;
}) {
  return (
    <View
      style={[
        styles.kpiCard,
        { backgroundColor: palette.surface, borderColor: palette.line },
      ]}
    >
      <View style={styles.kpiTop}>
        <Text numberOfLines={1} style={[styles.kpiLabel, { color: palette.muted }]}>
          {label}
        </Text>
        <Ionicons name={icon} size={15} color={tint} />
      </View>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.78}
        style={[styles.kpiValue, { color: palette.text }]}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 14 },
  flex: { flex: 1, minWidth: 0 },

  topControlRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  segmentedWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 999,
    borderWidth: 1,
    padding: 3,
    gap: 2,
  },
  segmentBtn: {
    flex: 1,
    height: 34,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  refreshBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },

  errorCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  errorTitle: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  errorBody: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  retryPill: {
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  retryPillText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },

  loadingBox: {
    paddingVertical: 48,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  loadingLabel: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },

  emptyCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 28,
    alignItems: "center",
    gap: 8,
  },
  emptyIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  emptyBody: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
    maxWidth: 260,
  },

  kpiGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  kpiCard: {
    flexGrow: 1,
    flexBasis: "46%",
    minWidth: 0,
    borderRadius: 20,
    borderWidth: 1,
    padding: 14,
    gap: 6,
  },
  kpiTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  kpiLabel: {
    flex: 1,
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  kpiValue: {
    fontSize: 25,
    lineHeight: 30,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.5,
  },
  kpiSub: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },

  card: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    gap: 13,
  },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  titleWithIcon: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  cardTitle: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  cardSub: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    marginTop: 2,
  },
  periodTag: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },

  miniSegmented: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 3,
    gap: 2,
  },
  miniSegBtn: {
    flex: 1,
    height: 30,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  miniSegText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },

  chartCanvasWrap: {
    position: "relative",
    width: "100%",
    height: 148,
  },
  touchOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
  },
  touchColumn: {
    flex: 1,
    height: "100%",
  },
  axisRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  axisText: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },

  funnelList: { gap: 11 },
  funnelRow: { gap: 6 },
  funnelTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  funnelLabel: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  funnelRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  funnelVal: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  funnelPct: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
    minWidth: 36,
    textAlign: "right",
  },
  barTrack: {
    height: 7,
    borderRadius: 999,
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: 999,
  },

  actionStrip: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 10,
    paddingHorizontal: 4,
    marginTop: 2,
  },
  stripCell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingHorizontal: 2,
  },
  stripDivider: {
    width: StyleSheet.hairlineWidth,
    height: 28,
  },
  stripVal: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  stripLabel: {
    fontSize: 10.5,
    fontFamily: "Inter_500Medium",
  },

  inlineEmpty: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
  },
  inlineEmptyText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_400Regular",
  },

  sourcesList: { gap: 12 },
  sourceRow: { gap: 6 },
  sourceTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  sourceLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flexShrink: 1,
  },
  sourceLabel: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  sourceNumbers: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },

  viewMoreBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  viewMoreText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  leaderboardList: {
    gap: 0,
  },
});
