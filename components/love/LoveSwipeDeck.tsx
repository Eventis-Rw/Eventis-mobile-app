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
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { LoveVerifiedBadge } from "@/components/love/MembershipBadge";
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

function isOnlineNow(profile: Pick<LoveProfile, "isOnline" | "lastActiveAt">): boolean {
  const at = profile.lastActiveAt ? Date.parse(profile.lastActiveAt) : Number.NaN;
  if (!Number.isNaN(at)) {
    return Date.now() - at <= 5 * 60 * 1000;
  }
  return Boolean(profile.isOnline);
}

export interface LoveSwipeDeckProps {
  profiles: LoveProfile[];
  canUndo: boolean;
  /** Incrementing token triggered when the user taps Undo so the restored card flies smoothly back in. */
  undoToken: number;
  /** Available vertical space above the tab bar so the card and action row always fit without clipping. */
  availableHeight?: number;
  /** Resolves false if the request was blocked/cancelled/failed so the card springs cleanly back. */
  onConnect: (profile: LoveProfile) => Promise<boolean> | boolean | void;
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
 * - Mounts at most 3 cards in the tree at any time.
 * - Fits cleanly inside the measured viewport height so controls never clip behind the floating tab bar.
 * - Recovers smoothly if Connect is blocked/failed or if only 1 profile remains (never freezes off-screen).
 */
export function LoveSwipeDeck({
  profiles,
  canUndo,
  undoToken,
  availableHeight,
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

  const cardWidth = Math.min(width - 28, 420);
  // Reserve 96pt for stack depth (14), gap (14), controls row (58), and subtle vertical margin (10).
  const maxPortraitHeight = Math.round(cardWidth * 1.32);
  const fallbackHeight = Math.round(
    Math.min(Math.max(cardWidth * 1.14, 340), Math.max(350, screenHeight * 0.48)),
  );
  const cardHeight =
    availableHeight && availableHeight > 220
      ? Math.round(Math.min(Math.max(availableHeight - 96, 260), maxPortraitHeight))
      : fallbackHeight;

  const swipeThreshold = Math.min(cardWidth * 0.26, 108);
  const flyOutX = Math.max(width * 1.35, 520);

  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const grabScale = useSharedValue(1);
  const cardOpacity = useSharedValue(1);
  const isLeaving = useSharedValue(false);

  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const lowWaterFiredFor = useRef<string | null>(null);
  const lastUndoTokenRef = useRef(undoToken);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const topProfile = profiles[0];
  const visibleCards = profiles.slice(0, MAX_MOUNTED_CARDS);
  const hasMultipleCards = profiles.length > 1;

  const snapBackToCenter = useCallback(() => {
    isLeaving.value = false;
    cardOpacity.value = withTiming(1, { duration: 180 });
    grabScale.value = withSpring(1, { damping: 18, stiffness: 240 });
    translateX.value = withSpring(0, { damping: 17, stiffness: 220, mass: 0.85 });
    translateY.value = withSpring(0, { damping: 17, stiffness: 220, mass: 0.85 });
  }, [isLeaving, cardOpacity, grabScale, translateX, translateY]);

  // Synchronous pre-paint reset when top card changes so there is zero 1-frame flicker.
  useLayoutEffect(() => {
    const isUndoReveal = undoToken !== lastUndoTokenRef.current;
    lastUndoTokenRef.current = undoToken;
    isLeaving.value = false;
    cardOpacity.value = 1;
    grabScale.value = 1;

    if (isUndoReveal) {
      translateX.value = -cardWidth * 0.92;
      translateY.value = -10;
      translateX.value = withSpring(0, { damping: 18, stiffness: 210, mass: 0.85 });
      translateY.value = withSpring(0, { damping: 18, stiffness: 210, mass: 0.85 });
    } else {
      translateX.value = 0;
      translateY.value = 0;
    }
  }, [topProfile?.id, undoToken, cardWidth, translateX, translateY, grabScale, cardOpacity, isLeaving]);

  // Prefetch the next 5 portraits in the background for instant zero-flicker reveal.
  useEffect(() => {
    const upcoming = profiles.slice(0, PREFETCH_AHEAD);
    for (const p of upcoming) {
      const uri = p.backgroundImageUrl?.trim() || p.imageUrl?.trim();
      if (uri && uri.startsWith("http")) {
        void Image.prefetch(uri).catch(() => {});
      }
    }
  }, [profiles]);

  // Trigger silent background refresh when pool runs low.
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
        Promise.resolve(onConnect(profile))
          .then((result) => {
            if (!mountedRef.current) return;
            // If Connect was blocked (upgrade/verify prompt) or failed, bring the card cleanly back.
            if (result === false) {
              snapBackToCenter();
            }
          })
          .catch(() => {
            if (mountedRef.current) snapBackToCenter();
          });
      } else {
        onPass(profile);
      }
    },
    [onConnect, onPass, snapBackToCenter],
  );

  const triggerProgrammaticSwipe = useCallback(
    (direction: "left" | "right") => {
      if (!topProfile || isLeaving.value) return;
      if (direction === "left" && !hasMultipleCards) {
        if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => {});
        translateX.value = withSpring(0, { damping: 14, stiffness: 240, velocity: -520 });
        return;
      }
      isLeaving.value = true;
      const targetX = direction === "right" ? flyOutX : -flyOutX;
      grabScale.value = withTiming(1.015, { duration: 110 });
      translateY.value = withTiming(-20, { duration: 250, easing: Easing.out(Easing.quad) });
      cardOpacity.value = withTiming(0.25, { duration: 250, easing: Easing.out(Easing.quad) });
      translateX.value = withTiming(
        targetX,
        { duration: 250, easing: Easing.bezier(0.22, 1, 0.36, 1) },
        (finished) => {
          if (finished) {
            runOnJS(finishSwipe)(direction, topProfile);
          }
        },
      );
    },
    [topProfile, hasMultipleCards, isLeaving, flyOutX, grabScale, translateX, translateY, cardOpacity, finishSwipe],
  );

  const openTopProfile = useCallback(() => {
    if (!topProfile) return;
    onOpenProfile(topProfile);
  }, [topProfile, onOpenProfile]);

  const panGesture = Gesture.Pan()
    .activeOffsetX([-10, 10])
    .failOffsetY([-22, 22])
    .onBegin(() => {
      if (isLeaving.value) return;
      grabScale.value = withSpring(1.01, { damping: 20, stiffness: 280 });
    })
    .onUpdate((e) => {
      if (isLeaving.value) return;
      translateX.value = e.translationX;
      translateY.value = e.translationY * 0.2;
    })
    .onEnd((e) => {
      if (isLeaving.value || !topProfile) return;
      const shouldConnect =
        e.translationX > swipeThreshold || (e.velocityX > 650 && e.translationX > 24);
      const shouldPass =
        hasMultipleCards &&
        (e.translationX < -swipeThreshold || (e.velocityX < -650 && e.translationX < -24));

      if (shouldConnect || shouldPass) {
        const direction = shouldConnect ? "right" : "left";
        const targetX = shouldConnect ? flyOutX : -flyOutX;
        isLeaving.value = true;
        cardOpacity.value = withTiming(0.2, { duration: 230, easing: Easing.out(Easing.quad) });
        translateY.value = withTiming(e.translationY * 0.32 - 16, {
          duration: 230,
          easing: Easing.out(Easing.quad),
        });
        translateX.value = withTiming(
          targetX,
          { duration: 230, easing: Easing.out(Easing.cubic) },
          (finished) => {
            if (finished) runOnJS(finishSwipe)(direction, topProfile);
          },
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

  const topCardStyle = useAnimatedStyle(() => {
    const rotateDeg = interpolate(
      translateX.value,
      [-240, 0, 240],
      [-12, 0, 12],
      Extrapolation.CLAMP,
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
      Extrapolation.CLAMP,
    );
    return {
      opacity: interpolate(progress, [0, 1], [0.72, 1]),
      transform: [
        { scale: interpolate(progress, [0, 1], [0.95, 1]) },
        { translateY: interpolate(progress, [0, 1], [10, 0]) },
      ],
    };
  });

  const thirdCardStyle = useAnimatedStyle(() => {
    const progress = interpolate(
      Math.abs(translateX.value),
      [0, swipeThreshold * 1.4],
      [0, 1],
      Extrapolation.CLAMP,
    );
    return {
      opacity: interpolate(progress, [0, 1], [0.3, 0.72]),
      transform: [
        { scale: interpolate(progress, [0, 1], [0.9, 0.95]) },
        { translateY: interpolate(progress, [0, 1], [18, 10]) },
      ],
    };
  });

  const connectStampStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateX.value, [24, swipeThreshold * 0.9], [0, 1], Extrapolation.CLAMP),
    transform: [
      {
        scale: interpolate(
          translateX.value,
          [24, swipeThreshold],
          [0.86, 1],
          Extrapolation.CLAMP,
        ),
      },
      { rotate: "-8deg" },
    ],
  }));

  const passStampStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      translateX.value,
      [-swipeThreshold * 0.9, -24],
      [1, 0],
      Extrapolation.CLAMP,
    ),
    transform: [
      {
        scale: interpolate(
          translateX.value,
          [-swipeThreshold, -24],
          [1, 0.86],
          Extrapolation.CLAMP,
        ),
      },
      { rotate: "8deg" },
    ],
  }));

  const connectGlowOverlay = useAnimatedStyle(() => ({
    opacity: interpolate(translateX.value, [20, swipeThreshold * 1.2], [0, 0.18], Extrapolation.CLAMP),
  }));

  const passGlowOverlay = useAnimatedStyle(() => ({
    opacity: interpolate(
      translateX.value,
      [-swipeThreshold * 1.2, -20],
      [0.2, 0],
      Extrapolation.CLAMP,
    ),
  }));

  if (!topProfile) return null;

  return (
    <View style={styles.root}>
      {/* O(1) Stacked Card Stage */}
      <View style={[styles.stage, { width: cardWidth, height: cardHeight + 14 }]}>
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
          const online = isOnlineNow(profile);
          const location = formatLocation(profile);
          const summary = profile.bio?.trim() || profile.occupation?.trim() || "";
          const chips = profile.interests.slice(0, 3);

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
                <Image
                  source={{ uri: photoUri }}
                  style={styles.cardImage}
                  resizeMode="cover"
                  onError={() =>
                    setFailedImages((prev) => ({ ...prev, [profile.id]: true }))
                  }
                />
              ) : (
                <View style={[styles.cardImage, styles.fallback]}>
                  <Text style={[styles.initials, { color: rose }]}>
                    {profile.username.slice(0, 2).toUpperCase()}
                  </Text>
                </View>
              )}

              {/* Subtle Top Vignette & Rich Bottom Scrim */}
              <LinearGradient
                colors={["rgba(7, 7, 11, 0.36)", "rgba(7, 7, 11, 0)"]}
                style={styles.topScrim}
                pointerEvents="none"
              />
              <LinearGradient
                colors={[
                  "rgba(7, 7, 11, 0)",
                  "rgba(7, 7, 11, 0.32)",
                  "rgba(7, 7, 11, 0.84)",
                  "rgba(7, 7, 11, 0.96)",
                ]}
                locations={[0, 0.44, 0.78, 1]}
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

              {/* Minimal Top Row: Online indicator (only when online) + Overflow Menu */}
              <View style={styles.topRow}>
                {online ? (
                  <View style={styles.onlinePill}>
                    {Platform.OS === "ios" ? (
                      <BlurView
                        intensity={30}
                        tint="systemUltraThinMaterialDark"
                        style={StyleSheet.absoluteFill}
                      />
                    ) : null}
                    <View style={styles.onlineDot} />
                    <Text style={styles.onlinePillText}>Online</Text>
                  </View>
                ) : (
                  <View />
                )}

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

              {/* Dynamic Swipe Stamps */}
              {isTop ? (
                <>
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      styles.stampBase,
                      styles.connectStamp,
                      { backgroundColor: rose },
                      connectStampStyle,
                    ]}
                  >
                    <Ionicons name="person-add" size={15} color="#FFFFFF" />
                    <Text style={styles.stampText}>CONNECT</Text>
                  </Animated.View>

                  {hasMultipleCards ? (
                    <Animated.View
                      pointerEvents="none"
                      style={[styles.stampBase, styles.passStamp, passStampStyle]}
                    >
                      <Text style={styles.stampText}>NEXT</Text>
                      <Ionicons name="arrow-forward" size={15} color="#FFFFFF" />
                    </Animated.View>
                  ) : null}
                </>
              ) : null}

              {/* Editorial Identity Anchored at Bottom */}
              <View style={styles.bottomIdentity} pointerEvents="none">
                <View style={styles.nameRow}>
                  <Text style={styles.nameText} numberOfLines={1}>
                    {profile.username}
                  </Text>
                  {profile.verified ? (
                    <LoveVerifiedBadge type={profile.accountType} size="md" />
                  ) : null}
                </View>

                <View style={styles.locationRow}>
                  <Ionicons name="location-outline" size={13} color="rgba(255, 255, 255, 0.78)" />
                  <Text style={styles.locationText} numberOfLines={1}>
                    {location}
                  </Text>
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

      {/* Balanced 4-Button Tactile Control Bar */}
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
              opacity: !canUndo ? 0.28 : pressed ? 0.72 : 1,
              transform: [{ scale: pressed && canUndo ? 0.92 : 1 }],
            },
          ]}
        >
          <Ionicons name="arrow-undo" size={18} color="rgba(255, 255, 255, 0.86)" />
        </Pressable>

        <Pressable
          onPress={() => triggerProgrammaticSwipe("left")}
          disabled={!hasMultipleCards}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Next profile after ${topProfile.username}`}
          style={({ pressed }) => [
            styles.mediumCircleBtn,
            {
              opacity: !hasMultipleCards ? 0.34 : pressed ? 0.78 : 1,
              transform: [{ scale: pressed && hasMultipleCards ? 0.92 : 1 }],
            },
          ]}
        >
          <Ionicons name="close" size={24} color="#FFFFFF" />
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
          <Ionicons name="person-add" size={24} color="#FFFFFF" />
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
              opacity: pressed ? 0.76 : 1,
              transform: [{ scale: pressed ? 0.92 : 1 }],
            },
          ]}
        >
          <Ionicons name="chatbubble-ellipses-outline" size={19} color="#FFFFFF" />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: "100%",
    alignItems: "center",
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
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
    overflow: "hidden",
    backgroundColor: "#12131B",
    shadowColor: "#000000",
    shadowOpacity: 0.38,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 7,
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
    fontSize: 54,
    fontFamily: "Inter_700Bold",
  },
  topScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 82,
  },
  bottomScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: "56%",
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
  onlinePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(14, 15, 23, 0.54)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    overflow: "hidden",
  },
  onlineDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.25,
    backgroundColor: "#22C55E",
  },
  onlinePillText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  moreBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(14, 15, 23, 0.52)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  stampBase: {
    position: "absolute",
    top: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
  },
  connectStamp: {
    left: 18,
  },
  passStamp: {
    right: 18,
    backgroundColor: "rgba(14, 15, 23, 0.86)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.34)",
  },
  stampText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 1.0,
  },
  bottomIdentity: {
    position: "absolute",
    left: 18,
    right: 18,
    bottom: 18,
    gap: 5,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  nameText: {
    flexShrink: 1,
    color: "#FFFFFF",
    fontSize: 26,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.5,
  },
  locationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  locationText: {
    flexShrink: 1,
    color: "rgba(255, 255, 255, 0.80)",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  summaryText: {
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 13.5,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 4,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.13)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.20)",
  },
  chipText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  smallCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255, 255, 255, 0.07)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  mediumCircleBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "rgba(255, 255, 255, 0.09)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  heroConnectBtn: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.28,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  messageCircleBtn: {
    backgroundColor: "rgba(255, 255, 255, 0.07)",
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
});
