import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";

interface SkeletonProps {
  width?: number | string;
  height?: number | string;
  borderRadius?: number;
  style?: object;
}

export function Skeleton({
  width = "100%",
  height = 16,
  borderRadius = 10,
  style,
}: SkeletonProps) {
  const opacity = useSharedValue(0.32);

  useEffect(() => {
    opacity.value = withRepeat(
      withSequence(
        withTiming(0.68, { duration: 850, easing: Easing.inOut(Easing.sin) }),
        withTiming(0.32, { duration: 850, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      false
    );
  }, [opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return (
    <Animated.View
      style={[
        {
          width: width as number,
          height: height as number,
          borderRadius,
          backgroundColor: "rgba(255, 255, 255, 0.08)",
        },
        animatedStyle,
        style,
      ]}
    />
  );
}

// Matches our rounded obsidian EventCard layout cleanly while home feed loads.
export function EventCardSkeleton({ inset = 14 }: { inset?: number }) {
  return (
    <View style={[styles.card, { marginHorizontal: inset }]}>
      <View style={styles.headerRow}>
        <Skeleton width={34} height={34} borderRadius={17} />
        <View style={styles.headerLines}>
          <Skeleton width="42%" height={12} borderRadius={6} />
          <Skeleton width="26%" height={10} borderRadius={5} />
        </View>
      </View>
      <View style={styles.imageSkeleton}>
        <Skeleton height="100%" borderRadius={18} />
      </View>
      <View style={styles.content}>
        <Skeleton width="78%" height={17} borderRadius={8} />
        <Skeleton width="52%" height={12} borderRadius={6} style={styles.gap} />
      </View>
    </View>
  );
}

export function FeaturedCardSkeleton({ width = 120 }: { width?: number }) {
  return <Skeleton width={width} height={148} borderRadius={18} />;
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.07)",
    backgroundColor: "rgba(255, 255, 255, 0.025)",
    padding: 12,
    marginBottom: 14,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 10,
  },
  headerLines: {
    flex: 1,
    gap: 6,
  },
  imageSkeleton: {
    aspectRatio: 1.45,
    borderRadius: 18,
    overflow: "hidden",
  },
  content: {
    paddingTop: 12,
    paddingHorizontal: 2,
  },
  gap: {
    marginTop: 8,
  },
});
