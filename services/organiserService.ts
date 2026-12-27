import { appendLocalFile } from "@/utils/formDataFile";
import { API_BASE, api, ApiError } from "@/utils/apiClient";

/**
 * Organiser onboarding: subscription + organisation setup.
 *
 * BACKEND STATUS: without EXPO_PUBLIC_USE_ORGANISER_API=true this service runs
 * a fully local demo (same approach as `utils/eventsService.ts`). With it,
 * fetchSubscriptionPlans() reads the real GET /api/v1/organisations/plans,
 * but buying a plan goes through the manual-payment flow
 * (services/manualPaymentsService.ts, driven from app/organiser/subscribe.tsx)
 * rather than startSubscription() below, since payment review now happens out
 * of band on the backend.
 *
 * Screens talk to this file only (via AuthContext), so the endpoint paths and
 * response mapping here are the single integration point to update once more
 * of the real contracts exist.
 */
export const USE_ORGANISER_API = process.env.EXPO_PUBLIC_USE_ORGANISER_API === "true";

/** RWF has no minor unit (see @eventis/contracts money ADR), so amounts are whole francs. */
export const SUBSCRIPTION_CURRENCY = "RWF";

/**
 * "post" is a one-off pack of event posts that never expires; the rest are
 * time-based subscriptions with unlimited posting while they run.
 */
export type SubscriptionInterval = "post" | "month" | "quarter" | "year";

/** Singular/plural unit for a plan, e.g. "post", "posts", "quarters". */
export function intervalUnit(interval: SubscriptionInterval, count: number = 1): string {
  return count === 1 ? interval : `${interval}s`;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  /** Whole Rwandan francs per single interval (per post for the "post" plan). */
  price: number;
  /** Fixed totals that replace price x duration, e.g. { 2: 4180 } for a two-post pack. */
  bundlePrices?: Record<number, number>;
  interval: SubscriptionInterval;
  features: string[];
  recommended?: boolean;
  durations: number[];
  badge?: string;
  description?: string;
  /** Exclusive VAT percentage configured by admin (0 when VAT is disabled). */
  vatRatePercent?: number;
  /** Computed VAT amount in whole RWF for the default plan price. */
  vatAmount?: number;
  /** Final checkout total (price + vatAmount) in whole RWF. */
  totalWithVat?: number;
}

export type PaymentMethod = "mtn_momo" | "airtel_money";

export interface OrganiserSubscription {
  id: string;
  planId: string;
  duration?: number;
  status: "active";
  /** Time-based plans only; a post pack has no end date. */
  renewsAt?: string;
  /** Post packs only: how many event posts are still unused. */
  postsRemaining?: number;
}

/** Terminal outcome of a payment attempt. `cancelled` = the payer declined, nothing was charged. */
export type SubscriptionResult =
  | { status: "succeeded"; subscription: OrganiserSubscription }
  | { status: "failed"; message: string }
  | { status: "cancelled" };

export interface OrganisationInput {
  name: string;
  description: string;
  activities: string;
  location: string;
  website?: string;
  /** Local file/data URI picked on device. Uploaded before the organisation is created. */
  logoUri?: string;
}

export interface Organisation {
  id: string;
  name: string;
  description: string;
  activities: string;
  location: string;
  website?: string;
  logoUrl?: string;
  /** Set by the API once verification exists; the profile hides the badge when absent. */
  verificationStatus?: "verified" | "pending" | "rejected";
}

function resolveOrganisationLogoUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== "string") return undefined;
  const value = raw.trim();
  if (!value) return undefined;
  if (/^(https?:|file:|content:|data:|blob:)/i.test(value)) return value;
  if (value.startsWith("//")) return `https:${value}`;
  const base = typeof API_BASE === "string" ? API_BASE.replace(/\/$/, "") : "";
  if (value.startsWith("/")) return base ? `${base}${value}` : value;
  if (base && (value.includes("/") || /\.(jpe?g|png|webp|gif|avif|heic|bmp)(\?|$)/i.test(value))) {
    return `${base}/${value.replace(/^\/+/, "")}`;
  }
  return undefined;
}

type RawOrganisation = Organisation & {
  logoKey?: string | null;
  logo_key?: string | null;
  logo_url?: string | null;
  avatarUrl?: string | null;
  avatar_url?: string | null;
  imageUrl?: string | null;
  image_url?: string | null;
  logo?: { url?: string | null } | null;
  verificationStatus?: string;
};

function normalizeOrganisation(value: RawOrganisation): Organisation {
  if (!value?.id) throw new Error("The organisation response is incomplete. Please reload your organisations.");
  const verificationStatus = value.verificationStatus?.toLowerCase();
  const candidates = [
    value.logoUrl,
    value.logo_url,
    value.logo?.url,
    value.logoKey,
    value.logo_key,
    value.avatarUrl,
    value.avatar_url,
    value.imageUrl,
    value.image_url,
  ];
  let logoUrl: string | undefined;
  for (const candidate of candidates) {
    const resolved = resolveOrganisationLogoUrl(candidate);
    if (resolved) {
      logoUrl = resolved;
      break;
    }
  }
  return {
    ...value,
    logoUrl,
    verificationStatus: verificationStatus === "verified" || verificationStatus === "pending" || verificationStatus === "rejected"
      ? verificationStatus : undefined,
  };
}

export async function fetchMyOrganisations(): Promise<{ organisations: Organisation[]; activeOrganisationId?: string }> {
  const reply = await api.get<{ items: Organisation[]; activeOrganisationId?: string | null }>("/api/v1/me/organisations");
  return { organisations: reply.items.map(normalizeOrganisation), activeOrganisationId: reply.activeOrganisationId ?? undefined };
}

export async function selectActiveOrganisation(organisationId: string): Promise<void> {
  if (USE_ORGANISER_API) await api.put("/api/v1/me/active-organisation", { organisationId });
}

/** Only used by the local demo so failure/cancel screens can be reviewed without a backend. */
export type DemoOutcome = "succeeded" | "failed" | "cancelled";

const DEMO_PLANS: SubscriptionPlan[] = [
  {
    id: "organiser_post",
    name: "Pay per post",
    price: 2180,
    bundlePrices: { 2: 4180 },
    interval: "post",
    description: "Post a single event. No monthly commitment.",
    features: [
      "Pay only for the events you post",
      "Instant event activation",
      "Real-time attendee RSVP & tickets",
      "Live check-in & door QR scan",
    ],
    recommended: false,
    durations: [1, 2],
    badge: "Flexible",
  },
  {
    id: "organiser_monthly",
    name: "Monthly",
    price: 18000,
    interval: "month",
    description: "Keep posting all month. Ideal for venues, clubs and promoters.",
    features: [
      "Unlimited event listings",
      "Official Verified Organiser badge",
      "Featured placement in Discover",
      "Comprehensive revenue & analytics",
    ],
    recommended: true,
    durations: [1],
    badge: "Recommended",
  },
  {
    id: "organiser_quarterly",
    name: "Quarterly",
    price: 48000,
    interval: "quarter",
    description: "Three months of unlimited posting at a lower monthly cost.",
    features: [
      "Unlimited event listings",
      "Official Verified Organiser badge",
      "Top priority discovery & push alerts",
      "Export guest lists & CSV reports",
    ],
    recommended: false,
    durations: [1],
    badge: "Popular",
  },
  {
    id: "organiser_yearly",
    name: "Yearly",
    price: 170000,
    interval: "year",
    description: "A full year of unlimited posting at the best price.",
    features: [
      "Unlimited event listings",
      "Official Verified Organiser badge",
      "Top priority discovery & push alerts",
      "Export guest lists & CSV reports",
      "Dedicated organiser support",
    ],
    durations: [1],
    badge: "Best Value",
  },
];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The backend's organiser plan interval, mapped to this file's. */
const INTERVAL_FROM_API: Record<string, SubscriptionInterval> = {
  PAY_PER_POST: "post",
  MONTHLY: "month",
  QUARTERLY: "quarter",
  YEARLY: "year",
};

function normalizeRemotePlan(
  value: unknown,
  rootVat?: { enabled?: boolean; ratePercent?: number } | null,
): SubscriptionPlan | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = String(row.id ?? "");
  const interval = INTERVAL_FROM_API[String(row.interval)];
  if (!id || !interval) return null;
  const price = Number(BigInt(String(row.priceMinor ?? "0")));
  const vatRatePercent =
    typeof row.vatRatePercent === "number" && Number.isFinite(row.vatRatePercent)
      ? row.vatRatePercent
      : rootVat?.enabled && typeof rootVat.ratePercent === "number"
        ? rootVat.ratePercent
        : 0;
  const vatAmount =
    row.vatAmountMinor !== undefined && row.vatAmountMinor !== null
      ? Number(BigInt(String(row.vatAmountMinor)))
      : vatRatePercent > 0
        ? Math.round((price * vatRatePercent) / 100)
        : 0;
  const totalWithVat =
    row.totalMinor !== undefined && row.totalMinor !== null
      ? Number(BigInt(String(row.totalMinor)))
      : price + vatAmount;
  return {
    id,
    name: String(row.name ?? "Organiser plan"),
    // Despite the field's name, priceMinor is the whole RWF price (e.g. 2180
    // means RWF 2,180), not cents — same convention as FindLove's installment
    // plans (see services/manualPaymentsService.ts's formatMinorAmount).
    price,
    interval,
    features: Array.isArray(row.features) ? row.features.map(String) : [],
    recommended: Boolean(row.recommended) || interval === "month",
    // The real plan has one fixed term; the demo's multi-duration bundles don't apply.
    durations: [1],
    badge: typeof row.badge === "string" && row.badge ? row.badge : (interval === "month" ? "Recommended" : undefined),
    vatRatePercent,
    vatAmount,
    totalWithVat,
  };
}

// GET /api/v1/organisations/plans (public) -> { items: OrganiserPlan[], vat?: { enabled, ratePercent } }
export async function fetchSubscriptionPlans(): Promise<SubscriptionPlan[]> {
  if (!USE_ORGANISER_API) {
    await wait(500);
    return DEMO_PLANS;
  }
  const reply = await api.get<{
    items?: unknown[];
    vat?: { enabled?: boolean; ratePercent?: number } | null;
  }>("/api/v1/organisations/plans");
  return (reply?.items ?? [])
    .map((item) => normalizeRemotePlan(item, reply?.vat))
    .filter((plan): plan is SubscriptionPlan => plan !== null);
}

export interface RemoteOrganiserSubscription {
  id: string;
  planId: string;
  status: "PENDING" | "ACTIVE" | "EXPIRED" | "CANCELLED";
  startsAt: string | null;
  expiresAt: string | null;
  postsRemaining: number | null;
  /** Present only when this subscription was paid for through a tracked PaymentIntent
   * (automatic Paypack checkout) — null for manual/admin-activated subscriptions. */
  paymentId: string | null;
  paymentStatus: string | null;
}

function normalizeRemoteSubscription(value: unknown): RemoteOrganiserSubscription | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = String(row.id ?? "");
  if (!id) return null;
  const status = ["PENDING", "ACTIVE", "EXPIRED", "CANCELLED"].includes(String(row.status))
    ? (row.status as RemoteOrganiserSubscription["status"])
    : "PENDING";
  const payment = row.payment && typeof row.payment === "object" ? (row.payment as Record<string, unknown>) : null;
  return {
    id,
    planId: String(row.planId ?? ""),
    status,
    startsAt: typeof row.startsAt === "string" ? row.startsAt : null,
    expiresAt: typeof row.expiresAt === "string" ? row.expiresAt : null,
    postsRemaining: typeof row.postsRemaining === "number" ? row.postsRemaining : null,
    paymentId: payment && typeof payment.id === "string" ? payment.id : null,
    paymentStatus: payment && typeof payment.status === "string" ? payment.status : null,
  };
}

/**
 * GET /api/v1/me/organiser-subscriptions. Used to pick up a subscription an
 * admin just activated by approving a manual payment out of band (see
 * AuthContext's refreshOrganiserSubscription), not by this file's own
 * startSubscription flow.
 */
export async function fetchMyOrganiserSubscriptions(): Promise<RemoteOrganiserSubscription[]> {
  const reply = await api.get<{ items?: unknown[] }>("/api/v1/me/organiser-subscriptions");
  return (reply?.items ?? []).map(normalizeRemoteSubscription).filter((row): row is RemoteOrganiserSubscription => row !== null);
}

export function activeOrganiserSubscription(rows: RemoteOrganiserSubscription[], now = Date.now()): OrganiserSubscription | undefined {
  const row = rows.find((item) => item.status === "ACTIVE"
    && (!item.startsAt || Date.parse(item.startsAt) <= now)
    && (!item.expiresAt || Date.parse(item.expiresAt) > now));
  return row ? {
    id: row.id, planId: row.planId, status: "active",
    ...(row.expiresAt ? { renewsAt: row.expiresAt } : {}),
    ...(row.postsRemaining !== null ? { postsRemaining: row.postsRemaining } : {}),
  } : undefined;
}

// Superseded by the manual-payment flow (services/manualPaymentsService.ts,
// driven from app/organiser/subscribe.tsx) once EXPO_PUBLIC_USE_ORGANISER_API=true:
// the member picks a payment method, uploads a receipt and an admin approves
// it out of band. This function keeps the OLD mocked, instant-result checkout
// for the local demo (flag off) only; subscribe.tsx never calls it when the flag is on.
export async function startSubscription(
  input: {
    planId: string;
    paymentMethod: PaymentMethod;
    payerPhone: string;
    duration?: number;
  },
  demoOutcome: DemoOutcome = "succeeded",
): Promise<SubscriptionResult> {
  if (!USE_ORGANISER_API) {
    await wait(2200);
    if (demoOutcome === "failed") {
      return { status: "failed", message: "The payment was declined. Check your balance and try again." };
    }
    if (demoOutcome === "cancelled") return { status: "cancelled" };
    const plan = DEMO_PLANS.find((p) => p.id === input.planId);
    const duration = Math.max(1, input.duration ?? 1);
    const subscription: OrganiserSubscription = {
      id: "sub_" + Date.now().toString(36),
      planId: input.planId,
      duration,
      status: "active",
    };
    if (plan?.interval === "post") {
      subscription.postsRemaining = duration;
    } else {
      const renewsAt = new Date();
      if (plan?.interval === "year") renewsAt.setFullYear(renewsAt.getFullYear() + duration);
      else renewsAt.setMonth(renewsAt.getMonth() + duration * (plan?.interval === "quarter" ? 3 : 1));
      subscription.renewsAt = renewsAt.toISOString();
    }
    return { status: "succeeded", subscription };
  }
  throw new Error("Use the manual payment flow (app/organiser/subscribe.tsx) to buy an organiser plan.");
}

async function organisationBody(input: OrganisationInput, current?: Organisation) {
  const { logoUri, ...fields } = input;
  if (logoUri === current?.logoUrl) return fields;
  if (!logoUri) return { ...fields, logoKey: null };

  const form = new FormData();
  form.append("purpose", "ORG_LOGO");
  await appendLocalFile(form, "file", logoUri, "logo.jpg", "image/jpeg");
  const upload = await api.postForm<{ url?: string | null; publicUrl?: string | null; key?: string | null }>("/api/v1/uploads", form);
  const uploadedUrl = resolveOrganisationLogoUrl(upload?.url ?? upload?.publicUrl ?? upload?.key);
  if (!uploadedUrl) throw new Error("Your logo could not be uploaded. Please try again.");
  return { ...fields, logoKey: uploadedUrl };
}

export async function createOrganisation(
  input: OrganisationInput,
  demoShouldFail = false,
): Promise<Organisation> {
  if (!USE_ORGANISER_API) {
    await wait(1200);
    if (demoShouldFail) throw new Error("We couldn't save your organisation. Please try again.");
    const { logoUri, ...rest } = input;
    return { id: "org_" + Date.now().toString(36), ...rest, logoUrl: logoUri };
  }
  const body = await organisationBody(input);
  const resp = await api.post<Organisation>("/api/v1/organisations", body);
  return normalizeOrganisation(resp);
}

export async function updateOrganisation(
  current: Organisation | undefined,
  input: OrganisationInput,
  demoShouldFail = false,
): Promise<Organisation> {
  if (!USE_ORGANISER_API) {
    await wait(1000);
    if (demoShouldFail) throw new Error("We couldn't save your changes. Please try again.");
    const { logoUri, ...rest } = input;
    return { id: current?.id ?? "org_" + Date.now().toString(36), ...rest, logoUrl: logoUri };
  }
  if (!current?.id) throw new Error("Choose an organisation before saving changes.");
  const body = await organisationBody(input, current);
  const resp = await api.patch<Organisation>(`/api/v1/organisations/${current.id}`, body);
  return normalizeOrganisation(resp);
}

// INTEGRATION POINT: DELETE /api/v1/organisations/:id removes one organisation.
// The user's personal account and any other organisations remain available.
export async function deleteOrganisation(id: string): Promise<void> {
  if (!USE_ORGANISER_API) {
    await wait(600);
    return;
  }
  await api.delete(`/api/v1/organisations/${id}`);
}

export function describeError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message || fallback;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/** What a plan costs for `duration` intervals; a bundle price wins over price x duration. */
export function planTotal(plan: Pick<SubscriptionPlan, "price" | "bundlePrices">, duration: number = 1): number {
  const count = Math.max(1, duration);
  return plan.bundlePrices?.[count] ?? plan.price * count;
}

/** Checkout subtotal, exclusive VAT, and total due in whole RWF. */
export function planCheckoutBreakdown(
  plan: Pick<SubscriptionPlan, "price" | "bundlePrices" | "vatRatePercent" | "vatAmount" | "totalWithVat">,
  duration: number = 1,
): { subtotal: number; vatRatePercent: number; vatAmount: number; total: number } {
  const subtotal = planTotal(plan, duration);
  const vatRatePercent =
    typeof plan.vatRatePercent === "number" && plan.vatRatePercent > 0
      ? plan.vatRatePercent
      : 0;
  if (vatRatePercent <= 0) {
    return { subtotal, vatRatePercent: 0, vatAmount: 0, total: subtotal };
  }
  const vatAmount =
    duration <= 1 && typeof plan.vatAmount === "number"
      ? plan.vatAmount
      : Math.round((subtotal * vatRatePercent) / 100);
  const total =
    duration <= 1 && typeof plan.totalWithVat === "number"
      ? plan.totalWithVat
      : subtotal + vatAmount;
  return { subtotal, vatRatePercent, vatAmount, total };
}

export function formatPlanPrice(
  plan: Pick<SubscriptionPlan, "price" | "interval" | "bundlePrices">,
  duration: number = 1,
): string {
  const total = planTotal(plan, duration);
  if (duration <= 1) {
    return `FRw ${total.toLocaleString("en-US")} / ${plan.interval}`;
  }
  return `FRw ${total.toLocaleString("en-US")} (${duration} ${intervalUnit(plan.interval, duration)})`;
}
