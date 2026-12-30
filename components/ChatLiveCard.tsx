import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { ParsedLiveChatMessage } from "@/utils/liveShareLink";

/**
 * Rich, tappable Live Invite / Shared Live / Joined Live card rendered inside
 * Eventis 1:1 chats, Eventis group chats, and FindLove chats.
 */
export function ChatLiveCard({
  live,
  conversationId,
  loveProfileId,
  onPrimary = false,
}: {
  live: ParsedLiveChatMessage;
  conversationId?: string;
  loveProfileId?: string;
  onPrimary?: boolean;
}) {
  const router = useRouter();
  const isAudio = live.mode === "voice";
  const isJoined = live.kind === "joined";

  const openLive = () => {
    router.push({
      pathname: "/(tabs)/live",
      params: {
        watch: live.roomId,
        liveHost: live.hostName,
        liveTitle: live.title,
        liveMode: live.mode,
        ...(conversationId ? { fromConv: conversationId } : {}),
        ...(loveProfileId ? { fromLove: loveProfileId } : {}),
      },
    } as never);
  };

  const badgeText =
    live.kind === "invite"
      ? isAudio
        ? "AUDIO LIVE INVITE"
        : "LIVE INVITE"
      : live.kind === "joined"
        ? isAudio
          ? "JOINED AUDIO LIVE"
          : "JOINED LIVE"
        : isAudio
          ? "SHARED AUDIO LIVE"
          : "SHARED LIVE";

  const titleColor = onPrimary ? "#FFFFFF" : "#F9FAFB";
  const subColor = onPrimary
    ? "rgba(255, 255, 255, 0.80)"
    : "rgba(226, 232, 240, 0.68)";
  const badgeColor = onPrimary ? "#93C5FD" : "#64B5FF";

  return (
    <View style={[styles.card, onPrimary && styles.cardOnPrimary]}>
      <View style={styles.topRow}>
        <View style={styles.iconCircle}>
          <Ionicons
            name={isJoined ? "checkmark" : isAudio ? "mic" : "videocam"}
            size={16}
            color="#FFFFFF"
          />
        </View>
        <View style={styles.meta}>
          <View style={styles.badgeRow}>
            {!isJoined ? <View style={styles.liveDot} /> : null}
            <Text style={[styles.badgeText, { color: badgeColor }]}>{badgeText}</Text>
          </View>
          <Text numberOfLines={1} style={[styles.title, { color: titleColor }]}>
            {live.title}
          </Text>
          <Text numberOfLines={1} style={[styles.host, { color: subColor }]}>
            {live.hostName}
          </Text>
        </View>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${isJoined ? "Open" : "Join"} ${live.hostName}'s Live`}
        onPress={openLive}
        style={({ pressed }) => [
          styles.cta,
          isJoined && styles.ctaSecondary,
          { opacity: pressed ? 0.8 : 1 },
        ]}
      >
        <Ionicons
          name={isAudio ? "headset-outline" : "play"}
          size={14}
          color={isJoined ? "#FFFFFF" : "#FFFFFF"}
        />
        <Text style={[styles.ctaText, isJoined && { color: "#FFFFFF" }]}>
          {isJoined ? "Open Live" : "Join Live"}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: 242,
    borderRadius: 16,
    padding: 12,
    gap: 10,
    backgroundColor: "rgba(12, 12, 16, 0.68)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.34)",
  },
  cardOnPrimary: {
    backgroundColor: "rgba(0, 18, 46, 0.62)",
    borderColor: "rgba(255, 255, 255, 0.22)",
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#0A84FF",
    alignItems: "center",
    justifyContent: "center",
  },
  meta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#EF4444",
  },
  badgeText: {
    color: "#0A84FF",
    fontSize: 9.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.6,
  },
  title: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  host: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  cta: {
    height: 36,
    borderRadius: 999,
    backgroundColor: "#0A84FF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  ctaSecondary: {
    backgroundColor: "rgba(10, 132, 255, 0.14)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.42)",
  },
  ctaText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  ctaTextSecondary: {
    color: "#0A84FF",
  },
});
