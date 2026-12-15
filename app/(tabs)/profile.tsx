import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { EventisHeader, EventisIconButton } from "@/components/EventisHeader";
import { CustomerOverview, SavedEventsTab } from "@/components/profile/ProfileActivity";
import { MyBookingsTab, MyReviewsTab, MyTicketsTab, SavedOrganisersTab } from "@/components/profile/CustomerTabs";
import { ProfileHeader, type ProfileHeroStat } from "@/components/profile/ProfileHeader";
import { ProfileLogout } from "@/components/profile/ProfileLogout";
import { ProfileCard, ProfileNavRow, ProfileSection } from "@/components/profile/ProfileSection";
import { ProfileTabBar, type ProfileTabItem } from "@/components/profile/ProfileTabBar";
import {
  AnalyticsTab,
  EventManagementTab,
  PublishedEventsTab,
  PublisherOverviewTab,
} from "@/components/profile/PublisherTabs";
import { getEventTiming } from "@/constants/eventPresentation";
import { useAuth } from "@/context/AuthContext";
import { useAccountCapabilities } from "@/hooks/useAccountCapabilities";
import { useMyReviews } from "@/hooks/useMyReviews";
import { useOrganiserAccess } from "@/hooks/useOrganiserAccess";
import { useProfileData } from "@/hooks/useProfileData";
import { usePublisherEvents } from "@/hooks/usePublisherEvents";
import { usePublisherInsights, usePublisherProfile } from "@/hooks/usePublisherInsights";
import { useSavedOrganisers } from "@/hooks/useSavedOrganisers";
import { hapticRefreshDone, hapticRefreshStart, hapticTick } from "@/utils/haptics";
import type { ProfileTab } from "@/utils/accountCapabilities";
import { reviewableBookings } from "@/utils/customerProfile";
import { localToday } from "@/utils/dates";

type ScreenTab = ProfileTab | "saved";

const PUBLISHER_TAB_LABELS: Partial<Record<ProfileTab, string>> = {
  overview: "Overview",
  published: "Events",
  manage: "Manage",
  analytics: "Insights",
};

export default function ProfileScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const { refreshOrganiserSubscription } = useAuth();
  const profile = useProfileData();
  const capabilities = useAccountCapabilities();
  const { openOrganiserFlow } = useOrganiserAccess();
  const [refreshing, setRefreshing] = useState(false);

  const isCustomer = !capabilities.isPublisher;
  const savedOrganisers = useSavedOrganisers({ active: isCustomer });
  const myReviews = useMyReviews({ active: isCustomer });
  const awaitingReview = useMemo(
    () => (myReviews.enabled ? reviewableBookings(profile.recentBookings, myReviews.reviews, todayISO()) : []),
    [myReviews.enabled, myReviews.reviews, profile.recentBookings],
  );

  const { isPublisher } = capabilities;
  const publisherEvents = usePublisherEvents({ active: isPublisher, listedEvents: profile.publishedEvents });
  const publisherProfile = usePublisherProfile(isPublisher);

  const visibleTabs = useMemo<ProfileTabItem<ScreenTab>[]>(() => {
    if (isPublisher) {
      return capabilities.profileTabs.map((t) => ({
        key: t.key,
        label: PUBLISHER_TAB_LABELS[t.key] ?? t.label,
      }));
    }

    const tabs: ProfileTabItem<ScreenTab>[] = [
      { key: "overview", label: "Overview" },
      { key: "saved", label: "Saved" },
    ];
    if (savedOrganisers.enabled) {
      tabs.push({ key: "saved-organisers", label: "Organisers" });
    }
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
    capabilities.profileTabs,
    isPublisher,
    myReviews.reviews.length,
    params.tab,
    profile.recentBookings.length,
    profile.upcomingTickets.length,
    savedOrganisers.enabled,
  ]);

  const resolveTab = useCallback(
    (key?: string): ScreenTab => visibleTabs.find((t) => t.key === key)?.key ?? "overview",
    [visibleTabs],
  );
  const [activeTab, setActiveTab] = useState<ScreenTab>(() => resolveTab(params.tab));

  useEffect(() => {
    setActiveTab((current) => resolveTab(params.tab ?? current));
  }, [params.tab, resolveTab]);

  const ownEvents = useMemo(
    () => publisherEvents.items.filter((m) => m.manageable).map((m) => m.event),
    [publisherEvents.items],
  );
  const insights = usePublisherInsights(capabilities.canViewAnalytics && activeTab === "analytics", ownEvents);

  const selectTab = useCallback(
    (tab: ScreenTab) => {
      hapticTick();
      setActiveTab(tab);
      router.setParams({ tab });
    },
    [router],
  );

  const selectCapabilityTab = useCallback(
    (tab: ProfileTab) => {
      selectTab(tab);
    },
    [selectTab],
  );

  const openSettings = () => router.push("/(tabs)/settings" as any);
  const openEditProfile = () => router.push("/profile/edit" as any);

  const heroStats = useMemo<ProfileHeroStat[]>(() => {
    if (isPublisher) {
      const items = publisherEvents.items;
      const publishedCount = items.filter((m) => m.status !== "paused").length;
      const upcomingCount = items.filter(
        (m) => m.status !== "paused" && getEventTiming(m.event).kind !== "ended",
      ).length;
      const attendeesCount = items.reduce((sum, m) => sum + m.event.attendees, 0);
      return [
        { label: "Published", value: publishedCount, onPress: () => selectTab("published") },
        { label: "Upcoming", value: upcomingCount, onPress: () => selectTab("published") },
        { label: "Attendees", value: attendeesCount },
      ];
    }

    const stats: ProfileHeroStat[] = [
      { label: "Saved Events", value: profile.savedEvents.length, onPress: () => selectTab("saved") },
    ];
    if (savedOrganisers.enabled) {
      stats.push({
        label: "Organisers",
        value: savedOrganisers.organisers.length,
        onPress: () => selectTab("saved-organisers"),
      });
    }
    if (profile.upcomingTickets.length > 0) {
      stats.push({
        label: "Upcoming",
        value: profile.upcomingTickets.length,
        onPress: () => selectTab("tickets"),
      });
    }
    return stats;
  }, [
    isPublisher,
    profile.savedEvents.length,
    profile.upcomingTickets.length,
    publisherEvents.items,
    savedOrganisers.enabled,
    savedOrganisers.organisers.length,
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
        savedOrganisers.refresh(),
        myReviews.refresh(),
        publisherEvents.refresh(),
        publisherProfile.refresh(),
        insights.refresh(),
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
      right={
        <EventisIconButton
          icon="settings-outline"
          onPress={openSettings}
          accessibilityLabel="Open settings"
        />
      }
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

  const { user, accountType } = profile;

  const renderTab = () => {
    switch (activeTab) {
      case "overview":
        return accountType !== "customer" ? (
          <>
            <PublisherOverviewTab
              user={user}
              accountType={accountType}
              organisation={profile.organisation}
              publisherProfile={publisherProfile.profile}
              profileLoading={publisherProfile.isLoading}
              profileError={publisherProfile.error}
              onRetryProfile={() => void publisherProfile.refresh()}
              events={publisherEvents}
              canManage={capabilities.canManageEvents}
              verification={capabilities.verification}
              verificationStatus={capabilities.businessVerification}
              canPublishPaidEvents={capabilities.canPublishPaidEvents}
              paidEventsBlockedReason={capabilities.paidEventsBlockedReason}
              onSelectTab={selectCapabilityTab}
              onEditProfile={openEditProfile}
            />
            <ProfileSection title="Bookmarks">
              <ProfileCard>
                <ProfileNavRow
                  icon="bookmark-outline"
                  label="Saved events"
                  sublabel={`${profile.savedEvents.length} saved`}
                  onPress={() => router.push("/saved-events" as any)}
                />
              </ProfileCard>
            </ProfileSection>
          </>
        ) : (
          <CustomerOverview
            savedEvents={profile.savedEvents}
            upcomingTickets={profile.upcomingTickets}
            awaitingReviewCount={myReviews.isLoading ? 0 : awaitingReview.length}
            onOpenSavedTab={() => selectTab("saved")}
            onOpenOrganiser={openOrganiserFlow}
            onOpenReviews={awaitingReview.length > 0 ? () => selectTab("reviews") : undefined}
          />
        );
      case "saved":
        return <SavedEventsTab events={profile.savedEvents} />;
      case "published":
        return <PublishedEventsTab events={publisherEvents} canManage={capabilities.canManageEvents} />;
      case "manage":
        return (
          <EventManagementTab
            events={publisherEvents}
            isBusiness={accountType === "business"}
            paidEventsBlockedReason={capabilities.paidEventsBlockedReason}
          />
        );
      case "analytics":
        return <AnalyticsTab insights={insights} events={publisherEvents} />;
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
      case "saved-organisers":
        return <SavedOrganisersTab saved={savedOrganisers} events={profile.events} />;
      case "reviews":
        return (
          <MyReviewsTab reviews={myReviews} awaitingReview={awaitingReview} bookingsLoading={profile.bookingsLoading} />
        );
    }
  };

  return (
    <View style={styles.root}>
      {topBar}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: Platform.OS === "web" ? 104 : 112 }]}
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
            accountType={accountType}
            organisation={profile.organisation}
            location={profile.location}
            verificationStatus={capabilities.businessVerification}
            stats={heroStats}
            onEditProfile={openEditProfile}
            onOpenSettings={openSettings}
            onOpenOrganiser={openOrganiserFlow}
            isPublisher={capabilities.isPublisher}
          />
        </View>

        <ProfileTabBar tabs={visibleTabs} active={activeTab} onChange={selectTab} />

        <View style={styles.tabBody}>
          {renderTab()}
          <ProfileSection title="Event Operations">
            <ProfileCard>
              <ProfileNavRow
                icon="scan-outline"
                label="Door Scanner Mode"
                sublabel="Join an event gate with a staff invite code or QR"
                onPress={() => router.push("/scanner" as any)}
              />
            </ProfileCard>
          </ProfileSection>
          <ProfileLogout />
        </View>
      </ScrollView>
    </View>
  );
}

const todayISO = () => localToday();

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#08080A" },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 16 },
  headerWrap: { paddingTop: 6, paddingBottom: 14 },
  tabBody: { paddingTop: 18, gap: 22 },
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
});
