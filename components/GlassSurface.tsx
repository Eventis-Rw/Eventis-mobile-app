import { BlurView } from "expo-blur";
import React from "react";
import { Platform, StyleSheet, View, type ViewProps } from "react-native";

import { useTheme } from "@/context/ThemeContext";
import { useColors } from "@/hooks/useColors";

type GlassSurfaceProps = ViewProps & {
  children?: React.ReactNode;
  intensity?: number;
};

/** Frosted panel. On web the blur is a CSS backdrop filter; native uses BlurView. */
export function GlassSurface({
  children,
  style,
  intensity = 48,
  ...viewProps
}: GlassSurfaceProps) {
  const colors = useColors();
  const { scheme } = useTheme();
  const webBlur =
    Platform.OS === "web"
      ? ({
          backdropFilter: "blur(22px) saturate(1.4)",
          WebkitBackdropFilter: "blur(22px) saturate(1.4)",
        } as any)
      : null;

  return (
    <View
      {...viewProps}
      style={[
        styles.shell,
        webBlur,
        {
          backgroundColor: "rgba(21, 21, 25, 0.92)",
          borderColor: "rgba(255, 255, 255, 0.09)",
        },
        style,
      ]}
    >
      {Platform.OS !== "web" ? (
        <BlurView
          intensity={intensity}
          tint={scheme === "dark" ? "dark" : "light"}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    borderWidth: 1,
    overflow: "hidden",
  },
});
