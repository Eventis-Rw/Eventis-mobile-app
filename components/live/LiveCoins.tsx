import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from "react-native";
import {
  getLiveCoinPackages,
  getLiveGifts,
  type LiveCoinCatalogPackage,
  type LiveGiftCatalogItem,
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

export function LiveGiftPicker({ balance, recipient, enabled, busy, onSend, onRecharge }: {
  balance: number;
  recipient: string;
  enabled: boolean;
  busy: boolean;
  onSend: (giftId: string) => void;
  onRecharge: () => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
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
            const active = selected === g.id;
            const short = balance < g.coinCost;
            return (
              <Pressable
                key={g.id}
                accessibilityRole="button"
                accessibilityLabel={`${g.name}, ${g.coinCost} coins`}
                accessibilityState={{ selected: active, disabled: !enabled }}
                disabled={!enabled}
                onPress={() => setSelected(active ? null : g.id)}
                style={[coin.gift, active ? coin.giftActive : null, !enabled ? { opacity: 0.4 } : null]}
              >
                <GiftGlyph gift={g} />
                <Text numberOfLines={1} style={coin.giftName}>{g.name}</Text>
                {active ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={short ? `Recharge to send ${g.name}` : `Send ${g.name} to ${recipient}`}
                    disabled={busy}
                    onPress={() => (short ? onRecharge() : onSend(g.id))}
                    style={[coin.send, { backgroundColor: short ? "#F5B700" : c.red, opacity: busy ? 0.5 : 1 }]}
                  >
                    <Text style={[coin.sendText, short ? { color: "#1A1300" } : null]}>{short ? "Recharge" : "Send"}</Text>
                  </Pressable>
                ) : (
                  <View style={coin.price}>
                    <CoinIcon size={11} />
                    <Text style={coin.priceText}>{g.coinCost.toLocaleString("en-US")}</Text>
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

export function LiveRecharge({ balance, onDone }: {
  balance?: number;
  onDone: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [purchaseEnabled, setPurchaseEnabled] = useState(false);
  const [packages, setPackages] = useState<LiveCoinCatalogPackage[]>([]);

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

  return (
    <>
      {typeof balance === "number" ? <CoinBalance balance={balance} /> : null}

      {loading ? (
        <ActivityIndicator color={c.blue} />
      ) : error ? (
        <View style={{ gap: 10, alignItems: "center" }}>
          <Text style={s.error}>{error}</Text>
          <LiveButton secondary label="Try again" onPress={() => setAttempt((n) => n + 1)} />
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
                  <View style={[coin.buyBtn, { opacity: 0.5 }]}>
                    <Text style={coin.buyBtnText}>Buy</Text>
                  </View>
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

      <LiveButton secondary label="Back to gifts" onPress={onDone} />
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
  giftActive: { borderColor: c.red, backgroundColor: "#EF444418" },
  emoji: { fontSize: 30, lineHeight: 38 },
  giftName: { color: c.text, fontSize: 11, fontFamily: "Inter_500Medium", maxWidth: "92%" },
  price: { flexDirection: "row", alignItems: "center", gap: 3, minHeight: 22 },
  priceText: { color: c.muted, fontSize: 10, fontFamily: "Inter_600SemiBold" },
  send: { minHeight: 22, paddingHorizontal: 12, borderRadius: 11, justifyContent: "center" },
  sendText: { color: "#FFF", fontSize: 11, fontFamily: "Inter_700Bold" },
  packs: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10 },
  pack: { width: "31.5%", alignItems: "center", gap: 6, paddingVertical: 14, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.raised },
  packCoins: { color: c.text, fontSize: 16, fontFamily: "Inter_700Bold" },
  packPrice: { color: c.muted, fontSize: 11, fontFamily: "Inter_500Medium" },
  popular: { position: "absolute", top: -8, backgroundColor: c.red, color: "#FFF", fontSize: 8, fontFamily: "Inter_700Bold", letterSpacing: 0.6, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: "hidden" },
  buyBtn: { marginTop: 4, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 12, backgroundColor: c.line },
  buyBtnText: { color: c.muted, fontSize: 11, fontFamily: "Inter_700Bold" },
  comingSoon: { gap: 6, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.raised },
});
