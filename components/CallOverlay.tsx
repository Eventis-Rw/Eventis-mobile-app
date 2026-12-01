import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import type { CallContextValue } from "@/context/CallContext";
import { useChat } from "@/context/ChatContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";

export function CallOverlay({
  call,
  localStream,
  remoteStream,
  muted,
  cameraEnabled,
  speakerEnabled,
  acceptCall,
  rejectCall,
  endCall,
  toggleMute,
  toggleCamera,
  toggleSpeaker,
  flipCamera,
}: CallContextValue) {
  const insets = useAppSafeAreaInsets();
  const colors = useColors();
  const { getConversation, getContact } = useChat();

  const pulseA = useRef(new Animated.Value(0)).current;
  const pulseB = useRef(new Animated.Value(0)).current;
  const acceptPulse = useRef(new Animated.Value(1)).current;

  const isRingingPhase = Boolean(call && call.status === "RINGING");
  const isIncoming = Boolean(call && call.status === "RINGING" && call.direction === "incoming");

  // Concentric avatar ripple animation while calling / ringing.
  useEffect(() => {
    if (!isRingingPhase) {
      pulseA.setValue(0);
      pulseB.setValue(0);
      return;
    }
    const makeRing = (val: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(val, {
            toValue: 1,
            duration: 2100,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(val, {
            toValue: 0,
            duration: 0,
            useNativeDriver: true,
          }),
        ]),
      );

    const a = makeRing(pulseA, 0);
    const b = makeRing(pulseB, 950);
    a.start();
    b.start();
    return () => {
      a.stop();
      b.stop();
    };
  }, [isRingingPhase, pulseA, pulseB]);

  // Subtle breathing scale on the incoming Answer button.
  useEffect(() => {
    if (!isIncoming) {
      acceptPulse.setValue(1);
      return;
    }
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(acceptPulse, {
          toValue: 1.07,
          duration: 720,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(acceptPulse, {
          toValue: 1,
          duration: 720,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [isIncoming, acceptPulse]);

  if (!call) return null;

  const conversation = getConversation(call.conversationId);
  const avatar =
    call.peerAvatar ||
    (conversation ? getContact(conversation.contactId)?.avatarUrl : undefined);
  const initials = call.peerName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((name) => name.charAt(0))
    .join("")
    .toUpperCase() || "?";

  const isFindLove = call.service === "FINDLOVE";
  const brandAccent = isFindLove ? "#F43F5E" : colors.primary;
  const gradientColors: readonly [string, string, string] = isFindLove
    ? ["#2B0F1E", "#190B1A", "#0B0A12"]
    : ["#131C35", "#0E1629", "#080C17"];

  const video = call.type === "VIDEO";
  const ringing = call.status === "RINGING";
  const incoming = ringing && call.direction === "incoming";
  const peerRinging = Boolean(call.peerRinging);
  const connected = !ringing && call.connectionState === "connected";
  const showVideo =
    video && connected && remoteStream?.getVideoTracks?.().length > 0;

  // WhatsApp-style status: outgoing stays "Calling…" while peer is offline/unreachable,
  // and only switches to "Ringing…" once the callee's device confirms receipt.
  const statusText = call.error
    ? call.error
    : incoming
      ? video
        ? "Incoming video call"
        : "Incoming voice call"
      : ringing
        ? peerRinging
          ? "Ringing…"
          : "Calling…"
        : connected
          ? "Connected"
          : "Connecting…";

  const statusDotColor = call.error
    ? "#EF4444"
    : connected || incoming || peerRinging
      ? "#22C55E"
      : brandAccent;

  const renderRipple = (val: Animated.Value) => {
    const scale = val.interpolate({ inputRange: [0, 1], outputRange: [1, 1.72] });
    const opacity = val.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.45, 0] });
    return (
      <Animated.View
        pointerEvents="none"
        style={[
          callStyles.ripple,
          {
            borderColor: brandAccent,
            backgroundColor: `${brandAccent}24`,
            opacity,
            transform: [{ scale }],
          },
        ]}
      />
    );
  };

  return (
    <Modal
      visible
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => {}}
    >
      <View style={callStyles.screen}>
        {/* Brand-themed gradient + blurred avatar atmosphere */}
        <LinearGradient colors={gradientColors} style={StyleSheet.absoluteFill} />
        {avatar && !showVideo ? (
          <Image
            source={{ uri: avatar }}
            blurRadius={Platform.OS === "ios" ? 42 : 24}
            style={[StyleSheet.absoluteFill, { opacity: 0.28 }]}
            resizeMode="cover"
          />
        ) : null}
        {!showVideo ? (
          <LinearGradient
            colors={[
              `${brandAccent}26`,
              "rgba(9,12,24,0.52)",
              "rgba(7,10,20,0.92)",
            ]}
            style={StyleSheet.absoluteFill}
          />
        ) : null}

        {/* Hidden Web audio element for voice-only WebRTC streams on web */}
        {Platform.OS === "web" && remoteStream && !showVideo && (
          <WebCallVideo
            stream={remoteStream}
            local={false}
            style={{ display: "none" }}
          />
        )}

        {/* Full-screen remote video */}
        {showVideo && (
          <CallMediaView
            stream={remoteStream}
            style={StyleSheet.absoluteFill}
          />
        )}

        {/* Top & bottom readability scrims when video is live */}
        {showVideo ? (
          <>
            <LinearGradient
              colors={["rgba(0,0,0,0.68)", "transparent"]}
              style={callStyles.videoTopScrim}
              pointerEvents="none"
            />
            <LinearGradient
              colors={["transparent", "rgba(0,0,0,0.78)"]}
              style={callStyles.videoBottomScrim}
              pointerEvents="none"
            />
          </>
        ) : null}

        <View
          style={[
            callStyles.layout,
            {
              paddingTop: insets.top + 14,
              paddingBottom: Math.max(insets.bottom, 16) + 18,
            },
          ]}
        >
          {/* Top Bar */}
          <View style={callStyles.topBar}>
            {showVideo ? (
              <View style={callStyles.videoHeaderCard}>
                <View style={[callStyles.serviceBadgeDot, { backgroundColor: statusDotColor }]} />
                <View style={callStyles.videoHeaderCopy}>
                  <Text numberOfLines={1} style={callStyles.videoName}>
                    {call.peerName}
                  </Text>
                  <View style={callStyles.videoMetaRow}>
                    <Ionicons
                      name={isFindLove ? "heart" : "lock-closed"}
                      size={11}
                      color={isFindLove ? "#FDA4AF" : "rgba(255,255,255,0.72)"}
                    />
                    {call.error ? (
                      <Text style={callStyles.videoSubError} numberOfLines={1}>
                        {call.error}
                      </Text>
                    ) : (
                      <CallDuration start={call.connectedAt!} compact />
                    )}
                  </View>
                </View>
              </View>
            ) : (
              <View style={callStyles.topPill}>
                <Ionicons
                  name={isFindLove ? "heart" : "lock-closed"}
                  size={13}
                  color={isFindLove ? "#FB7185" : brandAccent}
                />
                <Text style={callStyles.topPillText}>
                  {isFindLove ? "FindLove" : "Eventis"} · {video ? "Video call" : "Voice call"}
                </Text>
              </View>
            )}
          </View>

          {/* Floating Local Camera PiP on Video Calls */}
          {video && localStream && cameraEnabled ? (
            <Pressable
              onPress={() => void flipCamera()}
              accessibilityRole="button"
              accessibilityLabel="Flip camera"
              style={[
                callStyles.pipContainer,
                { top: insets.top + 64, borderColor: `${brandAccent}99` },
              ]}
            >
              <CallMediaView stream={localStream} local style={StyleSheet.absoluteFill} />
              <View style={callStyles.pipFlipBadge}>
                <Ionicons name="camera-reverse-outline" size={14} color="#FFFFFF" />
              </View>
            </Pressable>
          ) : null}

          {/* Center Hero Identity (Voice / Calling / Ringing / Incoming) */}
          {!showVideo ? (
            <View style={callStyles.hero}>
              <View style={callStyles.avatarStage}>
                {renderRipple(pulseA)}
                {renderRipple(pulseB)}
                <View
                  style={[
                    callStyles.avatarOuterRing,
                    {
                      borderColor: `${brandAccent}7A`,
                      backgroundColor: `${brandAccent}1C`,
                    },
                  ]}
                >
                  <View style={[callStyles.avatarCircle, { backgroundColor: brandAccent }]}>
                    {avatar ? (
                      <Image source={{ uri: avatar }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                    ) : (
                      <Text style={callStyles.initials}>{initials}</Text>
                    )}
                  </View>
                </View>
              </View>

              <Text numberOfLines={2} style={callStyles.peerName}>
                {call.peerName}
              </Text>

              <View
                style={[
                  callStyles.statusPill,
                  call.error
                    ? { backgroundColor: "rgba(239,68,68,0.18)", borderColor: "rgba(239,68,68,0.45)" }
                    : { backgroundColor: "rgba(255,255,255,0.09)", borderColor: "rgba(255,255,255,0.14)" },
                ]}
              >
                <View style={[callStyles.statusDot, { backgroundColor: statusDotColor }]} />
                {connected && !call.error ? (
                  <CallDuration start={call.connectedAt!} />
                ) : (
                  <Text style={[callStyles.statusText, call.error && { color: "#FCA5A5" }]}>
                    {statusText}
                  </Text>
                )}
              </View>

              {ringing && !incoming && !peerRinging && !call.error ? (
                <Text style={callStyles.subtleHint}>
                  Waiting for {call.peerName} to come online…
                </Text>
              ) : null}
            </View>
          ) : (
            <View style={{ flex: 1 }} />
          )}

          {/* Bottom Control Dock */}
          <View style={callStyles.dockWrap}>
            {incoming ? (
              <View style={callStyles.incomingDock}>
                <View style={callStyles.incomingSlot}>
                  <Pressable
                    onPress={() => void rejectCall()}
                    accessibilityRole="button"
                    accessibilityLabel="Decline call"
                    style={({ pressed }) => [
                      callStyles.heroCircleBtn,
                      callStyles.declineBtn,
                      { opacity: pressed ? 0.8 : 1 },
                    ]}
                  >
                    <Ionicons
                      name="call"
                      size={30}
                      color="#FFFFFF"
                      style={{ transform: [{ rotate: "135deg" }] }}
                    />
                  </Pressable>
                  <Text style={callStyles.incomingLabel}>Decline</Text>
                </View>

                <View style={callStyles.incomingSlot}>
                  <Animated.View style={{ transform: [{ scale: acceptPulse }] }}>
                    <Pressable
                      onPress={() => void acceptCall()}
                      accessibilityRole="button"
                      accessibilityLabel="Accept call"
                      style={({ pressed }) => [
                        callStyles.heroCircleBtn,
                        callStyles.acceptBtn,
                        { opacity: pressed ? 0.82 : 1 },
                      ]}
                    >
                      <Ionicons
                        name={video ? "videocam" : "call"}
                        size={30}
                        color="#FFFFFF"
                      />
                    </Pressable>
                  </Animated.View>
                  <Text style={callStyles.incomingLabel}>Accept</Text>
                </View>
              </View>
            ) : (
              <View style={callStyles.activeDockCard}>
                {/* Symmetrical utility actions row */}
                <View style={callStyles.utilityRow}>
                  <CallUtilityButton
                    label={speakerEnabled ? "Speaker on" : "Speaker"}
                    icon={speakerEnabled ? "volume-high" : "volume-medium-outline"}
                    active={speakerEnabled}
                    onPress={() => void toggleSpeaker()}
                  />

                  <CallUtilityButton
                    label={muted ? "Unmute" : "Mute"}
                    icon={muted ? "mic-off" : "mic"}
                    active={muted}
                    disabled={ringing && !localStream}
                    onPress={toggleMute}
                  />

                  {video ? (
                    <CallUtilityButton
                      label={cameraEnabled ? "Camera" : "Cam off"}
                      icon={cameraEnabled ? "videocam" : "videocam-off"}
                      active={!cameraEnabled}
                      disabled={ringing && !localStream}
                      onPress={() => void toggleCamera()}
                    />
                  ) : null}

                  {video ? (
                    <CallUtilityButton
                      label="Flip"
                      icon="camera-reverse-outline"
                      disabled={!localStream || !cameraEnabled}
                      onPress={() => void flipCamera()}
                    />
                  ) : null}
                </View>

                {/* Prominent centered End / Cancel button */}
                <View style={callStyles.endRow}>
                  <Pressable
                    onPress={() => void endCall()}
                    accessibilityRole="button"
                    accessibilityLabel={ringing ? "Cancel call" : "End call"}
                    style={({ pressed }) => [
                      callStyles.endCallPill,
                      { opacity: pressed ? 0.82 : 1 },
                    ]}
                  >
                    <Ionicons
                      name="call"
                      size={26}
                      color="#FFFFFF"
                      style={{ transform: [{ rotate: "135deg" }] }}
                    />
                    <Text style={callStyles.endCallText}>
                      {ringing ? "Cancel" : "End call"}
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

function CallDuration({ start, compact = false }: { start: number; compact?: boolean }) {
  const [seconds, setSeconds] = useState(() =>
    Math.max(0, Math.floor((Date.now() - start) / 1000)),
  );
  useEffect(() => {
    const timer = setInterval(
      () => setSeconds(Math.max(0, Math.floor((Date.now() - start) / 1000))),
      1000,
    );
    return () => clearInterval(timer);
  }, [start]);
  const mins = Math.floor(seconds / 60);
  const secs = String(seconds % 60).padStart(2, "0");
  return (
    <Text style={compact ? callStyles.videoTimer : callStyles.statusText}>
      {String(mins).padStart(2, "0")}:{secs}
    </Text>
  );
}

function CallUtilityButton({
  label,
  icon,
  active,
  disabled,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: Boolean(active), disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        callStyles.utilitySlot,
        { opacity: disabled ? 0.4 : pressed ? 0.72 : 1 },
      ]}
    >
      <View
        style={[
          callStyles.utilityCircle,
          active ? callStyles.utilityCircleActive : callStyles.utilityCircleIdle,
        ]}
      >
        <Ionicons
          name={icon}
          size={24}
          color={active ? "#0F172A" : "#FFFFFF"}
        />
      </View>
      <Text numberOfLines={1} style={callStyles.utilityLabel}>
        {label}
      </Text>
    </Pressable>
  );
}

const callStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#080C17" },
  layout: { flex: 1, paddingHorizontal: 22, justifyContent: "space-between" },
  videoTopScrim: { position: "absolute", top: 0, left: 0, right: 0, height: 150 },
  videoBottomScrim: { position: "absolute", bottom: 0, left: 0, right: 0, height: 220 },

  topBar: { alignItems: "center", width: "100%" },
  topPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 99,
    backgroundColor: "rgba(255,255,255,0.1)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
  },
  topPillText: {
    color: "rgba(255,255,255,0.92)",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.1,
  },

  videoHeaderCard: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    maxWidth: "66%",
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 18,
    backgroundColor: "rgba(10,14,26,0.68)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
  },
  serviceBadgeDot: { width: 8, height: 8, borderRadius: 4 },
  videoHeaderCopy: { flexShrink: 1 },
  videoName: { color: "#FFFFFF", fontSize: 16, fontFamily: "Inter_700Bold" },
  videoMetaRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 2 },
  videoTimer: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
    fontVariant: ["tabular-nums"],
  },
  videoSubError: { color: "#FCA5A5", fontSize: 12, fontFamily: "Inter_500Medium" },

  pipContainer: {
    position: "absolute",
    right: 18,
    width: 102,
    height: 146,
    borderRadius: 20,
    backgroundColor: "#111827",
    borderWidth: 1.5,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.4,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  pipFlipBadge: {
    position: "absolute",
    right: 8,
    bottom: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },

  hero: { alignItems: "center", paddingHorizontal: 10 },
  avatarStage: {
    width: 180,
    height: 180,
    alignItems: "center",
    justifyContent: "center",
  },
  ripple: {
    position: "absolute",
    width: 136,
    height: 136,
    borderRadius: 68,
    borderWidth: 1.5,
  },
  avatarOuterRing: {
    padding: 8,
    borderRadius: 74,
    borderWidth: 1.5,
  },
  avatarCircle: {
    width: 124,
    height: 124,
    borderRadius: 62,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  initials: { color: "#FFFFFF", fontSize: 42, fontFamily: "Inter_700Bold" },
  peerName: {
    marginTop: 18,
    color: "#FFFFFF",
    textAlign: "center",
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.5,
    fontFamily: "Inter_700Bold",
  },
  statusPill: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 99,
    borderWidth: 1,
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
    fontVariant: ["tabular-nums"],
  },
  subtleHint: {
    marginTop: 10,
    color: "rgba(255,255,255,0.62)",
    fontSize: 12.5,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
  },

  dockWrap: { width: "100%", alignItems: "center" },

  incomingDock: {
    width: "100%",
    maxWidth: 320,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  incomingSlot: { alignItems: "center", gap: 10 },
  heroCircleBtn: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.42,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  declineBtn: { backgroundColor: "#EF4444", shadowColor: "#EF4444" },
  acceptBtn: { backgroundColor: "#22C55E", shadowColor: "#22C55E" },
  incomingLabel: {
    color: "rgba(255,255,255,0.92)",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },

  activeDockCard: {
    width: "100%",
    maxWidth: 380,
    borderRadius: 32,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 16,
    gap: 18,
    backgroundColor: "rgba(15, 23, 42, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
  },
  utilityRow: {
    flexDirection: "row",
    justifyContent: "space-evenly",
    alignItems: "flex-start",
    gap: 8,
  },
  utilitySlot: { alignItems: "center", gap: 7, minWidth: 64 },
  utilityCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  utilityCircleIdle: {
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
  },
  utilityCircleActive: {
    backgroundColor: "#FFFFFF",
  },
  utilityLabel: {
    color: "rgba(255,255,255,0.88)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },

  endRow: { alignItems: "center" },
  endCallPill: {
    width: "100%",
    height: 56,
    borderRadius: 28,
    backgroundColor: "#EF4444",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    shadowColor: "#EF4444",
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 6,
  },
  endCallText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
});

function CallMediaView({
  stream,
  local = false,
  style,
}: {
  stream: any;
  local?: boolean;
  style?: any;
}) {
  if (Platform.OS === "web")
    return <WebCallVideo stream={stream} local={local} style={style} />;
  const { RTCView } =
    require("@livekit/react-native-webrtc") as typeof import("@livekit/react-native-webrtc");
  return (
    <RTCView
      streamURL={stream?.toURL?.()}
      mirror={local}
      zOrder={local ? 1 : 0}
      objectFit="cover"
      style={style}
    />
  );
}

function WebCallVideo({
  stream,
  local,
  style,
}: {
  stream: any;
  local: boolean;
  style?: any;
}) {
  const ref = useRef<any>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.srcObject = stream;
      void ref.current.play?.().catch(() => {});
    }
  }, [stream]);
  return React.createElement("video", {
    ref,
    autoPlay: true,
    playsInline: true,
    muted: local,
    style: { width: "100%", height: "100%", objectFit: "cover", ...style },
  });
}
