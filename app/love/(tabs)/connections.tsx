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
import { LoveVerifiedBadge } from "@/components/love/MembershipBadge";
import type { LoveProfile } from "@/constants/loveProfiles";
import { mainTabBarHeight } from "@/constants/tabLayout";
import { useFindLoveDemo } from "@/context/FindLoveDemoContext";
import { useLoveProfiles } from "@/context/LoveProfilesContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { presenceOf } from "@/utils/findLoveDiscovery";
import { countryName } from "@/utils/findLoveProfile";

type ConnectSubTab = "received" | "connected" | "sent";

function parseConnectTab(tab: string | undefined): ConnectSubTab | null {
  if (tab === "sent") return "sent";
  if (tab === "connected" || tab === "connections") return "connected";
  if (tab === "pending" || tab === "received" || tab === "requests") return "received";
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
 * Clean relationship hub with three focused tabs:
 * - Requests: incoming requests (matches the Connect tab badge)
 * - Connected: everyone you're connected with (message, inspect, or disconnect)
 * - Sent: pending outgoing requests (view note/reply or cancel)
 */
export default function LoveConnectionsScreen() {
  const { tab, at } = useLocalSearchParams<{ tab?: string; at?: string }>();
  const router = useRouter();
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { connections, receivedRequests, sentRequests } = useFindLoveDemo();
  const { error: profilesError, refreshProfiles, unconnect } = useLoveProfiles();

  const gridWidth = Math.min(width - 28, 732);
  const cellWidth = Math.floor((gridWidth - 10) / 2);

  const [activeTab, setActiveTab] = useState<ConnectSubTab>(() => {
    const fromParam = parseConnectTab(tab);
    if (fromParam) return fromParam;
    if (receivedRequests.length > 0) return "received";
    if (connections.length > 0) return "connected";
    return "received";
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query.trim().toLowerCase());
  const [refreshing, setRefreshing] = useState(false);
  const [menuProfile, setMenuProfile] = useState<LoveProfile | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<LoveProfile | null>(null);
  const [notice, setNotice] = useState<{
    text: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);

  const showNotice = useCallback(
    (text: string, action?: { label: string; onPress: () => void }) => {
      setNotice({ text, actionLabel: action?.label, onAction: action?.onPress });
      setTimeout(() => {
        setNotice((current) => (current?.text === text ? null : current));
      }, 3400);
    },
    [],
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

  const sortedConnections = useMemo(() => {
    const rank = (p: LoveProfile) => {
      const state = presenceOf(p);
      return state === "online" ? 2 : state === "recent" ? 1 : 0;
    };
    return [...connections].sort((a, b) => rank(b) - rank(a));
  }, [connections]);

  const filteredReceived = useMemo(
    () => receivedRequests.filter((p) => matchesQuery(p, deferredQuery)),
    [receivedRequests, deferredQuery],
  );
  const filteredConnected = useMemo(
    () => sortedConnections.filter((p) => matchesQuery(p, deferredQuery)),
    [sortedConnections, deferredQuery],
  );
  const filteredSent = useMemo(
    () => sentRequests.filter((p) => matchesQuery(p, deferredQuery)),
    [sentRequests, deferredQuery],
  );

  const segments = useMemo(
    () => [
      { id: "received" as const, label: "Requests" },
      { id: "connected" as const, label: "Connected" },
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

  const openHome = useCallback(() => {
    router.navigate("/love" as any);
  }, [router]);

  const openProfile = useCallback(
    (profile: LoveProfile) => {
      router.push({ pathname: "/love/[id]", params: { id: profile.id } } as any);
    },
    [router],
  );

  const openChat = useCallback(
    (profile: LoveProfile) => {
      router.push({ pathname: "/love/chat/[id]", params: { id: profile.id } } as any);
    },
    [router],
  );

  const copyUsername = useCallback(
    async (profile: LoveProfile) => {
      await Clipboard.setStringAsync(`@${profile.username}`);
      if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showNotice(`Copied @${profile.username}`);
    },
    [showNotice],
  );

  const handleConfirmDisconnect = useCallback(async () => {
    const target = disconnectTarget;
    setDisconnectTarget(null);
    if (!target) return;
    const removed = await unconnect(target.id);
    if (removed) {
      if (Platform.OS !== "web") void Haptics.selectionAsync();
      showNotice(`Disconnected from ${target.username}`, {
        label: "Home",
        onPress: openHome,
      });
    }
  }, [disconnectTarget, unconnect, showNotice, openHome]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <LoveAtmosphere />

      {/* Minimal Editorial Header */}
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Connect</Text>
        <Pressable
          onPress={toggleSearch}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={searchOpen ? "Close search" : "Search connections"}
          style={({ pressed }) => [
            styles.headerIconBtn,
            {
              backgroundColor: searchOpen
                ? colors.primary
                : "rgba(255, 255, 255, 0.06)",
              borderColor: searchOpen
                ? colors.primary
                : "rgba(255, 255, 255, 0.10)",
              opacity: pressed ? 0.78 : 1,
            },
          ]}
        >
          <Ionicons
            name={searchOpen ? "close" : "search-outline"}
            size={19}
            color="#FFFFFF"
          />
        </Pressable>
      </View>

      {/* Collapsible Search */}
      {searchOpen ? (
        <View style={styles.searchWrap}>
          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={17} color={colors.mutedForeground} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search name, area, or interest"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.searchInput, { color: colors.foreground }]}
              autoFocus
              returnKeyType="search"
            />
            {query ? (
              <Pressable onPress={() => setQuery("")} hitSlop={8} accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={17} color={colors.mutedForeground} />
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Open-Canvas Underline Tab Bar: Requests · Connected · Sent */}
      <View style={styles.tabBarWrap}>
        <View accessibilityRole="tablist" style={styles.tabBar}>
          {segments.map((item) => {
            const selected = activeTab === item.id;
            const requestCount = item.id === "received" ? receivedRequests.length : 0;
            const mutedCount =
              item.id === "connected"
                ? connections.length
                : item.id === "sent"
                  ? sentRequests.length
                  : 0;
            return (
              <Pressable
                key={item.id}
                onPress={() => selectTab(item.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                style={styles.tabItem}
              >
                <View style={styles.tabLabelRow}>
                  <Text
                    style={[
                      styles.tabLabel,
                      {
                        color: selected ? "#FFFFFF" : "rgba(255, 255, 255, 0.48)",
                        fontFamily: selected ? "Inter_700Bold" : "Inter_500Medium",
                      },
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
                  ) : mutedCount > 0 ? (
                    <View
                      style={[
                        styles.mutedBadge,
                        selected && styles.mutedBadgeActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.mutedBadgeText,
                          selected && styles.mutedBadgeTextActive,
                        ]}
                      >
                        {mutedCount > 99 ? "99+" : mutedCount}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <View
                  style={[
                    styles.tabIndicator,
                    selected && { backgroundColor: colors.primary },
                  ]}
                />
              </Pressable>
            );
          })}
        </View>
      </View>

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
          { paddingBottom: mainTabBarHeight(insets.bottom) + 24 },
        ]}
      >
        <View style={styles.bodyWrap}>
          {profilesError && activeTab === "connected" ? (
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

          {notice ? (
            <View style={styles.noticeBanner}>
              <Ionicons name="checkmark-circle" size={15} color={colors.primary} />
              <Text style={[styles.noticeBannerText, { color: colors.foreground }]}>
                {notice.text}
              </Text>
              {notice.actionLabel && notice.onAction ? (
                <Pressable
                  onPress={() => {
                    const run = notice.onAction;
                    setNotice(null);
                    run?.();
                  }}
                  hitSlop={8}
                  accessibilityRole="button"
                >
                  <Text style={[styles.noticeActionText, { color: colors.primary }]}>
                    {notice.actionLabel}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {activeTab === "received" ? (
            <ConnectionRequestList
              received={filteredReceived}
              sent={filteredSent}
              mode="received"
              onExplore={deferredQuery ? undefined : openHome}
              onAccepted={(profile) =>
                showNotice(`Connected with ${profile.username}`, {
                  label: "Message",
                  onPress: () => openChat(profile),
                })
              }
              onDeclined={(profile) => showNotice(`Declined ${profile.username}`)}
            />
          ) : null}

          {activeTab === "connected" ? (
            filteredConnected.length > 0 ? (
              <View style={styles.connectedGrid}>
                {filteredConnected.map((profile) => (
                  <ConnectedGridCard
                    key={profile.id}
                    profile={profile}
                    cardWidth={cellWidth}
                    onOpenChat={() => openChat(profile)}
                    onOpenProfile={() => openProfile(profile)}
                    onOpenMenu={() => setMenuProfile(profile)}
                  />
                ))}
              </View>
            ) : deferredQuery ? (
              <View style={styles.empty}>
                <Ionicons name="search-outline" size={30} color="rgba(255,255,255,0.34)" />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  No connections match “{query.trim()}”
                </Text>
                <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>
                  Try another name, neighbourhood, or interest.
                </Text>
              </View>
            ) : (
              <View style={styles.empty}>
                <Ionicons name="people-outline" size={32} color="rgba(255,255,255,0.34)" />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  No connections yet
                </Text>
                <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>
                  People you connect with on Home will appear here.
                </Text>
                <Pressable
                  onPress={openHome}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.emptyCta,
                    { backgroundColor: colors.primary, opacity: pressed ? 0.86 : 1 },
                  ]}
                >
                  <Text style={styles.emptyCtaText}>Explore Home</Text>
                </Pressable>
              </View>
            )
          ) : null}

          {activeTab === "sent" ? (
            <ConnectionRequestList
              received={filteredReceived}
              sent={filteredSent}
              mode="sent"
              onExplore={deferredQuery ? undefined : openHome}
              onCancelled={(profile) =>
                showNotice(`Cancelled request to ${profile.username}`, {
                  label: "Home",
                  onPress: openHome,
                })
              }
            />
          ) : null}
        </View>
      </ScrollView>

      {/* Connected Member Options Sheet */}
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
                    openChat(target);
                  }}
                  style={({ pressed }) => [styles.menuRow, { opacity: pressed ? 0.65 : 1 }]}
                >
                  <Ionicons name="chatbubble-ellipses-outline" size={20} color="#FFFFFF" />
                  <Text style={[styles.menuRowText, { color: colors.foreground }]}>
                    Message
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    const target = menuProfile;
                    setMenuProfile(null);
                    openProfile(target);
                  }}
                  style={({ pressed }) => [
                    styles.menuRow,
                    styles.menuRowHairline,
                    { opacity: pressed ? 0.65 : 1 },
                  ]}
                >
                  <Ionicons name="person-outline" size={20} color="#FFFFFF" />
                  <Text style={[styles.menuRowText, { color: colors.foreground }]}>
                    View full profile
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    const target = menuProfile;
                    setMenuProfile(null);
                    void copyUsername(target);
                  }}
                  style={({ pressed }) => [
                    styles.menuRow,
                    styles.menuRowHairline,
                    { opacity: pressed ? 0.65 : 1 },
                  ]}
                >
                  <Ionicons name="copy-outline" size={20} color="rgba(255,255,255,0.72)" />
                  <Text style={[styles.menuRowText, { color: colors.foreground }]}>
                    Copy username
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    const target = menuProfile;
                    setMenuProfile(null);
                    setDisconnectTarget(target);
                  }}
                  style={({ pressed }) => [
                    styles.menuRow,
                    styles.menuRowHairline,
                    { opacity: pressed ? 0.65 : 1 },
                  ]}
                >
                  <Ionicons name="person-remove-outline" size={20} color={colors.destructive} />
                  <Text style={[styles.menuRowText, { color: colors.destructive }]}>
                    Disconnect
                  </Text>
                </Pressable>
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>

      <ChatConfirmDialog
        visible={!!disconnectTarget}
        title={disconnectTarget ? `Disconnect from ${disconnectTarget.username}?` : "Disconnect?"}
        description={
          disconnectTarget
            ? `You and ${disconnectTarget.username} will no longer be connected on FindLove. You can reconnect anytime from Home.`
            : ""
        }
        confirmLabel="Disconnect"
        destructive
        onConfirm={() => void handleConfirmDisconnect()}
        onClose={() => setDisconnectTarget(null)}
      />
    </View>
  );
}

function ConnectedGridCard({
  profile,
  cardWidth,
  onOpenChat,
  onOpenProfile,
  onOpenMenu,
}: {
  profile: LoveProfile;
  cardWidth: number;
  onOpenChat: () => void;
  onOpenProfile: () => void;
  onOpenMenu: () => void;
}) {
  const colors = useColors();
  const [failed, setFailed] = useState(false);
  const presence = formatPresenceLabel(profile);
  const avatarUri = profile.imageUrl?.trim() || profile.backgroundImageUrl?.trim() || "";
  const isPrivate = profile.accountType === "private";
  const bio = profile.bio?.trim() || profile.occupation?.trim() || "";

  return (
    <View style={[styles.miniCard, { width: cardWidth }]}>
      <Pressable
        onPress={onOpenMenu}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`More options for ${profile.username}`}
        style={({ pressed }) => [
          styles.miniMoreBtn,
          { opacity: pressed ? 0.65 : 1 },
        ]}
      >
        <Ionicons name="ellipsis-horizontal" size={14} color="rgba(255, 255, 255, 0.56)" />
      </Pressable>

      <Pressable
        onPress={onOpenProfile}
        onLongPress={onOpenMenu}
        accessibilityRole="button"
        accessibilityLabel={`View ${profile.username}'s profile`}
        style={styles.miniProfileHit}
      >
        <View
          style={[
            styles.miniAvatarRing,
            {
              borderColor: presence.online
                ? "#22C55E"
                : isPrivate
                  ? "rgba(245, 184, 46, 0.55)"
                  : "rgba(255, 255, 255, 0.14)",
            },
          ]}
        >
          {avatarUri && !failed ? (
            <Image
              source={{ uri: avatarUri }}
              style={styles.miniAvatar}
              onError={() => setFailed(true)}
            />
          ) : (
            <View style={[styles.miniAvatar, styles.avatarFallback]}>
              <Text style={[styles.miniInitials, { color: colors.primary }]}>
                {profile.username.slice(0, 2).toUpperCase()}
              </Text>
            </View>
          )}
          {presence.online ? <View style={styles.miniOnlineDot} /> : null}
        </View>

        <View style={styles.memberNameRow}>
          <Text style={styles.miniName} numberOfLines={1}>
            {profile.username}
          </Text>
          {profile.verified ? (
            <LoveVerifiedBadge type={profile.accountType} size="sm" />
          ) : null}
        </View>

        <Text style={styles.miniBio} numberOfLines={2}>
          {bio || " "}
        </Text>
      </Pressable>

      <Pressable
        onPress={onOpenChat}
        accessibilityRole="button"
        accessibilityLabel={`Message ${profile.username}`}
        style={({ pressed }) => [
          styles.gridMessagePill,
          {
            backgroundColor: `${colors.primary}18`,
            borderColor: `${colors.primary}34`,
            opacity: pressed ? 0.8 : 1,
          },
        ]}
      >
        <Ionicons name="chatbubble-ellipses-outline" size={13} color={colors.primary} />
        <Text style={[styles.gridMessageText, { color: colors.primary }]} numberOfLines={1}>
          Message
        </Text>
      </Pressable>
    </View>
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
    paddingBottom: 6,
    gap: 12,
  },
  headerTitle: {
    fontSize: 26,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.6,
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  searchWrap: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 42,
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderColor: "rgba(255, 255, 255, 0.10)",
    paddingHorizontal: 14,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    paddingVertical: 0,
  },
  tabBarWrap: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.08)",
    paddingHorizontal: 16,
  },
  tabBar: {
    flexDirection: "row",
    alignItems: "center",
  },
  tabItem: {
    flex: 1,
    alignItems: "center",
    paddingTop: 6,
  },
  tabLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    height: 22,
    gap: 6,
    marginBottom: 8,
  },
  tabLabel: {
    fontSize: 14,
    letterSpacing: -0.1,
  },
  requestBadge: {
    minWidth: 19,
    height: 19,
    borderRadius: 9.5,
    paddingHorizontal: 5.5,
    alignItems: "center",
    justifyContent: "center",
  },
  requestBadgeText: {
    color: "#FFFFFF",
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
    lineHeight: 13,
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  mutedBadge: {
    minWidth: 19,
    height: 19,
    borderRadius: 9.5,
    paddingHorizontal: 5.5,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  mutedBadgeActive: {
    backgroundColor: "rgba(255, 255, 255, 0.16)",
  },
  mutedBadgeText: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 10.5,
    fontFamily: "Inter_600SemiBold",
    lineHeight: 13,
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  mutedBadgeTextActive: {
    color: "#FFFFFF",
  },
  tabIndicator: {
    width: 36,
    height: 2.5,
    borderRadius: 1.5,
    backgroundColor: "transparent",
  },
  scrollContent: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
  },
  bodyWrap: {
    paddingHorizontal: 14,
    paddingTop: 14,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 12,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_500Medium",
  },
  noticeBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 12,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  noticeBannerText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  noticeActionText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  connectedGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  miniCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.10)",
    borderRadius: 16,
    backgroundColor: "#12131B",
    paddingHorizontal: 10,
    paddingTop: 12,
    paddingBottom: 10,
    alignItems: "center",
    gap: 10,
    position: "relative",
  },
  miniMoreBtn: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 2,
  },
  miniProfileHit: {
    width: "100%",
    alignItems: "center",
    gap: 7,
  },
  miniAvatarRing: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 1.5,
    padding: 2,
    backgroundColor: "#07070B",
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  miniAvatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#161722",
  },
  avatarFallback: {
    backgroundColor: "#171824",
    alignItems: "center",
    justifyContent: "center",
  },
  miniInitials: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  miniOnlineDot: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#22C55E",
    borderWidth: 2,
    borderColor: "#12131B",
  },
  memberNameRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    maxWidth: "100%",
    paddingHorizontal: 2,
  },
  miniName: {
    flexShrink: 1,
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  miniBio: {
    width: "100%",
    minHeight: 30,
    color: "rgba(255, 255, 255, 0.58)",
    fontSize: 11.5,
    lineHeight: 15,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    paddingHorizontal: 2,
  },
  gridMessagePill: {
    width: "100%",
    height: 32,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 10,
  },
  gridMessageText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  empty: {
    alignItems: "center",
    paddingVertical: 64,
    paddingHorizontal: 28,
  },
  emptyTitle: {
    fontSize: 16.5,
    fontFamily: "Inter_700Bold",
    marginTop: 12,
    textAlign: "center",
    letterSpacing: -0.2,
  },
  emptyBody: {
    fontSize: 13.5,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    marginTop: 5,
  },
  emptyCta: {
    marginTop: 18,
    paddingHorizontal: 20,
    height: 40,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyCtaText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  sheetOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.48)",
  },
  sheetHandle: {
    alignSelf: "center",
    width: 38,
    height: 4,
    borderRadius: 2,
    marginBottom: 12,
  },
  menuSheetCard: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: 0,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  menuHead: {
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.08)",
  },
  menuTitle: {
    fontSize: 16.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  menuSub: {
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    minHeight: 50,
    paddingVertical: 4,
  },
  menuRowHairline: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.07)",
  },
  menuRowText: {
    fontSize: 15,
    fontFamily: "Inter_500Medium",
  },
});
