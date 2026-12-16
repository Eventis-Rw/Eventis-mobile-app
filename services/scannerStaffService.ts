import { api } from "@/utils/apiClient";

export type ScannerStaffStatus = "invited" | "active" | "inactive";

export interface ScannerStaffAssignment {
  id: string;
  eventId: string;
  eventTitle: string;
  eventStartDate: string;
  eventTime: string;
  eventLocation: string;
  eventCoverImage?: string;
  gateId?: string;
  isActive: boolean;
}

export interface ScannerStaffMember {
  id: string;
  organiserId: string;
  userId?: string;
  email: string;
  name: string;
  role: "TICKET_SCANNER";
  status: ScannerStaffStatus;
  hasPassword: boolean;
  isExistingEventisUser: boolean;
  inviteExpiresAt?: string;
  lastLoginAt?: string;
  totalScansCount: number;
  assignments: ScannerStaffAssignment[];
  createdAt: string;
  updatedAt: string;
}

export interface OrganiserManagedEventOption {
  eventId: string;
  title: string;
  startDate: string;
  time: string;
  location: string;
  coverImage?: string;
}

export interface CheckInDashboardAttendee {
  passId: string;
  orderId: string;
  orderCode: string;
  attendeeId: string;
  attendeeName: string;
  attendeeEmail?: string;
  ticketCode: string;
  tierName: string;
  tableLabel?: string;
  unitPrice: number;
  currency: string;
  paymentMethod: string;
  paymentStatus: "paid" | "free" | "pending" | "failed" | "refunded" | "cancelled";
  ticketStatus: "valid" | "checked_in" | "cancelled" | "refunded" | "pending_payment";
  checkedIn: boolean;
  checkedInAt?: string;
  checkedInByName?: string;
  checkedInByEmail?: string;
  gateName?: string;
  purchasedAt: string;
}

export interface CheckInStaffPerformance {
  staffId?: string;
  staffName: string;
  staffEmail?: string;
  successfulCheckIns: number;
  rejectedAttempts: number;
  lastScanAt?: string;
}

export interface CheckInActivityEntry {
  id: string;
  eventId: string;
  passId?: string;
  ticketCode?: string;
  attendeeId?: string;
  attendeeName?: string;
  staffId?: string;
  staffUserId?: string;
  staffName: string;
  staffEmail?: string;
  gateName?: string;
  action: string;
  syncedFromOffline: boolean;
  scannedAt: string;
}

export interface OrganiserCheckInDashboardData {
  eventId: string;
  eventTitle: string;
  stats: {
    totalValidSold: number;
    totalCheckedIn: number;
    totalNotCheckedIn: number;
    totalCancelled: number;
    totalRefunded: number;
    checkInPercentage: number;
  };
  attendees: CheckInDashboardAttendee[];
  staffPerformance: CheckInStaffPerformance[];
  activity: CheckInActivityEntry[];
}

interface WireStaff {
  id: string;
  organiser_id: string;
  user_id?: string | null;
  email: string;
  name: string;
  role: "TICKET_SCANNER";
  status: string;
  has_password: boolean;
  is_existing_eventis_user: boolean;
  invite_expires_at?: string | null;
  last_login_at?: string | null;
  total_scans_count: number;
  assignments: Array<{
    id: string;
    event_id: string;
    event_title: string;
    event_start_date: string;
    event_time: string;
    event_location: string;
    event_cover_image?: string | null;
    gate_id?: string | null;
    is_active: boolean;
  }>;
  created_at: string;
  updated_at: string;
}

function mapStaff(w: WireStaff): ScannerStaffMember {
  const s = w.status.toLowerCase();
  return {
    id: w.id,
    organiserId: w.organiser_id,
    userId: w.user_id ?? undefined,
    email: w.email,
    name: w.name,
    role: w.role,
    status: s === "active" ? "active" : s === "inactive" ? "inactive" : "invited",
    hasPassword: Boolean(w.has_password),
    isExistingEventisUser: Boolean(w.is_existing_eventis_user),
    inviteExpiresAt: w.invite_expires_at ?? undefined,
    lastLoginAt: w.last_login_at ?? undefined,
    totalScansCount: w.total_scans_count ?? 0,
    assignments: (w.assignments ?? []).map((a) => ({
      id: a.id,
      eventId: a.event_id,
      eventTitle: a.event_title,
      eventStartDate: a.event_start_date,
      eventTime: a.event_time,
      eventLocation: a.event_location,
      eventCoverImage: a.event_cover_image ?? undefined,
      gateId: a.gate_id ?? undefined,
      isActive: Boolean(a.is_active),
    })),
    createdAt: w.created_at,
    updatedAt: w.updated_at,
  };
}

export async function listOrganiserScannerStaff(): Promise<{
  staff: ScannerStaffMember[];
  events: OrganiserManagedEventOption[];
}> {
  const res = await api.get<{
    staff?: WireStaff[];
    events?: Array<{
      event_id: string;
      title: string;
      start_date: string;
      time: string;
      location: string;
      cover_image?: string | null;
    }>;
  }>("/api/v1/organiser/scanner-staff");

  return {
    staff: (res.staff ?? []).map(mapStaff),
    events: (res.events ?? []).map((e) => ({
      eventId: e.event_id,
      title: e.title,
      startDate: e.start_date,
      time: e.time,
      location: e.location,
      coverImage: e.cover_image ?? undefined,
    })),
  };
}

export async function addOrganiserScannerStaff(input: {
  email: string;
  name?: string;
  eventIds: string[];
}): Promise<{
  staff: ScannerStaffMember;
  inviteUrl?: string;
  loginUrl: string;
}> {
  const res = await api.post<{
    staff: WireStaff;
    invite_url?: string | null;
    login_url: string;
  }>("/api/v1/organiser/scanner-staff", {
    email: input.email.trim().toLowerCase(),
    ...(input.name?.trim() ? { name: input.name.trim() } : {}),
    event_ids: input.eventIds,
  });

  return {
    staff: mapStaff(res.staff),
    inviteUrl: res.invite_url ?? undefined,
    loginUrl: res.login_url,
  };
}

export async function updateOrganiserScannerStaff(
  staffId: string,
  patch: {
    name?: string;
    status?: ScannerStaffStatus;
    eventIds?: string[];
  },
): Promise<ScannerStaffMember> {
  const res = await api.patch<{ staff: WireStaff }>(
    `/api/v1/organiser/scanner-staff/${encodeURIComponent(staffId)}`,
    {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.eventIds !== undefined ? { event_ids: patch.eventIds } : {}),
    },
  );
  return mapStaff(res.staff);
}

export async function resetOrganiserScannerStaffAccess(staffId: string): Promise<{
  staff: ScannerStaffMember;
  inviteUrl?: string;
  loginUrl: string;
}> {
  const res = await api.post<{
    staff: WireStaff;
    invite_url?: string | null;
    login_url: string;
  }>(`/api/v1/organiser/scanner-staff/${encodeURIComponent(staffId)}/reset-access`, {});
  return {
    staff: mapStaff(res.staff),
    inviteUrl: res.invite_url ?? undefined,
    loginUrl: res.login_url,
  };
}

export async function removeOrganiserScannerStaff(staffId: string): Promise<void> {
  await api.delete(`/api/v1/organiser/scanner-staff/${encodeURIComponent(staffId)}`);
}

export async function getOrganiserCheckInDashboard(
  eventId: string,
): Promise<OrganiserCheckInDashboardData> {
  const res = await api.get<{
    dashboard: {
      event_id: string;
      event_title: string;
      stats: {
        total_valid_sold: number;
        total_checked_in: number;
        total_not_checked_in: number;
        total_cancelled: number;
        total_refunded: number;
        check_in_percentage: number;
      };
      attendees: Array<{
        pass_id: string;
        order_id: string;
        order_code: string;
        attendee_id: string;
        attendee_name: string;
        attendee_email?: string | null;
        ticket_code: string;
        tier_name: string;
        table_label?: string | null;
        unit_price_minor: string;
        currency: string;
        payment_method: string;
        payment_status: CheckInDashboardAttendee["paymentStatus"];
        ticket_status: CheckInDashboardAttendee["ticketStatus"];
        checked_in: boolean;
        checked_in_at?: string | null;
        checked_in_by_name?: string | null;
        checked_in_by_email?: string | null;
        gate_name?: string | null;
        purchased_at: string;
      }>;
      staff_performance: Array<{
        staff_id?: string | null;
        staff_name: string;
        staff_email?: string | null;
        successful_check_ins: number;
        rejected_attempts: number;
        last_scan_at?: string | null;
      }>;
      activity: Array<{
        id: string;
        event_id: string;
        pass_id?: string | null;
        ticket_code?: string | null;
        attendee_id?: string | null;
        attendee_name?: string | null;
        staff_id?: string | null;
        staff_user_id?: string | null;
        staff_name: string;
        staff_email?: string | null;
        gate_name?: string | null;
        action: string;
        synced_from_offline: boolean;
        scanned_at: string;
      }>;
    };
  }>(`/api/v1/events/${encodeURIComponent(eventId)}/check-in-dashboard`);

  const d = res.dashboard;
  return {
    eventId: d.event_id,
    eventTitle: d.event_title,
    stats: {
      totalValidSold: d.stats.total_valid_sold,
      totalCheckedIn: d.stats.total_checked_in,
      totalNotCheckedIn: d.stats.total_not_checked_in,
      totalCancelled: d.stats.total_cancelled,
      totalRefunded: d.stats.total_refunded,
      checkInPercentage: d.stats.check_in_percentage,
    },
    attendees: (d.attendees ?? []).map((a) => ({
      passId: a.pass_id,
      orderId: a.order_id,
      orderCode: a.order_code,
      attendeeId: a.attendee_id,
      attendeeName: a.attendee_name,
      attendeeEmail: a.attendee_email ?? undefined,
      ticketCode: a.ticket_code,
      tierName: a.tier_name,
      tableLabel: a.table_label ?? undefined,
      unitPrice: Number(a.unit_price_minor || 0),
      currency: a.currency || "RWF",
      paymentMethod: a.payment_method,
      paymentStatus: a.payment_status,
      ticketStatus: a.ticket_status,
      checkedIn: Boolean(a.checked_in),
      checkedInAt: a.checked_in_at ?? undefined,
      checkedInByName: a.checked_in_by_name ?? undefined,
      checkedInByEmail: a.checked_in_by_email ?? undefined,
      gateName: a.gate_name ?? undefined,
      purchasedAt: a.purchased_at,
    })),
    staffPerformance: (d.staff_performance ?? []).map((s) => ({
      staffId: s.staff_id ?? undefined,
      staffName: s.staff_name,
      staffEmail: s.staff_email ?? undefined,
      successfulCheckIns: s.successful_check_ins,
      rejectedAttempts: s.rejected_attempts,
      lastScanAt: s.last_scan_at ?? undefined,
    })),
    activity: (d.activity ?? []).map((act) => ({
      id: act.id,
      eventId: act.event_id,
      passId: act.pass_id ?? undefined,
      ticketCode: act.ticket_code ?? undefined,
      attendeeId: act.attendee_id ?? undefined,
      attendeeName: act.attendee_name ?? undefined,
      staffId: act.staff_id ?? undefined,
      staffUserId: act.staff_user_id ?? undefined,
      staffName: act.staff_name,
      staffEmail: act.staff_email ?? undefined,
      gateName: act.gate_name ?? undefined,
      action: act.action,
      syncedFromOffline: Boolean(act.synced_from_offline),
      scannedAt: act.scanned_at,
    })),
  };
}
