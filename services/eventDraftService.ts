import AsyncStorage from "@react-native-async-storage/async-storage";

import type { EditableTier } from "@/components/ticketing/TicketTierBuilder";
import type { EventCategory } from "@/constants/events";
import type { TicketingMode } from "@/services/ticketingService";
import type { VenueLayout } from "@/services/venueLayoutService";
import type { VenueSeatingType } from "@/types/venue";
import { ApiError } from "@/utils/apiClient";

export interface CreateEventFormDraft {
  image: string;
  imageMimeType: string;
  imageFileName: string;
  title: string;
  description: string;
  category: Exclude<EventCategory, "All"> | "";
  customCategory?: string;
  instructions?: string;
  location: string;
  latitude?: number;
  longitude?: number;
  radiusMeters?: string;
  date: string;
  time: string;
  endDate: string;
  endTime: string;
  capacity: string;
  isPaid: boolean;
  price: string;
  websiteUrl: string;
  ticketingMode: TicketingMode;
  seatingType?: VenueSeatingType;
  rsvpEnabled: boolean;
  requiresApproval: boolean;
  tiers: EditableTier[];
}

export interface SavedCreateEventDraft {
  form: CreateEventFormDraft;
  venueLayout: VenueLayout | null;
  savedAt: string;
}

const DRAFT_KEY_PREFIX = "@eventis_create_event_draft_v1:";
const DRAFT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

function draftKey(userId: string): string {
  return `${DRAFT_KEY_PREFIX}${userId}`;
}

export function hasDraftContent(
  form: CreateEventFormDraft,
  venueLayout: VenueLayout | null,
): boolean {
  return Boolean(
    form.image.trim() ||
      form.title.trim() ||
      form.description.trim() ||
      form.category ||
      form.location.trim() ||
      form.date.trim() ||
      form.time.trim() ||
      form.price.trim() ||
      form.websiteUrl.trim() ||
      form.capacity.trim() ||
      venueLayout,
  );
}

export async function saveCreateEventDraft(
  userId: string,
  draft: { form: CreateEventFormDraft; venueLayout: VenueLayout | null },
): Promise<void> {
  if (!userId) return;
  try {
    if (!hasDraftContent(draft.form, draft.venueLayout)) {
      await AsyncStorage.removeItem(draftKey(userId));
      return;
    }
    const payload: SavedCreateEventDraft = {
      form: draft.form,
      venueLayout: draft.venueLayout,
      savedAt: new Date().toISOString(),
    };
    await AsyncStorage.setItem(draftKey(userId), JSON.stringify(payload));
  } catch {
    // Non-fatal storage error; never block the organiser flow.
  }
}

export async function readCreateEventDraft(
  userId: string,
): Promise<SavedCreateEventDraft | null> {
  if (!userId) return null;
  try {
    const raw = await AsyncStorage.getItem(draftKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedCreateEventDraft>;
    if (!parsed || typeof parsed !== "object" || !parsed.form) return null;
    if (parsed.savedAt) {
      const ageMs = Date.now() - Date.parse(parsed.savedAt);
      if (Number.isFinite(ageMs) && ageMs > DRAFT_MAX_AGE_MS) {
        await AsyncStorage.removeItem(draftKey(userId));
        return null;
      }
    }
    const venueLayout = parsed.venueLayout ?? null;
    if (!hasDraftContent(parsed.form, venueLayout)) return null;
    return {
      form: parsed.form,
      venueLayout,
      savedAt: parsed.savedAt ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function clearCreateEventDraft(userId: string): Promise<void> {
  if (!userId) return;
  try {
    await AsyncStorage.removeItem(draftKey(userId));
  } catch {
    // Ignore storage cleanup failure.
  }
}

const PACKAGE_ERROR_REGEX =
  /no active (package|plan|subscription)|active (package|plan|subscription)|buy more posts|used all your posts|post limit|posts remaining|upgrade (your )?(plan|package)|subscription required|package required/i;

/**
 * Returns true when an event publish error means the organiser needs to buy or
 * upgrade a publishing package before their event can go live.
 */
export function isPackageRequiredError(err: unknown, fallbackMessage?: string): boolean {
  if (err instanceof ApiError) {
    if (err.status === 402) return true;
    const code = (err.code ?? "").toUpperCase();
    if (
      code.includes("PACKAGE") ||
      code.includes("SUBSCRIPTION") ||
      code.includes("POST_LIMIT") ||
      code.includes("QUOTA")
    ) {
      return true;
    }
    if (PACKAGE_ERROR_REGEX.test(err.message)) return true;
  }
  if (err instanceof Error && PACKAGE_ERROR_REGEX.test(err.message)) {
    return true;
  }
  if (fallbackMessage && PACKAGE_ERROR_REGEX.test(fallbackMessage)) {
    return true;
  }
  return false;
}
