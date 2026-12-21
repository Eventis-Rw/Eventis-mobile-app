import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { VenueMapCanvas } from "@/components/ticketing/VenueMapCanvas";
import { VenueStatusLegend } from "@/components/ticketing/VenueStatusLegend";
import {
  toggleGuestCheckIn,
  type EventGuestRecord,
} from "@/services/ticketingService";
import {
  availableSeatsForItem,
  getEventVenueLayout,
  resolveItemAvailabilityStatus,
  saveEventVenueLayout,
  summarizeVenueLayout,
  type VenueItem,
  type VenueLayout,
} from "@/services/venueLayoutService";
import {
  applyVenueAvailabilityPatch,
  useVenueRealtimeSync,
} from "@/services/venueRealtimeService";
import { SEAT_STATUS_SPECS } from "@/types/venue";
import { hapticLight, hapticRefreshDone, hapticTick } from "@/utils/haptics";

interface OrganiserVenueDashboardProps {
  eventId: string;
  guests: EventGuestRecord[];
  /** Authorized organiser/staff permission flag to view customer PII & perform actions. */
  canViewCustomerDetails?: boolean;
  onRefreshData: () => Promise<void>;
}

type BookingStatusFilter = "all" | "confirmed" | "pending" | "cancelled" | "checked_in";
type PaymentStatusFilter = "all" | "paid" | "pending" | "free" | "refunded" | "cancelled";

/**
 * Real-Time Organizer Venue & Ticketing Dashboard:
 * - Total capacity, available seats, sold seats & tables, pending payments,
 *   cancelled, refunded, checked-in attendees
 * - Revenue by ticket category & sales by venue section
 * - Multi-filter controls (category, booking status, section, payment status)
 * - Live interactive floor plan + permission-gated Booking Inspector
 */
export function OrganiserVenueDashboard({
  eventId,
  guests,
  canViewCustomerDetails = true,
  onRefreshData,
}: OrganiserVenueDashboardProps) {
  const router = useRouter();
  const [layout, setLayout] = useState<VenueLayout | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  // Filters
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [sectionFilter, setSectionFilter] = useState<string>("all");
  const [bookingFilter, setBookingFilter] = useState<BookingStatusFilter>("all");
  const [paymentFilter, setPaymentFilter] = useState<PaymentStatusFilter>("all");

  const loadLayout = useCallback(async () => {
    if (!eventId) return;
    const loaded = await getEventVenueLayout(eventId);
    setLayout(loaded);
  }, [eventId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void loadLayout().finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [loadLayout]);

  const { connected: liveConnected } = useVenueRealtimeSync(eventId, {
    enabled: Boolean(eventId),
    pollIntervalMs: 15_000,
    onPatch: (patch) => {
      setLayout((prev) => (prev ? applyVenueAvailabilityPatch(prev, patch) : prev));
    },
    onLayoutUpdated: () => {
      void loadLayout();
    },
    onCheckInUpdated: () => {
      void onRefreshData();
    },
    onPollRefresh: () => {
      void loadLayout();
    },
  });

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([loadLayout(), onRefreshData()]);
      hapticRefreshDone();
    } finally {
      setRefreshing(false);
    }
  };

  const summary = useMemo(() => (layout ? summarizeVenueLayout(layout) : null), [layout]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    guests.forEach((g) => {
      if (g.tierName) set.add(g.tierName);
    });
    layout?.items.forEach((it) => {
      if (it.bookable && it.ticketCategoryName) set.add(it.ticketCategoryName);
    });
    return Array.from(set);
  }, [guests, layout]);

  const sections = useMemo(() => {
    const set = new Set<string>();
    guests.forEach((g) => {
      if (g.sectionName) set.add(g.sectionName);
    });
    layout?.items.forEach((it) => {
      if (it.bookable && it.sectionName) set.add(it.sectionName);
    });
    return Array.from(set);
  }, [guests, layout]);

  const filteredGuests = useMemo(() => {
    return guests.filter((g) => {
      if (categoryFilter !== "all" && g.tierName !== categoryFilter) return false;
      if (sectionFilter !== "all" && (g.sectionName || "Main Floor") !== sectionFilter) {
        return false;
      }
      if (bookingFilter === "checked_in" && !g.checkedInAt) return false;
      if (
        bookingFilter !== "all" &&
        bookingFilter !== "checked_in" &&
        g.status !== bookingFilter
      ) {
        return false;
      }
      const pStatus =
        g.paymentStatus ??
        (g.status === "cancelled"
          ? "cancelled"
          : g.status === "pending"
            ? "pending"
            : g.paymentMethod === "free" || g.totalPrice <= 0
              ? "free"
              : "paid");
      if (paymentFilter !== "all" && pStatus !== paymentFilter) return false;
      return true;
    });
  }, [guests, categoryFilter, sectionFilter, bookingFilter, paymentFilter]);

  // Real-time KPI aggregations combining live VenueLayout + Guest/Order records
  const kpis = useMemo(() => {
    const currency = guests[0]?.currency || layout?.items.find((i) => i.currency)?.currency || "RWF";
    let confirmedSeats = 0;
    let pendingPayments = 0;
    let cancelledBookings = 0;
    let refundedBookings = 0;
    let checkedIn = 0;
    let totalRevenue = 0;

    const revByCategory = new Map<string, { name: string; revenue: number; count: number }>();
    const salesBySection = new Map<
      string,
      { name: string; sold: number; capacity: number; revenue: number }
    >();

    // Seed sections from layout so even 0-sale sections display accurately
    if (summary) {
      Object.values(summary.bySection).forEach((sec) => {
        salesBySection.set(sec.sectionName, {
          name: sec.sectionName,
          sold: sec.soldSeats,
          capacity: sec.totalSeats,
          revenue: 0,
        });
      });
    }

    for (const g of filteredGuests) {
      const qty = Math.max(1, g.quantity || 1);
      if (g.paymentStatus === "refunded") {
        refundedBookings += qty;
      } else if (g.status === "cancelled") {
        cancelledBookings += qty;
      } else if (g.status === "pending" || g.paymentStatus === "pending") {
        pendingPayments += qty;
      } else {
        confirmedSeats += qty;
        totalRevenue += Math.max(0, g.totalPrice || 0);
        if (g.checkedInAt) checkedIn += qty;

        const catName = g.tierName || "General";
        const cat = revByCategory.get(catName) ?? { name: catName, revenue: 0, count: 0 };
        cat.revenue += Math.max(0, g.totalPrice || 0);
        cat.count += qty;
        revByCategory.set(catName, cat);

        const secName = g.sectionName || "Main Floor";
        const sec = salesBySection.get(secName) ?? {
          name: secName,
          sold: 0,
          capacity: 0,
          revenue: 0,
        };
        sec.revenue += Math.max(0, g.totalPrice || 0);
        if (sec.capacity === 0) sec.sold += qty;
        salesBySection.set(secName, sec);
      }
    }

    const totalCapacity = summary?.totalSeats ?? 0;
    const availableSeats = summary?.availableSeats ?? Math.max(0, totalCapacity - confirmedSeats);
    const soldTablesCount =
      layout?.items.filter(
        (i) => i.bookable && i.bookMode === "table" && (i.soldSeats || 0) > 0,
      ).length ?? 0;

    return {
      currency,
      totalCapacity,
      availableSeats,
      soldSeats: Math.max(confirmedSeats, summary?.soldSeats ?? 0),
      soldTablesCount,
      pendingPayments: Math.max(pendingPayments, summary?.pendingPaymentSeats ?? 0),
      cancelledBookings: Math.max(cancelledBookings, summary?.cancelledSeats ?? 0),
      refundedBookings: Math.max(refundedBookings, summary?.refundedSeats ?? 0),
      checkedIn,
      totalRevenue,
      revByCategory: Array.from(revByCategory.values()).sort((a, b) => b.revenue - a.revenue),
      salesBySection: Array.from(salesBySection.values()).sort((a, b) => b.revenue - a.revenue),
    };
  }, [filteredGuests, guests, layout, summary]);

  const selectedItem: VenueItem | null = useMemo(
    () => (selectedItemId && layout ? layout.items.find((i) => i.id === selectedItemId) ?? null : null),
    [selectedItemId, layout],
  );

  const bookingsForSelectedItem = useMemo(() => {
    if (!selectedItem) return [];
    return guests.filter(
      (g) =>
        g.tableId === selectedItem.id ||
        (g.tableLabel &&
          g.tableLabel.trim().toLowerCase() === selectedItem.label.trim().toLowerCase()),
    );
  }, [selectedItem, guests]);

  const handleToggleBlockItem = async (item: VenueItem) => {
    if (!layout || busyAction) return;
    setBusyAction(true);
    hapticLight();
    try {
      const currentlyBlocked = item.availabilityStatus === "blocked";
      const nextLayout: VenueLayout = {
        ...layout,
        items: layout.items.map((it) =>
          it.id === item.id
            ? {
                ...it,
                availabilityStatus: currentlyBlocked ? "available" : "blocked",
                blockedSeats: currentlyBlocked ? 0 : it.seats,
              }
            : it,
        ),
        updatedAt: new Date().toISOString(),
      };
      const saved = await saveEventVenueLayout(nextLayout);
      setLayout(saved);
      hapticRefreshDone();
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleCheckIn = async (guest: EventGuestRecord) => {
    if (busyAction) return;
    setBusyAction(true);
    hapticTick();
    try {
      await toggleGuestCheckIn(guest.bookingId, undefined, !guest.checkedInAt);
      await onRefreshData();
    } finally {
      setBusyAction(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.loadingWrap}>
        <ActivityIndicator color="#F5B82E" />
        <Text style={styles.loadingText}>Loading live venue dashboard...</Text>
      </View>
    );
  }

  const maxCatRev = Math.max(1, ...kpis.revByCategory.map((c) => c.revenue));

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void handleRefresh()}
          tintColor="#F5B82E"
        />
      }
    >
      {/* Live Status Bar + Open Designer CTA */}
      <View style={styles.topRow}>
        <View style={styles.livePill}>
          <View
            style={[
              styles.liveDot,
              { backgroundColor: liveConnected ? "#22C55E" : "#F5B82E" },
            ]}
          />
          <Text style={styles.liveText}>
            {liveConnected ? "Real-time Socket.IO active" : "Live sync active"}
          </Text>
        </View>

        <Pressable
          onPress={() =>
            router.push({
              pathname: "/business/venue-builder",
              params: { eventId },
            } as any)
          }
          style={({ pressed }) => [styles.editVenueBtn, pressed && { opacity: 0.84 }]}
        >
          <Ionicons name="create-outline" size={14} color="#141108" />
          <Text style={styles.editVenueBtnText}>
            {layout ? "Edit Venue" : "Design Venue"}
          </Text>
        </Pressable>
      </View>

      {/* Core KPI Grid */}
      <View style={styles.kpiGrid}>
        <KpiCard label="Capacity" value={kpis.totalCapacity.toLocaleString()} accent="#E2E8F0" />
        <KpiCard label="Available" value={kpis.availableSeats.toLocaleString()} accent="#22C55E" />
        <KpiCard
          label="Sold"
          value={`${kpis.soldSeats}${kpis.soldTablesCount > 0 ? ` (${kpis.soldTablesCount}t)` : ""}`}
          accent="#F5B82E"
        />
        <KpiCard label="Pending Pay" value={String(kpis.pendingPayments)} accent="#FB923C" />
        <KpiCard label="Checked In" value={String(kpis.checkedIn)} accent="#38BDF8" />
        <KpiCard label="Cancelled" value={String(kpis.cancelledBookings)} accent="#F87171" />
        <KpiCard label="Refunded" value={String(kpis.refundedBookings)} accent="#C084FC" />
        <KpiCard
          label="Revenue"
          value={`${kpis.currency} ${kpis.totalRevenue.toLocaleString()}`}
          accent="#22C55E"
          wide
        />
      </View>

      {/* Filters */}
      <View style={styles.filterCard}>
        <Text style={styles.cardEyebrow}>FILTERS</Text>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {(["all", "confirmed", "pending", "checked_in", "cancelled"] as BookingStatusFilter[]).map(
            (st) => (
              <FilterChip
                key={st}
                label={st === "all" ? "All Bookings" : st.replace("_", " ")}
                active={bookingFilter === st}
                onPress={() => setBookingFilter(st)}
              />
            ),
          )}
        </ScrollView>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {(["all", "paid", "pending", "free", "refunded", "cancelled"] as PaymentStatusFilter[]).map(
            (ps) => (
              <FilterChip
                key={ps}
                label={ps === "all" ? "All Payments" : `Pay: ${ps}`}
                active={paymentFilter === ps}
                onPress={() => setPaymentFilter(ps)}
              />
            ),
          )}
        </ScrollView>

        {categories.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            <FilterChip
              label="All Categories"
              active={categoryFilter === "all"}
              onPress={() => setCategoryFilter("all")}
            />
            {categories.map((c) => (
              <FilterChip
                key={c}
                label={c}
                active={categoryFilter === c}
                onPress={() => setCategoryFilter(c)}
              />
            ))}
          </ScrollView>
        ) : null}

        {sections.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            <FilterChip
              label="All Sections"
              active={sectionFilter === "all"}
              onPress={() => setSectionFilter("all")}
            />
            {sections.map((s) => (
              <FilterChip
                key={s}
                label={`Sec: ${s}`}
                active={sectionFilter === s}
                onPress={() => setSectionFilter(s)}
              />
            ))}
          </ScrollView>
        ) : null}
      </View>

      {/* Live Interactive Floor Plan + Organiser Booking Inspector */}
      {layout ? (
        <View style={styles.sectionCard}>
          <View style={styles.sectionCardHeader}>
            <View>
              <Text style={styles.cardEyebrow}>LIVE FLOOR PLAN</Text>
              <Text style={styles.cardTitle}>{layout.name}</Text>
            </View>
            <Text style={styles.hintText}>Tap any table to inspect bookings</Text>
          </View>

          <VenueMapCanvas
            layout={layout}
            mode="edit"
            selectedId={selectedItemId}
            onSelectItem={(item) => setSelectedItemId(item.id)}
            height={300}
            showLegend={false}
          />

          <VenueStatusLegend variant="organiser" />

          {/* Booking Inspector Sheet for Selected Table / Seat */}
          {selectedItem ? (
            <View style={styles.inspectorBox}>
              <View style={styles.inspectorHeader}>
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={styles.inspectorTitleRow}>
                    <Text style={styles.inspectorTitle}>{selectedItem.label}</Text>
                    {selectedItem.sectionName ? (
                      <Text style={styles.inspectorTag}>{selectedItem.sectionName}</Text>
                    ) : null}
                    {(() => {
                      const st = resolveItemAvailabilityStatus(selectedItem);
                      const spec = SEAT_STATUS_SPECS[st];
                      return (
                        <View
                          style={[
                            styles.statusPill,
                            { backgroundColor: spec.color, borderColor: spec.stroke },
                          ]}
                        >
                          <Text style={[styles.statusPillText, { color: spec.stroke }]}>
                            {spec.symbol} {spec.label}
                          </Text>
                        </View>
                      );
                    })()}
                  </View>
                  <Text style={styles.inspectorSub}>
                    {availableSeatsForItem(selectedItem)} available / {selectedItem.seats} capacity ·{" "}
                    {selectedItem.currency} {selectedItem.price.toLocaleString()} (
                    {selectedItem.bookMode})
                  </Text>
                </View>

                {selectedItem.bookable ? (
                  <Pressable
                    onPress={() => void handleToggleBlockItem(selectedItem)}
                    disabled={busyAction}
                    style={[
                      styles.blockBtn,
                      selectedItem.availabilityStatus === "blocked" && styles.unblockBtn,
                    ]}
                  >
                    <Ionicons
                      name={
                        selectedItem.availabilityStatus === "blocked"
                          ? "lock-open-outline"
                          : "ban-outline"
                      }
                      size={13}
                      color={selectedItem.availabilityStatus === "blocked" ? "#DCFCE7" : "#FCA5A5"}
                    />
                    <Text
                      style={[
                        styles.blockBtnText,
                        selectedItem.availabilityStatus === "blocked" && { color: "#DCFCE7" },
                      ]}
                    >
                      {selectedItem.availabilityStatus === "blocked" ? "Unblock" : "Block"}
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              {canViewCustomerDetails ? (
                bookingsForSelectedItem.length > 0 ? (
                  <View style={styles.bookingList}>
                    {bookingsForSelectedItem.map((guest) => (
                      <View key={guest.bookingId} style={styles.bookingRow}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={styles.guestName}>
                            {guest.attendeeName}
                            {guest.seatLabel ? ` · Seat ${guest.seatLabel}` : ""}
                          </Text>
                          <Text style={styles.guestMeta}>
                            {guest.tierName} · Ref {guest.ticketCode} ·{" "}
                            {guest.paymentStatus ?? guest.status}
                          </Text>
                          {guest.attendeeEmail || guest.attendeePhone ? (
                            <Text style={styles.guestContact}>
                              {[guest.attendeeEmail, guest.attendeePhone].filter(Boolean).join(" · ")}
                            </Text>
                          ) : null}
                        </View>
                        <Pressable
                          onPress={() => void handleToggleCheckIn(guest)}
                          disabled={busyAction}
                          style={[
                            styles.checkInBtn,
                            guest.checkedInAt && styles.checkedInBtn,
                          ]}
                        >
                          <Ionicons
                            name={guest.checkedInAt ? "checkmark-circle" : "scan-outline"}
                            size={14}
                            color={guest.checkedInAt ? "#141108" : "#F5B82E"}
                          />
                          <Text
                            style={[
                              styles.checkInBtnText,
                              guest.checkedInAt && { color: "#141108" },
                            ]}
                          >
                            {guest.checkedInAt ? "Checked in" : "Check in"}
                          </Text>
                        </Pressable>
                      </View>
                    ))}
                  </View>
                ) : (
                  <Text style={styles.emptyInspectorMsg}>
                    No customer bookings assigned to {selectedItem.label} yet.
                  </Text>
                )
              ) : (
                <Text style={styles.emptyInspectorMsg}>
                  Customer personal details require organizer permissions.
                </Text>
              )}
            </View>
          ) : null}
        </View>
      ) : (
        <View style={styles.emptyVenueCard}>
          <Ionicons name="cube-outline" size={26} color="#F5B82E" />
          <Text style={styles.cardTitle}>No 2D/3D venue layout attached</Text>
          <Text style={styles.emptyInspectorMsg}>
            Design a custom venue or import a saved template to monitor live table & seat occupancy.
          </Text>
        </View>
      )}

      {/* Revenue by Ticket Category */}
      <View style={styles.sectionCard}>
        <Text style={styles.cardEyebrow}>REVENUE BY TICKET CATEGORY</Text>
        {kpis.revByCategory.length === 0 ? (
          <Text style={styles.emptyInspectorMsg}>No paid category sales matching current filters.</Text>
        ) : (
          kpis.revByCategory.map((cat) => {
            const pct = Math.max(6, Math.round((cat.revenue / maxCatRev) * 100));
            return (
              <View key={cat.name} style={styles.barRow}>
                <View style={styles.barHeader}>
                  <Text style={styles.barLabel}>
                    {cat.name} ({cat.count} sold)
                  </Text>
                  <Text style={styles.barValue}>
                    {kpis.currency} {cat.revenue.toLocaleString()}
                  </Text>
                </View>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${pct}%` }]} />
                </View>
              </View>
            );
          })
        )}
      </View>

      {/* Sales by Venue Section */}
      <View style={styles.sectionCard}>
        <Text style={styles.cardEyebrow}>SALES BY VENUE SECTION</Text>
        {kpis.salesBySection.length === 0 ? (
          <Text style={styles.emptyInspectorMsg}>No venue sections configured yet.</Text>
        ) : (
          kpis.salesBySection.map((sec) => {
            const pct =
              sec.capacity > 0 ? Math.min(100, Math.round((sec.sold / sec.capacity) * 100)) : 0;
            return (
              <View key={sec.name} style={styles.barRow}>
                <View style={styles.barHeader}>
                  <Text style={styles.barLabel}>
                    {sec.name} ({sec.sold}/{sec.capacity || sec.sold} · {pct}%)
                  </Text>
                  <Text style={styles.barValue}>
                    {kpis.currency} {sec.revenue.toLocaleString()}
                  </Text>
                </View>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.barFill,
                      { width: `${Math.max(4, pct)}%`, backgroundColor: "#38BDF8" },
                    ]}
                  />
                </View>
              </View>
            );
          })
        )}
      </View>
    </ScrollView>
  );
}

function KpiCard({
  label,
  value,
  accent,
  wide = false,
}: {
  label: string;
  value: string;
  accent: string;
  wide?: boolean;
}) {
  return (
    <View style={[styles.kpiCard, wide && styles.kpiCardWide]}>
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text style={[styles.kpiValue, { color: accent }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function FilterChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={() => {
        hapticTick();
        onPress();
      }}
      style={[styles.filterChip, active && styles.filterChipActive]}
    >
      <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  loadingWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 32,
  },
  loadingText: {
    color: "rgba(255,255,255,0.62)",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  content: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 42,
    gap: 12,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: 999,
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  liveText: {
    color: "rgba(255,255,255,0.78)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  editVenueBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
  editVenueBtnText: {
    color: "#141108",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  kpiGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  kpiCard: {
    width: "31%",
    flexGrow: 1,
    borderRadius: 14,
    padding: 10,
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.09)",
    gap: 3,
  },
  kpiCardWide: {
    width: "64%",
  },
  kpiLabel: {
    color: "rgba(255,255,255,0.52)",
    fontSize: 10.5,
    fontFamily: "Inter_600SemiBold",
  },
  kpiValue: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  filterCard: {
    borderRadius: 16,
    padding: 12,
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.09)",
    gap: 8,
  },
  cardEyebrow: {
    color: "#F5B82E",
    fontSize: 10,
    letterSpacing: 0.9,
    fontFamily: "Inter_700Bold",
  },
  cardTitle: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  hintText: {
    color: "rgba(255,255,255,0.48)",
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  chipRow: {
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 10,
    height: 28,
    borderRadius: 999,
    backgroundColor: "#0E0E12",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    alignItems: "center",
    justifyContent: "center",
  },
  filterChipActive: {
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    borderColor: "#F5B82E",
  },
  filterChipText: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    textTransform: "capitalize",
  },
  filterChipTextActive: {
    color: "#F5B82E",
  },
  sectionCard: {
    borderRadius: 18,
    padding: 14,
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.09)",
    gap: 12,
  },
  sectionCardHeader: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 8,
  },
  emptyVenueCard: {
    borderRadius: 18,
    padding: 20,
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.09)",
    alignItems: "center",
    gap: 6,
  },
  inspectorBox: {
    borderRadius: 14,
    padding: 12,
    backgroundColor: "#0E0E12",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.28)",
    gap: 10,
  },
  inspectorHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  inspectorTitleRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  inspectorTitle: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  inspectorTag: {
    color: "#94A3B8",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  inspectorSub: {
    color: "rgba(255,255,255,0.6)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  statusPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusPillText: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  blockBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: 999,
    backgroundColor: "rgba(239, 68, 68, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(239, 68, 68, 0.4)",
  },
  unblockBtn: {
    backgroundColor: "rgba(34, 197, 94, 0.16)",
    borderColor: "rgba(34, 197, 94, 0.4)",
  },
  blockBtnText: {
    color: "#FCA5A5",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  bookingList: {
    gap: 8,
  },
  bookingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderRadius: 11,
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
  },
  guestName: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  guestMeta: {
    color: "rgba(255,255,255,0.62)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  guestContact: {
    color: "#94A3B8",
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  checkInBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: 999,
    backgroundColor: "rgba(245, 184, 46, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.45)",
  },
  checkedInBtn: {
    backgroundColor: "#22C55E",
    borderColor: "#22C55E",
  },
  checkInBtnText: {
    color: "#F5B82E",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  emptyInspectorMsg: {
    color: "rgba(255,255,255,0.52)",
    fontSize: 12,
    lineHeight: 17,
    fontFamily: "Inter_400Regular",
  },
  barRow: {
    gap: 5,
  },
  barHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  barLabel: {
    color: "#E2E8F0",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    flex: 1,
  },
  barValue: {
    color: "#F5B82E",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  barTrack: {
    height: 7,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.08)",
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
});
