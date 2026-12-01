import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";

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
import { countryFlag, countryName, LOVE_COUNTRIES, LOVE_NEIGHBORHOODS } from "@/utils/findLoveProfile";

/** FindLove's Home tab: the people grid with like, filters and search. */
export default function HomeScreen() {
  const colors = useColors();
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { profiles, isLoading, error, refreshProfiles, getConnectionStatus } = useLoveProfiles();
  const { connectWithNote, upgradePrompt } = useLoveConnect();
  const { accept } = useConnectionActions();
  const openMessage = useLoveMessageNavigation();
  const { accountType, myProfile } = useMyLoveProfile();
  const defaultFilters = useMemo(() => defaultFiltersFor(undefined), []);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [ageSheetOpen, setAgeSheetOpen] = useState(false);
  const [areaSheetOpen, setAreaSheetOpen] = useState(false);
  const [countrySheetOpen, setCountrySheetOpen] = useState(false);
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const [slideshowTick, setSlideshowTick] = useState(0);
  const deferredQuery = useDeferredValue(query);

  const areaOptions = useMemo<FilterOption[]>(() => {
    const seen = new Map<string, FilterOption>();
    for (const n of LOVE_NEIGHBORHOODS) {
      seen.set(n.name, { value: n.name, label: n.name, subtitle: n.city });
    }
    for (const p of profiles) {
      if (filters.country && p.country && p.country !== filters.country) continue;
      if (p.neighborhood && !seen.has(p.neighborhood)) {
        seen.set(p.neighborhood, { value: p.neighborhood, label: p.neighborhood, subtitle: p.city || undefined });
      } else if (!p.neighborhood && p.city && !seen.has(p.city)) {
        seen.set(p.city, { value: p.city, label: p.city });
      }
    }
    return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [profiles, filters.country]);

  const countryOptions = useMemo<FilterOption[]>(() => {
    const present = new Set<string>();
    for (const p of profiles) {
      if (p.country) present.add(p.country);
    }
    return LOVE_COUNTRIES.map((c) => ({
      value: c.code,
      label: `${countryFlag(c.code)} ${c.name}`.trim(),
      subtitle: present.has(c.code) ? "Members available" : undefined,
    })).sort((a, b) => Number(Boolean(b.subtitle)) - Number(Boolean(a.subtitle)) || a.label.localeCompare(b.label));
  }, [profiles]);

  const selectedCountryName = filters.country ? countryName(filters.country) : undefined;
  const place = selectedCountryName ? `in ${selectedCountryName}` : "around the world";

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
    const topBarHeight = insets.top + 52;
    const tabBarHeight = 58 + insets.bottom;
    const headerHeight = 84;
    const availableGridHeight = height - topBarHeight - tabBarHeight - headerHeight;
    const targetRowHeight = Math.floor((availableGridHeight - GRID_GAP * 2) / 2);
    // Card body below cover is ~108px; clamp coverHeight so it always looks balanced and fits 2x2.
    return Math.max(88, Math.min(134, targetRowHeight - 108));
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

  const toggleSearch = () => {
    if (searchOpen) setQuery("");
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
        onMessage={() => openChat(item)}
      />
    </View>
  ), [accept, cellWidth, connectWithNote, coverHeight, getConnectionStatus, openChat, openProfile, slideshowTick]);

  const topBar = (
    <>
      <HomeTopBar
        searchOpen={searchOpen}
        onSearch={toggleSearch}
        onNotifications={openNotifications}
        // Private members already have everything; only Public members see the upgrade.
        onUpgrade={accountType === "private" ? undefined : openUpgrade}
      />
      <ReviewBanner />
    </>
  );

  if (isLoading && profiles.length === 0) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        {topBar}
        <View style={[styles.loadingContent, { paddingHorizontal: horizontalPadding }]}>
          <Skeleton height={34} borderRadius={17} />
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
      {topBar}
      <FlatList
        key={`love-grid-${columns}`}
        data={filteredProfiles}
        extraData={slideshowTick}
        numColumns={columns}
        keyExtractor={(item) => item.id}
        renderItem={renderProfile}
        columnWrapperStyle={styles.columnRow}
        contentContainerStyle={[styles.listContent, { paddingHorizontal: horizontalPadding }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={isLoading} onRefresh={refreshAll} tintColor={colors.primary} />}
        ListHeaderComponent={
          <View style={styles.header}>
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
              onOpenArea={() => setAreaSheetOpen(true)}
              onOpenCountry={() => setCountrySheetOpen(true)}
              hasActiveFilters={filtering}
              onClear={clearFilters}
            />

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
        visible={areaSheetOpen}
        title="Filter by area"
        anyLabel="Any area"
        placeholder="Search neighbourhood or city..."
        options={areaOptions}
        selected={filters.neighborhood}
        onSelect={(neighborhood) => setFilters((current) => ({ ...current, neighborhood }))}
        onClose={() => setAreaSheetOpen(false)}
      />
      <FilterChoiceSheet
        visible={countrySheetOpen}
        title="Filter by country"
        anyLabel="All countries"
        placeholder="Search country..."
        options={countryOptions}
        selected={filters.country}
        onSelect={(country) =>
          setFilters((current) => ({
            ...current,
            country,
            // Clear neighborhood when switching to another country so filters don't conflict.
            neighborhood: country !== current.country ? undefined : current.neighborhood,
          }))
        }
        onClose={() => setCountrySheetOpen(false)}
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
  topBar: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingBottom: 4 },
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
