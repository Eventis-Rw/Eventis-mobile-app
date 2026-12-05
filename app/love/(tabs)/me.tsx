import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { LoveHeader } from "@/components/love/LoveHeader";
import { MembershipBadge } from "@/components/love/MembershipBadge";
import { mainTabBarHeight } from "@/constants/tabLayout";
import { useFindLovePasscode } from "@/context/FindLovePasscodeContext";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { USE_FINDLOVE_API } from "@/services/findLoveService";
import { countryName, formatDateOfBirth } from "@/utils/findLoveProfile";

type IconName = keyof typeof Ionicons.glyphMap;

/** FindLove "Me" tab: clean, simple profile, privacy passcode, and account controls. */
export default function LoveMeScreen() {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { myProfile, accountType, verification, requiresPayment, signOut } = useMyLoveProfile();
  const { hasPasscode, lockNow } = useFindLovePasscode();
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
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

  const photo = myProfile?.photoUrls[0];
  const isPrivate = accountType === "private";
  const expiresAt = myProfile?.membership.expiresAt;
  const planMeta = requiresPayment
    ? "Awaiting approval"
    : isPrivate
      ? expiresAt
        ? `Until ${formatDateOfBirth(expiresAt.slice(0, 10))}`
        : "Active plan"
      : "Free tier";

  const rows: { icon: IconName; label: string; value?: string; onPress: () => void }[] = [
    { icon: "create-outline", label: "Edit profile", onPress: () => router.push("/love/edit" as any) },
    {
      icon: hasPasscode ? "lock-closed" : "lock-closed-outline",
      label: "Passcode lock",
      value: hasPasscode ? "On" : "Off",
      onPress: () => router.push("/love/passcode" as any),
    },
    {
      icon: "shield-checkmark-outline",
      label: "Verification",
      value: verification.status === "verified" ? "Verified" : "Pending",
      onPress: () => router.push("/love/verify" as any),
    },
    ...(USE_FINDLOVE_API
      ? [{ icon: "receipt-outline" as const, label: "Payments", onPress: () => router.push("/love/payments" as any) }]
      : []),
    { icon: "document-text-outline", label: "Privacy & terms", onPress: () => router.push("/love/policies" as any) },
  ];

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <LoveHeader title="Me" showExit={false} />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: mainTabBarHeight(insets.bottom) + 24 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Compact Profile Card */}
        <Pressable
          onPress={() => router.push("/love/edit" as any)}
          accessibilityRole="button"
          accessibilityLabel="Edit profile"
          style={[styles.profilePanel, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          {myProfile?.photoUrls[1] ? (
            <Image
              source={{ uri: myProfile.photoUrls[1] }}
              style={styles.backgroundPicture}
              resizeMode="cover"
              accessibilityLabel="Your background picture"
            />
          ) : null}
          <View style={styles.profileCard}>
            {photo && failedPhoto !== photo ? (
              <Image
                source={{ uri: photo }}
                style={styles.avatar}
                onError={() => setFailedPhoto(photo)}
                accessibilityLabel="Your profile photo"
              />
            ) : (
              <View style={[styles.avatar, styles.avatarFallback, { backgroundColor: colors.secondary }]}>
                <Text style={[styles.initials, { color: colors.primary }]}>
                  {(myProfile?.username ?? "?").slice(0, 2).toUpperCase()}
                </Text>
              </View>
            )}
            <View style={styles.profileCopy}>
              <Text style={[styles.username, { color: colors.foreground }]} numberOfLines={1}>
                {myProfile?.username}
              </Text>
              <Text style={[styles.meta, { color: colors.mutedForeground }]} numberOfLines={1}>
                {[myProfile?.neighborhood, countryName(myProfile?.country)].filter(Boolean).join(" · ") || "Add location"}
              </Text>
              <View style={styles.badgeRow}>
                <MembershipBadge type={accountType} size="sm" />
              </View>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.mutedForeground} />
          </View>
        </Pressable>

        {/* Simple Membership Strip */}
        <View style={[styles.membershipCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Ionicons name={isPrivate ? "diamond" : "diamond-outline"} size={20} color={colors.primary} />
          <View style={styles.profileCopy}>
            <Text style={[styles.membershipTitle, { color: colors.foreground }]}>
              {isPrivate ? "Private" : "Public"}
            </Text>
            <Text style={[styles.meta, { color: colors.mutedForeground }]} numberOfLines={1}>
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
            style={[styles.upgrade, { backgroundColor: colors.primary }]}
            accessibilityRole="button"
          >
            <Text style={styles.upgradeText}>{isPrivate ? "Plan" : "Upgrade"}</Text>
          </Pressable>
        </View>

        {/* Clean Settings List */}
        <View style={[styles.list, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {rows.map((row, index) => (
            <Pressable
              key={row.label}
              onPress={row.onPress}
              style={[
                styles.row,
                index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
              ]}
              accessibilityRole="button"
            >
              <Ionicons name={row.icon} size={20} color={colors.primary} />
              <Text style={[styles.rowLabel, { color: colors.foreground }]}>{row.label}</Text>
              {row.value ? (
                <Text style={[styles.rowValue, { color: colors.mutedForeground }]}>{row.value}</Text>
              ) : null}
              <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
            </Pressable>
          ))}
        </View>

        {/* Lock & Log out */}
        <View style={[styles.list, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {hasPasscode ? (
            <Pressable
              onPress={() => lockNow()}
              style={({ pressed }) => [styles.row, { opacity: pressed ? 0.72 : 1 }]}
              accessibilityRole="button"
              accessibilityLabel="Lock FindLove"
            >
              <Ionicons name="lock-closed" size={20} color={colors.primary} />
              <Text style={[styles.rowLabel, { color: colors.primary }]}>Lock FindLove</Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={() => setConfirmingLogout(true)}
            style={({ pressed }) => [
              styles.row,
              hasPasscode && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
              { opacity: pressed ? 0.7 : 1 },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Log out"
          >
            <Ionicons name="log-out-outline" size={20} color={colors.destructive} />
            <Text style={[styles.rowLabel, { color: colors.destructive }]}>Log out</Text>
          </Pressable>
        </View>
        {logoutError ? <Text style={[styles.error, { color: colors.destructive }]}>{logoutError}</Text> : null}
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
  root: { flex: 1 },
  content: { width: "100%", maxWidth: 720, alignSelf: "center", paddingHorizontal: 16, paddingTop: 4, gap: 12 },
  profilePanel: { borderWidth: 1, borderRadius: 20, overflow: "hidden" },
  backgroundPicture: { width: "100%", aspectRatio: 2.5 },
  profileCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  avatar: { width: 62, height: 62, borderRadius: 31 },
  avatarFallback: { alignItems: "center", justifyContent: "center" },
  initials: { fontSize: 21, fontFamily: "Inter_700Bold" },
  profileCopy: { flex: 1, minWidth: 0 },
  username: { fontSize: 18, fontFamily: "Inter_700Bold" },
  meta: { fontSize: 12.5, lineHeight: 17, fontFamily: "Inter_400Regular", marginTop: 2 },
  badgeRow: { flexDirection: "row", marginTop: 6 },
  membershipCard: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12 },
  membershipTitle: { fontSize: 15, fontFamily: "Inter_700Bold" },
  upgrade: { paddingHorizontal: 14, height: 34, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  upgradeText: { color: "#FFFFFF", fontSize: 13, fontFamily: "Inter_700Bold" },
  list: { borderWidth: 1, borderRadius: 18, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 14 },
  rowLabel: { flex: 1, fontSize: 15, fontFamily: "Inter_600SemiBold" },
  rowValue: { fontSize: 13, fontFamily: "Inter_500Medium" },
  error: { fontSize: 12, fontFamily: "Inter_500Medium", paddingHorizontal: 4, marginTop: -4 },
});
