import { Ionicons } from "@expo/vector-icons";
import NetInfo from "@react-native-community/netinfo";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { EventisHeader } from "@/components/EventisHeader";
import { useAuth } from "@/context/AuthContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import {
  clearSavedScannerSession,
  getSavedScannerSession,
  joinDoorScanner,
  listOfflineQueuedScans,
  normalizeGateInviteInput,
  refreshScannerSession,
  scannerScanAtGate,
  switchScannerGate,
  syncOfflineGateScans,
  type EventGateRecord,
  type GateScanMode,
  type GateScanResult,
  type SavedScannerSession,
} from "@/services/gateCheckInService";
import { ApiError } from "@/utils/apiClient";
import {
  hapticLight,
  hapticRefreshDone,
  hapticTick,
  hapticWarning,
} from "@/utils/haptics";

interface RecentScanItem {
  id: string;
  at: string;
  result: GateScanResult;
  rawCode: string;
}

function formatTimeShort(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatCodeInput(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  if (cleaned.length <= 4) return cleaned;
  return `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
}

/**
 * Zero-Friction Eventis Door Scanner Mode.
 *
 * Works for ANY usher (guest OR signed-in user — zero organiser password sharing):
 *  1. Enter 8-char invite code (e.g. GT7K-2M9P) or scan organiser's Staff Invite QR
 *  2. Locks cleanly into rapid camera scanning for the assigned gate (1 to 50+ gates)
 *  3. Full-screen Green / Amber (Wrong Gate) / Blue (Re-entry Out) / Red (Duplicate) flashes
 *  4. Automatic offline queue & sync when venue Wi-Fi/4G drops
 */
export default function DoorScannerScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string }>();
  const insets = useAppSafeAreaInsets();
  const { user } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();

  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState<SavedScannerSession | null>(null);

  // Join form state
  const [inviteCode, setInviteCode] = useState(() =>
    params.code ? formatCodeInput(params.code) : "",
  );
  const [staffName, setStaffName] = useState(() => {
    return (user?.username || "").trim();
  });
  const [joining, setJoining] = useState(false);
  const [inviteScannerOpen, setInviteScannerOpen] = useState(false);

  // Active door scanner state
  const [scanMode, setScanMode] = useState<GateScanMode>("check_in");
  const [torchOn, setTorchOn] = useState(false);
  const [manualCode, setManualCode] = useState("");
  const [flashResult, setFlashResult] = useState<GateScanResult | null>(null);
  const [shiftScanCount, setShiftScanCount] = useState(0);
  const [recentScans, setRecentScans] = useState<RecentScanItem[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [gatePickerOpen, setGatePickerOpen] = useState(false);
  const [gateSearch, setGateSearch] = useState("");
  const [isOnline, setIsOnline] = useState(true);
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);
  const [syncingOffline, setSyncingOffline] = useState(false);

  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshOfflineCount = useCallback(async (eventId?: string) => {
    const q = await listOfflineQueuedScans();
    const count = eventId ? q.filter((i) => i.eventId === eventId).length : q.length;
    setPendingOfflineCount(count);
  }, []);

  // Load persisted scanner session on mount
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const saved = await getSavedScannerSession();
        if (saved && active) {
          setSession(saved);
          setShiftScanCount(saved.session.scansCount ?? 0);
          await refreshOfflineCount(saved.event.eventId);
          // Silently verify session is still valid & pull updated gate statuses
          try {
            const fresh = await refreshScannerSession();
            if (fresh && active) {
              setSession(fresh);
              setShiftScanCount(fresh.session.scansCount ?? 0);
            }
          } catch (err) {
            if (err instanceof ApiError && err.status === 401 && active) {
              await clearSavedScannerSession();
              setSession(null);
            }
          }
        }
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, [refreshOfflineCount]);

  // Pre-fill code if navigated via deep link
  useEffect(() => {
    if (params.code) {
      const normalized = normalizeGateInviteInput(params.code);
      setInviteCode(normalized ?? formatCodeInput(params.code));
    }
  }, [params.code]);

  // Monitor network connectivity and auto-sync queued offline scans when back online
  const handleSyncOffline = useCallback(async () => {
    if (!session || syncingOffline) return;
    setSyncingOffline(true);
    try {
      const res = await syncOfflineGateScans(session);
      setPendingOfflineCount(res.remaining);
      if (res.synced > 0) {
        hapticRefreshDone();
      }
    } catch {
      // Keep queue safely stored until signal stabilizes
    } finally {
      setSyncingOffline(false);
    }
  }, [session, syncingOffline]);

  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      setIsOnline(online);
      if (online && session && pendingOfflineCount > 0) {
        void handleSyncOffline();
      }
    });
    return () => unsub();
  }, [session, pendingOfflineCount, handleSyncOffline]);

  // Auto-request camera permission when entering scanner mode
  useEffect(() => {
    if (session && Platform.OS !== "web" && permission && !permission.granted && permission.canAskAgain) {
      void requestPermission();
    }
  }, [session, permission, requestPermission]);

  const handleJoin = async (overrideCode?: string) => {
    const raw = (overrideCode ?? inviteCode).trim();
    if (!raw) {
      Alert.alert("Enter Invite Code", "Type the 8-character code from your event organiser or scan the Staff Invite QR.");
      return;
    }
    setJoining(true);
    try {
      const joined = await joinDoorScanner({
        inviteCode: raw,
        staffName: staffName.trim() || "Door Usher",
      });
      hapticRefreshDone();
      setSession(joined);
      setShiftScanCount(joined.session.scansCount ?? 0);
      await refreshOfflineCount(joined.event.eventId);
      if (Platform.OS !== "web" && !permission?.granted) {
        await requestPermission();
      }
    } catch (err) {
      hapticWarning();
      Alert.alert(
        "Could not join door team",
        err instanceof Error ? err.message : "Check the invite code and try again.",
      );
    } finally {
      setJoining(false);
    }
  };

  const handleLeaveShift = () => {
    const leaveNow = async () => {
      await clearSavedScannerSession();
      setSession(null);
      setFlashResult(null);
      setRecentScans([]);
      setScanMode("check_in");
    };

    if (pendingOfflineCount > 0) {
      Alert.alert(
        `${pendingOfflineCount} offline scans pending`,
        "Sync them before leaving if possible, or leave now (they stay saved on this phone until synced).",
        [
          { text: "Stay", style: "cancel" },
          { text: "Leave Shift", style: "destructive", onPress: () => void leaveNow() },
        ],
      );
      return;
    }

    Alert.alert("End door scanner shift?", "You can rejoin anytime with an active organiser invite code.", [
      { text: "Cancel", style: "cancel" },
      { text: "Leave Shift", style: "destructive", onPress: () => void leaveNow() },
    ]);
  };

  const handleSelectGate = async (gate: EventGateRecord | null) => {
    if (!session) return;
    hapticTick();
    setGatePickerOpen(false);
    try {
      const updated = await switchScannerGate(gate ? gate.id : null);
      setSession(updated);
      if (!updated.activeGate?.allowReentry) {
        setScanMode("check_in");
      }
    } catch (err) {
      hapticWarning();
      Alert.alert(
        "Cannot switch entrance",
        err instanceof Error ? err.message : "This invite may be locked to your assigned gate.",
      );
    }
  };

  const showFlash = useCallback((result: GateScanResult) => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    setFlashResult(result);
    const delay =
      result.outcome === "wrong_gate" || result.outcome === "already_checked_in"
        ? 3000
        : 1800;
    flashTimerRef.current = setTimeout(() => {
      setFlashResult(null);
    }, delay);
  }, []);

  const handleProcessTicketScan = useCallback(
    async (raw: string) => {
      if (!session) return;
      const cleaned = raw.trim();
      if (!cleaned) return;

      const now = Date.now();
      if (
        lastScanRef.current.code === cleaned &&
        now - lastScanRef.current.at < 2_200
      ) {
        return;
      }
      lastScanRef.current = { code: cleaned, at: now };

      try {
        const result = await scannerScanAtGate({
          session,
          rawQrOrCode: cleaned,
          gateId: session.activeGate?.id ?? null,
          mode: scanMode,
        });

        if (result.outcome === "checked_in" || result.outcome === "checked_out") {
          hapticRefreshDone();
          setShiftScanCount((c) => c + 1);
        } else {
          hapticWarning();
        }

        if (result.offlineQueued) {
          await refreshOfflineCount(session.event.eventId);
        }

        showFlash(result);
        setRecentScans((prev) => [
          {
            id: `${now}_${Math.random().toString(36).slice(2, 6)}`,
            at: new Date().toISOString(),
            result,
            rawCode: result.pass?.ticketCode || result.ticketCode || cleaned.slice(0, 24),
          },
          ...prev.slice(0, 29),
        ]);
      } catch (err) {
        hapticWarning();
        if (err instanceof ApiError && err.status === 401) {
          await clearSavedScannerSession();
          setSession(null);
          Alert.alert(
            "Session Revoked",
            err.message || "The organiser revoked or ended this door scanner session.",
          );
          return;
        }
        Alert.alert(
          "Scan Error",
          err instanceof Error ? err.message : "Could not verify ticket.",
        );
      }
    },
    [session, scanMode, refreshOfflineCount, showFlash],
  );

  const filteredAllowedGates = useMemo(() => {
    const list = session?.allowedGates ?? [];
    const q = gateSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.code.toLowerCase().includes(q) ||
        (g.zoneLabel?.toLowerCase().includes(q) ?? false),
    );
  }, [session?.allowedGates, gateSearch]);

  if (booting) {
    return (
      <View style={styles.bootWrap}>
        <ActivityIndicator color="#F5B82E" size="large" />
      </View>
    );
  }

  // =========================================================================
  // VIEW 1: ZERO-FRICTION JOIN SCREEN
  // =========================================================================
  if (!session) {
    return (
      <View style={styles.root}>
        <EventisHeader
          title="Door Scanner"
          align="center"
          onBack={() => router.back()}
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={{ flex: 1 }}
        >
          <ScrollView
            contentContainerStyle={[
              styles.joinContent,
              { paddingBottom: Math.max(insets.bottom, 24) + 24 },
            ]}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.heroIconRing}>
              <Ionicons name="scan-outline" size={34} color="#F5B82E" />
            </View>
            <Text style={styles.joinTitle}>Join Event Door Team</Text>
            <Text style={styles.joinSub}>
              Enter the 8-character invite code from your event organiser or scan their Staff Invite QR. No organiser password required.
            </Text>

            <Pressable
              onPress={async () => {
                hapticLight();
                if (Platform.OS !== "web" && !permission?.granted) {
                  await requestPermission();
                }
                setInviteScannerOpen(true);
              }}
              style={({ pressed }) => [
                styles.scanInviteBtn,
                pressed && { opacity: 0.86 },
              ]}
            >
              <Ionicons name="qr-code-outline" size={20} color="#F5B82E" />
              <Text style={styles.scanInviteBtnText}>Scan Organiser Staff QR</Text>
            </Pressable>

            <View style={styles.orRow}>
              <View style={styles.orLine} />
              <Text style={styles.orText}>OR ENTER CODE</Text>
              <View style={styles.orLine} />
            </View>

            <View style={styles.formCard}>
              <Text style={styles.fieldLabel}>Invite Code</Text>
              <TextInput
                value={inviteCode}
                onChangeText={(txt) => setInviteCode(formatCodeInput(txt))}
                placeholder="GT7K-2M9P"
                placeholderTextColor="rgba(255,255,255,0.32)"
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={9}
                style={styles.codeInput}
              />

              <Text style={[styles.fieldLabel, { marginTop: 14 }]}>
                Your Name (shown on door audit log)
              </Text>
              <TextInput
                value={staffName}
                onChangeText={setStaffName}
                placeholder="e.g. Jean Claude"
                placeholderTextColor="rgba(255,255,255,0.35)"
                autoCapitalize="words"
                style={styles.nameInput}
              />

              <Pressable
                onPress={() => void handleJoin()}
                disabled={joining}
                style={({ pressed }) => [
                  styles.joinBtn,
                  (pressed || joining) && { opacity: 0.85 },
                ]}
              >
                {joining ? (
                  <ActivityIndicator color="#141108" />
                ) : (
                  <>
                    <Ionicons name="enter-outline" size={18} color="#141108" />
                    <Text style={styles.joinBtnText}>Start Door Scanning</Text>
                  </>
                )}
              </Pressable>
            </View>

            <View style={styles.securityNote}>
              <Ionicons
                name="shield-checkmark-outline"
                size={16}
                color="#34D399"
              />
              <Text style={styles.securityNoteText}>
                Scoped access: This phone can only validate tickets for the assigned event and automatically expires after the event ends.
              </Text>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>

        {/* STAFF INVITE QR SCANNER MODAL */}
        <Modal
          visible={inviteScannerOpen}
          animationType="slide"
          onRequestClose={() => setInviteScannerOpen(false)}
        >
          <View style={styles.scannerRoot}>
            {Platform.OS !== "web" && permission?.granted ? (
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={({ data }) => {
                  if (!data) return;
                  const normalized = normalizeGateInviteInput(data);
                  if (!normalized) return;
                  hapticRefreshDone();
                  setInviteScannerOpen(false);
                  setInviteCode(normalized);
                  void handleJoin(normalized);
                }}
              />
            ) : (
              <View style={styles.cameraFallback}>
                <Text style={styles.cameraFallbackTitle}>
                  Camera permission is needed to scan the organiser QR.
                </Text>
              </View>
            )}
            <View style={[styles.topHud, { paddingTop: insets.top + 10 }]}>
              <Pressable
                onPress={() => setInviteScannerOpen(false)}
                style={styles.circleBtn}
              >
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </Pressable>
              <Text style={styles.hudTitle}>Scan Staff Invite QR</Text>
              <View style={{ width: 40 }} />
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  // =========================================================================
  // VIEW 2: LOCKED HIGH-SPEED DOOR SCANNER MODE
  // =========================================================================
  const canSwitchGate = !session.invite.gateId && session.allowedGates.length > 1;
  const activeGateName = session.activeGate?.name ?? "All Entrances";
  const allowReentry = Boolean(session.activeGate?.allowReentry);

  return (
    <View style={styles.scannerRoot}>
      {Platform.OS !== "web" && permission?.granted ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torchOn}
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={({ data }) => {
            if (data) void handleProcessTicketScan(data);
          }}
        />
      ) : (
        <View style={styles.cameraFallback}>
          <Ionicons name="camera-outline" size={44} color="rgba(255,255,255,0.4)" />
          <Text style={styles.cameraFallbackTitle}>
            {Platform.OS === "web"
              ? "Use manual ticket code entry on web"
              : "Camera access required for door scanning"}
          </Text>
          {Platform.OS !== "web" ? (
            <Pressable
              onPress={() => void requestPermission()}
              style={styles.grantBtn}
            >
              <Text style={styles.grantBtnText}>Allow Camera</Text>
            </Pressable>
          ) : null}
        </View>
      )}

      {/* TOP HUD */}
      <View style={[styles.topHudStack, { paddingTop: insets.top + 8 }]}>
        <View style={styles.topHud}>
          <Pressable
            onPress={() => router.back()}
            style={styles.circleBtn}
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
          </Pressable>

          <Pressable
            onPress={() => {
              if (canSwitchGate) {
                hapticLight();
                setGatePickerOpen(true);
              }
            }}
            style={styles.gateSelectorPill}
          >
            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor:
                    session.activeGate?.status === "paused"
                      ? "#F59E0B"
                      : isOnline
                        ? "#34D399"
                        : "#F59E0B",
                },
              ]}
            />
            <View style={{ flexShrink: 1 }}>
              <Text style={styles.hudEventTitle} numberOfLines={1}>
                {session.event.title}
              </Text>
              <Text style={styles.hudGateSub} numberOfLines={1}>
                {activeGateName}
                {session.activeGate?.zoneLabel
                  ? ` · ${session.activeGate.zoneLabel}`
                  : ""}
              </Text>
            </View>
            {canSwitchGate ? (
              <Ionicons name="chevron-down" size={16} color="#F5B82E" />
            ) : null}
          </Pressable>

          <Pressable
            onPress={() => {
              hapticTick();
              setTorchOn((t) => !t);
            }}
            style={[styles.circleBtn, torchOn && { backgroundColor: "#F5B82E" }]}
          >
            <Ionicons
              name={torchOn ? "flashlight" : "flashlight-outline"}
              size={19}
              color={torchOn ? "#141108" : "#FFFFFF"}
            />
          </Pressable>
        </View>

        {/* Secondary HUD Pills: Offline Sync + Entry/Exit Mode */}
        <View style={styles.hudChipRow}>
          {!isOnline || pendingOfflineCount > 0 ? (
            <Pressable
              onPress={() => void handleSyncOffline()}
              style={styles.offlineChip}
            >
              <Ionicons
                name={isOnline ? "cloud-upload-outline" : "cloud-offline-outline"}
                size={14}
                color="#F59E0B"
              />
              <Text style={styles.offlineChipText}>
                {!isOnline
                  ? `Offline Mode · ${pendingOfflineCount} queued`
                  : syncingOffline
                    ? "Syncing offline scans…"
                    : `Tap to sync ${pendingOfflineCount} offline`}
              </Text>
            </Pressable>
          ) : null}

          {allowReentry ? (
            <View style={styles.modeToggle}>
              <Pressable
                onPress={() => {
                  hapticTick();
                  setScanMode("check_in");
                }}
                style={[
                  styles.modeBtn,
                  scanMode === "check_in" && styles.modeBtnActiveIn,
                ]}
              >
                <Text
                  style={[
                    styles.modeBtnText,
                    scanMode === "check_in" && { color: "#141108" },
                  ]}
                >
                  ENTRY IN
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  hapticTick();
                  setScanMode("check_out");
                }}
                style={[
                  styles.modeBtn,
                  scanMode === "check_out" && styles.modeBtnActiveOut,
                ]}
              >
                <Text
                  style={[
                    styles.modeBtnText,
                    scanMode === "check_out" && { color: "#0B1626" },
                  ]}
                >
                  RE-ENTRY OUT
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      </View>

      {/* CENTER VIEWFINDER */}
      <View pointerEvents="none" style={styles.viewfinderWrap}>
        <View style={styles.viewfinderBox}>
          <View style={[styles.corner, styles.cornerTL]} />
          <View style={[styles.corner, styles.cornerTR]} />
          <View style={[styles.corner, styles.cornerBL]} />
          <View style={[styles.corner, styles.cornerBR]} />
        </View>
        <Text style={styles.viewfinderHint}>
          {scanMode === "check_out"
            ? "Scan guest pass to mark EXIT for re-entry"
            : `Ready at ${activeGateName} — Point at Eventis QR`}
        </Text>
      </View>

      {/* INSTANT FULL-CONTRAST FLASH FEEDBACK */}
      {flashResult ? (
        <Pressable
          onPress={() => setFlashResult(null)}
          style={[
            styles.flashOverlay,
            { backgroundColor: flashTheme(flashResult).bg },
          ]}
        >
          <View
            style={[
              styles.flashIconCircle,
              { borderColor: flashTheme(flashResult).accent },
            ]}
          >
            <Ionicons
              name={flashTheme(flashResult).icon}
              size={52}
              color={flashTheme(flashResult).accent}
            />
          </View>
          <Text
            style={[
              styles.flashHeadline,
              { color: flashTheme(flashResult).accent },
            ]}
          >
            {flashTheme(flashResult).headline}
          </Text>
          {flashResult.pass?.attendeeName ? (
            <Text style={styles.flashGuestName}>
              {flashResult.pass.attendeeName}
            </Text>
          ) : null}
          {flashResult.pass &&
          (flashResult.pass.sectionName ||
            flashResult.pass.tableLabel ||
            flashResult.pass.seatLabel ||
            flashResult.pass.paymentStatus) ? (
            <View style={styles.flashSeatChips}>
              {flashResult.pass.paymentStatus ? (
                <View style={styles.flashSeatChip}>
                  <Text style={styles.flashSeatChipText}>
                    PAY: {flashResult.pass.paymentStatus.toUpperCase()}
                  </Text>
                </View>
              ) : null}
              {flashResult.pass.sectionName ? (
                <View style={styles.flashSeatChip}>
                  <Text style={styles.flashSeatChipText}>
                    SEC: {flashResult.pass.sectionName}
                  </Text>
                </View>
              ) : null}
              {flashResult.pass.tableLabel ? (
                <View style={styles.flashSeatChip}>
                  <Text style={styles.flashSeatChipText}>
                    TABLE: {flashResult.pass.tableLabel}
                  </Text>
                </View>
              ) : null}
              {flashResult.pass.seatLabel || flashResult.pass.rowLabel ? (
                <View style={styles.flashSeatChip}>
                  <Text style={styles.flashSeatChipText}>
                    SEAT: {flashResult.pass.seatLabel || `Row ${flashResult.pass.rowLabel}`}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
          <Text style={styles.flashDetail}>
            {flashTheme(flashResult).detail}
          </Text>
          {flashResult.outcome === "wrong_gate" &&
          flashResult.suggestedGates.length > 0 ? (
            <View style={styles.redirectPill}>
              <Text style={styles.redirectLabel}>DIRECT GUEST TO</Text>
              <Text style={styles.redirectGates}>
                {flashResult.suggestedGates
                  .map((g) => (g.zoneLabel ? `${g.zoneLabel} (${g.name})` : g.name))
                  .join("  ·  ")}
              </Text>
            </View>
          ) : null}
          <Text style={styles.flashTapHint}>Tap anywhere to scan next</Text>
        </Pressable>
      ) : null}

      {/* BOTTOM BAR: SHIFT COUNTER + MANUAL CODE + LEAVE */}
      <View
        style={[
          styles.bottomBar,
          { paddingBottom: Math.max(insets.bottom, 14) + 8 },
        ]}
      >
        <View style={styles.shiftMetaRow}>
          <Pressable
            onPress={() => setHistoryOpen(true)}
            style={styles.shiftPill}
          >
            <Ionicons name="checkmark-done-outline" size={15} color="#34D399" />
            <Text style={styles.shiftPillText}>
              {session.session.staffName} · {shiftScanCount} scanned
            </Text>
          </Pressable>
          <Pressable onPress={handleLeaveShift} style={styles.leaveBtn}>
            <Text style={styles.leaveBtnText}>End Shift</Text>
          </Pressable>
        </View>

        <View style={styles.manualRow}>
          <TextInput
            value={manualCode}
            onChangeText={setManualCode}
            placeholder="Manual code (EVT-…)"
            placeholderTextColor="rgba(255,255,255,0.45)"
            autoCapitalize="characters"
            style={styles.manualInput}
            onSubmitEditing={() => {
              void handleProcessTicketScan(manualCode);
              setManualCode("");
            }}
          />
          <Pressable
            onPress={() => {
              void handleProcessTicketScan(manualCode);
              setManualCode("");
            }}
            style={styles.manualSubmit}
          >
            <Text style={styles.manualSubmitText}>Verify</Text>
          </Pressable>
        </View>
      </View>

      {/* GATE SWITCHER MODAL (for 50-gate deployments) */}
      <Modal
        visible={gatePickerOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setGatePickerOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalSheet,
              { paddingBottom: Math.max(insets.bottom, 16) + 12 },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Your Entrance</Text>
              <Pressable onPress={() => setGatePickerOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </Pressable>
            </View>
            {session.allowedGates.length > 6 ? (
              <TextInput
                value={gateSearch}
                onChangeText={setGateSearch}
                placeholder="Search gate number or zone…"
                placeholderTextColor="rgba(255,255,255,0.4)"
                style={styles.modalSearch}
              />
            ) : null}
            <FlatList
              data={filteredAllowedGates}
              keyExtractor={(g) => g.id}
              style={{ maxHeight: 380 }}
              renderItem={({ item }) => {
                const selected = session.activeGate?.id === item.id;
                return (
                  <Pressable
                    onPress={() => void handleSelectGate(item)}
                    style={[
                      styles.gatePickRow,
                      selected && styles.gatePickRowActive,
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.gatePickName}>
                        {item.name} · {item.code}
                      </Text>
                      <Text style={styles.gatePickSub}>
                        {item.zoneLabel || "General Entrance"}
                        {item.allowReentry ? " · Re-entry enabled" : ""}
                      </Text>
                    </View>
                    {selected ? (
                      <Ionicons
                        name="checkmark-circle"
                        size={20}
                        color="#F5B82E"
                      />
                    ) : null}
                  </Pressable>
                );
              }}
            />
          </View>
        </View>
      </Modal>

      {/* RECENT SCANS DRAWER */}
      <Modal
        visible={historyOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setHistoryOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalSheet,
              { paddingBottom: Math.max(insets.bottom, 16) + 12 },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                Recent Scans ({recentScans.length})
              </Text>
              <Pressable onPress={() => setHistoryOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </Pressable>
            </View>
            <FlatList
              data={recentScans}
              keyExtractor={(item) => item.id}
              style={{ maxHeight: 380 }}
              ListEmptyComponent={
                <Text style={styles.emptyHistory}>No scans yet this shift.</Text>
              }
              renderItem={({ item }) => {
                const theme = flashTheme(item.result);
                return (
                  <View style={styles.historyRow}>
                    <Ionicons name={theme.icon} size={18} color={theme.accent} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.historyName}>
                        {item.result.pass?.attendeeName || item.rawCode}
                      </Text>
                      <Text style={styles.historySub}>
                        {theme.headline} · {formatTimeShort(item.at)}
                      </Text>
                    </View>
                  </View>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

function flashTheme(result: GateScanResult): {
  bg: string;
  accent: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  headline: string;
  detail: string;
} {
  switch (result.outcome) {
    case "checked_in":
      return {
        bg: "rgba(6, 78, 59, 0.96)",
        accent: "#34D399",
        icon: "checkmark-circle",
        headline: result.offlineQueued
          ? "VALID · OFFLINE"
          : result.isReentry
            ? "RE-ENTRY ADMITTED"
            : "VALID · ADMIT",
        detail: [
          result.pass?.tierName,
          result.pass?.sectionName ? `Sec ${result.pass.sectionName}` : null,
          result.pass?.tableLabel ? `Table ${result.pass.tableLabel}` : null,
          result.pass?.seatLabel ? `Seat ${result.pass.seatLabel}` : null,
          result.pass?.ticketCode || result.ticketCode,
        ]
          .filter(Boolean)
          .join("  ·  "),
      };
    case "checked_out":
      return {
        bg: "rgba(12, 35, 64, 0.96)",
        accent: "#38BDF8",
        icon: "exit-outline",
        headline: "CHECKED OUT",
        detail: `${result.pass?.ticketCode || result.ticketCode || ""} · Eligible to re-enter`,
      };
    case "wrong_gate":
      return {
        bg: "rgba(69, 26, 3, 0.96)",
        accent: "#F59E0B",
        icon: "swap-horizontal",
        headline: "WRONG ENTRANCE",
        detail: `${result.pass?.tierName ?? "Ticket"} is not assigned to this door (pass was NOT consumed).`,
      };
    case "already_checked_in":
      return {
        bg: "rgba(69, 10, 10, 0.96)",
        accent: "#F87171",
        icon: "close-circle",
        headline: "ALREADY SCANNED",
        detail: result.previousGateName
          ? `Already used at ${result.previousGateName}${result.pass?.checkedInAt ? ` · ${formatTimeShort(result.pass.checkedInAt)}` : ""}`
          : `Already checked in${result.pass?.checkedInAt ? ` at ${formatTimeShort(result.pass.checkedInAt)}` : ""}`,
      };
    case "gate_paused":
      return {
        bg: "rgba(69, 26, 3, 0.96)",
        accent: "#F59E0B",
        icon: "pause-circle",
        headline: "ENTRANCE PAUSED",
        detail: "This entrance was paused by the organiser. Re-open it in Doors & Staff.",
      };
    case "not_checked_in":
      return {
        bg: "rgba(69, 26, 3, 0.96)",
        accent: "#F59E0B",
        icon: "alert-circle",
        headline: "NOT INSIDE YET",
        detail: "Switch to ENTRY IN mode to check this guest in first.",
      };
    case "cancelled":
      return {
        bg: "rgba(69, 10, 10, 0.96)",
        accent: "#F87171",
        icon: "ban",
        headline: "CANCELLED TICKET",
        detail: "This pass has been cancelled and cannot be admitted.",
      };
    case "wrong_event":
      return {
        bg: "rgba(69, 10, 10, 0.96)",
        accent: "#F87171",
        icon: "close-circle",
        headline: "WRONG EVENT",
        detail: `Pass ${result.ticketCode || ""} belongs to a different Eventis event.`,
      };
    case "invalid_signature":
      return {
        bg: "rgba(69, 10, 10, 0.96)",
        accent: "#F87171",
        icon: "shield-outline",
        headline: "FAKE / TAMPERED QR",
        detail: "Cryptographic signature failed verification.",
      };
    case "expired":
      return {
        bg: "rgba(69, 10, 10, 0.96)",
        accent: "#F87171",
        icon: "time-outline",
        headline: "EXPIRED PASS",
        detail: "This QR pass signature has expired.",
      };
    default:
      return {
        bg: "rgba(69, 10, 10, 0.96)",
        accent: "#F87171",
        icon: "help-circle",
        headline: "INVALID PASS",
        detail: "Ticket code not found for this event.",
      };
  }
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#08080A" },
  bootWrap: {
    flex: 1,
    backgroundColor: "#08080A",
    alignItems: "center",
    justifyContent: "center",
  },
  joinContent: {
    paddingHorizontal: 20,
    paddingTop: 22,
    alignItems: "center",
    gap: 14,
  },
  heroIconRing: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "rgba(245, 184, 46, 0.14)",
    borderWidth: 1.5,
    borderColor: "rgba(245, 184, 46, 0.36)",
    alignItems: "center",
    justifyContent: "center",
  },
  joinTitle: {
    color: "#FFFFFF",
    fontSize: 22,
    fontFamily: "Inter_800ExtraBold",
    textAlign: "center",
  },
  joinSub: {
    color: "rgba(255,255,255,0.62)",
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
  },
  scanInviteBtn: {
    width: "100%",
    height: 50,
    borderRadius: 14,
    backgroundColor: "rgba(245, 184, 46, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.4)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
  },
  scanInviteBtnText: {
    color: "#F5B82E",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  orRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginVertical: 2,
  },
  orLine: { flex: 1, height: 1, backgroundColor: "rgba(255,255,255,0.1)" },
  orText: {
    color: "rgba(255,255,255,0.4)",
    fontSize: 11,
    letterSpacing: 1,
    fontFamily: "Inter_700Bold",
  },
  formCard: {
    width: "100%",
    backgroundColor: "#131317",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    padding: 16,
  },
  fieldLabel: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 12.5,
    marginBottom: 6,
    fontFamily: "Inter_600SemiBold",
  },
  codeInput: {
    height: 54,
    borderRadius: 12,
    backgroundColor: "#1B1B22",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.35)",
    color: "#F5B82E",
    fontSize: 22,
    letterSpacing: 3,
    textAlign: "center",
    fontFamily: "Inter_800ExtraBold",
  },
  nameInput: {
    height: 46,
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: "#1B1B22",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_500Medium",
  },
  joinBtn: {
    marginTop: 18,
    height: 50,
    borderRadius: 13,
    backgroundColor: "#F5B82E",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  joinBtnText: {
    color: "#141108",
    fontSize: 15.5,
    fontFamily: "Inter_800ExtraBold",
  },
  securityNote: {
    width: "100%",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    paddingHorizontal: 6,
  },
  securityNoteText: {
    flex: 1,
    color: "rgba(255,255,255,0.52)",
    fontSize: 12,
    lineHeight: 17,
    fontFamily: "Inter_400Regular",
  },
  scannerRoot: {
    flex: 1,
    backgroundColor: "#000000",
  },
  cameraFallback: {
    flex: 1,
    backgroundColor: "#0C0C10",
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
    gap: 12,
  },
  cameraFallbackTitle: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 15,
    textAlign: "center",
    fontFamily: "Inter_600SemiBold",
  },
  grantBtn: {
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
  grantBtnText: {
    color: "#141108",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  topHudStack: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 14,
    gap: 8,
    zIndex: 5,
  },
  topHud: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  hudTitle: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  circleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(12, 12, 16, 0.78)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  gateSelectorPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    backgroundColor: "rgba(12, 12, 16, 0.84)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
  },
  statusDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  hudEventTitle: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  hudGateSub: {
    color: "#F5B82E",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  hudChipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  offlineChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(69, 26, 3, 0.9)",
    borderWidth: 1,
    borderColor: "#F59E0B",
  },
  offlineChipText: {
    color: "#FDE68A",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  modeToggle: {
    flexDirection: "row",
    backgroundColor: "rgba(12, 12, 16, 0.84)",
    borderRadius: 999,
    padding: 3,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
  },
  modeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  modeBtnActiveIn: { backgroundColor: "#34D399" },
  modeBtnActiveOut: { backgroundColor: "#38BDF8" },
  modeBtnText: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 11,
    fontFamily: "Inter_800ExtraBold",
  },
  viewfinderWrap: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
  },
  viewfinderBox: {
    width: 248,
    height: 248,
    position: "relative",
  },
  corner: {
    position: "absolute",
    width: 32,
    height: 32,
    borderColor: "#F5B82E",
    borderWidth: 4,
  },
  cornerTL: { top: 0, left: 0, borderRightWidth: 0, borderBottomWidth: 0, borderTopLeftRadius: 14 },
  cornerTR: { top: 0, right: 0, borderLeftWidth: 0, borderBottomWidth: 0, borderTopRightRadius: 14 },
  cornerBL: { bottom: 0, left: 0, borderRightWidth: 0, borderTopWidth: 0, borderBottomLeftRadius: 14 },
  cornerBR: { bottom: 0, right: 0, borderLeftWidth: 0, borderTopWidth: 0, borderBottomRightRadius: 14 },
  viewfinderHint: {
    color: "#FFFFFF",
    fontSize: 13,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.62)",
    fontFamily: "Inter_600SemiBold",
  },
  flashOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 20,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    gap: 12,
  },
  flashIconCircle: {
    width: 92,
    height: 92,
    borderRadius: 46,
    borderWidth: 3,
    backgroundColor: "rgba(0,0,0,0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  flashHeadline: {
    fontSize: 28,
    letterSpacing: 1,
    textAlign: "center",
    fontFamily: "Inter_900Black",
  },
  flashGuestName: {
    color: "#FFFFFF",
    fontSize: 22,
    textAlign: "center",
    fontFamily: "Inter_800ExtraBold",
  },
  flashSeatChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 6,
    marginVertical: 4,
  },
  flashSeatChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.28)",
  },
  flashSeatChipText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.4,
  },
  flashDetail: {
    color: "rgba(255,255,255,0.88)",
    fontSize: 15,
    lineHeight: 22,
    textAlign: "center",
    fontFamily: "Inter_600SemiBold",
  },
  redirectPill: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: "rgba(0,0,0,0.34)",
    borderWidth: 1,
    borderColor: "rgba(245, 158, 11, 0.55)",
    alignItems: "center",
    gap: 4,
  },
  redirectLabel: {
    color: "#FDE68A",
    fontSize: 11,
    letterSpacing: 1,
    fontFamily: "Inter_800ExtraBold",
  },
  redirectGates: {
    color: "#FFFFFF",
    fontSize: 16,
    textAlign: "center",
    fontFamily: "Inter_800ExtraBold",
  },
  flashTapHint: {
    position: "absolute",
    bottom: 44,
    color: "rgba(255,255,255,0.6)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  bottomBar: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 14,
    paddingTop: 12,
    backgroundColor: "rgba(8, 8, 10, 0.88)",
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.1)",
    gap: 10,
  },
  shiftMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  shiftPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  shiftPillText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  leaveBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: "rgba(248, 113, 113, 0.16)",
  },
  leaveBtnText: {
    color: "#F87171",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  manualRow: {
    flexDirection: "row",
    gap: 8,
  },
  manualInput: {
    flex: 1,
    height: 44,
    borderRadius: 11,
    paddingHorizontal: 12,
    backgroundColor: "#17171D",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  manualSubmit: {
    paddingHorizontal: 16,
    height: 44,
    borderRadius: 11,
    backgroundColor: "#F5B82E",
    alignItems: "center",
    justifyContent: "center",
  },
  manualSubmitText: {
    color: "#141108",
    fontSize: 14,
    fontFamily: "Inter_800ExtraBold",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.72)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: "#121216",
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 18,
    paddingTop: 18,
    gap: 12,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  modalTitle: {
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_800ExtraBold",
  },
  modalSearch: {
    height: 42,
    borderRadius: 10,
    paddingHorizontal: 12,
    backgroundColor: "#1B1B22",
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  gatePickRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 13,
    borderRadius: 12,
    backgroundColor: "#1A1A20",
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
  },
  gatePickRowActive: {
    borderColor: "#F5B82E",
    backgroundColor: "rgba(245, 184, 46, 0.12)",
  },
  gatePickName: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  gatePickSub: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 12,
    marginTop: 2,
    fontFamily: "Inter_400Regular",
  },
  historyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255,255,255,0.08)",
  },
  historyName: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  historySub: {
    color: "rgba(255,255,255,0.56)",
    fontSize: 12,
    marginTop: 2,
    fontFamily: "Inter_400Regular",
  },
  emptyHistory: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 13.5,
    textAlign: "center",
    paddingVertical: 24,
    fontFamily: "Inter_400Regular",
  },
});
