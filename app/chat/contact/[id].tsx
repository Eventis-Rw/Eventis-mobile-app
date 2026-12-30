import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import * as Clipboard from "expo-clipboard";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as Haptics from "@/utils/haptics";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { ChatActionSheet } from "@/components/ChatActionSheet";
import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { useCall } from "@/context/CallContext";
import { useChat } from "@/context/ChatContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useChatColors } from "@/hooks/useChatColors";
import { mediaUnavailableReason } from "@/services/liveMedia";
import { api, getToken } from "@/utils/apiClient";

interface UserAttendanceStats {
  attendedEventsCount: number;
  checkedInEventsCount: number;
  hostedEventsCount: number;
}

function triggerLightHaptic() {
  if (Platform.OS !== "web") {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }
}

// Flat, refined muted poster tones (zero gradients) for contacts without a photo
const MONOGRAM_POSTER_TONES = [
  "#2B3444", // slate blue
  "#343044", // muted indigo
  "#2A3B36", // deep sage
  "#3E352D", // warm stone
  "#3C2F3D", // muted plum
  "#273A45", // deep teal slate
] as const;

function contactInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

function contactPosterTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return MONOGRAM_POSTER_TONES[hash % MONOGRAM_POSTER_TONES.length];
}

export default function ContactDetails() {
  const { id, conversationId } = useLocalSearchParams<{
    id: string;
    conversationId?: string;
  }>();
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const colors = useChatColors();
  const chat = useChat();
  const callActions = useCall();
  const contact = chat.getContact(id);
  const conversation =
    (conversationId ? chat.getConversation(conversationId) : undefined) ??
    chat.conversations.find((item) => !item.isGroup && item.contactId === id);

  const [action, setAction] = useState<
    "block" | "report" | "clear" | "delete" | null
  >(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [photoPreviewOpen, setPhotoPreviewOpen] = useState(false);
  const [stats, setStats] = useState<UserAttendanceStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);

  const hasPhoto = Boolean(contact?.avatarUrl && !avatarFailed);
  const heroSpacerHeight = hasPhoto
    ? Math.round(Math.min(340, Math.max(240, windowHeight * 0.36)))
    : 28;
  const dockStart = hasPhoto ? Math.max(90, heroSpacerHeight - 100) : 70;
  const dockEnd = dockStart + 90;

  const scrollY = useSharedValue(0);
  const scrollViewRef = useRef<any>(null);
  const ambientPhase = useSharedValue(0);

  useEffect(() => {
    ambientPhase.value = withRepeat(
      withTiming(1, { duration: 12000, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
  }, [ambientPhase]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [contact?.avatarUrl]);

  // Load live attended / hosted event counts for Eventis members
  useEffect(() => {
    if (!contact?.isEventisUser || !contact.id || chat.isDemoMode) {
      setStats(null);
      setStatsLoading(false);
      return;
    }
    let cancelled = false;
    setStatsLoading(true);
    (async () => {
      try {
        const token = await getToken();
        if (!token || cancelled) return;
        const res = await api.get<{
          attended_events_count?: number;
          checked_in_events_count?: number;
          hosted_events_count?: number;
        }>(`/api/v1/ticketing/users/${encodeURIComponent(contact.id)}/stats`);
        if (cancelled) return;
        setStats({
          attendedEventsCount: Math.max(0, Number(res?.attended_events_count ?? 0)),
          checkedInEventsCount: Math.max(0, Number(res?.checked_in_events_count ?? 0)),
          hostedEventsCount: Math.max(0, Number(res?.hosted_events_count ?? 0)),
        });
      } catch {
        if (!cancelled) {
          setStats({
            attendedEventsCount: 0,
            checkedInEventsCount: 0,
            hostedEventsCount: 0,
          });
        }
      } finally {
        if (!cancelled) setStatsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [contact?.id, contact?.isEventisUser, chat.isDemoMode]);

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollY.value = e.contentOffset.y;
    },
  });

  // Elastic pull-down zoom on the crisp edge-to-edge full-screen portrait
  const pinnedPhotoStyle = useAnimatedStyle(() => {
    const pull = scrollY.value < 0 ? -scrollY.value : 0;
    const scale = 1 + Math.min(0.18, pull / Math.max(1, windowHeight));
    return { transform: [{ scale }] };
  }, [windowHeight]);

  // Living breathing mesh for the full-screen blurred color wash on scroll
  const ambientMeshStyle = useAnimatedStyle(() => {
    const t = ambientPhase.value;
    return {
      transform: [
        { scale: 1.32 + t * 0.08 },
        { translateX: (t - 0.5) * 16 },
        { translateY: (0.5 - t) * 12 },
      ],
    };
  });

  // Progressive full-screen blur washes cleanly top-to-bottom as user scrolls up (like iOS Contact Poster)
  const fullBlurOverlayStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [12, dockEnd],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }), [dockEnd]);

  // Hero name & circular actions fade smoothly as the user scrolls up into the docked compact header
  const heroIdentityFadeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [dockStart - 30, dockStart + 50],
      [1, 0],
      Extrapolation.CLAMP,
    ),
    transform: [
      {
        translateY: interpolate(
          scrollY.value,
          [dockStart - 30, dockStart + 50],
          [0, -10],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }), [dockStart]);

  // Sticky compact header (mini circular avatar + name + frosted top veil) docks cleanly on scroll
  const dockedHeaderStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [dockStart + 10, dockEnd],
      [0, 1],
      Extrapolation.CLAMP,
    ),
    transform: [
      {
        translateY: interpolate(
          scrollY.value,
          [dockStart + 10, dockEnd],
          [12, 0],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }), [dockStart, dockEnd]);

  const dockedAvatarScaleStyle = useAnimatedStyle(() => ({
    transform: [
      {
        scale: interpolate(
          scrollY.value,
          [dockStart + 10, dockEnd],
          [0.72, 1],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }), [dockStart, dockEnd]);

  const back = () => {
    triggerLightHaptic();
    if (router.canGoBack()) router.back();
    else router.replace("/chat");
  };

  async function run(fn: () => Promise<unknown>) {
    setError("");
    try {
      await fn();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Please try again.");
    }
  }

  const startCall = (type: "VOICE" | "VIDEO") => {
    if (!contact) return;
    triggerLightHaptic();
    const isExpoGo =
      __DEV__ &&
      (Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
        Constants.appOwnership === "expo" ||
        Boolean(mediaUnavailableReason()));
    if (chat.isDemoMode && !isExpoGo) {
      setError("Sign in with an Eventis account to call people in the app.");
      return;
    }
    if (!contact.isEventisUser) {
      setError("In-app calls are available with Eventis members only.");
      return;
    }
    if (contact.blocked) {
      setError("Unblock this contact before calling.");
      return;
    }
    void run(async () => {
      const targetConversation =
        conversation ?? (await chat.startConversation(contact.id));
      await callActions.startCall(targetConversation.id, type, contact.name, {
        avatarUrl: contact.avatarUrl,
        service: "EVENTIS",
      });
    });
  };

  const openChat = () => {
    if (!contact || contact.blocked) return;
    triggerLightHaptic();
    void run(async () => {
      const target = conversation ?? (await chat.startConversation(id));
      router.dismissTo({
        pathname: "/chat/[id]",
        params: { id: target.id },
      });
    });
  };

  const copyPhone = async () => {
    if (!contact?.phone) return;
    triggerLightHaptic();
    await Clipboard.setStringAsync(contact.phone);
    setNotice("Phone number copied");
    setTimeout(() => setNotice((curr) => (curr === "Phone number copied" ? "" : curr)), 2200);
  };

  if (!contact) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text style={{ color: colors.foreground }}>Contact unavailable</Text>
        <Pressable onPress={back} accessibilityRole="button">
          <Text style={{ color: colors.primary }}>Go back</Text>
        </Pressable>
      </View>
    );
  }

  const webGlassStyle =
    Platform.OS === "web"
      ? ({
          backdropFilter: "blur(26px) saturate(1.5)",
          WebkitBackdropFilter: "blur(26px) saturate(1.5)",
        } as object)
      : null;

  const attendedCount = stats?.attendedEventsCount ?? 0;
  const hostedCount = stats?.hostedEventsCount ?? 0;
  const topControlsTop = insets.top + 8;
  const initials = contactInitials(contact.name);
  const posterTone = contactPosterTone(contact.id || contact.name);

  return (
    <View style={[styles.root, { backgroundColor: hasPhoto ? "#0B0C10" : posterTone }]}>
      {/* LAYER 1: PINNED FULL-SCREEN CONTACT POSTER (crisp photo -> full uniform blur on scroll, or flat muted tone) */}
      <Animated.View
        pointerEvents="none"
        style={[styles.pinnedPhotoLayer, pinnedPhotoStyle]}
      >
        {hasPhoto ? (
          <>
            {/* Crisp edge-to-edge portrait at rest */}
            <Image
              source={{ uri: contact.avatarUrl }}
              style={styles.fullPhoto}
              resizeMode="cover"
              onError={() => setAvatarFailed(true)}
            />

            {/* Subtle uniform contrast veil — no gradient banding */}
            <View style={styles.restingPhotoVeil} />

            {/* Full-screen living blurred color wash — smoothly washes top-to-bottom as user scrolls up */}
            <Animated.View style={[StyleSheet.absoluteFill, fullBlurOverlayStyle]}>
              <Animated.Image
                source={{ uri: contact.avatarUrl }}
                style={[styles.fullPhoto, ambientMeshStyle]}
                resizeMode="cover"
                blurRadius={Platform.OS === "ios" ? 56 : 36}
              />
              {Platform.OS === "ios" ? (
                <BlurView
                  intensity={50}
                  tint="dark"
                  style={StyleSheet.absoluteFill}
                />
              ) : null}
              <View style={styles.scrolledBlurTint} />
            </Animated.View>
          </>
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: posterTone }]} />
        )}
      </Animated.View>

      {/* LAYER 2: SEAMLESS SOFT TOP VEIL ON SCROLL (zero flat dark bar or hard divider) */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.dockedHeaderVeil,
          { height: topControlsTop + 76 },
          dockedHeaderStyle,
        ]}
      >
        <LinearGradient
          colors={["rgba(8, 10, 16, 0.76)", "rgba(8, 10, 16, 0.36)", "rgba(8, 10, 16, 0)"]}
          locations={[0, 0.54, 1]}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      {/* LAYER 3: ALWAYS-VISIBLE LIQUID GLASS TOP CONTROLS (< Back + Floating Contact Pill + Edit Pill) */}
      <View
        pointerEvents="box-none"
        style={[styles.topControlsRow, { top: topControlsTop }]}
      >
        <Pressable
          onPress={back}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={({ pressed }) => [
            styles.glassBackCircle,
            webGlassStyle,
            pressed && { opacity: 0.75, transform: [{ scale: 0.95 }] },
          ]}
        >
          <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
        </Pressable>

        <Animated.View style={[styles.dockedPillHost, dockedHeaderStyle]}>
          <Pressable
            onPress={() => {
              triggerLightHaptic();
              scrollViewRef.current?.scrollTo?.({ y: 0, animated: true });
            }}
            accessibilityRole="button"
            accessibilityLabel={`Scroll to top of ${contact.name}`}
            style={({ pressed }) => [
              styles.dockedContactPill,
              webGlassStyle,
              pressed && { opacity: 0.8 },
            ]}
          >
            {Platform.OS === "ios" ? (
              <BlurView intensity={64} tint="dark" style={StyleSheet.absoluteFill} pointerEvents="none" />
            ) : null}
            <Animated.View style={[styles.dockedAvatarWrap, dockedAvatarScaleStyle]}>
              {hasPhoto ? (
                <Image
                  source={{ uri: contact.avatarUrl }}
                  style={styles.dockedAvatarImg}
                  resizeMode="cover"
                />
              ) : (
                <View style={styles.dockedAvatarFallback}>
                  <Text style={styles.dockedInitials}>{initials}</Text>
                </View>
              )}
              {contact.isOnline ? <View style={styles.dockedOnlineDot} /> : null}
            </Animated.View>

            <View style={styles.dockedPillCopy}>
              <Text numberOfLines={1} style={styles.dockedName}>
                {contact.name}
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.dockedEyebrow,
                  contact.isOnline && { color: "#4ADE80", fontFamily: "Inter_600SemiBold" },
                ]}
              >
                {contact.isEventisUser
                  ? contact.isOnline
                    ? "Online"
                    : "Eventis Member"
                  : "Contact"}
              </Text>
            </View>
          </Pressable>
        </Animated.View>

        <Pressable
          onPress={() => {
            triggerLightHaptic();
            router.push({
              pathname: "/chat/edit-contact/[id]",
              params: { id: contact.id },
            } as never);
          }}
          accessibilityRole="button"
          accessibilityLabel={contact.isInAddressBook ? "Edit contact" : "Add contact"}
          style={({ pressed }) => [
            styles.glassEditPill,
            webGlassStyle,
            pressed && { opacity: 0.78, transform: [{ scale: 0.96 }] },
          ]}
        >
          <Text style={styles.glassEditPillText}>
            {contact.isInAddressBook ? "Edit" : "Add"}
          </Text>
        </Pressable>
      </View>

      {/* LAYER 4: SCROLLING POSTER CONTENT & LIQUID GLASS CARDS */}
      <Animated.ScrollView
        ref={scrollViewRef}
        style={styles.scroll}
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: topControlsTop + 52,
            paddingBottom: insets.bottom + 36,
          },
        ]}
      >
        {/* Tap the open upper portrait area to view full photo */}
        {hasPhoto ? (
          <Pressable
            onPress={() => {
              triggerLightHaptic();
              setPhotoPreviewOpen(true);
            }}
            accessibilityRole="button"
            accessibilityLabel={`View full photo of ${contact.name}`}
            style={{ height: heroSpacerHeight, width: "100%" }}
          />
        ) : (
          <View style={styles.noPhotoHero}>
            <View style={[styles.noPhotoAvatarCircle, webGlassStyle]}>
              <Text style={styles.noPhotoInitials}>{initials}</Text>
            </View>
          </View>
        )}

        {/* Hero Identity Overlay (fades cleanly into docked top bar on scroll) */}
        <Animated.View style={[styles.heroIdentity, heroIdentityFadeStyle]}>
          <View style={styles.heroStatusRow}>
            <View
              style={[
                styles.heroStatusDot,
                {
                  backgroundColor: contact.isEventisUser
                    ? contact.isOnline
                      ? "#34D399"
                      : "#0A84FF"
                    : "rgba(255,255,255,0.5)",
                },
              ]}
            />
            <Text style={styles.heroStatusText}>
              {contact.isEventisUser
                ? contact.isOnline
                  ? "Active on Eventis"
                  : "Eventis Member"
                : "Not on Eventis yet"}
            </Text>
          </View>

          <Text
            numberOfLines={2}
            maxFontSizeMultiplier={1.3}
            style={styles.heroName}
          >
            {contact.name}
          </Text>

          {/* 4 Circular Liquid-Glass Quick Action Buttons (iOS Contact Poster style) */}
          {contact.isEventisUser ? (
            <View style={styles.circleActionsRow}>
              <Pressable
                onPress={openChat}
                disabled={contact.blocked}
                accessibilityRole="button"
                accessibilityLabel="Message"
                style={({ pressed }) => [
                  styles.circleActionBtn,
                  webGlassStyle,
                  { opacity: contact.blocked ? 0.42 : pressed ? 0.72 : 1 },
                ]}
              >
                <Ionicons name="chatbubble" size={22} color="#FFFFFF" />
              </Pressable>

              <Pressable
                onPress={() => startCall("VOICE")}
                disabled={contact.blocked}
                accessibilityRole="button"
                accessibilityLabel="Audio call"
                style={({ pressed }) => [
                  styles.circleActionBtn,
                  webGlassStyle,
                  { opacity: contact.blocked ? 0.42 : pressed ? 0.72 : 1 },
                ]}
              >
                <Ionicons name="call" size={22} color="#FFFFFF" />
              </Pressable>

              <Pressable
                onPress={() => startCall("VIDEO")}
                disabled={contact.blocked}
                accessibilityRole="button"
                accessibilityLabel="Video call"
                style={({ pressed }) => [
                  styles.circleActionBtn,
                  webGlassStyle,
                  { opacity: contact.blocked ? 0.42 : pressed ? 0.72 : 1 },
                ]}
              >
                <Ionicons name="videocam" size={22} color="#FFFFFF" />
              </Pressable>

              {conversation ? (
                <Pressable
                  onPress={() => {
                    triggerLightHaptic();
                    router.replace({
                      pathname: "/chat/[id]",
                      params: {
                        id: conversation.id,
                        openSearch: String(Date.now()),
                      },
                    } as never);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Search messages"
                  style={({ pressed }) => [
                    styles.circleActionBtn,
                    webGlassStyle,
                    { opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <Ionicons name="search" size={22} color="#FFFFFF" />
                </Pressable>
              ) : (
                <Pressable
                  onPress={() => {
                    triggerLightHaptic();
                    void copyPhone();
                  }}
                  disabled={!contact.phone}
                  accessibilityRole="button"
                  accessibilityLabel="Copy phone"
                  style={({ pressed }) => [
                    styles.circleActionBtn,
                    webGlassStyle,
                    { opacity: !contact.phone ? 0.42 : pressed ? 0.72 : 1 },
                  ]}
                >
                  <Ionicons name="copy-outline" size={21} color="#FFFFFF" />
                </Pressable>
              )}
            </View>
          ) : null}

          {/* Centered Attended Events Liquid-Glass Pill */}
          {contact.isEventisUser ? (
            <View style={[styles.attendedPill, webGlassStyle]}>
              <Ionicons name="ticket-outline" size={14} color="#0A84FF" />
              <Text style={styles.attendedPillValue}>
                {statsLoading ? "…" : attendedCount}
              </Text>
              <Text style={styles.attendedPillLabel}>
                {attendedCount === 1 ? "Event attended" : "Events attended"}
              </Text>
              {hostedCount > 0 ? (
                <>
                  <View style={styles.pillDotDivider} />
                  <Text style={styles.attendedPillValue}>{hostedCount}</Text>
                  <Text style={styles.attendedPillLabel}>Hosted</Text>
                </>
              ) : null}
            </View>
          ) : null}
        </Animated.View>

        {/* CARD 1: Event Activity Summary */}
        {contact.isEventisUser ? (
          <View style={[styles.glassCard, webGlassStyle]}>
            <View style={[styles.cardRow, hostedCount > 0 ? styles.rowDivider : null]}>
              <View style={styles.cardRowLeft}>
                <Text style={styles.rowCaption}>Eventis Activity</Text>
                <Text style={styles.rowPrimary}>Events attended</Text>
              </View>
              <View style={styles.countBadge}>
                <Ionicons name="ticket-outline" size={14} color="#0A84FF" />
                <Text style={styles.countBadgeText}>
                  {statsLoading ? "—" : attendedCount}
                </Text>
              </View>
            </View>

            {hostedCount > 0 ? (
              <View style={styles.cardRow}>
                <View style={styles.cardRowLeft}>
                  <Text style={styles.rowCaption}>Organiser</Text>
                  <Text style={styles.rowPrimary}>Events hosted</Text>
                </View>
                <View style={styles.countBadge}>
                  <Ionicons name="calendar-outline" size={14} color="#0A84FF" />
                  <Text style={styles.countBadgeText}>{hostedCount}</Text>
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* CARD 2: Contact Info (Mobile / Username / About) */}
        {contact.phone || contact.username || contact.headline ? (
          <View style={[styles.glassCard, webGlassStyle]}>
            {contact.phone ? (
              <Pressable
                onPress={() => void copyPhone()}
                accessibilityRole="button"
                accessibilityLabel="Copy phone number"
                style={({ pressed }) => [
                  styles.cardRow,
                  (contact.username || contact.headline) ? styles.rowDivider : null,
                  pressed && styles.rowPressed,
                ]}
              >
                <View style={styles.cardRowLeft}>
                  <Text style={styles.rowCaption}>mobile</Text>
                  <Text style={styles.rowPrimary}>{contact.phone}</Text>
                </View>
                <Ionicons
                  name="copy-outline"
                  size={17}
                  color="rgba(255,255,255,0.58)"
                />
              </Pressable>
            ) : null}

            {contact.username ? (
              <View
                style={[
                  styles.cardRow,
                  contact.headline ? styles.rowDivider : null,
                ]}
              >
                <View style={styles.cardRowLeft}>
                  <Text style={styles.rowCaption}>username</Text>
                  <Text style={styles.rowPrimary}>@{contact.username}</Text>
                </View>
              </View>
            ) : null}

            {contact.headline ? (
              <View style={styles.cardRow}>
                <View style={styles.cardRowLeft}>
                  <Text style={styles.rowCaption}>About</Text>
                  <Text style={styles.aboutText}>{contact.headline}</Text>
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* CARD 3: Conversation & Invite Controls */}
        {conversation || !contact.isEventisUser ? (
          <View style={[styles.glassCard, webGlassStyle]}>
            {conversation ? (
              <Pressable
                onPress={() => {
                  triggerLightHaptic();
                  void run(async () => {
                    const nextMuted = !conversation.muted;
                    await chat.setMuted(conversation.id, nextMuted);
                    setNotice(
                      nextMuted
                        ? "Notifications muted"
                        : "Notifications unmuted",
                    );
                  });
                }}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.actionRow,
                  !contact.isEventisUser ? styles.rowDivider : null,
                  pressed && styles.rowPressed,
                ]}
              >
                <Ionicons
                  name={
                    conversation.muted
                      ? "notifications-off-outline"
                      : "notifications-outline"
                  }
                  size={20}
                  color="#0A84FF"
                />
                <Text style={styles.actionRowLabel}>
                  {conversation.muted ? "Unmute notifications" : "Mute notifications"}
                </Text>
                <Ionicons
                  name="chevron-forward"
                  size={18}
                  color="rgba(255,255,255,0.45)"
                />
              </Pressable>
            ) : null}

            {!contact.isEventisUser ? (
              <>
                <Pressable
                  onPress={() => {
                    triggerLightHaptic();
                    void run(() => chat.inviteContact(contact.id, "share"));
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.actionRow,
                    styles.rowDivider,
                    pressed && styles.rowPressed,
                  ]}
                >
                  <Ionicons name="share-social-outline" size={20} color="#0A84FF" />
                  <Text style={styles.actionRowLabel}>
                    {contact.invited
                      ? "Invite again via any app"
                      : "Invite to Eventis"}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    triggerLightHaptic();
                    void run(() => chat.inviteContact(contact.id, "whatsapp"));
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.actionRow,
                    contact.phone ? styles.rowDivider : null,
                    pressed && styles.rowPressed,
                  ]}
                >
                  <Ionicons name="logo-whatsapp" size={20} color="#25D366" />
                  <Text style={styles.actionRowLabel}>Invite via WhatsApp</Text>
                </Pressable>

                {contact.phone ? (
                  <Pressable
                    onPress={() => {
                      triggerLightHaptic();
                      void run(() => chat.inviteContact(contact.id, "sms"));
                    }}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.actionRow,
                      pressed && styles.rowPressed,
                    ]}
                  >
                    <Ionicons name="chatbox-outline" size={20} color="#0A84FF" />
                    <Text style={styles.actionRowLabel}>Send via SMS</Text>
                  </Pressable>
                ) : null}
              </>
            ) : null}
          </View>
        ) : null}

        {/* CARD 4: Safety & Chat Management */}
        {conversation || contact.isEventisUser || chat.isDemoMode ? (
          <View style={[styles.glassCard, webGlassStyle]}>
            {conversation ? (
              <>
                <Pressable
                  onPress={() => {
                    triggerLightHaptic();
                    setAction("clear");
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.actionRow,
                    styles.rowDivider,
                    pressed && styles.rowPressed,
                  ]}
                >
                  <Ionicons name="trash-outline" size={20} color="#F87171" />
                  <Text style={[styles.actionRowLabel, styles.destructiveText]}>
                    Clear chat
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    triggerLightHaptic();
                    setAction("delete");
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.actionRow,
                    contact.isEventisUser || chat.isDemoMode
                      ? styles.rowDivider
                      : null,
                    pressed && styles.rowPressed,
                  ]}
                >
                  <Ionicons
                    name="close-circle-outline"
                    size={20}
                    color="#F87171"
                  />
                  <Text style={[styles.actionRowLabel, styles.destructiveText]}>
                    Delete chat
                  </Text>
                </Pressable>
              </>
            ) : null}

            {contact.isEventisUser || chat.isDemoMode ? (
              <>
                <Pressable
                  onPress={() => {
                    triggerLightHaptic();
                    setAction("block");
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.actionRow,
                    styles.rowDivider,
                    pressed && styles.rowPressed,
                  ]}
                >
                  <Ionicons name="ban-outline" size={20} color="#F87171" />
                  <Text style={[styles.actionRowLabel, styles.destructiveText]}>
                    {contact.blocked ? "Unblock contact" : "Block contact"}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    triggerLightHaptic();
                    setAction("report");
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.actionRow,
                    pressed && styles.rowPressed,
                  ]}
                >
                  <Ionicons name="flag-outline" size={20} color="#F87171" />
                  <Text style={[styles.actionRowLabel, styles.destructiveText]}>
                    Report contact
                  </Text>
                </Pressable>
              </>
            ) : null}
          </View>
        ) : null}

        <Text style={styles.disclaimer}>
          {chat.isDemoMode
            ? "Local demo: blocking applies on this device. Reports are saved locally and are not submitted to a moderation team."
            : "Blocking and reports are handled by Eventis moderation."}
        </Text>

        {notice ? (
          <Text accessibilityLiveRegion="polite" style={styles.notice}>
            {notice}
          </Text>
        ) : null}
        {error ? (
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.notice, styles.destructiveText]}
          >
            {error}
          </Text>
        ) : null}
      </Animated.ScrollView>

      {/* Full-screen Profile Photo Lightbox */}
      <Modal
        visible={photoPreviewOpen && hasPhoto}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setPhotoPreviewOpen(false)}
      >
        <Pressable
          style={styles.lightboxBackdrop}
          onPress={() => setPhotoPreviewOpen(false)}
        >
          {Platform.OS === "ios" ? (
            <BlurView
              intensity={65}
              tint="dark"
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          <Pressable
            onPress={() => setPhotoPreviewOpen(false)}
            accessibilityRole="button"
            accessibilityLabel="Close photo"
            style={[styles.lightboxClose, { top: insets.top + 14 }]}
          >
            <Ionicons name="close" size={22} color="#FFFFFF" />
          </Pressable>
          {hasPhoto ? (
            <Image
              source={{ uri: contact.avatarUrl }}
              style={styles.lightboxImage}
              resizeMode="contain"
            />
          ) : null}
        </Pressable>
      </Modal>

      <ChatConfirmDialog
        visible={action === "block"}
        title={
          contact.blocked ? "Unblock this contact?" : "Block this contact?"
        }
        description={
          contact.blocked
            ? "You will be able to message this contact again."
            : chat.isDemoMode
              ? "You will not be able to send or simulate receiving messages from this contact on this device."
              : "You will not be able to message or call this contact."
        }
        confirmLabel={contact.blocked ? "Unblock" : "Block"}
        destructive={!contact.blocked}
        onConfirm={() => {
          setAction(null);
          void run(() => chat.setBlocked(id, !contact.blocked));
        }}
        onClose={() => setAction(null)}
      />

      <ChatConfirmDialog
        visible={action === "clear"}
        title="Clear this conversation?"
        description="All messages will be removed from this device. The contact stays in your chats."
        confirmLabel="Clear"
        destructive
        onConfirm={() => {
          setAction(null);
          if (!conversation) return;
          void run(async () => {
            await chat.clearConversation(conversation.id);
            setNotice("Chat cleared");
          });
        }}
        onClose={() => setAction(null)}
      />

      <ChatConfirmDialog
        visible={action === "delete"}
        title="Delete this conversation?"
        description="This removes the chat and its messages from this device. You can start a new chat with this contact later."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          setAction(null);
          if (!conversation) return;
          void run(async () => {
            await chat.clearConversation(conversation.id, true);
            router.dismissTo("/chat");
          });
        }}
        onClose={() => setAction(null)}
      />

      <ChatActionSheet
        visible={action === "report"}
        title="Why are you reporting?"
        subtitle={
          chat.isDemoMode
            ? "Choose a reason. This demo saves the report locally only."
            : "Choose a reason. Your report is sent to Eventis moderation."
        }
        actions={["Spam", "Harassment", "Inappropriate content", "Other"].map(
          (reason) => ({
            label: reason,
            icon: "flag-outline",
            onPress: () =>
              void run(async () => {
                await chat.reportContact(id, reason);
                setNotice(
                  chat.isDemoMode
                    ? "Report saved locally — not submitted"
                    : "Report submitted to Eventis moderation",
                );
              }),
          }),
        )}
        onClose={() => setAction(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#08080B",
  },
  pinnedPhotoLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: "hidden",
  },
  fullPhoto: {
    width: "100%",
    height: "100%",
  },
  restingPhotoVeil: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(10, 12, 18, 0.26)",
  },
  scrolledBlurTint: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(12, 16, 26, 0.34)",
  },
  dockedHeaderVeil: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 18,
  },
  dockedPillHost: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    paddingHorizontal: 8,
  },
  dockedContactPill: {
    maxWidth: "100%",
    height: 42,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.24)",
    backgroundColor: Platform.OS === "ios" ? "rgba(18, 20, 28, 0.44)" : "rgba(18, 20, 28, 0.72)",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 6,
    paddingRight: 13,
    overflow: "hidden",
  },
  dockedAvatarWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    position: "relative",
  },
  dockedAvatarImg: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  dockedAvatarFallback: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  dockedInitials: {
    fontFamily: "Inter_700Bold",
    fontSize: 11,
    color: "#FFFFFF",
  },
  dockedOnlineDot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: "#22C55E",
    borderWidth: 1.5,
    borderColor: "#14161F",
  },
  dockedPillCopy: {
    flexShrink: 1,
    minWidth: 0,
    justifyContent: "center",
  },
  dockedName: {
    fontFamily: "Inter_700Bold",
    fontSize: 13.5,
    color: "#FFFFFF",
    letterSpacing: -0.2,
    lineHeight: 16,
  },
  dockedEyebrow: {
    fontFamily: "Inter_400Regular",
    fontSize: 10.5,
    color: "rgba(255, 255, 255, 0.64)",
    lineHeight: 13,
  },
  topControlsRow: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 25,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  glassBackCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    backgroundColor: "rgba(24, 28, 38, 0.38)",
    alignItems: "center",
    justifyContent: "center",
  },
  glassEditPill: {
    minWidth: 64,
    height: 42,
    paddingHorizontal: 18,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    backgroundColor: "rgba(24, 28, 38, 0.38)",
    alignItems: "center",
    justifyContent: "center",
  },
  glassEditPillText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 15,
    color: "#FFFFFF",
  },
  scroll: {
    flex: 1,
    width: "100%",
  },
  content: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    paddingHorizontal: 16,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 15,
  },
  noPhotoHero: {
    alignItems: "center",
    paddingTop: 28,
    paddingBottom: 16,
  },
  noPhotoAvatarCircle: {
    width: 118,
    height: 118,
    borderRadius: 59,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    borderWidth: 1.5,
    borderColor: "rgba(255, 255, 255, 0.28)",
  },
  noPhotoInitials: {
    fontFamily: "Inter_800ExtraBold",
    fontSize: 42,
    color: "#FFFFFF",
    letterSpacing: -1,
  },
  heroIdentity: {
    alignItems: "center",
    paddingHorizontal: 8,
    paddingBottom: 22,
  },
  heroStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 4,
  },
  heroStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  heroStatusText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 13,
    color: "rgba(255,255,255,0.88)",
    textShadowColor: "rgba(0,0,0,0.45)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  heroName: {
    fontFamily: "Inter_800ExtraBold",
    fontSize: 34,
    lineHeight: 40,
    color: "#FFFFFF",
    textAlign: "center",
    letterSpacing: -0.6,
    marginBottom: 18,
    textShadowColor: "rgba(0,0,0,0.42)",
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 10,
  },
  circleActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    marginBottom: 18,
  },
  circleActionBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    backgroundColor: "rgba(28, 36, 52, 0.56)",
    alignItems: "center",
    justifyContent: "center",
  },
  attendedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.20)",
    backgroundColor: "rgba(24, 30, 44, 0.54)",
  },
  attendedPillValue: {
    fontFamily: "Inter_800ExtraBold",
    fontSize: 13,
    color: "#FFFFFF",
  },
  attendedPillLabel: {
    fontFamily: "Inter_500Medium",
    fontSize: 13,
    color: "rgba(255,255,255,0.82)",
  },
  pillDotDivider: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.38)",
    marginHorizontal: 2,
  },
  glassCard: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    backgroundColor: "rgba(26, 34, 52, 0.54)",
    marginBottom: 14,
    overflow: "hidden",
  },
  cardRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 15,
    gap: 12,
  },
  cardRowLeft: {
    flex: 1,
    gap: 3,
  },
  rowCaption: {
    fontFamily: "Inter_500Medium",
    fontSize: 12,
    color: "rgba(255,255,255,0.68)",
  },
  rowPrimary: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 16,
    color: "#FFFFFF",
  },
  aboutText: {
    fontFamily: "Inter_400Regular",
    fontSize: 15,
    lineHeight: 22,
    color: "#FFFFFF",
  },
  countBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(10, 132, 255, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.30)",
  },
  countBadgeText: {
    fontFamily: "Inter_800ExtraBold",
    fontSize: 15,
    color: "#FFFFFF",
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 18,
    paddingVertical: 16,
    minHeight: 54,
  },
  actionRowLabel: {
    flex: 1,
    fontFamily: "Inter_600SemiBold",
    fontSize: 16,
    color: "#FFFFFF",
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255,255,255,0.16)",
  },
  rowPressed: {
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  destructiveText: {
    color: "#FCA5A5",
  },
  disclaimer: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
    color: "rgba(255,255,255,0.60)",
    marginTop: 6,
    paddingHorizontal: 12,
  },
  notice: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 13,
    textAlign: "center",
    color: "#0A84FF",
    marginTop: 12,
  },
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: "rgba(5, 5, 8, 0.88)",
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  lightboxClose: {
    position: "absolute",
    right: 18,
    zIndex: 10,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  lightboxImage: {
    width: "100%",
    height: "75%",
    borderRadius: 18,
  },
});
