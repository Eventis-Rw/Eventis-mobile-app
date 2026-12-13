import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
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

  const scrollY = useSharedValue(0);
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

  // Living Apple-Music style backdrop that breathes & adopts the profile photo's colors
  const ambientMeshStyle = useAnimatedStyle(() => {
    const t = ambientPhase.value;
    const pull = scrollY.value < 0 ? -scrollY.value : 0;
    const pullZoom = Math.min(0.16, pull / Math.max(1, windowHeight));
    return {
      transform: [
        { scale: 1.34 + t * 0.08 + pullZoom },
        { translateX: (t - 0.5) * 20 },
        { translateY: (0.5 - t) * 14 },
      ],
    };
  }, [windowHeight]);

  // Extra frosted depth veil as user scrolls down through cards
  const scrollDepthScrimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [10, 180],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }));

  // Floating header bar title fades in cleanly once the hero name scrolls past
  const compactTitleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [110, 175],
      [0, 1],
      Extrapolation.CLAMP,
    ),
    transform: [
      {
        translateY: interpolate(
          scrollY.value,
          [110, 175],
          [8, 0],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const heroAvatarParallaxStyle = useAnimatedStyle(() => {
    const scale = interpolate(
      scrollY.value,
      [-80, 0, 140],
      [1.08, 1, 0.88],
      Extrapolation.CLAMP,
    );
    return { transform: [{ scale }] };
  });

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

  const hasPhoto = Boolean(contact.avatarUrl && !avatarFailed);
  const webGlassStyle =
    Platform.OS === "web"
      ? ({
          backdropFilter: "blur(24px) saturate(1.45)",
          WebkitBackdropFilter: "blur(24px) saturate(1.45)",
        } as object)
      : null;

  const attendedCount = stats?.attendedEventsCount ?? 0;
  const hostedCount = stats?.hostedEventsCount ?? 0;
  const topBarHeight = insets.top + 56;

  return (
    <View style={styles.root}>
      {/* LAYER 1: FULL-BLEED LIVING BLURRED PROFILE COLOR BACKDROP */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {hasPhoto ? (
          <>
            <Animated.Image
              source={{ uri: contact.avatarUrl }}
              style={[StyleSheet.absoluteFill, ambientMeshStyle]}
              resizeMode="cover"
              blurRadius={Platform.OS === "ios" ? 58 : 38}
              onError={() => setAvatarFailed(true)}
            />
            {Platform.OS === "ios" ? (
              <BlurView
                intensity={52}
                tint="dark"
                style={StyleSheet.absoluteFill}
              />
            ) : null}
            {/* Smooth atmospheric veil preserving rich avatar tones while keeping text razor sharp */}
            <LinearGradient
              colors={[
                "rgba(10,10,14,0.28)",
                "rgba(10,10,14,0.38)",
                "rgba(10,10,14,0.58)",
                "rgba(8,8,12,0.82)",
              ]}
              locations={[0, 0.34, 0.68, 1]}
              style={StyleSheet.absoluteFill}
            />
          </>
        ) : (
          <LinearGradient
            colors={["#261D10", "#14110D", "#0B0B0F", "#08080A"]}
            locations={[0, 0.35, 0.72, 1]}
            style={StyleSheet.absoluteFill}
          />
        )}

        {/* Scroll-reactive depth wash as cards rise */}
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            styles.scrollDepthScrim,
            scrollDepthScrimStyle,
          ]}
        />
      </View>

      {/* LAYER 2: FLOATING GLASS TOP BAR */}
      <View
        style={[
          styles.floatingHeader,
          { paddingTop: insets.top + 8, height: topBarHeight },
        ]}
      >
        <Pressable
          onPress={back}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={({ pressed }) => [
            styles.backCircle,
            webGlassStyle,
            pressed && { opacity: 0.75, transform: [{ scale: 0.96 }] },
          ]}
        >
          <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
        </Pressable>

        <Animated.Text
          numberOfLines={1}
          style={[styles.floatingTitle, compactTitleStyle]}
        >
          {contact.name}
        </Animated.Text>

        <View style={{ width: 40, height: 40 }} />
      </View>

      {/* LAYER 3: SCROLLING FROSTED GLASS PROFILE CONTENT */}
      <Animated.ScrollView
        style={styles.scroll}
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: topBarHeight + 12,
            paddingBottom: insets.bottom + 36,
          },
        ]}
      >
        {/* Hero Identity */}
        <View style={styles.identity}>
          <Animated.View style={heroAvatarParallaxStyle}>
            <Pressable
              disabled={!hasPhoto}
              onPress={() => {
                triggerLightHaptic();
                setPhotoPreviewOpen(true);
              }}
              accessibilityRole={hasPhoto ? "button" : "image"}
              accessibilityLabel={`Photo of ${contact.name}`}
              style={({ pressed }) => [
                styles.avatarRing,
                pressed && hasPhoto && { opacity: 0.9, transform: [{ scale: 0.98 }] },
              ]}
            >
              {hasPhoto ? (
                <Image
                  source={{ uri: contact.avatarUrl }}
                  style={styles.avatarImg}
                  resizeMode="cover"
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                <View style={styles.avatarFallback}>
                  <Ionicons name="person" size={46} color="#F5B82E" />
                </View>
              )}
              {contact.isOnline ? <View style={styles.onlineDot} /> : null}
            </Pressable>
          </Animated.View>

          <Text
            numberOfLines={2}
            maxFontSizeMultiplier={1.35}
            style={styles.name}
          >
            {contact.name}
          </Text>

          {contact.phone ? (
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
              style={styles.phone}
            >
              {contact.phone}
            </Text>
          ) : null}

          <View style={[styles.memberPill, webGlassStyle]}>
            <View
              style={[
                styles.memberDot,
                {
                  backgroundColor: contact.isEventisUser
                    ? contact.isOnline
                      ? "#34D399"
                      : "#F5B82E"
                    : "rgba(255,255,255,0.45)",
                },
              ]}
            />
            <Text style={styles.memberPillText}>
              {contact.isEventisUser
                ? contact.isOnline
                  ? "Active on Eventis"
                  : "Eventis Member"
                : "Not on Eventis yet"}
            </Text>
          </View>
        </View>

        {/* Attended Events Stat Strip (Live count from Eventis-api) */}
        {contact.isEventisUser ? (
          <View style={[styles.statsCard, webGlassStyle]}>
            <View style={styles.statItem}>
              <View style={styles.statIconBadge}>
                <Ionicons name="ticket-outline" size={18} color="#F5B82E" />
              </View>
              <View style={styles.statCopy}>
                <Text style={styles.statValue}>
                  {statsLoading ? "—" : attendedCount}
                </Text>
                <Text style={styles.statLabel}>
                  {attendedCount === 1 ? "Event attended" : "Events attended"}
                </Text>
              </View>
            </View>

            {hostedCount > 0 ? (
              <>
                <View style={styles.statDivider} />
                <View style={styles.statItem}>
                  <View style={styles.statIconBadge}>
                    <Ionicons name="calendar-outline" size={18} color="#F5B82E" />
                  </View>
                  <View style={styles.statCopy}>
                    <Text style={styles.statValue}>{hostedCount}</Text>
                    <Text style={styles.statLabel}>
                      {hostedCount === 1 ? "Event hosted" : "Events hosted"}
                    </Text>
                  </View>
                </View>
              </>
            ) : null}
          </View>
        ) : null}

        {/* Frosted Quick Actions Row */}
        {contact.isEventisUser ? (
          <View style={styles.quickGrid}>
            <Pressable
              onPress={() => startCall("VOICE")}
              disabled={contact.blocked}
              accessibilityRole="button"
              accessibilityLabel="Audio call"
              style={({ pressed }) => [
                styles.quickTile,
                webGlassStyle,
                { opacity: contact.blocked ? 0.45 : pressed ? 0.72 : 1 },
              ]}
            >
              <Ionicons name="call-outline" size={21} color="#F5B82E" />
              <Text style={styles.quickLabel}>Audio</Text>
            </Pressable>

            <Pressable
              onPress={() => startCall("VIDEO")}
              disabled={contact.blocked}
              accessibilityRole="button"
              accessibilityLabel="Video call"
              style={({ pressed }) => [
                styles.quickTile,
                webGlassStyle,
                { opacity: contact.blocked ? 0.45 : pressed ? 0.72 : 1 },
              ]}
            >
              <Ionicons name="videocam-outline" size={21} color="#F5B82E" />
              <Text style={styles.quickLabel}>Video</Text>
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
                  styles.quickTile,
                  webGlassStyle,
                  { opacity: pressed ? 0.72 : 1 },
                ]}
              >
                <Ionicons name="search-outline" size={21} color="#F5B82E" />
                <Text style={styles.quickLabel}>Search</Text>
              </Pressable>
            ) : null}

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
                accessibilityLabel={
                  conversation.muted
                    ? "Unmute conversation"
                    : "Mute conversation"
                }
                style={({ pressed }) => [
                  styles.quickTile,
                  webGlassStyle,
                  { opacity: pressed ? 0.72 : 1 },
                ]}
              >
                <Ionicons
                  name={
                    conversation.muted
                      ? "notifications-off"
                      : "notifications-outline"
                  }
                  size={21}
                  color="#F5B82E"
                />
                <Text style={styles.quickLabel}>
                  {conversation.muted ? "Unmute" : "Mute"}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {/* About Card */}
        {contact.headline ? (
          <View style={[styles.glassCard, webGlassStyle]}>
            <Text style={styles.cardEyebrow}>About</Text>
            <Text style={styles.about}>{contact.headline}</Text>
          </View>
        ) : null}

        {/* Primary Contact Actions Group */}
        <View style={[styles.groupCard, webGlassStyle]}>
          <Pressable
            onPress={() => {
              triggerLightHaptic();
              router.push({
                pathname: "/chat/edit-contact/[id]",
                params: { id: contact.id },
              } as never);
            }}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.groupRow,
              styles.groupRowBorder,
              pressed && styles.groupRowPressed,
            ]}
          >
            <Ionicons name="pencil-outline" size={20} color="#F5B82E" />
            <Text style={styles.rowLabel}>
              {contact.isInAddressBook ? "Edit contact" : "Add to contacts"}
            </Text>
            <Ionicons
              name="chevron-forward"
              size={18}
              color="rgba(255,255,255,0.45)"
            />
          </Pressable>

          {contact.isEventisUser ? (
            <Pressable
              onPress={() => {
                triggerLightHaptic();
                void run(async () => {
                  const target =
                    conversation ?? (await chat.startConversation(id));
                  router.dismissTo({
                    pathname: "/chat/[id]",
                    params: { id: target.id },
                  });
                });
              }}
              disabled={contact.blocked}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.groupRow,
                pressed && !contact.blocked && styles.groupRowPressed,
              ]}
            >
              <Ionicons
                name="chatbubble-outline"
                size={20}
                color={contact.blocked ? "rgba(255,255,255,0.32)" : "#F5B82E"}
              />
              <Text
                style={[
                  styles.rowLabel,
                  contact.blocked && { color: "rgba(255,255,255,0.38)" },
                ]}
              >
                Message
              </Text>
              <Ionicons
                name="chevron-forward"
                size={18}
                color="rgba(255,255,255,0.45)"
              />
            </Pressable>
          ) : (
            <>
              <Pressable
                onPress={() => {
                  triggerLightHaptic();
                  void run(() => chat.inviteContact(contact.id, "share"));
                }}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.groupRow,
                  styles.groupRowBorder,
                  pressed && styles.groupRowPressed,
                ]}
              >
                <Ionicons name="share-social-outline" size={20} color="#F5B82E" />
                <Text style={styles.rowLabel}>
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
                  styles.groupRow,
                  contact.phone ? styles.groupRowBorder : null,
                  pressed && styles.groupRowPressed,
                ]}
              >
                <Ionicons name="logo-whatsapp" size={20} color="#25D366" />
                <Text style={styles.rowLabel}>Invite via WhatsApp</Text>
              </Pressable>

              {contact.phone ? (
                <Pressable
                  onPress={() => {
                    triggerLightHaptic();
                    void run(() => chat.inviteContact(contact.id, "sms"));
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.groupRow,
                    pressed && styles.groupRowPressed,
                  ]}
                >
                  <Ionicons name="chatbox-outline" size={20} color="#F5B82E" />
                  <Text style={styles.rowLabel}>Send via SMS</Text>
                </Pressable>
              ) : null}
            </>
          )}
        </View>

        {/* Destructive & Safety Group */}
        {conversation || contact.isEventisUser || chat.isDemoMode ? (
          <View style={[styles.groupCard, webGlassStyle]}>
            {conversation ? (
              <>
                <Pressable
                  onPress={() => {
                    triggerLightHaptic();
                    setAction("clear");
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.groupRow,
                    styles.groupRowBorder,
                    pressed && styles.groupRowPressed,
                  ]}
                >
                  <Ionicons name="trash-outline" size={20} color="#F87171" />
                  <Text style={[styles.rowLabel, styles.destructiveText]}>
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
                    styles.groupRow,
                    contact.isEventisUser || chat.isDemoMode
                      ? styles.groupRowBorder
                      : null,
                    pressed && styles.groupRowPressed,
                  ]}
                >
                  <Ionicons
                    name="close-circle-outline"
                    size={20}
                    color="#F87171"
                  />
                  <Text style={[styles.rowLabel, styles.destructiveText]}>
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
                    styles.groupRow,
                    styles.groupRowBorder,
                    pressed && styles.groupRowPressed,
                  ]}
                >
                  <Ionicons name="ban-outline" size={20} color="#F87171" />
                  <Text style={[styles.rowLabel, styles.destructiveText]}>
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
                    styles.groupRow,
                    pressed && styles.groupRowPressed,
                  ]}
                >
                  <Ionicons name="flag-outline" size={20} color="#F87171" />
                  <Text style={[styles.rowLabel, styles.destructiveText]}>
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
    backgroundColor: "#08080A",
  },
  scroll: {
    flex: 1,
    width: "100%",
  },
  content: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    paddingHorizontal: 18,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 15,
  },
  scrollDepthScrim: {
    backgroundColor: "rgba(8, 8, 12, 0.34)",
  },
  floatingHeader: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    gap: 10,
  },
  backCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.20)",
    backgroundColor: "rgba(18, 18, 24, 0.48)",
    alignItems: "center",
    justifyContent: "center",
  },
  floatingTitle: {
    flex: 1,
    textAlign: "center",
    fontFamily: "Inter_700Bold",
    fontSize: 16,
    color: "#FFFFFF",
  },
  identity: {
    width: "100%",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingTop: 6,
    paddingBottom: 20,
    gap: 6,
  },
  avatarRing: {
    width: 118,
    height: 118,
    borderRadius: 59,
    padding: 3,
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.32)",
    backgroundColor: "rgba(255,255,255,0.10)",
    marginBottom: 8,
    shadowColor: "#000000",
    shadowOpacity: 0.42,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  avatarImg: {
    width: "100%",
    height: "100%",
    borderRadius: 56,
  },
  avatarFallback: {
    width: "100%",
    height: "100%",
    borderRadius: 56,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(245, 184, 46, 0.16)",
  },
  onlineDot: {
    position: "absolute",
    right: 6,
    bottom: 6,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: "#34D399",
    borderWidth: 2.5,
    borderColor: "#0C0C10",
  },
  name: {
    maxWidth: "100%",
    fontFamily: "Inter_800ExtraBold",
    fontSize: 26,
    lineHeight: 32,
    color: "#FFFFFF",
    textAlign: "center",
    letterSpacing: -0.4,
  },
  phone: {
    fontFamily: "Inter_500Medium",
    fontSize: 14,
    color: "rgba(255,255,255,0.72)",
  },
  memberPill: {
    marginTop: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  memberDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  memberPillText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 12,
    color: "rgba(255,255,255,0.92)",
  },
  statsCard: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    backgroundColor: "rgba(255,255,255,0.10)",
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  statItem: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 11,
  },
  statIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.28)",
    alignItems: "center",
    justifyContent: "center",
  },
  statCopy: {
    gap: 1,
  },
  statValue: {
    fontFamily: "Inter_800ExtraBold",
    fontSize: 19,
    color: "#FFFFFF",
    lineHeight: 22,
  },
  statLabel: {
    fontFamily: "Inter_500Medium",
    fontSize: 12,
    color: "rgba(255,255,255,0.70)",
  },
  statDivider: {
    width: 1,
    height: 32,
    backgroundColor: "rgba(255,255,255,0.16)",
    marginHorizontal: 8,
  },
  quickGrid: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 14,
  },
  quickTile: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    backgroundColor: "rgba(255,255,255,0.10)",
  },
  quickLabel: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 12,
    color: "#FFFFFF",
  },
  glassCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    backgroundColor: "rgba(255,255,255,0.10)",
    padding: 16,
    marginBottom: 14,
    gap: 6,
  },
  cardEyebrow: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 11,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: "rgba(255,255,255,0.60)",
  },
  about: {
    fontFamily: "Inter_400Regular",
    fontSize: 15,
    lineHeight: 22,
    color: "#FFFFFF",
  },
  groupCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    backgroundColor: "rgba(255,255,255,0.10)",
    marginBottom: 14,
    overflow: "hidden",
  },
  groupRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 15,
    minHeight: 54,
  },
  groupRowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255,255,255,0.14)",
  },
  groupRowPressed: {
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  rowLabel: {
    flex: 1,
    fontFamily: "Inter_600SemiBold",
    fontSize: 15,
    color: "#FFFFFF",
  },
  destructiveText: {
    color: "#F87171",
  },
  disclaimer: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
    color: "rgba(255,255,255,0.55)",
    marginTop: 6,
    paddingHorizontal: 12,
  },
  notice: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 13,
    textAlign: "center",
    color: "#F5B82E",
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
