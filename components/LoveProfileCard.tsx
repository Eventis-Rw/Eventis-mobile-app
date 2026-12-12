import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
} from "react-native";

import type { LoveConnectionStatus, LoveProfile } from "@/constants/loveProfiles";
import { MembershipBadge } from "@/components/love/MembershipBadge";
import { useColors } from "@/hooks/useColors";

interface LoveProfileCardProps {
  profile: LoveProfile;
  connectionStatus: LoveConnectionStatus;
  /** Computed by the Home grid so cards have rich, balanced portrait proportions. */
  coverHeight?: number;
  /** Shared pulse from the Home grid so all visible cards switch background photos at the exact same time. */
  slideshowTick?: number;
  onOpen: () => void;
  /** Send a connection request, or accept one they sent first. */
  onConnect: () => void;
  /** Cancel an outgoing pending request. */
  onCancelPending?: () => void;
  /** Unconnect from an accepted connection. */
  onUnconnect?: () => void;
  /** Opens the chat: free chat once connected, one message with the request before that. */
  onMessage: () => void;
}

type TransitionKind = "fadeZoomIn" | "fadeZoomOut" | "slideLeft" | "slideRight" | "slideUp";

const TRANSITION_KINDS: TransitionKind[] = [
  "fadeZoomIn",
  "fadeZoomOut",
  "slideLeft",
  "slideRight",
  "slideUp",
];

function pickRandomTransition(previous: TransitionKind): TransitionKind {
  const candidates = TRANSITION_KINDS.filter((kind) => kind !== previous);
  return candidates[Math.floor(Math.random() * candidates.length)] ?? "fadeZoomIn";
}

function pickNextPhotoIndex(current: number, total: number): number {
  if (total <= 1) return 0;
  if (total === 2) return current === 0 ? 1 : 0;
  let next = current;
  while (next === current) {
    next = Math.floor(Math.random() * total);
  }
  return next;
}

const COUNTRY_NAMES: Record<string, string> = {
  RW: "Rwanda",
  KE: "Kenya",
  UG: "Uganda",
  TZ: "Tanzania",
  BI: "Burundi",
  CD: "DR Congo",
  ZA: "South Africa",
  NG: "Nigeria",
  GH: "Ghana",
  ET: "Ethiopia",
  US: "United States",
  GB: "United Kingdom",
  CA: "Canada",
  FR: "France",
  DE: "Germany",
  BE: "Belgium",
  NL: "Netherlands",
  AE: "UAE",
};

function knownLocation(profile: Pick<LoveProfile, "neighborhood" | "city" | "country">): string {
  const area = profile.neighborhood?.trim();
  const city = profile.city?.trim();
  const country = profile.country ? COUNTRY_NAMES[profile.country.toUpperCase()] ?? profile.country : "";
  if (area && city && area.toLowerCase() !== city.toLowerCase()) {
    return `${area}, ${city}`;
  }
  return area || city || country || "";
}

function compactPresence(profile: Pick<LoveProfile, "isOnline" | "lastActiveAt">): {
  kind: "online" | "recent" | "away";
  label: string | null;
} {
  const at = profile.lastActiveAt ? Date.parse(profile.lastActiveAt) : Number.NaN;
  if (!Number.isNaN(at)) {
    const ageMs = Date.now() - at;
    if (ageMs <= 5 * 60 * 1000) return { kind: "online", label: "Online" };
    if (ageMs <= 24 * 60 * 60 * 1000) {
      const mins = Math.max(1, Math.floor(ageMs / 60000));
      return {
        kind: "recent",
        label: mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h`,
      };
    }
    return { kind: "away", label: null };
  }
  return profile.isOnline
    ? { kind: "online", label: "Online" }
    : { kind: "away", label: null };
}

function LoveProfileCardComponent({
  profile,
  connectionStatus,
  coverHeight = 132,
  slideshowTick = 0,
  onOpen,
  onConnect,
  onCancelPending,
  onUnconnect,
  onMessage,
}: LoveProfileCardProps) {
  const colors = useColors();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [failedUrls, setFailedUrls] = useState<Record<string, true>>({});
  const useNative = Platform.OS !== "web";

  // Background images: dedicated background picture first, then extra registration photos,
  // plus primary profile photo in the rotation so every multi-photo profile animates smoothly.
  const backgroundPhotos = useMemo(() => {
    const ordered: string[] = [];
    const seen = new Set<string>();
    const add = (raw?: string) => {
      const uri = raw?.trim();
      if (!uri || seen.has(uri) || failedUrls[uri]) return;
      seen.add(uri);
      ordered.push(uri);
    };
    add(profile.backgroundImageUrl);
    for (const url of profile.postImageUrls) add(url);
    add(profile.imageUrl);
    return ordered;
  }, [profile.backgroundImageUrl, profile.postImageUrls, profile.imageUrl, failedUrls]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [previousIndex, setPreviousIndex] = useState<number | null>(null);
  const [transitionKind, setTransitionKind] = useState<TransitionKind>("fadeZoomIn");

  const activeIndexRef = useRef(0);
  const transitionKindRef = useRef<TransitionKind>("fadeZoomIn");
  const lastHandledTickRef = useRef(slideshowTick);
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const motionAnim = useRef(new Animated.Value(1)).current;
  const activeAnimRef = useRef<Animated.CompositeAnimation | null>(null);

  // Reset indices if the photo list shrinks or changes for a recycled FlatList item.
  useEffect(() => {
    setAvatarFailed(false);
    setActiveIndex(0);
    setPreviousIndex(null);
    activeIndexRef.current = 0;
    lastHandledTickRef.current = slideshowTick;
    fadeAnim.setValue(1);
    motionAnim.setValue(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id, fadeAnim, motionAnim]);

  useEffect(() => {
    if (activeIndex >= backgroundPhotos.length && backgroundPhotos.length > 0) {
      setActiveIndex(0);
      setPreviousIndex(null);
      activeIndexRef.current = 0;
    }
  }, [activeIndex, backgroundPhotos.length]);

  const markUrlFailed = useCallback((uri: string) => {
    setFailedUrls((current) => (current[uri] ? current : { ...current, [uri]: true }));
  }, []);

  // Synchronized slideshow switch across visible cards.
  useEffect(() => {
    const count = backgroundPhotos.length;
    if (slideshowTick === lastHandledTickRef.current) return;
    lastHandledTickRef.current = slideshowTick;
    if (count <= 1) return;

    const fromIdx = activeIndexRef.current % count;
    const toIdx = pickNextPhotoIndex(fromIdx, count);
    const nextKind = pickRandomTransition(transitionKindRef.current);

    activeIndexRef.current = toIdx;
    transitionKindRef.current = nextKind;

    setPreviousIndex(fromIdx);
    setTransitionKind(nextKind);
    setActiveIndex(toIdx);

    activeAnimRef.current?.stop();
    fadeAnim.setValue(0);
    motionAnim.setValue(0);

    const composite = Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 650,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: useNative,
      }),
      Animated.timing(motionAnim, {
        toValue: 1,
        duration: 750,
        easing: Easing.out(Easing.quad),
        useNativeDriver: useNative,
      }),
    ]);
    activeAnimRef.current = composite;
    composite.start(({ finished }) => {
      if (finished) setPreviousIndex(null);
    });
  }, [slideshowTick, backgroundPhotos.length, fadeAnim, motionAnim, useNative]);

  useEffect(() => {
    return () => {
      activeAnimRef.current?.stop();
    };
  }, []);

  const incomingTransform = useMemo(() => {
    switch (transitionKind) {
      case "fadeZoomIn":
        return [
          {
            scale: motionAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [1.04, 1],
            }),
          },
        ];
      case "fadeZoomOut":
        return [
          {
            scale: motionAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [0.95, 1],
            }),
          },
        ];
      case "slideLeft":
        return [
          {
            translateX: motionAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [18, 0],
            }),
          },
        ];
      case "slideRight":
        return [
          {
            translateX: motionAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [-18, 0],
            }),
          },
        ];
      case "slideUp":
        return [
          {
            translateY: motionAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [12, 0],
            }),
          },
        ];
    }
  }, [transitionKind, motionAnim]);

  const currentCoverUri = backgroundPhotos[activeIndex];
  const previousCoverUri =
    previousIndex !== null && previousIndex !== activeIndex
      ? backgroundPhotos[previousIndex]
      : undefined;

  const isPending = connectionStatus === "pending";
  const isConnected = connectionStatus === "connected";
  const isReceived = connectionStatus === "received";

  const presence = compactPresence(profile);
  const locationText = knownLocation(profile);

  function handleConnect(event: GestureResponderEvent) {
    event.stopPropagation();
    if (isPending) {
      onCancelPending?.();
      return;
    }
    if (isConnected) {
      onUnconnect?.();
      return;
    }
    onConnect();
  }

  function handleMessage(event: GestureResponderEvent) {
    event.stopPropagation();
    onMessage();
  }

  const shownInterests = profile.interests.slice(0, MAX_CARD_INTERESTS);
  const moreInterests = profile.interests.length - shownInterests.length;
  const topPillLabel =
    profile.relationshipGoal?.trim() ||
    (presence.label ? presence.label : null);
  const isOnline = presence.kind === "online";

  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`View ${profile.username}'s profile`}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: "#111218",
          borderColor: "rgba(255, 255, 255, 0.09)",
          transform: [{ scale: pressed ? 0.985 : 1 }],
        },
      ]}
    >
      {/* Full-Bleed Crisp Editorial Portrait matching Eventis Poster Card framing */}
      <View style={[styles.coverWrap, { height: coverHeight, backgroundColor: "#0D0D12" }]}>
        {previousCoverUri ? (
          <Image
            source={{ uri: previousCoverUri }}
            style={styles.coverImage}
            resizeMode="cover"
            onError={() => markUrlFailed(previousCoverUri)}
          />
        ) : null}

        {currentCoverUri ? (
          <Animated.Image
            source={{ uri: currentCoverUri }}
            style={[
              styles.coverImage,
              {
                opacity: fadeAnim,
                transform: incomingTransform,
              },
            ]}
            resizeMode="cover"
            onError={() => markUrlFailed(currentCoverUri)}
            accessibilityLabel={`Photo of ${profile.username}`}
          />
        ) : profile.imageUrl && !avatarFailed ? (
          <Image
            source={{ uri: profile.imageUrl }}
            style={styles.coverImage}
            resizeMode="cover"
            onError={() => setAvatarFailed(true)}
            accessibilityLabel={`Profile picture of ${profile.username}`}
          />
        ) : (
          <View style={[styles.coverImage, styles.fallback, { backgroundColor: "#14151C" }]}>
            <Text style={[styles.avatarInitials, { color: colors.primary }]}>
              {profile.username.slice(0, 2).toUpperCase()}
            </Text>
          </View>
        )}

        {/* Smooth dark obsidian legibility scrim matching Eventis EventCard */}
        <LinearGradient
          colors={[
            "rgba(7, 7, 11, 0.28)",
            "rgba(7, 7, 11, 0)",
            "rgba(7, 7, 11, 0.56)",
            "rgba(10, 11, 16, 0.94)",
          ]}
          locations={[0, 0.30, 0.64, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />

        {/* Top overlay row: frosted glass presence/goal pill on left + membership icon on right */}
        <View style={styles.coverTopRow} pointerEvents="none">
          {isOnline || presence.label || topPillLabel ? (
            <View style={styles.glassGoalPill}>
              {Platform.OS === "ios" ? (
                <BlurView
                  intensity={36}
                  tint="systemUltraThinMaterialDark"
                  style={StyleSheet.absoluteFill}
                />
              ) : null}
              {isOnline ? (
                <View style={[styles.presenceDot, { backgroundColor: "#22C55E" }]} />
              ) : presence.label ? (
                <View style={[styles.presenceDot, { backgroundColor: "#FBBF24" }]} />
              ) : (
                <Ionicons name="sparkles" size={9.5} color="#FFFFFF" />
              )}
              <Text style={styles.glassGoalText} numberOfLines={1}>
                {isOnline ? "Online" : presence.label ? presence.label : topPillLabel}
              </Text>
            </View>
          ) : (
            <View />
          )}

          <MembershipBadge type={profile.accountType} size="sm" iconOnly />
        </View>

        {/* Bottom Editorial Identity Overlay (Location, Bold Name + Rose Verified, Glass Interest Pills) */}
        <View style={styles.coverBottomOverlay} pointerEvents="none">
          {locationText ? (
            <View style={styles.locationRow}>
              <Ionicons name="location-outline" size={11} color="rgba(255, 255, 255, 0.82)" />
              <Text style={styles.location} numberOfLines={1}>
                {locationText}
              </Text>
            </View>
          ) : null}

          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {profile.username}
            </Text>
            {profile.verified ? (
              <View style={[styles.verifiedDot, { backgroundColor: colors.primary }]}>
                <Ionicons name="checkmark" size={9.5} color="#FFFFFF" />
              </View>
            ) : null}
          </View>

          {shownInterests.length > 0 ? (
            <View
              style={styles.interests}
              accessibilityLabel={`Interests: ${profile.interests.join(", ")}`}
            >
              {shownInterests.map((interest) => (
                <View key={interest} style={styles.glassChip}>
                  <Text style={styles.glassChipText} numberOfLines={1}>
                    {interest}
                  </Text>
                </View>
              ))}
              {moreInterests > 0 ? (
                <View style={styles.glassMorePill}>
                  <Text style={styles.glassChipText}>+{moreInterests}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </View>

      {/* Integrated Dark Dock Footer: Rose-Accented Icon-Only Glass Action Pills */}
      <View style={styles.dockFooter}>
        <Pressable
          onPress={handleMessage}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel={`Message ${profile.username}`}
          style={({ pressed }) => [
            styles.actionIconPill,
            isConnected
              ? {
                  backgroundColor: colors.primary,
                  borderColor: colors.primary,
                }
              : {
                  backgroundColor: "rgba(255, 31, 107, 0.12)",
                  borderColor: "rgba(255, 31, 107, 0.28)",
                },
            {
              opacity: pressed ? 0.82 : 1,
              transform: [{ scale: pressed ? 0.95 : 1 }],
            },
          ]}
        >
          <Ionicons
            name={isConnected ? "chatbubble-ellipses" : "chatbubble-ellipses-outline"}
            size={17}
            color={isConnected ? "#FFFFFF" : colors.primary}
          />
        </Pressable>

        <Pressable
          onPress={handleConnect}
          disabled={(isPending && !onCancelPending) || (isConnected && !onUnconnect)}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel={
            isPending
              ? `Cancel pending request to ${profile.username}`
              : isConnected
                ? `Disconnect from ${profile.username}`
                : isReceived
                  ? `Accept ${profile.username}`
                  : `Connect with ${profile.username}`
          }
          accessibilityState={{
            disabled: (isPending && !onCancelPending) || (isConnected && !onUnconnect),
          }}
          style={({ pressed }) => [
            styles.actionIconPill,
            isConnected
              ? {
                  backgroundColor: "rgba(255, 31, 107, 0.12)",
                  borderColor: "rgba(255, 31, 107, 0.28)",
                }
              : isPending
                ? {
                    backgroundColor: "rgba(255, 255, 255, 0.06)",
                    borderColor: "rgba(255, 31, 107, 0.24)",
                  }
                : {
                    backgroundColor: colors.primary,
                    borderColor: colors.primary,
                  },
            {
              opacity: pressed ? 0.82 : 1,
              transform: [{ scale: pressed ? 0.95 : 1 }],
            },
          ]}
        >
          {isPending ? (
            <Ionicons name="time-outline" size={17} color={colors.accent} />
          ) : isConnected ? (
            <Ionicons name="person-remove-outline" size={16} color={colors.accent} />
          ) : (
            <Ionicons name="person-add" size={17} color="#FFFFFF" />
          )}
        </Pressable>
      </View>
    </Pressable>
  );
}

const MAX_CARD_INTERESTS = 2;

export const LoveProfileCard = memo(LoveProfileCardComponent);

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: 22,
    borderWidth: 1,
    overflow: "hidden",
    marginBottom: 10,
    shadowColor: "#000000",
    shadowOpacity: 0.3,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  coverWrap: {
    width: "100%",
    overflow: "hidden",
    position: "relative",
  },
  coverImage: {
    width: "100%",
    height: "100%",
    position: "absolute",
    top: 0,
    left: 0,
  },
  coverTopRow: {
    position: "absolute",
    top: 8,
    left: 8,
    right: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  glassGoalPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4.5,
    backgroundColor: "rgba(15, 16, 22, 0.42)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.28)",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: "hidden",
    maxWidth: "76%",
  },
  glassGoalText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
  },
  presenceDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  fallback: { alignItems: "center", justifyContent: "center" },
  avatarInitials: {
    fontSize: 24,
    fontFamily: "Inter_700Bold",
  },
  coverBottomOverlay: {
    position: "absolute",
    left: 10,
    right: 10,
    bottom: 9,
    gap: 3,
  },
  locationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  location: {
    flexShrink: 1,
    color: "rgba(255, 255, 255, 0.84)",
    fontSize: 10.5,
    fontFamily: "Inter_500Medium",
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  name: {
    flexShrink: 1,
    color: "#FFFFFF",
    fontSize: 16,
    lineHeight: 20,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  verifiedDot: {
    width: 15,
    height: 15,
    borderRadius: 7.5,
    alignItems: "center",
    justifyContent: "center",
  },
  interests: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
    overflow: "hidden",
  },
  glassChip: {
    flexShrink: 1,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
    borderColor: "rgba(255, 255, 255, 0.24)",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingHorizontal: 7.5,
    paddingVertical: 3,
    overflow: "hidden",
  },
  glassMorePill: {
    backgroundColor: "rgba(255, 255, 255, 0.14)",
    borderColor: "rgba(255, 255, 255, 0.18)",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  glassChipText: {
    color: "#FFFFFF",
    fontSize: 9.5,
    fontFamily: "Inter_600SemiBold",
  },
  dockFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 7,
    paddingVertical: 7,
  },
  actionIconPill: {
    flex: 1,
    height: 36,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
