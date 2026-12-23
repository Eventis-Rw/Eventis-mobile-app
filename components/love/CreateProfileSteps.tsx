import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import React from "react";
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { AccountTypeSection, Section } from "@/components/love/LoveProfileForm";
import { OptionPicker } from "@/components/love/OptionPicker";
import { InlineError } from "@/components/profile/ProfileSection";
import type { LoveAccountType } from "@/constants/loveProfiles";
import { useColors } from "@/hooks/useColors";
import type { MembershipInterval } from "@/utils/findLoveMembership";
import {
  LOVE_BIO_MAX,
  LOVE_INTERESTS_MAX,
  LOVE_LOOKING_FOR_MAX,
  neighborhoodsFor,
  type LoveRelationshipGoal,
} from "@/utils/findLoveProfile";

const VIVID_ROSE = "#FF1F6B";

function tapHaptic() {
  if (Platform.OS !== "web") {
    void Haptics.selectionAsync().catch(() => {});
  }
}

/** Sleek 4-segment Vivid Rose step indicator at the top of Create Profile. */
export function StepProgressBar({ step, total = 4 }: { step: number; total?: number }) {
  const colors = useColors();
  const rose = colors.primary ?? VIVID_ROSE;
  return (
    <View style={styles.progressRow} accessibilityRole="progressbar">
      {Array.from({ length: total }, (_, idx) => {
        const filled = idx < step;
        const current = idx === step - 1;
        return (
          <View
            key={idx}
            style={[
              styles.progressSegment,
              filled
                ? { backgroundColor: rose, opacity: current ? 1 : 0.65 }
                : { backgroundColor: "rgba(255, 255, 255, 0.11)" },
            ]}
          />
        );
      })}
    </View>
  );
}

const GOAL_ITEMS: {
  value: LoveRelationshipGoal;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  activeIcon: keyof typeof MaterialCommunityIcons.glyphMap;
  subtitle: string;
}[] = [
  {
    value: "Long-term relationship",
    icon: "heart-multiple-outline",
    activeIcon: "heart-multiple",
    subtitle: "Something genuine and lasting",
  },
  {
    value: "Marriage",
    icon: "ring",
    activeIcon: "ring",
    subtitle: "Ready for a life partner",
  },
  {
    value: "Something casual",
    icon: "coffee-outline",
    activeIcon: "coffee",
    subtitle: "Light, fun, and spontaneous",
  },
  {
    value: "New friends",
    icon: "account-group-outline",
    activeIcon: "account-group",
    subtitle: "Good people and great energy",
  },
  {
    value: "Still figuring it out",
    icon: "thought-bubble-outline",
    activeIcon: "thought-bubble",
    subtitle: "Open to seeing where it leads",
  },
];

/** Step 2: What brings you to FindLove? */
export function GoalStep({
  value,
  onChange,
  disabled,
}: {
  value?: LoveRelationshipGoal;
  onChange: (next?: LoveRelationshipGoal) => void;
  disabled?: boolean;
}) {
  const colors = useColors();
  const rose = colors.primary ?? VIVID_ROSE;

  return (
    <View style={styles.stepRoot}>
      <View style={styles.stepHeader}>
        <Text style={styles.stepTitle}>What brings you here?</Text>
        <Text style={styles.stepSubtitle}>
          Pick what feels right — you can update it anytime.
        </Text>
      </View>

      <View style={styles.goalList} accessibilityRole="radiogroup">
        {GOAL_ITEMS.map((item) => {
          const selected = value === item.value;
          return (
            <Pressable
              key={item.value}
              onPress={() => {
                tapHaptic();
                onChange(selected ? undefined : item.value);
              }}
              disabled={disabled}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled }}
              style={({ pressed }) => [
                styles.goalRow,
                selected
                  ? {
                      backgroundColor: "rgba(255, 31, 107, 0.10)",
                      borderColor: "rgba(255, 31, 107, 0.62)",
                    }
                  : {
                      backgroundColor: "rgba(255, 255, 255, 0.03)",
                      borderColor: "rgba(255, 255, 255, 0.08)",
                    },
                { opacity: pressed ? 0.84 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] },
              ]}
            >
              <MaterialCommunityIcons
                name={selected ? item.activeIcon : item.icon}
                size={23}
                color={selected ? rose : "rgba(255, 255, 255, 0.72)"}
                style={styles.goalIcon}
              />
              <View style={styles.goalCopy}>
                <Text style={[styles.goalTitle, selected && { color: "#FFFFFF" }]}>
                  {item.value}
                </Text>
                <Text style={[styles.goalSub, selected && { color: "rgba(255, 255, 255, 0.72)" }]}>
                  {item.subtitle}
                </Text>
              </View>
              {selected ? (
                <Ionicons name="checkmark" size={20} color={rose} />
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const INTEREST_GROUPS: {
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  items: readonly string[];
}[] = [
  {
    title: "Music & Nights Out",
    icon: "musical-notes-outline",
    items: ["Live music", "Concerts", "Dance", "Festivals", "Comedy", "Theatre"],
  },
  {
    title: "Food & Lifestyle",
    icon: "restaurant-outline",
    items: ["Food", "Coffee", "Cooking", "Travel", "Fashion", "Art", "Photography"],
  },
  {
    title: "Sports & Outdoors",
    icon: "barbell-outline",
    items: ["Hiking", "Running", "Fitness", "Football", "Basketball"],
  },
  {
    title: "Culture & Mind",
    icon: "book-outline",
    items: ["Books", "Movies", "Gaming", "Technology", "Design", "Business", "Faith", "Volunteering"],
  },
];

/** Step 3: Interests & Hobbies (up to 5). */
export function InterestsStep({
  value,
  onChange,
  error,
  disabled,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  error?: string;
  disabled?: boolean;
}) {
  const colors = useColors();
  const rose = colors.primary ?? VIVID_ROSE;
  const reachedMax = value.length >= LOVE_INTERESTS_MAX;

  const toggle = (item: string) => {
    const exists = value.includes(item);
    if (exists) {
      tapHaptic();
      onChange(value.filter((i) => i !== item));
      return;
    }
    if (reachedMax) {
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      }
      return;
    }
    tapHaptic();
    onChange([...value, item]);
  };

  return (
    <View style={styles.stepRoot}>
      <View style={styles.stepHeaderRow}>
        <View style={styles.stepHeaderCopy}>
          <Text style={styles.stepTitle}>Interests & hobbies</Text>
          <Text style={styles.stepSubtitle}>
            Pick 3 to {LOVE_INTERESTS_MAX} things you love.
          </Text>
        </View>
        <View
          style={[
            styles.counterPill,
            value.length > 0 && {
              backgroundColor: "rgba(255, 31, 107, 0.16)",
              borderColor: "rgba(255, 31, 107, 0.36)",
            },
          ]}
        >
          <Text
            style={[
              styles.counterText,
              value.length > 0 && { color: "#FFFFFF" },
            ]}
          >
            {value.length} / {LOVE_INTERESTS_MAX}
          </Text>
        </View>
      </View>

      <View style={styles.groupsStack}>
        {INTEREST_GROUPS.map((group) => (
          <View key={group.title} style={styles.groupBlock}>
            <View style={styles.groupTitleRow}>
              <Ionicons name={group.icon} size={14} color={colors.accent ?? "#FF5C93"} />
              <Text style={styles.groupTitle}>{group.title}</Text>
            </View>
            <View style={styles.chipWrap}>
              {group.items.map((item) => {
                const selected = value.includes(item);
                const dimmed = reachedMax && !selected;
                return (
                  <Pressable
                    key={item}
                    onPress={() => toggle(item)}
                    disabled={disabled}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected, disabled }}
                    style={({ pressed }) => [
                      styles.interestChip,
                      selected
                        ? {
                            backgroundColor: rose,
                            borderColor: rose,
                          }
                        : {
                            backgroundColor: "rgba(255, 255, 255, 0.045)",
                            borderColor: "rgba(255, 255, 255, 0.11)",
                          },
                      dimmed && { opacity: 0.42 },
                      pressed && { opacity: 0.82, transform: [{ scale: 0.96 }] },
                    ]}
                  >
                    <Text
                      style={[
                        styles.interestChipText,
                        selected && { color: "#FFFFFF" },
                      ]}
                    >
                      {item}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
      </View>

      {error ? <InlineError message={error} /> : null}
    </View>
  );
}

const BIO_STARTERS = [
  "Live music, good coffee, and spontaneous plans.",
  "Here for genuine vibes and meaningful talks.",
  "Always up for great food, art, and new adventures.",
];

const CHARACTER_TRAITS = [
  "Kind",
  "Funny",
  "Ambitious",
  "Deep talks",
  "Adventurous",
  "Loyal",
  "Creative",
  "Calm",
  "Spontaneous",
  "Family-oriented",
  "Good listener",
  "Faith-driven",
];

/** Step 4: Bio, Character & Vibe, Optional Neighbourhood, and Membership Plan. */
export function AboutAndPlanStep({
  bio,
  lookingFor,
  country,
  neighborhood,
  accountType,
  membershipInterval,
  onChangeBio,
  onChangeLookingFor,
  onChangeNeighborhood,
  onSelectAccountType,
  onSelectInterval,
  errors,
  disabled,
}: {
  bio: string;
  lookingFor: string;
  country?: string;
  neighborhood?: string;
  accountType?: LoveAccountType;
  membershipInterval: MembershipInterval;
  onChangeBio: (next: string) => void;
  onChangeLookingFor: (next: string) => void;
  onChangeNeighborhood: (next?: string) => void;
  onSelectAccountType: (next: LoveAccountType) => void;
  onSelectInterval: (next: MembershipInterval) => void;
  errors: {
    bio?: string;
    lookingFor?: string;
    neighborhood?: string;
    accountType?: string;
  };
  disabled?: boolean;
}) {
  const colors = useColors();
  const rose = colors.primary ?? VIVID_ROSE;
  const neighborhoods = neighborhoodsFor(country);

  const toggleCharacterTrait = (trait: string) => {
    tapHaptic();
    const parts = lookingFor
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    const existsIdx = parts.findIndex((p) => p.toLowerCase() === trait.toLowerCase());
    if (existsIdx >= 0) {
      parts.splice(existsIdx, 1);
      onChangeLookingFor(parts.join(", "));
      return;
    }
    const candidate = parts.length > 0 ? `${parts.join(", ")}, ${trait}` : trait;
    if (candidate.length <= LOVE_LOOKING_FOR_MAX) {
      onChangeLookingFor(candidate);
    }
  };

  return (
    <View style={styles.stepRoot}>
      <View style={styles.stepHeader}>
        <Text style={styles.stepTitle}>Share your vibe</Text>
        <Text style={styles.stepSubtitle}>
          Help people get to know your character before saying hello.
        </Text>
      </View>

      {/* Bio */}
      <Section title="Bio">
        <View style={styles.textAreaWrap}>
          <TextInput
            value={bio}
            onChangeText={(text) => onChangeBio(text.slice(0, LOVE_BIO_MAX))}
            placeholder="Write a short line about yourself…"
            placeholderTextColor="rgba(255, 255, 255, 0.34)"
            multiline
            maxLength={LOVE_BIO_MAX}
            editable={!disabled}
            style={styles.textArea}
            textAlignVertical="top"
          />
          <Text style={styles.charCount}>
            {bio.length} / {LOVE_BIO_MAX}
          </Text>
        </View>
        {!bio.trim() ? (
          <View style={styles.startersWrap}>
            {BIO_STARTERS.map((starter) => (
              <Pressable
                key={starter}
                onPress={() => {
                  tapHaptic();
                  onChangeBio(starter);
                }}
                disabled={disabled}
                style={({ pressed }) => [styles.starterPill, { opacity: pressed ? 0.78 : 1 }]}
              >
                <Ionicons name="add-outline" size={13} color={rose} />
                <Text style={styles.starterText} numberOfLines={1}>
                  {starter}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {errors.bio ? <InlineError message={errors.bio} /> : null}
      </Section>

      <View style={styles.hairline} />

      {/* Character & What you're looking for */}
      <Section
        title="Character & looking for"
        hint="Tap traits that match your vibe or write your own."
      >
        <View style={styles.chipWrap}>
          {CHARACTER_TRAITS.map((trait) => {
            const active = lookingFor
              .toLowerCase()
              .split(",")
              .map((p) => p.trim())
              .includes(trait.toLowerCase());
            return (
              <Pressable
                key={trait}
                onPress={() => toggleCharacterTrait(trait)}
                disabled={disabled}
                style={({ pressed }) => [
                  styles.traitChip,
                  active
                    ? {
                        backgroundColor: "rgba(255, 31, 107, 0.18)",
                        borderColor: rose,
                      }
                    : {
                        backgroundColor: "rgba(255, 255, 255, 0.04)",
                        borderColor: "rgba(255, 255, 255, 0.11)",
                      },
                  pressed && { opacity: 0.8 },
                ]}
              >
                <Text
                  style={[
                    styles.traitChipText,
                    active && { color: "#FFFFFF" },
                  ]}
                >
                  {trait}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.textAreaWrap}>
          <TextInput
            value={lookingFor}
            onChangeText={(text) => onChangeLookingFor(text.slice(0, LOVE_LOOKING_FOR_MAX))}
            placeholder="e.g. Kind, funny, loves deep talks and live music."
            placeholderTextColor="rgba(255, 255, 255, 0.34)"
            multiline
            maxLength={LOVE_LOOKING_FOR_MAX}
            editable={!disabled}
            style={[styles.textArea, styles.textAreaCompact]}
            textAlignVertical="top"
          />
          <Text style={styles.charCount}>
            {lookingFor.length} / {LOVE_LOOKING_FOR_MAX}
          </Text>
        </View>
        {errors.lookingFor ? <InlineError message={errors.lookingFor} /> : null}
      </Section>

      {/* Optional Neighbourhood (when available for country) */}
      {neighborhoods.length > 0 ? (
        <>
          <View style={styles.hairline} />
          <Section
            title="Area"
            hint="Only your neighbourhood is shown — never your exact location."
          >
            <OptionPicker
              label="Neighbourhood"
              placeholder="Select your area (optional)"
              options={neighborhoods.map(({ name, city }) => ({
                value: name,
                label: city === "Kigali" ? name : `${name}, ${city}`,
              }))}
              searchable
              value={neighborhood}
              onChange={(val) => onChangeNeighborhood(val)}
              error={errors.neighborhood}
              disabled={disabled}
            />
          </Section>
        </>
      ) : null}

      <View style={styles.hairline} />

      {/* Membership Plan Selection */}
      <AccountTypeSection
        accountType={accountType}
        membershipInterval={membershipInterval}
        onSelectAccountType={onSelectAccountType}
        onSelectInterval={onSelectInterval}
        error={errors.accountType}
        disabled={disabled}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  progressRow: {
    flexDirection: "row",
    gap: 6,
    marginBottom: 4,
  },
  progressSegment: {
    flex: 1,
    height: 3.5,
    borderRadius: 2,
  },
  stepRoot: {
    gap: 20,
  },
  stepHeader: {
    gap: 5,
  },
  stepHeaderRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  stepHeaderCopy: {
    flex: 1,
    gap: 4,
  },
  stepTitle: {
    color: "#FFFFFF",
    fontSize: 25,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.6,
  },
  stepSubtitle: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 13.5,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
  },
  counterPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    marginTop: 2,
  },
  counterText: {
    color: "rgba(255, 255, 255, 0.65)",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  goalList: {
    gap: 10,
  },
  goalRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 15,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  goalIcon: {
    width: 24,
    textAlign: "center",
  },
  goalCopy: {
    flex: 1,
    gap: 3,
  },
  goalTitle: {
    color: "rgba(255, 255, 255, 0.92)",
    fontSize: 15.5,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: -0.2,
  },
  goalSub: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
  },
  groupsStack: {
    gap: 18,
  },
  groupBlock: {
    gap: 10,
  },
  groupTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  groupTitle: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.3,
  },
  chipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  interestChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
  },
  interestChipText: {
    color: "rgba(255, 255, 255, 0.84)",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  textAreaWrap: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.11)",
    backgroundColor: "rgba(255, 255, 255, 0.04)",
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 9,
    gap: 6,
  },
  textArea: {
    color: "#FFFFFF",
    fontSize: 14.5,
    lineHeight: 21,
    fontFamily: "Inter_400Regular",
    minHeight: 74,
  },
  textAreaCompact: {
    minHeight: 54,
  },
  charCount: {
    alignSelf: "flex-end",
    color: "rgba(255, 255, 255, 0.38)",
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  startersWrap: {
    gap: 7,
    marginTop: 2,
  },
  starterPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.04)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.11)",
    maxWidth: "100%",
  },
  starterText: {
    flexShrink: 1,
    color: "rgba(255, 255, 255, 0.70)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  traitChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  traitChipText: {
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
});
