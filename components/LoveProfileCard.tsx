import { Ionicons } from "@expo/vector-icons";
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
              outputRange: [1.1, 1],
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

  const status = isConnected
    ? { icon: "person-remove-outline" as const, label: "Disconnect" }
    : isPending
      ? { icon: "time-outline" as const, label: "Pending" }
      : isReceived
        ? { icon: "heart" as const, label: "Accept" }
        : { icon: "heart-outline" as const, label: "Connect" };
  const statusStyle = isConnected
    ? {
        background: colors.secondary,
        border: colors.border,
        text: colors.mutedForeground,
      }
    : isPending
      ? {
          background: colors.secondary,
          border: colors.border,
          text: colors.mutedForeground,
        }
      : {
          background: colors.primary,
          border: colors.primary,
          text: "#FFFFFF",
        };

  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`View ${profile.username}'s profile`}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          transform: [{ scale: pressed ? 0.975 : 1 }],
        },
      ]}
    >
      {/* Auto-switching Cover Portrait with Story Progress Bars & Live Overlays */}
      <View style={[styles.coverWrap, { height: coverHeight, backgroundColor: colors.secondary }]}>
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
            accessibilityLabel={`Background photo of ${profile.username}`}
          />
        ) : (
          <View style={[styles.coverImage, styles.fallback, { backgroundColor: colors.secondary }]}>
            <Ionicons name="images-outline" size={24} color={colors.mutedForeground} />
          </View>
        )}

        {/* Rich editorial gradient scrim for top/bottom legibility */}
        <LinearGradient
          colors={["rgba(0,0,0,0.34)", "rgba(0,0,0,0)", "rgba(0,0,0,0.52)"]}
          locations={[0, 0.42, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />

        {/* Top overlay row: live presence badge on left + membership icon on right */}
        <View style={styles.coverTopRow} pointerEvents="none">
          {presence.label ? (
            <View style={styles.presencePill}>
              <View
                style={[
                  styles.presenceDot,
                  {
                    backgroundColor:
                      presence.kind === "online" ? "#22C55E" : "#FBBF24",
                  },
                ]}
              />
              <Text style={styles.presenceText}>{presence.label}</Text>
            </View>
          ) : (
            <View />
          )}
          <MembershipBadge type={profile.accountType} iconOnly />
        </View>
      </View>

      {/* Card Body with Overlapping Circular Profile Picture */}
      <View style={styles.body}>
        <View style={styles.identityRow}>
          <View
            style={[
              styles.avatarRing,
              {
                backgroundColor: colors.card,
                borderColor:
                  presence.kind === "online" || isConnected
                    ? colors.primary
                    : colors.card,
              },
            ]}
          >
            {profile.imageUrl && !avatarFailed ? (
              <Image
                source={{ uri: profile.imageUrl }}
                style={[styles.avatarImg, { backgroundColor: colors.secondary }]}
                resizeMode="cover"
                onError={() => setAvatarFailed(true)}
                accessibilityLabel={`Profile picture of ${profile.username}`}
              />
            ) : (
              <View style={[styles.avatarImg, styles.fallback, { backgroundColor: colors.secondary }]}>
                <Text style={[styles.avatarInitials, { color: colors.primary }]}>
                  {profile.username.slice(0, 2).toUpperCase()}
                </Text>
              </View>
            )}
            {presence.kind === "online" ? (
              <View style={[styles.onlineDot, { borderColor: colors.card }]} />
            ) : null}
          </View>

          <View style={styles.identityText}>
            <View style={styles.nameRow}>
              <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
                {profile.username}
              </Text>
              {profile.verified ? (
                <Ionicons name="checkmark-circle" size={14} color="#3B82F6" />
              ) : null}
            </View>
            <View style={styles.locationRow}>
              {locationText ? (
                <Ionicons
                  name="location-outline"
                  size={10.5}
                  color={colors.mutedForeground}
                />
              ) : null}
              <Text style={[styles.location, { color: colors.mutedForeground }]} numberOfLines={1}>
                {locationText || "FindLove member"}
              </Text>
            </View>
          </View>
        </View>

        {/* Rounded Rose-Tinted Interest Pills (fixed height so grid rows align) */}
        <View
          style={styles.interests}
          accessibilityLabel={shownInterests.length ? `Interests: ${profile.interests.join(", ")}` : undefined}
        >
          {shownInterests.map((interest) => (
            <View
              key={interest}
              style={[
                styles.chip,
                {
                  backgroundColor: `${colors.primary}14`,
                  borderColor: `${colors.primary}26`,
                },
              ]}
            >
              <Text style={[styles.chipText, { color: colors.primary }]} numberOfLines={1}>
                {interest}
              </Text>
            </View>
          ))}
          {moreInterests > 0 ? (
            <View style={[styles.morePill, { backgroundColor: colors.secondary }]}>
              <Text style={[styles.more, { color: colors.mutedForeground }]}>+{moreInterests}</Text>
            </View>
          ) : null}
        </View>

        {/* Balanced Action Row: Primary Pill + Complementary Message Circle */}
        <View style={styles.actions}>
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
                  : `${status.label} ${profile.username}`
            }
            accessibilityState={{
              disabled: (isPending && !onCancelPending) || (isConnected && !onUnconnect),
            }}
            style={({ pressed }) => [
              styles.statusButton,
              {
                borderColor: statusStyle.border,
                backgroundColor: statusStyle.background,
                opacity: pressed ? 0.82 : 1,
              },
            ]}
          >
            <Ionicons name={status.icon} size={13.5} color={statusStyle.text} />
            <Text style={[styles.actionText, { color: statusStyle.text }]} numberOfLines={1}>
              {status.label}
            </Text>
          </Pressable>
          <Pressable
            onPress={handleMessage}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={`Message ${profile.username}`}
            style={({ pressed }) => [
              styles.messageButton,
              isConnected
                ? {
                    backgroundColor: colors.primary,
                    borderColor: colors.primary,
                  }
                : {
                    backgroundColor: `${colors.primary}16`,
                    borderColor: `${colors.primary}38`,
                  },
              { opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Ionicons
              name={isConnected ? "chatbubble-ellipses" : "chatbubble-ellipses-outline"}
              size={15}
              color={isConnected ? "#FFFFFF" : colors.primary}
            />
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
}

const MAX_CARD_INTERESTS = 2;

export const LoveProfileCard = memo(LoveProfileCardComponent);

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: 20,
    borderWidth: 1,
    overflow: "hidden",
    marginBottom: 11,
    shadowColor: "#000000",
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  coverWrap: {
    width: "100%",
    overflow: "hidden",
    position: "relative",
  },
  coverImage: {
    ...StyleSheet.absoluteFill,
  },
  coverTopRow: {
    position: "absolute",
    top: 8,
    left: 8,
    right: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  presencePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(0, 0, 0, 0.44)",
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
  },
  presenceDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  presenceText: {
    color: "#FFFFFF",
    fontSize: 9.5,
    fontFamily: "Inter_600SemiBold",
  },
  fallback: { alignItems: "center", justifyContent: "center" },
  body: {
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 10,
  },
  identityRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    minHeight: 34,
  },
  avatarRing: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 2.5,
    marginTop: -26,
    position: "relative",
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  avatarImg: {
    width: "100%",
    height: "100%",
    borderRadius: 23,
  },
  avatarInitials: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  onlineDot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#22C55E",
    borderWidth: 2,
  },
  identityText: {
    flex: 1,
    minWidth: 0,
    paddingBottom: 1,
  },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  name: { flexShrink: 1, fontSize: 13.5, fontFamily: "Inter_700Bold", letterSpacing: -0.2 },
  locationRow: { flexDirection: "row", alignItems: "center", gap: 2, marginTop: 1.5 },
  location: { flexShrink: 1, fontSize: 10.5, fontFamily: "Inter_500Medium" },
  interests: {
    height: 22,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 7,
    overflow: "hidden",
  },
  chip: {
    flexShrink: 1,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  chipText: { fontSize: 9.5, fontFamily: "Inter_600SemiBold" },
  morePill: {
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 2.5,
  },
  more: { fontSize: 9.5, fontFamily: "Inter_600SemiBold" },
  actions: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 },
  statusButton: {
    flex: 1,
    minWidth: 0,
    height: 34,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
  },
  messageButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  actionText: { flexShrink: 1, fontSize: 11.5, fontFamily: "Inter_700Bold" },
});
