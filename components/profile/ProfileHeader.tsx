import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";

import type { AccountType, User } from "@/context/AuthContext";
import { useColors } from "@/hooks/useColors";
import type { Organisation } from "@/services/organiserService";
import type { BusinessVerificationStatus } from "@/services/profileService";

const ACCOUNT_LABELS: Record<AccountType, { label: string; icon: React.ComponentProps<typeof Ionicons>["name"] }> = {
  customer: { label: "Explorer", icon: "compass-outline" },
  individual: { label: "Organiser", icon: "megaphone-outline" },
  business: { label: "Business", icon: "business-outline" },
};

const VERIFICATION: Record<
  BusinessVerificationStatus,
  { label: string; icon: React.ComponentProps<typeof Ionicons>["name"]; colorKey: "success" | "warning" | "destructive" | "mutedForeground" }
> = {
  verified: { label: "Verified", icon: "shield-checkmark", colorKey: "success" },
  pending: { label: "In review", icon: "time-outline", colorKey: "warning" },
  rejected: { label: "Declined", icon: "alert-circle-outline", colorKey: "destructive" },
  unverified: { label: "Unverified", icon: "shield-outline", colorKey: "mutedForeground" },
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
  /** Compact 3-column metrics rendered inside the hero header. */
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

  const personalDisplayName = isPlaceholderName(user.username) ? "Eventis Explorer" : user.username;
  const displayName = isBusiness ? organisation.name : personalDisplayName;
  const looksLikeHandle = !/\s/.test(user.username) && !isPlaceholderName(user.username);
  const handle = !isBusiness && looksLikeHandle ? `@${user.username}` : undefined;
  const account = ACCOUNT_LABELS[accountType];
  const isVerifiedBusiness = isBusiness && verificationStatus === "verified";
  const verificationPill =
    isBusiness && verificationStatus && verificationStatus !== "verified"
      ? VERIFICATION[verificationStatus]
      : undefined;

  return (
    <View style={styles.heroWrap}>
      {/* Subtle atmospheric Eventis Amber-Gold ambient glow behind the avatar */}
      <LinearGradient
        colors={["rgba(245, 184, 46, 0.14)", "rgba(245, 184, 46, 0.04)", "rgba(8, 8, 10, 0)"]}
        locations={[0, 0.45, 1]}
        style={styles.heroGlow}
        pointerEvents="none"
      />

      {/* Centered Avatar with Eventis Gold Halo Ring */}
      <Pressable
        onPress={onEditProfile}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={isBusiness ? "Change business logo or personal photo" : "Change profile photo"}
        style={({ pressed }) => [styles.avatarWrap, { opacity: pressed ? 0.88 : 1 }]}
      >
        <View style={styles.avatarRing}>
          <LinearGradient
            colors={["#FDE047", "#F5B82E", "#B45309"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <View style={styles.avatarInnerRing}>
            <View
              style={[
                styles.avatar,
                { backgroundColor: showPrimaryImage ? "#151519" : "#F5B82E" },
              ]}
            >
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
          </View>
        </View>

        <View style={styles.cameraBadge}>
          <Ionicons name="camera" size={12.5} color="#141108" />
        </View>
      </Pressable>

      {/* Identity Block */}
      <View style={styles.identityBlock}>
        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>
            {displayName}
          </Text>
          {isVerifiedBusiness ? (
            <Ionicons name="shield-checkmark" size={18} color="#F5B82E" />
          ) : null}
        </View>

        <View style={styles.subIdentityRow}>
          {handle ? (
            <Text style={styles.handle} numberOfLines={1}>
              {handle}
            </Text>
          ) : null}

          <View style={styles.rolePill}>
            <Ionicons name={account.icon} size={11} color="#F5B82E" />
            <Text style={styles.rolePillText}>{account.label}</Text>
          </View>

          {verificationPill ? (
            <View style={[styles.rolePill, { backgroundColor: `${colors[verificationPill.colorKey]}1F`, borderColor: `${colors[verificationPill.colorKey]}33` }]}>
              <Ionicons name={verificationPill.icon} size={11} color={colors[verificationPill.colorKey]} />
              <Text style={[styles.rolePillText, { color: colors[verificationPill.colorKey] }]}>
                {verificationPill.label}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      {/* Bio */}
      {user.bio && !isBusiness ? (
        <Text style={styles.bio} numberOfLines={3}>
          {user.bio}
        </Text>
      ) : null}

      {/* Compact Meta Chips (Location / Phone) */}
      <View style={styles.metaPillsRow}>
        {location ? (
          <View style={styles.metaChip}>
            <Ionicons name="location-outline" size={13} color="rgba(255, 255, 255, 0.64)" />
            <Text style={styles.metaChipText} numberOfLines={1}>
              {location}
            </Text>
          </View>
        ) : null}

        {user.phone ? (
          <View style={styles.metaChip}>
            <Ionicons name="call-outline" size={12.5} color="rgba(255, 255, 255, 0.64)" />
            <Text style={styles.metaChipText} numberOfLines={1}>
              {user.phone}
            </Text>
            {user.isPhoneVerified ? (
              <Ionicons name="checkmark-circle" size={13} color="#F5B82E" />
            ) : null}
          </View>
        ) : (
          <Pressable
            onPress={onEditProfile}
            hitSlop={6}
            style={({ pressed }) => [styles.metaChipGold, { opacity: pressed ? 0.78 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel="Add phone number"
          >
            <Ionicons name="call-outline" size={12.5} color="#F5B82E" />
            <Text style={styles.metaChipGoldText} numberOfLines={1}>
              Add phone
            </Text>
          </Pressable>
        )}
      </View>

      {/* Business Account Owner Strip */}
      {isBusiness ? (
        <Pressable
          onPress={onEditProfile}
          accessibilityRole="button"
          accessibilityLabel="Manage account owner profile photo"
          style={({ pressed }) => [styles.ownerStrip, { opacity: pressed ? 0.82 : 1 }]}
        >
          <View
            style={[
              styles.ownerAvatar,
              { backgroundColor: showPersonalImage ? "#151519" : "rgba(245, 184, 46, 0.16)" },
            ]}
          >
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
              {showPersonalImage ? "Account owner" : "Account owner · Tap to add photo"}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={15} color="rgba(255, 255, 255, 0.44)" />
        </Pressable>
      ) : null}

      {/* Sleek Integrated Metrics Bar */}
      {stats && stats.length > 0 ? (
        <View style={styles.metricsBar}>
          {stats.map((stat, index) => (
            <React.Fragment key={stat.label}>
              {index > 0 ? <View style={styles.metricDivider} /> : null}
              <Pressable
                onPress={stat.onPress}
                disabled={!stat.onPress}
                style={({ pressed }) => [styles.metricCell, { opacity: pressed && stat.onPress ? 0.72 : 1 }]}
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

      {/* Primary Action Pills */}
      <View style={styles.actionButtonsRow}>
        <Pressable
          onPress={onEditProfile}
          style={({ pressed }) => [
            styles.secondaryBtn,
            { opacity: pressed ? 0.8 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Edit profile"
        >
          <Ionicons name="create-outline" size={16} color="#FFFFFF" />
          <Text style={styles.secondaryBtnText} numberOfLines={1}>
            Edit Profile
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
            <Ionicons
              name={isPublisher ? "grid-outline" : "megaphone-outline"}
              size={15.5}
              color="#141108"
            />
            <Text style={styles.primaryBtnText} numberOfLines={1}>
              {isPublisher ? "View Dashboard" : "Become Organiser"}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  heroWrap: {
    position: "relative",
    alignItems: "center",
    paddingTop: 14,
    paddingBottom: 6,
    gap: 12,
  },
  heroGlow: {
    position: "absolute",
    top: -16,
    left: -16,
    right: -16,
    height: 210,
  },
  avatarWrap: {
    position: "relative",
    width: 96,
    height: 96,
  },
  avatarRing: {
    width: 96,
    height: 96,
    borderRadius: 48,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInnerRing: {
    width: 90,
    height: 90,
    borderRadius: 45,
    overflow: "hidden",
    backgroundColor: "#08080A",
    alignItems: "center",
    justifyContent: "center",
  },
  avatar: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarImg: {
    width: 84,
    height: 84,
    borderRadius: 42,
  },
  avatarLetter: {
    color: "#141108",
    fontSize: 34,
    fontFamily: "Inter_700Bold",
  },
  cameraBadge: {
    position: "absolute",
    right: 0,
    bottom: 2,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#F5B82E",
    borderWidth: 2.5,
    borderColor: "#08080A",
    alignItems: "center",
    justifyContent: "center",
  },
  identityBlock: {
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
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
    fontSize: 23,
    lineHeight: 28,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.4,
    textAlign: "center",
  },
  subIdentityRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  handle: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  rolePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4.5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.24)",
  },
  rolePillText: {
    color: "#F5B82E",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  bio: {
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 14,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    paddingHorizontal: 14,
  },
  metaPillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  metaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  metaChipText: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
    flexShrink: 1,
  },
  metaChipGold: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(245, 184, 46, 0.1)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.24)",
  },
  metaChipGoldText: {
    color: "#F5B82E",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  ownerStrip: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 18,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  ownerAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    flexShrink: 0,
    borderWidth: 1,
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
    color: "#F5B82E",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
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
    color: "rgba(255, 255, 255, 0.54)",
    fontSize: 11.5,
    fontFamily: "Inter_400Regular",
  },
  metricsBar: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#151519",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.08)",
    paddingVertical: 13,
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
    height: 26,
    backgroundColor: "rgba(255, 255, 255, 0.1)",
  },
  metricValue: {
    color: "#FFFFFF",
    fontSize: 18,
    lineHeight: 22,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  metricLabel: {
    color: "rgba(255, 255, 255, 0.54)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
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
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  secondaryBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  primaryBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
  primaryBtnText: {
    color: "#141108",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
});
