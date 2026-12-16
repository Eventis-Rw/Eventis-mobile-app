import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import { QrCodeSvg } from "@/components/ticketing/QrCodeSvg";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import {
  bulkCreateEventGates,
  createEventGateInvite,
  deleteEventGate,
  getEventGateTelemetry,
  listEventGateStaff,
  revokeEventGateInvite,
  revokeGateScannerSession,
  updateEventGate,
  type EventGateInviteRecord,
  type EventGateRecord,
  type EventGateTelemetryRecord,
  type GateScannerSessionRecord,
} from "@/services/gateCheckInService";
import {
  getEventTicketingConfig,
  type TicketTier,
} from "@/services/ticketingService";
import {
  hapticLight,
  hapticRefreshDone,
  hapticRefreshStart,
  hapticTick,
  hapticWarning,
} from "@/utils/haptics";

interface EventGatesControlPanelProps {
  eventId: string;
  eventTitle?: string;
  onGatesChanged?: (gates: EventGateRecord[]) => void;
}

function formatShortTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function statusColors(status: EventGateRecord["status"]) {
  if (status === "open") {
    return { text: "#34D399", bg: "rgba(52, 211, 153, 0.14)", label: "OPEN" };
  }
  if (status === "paused") {
    return { text: "#F59E0B", bg: "rgba(245, 158, 11, 0.14)", label: "PAUSED" };
  }
  return { text: "#F87171", bg: "rgba(248, 113, 113, 0.14)", label: "CLOSED" };
}

/**
 * Organiser Multi-Entrance & Live Door Control Room.
 * Supports 1 to 150 entrances (e.g. BK Arena / Amahoro 50-gate deployments),
 * bulk gate creation, tier-to-gate routing, zero-friction staff invite codes/QRs,
 * instant revocation, and live per-gate telemetry.
 */
export function EventGatesControlPanel({
  eventId,
  eventTitle,
  onGatesChanged,
}: EventGatesControlPanelProps) {
  const insets = useAppSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [telemetry, setTelemetry] = useState<EventGateTelemetryRecord | null>(null);
  const [invites, setInvites] = useState<EventGateInviteRecord[]>([]);
  const [sessions, setSessions] = useState<GateScannerSessionRecord[]>([]);
  const [tiers, setTiers] = useState<TicketTier[]>([]);
  const [gateQuery, setGateQuery] = useState("");
  const [subTab, setSubTab] = useState<"gates" | "staff" | "alerts">("gates");

  // Bulk Gate Creator Modal
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkPrefix, setBulkPrefix] = useState("Gate");
  const [bulkStart, setBulkStart] = useState("1");
  const [bulkCount, setBulkCount] = useState("10");
  const [bulkZone, setBulkZone] = useState("");
  const [bulkTierIds, setBulkTierIds] = useState<string[]>([]);
  const [bulkReentry, setBulkReentry] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);

  // Staff Invite Creator Modal
  const [inviteCreateOpen, setInviteCreateOpen] = useState(false);
  const [inviteLabel, setInviteLabel] = useState("Door Ushers");
  const [inviteGateId, setInviteGateId] = useState<string | null>(null);
  const [inviteMaxDevices, setInviteMaxDevices] = useState("50");
  const [inviteSaving, setInviteSaving] = useState(false);

  // Active Invite QR Share Modal
  const [activeInvite, setActiveInvite] = useState<EventGateInviteRecord | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const loadAll = useCallback(async () => {
    if (!eventId) return;
    try {
      const [tel, staff, cfg] = await Promise.all([
        getEventGateTelemetry(eventId),
        listEventGateStaff(eventId),
        getEventTicketingConfig(eventId).catch(() => null),
      ]);
      setTelemetry(tel);
      setInvites(staff.invites);
      setSessions(staff.sessions);
      if (cfg?.tiers) setTiers(cfg.tiers);
      onGatesChanged?.(staff.gates);
    } catch {
      // Keep last known data if transient error
    }
  }, [eventId, onGatesChanged]);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    void loadAll().finally(() => {
      if (mounted) setLoading(false);
    });
    const poll = setInterval(() => {
      void loadAll();
    }, 12_000);
    return () => {
      mounted = false;
      clearInterval(poll);
    };
  }, [loadAll]);

  const onRefresh = useCallback(async () => {
    hapticRefreshStart();
    setRefreshing(true);
    try {
      await loadAll();
      hapticRefreshDone();
    } finally {
      setRefreshing(false);
    }
  }, [loadAll]);

  const gates = useMemo(() => telemetry?.gates ?? [], [telemetry]);
  const tierNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of tiers) map.set(t.id, t.name);
    return map;
  }, [tiers]);

  const gateNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of gates) map.set(item.gate.id, item.gate.name);
    return map;
  }, [gates]);

  const filteredGates = useMemo(() => {
    const q = gateQuery.trim().toLowerCase();
    if (!q) return gates;
    return gates.filter(
      (item) =>
        item.gate.name.toLowerCase().includes(q) ||
        item.gate.code.toLowerCase().includes(q) ||
        (item.gate.zoneLabel?.toLowerCase().includes(q) ?? false),
    );
  }, [gates, gateQuery]);

  const openCount = useMemo(
    () => gates.filter((g) => g.gate.status === "open").length,
    [gates],
  );

  const activeInvites = useMemo(
    () => invites.filter((i) => !i.revokedAt),
    [invites],
  );
  const activeSessions = useMemo(
    () => sessions.filter((s) => !s.revokedAt),
    [sessions],
  );

  const openBulkModal = () => {
    hapticLight();
    setBulkStart(String(gates.length + 1));
    setBulkPrefix("Gate");
    setBulkCount(gates.length === 0 ? "10" : "5");
    setBulkZone("");
    setBulkTierIds([]);
    setBulkReentry(false);
    setBulkOpen(true);
  };

  const handleBulkCreate = async () => {
    const startNumber = Math.max(1, Number.parseInt(bulkStart, 10) || 1);
    const count = Math.min(100, Math.max(1, Number.parseInt(bulkCount, 10) || 1));
    setBulkSaving(true);
    try {
      await bulkCreateEventGates(eventId, {
        prefix: bulkPrefix.trim() || "Gate",
        startNumber,
        count,
        zoneLabel: bulkZone.trim() || undefined,
        allowedTierIds: bulkTierIds,
        allowReentry: bulkReentry,
      });
      hapticRefreshDone();
      setBulkOpen(false);
      await loadAll();
    } catch (err) {
      hapticWarning();
      Alert.alert(
        "Could not create entrances",
        err instanceof Error ? err.message : "Please try again.",
      );
    } finally {
      setBulkSaving(false);
    }
  };

  const handleToggleGateStatus = async (gate: EventGateRecord) => {
    hapticTick();
    const nextStatus = gate.status === "open" ? "paused" : "open";
    try {
      await updateEventGate(eventId, gate.id, { status: nextStatus });
      await loadAll();
    } catch (err) {
      Alert.alert(
        "Update failed",
        err instanceof Error ? err.message : "Could not update entrance status.",
      );
    }
  };

  const handleDeleteGate = (gate: EventGateRecord) => {
    Alert.alert(
      `Remove ${gate.name}?`,
      "Past check-in logs remain safe, and staff assigned here can pick another entrance.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => {
            void deleteEventGate(eventId, gate.id)
              .then(() => {
                hapticTick();
                return loadAll();
              })
              .catch(() => {});
          },
        },
      ],
    );
  };

  const openInviteModal = (pinnedGate?: EventGateRecord) => {
    hapticLight();
    setInviteGateId(pinnedGate ? pinnedGate.id : null);
    setInviteLabel(pinnedGate ? `${pinnedGate.name} Staff` : "Door Staff Team");
    setInviteMaxDevices(pinnedGate ? "5" : "50");
    setInviteCreateOpen(true);
  };

  const handleCreateInvite = async () => {
    const maxDevices = Math.min(200, Math.max(1, Number.parseInt(inviteMaxDevices, 10) || 50));
    setInviteSaving(true);
    try {
      const created = await createEventGateInvite(eventId, {
        label: inviteLabel.trim() || "Door Staff",
        gateId: inviteGateId,
        maxDevices,
      });
      hapticRefreshDone();
      setInviteCreateOpen(false);
      setActiveInvite(created);
      await loadAll();
    } catch (err) {
      hapticWarning();
      Alert.alert(
        "Invite failed",
        err instanceof Error ? err.message : "Could not create staff invite.",
      );
    } finally {
      setInviteSaving(false);
    }
  };

  const handleCopyInvite = async (code: string) => {
    await Clipboard.setStringAsync(code);
    hapticRefreshDone();
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleShareInvite = async (invite: EventGateInviteRecord) => {
    const scope = invite.gateId
      ? gateNameById.get(invite.gateId) ?? "Assigned Gate"
      : "Any Event Entrance";
    const msg = [
      `Eventis Door Scanner Invite — ${eventTitle || "Event"}`,
      `Team: ${invite.label} (${scope})`,
      ``,
      `Code: ${invite.inviteCode}`,
      ``,
      `Open Eventis -> Profile -> Door Scanner and enter this code (no Business login needed).`,
    ].join("\n");
    try {
      await Share.share({ message: msg });
    } catch {}
  };

  const handleRevokeInvite = (invite: EventGateInviteRecord) => {
    Alert.alert(
      "Revoke invite code?",
      `Code ${invite.inviteCode} and all ${invite.claimedCount} staff devices using it will be disconnected immediately.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Revoke All",
          style: "destructive",
          onPress: () => {
            void revokeEventGateInvite(eventId, invite.id)
              .then(() => {
                hapticWarning();
                if (activeInvite?.id === invite.id) setActiveInvite(null);
                return loadAll();
              })
              .catch(() => {});
          },
        },
      ],
    );
  };

  const handleRevokeSession = (session: GateScannerSessionRecord) => {
    Alert.alert(
      `Disconnect ${session.staffName}?`,
      "This device will stop scanning immediately.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Disconnect",
          style: "destructive",
          onPress: () => {
            void revokeGateScannerSession(eventId, session.id)
              .then(() => {
                hapticWarning();
                return loadAll();
              })
              .catch(() => {});
          },
        },
      ],
    );
  };

  if (loading && !telemetry) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color="#F5B82E" />
        <Text style={styles.loadingText}>Loading entrances & staff…</Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 20) + 28 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor="#F5B82E"
            colors={["#F5B82E"]}
            progressBackgroundColor="#151519"
          />
        }
      >
        {/* Live Control Room KPI Strip */}
        <View style={styles.kpiGrid}>
          <View style={styles.kpiTile}>
            <Text style={styles.kpiValue}>
              {telemetry?.totalCurrentlyInside ?? 0}
              <Text style={styles.kpiMuted}>/{telemetry?.totalIssued ?? 0}</Text>
            </Text>
            <Text style={styles.kpiLabel}>Inside Venue</Text>
          </View>
          <View style={styles.kpiTile}>
            <Text style={[styles.kpiValue, { color: "#34D399" }]}>
              {openCount}
              <Text style={styles.kpiMuted}>/{gates.length}</Text>
            </Text>
            <Text style={styles.kpiLabel}>Doors Open</Text>
          </View>
          <View style={styles.kpiTile}>
            <Text style={[styles.kpiValue, { color: "#F5B82E" }]}>
              {telemetry?.activeStaffCount ?? 0}
            </Text>
            <Text style={styles.kpiLabel}>Live Ushers</Text>
          </View>
          <View style={styles.kpiTile}>
            <Text
              style={[
                styles.kpiValue,
                (telemetry?.totalDuplicateAttempts ?? 0) > 0 && { color: "#F87171" },
              ]}
            >
              {(telemetry?.totalDuplicateAttempts ?? 0) +
                (telemetry?.totalWrongGateAttempts ?? 0)}
            </Text>
            <Text style={styles.kpiLabel}>Alerts</Text>
          </View>
        </View>

        {/* Primary Action Row */}
        <View style={styles.actionRow}>
          <Pressable
            onPress={openBulkModal}
            style={({ pressed }) => [
              styles.primaryBtn,
              pressed && { opacity: 0.88 },
            ]}
            accessibilityRole="button"
          >
            <Ionicons name="add-circle-outline" size={18} color="#141108" />
            <Text style={styles.primaryBtnText}>
              {gates.length === 0 ? "Create Entrances" : "Add Gates"}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => openInviteModal()}
            style={({ pressed }) => [
              styles.secondaryBtn,
              pressed && { opacity: 0.85 },
            ]}
            accessibilityRole="button"
          >
            <Ionicons name="person-add-outline" size={17} color="#F5B82E" />
            <Text style={styles.secondaryBtnText}>Invite Ushers</Text>
          </Pressable>
        </View>

        {/* Sub-Tabs: Gates | Staff | Security Alerts */}
        <View style={styles.subTabRow}>
          {(
            [
              { key: "gates", label: `Entrances (${gates.length})` },
              { key: "staff", label: `Staff (${activeSessions.length})` },
              {
                key: "alerts",
                label: `Alerts (${telemetry?.recentAlerts.length ?? 0})`,
              },
            ] as const
          ).map((t) => {
            const active = subTab === t.key;
            return (
              <Pressable
                key={t.key}
                onPress={() => {
                  hapticTick();
                  setSubTab(t.key);
                }}
                style={[styles.subTabPill, active && styles.subTabPillActive]}
              >
                <Text
                  style={[
                    styles.subTabText,
                    active && styles.subTabTextActive,
                  ]}
                >
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* SUB-TAB 1: ENTRANCES */}
        {subTab === "gates" ? (
          <View style={styles.sectionStack}>
            {gates.length > 6 ? (
              <View style={styles.searchBox}>
                <Ionicons
                  name="search-outline"
                  size={16}
                  color="rgba(255,255,255,0.45)"
                />
                <TextInput
                  value={gateQuery}
                  onChangeText={setGateQuery}
                  placeholder="Filter 50 gates by name, code, or zone…"
                  placeholderTextColor="rgba(255,255,255,0.42)"
                  style={styles.searchInput}
                />
              </View>
            ) : null}

            {filteredGates.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons
                  name="enter-outline"
                  size={34}
                  color="rgba(245, 184, 46, 0.72)"
                />
                <Text style={styles.emptyTitle}>
                  {gates.length === 0
                    ? "Ready for 1 to 50+ Entrances"
                    : "No matching entrances"}
                </Text>
                <Text style={styles.emptySub}>
                  {gates.length === 0
                    ? "Create VIP, General, or Backstage gates in seconds. Eventis routes each ticket tier to its entrance and stops duplicate scans across every door."
                    : "Try searching another gate number or zone."}
                </Text>
              </View>
            ) : (
              filteredGates.map((item) => {
                const { gate } = item;
                const badge = statusColors(gate.status);
                const tierLabels =
                  gate.allowedTierIds.length === 0
                    ? "All ticket tiers"
                    : gate.allowedTierIds
                        .map((id) => tierNameById.get(id) ?? "Selected tier")
                        .join(", ");

                return (
                  <View key={gate.id} style={styles.gateCard}>
                    <View style={styles.gateHeader}>
                      <View style={{ flex: 1 }}>
                        <View style={styles.gateTitleRow}>
                          <Text style={styles.gateName}>{gate.name}</Text>
                          <Text style={styles.gateCode}>{gate.code}</Text>
                        </View>
                        <Text style={styles.gateZone} numberOfLines={1}>
                          {gate.zoneLabel ? `${gate.zoneLabel} · ` : ""}
                          {tierLabels}
                          {gate.allowReentry ? " · Re-entry ON" : ""}
                        </Text>
                      </View>
                      <View
                        style={[styles.statusPill, { backgroundColor: badge.bg }]}
                      >
                        <Text
                          style={[styles.statusPillText, { color: badge.text }]}
                        >
                          {badge.label}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.gateMetricsRow}>
                      <Text style={styles.gateMetric}>
                        <Text style={styles.gateMetricBold}>
                          {item.checkedInCount}
                        </Text>{" "}
                        in
                      </Text>
                      <Text style={styles.gateMetricDot}>·</Text>
                      <Text style={styles.gateMetric}>
                        <Text style={styles.gateMetricBold}>
                          {item.activeStaffCount}
                        </Text>{" "}
                        ushers
                      </Text>
                      {item.duplicateAttempts > 0 ? (
                        <>
                          <Text style={styles.gateMetricDot}>·</Text>
                          <Text style={[styles.gateMetric, { color: "#F87171" }]}>
                            {item.duplicateAttempts} dup
                          </Text>
                        </>
                      ) : null}
                      {item.wrongGateAttempts > 0 ? (
                        <>
                          <Text style={styles.gateMetricDot}>·</Text>
                          <Text style={[styles.gateMetric, { color: "#F59E0B" }]}>
                            {item.wrongGateAttempts} redirected
                          </Text>
                        </>
                      ) : null}
                    </View>

                    <View style={styles.gateActions}>
                      <Pressable
                        onPress={() => void handleToggleGateStatus(gate)}
                        style={styles.gateActionBtn}
                      >
                        <Ionicons
                          name={
                            gate.status === "open"
                              ? "pause-outline"
                              : "play-outline"
                          }
                          size={14}
                          color="#FFFFFF"
                        />
                        <Text style={styles.gateActionText}>
                          {gate.status === "open" ? "Pause" : "Open"}
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => openInviteModal(gate)}
                        style={styles.gateActionBtn}
                      >
                        <Ionicons name="qr-code-outline" size={14} color="#F5B82E" />
                        <Text style={[styles.gateActionText, { color: "#F5B82E" }]}>
                          Staff Invite
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => handleDeleteGate(gate)}
                        style={[styles.gateActionBtn, { marginLeft: "auto" }]}
                        hitSlop={6}
                      >
                        <Ionicons
                          name="trash-outline"
                          size={14}
                          color="rgba(248,113,113,0.85)"
                        />
                      </Pressable>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        ) : null}

        {/* SUB-TAB 2: STAFF & INVITES */}
        {subTab === "staff" ? (
          <View style={styles.sectionStack}>
            <Text style={styles.sectionHeading}>Active Invite Codes</Text>
            {activeInvites.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>No active usher invites</Text>
                <Text style={styles.emptySub}>
                  Tap "Invite Ushers" to generate a 1-tap code or QR for up to 50 door staff without sharing your password.
                </Text>
              </View>
            ) : (
              activeInvites.map((inv) => (
                <View key={inv.id} style={styles.staffCard}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.staffName}>{inv.label}</Text>
                    <Text style={styles.staffMeta}>
                      Code: <Text style={styles.codeHighlight}>{inv.inviteCode}</Text> ·{" "}
                      {inv.claimedCount}/{inv.maxDevices} devices
                    </Text>
                    <Text style={styles.staffSub}>
                      {inv.gateId
                        ? `Pinned to ${gateNameById.get(inv.gateId) ?? "Gate"}`
                        : "Can pick any entrance"}
                    </Text>
                  </View>
                  <View style={styles.staffBtns}>
                    <Pressable
                      onPress={() => {
                        hapticLight();
                        setActiveInvite(inv);
                      }}
                      style={styles.iconPillBtn}
                    >
                      <Ionicons name="qr-code-outline" size={16} color="#F5B82E" />
                    </Pressable>
                    <Pressable
                      onPress={() => handleRevokeInvite(inv)}
                      style={styles.revokeBtn}
                    >
                      <Text style={styles.revokeBtnText}>Revoke</Text>
                    </Pressable>
                  </View>
                </View>
              ))
            )}

            <Text style={[styles.sectionHeading, { marginTop: 10 }]}>
              Connected Door Devices ({activeSessions.length})
            </Text>
            {activeSessions.length === 0 ? (
              <Text style={styles.mutedNote}>
                No ushers connected yet. Once an usher joins with an invite code, they appear live here.
              </Text>
            ) : (
              activeSessions.map((sess) => (
                <View key={sess.id} style={styles.staffCard}>
                  <View style={styles.liveDot} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.staffName}>{sess.staffName}</Text>
                    <Text style={styles.staffMeta}>
                      {sess.gateId
                        ? gateNameById.get(sess.gateId) ?? "Assigned Gate"
                        : "All Gates"}{" "}
                      · {sess.scansCount} scans
                    </Text>
                    {sess.lastSeenAt ? (
                      <Text style={styles.staffSub}>
                        Last active {formatShortTime(sess.lastSeenAt)}
                      </Text>
                    ) : null}
                  </View>
                  <Pressable
                    onPress={() => handleRevokeSession(sess)}
                    style={styles.revokeBtn}
                  >
                    <Text style={styles.revokeBtnText}>Revoke</Text>
                  </Pressable>
                </View>
              ))
            )}
          </View>
        ) : null}

        {/* SUB-TAB 3: SECURITY ALERTS */}
        {subTab === "alerts" ? (
          <View style={styles.sectionStack}>
            {(telemetry?.recentAlerts ?? []).length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons
                  name="shield-checkmark-outline"
                  size={34}
                  color="#34D399"
                />
                <Text style={styles.emptyTitle}>All Doors Clear</Text>
                <Text style={styles.emptySub}>
                  Duplicate scan attempts and wrong-gate redirects appear here in real time.
                </Text>
              </View>
            ) : (
              telemetry!.recentAlerts.map((alert) => {
                const isDup = alert.action === "rejected_duplicate";
                const color = isDup ? "#F87171" : "#F59E0B";
                const title = isDup
                  ? "Duplicate Pass Blocked"
                  : alert.action === "rejected_wrong_gate"
                    ? "Wrong Gate Redirect"
                    : alert.action === "rejected_paused_gate"
                      ? "Scan at Paused Gate"
                      : "Cancelled Pass Blocked";
                return (
                  <View key={alert.id} style={styles.alertCard}>
                    <Ionicons
                      name={isDup ? "close-circle" : "alert-circle"}
                      size={18}
                      color={color}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.alertTitle, { color }]}>{title}</Text>
                      <Text style={styles.alertMeta}>
                        {alert.ticketCode || "Unknown QR"} ·{" "}
                        {alert.gateId
                          ? gateNameById.get(alert.gateId) ?? "Gate"
                          : "Door"}{" "}
                        · {alert.staffName || "Staff"} ·{" "}
                        {formatShortTime(alert.scannedAt)}
                      </Text>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        ) : null}
      </ScrollView>

      {/* BULK CREATE GATES MODAL */}
      <Modal
        visible={bulkOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setBulkOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalSheet,
              { paddingBottom: Math.max(insets.bottom, 20) + 12 },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Create Venue Entrances</Text>
              <Pressable onPress={() => setBulkOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.fieldLabel}>Quick Gate Count</Text>
              <View style={styles.presetRow}>
                {["1", "5", "10", "25", "50"].map((num) => (
                  <Pressable
                    key={num}
                    onPress={() => {
                      hapticTick();
                      setBulkCount(num);
                    }}
                    style={[
                      styles.presetPill,
                      bulkCount === num && styles.presetPillActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.presetText,
                        bulkCount === num && styles.presetTextActive,
                      ]}
                    >
                      {num} {num === "1" ? "Gate" : "Gates"}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Name Prefix</Text>
                  <TextInput
                    value={bulkPrefix}
                    onChangeText={setBulkPrefix}
                    placeholder="Gate"
                    placeholderTextColor="rgba(255,255,255,0.35)"
                    style={styles.input}
                  />
                </View>
                <View style={{ width: 92 }}>
                  <Text style={styles.fieldLabel}>Start #</Text>
                  <TextInput
                    value={bulkStart}
                    onChangeText={setBulkStart}
                    keyboardType="number-pad"
                    style={styles.input}
                  />
                </View>
                <View style={{ width: 92 }}>
                  <Text style={styles.fieldLabel}>Count</Text>
                  <TextInput
                    value={bulkCount}
                    onChangeText={setBulkCount}
                    keyboardType="number-pad"
                    style={styles.input}
                  />
                </View>
              </View>

              <Text style={styles.fieldLabel}>
                Zone / Entrance Group Label (optional)
              </Text>
              <TextInput
                value={bulkZone}
                onChangeText={setBulkZone}
                placeholder="e.g. VIP Entrance, General Bowl, Backstage"
                placeholderTextColor="rgba(255,255,255,0.35)"
                style={styles.input}
              />

              {tiers.length > 0 ? (
                <>
                  <Text style={styles.fieldLabel}>
                    Restrict to Ticket Tiers (leave empty = all tiers)
                  </Text>
                  <View style={styles.tierChips}>
                    {tiers.map((tier) => {
                      const selected = bulkTierIds.includes(tier.id);
                      return (
                        <Pressable
                          key={tier.id}
                          onPress={() => {
                            hapticTick();
                            setBulkTierIds((prev) =>
                              selected
                                ? prev.filter((id) => id !== tier.id)
                                : [...prev, tier.id],
                            );
                          }}
                          style={[
                            styles.tierChip,
                            selected && styles.tierChipSelected,
                          ]}
                        >
                          <Text
                            style={[
                              styles.tierChipText,
                              selected && styles.tierChipTextSelected,
                            ]}
                          >
                            {tier.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              ) : null}

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.switchTitle}>Allow Re-entry (Scan Out & In)</Text>
                  <Text style={styles.switchSub}>
                    Guests can step out and scan back in without triggering a duplicate alert
                  </Text>
                </View>
                <Switch
                  value={bulkReentry}
                  onValueChange={setBulkReentry}
                  trackColor={{ false: "#2A2A32", true: "#F5B82E" }}
                  thumbColor="#FFFFFF"
                />
              </View>

              <Pressable
                onPress={() => void handleBulkCreate()}
                disabled={bulkSaving}
                style={[styles.modalSubmitBtn, bulkSaving && { opacity: 0.6 }]}
              >
                {bulkSaving ? (
                  <ActivityIndicator color="#141108" />
                ) : (
                  <Text style={styles.modalSubmitText}>
                    Create {bulkCount || "1"} Entrance
                    {Number(bulkCount) === 1 ? "" : "s"}
                  </Text>
                )}
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* CREATE STAFF INVITE MODAL */}
      <Modal
        visible={inviteCreateOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setInviteCreateOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalSheet,
              { paddingBottom: Math.max(insets.bottom, 20) + 12 },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Invite Door Staff</Text>
              <Pressable onPress={() => setInviteCreateOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </Pressable>
            </View>

            <Text style={styles.fieldLabel}>Team / Shift Label</Text>
            <TextInput
              value={inviteLabel}
              onChangeText={setInviteLabel}
              placeholder="e.g. VIP Gate Ushers, Main Doors Team"
              placeholderTextColor="rgba(255,255,255,0.35)"
              style={styles.input}
            />

            <Text style={styles.fieldLabel}>Max Usher Phones on This Code</Text>
            <View style={styles.presetRow}>
              {["1", "5", "15", "50", "100"].map((num) => (
                <Pressable
                  key={num}
                  onPress={() => {
                    hapticTick();
                    setInviteMaxDevices(num);
                  }}
                  style={[
                    styles.presetPill,
                    inviteMaxDevices === num && styles.presetPillActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.presetText,
                      inviteMaxDevices === num && styles.presetTextActive,
                    ]}
                  >
                    {num}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.mutedNote}>
              Ushers join with this 8-character code or QR in seconds — no organiser login or password required.
            </Text>

            <Pressable
              onPress={() => void handleCreateInvite()}
              disabled={inviteSaving}
              style={[styles.modalSubmitBtn, inviteSaving && { opacity: 0.6 }]}
            >
              {inviteSaving ? (
                <ActivityIndicator color="#141108" />
              ) : (
                <Text style={styles.modalSubmitText}>Generate Staff Invite QR</Text>
              )}
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* SHOW / SHARE STAFF INVITE QR MODAL */}
      <Modal
        visible={Boolean(activeInvite)}
        animationType="fade"
        transparent
        onRequestClose={() => setActiveInvite(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalSheet,
              { alignItems: "center", paddingBottom: Math.max(insets.bottom, 20) + 12 },
            ]}
          >
            <View style={[styles.modalHeader, { width: "100%" }]}>
              <Text style={styles.modalTitle}>Door Staff Invite Pass</Text>
              <Pressable onPress={() => setActiveInvite(null)} hitSlop={10}>
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </Pressable>
            </View>

            {activeInvite ? (
              <>
                <Text style={styles.qrInviteLabel}>{activeInvite.label}</Text>
                <View style={styles.qrPaper}>
                  <QrCodeSvg value={activeInvite.qrPayload} size={196} />
                </View>

                <Pressable
                  onPress={() => void handleCopyInvite(activeInvite.inviteCode)}
                  style={styles.codeCopyPill}
                >
                  <Text style={styles.bigInviteCode}>
                    {activeInvite.inviteCode}
                  </Text>
                  <Ionicons
                    name={copiedCode ? "checkmark" : "copy-outline"}
                    size={16}
                    color="#F5B82E"
                  />
                </Pressable>

                <Text style={styles.qrHint}>
                  Have ushers open Eventis → Profile → Door Scanner and scan this QR or type the code above ({activeInvite.claimedCount}/{activeInvite.maxDevices} joined).
                </Text>

                <View style={[styles.actionRow, { width: "100%", marginTop: 6 }]}>
                  <Pressable
                    onPress={() => void handleShareInvite(activeInvite)}
                    style={[styles.primaryBtn, { flex: 1 }]}
                  >
                    <Ionicons name="share-social-outline" size={17} color="#141108" />
                    <Text style={styles.primaryBtnText}>Share to WhatsApp</Text>
                  </Pressable>
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 24,
  },
  loadingText: {
    color: "rgba(255,255,255,0.6)",
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 14,
  },
  kpiGrid: {
    flexDirection: "row",
    gap: 8,
  },
  kpiTile: {
    flex: 1,
    backgroundColor: "#131317",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    paddingVertical: 11,
    paddingHorizontal: 8,
    alignItems: "center",
    gap: 2,
  },
  kpiValue: {
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_800ExtraBold",
  },
  kpiMuted: {
    color: "rgba(255,255,255,0.4)",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  kpiLabel: {
    color: "rgba(255,255,255,0.52)",
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  actionRow: {
    flexDirection: "row",
    gap: 10,
  },
  primaryBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#F5B82E",
  },
  primaryBtnText: {
    color: "#141108",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    height: 44,
    borderRadius: 12,
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.32)",
  },
  secondaryBtnText: {
    color: "#F5B82E",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  subTabRow: {
    flexDirection: "row",
    gap: 8,
  },
  subTabPill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: "#131317",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
  },
  subTabPillActive: {
    backgroundColor: "rgba(245, 184, 46, 0.14)",
    borderColor: "rgba(245, 184, 46, 0.45)",
  },
  subTabText: {
    color: "rgba(255,255,255,0.65)",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  subTabTextActive: {
    color: "#F5B82E",
    fontFamily: "Inter_700Bold",
  },
  sectionStack: {
    gap: 10,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 42,
    borderRadius: 11,
    paddingHorizontal: 12,
    backgroundColor: "#131317",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
  },
  searchInput: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_400Regular",
  },
  emptyCard: {
    backgroundColor: "#131317",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    padding: 24,
    alignItems: "center",
    gap: 8,
  },
  emptyTitle: {
    color: "#FFFFFF",
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  emptySub: {
    color: "rgba(255,255,255,0.58)",
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
  },
  gateCard: {
    backgroundColor: "#131317",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    padding: 13,
    gap: 10,
  },
  gateHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  gateTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  gateName: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  gateCode: {
    color: "rgba(255,255,255,0.48)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  gateZone: {
    color: "rgba(255,255,255,0.58)",
    fontSize: 12.5,
    marginTop: 2,
    fontFamily: "Inter_400Regular",
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  statusPillText: {
    fontSize: 10.5,
    letterSpacing: 0.6,
    fontFamily: "Inter_800ExtraBold",
  },
  gateMetricsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  gateMetric: {
    color: "rgba(255,255,255,0.65)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  gateMetricBold: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
  },
  gateMetricDot: {
    color: "rgba(255,255,255,0.28)",
  },
  gateActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.06)",
    paddingTop: 10,
  },
  gateActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,0.06)",
  },
  gateActionText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  sectionHeading: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 12.5,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    fontFamily: "Inter_700Bold",
  },
  staffCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#131317",
    borderRadius: 13,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    padding: 13,
  },
  liveDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: "#34D399",
  },
  staffName: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  staffMeta: {
    color: "rgba(255,255,255,0.65)",
    fontSize: 12.5,
    marginTop: 2,
    fontFamily: "Inter_500Medium",
  },
  staffSub: {
    color: "rgba(255,255,255,0.45)",
    fontSize: 11.5,
    marginTop: 2,
    fontFamily: "Inter_400Regular",
  },
  codeHighlight: {
    color: "#F5B82E",
    fontFamily: "Inter_800ExtraBold",
  },
  staffBtns: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconPillBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: "rgba(245, 184, 46, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  revokeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: "rgba(248, 113, 113, 0.14)",
  },
  revokeBtnText: {
    color: "#F87171",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  alertCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#131317",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    padding: 12,
  },
  alertTitle: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  alertMeta: {
    color: "rgba(255,255,255,0.58)",
    fontSize: 12,
    marginTop: 2,
    fontFamily: "Inter_400Regular",
  },
  mutedNote: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_400Regular",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.72)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: "#121216",
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    paddingHorizontal: 18,
    paddingTop: 18,
    maxHeight: "88%",
    gap: 12,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  modalTitle: {
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_800ExtraBold",
  },
  fieldLabel: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 12.5,
    marginTop: 10,
    marginBottom: 6,
    fontFamily: "Inter_600SemiBold",
  },
  input: {
    height: 44,
    borderRadius: 11,
    paddingHorizontal: 12,
    backgroundColor: "#1B1B22",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  twoCol: {
    flexDirection: "row",
    gap: 10,
  },
  presetRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  presetPill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9,
    backgroundColor: "#1B1B22",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
  },
  presetPillActive: {
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    borderColor: "#F5B82E",
  },
  presetText: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  presetTextActive: {
    color: "#F5B82E",
    fontFamily: "Inter_700Bold",
  },
  tierChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  tierChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "#1B1B22",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
  },
  tierChipSelected: {
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    borderColor: "#F5B82E",
  },
  tierChipText: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  tierChipTextSelected: {
    color: "#F5B82E",
    fontFamily: "Inter_700Bold",
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 14,
    padding: 12,
    borderRadius: 12,
    backgroundColor: "#1B1B22",
  },
  switchTitle: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  switchSub: {
    color: "rgba(255,255,255,0.52)",
    fontSize: 12,
    marginTop: 2,
    fontFamily: "Inter_400Regular",
  },
  modalSubmitBtn: {
    marginTop: 18,
    height: 48,
    borderRadius: 13,
    backgroundColor: "#F5B82E",
    alignItems: "center",
    justifyContent: "center",
  },
  modalSubmitText: {
    color: "#141108",
    fontSize: 15,
    fontFamily: "Inter_800ExtraBold",
  },
  qrInviteLabel: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  qrPaper: {
    padding: 14,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    marginVertical: 6,
  },
  codeCopyPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "rgba(245, 184, 46, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.42)",
  },
  bigInviteCode: {
    color: "#F5B82E",
    fontSize: 20,
    letterSpacing: 2,
    fontFamily: "Inter_800ExtraBold",
  },
  qrHint: {
    color: "rgba(255,255,255,0.6)",
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    paddingHorizontal: 8,
    fontFamily: "Inter_400Regular",
  },
});
