import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { Tabs } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { type BottomTabBarProps } from "expo-router/tabs";
import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { SlidingTabPillRow } from "@/components/SlidingTabPillRow";

import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";

const USE_NATIVE_DRIVER = Platform.OS !== "web";
const HIDDEN_PORTAL_TABS = new Set(["create"]);

type IoniconName = keyof typeof Ionicons.glyphMap;

// Organiser portal tabs. Add a tab here (and a screen file next to this one)
// for new organiser management areas.
const PORTAL_TABS: {
  name: string;
  title: string;
  activeIcon: IoniconName;
  inactiveIcon: IoniconName;
}[] = [
  { name: "dashboard", title: "Overview", activeIcon: "grid", inactiveIcon: "grid-outline" },
  { name: "events", title: "Events", activeIcon: "calendar", inactiveIcon: "calendar-outline" },
  { name: "insights", title: "Insights", activeIcon: "stats-chart", inactiveIcon: "stats-chart-outline" },
  { name: "organisation", title: "Organisation", activeIcon: "briefcase", inactiveIcon: "briefcase-outline" },
];

function PortalTabIcon({
  activeIcon,
  inactiveIcon,
  label,
  color,
  focused,
}: {
  activeIcon: IoniconName;
  inactiveIcon: IoniconName;
  label: string;
  color: string;
  focused: boolean;
}) {
  const scaleAnim = useRef(new Animated.Value(1)).current;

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
        <Ionicons name={focused ? activeIcon : inactiveIcon} size={22} color={color} />
      </View>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.82}
        style={[styles.iconLabel, focused && styles.iconLabelActive, { color }]}
      >
        {label}
      </Text>
    </Animated.View>
  );
}

function FloatingPortalTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  bottomOffset,
}: BottomTabBarProps & { bottomOffset: number }) {
  const palette = useOrganiserPalette();
  const isDark = palette.dark;
  const isIOS = Platform.OS === "ios";
  const isWeb = Platform.OS === "web";
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    if (isWeb || typeof Keyboard?.addListener !== "function") return;
    const showEvent = isIOS ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = isIOS ? "keyboardWillHide" : "keyboardDidHide";
    const showSub = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [isIOS, isWeb]);

  if (keyboardVisible) return null;

  const focusedRoute = state.routes[state.index];
  const visibleRoutes = state.routes.filter((route) => {
    if (HIDDEN_PORTAL_TABS.has(route.name)) return false;
    const itemStyle = StyleSheet.flatten(descriptors[route.key]?.options?.tabBarItemStyle);
    return itemStyle?.display !== "none";
  });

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
              : isDark
              ? "rgba(20, 20, 24, 0.95)"
              : "rgba(255, 255, 255, 0.95)",
            borderColor: isDark
              ? "rgba(255, 255, 255, 0.16)"
              : "rgba(0, 0, 0, 0.08)",
            shadowOpacity: isDark ? 0.45 : 0.14,
          },
        ]}
      >
        {isIOS ? (
          <View pointerEvents="none" style={styles.pillBlurClip}>
            <BlurView
              intensity={88}
              tint={isDark ? "dark" : "light"}
              style={StyleSheet.absoluteFill}
            />
            <View
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: isDark
                    ? "rgba(18, 18, 22, 0.46)"
                    : "rgba(255, 255, 255, 0.62)",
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
                backgroundColor: isDark
                  ? "rgba(20, 20, 24, 0.80)"
                  : "rgba(255, 255, 255, 0.78)",
                backdropFilter: "blur(20px)",
                WebkitBackdropFilter: "blur(20px)",
              } as any,
            ]}
          />
        ) : null}

        <SlidingTabPillRow
          accentColor={palette.blue}
          isDark={isDark}
          height={54}
          items={visibleRoutes.map((route) => {
            const descriptor = descriptors[route.key];
            const options = descriptor?.options ?? {};
            const focused = focusedRoute?.key === route.key;
            const label =
              options.tabBarAccessibilityLabel ??
              (typeof options.title === "string" ? options.title : route.name);

            const handlePress = () => {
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
              renderIcon: ({ focused: isFocused, hovered }) =>
                options.tabBarIcon?.({
                  focused: isFocused || hovered,
                  color: isFocused || hovered ? palette.blue : palette.muted,
                  size: 22,
                }),
            };
          })}
        />
      </View>
    </View>
  );
}

export default function OrganiserPortalLayout() {
  const palette = useOrganiserPalette();
  const insets = useAppSafeAreaInsets();
  const isIOS = Platform.OS === "ios";
  const isWeb = Platform.OS === "web";
  const bottomOffset = isWeb ? 14 : Math.max(insets.bottom - 4, 12);

  if (isIOS) {
    return (
      <NativeTabs
        tintColor={palette.blue}
        iconColor={{
          default: palette.muted,
          selected: palette.blue,
        }}
        blurEffect={
          palette.dark ? "systemChromeMaterialDark" : "systemChromeMaterialLight"
        }
        minimizeBehavior="never"
        sidebarAdaptable={false}
      >
        <NativeTabs.Trigger
          name="dashboard"
          testID="organiser-tab-dashboard"
          disableAutomaticContentInsets
          contentStyle={{ backgroundColor: palette.canvas }}
        >
          <NativeTabs.Trigger.Icon
            renderingMode="template"
            src={{
              default: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="grid-outline" />,
              selected: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="grid" />,
            }}
          />
          <NativeTabs.Trigger.Label>Overview</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>

        <NativeTabs.Trigger
          name="events"
          testID="organiser-tab-events"
          disableAutomaticContentInsets
          contentStyle={{ backgroundColor: palette.canvas }}
        >
          <NativeTabs.Trigger.Icon
            renderingMode="template"
            src={{
              default: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="calendar-outline" />,
              selected: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="calendar" />,
            }}
          />
          <NativeTabs.Trigger.Label>Events</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>

        <NativeTabs.Trigger
          name="insights"
          testID="organiser-tab-insights"
          disableAutomaticContentInsets
          contentStyle={{ backgroundColor: palette.canvas }}
        >
          <NativeTabs.Trigger.Icon
            renderingMode="template"
            src={{
              default: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="stats-chart-outline" />,
              selected: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="stats-chart" />,
            }}
          />
          <NativeTabs.Trigger.Label>Insights</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>

        <NativeTabs.Trigger
          name="organisation"
          testID="organiser-tab-organisation"
          disableAutomaticContentInsets
          contentStyle={{ backgroundColor: palette.canvas }}
        >
          <NativeTabs.Trigger.Icon
            renderingMode="template"
            src={{
              default: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="briefcase-outline" />,
              selected: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="briefcase" />,
            }}
          />
          <NativeTabs.Trigger.Label>Organisation</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>

        <NativeTabs.Trigger name="create" hidden />
      </NativeTabs>
    );
  }

  return (
    <Tabs
      safeAreaInsets={{ ...insets, bottom: 0 }}
      tabBar={(props) => (
        <FloatingPortalTabBar {...props} bottomOffset={bottomOffset} />
      )}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: palette.canvas },
        tabBarShowLabel: false,
        tabBarActiveTintColor: palette.blue,
        tabBarInactiveTintColor: palette.muted,
      }}
    >
      {PORTAL_TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarButtonTestID: `organiser-tab-${tab.name}`,
            tabBarIcon: ({ color, focused }) => (
              <PortalTabIcon
                activeIcon={tab.activeIcon}
                inactiveIcon={tab.inactiveIcon}
                label={tab.title}
                color={typeof color === "string" ? color : palette.muted}
                focused={focused}
              />
            ),
          }}
        />
      ))}
      <Tabs.Screen name="create" options={{ href: null }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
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
    height: 68,
    borderRadius: 999,
    borderWidth: 1,
    elevation: 14,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 22,
  },
  floatingPillRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 7,
    gap: 2,
  },
  pillTabButton: {
    flex: 1,
    height: 54,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 2,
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
  iconSlot: {
    alignItems: "center",
    justifyContent: "center",
  },
  iconBox: {
    width: 28,
    height: 26,
    alignItems: "center",
    justifyContent: "center",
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
});
