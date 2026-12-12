/**
 * Unified Celebrofy-inspired Luxury Obsidian + Amber-Gold palette for Eventis.
 * Locked to one cohesive dark obsidian surface language across all devices so
 * light/dark phone switches never break contrast or visual consistency.
 */
const obsidianGold = {
  text: "#FFFFFF",
  tint: "#F5B82E",
  background: "#08080A",
  foreground: "#FFFFFF",
  card: "rgba(24,24,28,0.92)",
  cardForeground: "#FFFFFF",
  primary: "#F5B82E",
  primaryForeground: "#141108",
  secondary: "rgba(255,255,255,0.08)",
  secondaryForeground: "#E4E4E7",
  muted: "rgba(255,255,255,0.06)",
  mutedForeground: "#9CA3AF",
  accent: "#FDE047",
  accentForeground: "#141108",
  destructive: "#FF5D6C",
  destructiveForeground: "#FFFFFF",
  border: "rgba(255,255,255,0.11)",
  input: "rgba(255,255,255,0.07)",
  surface: "rgba(26,26,30,0.92)",
  glass: "rgba(255,255,255,0.08)",
  overlay: "rgba(0,0,0,0.62)",
  success: "#3DDC97",
  warning: "#F5B82E",
  info: "#F5B82E",
  disabled: "#52525B",
};

const colors = {
  light: { ...obsidianGold },
  dark: { ...obsidianGold },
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

const obsidianNotification = {
  surface: "#16161A",
  border: "#27272B",
  input: "#1F1F24",
  unread: "#241F12",
};

export const notificationPalette = {
  light: { ...obsidianNotification },
  dark: { ...obsidianNotification },
};
