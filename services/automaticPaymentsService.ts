import { AppState } from "react-native";

import { api } from "@/utils/apiClient";

/**
 * Automatic (Paypack Mobile Money) payments: a member pays directly from the
 * app and the backend confirms the payment itself (status poll / webhook) —
 * no screenshot, no admin review. This is additive to the manual flow in
 * manualPaymentsService.ts; a platform is in exactly one mode at a time,
 * decided server-side (see fetchPaymentMode) and never chosen by the client.
 *
 * BACKEND STATUS: real endpoints on Eventis-api. FindLove uses the
 * pre-existing /api/v1/payments* endpoints (snake_case wire); Organiser
 * reuses the same /api/v1/me/organiser-subscriptions* endpoints the manual
 * flow already posts to (camelCase wire) — the backend decides manual vs
 * automatic from the admin's mode switch, not from anything the client sends.
 */

export type AutomaticPaymentPlatform = "findlove" | "organiser";
export type AutomaticPaymentMode = "manual" | "automatic";
export type AutomaticPaymentStatus = "pending" | "succeeded" | "failed" | "cancelled" | "expired" | "unknown";

/** GET /api/v1/payments/mode?platform=. Which checkout UI to render for this platform right now. */
export async function fetchPaymentMode(platform: AutomaticPaymentPlatform): Promise<AutomaticPaymentMode> {
  const reply = await api.get<{ mode?: string }>(`/api/v1/payments/mode?platform=${encodeURIComponent(platform)}`);
  return reply?.mode === "automatic" ? "automatic" : "manual";
}

/** Folds every wire status (both the payments module's lowercase ones and the
 * organiser module's uppercase PaymentIntent ones) into the five buckets a
 * checkout screen actually needs to render. */
export function toAutomaticPaymentStatus(wireStatus: string | null | undefined): AutomaticPaymentStatus {
  switch ((wireStatus ?? "").toUpperCase()) {
    case "SUCCEEDED":
      return "succeeded";
    case "FAILED":
      return "failed";
    case "CANCELLED":
      return "cancelled";
    case "EXPIRED":
      return "expired";
    case "CREATED":
    case "PROVIDER_REQUESTED":
    case "AWAITING_USER":
    case "RECONCILING":
    case "PENDING":
      return "pending";
    default:
      return "unknown";
  }
}

export function isAutomaticPaymentSettled(status: AutomaticPaymentStatus): boolean {
  return status !== "pending" && status !== "unknown";
}

export function automaticPaymentStatusLabel(status: AutomaticPaymentStatus): string {
  switch (status) {
    case "pending":
      return "Waiting for confirmation";
    case "succeeded":
      return "Payment successful";
    case "failed":
      return "Payment failed";
    case "cancelled":
      return "Payment cancelled";
    case "expired":
      return "Payment expired";
    case "unknown":
      return "Status unknown";
  }
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

// ---------------------------------------------------------------------------
// FindLove — POST /api/v1/payments, GET /api/v1/payments/:id/status
// ---------------------------------------------------------------------------

export interface FindLovePaymentResult {
  paymentId: string;
  status: AutomaticPaymentStatus;
  paymentMethod: "mtn_momo" | "airtel_money";
  amountMinor: string;
  currency: string;
  phoneNumber: string;
  failureReason: string | null;
  message: string | null;
  expiresAt: string;
  paidAt: string | null;
}

function normalizeFindLovePaymentResult(value: unknown): FindLovePaymentResult {
  const row = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    paymentId: asString(row.payment_id),
    status: toAutomaticPaymentStatus(asString(row.payment_status)),
    paymentMethod: row.payment_method === "airtel_money" ? "airtel_money" : "mtn_momo",
    amountMinor: asString(row.amount_minor, "0"),
    currency: asString(row.currency, "RWF"),
    phoneNumber: asString(row.phone_number),
    failureReason: typeof row.failure_reason === "string" ? row.failure_reason : null,
    message: typeof row.message === "string" ? row.message : null,
    expiresAt: asString(row.expires_at),
    paidAt: typeof row.paid_at === "string" ? row.paid_at : null,
  };
}

/** POST /api/v1/payments. idempotencyKey lets a retried tap (e.g. after a timeout) reuse the same payment. */
export async function createFindLovePayment(input: {
  accountType: "private" | "public";
  installmentId: string;
  paymentMethod: "mtn_momo" | "airtel_money";
  phoneNumber: string;
  idempotencyKey?: string;
}): Promise<FindLovePaymentResult> {
  const row = await api.post<unknown>(
    "/api/v1/payments",
    {
      account_type: input.accountType,
      installment_id: input.installmentId,
      payment_method: input.paymentMethod,
      phone_number: input.phoneNumber,
    },
    undefined,
    input.idempotencyKey ? { "idempotency-key": input.idempotencyKey } : undefined,
  );
  return normalizeFindLovePaymentResult(row);
}

export async function fetchFindLovePaymentStatus(paymentId: string): Promise<FindLovePaymentResult> {
  return normalizeFindLovePaymentResult(await api.get<unknown>(`/api/v1/payments/${encodeURIComponent(paymentId)}/status`));
}

/** GET /api/v1/payments/pending. Call this before showing the checkout form so a
 * relaunch or a second visit shows the real status of a payment already in flight
 * instead of silently letting the user start another one. Null = safe to start fresh. */
export async function fetchMyPendingFindLovePayment(): Promise<FindLovePaymentResult | null> {
  const reply = await api.get<{ payment?: unknown }>("/api/v1/payments/pending");
  return reply?.payment ? normalizeFindLovePaymentResult(reply.payment) : null;
}

// ---------------------------------------------------------------------------
// Organiser — POST /api/v1/me/organiser-subscriptions, GET .../payment-status
// ---------------------------------------------------------------------------

export interface OrganiserAutomaticSubscriptionResult {
  subscriptionId: string;
  paymentId: string | null;
  subscriptionStatus: "PENDING" | "ACTIVE" | "CANCELLED";
  status: AutomaticPaymentStatus;
  amountMinor: string;
  currency: string;
  expiresAt: string | null;
}

function normalizeOrganiserSubscriptionResult(value: unknown): OrganiserAutomaticSubscriptionResult {
  const row = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const payment = (row.payment && typeof row.payment === "object" ? row.payment : null) as Record<string, unknown> | null;
  const subscriptionStatus =
    row.status === "ACTIVE" ? "ACTIVE" : row.status === "CANCELLED" ? "CANCELLED" : "PENDING";
  return {
    subscriptionId: asString(row.id),
    paymentId: typeof row.paymentId === "string" ? row.paymentId : payment?.id ? asString(payment.id) : null,
    subscriptionStatus,
    status:
      subscriptionStatus === "ACTIVE"
        ? "succeeded"
        : toAutomaticPaymentStatus(payment ? asString(payment.status) : undefined),
    amountMinor: asString(payment?.amountMinor, "0"),
    currency: asString(payment?.currency, "RWF"),
    expiresAt: typeof row.expiresAt === "string" ? row.expiresAt : null,
  };
}

/** POST /api/v1/me/organiser-subscriptions. Same endpoint the manual flow uses — the
 * backend itself decides manual vs automatic from the admin's mode switch. */
export async function createOrganiserAutomaticSubscription(input: {
  planId: string;
  paymentMethod: "mtn_momo" | "airtel_money";
  phoneNumber: string;
}): Promise<OrganiserAutomaticSubscriptionResult> {
  const row = await api.post<unknown>("/api/v1/me/organiser-subscriptions", {
    planId: input.planId,
    paymentMethod: input.paymentMethod,
    phoneNumber: input.phoneNumber,
  });
  return normalizeOrganiserSubscriptionResult(row);
}

export async function fetchOrganiserPaymentStatus(subscriptionId: string): Promise<OrganiserAutomaticSubscriptionResult> {
  return normalizeOrganiserSubscriptionResult(
    await api.get<unknown>(`/api/v1/me/organiser-subscriptions/${encodeURIComponent(subscriptionId)}/payment-status`),
  );
}

// ---------------------------------------------------------------------------
// Shared polling helper
// ---------------------------------------------------------------------------

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const BACKGROUND_CHECK_MS = 1_000;

/** Sleeps `ms`, but while the app is backgrounded it keeps waiting in short ticks
 * instead of burning the interval — and returns right away once the app comes back
 * to the foreground, so the next poll fires immediately on resume rather than
 * waiting out whatever backoff interval was left when it was backgrounded. */
async function waitForNextPoll(ms: number, signal?: { aborted: boolean }): Promise<void> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (signal?.aborted) return;
    if (AppState.currentState !== "active") {
      await wait(BACKGROUND_CHECK_MS);
      continue;
    }
    await wait(Math.min(BACKGROUND_CHECK_MS, deadline - Date.now()));
  }
}

export interface PollResult<T> {
  result: T;
  /** True once status left "pending"/"unknown"; false if the 2-minute cap was hit first
   * (still pending — caller should show "still processing, check back later", not a failure). */
  settled: boolean;
}

/**
 * Polls `fetchStatus` with exponential backoff (starting at `intervalMs`, default 3s,
 * capped at `maxIntervalMs`, default 15s) until `getStatus(result)` is settled or
 * `timeoutMs` (default 2 minutes) elapses, whichever comes first. Pauses while the
 * app is backgrounded (see waitForNextPoll) and checks immediately on resume, so a
 * payment that completed while the app was away is picked up as soon as it returns.
 */
export async function pollPaymentStatus<T>(
  fetchStatus: () => Promise<T>,
  getStatus: (result: T) => AutomaticPaymentStatus,
  opts: {
    intervalMs?: number;
    maxIntervalMs?: number;
    timeoutMs?: number;
    signal?: { aborted: boolean };
  } = {},
): Promise<PollResult<T>> {
  const maxIntervalMs = opts.maxIntervalMs ?? 15_000;
  let intervalMs = opts.intervalMs ?? 3_000;
  const timeoutMs = opts.timeoutMs ?? 2 * 60 * 1000;
  const startedAt = Date.now();
  let result = await fetchStatus();
  while (!isAutomaticPaymentSettled(getStatus(result))) {
    if (opts.signal?.aborted) return { result, settled: false };
    if (Date.now() - startedAt >= timeoutMs) return { result, settled: false };
    await waitForNextPoll(intervalMs, opts.signal);
    intervalMs = Math.min(maxIntervalMs, Math.round(intervalMs * 1.5));
    if (opts.signal?.aborted) return { result, settled: false };
    result = await fetchStatus();
  }
  return { result, settled: true };
}
