import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useRef } from "react";
import { Animated, Easing, Image, StyleSheet, Text, View } from "react-native";

import { useChatColors } from "@/hooks/useChatColors";
import type { ChatActivityKind } from "@/utils/chatActivity";

export interface ActivityActor {
  id: string;
  name: string;
  avatarUrl?: string;
}

/**
 * Flagship in-thread animated typing, voice-note & video recording indicator bubble.
 * - Typing: 3 smoothly staggered bouncing Amber-Gold dots inside an incoming obsidian bubble.
 * - Recording (voice): pulsing mic + 5 live equalizer bars + "Recording voice note…" label.
 * - Recording video: pulsing crimson REC dot + gold videocam badge + "Recording video…" label.
 */
export function ChatActivityBubble({
  kind,
  label,
  actors,
  showAvatar = true,
}: {
  kind: ChatActivityKind;
  label: string;
  actors: ActivityActor[];
  showAvatar?: boolean;
}) {
  const colors = useChatColors();
  const v0 = useRef(new Animated.Value(0)).current;
  const v1 = useRef(new Animated.Value(0)).current;
  const v2 = useRef(new Animated.Value(0)).current;
  const v3 = useRef(new Animated.Value(0)).current;
  const v4 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const values = [v0, v1, v2, v3, v4];
    const loops = values.map((val, idx) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(idx * 130),
          Animated.timing(val, {
            toValue: 1,
            duration: kind === "recording" ? 320 : 380,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(val, {
            toValue: 0,
            duration: kind === "recording" ? 320 : 380,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.delay(Math.max(0, (values.length - 1 - idx) * 80)),
        ]),
      ),
    );
    loops.forEach((loop) => loop.start());
    return () => {
      loops.forEach((loop) => loop.stop());
      values.forEach((val) => val.setValue(0));
    };
  }, [kind, v0, v1, v2, v3, v4]);

  const visibleActors = actors.slice(0, 2);

  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityLabel={label}
      style={styles.row}
    >
      {showAvatar && visibleActors.length > 0 ? (
        <View style={styles.avatarStack}>
          {visibleActors.map((actor, idx) => (
            <View
              key={actor.id}
              style={[
                styles.avatarCircle,
                {
                  marginLeft: idx > 0 ? -8 : 0,
                  backgroundColor: "rgba(245, 184, 46, 0.16)",
                  borderColor: colors.background,
                },
              ]}
            >
              {actor.avatarUrl ? (
                <Image
                  source={{ uri: actor.avatarUrl }}
                  style={styles.avatarImg}
                  resizeMode="cover"
                />
              ) : (
                <Text style={[styles.avatarInitial, { color: colors.primary }]}>
                  {(actor.name.trim().charAt(0) || "E").toUpperCase()}
                </Text>
              )}
            </View>
          ))}
        </View>
      ) : null}

      <View
        style={[
          styles.bubble,
          {
            backgroundColor: colors.incoming,
            borderColor:
              kind === "recording" || kind === "recording_video"
                ? "rgba(245, 184, 46, 0.35)"
                : colors.incomingBorder,
          },
        ]}
      >
        {kind === "recording_video" ? (
          <View style={styles.recordingContent}>
            <View style={styles.videoBadge}>
              <Ionicons name="videocam" size={13} color={colors.primary} />
            </View>
            <Animated.View
              style={[
                styles.recDot,
                {
                  opacity: v0.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.35, 1],
                  }),
                  transform: [
                    {
                      scale: v0.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.85, 1.15],
                      }),
                    },
                  ],
                },
              ]}
            />
            <Text numberOfLines={1} style={[styles.label, { color: colors.foreground }]}>
              {label}
            </Text>
          </View>
        ) : kind === "recording" ? (
          <View style={styles.recordingContent}>
            <View style={styles.micBadge}>
              <Ionicons name="mic" size={13} color={colors.primary} />
            </View>
            <View style={styles.waveRow}>
              {[v0, v1, v2, v3, v4].map((val, idx) => (
                <Animated.View
                  key={idx}
                  style={[
                    styles.waveBar,
                    {
                      backgroundColor: colors.primary,
                      transform: [
                        {
                          scaleY: val.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0.35, 1.15],
                          }),
                        },
                      ],
                      opacity: val.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.55, 1],
                      }),
                    },
                  ]}
                />
              ))}
            </View>
            <Text numberOfLines={1} style={[styles.label, { color: colors.foreground }]}>
              {label}
            </Text>
          </View>
        ) : (
          <View style={styles.typingContent}>
            <View style={styles.dotsRow}>
              {[v0, v1, v2].map((val, idx) => (
                <Animated.View
                  key={idx}
                  style={[
                    styles.dot,
                    {
                      backgroundColor: colors.primary,
                      opacity: val.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.35, 1],
                      }),
                      transform: [
                        {
                          translateY: val.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, -3.5],
                          }),
                        },
                      ],
                    },
                  ]}
                />
              ))}
            </View>
            <Text numberOfLines={1} style={[styles.label, { color: colors.mutedForeground }]}>
              {label}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: 2,
    paddingTop: 10,
    paddingBottom: 4,
  },
  avatarStack: {
    flexDirection: "row",
    alignItems: "center",
  },
  avatarCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarImg: {
    width: "100%",
    height: "100%",
    borderRadius: 14,
  },
  avatarInitial: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  bubble: {
    maxWidth: "82%",
    borderRadius: 16,
    borderBottomLeftRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  typingContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  dotsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 16,
  },
  dot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.25,
  },
  recordingContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  micBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  videoBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "rgba(245, 184, 46, 0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  recDot: {
    width: 7.5,
    height: 7.5,
    borderRadius: 3.75,
    backgroundColor: "#EF4444",
  },
  waveRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2.5,
    height: 16,
  },
  waveBar: {
    width: 2.5,
    height: 13,
    borderRadius: 1.5,
  },
  label: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
  },
});
