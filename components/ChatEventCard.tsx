import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import {
  formatEventLocation,
  getEventTiming,
} from "@/constants/eventPresentation";
import { useChatColors } from "@/hooks/useChatColors";
import { useEventClock } from "@/hooks/useEventClock";
import { getApiEvent, mapApiEvent } from "@/services/eventApi";

/**
 * Seamless Eventis preview card for a shared event inside a chat bubble.
 * Uses a transparent body so it blends directly into the frosted chat bubble
 * instead of rendering an opaque mismatched box inside the bubble.
 */
export function ChatEventCard({
  eventId,
  onPrimary = false,
  onLongPress,
}: {
  eventId: string;
  onPrimary?: boolean;
  onLongPress?: () => void;
}) {
  const colors = useChatColors();
  const router = useRouter();
  const now = useEventClock();
  const { data: event, isLoading, isError } = useQuery({
    queryKey: ["chat-shared-event", eventId],
    queryFn: () => getApiEvent(eventId).then(mapApiEvent),
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const accentColor = onPrimary ? "#FFFFFF" : colors.primary;
  const dividerColor = onPrimary
    ? "rgba(255, 255, 255, 0.22)"
    : "rgba(255, 255, 255, 0.10)";
  const subTextColor = onPrimary
    ? "rgba(255, 255, 255, 0.84)"
    : "rgba(226, 232, 240, 0.72)";

  if (isLoading) {
    return (
      <View style={[styles.card, styles.stateCard]}>
        <ActivityIndicator color={accentColor} size="small" />
        <Text style={[styles.stateText, { color: subTextColor }]}>
          Loading event…
        </Text>
      </View>
    );
  }

  if (isError || !event) {
    return (
      <View style={[styles.card, styles.stateCard]}>
        <Ionicons
          name="calendar-clear-outline"
          size={18}
          color={subTextColor}
        />
        <Text style={[styles.stateText, { color: subTextColor }]}>
          Event unavailable
        </Text>
      </View>
    );
  }

  const timing = getEventTiming(event, now);
  const locationText = formatEventLocation(event);

  return (
    <Pressable
      onPress={() => router.push(`/event/${event.id}` as any)}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={`Open event ${event.title}`}
      style={({ pressed }) => [
        styles.card,
        { opacity: pressed ? 0.88 : 1 },
      ]}
    >
      {/* Rounded Event Cover Poster */}
      <View style={styles.posterWrap}>
        {event.image ? (
          <Image
            source={{ uri: event.image }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
          />
        ) : (
          <LinearGradient
            colors={["#0A1F3D", "#081224"]}
            style={styles.posterFallback}
          >
            <Ionicons name="calendar" size={28} color="#0A84FF" />
          </LinearGradient>
        )}
        <LinearGradient
          colors={["rgba(0,0,0,0.28)", "transparent", "rgba(0,0,0,0.58)"]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />

        {/* Top badges: Category + Live/Timing */}
        <View style={styles.posterTopRow}>
          {event.category ? (
            <View style={styles.posterTag}>
              <Text numberOfLines={1} style={styles.posterTagText}>
                {event.category}
              </Text>
            </View>
          ) : (
            <View />
          )}
          <View
            style={[
              styles.posterDateBadge,
              {
                backgroundColor:
                  timing.kind === "live" ? "#EF4444" : colors.primary,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.posterDateText,
                {
                  color: timing.kind === "live" ? "#FFFFFF" : "#FFFFFF",
                },
              ]}
            >
              {timing.kind === "live" ? "LIVE" : timing.label}
            </Text>
          </View>
        </View>
      </View>

      {/* Clean Event Details seamlessly on bubble surface */}
      <View style={styles.body}>
        <Text
          numberOfLines={2}
          style={[styles.title, { color: onPrimary ? "#FFFFFF" : colors.incomingText }]}
        >
          {event.title}
        </Text>

        <View style={styles.metaRow}>
          <Ionicons
            name="time-outline"
            size={13}
            color={accentColor}
          />
          <Text
            numberOfLines={1}
            style={[styles.metaText, { color: accentColor }]}
          >
            {timing.label}
            {event.time ? ` · ${event.time}` : ""}
          </Text>
        </View>

        {locationText ? (
          <View style={styles.metaRow}>
            <Ionicons
              name="location-outline"
              size={13}
              color={subTextColor}
            />
            <Text
              numberOfLines={1}
              style={[styles.metaText, { color: subTextColor }]}
            >
              {locationText}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Subtle Footer CTA */}
      <View style={[styles.footer, { borderTopColor: dividerColor }]}>
        <Text style={[styles.footerCta, { color: accentColor }]}>
          View event
        </Text>
        <Ionicons name="arrow-forward" size={14} color={accentColor} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: 244,
    maxWidth: "100%",
    backgroundColor: "transparent",
    overflow: "hidden",
    marginTop: 1,
    marginBottom: 1,
  },
  stateCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
  },
  stateText: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  posterWrap: {
    width: "100%",
    height: 132,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: "rgba(0, 0, 0, 0.28)",
    justifyContent: "space-between",
  },
  posterFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  posterTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    padding: 8,
  },
  posterTag: {
    maxWidth: "46%",
    backgroundColor: "rgba(8, 9, 13, 0.62)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.16)",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  posterTagText: {
    color: "#FFFFFF",
    fontSize: 10.5,
    fontFamily: "Inter_600SemiBold",
  },
  posterDateBadge: {
    maxWidth: "54%",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  posterDateText: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  body: {
    paddingHorizontal: 4,
    paddingTop: 9,
    paddingBottom: 8,
    gap: 4,
  },
  title: {
    fontSize: 14.5,
    lineHeight: 19,
    fontFamily: "Inter_700Bold",
    marginBottom: 1,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  metaText: {
    flex: 1,
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingTop: 8,
    paddingBottom: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerCta: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
});
