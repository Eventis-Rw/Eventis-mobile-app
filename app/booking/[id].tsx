import { Ionicons } from "@expo/vector-icons";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  ImageBackground,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";

import { getEventImage } from "@/constants/eventImages";
import { useEventClock } from "@/hooks/useEventClock";
import { getEventTiming } from "@/constants/eventPresentation";
import { useBookings } from "@/context/BookingsContext";
import { useListedEvent } from "@/context/EventsContext";
import { useColors } from "@/hooks/useColors";
import { EventisHeader } from "@/components/EventisHeader";
import { GlassSurface } from "@/components/GlassSurface";
import { downloadTicketPdf } from "@/services/ticketPdfService";
import { hapticLight, hapticRefreshDone } from "@/utils/haptics";

export default function BookingScreen() {
  // `id` is the event; `bookingId` (from My Bookings / a ticket) opens that booking's summary.
  const { id, bookingId } = useLocalSearchParams<{ id: string; bookingId?: string }>();
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { bookings, hasBookedEvent } = useBookings();
  const { event } = useListedEvent(id);
  const [quantity, setQuantity] = useState(1);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const isAlreadyBooked = hasBookedEvent(id ?? "");
  const activeBooking = bookings.find((b) => b.eventId === id && b.status !== "cancelled");
  const existingBooking = bookings.find((b) => b.id === bookingId && b.eventId === id) ?? activeBooking;
  const openTicket = () =>
    activeBooking && router.push({ pathname: "/ticket/[id]", params: { id: activeBooking.id } } as any);

  const handleDownloadPdf = async () => {
    const target = existingBooking ?? activeBooking;
    if (!target || downloadingPdf) return;
    hapticLight();
    setDownloadingPdf(true);
    try {
      await downloadTicketPdf(target.id, target.ticketCode);
      hapticRefreshDone();
    } catch (err) {
      Alert.alert(
        "Download PDF Ticket",
        err instanceof Error ? err.message : "Could not download the PDF ticket right now.",
      );
    } finally {
      setDownloadingPdf(false);
    }
  };

  const total = (event?.price ?? 0) * quantity;

  const now = useEventClock();
  const ended = event && getEventTiming(event, now).kind === "ended";
  if (ended && !existingBooking) {
    return <Redirect href={{ pathname: "/event/[id]", params: { id: event.id } }} />;
  }
  if (!event || ended) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <GlassSurface
          style={[
            styles.header,
            {
              paddingTop: insets.top + 8,
              borderWidth: 0,
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: colors.border,
              borderRadius: 0,
            },
          ]}
        >
          <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Go back" hitSlop={8}>
            <Ionicons name="chevron-back" size={24} color={colors.foreground} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Booking</Text>
          <View style={{ width: 24 }} />
        </GlassSurface>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
          {existingBooking ? (
            <View style={[styles.bookedCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.bookedHeader}>
                <Text style={[styles.sectionTitle, { color: colors.foreground, marginBottom: 0 }]} numberOfLines={2}>
                  {existingBooking.eventTitle}
                </Text>
                <View style={[styles.bookedStatus, { backgroundColor: `${bookingStatusColor(existingBooking.status, colors)}22` }]}>
                  <Text style={[styles.bookedStatusText, { color: bookingStatusColor(existingBooking.status, colors) }]}>
                    {existingBooking.status}
                  </Text>
                </View>
              </View>
              <BookedRow label="Date" value={`${formatDate(existingBooking.eventDate)} · ${existingBooking.eventTime}`} />
              <BookedRow label="Venue" value={existingBooking.eventLocation} />
              <BookedRow label="Ticket code" value={existingBooking.ticketCode} />
              <BookedRow
                label="Tickets"
                value={`${existingBooking.quantity} × ${existingBooking.isPaid ? "General Admission" : "Free Reservation"}`}
              />
              <BookedRow
                label="Total"
                value={
                  existingBooking.totalPrice === 0
                    ? "Free"
                    : `${existingBooking.currency} ${existingBooking.totalPrice.toLocaleString()}`
                }
              />
              <BookedRow label="Booked on" value={formatDate(existingBooking.purchasedAt)} />
              <Text style={[styles.eventMetaText, { color: colors.mutedForeground }]}>
                This event has ended or is no longer listed.
              </Text>
              <View style={styles.actionRow}>
                <Pressable
                  onPress={() => router.push({ pathname: "/ticket/[id]", params: { id: existingBooking.id } } as any)}
                  style={({ pressed }) => [styles.confirmBtn, { flex: 1, backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 }]}
                  accessibilityRole="button"
                >
                  <Ionicons name="qr-code-outline" size={18} color={colors.primaryForeground} />
                  <Text style={[styles.confirmBtnText, { color: colors.primaryForeground }]}>View Ticket</Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleDownloadPdf()}
                  disabled={downloadingPdf}
                  style={({ pressed }) => [
                    styles.pdfSecondaryBtn,
                    { borderColor: colors.border, backgroundColor: colors.secondary, opacity: pressed ? 0.8 : 1 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Download PDF Ticket"
                >
                  {downloadingPdf ? (
                    <ActivityIndicator size="small" color={colors.foreground} />
                  ) : (
                    <>
                      <Ionicons name="download-outline" size={18} color={colors.foreground} />
                      <Text style={[styles.pdfSecondaryBtnText, { color: colors.foreground }]}>PDF</Text>
                    </>
                  )}
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.notFound}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Event not found</Text>
              <Text style={[styles.eventMetaText, { color: colors.mutedForeground }]}>
                It may have ended or been removed.
              </Text>
            </View>
          )}
        </ScrollView>
      </View>
    );
  }

  const formatPrice = (amount: number) => `${event.currency} ${amount.toLocaleString()}`;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <EventisHeader title="Booking" align="center" onBack={() => router.back()} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + (isAlreadyBooked ? 100 : 24) }]}
        showsVerticalScrollIndicator={false}
      >
        {existingBooking ? (
          <View style={[styles.bookedCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.bookedHeader}>
              <Text style={[styles.sectionTitle, { color: colors.foreground, marginBottom: 0 }]}>Your booking</Text>
              <View style={[styles.bookedStatus, { backgroundColor: `${bookingStatusColor(existingBooking.status, colors)}22` }]}>
                <Text style={[styles.bookedStatusText, { color: bookingStatusColor(existingBooking.status, colors) }]}>
                  {existingBooking.status}
                </Text>
              </View>
            </View>
            <BookedRow label="Ticket code" value={existingBooking.ticketCode} />
            <BookedRow
              label="Tickets"
              value={`${existingBooking.quantity} × ${existingBooking.tableLabel ? `${existingBooking.tableLabel}` : existingBooking.tierName || (existingBooking.isPaid ? "General Admission" : "Free Reservation")}`}
            />
            <BookedRow
              label="Total"
              value={
                existingBooking.totalPrice === 0
                  ? "Free"
                  : `${existingBooking.currency} ${existingBooking.totalPrice.toLocaleString()}`
              }
            />
            <BookedRow label="Booked on" value={formatDate(existingBooking.purchasedAt)} />
          </View>
        ) : null}

        {/* Event summary */}
        <Animated.View
          entering={Platform.OS !== "web" ? FadeInDown.delay(80).springify() : undefined}
          style={[styles.eventCard, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          {(() => {
            const rawCover = (existingBooking?.eventImage || event.image || "").trim();
            if (!rawCover) {
              return (
                <View style={[styles.eventImage, styles.eventImageFallback, { backgroundColor: colors.secondary }]}>
                  <Ionicons name="ticket-outline" size={28} color={colors.primary} />
                </View>
              );
            }
            return (
              <ImageBackground
                source={getEventImage(rawCover)}
                style={styles.eventImage}
                imageStyle={styles.eventImageStyle}
              />
            );
          })()}
          <View style={styles.eventInfo}>
            <Text style={[styles.eventCategory, { color: colors.primary }]}>
              {event.category}
            </Text>
            <Text style={[styles.eventTitle, { color: colors.foreground }]} numberOfLines={2}>
              {event.title}
            </Text>
            <View style={styles.eventMeta}>
              <Ionicons name="calendar-outline" size={13} color={colors.mutedForeground} />
              <Text style={[styles.eventMetaText, { color: colors.mutedForeground }]}>
                {formatDate(event.date)} · {event.time}
              </Text>
            </View>
            <View style={styles.eventMeta}>
              <Ionicons name="location-outline" size={13} color={colors.mutedForeground} />
              <Text style={[styles.eventMetaText, { color: colors.mutedForeground }]} numberOfLines={1}>
                {event.location}
              </Text>
            </View>
          </View>
        </Animated.View>

        {/* Ticket type */}
        <Animated.View
          entering={Platform.OS !== "web" ? FadeInDown.delay(140).springify() : undefined}
        >
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Ticket Type</Text>
          <View
            style={[
              styles.ticketType,
              { backgroundColor: colors.card, borderColor: colors.primary },
            ]}
          >
            <View style={styles.ticketTypeLeft}>
              <View style={[styles.ticketDot, { backgroundColor: colors.primary }]} />
              <View>
                <Text style={[styles.ticketTypeName, { color: colors.foreground }]}>
                  {event.isPaid ? "General Admission" : "Free Entry"}
                </Text>
                <Text style={[styles.ticketTypeDesc, { color: colors.mutedForeground }]}>
                  {event.isPaid
                    ? event.organizerWebsite
                      ? "Redirected to organizer website"
                      : "Standard access"
                    : "Free reservation, no card required"}
                </Text>
              </View>
            </View>
            <Text style={[styles.ticketTypePriceText, { color: colors.foreground }]}>
              {!event.isPaid ? "Free" : event.price > 0 ? formatPrice(event.price) : "On ticket page"}
            </Text>
          </View>
        </Animated.View>

        {/* Quantity */}
        {!event.isPaid || !event.organizerWebsite ? (
          <Animated.View
            entering={Platform.OS !== "web" ? FadeInDown.delay(200).springify() : undefined}
          >
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Quantity</Text>
            <View style={[styles.quantityRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Pressable
                style={[
                  styles.qtyBtn,
                  { backgroundColor: quantity > 1 ? colors.secondary : colors.border },
                ]}
                onPress={() => setQuantity((q) => Math.max(1, q - 1))}
                disabled={quantity <= 1}
              >
                <Ionicons name="remove" size={18} color={quantity > 1 ? colors.foreground : colors.mutedForeground} />
              </Pressable>
              <Text style={[styles.qtyValue, { color: colors.foreground }]}>{quantity}</Text>
              <Pressable
                style={[styles.qtyBtn, { backgroundColor: colors.secondary }]}
                onPress={() => setQuantity((q) => Math.min(10, q + 1))}
              >
                <Ionicons name="add" size={18} color={colors.foreground} />
              </Pressable>
            </View>
          </Animated.View>
        ) : null}

        {/* Payment info */}
        {event.isPaid && (
          <Animated.View
            entering={Platform.OS !== "web" ? FadeInDown.delay(260).springify() : undefined}
            style={[styles.paymentNote, { backgroundColor: colors.glass, borderColor: colors.border }]}
          >
            <Ionicons name="card-outline" size={20} color={colors.primary} />
            <View style={styles.paymentNoteContent}>
              <Text style={[styles.paymentNoteTitle, { color: colors.foreground }]}>
                {event.organizerWebsite ? "External Payment" : "Payment Required"}
              </Text>
              <Text style={[styles.paymentNoteText, { color: colors.mutedForeground }]}>
                {event.organizerWebsite
                  ? "You'll be redirected to the organizer's website to complete payment securely."
                  : "Accepted: MTN MoMo & Airtel Money"}
              </Text>
            </View>
          </Animated.View>
        )}

        {/* Order summary */}
        <Animated.View
          entering={Platform.OS !== "web" ? FadeInDown.delay(300).springify() : undefined}
          style={[styles.summary, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Order Summary</Text>
          <View style={[styles.summaryRow, { borderBottomColor: colors.border }]}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>
              {event.isPaid ? "General Admission" : "Free Reservation"} × {quantity}
            </Text>
            <Text style={[styles.summaryValue, { color: colors.foreground }]}>
              {!event.isPaid ? "Free" : event.price > 0 ? formatPrice(event.price * quantity) : "On ticket page"}
            </Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>
              Service fee
            </Text>
            <Text style={[styles.summaryValue, { color: colors.mutedForeground }]}>
              {!event.isPaid || event.price <= 0 ? "—" : "Included"}
            </Text>
          </View>
          <View style={[styles.totalRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.totalLabel, { color: colors.foreground }]}>Total</Text>
            <Text style={[styles.totalValue, { color: event.isPaid ? colors.foreground : colors.success }]}>
              {!event.isPaid ? "Free" : event.price > 0 ? formatPrice(total) : "On ticket page"}
            </Text>
          </View>
        </Animated.View>
      </ScrollView>

      {isAlreadyBooked ? <GlassSurface
        style={[
          styles.bottomBar,
          {
            borderWidth: 0,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: colors.border,
            paddingBottom: insets.bottom + 12,
            borderRadius: 0,
          },
        ]}
      >
        <View style={styles.actionRow}>
          <Pressable
            style={[
              styles.confirmBtn,
              {
                flex: 1,
                backgroundColor: colors.primary,
                borderRadius: 999,
              },
            ]}
            onPress={openTicket}
            accessibilityRole="button"
          >
            <Ionicons
              name="qr-code-outline"
              size={20}
              color={colors.primaryForeground}
            />
            <Text style={[styles.confirmBtnText, { color: colors.primaryForeground }]}>
              View Ticket
            </Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [
              styles.pdfSecondaryBtn,
              {
                borderColor: colors.border,
                backgroundColor: colors.card,
                borderRadius: 999,
                opacity: pressed || downloadingPdf ? 0.8 : 1,
              },
            ]}
            onPress={() => void handleDownloadPdf()}
            disabled={downloadingPdf}
            accessibilityRole="button"
            accessibilityLabel="Download PDF Ticket"
          >
            {downloadingPdf ? (
              <ActivityIndicator size="small" color={colors.foreground} />
            ) : (
              <>
                <Ionicons name="download-outline" size={19} color={colors.foreground} />
                <Text style={[styles.pdfSecondaryBtnText, { color: colors.foreground }]}>
                  PDF
                </Text>
              </>
            )}
          </Pressable>
        </View>
      </GlassSurface> : null}
    </View>
  );
}

function bookingStatusColor(
  status: "confirmed" | "pending" | "cancelled",
  colors: ReturnType<typeof useColors>,
) {
  return status === "confirmed" ? colors.success : status === "pending" ? colors.warning : colors.destructive;
}

function BookedRow({ label, value }: { label: string; value: string }) {
  const colors = useColors();
  return (
    <View style={styles.bookedRow}>
      <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.summaryValue, { color: colors.foreground }]}>{value}</Text>
    </View>
  );
}

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  notFound: { alignItems: "center", gap: 8, paddingTop: 40 },
  bookedCard: { borderRadius: 20, borderWidth: 1, padding: 16, gap: 10 },
  bookedHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  bookedStatus: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  bookedStatusText: { fontSize: 12, fontFamily: "Inter_600SemiBold", textTransform: "capitalize" },
  bookedRow: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: { fontSize: 17, fontFamily: "Inter_600SemiBold" },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 20, gap: 24 },
  eventCard: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: "hidden",
    flexDirection: "row",
  },
  eventImage: { width: 100, height: 110 },
  eventImageStyle: {},
  eventInfo: { flex: 1, padding: 12, gap: 4 },
  eventCategory: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  eventTitle: { fontSize: 15, fontFamily: "Inter_600SemiBold", lineHeight: 22 },
  eventMeta: { flexDirection: "row", alignItems: "center", gap: 5 },
  eventMetaText: { fontSize: 12, fontFamily: "Inter_400Regular" },
  sectionTitle: { fontSize: 16, fontFamily: "Inter_700Bold", marginBottom: 12 },
  ticketType: {
    flexDirection: "row",
    alignItems: "center",
    padding: 16,
    borderRadius: 16,
    borderWidth: 1.5,
    gap: 12,
  },
  ticketTypeLeft: { flex: 1, flexDirection: "row", alignItems: "flex-start", gap: 12 },
  ticketDot: { width: 10, height: 10, borderRadius: 5, marginTop: 4 },
  ticketTypeName: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  ticketTypeDesc: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  ticketTypePriceText: { fontSize: 16, fontFamily: "Inter_700Bold" },
  quantityRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    gap: 24,
    justifyContent: "center",
  },
  qtyBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  qtyValue: { fontSize: 22, fontFamily: "Inter_700Bold", minWidth: 32, textAlign: "center" },
  paymentNote: {
    flexDirection: "row",
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    gap: 12,
    alignItems: "flex-start",
  },
  paymentNoteContent: { flex: 1, gap: 4 },
  paymentNoteTitle: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  paymentNoteText: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 20 },
  summary: { borderRadius: 20, borderWidth: 1, padding: 18, gap: 12 },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  summaryLabel: { fontSize: 14, fontFamily: "Inter_400Regular" },
  summaryValue: { fontSize: 14, fontFamily: "Inter_500Medium" },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  totalLabel: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  totalValue: { fontSize: 22, fontFamily: "Inter_700Bold" },
  bottomBar: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  confirmBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 18,
    borderRadius: 16,
  },
  confirmBtnText: { color: "#fff", fontSize: 17, fontFamily: "Inter_700Bold" },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  pdfSecondaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 18,
    borderRadius: 16,
    borderWidth: 1,
  },
  pdfSecondaryBtnText: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  eventImageFallback: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
  },
});
