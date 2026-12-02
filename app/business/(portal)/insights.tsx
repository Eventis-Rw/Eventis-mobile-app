import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { OrganiserAnalytics } from "@/components/OrganiserAnalytics";
import { OrganiserAtmosphere } from "@/components/OrganiserAtmosphere";
import { OrganiserPortalHeader } from "@/components/OrganiserPortalHeader";
import { useAuth } from "@/context/AuthContext";
import { useOrganiserEvents } from "@/hooks/useOrganiserEvents";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";

export default function OrganiserInsightsScreen() {
  const palette = useOrganiserPalette();
  const { user } = useAuth();
  const { events, isLoading, hasLoaded, error, refresh } = useOrganiserEvents();
  const [analyticsRefreshSignal, setAnalyticsRefreshSignal] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const reload = async () => {
    setRefreshing(true);
    setAnalyticsRefreshSignal((value) => value + 1);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View
      style={[styles.root, { backgroundColor: palette.canvas }]}
      testID="organiser-insights-screen"
    >
      <OrganiserAtmosphere />
      <OrganiserPortalHeader title="Insights" />
      <ScrollView
        style={styles.root}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing || (isLoading && hasLoaded)}
            onRefresh={() => void reload()}
            tintColor={palette.blue}
          />
        }
      >
        {isLoading && !hasLoaded ? (
          <View style={styles.state}>
            <ActivityIndicator color={palette.blue} />
            <Text style={[styles.stateText, { color: palette.muted }]}>
              Loading insights…
            </Text>
          </View>
        ) : user ? (
          <>
            {error ? (
              <View
                style={[
                  styles.error,
                  { backgroundColor: palette.surface, borderColor: `${palette.danger}44` },
                ]}
              >
                <Ionicons name="cloud-offline-outline" size={20} color={palette.danger} />
                <Text accessibilityRole="alert" style={[styles.message, { color: palette.muted }]}>
                  {error}
                </Text>
                <Pressable
                  onPress={() => void reload()}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.retry,
                    { backgroundColor: palette.blue, opacity: pressed ? 0.85 : 1 },
                  ]}
                >
                  <Text style={styles.retryText}>Retry</Text>
                </Pressable>
              </View>
            ) : null}
            <OrganiserAnalytics
              key={user.id}
              refreshSignal={analyticsRefreshSignal}
              events={events}
            />
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 118, gap: 14 },
  state: { paddingVertical: 56, alignItems: "center", gap: 10 },
  stateText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  error: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    borderWidth: 1,
    borderRadius: 18,
    gap: 10,
  },
  message: { flex: 1, fontSize: 13, lineHeight: 19, fontFamily: "Inter_400Regular" },
  retry: {
    height: 36,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 999,
  },
  retryText: { color: "#FFFFFF", fontSize: 12.5, fontFamily: "Inter_700Bold" },
});
