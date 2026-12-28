import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "@/utils/haptics";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { OrganiserAtmosphere } from "@/components/OrganiserAtmosphere";
import { PortalScreenHeader } from "@/components/PortalScreenHeader";
import { useAuth } from "@/context/AuthContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import { describeError, USE_ORGANISER_API } from "@/services/organiserService";
import {
  fetchMyManualPayments,
  formatMinorAmount,
  type ManualPaymentSubmission,
} from "@/services/manualPaymentsService";

const PROVIDER_LABEL: Record<string, string> = {
  mtn_momo: "MTN MoMo",
  airtel_money: "Airtel Money",
};

function getStatusConfig(
  status: ManualPaymentSubmission["status"],
  palette: ReturnType<typeof useOrganiserPalette>,
): {
  bg: string;
  fg: string;
  border: string;
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
} {
  switch (status) {
    case "pending":
      return {
        bg: `${palette.warning}1A`,
        fg: palette.warning,
        border: `${palette.warning}44`,
        icon: "hourglass-outline",
        label: "Awaiting review",
      };
    case "under_review":
      return {
        bg: palette.blueSoft,
        fg: palette.blue,
        border: `${palette.blue}44`,
        icon: "sync-outline",
        label: "Under review",
      };
    case "approved":
      return {
        bg: `${palette.positive}1A`,
        fg: palette.positive,
        border: `${palette.positive}44`,
        icon: "checkmark-circle",
        label: "Approved",
      };
    case "rejected":
      return {
        bg: `${palette.danger}1A`,
        fg: palette.danger,
        border: `${palette.danger}44`,
        icon: "alert-circle",
        label: "Needs attention",
      };
  }
}

const DEMO_PAYMENTS: ManualPaymentSubmission[] = [
  {
    id: "demo_sub_1",
    reference: "PAY-020256",
    platform: "organiser",
    status: "under_review",
    plan: { name: "Pro Monthly", durationDays: 30 },
    amountMinor: "25000",
    currency: "RWF",
    paymentMethod: {
      provider: "mtn_momo",
      accountName: "Travelis Rwanda Ltd",
      momoCode: null,
      phoneNumber: "0788123456",
    },
    receiptUploadId: "demo_receipt_1",
    reviewedAt: null,
    rejectionReason: null,
    createdAt: new Date(Date.now() - 1000 * 60 * 20).toISOString(),
    updatedAt: new Date(Date.now() - 1000 * 60 * 5).toISOString(),
  },
  {
    id: "demo_sub_2",
    reference: "PAY-810425",
    platform: "organiser",
    status: "approved",
    plan: { name: "Starter Monthly", durationDays: 30 },
    amountMinor: "10000",
    currency: "RWF",
    paymentMethod: {
      provider: "mtn_momo",
      accountName: "Travelis Rwanda Ltd",
      momoCode: null,
      phoneNumber: "0788123456",
    },
    receiptUploadId: "demo_receipt_2",
    reviewedAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 30).toISOString(),
    rejectionReason: null,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 31).toISOString(),
    updatedAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 30).toISOString(),
  },
];

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

function PaymentTimeline({
  item,
  palette,
}: {
  item: ManualPaymentSubmission;
  palette: ReturnType<typeof useOrganiserPalette>;
}) {
  const isRejected = item.status === "rejected";
  const isApproved = item.status === "approved";
  const isReviewing = item.status === "under_review";
  const isPending = item.status === "pending";

  const step2Done = isApproved || isRejected;
  const step2Active = isPending || isReviewing;
  const step3Done = isApproved;

  return (
    <View style={styles.timelineContainer}>
      <View style={styles.timelineRow}>
        {/* Step 1: Submitted */}
        <View style={styles.stepNode}>
          <View style={[styles.stepCircle, { backgroundColor: palette.positive }]}>
            <Ionicons name="checkmark" size={11} color="#FFFFFF" />
          </View>
          <Text style={[styles.stepLabel, { color: palette.text }]}>Submitted</Text>
          <Text style={[styles.stepTime, { color: palette.muted }]}>{formatDate(item.createdAt)}</Text>
        </View>

        {/* Line 1 -> 2 */}
        <View
          style={[
            styles.timelineLine,
            {
              backgroundColor:
                step2Active || step2Done
                  ? isRejected
                    ? palette.danger
                    : isApproved
                    ? palette.positive
                    : palette.blue
                  : palette.line,
            },
          ]}
        />

        {/* Step 2: Verification */}
        <View style={styles.stepNode}>
          <View
            style={[
              styles.stepCircle,
              {
                backgroundColor: isRejected
                  ? palette.danger
                  : isApproved
                  ? palette.positive
                  : step2Active
                  ? palette.blue
                  : palette.surfaceRaised,
                borderWidth: step2Active ? 2 : 0,
                borderColor: palette.blueSoft,
              },
            ]}
          >
            {isRejected ? (
              <Ionicons name="close" size={11} color="#FFFFFF" />
            ) : isApproved ? (
              <Ionicons name="checkmark" size={11} color="#FFFFFF" />
            ) : (
              <Ionicons name="sync" size={11} color="#FFFFFF" />
            )}
          </View>
          <Text style={[styles.stepLabel, { color: step2Active || step2Done ? palette.text : palette.muted }]}>
            {isRejected ? "Declined" : "Reviewing"}
          </Text>
          <Text style={[styles.stepTime, { color: palette.muted }]}>
            {isRejected ? "Rejected" : isApproved ? "Verified" : "In review"}
          </Text>
        </View>

        {/* Line 2 -> 3 */}
        <View
          style={[
            styles.timelineLine,
            { backgroundColor: step3Done ? palette.positive : palette.line },
          ]}
        />

        {/* Step 3: Activation */}
        <View style={styles.stepNode}>
          <View
            style={[
              styles.stepCircle,
              {
                backgroundColor: step3Done ? palette.positive : palette.surfaceRaised,
              },
            ]}
          >
            {step3Done ? (
              <Ionicons name="checkmark" size={11} color="#FFFFFF" />
            ) : (
              <Ionicons name="lock-closed-outline" size={10} color={palette.muted} />
            )}
          </View>
          <Text style={[styles.stepLabel, { color: step3Done ? palette.text : palette.muted }]}>
            Activated
          </Text>
          <Text style={[styles.stepTime, { color: palette.muted }]}>
            {step3Done ? "Active" : "Pending"}
          </Text>
        </View>
      </View>
    </View>
  );
}

export default function OrganiserPaymentsScreen() {
  const palette = useOrganiserPalette();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { refreshOrganiserSubscription } = useAuth();

  const [items, setItems] = useState<ManualPaymentSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedRef, setCopiedRef] = useState<string | null>(null);

  const load = useCallback(
    async (isRefresh: boolean) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        if (USE_ORGANISER_API) {
          const page = await fetchMyManualPayments({ platform: "organiser", limit: 50 });
          setItems(page.items);
          await refreshOrganiserSubscription();
        } else {
          await new Promise((resolve) => setTimeout(resolve, 350));
          setItems(DEMO_PAYMENTS);
        }
      } catch (err) {
        setError(describeError(err, "We couldn't refresh your payment history or organiser access."));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [refreshOrganiserSubscription],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  const copyReference = async (ref: string) => {
    await Clipboard.setStringAsync(ref);
    if (Platform.OS !== "web") {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
    setCopiedRef(ref);
    setTimeout(() => {
      setCopiedRef((cur) => (cur === ref ? null : cur));
    }, 2200);
  };

  const refreshSlot = (
    <Pressable
      onPress={() => void load(true)}
      disabled={refreshing}
      style={({ pressed }) => [
        styles.refreshButton,
        {
          backgroundColor: palette.dark
            ? "rgba(255, 255, 255, 0.08)"
            : "rgba(15, 23, 42, 0.06)",
          borderColor: palette.line,
          opacity: pressed ? 0.72 : 1,
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel="Refresh status"
    >
      {refreshing ? (
        <ActivityIndicator size="small" color={palette.blue} />
      ) : (
        <Ionicons name="refresh-outline" size={18} color={palette.blue} />
      )}
    </Pressable>
  );

  return (
    <View style={[styles.root, { backgroundColor: palette.canvas }]}>
      <OrganiserAtmosphere />

      <PortalScreenHeader
        title="Payments"
        subtitle="Subscription & review status"
        rightSlot={refreshSlot}
      />

      {loading && !refreshing ? (
        <View style={styles.content}>
          <View style={styles.inlineState}>
            <ActivityIndicator color={palette.blue} size="large" />
            <Text style={[styles.stateTitle, { color: palette.text, marginTop: 12 }]}>
              Checking payment status…
            </Text>
            <Text style={[styles.stateText, { color: palette.muted }]}>
              Retrieving your latest payment verification data.
            </Text>
          </View>
        </View>
      ) : error ? (
        <View style={styles.content}>
          <View
            style={[
              styles.stateCard,
              { backgroundColor: palette.surface, borderColor: palette.line },
            ]}
          >
            <View style={[styles.stateIconCircle, { backgroundColor: `${palette.danger}1A` }]}>
              <Ionicons name="cloud-offline-outline" size={26} color={palette.danger} />
            </View>
            <Text style={[styles.stateTitle, { color: palette.text }]}>Connection error</Text>
            <Text style={[styles.stateText, { color: palette.muted }]}>{error}</Text>
            <Pressable
              style={({ pressed }) => [
                styles.primaryActionBtn,
                { backgroundColor: palette.blue, opacity: pressed ? 0.86 : 1 },
              ]}
              onPress={() => void load(false)}
              accessibilityRole="button"
            >
              <Text style={styles.primaryActionBtnText}>Try again</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.content,
            { paddingBottom: insets.bottom + 36 },
            items.length === 0 ? { flexGrow: 1 } : null,
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void load(true)}
              tintColor={palette.blue}
            />
          }
          ItemSeparatorComponent={() => <View style={{ height: 14 }} />}
          ListEmptyComponent={
            <View
              style={[
                styles.stateCard,
                { backgroundColor: palette.surface, borderColor: palette.line },
              ]}
            >
              <View style={[styles.stateIconCircle, { backgroundColor: palette.blueSoft }]}>
                <Ionicons name="receipt-outline" size={26} color={palette.blue} />
              </View>
              <Text style={[styles.stateTitle, { color: palette.text }]}>
                No payments yet
              </Text>
              <Text style={[styles.stateText, { color: palette.muted }]}>
                When you upgrade or renew an organiser plan, your payment submissions and review
                statuses will appear here in real time.
              </Text>
              <Pressable
                style={({ pressed }) => [
                  styles.primaryActionBtn,
                  { backgroundColor: palette.blue, opacity: pressed ? 0.86 : 1 },
                ]}
                onPress={() => router.push("/organiser/subscribe" as any)}
                accessibilityRole="button"
              >
                <Text style={styles.primaryActionBtnText}>Browse plans</Text>
              </Pressable>
            </View>
          }
          renderItem={({ item }) => {
            const config = getStatusConfig(item.status, palette);
            const isCopied = copiedRef === item.reference;
            const isMTN = item.paymentMethod.provider === "mtn_momo";

            return (
              <View
                style={[
                  styles.card,
                  { backgroundColor: palette.surface, borderColor: palette.line },
                ]}
              >
                {/* Card Header: Plan Name, Amount & Status Pill */}
                <View style={styles.cardHead}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.plan, { color: palette.text }]} numberOfLines={1}>
                      {item.plan.name}
                    </Text>
                    <Text style={[styles.amountText, { color: palette.blue }]}>
                      {formatMinorAmount(item.amountMinor, item.currency)}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.pill,
                      { backgroundColor: config.bg, borderColor: config.border },
                    ]}
                  >
                    <Ionicons name={config.icon} size={12} color={config.fg} />
                    <Text style={[styles.pillText, { color: config.fg }]}>{config.label}</Text>
                  </View>
                </View>

                {/* Tracking Progress Timeline */}
                <PaymentTimeline item={item} palette={palette} />

                <View style={[styles.divider, { backgroundColor: palette.line }]} />

                {/* Metadata Row: Provider, Phone & Reference */}
                <View style={styles.metaSection}>
                  <View style={styles.metaRow}>
                    <View style={styles.metaLabelGroup}>
                      <Ionicons
                        name={isMTN ? "phone-portrait" : "phone-portrait-outline"}
                        size={15}
                        color={isMTN ? palette.warning : palette.muted}
                      />
                      <Text style={[styles.metaLabel, { color: palette.muted }]}>Paid via</Text>
                    </View>
                    <Text style={[styles.metaValue, { color: palette.text }]}>
                      {PROVIDER_LABEL[item.paymentMethod.provider] ?? item.paymentMethod.provider} ·{" "}
                      {item.paymentMethod.phoneNumber}
                    </Text>
                  </View>

                  <View style={styles.metaRow}>
                    <View style={styles.metaLabelGroup}>
                      <Ionicons name="document-text-outline" size={15} color={palette.muted} />
                      <Text style={[styles.metaLabel, { color: palette.muted }]}>Reference</Text>
                    </View>

                    <Pressable
                      onPress={() => void copyReference(item.reference)}
                      style={({ pressed }) => [
                        styles.copyRefBtn,
                        {
                          backgroundColor: palette.surfaceRaised,
                          borderColor: palette.line,
                          opacity: pressed ? 0.78 : 1,
                        },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Copy reference code"
                    >
                      <Text style={[styles.copyRefText, { color: palette.text }]}>
                        #{item.reference}
                      </Text>
                      <Ionicons
                        name={isCopied ? "checkmark" : "copy-outline"}
                        size={13}
                        color={isCopied ? palette.positive : palette.blue}
                      />
                      {isCopied ? (
                        <Text style={[styles.copiedTooltip, { color: palette.positive }]}>
                          Copied
                        </Text>
                      ) : null}
                    </Pressable>
                  </View>

                  <View style={styles.metaRow}>
                    <View style={styles.metaLabelGroup}>
                      <Ionicons name="image-outline" size={15} color={palette.muted} />
                      <Text style={[styles.metaLabel, { color: palette.muted }]}>Receipt</Text>
                    </View>
                    <View style={styles.proofBadge}>
                      <Ionicons name="checkmark-circle" size={13} color={palette.positive} />
                      <Text style={[styles.proofBadgeText, { color: palette.positive }]}>
                        Screenshot attached
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Rejection feedback & retry (only shown if declined) */}
                {item.status === "rejected" ? (
                  <View
                    style={[
                      styles.reasonBox,
                      {
                        backgroundColor: `${palette.danger}14`,
                        borderColor: `${palette.danger}38`,
                      },
                    ]}
                  >
                    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                      <Ionicons
                        name="alert-circle"
                        size={16}
                        color={palette.danger}
                        style={{ marginTop: 2 }}
                      />
                      <Text style={[styles.reasonText, { color: palette.text, flex: 1 }]}>
                        {item.rejectionReason ||
                          "Payment screenshot could not be verified."}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => router.replace("/organiser/subscribe" as any)}
                      style={({ pressed }) => [
                        styles.retryBtn,
                        { backgroundColor: palette.danger, opacity: pressed ? 0.85 : 1 },
                      ]}
                      accessibilityRole="button"
                    >
                      <Ionicons name="refresh-outline" size={15} color="#FFFFFF" />
                      <Text style={styles.retryBtnText}>Submit new payment</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  refreshButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  heroCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    marginBottom: 14,
    gap: 10,
  },
  heroHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  heroIconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  heroTitle: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  heroSubtitle: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
    marginTop: 1,
  },
  heroBody: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
  },
  inlineState: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 56,
    gap: 6,
  },
  stateCard: {
    borderRadius: 22,
    padding: 26,
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    marginTop: 14,
  },
  stateIconCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  stateTitle: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  stateText: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    maxWidth: 280,
  },
  primaryActionBtn: {
    height: 42,
    paddingHorizontal: 22,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  primaryActionBtnText: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
    fontSize: 13.5,
  },
  card: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
  cardHead: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  plan: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
  },
  amountText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    marginTop: 3,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: 1,
  },
  pillText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  timelineContainer: {
    paddingVertical: 6,
  },
  timelineRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  stepNode: {
    alignItems: "center",
    gap: 3,
    width: 72,
  },
  stepCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  stepLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
  },
  stepTime: {
    fontSize: 10,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  timelineLine: {
    flex: 1,
    height: 2,
    marginHorizontal: 4,
    marginBottom: 26,
    borderRadius: 1,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  metaSection: {
    gap: 10,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  metaLabelGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  metaLabel: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  metaValue: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  copyRefBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  copyRefText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  copiedTooltip: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
    marginLeft: 2,
  },
  proofBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  proofBadgeText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  reasonBox: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  reasonTitle: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  reasonText: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  retryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 40,
    borderRadius: 999,
  },
  retryBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  approvedBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
  },
  approvedTitle: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  approvedSub: {
    fontSize: 11.5,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  dashboardBtn: {
    paddingHorizontal: 13,
    height: 32,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  dashboardBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  pendingFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 999,
  },
  pendingFooterText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  helpSection: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderRadius: 20,
    borderWidth: 1,
    padding: 14,
    marginTop: 14,
  },
  helpTitle: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  helpText: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
});
