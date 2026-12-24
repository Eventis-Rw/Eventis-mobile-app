import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import * as Haptics from "@/utils/haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { type ComponentRef, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";

import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import {
  OrganisationFields,
  organisationFormValues,
  toOrganisationInput,
  validateOrganisation,
  type OrganisationFormValues,
} from "@/components/OrganisationForm";
import { OrganiserAtmosphere } from "@/components/OrganiserAtmosphere";
import { PortalScreenHeader } from "@/components/PortalScreenHeader";
import { useAuth } from "@/context/AuthContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import { describeError, USE_ORGANISER_API } from "@/services/organiserService";

const SHOW_DEMO_CONTROLS = __DEV__ && !USE_ORGANISER_API;

function serializeOrg(values: OrganisationFormValues, logoUri?: string) {
  return JSON.stringify({
    name: values.name.trim(),
    description: values.description.trim(),
    activities: values.activities.trim(),
    location: values.location.trim(),
    website: values.website.trim(),
    logoUri: logoUri ?? "",
  });
}

export default function EditOrganisationScreen() {
  const palette = useOrganiserPalette();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const creating = mode === "create";
  const { user, setupOrganisation, updateOrganisation } = useAuth();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const org = creating ? undefined : user?.organisation;

  const initialValues = useMemo(
    () =>
      organisationFormValues(
        creating ? {} : org ?? { name: user?.businessName, website: user?.businessWebsite },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const initialLogo = org?.logoUrl;
  const initialSnapshot = useMemo(
    () => serializeOrg(initialValues, initialLogo),
    [initialValues, initialLogo],
  );

  const [values, setValues] = useState<OrganisationFormValues>(initialValues);
  const [logoUri, setLogoUri] = useState<string | undefined>(initialLogo);
  const [touched, setTouched] = useState<Partial<Record<keyof OrganisationFormValues, boolean>>>(
    {},
  );
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [demoFail, setDemoFail] = useState(false);

  const errors = validateOrganisation(values);
  const errorCount = submitAttempted ? Object.keys(errors).length : 0;
  const hasChanges = creating || serializeOrg(values, logoUri) !== initialSnapshot;
  const canSave = !saving && (creating || hasChanges || Boolean(saveError));

  const save = async () => {
    setSubmitAttempted(true);
    if (Object.keys(errors).length) {
      if (Platform.OS !== "web") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      }
      scrollRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const input = toOrganisationInput(values, logoUri);
      if (creating) await setupOrganisation(input, demoFail);
      else await updateOrganisation(input, demoFail);
      if (Platform.OS !== "web") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
      router.back();
    } catch (error) {
      if (Platform.OS !== "web") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
      setSaveError(describeError(error, "We couldn't save your changes. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  const footerBg = palette.dark ? "rgba(10, 12, 16, 0.86)" : "rgba(255, 255, 255, 0.92)";

  const statusPill = !creating ? (
    <View
      style={[
        styles.statusPill,
        {
          backgroundColor: palette.dark
            ? "rgba(255,255,255,0.08)"
            : "rgba(15,23,42,0.06)",
          borderColor: palette.line,
        },
      ]}
    >
      <View
        style={[
          styles.statusDot,
          { backgroundColor: hasChanges ? palette.warning : palette.positive },
        ]}
      />
      <Text style={[styles.statusText, { color: palette.text }]}>
        {hasChanges ? "Unsaved" : "Saved"}
      </Text>
    </View>
  ) : undefined;

  return (
    <View style={[styles.root, { backgroundColor: palette.canvas }]}>
      <OrganiserAtmosphere />
      <PortalScreenHeader
        title={creating ? "New organisation" : "Edit organisation"}
        subtitle={!creating && org?.name ? org.name : undefined}
        disabled={saving}
        rightSlot={statusPill}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        automaticOffset={Platform.OS === "ios"}
      >
        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {errorCount > 0 ? (
            <View
              style={[
                styles.banner,
                {
                  backgroundColor: `${palette.danger}16`,
                  borderColor: `${palette.danger}44`,
                },
              ]}
            >
              <Ionicons name="alert-circle-outline" size={18} color={palette.danger} />
              <Text style={[styles.bannerText, { color: palette.text }]}>
                {errorCount === 1 ? "1 field needs" : `${errorCount} fields need`} your attention.
              </Text>
            </View>
          ) : null}

          <OrganisationFields
            values={values}
            onChange={(key, text) => {
              setValues((v) => ({ ...v, [key]: text }));
              if (saveError) setSaveError(null);
            }}
            onBlur={(key) => setTouched((t) => ({ ...t, [key]: true }))}
            errorFor={(key) => (touched[key] || submitAttempted ? errors[key] : undefined)}
            logoUri={logoUri}
            onLogoChange={(uri) => {
              setLogoUri(uri);
              if (saveError) setSaveError(null);
            }}
          />

          {SHOW_DEMO_CONTROLS ? (
            <View style={[styles.demoBox, { borderColor: palette.line }]}>
              <Text style={[styles.hint, styles.flex, { color: palette.muted }]}>
                Demo mode · simulate a save failure
              </Text>
              <Switch
                value={demoFail}
                onValueChange={setDemoFail}
                trackColor={{ true: palette.blue, false: palette.line }}
                thumbColor="#FFFFFF"
              />
            </View>
          ) : null}
        </ScrollView>

        {/* Sticky Frosted Bottom Save Bar */}
        <View
          style={[
            styles.stickyFooter,
            {
              borderTopColor: palette.line,
              backgroundColor: Platform.OS === "ios" ? "transparent" : palette.canvas,
            },
          ]}
        >
          {Platform.OS === "ios" ? (
            <BlurView
              intensity={palette.dark ? 55 : 75}
              tint={palette.dark ? "dark" : "light"}
              style={StyleSheet.absoluteFill}
            />
          ) : null}

          <View
            style={[
              styles.stickyFooterInner,
              {
                paddingBottom: Math.max(insets.bottom, 14),
                backgroundColor: Platform.OS === "ios" ? footerBg : "transparent",
              },
            ]}
          >
            {saveError ? (
              <View
                style={[
                  styles.banner,
                  {
                    backgroundColor: `${palette.danger}16`,
                    borderColor: `${palette.danger}44`,
                  },
                ]}
              >
                <Ionicons name="cloud-offline-outline" size={17} color={palette.danger} />
                <Text style={[styles.bannerText, { color: palette.text }]}>{saveError}</Text>
              </View>
            ) : null}

            <Pressable
              onPress={save}
              disabled={!canSave}
              accessibilityRole="button"
              accessibilityState={{ busy: saving, disabled: !canSave }}
              style={({ pressed }) => [
                styles.primaryBtn,
                {
                  backgroundColor: canSave ? palette.blue : palette.surfaceRaised,
                  borderColor: canSave ? palette.blue : palette.line,
                  borderWidth: canSave ? 0 : StyleSheet.hairlineWidth,
                  opacity: saving ? 0.8 : pressed && canSave ? 0.88 : 1,
                  transform: [{ scale: pressed && canSave ? 0.985 : 1 }],
                },
              ]}
            >
              {saving ? (
                <ActivityIndicator size="small" color={palette.onBlue} />
              ) : (
                <Ionicons
                  name={saveError ? "refresh" : "checkmark-circle"}
                  size={18}
                  color={canSave ? palette.onBlue : palette.muted}
                />
              )}
              <Text
                style={[
                  styles.primaryBtnText,
                  { color: canSave ? palette.onBlue : palette.muted },
                ]}
              >
                {saving
                  ? "Saving…"
                  : saveError
                  ? "Try again"
                  : creating
                  ? "Create organisation"
                  : hasChanges
                  ? "Save changes"
                  : "No unsaved changes"}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  content: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 24, gap: 14 },

  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusText: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },

  hint: { fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 18 },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  bannerText: { flex: 1, fontSize: 12.5, fontFamily: "Inter_500Medium", lineHeight: 18 },
  demoBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 16,
    padding: 12,
  },

  stickyFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  stickyFooterInner: {
    paddingHorizontal: 18,
    paddingTop: 12,
    gap: 10,
  },
  primaryBtn: {
    height: 50,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryBtnText: {
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
  },
});
