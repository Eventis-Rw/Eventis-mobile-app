import { LinearGradient } from "expo-linear-gradient";
import { useIsFocused } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { hapticRefreshDone, hapticRefreshStart } from "@/utils/haptics";
import { mainTabBarHeight } from "@/constants/tabLayout";
import { CoinIcon } from "./LiveCoins";
import { BootstrapIcon } from "@/components/icons/BootstrapIcons";
import type { LiveListing } from "@/services/liveDirectoryService";
import type { LivePerson, LiveRoom } from "@/services/liveState";

export interface LiveStreamCardData {
  id: string;
  title: string;
  host: LivePerson;
  viewers: number;
  cover?: string;
  eventName?: string;
  tag?: string;
  likes?: string;
  mode?: "video" | "voice";
  onPress: () => void;
  disabled?: boolean;
}

function formatViewers(n: number) {
  return n >= 1000
    ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, "")}k`
    : String(n);
}

/** Animated pulsating red beacon */
function PulsingBeacon() {
  const anim = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(anim, {
          toValue: 1.45,
          duration: 900,
          useNativeDriver: true,
        }),
        Animated.timing(anim, {
          toValue: 1,
          duration: 900,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [anim]);

  return (
    <View style={styles.beaconWrapper}>
      <Animated.View
        style={[
          styles.beaconPulse,
          {
            transform: [{ scale: anim }],
            opacity: anim.interpolate({
              inputRange: [1, 1.45],
              outputRange: [0.65, 0],
            }),
          },
        ]}
      />
      <View style={styles.beaconDot} />
    </View>
  );
}

/** Featured Hero Live Card */
function FeaturedLiveHero({ card }: { card: LiveStreamCardData }) {
  const [failed, setFailed] = useState(false);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Featured Live: ${card.title} by ${card.host.name}`}
      onPress={card.onPress}
      style={({ pressed }) => [
        styles.heroCard,
        { opacity: pressed ? 0.94 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] },
      ]}
    >
      {card.cover && !failed ? (
        <Image
          source={{ uri: card.cover }}
          onError={() => setFailed(true)}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />
      ) : (
        <LinearGradient
          colors={["#261D0C", "#151519", "#08080A"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      )}
      <LinearGradient
        colors={[
          "rgba(8, 8, 10, 0.45)",
          "rgba(8, 8, 10, 0.14)",
          "rgba(8, 8, 10, 0.92)",
          "#08080A",
        ]}
        locations={[0, 0.35, 0.78, 1]}
        style={StyleSheet.absoluteFill}
      />

      {/* Top badges */}
      <View style={styles.heroTopRow}>
        <View style={styles.heroLivePill}>
          <PulsingBeacon />
          <Text style={styles.heroLiveText}>LIVE</Text>
          <View style={styles.heroPillDivider} />
          <BootstrapIcon name="eye" size={13} color="#FFF" />
          <Text style={styles.heroViewerText}>{formatViewers(card.viewers)}</Text>
        </View>

        <View style={styles.heroRightBadges}>
          <View style={styles.heroEventPill}>
            <BootstrapIcon name="broadcast" size={12} color="#F5B82E" />
            <Text numberOfLines={1} style={styles.heroEventText}>
              Streaming
            </Text>
          </View>
        </View>
      </View>

      {/* Bottom Host & Title details */}
      <View style={styles.heroBottomContent}>
        {/* Host row */}
        <View style={styles.heroHostRow}>
          <View style={styles.heroHostAvatarBorder}>
            {card.host.avatar ? (
              <Image
                source={{ uri: card.host.avatar }}
                style={styles.heroHostAvatar}
              />
            ) : (
              <View style={[styles.heroHostAvatar, styles.avatarInitials]}>
                <Text style={styles.avatarInitialsText}>
                  {(card.host.name || "L").charAt(0).toUpperCase()}
                </Text>
              </View>
            )}
          </View>
          <View style={styles.heroHostMeta}>
            <View style={styles.heroHostNameRow}>
              <Text numberOfLines={1} style={styles.heroHostName}>
                {card.host.name}
              </Text>
              <BootstrapIcon name="check-circle-fill" size={14} color="#F5B82E" />
            </View>
            <Text style={styles.heroHostTag}>
              {card.eventName ?? "Live Broadcast"}
            </Text>
          </View>
        </View>

        {/* Title */}
        <Text numberOfLines={2} style={styles.heroTitle}>
          {card.title}
        </Text>

        {/* Watch Button + Likes */}
        <View style={styles.heroActionRow}>
          <View style={styles.heroWatchBtn}>
            <LinearGradient
              colors={["#FDE047", "#F5B82E"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.heroWatchBtnGradient}
            >
              <BootstrapIcon name="play-fill" size={15} color="#141108" />
              <Text style={styles.heroWatchBtnText}>Watch Live</Text>
            </LinearGradient>
          </View>

          {card.likes ? (
            <View style={styles.heroLikesPill}>
              <BootstrapIcon name="heart-fill" size={13} color="#F5B82E" />
              <Text style={styles.heroLikesText}>{card.likes} likes</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

/** Grid Item for 2-Column Live Streams */
function LiveGridCard({ card }: { card: LiveStreamCardData }) {
  const [failed, setFailed] = useState(false);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Watch ${card.host.name}: ${card.title}`}
      onPress={card.onPress}
      style={({ pressed }) => [
        styles.gridCard,
        { opacity: pressed ? 0.88 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
      ]}
    >
      {card.cover && !failed ? (
        <Image
          source={{ uri: card.cover }}
          onError={() => setFailed(true)}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />
      ) : (
        <LinearGradient
          colors={["#261D0C", "#151519", "#08080A"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      )}
      <LinearGradient
        colors={[
          "rgba(8, 8, 10, 0.42)",
          "rgba(8, 8, 10, 0.10)",
          "rgba(8, 8, 10, 0.88)",
          "#08080A",
        ]}
        locations={[0, 0.3, 0.75, 1]}
        style={StyleSheet.absoluteFill}
      />

      {/* Top viewer badge */}
      <View style={styles.gridTopRow}>
        <View style={styles.gridLiveBadge}>
          <Text style={styles.gridLiveBadgeText}>LIVE</Text>
        </View>
        <View style={styles.gridViewerPill}>
          <BootstrapIcon name="eye" size={11} color="#FFF" />
          <Text style={styles.gridViewerText}>{formatViewers(card.viewers)}</Text>
        </View>
      </View>

      {/* Bottom info */}
      <View style={styles.gridBottomInfo}>
        <View style={styles.gridHostRow}>
          {card.host.avatar ? (
            <Image
              source={{ uri: card.host.avatar }}
              style={styles.gridHostAvatar}
            />
          ) : (
            <View style={[styles.gridHostAvatar, styles.avatarInitials]}>
              <Text style={styles.gridAvatarInitialsText}>
                {(card.host.name || "L").charAt(0).toUpperCase()}
              </Text>
            </View>
          )}
          <Text numberOfLines={1} style={styles.gridHostName}>
            {card.host.name}
          </Text>
          <BootstrapIcon name="check-circle-fill" size={12} color="#F5B82E" />
        </View>

        <Text numberOfLines={2} style={styles.gridTitle}>
          {card.title}
        </Text>

        <View style={styles.gridMetaRow}>
          <Text numberOfLines={1} style={styles.gridTag}>
            {card.tag ?? "#Eventis"}
          </Text>
          {card.likes ? (
            <View style={styles.gridLikes}>
              <BootstrapIcon name="heart-fill" size={11} color="#F5B82E" />
              <Text style={styles.gridLikesText}>{card.likes}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

export function LiveDiscovery({
  rooms,
  busy,
  onHost,
  onRoom,
  liveRooms = [],
  liveLoading = false,
  liveError = "",
  coinBalance = 500,
  onWatch,
  onRefresh,
  onWallet,
  onDemo,
  children,
}: {
  rooms: LiveRoom[];
  busy: boolean;
  onHost: () => void;
  onRoom: (room: LiveRoom) => void;
  liveRooms?: LiveListing[];
  liveLoading?: boolean;
  liveError?: string;
  coinBalance?: number;
  onWatch?: (room: LiveListing) => void;
  onRefresh?: () => void;
  onWallet?: () => void;
  onDemo?: () => void;
  children?: React.ReactNode;
}) {
  const insets = useAppSafeAreaInsets();
  const focused = useIsFocused();
  const tabHeight = mainTabBarHeight(insets.bottom);

  // Show only real live broadcasts returned by the backend directory.
  const liveStreams: LiveStreamCardData[] = liveRooms.map((room) => ({
    id: `live:${room.id}`,
    title: room.title,
    host: room.host,
    viewers: room.viewers,
    cover: room.event?.image || room.host.avatar,
    eventName: room.event?.title,
    mode: room.mode,
    disabled: !onWatch || busy,
    onPress: () => onWatch?.(room),
  }));

  const featuredCard = liveStreams[0];
  const gridCards = liveStreams.slice(1);

  return (
    <View style={styles.root}>
      {focused ? <StatusBar style="light" /> : null}

      {/* Unified Eventis Obsidian ambient backdrop */}
      <LinearGradient
        pointerEvents="none"
        colors={["#0D0B07", "#08080A", "#08080A", "#0B0A08"]}
        locations={[0, 0.24, 0.78, 1]}
        start={{ x: 0.2, y: 0 }}
        end={{ x: 0.8, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={liveLoading}
              onRefresh={async () => {
                hapticRefreshStart();
                try {
                  await onRefresh();
                  hapticRefreshDone();
                } catch {}
              }}
              tintColor="#F5B82E"
              colors={["#F5B82E"]}
              progressBackgroundColor="#151519"
            />
          ) : undefined
        }
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + 16,
            paddingBottom: 110 + tabHeight,
          },
        ]}
      >
        {/* Top Header Bar */}
        <View style={styles.header}>
          <View style={styles.headerTitleGroup}>
            <Text accessibilityRole="header" style={styles.headerTitle}>
              Live
            </Text>
            {liveStreams.length > 0 ? (
              <View style={styles.liveNowPill}>
                <PulsingBeacon />
                <Text style={styles.liveNowText}>
                  {liveStreams.length} LIVE NOW
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.headerRightGroup}>
            {/* Coins Wallet Pill */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Coin wallet: ${coinBalance} coins. Tap to recharge.`}
              onPress={onWallet}
              style={({ pressed }) => [
                styles.walletPill,
                { opacity: pressed ? 0.75 : 1 },
              ]}
            >
              <CoinIcon size={16} />
              <Text style={styles.walletBalanceText}>
                {coinBalance.toLocaleString("en-US")}
              </Text>
              <View style={styles.walletAddCircle}>
                <Text style={{ color: "#141108", fontSize: 13, fontWeight: "800", lineHeight: 15 }}>+</Text>
              </View>
            </Pressable>

            {/* Refresh button */}
            {onRefresh ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Refresh live streams"
                onPress={onRefresh}
                style={({ pressed }) => [
                  styles.iconButton,
                  { opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <BootstrapIcon
                  name="arrow-repeat"
                  size={17}
                  color="#E4E4E7"
                />
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* Loading state indicator */}
        {liveLoading && !featuredCard ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator color="#F5B82E" size="large" />
            <Text style={styles.loadingText}>
              Connecting to live broadcasts…
            </Text>
          </View>
        ) : null}

        {/* Empty state when no real broadcasts are live */}
        {!liveLoading && !liveError && liveStreams.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconCircle}>
              <BootstrapIcon name="broadcast" size={28} color="#F5B82E" />
            </View>
            <Text style={styles.emptyTitle}>
              No one is live right now
            </Text>
            <Text style={styles.emptySubtitle}>
              When creators or event organisers go live, their broadcasts will appear here in real time.
            </Text>
            {onRefresh ? (
              <Pressable
                onPress={onRefresh}
                accessibilityRole="button"
                accessibilityLabel="Refresh live broadcasts"
                style={({ pressed }) => [
                  styles.emptyRefreshBtn,
                  { opacity: pressed ? 0.75 : 1 },
                ]}
              >
                <BootstrapIcon
                  name="arrow-repeat"
                  size={14}
                  color="#F5B82E"
                />
                <Text style={styles.emptyRefreshText}>
                  Refresh
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {/* Top Live Broadcast Spotlight */}
        {featuredCard ? (
          <View style={styles.heroSection}>
            <FeaturedLiveHero card={featuredCard} />
          </View>
        ) : null}

        {/* Live Broadcasts Grid */}
        {gridCards.length > 0 ? (
          <View style={styles.gridSection}>
            <View style={styles.twoColumnGrid}>
              {gridCards.map((card) => (
                <LiveGridCard key={card.id} card={card} />
              ))}
            </View>
          </View>
        ) : null}

        {children}

        {/* Error notification if API failed */}
        {liveError ? (
          <View style={styles.errorBox}>
            <BootstrapIcon name="info-circle" size={18} color="#FF5D6C" />
            <Text style={styles.errorText}>{liveError}</Text>
            {onRefresh ? (
              <Pressable onPress={onRefresh} style={styles.retryBtn}>
                <Text style={styles.retryBtnText}>Retry</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      {/* Floating Eventis Gold "Go Live" Button */}
      <View
        pointerEvents="box-none"
        style={[styles.floatingDock, { bottom: tabHeight + 14 }]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Start your own live broadcast"
          onPress={onHost}
          style={({ pressed }) => [
            styles.floatingGoLive,
            {
              opacity: pressed ? 0.88 : 1,
              transform: [{ scale: pressed ? 0.96 : 1 }],
            },
          ]}
        >
          <LinearGradient
            colors={["#FDE047", "#F5B82E"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.floatingGoLiveGradient}
          >
            <BootstrapIcon name="broadcast" size={19} color="#141108" />
            <Text style={styles.floatingGoLiveText}>Go Live</Text>
          </LinearGradient>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#08080A",
  },
  content: {
    width: "100%",
    maxWidth: 620,
    alignSelf: "center",
    paddingHorizontal: 16,
    gap: 18,
  },
  // Top Header
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 4,
  },
  headerTitleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  headerTitle: {
    color: "#FFFFFF",
    fontSize: 30,
    letterSpacing: -0.8,
    fontFamily: "Inter_800ExtraBold",
  },
  liveNowPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(239, 68, 68, 0.14)",
    borderColor: "rgba(239, 68, 68, 0.34)",
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
  },
  liveNowText: {
    color: "#FCA5A5",
    fontSize: 11,
    letterSpacing: 0.6,
    fontFamily: "Inter_700Bold",
  },
  headerRightGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  walletPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    borderColor: "rgba(245, 184, 46, 0.28)",
    borderWidth: 1,
    paddingLeft: 10,
    paddingRight: 6,
    paddingVertical: 6,
    borderRadius: 20,
  },
  walletBalanceText: {
    color: "#FDE047",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  walletAddCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#F5B82E",
    alignItems: "center",
    justifyContent: "center",
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
    alignItems: "center",
    justifyContent: "center",
  },

  // Beacon
  beaconWrapper: {
    width: 8,
    height: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  beaconPulse: {
    position: "absolute",
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: "#EF4444",
  },
  beaconDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#EF4444",
  },

  // Hero Featured
  heroSection: {
    marginTop: 2,
  },
  heroCard: {
    width: "100%",
    height: 260,
    borderRadius: 24,
    overflow: "hidden",
    justifyContent: "space-between",
    padding: 16,
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.22)",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.36,
    shadowRadius: 18,
    elevation: 8,
  },
  heroTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  heroLivePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(8, 8, 10, 0.72)",
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  heroLiveText: {
    color: "#EF4444",
    fontSize: 11,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: 0.6,
  },
  heroPillDivider: {
    width: 1,
    height: 10,
    backgroundColor: "rgba(255, 255, 255, 0.22)",
  },
  heroViewerText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  heroRightBadges: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  heroEventPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(245, 184, 46, 0.36)",
  },
  heroEventText: {
    color: "#FDE047",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  heroBottomContent: {
    gap: 10,
  },
  heroHostRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  heroHostAvatarBorder: {
    padding: 2,
    borderRadius: 22,
    backgroundColor: "rgba(245, 184, 46, 0.32)",
  },
  heroHostAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  heroHostMeta: {
    gap: 2,
  },
  heroHostNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  heroHostName: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  heroHostTag: {
    color: "#9CA3AF",
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  heroTitle: {
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    lineHeight: 22,
    letterSpacing: -0.3,
  },
  heroActionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 2,
  },
  heroWatchBtn: {
    borderRadius: 999,
    overflow: "hidden",
  },
  heroWatchBtnGradient: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 9,
  },
  heroWatchBtnText: {
    color: "#141108",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  heroLikesPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(8, 8, 10, 0.62)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
  },
  heroLikesText: {
    color: "#E4E4E7",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },

  // 2-Column Grid
  gridSection: {
    marginTop: 2,
  },
  twoColumnGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 12,
  },
  gridCard: {
    width: "48.2%",
    height: 210,
    borderRadius: 18,
    overflow: "hidden",
    justifyContent: "space-between",
    padding: 10,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.09)",
    backgroundColor: "#151519",
  },
  gridTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  gridLiveBadge: {
    backgroundColor: "#EF4444",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  gridLiveBadgeText: {
    color: "#FFF",
    fontSize: 9,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: 0.5,
  },
  gridViewerPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(8, 8, 10, 0.68)",
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 12,
  },
  gridViewerText: {
    color: "#FFF",
    fontSize: 10.5,
    fontFamily: "Inter_600SemiBold",
  },
  gridBottomInfo: {
    gap: 5,
  },
  gridHostRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  gridHostAvatar: {
    width: 20,
    height: 20,
    borderRadius: 10,
  },
  gridHostName: {
    color: "#F4F4F5",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
  },
  gridTitle: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
    lineHeight: 16,
  },
  gridMetaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 2,
  },
  gridTag: {
    color: "#9CA3AF",
    fontSize: 10,
    fontFamily: "Inter_500Medium",
    flexShrink: 1,
  },
  gridLikes: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  gridLikesText: {
    color: "#E4E4E7",
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
  },

  // State / Alerts
  loadingBox: {
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 36,
  },
  loadingText: {
    color: "#9CA3AF",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 14,
    borderRadius: 16,
    backgroundColor: "rgba(255, 93, 108, 0.10)",
    borderWidth: 1,
    borderColor: "rgba(255, 93, 108, 0.28)",
  },
  errorText: {
    flex: 1,
    color: "#FCA5A5",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  retryBtn: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
  retryBtnText: {
    color: "#141108",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },

  // Floating "Go Live"
  floatingDock: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
  },
  floatingGoLive: {
    borderRadius: 999,
    overflow: "hidden",
    shadowColor: "#F5B82E",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.34,
    shadowRadius: 18,
    elevation: 10,
  },
  floatingGoLiveGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 30,
    paddingVertical: 14,
  },
  floatingGoLiveText: {
    color: "#141108",
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.1,
  },
  avatarInitials: {
    backgroundColor: "#F5B82E",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitialsText: {
    color: "#141108",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  gridAvatarInitialsText: {
    color: "#141108",
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  emptyCard: {
    marginTop: 28,
    paddingHorizontal: 24,
    paddingVertical: 36,
    borderRadius: 24,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.09)",
    alignItems: "center",
    gap: 12,
  },
  emptyIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "rgba(245, 184, 46, 0.13)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(245, 184, 46, 0.28)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  emptyTitle: {
    color: "#FFFFFF",
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
    letterSpacing: -0.3,
  },
  emptySubtitle: {
    color: "#9CA3AF",
    fontSize: 13.5,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    maxWidth: 300,
  },
  emptyRefreshBtn: {
    marginTop: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 18,
    height: 38,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.07)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  emptyRefreshText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
});
