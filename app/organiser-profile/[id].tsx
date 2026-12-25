import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import * as Haptics from "@/utils/haptics";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Image,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { EventCard } from "@/components/EventCard";
import { EventisSaveIcon } from "@/components/icons/EventisActionIcons";
import { OrganiserAvatar } from "@/components/profile/CustomerTabs";
import { SectionState } from "@/components/profile/ProfileSection";
import { getEventImage } from "@/constants/eventImages";
import { getEventTiming } from "@/constants/eventPresentation";
import { useAuth } from "@/context/AuthContext";
import { useEvents } from "@/context/EventsContext";
import { useStories } from "@/context/StoriesContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { useEventClock } from "@/hooks/useEventClock";
import { useSavedOrganisers } from "@/hooks/useSavedOrganisers";
import { eventsByOrganiser } from "@/utils/customerProfile";

type HostTab = "upcoming" | "past";

const OBSIDIAN = "#08080A";
const HAIRLINE = "rgba(255, 255, 255, 0.10)";
const TEXT_MUTED = "rgba(255, 255, 255, 0.58)";

/**
 * Public Host / Organiser page: open-canvas Midnight Obsidian & Amber-Gold
 * editorial identity, live stats, and tabbed Upcoming / Past events feed.
 */
export default function OrganiserProfileScreen() {
  const { id, name: nameParam } = useLocalSearchParams<{ id: string; name?: string }>();
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { user, isAuthenticated } = useAuth();
  const { events, isLoading: eventsLoading, error: eventsError, refreshEvents } = useEvents();
  const { collections } = useStories();
  const saved = useSavedOrganisers({ active: false });
  const [saveError, setSaveError] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [activeTab, setActiveTab] = useState<HostTab>("upcoming");

  const organiserId = id ?? "";
  const hosted = useMemo(() => eventsByOrganiser(events, organiserId), [events, organiserId]);
  const savedEntry = saved.organisers.find((o) => o.id === organiserId);
  const name = hosted[0]?.organizer ?? savedEntry?.name ?? nameParam ?? "Host";

  const avatarUrl = useMemo(() => {
    const fromHosted = hosted.find((e) => e.organizerAvatarUrl)?.organizerAvatarUrl;
    if (fromHosted) return fromHosted;
    const ownOrg = (user?.organisations ?? (user?.organisation ? [user.organisation] : [])).find(
      (o) => o.id === organiserId || o.name.toLowerCase() === name.toLowerCase(),
    );
    if (ownOrg?.logoUrl) return ownOrg.logoUrl;
    if (user?.id === organiserId && user.avatarUrl) return user.avatarUrl;
    const fromStory = collections.find(
      (c) =>
        c.id === organiserId ||
        c.organizerName.toLowerCase() === name.toLowerCase(),
    )?.organizerAvatar;
    return fromStory || undefined;
  }, [hosted, user, organiserId, name, collections]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  const now = useEventClock();
  const upcoming = useMemo(
    () =>
      hosted
        .filter((e) => getEventTiming(e, now).kind !== "ended")
        .sort((a, b) => a.date.localeCompare(b.date)),
    [hosted, now],
  );
  const past = useMemo(
    () =>
      hosted
        .filter((e) => getEventTiming(e, now).kind === "ended")
        .sort((a, b) => b.date.localeCompare(a.date)),
    [hosted, now],
  );

  // If the host only has past events and no upcoming ones, show Past cleanly on first load.
  useEffect(() => {
    if (!eventsLoading && upcoming.length === 0 && past.length > 0) {
      setActiveTab("past");
    }
  }, [eventsLoading, upcoming.length, past.length]);

  const heroCoverImage = upcoming[0]?.image ?? past[0]?.image;
  const website =
    upcoming.find((e) => e.organizerWebsite)?.organizerWebsite ??
    past.find((e) => e.organizerWebsite)?.organizerWebsite;
  const location = mostCommon(hosted.map((e) => e.city).filter(Boolean)) ?? savedEntry?.location;
  const categories = useMemo(
    () => Array.from(new Set(hosted.map((e) => e.category))).slice(0, 3),
    [hosted],
  );

  const isSaved = saved.isSaved(organiserId);
  const isPending = saved.isPending(organiserId);

  const toggleSave = async () => {
    if (Platform.OS !== "web") {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    if (!isAuthenticated) {
      router.push("/auth/login" as any);
      return;
    }
    setSaveError(await saved.toggle({ id: organiserId, name, location, type: savedEntry?.type }));
  };

  const openWebsite = () => {
    if (!website) return;
    if (Platform.OS !== "web") {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    const url = /^https?:\/\//.test(website) ? website : `https://${website}`;
    void Linking.openURL(url).catch(() => {});
  };

  const isEmptyLoad = eventsLoading && !events.length;
  const coverHeight = insets.top + 148;
  const visibleEvents = activeTab === "upcoming" ? upcoming : past;
  const scrollY = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef<any>(null);
  const stickyOpacity = scrollY.interpolate({
    inputRange: [130, 195],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const stickyTranslateY = scrollY.interpolate({
    inputRange: [130, 195],
    outputRange: [8, 0],
    extrapolate: "clamp",
  });

  return (
    <View style={styles.root}>
      {/* Soft top feather veil on scroll */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.stickyVeil,
          { height: insets.top + 82, opacity: stickyOpacity },
        ]}
      >
        <LinearGradient
          colors={["rgba(8, 8, 10, 0.78)", "rgba(8, 8, 10, 0.36)", "rgba(8, 8, 10, 0)"]}
          locations={[0, 0.56, 1]}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      {/* Floating Top Back Button + Scrolled Liquid-Glass Organiser Pill */}
      <View
        pointerEvents="box-none"
        style={[styles.topBar, { paddingTop: insets.top + 8 }]}
      >
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={({ pressed }) => [
            styles.backBtn,
            pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
          ]}
        >
          {Platform.OS !== "web" ? (
            <BlurView tint="dark" intensity={45} style={StyleSheet.absoluteFill} pointerEvents="none" />
          ) : null}
          <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
        </Pressable>

        <Animated.View
          style={[
            styles.stickyPillHost,
            { opacity: stickyOpacity, transform: [{ translateY: stickyTranslateY }] },
          ]}
        >
          <Pressable
            onPress={() => {
              const scroller = scrollRef.current?.getNode?.() ?? scrollRef.current;
              scroller?.scrollTo?.({ y: 0, animated: true });
            }}
            accessibilityRole="button"
            accessibilityLabel={`Scroll to top of ${name}`}
            style={({ pressed }) => [
              styles.stickyHostPill,
              pressed && { opacity: 0.8 },
            ]}
          >
            {Platform.OS !== "web" ? (
              <BlurView tint="dark" intensity={62} style={StyleSheet.absoluteFill} pointerEvents="none" />
            ) : null}
            <View style={styles.stickyHostAvatar}>
              {avatarUrl && !avatarFailed ? (
                <Image source={{ uri: avatarUrl }} style={styles.stickyHostAvatarImg} />
              ) : (
                <Text style={[styles.stickyHostInitials, { color: colors.primary }]}>
                  {name.slice(0, 2).toUpperCase()}
                </Text>
              )}
            </View>
            <View style={styles.stickyHostCopy}>
              <View style={styles.stickyHostNameRow}>
                <Text numberOfLines={1} style={styles.stickyHostName}>
                  {name}
                </Text>
                <MaterialIcons name="verified" size={14} color={colors.primary} />
              </View>
              <Text numberOfLines={1} style={styles.stickyHostSub}>
                {upcoming.length} upcoming {upcoming.length === 1 ? "event" : "events"}
              </Text>
            </View>
          </Pressable>
        </Animated.View>

        <View style={styles.topSpacer} />
      </View>

      <Animated.ScrollView
        ref={scrollRef}
        scrollEventThrottle={16}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: Platform.OS !== "web" },
        )}
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 20) + 28 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Atmospheric full-bleed cover derived from the host's latest event */}
        <View style={[styles.coverBanner, { height: coverHeight }]}>
          {heroCoverImage ? (
            <Image
              source={getEventImage(heroCoverImage)}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
              blurRadius={Platform.OS === "ios" ? 26 : 16}
            />
          ) : (
            <LinearGradient
              colors={["rgba(245, 184, 46, 0.24)", "rgba(245, 184, 46, 0.06)", OBSIDIAN]}
              locations={[0, 0.55, 1]}
              style={StyleSheet.absoluteFill}
            />
          )}

          {/* Top scrim for status bar & back button */}
          <LinearGradient
            colors={["rgba(8,8,10,0.62)", "rgba(8,8,10,0.0)"]}
            style={styles.topScrim}
          />

          {/* Seamless fade into Midnight Obsidian canvas */}
          <LinearGradient
            colors={["rgba(8,8,10,0.0)", "rgba(8,8,10,0.68)", OBSIDIAN]}
            locations={[0, 0.60, 1]}
            style={styles.bottomScrim}
          />
        </View>

        {/* Open-canvas Host Identity Block */}
        <View style={styles.identitySection}>
          <View style={[styles.avatarRing, { borderColor: `${colors.primary}66` }]}>
            {avatarUrl && !avatarFailed ? (
              <Image
                source={{ uri: avatarUrl }}
                style={styles.avatarImage}
                resizeMode="cover"
                onError={() => setAvatarFailed(true)}
              />
            ) : (
              <OrganiserAvatar name={name} size={84} />
            )}
          </View>

          <View style={styles.nameRow}>
            <Text style={styles.name} accessibilityRole="header" numberOfLines={2}>
              {name}
            </Text>
            <MaterialIcons name="verified" size={19} color={colors.primary} />
          </View>

          {location || categories.length > 0 ? (
            <Text style={styles.meta} numberOfLines={1}>
              {[location, ...categories].filter(Boolean).join(" · ")}
            </Text>
          ) : null}

          {/* Clean open stats strip — zero boxed stat cards */}
          {!isEmptyLoad && hosted.length > 0 ? (
            <View style={styles.statsStrip}>
              <View style={styles.statItem}>
                <Text style={styles.statValue}>{upcoming.length}</Text>
                <Text style={styles.statLabel}>Upcoming</Text>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.statItem}>
                <Text style={styles.statValue}>{hosted.length}</Text>
                <Text style={styles.statLabel}>Hosted</Text>
              </View>
              {past.length > 0 ? (
                <>
                  <View style={styles.statDivider} />
                  <View style={styles.statItem}>
                    <Text style={styles.statValue}>{past.length}</Text>
                    <Text style={styles.statLabel}>Past</Text>
                  </View>
                </>
              ) : null}
            </View>
          ) : null}

          {/* Optional website action */}
          {website ? (
            <View style={styles.actionsRow}>
              <Pressable
                onPress={openWebsite}
                style={({ pressed }) => [
                  styles.actionPill,
                  styles.secondaryPill,
                  { opacity: pressed ? 0.78 : 1 },
                ]}
                accessibilityRole="link"
                accessibilityLabel={`Visit ${name}'s website`}
              >
                <Ionicons name="globe-outline" size={16} color="#FFFFFF" />
                <Text style={styles.secondaryPillText}>Website</Text>
              </Pressable>
            </View>
          ) : null}

          {saveError ? (
            <Text style={styles.error} accessibilityLiveRegion="polite">
              {saveError}
            </Text>
          ) : null}
        </View>

        {/* Events Feed Section */}
        {isEmptyLoad ? (
          <View style={styles.statePad}>
            <SectionState kind="loading" message="Loading events…" />
          </View>
        ) : eventsError && !events.length ? (
          <View style={styles.statePad}>
            <SectionState kind="error" message={eventsError} onRetry={() => void refreshEvents()} />
          </View>
        ) : (
          <View style={styles.feedSection}>
            {/* Clean Underline Tabs: Upcoming / Past */}
            <View style={styles.tabBar}>
              {(
                [
                  { key: "upcoming", label: "Upcoming", count: upcoming.length },
                  { key: "past", label: "Past", count: past.length },
                ] as const
              ).map((tab) => {
                const selected = activeTab === tab.key;
                return (
                  <Pressable
                    key={tab.key}
                    onPress={() => {
                      if (Platform.OS !== "web") {
                        void Haptics.selectionAsync();
                      }
                      setActiveTab(tab.key);
                    }}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    style={styles.tabItem}
                  >
                    <Text
                      style={[
                        styles.tabLabel,
                        selected ? { color: "#FFFFFF" } : { color: TEXT_MUTED },
                      ]}
                    >
                      {tab.label}
                      {tab.count > 0 ? ` (${tab.count})` : ""}
                    </Text>
                    <View
                      style={[
                        styles.tabIndicator,
                        { backgroundColor: selected ? colors.primary : "transparent" },
                      ]}
                    />
                  </Pressable>
                );
              })}
            </View>

            {visibleEvents.length > 0 ? (
              <View style={styles.eventsList}>
                {visibleEvents.map((event) => (
                  <EventCard key={event.id} event={event} variant="feed" />
                ))}
              </View>
            ) : (
              <View style={styles.emptyWrap}>
                <Ionicons name="calendar-outline" size={28} color={TEXT_MUTED} />
                <Text style={styles.emptyTitle}>
                  {activeTab === "upcoming" ? "No upcoming events" : "No past events"}
                </Text>
                <Text style={styles.emptySub}>
                  {activeTab === "upcoming"
                    ? "New events from this host will appear here."
                    : "Completed events from this host will appear here."}
                </Text>
                {activeTab === "upcoming" && past.length > 0 ? (
                  <Pressable
                    onPress={() => setActiveTab("past")}
                    style={({ pressed }) => [styles.emptyLinkBtn, pressed && { opacity: 0.72 }]}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.emptyLinkText, { color: colors.primary }]}>
                      View {past.length} past {past.length === 1 ? "event" : "events"}
                    </Text>
                    <Ionicons name="arrow-forward" size={14} color={colors.primary} />
                  </Pressable>
                ) : null}
              </View>
            )}
          </View>
        )}
      </Animated.ScrollView>
    </View>
  );
}

function mostCommon(values: string[]): string | undefined {
  const counts = new Map<string, number>();
  values.forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1));
  let best: string | undefined;
  let bestCount = 0;
  counts.forEach((count, value) => {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  });
  return best;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: OBSIDIAN,
  },
  stickyVeil: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 18,
  },
  topBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  stickyPillHost: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
  },
  stickyHostPill: {
    maxWidth: "100%",
    height: 42,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
    backgroundColor: Platform.OS === "ios" ? "rgba(18, 19, 26, 0.44)" : "rgba(18, 19, 26, 0.72)",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 6,
    paddingRight: 13,
    overflow: "hidden",
  },
  stickyHostAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "#1A1B24",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  stickyHostAvatarImg: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  stickyHostInitials: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  stickyHostCopy: {
    flexShrink: 1,
    minWidth: 0,
    justifyContent: "center",
  },
  stickyHostNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  stickyHostName: {
    flexShrink: 1,
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
    lineHeight: 16,
  },
  stickyHostSub: {
    color: "rgba(255, 255, 255, 0.62)",
    fontSize: 10.5,
    fontFamily: "Inter_400Regular",
    lineHeight: 13,
  },
  topSpacer: {
    width: 42,
    height: 42,
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Platform.OS === "ios" ? "rgba(255, 255, 255, 0.14)" : "rgba(14, 14, 20, 0.56)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.20)",
    overflow: "hidden",
  },
  coverBanner: {
    width: "100%",
    position: "relative",
    overflow: "hidden",
  },
  topScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 84,
  },
  bottomScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 112,
  },
  identitySection: {
    alignItems: "center",
    paddingHorizontal: 20,
    marginTop: -48,
  },
  avatarRing: {
    width: 92,
    height: 92,
    borderRadius: 46,
    padding: 3,
    backgroundColor: OBSIDIAN,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarImage: {
    width: 84,
    height: 84,
    borderRadius: 42,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    maxWidth: "100%",
  },
  name: {
    color: "#FFFFFF",
    fontSize: 24,
    lineHeight: 30,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: -0.5,
    textAlign: "center",
    marginTop: 12,
  },
  meta: {
    color: TEXT_MUTED,
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
    textAlign: "center",
    marginTop: 4,
  },
  statsStrip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 20,
    marginTop: 16,
  },
  statItem: {
    alignItems: "center",
    minWidth: 58,
  },
  statValue: {
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_700Bold",
  },
  statLabel: {
    color: TEXT_MUTED,
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
    marginTop: 2,
  },
  statDivider: {
    width: StyleSheet.hairlineWidth,
    height: 24,
    backgroundColor: HAIRLINE,
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    marginTop: 18,
    flexWrap: "wrap",
  },
  actionPill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 42,
    paddingHorizontal: 20,
    borderRadius: 999,
  },
  actionPillText: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  secondaryPill: {
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  secondaryPillText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  error: {
    color: "#FCA5A5",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
    textAlign: "center",
    marginTop: 10,
  },
  statePad: {
    paddingHorizontal: 16,
    paddingTop: 24,
  },
  feedSection: {
    marginTop: 26,
  },
  tabBar: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: HAIRLINE,
    paddingHorizontal: 16,
  },
  tabItem: {
    flex: 1,
    alignItems: "center",
    paddingTop: 10,
    gap: 10,
  },
  tabLabel: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  tabIndicator: {
    height: 2.5,
    width: "56%",
    borderRadius: 999,
  },
  eventsList: {
    paddingTop: 8,
  },
  emptyWrap: {
    alignItems: "center",
    paddingHorizontal: 28,
    paddingVertical: 44,
    gap: 8,
  },
  emptyTitle: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    marginTop: 4,
  },
  emptySub: {
    color: TEXT_MUTED,
    fontSize: 13.5,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  emptyLinkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  emptyLinkText: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
});
