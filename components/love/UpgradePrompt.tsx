import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Easing, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { BlurredSheetBackdrop, BlurredSheetModal } from "@/components/BlurredSheet";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { MembershipBadge } from "@/components/love/MembershipBadge";
import type { LoveProfile } from "@/constants/loveProfiles";
import { mainTabBarHeight } from "@/constants/tabLayout";
import { useLoveProfilesState } from "@/context/LoveProfilesContext";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { useTheme } from "@/context/ThemeContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { useLoveMessageNavigation } from "@/hooks/useLoveMessageNavigation";
import { LOVE_REQUEST_MESSAGE_MAX } from "@/utils/findLoveConnections";
import { canConnect, cheapestPlan, formatMembershipPrice } from "@/utils/findLoveMembership";

/** Explains that connecting with a Private member needs a Private membership. */
export function UpgradePrompt({
  username,
  onUpgrade,
  onClose,
}: {
  /** The Private member the viewer tried to connect with; null hides the prompt. */
  username: string | null;
  onUpgrade: () => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  return (
    <BlurredSheetModal visible={!!username} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.overlay} onPress={onClose} accessibilityLabel="Close" accessibilityRole={Platform.OS === "web" ? undefined : "button"}>
        <Pressable
          accessibilityViewIsModal
          onPress={() => undefined}
          style={[styles.sheet, { backgroundColor: "transparent", borderColor: colors.border, paddingBottom: insets.bottom + 20, overflow: "hidden" }]}
        >
          <BlurredSheetBackdrop />
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
          <View
            style={[
              styles.iconWrap,
              { backgroundColor: "rgba(255, 31, 107, 0.16)" },
            ]}
          >
            <Ionicons name="diamond" size={28} color={colors.primary} />
          </View>
          <Text style={[styles.title, { color: colors.foreground }]} accessibilityRole="header">
            Private membership needed
          </Text>
          <View style={styles.badgeRow}>
            <Text style={[styles.text, { color: colors.mutedForeground }]}>{username} has a</Text>
            <MembershipBadge type="private" size="sm" />
            <Text style={[styles.text, { color: colors.mutedForeground }]}>account.</Text>
          </View>
          <Text style={[styles.text, styles.center, { color: colors.mutedForeground }]}>
            Only Private members can send connection requests to Private members. Upgrade from{" "}
            {formatMembershipPrice(cheapestPlan("private").price)} / {cheapestPlan("private").periodLabel} (weekly, monthly or
            yearly) to connect with anyone.
          </Text>
          <Pressable
            onPress={onUpgrade}
            style={({ pressed }) => [styles.primary, { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 }]}
            accessibilityRole="button"
          >
            <Text style={styles.primaryText}>Upgrade to Private</Text>
          </Pressable>
          <Pressable onPress={onClose} style={styles.secondary} accessibilityRole="button">
            <Text style={[styles.secondaryText, { color: colors.mutedForeground }]}>Not now</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </BlurredSheetModal>
  );
}

/** Bottom sheet shown when a Public member taps a Private VIP feature (filters, calls, voice notes, passcode). */
export function PrivateFeaturePrompt({
  feature,
  onUpgrade,
  onClose,
}: {
  feature: { title: string; description: string } | null;
  onUpgrade: () => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  return (
    <BlurredSheetModal visible={!!feature} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.overlay} onPress={onClose} accessibilityLabel="Close" accessibilityRole={Platform.OS === "web" ? undefined : "button"}>
        <Pressable
          accessibilityViewIsModal
          onPress={() => undefined}
          style={[
            styles.sheet,
            {
              backgroundColor: "transparent",
              borderColor: colors.border,
              paddingBottom: insets.bottom + 20,
              overflow: "hidden",
            },
          ]}
        >
          <BlurredSheetBackdrop />
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
          <View style={[styles.iconWrap, { backgroundColor: "rgba(255, 31, 107, 0.16)" }]}>
            <Ionicons name="diamond" size={28} color={colors.primary} />
          </View>
          <Text style={[styles.title, { color: colors.foreground }]} accessibilityRole="header">
            {feature?.title ?? "Private VIP feature"}
          </Text>
          <Text style={[styles.text, styles.center, { color: colors.mutedForeground }]}>
            {feature?.description ??
              "Upgrade to Private VIP to unlock Private-only visibility, advanced discovery filters, voice & video calls, and passcode lock."}
          </Text>
          <Pressable
            onPress={onUpgrade}
            style={({ pressed }) => [styles.primary, { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 }]}
            accessibilityRole="button"
          >
            <Text style={styles.primaryText}>Upgrade to Private VIP</Text>
          </Pressable>
          <Pressable onPress={onClose} style={styles.secondary} accessibilityRole="button">
            <Text style={[styles.secondaryText, { color: colors.mutedForeground }]}>Not now</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </BlurredSheetModal>
  );
}

/**
 * Asks for an optional note before a connection request is sent. The note is
 * the sender's one message before the other member answers.
 */
export function ConnectNoteSheet({
  profile,
  onSend,
  onClose,
}: {
  /** The member to connect with; null hides the sheet. */
  profile: LoveProfile | null;
  /** Sends the request; resolves true when it was sent. */
  onSend: (note: string | undefined) => Promise<boolean>;
  onClose: () => void;
}) {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);

  const close = () => {
    if (sending) return;
    setNote("");
    onClose();
  };

  const send = async () => {
    if (sending) return;
    setSending(true);
    const sent = await onSend(note.trim() || undefined);
    setSending(false);
    if (sent) setNote("");
  };

  return (
    <BlurredSheetModal visible={!!profile} transparent animationType="slide" onRequestClose={close} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.flex} behavior="padding" automaticOffset={Platform.OS !== "web"}>
        <Pressable style={styles.overlay} onPress={close} accessibilityLabel="Close" accessibilityRole={Platform.OS === "web" ? undefined : "button"}>
          <Pressable
            accessibilityViewIsModal
            onPress={() => undefined}
            style={[styles.sheet, styles.noteSheet, { backgroundColor: "transparent", borderColor: colors.border, paddingBottom: insets.bottom + 20, overflow: "hidden" }]}
          >
            <BlurredSheetBackdrop />
            <View style={[styles.handle, styles.noteHandle, { backgroundColor: colors.border }]} />
            <Text style={[styles.title, { color: colors.foreground }]} accessibilityRole="header">
              Connect with {profile?.username}
            </Text>
            <Text style={[styles.text, styles.center, { color: colors.mutedForeground }]}>
              Add a note so they know why you&apos;re reaching out. It&apos;s optional, and it&apos;s the one message you can
              send before they answer.
            </Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder={`Say hi to ${profile?.username ?? "them"} (optional)`}
              placeholderTextColor={colors.mutedForeground}
              style={[styles.input, { backgroundColor: colors.input, color: colors.foreground, borderColor: colors.border }]}
              multiline
              maxLength={LOVE_REQUEST_MESSAGE_MAX}
              editable={!sending}
              accessibilityLabel={`Note to ${profile?.username ?? "this member"}, optional`}
            />
            <Text style={[styles.counter, { color: colors.mutedForeground }]}>
              {note.length}/{LOVE_REQUEST_MESSAGE_MAX}
            </Text>
            <Pressable
              onPress={() => void send()}
              disabled={sending}
              style={({ pressed }) => [styles.primary, { backgroundColor: colors.primary, opacity: pressed || sending ? 0.85 : 1 }]}
              accessibilityRole="button"
              accessibilityState={{ busy: sending, disabled: sending }}
            >
              {sending ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryText}>{note.trim() ? "Send request with note" : "Send request"}</Text>
              )}
            </Pressable>
            <Pressable onPress={close} disabled={sending} style={styles.secondary} accessibilityRole="button">
              <Text style={[styles.secondaryText, { color: colors.mutedForeground }]}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </BlurredSheetModal>
  );
}

/**
 * Non-blocking confirmation pill shown after a 1-tap Connect request.
 * Lets the user keep browsing uninterrupted or tap "Add note" to send their 1 intro message.
 */
function ConnectSentToast({
  profile,
  onAddNote,
  onDismiss,
}: {
  profile: LoveProfile | null;
  onAddNote: (profile: LoveProfile) => void;
  onDismiss: () => void;
}) {
  const colors = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const insets = useAppSafeAreaInsets();
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!profile) {
      anim.setValue(0);
      return;
    }
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: 210,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
    }).start();

    const timer = setTimeout(() => {
      Animated.timing(anim, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: Platform.OS !== "web",
      }).start(({ finished }) => {
        if (finished) onDismiss();
      });
    }, 3800);

    return () => clearTimeout(timer);
  }, [profile, anim, onDismiss]);

  if (!profile) return null;

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.toastWrap,
        { bottom: mainTabBarHeight(insets.bottom) + 10 },
      ]}
    >
      <Animated.View
        style={[
          styles.toastCard,
          {
            backgroundColor: isDark ? "rgba(24, 24, 28, 0.96)" : "#FFFFFF",
            borderColor: colors.border,
            opacity: anim,
            transform: [
              {
                translateY: anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [14, 0],
                }),
              },
            ],
          },
        ]}
      >
        <View style={[styles.toastIcon, { backgroundColor: `${colors.primary}1A` }]}>
          <Ionicons name="checkmark" size={15} color={colors.primary} />
        </View>
        <Text style={[styles.toastText, { color: colors.foreground }]} numberOfLines={1}>
          Request sent to {profile.username}
        </Text>
        <Pressable
          onPress={() => onAddNote(profile)}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Add note to ${profile.username}`}
          style={({ pressed }) => [
            styles.toastAction,
            { backgroundColor: colors.primary, opacity: pressed ? 0.84 : 1 },
          ]}
        >
          <Text style={styles.toastActionText}>Add note</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

/**
 * Connect with membership rules applied: a Public member trying to reach a
 * Private one gets the upgrade prompt instead of a request. The server checks
 * again, and its "membership required" answer opens the same prompt.
 */
export function useLoveConnect() {
  const router = useRouter();
  const openMessage = useLoveMessageNavigation();
  const { accountType, canInteract, verification, myProfile } = useMyLoveProfile();
  const { sendConnectionRequest, getConnectionStatus } = useLoveProfilesState();
  const [upgradeFor, setUpgradeFor] = useState<string | null>(null);
  const [sentToastFor, setSentToastFor] = useState<LoveProfile | null>(null);

  /** Resolves true when the request was sent (or accepted), false otherwise. */
  const connect = useCallback(
    async (profile: LoveProfile, message?: string): Promise<boolean> => {
      if (!canInteract) {
        router.push((verification.status !== "verified" ? "/love/verify" : !myProfile ? "/love/create" : "/love/membership") as any);
        return false;
      }
      // Apply the existing tier permissions after checking verification and account access.
      const accepting = getConnectionStatus(profile.id) === "received";
      if (!accepting && !canConnect(accountType, profile.accountType).allowed) {
        if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        setUpgradeFor(profile.username);
        return false;
      }
      if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const result = await sendConnectionRequest(profile.id, message);
      if (result === "upgrade_required") router.push("/love/membership" as any);
      return result === "sent";
    },
    [accountType, canInteract, verification, myProfile, router, getConnectionStatus, sendConnectionRequest],
  );

  /**
   * Instant 1-tap Connect: sends immediately without blocking scrolling, then
   * offers a lightweight "Add note" toast for the optional 1 intro message.
   * Resolves true if the request was sent (or accepted), false if blocked/failed.
   */
  const connectWithNote = useCallback(
    async (profile: LoveProfile): Promise<boolean> => {
      const accepting = getConnectionStatus(profile.id) === "received";
      const sent = await connect(profile);
      if (sent && !accepting) {
        setSentToastFor(profile);
      }
      return sent;
    },
    [connect, getConnectionStatus],
  );

  const dismissToast = useCallback(() => {
    setSentToastFor(null);
  }, []);

  const handleAddNote = useCallback(
    (profile: LoveProfile) => {
      setSentToastFor(null);
      openMessage(profile.id);
    },
    [openMessage],
  );

  const upgradePrompt = (
    <>
      <ConnectSentToast
        profile={sentToastFor}
        onAddNote={handleAddNote}
        onDismiss={dismissToast}
      />
      <UpgradePrompt
        username={upgradeFor}
        onClose={() => setUpgradeFor(null)}
        onUpgrade={() => {
          setUpgradeFor(null);
          router.push({ pathname: "/love/membership", params: { from: "upgrade" } } as any);
        }}
      />
    </>
  );

  return { connect, connectWithNote, upgradePrompt };
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  noteSheet: { alignItems: "stretch" },
  noteHandle: { alignSelf: "center" },
  input: {
    minHeight: 90,
    maxHeight: 150,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingTop: 11,
    paddingBottom: 10,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlignVertical: "top",
  },
  counter: { alignSelf: "flex-end", fontSize: 12, fontFamily: "Inter_400Regular", marginTop: -6 },
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.45)" },
  sheet: { width: "100%", maxWidth: 560, alignSelf: "center", borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, paddingHorizontal: 22, paddingTop: 10, alignItems: "center", gap: 12 },
  handle: { width: 40, height: 4, borderRadius: 2, marginBottom: 8 },
  iconWrap: { width: 60, height: 60, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(212,160,23,0.16)" },
  title: { fontSize: 21, fontFamily: "Inter_700Bold", textAlign: "center" },
  badgeRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", justifyContent: "center", gap: 6 },
  text: { fontSize: 14, lineHeight: 21, fontFamily: "Inter_400Regular" },
  center: { textAlign: "center" },
  primary: { alignSelf: "stretch", minHeight: 52, borderRadius: 14, alignItems: "center", justifyContent: "center", marginTop: 8 },
  primaryText: { color: "#FFFFFF", fontSize: 16, fontFamily: "Inter_600SemiBold" },
  secondary: { minHeight: 44, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  secondaryText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  toastWrap: {
    position: "absolute",
    left: 14,
    right: 14,
    alignItems: "center",
    zIndex: 60,
  },
  toastCard: {
    width: "100%",
    maxWidth: 420,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 999,
    borderWidth: 1,
    paddingLeft: 10,
    paddingRight: 8,
    paddingVertical: 8,
    shadowColor: "#0F172A",
    shadowOpacity: 0.14,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  toastIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  toastText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  toastAction: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  toastActionText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
});
