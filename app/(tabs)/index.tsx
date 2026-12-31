import { useRequireAccount } from "@/context/AccountPromptContext";
import { useChromeVisibility } from "@/context/ChromeVisibilityContext";
import { type InfiniteData, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { fetchHomeEventPage, USE_EVENTS_API } from "@/services/eventApi";
import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { useFocusEffect, useRouter } from "expo-router";
import React, { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  AppState,
  Image,
  FlatList,
  Linking,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { mainTabBarHeight } from "@/constants/tabLayout";

import { AskEviePill } from "@/components/assistant/AskEviePill";
import { CategoryPill } from "@/components/CategoryPill";
import { EventCard } from "@/components/EventCard";
import {
  canUseLiquidGlass,
  LiquidGlassBackdrop,
  LiquidGlassGroup,
} from "@/components/LiquidGlassSurface";
import { getEventStart } from "@/constants/eventPresentation";
import { useNotificationsOptional } from "@/context/NotificationsContext";
import { EventCardSkeleton } from "@/components/SkeletonLoader";
import { StoriesBar } from "@/components/StoriesBar";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import {
  hapticLight,
  hapticRefreshDone,
  hapticRefreshStart,
  hapticTick,
} from "@/utils/haptics";
import { useEvents } from "@/context/EventsContext";
import { useColors } from "@/hooks/useColors";
import { useLocationPermission } from "@/hooks/useLocationPermission";
import { useOrganiserAccess } from "@/hooks/useOrganiserAccess";
import { DEMO_POST_ORDER } from "@/constants/featuredDemoPosts";
import { useFeedAnalytics } from "@/hooks/useFeedAnalytics";
import { useStories } from "@/context/StoriesContext";

const PAGE_PADDING = 20;
const FEED_PAGE_SIZE = 6;
const ALL_EVENTS_SINCE = "1970-01-01";

type EventsView = "nearby" | "all";

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function getFirstName(username?: string): string {
  const raw = (username ?? "").trim();
  if (!raw) return "there";
  const token = raw.split(/[\s._-]+/).find(Boolean) ?? raw;
  return token.charAt(0).toUpperCase() + token.slice(1);
}

export default function HomeScreen() {
  const colors = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { user, isRestoringOrganiser, refreshOrganiserSubscription } = useAuth();
  const [headerAvatarFailed, setHeaderAvatarFailed] = useState(false);
  const headerAvatarUri = user?.avatarUrl;

  useEffect(() => {
    setHeaderAvatarFailed(false);
  }, [headerAvatarUri]);
  const requireAccount = useRequireAccount();
  const { step: organiserStep, openOrganiserFlow } = useOrganiserAccess();
  const application = user?.organiserApplication;
  const organiserLabel = isRestoringOrganiser ? "Checking access…" : application?.status === "IN_REVIEW" ? "In Review"
    : application?.status === "REJECTED" ? "Reapply"
    : application?.status === "PENDING_PAYMENT" ? "Pending"
    : organiserStep === "ready" ? "Dashboard" : organiserStep === "setup" ? "Set up organizer" : "Become organizer";

  const organizerConfig = useMemo(() => {
    if (isRestoringOrganiser) {
      return {
        label: "Checking access…",
        icon: "time-outline" as const,
        bg: "rgba(255, 255, 255, 0.08)",
        border: "rgba(255, 255, 255, 0.2)",
        color: colors.foreground,
      };
    }
    if (application?.status === "IN_REVIEW") {
      return {
        label: "In Review",
        icon: "time-outline" as const,
        bg: "rgba(255, 179, 0, 0.12)",
        border: "rgba(255, 179, 0, 0.35)",
        color: "#FFB300",
      };
    }
    if (application?.status === "PENDING_PAYMENT") {
      return {
        label: "Pending",
        icon: "card-outline" as const,
        bg: "rgba(255, 179, 0, 0.12)",
        border: "rgba(255, 179, 0, 0.35)",
        color: "#FFB300",
      };
    }
    if (application?.status === "REJECTED") {
      return {
        label: "Reapply",
        icon: "alert-circle-outline" as const,
        bg: "rgba(10, 132, 255, 0.14)",
        border: "rgba(10, 132, 255, 0.36)",
        color: colors.primary,
      };
    }
    if (organiserStep === "ready") {
      return {
        label: "Organiser",
        icon: "grid-outline" as const,
        bg: "rgba(10, 132, 255, 0.14)",
        border: "rgba(10, 132, 255, 0.36)",
        color: colors.primary,
      };
    }
    return null;
  }, [application?.status, organiserStep, colors.primary, colors.foreground, isRestoringOrganiser]);

  const greetingLine = getTimeGreeting();
  const firstName = useMemo(() => getFirstName(user?.username), [user?.username]);

  const handleOrganizerPress = useCallback(() => {
    if (requireAccount("create")) openOrganiserFlow();
  }, [openOrganiserFlow, requireAccount]);

  const flatListRef = useRef<FlatList<any>>(null);
  const { progress: chromeProgress, setChromeHidden, showChrome } = useChromeVisibility();
  const [headerHeight, setHeaderHeight] = useState(() => insets.top + 54);
  const lastScrollYRef = useRef(0);
  const scrollAnchorYRef = useRef(0);
  const scrollDirRef = useRef<"up" | "down" | null>(null);
  const pullDetentFiredRef = useRef(false);
  const notifications = useNotificationsOptional();
  const unreadNotifications = notifications?.unreadCount ?? 0;
  const catalogue = useEvents(!USE_EVENTS_API);
  const { categories } = catalogue;
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [refreshing, setRefreshing] = useState(false);
  const [visibleCount, setVisibleCount] = useState(FEED_PAGE_SIZE);
  const [pendingNewCount, setPendingNewCount] = useState(0);
  const [pendingNewAvatars, setPendingNewAvatars] = useState<string[]>([]);
  const loadedEventIdsRef = useRef<Set<string>>(new Set());
  const pendingPageRef = useRef<Awaited<ReturnType<typeof fetchHomeEventPage>> | null>(null);
  const checkingNewRef = useRef(false);
  const newFeedsAnim = useRef(new Animated.Value(0)).current;
  const { viewerOpen, refresh: refreshStories, collections: storyCollections } = useStories();
  const [cardCovered, setCardCovered] = useState(false);
  const feedAnalytics = useFeedAnalytics(selectedCategory === "All" ? "home" : "category", viewerOpen || cardCovered);
  const location = useLocationPermission();

  // A fixed, far-past date rather than "now": the landing page shows every
  // published event (upcoming, ongoing and past), never hiding one because its
  // date has passed. Kept truthy so the API still applies excludeCategories
  // and includes like/comment counts, which only run when activeSince is set.
  const since = ALL_EVENTS_SINCE;
  const queryKey = useMemo(() => ["home-events", user?.id ?? "guest", selectedCategory, since], [user?.id, selectedCategory, since]);
  const queryClient = useQueryClient();
  const { data, isPending, error: pageError, isFetching, hasNextPage, fetchNextPage, refetch } = useInfiniteQuery({
    queryKey,
    enabled: USE_EVENTS_API,
    initialPageParam: 1,
    queryFn: ({ pageParam }) => fetchHomeEventPage(pageParam, selectedCategory, since),
    getNextPageParam: last => last.nextPage,
    staleTime: 30_000,
    retry: 1,
  });
  const pageEvents = useMemo(() => {
    const byId = new Map(data?.pages.flatMap(page => page.items.map(item => [item.id, item] as const)));
    return Array.from(byId.values());
  }, [data]);
  const events = USE_EVENTS_API ? pageEvents : catalogue.events;
  const isLoading = USE_EVENTS_API ? isPending : catalogue.isLoading;
  const error = USE_EVENTS_API ? pageError : catalogue.error;
  const refreshCatalogue = catalogue.refreshEvents;
  const refreshEvents = useCallback(async () => {
    if (!USE_EVENTS_API) return refreshCatalogue();
    queryClient.setQueryData<InfiniteData<Awaited<ReturnType<typeof fetchHomeEventPage>>>>(queryKey, old =>
      old && old.pages.length > 1 ? { pages: old.pages.slice(0, 1), pageParams: old.pageParams.slice(0, 1) } : old);
    await refetch();
  }, [user?.id, queryKey, queryClient, refetch, refreshCatalogue]);
  // No timing-based filtering here: every published event (upcoming, ongoing
  // or past) stays on the landing page. An event only disappears when it's
  // unpublished or deleted, which the API's published-only query already enforces.
  const currentEvents = events;

  const filtered = useMemo(() => {
    const list =
      selectedCategory === "All"
        ? currentEvents
        : currentEvents.filter((e) => e.category === selectedCategory);
    // Demo/featured posts are pinned first; everything else is ordered by
    // start date/time, latest first, so a newly published event slots into
    // its correct chronological position automatically.
    return [...list].sort((a, b) => {
      const first = DEMO_POST_ORDER.indexOf(a.id);
      const second = DEMO_POST_ORDER.indexOf(b.id);
      if (first >= 0 || second >= 0) {
        return (first < 0 ? Infinity : first) - (second < 0 ? Infinity : second);
      }
      const aStart = getEventStart(a)?.getTime() ?? 0;
      const bStart = getEventStart(b)?.getTime() ?? 0;
      return bStart - aStart;
    });
  }, [currentEvents, selectedCategory]);
  const needsMore = USE_EVENTS_API && !!hasNextPage && filtered.length < visibleCount;
  React.useEffect(() => {
    if (needsMore && !isFetching && !pageError) void fetchNextPage();
  }, [needsMore, isFetching, pageError, fetchNextPage]);
  const showSkeletons = filtered.length === 0 && (!user || isLoading || (needsMore && !pageError));
  const activeFeedKeyRef = useRef("");
  const currentFeedKey = `${user?.id ?? "guest"}:${selectedCategory}:${since}`;
  activeFeedKeyRef.current = currentFeedKey;

  React.useEffect(() => {
    loadedEventIdsRef.current = new Set(events.map((item) => item.id));
  }, [events]);

  React.useEffect(() => {
    setPendingNewCount(0);
    setPendingNewAvatars([]);
    pendingPageRef.current = null;
  }, [currentFeedKey]);

  React.useEffect(() => {
    Animated.spring(newFeedsAnim, {
      toValue: pendingNewCount > 0 ? 1 : 0,
      friction: 7,
      tension: 85,
      useNativeDriver: Platform.OS !== "web",
    }).start();
  }, [pendingNewCount, newFeedsAnim]);

  const recheck = useCallback(async () => {
    if (!USE_EVENTS_API) {
      void refreshCatalogue();
      return;
    }
    if (checkingNewRef.current) return;
    // Recover from an empty/errored initial load right away.
    if (loadedEventIdsRef.current.size === 0) {
      void refetch({ cancelRefetch: false });
      return;
    }

    const requestFeedKey = activeFeedKeyRef.current;
    checkingNewRef.current = true;
    try {
      const fresh = await fetchHomeEventPage(1, selectedCategory, since);
      if (activeFeedKeyRef.current !== requestFeedKey) return;

      const newItems = fresh.items.filter((item) => !loadedEventIdsRef.current.has(item.id));
      if (newItems.length > 0) {
        pendingPageRef.current = fresh;
        setPendingNewCount(newItems.length);
        const avatars = Array.from(
          new Set(
            newItems
              .map((item) => item.organizerAvatarUrl || item.image)
              .filter((uri): uri is string => typeof uri === "string" && uri.trim().length > 0),
          ),
        ).slice(0, 3);
        setPendingNewAvatars(avatars);
      } else if ((data?.pages.length ?? 0) <= 1 && lastScrollYRef.current <= 48) {
        // No new events, but quietly keep top-of-feed interaction counts fresh.
        queryClient.setQueryData<InfiniteData<Awaited<ReturnType<typeof fetchHomeEventPage>>>>(
          queryKey,
          (old) =>
            old
              ? { pages: [fresh, ...old.pages.slice(1)], pageParams: old.pageParams }
              : { pages: [fresh], pageParams: [1] },
        );
      }
    } catch {
      // Silent background poll failure; keep current feed untouched.
    } finally {
      checkingNewRef.current = false;
    }
  }, [data?.pages.length, queryClient, queryKey, refetch, refreshCatalogue, selectedCategory, since]);

  const onRefresh = useCallback(async () => {
    hapticRefreshStart();
    showChrome();
    setPendingNewCount(0);
    setPendingNewAvatars([]);
    pendingPageRef.current = null;
    setVisibleCount(FEED_PAGE_SIZE);
    setRefreshing(true);
    let succeeded = false;
    try {
      await Promise.all([
        refreshEvents(),
        user ? refreshStories() : Promise.resolve(),
        user ? refreshOrganiserSubscription().catch(() => {}) : Promise.resolve(),
      ]);
      succeeded = true;
    } finally {
      setRefreshing(false);
      if (succeeded) hapticRefreshDone();
    }
  }, [refreshEvents, refreshOrganiserSubscription, refreshStories, showChrome, user]);

  const handleLoadNewFeeds = useCallback(async () => {
    hapticRefreshStart();
    const cachedFreshPage = pendingPageRef.current;
    pendingPageRef.current = null;
    setPendingNewCount(0);
    setPendingNewAvatars([]);
    showChrome();
    setVisibleCount(FEED_PAGE_SIZE);
    flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
    if (USE_EVENTS_API && cachedFreshPage) {
      queryClient.setQueryData<InfiniteData<Awaited<ReturnType<typeof fetchHomeEventPage>>>>(
        queryKey,
        { pages: [cachedFreshPage], pageParams: [1] },
      );
    }
    await Promise.all([
      refreshEvents(),
      user ? refreshStories() : Promise.resolve(),
      user ? refreshOrganiserSubscription().catch(() => {}) : Promise.resolve(),
    ]);
  }, [queryClient, queryKey, refreshEvents, refreshOrganiserSubscription, refreshStories, showChrome, user]);

  const handleFeedScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = event.nativeEvent.contentOffset.y;
      const prevY = lastScrollYRef.current;
      lastScrollYRef.current = y;

      // Tactile detent as the user pulls past the refresh threshold at the top of the feed.
      if (y < -52 && !pullDetentFiredRef.current) {
        pullDetentFiredRef.current = true;
        hapticTick();
      } else if (y >= -10 && pullDetentFiredRef.current) {
        pullDetentFiredRef.current = false;
      }

      // Never hide near the top of the feed or during iOS pull-to-refresh bounce.
      if (y <= 48) {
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
    [setChromeHidden],
  );

  useFocusEffect(
    useCallback(() => {
      showChrome();
      if (USE_EVENTS_API && queryClient.getQueryState(queryKey)?.isInvalidated) void refreshEvents();
      // Recheck the feed while the landing page is open, so a dropped
      // connection recovers on its own when the API becomes reachable again.
      const interval = setInterval(() => {
        if (AppState.currentState === "active") {
          void recheck();
          if (user) void refreshStories();
        }
      }, 30_000);
      const appState = AppState.addEventListener("change", (state) => {
        if (state === "active") void recheck();
      });
      const onOnline = () => { void recheck(); };
      if (Platform.OS === "web") window.addEventListener("online", onOnline);

      return () => {
        showChrome();
        clearInterval(interval);
        appState.remove();
        if (Platform.OS === "web") window.removeEventListener("online", onOnline);
      };
    }, [recheck, queryClient, queryKey, refreshEvents, refreshStories, showChrome, user]),
  );

  const categoryScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const categoryLayouts = useRef<Record<string, { x: number; width: number }>>({});

  const visibleCategories = useMemo(
    () => categories.filter((c) => c !== "All"),
    [categories],
  );

  const selectCategory = useCallback(
    (category: string) => {
      hapticTick();
      setVisibleCount(FEED_PAGE_SIZE);
      const next = category === "All" || selectedCategory === category ? "All" : category;
      setSelectedCategory(next);
      if (next === "All") {
        categoryScrollRef.current?.scrollTo({ x: 0, animated: true });
        return;
      }
      const index = visibleCategories.indexOf(next);
      const layout = categoryLayouts.current[next];
      const fallbackX = index <= 0 ? 0 : Math.max(0, (index + 1) * 76 - 20);
      const targetX = layout ? Math.max(0, layout.x - 20) : fallbackX;
      categoryScrollRef.current?.scrollTo({ x: targetX, animated: true });
    },
    [selectedCategory, visibleCategories],
  );
  const organizerAvatarLookup = useMemo(() => {
    const byKey = new Map<string, string>();
    for (const group of storyCollections) {
      const avatar = group.organizerAvatar?.trim();
      if (!avatar) continue;
      if (group.id) byKey.set(group.id, avatar);
      if (group.organizerName) byKey.set(group.organizerName.trim().toLowerCase(), avatar);
    }
    return byKey;
  }, [storyCollections]);

  const visibleEvents = useMemo(() => {
    if (showSkeletons) return [];
    return filtered.slice(0, visibleCount).map((item) => {
      if (item.organizerAvatarUrl) return item;
      const fromOwnAccount =
        user && item.ownerId && item.ownerId === user.id
          ? user.organisation?.logoUrl || user.avatarUrl
          : undefined;
      const fromStories =
        (item.organisationId ? organizerAvatarLookup.get(item.organisationId) : undefined) ||
        (item.ownerId ? organizerAvatarLookup.get(item.ownerId) : undefined) ||
        organizerAvatarLookup.get(item.organizer.trim().toLowerCase());
      const resolved = fromOwnAccount || fromStories;
      return resolved ? { ...item, organizerAvatarUrl: resolved } : item;
    });
  }, [filtered, visibleCount, showSkeletons, user, organizerAvatarLookup]);
  const loadMore = useCallback(() => {
    if (isLoading || refreshing) return;
    if (visibleCount < filtered.length) setVisibleCount(count => count + FEED_PAGE_SIZE);
    else if (hasNextPage && !isFetching && !pageError) setVisibleCount(count => count + FEED_PAGE_SIZE);
  }, [isLoading, refreshing, filtered.length, visibleCount, hasNextPage, isFetching, pageError]);

  const openSearch = useCallback(() => {
    router.push("/search");
  }, [router]);

  const renderBody = () => {
    if (!showSkeletons && error && !currentEvents.length) {
      return (
        <StateMessage
          icon="cloud-offline-outline"
          title="Couldn't load events"
          text="Check your connection and try again."
          actionLabel="Try again"
          onAction={refreshEvents}
        />
      );
    }

    if (!showSkeletons && !currentEvents.length && selectedCategory === "All") {
      return (
        <StateMessage
          icon="sparkles-outline"
          title="Great experiences are on the way"
          text="No live events just yet — exciting concerts, hangouts, and moments are being curated for you. Check back soon!"
          accent
        />
      );
    }

    return (
      <>
        {user && location.status === "undetermined" && (
          <LocationPrompt onAllow={location.request} onDismiss={location.decline} />
        )}

        {/* Category filters — seamlessly on the same Home page canvas */}
        <View
          style={[
            styles.categoryBarWrap,
            {
              backgroundColor: colors.background,
              borderBottomColor: isDark
                ? "rgba(255, 255, 255, 0.09)"
                : "rgba(10, 16, 34, 0.07)",
            },
          ]}
        >
          <ScrollView
            ref={categoryScrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.bleed}
            contentContainerStyle={styles.categoryScrollContent}
          >
            <AskEviePill />
            {visibleCategories.map((cat) => (
              <View
                key={cat}
                onLayout={(e) => {
                  categoryLayouts.current[cat] = {
                    x: e.nativeEvent.layout.x,
                    width: e.nativeEvent.layout.width,
                  };
                }}
              >
                <CategoryPill
                  category={cat}
                  isSelected={selectedCategory === cat}
                  onPress={selectCategory}
                />
              </View>
            ))}
          </ScrollView>
        </View>

        {/* Skeletons or empty state */}
        {showSkeletons ? (
          <View style={styles.feedContainer}>
            <EventCardSkeleton inset={14} />
            <EventCardSkeleton inset={14} />
          </View>
        ) : !filtered.length ? (
          <StateMessage
            icon="sparkles-outline"
            title={`No ${selectedCategory} events just yet`}
            text={`Nothing in ${selectedCategory} right now — explore another vibe or browse all upcoming events.`}
            actionLabel="Explore all events"
            onAction={() => selectCategory("All")}
            compact
            accent
          />
        ) : null}
      </>
    );
  };

  const topBarTranslateY = chromeProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -(headerHeight + 8)],
  });
  const newFeedsChromeShift = chromeProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -(headerHeight - insets.top - 2)],
  });
  const newFeedsEntranceY = newFeedsAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-14, 0],
  });
  const newFeedsScale = newFeedsAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.86, 1],
  });

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Floating Transparent Liquid-Glass Top Bar (matches bottom floating tab bar) */}
      <Animated.View
        onLayout={(e) => {
          const next = Math.round(e.nativeEvent.layout.height);
          if (next > 0 && Math.abs(next - headerHeight) > 1) {
            setHeaderHeight(next);
          }
        }}
        style={[
          styles.floatingTopHeader,
          {
            paddingTop: insets.top + 8,
            backgroundColor:
              Platform.OS === "ios"
                ? "transparent"
                : Platform.OS === "web"
                  ? "rgba(18, 18, 22, 0.52)"
                  : "rgba(18, 18, 22, 0.76)",
            borderBottomColor: "rgba(255, 255, 255, 0.14)",
            ...(Platform.OS === "web"
              ? ({
                  backdropFilter: "blur(24px) saturate(1.4)",
                  WebkitBackdropFilter: "blur(24px) saturate(1.4)",
                } as any)
              : {}),
            transform: [{ translateY: topBarTranslateY }],
          },
        ]}
      >
        <LiquidGlassBackdrop
          glassStyle="regular"
          colorScheme="dark"
          fallbackIntensity={88}
          fallbackTintColor="rgba(18, 18, 22, 0.44)"
        />
        {!user ? (
          <View style={[styles.headerRow, { gap: 8 }]}>
            <Pressable
              onPress={openSearch}
              accessibilityRole="button"
              accessibilityLabel="Search events"
              style={[
                styles.guestSearchPill,
                {
                  backgroundColor: "rgba(255, 255, 255, 0.09)",
                  borderColor: "rgba(255, 255, 255, 0.16)",
                },
              ]}
            >
              <Ionicons name="search-outline" size={16} color={colors.mutedForeground} />
              <Text numberOfLines={1} style={[styles.guestSearchText, { color: colors.mutedForeground }]}>
                Search events
              </Text>
            </Pressable>
            <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
              <Pressable
                onPress={() => requireAccount("login")}
                accessibilityRole="button"
                style={[
                  styles.guestLogin,
                  {
                    backgroundColor: "rgba(255, 255, 255, 0.09)",
                    borderColor: "rgba(255, 255, 255, 0.16)",
                  },
                ]}
              >
                <Text style={[styles.guestLoginText, { color: colors.foreground }]}>Log in</Text>
              </Pressable>
              <Pressable
                onPress={() => requireAccount("continue")}
                style={[styles.guestJoin, { backgroundColor: colors.primary }]}
                accessibilityRole="button"
              >
                <Text style={[styles.guestJoinText, { color: colors.primaryForeground }]}>Sign up</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={styles.headerRow}>
            <Pressable
              onPress={() => router.push("/profile" as any)}
              style={({ pressed }) => [styles.leftActions, pressed && { opacity: 0.78 }]}
              accessibilityRole="button"
              accessibilityLabel={`Open profile for ${firstName}`}
            >
              {/* Profile Avatar */}
              <View
                style={[
                  styles.profileAvatarBtn,
                  {
                    borderColor:
                      headerAvatarUri && !headerAvatarFailed
                        ? colors.border
                        : "rgba(10, 132, 255, 0.45)",
                    backgroundColor:
                      headerAvatarUri && !headerAvatarFailed
                        ? colors.card
                        : user?.username
                          ? colors.primary
                          : colors.secondary,
                  },
                ]}
              >
                {headerAvatarUri && !headerAvatarFailed ? (
                  <Image
                    source={{ uri: headerAvatarUri }}
                    style={styles.avatarImg}
                    resizeMode="cover"
                    onError={() => setHeaderAvatarFailed(true)}
                  />
                ) : user?.username ? (
                  <Text style={[styles.avatarLetterText, { color: colors.primaryForeground }]}>
                    {user.username.charAt(0).toUpperCase()}
                  </Text>
                ) : (
                  <Ionicons name="person" size={17} color={colors.foreground} />
                )}
              </View>

              {/* Personal Greeting + First Name */}
              <View style={styles.greetingCol}>
                <Text
                  style={[styles.greetingEyebrow, { color: colors.mutedForeground }]}
                  numberOfLines={1}
                >
                  {greetingLine}
                </Text>
                <Text
                  style={[styles.greetingName, { color: colors.foreground }]}
                  numberOfLines={1}
                >
                  {firstName}
                </Text>
              </View>
            </Pressable>

            <LiquidGlassGroup spacing={8} style={styles.headerActions}>
              {organizerConfig ? (
                <Pressable
                  onPress={handleOrganizerPress}
                  style={({ pressed }) => [
                    styles.organizerPill,
                    {
                      backgroundColor: organizerConfig.bg,
                      borderColor: organizerConfig.border,
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={organizerConfig.label}
                >
                  <Ionicons name={organizerConfig.icon} size={14} color={organizerConfig.color} />
                  <Text style={[styles.organizerPillText, { color: organizerConfig.color }]}>
                    {organizerConfig.label}
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                onPress={openSearch}
                style={({ pressed }) => [
                  styles.iconBtn,
                  {
                    backgroundColor: canUseLiquidGlass()
                      ? "transparent"
                      : "rgba(255, 255, 255, 0.09)",
                    borderColor: canUseLiquidGlass()
                      ? "transparent"
                      : "rgba(255, 255, 255, 0.16)",
                    borderWidth: canUseLiquidGlass() ? 0 : StyleSheet.hairlineWidth,
                    opacity: pressed ? 0.74 : 1,
                    transform: [{ scale: pressed ? 0.94 : 1 }],
                    overflow: "hidden",
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Search events"
              >
                {canUseLiquidGlass() ? (
                  <LiquidGlassBackdrop
                    glassStyle="regular"
                    interactive
                    colorScheme="dark"
                    borderRadius={999}
                  />
                ) : null}
                <Ionicons name="search-outline" size={19} color={colors.foreground} />
              </Pressable>

              <Pressable
                onPress={() => router.push("/notifications" as any)}
                style={({ pressed }) => [
                  styles.iconBtn,
                  {
                    backgroundColor: canUseLiquidGlass()
                      ? "transparent"
                      : "rgba(255, 255, 255, 0.09)",
                    borderColor: canUseLiquidGlass()
                      ? "transparent"
                      : "rgba(255, 255, 255, 0.16)",
                    borderWidth: canUseLiquidGlass() ? 0 : StyleSheet.hairlineWidth,
                    opacity: pressed ? 0.74 : 1,
                    transform: [{ scale: pressed ? 0.94 : 1 }],
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Notifications"
              >
                {canUseLiquidGlass() ? (
                  <LiquidGlassBackdrop
                    glassStyle="regular"
                    interactive
                    colorScheme="dark"
                    borderRadius={999}
                  />
                ) : null}
                <Ionicons name="notifications-outline" size={19} color={colors.foreground} />
                {unreadNotifications > 0 ? (
                  <View style={[styles.notifBadge, { backgroundColor: colors.primary, borderColor: colors.background }]}>
                    <Text style={[styles.notifBadgeText, { color: colors.primaryForeground }]}>
                      {unreadNotifications > 9 ? "9+" : unreadNotifications}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            </LiquidGlassGroup>
          </View>
        )}
      </Animated.View>

      {/* Full-rounded floating "New events" pill */}
      {pendingNewCount > 0 ? (
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.newFeedsHost,
            {
              top: headerHeight + 10,
              transform: [{ translateY: newFeedsChromeShift }],
            },
          ]}
        >
          <Animated.View
            style={{
              opacity: newFeedsAnim,
              transform: [
                { translateY: newFeedsEntranceY },
                { scale: newFeedsScale },
              ],
            }}
          >
            <Pressable
              onPress={() => void handleLoadNewFeeds()}
              accessibilityRole="button"
              accessibilityLabel={
                pendingNewCount === 1
                  ? "1 new event available. Tap to view."
                  : `${pendingNewCount} new events available. Tap to view.`
              }
              style={({ pressed }) => [
                styles.newFeedsPill,
                {
                  backgroundColor: colors.primary,
                  opacity: pressed ? 0.9 : 1,
                  transform: [{ scale: pressed ? 0.96 : 1 }],
                },
              ]}
            >
              <Ionicons name="arrow-up" size={14} color={colors.primaryForeground} />
              {pendingNewAvatars.length > 0 ? (
                <View style={styles.newFeedsAvatarStack}>
                  {pendingNewAvatars.map((uri, idx) => (
                    <Image
                      key={uri}
                      source={{ uri }}
                      style={[
                        styles.newFeedsAvatar,
                        idx > 0 && styles.newFeedsAvatarOverlap,
                      ]}
                    />
                  ))}
                </View>
              ) : null}
              <Text style={styles.newFeedsText}>
                {pendingNewCount === 1
                  ? "New event"
                  : `${pendingNewCount} new events`}
              </Text>
            </Pressable>
          </Animated.View>
        </Animated.View>
      ) : null}

      <FlatList
        ref={flatListRef}
        key={selectedCategory}
        data={visibleEvents}
        keyExtractor={(event) => event.id}
        renderItem={({ item }) => (
          <EventCard event={item} variant="feed" inset={0} source={selectedCategory === "All" ? "home" : "category"} onMediaReady={feedAnalytics.onMediaReady} onTrackingBlocked={setCardCovered} />
        )}
        onScroll={handleFeedScroll}
        ListHeaderComponent={
          <>
            {application && application.status === "REJECTED" ? (
              <View style={{ margin: 20, padding: 16, borderRadius: 12, backgroundColor: colors.card, gap: 8 }}>
                <Text style={{ color: colors.foreground, fontWeight: "700" }}>
                  {`Organizer Application Status: ${application.status.replace("_", " ")}`}
                </Text>
                <Text style={{ color: colors.foreground }}>
                  {`Reason: ${application.rejectionReason}. You can reapply with a new verified payment.`}
                </Text>
                <Pressable onPress={() => openOrganiserFlow()} accessibilityRole="button">
                  <Text style={{ color: colors.primary, fontWeight: "700" }}>Apply again</Text>
                </Pressable>
              </View>
            ) : null}
            {user ? <StoriesBar user={user} onOpenBecomeOrganizer={handleOrganizerPress} /> : null}
            {renderBody()}
          </>
        }
        ListFooterComponent={pageError && visibleEvents.length > 0 && hasNextPage ? (
          <Pressable onPress={() => void fetchNextPage()} accessibilityRole="button" style={styles.feedFooterWrap}>
            <View style={[styles.feedFooterPill, { borderColor: `${colors.primary}44`, backgroundColor: `${colors.primary}14` }]}>
              <Ionicons name="refresh-outline" size={14} color={colors.primary} />
              <Text style={[styles.feedFooterPillText, { color: colors.primary }]}>Load more</Text>
            </View>
          </Pressable>
        ) : visibleEvents.length ? (
          visibleCount < filtered.length || hasNextPage ? (
            <View style={styles.feedFooterWrap}>
              <ActivityIndicator size="small" color={colors.primary} />
            </View>
          ) : (
            <View style={styles.feedEndWrap}>
              <View style={styles.feedEndOrnament}>
                <View style={[styles.feedEndLine, { backgroundColor: colors.border }]} />
                <View style={[styles.feedEndDot, { backgroundColor: colors.mutedForeground }]} />
                <View style={[styles.feedEndLine, { backgroundColor: colors.border }]} />
              </View>
              <Pressable
                onPress={() => {
                  hapticLight();
                  flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
                }}
                accessibilityRole="button"
                accessibilityLabel="Back to top"
                style={({ pressed }) => [
                  styles.feedFooterPill,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    opacity: pressed ? 0.78 : 1,
                    transform: [{ scale: pressed ? 0.96 : 1 }],
                  },
                ]}
              >
                <Ionicons name="arrow-up" size={14} color={colors.primary} />
                <Text style={[styles.feedFooterPillText, { color: colors.foreground }]}>
                  Back to top
                </Text>
              </Pressable>
            </View>
          )
        ) : undefined}
        onEndReached={loadMore}
        viewabilityConfig={feedAnalytics.viewabilityConfig}
        onViewableItemsChanged={feedAnalytics.onViewableItemsChanged}
        onEndReachedThreshold={0.5}
        scrollEventThrottle={16}
        initialNumToRender={FEED_PAGE_SIZE}
        maxToRenderPerBatch={FEED_PAGE_SIZE}
        windowSize={5}
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: headerHeight,
            paddingBottom: mainTabBarHeight(insets.bottom) + 20,
          },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            progressViewOffset={headerHeight}
            tintColor={colors.primary}
            colors={[colors.primary]}
            progressBackgroundColor="#151519"
          />
        }
      />
    </View>
  );
}

function SectionHeader({
  title,
  subtitle,
  trailing,
}: {
  title: string;
  subtitle?: string;
  trailing?: React.ReactNode;
}) {
  const colors = useColors();
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionHeading}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.sectionSubtitle, { color: colors.mutedForeground }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
    </View>
  );
}

function ViewToggle({
  value,
  onChange,
}: {
  value: EventsView;
  onChange: (view: EventsView) => void;
}) {
  const colors = useColors();
  const options: {
    view: EventsView;
    label: string;
    icon: React.ComponentProps<typeof Ionicons>["name"];
  }[] = [
    { view: "nearby", label: "Nearby", icon: "navigate-outline" },
    { view: "all", label: "All Events", icon: "grid-outline" },
  ];
  return (
    <View
      style={[styles.toggle, { backgroundColor: colors.card, borderColor: colors.border }]}
      accessibilityRole="tablist"
    >
      {options.map((option) => {
        const selected = value === option.view;
        const tint = selected ? colors.primaryForeground : colors.mutedForeground;
        return (
          <Pressable
            key={option.view}
            style={[styles.toggleOption, selected && { backgroundColor: colors.primary }]}
            onPress={() => onChange(option.view)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
          >
            <Ionicons name={option.icon} size={14} color={tint} />
            <Text
              style={[
                styles.toggleText,
                { color: tint, fontFamily: selected ? "Inter_600SemiBold" : "Inter_500Medium" },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function LocationPrompt({
  onAllow,
  onDismiss,
}: {
  onAllow: () => void;
  onDismiss: () => void;
}) {
  const colors = useColors();
  return (
    <View style={[styles.prompt, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.promptBody}>
        <Ionicons name="location-outline" size={20} color={colors.primary} />
        <View style={styles.promptCopy}>
          <Text style={[styles.promptTitle, { color: colors.foreground }]}>
            See events near you
          </Text>
          <Text style={[styles.promptText, { color: colors.mutedForeground }]}>
            Eventis uses your location to show events happening close to you.
          </Text>
        </View>
      </View>
      <View style={styles.promptActions}>
        <Pressable onPress={onDismiss} accessibilityRole="button" style={styles.promptBtn}>
          <Text style={[styles.promptBtnText, { color: colors.mutedForeground }]}>Not now</Text>
        </Pressable>
        <Pressable
          onPress={onAllow}
          accessibilityRole="button"
          style={[styles.promptBtn, { backgroundColor: colors.primary }]}
        >
          <Text style={[styles.promptBtnText, { color: colors.primaryForeground }]}>
            Allow location
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

function StateMessage({
  icon,
  title,
  text,
  actionLabel,
  onAction,
  compact = false,
  accent = false,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
  accent?: boolean;
}) {
  const colors = useColors();
  return (
    <View style={[styles.state, compact && styles.stateCompact]}>
      <View
        style={[
          styles.stateIconBadge,
          {
            backgroundColor: accent ? `${colors.primary}18` : colors.card,
            borderColor: accent ? `${colors.primary}38` : colors.border,
          },
        ]}
      >
        <Ionicons
          name={icon}
          size={30}
          color={accent ? colors.primary : colors.mutedForeground}
        />
      </View>
      <Text style={[styles.stateTitle, { color: colors.foreground }]}>{title}</Text>
      <Text style={[styles.stateText, { color: colors.mutedForeground }]}>{text}</Text>
      {actionLabel && onAction ? (
        <Pressable
          style={[styles.stateBtn, { backgroundColor: colors.primary }]}
          onPress={onAction}
          accessibilityRole="button"
        >
          <Text style={[styles.stateBtnText, { color: colors.primaryForeground }]}>
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  guestBrandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  guestBrandText: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.6,
  },
  guestBrandDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 6,
  },
  guestSearchPill: {
    flex: 1,
    height: 38,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  guestSearchText: { fontSize: 13, fontFamily: "Inter_400Regular", flexShrink: 1 },
  guestLogin: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, borderWidth: 1 },
  guestLoginText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  guestJoin: { paddingHorizontal: 15, paddingVertical: 10, borderRadius: 999 },
  guestJoinText: { color: "#FFFFFF", fontSize: 13, fontFamily: "Inter_600SemiBold" },
  floatingTopHeader: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  topHeader: {
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  leftActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
    minWidth: 0,
    marginRight: 10,
  },
  greetingCol: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
  },
  greetingEyebrow: {
    fontSize: 11.5,
    lineHeight: 14,
    fontFamily: "Inter_500Medium",
  },
  greetingName: {
    fontSize: 16.5,
    lineHeight: 20,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  profileAvatarBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    overflow: "hidden",
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarImg: {
    width: "100%",
    height: "100%",
    borderRadius: 20,
  },
  avatarLetterText: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    color: "#FFFFFF",
  },
  organizerPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 38,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
  },
  organizerPillText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: -0.1,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  notifBadge: {
    position: "absolute",
    top: -1,
    right: -1,
    minWidth: 17,
    height: 17,
    borderRadius: 8.5,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
    borderWidth: 1.5,
  },
  notifBadgeText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontFamily: "Inter_700Bold",
    lineHeight: 11,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: 0,
  },
  section: {
    marginTop: 32,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    gap: 12,
    marginBottom: 12,
  },
  sectionHeading: {
    flexShrink: 1,
  },
  sectionTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
  },
  sectionSubtitle: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  browseHeader: {
    alignItems: "center",
  },
  toggle: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  toggleOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  toggleText: {
    fontSize: 13,
  },
  prompt: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 12,
    marginBottom: 16,
  },
  promptBody: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  promptCopy: {
    flex: 1,
    gap: 2,
  },
  promptTitle: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  promptText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    lineHeight: 19,
  },
  promptActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
  },
  promptBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  promptBtnText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  countText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
  },
  bleed: {
    marginHorizontal: 0,
  },
  bleedContent: {
    paddingHorizontal: PAGE_PADDING,
  },
  categoryBarWrap: {
    paddingTop: 2,
    paddingBottom: 14,
    borderBottomWidth: 0,
  },
  categoryScrollContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
    alignItems: "center",
  },
  state: {
    alignItems: "center",
    paddingTop: 64,
    paddingBottom: 24,
    paddingHorizontal: 28,
    gap: 12,
  },
  stateCompact: {
    paddingTop: 28,
    paddingBottom: 16,
  },
  stateIconBadge: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  stateTitle: {
    fontSize: 19,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
    textAlign: "center",
  },
  stateText: {
    fontSize: 14,
    lineHeight: 21,
    maxWidth: 310,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  stateBtn: {
    marginTop: 4,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 12,
  },
  stateBtnText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  feedContainer: {
    marginTop: 0,
  },
  newFeedsHost: {
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 18,
    alignItems: "center",
  },
  newFeedsPill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    height: 38,
    paddingHorizontal: 15,
    borderRadius: 999,
    elevation: 10,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 14,
  },
  newFeedsAvatarStack: {
    flexDirection: "row",
    alignItems: "center",
  },
  newFeedsAvatar: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: "#FFFFFF",
    backgroundColor: "rgba(255,255,255,0.25)",
  },
  newFeedsAvatarOverlap: {
    marginLeft: -7,
  },
  newFeedsText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.1,
  },
  feedFooterWrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 24,
  },
  feedEndWrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 18,
    paddingBottom: 28,
    gap: 14,
  },
  feedEndOrnament: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    width: "56%",
    maxWidth: 220,
  },
  feedEndLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  feedEndDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    opacity: 0.45,
  },
  feedFooterPill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  feedFooterPillText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: -0.1,
  },
});
