import React, { type ComponentRef, useEffect, useRef } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View, type LayoutRectangle } from "react-native";

export interface ProfileTabItem<K extends string = string> {
  key: K;
  label: string;
}

interface ProfileTabBarProps<K extends string> {
  tabs: ProfileTabItem<K>[];
  active: K;
  onChange: (tab: K) => void;
}

/** Sleek Eventis underline tab bar; evenly distributes 2–3 tabs and scrolls smoothly for more. */
export function ProfileTabBar<K extends string>({ tabs, active, onChange }: ProfileTabBarProps<K>) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const layouts = useRef<Partial<Record<string, LayoutRectangle>>>({});

  useEffect(() => {
    const layout = layouts.current[active];
    if (layout) scrollRef.current?.scrollTo({ x: Math.max(0, layout.x - 16), animated: true });
  }, [active]);

  const stretch = tabs.length <= 3;

  return (
    <View style={styles.bar}>
      {stretch ? (
        <View style={styles.stretchRow} accessibilityRole="tablist">
          {tabs.map((tab) => {
            const selected = tab.key === active;
            return (
              <Pressable
                key={tab.key}
                onPress={() => onChange(tab.key)}
                style={({ pressed }) => [styles.stretchTab, { opacity: pressed ? 0.78 : 1 }]}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={tab.label}
              >
                <Text
                  style={[
                    styles.label,
                    selected ? styles.labelActive : styles.labelInactive,
                  ]}
                  numberOfLines={1}
                >
                  {tab.label}
                </Text>
                {selected ? <View style={styles.activeIndicator} /> : null}
              </Pressable>
            );
          })}
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.scrollRow}
          accessibilityRole="tablist"
        >
          {tabs.map((tab) => {
            const selected = tab.key === active;
            return (
              <Pressable
                key={tab.key}
                onPress={() => onChange(tab.key)}
                onLayout={(e) => {
                  layouts.current[tab.key] = e.nativeEvent.layout;
                }}
                style={({ pressed }) => [styles.scrollTab, { opacity: pressed ? 0.78 : 1 }]}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={tab.label}
              >
                <Text
                  style={[
                    styles.label,
                    selected ? styles.labelActive : styles.labelInactive,
                  ]}
                  numberOfLines={1}
                >
                  {tab.label}
                </Text>
                {selected ? <View style={styles.activeIndicator} /> : null}
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    marginHorizontal: -16,
    backgroundColor: "#0A0A0D",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.08)",
  },
  stretchRow: {
    flexDirection: "row",
    paddingHorizontal: 16,
  },
  stretchTab: {
    flex: 1,
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    paddingHorizontal: 6,
  },
  scrollRow: {
    paddingHorizontal: 16,
    gap: 22,
  },
  scrollTab: {
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    paddingHorizontal: 4,
  },
  label: {
    fontSize: 14,
    letterSpacing: 0.1,
  },
  labelActive: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
  },
  labelInactive: {
    color: "rgba(255, 255, 255, 0.5)",
    fontFamily: "Inter_500Medium",
  },
  activeIndicator: {
    position: "absolute",
    bottom: 0,
    left: 8,
    right: 8,
    height: 2.5,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
});
