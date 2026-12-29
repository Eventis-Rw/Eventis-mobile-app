import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";

/** Sleek, compact icon-only glass capsule for host & on-stage video controls. */
export function LiveMediaControls({
  microphone,
  camera,
  video,
  disabled,
  onAction,
}: {
  microphone: boolean;
  camera: boolean;
  video: boolean;
  disabled: boolean;
  onAction: (action: "mic" | "camera" | "flip") => void;
}) {
  return (
    <View testID="live-media-controls" style={styles.capsule}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={microphone ? "Mute microphone" : "Turn microphone on"}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => onAction("mic")}
        style={({ pressed }) => [
          styles.iconBtn,
          !microphone && styles.iconBtnOff,
          { opacity: disabled ? 0.45 : pressed ? 0.72 : 1 },
        ]}
      >
        <Ionicons
          name={microphone ? "mic" : "mic-off"}
          size={18}
          color={microphone ? "#FFFFFF" : "#FF9AA5"}
        />
      </Pressable>

      {video ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={camera ? "Turn camera off" : "Turn camera on"}
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={() => onAction("camera")}
            style={({ pressed }) => [
              styles.iconBtn,
              !camera && styles.iconBtnOff,
              { opacity: disabled ? 0.45 : pressed ? 0.72 : 1 },
            ]}
          >
            <Ionicons
              name={camera ? "videocam" : "videocam-off"}
              size={18}
              color={camera ? "#FFFFFF" : "#FF9AA5"}
            />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Flip camera"
            accessibilityState={{ disabled: disabled || !camera }}
            disabled={disabled || !camera}
            onPress={() => onAction("flip")}
            style={({ pressed }) => [
              styles.iconBtn,
              { opacity: disabled || !camera ? 0.36 : pressed ? 0.72 : 1 },
            ]}
          >
            <Ionicons name="camera-reverse-outline" size={19} color="#FFFFFF" />
          </Pressable>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  capsule: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    padding: 4,
    borderRadius: 999,
    backgroundColor: "rgba(12, 12, 16, 0.72)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  iconBtnOff: {
    backgroundColor: "rgba(239, 68, 68, 0.28)",
  },
});
