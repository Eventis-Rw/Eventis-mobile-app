import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";

import { QrCodeSvg } from "@/components/ticketing/QrCodeSvg";
import { getEventImage } from "@/constants/eventImages";
import type { Booking, TicketPalette } from "@/context/BookingsContext";

const EVENTIS_LOGO = require("../../assets/images/splash-icon-gold.png");

const FALLBACK_PALETTES: readonly TicketPalette[] = [
  {
    bgDeep: "#221116",
    bgPanel: "#321A21",
    accentPrimary: "#F5B82E",
    accentSecondary: "#B91C1C",
    textOnPrimary: "#141108",
    textOnSecondary: "#FFFFFF",
  },
  {
    bgDeep: "#101728",
    bgPanel: "#1A243D",
    accentPrimary: "#60A5FA",
    accentSecondary: "#2563EB",
    textOnPrimary: "#0A1020",
    textOnSecondary: "#FFFFFF",
  },
  {
    bgDeep: "#0F221C",
    bgPanel: "#17332A",
    accentPrimary: "#34D399",
    accentSecondary: "#0F766E",
    textOnPrimary: "#081C15",
    textOnSecondary: "#FFFFFF",
  },
  {
    bgDeep: "#1F1327",
    bgPanel: "#2E1C3B",
    accentPrimary: "#C084FC",
    accentSecondary: "#9333EA",
    textOnPrimary: "#14091E",
    textOnSecondary: "#FFFFFF",
  },
];

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return `rgba(18, 16, 22, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return `rgba(18, 16, 22, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function resolveMobileTicketPalette(booking: Booking): TicketPalette {
  if (booking.ticketPalette) return booking.ticketPalette;
  const seed = booking.eventImage || booking.eventId || booking.eventTitle;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return (
    FALLBACK_PALETTES[Math.abs(hash) % FALLBACK_PALETTES.length] ??
    FALLBACK_PALETTES[0]!
  );
}

function formatShortTierTag(tierLabel: string, hasTable: boolean): string {
  const upper = tierLabel.trim().toUpperCase();
  if (upper.includes("VVIP")) return "VVIP";
  if (upper.includes("VIP")) return "VIP";
  if (upper.includes("EARLY")) return "EARLY";
  if (upper.includes("GENERAL") || upper === "GA" || upper.startsWith("GEN "))
    return "GEN";
  if (upper.includes("REGULAR") || upper === "REG") return "REG";
  if (upper.includes("STUDENT")) return "STUD";
  if (upper.includes("STANDARD")) return "STD";
  if (upper.includes("GROUP")) return "GROUP";
  if (upper.includes("BACKSTAGE")) return "STAGE";
  if (upper.includes("TABLE") || upper.includes("BOOTH") || hasTable)
    return "TABLE";
  const firstWord = upper.split(/\s+/)[0]?.replace(/[^A-Z0-9]/g, "") ?? "";
  if (firstWord.length > 0 && firstWord.length <= 5) return firstWord;
  return "PASS";
}

function formatPriceBadge(
  booking: Booking,
  tierLabel: string,
): {
  top: string;
  main: string;
  sub: string;
  isVip: boolean;
} {
  const upper = tierLabel.toUpperCase();
  const isVip =
    upper.includes("VIP") ||
    upper.includes("TABLE") ||
    upper.includes("BOOTH") ||
    upper.includes("BACKSTAGE") ||
    Boolean(booking.tableLabel);

  if (!booking.isPaid || booking.totalPrice === 0) {
    return { top: "FREE", main: "RSVP", sub: "PASS", isVip: false };
  }
  return {
    top: formatShortTierTag(tierLabel, Boolean(booking.tableLabel)),
    main: booking.totalPrice.toLocaleString(),
    sub: booking.currency || "RWF",
    isVip,
  };
}

interface EventTicketStubCardProps {
  booking: Booking;
  attendeeDisplayName: string;
  formattedDate: string;
  tierLabel: string;
  statusMeta: { label: string; color: string; bg: string };
  methodLabel: string | null;
  isPending: boolean;
  isValid: boolean;
  isCheckedIn: boolean;
  isCancelled: boolean;
  isPast: boolean;
  copied: boolean;
  onCopyCode: () => void;
}

/**
 * Refined Apple-Wallet / Luma style Eventis Digital Pass:
 * - Edge-to-edge full-bleed event banner dissolving seamlessly into the event's banner color
 * - Clean single-card architecture (zero nested box-in-box clutter)
 * - Compact Date, Time, Attendee & Tier/Table hierarchy + circular Tier/Price badge
 * - Authentic left/right semicircular ticket notches + crisp scannable QR code
 * - Signature white tear-off stub with clean `[e] EVENTIS` lockup (no box background)
 */
export function EventTicketStubCard({
  booking,
  attendeeDisplayName,
  formattedDate,
  tierLabel,
  statusMeta,
  methodLabel,
  isPending,
  isValid,
  isCheckedIn,
  isCancelled,
  isPast,
  copied,
  onCopyCode,
}: EventTicketStubCardProps) {
  const bannerSource = getEventImage(booking.eventImage);
  const qrValue = booking.qrPayload || booking.ticketCode;
  const priceBadge = formatPriceBadge(booking, tierLabel);
  const palette = resolveMobileTicketPalette(booking);
  const badgeFill = priceBadge.isVip
    ? palette.accentPrimary
    : palette.accentSecondary;
  const badgeInk = priceBadge.isVip
    ? palette.textOnPrimary
    : palette.textOnSecondary;

  const cleanTier = tierLabel.trim();
  const cleanTable = booking.tableLabel?.trim() ?? "";
  const cleanSection = booking.sectionName?.trim() ?? "";
  const cleanSeat = booking.seatLabel?.trim() ?? "";
  const cleanRow = booking.rowLabel?.trim() ?? "";
  const hasVenueAssignment = Boolean(cleanSection || cleanTable || cleanSeat || cleanRow);
  const slotHeading = cleanTable
    ? cleanTier && !cleanTable.toLowerCase().includes(cleanTier.toLowerCase())
      ? "TIER · TABLE"
      : "TABLE / ZONE"
    : "TICKET TIER";
  const slotValue = cleanTable
    ? cleanTier && !cleanTable.toLowerCase().includes(cleanTier.toLowerCase())
      ? `${cleanTier} · ${cleanTable}`
      : cleanTable
    : cleanTier;

  return (
    <View style={styles.cardShadow}>
      <View
        style={[
          styles.ticketShell,
          {
            backgroundColor: palette.bgDeep,
            borderColor: hexToRgba(palette.accentPrimary, 0.34),
          },
        ]}
      >
        {/* 1. Edge-to-Edge Full-Bleed Event Banner dissolving seamlessly into palette.bgDeep */}
        <View style={styles.heroWrap}>
          <Image
            source={bannerSource}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
          />
          <LinearGradient
            colors={[
              hexToRgba(palette.bgDeep, 0.08),
              hexToRgba(palette.bgDeep, 0.14),
              hexToRgba(palette.bgDeep, 0.72),
              palette.bgDeep,
            ]}
            locations={[0, 0.38, 0.76, 1]}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />

          {/* Top status chip floating cleanly over the unobstructed banner */}
          <View style={styles.heroTopRow}>
            <View
              style={[
                styles.tierMicroPill,
                {
                  backgroundColor: hexToRgba(palette.bgDeep, 0.72),
                  borderColor: hexToRgba(palette.accentPrimary, 0.45),
                },
              ]}
            >
              <View
                style={[
                  styles.tierMicroDot,
                  { backgroundColor: palette.accentPrimary },
                ]}
              />
              <Text style={styles.tierMicroText} numberOfLines={1}>
                {slotValue.toUpperCase()}
              </Text>
            </View>

            <View
              style={[
                styles.statusChip,
                {
                  backgroundColor: hexToRgba(palette.bgDeep, 0.78),
                  borderColor: hexToRgba(statusMeta.color, 0.45),
                },
              ]}
            >
              <View
                style={[styles.statusDot, { backgroundColor: statusMeta.color }]}
              />
              <Text style={[styles.statusChipText, { color: statusMeta.color }]}>
                {statusMeta.label}
              </Text>
            </View>
          </View>

          {/* Identity + Circular Tier/Price Badge resting smoothly in the dissolved lower hero */}
          <View style={styles.heroBottomRow}>
            <View style={styles.identityCol}>
              <Text style={styles.eventTitle} numberOfLines={2}>
                {booking.eventTitle}
              </Text>
              <View style={styles.locationRow}>
                <Ionicons
                  name="location-outline"
                  size={13}
                  color={palette.accentPrimary}
                />
                <Text style={styles.locationText} numberOfLines={1}>
                  {booking.eventLocation}
                </Text>
              </View>
            </View>

            <View style={styles.priceRing}>
              <View style={[styles.priceCircle, { backgroundColor: badgeFill }]}>
                <Text style={[styles.priceTop, { color: badgeInk }]}>
                  {priceBadge.top}
                </Text>
                <Text
                  style={[
                    styles.priceMain,
                    priceBadge.main.length > 6 && { fontSize: 11.5 },
                    { color: badgeInk },
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {priceBadge.main}
                </Text>
                <Text style={[styles.priceSub, { color: badgeInk }]}>
                  {priceBadge.sub}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* 2. Compact Schedule + Attendee Details Grid */}
        <View style={styles.detailsSection}>
          <View style={styles.scheduleRow}>
            <View
              style={[
                styles.scheduleChip,
                { backgroundColor: palette.accentPrimary },
              ]}
            >
              <Ionicons
                name="calendar-outline"
                size={13}
                color={palette.textOnPrimary}
              />
              <Text
                style={[
                  styles.scheduleChipText,
                  { color: palette.textOnPrimary },
                ]}
                numberOfLines={1}
              >
                {formattedDate.toUpperCase()}
              </Text>
            </View>

            <View
              style={[
                styles.scheduleChip,
                { backgroundColor: palette.accentSecondary },
              ]}
            >
              <Ionicons
                name="time-outline"
                size={13}
                color={palette.textOnSecondary}
              />
              <Text
                style={[
                  styles.scheduleChipText,
                  { color: palette.textOnSecondary },
                ]}
                numberOfLines={1}
              >
                {booking.eventTime.toUpperCase()}
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.metaGrid,
              {
                backgroundColor: hexToRgba("#FFFFFF", 0.05),
                borderColor: hexToRgba("#FFFFFF", 0.09),
              },
            ]}
          >
            <View style={styles.metaCol}>
              <Text style={styles.metaLabel}>ATTENDEE</Text>
              <Text style={styles.metaValue} numberOfLines={1}>
                {attendeeDisplayName}
              </Text>
            </View>
            <View style={styles.metaDividerV} />
            <View style={[styles.metaCol, { alignItems: "flex-end" }]}>
              <Text style={styles.metaLabel}>{slotHeading}</Text>
              <Text
                style={[styles.metaValue, { color: palette.accentPrimary }]}
                numberOfLines={1}
              >
                {slotValue}
              </Text>
            </View>
          </View>

          {hasVenueAssignment ? (
            <View
              style={[
                styles.venueAssignGrid,
                {
                  backgroundColor: hexToRgba(palette.accentPrimary, 0.09),
                  borderColor: hexToRgba(palette.accentPrimary, 0.28),
                },
              ]}
            >
              {cleanSection ? (
                <View style={styles.venueAssignCell}>
                  <Text style={styles.metaLabel}>SECTION</Text>
                  <Text style={styles.venueAssignVal} numberOfLines={1}>
                    {cleanSection}
                  </Text>
                </View>
              ) : null}
              {cleanTable ? (
                <View style={styles.venueAssignCell}>
                  <Text style={styles.metaLabel}>TABLE / ZONE</Text>
                  <Text style={[styles.venueAssignVal, { color: palette.accentPrimary }]} numberOfLines={1}>
                    {cleanTable}
                  </Text>
                </View>
              ) : null}
              {cleanRow || cleanSeat ? (
                <View style={styles.venueAssignCell}>
                  <Text style={styles.metaLabel}>{cleanRow && !cleanSeat ? "ROW" : "SEAT"}</Text>
                  <Text style={[styles.venueAssignVal, { color: palette.accentPrimary }]} numberOfLines={1}>
                    {cleanSeat || `Row ${cleanRow}`}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {booking.assignedGateLabel ? (
            <View
              style={[
                styles.gateBannerRow,
                {
                  backgroundColor: hexToRgba(palette.accentPrimary, 0.14),
                  borderColor: hexToRgba(palette.accentPrimary, 0.35),
                },
              ]}
            >
              <Ionicons
                name="enter-outline"
                size={14}
                color={palette.accentPrimary}
              />
              <Text style={styles.gateBannerLabel}>ENTRANCE</Text>
              <Text
                style={[styles.gateBannerValue, { color: palette.accentPrimary }]}
                numberOfLines={1}
              >
                {booking.assignedGateLabel}
              </Text>
            </View>
          ) : null}
        </View>

        {/* 3. Authentic Semicircular Ticket Tear Divider */}
        <View style={styles.tearDividerRow}>
          <View style={styles.tearNotchLeft} />
          <View style={styles.dashTrack}>
            {Array.from({ length: 22 }).map((_, idx) => (
              <View key={idx} style={styles.dashPiece} />
            ))}
          </View>
          <View style={styles.tearNotchRight} />
        </View>

        {/* 4. Clean Door-Scanner QR Code Zone */}
        <View style={styles.qrSection}>
          {isPending ? (
            <View style={styles.pendingBox}>
              <View
                style={[
                  styles.pendingIconRing,
                  { borderColor: hexToRgba(palette.accentPrimary, 0.45) },
                ]}
              >
                <Ionicons
                  name="time-outline"
                  size={24}
                  color={palette.accentPrimary}
                />
              </View>
              <Text style={styles.pendingTitle}>Awaiting confirmation</Text>
              <Text style={styles.pendingHint}>
                Your scannable QR code unlocks automatically once payment settles.
              </Text>
            </View>
          ) : (
            <View style={styles.qrPaper}>
              <QrCodeSvg
                value={qrValue}
                size={200}
                quietZone={14}
                dimmed={!isValid && !isCheckedIn}
              />
            </View>
          )}

          <Pressable
            onPress={onCopyCode}
            style={({ pressed }) => [
              styles.codePill,
              {
                backgroundColor: hexToRgba("#FFFFFF", 0.08),
                borderColor: hexToRgba("#FFFFFF", 0.12),
              },
              pressed && { opacity: 0.72 },
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Ticket code ${booking.ticketCode}. Tap to copy`}
          >
            <Text style={styles.codeText}>{booking.ticketCode}</Text>
            <Ionicons
              name={copied ? "checkmark-circle" : "copy-outline"}
              size={14}
              color={palette.accentPrimary}
            />
          </Pressable>

          {methodLabel || booking.paymentRef ? (
            <View style={styles.refRow}>
              <Ionicons
                name="shield-checkmark-outline"
                size={12}
                color={palette.accentPrimary}
              />
              <Text style={styles.refText} numberOfLines={1}>
                {[methodLabel, booking.paymentRef].filter(Boolean).join(" · Ref ")}
              </Text>
            </View>
          ) : null}

          <Text style={styles.scanHint}>
            {isCancelled
              ? "This pass has been cancelled and can't be used at the door."
              : isCheckedIn
                ? "Checked in — enjoy the event!"
                : isPast
                  ? "This event has ended."
                  : "Present this QR pass or your PDF ticket at the entrance."}
          </Text>
        </View>

        {/* 5. Crisp White Eventis Tear-Off Stub (Clean `[e] EVENTIS` — no background box) */}
        <View style={styles.whiteStub}>
          <View style={styles.stubRow}>
            <View style={styles.brandLockup}>
              <Image
                source={EVENTIS_LOGO}
                style={styles.brandLogoImg}
                resizeMode="contain"
              />
              <Text style={[styles.brandWord, { color: palette.bgDeep }]}>
                EVENTIS
              </Text>
            </View>

            <View style={styles.stubRight}>
              <Text style={[styles.stubTicketWord, { color: palette.bgDeep }]}>
                TICKET
              </Text>
              <Text
                style={[styles.stubCodeMini, { color: palette.accentSecondary }]}
              >
                {booking.ticketCode}
              </Text>
            </View>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cardShadow: {
    borderRadius: 26,
    shadowColor: "#000000",
    shadowOpacity: 0.45,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
  },
  ticketShell: {
    borderRadius: 26,
    overflow: "hidden",
    borderWidth: 1,
  },
  heroWrap: {
    minHeight: 224,
    justifyContent: "space-between",
    padding: 16,
    paddingBottom: 14,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  tierMicroPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: "56%",
  },
  tierMicroDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  tierMicroText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.8,
  },
  statusChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusChipText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  heroBottomRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 12,
    marginTop: 56,
  },
  identityCol: {
    flex: 1,
    gap: 5,
  },
  eventTitle: {
    color: "#FFFFFF",
    fontSize: 21,
    lineHeight: 25,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  locationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  locationText: {
    flex: 1,
    color: "rgba(255, 255, 255, 0.84)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  priceRing: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 1.5,
    borderColor: "rgba(255, 255, 255, 0.88)",
    padding: 3.5,
    alignItems: "center",
    justifyContent: "center",
  },
  priceCircle: {
    width: "100%",
    height: "100%",
    borderRadius: 31,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  priceTop: {
    fontSize: 8.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.6,
  },
  priceMain: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  priceSub: {
    fontSize: 8,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.5,
  },
  detailsSection: {
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 14,
    gap: 10,
  },
  scheduleRow: {
    flexDirection: "row",
    gap: 8,
  },
  scheduleChip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  scheduleChipText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.5,
  },
  metaGrid: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 11,
    gap: 12,
  },
  metaCol: {
    flex: 1,
    gap: 2,
  },
  metaDividerV: {
    width: StyleSheet.hairlineWidth,
    height: 28,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
  },
  metaLabel: {
    color: "rgba(255, 255, 255, 0.54)",
    fontSize: 9.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.9,
  },
  metaValue: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  tearDividerRow: {
    height: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  tearNotchLeft: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#0A090D",
    marginLeft: -11,
  },
  venueAssignGrid: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 8,
  },
  venueAssignCell: {
    flex: 1,
    gap: 2,
  },
  venueAssignVal: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  gateBannerRow: {
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  gateBannerLabel: {
    color: "rgba(255, 255, 255, 0.7)",
    fontSize: 10,
    letterSpacing: 0.9,
    fontFamily: "Inter_700Bold",
  },
  gateBannerValue: {
    flex: 1,
    textAlign: "right",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  tearNotchRight: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#0A090D",
    marginRight: -11,
  },
  dashTrack: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 8,
  },
  dashPiece: {
    width: 5,
    height: 1.5,
    borderRadius: 1,
    backgroundColor: "rgba(255, 255, 255, 0.22)",
  },
  qrSection: {
    alignItems: "center",
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 18,
    gap: 10,
  },
  qrPaper: {
    padding: 8,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    shadowColor: "#000000",
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  pendingBox: {
    alignItems: "center",
    paddingVertical: 18,
    paddingHorizontal: 12,
    gap: 8,
  },
  pendingIconRing: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    alignItems: "center",
    justifyContent: "center",
  },
  pendingTitle: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  pendingHint: {
    color: "rgba(255, 255, 255, 0.68)",
    fontSize: 12.5,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
  },
  codePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  codeText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 1.4,
  },
  refRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  refText: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  scanHint: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 11.5,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
  },
  whiteStub: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 18,
    paddingVertical: 13,
  },
  stubRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  brandLockup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  brandLogoImg: {
    width: 18,
    height: 18,
  },
  brandWord: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    letterSpacing: 1.6,
  },
  stubRight: {
    alignItems: "flex-end",
  },
  stubTicketWord: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 3.2,
  },
  stubCodeMini: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.9,
    marginTop: 1,
  },
});
