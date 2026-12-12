import { Ionicons } from "@expo/vector-icons";
import React, { useCallback } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

import { useColors } from "@/hooks/useColors";

interface CategoryPillProps {
  category: string;
  isSelected: boolean;
  onPress: (category: string) => void;
}

const CATEGORY_ICONS: Record<
  string,
  { active: keyof typeof Ionicons.glyphMap; inactive: keyof typeof Ionicons.glyphMap }
> = {
  All: { active: "apps", inactive: "apps-outline" },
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
  const colors = useColors();
  const scale = useSharedValue(1);
  const iconSpec = CATEGORY_ICONS[category] ?? {
    active: "sparkles",
    inactive: "sparkles-outline",
  };

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn = useCallback(() => {
    scale.value = withSpring(0.92, { damping: 16, stiffness: 320 });
  }, [scale]);

  const handlePressOut = useCallback(() => {
    scale.value = withSpring(1, { damping: 16, stiffness: 320 });
  }, [scale]);

  const iconColor = isSelected ? colors.primary : "rgba(255, 255, 255, 0.62)";
  const labelColor = isSelected ? colors.primary : "rgba(255, 255, 255, 0.64)";

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      style={[styles.item, animatedStyle]}
      onPress={() => onPress(category)}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
    >
      <Ionicons
        name={isSelected ? iconSpec.active : iconSpec.inactive}
        size={25}
        color={iconColor}
      />
      <Text
        numberOfLines={1}
        style={[
          styles.label,
          {
            color: labelColor,
            fontFamily: isSelected ? "Inter_700Bold" : "Inter_500Medium",
          },
        ]}
      >
        {category}
      </Text>
      <View
        style={[
          styles.activeBar,
          { backgroundColor: isSelected ? colors.primary : "transparent" },
        ]}
      />
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  item: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 58,
    paddingHorizontal: 6,
    paddingTop: 2,
    marginRight: 10,
    gap: 5,
  },
  label: {
    fontSize: 11.5,
    lineHeight: 15,
    letterSpacing: -0.1,
    textAlign: "center",
  },
  activeBar: {
    width: 20,
    height: 2.5,
    borderRadius: 999,
    marginTop: 1,
  },
});
