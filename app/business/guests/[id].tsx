import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { EventisHeader } from "@/components/EventisHeader";
import { CheckInActivityPanel } from "@/components/ticketing/CheckInActivityPanel";
import { EventGatesControlPanel } from "@/components/ticketing/EventGatesControlPanel";
import { OrganiserVenueDashboard } from "@/components/ticketing/OrganiserVenueDashboard";
import { useAuth } from "@/context/AuthContext";
import { useListedEvent } from "@/context/EventsContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import {
  listEventGates,
  organiserScanAtGate,
  type EventGateRecord,
} from "@/services/gateCheckInService";
import {
  getOrganiserCheckInDashboard,
  listOrganiserScannerStaff,
  type CheckInDashboardAttendee,
  type OrganiserCheckInDashboardData,
  type OrganiserManagedEventOption,
} from "@/services/scannerStaffService";
import {
  listEventGuests,
  scanTicketAtDoor,
  toggleGuestCheckIn,
  type CheckInScanOutcome,
  type EventGuestRecord,
} from "@/services/ticketingService";
import {
  hapticLight,
  hapticRefreshDone,
  hapticRefreshStart,
  hapticTick,
  hapticWarning,
} from "@/utils/haptics";

type GuestFilter = "all" | "checked_in" | "remaining" | "cancelled";

function formatShortDateTime(iso?: string): string {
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

function formatShortTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/**
 * Luma-grade Organiser Guest List & Live Camera QR Door Check-In Scanner.
 */
export default function OrganiserGuestsScreen() {
  const { id, tab } = useLocalSearchParams<{ id: string; tab?: string }>();
  const [selectedEventId, setSelectedEventId] = useState(id ?? "");
  useEffect(() => {
    if (id) setSelectedEventId(id);
  }, [id]);
  const eventId = selectedEventId || (id ?? "");
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const { user } = useAuth();
  const { event } = useListedEvent(eventId);

  const [guests, setGuests] = useState<EventGuestRecord[]>([]);
  const [dashboard, setDashboard] = useState<OrganiserCheckInDashboardData | null>(null);
  const [managedEvents, setManagedEvents] = useState<OrganiserManagedEventOption[]>([]);
  const [eventPickerOpen, setEventPickerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<GuestFilter>("all");
  const [sectionTab, setSectionTab] = useState<"guests" | "venue" | "activity" | "doors">(
    tab === "venue" ? "venue" : tab === "doors" ? "doors" : tab === "activity" ? "activity" : "guests",
  );
  const [gates, setGates] = useState<EventGateRecord[]>([]);
  const [activeGateId, setActiveGateId] = useState<string | null>(null);
  const [gateNotice, setGateNotice] = useState<string | null>(null);

  // Live Camera QR Scanner Modal state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const [torchOn, setTorchOn] = useState(false);
  const [manualCode, setManualCode] = useState("");
  const [scanOutcome, setScanOutcome] = useState<CheckInScanOutcome | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });

  const loadGuests = useCallback(async () => {
    if (!eventId) return;
    const [rows, gateRows, dash, staffEvents] = await Promise.all([
      listEventGuests(eventId),
      listEventGates(eventId).catch(() => []),
      getOrganiserCheckInDashboard(eventId).catch(() => null),
      listOrganiserScannerStaff()
        .then((r) => r.events)
        .catch(() => [] as OrganiserManagedEventOption[]),
    ]);
    setGuests(rows);
    setGates(gateRows);
    if (dash) setDashboard(dash);
    if (staffEvents.length > 0) setManagedEvents(staffEvents);
  }, [eventId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void loadGuests().finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [loadGuests]);

  const onRefresh = useCallback(async () => {
    hapticRefreshStart();
    setRefreshing(true);
    try {
      await loadGuests();
      hapticRefreshDone();
    } finally {
      setRefreshing(false);
    }
  }, [loadGuests]);

  const attendeeMetaByPassId = useMemo(() => {
    const map = new Map<string, CheckInDashboardAttendee>();
    for (const a of dashboard?.attendees ?? []) {
      map.set(a.passId, a);
    }
    return map;
  }, [dashboard?.attendees]);

  const stats = useMemo(() => {
    if (dashboard) {
      return {
        soldTickets: dashboard.stats.totalValidSold,
        checkedInTickets: dashboard.stats.totalCheckedIn,
        notCheckedInTickets: dashboard.stats.totalNotCheckedIn,
        cancelledOrRefunded:
          dashboard.stats.totalCancelled + dashboard.stats.totalRefunded,
        checkInPct: dashboard.stats.checkInPercentage,
        revenue: guests.reduce(
          (sum, g) => (g.status === "confirmed" ? sum + g.totalPrice : sum),
          0,
        ),
        pendingCount: 0,
      };
    }
    let soldTickets = 0;
    let checkedInTickets = 0;
    let cancelledOrRefunded = 0;
    let revenue = 0;
    let pendingCount = 0;
    for (const g of guests) {
      if (g.status === "cancelled") {
        cancelledOrRefunded += g.quantity;
        continue;
      }
      if (g.status === "pending") {
        pendingCount++;
        continue;
      }
      soldTickets += g.quantity;
      revenue += g.totalPrice;
      if (g.checkedInAt) checkedInTickets += g.quantity;
    }
    const notCheckedInTickets = Math.max(0, soldTickets - checkedInTickets);
    const checkInPct =
      soldTickets > 0 ? Math.round((checkedInTickets / soldTickets) * 1000) / 10 : 0;
    return {
      soldTickets,
      checkedInTickets,
      notCheckedInTickets,
      cancelledOrRefunded,
      checkInPct,
      revenue,
      pendingCount,
    };
  }, [guests, dashboard]);

  const visibleGuests = useMemo(() => {
    const q = query.trim().toLowerCase();
    return guests.filter((g) => {
      const meta = attendeeMetaByPassId.get(g.bookingId);
      const isCancelledOrRefunded =
        g.status === "cancelled" ||
        meta?.ticketStatus === "cancelled" ||
        meta?.ticketStatus === "refunded";

      if (filter === "cancelled") {
        if (!isCancelledOrRefunded) return false;
      } else {
        if (isCancelledOrRefunded) return false;
        if (filter === "checked_in" && !g.checkedInAt) return false;
        if (filter === "remaining" && Boolean(g.checkedInAt)) return false;
      }
      if (!q) return true;
      return (
        g.attendeeName.toLowerCase().includes(q) ||
        g.ticketCode.toLowerCase().includes(q) ||
        g.tierName.toLowerCase().includes(q) ||
        (g.tableLabel?.toLowerCase().includes(q) ?? false) ||
        (g.sectionName?.toLowerCase().includes(q) ?? false) ||
        (g.seatLabel?.toLowerCase().includes(q) ?? false) ||
        (g.rowLabel?.toLowerCase().includes(q) ?? false) ||
        (g.attendeeEmail?.toLowerCase().includes(q) ?? false) ||
        (meta?.paymentStatus?.toLowerCase().includes(q) ?? false) ||
        (meta?.ticketStatus?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [guests, filter, query, attendeeMetaByPassId]);

  const handleToggleCheckIn = async (guest: EventGuestRecord) => {
    if (guest.status !== "confirmed") return;
    const updated = await toggleGuestCheckIn(guest.bookingId, user?.username);
    if (updated) {
      if (updated.checkedInAt) hapticRefreshDone();
      else hapticTick();
      setGuests((prev) =>
        prev.map((item) => (item.bookingId === updated.bookingId ? updated : item)),
      );
    }
  };

  const openScanner = async () => {
    hapticLight();
    setScanOutcome(null);
    setManualCode("");
    if (Platform.OS !== "web" && !permission?.granted) {
      await requestPermission();
    }
    setScannerOpen(true);
  };

  const processScanValue = useCallback(
    async (raw: string) => {
      const cleaned = raw.trim();
      if (!cleaned) return;
      const now = Date.now();
      if (
        lastScanRef.current.code === cleaned &&
        now - lastScanRef.current.at < 2400
      ) {
        return;
      }
      lastScanRef.current = { code: cleaned, at: now };
      setGateNotice(null);

      // When organiser selects a specific gate, route through multi-gate check-in
      if (activeGateId) {
        try {
          const res = await organiserScanAtGate(eventId, {
            rawQrOrCode: cleaned,
            gateId: activeGateId,
            mode: "check_in",
          });
          if (res.outcome === "wrong_gate") {
            hapticWarning();
            const suggested = res.suggestedGates.map((g) => g.name).join(", ");
            setGateNotice(
              suggested
                ? `Wrong gate! Redirect ${res.pass?.attendeeName ?? "guest"} to ${suggested}.`
                : "Wrong gate for this ticket tier.",
            );
            setScanOutcome(null);
            return;
          }
          if (res.outcome === "gate_paused") {
            hapticWarning();
            setGateNotice("This gate is currently PAUSED. Open it in Doors & Staff to scan.");
            setScanOutcome(null);
            return;
          }
          if (res.outcome === "already_checked_in" && res.previousGateName) {
            setGateNotice(`Already scanned at ${res.previousGateName}.`);
          }
          if (res.pass) {
            const guest: EventGuestRecord = {
              bookingId: res.pass.id,
              eventId: res.pass.eventId,
              ticketCode: res.pass.ticketCode,
              qrPayload: cleaned,
              tierId: res.pass.tierId ?? "general",
              tierName: res.pass.tierName,
              quantity: 1,
              unitPrice: 0,
              totalPrice: 0,
              currency: event?.currency || "RWF",
              attendeeName: res.pass.attendeeName,
              attendeeEmail: res.pass.attendeeEmail,
              paymentMethod: "mtn_momo",
              status: res.pass.status === "cancelled" ? "cancelled" : "confirmed",
              purchasedAt: new Date().toISOString(),
              checkedInAt: res.pass.checkedInAt,
              tableLabel: res.pass.tableLabel,
            };
            if (res.outcome === "checked_in") {
              setScanOutcome({ kind: "checked_in", guest });
              hapticRefreshDone();
              await loadGuests();
              return;
            }
            if (res.outcome === "already_checked_in") {
              setScanOutcome({ kind: "already_checked_in", guest });
              hapticWarning();
              return;
            }
            if (res.outcome === "cancelled") {
              setScanOutcome({ kind: "cancelled", guest });
              hapticWarning();
              return;
            }
          }
          if (res.outcome === "wrong_event") {
            setScanOutcome({
              kind: "wrong_event",
              scannedEventId: res.scannedEventId ?? "",
              ticketCode: res.ticketCode ?? cleaned,
            });
            hapticWarning();
            return;
          }
          if (res.outcome === "invalid_signature") {
            setScanOutcome({
              kind: "rejected",
              reason: "QR ticket signature could not be verified on the server.",
            });
            hapticWarning();
            return;
          }
          if (res.outcome === "expired") {
            setScanOutcome({
              kind: "rejected",
              reason: "This QR ticket has expired.",
            });
            hapticWarning();
            return;
          }
          setScanOutcome({ kind: "not_found", raw: cleaned });
          hapticWarning();
          return;
        } catch {
          // Fall back to standard scan if offline
        }
      }

      const outcome = await scanTicketAtDoor(eventId, cleaned, user?.username);
      setScanOutcome(outcome);
      if (outcome.kind === "checked_in") {
        hapticRefreshDone();
        await loadGuests();
      } else {
        hapticWarning();
      }
    },
    [eventId, user?.username, loadGuests, activeGateId, event?.currency],
  );

  const filterTabs: { key: GuestFilter; label: string; count?: number }[] = [
    { key: "all", label: "Valid", count: stats.soldTickets },
    { key: "checked_in", label: "Checked in", count: stats.checkedInTickets },
    { key: "remaining", label: "Remaining", count: stats.notCheckedInTickets },
    { key: "cancelled", label: "Cancelled", count: stats.cancelledOrRefunded },
  ];

  const currency = event?.currency || "RWF";

  return (
    <View style={styles.root}>
      <EventisHeader
        title="Guests & Doors"
        align="center"
        onBack={() => router.back()}
        right={
          <Pressable
            onPress={() => void openScanner()}
            style={({ pressed }) => [styles.scanHeaderBtn, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
            accessibilityLabel="Open QR check-in scanner"
          >
            <Ionicons name="scan-outline" size={16} color="#141108" />
            <Text style={styles.scanHeaderText}>Scan</Text>
          </Pressable>
        }
      />

      {/* Primary Section Switcher: Check-In | Activity | Doors */}
      <View style={styles.sectionSwitcher}>
        <Pressable
          onPress={() => {
            hapticTick();
            setSectionTab("guests");
          }}
          style={[
            styles.sectionTabBtn,
            sectionTab === "guests" && styles.sectionTabBtnActive,
          ]}
        >
          <Ionicons
            name="people-outline"
            size={14}
            color={sectionTab === "guests" ? "#141108" : "rgba(255,255,255,0.68)"}
          />
          <Text
            style={[
              styles.sectionTabText,
              sectionTab === "guests" && styles.sectionTabTextActive,
            ]}
          >
            Check-In
          </Text>
        </Pressable>
        <Pressable
          onPress={() => {
            hapticTick();
            setSectionTab("venue");
          }}
          style={[
            styles.sectionTabBtn,
            sectionTab === "venue" && styles.sectionTabBtnActive,
          ]}
        >
          <Ionicons
            name="cube-outline"
            size={14}
            color={sectionTab === "venue" ? "#141108" : "rgba(255,255,255,0.68)"}
          />
          <Text
            style={[
              styles.sectionTabText,
              sectionTab === "venue" && styles.sectionTabTextActive,
            ]}
          >
            Venue
          </Text>
        </Pressable>
        <Pressable
          onPress={() => {
            hapticTick();
            setSectionTab("activity");
          }}
          style={[
            styles.sectionTabBtn,
            sectionTab === "activity" && styles.sectionTabBtnActive,
          ]}
        >
          <Ionicons
            name="pulse-outline"
            size={14}
            color={sectionTab === "activity" ? "#141108" : "rgba(255,255,255,0.68)"}
          />
          <Text
            style={[
              styles.sectionTabText,
              sectionTab === "activity" && styles.sectionTabTextActive,
            ]}
          >
            Activity
          </Text>
        </Pressable>
        <Pressable
          onPress={() => {
            hapticTick();
            setSectionTab("doors");
          }}
          style={[
            styles.sectionTabBtn,
            sectionTab === "doors" && styles.sectionTabBtnActive,
          ]}
        >
          <Ionicons
            name="enter-outline"
            size={14}
            color={sectionTab === "doors" ? "#141108" : "rgba(255,255,255,0.68)"}
          />
          <Text
            style={[
              styles.sectionTabText,
              sectionTab === "doors" && styles.sectionTabTextActive,
            ]}
          >
            Doors{gates.length > 0 ? ` (${gates.length})` : ""}
          </Text>
        </Pressable>
      </View>

      {sectionTab === "venue" ? (
        <OrganiserVenueDashboard
          eventId={eventId}
          guests={guests}
          canViewCustomerDetails={Boolean(user)}
          onRefreshData={loadGuests}
        />
      ) : sectionTab === "doors" ? (
        <EventGatesControlPanel
          eventId={eventId}
          eventTitle={dashboard?.eventTitle || event?.title}
          onGatesChanged={setGates}
        />
      ) : sectionTab === "activity" ? (
        <CheckInActivityPanel
          dashboard={dashboard}
          refreshing={refreshing}
          onRefresh={() => void onRefresh()}
        />
      ) : (
      <FlatList
        data={visibleGuests}
        keyExtractor={(item) => item.bookingId}
        contentContainerStyle={[
          styles.listContent,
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
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <Pressable
              onPress={() => {
                if (managedEvents.length > 1) {
                  hapticLight();
                  setEventPickerOpen(true);
                }
              }}
              style={styles.eventTitleSwitchRow}
            >
              <Text style={[styles.eventName, { flex: 1 }]} numberOfLines={2}>
                {dashboard?.eventTitle || event?.title || "Event Check-In"}
              </Text>
              {managedEvents.length > 1 ? (
                <View style={styles.switchEventPill}>
                  <Text style={styles.switchEventText}>Switch</Text>
                  <Ionicons name="chevron-down" size={14} color="#F5B82E" />
                </View>
              ) : null}
            </Pressable>

            {/* Full Check-In Dashboard KPI Strip + Progress */}
            <View style={styles.dashboardStatsCard}>
              <View style={styles.progressHead}>
                <Text style={styles.progressLabel}>Check-in Progress</Text>
                <Text style={styles.progressPct}>{stats.checkInPct}%</Text>
              </View>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    { width: `${Math.min(100, Math.max(0, stats.checkInPct))}%` },
                  ]}
                />
              </View>

              <View style={styles.kpiStrip}>
                <View style={styles.kpiItem}>
                  <Text style={styles.kpiValue}>{stats.soldTickets}</Text>
                  <Text style={styles.kpiLabel}>Valid Sold</Text>
                </View>
                <View style={styles.kpiDivider} />
                <View style={styles.kpiItem}>
                  <Text style={[styles.kpiValue, { color: "#34D399" }]}>
                    {stats.checkedInTickets}
                  </Text>
                  <Text style={styles.kpiLabel}>Checked In</Text>
                </View>
                <View style={styles.kpiDivider} />
                <View style={styles.kpiItem}>
                  <Text style={styles.kpiValue}>{stats.notCheckedInTickets}</Text>
                  <Text style={styles.kpiLabel}>Remaining</Text>
                </View>
                <View style={styles.kpiDivider} />
                <View style={styles.kpiItem}>
                  <Text
                    style={[
                      styles.kpiValue,
                      stats.cancelledOrRefunded > 0 && { color: "#F87171" },
                    ]}
                  >
                    {stats.cancelledOrRefunded}
                  </Text>
                  <Text style={styles.kpiLabel}>Canc/Ref</Text>
                </View>
              </View>
            </View>

            {/* Primary Scan CTA Banner */}
            <Pressable
              onPress={() => void openScanner()}
              style={({ pressed }) => [
                styles.scannerBanner,
                pressed && { opacity: 0.88, transform: [{ scale: 0.99 }] },
              ]}
              accessibilityRole="button"
            >
              <Ionicons name="qr-code-outline" size={20} color="#141108" />
              <View style={{ flex: 1 }}>
                <Text style={styles.scannerBannerTitle}>Door QR Check-in Scanner</Text>
                <Text style={styles.scannerBannerSub}>
                  Scan guest QR passes with instant duplicate protection
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#141108" />
            </Pressable>

            {/* Search Input */}
            <View style={styles.searchBox}>
              <Ionicons name="search-outline" size={17} color="rgba(255,255,255,0.48)" />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search guest name, tier, or EVT- code…"
                placeholderTextColor="rgba(255,255,255,0.42)"
                style={styles.searchInput}
                autoCapitalize="none"
              />
              {query.length > 0 ? (
                <Pressable onPress={() => setQuery("")} hitSlop={8}>
                  <Ionicons name="close-circle" size={17} color="rgba(255,255,255,0.5)" />
                </Pressable>
              ) : null}
            </View>

            {/* Filter Pills */}
            <View style={styles.filterRow}>
              {filterTabs.map((tab) => {
                const active = filter === tab.key;
                return (
                  <Pressable
                    key={tab.key}
                    onPress={() => {
                      hapticTick();
                      setFilter(tab.key);
                    }}
                    style={[styles.filterPill, active && styles.filterPillActive]}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                  >
                    <Text
                      style={[
                        styles.filterPillText,
                        active && styles.filterPillTextActive,
                      ]}
                    >
                      {tab.label}
                      {tab.count !== undefined ? ` · ${tab.count}` : ""}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <View style={styles.emptyWrap}>
              <ActivityIndicator color="#F5B82E" />
            </View>
          ) : (
            <View style={styles.emptyWrap}>
              <Ionicons name="people-outline" size={34} color="rgba(255,255,255,0.28)" />
              <Text style={styles.emptyTitle}>
                {query.trim() ? "No matching guests" : "No guests registered yet"}
              </Text>
              <Text style={styles.emptySub}>
                {query.trim()
                  ? "Try searching by another name or ticket code."
                  : "Tickets and RSVPs purchased on Eventis appear here immediately."}
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => {
          const isChecked = Boolean(item.checkedInAt);
          const meta = attendeeMetaByPassId.get(item.bookingId);
          const payBadge =
            meta?.paymentStatus === "refunded"
              ? { label: "REFUNDED", color: "#F87171" }
              : meta?.paymentStatus === "pending"
                ? { label: "PENDING", color: "#F59E0B" }
                : meta?.paymentStatus === "failed"
                  ? { label: "FAILED", color: "#F87171" }
                  : meta?.paymentStatus === "cancelled" || item.status === "cancelled"
                    ? { label: "CANCELLED", color: "#F87171" }
                    : item.totalPrice > 0 || meta?.paymentStatus === "paid"
                      ? { label: "PAID", color: "#34D399" }
                      : { label: "FREE", color: "#F5B82E" };

          return (
            <View style={styles.guestRow}>
              <View style={styles.guestAvatar}>
                <Text style={styles.guestAvatarLetter}>
                  {(item.attendeeName.trim().charAt(0) || "G").toUpperCase()}
                </Text>
              </View>

              <View style={styles.guestMain}>
                <View style={styles.guestTitleRow}>
                  <Text style={styles.guestName} numberOfLines={1}>
                    {item.attendeeName}
                  </Text>
                  <Text style={[styles.payStatusTag, { color: payBadge.color }]}>
                    {payBadge.label}
                  </Text>
                </View>
                {item.attendeeEmail ? (
                  <Text style={styles.guestEmailText} numberOfLines={1}>
                    {item.attendeeEmail}
                  </Text>
                ) : null}
                <Text style={styles.guestMeta} numberOfLines={1}>
                  {[
                    item.sectionName ? `Sec ${item.sectionName}` : null,
                    item.tableLabel ? `Table ${item.tableLabel}` : item.tierName,
                    item.seatLabel ? `Seat ${item.seatLabel}` : null,
                    item.ticketCode,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
                {isChecked ? (
                  <Text style={styles.guestCheckedNote} numberOfLines={1}>
                    Checked in {formatShortDateTime(item.checkedInAt)}
                    {meta?.checkedInByName ? ` · by ${meta.checkedInByName}` : ""}
                  </Text>
                ) : item.totalPrice > 0 ? (
                  <Text style={styles.guestPriceNote}>
                    {item.currency} {item.totalPrice.toLocaleString()}
                  </Text>
                ) : null}
              </View>

              {item.status !== "cancelled" && meta?.ticketStatus !== "refunded" ? (
                <Pressable
                  onPress={() => void handleToggleCheckIn(item)}
                  style={[
                    styles.checkInBtn,
                    isChecked && styles.checkInBtnDone,
                  ]}
                  accessibilityRole="button"
                >
                  <Ionicons
                    name={isChecked ? "checkmark-circle" : "ellipse-outline"}
                    size={15}
                    color={isChecked ? "#34D399" : "#FFFFFF"}
                  />
                  <Text
                    style={[
                      styles.checkInBtnText,
                      isChecked && { color: "#34D399" },
                    ]}
                  >
                    {isChecked ? "In" : "Check in"}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          );
        }}
      />
      )}

      {/* MULTI-EVENT SWITCHER MODAL */}
      <Modal
        visible={eventPickerOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setEventPickerOpen(false)}
      >
        <View style={styles.eventModalBackdrop}>
          <View
            style={[
              styles.eventModalSheet,
              { paddingBottom: Math.max(insets.bottom, 20) + 12 },
            ]}
          >
            <View style={styles.eventModalHead}>
              <Text style={styles.eventModalTitle}>Select Event</Text>
              <Pressable onPress={() => setEventPickerOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </Pressable>
            </View>
            <FlatList
              data={managedEvents}
              keyExtractor={(e) => e.eventId}
              style={{ maxHeight: 380 }}
              renderItem={({ item: ev }) => {
                const active = ev.eventId === eventId;
                return (
                  <Pressable
                    onPress={() => {
                      hapticTick();
                      setEventPickerOpen(false);
                      setSelectedEventId(ev.eventId);
                    }}
                    style={[
                      styles.eventPickRow,
                      active && styles.eventPickRowActive,
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.eventPickTitle} numberOfLines={1}>
                        {ev.title}
                      </Text>
                      <Text style={styles.eventPickSub} numberOfLines={1}>
                        {ev.startDate} · {ev.location}
                      </Text>
                    </View>
                    {active ? (
                      <Ionicons name="checkmark-circle" size={20} color="#F5B82E" />
                    ) : null}
                  </Pressable>
                );
              }}
            />
          </View>
        </View>
      </Modal>

      {/* LIVE CAMERA QR DOOR SCANNER MODAL */}
      <Modal
        visible={scannerOpen}
        animationType="slide"
        onRequestClose={() => setScannerOpen(false)}
      >
        <View style={styles.scannerRoot}>
          {Platform.OS !== "web" && permission?.granted ? (
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              enableTorch={torchOn}
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              onBarcodeScanned={({ data }) => {
                if (data) void processScanValue(data);
              }}
            />
          ) : (
            <View style={styles.cameraFallback}>
              <Ionicons name="camera-outline" size={44} color="rgba(255,255,255,0.4)" />
              <Text style={styles.cameraFallbackTitle}>
                {Platform.OS === "web"
                  ? "Use manual check-in on web"
                  : "Camera permission required"}
              </Text>
              {Platform.OS !== "web" ? (
                <Pressable
                  onPress={() => void requestPermission()}
                  style={styles.grantBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.grantBtnText}>Allow Camera</Text>
                </Pressable>
              ) : null}
            </View>
          )}

          {/* Top Bar */}
          <View style={[styles.scannerTopBar, { paddingTop: insets.top + 10 }]}>
            <Pressable
              onPress={() => setScannerOpen(false)}
              style={styles.scannerCircleBtn}
              accessibilityRole="button"
              accessibilityLabel="Close scanner"
            >
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </Pressable>
            <Text style={styles.scannerTopTitle}>Scan Guest Pass</Text>
            <Pressable
              onPress={() => {
                hapticTick();
                setTorchOn((t) => !t);
              }}
              style={[
                styles.scannerCircleBtn,
                torchOn && { backgroundColor: "#F5B82E" },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Toggle flashlight"
            >
              <Ionicons
                name={torchOn ? "flashlight" : "flashlight-outline"}
                size={20}
                color={torchOn ? "#141108" : "#FFFFFF"}
              />
            </Pressable>
          </View>

          {/* Center Viewfinder Brackets */}
          <View pointerEvents="none" style={styles.viewfinderWrap}>
            <View style={styles.viewfinderBox}>
              <View style={[styles.corner, styles.cornerTL]} />
              <View style={[styles.corner, styles.cornerTR]} />
              <View style={[styles.corner, styles.cornerBL]} />
              <View style={[styles.corner, styles.cornerBR]} />
            </View>
            <Text style={styles.viewfinderHint}>
              Point at the attendee's Eventis QR code
            </Text>
          </View>

          {/* Bottom Scan Result & Manual Code Fallback */}
          <View
            style={[
              styles.scannerBottom,
              { paddingBottom: Math.max(insets.bottom, 16) + 12 },
            ]}
          >
            {gates.length > 0 ? (
              <View style={styles.gateQuickRow}>
                <Pressable
                  onPress={() => {
                    hapticTick();
                    setActiveGateId(null);
                  }}
                  style={[
                    styles.gateQuickChip,
                    activeGateId === null && styles.gateQuickChipActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.gateQuickChipText,
                      activeGateId === null && styles.gateQuickChipTextActive,
                    ]}
                  >
                    All Doors
                  </Text>
                </Pressable>
                {gates.slice(0, 6).map((g) => (
                  <Pressable
                    key={g.id}
                    onPress={() => {
                      hapticTick();
                      setActiveGateId(g.id);
                    }}
                    style={[
                      styles.gateQuickChip,
                      activeGateId === g.id && styles.gateQuickChipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.gateQuickChipText,
                        activeGateId === g.id && styles.gateQuickChipTextActive,
                      ]}
                    >
                      {g.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {gateNotice ? (
              <View style={styles.gateNoticeBanner}>
                <Ionicons name="alert-circle" size={20} color="#F59E0B" />
                <Text style={styles.gateNoticeText}>{gateNotice}</Text>
              </View>
            ) : null}

            {scanOutcome ? <ScanOutcomeBanner outcome={scanOutcome} /> : null}

            <View style={styles.manualRow}>
              <TextInput
                value={manualCode}
                onChangeText={setManualCode}
                placeholder="Or enter ticket code (EVT-…)"
                placeholderTextColor="rgba(255,255,255,0.45)"
                autoCapitalize="characters"
                style={styles.manualInput}
                onSubmitEditing={() => {
                  void processScanValue(manualCode);
                  setManualCode("");
                }}
              />
              <Pressable
                onPress={() => {
                  void processScanValue(manualCode);
                  setManualCode("");
                }}
                style={styles.manualSubmit}
                accessibilityRole="button"
              >
                <Text style={styles.manualSubmitText}>Verify</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function ScanOutcomeBanner({ outcome }: { outcome: CheckInScanOutcome }) {
  let bg = "rgba(52, 211, 153, 0.20)";
  let border = "#34D399";
  let icon: React.ComponentProps<typeof Ionicons>["name"] = "checkmark-circle";
  let title = "";
  let subtitle = "";

  switch (outcome.kind) {
    case "checked_in":
      title = `Checked in · ${outcome.guest.attendeeName}`;
      subtitle = [
        outcome.guest.paymentStatus ? `Pay: ${outcome.guest.paymentStatus.toUpperCase()}` : "PAID",
        outcome.guest.sectionName ? `Sec ${outcome.guest.sectionName}` : null,
        outcome.guest.tableLabel ? `Table ${outcome.guest.tableLabel}` : outcome.guest.tierName,
        outcome.guest.seatLabel ? `Seat ${outcome.guest.seatLabel}` : null,
        `Admits ${outcome.guest.quantity} (${outcome.guest.ticketCode})`,
      ]
        .filter(Boolean)
        .join(" · ");
      break;
    case "already_checked_in":
      bg = "rgba(245, 184, 46, 0.22)";
      border = "#F5B82E";
      icon = "alert-circle";
      title = `Already checked in · ${outcome.guest.attendeeName}`;
      subtitle = `Previously scanned at ${formatShortTime(outcome.guest.checkedInAt) || "earlier"}`;
      break;
    case "pending_approval":
      bg = "rgba(245, 184, 46, 0.22)";
      border = "#F5B82E";
      icon = "time";
      title = `Pending approval · ${outcome.guest.attendeeName}`;
      subtitle = "Approve this guest in the Guest List before admitting.";
      break;
    case "cancelled":
      bg = "rgba(248, 113, 113, 0.22)";
      border = "#F87171";
      icon = "close-circle";
      title = "Cancelled ticket";
      subtitle = `${outcome.guest.attendeeName} (${outcome.guest.ticketCode}) is no longer valid.`;
      break;
    case "wrong_event":
      bg = "rgba(248, 113, 113, 0.22)";
      border = "#F87171";
      icon = "close-circle";
      title = "Wrong event";
      subtitle = `Ticket ${outcome.ticketCode} belongs to a different Eventis event.`;
      break;
    case "rejected":
      bg = "rgba(248, 113, 113, 0.22)";
      border = "#F87171";
      icon = "close-circle";
      title = "Ticket rejected";
      subtitle = outcome.reason;
      break;
    case "not_found":
      bg = "rgba(248, 113, 113, 0.22)";
      border = "#F87171";
      icon = "close-circle";
      title = "Invalid ticket code";
      subtitle = `No matching guest pass found for "${outcome.raw}".`;
      break;
  }

  return (
    <View style={[styles.outcomeBanner, { backgroundColor: bg, borderColor: border }]}>
      <Ionicons name={icon} size={22} color={border} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.outcomeTitle}>{title}</Text>
        <Text style={styles.outcomeSub}>{subtitle}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#08080A",
  },
  sectionSwitcher: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 4,
  },
  sectionTabBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 38,
    borderRadius: 11,
    backgroundColor: "#131317",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
  },
  sectionTabBtnActive: {
    backgroundColor: "#F5B82E",
    borderColor: "#F5B82E",
  },
  sectionTabText: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  sectionTabTextActive: {
    color: "#141108",
  },
  gateQuickRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 8,
  },
  gateQuickChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(20, 20, 24, 0.85)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  gateQuickChipActive: {
    backgroundColor: "#F5B82E",
    borderColor: "#F5B82E",
  },
  gateQuickChipText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  gateQuickChipTextActive: {
    color: "#141108",
    fontFamily: "Inter_700Bold",
  },
  gateNoticeBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: "rgba(245, 158, 11, 0.2)",
    borderWidth: 1,
    borderColor: "#F59E0B",
    marginBottom: 8,
  },
  gateNoticeText: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  eventTitleSwitchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  switchEventPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(245, 184, 46, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.35)",
  },
  switchEventText: {
    color: "#F5B82E",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  dashboardStatsCard: {
    backgroundColor: "#131317",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 2,
    gap: 8,
  },
  progressHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  progressLabel: {
    color: "rgba(255,255,255,0.62)",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  progressPct: {
    color: "#F5B82E",
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: "rgba(255,255,255,0.08)",
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 3,
    backgroundColor: "#34D399",
  },
  guestTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  payStatusTag: {
    fontSize: 10,
    letterSpacing: 0.6,
    fontFamily: "Inter_800ExtraBold",
  },
  guestEmailText: {
    color: "rgba(255,255,255,0.48)",
    fontSize: 11.5,
    fontFamily: "Inter_400Regular",
  },
  eventModalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.72)",
    justifyContent: "flex-end",
  },
  eventModalSheet: {
    backgroundColor: "#121216",
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 18,
    paddingTop: 18,
    gap: 10,
  },
  eventModalHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  eventModalTitle: {
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_800ExtraBold",
  },
  eventPickRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 13,
    borderRadius: 12,
    backgroundColor: "#1B1B22",
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
  },
  eventPickRowActive: {
    borderColor: "#F5B82E",
    backgroundColor: "rgba(245, 184, 46, 0.12)",
  },
  eventPickTitle: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  eventPickSub: {
    color: "rgba(255,255,255,0.52)",
    fontSize: 12,
    marginTop: 2,
    fontFamily: "Inter_400Regular",
  },
  scanHeaderBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
  scanHeaderText: {
    color: "#141108",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  headerBlock: {
    gap: 14,
    marginBottom: 14,
  },
  eventName: {
    color: "#FFFFFF",
    fontSize: 20,
    lineHeight: 25,
    letterSpacing: -0.3,
    fontFamily: "Inter_700Bold",
  },
  kpiStrip: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  kpiItem: {
    flex: 1,
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 4,
  },
  kpiDivider: {
    width: StyleSheet.hairlineWidth,
    height: 28,
    backgroundColor: "rgba(255, 255, 255, 0.10)",
  },
  kpiValue: {
    color: "#FFFFFF",
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  kpiMuted: {
    color: "rgba(255, 255, 255, 0.45)",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  kpiLabel: {
    color: "rgba(255, 255, 255, 0.52)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  scannerBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 18,
    backgroundColor: "#F5B82E",
  },
  scannerBannerTitle: {
    color: "#141108",
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  scannerBannerSub: {
    color: "rgba(20, 17, 8, 0.72)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    marginTop: 1,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.09)",
  },
  searchInput: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    paddingVertical: 0,
  },
  filterRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  filterPill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.09)",
  },
  filterPillActive: {
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    borderColor: "#F5B82E",
  },
  filterPillText: {
    color: "rgba(255, 255, 255, 0.68)",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  filterPillTextActive: {
    color: "#F5B82E",
  },
  guestRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.08)",
  },
  guestAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.34)",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  guestAvatarLetter: {
    color: "#F5B82E",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  guestMain: { flex: 1, minWidth: 0, gap: 2 },
  guestName: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  guestMeta: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  guestCheckedNote: {
    color: "#34D399",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  guestPriceNote: {
    color: "#F5B82E",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  checkInBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.09)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
  },
  checkInBtnDone: {
    backgroundColor: "rgba(52, 211, 153, 0.14)",
    borderColor: "rgba(52, 211, 153, 0.38)",
  },
  checkInBtnText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  pendingActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  approveBtn: {
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
    alignItems: "center",
    justifyContent: "center",
  },
  approveBtnText: {
    color: "#141108",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  declineBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(239, 68, 68, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  emptyWrap: {
    alignItems: "center",
    paddingVertical: 48,
    paddingHorizontal: 24,
    gap: 8,
  },
  emptyTitle: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  emptySub: {
    color: "rgba(255, 255, 255, 0.52)",
    fontSize: 13,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  scannerRoot: {
    flex: 1,
    backgroundColor: "#040406",
    justifyContent: "space-between",
  },
  cameraFallback: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    padding: 24,
  },
  cameraFallbackTitle: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
  },
  grantBtn: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
  grantBtnText: {
    color: "#141108",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  scannerTopBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    zIndex: 10,
  },
  scannerCircleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(10, 10, 14, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  scannerTopTitle: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  viewfinderWrap: {
    alignItems: "center",
    gap: 16,
  },
  viewfinderBox: {
    width: 240,
    height: 240,
    position: "relative",
  },
  corner: {
    position: "absolute",
    width: 34,
    height: 34,
    borderColor: "#F5B82E",
  },
  cornerTL: {
    top: 0,
    left: 0,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopLeftRadius: 16,
  },
  cornerTR: {
    top: 0,
    right: 0,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderTopRightRadius: 16,
  },
  cornerBL: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: 16,
  },
  cornerBR: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 16,
  },
  viewfinderHint: {
    color: "rgba(255, 255, 255, 0.86)",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
    backgroundColor: "rgba(8, 8, 10, 0.65)",
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    overflow: "hidden",
  },
  scannerBottom: {
    paddingHorizontal: 16,
    paddingTop: 14,
    gap: 10,
    backgroundColor: "rgba(8, 8, 10, 0.88)",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  outcomeBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  outcomeTitle: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  outcomeSub: {
    color: "rgba(255, 255, 255, 0.8)",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  manualRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  manualInput: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    paddingHorizontal: 14,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  manualSubmit: {
    height: 46,
    paddingHorizontal: 18,
    borderRadius: 14,
    backgroundColor: "#F5B82E",
    alignItems: "center",
    justifyContent: "center",
  },
  manualSubmitText: {
    color: "#141108",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
});
