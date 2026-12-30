import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "@/utils/haptics";
import { StatusBar } from "expo-status-bar";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { EVENTIS_WEB_ORIGIN } from "@/utils/openEventisWeb";
import {
  liveDirectoryApi,
  liveRequestId,
  publicLiveImage,
  publicLivePerson,
  type LiveDirectory,
  type LiveEventReference,
  type LiveQueueTicket,
} from "@/services/liveDirectoryService";
import { ApiError } from "@/utils/apiClient";
import type { PublisherEvent } from "@/services/publisherService";
import { useLiveBroadcast } from "@/hooks/useLiveBroadcast";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import {
  reservationSession,
  roomState,
  type BroadcastSession,
} from "@/services/liveBroadcastProtocol";
import { LiveMediaControls } from "./LiveMediaControls";
import { mediaUnavailableReason, requestLiveMediaPermissions } from "@/services/liveMedia";
import {
  liveBalance,
  reduceLive,
  type LiveAction,
  type LivePerson,
  type LiveState,
} from "@/services/liveState";
import {
  getLiveWallet,
  preloadLiveGifts,
  sendLiveGift,
  useLiveFeatureFlags,
} from "@/services/liveCoinsService";
import {
  getHostAccess,
  submitHostRequest,
  type LiveHostAccess,
} from "@/services/liveHostAccessService";
import { useLiveDemo } from "@/hooks/useLiveDemo";
import {
  LiveAvatar,
  LiveButton,
  LiveOverlayAction,
  LiveSheet,
  liveColors as c,
  liveStyles as s,
} from "./LivePrimitives";
import { LiveRoomView } from "./LiveRoomView";
import { LiveBroadcastStage } from "./LiveBroadcastStage";
import { LiveGuestPreparation } from "./LiveGuestPreparation";
import { LiveCameraPreview } from "./LiveCameraPreview";
import { BootstrapIcon } from "@/components/icons/BootstrapIcons";

type AccessCheck = { label: string; met: boolean; value?: string };

export function LiveBroadcastEntry({
  person,
  onClose,
  initialSession,
  sampleWallet,
  events = [],
  checks = [],
}: {
  person: LivePerson;
  onClose: () => void;
  initialSession?: BroadcastSession;
  sampleWallet?: ReturnType<typeof useLiveDemo>;
  events?: PublisherEvent[];
  checks?: AccessCheck[];
}) {
  const insets = useAppSafeAreaInsets();
  const [session, setSession] = useState<BroadcastSession | null>(
    initialSession ?? null
  );
  const [closeSignal, setCloseSignal] = useState(0);

  const [directory, setDirectory] = useState<LiveDirectory | null>(null);
  const [mode, setMode] = useState<"video" | "voice">("video");
  const [facing, setFacing] = useState<"front" | "back">("front");
  const [title, setTitle] = useState("");
  const [eventId, setEventId] = useState<string | undefined>();
  const [eventPicker, setEventPicker] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [chatEnabled, setChatEnabled] = useState(true);
  const [queue, setQueue] = useState<LiveQueueTicket | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needsSettings, setNeedsSettings] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [hostAccess, setHostAccess] = useState<LiveHostAccess | null>(null);
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [reasonText, setReasonText] = useState("");
  const [requestBusy, setRequestBusy] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [toast, setToast] = useState("");

  const operation = useRef("");
  const mounted = useRef(true);
  const lock = useRef(false);
  const startRef = useRef<() => Promise<void>>(async () => {});
  const unavailable = mediaUnavailableReason();
  const event = events.find((e) => e.id === eventId);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refreshHostAccess = () => {
    void getHostAccess()
      .then((access) => {
        if (mounted.current) setHostAccess(access);
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (!initialSession) refreshHostAccess();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active" && !initialSession) refreshHostAccess();
    });
    return () => sub.remove();
  }, [initialSession]);

  // While a request is pending, poll so the Go LIVE button enables itself the
  // moment an admin approves it — no need to leave and reopen this screen.
  useEffect(() => {
    if (initialSession || hostAccess?.request?.status !== "PENDING") return;
    const interval = setInterval(refreshHostAccess, 15000);
    return () => clearInterval(interval);
  }, [initialSession, hostAccess?.request?.status]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const submitRequest = async () => {
    const reason = reasonText.trim();
    if (reason.length < 20 || reason.length > 1000) return;
    setRequestBusy(true);
    setRequestError("");
    try {
      const result = await submitHostRequest(reason);
      if (!mounted.current) return;
      setRequestModalOpen(false);
      setReasonText("");
      setToast("Request sent. We'll notify you when it's reviewed.");
      setHostAccess((prev) => ({
        eligible: prev?.eligible ?? false,
        via: prev?.via ?? null,
        canRequest: false,
        cooldownUntil: prev?.cooldownUntil ?? null,
        request: {
          id: result.id,
          status: result.status,
          reason,
          adminNote: null,
          createdAt: result.createdAt,
          reviewedAt: null,
        },
      }));
    } catch (e) {
      if (!mounted.current) return;
      if (e instanceof ApiError && e.code === "LIVE_ALREADY_ELIGIBLE") {
        setRequestError("You're already eligible to go live.");
        refreshHostAccess();
      } else if (e instanceof ApiError && e.code === "LIVE_HOST_REQUEST_PENDING") {
        setRequestError("You already have a request under review.");
        refreshHostAccess();
      } else if (e instanceof ApiError && e.code === "LIVE_HOST_REQUEST_COOLDOWN") {
        setRequestError("Please wait before requesting access again.");
        refreshHostAccess();
      } else {
        setRequestError(
          e instanceof Error ? e.message : "Couldn't submit your request. Please try again.",
        );
      }
    } finally {
      if (mounted.current) setRequestBusy(false);
    }
  };

  const refreshAccess = () => {
    setError("");
    void liveDirectoryApi
      .list()
      .then((value) => {
        if (mounted.current) setDirectory(value);
      })
      .catch((e) => {
        if (mounted.current) setError(e.message);
      });
  };

  useEffect(() => {
    if (!initialSession) refreshAccess();
  }, [initialSession]);

  useEffect(() => {
    if (!queue) return;
    let disposed = false;
    let polling = false;
    const poll = async () => {
      if (polling || AppState.currentState !== "active") return;
      polling = true;
      try {
        const next = await liveDirectoryApi.pollQueue(queue);
        if (!disposed) {
          setQueue(next);
          setError("");
        }
      } catch (e) {
        if (!disposed) {
          setError(
            e instanceof Error ? e.message : "The queue couldn’t refresh."
          );
          if (e instanceof ApiError && e.status === 404) {
            setQueue(null);
            operation.current = "";
          }
        }
      } finally {
        polling = false;
      }
    };
    const timer = setInterval(() => void poll(), 10000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [queue?.id]);

  // Leaving this screen (backing out, a connection hiccup's "Back to Live",
  // the hardware back button while still connecting) must never end the
  // broadcast for everyone else — only the explicit "End Live for everyone"
  // button does that (it calls liveDirectoryApi.end itself, inside
  // useLiveBroadcast's own "end" action handling). If the host doesn't come
  // back, the backend's own heartbeat keep-alive naturally lets the listing
  // expire — that's what gives a dropped connection a real chance to
  // reconnect instead of killing the stream the instant this screen closes.
  const close = () => {
    if (queue) void liveDirectoryApi.cancelQueue(queue).catch(() => {});
    onClose();
  };

  const handleGoLiveTap = async () => {
    if (lock.current || busy || countdown !== null) return;
    if (unavailable) {
      setError(unavailable);
      return;
    }
    setError("");
    setNeedsSettings(false);
    try {
      const perms = await requestLiveMediaPermissions(mode);
      if (!mounted.current) return;
      if (!perms.microphone) {
        setNeedsSettings(!perms.canAskAgain);
        setError("Allow microphone access to go live.");
        return;
      }
      if (mode === "video" && !perms.camera) {
        setNeedsSettings(!perms.canAskAgain);
        setError(
          "Allow camera access to start a video Live, or switch to Audio mode.",
        );
        return;
      }
    } catch {
      if (mounted.current) {
        setError("Couldn't verify microphone and camera permissions. Please try again.");
      }
      return;
    }
    // Starting the 3-2-1 countdown unmounts LiveCameraPreview immediately so
    // Android Camera2 has a full 3 seconds to release hardware before LiveKit opens it.
    setCountdown(3);
  };

  const start = async () => {
    if (lock.current) return;
    if (unavailable) {
      setError(unavailable);
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    setNeedsSettings(false);
    operation.current ||= liveRequestId();
    let linked: LiveEventReference | undefined;
    const broadcastTitle = title.trim() || `${person.name}'s Live Stream`;
    try {
      const perms = await requestLiveMediaPermissions(mode);
      if (!perms.microphone) {
        setNeedsSettings(!perms.canAskAgain);
        setError("Allow microphone access to go live.");
        return;
      }
      if (mode === "video" && !perms.camera) {
        setNeedsSettings(!perms.canAskAgain);
        setError(
          "Allow camera access to start a video Live, or switch to Audio mode.",
        );
        return;
      }

      // Brief safety settle if called directly (e.g. from queue claim) on Android.
      if (Platform.OS === "android" && mode === "video") {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }

      linked = event
        ? {
            id: event.id,
            title: event.title,
            ...(publicLiveImage(event.image)
              ? { image: publicLiveImage(event.image) }
              : {}),
            date: event.date,
            time: event.time,
            location: event.location,
            description: event.description,
            isPaid: event.isPaid,
            price: event.price,
            currency: event.currency,
          }
        : undefined;

      const result = queue
        ? await liveDirectoryApi.claimQueue(queue)
        : await liveDirectoryApi.start({
            requestId: operation.current,
            host: publicLivePerson(person),
            title: broadcastTitle,
            mode,
            chatEnabled: mode === "voice" ? false : chatEnabled,
            ...(linked ? { event: linked } : {}),
          });

      if (!mounted.current) {
        if (result.kind === "room")
          void liveDirectoryApi
            .end(result.listing.id, result.controlToken)
            .catch(() => {});
        else void liveDirectoryApi.cancelQueue(result).catch(() => {});
        return;
      }

      if (result.kind === "queue") {
        setQueue(result);
      } else {
        setQueue(null);
        setSession(
          reservationSession(
            result,
            publicLivePerson(person),
            facing === "back" ? "environment" : "user",
          ),
        );
      }
    } catch (e) {
      if (mounted.current) {
        setQueue(null);
        if (e instanceof ApiError && e.code === "LIVE_NOT_ELIGIBLE")
          refreshHostAccess();
        setError(
          e instanceof Error
            ? e.message
            : "Couldn't start this Live. Please try again.",
        );
      }
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  startRef.current = start;

  useEffect(() => {
    if (countdown === null) return;
    if (countdown === 0) {
      setCountdown(null);
      void startRef.current();
      return;
    }
    if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => {});
    const timer = setTimeout(
      () => setCountdown((n) => (n === null ? n : n - 1)),
      1000,
    );
    return () => clearTimeout(timer);
  }, [countdown]);

  const flip = () => {
    setFacing((f) => (f === "back" ? "front" : "back"));
  };

  const isIneligible = hostAccess !== null && !hostAccess.eligible;
  const requestStatus = hostAccess?.request?.status ?? null;
  const isPending = isIneligible && requestStatus === "PENDING";
  const isRevoked = isIneligible && requestStatus === "REVOKED";
  const isRejected = isIneligible && requestStatus === "REJECTED";
  const liveDisabled = directory !== null && !directory.broadcastingAvailable;
  const canGoLive =
    !busy &&
    countdown === null &&
    !isIneligible &&
    !liveDisabled &&
    !unavailable;

  return (
    <Modal
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={() => {
        if (eventPicker) setEventPicker(false);
        else if (requestModalOpen) {
          if (!requestBusy) {
            setRequestModalOpen(false);
            setRequestError("");
          }
        } else if (rulesOpen) setRulesOpen(false);
        else if (session) setCloseSignal((n) => n + 1);
        else if (countdown !== null) setCountdown(null);
        else close();
      }}
    >
      <StatusBar style="light" />

      {session?.sample && sampleWallet ? (
        <ConnectedBroadcast
          key={session.code}
          session={session}
          name={person.name}
          closeSignal={closeSignal}
          onClose={close}
          wallet={sampleWallet}
        />
      ) : session?.sample ? (
        <SampleConnectedBroadcast
          key={session.code}
          session={session}
          name={person.name}
          closeSignal={closeSignal}
          onClose={close}
        />
      ) : session ? (
        <ConnectedBroadcast
          key={session.code}
          session={session}
          name={person.name}
          closeSignal={closeSignal}
          onClose={close}
        />
      ) : (
        <View style={entry.screen}>
          {/* Full Screen Live Viewfinder or Audio Canvas */}
          {!queue ? (
            <View style={StyleSheet.absoluteFill}>
              {mode === "video" && !busy && countdown === null ? (
                <LiveCameraPreview
                  immersive
                  facing={facing}
                  onFlip={flip}
                  onReadyChange={() => {}}
                />
              ) : mode === "video" ? (
                <View style={[entry.voiceCanvas, { backgroundColor: "#08080A" }]} />
              ) : (
                <LinearGradient
                  colors={["#0A1628", "#070B14", "#000000"]}
                  style={[
                    entry.voiceCanvas,
                    { paddingTop: insets.top + 64 },
                  ]}
                >
                  <View style={entry.voiceHaloOuter}>
                    <View style={entry.voiceHaloInner}>
                      <LiveAvatar person={person} size={88} />
                    </View>
                  </View>
                  <Text style={entry.voiceName} numberOfLines={1}>
                    {person.name}
                  </Text>
                  <View style={entry.voiceRolePill}>
                    <BootstrapIcon name="soundwave" size={13} color="#0A84FF" />
                    <Text style={entry.voiceRoleText}>Audio Live</Text>
                  </View>
                  <Text style={entry.voiceHint} numberOfLines={2}>
                    {title.trim() || "Ready to go live"}
                  </Text>
                </LinearGradient>
              )}
            </View>
          ) : null}

          {/* Top Vignette Gradient */}
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(0,0,0,0.75)", "transparent"]}
            style={entry.topShade}
          />

          {/* Top Studio Header */}
          <View style={[entry.header, { paddingTop: insets.top + 10 }]}>
            {/* Close Studio */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Exit studio"
              onPress={close}
              style={({ pressed }) => [
                entry.circleToolBtn,
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <BootstrapIcon name="x-lg" size={17} color="#FFFFFF" />
            </Pressable>

            {/* Mode Switcher: Video vs Audio */}
            <View style={entry.headerModeSwitch}>
              <Pressable
                onPress={() => {
                  if (mode !== "video") {
                    setError("");
                    setNeedsSettings(false);
                    setMode("video");
                  }
                }}
                style={[
                  entry.headerModeTab,
                  mode === "video" && entry.headerModeTabActive,
                ]}
              >
                <BootstrapIcon
                  name="camera-video-fill"
                  size={14}
                  color={mode === "video" ? "#FFF" : "#A5A2B8"}
                />
                <Text
                  style={[
                    entry.headerModeText,
                    mode === "video" && entry.headerModeTextActive,
                  ]}
                >
                  Camera
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  if (mode !== "voice") {
                    setMode("voice");
                  }
                }}
                style={[
                  entry.headerModeTab,
                  mode === "voice" && entry.headerModeTabActive,
                ]}
              >
                <BootstrapIcon
                  name="soundwave"
                  size={14}
                  color={mode === "voice" ? "#FFF" : "#A5A2B8"}
                />
                <Text
                  style={[
                    entry.headerModeText,
                    mode === "voice" && entry.headerModeTextActive,
                  ]}
                >
                  Audio
                </Text>
              </Pressable>
            </View>

            {/* Studio Tools Toolbar */}
            <View style={entry.topRightTools}>
              {mode === "video" ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Flip camera"
                  onPress={flip}
                  style={({ pressed }) => [
                    entry.circleToolBtn,
                    { opacity: pressed ? 0.7 : 1 },
                  ]}
                >
                  <BootstrapIcon name="arrow-repeat" size={18} color="#FFFFFF" />
                </Pressable>
              ) : null}

              {/* Guidelines / Info Button */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Live studio guidelines"
                onPress={() => setRulesOpen(true)}
                style={({ pressed }) => [
                  entry.circleToolBtn,
                  { opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <BootstrapIcon name="shield-check" size={17} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>

          {/* Quality Indicator Pill */}

          {/* Queue State (if server slots are occupied) */}
          {queue ? (
            <ScrollView
              contentContainerStyle={{
                flexGrow: 1,
                justifyContent: "center",
                padding: 24,
                gap: 16,
                paddingBottom: insets.bottom + 24,
              }}
            >
              <View style={{ alignItems: "center", gap: 12 }}>
                <BootstrapIcon name="broadcast" size={44} color="#0A84FF" />
                <Text style={s.title}>
                  {queue.ready ? "You’re ready to go live!" : "Getting your stage ready…"}
                </Text>
                <Text style={[s.body, { textAlign: "center" }]}>
                  {queue.ready
                    ? "Tap below whenever you're ready to start."
                    : "Just a moment while we prepare your Live room."}
                </Text>
              </View>

              {error ? <Text style={s.error}>{error}</Text> : null}

              <LiveButton
                tone="live"
                label={busy ? "Starting…" : "Start my Live"}
                disabled={busy || !queue.ready}
                onPress={() => void start()}
              />
              <LiveButton secondary label="Leave line" onPress={close} />
            </ScrollView>
          ) : (
            /* Clean Live Creation Studio Overlay (No clutter, 100% human camera viewfinder) */
            <KeyboardAvoidingView
              pointerEvents="box-none"
              behavior="padding"
              automaticOffset={Platform.OS !== "web"}
              style={{ flex: 1 }}
            >
              <View style={entry.setupBottom}>
                {/* Vignette Bottom Gradient */}
                <LinearGradient
                  pointerEvents="none"
                  colors={[
                    "transparent",
                    "rgba(0, 0, 0, 0.4)",
                    "rgba(0, 0, 0, 0.88)",
                  ]}
                  locations={[0, 0.4, 1]}
                  style={StyleSheet.absoluteFill}
                />

                <View
                  style={[
                    entry.bottomControls,
                    { paddingBottom: Math.max(insets.bottom, 22) },
                  ]}
                >
                  {/* Optional Live Title Input */}
                  <View style={entry.titleInputWrap}>
                    <BootstrapIcon
                      name={mode === "voice" ? "soundwave" : "broadcast"}
                      size={15}
                      color="#0A84FF"
                    />
                    <TextInput
                      value={title}
                      onChangeText={setTitle}
                      placeholder={
                        mode === "voice"
                          ? "Add a topic for your Audio Live…"
                          : "Add a title for your Live…"
                      }
                      placeholderTextColor="rgba(255, 255, 255, 0.52)"
                      maxLength={80}
                      returnKeyType="done"
                      style={entry.titleInput}
                      accessibilityLabel="Live broadcast title"
                    />
                  </View>

                  {/* Quick Studio Tools Row */}
                  <View style={entry.quickToolsRow}>
                    {/* Link Event Pill (only when user has published events) */}
                    {events.length > 0 ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Link an event to this Live"
                        onPress={() => setEventPicker(true)}
                        style={({ pressed }) => [
                          entry.pillTool,
                          event && entry.pillToolActive,
                          { opacity: pressed ? 0.75 : 1 },
                        ]}
                      >
                        <BootstrapIcon
                          name="calendar-event"
                          size={15}
                          color={event ? "#0A84FF" : "#FFFFFF"}
                        />
                        <Text
                          numberOfLines={1}
                          style={[
                            entry.pillToolText,
                            event && entry.pillToolTextActive,
                          ]}
                        >
                          {event ? event.title : "Link Event"}
                        </Text>
                      </Pressable>
                    ) : null}

                    {/* Comments Toggle (Video Live only; Audio Live is pure voice) */}
                    {mode === "video" ? (
                      <Pressable
                        accessibilityRole="switch"
                        accessibilityLabel="Toggle live comments"
                        onPress={() => setChatEnabled((v) => !v)}
                        style={({ pressed }) => [
                          entry.pillTool,
                          chatEnabled && entry.pillToolActive,
                          { opacity: pressed ? 0.75 : 1 },
                        ]}
                      >
                        <BootstrapIcon
                          name={chatEnabled ? "chat-dots-fill" : "chat-dots"}
                          size={15}
                          color={chatEnabled ? "#0A84FF" : "#A5A2B8"}
                        />
                        <Text
                          style={[
                            entry.pillToolText,
                            chatEnabled && entry.pillToolTextActive,
                          ]}
                        >
                          {chatEnabled ? "Chat On" : "Chat Off"}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>

                  {/* Errors or WebRTC / availability notice if any */}
                  {error || unavailable || liveDisabled ? (
                    <View style={entry.errorBanner}>
                      <BootstrapIcon name="info-circle" size={16} color="#FF6B8B" />
                      <Text style={entry.errorBannerText}>
                        {error ||
                          unavailable ||
                          "Live broadcasting is temporarily unavailable. Please try again later."}
                      </Text>
                      {needsSettings && Platform.OS !== "web" ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => void Linking.openSettings().catch(() => {})}
                          style={entry.settingsMiniBtn}
                        >
                          <Text style={entry.settingsMiniBtnText}>Settings</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}

                  {/* Host eligibility & access request card */}
                  {isIneligible ? (
                    <View style={entry.accessCard}>
                      <Text style={entry.accessTitle}>
                        {isPending
                          ? "Under review"
                          : isRevoked
                            ? "Live paused"
                            : isRejected
                              ? "Request not approved"
                              : "Go Live access"}
                      </Text>
                      <Text style={entry.accessBody}>
                        {isPending
                          ? "We'll notify you once approved."
                          : hostAccess?.request?.adminNote ||
                            (isRevoked
                              ? "Live access is currently paused."
                              : hostAccess?.cooldownUntil
                                ? `Try again after ${new Date(hostAccess.cooldownUntil).toLocaleDateString()}.`
                                : "Request access to host Live sessions.")}
                      </Text>
                      {hostAccess?.canRequest ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => setRequestModalOpen(true)}
                          style={entry.accessBtn}
                        >
                          <Text style={entry.accessBtnText}>
                            {isRevoked || isRejected
                              ? "Request again"
                              : "Request access"}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}

                  {toast ? (
                    <View style={entry.toast}>
                      <Text style={entry.toastText}>{toast}</Text>
                    </View>
                  ) : null}

                  {/* Primary "Start Live" Button */}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Start live broadcast"
                    disabled={!canGoLive}
                    onPress={() => void handleGoLiveTap()}
                    style={({ pressed }) => [
                      entry.goLiveBtn,
                      {
                        opacity: !canGoLive ? 0.45 : pressed ? 0.88 : 1,
                        transform: [{ scale: pressed ? 0.98 : 1 }],
                      },
                    ]}
                  >
                    <View style={entry.goLiveGradient}>
                      {busy ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <BootstrapIcon name="broadcast" size={22} color="#FFFFFF" />
                      )}
                      <Text style={entry.goLiveText}>
                        {busy ? "Connecting…" : "Start Live"}
                      </Text>
                    </View>
                  </Pressable>
                </View>
              </View>
            </KeyboardAvoidingView>
          )}

          {/* Countdown Overlay (3, 2, 1) */}
          {countdown !== null ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Going live in ${countdown}. Tap to cancel.`}
              onPress={() => setCountdown(null)}
              style={entry.countdownOverlay}
            >
              <LinearGradient
                colors={["rgba(8, 8, 10, 0.84)", "rgba(8, 8, 10, 0.96)"]}
                style={StyleSheet.absoluteFill}
              />
              <View style={entry.countdownPill}>
                <BootstrapIcon name="broadcast" size={30} color="#0A84FF" />
                <Text style={entry.countdownNumber}>{countdown || ""}</Text>
                <Text style={entry.countdownSub}>Going Live · Tap anywhere to cancel</Text>
              </View>
            </Pressable>
          ) : null}

          {/* Link Event Modal Sheet */}
          {eventPicker ? (
            <LiveSheet
              title="Link Event"
              onClose={() => setEventPicker(false)}
            >
              <LiveButton
                secondary
                label="No linked event"
                onPress={() => {
                  setEventId(undefined);
                  setEventPicker(false);
                }}
              />
              {events.length ? (
                events.map((e) => (
                  <Pressable
                    key={e.id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: eventId === e.id }}
                    onPress={() => {
                      setEventId(e.id);
                      setEventPicker(false);
                    }}
                    style={[
                      entry.eventCard,
                      eventId === e.id && entry.eventCardActive,
                    ]}
                  >
                    <BootstrapIcon
                      name="calendar-event"
                      size={20}
                      color={eventId === e.id ? "#0A84FF" : "#9B97AD"}
                    />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text numberOfLines={1} style={entry.eventTitle}>
                        {e.title}
                      </Text>
                      <Text numberOfLines={1} style={entry.eventSub}>
                        {e.date} · {e.location}
                      </Text>
                    </View>
                    {eventId === e.id ? (
                      <BootstrapIcon name="check-circle-fill" size={20} color="#0A84FF" />
                    ) : null}
                  </Pressable>
                ))
              ) : (
                <Text style={s.body}>No events yet.</Text>
              )}
            </LiveSheet>
          ) : null}

          {/* Request-to-go-live Sheet */}
          {requestModalOpen ? (
            <LiveSheet
              title="Request access to go live"
              onClose={() => {
                if (requestBusy) return;
                setRequestModalOpen(false);
                setRequestError("");
              }}
            >
              <Text style={s.body}>Why do you want to go live?</Text>
              <TextInput
                accessibilityLabel="Reason for requesting access"
                value={reasonText}
                onChangeText={setReasonText}
                placeholder="Tell us about your event or community…"
                placeholderTextColor="#6B7590"
                multiline
                maxLength={1000}
                style={entry.reasonInput}
              />
              <Text style={[s.body, { fontSize: 11, textAlign: "right" }]}>
                {reasonText.trim().length}/1000{reasonText.trim().length < 20 ? " · minimum 20 characters" : ""}
              </Text>
              {requestError ? (
                <Text accessibilityRole="alert" style={s.error}>
                  {requestError}
                </Text>
              ) : null}
              <LiveButton
                label={requestBusy ? "Submitting…" : "Submit request"}
                disabled={requestBusy || reasonText.trim().length < 20 || reasonText.trim().length > 1000}
                onPress={() => void submitRequest()}
              />
              <LiveButton
                secondary
                label="Cancel"
                disabled={requestBusy}
                onPress={() => {
                  setRequestModalOpen(false);
                  setRequestError("");
                }}
              />
            </LiveSheet>
          ) : null}

          {/* Guidelines & Safety Sheet */}
          {rulesOpen ? (
            <LiveSheet
              title="Live guidelines"
              onClose={() => setRulesOpen(false)}
            >
              <View style={{ gap: 14 }}>
                <View style={entry.guidelineRow}>
                  <BootstrapIcon name="shield-check" size={19} color="#22C55E" />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={entry.guidelineTitle}>Be respectful</Text>
                    <Text style={entry.guidelineBody}>
                      Keep your Live safe and welcoming.
                    </Text>
                  </View>
                </View>

                <View style={entry.guidelineRow}>
                  <BootstrapIcon name="people-fill" size={19} color="#0A84FF" />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={entry.guidelineTitle}>Invite guests</Text>
                    <Text style={entry.guidelineBody}>
                      Bring listeners on stage anytime.
                    </Text>
                  </View>
                </View>

                <View style={entry.guidelineRow}>
                  <BootstrapIcon name="sliders" size={19} color="#0A84FF" />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={entry.guidelineTitle}>Full control</Text>
                    <Text style={entry.guidelineBody}>
                      Mute, remove guests, or end anytime.
                    </Text>
                  </View>
                </View>

                <LiveButton label="Got it" onPress={() => setRulesOpen(false)} />
              </View>
            </LiveSheet>
          ) : null}
        </View>
      )}
    </Modal>
  );
}

type ConnectedProps = {
  session: BroadcastSession;
  name: string;
  closeSignal: number;
  onClose: () => void;
};

function SampleConnectedBroadcast(props: ConnectedProps) {
  const wallet = useLiveDemo(props.session.profile!.id);
  return <ConnectedBroadcast {...props} wallet={wallet} />;
}

function ConnectedBroadcast({
  session,
  name,
  closeSignal,
  onClose,
  wallet: externalWallet,
}: ConnectedProps & { wallet?: ReturnType<typeof useLiveDemo> }) {
  const localWallet = useLiveDemo(session.profile?.id ?? session.identity);
  const wallet = externalWallet ?? localWallet;
  const live = useLiveBroadcast(session, name);
  const [notice, setNotice] = useState("");
  const [realBalance, setRealBalance] = useState(0);
  const { coinsEnabled, giftsEnabled } = useLiveFeatureFlags();
  const insets = useAppSafeAreaInsets();
  const own = { ...session.profile, id: session.identity, name };

  // Warm the gift catalog + its images only when gifting is enabled.
  useEffect(() => {
    if (!giftsEnabled) return;
    preloadLiveGifts();
  }, [giftsEnabled]);

  useEffect(() => {
    if (session.sample || !coinsEnabled) return;
    let active = true;
    getLiveWallet()
      .then((w) => {
        if (active) setRealBalance(Number(w.balance) || 0);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [coinsEnabled, session.sample]);

  useEffect(() => {
    if (!closeSignal) return;
    if (!live.ready) {
      onClose();
      return;
    }
    if (
      !session.hosting &&
      live.approvedGuest &&
      (!live.stageConsent || live.joiningStage) &&
      !live.model.endedAt &&
      !live.joiningStage
    ) {
      void live
        .act(own, { type: "leaveSeat", roomId: live.model.id })
        .catch((e) => setNotice(e.message));
    }
  }, [closeSignal]);

  const abortFailedBroadcast = () => {
    if (
      session.hosting &&
      !session.sample &&
      session.listing &&
      session.controlToken
    ) {
      void liveDirectoryApi
        .end(session.listing.id, session.controlToken)
        .catch(() => {});
    }
    onClose();
  };

  if (!live.ready || !live.room)
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: c.bg,
          padding: 24,
          paddingTop: insets.top + 24,
          justifyContent: "center",
          gap: 20,
        }}
      >
        {live.connection !== "failed" ? (
          <ActivityIndicator color={c.blue} />
        ) : null}
        <Text style={s.heading}>
          {live.connection === "failed"
            ? "Couldn’t connect"
            : session.hosting
              ? "Starting your Live…"
              : "Joining Live…"}
        </Text>
        <Text style={s.body}>
          {live.error ||
            (session.hosting
              ? "Getting your camera and audio ready."
              : "Connecting you to the stream.")}
        </Text>
        {live.connection === "failed" ? (
          <LiveButton label="Retry connection" onPress={live.retry} />
        ) : null}
        <LiveButton
          secondary
          label="Back to Live"
          onPress={
            live.connection === "failed" ? abortFailedBroadcast : onClose
          }
        />
      </View>
    );

  const stage = live.participants.filter(
    (p) =>
      p.identity === session.hostId ||
      live.model.guests.some((g) => g.id === p.identity)
  );
  const disabled = live.connection !== "connected";

  const act = async (
    actor: LivePerson,
    action: LiveAction
  ): Promise<LiveState> => {
    if (!wallet || !session.profile)
      return live.act(actor, action);
    if (action.type === "topUp") {
      if (!coinsEnabled) throw new Error("Coins are currently disabled.");
      return wallet.act(session.profile, action);
    }
    if (action.type !== "gift") return live.act(actor, action);
    if (!giftsEnabled) throw new Error("Virtual gifting is currently disabled.");
    if (live.approvedGuest)
      throw new Error("Leave the stage before sending gifts.");

    if (!session.sample && session.listing) {
      // Real broadcast: the real, Paypack-funded coin wallet is the source of
      // truth. Validate and debit/credit it first; only on success do we tell
      // the room a gift was sent, purely so it can show/animate it — that
      // local broadcast message carries no wallet math of its own.
      const result = await sendLiveGift({
        giftId: action.giftId,
        recipientUserId: session.listing.host.id,
        liveRoomId: session.code,
        transactionId: action.transactionId,
      });
      setRealBalance(Number(result.senderBalance) || 0);
      return live.act(actor, {
        type: "giftDelivered",
        roomId: action.roomId,
        giftId: action.giftId,
        transactionId: action.transactionId,
        giftName: action.giftName ?? "Gift",
        giftEmoji: action.giftEmoji ?? null,
        coins: action.coins ?? 0,
      });
    }

    const targetRoomId = session.sample?.id ?? session.listing?.id ?? live.model.id;
    const localAction = { ...action, roomId: targetRoomId };
    const joined = await wallet.act(session.profile, {
      type: "join",
      roomId: targetRoomId,
    });
    reduceLive(joined, session.profile, localAction);
    await live.act(actor, action);
    return wallet.act(session.profile, localAction);
  };

  const state = roomState(live.model);
  if (session.sample && wallet?.state && session.profile)
    state.wallets[own.id] = liveBalance(wallet.state, session.profile.id);
  else if (!session.sample) state.wallets[own.id] = realBalance;

  const guestPrepOpen =
    !session.hosting &&
    live.approvedGuest &&
    (!live.stageConsent || live.joiningStage) &&
    !live.model.endedAt;

  return (
    <>
      <LiveRoomView
        room={{
          ...live.model,
          giftsEnabled: giftsEnabled && live.model.giftsEnabled !== false,
        }}
        coinsEnabled={coinsEnabled}
        giftsFeatureEnabled={giftsEnabled}
        person={own}
        state={state}
        now={live.now}
        closeSignal={guestPrepOpen ? 0 : closeSignal}
        act={act}
        onClose={onClose}
        onBalanceChange={setRealBalance}
        broadcast={{
          status:
            live.connection === "connected"
              ? "LIVE"
              : live.connection.toUpperCase(),
          onShare: () => {
            const roomId = session.sample?.id ?? session.listing?.id ?? "";
            const url = roomId
              ? `${EVENTIS_WEB_ORIGIN}/live/${encodeURIComponent(roomId)}`
              : EVENTIS_WEB_ORIGIN;
            void Share.share({
              message: `Watch ${live.model.title} live on Eventis: ${url}`,
            }).catch(() => setNotice("Sharing is unavailable right now."));
          },
          event: session.listing?.event,
          onStage: live.stageConsent,
          micOn: live.localMedia.microphone,
          onToggleMic: () => live.media("mic"),
          speakerOn: live.speakerOn,
          onToggleSpeaker: live.toggleSpeaker,
          voice: live.voice,
          notice: live.error || notice,
          onDismissNotice: () => {
            setNotice("");
            live.clearError();
          },
          stage: (actions) => (
            <LiveBroadcastStage
              actions={actions}
              participants={stage}
              revision={live.revision}
              voice={live.voice}
              hostId={session.hostId}
              host={live.model.host}
              placeholderHost={!!session.sample}
              guests={live.model.guests}
              audience={live.model.audience}
              connected={live.connection === "connected"}
              mode={session.mode}
              localFacing={live.localFacing}
            />
          ),
          controls: live.canPublish ? (
            <LiveMediaControls
              microphone={live.localMedia.microphone}
              camera={live.localMedia.camera}
              video={session.mode === "video"}
              disabled={disabled || live.mediaBusy}
              onAction={live.media}
            />
          ) : null,
          playbackControl:
            Platform.OS === "web" ? (
              <LiveOverlayAction
                name="volume-high-outline"
                label="Enable sound"
                disabled={disabled || live.mediaBusy}
                onPress={() => live.media("audio")}
              />
            ) : null,
        }}
      />
      {live.backgroundPaused && live.canPublish && !live.model.endedAt ? (
        <View
          pointerEvents="box-none"
          style={[
            entry.resumeBannerWrap,
            { top: insets.top + 68 },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            disabled={disabled || live.mediaBusy}
            onPress={live.resumeMedia}
            style={({ pressed }) => [
              entry.resumeBanner,
              { opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <BootstrapIcon
              name={session.mode === "video" ? "camera-video-fill" : "mic-fill"}
              size={14}
              color="#FFFFFF"
            />
            <Text style={entry.resumeBannerText}>
              {session.mode === "video"
                ? "Camera & mic paused · Tap to resume"
                : "Mic paused · Tap to resume"}
            </Text>
          </Pressable>
        </View>
      ) : null}
      {!session.hosting &&
      live.approvedGuest &&
      (!live.stageConsent || live.joiningStage) &&
      !live.model.endedAt ? (
        <LiveGuestPreparation
          mode={session.mode}
          host={live.model.host}
          onJoin={live.joinStage}
          onCancel={() => {
            void live
              .act(own, { type: "leaveSeat", roomId: live.model.id })
              .catch((e) => setNotice(e.message));
          }}
        />
      ) : null}
    </>
  );
}

const entry = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#08080A",
  },
  topShade: {
    position: "absolute",
    top: 0,
    right: 0,
    left: 0,
    height: 140,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    zIndex: 20,
    elevation: 20,
  },
  circleToolBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(21, 21, 25, 0.72)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerModeSwitch: {
    flexDirection: "row",
    backgroundColor: "rgba(21, 21, 25, 0.76)",
    borderRadius: 22,
    padding: 3,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  headerModeTab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 18,
  },
  headerModeTabActive: {
    backgroundColor: "rgba(255, 255, 255, 0.22)",
  },
  headerModeText: {
    color: "#A5A2B8",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  headerModeTextActive: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
  },
  topRightTools: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  qualityPillWrapper: {
    alignItems: "center",
    marginTop: 10,
  },
  qualityPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  qualityDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#22C55E",
  },
  qualityText: {
    color: "#E2E0EC",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  voiceCanvas: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: 210,
    paddingHorizontal: 24,
    gap: 12,
  },
  voiceHaloOuter: {
    padding: 14,
    borderRadius: 120,
    backgroundColor: "rgba(10, 132, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.24)",
  },
  voiceHaloInner: {
    padding: 7,
    borderRadius: 100,
    backgroundColor: "rgba(10, 132, 255, 0.14)",
  },
  voiceName: {
    color: "#FFFFFF",
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
    marginTop: 4,
  },
  voiceRolePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(10, 132, 255, 0.14)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.34)",
  },
  voiceRoleText: {
    color: "#0A84FF",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  voiceHint: {
    color: "rgba(255, 255, 255, 0.68)",
    fontSize: 13.5,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    maxWidth: 280,
  },
  setupBottom: {
    marginTop: "auto",
    width: "100%",
  },
  bottomControls: {
    paddingHorizontal: 20,
    gap: 16,
    width: "100%",
  },
  quickToolsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  pillTool: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: "rgba(21, 21, 25, 0.72)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  pillToolActive: {
    backgroundColor: "rgba(10, 132, 255, 0.16)",
    borderColor: "rgba(10, 132, 255, 0.36)",
  },
  pillToolText: {
    color: "#D4D4D8",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  pillToolTextActive: {
    color: "#FFFFFF",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(255, 93, 108, 0.14)",
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255, 93, 108, 0.28)",
  },
  errorBannerText: {
    color: "#FCA5A5",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    flex: 1,
  },
  settingsMiniBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
  },
  settingsMiniBtnText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  resumeBannerWrap: {
    position: "absolute",
    left: 16,
    right: 16,
    alignItems: "center",
    zIndex: 50,
  },
  resumeBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#0A84FF",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 6,
  },
  resumeBannerText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  goLiveBtn: {
    borderRadius: 999,
    overflow: "hidden",
    backgroundColor: "#0A84FF",
    shadowColor: "#0A84FF",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.34,
    shadowRadius: 18,
    elevation: 8,
  },
  goLiveGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 16,
  },
  goLiveText: {
    color: "#FFFFFF",
    fontSize: 16.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.2,
  },
  countdownOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 99,
  },
  countdownPill: {
    alignItems: "center",
    gap: 12,
  },
  countdownNumber: {
    color: "#FFFFFF",
    fontSize: 110,
    fontFamily: "Inter_800ExtraBold",
    lineHeight: 120,
  },
  countdownSub: {
    color: "#E2E0EC",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  eventCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
    backgroundColor: "rgba(255, 255, 255, 0.06)",
  },
  eventCardActive: {
    borderColor: "#0A84FF",
    backgroundColor: "rgba(10, 132, 255, 0.12)",
  },
  eventTitle: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  eventSub: {
    color: "#9B97AD",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  guidelineRow: {
    flexDirection: "row",
    gap: 12,
    alignItems: "flex-start",
  },
  guidelineTitle: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  guidelineBody: {
    color: "#A29EBA",
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    lineHeight: 18,
  },
  checksContainer: {
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    padding: 14,
    borderRadius: 14,
    gap: 8,
    marginTop: 4,
  },
  accessCard: {
    gap: 8,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
    borderRadius: 14,
    padding: 14,
  },
  accessTitle: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  accessBody: {
    color: "#C4C1D4",
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    lineHeight: 18,
  },
  accessBtn: {
    alignSelf: "flex-start",
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: "#0A84FF",
  },
  accessBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  approvedNote: {
    color: "#22C55E",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
  },
  toast: {
    backgroundColor: "rgba(34, 197, 94, 0.18)",
    borderWidth: 1,
    borderColor: "rgba(34, 197, 94, 0.35)",
    borderRadius: 12,
    padding: 10,
  },
  toastText: {
    color: "#BBF7D0",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
  },
  reasonInput: {
    minHeight: 100,
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
    borderRadius: 14,
    padding: 12,
    textAlignVertical: "top",
  },
  titleInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(18, 18, 22, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
    borderRadius: 999,
    paddingHorizontal: 18,
    height: 46,
  },
  titleInput: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    paddingVertical: 0,
  },
});
