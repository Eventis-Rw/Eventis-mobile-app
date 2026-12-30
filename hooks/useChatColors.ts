import { useColors } from "@/hooks/useColors";
import { useChatAppearance } from "@/utils/chatThemes";

/**
 * Dynamic Eventis chat palette that follows the user's selected chat theme
 * (defaulting to OLED Dark + Eventis Blue #0A84FF & Crisp White #FFFFFF).
 */
export function useChatColors() {
  const base = useColors();
  const { theme } = useChatAppearance();
  const isDark = !theme.isLight;
  return {
    ...base,
    isDark,
    wallpaper: theme.wallpaperBase,
    outgoing: theme.outgoingGradient[0],
    outgoingBorder: theme.outgoingBorder,
    outgoingText: theme.outgoingText,
    outgoingMeta: theme.outgoingMeta,
    outgoingReceipt: theme.outgoingReceipt,
    incoming: theme.incomingGradient[0],
    incomingBorder: theme.incomingBorder,
    incomingText: theme.incomingText,
    incomingMeta: theme.incomingMeta,
    receipt: theme.isLight ? theme.accent : "#0A84FF",
    datePillBg: theme.datePillBg,
    datePillText: theme.datePillText,
    encryptionBg: isDark ? "rgba(28, 28, 30, 0.76)" : "rgba(15, 23, 42, 0.06)",
    encryptionText: isDark ? "rgba(232, 241, 255, 0.88)" : "rgba(15, 23, 42, 0.78)",
    encryptionIcon: theme.accent,
    highlight: isDark ? "rgba(10, 132, 255, 0.32)" : "rgba(10, 132, 255, 0.18)",
  };
}

/**
 * Midnight Obsidian + Vivid Rose chat palette for FindLove matching the locked
 * /love design system:
 * - Deep obsidian canvas (#07070B) with subtle atmospheric top wash
 * - Matte charcoal-slate outgoing bubbles (#1B1D26) and darker incoming bubbles (#121319)
 * - Vivid Rose (#FF1F6B) send button, read receipts, and active accents
 */
export function useFindLoveChatColors() {
  const base = useColors();
  const primary = "#FF1F6B";
  return {
    ...base,
    primary,
    isDark: true,
    outgoingIsDark: true,
    wallpaper: "#07070B",
    outgoing: "#1B1D26",
    outgoingBorder: "rgba(255, 255, 255, 0.11)",
    outgoingText: "#FFFFFF",
    outgoingMeta: "rgba(255, 255, 255, 0.56)",
    outgoingReceipt: "#FF4D88",
    incoming: "#121319",
    incomingBorder: "rgba(255, 255, 255, 0.07)",
    incomingText: "#F3F4F6",
    incomingMeta: "#8C93A3",
    receipt: "#FF4D88",
    datePillBg: "rgba(22, 23, 30, 0.90)",
    datePillText: "#9CA3B2",
    encryptionBg: "rgba(255, 255, 255, 0.05)",
    encryptionText: "#9CA3B2",
    encryptionIcon: primary,
    highlight: "rgba(255, 31, 107, 0.26)",
  };
}
