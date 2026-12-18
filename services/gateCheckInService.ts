import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

import { API_BASE, ApiError, api, getToken } from "@/utils/apiClient";

export type EventGateStatus = "open" | "paused" | "closed";
export type GateScanMode = "check_in" | "check_out";

export interface EventGateRecord {
  id: string;
  eventId: string;
  name: string;
  code: string;
  zoneLabel?: string;
  allowedTierIds: string[];
  allowReentry: boolean;
  status: EventGateStatus;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface EventGateInviteRecord {
  id: string;
  eventId: string;
  gateId?: string;
  allowedGateIds: string[];
  label: string;
  inviteCode: string;
  qrPayload: string;
  maxDevices: number;
  claimedCount: number;
  expiresAt: string;
  revokedAt?: string;
  createdAt: string;
}

export interface GateScannerSessionRecord {
  id: string;
  eventId: string;
  inviteId: string;
  gateId?: string;
  staffName: string;
  deviceLabel?: string;
  userId?: string;
  scansCount: number;
  lastSeenAt?: string;
  expiresAt: string;
  revokedAt?: string;
  createdAt: string;
}

export interface SuggestedGateRecord {
  id: string;
  name: string;
  code: string;
  zoneLabel?: string;
}

export interface GateCheckInAlertRecord {
  id: string;
  eventId: string;
  passId?: string;
  gateId?: string;
  staffName?: string;
  action: string;
  ticketCode?: string;
  syncedFromOffline: boolean;
  scannedAt: string;
}

export interface GateTelemetryItemRecord {
  gate: EventGateRecord;
  checkedInCount: number;
  checkedOutCount: number;
  currentlyInsideCount: number;
  duplicateAttempts: number;
  wrongGateAttempts: number;
  activeStaffCount: number;
  lastScanAt?: string;
}

export interface EventGateTelemetryRecord {
  eventId: string;
  totalIssued: number;
  totalCheckedIn: number;
  totalCurrentlyInside: number;
  totalDuplicateAttempts: number;
  totalWrongGateAttempts: number;
  activeStaffCount: number;
  gates: GateTelemetryItemRecord[];
  recentAlerts: GateCheckInAlertRecord[];
}

export interface SavedScannerSession {
  scannerToken: string;
  session: GateScannerSessionRecord;
  invite: EventGateInviteRecord;
  event: {
    eventId: string;
    title: string;
    startDate: string;
    time: string;
    location: string;
    coverImage?: string;
  };
  allowedGates: EventGateRecord[];
  activeGate: EventGateRecord | null;
  publicKey: {
    algorithm: string;
    keyVersion: number;
    publicKeySpkiBase64: string;
  };
}

export interface GateScannedPassSummary {
  id: string;
  eventId: string;
  ticketCode: string;
  tierId?: string;
  tierName: string;
  sectionName?: string;
  tableLabel?: string;
  rowLabel?: string;
  seatLabel?: string;
  paymentStatus?: string;
  bookingRef?: string;
  attendeeName: string;
  attendeeEmail?: string;
  status: string;
  checkedInAt?: string;
}

export interface GateScanResult {
  outcome:
    | "checked_in"
    | "checked_out"
    | "already_checked_in"
    | "not_checked_in"
    | "wrong_gate"
    | "gate_paused"
    | "cancelled"
    | "wrong_event"
    | "invalid_signature"
    | "expired"
    | "not_found";
  isReentry: boolean;
  deduped: boolean;
  offlineQueued?: boolean;
  pass?: GateScannedPassSummary;
  gate?: EventGateRecord;
  previousGateName?: string;
  suggestedGates: SuggestedGateRecord[];
  scannedEventId?: string;
  ticketCode?: string;
}

export interface OfflineQueuedScan {
  clientScanId: string;
  eventId: string;
  rawQrOrCode: string;
  ticketCode?: string;
  gateId?: string;
  mode: GateScanMode;
  scannedAt: string;
}

const SCANNER_SESSION_KEY = "@eventis_door_scanner_session_v1";
const OFFLINE_QUEUE_KEY = "@eventis_door_scanner_offline_queue_v1";
const SCAN_REQUEST_TIMEOUT_MS = 4_500;

// ---------------------------------------------------------------------------
// Wire Mappers
// ---------------------------------------------------------------------------

interface WireGate {
  id: string;
  event_id: string;
  name: string;
  code: string;
  zone_label?: string | null;
  allowed_tier_ids?: string[];
  allow_reentry?: boolean;
  status: string;
  position: number;
  created_at: string;
  updated_at: string;
}

interface WireInvite {
  id: string;
  event_id: string;
  gate_id?: string | null;
  allowed_gate_ids?: string[];
  label: string;
  invite_code: string;
  qr_payload: string;
  max_devices: number;
  claimed_count: number;
  expires_at: string;
  revoked_at?: string | null;
  created_at: string;
}

interface WireSession {
  id: string;
  event_id: string;
  invite_id: string;
  gate_id?: string | null;
  staff_name: string;
  device_label?: string | null;
  user_id?: string | null;
  scans_count: number;
  last_seen_at?: string | null;
  expires_at: string;
  revoked_at?: string | null;
  created_at: string;
}

interface WireScanResponse {
  outcome: string;
  is_reentry?: boolean;
  deduped?: boolean;
  pass?: {
    id: string;
    event_id: string;
    ticket_code: string;
    tier_id?: string | null;
    tier_name: string;
    section_name?: string | null;
    table_label?: string | null;
    row_label?: string | null;
    seat_label?: string | null;
    payment_status?: string | null;
    booking_ref?: string | null;
    attendee_name: string;
    attendee_email?: string | null;
    status: string;
    checked_in_at?: string | null;
  } | null;
  gate?: WireGate | null;
  previous_gate_name?: string | null;
  suggested_gates?: Array<{
    id: string;
    name: string;
    code: string;
    zone_label?: string | null;
  }>;
  scanned_event_id?: string | null;
  ticket_code?: string | null;
}

function mapGate(w: WireGate): EventGateRecord {
  const status = w.status.toLowerCase();
  return {
    id: w.id,
    eventId: w.event_id,
    name: w.name,
    code: w.code,
    zoneLabel: w.zone_label ?? undefined,
    allowedTierIds: w.allowed_tier_ids ?? [],
    allowReentry: Boolean(w.allow_reentry),
    status: status === "paused" ? "paused" : status === "closed" ? "closed" : "open",
    position: w.position ?? 0,
    createdAt: w.created_at,
    updatedAt: w.updated_at,
  };
}

function mapInvite(w: WireInvite): EventGateInviteRecord {
  return {
    id: w.id,
    eventId: w.event_id,
    gateId: w.gate_id ?? undefined,
    allowedGateIds: w.allowed_gate_ids ?? [],
    label: w.label,
    inviteCode: w.invite_code,
    qrPayload: w.qr_payload,
    maxDevices: w.max_devices,
    claimedCount: w.claimed_count,
    expiresAt: w.expires_at,
    revokedAt: w.revoked_at ?? undefined,
    createdAt: w.created_at,
  };
}

function mapSession(w: WireSession): GateScannerSessionRecord {
  return {
    id: w.id,
    eventId: w.event_id,
    inviteId: w.invite_id,
    gateId: w.gate_id ?? undefined,
    staffName: w.staff_name,
    deviceLabel: w.device_label ?? undefined,
    userId: w.user_id ?? undefined,
    scansCount: w.scans_count ?? 0,
    lastSeenAt: w.last_seen_at ?? undefined,
    expiresAt: w.expires_at,
    revokedAt: w.revoked_at ?? undefined,
    createdAt: w.created_at,
  };
}

function mapScanResponse(w: WireScanResponse): GateScanResult {
  const outcome = w.outcome as GateScanResult["outcome"];
  return {
    outcome,
    isReentry: Boolean(w.is_reentry),
    deduped: Boolean(w.deduped),
    pass: w.pass
      ? {
          id: w.pass.id,
          eventId: w.pass.event_id,
          ticketCode: w.pass.ticket_code,
          tierId: w.pass.tier_id ?? undefined,
          tierName: w.pass.tier_name,
          sectionName: w.pass.section_name ?? undefined,
          tableLabel: w.pass.table_label ?? undefined,
          rowLabel: w.pass.row_label ?? undefined,
          seatLabel: w.pass.seat_label ?? undefined,
          paymentStatus: w.pass.payment_status ?? undefined,
          bookingRef: w.pass.booking_ref ?? undefined,
          attendeeName: w.pass.attendee_name,
          attendeeEmail: w.pass.attendee_email ?? undefined,
          status: w.pass.status,
          checkedInAt: w.pass.checked_in_at ?? undefined,
        }
      : undefined,
    gate: w.gate ? mapGate(w.gate) : undefined,
    previousGateName: w.previous_gate_name ?? undefined,
    suggestedGates: (w.suggested_gates ?? []).map((g) => ({
      id: g.id,
      name: g.name,
      code: g.code,
      zoneLabel: g.zone_label ?? undefined,
    })),
    scannedEventId: w.scanned_event_id ?? undefined,
    ticketCode: w.ticket_code ?? undefined,
  };
}

// ---------------------------------------------------------------------------
// Invite Code Parsing & Offline Helpers
// ---------------------------------------------------------------------------

export function normalizeGateInviteInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let candidate = trimmed;
  if (candidate.toLowerCase().startsWith("eventis:gate-invite:v1:")) {
    candidate = candidate.slice("eventis:gate-invite:v1:".length);
  } else if (candidate.includes("/scanner/")) {
    candidate = candidate.split("/scanner/")[1]?.split(/[?#]/)[0] ?? "";
  }
  const stripped = candidate.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (stripped.length !== 8) return null;
  return `${stripped.slice(0, 4)}-${stripped.slice(4)}`;
}

export function createClientScanId(): string {
  return `scan_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function decodeBase64UrlToString(b64url: string): string | null {
  try {
    const padded = b64url.replace(/-/g, "+").replace(/_/g, "/");
    const padLen = (4 - (padded.length % 4)) % 4;
    const base64 = padded + "=".repeat(padLen);
    if (typeof globalThis.atob === "function") {
      return globalThis.atob(base64);
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Inspects a QR string locally when offline so we can catch wrong-event passes,
 * expired signed tokens, and same-device duplicate scans immediately at the door.
 */
export function inspectTicketPayloadLocally(raw: string): {
  validFormat: boolean;
  eventId?: string;
  ticketCode?: string;
  expired?: boolean;
} {
  const cleaned = raw.trim();
  if (!cleaned) return { validFormat: false };

  if (cleaned.startsWith("ev1.")) {
    const body = cleaned.slice(4);
    const dot = body.indexOf(".");
    if (dot <= 0) return { validFormat: false };
    const payloadStr = decodeBase64UrlToString(body.slice(0, dot));
    if (!payloadStr) return { validFormat: false };
    try {
      const parsed = JSON.parse(payloadStr) as {
        e?: string;
        c?: string;
        x?: number;
      };
      if (!parsed.e || !parsed.c) return { validFormat: false };
      const nowUnix = Math.floor(Date.now() / 1000);
      const expired = typeof parsed.x === "number" && parsed.x > 0 && nowUnix > parsed.x;
      return {
        validFormat: true,
        eventId: parsed.e,
        ticketCode: parsed.c.toUpperCase(),
        expired,
      };
    } catch {
      return { validFormat: false };
    }
  }

  if (cleaned.startsWith("eventis:ticket:v1:")) {
    const rest = cleaned.slice("eventis:ticket:v1:".length);
    const lastColon = rest.lastIndexOf(":");
    if (lastColon <= 0) return { validFormat: false };
    return {
      validFormat: true,
      eventId: rest.slice(0, lastColon).trim(),
      ticketCode: rest.slice(lastColon + 1).trim().toUpperCase(),
    };
  }

  const upper = cleaned.toUpperCase();
  if (/^EVT-[A-Z0-9-]{4,}$/.test(upper)) {
    return { validFormat: true, ticketCode: upper };
  }

  return { validFormat: false };
}

// ---------------------------------------------------------------------------
// Organiser Multi-Gate Management API
// ---------------------------------------------------------------------------

export async function listEventGates(eventId: string): Promise<EventGateRecord[]> {
  const res = await api.get<{ gates?: WireGate[] }>(
    `/api/v1/events/${encodeURIComponent(eventId)}/gates`,
  );
  return (res.gates ?? []).map(mapGate);
}

export async function createEventGate(
  eventId: string,
  input: {
    name: string;
    code?: string;
    zoneLabel?: string;
    allowedTierIds?: string[];
    allowReentry?: boolean;
  },
): Promise<EventGateRecord> {
  const res = await api.post<{ gate: WireGate }>(
    `/api/v1/events/${encodeURIComponent(eventId)}/gates`,
    {
      name: input.name,
      ...(input.code ? { code: input.code } : {}),
      zone_label: input.zoneLabel ?? null,
      allowed_tier_ids: input.allowedTierIds ?? [],
      allow_reentry: Boolean(input.allowReentry),
    },
  );
  return mapGate(res.gate);
}

export async function bulkCreateEventGates(
  eventId: string,
  input: {
    prefix: string;
    startNumber: number;
    count: number;
    zoneLabel?: string;
    allowedTierIds?: string[];
    allowReentry?: boolean;
  },
): Promise<EventGateRecord[]> {
  const res = await api.post<{ gates?: WireGate[] }>(
    `/api/v1/events/${encodeURIComponent(eventId)}/gates/bulk`,
    {
      prefix: input.prefix,
      start_number: input.startNumber,
      count: input.count,
      zone_label: input.zoneLabel ?? null,
      allowed_tier_ids: input.allowedTierIds ?? [],
      allow_reentry: Boolean(input.allowReentry),
    },
  );
  return (res.gates ?? []).map(mapGate);
}

export async function updateEventGate(
  eventId: string,
  gateId: string,
  patch: {
    name?: string;
    zoneLabel?: string | null;
    allowedTierIds?: string[];
    allowReentry?: boolean;
    status?: EventGateStatus;
  },
): Promise<EventGateRecord> {
  const res = await api.patch<{ gate: WireGate }>(
    `/api/v1/events/${encodeURIComponent(eventId)}/gates/${encodeURIComponent(gateId)}`,
    {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.zoneLabel !== undefined ? { zone_label: patch.zoneLabel } : {}),
      ...(patch.allowedTierIds !== undefined
        ? { allowed_tier_ids: patch.allowedTierIds }
        : {}),
      ...(patch.allowReentry !== undefined
        ? { allow_reentry: patch.allowReentry }
        : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
    },
  );
  return mapGate(res.gate);
}

export async function deleteEventGate(eventId: string, gateId: string): Promise<void> {
  await api.delete(
    `/api/v1/events/${encodeURIComponent(eventId)}/gates/${encodeURIComponent(gateId)}`,
  );
}

export async function listEventGateStaff(eventId: string): Promise<{
  invites: EventGateInviteRecord[];
  sessions: GateScannerSessionRecord[];
  gates: EventGateRecord[];
}> {
  const res = await api.get<{
    invites?: WireInvite[];
    sessions?: WireSession[];
    gates?: WireGate[];
  }>(`/api/v1/events/${encodeURIComponent(eventId)}/gate-staff`);
  return {
    invites: (res.invites ?? []).map(mapInvite),
    sessions: (res.sessions ?? []).map(mapSession),
    gates: (res.gates ?? []).map(mapGate),
  };
}

export async function createEventGateInvite(
  eventId: string,
  input: {
    label: string;
    gateId?: string | null;
    allowedGateIds?: string[];
    maxDevices?: number;
    expiresInHours?: number;
  },
): Promise<EventGateInviteRecord> {
  const res = await api.post<{ invite: WireInvite }>(
    `/api/v1/events/${encodeURIComponent(eventId)}/gate-invites`,
    {
      label: input.label,
      gate_id: input.gateId ?? null,
      allowed_gate_ids: input.allowedGateIds ?? [],
      max_devices: input.maxDevices ?? 50,
      ...(input.expiresInHours ? { expires_in_hours: input.expiresInHours } : {}),
    },
  );
  return mapInvite(res.invite);
}

export async function revokeEventGateInvite(
  eventId: string,
  inviteId: string,
): Promise<EventGateInviteRecord> {
  const res = await api.delete<{ invite: WireInvite }>(
    `/api/v1/events/${encodeURIComponent(eventId)}/gate-invites/${encodeURIComponent(inviteId)}`,
  );
  return mapInvite(res.invite);
}

export async function revokeGateScannerSession(
  eventId: string,
  sessionId: string,
): Promise<GateScannerSessionRecord> {
  const res = await api.delete<{ session: WireSession }>(
    `/api/v1/events/${encodeURIComponent(eventId)}/gate-staff/${encodeURIComponent(sessionId)}`,
  );
  return mapSession(res.session);
}

export async function getEventGateTelemetry(
  eventId: string,
): Promise<EventGateTelemetryRecord> {
  const res = await api.get<{
    telemetry: {
      event_id: string;
      total_issued: number;
      total_checked_in: number;
      total_currently_inside: number;
      total_duplicate_attempts: number;
      total_wrong_gate_attempts: number;
      active_staff_count: number;
      gates: Array<{
        gate: WireGate;
        checked_in_count: number;
        checked_out_count: number;
        currently_inside_count: number;
        duplicate_attempts: number;
        wrong_gate_attempts: number;
        active_staff_count: number;
        last_scan_at?: string | null;
      }>;
      recent_alerts: Array<{
        id: string;
        event_id: string;
        pass_id?: string | null;
        gate_id?: string | null;
        staff_name?: string | null;
        action: string;
        ticket_code?: string | null;
        synced_from_offline: boolean;
        scanned_at: string;
      }>;
    };
  }>(`/api/v1/events/${encodeURIComponent(eventId)}/gates/telemetry`);

  const t = res.telemetry;
  return {
    eventId: t.event_id,
    totalIssued: t.total_issued,
    totalCheckedIn: t.total_checked_in,
    totalCurrentlyInside: t.total_currently_inside,
    totalDuplicateAttempts: t.total_duplicate_attempts,
    totalWrongGateAttempts: t.total_wrong_gate_attempts,
    activeStaffCount: t.active_staff_count,
    gates: (t.gates ?? []).map((item) => ({
      gate: mapGate(item.gate),
      checkedInCount: item.checked_in_count,
      checkedOutCount: item.checked_out_count,
      currentlyInsideCount: item.currently_inside_count,
      duplicateAttempts: item.duplicate_attempts,
      wrongGateAttempts: item.wrong_gate_attempts,
      activeStaffCount: item.active_staff_count,
      lastScanAt: item.last_scan_at ?? undefined,
    })),
    recentAlerts: (t.recent_alerts ?? []).map((a) => ({
      id: a.id,
      eventId: a.event_id,
      passId: a.pass_id ?? undefined,
      gateId: a.gate_id ?? undefined,
      staffName: a.staff_name ?? undefined,
      action: a.action,
      ticketCode: a.ticket_code ?? undefined,
      syncedFromOffline: Boolean(a.synced_from_offline),
      scannedAt: a.scanned_at,
    })),
  };
}

export async function organiserScanAtGate(
  eventId: string,
  input: {
    rawQrOrCode: string;
    gateId?: string | null;
    mode?: GateScanMode;
    clientScanId?: string;
  },
): Promise<GateScanResult> {
  const res = await api.post<WireScanResponse>(
    `/api/v1/events/${encodeURIComponent(eventId)}/gates/scan`,
    {
      qr_payload: input.rawQrOrCode.trim(),
      gate_id: input.gateId ?? null,
      mode: input.mode ?? "check_in",
      client_scan_id: input.clientScanId ?? createClientScanId(),
    },
  );
  return mapScanResponse(res);
}

// ---------------------------------------------------------------------------
// Zero-Friction Door Staff Scanner API (No Login Wall — Uses X-Scanner-Token)
// ---------------------------------------------------------------------------

async function scannerFetch<T>(
  path: string,
  init: {
    method: "GET" | "POST" | "PATCH";
    scannerToken?: string;
    optionalAuthBearer?: string | null;
    body?: unknown;
    timeoutMs?: number;
  },
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    init.timeoutMs ?? SCAN_REQUEST_TIMEOUT_MS,
  );
  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (init.scannerToken) {
      headers["X-Scanner-Token"] = init.scannerToken;
    }
    if (init.optionalAuthBearer) {
      headers.Authorization = `Bearer ${init.optionalAuthBearer}`;
    }

    const response = await fetch(`${API_BASE}${path}`, {
      method: init.method,
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: controller.signal,
    });

    const text = await response.text();
    let parsed: Record<string, unknown> = {};
    if (text) {
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {}
    }

    if (!response.ok) {
      const msg =
        (typeof parsed.message === "string" && parsed.message) ||
        (typeof parsed.error === "object" &&
          parsed.error !== null &&
          typeof (parsed.error as { message?: unknown }).message === "string" &&
          String((parsed.error as { message: string }).message)) ||
        `Request failed (${response.status})`;
      throw new ApiError(response.status, msg);
    }

    return parsed as T;
  } finally {
    clearTimeout(timer);
  }
}

interface WireScannerJoinResponse {
  scanner_token: string;
  session: WireSession;
  invite: WireInvite;
  event: {
    event_id: string;
    title: string;
    start_date: string;
    time: string;
    location: string;
    cover_image?: string | null;
  };
  allowed_gates: WireGate[];
  active_gate: WireGate | null;
  public_key: {
    algorithm: string;
    key_version: number;
    public_key_spki_base64: string;
  };
}

function mapScannerContext(
  scannerToken: string,
  w: Omit<WireScannerJoinResponse, "scanner_token">,
): SavedScannerSession {
  return {
    scannerToken,
    session: mapSession(w.session),
    invite: mapInvite(w.invite),
    event: {
      eventId: w.event.event_id,
      title: w.event.title,
      startDate: w.event.start_date,
      time: w.event.time,
      location: w.event.location,
      coverImage: w.event.cover_image ?? undefined,
    },
    allowedGates: (w.allowed_gates ?? []).map(mapGate),
    activeGate: w.active_gate ? mapGate(w.active_gate) : null,
    publicKey: {
      algorithm: w.public_key.algorithm,
      keyVersion: w.public_key.key_version,
      publicKeySpkiBase64: w.public_key.public_key_spki_base64,
    },
  };
}

export async function getSavedScannerSession(): Promise<SavedScannerSession | null> {
  try {
    const raw = await AsyncStorage.getItem(SCANNER_SESSION_KEY);
    return raw ? (JSON.parse(raw) as SavedScannerSession) : null;
  } catch {
    return null;
  }
}

export async function saveScannerSession(session: SavedScannerSession): Promise<void> {
  try {
    await AsyncStorage.setItem(SCANNER_SESSION_KEY, JSON.stringify(session));
  } catch {}
}

export async function clearSavedScannerSession(): Promise<void> {
  try {
    await AsyncStorage.removeItem(SCANNER_SESSION_KEY);
  } catch {}
}

export async function joinDoorScanner(input: {
  inviteCode: string;
  staffName: string;
  preferredGateId?: string;
}): Promise<SavedScannerSession> {
  const bearer = await getToken().catch(() => null);
  const res = await scannerFetch<WireScannerJoinResponse>(
    "/api/v1/ticketing/scanner/join",
    {
      method: "POST",
      optionalAuthBearer: bearer,
      timeoutMs: 8_000,
      body: {
        invite_code: input.inviteCode.trim(),
        staff_name: input.staffName.trim() || "Door Usher",
        device_label: `${Platform.OS.toUpperCase()} Scanner`,
        ...(input.preferredGateId ? { gate_id: input.preferredGateId } : {}),
      },
    },
  );
  const saved = mapScannerContext(res.scanner_token, res);
  await saveScannerSession(saved);
  return saved;
}

export async function refreshScannerSession(): Promise<SavedScannerSession | null> {
  const existing = await getSavedScannerSession();
  if (!existing) return null;
  const res = await scannerFetch<Omit<WireScannerJoinResponse, "scanner_token">>(
    "/api/v1/ticketing/scanner/session",
    {
      method: "GET",
      scannerToken: existing.scannerToken,
      timeoutMs: 6_000,
    },
  );
  const updated = mapScannerContext(existing.scannerToken, res);
  await saveScannerSession(updated);
  return updated;
}

export async function switchScannerGate(
  gateId: string | null,
): Promise<SavedScannerSession> {
  const existing = await getSavedScannerSession();
  if (!existing) {
    throw new Error("No active door scanner session.");
  }
  const res = await scannerFetch<Omit<WireScannerJoinResponse, "scanner_token">>(
    "/api/v1/ticketing/scanner/gate",
    {
      method: "PATCH",
      scannerToken: existing.scannerToken,
      timeoutMs: 6_000,
      body: { gate_id: gateId },
    },
  );
  const updated = mapScannerContext(existing.scannerToken, res);
  await saveScannerSession(updated);
  return updated;
}

// ---------------------------------------------------------------------------
// Offline Queue & Resilient Door Scanning
// ---------------------------------------------------------------------------

export async function listOfflineQueuedScans(): Promise<OfflineQueuedScan[]> {
  try {
    const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as OfflineQueuedScan[]) : [];
  } catch {
    return [];
  }
}

async function writeOfflineQueuedScans(queue: OfflineQueuedScan[]): Promise<void> {
  try {
    await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  } catch {}
}

export async function scannerScanAtGate(input: {
  session: SavedScannerSession;
  rawQrOrCode: string;
  gateId?: string | null;
  mode?: GateScanMode;
}): Promise<GateScanResult> {
  const clientScanId = createClientScanId();
  const mode = input.mode ?? "check_in";
  const targetGateId = input.gateId ?? input.session.activeGate?.id ?? null;
  const scannedAt = new Date().toISOString();

  try {
    const res = await scannerFetch<WireScanResponse>(
      "/api/v1/ticketing/scanner/scan",
      {
        method: "POST",
        scannerToken: input.session.scannerToken,
        body: {
          qr_payload: input.rawQrOrCode.trim(),
          gate_id: targetGateId,
          mode,
          client_scan_id: clientScanId,
          scanned_at: scannedAt,
        },
      },
    );
    return mapScanResponse(res);
  } catch (err) {
    // Re-throw real auth/revocation errors so the usher immediately knows they were revoked
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      throw err;
    }

    // Network / venue Wi-Fi drop fallback: validate QR payload locally and enqueue for sync
    const local = inspectTicketPayloadLocally(input.rawQrOrCode);
    if (!local.validFormat) {
      return {
        outcome: "not_found",
        isReentry: false,
        deduped: false,
        suggestedGates: [],
      };
    }
    if (local.expired) {
      return {
        outcome: "expired",
        isReentry: false,
        deduped: false,
        suggestedGates: [],
        ticketCode: local.ticketCode,
      };
    }
    if (local.eventId && local.eventId !== input.session.event.eventId) {
      return {
        outcome: "wrong_event",
        isReentry: false,
        deduped: false,
        suggestedGates: [],
        scannedEventId: local.eventId,
        ticketCode: local.ticketCode,
      };
    }

    const queue = await listOfflineQueuedScans();
    const sameDeviceDup = queue.find(
      (item) =>
        item.eventId === input.session.event.eventId &&
        item.mode === mode &&
        ((local.ticketCode && item.ticketCode === local.ticketCode) ||
          item.rawQrOrCode === input.rawQrOrCode.trim()),
    );
    if (sameDeviceDup && mode === "check_in") {
      return {
        outcome: "already_checked_in",
        isReentry: false,
        deduped: false,
        offlineQueued: true,
        suggestedGates: [],
        ticketCode: local.ticketCode,
        previousGateName: input.session.activeGate?.name ?? "This device (Offline)",
      };
    }

    const entry: OfflineQueuedScan = {
      clientScanId,
      eventId: input.session.event.eventId,
      rawQrOrCode: input.rawQrOrCode.trim(),
      ticketCode: local.ticketCode,
      gateId: targetGateId ?? undefined,
      mode,
      scannedAt,
    };
    await writeOfflineQueuedScans([...queue, entry]);

    return {
      outcome: mode === "check_out" ? "checked_out" : "checked_in",
      isReentry: false,
      deduped: false,
      offlineQueued: true,
      gate: input.session.activeGate ?? undefined,
      suggestedGates: [],
      ticketCode: local.ticketCode,
    };
  }
}

export async function syncOfflineGateScans(
  session: SavedScannerSession,
): Promise<{
  synced: number;
  duplicates: number;
  rejected: number;
  remaining: number;
}> {
  const queue = await listOfflineQueuedScans();
  const forEvent = queue.filter((q) => q.eventId === session.event.eventId);
  if (forEvent.length === 0) {
    return { synced: 0, duplicates: 0, rejected: 0, remaining: 0 };
  }

  const res = await scannerFetch<{
    summary: { total: number; synced: number; duplicates: number; rejected: number };
  }>("/api/v1/ticketing/scanner/sync-offline", {
    method: "POST",
    scannerToken: session.scannerToken,
    timeoutMs: 12_000,
    body: {
      scans: forEvent.map((item) => ({
        qr_payload: item.rawQrOrCode,
        gate_id: item.gateId ?? null,
        mode: item.mode,
        client_scan_id: item.clientScanId,
        scanned_at: item.scannedAt,
      })),
    },
  });

  const remaining = queue.filter((q) => q.eventId !== session.event.eventId);
  await writeOfflineQueuedScans(remaining);

  return {
    synced: res.summary?.synced ?? 0,
    duplicates: res.summary?.duplicates ?? 0,
    rejected: res.summary?.rejected ?? 0,
    remaining: remaining.length,
  };
}
