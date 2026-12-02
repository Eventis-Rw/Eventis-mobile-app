import { useColors } from "@/hooks/useColors";
import { useTheme } from "@/context/ThemeContext";

/**
 * Eventis-branded chat palette with crisp WhatsApp-style contrast across Light & Dark themes:
 * - Light: Eventis cool canvas (#F0F4FA), crisp white incoming bubbles, Eventis brand blue (#0284C7) outgoing bubbles
 * - Dark: Eventis pure OLED black (#000000), neutral charcoal incoming bubbles (#18181B), deep Eventis blue (#0369A1) outgoing bubbles
 */
export function useChatColors() {
  const base = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  return {
    ...base,
    isDark,
    wallpaper: base.background,
    outgoing: isDark ? "#0369A1" : base.primary,
    outgoingText: "#FFFFFF",
    outgoingMeta: isDark ? "rgba(255,255,255,0.74)" : "rgba(255,255,255,0.82)",
    outgoingReceipt: isDark ? "#7DD3FC" : "#E0F2FE",
    incoming: isDark ? "#18181B" : "#FFFFFF",
    incomingText: base.foreground,
    incomingMeta: base.mutedForeground,
    receipt: base.primary,
    datePillBg: isDark ? "rgba(24, 24, 27, 0.94)" : "rgba(255, 255, 255, 0.94)",
    datePillText: base.mutedForeground,
    encryptionBg: isDark ? "rgba(0, 163, 255, 0.10)" : "#E0F2FE",
    encryptionText: isDark ? "#D4D4D8" : "#0C4A6E",
    encryptionIcon: base.primary,
    highlight: isDark ? "#27272A" : "#DBEAFE",
  };
}

/**
 * Clean FindLove-branded chat palette matching constants/colors.ts `lovePalette`
 * (#DB2777 light / #F0599A dark) without loud or oversaturated surfaces:
 * - Light: Clean neutral canvas (#F8F7F9), crisp white incoming bubbles, soft pastel pink (#FCE7F3) outgoing bubbles with dark ink
 * - Dark: Pure OLED black (#000000), charcoal incoming bubbles (#18181B), muted deep plum-pink (#4A1D38) outgoing bubbles with white text
 */
export function useFindLoveChatColors() {
  const base = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const primary = isDark ? "#F0599A" : "#DB2777";
  return {
    ...base,
    primary,
    isDark,
    outgoingIsDark: isDark,
    wallpaper: isDark ? "#000000" : "#F8F7F9",
    outgoing: isDark ? "#4A1D38" : "#FCE7F3",
    outgoingText: isDark ? "#FFFFFF" : "#18181B",
    outgoingMeta: isDark ? "rgba(255,255,255,0.68)" : "#71717A",
    outgoingReceipt: isDark ? "#F472B6" : "#DB2777",
    incoming: isDark ? "#18181B" : "#FFFFFF",
    incomingText: base.foreground,
    incomingMeta: base.mutedForeground,
    receipt: primary,
    datePillBg: isDark ? "rgba(24, 24, 27, 0.94)" : "rgba(255, 255, 255, 0.96)",
    datePillText: base.mutedForeground,
    encryptionBg: isDark ? "rgba(255, 255, 255, 0.06)" : "rgba(255, 255, 255, 0.92)",
    encryptionText: base.mutedForeground,
    encryptionIcon: primary,
    highlight: isDark ? "#27272A" : "#FBCFE8",
  };
}
