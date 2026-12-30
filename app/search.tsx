import { useRequireAccount } from "@/context/AccountPromptContext";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { BlurView } from "expo-blur";
import * as Haptics from "@/utils/haptics";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React, {
  type ComponentRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  FlatList,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";

import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { getEventImage } from "@/constants/eventImages";
import type { Event } from "@/constants/events";
import { useAuth } from "@/context/AuthContext";
import { useEvents } from "@/context/EventsContext";
import { useStories } from "@/context/StoriesContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { useFeedAnalytics } from "@/hooks/useFeedAnalytics";
import { localToday } from "@/utils/dates";

const RECENT_SEARCHES_KEY = "@eventis_recent_searches";
const MAX_RECENT_SEARCHES = 6;

const CATEGORY_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  Music: "musical-notes-outline",
  Art: "color-palette-outline",
  Sports: "football-outline",
  Food: "restaurant-outline",
  Tech: "hardware-chip-outline",
  Nightlife: "moon-outline",
  Business: "briefcase-outline",
  Community: "people-outline",
};

function formatTime12h(timeStr: string): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(timeStr?.trim() ?? "");
  if (!match) return timeStr || "";
  const hours = Number(match[1]);
  const minutes = match[2];
  if (Number.isNaN(hours)) return timeStr;
  const suffix = hours >= 12 ? "PM" : "AM";
  const h12 = hours % 12 || 12;
  return `${h12}:${minutes} ${suffix}`;
}

function formatSearchDateLine(event: Event): { text: string; isToday: boolean } {
  const today = localToday();
  const prettyTime = formatTime12h(event.time);
  if (event.date === today) {
    return {
      text: prettyTime ? `Starts ${prettyTime.toLowerCase()}` : "Starts today",
      isToday: true,
    };
  }
  try {
    const parsed = new Date(event.date);
    if (Number.isNaN(parsed.getTime())) {
      return { text: `${event.date}${prettyTime ? `, ${prettyTime}` : ""}`, isToday: false };
    }
    const weekday = parsed.toLocaleDateString("en-US", { weekday: "short" });
    const day = parsed.getDate();
    const month = parsed.toLocaleDateString("en-US", { month: "short" });
    const year = String(parsed.getFullYear()).slice(-2);
    const timePart = prettyTime ? ` ${prettyTime}, ` : " ";
    return {
      text: `${weekday}${timePart}${day} ${month} ${year}`,
      isToday: false,
    };
  } catch {
    return { text: event.date, isToday: false };
  }
}

function formatSearchPrice(event: Event): string {
  if (!event.isPaid || !event.price || event.price <= 0) return "Free entry";
  const cur = (event.currency || "RWF").toUpperCase();
  const amount = Number(event.price).toLocaleString();
  if (cur === "USD" || cur === "$") return `$${amount}`;
  return `${cur} ${amount}`;
}

function TrendingEventRow({
  event,
  isSaved,
  onPress,
  onToggleSave,
}: {
  event: Event;
  isSaved: boolean;
  onPress: () => void;
  onToggleSave: (eventId: string) => void;
}) {
  const colors = useColors();
  const dateInfo = useMemo(() => formatSearchDateLine(event), [event]);
  const priceLabel = useMemo(() => formatSearchPrice(event), [event]);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={Platform.OS === "web" ? undefined : "button"}
      accessibilityLabel={event.title}
      style={({ pressed }) => [
        styles.eventRow,
        pressed && { opacity: 0.78 },
      ]}
    >
      <Image
        source={getEventImage(event.image)}
        style={styles.eventThumb}
        resizeMode="cover"
      />

      <View style={styles.eventCopy}>
        {/* Venue row */}
        <View style={styles.venueRow}>
          <Ionicons name="location-outline" size={13} color={colors.mutedForeground} />
          <Text
            style={[styles.venueText, { color: colors.mutedForeground }]}
            numberOfLines={1}
          >
            {event.location || event.city}
          </Text>
        </View>

        {/* Bold event title */}
        <Text
          style={[styles.eventTitle, { color: colors.foreground }]}
          numberOfLines={2}
        >
          {event.title}
        </Text>

        {/* Price | Date/Time row */}
        <View style={styles.metaRow}>
          <Text style={[styles.priceText, { color: colors.mutedForeground }]} numberOfLines={1}>
            {priceLabel}
          </Text>
          <View style={styles.metaSeparator} />
          {dateInfo.isToday ? (
            <View style={styles.todayTimeRow}>
              <Ionicons name="time-outline" size={13} color={colors.primary} />
              <Text style={[styles.todayTimeText, { color: colors.primary }]} numberOfLines={1}>
                {dateInfo.text}
              </Text>
            </View>
          ) : (
            <Text style={[styles.dateText, { color: colors.mutedForeground }]} numberOfLines={1}>
              {dateInfo.text}
            </Text>
          )}
        </View>
      </View>

      <Pressable
        onPress={(e) => {
          e.stopPropagation();
          onToggleSave(event.id);
        }}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={isSaved ? `Unsave ${event.title}` : `Save ${event.title}`}
        accessibilityState={{ selected: isSaved }}
        style={({ pressed }) => [
          styles.heartBtn,
          pressed && { opacity: 0.7, transform: [{ scale: 0.9 }] },
        ]}
      >
        <Ionicons
          name={isSaved ? "bookmark" : "bookmark-outline"}
          size={20}
          color={isSaved ? colors.primary : colors.foreground}
        />
      </Pressable>
    </Pressable>
  );
}

export default function SearchScreen() {
  const { viewerOpen } = useStories();
  const feedAnalytics = useFeedAnalytics("search", viewerOpen);
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();

  const { user, toggleSaveEvent } = useAuth();
  const requireAccount = useRequireAccount();
  const [showSavedOnly, setShowSavedOnly] = useState(false);
  const savedCount = user?.savedEvents?.length ?? 0;
  const [query, setQuery] = useState("");
  const { events, categories } = useEvents();
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [searchFocused, setSearchFocused] = useState(false);

  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    void (async () => {
      try {
        const stored = await AsyncStorage.getItem(RECENT_SEARCHES_KEY);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) setRecentSearches(parsed.slice(0, MAX_RECENT_SEARCHES));
        }
      } catch {
        // Storage lookup fallback
      }
    })();
  }, []);

  const saveRecentSearch = useCallback(async (term: string) => {
    const clean = term.trim();
    if (!clean || clean.length < 2) return;
    try {
      setRecentSearches((prev) => {
        const updated = [
          clean,
          ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase()),
        ].slice(0, MAX_RECENT_SEARCHES);
        void AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
        return updated;
      });
    } catch {
      // Storage save fallback
    }
  }, []);

  const clearRecentSearch = useCallback(async (termToRemove: string) => {
    try {
      setRecentSearches((prev) => {
        const updated = prev.filter((item) => item !== termToRemove);
        void AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
        return updated;
      });
    } catch {
      // Storage remove fallback
    }
  }, []);

  const clearAllRecentSearches = useCallback(async () => {
    try {
      setRecentSearches([]);
      await AsyncStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch {
      // Storage remove fallback
    }
  }, []);

  const handleGoHome = useCallback(() => {
    if (Platform.OS !== "web") {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/(tabs)" as any);
    }
  }, [router]);

  const handleToggleSave = useCallback(
    async (eventId: string) => {
      if (!requireAccount("save")) return;
      if (Platform.OS !== "web") {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
      await toggleSaveEvent(eventId);
    },
    [requireAccount, toggleSaveEvent],
  );

  // Category chips (exclude "All" so tapping an active category resets cleanly to all)
  const displayCategories = useMemo(
    () => Array.from(new Set(categories)).filter((c) => c !== "All"),
    [categories],
  );

  const handleSelectCategory = useCallback((category: string) => {
    if (Platform.OS !== "web") {
      void Haptics.selectionAsync().catch(() => {});
    }
    setSelectedCategory((prev) => (prev === category ? "All" : category));
  }, []);

  const hasActiveQuery = query.trim().length > 0;

  const filteredRecentSearches = useMemo(() => {
    const catSet = new Set(displayCategories.map((c) => c.toLowerCase()));
    return recentSearches.filter((term) => !catSet.has(term.toLowerCase()));
  }, [recentSearches, displayCategories]);

  const results = useMemo(() => {
    let evts = [...events];
    if (showSavedOnly) {
      const savedSet = new Set(user?.savedEvents ?? []);
      evts = evts.filter((e) => savedSet.has(e.id));
    }
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      evts = evts.filter(
        (e) =>
          e.title.toLowerCase().includes(q) ||
          e.category.toLowerCase().includes(q) ||
          e.city.toLowerCase().includes(q) ||
          e.location.toLowerCase().includes(q) ||
          e.organizer.toLowerCase().includes(q) ||
          e.description.toLowerCase().includes(q) ||
          e.tags.some((t) => t.toLowerCase().includes(q)),
      );
    }
    if (selectedCategory !== "All") {
      evts = evts.filter((e) => e.category === selectedCategory);
    }
    return evts;
  }, [events, query, selectedCategory, showSavedOnly, user?.savedEvents]);

  const savedSet = useMemo(() => new Set(user?.savedEvents ?? []), [user?.savedEvents]);

  const handleSearchSubmit = () => {
    if (query.trim()) {
      void saveRecentSearch(query.trim());
    }
  };

  const handleSelectRecent = (term: string) => {
    setQuery(term);
    void saveRecentSearch(term);
  };

  const sectionLabel = hasActiveQuery
    ? `Results for "${query.trim()}"`
    : showSavedOnly
      ? "Saved events"
      : selectedCategory !== "All"
        ? `${selectedCategory} events`
        : "Trending events";

  const webBlurStyle =
    Platform.OS === "web"
      ? ({
          backdropFilter: "blur(24px) saturate(1.5)",
          WebkitBackdropFilter: "blur(24px) saturate(1.5)",
        } as any)
      : null;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior="padding"
        automaticOffset={Platform.OS !== "web"}
      >
        <FlatList
          viewabilityConfig={feedAnalytics.viewabilityConfig}
          onViewableItemsChanged={feedAnalytics.onViewableItemsChanged}
          data={results}
          keyExtractor={(item) => item.id}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.listContent,
            {
              paddingTop: insets.top + 14,
              paddingBottom: Math.max(insets.bottom, 16) + 96,
            },
          ]}
          ListHeaderComponent={
            <View style={styles.listHeader}>
              {/* Large bold Search title + Saved filter circle */}
              <View style={styles.titleRow}>
                <Text style={[styles.pageTitle, { color: colors.foreground }]}>
                  Search
                </Text>

                <Pressable
                  onPress={() => {
                    if (requireAccount("save")) setShowSavedOnly((s) => !s);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={showSavedOnly ? "Show all events" : "Show saved events"}
                  style={({ pressed }) => [
                    styles.savedFilterBtn,
                    {
                      backgroundColor: showSavedOnly ? `${colors.primary}22` : "#18181D",
                      borderColor: showSavedOnly ? colors.primary : "rgba(255, 255, 255, 0.12)",
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}
                >
                  <Ionicons
                    name={showSavedOnly ? "bookmark" : "bookmark-outline"}
                    size={19}
                    color={showSavedOnly ? colors.primary : colors.foreground}
                  />
                  {savedCount > 0 && !showSavedOnly ? (
                    <View style={[styles.savedDot, { backgroundColor: colors.primary }]} />
                  ) : null}
                </Pressable>
              </View>

              {/* Top Categories wrapped pill grid */}
              {!hasActiveQuery && !showSavedOnly ? (
                <View style={styles.categoriesBlock}>
                  <Text style={[styles.blockTitle, { color: colors.foreground }]}>
                    Top categories
                  </Text>
                  <View style={styles.categoryWrap}>
                    {displayCategories.map((cat) => {
                      const isSelected = selectedCategory === cat;
                      const icon = CATEGORY_ICONS[cat] ?? "sparkles-outline";
                      return (
                        <Pressable
                          key={cat}
                          onPress={() => handleSelectCategory(cat)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: isSelected }}
                          style={({ pressed }) => [
                            styles.categoryChip,
                            isSelected
                              ? {
                                  backgroundColor: colors.primary,
                                  borderColor: colors.primary,
                                }
                              : {
                                  backgroundColor: "transparent",
                                  borderColor: "rgba(255, 255, 255, 0.28)",
                                },
                            pressed && { opacity: 0.8, transform: [{ scale: 0.97 }] },
                          ]}
                        >
                          <Ionicons
                            name={icon}
                            size={16}
                            color={isSelected ? colors.primaryForeground : colors.foreground}
                          />
                          <Text
                            style={[
                              styles.categoryChipText,
                              {
                                color: isSelected
                                  ? colors.primaryForeground
                                  : colors.foreground,
                                fontFamily: isSelected
                                  ? "Inter_700Bold"
                                  : "Inter_500Medium",
                              },
                            ]}
                          >
                            {cat}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {/* Recent searches (only when user has past searches) */}
              {!hasActiveQuery &&
              !showSavedOnly &&
              filteredRecentSearches.length > 0 &&
              selectedCategory === "All" ? (
                <View style={styles.recentBlock}>
                  <View style={styles.recentHeader}>
                    <Text style={[styles.recentTitle, { color: colors.mutedForeground }]}>
                      Recent
                    </Text>
                    <Pressable onPress={clearAllRecentSearches} hitSlop={8}>
                      <Text style={[styles.clearAllText, { color: colors.primary }]}>
                        Clear all
                      </Text>
                    </Pressable>
                  </View>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.recentChipsRow}
                  >
                    {filteredRecentSearches.map((term) => (
                      <View
                        key={term}
                        style={[
                          styles.recentChip,
                          {
                            backgroundColor: "#151519",
                            borderColor: "rgba(255, 255, 255, 0.12)",
                          },
                        ]}
                      >
                        <Pressable
                          onPress={() => handleSelectRecent(term)}
                          accessibilityRole="button"
                          accessibilityLabel={`Search ${term}`}
                        >
                          <Text style={[styles.recentChipText, { color: colors.foreground }]}>
                            {term}
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => void clearRecentSearch(term)}
                          hitSlop={6}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove ${term}`}
                        >
                          <Ionicons name="close" size={14} color={colors.mutedForeground} />
                        </Pressable>
                      </View>
                    ))}
                  </ScrollView>
                </View>
              ) : null}

              {/* Trending events / Search results section heading */}
              <View style={styles.sectionHeadingRow}>
                <View style={styles.sectionHeadingLeft}>
                  <Ionicons
                    name={
                      showSavedOnly
                        ? "bookmark"
                        : hasActiveQuery
                          ? "search"
                          : "flame"
                    }
                    size={20}
                    color={colors.primary}
                  />
                  <Text
                    style={[styles.blockTitle, { color: colors.foreground }]}
                    numberOfLines={1}
                  >
                    {sectionLabel}
                  </Text>
                </View>

                {selectedCategory !== "All" || showSavedOnly ? (
                  <Pressable
                    onPress={() => {
                      setSelectedCategory("All");
                      setShowSavedOnly(false);
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.clearFilterText, { color: colors.primary }]}>
                      Show all
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <View
                style={[
                  styles.emptyIconCircle,
                  {
                    backgroundColor: "#151519",
                    borderColor: "rgba(245, 184, 46, 0.28)",
                  },
                ]}
              >
                <Ionicons
                  name={showSavedOnly ? "bookmark-outline" : "search-outline"}
                  size={34}
                  color={colors.primary}
                />
              </View>
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                {showSavedOnly ? "No saved events yet" : "No events found"}
              </Text>
              <Text style={[styles.emptyMessage, { color: colors.mutedForeground }]}>
                {showSavedOnly
                  ? "Tap the bookmark on any event to keep it saved right here."
                  : query.trim()
                    ? `No events match "${query.trim()}". Try another keyword or category.`
                    : "No events available in this category yet."}
              </Text>
              <Pressable
                style={({ pressed }) => [
                  styles.emptyResetBtn,
                  { backgroundColor: colors.primary },
                  pressed && { opacity: 0.88, transform: [{ scale: 0.98 }] },
                ]}
                onPress={() => {
                  setShowSavedOnly(false);
                  setQuery("");
                  setSelectedCategory("All");
                }}
                accessibilityRole="button"
                accessibilityLabel="Show all events"
              >
                <Text style={[styles.emptyResetBtnText, { color: colors.primaryForeground }]}>
                  {showSavedOnly ? "EXPLORE ALL EVENTS" : "SHOW ALL EVENTS"}
                </Text>
              </Pressable>
            </View>
          }
          renderItem={({ item, index }) => (
            <Animated.View
              entering={
                Platform.OS !== "web"
                  ? FadeInDown.delay(Math.min(index * 24, 160)).springify()
                  : undefined
              }
            >
              <TrendingEventRow
                event={item}
                isSaved={savedSet.has(item.id)}
                onPress={() =>
                  router.push({
                    pathname: "/event/[id]",
                    params: { id: item.id, source: "search" },
                  })
                }
                onToggleSave={(id) => void handleToggleSave(id)}
              />
            </Animated.View>
          )}
        />

        {/* Subtle bottom obsidian gradient vignette behind the floating dock */}
        <LinearGradient
          pointerEvents="none"
          colors={["transparent", "rgba(8, 8, 10, 0.86)", "#08080A"]}
          locations={[0, 0.55, 1]}
          style={[styles.bottomFade, { height: Math.max(insets.bottom, 14) + 88 }]}
        />

        {/* Signature Floating Bottom Dock: Home Circle + Frosted Search Pill */}
        <View
          pointerEvents="box-none"
          style={[
            styles.bottomDockHost,
            { bottom: Math.max(insets.bottom, 14) + 6 },
          ]}
        >
          <Pressable
            onPress={handleGoHome}
            accessibilityRole="button"
            accessibilityLabel="Return home"
            style={({ pressed }) => [
              styles.homeCircleBtn,
              webBlurStyle,
              pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
            ]}
          >
            {Platform.OS === "ios" ? (
              <BlurView
                tint="dark"
                intensity={70}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />
            ) : null}
            <Ionicons name="home" size={22} color={colors.foreground} />
          </Pressable>

          <View
            style={[
              styles.bottomSearchPill,
              webBlurStyle,
              {
                borderColor: searchFocused
                  ? "rgba(245, 184, 46, 0.50)"
                  : "rgba(255, 255, 255, 0.14)",
              },
            ]}
          >
            {Platform.OS === "ios" ? (
              <BlurView
                tint="dark"
                intensity={70}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />
            ) : null}
            <Ionicons
              name="search"
              size={20}
              color={searchFocused ? colors.primary : "rgba(255, 255, 255, 0.78)"}
            />
            <TextInput
              ref={inputRef}
              style={[styles.bottomSearchInput, { color: colors.foreground }]}
              placeholder={showSavedOnly ? "Search saved events .." : "Type something .."}
              placeholderTextColor="rgba(255, 255, 255, 0.55)"
              value={query}
              onChangeText={setQuery}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              onSubmitEditing={handleSearchSubmit}
              returnKeyType="search"
              autoCapitalize="none"
            />
            {query.length > 0 ? (
              <Pressable
                onPress={() => setQuery("")}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Ionicons name="close-circle" size={19} color={colors.mutedForeground} />
              </Pressable>
            ) : null}
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 18,
  },
  listHeader: {
    gap: 20,
    marginBottom: 6,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pageTitle: {
    fontSize: 30,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: -0.7,
  },
  savedFilterBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  savedDot: {
    position: "absolute",
    top: 7,
    right: 7,
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  categoriesBlock: {
    gap: 14,
  },
  blockTitle: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  categoryWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  categoryChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 999,
    borderWidth: 1,
  },
  categoryChipText: {
    fontSize: 14,
    letterSpacing: -0.1,
  },
  recentBlock: {
    gap: 8,
  },
  recentHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  recentTitle: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  clearAllText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  recentChipsRow: {
    gap: 8,
  },
  recentChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  recentChipText: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  sectionHeadingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginTop: 4,
  },
  sectionHeadingLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  clearFilterText: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  eventRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    gap: 14,
  },
  eventThumb: {
    width: 76,
    height: 76,
    borderRadius: 16,
    backgroundColor: "#151519",
  },
  eventCopy: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  venueRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  venueText: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
    flexShrink: 1,
  },
  eventTitle: {
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
    lineHeight: 20,
    letterSpacing: -0.2,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 1,
  },
  priceText: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  metaSeparator: {
    width: 1,
    height: 12,
    backgroundColor: "rgba(255, 255, 255, 0.22)",
  },
  dateText: {
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    flexShrink: 1,
  },
  todayTimeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 1,
  },
  todayTimeText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
  },
  heartBtn: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyContainer: {
    alignItems: "center",
    paddingTop: 52,
    paddingHorizontal: 12,
    gap: 12,
  },
  emptyIconCircle: {
    width: 82,
    height: 82,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  emptyMessage: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
    maxWidth: 300,
  },
  emptyResetBtn: {
    marginTop: 10,
    width: "100%",
    height: 52,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyResetBtnText: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.5,
  },
  bottomFade: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
  },
  bottomDockHost: {
    position: "absolute",
    left: 18,
    right: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  homeCircleBtn: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor:
      Platform.OS === "ios"
        ? "rgba(28, 28, 34, 0.72)"
        : "rgba(24, 24, 30, 0.94)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.5,
    shadowRadius: 16,
    elevation: 12,
  },
  bottomSearchPill: {
    flex: 1,
    height: 54,
    borderRadius: 999,
    backgroundColor:
      Platform.OS === "ios"
        ? "rgba(28, 28, 34, 0.72)"
        : "rgba(24, 24, 30, 0.94)",
    borderWidth: 1,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.5,
    shadowRadius: 16,
    elevation: 12,
  },
  bottomSearchInput: {
    flex: 1,
    fontSize: 16,
    fontFamily: "Inter_500Medium",
    paddingVertical: 0,
  },
});
