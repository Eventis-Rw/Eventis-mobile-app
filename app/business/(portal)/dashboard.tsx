import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";

import { OrganiserAtmosphere } from "@/components/OrganiserAtmosphere";
import { OrganiserOverviewCharts } from "@/components/OrganiserOverviewCharts";
import { OrganiserPortalHeader } from "@/components/OrganiserPortalHeader";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import { useOrganiserEvents } from "@/hooks/useOrganiserEvents";
import { useEventAnalytics } from "@/hooks/useEventAnalytics";

const enter = (delay: number) => (Platform.OS !== "web" ? FadeInDown.delay(delay).springify() : undefined);

type Palette = ReturnType<typeof useOrganiserPalette>;
type IconName = React.ComponentProps<typeof Ionicons>["name"];

interface QuickActionItem {
  label: string;
  icon: IconName;
  tint: string;
  onPress: () => void;
}

export default function OrganiserDashboard() {
  const palette = useOrganiserPalette();
  const router = useRouter();
  const [days, setDays] = useState<7 | 14 | 30>(30);
  const { events, hasLoaded, isLoading: eventsLoading, error, refresh } = useOrganiserEvents();
  const analytics = useEventAnalytics(days);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const quickActions: QuickActionItem[] = [
    { label: "Post event", icon: "calendar-outline", tint: palette.blue, onPress: () => router.push("/business/create-event" as any) },
    { label: "Create story", icon: "camera-outline", tint: "#A78BFA", onPress: () => router.push("/business/create-story" as any) },
    { label: "Go live", icon: "videocam-outline", tint: "#EF4444", onPress: () => router.push("/(tabs)/live") },
    { label: "My events", icon: "ticket-outline", tint: "#F472B6", onPress: () => router.navigate("/business/events") },
    { label: "Edit org", icon: "business-outline", tint: "#10B981", onPress: () => router.push("/business/edit-organisation" as any) },
    { label: "Subscription", icon: "card-outline", tint: "#F59E0B", onPress: () => router.push("/organiser/subscribe" as any) },
    { label: "Payments", icon: "receipt-outline", tint: "#14B8A6", onPress: () => router.push("/organiser/payments" as any) },
    { label: "Venue Designs", icon: "cube-outline", tint: "#F5B82E", onPress: () => router.push("/business/venue-designs" as any) },
  ];

  const handleRefresh = async () => {
    setRefreshing(true);
    setRefreshSignal((n) => n + 1);
    try {
      await Promise.all([refresh(), analytics.refresh()]);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: palette.canvas }]} testID="organiser-overview-screen">
      <OrganiserAtmosphere />
      <OrganiserPortalHeader title="Overview" />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing || (eventsLoading && hasLoaded)}
            onRefresh={() => void handleRefresh()}
            tintColor={palette.accent}
          />
        }
      >
        {/* Compact 4-column Quick Actions grid (no horizontal scroll) */}
        <Animated.View
          entering={enter(30)}
          style={[
            styles.quickCard,
            { backgroundColor: palette.surface, borderColor: palette.line },
          ]}
        >
          <View style={styles.quickGrid}>
            {quickActions.map((item) => (
              <QuickActionTile
                key={item.label}
                icon={item.icon}
                label={item.label}
                tint={item.tint}
                onPress={item.onPress}
                palette={palette}
              />
            ))}
          </View>
        </Animated.View>

        {error ? (
          <Pressable onPress={() => void refresh()} accessibilityRole="button">
            <Text style={[styles.errorText, { color: palette.danger }]}>{error} Tap to retry.</Text>
          </Pressable>
        ) : null}

        {/* Performance Graphs */}
        <Animated.View entering={enter(70)}>
          <OrganiserOverviewCharts
            days={days}
            onChangeDays={setDays}
            overview={analytics.overview}
            events={events}
            isLoading={analytics.isLoading}
            error={analytics.error}
            refreshSignal={refreshSignal}
            onRetry={() => void analytics.refresh()}
            onOpenEvent={(eventId) =>
              router.push({ pathname: "/business/event/[id]", params: { id: eventId } })
            }
          />
        </Animated.View>
      </ScrollView>
    </View>
  );
}

function QuickActionTile({
  icon,
  label,
  tint,
  onPress,
  palette,
}: {
  icon: IconName;
  label: string;
  tint: string;
  onPress: () => void;
  palette: Palette;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.quickTile,
        {
          opacity: pressed ? 0.78 : 1,
          transform: [{ scale: pressed ? 0.93 : 1 }],
        },
      ]}
    >
      <View style={styles.quickIconWrap}>
        <Ionicons name={icon} size={23} color={tint} />
      </View>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        style={[styles.quickLabel, { color: palette.text }]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 118, gap: 18 },
  quickCard: {
    borderRadius: 22,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 6,
  },
  quickGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
  },
  quickTile: {
    width: "25%",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 9,
    paddingHorizontal: 3,
    gap: 5,
  },
  quickIconWrap: {
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  quickLabel: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
  },
  errorText: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: "Inter_500Medium",
  },
});
