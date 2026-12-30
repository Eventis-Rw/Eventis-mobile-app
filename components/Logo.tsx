import React from "react";
import { Image, type ImageStyle, type StyleProp } from "react-native";

const whiteLogo = require("../assets/images/logo-white.png");
const primaryLogo = require("../assets/images/logo-primary.png");

export interface LogoProps {
  style?: StyleProp<ImageStyle>;
  variant?: "auto" | "white" | "primary" | "vibrant" | "official";
}

export function Logo({ style, variant = "auto" }: LogoProps) {
  const isWhite = variant === "white";

  return (
    <Image
      source={isWhite ? whiteLogo : primaryLogo}
      style={style}
      resizeMode="contain"
      accessibilityLabel="Eventis logo"
    />
  );
}
