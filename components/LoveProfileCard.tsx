import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Image,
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
  /** Computed by the Home grid so 4 full cards (2x2) fit in the viewport at once. */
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

function LoveProfileCardComponent({
  profile,
  connectionStatus,
  coverHeight = 114,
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

  // Synchronized slideshow switch:
  // All visible cards switch at the exact same instant whenever the shared `slideshowTick` increments,
  // while still choosing an unpredictable next photo and varied transition animation.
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
        useNativeDriver: true,
      }),
      Animated.timing(motionAnim, {
        toValue: 1,
        duration: 750,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]);
    activeAnimRef.current = composite;
    composite.start(({ finished }) => {
      if (finished) setPreviousIndex(null);
    });
  }, [slideshowTick, backgroundPhotos.length, fadeAnim, motionAnim]);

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
              outputRange: [1.12, 1],
            }),
          },
        ];
      case "fadeZoomOut":
        return [
          {
            scale: motionAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [0.94, 1],
            }),
          },
        ];
      case "slideLeft":
        return [
          {
            translateX: motionAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [20, 0],
            }),
          },
        ];
      case "slideRight":
        return [
          {
            translateX: motionAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [-20, 0],
            }),
          },
        ];
      case "slideUp":
        return [
          {
            translateY: motionAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [14, 0],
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

  // The card is narrow, so it shows two interests and a count of the rest.
  const shownInterests = profile.interests.slice(0, MAX_CARD_INTERESTS);
  const moreInterests = profile.interests.length - shownInterests.length;

  // Connect → Pending → Connected, or Accept when they asked first.
  const status = isConnected
    ? { icon: "checkmark" as const, label: "Connected" }
    : isPending
      ? { icon: "time-outline" as const, label: "Pending" }
      : isReceived
        ? { icon: "checkmark" as const, label: "Accept" }
        : { icon: "person-add-outline" as const, label: "Connect" };
  const statusStyle = isConnected
    ? { background: colors.glass, border: colors.primary, text: colors.primary }
    : isPending
      ? { background: "transparent", border: colors.border, text: colors.mutedForeground }
      : { background: colors.primary, border: colors.primary, text: "#FFFFFF" };

  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`View ${profile.username}'s profile`}
      // A slight press-in shows the whole card opens the profile.
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.border, transform: [{ scale: pressed ? 0.97 : 1 }] },
      ]}
    >
      {/* Auto-switching Background Cover Image */}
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

        {/* Subtle gradient scrim so overlay elements stay crisp */}
        <LinearGradient
          colors={["rgba(0,0,0,0.22)", "rgba(0,0,0,0)", "rgba(0,0,0,0.42)"]}
          locations={[0, 0.45, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />

        {/* Top overlay: multi-photo dots on left + membership badge on right */}
        <View style={styles.coverTopRow} pointerEvents="none">
          {backgroundPhotos.length > 1 ? (
            <View style={styles.photoDots}>
              {backgroundPhotos.slice(0, 5).map((uri, idx) => {
                const isCurrent = idx === activeIndex % Math.min(backgroundPhotos.length, 5);
                return (
                  <View
                    key={`${uri}-${idx}`}
                    style={[
                      styles.photoDot,
                      isCurrent ? styles.photoDotActive : styles.photoDotInactive,
                    ]}
                  />
                );
              })}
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
          <View style={[styles.avatarRing, { backgroundColor: colors.card, borderColor: colors.card }]}>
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
            {profile.isOnline ? (
              <View style={[styles.onlineDot, { borderColor: colors.card }]} />
            ) : null}
          </View>

          <View style={styles.identityText}>
            <View style={styles.nameRow}>
              <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
                {profile.username}
              </Text>
              {profile.verified ? <Ionicons name="checkmark-circle" size={13} color="#3B82F6" /> : null}
            </View>
            <Text style={[styles.location, { color: colors.mutedForeground }]} numberOfLines={1}>
              {profile.city}
            </Text>
          </View>
        </View>

        {/* Fixed height, even when empty, so cards in a row line up. */}
        <View
          style={styles.interests}
          accessibilityLabel={shownInterests.length ? `Interests: ${profile.interests.join(", ")}` : undefined}
        >
          {shownInterests.map((interest) => (
            <View key={interest} style={[styles.chip, { backgroundColor: colors.secondary }]}>
              <Text style={[styles.chipText, { color: colors.primary }]} numberOfLines={1}>
                {interest}
              </Text>
            </View>
          ))}
          {moreInterests > 0 ? (
            <Text style={[styles.more, { color: colors.mutedForeground }]}>+{moreInterests}</Text>
          ) : null}
        </View>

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
                ? `Unconnect from ${profile.username}`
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
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Ionicons name={status.icon} size={13} color={statusStyle.text} />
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
              { backgroundColor: colors.primary, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Ionicons name="chatbubble-outline" size={14} color="#FFFFFF" />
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
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    marginBottom: 10,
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
    top: 7,
    left: 7,
    right: 7,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  photoDots: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "rgba(0,0,0,0.34)",
    paddingHorizontal: 5,
    paddingVertical: 3,
    borderRadius: 99,
  },
  photoDot: {
    height: 4,
    borderRadius: 2,
  },
  photoDotActive: {
    width: 11,
    backgroundColor: "#FFFFFF",
  },
  photoDotInactive: {
    width: 4,
    backgroundColor: "rgba(255,255,255,0.5)",
  },
  fallback: { alignItems: "center", justifyContent: "center" },
  body: {
    paddingHorizontal: 8,
    paddingTop: 5,
    paddingBottom: 8,
  },
  identityRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 7,
    minHeight: 32,
  },
  avatarRing: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 2.5,
    marginTop: -24,
    position: "relative",
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  avatarImg: {
    width: "100%",
    height: "100%",
    borderRadius: 21,
  },
  avatarInitials: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  onlineDot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 11,
    height: 11,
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
  name: { flexShrink: 1, fontSize: 13, fontFamily: "Inter_700Bold", letterSpacing: -0.2 },
  location: { fontSize: 10.5, fontFamily: "Inter_500Medium", marginTop: 1 },
  interests: {
    height: 19,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 6,
    overflow: "hidden",
  },
  chip: { flexShrink: 1, borderRadius: 7, paddingHorizontal: 6, paddingVertical: 2 },
  chipText: { fontSize: 9.5, fontFamily: "Inter_600SemiBold" },
  more: { fontSize: 9.5, fontFamily: "Inter_600SemiBold" },
  actions: { flexDirection: "row", gap: 5, marginTop: 7 },
  statusButton: {
    flex: 1,
    minWidth: 0,
    minHeight: 32,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 4,
  },
  messageButton: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  actionText: { flexShrink: 1, fontSize: 11, fontFamily: "Inter_600SemiBold" },
});
