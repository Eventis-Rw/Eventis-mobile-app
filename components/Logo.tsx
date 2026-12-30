import React from "react";
import { Image, type ImageStyle, type StyleProp } from "react-native";

const whiteLogo = require("../assets/images/logo-white.png");

export interface LogoProps {
  style?: StyleProp<ImageStyle>;
  variant?: "auto" | "white" | "primary" | "vibrant" | "official";
}

export function Logo({ style, variant = "auto" }: LogoProps) {
  const tintColor = variant === "white" ? "#FFFFFF" : "#0A84FF";

  return (
    <Image
      source={whiteLogo}
      style={[style, { tintColor }]}
      resizeMode="contain"
      accessibilityLabel="Eventis logo"
    />
  );
}
