import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "@/utils/haptics";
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
import { LoveAtmosphere } from "@/components/love/LoveAtmosphere";
import { LoveSwipeDeck } from "@/components/love/LoveSwipeDeck";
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
  // Endless queue state: passed cards rotate smoothly to the back of the deck; Undo brings them right back.
  const [deckOrder, setDeckOrder] = useState<string[]>([]);
  const [passHistory, setPassHistory] = useState<string[]>([]);
  const [undoToken, setUndoToken] = useState(0);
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
    (profile: LoveProfile, { silent = false }: { silent?: boolean } = {}) => {
      if (!silent && Platform.OS !== "web") void Haptics.selectionAsync();
      setHiddenIds((prev) => {
        const next: Record<string, true> = { ...prev, [profile.id]: true };
        void AsyncStorage.setItem(hiddenStorageKey, JSON.stringify(Object.keys(next))).catch(() => {});
        return next;
      });
      setDeckOrder((prev) => prev.filter((id) => id !== profile.id));
      setPassHistory((prev) => prev.filter((id) => id !== profile.id));
      if (!silent) showNotice(`Hidden ${profile.username} from suggestions`);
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

  // Ranked base pool of members available to connect with.
  const basePeopleToConnect = useMemo(() => {
    const rank = (p: LoveProfile) => {
      const presence = presenceOf(p);
      const presenceScore = presence === "online" ? 2 : presence === "recent" ? 1 : 0;
      return presenceScore * 2 + (p.verified ? 1 : 0);
    };
    return profiles
      .filter((p) => {
        if (hiddenIds[p.id]) return false;
        return getConnectionStatus(p.id) === "none";
      })
      .sort((a, b) => rank(b) - rank(a));
  }, [profiles, getConnectionStatus, hiddenIds]);

  // Keep the endless deck order synced when new profiles arrive or connect statuses change.
  useEffect(() => {
    const validIds = basePeopleToConnect.map((p) => p.id);
    const validSet = new Set(validIds);
    setDeckOrder((prev) => {
      const kept = prev.filter((id) => validSet.has(id));
      const keptSet = new Set(kept);
      const additions = validIds.filter((id) => !keptSet.has(id));
      if (kept.length === prev.length && additions.length === 0) return prev;
      return [...kept, ...additions];
    });
  }, [basePeopleToConnect]);

  // Endless rotated deck profiles
  const peopleToConnect = useMemo(() => {
    if (deckOrder.length === 0) return basePeopleToConnect;
    const byId = new Map(basePeopleToConnect.map((p) => [p.id, p]));
    const ordered: LoveProfile[] = [];
    for (const id of deckOrder) {
      const p = byId.get(id);
      if (p) ordered.push(p);
    }
    return ordered.length > 0 ? ordered : basePeopleToConnect;
  }, [basePeopleToConnect, deckOrder]);

  // Swipe left rotates the top card smoothly to the back of the endless deck.
  const handlePassCard = useCallback((profile: LoveProfile) => {
    setPassHistory((prev) => [profile.id, ...prev.filter((id) => id !== profile.id)].slice(0, 40));
    setDeckOrder((prev) => {
      const base = prev.length > 0 ? prev : basePeopleToConnect.map((p) => p.id);
      const rest = base.filter((id) => id !== profile.id);
      return [...rest, profile.id];
    });
  }, [basePeopleToConnect]);

  // Undo flies the previously passed card smoothly back to the top of the stack.
  const handleUndoPass = useCallback(() => {
    setPassHistory((prev) => {
      if (prev.length === 0) return prev;
      const [restoredId, ...restHistory] = prev;
      setDeckOrder((order) => {
        const base = order.length > 0 ? order : basePeopleToConnect.map((p) => p.id);
        return [restoredId, ...base.filter((id) => id !== restoredId)];
      });
      setUndoToken((n) => n + 1);
      return restHistory;
    });
  }, [basePeopleToConnect]);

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
  const containerWidth = Math.min(width, 760);
  const railSlotWidth = Math.floor((containerWidth - 32 - 8 * 4) / 5);
  const railRingSize = Math.min(54, Math.max(46, railSlotWidth - 6));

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
      <LoveAtmosphere />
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
                        {requestCount > 9 ? "9+" : requestCount}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Main Content Area */}
        <View style={activeTab === "connect" ? styles.connectBodyWrap : styles.bodyWrap}>
          {activeTab === "connect" && profilesError ? (
            <View
              style={[
                styles.errorBanner,
                styles.connectInlineBanner,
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
                styles.connectInlineBanner,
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
              <View style={styles.deckSection}>
                <LoveSwipeDeck
                  profiles={filteredToConnect}
                  canUndo={passHistory.length > 0}
                  undoToken={undoToken}
                  onConnect={(profile) => handleQuickConnect(profile)}
                  onPass={handlePassCard}
                  onUndo={handleUndoPass}
                  onMessage={(profile) => openMessage(profile.id)}
                  onOpenProfile={(profile) => openProfile(profile)}
                  onOpenMenu={(profile) => setMenuProfile(profile)}
                  onRunningLow={() => void refreshProfiles()}
                />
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
                      <Ionicons name="person-add-outline" size={18} color={colors.primary} />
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
            void cancelRequest(target.profile.id);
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
  connectBodyWrap: {
    paddingHorizontal: 0,
  },
  connectInlineBanner: {
    marginHorizontal: 16,
  },
  deckSection: {
    width: "100%",
  },
  swipeCard: {
    borderRadius: 28,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
    overflow: "hidden",
    backgroundColor: "#12131B",
    shadowColor: "#000000",
    shadowOpacity: 0.44,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  swipeCardImage: {
    width: "100%",
    height: "100%",
  },
  swipeInitials: {
    fontSize: 56,
    fontFamily: "Inter_700Bold",
  },
  swipeTopScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 92,
  },
  swipeBottomScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: "62%",
  },
  swipeTopRow: {
    position: "absolute",
    top: 14,
    left: 14,
    right: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  swipeGlassPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(15, 16, 24, 0.54)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.24)",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    overflow: "hidden",
    maxWidth: "70%",
  },
  swipeOnlineDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: "#22C55E",
  },
  swipeGlassPillText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  swipeTopRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  swipeMoreBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(15, 16, 24, 0.56)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.24)",
    alignItems: "center",
    justifyContent: "center",
  },
  swipeBottomContent: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 16,
    gap: 6,
  },
  swipeLocationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  swipeLocationText: {
    flexShrink: 1,
    color: "rgba(255, 255, 255, 0.84)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  swipeNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  swipeName: {
    flexShrink: 1,
    color: "#FFFFFF",
    fontSize: 25,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.5,
  },
  swipeVerifiedDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  swipeSummary: {
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 13,
    lineHeight: 18.5,
    fontFamily: "Inter_400Regular",
  },
  swipeChipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 2,
  },
  swipeChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
  },
  swipeChipText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  swipeActionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 8,
  },
  swipeCircleAction: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  swipeSkipBtn: {
    backgroundColor: "rgba(255, 255, 255, 0.10)",
    borderColor: "rgba(255, 255, 255, 0.18)",
  },
  swipeMessageBtn: {
    backgroundColor: "rgba(255, 31, 107, 0.16)",
    borderColor: "rgba(255, 31, 107, 0.36)",
  },
  swipeConnectPill: {
    flex: 1,
    height: 46,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 16,
  },
  swipePendingPill: {
    backgroundColor: "rgba(255, 255, 255, 0.10)",
    borderWidth: 1,
    borderColor: "rgba(255, 31, 107, 0.34)",
  },
  swipeConnectText: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  deckFooter: {
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 10,
    gap: 7,
  },
  deckIndicatorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  deckDots: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  deckDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  deckDotActive: {
    width: 18,
    borderRadius: 3,
  },
  deckCounterText: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  deckHintText: {
    color: "rgba(255, 255, 255, 0.42)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    textAlign: "center",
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
