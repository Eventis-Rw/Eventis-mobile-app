import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { Skeleton } from "@/components/SkeletonLoader";
import { RequestMessageSheet, useConnectionActions } from "@/components/love/ConnectionRequests";
import { MembershipBadge } from "@/components/love/MembershipBadge";
import { useLoveConnect } from "@/components/love/UpgradePrompt";
import type { LoveProfile } from "@/constants/loveProfiles";
import { useLoveProfiles } from "@/context/LoveProfilesContext";
import { useTheme } from "@/context/ThemeContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { useLoveMessageNavigation } from "@/hooks/useLoveMessageNavigation";
import { countryName } from "@/utils/findLoveProfile";

function formatKnownLocation(profile: Pick<LoveProfile, "neighborhood" | "city" | "country">): string {
  const area = profile.neighborhood?.trim();
  const city = profile.city?.trim();
  const country = profile.country ? countryName(profile.country) : "";
  if (area && city && area.toLowerCase() !== city.toLowerCase()) {
    return `${area}, ${city}`;
  }
  return area || city || country || "FindLove member";
}

function formatPresence(profile: Pick<LoveProfile, "isOnline" | "lastActiveAt">): {
  kind: "online" | "recent" | "away";
  label: string | null;
} {
  const at = profile.lastActiveAt ? Date.parse(profile.lastActiveAt) : Number.NaN;
  if (!Number.isNaN(at)) {
    const ageMs = Date.now() - at;
    if (ageMs <= 5 * 60 * 1000) return { kind: "online", label: "Online" };
    if (ageMs <= 24 * 60 * 60 * 1000) {
      const mins = Math.max(1, Math.floor(ageMs / 60000));
      return {
        kind: "recent",
        label: mins < 60 ? `Active ${mins}m ago` : `Active ${Math.floor(mins / 60)}h ago`,
      };
    }
    return { kind: "away", label: null };
  }
  return profile.isOnline
    ? { kind: "online", label: "Online" }
    : { kind: "away", label: null };
}

export default function LoveProfileDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const colors = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const isCompact = width < 360;
  const isWide = width >= 768;
  const horizontalPadding = isCompact ? 14 : 20;
  const heroHeight = Math.round(
    Math.max(310, Math.min(isWide ? 460 : 440, height * (isWide ? 0.48 : 0.47))),
  );
  const avatarSize = isCompact ? 72 : 84;

  const { isLoading, error: profilesError, getProfileById, getConnectionStatus, cancelRequest, unconnect } = useLoveProfiles();
  const { connectWithNote, upgradePrompt } = useLoveConnect();
  const { accept } = useConnectionActions();
  const openMessage = useLoveMessageNavigation();
  const [imageFailed, setImageFailed] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [openPost, setOpenPost] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<"unconnect" | "cancel" | null>(null);
  const profile = getProfileById(id ?? "");

  if (isLoading && !profile) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top }]}>
        <Skeleton height={heroHeight} borderRadius={0} />
        <View style={[styles.loadingBody, { paddingHorizontal: horizontalPadding }]}>
          <Skeleton width="55%" height={30} />
          <Skeleton height={18} style={styles.loadingGap} />
          <Skeleton height={90} style={styles.loadingGap} />
        </View>
      </View>
    );
  }

  if (!profile) {
    return (
      <View style={[styles.notFound, { backgroundColor: colors.background }]}>
        <View
          style={[
            styles.notFoundIcon,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Ionicons name="person-outline" size={34} color={colors.mutedForeground} />
        </View>
        <Text style={[styles.notFoundTitle, { color: colors.foreground }]}>Profile unavailable</Text>
        <Text style={[styles.notFoundText, { color: colors.mutedForeground }]}>
          This profile may no longer be active.
        </Text>
        <Pressable
          onPress={() => router.back()}
          style={[
            styles.notFoundButton,
            { backgroundColor: colors.primary },
          ]}
        >
          <Text style={styles.notFoundButtonText}>Go back</Text>
        </Pressable>
      </View>
    );
  }

  const profileId = profile.id;
  const connectionStatus = getConnectionStatus(profileId);
  const pending = connectionStatus === "pending";
  const received = connectionStatus === "received";
  const connected = connectionStatus === "connected";
  const posts = profile.postImageUrls.filter((u) => Boolean(u?.trim()));
  const background = profile.backgroundImageUrl || profile.imageUrl;
  const locationText = formatKnownLocation(profile);
  const presence = formatPresence(profile);

  // Connect follows the request: Connect → Pending (tap to cancel), Connected (tap to disconnect), or Accept when they asked first.
  async function connectAction() {
    if (!profile || busy) return;
    if (connected) {
      setConfirmAction("unconnect");
      return;
    }
    if (pending) {
      setConfirmAction("cancel");
      return;
    }
    setBusy(true);
    if (received) await accept(profile);
    else await connectWithNote(profile);
    setBusy(false);
  }

  async function runConfirmedDisconnect() {
    if (!profile || !confirmAction) return;
    const mode = confirmAction;
    setConfirmAction(null);
    setBusy(true);
    try {
      if (mode === "unconnect") await unconnect(profile.id);
      else await cancelRequest(profile.id);
    } finally {
      setBusy(false);
    }
  }

  // Message works before connecting too: one message goes with the request
  // (or, for a request they sent, one reply). Connected members chat freely.
  function messageAction() {
    openMessage(profileId, received ? () => setReplyOpen(true) : undefined);
  }

  const connectLabel = connected
    ? "Disconnect"
    : pending
      ? "Pending"
      : received
        ? "Accept"
        : "Connect";
  const connectIcon = connected
    ? ("person-remove-outline" as const)
    : pending
      ? ("time-outline" as const)
      : received
        ? ("heart" as const)
        : ("heart-outline" as const);
  const connectStyle =
    connected || pending
      ? {
          background: colors.secondary,
          border: colors.border,
          text: colors.mutedForeground,
        }
      : {
          background: colors.primary,
          border: colors.primary,
          text: "#FFFFFF",
        };

  const cardSurface = {
    backgroundColor: colors.card,
    borderColor: colors.border,
    ...(isDark
      ? {}
      : {
          shadowColor: "#0F172A",
          shadowOpacity: 0.06,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
          elevation: 2,
        }),
  };

  const quickFacts: { key: string; icon: keyof typeof Ionicons.glyphMap; label: string; value: string }[] = [
    { key: "gender", icon: "person-outline", label: "Gender", value: profile.gender },
    { key: "location", icon: "location-outline", label: "Location", value: locationText },
  ];
  if (profile.occupation?.trim()) {
    quickFacts.push({
      key: "occupation",
      icon: "briefcase-outline",
      label: "Work",
      value: profile.occupation.trim(),
    });
  }

  const postBasis = isWide ? "31%" : "47.5%";

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: 122 + insets.bottom,
          paddingTop: isWide ? insets.top + 14 : 0,
        }}
      >
        <View
          style={[
            styles.heroShell,
            isWide && styles.heroShellWide,
          ]}
        >
          <View
            style={[
              styles.hero,
              { height: heroHeight, backgroundColor: isDark ? "#141418" : "#E8DCE2" },
              isWide && styles.heroWide,
            ]}
          >
            <Pressable
              onPress={() => {
                if (background && !imageFailed) setOpenPost(background);
              }}
              style={StyleSheet.absoluteFill}
              accessibilityRole="imagebutton"
              accessibilityLabel={`View ${profile.username}'s cover photo`}
            >
              {background && !imageFailed ? (
                <Image
                  source={{ uri: background }}
                  style={styles.heroImage}
                  resizeMode="cover"
                  onError={() => setImageFailed(true)}
                  accessibilityLabel={`Background picture of ${profile.username}`}
                />
              ) : (
                <View style={[styles.heroImage, styles.fallback, { backgroundColor: colors.secondary }]}>
                  <Text style={[styles.initials, { color: colors.primary }]}>
                    {profile.username.slice(0, 2).toUpperCase()}
                  </Text>
                </View>
              )}
            </Pressable>

            {/* Editorial top + bottom gradient scrim for strong legibility in both themes */}
            <LinearGradient
              colors={["rgba(0,0,0,0.44)", "rgba(0,0,0,0.04)", "rgba(0,0,0,0.78)"]}
              locations={[0, 0.42, 1]}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />

            {/* Top bar: frosted dark back pill + presence & membership badges */}
            <View
              style={[
                styles.heroTopBar,
                { top: isWide ? 16 : insets.top + 10, paddingHorizontal: horizontalPadding },
              ]}
              pointerEvents="box-none"
            >
              <Pressable
                onPress={() => router.back()}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Go back"
                style={({ pressed }) => [
                  styles.backButton,
                  { opacity: pressed ? 0.8 : 1 },
                ]}
              >
                <Ionicons name="chevron-back" size={23} color="#FFFFFF" />
              </Pressable>

              <View style={styles.heroTopRight} pointerEvents="none">
                {presence.label ? (
                  <View style={styles.presencePill}>
                    <View
                      style={[
                        styles.presenceDot,
                        { backgroundColor: presence.kind === "online" ? "#22C55E" : "#FBBF24" },
                      ]}
                    />
                    <Text style={styles.presenceText}>{presence.label}</Text>
                  </View>
                ) : null}
                <MembershipBadge type={profile.accountType} iconOnly onImage />
              </View>
            </View>

            {/* Bottom identity block */}
            <View
              style={[
                styles.heroCopy,
                {
                  left: horizontalPadding,
                  right: horizontalPadding,
                  bottom: isWide ? 22 : 38,
                },
              ]}
              pointerEvents="box-none"
            >
              {profile.imageUrl && !avatarFailed ? (
                <Pressable
                  onPress={() => setOpenPost(profile.imageUrl)}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={`View ${profile.username}'s profile photo`}
                  style={[
                    styles.avatarWrap,
                    {
                      width: avatarSize,
                      height: avatarSize,
                      borderRadius: avatarSize / 2,
                      borderColor: presence.kind === "online" || connected ? colors.primary : "#FFFFFF",
                    },
                  ]}
                >
                  <Image
                    source={{ uri: profile.imageUrl }}
                    style={{
                      width: "100%",
                      height: "100%",
                      borderRadius: avatarSize / 2,
                    }}
                    resizeMode="cover"
                    onError={() => setAvatarFailed(true)}
                  />
                  {presence.kind === "online" ? <View style={styles.avatarOnlineDot} /> : null}
                </Pressable>
              ) : null}

              <View style={styles.heroNameRow}>
                <Text
                  style={[styles.heroName, { fontSize: isCompact ? 24 : 29 }]}
                  numberOfLines={1}
                >
                  {profile.username}
                </Text>
                {profile.verified ? (
                  <Ionicons name="checkmark-circle" size={20} color="#60A5FA" />
                ) : null}
              </View>

              <View style={styles.heroLocationRow}>
                <Ionicons name="location-outline" size={14} color="rgba(255,255,255,0.92)" />
                <Text style={styles.heroLocation} numberOfLines={1}>
                  {locationText}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* Rounded content sheet that lifts smoothly over the hero on phones */}
        <View
          style={[
            styles.contentSheet,
            !isWide && styles.contentSheetMobile,
            {
              backgroundColor: colors.background,
              paddingHorizontal: horizontalPadding,
            },
          ]}
        >
          {profilesError ? (
            <View
              style={[
                styles.errorBanner,
                {
                  backgroundColor: `${colors.destructive}14`,
                  borderColor: `${colors.destructive}30`,
                },
              ]}
            >
              <Ionicons name="alert-circle-outline" size={16} color={colors.destructive} />
              <Text style={[styles.errorBannerText, { color: colors.destructive }]}>
                {profilesError}
              </Text>
            </View>
          ) : null}

          <View style={styles.quickFacts}>
            {quickFacts.map((fact) => (
              <View
                key={fact.key}
                style={[
                  styles.fact,
                  cardSurface,
                  { flexBasis: isCompact ? "100%" : "46%" },
                ]}
              >
                <View style={[styles.factIconBadge, { backgroundColor: `${colors.primary}14` }]}>
                  <Ionicons name={fact.icon} size={18} color={colors.primary} />
                </View>
                <Text style={[styles.factLabel, { color: colors.mutedForeground }]}>
                  {fact.label}
                </Text>
                <Text
                  numberOfLines={2}
                  style={[styles.factValue, { color: colors.foreground }]}
                >
                  {fact.value}
                </Text>
              </View>
            ))}
          </View>

          {profile.bio ? (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>About me</Text>
              <View style={[styles.bioCard, cardSurface]}>
                <Text style={[styles.bio, { color: colors.foreground }]}>{profile.bio}</Text>
              </View>
            </View>
          ) : null}

          {profile.interests.length ? (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Interests</Text>
              <View style={styles.interests}>
                {profile.interests.map((interest) => (
                  <View
                    key={interest}
                    style={[
                      styles.interest,
                      {
                        backgroundColor: `${colors.primary}12`,
                        borderColor: `${colors.primary}2A`,
                      },
                    ]}
                  >
                    <Ionicons name="sparkles-outline" size={13.5} color={colors.primary} />
                    <Text style={[styles.interestText, { color: colors.foreground }]}>
                      {interest}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {profile.relationshipGoal || profile.lookingFor ? (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Looking for</Text>
              <View style={[styles.goalCard, cardSurface]}>
                {profile.relationshipGoal ? (
                  <View
                    style={[
                      styles.goalChip,
                      {
                        backgroundColor: `${colors.primary}14`,
                        borderColor: `${colors.primary}2C`,
                      },
                    ]}
                  >
                    <Ionicons name="heart-outline" size={14} color={colors.primary} />
                    <Text style={[styles.goalChipText, { color: colors.primary }]}>
                      {profile.relationshipGoal}
                    </Text>
                  </View>
                ) : null}
                {profile.lookingFor ? (
                  <Text style={[styles.bio, styles.goalText, { color: colors.foreground }]}>
                    {profile.lookingFor}
                  </Text>
                ) : null}
              </View>
            </View>
          ) : null}

          {posts.length ? (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Extra pictures</Text>
              <View style={styles.posts}>
                {posts.map((url, index) => (
                  <Pressable
                    key={`${url}-${index}`}
                    onPress={() => setOpenPost(url)}
                    accessibilityRole="imagebutton"
                    accessibilityLabel={`Open ${profile.username}'s extra picture ${index + 1}`}
                    style={({ pressed }) => [
                      styles.post,
                      cardSurface,
                      {
                        flexBasis: postBasis,
                        transform: [{ scale: pressed ? 0.98 : 1 }],
                      },
                    ]}
                  >
                    <Image source={{ uri: url }} style={styles.postImage} resizeMode="cover" />
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>

      <View
        style={[
          styles.footer,
          {
            backgroundColor: isDark ? "rgba(16, 16, 20, 0.96)" : "rgba(255, 255, 255, 0.97)",
            borderColor: colors.border,
            paddingHorizontal: horizontalPadding,
            paddingBottom: Math.max(insets.bottom, 14),
          },
          !isDark && styles.footerLightShadow,
        ]}
      >
        <View style={styles.actions}>
          <Pressable
            onPress={() => void connectAction()}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={
              pending
                ? `Cancel pending request to ${profile.username}`
                : connected
                  ? `Disconnect from ${profile.username}`
                  : `${connectLabel} ${profile.username}`
            }
            accessibilityState={{ busy }}
            style={({ pressed }) => [
              styles.actionButton,
              { backgroundColor: connectStyle.background, borderColor: connectStyle.border },
              { opacity: pressed || busy ? 0.84 : 1 },
            ]}
          >
            <Ionicons name={connectIcon} size={19} color={connectStyle.text} />
            <Text style={[styles.connectText, { color: connectStyle.text }]} numberOfLines={1}>
              {connectLabel}
            </Text>
          </Pressable>
          <Pressable
            onPress={messageAction}
            accessibilityRole="button"
            accessibilityLabel={`Message ${profile.username}`}
            style={({ pressed }) => [
              styles.messageButton,
              connected
                ? {
                    backgroundColor: colors.primary,
                    borderColor: colors.primary,
                  }
                : {
                    backgroundColor: `${colors.primary}16`,
                    borderColor: `${colors.primary}3A`,
                  },
              { opacity: pressed ? 0.84 : 1 },
            ]}
          >
            <Ionicons
              name={connected ? "chatbubble-ellipses" : "chatbubble-ellipses-outline"}
              size={22}
              color={connected ? "#FFFFFF" : colors.primary}
            />
          </Pressable>
        </View>
      </View>

      <Modal
        visible={!!openPost}
        transparent
        animationType="fade"
        onRequestClose={() => setOpenPost(null)}
      >
        <Pressable
          style={styles.viewer}
          onPress={() => setOpenPost(null)}
          accessibilityRole="button"
          accessibilityLabel="Close photo"
        >
          {openPost ? (
            <Image source={{ uri: openPost }} style={styles.viewerImage} resizeMode="contain" />
          ) : null}
          <View style={[styles.viewerClose, { top: insets.top + 12 }]}>
            <Ionicons name="close" size={26} color="#FFFFFF" />
          </View>
        </Pressable>
      </Modal>

      <RequestMessageSheet profile={replyOpen ? profile : null} onClose={() => setReplyOpen(false)} />

      <ChatConfirmDialog
        visible={confirmAction !== null}
        title={confirmAction === "unconnect" ? `Disconnect from ${profile.username}?` : "Cancel this request?"}
        description={
          confirmAction === "unconnect"
            ? `You and ${profile.username} will no longer be connected on FindLove. You can connect again later.`
            : `${profile.username} will no longer see your connection request.`
        }
        confirmLabel={confirmAction === "unconnect" ? "Disconnect" : "Cancel request"}
        destructive
        onConfirm={() => void runConfirmedDisconnect()}
        onClose={() => setConfirmAction(null)}
      />

      {upgradePrompt}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  heroShell: { width: "100%" },
  heroShellWide: {
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingHorizontal: 20,
  },
  hero: {
    width: "100%",
    overflow: "hidden",
    position: "relative",
  },
  heroWide: {
    borderRadius: 28,
  },
  heroImage: { width: "100%", height: "100%" },
  fallback: { alignItems: "center", justifyContent: "center" },
  initials: { fontSize: 54, fontFamily: "Inter_700Bold" },
  heroTopBar: {
    position: "absolute",
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(15, 23, 42, 0.52)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.22)",
  },
  heroTopRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  presencePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(15, 23, 42, 0.56)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.18)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  presenceDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  presenceText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  heroCopy: {
    position: "absolute",
  },
  avatarWrap: {
    borderWidth: 3,
    marginBottom: 10,
    position: "relative",
    backgroundColor: "#141418",
    shadowColor: "#000000",
    shadowOpacity: 0.28,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  avatarOnlineDot: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: "#22C55E",
    borderWidth: 2.5,
    borderColor: "#FFFFFF",
  },
  heroNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  heroName: {
    flexShrink: 1,
    color: "#FFFFFF",
    letterSpacing: -0.7,
    fontFamily: "Inter_700Bold",
    textShadowColor: "rgba(0, 0, 0, 0.35)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  heroLocationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 4,
  },
  heroLocation: {
    flexShrink: 1,
    color: "rgba(255, 255, 255, 0.92)",
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  contentSheet: {
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingTop: 20,
    paddingBottom: 12,
  },
  contentSheetMobile: {
    marginTop: -22,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingTop: 22,
  },
  quickFacts: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_500Medium",
  },
  fact: {
    flexGrow: 1,
    minWidth: 0,
    borderWidth: 1,
    borderRadius: 20,
    padding: 14,
  },
  factIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  factLabel: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
    marginTop: 10,
  },
  factValue: {
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
    marginTop: 2,
  },
  section: {
    marginTop: 22,
  },
  sectionTitle: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
    marginBottom: 10,
  },
  bioCard: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 16,
  },
  bio: {
    fontSize: 15,
    lineHeight: 23,
    fontFamily: "Inter_400Regular",
  },
  interests: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  interest: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  interestText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  goalCard: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 16,
    gap: 10,
  },
  goalChip: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6.5,
  },
  goalChipText: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  goalText: {
    marginTop: 0,
  },
  posts: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  post: {
    flexGrow: 1,
    aspectRatio: 0.95,
    borderRadius: 18,
    borderWidth: 1,
    overflow: "hidden",
  },
  postImage: { width: "100%", height: "100%" },
  viewer: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.94)",
    alignItems: "center",
    justifyContent: "center",
  },
  viewerImage: { width: "100%", height: "82%" },
  viewerClose: {
    position: "absolute",
    right: 18,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: 1,
    paddingTop: 12,
  },
  footerLightShadow: {
    shadowColor: "#0F172A",
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: -4 },
    elevation: 8,
  },
  actions: {
    width: "100%",
    maxWidth: 680,
    alignSelf: "center",
    flexDirection: "row",
    gap: 10,
  },
  messageButton: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  actionButton: {
    flex: 1,
    minHeight: 54,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 18,
  },
  connectText: { fontSize: 15, fontFamily: "Inter_700Bold" },
  loadingBody: { paddingVertical: 20 },
  loadingGap: { marginTop: 16 },
  notFound: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
  },
  notFoundIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  notFoundTitle: { fontSize: 20, fontFamily: "Inter_700Bold", marginTop: 16 },
  notFoundText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    marginTop: 7,
    textAlign: "center",
  },
  notFoundButton: {
    marginTop: 20,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 999,
  },
  notFoundButtonText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
});
