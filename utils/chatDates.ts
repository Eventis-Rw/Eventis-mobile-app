const WEEKDAYS_LONG = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Deterministic 24-hour HH:MM time (avoids Android/Hermes "24:05" & locale wrapping). */
export function formatChatTime(iso?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** Compact "14 Nov" label without ICU/locale variance. */
export function formatShortMonthDay(date: Date): string {
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getDate()} ${MONTHS_SHORT[date.getMonth()]}`;
}

/**
 * WhatsApp-style date formatting for chat day separators:
 * - Today -> "Today"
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
    return WEEKDAYS_LONG[date.getDay()];
  }
  if (date.getFullYear() === now.getFullYear()) {
    return formatShortMonthDay(date);
  }
  return `${formatShortMonthDay(date)} ${date.getFullYear()}`;
}

/**
 * Compact, responsive timestamp shown on the right side of a Chat List row:
 * - Today -> "14:05"
 * - Yesterday -> "Yesterday"
 * - Within last 6 days -> short weekday ("Mon", "Wed") so small phones never wrap/clip
 * - Same year -> "14 Nov"
 * - Earlier years -> "14/11/25"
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
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }
  if (diffDays === 1) return "Yesterday";
  if (diffDays > 1 && diffDays < 7) {
    return WEEKDAYS_SHORT[date.getDay()];
  }
  if (date.getFullYear() === now.getFullYear()) {
    return formatShortMonthDay(date);
  }
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${String(date.getFullYear()).slice(-2)}`;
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
