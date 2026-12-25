import { Ionicons } from "@expo/vector-icons";
import { useNavigation, useRouter } from "expo-router";
import React, { createContext, useCallback, useContext } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";

const ExitContext = createContext<() => void>(() => {});

/**
 * Lets any FindLove screen leave FindLove in one step. Mount it in the /love
 * layout, where the navigation object is the root stack's "love" screen, so
 * going back drops the whole FindLove section and returns to Eventis.
 */
export function LoveExitProvider({ children }: { children: React.ReactNode }) {
  const navigation = useNavigation();
  const router = useRouter();
  const exit = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
    else router.replace("/(tabs)");
  }, [navigation, router]);
  return <ExitContext.Provider value={exit}>{children}</ExitContext.Provider>;
}

export function useExitFindLove() {
  return useContext(ExitContext);
}

/**
 * Top bar for FindLove's main screens:
 * - Tab screens (`showExit={false}`): crisp left-aligned editorial title (matches Connect).
 * - Standalone screens (`showExit={true}`): floating frosted Eventis back pill + centered title pill.
 */
export function LoveHeader({ title, right, showExit = true }: { title: string; right?: React.ReactNode; showExit?: boolean }) {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const exit = useExitFindLove();

  if (!showExit) {
    return (
      <View style={[styles.tabBar, { paddingTop: insets.top + 8 }]}>
        <Text style={[styles.tabTitle, { color: colors.foreground }]} numberOfLines={1}>
          {title}
        </Text>
        {right ? <View style={styles.tabRight}>{right}</View> : null}
      </View>
    );
  }

  return (
    <View style={[styles.bar, { paddingTop: insets.top + 8 }]}>
      <Pressable
        onPress={exit}
        hitSlop={8}
        style={({ pressed }) => [
          styles.exit,
          { opacity: pressed ? 0.76 : 1 },
        ]}
        accessibilityRole="button"
        accessibilityLabel="Back to Eventis"
      >
        <Ionicons name="chevron-back" size={17} color="#FFFFFF" />
        <Text style={styles.exitText}>Eventis</Text>
      </Pressable>
      <View style={styles.titlePillHost}>
        <View style={styles.titlePill}>
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
        </View>
      </View>
      <View style={styles.right}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 10,
    gap: 12,
  },
  tabTitle: {
    fontSize: 26,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.6,
  },
  tabRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  bar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 10, gap: 10 },
  exit: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    height: 40,
    paddingLeft: 8,
    paddingRight: 13,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
    backgroundColor: "rgba(18, 19, 28, 0.64)",
  },
  exitText: { color: "#FFFFFF", fontSize: 13, fontFamily: "Inter_600SemiBold" },
  titlePillHost: { flex: 1, minWidth: 0, alignItems: "center" },
  titlePill: {
    maxWidth: "100%",
    height: 40,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.20)",
    backgroundColor: "rgba(18, 19, 28, 0.64)",
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { color: "#FFFFFF", fontSize: 14.5, fontFamily: "Inter_700Bold", letterSpacing: -0.2 },
  // Same width as the exit button so the title stays centred.
  right: { minWidth: 86, alignItems: "flex-end" },
});
