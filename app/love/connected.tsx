import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "@/utils/haptics";
import { useRouter } from "expo-router";
import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  FlatList,
  Image,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { FilterChoiceSheet, type FilterOption } from "@/components/love/DiscoveryFilters";
import { LoveAtmosphere } from "@/components/love/LoveAtmosphere";
import { LoveVerifiedBadge, MembershipBadge } from "@/components/love/MembershipBadge";
import type { LoveProfile } from "@/constants/loveProfiles";
import { useFindLoveDemo } from "@/context/FindLoveDemoContext";
import { useLoveProfilesState } from "@/context/LoveProfilesContext";
import { useTheme } from "@/context/ThemeContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { hapticRefreshDone, hapticRefreshStart } from "@/utils/haptics";
import { presenceOf } from "@/utils/findLoveDiscovery";
import { countryName } from "@/utils/findLoveProfile";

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

/** Full-page Recent connections directory with search and multi-facet filters. */
export default function ConnectedDirectoryScreen() {
  const router = useRouter();
  const colors = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const insets = useAppSafeAreaInsets();
  const { connections } = useFindLoveDemo();
  const { error: profilesError, refreshProfiles, unconnect } = useLoveProfilesState();

  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query.trim().toLowerCase());
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [recentOnly, setRecentOnly] = useState(false);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [selectedArea, setSelectedArea] = useState<string | undefined>();
  const [selectedInterest, setSelectedInterest] = useState<string | undefined>();
  const [activeSheet, setActiveSheet] = useState<"area" | "interest" | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [disconnectTarget, setDisconnectTarget] = useState<LoveProfile | null>(null);

  useEffect(() => {
    void refreshProfiles();
  }, [refreshProfiles]);

  const onRefresh = useCallback(async () => {
    hapticRefreshStart();
    setRefreshing(true);
    let succeeded = false;
    try {
      await refreshProfiles();
      succeeded = true;
    } finally {
      setRefreshing(false);
      if (succeeded) hapticRefreshDone();
    }
  }, [refreshProfiles]);

  const areaOptions = useMemo<FilterOption[]>(() => {
    const seen = new Set<string>();
    for (const p of connections) {
      const area = (p.neighborhood || p.city || "").trim();
      if (area) seen.add(area);
    }
    return [...seen]
      .sort((a, b) => a.localeCompare(b))
      .map((area) => ({ value: area, label: area }));
  }, [connections]);

  const interestOptions = useMemo<FilterOption[]>(() => {
    const seen = new Set<string>();
    for (const p of connections) {
      for (const item of p.interests) {
        const clean = item.trim();
        if (clean) seen.add(clean);
      }
    }
    return [...seen]
      .sort((a, b) => a.localeCompare(b))
      .map((item) => ({ value: item, label: item }));
  }, [connections]);

  const hasFilters = Boolean(
    onlineOnly || recentOnly || verifiedOnly || selectedArea || selectedInterest || query.trim(),
  );

  const clearFilters = () => {
    if (Platform.OS !== "web") void Haptics.selectionAsync();
    setQuery("");
    setOnlineOnly(false);
    setRecentOnly(false);
    setVerifiedOnly(false);
    setSelectedArea(undefined);
    setSelectedInterest(undefined);
  };

  const filteredConnections = useMemo(() => {
    const rank = (p: LoveProfile) => {
      const state = presenceOf(p);
      return state === "online" ? 2 : state === "recent" ? 1 : 0;
    };

    return connections
      .filter((p) => {
        const state = presenceOf(p);
        if (onlineOnly && state !== "online") return false;
        if (recentOnly && state !== "online" && state !== "recent") return false;
        if (verifiedOnly && !p.verified) return false;
        if (selectedArea) {
          const area = (p.neighborhood || p.city || "").trim().toLowerCase();
          if (area !== selectedArea.toLowerCase()) return false;
        }
        if (selectedInterest) {
          const needle = selectedInterest.toLowerCase();
          if (!p.interests.some((i) => i.trim().toLowerCase() === needle)) return false;
        }
        if (deferredQuery) {
          const hay = [
            p.username,
            p.name,
            p.neighborhood,
            p.city,
            p.country ? countryName(p.country) : "",
            ...p.interests,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          if (!hay.includes(deferredQuery)) return false;
        }
        return true;
      })
      .sort((a, b) => rank(b) - rank(a));
  }, [
    connections,
    onlineOnly,
    recentOnly,
    verifiedOnly,
    selectedArea,
    selectedInterest,
    deferredQuery,
  ]);

  const toggle = (setter: React.Dispatch<React.SetStateAction<boolean>>) => {
    if (Platform.OS !== "web") void Haptics.selectionAsync();
    setter((prev) => !prev);
  };

  const renderItem = useCallback(
    ({ item }: { item: LoveProfile }) => (
      <ConnectedRowCard
        profile={item}
        isDark={isDark}
        onOpenProfile={() =>
          router.push({ pathname: "/love/[id]", params: { id: item.id } } as any)
        }
        onMessage={() =>
          router.push({ pathname: "/love/chat/[id]", params: { id: item.id } } as any)
        }
        onDisconnect={() => setDisconnectTarget(item)}
      />
    ),
    [isDark, router],
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <LoveAtmosphere />
      {/* Sticky Top Header */}
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + 8,
            backgroundColor: "transparent",
            borderBottomColor: colors.border,
          },
        ]}
      >
        <View style={styles.headerInner}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            style={({ pressed }) => [
              styles.iconBtn,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                opacity: pressed ? 0.8 : 1,
              },
              !isDark && styles.subtleShadow,
            ]}
          >
            <Ionicons name="chevron-back" size={21} color={colors.foreground} />
          </Pressable>

          <View style={styles.pillHost}>
            <View style={styles.titlePill}>
              {Platform.OS === "ios" ? (
                <BlurView tint="systemChromeMaterialDark" intensity={72} style={StyleSheet.absoluteFill} pointerEvents="none" />
              ) : null}
              <LinearGradient
                colors={["rgba(255, 255, 255, 0.14)", "rgba(255, 255, 255, 0.03)", "rgba(255, 255, 255, 0)"]}
                locations={[0, 0.45, 1]}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.sheen}
                pointerEvents="none"
              />
              <Text style={styles.headerTitle} numberOfLines={1}>
                Recent connections
              </Text>
            </View>
          </View>

          <Pressable
            onPress={() => {
              if (Platform.OS !== "web") void Haptics.selectionAsync();
              if (searchOpen) setQuery("");
              setSearchOpen((prev) => !prev);
            }}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={searchOpen ? "Close search" : "Search connections"}
            style={({ pressed }) => [
              styles.iconBtn,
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
              size={19}
              color={searchOpen ? "#FFFFFF" : colors.foreground}
            />
          </Pressable>
        </View>

        {/* Collapsible Search Input */}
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

        {/* Filter Chips Bar */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {hasFilters ? (
            <FilterChip
              label="Clear"
              icon="close-circle-outline"
              active={false}
              tone="clear"
              onPress={clearFilters}
            />
          ) : (
            <FilterChip label="All" active onPress={clearFilters} />
          )}

          <FilterChip
            label="Online"
            dotColor="#22C55E"
            active={onlineOnly}
            onPress={() => {
              if (!onlineOnly) setRecentOnly(false);
              toggle(setOnlineOnly);
            }}
          />

          <FilterChip
            label="Recent"
            icon="time-outline"
            active={recentOnly}
            onPress={() => {
              if (!recentOnly) setOnlineOnly(false);
              toggle(setRecentOnly);
            }}
          />

          {areaOptions.length > 0 ? (
            <FilterChip
              label={selectedArea ?? "Area"}
              icon="location-outline"
              active={!!selectedArea}
              hasMenu
              onPress={() => setActiveSheet("area")}
              onClear={selectedArea ? () => setSelectedArea(undefined) : undefined}
            />
          ) : null}

          {interestOptions.length > 0 ? (
            <FilterChip
              label={selectedInterest ?? "Interests"}
              icon="pricetag-outline"
              active={!!selectedInterest}
              hasMenu
              onPress={() => setActiveSheet("interest")}
              onClear={selectedInterest ? () => setSelectedInterest(undefined) : undefined}
            />
          ) : null}

          <FilterChip
            label="Verified"
            icon="checkmark-circle-outline"
            active={verifiedOnly}
            onPress={() => toggle(setVerifiedOnly)}
          />
        </ScrollView>
      </View>

      {/* Full-Page Virtualized List */}
      <FlatList
        data={filteredConnections}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={colors.primary}
            colors={[colors.primary]}
            progressBackgroundColor="#121218"
          />
        }
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Math.max(insets.bottom, 18) + 20 },
        ]}
        ListHeaderComponent={
          profilesError ? (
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
          ) : undefined
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <View style={[styles.emptyIcon, { backgroundColor: `${colors.primary}14` }]}>
              <Ionicons
                name={hasFilters ? "options-outline" : "people-outline"}
                size={30}
                color={colors.primary}
              />
            </View>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              {hasFilters ? "No matching connections" : "No connections yet"}
            </Text>
            <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>
              {hasFilters
                ? "Try clearing or adjusting your filters to see more of your connections."
                : "People you connect with on FindLove will appear here."}
            </Text>
            {hasFilters ? (
              <Pressable
                onPress={clearFilters}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.emptyCta,
                  { backgroundColor: colors.primary, opacity: pressed ? 0.86 : 1 },
                ]}
              >
                <Text style={styles.emptyCtaText}>Reset filters</Text>
              </Pressable>
            ) : null}
          </View>
        }
      />

      {/* Area & Interests Picker Sheets */}
      <FilterChoiceSheet
        visible={activeSheet === "area"}
        title="Area"
        anyLabel="All areas"
        placeholder="Search area or city..."
        options={areaOptions}
        selected={selectedArea}
        onSelect={(val) => setSelectedArea(val)}
        onClose={() => setActiveSheet(null)}
      />

      <FilterChoiceSheet
        visible={activeSheet === "interest"}
        title="Interests"
        anyLabel="All interests"
        placeholder="Search interests..."
        options={interestOptions}
        selected={selectedInterest}
        onSelect={(val) => setSelectedInterest(val)}
        onClose={() => setActiveSheet(null)}
      />

      <ChatConfirmDialog
        visible={!!disconnectTarget}
        title={disconnectTarget ? `Disconnect from ${disconnectTarget.username}?` : "Disconnect?"}
        description={
          disconnectTarget
            ? `You and ${disconnectTarget.username} will no longer be connected on FindLove. You can connect again later.`
            : ""
        }
        confirmLabel="Disconnect"
        destructive
        onConfirm={() => {
          const target = disconnectTarget;
          setDisconnectTarget(null);
          if (target) void unconnect(target.id);
        }}
        onClose={() => setDisconnectTarget(null)}
      />
    </View>
  );
}

function FilterChip({
  label,
  icon,
  dotColor,
  active,
  hasMenu,
  tone,
  onPress,
  onClear,
}: {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  dotColor?: string;
  active: boolean;
  hasMenu?: boolean;
  tone?: "clear";
  onPress: () => void;
  onClear?: () => void;
}) {
  const colors = useColors();
  const isClear = tone === "clear";
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={({ pressed }) => [
        styles.filterChip,
        {
          backgroundColor: active
            ? colors.primary
            : isClear
              ? `${colors.primary}14`
              : colors.card,
          borderColor: active
            ? colors.primary
            : isClear
              ? `${colors.primary}30`
              : colors.border,
          opacity: pressed ? 0.82 : 1,
        },
      ]}
    >
      {dotColor ? (
        <View
          style={[
            styles.chipDot,
            { backgroundColor: active ? "#FFFFFF" : dotColor },
          ]}
        />
      ) : icon ? (
        <Ionicons
          name={icon}
          size={13.5}
          color={active ? "#FFFFFF" : isClear ? colors.primary : colors.mutedForeground}
        />
      ) : null}
      <Text
        style={[
          styles.filterChipText,
          { color: active ? "#FFFFFF" : isClear ? colors.primary : colors.foreground },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
      {onClear ? (
        <Pressable
          onPress={(e) => {
            e.stopPropagation();
            onClear();
          }}
          hitSlop={6}
          accessibilityLabel={`Clear ${label}`}
        >
          <Ionicons name="close-circle" size={14} color="#FFFFFF" />
        </Pressable>
      ) : hasMenu ? (
        <Ionicons
          name="chevron-down"
          size={13}
          color={active ? "#FFFFFF" : colors.mutedForeground}
        />
      ) : null}
    </Pressable>
  );
}

function ConnectedRowCard({
  profile,
  isDark,
  onOpenProfile,
  onMessage,
  onDisconnect,
}: {
  profile: LoveProfile;
  isDark: boolean;
  onOpenProfile: () => void;
  onMessage: () => void;
  onDisconnect: () => void;
}) {
  const colors = useColors();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const presence = formatPresenceLabel(profile);
  const location = formatLocation(profile);
  const topInterests = profile.interests.slice(0, 2);

  return (
    <Pressable
      onPress={onOpenProfile}
      accessibilityRole={Platform.OS === "web" ? undefined : "button"}
      accessibilityLabel={`View ${profile.username}'s profile`}
      style={({ pressed }) => [
        styles.memberCard,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          transform: [{ scale: pressed ? 0.99 : 1 }],
        },
        !isDark && styles.cardLightShadow,
      ]}
    >
      <View style={styles.memberRow}>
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
              <LoveVerifiedBadge type={profile.accountType} size="sm" />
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

        <View style={styles.rowActions}>
          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              onMessage();
            }}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={`Message ${profile.username}`}
            style={({ pressed }) => [
              styles.messageCircle,
              { backgroundColor: colors.primary, opacity: pressed ? 0.84 : 1 },
            ]}
          >
            <Ionicons name="chatbubble-ellipses" size={17} color="#FFFFFF" />
          </Pressable>

          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              onDisconnect();
            }}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={`Disconnect from ${profile.username}`}
            style={({ pressed }) => [
              styles.disconnectCircle,
              {
                backgroundColor: "rgba(255, 31, 107, 0.12)",
                borderColor: "rgba(255, 31, 107, 0.28)",
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Ionicons name="person-remove-outline" size={16} color={colors.accent} />
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    paddingBottom: 10,
  },
  headerInner: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    gap: 10,
  },
  pillHost: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
  },
  titlePill: {
    maxWidth: "100%",
    height: 38,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
    backgroundColor: Platform.OS === "ios" ? "rgba(28, 30, 42, 0.52)" : "rgba(24, 26, 36, 0.88)",
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOpacity: 0.34,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  sheen: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 22,
  },
  headerTitle: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
    textAlign: "center",
  },
  iconBtn: {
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
    paddingTop: 10,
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
  filterRow: {
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 8,
    alignItems: "center",
  },
  filterChip: {
    height: 34,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  chipDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  filterChipText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  listContent: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingTop: 14,
    gap: 11,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 4,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_500Medium",
  },
  memberCard: {
    borderWidth: 1,
    borderRadius: 22,
    padding: 13,
  },
  cardLightShadow: {
    shadowColor: "#0F172A",
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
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
    gap: 5,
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
    marginTop: 2.5,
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
  rowActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  messageCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  disconnectCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  empty: {
    alignItems: "center",
    paddingVertical: 64,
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
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 999,
  },
  emptyCtaText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
});
