import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { BlurredSheetModal, BlurredSheetSurface } from "@/components/BlurredSheet";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import type { LivePerson } from "@/services/liveState";

export const liveColors = { bg: "#000000", panel: "#1C1C1E", raised: "rgba(255,255,255,0.08)", line: "#2A2A2A", text: "#FFFFFF", muted: "#9E9E9E", blue: "#0A84FF", red: "#FF453A", redButton: "#0A84FF", redSoft: "#93C5FD", redSurface: "rgba(10, 132, 255,0.14)", danger: "#FF453A" };
export function LiveAvatar({ person, size = 44 }: { person: LivePerson; size?: number }) {
  const [failed, setFailed] = useState(false);
  return <View style={{ width: size, height: size, borderRadius: size / 2, overflow: "hidden", backgroundColor: liveColors.raised, alignItems: "center", justifyContent: "center" }}>
    <Text style={{ color: liveColors.blue, fontSize: size * .35, fontWeight: "700" }}>{person.name.slice(0, 1).toUpperCase()}</Text>
    {person.avatar && !failed ? <Image source={{ uri: person.avatar }} onError={() => setFailed(true)} style={{ position: "absolute", width: size, height: size }} /> : null}
  </View>;
}
export function LiveButton({ label, onPress, icon, iconElement, secondary, disabled, danger, compact, tone = "blue" }: {
  label: string; onPress: () => void; icon?: React.ComponentProps<typeof Ionicons>["name"]; iconElement?: React.ReactNode; secondary?: boolean; disabled?: boolean; danger?: boolean; compact?: boolean; tone?: "blue" | "live";
}) {
  const color = secondary ? danger ? liveColors.danger : liveColors.text : danger ? "#FFFFFF" : "#FFFFFF";
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [liveStyles.button, { minHeight: compact ? 40 : 52, paddingHorizontal: compact ? 13 : 20, backgroundColor: secondary ? liveColors.raised : danger ? liveColors.danger : tone === "live" ? liveColors.redButton : liveColors.blue, opacity: disabled ? .4 : pressed ? .72 : 1 }]}>
    {iconElement ?? (icon ? <Ionicons name={icon} size={compact ? 17 : 21} color={color} /> : null)}<Text style={{ color, fontWeight: "700", fontSize: compact ? 13 : 15 }}>{label}</Text>
  </Pressable>;
}
export function LiveIcon({ name, label, onPress }: { name: React.ComponentProps<typeof Ionicons>["name"]; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={liveStyles.icon}><Ionicons name={name} size={23} color={liveColors.text} /></Pressable>;
}
export function LiveOverlayAction({ name, label, caption, onPress, active, disabled, badge }: {
  name: React.ComponentProps<typeof Ionicons>["name"]; label: string; caption?: string;
  onPress: () => void; active?: boolean; disabled?: boolean; badge?: number;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled, selected: !!active }} disabled={disabled} hitSlop={4} onPress={onPress}
    style={({ pressed }) => ({ alignItems: "center", gap: 4, opacity: disabled ? .4 : pressed ? .6 : 1 })}>
    <View style={{ width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: active ? "#0A84FF" : "rgba(8,8,10,0.56)", borderWidth: 1, borderColor: active ? "rgba(10,132,255,0.55)" : "rgba(255,255,255,0.14)" }}>
      <Ionicons name={name} size={22} color={active ? "#FFFFFF" : "#FFF"} />
      {badge ? <View style={{ position: "absolute", top: -3, right: -3, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, backgroundColor: liveColors.red, alignItems: "center", justifyContent: "center" }}><Text style={{ color: "#FFF", fontSize: 10, fontWeight: "700" }}>{badge}</Text></View> : null}
    </View>
    {caption ? <Text style={{ color: "#FFF", fontSize: 10, fontFamily: "Inter_600SemiBold", textShadowColor: "#0009", textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } }}>{caption}</Text> : null}
  </Pressable>;
}
export function LiveSheet({
  title,
  children,
  onClose,
  presentation = "overlay",
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  /**
   * "overlay" (default) renders directly inside the current fullscreen Live Modal
   * so Android never portals sheets behind the Modal Dialog window and iOS never
   * hits nested-Modal touch/dismiss freezes. Use "modal" only outside a Modal.
   */
  presentation?: "overlay" | "modal";
}) {
  const insets = useAppSafeAreaInsets();
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (presentation !== "overlay") return;
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: 190,
      useNativeDriver: Platform.OS !== "web",
    }).start();
  }, [presentation, anim]);

  if (presentation === "modal") {
    return (
      <BlurredSheetModal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: "rgba(0, 0, 0, 0.36)", justifyContent: "flex-end", paddingTop: insets.top + 30 }} behavior="padding" automaticOffset={Platform.OS !== "web"}>
          <Pressable accessibilityLabel="Close panel" accessibilityRole="button" onPress={onClose} style={StyleSheet.absoluteFill} />
          <BlurredSheetSurface style={{ maxHeight: "92%", borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: Math.max(insets.bottom, 20) }}>
            <View style={[liveStyles.row, { justifyContent: "space-between", marginBottom: 14 }]}>
              <Text style={[liveStyles.heading, { flex: 1 }]}>{title}</Text>
              <LiveIcon name="close" label="Close panel" onPress={onClose} />
            </View>
            <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 16 }} showsVerticalScrollIndicator={false}>
              {children}
            </ScrollView>
          </BlurredSheetSurface>
        </KeyboardAvoidingView>
      </BlurredSheetModal>
    );
  }

  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        {
          zIndex: 1000,
          elevation: 1000,
          opacity: anim,
        },
      ]}
    >
      <KeyboardAvoidingView
        style={{
          flex: 1,
          backgroundColor: "rgba(0, 0, 0, 0.44)",
          justifyContent: "flex-end",
          paddingTop: insets.top + 30,
        }}
        behavior="padding"
        automaticOffset={Platform.OS !== "web"}
      >
        <Pressable
          accessibilityLabel="Close panel"
          accessibilityRole="button"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <Animated.View
          style={[
            liveStyles.overlaySheet,
            {
              paddingBottom: Math.max(insets.bottom, 20),
              transform: [
                {
                  translateY: anim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [28, 0],
                  }),
                },
              ],
            },
          ]}
        >
          {Platform.OS === "ios" ? (
            <BlurView
              pointerEvents="none"
              intensity={85}
              tint="systemUltraThinMaterialDark"
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          <View style={liveStyles.overlayHandle} />
          <View style={[liveStyles.row, { justifyContent: "space-between", marginBottom: 14 }]}>
            <Text style={[liveStyles.heading, { flex: 1 }]}>{title}</Text>
            <LiveIcon name="close" label="Close panel" onPress={onClose} />
          </View>
          <ScrollView
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: 16 }}
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Animated.View>
  );
}
export const liveStyles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  button: { borderRadius: 999, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  icon: { width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(255,255,255,0.12)", alignItems: "center", justifyContent: "center" },
  heading: { color: liveColors.text, fontSize: 22, fontFamily: "Inter_700Bold", letterSpacing: -.4 },
  title: { color: liveColors.text, fontSize: 28, fontFamily: "Inter_700Bold", letterSpacing: -.5 },
  body: { color: liveColors.muted, fontSize: 14, lineHeight: 21, fontFamily: "Inter_400Regular" },
  label: { color: liveColors.text, fontSize: 15, fontFamily: "Inter_600SemiBold" },
  eyebrow: { color: liveColors.blue, fontSize: 11, fontWeight: "700", letterSpacing: 1.7 },
  card: { backgroundColor: liveColors.panel, borderWidth: 1, borderColor: liveColors.line, borderRadius: 22, padding: 18, gap: 12 },
  input: { color: liveColors.text, backgroundColor: liveColors.raised, borderRadius: 16, padding: 15, fontSize: 16, minHeight: 52 },
  error: { color: liveColors.danger, fontSize: 14, lineHeight: 20 },
  pill: { color: liveColors.blue, backgroundColor: "rgba(10, 132, 255, 0.16)", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, overflow: "hidden", fontSize: 11, fontWeight: "700" },
  livePill: { color: "#FFFFFF", backgroundColor: liveColors.red },
  overlaySheet: {
    maxHeight: "92%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 20,
    paddingTop: 12,
    overflow: "hidden",
    backgroundColor: Platform.OS === "ios" ? "rgba(18, 18, 22, 0.62)" : "rgba(22, 22, 26, 0.96)",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  overlayHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 12,
    backgroundColor: "rgba(255, 255, 255, 0.24)",
  },
});
