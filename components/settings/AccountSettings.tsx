import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";

import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsPrimitives";
import { useAuth, type AccountType, type User } from "@/context/AuthContext";
import { useOrganiserAccess } from "@/hooks/useOrganiserAccess";
import type { AccountCapabilities } from "@/utils/accountCapabilities";
import { shareEventisAppLink } from "@/utils/inviteShare";

function subscriptionSublabel(subscription: User["organiserSubscription"]): string {
  if (!subscription) return "No active plan";
  if (subscription.renewsAt) {
    const renews = new Date(subscription.renewsAt).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    return `Active · renews ${renews}`;
  }
  const posts = subscription.postsRemaining ?? 0;
  return `Active · ${posts} ${posts === 1 ? "post" : "posts"} left`;
}

const ACCOUNT_LABEL: Record<AccountType, string> = {
  customer: "Personal",
  individual: "Organiser",
  business: "Business",
};

/** Signed-in identity row; opens profile. */
export function AccountSummary({ user, accountType }: { user: User; accountType: AccountType }) {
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
      style={({ pressed }) => [styles.summary, pressed && styles.summaryPressed]}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${ACCOUNT_LABEL[accountType]}. Open profile`}
    >
      <View style={styles.avatar}>
        {image && !imgFailed ? (
          <Image
            source={{ uri: image }}
            style={styles.avatarImg}
            resizeMode="cover"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <Text style={styles.avatarLetter}>
            {(name.trim().charAt(0) || "E").toUpperCase()}
          </Text>
        )}
      </View>
      <View style={styles.summaryCopy}>
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {user.email || ACCOUNT_LABEL[accountType]}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color="rgba(255, 255, 255, 0.3)" />
    </Pressable>
  );
}

/** Group 1: profile, business details and organiser access. */
export function AccountSettings({ capabilities }: { capabilities: AccountCapabilities }) {
  const router = useRouter();
  const { user } = useAuth();
  const { hasOrganiserAccess, openOrganiserFlow } = useOrganiserAccess();

  return (
    <SettingsGroup title="Account">
      <SettingsRow
        icon="person-outline"
        label="Edit profile"
        onPress={() => router.push("/profile/edit" as any)}
      />
      {capabilities.settings.editBusinessProfile ? (
        <SettingsRow
          icon="business-outline"
          label="Organisation"
          onPress={() => router.push("/business/organisation" as any)}
        />
      ) : null}
      {hasOrganiserAccess ? (
        <SettingsRow
          icon="briefcase-outline"
          label="Organiser portal"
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
          iconColor="#F5B82E"
          label="Become an organiser"
          sublabel="Host and publish events on Eventis"
          onPress={() => openOrganiserFlow()}
        />
      ) : null}
      <SettingsRow
        icon="share-social-outline"
        label="Invite friends"
        onPress={() => void shareEventisAppLink()}
      />
    </SettingsGroup>
  );
}

const styles = StyleSheet.create({
  summary: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 16,
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.07)",
  },
  summaryPressed: {
    backgroundColor: "#1B1B21",
  },
  avatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: "#23232B",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarImg: { width: 50, height: 50, borderRadius: 25 },
  avatarLetter: { color: "#FFFFFF", fontSize: 20, fontFamily: "Inter_700Bold" },
  summaryCopy: { flex: 1, minWidth: 0, gap: 2 },
  name: { color: "#FFFFFF", fontSize: 16.5, fontFamily: "Inter_600SemiBold", letterSpacing: -0.2 },
  meta: { color: "rgba(255, 255, 255, 0.48)", fontSize: 13, fontFamily: "Inter_400Regular" },
});
