/**
 * FindLove access: paid Public accounts (small fee, core features) and paid
 * Private VIP accounts (higher fee, full privacy & premium features).
 *
 * The server is the authority. It decides a member's membership (only after
 * confirmed payment) and rejects what these rules forbid.
 */

export type LoveAccountType = "public" | "private";

/**
 * - active: paid; privileges apply until expiresAt.
 * - pending_payment: payment is not confirmed. Private privileges require approval.
 * - expired: paid privileges ended. Browsing remains available.
 */
export type LoveMembershipStatus = "active" | "pending_payment" | "expired";

export interface LoveMembership {
  type: LoveAccountType;
  status: LoveMembershipStatus;
  /** ISO timestamp. Privileges end at this moment. */
  expiresAt?: string;
  /** Billing period of the plan behind an active membership, when the server knows it. */
  planInterval?: MembershipInterval;
  /**
   * With no active membership: the most recent plan that already ran out (status is then
   * "expired"), so the plan screen can say what ended and offer the same plan again.
   */
  previous?: { type: LoveAccountType; interval?: MembershipInterval; endedAt: string };
}

/** A member who hasn't paid for any plan yet. Public until they choose otherwise. */
export const UNPAID_MEMBERSHIP: LoveMembership = { type: "public", status: "pending_payment" };

export type MembershipInterval = "week" | "month" | "year";

/** Both account types offer the same periods; only the price differs. */
export const MEMBERSHIP_INTERVALS: { id: MembershipInterval; label: string; periodLabel: string; periodDays: number }[] = [
  { id: "week", label: "Weekly", periodLabel: "week", periodDays: 7 },
  { id: "month", label: "Monthly", periodLabel: "month", periodDays: 30 },
  { id: "year", label: "Yearly", periodLabel: "year", periodDays: 365 },
];

/**
 * PLACEHOLDER prices in RWF until the team confirms them. The real price comes
 * from the server at checkout; this only drives the screens.
 */
const MEMBERSHIP_PRICES: Record<LoveAccountType, Record<MembershipInterval, number>> = {
  public: { week: 499, month: 999, year: 9999 },
  private: { week: 999, month: 2499, year: 24999 },
};

export const MEMBERSHIP_BENEFITS: Record<LoveAccountType, readonly string[]> = {
  public: [
    "Discover and connect with Public members",
    "Basic discovery filters (Gender & Country)",
    "Text & photo chat with your connections",
    "PUBLIC badge on your profile",
  ],
  private: [
    "Private-only visibility — hidden from Public accounts",
    "Discover & connect with everyone (Private & Public)",
    "All advanced filters (Age, Goal, Area & Interests)",
    "Voice notes, Voice & Video calls in FindLove chat",
    "Priority discovery placement & Passcode lock",
    "PRIVATE VIP badge on your profile",
  ],
};

/** Public accounts cannot discover Private accounts; Private accounts discover everyone. */
export function canDiscoverProfile(viewer: LoveAccountType, target: LoveAccountType): boolean {
  if (target === "private" && viewer !== "private") return false;
  return true;
}

/** Whether Private-only features (advanced filters, calls, voice notes, passcode lock) are unlocked. */
export function hasPrivateFeatures(viewer: LoveAccountType): boolean {
  return viewer === "private";
}

export interface MembershipPlan {
  /** Sent to checkout as planId, e.g. "findlove_private_month". */
  id: string;
  type: LoveAccountType;
  interval: MembershipInterval;
  price: number;
  periodDays: number;
  /** "week", "month" or "year", for "RWF 999 / week". */
  periodLabel: string;
}

export function membershipPlan(type: LoveAccountType, interval: MembershipInterval): MembershipPlan {
  const period = MEMBERSHIP_INTERVALS.find((i) => i.id === interval) ?? MEMBERSHIP_INTERVALS[1];
  return {
    id: `findlove_${type}_${period.id}`,
    type,
    interval: period.id,
    price: MEMBERSHIP_PRICES[type][period.id],
    periodDays: period.periodDays,
    periodLabel: period.periodLabel,
  };
}

/** The cheapest way in, e.g. "RWF 999 / week" for the "from" line on upgrade prompts. */
export function cheapestPlan(type: LoveAccountType): MembershipPlan {
  return membershipPlan(type, MEMBERSHIP_INTERVALS[0].id);
}

export function formatMembershipPrice(price: number): string {
  return `RWF ${price.toLocaleString("en-US")}`;
}

/** Paid and not yet expired, for either account type. Required for connections and chats. */
export function hasActiveMembership(membership: LoveMembership | undefined, now: number = Date.now()): boolean {
  if (!membership || membership.status !== "active") return false;
  if (membership.expiresAt) {
    const ends = Date.parse(membership.expiresAt);
    if (Number.isNaN(ends) || ends <= now) return false;
  }
  return true;
}

/**
 * The account type whose connection rules apply right now. Choosing Private is
 * not enough: it takes an active, unexpired Private membership.
 */
export function activeAccountType(membership: LoveMembership | undefined, now: number = Date.now()): LoveAccountType {
  return membership?.type === "private" && hasActiveMembership(membership, now) ? "private" : "public";
}

/** Whole days left until `expiresAt`, rounded up; 0 once it has passed. */
export function membershipDaysLeft(expiresAt: string | undefined, now: number = Date.now()): number | null {
  if (!expiresAt) return null;
  const ends = Date.parse(expiresAt);
  if (Number.isNaN(ends)) return null;
  return Math.max(0, Math.ceil((ends - now) / 86_400_000));
}

/** Reads a membership from the API. Anything unclear falls back to unpaid Public, never to Private or paid. */
export function normalizeMembership(value: unknown): LoveMembership {
  if (!value || typeof value !== "object") return UNPAID_MEMBERSHIP;
  const source = value as Record<string, unknown>;
  const type: LoveAccountType = source.type === "private" ? "private" : "public";
  const status: LoveMembershipStatus =
    source.status === "active" || source.status === "expired" ? source.status : "pending_payment";
  const expiresAt = typeof source.expiresAt === "string" && source.expiresAt ? source.expiresAt : undefined;
  const planInterval = asInterval(source.planInterval);
  const prev = source.previous as Record<string, unknown> | undefined;
  const previous =
    prev && typeof prev === "object" && typeof prev.endedAt === "string" && prev.endedAt
      ? {
          type: (prev.type === "private" ? "private" : "public") as LoveAccountType,
          endedAt: prev.endedAt,
          ...(asInterval(prev.interval) ? { interval: asInterval(prev.interval) } : {}),
        }
      : undefined;
  return {
    type,
    status,
    ...(expiresAt ? { expiresAt } : {}),
    ...(planInterval ? { planInterval } : {}),
    ...(previous ? { previous } : {}),
  };
}

function asInterval(value: unknown): MembershipInterval | undefined {
  return value === "week" || value === "month" || value === "year" ? value : undefined;
}

export type ConnectDecision = { allowed: true } | { allowed: false; reason: "upgrade_required" };

/**
 * Who may START a connection:
 * - anyone may connect with a Public member;
 * - only Private members may connect with a Private member.
 *
 * Private -> Public is allowed, and the Public member may accept. This is the
 * proposed answer to the open team question; change it here if they decide otherwise.
 */
export function canConnect(viewer: LoveAccountType, target: LoveAccountType): ConnectDecision {
  if (target === "private" && viewer !== "private") return { allowed: false, reason: "upgrade_required" };
  return { allowed: true };
}
