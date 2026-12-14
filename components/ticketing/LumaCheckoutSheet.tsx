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
  type TableHold,
  type VenueItem,
  type VenueLayout,
} from "@/services/venueLayoutService";
import {
  hapticLight,
  hapticRefreshDone,
  hapticTick,
  hapticWarning,
} from "@/utils/haptics";

type SheetStep = "select" | "checkout" | "awaiting_payment" | "confirmed";
type PaidMethod = "mtn_momo" | "airtel_money";

interface LumaCheckoutSheetProps {
  visible: boolean;
  event: Event;
  config: EventTicketingConfig;
  /** Optional 2D/3D venue layout enabling interactive table/zone selection. */
  venueLayout?: VenueLayout | null;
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
  onClose,
  onOpenTicket,
  onBooked,
}: LumaCheckoutSheetProps) {
  const insets = useAppSafeAreaInsets();
  const { user } = useAuth();
  const { addBookings, checkOrderStatus } = useBookings();

  const bookableTables = useMemo(
    () => (venueLayout ? venueLayout.items.filter((i) => i.bookable) : []),
    [venueLayout],
  );
  const hasVenueMap = Boolean(event.isPaid && venueLayout && bookableTables.length > 0);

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

  // Release any unconsumed atomic table hold when closing the sheet
  const releaseActiveHold = () => {
    const hold = activeHoldRef.current;
    if (hold) {
      activeHoldRef.current = null;
      setActiveHold(null);
      setHoldSecondsLeft(0);
      void releaseTableHold(hold.id);
    }
  };

  const handleClose = () => {
    if (busy) return;
    if (step !== "confirmed" && step !== "awaiting_payment") {
      releaseActiveHold();
    }
    onClose();
  };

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
    const firstOpenTable =
      bookableTables.find((t) => !isVenueItemSoldOut(t)) ?? bookableTables[0] ?? null;
    setSelectedTableId(firstOpenTable?.id ?? null);
    setQuantity(1);
    setStep("select");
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
  }, [visible, config.tiers, user?.username, user?.email, user?.phone]);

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

  // Keep guestNames array length synced with selected ticket quantity
  useEffect(() => {
    setGuestNames((prev) => {
      if (prev.length === quantity) return prev;
      if (prev.length > quantity) return prev.slice(0, quantity);
      return [...prev, ...Array.from({ length: quantity - prev.length }, () => "")];
    });
  }, [quantity]);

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

  const spotsLeft = hasVenueMap && selectedTable
    ? availableSeatsForItem(selectedTable)
    : selectedTier
      ? remainingSpots(selectedTier)
      : null;

  const isPaidTier = hasVenueMap
    ? (selectedTable?.price ?? 0) > 0
    : (selectedTier?.price ?? 0) > 0;

  // Free RSVP is individual-only (1 pass per person); paid events & venue tables allow booking for guests.
  const maxQty = useMemo(() => {
    if (hasVenueMap && selectedTable) {
      if (isVenueItemSoldOut(selectedTable)) return 0;
      return Math.max(1, Math.min(10, availableSeatsForItem(selectedTable)));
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
    ? selectedTable.price
    : (selectedTier?.price ?? 0);
  // Whole-table reservations charge the single table price regardless of how many guests (1..seats) sit at the table.
  const totalPrice = isWholeTableOrder ? unitPrice : unitPrice * quantity;
  const isPaidOrder = totalPrice > 0;
  const currency =
    (hasVenueMap && selectedTable?.currency) ||
    selectedTier?.currency ||
    event.currency ||
    "RWF";
  const activeSelectionName =
    hasVenueMap && selectedTable
      ? selectedTable.label
      : (selectedTier?.name ?? "General Admission");
  const issuedBooking = issuedBookings[activePassIndex] ?? issuedBookings[0] ?? null;

  const selectTable = (item: VenueItem) => {
    if (!item.bookable || isVenueItemSoldOut(item)) return;
    setSelectedTableId(item.id);
    const avail = availableSeatsForItem(item);
    setQuantity((q) => Math.max(1, Math.min(q, Math.min(10, avail))));
    setError(null);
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
    const next = Math.max(1, Math.min(maxQty, quantity + delta));
    if (next !== quantity) {
      hapticTick();
      setQuantity(next);
    }
  };

  const goToCheckout = async () => {
    if (holdingBusy) return;
    if (!selectedTier || maxQty <= 0) {
      hapticWarning();
      setError("This ticket tier is currently sold out.");
      return;
    }
    hapticLight();
    setError(null);

    // Acquire a real 10-minute atomic table hold before collecting details/payment
    if (hasVenueMap && selectedTable) {
      setHoldingBusy(true);
      try {
        const holdQty = selectedTable.bookMode === "table" ? 1 : quantity;
        const hold = await createTableHold(event.id, {
          tableId: selectedTable.id,
          quantity: holdQty,
        });
        if (hold) {
          setActiveHold(hold);
          setHoldSecondsLeft(
            Math.max(0, Math.floor((Date.parse(hold.expiresAt) - Date.now()) / 1000)),
          );
        }
      } catch (err) {
        hapticWarning();
        setError(
          err instanceof Error
            ? err.message
            : "This table was just reserved by someone else. Please pick another.",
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
    if (busy || !selectedTier || !user) return;
    const cleanedNames = guestNames.slice(0, quantity).map((n) => n.trim());
    const missingIdx = cleanedNames.findIndex((n) => n.length < 2);
    if (missingIdx !== -1) {
      hapticWarning();
      setError(
        quantity === 1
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

      // Issue one individual QR pass per guest (all sharing the same delivery email & orderId)
      const perPassPrice = isWholeTableOrder
        ? Math.round(totalPrice / Math.max(1, cleanedNames.length))
        : unitPrice;
      const bookingsList = await addBookings(
        cleanedNames.map((guestName, idx) => ({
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
          tierId: hasVenueMap && selectedTable ? selectedTable.id : selectedTier.id,
          tierName: activeSelectionName,
          unitPrice: perPassPrice,
          attendeeName: guestName,
          attendeeEmail: deliveryEmail || undefined,
          attendeePhone: normalizedPaymentPhone || attendeePhone.trim() || user.phone,
          paymentMethod: isPaidOrder ? paymentMethod : "free",
          paymentRef,
          orderId,
          holdId: activeHold?.id,
          tableId: hasVenueMap && selectedTable ? selectedTable.id : undefined,
          tableLabel: hasVenueMap && selectedTable ? selectedTable.label : undefined,
          initialStatus: "confirmed",
        })),
      );

      // Hold is now consumed by the server order
      activeHoldRef.current = null;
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

      if (hasVenueMap && selectedTable) {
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
            {step === "checkout" ? (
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
                    ? "Buy Tickets"
                    : "Register"
                  : step === "checkout"
                    ? isPaidOrder
                      ? "Checkout"
                      : "Your Details"
                    : step === "awaiting_payment"
                      ? "Approve Payment"
                      : "You're In"}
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
                  <Ionicons name="calendar-outline" size={14} color="#F5B82E" />
                  <Text style={styles.eventMetaText} numberOfLines={1}>
                    {event.date} · {event.time} · {formatEventLocation(event)}
                  </Text>
                </View>

                {/* Interactive 2D / 3D Venue Table Picker (when organiser designed a room) */}
                {hasVenueMap && venueLayout ? (
                  <>
                    <VenueMapCanvas
                      layout={venueLayout}
                      mode="select"
                      selectedId={selectedTable?.id ?? null}
                      onSelectItem={selectTable}
                      height={265}
                    />
                    {selectedTable ? (
                      <View style={styles.selectedTableBanner}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <View style={styles.tierNameRow}>
                            <Text style={styles.tierName}>{selectedTable.label}</Text>
                            <View style={styles.tableModeChip}>
                              <Text style={styles.tableModeChipText}>
                                {selectedTable.bookMode === "table"
                                  ? `Whole table · ${selectedTable.seats} seats`
                                  : `${availableSeatsForItem(selectedTable)} seats left`}
                              </Text>
                            </View>
                          </View>
                          {selectedTable.perk ? (
                            <Text style={styles.tierDesc}>{selectedTable.perk}</Text>
                          ) : null}
                        </View>
                        <Text style={styles.tierPrice}>
                          {currency} {selectedTable.price.toLocaleString()}
                        </Text>
                      </View>
                    ) : (
                      <Text style={styles.tierMeta}>
                        Tap any available table, booth, or zone on the map above.
                      </Text>
                    )}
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
                          {tier.description ? (
                            <Text style={styles.tierDesc} numberOfLines={2}>
                              {tier.description}
                            </Text>
                          ) : null}
                          <Text style={styles.tierMeta}>
                            {soldOut
                              ? "Sold out"
                              : rem !== null
                                ? `${rem} ${rem === 1 ? "spot" : "spots"} remaining`
                                : "Available"}
                          </Text>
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

                {/* Quantity stepper (Paid events & tables — Free RSVP is 1 pass per individual) */}
                {maxQty > 0 ? (
                  isPaidTier ? (
                    <View style={styles.qtyBar}>
                      <View style={{ flex: 1, paddingRight: 10 }}>
                        <Text style={styles.qtyTitle}>
                          {isWholeTableOrder ? "Guests at this table" : "Tickets"}
                        </Text>
                        <Text style={styles.qtySub}>
                          {isWholeTableOrder
                            ? `Up to ${maxQty} named passes included in table price`
                            : "Book for yourself or others · name each guest next"}
                        </Text>
                      </View>
                      <View style={styles.stepper}>
                        <Pressable
                          onPress={() => adjustQty(-1)}
                          disabled={quantity <= 1}
                          style={[
                            styles.stepperBtn,
                            quantity <= 1 && styles.stepperBtnDisabled,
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
                  ) : (
                    <View style={styles.individualNoteRow}>
                      <Ionicons name="person-outline" size={14} color="#F5B82E" />
                      <Text style={styles.individualNoteText}>
                        Individual RSVP · 1 personal pass per attendee
                      </Text>
                    </View>
                  )
                ) : null}
              </View>
            ) : null}

            {/* STEP 2: ATTENDEE INFO & PAYMENT */}
            {step === "checkout" && selectedTier ? (
              <View style={styles.sectionStack}>
                {/* Active 10-minute Atomic Table Hold Banner */}
                {activeHold && holdSecondsLeft > 0 ? (
                  <View style={styles.holdCountdownPill}>
                    <Ionicons name="time-outline" size={14} color="#F5B82E" />
                    <Text style={styles.holdCountdownText}>
                      {activeSelectionName} held for you ·{" "}
                      {String(Math.floor(holdSecondsLeft / 60)).padStart(2, "0")}:
                      {String(holdSecondsLeft % 60).padStart(2, "0")}
                    </Text>
                  </View>
                ) : null}

                {/* Selected Order Summary Pill */}
                <View style={styles.orderSummaryRow}>
                  <View style={styles.orderSummaryLeft}>
                    <Text style={styles.orderSummaryTitle}>
                      {isWholeTableOrder
                        ? `${activeSelectionName} · ${quantity} ${quantity === 1 ? "guest" : "guests"}`
                        : `${quantity} × ${activeSelectionName}`}
                    </Text>
                    <Text style={styles.orderSummarySub}>
                      Instant scannable QR pass on completion
                    </Text>
                  </View>
                  <Text style={styles.orderSummaryAmount}>
                    {isPaidOrder ? `${currency} ${totalPrice.toLocaleString()}` : "Free"}
                  </Text>
                </View>

                {/* Attendee Names (one per ticket) + Single Delivery Email */}
                <View style={styles.groupBlock}>
                  <Text style={styles.groupEyebrow}>
                    {quantity === 1
                      ? "ATTENDEE NAME"
                      : `ATTENDEE NAMES (${quantity} INDIVIDUAL PASSES)`}
                  </Text>
                  {guestNames.slice(0, quantity).map((nameValue, idx) => (
                    <View key={`guest-${idx}`} style={styles.guestInputWrap}>
                      {quantity > 1 ? (
                        <Text style={styles.guestInputLabel}>
                          Ticket {idx + 1}
                          {idx === 0 ? " · Full name (yours or guest's)" : " · Guest full name"}
                        </Text>
                      ) : null}
                      <View style={styles.inputRow}>
                        <Ionicons name="person-outline" size={16} color="rgba(255,255,255,0.5)" />
                        <TextInput
                          value={nameValue}
                          onChangeText={(v) => updateGuestName(idx, v)}
                          placeholder={
                            quantity === 1
                              ? isPaidOrder
                                ? "Full name (yours or who you're booking for)"
                                : "Your full name"
                              : `Guest ${idx + 1} full name`
                          }
                          placeholderTextColor="rgba(255,255,255,0.38)"
                          style={styles.input}
                          autoCapitalize="words"
                        />
                      </View>
                    </View>
                  ))}

                  <Text style={[styles.groupEyebrow, { marginTop: 4 }]}>
                    {quantity > 1 ? "DELIVERY EMAIL (ALL TICKETS)" : "EMAIL"}
                  </Text>
                  <View style={styles.inputRow}>
                    <Ionicons name="mail-outline" size={16} color="rgba(255,255,255,0.5)" />
                    <TextInput
                      value={attendeeEmail}
                      onChangeText={setAttendeeEmail}
                      placeholder={
                        quantity > 1
                          ? "One email where all tickets will be sent"
                          : "Email for pass & event updates (optional)"
                      }
                      placeholderTextColor="rgba(255,255,255,0.38)"
                      style={styles.input}
                      keyboardType="email-address"
                      autoCapitalize="none"
                    />
                  </View>
                  {!isPaidOrder ? (
                    <View style={styles.inputRow}>
                      <Ionicons name="call-outline" size={16} color="rgba(255,255,255,0.5)" />
                      <TextInput
                        value={attendeePhone}
                        onChangeText={setAttendeePhone}
                        placeholder="Phone number (optional)"
                        placeholderTextColor="rgba(255,255,255,0.38)"
                        style={styles.input}
                        keyboardType="phone-pad"
                      />
                    </View>
                  ) : null}
                </View>

                {/* Payment Method (Paid Orders Only) */}
                {isPaidOrder ? (
                  <View style={styles.groupBlock}>
                    <Text style={styles.groupEyebrow}>PAYMENT METHOD</Text>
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
                          color="#F5B82E"
                        />
                        <TextInput
                          value={momoPhone}
                          onChangeText={setMomoPhone}
                          placeholder={
                            paymentMethod === "mtn_momo"
                              ? "0788 123 456"
                              : "0732 123 456"
                          }
                          placeholderTextColor="rgba(255,255,255,0.38)"
                          style={styles.input}
                          keyboardType="phone-pad"
                          maxLength={14}
                        />
                      </View>
                      <Text style={styles.payHint}>
                        {paymentMethod === "mtn_momo"
                          ? "You'll receive an MTN MoMo prompt on your phone to confirm payment."
                          : "You'll receive an Airtel Money prompt on your phone to confirm payment."}
                      </Text>
                    </View>

                    {/* Clean Breakdown */}
                    <View style={styles.breakdown}>
                      <View style={styles.breakdownRow}>
                        <Text style={styles.breakdownLabel}>
                          {isWholeTableOrder
                            ? `${activeSelectionName} (whole table)`
                            : `${quantity} × ${activeSelectionName}`}
                        </Text>
                        <Text style={styles.breakdownVal}>
                          {currency} {totalPrice.toLocaleString()}
                        </Text>
                      </View>
                      <View style={styles.breakdownRow}>
                        <Text style={styles.breakdownLabel}>Service fee</Text>
                        <Text style={styles.breakdownVal}>Free</Text>
                      </View>
                      <View style={[styles.breakdownRow, styles.breakdownTotalRow]}>
                        <Text style={styles.breakdownTotalLabel}>Total</Text>
                        <Text style={styles.breakdownTotalVal}>
                          {currency} {totalPrice.toLocaleString()}
                        </Text>
                      </View>
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* STEP 2.5: AWAITING MOBILE MONEY APPROVAL */}
            {step === "awaiting_payment" && pendingOrder ? (
              <View style={styles.awaitingWrap}>
                <View style={styles.awaitingIconRing}>
                  <ActivityIndicator size="small" color="#F5B82E" />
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
                  <Ionicons name="checkmark" size={28} color="#141108" />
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
                      color="#F5B82E"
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
                    <ActivityIndicator size="small" color="#141108" />
                  ) : (
                    <>
                      <Text style={styles.primaryBtnText}>
                        {maxQty <= 0
                          ? "Sold Out"
                          : isPaidOrder
                            ? "Continue"
                            : "Continue · Free"}
                      </Text>
                      {maxQty > 0 ? (
                        <Ionicons name="arrow-forward" size={16} color="#141108" />
                      ) : null}
                    </>
                  )}
                </Pressable>
              </View>
            ) : step === "checkout" ? (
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
                  <ActivityIndicator size="small" color="#141108" />
                ) : (
                  <>
                    <Ionicons
                      name={isPaidOrder ? "lock-closed" : "ticket"}
                      size={16}
                      color="#141108"
                    />
                    <Text style={styles.primaryBtnText}>
                      {isPaidOrder
                        ? `Pay ${currency} ${totalPrice.toLocaleString()}`
                        : "Complete Registration"}
                    </Text>
                  </>
                )}
              </Pressable>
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
                    <ActivityIndicator size="small" color="#141108" />
                  ) : (
                    <>
                      <Ionicons name="refresh" size={16} color="#141108" />
                      <Text style={styles.primaryBtnText}>I've Approved · Check Now</Text>
                    </>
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
                  <Text style={styles.secondaryGhostText}>Change number or retry</Text>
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
                  <Ionicons name="qr-code-outline" size={17} color="#141108" />
                  <Text style={styles.primaryBtnText}>Open Digital Pass</Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleDownloadIssuedPdf()}
                  disabled={downloadingPdf}
                  style={styles.secondaryGhostBtn}
                  accessibilityRole="button"
                >
                  {downloadingPdf ? (
                    <ActivityIndicator size="small" color="#F5B82E" />
                  ) : (
                    <Text style={[styles.secondaryGhostText, { color: "#F5B82E" }]}>
                      Download PDF Ticket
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
    backgroundColor: "rgba(245, 184, 46, 0.11)",
    borderColor: "#F5B82E",
  },
  selectedTableBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    padding: 12,
    borderRadius: 16,
    backgroundColor: "rgba(245, 184, 46, 0.10)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.42)",
  },
  tableModeChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: "rgba(245, 184, 46, 0.18)",
  },
  tableModeChipText: {
    color: "#F5B82E",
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
    backgroundColor: "rgba(245, 184, 46, 0.18)",
  },
  approvalPillText: {
    color: "#F5B82E",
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
    color: "#F5B82E",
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
    borderColor: "#F5B82E",
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#F5B82E",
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
    color: "#F5B82E",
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
    backgroundColor: "rgba(245, 184, 46, 0.18)",
    borderColor: "#F5B82E",
  },
  passTabText: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  passTabTextActive: {
    color: "#F5B82E",
  },
  groupBlock: { gap: 9 },
  groupEyebrow: {
    color: "rgba(255, 255, 255, 0.52)",
    fontSize: 11,
    letterSpacing: 1,
    fontFamily: "Inter_700Bold",
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: 46,
    paddingHorizontal: 13,
    borderRadius: 14,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.11)",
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
    backgroundColor: "rgba(245, 184, 46, 0.14)",
    borderColor: "#F5B82E",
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
    color: "#F5B82E",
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
    backgroundColor: "#F5B82E",
    alignItems: "center",
    justifyContent: "center",
  },
  confirmedIconRingPending: {
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    borderWidth: 1.5,
    borderColor: "#F5B82E",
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
    backgroundColor: "rgba(245, 184, 46, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.28)",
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
    color: "#F5B82E",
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
    height: 48,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 20,
  },
  primaryBtnFull: {
    width: "100%",
    height: 50,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryBtnDisabled: {
    opacity: 0.45,
  },
  primaryBtnText: {
    color: "#141108",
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
    backgroundColor: "rgba(245, 184, 46, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.32)",
  },
  holdCountdownText: {
    color: "#F5B82E",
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
    backgroundColor: "rgba(245, 184, 46, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.34)",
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
