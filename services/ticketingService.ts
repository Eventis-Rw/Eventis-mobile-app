import AsyncStorage from "@react-native-async-storage/async-storage";

import type { Event } from "@/constants/events";
import type { Booking } from "@/context/BookingsContext";
import type { TicketCategoryPreset, VenueSeatingType } from "@/types/venue";
import { api, ApiError, getToken } from "@/utils/apiClient";

/**
 * Luma-style multi-tier ticketing & door check-in service.
 *
 * Designed as an API-ready client layer:
 * - Attempts backend ticketing endpoints when available.
 * - Seamlessly persists configs & guest-list check-ins locally until
 *   `Eventis-api` ships the `/events/:id/ticketing` & `/bookings` endpoints.
 */

export type TicketingMode = "in_app" | "external";

export type TicketPaymentMethod = "mtn_momo" | "airtel_money" | "card" | "free";

export interface TicketTier {
  id: string;
  name: string;
  description?: string;
  /** Ticket price in event currency (0 = Free RSVP tier). */
  price: number;
  currency: string;
  /** Optional max inventory for this tier (`undefined` or `0` = unlimited). */
  capacity?: number;
  /** Live sold/reserved count. */
  soldCount: number;
  /** Optional Luma-style host approval gate before QR pass activates. */
  requiresApproval?: boolean;
  /** Optional max tickets per order (default 10). */
  perOrderMax?: number;
  /** Standard category preset or custom category. */
  categoryPreset?: TicketCategoryPreset;
  /** Optional visual color tag matching venue sections/seats. */
  color?: string;
  /** Optional sales period start (ISO or YYYY-MM-DD HH:mm). */
  salesStartAt?: string;
  /** Optional sales period end (ISO or YYYY-MM-DD HH:mm). */
  salesEndAt?: string;
  /** Whether this ticket category is currently available for purchase (default true). */
  available?: boolean;
}

export interface EventTicketingConfig {
  eventId: string;
  mode: TicketingMode;
  /** Standard (GA), Reserved seating/tables, or Mixed (reserved + GA). */
  seatingType?: VenueSeatingType;
  /** Enables 1-tap Free RSVP with QR pass on free events. */
  rsvpEnabled: boolean;
  /** Default host approval gate for registrations on this event. */
  requiresApproval: boolean;
  tiers: TicketTier[];
  updatedAt: string;
}

export interface EventGuestRecord {
  bookingId: string;
  eventId: string;
  ticketCode: string;
  qrPayload: string;
  tierId: string;
  tierName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  currency: string;
  attendeeName: string;
  attendeeEmail?: string;
  attendeePhone?: string;
  paymentMethod: TicketPaymentMethod;
  paymentRef?: string;
  status: "confirmed" | "pending" | "cancelled";
  purchasedAt: string;
  checkedInAt?: string;
  checkedInBy?: string;
  /** Optional assigned venue section, table, row & seat from 2D/3D venue map. */
  tableId?: string;
  tableLabel?: string;
  sectionId?: string;
  sectionName?: string;
  rowLabel?: string;
  seatLabel?: string;
  bookingRef?: string;
  paymentStatus?: "paid" | "pending" | "failed" | "refunded" | "cancelled" | "free";
}

export type CheckInScanOutcome =
  | { kind: "checked_in"; guest: EventGuestRecord }
  | { kind: "already_checked_in"; guest: EventGuestRecord }
  | { kind: "pending_approval"; guest: EventGuestRecord }
  | { kind: "cancelled"; guest: EventGuestRecord }
  | { kind: "wrong_event"; scannedEventId: string; ticketCode: string }
  | { kind: "rejected"; reason: string }
  | { kind: "not_found"; raw: string };

const CONFIG_STORAGE_KEY = "@eventis_ticketing_configs_v1";
const GUESTS_STORAGE_KEY = "@eventis_event_guests_v1";

export function buildTicketQrPayload(eventId: string, ticketCode: string): string {
  return `eventis:ticket:v1:${eventId}:${ticketCode}`;
}

const B64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function decodeBase64UrlUtf8(input: string): string | null {
  try {
    const base64 = input.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    if (typeof globalThis.atob === "function") {
      return globalThis.atob(padded);
    }
    let out = "";
    for (let i = 0; i < padded.length; i += 4) {
      const a = B64_ALPHABET.indexOf(padded[i]);
      const b = B64_ALPHABET.indexOf(padded[i + 1]);
      const c = padded[i + 2] === "=" ? -1 : B64_ALPHABET.indexOf(padded[i + 2]);
      const d = padded[i + 3] === "=" ? -1 : B64_ALPHABET.indexOf(padded[i + 3]);
      if (a < 0 || b < 0) return null;
      const bits = (a << 18) | (b << 12) | ((c > 0 ? c : 0) << 6) | (d > 0 ? d : 0);
      out += String.fromCharCode((bits >> 16) & 0xff);
      if (c >= 0) out += String.fromCharCode((bits >> 8) & 0xff);
      if (d >= 0) out += String.fromCharCode(bits & 0xff);
    }
    return out;
  } catch {
    return null;
  }
}

export function parseTicketQrPayload(raw: string): {
  eventId?: string;
  ticketCode: string;
} | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  // Signed Ed25519 ADR 0008 token: ev1.<base64url-json>.<signature>
  if (cleaned.startsWith("ev1.")) {
    const parts = cleaned.slice(4).split(".");
    if (parts.length === 2 && parts[0]) {
      const jsonStr = decodeBase64UrlUtf8(parts[0]);
      if (jsonStr) {
        try {
          const parsed = JSON.parse(jsonStr) as { e?: unknown; c?: unknown };
          if (typeof parsed.c === "string" && parsed.c.trim()) {
            return {
              eventId: typeof parsed.e === "string" && parsed.e.trim() ? parsed.e.trim() : undefined,
              ticketCode: parsed.c.trim().toUpperCase(),
            };
          }
        } catch {}
      }
    }
    return null;
  }
  if (cleaned.startsWith("eventis:ticket:v1:")) {
    const rest = cleaned.slice("eventis:ticket:v1:".length);
    const lastColon = rest.lastIndexOf(":");
    if (lastColon <= 0) return null;
    const eventId = rest.slice(0, lastColon).trim();
    const ticketCode = rest.slice(lastColon + 1).trim().toUpperCase();
    if (!eventId || !ticketCode) return null;
    return { eventId, ticketCode };
  }
  // Allow manual entry or direct EVT-XXXX code scan
  const normalized = cleaned.toUpperCase();
  if (/^EVT-[A-Z0-9-]{4,}$/.test(normalized)) {
    return { ticketCode: normalized };
  }
  return null;
}

export function createTierId(): string {
  return `tier_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function defaultPaidTiers(price = 10000, currency = "RWF"): TicketTier[] {
  const basePrice = Number.isFinite(price) && price > 0 ? price : 10000;
  return [
    {
      id: "general",
      name: "General Admission",
      description: "Standard entry to the event",
      price: basePrice,
      currency,
      soldCount: 0,
      perOrderMax: 10,
    },
  ];
}

export function defaultFreeTier(currency = "RWF", capacity?: number): TicketTier {
  return {
    id: "free-rsvp",
    name: "General RSVP",
    description: "Free spot reservation with digital QR pass",
    price: 0,
    currency,
    capacity: capacity && capacity > 0 ? capacity : undefined,
    soldCount: 0,
    perOrderMax: 5,
  };
}

/**
 * Resolves the effective Luma ticketing config for an event:
 * 1. Explicit saved organiser config (if present)
 * 2. Smart fallback derived from the event's `isPaid`, `price`, `capacity`, and `organizerWebsite`
 */
export function resolveEventTicketing(
  event: Event,
  savedConfig?: EventTicketingConfig | null,
): EventTicketingConfig {
  if (savedConfig && savedConfig.tiers.length > 0) {
    return savedConfig;
  }

  const currency = event.currency || "RWF";
  const hasExternalLink = Boolean(
    event.isPaid &&
      event.organizerWebsite?.trim() &&
      /^https?:\/\//i.test(event.organizerWebsite.trim()),
  );

  if (event.isPaid) {
    const basePrice = Number.isFinite(event.price) && event.price > 0 ? event.price : 10000;
    const tiers: TicketTier[] = [
      {
        id: "general",
        name: "General Admission",
        description: "Standard event access & digital QR pass",
        price: basePrice,
        currency,
        capacity: event.capacity > 0 ? event.capacity : undefined,
        soldCount: Math.min(event.attendees || 0, event.capacity || event.attendees || 0),
        perOrderMax: 10,
      },
    ];
    return {
      eventId: event.id,
      mode: hasExternalLink && !(event.price > 0) ? "external" : "in_app",
      rsvpEnabled: false,
      requiresApproval: false,
      tiers,
      updatedAt: new Date().toISOString(),
    };
  }

  // Free event: supports optional 1-tap Luma RSVP right out of the box!
  return {
    eventId: event.id,
    mode: "in_app",
    rsvpEnabled: true,
    requiresApproval: false,
    tiers: [defaultFreeTier(currency, event.capacity)],
    updatedAt: new Date().toISOString(),
  };
}

export function lowestTierPrice(config: EventTicketingConfig): number | null {
  if (!config.tiers.length) return null;
  const paid = config.tiers.filter((t) => t.price > 0);
  if (!paid.length) return 0;
  return Math.min(...paid.map((t) => t.price));
}

export function remainingSpots(tier: TicketTier): number | null {
  if (!tier.capacity || tier.capacity <= 0) return null;
  return Math.max(0, tier.capacity - tier.soldCount);
}

/** Validates Rwanda mobile money numbers (078/079 MTN, 072/073 Airtel, optional +250). */
export function validateRwandaMomoPhone(
  raw: string,
  method: "mtn_momo" | "airtel_money",
): { valid: boolean; normalized: string; error?: string } {
  const digits = raw.replace(/\D/g, "");
  let local = digits;
  if (local.startsWith("250") && local.length === 12) {
    local = `0${local.slice(3)}`;
  }
  if (local.length !== 10 || !local.startsWith("07")) {
    return {
      valid: false,
      normalized: local,
      error: "Enter a valid 10-digit Rwanda mobile number (e.g. 0788 123 456).",
    };
  }
  if (method === "mtn_momo" && !/^07[89]/.test(local)) {
    return {
      valid: false,
      normalized: local,
      error: "MTN MoMo numbers start with 078 or 079.",
    };
  }
  if (method === "airtel_money" && !/^07[23]/.test(local)) {
    return {
      valid: false,
      normalized: local,
      error: "Airtel Money numbers start with 072 or 073.",
    };
  }
  return { valid: true, normalized: `+250${local.slice(1)}` };
}

// ---------------------------------------------------------------------------
// Config Persistence (API-ready + AsyncStorage fallback)
// ---------------------------------------------------------------------------

async function readAllConfigs(): Promise<Record<string, EventTicketingConfig>> {
  try {
    const raw = await AsyncStorage.getItem(CONFIG_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, EventTicketingConfig>) : {};
  } catch {
    return {};
  }
}

export async function getEventTicketingConfig(
  eventId: string,
): Promise<EventTicketingConfig | null> {
  if (!eventId) return null;
  try {
    const res = await api.get<{
      ticketing?: {
        event_id: string;
        mode: string;
        seating_type?: string | null;
        rsvp_enabled: boolean;
        currency: string;
        updated_at: string;
        tiers: Array<{
          id: string;
          name: string;
          description?: string | null;
          price_minor: string;
          currency: string;
          capacity?: number | null;
          sold_count: number;
          per_order_max?: number;
          category_preset?: string | null;
          color?: string | null;
          sales_start_at?: string | null;
          sales_end_at?: string | null;
          available?: boolean | null;
        }>;
      };
    }>(`/api/v1/events/${encodeURIComponent(eventId)}/ticketing`);
    if (res?.ticketing) {
      const seatingRaw = res.ticketing.seating_type;
      const seatingType: VenueSeatingType | undefined =
        seatingRaw === "reserved" || seatingRaw === "mixed" || seatingRaw === "standard"
          ? seatingRaw
          : undefined;
      const mapped: EventTicketingConfig = {
        eventId: res.ticketing.event_id,
        mode: res.ticketing.mode === "external" ? "external" : "in_app",
        seatingType,
        rsvpEnabled: Boolean(res.ticketing.rsvp_enabled),
        requiresApproval: false,
        tiers: (res.ticketing.tiers ?? []).map((t) => ({
          id: t.id,
          name: t.name,
          description: t.description ?? undefined,
          price: Number(t.price_minor || 0),
          currency: t.currency || res.ticketing!.currency || "RWF",
          capacity: t.capacity ?? undefined,
          soldCount: t.sold_count ?? 0,
          perOrderMax: t.per_order_max ?? 10,
          categoryPreset: (t.category_preset as TicketCategoryPreset) ?? undefined,
          color: t.color ?? undefined,
          salesStartAt: t.sales_start_at ?? undefined,
          salesEndAt: t.sales_end_at ?? undefined,
          available: t.available ?? true,
        })),
        updatedAt: res.ticketing.updated_at || new Date().toISOString(),
      };
      const all = await readAllConfigs();
      all[eventId] = mapped;
      try {
        await AsyncStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(all));
      } catch {}
      return mapped;
    }
  } catch {
    // Fall back to local cache when offline or for demo events.
  }
  const all = await readAllConfigs();
  return all[eventId] ?? null;
}

const TIER_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function normalizeOptionalDateIso(raw?: string): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export async function saveEventTicketingConfig(
  config: EventTicketingConfig,
): Promise<EventTicketingConfig> {
  let next: EventTicketingConfig = {
    ...config,
    updatedAt: new Date().toISOString(),
  };

  // Sync with live Eventis-api ticketing config endpoint
  const token = await getToken().catch(() => null);
  if (token) {
    try {
      const res = await api.put<{
        ticketing?: {
          event_id: string;
          mode: string;
          seating_type?: string | null;
          rsvp_enabled: boolean;
          currency: string;
          updated_at: string;
          tiers: Array<{
            id: string;
            name: string;
            description?: string | null;
            price_minor: string;
            currency: string;
            capacity?: number | null;
            sold_count: number;
            per_order_max?: number;
            category_preset?: string | null;
            color?: string | null;
            sales_start_at?: string | null;
            sales_end_at?: string | null;
            available?: boolean | null;
          }>;
        };
      }>(`/api/v1/events/${encodeURIComponent(config.eventId)}/ticketing`, {
        mode: config.mode,
        seating_type: config.seatingType ?? "standard",
        rsvp_enabled: config.rsvpEnabled,
        currency: config.tiers[0]?.currency || "RWF",
        tiers: config.tiers.map((t) => ({
          ...(t.id && TIER_UUID_RE.test(t.id) ? { id: t.id } : {}),
          name: t.name.trim() || "Regular",
          description: t.description?.trim() ? t.description.trim() : null,
          price_minor: String(Math.max(0, Math.round(t.price || 0))),
          currency: t.currency || "RWF",
          capacity: t.capacity && t.capacity > 0 ? Math.round(t.capacity) : null,
          per_order_max: Math.max(1, Math.min(50, Math.round(t.perOrderMax ?? 10))),
          category_preset: t.categoryPreset || "regular",
          sales_start_at: normalizeOptionalDateIso(t.salesStartAt),
          sales_end_at: normalizeOptionalDateIso(t.salesEndAt),
          available: t.available ?? true,
        })),
      });
      if (res?.ticketing) {
        const seatingRaw = res.ticketing.seating_type;
        const seatingType: VenueSeatingType =
          seatingRaw === "reserved" || seatingRaw === "mixed" || seatingRaw === "standard"
            ? seatingRaw
            : config.seatingType ?? "standard";
        next = {
          eventId: res.ticketing.event_id,
          mode: res.ticketing.mode === "external" ? "external" : "in_app",
          seatingType,
          rsvpEnabled: Boolean(res.ticketing.rsvp_enabled),
          requiresApproval: false,
          tiers: (res.ticketing.tiers ?? []).map((t) => ({
            id: t.id,
            name: t.name,
            description: t.description ?? undefined,
            price: Number(t.price_minor || 0),
            currency: t.currency || "RWF",
            capacity: t.capacity ?? undefined,
            soldCount: t.sold_count ?? 0,
            perOrderMax: t.per_order_max ?? 10,
            categoryPreset: (t.category_preset as TicketCategoryPreset) ?? undefined,
            color: t.color ?? undefined,
            salesStartAt: t.sales_start_at ?? undefined,
            salesEndAt: t.sales_end_at ?? undefined,
            available: t.available ?? true,
          })),
          updatedAt: res.ticketing.updated_at || next.updatedAt,
        };
      }
    } catch (err) {
      // Surface real validation/permission errors (e.g. lowering capacity below sold count)
      // instead of silently pretending the ticket tiers saved.
      if (
        err &&
        typeof err === "object" &&
        "status" in err &&
        typeof (err as { status?: unknown }).status === "number" &&
        [400, 403, 409, 422].includes((err as { status: number }).status)
      ) {
        throw err;
      }
    }
  }

  const all = await readAllConfigs();
  all[config.eventId] = next;
  try {
    await AsyncStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(all));
  } catch {}
  return next;
}

// ---------------------------------------------------------------------------
// Guest List & Door Check-In Persistence (API-ready + AsyncStorage fallback)
// ---------------------------------------------------------------------------

async function readAllGuests(): Promise<EventGuestRecord[]> {
  try {
    const raw = await AsyncStorage.getItem(GUESTS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as EventGuestRecord[]) : [];
  } catch {
    return [];
  }
}

async function writeAllGuests(list: EventGuestRecord[]): Promise<void> {
  try {
    await AsyncStorage.setItem(GUESTS_STORAGE_KEY, JSON.stringify(list));
  } catch {}
}

export async function listEventGuests(eventId: string): Promise<EventGuestRecord[]> {
  const token = await getToken().catch(() => null);
  if (token && eventId) {
    try {
      const res = await api.get<{
        guests?: Array<{
          id: string;
          event_id: string;
          ticket_code: string;
          qr_payload: string;
          tier_id: string | null;
          tier_name: string;
          table_id: string | null;
          table_label: string | null;
          section_id?: string | null;
          section_name?: string | null;
          row_label?: string | null;
          seat_label?: string | null;
          booking_ref?: string | null;
          payment_status?: string | null;
          attendee_name: string;
          attendee_email: string | null;
          unit_price_minor: string;
          currency: string;
          status: string;
          checked_in_at: string | null;
          checked_in_by: string | null;
          created_at: string;
        }>;
      }>(`/api/v1/events/${encodeURIComponent(eventId)}/guests`);
      if (Array.isArray(res?.guests)) {
        const mapped: EventGuestRecord[] = res.guests.map((g) => {
          const price = Number(g.unit_price_minor || 0);
          return {
            bookingId: g.id,
            eventId: g.event_id,
            ticketCode: g.ticket_code,
            qrPayload: g.qr_payload,
            tierId: g.tier_id ?? (price > 0 ? "general" : "free-rsvp"),
            tierName: g.tier_name,
            quantity: 1,
            unitPrice: price,
            totalPrice: price,
            currency: g.currency || "RWF",
            attendeeName: g.attendee_name,
            attendeeEmail: g.attendee_email ?? undefined,
            paymentMethod: price > 0 ? "mtn_momo" : "free",
            status: g.status.toLowerCase() === "cancelled" ? "cancelled" : "confirmed",
            purchasedAt: g.created_at,
            checkedInAt: g.checked_in_at ?? undefined,
            checkedInBy: g.checked_in_by ?? undefined,
            tableId: g.table_id ?? undefined,
            tableLabel: g.table_label ?? undefined,
            sectionId: g.section_id ?? undefined,
            sectionName: g.section_name ?? undefined,
            rowLabel: g.row_label ?? undefined,
            seatLabel: g.seat_label ?? undefined,
            bookingRef: g.booking_ref ?? g.ticket_code,
            paymentStatus:
              (g.payment_status as EventGuestRecord["paymentStatus"]) ??
              (g.status.toLowerCase() === "cancelled"
                ? "cancelled"
                : price > 0
                  ? "paid"
                  : "free"),
          };
        });
        const others = (await readAllGuests()).filter((g) => g.eventId !== eventId);
        await writeAllGuests([...mapped, ...others]);
        return mapped;
      }
    } catch {}
  }

  const all = await readAllGuests();
  return all
    .filter((g) => g.eventId === eventId)
    .sort((a, b) => Date.parse(b.purchasedAt) - Date.parse(a.purchasedAt));
}

export async function recordGuestFromBooking(
  booking: Booking,
  details?: {
    tierId?: string;
    tierName?: string;
    unitPrice?: number;
    attendeeName?: string;
    attendeeEmail?: string;
    attendeePhone?: string;
    paymentMethod?: TicketPaymentMethod;
    paymentRef?: string;
  },
): Promise<EventGuestRecord> {
  const record: EventGuestRecord = {
    bookingId: booking.id,
    eventId: booking.eventId,
    ticketCode: booking.ticketCode,
    qrPayload:
      booking.qrPayload || buildTicketQrPayload(booking.eventId, booking.ticketCode),
    tierId: details?.tierId ?? booking.tierId ?? (booking.isPaid ? "general" : "free-rsvp"),
    tierName:
      details?.tierName ??
      booking.tierName ??
      (booking.isPaid ? "General Admission" : "Free RSVP"),
    quantity: booking.quantity,
    unitPrice:
      details?.unitPrice ??
      booking.unitPrice ??
      (booking.quantity > 0 ? Math.round(booking.totalPrice / booking.quantity) : 0),
    totalPrice: booking.totalPrice,
    currency: booking.currency,
    attendeeName: details?.attendeeName ?? booking.attendeeName ?? "Eventis Guest",
    attendeeEmail: details?.attendeeEmail ?? booking.attendeeEmail,
    attendeePhone: details?.attendeePhone ?? booking.attendeePhone,
    paymentMethod:
      details?.paymentMethod ?? booking.paymentMethod ?? (booking.isPaid ? "mtn_momo" : "free"),
    paymentRef: details?.paymentRef ?? booking.paymentRef,
    status: booking.status,
    purchasedAt: booking.purchasedAt,
    checkedInAt: booking.checkedInAt,
    checkedInBy: booking.checkedInBy,
    tableId: booking.tableId,
    tableLabel: booking.tableLabel,
    sectionId: booking.sectionId,
    sectionName: booking.sectionName,
    rowLabel: booking.rowLabel,
    seatLabel: booking.seatLabel,
    bookingRef: booking.orderId ?? booking.ticketCode,
    paymentStatus:
      booking.status === "cancelled"
        ? "cancelled"
        : booking.status === "pending"
          ? "pending"
          : booking.isPaid
            ? "paid"
            : "free",
  };

  const all = await readAllGuests();
  const next = [record, ...all.filter((g) => g.bookingId !== record.bookingId)];
  await writeAllGuests(next);

  // Also bump local cached tier soldCount (never PUT organiser config as an attendee)
  const allConfigs = await readAllConfigs();
  const cfg = allConfigs[booking.eventId];
  if (cfg && booking.status !== "cancelled") {
    const updatedTiers = cfg.tiers.map((t) =>
      t.id === record.tierId
        ? { ...t, soldCount: t.soldCount + booking.quantity }
        : t,
    );
    allConfigs[booking.eventId] = {
      ...cfg,
      tiers: updatedTiers,
      updatedAt: new Date().toISOString(),
    };
    try {
      await AsyncStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(allConfigs));
    } catch {}
  }

  return record;
}

export async function updateGuestStatus(
  bookingId: string,
  status: "confirmed" | "pending" | "cancelled",
): Promise<EventGuestRecord | null> {
  const all = await readAllGuests();
  let updatedRecord: EventGuestRecord | null = null;
  const next = all.map((g) => {
    if (g.bookingId !== bookingId) return g;
    updatedRecord = { ...g, status };
    return updatedRecord;
  });
  if (updatedRecord) {
    await writeAllGuests(next);
  }
  return updatedRecord;
}

export async function toggleGuestCheckIn(
  bookingId: string,
  checkedInBy?: string,
  forceValue?: boolean,
): Promise<EventGuestRecord | null> {
  const all = await readAllGuests();
  let updatedRecord: EventGuestRecord | null = null;
  const next = all.map((g) => {
    if (g.bookingId !== bookingId) return g;
    const shouldCheckIn = forceValue ?? !g.checkedInAt;
    updatedRecord = {
      ...g,
      checkedInAt: shouldCheckIn ? new Date().toISOString() : undefined,
      checkedInBy: shouldCheckIn ? checkedInBy : undefined,
    };
    return updatedRecord;
  });

  if (updatedRecord) {
    await writeAllGuests(next);
    const token = await getToken().catch(() => null);
    if (token) {
      void api
        .post(`/api/v1/bookings/${encodeURIComponent(bookingId)}/check-in`, {
          checked_in: Boolean((updatedRecord as EventGuestRecord).checkedInAt),
        })
        .catch(() => {});
    }
  }
  return updatedRecord;
}

export async function scanTicketAtDoor(
  eventId: string,
  rawQrOrCode: string,
  scannedBy?: string,
): Promise<CheckInScanOutcome> {
  const token = await getToken().catch(() => null);
  if (token && eventId) {
    try {
      const res = await api.post<{
        outcome: string;
        scanned_event_id?: string | null;
        ticket_code?: string | null;
        pass?: {
          id: string;
          event_id: string;
          ticket_code: string;
          qr_payload: string;
          tier_id: string | null;
          tier_name: string;
          table_id: string | null;
          table_label: string | null;
          section_id?: string | null;
          section_name?: string | null;
          row_label?: string | null;
          seat_label?: string | null;
          booking_ref?: string | null;
          payment_status?: string | null;
          attendee_name: string;
          attendee_email: string | null;
          unit_price_minor: string;
          currency: string;
          status: string;
          checked_in_at: string | null;
          checked_in_by: string | null;
          created_at: string;
        } | null;
      }>(`/api/v1/events/${encodeURIComponent(eventId)}/check-in`, {
        qr_payload: rawQrOrCode.trim(),
      });

      if (res?.outcome === "wrong_event") {
        return {
          kind: "wrong_event",
          scannedEventId: res.scanned_event_id ?? "",
          ticketCode: res.ticket_code ?? rawQrOrCode,
        };
      }
      if (res?.outcome === "not_found") {
        return { kind: "not_found", raw: rawQrOrCode };
      }
      if (res?.pass) {
        const price = Number(res.pass.unit_price_minor || 0);
        const guest: EventGuestRecord = {
          bookingId: res.pass.id,
          eventId: res.pass.event_id,
          ticketCode: res.pass.ticket_code,
          qrPayload: res.pass.qr_payload,
          tierId: res.pass.tier_id ?? (price > 0 ? "general" : "free-rsvp"),
          tierName: res.pass.tier_name,
          quantity: 1,
          unitPrice: price,
          totalPrice: price,
          currency: res.pass.currency || "RWF",
          attendeeName: res.pass.attendee_name,
          attendeeEmail: res.pass.attendee_email ?? undefined,
          paymentMethod: price > 0 ? "mtn_momo" : "free",
          status: res.pass.status.toLowerCase() === "cancelled" ? "cancelled" : "confirmed",
          purchasedAt: res.pass.created_at,
          checkedInAt: res.pass.checked_in_at ?? undefined,
          checkedInBy: res.pass.checked_in_by ?? undefined,
          tableId: res.pass.table_id ?? undefined,
          tableLabel: res.pass.table_label ?? undefined,
        };
        if (res.outcome === "checked_in") return { kind: "checked_in", guest };
        if (res.outcome === "already_checked_in") return { kind: "already_checked_in", guest };
        if (res.outcome === "cancelled") return { kind: "cancelled", guest };
      }
    } catch (err) {
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
        return {
          kind: "rejected",
          reason: err.message || "Ticket verification failed.",
        };
      }
    }
  }

  const parsed = parseTicketQrPayload(rawQrOrCode);
  if (!parsed) {
    return { kind: "not_found", raw: rawQrOrCode };
  }
  if (parsed.eventId && parsed.eventId !== eventId) {
    return {
      kind: "wrong_event",
      scannedEventId: parsed.eventId,
      ticketCode: parsed.ticketCode,
    };
  }

  const all = await readAllGuests();
  const match = all.find(
    (g) =>
      g.eventId === eventId &&
      g.ticketCode.toUpperCase() === parsed.ticketCode.toUpperCase(),
  );
  if (!match) {
    return { kind: "not_found", raw: parsed.ticketCode };
  }
  if (match.status === "cancelled") {
    return { kind: "cancelled", guest: match };
  }
  if (match.status === "pending") {
    return { kind: "pending_approval", guest: match };
  }
  if (match.checkedInAt) {
    return { kind: "already_checked_in", guest: match };
  }

  const updated = await toggleGuestCheckIn(match.bookingId, scannedBy, true);
  return { kind: "checked_in", guest: updated ?? match };
}
