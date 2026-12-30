import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";

import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { BlurredSheetBackdrop, BlurredSheetModal } from "@/components/BlurredSheet";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { LoveVerifiedBadge, MembershipBadge } from "@/components/love/MembershipBadge";
import type { LoveProfile } from "@/constants/loveProfiles";
import { useFindLoveChat } from "@/context/FindLoveChatContext";
import { useFindLoveDemo } from "@/context/FindLoveDemoContext";
import { useLoveProfilesState } from "@/context/LoveProfilesContext";
import { useTheme } from "@/context/ThemeContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { LOVE_REQUEST_MESSAGE_MAX, messagesLeft, validateLoveRequestMessage } from "@/utils/findLoveConnections";
import { presenceOf } from "@/utils/findLoveDiscovery";
import { countryName } from "@/utils/findLoveProfile";

type RequestsTab = "received" | "sent";

function formatLocation(profile: Pick<LoveProfile, "neighborhood" | "city" | "country">): string {
  const area = profile.neighborhood?.trim();
  const city = profile.city?.trim();
  const country = profile.country ? countryName(profile.country) : "";
  if (area && city && area.toLowerCase() !== city.toLowerCase()) {
    return `${area}, ${city}`;
  }
  return area || city || country || "FindLove member";
}

/** Accept, decline and cancel, with the matching notification and haptics. */
export function useConnectionActions() {
  const { canInteract, verification, myProfile } = useMyLoveProfile();
  const router = useRouter();
  const { respondToRequest, cancelRequest } = useLoveProfilesState();
  const { recordConnection } = useFindLoveDemo();
  const { keepRequestMessage } = useFindLoveChat();

  const accept = useCallback(async (profile: LoveProfile) => {
    if (!canInteract) { router.push((verification.status !== "verified" ? "/love/verify" : !myProfile ? "/love/create" : "/love/membership") as any); return false; }
    if (!(await respondToRequest(profile.id, true))) return false;
    if (profile.requestMessage) keepRequestMessage(profile.id, profile.requestMessage);
    recordConnection("connection", `You connected with ${profile.username}`, "You can now message each other.");
    if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    return true;
  }, [keepRequestMessage, recordConnection, respondToRequest, canInteract, verification.status, myProfile, router]);

  const decline = useCallback(async (profile: LoveProfile) => {
    if (!canInteract) { router.push((verification.status !== "verified" ? "/love/verify" : !myProfile ? "/love/create" : "/love/membership") as any); return false; }
    if (!(await respondToRequest(profile.id, false))) return false;
    recordConnection("request", `You declined ${profile.username}'s request`, "They won't be told you declined.");
    return true;
  }, [recordConnection, respondToRequest, canInteract, verification.status, myProfile, router]);

  const cancel = useCallback(async (profile: LoveProfile) => {
    if (!canInteract) { router.push((verification.status !== "verified" ? "/love/verify" : !myProfile ? "/love/create" : "/love/membership") as any); return false; }
    if (!(await cancelRequest(profile.id))) return false;
    recordConnection("request", `You cancelled your request to ${profile.username}`, "You can send a new one from their profile.");
    return true;
  }, [cancelRequest, recordConnection, canInteract, verification.status, myProfile, router]);

  return { accept, decline, cancel };
}

/** Connections › Received or Sent: editorial request cards with clean, uncrowded actions. */
export function ConnectionRequestList({
  received,
  sent,
  mode,
  onExplore,
  onAccepted,
  onCancelled,
  onDeclined,
}: {
  received: LoveProfile[];
  sent: LoveProfile[];
  /** Set to show one side directly; omitted for the two-tab layout. */
  mode?: RequestsTab;
  /** Optional CTA handler when the list is empty. */
  onExplore?: () => void;
  /** Called after a received request is accepted. */
  onAccepted?: (profile: LoveProfile) => void;
  /** Called after a sent request is cancelled. */
  onCancelled?: (profile: LoveProfile) => void;
  /** Called after a received request is declined. */
  onDeclined?: (profile: LoveProfile) => void;
}) {
  const colors = useColors();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const { error } = useLoveProfilesState();
  const { threads } = useFindLoveChat();
  const { accept, decline, cancel } = useConnectionActions();
  const [tab, setTab] = useState<RequestsTab>(received.length || !sent.length ? "received" : "sent");
  const activeTab = mode ?? tab;
  const [busy, setBusy] = useState<string | null>(null);
  const [messageFor, setMessageFor] = useState<LoveProfile | null>(null);
  const [cancelFor, setCancelFor] = useState<LoveProfile | null>(null);
  const [failedHeroIds, setFailedHeroIds] = useState<Record<string, boolean>>({});

  const gridWidth = Math.min(width - 28, 732);
  const cellWidth = Math.floor((gridWidth - 10) / 2);

  const run = async (
    profile: LoveProfile,
    action: (p: LoveProfile) => Promise<boolean>,
    onSuccess?: (p: LoveProfile) => void,
  ) => {
    setBusy(profile.id);
    const ok = await action(profile);
    setBusy(null);
    if (ok) onSuccess?.(profile);
  };

  const openProfile = (profile: LoveProfile) =>
    router.push({ pathname: "/love/[id]", params: { id: profile.id } } as any);
  const openChat = (profile: LoveProfile) =>
    router.push({ pathname: "/love/chat/[id]", params: { id: profile.id } } as any);

  const list = activeTab === "received" ? received : sent;

  return (
    <View>
      {mode ? null : (
        <View style={[styles.segments, { backgroundColor: colors.secondary, borderColor: colors.border }]} accessibilityRole="tablist">
          {(["received", "sent"] as RequestsTab[]).map((option) => {
            const selected = tab === option;
            const count = option === "received" ? received.length : sent.length;
            return (
              <Pressable
                key={option}
                onPress={() => setTab(option)}
                style={[styles.segment, selected && { backgroundColor: colors.card }]}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
              >
                <Text style={[styles.segmentText, { color: selected ? colors.foreground : colors.mutedForeground }]}>
                  {option === "received" ? "Received" : "Sent"} · {count}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {error ? (
        <View style={[styles.errorBox, { backgroundColor: `${colors.destructive}14`, borderColor: `${colors.destructive}30` }]}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.destructive} />
          <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text>
        </View>
      ) : null}

      {list.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons
            name={activeTab === "received" ? "heart-outline" : "paper-plane-outline"}
            size={30}
            color="rgba(255, 255, 255, 0.34)"
          />
          <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
            {activeTab === "received" ? "No requests yet" : "No sent requests"}
          </Text>
          <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>
            {activeTab === "received"
              ? "Incoming connection requests will appear here."
              : "Requests you send will show up here until accepted."}
          </Text>
          {onExplore ? (
            <Pressable
              onPress={onExplore}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.emptyCta,
                { backgroundColor: colors.primary, opacity: pressed ? 0.86 : 1 },
              ]}
            >
              <Text style={styles.emptyCtaText}>Explore Home</Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <View style={styles.grid}>
          {list.map((profile) => {
            const thread = threads[profile.id];
            const theirReply =
              activeTab === "sent"
                ? [...(thread?.messages ?? [])].reverse().find((message) => !message.own && message.kind === "text")
                : undefined;
            const replied = !!theirReply;
            const online = presenceOf(profile) === "online";
            const avatarUri = profile.imageUrl?.trim() || profile.backgroundImageUrl?.trim() || "";
            const avatarFailed = !!failedHeroIds[profile.id];
            const isPrivate = profile.accountType === "private";
            const bio = profile.bio?.trim() || profile.occupation?.trim() || "";

            return (
              <View key={profile.id} style={[styles.miniCard, { width: cellWidth }]}>
                {activeTab === "received" && profile.requestMessage ? (
                  <Pressable
                    onPress={() => setMessageFor(profile)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Read note from ${profile.username}`}
                    style={({ pressed }) => [
                      styles.miniCornerBtn,
                      { opacity: pressed ? 0.7 : 1 },
                    ]}
                  >
                    <Ionicons name="chatbubble-ellipses" size={13} color={colors.primary} />
                  </Pressable>
                ) : null}

                <Pressable
                  onPress={() => openProfile(profile)}
                  style={styles.miniProfileHit}
                  accessibilityRole="button"
                  accessibilityLabel={`View ${profile.username}'s profile`}
                >
                  <View
                    style={[
                      styles.miniAvatarRing,
                      {
                        borderColor: online
                          ? "#22C55E"
                          : isPrivate
                            ? "rgba(245, 184, 46, 0.55)"
                            : "rgba(255, 255, 255, 0.14)",
                      },
                    ]}
                  >
                    {avatarUri && !avatarFailed ? (
                      <Image
                        source={{ uri: avatarUri }}
                        style={styles.miniAvatar}
                        onError={() =>
                          setFailedHeroIds((prev) => ({ ...prev, [profile.id]: true }))
                        }
                      />
                    ) : (
                      <View style={[styles.miniAvatar, styles.avatarFallback, { backgroundColor: "#171824" }]}>
                        <Text style={[styles.miniInitials, { color: colors.primary }]}>
                          {profile.username.slice(0, 2).toUpperCase()}
                        </Text>
                      </View>
                    )}
                    {online ? <View style={styles.miniOnlineDot} /> : null}
                    {activeTab === "sent" && replied && !online ? (
                      <View style={[styles.miniOnlineDot, { backgroundColor: colors.primary }]} />
                    ) : null}
                  </View>

                  <View style={styles.miniNameRow}>
                    <Text style={styles.miniName} numberOfLines={1}>
                      {profile.username}
                    </Text>
                    {profile.verified ? (
                      <LoveVerifiedBadge type={profile.accountType} size="sm" />
                    ) : null}
                  </View>

                  <Text style={styles.miniBio} numberOfLines={2}>
                    {bio || " "}
                  </Text>
                </Pressable>

                {busy === profile.id ? (
                  <ActivityIndicator style={styles.busy} size="small" color={colors.primary} />
                ) : activeTab === "received" ? (
                  <View style={styles.actions}>
                    <Pressable
                      onPress={() => void run(profile, accept, onAccepted)}
                      accessibilityRole="button"
                      accessibilityLabel={`Accept ${profile.username}`}
                      style={({ pressed }) => [
                        styles.primaryPill,
                        { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
                      ]}
                    >
                      <Text style={styles.primaryPillText} numberOfLines={1}>Accept</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void run(profile, decline, onDeclined)}
                      accessibilityRole="button"
                      accessibilityLabel={`Reject ${profile.username}`}
                      style={({ pressed }) => [
                        styles.ghostPill,
                        { opacity: pressed ? 0.8 : 1 },
                      ]}
                    >
                      <Text style={styles.ghostPillText} numberOfLines={1}>Reject</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={styles.actions}>
                    <Pressable
                      onPress={() => openChat(profile)}
                      accessibilityRole="button"
                      accessibilityLabel={`Message ${profile.username}`}
                      style={({ pressed }) => [
                        styles.softPill,
                        {
                          backgroundColor: `${colors.primary}18`,
                          borderColor: `${colors.primary}34`,
                          opacity: pressed ? 0.82 : 1,
                        },
                      ]}
                    >
                      <Ionicons name="chatbubble-ellipses-outline" size={13} color={colors.primary} />
                      <Text style={[styles.softPillText, { color: colors.primary }]} numberOfLines={1}>
                        Message
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setCancelFor(profile)}
                      accessibilityRole="button"
                      accessibilityLabel={`Cancel request to ${profile.username}`}
                      style={({ pressed }) => [
                        styles.ghostPill,
                        { opacity: pressed ? 0.8 : 1 },
                      ]}
                    >
                      <Text style={styles.ghostPillText} numberOfLines={1}>Cancel</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}

      <RequestMessageSheet profile={messageFor} onClose={() => setMessageFor(null)} />
      <ChatConfirmDialog
        visible={!!cancelFor}
        title="Cancel this request?"
        description={cancelFor ? `${cancelFor.username} will no longer see your connection request.` : ""}
        confirmLabel="Cancel request"
        destructive
        onConfirm={() => {
          const profile = cancelFor;
          setCancelFor(null);
          if (profile) void run(profile, cancel, onCancelled);
        }}
        onClose={() => setCancelFor(null)}
      />
    </View>
  );
}

/**
 * Pop-up on a received request: their message, and one reply before accepting.
 * The reply is saved to the chat, so it is there once they're connected.
 */
export function RequestMessageSheet({ profile, onClose }: { profile: LoveProfile | null; onClose: () => void }) {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const { threads, sendMessage } = useFindLoveChat();
  const { getConnectionStatus } = useLoveProfilesState();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | undefined>();

  const thread = profile ? threads[profile.id] : undefined;
  const left = profile ? messagesLeft(getConnectionStatus(profile.id), thread) : 0;
  const reply = thread?.messages.find((message) => message.own && message.kind === "text");

  const close = () => {
    setText("");
    setError(undefined);
    onClose();
  };

  const send = () => {
    if (!profile) return;
    const problem = validateLoveRequestMessage(text);
    if (problem) {
      setError(problem);
      return;
    }
    const body = text.trim();
    setText("");
    setError(undefined);
    sendMessage(profile.id, { kind: "text", text: body }).then(
      () => {
        if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      },
      (failure: unknown) => {
        // Put the text back so the reply isn't lost.
        setText(body);
        setError(failure instanceof Error ? failure.message : "Your reply wasn't sent. Please try again.");
      },
    );
  };

  return (
    <BlurredSheetModal visible={!!profile} transparent animationType="slide" onRequestClose={close} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.flex} behavior="padding" automaticOffset={Platform.OS !== "web"}>
        <Pressable style={styles.overlay} onPress={close} accessibilityRole={Platform.OS === "web" ? undefined : "button"} accessibilityLabel="Close">
          <Pressable
            onPress={() => undefined}
            accessibilityViewIsModal
            style={[styles.sheet, { backgroundColor: "transparent", borderColor: colors.border, paddingBottom: insets.bottom + 18, overflow: "hidden" }]}
          >
            <BlurredSheetBackdrop />
            <View style={[styles.handle, { backgroundColor: colors.border }]} />
            {profile ? (
              <>
                <View style={styles.sheetHead}>
                  <Avatar profile={profile} small />
                  <View style={styles.copy}>
                    <View style={styles.nameRow}>
                      <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>{profile.username}</Text>
                      <MembershipBadge type={profile.accountType} size="sm" iconOnly />
                    </View>
                    <Text style={[styles.meta, { color: colors.mutedForeground }]}>Wants to connect with you</Text>
                  </View>
                </View>

                <View style={[styles.bubble, styles.theirs, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Text style={[styles.bubbleText, { color: colors.foreground }]}>
                    {profile.requestMessage ?? `${profile.username} sent a request without a message.`}
                  </Text>
                </View>
                {reply && reply.kind === "text" ? (
                  <View style={[styles.bubble, styles.mine, { backgroundColor: colors.primary }]}>
                    <Text style={[styles.bubbleText, { color: "#FFFFFF" }]}>{reply.text}</Text>
                  </View>
                ) : null}

                {left > 0 ? (
                  <>
                    <TextInput
                      value={text}
                      onChangeText={(value) => {
                        setText(value);
                        setError(undefined);
                      }}
                      placeholder={`Reply to ${profile.username}`}
                      placeholderTextColor={colors.mutedForeground}
                      style={[styles.input, { backgroundColor: colors.input, color: colors.foreground, borderColor: error ? colors.destructive : colors.border }]}
                      multiline
                      maxLength={LOVE_REQUEST_MESSAGE_MAX}
                      accessibilityLabel={`Reply to ${profile.username}`}
                    />
                    <View style={styles.inputFoot}>
                      <Text style={[styles.hint, { color: error ? colors.destructive : colors.mutedForeground }]}>
                        {error ?? "You can send one message before you connect."}
                      </Text>
                      <Text style={[styles.hint, { color: colors.mutedForeground }]}>{text.length}/{LOVE_REQUEST_MESSAGE_MAX}</Text>
                    </View>
                    <Pressable
                      onPress={send}
                      style={({ pressed }) => [styles.sendButton, { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 }]}
                      accessibilityRole="button"
                    >
                      <Ionicons name="paper-plane" size={17} color="#FFFFFF" />
                      <Text style={styles.sendText}>Send message</Text>
                    </Pressable>
                  </>
                ) : (
                  <Text style={[styles.hint, styles.center, { color: colors.mutedForeground }]}>
                    Message sent. Accept the request to keep chatting.
                  </Text>
                )}
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </BlurredSheetModal>
  );
}

function Avatar({
  profile,
  small,
  online,
  highlight,
}: {
  profile: LoveProfile;
  small?: boolean;
  online?: boolean;
  highlight?: boolean;
}) {
  const colors = useColors();
  const [failed, setFailed] = useState(false);
  const size = small ? 46 : 56;
  return (
    <View
      style={[
        styles.avatarRing,
        {
          width: size + 4,
          height: size + 4,
          borderRadius: (size + 4) / 2,
          borderColor: online || highlight ? colors.primary : colors.border,
          backgroundColor: colors.card,
        },
      ]}
    >
      {profile.imageUrl && !failed ? (
        <Image
          source={{ uri: profile.imageUrl }}
          style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.secondary }}
          onError={() => setFailed(true)}
        />
      ) : (
        <View
          style={[
            styles.avatarFallback,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: colors.secondary,
            },
          ]}
        >
          <Text style={[styles.initials, { color: colors.primary }]}>
            {profile.username.slice(0, 2).toUpperCase()}
          </Text>
        </View>
      )}
      {online && !small ? (
        <View style={[styles.onlineDot, { borderColor: colors.card }]} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  segments: {
    flexDirection: "row",
    borderRadius: 999,
    borderWidth: 1,
    padding: 4,
    gap: 4,
    marginBottom: 14,
  },
  segment: {
    flex: 1,
    minHeight: 38,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  error: { flex: 1, fontSize: 12.5, fontFamily: "Inter_500Medium" },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  miniCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.10)",
    borderRadius: 16,
    backgroundColor: "#12131B",
    paddingHorizontal: 10,
    paddingTop: 12,
    paddingBottom: 10,
    alignItems: "center",
    gap: 10,
    position: "relative",
  },
  miniCornerBtn: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(255, 31, 107, 0.14)",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 2,
  },
  miniProfileHit: {
    width: "100%",
    alignItems: "center",
    gap: 7,
  },
  miniAvatarRing: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 1.5,
    padding: 2,
    backgroundColor: "#07070B",
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  miniAvatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#161722",
  },
  miniInitials: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  miniOnlineDot: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#22C55E",
    borderWidth: 2,
    borderColor: "#12131B",
  },
  miniNameRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    maxWidth: "100%",
    paddingHorizontal: 2,
  },
  miniName: {
    flexShrink: 1,
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  miniBio: {
    width: "100%",
    minHeight: 30,
    color: "rgba(255, 255, 255, 0.58)",
    fontSize: 11.5,
    lineHeight: 15,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    paddingHorizontal: 2,
  },
  cardLightShadow: {
    shadowColor: "#0F172A",
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatarRing: {
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  avatarFallback: { alignItems: "center", justifyContent: "center" },
  initials: { fontSize: 16, fontFamily: "Inter_700Bold" },
  onlineDot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: "#22C55E",
    borderWidth: 2.5,
  },
  copy: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  name: { flexShrink: 1, fontSize: 15.5, fontFamily: "Inter_700Bold", letterSpacing: -0.2 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 2.5 },
  meta: { flexShrink: 1, fontSize: 12.5, fontFamily: "Inter_500Medium" },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 5, marginTop: 6 },
  chip: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
  },
  chipText: { fontSize: 10.5, fontFamily: "Inter_600SemiBold" },
  status: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  quoteBox: {
    borderLeftWidth: 3,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  quoteText: { fontSize: 13, lineHeight: 19, fontFamily: "Inter_400Regular" },
  actions: { width: "100%", flexDirection: "row", alignItems: "center", gap: 6 },
  primaryPill: {
    flex: 1,
    height: 32,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  primaryPillText: { color: "#FFFFFF", fontSize: 12, fontFamily: "Inter_700Bold" },
  ghostPill: {
    flex: 1,
    height: 32,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  ghostPillText: { color: "rgba(255, 255, 255, 0.78)", fontSize: 12, fontFamily: "Inter_600SemiBold" },
  softPill: {
    flex: 1.25,
    height: 32,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 8,
  },
  softPillText: { fontSize: 11.5, fontFamily: "Inter_600SemiBold" },
  busy: { height: 32 },
  empty: { alignItems: "center", paddingVertical: 54, paddingHorizontal: 26 },
  emptyIcon: {
    width: 68,
    height: 68,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { fontSize: 17.5, fontFamily: "Inter_700Bold", marginTop: 15, textAlign: "center" },
  emptyBody: {
    fontSize: 13.5,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    marginTop: 6,
  },
  emptyCta: {
    marginTop: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 999,
  },
  emptyCtaText: { color: "#FFFFFF", fontSize: 13.5, fontFamily: "Inter_700Bold" },
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.45)" },
  sheet: {
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 12,
  },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, marginBottom: 4 },
  sheetHead: { flexDirection: "row", alignItems: "center", gap: 12 },
  bubble: { maxWidth: "85%", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
  theirs: { alignSelf: "flex-start", borderWidth: 1 },
  mine: { alignSelf: "flex-end" },
  bubbleText: { fontSize: 14, lineHeight: 20, fontFamily: "Inter_400Regular" },
  input: {
    minHeight: 80,
    maxHeight: 140,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingTop: 11,
    paddingBottom: 10,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlignVertical: "top",
  },
  inputFoot: { flexDirection: "row", justifyContent: "space-between", gap: 10, marginTop: -4 },
  hint: { flexShrink: 1, fontSize: 12, fontFamily: "Inter_400Regular" },
  center: { textAlign: "center", paddingVertical: 8 },
  sendButton: {
    minHeight: 50,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  sendText: { color: "#FFFFFF", fontSize: 15, fontFamily: "Inter_600SemiBold" },
});
