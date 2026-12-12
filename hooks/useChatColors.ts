import { useColors } from "@/hooks/useColors";
import { useTheme } from "@/context/ThemeContext";
import { EVENTIS_CHAT_THEME } from "@/utils/chatThemes";

/**
 * Single unified Eventis blurred-glass chat palette applied across all Eventis chats.
 */
export function useChatColors() {
  const base = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  return {
    ...base,
    isDark,
    wallpaper: EVENTIS_CHAT_THEME.wallpaperBase,
    outgoing: EVENTIS_CHAT_THEME.outgoingGradient[0],
    outgoingBorder: EVENTIS_CHAT_THEME.outgoingBorder,
    outgoingText: EVENTIS_CHAT_THEME.outgoingText,
    outgoingMeta: EVENTIS_CHAT_THEME.outgoingMeta,
    outgoingReceipt: EVENTIS_CHAT_THEME.outgoingReceipt,
    incoming: EVENTIS_CHAT_THEME.incomingGradient[0],
    incomingBorder: EVENTIS_CHAT_THEME.incomingBorder,
    incomingText: EVENTIS_CHAT_THEME.incomingText,
    incomingMeta: EVENTIS_CHAT_THEME.incomingMeta,
    receipt: EVENTIS_CHAT_THEME.outgoingReceipt,
    datePillBg: EVENTIS_CHAT_THEME.datePillBg,
    datePillText: EVENTIS_CHAT_THEME.datePillText,
    encryptionBg: "rgba(22, 24, 30, 0.62)",
    encryptionText: "rgba(229, 217, 182, 0.88)",
    encryptionIcon: EVENTIS_CHAT_THEME.accent,
    highlight: "rgba(92, 70, 24, 0.86)",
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
