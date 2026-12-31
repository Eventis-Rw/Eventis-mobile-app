import { useRequireAccount } from "@/context/AccountPromptContext";
import { ChromeVisibilityProvider, useChromeVisibility } from "@/context/ChromeVisibilityContext";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { Tabs, useRouter } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { type BottomTabBarProps } from "expo-router/tabs";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  ColorValue,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { mainTabBarHeight } from "@/constants/tabLayout";

import { BlurredSheetModal, BlurredSheetSurface } from "@/components/BlurredSheet";
import { SlidingTabPillRow } from "@/components/SlidingTabPillRow";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { useColors } from "@/hooks/useColors";
import { useChat } from "@/context/ChatContext";
import { FIND_LOVE_ENABLED } from "@/services/findLoveService";
import { useOrganiserAccess } from "@/hooks/useOrganiserAccess";
import { useLiveDirectory } from "@/hooks/useLiveDirectory";
import { hapticTick } from "@/utils/haptics";

const USE_NATIVE_DRIVER = Platform.OS !== "web";

// Set to false to switch Live off: the tab then stays visible but greyed out and does nothing.
const LIVE_ENABLED = true;

// Tabs with the Evie button. Live, Chat and Create have their own floating controls.

interface TabIconProps {
  color: ColorValue;
  focused: boolean;
  activeIcon: keyof typeof Ionicons.glyphMap;
  inactiveIcon: keyof typeof Ionicons.glyphMap;
  activeColor?: string;
  badgeCount?: number;
  isCreate?: boolean;
  isDisabled?: boolean;
  /** Small caption under the icon. */
  label?: string;
  /** Shows a pulsing "LIVE" badge on the icon when someone is broadcasting right now. */
  isLiveNow?: boolean;
}

function LivePulseDot() {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 900,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 0,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <View style={styles.livePulseContainer}>
      <Animated.View
        style={[
          styles.livePulsePing,
          {
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }),
            transform: [
              { scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.2] }) },
            ],
          },
        ]}
      />
      <View style={styles.livePulseCore} />
    </View>
  );
}

function TabIcon({
  color,
  focused,
  activeIcon,
  inactiveIcon,
  activeColor,
  badgeCount,
  isCreate = false,
  isDisabled = false,
  label,
  isLiveNow = false,
}: TabIconProps) {
  const colors = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const resolvedActiveColor =
    activeColor ?? (typeof color === "string" ? color : colors.primary);
  const resolvedTint = isDisabled
    ? colors.disabled
    : focused
    ? resolvedActiveColor
    : typeof color === "string"
    ? color
    : colors.mutedForeground;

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
    <Animated.View
      style={[
        styles.iconSlot,
        isDisabled && styles.disabledSlot,
        { transform: [{ scale: scaleAnim }] },
      ]}
    >
      <View style={styles.iconBox}>
        {isCreate ? (
          <View
            style={[
              styles.createSquircle,
              {
                borderColor: focused
                  ? resolvedActiveColor
                  : isDark
                  ? "rgba(255, 255, 255, 0.28)"
                  : "rgba(15, 23, 42, 0.20)",
                backgroundColor: focused
                  ? `${resolvedActiveColor}24`
                  : isDark
                  ? "rgba(255, 255, 255, 0.09)"
                  : "rgba(15, 23, 42, 0.05)",
              },
            ]}
          >
            <Ionicons
              name="add"
              size={19}
              color={focused ? resolvedActiveColor : colors.foreground}
            />
          </View>
        ) : (
          <Ionicons
            name={focused ? activeIcon : inactiveIcon}
            size={21}
            color={resolvedTint}
          />
        )}

        {/* Unread message badge anchored directly to the icon box */}
        {badgeCount !== undefined && badgeCount > 0 && (
          <View
            style={[
              styles.tabBadge,
              {
                backgroundColor: colors.primary,
                borderColor: colors.background,
              },
            ]}
          >
            <Text style={[styles.tabBadgeText, { color: colors.primaryForeground }]}>
              {badgeCount > 99 ? "99+" : badgeCount}
            </Text>
          </View>
        )}

        {isLiveNow && (
          <View
            style={[styles.liveMicroBadge, label && styles.liveMicroBadgeLabelled]}
          >
            <LivePulseDot />
            <Text style={styles.liveMicroText}>LIVE</Text>
          </View>
        )}
      </View>

      {label ? (
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.85}
          style={[
            styles.iconLabel,
            focused && styles.iconLabelActive,
            { color: resolvedTint },
          ]}
        >
          {label}
        </Text>
      ) : null}
    </Animated.View>
  );
}

// `href: null` hides a tab, but this Expo Router version then redirects any
// navigation to it back to the home tab. Keep the routes reachable and only
// remove their tab-bar button.
const HIDDEN_TAB_OPTIONS = {
  tabBarButton: () => null,
  tabBarItemStyle: { display: "none" as const },
};

const HIDDEN_TAB_NAMES = new Set(["tickets", "settings", "profile"]);

function FloatingPillTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  bottomOffset,
  isSignedIn,
}: BottomTabBarProps & { bottomOffset: number; isSignedIn: boolean }) {
  const { progress, isChromeHidden, showChrome } = useChromeVisibility();
  const { width: windowWidth } = useWindowDimensions();
  const colors = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const isIOS = Platform.OS === "ios";
  const isWeb = Platform.OS === "web";

  // Always bring the full bar back when switching tabs or signing in/out.
  useEffect(() => {
    showChrome();
  }, [state.index, isSignedIn, showChrome]);

  const focusedRoute = state.routes[state.index];
  const focusedStyle = focusedRoute
    ? StyleSheet.flatten(descriptors[focusedRoute.key]?.options?.tabBarStyle)
    : undefined;
  if (focusedStyle?.display === "none") {
    return null;
  }

  const visibleRoutes = state.routes.filter((route) => {
    if (HIDDEN_TAB_NAMES.has(route.name)) return false;
    const itemStyle = StyleSheet.flatten(descriptors[route.key]?.options?.tabBarItemStyle);
    return itemStyle?.display !== "none";
  });
  const homeRoute = visibleRoutes.find((route) => route.name === "index");
  const isCompact = visibleRoutes.length === 1;
  // Guests collapse the full pill down to a bottom-left Home circle on scroll;
  // signed-in users keep the full bottom tab bar pinned.
  const canCollapseToHome = !isSignedIn && !isCompact && Boolean(homeRoute);

  // Standalone Home circle shift (when only 1 tab exists).
  const compactLeftShift = Math.max(0, (windowWidth - 32 - 68) / 2);
  const compactTranslateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -compactLeftShift],
  });

  // Full 5-tab pill smoothly folds down toward bottom-left when scrolling down.
  const fullPillOpacity = progress.interpolate({
    inputRange: [0, 0.55, 1],
    outputRange: [1, 0, 0],
  });
  const fullPillScaleX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.86],
  });
  const fullPillScaleY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.92],
  });
  const fullPillTranslateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -24],
  });

  // Collapsed bottom-left floating Home circle pops in cleanly as the other tabs hide.
  const collapsedHomeOpacity = progress.interpolate({
    inputRange: [0, 0.35, 1],
    outputRange: [0, 0, 1],
  });
  const collapsedHomeScale = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.76, 1],
  });
  const collapsedHomeTranslateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [12, 0],
  });

  const pillSurfaceStyle = {
    backgroundColor: isIOS
      ? "transparent"
      : isDark
      ? "rgba(20, 20, 24, 0.95)"
      : "rgba(255, 255, 255, 0.95)",
    borderColor: isDark
      ? "rgba(255, 255, 255, 0.16)"
      : "rgba(0, 0, 0, 0.08)",
    shadowOpacity: isDark ? 0.45 : 0.14,
  };

  const renderPillBackdrop = () =>
    isIOS ? (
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
            backgroundColor: colors.glass,
            backdropFilter: "blur(20px)",
            WebkitBackdropFilter: "blur(20px)",
          } as any,
        ]}
      />
    ) : null;

  const homeFocused = homeRoute ? focusedRoute?.key === homeRoute.key : false;
  const homeDescriptor = homeRoute ? descriptors[homeRoute.key] : undefined;
  const homeOptions = homeDescriptor?.options ?? {};
  const handleCollapsedHomePress = () => {
    hapticTick();
    showChrome();
    if (!homeRoute) return;
    const event = emitter.emit({
      type: "tabPress",
      target: homeRoute.key,
      canPreventDefault: true,
    });
    if (!homeFocused && !event.defaultPrevented) {
      navigateToTab(homeRoute.key);
    }
  };

  return (
    <View
      pointerEvents="box-none"
      style={[styles.floatingTabBarHost, { bottom: bottomOffset }]}
    >
      <View pointerEvents="box-none" style={styles.floatingPillStage}>
        <Animated.View
          pointerEvents={canCollapseToHome && isChromeHidden ? "none" : "auto"}
          accessibilityElementsHidden={canCollapseToHome && isChromeHidden}
          importantForAccessibility={
            canCollapseToHome && isChromeHidden ? "no-hide-descendants" : "auto"
          }
          style={[
            styles.floatingPill,
            isCompact ? styles.floatingPillCompact : styles.floatingPillFull,
            isCompact && { transform: [{ translateX: compactTranslateX }] },
            canCollapseToHome && {
              opacity: fullPillOpacity,
              transform: [
                { translateX: fullPillTranslateX },
                { scaleX: fullPillScaleX },
                { scaleY: fullPillScaleY },
              ],
            },
            pillSurfaceStyle,
          ]}
        >
          {renderPillBackdrop()}

          <SlidingTabPillRow
            accentColor={isCompact ? colors.foreground : colors.primary}
            isDark={isDark}
            isCompact={isCompact}
            height={50}
            items={visibleRoutes.map((route) => {
              const descriptor = descriptors[route.key];
              const options = descriptor?.options ?? {};
              const focused = focusedRoute?.key === route.key;
              const activeTint = isCompact ? colors.foreground : colors.primary;
              const label =
                options.tabBarAccessibilityLabel ??
                (typeof options.title === "string" ? options.title : route.name);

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
                renderIcon: ({ focused: isFocused, hovered }) =>
                  options.tabBarIcon?.({
                    focused: isFocused || hovered,
                    color: isFocused || hovered ? activeTint : colors.mutedForeground,
                    size: 21,
                  }),
              };
            })}
          />
        </Animated.View>

        {canCollapseToHome && homeRoute ? (
          <Animated.View
            pointerEvents={isChromeHidden ? "auto" : "none"}
            accessibilityElementsHidden={!isChromeHidden}
            importantForAccessibility={isChromeHidden ? "auto" : "no-hide-descendants"}
            style={[
              styles.floatingPill,
              styles.floatingPillCompact,
              styles.collapsedHomeAnchor,
              pillSurfaceStyle,
              {
                opacity: collapsedHomeOpacity,
                transform: [
                  { translateX: collapsedHomeTranslateX },
                  { scale: collapsedHomeScale },
                ],
              },
            ]}
          >
            {renderPillBackdrop()}
            <Pressable
              onPress={handleCollapsedHomePress}
              accessibilityRole="button"
              accessibilityLabel="Home — tap to show navigation tabs"
              style={({ pressed }) => [
                styles.pillTabButton,
                styles.pillTabButtonCompact,
                pressed && {
                  backgroundColor: isDark
                    ? "rgba(255, 255, 255, 0.10)"
                    : "rgba(15, 23, 42, 0.06)",
                  transform: [{ scale: 0.92 }],
                },
              ]}
            >
              {homeOptions.tabBarIcon?.({
                focused: homeFocused,
                color: homeFocused ? colors.primary : colors.mutedForeground,
                size: 21,
              })}
            </Pressable>
          </Animated.View>
        ) : null}
      </View>
    </View>
  );
}

function TabLayoutInner() {
  const router = useRouter();
  const { user, isRestoringOrganiser } = useAuth();
  const requireAccount = useRequireAccount();
  const { hasOrganiserAccess, openOrganiserFlow } = useOrganiserAccess();
  const postsLeft = user?.organiserSubscription?.postsRemaining ?? 0;
  const { conversations } = useChat();
  const { rooms: liveRooms } = useLiveDirectory();
  const isLiveNow = liveRooms.length > 0;
  const [showOrganizerSheet, setShowOrganizerSheet] = useState(false);
  const unread = user
    ? conversations.filter((item) => (item.unreadCount || 0) > 0).length
    : 0;
  const colors = useColors();
  const { scheme } = useTheme();
  const insets = useAppSafeAreaInsets();
  const isIOS = Platform.OS === "ios";
  const isWeb = Platform.OS === "web";
  const bottomOffset = isWeb ? 14 : Math.max(insets.bottom, 12);
  const unreadBadge = unread > 99 ? "99+" : unread > 0 ? String(unread) : undefined;

  const openChatTab = () => {
    if (!user) return;
    hapticTick();
    router.navigate("/chat");
  };

  const openCreateTab = () => {
    if (!user) return;
    hapticTick();
    if (isRestoringOrganiser || user?.isBusinessAccount || hasOrganiserAccess) {
      setShowOrganizerSheet(true);
    } else {
      openOrganiserFlow();
    }
  };

  const openFindLoveTab = () => {
    if (!FIND_LOVE_ENABLED || !user) return;
    hapticTick();
    router.push("/love" as any);
  };

  return (
    <>
      {isIOS ? (
        <NativeTabs
          tintColor={colors.primary}
          iconColor={{
            default: colors.mutedForeground,
            selected: colors.primary,
          }}
          badgeBackgroundColor={colors.primary}
          blurEffect={
            scheme === "dark"
              ? "systemChromeMaterialDark"
              : "systemChromeMaterialLight"
          }
          minimizeBehavior={user ? "never" : "onScrollDown"}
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
            name="chat-entry"
            disabled={Boolean(user)}
            disableAutomaticContentInsets
            contentStyle={{ backgroundColor: colors.background }}
            listeners={{
              tabPress: openChatTab,
            }}
          >
            <NativeTabs.Trigger.Icon
              renderingMode="template"
              src={{
                default: (
                  <NativeTabs.Trigger.VectorIcon
                    family={Ionicons}
                    name="chatbubble-ellipses-outline"
                  />
                ),
                selected: (
                  <NativeTabs.Trigger.VectorIcon
                    family={Ionicons}
                    name="chatbubble-ellipses"
                  />
                ),
              }}
            />
            <NativeTabs.Trigger.Label>Chat</NativeTabs.Trigger.Label>
            <NativeTabs.Trigger.Badge hidden={!unreadBadge}>
              {unreadBadge}
            </NativeTabs.Trigger.Badge>
          </NativeTabs.Trigger>

          <NativeTabs.Trigger
            name="create-entry"
            disabled={Boolean(user)}
            disableAutomaticContentInsets
            contentStyle={{ backgroundColor: colors.background }}
            listeners={{
              tabPress: openCreateTab,
            }}
          >
            <NativeTabs.Trigger.Icon
              renderingMode="template"
              src={{
                default: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="add-circle-outline" />,
                selected: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="add-circle" />,
              }}
            />
            <NativeTabs.Trigger.Label>Create</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>

          <NativeTabs.Trigger
            name="findlove"
            disabled={!FIND_LOVE_ENABLED || Boolean(user)}
            disableAutomaticContentInsets
            accessibilityLabel={
              FIND_LOVE_ENABLED ? "FindLove" : "FindLove, temporarily unavailable"
            }
            contentStyle={{ backgroundColor: colors.background }}
            listeners={{
              tabPress: openFindLoveTab,
            }}
          >
            <NativeTabs.Trigger.Icon
              renderingMode="template"
              src={{
                default: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="heart-outline" />,
                selected: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="heart" />,
              }}
            />
            <NativeTabs.Trigger.Label>
              {FIND_LOVE_ENABLED ? "FindLove" : "Love · Soon"}
            </NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>

          <NativeTabs.Trigger
            name="live"
            disabled={!LIVE_ENABLED}
            disableAutomaticContentInsets
            accessibilityLabel={
              LIVE_ENABLED ? "Live" : "Live, temporarily unavailable"
            }
            contentStyle={{ backgroundColor: colors.background }}
          >
            <NativeTabs.Trigger.Icon
              renderingMode="template"
              src={{
                default: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="videocam-outline" />,
                selected: <NativeTabs.Trigger.VectorIcon family={Ionicons} name="videocam" />,
              }}
            />
            <NativeTabs.Trigger.Label>
              {LIVE_ENABLED ? "Live" : "Live · Soon"}
            </NativeTabs.Trigger.Label>
            <NativeTabs.Trigger.Badge
              hidden={!(LIVE_ENABLED && isLiveNow)}
              selectedBackgroundColor="#EF4444"
            >
              LIVE
            </NativeTabs.Trigger.Badge>
          </NativeTabs.Trigger>
        </NativeTabs>
      ) : (
        <Tabs
          safeAreaInsets={{ ...insets, bottom: 0 }}
          tabBar={(props) => (
            <FloatingPillTabBar
              {...props}
              bottomOffset={bottomOffset}
              isSignedIn={Boolean(user)}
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
          <Tabs.Screen
            name="index"
            options={{
              title: "Home",
              tabBarIcon: ({ color, focused }) => (
                <TabIcon
                  activeIcon="home"
                  inactiveIcon="home-outline"
                  color={color}
                  focused={focused}
                  label="Home"
                />
              ),
            }}
          />
          <Tabs.Screen
            name="chat-entry"
            listeners={{
              tabPress: (event) => {
                if (!user) return;
                event.preventDefault();
                router.navigate("/chat");
              },
            }}
            options={{
              title: "Chat",
              tabBarIcon: ({ color, focused }) => (
                <TabIcon
                  activeIcon="chatbubble-ellipses"
                  inactiveIcon="chatbubble-ellipses-outline"
                  color={color}
                  focused={focused}
                  badgeCount={unread}
                  label="Chat"
                />
              ),
            }}
          />
          <Tabs.Screen
            name="create-entry"
            listeners={{
              tabPress: (event) => {
                if (!user) return;
                event.preventDefault();
                if (isRestoringOrganiser || user?.isBusinessAccount || hasOrganiserAccess) {
                  setShowOrganizerSheet(true);
                } else {
                  openOrganiserFlow();
                }
              },
            }}
            options={{
              title: "Create",
              tabBarIcon: ({ color, focused }) => (
                <TabIcon
                  isCreate
                  activeIcon="add"
                  inactiveIcon="add"
                  color={color}
                  focused={focused}
                  label="Create"
                />
              ),
            }}
          />
          <Tabs.Screen
            name="findlove"
            listeners={{
              tabPress: (event) => {
                if (!FIND_LOVE_ENABLED) {
                  event.preventDefault();
                  return;
                }
                if (!user) return;
                event.preventDefault();
                router.push("/love" as any);
              },
            }}
            options={{
              title: FIND_LOVE_ENABLED ? "FindLove" : "Love · Soon",
              tabBarAccessibilityLabel: FIND_LOVE_ENABLED
                ? "FindLove"
                : "FindLove, temporarily unavailable",
              tabBarItemStyle: [
                styles.item,
                !FIND_LOVE_ENABLED && styles.disabledItem,
              ],
              tabBarIcon: ({ color, focused }) => (
                <TabIcon
                  activeIcon="heart"
                  inactiveIcon="heart-outline"
                  color={color}
                  focused={FIND_LOVE_ENABLED && focused}
                  isDisabled={!FIND_LOVE_ENABLED}
                  label="FindLove"
                />
              ),
            }}
          />
          <Tabs.Screen
            name="live"
            listeners={{
              tabPress: (event) => {
                if (!LIVE_ENABLED) event.preventDefault();
              },
            }}
            options={{
              title: LIVE_ENABLED ? "Live" : "Live · Soon",
              tabBarAccessibilityLabel: LIVE_ENABLED
                ? "Live"
                : "Live, temporarily unavailable",
              tabBarItemStyle: [styles.item, !LIVE_ENABLED && styles.disabledItem],
              tabBarIcon: ({ color, focused }) => (
                <TabIcon
                  activeIcon="videocam"
                  inactiveIcon="videocam-outline"
                  color={color}
                  focused={LIVE_ENABLED && focused}
                  isDisabled={!LIVE_ENABLED}
                  label="Live"
                  isLiveNow={LIVE_ENABLED && isLiveNow}
                />
              ),
            }}
          />
        </Tabs>
      )}


      {/* Create / Organiser frosted bottom sheet */}
      <BlurredSheetModal
        visible={showOrganizerSheet}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setShowOrganizerSheet(false)}
      >
        <View style={styles.modalOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setShowOrganizerSheet(false)}
            accessibilityLabel="Dismiss modal"
          />
          <BlurredSheetSurface
            style={[
              styles.modalSheet,
              {
                paddingBottom: Math.max(insets.bottom, 16) + 12,
              },
            ]}
          >
            <View style={styles.modalHandle} />

            {isRestoringOrganiser ? (
              <View style={styles.sheetLoadingWrap}>
                <ActivityIndicator size="small" color="#0A84FF" />
                <Text
                  accessibilityLiveRegion="polite"
                  style={styles.sheetLoadingText}
                >
                  Checking organiser access…
                </Text>
              </View>
            ) : user?.isBusinessAccount || hasOrganiserAccess ? (
              <View style={styles.createSheetBody}>
                <View style={styles.sheetHeaderRow}>
                  <View style={styles.sheetHeaderCopy}>
                    <Text style={styles.sheetTitle}>Create</Text>
                    <Text style={styles.sheetSubtitle}>
                      Choose what you want to post on Eventis
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => setShowOrganizerSheet(false)}
                    accessibilityRole="button"
                    accessibilityLabel="Close create menu"
                    hitSlop={8}
                    style={({ pressed }) => [
                      styles.sheetCloseBtn,
                      { opacity: pressed ? 0.65 : 1 },
                    ]}
                  >
                    <Ionicons name="close" size={18} color="rgba(255, 255, 255, 0.85)" />
                  </Pressable>
                </View>

                {/* Two matching side-by-side Eventis Obsidian cards */}
                <View style={styles.createActionRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Post Event"
                    onPress={() => {
                      setShowOrganizerSheet(false);
                      router.push("/business/create-event");
                    }}
                    style={({ pressed }) => [
                      styles.createActionCard,
                      {
                        opacity: pressed ? 0.84 : 1,
                        transform: [{ scale: pressed ? 0.975 : 1 }],
                      },
                    ]}
                  >
                    <View style={styles.createActionIconTile}>
                      <Ionicons name="calendar-outline" size={23} color="#0A84FF" />
                    </View>
                    <Text style={styles.createActionTitle}>Post Event</Text>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Post Story"
                    onPress={() => {
                      setShowOrganizerSheet(false);
                      router.push("/business/create-story");
                    }}
                    style={({ pressed }) => [
                      styles.createActionCard,
                      {
                        opacity: pressed ? 0.84 : 1,
                        transform: [{ scale: pressed ? 0.975 : 1 }],
                      },
                    ]}
                  >
                    <View style={styles.createActionIconTile}>
                      <Ionicons name="aperture-outline" size={23} color="#0A84FF" />
                    </View>
                    <Text style={styles.createActionTitle}>Post Story</Text>
                  </Pressable>
                </View>

                {/* Full rounded button: View my Dashboard */}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="View my Dashboard"
                  onPress={() => {
                    setShowOrganizerSheet(false);
                    router.push("/business/(portal)/dashboard" as any);
                  }}
                  style={({ pressed }) => [
                    styles.dashboardBtn,
                    {
                      opacity: pressed ? 0.84 : 1,
                      transform: [{ scale: pressed ? 0.985 : 1 }],
                    },
                  ]}
                >
                  <Ionicons
                    name="stats-chart-outline"
                    size={17}
                    color="#0A84FF"
                  />
                  <Text style={styles.dashboardBtnText}>View my Dashboard</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.createSheetBody}>
                <View style={styles.sheetHeaderRow}>
                  <View style={styles.sheetHeaderCopy}>
                    <Text style={styles.sheetTitle}>Become an organiser</Text>
                    <Text style={styles.sheetSubtitle}>
                      Publish events, sell tickets &amp; grow your audience
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => setShowOrganizerSheet(false)}
                    accessibilityRole="button"
                    accessibilityLabel="Close modal"
                    hitSlop={8}
                    style={({ pressed }) => [
                      styles.sheetCloseBtn,
                      { opacity: pressed ? 0.65 : 1 },
                    ]}
                  >
                    <Ionicons name="close" size={18} color="rgba(255, 255, 255, 0.85)" />
                  </Pressable>
                </View>

                <View style={styles.onboardGroup}>
                  {[
                    { num: "01", label: "Submit your organiser details" },
                    { num: "02", label: "Choose a subscription plan" },
                    { num: "03", label: "Publish events and share stories" },
                  ].map((step, index) => (
                    <View
                      key={step.num}
                      style={[
                        styles.onboardRow,
                        index > 0 && styles.onboardRowBorder,
                      ]}
                    >
                      <Text style={styles.onboardStepIndex}>{step.num}</Text>
                      <Text style={styles.onboardStepLabel}>{step.label}</Text>
                    </View>
                  ))}
                </View>

                <Pressable
                  onPress={() => {
                    setShowOrganizerSheet(false);
                    openOrganiserFlow();
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.onboardCta,
                    {
                      opacity: pressed ? 0.88 : 1,
                      transform: [{ scale: pressed ? 0.985 : 1 }],
                    },
                  ]}
                >
                  <Text style={styles.onboardCtaText}>Start application</Text>
                  <Ionicons name="arrow-forward" size={17} color="#FFFFFF" />
                </Pressable>
              </View>
            )}
          </BlurredSheetSurface>
        </View>
      </BlurredSheetModal>
    </>
  );
}

function TabLayout() {
  return (
    <ChromeVisibilityProvider>
      <TabLayoutInner />
    </ChromeVisibilityProvider>
  );
}

const styles = StyleSheet.create({
  floatingTabBarHost: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 30,
    elevation: 24,
    alignItems: "center",
  },
  floatingPillStage: {
    width: "100%",
    maxWidth: 440,
    alignItems: "center",
    justifyContent: "center",
  },
  collapsedHomeAnchor: {
    position: "absolute",
    left: 0,
    bottom: 1,
  },
  floatingPill: {
    borderRadius: 999,
    borderWidth: 1,
    elevation: 14,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 22,
  },
  floatingPillFull: {
    width: "100%",
    maxWidth: 440,
    height: 64,
  },
  floatingPillCompact: {
    width: 62,
    height: 62,
    borderRadius: 31,
  },
  floatingPillRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
    gap: 3,
  },
  floatingPillRowCompact: {
    paddingHorizontal: 0,
    gap: 0,
  },
  pillTabButton: {
    flex: 1,
    height: 50,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  pillTabButtonCompact: {
    width: 60,
    height: 60,
    borderRadius: 30,
    paddingHorizontal: 0,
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
    position: "relative",
  },
  disabledSlot: {
    opacity: 0.45,
  },
  labelledSlot: {
    width: 64,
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
  activeDot: {
    position: "absolute",
    bottom: 2,
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  createSquircle: {
    width: 30,
    height: 24,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  tabBadge: {
    position: "absolute",
    top: -3,
    right: -8,
    minWidth: 17,
    height: 17,
    borderRadius: 8.5,
    backgroundColor: "#0A84FF",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    borderWidth: 1.5,
  },
  tabBadgeText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontFamily: "Inter_700Bold",
    lineHeight: 11,
    textAlign: "center",
  },
  liveMicroBadge: {
    position: "absolute",
    top: -1,
    right: -7,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EF4444",
    paddingHorizontal: 4,
    paddingVertical: 1.5,
    borderRadius: 6,
    gap: 3,
    shadowColor: "#EF4444",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.45,
    shadowRadius: 3,
    elevation: 4,
  },
  // The labelled slot is wider, so pull the badge back over the camera icon.
  liveMicroBadgeLabelled: {
    top: -2,
    right: 1,
  },
  livePulseContainer: {
    width: 5,
    height: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  livePulsePing: {
    position: "absolute",
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: "#FFFFFF",
  },
  livePulseCore: {
    width: 3.5,
    height: 3.5,
    borderRadius: 1.75,
    backgroundColor: "#FFFFFF",
  },
  liveMicroText: {
    color: "#FFFFFF",
    fontSize: 7.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.6,
    lineHeight: 9,
  },
  item: {
    alignItems: "center",
    justifyContent: "center",
    height: 66,
  },
  disabledItem: {
    opacity: 0.5,
  },
  label: {
    fontSize: 11,
    fontWeight: "600",
    marginTop: 3,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.56)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 20,
    paddingTop: 10,
    elevation: 24,
    shadowColor: "#000000",
    shadowOpacity: 0.42,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: -10 },
  },
  modalHandle: {
    alignSelf: "center",
    width: 38,
    height: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.22)",
    marginBottom: 16,
  },
  sheetLoadingWrap: {
    paddingVertical: 32,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  sheetLoadingText: {
    color: "#E4E4E7",
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  createSheetBody: {
    width: "100%",
    gap: 12,
  },
  sheetHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 4,
  },
  sheetHeaderCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  sheetTitle: {
    color: "#FFFFFF",
    fontSize: 21,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.4,
    lineHeight: 26,
  },
  sheetSubtitle: {
    color: "#9CA3AF",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    lineHeight: 18,
  },
  sheetCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(255, 255, 255, 0.07)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  createActionRow: {
    width: "100%",
    flexDirection: "row",
    gap: 12,
  },
  createActionCard: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingVertical: 22,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: "rgba(21, 21, 25, 0.90)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  createActionIconTile: {
    width: 48,
    height: 48,
    borderRadius: 15,
    backgroundColor: "rgba(10, 132, 255, 0.13)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.28)",
    alignItems: "center",
    justifyContent: "center",
  },
  createActionTitle: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: -0.15,
    textAlign: "center",
  },
  dashboardBtn: {
    width: "100%",
    height: 48,
    borderRadius: 999,
    marginTop: 4,
    backgroundColor: "rgba(255, 255, 255, 0.07)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  dashboardBtnText: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: -0.1,
  },
  onboardGroup: {
    width: "100%",
    borderRadius: 18,
    backgroundColor: "rgba(21, 21, 25, 0.88)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.09)",
    overflow: "hidden",
    marginTop: 2,
  },
  onboardRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  onboardRowBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.08)",
  },
  onboardStepIndex: {
    color: "#0A84FF",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
    fontVariant: ["tabular-nums"],
  },
  onboardStepLabel: {
    flex: 1,
    color: "#F4F4F5",
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  onboardCta: {
    width: "100%",
    height: 50,
    borderRadius: 999,
    backgroundColor: "#0A84FF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 4,
  },
  onboardCtaText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
});

export default TabLayout;
