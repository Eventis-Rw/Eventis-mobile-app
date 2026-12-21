import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { useAuth } from "@/context/AuthContext";
import {
  buildTicketQrPayload,
  recordGuestFromBooking,
  updateGuestStatus,
  type TicketPaymentMethod,
} from "@/services/ticketingService";
import { releaseVenueTableBooking } from "@/services/venueLayoutService";
import { api, ApiError, getToken } from "@/utils/apiClient";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface TicketPalette {
  bgDeep: string;
  bgPanel: string;
  accentPrimary: string;
  accentSecondary: string;
  textOnPrimary: string;
  textOnSecondary: string;
}

export interface Booking {
  id: string;
  eventId: string;
  eventTitle: string;
  eventDate: string;
  eventTime: string;
  eventLocation: string;
  eventImage: string;
  /** Event banner-derived ticket branding palette synced from the backend. */
  ticketPalette?: TicketPalette;
  userId: string;
  status: "confirmed" | "pending" | "cancelled";
  ticketCode: string;
  quantity: number;
  totalPrice: number;
  currency: string;
  purchasedAt: string;
  isPaid: boolean;
  /** Optional Luma ticketing metadata. */
  tierId?: string;
  tierName?: string;
  unitPrice?: number;
  attendeeName?: string;
  attendeeEmail?: string;
  attendeePhone?: string;
  paymentMethod?: TicketPaymentMethod;
  paymentRef?: string;
  checkedInAt?: string;
  checkedInBy?: string;
  qrPayload?: string;
  /** Shared order reference when multiple individual guest passes are bought together. */
  orderId?: string;
  /** Optional assigned section, table, row & seat from the 2D/3D venue map. */
  tableId?: string;
  tableLabel?: string;
  sectionId?: string;
  sectionName?: string;
  rowLabel?: string;
  seatId?: string;
  seatLabel?: string;
  /** Optional assigned venue entrance/gate range (e.g. "VIP Entrance (Gates 1-5)"). */
  assignedGateLabel?: string;
}

export type AddBookingInput = Omit<
  Booking,
  "id" | "purchasedAt" | "ticketCode" | "status"
> & {
  /** Override initial status (e.g. `"pending"` when host approval is required). */
  initialStatus?: "confirmed" | "pending";
  /** Optional 10-minute atomic table/tier hold ID from `/events/:id/table-holds`. */
  holdId?: string;
  /** Client idempotency key to prevent duplicate bookings on retries. */
  idempotencyKey?: string;
};

export interface OrderStatusResult {
  orderId: string;
  status: "confirmed" | "pending" | "cancelled";
  bookings: Booking[];
  paymentRef?: string;
  message?: string;
}

interface BookingsContextType {
  bookings: Booking[];
  isLoading: boolean;
  addBooking: (booking: AddBookingInput) => Promise<Booking>;
  addBookings: (bookings: AddBookingInput[]) => Promise<Booking[]>;
  checkOrderStatus: (
    orderId: string,
    fallback?: Partial<AddBookingInput>,
  ) => Promise<OrderStatusResult>;
  cancelBooking: (bookingId: string) => Promise<void>;
  updateBookingStatus: (
    bookingId: string,
    status: "confirmed" | "pending" | "cancelled",
  ) => Promise<void>;
  getBooking: (bookingId: string) => Booking | undefined;
  hasBookedEvent: (eventId: string) => boolean;
  refreshBookings: () => Promise<void>;
}

interface ApiTicketOrderWire {
  id: string;
  order_code: string;
  event_id: string;
  user_id: string;
  tier_id: string | null;
  tier_name: string;
  table_id: string | null;
  table_label: string | null;
  quantity: number;
  unit_price_minor: string;
  total_price_minor: string;
  currency: string;
  payment_method: string;
  delivery_email: string | null;
  attendee_phone: string | null;
  status: string;
  created_at: string;
}

interface ApiTicketPassWire {
  id: string;
  order_id: string;
  event_id: string;
  user_id: string;
  tier_id: string | null;
  tier_name: string;
  table_id: string | null;
  table_label: string | null;
  section_id?: string | null;
  section_name?: string | null;
  row_label?: string | null;
  seat_id?: string | null;
  seat_label?: string | null;
  ticket_code: string;
  qr_payload: string;
  attendee_name: string;
  attendee_email: string | null;
  unit_price_minor: string;
  currency: string;
  status: string;
  checked_in_at: string | null;
  checked_in_by: string | null;
  created_at: string;
}

interface ApiTicketPaletteWire {
  bg_deep: string;
  bg_panel: string;
  accent_primary: string;
  accent_secondary: string;
  text_on_primary: string;
  text_on_secondary: string;
}

interface ApiTicketPassWithEventWire extends ApiTicketPassWire {
  order_code?: string;
  payment_method?: string;
  assigned_gate_label?: string | null;
  event?: {
    event_id: string;
    title: string;
    start_date: string;
    time: string;
    location: string;
    cover_image: string | null;
    ticket_palette?: ApiTicketPaletteWire;
  };
}

interface ApiCheckoutResponse {
  order: ApiTicketOrderWire;
  passes: ApiTicketPassWire[];
  payment_intent?: {
    id: string;
    reference: string;
    status: string;
  } | null;
  message?: string;
}

function mapApiPassStatus(status: string): "confirmed" | "pending" | "cancelled" {
  const s = status.toLowerCase();
  if (s === "cancelled" || s === "failed" || s === "expired") return "cancelled";
  if (s === "pending" || s === "pending_payment") return "pending";
  return "confirmed";
}

function mapApiPassToBooking(
  pass: ApiTicketPassWithEventWire,
  fallback?: Partial<AddBookingInput>,
): Booking {
  const unitPrice = Number(pass.unit_price_minor || 0);
  const paymentMethodRaw = (pass.payment_method ?? fallback?.paymentMethod ?? "").toLowerCase();
  const paymentMethod: TicketPaymentMethod =
    paymentMethodRaw === "airtel_money"
      ? "airtel_money"
      : paymentMethodRaw === "mtn_momo"
        ? "mtn_momo"
        : paymentMethodRaw === "card"
          ? "card"
          : unitPrice > 0
            ? "mtn_momo"
            : "free";

  const rawPalette = pass.event?.ticket_palette;
  const ticketPalette: TicketPalette | undefined = rawPalette
    ? {
        bgDeep: rawPalette.bg_deep,
        bgPanel: rawPalette.bg_panel,
        accentPrimary: rawPalette.accent_primary,
        accentSecondary: rawPalette.accent_secondary,
        textOnPrimary: rawPalette.text_on_primary,
        textOnSecondary: rawPalette.text_on_secondary,
      }
    : fallback?.ticketPalette;

  return {
    id: pass.id,
    orderId: pass.order_id,
    eventId: pass.event_id,
    eventTitle: pass.event?.title ?? fallback?.eventTitle ?? "Event",
    eventDate: pass.event?.start_date ?? fallback?.eventDate ?? "",
    eventTime: pass.event?.time ?? fallback?.eventTime ?? "",
    eventLocation: pass.event?.location ?? fallback?.eventLocation ?? "",
    eventImage: pass.event?.cover_image ?? fallback?.eventImage ?? "",
    ticketPalette,
    userId: pass.user_id,
    status: mapApiPassStatus(pass.status),
    ticketCode: pass.ticket_code,
    qrPayload: pass.qr_payload || buildTicketQrPayload(pass.event_id, pass.ticket_code),
    quantity: 1,
    unitPrice,
    totalPrice: unitPrice,
    currency: pass.currency || fallback?.currency || "RWF",
    purchasedAt: pass.created_at,
    isPaid: unitPrice > 0 || Boolean(fallback?.isPaid),
    tierId: pass.tier_id ?? fallback?.tierId,
    tierName: pass.tier_name || fallback?.tierName,
    assignedGateLabel: pass.assigned_gate_label ?? fallback?.assignedGateLabel ?? undefined,
    attendeeName: pass.attendee_name || fallback?.attendeeName,
    attendeeEmail: pass.attendee_email ?? fallback?.attendeeEmail,
    attendeePhone: fallback?.attendeePhone,
    paymentMethod,
    paymentRef: pass.order_code ?? fallback?.paymentRef,
    checkedInAt: pass.checked_in_at ?? undefined,
    checkedInBy: pass.checked_in_by ?? undefined,
    tableId: pass.table_id ?? fallback?.tableId,
    tableLabel: pass.table_label ?? fallback?.tableLabel,
    sectionId: pass.section_id ?? fallback?.sectionId,
    sectionName: pass.section_name ?? fallback?.sectionName,
    rowLabel: pass.row_label ?? fallback?.rowLabel,
    seatId: pass.seat_id ?? fallback?.seatId,
    seatLabel: pass.seat_label ?? fallback?.seatLabel,
  };
}

const BookingsContext = createContext<BookingsContextType | null>(null);
const STORAGE_KEY = "@eventis_bookings_v2";

export function BookingsProvider({ children }: { children: React.ReactNode }) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const lastFetch = useRef<number>(0);
  const { user, isLoading: authLoading } = useAuth();
  const userId = user?.id;
  const userIdRef = useRef(userId);
  userIdRef.current = userId;

  const loadLocal = useCallback(async () => {
    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY);
      // The cache is shared on the device, so only show the signed-in user's bookings.
      if (stored) setBookings((JSON.parse(stored) as Booking[]).filter((b) => b.userId === userIdRef.current));
    } catch {}
  }, []);

  const saveLocal = useCallback(async (list: Booking[]) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {}
  }, []);

  const refreshBookings = useCallback(async () => {
    if (Date.now() - lastFetch.current < 5000) return;
    const token = await getToken();
    if (!token) return;
    setIsLoading(true);
    try {
      const res = await api.get<{ passes?: ApiTicketPassWithEventWire[] }>("/api/v1/bookings/me");
      if (Array.isArray(res?.passes)) {
        const remote = res.passes.map((p) => mapApiPassToBooking(p));
        const remoteIds = new Set(remote.map((b) => b.id));
        const remoteOrderIds = new Set(
          remote.map((b) => b.orderId).filter((id): id is string => Boolean(id)),
        );
        const storedRaw = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
        const localMine = storedRaw
          ? (JSON.parse(storedRaw) as Booking[]).filter(
              (b) =>
                b.userId === userIdRef.current &&
                !remoteIds.has(b.id) &&
                !(b.orderId && remoteOrderIds.has(b.orderId)),
            )
          : [];
        const merged = [...remote, ...localMine];
        setBookings(merged);
        await saveLocal(merged);
      } else {
        await loadLocal();
      }
      lastFetch.current = Date.now();
    } catch {
      await loadLocal();
    } finally {
      setIsLoading(false);
    }
  }, [loadLocal, saveLocal]);

  // Load for whoever is signed in, and reload when that changes. Signing out
  // must not leave the last user's bookings in memory for the next person.
  useEffect(() => {
    if (authLoading) return;
    setBookings([]);
    lastFetch.current = 0;
    if (!userId) return;
    (async () => {
      await loadLocal();
      await refreshBookings();
    })();
  }, [authLoading, userId, loadLocal, refreshBookings]);

  const addBookings = useCallback(
    async (inputs: AddBookingInput[]): Promise<Booking[]> => {
      if (!inputs.length) return [];
      const token = await getToken();
      const created: Booking[] = [];
      const baseTs = Date.now();
      const first = inputs[0];

      if (token && first && UUID_PATTERN.test(first.eventId)) {
        try {
          const guestNames = inputs
            .map((item) => item.attendeeName?.trim() || "")
            .filter((name) => name.length > 0);
          const deliveryEmail = first.attendeeEmail?.trim() || user?.email?.trim() || undefined;
          const attendeePhone = first.attendeePhone?.trim() || undefined;
          const paymentMethod = first.isPaid
            ? first.paymentMethod === "airtel_money"
              ? "airtel_money"
              : "mtn_momo"
            : "free";

          const seatIds = inputs
            .map((item) => item.seatId)
            .filter((s): s is string => Boolean(s));
          const seatLabels = inputs
            .map((item) => item.seatLabel)
            .filter((s): s is string => Boolean(s));
          const data = await api.post<ApiCheckoutResponse>("/api/v1/bookings", {
            event_id: first.eventId,
            ...(first.tierId ? { tier_id: first.tierId } : {}),
            ...(first.tableId ? { table_id: first.tableId } : {}),
            ...(first.sectionId ? { section_id: first.sectionId } : {}),
            ...(first.sectionName ? { section_name: first.sectionName } : {}),
            ...(seatIds.length > 0 ? { seat_ids: seatIds } : {}),
            ...(seatLabels.length > 0 ? { seat_labels: seatLabels } : {}),
            ...(first.holdId ? { hold_id: first.holdId } : {}),
            ...(first.idempotencyKey ? { idempotency_key: first.idempotencyKey } : {}),
            quantity: inputs.length > 1 ? inputs.length : Math.max(1, first.quantity || 1),
            ...(first.attendeeName?.trim() ? { attendee_name: first.attendeeName.trim() } : {}),
            ...(guestNames.length > 0 ? { guest_names: guestNames } : {}),
            ...(deliveryEmail ? { delivery_email: deliveryEmail } : {}),
            ...(attendeePhone ? { attendee_phone: attendeePhone } : {}),
            payment_method: paymentMethod,
          });

          if (Array.isArray(data?.passes) && data.passes.length > 0) {
            for (let i = 0; i < data.passes.length; i++) {
              const pass = data.passes[i];
              const fallback = inputs[i] ?? first;
              const mapped = mapApiPassToBooking(
                {
                  ...pass,
                  order_code: data.order?.order_code,
                  payment_method: data.order?.payment_method,
                },
                fallback,
              );
              created.push(mapped);
              await recordGuestFromBooking(mapped);
            }
          } else if (data?.order) {
            // Paid order awaiting Mobile Money approval on user's phone.
            for (let i = 0; i < inputs.length; i++) {
              const { initialStatus: _ignored, holdId: _hold, idempotencyKey: _idem, ...bookingData } = inputs[i];
              const pendingBooking: Booking = {
                ...bookingData,
                id: inputs.length === 1 ? data.order.id : `${data.order.id}-${i + 1}`,
                orderId: data.order.id,
                ticketCode: data.order.order_code,
                qrPayload: buildTicketQrPayload(data.order.event_id, data.order.order_code),
                status: mapApiPassStatus(data.order.status),
                paymentRef: data.payment_intent?.reference ?? data.order.order_code,
                purchasedAt: data.order.created_at,
                tableId: data.order.table_id ?? bookingData.tableId,
                tableLabel: data.order.table_label ?? bookingData.tableLabel,
              };
              created.push(pendingBooking);
              await recordGuestFromBooking(pendingBooking);
            }
          }
        } catch (err) {
          // Never swallow real server rejections (4xx/5xx) or fake a paid ticket offline.
          if (err instanceof ApiError) {
            throw err;
          }
          if (first.isPaid) {
            throw new Error(
              "Unable to reach the payment server. Check your internet connection and try again.",
            );
          }
          // Free RSVP offline fallback only when unreachable.
        }
      } else if (first?.isPaid && UUID_PATTERN.test(first.eventId)) {
        throw new Error("Please sign in to purchase paid tickets.");
      }

      if (created.length === 0) {
        for (let i = 0; i < inputs.length; i++) {
          const { initialStatus, holdId: _hold, idempotencyKey: _idem, ...bookingData } = inputs[i];
          const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
          const ticketCode = `EVT-${(baseTs + i).toString(36).toUpperCase().slice(-5)}-${suffix}`;
          const issued: Booking = {
            ...bookingData,
            id: `${baseTs + i}-${suffix.toLowerCase()}`,
            ticketCode,
            qrPayload: buildTicketQrPayload(bookingData.eventId, ticketCode),
            status: initialStatus ?? "confirmed",
            purchasedAt: new Date().toISOString(),
          };
          created.push(issued);
          await recordGuestFromBooking(issued);
        }
      }

      setBookings((prev) => {
        const createdIds = new Set(created.map((b) => b.id));
        const next = [...created, ...prev.filter((b) => !createdIds.has(b.id))];
        void saveLocal(next);
        return next;
      });
      return created;
    },
    [saveLocal, user?.email],
  );

  const checkOrderStatus = useCallback(
    async (
      orderId: string,
      fallback?: Partial<AddBookingInput>,
    ): Promise<OrderStatusResult> => {
      const data = await api.get<ApiCheckoutResponse>(
        `/api/v1/bookings/orders/${encodeURIComponent(orderId)}/status`,
      );
      const mappedStatus = mapApiPassStatus(data?.order?.status ?? "pending");
      const paymentRef = data?.payment_intent?.reference ?? data?.order?.order_code;

      if (Array.isArray(data?.passes) && data.passes.length > 0) {
        const confirmed: Booking[] = [];
        for (const pass of data.passes) {
          const mapped = mapApiPassToBooking(
            {
              ...pass,
              order_code: data.order?.order_code,
              payment_method: data.order?.payment_method,
            },
            fallback,
          );
          confirmed.push(mapped);
          await recordGuestFromBooking(mapped);
        }
        setBookings((prev) => {
          const confirmedIds = new Set(confirmed.map((b) => b.id));
          const withoutPlaceholders = prev.filter(
            (b) => b.orderId !== orderId && !confirmedIds.has(b.id),
          );
          const next = [...confirmed, ...withoutPlaceholders];
          void saveLocal(next);
          return next;
        });
        return {
          orderId,
          status: "confirmed",
          bookings: confirmed,
          paymentRef,
          message: data?.message,
        };
      }

      if (mappedStatus === "cancelled") {
        setBookings((prev) => {
          const next = prev.map((b) =>
            b.orderId === orderId ? { ...b, status: "cancelled" as const } : b,
          );
          void saveLocal(next);
          return next;
        });
      }

      return {
        orderId,
        status: mappedStatus,
        bookings: [],
        paymentRef,
        message: data?.message,
      };
    },
    [saveLocal],
  );

  const addBooking = useCallback(
    async (bookingInput: AddBookingInput): Promise<Booking> => {
      const [first] = await addBookings([bookingInput]);
      return first;
    },
    [addBookings],
  );

  const updateBookingStatus = useCallback(
    async (bookingId: string, status: "confirmed" | "pending" | "cancelled") => {
      const updated = bookings.map((b) =>
        b.id === bookingId ? { ...b, status } : b,
      );
      setBookings(updated);
      await saveLocal(updated);
      await updateGuestStatus(bookingId, status);
    },
    [bookings, saveLocal],
  );

  const cancelBooking = useCallback(
    async (bookingId: string) => {
      const target = bookings.find((b) => b.id === bookingId);
      const token = await getToken();
      if (token) {
        try {
          await api.delete(`/api/v1/bookings/${encodeURIComponent(bookingId)}`);
        } catch {}
      }
      const updated = bookings.map((b) =>
        b.id === bookingId ? { ...b, status: "cancelled" as const } : b,
      );
      setBookings(updated);
      await saveLocal(updated);
      await updateGuestStatus(bookingId, "cancelled");
      if (target?.tableId) {
        await releaseVenueTableBooking(target.eventId, target.tableId, target.quantity);
      }
    },
    [bookings, saveLocal],
  );

  const getBooking = useCallback(
    (bookingId: string) => bookings.find((b) => b.id === bookingId),
    [bookings]
  );

  const hasBookedEvent = useCallback(
    (eventId: string) =>
      bookings.some((b) => b.eventId === eventId && b.status !== "cancelled"),
    [bookings]
  );

  return (
    <BookingsContext.Provider
      value={{
        bookings,
        isLoading,
        addBooking,
        addBookings,
        checkOrderStatus,
        cancelBooking,
        updateBookingStatus,
        getBooking,
        hasBookedEvent,
        refreshBookings,
      }}
    >
      {children}
    </BookingsContext.Provider>
  );
}

export function useBookings() {
  const ctx = useContext(BookingsContext);
  if (!ctx) throw new Error("useBookings must be used within BookingsProvider");
  return ctx;
}
