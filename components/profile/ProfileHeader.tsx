import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";

import type { AccountType, User } from "@/context/AuthContext";
import { useColors } from "@/hooks/useColors";
import type { Organisation } from "@/services/organiserService";
import type { BusinessVerificationStatus } from "@/services/profileService";

const ACCOUNT_LABELS: Record<AccountType, string> = {
  customer: "Personal",
  individual: "Organiser",
  business: "Business",
};

const VERIFICATION: Record<
  BusinessVerificationStatus,
  { label: string; colorKey: "success" | "warning" | "destructive" | "mutedForeground" }
> = {
  verified: { label: "Verified", colorKey: "success" },
  pending: { label: "In review", colorKey: "warning" },
  rejected: { label: "Declined", colorKey: "destructive" },
  unverified: { label: "Unverified", colorKey: "mutedForeground" },
};

export interface ProfileHeroStat {
  label: string;
  value: number | string;
  onPress?: () => void;
}

interface ProfileHeaderProps {
  user: User;
  accountType: AccountType;
  organisation?: Organisation;
  location?: string;
  /** Only shown for business accounts, from the actual verification record. */
  verificationStatus?: BusinessVerificationStatus;
  /** Compact metrics rendered inside the header. */
  stats?: ProfileHeroStat[];
  onEditProfile: () => void;
  onOpenSettings?: () => void;
  onOpenOrganiser?: () => void;
  isPublisher?: boolean;
}

/** Placeholder names given to phone sign-ups before they choose one. */
function isPlaceholderName(name: string) {
  return name.startsWith("Member") || name.startsWith("User ");
}

export function ProfileHeader({
  user,
  accountType,
  organisation,
  location,
  verificationStatus,
  stats,
  onEditProfile,
  onOpenOrganiser,
  isPublisher,
}: ProfileHeaderProps) {
  const colors = useColors();
  const isBusiness = accountType === "business" && !!organisation;
  const orgLogoUrl = organisation?.logoUrl;
  const personalAvatarUrl = user.avatarUrl;
  const primaryImageUrl = isBusiness ? orgLogoUrl : personalAvatarUrl;

  const [primaryFailed, setPrimaryFailed] = useState(false);
  const [personalFailed, setPersonalFailed] = useState(false);

  useEffect(() => {
    setPrimaryFailed(false);
  }, [primaryImageUrl]);

  useEffect(() => {
    setPersonalFailed(false);
  }, [personalAvatarUrl]);

  const showPrimaryImage = Boolean(primaryImageUrl && !primaryFailed);
  const showPersonalImage = Boolean(personalAvatarUrl && !personalFailed);

  const personalDisplayName = isPlaceholderName(user.username) ? "Eventis Member" : user.username;
  const displayName = isBusiness ? organisation.name : personalDisplayName;
  const looksLikeHandle = !/\s/.test(user.username) && !isPlaceholderName(user.username);
  const handle = !isBusiness && looksLikeHandle ? `@${user.username}` : undefined;
  const isVerifiedBusiness = isBusiness && verificationStatus === "verified";
  const verificationBadge =
    isBusiness && verificationStatus && verificationStatus !== "verified"
      ? VERIFICATION[verificationStatus]
      : undefined;

  const subtitleParts = [
    handle,
    accountType !== "customer" ? ACCOUNT_LABELS[accountType] : undefined,
    location,
  ].filter(Boolean);

  return (
    <View style={styles.heroWrap}>
      {/* Clean circular avatar without glowing rings */}
      <Pressable
        onPress={onEditProfile}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={isBusiness ? "Change business logo or personal photo" : "Change profile photo"}
        style={({ pressed }) => [styles.avatarWrap, { opacity: pressed ? 0.86 : 1 }]}
      >
        <View style={styles.avatar}>
          {showPrimaryImage ? (
            <Image
              source={{ uri: primaryImageUrl! }}
              style={styles.avatarImg}
              resizeMode="cover"
              onError={() => setPrimaryFailed(true)}
              accessibilityLabel={isBusiness ? `${displayName} logo` : "Profile photo"}
            />
          ) : (
            <Text style={styles.avatarLetter}>
              {(displayName.trim().charAt(0) || "E").toUpperCase()}
            </Text>
          )}
        </View>

        <View style={styles.cameraBadge}>
          <Ionicons name="camera" size={12.5} color="#FFFFFF" />
        </View>
      </Pressable>

      {/* Clean Typography-Led Identity Block */}
      <View style={styles.identityBlock}>
        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>
            {displayName}
          </Text>
          {isVerifiedBusiness ? (
            <Ionicons name="checkmark-circle" size={18} color="#F5B82E" />
          ) : null}
        </View>

        {subtitleParts.length > 0 || verificationBadge ? (
          <View style={styles.subIdentityRow}>
            {subtitleParts.length > 0 ? (
              <Text style={styles.subtitleText} numberOfLines={1}>
                {subtitleParts.join(" · ")}
              </Text>
            ) : null}
            {verificationBadge ? (
              <Text style={[styles.statusText, { color: colors[verificationBadge.colorKey] }]}>
                {verificationBadge.label}
              </Text>
            ) : null}
          </View>
        ) : null}

        {user.bio && !isBusiness ? (
          <Text style={styles.bio} numberOfLines={3}>
            {user.bio}
          </Text>
        ) : null}

        {user.phone ? (
          <View style={styles.phoneRow}>
            <Text style={styles.phoneText} numberOfLines={1}>
              {user.phone}
            </Text>
            {user.isPhoneVerified ? (
              <Ionicons name="checkmark-circle" size={13} color="#22C55E" />
            ) : null}
          </View>
        ) : (
          <Pressable
            onPress={onEditProfile}
            hitSlop={6}
            style={({ pressed }) => [styles.addPhoneBtn, { opacity: pressed ? 0.72 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel="Add phone number"
          >
            <Text style={styles.addPhoneText}>+ Add phone number</Text>
          </Pressable>
        )}
      </View>

      {/* Business Account Owner Strip */}
      {isBusiness ? (
        <Pressable
          onPress={onEditProfile}
          accessibilityRole="button"
          accessibilityLabel="Manage account owner profile photo"
          style={({ pressed }) => [styles.ownerStrip, pressed && styles.ownerStripPressed]}
        >
          <View style={styles.ownerAvatar}>
            {showPersonalImage ? (
              <Image
                source={{ uri: personalAvatarUrl! }}
                style={styles.ownerAvatarImg}
                resizeMode="cover"
                onError={() => setPersonalFailed(true)}
              />
            ) : (
              <Text style={styles.ownerAvatarLetter}>
                {(personalDisplayName.trim().charAt(0) || "U").toUpperCase()}
              </Text>
            )}
          </View>
          <View style={styles.ownerCopy}>
            <Text style={styles.ownerName} numberOfLines={1}>
              {personalDisplayName}
            </Text>
            <Text style={styles.ownerSub} numberOfLines={1}>
              {showPersonalImage ? "Account owner" : "Account owner · Add photo"}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={15} color="rgba(255, 255, 255, 0.34)" />
        </Pressable>
      ) : null}

      {/* Clean Borderless Metrics Row */}
      {stats && stats.length > 0 ? (
        <View style={styles.metricsBar}>
          {stats.map((stat, index) => (
            <React.Fragment key={stat.label}>
              {index > 0 ? <View style={styles.metricDivider} /> : null}
              <Pressable
                onPress={stat.onPress}
                disabled={!stat.onPress}
                style={({ pressed }) => [styles.metricCell, { opacity: pressed && stat.onPress ? 0.7 : 1 }]}
                accessibilityRole={stat.onPress ? "button" : "text"}
                accessibilityLabel={`${stat.value} ${stat.label}`}
              >
                <Text style={styles.metricValue}>{stat.value}</Text>
                <Text style={styles.metricLabel} numberOfLines={1}>
                  {stat.label}
                </Text>
              </Pressable>
            </React.Fragment>
          ))}
        </View>
      ) : null}

      {/* Clean Tailored Action Buttons */}
      <View style={styles.actionButtonsRow}>
        <Pressable
          onPress={onEditProfile}
          style={({ pressed }) => [
            styles.secondaryBtn,
            pressed && styles.secondaryBtnPressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Edit profile"
        >
          <Text style={styles.secondaryBtnText} numberOfLines={1}>
            Edit profile
          </Text>
        </Pressable>

        {onOpenOrganiser ? (
          <Pressable
            onPress={onOpenOrganiser}
            style={({ pressed }) => [
              styles.primaryBtn,
              { opacity: pressed ? 0.86 : 1 },
            ]}
            accessibilityRole="button"
            accessibilityLabel={isPublisher ? "View Dashboard" : "Become an organizer"}
          >
            <Text style={styles.primaryBtnText} numberOfLines={1}>
              {isPublisher ? "Organiser dashboard" : "Host an event"}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  heroWrap: {
    alignItems: "center",
    paddingTop: 12,
    paddingBottom: 6,
    gap: 12,
  },
  avatarWrap: {
    position: "relative",
    width: 86,
    height: 86,
  },
  avatar: {
    width: 86,
    height: 86,
    borderRadius: 43,
    backgroundColor: "#1E1E24",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarImg: {
    width: 86,
    height: 86,
    borderRadius: 43,
  },
  avatarLetter: {
    color: "#FFFFFF",
    fontSize: 32,
    fontFamily: "Inter_700Bold",
  },
  cameraBadge: {
    position: "absolute",
    right: -1,
    bottom: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#24242C",
    borderWidth: 2,
    borderColor: "#0A0A0D",
    alignItems: "center",
    justifyContent: "center",
  },
  identityBlock: {
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    width: "100%",
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    maxWidth: "100%",
  },
  name: {
    color: "#FFFFFF",
    fontSize: 21,
    lineHeight: 26,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
    textAlign: "center",
  },
  subIdentityRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  subtitleText: {
    color: "rgba(255, 255, 255, 0.54)",
    fontSize: 13.5,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  statusText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  bio: {
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 14,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    marginTop: 2,
    paddingHorizontal: 8,
  },
  phoneRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    marginTop: 1,
  },
  phoneText: {
    color: "rgba(255, 255, 255, 0.46)",
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
  },
  addPhoneBtn: {
    marginTop: 1,
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  addPhoneText: {
    color: "#F5B82E",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  ownerStrip: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.07)",
  },
  ownerStripPressed: {
    backgroundColor: "#1B1B21",
  },
  ownerAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#23232B",
    flexShrink: 0,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  ownerAvatarImg: {
    width: "100%",
    height: "100%",
    borderRadius: 17,
  },
  ownerAvatarLetter: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  ownerCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  ownerName: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  ownerSub: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  metricsBar: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 6,
    marginTop: 2,
  },
  metricCell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    paddingHorizontal: 4,
  },
  metricDivider: {
    width: StyleSheet.hairlineWidth,
    height: 24,
    backgroundColor: "rgba(255, 255, 255, 0.12)",
  },
  metricValue: {
    color: "#FFFFFF",
    fontSize: 18,
    lineHeight: 22,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  metricLabel: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  actionButtonsRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 2,
  },
  secondaryBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: "#1B1B22",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.1)",
  },
  secondaryBtnPressed: {
    backgroundColor: "#24242D",
  },
  secondaryBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  primaryBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: "#F5B82E",
  },
  primaryBtnText: {
    color: "#141108",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
});
