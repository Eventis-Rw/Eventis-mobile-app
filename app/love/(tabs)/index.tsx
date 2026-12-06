import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";

import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { mainTabBarHeight } from "@/constants/tabLayout";
import { ReviewBanner } from "@/components/love/ReviewBanner";
import { LoveProfileCard } from "@/components/LoveProfileCard";
import { Skeleton } from "@/components/SkeletonLoader";
import { AgeRangeSheet } from "@/components/love/AgeRangePicker";
import { DiscoveryFilters, FilterChoiceSheet, type FilterOption } from "@/components/love/DiscoveryFilters";
import { useConnectionActions } from "@/components/love/ConnectionRequests";
import { useLoveConnect } from "@/components/love/UpgradePrompt";
import { useFindLoveNotifications } from "@/context/FindLoveNotificationsContext";
import type { LoveProfile } from "@/constants/loveProfiles";
import { useLoveProfiles } from "@/context/LoveProfilesContext";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { useTheme } from "@/context/ThemeContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { useLoveMessageNavigation } from "@/hooks/useLoveMessageNavigation";
import { useLoveAgeRangeMatches } from "@/hooks/useLoveAgeRangeMatches";
import { formatAgeRange } from "@/utils/findLoveAgeRange";
import {
  activeFilterCount,
  defaultFiltersFor,
  filterProfiles,
  type DiscoveryFilters as Filters,
} from "@/utils/findLoveDiscovery";
import {
  countryName,
  LOVE_COUNTRIES,
  LOVE_INTERESTS,
  LOVE_RELATIONSHIP_GOALS,
} from "@/utils/findLoveProfile";

/** FindLove's Home tab: the people grid with simplified discovery and search. */
export default function HomeScreen() {
  const colors = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { profiles, isLoading, error, refreshProfiles, getConnectionStatus, cancelRequest, unconnect } = useLoveProfiles();
  const { connectWithNote, upgradePrompt } = useLoveConnect();
  const { accept } = useConnectionActions();
  const openMessage = useLoveMessageNavigation();
  const { accountType, myProfile } = useMyLoveProfile();
  const defaultFilters = useMemo(() => defaultFiltersFor(undefined), []);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [ageSheetOpen, setAgeSheetOpen] = useState(false);
  const [activeSheet, setActiveSheet] = useState<"goal" | "country" | "area" | "interest" | null>(null);
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const [slideshowTick, setSlideshowTick] = useState(0);
  const [disconnectTarget, setDisconnectTarget] = useState<{
    profile: LoveProfile;
    mode: "cancel" | "unconnect";
  } | null>(null);
  const deferredQuery = useDeferredValue(query);
  const place = "around the world";

  // Eventis-style auto-hiding top header with a permanently pinned filters bar underneath.
  const [topBarHeight, setTopBarHeight] = useState(() => insets.top + 52);
  const [pinnedHeight, setPinnedHeight] = useState(50);
  const chromeProgress = useRef(new Animated.Value(0)).current;
  const chromeHiddenRef = useRef(false);
  const lastScrollYRef = useRef(0);
  const scrollAnchorYRef = useRef(0);
  const scrollDirRef = useRef<"up" | "down" | null>(null);

  const setChromeHidden = useCallback(
    (hidden: boolean) => {
      if (chromeHiddenRef.current === hidden) return;
      chromeHiddenRef.current = hidden;
      Animated.timing(chromeProgress, {
        toValue: hidden ? 1 : 0,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== "web",
      }).start();
    },
    [chromeProgress],
  );

  useFocusEffect(
    useCallback(() => {
      setChromeHidden(false);
    }, [setChromeHidden]),
  );

  const handleFeedScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = event.nativeEvent.contentOffset.y;
      const prevY = lastScrollYRef.current;
      lastScrollYRef.current = y;

      if (y <= 48 || searchOpen) {
        scrollAnchorYRef.current = Math.max(0, y);
        scrollDirRef.current = null;
        setChromeHidden(false);
        return;
      }

      const delta = y - prevY;
      if (Math.abs(delta) < 1) return;

      const dir: "up" | "down" = delta > 0 ? "down" : "up";
      if (scrollDirRef.current !== dir) {
        scrollDirRef.current = dir;
        scrollAnchorYRef.current = prevY;
      }

      const distanceFromAnchor = y - scrollAnchorYRef.current;
      if (dir === "down" && distanceFromAnchor > 18) {
        setChromeHidden(true);
      } else if (dir === "up" && distanceFromAnchor < -12) {
        setChromeHidden(false);
      }
    },
    [searchOpen, setChromeHidden],
  );

  const topBarTranslateY = chromeProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -(topBarHeight + 4)],
  });
  const pinnedTranslateY = chromeProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -Math.max(0, topBarHeight - insets.top)],
  });
  const glassBg =
    Platform.OS === "ios"
      ? "transparent"
      : isDark
        ? "rgba(0, 0, 0, 0.82)"
        : "rgba(249, 243, 246, 0.92)";
  const glassBorder = isDark
    ? "rgba(255, 255, 255, 0.10)"
    : "rgba(10, 16, 34, 0.08)";
  const webBlurStyle =
    Platform.OS === "web"
      ? ({ backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)" } as any)
      : undefined;

  // Single shared slideshow clock so every visible card switches its background photo at the exact same time,
  // with a randomized interval so the moment of switching stays fresh and unpredictable.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const scheduleNext = () => {
      if (cancelled) return;
      const delay = Math.floor(2800 + Math.random() * 2600);
      timer = setTimeout(() => {
        if (cancelled) return;
        setSlideshowTick((tick) => tick + 1);
        scheduleNext();
      }, delay);
    };

    scheduleNext();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);
  const ageSearch = useLoveAgeRangeMatches(filters.country, filters.ageRange);
  // 2 cards per row on phones, sized dynamically so 4 complete cards (2x2) are visible at once.
  const columns = width >= 960 ? 4 : width >= 600 ? 3 : 2;
  const horizontalPadding = width < 360 ? 10 : 14;
  const gridWidth = Math.min(width - horizontalPadding * 2, MAX_GRID_WIDTH);
  const cellWidth = (gridWidth - GRID_GAP * (columns - 1)) / columns;
  const coverHeight = useMemo(() => {
    const headerEstimate = insets.top + 52;
    const tabBarHeight = mainTabBarHeight(insets.bottom);
    const filterEstimate = 64;
    const availableGridHeight = height - headerEstimate - tabBarHeight - filterEstimate;
    const targetRowHeight = Math.floor((availableGridHeight - GRID_GAP * 2) / 2);
    // Card body below cover is ~114px; clamp coverHeight so portraits look rich and balanced.
    return Math.max(112, Math.min(156, targetRowHeight - 114));
  }, [height, insets.top, insets.bottom]);

  const filteredProfiles = useMemo(() => {
    const shown = filterProfiles(profiles, { ...filters, query: deferredQuery });
    // Age is matched on the server; only the ids it returned are shown.
    if (!filters.ageRange) return shown;
    return ageSearch.ids ? shown.filter((profile) => ageSearch.ids!.has(profile.id)) : [];
  }, [profiles, filters, deferredQuery, ageSearch.ids]);
  const filtering = activeFilterCount(filters, defaultFilters) > 0 || !!query.trim();
  const ageSearching = !!filters.ageRange && ageSearch.loading;

  // Keep the default discovery filters consistent across profile loads.
  useEffect(() => {
    setFilters((current) => ({ ...current, gender: defaultFilters.gender, ageRange: defaultFilters.ageRange }));
  }, [defaultFilters]);

  const refreshAll = () => {
    void refreshProfiles();
    ageSearch.retry();
  };

  const clearFilters = () => {
    setQuery("");
    setFilters(defaultFilters);
  };

  const countryOptions = useMemo<FilterOption[]>(() => {
    const counts = new Map<string, number>();
    for (const p of profiles) {
      if (p.country) counts.set(p.country, (counts.get(p.country) ?? 0) + 1);
    }
    return LOVE_COUNTRIES.map((c) => {
      const count = counts.get(c.code) ?? 0;
      return {
        value: c.code,
        label: c.name,
        subtitle: count > 0 ? String(count) : undefined,
      };
    }).sort((a, b) => (counts.get(b.value) ?? 0) - (counts.get(a.value) ?? 0) || a.label.localeCompare(b.label));
  }, [profiles]);

  const goalOptions = useMemo<FilterOption[]>(() => {
    const counts = new Map<string, number>();
    for (const p of profiles) {
      if (p.relationshipGoal) {
        counts.set(p.relationshipGoal, (counts.get(p.relationshipGoal) ?? 0) + 1);
      }
    }
    return LOVE_RELATIONSHIP_GOALS.map((goal) => {
      const count = counts.get(goal) ?? 0;
      return {
        value: goal,
        label: goal,
        subtitle: count > 0 ? String(count) : undefined,
      };
    });
  }, [profiles]);

  const areaOptions = useMemo<FilterOption[]>(() => {
    const counts = new Map<string, number>();
    for (const p of profiles) {
      if (filters.country && p.country !== filters.country) continue;
      const area = (p.neighborhood || p.city || "").trim();
      if (area) counts.set(area, (counts.get(area) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([area, count]) => ({
        value: area,
        label: area,
        subtitle: String(count),
      }));
  }, [profiles, filters.country]);

  const interestOptions = useMemo<FilterOption[]>(() => {
    const counts = new Map<string, number>();
    for (const p of profiles) {
      for (const item of p.interests) {
        const clean = item.trim();
        if (clean) counts.set(clean, (counts.get(clean) ?? 0) + 1);
      }
    }
    const allNames = new Set<string>([...LOVE_INTERESTS, ...counts.keys()]);
    return [...allNames]
      .map((name) => {
        const count = counts.get(name) ?? 0;
        return {
          value: name,
          label: name,
          subtitle: count > 0 ? String(count) : undefined,
        };
      })
      .sort((a, b) => (counts.get(b.value) ?? 0) - (counts.get(a.value) ?? 0) || a.label.localeCompare(b.label));
  }, [profiles]);

  const toggleSearch = () => {
    if (searchOpen) setQuery("");
    setChromeHidden(false);
    setSearchOpen((open) => !open);
  };

  const openUpgrade = () => {
    router.push({ pathname: "/love/membership", params: { from: "upgrade" } } as any);
  };

  const openNotifications = () => {
    router.push("/love/notifications" as any);
  };

  const openProfile = useCallback((profile: LoveProfile) => {
    router.push({ pathname: "/love/[id]", params: { id: profile.id } } as any);
  }, [router]);

  const openChat = useCallback((profile: LoveProfile) => {
    openMessage(profile.id);
  }, [openMessage]);

  const renderProfile = useCallback(({ item }: { item: LoveProfile }) => (
    <View style={[styles.cardCell, { width: cellWidth }]}>
      <LoveProfileCard
        profile={item}
        connectionStatus={getConnectionStatus(item.id)}
        coverHeight={coverHeight}
        slideshowTick={slideshowTick}
        onOpen={() => openProfile(item)}
        onConnect={() => void (getConnectionStatus(item.id) === "received" ? accept(item) : connectWithNote(item))}
        onCancelPending={() => setDisconnectTarget({ profile: item, mode: "cancel" })}
        onUnconnect={() => setDisconnectTarget({ profile: item, mode: "unconnect" })}
        onMessage={() => openChat(item)}
      />
    </View>
  ), [accept, cellWidth, connectWithNote, coverHeight, getConnectionStatus, openChat, openProfile, slideshowTick]);

  const floatingChrome = (
    <>
      {/* Status-bar backdrop that smoothly masks cards when the top bar hides */}
      {insets.top > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.statusBarCap,
            {
              height: insets.top,
              backgroundColor: colors.background,
              opacity: chromeProgress,
            },
          ]}
        />
      ) : null}

      {/* Floating Eventis-style auto-hiding Glass Top Bar */}
      <Animated.View
        onLayout={(e) => {
          const next = Math.round(e.nativeEvent.layout.height);
          if (next > 0 && Math.abs(next - topBarHeight) > 1) {
            setTopBarHeight(next);
          }
        }}
        style={[
          styles.floatingTopHeader,
          {
            backgroundColor: glassBg,
            borderBottomColor: glassBorder,
            transform: [{ translateY: topBarTranslateY }],
          },
          webBlurStyle,
        ]}
      >
        {Platform.OS === "ios" ? (
          <BlurView
            intensity={85}
            tint={isDark ? "dark" : "light"}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
        ) : null}
        <HomeTopBar
          searchOpen={searchOpen}
          onSearch={toggleSearch}
          onNotifications={openNotifications}
          // Private members already have everything; only Public members see the upgrade.
          onUpgrade={accountType === "private" ? undefined : openUpgrade}
        />
        <ReviewBanner />
      </Animated.View>

      {/* Permanently pinned Filters (+ Search bar when open); glides cleanly up to status bar on scroll */}
      <Animated.View
        onLayout={(e) => {
          const next = Math.round(e.nativeEvent.layout.height);
          if (next > 0 && Math.abs(next - pinnedHeight) > 1) {
            setPinnedHeight(next);
          }
        }}
        style={[
          styles.pinnedFiltersBar,
          {
            top: topBarHeight,
            backgroundColor: glassBg,
            borderBottomColor: glassBorder,
            paddingHorizontal: horizontalPadding,
            transform: [{ translateY: pinnedTranslateY }],
          },
          webBlurStyle,
        ]}
      >
        {Platform.OS === "ios" ? (
          <BlurView
            intensity={85}
            tint={isDark ? "dark" : "light"}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
        ) : null}
        <View style={styles.pinnedInner}>
          {searchOpen ? (
            <View style={[styles.searchBox, { backgroundColor: colors.input, borderColor: colors.border }]}>
              <Ionicons name="search-outline" size={20} color={colors.mutedForeground} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search username, area, interests..."
                placeholderTextColor={colors.mutedForeground}
                style={[styles.searchInput, { color: colors.foreground }]}
                returnKeyType="search"
                autoCapitalize="none"
                autoFocus
                accessibilityLabel="Search Love profiles"
              />
              {query ? (
                <Pressable onPress={() => setQuery("")} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search">
                  <Ionicons name="close-circle" size={20} color={colors.mutedForeground} />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <DiscoveryFilters
            filters={filters}
            onChange={setFilters}
            onOpenAgeRange={() => setAgeSheetOpen(true)}
            onOpenGoal={() => setActiveSheet("goal")}
            onOpenCountry={() => setActiveSheet("country")}
            onOpenArea={() => setActiveSheet("area")}
            onOpenInterest={() => setActiveSheet("interest")}
            hasActiveFilters={filtering}
            onClear={clearFilters}
          />
        </View>
      </Animated.View>
    </>
  );

  const listTopInset = topBarHeight + pinnedHeight;

  if (isLoading && profiles.length === 0) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        {floatingChrome}
        <View style={[styles.loadingContent, { paddingHorizontal: horizontalPadding, paddingTop: listTopInset + 10 }]}>
          {[0, 1].map((row) => (
            <View key={row} style={[styles.columnRow, styles.loadingGap]}>
              <Skeleton width={cellWidth} height={coverHeight + 108} borderRadius={16} />
              <Skeleton width={cellWidth} height={coverHeight + 108} borderRadius={16} />
            </View>
          ))}
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {floatingChrome}
      <FlatList
        key={`love-grid-${columns}`}
        data={filteredProfiles}
        extraData={slideshowTick}
        numColumns={columns}
        keyExtractor={(item) => item.id}
        renderItem={renderProfile}
        columnWrapperStyle={styles.columnRow}
        contentContainerStyle={[
          styles.listContent,
          {
            paddingHorizontal: horizontalPadding,
            paddingTop: listTopInset + 8,
            paddingBottom: mainTabBarHeight(insets.bottom) + 18,
          },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onScroll={handleFeedScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={isLoading}
            onRefresh={refreshAll}
            tintColor={colors.primary}
            progressViewOffset={listTopInset}
          />
        }
        ListHeaderComponent={
          <View style={styles.header}>
            {filters.ageRange && ageSearch.error ? (
              <View style={[styles.errorBanner, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <Ionicons name="cloud-offline-outline" size={20} color={colors.warning} />
                <Text style={[styles.errorText, { color: colors.mutedForeground }]}>{ageSearch.error}</Text>
                <Pressable onPress={ageSearch.retry} hitSlop={8}>
                  <Text style={[styles.retryText, { color: colors.primary }]}>Retry</Text>
                </Pressable>
              </View>
            ) : null}

            {error ? (
              <View style={[styles.errorBanner, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <Ionicons name="cloud-offline-outline" size={20} color={colors.warning} />
                <Text style={[styles.errorText, { color: colors.mutedForeground }]}>{error}</Text>
                <Pressable onPress={() => void refreshProfiles()} hitSlop={8}>
                  <Text style={[styles.retryText, { color: colors.primary }]}>Retry</Text>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.resultsRow}>
              <Text style={[styles.resultsTitle, { color: colors.foreground }]}>
                {filtering
                  ? `Results (${filteredProfiles.length})`
                  : `People ${place}`}
              </Text>
              {ageSearching ? <ActivityIndicator size="small" color={colors.primary} /> : null}
            </View>
          </View>
        }
        ListEmptyComponent={
          // Don't say "no one" before the age search has answered.
          ageSearching && !ageSearch.ids ? (
            <View style={styles.emptyState}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : (
          <View style={styles.emptyState}>
            <View style={[styles.emptyIcon, { backgroundColor: colors.secondary }]}>
              <Ionicons name="heart-dislike-outline" size={32} color={colors.primary} />
            </View>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No profiles found</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              {filtering
                ? "Try another username, interest, or filter."
                : filters.ageRange
                  ? `No one aged ${formatAgeRange(filters.ageRange)} here yet. Try a wider age range.`
                  : "No profiles are available yet. Check back soon."}
            </Text>
            {filtering ? (
              <Pressable onPress={clearFilters}>
                <Text style={[styles.resetText, { color: colors.primary }]}>Clear filters</Text>
              </Pressable>
            ) : filters.ageRange ? (
              <Pressable onPress={() => setAgeSheetOpen(true)}>
                <Text style={[styles.resetText, { color: colors.primary }]}>Change age range</Text>
              </Pressable>
            ) : null}
          </View>
          )
        }
      />
      <AgeRangeSheet
        visible={ageSheetOpen}
        value={filters.ageRange}
        saved={myProfile?.ageRange ?? defaultFilters.ageRange}
        onApply={(ageRange) => {
          setAgeSheetOpen(false);
          setFilters((current) => ({ ...current, ageRange }));
        }}
        onClose={() => setAgeSheetOpen(false)}
      />
      <FilterChoiceSheet
        visible={activeSheet === "goal"}
        title="Looking for"
        anyLabel="Any relationship goal"
        placeholder="Search relationship goals…"
        options={goalOptions}
        selected={filters.relationshipGoal}
        onSelect={(relationshipGoal) =>
          setFilters((current) => ({ ...current, relationshipGoal }))
        }
        onClose={() => setActiveSheet(null)}
      />
      <FilterChoiceSheet
        visible={activeSheet === "country"}
        title="Country"
        anyLabel="Anywhere in the world"
        placeholder="Search countries…"
        options={countryOptions}
        selected={filters.country}
        onSelect={(country) =>
          setFilters((current) => ({
            ...current,
            country,
            neighborhood: country !== current.country ? undefined : current.neighborhood,
          }))
        }
        onClose={() => setActiveSheet(null)}
      />
      <FilterChoiceSheet
        visible={activeSheet === "area"}
        title={filters.country ? `Area in ${countryName(filters.country) ?? filters.country}` : "Area / City"}
        anyLabel="Any area"
        placeholder="Search cities or neighborhoods…"
        options={areaOptions}
        selected={filters.neighborhood}
        onSelect={(neighborhood) =>
          setFilters((current) => ({ ...current, neighborhood }))
        }
        onClose={() => setActiveSheet(null)}
      />
      <FilterChoiceSheet
        visible={activeSheet === "interest"}
        title="Interests"
        anyLabel="Any interest"
        placeholder="Search interests…"
        options={interestOptions}
        selected={filters.interest}
        onSelect={(interest) =>
          setFilters((current) => ({ ...current, interest }))
        }
        onClose={() => setActiveSheet(null)}
      />
      <ChatConfirmDialog
        visible={!!disconnectTarget}
        title={
          disconnectTarget?.mode === "unconnect"
            ? `Disconnect from ${disconnectTarget.profile.username}?`
            : "Cancel this request?"
        }
        description={
          disconnectTarget?.mode === "unconnect"
            ? `You and ${disconnectTarget.profile.username} will no longer be connected on FindLove.`
            : `${disconnectTarget?.profile.username ?? "This member"} will no longer see your connection request.`
        }
        confirmLabel={disconnectTarget?.mode === "unconnect" ? "Disconnect" : "Cancel request"}
        destructive
        onConfirm={() => {
          const target = disconnectTarget;
          setDisconnectTarget(null);
          if (!target) return;
          if (target.mode === "unconnect") void unconnect(target.profile.id);
          else void cancelRequest(target.profile.id);
        }}
        onClose={() => setDisconnectTarget(null)}
      />
      {upgradePrompt}
    </View>
  );
}

/** FindLove brand on the left; search, notifications and (for Public members) Upgrade to Private on the right. */
function HomeTopBar({
  searchOpen,
  onSearch,
  onNotifications,
  onUpgrade,
}: {
  searchOpen: boolean;
  onSearch: () => void;
  onNotifications: () => void;
  onUpgrade?: () => void;
}) {
  const { unreadCount } = useFindLoveNotifications();
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const { width } = useWindowDimensions();
  const compact = width < 400;
  return (
    <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
      <View style={styles.brand}>
        <Ionicons name="heart" size={22} color={colors.primary} />
        <Text style={[styles.brandText, { color: colors.foreground }]}>FindLove</Text>
      </View>
      <Pressable
        onPress={onSearch}
        hitSlop={6}
        style={[styles.topIcon, { backgroundColor: searchOpen ? colors.primary : colors.card, borderColor: searchOpen ? colors.primary : colors.border }]}
        accessibilityRole="button"
        accessibilityLabel={searchOpen ? "Close search" : "Search"}
        accessibilityState={{ expanded: searchOpen }}
      >
        <Ionicons name={searchOpen ? "close" : "search-outline"} size={20} color={searchOpen ? "#FFFFFF" : colors.foreground} />
      </Pressable>
      <Pressable
        onPress={onNotifications}
        hitSlop={6}
        style={[styles.topIcon, { backgroundColor: colors.card, borderColor: colors.border }]}
        accessibilityRole="button"
        accessibilityLabel={unreadCount ? `Notifications, ${unreadCount} new` : "Notifications"}
      >
        <Ionicons name={unreadCount ? "notifications" : "notifications-outline"} size={20} color={colors.foreground} />
        {unreadCount ? (
          <View style={[styles.bellBadge, { backgroundColor: colors.primary, borderColor: colors.background }]}>
            <Text style={styles.bellBadgeText}>{unreadCount > 9 ? "9+" : unreadCount}</Text>
          </View>
        ) : null}
      </Pressable>
      {onUpgrade ? (
        <Pressable
          onPress={onUpgrade}
          hitSlop={6}
          style={({ pressed }) => [styles.upgrade, { opacity: pressed ? 0.8 : 1 }]}
          accessibilityRole="button"
          accessibilityLabel="Upgrade to Private"
        >
          <Ionicons name="diamond" size={14} color="#1A1300" />
          <Text style={styles.upgradeText} numberOfLines={1}>{compact ? "Private" : "Upgrade to Private"}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const GRID_GAP = 10;
const MAX_GRID_WIDTH = 1080;

const styles = StyleSheet.create({
  root: { flex: 1 },
  statusBarCap: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 22,
  },
  floatingTopHeader: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  pinnedFiltersBar: {
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  pinnedInner: {
    width: "100%",
    maxWidth: MAX_GRID_WIDTH,
    alignSelf: "center",
  },
  topBar: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingBottom: 8 },
  bellBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  bellBadgeText: { color: "#FFFFFF", fontSize: 9, fontFamily: "Inter_700Bold" },
  brand: { flex: 1, flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 7 },
  upgrade: { flexDirection: "row", alignItems: "center", gap: 5, height: 38, paddingHorizontal: 12, borderRadius: 19, backgroundColor: "#D4A017" },
  upgradeText: { fontSize: 12, color: "#1A1300", fontFamily: "Inter_700Bold" },
  brandText: { fontSize: 21, letterSpacing: -0.6, fontFamily: "Inter_700Bold" },
  topIcon: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  listContent: { flexGrow: 1, paddingTop: 2, paddingBottom: 20 },
  loadingContent: { width: "100%", maxWidth: MAX_GRID_WIDTH, alignSelf: "center", paddingTop: 4 },
  loadingGap: { marginTop: 10 },
  header: { width: "100%", maxWidth: 1080, alignSelf: "center", paddingBottom: 4 },
  searchBox: { minHeight: 48, marginTop: 4, borderWidth: 1, borderRadius: 16, flexDirection: "row", alignItems: "center", paddingHorizontal: 14 },
  searchInput: { flex: 1, fontSize: 15, fontFamily: "Inter_400Regular", paddingHorizontal: 10, paddingVertical: 10 },
  errorBanner: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 15, paddingHorizontal: 13, paddingVertical: 11, marginBottom: 10 },
  errorText: { flex: 1, fontSize: 12, lineHeight: 17, fontFamily: "Inter_400Regular" },
  retryText: { fontSize: 12, fontFamily: "Inter_700Bold" },
  resultsRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginTop: 0, marginBottom: 8 },
  resultsTitle: { fontSize: 16, fontFamily: "Inter_700Bold" },
  columnRow: { flexDirection: "row", gap: GRID_GAP, maxWidth: MAX_GRID_WIDTH, width: "100%", alignSelf: "center" },
  cardCell: { alignSelf: "stretch" },
  emptyState: { alignItems: "center", justifyContent: "center", paddingVertical: 70, paddingHorizontal: 24 },
  emptyIcon: { width: 72, height: 72, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  emptyTitle: { fontSize: 20, fontFamily: "Inter_700Bold", marginTop: 18 },
  emptyText: { fontSize: 14, fontFamily: "Inter_400Regular", marginTop: 7, textAlign: "center" },
  resetText: { fontSize: 14, fontFamily: "Inter_700Bold", marginTop: 18 },
});
