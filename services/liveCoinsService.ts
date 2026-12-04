import { api } from "@/utils/apiClient";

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

export function getLiveCoinPackages(): Promise<LiveCoinPackagesResponse> {
  return api.get<LiveCoinPackagesResponse>("/api/v1/live/coins/packages");
}

export function getLiveGifts(): Promise<{ gifts: LiveGiftCatalogItem[] }> {
  return api.get<{ gifts: LiveGiftCatalogItem[] }>("/api/v1/live/gifts");
}

export function getLiveWallet(): Promise<LiveWallet> {
  return api.get<LiveWallet>("/api/v1/live/coins/wallet");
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
    paymentId: String(source.paymentId ?? source.id ?? ""),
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
 * Calls the real checkout endpoint. While coin purchases aren't live yet the
 * server always answers 503 LIVE_PURCHASES_UNAVAILABLE, which surfaces here
 * as a thrown ApiError — nothing in this module fabricates a successful
 * payment or credits a wallet.
 */
export async function buyLiveCoins(input: { packageId: string; paymentMethod: string; payerPhone: string }): Promise<LiveCoinCheckoutResult> {
  let payment = readPayment(
    await api.post<unknown>("/api/v1/live/coins/checkout", {
      packageId: input.packageId,
      paymentMethod: input.paymentMethod,
      payerPhone: input.payerPhone,
    }),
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
