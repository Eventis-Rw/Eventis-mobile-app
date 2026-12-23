import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { OrganiserAtmosphere } from "@/components/OrganiserAtmosphere";
import { OrganiserPortalHeader } from "@/components/OrganiserPortalHeader";
import { useAuth } from "@/context/AuthContext";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

function SafeAvatar({
  uri,
  name,
  size,
  backgroundColor,
  textColor,
  fontSize,
}: {
  uri?: string | null;
  name: string;
  size: number;
  backgroundColor: string;
  textColor: string;
  fontSize: number;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  const showImage = Boolean(uri && !failed);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      {showImage ? (
        <Image
          source={{ uri: uri! }}
          style={{ width: size, height: size, borderRadius: size / 2 }}
          resizeMode="cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <Text style={{ color: textColor, fontSize, fontFamily: "Inter_700Bold" }}>
          {(name.trim().charAt(0) || "E").toUpperCase()}
        </Text>
      )}
    </View>
  );
}

export default function PortalOrganisationScreen() {
  const palette = useOrganiserPalette();
  const router = useRouter();
  const { user, switchOrganisation, deleteOrganisation } = useAuth();
  const org = user?.organisation;
  const organisations = user?.organisations?.length
    ? user.organisations
    : org
    ? [org]
    : [];
  const subscription = user?.organiserSubscription;

  const [deleting, setDeleting] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleSwitch = (orgId: string) => {
    setSwitchingId(orgId);
    setActionError(null);
    if (Platform.OS !== "web") {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    void switchOrganisation(orgId)
      .catch((error) => {
        setActionError(
          error instanceof Error ? error.message : "Couldn't switch organisation.",
        );
      })
      .finally(() => setSwitchingId(null));
  };

  const handleDeleteConfirmed = () => {
    if (!org) return;
    setConfirmDeleteOpen(false);
    setDeleting(true);
    setActionError(null);
    void deleteOrganisation(org.id)
      .then(() => {
        if (organisations.length === 1) {
          router.replace("/(tabs)/settings" as any);
        }
      })
      .catch((error) => {
        setActionError(
          error instanceof Error ? error.message : "Couldn't delete the organisation.",
        );
      })
      .finally(() => setDeleting(false));
  };

  const managementRows: {
    key: string;
    icon: IconName;
    tint: string;
    title: string;
    subtitle: string;
    href: string;
  }[] = [
    {
      key: "subscription",
      icon: "card-outline",
      tint: palette.positive,
      title: "Subscription & posts",
      subtitle: subscription?.renewsAt
        ? `Renews ${new Date(subscription.renewsAt).toLocaleDateString("en-GB", {
            day: "numeric",
            month: "short",
            year: "numeric",
          })}`
        : `${subscription?.postsRemaining ?? 0} ${
            (subscription?.postsRemaining ?? 0) === 1 ? "post" : "posts"
          } remaining`,
      href: "/organiser/subscribe",
    },
    {
      key: "payments",
      icon: "receipt-outline",
      tint: palette.accent,
      title: "Payments",
      subtitle: "Billing & payment status",
      href: "/organiser/payments",
    },
    {
      key: "verification",
      icon: "shield-checkmark-outline",
      tint: palette.warning,
      title: "Verification",
      subtitle: "Business verification status",
      href: "/business/verification",
    },
  ];

  const cleanWebsite = org?.website
    ? org.website.replace(/^https?:\/\//i, "").replace(/\/$/, "")
    : null;

  return (
    <View
      style={[styles.root, { backgroundColor: palette.canvas }]}
      testID="organiser-organisation-screen"
    >
      <OrganiserAtmosphere />
      <OrganiserPortalHeader title="Organisation" />

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {actionError ? (
          <View
            style={[
              styles.errorBanner,
              {
                backgroundColor: `${palette.danger}16`,
                borderColor: `${palette.danger}44`,
              },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={17} color={palette.danger} />
            <Text style={[styles.errorBannerText, { color: palette.danger }]}>
              {actionError}
            </Text>
          </View>
        ) : null}

        {/* Active Organisation Profile Card */}
        {org ? (
          <View
            style={[
              styles.profileCard,
              { backgroundColor: palette.surface, borderColor: palette.line },
            ]}
          >
            <View style={styles.profileTop}>
              <Pressable
                onPress={() => router.push("/business/edit-organisation" as any)}
                accessibilityRole="button"
                accessibilityLabel={org.logoUrl ? "Change organisation logo" : "Add organisation logo"}
                style={({ pressed }) => [styles.heroLogoWrap, { opacity: pressed ? 0.85 : 1 }]}
              >
                <SafeAvatar
                  uri={org.logoUrl}
                  name={org.name}
                  size={62}
                  backgroundColor={palette.blue}
                  textColor={palette.onBlue}
                  fontSize={23}
                />
                <View
                  style={[
                    styles.heroLogoCamera,
                    { backgroundColor: palette.blue, borderColor: palette.surface },
                  ]}
                >
                  <Ionicons name="camera" size={11} color={palette.onBlue} />
                </View>
              </Pressable>

              <View style={styles.flex}>
                <Text numberOfLines={1} style={[styles.orgName, { color: palette.text }]}>
                  {org.name}
                </Text>

                {org.activities ? (
                  <Text
                    numberOfLines={1}
                    style={[styles.orgActivities, { color: palette.muted }]}
                  >
                    {org.activities}
                  </Text>
                ) : null}
              </View>
            </View>

            {org.description ? (
              <Text numberOfLines={2} style={[styles.orgBio, { color: palette.text }]}>
                {org.description}
              </Text>
            ) : null}

            {/* Metadata pills */}
            <View style={styles.metaList}>
              {org.location ? (
                <View style={styles.metaRow}>
                  <Ionicons name="location-outline" size={15} color={palette.muted} />
                  <Text
                    numberOfLines={1}
                    style={[styles.metaText, { color: palette.muted }]}
                  >
                    {org.location}
                  </Text>
                </View>
              ) : null}

              {org.website && cleanWebsite ? (
                <Pressable
                  onPress={() => Linking.openURL(org.website!).catch(() => {})}
                  accessibilityRole="link"
                  style={({ pressed }) => [
                    styles.metaRow,
                    { opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <Ionicons name="globe-outline" size={15} color={palette.blue} />
                  <Text
                    numberOfLines={1}
                    style={[styles.metaLinkText, { color: palette.blue }]}
                  >
                    {cleanWebsite}
                  </Text>
                  <Ionicons name="open-outline" size={13} color={palette.blue} />
                </Pressable>
              ) : null}
            </View>

            <View style={styles.profileActions}>
              <Pressable
                onPress={() => router.push("/business/edit-organisation" as any)}
                accessibilityRole="button"
                accessibilityLabel="Edit organisation profile"
                style={({ pressed }) => [
                  styles.profileActionPrimary,
                  {
                    backgroundColor: palette.blue,
                    opacity: pressed ? 0.86 : 1,
                    transform: [{ scale: pressed ? 0.98 : 1 }],
                  },
                ]}
              >
                <Ionicons name="create-outline" size={15} color={palette.onBlue} />
                <Text style={[styles.profileActionPrimaryText, { color: palette.onBlue }]}>
                  Edit profile
                </Text>
              </Pressable>

              <Pressable
                onPress={() =>
                  router.push({
                    pathname: "/business/edit-organisation",
                    params: { mode: "create" },
                  } as any)
                }
                accessibilityRole="button"
                accessibilityLabel="Create another organisation"
                style={({ pressed }) => [
                  styles.profileActionSecondary,
                  {
                    backgroundColor: palette.surfaceRaised,
                    borderColor: palette.line,
                    opacity: pressed ? 0.8 : 1,
                    transform: [{ scale: pressed ? 0.98 : 1 }],
                  },
                ]}
              >
                <Ionicons name="add" size={17} color={palette.text} />
                <Text style={[styles.profileActionSecondaryText, { color: palette.text }]}>
                  New org
                </Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: palette.surface, borderColor: palette.line },
            ]}
          >
            <View style={[styles.emptyIconWrap, { backgroundColor: palette.blueSoft }]}>
              <Ionicons name="business-outline" size={26} color={palette.blue} />
            </View>
            <Text style={[styles.emptyTitle, { color: palette.text }]}>
              {user?.businessName
                ? `Complete ${user.businessName}'s profile`
                : "Complete your organisation profile"}
            </Text>
            <Text style={[styles.emptyBody, { color: palette.muted }]}>
              Add a bio, location and logo so attendees know who&apos;s hosting your events.
            </Text>
            <Pressable
              style={({ pressed }) => [
                styles.emptyBtn,
                { backgroundColor: palette.blue, opacity: pressed ? 0.86 : 1 },
              ]}
              onPress={() => router.push("/business/edit-organisation" as any)}
              accessibilityRole="button"
            >
              <Text style={[styles.emptyBtnText, { color: palette.onBlue }]}>
                Add details
              </Text>
            </Pressable>
          </View>
        )}

        {/* Account Owner / Personal Profile Card */}
        {user ? (
          <View
            style={[
              styles.ownerCard,
              { backgroundColor: palette.surface, borderColor: palette.line },
            ]}
          >
            <Pressable
              onPress={() => router.push("/profile/edit" as any)}
              accessibilityRole="button"
              accessibilityLabel="Edit your personal profile photo"
              style={({ pressed }) => [styles.ownerRow, { opacity: pressed ? 0.85 : 1 }]}
            >
              <View style={styles.ownerAvatarWrap}>
                <SafeAvatar
                  uri={user.avatarUrl}
                  name={user.username || "You"}
                  size={46}
                  backgroundColor={palette.surfaceRaised}
                  textColor={palette.text}
                  fontSize={17}
                />
                <View
                  style={[
                    styles.ownerCameraDot,
                    { backgroundColor: palette.blue, borderColor: palette.surface },
                  ]}
                >
                  <Ionicons name="camera" size={9} color={palette.onBlue} />
                </View>
              </View>

              <View style={styles.flex}>
                <Text numberOfLines={1} style={[styles.rowTitle, { color: palette.text }]}>
                  {user.username || "Account owner"}
                </Text>
                <Text numberOfLines={1} style={[styles.rowSub, { color: palette.muted }]}>
                  {user.avatarUrl ? "Organisation owner · Personal photo" : "Organisation owner · Add your photo"}
                </Text>
              </View>

              <View
                style={[
                  styles.switchPill,
                  { backgroundColor: palette.blueSoft },
                ]}
              >
                <Text style={[styles.switchPillText, { color: palette.blue }]}>
                  {user.avatarUrl ? "Edit" : "Add photo"}
                </Text>
              </View>
            </Pressable>
          </View>
        ) : null}

        {/* Switch Organisation Section (when user has multiple orgs) */}
        {organisations.length > 1 ? (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: palette.text }]}>
                Your organisations
              </Text>
              <Text style={[styles.sectionCount, { color: palette.muted }]}>
                {organisations.length} total
              </Text>
            </View>

            <View
              style={[
                styles.groupCard,
                { backgroundColor: palette.surface, borderColor: palette.line },
              ]}
            >
              {organisations.map((organisation, idx) => {
                const active = organisation.id === org?.id;
                const switching = switchingId === organisation.id;
                return (
                  <Pressable
                    key={organisation.id}
                    disabled={active || switchingId !== null}
                    onPress={() => handleSwitch(organisation.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active, busy: switching }}
                    style={({ pressed }) => [
                      styles.orgRow,
                      idx > 0 && {
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderTopColor: palette.line,
                      },
                      pressed && !active && { backgroundColor: palette.surfaceRaised },
                    ]}
                  >
                    <SafeAvatar
                      uri={organisation.logoUrl}
                      name={organisation.name}
                      size={42}
                      backgroundColor={active ? palette.blue : palette.surfaceRaised}
                      textColor={active ? palette.onBlue : palette.text}
                      fontSize={16}
                    />

                    <View style={styles.flex}>
                      <Text
                        numberOfLines={1}
                        style={[styles.rowTitle, { color: palette.text }]}
                      >
                        {organisation.name}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[styles.rowSub, { color: palette.muted }]}
                      >
                        {active
                          ? "Currently managing"
                          : organisation.location || "Tap to switch"}
                      </Text>
                    </View>

                    {switching ? (
                      <ActivityIndicator size="small" color={palette.blue} />
                    ) : active ? (
                      <Ionicons name="checkmark-circle" size={20} color={palette.blue} />
                    ) : (
                      <View
                        style={[
                          styles.switchPill,
                          { backgroundColor: palette.surfaceRaised },
                        ]}
                      >
                        <Text style={[styles.switchPillText, { color: palette.text }]}>
                          Switch
                        </Text>
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {/* Clean Grouped Management Settings */}
        <View style={styles.sectionBlock}>
          <Text style={[styles.sectionTitle, { color: palette.text }]}>Manage</Text>

          <View
            style={[
              styles.groupCard,
              { backgroundColor: palette.surface, borderColor: palette.line },
            ]}
          >
            {managementRows.map((item, idx) => (
              <Pressable
                key={item.key}
                onPress={() => {
                  if (Platform.OS !== "web") {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  }
                  router.push(item.href as any);
                }}
                accessibilityRole="button"
                accessibilityLabel={item.title}
                style={({ pressed }) => [
                  styles.settingRow,
                  idx > 0 && {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: palette.line,
                  },
                  pressed && { backgroundColor: palette.surfaceRaised },
                ]}
              >
                <Ionicons name={item.icon} size={20} color={item.tint} />
                <View style={styles.flex}>
                  <Text
                    numberOfLines={1}
                    style={[styles.rowTitle, { color: palette.text }]}
                  >
                    {item.title}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[styles.rowSub, { color: palette.muted }]}
                  >
                    {item.subtitle}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={palette.muted} />
              </Pressable>
            ))}
          </View>
        </View>

        {/* Minimal Delete Action */}
        {org ? (
          <Pressable
            onPress={() => setConfirmDeleteOpen(true)}
            disabled={deleting}
            accessibilityRole="button"
            accessibilityLabel={`Delete ${org.name}`}
            style={({ pressed }) => [
              styles.deletePill,
              {
                backgroundColor: `${palette.danger}12`,
                borderColor: `${palette.danger}38`,
                opacity: deleting ? 0.6 : pressed ? 0.8 : 1,
              },
            ]}
          >
            {deleting ? (
              <ActivityIndicator size="small" color={palette.danger} />
            ) : (
              <Ionicons name="trash-outline" size={16} color={palette.danger} />
            )}
            <Text style={[styles.deletePillText, { color: palette.danger }]}>
              {deleting ? "Deleting…" : `Delete ${org.name}`}
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <ChatConfirmDialog
        visible={confirmDeleteOpen}
        title={org ? `Delete ${org.name}?` : "Delete organisation?"}
        description={
          organisations.length > 1
            ? "This organisation will be permanently removed. Your other organisations and personal Eventis account will remain available."
            : "This organisation will be permanently removed. Your personal Eventis account, chats and saved events will remain available."
        }
        confirmLabel="Delete"
        destructive
        onConfirm={handleDeleteConfirmed}
        onClose={() => setConfirmDeleteOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  content: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 118, gap: 16 },

  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_500Medium",
  },

  profileCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    gap: 13,
  },
  profileTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
  },
  heroLogoWrap: {
    position: "relative",
  },
  heroLogoCamera: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  ownerCard: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: "hidden",
  },
  ownerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 15,
    paddingVertical: 13,
  },
  ownerAvatarWrap: {
    position: "relative",
  },
  ownerCameraDot: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  heroLogo: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  logoImg: {
    width: "100%",
    height: "100%",
    borderRadius: 999,
  },
  heroLetter: {
    color: "#141108",
    fontSize: 23,
    fontFamily: "Inter_700Bold",
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  orgName: {
    fontSize: 18,
    lineHeight: 23,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.25,
    flexShrink: 1,
  },
  activePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  activePillText: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  orgActivities: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
    marginTop: 2,
  },
  orgBio: {
    fontSize: 13.5,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
  },
  metaList: {
    gap: 7,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  metaText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  metaLinkText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
  },
  profileActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 2,
  },
  profileActionPrimary: {
    flex: 1,
    height: 40,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  profileActionPrimaryText: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  profileActionSecondary: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  profileActionSecondaryText: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },

  emptyCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 24,
    alignItems: "center",
    gap: 8,
  },
  emptyIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  emptyBody: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    maxWidth: 260,
  },
  emptyBtn: {
    marginTop: 6,
    height: 40,
    paddingHorizontal: 20,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyBtnText: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },

  sectionBlock: {
    gap: 8,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
    paddingHorizontal: 2,
  },
  sectionCount: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },

  groupCard: {
    borderRadius: 22,
    borderWidth: 1,
    overflow: "hidden",
  },
  orgRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 15,
    paddingVertical: 12,
  },
  rowLogo: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  rowLetter: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  rowTitle: {
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
  },
  rowSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  switchPill: {
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  switchPillText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },

  settingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },

  dangerCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  dangerHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  dangerTitle: {
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  dangerSub: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_400Regular",
  },
  deletePill: {
    marginTop: 2,
    height: 42,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  deletePillText: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
});
