import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { OrganiserAtmosphere } from "@/components/OrganiserAtmosphere";
import { FormField } from "@/components/OrganisationForm";
import { PortalScreenHeader } from "@/components/PortalScreenHeader";
import { InlineError, SectionState } from "@/components/profile/ProfileSection";
import { useAuth } from "@/context/AuthContext";
import { useAccountCapabilities } from "@/hooks/useAccountCapabilities";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import {
  demoReviewBusinessVerification,
  describeProfileError,
  fetchPublisherProfile,
  submitBusinessVerification,
  updatePublisherProfile,
  USE_PROFILE_API,
  validateBusinessVerification,
  type BusinessVerificationInput,
  type BusinessVerificationStatus,
} from "@/services/profileService";
import { normaliseWebsite } from "@/utils/profileValidation";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

const STATUS_COPY: Record<
  BusinessVerificationStatus,
  {
    title: string;
    badge: string;
    body: string;
    icon: IconName;
    tone: "positive" | "warning" | "danger" | "blue";
  }
> = {
  unverified: {
    title: "Verify your business",
    badge: "Optional",
    body: "Confirm your business details with Eventis. Free and paid events can still be published anytime.",
    icon: "shield-outline",
    tone: "blue",
  },
  pending: {
    title: "Verification in review",
    badge: "In review",
    body: "We're checking your documents, usually within 1–2 working days. We'll notify you once approved.",
    icon: "time-outline",
    tone: "warning",
  },
  verified: {
    title: "Business verified",
    badge: "Verified",
    body: "Your organisation details are confirmed with Eventis.",
    icon: "shield-checkmark",
    tone: "positive",
  },
  rejected: {
    title: "Verification declined",
    badge: "Action needed",
    body: "Review the feedback below and resubmit your details.",
    icon: "alert-circle",
    tone: "danger",
  },
};

const EMPTY: BusinessVerificationInput = {
  legalName: "",
  registrationNumber: "",
  taxId: "",
  representativeName: "",
  paymentWebsite: "",
  registrationDocumentUri: "",
};

/** Business verification: status hero, checklist, submission form and sticky submit bar. */
export default function BusinessVerificationScreen() {
  const palette = useOrganiserPalette();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const capabilities = useAccountCapabilities();
  const {
    verification,
    verificationLoading,
    verificationError,
    refreshVerification,
    setVerification,
  } = capabilities;
  const organisation = user?.organisation;

  const [form, setForm] = useState<BusinessVerificationInput>(EMPTY);
  const [prefilled, setPrefilled] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);

  useEffect(() => {
    if (!user || prefilled) return;
    let cancelled = false;
    fetchPublisherProfile(user.id)
      .then((profile) => {
        if (cancelled) return;
        setForm((f) => ({
          ...f,
          legalName: f.legalName || profile.legalName || organisation?.name || "",
          registrationNumber: f.registrationNumber || profile.registrationNumber || "",
          taxId: f.taxId || profile.taxId || "",
          representativeName: f.representativeName || user.username,
          paymentWebsite: f.paymentWebsite || organisation?.website || "",
        }));
      })
      .catch(() => {})
      .finally(() => !cancelled && setPrefilled(true));
    return () => {
      cancelled = true;
    };
  }, [user, organisation, prefilled]);

  if (!user || !organisation) {
    return (
      <View style={[styles.root, { backgroundColor: palette.canvas }]}>
        <OrganiserAtmosphere />
        <PortalScreenHeader title="Verification" />
        <View style={styles.content}>
          <SectionState
            kind="empty"
            icon="business-outline"
            title="Set up your organisation first"
            message="Business verification belongs to an organisation."
            actionLabel="Set up organisation"
            onAction={() => router.replace("/business/edit-organisation" as any)}
          />
        </View>
      </View>
    );
  }

  const status = verification?.status ?? capabilities.businessVerification ?? "unverified";
  const copy = STATUS_COPY[status];
  const toneColor = palette[copy.tone];
  const canSubmit = status === "unverified" || status === "rejected";
  const phoneVerified = user.isPhoneVerified;
  const requirements = verification?.requirements ?? [];
  const footerBg = palette.dark ? "rgba(10, 12, 16, 0.86)" : "rgba(255, 255, 255, 0.92)";

  const set = (key: keyof BusinessVerificationInput, value: string) => {
    setError(null);
    setForm((f) => ({ ...f, [key]: value }));
  };

  const pickDocument = async () => {
    setDocError(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.7,
      });
      if (!result.canceled) set("registrationDocumentUri", result.assets[0].uri);
    } catch {
      setDocError("We couldn't open your photos. Check photo permissions and try again.");
    }
  };

  const submit = async () => {
    const input = { ...form, paymentWebsite: normaliseWebsite(form.paymentWebsite) ?? "" };
    const problem = validateBusinessVerification(input);
    if (problem) {
      setError(problem);
      return;
    }
    if (!phoneVerified) {
      setError("Verify your phone number first.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await submitBusinessVerification(
        user.id,
        organisation.id,
        phoneVerified,
        input,
      );
      await updatePublisherProfile(user.id, {
        legalName: input.legalName.trim(),
        registrationNumber: input.registrationNumber.trim(),
        taxId: input.taxId.replace(/\s/g, ""),
      }).catch(() => {});
      setVerification(result);
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    } catch (err) {
      setError(
        describeProfileError(err, "We couldn't submit your details. Please try again."),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const simulateReview = async (outcome: "verified" | "rejected") => {
    setReviewing(true);
    try {
      setVerification(await demoReviewBusinessVerification(user.id, organisation.id, outcome));
    } catch (err) {
      setError(describeProfileError(err, "Couldn't update the demo review."));
    } finally {
      setReviewing(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: palette.canvas }]}>
      <OrganiserAtmosphere />
      <PortalScreenHeader
        title="Business verification"
        subtitle={organisation.name}
        disabled={submitting}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior="padding"
        automaticOffset={Platform.OS !== "web"}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: canSubmit ? 24 : insets.bottom + 36 },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {verificationLoading && !verification ? (
            <SectionState kind="loading" message="Loading verification status…" />
          ) : verificationError && !verification ? (
            <SectionState
              kind="error"
              message={verificationError}
              onRetry={() => void refreshVerification()}
            />
          ) : (
            <>
              {/* Status Hero Card */}
              <View
                style={[
                  styles.statusCard,
                  { backgroundColor: palette.surface, borderColor: palette.line },
                ]}
              >
                <View style={[styles.statusIconWrap, { backgroundColor: `${toneColor}1A` }]}>
                  <Ionicons name={copy.icon} size={24} color={toneColor} />
                </View>
                <View style={styles.flex}>
                  <View style={styles.statusHeaderRow}>
                    <Text style={[styles.statusTitle, { color: palette.text }]}>
                      {copy.title}
                    </Text>
                    <View style={[styles.statusBadge, { backgroundColor: `${toneColor}1A` }]}>
                      <Text style={[styles.statusBadgeText, { color: toneColor }]}>
                        {copy.badge}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.body, { color: palette.muted }]}>
                    {status === "rejected" && verification?.rejectionReason
                      ? verification.rejectionReason
                      : copy.body}
                  </Text>
                  {verification?.submittedAt && status === "pending" ? (
                    <Text style={[styles.meta, { color: palette.muted }]}>
                      Submitted {new Date(verification.submittedAt).toLocaleDateString()}
                    </Text>
                  ) : null}
                </View>
              </View>

              {/* Requirements Checklist */}
              {requirements.length > 0 ? (
                <View style={styles.section}>
                  <Text style={[styles.sectionTitle, { color: palette.text }]}>
                    Checklist
                  </Text>
                  <View
                    style={[
                      styles.groupCard,
                      { backgroundColor: palette.surface, borderColor: palette.line },
                    ]}
                  >
                    {requirements.map((r, idx) => {
                      const actionable = r.id === "phone" && !r.completed;
                      return (
                        <Pressable
                          key={r.id}
                          disabled={!actionable}
                          onPress={() =>
                            router.push({
                              pathname: "/verify-phone",
                              params: { purpose: "settings" },
                            } as any)
                          }
                          style={[
                            styles.requirement,
                            idx > 0 && {
                              borderTopWidth: StyleSheet.hairlineWidth,
                              borderTopColor: palette.line,
                            },
                          ]}
                          accessibilityRole={actionable ? "button" : "text"}
                          accessibilityLabel={`${r.label}, ${r.completed ? "done" : "to do"}. ${r.description}`}
                        >
                          <Ionicons
                            name={r.completed ? "checkmark-circle" : "ellipse-outline"}
                            size={20}
                            color={r.completed ? palette.positive : palette.muted}
                          />
                          <View style={styles.flex}>
                            <Text style={[styles.reqLabel, { color: palette.text }]}>
                              {r.label}
                            </Text>
                            <Text style={[styles.meta, { color: palette.muted }]}>
                              {r.description}
                            </Text>
                          </View>
                          {actionable ? (
                            <View
                              style={[
                                styles.actionPill,
                                { backgroundColor: palette.blueSoft },
                              ]}
                            >
                              <Text style={[styles.actionPillText, { color: palette.blue }]}>
                                Verify
                              </Text>
                            </View>
                          ) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {/* Business Details Form */}
              {canSubmit ? (
                <View style={styles.section}>
                  <Text style={[styles.sectionTitle, { color: palette.text }]}>
                    Business details
                  </Text>
                  <View
                    style={[
                      styles.form,
                      { backgroundColor: palette.surface, borderColor: palette.line },
                    ]}
                  >
                    <FormField
                      label="Legal business name"
                      required
                      icon="business-outline"
                      value={form.legalName}
                      onChangeText={(t) => set("legalName", t)}
                      placeholder="As registered with RDB"
                      maxLength={120}
                      editable={!submitting}
                    />
                    <FormField
                      label="RDB registration number"
                      required
                      icon="document-text-outline"
                      value={form.registrationNumber}
                      onChangeText={(t) => set("registrationNumber", t)}
                      autoCapitalize="characters"
                      maxLength={30}
                      editable={!submitting}
                    />
                    <FormField
                      label="TIN"
                      required
                      icon="receipt-outline"
                      value={form.taxId}
                      onChangeText={(t) => set("taxId", t)}
                      keyboardType="number-pad"
                      placeholder="9 digits"
                      maxLength={11}
                      editable={!submitting}
                    />
                    <FormField
                      label="Authorised representative"
                      required
                      icon="person-outline"
                      value={form.representativeName}
                      onChangeText={(t) => set("representativeName", t)}
                      placeholder="Full name"
                      maxLength={80}
                      editable={!submitting}
                    />
                    <FormField
                      label="Payment website"
                      required
                      icon="card-outline"
                      value={form.paymentWebsite}
                      onChangeText={(t) => set("paymentWebsite", t)}
                      placeholder="https://tickets.yourbusiness.rw"
                      keyboardType="url"
                      autoCapitalize="none"
                      autoCorrect={false}
                      editable={!submitting}
                    />

                    <View style={styles.docBlock}>
                      <Text style={[styles.reqLabel, { color: palette.text }]}>
                        Registration certificate <Text style={{ color: palette.blue }}>*</Text>
                      </Text>
                      <Pressable
                        onPress={pickDocument}
                        disabled={submitting}
                        style={({ pressed }) => [
                          styles.docPicker,
                          {
                            borderColor: form.registrationDocumentUri
                              ? `${palette.blue}55`
                              : palette.line,
                            backgroundColor: palette.surfaceRaised,
                            opacity: pressed ? 0.8 : 1,
                          },
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={
                          form.registrationDocumentUri
                            ? "Replace certificate photo"
                            : "Add certificate photo"
                        }
                      >
                        {form.registrationDocumentUri ? (
                          <Image
                            source={{ uri: form.registrationDocumentUri }}
                            style={styles.docPreview}
                          />
                        ) : (
                          <View
                            style={[
                              styles.docIconWrap,
                              { backgroundColor: palette.blueSoft },
                            ]}
                          >
                            <Ionicons
                              name="document-attach-outline"
                              size={20}
                              color={palette.blue}
                            />
                          </View>
                        )}
                        <View style={styles.flex}>
                          <Text style={[styles.reqLabel, { color: palette.text }]}>
                            {form.registrationDocumentUri
                              ? "Certificate attached"
                              : "Upload RDB certificate"}
                          </Text>
                          <Text style={[styles.meta, { color: palette.muted }]}>
                            {form.registrationDocumentUri
                              ? "Tap to replace photo"
                              : "Clear photo or scan"}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.actionPill,
                            { backgroundColor: palette.blueSoft },
                          ]}
                        >
                          <Text style={[styles.actionPillText, { color: palette.blue }]}>
                            {form.registrationDocumentUri ? "Replace" : "Choose"}
                          </Text>
                        </View>
                      </Pressable>
                      {docError ? <InlineError message={docError} /> : null}
                    </View>
                  </View>

                  <View
                    style={[
                      styles.note,
                      {
                        backgroundColor: palette.blueSoft,
                        borderColor: `${palette.blue}38`,
                      },
                    ]}
                  >
                    <Ionicons
                      name="information-circle-outline"
                      size={16}
                      color={palette.blue}
                    />
                    <Text style={[styles.meta, { color: palette.muted, flex: 1 }]}>
                      Eventis sends attendees directly to your payment link — you manage ticket
                      payments and refunds directly.
                    </Text>
                  </View>
                </View>
              ) : null}

              {status === "verified" ? (
                <Pressable
                  onPress={() => router.push("/business/create-event" as any)}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    { backgroundColor: palette.blue, opacity: pressed ? 0.86 : 1 },
                  ]}
                  accessibilityRole="button"
                >
                  <Ionicons name="add-circle-outline" size={18} color={palette.onBlue} />
                  <Text style={[styles.primaryText, { color: palette.onBlue }]}>
                    Post an event
                  </Text>
                </Pressable>
              ) : null}

              {__DEV__ && !USE_PROFILE_API && status === "pending" ? (
                <View style={[styles.demo, { borderColor: palette.line }]}>
                  <Text style={[styles.meta, { color: palette.muted }]}>
                    Demo review controls
                  </Text>
                  <View style={styles.demoRow}>
                    <Pressable
                      onPress={() => void simulateReview("verified")}
                      disabled={reviewing}
                      style={[styles.demoBtn, { borderColor: palette.positive }]}
                      accessibilityRole="button"
                    >
                      <Text style={[styles.actionPillText, { color: palette.positive }]}>
                        Approve
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void simulateReview("rejected")}
                      disabled={reviewing}
                      style={[styles.demoBtn, { borderColor: palette.danger }]}
                      accessibilityRole="button"
                    >
                      <Text style={[styles.actionPillText, { color: palette.danger }]}>
                        Decline
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </>
          )}
        </ScrollView>

        {/* Sticky Frosted Bottom Bar when submitting */}
        {canSubmit && !(verificationLoading && !verification) && !(verificationError && !verification) ? (
          <View
            style={[
              styles.stickyFooter,
              {
                borderTopColor: palette.line,
                backgroundColor: Platform.OS === "ios" ? "transparent" : palette.canvas,
              },
            ]}
          >
            {Platform.OS === "ios" ? (
              <BlurView
                intensity={palette.dark ? 55 : 75}
                tint={palette.dark ? "dark" : "light"}
                style={StyleSheet.absoluteFill}
              />
            ) : null}

            <View
              style={[
                styles.stickyFooterInner,
                {
                  paddingBottom: Math.max(insets.bottom, 14),
                  backgroundColor: Platform.OS === "ios" ? footerBg : "transparent",
                },
              ]}
            >
              {!phoneVerified ? (
                <InlineError message="Verify your phone number before submitting." />
              ) : null}
              {error ? <InlineError message={error} /> : null}

              <Pressable
                onPress={submit}
                disabled={submitting || !phoneVerified}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  {
                    backgroundColor: phoneVerified ? palette.blue : palette.surfaceRaised,
                    opacity: submitting ? 0.8 : pressed && phoneVerified ? 0.88 : 1,
                  },
                ]}
                accessibilityRole="button"
                accessibilityState={{ busy: submitting, disabled: !phoneVerified }}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color={palette.onBlue} />
                ) : (
                  <>
                    <Ionicons
                      name="shield-checkmark-outline"
                      size={18}
                      color={phoneVerified ? palette.onBlue : palette.muted}
                    />
                    <Text
                      style={[
                        styles.primaryText,
                        { color: phoneVerified ? palette.onBlue : palette.muted },
                      ]}
                    >
                      {status === "rejected" ? "Submit again" : "Submit for review"}
                    </Text>
                  </>
                )}
              </Pressable>
            </View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1, minWidth: 0, gap: 3 },
  content: { paddingHorizontal: 18, paddingTop: 16, gap: 16 },

  statusCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 13,
    padding: 16,
    borderRadius: 22,
    borderWidth: 1,
  },
  statusIconWrap: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  statusHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  statusTitle: {
    fontSize: 16.5,
    fontFamily: "Inter_700Bold",
    flexShrink: 1,
  },
  statusBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  body: { fontSize: 13, lineHeight: 19, fontFamily: "Inter_400Regular" },
  meta: { fontSize: 12, lineHeight: 17, fontFamily: "Inter_400Regular" },

  section: { gap: 10 },
  sectionTitle: {
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
    paddingHorizontal: 2,
  },
  groupCard: {
    borderRadius: 22,
    borderWidth: 1,
    overflow: "hidden",
  },
  requirement: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 15,
    paddingVertical: 13,
  },
  reqLabel: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  actionPill: {
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  actionPillText: { fontSize: 12, fontFamily: "Inter_700Bold" },

  form: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    gap: 16,
  },
  docBlock: { gap: 8 },
  docPicker: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 16,
    padding: 12,
    minHeight: 66,
  },
  docIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  docPreview: { width: 46, height: 46, borderRadius: 10 },

  note: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },

  stickyFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  stickyFooterInner: {
    paddingHorizontal: 18,
    paddingTop: 12,
    gap: 10,
  },
  primaryBtn: {
    height: 50,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryText: { fontSize: 15.5, fontFamily: "Inter_700Bold" },

  demo: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 16,
    padding: 12,
    gap: 10,
  },
  demoRow: { flexDirection: "row", gap: 10 },
  demoBtn: {
    flex: 1,
    height: 40,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
