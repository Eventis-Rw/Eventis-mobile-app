import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  Image,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";

import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { ConnectionRequestList } from "@/components/love/ConnectionRequests";
import { MembershipBadge } from "@/components/love/MembershipBadge";
import { useLoveConnect } from "@/components/love/UpgradePrompt";
import type { LoveProfile } from "@/constants/loveProfiles";
import { mainTabBarHeight } from "@/constants/tabLayout";
import { useAuth } from "@/context/AuthContext";
import { useFindLoveDemo } from "@/context/FindLoveDemoContext";
import { useLoveProfiles } from "@/context/LoveProfilesContext";
import { useTheme } from "@/context/ThemeContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { useLoveMessageNavigation } from "@/hooks/useLoveMessageNavigation";
import { presenceOf } from "@/utils/findLoveDiscovery";
import { countryName } from "@/utils/findLoveProfile";

const HIDDEN_SUGGESTIONS_PREFIX = "@eventis_love_hidden_suggestions_v1:";

type ConnectSubTab = "connect" | "received" | "sent";

function parseConnectTab(tab: string | undefined): ConnectSubTab | null {
  if (tab === "sent") return "sent";
  if (tab === "pending" || tab === "received") return "received";
  if (tab === "connect" || tab === "discover" || tab === "connected" || tab === "connections") {
    return "connect";
  }
  return null;
}

function formatLocation(profile: Pick<LoveProfile, "neighborhood" | "city" | "country">): string {
  const area = profile.neighborhood?.trim();
  const city = profile.city?.trim();
  const country = profile.country ? countryName(profile.country) : "";
  if (area && city && area.toLowerCase() !== city.toLowerCase()) {
    return `${area}, ${city}`;
  }
  return area || city || country || "FindLove member";
}

function formatPresenceLabel(profile: Pick<LoveProfile, "isOnline" | "lastActiveAt">): {
  online: boolean;
  label: string | null;
} {
  const at = profile.lastActiveAt ? Date.parse(profile.lastActiveAt) : Number.NaN;
  if (!Number.isNaN(at)) {
    const ageMs = Date.now() - at;
    if (ageMs <= 5 * 60 * 1000) return { online: true, label: "Online now" };
    if (ageMs <= 24 * 60 * 60 * 1000) {
      const mins = Math.max(1, Math.floor(ageMs / 60000));
      return {
        online: false,
        label: mins < 60 ? `Active ${mins}m ago` : `Active ${Math.floor(mins / 60)}h ago`,
      };
    }
    return { online: false, label: null };
  }
  return profile.isOnline ? { online: true, label: "Online now" } : { online: false, label: null };
}

function matchesQuery(profile: LoveProfile, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  const hay = [
    profile.username,
    profile.name,
    profile.neighborhood,
    profile.city,
    profile.country ? countryName(profile.country) : "",
    ...profile.interests,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return hay.includes(normalizedQuery);
}

/**
 * FindLove Connect tab:
 * - Top strip: everyone you're already connected together with (tap to chat, or "See all" to manage).
 * - Main view: only people to connect with so you can rapidly 1-tap Connect to as many as you want,
 *   plus clean pill tabs for incoming Requests and Sent invitations.
 */
export default function LoveConnectionsScreen() {
  const { tab, at } = useLocalSearchParams<{ tab?: string; at?: string }>();
  const router = useRouter();
  const colors = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const insets = useAppSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { user } = useAuth();
  const openMessage = useLoveMessageNavigation();
  const { connections, receivedRequests, sentRequests } = useFindLoveDemo();
  const { profiles, error: profilesError, refreshProfiles, getConnectionStatus, cancelRequest, unconnect } =
    useLoveProfiles();
  const { connectWithNote, upgradePrompt } = useLoveConnect();

  const [activeTab, setActiveTab] = useState<ConnectSubTab>(
    () => parseConnectTab(tab) ?? "connect",
  );
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query.trim().toLowerCase());
  const [refreshing, setRefreshing] = useState(false);
  // Keep profiles tapped during this session visible in place as "Pending" so the list never jumps.
  const [sessionSentIds, setSessionSentIds] = useState<Record<string, true>>({});
  const [hiddenIds, setHiddenIds] = useState<Record<string, true>>({});
  const [menuProfile, setMenuProfile] = useState<LoveProfile | null>(null);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<{
    profile: LoveProfile;
    mode: "cancel" | "unconnect";
  } | null>(null);

  const hiddenStorageKey = `${HIDDEN_SUGGESTIONS_PREFIX}${user?.id ?? "guest"}`;

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(hiddenStorageKey)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          const map: Record<string, true> = {};
          for (const id of parsed) {
            if (typeof id === "string" && id) map[id] = true;
          }
          setHiddenIds(map);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [hiddenStorageKey]);

  const showNotice = useCallback((text: string) => {
    setFeedbackNotice(text);
    setTimeout(() => {
      setFeedbackNotice((current) => (current === text ? null : current));
    }, 2600);
  }, []);

  const hideSuggestion = useCallback(
    (profile: LoveProfile) => {
      if (Platform.OS !== "web") void Haptics.selectionAsync();
      setHiddenIds((prev) => {
        const next: Record<string, true> = { ...prev, [profile.id]: true };
        void AsyncStorage.setItem(hiddenStorageKey, JSON.stringify(Object.keys(next))).catch(() => {});
        return next;
      });
      showNotice(`Hidden ${profile.username} from suggestions`);
    },
    [hiddenStorageKey, showNotice],
  );

  const restoreHiddenSuggestions = useCallback(() => {
    if (Platform.OS !== "web") void Haptics.selectionAsync();
    setHiddenIds({});
    void AsyncStorage.removeItem(hiddenStorageKey).catch(() => {});
    showNotice("Restored hidden suggestions");
  }, [hiddenStorageKey, showNotice]);

  const copyUsername = useCallback(
    async (profile: LoveProfile) => {
      await Clipboard.setStringAsync(`@${profile.username}`);
      if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showNotice(`Copied @${profile.username}`);
    },
    [showNotice],
  );

  useEffect(() => {
    const parsed = parseConnectTab(tab);
    if (parsed) setActiveTab(parsed);
  }, [tab, at]);

  useEffect(() => {
    void refreshProfiles();
  }, [activeTab, refreshProfiles]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshProfiles();
    } finally {
      setRefreshing(false);
    }
  }, [refreshProfiles]);

  // Connected circle shown together at the top (online first).
  const sortedConnections = useMemo(() => {
    return [...connections].sort((a, b) => {
      const aOnline = presenceOf(a) === "online" ? 1 : 0;
      const bOnline = presenceOf(b) === "online" ? 1 : 0;
      return bOnline - aOnline;
    });
  }, [connections]);

  // People available to connect with (excludes already-connected and incoming requests,
  // while keeping just-tapped profiles visible in-place as "Pending" so scrolling stays smooth).
  const peopleToConnect = useMemo(() => {
    const rank = (p: LoveProfile) => {
      const presence = presenceOf(p);
      const presenceScore = presence === "online" ? 2 : presence === "recent" ? 1 : 0;
      return presenceScore * 2 + (p.verified ? 1 : 0);
    };
    return profiles
      .filter((p) => {
        if (hiddenIds[p.id]) return false;
        const status = getConnectionStatus(p.id);
        return status === "none" || (status === "pending" && Boolean(sessionSentIds[p.id]));
      })
      .sort((a, b) => rank(b) - rank(a));
  }, [profiles, getConnectionStatus, sessionSentIds, hiddenIds]);

  const hasHiddenSuggestions = Object.keys(hiddenIds).length > 0;

  const filteredToConnect = useMemo(
    () => peopleToConnect.filter((p) => matchesQuery(p, deferredQuery)),
    [peopleToConnect, deferredQuery],
  );
  const filteredReceived = useMemo(
    () => receivedRequests.filter((p) => matchesQuery(p, deferredQuery)),
    [receivedRequests, deferredQuery],
  );
  const filteredSent = useMemo(
    () => sentRequests.filter((p) => matchesQuery(p, deferredQuery)),
    [sentRequests, deferredQuery],
  );

  // Always display up to 5 recent connections cleanly across one balanced row.
  const recentConnections = useMemo(
    () => sortedConnections.slice(0, 5),
    [sortedConnections],
  );
  const railSlotWidth = Math.floor((Math.min(width, 760) - 32 - 8 * 4) / 5);
  const railRingSize = Math.min(58, Math.max(48, railSlotWidth - 4));

  const subtitle = "Find and grow your FindLove circle";

  const segments = useMemo(
    () => [
      { id: "connect" as const, label: "To connect" },
      { id: "received" as const, label: "Requests" },
      { id: "sent" as const, label: "Sent" },
    ],
    [],
  );

  const selectTab = (next: ConnectSubTab) => {
    if (Platform.OS !== "web") void Haptics.selectionAsync();
    setActiveTab(next);
  };

  const toggleSearch = () => {
    if (Platform.OS !== "web") void Haptics.selectionAsync();
    if (searchOpen) setQuery("");
    setSearchOpen((open) => !open);
  };

  const handleQuickConnect = (profile: LoveProfile) => {
    setSessionSentIds((prev) => (prev[profile.id] ? prev : { ...prev, [profile.id]: true }));
    void connectWithNote(profile);
  };

  const openDiscover = () => {
    router.navigate("/love" as any);
  };

  const openProfile = (profile: LoveProfile) => {
    router.push({ pathname: "/love/[id]", params: { id: profile.id } } as any);
  };

  const openChat = (profile: LoveProfile) => {
    router.push({ pathname: "/love/chat/[id]", params: { id: profile.id } } as any);
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Clean Editorial Header */}
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <View style={styles.headerCopy}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Connect</Text>
          <Text style={[styles.headerSubtitle, { color: colors.mutedForeground }]} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
        <Pressable
          onPress={toggleSearch}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={searchOpen ? "Close search" : "Search people to connect"}
          style={({ pressed }) => [
            styles.headerIconBtn,
            {
              backgroundColor: searchOpen ? colors.primary : colors.card,
              borderColor: searchOpen ? colors.primary : colors.border,
              opacity: pressed ? 0.82 : 1,
            },
            !isDark && !searchOpen && styles.subtleShadow,
          ]}
        >
          <Ionicons
            name={searchOpen ? "close" : "search-outline"}
            size={20}
            color={searchOpen ? "#FFFFFF" : colors.foreground}
          />
        </Pressable>
      </View>

      {/* Collapsible Pill Search */}
      {searchOpen ? (
        <View style={styles.searchWrap}>
          <View
            style={[
              styles.searchBox,
              { backgroundColor: colors.card, borderColor: colors.border },
              !isDark && styles.subtleShadow,
            ]}
          >
            <Ionicons name="search-outline" size={17} color={colors.mutedForeground} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search by name, area, or interest..."
              placeholderTextColor={colors.mutedForeground}
              style={[styles.searchInput, { color: colors.foreground }]}
              autoFocus
              returnKeyType="search"
            />
            {query ? (
              <Pressable onPress={() => setQuery("")} hitSlop={8} accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={18} color={colors.mutedForeground} />
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: mainTabBarHeight(insets.bottom) + 28 },
        ]}
      >
        {/* TOP SECTION: Recent Connections (always up to 5 cleanly fitting in one row) */}
        {!searchOpen ? (
          <View style={styles.connectedSection}>
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                Recent connections
              </Text>
              {sortedConnections.length > 0 ? (
                <Pressable
                  onPress={() => router.push("/love/connected" as any)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="See all recent connections"
                >
                  <Text style={[styles.seeAllText, { color: colors.primary }]}>See all</Text>
                </Pressable>
              ) : null}
            </View>

            {recentConnections.length > 0 ? (
              <View style={styles.railRow}>
                {recentConnections.map((profile) => (
                  <ConnectedRailAvatar
                    key={profile.id}
                    profile={profile}
                    slotWidth={railSlotWidth}
                    ringSize={railRingSize}
                    onPress={() => openChat(profile)}
                    onLongPress={() => openProfile(profile)}
                  />
                ))}
              </View>
            ) : (
              <View
                style={[
                  styles.emptyConnectedStrip,
                  { backgroundColor: colors.card, borderColor: colors.border },
                  !isDark && styles.subtleShadow,
                ]}
              >
                <View style={[styles.emptyStripIcon, { backgroundColor: `${colors.primary}14` }]}>
                  <Ionicons name="people-outline" size={18} color={colors.primary} />
                </View>
                <Text style={[styles.emptyStripText, { color: colors.mutedForeground }]}>
                  People you connect with will appear here.
                </Text>
              </View>
            )}
          </View>
        ) : null}

        {/* Modern Rounded Segmented Pill Switcher */}
        <View style={styles.segmentWrap}>
          <View
            accessibilityRole="tablist"
            style={[
              styles.segmentBar,
              { backgroundColor: colors.secondary, borderColor: colors.border },
            ]}
          >
            {segments.map((item) => {
              const selected = activeTab === item.id;
              const requestCount = item.id === "received" ? receivedRequests.length : 0;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => selectTab(item.id)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  style={[
                    styles.segmentBtn,
                    selected && [
                      { backgroundColor: isDark ? "rgba(255,255,255,0.12)" : colors.card },
                      !isDark && styles.segmentLightShadow,
                    ],
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentLabel,
                      { color: selected ? colors.foreground : colors.mutedForeground },
                    ]}
                    numberOfLines={1}
                  >
                    {item.label}
                  </Text>
                  {requestCount > 0 ? (
                    <View style={[styles.requestBadge, { backgroundColor: colors.primary }]}>
                      <Text style={styles.requestBadgeText}>
                        {requestCount > 99 ? "99+" : requestCount}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Main Content Area */}
        <View style={styles.bodyWrap}>
          {activeTab === "connect" && profilesError ? (
            <View
              style={[
                styles.errorBanner,
                {
                  backgroundColor: `${colors.destructive}14`,
                  borderColor: `${colors.destructive}30`,
                },
              ]}
            >
              <Ionicons name="alert-circle-outline" size={16} color={colors.destructive} />
              <Text style={[styles.errorBannerText, { color: colors.destructive }]}>
                {profilesError}
              </Text>
            </View>
          ) : null}

          {activeTab === "connect" && feedbackNotice ? (
            <View
              style={[
                styles.noticeBanner,
                {
                  backgroundColor: `${colors.primary}14`,
                  borderColor: `${colors.primary}30`,
                },
              ]}
            >
              <Ionicons name="checkmark-circle" size={16} color={colors.primary} />
              <Text style={[styles.noticeBannerText, { color: colors.foreground }]}>
                {feedbackNotice}
              </Text>
            </View>
          ) : null}

          {activeTab === "connect" ? (
            filteredToConnect.length > 0 ? (
              <View style={styles.list}>
                {filteredToConnect.map((profile) => {
                  const status = getConnectionStatus(profile.id);
                  const pending = status === "pending";
                  return (
                    <PersonToConnectCard
                      key={profile.id}
                      profile={profile}
                      pending={pending}
                      isDark={isDark}
                      onOpenProfile={() => openProfile(profile)}
                      onConnect={() => handleQuickConnect(profile)}
                      onCancelPending={() =>
                        setConfirmTarget({ profile, mode: "cancel" })
                      }
                      onOpenMenu={() => setMenuProfile(profile)}
                    />
                  );
                })}
                {hasHiddenSuggestions ? (
                  <Pressable
                    onPress={restoreHiddenSuggestions}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.restoreHiddenBtn,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <Ionicons name="refresh-outline" size={15} color={colors.primary} />
                    <Text style={[styles.restoreHiddenText, { color: colors.primary }]}>
                      Show hidden suggestions
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : deferredQuery ? (
              <View style={styles.empty}>
                <View style={[styles.emptyIcon, { backgroundColor: colors.secondary }]}>
                  <Ionicons name="search-outline" size={28} color={colors.mutedForeground} />
                </View>
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  No matches found
                </Text>
                <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>
                  No people to connect match “{query.trim()}”.
                </Text>
              </View>
            ) : (
              <View style={styles.empty}>
                <View style={[styles.emptyIcon, { backgroundColor: `${colors.primary}14` }]}>
                  <Ionicons name="checkmark-done" size={30} color={colors.primary} />
                </View>
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  You&apos;re all caught up
                </Text>
                <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>
                  You&apos;ve already reached out to everyone currently listed. Pull down to refresh or explore the Home feed.
                </Text>
                <Pressable
                  onPress={hasHiddenSuggestions ? restoreHiddenSuggestions : openDiscover}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.emptyCta,
                    { backgroundColor: colors.primary, opacity: pressed ? 0.86 : 1 },
                  ]}
                >
                  <Ionicons name={hasHiddenSuggestions ? "refresh-outline" : "sparkles"} size={15} color="#FFFFFF" />
                  <Text style={styles.emptyCtaText}>
                    {hasHiddenSuggestions ? "Show hidden suggestions" : "Back to Home"}
                  </Text>
                </Pressable>
              </View>
            )
          ) : null}

          {activeTab === "received" ? (
            <ConnectionRequestList
              received={filteredReceived}
              sent={filteredSent}
              mode="received"
              onExplore={deferredQuery ? undefined : () => selectTab("connect")}
            />
          ) : null}

          {activeTab === "sent" ? (
            <ConnectionRequestList
              received={filteredReceived}
              sent={filteredSent}
              mode="sent"
              onExplore={deferredQuery ? undefined : () => selectTab("connect")}
            />
          ) : null}
        </View>
      </ScrollView>

      {/* To Connect Management Sheet (100% working actions) */}
      <Modal
        visible={!!menuProfile}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuProfile(null)}
        statusBarTranslucent
      >
        <Pressable
          style={styles.sheetOverlay}
          onPress={() => setMenuProfile(null)}
          accessibilityRole="button"
          accessibilityLabel="Close options"
        >
          <Pressable
            onPress={() => undefined}
            style={[
              styles.menuSheetCard,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom, 16) + 8,
              },
            ]}
          >
            <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
            {menuProfile ? (
              <>
                <View style={styles.menuHead}>
                  <Text style={[styles.menuTitle, { color: colors.foreground }]} numberOfLines={1}>
                    {menuProfile.username}
                  </Text>
                  <Text style={[styles.menuSub, { color: colors.mutedForeground }]} numberOfLines={1}>
                    {formatLocation(menuProfile)}
                  </Text>
                </View>

                <Pressable
                  onPress={() => {
                    const target = menuProfile;
                    setMenuProfile(null);
                    openProfile(target);
                  }}
                  style={({ pressed }) => [
                    styles.menuRow,
                    { backgroundColor: pressed ? colors.secondary : "transparent" },
                  ]}
                >
                  <View style={[styles.menuRowIcon, { backgroundColor: `${colors.primary}14` }]}>
                    <Ionicons name="person-outline" size={18} color={colors.primary} />
                  </View>
                  <Text style={[styles.menuRowText, { color: colors.foreground }]}>
                    View full profile
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    const target = menuProfile;
                    setMenuProfile(null);
                    openMessage(target.id);
                  }}
                  style={({ pressed }) => [
                    styles.menuRow,
                    { backgroundColor: pressed ? colors.secondary : "transparent" },
                  ]}
                >
                  <View style={[styles.menuRowIcon, { backgroundColor: `${colors.primary}14` }]}>
                    <Ionicons name="chatbubble-ellipses-outline" size={18} color={colors.primary} />
                  </View>
                  <Text style={[styles.menuRowText, { color: colors.foreground }]}>
                    Send intro message
                  </Text>
                </Pressable>

                {getConnectionStatus(menuProfile.id) === "none" ? (
                  <Pressable
                    onPress={() => {
                      const target = menuProfile;
                      setMenuProfile(null);
                      handleQuickConnect(target);
                    }}
                    style={({ pressed }) => [
                      styles.menuRow,
                      { backgroundColor: pressed ? colors.secondary : "transparent" },
                    ]}
                  >
                    <View style={[styles.menuRowIcon, { backgroundColor: `${colors.primary}14` }]}>
                      <Ionicons name="heart-outline" size={18} color={colors.primary} />
                    </View>
                    <Text style={[styles.menuRowText, { color: colors.foreground }]}>
                      Connect now
                    </Text>
                  </Pressable>
                ) : null}

                <Pressable
                  onPress={() => {
                    const target = menuProfile;
                    setMenuProfile(null);
                    void copyUsername(target);
                  }}
                  style={({ pressed }) => [
                    styles.menuRow,
                    { backgroundColor: pressed ? colors.secondary : "transparent" },
                  ]}
                >
                  <View style={[styles.menuRowIcon, { backgroundColor: colors.secondary }]}>
                    <Ionicons name="copy-outline" size={18} color={colors.foreground} />
                  </View>
                  <Text style={[styles.menuRowText, { color: colors.foreground }]}>
                    Copy username
                  </Text>
                </Pressable>

                <View style={[styles.menuDivider, { backgroundColor: colors.border }]} />

                <Pressable
                  onPress={() => {
                    const target = menuProfile;
                    setMenuProfile(null);
                    hideSuggestion(target);
                  }}
                  style={({ pressed }) => [
                    styles.menuRow,
                    { backgroundColor: pressed ? `${colors.destructive}12` : "transparent" },
                  ]}
                >
                  <View style={[styles.menuRowIcon, { backgroundColor: `${colors.destructive}16` }]}>
                    <Ionicons name="eye-off-outline" size={18} color={colors.destructive} />
                  </View>
                  <Text style={[styles.menuRowText, { color: colors.destructive }]}>
                    Hide from suggestions
                  </Text>
                </Pressable>
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>

      <ChatConfirmDialog
        visible={!!confirmTarget}
        title={
          confirmTarget?.mode === "unconnect"
            ? `Disconnect from ${confirmTarget.profile.username}?`
            : "Cancel this request?"
        }
        description={
          confirmTarget?.mode === "unconnect"
            ? `You and ${confirmTarget.profile.username} will no longer be connected on FindLove. You can connect again later.`
            : `${confirmTarget?.profile.username ?? "This member"} will no longer see your connection request.`
        }
        confirmLabel={confirmTarget?.mode === "unconnect" ? "Disconnect" : "Cancel request"}
        destructive
        onConfirm={() => {
          const target = confirmTarget;
          setConfirmTarget(null);
          if (!target) return;
          if (target.mode === "unconnect") {
            void unconnect(target.profile.id);
          } else {
            void cancelRequest(target.profile.id).then((cancelled) => {
              if (!cancelled) return;
              setSessionSentIds((prev) => {
                const next = { ...prev };
                delete next[target.profile.id];
                return next;
              });
            });
          }
        }}
        onClose={() => setConfirmTarget(null)}
      />

      {upgradePrompt}
    </View>
  );
}

function ConnectedRailAvatar({
  profile,
  slotWidth,
  ringSize,
  onPress,
  onLongPress,
}: {
  profile: LoveProfile;
  slotWidth: number;
  ringSize: number;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const colors = useColors();
  const [failed, setFailed] = useState(false);
  const online = presenceOf(profile) === "online";
  const avatarSize = ringSize - 6;

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={`Message connected member ${profile.username}`}
      style={({ pressed }) => [
        styles.railItem,
        { width: slotWidth, transform: [{ scale: pressed ? 0.94 : 1 }] },
      ]}
    >
      <View
        style={[
          styles.railRing,
          {
            width: ringSize,
            height: ringSize,
            borderRadius: ringSize / 2,
            borderColor: online ? colors.primary : colors.border,
            backgroundColor: colors.card,
          },
        ]}
      >
        {profile.imageUrl && !failed ? (
          <Image
            source={{ uri: profile.imageUrl }}
            style={{
              width: avatarSize,
              height: avatarSize,
              borderRadius: avatarSize / 2,
              backgroundColor: "#E5E7EB",
            }}
            onError={() => setFailed(true)}
          />
        ) : (
          <View
            style={[
              styles.avatarFallback,
              {
                width: avatarSize,
                height: avatarSize,
                borderRadius: avatarSize / 2,
                backgroundColor: colors.secondary,
              },
            ]}
          >
            <Text style={[styles.railInitials, { color: colors.primary }]}>
              {profile.username.slice(0, 2).toUpperCase()}
            </Text>
          </View>
        )}
        {online ? <View style={[styles.railOnlineDot, { borderColor: colors.card }]} /> : null}
      </View>
      <Text style={[styles.railName, { color: colors.foreground }]} numberOfLines={1}>
        {profile.username}
      </Text>
    </Pressable>
  );
}

function PersonToConnectCard({
  profile,
  pending,
  isDark,
  onOpenProfile,
  onConnect,
  onCancelPending,
  onOpenMenu,
}: {
  profile: LoveProfile;
  pending: boolean;
  isDark: boolean;
  onOpenProfile: () => void;
  onConnect: () => void;
  onCancelPending: () => void;
  onOpenMenu: () => void;
}) {
  const colors = useColors();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const presence = formatPresenceLabel(profile);
  const location = formatLocation(profile);
  const topInterests = profile.interests.slice(0, 2);

  return (
    <Pressable
      onPress={onOpenProfile}
      accessibilityRole="button"
      accessibilityLabel={`View ${profile.username}'s profile`}
      style={({ pressed }) => [
        styles.personCard,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          transform: [{ scale: pressed ? 0.99 : 1 }],
        },
        !isDark && styles.cardLightShadow,
      ]}
    >
      <View style={styles.personRow}>
        <View
          style={[
            styles.avatarRing,
            {
              borderColor: presence.online ? colors.primary : colors.border,
              backgroundColor: colors.card,
            },
          ]}
        >
          {profile.imageUrl && !avatarFailed ? (
            <Image
              source={{ uri: profile.imageUrl }}
              style={styles.avatar}
              onError={() => setAvatarFailed(true)}
            />
          ) : (
            <View style={[styles.avatar, styles.avatarFallback, { backgroundColor: colors.secondary }]}>
              <Text style={[styles.avatarInitials, { color: colors.primary }]}>
                {profile.username.slice(0, 2).toUpperCase()}
              </Text>
            </View>
          )}
          {presence.online ? (
            <View style={[styles.onlineDot, { borderColor: colors.card }]} />
          ) : null}
        </View>

        <View style={styles.memberCopy}>
          <View style={styles.nameRow}>
            <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
              {profile.username}
            </Text>
            {profile.verified ? (
              <Ionicons name="checkmark-circle" size={15} color="#3B82F6" />
            ) : null}
            <MembershipBadge type={profile.accountType} size="sm" iconOnly />
          </View>

          <View style={styles.metaRow}>
            {presence.online ? (
              <>
                <View style={styles.metaOnlineDot} />
                <Text style={styles.metaOnlineText} numberOfLines={1}>
                  Online
                </Text>
                <Text style={[styles.metaDot, { color: colors.mutedForeground }]}>·</Text>
              </>
            ) : null}
            <Text style={[styles.meta, { color: colors.mutedForeground }]} numberOfLines={1}>
              {location}
            </Text>
          </View>

          {topInterests.length > 0 ? (
            <View style={styles.chipRow}>
              {topInterests.map((interest) => (
                <View
                  key={interest}
                  style={[
                    styles.chip,
                    { backgroundColor: `${colors.primary}12`, borderColor: `${colors.primary}26` },
                  ]}
                >
                  <Text style={[styles.chipText, { color: colors.primary }]} numberOfLines={1}>
                    {interest}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        {/* Rapid 1-tap Connect / Pending Pill + Management Menu (...) */}
        <View style={styles.cardRightActions}>
          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              if (pending) onCancelPending();
              else onConnect();
            }}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={
              pending ? `Cancel pending request to ${profile.username}` : `Connect with ${profile.username}`
            }
            style={({ pressed }) => [
              styles.connectBtn,
              pending
                ? {
                    backgroundColor: colors.secondary,
                    borderColor: colors.border,
                  }
                : {
                    backgroundColor: colors.primary,
                    borderColor: colors.primary,
                  },
              { opacity: pressed ? 0.84 : 1 },
            ]}
          >
            <Ionicons
              name={pending ? "time-outline" : "heart-outline"}
              size={14}
              color={pending ? colors.mutedForeground : "#FFFFFF"}
            />
            <Text
              style={[
                styles.connectBtnText,
                { color: pending ? colors.mutedForeground : "#FFFFFF" },
              ]}
              numberOfLines={1}
            >
              {pending ? "Pending" : "Connect"}
            </Text>
          </Pressable>

          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              onOpenMenu();
            }}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`More options for ${profile.username}`}
            style={({ pressed }) => [
              styles.moreBtn,
              {
                backgroundColor: colors.secondary,
                borderColor: colors.border,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Ionicons name="ellipsis-horizontal" size={16} color={colors.mutedForeground} />
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 10,
    gap: 12,
  },
  headerCopy: { flex: 1, minWidth: 0 },
  headerTitle: {
    fontSize: 24,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.5,
  },
  headerSubtitle: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
    marginTop: 2,
  },
  headerIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  subtleShadow: {
    shadowColor: "#0F172A",
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  searchWrap: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 44,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    paddingVertical: 0,
  },
  scrollContent: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
  },
  connectedSection: {
    paddingTop: 4,
    paddingBottom: 14,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    marginBottom: 10,
    gap: 8,
  },
  sectionTitleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flexShrink: 1,
  },
  sectionTitle: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.1,
  },
  sectionCountPill: {
    minWidth: 22,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionCountText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  onlineSummaryPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(34, 197, 94, 0.14)",
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 999,
  },
  onlineSummaryDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#22C55E",
  },
  onlineSummaryText: {
    color: "#16A34A",
    fontSize: 10.5,
    fontFamily: "Inter_600SemiBold",
  },
  seeAllText: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  railRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingHorizontal: 16,
    gap: 8,
  },
  railItem: {
    alignItems: "center",
  },
  railRing: {
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  railInitials: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  railOnlineDot: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: "#22C55E",
    borderWidth: 2.5,
  },
  railName: {
    marginTop: 5,
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
  },
  emptyConnectedStrip: {
    marginHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  emptyStripIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyStripText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  segmentWrap: {
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
  segmentBar: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 999,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 6,
  },
  segmentLightShadow: {
    shadowColor: "#0F172A",
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  segmentLabel: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  requestBadge: {
    minWidth: 19,
    height: 19,
    borderRadius: 9.5,
    paddingHorizontal: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  requestBadgeText: {
    color: "#FFFFFF",
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  segmentBadge: {
    minWidth: 19,
    height: 19,
    borderRadius: 9.5,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
  },
  segmentBadgeText: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  bodyWrap: {
    paddingHorizontal: 16,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_500Medium",
  },
  list: {
    gap: 11,
  },
  personCard: {
    borderWidth: 1,
    borderRadius: 22,
    padding: 12,
  },
  cardLightShadow: {
    shadowColor: "#0F172A",
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  personRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  avatarRing: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#E5E7EB",
  },
  avatarFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitials: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  onlineDot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: "#22C55E",
    borderWidth: 2.5,
  },
  memberCopy: {
    flex: 1,
    minWidth: 0,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4.5,
  },
  name: {
    flexShrink: 1,
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  metaOnlineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#22C55E",
  },
  metaOnlineText: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
    color: "#16A34A",
  },
  metaDot: {
    fontSize: 11.5,
  },
  meta: {
    flexShrink: 1,
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 5,
    marginTop: 6,
  },
  chip: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingHorizontal: 7.5,
    paddingVertical: 2,
  },
  chipText: {
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
  },
  connectBtn: {
    height: 36,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 12,
  },
  connectBtnText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  cardRightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  moreBtn: {
    width: 34,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  noticeBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  noticeBannerText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  restoreHiddenBtn: {
    marginTop: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 11,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  restoreHiddenText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  menuSheetCard: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  menuHead: {
    paddingHorizontal: 6,
    paddingBottom: 10,
  },
  menuTitle: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
  },
  menuSub: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
    marginTop: 2,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 8,
    paddingVertical: 12,
    borderRadius: 14,
  },
  menuRowIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  menuRowText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  menuDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 6,
  },
  empty: {
    alignItems: "center",
    paddingVertical: 54,
    paddingHorizontal: 26,
  },
  emptyIcon: {
    width: 68,
    height: 68,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    fontSize: 17.5,
    fontFamily: "Inter_700Bold",
    marginTop: 15,
    textAlign: "center",
  },
  emptyBody: {
    fontSize: 13.5,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    marginTop: 6,
  },
  emptyCta: {
    marginTop: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 999,
  },
  emptyCtaText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  sheetOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  sheetCard: {
    width: "100%",
    maxWidth: 560,
    maxHeight: "78%",
    alignSelf: "center",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  sheetHandle: {
    alignSelf: "center",
    width: 38,
    height: 4,
    borderRadius: 2,
    marginBottom: 12,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  sheetTitleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sheetTitle: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
  },
  sheetCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetScroll: {
    flexGrow: 0,
  },
  sheetList: {
    gap: 9,
    paddingBottom: 12,
  },
  sheetMemberRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: 18,
    padding: 10,
    gap: 10,
  },
  sheetMemberLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  smallAvatarRing: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  smallAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#E5E7EB",
  },
  smallInitials: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  smallOnlineDot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#22C55E",
    borderWidth: 2,
  },
  sheetMemberActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  sheetMsgBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetDisconnectBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
