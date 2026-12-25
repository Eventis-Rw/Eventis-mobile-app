import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { Redirect, useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as Haptics from "@/utils/haptics";

import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import {
  organisationFormValues,
  toOrganisationInput,
  validateOrganisation,
  type OrganisationFormValues,
} from "@/components/OrganisationForm";
import { useAuth } from "@/context/AuthContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { getOrganiserStep } from "@/hooks/useOrganiserAccess";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import {
  createOrganiserApplication,
  updateMyOrganiserApplication,
} from "@/services/organiserApplicationService";
import { describeError, USE_ORGANISER_API } from "@/services/organiserService";
import { ApiError } from "@/utils/apiClient";
import {
  fetchPlaceSuggestions,
  formatPlaceSuggestion,
  type PlaceSuggestion,
} from "@/services/placeSuggestions";

const LIMITS = { name: 80, description: 1000, activities: 140, location: 120 };

const EVENT_CATEGORIES = [
  "Music",
  "Nightlife",
  "Business",
  "Tech",
  "Art",
  "Food",
  "Sports",
  "Community",
  "Other",
];

const QUICK_CITIES = [
  "Kigali, Rwanda",
  "Musanze, Rwanda",
  "Rubavu, Rwanda",
  "Huye, Rwanda",
];

type HostType = "individual" | "organisation";

export default function OrganiserApplicationScreen() {
  const router = useRouter();
  const palette = useOrganiserPalette();
  const insets = useAppSafeAreaInsets();
  const { user, isLoading, refreshOrganiserSubscription } = useAuth();

  const draftStorageKey = `@eventis_organiser_app_draft_${user?.id ?? "guest"}`;
  const existingPending =
    user?.organiserApplication?.status === "PENDING_PAYMENT"
      ? user.organiserApplication
      : null;

  const parseActivities = (raw: string) => {
    if (!raw) return { cats: [] as string[], other: "" };
    const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
    const known = parts.filter((p) => EVENT_CATEGORIES.includes(p));
    const unknown = parts.filter((p) => !EVENT_CATEGORIES.includes(p));
    return {
      cats: unknown.length > 0 ? [...known, "Other"] : known,
      other: unknown.join(", "),
    };
  };

  const [values, setValues] = useState<OrganisationFormValues>(() =>
    existingPending
      ? organisationFormValues({
          name: existingPending.name,
          description: existingPending.description,
          activities: existingPending.activities,
          location: existingPending.location,
          website: existingPending.website ?? "",
        })
      : organisationFormValues(),
  );
  const [hostType, setHostType] = useState<HostType>(() =>
    existingPending?.posterKind === "BUSINESS" ? "organisation" : "individual",
  );
  const isIndividual = hostType === "individual";
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ manualPaymentId: string | null } | null>(null);
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const hydratedPendingIdRef = useRef<string | null>(existingPending?.id ?? null);

  const [selectedCategories, setSelectedCategories] = useState<string[]>(
    () => parseActivities(values.activities).cats,
  );
  const [otherCategory, setOtherCategory] = useState<string>(
    () => parseActivities(values.activities).other,
  );

  const [locationSuggestions, setLocationSuggestions] = useState<PlaceSuggestion[]>([]);
  const [searchingLocation, setSearchingLocation] = useState(false);
  const [showLocationDropdown, setShowLocationDropdown] = useState(false);
  const locationDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const locationAbortRef = useRef<AbortController | null>(null);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const errors = validateOrganisation(values);

  useEffect(() => {
    if (!existingPending || hydratedPendingIdRef.current === existingPending.id) return;
    hydratedPendingIdRef.current = existingPending.id;
    const nextValues = organisationFormValues({
      name: existingPending.name,
      description: existingPending.description,
      activities: existingPending.activities,
      location: existingPending.location,
      website: existingPending.website ?? "",
    });
    setValues(nextValues);
    setHostType(existingPending.posterKind === "BUSINESS" ? "organisation" : "individual");
    const parsed = parseActivities(nextValues.activities);
    setSelectedCategories(parsed.cats);
    setOtherCategory(parsed.other);
  }, [existingPending]);

  useEffect(() => {
    if (existingPending) return;
    let isMounted = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(draftStorageKey);
        if (!raw || !isMounted) return;
        const draft = JSON.parse(raw);
        if (draft && typeof draft === "object") {
          setValues((prev) => ({
            name: draft.name ?? prev.name,
            activities: draft.activities ?? prev.activities,
            description: draft.description ?? prev.description,
            location: draft.location ?? prev.location,
            website: draft.website ?? prev.website,
          }));
          if (draft.hostType === "individual" || draft.hostType === "organisation") {
            setHostType(draft.hostType);
          }
          if (Array.isArray(draft.selectedCategories)) {
            setSelectedCategories(draft.selectedCategories);
          }
          if (typeof draft.otherCategory === "string") {
            setOtherCategory(draft.otherCategory);
          }
        }
      } catch {
        // Non-blocking read
      }
    })();
    return () => {
      isMounted = false;
    };
  }, [draftStorageKey, existingPending]);

  useEffect(() => {
    if (created) return;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      const draft = {
        ...values,
        hostType,
        selectedCategories,
        otherCategory,
      };
      AsyncStorage.setItem(draftStorageKey, JSON.stringify(draft)).catch(() => {});
    }, 350);

    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [values, hostType, selectedCategories, otherCategory, created, draftStorageKey]);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/(tabs)" as any);
    }
  };

  const updateField = (key: keyof OrganisationFormValues, val: string) => {
    if (!created) {
      setValues((prev) => ({ ...prev, [key]: val }));
    }
  };

  const syncActivities = (cats: string[], customOther: string) => {
    const active = cats.filter((c) => c !== "Other");
    const result = [...active];
    if (cats.includes("Other") && customOther.trim()) {
      result.push(customOther.trim());
    }
    updateField("activities", result.join(", "));
  };

  const toggleCategory = (cat: string) => {
    if (Platform.OS !== "web") {
      Haptics.selectionAsync().catch(() => {});
    }
    setSelectedCategories((prev) => {
      const next = prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat];
      syncActivities(next, otherCategory);
      return next;
    });
  };

  const handleOtherCategoryChange = (text: string) => {
    setOtherCategory(text);
    syncActivities(selectedCategories, text);
  };

  const handleLocationChange = (text: string) => {
    updateField("location", text);
    if (locationDebounceRef.current) clearTimeout(locationDebounceRef.current);
    locationAbortRef.current?.abort();

    const query = text.trim();
    if (query.length < 2) {
      setLocationSuggestions([]);
      setSearchingLocation(false);
      return;
    }
    setSearchingLocation(true);
    locationDebounceRef.current = setTimeout(() => {
      const controller = new AbortController();
      locationAbortRef.current = controller;
      fetchPlaceSuggestions(query, controller.signal)
        .then((res) => {
          setLocationSuggestions(res);
          setShowLocationDropdown(res.length > 0);
        })
        .catch(() => {})
        .finally(() => setSearchingLocation(false));
    }, 300);
  };

  const selectLocation = (locStr: string) => {
    updateField("location", locStr);
    setLocationSuggestions([]);
    setShowLocationDropdown(false);
  };

  const submit = async () => {
    setSubmitted(true);
    if (Object.keys(errors).length) {
      if (Platform.OS !== "web") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      }
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { logoUri: _logo, ...baseInput } = toOrganisationInput(values);
      const posterKind = hostType === "organisation" ? "BUSINESS" : "INDIVIDUAL";
      const input = { ...baseInput, posterKind } as const;
      let application = created;

      if (existingPending) {
        const unchanged =
          input.name === existingPending.name &&
          input.description === existingPending.description &&
          input.activities === existingPending.activities &&
          input.location === existingPending.location &&
          (input.website ?? "") === (existingPending.website ?? "") &&
          input.posterKind === (existingPending.posterKind ?? "INDIVIDUAL");

        if (unchanged) {
          router.replace(
            (existingPending.manualPaymentId ? "/organiser/payments" : "/organiser/subscribe") as never,
          );
          return;
        }

        if (user?.isDemo || !USE_ORGANISER_API) {
          application = { manualPaymentId: existingPending.manualPaymentId };
        } else {
          try {
            application = await updateMyOrganiserApplication(input);
          } catch (apiErr) {
            if (apiErr instanceof ApiError && apiErr.status === 404) {
              throw new Error(
                "Saving edits after submission requires the latest server update. You can still continue to payment.",
              );
            }
            throw apiErr;
          }
        }
      } else if (!application) {
        try {
          application = await createOrganiserApplication(input);
        } catch (apiErr) {
          if (user?.isDemo || !USE_ORGANISER_API) {
            application = { manualPaymentId: null } as any;
          } else {
            throw apiErr;
          }
        }
      }
      setCreated(application);
      AsyncStorage.removeItem(draftStorageKey).catch(() => {});

      await refreshOrganiserSubscription();
      if (Platform.OS !== "web") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      router.replace(
        (application?.manualPaymentId ? "/organiser/payments" : "/organiser/subscribe") as never,
      );
    } catch (err) {
      if (Platform.OS !== "web") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      }
      setError(
        describeError(err, "Could not submit your application. Please check your details and try again."),
      );
    } finally {
      setBusy(false);
    }
  };

  if (isLoading) {
    return (
      <View style={[styles.root, styles.center, { backgroundColor: palette.canvas }]}>
        <ActivityIndicator color={palette.blue} size="large" accessibilityLabel="Loading application" />
      </View>
    );
  }

  const step = getOrganiserStep(user);
  if (step === "setup") return <Redirect href="/organiser/setup" />;
  if (step === "ready") return <Redirect href="/business/dashboard" />;

  return (
    <View style={[styles.root, { backgroundColor: palette.canvas }]}>
      {/* Minimal Header */}
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + 8,
            backgroundColor: palette.canvas,
            borderBottomColor: palette.line,
          },
        ]}
      >
        <View style={styles.headerRow}>
          <Pressable
            onPress={handleBack}
            style={({ pressed }) => [styles.backBtn, { opacity: pressed ? 0.72 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={10}
          >
            {Platform.OS !== "web" ? (
              <BlurView tint="dark" intensity={60} style={StyleSheet.absoluteFill} pointerEvents="none" />
            ) : null}
            <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
          </Pressable>

          <View style={styles.headerPillHost}>
            <View style={styles.headerTitlePill}>
              {Platform.OS !== "web" ? (
                <BlurView tint="dark" intensity={64} style={StyleSheet.absoluteFill} pointerEvents="none" />
              ) : null}
              <Text style={styles.headerTitle} numberOfLines={1}>
                {existingPending ? "Edit details" : "Become an organiser"}
              </Text>
            </View>
          </View>

          <View style={styles.headerSpacer} />
        </View>

        {/* Clean underline switcher: Individual vs Organisation */}
        <View style={styles.tabRow}>
          {(
            [
              { id: "individual", label: "Individual" },
              { id: "organisation", label: "Organisation" },
            ] as const
          ).map((tab) => {
            const active = hostType === tab.id;
            return (
              <Pressable
                key={tab.id}
                onPress={() => {
                  if (hostType === tab.id) return;
                  setHostType(tab.id);
                  if (Platform.OS !== "web") {
                    Haptics.selectionAsync().catch(() => {});
                  }
                }}
                style={styles.tabBtn}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Text
                  style={[
                    styles.tabText,
                    {
                      color: active ? palette.text : palette.muted,
                      fontFamily: active ? "Inter_700Bold" : "Inter_500Medium",
                    },
                  ]}
                >
                  {tab.label}
                </Text>
                <View
                  style={[
                    styles.tabIndicator,
                    { backgroundColor: active ? palette.blue : "transparent" },
                  ]}
                />
              </Pressable>
            );
          })}
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        automaticOffset={Platform.OS === "ios"}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 20) + 28 },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Name */}
          <View style={[styles.fieldBlock, { borderBottomColor: focusedField === "name" ? palette.blue : palette.line }]}>
            <Text style={[styles.label, { color: palette.muted }]}>
              {isIndividual ? "Host or stage name" : "Organisation name"}
            </Text>
            <TextInput
              value={values.name}
              onChangeText={(t) => updateField("name", t)}
              onFocus={() => setFocusedField("name")}
              onBlur={() => setFocusedField(null)}
              placeholder={isIndividual ? "Dj eventis" : "Kigali Jazz Collective"}
              placeholderTextColor={palette.placeholder}
              maxLength={LIMITS.name}
              style={[styles.titleInput, { color: palette.text }]}
              accessibilityLabel={isIndividual ? "Host or stage name" : "Organisation name"}
            />
            {submitted && errors.name ? (
              <Text style={[styles.fieldError, { color: palette.danger }]}>{errors.name}</Text>
            ) : null}
          </View>

          {/* Categories */}
          <View style={[styles.fieldBlock, { borderBottomColor: palette.line }]}>
            <Text style={[styles.label, { color: palette.muted }]}>Categories</Text>
            <View style={styles.chipWrap}>
              {EVENT_CATEGORIES.map((cat) => {
                const selected = selectedCategories.includes(cat);
                return (
                  <Pressable
                    key={cat}
                    onPress={() => toggleCategory(cat)}
                    style={({ pressed }) => [
                      styles.chip,
                      {
                        backgroundColor: selected ? palette.blue : palette.surface,
                        borderColor: selected ? palette.blue : palette.line,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        {
                          color: selected ? palette.onBlue : palette.text,
                          fontFamily: selected ? "Inter_700Bold" : "Inter_500Medium",
                        },
                      ]}
                    >
                      {cat}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {selectedCategories.includes("Other") ? (
              <TextInput
                value={otherCategory}
                onChangeText={handleOtherCategoryChange}
                onFocus={() => setFocusedField("otherCategory")}
                onBlur={() => setFocusedField(null)}
                placeholder="Type your category (e.g. Comedy)"
                placeholderTextColor={palette.placeholder}
                maxLength={60}
                style={[styles.lineInput, styles.otherInput, { color: palette.text, borderBottomColor: focusedField === "otherCategory" ? palette.blue : palette.line }]}
                accessibilityLabel="Other category"
              />
            ) : null}

            {submitted && (!values.activities.trim() || errors.activities) ? (
              <Text style={[styles.fieldError, { color: palette.danger }]}>
                {errors.activities || "Pick at least one category."}
              </Text>
            ) : null}
          </View>

          {/* Bio */}
          <View style={[styles.fieldBlock, { borderBottomColor: focusedField === "description" ? palette.blue : palette.line }]}>
            <Text style={[styles.label, { color: palette.muted }]}>Bio</Text>
            <TextInput
              value={values.description}
              onChangeText={(t) => updateField("description", t)}
              onFocus={() => setFocusedField("description")}
              onBlur={() => setFocusedField(null)}
              placeholder={
                isIndividual
                  ? "What you host and what guests can expect"
                  : "What your organisation does and hosts"
              }
              placeholderTextColor={palette.placeholder}
              multiline
              textAlignVertical="top"
              maxLength={LIMITS.description}
              style={[styles.bioInput, { color: palette.text }]}
              accessibilityLabel="Bio"
            />
            {submitted && errors.description ? (
              <Text style={[styles.fieldError, { color: palette.danger }]}>{errors.description}</Text>
            ) : null}
          </View>

          {/* City / Location */}
          <View style={[styles.fieldBlock, { borderBottomColor: focusedField === "location" ? palette.blue : palette.line }]}>
            <Text style={[styles.label, { color: palette.muted }]}>City</Text>
            <View style={styles.inputRow}>
              <TextInput
                value={values.location}
                onChangeText={handleLocationChange}
                onFocus={() => {
                  setFocusedField("location");
                  setShowLocationDropdown(true);
                }}
                onBlur={() => {
                  setFocusedField(null);
                  setTimeout(() => setShowLocationDropdown(false), 180);
                }}
                placeholder="Kigali, Rwanda"
                placeholderTextColor={palette.placeholder}
                maxLength={LIMITS.location}
                style={[styles.lineInput, styles.flex, { color: palette.text }]}
                accessibilityLabel="City"
              />
              {searchingLocation ? (
                <ActivityIndicator size="small" color={palette.blue} />
              ) : values.location ? (
                <Pressable onPress={() => updateField("location", "")} hitSlop={8}>
                  <Ionicons name="close-circle" size={17} color={palette.placeholder} />
                </Pressable>
              ) : null}
            </View>

            {focusedField === "location" && !values.location.trim() ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.quickCityRow}
                keyboardShouldPersistTaps="handled"
              >
                {QUICK_CITIES.map((city) => (
                  <Pressable
                    key={city}
                    onPress={() => selectLocation(city)}
                    style={({ pressed }) => [
                      styles.quickCityPill,
                      { backgroundColor: palette.surface, borderColor: palette.line, opacity: pressed ? 0.72 : 1 },
                    ]}
                  >
                    <Text style={[styles.quickCityText, { color: palette.text }]}>{city}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}

            {showLocationDropdown && locationSuggestions.length > 0 ? (
              <View style={[styles.suggestionsList, { backgroundColor: palette.surface, borderColor: palette.line }]}>
                {locationSuggestions.map((item, idx) => (
                  <Pressable
                    key={item.id}
                    onPress={() => selectLocation(formatPlaceSuggestion(item))}
                    style={({ pressed }) => [
                      styles.suggestionRow,
                      idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.line },
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <Text style={[styles.suggestionTitle, { color: palette.text }]} numberOfLines={1}>
                      {item.label}
                    </Text>
                    {item.secondaryLabel ? (
                      <Text style={[styles.suggestionSub, { color: palette.muted }]} numberOfLines={1}>
                        {item.secondaryLabel}
                      </Text>
                    ) : null}
                  </Pressable>
                ))}
              </View>
            ) : null}

            {submitted && errors.location ? (
              <Text style={[styles.fieldError, { color: palette.danger }]}>{errors.location}</Text>
            ) : null}
          </View>

          {/* Optional Link */}
          <View style={[styles.fieldBlock, { borderBottomColor: focusedField === "website" ? palette.blue : palette.line }]}>
            <Text style={[styles.label, { color: palette.muted }]}>Link (optional)</Text>
            <TextInput
              value={values.website}
              onChangeText={(t) => updateField("website", t)}
              onFocus={() => setFocusedField("website")}
              onBlur={() => setFocusedField(null)}
              placeholder={isIndividual ? "instagram.com/handle or website" : "yourwebsite.com"}
              placeholderTextColor={palette.placeholder}
              keyboardType="url"
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.lineInput, { color: palette.text }]}
              accessibilityLabel="Link"
            />
            {submitted && errors.website ? (
              <Text style={[styles.fieldError, { color: palette.danger }]}>{errors.website}</Text>
            ) : null}
          </View>

          {error ? (
            <View style={[styles.errorRow, { backgroundColor: `${palette.danger}14`, borderColor: `${palette.danger}44` }]}>
              <Ionicons name="alert-circle-outline" size={16} color={palette.danger} />
              <Text style={[styles.errorText, { color: palette.danger }]}>{error}</Text>
            </View>
          ) : null}

          <Pressable
            style={({ pressed }) => [
              styles.submitBtn,
              { backgroundColor: palette.blue, opacity: busy ? 0.78 : pressed ? 0.88 : 1 },
            ]}
            onPress={() => void submit()}
            disabled={busy}
            accessibilityRole="button"
          >
            {busy ? (
              <ActivityIndicator color={palette.onBlue} />
            ) : (
              <Text style={[styles.submitText, { color: palette.onBlue }]}>
                {created ? "Retry" : existingPending ? "Save" : "Continue"}
              </Text>
            )}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  header: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 10,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
    backgroundColor: Platform.OS === "ios" ? "rgba(18, 19, 28, 0.44)" : "rgba(18, 19, 28, 0.72)",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  headerPillHost: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
  },
  headerTitlePill: {
    maxWidth: "100%",
    height: 40,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.20)",
    backgroundColor: Platform.OS === "ios" ? "rgba(18, 19, 28, 0.44)" : "rgba(18, 19, 28, 0.72)",
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  headerTitle: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  headerSpacer: { width: 40, height: 40 },

  tabRow: {
    flexDirection: "row",
    paddingHorizontal: 20,
    gap: 24,
  },
  tabBtn: {
    paddingTop: 4,
    paddingBottom: 10,
    position: "relative",
  },
  tabText: {
    fontSize: 14.5,
  },
  tabIndicator: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 2,
    borderRadius: 1,
  },

  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 18,
    gap: 20,
  },
  fieldBlock: {
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  label: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  titleInput: {
    fontSize: 18,
    fontFamily: "Inter_600SemiBold",
    paddingVertical: 2,
  },
  lineInput: {
    fontSize: 15.5,
    fontFamily: "Inter_400Regular",
    paddingVertical: 2,
  },
  otherInput: {
    marginTop: 6,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bioInput: {
    fontSize: 15,
    lineHeight: 22,
    fontFamily: "Inter_400Regular",
    minHeight: 72,
    paddingTop: 0,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  chipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingTop: 2,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipText: {
    fontSize: 13,
  },
  quickCityRow: {
    gap: 8,
    paddingTop: 4,
  },
  quickCityPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  quickCityText: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  suggestionsList: {
    marginTop: 6,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  suggestionRow: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 2,
  },
  suggestionTitle: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  suggestionSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  fieldError: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_500Medium",
  },
  submitBtn: {
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  submitText: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
});
