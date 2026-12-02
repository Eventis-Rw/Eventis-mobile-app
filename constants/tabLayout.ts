import { Platform } from "react-native";

/** Shared by the floating rounded tab bar and screens with controls floating above it. */
export function mainTabBarHeight(bottomInset: number) {
  return Platform.OS === "web" ? 84 : 68 + Math.max(bottomInset - 4, 12) + 8;
}
