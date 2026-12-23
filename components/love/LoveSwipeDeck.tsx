import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import * as Haptics from "@/utils/haptics";
import { LinearGradient } from "expo-linear-gradient";
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { MembershipBadge } from "@/components/love/MembershipBadge";
import type { LoveProfile } from "@/constants/loveProfiles";
import { useColors } from "@/hooks/useColors";
import { countryName } from "@/utils/findLoveProfile";

const VIVID_ROSE = "#FF1F6B";
const MAX_MOUNTED_CARDS = 3;
const PREFETCH_AHEAD = 5;

function formatLocation(profile: Pick<LoveProfile, "neighborhood" | "city" | "country">): string {
  const area = profile.neighborhood?.trim();
  const city = profile.city?.trim();
  const country = profile.country ? countryName(profile.country) : "";
  if (area && city && area.toLowerCase() !== city.toLowerCase()) {
    return `${area}, ${city}`;
  }
  return area || city || country || "FindLove member";
}

function formatPresence(profile: Pick<LoveProfile, "isOnline" | "lastActiveAt">): {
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

export interface LoveSwipeDeckProps {
  profiles: LoveProfile[];
  canUndo: boolean;
  /** Incrementing token triggered when the user taps Undo so the restored card flies smoothly back in. */
  undoToken: number;
  onConnect: (profile: LoveProfile) => void;
  onPass: (profile: LoveProfile) => void;
  onUndo: () => void;
  onMessage: (profile: LoveProfile) => void;
  onOpenProfile: (profile: LoveProfile) => void;
  onOpenMenu: (profile: LoveProfile) => void;
  /** Called when the loaded pool gets low so cursor pagination can prefetch silently. */
  onRunningLow?: () => void;
}

/**
 * Endless O(1)-memory Gesture Swipe Deck:
 * - Mounts at most 3 cards in the tree at any time (scales effortlessly to 100,000+ users).
 * - Synchronous `useLayoutEffect` handoff eliminates 1-frame flicker on card promotion.
 * - Swiping left rotates endlessly through the deck; Undo flies the previous card smoothly back in.
 * - Subtle living Ken Burns motion on the top portrait + smooth 3D stack depth & stamps.
 */
export function LoveSwipeDeck({
  profiles,
  canUndo,
  undoToken,
  onConnect,
  onPass,
  onUndo,
  onMessage,
  onOpenProfile,
  onOpenMenu,
  onRunningLow,
}: LoveSwipeDeckProps) {
  const colors = useColors();
  const rose = colors.primary ?? VIVID_ROSE;
  const { width, height: screenHeight } = useWindowDimensions();

  const cardWidth = Math.min(width - 32, 420);
  const cardHeight = Math.round(
    Math.min(Math.max(cardWidth * 1.18, 360), Math.max(380, screenHeight * 0.49))
  );
  const swipeThreshold = Math.min(cardWidth * 0.26, 108);
  const flyOutX = Math.max(width * 1.38, 540);

  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const grabScale = useSharedValue(1);
  const cardOpacity = useSharedValue(1);
  const portraitBreath = useSharedValue(0);
  const isLeaving = useSharedValue(false);

  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const lowWaterFiredFor = useRef<string | null>(null);
  const lastUndoTokenRef = useRef(undoToken);

  const topProfile = profiles[0];
  const visibleCards = profiles.slice(0, MAX_MOUNTED_CARDS);

  // Synchronous pre-paint reset when top card changes so there is ZERO 1-frame jump or blink.
  useLayoutEffect(() => {
    const isUndoReveal = undoToken !== lastUndoTokenRef.current;
    lastUndoTokenRef.current = undoToken;
    isLeaving.value = false;
    cardOpacity.value = 1;
    grabScale.value = 1;

    if (isUndoReveal) {
      // Smooth reverse fly-in from the left when bringing back the last passed card
      translateX.value = -cardWidth * 0.95;
      translateY.value = -12;
      translateX.value = withSpring(0, { damping: 18, stiffness: 210, mass: 0.85 });
      translateY.value = withSpring(0, { damping: 18, stiffness: 210, mass: 0.85 });
    } else {
      translateX.value = 0;
      translateY.value = 0;
    }
  }, [topProfile?.id, undoToken, cardWidth, translateX, translateY, grabScale, cardOpacity, isLeaving]);

  // Gentle living Ken Burns breathing motion on the active portrait
  useEffect(() => {
    if (!topProfile) return;
    portraitBreath.value = 0;
    portraitBreath.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 5400, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 5400, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      false
    );
  }, [topProfile?.id, portraitBreath]);

  // Prefetch the next 5 portraits in the background for instant zero-flicker reveal
  useEffect(() => {
    const upcoming = profiles.slice(0, PREFETCH_AHEAD);
    for (const p of upcoming) {
      const uri = p.backgroundImageUrl?.trim() || p.imageUrl?.trim();
      if (uri && uri.startsWith("http")) {
        void Image.prefetch(uri).catch(() => {});
      }
    }
  }, [profiles]);

  // Trigger silent background refresh when pool runs low
  useEffect(() => {
    if (!onRunningLow || profiles.length === 0 || profiles.length > 5) return;
    const key = `${profiles[0]?.id}:${profiles.length}`;
    if (lowWaterFiredFor.current === key) return;
    lowWaterFiredFor.current = key;
    onRunningLow();
  }, [profiles, onRunningLow]);

  const finishSwipe = useCallback(
    (direction: "left" | "right", profile: LoveProfile) => {
      if (Platform.OS !== "web") {
        if (direction === "right") {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        } else {
          void Haptics.selectionAsync().catch(() => {});
        }
      }
      if (direction === "right") {
        onConnect(profile);
      } else {
        onPass(profile);
      }
    },
    [onConnect, onPass]
  );

  const triggerProgrammaticSwipe = useCallback(
    (direction: "left" | "right") => {
      if (!topProfile || isLeaving.value) return;
      isLeaving.value = true;
      const targetX = direction === "right" ? flyOutX : -flyOutX;
      grabScale.value = withTiming(1.02, { duration: 120 });
      translateY.value = withTiming(-24, { duration: 280, easing: Easing.out(Easing.quad) });
      cardOpacity.value = withTiming(0.25, { duration: 280, easing: Easing.out(Easing.quad) });
      translateX.value = withTiming(
        targetX,
        { duration: 280, easing: Easing.bezier(0.22, 1, 0.36, 1) },
        (finished) => {
          if (finished) {
            runOnJS(finishSwipe)(direction, topProfile);
          }
        }
      );
    },
    [topProfile, isLeaving, flyOutX, grabScale, translateX, translateY, cardOpacity, finishSwipe]
  );

  const openTopProfile = useCallback(() => {
    if (!topProfile) return;
    onOpenProfile(topProfile);
  }, [topProfile, onOpenProfile]);

  const panGesture = Gesture.Pan()
    .activeOffsetX([-10, 10])
    .failOffsetY([-18, 18])
    .onBegin(() => {
      if (isLeaving.value) return;
      grabScale.value = withSpring(1.015, { damping: 20, stiffness: 280 });
    })
    .onUpdate((e) => {
      if (isLeaving.value) return;
      translateX.value = e.translationX;
      translateY.value = e.translationY * 0.22;
    })
    .onEnd((e) => {
      if (isLeaving.value || !topProfile) return;
      const shouldConnect =
        e.translationX > swipeThreshold || (e.velocityX > 650 && e.translationX > 24);
      const shouldPass =
        e.translationX < -swipeThreshold || (e.velocityX < -650 && e.translationX < -24);

      if (shouldConnect || shouldPass) {
        const direction = shouldConnect ? "right" : "left";
        const targetX = shouldConnect ? flyOutX : -flyOutX;
        isLeaving.value = true;
        cardOpacity.value = withTiming(0.2, { duration: 240, easing: Easing.out(Easing.quad) });
        translateY.value = withTiming(e.translationY * 0.35 - 18, {
          duration: 240,
          easing: Easing.out(Easing.quad),
        });
        translateX.value = withTiming(
          targetX,
          { duration: 240, easing: Easing.out(Easing.cubic) },
          (finished) => {
            if (finished) runOnJS(finishSwipe)(direction, topProfile);
          }
        );
        return;
      }

      grabScale.value = withSpring(1, { damping: 18, stiffness: 240 });
      translateX.value = withSpring(0, { damping: 16, stiffness: 220, mass: 0.8 });
      translateY.value = withSpring(0, { damping: 16, stiffness: 220, mass: 0.8 });
    })
    .onFinalize(() => {
      if (!isLeaving.value) {
        grabScale.value = withSpring(1, { damping: 18, stiffness: 240 });
      }
    });

  const tapGesture = Gesture.Tap()
    .maxDistance(10)
    .onEnd((_e, success) => {
      if (success && !isLeaving.value && Math.abs(translateX.value) < 6) {
        runOnJS(openTopProfile)();
      }
    });

  const composedGesture = Gesture.Exclusive(panGesture, tapGesture);

  // Smooth native-thread transition styles for all 3 visible layers of the stack
  const topCardStyle = useAnimatedStyle(() => {
    const rotateDeg = interpolate(
      translateX.value,
      [-240, 0, 240],
      [-14, 0, 14],
      Extrapolation.CLAMP
    );
    return {
      opacity: cardOpacity.value,
      transform: [
        { translateX: translateX.value },
        { translateY: translateY.value },
        { rotate: `${rotateDeg}deg` },
        { scale: grabScale.value },
      ],
    };
  });

  const secondCardStyle = useAnimatedStyle(() => {
    const progress = interpolate(
      Math.abs(translateX.value),
      [0, swipeThreshold * 1.4],
      [0, 1],
      Extrapolation.CLAMP
    );
    return {
      opacity: interpolate(progress, [0, 1], [0.74, 1]),
      transform: [
        { scale: interpolate(progress, [0, 1], [0.93, 1]) },
        { translateY: interpolate(progress, [0, 1], [15, 0]) },
      ],
    };
  });

  const thirdCardStyle = useAnimatedStyle(() => {
    const progress = interpolate(
      Math.abs(translateX.value),
      [0, swipeThreshold * 1.4],
      [0, 1],
      Extrapolation.CLAMP
    );
    return {
      opacity: interpolate(progress, [0, 1], [0.34, 0.74]),
      transform: [
        { scale: interpolate(progress, [0, 1], [0.87, 0.93]) },
        { translateY: interpolate(progress, [0, 1], [28, 15]) },
      ],
    };
  });

  const portraitBreathStyle = useAnimatedStyle(() => {
    const scale = interpolate(portraitBreath.value, [0, 1], [1, 1.05]);
    const driftY = interpolate(portraitBreath.value, [0, 1], [0, -6]);
    return {
      transform: [{ scale }, { translateY: driftY }],
    };
  });

  const connectStampStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateX.value, [22, swipeThreshold * 0.9], [0, 1], Extrapolation.CLAMP),
    transform: [
      {
        scale: interpolate(
          translateX.value,
          [22, swipeThreshold],
          [0.82, 1.02],
          Extrapolation.CLAMP
        ),
      },
      { rotate: "-10deg" },
    ],
  }));

  const passStampStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      translateX.value,
      [-swipeThreshold * 0.9, -22],
      [1, 0],
      Extrapolation.CLAMP
    ),
    transform: [
      {
        scale: interpolate(
          translateX.value,
          [-swipeThreshold, -22],
          [1.02, 0.82],
          Extrapolation.CLAMP
        ),
      },
      { rotate: "10deg" },
    ],
  }));

  // Subtle tint glow along card border while swiping right (Rose) or left (cool slate)
  const connectGlowOverlay = useAnimatedStyle(() => ({
    opacity: interpolate(translateX.value, [20, swipeThreshold * 1.2], [0, 0.22], Extrapolation.CLAMP),
  }));

  const passGlowOverlay = useAnimatedStyle(() => ({
    opacity: interpolate(
      translateX.value,
      [-swipeThreshold * 1.2, -20],
      [0.24, 0],
      Extrapolation.CLAMP
    ),
  }));

  if (!topProfile) return null;

  return (
    <View style={styles.root}>
      {/* O(1) Stacked Card Stage (only 3 cards mounted in DOM at any scale) */}
      <View style={[styles.stage, { width: cardWidth, height: cardHeight + 22 }]}>
        {[...visibleCards].reverse().map((profile, revIdx) => {
          const stackIndex = visibleCards.length - 1 - revIdx;
          const isTop = stackIndex === 0;
          const cardAnimStyle =
            stackIndex === 0
              ? topCardStyle
              : stackIndex === 1
                ? secondCardStyle
                : thirdCardStyle;

          const photoUri = profile.backgroundImageUrl?.trim() || profile.imageUrl?.trim() || "";
          const failed = !!failedImages[profile.id];
          const presence = formatPresence(profile);
          const location = formatLocation(profile);
          const summary = profile.bio?.trim() || profile.occupation?.trim() || "";
          const chips = profile.interests.slice(0, 3);
          const topPill = presence.online
            ? "Online now"
            : profile.relationshipGoal?.trim() || presence.label || null;

          const cardNode = (
            <Animated.View
              key={profile.id}
              pointerEvents={isTop ? "auto" : "none"}
              style={[
                styles.card,
                {
                  width: cardWidth,
                  height: cardHeight,
                  zIndex: MAX_MOUNTED_CARDS - stackIndex,
                },
                cardAnimStyle,
              ]}
            >
              {photoUri && !failed ? (
                <Animated.View style={[StyleSheet.absoluteFill, isTop && portraitBreathStyle]}>
                  <Image
                    source={{ uri: photoUri }}
                    style={styles.cardImage}
                    resizeMode="cover"
                    onError={() =>
                      setFailedImages((prev) => ({ ...prev, [profile.id]: true }))
                    }
                  />
                </Animated.View>
              ) : (
                <View style={[styles.cardImage, styles.fallback]}>
                  <Text style={[styles.initials, { color: rose }]}>
                    {profile.username.slice(0, 2).toUpperCase()}
                  </Text>
                </View>
              )}

              {/* Subtle Top Vignette & Rich Bottom Obsidian Fade */}
              <LinearGradient
                colors={["rgba(7, 7, 11, 0.42)", "rgba(7, 7, 11, 0)"]}
                style={styles.topScrim}
                pointerEvents="none"
              />
              <LinearGradient
                colors={[
                  "rgba(7, 7, 11, 0)",
                  "rgba(7, 7, 11, 0.36)",
                  "rgba(7, 7, 11, 0.86)",
                  "rgba(7, 7, 11, 0.96)",
                ]}
                locations={[0, 0.42, 0.78, 1]}
                style={styles.bottomScrim}
                pointerEvents="none"
              />

              {/* Subtle directional swipe tint wash */}
              {isTop ? (
                <>
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      StyleSheet.absoluteFill,
                      { backgroundColor: rose },
                      connectGlowOverlay,
                    ]}
                  />
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      StyleSheet.absoluteFill,
                      { backgroundColor: "#07070B" },
                      passGlowOverlay,
                    ]}
                  />
                </>
              ) : null}

              {/* Top Overlay: Presence/Goal Pill + Private Badge + Options */}
              <View style={styles.topRow}>
                {topPill ? (
                  <View style={styles.glassPill}>
                    {Platform.OS === "ios" ? (
                      <BlurView
                        intensity={36}
                        tint="systemUltraThinMaterialDark"
                        style={StyleSheet.absoluteFill}
                      />
                    ) : null}
                    {presence.online ? (
                      <View style={styles.onlineDot} />
                    ) : (
                      <Ionicons name="heart" size={11} color={colors.accent} />
                    )}
                    <Text style={styles.glassPillText} numberOfLines={1}>
                      {topPill}
                    </Text>
                  </View>
                ) : (
                  <View />
                )}

                <View style={styles.topRight}>
                  <MembershipBadge type={profile.accountType} size="sm" iconOnly />
                  {isTop ? (
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation();
                        onOpenMenu(profile);
                      }}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel={`More options for ${profile.username}`}
                      style={({ pressed }) => [
                        styles.moreBtn,
                        { opacity: pressed ? 0.72 : 1 },
                      ]}
                    >
                      <Ionicons name="ellipsis-horizontal" size={17} color="#FFFFFF" />
                    </Pressable>
                  ) : null}
                </View>
              </View>

              {/* Dynamic Swipe Stamps */}
              {isTop ? (
                <>
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      styles.stampBase,
                      styles.connectStamp,
                      { borderColor: rose },
                      connectStampStyle,
                    ]}
                  >
                    <Ionicons name="person-add" size={18} color="#FFFFFF" />
                    <Text style={styles.connectStampText}>CONNECT</Text>
                  </Animated.View>

                  <Animated.View
                    pointerEvents="none"
                    style={[styles.stampBase, styles.passStamp, passStampStyle]}
                  >
                    <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
                    <Text style={styles.passStampText}>NEXT</Text>
                  </Animated.View>
                </>
              ) : null}

              {/* Clean Editorial Identity anchored at the bottom of the portrait */}
              <View style={styles.bottomIdentity} pointerEvents="none">
                <View style={styles.locationRow}>
                  <Ionicons name="location-outline" size={13.5} color="rgba(255, 255, 255, 0.84)" />
                  <Text style={styles.locationText} numberOfLines={1}>
                    {location}
                  </Text>
                </View>

                <View style={styles.nameRow}>
                  <Text style={styles.nameText} numberOfLines={1}>
                    {profile.username}
                  </Text>
                  {profile.verified ? (
                    <View style={[styles.verifiedDot, { backgroundColor: rose }]}>
                      <Ionicons name="checkmark" size={12} color="#FFFFFF" />
                    </View>
                  ) : null}
                </View>

                {summary ? (
                  <Text style={styles.summaryText} numberOfLines={2}>
                    {summary}
                  </Text>
                ) : null}

                {chips.length > 0 ? (
                  <View style={styles.chipRow}>
                    {chips.map((interest) => (
                      <View key={interest} style={styles.chip}>
                        <Text style={styles.chipText} numberOfLines={1}>
                          {interest}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            </Animated.View>
          );

          return isTop ? (
            <GestureDetector key={profile.id} gesture={composedGesture}>
              {cardNode}
            </GestureDetector>
          ) : (
            cardNode
          );
        })}
      </View>

      {/* Clean Floating Controls underneath the Stack: Undo · Next · Connect (person-add) · Message */}
      <View style={styles.controlsRow}>
        <Pressable
          onPress={() => {
            if (!canUndo) return;
            if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => {});
            onUndo();
          }}
          disabled={!canUndo}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Previous profile"
          style={({ pressed }) => [
            styles.smallCircleBtn,
            {
              opacity: !canUndo ? 0.30 : pressed ? 0.75 : 1,
              transform: [{ scale: pressed && canUndo ? 0.92 : 1 }],
            },
          ]}
        >
          <Ionicons name="arrow-undo" size={19} color="rgba(255, 255, 255, 0.86)" />
        </Pressable>

        <Pressable
          onPress={() => triggerProgrammaticSwipe("left")}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Next profile after ${topProfile.username}`}
          style={({ pressed }) => [
            styles.mediumCircleBtn,
            styles.passCircleBtn,
            {
              opacity: pressed ? 0.78 : 1,
              transform: [{ scale: pressed ? 0.92 : 1 }],
            },
          ]}
        >
          <Ionicons name="close" size={26} color="#FFFFFF" />
        </Pressable>

        <Pressable
          onPress={() => triggerProgrammaticSwipe("right")}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Connect with ${topProfile.username}`}
          style={({ pressed }) => [
            styles.heroConnectBtn,
            {
              backgroundColor: rose,
              shadowColor: rose,
              opacity: pressed ? 0.86 : 1,
              transform: [{ scale: pressed ? 0.93 : 1 }],
            },
          ]}
        >
          <Ionicons name="person-add" size={26} color="#FFFFFF" />
        </Pressable>

        <Pressable
          onPress={() => onMessage(topProfile)}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Message ${topProfile.username}`}
          style={({ pressed }) => [
            styles.smallCircleBtn,
            styles.messageCircleBtn,
            {
              opacity: pressed ? 0.78 : 1,
              transform: [{ scale: pressed ? 0.92 : 1 }],
            },
          ]}
        >
          <Ionicons name="chatbubble-ellipses-outline" size={20} color={rose} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: "100%",
    alignItems: "center",
    paddingTop: 4,
    gap: 14,
  },
  stage: {
    position: "relative",
    alignItems: "center",
    justifyContent: "flex-start",
  },
  card: {
    position: "absolute",
    top: 0,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.13)",
    overflow: "hidden",
    backgroundColor: "#12131B",
    shadowColor: "#000000",
    shadowOpacity: 0.48,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  cardImage: {
    width: "100%",
    height: "100%",
  },
  fallback: {
    backgroundColor: "#151621",
    alignItems: "center",
    justifyContent: "center",
  },
  initials: {
    fontSize: 58,
    fontFamily: "Inter_700Bold",
  },
  topScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 92,
  },
  bottomScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: "58%",
  },
  topRow: {
    position: "absolute",
    top: 14,
    left: 14,
    right: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  glassPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(14, 15, 23, 0.56)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.24)",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    overflow: "hidden",
    maxWidth: "70%",
  },
  onlineDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: "#22C55E",
  },
  glassPillText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  topRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  moreBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(14, 15, 23, 0.56)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.24)",
    alignItems: "center",
    justifyContent: "center",
  },
  stampBase: {
    position: "absolute",
    top: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 2,
  },
  connectStamp: {
    left: 20,
    backgroundColor: "rgba(255, 31, 107, 0.90)",
  },
  connectStampText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: 1.4,
  },
  passStamp: {
    right: 20,
    borderColor: "rgba(255, 255, 255, 0.62)",
    backgroundColor: "rgba(15, 16, 24, 0.84)",
  },
  passStampText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: 1.4,
  },
  bottomIdentity: {
    position: "absolute",
    left: 18,
    right: 18,
    bottom: 18,
    gap: 6,
  },
  locationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  locationText: {
    flexShrink: 1,
    color: "rgba(255, 255, 255, 0.86)",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  nameText: {
    flexShrink: 1,
    color: "#FFFFFF",
    fontSize: 27,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.6,
  },
  verifiedDot: {
    width: 21,
    height: 21,
    borderRadius: 10.5,
    alignItems: "center",
    justifyContent: "center",
  },
  summaryText: {
    color: "rgba(255, 255, 255, 0.80)",
    fontSize: 13.5,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 2,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
  },
  chipText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
    paddingTop: 2,
  },
  smallCircleBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  mediumCircleBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  passCircleBtn: {
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderColor: "rgba(255, 255, 255, 0.16)",
  },
  heroConnectBtn: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    borderColor: "rgba(255, 145, 185, 0.45)",
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.48,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  messageCircleBtn: {
    backgroundColor: "rgba(255, 31, 107, 0.14)",
    borderColor: "rgba(255, 31, 107, 0.36)",
  },
});
