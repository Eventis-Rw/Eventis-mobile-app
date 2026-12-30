import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAuth } from "@/context/AuthContext";
import { useChatOptional } from "@/context/ChatContext";
import { useFindLoveChatOptional } from "@/context/FindLoveChatContext";
import { useTheme } from "@/context/ThemeContext";
import { useLiveDemo } from "@/hooks/useLiveDemo";
import { useLiveDirectory } from "@/hooks/useLiveDirectory";
import { useOrganiserEvents } from "@/hooks/useOrganiserEvents";
import { getLiveWallet, useLiveFeatureFlags } from "@/services/liveCoinsService";
import { formatLiveChatMessage } from "@/utils/liveShareLink";
import { LiveBroadcastEntry } from "./LiveBroadcastEntry";
import { LiveEarnings, LiveRecharge, LiveWithdraw } from "./LiveCoins";
import { LiveDiscovery } from "./LiveDiscovery";
import {
  LivePreviewModal,
  LivePreviewPicker,
  type LivePreviewPreset,
} from "./LivePreviewModal";
import { liveColors as c, liveStyles as s } from "./LivePrimitives";
import { LiveWatchEntry } from "./LiveWatchEntry";

export default function LiveScreen() {
  const { user } = useAuth();
  const { scheme } = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{
    watch?: string;
    fromConv?: string;
    fromLove?: string;
    liveHost?: string;
    liveTitle?: string;
    liveMode?: string;
  }>();
  const chat = useChatOptional();
  const findLoveChat = useFindLoveChatOptional();
  const isDark = scheme === "dark";
  const shared = useLiveDirectory();
  const { events } = useOrganiserEvents();
  const [hosting, setHosting] = useState(false);
  const [watchId, setWatchId] = useState<string | null>(null);
  const handledWatchRef = useRef<string | null>(null);
  const [walletOpen, setWalletOpen] = useState(false);
  const [walletTab, setWalletTab] = useState<"recharge" | "withdraw" | "earnings">("recharge");
  const [previewPickerOpen, setPreviewPickerOpen] = useState(false);
  const [previewPreset, setPreviewPreset] = useState<LivePreviewPreset | null>(null);

  const demo = useLiveDemo(user?.id ?? "guest");
  const { coinsEnabled } = useLiveFeatureFlags();
  const [balance, setBalance] = useState(0);

  // Open a Live directly when tapped from an Eventis chat, group, or FindLove invite card,
  // and record the join in that chat so invites, shares, and joins stay saved in history.
  useEffect(() => {
    const targetRoomId = typeof params.watch === "string" ? params.watch.trim() : "";
    if (!targetRoomId || !user) return;
    const dedupeKey = `${targetRoomId}:${params.fromConv ?? ""}:${params.fromLove ?? ""}`;
    if (handledWatchRef.current === dedupeKey) return;
    handledWatchRef.current = dedupeKey;

    setWatchId(targetRoomId);

    const joinedText = formatLiveChatMessage({
      roomId: targetRoomId,
      hostName:
        (typeof params.liveHost === "string" && params.liveHost.trim()) ||
        "Eventis Live",
      title:
        (typeof params.liveTitle === "string" && params.liveTitle.trim()) ||
        "Live",
      mode: params.liveMode === "voice" ? "voice" : "video",
      intent: "joined",
    });

    if (typeof params.fromConv === "string" && params.fromConv.trim() && chat) {
      void chat.sendMessage(params.fromConv.trim(), joinedText).catch(() => {});
    } else if (
      typeof params.fromLove === "string" &&
      params.fromLove.trim() &&
      findLoveChat
    ) {
      void findLoveChat
        .sendMessage(params.fromLove.trim(), { kind: "text", text: joinedText })
        .catch(() => {});
    }

    router.setParams({
      watch: undefined,
      fromConv: undefined,
      fromLove: undefined,
      liveHost: undefined,
      liveTitle: undefined,
      liveMode: undefined,
    } as never);
  }, [
    params.watch,
    params.fromConv,
    params.fromLove,
    params.liveHost,
    params.liveTitle,
    params.liveMode,
    user,
    chat,
    findLoveChat,
    router,
  ]);

  useEffect(() => {
    if (!coinsEnabled) return;
    let active = true;
    getLiveWallet()
      .then((wallet) => {
        if (active) setBalance(Number(wallet.balance) || 0);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [coinsEnabled]);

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
    name: user.username,
    avatar: user.avatarUrl,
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
        onWallet={
          coinsEnabled
            ? () => {
                setWalletTab("recharge");
                setWalletOpen(true);
              }
            : undefined
        }
      >
        {__DEV__ ? (
          <Pressable
            onPress={() => setPreviewPickerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Preview Live UI mock"
            style={({ pressed }) => [
              modalStyles.previewBtn,
              { opacity: pressed ? 0.72 : 1 },
            ]}
          >
            <Ionicons name="eye-outline" size={14} color="#0A84FF" />
            <Text style={modalStyles.previewBtnText}>Preview All Live Screens</Text>
          </Pressable>
        ) : null}
      </LiveDiscovery>

      {__DEV__ ? (
        <LivePreviewPicker
          visible={previewPickerOpen}
          onClose={() => setPreviewPickerOpen(false)}
          onSelect={(preset) => {
            setPreviewPickerOpen(false);
            setPreviewPreset(preset);
          }}
        />
      ) : null}

      {__DEV__ && previewPreset ? (
        <LivePreviewModal
          key={
            previewPreset.kind === "room"
              ? `${previewPreset.kind}-${previewPreset.mode}-${previewPreset.role}${previewPreset.crowd ? "-crowd" : ""}`
              : previewPreset.kind === "guest-prep"
                ? `${previewPreset.kind}-${previewPreset.mode}`
                : previewPreset.kind
          }
          preset={previewPreset}
          person={person}
          onClose={() => setPreviewPreset(null)}
        />
      ) : null}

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

      {/* Coin Recharge Modal (only mounted when Live coins are enabled) */}
      {coinsEnabled ? (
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
                  walletTab === "recharge" ? { backgroundColor: "#0A84FF" } : null,
                ]}
              >
                <Text style={[modalStyles.tabText, { color: walletTab === "recharge" ? "#FFFFFF" : (isDark ? "#C4C1D4" : "#475569") }]}>
                  Recharge
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setWalletTab("withdraw")}
                style={[
                  modalStyles.tabBtn,
                  walletTab === "withdraw" ? { backgroundColor: "#0A84FF" } : null,
                ]}
              >
                <Text style={[modalStyles.tabText, { color: walletTab === "withdraw" ? "#FFFFFF" : (isDark ? "#C4C1D4" : "#475569") }]}>
                  Withdraw
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setWalletTab("earnings")}
                style={[
                  modalStyles.tabBtn,
                  walletTab === "earnings" ? { backgroundColor: "#0A84FF" } : null,
                ]}
              >
                <Text style={[modalStyles.tabText, { color: walletTab === "earnings" ? "#FFFFFF" : (isDark ? "#C4C1D4" : "#475569") }]}>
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
      ) : null}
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
  previewBtn: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "rgba(10, 132, 255, 0.10)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.30)",
    marginBottom: 8,
  },
  previewBtnText: {
    color: "#0A84FF",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
});
