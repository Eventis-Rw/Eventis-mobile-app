import AsyncStorage from "@react-native-async-storage/async-storage";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  FlatList,
  Image,
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { ONBOARDING_COMPLETE_KEY } from "@/constants/onboarding";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";

interface SlideData {
  id: string;
  title: string;
  description: string;
  image: any;
  primaryLabel: string;
  isFinal?: boolean;
}

const SLIDES: SlideData[] = [
  {
    id: "slide-1",
    title: "Events at Your\nFingertips",
    description:
      "Discover concerts, nightlife, and standout experiences happening in your city.",
    image: require("../assets/images/onboarding-slide-1.jpg"),
    primaryLabel: "Next",
  },
  {
    id: "slide-2",
    title: "Chat & Plan\nTogether",
    description:
      "Message friends directly, share events, and coordinate your plans in real time.",
    image: require("../assets/images/onboarding-slide-2.jpg"),
    primaryLabel: "Next",
  },
  {
    id: "slide-3",
    title: "Connect with Like-\nminded People",
    description:
      "Meet new friends, watch live stories, and share every experience together.",
    image: require("../assets/images/onboarding-slide-3.jpg"),
    primaryLabel: "Get Started",
    isFinal: true,
  },
];

export default function OnboardingScreen() {
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const [{ width, height }, setViewport] = useState({ width: 0, height: 0 });
  const [activeIndex, setActiveIndex] = useState(0);
  const pageIndex = useRef(0);
  const flatListRef = useRef<FlatList<SlideData>>(null);
  const finishing = useRef(false);

  const measureViewport = useCallback((event: LayoutChangeEvent) => {
    const { width: w, height: h } = event.nativeEvent.layout;
    setViewport((previous) =>
      previous.width === w && previous.height === h
        ? previous
        : { width: w, height: h },
    );
  }, []);

  useEffect(() => {
    if (width > 0) {
      flatListRef.current?.scrollToOffset({
        offset: pageIndex.current * width,
        animated: false,
      });
    }
  }, [width]);

  const completeAndGo = useCallback(async () => {
    if (finishing.current) return;
    finishing.current = true;
    try {
      await AsyncStorage.setItem(ONBOARDING_COMPLETE_KEY, "true");
      router.replace("/(tabs)" as any);
    } catch {
      finishing.current = false;
    }
  }, [router]);

  const handlePrimaryPress = useCallback(
    (index: number) => {
      if (index < SLIDES.length - 1) {
        const nextIndex = index + 1;
        flatListRef.current?.scrollToIndex({
          index: nextIndex,
          animated: true,
        });
        pageIndex.current = nextIndex;
        setActiveIndex(nextIndex);
      } else {
        void completeAndGo();
      }
    },
    [completeAndGo],
  );

  const onMomentumScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (width <= 0) return;
      const slideIndex = Math.round(event.nativeEvent.contentOffset.x / width);
      if (slideIndex >= 0 && slideIndex < SLIDES.length) {
        pageIndex.current = slideIndex;
        setActiveIndex(slideIndex);
      }
    },
    [width],
  );

  return (
    <View style={styles.root} onLayout={measureViewport}>
      <StatusBar style="light" />
      {width > 0 && height > 0 ? (
        <FlatList
          ref={flatListRef}
          data={SLIDES}
          keyExtractor={(item) => item.id}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          bounces={false}
          onMomentumScrollEnd={onMomentumScrollEnd}
          getItemLayout={(_, index) => ({
            length: width,
            offset: width * index,
            index,
          })}
          renderItem={({ item, index }) => (
            <View style={[styles.slide, { width, height }]}>
              {/* Full-bleed Editorial Photography */}
              <Image
                source={item.image}
                style={{ position: "absolute", width, height }}
                resizeMode="cover"
              />

              {/* Smooth Velvet Obsidian Scrim matching Eventis #08080A */}
              <LinearGradient
                colors={[
                  "rgba(8, 8, 10, 0.24)",
                  "rgba(8, 8, 10, 0.04)",
                  "rgba(8, 8, 10, 0.72)",
                  "#08080A",
                  "#08080A",
                ]}
                locations={[0, 0.34, 0.56, 0.68, 1]}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />

              {/* Top-right Skip button on slides 1 & 2 */}
              {!item.isFinal ? (
                <Pressable
                  onPress={() => void completeAndGo()}
                  accessibilityRole="button"
                  accessibilityLabel="Skip onboarding"
                  hitSlop={12}
                  style={({ pressed }) => [
                    styles.skipBtn,
                    {
                      top: insets.top + 12,
                      opacity: pressed ? 0.72 : 1,
                    },
                  ]}
                >
                  <Text style={styles.skipBtnText}>Skip</Text>
                </Pressable>
              ) : null}

              {/* Bottom Editorial Typography, Dots & Single Primary Pill CTA */}
              <View
                style={[
                  styles.bottomDock,
                  { paddingBottom: Math.max(insets.bottom, 16) + 18 },
                ]}
              >
                <View style={styles.copyBlock}>
                  <Text style={styles.heading}>{item.title}</Text>
                  <Text style={styles.description}>{item.description}</Text>
                </View>

                <View style={styles.dotsRow}>
                  {SLIDES.map((slide, dotIdx) => {
                    const isCurrent = dotIdx === activeIndex;
                    return (
                      <View
                        key={slide.id}
                        style={[
                          styles.dot,
                          isCurrent ? styles.activeDot : styles.inactiveDot,
                        ]}
                      />
                    );
                  })}
                </View>

                <Pressable
                  onPress={() => handlePrimaryPress(index)}
                  accessibilityRole="button"
                  accessibilityLabel={item.primaryLabel}
                  style={({ pressed }) => [
                    styles.primaryPill,
                    {
                      opacity: pressed ? 0.88 : 1,
                      transform: [{ scale: pressed ? 0.985 : 1 }],
                    },
                  ]}
                >
                  <Text style={styles.primaryPillText}>
                    {item.primaryLabel}
                  </Text>
                </Pressable>
              </View>
            </View>
          )}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#08080A",
  },
  slide: {
    overflow: "hidden",
    justifyContent: "flex-end",
  },
  bottomDock: {
    paddingHorizontal: 24,
    gap: 20,
    width: "100%",
  },
  copyBlock: {
    gap: 8,
  },
  heading: {
    fontSize: 31,
    lineHeight: 37,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.65,
    color: "#F5C754",
  },
  description: {
    fontSize: 13.5,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
    color: "rgba(255, 255, 255, 0.76)",
    maxWidth: 320,
  },
  dotsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    marginTop: 2,
    marginBottom: 2,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  activeDot: {
    backgroundColor: "#FFFFFF",
  },
  inactiveDot: {
    backgroundColor: "rgba(255, 255, 255, 0.28)",
  },
  skipBtn: {
    position: "absolute",
    right: 20,
    zIndex: 10,
    paddingVertical: 7,
    paddingHorizontal: 15,
    borderRadius: 999,
    backgroundColor: "rgba(8, 8, 10, 0.48)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
  },
  skipBtnText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.1,
  },
  primaryPill: {
    width: "100%",
    height: 54,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#F5B82E",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 14,
    elevation: 5,
  },
  primaryPillText: {
    color: "#141108",
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.1,
  },
});
