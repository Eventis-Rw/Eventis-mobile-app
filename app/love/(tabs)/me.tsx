import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { MembershipBadge } from "@/components/love/MembershipBadge";
import { mainTabBarHeight } from "@/constants/tabLayout";
import { useFindLovePasscode } from "@/context/FindLovePasscodeContext";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { USE_FINDLOVE_API } from "@/services/findLoveService";
import { ageOn, countryName, formatDateOfBirth } from "@/utils/findLoveProfile";

type IconName = keyof typeof Ionicons.glyphMap;

const OBSIDIAN = "#07070B";
const ROSE = "#FF1F6B";
const ROSE_SOFT = "#FF5C93";
const HAIRLINE = "rgba(255,255,255,0.08)";
const TEXT_PRIMARY = "#FFFFFF";
const TEXT_SECONDARY = "rgba(255,255,255,0.72)";
const TEXT_MUTED = "rgba(255,255,255,0.48)";
const DESTRUCTIVE = "#FF4D6D";

interface CompletenessInfo {
  percent: number;
  nextHint: string;
}

function getCompleteness(profile: ReturnType<typeof useMyLoveProfile>["myProfile"]): CompletenessInfo {
  const checks: { done: boolean; hint: string }[] = [
    { done: Boolean(profile?.photoUrls?.[0]), hint: "Add a profile photo" },
    { done: Boolean(profile?.photoUrls?.[1]), hint: "Add a cover photo" },
    { done: Boolean(profile?.bio?.trim()), hint: "Add a short bio" },
    { done: Boolean(profile?.relationshipGoal), hint: "Choose what brings you here" },
    { done: (profile?.interests?.length ?? 0) >= 3, hint: "Pick at least 3 interests" },
  ];
  const doneCount = checks.filter((c) => c.done).length;
  const firstMissing = checks.find((c) => !c.done);
  return {
    percent: Math.round((doneCount / checks.length) * 100),
    nextHint: firstMissing?.hint ?? "Profile complete",
  };
}

/** FindLove "Me" tab: open-canvas obsidian profile, membership strip, and account settings. */
export default function LoveMeScreen() {
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { myProfile, accountType, verification, requiresPayment, signOut } = useMyLoveProfile();
  const { hasPasscode, lockNow } = useFindLovePasscode();
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);
  const [failedCover, setFailedCover] = useState<string | null>(null);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  const doLogout = async () => {
    setLoggingOut(true);
    setLogoutError(null);
    try {
      await signOut();
      setConfirmingLogout(false);
      router.replace("/love/onboarding");
    } catch {
      setConfirmingLogout(false);
      setLogoutError("Couldn't log out. Try again.");
    } finally {
      setLoggingOut(false);
    }
  };

  const avatar = myProfile?.photoUrls[0];
  const cover = myProfile?.photoUrls[1];
  const showAvatar = Boolean(avatar && failedAvatar !== avatar);
  const showCover = Boolean(cover && failedCover !== cover);
  const age = myProfile?.dateOfBirth ? ageOn(myProfile.dateOfBirth) : null;
  const isVerified = verification.status === "verified";
  const isPrivate = accountType === "private";
  const expiresAt = myProfile?.membership.expiresAt;

  const planMeta = requiresPayment
    ? "Awaiting approval"
    : isPrivate
      ? expiresAt
        ? `Active until ${formatDateOfBirth(expiresAt.slice(0, 10))}`
        : "Active plan"
      : "Free tier";

  const locationLine = [myProfile?.neighborhood, countryName(myProfile?.country)]
    .filter(Boolean)
    .join(" · ");

  const completeness = useMemo(() => getCompleteness(myProfile), [myProfile]);

  const interests = myProfile?.interests ?? [];
  const visibleInterests = interests.slice(0, 5);
  const extraInterests = Math.max(0, interests.length - visibleInterests.length);
  const hasAboutContent = Boolean(
    myProfile?.bio?.trim() || myProfile?.relationshipGoal || interests.length > 0,
  );

  const rows: {
    icon: IconName;
    label: string;
    value?: string;
    valueAccent?: boolean;
    onPress: () => void;
  }[] = [
    {
      icon: "create-outline",
      label: "Edit profile",
      onPress: () => router.push("/love/edit" as any),
    },
    {
      icon: hasPasscode ? "lock-closed" : "lock-closed-outline",
      label: "Passcode lock",
      value: hasPasscode ? "On" : "Off",
      valueAccent: hasPasscode,
      onPress: () => router.push("/love/passcode" as any),
    },
    {
      icon: "shield-checkmark-outline",
      label: "Verification",
      value: isVerified ? "Verified" : "Pending",
      valueAccent: isVerified,
      onPress: () => router.push("/love/verify" as any),
    },
    ...(USE_FINDLOVE_API
      ? [
          {
            icon: "receipt-outline" as const,
            label: "Payments",
            onPress: () => router.push("/love/payments" as any),
          },
        ]
      : []),
    {
      icon: "document-text-outline",
      label: "Privacy & terms",
      onPress: () => router.push("/love/policies" as any),
    },
  ];

  const coverHeight = insets.top + 148;

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: mainTabBarHeight(insets.bottom) + 28 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Full-bleed editorial cover fading smoothly into Midnight Obsidian */}
        <View style={[styles.heroBanner, { height: coverHeight }]}>
          {showCover ? (
            <Image
              source={{ uri: cover }}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
              onError={() => setFailedCover(cover ?? null)}
              accessibilityLabel="Your cover photo"
            />
          ) : (
            <LinearGradient
              colors={["rgba(184, 20, 78, 0.44)", "rgba(92, 12, 42, 0.24)", OBSIDIAN]}
              locations={[0, 0.52, 1]}
              style={StyleSheet.absoluteFill}
            />
          )}

          {/* Top subtle vignette for status bar legibility */}
          <LinearGradient
            colors={["rgba(7,7,11,0.58)", "rgba(7,7,11,0.0)"]}
            style={styles.topScrim}
          />

          {/* Seamless bottom fade into obsidian canvas */}
          <LinearGradient
            colors={["rgba(7,7,11,0.0)", "rgba(7,7,11,0.68)", OBSIDIAN]}
            locations={[0, 0.62, 1]}
            style={styles.bottomScrim}
          />
        </View>

        {/* Centered editorial identity block */}
        <View style={styles.container}>
          <View style={styles.identityBlock}>
            <Pressable
              onPress={() => router.push("/love/edit" as any)}
              accessibilityRole="button"
              accessibilityLabel="Edit profile photo"
              style={({ pressed }) => [
                styles.avatarWrap,
                { opacity: pressed ? 0.88 : 1 },
              ]}
            >
              {showAvatar ? (
                <Image
                  source={{ uri: avatar }}
                  style={styles.avatar}
                  onError={() => setFailedAvatar(avatar ?? null)}
                  accessibilityLabel="Your profile photo"
                />
              ) : (
                <View style={[styles.avatar, styles.avatarFallback]}>
                  <Text style={styles.initials}>
                    {(myProfile?.username ?? "?").slice(0, 2).toUpperCase()}
                  </Text>
                </View>
              )}
            </Pressable>

            <View style={styles.nameRow}>
              <Text style={styles.username} numberOfLines={1}>
                {myProfile?.username ?? "Member"}
                {age !== null ? `, ${age}` : ""}
              </Text>
              {isVerified ? (
                <Ionicons
                  name="checkmark-circle"
                  size={20}
                  color={ROSE}
                  accessibilityLabel="Verified member"
                />
              ) : null}
            </View>

            <View style={styles.metaRow}>
              {locationLine ? (
                <Text style={styles.metaText} numberOfLines={1}>
                  {locationLine}
                </Text>
              ) : null}
              {locationLine ? <Text style={styles.metaDot}>·</Text> : null}
              <MembershipBadge type={accountType} size="sm" />
            </View>

            <Pressable
              onPress={() => router.push("/love/edit" as any)}
              accessibilityRole="button"
              accessibilityLabel="Edit profile"
              style={({ pressed }) => [
                styles.editPill,
                { opacity: pressed ? 0.82 : 1 },
              ]}
            >
              <Ionicons name="create-outline" size={15} color={ROSE_SOFT} />
              <Text style={styles.editPillText}>Edit profile</Text>
            </Pressable>
          </View>

          {/* Profile completeness bar (only when incomplete) */}
          {completeness.percent < 100 ? (
            <Pressable
              onPress={() => router.push("/love/edit" as any)}
              accessibilityRole="button"
              accessibilityLabel={`Profile ${completeness.percent}% complete. ${completeness.nextHint}`}
              style={({ pressed }) => [
                styles.completenessBlock,
                { opacity: pressed ? 0.82 : 1 },
              ]}
            >
              <View style={styles.completenessHead}>
                <Text style={styles.completenessTitle}>
                  Profile {completeness.percent}%
                </Text>
                <Text style={styles.completenessHint} numberOfLines={1}>
                  {completeness.nextHint}
                </Text>
              </View>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    { width: `${completeness.percent}%` },
                  ]}
                />
              </View>
            </Pressable>
          ) : null}

          {/* Open-canvas About & Interests preview */}
          {hasAboutContent ? (
            <View style={styles.aboutSection}>
              <Text style={styles.eyebrow}>ABOUT</Text>
              {myProfile?.bio?.trim() ? (
                <Text style={styles.bioText} numberOfLines={3}>
                  {myProfile.bio.trim()}
                </Text>
              ) : null}

              {(myProfile?.relationshipGoal || visibleInterests.length > 0) ? (
                <View style={styles.chipsRow}>
                  {myProfile?.relationshipGoal ? (
                    <View style={styles.goalChip}>
                      <Text style={styles.goalChipText}>
                        {myProfile.relationshipGoal}
                      </Text>
                    </View>
                  ) : null}
                  {visibleInterests.map((item) => (
                    <View key={item} style={styles.interestChip}>
                      <Text style={styles.interestChipText}>{item}</Text>
                    </View>
                  ))}
                  {extraInterests > 0 ? (
                    <View style={styles.interestChip}>
                      <Text style={styles.interestChipText}>+{extraInterests}</Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Sleek translucent Membership strip — bare Rose diamond icon, zero circle box */}
          <View
            style={[
              styles.membershipStrip,
              isPrivate ? styles.membershipStripPrivate : styles.membershipStripPublic,
            ]}
          >
            <Ionicons
              name={isPrivate ? "diamond" : "diamond-outline"}
              size={22}
              color={ROSE}
            />
            <View style={styles.membershipCopy}>
              <Text style={styles.membershipTitle}>
                {isPrivate ? "Private Member" : "Public Plan"}
              </Text>
              <Text style={styles.membershipMeta} numberOfLines={1}>
                {planMeta}
              </Text>
            </View>
            <Pressable
              onPress={() =>
                router.push(
                  isPrivate
                    ? ({ pathname: "/love/membership" } as any)
                    : ({ pathname: "/love/membership", params: { from: "upgrade" } } as any),
                )
              }
              style={({ pressed }) => [
                styles.membershipCta,
                { opacity: pressed ? 0.85 : 1 },
              ]}
              accessibilityRole="button"
            >
              <Text style={styles.membershipCtaText}>
                {isPrivate ? "Manage" : "Upgrade"}
              </Text>
            </Pressable>
          </View>

          {/* Open hairline-separated Account settings */}
          <View style={styles.settingsSection}>
            <Text style={styles.eyebrow}>ACCOUNT</Text>
            <View style={styles.settingsList}>
              {rows.map((row, index) => (
                <Pressable
                  key={row.label}
                  onPress={row.onPress}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.row,
                    index > 0 && styles.rowDivider,
                    { opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <Ionicons name={row.icon} size={20} color={ROSE} />
                  <Text style={styles.rowLabel}>{row.label}</Text>
                  {row.value ? (
                    <Text
                      style={[
                        styles.rowValue,
                        row.valueAccent && { color: ROSE_SOFT },
                      ]}
                    >
                      {row.value}
                    </Text>
                  ) : null}
                  <Ionicons name="chevron-forward" size={16} color={TEXT_MUTED} />
                </Pressable>
              ))}

              {hasPasscode ? (
                <Pressable
                  onPress={() => lockNow()}
                  accessibilityRole="button"
                  accessibilityLabel="Lock FindLove"
                  style={({ pressed }) => [
                    styles.row,
                    styles.rowDivider,
                    { opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <Ionicons name="lock-closed" size={20} color={ROSE} />
                  <Text style={[styles.rowLabel, { color: ROSE_SOFT }]}>
                    Lock FindLove
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                onPress={() => setConfirmingLogout(true)}
                accessibilityRole="button"
                accessibilityLabel="Log out"
                style={({ pressed }) => [
                  styles.row,
                  styles.rowDivider,
                  { opacity: pressed ? 0.72 : 1 },
                ]}
              >
                <Ionicons name="log-out-outline" size={20} color={DESTRUCTIVE} />
                <Text style={[styles.rowLabel, { color: DESTRUCTIVE }]}>Log out</Text>
              </Pressable>
            </View>
          </View>

          {logoutError ? <Text style={styles.error}>{logoutError}</Text> : null}
        </View>
      </ScrollView>

      <ChatConfirmDialog
        visible={confirmingLogout}
        title="Log out of FindLove?"
        description="You'll stay signed in to Eventis."
        confirmLabel="Log out"
        destructive
        busy={loggingOut}
        onConfirm={() => void doLogout()}
        onClose={() => setConfirmingLogout(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: OBSIDIAN,
  },
  heroBanner: {
    width: "100%",
    position: "relative",
    overflow: "hidden",
  },
  topScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 84,
  },
  bottomScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 112,
  },
  container: {
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingHorizontal: 20,
    marginTop: -54,
    gap: 22,
  },
  identityBlock: {
    alignItems: "center",
  },
  avatarWrap: {
    width: 100,
    height: 100,
    borderRadius: 50,
    padding: 3,
    backgroundColor: OBSIDIAN,
    borderWidth: 1.5,
    borderColor: "rgba(255, 31, 107, 0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  avatar: {
    width: 92,
    height: 92,
    borderRadius: 46,
  },
  avatarFallback: {
    backgroundColor: "rgba(255, 31, 107, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  initials: {
    color: ROSE_SOFT,
    fontSize: 28,
    fontFamily: "Inter_700Bold",
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 12,
    maxWidth: "100%",
  },
  username: {
    color: TEXT_PRIMARY,
    fontSize: 23,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.4,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginTop: 5,
    flexWrap: "wrap",
    justifyContent: "center",
  },
  metaText: {
    color: TEXT_MUTED,
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  metaDot: {
    color: TEXT_MUTED,
    fontSize: 13,
  },
  editPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 14,
    paddingHorizontal: 16,
    height: 36,
    borderRadius: 999,
    backgroundColor: "rgba(255, 31, 107, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(255, 31, 107, 0.30)",
  },
  editPillText: {
    color: TEXT_PRIMARY,
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  completenessBlock: {
    gap: 8,
    paddingTop: 2,
  },
  completenessHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  completenessTitle: {
    color: TEXT_PRIMARY,
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  completenessHint: {
    flex: 1,
    textAlign: "right",
    color: ROSE_SOFT,
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  progressTrack: {
    height: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.08)",
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 999,
    backgroundColor: ROSE,
  },
  aboutSection: {
    gap: 10,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: HAIRLINE,
  },
  eyebrow: {
    color: TEXT_MUTED,
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 1.1,
  },
  bioText: {
    color: TEXT_SECONDARY,
    fontSize: 14.5,
    lineHeight: 21,
    fontFamily: "Inter_400Regular",
  },
  chipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },
  goalChip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(255, 31, 107, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(255, 31, 107, 0.28)",
  },
  goalChipText: {
    color: ROSE_SOFT,
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  interestChip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.055)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.10)",
  },
  interestChipText: {
    color: TEXT_SECONDARY,
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  membershipStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  membershipStripPrivate: {
    backgroundColor: "rgba(255, 31, 107, 0.08)",
    borderColor: "rgba(255, 31, 107, 0.28)",
  },
  membershipStripPublic: {
    backgroundColor: "rgba(255,255,255,0.035)",
    borderColor: HAIRLINE,
  },
  membershipCopy: {
    flex: 1,
    minWidth: 0,
  },
  membershipTitle: {
    color: TEXT_PRIMARY,
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  membershipMeta: {
    color: TEXT_MUTED,
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  membershipCta: {
    paddingHorizontal: 15,
    height: 34,
    borderRadius: 999,
    backgroundColor: ROSE,
    alignItems: "center",
    justifyContent: "center",
  },
  membershipCtaText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  settingsSection: {
    gap: 8,
  },
  settingsList: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: HAIRLINE,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    minHeight: 54,
    paddingVertical: 4,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: HAIRLINE,
  },
  rowLabel: {
    flex: 1,
    color: TEXT_PRIMARY,
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  rowValue: {
    color: TEXT_MUTED,
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  error: {
    color: DESTRUCTIVE,
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
});
