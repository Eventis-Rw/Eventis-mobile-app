import { useEffect, useState } from "react";
import { Image } from "react-native";
import { api } from "@/utils/apiClient";

/**
 * Optional local override from `.env` (`EXPO_PUBLIC_USE_LIVE_PAYMENTS_API`).
 * Runtime flags from the backend admin dashboard (`/api/v1/live/config`) are
 * always the primary source of truth so admins can toggle Coins and Virtual
 * Gifting ON/OFF live without rebuilding the mobile app.
 */
export const LIVE_MONETIZATION_ENV_ENABLED =
  process.env.EXPO_PUBLIC_USE_LIVE_PAYMENTS_API === "true";

export type LiveFeatureFlags = {
  coinsEnabled: boolean;
  giftsEnabled: boolean;
  liveEnabled?: boolean;
};

let featureFlagsCache: { at: number; value: Promise<LiveFeatureFlags> } | null = null;

export function getLiveFeatureFlags(): Promise<LiveFeatureFlags> {
  const now = Date.now();
  if (!featureFlagsCache || now - featureFlagsCache.at > CATALOG_CACHE_TTL_MS) {
    const value = api
      .get<
        Partial<LiveFeatureFlags> & {
          coins_enabled?: boolean;
          gifts_enabled?: boolean;
          live_enabled?: boolean;
        }
      >("/api/v1/live/config")
      .then((res) => ({
        coinsEnabled: Boolean(res.coinsEnabled ?? res.coins_enabled ?? false),
        giftsEnabled: Boolean(res.giftsEnabled ?? res.gifts_enabled ?? false),
        liveEnabled: res.liveEnabled ?? res.live_enabled ?? true,
      }))
      .catch(async () => {
        if (!LIVE_MONETIZATION_ENV_ENABLED) {
          return { coinsEnabled: false, giftsEnabled: false, liveEnabled: true };
        }
        try {
          const pkg = await getLiveCoinPackages();
          return {
            coinsEnabled: Boolean(pkg.purchaseEnabled),
            giftsEnabled: Boolean(pkg.purchaseEnabled),
            liveEnabled: true,
          };
        } catch {
          return { coinsEnabled: false, giftsEnabled: false, liveEnabled: true };
        }
      });
    featureFlagsCache = { at: now, value };
  }
  return featureFlagsCache.value;
}

export function useLiveFeatureFlags(): LiveFeatureFlags {
  const [flags, setFlags] = useState<LiveFeatureFlags>(() => ({
    coinsEnabled: false,
    giftsEnabled: false,
    liveEnabled: true,
  }));

  useEffect(() => {
    let active = true;
    void getLiveFeatureFlags().then((next) => {
      if (active) setFlags(next);
    });
    return () => {
      active = false;
    };
  }, []);

  return flags;
}

export type LiveCoinCatalogPackage = {
  id: string;
  name: string;
  coins: number;
  priceMinor: string;
  currency: string;
  badge: string | null;
};
export type LiveCoinPackagesResponse = {
  purchaseEnabled: boolean;
  currency: string;
  packages: LiveCoinCatalogPackage[];
};
export type LiveGiftCatalogItem = {
  id: string;
  name: string;
  emoji: string | null;
  iconUrl: string | null;
  coinCost: number;
  animationKey: string | null;
};
export type LiveWallet = { balance: string; currency: string };

/**
 * One idempotency key per *purchase attempt* (one tap of "Buy"), not per
 * network call — the caller must generate this once and reuse it for every
 * retry of the same attempt, so a retry after a dropped response can never
 * create a second real Paypack charge. Must stay within the backend's 8-64
 * character limit.
 */
export function generatePurchaseIdempotencyKey(): string {
  const chunk = () => Math.random().toString(36).slice(2, 10);
  return `buy-${Date.now().toString(36)}-${chunk()}-${chunk()}`;
}

/**
 * Packages and gifts are near-static catalog data, re-fetched today on every
 * single gift-tray/recharge-sheet open — this short in-memory cache (plus a
 * matching one server-side) means re-opening within a room visit is instant
 * instead of a fresh round trip every time.
 */
const CATALOG_CACHE_TTL_MS = 60_000;
let packagesCache: { at: number; value: Promise<LiveCoinPackagesResponse> } | null = null;
let giftsCache: { at: number; value: Promise<{ gifts: LiveGiftCatalogItem[] }> } | null = null;

export function getLiveCoinPackages(): Promise<LiveCoinPackagesResponse> {
  const now = Date.now();
  if (!packagesCache || now - packagesCache.at > CATALOG_CACHE_TTL_MS) {
    const value = api.get<LiveCoinPackagesResponse>("/api/v1/live/coins/packages");
    packagesCache = { at: now, value };
    value.catch(() => {
      if (packagesCache?.value === value) packagesCache = null;
    });
  }
  return packagesCache.value;
}

function preloadGiftImages(gifts: LiveGiftCatalogItem[]): void {
  for (const gift of gifts) {
    if (gift.iconUrl) Image.prefetch(gift.iconUrl).catch(() => {});
  }
}

export function getLiveGifts(): Promise<{ gifts: LiveGiftCatalogItem[] }> {
  const now = Date.now();
  if (!giftsCache || now - giftsCache.at > CATALOG_CACHE_TTL_MS) {
    const value = api.get<{ gifts: LiveGiftCatalogItem[] }>("/api/v1/live/gifts").then((res) => {
      preloadGiftImages(res.gifts);
      return res;
    });
    giftsCache = { at: now, value };
    value.catch(() => {
      if (giftsCache?.value === value) giftsCache = null;
    });
  }
  return giftsCache.value;
}

/** Warms the gift catalog cache and preloads gift images — call on live-room entry
 * so opening the gift tray later is instant instead of a fresh load. */
export function preloadLiveGifts(): void {
  void getLiveGifts();
}

export function getLiveWallet(): Promise<LiveWallet> {
  return api.get<LiveWallet>("/api/v1/live/coins/wallet");
}

export type LiveGiftSendResult = { senderBalance: string; recipientBalance: string };

/**
 * Sends a real gift: debits the sender's real coin wallet, and credits every
 * earning participant's (host, and co-hosts when sharing is on) separate FRW
 * earnings balance — never the recipient's spendable coin balance. Server-
 * validated against the recipient actually being the live host of
 * `liveRoomId` right now. `transactionId` is this send attempt's idempotency
 * anchor: generate it once per tap and it's safe to retry on a dropped
 * response — the server returns the already-landed result instead of
 * double-debiting/double-crediting.
 */
export function sendLiveGift(input: {
  giftId: string;
  recipientUserId: string;
  liveRoomId: string;
  transactionId: string;
}): Promise<LiveGiftSendResult> {
  return api.post<LiveGiftSendResult>("/api/v1/live/gifts/send", {
    gift_id: input.giftId,
    recipient_user_id: input.recipientUserId,
    live_room_id: input.liveRoomId,
    transaction_id: input.transactionId,
  });
}

export type LiveRoomRevenuePolicy = {
  live_room_id: string;
  share_with_co_hosts: boolean;
  platform_fee_percent: number;
  host_share_percent: number;
};

/** Any authenticated user may read this — a prospective co-host should see the
 * arrangement before accepting an invitation. */
export function getLiveRoomRevenuePolicy(liveRoomId: string): Promise<LiveRoomRevenuePolicy> {
  return api.get<LiveRoomRevenuePolicy>(
    `/api/v1/live/gifts/revenue/policy/rooms/${encodeURIComponent(liveRoomId)}`,
  );
}

/** Host-only: choose whether co-hosts share in this room's gift revenue. */
export function setLiveRoomRevenuePolicy(
  liveRoomId: string,
  shareWithCoHosts: boolean,
): Promise<LiveRoomRevenuePolicy> {
  return api.put<LiveRoomRevenuePolicy>("/api/v1/live/gifts/revenue/policy", {
    live_room_id: liveRoomId,
    share_with_co_hosts: shareWithCoHosts,
  });
}

export type LiveCoinCheckoutResult =
  | { status: "succeeded"; paymentId: string }
  | { status: "pending"; paymentId: string }
  | { status: "failed"; message: string }
  | { status: "cancelled" };

const POLL_MS = 3000;
const POLL_LIMIT_MS = 2 * 60 * 1000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function readPayment(value: unknown) {
  const source = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    paymentId: String(source.payment_id ?? ""),
    status: String(source.status ?? "pending"),
    message: typeof source.message === "string" ? source.message : undefined,
  };
}

function settle(payment: ReturnType<typeof readPayment>): LiveCoinCheckoutResult {
  if (payment.status === "succeeded") return { status: "succeeded", paymentId: payment.paymentId };
  if (payment.status === "cancelled") return { status: "cancelled" };
  if (payment.status === "pending") return { status: "pending", paymentId: payment.paymentId };
  return { status: "failed", message: payment.message ?? "The payment did not go through. Please try again." };
}

/**
 * Calls the real Paypack cash-in checkout endpoint. `idempotencyKey` must be
 * generated once per purchase attempt (generatePurchaseIdempotencyKey) and
 * reused for every retry of that same attempt — the backend never re-charges
 * for a key it has already seen, it just returns that purchase's current
 * state, so retrying after a dropped/timed-out response is always safe and
 * can never double-charge. Generating a *new* key here would not be safe:
 * if the first call's charge actually went through on Paypack's side and
 * only the response was lost, a new key would start a second, genuinely
 * separate charge. A longer timeout is used because the checkout call
 * itself talks to Paypack (authorize + cash-in) before answering.
 * Returns a 503 ApiError when coin purchases are disabled server-side
 * (LIVE_COINS_PURCHASE_ENABLED=false).
 */
export async function buyLiveCoins(input: {
  packageId: string;
  payerPhone: string;
  idempotencyKey: string;
}): Promise<LiveCoinCheckoutResult> {
  let payment = readPayment(
    await api.post<unknown>(
      "/api/v1/live/coins/checkout",
      {
        package_id: input.packageId,
        phone_number: input.payerPhone,
      },
      20_000,
      { "Idempotency-Key": input.idempotencyKey },
    ),
  );
  const startedAt = Date.now();
  while (payment.status === "pending" && payment.paymentId && Date.now() - startedAt < POLL_LIMIT_MS) {
    await wait(POLL_MS);
    const next = readPayment(await api.get<unknown>(`/api/v1/live/coins/payments/${encodeURIComponent(payment.paymentId)}`));
    payment = { ...next, paymentId: next.paymentId || payment.paymentId };
  }
  return settle(payment);
}

export async function checkLiveCoinPayment(paymentId: string): Promise<LiveCoinCheckoutResult> {
  const payment = readPayment(await api.get<unknown>(`/api/v1/live/coins/payments/${encodeURIComponent(paymentId)}`));
  return settle({ ...payment, paymentId: payment.paymentId || paymentId });
}

export type LiveWithdrawalEarnings = {
  /** Withdrawable gift-revenue earnings, in FRW minor units — never a coin count,
   * and never includes purchased/spendable coins. */
  amount_minor: string;
  pending_amount_minor: string;
  payout_rate_minor: number;
  min_withdrawal_minor: string;
  currency: string;
};

export type LiveWithdrawalStatus = "pending" | "processing" | "paid" | "rejected" | "failed";

export type LiveWithdrawal = {
  id: string;
  status: LiveWithdrawalStatus;
  coins: string;
  amount_minor: string;
  fee_minor: string;
  net_amount_minor: string;
  currency: string;
  phone_number: string;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
};

/** Same one-key-per-attempt discipline as generatePurchaseIdempotencyKey — reuse the
 * same key for every retry of a single withdrawal request so it can never be paid out twice. */
export function generateWithdrawalIdempotencyKey(): string {
  const chunk = () => Math.random().toString(36).slice(2, 10);
  return `wd-${Date.now().toString(36)}-${chunk()}-${chunk()}`;
}

export function getWithdrawalEarnings(): Promise<LiveWithdrawalEarnings> {
  return api.get<LiveWithdrawalEarnings>("/api/v1/live/withdrawals/earnings");
}

/**
 * Requests a cash-out of `amountMinor` FRW — never a coin count — from the caller's
 * own wallet (balance earned from gifts or simply bought, either is withdrawable) to
 * `phoneNumber` via Paypack. The backend converts this to the equivalent coins itself
 * at the configured rate, so this never has to (and never should) do that conversion
 * client-side. `idempotencyKey` must be generated once per attempt and reused on every retry.
 */
export function requestWithdrawal(input: {
  amountMinor: string;
  phoneNumber: string;
  idempotencyKey: string;
}): Promise<LiveWithdrawal> {
  return api.post<LiveWithdrawal>(
    "/api/v1/live/withdrawals",
    { amount_minor: input.amountMinor, phone_number: input.phoneNumber },
    20_000,
    { "Idempotency-Key": input.idempotencyKey },
  );
}

export function checkWithdrawalStatus(id: string): Promise<LiveWithdrawal> {
  return api.get<LiveWithdrawal>(`/api/v1/live/withdrawals/${encodeURIComponent(id)}`);
}

export type LiveWithdrawalsPage = { items: LiveWithdrawal[]; total: number; page: number; pageSize: number };

export function listMyWithdrawals(params?: { page?: number; pageSize?: number }): Promise<LiveWithdrawalsPage> {
  const page = params?.page ?? 1;
  const pageSize = params?.pageSize ?? 20;
  return api.get<LiveWithdrawalsPage>(`/api/v1/live/withdrawals?page=${page}&pageSize=${pageSize}`);
}

/**
 * A gift's FRW value is credited directly to the earner's separate, withdrawable
 * `earningsMinor` balance — never to the spendable coin wallet, and never
 * fungible with purchased coins. `available_amount_minor`/`pending_amount_minor`/
 * `completed_payouts_amount_minor` mirror the withdrawals module's own view of
 * the same balance, merged in here so the dashboard only needs one call.
 */
export type LiveGiftRevenueRole = "HOST" | "COHOST";

export type LiveMyRevenue = {
  total_amount_minor: string;
  solo_amount_minor: string;
  co_hosted_amount_minor: string;
  currency: string;
  gift_count: number;
  solo_gift_count: number;
  co_hosted_gift_count: number;
  available_amount_minor: string;
  pending_amount_minor: string;
  completed_payouts_amount_minor: string;
  platform_fee_percent: number;
  by_session: {
    live_room_id: string;
    amount_minor: string;
    gift_count: number;
    my_role: LiveGiftRevenueRole;
    was_co_hosted: boolean;
  }[];
  history: {
    distribution_id: string;
    live_room_id: string;
    role: LiveGiftRevenueRole;
    amount_minor: string;
    created_at: string;
  }[];
};

export type LiveRoomRevenue = {
  live_room_id: string;
  total_amount_minor: string;
  currency: string;
  gift_count: number;
  platform: { amount_minor: string; share_percent: number };
  participants: {
    user_id: string;
    role: LiveGiftRevenueRole;
    amount_minor: string;
    share_percent: number;
  }[];
};

export function getMyGiftRevenue(): Promise<LiveMyRevenue> {
  return api.get<LiveMyRevenue>("/api/v1/live/gifts/revenue/me");
}

export function getRoomGiftRevenue(liveRoomId: string): Promise<LiveRoomRevenue> {
  return api.get<LiveRoomRevenue>(
    `/api/v1/live/gifts/revenue/rooms/${encodeURIComponent(liveRoomId)}`,
  );
}
