import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";

import { GlassSurface } from "@/components/GlassSurface";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsPrimitives";
import { useAuth, type AccountType, type User } from "@/context/AuthContext";
import { useColors } from "@/hooks/useColors";
import { useOrganiserAccess } from "@/hooks/useOrganiserAccess";
import type { AccountCapabilities } from "@/utils/accountCapabilities";
import { buildEventisInviteMessage, shareEventisAppLink, shareViaWhatsApp } from "@/utils/inviteShare";

function subscriptionSublabel(subscription: User["organiserSubscription"]): string {
  if (!subscription) return "No active plan — subscribe to keep posting";
  if (subscription.renewsAt) {
    const renews = new Date(subscription.renewsAt).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    return `Active · renews ${renews}`;
  }
  const posts = subscription.postsRemaining ?? 0;
  return `Active · ${posts} ${posts === 1 ? "post" : "posts"} remaining`;
}

const ACCOUNT_LABEL: Record<AccountType, string> = {
  customer: "Customer account",
  individual: "Event poster account",
  business: "Business account",
};

/** Who's signed in; opens the profile. */
export function AccountSummary({ user, accountType }: { user: User; accountType: AccountType }) {
  const colors = useColors();
  const router = useRouter();
  const isBusiness = accountType === "business" && !!user.organisation;
  const name = isBusiness ? user.organisation!.name : user.username;
  const image = isBusiness ? user.organisation!.logoUrl || user.avatarUrl : user.avatarUrl;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [image]);

  return (
    <Pressable
      onPress={() => router.push("/(tabs)/profile" as any)}
      style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${ACCOUNT_LABEL[accountType]}. Open profile`}
    >
      <GlassSurface style={styles.summary}>
        <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
          {image && !imgFailed ? (
            <Image
              source={{ uri: image }}
              style={styles.avatarImg}
              resizeMode="cover"
              onError={() => setImgFailed(true)}
            />
          ) : (
            <Text style={[styles.avatarLetter, { color: colors.primaryForeground }]}>
              {(name.trim().charAt(0) || "E").toUpperCase()}
            </Text>
          )}
        </View>
        <View style={styles.summaryCopy}>
          <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
            {name}
          </Text>
          <Text style={[styles.meta, { color: colors.mutedForeground }]} numberOfLines={1}>
            {ACCOUNT_LABEL[accountType]} · {user.email}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
      </GlassSurface>
    </Pressable>
  );
}

/** Group 1: profile, business details and organiser access. */
export function AccountSettings({ capabilities }: { capabilities: AccountCapabilities }) {
  const router = useRouter();
  const { user } = useAuth();
  const { hasOrganiserAccess, openOrganiserFlow } = useOrganiserAccess();
  const isBusiness = capabilities.accountType === "business";

  return (
    <SettingsGroup title="Account">
      <SettingsRow
        icon="person-outline"
        label="Edit profile"
        sublabel={
          isBusiness
            ? "Logo, business details, contact and legal identity"
            : capabilities.isPublisher
              ? "Photo, bio, contact, categories and social links"
              : "Photo, name, bio and location"
        }
        onPress={() => router.push("/profile/edit" as any)}
      />
      {capabilities.settings.editBusinessProfile ? (
        <SettingsRow
          icon="business-outline"
          label="Organisation"
          sublabel="Switch or manage your organisations"
          onPress={() => router.push("/business/organisation" as any)}
        />
      ) : null}
      {hasOrganiserAccess ? (
        <SettingsRow
          icon="briefcase-outline"
          label="Organiser portal"
          sublabel="Your events and stories"
          onPress={() => openOrganiserFlow()}
        />
      ) : null}
      {hasOrganiserAccess ? (
        <SettingsRow
          icon="card-outline"
          label="Subscription"
          sublabel={subscriptionSublabel(user?.organiserSubscription)}
          onPress={() => router.push("/organiser/subscribe" as any)}
        />
      ) : !capabilities.isPublisher ? (
        <SettingsRow
          icon="megaphone-outline"
          label="Become an organiser"
          sublabel="Publish your own events on Eventis"
          onPress={() => openOrganiserFlow()}
        />
      ) : null}
      <SettingsRow
        icon="share-social-outline"
        label="Invite friends to Eventis"
        sublabel="Choose any app — WhatsApp, SMS, Instagram & more"
        onPress={() => void shareEventisAppLink()}
      />
      <SettingsRow
        icon="logo-whatsapp"
        label="Invite via WhatsApp"
        sublabel="Share Eventis directly on WhatsApp"
        onPress={() => void shareViaWhatsApp(buildEventisInviteMessage())}
      />
    </SettingsGroup>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: "row", alignItems: "center", gap: 14, padding: 14, borderRadius: 20 },
  avatar: { width: 52, height: 52, borderRadius: 26, flexShrink: 0, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  avatarImg: { width: 52, height: 52, borderRadius: 26 },
  avatarLetter: { color: "#141108", fontSize: 22, fontFamily: "Inter_700Bold" },
  summaryCopy: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 17, fontFamily: "Inter_700Bold" },
  meta: { fontSize: 13, fontFamily: "Inter_400Regular" },
});
