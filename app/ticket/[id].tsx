import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import * as Clipboard from "expo-clipboard";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { EventisHeader } from "@/components/EventisHeader";
import { EventisShareIcon } from "@/components/icons/EventisActionIcons";
import { SectionState } from "@/components/profile/ProfileSection";
import {
  EventTicketStubCard,
  resolveMobileTicketPalette,
} from "@/components/ticketing/EventTicketStubCard";
import { getEventImage } from "@/constants/eventImages";
import { getAccountType, useAuth } from "@/context/AuthContext";
import { useBookings } from "@/context/BookingsContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { downloadTicketPdf } from "@/services/ticketPdfService";
import { localToday } from "@/utils/dates";
import { hapticLight, hapticRefreshDone, hapticTick, hapticWarning } from "@/utils/haptics";

function formatDate(date: string) {
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function paymentMethodLabel(method?: string): string | null {
  switch (method) {
    case "mtn_momo":
      return "MTN MoMo";
    case "airtel_money":
      return "Airtel Money";
    case "card":
      return "Card";
    case "free":
      return "Free RSVP";
    default:
      return null;
  }
}

/** Luxury Apple-Wallet / Luma digital pass shown at the event entrance. */
export default function TicketScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { bookings, getBooking, cancelBooking, isLoading } = useBookings();
  const { user } = useAuth();
  const canReview = getAccountType(user) === "customer";
  const [copied, setCopied] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [selectedId, setSelectedId] = useState<string>(id ?? "");

  React.useEffect(() => {
    if (id) setSelectedId(id);
  }, [id]);

  const booking = getBooking(selectedId || id || "");
  const siblingPasses = React.useMemo(() => {
    if (!booking) return [];
    return bookings.filter(
      (b) => b.eventId === booking.eventId && b.status !== "cancelled",
    );
  }, [bookings, booking]);

  if (!booking) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <EventisHeader title="Digital Pass" align="center" onBack={() => router.back()} />
        <View style={styles.missing}>
          {isLoading ? (
            <SectionState kind="loading" message="Loading your ticket…" />
          ) : (
            <SectionState
              kind="empty"
              icon="ticket-outline"
              title="Ticket not found"
              message="This pass may have been removed. Your active passes live in My Tickets."
              actionLabel="My tickets"
              onAction={() =>
                router.replace({ pathname: "/(tabs)/profile", params: { tab: "tickets" } } as any)
              }
            />
          )}
        </View>
      </View>
    );
  }

  const today = localToday();
  const isCancelled = booking.status === "cancelled";
  const isPending = booking.status === "pending";
  const isCheckedIn = Boolean(booking.checkedInAt);
  const isPast = booking.eventDate < today;
  const isValid = !isCancelled && !isPending && !isPast;
  const canCancel = !isCancelled && !isPast && !isCheckedIn;

  const statusMeta = isCancelled
    ? { label: "Cancelled", color: "#F87171", bg: "rgba(248, 113, 113, 0.16)" }
    : isPending
      ? { label: "Pending approval", color: "#F5B82E", bg: "rgba(245, 184, 46, 0.18)" }
      : isCheckedIn
        ? { label: "Checked in", color: "#34D399", bg: "rgba(52, 211, 153, 0.18)" }
        : isPast
          ? { label: "Ended", color: "#9CA3AF", bg: "rgba(156, 163, 175, 0.16)" }
          : { label: "Confirmed", color: "#34D399", bg: "rgba(52, 211, 153, 0.18)" };

  const tierLabel = booking.tierName || (booking.isPaid ? "General Admission" : "Free RSVP");
  const methodLabel = paymentMethodLabel(booking.paymentMethod);

  const handleDownloadPdf = async () => {
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    hapticLight();
    try {
      await downloadTicketPdf(booking.id, booking.ticketCode);
      hapticRefreshDone();
    } catch (err) {
      hapticWarning();
      Alert.alert(
        "PDF Ticket",
        err instanceof Error ? err.message : "Could not download the PDF ticket right now.",
      );
    } finally {
      setDownloadingPdf(false);
    }
  };

  const copyCode = async () => {
    await Clipboard.setStringAsync(booking.ticketCode).catch(() => {});
    hapticRefreshDone();
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const sharePass = async () => {
    hapticLight();
    try {
      await Share.share({
        message: `My Eventis pass for ${booking.eventTitle}\n${formatDate(booking.eventDate)} · ${booking.eventTime}\n${booking.eventLocation}\nTicket: ${tierLabel} (×${booking.quantity})\nCode: ${booking.ticketCode}`,
      });
    } catch {}
  };

  const handleConfirmCancel = async () => {
    if (cancelling) return;
    setCancelling(true);
    try {
      await cancelBooking(booking.id);
      setConfirmCancel(false);
    } finally {
      setCancelling(false);
    }
  };

  const passPalette = resolveMobileTicketPalette(booking);

  return (
    <View style={[styles.root, { backgroundColor: "#0A090D" }]}>
      {/* Live event-banner color adoption backdrop */}
      <Image
        source={getEventImage(booking.eventImage)}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
        blurRadius={64}
      />
      <BlurView tint="dark" intensity={72} style={StyleSheet.absoluteFill} pointerEvents="none" />
      <View
        style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(8, 8, 12, 0.62)" }]}
        pointerEvents="none"
      />

      {/* Transparent Floating Dark-Safe Top Bar (always crisp in both Light & Dark phone modes) */}
      <View style={[styles.floatingHeader, { paddingTop: Math.max(insets.top, 12) + 6 }]}>
        <Pressable
          onPress={() => {
            hapticTick();
            router.back();
          }}
          hitSlop={10}
          style={({ pressed }) => [styles.headerGlassBtn, pressed && { opacity: 0.72 }]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
        </Pressable>

        <Text style={styles.floatingHeaderTitle}>Digital Pass</Text>

        <Pressable
          onPress={() => void sharePass()}
          hitSlop={10}
          style={({ pressed }) => [styles.headerGlassBtn, pressed && { opacity: 0.72 }]}
          accessibilityRole="button"
          accessibilityLabel="Share ticket details"
        >
          <EventisShareIcon size={18} color="#FFFFFF" />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 20) + 28 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Switch between individual guest passes when multiple tickets were booked for this event */}
        {siblingPasses.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.siblingRow}
          >
            {siblingPasses.map((pass, idx) => {
              const active = pass.id === booking.id;
              return (
                <Pressable
                  key={pass.id}
                  onPress={() => {
                    hapticTick();
                    setSelectedId(pass.id);
                    setCopied(false);
                  }}
                  style={[styles.siblingPill, active && styles.siblingPillActive]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                >
                  <Ionicons
                    name="person-outline"
                    size={13}
                    color={active ? "#141108" : "rgba(255,255,255,0.68)"}
                  />
                  <Text
                    style={[
                      styles.siblingPillText,
                      active && styles.siblingPillTextActive,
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

        {/* Event-Branded Boarding-Pass Stub (adopts event banner colors for paid & free tickets) */}
        <EventTicketStubCard
          booking={booking}
          attendeeDisplayName={booking.attendeeName || user?.username || "Guest"}
          formattedDate={formatDate(booking.eventDate)}
          tierLabel={tierLabel}
          statusMeta={statusMeta}
          methodLabel={methodLabel}
          isPending={isPending}
          isValid={isValid}
          isCheckedIn={isCheckedIn}
          isCancelled={isCancelled}
          isPast={isPast}
          copied={copied}
          onCopyCode={() => void copyCode()}
        />

        {/* Primary Download PDF Ticket CTA adopting event's accent color */}
        {!isPending && !isCancelled ? (
          <Pressable
            onPress={() => void handleDownloadPdf()}
            disabled={downloadingPdf}
            style={({ pressed }) => [
              styles.pdfPrimaryBtn,
              { backgroundColor: passPalette.accentPrimary },
              downloadingPdf && { opacity: 0.72 },
              pressed && !downloadingPdf && { opacity: 0.88, transform: [{ scale: 0.985 }] },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Download PDF ticket"
          >
            {downloadingPdf ? (
              <ActivityIndicator size="small" color={passPalette.textOnPrimary} />
            ) : (
              <>
                <Ionicons name="download-outline" size={18} color={passPalette.textOnPrimary} />
                <Text style={[styles.pdfPrimaryBtnText, { color: passPalette.textOnPrimary }]}>
                  Download PDF Ticket
                </Text>
              </>
            )}
          </Pressable>
        ) : null}

        {/* Frosted Action Card */}
        <View style={styles.actionsCard}>
          <ActionRow
            icon="calendar-outline"
            label="View event details"
            onPress={() => {
              hapticTick();
              router.push({ pathname: "/event/[id]", params: { id: booking.eventId } } as any);
            }}
          />
          <ActionRow
            icon="receipt-outline"
            label="Booking summary"
            onPress={() => {
              hapticTick();
              router.push({
                pathname: "/booking/[id]",
                params: { id: booking.eventId, bookingId: booking.id },
              } as any);
            }}
          />
          {isPast && !isCancelled && canReview ? (
            <ActionRow
              icon="star-outline"
              label="Rate this event"
              onPress={() => {
                hapticTick();
                router.push({ pathname: "/(tabs)/profile", params: { tab: "reviews" } } as any);
              }}
            />
          ) : null}
          <ActionRow
            icon="flag-outline"
            label="Report a problem"
            onPress={() => {
              hapticTick();
              router.push({
                pathname: "/report-problem",
                params: { reference: booking.ticketCode, category: "bookings" },
              } as any);
            }}
          />
          {canCancel ? (
            <ActionRow
              icon="close-circle-outline"
              label="Cancel registration"
              destructive
              onPress={() => setConfirmCancel(true)}
            />
          ) : null}
        </View>
      </ScrollView>

      <ChatConfirmDialog
        visible={confirmCancel}
        title="Cancel this ticket?"
        description={`Your pass (${booking.ticketCode}) for ${booking.eventTitle} will be deactivated and can no longer be used for entry.`}
        confirmLabel="Cancel ticket"
        destructive
        busy={cancelling}
        onConfirm={() => void handleConfirmCancel()}
        onClose={() => setConfirmCancel(false)}
      />
    </View>
  );
}

function PassMeta({
  label,
  value,
  align = "left",
  accent = false,
}: {
  label: string;
  value: string;
  align?: "left" | "right";
  accent?: boolean;
}) {
  return (
    <View style={[styles.metaCell, align === "right" && { alignItems: "flex-end" }]}>
      <Text style={styles.metaLabel}>{label}</Text>
      <Text
        style={[
          styles.metaValue,
          align === "right" && { textAlign: "right" },
          accent && { color: "#F5B82E" },
        ]}
        numberOfLines={2}
      >
        {value}
      </Text>
    </View>
  );
}

function ActionRow({
  icon,
  label,
  destructive = false,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  destructive?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.actionRow, pressed && { opacity: 0.72 }]}
      accessibilityRole="button"
    >
      <Ionicons
        name={icon}
        size={19}
        color={destructive ? "#F87171" : "rgba(255, 255, 255, 0.78)"}
      />
      <Text style={[styles.actionLabel, destructive && { color: "#F87171" }]}>
        {label}
      </Text>
      <Ionicons name="chevron-forward" size={16} color="rgba(255, 255, 255, 0.35)" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  missing: { padding: 16 },
  floatingHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  floatingHeaderTitle: {
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  headerGlassBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
  },
  content: { paddingHorizontal: 16, paddingTop: 6, gap: 16 },
  siblingRow: {
    flexDirection: "row",
    gap: 8,
    paddingBottom: 2,
  },
  siblingPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
    maxWidth: 180,
  },
  siblingPillActive: {
    backgroundColor: "#F5B82E",
    borderColor: "#F5B82E",
  },
  siblingPillText: {
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  siblingPillTextActive: {
    color: "#141108",
    fontFamily: "Inter_700Bold",
  },
  passCard: {
    borderRadius: 26,
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
    overflow: "hidden",
  },
  coverWrap: {
    height: 176,
    justifyContent: "space-between",
    padding: 16,
  },
  coverTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  tierChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
  tierChipText: {
    color: "#141108",
    fontSize: 10.5,
    letterSpacing: 0.7,
    fontFamily: "Inter_700Bold",
  },
  statusChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusChipText: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  coverBottom: { gap: 4 },
  eventTitle: {
    color: "#FFFFFF",
    fontSize: 22,
    lineHeight: 27,
    letterSpacing: -0.4,
    fontFamily: "Inter_700Bold",
  },
  eventDateLine: {
    color: "rgba(255, 255, 255, 0.76)",
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  detailsBody: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 16,
    gap: 14,
  },
  infoGrid: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 14,
  },
  metaCell: { flex: 1, gap: 3 },
  metaLabel: {
    color: "rgba(255, 255, 255, 0.45)",
    fontSize: 10.5,
    letterSpacing: 0.9,
    fontFamily: "Inter_700Bold",
  },
  metaValue: {
    color: "#FFFFFF",
    fontSize: 14.5,
    lineHeight: 19,
    fontFamily: "Inter_600SemiBold",
  },
  paymentStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.08)",
  },
  paymentStripText: {
    flex: 1,
    color: "rgba(255, 255, 255, 0.60)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  tearRow: {
    flexDirection: "row",
    alignItems: "center",
    height: 24,
    position: "relative",
  },
  notch: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#08080A",
  },
  notchLeft: { marginLeft: -11 },
  notchRight: { marginRight: -11 },
  dashTrack: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 8,
  },
  dash: {
    width: 6,
    height: 1.5,
    borderRadius: 1,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
  },
  qrSection: {
    alignItems: "center",
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 24,
    gap: 12,
  },
  pendingBox: {
    alignItems: "center",
    paddingVertical: 14,
    gap: 8,
  },
  pendingIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "rgba(245, 184, 46, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.34)",
    alignItems: "center",
    justifyContent: "center",
  },
  pendingTitle: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  pendingRefText: {
    color: "#F5B82E",
    fontSize: 12.5,
    letterSpacing: 1,
    fontFamily: "Inter_700Bold",
    marginTop: 2,
  },
  codeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  codeText: {
    color: "#FFFFFF",
    fontSize: 15,
    letterSpacing: 1.8,
    fontFamily: "Inter_700Bold",
  },
  scanHint: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
    paddingHorizontal: 8,
  },
  actionsCard: {
    borderRadius: 20,
    backgroundColor: "rgba(18, 18, 24, 0.62)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
    paddingHorizontal: 14,
    overflow: "hidden",
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    minHeight: 52,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.08)",
  },
  actionLabel: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_500Medium",
  },
  pdfPrimaryBtn: {
    height: 52,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  pdfPrimaryBtnText: {
    color: "#141108",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
});
