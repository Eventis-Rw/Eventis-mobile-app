import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import React from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { useAuth } from "@/context/AuthContext";
import { useStories } from "@/context/StoriesContext";
import { StoryAvatar } from "@/components/StoryAvatar";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";

/** Sleek frosted workspace header shared by all organiser portal tabs. */
export function OrganiserPortalHeader({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  const palette = useOrganiserPalette();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const { collections, openStories, loading } = useStories();
  const mine =
    collections.find((group) => group.id === user?.organisation?.id) ??
    collections.find((group) => group.id === user?.id);
  const orgName = user?.organisation?.name ?? user?.businessName ?? "Your organisation";
  const logoUrl = user?.organisation?.logoUrl;
  const isIOS = Platform.OS === "ios";
  const isWeb = Platform.OS === "web";

  const leaveWorkspace = () => {
    if (!isWeb) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.dismissTo("/(tabs)" as any);
  };

  return (
    <View
      style={[
        styles.header,
        {
          paddingTop: insets.top + 8,
          backgroundColor: isIOS
            ? "transparent"
            : palette.dark
            ? "rgba(0, 0, 0, 0.86)"
            : "rgba(240, 244, 250, 0.90)",
          borderBottomColor: palette.dark
            ? "rgba(255, 255, 255, 0.09)"
            : "rgba(10, 16, 34, 0.07)",
          ...(isWeb
            ? ({ backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)" } as any)
            : {}),
        },
      ]}
    >
      {isIOS ? (
        <BlurView
          intensity={85}
          tint={palette.dark ? "dark" : "light"}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
      ) : null}

      <View style={styles.workspaceRow}>
        <Pressable
          disabled={loading && !mine}
          accessibilityRole="button"
          accessibilityLabel={
            mine
              ? `View your stories, ${mine.hasUnwatched ? "unwatched" : "watched"}`
              : "Add to your story"
          }
          onPress={() =>
            mine ? openStories(mine.id, true) : router.push("/business/create-story")
          }
          style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
        >
          <StoryAvatar
            name={orgName}
            uri={user?.organisation ? logoUrl : mine?.organizerAvatar ?? user?.avatarUrl}
            size={40}
            surfaceColor={palette.canvas}
            ring={mine ? (mine.hasUnwatched ? "new" : "watched") : undefined}
            add={!mine && !loading}
          />
        </Pressable>

        <View style={styles.identity}>
          <Text
            style={[styles.title, { color: palette.text }]}
            accessibilityRole="header"
            numberOfLines={1}
          >
            {title}
          </Text>
          <View style={styles.orgRow}>
            <View style={[styles.activeDot, { backgroundColor: palette.positive }]} />
            <Text style={[styles.orgName, { color: palette.muted }]} numberOfLines={1}>
              {orgName}
            </Text>
          </View>
        </View>

        <Pressable
          onPress={leaveWorkspace}
          style={({ pressed }) => [
            styles.exitPill,
            {
              backgroundColor: palette.dark
                ? "rgba(255, 255, 255, 0.08)"
                : "rgba(10, 16, 34, 0.05)",
              borderColor: palette.dark
                ? "rgba(255, 255, 255, 0.12)"
                : "rgba(10, 16, 34, 0.09)",
              opacity: pressed ? 0.78 : 1,
              transform: [{ scale: pressed ? 0.96 : 1 }],
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Return to Home"
        >
          <Ionicons name="home-outline" size={15} color={palette.blue} />
          <Text style={[styles.exitText, { color: palette.text }]}>Home</Text>
        </Pressable>
      </View>

      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
    overflow: "hidden",
  },
  workspaceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  identity: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontSize: 20,
    lineHeight: 24,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.4,
  },
  orgRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  orgName: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    fontFamily: "Inter_500Medium",
  },
  exitPill: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 13,
  },
  exitText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
});
