import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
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
import { FormField } from "@/components/OrganisationForm";
import { PortalScreenHeader } from "@/components/PortalScreenHeader";
import { InlineError, SectionState } from "@/components/profile/ProfileSection";
import { useAuth } from "@/context/AuthContext";
import { useAccountCapabilities } from "@/hooks/useAccountCapabilities";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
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

const STATUS_META: Record<
  BusinessVerificationStatus,
  {
    title: string;
    badge: string;
    body: string;
    icon: IconName;
    accent: string;
    glow: [string, string];
  }
> = {
  unverified: {
    title: "Verify your business",
    badge: "Unverified",
    body: "Earn the verified shield on your organiser profile and events so attendees trust every post.",
    icon: "shield-checkmark-outline",
    accent: "#F5B82E",
    glow: ["rgba(245, 184, 46, 0.16)", "rgba(21, 21, 25, 0.96)"],
  },
  pending: {
    title: "Verification in review",
    badge: "In review",
    body: "Our team is reviewing your business documents. Most reviews complete within 1–2 working days.",
    icon: "time-outline",
    accent: "#F5B82E",
    glow: ["rgba(245, 184, 46, 0.14)", "rgba(21, 21, 25, 0.96)"],
  },
  verified: {
    title: "Verified business",
    badge: "Verified",
    body: "Your organisation is confirmed on Eventis and displays the official verified badge.",
    icon: "shield-checkmark",
    accent: "#22C55E",
    glow: ["rgba(34, 197, 94, 0.16)", "rgba(21, 21, 25, 0.96)"],
  },
  rejected: {
    title: "Verification declined",
    badge: "Action needed",
    body: "Review the feedback below, update the highlighted details, and submit again.",
    icon: "alert-circle",
    accent: "#EF4444",
    glow: ["rgba(239, 68, 68, 0.16)", "rgba(21, 21, 25, 0.96)"],
  },
};

const TRUST_PERKS: { icon: IconName; title: string; detail: string }[] = [
  {
    icon: "shield-checkmark-outline",
    title: "Verified shield",
    detail: "Displayed next to your business name on Profile and event cards.",
  },
  {
    icon: "ribbon-outline",
    title: "Higher attendee trust",
    detail: "Helps guests feel confident joining and sharing your events.",
  },
  {
    icon: "lock-closed-outline",
    title: "Private & secure",
    detail: "Your RDB certificate and TIN are only used to confirm ownership.",
  },
];

const EMPTY: BusinessVerificationInput = {
  legalName: "",
  registrationNumber: "",
  taxId: "",
  representativeName: "",
  paymentWebsite: "",
  registrationDocumentUri: "",
};

/** Business verification: obsidian-gold status hero, readiness tracker, grouped form & full document uploader. */
export default function BusinessVerificationScreen() {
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

  const phoneVerified = Boolean(user?.isPhoneVerified);

  const readiness = useMemo(() => {
    const checks = [
      phoneVerified,
      form.legalName.trim().length >= 2,
      Boolean(form.registrationNumber.trim()),
      /^\d{9}$/.test(form.taxId.replace(/\s/g, "")),
      form.representativeName.trim().length >= 2,
      Boolean(form.registrationDocumentUri),
    ];
    const done = checks.filter(Boolean).length;
    return { done, total: checks.length, pct: Math.round((done / checks.length) * 100) };
  }, [form, phoneVerified]);

  if (!user || !organisation) {
    return (
      <View style={styles.root}>
        <PortalScreenHeader title="Business verification" />
        <View style={styles.content}>
          <SectionState
            kind="empty"
            icon="business-outline"
            title="Set up your organisation first"
            message="Business verification belongs to an organisation profile."
            actionLabel="Set up organisation"
            onAction={() => router.replace("/business/edit-organisation" as any)}
          />
        </View>
      </View>
    );
  }

  const status = verification?.status ?? capabilities.businessVerification ?? "unverified";
  const meta = STATUS_META[status];
  const canSubmit = status === "unverified" || status === "rejected";
  const requirements = verification?.requirements ?? [];

  const set = (key: keyof BusinessVerificationInput, value: string) => {
    setError(null);
    setForm((f) => ({ ...f, [key]: value }));
  };

  const pickDocumentFromLibrary = async () => {
    setDocError(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.78,
      });
      if (!result.canceled && result.assets[0]?.uri) {
        set("registrationDocumentUri", result.assets[0].uri);
      }
    } catch {
      setDocError("We couldn't open your photos. Check photo permissions and try again.");
    }
  };

  const captureDocumentWithCamera = async () => {
    setDocError(null);
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setDocError("Allow camera access to scan your RDB certificate.");
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.78,
      });
      if (!result.canceled && result.assets[0]?.uri) {
        set("registrationDocumentUri", result.assets[0].uri);
      }
    } catch {
      setDocError("We couldn't open the camera. Try choosing from your gallery instead.");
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
    <View style={styles.root}>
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
            { paddingBottom: Math.max(insets.bottom, 24) + 32 },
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
              {/* Top Phone Verification Banner */}
              {canSubmit && !phoneVerified ? (
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: "/verify-phone",
                      params: { purpose: "settings" },
                    } as any)
                  }
                  style={({ pressed }) => [styles.phoneBanner, { opacity: pressed ? 0.82 : 1 }]}
                  accessibilityRole="button"
                >
                  <Ionicons name="call-outline" size={16} color="#F5B82E" />
                  <Text style={styles.phoneBannerText}>
                    Verify your phone number to unlock submission
                  </Text>
                  <Ionicons name="chevron-forward" size={15} color="#F5B82E" />
                </Pressable>
              ) : null}

              {/* Hero Status Banner */}
              <View style={[styles.heroCard, { borderColor: `${meta.accent}38` }]}>
                <LinearGradient
                  colors={meta.glow}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.heroCardInner}
                >
                  <View style={styles.heroTopRow}>
                    <View
                      style={[
                        styles.heroIconHalo,
                        {
                          backgroundColor: `${meta.accent}1C`,
                          borderColor: `${meta.accent}40`,
                        },
                      ]}
                    >
                      <Ionicons name={meta.icon} size={26} color={meta.accent} />
                    </View>

                    <View
                      style={[
                        styles.statusBadge,
                        {
                          backgroundColor: `${meta.accent}1C`,
                          borderColor: `${meta.accent}3D`,
                        },
                      ]}
                    >
                      <View style={[styles.statusDot, { backgroundColor: meta.accent }]} />
                      <Text style={[styles.statusBadgeText, { color: meta.accent }]}>
                        {meta.badge}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.heroCopy}>
                    <Text style={styles.heroTitle}>{meta.title}</Text>
                    <Text style={styles.heroBody}>
                      {status === "rejected" && verification?.rejectionReason
                        ? verification.rejectionReason
                        : meta.body}
                    </Text>
                  </View>

                  {verification?.submittedAt && status === "pending" ? (
                    <View style={styles.heroMetaRow}>
                      <Ionicons name="calendar-outline" size={13.5} color="rgba(255, 255, 255, 0.56)" />
                      <Text style={styles.heroMetaText}>
                        Submitted {new Date(verification.submittedAt).toLocaleDateString()}
                      </Text>
                    </View>
                  ) : null}

                  {/* Live Readiness Meter when filling form */}
                  {canSubmit ? (
                    <View style={styles.progressBlock}>
                      <View style={styles.progressHeader}>
                        <Text style={styles.progressLabel}>Application readiness</Text>
                        <Text style={styles.progressValue}>
                          {readiness.done} of {readiness.total} complete
                        </Text>
                      </View>
                      <View style={styles.progressTrack}>
                        <View
                          style={[
                            styles.progressFill,
                            { width: `${Math.max(8, readiness.pct)}%` },
                          ]}
                        />
                      </View>
                    </View>
                  ) : null}
                </LinearGradient>
              </View>

              {/* Review Timeline when Pending */}
              {status === "pending" ? (
                <View style={styles.section}>
                  <Text style={styles.sectionLabel}>REVIEW PROGRESS</Text>
                  <View style={styles.card}>
                    <TimelineRow
                      step="1"
                      title="Documents submitted"
                      subtitle="Your RDB details and certificate are safely received."
                      state="done"
                    />
                    <View style={styles.divider} />
                    <TimelineRow
                      step="2"
                      title="Eventis verification review"
                      subtitle="Usually completed within 1–2 working days."
                      state="active"
                    />
                    <View style={styles.divider} />
                    <TimelineRow
                      step="3"
                      title="Verified business shield"
                      subtitle="Automatically appears on your organiser profile and events."
                      state="upcoming"
                    />
                  </View>
                </View>
              ) : null}

              {/* Why Verify Strip when Unverified */}
              {status === "unverified" ? (
                <View style={styles.section}>
                  <Text style={styles.sectionLabel}>WHY VERIFY</Text>
                  <View style={styles.card}>
                    {TRUST_PERKS.map((perk, idx) => (
                      <React.Fragment key={perk.title}>
                        {idx > 0 ? <View style={styles.divider} /> : null}
                        <View style={styles.perkRow}>
                          <View style={styles.perkIcon}>
                            <Ionicons name={perk.icon} size={17} color="#F5B82E" />
                          </View>
                          <View style={styles.flex}>
                            <Text style={styles.reqLabel}>{perk.title}</Text>
                            <Text style={styles.meta}>{perk.detail}</Text>
                          </View>
                        </View>
                      </React.Fragment>
                    ))}
                  </View>
                </View>
              ) : null}

              {/* Requirements Checklist */}
              {requirements.length > 0 ? (
                <View style={styles.section}>
                  <Text style={styles.sectionLabel}>REQUIREMENTS</Text>
                  <View style={styles.card}>
                    {requirements.map((r, idx) => {
                      const actionable = r.id === "phone" && !r.completed;
                      return (
                        <React.Fragment key={r.id}>
                          {idx > 0 ? <View style={styles.divider} /> : null}
                          <Pressable
                            disabled={!actionable}
                            onPress={() =>
                              router.push({
                                pathname: "/verify-phone",
                                params: { purpose: "settings" },
                              } as any)
                            }
                            style={({ pressed }) => [
                              styles.requirement,
                              { opacity: actionable && pressed ? 0.78 : 1 },
                            ]}
                            accessibilityRole={actionable ? "button" : "text"}
                            accessibilityLabel={`${r.label}, ${r.completed ? "done" : "to do"}. ${r.description}`}
                          >
                            <View
                              style={[
                                styles.checkCircle,
                                r.completed ? styles.checkCircleDone : styles.checkCirclePending,
                              ]}
                            >
                              <Ionicons
                                name={r.completed ? "checkmark" : "ellipse"}
                                size={r.completed ? 13 : 6}
                                color={r.completed ? "#141108" : "rgba(255, 255, 255, 0.35)"}
                              />
                            </View>
                            <View style={styles.flex}>
                              <Text style={styles.reqLabel}>{r.label}</Text>
                              <Text style={styles.meta}>{r.description}</Text>
                            </View>
                            {actionable ? (
                              <View style={styles.verifyPhonePill}>
                                <Text style={styles.verifyPhonePillText}>Verify</Text>
                              </View>
                            ) : r.completed ? (
                              <Text style={styles.doneTag}>Done</Text>
                            ) : null}
                          </Pressable>
                        </React.Fragment>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {/* Form Sections when Unverified or Rejected */}
              {canSubmit ? (
                <>
                  {/* Step 1: Company Registration */}
                  <View style={styles.section}>
                    <View style={styles.sectionHeaderRow}>
                      <View style={styles.stepPill}>
                        <Text style={styles.stepPillText}>01</Text>
                      </View>
                      <Text style={styles.sectionLabel}>COMPANY REGISTRATION</Text>
                    </View>

                    <View style={styles.formCard}>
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
                        placeholder="e.g. 102938475"
                        autoCapitalize="characters"
                        maxLength={30}
                        editable={!submitting}
                      />
                      <FormField
                        label="Tax Identification Number (TIN)"
                        required
                        icon="receipt-outline"
                        value={form.taxId}
                        onChangeText={(t) => set("taxId", t)}
                        keyboardType="number-pad"
                        placeholder="9 digits"
                        maxLength={11}
                        editable={!submitting}
                      />
                    </View>
                  </View>

                  {/* Step 2: Representative & Website */}
                  <View style={styles.section}>
                    <View style={styles.sectionHeaderRow}>
                      <View style={styles.stepPill}>
                        <Text style={styles.stepPillText}>02</Text>
                      </View>
                      <Text style={styles.sectionLabel}>REPRESENTATIVE & WEBSITE</Text>
                    </View>

                    <View style={styles.formCard}>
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
                        label="Business website (optional)"
                        icon="globe-outline"
                        value={form.paymentWebsite}
                        onChangeText={(t) => set("paymentWebsite", t)}
                        placeholder="https://yourbusiness.rw"
                        keyboardType="url"
                        autoCapitalize="none"
                        autoCorrect={false}
                        editable={!submitting}
                      />
                    </View>
                  </View>

                  {/* Step 3: Registration Certificate Upload */}
                  <View style={styles.section}>
                    <View style={styles.sectionHeaderRow}>
                      <View style={styles.stepPill}>
                        <Text style={styles.stepPillText}>03</Text>
                      </View>
                      <Text style={styles.sectionLabel}>RDB REGISTRATION CERTIFICATE</Text>
                    </View>

                    <View style={styles.docCard}>
                      {form.registrationDocumentUri ? (
                        <View style={styles.docAttachedWrap}>
                          <View style={styles.docPreviewFrame}>
                            <Image
                              source={{ uri: form.registrationDocumentUri }}
                              style={styles.docFullPreview}
                              resizeMode="cover"
                            />
                            <LinearGradient
                              colors={["rgba(8, 8, 10, 0.55)", "transparent", "rgba(8, 8, 10, 0.72)"]}
                              style={styles.docPreviewOverlay}
                              pointerEvents="none"
                            />
                            <View style={styles.docAttachedBadge}>
                              <Ionicons name="checkmark-circle" size={14} color="#141108" />
                              <Text style={styles.docAttachedBadgeText}>Certificate attached</Text>
                            </View>
                          </View>

                          <View style={styles.docActionsRow}>
                            <Pressable
                              onPress={pickDocumentFromLibrary}
                              disabled={submitting}
                              style={({ pressed }) => [
                                styles.docActionBtn,
                                { opacity: pressed ? 0.78 : 1 },
                              ]}
                              accessibilityRole="button"
                              accessibilityLabel="Replace certificate from gallery"
                            >
                              <Ionicons name="images-outline" size={15} color="#FFFFFF" />
                              <Text style={styles.docActionBtnText}>Replace</Text>
                            </Pressable>
                            <Pressable
                              onPress={captureDocumentWithCamera}
                              disabled={submitting}
                              style={({ pressed }) => [
                                styles.docActionBtn,
                                { opacity: pressed ? 0.78 : 1 },
                              ]}
                              accessibilityRole="button"
                              accessibilityLabel="Retake certificate photo"
                            >
                              <Ionicons name="camera-outline" size={15} color="#FFFFFF" />
                              <Text style={styles.docActionBtnText}>Retake</Text>
                            </Pressable>
                            <Pressable
                              onPress={() => set("registrationDocumentUri", "")}
                              disabled={submitting}
                              style={({ pressed }) => [
                                styles.docRemoveBtn,
                                { opacity: pressed ? 0.78 : 1 },
                              ]}
                              accessibilityRole="button"
                              accessibilityLabel="Remove certificate photo"
                            >
                              <Ionicons name="trash-outline" size={15} color="#EF4444" />
                            </Pressable>
                          </View>
                        </View>
                      ) : (
                        <View style={styles.docEmptyDropzone}>
                          <View style={styles.docEmptyIcon}>
                            <Ionicons name="document-attach-outline" size={24} color="#F5B82E" />
                          </View>
                          <Text style={styles.docEmptyTitle}>Upload RDB certificate</Text>
                          <Text style={styles.docEmptySub}>
                            Make sure your company name and registration number are clearly legible.
                          </Text>

                          <View style={styles.docPickerRow}>
                            <Pressable
                              onPress={pickDocumentFromLibrary}
                              disabled={submitting}
                              style={({ pressed }) => [
                                styles.docPrimaryPickBtn,
                                { opacity: pressed ? 0.85 : 1 },
                              ]}
                              accessibilityRole="button"
                              accessibilityLabel="Choose certificate from gallery"
                            >
                              <Ionicons name="images-outline" size={16} color="#141108" />
                              <Text style={styles.docPrimaryPickText}>Gallery</Text>
                            </Pressable>

                            {Platform.OS !== "web" ? (
                              <Pressable
                                onPress={captureDocumentWithCamera}
                                disabled={submitting}
                                style={({ pressed }) => [
                                  styles.docSecondaryPickBtn,
                                  { opacity: pressed ? 0.8 : 1 },
                                ]}
                                accessibilityRole="button"
                                accessibilityLabel="Take a photo of your certificate"
                              >
                                <Ionicons name="camera-outline" size={16} color="#FFFFFF" />
                                <Text style={styles.docSecondaryPickText}>Take photo</Text>
                              </Pressable>
                            ) : null}
                          </View>
                        </View>
                      )}
                      {docError ? <InlineError message={docError} /> : null}
                    </View>
                  </View>

                  {/* Submit Action (Centered, Independent Rounded Pill) */}
                  <View style={styles.submitWrap}>
                    {error ? <InlineError message={error} /> : null}

                    <Pressable
                      onPress={submit}
                      disabled={submitting || !phoneVerified}
                      style={({ pressed }) => [
                        styles.submitBtn,
                        !phoneVerified && styles.submitBtnDisabled,
                        { opacity: submitting ? 0.8 : pressed && phoneVerified ? 0.88 : 1 },
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ busy: submitting, disabled: !phoneVerified }}
                    >
                      {submitting ? (
                        <ActivityIndicator size="small" color="#141108" />
                      ) : (
                        <>
                          <Ionicons
                            name="shield-checkmark"
                            size={18}
                            color={phoneVerified ? "#141108" : "rgba(255, 255, 255, 0.4)"}
                          />
                          <Text
                            style={[
                              styles.submitBtnText,
                              !phoneVerified && styles.submitBtnTextDisabled,
                            ]}
                          >
                            Submit
                          </Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                </>
              ) : null}

              {/* Verified State CTA */}
              {status === "verified" ? (
                <View style={styles.submitWrap}>
                  <Pressable
                    onPress={() => router.push("/business/create-event" as any)}
                    style={({ pressed }) => [styles.submitBtn, { opacity: pressed ? 0.88 : 1 }]}
                    accessibilityRole="button"
                  >
                    <Ionicons name="add-circle" size={19} color="#141108" />
                    <Text style={styles.submitBtnText}>Post an event</Text>
                  </Pressable>
                </View>
              ) : null}

              {/* Dev-only Demo Review Controls */}
              {__DEV__ && !USE_PROFILE_API && status === "pending" ? (
                <View style={styles.demoCard}>
                  <Text style={styles.demoTitle}>Demo review controls</Text>
                  <View style={styles.demoRow}>
                    <Pressable
                      onPress={() => void simulateReview("verified")}
                      disabled={reviewing}
                      style={({ pressed }) => [
                        styles.demoBtn,
                        { borderColor: "rgba(34, 197, 94, 0.5)", opacity: pressed ? 0.78 : 1 },
                      ]}
                      accessibilityRole="button"
                    >
                      <Text style={[styles.demoBtnText, { color: "#22C55E" }]}>Approve</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void simulateReview("rejected")}
                      disabled={reviewing}
                      style={({ pressed }) => [
                        styles.demoBtn,
                        { borderColor: "rgba(239, 68, 68, 0.5)", opacity: pressed ? 0.78 : 1 },
                      ]}
                      accessibilityRole="button"
                    >
                      <Text style={[styles.demoBtnText, { color: "#EF4444" }]}>Decline</Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

function TimelineRow({
  step,
  title,
  subtitle,
  state,
}: {
  step: string;
  title: string;
  subtitle: string;
  state: "done" | "active" | "upcoming";
}) {
  return (
    <View style={styles.timelineRow}>
      <View
        style={[
          styles.timelineBadge,
          state === "done"
            ? styles.timelineBadgeDone
            : state === "active"
              ? styles.timelineBadgeActive
              : styles.timelineBadgeUpcoming,
        ]}
      >
        {state === "done" ? (
          <Ionicons name="checkmark" size={14} color="#141108" />
        ) : (
          <Text
            style={[
              styles.timelineStepText,
              { color: state === "active" ? "#F5B82E" : "rgba(255, 255, 255, 0.42)" },
            ]}
          >
            {step}
          </Text>
        )}
      </View>
      <View style={styles.flex}>
        <Text
          style={[
            styles.reqLabel,
            state === "upcoming" && { color: "rgba(255, 255, 255, 0.54)" },
          ]}
        >
          {title}
        </Text>
        <Text style={styles.meta}>{subtitle}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#08080A" },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  content: { paddingHorizontal: 16, paddingTop: 16, gap: 20 },

  heroCard: {
    borderRadius: 24,
    borderWidth: 1,
    overflow: "hidden",
    backgroundColor: "#151519",
  },
  heroCardInner: {
    padding: 18,
    gap: 14,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  heroIconHalo: {
    width: 50,
    height: 50,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusBadgeText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  heroCopy: { gap: 5 },
  heroTitle: {
    color: "#FFFFFF",
    fontSize: 21,
    lineHeight: 26,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  heroBody: {
    color: "rgba(255, 255, 255, 0.7)",
    fontSize: 13.5,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
  },
  heroMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  heroMetaText: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },

  progressBlock: {
    gap: 7,
    paddingTop: 4,
  },
  progressHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  progressLabel: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  progressValue: {
    color: "#F5B82E",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },

  section: { gap: 10 },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 2,
  },
  stepPill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
    backgroundColor: "rgba(245, 184, 46, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.28)",
  },
  stepPillText: {
    color: "#F5B82E",
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.4,
  },
  sectionLabel: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 11.5,
    letterSpacing: 1,
    fontFamily: "Inter_600SemiBold",
    paddingHorizontal: 2,
  },

  card: {
    borderRadius: 22,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.08)",
    paddingHorizontal: 15,
    paddingVertical: 4,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },

  perkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
  },
  perkIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.22)",
    alignItems: "center",
    justifyContent: "center",
  },

  requirement: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
  },
  checkCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  checkCircleDone: {
    backgroundColor: "#22C55E",
  },
  checkCirclePending: {
    backgroundColor: "#1C1C22",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  reqLabel: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  meta: {
    color: "rgba(255, 255, 255, 0.54)",
    fontSize: 12.5,
    lineHeight: 17.5,
    fontFamily: "Inter_400Regular",
  },
  verifyPhonePill: {
    paddingHorizontal: 13,
    height: 30,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
    alignItems: "center",
    justifyContent: "center",
  },
  verifyPhonePillText: {
    color: "#141108",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  doneTag: {
    color: "#22C55E",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },

  timelineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
  },
  timelineBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  timelineBadgeDone: {
    backgroundColor: "#22C55E",
  },
  timelineBadgeActive: {
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    borderWidth: 1.5,
    borderColor: "#F5B82E",
  },
  timelineBadgeUpcoming: {
    backgroundColor: "#1C1C22",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.1)",
  },
  timelineStepText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },

  formCard: {
    borderRadius: 22,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.08)",
    padding: 16,
    gap: 16,
  },

  docCard: {
    borderRadius: 22,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.08)",
    padding: 16,
    gap: 12,
  },
  docEmptyDropzone: {
    alignItems: "center",
    paddingVertical: 16,
    paddingHorizontal: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "rgba(245, 184, 46, 0.34)",
    backgroundColor: "#101014",
    gap: 8,
  },
  docEmptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.26)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  docEmptyTitle: {
    color: "#FFFFFF",
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
  },
  docEmptySub: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    paddingHorizontal: 8,
  },
  docPickerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 8,
    width: "100%",
    paddingHorizontal: 6,
  },
  docPrimaryPickBtn: {
    flex: 1,
    height: 44,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  docPrimaryPickText: {
    color: "#141108",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  docSecondaryPickBtn: {
    flex: 1,
    height: 44,
    borderRadius: 999,
    backgroundColor: "#1C1C22",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  docSecondaryPickText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },

  docAttachedWrap: { gap: 12 },
  docPreviewFrame: {
    width: "100%",
    height: 186,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "#101014",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.35)",
  },
  docFullPreview: {
    width: "100%",
    height: "100%",
  },
  docPreviewOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  docAttachedBadge: {
    position: "absolute",
    top: 12,
    left: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
  docAttachedBadgeText: {
    color: "#141108",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  docActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  docActionBtn: {
    flex: 1,
    height: 42,
    borderRadius: 999,
    backgroundColor: "#1C1C22",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.1)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  docActionBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  docRemoveBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(239, 68, 68, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(239, 68, 68, 0.28)",
    alignItems: "center",
    justifyContent: "center",
  },

  submitWrap: {
    alignItems: "center",
    gap: 12,
    paddingTop: 4,
  },
  phoneBanner: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: "rgba(245, 184, 46, 0.1)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.28)",
  },
  phoneBannerText: {
    flex: 1,
    color: "#F5B82E",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  submitBtn: {
    minWidth: 230,
    paddingHorizontal: 28,
    height: 52,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  submitBtnDisabled: {
    backgroundColor: "#1C1C22",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.1)",
  },
  submitBtnText: {
    color: "#141108",
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
  },
  submitBtnTextDisabled: {
    color: "rgba(255, 255, 255, 0.42)",
  },

  demoCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "rgba(255, 255, 255, 0.14)",
    backgroundColor: "#151519",
    padding: 14,
    gap: 10,
  },
  demoTitle: {
    color: "rgba(255, 255, 255, 0.54)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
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
  demoBtnText: { fontSize: 13, fontFamily: "Inter_700Bold" },
});
