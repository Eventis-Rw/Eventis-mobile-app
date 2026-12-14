import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import {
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
import { QrCodeSvg } from "@/components/ticketing/QrCodeSvg";
import { getEventImage } from "@/constants/eventImages";
import { getAccountType, useAuth } from "@/context/AuthContext";
import { useBookings } from "@/context/BookingsContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { localToday } from "@/utils/dates";
import { hapticLight, hapticRefreshDone, hapticTick } from "@/utils/haptics";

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
  const qrValue = booking.qrPayload || booking.ticketCode;
  const methodLabel = paymentMethodLabel(booking.paymentMethod);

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

  return (
    <View style={[styles.root, { backgroundColor: "#08080A" }]}>
      <EventisHeader
        title="Digital Pass"
        align="center"
        onBack={() => router.back()}
        right={
          <Pressable
            onPress={() => void sharePass()}
            hitSlop={10}
            style={styles.headerShareBtn}
            accessibilityRole="button"
            accessibilityLabel="Share ticket details"
          >
            <EventisShareIcon size={18} color="#FFFFFF" />
          </Pressable>
        }
      />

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

        {/* Luxury Obsidian-Gold Perforated Pass */}
        <View style={styles.passCard}>
          {/* Cover Header */}
          <View style={styles.coverWrap}>
            <Image
              source={getEventImage(booking.eventImage)}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
            />
            <LinearGradient
              colors={["rgba(8,8,10,0.22)", "rgba(20,20,24,0.82)", "#141418"]}
              locations={[0, 0.65, 1]}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.coverTopRow}>
              <View style={styles.tierChip}>
                <Ionicons name="ticket" size={12} color="#141108" />
                <Text style={styles.tierChipText}>
                  {booking.tableLabel
                    ? `TABLE · ${booking.tableLabel.toUpperCase()}`
                    : tierLabel.toUpperCase()}
                </Text>
              </View>
              <View style={[styles.statusChip, { backgroundColor: statusMeta.bg }]}>
                <View style={[styles.statusDot, { backgroundColor: statusMeta.color }]} />
                <Text style={[styles.statusChipText, { color: statusMeta.color }]}>
                  {statusMeta.label}
                </Text>
              </View>
            </View>

            <View style={styles.coverBottom}>
              <Text style={styles.eventTitle} numberOfLines={2}>
                {booking.eventTitle}
              </Text>
              <Text style={styles.eventDateLine}>
                {formatDate(booking.eventDate)} · {booking.eventTime}
              </Text>
            </View>
          </View>

          {/* Details Grid */}
          <View style={styles.detailsBody}>
            <View style={styles.infoGrid}>
              <PassMeta label="GUEST" value={booking.attendeeName || user?.username || "Guest"} />
              <PassMeta
                label={booking.tableLabel ? "TABLE / ZONE" : "ADMITS"}
                value={
                  booking.tableLabel
                    ? booking.tableLabel
                    : `${booking.quantity} ${booking.quantity === 1 ? "person" : "people"}`
                }
                align="right"
                accent={Boolean(booking.tableLabel)}
              />
            </View>

            <View style={styles.infoGrid}>
              <PassMeta label="VENUE" value={booking.eventLocation} />
              <PassMeta
                label={booking.totalPrice === 0 ? "ENTRY" : "PAID"}
                value={
                  booking.totalPrice === 0
                    ? "Free"
                    : `${booking.currency} ${booking.totalPrice.toLocaleString()}`
                }
                align="right"
                accent={booking.totalPrice > 0}
              />
            </View>

            {methodLabel || booking.paymentRef ? (
              <View style={styles.paymentStrip}>
                <Ionicons name="shield-checkmark-outline" size={14} color="#F5B82E" />
                <Text style={styles.paymentStripText} numberOfLines={1}>
                  {[methodLabel, booking.paymentRef].filter(Boolean).join(" · Ref ")}
                </Text>
              </View>
            ) : null}
          </View>

          {/* Perforated Boarding-Pass Tear Line */}
          <View style={styles.tearRow}>
            <View style={[styles.notch, styles.notchLeft]} />
            <View style={styles.dashTrack}>
              {Array.from({ length: 22 }).map((_, i) => (
                <View key={i} style={styles.dash} />
              ))}
            </View>
            <View style={[styles.notch, styles.notchRight]} />
          </View>

          {/* Scannable QR Pass Section (hidden cleanly while pending host approval, matching Luma) */}
          <View style={styles.qrSection}>
            {isPending ? (
              <View style={styles.pendingBox}>
                <View style={styles.pendingIconWrap}>
                  <Ionicons name="time-outline" size={24} color="#F5B82E" />
                </View>
                <Text style={styles.pendingTitle}>Pending host approval</Text>
                <Text style={styles.scanHint}>
                  Your scannable QR pass will appear here automatically as soon as the host approves your request.
                </Text>
                <Text style={styles.pendingRefText}>Request Ref · {booking.ticketCode}</Text>
              </View>
            ) : (
              <>
                <QrCodeSvg value={qrValue} size={184} quietZone={12} dimmed={!isValid && !isCheckedIn} />

                <Pressable
                  onPress={() => void copyCode()}
                  style={({ pressed }) => [styles.codeBtn, pressed && { opacity: 0.72 }]}
                  accessibilityRole="button"
                  accessibilityLabel={`Ticket code ${booking.ticketCode}. Tap to copy`}
                >
                  <Text style={styles.codeText}>{booking.ticketCode}</Text>
                  <Ionicons
                    name={copied ? "checkmark-circle" : "copy-outline"}
                    size={16}
                    color="#F5B82E"
                  />
                </Pressable>

                <Text style={styles.scanHint}>
                  {isCancelled
                    ? "This pass has been cancelled and can't be used at the door."
                    : isCheckedIn
                      ? "You're checked in — enjoy the event!"
                      : isPast
                        ? "This event has ended."
                        : "Present this QR code at the entrance for instant check-in."}
                </Text>
              </>
            )}
          </View>
        </View>

        {/* Open-Canvas Clean Action Rows */}
        <View style={styles.actionsList}>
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
  headerShareBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  content: { padding: 16, gap: 18 },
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
  actionsList: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.10)",
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    minHeight: 54,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.08)",
  },
  actionLabel: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_500Medium",
  },
});
