import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  Alert,
  BackHandler,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { DateOfBirthPicker } from "@/components/love/DateOfBirthPicker";
import { LoveScreenShell } from "@/components/love/LoveScreenShell";
import { CoverImageCropper } from "@/components/media/CoverImageCropper";
import { InlineError, SectionState } from "@/components/profile/ProfileSection";
import { useAuth } from "@/context/AuthContext";
import { useFindLovePasscode } from "@/context/FindLovePasscodeContext";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { useColors } from "@/hooks/useColors";
import { describeError } from "@/services/organiserService";
import { USE_FINDLOVE_API } from "@/services/findLoveService";
import { isAdult, MIN_LOVE_AGE } from "@/utils/findLoveProfile";
import { openEventisWebPage } from "@/utils/openEventisWeb";
import {
  describeAgeVerification,
  ID_DOCUMENTS,
  missingSides,
  sideLabel,
  type IdDocumentType,
  type IdSide,
  isAgeVerified,
} from "@/utils/findLoveAgeVerification";

import { loveOnboardingRoute, hasSubmittedAgeVerification } from "@/utils/findLoveOnboarding";

const SHOW_DEMO_CONTROLS = __DEV__ && !USE_FINDLOVE_API;
/** The backend can't read IDs yet, so with the real API the member types the date of birth from their ID. */
const ASK_DATE_OF_BIRTH = USE_FINDLOVE_API;
const VIVID_ROSE = "#FF1F6B";

function dateOfBirthError(value: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) {
    return "Use format YYYY-MM-DD, e.g. 1998-03-15.";
  }
  if (!isAdult(value)) {
    return `Must be ${MIN_LOVE_AGE} or older.`;
  }
  return undefined;
}

/**
 * ID age check, the first step of FindLove:
 * Clean Midnight Obsidian + Vivid Rose interface with spacious capture slots and zero box clutter.
 */
export default function VerifyAgeScreen() {
  const colors = useColors();
  const rose = colors.primary ?? VIVID_ROSE;
  const router = useRouter();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const { user } = useAuth();
  const { hasPasscode, hasSeenSetupPrompt, isLoading: passcodeLoading } = useFindLovePasscode();
  const {
    myProfile,
    accountType,
    onboardingStep,
    status,
    error: loadError,
    reload,
    verification,
    submitVerification,
    refreshVerification,
    resetDemoVerification,
  } = useMyLoveProfile();

  const [capturing, setCapturing] = useState(false);
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [documentType, setDocumentType] = useState<IdDocumentType>("national_id");
  const [photos, setPhotos] = useState<Partial<Record<IdSide, string>>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Leaving while the photos upload would hide the result, so the back button waits.
  useEffect(() => {
    if (!sending) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, [sending]);

  useEffect(() => {
    if (
      from !== "interaction" &&
      from !== "profile" &&
      status === "ready" &&
      !passcodeLoading &&
      isAgeVerified(verification)
    ) {
      if (accountType === "private" && !hasPasscode && !hasSeenSetupPrompt) {
        router.replace("/love/passcode?mode=setup" as any);
      } else {
        router.replace(loveOnboardingRoute(onboardingStep) as any);
      }
    }
  }, [from, status, passcodeLoading, accountType, hasPasscode, hasSeenSetupPrompt, verification, onboardingStep, router]);

  const leave = () => {
    if (from === "interaction" || from === "profile") {
      if (router.canGoBack()) router.back();
      else router.replace(from === "profile" ? "/love/(tabs)/me" : "/love/(tabs)");
      return;
    }
    if (from === "create" || !router.canGoBack()) router.replace("/love" as any);
    else router.back();
  };

  // Verified: offer 6-digit privacy passcode once (Private VIP), then continue to profile or Home.
  const continueAfterVerified = () => {
    if (from === "profile") {
      leave();
      return;
    }
    if (accountType === "private" && !hasPasscode && !hasSeenSetupPrompt) {
      router.replace("/love/passcode?mode=setup" as any);
      return;
    }
    if (from === "interaction" && onboardingStep === "complete") {
      leave();
      return;
    }
    router.replace(loveOnboardingRoute(onboardingStep) as any);
  };

  const stepLabel = undefined;

  const openPolicy = (doc: "terms" | "guidelines" | "privacy") => {
    const key =
      doc === "guidelines"
        ? "findloveGuidelines"
        : doc === "privacy"
        ? "findlovePrivacy"
        : "findloveTerms";
    void openEventisWebPage(key);
  };

  if (!user) {
    return (
      <LoveScreenShell title="Verify age" onBack={leave}>
        <SectionState
          kind="empty"
          icon="person-outline"
          title="Sign in to continue"
          message="Age verification is linked to your Eventis account."
          actionLabel="Sign in"
          onAction={() => router.replace("/auth/login" as any)}
        />
      </LoveScreenShell>
    );
  }

  if (status !== "ready") {
    if (status === "error") {
      return (
        <LoveScreenShell title="Verify age" onBack={leave}>
          <SectionState
            kind="error"
            message={loadError ?? "Couldn't load verification status."}
            onRetry={() => void reload()}
          />
        </LoveScreenShell>
      );
    }
    return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  }

  const send = async () => {
    if (missingSides(documentType, photos).length) {
      setError("Please add a photo of each required side.");
      return;
    }
    if (ASK_DATE_OF_BIRTH && dateOfBirthError(dateOfBirth)) {
      setError(dateOfBirthError(dateOfBirth) ?? null);
      return;
    }
    if (!confirmed) {
      setError(
        `Please confirm you are ${MIN_LOVE_AGE}+ and agree to the FindLove Terms, Community Guidelines and Privacy Notice.`
      );
      return;
    }
    setError(null);
    setSending(true);
    try {
      const result = await submitVerification({
        documentType,
        photos,
        confirmedAdult: true,
        ...(ASK_DATE_OF_BIRTH ? { dateOfBirth } : {}),
      });
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(
          result.status === "verified"
            ? Haptics.NotificationFeedbackType.Success
            : Haptics.NotificationFeedbackType.Warning
        );
      }
      setPhotos({});
      setCapturing(false);
      if (isAgeVerified(result) && !hasPasscode && !hasSeenSetupPrompt) {
        router.replace("/love/passcode?mode=setup" as any);
      } else if (hasSubmittedAgeVerification(result)) {
        router.replace((myProfile ? "/love" : "/love/create") as any);
      }
    } catch (err) {
      setError(describeError(err, "We couldn't send your ID. Check your connection and try again."));
    } finally {
      setSending(false);
    }
  };

  const checkAgain = async () => {
    setChecking(true);
    try {
      await refreshVerification();
    } catch (err) {
      setError(describeError(err, "We couldn't check your status. Please try again."));
    } finally {
      setChecking(false);
    }
  };

  const showForm = capturing || verification.status === "not_started";

  if (!showForm) {
    const pendingInteraction =
      from === "interaction" &&
      (verification.status === "processing" || verification.status === "manual_review");
    const copy = pendingInteraction
      ? {
          title: "Waiting for age verification",
          message:
            "Your ID is waiting for review. You can keep browsing profiles. Connecting and messaging unlock after approval.",
        }
      : describeAgeVerification(verification);
    const icon =
      verification.status === "verified"
        ? {
            name: "shield-checkmark" as const,
            color: colors.success ?? "#22C55E",
            halo: "rgba(34, 197, 94, 0.10)",
            inner: "rgba(34, 197, 94, 0.18)",
          }
        : verification.status === "rejected"
          ? {
              name: "hand-left-outline" as const,
              color: colors.destructive ?? "#FF5D6C",
              halo: "rgba(255, 93, 108, 0.10)",
              inner: "rgba(255, 93, 108, 0.18)",
            }
          : verification.status === "failed"
            ? {
                name: "alert-circle-outline" as const,
                color: colors.warning ?? "#F59E0B",
                halo: "rgba(245, 158, 11, 0.10)",
                inner: "rgba(245, 158, 11, 0.18)",
              }
            : {
                name: "time-outline" as const,
                color: rose,
                halo: "rgba(255, 31, 107, 0.10)",
                inner: "rgba(255, 31, 107, 0.18)",
              };

    return (
      <LoveScreenShell title="Verify age" onBack={leave} stepLabel={stepLabel}>
        <View style={styles.status}>
          <View style={[styles.statusHalo, { backgroundColor: icon.halo }]}>
            <View style={[styles.statusIconCircle, { backgroundColor: icon.inner }]}>
              <Ionicons name={icon.name} size={32} color={icon.color} />
            </View>
          </View>

          <Text style={[styles.statusTitle, { color: colors.foreground }]} accessibilityRole="header">
            {copy.title}
          </Text>
          <Text style={[styles.statusText, { color: colors.mutedForeground }]}>{copy.message}</Text>
          {error ? <InlineError message={error} /> : null}

          <View style={styles.statusActions}>
            {verification.status === "verified" ? (
              <PrimaryButton
                label={
                  from === "profile"
                    ? "Back to profile"
                    : myProfile
                      ? "Continue to FindLove"
                      : "Continue to profile setup"
                }
                onPress={continueAfterVerified}
              />
            ) : verification.status === "failed" ? (
              <PrimaryButton label="Try again" onPress={() => setCapturing(true)} />
            ) : verification.status === "processing" || verification.status === "manual_review" ? (
              <>
                <PrimaryButton
                  label={checking ? "Checking…" : "Check again"}
                  onPress={() => void checkAgain()}
                  busy={checking}
                />
                <TextButton
                  label={
                    onboardingStep === "complete"
                      ? from === "interaction"
                        ? "Back to browsing"
                        : "Explore people while you wait"
                      : "Continue onboarding"
                  }
                  onPress={continueAfterVerified}
                />
              </>
            ) : (
              <PrimaryButton label="Back to events" onPress={() => router.replace("/(tabs)" as any)} />
            )}

            {SHOW_DEMO_CONTROLS ? (
              <TextButton
                label="Demo: start the ID check again"
                onPress={() => void resetDemoVerification()}
              />
            ) : null}
          </View>
        </View>
      </LoveScreenShell>
    );
  }

  const sides = ID_DOCUMENTS[documentType].sides;
  const ready = missingSides(documentType, photos).length === 0;
  const canSubmit =
    ready &&
    confirmed &&
    (!ASK_DATE_OF_BIRTH || (!!dateOfBirth && !dateOfBirthError(dateOfBirth)));

  return (
    <LoveScreenShell
      title="Verify age"
      onBack={verification.status === "failed" ? () => setCapturing(false) : leave}
      stepLabel={stepLabel}
    >
      {/* Clean Minimal Editorial Intro */}
      <View style={styles.headerBlock}>
        <Text style={[styles.heading, { color: colors.foreground }]}>Confirm your age</Text>
        <Text style={[styles.subheading, { color: colors.mutedForeground }]}>
          Private and used only to verify you&apos;re {MIN_LOVE_AGE}+.
        </Text>
      </View>

      {/* Warning banner if previous attempt failed */}
      {verification.status === "failed" && verification.reason ? (
        <View style={styles.alertBanner}>
          <Ionicons name="alert-circle" size={18} color="#F59E0B" />
          <Text style={[styles.alertText, { color: colors.foreground }]}>
            {verification.reason} ({verification.attemptsLeft} attempts left)
          </Text>
        </View>
      ) : null}

      {/* 1. Sleek Full-Pill Document Type Selector */}
      <View style={styles.sectionBlock}>
        <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>ID TYPE</Text>
        <View style={styles.segmentedPill}>
          {(Object.keys(ID_DOCUMENTS) as IdDocumentType[]).map((type) => {
            const isSelected = documentType === type;
            const doc = ID_DOCUMENTS[type];
            return (
              <Pressable
                key={type}
                onPress={() => {
                  if (Platform.OS !== "web") void Haptics.selectionAsync();
                  setDocumentType(type);
                  setPhotos({});
                  setError(null);
                }}
                style={({ pressed }) => [
                  styles.segmentItem,
                  isSelected && [styles.segmentItemActive, { backgroundColor: rose }],
                  { opacity: pressed ? 0.85 : 1 },
                ]}
                accessibilityRole="radio"
                accessibilityState={{ checked: isSelected }}
              >
                <Ionicons
                  name={type === "national_id" ? "card-outline" : "airplane-outline"}
                  size={16}
                  color={isSelected ? "#FFFFFF" : "rgba(255, 255, 255, 0.56)"}
                />
                <Text
                  style={[
                    styles.segmentText,
                    { color: isSelected ? "#FFFFFF" : "rgba(255, 255, 255, 0.62)" },
                  ]}
                >
                  {doc.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* 2. Spacious, Uncluttered ID Photo Capture Frames */}
      <View style={styles.sectionBlock}>
        <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
          {documentType === "national_id" ? "PHOTOS" : "PASSPORT PHOTO"}
        </Text>
        <View style={styles.photoRow}>
          {sides.map((side) => (
            <IdPhotoSlot
              key={`${documentType}-${side}`}
              label={sideLabel(documentType, side)}
              uri={photos[side]}
              single={sides.length === 1}
              onPicked={(uri) => {
                setError(null);
                setPhotos((p) => ({ ...p, [side]: uri }));
              }}
              onError={setError}
            />
          ))}
        </View>
      </View>

      {/* 3. Date of Birth Picker */}
      {ASK_DATE_OF_BIRTH ? (
        <DateOfBirthPicker
          value={dateOfBirth}
          onChange={(selectedDate) => {
            setError(null);
            setDateOfBirth(selectedDate);
          }}
          error={dateOfBirth ? dateOfBirthError(dateOfBirth) : undefined}
        />
      ) : null}

      {/* Clean Frameless Privacy & Terms Confirmation Row */}
      <View style={styles.confirmRow}>
        <Pressable
          onPress={() => {
            if (Platform.OS !== "web") void Haptics.selectionAsync();
            setError(null);
            setConfirmed((c) => !c);
          }}
          hitSlop={10}
          style={[
            styles.checkboxBox,
            confirmed
              ? { backgroundColor: rose, borderColor: rose }
              : { backgroundColor: "rgba(255, 255, 255, 0.05)", borderColor: "rgba(255, 255, 255, 0.24)" },
          ]}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: confirmed }}
          accessibilityLabel="I confirm I am 18 or older and agree to the FindLove Terms, Community Guidelines and Privacy Notice"
        >
          {confirmed ? <Ionicons name="checkmark" size={14} color="#FFFFFF" /> : null}
        </Pressable>

        <Text style={styles.confirmText}>
          I&apos;m {MIN_LOVE_AGE}+ and agree to the{" "}
          <Text
            style={[styles.termsLink, { color: rose }]}
            onPress={() => openPolicy("terms")}
            accessibilityRole="link"
          >
            Terms
          </Text>
          ,{" "}
          <Text
            style={[styles.termsLink, { color: rose }]}
            onPress={() => openPolicy("guidelines")}
            accessibilityRole="link"
          >
            Guidelines
          </Text>
          , and{" "}
          <Text
            style={[styles.termsLink, { color: rose }]}
            onPress={() => openPolicy("privacy")}
            accessibilityRole="link"
          >
            Privacy Notice
          </Text>
          .
        </Text>
      </View>

      {error ? <InlineError message={error} /> : null}

      {/* Primary Action Pill */}
      <PrimaryButton
        label="Continue"
        onPress={() => void send()}
        busy={sending}
        disabled={!canSubmit}
      />
    </LoveScreenShell>
  );
}

/** Spacious, clean ID photo capture frame without cramped dual mini-buttons. */
function IdPhotoSlot({
  label,
  uri,
  single,
  onPicked,
  onError,
}: {
  label: string;
  uri?: string;
  single: boolean;
  onPicked: (uri: string) => void;
  onError: (message: string) => void;
}) {
  const colors = useColors();
  const rose = colors.primary ?? VIVID_ROSE;
  const [cropSource, setCropSource] = useState<{ uri: string; width: number; height: number } | null>(null);

  const takePhoto = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        onError("Please allow camera access to take a photo of your ID.");
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.85,
      });
      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        setCropSource({ uri: asset.uri, width: asset.width ?? 0, height: asset.height ?? 0 });
      }
    } catch {
      onError("Couldn't open camera. Try gallery instead.");
    }
  };

  const pickGallery = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.85,
      });
      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        setCropSource({ uri: asset.uri, width: asset.width ?? 0, height: asset.height ?? 0 });
      }
    } catch {
      onError("Couldn't open photos. Check permissions and try again.");
    }
  };

  const handlePress = () => {
    if (Platform.OS === "web") {
      void pickGallery();
      return;
    }
    Alert.alert(label, "Add your photo", [
      { text: "Take photo", onPress: () => void takePhoto() },
      { text: "Choose from library", onPress: () => void pickGallery() },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  return (
    <View style={styles.slotWrap}>
      <Pressable
        onPress={handlePress}
        accessibilityRole="button"
        accessibilityLabel={`Upload ${label}`}
        style={({ pressed }) => [
          styles.slotFrame,
          single ? styles.slotFrameSingle : styles.slotFramePair,
          uri ? styles.slotFrameFilled : styles.slotFrameEmpty,
          { opacity: pressed ? 0.86 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] },
        ]}
      >
        {uri ? (
          <>
            <Image source={{ uri }} style={styles.slotImage} resizeMode="cover" />
            <View style={styles.slotOverlayTop}>
              <View style={styles.slotAddedPill}>
                <Ionicons name="checkmark-circle" size={13} color="#22C55E" />
                <Text style={styles.slotAddedText}>Added</Text>
              </View>
            </View>
            <View style={styles.slotOverlayBottom}>
              <Text style={styles.slotFilledLabel} numberOfLines={1}>
                {label}
              </Text>
              <View style={styles.slotChangePill}>
                <Ionicons name="camera-outline" size={12} color="#FFFFFF" />
                <Text style={styles.slotChangeText}>Replace</Text>
              </View>
            </View>
          </>
        ) : (
          <View style={styles.slotEmptyBody}>
            <View style={styles.slotCameraCircle}>
              <Ionicons name="camera-outline" size={22} color={rose} />
            </View>
            <Text style={styles.slotEmptyTitle} numberOfLines={1}>
              {label}
            </Text>
            <Text style={styles.slotEmptyHint} numberOfLines={1}>
              Tap to upload
            </Text>
          </View>
        )}
      </Pressable>

      <CoverImageCropper
        visible={!!cropSource}
        imageUri={cropSource?.uri ?? null}
        imageWidth={cropSource?.width ?? 0}
        imageHeight={cropSource?.height ?? 0}
        aspect={[4, 3]}
        title={`Crop ${label}`}
        accentColor={rose}
        filePrefix="id-doc"
        onCancel={() => setCropSource(null)}
        onConfirm={(cropped) => {
          onPicked(cropped.uri);
          setCropSource(null);
        }}
      />
    </View>
  );
}

function PrimaryButton({
  label,
  onPress,
  busy,
  disabled,
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  const colors = useColors();
  const rose = colors.primary ?? VIVID_ROSE;
  const off = busy || disabled;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [
        styles.primary,
        disabled
          ? styles.primaryDisabled
          : {
              backgroundColor: rose,
              shadowColor: rose,
              shadowOpacity: 0.38,
              shadowRadius: 16,
              shadowOffset: { width: 0, height: 6 },
              elevation: 8,
            },
        {
          opacity: busy || pressed ? 0.86 : 1,
          transform: [{ scale: pressed && !off ? 0.985 : 1 }],
        },
      ]}
      accessibilityRole="button"
      accessibilityState={{ busy, disabled }}
    >
      <Text
        style={[
          styles.primaryText,
          disabled && { color: "rgba(255, 255, 255, 0.36)" },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function TextButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.textBtn, { opacity: pressed ? 0.72 : 1 }]}
      accessibilityRole="button"
    >
      <Text style={styles.textBtnText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  headerBlock: {
    gap: 8,
    marginBottom: 2,
  },
  trustPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(255, 31, 107, 0.12)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 31, 107, 0.28)",
  },
  trustPillText: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.2,
  },
  heading: {
    fontSize: 26,
    letterSpacing: -0.6,
    fontFamily: "Inter_700Bold",
  },
  subheading: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
  },
  alertBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderRadius: 16,
    borderWidth: 1,
    backgroundColor: "rgba(245, 158, 11, 0.12)",
    borderColor: "rgba(245, 158, 11, 0.30)",
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  alertText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_500Medium",
  },
  sectionBlock: {
    gap: 9,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionLabel: {
    fontSize: 11,
    letterSpacing: 1.1,
    fontFamily: "Inter_700Bold",
  },
  sectionHint: {
    color: "rgba(255, 255, 255, 0.44)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  segmentedPill: {
    flexDirection: "row",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
    backgroundColor: "rgba(255, 255, 255, 0.045)",
    padding: 4,
    gap: 4,
  },
  segmentItem: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    minHeight: 42,
    borderRadius: 999,
  },
  segmentItemActive: {
    shadowColor: VIVID_ROSE,
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  segmentText: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  photoRow: {
    flexDirection: "row",
    gap: 12,
  },
  slotWrap: {
    flex: 1,
  },
  slotFrame: {
    width: "100%",
    borderRadius: 20,
    overflow: "hidden",
    position: "relative",
  },
  slotFrameSingle: {
    aspectRatio: 1.58,
  },
  slotFramePair: {
    aspectRatio: 1.08,
  },
  slotFrameEmpty: {
    borderWidth: 1.25,
    borderStyle: "dashed",
    borderColor: "rgba(255, 255, 255, 0.18)",
    backgroundColor: "rgba(255, 255, 255, 0.035)",
  },
  slotFrameFilled: {
    borderWidth: 1.5,
    borderColor: "rgba(34, 197, 94, 0.55)",
    backgroundColor: "#14151E",
  },
  slotImage: {
    width: "100%",
    height: "100%",
  },
  slotEmptyBody: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
    gap: 6,
  },
  slotCameraCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "rgba(255, 31, 107, 0.13)",
    borderWidth: 1,
    borderColor: "rgba(255, 31, 107, 0.28)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  slotEmptyTitle: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
  },
  slotEmptyHint: {
    color: "rgba(255, 255, 255, 0.46)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
    textAlign: "center",
  },
  slotOverlayTop: {
    position: "absolute",
    top: 8,
    right: 8,
  },
  slotAddedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(10, 12, 18, 0.78)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(34, 197, 94, 0.45)",
  },
  slotAddedText: {
    color: "#D9FBE6",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  slotOverlayBottom: {
    position: "absolute",
    left: 8,
    right: 8,
    bottom: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    backgroundColor: "rgba(10, 11, 18, 0.76)",
    borderRadius: 12,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  slotFilledLabel: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  slotChangePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  slotChangeText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  confirmRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 4,
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  confirmText: {
    flex: 1,
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 13,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
  },
  termsLink: {
    fontFamily: "Inter_600SemiBold",
    textDecorationLine: "underline",
  },
  primary: {
    width: "100%",
    minHeight: 54,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 22,
    marginTop: 4,
  },
  primaryDisabled: {
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  primaryText: {
    color: "#FFFFFF",
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
  },
  textBtn: {
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
  },
  textBtnText: {
    color: "rgba(255, 255, 255, 0.68)",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  status: {
    alignItems: "center",
    paddingVertical: 40,
    gap: 14,
  },
  statusHalo: {
    width: 92,
    height: 92,
    borderRadius: 46,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  statusIconCircle: {
    width: 66,
    height: 66,
    borderRadius: 33,
    alignItems: "center",
    justifyContent: "center",
  },
  statusTitle: {
    fontSize: 23,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.4,
    textAlign: "center",
  },
  statusText: {
    fontSize: 14,
    lineHeight: 21,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    maxWidth: 360,
  },
  statusActions: {
    width: "100%",
    marginTop: 12,
    gap: 8,
    alignItems: "center",
  },
});
