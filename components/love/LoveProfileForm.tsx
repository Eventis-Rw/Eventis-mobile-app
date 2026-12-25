import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import { chooseProfilePhoto, ProfilePhotoCrop } from "@/components/profile/ProfilePhotoCrop";
import React, { useState } from "react";
import { Image, Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { LOVE_PHOTO_SLOTS, removeLovePhoto, setLovePhoto } from "@/utils/findLovePhotos";
import { FormField } from "@/components/OrganisationForm";
import { CountryPicker } from "@/components/love/CountryPicker";
import { InlineError } from "@/components/profile/ProfileSection";
import { MembershipBadge } from "@/components/love/MembershipBadge";
import type { LoveAccountType } from "@/constants/loveProfiles";
import type { ApiInstallmentPlan } from "@/services/findLoveApi";
import { FINDLOVE_PHONE_VERIFICATION_ENABLED } from "@/services/findLovePhoneVerification";
import { USE_FINDLOVE_API } from "@/services/findLoveService";
import { formatMinorAmount } from "@/services/manualPaymentsService";
import { useColors } from "@/hooks/useColors";
import { formatMembershipPrice, MEMBERSHIP_INTERVALS, membershipPlan, type MembershipInterval } from "@/utils/findLoveMembership";
import {
  LOVE_GENDERS,
  LOVE_INTERESTED_IN,
  LOVE_USERNAME_MAX,
  type LoveGender,
  type LoveInterestedIn,
} from "@/utils/findLoveProfile";

export interface LoveProfileFormValues {
  username: string;
  gender?: LoveGender;
  /** Who they want to meet; the Home grid starts on it. */
  interestedIn?: LoveInterestedIn;
  /** ISO code from LOVE_COUNTRIES; decides who the member discovers. */
  country?: string;
  /** Create only. Membership changes after that go through the upgrade flow. */
  accountType?: LoveAccountType;
  /** Create only: the billing period chosen with the account type. */
  membershipInterval?: MembershipInterval;
  photoUrls: string[];
}

export type LoveProfileFormErrors = Partial<
  Record<"username" | "gender" | "interestedIn" | "country" | "accountType" | "photoUrls" | "phone", string>
>;

interface Props {
  values: LoveProfileFormValues;
  errors: LoveProfileFormErrors;
  onChange: (next: LoveProfileFormValues) => void;
  onBlur: (field: keyof LoveProfileFormErrors) => void;
  /** Read-only number on edit screens; creation supplies editable phoneSetup controls. */
  phone?: string;
  /** Create only: editable phone and frontend preview confirmation controls. */
  phoneSetup?: React.ReactNode;
  /** Create only: lets the member pick Public or Private and a billing period. */
  showAccountType?: boolean;
  membershipPlans?: ApiInstallmentPlan[];
  membershipPlansLoading?: boolean;
  membershipPlansError?: string;
  onRetryPlans?: () => void;
  disabled?: boolean;
}

const VIVID_ROSE = "#FF1F6B";

function tapHaptic() {
  if (Platform.OS !== "web") {
    void Haptics.selectionAsync().catch(() => {});
  }
}

/** Fields shared by "Create profile" and "Edit profile" — open-canvas Midnight Obsidian + Vivid Rose layout. */
export function LoveProfileForm({
  values,
  errors,
  onChange,
  onBlur,
  phone,
  phoneSetup,
  showAccountType,
  disabled,
  membershipPlans,
  membershipPlansLoading,
  membershipPlansError,
  onRetryPlans,
}: Props) {
  const colors = useColors();
  const rose = colors.primary ?? VIVID_ROSE;
  const selectedInterval = values.membershipInterval ?? "month";

  const set = <K extends keyof LoveProfileFormValues>(key: K, value: LoveProfileFormValues[K]) =>
    onChange({ ...values, [key]: value });

  return (
    <View style={styles.root}>
      {/* 1. Photos Grid */}
      <Section title="Photos" hint="Main and cover photos are required. Add up to two more.">
        <PhotoSlots
          photoUrls={values.photoUrls}
          onChange={(photoUrls) => {
            set("photoUrls", photoUrls);
            onBlur("photoUrls");
          }}
          disabled={disabled}
        />
        {errors.photoUrls ? <InlineError message={errors.photoUrls} /> : null}
      </Section>

      <View style={styles.hairline} />

      {/* 2. Identity & Preferences (Open-canvas flow — zero heavy card box!) */}
      <Section title="About you">
        <View style={styles.fieldStack}>
          <View style={styles.fieldBlock}>
            <FormField
              label="Username"
              required
              icon="at-outline"
              placeholder="e.g. amara.k"
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={LOVE_USERNAME_MAX + 1}
              value={values.username}
              onChangeText={(text) => set("username", text)}
              onBlur={() => onBlur("username")}
              error={errors.username}
              editable={!disabled}
            />
            <Text style={styles.microHint}>
              Shown on FindLove instead of your Eventis name.
            </Text>
          </View>

          <View style={styles.group}>
            <Text style={styles.label}>
              I am a <Text style={{ color: rose }}>*</Text>
            </Text>
            <View style={styles.pillRow} accessibilityRole="radiogroup">
              {LOVE_GENDERS.map((gender) => {
                const selected = values.gender === gender;
                return (
                  <Pressable
                    key={gender}
                    onPress={() => {
                      tapHaptic();
                      set("gender", gender);
                      onBlur("gender");
                    }}
                    disabled={disabled}
                    style={({ pressed }) => [
                      styles.choicePill,
                      selected
                        ? [styles.choicePillActive, { backgroundColor: rose, borderColor: rose }]
                        : {
                            backgroundColor: "rgba(255, 255, 255, 0.045)",
                            borderColor: errors.gender ? "#FF5D6C" : "rgba(255, 255, 255, 0.11)",
                          },
                      { opacity: pressed ? 0.84 : 1 },
                    ]}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected, disabled }}
                  >
                    <Text
                      style={[
                        styles.choiceText,
                        { color: selected ? "#FFFFFF" : "rgba(255, 255, 255, 0.78)" },
                      ]}
                    >
                      {gender}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {errors.gender ? <InlineError message={errors.gender} /> : null}
          </View>

          <View style={styles.group}>
            <Text style={styles.label}>
              Interested in <Text style={{ color: rose }}>*</Text>
            </Text>
            <View style={styles.pillRow} accessibilityRole="radiogroup">
              {LOVE_INTERESTED_IN.map(({ value, label }) => {
                const selected = values.interestedIn === value;
                return (
                  <Pressable
                    key={value}
                    onPress={() => {
                      tapHaptic();
                      set("interestedIn", value);
                      onBlur("interestedIn");
                    }}
                    disabled={disabled}
                    style={({ pressed }) => [
                      styles.choicePill,
                      selected
                        ? [styles.choicePillActive, { backgroundColor: rose, borderColor: rose }]
                        : {
                            backgroundColor: "rgba(255, 255, 255, 0.045)",
                            borderColor: errors.interestedIn ? "#FF5D6C" : "rgba(255, 255, 255, 0.11)",
                          },
                      { opacity: pressed ? 0.84 : 1 },
                    ]}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected, disabled }}
                  >
                    <Text
                      style={[
                        styles.choiceText,
                        { color: selected ? "#FFFFFF" : "rgba(255, 255, 255, 0.78)" },
                      ]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {errors.interestedIn ? <InlineError message={errors.interestedIn} /> : null}
          </View>

          <View style={styles.fieldBlock}>
            <CountryPicker
              value={values.country}
              onChange={(country) => {
                set("country", country);
                onBlur("country");
              }}
              error={errors.country}
              disabled={disabled}
            />
          </View>
        </View>
      </Section>

      {/* 3. Phone Setup / Read-Only Phone (re-enabled via FINDLOVE_PHONE_VERIFICATION_ENABLED) */}
      {FINDLOVE_PHONE_VERIFICATION_ENABLED ? (
        <>
          <View style={styles.hairline} />
          <Section title="Phone">
            {phoneSetup ?? (
              <View style={styles.group}>
                <View style={styles.readOnly}>
                  <Ionicons name="call-outline" size={18} color="rgba(255, 255, 255, 0.52)" />
                  <Text style={styles.readOnlyText} numberOfLines={1}>
                    {phone || "No phone number added"}
                  </Text>
                  <Ionicons name="lock-closed-outline" size={14} color="rgba(255, 255, 255, 0.44)" />
                </View>
                <Text style={styles.microHint}>
                  Kept private and never shown on your profile.
                </Text>
              </View>
            )}
          </Section>
        </>
      ) : null}

      {/* 4. Membership / Account Type (Create only) */}
      {showAccountType ? (
        <>
          <View style={styles.hairline} />
          <AccountTypeSection
            accountType={values.accountType}
            membershipInterval={selectedInterval}
            onSelectAccountType={(next) => set("accountType", next)}
            onSelectInterval={(next) => set("membershipInterval", next)}
            error={errors.accountType}
            membershipPlans={membershipPlans}
            membershipPlansLoading={membershipPlansLoading}
            membershipPlansError={membershipPlansError}
            onRetryPlans={onRetryPlans}
            disabled={disabled}
          />
        </>
      ) : null}
    </View>
  );
}

/** Reusable Public / Private membership & billing period selector. */
export function AccountTypeSection({
  accountType,
  membershipInterval,
  onSelectAccountType,
  onSelectInterval,
  error,
  membershipPlans,
  membershipPlansLoading,
  membershipPlansError,
  onRetryPlans,
  disabled,
}: {
  accountType?: LoveAccountType;
  membershipInterval: MembershipInterval;
  onSelectAccountType: (next: LoveAccountType) => void;
  onSelectInterval: (next: MembershipInterval) => void;
  error?: string;
  membershipPlans?: ApiInstallmentPlan[];
  membershipPlansLoading?: boolean;
  membershipPlansError?: string;
  onRetryPlans?: () => void;
  disabled?: boolean;
}) {
  const colors = useColors();
  const rose = colors.primary ?? VIVID_ROSE;
  const priceLabel = (type: LoveAccountType) => {
    if (!USE_FINDLOVE_API) return periodPrice(type, membershipInterval);
    if (!membershipPlans && !membershipPlansLoading && !membershipPlansError) {
      return type === "private" ? "VIP paid plan" : "Standard paid plan";
    }
    const plan = membershipPlans?.find(
      (row) => row.accountType === type && row.interval === membershipInterval
    );
    return plan
      ? `${formatMinorAmount(plan.priceMinor, plan.currency)} / ${MEMBERSHIP_INTERVALS.find((row) => row.id === membershipInterval)?.periodLabel}`
      : membershipPlansLoading
        ? "Loading…"
        : type === "private"
          ? "VIP paid plan"
          : "Standard paid plan";
  };

  return (
    <Section title="Membership">
      {membershipPlansError ? (
        <View style={styles.planErrorWrap}>
          <InlineError message={membershipPlansError} />
          <Pressable onPress={onRetryPlans} accessibilityRole="button">
            <Text style={[styles.retryText, { color: rose }]}>Retry prices</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.planList}>
        <AccountTypeOption
          type="public"
          title={priceLabel("public")}
          description="Small fee · Discover & connect with Public members, basic filters & text/photo chat."
          selected={accountType === "public"}
          onPress={() => {
            tapHaptic();
            onSelectAccountType("public");
          }}
          disabled={disabled}
        />
        <AccountTypeOption
          type="private"
          title={priceLabel("private")}
          description="VIP privacy · Hidden from Public accounts, discover everyone, advanced filters, voice/video calls & passcode lock."
          selected={accountType === "private"}
          onPress={() => {
            tapHaptic();
            onSelectAccountType("private");
          }}
          disabled={disabled}
        />
      </View>
      {error ? <InlineError message={error} /> : null}

      {accountType ? (
        <View style={styles.periodSection}>
          <Text style={styles.periodHeading}>Billing period</Text>
          <View style={styles.periodTrack} accessibilityRole="radiogroup">
            {MEMBERSHIP_INTERVALS.map((option) => {
              const selected = membershipInterval === option.id;
              return (
                <Pressable
                  key={option.id}
                  onPress={() => {
                    tapHaptic();
                    onSelectInterval(option.id);
                  }}
                  disabled={disabled}
                  style={({ pressed }) => [
                    styles.periodPill,
                    selected && [styles.periodPillActive, { backgroundColor: rose }],
                    { opacity: pressed ? 0.85 : 1 },
                  ]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected, disabled }}
                >
                  <Text
                    style={[
                      styles.periodText,
                      { color: selected ? "#FFFFFF" : "rgba(255, 255, 255, 0.65)" },
                    ]}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
    </Section>
  );
}

/** "RWF 999 / month": the amount follows the billing period chosen above. */
function periodPrice(type: LoveAccountType, interval: MembershipInterval): string {
  const plan = membershipPlan(type, interval);
  return `${formatMembershipPrice(plan.price)} / ${plan.periodLabel}`;
}

function PhotoSlots({
  photoUrls,
  onChange,
  disabled,
}: {
  photoUrls: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const colors = useColors();
  const rose = colors.primary ?? VIVID_ROSE;
  const [pickError, setPickError] = useState<string | null>(null);

  const [crop, setCrop] = useState<{
    photo: NonNullable<Awaited<ReturnType<typeof chooseProfilePhoto>>>;
    index: number;
  }>();

  const pick = async (index: number) => {
    setPickError(null);
    try {
      const photo = await chooseProfilePhoto();
      if (photo) setCrop({ photo, index });
    } catch {
      setPickError("Couldn't open your photos. Check permissions and try again.");
    }
  };

  const remove = (index: number) => {
    tapHaptic();
    onChange(removeLovePhoto(photoUrls, index));
  };

  const profileSlot = LOVE_PHOTO_SLOTS[0];
  const profileUri = photoUrls[0];
  const otherSlots = LOVE_PHOTO_SLOTS.slice(1);

  return (
    <View style={styles.photoBlock}>
      {crop ? (
        <ProfilePhotoCrop
          photo={crop.photo}
          aspectRatio={LOVE_PHOTO_SLOTS[crop.index].aspectRatio}
          circular={LOVE_PHOTO_SLOTS[crop.index].circular}
          onCancel={() => setCrop(undefined)}
          onSave={(uri) => {
            onChange(setLovePhoto(photoUrls, crop.index, uri));
            setCrop(undefined);
          }}
        />
      ) : null}

      {/* Centered Circular Profile Photo (Slot 0) */}
      <View style={styles.avatarSection}>
        <View style={styles.avatarRingWrap}>
          <Pressable
            onPress={() => void pick(0)}
            disabled={disabled}
            style={({ pressed }) => [
              styles.avatarCircleSlot,
              profileUri ? styles.avatarCircleFilled : styles.avatarCircleEmpty,
              { opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
            ]}
            accessibilityRole="button"
            accessibilityLabel={
              profileUri
                ? `Change ${profileSlot.label.toLowerCase()}`
                : `Add ${profileSlot.label.toLowerCase()}`
            }
          >
            {profileUri ? (
              <Image source={{ uri: profileUri }} style={styles.avatarCircleImg} resizeMode="cover" />
            ) : (
              <View style={styles.avatarEmptyInner}>
                <Ionicons name="camera-outline" size={28} color={rose} />
              </View>
            )}
          </Pressable>

          {profileUri ? (
            <Pressable
              onPress={() => remove(0)}
              disabled={disabled}
              hitSlop={8}
              style={({ pressed }) => [styles.avatarRemoveBtn, { opacity: pressed ? 0.75 : 1 }]}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${profileSlot.label.toLowerCase()}`}
            >
              <Ionicons name="close" size={14} color="#FFFFFF" />
            </Pressable>
          ) : (
            <Pressable
              onPress={() => void pick(0)}
              disabled={disabled}
              hitSlop={8}
              style={[styles.avatarAddBadge, { backgroundColor: rose }]}
              accessibilityRole="button"
              accessibilityLabel={`Add ${profileSlot.label.toLowerCase()}`}
            >
              <Ionicons name="add" size={16} color="#FFFFFF" />
            </Pressable>
          )}
        </View>
        <Text style={styles.avatarTitle}>Profile photo</Text>
        <Text style={styles.avatarSub}>Required</Text>
      </View>

      {/* Symmetrical 3-Column Row: Cover (Required) + 2 Optional Extras */}
      <View style={styles.photoRowThree}>
        {otherSlots.map((slot, offset) => {
          const index = offset + 1;
          const uri = photoUrls[index];
          const label = slot.label;
          const shortTag = index === 1 ? "Cover" : `Extra ${index - 1}`;

          return (
            <View key={index} style={styles.photoCellThird}>
              <Pressable
                onPress={() => void pick(index)}
                disabled={disabled}
                style={({ pressed }) => [
                  styles.photoSlot,
                  uri
                    ? styles.photoSlotFilled
                    : slot.required
                      ? styles.photoSlotRequired
                      : styles.photoSlotOptional,
                  { opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
                ]}
                accessibilityRole="button"
                accessibilityLabel={uri ? `Change ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`}
              >
                {uri ? (
                  <>
                    <Image source={{ uri }} style={styles.photoImg} resizeMode="cover" />
                    <View style={styles.photoTagPill}>
                      <Text style={styles.photoTagText}>{shortTag}</Text>
                    </View>
                  </>
                ) : (
                  <View style={styles.photoEmpty}>
                    <View
                      style={[
                        styles.photoAddCircle,
                        slot.required
                          ? { backgroundColor: "rgba(255, 31, 107, 0.14)", borderColor: "rgba(255, 31, 107, 0.30)" }
                          : { backgroundColor: "rgba(255, 255, 255, 0.06)", borderColor: "rgba(255, 255, 255, 0.14)" },
                      ]}
                    >
                      <Ionicons
                        name="add"
                        size={20}
                        color={slot.required ? rose : "rgba(255, 255, 255, 0.62)"}
                      />
                    </View>
                    <Text style={styles.photoEmptyTitle} numberOfLines={1}>
                      {shortTag}
                    </Text>
                    <Text style={styles.photoEmptySub} numberOfLines={1}>
                      {slot.required ? "Required" : "Optional"}
                    </Text>
                  </View>
                )}
              </Pressable>

              {uri ? (
                <Pressable
                  onPress={() => remove(index)}
                  disabled={disabled}
                  hitSlop={8}
                  style={({ pressed }) => [styles.removeBtn, { opacity: pressed ? 0.75 : 1 }]}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${label.toLowerCase()}`}
                >
                  <Ionicons name="close" size={14} color="#FFFFFF" />
                </Pressable>
              ) : null}
            </View>
          );
        })}
      </View>
      {pickError ? <InlineError message={pickError} /> : null}
    </View>
  );
}

function AccountTypeOption({
  type,
  title,
  description,
  selected,
  onPress,
  disabled,
}: {
  type: LoveAccountType;
  title: string;
  description: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  const colors = useColors();
  const rose = colors.primary ?? VIVID_ROSE;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.option,
        selected
          ? {
              backgroundColor: "rgba(255, 31, 107, 0.08)",
              borderColor: rose,
            }
          : {
              backgroundColor: "rgba(255, 255, 255, 0.04)",
              borderColor: "rgba(255, 255, 255, 0.10)",
            },
        { opacity: disabled && !selected ? 0.55 : pressed ? 0.88 : 1 },
      ]}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
    >
      <View style={styles.optionBody}>
        <View style={styles.optionTitleRow}>
          <MembershipBadge type={type} />
          <Text style={styles.optionTitle}>{title}</Text>
        </View>
        <Text style={styles.optionText}>{description}</Text>
      </View>
      <View
        style={[
          styles.radioOuter,
          { borderColor: selected ? rose : "rgba(255, 255, 255, 0.28)" },
        ]}
      >
        {selected ? <View style={[styles.radioInner, { backgroundColor: rose }]} /> : null}
      </View>
    </Pressable>
  );
}

export function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>{title.toUpperCase()}</Text>
        {hint ? <Text style={styles.sectionHint}>{hint}</Text> : null}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 22 },
  hairline: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  section: { gap: 12 },
  sectionHead: { gap: 4 },
  sectionTitle: {
    color: "rgba(255, 255, 255, 0.46)",
    fontSize: 11,
    letterSpacing: 1.1,
    fontFamily: "Inter_700Bold",
  },
  sectionHint: {
    color: "rgba(255, 255, 255, 0.54)",
    fontSize: 13,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
  },
  fieldStack: { gap: 18 },
  fieldBlock: { gap: 6 },
  microHint: {
    color: "rgba(255, 255, 255, 0.46)",
    fontSize: 12,
    lineHeight: 17,
    fontFamily: "Inter_400Regular",
  },
  group: { gap: 9 },
  label: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  pillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 9,
  },
  choicePill: {
    flexGrow: 1,
    flexBasis: "30%",
    minHeight: 46,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  choicePillActive: {
    shadowColor: VIVID_ROSE,
    shadowOpacity: 0.34,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  choiceText: {
    fontSize: 14,
    textAlign: "center",
    fontFamily: "Inter_600SemiBold",
  },
  readOnly: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
    backgroundColor: "rgba(255, 255, 255, 0.04)",
    paddingHorizontal: 14,
    minHeight: 52,
  },
  readOnlyText: {
    flex: 1,
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 15,
    fontFamily: "Inter_500Medium",
  },
  photoBlock: { gap: 16 },
  avatarSection: {
    alignItems: "center",
    paddingTop: 4,
    gap: 4,
  },
  avatarRingWrap: {
    position: "relative",
    width: 112,
    height: 112,
    marginBottom: 4,
  },
  avatarCircleSlot: {
    width: 112,
    height: 112,
    borderRadius: 56,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarCircleImg: {
    width: 108,
    height: 108,
    borderRadius: 54,
  },
  avatarCircleEmpty: {
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: "rgba(255, 31, 107, 0.45)",
    backgroundColor: "rgba(255, 31, 107, 0.06)",
  },
  avatarCircleFilled: {
    borderWidth: 2,
    borderColor: "rgba(255, 31, 107, 0.65)",
    backgroundColor: "#14151E",
  },
  avatarEmptyInner: {
    alignItems: "center",
    justifyContent: "center",
  },
  avatarAddBadge: {
    position: "absolute",
    right: 2,
    bottom: 2,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2.5,
    borderColor: "#07070B",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarRemoveBtn: {
    position: "absolute",
    right: 2,
    top: 2,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(10, 11, 18, 0.84)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.28)",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarTitle: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  avatarSub: {
    color: "rgba(255, 255, 255, 0.46)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  photoRowThree: {
    flexDirection: "row",
    gap: 10,
  },
  photoCellThird: {
    flex: 1,
    position: "relative",
  },
  photoSlot: {
    width: "100%",
    aspectRatio: 0.78,
    borderRadius: 18,
    overflow: "hidden",
    position: "relative",
  },
  photoSlotRequired: {
    borderWidth: 1.25,
    borderStyle: "dashed",
    borderColor: "rgba(255, 31, 107, 0.38)",
    backgroundColor: "rgba(255, 31, 107, 0.04)",
  },
  photoSlotOptional: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "rgba(255, 255, 255, 0.15)",
    backgroundColor: "rgba(255, 255, 255, 0.03)",
  },
  photoSlotFilled: {
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
    backgroundColor: "#14151E",
  },
  photoImg: {
    width: "100%",
    height: "100%",
  },
  photoEmpty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 10,
  },
  photoAddCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  photoEmptyTitle: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  photoEmptySub: {
    color: "rgba(255, 255, 255, 0.44)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  photoTagPill: {
    position: "absolute",
    left: 8,
    bottom: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(10, 11, 18, 0.74)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
  },
  photoTagText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  removeBtn: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(10, 11, 18, 0.78)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.26)",
    alignItems: "center",
    justifyContent: "center",
  },
  planErrorWrap: { gap: 6 },
  retryText: { fontSize: 13.5, fontFamily: "Inter_600SemiBold" },
  planList: { gap: 10 },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 20,
    borderWidth: 1.25,
    padding: 15,
  },
  optionBody: { flex: 1, gap: 5 },
  optionTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  optionTitle: {
    color: "#FFFFFF",
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
  },
  optionText: {
    color: "rgba(255, 255, 255, 0.58)",
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_400Regular",
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.75,
    alignItems: "center",
    justifyContent: "center",
  },
  radioInner: {
    width: 11,
    height: 11,
    borderRadius: 5.5,
  },
  periodSection: {
    gap: 9,
    marginTop: 4,
  },
  periodHeading: {
    color: "rgba(255, 255, 255, 0.68)",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  periodTrack: {
    flexDirection: "row",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
    backgroundColor: "rgba(255, 255, 255, 0.045)",
    padding: 4,
    gap: 4,
  },
  periodPill: {
    flex: 1,
    minHeight: 40,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  periodPillActive: {
    shadowColor: VIVID_ROSE,
    shadowOpacity: 0.34,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  periodText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
});
