import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { LiveVoice } from "@/hooks/useLiveBroadcast";
import type { LivePerson } from "@/services/liveState";
import { LiveAvatar, liveColors as c } from "./LivePrimitives";
import { LiveSpeakingAvatar } from "./LiveSpeakingIndicator";

export function LiveSeats({ guests, me, host, requested, requestCount = 0, voice, disabled, onEmpty, onSeat }: {
  guests: LivePerson[];
  me: LivePerson;
  host: boolean;
  requested: boolean;
  requestCount?: number;
  voice?: LiveVoice;
  disabled?: boolean;
  onEmpty: () => void;
  onSeat: (person: LivePerson) => void;
}) {
  const onStage = guests.some((g) => g.id === me.id);
  const seats: (LivePerson | null)[] = [...guests, null];
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
    >
      {seats.map((guest, index) => {
        if (guest) {
          const own = guest.id === me.id;
          const state = voice?.[guest.id];
          return (
            <Pressable
              key={guest.id}
              accessibilityRole="button"
              accessibilityLabel={`${own ? "You" : guest.name}, seat ${index + 1}${state?.speaking ? ", speaking" : ""}${state && !state.microphone ? ", muted" : ""}`}
              disabled={!own && !host}
              onPress={() => onSeat(guest)}
              style={styles.seat}
            >
              <LiveSpeakingAvatar size="small" speaking={!!state?.speaking}>
                <LiveAvatar person={guest} size={34} />
              </LiveSpeakingAvatar>
              {state && !state.microphone ? (
                <View style={styles.muted}>
                  <Ionicons name="mic-off" size={9} color="#FFF" />
                </View>
              ) : null}
              <Text numberOfLines={1} style={styles.name}>{own ? "You" : guest.name}</Text>
            </Pressable>
          );
        }
        const pending = requested;
        const hasHostRequests = host && requestCount > 0;
        const action = host
          ? hasHostRequests
            ? `Requests (${requestCount})`
            : "Invite"
          : pending
            ? "Requested"
            : "Join";
        const inactive = disabled || onStage;
        return (
          <Pressable
            key="empty-open"
            accessibilityRole="button"
            accessibilityLabel={host ? hasHostRequests ? `${requestCount} guest requests` : "Invite a guest to join live" : pending ? "Cancel your request to join" : "Request to join live"}
            accessibilityState={{ disabled: inactive }}
            disabled={inactive}
            onPress={onEmpty}
            style={({ pressed }) => [styles.seat, { opacity: inactive ? 0.45 : pressed ? 0.6 : 1 }]}
          >
            <View style={[styles.empty, (pending || hasHostRequests) && styles.pending]}>
              <Ionicons name={pending ? "hourglass-outline" : host ? "person-add-outline" : "add"} size={pending || host ? 16 : 22} color="#FFF" />
              {hasHostRequests ? (
                <View style={styles.reqBadge}>
                  <Text style={styles.reqBadgeText}>{requestCount > 9 ? "9+" : requestCount}</Text>
                </View>
              ) : null}
            </View>
            <Text numberOfLines={1} style={[styles.name, (pending || hasHostRequests) && { color: c.blue }]}>{onStage ? "On stage" : action}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 6 },
  seat: { width: 54, alignItems: "center", gap: 2 },
  empty: {
    width: 44,
    height: 44,
    margin: 4,
    borderRadius: 22,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: "#FFFFFF8C",
    backgroundColor: "#050A1466",
    alignItems: "center",
    justifyContent: "center",
  },
  pending: { borderStyle: "solid", borderColor: c.blue, backgroundColor: "#0B2A40CC" },
  reqBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: "#0A84FF",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: "#08080A",
  },
  reqBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontFamily: "Inter_800ExtraBold",
  },
  muted: {
    position: "absolute",
    top: 34,
    right: 6,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: c.red,
    alignItems: "center",
    justifyContent: "center",
  },
  name: {
    color: "#FFF",
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
    maxWidth: 50,
    textShadowColor: "#000",
    textShadowRadius: 4,
  },
});
