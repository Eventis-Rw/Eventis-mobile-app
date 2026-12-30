/**
 * Unified Dark Blue & White palette for Eventis (Rides-aligned brand test).
 * Locked to dark mode (#000000 / #1C1C1E) with Primary Blue (#0A84FF),
 * Brand Green (#32D74B), Warning Orange (#FF9F0A), and Error Red (#FF453A).
 */
const eventisBlueDark = {
  text: "#FFFFFF",
  tint: "#0A84FF",
  background: "#000000",
  foreground: "#FFFFFF",
  card: "#1C1C1E",
  cardForeground: "#FFFFFF",
  primary: "#0A84FF",
  primaryForeground: "#FFFFFF",
  secondary: "#0C1929",
  secondaryForeground: "#FFFFFF",
  muted: "#1E1E1E",
  mutedForeground: "#9E9E9E",
  accent: "#0A84FF",
  accentForeground: "#FFFFFF",
  destructive: "#FF453A",
  destructiveForeground: "#FFFFFF",
  border: "#2A2A2A",
  input: "#1E1E1E",
  surface: "#1C1C1E",
  glass: "rgba(10, 132, 255, 0.14)",
  overlay: "rgba(0, 0, 0, 0.65)",
  success: "#32D74B",
  warning: "#FF9F0A",
  info: "#0A84FF",
  disabled: "#8E8E93",
};

const colors = {
  light: { ...eventisBlueDark },
  dark: { ...eventisBlueDark },
  radius: 18,
};

/**
 * Unified Midnight Obsidian + Vivid Rose palette applied strictly inside /love.
 * Locked to one cohesive dark obsidian surface language across all devices so
 * phone light/dark toggles never break FindLove's visual identity.
 */
const midnightRose = {
  text: "#FFFFFF",
  foreground: "#FFFFFF",
  cardForeground: "#FFFFFF",
  secondaryForeground: "#E8EAF0",
  mutedForeground: "#9CA3B2",
  primaryForeground: "#FFFFFF",
  accentForeground: "#FFFFFF",
  overlay: "rgba(5, 5, 10, 0.72)",
  success: "#22C55E",
  warning: "#F59E0B",
  destructive: "#FF4D6D",
  destructiveForeground: "#FFFFFF",
  disabled: "#4B5060",
  tint: "#FF1F6B",
  background: "#07070B",
  card: "#14151B",
  surface: "#171820",
  secondary: "rgba(255, 255, 255, 0.07)",
  muted: "rgba(255, 255, 255, 0.05)",
  border: "rgba(255, 255, 255, 0.10)",
  input: "rgba(255, 255, 255, 0.06)",
  glass: "rgba(255, 31, 107, 0.14)",
  primary: "#FF1F6B",
  accent: "#FF5C93",
  info: "#FF1F6B",
};

export const lovePalette = {
  light: { ...midnightRose },
  dark: { ...midnightRose },
};

export default colors;

const blueDarkNotification = {
  surface: "#1C1C1E",
  border: "#2A2A2A",
  input: "#1E1E1E",
  unread: "#0C1929",
};

export const notificationPalette = {
  light: { ...blueDarkNotification },
  dark: { ...blueDarkNotification },
};
