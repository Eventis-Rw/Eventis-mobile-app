import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import React from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { EVENTIS_TOKENS } from "@/constants/eventisDesign";
import {
  canUseLiquidGlass,
  LiquidGlassBackdrop,
  LiquidGlassGroup,
} from "@/components/LiquidGlassSurface";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";

export interface EventisIconButtonProps {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  onPress: () => void;
  accessibilityLabel: string;
  size?: number;
  iconColor?: string;
  active?: boolean;
  badgeCount?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Standardized 40x40 obsidian frosted circular action button used across Eventis headers.
 */
export function EventisIconButton({
  icon,
  onPress,
  accessibilityLabel,
  size = 19,
  iconColor,
  active = false,
  badgeCount,
  style,
}: EventisIconButtonProps) {
  const colors = useColors();
  const useLiquidGlass = canUseLiquidGlass();

  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        styles.iconBtn,
        {
          backgroundColor: useLiquidGlass
            ? "transparent"
            : active
              ? `${colors.primary}22`
              : Platform.OS === "ios"
                ? "rgba(18, 19, 28, 0.44)"
                : "rgba(18, 19, 28, 0.72)",
          borderColor: useLiquidGlass
            ? active
              ? colors.primary
              : "transparent"
            : active
              ? colors.primary
              : "rgba(255, 255, 255, 0.22)",
          borderWidth: useLiquidGlass && !active ? 0 : StyleSheet.hairlineWidth,
          opacity: pressed ? 0.74 : 1,
          transform: [{ scale: pressed ? 0.94 : 1 }],
        },
        style,
      ]}
    >
      <LiquidGlassBackdrop
        glassStyle="regular"
        interactive
        tintColor={active ? `${colors.primary}38` : undefined}
        colorScheme="dark"
        borderRadius={999}
        fallbackIntensity={60}
        fallbackTintColor="rgba(18, 19, 28, 0.36)"
      />
      <Ionicons
        name={icon}
        size={size}
        color={iconColor ?? (active ? colors.primary : "#FFFFFF")}
      />
      {badgeCount !== undefined && badgeCount > 0 ? (
        <View
          style={[
            styles.badge,
            { backgroundColor: colors.primary, borderColor: colors.background },
          ]}
        >
          <Text style={[styles.badgeText, { color: colors.primaryForeground }]}>
            {badgeCount > 9 ? "9+" : badgeCount}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export interface EventisHeaderProps {
  title?: string;
  /** Optional small pill displayed beside the title (e.g. "3 new"). */
  titleBadge?: string;
  /** Center the title (Celebrofy detail/list look) vs left-aligned bold header. */
  align?: "center" | "left";
  onBack?: () => void;
  backLabel?: string;
  left?: React.ReactNode;
  right?: React.ReactNode;
  /** Optional second row (e.g., segmented control or category filter strip). */
  bottom?: React.ReactNode;
  /** Use subtle bottom hairline divider (default false for clean obsidian flow). */
  bordered?: boolean;
  /** Render as a floating translucent frosted-glass header so content scrolls underneath. */
  translucent?: boolean;
  /** Callback with measured header layout (useful when `translucent` is enabled to offset scroll content). */
  onLayout?: (event: LayoutChangeEvent) => void;
  style?: StyleProp<ViewStyle>;
}

/**
 * Unified top header for Eventis screens (Profile, Tickets, Notifications, Search, etc.).
 * Enforces consistent safe-area padding, 16px horizontal gutter, 40px circular icon buttons,
 * and crisp typography across the entire Eventis experience.
 */
export function EventisHeader({
  title,
  titleBadge,
  align = "center",
  onBack,
  backLabel = "Go back",
  left,
  right,
  bottom,
  bordered = false,
  translucent = false,
  onLayout,
  style,
}: EventisHeaderProps) {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const topPad = (Platform.OS === "web" ? 56 : insets.top) + 8;

  const leftNode =
    left ??
    (onBack ? (
      <EventisIconButton
        icon="chevron-back"
        onPress={onBack}
        accessibilityLabel={backLabel}
        size={20}
      />
    ) : align === "center" ? (
      <View style={styles.placeholder} />
    ) : null);

  const rightNode =
    right ?? (align === "center" ? <View style={styles.placeholder} /> : null);

  const translucentBg =
    Platform.OS === "ios"
      ? "rgba(8, 8, 10, 0.90)"
      : Platform.OS === "web"
        ? "rgba(8, 8, 10, 0.92)"
        : "#08080A";

  return (
    <View
      onLayout={onLayout}
      style={[
        styles.wrapper,
        translucent && styles.translucentWrapper,
        {
          paddingTop: topPad,
          backgroundColor: translucent ? translucentBg : colors.background,
          borderBottomWidth:
            bordered || translucent ? StyleSheet.hairlineWidth : 0,
          borderBottomColor: EVENTIS_TOKENS.borderSubtle,
        },
        translucent && Platform.OS === "web"
          ? ({
              backdropFilter: "blur(24px) saturate(1.5)",
              WebkitBackdropFilter: "blur(24px) saturate(1.5)",
            } as any)
          : null,
        style,
      ]}
    >
      {translucent && Platform.OS === "ios" ? (
        <BlurView
          intensity={68}
          tint="dark"
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
      ) : null}
      <View style={styles.row}>
        {align === "center" ? (
          <>
            <LiquidGlassGroup spacing={8} style={styles.sideSlot}>{leftNode}</LiquidGlassGroup>
            <View style={styles.centerTitleWrap}>
              {title ? (
                <View
                  style={[
                    styles.centerTitlePill,
                    canUseLiquidGlass() && {
                      backgroundColor: "transparent",
                      borderWidth: 0,
                    },
                  ]}
                >
                  <LiquidGlassBackdrop
                    glassStyle="regular"
                    colorScheme="dark"
                    borderRadius={999}
                    fallbackIntensity={60}
                    fallbackTintColor="rgba(18, 19, 28, 0.36)"
                  />
                  <Text
                    numberOfLines={1}
                    accessibilityRole="header"
                    style={[styles.centerTitle, { color: colors.foreground }]}
                  >
                    {title}
                  </Text>
                  {titleBadge ? (
                    <View style={[styles.titleBadge, { backgroundColor: colors.primary }]}>
                      <Text
                        style={[
                          styles.titleBadgeText,
                          { color: colors.primaryForeground },
                        ]}
                      >
                        {titleBadge}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
            <LiquidGlassGroup spacing={8} style={[styles.sideSlot, styles.sideSlotRight]}>{rightNode}</LiquidGlassGroup>
          </>
        ) : (
          <>
            <View style={styles.leftTitleGroup}>
              {leftNode}
              {title ? (
                <Text
                  numberOfLines={1}
                  accessibilityRole="header"
                  style={[styles.leftTitle, { color: colors.foreground }]}
                >
                  {title}
                </Text>
              ) : null}
              {titleBadge ? (
                <View style={[styles.titleBadge, { backgroundColor: colors.primary }]}>
                  <Text
                    style={[
                      styles.titleBadgeText,
                      { color: colors.primaryForeground },
                    ]}
                  >
                    {titleBadge}
                  </Text>
                </View>
              ) : null}
            </View>
            {rightNode ? <View style={styles.sideSlotRight}>{rightNode}</View> : null}
          </>
        )}
      </View>

      {bottom ? <View style={styles.bottomSlot}>{bottom}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: EVENTIS_TOKENS.pageGutter,
    paddingBottom: 12,
  },
  translucentWrapper: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: EVENTIS_TOKENS.iconBtnSize,
    gap: 10,
  },
  sideSlot: {
    minWidth: EVENTIS_TOKENS.iconBtnSize,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sideSlotRight: {
    justifyContent: "flex-end",
  },
  placeholder: {
    width: EVENTIS_TOKENS.iconBtnSize,
    height: EVENTIS_TOKENS.iconBtnSize,
  },
  centerTitleWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  centerTitlePill: {
    maxWidth: "100%",
    height: 40,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.20)",
    backgroundColor: Platform.OS === "ios" ? "rgba(18, 19, 28, 0.44)" : "rgba(18, 19, 28, 0.72)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 16,
    overflow: "hidden",
  },
  centerTitle: {
    flexShrink: 1,
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  leftTitleGroup: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minWidth: 0,
  },
  leftTitle: {
    fontSize: 24,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.5,
  },
  titleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  titleBadgeText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.1,
  },
  bottomSlot: {
    marginTop: 12,
  },
  iconBtn: {
    width: EVENTIS_TOKENS.iconBtnSize,
    height: EVENTIS_TOKENS.iconBtnSize,
    borderRadius: EVENTIS_TOKENS.iconBtnSize / 2,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  badge: {
    position: "absolute",
    top: -2,
    right: -2,
    minWidth: 17,
    height: 17,
    borderRadius: 8.5,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
    borderWidth: 1.5,
  },
  badgeText: {
    fontSize: 9,
    fontFamily: "Inter_700Bold",
    lineHeight: 11,
  },
});
