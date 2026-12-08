import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { useLiveDemo } from "@/hooks/useLiveDemo";
import { useLiveDirectory } from "@/hooks/useLiveDirectory";
import { useOrganiserEvents } from "@/hooks/useOrganiserEvents";
import { getLiveWallet } from "@/services/liveCoinsService";
import { LiveBroadcastEntry } from "./LiveBroadcastEntry";
import { LiveEarnings, LiveRecharge, LiveWithdraw } from "./LiveCoins";
import { LiveDiscovery } from "./LiveDiscovery";
import { liveColors as c, liveStyles as s } from "./LivePrimitives";
import { LiveWatchEntry } from "./LiveWatchEntry";

export default function LiveScreen() {
  const { user } = useAuth();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const shared = useLiveDirectory();
  const { events } = useOrganiserEvents();
  const [hosting, setHosting] = useState(false);
  const [watchId, setWatchId] = useState<string | null>(null);
  const [walletOpen, setWalletOpen] = useState(false);
  const [walletTab, setWalletTab] = useState<"recharge" | "withdraw" | "earnings">("recharge");

  const demo = useLiveDemo(user?.id ?? "guest");
  const [balance, setBalance] = useState(0);

  useEffect(() => {
    let active = true;
    getLiveWallet()
      .then((wallet) => {
        if (active) setBalance(Number(wallet.balance) || 0);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!user) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: c.bg,
          padding: 24,
          justifyContent: "center",
        }}
      >
        <Text style={s.heading}>Sign in to explore Live</Text>
      </View>
    );
  }

  const person = {
    id: user.id,
    name: user.organisation?.name ?? user.username,
    avatar: user.organisation?.logoUrl ?? user.avatarUrl,
  };

  const close = () => {
    setHosting(false);
    setWatchId(null);
    void shared.refresh();
  };

  return (
    <>
      <LiveDiscovery
        rooms={[]}
        busy={false}
        coinBalance={balance}
        onHost={() => setHosting(true)}
        onRoom={(room) => setWatchId(room.id)}
        liveRooms={shared.rooms}
        liveLoading={shared.loading}
        liveError={shared.error}
        onRefresh={() => void shared.refresh()}
        onWatch={(room) => setWatchId(room.id)}
        onWallet={() => {
          setWalletTab("recharge");
          setWalletOpen(true);
        }}
      />

      {hosting ? (
        <LiveBroadcastEntry
          person={person}
          events={events.filter((e) => e.status === "published")}
          onClose={close}
          sampleWallet={demo}
        />
      ) : null}

      {watchId ? (
        <LiveWatchEntry
          id={watchId}
          person={person}
          onClose={close}
          wallet={demo}
        />
      ) : null}

      {/* Coin Recharge Modal */}
      <Modal
        visible={walletOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setWalletOpen(false)}
      >
        <KeyboardAvoidingView style={modalStyles.overlay} behavior="padding" automaticOffset={Platform.OS !== "web"}>
          <Pressable
            style={modalStyles.dismissArea}
            onPress={() => setWalletOpen(false)}
          />
          <View
            style={[
              modalStyles.sheet,
              {
                backgroundColor: isDark ? "#121212" : "#FFFFFF",
                borderColor: isDark ? "rgba(255, 255, 255, 0.1)" : "rgba(0, 0, 0, 0.08)",
              },
            ]}
          >
            <View style={modalStyles.headerRow}>
              <View style={modalStyles.titleGroup}>
                <Text
                  style={[
                    modalStyles.title,
                    { color: isDark ? "#FFFFFF" : "#0F172A" },
                  ]}
                >
                  Coin Wallet
                </Text>
                <Text
                  style={[
                    modalStyles.sub,
                    { color: isDark ? "#9E9AB0" : "#64748B" },
                  ]}
                >
                  Support creators and send gifts during live streams
                </Text>
              </View>
              <Pressable
                onPress={() => setWalletOpen(false)}
                style={[
                  modalStyles.closeBtn,
                  {
                    backgroundColor: isDark
                      ? "rgba(255, 255, 255, 0.08)"
                      : "rgba(0, 0, 0, 0.06)",
                  },
                ]}
              >
                <Ionicons
                  name="close"
                  size={20}
                  color={isDark ? "#C4C1D4" : "#475569"}
                />
              </Pressable>
            </View>

            <View style={modalStyles.tabRow}>
              <Pressable
                onPress={() => setWalletTab("recharge")}
                style={[
                  modalStyles.tabBtn,
                  walletTab === "recharge" ? { backgroundColor: "#F5B700" } : null,
                ]}
              >
                <Text style={[modalStyles.tabText, { color: walletTab === "recharge" ? "#1A1300" : (isDark ? "#C4C1D4" : "#475569") }]}>
                  Recharge
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setWalletTab("withdraw")}
                style={[
                  modalStyles.tabBtn,
                  walletTab === "withdraw" ? { backgroundColor: "#F5B700" } : null,
                ]}
              >
                <Text style={[modalStyles.tabText, { color: walletTab === "withdraw" ? "#1A1300" : (isDark ? "#C4C1D4" : "#475569") }]}>
                  Withdraw
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setWalletTab("earnings")}
                style={[
                  modalStyles.tabBtn,
                  walletTab === "earnings" ? { backgroundColor: "#F5B700" } : null,
                ]}
              >
                <Text style={[modalStyles.tabText, { color: walletTab === "earnings" ? "#1A1300" : (isDark ? "#C4C1D4" : "#475569") }]}>
                  Earnings
                </Text>
              </Pressable>
            </View>

            {walletTab === "recharge" ? (
              <LiveRecharge
                balance={balance}
                onDone={() => setWalletOpen(false)}
                onBalanceChange={setBalance}
              />
            ) : walletTab === "withdraw" ? (
              <LiveWithdraw onDone={() => setWalletOpen(false)} />
            ) : (
              <LiveEarnings onDone={() => setWalletOpen(false)} />
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const modalStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.72)",
    justifyContent: "flex-end",
  },
  dismissArea: {
    flex: 1,
  },
  sheet: {
    backgroundColor: "#121212",
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.1)",
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 36,
    gap: 16,
    maxHeight: "85%",
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  titleGroup: {
    gap: 4,
    flex: 1,
    paddingRight: 10,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 20,
    fontFamily: "Inter_700Bold",
  },
  sub: {
    color: "#9E9AB0",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    lineHeight: 16,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  tabRow: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderRadius: 14,
    padding: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 11,
    alignItems: "center",
  },
  tabText: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
});
