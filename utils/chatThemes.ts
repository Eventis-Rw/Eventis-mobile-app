import AsyncStorage from "@react-native-async-storage/async-storage";
import { File, Paths } from "expo-file-system";
import { useCallback, useEffect, useState } from "react";
import { Platform } from "react-native";

export type ChatThemeGroup = "comfort" | "vibrant";
export type ChatTextSize = "normal" | "large" | "extra_large";
export type WallpaperDimLevel = "light" | "medium" | "dark";

export const WALLPAPER_DIM_OPTIONS: ReadonlyArray<{
  id: WallpaperDimLevel;
  label: string;
  scrimOpacity: number;
}> = [
  { id: "light", label: "Light", scrimOpacity: 0.22 },
  { id: "medium", label: "Balanced", scrimOpacity: 0.46 },
  { id: "dark", label: "Dark", scrimOpacity: 0.68 },
];

export function getWallpaperDimOpacity(dim?: WallpaperDimLevel): number {
  return (
    WALLPAPER_DIM_OPTIONS.find((opt) => opt.id === dim)?.scrimOpacity ?? 0.46
  );
}

export type ChatThemeId =
  | "default"
  | "classic_blue"
  | "soft_light"
  | "calm_night"
  | "obsidian_gold"
  | "midnight_blue"
  | "aurora_violet"
  | "midnight_emerald"
  | "sunset_rose"
  | "champagne_noir";

export interface ChatTheme {
  id: ChatThemeId;
  group: ChatThemeGroup;
  isLight?: boolean;
  name: string;
  tagline: string;
  previewSwatches: readonly [string, string, string];
  wallpaperBase: string;
  wallpaperGradient: readonly [string, string, string];
  orbTopLeft: string;
  orbMiddleRight: string;
  orbBottomLeft: string;
  motifColor: string;
  motifOpacity: number;
  frostVeil: string;
  barTint: string;
  barBorder: string;
  headerFg: string;
  headerMuted: string;
  composerText: string;
  composerPlaceholder: string;
  composerPillBg: string;
  composerPillBorder: string;
  composerPillFocusedBorder: string;
  outgoingGradient: readonly [string, string];
  outgoingTailColor: string;
  outgoingBorder: string;
  outgoingText: string;
  outgoingMeta: string;
  outgoingReceipt: string;
  incomingGradient: readonly [string, string];
  incomingTailColor: string;
  incomingBorder: string;
  incomingText: string;
  incomingMeta: string;
  datePillBg: string;
  datePillBorder: string;
  datePillText: string;
  accent: string;
  iconAccent: string;
  sendInk: string;
}

export const CHAT_TEXT_SIZE_OPTIONS: ReadonlyArray<{
  id: ChatTextSize;
  label: string;
  fontSize: number;
  lineHeight: number;
  previewFontSize: number;
}> = [
  { id: "normal", label: "Normal", fontSize: 15, lineHeight: 21, previewFontSize: 12.5 },
  { id: "large", label: "Large", fontSize: 17.5, lineHeight: 24, previewFontSize: 14.5 },
  { id: "extra_large", label: "XL", fontSize: 20, lineHeight: 27, previewFontSize: 16.5 },
];

export function getChatTextMetrics(size: ChatTextSize) {
  return (
    CHAT_TEXT_SIZE_OPTIONS.find((opt) => opt.id === size) ??
    CHAT_TEXT_SIZE_OPTIONS[0]
  );
}

export const CHAT_THEMES: readonly ChatTheme[] = [
  /* ===================== EYE COMFORT (CALM & LOW-GLARE) ===================== */
  {
    id: "default",
    group: "comfort",
    name: "Default",
    tagline: "Calm matte dark · easy on the eyes",
    previewSwatches: ["#101114", "#1E2530", "#38BDF8"],
    wallpaperBase: "#101114",
    wallpaperGradient: ["#101114", "#121317", "#0E0F12"],
    orbTopLeft: "rgba(56, 189, 248, 0.03)",
    orbMiddleRight: "rgba(148, 163, 184, 0.02)",
    orbBottomLeft: "rgba(56, 189, 248, 0.02)",
    motifColor: "#E2E8F0",
    motifOpacity: 0.028,
    frostVeil: "rgba(16, 17, 20, 0.20)",
    barTint: "rgba(16, 17, 20, 0.72)",
    barBorder: "rgba(255, 255, 255, 0.07)",
    headerFg: "#F3F5F8",
    headerMuted: "rgba(203, 213, 225, 0.68)",
    composerText: "#F3F5F8",
    composerPlaceholder: "rgba(203, 213, 225, 0.45)",
    composerPillBg: "rgba(255, 255, 255, 0.07)",
    composerPillBorder: "rgba(255, 255, 255, 0.10)",
    composerPillFocusedBorder: "rgba(56, 189, 248, 0.50)",
    outgoingGradient: ["#1E2530", "#1A202A"],
    outgoingTailColor: "#1A202A",
    outgoingBorder: "rgba(56, 189, 248, 0.24)",
    outgoingText: "#F3F5F8",
    outgoingMeta: "rgba(203, 213, 225, 0.56)",
    outgoingReceipt: "#38BDF8",
    incomingGradient: ["#1B1C20", "#18191D"],
    incomingTailColor: "#18191D",
    incomingBorder: "rgba(255, 255, 255, 0.07)",
    incomingText: "#ECEFF4",
    incomingMeta: "rgba(186, 194, 207, 0.52)",
    datePillBg: "rgba(26, 28, 33, 0.86)",
    datePillBorder: "rgba(255, 255, 255, 0.07)",
    datePillText: "rgba(203, 213, 225, 0.72)",
    accent: "#38BDF8",
    iconAccent: "#CBD5E1",
    sendInk: "#07131D",
  },
  {
    id: "classic_blue",
    group: "comfort",
    name: "Classic Blue",
    tagline: "Pure OLED black & ocean blue",
    previewSwatches: ["#000000", "#0A73B5", "#18A0FB"],
    wallpaperBase: "#000000",
    wallpaperGradient: ["#000000", "#040608", "#000000"],
    orbTopLeft: "rgba(24, 160, 251, 0.04)",
    orbMiddleRight: "rgba(10, 115, 181, 0.03)",
    orbBottomLeft: "rgba(24, 160, 251, 0.03)",
    motifColor: "#E0F2FE",
    motifOpacity: 0.025,
    frostVeil: "rgba(0, 0, 0, 0.18)",
    barTint: "rgba(6, 7, 10, 0.90)",
    barBorder: "rgba(255, 255, 255, 0.08)",
    headerFg: "#FFFFFF",
    headerMuted: "rgba(203, 213, 225, 0.68)",
    composerText: "#FFFFFF",
    composerPlaceholder: "rgba(203, 213, 225, 0.46)",
    composerPillBg: "rgba(255, 255, 255, 0.07)",
    composerPillBorder: "rgba(255, 255, 255, 0.11)",
    composerPillFocusedBorder: "rgba(24, 160, 251, 0.56)",
    outgoingGradient: ["#0B77B8", "#07639C"],
    outgoingTailColor: "#07639C",
    outgoingBorder: "rgba(56, 189, 248, 0.24)",
    outgoingText: "#FFFFFF",
    outgoingMeta: "rgba(224, 242, 254, 0.78)",
    outgoingReceipt: "#BAE6FD",
    incomingGradient: ["#1B1E24", "#16191F"],
    incomingTailColor: "#16191F",
    incomingBorder: "rgba(255, 255, 255, 0.08)",
    incomingText: "#F8FAFC",
    incomingMeta: "rgba(203, 213, 225, 0.56)",
    datePillBg: "rgba(20, 22, 28, 0.88)",
    datePillBorder: "rgba(255, 255, 255, 0.08)",
    datePillText: "rgba(226, 232, 240, 0.78)",
    accent: "#18A0FB",
    iconAccent: "#18A0FB",
    sendInk: "#FFFFFF",
  },
  {
    id: "soft_light",
    group: "comfort",
    isLight: true,
    name: "Soft Light",
    tagline: "High-contrast soft paper daylight",
    previewSwatches: ["#EFF2F6", "#1D4E89", "#2563EB"],
    wallpaperBase: "#EFF2F6",
    wallpaperGradient: ["#F3F5F8", "#ECEFF4", "#E8ECF2"],
    orbTopLeft: "rgba(37, 99, 235, 0.03)",
    orbMiddleRight: "rgba(100, 116, 139, 0.03)",
    orbBottomLeft: "rgba(14, 116, 144, 0.02)",
    motifColor: "#334155",
    motifOpacity: 0.045,
    frostVeil: "rgba(241, 244, 248, 0.22)",
    barTint: "rgba(244, 246, 250, 0.82)",
    barBorder: "rgba(15, 23, 42, 0.09)",
    headerFg: "#0F172A",
    headerMuted: "#475569",
    composerText: "#0F172A",
    composerPlaceholder: "#64748B",
    composerPillBg: "rgba(255, 255, 255, 0.92)",
    composerPillBorder: "rgba(15, 23, 42, 0.12)",
    composerPillFocusedBorder: "rgba(37, 99, 235, 0.55)",
    outgoingGradient: ["#1D4E89", "#173F70"],
    outgoingTailColor: "#173F70",
    outgoingBorder: "rgba(29, 78, 137, 0.20)",
    outgoingText: "#FFFFFF",
    outgoingMeta: "rgba(226, 238, 255, 0.78)",
    outgoingReceipt: "#93C5FD",
    incomingGradient: ["#FFFFFF", "#F8FAFC"],
    incomingTailColor: "#F8FAFC",
    incomingBorder: "rgba(15, 23, 42, 0.09)",
    incomingText: "#111827",
    incomingMeta: "#64748B",
    datePillBg: "rgba(255, 255, 255, 0.88)",
    datePillBorder: "rgba(15, 23, 42, 0.08)",
    datePillText: "#334155",
    accent: "#1D4E89",
    iconAccent: "#334155",
    sendInk: "#FFFFFF",
  },
  {
    id: "calm_night",
    group: "comfort",
    name: "Calm Night",
    tagline: "Soft matte ash & sage contrast",
    previewSwatches: ["#131516", "#233634", "#5EEAD4"],
    wallpaperBase: "#131516",
    wallpaperGradient: ["#141617", "#171A1B", "#111314"],
    orbTopLeft: "rgba(94, 234, 212, 0.03)",
    orbMiddleRight: "rgba(148, 163, 184, 0.02)",
    orbBottomLeft: "rgba(45, 212, 191, 0.02)",
    motifColor: "#CBD5E1",
    motifOpacity: 0.028,
    frostVeil: "rgba(19, 21, 22, 0.22)",
    barTint: "rgba(19, 21, 22, 0.74)",
    barBorder: "rgba(255, 255, 255, 0.07)",
    headerFg: "#EEF2F3",
    headerMuted: "rgba(203, 213, 216, 0.65)",
    composerText: "#EEF2F3",
    composerPlaceholder: "rgba(203, 213, 216, 0.45)",
    composerPillBg: "rgba(255, 255, 255, 0.07)",
    composerPillBorder: "rgba(255, 255, 255, 0.10)",
    composerPillFocusedBorder: "rgba(94, 234, 212, 0.45)",
    outgoingGradient: ["#233836", "#1C2E2C"],
    outgoingTailColor: "#1C2E2C",
    outgoingBorder: "rgba(94, 234, 212, 0.20)",
    outgoingText: "#F1F5F5",
    outgoingMeta: "rgba(204, 235, 232, 0.60)",
    outgoingReceipt: "#5EEAD4",
    incomingGradient: ["#1E2123", "#1A1D1F"],
    incomingTailColor: "#1A1D1F",
    incomingBorder: "rgba(255, 255, 255, 0.07)",
    incomingText: "#E6ECEE",
    incomingMeta: "rgba(186, 198, 202, 0.54)",
    datePillBg: "rgba(28, 31, 33, 0.86)",
    datePillBorder: "rgba(255, 255, 255, 0.07)",
    datePillText: "rgba(209, 219, 222, 0.75)",
    accent: "#5EEAD4",
    iconAccent: "#CBD5E1",
    sendInk: "#071E1C",
  },

  /* ===================== VIBRANT GRADIENTS (GEN-Z / EXPRESSIVE) ===================== */
  {
    id: "obsidian_gold",
    group: "vibrant",
    name: "Obsidian Gold",
    tagline: "Signature Eventis amber glow",
    previewSwatches: ["#08090D", "#5E4314", "#F5B82E"],
    wallpaperBase: "#07080B",
    wallpaperGradient: ["#08090D", "#0E1016", "#06070A"],
    orbTopLeft: "rgba(245, 184, 46, 0.15)",
    orbMiddleRight: "rgba(96, 125, 189, 0.10)",
    orbBottomLeft: "rgba(217, 119, 6, 0.11)",
    motifColor: "#FFFFFF",
    motifOpacity: 0.045,
    frostVeil: "rgba(8, 9, 13, 0.34)",
    barTint: "rgba(10, 11, 16, 0.22)",
    barBorder: "rgba(255, 255, 255, 0.08)",
    headerFg: "#FFFFFF",
    headerMuted: "rgba(226, 232, 240, 0.66)",
    composerText: "#FFFFFF",
    composerPlaceholder: "rgba(226, 232, 240, 0.45)",
    composerPillBg: "rgba(255, 255, 255, 0.10)",
    composerPillBorder: "rgba(255, 255, 255, 0.16)",
    composerPillFocusedBorder: "rgba(245, 184, 46, 0.48)",
    outgoingGradient: ["rgba(86, 62, 20, 0.90)", "rgba(54, 39, 13, 0.95)"],
    outgoingTailColor: "rgba(56, 40, 14, 0.95)",
    outgoingBorder: "rgba(245, 184, 46, 0.28)",
    outgoingText: "#FFFFFF",
    outgoingMeta: "rgba(255, 244, 214, 0.68)",
    outgoingReceipt: "#F5B82E",
    incomingGradient: ["rgba(38, 40, 48, 0.84)", "rgba(28, 30, 38, 0.90)"],
    incomingTailColor: "rgba(30, 32, 40, 0.90)",
    incomingBorder: "rgba(255, 255, 255, 0.10)",
    incomingText: "#F8FAFC",
    incomingMeta: "rgba(226, 232, 240, 0.58)",
    datePillBg: "rgba(22, 24, 30, 0.66)",
    datePillBorder: "rgba(255, 255, 255, 0.12)",
    datePillText: "rgba(241, 245, 249, 0.82)",
    accent: "#F5B82E",
    iconAccent: "#F5B82E",
    sendInk: "#141108",
  },
  {
    id: "midnight_blue",
    group: "vibrant",
    name: "Midnight Blue",
    tagline: "Sapphire & electric cobalt glow",
    previewSwatches: ["#070A12", "#1D4ED8", "#60A5FA"],
    wallpaperBase: "#060911",
    wallpaperGradient: ["#070B16", "#0D1A34", "#05070E"],
    orbTopLeft: "rgba(59, 130, 246, 0.22)",
    orbMiddleRight: "rgba(37, 99, 235, 0.16)",
    orbBottomLeft: "rgba(14, 165, 233, 0.14)",
    motifColor: "#DBEAFE",
    motifOpacity: 0.048,
    frostVeil: "rgba(6, 9, 17, 0.32)",
    barTint: "rgba(8, 12, 22, 0.26)",
    barBorder: "rgba(147, 197, 253, 0.14)",
    headerFg: "#FFFFFF",
    headerMuted: "rgba(219, 234, 254, 0.68)",
    composerText: "#FFFFFF",
    composerPlaceholder: "rgba(219, 234, 254, 0.46)",
    composerPillBg: "rgba(255, 255, 255, 0.09)",
    composerPillBorder: "rgba(147, 197, 253, 0.18)",
    composerPillFocusedBorder: "rgba(96, 165, 250, 0.55)",
    outgoingGradient: ["#1D4ED8", "#1E3A8A"],
    outgoingTailColor: "#1E3A8A",
    outgoingBorder: "rgba(147, 197, 253, 0.28)",
    outgoingText: "#FFFFFF",
    outgoingMeta: "rgba(219, 234, 254, 0.76)",
    outgoingReceipt: "#93C5FD",
    incomingGradient: ["rgba(28, 36, 54, 0.88)", "rgba(20, 26, 40, 0.94)"],
    incomingTailColor: "rgba(21, 27, 42, 0.94)",
    incomingBorder: "rgba(147, 197, 253, 0.12)",
    incomingText: "#F8FAFC",
    incomingMeta: "rgba(219, 234, 254, 0.58)",
    datePillBg: "rgba(15, 22, 38, 0.74)",
    datePillBorder: "rgba(147, 197, 253, 0.16)",
    datePillText: "rgba(239, 246, 255, 0.86)",
    accent: "#60A5FA",
    iconAccent: "#60A5FA",
    sendInk: "#071326",
  },
  {
    id: "aurora_violet",
    group: "vibrant",
    name: "Aurora Violet",
    tagline: "Electric indigo to magenta gradient",
    previewSwatches: ["#0B0716", "#7C3AED", "#EC4899"],
    wallpaperBase: "#090612",
    wallpaperGradient: ["#0E0820", "#190D2E", "#080510"],
    orbTopLeft: "rgba(139, 92, 246, 0.24)",
    orbMiddleRight: "rgba(236, 72, 153, 0.18)",
    orbBottomLeft: "rgba(99, 102, 241, 0.16)",
    motifColor: "#F5D0FE",
    motifOpacity: 0.048,
    frostVeil: "rgba(10, 6, 18, 0.30)",
    barTint: "rgba(14, 9, 26, 0.28)",
    barBorder: "rgba(216, 180, 254, 0.14)",
    headerFg: "#FFFFFF",
    headerMuted: "rgba(237, 233, 254, 0.68)",
    composerText: "#FFFFFF",
    composerPlaceholder: "rgba(237, 233, 254, 0.46)",
    composerPillBg: "rgba(255, 255, 255, 0.09)",
    composerPillBorder: "rgba(216, 180, 254, 0.18)",
    composerPillFocusedBorder: "rgba(232, 121, 249, 0.55)",
    outgoingGradient: ["#7C3AED", "#BE185D"],
    outgoingTailColor: "#BE185D",
    outgoingBorder: "rgba(244, 114, 182, 0.30)",
    outgoingText: "#FFFFFF",
    outgoingMeta: "rgba(253, 242, 248, 0.78)",
    outgoingReceipt: "#F9A8D4",
    incomingGradient: ["rgba(38, 30, 56, 0.88)", "rgba(28, 22, 42, 0.94)"],
    incomingTailColor: "rgba(29, 23, 44, 0.94)",
    incomingBorder: "rgba(216, 180, 254, 0.12)",
    incomingText: "#FAF5FF",
    incomingMeta: "rgba(233, 213, 255, 0.58)",
    datePillBg: "rgba(26, 18, 42, 0.76)",
    datePillBorder: "rgba(216, 180, 254, 0.16)",
    datePillText: "rgba(245, 243, 255, 0.86)",
    accent: "#E879F9",
    iconAccent: "#E879F9",
    sendInk: "#1B0621",
  },
  {
    id: "midnight_emerald",
    group: "vibrant",
    name: "Midnight Forest",
    tagline: "Emerald teal gradient & gold",
    previewSwatches: ["#070D0B", "#0F766E", "#34D399"],
    wallpaperBase: "#070B0A",
    wallpaperGradient: ["#070E0C", "#0B1B17", "#060908"],
    orbTopLeft: "rgba(16, 185, 129, 0.18)",
    orbMiddleRight: "rgba(20, 184, 166, 0.14)",
    orbBottomLeft: "rgba(5, 150, 105, 0.14)",
    motifColor: "#D1FAE5",
    motifOpacity: 0.048,
    frostVeil: "rgba(7, 11, 10, 0.34)",
    barTint: "rgba(8, 14, 12, 0.24)",
    barBorder: "rgba(167, 243, 208, 0.12)",
    headerFg: "#FFFFFF",
    headerMuted: "rgba(209, 250, 229, 0.66)",
    composerText: "#FFFFFF",
    composerPlaceholder: "rgba(209, 250, 229, 0.45)",
    composerPillBg: "rgba(255, 255, 255, 0.09)",
    composerPillBorder: "rgba(167, 243, 208, 0.16)",
    composerPillFocusedBorder: "rgba(52, 211, 153, 0.50)",
    outgoingGradient: ["#0F766E", "#065F46"],
    outgoingTailColor: "#065F46",
    outgoingBorder: "rgba(52, 211, 153, 0.26)",
    outgoingText: "#FFFFFF",
    outgoingMeta: "rgba(209, 250, 229, 0.74)",
    outgoingReceipt: "#6EE7B7",
    incomingGradient: ["rgba(28, 38, 38, 0.88)", "rgba(21, 29, 29, 0.94)"],
    incomingTailColor: "rgba(22, 30, 30, 0.94)",
    incomingBorder: "rgba(255, 255, 255, 0.10)",
    incomingText: "#F8FAFC",
    incomingMeta: "rgba(226, 232, 240, 0.56)",
    datePillBg: "rgba(16, 26, 24, 0.74)",
    datePillBorder: "rgba(167, 243, 208, 0.14)",
    datePillText: "rgba(236, 253, 245, 0.84)",
    accent: "#34D399",
    iconAccent: "#34D399",
    sendInk: "#052016",
  },
  {
    id: "sunset_rose",
    group: "vibrant",
    name: "Sunset Rose",
    tagline: "Warm coral-rose & dusk plum",
    previewSwatches: ["#12080E", "#BE123C", "#FB7185"],
    wallpaperBase: "#10070C",
    wallpaperGradient: ["#140910", "#1E0E18", "#0C0509"],
    orbTopLeft: "rgba(244, 63, 94, 0.20)",
    orbMiddleRight: "rgba(249, 115, 22, 0.14)",
    orbBottomLeft: "rgba(190, 24, 93, 0.15)",
    motifColor: "#FFE4E6",
    motifOpacity: 0.045,
    frostVeil: "rgba(16, 7, 12, 0.32)",
    barTint: "rgba(18, 8, 14, 0.28)",
    barBorder: "rgba(253, 164, 175, 0.14)",
    headerFg: "#FFFFFF",
    headerMuted: "rgba(255, 228, 230, 0.68)",
    composerText: "#FFFFFF",
    composerPlaceholder: "rgba(255, 228, 230, 0.45)",
    composerPillBg: "rgba(255, 255, 255, 0.09)",
    composerPillBorder: "rgba(253, 164, 175, 0.18)",
    composerPillFocusedBorder: "rgba(251, 113, 133, 0.55)",
    outgoingGradient: ["#BE123C", "#881337"],
    outgoingTailColor: "#881337",
    outgoingBorder: "rgba(251, 113, 133, 0.30)",
    outgoingText: "#FFFFFF",
    outgoingMeta: "rgba(255, 228, 230, 0.76)",
    outgoingReceipt: "#FDA4AF",
    incomingGradient: ["rgba(46, 30, 38, 0.88)", "rgba(34, 22, 28, 0.94)"],
    incomingTailColor: "rgba(35, 23, 29, 0.94)",
    incomingBorder: "rgba(255, 228, 230, 0.11)",
    incomingText: "#FFF1F2",
    incomingMeta: "rgba(254, 205, 211, 0.58)",
    datePillBg: "rgba(32, 18, 25, 0.76)",
    datePillBorder: "rgba(253, 164, 175, 0.16)",
    datePillText: "rgba(255, 241, 242, 0.86)",
    accent: "#FB7185",
    iconAccent: "#FB7185",
    sendInk: "#21060D",
  },
  {
    id: "champagne_noir",
    group: "vibrant",
    name: "Champagne Noir",
    tagline: "Warm espresso & golden amber",
    previewSwatches: ["#100D09", "#785319", "#F7C95C"],
    wallpaperBase: "#0C0A07",
    wallpaperGradient: ["#110E0A", "#1A140C", "#090705"],
    orbTopLeft: "rgba(245, 184, 46, 0.19)",
    orbMiddleRight: "rgba(180, 118, 42, 0.14)",
    orbBottomLeft: "rgba(217, 119, 6, 0.12)",
    motifColor: "#F5D08A",
    motifOpacity: 0.05,
    frostVeil: "rgba(12, 9, 6, 0.34)",
    barTint: "rgba(16, 12, 8, 0.26)",
    barBorder: "rgba(245, 184, 46, 0.14)",
    headerFg: "#FFFDF7",
    headerMuted: "rgba(245, 232, 205, 0.66)",
    composerText: "#FFFDF7",
    composerPlaceholder: "rgba(245, 232, 205, 0.45)",
    composerPillBg: "rgba(255, 248, 235, 0.09)",
    composerPillBorder: "rgba(245, 184, 46, 0.20)",
    composerPillFocusedBorder: "rgba(245, 184, 46, 0.55)",
    outgoingGradient: ["#7C581B", "#52390F"],
    outgoingTailColor: "#52390F",
    outgoingBorder: "rgba(245, 184, 46, 0.32)",
    outgoingText: "#FFFDF7",
    outgoingMeta: "rgba(255, 242, 206, 0.72)",
    outgoingReceipt: "#F7C95C",
    incomingGradient: ["rgba(44, 38, 31, 0.86)", "rgba(32, 28, 23, 0.92)"],
    incomingTailColor: "rgba(33, 29, 24, 0.92)",
    incomingBorder: "rgba(255, 244, 220, 0.11)",
    incomingText: "#FAF7F2",
    incomingMeta: "rgba(232, 222, 206, 0.58)",
    datePillBg: "rgba(28, 22, 16, 0.72)",
    datePillBorder: "rgba(245, 184, 46, 0.18)",
    datePillText: "rgba(250, 243, 228, 0.86)",
    accent: "#F5B82E",
    iconAccent: "#F7C95C",
    sendInk: "#141108",
  },
];

export const COMFORT_CHAT_THEMES = CHAT_THEMES.filter(
  (t) => t.group === "comfort",
);
export const VIBRANT_CHAT_THEMES = CHAT_THEMES.filter(
  (t) => t.group === "vibrant",
);

export const EVENTIS_CHAT_THEME: ChatTheme = CHAT_THEMES[0];

export function getChatThemeById(id?: string | null): ChatTheme {
  return CHAT_THEMES.find((t) => t.id === id) ?? EVENTIS_CHAT_THEME;
}

export interface ChatAppearanceSettings {
  themeId: ChatThemeId;
  showWallpaperPattern: boolean;
  textSize: ChatTextSize;
  customWallpaperUri: string | null;
  wallpaperDim: WallpaperDimLevel;
  /** 0..1 opacity controlling wallpaper photo visibility or theme gradient/glow intensity. */
  wallpaperOpacity: number;
}

const APPEARANCE_STORAGE_PREFIX = "@eventis_chat_appearance_v2:";

const DEFAULT_APPEARANCE: ChatAppearanceSettings = {
  themeId: "default",
  showWallpaperPattern: false,
  textSize: "normal",
  customWallpaperUri: null,
  wallpaperDim: "medium",
  wallpaperOpacity: 0.08,
};

function sanitizeUserScope(userId?: string | null): string | null {
  const trimmed = typeof userId === "string" ? userId.trim() : "";
  return trimmed.length > 0 ? trimmed : null;
}

function storageKeyForUser(userId: string): string {
  return `${APPEARANCE_STORAGE_PREFIX}${userId}`;
}

function persistWallpaperFile(uri: string, userId: string | null): string {
  if (Platform.OS === "web" || /^(https?:|data:|blob:)/i.test(uri)) return uri;
  try {
    const src = new File(uri);
    if (!src.exists) return uri;
    const extMatch = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(uri);
    const ext = extMatch?.[1]?.toLowerCase() || "jpg";
    const safeUser = (userId ?? "guest").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32);
    const dest = new File(
      Paths.document,
      `eventis-chat-wallpaper-${safeUser}-${Date.now()}.${ext}`,
    );
    if (dest.exists) dest.delete();
    src.copy(dest);
    return dest.uri;
  } catch {
    return uri;
  }
}

function removeWallpaperFileIfOwned(uri?: string | null): void {
  if (!uri || Platform.OS === "web") return;
  if (!uri.includes("eventis-chat-wallpaper-")) return;
  try {
    const existing = new File(uri);
    if (existing.exists) existing.delete();
  } catch {
    // Ignore cleanup errors.
  }
}

let activeUserId: string | null = null;
let cachedAppearance: ChatAppearanceSettings = DEFAULT_APPEARANCE;
let hydratedForUserId: string | null | undefined = undefined;
const listeners = new Set<(next: ChatAppearanceSettings) => void>();

function notify(next: ChatAppearanceSettings) {
  cachedAppearance = next;
  listeners.forEach((fn) => fn(next));
}

export function getCachedChatAppearance(): ChatAppearanceSettings {
  return cachedAppearance;
}

/**
 * Binds chat theme & wallpaper preferences to the signed-in account.
 * Calling with `null` (on logout) or a different `userId` (on account switch)
 * immediately resets in-memory appearance to default so one account's theme
 * never leaks onto another account, then hydrates that user's own preferences.
 */
export function setActiveChatAppearanceUser(userId: string | null): void {
  const nextUid = sanitizeUserScope(userId);
  if (nextUid === activeUserId && hydratedForUserId === nextUid) return;
  activeUserId = nextUid;
  hydratedForUserId = undefined;
  notify(DEFAULT_APPEARANCE);
  if (nextUid) {
    void loadChatAppearance(nextUid);
  } else {
    hydratedForUserId = null;
  }
}

export async function loadChatAppearance(
  explicitUserId?: string | null,
): Promise<ChatAppearanceSettings> {
  const targetUserId =
    explicitUserId !== undefined ? sanitizeUserScope(explicitUserId) : activeUserId;
  if (!targetUserId) {
    hydratedForUserId = null;
    if (cachedAppearance !== DEFAULT_APPEARANCE) {
      notify(DEFAULT_APPEARANCE);
    }
    return DEFAULT_APPEARANCE;
  }
  if (hydratedForUserId === targetUserId) return cachedAppearance;
  try {
    const raw = await AsyncStorage.getItem(storageKeyForUser(targetUserId));
    // Guard against a logout or account switch racing while AsyncStorage resolved.
    if (activeUserId !== targetUserId) return cachedAppearance;
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ChatAppearanceSettings>;
      const validTheme = CHAT_THEMES.some((t) => t.id === parsed.themeId)
        ? (parsed.themeId as ChatThemeId)
        : DEFAULT_APPEARANCE.themeId;
      const validTextSize = CHAT_TEXT_SIZE_OPTIONS.some(
        (opt) => opt.id === parsed.textSize,
      )
        ? (parsed.textSize as ChatTextSize)
        : DEFAULT_APPEARANCE.textSize;
      const validDim = WALLPAPER_DIM_OPTIONS.some(
        (opt) => opt.id === parsed.wallpaperDim,
      )
        ? (parsed.wallpaperDim as WallpaperDimLevel)
        : DEFAULT_APPEARANCE.wallpaperDim;
      const rawUri =
        typeof parsed.customWallpaperUri === "string" &&
        parsed.customWallpaperUri.trim().length > 0
          ? parsed.customWallpaperUri.trim()
          : null;
      const validOpacity =
        typeof parsed.wallpaperOpacity === "number" &&
        Number.isFinite(parsed.wallpaperOpacity)
          ? Math.max(0, Math.min(1, parsed.wallpaperOpacity))
          : DEFAULT_APPEARANCE.wallpaperOpacity;
      const next: ChatAppearanceSettings = {
        themeId: validTheme,
        showWallpaperPattern:
          typeof parsed.showWallpaperPattern === "boolean"
            ? parsed.showWallpaperPattern
            : DEFAULT_APPEARANCE.showWallpaperPattern,
        textSize: validTextSize,
        customWallpaperUri: rawUri,
        wallpaperDim: validDim,
        wallpaperOpacity: validOpacity,
      };
      hydratedForUserId = targetUserId;
      notify(next);
      return next;
    }
  } catch {
    // Ignore corrupt local cache and fall back to default.
  }
  if (activeUserId === targetUserId) {
    hydratedForUserId = targetUserId;
    notify(DEFAULT_APPEARANCE);
  }
  return cachedAppearance;
}

export async function updateChatAppearance(
  patch: Partial<ChatAppearanceSettings>,
  explicitUserId?: string | null,
): Promise<ChatAppearanceSettings> {
  const targetUserId =
    explicitUserId !== undefined ? sanitizeUserScope(explicitUserId) : activeUserId;
  const prevUri = cachedAppearance.customWallpaperUri;
  let resolvedPatch = patch;
  if (patch.customWallpaperUri !== undefined) {
    if (patch.customWallpaperUri) {
      const savedUri = persistWallpaperFile(patch.customWallpaperUri, targetUserId);
      if (prevUri && prevUri !== savedUri) {
        removeWallpaperFileIfOwned(prevUri);
      }
      resolvedPatch = { ...patch, customWallpaperUri: savedUri };
    } else {
      removeWallpaperFileIfOwned(prevUri);
      resolvedPatch = { ...patch, customWallpaperUri: null };
    }
  }
  const next: ChatAppearanceSettings = {
    ...cachedAppearance,
    ...resolvedPatch,
  };
  hydratedForUserId = targetUserId;
  notify(next);
  if (targetUserId) {
    try {
      await AsyncStorage.setItem(storageKeyForUser(targetUserId), JSON.stringify(next));
    } catch {
      // Keep in-memory state even if storage write fails.
    }
  }
  return next;
}

export function useChatAppearance() {
  const [appearance, setAppearance] = useState<ChatAppearanceSettings>(
    cachedAppearance,
  );

  useEffect(() => {
    listeners.add(setAppearance);
    setAppearance(cachedAppearance);
    void loadChatAppearance();
    return () => {
      listeners.delete(setAppearance);
    };
  }, []);

  const setThemeId = useCallback((themeId: ChatThemeId) => {
    void updateChatAppearance({ themeId });
  }, []);

  const setShowWallpaperPattern = useCallback((showWallpaperPattern: boolean) => {
    void updateChatAppearance({ showWallpaperPattern });
  }, []);

  const setTextSize = useCallback((textSize: ChatTextSize) => {
    void updateChatAppearance({ textSize });
  }, []);

  const setCustomWallpaper = useCallback((customWallpaperUri: string | null) => {
    void updateChatAppearance({ customWallpaperUri });
  }, []);

  const setWallpaperDim = useCallback((wallpaperDim: WallpaperDimLevel) => {
    void updateChatAppearance({ wallpaperDim });
  }, []);

  const setWallpaperOpacity = useCallback((opacity: number) => {
    const clamped = Math.max(0, Math.min(1, Math.round(opacity * 100) / 100));
    void updateChatAppearance({ wallpaperOpacity: clamped });
  }, []);

  const theme = getChatThemeById(appearance.themeId);
  const textMetrics = getChatTextMetrics(appearance.textSize);

  return {
    appearance,
    theme,
    textMetrics,
    setThemeId,
    setShowWallpaperPattern,
    setTextSize,
    setCustomWallpaper,
    setWallpaperDim,
    setWallpaperOpacity,
  };
}
