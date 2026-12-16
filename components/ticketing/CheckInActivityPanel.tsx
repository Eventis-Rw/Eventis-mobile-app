import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import type { OrganiserCheckInDashboardData } from "@/services/scannerStaffService";

interface CheckInActivityPanelProps {
  dashboard: OrganiserCheckInDashboardData | null;
  refreshing: boolean;
  onRefresh: () => void;
}

function formatDateTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function actionLabel(action: string): {
  label: string;
  color: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
} {
  switch (action) {
    case "check_in":
      return { label: "Checked in", color: "#34D399", icon: "checkmark-circle" };
    case "check_out":
      return { label: "Checked out", color: "#38BDF8", icon: "exit-outline" };
    case "rejected_duplicate":
      return { label: "Duplicate blocked", color: "#F87171", icon: "close-circle" };
    case "rejected_pending_payment":
      return { label: "Pending payment", color: "#F59E0B", icon: "time-outline" };
    case "rejected_failed_payment":
      return { label: "Payment failed", color: "#F87171", icon: "card-outline" };
    case "rejected_refunded":
      return { label: "Refunded ticket", color: "#F87171", icon: "return-down-back" };
    case "rejected_cancelled":
      return { label: "Cancelled ticket", color: "#F87171", icon: "ban" };
    case "rejected_wrong_gate":
      return { label: "Wrong gate", color: "#F59E0B", icon: "swap-horizontal" };
    default:
      return { label: "Rejected scan", color: "#F87171", icon: "alert-circle" };
  }
}

/**
 * Organizer-only Check-In Activity & Staff Performance monitor.
 * Shows how many tickets each scanning staff member checked in and the full
 * auditable check-in log (who scanned which ticket and when).
 */
export function CheckInActivityPanel({
  dashboard,
  refreshing,
  onRefresh,
}: CheckInActivityPanelProps) {
  const insets = useAppSafeAreaInsets();
  const router = useRouter();

  const staffPerf = dashboard?.staffPerformance ?? [];
  const activity = dashboard?.activity ?? [];

  return (
    <ScrollView
      contentContainerStyle={[
        styles.content,
        { paddingBottom: Math.max(insets.bottom, 20) + 28 },
      ]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor="#F5B82E"
          colors={["#F5B82E"]}
          progressBackgroundColor="#151519"
        />
      }
      showsVerticalScrollIndicator={false}
    >
      {/* Quick jump to Email Scanning Staff settings */}
      <Pressable
        onPress={() => router.push("/organiser/scanner-staff" as any)}
        style={({ pressed }) => [styles.manageStaffBar, pressed && { opacity: 0.85 }]}
      >
        <View style={styles.manageIconWrap}>
          <Ionicons name="people-outline" size={18} color="#F5B82E" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.manageTitle}>Manage Ticket Scanning Staff</Text>
          <Text style={styles.manageSub}>
            Invite web scanner staff by email, assign events, or revoke access
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color="rgba(255,255,255,0.45)" />
      </Pressable>

      {/* Staff Check-In Performance Leaderboard */}
      <Text style={styles.sectionTitle}>
        Staff Check-In Performance ({staffPerf.length})
      </Text>
      {staffPerf.length === 0 ? (
        <View style={styles.emptyCard}>
          <Ionicons name="bar-chart-outline" size={30} color="rgba(255,255,255,0.3)" />
          <Text style={styles.emptyTitle}>No staff scans recorded yet</Text>
          <Text style={styles.emptySub}>
            Once you or your scanning staff verify tickets at the door, each staff member&apos;s scan count appears here.
          </Text>
        </View>
      ) : (
        <View style={styles.cardList}>
          {staffPerf.map((row, idx) => (
            <View
              key={row.staffId ?? row.staffEmail ?? `${row.staffName}-${idx}`}
              style={styles.perfRow}
            >
              <View style={styles.rankBadge}>
                <Text style={styles.rankText}>#{idx + 1}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.staffName} numberOfLines={1}>
                  {row.staffName}
                </Text>
                <Text style={styles.staffMeta} numberOfLines={1}>
                  {row.staffEmail || "Door scanner"}
                  {row.lastScanAt ? ` · Last scan ${formatDateTime(row.lastScanAt)}` : ""}
                </Text>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={styles.perfCount}>{row.successfulCheckIns}</Text>
                <Text style={styles.perfLabel}>
                  checked in{row.rejectedAttempts > 0 ? ` · ${row.rejectedAttempts} rej` : ""}
                </Text>
              </View>
            </View>
          ))}
        </View>
      )}

      {/* Auditable Check-In Activity Log */}
      <Text style={[styles.sectionTitle, { marginTop: 8 }]}>
        Check-In Audit Activity ({activity.length})
      </Text>
      {activity.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No check-in activity yet</Text>
          <Text style={styles.emptySub}>
            Every ticket verification records the ticket code, attendee, scanner staff email, entrance, timestamp, and outcome.
          </Text>
        </View>
      ) : (
        <View style={styles.cardList}>
          {activity.map((entry) => {
            const meta = actionLabel(entry.action);
            return (
              <View key={entry.id} style={styles.activityRow}>
                <Ionicons name={meta.icon} size={18} color={meta.color} />
                <View style={{ flex: 1 }}>
                  <View style={styles.activityTop}>
                    <Text style={styles.activityGuest} numberOfLines={1}>
                      {entry.attendeeName || entry.ticketCode || "Unknown ticket"}
                    </Text>
                    <Text style={[styles.activityBadge, { color: meta.color }]}>
                      {meta.label}
                    </Text>
                  </View>
                  <Text style={styles.activityMeta} numberOfLines={1}>
                    {entry.ticketCode ? `${entry.ticketCode} · ` : ""}
                    Scanned by {entry.staffName}
                    {entry.staffEmail ? ` (${entry.staffEmail})` : ""}
                  </Text>
                  <Text style={styles.activitySub}>
                    {formatDateTime(entry.scannedAt)}
                    {entry.gateName ? ` · ${entry.gateName}` : ""}
                    {entry.syncedFromOffline ? " · Synced from offline" : ""}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 12,
  },
  manageStaffBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#131317",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.28)",
    padding: 13,
  },
  manageIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: "rgba(245, 184, 46, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  manageTitle: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  manageSub: {
    color: "rgba(255,255,255,0.56)",
    fontSize: 12,
    marginTop: 1,
    fontFamily: "Inter_400Regular",
  },
  sectionTitle: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    fontFamily: "Inter_700Bold",
  },
  emptyCard: {
    backgroundColor: "#131317",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    padding: 22,
    alignItems: "center",
    gap: 6,
  },
  emptyTitle: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  emptySub: {
    color: "rgba(255,255,255,0.52)",
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
  },
  cardList: {
    gap: 8,
  },
  perfRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    backgroundColor: "#131317",
    borderRadius: 13,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    padding: 13,
  },
  rankBadge: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: "rgba(245, 184, 46, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  rankText: {
    color: "#F5B82E",
    fontSize: 12.5,
    fontFamily: "Inter_800ExtraBold",
  },
  staffName: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  staffMeta: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 12,
    marginTop: 2,
    fontFamily: "Inter_400Regular",
  },
  perfCount: {
    color: "#34D399",
    fontSize: 18,
    fontFamily: "Inter_800ExtraBold",
  },
  perfLabel: {
    color: "rgba(255,255,255,0.48)",
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  activityRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: "#131317",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    padding: 12,
  },
  activityTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  activityGuest: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  activityBadge: {
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  activityMeta: {
    color: "rgba(255,255,255,0.65)",
    fontSize: 12,
    marginTop: 2,
    fontFamily: "Inter_500Medium",
  },
  activitySub: {
    color: "rgba(255,255,255,0.44)",
    fontSize: 11.5,
    marginTop: 2,
    fontFamily: "Inter_400Regular",
  },
});
