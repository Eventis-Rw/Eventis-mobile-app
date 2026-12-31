import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { Redirect, Tabs } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { type BottomTabBarProps } from "expo-router/tabs";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Image, Platform, StyleSheet, Text, View } from "react-native";

import { SlidingTabPillRow } from "@/components/SlidingTabPillRow";
import { FindLoveIntro } from "@/components/love/FindLoveIntro";
import { LoveHeader, useExitFindLove } from "@/components/love/LoveHeader";
import { SectionState } from "@/components/profile/ProfileSection";
import { useAuth } from "@/context/AuthContext";
import { useFindLoveChat } from "@/context/FindLoveChatContext";
import { useFindLoveDemo } from "@/context/FindLoveDemoContext";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { useTheme } from "@/context/ThemeContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { hapticTick } from "@/utils/haptics";
import { loveOnboardingRoute } from "@/utils/findLoveOnboarding";

type IconName = keyof typeof Ionicons.glyphMap;
const USE_NATIVE_DRIVER = Platform.OS !== "web";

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

const TABS: { name: string; title: string; accessibilityLabel?: string; icon: IconName; activeIcon: IconName }[] = [
  { name: "index", title: "Home", icon: "home-outline", activeIcon: "home" },
  { name: "connections", title: "Connect", accessibilityLabel: "Connections", icon: "people-outline", activeIcon: "people" },
  { name: "messages", title: "Inbox", icon: "chatbubbles-outline", activeIcon: "chatbubbles" },
  { name: "eventis", title: "Eventis", icon: "calendar-outline", activeIcon: "calendar" },
  { name: "me", title: "Me", icon: "person-circle-outline", activeIcon: "person-circle" },
];

function LoveTabIcon({
  focused,
  icon,
  activeIcon,
  color,
  label,
  badgeCount,
  showDot,
  avatarUrl,
}: {
  focused: boolean;
  icon: IconName;
  activeIcon: IconName;
  color: string;
  label: string;
  badgeCount?: number;
  showDot?: boolean;
  avatarUrl?: string;
}) {
  const colors = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const showAvatar = Boolean(avatarUrl && failedAvatarUrl !== avatarUrl);

  useEffect(() => {
    if (focused) {
      Animated.sequence([
        Animated.timing(scaleAnim, {
          toValue: 1.12,
          duration: 95,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.spring(scaleAnim, {
          toValue: 1,
          friction: 5,
          tension: 50,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start();
    }
  }, [focused, scaleAnim]);

  return (
    <Animated.View style={[styles.iconSlot, { transform: [{ scale: scaleAnim }] }]}>
      <View style={styles.iconBox}>
        {showAvatar ? (
          <View
            style={[
              styles.avatarRing,
              {
                borderColor: focused
                  ? colors.primary
                  : isDark
                    ? "rgba(255, 255, 255, 0.24)"
                    : "rgba(15, 23, 42, 0.16)",
              },
            ]}
          >
            <Image
              source={{ uri: avatarUrl }}
              style={styles.tabAvatar}
              onError={() => setFailedAvatarUrl(avatarUrl ?? null)}
              accessibilityIgnoresInvertColors
            />
          </View>
        ) : (
          <Ionicons name={focused ? activeIcon : icon} size={21} color={color} />
        )}
        {badgeCount !== undefined && badgeCount > 0 ? (
          <View
            style={[
              styles.tabBadge,
              {
                backgroundColor: colors.primary,
                borderColor: "#111219",
              },
            ]}
          >
            <Text style={styles.tabBadgeText}>
              {badgeCount > 99 ? "99+" : badgeCount}
            </Text>
          </View>
        ) : showDot ? (
          <View
            style={[
              styles.tabBadgeDot,
              {
                backgroundColor: colors.primary,
                borderColor: "#111219",
              },
            ]}
          />
        ) : null}
      </View>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.85}
        style={[
          styles.iconLabel,
          focused && styles.iconLabelActive,
          { color },
        ]}
      >
        {label}
      </Text>
    </Animated.View>
  );
}

function FloatingLoveTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  bottomOffset,
  connectionsCount,
  inboxCount,
  meAvatarUrl,
}: BottomTabBarProps & {
  bottomOffset: number;
  connectionsCount: number;
  inboxCount: number;
  meAvatarUrl?: string;
}) {
  const colors = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const isIOS = Platform.OS === "ios";
  const isWeb = Platform.OS === "web";

  const focusedRoute = state.routes[state.index];
  const focusedStyle = focusedRoute
    ? StyleSheet.flatten(descriptors[focusedRoute.key]?.options?.tabBarStyle)
    : undefined;
  if (focusedStyle?.display === "none") {
    return null;
  }

  return (
    <View
      pointerEvents="box-none"
      style={[styles.floatingTabBarHost, { bottom: bottomOffset }]}
    >
      <View
        style={[
          styles.floatingPill,
          {
            backgroundColor: isIOS
              ? "transparent"
              : "rgba(15, 16, 22, 0.94)",
            borderColor: "rgba(255, 255, 255, 0.12)",
            shadowOpacity: 0.5,
          },
        ]}
      >
        {isIOS ? (
          <View pointerEvents="none" style={styles.pillBlurClip}>
            <BlurView
              intensity={88}
              tint="dark"
              style={StyleSheet.absoluteFill}
            />
            <View
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: "rgba(12, 13, 19, 0.56)",
                },
              ]}
            />
          </View>
        ) : isWeb ? (
          <View
            pointerEvents="none"
            style={[
              styles.pillBlurClip,
              {
                backgroundColor: "rgba(15, 16, 22, 0.88)",
                backdropFilter: "blur(20px)",
                WebkitBackdropFilter: "blur(20px)",
              } as any,
            ]}
          />
        ) : null}

        <SlidingTabPillRow
          accentColor={colors.primary}
          isDark={isDark}
          height={50}
          items={state.routes
            .map((route) => {
              const tab = TABS.find((item) => item.name === route.name);
              if (!tab) return null;
              const descriptor = descriptors[route.key];
              const options = descriptor?.options ?? {};
              const focused = focusedRoute?.key === route.key;
              const label =
                options.tabBarAccessibilityLabel ??
                (typeof options.title === "string" ? options.title : tab.title);

              const handlePress = () => {
                hapticTick();
                const event = emitter.emit({
                  type: "tabPress",
                  target: route.key,
                  canPreventDefault: true,
                });
                if (!focused && !event.defaultPrevented) {
                  navigateToTab(route.key);
                }
              };

              const handleLongPress = () => {
                emitter.emit({
                  type: "tabLongPress",
                  target: route.key,
                });
              };

              return {
                key: route.key,
                label,
                testID: options.tabBarButtonTestID,
                focused,
                onPress: handlePress,
                onLongPress: handleLongPress,
                renderIcon: ({ focused: isFocused, hovered }: { focused: boolean; hovered: boolean }) => (
                  <LoveTabIcon
                    focused={isFocused || hovered}
                    icon={tab.icon}
                    activeIcon={tab.activeIcon}
                    color={isFocused || hovered ? colors.primary : colors.mutedForeground}
                    label={tab.title}
                    badgeCount={
                      tab.name === "messages"
                        ? inboxCount
                        : tab.name === "connections"
                          ? connectionsCount
                          : undefined
                    }
                    avatarUrl={tab.name === "me" ? meAvatarUrl : undefined}
                  />
                ),
              };
            })
            .filter((item): item is NonNullable<typeof item> => item !== null)}
        />
      </View>
    </View>
  );
}

function LoveTabs() {
  const colors = useColors();
  const exit = useExitFindLove();
  const { user } = useAuth();
  const { myProfile } = useMyLoveProfile();
  const { totalUnread } = useFindLoveChat();
  // Separate badges: incoming requests on Connections, unread chats on Inbox.
  const connectionsCount = useFindLoveDemo().receivedRequests.length;
  const inboxCount = totalUnread;
  const meAvatarUrl = myProfile?.photoUrls?.[0] || user?.avatarUrl || undefined;
  const insets = useAppSafeAreaInsets();
  const isIOS = Platform.OS === "ios";
  const isWeb = Platform.OS === "web";
  const bottomOffset = isWeb ? 14 : Math.max(insets.bottom, 12);

  if (isIOS) {
    const connectionsBadge =
      connectionsCount > 99 ? "99+" : connectionsCount > 0 ? String(connectionsCount) : undefined;
    const inboxBadge =
      inboxCount > 99 ? "99+" : inboxCount > 0 ? String(inboxCount) : undefined;

    return (
      <NativeTabs
        backBehavior="history"
        tintColor={colors.primary}
        iconColor={{
          default: colors.mutedForeground,
          selected: colors.primary,
        }}
        badgeBackgroundColor={colors.primary}
        blurEffect="systemChromeMaterialDark"
        minimizeBehavior="never"
        sidebarAdaptable={false}
      >
        <NativeTabs.Trigger
          name="index"
          disableAutomaticContentInsets
          contentStyle={{ backgroundColor: colors.background }}
        >
          <NativeTabs.Trigger.Icon
            renderingMode="template"
            src={{
              default: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="home-outline" />,
              selected: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="home" />,
            }}
          />
          <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>

        <NativeTabs.Trigger
          name="connections"
          disableAutomaticContentInsets
          accessibilityLabel="Connections"
          contentStyle={{ backgroundColor: colors.background }}
        >
          <NativeTabs.Trigger.Icon
            renderingMode="template"
            src={{
              default: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="people-outline" />,
              selected: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="people" />,
            }}
          />
          <NativeTabs.Trigger.Label>Connect</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Badge hidden={!connectionsBadge}>
            {connectionsBadge}
          </NativeTabs.Trigger.Badge>
        </NativeTabs.Trigger>

        <NativeTabs.Trigger
          name="messages"
          disableAutomaticContentInsets
          contentStyle={{ backgroundColor: colors.background }}
        >
          <NativeTabs.Trigger.Icon
            renderingMode="template"
            src={{
              default: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="chatbubbles-outline" />,
              selected: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="chatbubbles" />,
            }}
          />
          <NativeTabs.Trigger.Label>Inbox</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Badge hidden={!inboxBadge}>
            {inboxBadge}
          </NativeTabs.Trigger.Badge>
        </NativeTabs.Trigger>

        <NativeTabs.Trigger
          name="eventis"
          disabled
          disableAutomaticContentInsets
          contentStyle={{ backgroundColor: colors.background }}
          listeners={{
            tabPress: () => {
              hapticTick();
              exit();
            },
          }}
        >
          <NativeTabs.Trigger.Icon
            renderingMode="template"
            src={{
              default: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="calendar-outline" />,
              selected: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="calendar" />,
            }}
          />
          <NativeTabs.Trigger.Label>Eventis</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>

        <NativeTabs.Trigger
          name="me"
          disableAutomaticContentInsets
          contentStyle={{ backgroundColor: colors.background }}
        >
          <NativeTabs.Trigger.Icon
            renderingMode="template"
            src={{
              default: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="person-circle-outline" />,
              selected: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="person-circle" />,
            }}
          />
          <NativeTabs.Trigger.Label>Me</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      </NativeTabs>
    );
  }

  return (
    <Tabs
      backBehavior="history"
        safeAreaInsets={{ ...insets, bottom: 0 }}
        tabBar={(props) => (
          <FloatingLoveTabBar
            {...props}
            bottomOffset={bottomOffset}
            connectionsCount={connectionsCount}
            inboxCount={inboxCount}
            meAvatarUrl={meAvatarUrl}
          />
        )}
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: colors.background },
          tabBarShowLabel: false,
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.mutedForeground,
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
              tabBarAccessibilityLabel: tab.accessibilityLabel ?? tab.title,
            }}
          />
        ))}
      </Tabs>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  gateState: { flex: 1, paddingHorizontal: 16, paddingTop: 24 },
  floatingTabBarHost: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 20,
    alignItems: "center",
  },
  floatingPill: {
    width: "100%",
    maxWidth: 440,
    height: 64,
    borderRadius: 999,
    borderWidth: 1,
    elevation: 14,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 22,
  },
  pillBlurClip: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 999,
    overflow: "hidden",
  },
  floatingPillRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
    gap: 3,
  },
  pillTabButton: {
    flex: 1,
    height: 50,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  iconSlot: {
    alignItems: "center",
    justifyContent: "center",
  },
  iconBox: {
    width: 28,
    height: 26,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  avatarRing: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  tabAvatar: {
    width: 21,
    height: 21,
    borderRadius: 10.5,
  },
  iconLabel: {
    fontSize: 10.5,
    fontFamily: "Inter_500Medium",
    marginTop: 2,
    lineHeight: 13,
    textAlign: "center",
  },
  iconLabelActive: {
    fontFamily: "Inter_700Bold",
  },
  tabBadge: {
    position: "absolute",
    top: -4,
    right: -9,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4.5,
    borderWidth: 1.5,
  },
  tabBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    lineHeight: 12,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  tabBadgeDot: {
    position: "absolute",
    top: -1,
    right: -3,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    borderWidth: 1.5,
  },
});
