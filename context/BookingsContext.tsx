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
import { api, getToken } from "@/utils/apiClient";

export interface Booking {
  id: string;
  eventId: string;
  eventTitle: string;
  eventDate: string;
  eventTime: string;
  eventLocation: string;
  eventImage: string;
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
  /** Optional assigned table / booth / zone from the 2D/3D venue map. */
  tableId?: string;
  tableLabel?: string;
}

export type AddBookingInput = Omit<
  Booking,
  "id" | "purchasedAt" | "ticketCode" | "status"
> & {
  /** Override initial status (e.g. `"pending"` when host approval is required). */
  initialStatus?: "confirmed" | "pending";
};

interface BookingsContextType {
  bookings: Booking[];
  isLoading: boolean;
  addBooking: (booking: AddBookingInput) => Promise<Booking>;
  addBookings: (bookings: AddBookingInput[]) => Promise<Booking[]>;
  cancelBooking: (bookingId: string) => Promise<void>;
  updateBookingStatus: (
    bookingId: string,
    status: "confirmed" | "pending" | "cancelled",
  ) => Promise<void>;
  getBooking: (bookingId: string) => Booking | undefined;
  hasBookedEvent: (eventId: string) => boolean;
  refreshBookings: () => Promise<void>;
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
      // The backend has no bookings endpoint yet, so bookings stay on-device.
      await loadLocal();
      lastFetch.current = Date.now();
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

      for (let i = 0; i < inputs.length; i++) {
        const { initialStatus, ...bookingData } = inputs[i];
        let issued: Booking | null = null;
        if (token) {
          try {
            const data = await api.post<{ booking: Booking }>("/bookings", {
              ...bookingData,
              status: initialStatus,
            });
            issued = {
              ...bookingData,
              ...data.booking,
              qrPayload:
                data.booking.qrPayload ||
                buildTicketQrPayload(data.booking.eventId, data.booking.ticketCode),
            };
          } catch {
            // Fall back to local issuance until backend /bookings checkout ships.
          }
        }
        if (!issued) {
          const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
          const ticketCode = `EVT-${(baseTs + i).toString(36).toUpperCase().slice(-5)}-${suffix}`;
          issued = {
            ...bookingData,
            id: `${baseTs + i}-${suffix.toLowerCase()}`,
            ticketCode,
            qrPayload: buildTicketQrPayload(bookingData.eventId, ticketCode),
            status: initialStatus ?? "confirmed",
            purchasedAt: new Date().toISOString(),
          };
        }
        created.push(issued);
        await recordGuestFromBooking(issued);
      }

      const updated = [...created, ...bookings];
      setBookings(updated);
      await saveLocal(updated);
      return created;
    },
    [bookings, saveLocal],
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
          await api.delete(`/bookings/${bookingId}`);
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
