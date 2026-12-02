/**
 * WhatsApp-style date formatting for chat day separators and conversation list rows:
 * - Today -> "Today" (or HH:MM in list)
 * - Yesterday -> "Yesterday"
 * - Within last 6 days -> weekday name (e.g. "Monday", "Saturday")
 * - Same year -> "14 Nov"
 * - Earlier years -> "14 Nov 2025"
 */
export function formatChatDayLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round(
    (startOfToday.getTime() - startOfDate.getTime()) / (24 * 60 * 60 * 1000),
  );

  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays > 1 && diffDays < 7) {
    return date.toLocaleDateString("en-US", { weekday: "long" });
  }
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
    });
  }
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/**
 * Formats the timestamp shown on the right side of a Chat List row:
 * - Today -> "14:05"
 * - Yesterday -> "Yesterday"
 * - Within last 6 days -> "Monday"
 * - Older -> "14 Nov" or "14/11/2025"
 */
export function formatChatListDate(iso?: string, now = new Date()): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round(
    (startOfToday.getTime() - startOfDate.getTime()) / (24 * 60 * 60 * 1000),
  );

  if (diffDays === 0) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  if (diffDays === 1) return "Yesterday";
  if (diffDays > 1 && diffDays < 7) {
    return date.toLocaleDateString("en-US", { weekday: "long" });
  }
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
    });
  }
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  });
}

const GROUP_NAME_PALETTE_LIGHT = [
  "#0F766E", // teal
  "#B45309", // amber
  "#7C3AED", // violet
  "#BE185D", // rose
  "#0369A1", // sky
  "#15803D", // emerald
  "#C2410C", // orange
];

const GROUP_NAME_PALETTE_DARK = [
  "#2DD4BF", // teal
  "#FBBF24", // amber
  "#C084FC", // violet
  "#FB7185", // rose
  "#38BDF8", // sky
  "#4ADE80", // emerald
  "#FB923C", // orange
];

/** Deterministic WhatsApp-style member name color inside group chats. */
export function groupSenderColor(seed: string, isDark: boolean): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const palette = isDark ? GROUP_NAME_PALETTE_DARK : GROUP_NAME_PALETTE_LIGHT;
  return palette[Math.abs(hash) % palette.length];
}
