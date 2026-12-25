import { Ionicons } from "@expo/vector-icons";
import { BlurTargetView, BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useNavigation, useRouter } from "expo-router";
import React, { type ComponentRef, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Image,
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
import { AgeRangeSheet } from "@/components/love/AgeRangePicker";
import { useConnectionActions } from "@/components/love/ConnectionRequests";
import { DiscoveryFilters, FilterChoiceSheet, type FilterOption } from "@/components/love/DiscoveryFilters";
import { LoveAtmosphere } from "@/components/love/LoveAtmosphere";
import { ReviewBanner } from "@/components/love/ReviewBanner";
import { PrivateFeaturePrompt, useLoveConnect } from "@/components/love/UpgradePrompt";
import { LoveProfileCard } from "@/components/LoveProfileCard";
import { Skeleton } from "@/components/SkeletonLoader";
import type { LoveProfile } from "@/constants/loveProfiles";
import { mainTabBarHeight } from "@/constants/tabLayout";
import { useFindLoveNotifications } from "@/context/FindLoveNotificationsContext";
import { useLoveProfiles } from "@/context/LoveProfilesContext";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { useLoveAgeRangeMatches } from "@/hooks/useLoveAgeRangeMatches";
import { useLoveMessageNavigation } from "@/hooks/useLoveMessageNavigation";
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

/** FindLove's Home tab: 2-column editorial grid with frosted glass header search and clean discovery filter strip. */
export default function HomeScreen() {
  const colors = useColors();
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useAppSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { profiles, isLoading, error, refreshProfiles, getConnectionStatus, cancelRequest, unconnect } = useLoveProfiles();
  const { connectWithNote, upgradePrompt } = useLoveConnect();
  const { accept } = useConnectionActions();
  const openMessage = useLoveMessageNavigation();
  const { accountType, myProfile } = useMyLoveProfile();
  const isPrivate = accountType === "private";
  const defaultFilters = useMemo(() => defaultFiltersFor(undefined), []);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [ageSheetOpen, setAgeSheetOpen] = useState(false);
  const [activeSheet, setActiveSheet] = useState<"goal" | "country" | "area" | "interest" | null>(null);
  const [lockedFeature, setLockedFeature] = useState<{ title: string; description: string } | null>(null);
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const [slideshowTick, setSlideshowTick] = useState(0);
  const [disconnectTarget, setDisconnectTarget] = useState<{
    profile: LoveProfile;
    mode: "cancel" | "unconnect";
  } | null>(null);
  const deferredQuery = useDeferredValue(query);

  // Pinned translucent frosted-glass header height + Android BlurTarget ref for live scroll-through blur.
  const [headerHeight, setHeaderHeight] = useState(() => insets.top + 64);
  const feedBlurTarget = useRef<ComponentRef<typeof View>>(null);

  // Keep Android edge-swipe / hardware back inside FindLove (use the Eventis tab to exit FindLove).
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android") return;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        if (searchOpen) {
          setSearchOpen(false);
          setQuery("");
          return true;
        }
        // Let LoveTabs navigate back when there is previous tab history (e.g., Connect -> Home -> back -> Connect).
        const tabState = navigation.getState() as { history?: unknown[] } | undefined;
        if ((tabState?.history?.length ?? 0) > 1) {
          return false;
        }
        // Otherwise stay at FindLove Home instead of popping the whole /love stack back to Eventis.
        return true;
      });
      return () => sub.remove();
    }, [navigation, searchOpen]),
  );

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
  // Balanced 2-column editorial grid on phones (4 cards visible cleanly), scaling up on tablet/web.
  const columns = width >= 960 ? 4 : width >= 640 ? 3 : 2;
  const horizontalPadding = width < 360 ? 12 : 14;
  const gridWidth = Math.min(width - horizontalPadding * 2, MAX_GRID_WIDTH);
  const cellWidth = (gridWidth - GRID_GAP * (columns - 1)) / columns;
  const coverHeight = useMemo(() => {
    // Match Eventis EventCard's 4:5 (0.8 aspect ratio -> height = width / 0.8 = 1.25x) poster framing.
    return Math.round(Math.max(195, Math.min(248, cellWidth / 0.8)));
  }, [cellWidth]);

  const filteredProfiles = useMemo(() => {
    const shown = filterProfiles(profiles, { ...filters, query: deferredQuery }, Date.now(), accountType);
    if (!filters.ageRange) return shown;
    return ageSearch.ids ? shown.filter((profile) => ageSearch.ids!.has(profile.id)) : [];
  }, [profiles, filters, deferredQuery, ageSearch.ids, accountType]);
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

  // Pinned Translucent Frosted Glass Header (greeting + search icon + bell + expandable search pill inside header)
  const pinnedGlassHeader = (
    <View
      onLayout={(e) => {
        const next = Math.round(e.nativeEvent.layout.height);
        if (next > 0 && Math.abs(next - headerHeight) > 1) {
          setHeaderHeight(next);
        }
      }}
      style={styles.unifiedHeader}
    >
      {/* Live Translucent Glassmorphism Blur Layer */}
      <View pointerEvents="none" style={styles.headerBlurWrap}>
        {Platform.OS === "ios" ? (
          <BlurView
            intensity={64}
            tint="systemUltraThinMaterialDark"
            style={StyleSheet.absoluteFill}
          />
        ) : Platform.OS === "android" ? (
          <BlurView
            intensity={64}
            blurTarget={feedBlurTarget}
            blurMethod="dimezisBlurViewSdk31Plus"
            blurReductionFactor={4.0}
            tint="dark"
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <View
            style={[
              StyleSheet.absoluteFill,
              {
                backdropFilter: "blur(26px) saturate(1.6)",
                WebkitBackdropFilter: "blur(26px) saturate(1.6)",
              } as any,
            ]}
          />
        )}
        <LinearGradient
          colors={[
            "rgba(7, 7, 11, 0.58)",
            "rgba(10, 11, 18, 0.42)",
            "rgba(10, 11, 18, 0.24)",
          ]}
          locations={[0, 0.65, 1]}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.headerGlassHairline} />
      </View>

      <HomeTopBar
        username={myProfile?.username}
        avatarUrl={myProfile?.photoUrls?.[0]}
        searchOpen={searchOpen}
        query={query}
        onChangeQuery={setQuery}
        onSearchToggle={toggleSearch}
        onAvatarPress={() => router.push("/love/(tabs)/me" as any)}
        onNotifications={openNotifications}
      />

      <ReviewBanner />
    </View>
  );

  // Clean Frosted Glass Discovery Filter Strip right above the 2-column grid (replaces Discover | Online Now)
  const promptAdvancedFilter = (label: string) =>
    setLockedFeature({
      title: `${label} filter is Private VIP`,
      description:
        "Upgrade to Private VIP to filter by age range, relationship goal, neighbourhood, and interests — plus discover Private members and keep your profile hidden from Public accounts.",
    });

  const feedControls = (
    <View style={styles.feedControls}>
      <DiscoveryFilters
        filters={filters}
        onChange={setFilters}
        privateUnlocked={isPrivate}
        onOpenAgeRange={() =>
          isPrivate ? setAgeSheetOpen(true) : promptAdvancedFilter("Age range")
        }
        onOpenGoal={() =>
          isPrivate ? setActiveSheet("goal") : promptAdvancedFilter("Relationship goal")
        }
        onOpenCountry={() => setActiveSheet("country")}
        onOpenArea={() =>
          isPrivate ? setActiveSheet("area") : promptAdvancedFilter("Area / City")
        }
        onOpenInterest={() =>
          isPrivate ? setActiveSheet("interest") : promptAdvancedFilter("Interests")
        }
        hasActiveFilters={filtering}
        onClear={clearFilters}
      />
    </View>
  );

  const listTopInset = headerHeight;

  if (isLoading && profiles.length === 0) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <LoveAtmosphere />
        <View style={[styles.loadingContent, { paddingHorizontal: horizontalPadding, paddingTop: listTopInset + 10 }]}>
          {feedControls}
          {[0, 1].map((row) => (
            <View key={row} style={[styles.columnRow, { marginTop: 10 }]}>
              <Skeleton width={cellWidth} height={coverHeight + 56} borderRadius={22} />
              <Skeleton width={cellWidth} height={coverHeight + 56} borderRadius={22} />
            </View>
          ))}
        </View>
        {pinnedGlassHeader}
      </View>
    );
  }

  const feedList = (
    <FlatList
      key={`love-grid-${columns}`}
      data={filteredProfiles}
      extraData={slideshowTick}
      numColumns={columns}
      keyExtractor={(item) => item.id}
      renderItem={renderProfile}
      columnWrapperStyle={columns > 1 ? styles.columnRow : undefined}
      contentContainerStyle={[
        styles.listContent,
        {
          paddingHorizontal: horizontalPadding,
          paddingTop: listTopInset + 10,
          paddingBottom: mainTabBarHeight(insets.bottom) + 22,
        },
      ]}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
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
          {feedControls}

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

          {filtering || ageSearching ? (
            <View style={styles.resultsRow}>
              <Text style={[styles.resultsTitle, { color: colors.mutedForeground }]}>
                {`${filteredProfiles.length} match${filteredProfiles.length === 1 ? "" : "es"} found`}
              </Text>
              {ageSearching ? <ActivityIndicator size="small" color={colors.primary} /> : null}
            </View>
          ) : null}
        </View>
      }
      ListEmptyComponent={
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
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {Platform.OS === "android" ? (
        <BlurTargetView ref={feedBlurTarget} style={styles.root}>
          <LoveAtmosphere />
          {feedList}
        </BlurTargetView>
      ) : (
        <View style={styles.root}>
          <LoveAtmosphere />
          {feedList}
        </View>
      )}
      {pinnedGlassHeader}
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
      <PrivateFeaturePrompt
        feature={lockedFeature}
        onClose={() => setLockedFeature(null)}
        onUpgrade={() => {
          setLockedFeature(null);
          router.push({ pathname: "/love/membership", params: { from: "upgrade", accountType: "private" } } as any);
        }}
      />
    </View>
  );
}

/** Clean Eventis-style single-row frosted glass header: Avatar + Greeting | Search Icon + Bell Icon (expands search in-place). */
function HomeTopBar({
  username,
  avatarUrl,
  searchOpen,
  query,
  onChangeQuery,
  onSearchToggle,
  onAvatarPress,
  onNotifications,
}: {
  username?: string;
  avatarUrl?: string;
  searchOpen: boolean;
  query: string;
  onChangeQuery: (text: string) => void;
  onSearchToggle: () => void;
  onAvatarPress: () => void;
  onNotifications: () => void;
}) {
  const { unreadCount } = useFindLoveNotifications();
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const showAvatar = Boolean(avatarUrl && failedAvatarUrl !== avatarUrl);

  const initials = (username?.trim().slice(0, 2) || "FL").toUpperCase();

  if (searchOpen) {
    return (
      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <View style={[styles.searchPill, { flex: 1 }]}>
          <Ionicons name="search-outline" size={18} color="#9CA3B2" />
          <TextInput
            value={query}
            onChangeText={onChangeQuery}
            placeholder="Find your partner..."
            placeholderTextColor="#717889"
            style={[styles.searchInput, { color: colors.foreground }]}
            returnKeyType="search"
            autoCapitalize="none"
            autoFocus
            accessibilityLabel="Search Love profiles"
          />
          {query ? (
            <Pressable
              onPress={() => onChangeQuery("")}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={18} color="#9CA3B2" />
            </Pressable>
          ) : null}
        </View>
        <Pressable
          onPress={onSearchToggle}
          hitSlop={6}
          style={({ pressed }) => [
            styles.topIcon,
            { opacity: pressed ? 0.78 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Close search"
        >
          <Ionicons name="close" size={19} color="#FFFFFF" />
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
      <Pressable
        onPress={onAvatarPress}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel="Open your FindLove profile"
        style={({ pressed }) => [
          styles.userRow,
          { opacity: pressed ? 0.82 : 1 },
        ]}
      >
        <View style={styles.headerAvatarWrap}>
          {showAvatar ? (
            <Image
              source={{ uri: avatarUrl }}
              style={styles.headerAvatar}
              resizeMode="cover"
              onError={() => setFailedAvatarUrl(avatarUrl ?? null)}
            />
          ) : (
            <View style={[styles.headerAvatar, styles.headerAvatarFallback]}>
              <Text style={[styles.headerAvatarInitials, { color: colors.primary }]}>
                {initials}
              </Text>
            </View>
          )}
        </View>
        <View style={styles.greetingCopy}>
          <Text style={styles.greetingSub} numberOfLines={1}>
            {username ? `Hello, ${username}` : "Welcome back"}
          </Text>
          <Text style={styles.greetingTitle} numberOfLines={1}>
            Let’s Find a Match
          </Text>
        </View>
      </Pressable>

      <View style={styles.headerActions}>
        <Pressable
          onPress={onSearchToggle}
          hitSlop={6}
          style={({ pressed }) => [
            styles.topIcon,
            { opacity: pressed ? 0.78 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Search profiles"
        >
          <Ionicons name="search-outline" size={19} color="#FFFFFF" />
        </Pressable>

        <Pressable
          onPress={onNotifications}
          hitSlop={6}
          style={({ pressed }) => [
            styles.topIcon,
            { opacity: pressed ? 0.78 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel={unreadCount ? `Notifications, ${unreadCount} new` : "Notifications"}
        >
          <Ionicons
            name={unreadCount ? "notifications" : "notifications-outline"}
            size={19}
            color="#FFFFFF"
          />
          {unreadCount ? (
            <View style={[styles.bellBadge, { backgroundColor: colors.primary, borderColor: "#07070B" }]}>
              <Text style={styles.bellBadgeText}>{unreadCount > 9 ? "9+" : unreadCount}</Text>
            </View>
          ) : null}
        </Pressable>
      </View>
    </View>
  );
}

const GRID_GAP = 10;
const MAX_GRID_WIDTH = 1080;

const styles = StyleSheet.create({
  root: { flex: 1 },
  unifiedHeader: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    overflow: "hidden",
  },
  headerBlurWrap: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: "hidden",
  },
  headerGlassHairline: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.11)",
  },
  headerSearchWrap: {
    width: "100%",
    maxWidth: MAX_GRID_WIDTH,
    alignSelf: "center",
    paddingBottom: 10,
  },
  feedControls: {
    width: "100%",
    maxWidth: MAX_GRID_WIDTH,
    alignSelf: "center",
    marginBottom: 12,
  },
  topBar: {
    width: "100%",
    maxWidth: MAX_GRID_WIDTH,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 10,
  },
  userRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  headerAvatarWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: "rgba(255, 255, 255, 0.22)",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  headerAvatar: {
    width: 37,
    height: 37,
    borderRadius: 18.5,
  },
  headerAvatarFallback: {
    backgroundColor: "rgba(255, 31, 107, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerAvatarInitials: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  greetingCopy: {
    flex: 1,
    minWidth: 0,
  },
  greetingSub: {
    color: "#9CA3B2",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  greetingTitle: {
    color: "#FFFFFF",
    fontSize: 17.5,
    letterSpacing: -0.35,
    fontFamily: "Inter_700Bold",
    marginTop: 1,
  },
  bellBadge: {
    position: "absolute",
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  bellBadgeText: { color: "#FFFFFF", fontSize: 9, fontFamily: "Inter_700Bold" },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  topIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.09)",
    backgroundColor: "#181922",
    alignItems: "center",
    justifyContent: "center",
  },
  searchPill: {
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
    backgroundColor: "rgba(24, 25, 34, 0.90)",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 13,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: "Inter_400Regular",
    paddingVertical: 6,
  },
  segmentTrack: {
    flexDirection: "row",
    height: 40,
    borderRadius: 999,
    padding: 3.5,
    backgroundColor: "rgba(255, 255, 255, 0.055)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.11)",
    gap: 4,
  },
  segmentPill: {
    flex: 1,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentPillActive: {
    backgroundColor: "rgba(255, 255, 255, 0.15)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
  },
  segmentText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  onlineSegmentInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  segmentOnlineDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  filterStripWrap: {
    marginTop: -2,
  },
  listContent: { flexGrow: 1, paddingTop: 2, paddingBottom: 20 },
  loadingContent: { width: "100%", maxWidth: MAX_GRID_WIDTH, alignSelf: "center", paddingTop: 4 },
  header: { width: "100%", maxWidth: MAX_GRID_WIDTH, alignSelf: "center", paddingBottom: 4 },
  errorBanner: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 15, paddingHorizontal: 13, paddingVertical: 11, marginBottom: 10 },
  errorText: { flex: 1, fontSize: 12, lineHeight: 17, fontFamily: "Inter_400Regular" },
  retryText: { fontSize: 12, fontFamily: "Inter_700Bold" },
  resultsRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  resultsTitle: { fontSize: 12.5, fontFamily: "Inter_600SemiBold" },
  columnRow: { flexDirection: "row", gap: GRID_GAP, maxWidth: MAX_GRID_WIDTH, width: "100%", alignSelf: "center" },
  cardCell: { alignSelf: "stretch" },
  emptyState: { alignItems: "center", justifyContent: "center", paddingVertical: 70, paddingHorizontal: 24 },
  emptyIcon: { width: 72, height: 72, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  emptyTitle: { fontSize: 20, fontFamily: "Inter_700Bold", marginTop: 18 },
  emptyText: { fontSize: 14, fontFamily: "Inter_400Regular", marginTop: 7, textAlign: "center" },
  resetText: { fontSize: 14, fontFamily: "Inter_700Bold", marginTop: 18 },
});
