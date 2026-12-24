import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import { chooseProfilePhoto, ProfilePhotoCrop } from "@/components/profile/ProfilePhotoCrop";
import { useNavigation, usePreventRemove, useRouter } from "expo-router";
import React, { type ComponentRef, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { EventisHeader } from "@/components/EventisHeader";
import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { FormField } from "@/components/OrganisationForm";
import { InlineError, SectionState } from "@/components/profile/ProfileSection";
import { useAuth, type User } from "@/context/AuthContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { useOrganiserAccess } from "@/hooks/useOrganiserAccess";
import { describeProfileError } from "@/services/profileService";
import {
  normalisePhone,
  PROFILE_LIMITS,
  samePhone,
  validateMaxLength,
  validatePhone,
  validateUsername,
} from "@/utils/profileValidation";

interface AccountValues {
  username: string;
  bio: string;
  location: string;
  phone: string;
  avatarUri?: string;
}

type FieldKey = keyof AccountValues;

function initialAccountValues(user: User): AccountValues {
  return {
    username: user.username,
    bio: user.bio ?? "",
    location: user.location ?? "",
    phone: user.phone ?? "",
    avatarUri: user.avatarUrl,
  };
}

/**
 * Personal Edit Profile screen.
 * Always edits the user's personal identity (photo, name, bio, location, phone).
 * Organisation details are edited separately in the Organiser workspace.
 */
export default function EditProfileScreen() {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const navigation = useNavigation();
  const { user, updateProfile } = useAuth();
  const { hasOrganiserAccess } = useOrganiserAccess();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [allowLeave, setAllowLeave] = useState(false);

  const [initial, setInitial] = useState<AccountValues | undefined>(() =>
    user ? initialAccountValues(user) : undefined,
  );
  const [values, setValues] = useState<AccountValues | undefined>(initial);
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [cropPhoto, setCropPhoto] = useState<Awaited<ReturnType<typeof chooseProfilePhoto>>>();
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);

  useEffect(() => {
    setAvatarLoadFailed(false);
  }, [values?.avatarUri]);

  useEffect(() => {
    if (user && !initial) {
      const next = initialAccountValues(user);
      setInitial(next);
      setValues(next);
    }
  }, [user, initial]);

  const errors = useMemo(() => {
    const e: Partial<Record<FieldKey, string>> = {};
    if (!values) return e;
    e.username = validateUsername(values.username);
    e.phone = validatePhone(values.phone, { required: !!user?.phone });
    e.bio = validateMaxLength(values.bio, PROFILE_LIMITS.bio);
    e.location = validateMaxLength(values.location, PROFILE_LIMITS.location);
    return e;
  }, [values, user?.phone]);

  const errorCount = Object.values(errors).filter(Boolean).length;
  const errorFor = (key: FieldKey) => (submitAttempted || touched[key] ? errors[key] : undefined);
  const isDirty = !!values && JSON.stringify(values) !== JSON.stringify(initial);

  usePreventRemove(isDirty && !saving && !allowLeave, (options) => {
    const repeat = "repeat" in options ? options.repeat : undefined;
    setPendingLeave(() =>
      typeof repeat === "function"
        ? () => repeat()
        : () => navigation.dispatch(options.data.action),
    );
  });

  if (!user) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <EventisHeader title="Edit Profile" align="center" onBack={() => router.back()} />
        <View style={styles.state}>
          <SectionState
            kind="empty"
            icon="person-outline"
            title="Sign in to edit your profile"
            message="Your profile details are saved to your account."
            actionLabel="Sign in"
            onAction={() => router.replace("/auth/login" as any)}
          />
        </View>
      </View>
    );
  }

  if (!values) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <EventisHeader title="Edit Profile" align="center" onBack={() => router.back()} />
        <View style={styles.state}>
          <SectionState kind="loading" message="Loading your profile…" />
        </View>
      </View>
    );
  }

  const setField = (key: FieldKey, value: string | undefined) => {
    setSaveError(null);
    setValues((v) => (v ? { ...v, [key]: value } : v));
  };
  const touch = (key: FieldKey) => setTouched((t) => ({ ...t, [key]: true }));

  const pickPhoto = async () => {
    setPhotoError(null);
    try {
      setCropPhoto(await chooseProfilePhoto());
    } catch {
      setPhotoError("We couldn't open your photos. Check photo permissions and try again.");
    }
  };

  const phoneChanged = !samePhone(values.phone, user.phone);
  const photoChanged = values.avatarUri !== initial?.avatarUri;

  const save = async () => {
    setSubmitAttempted(true);
    if (errorCount) {
      if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      scrollRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    if (!isDirty) {
      router.back();
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await updateProfile({
        username: values.username.trim(),
        phone: normalisePhone(values.phone),
        isPhoneVerified: true,
        bio: values.bio.trim() || undefined,
        location: values.location.trim() || undefined,
        ...(photoChanged ? { avatarUrl: values.avatarUri } : {}),
      });
      if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setAllowLeave(true);
      router.back();
    } catch (err) {
      if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setSaveError(describeProfileError(err, "We couldn't save your changes. Please try again."));
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    } finally {
      setSaving(false);
    }
  };

  const fieldProps = (key: Exclude<FieldKey, "avatarUri">) => ({
    value: values[key] ?? "",
    onChangeText: (text: string) => setField(key, text),
    onBlur: () => touch(key),
    error: errorFor(key),
    editable: !saving,
  });

  const hasOrg = Boolean(user.organisation || hasOrganiserAccess);
  const openOrganisationEdit = () => {
    if (user.organisation) {
      router.push("/business/edit-organisation" as any);
    } else {
      router.push("/business/organisation" as any);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: colors.background }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      automaticOffset={Platform.OS === "ios"}
    >
      {cropPhoto ? (
        <ProfilePhotoCrop
          photo={cropPhoto}
          onCancel={() => setCropPhoto(undefined)}
          onSave={(uri) => {
            setField("avatarUri", uri);
            setCropPhoto(undefined);
          }}
        />
      ) : null}

      <EventisHeader
        title="Edit Profile"
        align="center"
        onBack={() => router.back()}
        right={
          <Pressable
            onPress={save}
            disabled={saving}
            style={[styles.saveBtn, { backgroundColor: colors.primary, opacity: saving ? 0.8 : 1 }]}
            accessibilityRole="button"
            accessibilityState={{ busy: saving }}
          >
            {saving ? (
              <ActivityIndicator size="small" color={colors.primaryForeground} />
            ) : (
              <Text style={[styles.saveText, { color: colors.primaryForeground }]}>Save</Text>
            )}
          </Pressable>
        }
      />

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {saveError ? <Banner message={saveError} /> : null}
        {submitAttempted && errorCount ? (
          <Banner
            message={`Fix ${errorCount === 1 ? "the highlighted field" : `${errorCount} highlighted fields`} to save.`}
          />
        ) : null}

        <View style={styles.photoBlock}>
          <Pressable
            onPress={pickPhoto}
            disabled={saving}
            style={styles.avatarWrap}
            accessibilityRole="button"
            accessibilityLabel={values.avatarUri ? "Change profile photo" : "Add profile photo"}
          >
            <View style={[styles.avatar, { backgroundColor: colors.primary, borderColor: colors.border }]}>
              {values.avatarUri && !avatarLoadFailed ? (
                <Image
                  source={{ uri: values.avatarUri }}
                  style={styles.avatarImg}
                  resizeMode="cover"
                  onError={() => setAvatarLoadFailed(true)}
                />
              ) : (
                <Text style={[styles.avatarLetter, { color: colors.primaryForeground }]}>
                  {(values.username || "U").charAt(0).toUpperCase()}
                </Text>
              )}
            </View>
            <View style={[styles.cameraBadge, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Ionicons name="camera" size={14} color={colors.foreground} />
            </View>
          </Pressable>
          <View style={styles.photoActions}>
            <Pressable onPress={pickPhoto} disabled={saving} hitSlop={6} accessibilityRole="button">
              <Text style={[styles.link, { color: colors.primary }]}>
                {values.avatarUri ? "Change photo" : "Add photo"}
              </Text>
            </Pressable>
            {values.avatarUri ? (
              <Pressable
                onPress={() => setField("avatarUri", undefined)}
                disabled={saving}
                hitSlop={6}
                accessibilityRole="button"
              >
                <Text style={[styles.link, { color: colors.destructive }]}>Remove</Text>
              </Pressable>
            ) : null}
          </View>
          {photoChanged ? (
            <View style={[styles.photoNotice, { backgroundColor: `${colors.primary}14` }]} accessibilityLiveRegion="polite">
              <Ionicons name="information-circle" size={16} color={colors.primary} />
              <Text style={[styles.photoNoticeText, { color: colors.foreground }]}>
                {values.avatarUri ? "New photo selected." : "Photo will be removed."} Tap Save to apply.
              </Text>
            </View>
          ) : null}
          {photoError ? <InlineError message={photoError} /> : null}
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>PERSONAL</Text>
          <View style={styles.card}>
            <FormField
              label="Name"
              required
              icon="person-outline"
              placeholder="How you appear on Eventis"
              maxLength={PROFILE_LIMITS.username}
              autoCapitalize="words"
              {...fieldProps("username")}
            />
            <FormField
              label="Bio"
              placeholder="A line about you (optional)"
              multiline
              showCount
              maxLength={PROFILE_LIMITS.bio}
              {...fieldProps("bio")}
            />
            <FormField
              label="Location"
              icon="location-outline"
              placeholder="e.g. Kigali, Rwanda"
              maxLength={PROFILE_LIMITS.location}
              {...fieldProps("location")}
            />
            <FormField
              label="Phone number"
              icon="call-outline"
              placeholder="+250 788 123 456"
              keyboardType="phone-pad"
              maxLength={20}
              {...fieldProps("phone")}
            />
            <PhoneStatus
              verified={user.isPhoneVerified && !phoneChanged}
              changed={phoneChanged && !!values.phone.trim()}
            />
            <ReadOnlyRow
              icon="mail-outline"
              label="Sign-in email"
              value={user.email}
              hint="Contact support to change your sign-in email."
            />
          </View>
        </View>

        {hasOrg ? (
          <Pressable
            onPress={openOrganisationEdit}
            style={({ pressed }) => [styles.orgShortcut, { opacity: pressed ? 0.72 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel="Edit organisation details"
          >
            <View style={styles.orgShortcutCopy}>
              <Text style={styles.orgShortcutTitle}>Organisation</Text>
              <Text style={styles.orgShortcutSub} numberOfLines={1}>
                {user.organisation?.name
                  ? `Edit ${user.organisation.name} in your organiser workspace`
                  : "Manage your organisation in the organiser workspace"}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color="rgba(255, 255, 255, 0.36)" />
          </Pressable>
        ) : null}

        <Pressable
          onPress={save}
          disabled={saving}
          style={({ pressed }) => [
            styles.bottomSave,
            { backgroundColor: colors.primary, opacity: saving || pressed ? 0.85 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityState={{ busy: saving }}
        >
          {saving ? (
            <ActivityIndicator color={colors.primaryForeground} />
          ) : (
            <Text style={[styles.bottomSaveText, { color: colors.primaryForeground }]}>Save</Text>
          )}
        </Pressable>
      </ScrollView>

      <ChatConfirmDialog
        visible={!!pendingLeave}
        title="Discard changes?"
        description="You have unsaved changes to your profile."
        confirmLabel="Discard"
        destructive
        onConfirm={() => {
          const leave = pendingLeave;
          setPendingLeave(null);
          setAllowLeave(true);
          leave?.();
        }}
        onClose={() => setPendingLeave(null)}
      />
    </KeyboardAvoidingView>
  );
}

function Banner({ message }: { message: string }) {
  const colors = useColors();
  const color = colors.destructive;
  return (
    <View
      style={[styles.banner, { backgroundColor: `${color}14`, borderColor: `${color}55` }]}
      accessibilityLiveRegion="polite"
    >
      <Ionicons name="alert-circle" size={18} color={color} />
      <Text style={[styles.bannerText, { color: colors.foreground }]}>{message}</Text>
    </View>
  );
}

function PhoneStatus({ verified, changed }: { verified: boolean; changed: boolean }) {
  const colors = useColors();
  const color = verified ? colors.success : colors.warning;
  const text = changed
    ? "You'll need to verify this new number before chatting or booking paid events."
    : verified
      ? "Verified"
      : "Not verified. Verification is needed for chat and paid bookings.";
  return (
    <View style={styles.phoneStatus}>
      <Ionicons name={verified ? "checkmark-circle" : "alert-circle-outline"} size={15} color={color} />
      <Text style={[styles.phoneStatusText, { color }]}>{text}</Text>
    </View>
  );
}

function ReadOnlyRow({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  value: string;
  hint: string;
}) {
  const colors = useColors();
  return (
    <View style={styles.readOnly}>
      <Text style={[styles.readOnlyLabel, { color: colors.foreground }]}>{label}</Text>
      <View style={[styles.readOnlyValue, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
        <Ionicons name={icon} size={18} color={colors.mutedForeground} />
        <Text style={[styles.readOnlyText, { color: colors.mutedForeground }]} numberOfLines={1}>
          {value}
        </Text>
        <Ionicons name="lock-closed-outline" size={14} color={colors.mutedForeground} />
      </View>
      <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>{hint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  state: { padding: 16 },
  saveBtn: {
    paddingHorizontal: 18,
    minHeight: 38,
    borderRadius: 999,
    minWidth: 70,
    alignItems: "center",
    justifyContent: "center",
  },
  saveText: { color: "#141108", fontSize: 14, fontFamily: "Inter_700Bold" },
  content: { padding: 16, gap: 22 },
  banner: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 14, borderWidth: 1 },
  bannerText: { flex: 1, fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  photoBlock: { alignItems: "center", gap: 10 },
  avatarWrap: { position: "relative", width: 96, height: 96 },
  avatar: {
    width: 96,
    height: 96,
    borderRadius: 48,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarImg: { width: 96, height: 96, borderRadius: 48 },
  avatarLetter: { color: "#141108", fontSize: 38, fontFamily: "Inter_700Bold" },
  cameraBadge: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  photoActions: { flexDirection: "row", gap: 20 },
  photoNotice: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
  photoNoticeText: { flexShrink: 1, fontSize: 13, fontFamily: "Inter_500Medium" },
  link: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  section: { gap: 8 },
  sectionTitle: { fontSize: 12, letterSpacing: 0.8, fontFamily: "Inter_600SemiBold", paddingHorizontal: 4 },
  sectionHint: { fontSize: 12, lineHeight: 17, fontFamily: "Inter_400Regular", paddingHorizontal: 4 },
  card: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    gap: 14,
    backgroundColor: "#151519",
    borderColor: "rgba(255, 255, 255, 0.09)",
  },
  phoneStatus: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: -8 },
  phoneStatusText: { flex: 1, fontSize: 12, lineHeight: 17, fontFamily: "Inter_500Medium" },
  readOnly: { gap: 6 },
  readOnlyLabel: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  readOnlyValue: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    minHeight: 46,
  },
  readOnlyText: { flex: 1, fontSize: 15, fontFamily: "Inter_400Regular" },
  orgShortcut: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.1)",
  },
  orgShortcutCopy: { flex: 1, minWidth: 0, gap: 2 },
  orgShortcutTitle: { color: "#FFFFFF", fontSize: 14.5, fontFamily: "Inter_600SemiBold" },
  orgShortcutSub: { color: "rgba(255, 255, 255, 0.5)", fontSize: 12.5, fontFamily: "Inter_400Regular" },
  bottomSave: { minHeight: 52, borderRadius: 999, alignItems: "center", justifyContent: "center", marginTop: 4 },
  bottomSaveText: { color: "#141108", fontSize: 15, fontFamily: "Inter_700Bold" },
});
