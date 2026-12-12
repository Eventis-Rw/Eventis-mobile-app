import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import {
  ProfileCard,
  ProfileNavRow,
  ProfileSection,
  SectionState,
} from "@/components/profile/ProfileSection";
import { getEventImage } from "@/constants/eventImages";
import type { Event } from "@/constants/events";
import type { Booking } from "@/context/BookingsContext";
import { useColors } from "@/hooks/useColors";

const STATUS_COLOR = {
  confirmed: "success",
  pending: "warning",
  cancelled: "destructive",
} as const;

function formatShortDate(date: string) {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function formatBookingDate(date: string) {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

function formatEventPrice(event: Event) {
  if (!event.price || event.price <= 0) return "Free";
  return `${event.currency || "RWF"} ${event.price.toLocaleString()}`;
}

export function BookingRow({
  booking,
  showStatus,
  onPress,
}: {
  booking: Booking;
  showStatus?: boolean;
  /** Defaults to opening the event. */
  onPress?: () => void;
}) {
  const colors = useColors();
  const router = useRouter();
  const statusColor = colors[STATUS_COLOR[booking.status]];

  return (
    <Pressable
      onPress={onPress ?? (() => router.push({ pathname: "/event/[id]", params: { id: booking.eventId } } as any))}
      style={({ pressed }) => [styles.bookingRow, { opacity: pressed ? 0.72 : 1 }]}
      accessibilityRole="button"
      accessibilityLabel={`${booking.eventTitle}, ${formatBookingDate(booking.eventDate)}, ${booking.status}`}
    >
      <Image source={getEventImage(booking.eventImage)} style={styles.bookingImage} />
      <View style={styles.bookingCopy}>
        <Text style={styles.bookingTitle} numberOfLines={1}>
          {booking.eventTitle}
        </Text>
        <Text style={styles.bookingMeta} numberOfLines={1}>
          {formatBookingDate(booking.eventDate)} · {booking.eventTime}
        </Text>
      </View>
      {showStatus ? (
        <View style={[styles.statusPill, { backgroundColor: `${statusColor}22` }]}>
          <Text style={[styles.statusText, { color: statusColor }]}>{booking.status}</Text>
        </View>
      ) : (
        <Ionicons name="chevron-forward" size={16} color="rgba(255, 255, 255, 0.36)" />
      )}
    </Pressable>
  );
}

/** Mini full-bleed Eventis poster card used across Profile saved showcases. */
function SavedEventPosterCard({
  event,
  variant = "rail",
  onPress,
}: {
  event: Event;
  variant?: "rail" | "grid";
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        variant === "rail" ? styles.posterRailCard : styles.posterGridCard,
        { opacity: pressed ? 0.86 : 1 },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${event.title}, ${formatShortDate(event.date)}`}
    >
      <Image source={getEventImage(event.image)} style={styles.posterImg} resizeMode="cover" />
      <LinearGradient
        colors={["rgba(8, 8, 10, 0.08)", "rgba(8, 8, 10, 0.35)", "rgba(8, 8, 10, 0.94)"]}
        locations={[0, 0.48, 1]}
        style={styles.posterScrim}
      />

      {/* Top date pill */}
      <View style={styles.posterTopRow}>
        <View style={styles.posterDatePill}>
          <Text style={styles.posterDateText} numberOfLines={1}>
            {formatShortDate(event.date)}
          </Text>
        </View>
      </View>

      {/* Bottom info */}
      <View style={styles.posterBottom}>
        <Text style={styles.posterTitle} numberOfLines={2}>
          {event.title}
        </Text>
        <View style={styles.posterMetaRow}>
          <Ionicons name="location-outline" size={11.5} color="rgba(255, 255, 255, 0.7)" />
          <Text style={styles.posterLocation} numberOfLines={1}>
            {event.location}
          </Text>
        </View>
        <Text style={styles.posterPrice} numberOfLines={1}>
          {formatEventPrice(event)}
        </Text>
      </View>
    </Pressable>
  );
}

/** Visual 2-column grid of saved events for the Profile Saved tab. */
export function SavedEventsTab({ events }: { events: Event[] }) {
  const router = useRouter();

  if (!events.length) {
    return (
      <SectionState
        kind="empty"
        icon="bookmark-outline"
        title="No saved events yet"
        message="Tap the bookmark on any event card to keep the ones you love right here."
        actionLabel="Explore events"
        onAction={() => router.push("/(tabs)" as any)}
      />
    );
  }

  return (
    <ProfileSection
      title={`Saved events (${events.length})`}
      actionLabel="View all"
      onAction={() => router.push("/saved-events" as any)}
    >
      <View style={styles.posterGrid}>
        {events.map((event) => (
          <SavedEventPosterCard
            key={event.id}
            event={event}
            variant="grid"
            onPress={() => router.push({ pathname: "/event/[id]", params: { id: event.id } } as any)}
          />
        ))}
      </View>
    </ProfileSection>
  );
}

interface CustomerOverviewProps {
  savedEvents: Event[];
  upcomingTickets: Booking[];
  awaitingReviewCount?: number;
  onOpenSavedTab: () => void;
  onOpenOrganiser: () => void;
  onOpenReviews?: () => void;
}

/** Customer overview: visual saved events showcase + organiser spotlight, free of empty ticket clutter. */
export function CustomerOverview({
  savedEvents,
  upcomingTickets,
  awaitingReviewCount = 0,
  onOpenSavedTab,
  onOpenOrganiser,
  onOpenReviews,
}: CustomerOverviewProps) {
  const router = useRouter();

  return (
    <>
      <ProfileSection
        title="Saved events"
        actionLabel={savedEvents.length ? "See all" : undefined}
        onAction={savedEvents.length ? onOpenSavedTab : undefined}
      >
        {savedEvents.length ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.posterRail}
          >
            {savedEvents.slice(0, 8).map((event) => (
              <SavedEventPosterCard
                key={event.id}
                event={event}
                variant="rail"
                onPress={() => router.push({ pathname: "/event/[id]", params: { id: event.id } } as any)}
              />
            ))}
          </ScrollView>
        ) : (
          <SectionState
            kind="empty"
            icon="bookmark-outline"
            title="Save events you love"
            message="Bookmark upcoming concerts, meetups and experiences so you never miss out."
            actionLabel="Explore events"
            onAction={() => router.push("/(tabs)" as any)}
          />
        )}
      </ProfileSection>

      {upcomingTickets.length ? (
        <ProfileSection title="Upcoming">
          <ProfileCard>
            {upcomingTickets.slice(0, 3).map((booking) => (
              <BookingRow
                key={booking.id}
                booking={booking}
                onPress={() => router.push({ pathname: "/event/[id]", params: { id: booking.eventId } } as any)}
              />
            ))}
          </ProfileCard>
        </ProfileSection>
      ) : null}

      {/* Organiser Spotlight Card */}
      <Pressable
        onPress={onOpenOrganiser}
        style={({ pressed }) => [styles.organiserSpotlight, { opacity: pressed ? 0.88 : 1 }]}
        accessibilityRole="button"
        accessibilityLabel="Become an organiser on Eventis"
      >
        <LinearGradient
          colors={["rgba(245, 184, 46, 0.16)", "rgba(21, 21, 25, 0.96)"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.organiserSpotlightInner}
        >
          <Ionicons name="megaphone-outline" size={22} color="#F5B82E" />
          <View style={styles.spotlightCopy}>
            <Text style={styles.spotlightTitle}>Host on Eventis</Text>
            <Text style={styles.spotlightSub}>
              Post events, share stories, and connect with attendees in your city.
            </Text>
          </View>
          <View style={styles.spotlightCta}>
            <Text style={styles.spotlightCtaText}>Start</Text>
          </View>
        </LinearGradient>
      </Pressable>

      {awaitingReviewCount > 0 && onOpenReviews ? (
        <ProfileCard>
          <ProfileNavRow
            icon="star-outline"
            label="Rate your recent events"
            sublabel={`${awaitingReviewCount} ${awaitingReviewCount === 1 ? "event is" : "events are"} waiting for your review`}
            onPress={onOpenReviews}
          />
        </ProfileCard>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  bookingRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 11 },
  bookingImage: { width: 52, height: 60, borderRadius: 12 },
  bookingCopy: { flex: 1, minWidth: 0, gap: 3 },
  bookingTitle: { color: "#FFFFFF", fontSize: 14.5, fontFamily: "Inter_600SemiBold" },
  bookingMeta: { color: "rgba(255, 255, 255, 0.54)", fontSize: 12.5, fontFamily: "Inter_400Regular" },
  statusPill: { paddingHorizontal: 9, paddingVertical: 3.5, borderRadius: 999 },
  statusText: { fontSize: 11, fontFamily: "Inter_600SemiBold", textTransform: "capitalize" },
  posterRail: { gap: 12, paddingRight: 4 },
  posterRailCard: {
    width: 174,
    height: 228,
    borderRadius: 20,
    overflow: "hidden",
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.09)",
    justifyContent: "space-between",
    padding: 12,
  },
  posterGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  posterGridCard: {
    width: "48%",
    flexGrow: 1,
    aspectRatio: 0.78,
    borderRadius: 20,
    overflow: "hidden",
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.09)",
    justifyContent: "space-between",
    padding: 12,
  },
  posterImg: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: "100%",
    height: "100%",
  },
  posterScrim: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  posterTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  posterDatePill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(8, 8, 10, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.35)",
  },
  posterDateText: {
    color: "#F5B82E",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  posterBottom: {
    gap: 4,
  },
  posterTitle: {
    color: "#FFFFFF",
    fontSize: 14.5,
    lineHeight: 18,
    fontFamily: "Inter_700Bold",
  },
  posterMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3.5,
  },
  posterLocation: {
    color: "rgba(255, 255, 255, 0.7)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
    flex: 1,
  },
  posterPrice: {
    color: "#F5B82E",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    marginTop: 2,
  },
  organiserSpotlight: {
    borderRadius: 22,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.28)",
  },
  organiserSpotlightInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
  },
  spotlightIconBox: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.28)",
    alignItems: "center",
    justifyContent: "center",
  },
  spotlightCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  spotlightTitle: {
    color: "#FFFFFF",
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
  },
  spotlightSub: {
    color: "rgba(255, 255, 255, 0.64)",
    fontSize: 12.5,
    lineHeight: 17,
    fontFamily: "Inter_400Regular",
  },
  spotlightCta: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
  spotlightCtaText: {
    color: "#141108",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
});
