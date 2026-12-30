import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { BlurredSheetModal, BlurredSheetSurface } from "@/components/BlurredSheet";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { QrCodeSvg } from "@/components/ticketing/QrCodeSvg";
import { VenueMapCanvas } from "@/components/ticketing/VenueMapCanvas";
import { VenueSeatListSelector } from "@/components/ticketing/VenueSeatListSelector";
import { VenueStatusLegend } from "@/components/ticketing/VenueStatusLegend";
import { formatEventLocation } from "@/constants/eventPresentation";
import type { Event } from "@/constants/events";
import { useAuth } from "@/context/AuthContext";
import { useBookings, type Booking } from "@/context/BookingsContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { downloadTicketPdf } from "@/services/ticketPdfService";
import {
  remainingSpots,
  validateRwandaMomoPhone,
  type EventTicketingConfig,
  type TicketPaymentMethod,
  type TicketTier,
} from "@/services/ticketingService";
import {
  availableSeatsForItem,
  createTableHold,
  isVenueItemSoldOut,
  markVenueTableBooked,
  releaseTableHold,
  sanitizeVenueLayoutForCustomer,
  type TableHold,
  type VenueItem,
  type VenueLayout,
} from "@/services/venueLayoutService";
import { generateSeatsForItem, resolveEffectiveItemPrice } from "@/utils/venueGeometry";
import {
  hapticLight,
  hapticRefreshDone,
  hapticTick,
  hapticWarning,
} from "@/utils/haptics";

type SheetStep = "select" | "checkout" | "awaiting_payment" | "confirmed";
type PaidMethod = "mtn_momo" | "airtel_money";

const BOILERPLATE_TIER_DESCS = new Set([
  "standard event access & digital qr pass",
  "standard entry to the event",
  "free spot reservation with digital qr pass",
]);

function isCustomTierDesc(desc?: string): boolean {
  const cleaned = desc?.trim().toLowerCase() ?? "";
  return cleaned.length > 0 && !BOILERPLATE_TIER_DESCS.has(cleaned);
}

interface CheckoutCartLine {
  id: string;
  kind: "venue" | "ga";
  label: string;
  tierId: string;
  tierName: string;
  tableId?: string;
  tableLabel?: string;
  sectionId?: string;
  sectionName?: string;
  rowLabel?: string;
  seatIds?: string[];
  seatLabels?: string[];
  isWholeTable: boolean;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  currency: string;
}

interface LumaCheckoutSheetProps {
  visible: boolean;
  event: Event;
  config: EventTicketingConfig;
  /** Optional 2D/3D venue layout enabling interactive table/zone selection. */
  venueLayout?: VenueLayout | null;
  /** Optional table/zone pre-selected from the event page inline 2D/3D preview. */
  initialTableId?: string | null;
  /** Optional seats pre-selected with `initialTableId`; seats taken meanwhile are dropped. */
  initialSeatIds?: string[];
  onClose: () => void;
  onOpenTicket: (bookingId: string) => void;
  onBooked?: (booking: Booking) => void;
}

const PAID_METHODS: ReadonlyArray<{
  id: PaidMethod;
  label: string;
  sub: string;
  dot: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
}> = [
  {
    id: "mtn_momo",
    label: "MTN MoMo",
    sub: "078 / 079 instant push",
    dot: "#FFCC00",
    icon: "phone-portrait-outline",
  },
  {
    id: "airtel_money",
    label: "Airtel Money",
    sub: "072 / 073 instant push",
    dot: "#EF4444",
    icon: "phone-portrait-outline",
  },
];

export function LumaCheckoutSheet({
  visible,
  event,
  config,
  venueLayout,
  initialTableId = null,
  initialSeatIds,
  onClose,
  onOpenTicket,
  onBooked,
}: LumaCheckoutSheetProps) {
  const insets = useAppSafeAreaInsets();
  const { user } = useAuth();
  const { addBookings, checkOrderStatus } = useBookings();

  const safeVenueLayout = useMemo(
    () => (venueLayout ? sanitizeVenueLayoutForCustomer(venueLayout) : null),
    [venueLayout],
  );
  const bookableTables = useMemo(
    () => (safeVenueLayout ? safeVenueLayout.items.filter((i) => i.bookable && i.visible !== false) : []),
    [safeVenueLayout],
  );
  const venueAvailable = Boolean(event.isPaid && safeVenueLayout && bookableTables.length > 0);
  const supportsMixedSelection = Boolean(
    venueAvailable &&
      config.tiers.length > 0 &&
      (config.seatingType === "mixed" || !config.seatingType),
  );

  const [selectionSource, setSelectionSource] = useState<"venue" | "ga">("venue");
  const [venueDisplayMode, setVenueDisplayMode] = useState<"map" | "list">("map");
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [selectedSeatIds, setSelectedSeatIds] = useState<string[]>([]);
  const [cartLines, setCartLines] = useState<CheckoutCartLine[]>([]);
  const extraHoldsRef = useRef<TableHold[]>([]);
  const hasVenueMap = venueAvailable && selectionSource === "venue";

  const venueCategories = useMemo(() => {
    const names = new Set<string>();
    for (const item of bookableTables) {
      const cat = item.ticketCategoryName?.trim();
      if (cat) names.add(cat);
    }
    return Array.from(names);
  }, [bookableTables]);

  const filteredVenueLayout = useMemo(() => {
    if (!safeVenueLayout || !categoryFilter) return safeVenueLayout;
    const target = categoryFilter.toLowerCase();
    return {
      ...safeVenueLayout,
      items: safeVenueLayout.items.map((item) => {
        if (!item.bookable) return item;
        const cat = (item.ticketCategoryName || item.ticketCategoryPreset || "Regular").toLowerCase();
        return cat === target ? item : { ...item, visible: false };
      }),
    };
  }, [safeVenueLayout, categoryFilter]);

  const [step, setStep] = useState<SheetStep>("select");
  const [selectedTierId, setSelectedTierId] = useState<string>("");
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);

  const [guestNames, setGuestNames] = useState<string[]>([""]);
  const [attendeeEmail, setAttendeeEmail] = useState("");
  const [attendeePhone, setAttendeePhone] = useState("");

  const [paymentMethod, setPaymentMethod] = useState<PaidMethod>("mtn_momo");
  const [momoPhone, setMomoPhone] = useState("");
  const [activeHold, setActiveHold] = useState<TableHold | null>(null);
  const [holdSecondsLeft, setHoldSecondsLeft] = useState(0);
  const [holdingBusy, setHoldingBusy] = useState(false);

  const [pendingOrder, setPendingOrder] = useState<{
    orderId: string;
    paymentRef?: string;
    phone: string;
    method: PaidMethod;
    amount: number;
    currency: string;
    tableId?: string;
    guestCount: number;
  } | null>(null);
  const [checkingPayment, setCheckingPayment] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedBookings, setIssuedBookings] = useState<Booking[]>([]);
  const [activePassIndex, setActivePassIndex] = useState(0);
  const [copied, setCopied] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const wasVisibleRef = useRef(false);
  const activeHoldRef = useRef<TableHold | null>(null);
  activeHoldRef.current = activeHold;

  // Release any unconsumed atomic table holds when closing the sheet
  const releaseActiveHold = () => {
    const hold = activeHoldRef.current;
    if (hold) {
      activeHoldRef.current = null;
      setActiveHold(null);
      setHoldSecondsLeft(0);
      void releaseTableHold(hold.id);
    }
    if (extraHoldsRef.current.length > 0) {
      const extras = extraHoldsRef.current;
      extraHoldsRef.current = [];
      extras.forEach((h) => void releaseTableHold(h.id));
    }
  };

  const handleClose = () => {
    if (busy) return;
    if (step !== "confirmed" && step !== "awaiting_payment") {
      releaseActiveHold();
    }
    onClose();
  };

  const isDirectFreeRsvp = useMemo(() => {
    if (venueAvailable || config.tiers.length > 1) return false;
    const onlyTier = config.tiers[0];
    if (!onlyTier || onlyTier.price > 0) return false;
    const rem = remainingSpots(onlyTier);
    return rem === null || rem > 0;
  }, [venueAvailable, config.tiers]);

  // Reset state ONLY when the sheet transitions closed -> open so live config
  // refreshes after booking never wipe the confirmed QR pass step.
  useEffect(() => {
    const justOpened = visible && !wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (!justOpened) return;
    const firstAvailable =
      config.tiers.find((t) => {
        const rem = remainingSpots(t);
        return rem === null || rem > 0;
      }) ?? config.tiers[0];
    setSelectedTierId(firstAvailable?.id ?? "");
    const preferredTable = initialTableId
      ? bookableTables.find((t) => t.id === initialTableId && !isVenueItemSoldOut(t))
      : undefined;
    const firstOpenTable =
      preferredTable ??
      bookableTables.find((t) => !isVenueItemSoldOut(t)) ??
      bookableTables[0] ??
      null;
    setSelectedTableId(firstOpenTable?.id ?? null);
    const preferredSeatPool = preferredTable
      ? preferredTable.seatMap && preferredTable.seatMap.length > 0
        ? preferredTable.seatMap
        : generateSeatsForItem(preferredTable)
      : [];
    const preferredSeatIds =
      preferredTable?.bookMode === "seat"
        ? (initialSeatIds ?? []).filter((id) =>
            preferredSeatPool.some((s) => s.id === id && s.status === "available"),
          )
        : [];
    setSelectedSeatIds(preferredSeatIds);
    setCartLines([]);
    extraHoldsRef.current = [];
    setCategoryFilter(null);
    setSelectionSource(venueAvailable ? "venue" : "ga");
    setVenueDisplayMode("map");
    const minInitQty =
      firstOpenTable && firstOpenTable.bookMode === "variable"
        ? Math.max(1, firstOpenTable.minOccupancy ?? 1)
        : 1;
    setQuantity(Math.max(minInitQty, preferredSeatIds.length));
    setStep(isDirectFreeRsvp ? "checkout" : "select");
    setGuestNames([user?.username ?? ""]);
    setAttendeeEmail(user?.email ?? "");
    const cleanPhone = (user?.phone ?? "").replace(/^\+250/, "0");
    setAttendeePhone(cleanPhone);
    setMomoPhone(cleanPhone);
    setActiveHold(null);
    setHoldSecondsLeft(0);
    setHoldingBusy(false);
    setPendingOrder(null);
    setCheckingPayment(false);
    setError(null);
    setBusy(false);
    setIssuedBookings([]);
    setActivePassIndex(0);
    setCopied(false);
  }, [visible, config.tiers, isDirectFreeRsvp, user?.username, user?.email, user?.phone]);

  // Countdown timer for active 10-minute table hold
  useEffect(() => {
    if (!activeHold || step !== "checkout") return;
    const tick = () => {
      const secs = Math.max(0, Math.floor((Date.parse(activeHold.expiresAt) - Date.now()) / 1000));
      setHoldSecondsLeft(secs);
      if (secs <= 0) {
        setActiveHold(null);
        setError("Your 10-minute reservation hold expired. Please re-select your table.");
        setStep("select");
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [activeHold, step]);

  // Poll live order status every 3s while awaiting Mobile Money PIN confirmation
  useEffect(() => {
    if (!visible || step !== "awaiting_payment" || !pendingOrder) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await checkOrderStatus(pendingOrder.orderId, {
          eventId: event.id,
          eventTitle: event.title,
          eventDate: event.date,
          eventTime: event.time,
          eventLocation: formatEventLocation(event),
          eventImage: event.image,
          currency: pendingOrder.currency,
          isPaid: true,
          paymentMethod: pendingOrder.method,
        });
        if (cancelled) return;
        if (res.status === "confirmed" && res.bookings.length > 0) {
          if (pendingOrder.tableId) {
            await markVenueTableBooked(event.id, pendingOrder.tableId, pendingOrder.guestCount);
          }
          hapticRefreshDone();
          setIssuedBookings(res.bookings);
          setActivePassIndex(0);
          setPendingOrder(null);
          setStep("confirmed");
          if (res.bookings[0]) onBooked?.(res.bookings[0]);
        } else if (res.status === "cancelled") {
          hapticWarning();
          setError(
            res.message ||
              "Payment was declined or timed out. Check your Mobile Money balance and try again.",
          );
          setPendingOrder(null);
          setStep("checkout");
        }
      } catch {
        // Transient network hiccup — keep polling cleanly
      }
    };
    const timer = setInterval(() => void poll(), 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [visible, step, pendingOrder, checkOrderStatus, event, onBooked]);

  const totalGuestSlots = useMemo(
    () =>
      cartLines.length > 0
        ? cartLines.reduce((sum, l) => sum + l.quantity, 0)
        : quantity,
    [cartLines, quantity],
  );

  // Keep guestNames array length synced with active cart or single-selection quantity
  useEffect(() => {
    setGuestNames((prev) => {
      if (prev.length === totalGuestSlots) return prev;
      if (prev.length > totalGuestSlots) return prev.slice(0, totalGuestSlots);
      return [...prev, ...Array.from({ length: totalGuestSlots - prev.length }, () => "")];
    });
  }, [totalGuestSlots]);

  const selectedTier: TicketTier | undefined = useMemo(
    () => config.tiers.find((t) => t.id === selectedTierId) ?? config.tiers[0],
    [config.tiers, selectedTierId],
  );

  const selectedTable: VenueItem | undefined = useMemo(
    () =>
      hasVenueMap
        ? bookableTables.find((t) => t.id === selectedTableId) ??
          bookableTables.find((t) => !isVenueItemSoldOut(t))
        : undefined,
    [hasVenueMap, bookableTables, selectedTableId],
  );

  const isWholeTableOrder = Boolean(
    hasVenueMap && selectedTable && selectedTable.bookMode === "table",
  );
  const minQty = useMemo(() => {
    if (hasVenueMap && selectedTable && selectedTable.bookMode === "variable") {
      return Math.max(1, selectedTable.minOccupancy ?? 1);
    }
    return 1;
  }, [hasVenueMap, selectedTable]);

  const spotsLeft = hasVenueMap && selectedTable
    ? availableSeatsForItem(selectedTable)
    : selectedTier
      ? remainingSpots(selectedTier)
      : null;

  const selectedTablePricing = useMemo(() => {
    if (!hasVenueMap || !selectedTable || !safeVenueLayout) return null;
    return resolveEffectiveItemPrice(selectedTable, safeVenueLayout);
  }, [hasVenueMap, selectedTable, safeVenueLayout]);

  const isPaidTier = hasVenueMap
    ? (selectedTablePricing?.price ?? selectedTable?.price ?? 0) > 0
    : (selectedTier?.price ?? 0) > 0;

  // Free RSVP is individual-only (1 pass per person); paid events & venue tables allow booking for guests.
  const maxQty = useMemo(() => {
    if (hasVenueMap && selectedTable) {
      if (isVenueItemSoldOut(selectedTable)) return 0;
      const avail = availableSeatsForItem(selectedTable);
      return Math.max(1, Math.min(selectedTable.bookMode === "table" ? selectedTable.seats : 20, avail));
    }
    if (!isPaidTier) {
      if (spotsLeft !== null && spotsLeft <= 0) return 0;
      return 1;
    }
    const capMax = selectedTier?.perOrderMax ?? 10;
    if (spotsLeft === null) return capMax;
    return Math.max(0, Math.min(capMax, spotsLeft));
  }, [hasVenueMap, selectedTable, isPaidTier, selectedTier?.perOrderMax, spotsLeft]);

  const unitPrice = hasVenueMap && selectedTable
    ? (selectedTablePricing?.price ?? selectedTable.price)
    : (selectedTier?.price ?? 0);
  // Whole-table reservations charge the single table price regardless of how many guests (1..seats) sit at the table.
  const singleLineTotal = isWholeTableOrder ? unitPrice : unitPrice * quantity;
  const totalPrice =
    cartLines.length > 0
      ? cartLines.reduce((sum, l) => sum + l.lineTotal, 0)
      : singleLineTotal;
  const isPaidOrder = totalPrice > 0;
  const currency =
    (hasVenueMap && selectedTable?.currency) ||
    selectedTier?.currency ||
    event.currency ||
    "RWF";
  const activeSelectionName =
    cartLines.length > 0
      ? cartLines.map((l) => l.label).join(" + ")
      : hasVenueMap && selectedTable
        ? selectedTable.label
        : (selectedTier?.name ?? "General Admission");
  const issuedBooking = issuedBookings[activePassIndex] ?? issuedBookings[0] ?? null;

  const addCurrentSelectionToCart = () => {
    if (maxQty <= 0) return;
    hapticLight();
    setError(null);
    if (hasVenueMap && selectedTable) {
      const seatPool =
        selectedTable.seatMap && selectedTable.seatMap.length > 0
          ? selectedTable.seatMap
          : generateSeatsForItem(selectedTable);
      const seatObjs = selectedSeatIds
        .map((sid) => seatPool.find((s) => s.id === sid))
        .filter(Boolean);
      const lineId = `venue:${selectedTable.id}`;
      const nextLine: CheckoutCartLine = {
        id: lineId,
        kind: "venue",
        label: selectedTable.label,
        tierId: selectedTable.ticketCategoryId || selectedTier?.id || selectedTable.id,
        tierName: selectedTable.ticketCategoryName || selectedTable.label,
        tableId: selectedTable.id,
        tableLabel: selectedTable.label,
        sectionId: selectedTable.sectionId,
        sectionName: selectedTable.sectionName,
        rowLabel: selectedTable.rowLabel,
        seatIds: seatObjs.map((s) => s!.id),
        seatLabels: seatObjs.map((s) => s!.label),
        isWholeTable: isWholeTableOrder,
        quantity,
        unitPrice,
        lineTotal: singleLineTotal,
        currency,
      };
      setCartLines((prev) => [...prev.filter((l) => l.id !== lineId), nextLine]);
      setSelectedSeatIds([]);
    } else if (selectedTier) {
      const lineId = `ga:${selectedTier.id}`;
      const nextLine: CheckoutCartLine = {
        id: lineId,
        kind: "ga",
        label: selectedTier.name,
        tierId: selectedTier.id,
        tierName: selectedTier.name,
        isWholeTable: false,
        quantity,
        unitPrice: selectedTier.price,
        lineTotal: selectedTier.price * quantity,
        currency: selectedTier.currency || currency,
      };
      setCartLines((prev) => [...prev.filter((l) => l.id !== lineId), nextLine]);
    }
  };

  const removeCartLine = (lineId: string) => {
    hapticTick();
    setCartLines((prev) => prev.filter((l) => l.id !== lineId));
  };

  const selectTable = (item: VenueItem) => {
    if (!item.bookable || isVenueItemSoldOut(item)) return;
    setSelectedTableId(item.id);
    setSelectedSeatIds([]);
    const avail = availableSeatsForItem(item);
    const minReq = item.bookMode === "variable" ? Math.max(1, item.minOccupancy ?? 1) : 1;
    setQuantity((q) => Math.max(minReq, Math.min(q, Math.min(20, avail))));
    setError(null);
  };

  const toggleSeatPick = (seatId: string) => {
    if (!selectedTable) return;
    hapticTick();
    setSelectedSeatIds((prev) => {
      const next = prev.includes(seatId)
        ? prev.filter((id) => id !== seatId)
        : prev.length < maxQty
          ? [...prev, seatId]
          : prev;
      if (next.length > 0) setQuantity(next.length);
      return next;
    });
  };

  const selectTier = (tier: TicketTier) => {
    const rem = remainingSpots(tier);
    if (rem !== null && rem <= 0) return;
    hapticTick();
    setSelectedTierId(tier.id);
    setQuantity((q) => {
      if (tier.price <= 0) return 1;
      const cap = rem === null ? (tier.perOrderMax ?? 10) : Math.min(tier.perOrderMax ?? 10, rem);
      return Math.max(1, Math.min(q, cap));
    });
    setError(null);
  };

  const updateGuestName = (index: number, value: string) => {
    setError(null);
    setGuestNames((prev) => prev.map((name, i) => (i === index ? value : name)));
  };

  const adjustQty = (delta: number) => {
    if (maxQty <= 0) return;
    const next = Math.max(minQty, Math.min(maxQty, quantity + delta));
    if (next !== quantity) {
      hapticTick();
      setQuantity(next);
      if (selectedSeatIds.length > next) {
        setSelectedSeatIds((prev) => prev.slice(0, next));
      }
    }
  };

  const goToCheckout = async () => {
    if (holdingBusy) return;
    if (cartLines.length === 0 && (!selectedTier || maxQty <= 0)) {
      hapticWarning();
      setError("This ticket tier is currently sold out.");
      return;
    }
    hapticLight();
    setError(null);

    // Acquire atomic holds for all venue selections (multi-table cart OR single table)
    const venueHoldRequests: Array<{
      tableId: string;
      tierId?: string;
      seatIds?: string[];
      quantity: number;
    }> =
      cartLines.length > 0
        ? cartLines
            .filter((l) => l.kind === "venue" && l.tableId)
            .map((l) => ({
              tableId: l.tableId!,
              tierId: l.tierId,
              seatIds: l.seatIds && l.seatIds.length > 0 ? l.seatIds : undefined,
              quantity: l.isWholeTable ? 1 : l.quantity,
            }))
        : hasVenueMap && selectedTable
          ? [
              {
                tableId: selectedTable.id,
                tierId: selectedTable.ticketCategoryId ?? selectedTier?.id,
                seatIds: selectedSeatIds.length > 0 ? selectedSeatIds : undefined,
                quantity: selectedTable.bookMode === "table" ? 1 : quantity,
              },
            ]
          : [];

    if (venueHoldRequests.length > 0) {
      setHoldingBusy(true);
      const acquired: TableHold[] = [];
      try {
        for (const req of venueHoldRequests) {
          const hold = await createTableHold(event.id, req);
          if (hold) acquired.push(hold);
        }
        if (acquired.length > 0) {
          setActiveHold(acquired[0]);
          extraHoldsRef.current = acquired.slice(1);
          setHoldSecondsLeft(
            Math.max(0, Math.floor((Date.parse(acquired[0].expiresAt) - Date.now()) / 1000)),
          );
        }
      } catch (err) {
        // Atomic rollback of any earlier holds in this multi-item cart
        acquired.forEach((h) => void releaseTableHold(h.id));
        hapticWarning();
        setError(
          err instanceof Error
            ? err.message
            : "One of your selected tables/seats was just reserved by someone else. Please pick another.",
        );
        setHoldingBusy(false);
        return;
      } finally {
        setHoldingBusy(false);
      }
    }

    setStep("checkout");
  };

  const manualCheckPayment = async () => {
    if (!pendingOrder || checkingPayment) return;
    setCheckingPayment(true);
    setError(null);
    hapticTick();
    try {
      const res = await checkOrderStatus(pendingOrder.orderId, {
        eventId: event.id,
        eventTitle: event.title,
        eventDate: event.date,
        eventTime: event.time,
        eventLocation: formatEventLocation(event),
        eventImage: event.image,
        currency: pendingOrder.currency,
        isPaid: true,
        paymentMethod: pendingOrder.method,
      });
      if (res.status === "confirmed" && res.bookings.length > 0) {
        if (pendingOrder.tableId) {
          await markVenueTableBooked(event.id, pendingOrder.tableId, pendingOrder.guestCount);
        }
        hapticRefreshDone();
        setIssuedBookings(res.bookings);
        setActivePassIndex(0);
        setPendingOrder(null);
        setStep("confirmed");
        if (res.bookings[0]) onBooked?.(res.bookings[0]);
      } else if (res.status === "cancelled") {
        hapticWarning();
        setError(
          res.message ||
            "Payment was declined or expired. You can try again below.",
        );
        setPendingOrder(null);
        setStep("checkout");
      } else {
        setError("Still waiting for Mobile Money confirmation. Approve the prompt on your phone.");
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not check payment status right now. Retrying automatically...",
      );
    } finally {
      setCheckingPayment(false);
    }
  };

  const completeOrder = async () => {
    if (busy || !user || (cartLines.length === 0 && !selectedTier)) return;
    const cleanedNames = guestNames.slice(0, totalGuestSlots).map((n) => n.trim());
    const missingIdx = cleanedNames.findIndex((n) => n.length < 2);
    if (missingIdx !== -1) {
      hapticWarning();
      setError(
        totalGuestSlots === 1
          ? "Enter the attendee's full name for the door list."
          : `Enter the full name for Guest ${missingIdx + 1}.`,
      );
      return;
    }

    const deliveryEmail = attendeeEmail.trim() || user.email || "";
    if (deliveryEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(deliveryEmail)) {
      hapticWarning();
      setError("Enter a valid email address where all tickets can be sent.");
      return;
    }

    let normalizedPaymentPhone: string | undefined;
    if (isPaidOrder) {
      const check = validateRwandaMomoPhone(momoPhone, paymentMethod);
      if (!check.valid) {
        hapticWarning();
        setError(check.error ?? "Enter a valid Rwanda mobile money number.");
        return;
      }
      normalizedPaymentPhone = check.normalized;
    }

    setBusy(true);
    setError(null);
    hapticLight();

    try {
      const orderId = `ORD-${Date.now().toString(36).toUpperCase().slice(-6)}`;
      const paymentRef = isPaidOrder
        ? `${paymentMethod === "mtn_momo" ? "MOMO" : "AIRTEL"}-${Date.now().toString(36).toUpperCase().slice(-6)}`
        : undefined;

      // Issue one individual QR pass per guest (supports both multi-item mixed cart & single selection)
      const idempotencyKey = `idem_${event.id}_${user.id}_${Date.now().toString(36)}`;
      const bookingInputs: Parameters<typeof addBookings>[0] = (() => {
        if (cartLines.length > 0) {
          let cursor = 0;
          const out: Parameters<typeof addBookings>[0] = [];
          for (const line of cartLines) {
            const perPass = line.isWholeTable
              ? Math.round(line.lineTotal / Math.max(1, line.quantity))
              : line.unitPrice;
            for (let k = 0; k < line.quantity; k++) {
              const guestName = cleanedNames[cursor++] ?? cleanedNames[0] ?? "Guest";
              out.push({
                eventId: event.id,
                eventTitle: event.title,
                eventDate: event.date,
                eventTime: event.time,
                eventLocation: formatEventLocation(event),
                eventImage: event.image,
                userId: user.id,
                quantity: 1,
                totalPrice: line.isWholeTable ? (k === 0 ? line.lineTotal : 0) : line.unitPrice,
                currency: line.currency,
                isPaid: isPaidOrder,
                tierId: line.tierId,
                tierName: line.tierName,
                unitPrice: perPass,
                attendeeName: guestName,
                attendeeEmail: deliveryEmail || undefined,
                attendeePhone: normalizedPaymentPhone || attendeePhone.trim() || user.phone,
                paymentMethod: isPaidOrder ? paymentMethod : "free",
                paymentRef,
                orderId,
                holdId: activeHold?.id,
                idempotencyKey,
                tableId: line.tableId,
                tableLabel: line.tableLabel,
                sectionId: line.sectionId,
                sectionName: line.sectionName,
                rowLabel: line.rowLabel,
                seatId: line.seatIds?.[k],
                seatLabel: line.seatLabels?.[k],
                initialStatus: "confirmed",
              });
            }
          }
          return out;
        }

        const perPassPrice = isWholeTableOrder
          ? Math.round(totalPrice / Math.max(1, cleanedNames.length))
          : unitPrice;
        const selectedSeatPool =
          hasVenueMap && selectedTable
            ? selectedTable.seatMap && selectedTable.seatMap.length > 0
              ? selectedTable.seatMap
              : generateSeatsForItem(selectedTable)
            : [];
        const chosenSeats = selectedSeatIds
          .map((sid) => selectedSeatPool.find((s) => s.id === sid))
          .filter(Boolean);
        return cleanedNames.map((guestName, idx) => {
          const seatObj = chosenSeats[idx];
          return {
            eventId: event.id,
            eventTitle: event.title,
            eventDate: event.date,
            eventTime: event.time,
            eventLocation: formatEventLocation(event),
            eventImage: event.image,
            userId: user.id,
            quantity: 1,
            totalPrice: isWholeTableOrder ? (idx === 0 ? totalPrice : 0) : unitPrice,
            currency,
            isPaid: isPaidOrder,
            tierId:
              hasVenueMap && selectedTable
                ? selectedTable.ticketCategoryId || selectedTier!.id
                : selectedTier!.id,
            tierName:
              hasVenueMap && selectedTable
                ? selectedTable.ticketCategoryName || activeSelectionName
                : activeSelectionName,
            unitPrice: perPassPrice,
            attendeeName: guestName,
            attendeeEmail: deliveryEmail || undefined,
            attendeePhone: normalizedPaymentPhone || attendeePhone.trim() || user.phone,
            paymentMethod: isPaidOrder ? paymentMethod : "free",
            paymentRef,
            orderId,
            holdId: activeHold?.id,
            idempotencyKey,
            tableId: hasVenueMap && selectedTable ? selectedTable.id : undefined,
            tableLabel: hasVenueMap && selectedTable ? selectedTable.label : undefined,
            sectionId: hasVenueMap && selectedTable ? selectedTable.sectionId : undefined,
            sectionName: hasVenueMap && selectedTable ? selectedTable.sectionName : undefined,
            rowLabel:
              seatObj?.rowLabel ??
              (hasVenueMap && selectedTable ? selectedTable.rowLabel : undefined),
            seatId: seatObj?.id,
            seatLabel: seatObj?.label,
            initialStatus: "confirmed" as const,
          };
        });
      })();

      const bookingsList = await addBookings(bookingInputs);

      // Holds are now consumed by the server order
      activeHoldRef.current = null;
      extraHoldsRef.current = [];
      setActiveHold(null);

      const firstIssued = bookingsList[0];
      if (isPaidOrder && firstIssued?.status === "pending" && firstIssued.orderId) {
        // Server initiated Mobile Money push — poll until settlement confirms & issues QR passes
        setPendingOrder({
          orderId: firstIssued.orderId,
          paymentRef: firstIssued.paymentRef,
          phone: normalizedPaymentPhone || momoPhone.trim(),
          method: paymentMethod,
          amount: totalPrice,
          currency,
          tableId: hasVenueMap && selectedTable ? selectedTable.id : undefined,
          guestCount: cleanedNames.length,
        });
        setStep("awaiting_payment");
        return;
      }

      if (cartLines.length > 0) {
        for (const line of cartLines) {
          if (line.kind === "venue" && line.tableId) {
            await markVenueTableBooked(event.id, line.tableId, line.quantity);
          }
        }
      } else if (hasVenueMap && selectedTable) {
        await markVenueTableBooked(event.id, selectedTable.id, cleanedNames.length);
      }

      hapticRefreshDone();
      setIssuedBookings(bookingsList);
      setActivePassIndex(0);
      setStep("confirmed");
      if (firstIssued) onBooked?.(firstIssued);
    } catch (err) {
      hapticWarning();
      setError(
        err instanceof Error
          ? err.message
          : "We couldn't complete your registration. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const copyIssuedCode = async () => {
    if (!issuedBooking) return;
    await Clipboard.setStringAsync(issuedBooking.ticketCode).catch(() => {});
    hapticTick();
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadIssuedPdf = async () => {
    if (!issuedBooking || downloadingPdf) return;
    setDownloadingPdf(true);
    setError(null);
    hapticLight();
    try {
      await downloadTicketPdf(issuedBooking.id, issuedBooking.ticketCode);
      hapticRefreshDone();
    } catch (err) {
      hapticWarning();
      setError(
        err instanceof Error
          ? err.message
          : "Could not download the PDF ticket right now.",
      );
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <BlurredSheetModal visible={visible} onRequestClose={handleClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={busy ? undefined : handleClose}
          accessibilityLabel="Close ticket checkout"
        />

        <BlurredSheetSurface
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, 16) + 10 },
          ]}
        >
          {/* Grabber pill */}
          <View style={styles.handle} />

          {/* Top Bar */}
          <View style={styles.header}>
            {step === "checkout" && !isDirectFreeRsvp ? (
              <Pressable
                onPress={() => {
                  hapticTick();
                  setError(null);
                  releaseActiveHold();
                  setStep("select");
                }}
                hitSlop={10}
                style={styles.headerIconBtn}
                accessibilityRole="button"
                accessibilityLabel="Back to ticket tiers"
              >
                <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
              </Pressable>
            ) : (
              <View style={styles.headerSpacer} />
            )}

            <View style={styles.headerCenter}>
              <Text style={styles.headerTitle} numberOfLines={1}>
                {step === "select"
                  ? event.isPaid
                    ? "Tickets"
                    : "Register"
                  : step === "checkout"
                    ? isPaidOrder
                      ? "Checkout"
                      : "Register"
                    : step === "awaiting_payment"
                      ? "Payment"
                      : "Ticket Ready"}
              </Text>
              <Text style={styles.headerSubtitle} numberOfLines={1}>
                {event.title}
              </Text>
            </View>

            <Pressable
              onPress={handleClose}
              disabled={busy}
              hitSlop={10}
              style={styles.headerIconBtn}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Ionicons name="close" size={19} color="rgba(255,255,255,0.82)" />
            </Pressable>
          </View>

          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {error ? (
              <View style={styles.errorBanner}>
                <Ionicons name="alert-circle" size={16} color="#FCA5A5" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {/* STEP 1: TIER & QUANTITY SELECTION */}
            {step === "select" ? (
              <View style={styles.sectionStack}>
                {/* Event compact meta strip */}
                <View style={styles.eventMetaStrip}>
                  <Ionicons name="calendar-outline" size={14} color="#0A84FF" />
                  <Text style={styles.eventMetaText} numberOfLines={1}>
                    {event.date} · {event.time} · {formatEventLocation(event)}
                  </Text>
                </View>

                {/* Mixed Ticketing Mode Switcher (Reserved Seats vs General Admission) */}
                {supportsMixedSelection ? (
                  <View style={styles.mixedToggleRow}>
                    {(
                      [
                        { id: "venue" as const, label: "Reserved Seats & Tables", icon: "grid-outline" as const },
                        { id: "ga" as const, label: "General Admission", icon: "ticket-outline" as const },
                      ]
                    ).map((opt) => {
                      const active = selectionSource === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          onPress={() => {
                            hapticTick();
                            setSelectionSource(opt.id);
                          }}
                          style={[styles.mixedTab, active && styles.mixedTabActive]}
                        >
                          <Ionicons
                            name={opt.icon}
                            size={14}
                            color={active ? "#FFFFFF" : "rgba(255,255,255,0.72)"}
                          />
                          <Text style={[styles.mixedTabText, active && styles.mixedTabTextActive]}>
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}

                {/* Interactive 2D / 3D Venue Map + List-Based Alternative */}
                {hasVenueMap && filteredVenueLayout && safeVenueLayout ? (
                  <>
                    <View style={styles.venueViewBar}>
                      <View style={styles.mapListToggle}>
                        {(
                          [
                            { id: "map" as const, label: "Interactive Map", icon: "map-outline" as const },
                            { id: "list" as const, label: "List View", icon: "list-outline" as const },
                          ]
                        ).map((m) => {
                          const active = venueDisplayMode === m.id;
                          return (
                            <Pressable
                              key={m.id}
                              onPress={() => {
                                hapticTick();
                                setVenueDisplayMode(m.id);
                              }}
                              style={[styles.mapListPill, active && styles.mapListPillActive]}
                            >
                              <Ionicons
                                name={m.icon}
                                size={13}
                                color={active ? "#FFFFFF" : "rgba(255,255,255,0.72)"}
                              />
                              <Text style={[styles.mapListText, active && styles.mapListTextActive]}>
                                {m.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>

                    {venueCategories.length > 1 ? (
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.catFilterRow}
                      >
                        <Pressable
                          onPress={() => {
                            hapticTick();
                            setCategoryFilter(null);
                          }}
                          style={[
                            styles.catFilterChip,
                            categoryFilter === null && styles.catFilterChipActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.catFilterText,
                              categoryFilter === null && styles.catFilterTextActive,
                            ]}
                          >
                            All Categories
                          </Text>
                        </Pressable>
                        {venueCategories.map((cat) => {
                          const active = categoryFilter === cat;
                          return (
                            <Pressable
                              key={cat}
                              onPress={() => {
                                hapticTick();
                                setCategoryFilter(active ? null : cat);
                              }}
                              style={[
                                styles.catFilterChip,
                                active && styles.catFilterChipActive,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.catFilterText,
                                  active && styles.catFilterTextActive,
                                ]}
                              >
                                {cat}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </ScrollView>
                    ) : null}

                    {venueDisplayMode === "map" ? (
                      <>
                        <VenueMapCanvas
                          layout={filteredVenueLayout}
                          mode="select"
                          selectedId={selectedTable?.id ?? null}
                          onSelectItem={selectTable}
                          onSelectSeat={(item, seat) => {
                            if (selectedTable?.id !== item.id) {
                              selectTable(item);
                            }
                            toggleSeatPick(seat.id);
                          }}
                          pickedSeatIds={selectedSeatIds}
                          height={340}
                          showLegend={false}
                        />
                        <VenueStatusLegend variant="customer" />
                      </>
                    ) : (
                      <VenueSeatListSelector
                        layout={safeVenueLayout}
                        selectedTableId={selectedTable?.id ?? null}
                        categoryFilter={categoryFilter}
                        onSelectItem={selectTable}
                      />
                    )}

                    {selectedTable ? (
                      <View style={styles.selectedTableBanner}>
                        <View style={{ flex: 1, gap: 3 }}>
                          <View style={styles.tierNameRow}>
                            <Text style={styles.tierName}>{selectedTable.label}</Text>
                            {selectedTable.sectionName ? (
                              <View style={styles.tableModeChip}>
                                <Text style={styles.tableModeChipText}>
                                  {selectedTable.sectionName}
                                </Text>
                              </View>
                            ) : null}
                            <View style={styles.tableModeChip}>
                              <Text style={styles.tableModeChipText}>
                                {selectedTable.bookMode === "table"
                                  ? `Whole table · ${selectedTable.seats} seats`
                                  : selectedTable.bookMode === "variable"
                                    ? `${selectedTable.minOccupancy ?? 1}–${availableSeatsForItem(selectedTable)} guests`
                                    : `${availableSeatsForItem(selectedTable)} seats left`}
                              </Text>
                            </View>
                          </View>
                          {selectedTablePricing?.promoRuleName ? (
                            <Text style={styles.promoNote}>
                              ★ {selectedTablePricing.promoRuleName} promotional pricing applied
                            </Text>
                          ) : null}
                          {selectedTable.perk ? (
                            <Text style={styles.tierDesc}>{selectedTable.perk}</Text>
                          ) : null}
                        </View>
                        <View style={{ alignItems: "flex-end" }}>
                          <Text style={styles.tierPrice}>
                            {currency} {(selectedTablePricing?.price ?? selectedTable.price).toLocaleString()}
                          </Text>
                          {selectedTablePricing?.promoRuleName &&
                          selectedTablePricing.basePrice > selectedTablePricing.price ? (
                            <Text style={styles.strikePriceText}>
                              {currency} {selectedTablePricing.basePrice.toLocaleString()}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                    ) : (
                      <Text style={styles.tierMeta}>
                        Tap any available table, booth, row, or zone above.
                      </Text>
                    )}

                    {/* Individual Seat Picker Chips for per-seat tables/rows */}
                    {(() => {
                      if (!selectedTable || selectedTable.bookMode !== "seat") return null;
                      const tableSeats =
                        selectedTable.seatMap && selectedTable.seatMap.length > 0
                          ? selectedTable.seatMap
                          : generateSeatsForItem(selectedTable);
                      if (tableSeats.length === 0 || tableSeats.length > 48) return null;
                      return (
                        <View style={styles.seatPickBox}>
                          <Text style={styles.seatPickTitle}>
                            Pick exact seats (optional · {selectedSeatIds.length} selected)
                          </Text>
                          <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={styles.seatPickRow}
                          >
                            {tableSeats.map((seat) => {
                              const picked = selectedSeatIds.includes(seat.id);
                              const disabled = seat.status !== "available";
                              return (
                                <Pressable
                                  key={seat.id}
                                  disabled={disabled}
                                  onPress={() => toggleSeatPick(seat.id)}
                                  style={[
                                    styles.seatPickChip,
                                    picked && styles.seatPickChipActive,
                                    disabled && styles.seatPickChipDisabled,
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.seatPickText,
                                      picked && styles.seatPickTextActive,
                                    ]}
                                  >
                                    {seat.label}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </ScrollView>
                        </View>
                      );
                    })()}
                  </>
                ) : (
                  config.tiers.map((tier) => {
                    const selected = tier.id === selectedTier?.id;
                    const rem = remainingSpots(tier);
                    const soldOut = rem !== null && rem <= 0;
                    return (
                      <Pressable
                        key={tier.id}
                        onPress={() => selectTier(tier)}
                        disabled={soldOut}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected, disabled: soldOut }}
                        style={[
                          styles.tierRow,
                          selected && styles.tierRowSelected,
                          soldOut && styles.tierRowDisabled,
                        ]}
                      >
                        <View style={styles.tierMain}>
                          <View style={styles.tierNameRow}>
                            <Text style={styles.tierName} numberOfLines={1}>
                              {tier.name}
                            </Text>
                          </View>
                          {isCustomTierDesc(tier.description) ? (
                            <Text style={styles.tierDesc} numberOfLines={2}>
                              {tier.description}
                            </Text>
                          ) : null}
                          {soldOut || rem !== null ? (
                            <Text style={styles.tierMeta}>
                              {soldOut
                                ? "Sold out"
                                : `${rem} ${rem === 1 ? "spot" : "spots"} left`}
                            </Text>
                          ) : null}
                        </View>

                        <View style={styles.tierRight}>
                          <Text style={styles.tierPrice}>
                            {tier.price === 0
                              ? "Free"
                              : `${tier.currency} ${tier.price.toLocaleString()}`}
                          </Text>
                          <View
                            style={[
                              styles.radioOuter,
                              selected && styles.radioOuterSelected,
                            ]}
                          >
                            {selected ? <View style={styles.radioInner} /> : null}
                          </View>
                        </View>
                      </Pressable>
                    );
                  })
                )}

                {/* Quantity stepper (Paid events & tables) */}
                {maxQty > 0 && isPaidTier ? (
                  <View style={styles.qtyBar}>
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={styles.qtyTitle}>
                        {isWholeTableOrder ? "Guests" : "Tickets"}
                      </Text>
                      {isWholeTableOrder ? (
                        <Text style={styles.qtySub}>
                          Up to {maxQty} guests included
                        </Text>
                      ) : null}
                    </View>
                    <View style={styles.stepper}>
                      <Pressable
                        onPress={() => adjustQty(-1)}
                        disabled={quantity <= minQty}
                        style={[
                          styles.stepperBtn,
                          quantity <= minQty && styles.stepperBtnDisabled,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel="Decrease quantity"
                      >
                        <Ionicons name="remove" size={18} color="#FFFFFF" />
                      </Pressable>
                      <Text style={styles.stepperValue}>{quantity}</Text>
                      <Pressable
                        onPress={() => adjustQty(1)}
                        disabled={quantity >= maxQty}
                        style={[
                          styles.stepperBtn,
                          quantity >= maxQty && styles.stepperBtnDisabled,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel="Increase quantity"
                      >
                        <Ionicons name="add" size={18} color="#FFFFFF" />
                      </Pressable>
                    </View>
                  </View>
                ) : null}

                {/* Multi-Table / Mixed GA Order Cart Builder */}
                {(venueAvailable || supportsMixedSelection) && maxQty > 0 && isPaidTier ? (
                  <Pressable
                    onPress={addCurrentSelectionToCart}
                    style={({ pressed }) => [styles.addCartBtn, pressed && { opacity: 0.82 }]}
                    accessibilityRole="button"
                  >
                    <Ionicons name="bag-add-outline" size={15} color="#0A84FF" />
                    <Text style={styles.addCartBtnText}>
                      Add to Order (Combine multiple tables / GA tickets)
                    </Text>
                  </Pressable>
                ) : null}

                {cartLines.length > 0 ? (
                  <View style={styles.cartCard}>
                    <View style={styles.cartHeaderRow}>
                      <Text style={styles.cartTitle}>
                        Your Selection ({cartLines.length} {cartLines.length === 1 ? "item" : "items"} · {totalGuestSlots} {totalGuestSlots === 1 ? "pass" : "passes"})
                      </Text>
                      <Pressable onPress={() => setCartLines([])} hitSlop={8}>
                        <Text style={styles.cartClearText}>Clear</Text>
                      </Pressable>
                    </View>
                    {cartLines.map((line) => (
                      <View key={line.id} style={styles.cartLineRow}>
                        <View style={{ flex: 1, gap: 1 }}>
                          <Text style={styles.cartLineName} numberOfLines={1}>
                            {line.label}
                            {line.seatLabels?.length ? ` (${line.seatLabels.join(", ")})` : ""}
                          </Text>
                          <Text style={styles.cartLineSub}>
                            {line.isWholeTable
                              ? `Whole table · ${line.quantity} guests`
                              : `${line.quantity} × ${line.currency} ${line.unitPrice.toLocaleString()}`}
                          </Text>
                        </View>
                        <Text style={styles.cartLinePrice}>
                          {line.currency} {line.lineTotal.toLocaleString()}
                        </Text>
                        <Pressable
                          onPress={() => removeCartLine(line.id)}
                          hitSlop={8}
                          accessibilityLabel={`Remove ${line.label}`}
                        >
                          <Ionicons name="close-circle" size={17} color="#FCA5A5" />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* STEP 2: ATTENDEE INFO & PAYMENT */}
            {step === "checkout" && selectedTier ? (
              <View style={styles.sectionStack}>
                {/* Active 10-minute Atomic Table Hold Banner */}
                {activeHold && holdSecondsLeft > 0 ? (
                  <View style={styles.holdCountdownPill}>
                    <Ionicons name="time-outline" size={14} color="#0A84FF" />
                    <Text style={styles.holdCountdownText}>
                      {activeSelectionName} held for you ·{" "}
                      {String(Math.floor(holdSecondsLeft / 60)).padStart(2, "0")}:
                      {String(holdSecondsLeft % 60).padStart(2, "0")}
                    </Text>
                  </View>
                ) : null}

                {/* Compact Event Details (direct free RSVP) or Order Summary (paid / multi-tier) */}
                {isDirectFreeRsvp ? (
                  <View style={styles.freeEventSummary}>
                    <View style={styles.freeEventMetaRow}>
                      <Ionicons name="calendar-outline" size={15} color="#0A84FF" />
                      <Text style={styles.freeEventMetaText} numberOfLines={1}>
                        {event.date} · {event.time}
                      </Text>
                    </View>
                    <View style={styles.freeEventMetaRow}>
                      <Ionicons name="location-outline" size={15} color="#0A84FF" />
                      <Text style={styles.freeEventMetaText} numberOfLines={1}>
                        {formatEventLocation(event)}
                      </Text>
                    </View>
                    {spotsLeft !== null ? (
                      <Text style={styles.freeSpotsMeta}>
                        {spotsLeft} {spotsLeft === 1 ? "spot" : "spots"} left
                      </Text>
                    ) : null}
                  </View>
                ) : (
                  <View style={styles.orderSummaryRow}>
                    <View style={styles.orderSummaryLeft}>
                      <Text style={styles.orderSummaryTitle}>
                        {cartLines.length > 0
                          ? `${cartLines.length} selections · ${totalGuestSlots} ${totalGuestSlots === 1 ? "ticket" : "tickets"}`
                          : isWholeTableOrder
                            ? `${activeSelectionName} · ${quantity} ${quantity === 1 ? "guest" : "guests"}`
                            : `${quantity} × ${activeSelectionName}`}
                      </Text>
                    </View>
                    <Text style={styles.orderSummaryAmount}>
                      {isPaidOrder ? `${currency} ${totalPrice.toLocaleString()}` : "Free"}
                    </Text>
                  </View>
                )}

                {/* Attendee Name(s) + Email */}
                <View style={styles.groupBlock}>
                  <Text style={styles.fieldLabel}>
                    {quantity === 1 ? "Full name" : `Guest names (${quantity})`}
                  </Text>
                  {guestNames.slice(0, quantity).map((nameValue, idx) => (
                    <View key={`guest-${idx}`} style={styles.guestInputWrap}>
                      {quantity > 1 ? (
                        <Text style={styles.guestInputLabel}>
                          Ticket {idx + 1}
                        </Text>
                      ) : null}
                      <View style={styles.inputRow}>
                        <Ionicons name="person-outline" size={16} color="rgba(255,255,255,0.48)" />
                        <TextInput
                          value={nameValue}
                          onChangeText={(v) => updateGuestName(idx, v)}
                          placeholder={
                            quantity === 1
                              ? "Your full name"
                              : `Guest ${idx + 1} full name`
                          }
                          placeholderTextColor="rgba(255,255,255,0.36)"
                          style={styles.input}
                          autoCapitalize="words"
                        />
                      </View>
                    </View>
                  ))}

                  <Text style={[styles.fieldLabel, { marginTop: 4 }]}>
                    Email
                  </Text>
                  <View style={styles.inputRow}>
                    <Ionicons name="mail-outline" size={16} color="rgba(255,255,255,0.48)" />
                    <TextInput
                      value={attendeeEmail}
                      onChangeText={setAttendeeEmail}
                      placeholder="Email for ticket delivery (optional)"
                      placeholderTextColor="rgba(255,255,255,0.36)"
                      style={styles.input}
                      keyboardType="email-address"
                      autoCapitalize="none"
                    />
                  </View>
                </View>

                {/* Payment Method (Paid Orders Only) */}
                {isPaidOrder ? (
                  <View style={styles.groupBlock}>
                    <Text style={styles.fieldLabel}>Payment</Text>
                    <View style={styles.methodGrid}>
                      {PAID_METHODS.map((m) => {
                        const active = paymentMethod === m.id;
                        return (
                          <Pressable
                            key={m.id}
                            onPress={() => {
                              hapticTick();
                              setPaymentMethod(m.id);
                              setError(null);
                            }}
                            style={[
                              styles.methodPill,
                              active && styles.methodPillActive,
                            ]}
                            accessibilityRole="radio"
                            accessibilityState={{ checked: active }}
                          >
                            <View style={[styles.methodDot, { backgroundColor: m.dot }]} />
                            <Text
                              style={[
                                styles.methodLabel,
                                active && styles.methodLabelActive,
                              ]}
                              numberOfLines={1}
                            >
                              {m.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <View style={styles.payDetailStack}>
                      <View style={styles.inputRow}>
                        <Ionicons
                          name="call-outline"
                          size={16}
                          color="#0A84FF"
                        />
                        <TextInput
                          value={momoPhone}
                          onChangeText={setMomoPhone}
                          placeholder={
                            paymentMethod === "mtn_momo"
                              ? "0788 123 456"
                              : "0732 123 456"
                          }
                          placeholderTextColor="rgba(255,255,255,0.36)"
                          style={styles.input}
                          keyboardType="phone-pad"
                          maxLength={14}
                        />
                      </View>
                      <Text style={styles.payHint}>
                        {paymentMethod === "mtn_momo"
                          ? "An MTN MoMo prompt will be sent to this number."
                          : "An Airtel Money prompt will be sent to this number."}
                      </Text>
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* STEP 2.5: AWAITING MOBILE MONEY APPROVAL */}
            {step === "awaiting_payment" && pendingOrder ? (
              <View style={styles.awaitingWrap}>
                <View style={styles.awaitingIconRing}>
                  <ActivityIndicator size="small" color="#0A84FF" />
                </View>

                <Text style={styles.confirmedHeadline}>
                  Check your phone
                </Text>
                <Text style={styles.confirmedSub}>
                  Approve the{" "}
                  {pendingOrder.method === "mtn_momo" ? "MTN MoMo" : "Airtel Money"}{" "}
                  prompt sent to {pendingOrder.phone} for{" "}
                  {pendingOrder.currency} {pendingOrder.amount.toLocaleString()}.
                </Text>

                <View style={styles.awaitingMetaCard}>
                  <View style={styles.awaitingMetaRow}>
                    <Text style={styles.breakdownLabel}>Amount</Text>
                    <Text style={styles.breakdownTotalVal}>
                      {pendingOrder.currency} {pendingOrder.amount.toLocaleString()}
                    </Text>
                  </View>
                  <View style={styles.awaitingMetaRow}>
                    <Text style={styles.breakdownLabel}>Number</Text>
                    <Text style={styles.breakdownVal}>{pendingOrder.phone}</Text>
                  </View>
                  {pendingOrder.paymentRef ? (
                    <View style={styles.awaitingMetaRow}>
                      <Text style={styles.breakdownLabel}>Reference</Text>
                      <Text style={styles.breakdownVal}>{pendingOrder.paymentRef}</Text>
                    </View>
                  ) : null}
                </View>

                <Text style={styles.awaitingNote}>
                  Your QR pass unlocks automatically the moment payment is confirmed.
                </Text>
              </View>
            ) : null}

            {/* STEP 3: CONFIRMED WITH LIVE QR PASS */}
            {step === "confirmed" && issuedBooking ? (
              <View style={styles.confirmedWrap}>
                <View style={styles.confirmedIconRing}>
                  <Ionicons name="checkmark" size={28} color="#FFFFFF" />
                </View>

                <Text style={styles.confirmedHeadline}>
                  {issuedBookings.length > 1
                    ? `${issuedBookings.length} passes are ready`
                    : "Your ticket is ready"}
                </Text>
                <Text style={styles.confirmedSub}>
                  {issuedBookings.length > 1
                    ? `Each guest has their own unique QR pass${attendeeEmail.trim() ? ` · all sent to ${attendeeEmail.trim()}` : ""}.`
                    : `${issuedBooking.attendeeName ?? "Guest"} · ${issuedBooking.tierName ?? "Pass"} · Show this QR at the door.`}
                </Text>

                {issuedBookings.length > 1 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.passTabsRow}
                  >
                    {issuedBookings.map((pass, idx) => {
                      const active = idx === activePassIndex;
                      return (
                        <Pressable
                          key={pass.id}
                          onPress={() => {
                            hapticTick();
                            setActivePassIndex(idx);
                            setCopied(false);
                          }}
                          style={[styles.passTab, active && styles.passTabActive]}
                          accessibilityRole="tab"
                          accessibilityState={{ selected: active }}
                        >
                          <Text
                            style={[
                              styles.passTabText,
                              active && styles.passTabTextActive,
                            ]}
                            numberOfLines={1}
                          >
                            {pass.attendeeName || `Guest ${idx + 1}`}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                ) : null}

                <View style={styles.qrPreviewCard}>
                  <QrCodeSvg
                    value={issuedBooking.qrPayload || issuedBooking.ticketCode}
                    size={152}
                    quietZone={10}
                  />
                  <Pressable
                    onPress={() => void copyIssuedCode()}
                    style={styles.codeCopyPill}
                    accessibilityRole="button"
                  >
                    <Text style={styles.codeCopyText}>{issuedBooking.ticketCode}</Text>
                    <Ionicons
                      name={copied ? "checkmark" : "copy-outline"}
                      size={14}
                      color="#0A84FF"
                    />
                  </Pressable>
                </View>
              </View>
            ) : null}
          </ScrollView>

          {/* Pinned Bottom CTA */}
          <View style={styles.footer}>
            {step === "select" ? (
              <View style={styles.footerRow}>
                <View style={styles.footerPriceCol}>
                  <Text style={styles.footerCaption}>
                    {quantity} {quantity === 1 ? "ticket" : "tickets"}
                  </Text>
                  <Text style={styles.footerPrice}>
                    {isPaidOrder ? `${currency} ${totalPrice.toLocaleString()}` : "Free"}
                  </Text>
                </View>
                <Pressable
                  onPress={() => void goToCheckout()}
                  disabled={!selectedTier || maxQty <= 0 || holdingBusy}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    (!selectedTier || maxQty <= 0 || holdingBusy) && styles.primaryBtnDisabled,
                    pressed && { opacity: 0.88, transform: [{ scale: 0.98 }] },
                  ]}
                  accessibilityRole="button"
                >
                  {holdingBusy ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>
                      {maxQty <= 0 ? "Unavailable" : "Continue"}
                    </Text>
                  )}
                </Pressable>
              </View>
            ) : step === "checkout" ? (
              isPaidOrder ? (
                <View style={styles.footerRow}>
                  <View style={styles.footerPriceCol}>
                    <Text style={styles.footerCaption}>Total</Text>
                    <Text style={styles.footerPrice}>
                      {currency} {totalPrice.toLocaleString()}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => void completeOrder()}
                    disabled={busy}
                    style={({ pressed }) => [
                      styles.primaryBtn,
                      busy && { opacity: 0.72 },
                      pressed && !busy && { opacity: 0.88, transform: [{ scale: 0.985 }] },
                    ]}
                    accessibilityRole="button"
                  >
                    {busy ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.primaryBtnText}>Pay</Text>
                    )}
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  onPress={() => void completeOrder()}
                  disabled={busy}
                  style={({ pressed }) => [
                    styles.primaryBtnFull,
                    busy && { opacity: 0.72 },
                    pressed && !busy && { opacity: 0.88, transform: [{ scale: 0.985 }] },
                  ]}
                  accessibilityRole="button"
                >
                  {busy ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Confirm</Text>
                  )}
                </Pressable>
              )
            ) : step === "awaiting_payment" ? (
              <View style={styles.confirmedActions}>
                <Pressable
                  onPress={() => void manualCheckPayment()}
                  disabled={checkingPayment}
                  style={({ pressed }) => [
                    styles.primaryBtnFull,
                    checkingPayment && { opacity: 0.72 },
                    pressed && !checkingPayment && { opacity: 0.88, transform: [{ scale: 0.985 }] },
                  ]}
                  accessibilityRole="button"
                >
                  {checkingPayment ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Verify</Text>
                  )}
                </Pressable>
                <Pressable
                  onPress={() => {
                    setPendingOrder(null);
                    setError(null);
                    setStep("checkout");
                  }}
                  style={styles.secondaryGhostBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.secondaryGhostText}>Retry</Text>
                </Pressable>
              </View>
            ) : issuedBooking ? (
              <View style={styles.confirmedActions}>
                <Pressable
                  onPress={() => {
                    hapticLight();
                    handleClose();
                    onOpenTicket(issuedBooking.id);
                  }}
                  style={({ pressed }) => [
                    styles.primaryBtnFull,
                    pressed && { opacity: 0.88, transform: [{ scale: 0.985 }] },
                  ]}
                  accessibilityRole="button"
                >
                  <Ionicons name="qr-code-outline" size={17} color="#FFFFFF" />
                  <Text style={styles.primaryBtnText}>Pass</Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleDownloadIssuedPdf()}
                  disabled={downloadingPdf}
                  style={styles.secondaryGhostBtn}
                  accessibilityRole="button"
                >
                  {downloadingPdf ? (
                    <ActivityIndicator size="small" color="#0A84FF" />
                  ) : (
                    <Text style={[styles.secondaryGhostText, { color: "#0A84FF" }]}>
                      Download
                    </Text>
                  )}
                </Pressable>
              </View>
            ) : null}
          </View>
        </BlurredSheetSurface>
      </KeyboardAvoidingView>
    </BlurredSheetModal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0, 0, 0, 0.56)",
  },
  sheet: {
    maxHeight: "88%",
    paddingTop: 10,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255, 255, 255, 0.28)",
    alignSelf: "center",
    marginBottom: 10,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.10)",
    gap: 10,
  },
  headerIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerSpacer: { width: 34 },
  headerCenter: { flex: 1, alignItems: "center" },
  headerTitle: {
    color: "#FFFFFF",
    fontSize: 16.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  headerSubtitle: {
    color: "rgba(255, 255, 255, 0.58)",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  bodyScroll: { flexGrow: 0 },
  bodyContent: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 18,
    gap: 14,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 11,
    borderRadius: 14,
    backgroundColor: "rgba(239, 68, 68, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(239, 68, 68, 0.32)",
  },
  errorText: {
    flex: 1,
    color: "#FECACA",
    fontSize: 12.5,
    lineHeight: 17,
    fontFamily: "Inter_500Medium",
  },
  sectionStack: { gap: 12 },
  eventMetaStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingBottom: 4,
  },
  eventMetaText: {
    flex: 1,
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  tierRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  tierRowSelected: {
    backgroundColor: "rgba(10, 132, 255, 0.11)",
    borderColor: "#0A84FF",
  },
  selectedTableBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    padding: 12,
    borderRadius: 16,
    backgroundColor: "rgba(10, 132, 255, 0.10)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.42)",
  },
  tableModeChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: "rgba(10, 132, 255, 0.18)",
  },
  tableModeChipText: {
    color: "#0A84FF",
    fontSize: 10.5,
    fontFamily: "Inter_600SemiBold",
  },
  tierRowDisabled: {
    opacity: 0.45,
  },
  tierMain: { flex: 1, gap: 3 },
  tierNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  tierName: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  approvalPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: "rgba(10, 132, 255, 0.18)",
  },
  approvalPillText: {
    color: "#0A84FF",
    fontSize: 10.5,
    fontFamily: "Inter_600SemiBold",
  },
  tierDesc: {
    color: "rgba(255, 255, 255, 0.66)",
    fontSize: 12.5,
    lineHeight: 17,
    fontFamily: "Inter_400Regular",
  },
  tierMeta: {
    color: "rgba(255, 255, 255, 0.46)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
    marginTop: 1,
  },
  tierRight: {
    alignItems: "flex-end",
    gap: 8,
  },
  tierPrice: {
    color: "#0A84FF",
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: "rgba(255, 255, 255, 0.34)",
    alignItems: "center",
    justifyContent: "center",
  },
  radioOuterSelected: {
    borderColor: "#0A84FF",
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#0A84FF",
  },
  qtyBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.10)",
  },
  qtyTitle: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  mixedToggleRow: {
    flexDirection: "row",
    gap: 8,
  },
  mixedTab: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 36,
    borderRadius: 12,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
  },
  mixedTabActive: {
    backgroundColor: "#0A84FF",
    borderColor: "#0A84FF",
  },
  mixedTabText: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  mixedTabTextActive: {
    color: "#FFFFFF",
  },
  venueViewBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  mapListToggle: {
    flexDirection: "row",
    padding: 3,
    borderRadius: 999,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    gap: 3,
  },
  mapListPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    height: 28,
    borderRadius: 999,
  },
  mapListPillActive: {
    backgroundColor: "#0A84FF",
  },
  mapListText: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  mapListTextActive: {
    color: "#FFFFFF",
  },
  catFilterRow: {
    gap: 6,
  },
  catFilterChip: {
    paddingHorizontal: 11,
    height: 28,
    borderRadius: 999,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    alignItems: "center",
    justifyContent: "center",
  },
  catFilterChipActive: {
    backgroundColor: "rgba(10, 132, 255, 0.16)",
    borderColor: "#0A84FF",
  },
  catFilterText: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  catFilterTextActive: {
    color: "#0A84FF",
  },
  promoNote: {
    color: "#38BDF8",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  strikePriceText: {
    color: "rgba(255,255,255,0.42)",
    fontSize: 11,
    textDecorationLine: "line-through",
    fontFamily: "Inter_500Medium",
  },
  seatPickBox: {
    gap: 6,
    padding: 10,
    borderRadius: 14,
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.09)",
  },
  seatPickTitle: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  seatPickRow: {
    gap: 6,
  },
  seatPickChip: {
    paddingHorizontal: 10,
    height: 30,
    borderRadius: 9,
    backgroundColor: "rgba(34, 197, 94, 0.14)",
    borderWidth: 1,
    borderColor: "#22C55E",
    alignItems: "center",
    justifyContent: "center",
  },
  seatPickChipActive: {
    backgroundColor: "#0A84FF",
    borderColor: "#0A84FF",
  },
  seatPickChipDisabled: {
    opacity: 0.35,
    backgroundColor: "rgba(100,116,139,0.2)",
    borderColor: "#475569",
  },
  seatPickText: {
    color: "#DCFCE7",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  seatPickTextActive: {
    color: "#FFFFFF",
  },
  addCartBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    height: 38,
    borderRadius: 12,
    backgroundColor: "rgba(10, 132, 255, 0.10)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.36)",
  },
  addCartBtnText: {
    color: "#0A84FF",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  cartCard: {
    borderRadius: 14,
    padding: 11,
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.30)",
    gap: 8,
  },
  cartHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cartTitle: {
    color: "#0A84FF",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  cartClearText: {
    color: "rgba(255,255,255,0.58)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  cartLineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255,255,255,0.08)",
  },
  cartLineName: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  cartLineSub: {
    color: "rgba(255,255,255,0.56)",
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  cartLinePrice: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  qtySub: {
    color: "rgba(255, 255, 255, 0.52)",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  stepperBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(255, 255, 255, 0.10)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  stepperBtnDisabled: {
    opacity: 0.35,
  },
  stepperValue: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    minWidth: 22,
    textAlign: "center",
  },
  orderSummaryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.10)",
  },
  orderSummaryLeft: { flex: 1, gap: 2 },
  orderSummaryTitle: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  orderSummarySub: {
    color: "rgba(255, 255, 255, 0.58)",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  orderSummaryAmount: {
    color: "#0A84FF",
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
  },
  individualNoteRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.10)",
  },
  individualNoteText: {
    color: "rgba(255, 255, 255, 0.62)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  guestInputWrap: {
    gap: 5,
  },
  guestInputLabel: {
    color: "rgba(255, 255, 255, 0.64)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    paddingLeft: 2,
  },
  passTabsRow: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 2,
  },
  passTab: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.07)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
    maxWidth: 150,
  },
  passTabActive: {
    backgroundColor: "rgba(10, 132, 255, 0.18)",
    borderColor: "#0A84FF",
  },
  passTabText: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  passTabTextActive: {
    color: "#0A84FF",
  },
  freeEventSummary: {
    gap: 7,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.10)",
  },
  freeEventMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  freeEventMetaText: {
    flex: 1,
    color: "rgba(255, 255, 255, 0.82)",
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  freeSpotsMeta: {
    color: "rgba(255, 255, 255, 0.50)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    marginTop: 2,
  },
  groupBlock: { gap: 10 },
  fieldLabel: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  input: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_400Regular",
    paddingVertical: 0,
  },
  methodGrid: {
    flexDirection: "row",
    gap: 8,
  },
  methodPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 40,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.11)",
  },
  methodPillActive: {
    backgroundColor: "rgba(10, 132, 255, 0.14)",
    borderColor: "#0A84FF",
  },
  methodDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  methodLabel: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  methodLabelActive: {
    color: "#FFFFFF",
  },
  payDetailStack: { gap: 8 },
  payHint: {
    color: "rgba(255, 255, 255, 0.52)",
    fontSize: 12,
    lineHeight: 17,
    fontFamily: "Inter_400Regular",
  },
  cardSplitRow: {
    flexDirection: "row",
    gap: 8,
  },
  breakdown: {
    marginTop: 4,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.10)",
    gap: 6,
  },
  breakdownRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  breakdownLabel: {
    color: "rgba(255, 255, 255, 0.62)",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
  },
  breakdownVal: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  breakdownTotalRow: {
    marginTop: 4,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.10)",
  },
  breakdownTotalLabel: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  breakdownTotalVal: {
    color: "#0A84FF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  confirmedWrap: {
    alignItems: "center",
    paddingVertical: 6,
    gap: 10,
  },
  confirmedIconRing: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: "#0A84FF",
    alignItems: "center",
    justifyContent: "center",
  },
  confirmedIconRingPending: {
    backgroundColor: "rgba(10, 132, 255, 0.16)",
    borderWidth: 1.5,
    borderColor: "#0A84FF",
  },
  confirmedHeadline: {
    color: "#FFFFFF",
    fontSize: 21,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
    textAlign: "center",
  },
  confirmedSub: {
    color: "rgba(255, 255, 255, 0.68)",
    fontSize: 13,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    paddingHorizontal: 10,
  },
  qrPreviewCard: {
    marginTop: 6,
    alignItems: "center",
    gap: 10,
  },
  pendingInfoCard: {
    marginTop: 6,
    width: "100%",
    padding: 16,
    borderRadius: 18,
    backgroundColor: "rgba(10, 132, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.28)",
    alignItems: "center",
    gap: 8,
  },
  pendingInfoText: {
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
  },
  pendingRefCode: {
    color: "#0A84FF",
    fontSize: 12,
    letterSpacing: 1,
    fontFamily: "Inter_700Bold",
  },
  codeCopyPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  codeCopyText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    letterSpacing: 1,
    fontFamily: "Inter_700Bold",
  },
  footer: {
    paddingHorizontal: 18,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.10)",
  },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 14,
  },
  footerPriceCol: { gap: 1 },
  footerCaption: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  footerPrice: {
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_700Bold",
  },
  primaryBtn: {
    flex: 1,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#0A84FF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 20,
  },
  primaryBtnFull: {
    width: "100%",
    height: 52,
    borderRadius: 26,
    backgroundColor: "#0A84FF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryBtnDisabled: {
    opacity: 0.45,
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  confirmedActions: {
    gap: 8,
  },
  secondaryGhostBtn: {
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryGhostText: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  holdCountdownPill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: "rgba(10, 132, 255, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.32)",
  },
  holdCountdownText: {
    color: "#0A84FF",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  awaitingWrap: {
    alignItems: "center",
    paddingVertical: 14,
    gap: 10,
  },
  awaitingIconRing: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "rgba(10, 132, 255, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.34)",
    alignItems: "center",
    justifyContent: "center",
  },
  awaitingMetaCard: {
    width: "100%",
    marginTop: 6,
    padding: 14,
    borderRadius: 16,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
    gap: 10,
  },
  awaitingMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  awaitingNote: {
    marginTop: 4,
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 12,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
  },
});
