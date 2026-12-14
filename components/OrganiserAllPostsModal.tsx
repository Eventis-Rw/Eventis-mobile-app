import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import {
  FlatList,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { getEventImage } from "@/constants/eventImages";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";

export interface PostAnalyticsSummary {
  id: string;
  title: string;
  image?: string;
  category?: string;
  views: number;
  periodViews: number;
  clicks: number;
  comments: number;
  saves: number;
}

type SortKey = "views" | "clicks" | "comments" | "saves" | "title";
type ActivityFilter = "all" | "with_views" | "no_views";

const PAGE_SIZE = 10;
const PERIOD_OPTIONS: readonly (7 | 14 | 30)[] = [7, 14, 30];
const BAR_COLORS = ["#F5B82E", "#FACC15", "#8B5CF6", "#10B981", "#F59E0B", "#EC4899"];

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: "views", label: "Most views" },
  { key: "clicks", label: "Most clicks" },
  { key: "comments", label: "Most comments" },
  { key: "saves", label: "Most saves" },
  { key: "title", label: "A–Z" },
];

const ACTIVITY_OPTIONS: { key: ActivityFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "with_views", label: "Has views" },
  { key: "no_views", label: "No views" },
];

export function formatCompactStat(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return n.toLocaleString();
}

/** Shared modern leaderboard row for a single post's analytics (used in Overview Top 5 + Full Modal). */
export function PostPerformanceRow({
  item,
  rank,
  maxMetric,
  highlightMetric = "views",
  barColor,
  cardMode = false,
  showDivider = false,
  onPress,
}: {
  item: PostAnalyticsSummary;
  rank: number;
  maxMetric: number;
  highlightMetric?: "views" | "clicks" | "comments" | "saves";
  barColor: string;
  cardMode?: boolean;
  showDivider?: boolean;
  onPress: () => void;
}) {
  const palette = useOrganiserPalette();
  const [imgFailed, setImgFailed] = useState(false);

  const primaryVal =
    highlightMetric === "clicks"
      ? item.clicks
      : highlightMetric === "comments"
      ? item.comments
      : highlightMetric === "saves"
      ? item.saves
      : item.views;
  const primaryLabel =
    highlightMetric === "clicks"
      ? "clicks"
      : highlightMetric === "comments"
      ? "comments"
      : highlightMetric === "saves"
      ? "saves"
      : "views";
  const pct =
    primaryVal > 0 ? Math.max(5, Math.round((primaryVal / Math.max(1, maxMetric)) * 100)) : 0;

  const isTopRank = rank === 1;
  const rankBg =
    rank === 1
      ? "#F59E0B"
      : rank === 2
      ? "#94A3B8"
      : rank === 3
      ? "#D97706"
      : palette.dark
      ? "rgba(18, 18, 22, 0.88)"
      : "rgba(10, 16, 34, 0.82)";

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`#${rank} ${item.title}: ${item.views} views, ${item.clicks} clicks, ${item.comments} comments, ${item.saves} saves`}
      style={({ pressed }) => [
        cardMode ? rowStyles.cardRow : rowStyles.flatRow,
        cardMode && {
          backgroundColor: palette.surface,
          borderColor: palette.line,
        },
        !cardMode && showDivider && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: palette.dark
            ? "rgba(255, 255, 255, 0.08)"
            : "rgba(10, 16, 34, 0.07)",
        },
        {
          opacity: pressed ? 0.78 : 1,
          transform: [{ scale: pressed ? 0.99 : 1 }],
        },
      ]}
    >
      {/* Event poster thumbnail with sleek rank pill */}
      <View
        style={[
          rowStyles.thumbWrap,
          {
            backgroundColor: palette.surfaceRaised,
            borderColor: palette.line,
          },
        ]}
      >
        {item.image && !imgFailed ? (
          <Image
            source={getEventImage(item.image)}
            style={rowStyles.thumbImg}
            resizeMode="cover"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <Ionicons name="calendar-outline" size={20} color={palette.muted} />
        )}
        <View style={[rowStyles.rankBadge, { backgroundColor: rankBg }]}>
          <Text style={[rowStyles.rankText, isTopRank && rowStyles.rankTextTop]}>{rank}</Text>
        </View>
      </View>

      {/* Center details + slim progress bar */}
      <View style={rowStyles.body}>
        <View style={rowStyles.topLine}>
          <View style={rowStyles.titleWrap}>
            <Text numberOfLines={1} style={[rowStyles.title, { color: palette.text }]}>
              {item.title}
            </Text>
            <View style={rowStyles.metaRow}>
              <View style={rowStyles.metaChip}>
                <Ionicons name="hand-left-outline" size={11} color={palette.muted} />
                <Text style={[rowStyles.metaText, { color: palette.muted }]}>
                  {formatCompactStat(item.clicks)}
                </Text>
              </View>
              <View style={rowStyles.metaChip}>
                <Ionicons name="chatbubble-outline" size={11} color={palette.muted} />
                <Text style={[rowStyles.metaText, { color: palette.muted }]}>
                  {formatCompactStat(item.comments)}
                </Text>
              </View>
              <View style={rowStyles.metaChip}>
                <Ionicons name="bookmark-outline" size={11} color={palette.muted} />
                <Text style={[rowStyles.metaText, { color: palette.muted }]}>
                  {formatCompactStat(item.saves)}
                </Text>
              </View>
              {item.periodViews > 0 ? (
                <View style={rowStyles.deltaPill}>
                  <Ionicons name="trending-up" size={10} color="#10B981" />
                  <Text style={rowStyles.deltaText}>+{formatCompactStat(item.periodViews)}</Text>
                </View>
              ) : null}
            </View>
          </View>

          {/* Right hero metric + subtle chevron */}
          <View style={rowStyles.rightGroup}>
            <View style={rowStyles.heroMetric}>
              <Text style={[rowStyles.heroMetricValue, { color: palette.text }]}>
                {primaryVal.toLocaleString()}
              </Text>
              <Text style={[rowStyles.heroMetricLabel, { color: palette.muted }]}>
                {primaryLabel}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={15} color={palette.muted} style={{ opacity: 0.6 }} />
          </View>
        </View>
      </View>
    </Pressable>
  );
}

export function OrganiserAllPostsModal({
  visible,
  posts,
  days,
  onChangeDays,
  onClose,
  onOpenEvent,
}: {
  visible: boolean;
  posts: PostAnalyticsSummary[];
  days: 7 | 14 | 30;
  onChangeDays: (days: 7 | 14 | 30) => void;
  onClose: () => void;
  onOpenEvent: (eventId: string) => void;
}) {
  const palette = useOrganiserPalette();
  const insets = useAppSafeAreaInsets();
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("views");
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [openMenu, setOpenMenu] = useState<"sort" | "activity" | null>(null);
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = posts.filter((post) => {
      if (q && !post.title.toLowerCase().includes(q)) return false;
      if (activityFilter === "with_views" && post.views <= 0) return false;
      if (activityFilter === "no_views" && post.views > 0) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === "clicks") return b.clicks - a.clicks || b.views - a.views || a.title.localeCompare(b.title);
      if (sortBy === "comments") return b.comments - a.comments || b.views - a.views || a.title.localeCompare(b.title);
      if (sortBy === "saves") return b.saves - a.saves || b.views - a.views || a.title.localeCompare(b.title);
      if (sortBy === "title") return a.title.localeCompare(b.title);
      return b.views - a.views || b.clicks - a.clicks || a.title.localeCompare(b.title);
    });
  }, [posts, query, sortBy, activityFilter]);

  const totals = useMemo(
    () =>
      filtered.reduce(
        (acc, item) => ({
          views: acc.views + item.views,
          clicks: acc.clicks + item.clicks,
          comments: acc.comments + item.comments,
          saves: acc.saves + item.saves,
        }),
        { views: 0, clicks: 0, comments: 0, saves: 0 },
      ),
    [filtered],
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));

  // Reset to page 1 whenever search, sort, filter, or period changes.
  useEffect(() => {
    setPage(1);
    setOpenMenu(null);
  }, [query, sortBy, activityFilter, days, visible]);

  const activeSortLabel = SORT_OPTIONS.find((o) => o.key === sortBy)?.label ?? "Most views";
  const activeActivityLabel = ACTIVITY_OPTIONS.find((o) => o.key === activityFilter)?.label ?? "All";

  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * PAGE_SIZE;
  const pageItems = useMemo(
    () => filtered.slice(startIndex, startIndex + PAGE_SIZE),
    [filtered, startIndex],
  );

  const highlightMetric: "views" | "clicks" | "comments" | "saves" =
    sortBy === "clicks"
      ? "clicks"
      : sortBy === "comments"
      ? "comments"
      : sortBy === "saves"
      ? "saves"
      : "views";

  const maxMetric = useMemo(() => {
    return Math.max(
      1,
      ...filtered.map((item) =>
        highlightMetric === "clicks"
          ? item.clicks
          : highlightMetric === "comments"
          ? item.comments
          : highlightMetric === "saves"
          ? item.saves
          : item.views,
      ),
    );
  }, [filtered, highlightMetric]);

  const activePillBg = palette.dark ? "#FFFFFF" : "#0A1022";
  const activePillText = palette.dark ? "#09090B" : "#FFFFFF";

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={[styles.root, { backgroundColor: palette.canvas }]}>
        {/* Top Header */}
        <View
          style={[
            styles.header,
            {
              paddingTop: insets.top + 10,
              borderBottomColor: palette.line,
            },
          ]}
        >
          <Pressable
            onPress={onClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close all posts view"
            style={[styles.circleBtn, { backgroundColor: palette.surfaceRaised }]}
          >
            <Ionicons name="chevron-back" size={20} color={palette.text} />
          </Pressable>
          <View style={styles.headerCenter}>
            <Text style={[styles.headerTitle, { color: palette.text }]}>All posts views</Text>
            <Text style={[styles.headerSubtitle, { color: palette.muted }]}>
              {filtered.length} of {posts.length} {posts.length === 1 ? "post" : "posts"}
            </Text>
          </View>
          <View style={styles.periodMiniRow}>
            {PERIOD_OPTIONS.map((p) => {
              const active = p === days;
              return (
                <Pressable
                  key={p}
                  onPress={() => onChangeDays(p)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.miniPeriodPill,
                    {
                      backgroundColor: active ? activePillBg : palette.surfaceRaised,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.miniPeriodText,
                      { color: active ? activePillText : palette.muted },
                    ]}
                  >
                    {p}D
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Search + Filter Controls */}
        <View style={[styles.controlsWrap, { borderBottomColor: palette.line }]}>
          <View
            style={[
              styles.searchPill,
              {
                backgroundColor: palette.surface,
                borderColor: palette.line,
              },
            ]}
          >
            <Ionicons name="search-outline" size={17} color={palette.muted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search posts by title..."
              placeholderTextColor={palette.muted}
              returnKeyType="search"
              autoCorrect={false}
              style={[styles.searchInput, { color: palette.text }]}
              accessibilityLabel="Search posts by title"
            />
            {query.length > 0 ? (
              <Pressable
                onPress={() => setQuery("")}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Ionicons name="close-circle" size={17} color={palette.muted} />
              </Pressable>
            ) : null}
          </View>

          {/* Side-by-side Sort & Filter dropdowns (no horizontal scroll) */}
          <View style={styles.dropdownRow}>
            <Pressable
              onPress={() => setOpenMenu((m) => (m === "sort" ? null : "sort"))}
              accessibilityRole="button"
              accessibilityState={{ expanded: openMenu === "sort" }}
              accessibilityLabel={`Sort posts: ${activeSortLabel}`}
              style={({ pressed }) => [
                styles.controlDropdown,
                {
                  backgroundColor: palette.surface,
                  borderColor: openMenu === "sort" ? palette.blue : palette.line,
                  opacity: pressed ? 0.82 : 1,
                },
              ]}
            >
              <Ionicons name="swap-vertical-outline" size={14} color={palette.muted} />
              <Text numberOfLines={1} style={[styles.controlDropdownText, { color: palette.text }]}>
                {activeSortLabel}
              </Text>
              <Ionicons
                name={openMenu === "sort" ? "chevron-up" : "chevron-down"}
                size={14}
                color={palette.muted}
              />
            </Pressable>

            <Pressable
              onPress={() => setOpenMenu((m) => (m === "activity" ? null : "activity"))}
              accessibilityRole="button"
              accessibilityState={{ expanded: openMenu === "activity" }}
              accessibilityLabel={`Filter posts: ${activeActivityLabel}`}
              style={({ pressed }) => [
                styles.controlDropdown,
                {
                  backgroundColor: palette.surface,
                  borderColor: openMenu === "activity" ? palette.blue : palette.line,
                  opacity: pressed ? 0.82 : 1,
                },
              ]}
            >
              <Ionicons name="funnel-outline" size={13} color={palette.muted} />
              <Text numberOfLines={1} style={[styles.controlDropdownText, { color: palette.text }]}>
                {activeActivityLabel}
              </Text>
              <Ionicons
                name={openMenu === "activity" ? "chevron-up" : "chevron-down"}
                size={14}
                color={palette.muted}
              />
            </Pressable>
          </View>

          {openMenu ? (
            <View
              style={[
                styles.dropdownMenuCard,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.line,
                },
              ]}
            >
              {(openMenu === "sort" ? SORT_OPTIONS : ACTIVITY_OPTIONS).map((opt, idx, list) => {
                const active =
                  openMenu === "sort" ? sortBy === opt.key : activityFilter === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => {
                      if (openMenu === "sort") setSortBy(opt.key as SortKey);
                      else setActivityFilter(opt.key as ActivityFilter);
                      setOpenMenu(null);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [
                      styles.dropdownMenuItem,
                      idx < list.length - 1 && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: palette.line,
                      },
                      {
                        backgroundColor: active ? palette.blueSoft : "transparent",
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.dropdownMenuText,
                        { color: active ? palette.blue : palette.text },
                      ]}
                    >
                      {opt.label}
                    </Text>
                    {active ? (
                      <Ionicons name="checkmark-circle" size={17} color={palette.blue} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {/* Compact live filtered summary strip */}
          <View style={styles.summaryStrip}>
            <View style={[styles.summaryChip, { backgroundColor: palette.surface, borderColor: palette.line }]}>
              <Ionicons name="eye-outline" size={12} color="#F5B82E" />
              <Text style={[styles.summaryChipVal, { color: palette.text }]}>
                {formatCompactStat(totals.views)}
              </Text>
              <Text numberOfLines={1} style={[styles.summaryChipLbl, { color: palette.muted }]}>views</Text>
            </View>
            <View style={[styles.summaryChip, { backgroundColor: palette.surface, borderColor: palette.line }]}>
              <Ionicons name="hand-left-outline" size={12} color="#F59E0B" />
              <Text style={[styles.summaryChipVal, { color: palette.text }]}>
                {formatCompactStat(totals.clicks)}
              </Text>
              <Text numberOfLines={1} style={[styles.summaryChipLbl, { color: palette.muted }]}>clicks</Text>
            </View>
            <View style={[styles.summaryChip, { backgroundColor: palette.surface, borderColor: palette.line }]}>
              <Ionicons name="chatbubble-outline" size={12} color="#EC4899" />
              <Text style={[styles.summaryChipVal, { color: palette.text }]}>
                {formatCompactStat(totals.comments)}
              </Text>
              <Text numberOfLines={1} style={[styles.summaryChipLbl, { color: palette.muted }]}>cmts</Text>
            </View>
            <View style={[styles.summaryChip, { backgroundColor: palette.surface, borderColor: palette.line }]}>
              <Ionicons name="bookmark-outline" size={12} color="#10B981" />
              <Text style={[styles.summaryChipVal, { color: palette.text }]}>
                {formatCompactStat(totals.saves)}
              </Text>
              <Text numberOfLines={1} style={[styles.summaryChipLbl, { color: palette.muted }]}>saves</Text>
            </View>
          </View>
        </View>

        {/* Paginated Posts List */}
        <FlatList
          data={pageItems}
          keyExtractor={(item) => item.id}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(insets.bottom, 16) + 84 },
          ]}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="search-outline" size={28} color={palette.muted} />
              <Text style={[styles.emptyTitle, { color: palette.text }]}>No matching posts</Text>
              <Text style={[styles.emptySubtitle, { color: palette.muted }]}>
                Try clearing your search or changing the filter.
              </Text>
              {query || activityFilter !== "all" ? (
                <Pressable
                  onPress={() => {
                    setQuery("");
                    setActivityFilter("all");
                  }}
                  style={[styles.resetPill, { backgroundColor: palette.blueSoft }]}
                >
                  <Text style={[styles.resetPillText, { color: palette.blue }]}>Reset filters</Text>
                </Pressable>
              ) : null}
            </View>
          }
          renderItem={({ item, index }) => {
            const rank = startIndex + index + 1;
            const barColor = BAR_COLORS[(rank - 1) % BAR_COLORS.length];
            return (
              <PostPerformanceRow
                item={item}
                rank={rank}
                maxMetric={maxMetric}
                highlightMetric={highlightMetric}
                barColor={barColor}
                cardMode
                onPress={() => {
                  onClose();
                  onOpenEvent(item.id);
                }}
              />
            );
          }}
        />

        {/* Bottom Pagination Bar */}
        {filtered.length > 0 ? (
          <View
            style={[
              styles.paginationBar,
              {
                backgroundColor: palette.surface,
                borderTopColor: palette.line,
                paddingBottom: Math.max(insets.bottom, 12),
              },
            ]}
          >
            <Pressable
              disabled={currentPage <= 1}
              onPress={() => setPage((p) => Math.max(1, p - 1))}
              accessibilityRole="button"
              accessibilityLabel="Previous page"
              style={({ pressed }) => [
                styles.pageBtn,
                {
                  backgroundColor: palette.surfaceRaised,
                  opacity: currentPage <= 1 ? 0.35 : pressed ? 0.75 : 1,
                },
              ]}
            >
              <Ionicons name="chevron-back" size={16} color={palette.text} />
              <Text style={[styles.pageBtnText, { color: palette.text }]}>Prev</Text>
            </Pressable>

            <View style={styles.pageCenter}>
              <Text style={[styles.pageInfoTitle, { color: palette.text }]}>
                Page {currentPage} of {totalPages}
              </Text>
              <Text style={[styles.pageInfoSub, { color: palette.muted }]}>
                Showing {startIndex + 1}–{Math.min(startIndex + PAGE_SIZE, filtered.length)} of{" "}
                {filtered.length}
              </Text>
            </View>

            <Pressable
              disabled={currentPage >= totalPages}
              onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
              accessibilityRole="button"
              accessibilityLabel="Next page"
              style={({ pressed }) => [
                styles.pageBtn,
                {
                  backgroundColor: palette.surfaceRaised,
                  opacity: currentPage >= totalPages ? 0.35 : pressed ? 0.75 : 1,
                },
              ]}
            >
              <Text style={[styles.pageBtnText, { color: palette.text }]}>Next</Text>
              <Ionicons name="chevron-forward" size={16} color={palette.text} />
            </Pressable>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const rowStyles = StyleSheet.create({
  flatRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 11,
  },
  cardRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 20,
    borderWidth: 1,
    padding: 12,
  },
  thumbWrap: {
    width: 46,
    height: 46,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    position: "relative",
  },
  thumbImg: {
    width: "100%",
    height: "100%",
  },
  rankBadge: {
    position: "absolute",
    top: 3,
    left: 3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  rankText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    lineHeight: 12,
  },
  rankTextTop: {
    color: "#09090B",
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 7,
  },
  topLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  titleWrap: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  title: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: -0.15,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  metaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  metaText: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  deltaPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 999,
    backgroundColor: "rgba(16, 185, 129, 0.14)",
  },
  deltaText: {
    color: "#10B981",
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  rightGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  heroMetric: {
    alignItems: "flex-end",
  },
  heroMetricValue: {
    fontSize: 16,
    lineHeight: 19,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  heroMetricLabel: {
    fontSize: 10.5,
    fontFamily: "Inter_500Medium",
  },
  barTrack: {
    height: 4,
    borderRadius: 999,
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: 999,
  },
});

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  circleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCenter: { flex: 1, minWidth: 0 },
  headerTitle: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  headerSubtitle: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  periodMiniRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  miniPeriodPill: {
    height: 28,
    paddingHorizontal: 9,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  miniPeriodText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  controlsWrap: {
    paddingTop: 12,
    paddingBottom: 12,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchPill: {
    marginHorizontal: 16,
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
  dropdownRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    gap: 8,
  },
  controlDropdown: {
    flex: 1,
    height: 38,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  controlDropdownText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  dropdownMenuCard: {
    marginHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  dropdownMenuItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  dropdownMenuText: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  summaryStrip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    gap: 8,
  },
  summaryChip: {
    flex: 1,
    height: 34,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  summaryChipVal: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  summaryChipLbl: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  listContent: {
    padding: 16,
    gap: 10,
  },
  emptyBox: {
    alignItems: "center",
    paddingVertical: 56,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  emptySubtitle: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  resetPill: {
    marginTop: 6,
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  resetPillText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  paginationBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  pageBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 36,
    paddingHorizontal: 13,
    borderRadius: 999,
  },
  pageBtnText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  pageCenter: {
    alignItems: "center",
  },
  pageInfoTitle: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  pageInfoSub: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
});
