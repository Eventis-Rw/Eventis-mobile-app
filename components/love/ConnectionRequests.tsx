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
  View,
} from "react-native";

import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { BlurredSheetBackdrop, BlurredSheetModal } from "@/components/BlurredSheet";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { MembershipBadge } from "@/components/love/MembershipBadge";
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
}: {
  received: LoveProfile[];
  sent: LoveProfile[];
  /** Set to show one side directly; omitted for the two-tab layout. */
  mode?: RequestsTab;
  /** Optional CTA handler when the list is empty. */
  onExplore?: () => void;
}) {
  const colors = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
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

  const run = async (profile: LoveProfile, action: (p: LoveProfile) => Promise<boolean>) => {
    setBusy(profile.id);
    await action(profile);
    setBusy(null);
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
          <View style={[styles.emptyIcon, { backgroundColor: `${colors.primary}14` }]}>
            <Ionicons
              name={activeTab === "received" ? "heart-outline" : "paper-plane-outline"}
              size={30}
              color={colors.primary}
            />
          </View>
          <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
            {activeTab === "received" ? "No incoming requests yet" : "No pending requests sent"}
          </Text>
          <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>
            {activeTab === "received"
              ? "When someone wants to connect with you on FindLove, their request will show up here."
              : "Tap Connect on anyone you'd like to meet — your pending invitations will appear here."}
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
              <Ionicons name="compass-outline" size={15} color="#FFFFFF" />
              <Text style={styles.emptyCtaText}>Explore FindLove</Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        list.map((profile) => {
          const thread = threads[profile.id];
          const sentMessage =
            activeTab === "sent"
              ? thread?.messages.find((message) => message.own && message.kind === "text")
              : undefined;
          const theirReply =
            activeTab === "sent"
              ? [...(thread?.messages ?? [])].reverse().find((message) => !message.own && message.kind === "text")
              : undefined;
          const replied = !!theirReply;
          const online = presenceOf(profile) === "online";
          const topInterests = profile.interests.slice(0, 3);
          const heroUri = profile.backgroundImageUrl?.trim() || profile.imageUrl?.trim() || "";
          const heroFailed = !!failedHeroIds[profile.id];

          return (
            <View
              key={profile.id}
              style={[
                styles.card,
                { backgroundColor: "#12131B", borderColor: "rgba(255, 255, 255, 0.10)" },
                !isDark && styles.cardLightShadow,
              ]}
            >
              <Pressable
                onPress={() => openProfile(profile)}
                style={styles.portraitWrap}
                accessibilityRole="button"
                accessibilityLabel={`View ${profile.username}'s profile`}
              >
                {heroUri && !heroFailed ? (
                  <Image
                    source={{ uri: heroUri }}
                    style={styles.portraitImage}
                    resizeMode="cover"
                    onError={() =>
                      setFailedHeroIds((prev) => ({ ...prev, [profile.id]: true }))
                    }
                  />
                ) : (
                  <View style={[styles.portraitImage, styles.avatarFallback, { backgroundColor: "#171824" }]}>
                    <Text style={[styles.portraitInitials, { color: colors.primary }]}>
                      {profile.username.slice(0, 2).toUpperCase()}
                    </Text>
                  </View>
                )}

                <LinearGradient
                  colors={["rgba(7, 7, 11, 0.36)", "rgba(7, 7, 11, 0)"]}
                  style={styles.portraitTopScrim}
                  pointerEvents="none"
                />
                <LinearGradient
                  colors={[
                    "rgba(18, 19, 27, 0)",
                    "rgba(18, 19, 27, 0.54)",
                    "rgba(18, 19, 27, 0.96)",
                  ]}
                  locations={[0, 0.56, 1]}
                  style={styles.portraitBottomScrim}
                  pointerEvents="none"
                />

                {/* Top badges: Request/Sent Status + Membership */}
                <View style={styles.portraitTopRow}>
                  {activeTab === "received" ? (
                    <View style={styles.portraitStatusPill}>
                      {online ? (
                        <View style={styles.portraitOnlineDot} />
                      ) : (
                        <Ionicons name="heart" size={11} color={colors.primary} />
                      )}
                      <Text style={styles.portraitStatusText}>
                        {online ? "Online · Wants to connect" : "Wants to connect"}
                      </Text>
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.portraitStatusPill,
                        replied && {
                          backgroundColor: "rgba(255, 31, 107, 0.24)",
                          borderColor: "rgba(255, 31, 107, 0.44)",
                        },
                      ]}
                    >
                      <Ionicons
                        name={replied ? "chatbubble-ellipses" : "time-outline"}
                        size={11.5}
                        color={replied ? "#FFFFFF" : colors.accent}
                      />
                      <Text style={styles.portraitStatusText}>
                        {replied ? "Replied" : "Pending"}
                      </Text>
                    </View>
                  )}

                  <MembershipBadge type={profile.accountType} size="sm" iconOnly />
                </View>

                {/* Bottom Identity Overlay */}
                <View style={styles.portraitBottom}>
                  <View style={styles.portraitNameRow}>
                    <Text style={styles.portraitName} numberOfLines={1}>
                      {profile.username}
                    </Text>
                    {profile.verified ? (
                      <View style={[styles.verifiedDot, { backgroundColor: colors.primary }]}>
                        <Ionicons name="checkmark" size={11} color="#FFFFFF" />
                      </View>
                    ) : null}
                  </View>

                  <View style={styles.portraitMetaRow}>
                    <Ionicons name="location-outline" size={13} color="rgba(255, 255, 255, 0.78)" />
                    <Text style={styles.portraitMeta} numberOfLines={1}>
                      {formatLocation(profile)}
                    </Text>
                  </View>

                  {topInterests.length > 0 ? (
                    <View style={styles.chipRow}>
                      {topInterests.map((interest) => (
                        <View key={interest} style={styles.glassChip}>
                          <Text style={styles.glassChipText} numberOfLines={1}>
                            {interest}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              </Pressable>

              <View style={styles.cardFooter}>

              {/* Intro note or reply preview */}
              {activeTab === "received" && profile.requestMessage ? (
                <View
                  style={[
                    styles.quoteBox,
                    {
                      backgroundColor: `${colors.primary}0E`,
                      borderLeftColor: colors.primary,
                    },
                  ]}
                >
                  <Text style={[styles.quoteText, { color: colors.foreground }]} numberOfLines={3}>
                    “{profile.requestMessage}”
                  </Text>
                </View>
              ) : null}

              {sentMessage?.kind === "text" ? (
                <View
                  style={[
                    styles.quoteBox,
                    {
                      backgroundColor: colors.secondary,
                      borderLeftColor: colors.mutedForeground,
                    },
                  ]}
                >
                  <Text style={[styles.quoteText, { color: colors.foreground }]} numberOfLines={2}>
                    <Text style={{ color: colors.mutedForeground, fontFamily: "Inter_600SemiBold" }}>
                      Your note:{" "}
                    </Text>
                    “{sentMessage.text}”
                  </Text>
                </View>
              ) : null}

              {theirReply?.kind === "text" ? (
                <View
                  style={[
                    styles.quoteBox,
                    {
                      backgroundColor: `${colors.primary}10`,
                      borderLeftColor: colors.primary,
                    },
                  ]}
                >
                  <Text style={[styles.quoteText, { color: colors.foreground }]} numberOfLines={2}>
                    <Text style={{ color: colors.primary, fontFamily: "Inter_600SemiBold" }}>
                      Reply:{" "}
                    </Text>
                    {theirReply.text}
                  </Text>
                </View>
              ) : null}

              {/* Clean, uncrowded action bar */}
              {busy === profile.id ? (
                <ActivityIndicator style={styles.busy} color={colors.primary} />
              ) : activeTab === "received" ? (
                <View style={styles.actions}>
                  <Pressable
                    onPress={() => void run(profile, accept)}
                    accessibilityRole="button"
                    accessibilityLabel={`Accept ${profile.username}`}
                    style={({ pressed }) => [
                      styles.primaryPill,
                      { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
                    ]}
                  >
                    <Ionicons name="heart" size={15} color="#FFFFFF" />
                    <Text style={styles.primaryPillText}>Accept</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setMessageFor(profile)}
                    accessibilityRole="button"
                    accessibilityLabel={`Reply to ${profile.username}`}
                    style={({ pressed }) => [
                      styles.iconPill,
                      {
                        backgroundColor: `${colors.primary}14`,
                        borderColor: `${colors.primary}30`,
                        opacity: pressed ? 0.82 : 1,
                      },
                    ]}
                  >
                    <Ionicons name="chatbubble-ellipses-outline" size={18} color={colors.primary} />
                  </Pressable>
                  <Pressable
                    onPress={() => void run(profile, decline)}
                    accessibilityRole="button"
                    accessibilityLabel={`Decline ${profile.username}`}
                    style={({ pressed }) => [
                      styles.iconPill,
                      {
                        backgroundColor: colors.secondary,
                        borderColor: colors.border,
                        opacity: pressed ? 0.82 : 1,
                      },
                    ]}
                  >
                    <Ionicons name="close" size={19} color={colors.mutedForeground} />
                  </Pressable>
                </View>
              ) : (
                <View style={styles.actions}>
                  <Pressable
                    onPress={() => openChat(profile)}
                    accessibilityRole="button"
                    accessibilityLabel={sentMessage ? `Open note with ${profile.username}` : `Add note to ${profile.username}`}
                    style={({ pressed }) => [
                      styles.softPill,
                      {
                        backgroundColor: `${colors.primary}14`,
                        borderColor: `${colors.primary}2E`,
                        opacity: pressed ? 0.84 : 1,
                      },
                    ]}
                  >
                    <Ionicons
                      name={replied ? "chatbubble-ellipses" : "create-outline"}
                      size={15}
                      color={colors.primary}
                    />
                    <Text style={[styles.softPillText, { color: colors.primary }]} numberOfLines={1}>
                      {replied ? "View reply" : sentMessage ? "View note" : "Add note"}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setCancelFor(profile)}
                    accessibilityRole="button"
                    accessibilityLabel={`Cancel request to ${profile.username}`}
                    style={({ pressed }) => [
                      styles.cancelPill,
                      {
                        backgroundColor: colors.secondary,
                        borderColor: colors.border,
                        opacity: pressed ? 0.82 : 1,
                      },
                    ]}
                  >
                    <Ionicons name="close-outline" size={16} color={colors.mutedForeground} />
                    <Text style={[styles.cancelPillText, { color: colors.mutedForeground }]} numberOfLines={1}>
                      Cancel
                    </Text>
                  </Pressable>
                </View>
              )}
              </View>
            </View>
          );
        })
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
          if (profile) void run(profile, cancel);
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
        <Pressable style={styles.overlay} onPress={close} accessibilityRole="button" accessibilityLabel="Close">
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
  card: {
    borderWidth: 1,
    borderRadius: 26,
    overflow: "hidden",
    marginBottom: 16,
  },
  portraitWrap: {
    width: "100%",
    height: 230,
    position: "relative",
    overflow: "hidden",
    backgroundColor: "#14151E",
  },
  portraitImage: {
    width: "100%",
    height: "100%",
  },
  portraitInitials: {
    fontSize: 44,
    fontFamily: "Inter_700Bold",
  },
  portraitTopScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 74,
  },
  portraitBottomScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 150,
  },
  portraitTopRow: {
    position: "absolute",
    top: 12,
    left: 12,
    right: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  portraitStatusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(15, 16, 24, 0.58)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.24)",
    paddingHorizontal: 11,
    paddingVertical: 5.5,
    borderRadius: 999,
  },
  portraitOnlineDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: "#22C55E",
  },
  portraitStatusText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  portraitBottom: {
    position: "absolute",
    left: 14,
    right: 14,
    bottom: 12,
    gap: 4,
  },
  portraitNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  portraitName: {
    flexShrink: 1,
    color: "#FFFFFF",
    fontSize: 21,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.4,
  },
  verifiedDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  portraitMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  portraitMeta: {
    flexShrink: 1,
    color: "rgba(255, 255, 255, 0.80)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  glassChip: {
    backgroundColor: "rgba(255, 255, 255, 0.14)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  glassChipText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  cardFooter: {
    padding: 14,
    gap: 12,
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
  actions: { flexDirection: "row", alignItems: "center", gap: 8 },
  primaryPill: {
    flex: 1,
    minHeight: 42,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 14,
  },
  primaryPillText: { color: "#FFFFFF", fontSize: 13.5, fontFamily: "Inter_700Bold" },
  iconPill: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  softPill: {
    flex: 1,
    minHeight: 40,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
  },
  softPillText: { fontSize: 13, fontFamily: "Inter_700Bold" },
  cancelPill: {
    minHeight: 40,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 14,
  },
  cancelPillText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  busy: { minHeight: 42 },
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
