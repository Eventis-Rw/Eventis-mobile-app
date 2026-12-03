import { useRequireAccount } from "@/context/AccountPromptContext";
import { ChromeVisibilityProvider, useChromeVisibility } from "@/context/ChromeVisibilityContext";
import { BlurView } from "expo-blur";
import { Tabs, useRouter } from "expo-router";
import { type BottomTabBarProps } from "expo-router/tabs";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  ColorValue,
  Easing,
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

import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { useColors } from "@/hooks/useColors";
import { useChat } from "@/context/ChatContext";
import { FIND_LOVE_ENABLED } from "@/services/findLoveService";
import { useOrganiserAccess } from "@/hooks/useOrganiserAccess";

const USE_NATIVE_DRIVER = Platform.OS !== "web";

// Set to false to switch Live off: the tab then stays visible but greyed out and does nothing.
const LIVE_ENABLED = true;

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
                  ? "rgba(255, 255, 255, 0.30)"
                  : "rgba(0, 0, 0, 0.24)",
                backgroundColor: focused
                  ? `${resolvedActiveColor}1F`
                  : isDark
                  ? "rgba(255, 255, 255, 0.08)"
                  : "rgba(0, 0, 0, 0.05)",
              },
            ]}
          >
            <Ionicons
              name="add"
              size={18}
              color={focused ? resolvedActiveColor : colors.foreground}
            />
          </View>
        ) : (
          <Ionicons
            name={focused ? activeIcon : inactiveIcon}
            size={22}
            color={resolvedTint}
          />
        )}

        {/* Unread message badge anchored directly to the icon box */}
        {badgeCount !== undefined && badgeCount > 0 && (
          <View
            style={[
              styles.tabBadge,
              {
                backgroundColor: "#38BDF8",
                borderColor: isDark ? "#121216" : "#FFFFFF",
              },
            ]}
          >
            <Text style={styles.tabBadgeText}>
              {badgeCount > 99 ? "99+" : badgeCount}
            </Text>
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

function LiveTabIcon({
  color,
  focused,
  isDisabled = false,
}: {
  color: ColorValue;
  focused: boolean;
  isDisabled?: boolean;
}) {
  const colors = useColors();
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const pulseOpacity = useRef(new Animated.Value(0.7)).current;
  const scaleAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (isDisabled) return;
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.parallel([
          Animated.timing(pulseAnim, {
            toValue: 2.2,
            duration: 1300,
            easing: Easing.out(Easing.ease),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(pulseOpacity, {
            toValue: 0,
            duration: 1300,
            easing: Easing.out(Easing.ease),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
        Animated.parallel([
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 0,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(pulseOpacity, {
            toValue: 0.7,
            duration: 200,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
      ])
    );
    pulse.start();
    return () => pulse.stop();
  }, [isDisabled, pulseAnim, pulseOpacity]);

  useEffect(() => {
    if (focused) {
      Animated.sequence([
        Animated.timing(scaleAnim, {
          toValue: 1.14,
          duration: 100,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.spring(scaleAnim, {
          toValue: 1,
          friction: 4,
          tension: 40,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start();
    }
  }, [focused, scaleAnim]);

  if (isDisabled) {
    return (
      <View style={[styles.iconSlot, styles.labelledSlot, styles.disabledSlot]}>
        <Ionicons name="videocam-outline" size={22} color={colors.disabled} />
        <Text numberOfLines={1} style={[styles.iconLabel, { color: colors.disabled }]}>Live</Text>
      </View>
    );
  }

  return (
    <Animated.View
      style={[
        styles.iconSlot,
        styles.labelledSlot,
        { transform: [{ scale: scaleAnim }] },
      ]}
    >
      <Ionicons
        name={focused ? "videocam" : "videocam-outline"}
        size={22}
        color={focused ? "#EF4444" : (typeof color === "string" ? color : colors.mutedForeground)}
      />
      <Text numberOfLines={1} style={[styles.iconLabel, { color: focused ? "#EF4444" : color }]}>Live</Text>
      {/* Sleek LIVE micro-badge with pulsing beacon */}
      <View style={[styles.liveMicroBadge, styles.liveMicroBadgeLabelled]}>
        <View style={styles.livePulseContainer}>
          <Animated.View
            style={[
              styles.livePulsePing,
              {
                transform: [{ scale: pulseAnim }],
                opacity: pulseOpacity,
              },
            ]}
          />
          <View style={styles.livePulseCore} />
        </View>
        <Text style={styles.liveMicroText}>LIVE</Text>
      </View>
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
  const { progress, showChrome } = useChromeVisibility();
  const { width: windowWidth } = useWindowDimensions();
  const colors = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const isIOS = Platform.OS === "ios";
  const isWeb = Platform.OS === "web";

  // Always bring the top bar back when switching tabs.
  useEffect(() => {
    showChrome();
  }, [state.index, showChrome]);

  const focusedRoute = state.routes[state.index];
  const focusedStyle = focusedRoute
    ? StyleSheet.flatten(descriptors[focusedRoute.key]?.options?.tabBarStyle)
    : undefined;
  if (focusedStyle?.display === "none") {
    return null;
  }

  const visibleRoutes = state.routes.filter((route) => {
    if (!isSignedIn) return route.name === "index";
    if (HIDDEN_TAB_NAMES.has(route.name)) return false;
    const itemStyle = StyleSheet.flatten(descriptors[route.key]?.options?.tabBarItemStyle);
    return itemStyle?.display !== "none";
  });
  const isCompact = visibleRoutes.length === 1;
  // Glide the standalone Home circle from center to left (16px inset) when scrolling down.
  const compactLeftShift = Math.max(0, (windowWidth - 32 - 68) / 2);
  const compactTranslateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -compactLeftShift],
  });

  return (
    <View
      pointerEvents="box-none"
      style={[styles.floatingTabBarHost, { bottom: bottomOffset }]}
    >
      <Animated.View
        style={[
          styles.floatingPill,
          isCompact ? styles.floatingPillCompact : styles.floatingPillFull,
          isCompact && { transform: [{ translateX: compactTranslateX }] },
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
                backgroundColor: colors.glass,
                backdropFilter: "blur(20px)",
                WebkitBackdropFilter: "blur(20px)",
              } as any,
            ]}
          />
        ) : null}

        <View
          role="tablist"
          style={[
            styles.floatingPillRow,
            isCompact && styles.floatingPillRowCompact,
          ]}
        >
          {visibleRoutes.map((route) => {
            const descriptor = descriptors[route.key];
            const options = descriptor?.options ?? {};
            const focused = focusedRoute?.key === route.key;
            const activeTint = isCompact
              ? colors.foreground
              : route.name === "live"
              ? "#EF4444"
              : colors.primary;
            const tint = focused ? activeTint : colors.mutedForeground;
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

            return (
              <Pressable
                key={route.key}
                onPress={handlePress}
                onLongPress={handleLongPress}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={label}
                testID={options.tabBarButtonTestID}
                style={({ pressed }) => [
                  styles.pillTabButton,
                  isCompact && styles.pillTabButtonCompact,
                  pressed && {
                    backgroundColor: isDark
                      ? "rgba(255, 255, 255, 0.08)"
                      : "rgba(0, 0, 0, 0.05)",
                    transform: [{ scale: 0.94 }],
                  },
                ]}
              >
                {options.tabBarIcon?.({
                  focused,
                  color: tint,
                  size: 22,
                })}
              </Pressable>
            );
          })}
        </View>
      </Animated.View>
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
  const [showOrganizerSheet, setShowOrganizerSheet] = useState(false);
  const unread = user
    ? conversations.reduce((count, item) => count + item.unreadCount, 0)
    : 0;
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const isWeb = Platform.OS === "web";
  const bottomOffset = isWeb ? 14 : Math.max(insets.bottom - 4, 12);
  return (
    <>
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
              event.preventDefault();
              if (requireAccount("chat")) router.navigate("/chat");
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
              event.preventDefault();
              if (!requireAccount("create")) return;
              if (user?.isBusinessAccount || hasOrganiserAccess) {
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
              event.preventDefault();
              if (FIND_LOVE_ENABLED && requireAccount("continue")) router.push("/love" as any);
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
        <Tabs.Screen name="tickets" options={HIDDEN_TAB_OPTIONS} />
        <Tabs.Screen
          name="live"
          listeners={{
            tabPress: (event) => {
              if (!LIVE_ENABLED || !requireAccount("continue")) event.preventDefault();
            },
          }}
          options={{
            title: LIVE_ENABLED ? "Live" : "Live · Soon",
            tabBarAccessibilityLabel: LIVE_ENABLED ? "Live" : "Live, temporarily unavailable",
            tabBarItemStyle: [styles.item, !LIVE_ENABLED && styles.disabledItem],
            tabBarIcon: ({ color, focused }) => (
              <TabIcon
                activeIcon="videocam"
                inactiveIcon="videocam-outline"
                color={color}
                activeColor="#EF4444"
                focused={LIVE_ENABLED && focused}
                isDisabled={!LIVE_ENABLED}
                label="Live"
              />
            ),
          }}
        />
        <Tabs.Screen name="settings" options={HIDDEN_TAB_OPTIONS} />
        <Tabs.Screen name="profile" options={HIDDEN_TAB_OPTIONS} />
      </Tabs>

      {/* Become an organizer to create post modal */}
      <Modal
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
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: colors.background,
                borderColor: `${colors.primary}55`,
                paddingBottom: Math.max(insets.bottom, 16) + 16,
              },
            ]}
          >
            <View style={[styles.modalHandle, { backgroundColor: colors.border }]} />
            {isRestoringOrganiser ? (
              <Text accessibilityLiveRegion="polite" style={[styles.modalTitle, { color: colors.foreground }]}>Checking organiser access…</Text>
            ) : user?.isBusinessAccount || hasOrganiserAccess ? (
              <>
                <Text style={[styles.modalTitle, { color: colors.foreground }]}>Create something worth sharing</Text>
                <Text style={[styles.modalBody, { color: colors.mutedForeground }]}>Publish an event or share a story with your audience.</Text>
                {([
                  { title: "Event", description: "Date, venue, event details and tickets", icon: "calendar-outline", route: "/business/create-event" },
                  { title: "Story", description: "A photo or message that lasts 24 hours", icon: "aperture-outline", route: "/business/create-story" },
                ] as const).map((item) => (
                  <Pressable key={item.title} accessibilityRole="button" accessibilityLabel={`Create ${item.title.toLowerCase()}`}
                    onPress={() => { setShowOrganizerSheet(false); router.push(item.route); }}
                    style={({ pressed }) => [styles.modalFeatureRow, { marginTop: 12, padding: 18, backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.7 : 1 }]}>
                    <Ionicons name={item.icon} size={24} color={colors.primary} />
                    <View style={{ flex: 1, gap: 4 }}><Text style={[styles.modalFeatureText, { color: colors.foreground }]}>{item.title}</Text><Text style={{ color: colors.mutedForeground, fontSize: 13 }}>{item.description}</Text></View>
                    <Ionicons name="chevron-forward" size={18} color={colors.mutedForeground} />
                  </Pressable>
                ))}
                <Pressable onPress={() => setShowOrganizerSheet(false)} accessibilityRole="button" style={styles.modalDismissButton}><Text style={[styles.modalDismiss, { color: colors.foreground }]}>Cancel</Text></Pressable>
              </>
            ) : (
              <>
                <View
                  style={[
                    styles.modalIconWrap,
                    { backgroundColor: `${colors.primary}18`, borderColor: `${colors.primary}40` },
                  ]}
                >
                  <Ionicons name="briefcase-outline" size={28} color={colors.primary} />
                </View>
                <Text style={[styles.modalEyebrow, { color: colors.primary }]}>ORGANISER ONBOARDING</Text>
                <Text style={[styles.modalTitle, { color: colors.foreground }]}>
                  Become an organiser
                </Text>
                <Text style={[styles.modalBody, { color: colors.mutedForeground }]}>
                  Set up your organiser workspace to publish events, sell tickets, and share stories with attendees across Rwanda.
                </Text>
                <View style={styles.modalFeatures}>
                  {[
                    "1. Submit your organiser application",
                    "2. Choose your subscription package",
                    "3. Set up your organisation profile",
                  ].map((f) => (
                    <View
                      key={f}
                      style={[
                        styles.modalFeatureRow,
                        { backgroundColor: colors.card, borderColor: colors.border },
                      ]}
                    >
                      <View
                        style={[styles.modalCheck, { backgroundColor: `${colors.primary}24` }]}
                      >
                        <Ionicons name="checkmark" size={14} color={colors.primary} />
                      </View>
                      <Text style={[styles.modalFeatureText, { color: colors.foreground }]}>{f}</Text>
                    </View>
                  ))}
                </View>
                <Pressable
                  style={[styles.modalCta, { backgroundColor: colors.primary }]}
                  onPress={() => {
                    setShowOrganizerSheet(false);
                    openOrganiserFlow();
                  }}
                  accessibilityRole="button"
                >
                  <Text style={styles.modalCtaText}>Start application</Text>
                  <Ionicons name="arrow-forward" size={18} color="#fff" />
                </Pressable>
                <Pressable
                  onPress={() => setShowOrganizerSheet(false)}
                  accessibilityRole="button"
                  style={styles.modalDismissButton}
                >
                  <Text style={[styles.modalDismiss, { color: colors.foreground }]}>Maybe later</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      </Modal>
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
    zIndex: 20,
    alignItems: "center",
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
    height: 68,
  },
  floatingPillCompact: {
    width: 68,
    height: 68,
    borderRadius: 34,
  },
  floatingPillRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 7,
    gap: 2,
  },
  floatingPillRowCompact: {
    paddingHorizontal: 0,
    gap: 0,
  },
  pillTabButton: {
    flex: 1,
    height: 54,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 2,
  },
  pillTabButtonCompact: {
    width: 66,
    height: 66,
    borderRadius: 33,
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
    width: 28,
    height: 24,
    borderRadius: 8,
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
    backgroundColor: "#38BDF8",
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
    backgroundColor: "rgba(0, 0, 0, 0.50)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 22,
    paddingTop: 12,
    alignItems: "center",
    gap: 10,
    elevation: 24,
    shadowColor: "#000000",
    shadowOpacity: 0.35,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -8 },
  },
  modalHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    marginBottom: 6,
  },
  modalIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  modalEyebrow: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 1,
    marginTop: 2,
  },
  modalTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
    lineHeight: 26,
  },
  modalBody: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 19,
    paddingHorizontal: 8,
  },
  modalFeatures: {
    width: "100%",
    gap: 8,
    marginTop: 4,
  },
  modalFeatureRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  modalCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  modalFeatureText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    flex: 1,
  },
  modalCta: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 26,
    marginTop: 6,
  },
  modalCtaText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  modalOr: { borderTopWidth: StyleSheet.hairlineWidth, marginVertical: 18 },
  modalDismissButton: {
    paddingVertical: 8,
  },
  modalDismiss: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
});

export default TabLayout;
