import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { BackHandler, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { EventisHeader } from "@/components/EventisHeader";
import { AccountActions } from "@/components/settings/AccountActions";
import { AccountSummary } from "@/components/settings/AccountSettings";
import { NotificationSettings } from "@/components/settings/NotificationSettings";
import { PrivacySecuritySettings } from "@/components/settings/PrivacySecuritySettings";
import { SettingsGroup, SettingsRow, SettingsToggleRow } from "@/components/settings/SettingsPrimitives";
import { APP_VERSION } from "@/components/settings/SupportSettings";
import { VerificationSettings } from "@/components/settings/VerificationSettings";
import { getAccountType, useAuth, type User } from "@/context/AuthContext";
import { useAccountCapabilities } from "@/hooks/useAccountCapabilities";
import { useDiscoveryPreferences } from "@/hooks/useDiscoveryPreferences";
import { useNotificationPreferences } from "@/hooks/useNotificationPreferences";
import { useOrganiserAccess } from "@/hooks/useOrganiserAccess";
import { updateDeviceNotificationPrefs } from "@/services/notificationEngine";
import { hapticTick, useHapticsEnabled } from "@/utils/haptics";
import { shareEventisAppLink } from "@/utils/inviteShare";

type SettingsSection = "root" | "notifications" | "privacy" | "organiser" | "support";

const SECTION_TITLES: Record<SettingsSection, string> = {
  root: "Settings",
  notifications: "Notifications",
  privacy: "Privacy & security",
  organiser: "Organiser",
  support: "Help & legal",
};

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

function summariseDiscovery(categories: string[], location?: string) {
  const parts = [
    categories.length
      ? categories.length <= 2
        ? categories.join(", ")
        : `${categories.slice(0, 2).join(", ")} +${categories.length - 2}`
      : undefined,
    location,
  ];
  return parts.filter(Boolean).join(" · ") || undefined;
}

export default function SettingsScreen() {
  const router = useRouter();
  const { user, isAuthenticated } = useAuth();
  const capabilities = useAccountCapabilities();
  const { hasOrganiserAccess, openOrganiserFlow } = useOrganiserAccess();
  const discovery = useDiscoveryPreferences();
  const notifications = useNotificationPreferences();
  const [hapticsEnabled, setHapticsEnabled] = useHapticsEnabled();
  const [section, setSection] = useState<SettingsSection>("root");

  const handleBack = () => {
    if (section !== "root") {
      setSection("root");
      return;
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/" as any);
    }
  };

  useEffect(() => {
    if (section === "root" || Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      setSection("root");
      return true;
    });
    return () => sub.remove();
  }, [section]);

  const showDiscovery = !!capabilities.settings.discoveryPreferences && discovery.enabled;
  const showNotifications = capabilities.settings.notifications && notifications.enabled;
  const showOrganiserHub =
    hasOrganiserAccess ||
    capabilities.isPublisher ||
    capabilities.settings.editBusinessProfile ||
    capabilities.settings.businessVerification;

  const notificationSummary = (() => {
    const prefs = notifications.preferences;
    if (!prefs) return undefined;
    const keys: (keyof typeof prefs)[] = [
      "eventUpdates",
      "eventRecommendations",
      "categoryUpdates",
      "promotional",
      ...(capabilities.settings.savedOrganiserNotifications ? (["savedOrganiserUpdates"] as const) : []),
    ];
    const enabledCount = keys.filter((k) => prefs[k]).length;
    if (enabledCount === 0) return "Off";
    if (enabledCount === keys.length) return "All on";
    return `${enabledCount} of ${keys.length} on`;
  })();

  const renderSupportSubpage = () => (
    <>
      <SettingsGroup title="Help">
        <SettingsRow
          icon="help-circle-outline"
          label="Help center"
          onPress={() => router.push("/help" as any)}
        />
        <SettingsRow
          icon="flag-outline"
          label="Report a problem"
          onPress={() => router.push("/report-problem" as any)}
        />
        <SettingsRow
          icon="information-circle-outline"
          label="About Eventis"
          sublabel={`Version ${APP_VERSION}`}
          onPress={() => router.push("/about" as any)}
        />
      </SettingsGroup>

      <SettingsGroup title="Legal & policies">
        <SettingsRow
          icon="reader-outline"
          label="Terms & Conditions"
          onPress={() => router.push("/legal/terms" as any)}
        />
        <SettingsRow
          icon="shield-outline"
          label="Privacy Policy"
          onPress={() => router.push("/legal/privacy" as any)}
        />
        <SettingsRow
          icon="people-outline"
          label="Community Guidelines"
          onPress={() => router.push("/legal/guidelines" as any)}
        />
        <SettingsRow
          icon="receipt-outline"
          label="Cancellation & Refund Policy"
          onPress={() => router.push("/legal/refunds" as any)}
        />
        <SettingsRow
          icon="ellipse-outline"
          label="Cookies Policy"
          onPress={() => router.push("/legal/cookies" as any)}
        />
        <SettingsRow
          icon="briefcase-outline"
          label="Organiser Agreement"
          onPress={() => router.push("/legal/organiser" as any)}
        />
      </SettingsGroup>
    </>
  );

  const renderBody = () => {
    if (section === "support") {
      return renderSupportSubpage();
    }

    if (!isAuthenticated || !user) {
      return (
        <>
          <View style={styles.guest}>
            <Ionicons name="person-circle-outline" size={40} color="rgba(255, 255, 255, 0.45)" />
            <Text style={styles.guestTitle}>Browsing as a guest</Text>
            <Text style={styles.guestText}>
              Sign in to manage your profile, alerts, and tickets.
            </Text>
            <Pressable
              onPress={() => router.push("/auth/login" as any)}
              style={({ pressed }) => [styles.signIn, { opacity: pressed ? 0.85 : 1 }]}
              accessibilityRole="button"
            >
              <Text style={styles.signInText}>Sign in</Text>
            </Pressable>
          </View>

          <SettingsGroup title="App">
            <SettingsToggleRow
              icon="phone-portrait-outline"
              label="Haptic feedback"
              sublabel="Vibration on taps and switches"
              value={hapticsEnabled}
              onChange={(next) => {
                setHapticsEnabled(next);
                void updateDeviceNotificationPrefs({ inAppHaptics: next });
                if (next) hapticTick();
              }}
            />
            <SettingsRow
              icon="help-circle-outline"
              label="Help & legal"
              onPress={() => setSection("support")}
            />
          </SettingsGroup>
        </>
      );
    }

    if (section === "notifications") {
      return <NotificationSettings capabilities={capabilities} />;
    }

    if (section === "privacy") {
      return (
        <>
          <PrivacySecuritySettings capabilities={capabilities} />
          <VerificationSettings
            user={user}
            capabilities={capabilities}
            businessStatus={capabilities.businessVerification}
          />
          <AccountActions />
        </>
      );
    }

    if (section === "organiser") {
      return (
        <>
          <SettingsGroup title="Workspace">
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
                sublabel={subscriptionSublabel(user.organiserSubscription)}
                onPress={() => router.push("/organiser/subscribe" as any)}
              />
            ) : null}
            {capabilities.settings.editBusinessProfile ? (
              <SettingsRow
                icon="business-outline"
                label="Organisation"
                onPress={() => router.push("/business/organisation" as any)}
              />
            ) : null}
            {capabilities.isPublisher ? (
              <SettingsRow
                icon="scan-outline"
                label="Door scanning staff"
                sublabel="Invite staff & assign gates"
                onPress={() => router.push("/organiser/scanner-staff" as any)}
              />
            ) : null}
          </SettingsGroup>

          {capabilities.settings.businessVerification ? (
            <VerificationSettings
              user={user}
              capabilities={capabilities}
              businessStatus={capabilities.businessVerification}
            />
          ) : null}
        </>
      );
    }

    // Compact, zero-clutter main Settings hub
    return (
      <>
        <AccountSummary user={user} accountType={getAccountType(user)} />

        <SettingsGroup title="Account">
          <SettingsRow
            icon="person-outline"
            label="Edit profile"
            onPress={() => router.push("/profile/edit" as any)}
          />
          {showOrganiserHub ? (
            <SettingsRow
              icon="briefcase-outline"
              label="Organiser tools"
              sublabel={
                hasOrganiserAccess
                  ? subscriptionSublabel(user.organiserSubscription)
                  : "Portal, team & verification"
              }
              onPress={() => setSection("organiser")}
            />
          ) : (
            <SettingsRow
              icon="megaphone-outline"
              iconColor="#F5B82E"
              label="Become an organiser"
              onPress={() => openOrganiserFlow()}
            />
          )}
          <SettingsRow
            icon="share-social-outline"
            label="Invite friends"
            onPress={() => void shareEventisAppLink()}
          />
        </SettingsGroup>

        <SettingsGroup title="Preferences & privacy">
          <SettingsToggleRow
            icon="phone-portrait-outline"
            label="Haptic feedback"
            sublabel="Vibration on taps and switches"
            value={hapticsEnabled}
            onChange={(next) => {
              setHapticsEnabled(next);
              void updateDeviceNotificationPrefs({ inAppHaptics: next });
              if (next) hapticTick();
            }}
          />
          {showNotifications ? (
            <SettingsRow
              icon="notifications-outline"
              label="Notifications"
              sublabel={notificationSummary}
              onPress={() => setSection("notifications")}
            />
          ) : null}
          {showDiscovery ? (
            <SettingsRow
              icon="compass-outline"
              label="Categories & location"
              sublabel={
                discovery.isLoading
                  ? "Loading…"
                  : summariseDiscovery(
                      discovery.preferences?.categories ?? [],
                      discovery.preferences?.location,
                    )
              }
              onPress={() => router.push("/preferences" as any)}
            />
          ) : null}
          <SettingsRow
            icon="shield-checkmark-outline"
            label="Privacy & security"
            sublabel={user.isPhoneVerified ? "Password, visibility & account" : "Verify phone, password & visibility"}
            badge={!user.isPhoneVerified ? { text: "Verify", tone: "primary" } : undefined}
            onPress={() => setSection("privacy")}
          />
        </SettingsGroup>

        <SettingsGroup>
          <SettingsRow
            icon="help-circle-outline"
            label="Help & legal"
            sublabel="Support, policies & about"
            onPress={() => setSection("support")}
          />
        </SettingsGroup>
      </>
    );
  };

  return (
    <View style={styles.root}>
      <EventisHeader
        title={SECTION_TITLES[section]}
        align="center"
        onBack={handleBack}
      />

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: Platform.OS === "web" ? 104 : 112 }]}
        showsVerticalScrollIndicator={false}
      >
        {renderBody()}
        {section === "root" ? (
          <Text style={styles.version}>Eventis v{APP_VERSION}</Text>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0A0A0D" },
  content: { paddingHorizontal: 16, paddingTop: 12, gap: 18 },
  guest: {
    alignItems: "center",
    paddingVertical: 22,
    paddingHorizontal: 20,
    gap: 8,
    borderRadius: 16,
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.07)",
  },
  guestTitle: { color: "#FFFFFF", fontSize: 16.5, fontFamily: "Inter_600SemiBold", textAlign: "center" },
  guestText: { color: "rgba(255, 255, 255, 0.52)", fontSize: 13.5, lineHeight: 19, fontFamily: "Inter_400Regular", textAlign: "center" },
  signIn: { marginTop: 8, paddingHorizontal: 28, minHeight: 44, justifyContent: "center", borderRadius: 12, backgroundColor: "#F5B82E" },
  signInText: { color: "#141108", fontSize: 14.5, fontFamily: "Inter_600SemiBold" },
  version: { color: "rgba(255, 255, 255, 0.34)", fontSize: 12, fontFamily: "Inter_400Regular", textAlign: "center", marginTop: 2 },
});
