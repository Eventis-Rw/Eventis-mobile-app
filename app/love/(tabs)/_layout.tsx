import { Ionicons } from "@expo/vector-icons";
import { Redirect, Tabs } from "expo-router";
import React from "react";
import { Platform, StyleSheet, View } from "react-native";

import { FindLoveIntro } from "@/components/love/FindLoveIntro";
import { LoveHeader, useExitFindLove } from "@/components/love/LoveHeader";
import { SectionState } from "@/components/profile/ProfileSection";
import { useAuth } from "@/context/AuthContext";
import { useFindLoveChat } from "@/context/FindLoveChatContext";
import { useFindLoveDemo } from "@/context/FindLoveDemoContext";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";

import { loveOnboardingRoute } from "@/utils/findLoveOnboarding";

type IconName = keyof typeof Ionicons.glyphMap;

// Verified members can browse. Interaction routes check membership separately.
export default function FindLoveTabsLayout() {
  const colors = useColors();
  const { user } = useAuth();
  const { status, error, reload, onboardingStep } = useMyLoveProfile();
  if (user && status === "ready") {
    if (onboardingStep !== "complete") return <Redirect href={loveOnboardingRoute(onboardingStep) as any} />;
    return <LoveTabs />;
  }
  // Signed-out visitors also get the intro; "Get started" asks them to sign in.
  if (status === "ready" || !user) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <LoveHeader title="FindLove" />
        <FindLoveIntro />
      </View>
    );
  }
  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <LoveHeader title="FindLove" />
      <View style={styles.gateState}>
        {status === "error" ? (
          <SectionState kind="error" message={error ?? "We couldn't load FindLove."} onRetry={() => void reload()} />
        ) : (
          <SectionState kind="loading" message="Opening FindLove…" />
        )}
      </View>
    </View>
  );
}

const TABS: { name: string; title: string; icon: IconName; activeIcon: IconName }[] = [
  { name: "index", title: "Home", icon: "home-outline", activeIcon: "home" },
  { name: "messages", title: "Inbox", icon: "chatbubbles-outline", activeIcon: "chatbubbles" },
  { name: "eventis", title: "Eventis", icon: "calendar-outline", activeIcon: "calendar" },
  { name: "me", title: "Me", icon: "person-circle-outline", activeIcon: "person-circle" },
];

function LoveTabs() {
  const colors = useColors();
  const exit = useExitFindLove();
  const { totalUnread } = useFindLoveChat();
  // Unread messages plus requests waiting for an answer.
  const inboxCount = totalUnread + useFindLoveDemo().receivedRequests.length;
  const insets = useAppSafeAreaInsets();
  const isWeb = Platform.OS === "web";
  return (
    <Tabs
      backBehavior="firstRoute"
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.background },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        tabBarLabelStyle: styles.label,
        tabBarStyle: {
          backgroundColor: colors.background,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: colors.border,
          height: isWeb ? 64 : 58 + insets.bottom,
          paddingBottom: isWeb ? 8 : Math.max(insets.bottom - 4, 6),
          paddingTop: 6,
        },
      }}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          // The Eventis tab is a way out of FindLove, not a screen.
          listeners={
            tab.name === "eventis"
              ? {
                  tabPress: (event) => {
                    event.preventDefault();
                    exit();
                  },
                }
              : undefined
          }
          options={{
            title: tab.title,
            tabBarBadge: tab.name === "messages" && inboxCount > 0 ? (inboxCount > 99 ? "99+" : inboxCount) : undefined,
            tabBarBadgeStyle: { backgroundColor: colors.primary, color: "#FFFFFF", fontSize: 10 },
            tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? tab.activeIcon : tab.icon} size={23} color={typeof color === "string" ? color : colors.mutedForeground} />,
          }}
        />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  gateState: { flex: 1, paddingHorizontal: 16, paddingTop: 24 },
  label: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
});
