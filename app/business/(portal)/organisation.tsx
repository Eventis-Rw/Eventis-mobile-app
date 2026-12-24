import { Ionicons, MaterialIcons } from "@expo/vector-icons";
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

  const subscriptionMeta = subscription?.renewsAt
    ? new Date(subscription.renewsAt).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
      })
    : `${subscription?.postsRemaining ?? 0} left`;

  const workspaceRows: {
    key: string;
    icon: IconName;
    title: string;
    value?: string;
    href: string;
  }[] = [
    {
      key: "subscription",
      icon: "layers-outline",
      title: "Subscription",
      value: subscriptionMeta,
      href: "/organiser/subscribe",
    },
    {
      key: "payments",
      icon: "receipt-outline",
      title: "Payments",
      href: "/organiser/payments",
    },
    {
      key: "scanner-staff",
      icon: "scan-outline",
      title: "Scanning staff",
      href: "/organiser/scanner-staff",
    },
    {
      key: "venue-designs",
      icon: "grid-outline",
      title: "Venue designs",
      href: "/business/venue-designs",
    },
  ];

  const cleanWebsite = org?.website
    ? org.website.replace(/^https?:\/\//i, "").replace(/\/$/, "")
    : null;

  const subtitleParts = [org?.activities?.trim(), org?.location?.trim()].filter(
    Boolean,
  );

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
                backgroundColor: `${palette.danger}14`,
                borderColor: `${palette.danger}38`,
              },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={16} color={palette.danger} />
            <Text style={[styles.errorBannerText, { color: palette.danger }]}>
              {actionError}
            </Text>
          </View>
        ) : null}

        {/* Open Profile Header — clean, no outer card box */}
        {org ? (
          <View style={styles.heroSection}>
            <View style={styles.heroTop}>
              <Pressable
                onPress={() => router.push("/business/edit-organisation" as any)}
                accessibilityRole="button"
                accessibilityLabel={
                  org.logoUrl ? "Change organisation logo" : "Add organisation logo"
                }
                style={({ pressed }) => [
                  styles.heroLogoWrap,
                  { opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <SafeAvatar
                  uri={org.logoUrl}
                  name={org.name}
                  size={68}
                  backgroundColor={palette.blue}
                  textColor={palette.onBlue}
                  fontSize={24}
                />
                <View
                  style={[
                    styles.heroLogoCamera,
                    { backgroundColor: palette.surface, borderColor: palette.canvas },
                  ]}
                >
                  <Ionicons name="camera" size={11} color={palette.text} />
                </View>
              </Pressable>

              <View style={styles.flex}>
                <View style={styles.orgNameRow}>
                  <Text numberOfLines={1} style={[styles.orgName, { color: palette.text }]}>
                    {org.name}
                  </Text>
                  <MaterialIcons name="verified" size={18} color={palette.blue} />
                </View>
                {subtitleParts.length > 0 ? (
                  <Text
                    numberOfLines={1}
                    style={[styles.orgMeta, { color: palette.muted }]}
                  >
                    {subtitleParts.join(" · ")}
                  </Text>
                ) : null}
                {org.website && cleanWebsite ? (
                  <Pressable
                    onPress={() => Linking.openURL(org.website!).catch(() => {})}
                    accessibilityRole="link"
                    style={({ pressed }) => [
                      styles.websiteLink,
                      { opacity: pressed ? 0.72 : 1 },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[styles.websiteText, { color: palette.blue }]}
                    >
                      {cleanWebsite}
                    </Text>
                    <Ionicons name="arrow-up-outline" size={12} color={palette.blue} style={{ transform: [{ rotate: "45deg" }] }} />
                  </Pressable>
                ) : null}
              </View>
            </View>

            {org.description ? (
              <Text numberOfLines={3} style={[styles.orgBio, { color: palette.muted }]}>
                {org.description}
              </Text>
            ) : null}

            {/* Single clean full-width Edit button (1 organisation per organiser account) */}
            <Pressable
              onPress={() => router.push("/business/edit-organisation" as any)}
              accessibilityRole="button"
              accessibilityLabel="Edit organisation profile"
              style={({ pressed }) => [
                styles.actionBtnBase,
                {
                  backgroundColor: palette.blue,
                  opacity: pressed ? 0.86 : 1,
                },
              ]}
            >
              <Text style={[styles.actionBtnText, { color: palette.onBlue }]}>
                Edit
              </Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.emptySection}>
            <Text style={[styles.emptyLine, { color: palette.muted }]}>
              {user?.businessName
                ? `Set up ${user.businessName} so guests recognize your events.`
                : "Set up your organisation profile."}
            </Text>
            <Pressable
              style={({ pressed }) => [
                styles.emptyBtn,
                { backgroundColor: palette.blue, opacity: pressed ? 0.86 : 1 },
              ]}
              onPress={() => router.push("/business/edit-organisation" as any)}
              accessibilityRole="button"
            >
              <Text style={[styles.actionBtnText, { color: palette.onBlue }]}>
                Setup
              </Text>
            </Pressable>
          </View>
        )}

        {/* Switch Organisation (only when managing more than 1 org) */}
        {organisations.length > 1 ? (
          <View style={[styles.section, { borderTopColor: palette.line }]}>
            <Text style={[styles.sectionLabel, { color: palette.muted }]}>
              Organisations
            </Text>

            <View>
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
                      styles.listRow,
                      idx > 0 && {
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderTopColor: palette.line,
                      },
                      pressed && !active && { opacity: 0.72 },
                    ]}
                  >
                    <SafeAvatar
                      uri={organisation.logoUrl}
                      name={organisation.name}
                      size={38}
                      backgroundColor={active ? palette.blue : palette.surfaceRaised}
                      textColor={active ? palette.onBlue : palette.text}
                      fontSize={15}
                    />

                    <View style={styles.flex}>
                      <Text
                        numberOfLines={1}
                        style={[styles.rowTitle, { color: palette.text }]}
                      >
                        {organisation.name}
                      </Text>
                      {organisation.location ? (
                        <Text
                          numberOfLines={1}
                          style={[styles.rowSub, { color: palette.muted }]}
                        >
                          {organisation.location}
                        </Text>
                      ) : null}
                    </View>

                    {switching ? (
                      <ActivityIndicator size="small" color={palette.blue} />
                    ) : active ? (
                      <Ionicons name="checkmark" size={20} color={palette.blue} />
                    ) : (
                      <Text style={[styles.switchLink, { color: palette.blue }]}>
                        Switch
                      </Text>
                    )}
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {/* Workspace Settings — clean open hairline list */}
        <View style={[styles.section, { borderTopColor: palette.line }]}>
          <Text style={[styles.sectionLabel, { color: palette.muted }]}>
            Workspace
          </Text>

          <View>
            {workspaceRows.map((item, idx) => (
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
                  styles.listRow,
                  idx > 0 && {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: palette.line,
                  },
                  pressed && { opacity: 0.68 },
                ]}
              >
                <Ionicons name={item.icon} size={20} color={palette.text} />
                <Text
                  numberOfLines={1}
                  style={[styles.rowTitle, styles.flex, { color: palette.text }]}
                >
                  {item.title}
                </Text>
                {item.value ? (
                  <Text style={[styles.rowValue, { color: palette.muted }]}>
                    {item.value}
                  </Text>
                ) : null}
                <Ionicons name="chevron-forward" size={16} color={palette.placeholder} />
              </Pressable>
            ))}
          </View>
        </View>

        {/* Account Owner Row */}
        {user ? (
          <View style={[styles.section, { borderTopColor: palette.line }]}>
            <Text style={[styles.sectionLabel, { color: palette.muted }]}>
              Account
            </Text>

            <Pressable
              onPress={() => router.push("/profile/edit" as any)}
              accessibilityRole="button"
              accessibilityLabel="Edit your personal profile"
              style={({ pressed }) => [
                styles.listRow,
                pressed && { opacity: 0.68 },
              ]}
            >
              <SafeAvatar
                uri={user.avatarUrl}
                name={user.username || "You"}
                size={38}
                backgroundColor={palette.surfaceRaised}
                textColor={palette.text}
                fontSize={15}
              />
              <View style={styles.flex}>
                <Text numberOfLines={1} style={[styles.rowTitle, { color: palette.text }]}>
                  {user.username || "Personal profile"}
                </Text>
                <Text numberOfLines={1} style={[styles.rowSub, { color: palette.muted }]}>
                  Personal profile
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={palette.placeholder} />
            </Pressable>
          </View>
        ) : null}

        {/* Quiet Destructive Action */}
        {org ? (
          <View style={[styles.section, { borderTopColor: palette.line }]}>
            <Pressable
              onPress={() => setConfirmDeleteOpen(true)}
              disabled={deleting}
              accessibilityRole="button"
              accessibilityLabel={`Delete ${org.name}`}
              style={({ pressed }) => [
                styles.deleteRow,
                { opacity: deleting ? 0.55 : pressed ? 0.68 : 1 },
              ]}
            >
              {deleting ? (
                <ActivityIndicator size="small" color={palette.danger} />
              ) : (
                <Ionicons name="trash-outline" size={18} color={palette.danger} />
              )}
              <Text style={[styles.deleteText, { color: palette.danger }]}>
                {deleting ? "Deleting…" : "Delete organisation"}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>

      <ChatConfirmDialog
        visible={confirmDeleteOpen}
        title={org ? `Delete ${org.name}?` : "Delete organisation?"}
        description={
          organisations.length > 1
            ? "This organisation will be permanently removed. Your other organisations and personal account will stay active."
            : "This organisation will be permanently removed. Your personal account, chats and saved events will stay active."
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
  content: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 120,
    gap: 22,
  },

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

  heroSection: {
    gap: 14,
  },
  heroTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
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
  orgNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  orgName: {
    fontSize: 20,
    lineHeight: 25,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  orgMeta: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  websiteLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    marginTop: 4,
    alignSelf: "flex-start",
  },
  websiteText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  orgBio: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
  },
  actionBtnBase: {
    width: "100%",
    height: 44,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  actionBtnText: {
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },

  emptySection: {
    alignItems: "center",
    paddingVertical: 20,
    gap: 14,
  },
  emptyLine: {
    fontSize: 14.5,
    lineHeight: 20,
    fontFamily: "Inter_500Medium",
    textAlign: "center",
  },
  emptyBtn: {
    height: 44,
    minWidth: 132,
    paddingHorizontal: 24,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },

  section: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 18,
    gap: 6,
  },
  sectionLabel: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
    marginBottom: 4,
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    paddingVertical: 14,
  },
  rowTitle: {
    fontSize: 15,
    fontFamily: "Inter_500Medium",
  },
  rowSub: {
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  rowValue: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  switchLink: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },

  deleteRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
  },
  deleteText: {
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
  },
});
