import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import {
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";

import { EventisHeader } from "@/components/EventisHeader";
import { TicketCard } from "@/components/TicketCard";
import { useBookings } from "@/context/BookingsContext";
import { useColors } from "@/hooks/useColors";
import { localToday } from "@/utils/dates";
import { hapticTick } from "@/utils/haptics";

type Tab = "upcoming" | "past" | "cancelled";

export default function TicketsScreen() {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { bookings } = useBookings();
  const [activeTab, setActiveTab] = useState<Tab>("upcoming");

  const headerTop = Platform.OS === "web" ? 67 : insets.top;

  const now = localToday();

  const upcoming = bookings.filter(
    (b) => b.status !== "cancelled" && b.eventDate >= now
  );
  const past = bookings.filter(
    (b) => b.status !== "cancelled" && b.eventDate < now
  );
  const cancelled = bookings.filter((b) => b.status === "cancelled");

  const activeBookings =
    activeTab === "upcoming" ? upcoming : activeTab === "past" ? past : cancelled;

  const TABS: { label: string; value: Tab; count: number }[] = [
    { label: "Upcoming", value: "upcoming", count: upcoming.length },
    { label: "Past", value: "past", count: past.length },
    { label: "Cancelled", value: "cancelled", count: cancelled.length },
  ];

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <EventisHeader
        title="My Tickets"
        align="center"
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/" as any))}
        bottom={
          <View
            style={[
              styles.tabBar,
              {
                backgroundColor: "#151519",
                borderColor: "rgba(255, 255, 255, 0.09)",
                borderWidth: 1,
              },
            ]}
          >
            {TABS.map((tab) => (
              <Pressable
                key={tab.value}
                style={[
                  styles.tab,
                  activeTab === tab.value && [
                    styles.activeTab,
                    { backgroundColor: colors.primary },
                  ],
                ]}
                onPress={() => {
                  hapticTick();
                  setActiveTab(tab.value);
                }}
              >
                <Text
                  style={[
                    styles.tabText,
                    {
                      color:
                        activeTab === tab.value
                          ? colors.primaryForeground
                          : colors.mutedForeground,
                      fontFamily:
                        activeTab === tab.value
                          ? "Inter_700Bold"
                          : "Inter_500Medium",
                    },
                  ]}
                >
                  {tab.label}
                </Text>
                {tab.count > 0 && (
                  <View
                    style={[
                      styles.badge,
                      {
                        backgroundColor:
                          activeTab === tab.value
                            ? "rgba(20, 17, 8, 0.18)"
                            : "rgba(255, 255, 255, 0.09)",
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.badgeText,
                        {
                          color:
                            activeTab === tab.value
                              ? colors.primaryForeground
                              : colors.mutedForeground,
                        },
                      ]}
                    >
                      {tab.count}
                    </Text>
                  </View>
                )}
              </Pressable>
            ))}
          </View>
        }
      />

      <FlatList
        data={activeBookings}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[
          styles.list,
          { paddingBottom: Platform.OS === "web" ? 84 + 20 : 100 },
        ]}
        showsVerticalScrollIndicator={false}
        renderItem={({ item, index }) => (
          <TicketCard
            booking={item}
            index={index}
            onPress={() => router.push({ pathname: "/ticket/[id]", params: { id: item.id } } as any)}
          />
        )}
        scrollEnabled={!!activeBookings.length}
        ListEmptyComponent={
          <View style={styles.empty}>
            <View
              style={[
                styles.emptyIcon,
                {
                  backgroundColor: "#151519",
                  borderColor: "rgba(245, 184, 46, 0.28)",
                  borderWidth: 1,
                },
              ]}
            >
              <Ionicons name="calendar-outline" size={38} color={colors.primary} />
            </View>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              {activeTab === "upcoming"
                ? "No Upcoming Event"
                : activeTab === "past"
                ? "No Past Events"
                : "No Cancelled Bookings"}
            </Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              {activeTab === "upcoming"
                ? "No tickets booked yet. Explore upcoming events around you and book your pass."
                : "Your attended events will appear here."}
            </Text>
            {activeTab === "upcoming" && (
              <Pressable
                style={({ pressed }) => [
                  styles.discoverBtn,
                  { backgroundColor: colors.primary },
                  pressed && { opacity: 0.88, transform: [{ scale: 0.98 }] },
                ]}
                onPress={() => router.push("/(tabs)" as any)}
              >
                <Text style={[styles.discoverBtnText, { color: colors.primaryForeground }]}>
                  EXPLORE EVENTS
                </Text>
              </Pressable>
            )}
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: {
    fontSize: 28,
    fontFamily: "Inter_700Bold",
    marginBottom: 16,
  },
  tabBar: {
    flexDirection: "row",
    borderRadius: 999,
    padding: 4,
    gap: 4,
  },
  tab: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    borderRadius: 999,
    gap: 6,
  },
  activeTab: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.14,
    shadowRadius: 4,
    elevation: 2,
  },
  tabText: { fontSize: 13 },
  badge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  badgeText: { fontSize: 10, fontFamily: "Inter_700Bold" },
  list: { paddingHorizontal: 16, paddingTop: 16 },
  empty: {
    alignItems: "center",
    paddingTop: 72,
    gap: 12,
  },
  emptyIcon: {
    width: 88,
    height: 88,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  emptyTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  emptyText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
    paddingHorizontal: 28,
  },
  discoverBtn: {
    width: "100%",
    height: 52,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 18,
  },
  discoverBtnText: {
    color: "#141108",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.5,
  },
});
