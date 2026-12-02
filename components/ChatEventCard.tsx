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

/** Rich Eventis preview card for a shared event inside a chat bubble. */
export function ChatEventCard({
  eventId,
  onPrimary = false,
}: {
  eventId: string;
  onPrimary?: boolean;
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

  const surfaceBg = colors.isDark ? "#141417" : "#FFFFFF";
  const surfaceBorder = onPrimary
    ? "rgba(255,255,255,0.22)"
    : colors.isDark
      ? "rgba(255,255,255,0.1)"
      : "rgba(10,16,34,0.08)";

  if (isLoading) {
    return (
      <View
        style={[
          styles.card,
          styles.stateCard,
          { backgroundColor: surfaceBg, borderColor: surfaceBorder },
        ]}
      >
        <ActivityIndicator color={colors.primary} size="small" />
        <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
          Loading event…
        </Text>
      </View>
    );
  }

  if (isError || !event) {
    return (
      <View
        style={[
          styles.card,
          styles.stateCard,
          { backgroundColor: surfaceBg, borderColor: surfaceBorder },
        ]}
      >
        <Ionicons
          name="calendar-clear-outline"
          size={18}
          color={colors.mutedForeground}
        />
        <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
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
      accessibilityRole="button"
      accessibilityLabel={`Open event ${event.title}`}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: surfaceBg,
          borderColor: surfaceBorder,
          opacity: pressed ? 0.9 : 1,
        },
      ]}
    >
      {/* Full-bleed Event Cover Poster */}
      <View style={styles.posterWrap}>
        {event.image ? (
          <Image
            source={{ uri: event.image }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
          />
        ) : (
          <LinearGradient
            colors={
              colors.isDark
                ? ["#0369A1", "#0C4A6E"]
                : ["#0284C7", "#38BDF8"]
            }
            style={styles.posterFallback}
          >
            <Ionicons name="calendar" size={30} color="#FFFFFF" />
          </LinearGradient>
        )}
        <LinearGradient
          colors={["rgba(0,0,0,0.28)", "transparent", "rgba(0,0,0,0.62)"]}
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
            <Text numberOfLines={1} style={styles.posterDateText}>
              {timing.kind === "live" ? "LIVE" : timing.label}
            </Text>
          </View>
        </View>
      </View>

      {/* Clean Event Details Body */}
      <View style={styles.body}>
        <Text
          numberOfLines={2}
          style={[styles.title, { color: colors.foreground }]}
        >
          {event.title}
        </Text>

        <View style={styles.metaRow}>
          <Ionicons
            name="time-outline"
            size={13}
            color={colors.primary}
          />
          <Text
            numberOfLines={1}
            style={[styles.metaText, { color: colors.primary }]}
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
              color={colors.mutedForeground}
            />
            <Text
              numberOfLines={1}
              style={[styles.metaText, { color: colors.mutedForeground }]}
            >
              {locationText}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Crisp Footer CTA */}
      <View
        style={[
          styles.footer,
          {
            borderTopColor: colors.isDark
              ? "rgba(255,255,255,0.08)"
              : "rgba(10,16,34,0.07)",
          },
        ]}
      >
        <Text style={[styles.footerCta, { color: colors.primary }]}>
          View event
        </Text>
        <Ionicons name="arrow-forward" size={14} color={colors.primary} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: 244,
    maxWidth: "100%",
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    marginTop: 2,
    marginBottom: 2,
  },
  stateCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 54,
    paddingHorizontal: 14,
  },
  stateText: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  posterWrap: {
    width: "100%",
    height: 128,
    backgroundColor: "#18181B",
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
    backgroundColor: "rgba(0,0,0,0.56)",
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
    color: "#FFFFFF",
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  body: {
    paddingHorizontal: 11,
    paddingTop: 10,
    paddingBottom: 9,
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
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerCta: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
});
