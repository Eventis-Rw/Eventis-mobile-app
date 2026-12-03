import { Ionicons } from "@expo/vector-icons";
import React, { useCallback } from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

import { useTheme } from "@/context/ThemeContext";

interface CategoryPillProps {
  category: string;
  isSelected: boolean;
  onPress: (category: string) => void;
}

const CATEGORY_ICONS: Record<
  string,
  { active: keyof typeof Ionicons.glyphMap; inactive: keyof typeof Ionicons.glyphMap }
> = {
  Music: { active: "musical-notes", inactive: "musical-notes-outline" },
  Sports: { active: "football", inactive: "football-outline" },
  Business: { active: "briefcase", inactive: "briefcase-outline" },
  Food: { active: "restaurant", inactive: "restaurant-outline" },
  Tech: { active: "hardware-chip", inactive: "hardware-chip-outline" },
  Art: { active: "color-palette", inactive: "color-palette-outline" },
  Nightlife: { active: "moon", inactive: "moon-outline" },
  Community: { active: "people", inactive: "people-outline" },
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function CategoryPill({ category, isSelected, onPress }: CategoryPillProps) {
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const scale = useSharedValue(1);
  const iconSpec = CATEGORY_ICONS[category];

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn = useCallback(() => {
    scale.value = withSpring(0.94, { damping: 16, stiffness: 320 });
  }, [scale]);

  const handlePressOut = useCallback(() => {
    scale.value = withSpring(1, { damping: 16, stiffness: 320 });
  }, [scale]);

  const bgColor = isSelected
    ? isDark
      ? "#FFFFFF"
      : "#0A1022"
    : isDark
      ? "rgba(255, 255, 255, 0.08)"
      : "rgba(10, 16, 34, 0.05)";

  const borderColor = isSelected
    ? isDark
      ? "#FFFFFF"
      : "#0A1022"
    : isDark
      ? "rgba(255, 255, 255, 0.12)"
      : "rgba(10, 16, 34, 0.09)";

  const labelColor = isSelected
    ? isDark
      ? "#09090B"
      : "#FFFFFF"
    : isDark
      ? "rgba(255, 255, 255, 0.84)"
      : "#1E293B";

  const iconColor = isSelected
    ? labelColor
    : isDark
      ? "rgba(255, 255, 255, 0.64)"
      : "#475569";

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      style={[
        styles.pill,
        animatedStyle,
        {
          backgroundColor: bgColor,
          borderColor,
        },
      ]}
      onPress={() => onPress(category)}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
    >
      {iconSpec ? (
        <Ionicons
          name={isSelected ? iconSpec.active : iconSpec.inactive}
          size={14}
          color={iconColor}
        />
      ) : null}
      <Text
        numberOfLines={1}
        style={[
          styles.text,
          {
            color: labelColor,
            fontFamily: isSelected ? "Inter_600SemiBold" : "Inter_500Medium",
          },
        ]}
      >
        {category}
      </Text>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    height: 36,
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    marginRight: 8,
  },
  text: {
    fontSize: 13,
    letterSpacing: -0.1,
    lineHeight: 16,
  },
});
