import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { requestLiveMediaPermissions } from "@/services/liveMedia";
import type { LivePerson } from "@/services/liveState";
import { LiveCameraPreview } from "./LiveCameraPreview";
import {
  LiveAvatar,
  LiveOverlayAction,
  liveColors as c,
  liveStyles as s,
} from "./LivePrimitives";

export function LiveGuestPreparation({
  mode,
  host,
  onJoin,
  onCancel,
}: {
  mode: "video" | "voice";
  host?: LivePerson;
  onJoin: (settings: {
    microphone: boolean;
    camera: boolean;
    facing: "user" | "environment";
  }) => Promise<void>;
  onCancel: () => void;
}) {
  const insets = useAppSafeAreaInsets();
  const [camera, setCamera] = useState(mode === "video");
  const [microphone, setMicrophone] = useState(true);
  const [facing, setFacing] = useState<"front" | "back">("front");
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  const join = useRef(onJoin);
  join.current = onJoin;

  useEffect(() => {
    if (!joining) return;
    let disposed = false;
    // Unmount the private preview and give Android Camera2 time to release
    // hardware before LiveKit acquires the same camera.
    const settleMs = Platform.OS === "android" && camera ? 450 : 200;
    const timer = setTimeout(() => {
      void (async () => {
        if (microphone || camera) {
          const perms = await requestLiveMediaPermissions(
            camera ? "video" : "voice",
          );
          if (disposed) return;
          if (microphone && !perms.microphone) {
            setError("Allow microphone access to join the Live.");
            setJoining(false);
            return;
          }
          if (camera && !perms.camera) {
            setError(
              "Allow camera access to join with video, or turn Camera off to join with audio.",
            );
            setJoining(false);
            return;
          }
        }
        await join.current({
          microphone,
          camera,
          facing: facing === "front" ? "user" : "environment",
        });
      })().catch((e) => {
        if (!disposed) {
          setError(e instanceof Error ? e.message : "Couldn't join the Live.");
          setJoining(false);
        }
      });
    }, settleMs);
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [joining, microphone, camera, facing]);

  const joinLabel = joining
    ? "Joining…"
    : camera
      ? "Join with Video"
      : microphone
        ? "Join with Audio"
        : "Join with Mic Off";

  return (
    <Modal
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={() => {
        if (!joining) onCancel();
      }}
    >
      <View style={styles.screen}>
        {camera && !joining ? (
          <View style={StyleSheet.absoluteFill}>
            <LiveCameraPreview
              immersive
              facing={facing}
              onFlip={() =>
                setFacing((f) => (f === "front" ? "back" : "front"))
              }
              onReadyChange={() => {}}
            />
          </View>
        ) : (
          <LinearGradient
            colors={["#211A0C", "#0F0F13", "#08080A"]}
            style={styles.audioBackdrop}
          >
            <View style={styles.audioRing}>
              <Ionicons
                name={joining ? "radio-outline" : "mic-outline"}
                size={46}
                color="#F5B82E"
              />
            </View>
          </LinearGradient>
        )}

        {/* Top Bar */}
        <View style={[styles.topBar, { top: insets.top + 12 }]}>
          <LiveOverlayAction
            name="close"
            label="Cancel joining Live"
            disabled={joining}
            onPress={onCancel}
          />
          {camera ? (
            <LiveOverlayAction
              name="camera-reverse-outline"
              label="Flip camera"
              disabled={joining}
              onPress={() =>
                setFacing((f) => (f === "front" ? "back" : "front"))
              }
            />
          ) : (
            <View style={{ width: 42 }} />
          )}
        </View>

        {/* Bottom Invite & Controls Sheet */}
        <LinearGradient
          colors={["rgba(8,8,10,0)", "rgba(8,8,10,0.88)", "#08080A"]}
          locations={[0, 0.32, 1]}
          style={[
            styles.bottomPanel,
            { paddingBottom: Math.max(insets.bottom, 20) },
          ]}
        >
          {host ? (
            <View style={styles.inviterRow}>
              <LiveAvatar person={host} size={36} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={styles.heading}>
                  {host.name} invited you
                </Text>
                <Text style={styles.subtext}>Private preview</Text>
              </View>
            </View>
          ) : (
            <View style={{ gap: 4 }}>
              <Text style={styles.heading}>Join the Live</Text>
              <Text style={styles.subtext}>Private preview</Text>
            </View>
          )}

          {/* Media Toggles */}
          <View style={styles.togglesRow}>
            {(
              [
                {
                  key: "microphone",
                  value: microphone,
                  set: setMicrophone,
                  label: "Mic",
                },
                ...(mode === "video"
                  ? [
                      {
                        key: "camera",
                        value: camera,
                        set: setCamera,
                        label: "Camera",
                      },
                    ]
                  : []),
              ] as const
            ).map((option) => (
              <Pressable
                key={option.key}
                accessibilityRole="switch"
                accessibilityLabel={`Guest ${option.key}`}
                accessibilityState={{ checked: option.value }}
                disabled={joining}
                onPress={() => option.set((v) => !v)}
                style={({ pressed }) => [
                  styles.togglePill,
                  option.value ? styles.togglePillOn : styles.togglePillOff,
                  { opacity: joining ? 0.5 : pressed ? 0.78 : 1 },
                ]}
              >
                <Ionicons
                  name={
                    option.key === "camera"
                      ? option.value
                        ? "videocam"
                        : "videocam-off"
                      : option.value
                        ? "mic"
                        : "mic-off"
                  }
                  size={18}
                  color={option.value ? "#F5B82E" : "#FF8A96"}
                />
                <Text
                  style={[
                    styles.toggleLabel,
                    !option.value && styles.toggleLabelOff,
                  ]}
                >
                  {option.label} {option.value ? "On" : "Off"}
                </Text>
              </Pressable>
            ))}
          </View>

          {error ? (
            <Text accessibilityRole="alert" style={s.error}>
              {error}
            </Text>
          ) : null}

          {/* Fully Rounded Primary & Secondary Actions */}
          <View style={styles.actionsStack}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={joinLabel}
              disabled={joining}
              onPress={() => {
                setError("");
                setJoining(true);
              }}
              style={({ pressed }) => [
                styles.primaryPillBtn,
                { opacity: joining ? 0.65 : pressed ? 0.86 : 1 },
              ]}
            >
              <LinearGradient
                colors={["#FDE047", "#F5B82E"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.primaryPillGradient}
              >
                {joining ? (
                  <ActivityIndicator size="small" color="#141108" />
                ) : (
                  <Ionicons
                    name={camera ? "videocam" : "mic"}
                    size={18}
                    color="#141108"
                  />
                )}
                <Text style={styles.primaryPillText}>{joinLabel}</Text>
              </LinearGradient>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Stay watching"
              disabled={joining}
              onPress={onCancel}
              style={({ pressed }) => [
                styles.secondaryPillBtn,
                { opacity: joining ? 0.45 : pressed ? 0.72 : 1 },
              ]}
            >
              <Text style={styles.secondaryPillText}>Stay watching</Text>
            </Pressable>
          </View>
        </LinearGradient>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: c.bg,
  },
  audioBackdrop: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingBottom: 200,
  },
  audioRing: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.32)",
    alignItems: "center",
    justifyContent: "center",
  },
  topBar: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  bottomPanel: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    paddingTop: 64,
    gap: 16,
  },
  inviterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  heading: {
    color: "#FFFFFF",
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  subtext: {
    color: "rgba(255, 255, 255, 0.68)",
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  togglesRow: {
    flexDirection: "row",
    gap: 10,
  },
  togglePill: {
    flex: 1,
    height: 46,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  togglePillOn: {
    backgroundColor: "rgba(255, 255, 255, 0.10)",
    borderColor: "rgba(245, 184, 46, 0.36)",
  },
  togglePillOff: {
    backgroundColor: "rgba(239, 68, 68, 0.18)",
    borderColor: "rgba(255, 130, 145, 0.38)",
  },
  toggleLabel: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  toggleLabelOff: {
    color: "#FFC2C9",
  },
  actionsStack: {
    gap: 10,
    marginTop: 2,
  },
  primaryPillBtn: {
    borderRadius: 999,
    overflow: "hidden",
  },
  primaryPillGradient: {
    height: 52,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryPillText: {
    color: "#141108",
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
  },
  secondaryPillBtn: {
    height: 48,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.10)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryPillText: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
  },
});
