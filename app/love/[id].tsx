import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";

import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { Skeleton } from "@/components/SkeletonLoader";
import { RequestMessageSheet, useConnectionActions } from "@/components/love/ConnectionRequests";
import { MembershipBadge } from "@/components/love/MembershipBadge";
import { useLoveConnect } from "@/components/love/UpgradePrompt";
import { useLoveProfiles } from "@/context/LoveProfilesContext";
import { useLoveMessageNavigation } from "@/hooks/useLoveMessageNavigation";
import { useColors } from "@/hooks/useColors";

export default function LoveProfileDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const colors = useColors();
  const { isLoading, getProfileById, getConnectionStatus, cancelRequest, unconnect } = useLoveProfiles();
  const { connectWithNote, upgradePrompt } = useLoveConnect();
  const { accept } = useConnectionActions();
  const openMessage = useLoveMessageNavigation();
  const [imageFailed, setImageFailed] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [openPost, setOpenPost] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<"unconnect" | "cancel" | null>(null);
  const profile = getProfileById(id ?? "");

  if (isLoading && !profile) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top }]}>
        <Skeleton height={380} borderRadius={0} />
        <View style={styles.loadingBody}>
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
        <Ionicons name="person-outline" size={42} color={colors.mutedForeground} />
        <Text style={[styles.notFoundTitle, { color: colors.foreground }]}>Profile unavailable</Text>
        <Text style={[styles.notFoundText, { color: colors.mutedForeground }]}>This profile may no longer be active.</Text>
        <Pressable onPress={() => router.back()}>
          <Text style={[styles.backLink, { color: colors.primary }]}>Go back</Text>
        </Pressable>
      </View>
    );
  }

  const profileId = profile.id;
  const connectionStatus = getConnectionStatus(profileId);
  const pending = connectionStatus === "pending";
  const received = connectionStatus === "received";
  const connected = connectionStatus === "connected";
  const posts = profile.postImageUrls.slice(0, 2);
  const background = profile.backgroundImageUrl || profile.imageUrl;

  // Connect follows the request: Connect → Pending (tap to cancel), Connected (tap to unconnect), or Accept when they asked first.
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

  const connectLabel = connected ? "Connected" : pending ? "Pending" : received ? "Accept" : "Connect";
  const connectIcon = connected ? "checkmark" : pending ? "time-outline" : received ? "checkmark" : "person-add-outline";
  const connectMuted = pending || connected;
  // Same look as the Home cards: tinted when connected, outlined while pending, solid otherwise.
  const connectStyle = connected
    ? { background: colors.glass, border: colors.primary, text: colors.primary }
    : pending
      ? { background: "transparent", border: colors.border, text: colors.mutedForeground }
      : { background: colors.primary, border: colors.primary, text: "#FFFFFF" };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 118 + insets.bottom }}>
        <View style={styles.hero}>
          {background && !imageFailed ? (
            <Image source={{ uri: background }} style={styles.heroImage} resizeMode="cover" onError={() => setImageFailed(true)} accessibilityLabel={`Background picture of ${profile.username}`} />
          ) : (
            <View style={[styles.heroImage, styles.fallback, { backgroundColor: colors.secondary }]}>
              <Text style={[styles.initials, { color: colors.primary }]}>{profile.username.slice(0, 2).toUpperCase()}</Text>
            </View>
          )}
          <View style={styles.heroShade} />
          <Pressable
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            style={[styles.backButton, { top: insets.top + 10, backgroundColor: colors.surface }]}
          >
            <Ionicons name="chevron-back" size={24} color={colors.foreground} />
          </Pressable>
          <View style={styles.heroCopy}>
            {profile.imageUrl ? <Image source={{ uri: profile.imageUrl }} style={styles.profileAvatar} accessibilityLabel={`Profile picture of ${profile.username}`} /> : null}
            <View style={styles.heroNameRow}>
              <Text style={styles.heroName} numberOfLines={1}>{profile.username}</Text>
              {profile.verified ? <Ionicons name="checkmark-circle" size={21} color="#8AB4FF" /> : null}
              <MembershipBadge type={profile.accountType} iconOnly />
            </View>
            <View style={styles.heroLocationRow}>
              <Ionicons name="location-outline" size={15} color="#FFFFFF" />
              <Text style={styles.heroLocation}>{profile.neighborhood ? `${profile.neighborhood}, ${profile.city}` : profile.city}</Text>
            </View>
          </View>
        </View>

        <View style={styles.content}>
          <View style={styles.quickFacts}>
            <View style={[styles.fact, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Ionicons name="person-outline" size={20} color={colors.primary} />
              <Text style={[styles.factLabel, { color: colors.mutedForeground }]}>Gender</Text>
              <Text style={[styles.factValue, { color: colors.foreground }]}>{profile.gender}</Text>
            </View>
            <View style={[styles.fact, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Ionicons name="location-outline" size={20} color={colors.primary} />
              <Text style={[styles.factLabel, { color: colors.mutedForeground }]}>Location</Text>
              <Text numberOfLines={1} style={[styles.factValue, { color: colors.foreground }]}>{profile.neighborhood ? `${profile.neighborhood}, ${profile.city}` : profile.city}</Text>
            </View>
          </View>

          {profile.bio ? (
            <>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>About me</Text>
              <Text style={[styles.bio, { color: colors.mutedForeground }]}>{profile.bio}</Text>
            </>
          ) : null}

          {profile.interests.length ? (
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Interests</Text>
          ) : null}
          <View style={styles.interests}>
            {profile.interests.map((interest) => (
              <View key={interest} style={[styles.interest, { backgroundColor: colors.glass, borderColor: colors.border }]}>
                <Ionicons name="sparkles-outline" size={14} color={colors.primary} />
                <Text style={[styles.interestText, { color: colors.foreground }]}>{interest}</Text>
              </View>
            ))}
          </View>

          {profile.relationshipGoal || profile.lookingFor ? (
            <>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Looking for</Text>
              <View style={[styles.goalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                {profile.relationshipGoal ? (
                  <View style={[styles.goalChip, { backgroundColor: colors.secondary }]}>
                    <Ionicons name="heart-outline" size={14} color={colors.primary} />
                    <Text style={[styles.goalChipText, { color: colors.primary }]}>{profile.relationshipGoal}</Text>
                  </View>
                ) : null}
                {profile.lookingFor ? (
                  <Text style={[styles.bio, styles.goalText, { color: colors.mutedForeground }]}>{profile.lookingFor}</Text>
                ) : null}
              </View>
            </>
          ) : null}

          {posts.length ? (
            <>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Extra pictures</Text>
              <View style={styles.posts}>
                {posts.map((url, index) => (
                  <Pressable
                    key={url}
                    onPress={() => setOpenPost(url)}
                    accessibilityRole="imagebutton"
                    accessibilityLabel={`Open ${profile.username}'s extra picture ${index + 1}`}
                    style={[styles.post, { backgroundColor: colors.secondary }]}
                  >
                    <Image source={{ uri: url }} style={styles.postImage} resizeMode="cover" />
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}
        </View>
      </ScrollView>

      <View style={[styles.footer, { backgroundColor: colors.surface, borderColor: colors.border, paddingBottom: Math.max(insets.bottom, 14) }]}>
        <View style={styles.actions}>
          <Pressable
            onPress={() => void connectAction()}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={
              pending
                ? `Cancel pending request to ${profile.username}`
                : connected
                ? `Unconnect from ${profile.username}`
                : `${connectLabel} ${profile.username}`
            }
            accessibilityState={{ busy }}
            style={({ pressed }) => [
              styles.actionButton,
              { backgroundColor: connectStyle.background, borderColor: connectStyle.border },
              { opacity: pressed || busy ? 0.85 : 1 },
            ]}
          >
            <Ionicons name={connectIcon} size={20} color={connectStyle.text} />
            <Text style={[styles.connectText, { color: connectStyle.text }]}>{connectLabel}</Text>
          </Pressable>
          <Pressable
            onPress={messageAction}
            accessibilityRole="button"
            accessibilityLabel={`Message ${profile.username}`}
            style={({ pressed }) => [styles.messageButton, { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 }]}
          >
            <Ionicons name="chatbubble-outline" size={22} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>
      <Modal visible={!!openPost} transparent animationType="fade" onRequestClose={() => setOpenPost(null)}>
        <Pressable style={styles.viewer} onPress={() => setOpenPost(null)} accessibilityRole="button" accessibilityLabel="Close post">
          {openPost ? <Image source={{ uri: openPost }} style={styles.viewerImage} resizeMode="contain" /> : null}
          <View style={[styles.viewerClose, { top: insets.top + 12 }]}>
            <Ionicons name="close" size={26} color="#FFFFFF" />
          </View>
        </Pressable>
      </Modal>
      <RequestMessageSheet profile={replyOpen ? profile : null} onClose={() => setReplyOpen(false)} />
      <ChatConfirmDialog
        visible={confirmAction !== null}
        title={confirmAction === "unconnect" ? `Unconnect from ${profile.username}?` : "Cancel this request?"}
        description={
          confirmAction === "unconnect"
            ? `You and ${profile.username} will no longer be connected on FindLove. You can connect again later.`
            : `${profile.username} will no longer see your connection request.`
        }
        confirmLabel={confirmAction === "unconnect" ? "Unconnect" : "Cancel request"}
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
  hero: { height: 410, backgroundColor: "#D9DCEA" },
  heroImage: { width: "100%", height: "100%" },
  fallback: { alignItems: "center", justifyContent: "center" },
  initials: { fontSize: 56, fontFamily: "Inter_700Bold" },
  heroShade: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(6,8,22,0.22)" },
  backButton: { position: "absolute", left: 18, width: 44, height: 44, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  profileAvatar: { width: 88, height: 88, borderRadius: 44, borderWidth: 3, borderColor: "#FFFFFF", marginBottom: 12 },
  heroCopy: { position: "absolute", left: 22, right: 22, bottom: 22 },
  heroNameRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  heroName: { color: "#FFFFFF", fontSize: 31, letterSpacing: -0.8, fontFamily: "Inter_700Bold" },
  heroLocationRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 5 },
  heroLocation: { color: "#FFFFFF", fontSize: 14, fontFamily: "Inter_500Medium" },
  content: { width: "100%", maxWidth: 720, alignSelf: "center", padding: 20 },
  quickFacts: { flexDirection: "row", gap: 12 },
  fact: { flex: 1, minHeight: 104, borderWidth: 1, borderRadius: 20, padding: 14 },
  factLabel: { fontSize: 11, fontFamily: "Inter_500Medium", marginTop: 8 },
  factValue: { fontSize: 14, fontFamily: "Inter_700Bold", marginTop: 2 },
  sectionTitle: { fontSize: 19, fontFamily: "Inter_700Bold", marginTop: 28 },
  bio: { fontSize: 15, lineHeight: 24, fontFamily: "Inter_400Regular", marginTop: 9 },
  interests: { flexDirection: "row", flexWrap: "wrap", gap: 9, marginTop: 12 },
  interest: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 9 },
  interestText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  goalCard: { borderWidth: 1, borderRadius: 20, padding: 16, marginTop: 12, gap: 10 },
  goalChip: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 7 },
  goalChipText: { fontSize: 13, fontFamily: "Inter_700Bold" },
  goalText: { marginTop: 0 },
  posts: { flexDirection: "row", gap: 8, marginTop: 12 },
  post: { flex: 1, aspectRatio: 1, borderRadius: 14, overflow: "hidden" },
  postImage: { width: "100%", height: "100%" },
  viewer: { flex: 1, backgroundColor: "rgba(0,0,0,0.92)", alignItems: "center", justifyContent: "center" },
  viewerImage: { width: "100%", height: "80%" },
  viewerClose: { position: "absolute", right: 18, width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.14)" },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, borderTopWidth: 1, paddingHorizontal: 20, paddingTop: 13 },
  actions: { width: "100%", maxWidth: 680, alignSelf: "center", flexDirection: "row", gap: 10 },
  messageButton: { width: 56, height: 56, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  actionButton: { flex: 1, minHeight: 56, borderRadius: 18, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9 },
  connectText: { fontSize: 15, fontFamily: "Inter_700Bold" },
  loadingBody: { padding: 20 },
  loadingGap: { marginTop: 16 },
  notFound: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28 },
  notFoundTitle: { fontSize: 21, fontFamily: "Inter_700Bold", marginTop: 16 },
  notFoundText: { fontSize: 14, fontFamily: "Inter_400Regular", marginTop: 7, textAlign: "center" },
  backLink: { fontSize: 14, fontFamily: "Inter_700Bold", marginTop: 20 },
});
