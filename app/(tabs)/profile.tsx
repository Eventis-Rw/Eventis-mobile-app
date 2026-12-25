import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Image,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { EventisHeader } from "@/components/EventisHeader";
import { CustomerOverview, SavedEventsTab } from "@/components/profile/ProfileActivity";
import { MyBookingsTab, MyReviewsTab, MyTicketsTab } from "@/components/profile/CustomerTabs";
import { ProfileHeader, type ProfileHeroStat } from "@/components/profile/ProfileHeader";
import { ProfileLogout } from "@/components/profile/ProfileLogout";
import { ProfileTabBar, type ProfileTabItem } from "@/components/profile/ProfileTabBar";
import { SettingsGroup, SettingsRow, SettingsToggleRow } from "@/components/settings/SettingsPrimitives";
import { APP_VERSION } from "@/components/settings/SupportSettings";
import { useAuth } from "@/context/AuthContext";
import { useAccountCapabilities } from "@/hooks/useAccountCapabilities";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useDiscoveryPreferences } from "@/hooks/useDiscoveryPreferences";
import { useMyReviews } from "@/hooks/useMyReviews";
import { useNotificationPreferences } from "@/hooks/useNotificationPreferences";
import { useOrganiserAccess } from "@/hooks/useOrganiserAccess";
import { useProfileData } from "@/hooks/useProfileData";
import { updateDeviceNotificationPrefs } from "@/services/notificationEngine";
import { hapticRefreshDone, hapticRefreshStart, hapticTick, useHapticsEnabled } from "@/utils/haptics";
import { reviewableBookings } from "@/utils/customerProfile";
import { localToday } from "@/utils/dates";

type ScreenTab = "overview" | "saved" | "settings" | "bookings" | "tickets" | "reviews";

function summariseDiscovery(categories: string[], location?: string) {
  const parts = [
    categories.length
      ? categories.length <= 2
        ? categories.join(", ")
        : `${categories.slice(0, 2).join(", ")} +${categories.length - 2}`
      : undefined,
    location,
  ];
  return parts.filter(Boolean).join(" · ") || undefined;
}

export default function ProfileScreen() {
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const params = useLocalSearchParams<{ tab?: string }>();
  const { refreshOrganiserSubscription } = useAuth();
  const profile = useProfileData();
  const capabilities = useAccountCapabilities();
  const { hasOrganiserAccess, openOrganiserFlow } = useOrganiserAccess();
  const discovery = useDiscoveryPreferences();
  const notifications = useNotificationPreferences();
  const [hapticsEnabled, setHapticsEnabled] = useHapticsEnabled();
  const [refreshing, setRefreshing] = useState(false);
  const scrollY = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef<any>(null);

  const isOrganiser = hasOrganiserAccess || capabilities.isPublisher;
  const myReviews = useMyReviews({ active: true });
  const awaitingReview = useMemo(
    () => (myReviews.enabled ? reviewableBookings(profile.recentBookings, myReviews.reviews, todayISO()) : []),
    [myReviews.enabled, myReviews.reviews, profile.recentBookings],
  );

  const visibleTabs = useMemo<ProfileTabItem<ScreenTab>[]>(() => {
    const tabs: ProfileTabItem<ScreenTab>[] = [
      { key: "overview", label: "Overview" },
      { key: "saved", label: "Saved" },
      { key: "settings", label: "Settings" },
    ];
    if (profile.recentBookings.length > 0 || params.tab === "bookings") {
      tabs.push({ key: "bookings", label: "Activity" });
    }
    if (profile.upcomingTickets.length > 0 || params.tab === "tickets") {
      tabs.push({ key: "tickets", label: "Passes" });
    }
    if (myReviews.reviews.length > 0 || awaitingReview.length > 0 || params.tab === "reviews") {
      tabs.push({ key: "reviews", label: "Reviews" });
    }
    return tabs;
  }, [
    awaitingReview.length,
    myReviews.reviews.length,
    params.tab,
    profile.recentBookings.length,
    profile.upcomingTickets.length,
  ]);

  const resolveTab = useCallback(
    (key?: string): ScreenTab => visibleTabs.find((t) => t.key === key)?.key ?? "overview",
    [visibleTabs],
  );
  const [activeTab, setActiveTab] = useState<ScreenTab>(() => resolveTab(params.tab));

  useEffect(() => {
    setActiveTab((current) => resolveTab(params.tab ?? current));
  }, [params.tab, resolveTab]);

  const selectTab = useCallback(
    (tab: ScreenTab) => {
      hapticTick();
      setActiveTab(tab);
      router.setParams({ tab });
    },
    [router],
  );

  const openSettings = () => selectTab("settings");
  const openEditProfile = () => router.push("/profile/edit" as any);
  const openSettingsSection = (section: "notifications" | "privacy" | "organiser" | "support") =>
    router.push({ pathname: "/(tabs)/settings", params: { section } } as any);

  const heroStats = useMemo<ProfileHeroStat[]>(() => {
    const stats: ProfileHeroStat[] = [
      { label: "Saved", value: profile.savedEvents.length, onPress: () => selectTab("saved") },
    ];
    if (profile.upcomingTickets.length > 0) {
      stats.push({
        label: "Upcoming",
        value: profile.upcomingTickets.length,
        onPress: () => selectTab("tickets"),
      });
    }
    return stats;
  }, [
    profile.savedEvents.length,
    profile.upcomingTickets.length,
    selectTab,
  ]);

  const onRefresh = async () => {
    hapticRefreshStart();
    setRefreshing(true);
    let succeeded = false;
    try {
      await Promise.all([
        refreshOrganiserSubscription().catch(() => {}),
        profile.refresh(),
        capabilities.refreshVerification(),
        myReviews.refresh(),
      ]);
      succeeded = true;
    } finally {
      setRefreshing(false);
      if (succeeded) hapticRefreshDone();
    }
  };

  const topBar = (
    <EventisHeader
      title="Profile"
      align="center"
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/" as any))}
    />
  );

  if (profile.isLoading) {
    return (
      <View style={styles.root}>
        {topBar}
        <View style={styles.centered}>
          <ActivityIndicator color="#F5B82E" size="large" />
          <Text style={styles.centeredText}>Loading your profile…</Text>
        </View>
      </View>
    );
  }

  if (!profile.isAuthenticated || !profile.user) {
    return (
      <View style={styles.root}>
        {topBar}
        <View style={styles.centered}>
          <View style={styles.guestAvatar}>
            <Ionicons name="person-outline" size={38} color="#F5B82E" />
          </View>
          <Text style={styles.guestTitle}>Sign in to your profile</Text>
          <Text style={styles.centeredText}>
            Save events, chat with friends, and manage your Eventis experience.
          </Text>
          <Pressable
            onPress={() => router.push("/auth/login" as any)}
            style={({ pressed }) => [styles.primaryBtn, { opacity: pressed ? 0.85 : 1 }]}
            accessibilityRole="button"
          >
            <Text style={styles.primaryBtnText}>Sign In / Register</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push("/scanner" as any)}
            style={({ pressed }) => [styles.scannerGuestBtn, { opacity: pressed ? 0.85 : 1 }]}
            accessibilityRole="button"
          >
            <Ionicons name="scan-outline" size={17} color="#F5B82E" />
            <Text style={styles.scannerGuestBtnText}>Join as Door Scanner</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const { user } = profile;
  const showNotifications = capabilities.settings.notifications && notifications.enabled;
  const showDiscovery = Boolean(capabilities.settings.discoveryPreferences && discovery.enabled);
  const discoverySummary = discovery.isLoading
    ? undefined
    : summariseDiscovery(
        discovery.preferences?.categories ?? [],
        discovery.preferences?.location,
      );

  const renderTab = () => {
    switch (activeTab) {
      case "overview":
        return (
          <CustomerOverview
            savedEvents={profile.savedEvents}
            upcomingTickets={profile.upcomingTickets}
            awaitingReviewCount={myReviews.isLoading ? 0 : awaitingReview.length}
            isOrganiser={isOrganiser}
            organisation={user.organisation}
            discoverySummary={discoverySummary}
            showDiscovery={showDiscovery}
            onOpenSavedTab={() => selectTab("saved")}
            onOpenOrganiser={openOrganiserFlow}
            onOpenReviews={awaitingReview.length > 0 ? () => selectTab("reviews") : undefined}
          />
        );
      case "saved":
        return <SavedEventsTab events={profile.savedEvents} />;
      case "settings":
        return (
          <>
            <SettingsGroup title="Account">
              <SettingsRow
                icon="person-outline"
                label="Edit profile"
                onPress={openEditProfile}
              />
              <SettingsRow
                icon="shield-checkmark-outline"
                label="Privacy & security"
                sublabel="Password, visibility & account"
                onPress={() => openSettingsSection("privacy")}
              />
            </SettingsGroup>

            <SettingsGroup title="Preferences">
              <SettingsToggleRow
                icon="phone-portrait-outline"
                label="Haptic feedback"
                sublabel="Vibration on taps and switches"
                value={hapticsEnabled}
                onChange={(next) => {
                  setHapticsEnabled(next);
                  void updateDeviceNotificationPrefs({ inAppHaptics: next });
                  if (next) hapticTick();
                }}
              />
              {showNotifications ? (
                <SettingsRow
                  icon="notifications-outline"
                  label="Notifications"
                  onPress={() => openSettingsSection("notifications")}
                />
              ) : null}
            </SettingsGroup>

            <SettingsGroup>
              <SettingsRow
                icon="help-circle-outline"
                label="Help & legal"
                sublabel="Support, policies & about"
                onPress={() => openSettingsSection("support")}
              />
            </SettingsGroup>

            <ProfileLogout />
            <Text style={styles.version}>Eventis v{APP_VERSION}</Text>
          </>
        );
      case "bookings":
        return <MyBookingsTab bookings={profile.recentBookings} isLoading={profile.bookingsLoading} />;
      case "tickets":
        return (
          <MyTicketsTab
            upcomingTickets={profile.upcomingTickets}
            pastBookings={profile.pastBookings}
            isLoading={profile.bookingsLoading}
          />
        );
      case "reviews":
        return (
          <MyReviewsTab reviews={myReviews} awaitingReview={awaitingReview} bookingsLoading={profile.bookingsLoading} />
        );
    }
  };

  const topOffset = (Platform.OS === "web" ? 56 : insets.top) + 8;
  const headerClearance = topOffset + 52;
  const scrolledOpacity = scrollY.interpolate({
    inputRange: [110, 175],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const idleOpacity = scrollY.interpolate({
    inputRange: [110, 165],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });

  return (
    <View style={styles.root}>
      <Animated.ScrollView
        ref={scrollRef}
        style={styles.scroll}
        scrollEventThrottle={16}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: Platform.OS !== "web" },
        )}
        contentContainerStyle={[
          styles.content,
          { paddingTop: headerClearance, paddingBottom: Platform.OS === "web" ? 104 : 112 },
        ]}
        showsVerticalScrollIndicator={false}
        stickyHeaderIndices={[1]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#F5B82E"
            colors={["#F5B82E"]}
            progressBackgroundColor="#151519"
          />
        }
      >
        <View style={styles.headerWrap}>
          <ProfileHeader
            user={user}
            location={user.location}
            stats={heroStats}
            onEditProfile={openEditProfile}
            onOpenSettings={openSettings}
            onOpenOrganiser={openOrganiserFlow}
            isOrganiser={isOrganiser}
          />
        </View>

        <ProfileTabBar tabs={visibleTabs} active={activeTab} onChange={selectTab} />

        <View style={styles.tabBody}>
          {renderTab()}
        </View>
      </Animated.ScrollView>

      {/* Seamless top feather veil */}
      <View pointerEvents="none" style={[styles.topVeil, { height: topOffset + 68 }]}>
        <LinearGradient
          colors={["rgba(10, 10, 13, 0.92)", "rgba(10, 10, 13, 0.56)", "rgba(10, 10, 13, 0)"]}
          locations={[0, 0.56, 1]}
          style={StyleSheet.absoluteFill}
        />
      </View>

      {/* Floating liquid-glass Back circle + centered pill (Profile -> [avatar] username on scroll) */}
      <View pointerEvents="box-none" style={[styles.floatingTopBar, { top: topOffset }]}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/" as any))}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={({ pressed }) => [
            styles.floatingBackBtn,
            pressed && { opacity: 0.74, transform: [{ scale: 0.94 }] },
          ]}
        >
          {Platform.OS !== "web" ? (
            <BlurView tint="dark" intensity={60} style={StyleSheet.absoluteFill} pointerEvents="none" />
          ) : null}
          <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
        </Pressable>

        <View style={styles.floatingPillHost}>
          <Pressable
            onPress={() => {
              const scroller = scrollRef.current?.getNode?.() ?? scrollRef.current;
              scroller?.scrollTo?.({ y: 0, animated: true });
            }}
            accessibilityRole="button"
            accessibilityLabel="Scroll to top of profile"
            style={({ pressed }) => [
              styles.floatingTitlePill,
              pressed && { opacity: 0.84 },
            ]}
          >
            {Platform.OS !== "web" ? (
              <BlurView tint="dark" intensity={64} style={StyleSheet.absoluteFill} pointerEvents="none" />
            ) : null}
            <Animated.View style={[styles.pillInnerRow, { opacity: idleOpacity }]}>
              <Text style={styles.floatingPillTitle}>Profile</Text>
            </Animated.View>
            <Animated.View
              style={[
                styles.pillInnerRow,
                styles.pillScrolledLayer,
                { opacity: scrolledOpacity },
              ]}
            >
              {user.avatarUrl ? (
                <Image source={{ uri: user.avatarUrl }} style={styles.pillAvatar} />
              ) : (
                <View style={styles.pillAvatarFallback}>
                  <Text style={styles.pillAvatarLetter}>
                    {(user.username.trim().charAt(0) || "E").toUpperCase()}
                  </Text>
                </View>
              )}
              <Text style={styles.floatingPillTitle} numberOfLines={1}>
                {user.username}
              </Text>
            </Animated.View>
          </Pressable>
        </View>

        <View style={styles.floatingSpacer} />
      </View>
    </View>
  );
}

const todayISO = () => localToday();

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0A0A0D" },
  topVeil: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 18,
  },
  floatingTopBar: {
    position: "absolute",
    left: 0,
    right: 0,
    maxWidth: 720,
    alignSelf: "center",
    zIndex: 22,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    gap: 10,
  },
  floatingBackBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
    backgroundColor: Platform.OS === "ios" ? "rgba(18, 19, 28, 0.44)" : "rgba(18, 19, 28, 0.72)",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  floatingSpacer: {
    width: 40,
    height: 40,
  },
  floatingPillHost: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
  },
  floatingTitlePill: {
    minWidth: 112,
    maxWidth: "100%",
    height: 40,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.20)",
    backgroundColor: Platform.OS === "ios" ? "rgba(18, 19, 28, 0.44)" : "rgba(18, 19, 28, 0.72)",
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  pillInnerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  pillScrolledLayer: {
    position: "absolute",
    left: 8,
    right: 12,
  },
  pillAvatar: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "#1A1B24",
  },
  pillAvatarFallback: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "rgba(245, 184, 46, 0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  pillAvatarLetter: {
    color: "#F5B82E",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  floatingPillTitle: {
    flexShrink: 1,
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 16 },
  headerWrap: { paddingTop: 4, paddingBottom: 12 },
  tabBody: { paddingTop: 18, gap: 20 },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 12 },
  centeredText: {
    color: "rgba(255, 255, 255, 0.6)",
    fontSize: 14,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  guestAvatar: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    borderWidth: 1.5,
    borderColor: "rgba(245, 184, 46, 0.32)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  guestTitle: {
    color: "#FFFFFF",
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
    letterSpacing: -0.2,
  },
  primaryBtn: {
    marginTop: 10,
    paddingHorizontal: 30,
    minHeight: 50,
    justifyContent: "center",
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
  primaryBtnText: { color: "#141108", fontSize: 15, fontFamily: "Inter_700Bold" },
  scannerGuestBtn: {
    marginTop: 4,
    paddingHorizontal: 22,
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 999,
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.34)",
  },
  scannerGuestBtnText: { color: "#F5B82E", fontSize: 14, fontFamily: "Inter_700Bold" },
  version: {
    color: "rgba(255, 255, 255, 0.34)",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    marginTop: 2,
  },
});
