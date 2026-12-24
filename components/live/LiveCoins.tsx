import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import {
  buyLiveCoins,
  checkLiveCoinPayment,
  checkWithdrawalStatus,
  generatePurchaseIdempotencyKey,
  generateWithdrawalIdempotencyKey,
  getLiveCoinPackages,
  getLiveGifts,
  getLiveWallet,
  getMyGiftRevenue,
  getWithdrawalEarnings,
  listMyWithdrawals,
  requestWithdrawal,
  type LiveCoinCatalogPackage,
  type LiveGiftCatalogItem,
  type LiveMyRevenue,
  type LiveWithdrawal,
  type LiveWithdrawalEarnings,
} from "@/services/liveCoinsService";
import { LIVE_LIMITS } from "@/services/liveState";
import { formatCoinPrice } from "@/utils/money";
import { LiveButton, liveColors as c, liveStyles as s } from "./LivePrimitives";

export function CoinIcon({ size = 14 }: { size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: "#F5B700", alignItems: "center", justifyContent: "center", borderWidth: size / 10, borderColor: "#FFD84D" }}>
      <Text style={{ color: "#8A5A00", fontSize: size * 0.58, fontFamily: "Inter_800ExtraBold", lineHeight: size * 0.75 }}>E</Text>
    </View>
  );
}

export function CoinBalance({ balance, onRecharge }: { balance: number; onRecharge?: () => void }) {
  return (
    <View style={[s.row, { justifyContent: "space-between" }]}>
      <View style={coin.balance}>
        <CoinIcon size={18} />
        <Text style={coin.balanceText}>{balance.toLocaleString("en-US")}</Text>
      </View>
      {onRecharge ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Recharge coins" onPress={onRecharge} style={({ pressed }) => [coin.recharge, { opacity: pressed ? 0.75 : 1 }]}>
          <Text style={coin.rechargeText}>Recharge</Text>
          <Ionicons name="chevron-forward" size={14} color="#1A1300" />
        </Pressable>
      ) : null}
    </View>
  );
}

function GiftGlyph({ gift, size = 30 }: { gift: LiveGiftCatalogItem; size?: number }) {
  if (gift.emoji) return <Text style={[coin.emoji, { fontSize: size, lineHeight: size + 8 }]}>{gift.emoji}</Text>;
  if (gift.iconUrl) return <Image source={{ uri: gift.iconUrl }} style={{ width: size, height: size, borderRadius: 6 }} resizeMode="contain" />;
  return <Ionicons name="gift-outline" size={size * 0.8} color={c.muted} />;
}

/**
 * Tapping a gift IS the send action — one tap, no separate confirm button.
 * `busy` (set by the caller around the in-flight send) disables the whole
 * grid so a quick double-tap can never fire a second real transaction.
 */
export function LiveGiftPicker({ balance, recipient, enabled, busy, onSend, onRecharge }: {
  balance: number;
  recipient: string;
  enabled: boolean;
  busy: boolean;
  onSend: (gift: LiveGiftCatalogItem) => void;
  onRecharge?: () => void;
}) {
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [gifts, setGifts] = useState<LiveGiftCatalogItem[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setError("");
    getLiveGifts()
      .then((res) => {
        if (active) setGifts(res.gifts);
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "Couldn't load gifts.");
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  useEffect(() => {
    if (!busy) setSendingId(null);
  }, [busy]);

  const tap = (gift: LiveGiftCatalogItem) => {
    if (busy) return;
    if (balance < gift.coinCost) {
      onRecharge?.();
      return;
    }
    setSendingId(gift.id);
    onSend(gift);
  };

  return (
    <>
      <CoinBalance balance={balance} onRecharge={onRecharge} />
      {!enabled ? <Text style={s.body}>{recipient} has paused gifts for now.</Text> : null}
      {gifts === null && !error ? (
        <ActivityIndicator color={c.blue} />
      ) : error ? (
        <View style={{ gap: 10, alignItems: "center" }}>
          <Text style={s.error}>{error}</Text>
          <LiveButton secondary label="Try again" onPress={() => setAttempt((n) => n + 1)} />
        </View>
      ) : !gifts || gifts.length === 0 ? (
        <Text style={s.body}>No gifts available yet.</Text>
      ) : (
        <View style={coin.grid}>
          {gifts.map((g) => {
            const short = balance < g.coinCost;
            const sending = sendingId === g.id;
            return (
              <Pressable
                key={g.id}
                accessibilityRole="button"
                accessibilityLabel={short ? `Recharge to send ${g.name}` : `Send ${g.name} to ${recipient}, ${g.coinCost} coins`}
                accessibilityState={{ disabled: !enabled || busy }}
                disabled={!enabled || busy}
                onPress={() => tap(g)}
                style={[coin.gift, !enabled || busy ? { opacity: 0.4 } : null]}
              >
                <GiftGlyph gift={g} />
                <Text numberOfLines={1} style={coin.giftName}>{g.name}</Text>
                {sending ? (
                  <ActivityIndicator size="small" color={c.red} />
                ) : (
                  <View style={coin.price}>
                    <CoinIcon size={11} />
                    <Text style={[coin.priceText, short ? { color: "#F5B700" } : null]}>{g.coinCost.toLocaleString("en-US")}</Text>
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      )}
      <Text style={[s.body, { fontSize: 11, textAlign: "center" }]}>
        Daily gifting limit: {LIVE_LIMITS.dailyGiftCoins.toLocaleString("en-US")} coins
      </Text>
    </>
  );
}

type RetryAction =
  | { type: "resubmit"; key: string; phone: string }
  | { type: "check"; paymentId: string };

type PurchaseStep =
  | { phase: "packages" }
  | { phase: "phone"; pkg: LiveCoinCatalogPackage; key: string }
  | { phase: "working"; pkg: LiveCoinCatalogPackage; label: string }
  | { phase: "done"; pkg: LiveCoinCatalogPackage; ok: boolean; message: string; retry: RetryAction | null };

export function LiveRecharge({ balance, onDone, onBalanceChange }: {
  balance?: number;
  onDone: () => void;
  onBalanceChange?: (balance: number) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [purchaseEnabled, setPurchaseEnabled] = useState(false);
  const [packages, setPackages] = useState<LiveCoinCatalogPackage[]>([]);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [step, setStep] = useState<PurchaseStep>({ phase: "packages" });
  const [phone, setPhone] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    getLiveCoinPackages()
      .then((res) => {
        if (!active) return;
        setPurchaseEnabled(res.purchaseEnabled);
        setPackages(res.packages);
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "Couldn't load coin packages.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  const refreshWallet = () => {
    getLiveWallet()
      .then((w) => {
        const value = Number(w.balance);
        setWalletBalance(value);
        onBalanceChange?.(value);
      })
      .catch(() => {});
  };

  // Resubmitting with the SAME idempotency key is always safe — the backend
  // never charges twice for a key it has already seen, it just returns that
  // purchase's current state. Re-checking status (not resubmitting) is used
  // whenever we already have a paymentId, since that's the path that can
  // still finalize a payment Paypack has since confirmed.
  const submitCheckout = async (pkg: LiveCoinCatalogPackage, key: string, phoneNumber: string) => {
    setStep({ phase: "working", pkg, label: `Approve the Mobile Money prompt sent to ${phoneNumber}. This can take up to 2 minutes.` });
    try {
      const result = await buyLiveCoins({ packageId: pkg.id, payerPhone: phoneNumber, idempotencyKey: key });
      applyResult(pkg, result, { type: "resubmit", key, phone: phoneNumber });
    } catch (e) {
      setStep({
        phase: "done",
        pkg,
        ok: false,
        message: e instanceof Error ? e.message : "The purchase could not be started.",
        retry: { type: "resubmit", key, phone: phoneNumber },
      });
    }
  };

  const recheckStatus = async (pkg: LiveCoinCatalogPackage, paymentId: string) => {
    setStep({ phase: "working", pkg, label: "Checking your payment status…" });
    try {
      const result = await checkLiveCoinPayment(paymentId);
      applyResult(pkg, result, { type: "check", paymentId });
    } catch (e) {
      setStep({
        phase: "done",
        pkg,
        ok: false,
        message: e instanceof Error ? e.message : "Couldn't check the payment status.",
        retry: { type: "check", paymentId },
      });
    }
  };

  const applyResult = useCallback((
    pkg: LiveCoinCatalogPackage,
    result: Awaited<ReturnType<typeof buyLiveCoins>>,
    onNotDone: RetryAction,
  ) => {
    if (result.status === "succeeded") {
      refreshWallet();
      setStep({ phase: "done", pkg, ok: true, message: `Added ${pkg.coins.toLocaleString("en-US")} coins to your wallet.`, retry: null });
    } else if (result.status === "pending") {
      setStep({
        phase: "done",
        pkg,
        ok: false,
        message: "Still waiting for Mobile Money confirmation. Checking automatically — your coins will appear here as soon as it's approved.",
        retry: result.paymentId ? { type: "check", paymentId: result.paymentId } : onNotDone,
      });
    } else if (result.status === "cancelled") {
      setStep({ phase: "done", pkg, ok: false, message: "Purchase was cancelled.", retry: null });
    } else {
      setStep({ phase: "done", pkg, ok: false, message: result.message, retry: null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // While a purchase is pending, keep re-checking its status in the background every
  // few seconds — the user shouldn't need to tap "Check again" by hand for this to
  // resolve. Stops naturally once the backend returns a terminal status (succeeded,
  // failed, cancelled, or expired after ~10 minutes), since retry becomes null then.
  const stepRef = useRef(step);
  stepRef.current = step;
  const pendingPaymentId = step.phase === "done" && step.retry?.type === "check" ? step.retry.paymentId : null;

  useEffect(() => {
    if (!pendingPaymentId) return;
    const id = setInterval(() => {
      const current = stepRef.current;
      if (current.phase !== "done" || current.retry?.type !== "check" || current.retry.paymentId !== pendingPaymentId) {
        return;
      }
      checkLiveCoinPayment(pendingPaymentId)
        .then((result) => applyResult(current.pkg, result, { type: "check", paymentId: pendingPaymentId }))
        .catch(() => {
          // Transient network hiccup during a background check — the next tick retries.
        });
    }, 4000);
    return () => clearInterval(id);
  }, [pendingPaymentId, applyResult]);

  const startPurchase = async () => {
    if (step.phase !== "phone") return;
    const pkg = step.pkg;
    const trimmedPhone = phone.trim();
    if (!/^\+?\d{9,15}$/.test(trimmedPhone)) {
      setStep({ phase: "done", pkg, ok: false, message: "Enter a valid Mobile Money phone number, e.g. +250789922141.", retry: null });
      return;
    }
    await submitCheckout(pkg, step.key, trimmedPhone);
  };

  const retryNow = () => {
    if (step.phase !== "done" || !step.retry) return;
    if (step.retry.type === "check") {
      void recheckStatus(step.pkg, step.retry.paymentId);
    } else {
      void submitCheckout(step.pkg, step.retry.key, step.retry.phone);
    }
  };

  const reset = () => {
    setPhone("");
    setStep({ phase: "packages" });
  };

  return (
    <>
      {typeof balance === "number" ? <CoinBalance balance={walletBalance ?? balance} /> : null}

      {loading ? (
        <ActivityIndicator color={c.blue} />
      ) : error ? (
        <View style={{ gap: 10, alignItems: "center" }}>
          <Text style={s.error}>{error}</Text>
          <LiveButton secondary label="Try again" onPress={() => setAttempt((n) => n + 1)} />
        </View>
      ) : step.phase === "phone" ? (
        <View style={{ gap: 12 }}>
          <Text style={[s.heading, { fontSize: 16 }]}>
            Buy {step.pkg.coins.toLocaleString("en-US")} coins — {formatCoinPrice(step.pkg.priceMinor, step.pkg.currency)}
          </Text>
          <Text style={s.body}>Enter the Mobile Money (MTN or Airtel) phone number that will approve this payment.</Text>
          <TextInput
            value={phone}
            onChangeText={setPhone}
            placeholder="+250789922141"
            placeholderTextColor={c.muted}
            keyboardType="phone-pad"
            autoFocus
            style={coin.phoneInput}
          />
          <View style={[s.row, { gap: 10 }]}>
            <LiveButton secondary label="Cancel" onPress={reset} />
            <LiveButton label="Send payment request" onPress={() => void startPurchase()} />
          </View>
        </View>
      ) : step.phase === "working" ? (
        <View style={{ gap: 12, alignItems: "center" }}>
          <ActivityIndicator color={c.blue} />
          <Text style={[s.body, { textAlign: "center" }]}>{step.label}</Text>
        </View>
      ) : step.phase === "done" ? (
        <View style={{ gap: 12, alignItems: "center" }}>
          <Ionicons name={step.ok ? "checkmark-circle" : "alert-circle"} size={40} color={step.ok ? "#22C55E" : c.red} />
          <Text style={[s.body, { textAlign: "center" }]}>{step.message}</Text>
          {step.retry?.type === "check" ? (
            <Text style={[s.body, { fontSize: 12, textAlign: "center" }]}>
              Don't start a new purchase — this one is still waiting on Mobile Money and may still go through.
            </Text>
          ) : null}
          <View style={[s.row, { gap: 10 }]}>
            {step.retry ? <LiveButton label={step.retry.type === "check" ? "Check again" : "Try again"} onPress={retryNow} /> : null}
            {step.retry?.type !== "check" ? <LiveButton secondary label="Back to packages" onPress={reset} /> : null}
          </View>
        </View>
      ) : (
        <>
          {packages.length === 0 ? (
            <Text style={s.body}>No coin packages available yet.</Text>
          ) : (
            <View style={coin.packs}>
              {packages.map((p) => (
                <View key={p.id} style={[coin.pack, { opacity: purchaseEnabled ? 1 : 0.6 }]}>
                  {p.badge ? <Text style={coin.popular}>{p.badge.toUpperCase()}</Text> : null}
                  <View style={[s.row, { gap: 5 }]}>
                    <CoinIcon size={16} />
                    <Text style={coin.packCoins}>{p.coins.toLocaleString("en-US")}</Text>
                  </View>
                  <Text style={coin.packPrice}>{formatCoinPrice(p.priceMinor, p.currency)}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Buy ${p.coins} coins for ${formatCoinPrice(p.priceMinor, p.currency)}`}
                    disabled={!purchaseEnabled}
                    onPress={() => setStep({ phase: "phone", pkg: p, key: generatePurchaseIdempotencyKey() })}
                    style={({ pressed }) => [coin.buyBtn, { opacity: purchaseEnabled ? (pressed ? 0.7 : 1) : 0.5 }]}
                  >
                    <Text style={coin.buyBtnText}>Buy</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          )}

          {!purchaseEnabled ? (
            <View style={coin.comingSoon}>
              <Text style={[s.heading, { fontSize: 16 }]}>Coins are coming soon</Text>
              <Text style={s.body}>
                You can't buy coins just yet. We're finishing secure Mobile Money payments (MTN & Airtel). Your balance is 0 coins for now.
              </Text>
              <Text style={[s.label, { marginTop: 4 }]}>What you can do today</Text>
              <Text style={s.body}>
                Watch live streams, go live if you're eligible, join the stage, and browse the coin packages and gifts you'll be able to use soon.
              </Text>
            </View>
          ) : null}
        </>
      )}

      {step.phase === "packages" ? <LiveButton secondary label="Back to gifts" onPress={onDone} /> : null}
    </>
  );
}

type WithdrawStep =
  | { phase: "form" }
  | { phase: "working"; label: string }
  | { phase: "done"; ok: boolean; message: string; pendingRequestId: string | null };

/**
 * Only gift-revenue earnings (host/co-host shares, see LiveEarnings below) are
 * withdrawable here — never purchased/spendable coins, which are a separate
 * balance entirely. The amount entered and shown is always FRW (real money),
 * never a coin count; the backend holds and pays out that exact FRW amount
 * directly against the earnings balance, with no coin conversion involved.
 * Cashed out to a Mobile Money number via the real Paypack payout integration,
 * after admin review (never auto-approves).
 */
export function LiveWithdraw({ onDone }: {
  onDone: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [earnings, setEarnings] = useState<LiveWithdrawalEarnings | null>(null);
  const [history, setHistory] = useState<LiveWithdrawal[] | null>(null);
  const [amount, setAmount] = useState("");
  const [phone, setPhone] = useState("");
  const [key, setKey] = useState(generateWithdrawalIdempotencyKey);
  const [step, setStep] = useState<WithdrawStep>({ phase: "form" });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    Promise.all([getWithdrawalEarnings(), listMyWithdrawals({ pageSize: 10 }).catch(() => null)])
      .then(([res, page]) => {
        if (!active) return;
        setEarnings(res);
        if (page) setHistory(page.items);
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "Couldn't load your withdrawable balance.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  const refreshEarnings = () => {
    getWithdrawalEarnings()
      .then(setEarnings)
      .catch(() => {});
    listMyWithdrawals({ pageSize: 10 })
      .then((page) => setHistory(page.items))
      .catch(() => {});
  };

  const applyResult = useCallback((result: LiveWithdrawal) => {
    if (result.status === "paid") {
      refreshEarnings();
      setStep({ phase: "done", ok: true, message: "Paid out to your Mobile Money number.", pendingRequestId: null });
    } else if (result.status === "rejected") {
      refreshEarnings();
      setStep({ phase: "done", ok: false, message: result.failure_reason ?? "Your withdrawal request was rejected.", pendingRequestId: null });
    } else if (result.status === "failed") {
      refreshEarnings();
      setStep({ phase: "done", ok: false, message: result.failure_reason ?? "The withdrawal could not be completed.", pendingRequestId: null });
    } else if (result.status === "processing") {
      refreshEarnings();
      setStep({ phase: "done", ok: false, message: "Approved — payout to your Mobile Money number is in progress.", pendingRequestId: result.id });
    } else {
      refreshEarnings();
      setStep({ phase: "done", ok: false, message: "Request submitted — waiting for review.", pendingRequestId: result.id });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep checking a submitted request's status in the background, same pattern as
  // LiveRecharge — the user shouldn't need to reopen the wallet to see it resolve.
  const stepRef = useRef(step);
  stepRef.current = step;
  const pendingRequestId = step.phase === "done" ? step.pendingRequestId : null;

  useEffect(() => {
    if (!pendingRequestId) return;
    const id = setInterval(() => {
      const current = stepRef.current;
      if (current.phase !== "done" || current.pendingRequestId !== pendingRequestId) return;
      checkWithdrawalStatus(pendingRequestId)
        .then(applyResult)
        .catch(() => {
          // Transient network hiccup during a background check — the next tick retries.
        });
    }, 5000);
    return () => clearInterval(id);
  }, [pendingRequestId, applyResult]);

  const submit = async () => {
    if (!earnings) return;
    const trimmedAmount = amount.trim();
    if (!/^[1-9]\d*$/.test(trimmedAmount)) {
      setStep({ phase: "done", ok: false, message: "Enter a whole amount in FRW to withdraw.", pendingRequestId: null });
      return;
    }
    const amountRequested = BigInt(trimmedAmount);
    const available = BigInt(earnings.amount_minor);
    if (amountRequested > available) {
      setStep({ phase: "done", ok: false, message: "You don't have that much available to withdraw.", pendingRequestId: null });
      return;
    }
    if (amountRequested < BigInt(earnings.min_withdrawal_minor)) {
      setStep({
        phase: "done",
        ok: false,
        message: `Minimum withdrawal is ${formatCoinPrice(earnings.min_withdrawal_minor, earnings.currency)}.`,
        pendingRequestId: null,
      });
      return;
    }
    const trimmedPhone = phone.trim();
    if (!/^\+?\d{9,15}$/.test(trimmedPhone)) {
      setStep({ phase: "done", ok: false, message: "Enter a valid Mobile Money phone number, e.g. +250789922141.", pendingRequestId: null });
      return;
    }

    setStep({ phase: "working", label: `Requesting a withdrawal to ${trimmedPhone}…` });
    try {
      const result = await requestWithdrawal({ amountMinor: trimmedAmount, phoneNumber: trimmedPhone, idempotencyKey: key });
      applyResult(result);
    } catch (e) {
      setStep({
        phase: "done",
        ok: false,
        message: e instanceof Error ? e.message : "The withdrawal could not be started.",
        pendingRequestId: null,
      });
    }
  };

  const reset = () => {
    setAmount("");
    setPhone("");
    setKey(generateWithdrawalIdempotencyKey());
    setStep({ phase: "form" });
  };

  return (
    <>
      {loading ? (
        <ActivityIndicator color={c.blue} />
      ) : error ? (
        <View style={{ gap: 10, alignItems: "center" }}>
          <Text style={s.error}>{error}</Text>
          <LiveButton secondary label="Try again" onPress={() => setAttempt((n) => n + 1)} />
        </View>
      ) : step.phase === "working" ? (
        <View style={{ gap: 12, alignItems: "center" }}>
          <ActivityIndicator color={c.blue} />
          <Text style={[s.body, { textAlign: "center" }]}>{step.label}</Text>
        </View>
      ) : step.phase === "done" ? (
        <View style={{ gap: 12, alignItems: "center" }}>
          <Ionicons name={step.ok ? "checkmark-circle" : "alert-circle"} size={40} color={step.ok ? "#22C55E" : c.red} />
          <Text style={[s.body, { textAlign: "center" }]}>{step.message}</Text>
          <LiveButton secondary label="Back" onPress={reset} />
        </View>
      ) : earnings ? (
        <View style={{ gap: 14 }}>
          <View style={coin.withdrawStats}>
            <View style={[s.row, { justifyContent: "space-between" }]}>
              <Text style={s.body}>Available to withdraw</Text>
              <Text style={coin.balanceText}>{formatCoinPrice(earnings.amount_minor, earnings.currency)}</Text>
            </View>
            {earnings.pending_amount_minor !== "0" ? (
              <View style={[s.row, { justifyContent: "space-between" }]}>
                <Text style={s.body}>Pending (already requested)</Text>
                <Text style={s.body}>{formatCoinPrice(earnings.pending_amount_minor, earnings.currency)}</Text>
              </View>
            ) : null}
            <View style={[s.row, { justifyContent: "space-between" }]}>
              <Text style={s.body}>Minimum withdrawal</Text>
              <Text style={s.body}>{formatCoinPrice(earnings.min_withdrawal_minor, earnings.currency)}</Text>
            </View>
          </View>

          <View style={{ gap: 6 }}>
            <Text style={s.label}>Amount to withdraw ({earnings.currency})</Text>
            <TextInput
              value={amount}
              onChangeText={(v) => setAmount(v.replace(/[^0-9]/g, ""))}
              placeholder="e.g. 500"
              placeholderTextColor={c.muted}
              keyboardType="number-pad"
              style={coin.phoneInput}
            />
          </View>

          <View style={{ gap: 6 }}>
            <Text style={s.label}>Mobile Money phone number</Text>
            <TextInput
              value={phone}
              onChangeText={setPhone}
              placeholder="+250789922141"
              placeholderTextColor={c.muted}
              keyboardType="phone-pad"
              style={coin.phoneInput}
            />
          </View>

          <View style={[s.row, { gap: 10 }]}>
            <LiveButton secondary label="Cancel" onPress={onDone} />
            <LiveButton label="Request withdrawal" onPress={() => void submit()} />
          </View>

          {history && history.length > 0 ? (
            <View style={{ gap: 8 }}>
              <Text style={s.label}>Withdrawal history</Text>
              {history.map((item) => (
                <View key={item.id} style={[s.row, { justifyContent: "space-between" }]}>
                  <View>
                    <Text style={s.body}>{formatCoinPrice(item.amount_minor, item.currency)}</Text>
                    <Text style={[s.body, { fontSize: 12 }]}>{new Date(item.created_at).toLocaleDateString()}</Text>
                  </View>
                  <Text style={[s.body, { fontSize: 12 }]}>{withdrawalStatusLabel(item.status)}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </>
  );
}

function withdrawalStatusLabel(status: LiveWithdrawal["status"]): string {
  switch (status) {
    case "pending":
      return "Pending review";
    case "processing":
      return "Processing";
    case "paid":
      return "Paid";
    case "rejected":
      return "Rejected";
    case "failed":
      return "Failed";
  }
}

/**
 * Every eligible live gift generates real, withdrawable FRW earnings for its
 * host — solo-hosted sessions included, never just co-hosted ones. This is a
 * view of that earnings balance (see LiveWithdraw above for cashing it out),
 * entirely separate from and never counting purchased/spendable coins.
 */
export function LiveEarnings({ onDone }: { onDone: () => void }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState<LiveMyRevenue | null>(null);

  useEffect(() => {
    let active = true;
    getMyGiftRevenue()
      .then((res) => {
        if (active) setSummary(res);
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "Couldn't load your gift revenue.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <Text style={s.body}>Loading…</Text>;
  if (error) return <Text style={s.error}>{error}</Text>;
  if (!summary || summary.gift_count === 0)
    return (
      <View style={coin.comingSoon}>
        <Text style={s.body}>
          No live gift earnings yet. When viewers send gifts during your live sessions,
          your eligible share of the gift value will appear here.
        </Text>
        <LiveButton secondary label="Done" onPress={onDone} />
      </View>
    );
  return (
    <>
      <View style={coin.withdrawStats}>
        <Text style={s.label}>Total gift earnings</Text>
        <Text style={s.title}>{formatCoinPrice(summary.total_amount_minor, summary.currency)}</Text>
        <Text style={s.body}>
          From {summary.gift_count} gift{summary.gift_count === 1 ? "" : "s"} across{" "}
          {summary.by_session.length} session{summary.by_session.length === 1 ? "" : "s"}
        </Text>
      </View>

      <View style={coin.withdrawStats}>
        <View style={[s.row, { justifyContent: "space-between" }]}>
          <Text style={s.body}>Available to withdraw</Text>
          <Text style={s.body}>{formatCoinPrice(summary.available_amount_minor, summary.currency)}</Text>
        </View>
        {summary.pending_amount_minor !== "0" ? (
          <View style={[s.row, { justifyContent: "space-between" }]}>
            <Text style={s.body}>Pending (already requested)</Text>
            <Text style={s.body}>{formatCoinPrice(summary.pending_amount_minor, summary.currency)}</Text>
          </View>
        ) : null}
        <View style={[s.row, { justifyContent: "space-between" }]}>
          <Text style={s.body}>Paid out so far</Text>
          <Text style={s.body}>{formatCoinPrice(summary.completed_payouts_amount_minor, summary.currency)}</Text>
        </View>
      </View>

      <View style={coin.withdrawStats}>
        <View style={[s.row, { justifyContent: "space-between" }]}>
          <Text style={s.body}>From solo sessions</Text>
          <Text style={s.body}>
            {formatCoinPrice(summary.solo_amount_minor, summary.currency)} · {summary.solo_gift_count} gift
            {summary.solo_gift_count === 1 ? "" : "s"}
          </Text>
        </View>
        <View style={[s.row, { justifyContent: "space-between" }]}>
          <Text style={s.body}>From co-hosted sessions</Text>
          <Text style={s.body}>
            {formatCoinPrice(summary.co_hosted_amount_minor, summary.currency)} · {summary.co_hosted_gift_count} gift
            {summary.co_hosted_gift_count === 1 ? "" : "s"}
          </Text>
        </View>
        <View style={[s.row, { justifyContent: "space-between" }]}>
          <Text style={s.body}>Platform fee</Text>
          <Text style={s.body}>{summary.platform_fee_percent}%</Text>
        </View>
      </View>

      {summary.by_session.length > 0 ? (
        <>
          <Text style={s.eyebrow}>BY SESSION</Text>
          {summary.by_session.map((sess) => (
            <View key={sess.live_room_id} style={s.card}>
              <View style={s.row}>
                <Text style={s.label}>{sess.was_co_hosted ? "Co-hosted" : "Solo"}</Text>
                <Text style={s.body}>{formatCoinPrice(sess.amount_minor, summary.currency)}</Text>
              </View>
              <Text style={s.body}>
                {sess.my_role === "HOST" ? "As host" : "As co-host"} · {sess.gift_count} gift
                {sess.gift_count === 1 ? "" : "s"}
              </Text>
            </View>
          ))}
        </>
      ) : null}

      <Text style={s.eyebrow}>RECENT HISTORY</Text>
      {summary.history.slice(0, 20).map((h) => (
        <View key={h.distribution_id} style={s.card}>
          <View style={s.row}>
            <Text style={s.label}>{h.role === "HOST" ? "As host" : "As co-host"}</Text>
            <Text style={s.body}>{formatCoinPrice(h.amount_minor, summary.currency)}</Text>
          </View>
          <Text style={s.body}>{new Date(h.created_at).toLocaleString()}</Text>
        </View>
      ))}
      <LiveButton secondary label="Done" onPress={onDone} />
    </>
  );
}

const coin = StyleSheet.create({
  balance: { flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: c.raised, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20 },
  balanceText: { color: c.text, fontSize: 15, fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"] },
  recharge: { flexDirection: "row", alignItems: "center", gap: 2, backgroundColor: "#F5B700", paddingLeft: 13, paddingRight: 9, minHeight: 34, borderRadius: 17 },
  rechargeText: { color: "#1A1300", fontSize: 12, fontFamily: "Inter_700Bold" },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 8 },
  gift: { width: "23.5%", alignItems: "center", gap: 3, paddingTop: 10, paddingBottom: 8, borderRadius: 14, borderWidth: 1, borderColor: "transparent" },
  emoji: { fontSize: 30, lineHeight: 38 },
  giftName: { color: c.text, fontSize: 11, fontFamily: "Inter_500Medium", maxWidth: "92%" },
  price: { flexDirection: "row", alignItems: "center", gap: 3, minHeight: 22 },
  priceText: { color: c.muted, fontSize: 10, fontFamily: "Inter_600SemiBold" },
  packs: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10 },
  pack: { width: "31.5%", alignItems: "center", gap: 6, paddingVertical: 14, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.raised },
  packCoins: { color: c.text, fontSize: 16, fontFamily: "Inter_700Bold" },
  packPrice: { color: c.muted, fontSize: 11, fontFamily: "Inter_500Medium" },
  popular: { position: "absolute", top: -8, backgroundColor: c.red, color: "#FFF", fontSize: 8, fontFamily: "Inter_700Bold", letterSpacing: 0.6, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: "hidden" },
  buyBtn: { marginTop: 4, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 12, backgroundColor: c.line },
  buyBtnText: { color: c.muted, fontSize: 11, fontFamily: "Inter_700Bold" },
  comingSoon: { gap: 6, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.raised },
  phoneInput: { borderWidth: 1, borderColor: c.line, backgroundColor: c.raised, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, color: c.text, fontSize: 15, fontFamily: "Inter_500Medium" },
  withdrawStats: { gap: 8, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.raised },
});
