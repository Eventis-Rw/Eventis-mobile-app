import { Ionicons } from "@expo/vector-icons";
import { chooseProfilePhoto, ProfilePhotoCrop } from "@/components/profile/ProfilePhotoCrop";
import React, { useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";

import { LOVE_PHOTO_SLOTS, removeLovePhoto, setLovePhoto } from "@/utils/findLovePhotos";
import { FormField } from "@/components/OrganisationForm";
import { CountryPicker } from "@/components/love/CountryPicker";
import { InlineError } from "@/components/profile/ProfileSection";
import { MembershipBadge } from "@/components/love/MembershipBadge";
import type { LoveAccountType } from "@/constants/loveProfiles";
import type { ApiInstallmentPlan } from "@/services/findLoveApi";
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

export type LoveProfileFormErrors = Partial<Record<"username" | "gender" | "interestedIn" | "country" | "accountType" | "photoUrls" | "phone", string>>;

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

/** Fields shared by "Create profile" and "Edit profile". */
export function LoveProfileForm({ values, errors, onChange, onBlur, phone, phoneSetup, showAccountType, disabled, membershipPlans, membershipPlansLoading, membershipPlansError, onRetryPlans }: Props) {
  const colors = useColors();
  const selectedInterval = values.membershipInterval ?? "month";
  const priceLabel = (type: LoveAccountType) => {
    if (type === "public") return "Free";
    if (!USE_FINDLOVE_API) return periodPrice(type, selectedInterval);
    if (!membershipPlans && !membershipPlansLoading && !membershipPlansError) return "Paid membership";
    const plan = membershipPlans?.find((row) => row.accountType === type && row.interval === selectedInterval);
    return plan ? `${formatMinorAmount(plan.priceMinor, plan.currency)} / ${MEMBERSHIP_INTERVALS.find((row) => row.id === selectedInterval)?.periodLabel}`
      : membershipPlansLoading ? "Loading prices…" : "Not available";
  };
  const set = <K extends keyof LoveProfileFormValues>(key: K, value: LoveProfileFormValues[K]) =>
    onChange({ ...values, [key]: value });

  return (
    <View style={styles.root}>
      <Section
        title="Pictures"
        hint="Add a profile picture and a background picture. You can also add two optional extra pictures."
      >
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

      <Section title="About you">
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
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
          <Text style={[styles.hint, { color: colors.mutedForeground }]}>
            Shown to other members instead of your Eventis name. Letters, numbers, dots and underscores.
          </Text>

          <View style={styles.group}>
            <Text style={[styles.label, { color: colors.foreground }]}>
              I am a <Text style={{ color: colors.destructive }}>*</Text>
            </Text>
            <View style={styles.row} accessibilityRole="radiogroup">
              {LOVE_GENDERS.map((gender) => {
                const selected = values.gender === gender;
                return (
                  <Pressable
                    key={gender}
                    onPress={() => {
                      set("gender", gender);
                      onBlur("gender");
                    }}
                    disabled={disabled}
                    style={[
                      styles.choice,
                      {
                        backgroundColor: selected ? colors.primary : colors.secondary,
                        borderColor: selected ? colors.primary : errors.gender ? colors.destructive : colors.border,
                      },
                    ]}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected, disabled }}
                  >
                    <Text style={[styles.choiceText, { color: selected ? "#FFFFFF" : colors.foreground }]}>{gender}</Text>
                  </Pressable>
                );
              })}
            </View>
            {errors.gender ? <InlineError message={errors.gender} /> : null}
          </View>

          <View style={styles.group}>
            <Text style={[styles.label, { color: colors.foreground }]}>
              Interested in <Text style={{ color: colors.destructive }}>*</Text>
            </Text>
            <View style={styles.row} accessibilityRole="radiogroup">
              {LOVE_INTERESTED_IN.map(({ value, label }) => {
                const selected = values.interestedIn === value;
                return (
                  <Pressable
                    key={value}
                    onPress={() => {
                      set("interestedIn", value);
                      onBlur("interestedIn");
                    }}
                    disabled={disabled}
                    style={[
                      styles.choice,
                      {
                        backgroundColor: selected ? colors.primary : colors.secondary,
                        borderColor: selected ? colors.primary : errors.interestedIn ? colors.destructive : colors.border,
                      },
                    ]}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected, disabled }}
                  >
                    <Text style={[styles.choiceText, { color: selected ? "#FFFFFF" : colors.foreground }]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
            {errors.interestedIn ? <InlineError message={errors.interestedIn} /> : null}
            <Text style={[styles.hint, { color: colors.mutedForeground }]}>
              Let people know who you would like to meet.
            </Text>
          </View>

          <CountryPicker
            value={values.country}
            onChange={(country) => {
              set("country", country);
              onBlur("country");
            }}
            error={errors.country}
            disabled={disabled}
          />
          <Text style={[styles.hint, { color: colors.mutedForeground }]}>
            Your location appears on your profile.
          </Text>

          {phoneSetup ?? <View style={styles.group}>
            <Text style={[styles.label, { color: colors.foreground }]}>Phone number</Text>
            <View style={[styles.readOnly, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
              <Ionicons name="call-outline" size={18} color={colors.mutedForeground} />
              <Text style={[styles.readOnlyText, { color: colors.mutedForeground }]} numberOfLines={1}>
                {phone || "No FindLove phone number added"}
              </Text>
              <Ionicons name="lock-closed-outline" size={14} color={colors.mutedForeground} />
            </View>
            <Text style={[styles.hint, { color: colors.mutedForeground }]}>
              Saved for your FindLove setup on this device (preview). It is never shown to other members.
            </Text>
          </View>}
        </View>
      </Section>

      {showAccountType ? (
        <Section title="Account type">
          {membershipPlansError ? <View><InlineError message={membershipPlansError} /><Pressable onPress={onRetryPlans} accessibilityRole="button"><Text style={{ color: colors.primary }}>Retry membership prices</Text></Pressable></View> : null}
          <AccountTypeOption
            type="public"
            title={priceLabel("public")}
            description="Discover everyone and connect with Public members."
            selected={values.accountType === "public"}
            onPress={() => set("accountType", "public")}
            disabled={disabled}
          />
          <AccountTypeOption
            type="private"
            title={priceLabel("private")}
            description="Connect with anyone, including Private members."
            selected={values.accountType === "private"}
            onPress={() => set("accountType", "private")}
            disabled={disabled}
          />
          {errors.accountType ? <InlineError message={errors.accountType} /> : null}

          {values.accountType === "private" ? (
            <>
              <Text style={[styles.periodHeading, { color: colors.foreground }]}>Choose a billing period</Text>
              <View style={styles.periods} accessibilityRole="radiogroup">
                {MEMBERSHIP_INTERVALS.map((option) => {
                  const selected = selectedInterval === option.id;
                  return (
                    <Pressable
                      key={option.id}
                      onPress={() => set("membershipInterval", option.id)}
                      disabled={disabled}
                      style={[
                        styles.period,
                        {
                          backgroundColor: selected ? colors.primary : colors.secondary,
                          borderColor: selected ? colors.primary : colors.border,
                        },
                      ]}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected, disabled }}
                    >
                      <Text style={[styles.periodText, { color: selected ? "#FFFFFF" : colors.foreground }]}>
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : null}
        </Section>
      ) : null}
    </View>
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
  const [pickError, setPickError] = useState<string | null>(null);

  const [crop, setCrop] = useState<{ photo: NonNullable<Awaited<ReturnType<typeof chooseProfilePhoto>>>; index: number }>();
  const pick = async (index: number) => {
    setPickError(null);
    try {
      const photo = await chooseProfilePhoto();
      if (photo) setCrop({ photo, index });
    } catch {
      setPickError("We couldn't open your photos. Check photo permissions and try again.");
    }
  };

  const remove = (index: number) => onChange(removeLovePhoto(photoUrls, index));

  return (
    <View style={styles.photoBlock}>
      {crop && <ProfilePhotoCrop photo={crop.photo} aspectRatio={LOVE_PHOTO_SLOTS[crop.index].aspectRatio} circular={LOVE_PHOTO_SLOTS[crop.index].circular} onCancel={() => setCrop(undefined)} onSave={uri => {
        onChange(setLovePhoto(photoUrls, crop.index, uri));
        setCrop(undefined);
      }} />}
      <View style={styles.photoRow}>
        {LOVE_PHOTO_SLOTS.map((slot, index) => {
          const uri = photoUrls[index];
          const label = slot.label;
          return (
            <View key={index} style={styles.photoCell}>
              <Pressable
                onPress={() => void pick(index)}
                disabled={disabled}
                style={[
                  styles.photoSlot,
                  {
                    backgroundColor: colors.secondary,
                    borderColor: uri ? colors.border : colors.primary,
                    borderRadius: slot.circular ? 999 : 18,
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel={uri ? `Change ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`}
              >
                {uri ? (
                  <Image source={{ uri }} style={styles.photoImg} />
                ) : (
                  <View style={styles.photoEmpty}>
                    <Ionicons name="add" size={28} color={colors.primary} />
                    <Text style={[styles.photoEmptyText, { color: colors.mutedForeground }]}>{label}</Text>
                  </View>
                )}
              </Pressable>
              <Text style={[styles.photoLabel, { color: colors.foreground }]}>{label} · {slot.required ? "Required" : "Optional"}</Text>
              {uri ? (
                <Pressable
                  onPress={() => remove(index)}
                  disabled={disabled}
                  hitSlop={8}
                  style={[styles.removeBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${label.toLowerCase()}`}
                >
                  <Ionicons name="close" size={16} color={colors.foreground} />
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
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[
        styles.option,
        {
          backgroundColor: colors.card,
          borderColor: selected ? colors.primary : colors.border,
          opacity: disabled && !selected ? 0.6 : 1,
        },
      ]}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
    >
      <View style={styles.optionBody}>
        <View style={styles.optionTitleRow}>
          <MembershipBadge type={type} />
          <Text style={[styles.optionTitle, { color: colors.foreground }]}>{title}</Text>
        </View>
        <Text style={[styles.optionText, { color: colors.mutedForeground }]}>{description}</Text>
      </View>
      <Ionicons
        name={selected ? "radio-button-on" : "radio-button-off"}
        size={22}
        color={selected ? colors.primary : colors.mutedForeground}
      />
    </Pressable>
  );
}

export function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>{title.toUpperCase()}</Text>
      {hint ? <Text style={[styles.hint, { color: colors.mutedForeground }]}>{hint}</Text> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 22 },
  section: { gap: 8 },
  sectionTitle: { fontSize: 12, letterSpacing: 0.8, fontFamily: "Inter_600SemiBold", paddingHorizontal: 4 },
  hint: { fontSize: 12, lineHeight: 17, fontFamily: "Inter_400Regular", paddingHorizontal: 4 },
  card: { borderRadius: 20, borderWidth: 1, padding: 16, gap: 14 },
  group: { gap: 8 },
  label: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  periodHeading: { fontSize: 13, fontFamily: "Inter_600SemiBold", paddingHorizontal: 4 },
  periods: { flexDirection: "row", gap: 8 },
  period: { flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  periodText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  choice: { flexGrow: 1, flexBasis: "30%", paddingHorizontal: 8, minHeight: 46, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  choiceText: { fontSize: 14, textAlign: "center", fontFamily: "Inter_600SemiBold" },
  readOnly: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, minHeight: 46 },
  readOnlyText: { flex: 1, fontSize: 15, fontFamily: "Inter_400Regular" },
  photoBlock: { gap: 8 },
  photoRow: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  photoCell: { flexBasis: "45%", flexGrow: 1, maxWidth: 220 },
  photoLabel: { fontSize: 12, fontFamily: "Inter_500Medium", marginTop: 6, marginBottom: 8 },
  photoSlot: { aspectRatio: 1, borderRadius: 18, borderWidth: 1.5, borderStyle: "dashed", overflow: "hidden" },
  photoImg: { width: "100%", height: "100%" },
  photoEmpty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6 },
  photoEmptyText: { fontSize: 12, fontFamily: "Inter_500Medium" },
  removeBtn: { position: "absolute", top: 8, right: 8, width: 30, height: 30, borderRadius: 15, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  option: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 18, borderWidth: 1.5, padding: 14 },
  optionBody: { flex: 1, gap: 3 },
  optionTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  optionTitle: { fontSize: 15, fontFamily: "Inter_700Bold" },
  optionText: { fontSize: 12, lineHeight: 17, fontFamily: "Inter_400Regular" },
});
