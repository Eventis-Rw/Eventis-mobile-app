import { Ionicons } from "@expo/vector-icons";
import { BlurTargetView, BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { type ComponentRef, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { Skeleton } from "@/components/SkeletonLoader";
import { RequestMessageSheet, useConnectionActions } from "@/components/love/ConnectionRequests";
import { LoveAtmosphere } from "@/components/love/LoveAtmosphere";
import { MembershipBadge } from "@/components/love/MembershipBadge";
import { useLoveConnect } from "@/components/love/UpgradePrompt";
import type { LoveProfile } from "@/constants/loveProfiles";
import { useLoveProfiles } from "@/context/LoveProfilesContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { useLoveMessageNavigation } from "@/hooks/useLoveMessageNavigation";
import { countryName } from "@/utils/findLoveProfile";

function formatKnownLocation(profile: Pick<LoveProfile, "neighborhood" | "city" | "country">): string {
  const area = profile.neighborhood?.trim();
  const city = profile.city?.trim();
  const country = profile.country ? countryName(profile.country) : "";
  if (area && city && area.toLowerCase() !== city.toLowerCase()) {
    return `${area}, ${city}`;
  }
  return area || city || country || "";
}

function formatPresence(profile: Pick<LoveProfile, "isOnline" | "lastActiveAt">): {
  kind: "online" | "recent" | "away";
  label: string | null;
} {
  const at = profile.lastActiveAt ? Date.parse(profile.lastActiveAt) : Number.NaN;
  if (!Number.isNaN(at)) {
    const ageMs = Date.now() - at;
    if (ageMs <= 5 * 60 * 1000) return { kind: "online", label: "Online now" };
    if (ageMs <= 24 * 60 * 60 * 1000) {
      const mins = Math.max(1, Math.floor(ageMs / 60000));
      return {
        kind: "recent",
        label: mins < 60 ? `Active ${mins}m ago` : `Active ${Math.floor(mins / 60)}h ago`,
      };
    }
    return { kind: "away", label: null };
  }
  return profile.isOnline
    ? { kind: "online", label: "Online now" }
    : { kind: "away", label: null };
}

export default function LoveProfileDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const { width, height: screenHeight } = useWindowDimensions();
  const colors = useColors();
  const isCompact = width < 360;
  const isWide = width >= 768;
  const horizontalPadding = isCompact ? 18 : 22;
  const contentWidth = Math.min(width, 720);
  const heroHeight = Math.round(
    isWide
      ? Math.min(screenHeight * 0.62, 540)
      : Math.min(Math.max(width * 1.18, 430), screenHeight * 0.66)
  );

  const {
    isLoading,
    error: profilesError,
    getProfileById,
    getConnectionStatus,
    cancelRequest,
    unconnect,
  } = useLoveProfiles();
  const { connectWithNote, upgradePrompt } = useLoveConnect();
  const { accept, decline } = useConnectionActions();
  const openMessage = useLoveMessageNavigation();

  const scrollBlurTarget = useRef<ComponentRef<typeof View>>(null);
  const scrollY = useRef(new Animated.Value(0)).current;

  // Entrance & micro-animations
  const identityReveal = useRef(new Animated.Value(0)).current;
  const bodyReveal = useRef(new Animated.Value(0)).current;
  const gridReveal = useRef(new Animated.Value(0)).current;
  const dockReveal = useRef(new Animated.Value(0)).current;
  const onlinePulse = useRef(new Animated.Value(0)).current;
  const heartPulse = useRef(new Animated.Value(1)).current;

  // Hero photo Ken Burns + cinematic crossfade animations
  const kenBurnsAnim = useRef(new Animated.Value(0)).current;
  const crossfadeAnim = useRef(new Animated.Value(1)).current;

  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [prevPhotoIndex, setPrevPhotoIndex] = useState<number | null>(null);
  const [failedPhotos, setFailedPhotos] = useState<Record<string, boolean>>({});
  const [replyOpen, setReplyOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [confirmAction, setConfirmAction] = useState<"unconnect" | "cancel" | null>(null);

  const profile = getProfileById(id ?? "");

  const allPhotos = useMemo(() => {
    if (!profile) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    const add = (raw?: string) => {
      const clean = raw?.trim();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      list.push(clean);
    };
    add(profile.backgroundImageUrl);
    add(profile.imageUrl);
    for (const url of profile.postImageUrls) add(url);
    return list;
  }, [profile]);

  const connectionStatus = profile ? getConnectionStatus(profile.id) : "none";
  const pending = connectionStatus === "pending";
  const received = connectionStatus === "received";
  const connected = connectionStatus === "connected";
  const presence = profile ? formatPresence(profile) : { kind: "away" as const, label: null };
  const isOnline = presence.kind === "online";

  // Reset photo index when navigating to a different profile
  useEffect(() => {
    setActivePhotoIndex(0);
    setPrevPhotoIndex(null);
    setFailedPhotos({});
  }, [profile?.id]);

  // Smooth staggered page entrance animation
  useEffect(() => {
    if (!profile) return;
    identityReveal.setValue(0);
    bodyReveal.setValue(0);
    gridReveal.setValue(0);
    dockReveal.setValue(0);

    const anim = Animated.stagger(90, [
      Animated.timing(identityReveal, {
        toValue: 1,
        duration: 460,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(bodyReveal, {
        toValue: 1,
        duration: 500,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(gridReveal, {
        toValue: 1,
        duration: 520,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(dockReveal, {
        toValue: 1,
        tension: 64,
        friction: 10,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [profile?.id, identityReveal, bodyReveal, gridReveal, dockReveal]);

  // Ken Burns slow breathing zoom on the active hero photo
  useEffect(() => {
    if (allPhotos.length === 0) return;
    kenBurnsAnim.setValue(0);
    const loop =
      allPhotos.length === 1
        ? Animated.loop(
            Animated.sequence([
              Animated.timing(kenBurnsAnim, {
                toValue: 1,
                duration: 6500,
                easing: Easing.inOut(Easing.sin),
                useNativeDriver: true,
              }),
              Animated.timing(kenBurnsAnim, {
                toValue: 0,
                duration: 6500,
                easing: Easing.inOut(Easing.sin),
                useNativeDriver: true,
              }),
            ])
          )
        : Animated.timing(kenBurnsAnim, {
            toValue: 1,
            duration: 5200,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          });
    loop.start();
    return () => loop.stop();
  }, [activePhotoIndex, allPhotos.length, kenBurnsAnim]);

  // Auto-crossfade between hero photos when member has multiple photos (paused while lightbox is open)
  useEffect(() => {
    if (allPhotos.length <= 1 || viewerIndex !== null) return;
    const timer = setInterval(() => {
      setActivePhotoIndex((current) => {
        const next = (current + 1) % allPhotos.length;
        setPrevPhotoIndex(current);
        crossfadeAnim.setValue(0);
        Animated.timing(crossfadeAnim, {
          toValue: 1,
          duration: 820,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: true,
        }).start();
        return next;
      });
    }, 4600);
    return () => clearInterval(timer);
  }, [allPhotos.length, viewerIndex, crossfadeAnim]);

  // Live pulse ring around green "Online now" dot
  useEffect(() => {
    if (!isOnline) {
      onlinePulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(onlinePulse, {
        toValue: 1,
        duration: 1900,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [isOnline, onlinePulse]);

  // Gentle heartbeat breathing pulse on the Rose Heart button when ready to connect
  useEffect(() => {
    if (connected || pending) {
      heartPulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(1400),
        Animated.timing(heartPulse, {
          toValue: 1.07,
          duration: 240,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(heartPulse, {
          toValue: 1,
          duration: 220,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(heartPulse, {
          toValue: 1.045,
          duration: 180,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(heartPulse, {
          toValue: 1,
          duration: 320,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [connected, pending, heartPulse]);

  if (isLoading && !profile) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <LoveAtmosphere />
        <Skeleton width="100%" height={heroHeight} borderRadius={0} />
        <View style={{ paddingHorizontal: horizontalPadding, paddingTop: 22, gap: 14 }}>
          <Skeleton width="52%" height={28} borderRadius={10} />
          <Skeleton width="38%" height={16} borderRadius={8} />
          <Skeleton width="100%" height={72} borderRadius={12} style={{ marginTop: 10 }} />
        </View>
      </View>
    );
  }

  if (!profile) {
    return (
      <View style={[styles.notFound, { backgroundColor: colors.background }]}>
        <LoveAtmosphere />
        <View
          style={[
            styles.notFoundIcon,
            { backgroundColor: "rgba(255,255,255,0.05)", borderColor: "rgba(255,255,255,0.10)" },
          ]}
        >
          <Ionicons name="person-outline" size={32} color={colors.mutedForeground} />
        </View>
        <Text style={[styles.notFoundTitle, { color: colors.foreground }]}>Profile unavailable</Text>
        <Text style={[styles.notFoundText, { color: colors.mutedForeground }]}>
          This profile may no longer be active.
        </Text>
        <Pressable
          onPress={() => router.back()}
          style={[styles.notFoundButton, { backgroundColor: colors.primary }]}
        >
          <Text style={styles.notFoundButtonText}>Go back</Text>
        </Pressable>
      </View>
    );
  }

  const profileId = profile.id;
  const locationText = formatKnownLocation(profile);

  async function connectAction() {
    if (!profile || busy) return;
    if (connected) {
      setConfirmAction("unconnect");
      return;
    }
    if (pending) {
      setConfirmAction("cancel");
      return;
    }
    setBusy(true);
    try {
      if (received) await accept(profile);
      else await connectWithNote(profile);
    } finally {
      setBusy(false);
    }
  }

  async function declineAction() {
    if (!profile || busy) return;
    setBusy(true);
    try {
      await decline(profile);
    } finally {
      setBusy(false);
    }
  }

  async function runConfirmedDisconnect() {
    if (!profile || !confirmAction) return;
    const mode = confirmAction;
    setConfirmAction(null);
    setBusy(true);
    try {
      if (mode === "unconnect") await unconnect(profile.id);
      else await cancelRequest(profile.id);
    } finally {
      setBusy(false);
    }
  }

  function messageAction() {
    openMessage(profileId, received ? () => setReplyOpen(true) : undefined);
  }

  // Smooth scroll-triggered frosted top bar + hero parallax
  const stickyHeaderOpacity = scrollY.interpolate({
    inputRange: [Math.max(120, heroHeight - 160), Math.max(180, heroHeight - 75)],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });

  const heroParallaxY = scrollY.interpolate({
    inputRange: [-120, 0, heroHeight],
    outputRange: [-28, 0, heroHeight * 0.26],
    extrapolate: "clamp",
  });

  const heroPullScale = scrollY.interpolate({
    inputRange: [-140, 0],
    outputRange: [1.14, 1],
    extrapolateRight: "clamp",
  });

  const kenBurnsScale = kenBurnsAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1.0, 1.075],
  });

  const kenBurnsDriftY = kenBurnsAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, activePhotoIndex % 2 === 0 ? -9 : 7],
  });

  const kenBurnsDriftX = kenBurnsAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, activePhotoIndex % 2 === 0 ? -5 : 5],
  });

  // Clean borderless essentials rows
  const basics: { key: string; icon: keyof typeof Ionicons.glyphMap; label: string; value: string }[] = [];
  if (profile.occupation?.trim()) {
    basics.push({ key: "occupation", icon: "briefcase-outline", label: "Work", value: profile.occupation.trim() });
  }
  if (profile.gender?.trim()) {
    basics.push({ key: "gender", icon: "person-outline", label: "Gender", value: profile.gender.trim() });
  }
  if (profile.relationshipGoal?.trim()) {
    basics.push({ key: "goal", icon: "heart-outline", label: "Intent", value: profile.relationshipGoal.trim() });
  }
  if (locationText) {
    basics.push({ key: "location", icon: "location-outline", label: "Lives in", value: locationText });
  }

  // Crisp uniform photo grid math (2 columns for 1–2 or 4 photos, 3 columns for 3 or 5+ photos)
  const gridColumns = allPhotos.length <= 2 || allPhotos.length === 4 ? 2 : 3;
  const gridGap = 6;
  const gridInnerWidth = contentWidth - horizontalPadding * 2;
  const gridTileWidth = Math.floor((gridInnerWidth - gridGap * (gridColumns - 1)) / gridColumns);
  const gridTileHeight = Math.round(gridTileWidth * (gridColumns === 2 ? 1.12 : 1.08));

  const topControlsOffset = insets.top + 10;
  const stickyBarHeight = topControlsOffset + 50;
  const activeHeroUri = allPhotos[activePhotoIndex];
  const prevHeroUri = prevPhotoIndex !== null ? allPhotos[prevPhotoIndex] : null;

  const scrollBody = (
    <Animated.ScrollView
      showsVerticalScrollIndicator={false}
      scrollEventThrottle={16}
      onScroll={Animated.event(
        [{ nativeEvent: { contentOffset: { y: scrollY } } }],
        { useNativeDriver: true }
      )}
      contentContainerStyle={[
        styles.scrollContent,
        {
          paddingBottom: Math.max(insets.bottom, 18) + 104,
        },
      ]}
    >
      {/* Full-Bleed Animated Portrait Hero (NO story highlight bars, NO card frame!) */}
      <Pressable
        onPress={() => {
          if (allPhotos.length > 0) setViewerIndex(activePhotoIndex);
        }}
        accessibilityRole="imagebutton"
        accessibilityLabel={`View ${profile.username}'s photos`}
        style={[styles.heroContainer, { width: contentWidth, height: heroHeight }]}
      >
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              transform: [
                { translateY: heroParallaxY },
                { scale: heroPullScale },
              ],
            },
          ]}
        >
          {/* Previous photo sits underneath during smooth crossfade */}
          {prevHeroUri && !failedPhotos[prevHeroUri] ? (
            <Image
              source={{ uri: prevHeroUri }}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
            />
          ) : null}

          {/* Active photo with smooth Ken Burns zoom/drift + crossfade */}
          {activeHeroUri && !failedPhotos[activeHeroUri] ? (
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                {
                  opacity: crossfadeAnim,
                  transform: [
                    { scale: kenBurnsScale },
                    { translateY: kenBurnsDriftY },
                    { translateX: kenBurnsDriftX },
                  ],
                },
              ]}
            >
              <Image
                source={{ uri: activeHeroUri }}
                style={styles.heroImage}
                resizeMode="cover"
                onError={() => setFailedPhotos((prev) => ({ ...prev, [activeHeroUri]: true }))}
              />
            </Animated.View>
          ) : (
            <View style={[styles.heroImage, styles.fallback, { backgroundColor: "#14151D" }]}>
              <Text style={[styles.initials, { color: colors.primary }]}>
                {profile.username.slice(0, 2).toUpperCase()}
              </Text>
            </View>
          )}
        </Animated.View>

        {/* Top subtle vignette for clean back button contrast */}
        <LinearGradient
          colors={["rgba(7, 7, 11, 0.48)", "rgba(7, 7, 11, 0)"]}
          style={styles.heroTopScrim}
          pointerEvents="none"
        />

        {/* Seamless bottom fade melting straight into #07070B obsidian canvas */}
        <LinearGradient
          colors={[
            "rgba(7, 7, 11, 0)",
            "rgba(7, 7, 11, 0.34)",
            "rgba(7, 7, 11, 0.84)",
            "#07070B",
          ]}
          locations={[0, 0.42, 0.78, 1]}
          style={styles.heroBottomScrim}
          pointerEvents="none"
        />

        {/* Animated Editorial Identity anchored at the seamless bottom of the hero */}
        <Animated.View
          style={[
            styles.heroIdentity,
            {
              paddingHorizontal: horizontalPadding,
              opacity: identityReveal,
              transform: [
                {
                  translateY: identityReveal.interpolate({
                    inputRange: [0, 1],
                    outputRange: [18, 0],
                  }),
                },
              ],
            },
          ]}
          pointerEvents="none"
        >
          {profile.relationshipGoal?.trim() ? (
            <View style={styles.intentTag}>
              <Ionicons name="heart" size={11} color={colors.primary} />
              <Text style={styles.intentTagText} numberOfLines={1}>
                {profile.relationshipGoal.trim()}
              </Text>
            </View>
          ) : null}

          <View style={styles.nameRow}>
            <Text
              style={[styles.heroName, { fontSize: isCompact ? 27 : 31 }]}
              numberOfLines={1}
            >
              {profile.username}
            </Text>
            {profile.verified ? (
              <View style={[styles.verifiedBadge, { backgroundColor: colors.primary }]}>
                <Ionicons name="checkmark" size={13} color="#FFFFFF" />
              </View>
            ) : null}
            {profile.accountType === "private" ? (
              <MembershipBadge type="private" size="sm" />
            ) : null}
          </View>

          <View style={styles.metaLine}>
            {presence.label ? (
              <View style={styles.metaItem}>
                <View style={styles.presenceDotHost}>
                  {isOnline ? (
                    <Animated.View
                      style={[
                        styles.presencePulseRing,
                        {
                          opacity: onlinePulse.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0.7, 0],
                          }),
                          transform: [
                            {
                              scale: onlinePulse.interpolate({
                                inputRange: [0, 1],
                                outputRange: [1, 2.5],
                              }),
                            },
                          ],
                        },
                      ]}
                    />
                  ) : null}
                  <View
                    style={[
                      styles.presenceDot,
                      { backgroundColor: isOnline ? "#22C55E" : "#FBBF24" },
                    ]}
                  />
                </View>
                <Text
                  style={[
                    styles.metaText,
                    isOnline && { color: "#D9FBE6", fontFamily: "Inter_600SemiBold" },
                  ]}
                >
                  {presence.label}
                </Text>
              </View>
            ) : null}

            {presence.label && locationText ? (
              <Text style={styles.metaSeparator}>·</Text>
            ) : null}

            {locationText ? (
              <View style={styles.metaItem}>
                <Ionicons name="location-outline" size={13.5} color="rgba(255,255,255,0.68)" />
                <Text style={styles.metaText} numberOfLines={1}>
                  {locationText}
                </Text>
              </View>
            ) : null}
          </View>
        </Animated.View>
      </Pressable>

      {/* Open-Canvas Animated Editorial Flow (ZERO card boxes / Divs!) */}
      <Animated.View
        style={[
          styles.editorialBody,
          {
            paddingHorizontal: horizontalPadding,
            opacity: bodyReveal,
            transform: [
              {
                translateY: bodyReveal.interpolate({
                  inputRange: [0, 1],
                  outputRange: [22, 0],
                }),
              },
            ],
          },
        ]}
      >
        {profilesError ? (
          <View style={styles.inlineAlert}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.destructive} />
            <Text style={[styles.inlineAlertText, { color: colors.destructive }]}>
              {profilesError}
            </Text>
          </View>
        ) : null}

        {/* Incoming Connection Request Prompt */}
        {received ? (
          <View style={styles.sectionBlock}>
            <View style={[styles.requestAccent, { borderLeftColor: colors.primary }]}>
              <Text style={styles.sectionEyebrow}>CONNECTION REQUEST</Text>
              <Text style={styles.requestHeadline}>
                {profile.username} wants to connect with you
              </Text>
              {profile.requestMessage ? (
                <Text style={styles.requestQuote}>“{profile.requestMessage}”</Text>
              ) : null}
              <View style={styles.requestActions}>
                <Pressable
                  onPress={() => void connectAction()}
                  disabled={busy}
                  style={({ pressed }) => [
                    styles.requestPrimaryBtn,
                    { backgroundColor: colors.primary, opacity: pressed || busy ? 0.8 : 1 },
                  ]}
                >
                  <Ionicons name="heart" size={15} color="#FFFFFF" />
                  <Text style={styles.requestPrimaryText}>Accept</Text>
                </Pressable>
                <Pressable
                  onPress={() => void declineAction()}
                  disabled={busy}
                  style={({ pressed }) => [
                    styles.requestGhostBtn,
                    { opacity: pressed || busy ? 0.72 : 1 },
                  ]}
                >
                  <Text style={styles.requestGhostText}>Decline</Text>
                </Pressable>
              </View>
            </View>
            <View style={styles.hairline} />
          </View>
        ) : null}

        {/* Bio — Open Editorial Typography */}
        {profile.bio ? (
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionEyebrow}>ABOUT</Text>
            <Text style={styles.bioText}>{profile.bio}</Text>
            <View style={styles.hairline} />
          </View>
        ) : null}

        {/* Basics — Clean Borderless Icon Rows */}
        {basics.length > 0 ? (
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionEyebrow}>BASICS</Text>
            <View style={styles.basicsGrid}>
              {basics.map((item) => (
                <View key={item.key} style={styles.basicItem}>
                  <Ionicons name={item.icon} size={17} color={colors.accent} style={styles.basicIcon} />
                  <View style={styles.basicCopy}>
                    <Text style={styles.basicLabel}>{item.label}</Text>
                    <Text style={styles.basicValue} numberOfLines={2}>
                      {item.value}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
            <View style={styles.hairline} />
          </View>
        ) : null}

        {/* Looking For — Clean Left Rose Accent Callout */}
        {profile.lookingFor ? (
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionEyebrow}>LOOKING FOR</Text>
            <View style={[styles.lookingForQuote, { borderLeftColor: colors.primary }]}>
              <Text style={styles.lookingForText}>{profile.lookingFor}</Text>
            </View>
            <View style={styles.hairline} />
          </View>
        ) : null}

        {/* Interests — Open Airy Minimal Pills */}
        {profile.interests.length > 0 ? (
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionEyebrow}>INTERESTS</Text>
            <View style={styles.interestWrap}>
              {profile.interests.map((interest) => (
                <View key={interest} style={styles.interestPill}>
                  <Text style={styles.interestText}>{interest}</Text>
                </View>
              ))}
            </View>
            {allPhotos.length > 0 ? <View style={styles.hairline} /> : null}
          </View>
        ) : null}

        {/* Photos — Clean Uniform Multi-Column Grid */}
        {allPhotos.length > 0 ? (
          <Animated.View
            style={[
              styles.sectionBlock,
              {
                opacity: gridReveal,
                transform: [
                  {
                    translateY: gridReveal.interpolate({
                      inputRange: [0, 1],
                      outputRange: [20, 0],
                    }),
                  },
                ],
              },
            ]}
          >
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionEyebrow}>PHOTOS</Text>
              <Text style={styles.photoCountLabel}>
                {allPhotos.length} {allPhotos.length === 1 ? "photo" : "photos"}
              </Text>
            </View>
            <View style={[styles.photoGrid, { gap: gridGap }]}>
              {allPhotos.map((url, idx) => {
                const isActive = idx === activePhotoIndex && allPhotos.length > 1;
                return (
                  <Pressable
                    key={`${url}-${idx}`}
                    onPress={() => setViewerIndex(idx)}
                    accessibilityRole="imagebutton"
                    accessibilityLabel={`Open ${profile.username}'s photo ${idx + 1} of ${allPhotos.length}`}
                    style={({ pressed }) => [
                      styles.gridTile,
                      {
                        width: gridTileWidth,
                        height: gridTileHeight,
                        borderColor: isActive
                          ? "rgba(255, 31, 107, 0.55)"
                          : "rgba(255, 255, 255, 0.08)",
                        transform: [{ scale: pressed ? 0.96 : 1 }],
                      },
                    ]}
                  >
                    <Image source={{ uri: url }} style={styles.galleryImage} resizeMode="cover" />
                  </Pressable>
                );
              })}
            </View>
          </Animated.View>
        ) : null}
      </Animated.View>
    </Animated.ScrollView>
  );

  const activeViewerUri = viewerIndex !== null ? allPhotos[viewerIndex] : null;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {Platform.OS === "android" ? (
        <BlurTargetView ref={scrollBlurTarget} style={styles.root}>
          <LoveAtmosphere />
          {scrollBody}
        </BlurTargetView>
      ) : (
        <View style={styles.root}>
          <LoveAtmosphere />
          {scrollBody}
        </View>
      )}

      {/* Scroll-Reactive Frosted Top Bar */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.stickyHeaderBg,
          { height: stickyBarHeight, opacity: stickyHeaderOpacity },
        ]}
      >
        {Platform.OS === "ios" ? (
          <BlurView
            intensity={68}
            tint="systemUltraThinMaterialDark"
            style={StyleSheet.absoluteFill}
          />
        ) : Platform.OS === "android" ? (
          <BlurView
            intensity={68}
            blurTarget={scrollBlurTarget}
            blurMethod="dimezisBlurViewSdk31Plus"
            blurReductionFactor={4.0}
            tint="dark"
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <View
            style={[
              StyleSheet.absoluteFill,
              {
                backdropFilter: "blur(24px) saturate(1.5)",
                WebkitBackdropFilter: "blur(24px) saturate(1.5)",
              } as any,
            ]}
          />
        )}
        <View style={styles.stickyHeaderTint} />
        <View style={styles.stickyHeaderHairline} />
      </Animated.View>

      {/* Floating Minimal Top Overlay Controls */}
      <View
        pointerEvents="box-none"
        style={[
          styles.topControlsRow,
          {
            top: topControlsOffset,
            paddingHorizontal: horizontalPadding,
          },
        ]}
      >
        <Pressable
          onPress={() => router.back()}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={({ pressed }) => [
            styles.floatingCircleBtn,
            { opacity: pressed ? 0.72 : 1 },
          ]}
        >
          <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
        </Pressable>

        <Animated.View
          pointerEvents="none"
          style={[styles.stickyTitleWrap, { opacity: stickyHeaderOpacity }]}
        >
          <Text style={styles.stickyTitleText} numberOfLines={1}>
            {profile.username}
          </Text>
          {profile.verified ? (
            <View style={[styles.verifiedBadgeSm, { backgroundColor: colors.primary }]}>
              <Ionicons name="checkmark" size={10} color="#FFFFFF" />
            </View>
          ) : null}
        </Animated.View>

        <View style={styles.topRightPlaceholder} />
      </View>

      {/* Soft Bottom Obsidian Veil */}
      <LinearGradient
        pointerEvents="none"
        colors={["rgba(7, 7, 11, 0)", "rgba(7, 7, 11, 0.84)", "#07070B"]}
        locations={[0, 0.58, 1]}
        style={[styles.bottomVeil, { height: Math.max(insets.bottom, 16) + 92 }]}
      />

      {/* Animated Standalone Floating Action Controls */}
      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.floatingActionRow,
          {
            paddingHorizontal: horizontalPadding,
            bottom: Math.max(insets.bottom, 16),
            opacity: dockReveal,
            transform: [
              {
                translateY: dockReveal.interpolate({
                  inputRange: [0, 1],
                  outputRange: [28, 0],
                }),
              },
            ],
          },
        ]}
      >
        <Animated.View style={{ transform: [{ scale: heartPulse }] }}>
          <Pressable
            onPress={() => void connectAction()}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={
              pending
                ? `Cancel pending request to ${profile.username}`
                : connected
                  ? `Disconnect from ${profile.username}`
                  : received
                    ? `Accept ${profile.username}`
                    : `Connect with ${profile.username}`
            }
            accessibilityState={{ busy }}
            style={({ pressed }) => [
              styles.floatingHeartBtn,
              connected
                ? {
                    backgroundColor: "rgba(255, 31, 107, 0.16)",
                    borderColor: "rgba(255, 31, 107, 0.42)",
                  }
                : pending
                  ? {
                      backgroundColor: "rgba(24, 25, 34, 0.88)",
                      borderColor: "rgba(255, 31, 107, 0.34)",
                    }
                  : {
                      backgroundColor: colors.primary,
                      borderColor: "rgba(255, 145, 185, 0.45)",
                      shadowColor: colors.primary,
                      shadowOpacity: 0.48,
                      shadowRadius: 16,
                      shadowOffset: { width: 0, height: 5 },
                      elevation: 9,
                    },
              {
                opacity: pressed || busy ? 0.82 : 1,
                transform: [{ scale: pressed ? 0.92 : 1 }],
              },
            ]}
          >
            {pending ? (
              <Ionicons name="time-outline" size={22} color={colors.accent} />
            ) : connected ? (
              <Ionicons name="person-remove-outline" size={20} color={colors.accent} />
            ) : (
              <Ionicons name="person-add" size={22} color="#FFFFFF" />
            )}
          </Pressable>
        </Animated.View>

        <Pressable
          onPress={messageAction}
          accessibilityRole="button"
          accessibilityLabel={`Message ${profile.username}`}
          style={({ pressed }) => [
            styles.floatingMessageBtn,
            connected && {
              borderColor: "rgba(255, 31, 107, 0.45)",
            },
            {
              opacity: pressed ? 0.85 : 1,
              transform: [{ scale: pressed ? 0.98 : 1 }],
            },
          ]}
        >
          <View pointerEvents="none" style={styles.messageBlurClip}>
            {connected ? (
              <LinearGradient
                colors={[colors.primary, "#D91459"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
            ) : (
              <>
                {Platform.OS === "ios" ? (
                  <BlurView
                    intensity={72}
                    tint="systemUltraThinMaterialDark"
                    style={StyleSheet.absoluteFill}
                  />
                ) : Platform.OS === "android" ? (
                  <BlurView
                    intensity={72}
                    blurTarget={scrollBlurTarget}
                    blurMethod="dimezisBlurViewSdk31Plus"
                    blurReductionFactor={4.0}
                    tint="dark"
                    style={StyleSheet.absoluteFill}
                  />
                ) : (
                  <View
                    style={[
                      StyleSheet.absoluteFill,
                      {
                        backdropFilter: "blur(24px) saturate(1.6)",
                        WebkitBackdropFilter: "blur(24px) saturate(1.6)",
                      } as any,
                    ]}
                  />
                )}
                <View
                  style={[
                    StyleSheet.absoluteFill,
                    { backgroundColor: "rgba(18, 19, 28, 0.68)" },
                  ]}
                />
              </>
            )}
          </View>

          <Ionicons
            name={connected ? "chatbubble-ellipses" : "paper-plane"}
            size={17}
            color={connected ? "#FFFFFF" : colors.primary}
          />
          <Text
            style={[
              styles.floatingMessageLabel,
              connected && { color: "#FFFFFF", fontFamily: "Inter_700Bold" },
            ]}
            numberOfLines={1}
          >
            {connected ? `Message ${profile.username}` : "Send a message"}
          </Text>
        </Pressable>
      </Animated.View>

      {/* Fullscreen Lightbox Photo Viewer with Next/Prev Support */}
      <Modal
        visible={viewerIndex !== null && !!activeViewerUri}
        transparent
        animationType="fade"
        onRequestClose={() => setViewerIndex(null)}
      >
        <Pressable style={styles.viewer} onPress={() => setViewerIndex(null)}>
          {activeViewerUri ? (
            <Image source={{ uri: activeViewerUri }} style={styles.viewerImage} resizeMode="contain" />
          ) : null}

          <View
            style={[
              styles.viewerTopBar,
              { top: insets.top + 12, paddingHorizontal: horizontalPadding },
            ]}
          >
            {allPhotos.length > 1 && viewerIndex !== null ? (
              <View style={styles.viewerCountPill}>
                <Text style={styles.viewerCountText}>
                  {viewerIndex + 1} / {allPhotos.length}
                </Text>
              </View>
            ) : (
              <View />
            )}

            <Pressable
              onPress={() => setViewerIndex(null)}
              accessibilityRole="button"
              accessibilityLabel="Close photo"
              style={styles.viewerClose}
            >
              <Ionicons name="close" size={24} color="#FFFFFF" />
            </Pressable>
          </View>

          {allPhotos.length > 1 && viewerIndex !== null ? (
            <View
              style={[
                styles.viewerNavRow,
                { bottom: Math.max(insets.bottom, 24) + 12, paddingHorizontal: horizontalPadding },
              ]}
            >
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  setViewerIndex((viewerIndex - 1 + allPhotos.length) % allPhotos.length);
                }}
                accessibilityRole="button"
                accessibilityLabel="Previous photo"
                style={styles.viewerNavBtn}
              >
                <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
              </Pressable>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  setViewerIndex((viewerIndex + 1) % allPhotos.length);
                }}
                accessibilityRole="button"
                accessibilityLabel="Next photo"
                style={styles.viewerNavBtn}
              >
                <Ionicons name="chevron-forward" size={22} color="#FFFFFF" />
              </Pressable>
            </View>
          ) : null}
        </Pressable>
      </Modal>

      <RequestMessageSheet profile={replyOpen ? profile : null} onClose={() => setReplyOpen(false)} />

      <ChatConfirmDialog
        visible={confirmAction !== null}
        title={confirmAction === "unconnect" ? `Disconnect from ${profile.username}?` : "Cancel this request?"}
        description={
          confirmAction === "unconnect"
            ? `You and ${profile.username} will no longer be connected on FindLove. You can connect again later.`
            : `${profile.username} will no longer see your connection request.`
        }
        confirmLabel={confirmAction === "unconnect" ? "Disconnect" : "Cancel request"}
        destructive
        onConfirm={() => void runConfirmedDisconnect()}
        onClose={() => setConfirmAction(null)}
      />

      {upgradePrompt}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scrollContent: {
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
  },
  heroContainer: {
    alignSelf: "center",
    position: "relative",
    overflow: "hidden",
    backgroundColor: "#0E0F15",
  },
  heroImage: {
    width: "100%",
    height: "100%",
  },
  fallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  initials: {
    fontSize: 56,
    fontFamily: "Inter_700Bold",
  },
  heroTopScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 110,
  },
  heroBottomScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 220,
  },
  heroIdentity: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 14,
    gap: 7,
  },
  intentTag: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(18, 19, 28, 0.66)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  intentTagText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 9,
  },
  heroName: {
    flexShrink: 1,
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.7,
  },
  verifiedBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  verifiedBadgeSm: {
    width: 17,
    height: 17,
    borderRadius: 8.5,
    alignItems: "center",
    justifyContent: "center",
  },
  metaLine: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 7,
  },
  metaItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  presenceDotHost: {
    width: 10,
    height: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  presencePulseRing: {
    position: "absolute",
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#22C55E",
  },
  presenceDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  metaText: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  metaSeparator: {
    color: "rgba(255, 255, 255, 0.36)",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  editorialBody: {
    paddingTop: 18,
    gap: 22,
  },
  inlineAlert: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 6,
  },
  inlineAlertText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: "Inter_500Medium",
  },
  sectionBlock: {
    gap: 12,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionEyebrow: {
    color: "rgba(255, 255, 255, 0.44)",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 1.2,
  },
  photoCountLabel: {
    color: "rgba(255, 255, 255, 0.44)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    marginTop: 10,
  },
  requestAccent: {
    borderLeftWidth: 2.5,
    paddingLeft: 14,
    gap: 8,
  },
  requestHeadline: {
    color: "#FFFFFF",
    fontSize: 15.5,
    fontFamily: "Inter_600SemiBold",
  },
  requestQuote: {
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 14.5,
    lineHeight: 21,
    fontFamily: "Inter_400Regular",
  },
  requestActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 4,
  },
  requestPrimaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
  },
  requestPrimaryText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  requestGhostBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  requestGhostText: {
    color: "rgba(255, 255, 255, 0.80)",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  bioText: {
    color: "#E3E7F0",
    fontSize: 15.5,
    lineHeight: 24,
    fontFamily: "Inter_400Regular",
  },
  basicsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 16,
    columnGap: 14,
  },
  basicItem: {
    width: "47%",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  basicIcon: {
    marginTop: 2,
  },
  basicCopy: {
    flex: 1,
    gap: 2,
  },
  basicLabel: {
    color: "rgba(255, 255, 255, 0.44)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  basicValue: {
    color: "#FFFFFF",
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Inter_600SemiBold",
  },
  lookingForQuote: {
    borderLeftWidth: 2.5,
    paddingLeft: 14,
    paddingVertical: 2,
  },
  lookingForText: {
    color: "#E3E7F0",
    fontSize: 15,
    lineHeight: 23,
    fontFamily: "Inter_400Regular",
  },
  interestWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 9,
  },
  interestPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.055)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  interestText: {
    color: "#ECEFF6",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  photoGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  gridTile: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: "hidden",
    backgroundColor: "#14151D",
  },
  galleryImage: {
    width: "100%",
    height: "100%",
  },
  stickyHeaderBg: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 18,
    overflow: "hidden",
  },
  stickyHeaderTint: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(7, 7, 11, 0.56)",
  },
  stickyHeaderHairline: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  topControlsRow: {
    position: "absolute",
    left: 0,
    right: 0,
    maxWidth: 720,
    alignSelf: "center",
    zIndex: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  floatingCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(12, 13, 20, 0.52)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  stickyTitleWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  stickyTitleText: {
    flexShrink: 1,
    color: "#FFFFFF",
    fontSize: 16.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  topRightPlaceholder: {
    width: 40,
    height: 40,
  },
  bottomVeil: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 18,
  },
  floatingActionRow: {
    position: "absolute",
    left: 0,
    right: 0,
    maxWidth: 720,
    alignSelf: "center",
    zIndex: 25,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  floatingHeartBtn: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  floatingMessageBtn: {
    flex: 1,
    height: 54,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.18)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    paddingHorizontal: 20,
    shadowColor: "#000000",
    shadowOpacity: 0.42,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  messageBlurClip: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 999,
    overflow: "hidden",
  },
  floatingMessageLabel: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: -0.2,
  },
  viewer: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.96)",
    alignItems: "center",
    justifyContent: "center",
  },
  viewerImage: { width: "100%", height: "82%" },
  viewerTopBar: {
    position: "absolute",
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  viewerCountPill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
  },
  viewerCountText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  viewerClose: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.16)",
  },
  viewerNavRow: {
    position: "absolute",
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  viewerNavBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.14)",
  },
  notFound: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
  },
  notFoundIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  notFoundTitle: { fontSize: 20, fontFamily: "Inter_700Bold", marginTop: 16 },
  notFoundText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    marginTop: 7,
    textAlign: "center",
  },
  notFoundButton: {
    marginTop: 20,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 999,
  },
  notFoundButtonText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
});
