import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import * as Haptics from "@/utils/haptics";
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
    <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
      <View style={styles.workspaceRow}>
        <View style={styles.workspacePill}>
          {!isWeb ? (
            <BlurView intensity={64} tint="dark" style={StyleSheet.absoluteFill} pointerEvents="none" />
          ) : null}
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
              uri={logoUrl || mine?.organizerAvatar || user?.avatarUrl}
              size={34}
              surfaceColor={palette.canvas}
              ring={mine ? (mine.hasUnwatched ? "new" : "watched") : undefined}
              add={!mine && !loading}
            />
          </Pressable>

          <View style={styles.identity}>
            <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>
              {title}
            </Text>
            <View style={styles.orgRow}>
              <View style={[styles.activeDot, { backgroundColor: palette.positive }]} />
              <Text style={styles.orgName} numberOfLines={1}>
                {orgName}
              </Text>
            </View>
          </View>
        </View>

        <Pressable
          onPress={leaveWorkspace}
          style={({ pressed }) => [
            styles.exitPill,
            {
              opacity: pressed ? 0.78 : 1,
              transform: [{ scale: pressed ? 0.96 : 1 }],
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Return to Home"
        >
          {!isWeb ? (
            <BlurView intensity={60} tint="dark" style={StyleSheet.absoluteFill} pointerEvents="none" />
          ) : null}
          <Ionicons name="home-outline" size={15} color={palette.blue} />
          <Text style={styles.exitText}>Home</Text>
        </Pressable>
      </View>

      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 10,
  },
  workspaceRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  workspacePill: {
    flex: 1,
    minWidth: 0,
    height: 46,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.20)",
    backgroundColor: Platform.OS === "ios" ? "rgba(18, 19, 28, 0.44)" : "rgba(18, 19, 28, 0.72)",
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingLeft: 6,
    paddingRight: 14,
    overflow: "hidden",
  },
  identity: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 14,
    lineHeight: 17,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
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
    color: "rgba(255, 255, 255, 0.62)",
    fontSize: 11,
    lineHeight: 14,
    fontFamily: "Inter_500Medium",
  },
  exitPill: {
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.20)",
    backgroundColor: Platform.OS === "ios" ? "rgba(18, 19, 28, 0.44)" : "rgba(18, 19, 28, 0.72)",
    paddingHorizontal: 14,
    overflow: "hidden",
  },
  exitText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
});
