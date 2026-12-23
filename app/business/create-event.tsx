import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import * as Haptics from "@/utils/haptics";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";

import { EventScheduleFields } from "@/components/EventScheduleFields";
import { LocationAutocompleteInput } from "@/components/LocationAutocompleteInput";
import {
  editableToTiers,
  TicketTierBuilder,
  tiersToEditable,
  type EditableTier,
} from "@/components/ticketing/TicketTierBuilder";
import {
  defaultFreeTier,
  defaultPaidTiers,
  getEventTicketingConfig,
  saveEventTicketingConfig,
  type TicketingMode,
} from "@/services/ticketingService";
import {
  getEventVenueLayout,
  readDraftVenueLayout,
  removeEventVenueLayout,
  saveDraftVenueLayout,
  saveEventVenueLayout,
  summarizeVenueLayout,
  type VenueLayout,
} from "@/services/venueLayoutService";
import type { VenueSeatingType } from "@/types/venue";
import { CoverImageCropper } from "@/components/media/CoverImageCropper";
import { OrganiserAtmosphere } from "@/components/OrganiserAtmosphere";
import { PortalScreenHeader } from "@/components/PortalScreenHeader";
import { InlineError } from "@/components/profile/ProfileSection";
import { getEventImage } from "@/constants/eventImages";
import { CATEGORIES, type EventCategory } from "@/constants/events";
import { useAuth } from "@/context/AuthContext";
import { useEvents } from "@/context/EventsContext";
import { useOrganiserColors, useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import { describeProfileError } from "@/services/profileService";
import { ApiError } from "@/utils/apiClient";
import {
  clearCreateEventDraft,
  hasDraftContent,
  isPackageRequiredError,
  readCreateEventDraft,
  saveCreateEventDraft,
} from "@/services/eventDraftService";
import {
  createPublisherEvent,
  EVENT_DESCRIPTION_MAX,
  EVENT_TITLE_MAX,
  fetchPublisherEvent,
  updatePublisherEvent,
  validateEventInput,
  type PublisherEvent,
  type PublisherEventInput,
} from "@/services/publisherService";

const NON_ALL_CATEGORIES = CATEGORIES.filter((c) => c !== "All") as Exclude<EventCategory, "All">[];

interface FormState {
  image: string;
  imageMimeType: string;
  imageFileName: string;
  title: string;
  description: string;
  category: Exclude<EventCategory, "All"> | "";
  location: string;
  latitude?: number;
  longitude?: number;
  radiusMeters: string;
  date: string;
  time: string;
  endDate: string;
  endTime: string;
  capacity: string;
  isPaid: boolean;
  price: string;
  websiteUrl: string;
  ticketingMode: TicketingMode;
  seatingType: VenueSeatingType;
  rsvpEnabled: boolean;
  requiresApproval: boolean;
  tiers: EditableTier[];
}

const DEFAULT_EDITABLE_TIERS: EditableTier[] = tiersToEditable(defaultPaidTiers(10000, "RWF"));

const SEATING_OPTIONS: ReadonlyArray<{
  value: VenueSeatingType;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  {
    value: "standard",
    title: "Standard",
    subtitle: "General admission, no assigned seats",
    icon: "ticket-outline",
  },
  {
    value: "reserved",
    title: "Reserved Seating",
    subtitle: "Assigned tables & seats on 2D/3D map",
    icon: "grid-outline",
  },
  {
    value: "mixed",
    title: "Mixed",
    subtitle: "Reserved tables/seats + GA tickets",
    icon: "layers-outline",
  },
];

const INITIAL: FormState = {
  image: "",
  imageMimeType: "",
  imageFileName: "",
  title: "",
  description: "",
  category: "",
  location: "",
  radiusMeters: "250",
  date: "",
  time: "",
  endDate: "",
  endTime: "",
  capacity: "",
  isPaid: false,
  price: "",
  websiteUrl: "",
  ticketingMode: "in_app",
  seatingType: "standard",
  rsvpEnabled: true,
  requiresApproval: false,
  tiers: DEFAULT_EDITABLE_TIERS,
};

function computeStartingPrice(form: FormState, venueLayout?: VenueLayout | null): number {
  if (!form.isPaid) return 0;
  if (form.ticketingMode === "external") {
    return form.price.trim() ? Number(form.price.replace(/[\s,]/g, "")) : 0;
  }
  const prices: number[] = [];
  if (form.seatingType !== "reserved") {
    for (const t of form.tiers) {
      const n = Number(t.price.replace(/[\s,]/g, ""));
      if (Number.isFinite(n) && n > 0) prices.push(n);
    }
  }
  if (form.seatingType !== "standard" && venueLayout) {
    const summary = summarizeVenueLayout(venueLayout);
    if (summary.lowestPrice && summary.lowestPrice > 0) {
      prices.push(summary.lowestPrice);
    }
  }
  if (prices.length === 0) {
    for (const t of form.tiers) {
      const n = Number(t.price.replace(/[\s,]/g, ""));
      if (Number.isFinite(n) && n > 0) prices.push(n);
    }
  }
  return prices.length ? Math.min(...prices) : 0;
}

function toInput(form: FormState, venueLayout?: VenueLayout | null): PublisherEventInput {
  return {
    image: form.image,
    imageMimeType: form.imageMimeType || undefined,
    imageFileName: form.imageFileName || undefined,
    title: form.title,
    description: form.description,
    category: form.category as Exclude<EventCategory, "All">,
    location: form.location,
    latitude: form.latitude,
    longitude: form.longitude,
    radiusMeters: Number(form.radiusMeters),
    date: form.date,
    time: form.time.trim(),
    endDate: form.endDate.trim(),
    endTime: form.endTime.trim(),
    capacity: form.capacity.trim() ? Number(form.capacity) : 0,
    isPaid: form.isPaid,
    price: computeStartingPrice(form, venueLayout),
    websiteUrl: form.ticketingMode === "external" ? form.websiteUrl : "",
    ticketingMode: form.ticketingMode,
    rsvpEnabled: form.rsvpEnabled,
    requiresApproval: form.requiresApproval,
  };
}

function toForm(event: PublisherEvent): FormState {
  const hasExternal = Boolean(event.isPaid && event.organizerWebsite?.trim());
  return {
    image: event.image,
    imageMimeType: "",
    imageFileName: "",
    title: event.title,
    description: event.description,
    category: event.category === "All" ? "" : event.category,
    location: event.location,
    latitude: event.latitude,
    longitude: event.longitude,
    radiusMeters: event.radiusMeters ? String(event.radiusMeters) : "250",
    date: event.date,
    time: event.time,
    endDate: event.endDate && event.endDate !== event.date ? event.endDate : "",
    endTime: event.endTime ?? "",
    capacity: event.capacity ? String(event.capacity) : "",
    isPaid: event.isPaid,
    price: event.isPaid && event.price > 0 ? String(event.price) : "",
    websiteUrl: event.organizerWebsite ?? "",
    ticketingMode: event.ticketingMode ?? (hasExternal ? "external" : "in_app"),
    seatingType: "standard",
    rsvpEnabled: event.rsvpEnabled ?? true,
    requiresApproval: event.requiresApproval ?? false,
    tiers: tiersToEditable(defaultPaidTiers(event.price > 0 ? event.price : 10000, event.currency || "RWF")),
  };
}

function serializeComparable(form: FormState, venueLayout: VenueLayout | null): string {
  return JSON.stringify({
    image: form.image.trim(),
    title: form.title.trim(),
    description: form.description.trim(),
    category: form.category,
    location: form.location.trim(),
    latitude: form.latitude,
    longitude: form.longitude,
    radiusMeters: form.radiusMeters.trim(),
    date: form.date.trim(),
    time: form.time.trim(),
    endDate: form.endDate.trim(),
    endTime: form.endTime.trim(),
    capacity: form.capacity.trim(),
    isPaid: form.isPaid,
    price: form.isPaid ? form.price.trim() : "",
    websiteUrl: form.isPaid ? form.websiteUrl.trim() : "",
    ticketingMode: form.ticketingMode,
    seatingType: form.seatingType,
    rsvpEnabled: form.rsvpEnabled,
    requiresApproval: form.requiresApproval,
    tiers: form.tiers,
    venueLayout: venueLayout
      ? {
          name: venueLayout.name,
          templateId: venueLayout.templateId,
          layoutVersion: venueLayout.layoutVersion,
          items: venueLayout.items,
          promoPricingRules: venueLayout.promoPricingRules ?? [],
        }
      : null,
  });
}

function SectionHeading({
  icon,
  title,
  palette,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  palette: ReturnType<typeof useOrganiserPalette>;
}) {
  return (
    <View style={styles.sectionHeading}>
      <Ionicons name={icon} size={17} color={palette.blue} />
      <Text style={[styles.sectionTitle, { color: palette.text }]}>{title}</Text>
    </View>
  );
}

function Field({
  label,
  hint,
  required,
  palette,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  palette: ReturnType<typeof useOrganiserPalette>;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.field}>
      <View style={styles.labelRow}>
        <Text style={[styles.label, { color: palette.text }]}>
          {label}
          {required ? <Text style={{ color: palette.blue }}> *</Text> : null}
        </Text>
        {hint ? <Text style={[styles.labelHint, { color: palette.muted }]}>{hint}</Text> : null}
      </View>
      {children}
    </View>
  );
}

export default function CreateEventScreen() {
  const colors = useOrganiserColors();
  const palette = useOrganiserPalette();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { id: editId } = useLocalSearchParams<{ id?: string }>();
  const { user, consumePost, refreshOrganiserSubscription } = useAuth();
  const { refreshEvents } = useEvents(false);

  const [form, setForm] = useState<FormState>(INITIAL);
  const [initialSnapshot, setInitialSnapshot] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsPlanUpgrade, setNeedsPlanUpgrade] = useState(false);
  const [planNoticeMessage, setPlanNoticeMessage] = useState<string | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const [draftHydrated, setDraftHydrated] = useState(Boolean(editId));
  const [imageError, setImageError] = useState<string | null>(null);
  const [pickingImage, setPickingImage] = useState(false);
  const [loadingEvent, setLoadingEvent] = useState(!!editId);
  const [cropSource, setCropSource] = useState<{ uri: string; width: number; height: number } | null>(null);
  const [venueLayout, setVenueLayout] = useState<VenueLayout | null>(null);

  const noActivePackage =
    !editId &&
    Boolean(user) &&
    (!user?.organiserSubscription || user.organiserSubscription.postsRemaining === 0);

  // Restore any saved Create Event draft once per new-event session.
  useEffect(() => {
    if (editId || !user?.id) {
      setDraftHydrated(true);
      return;
    }
    let cancelled = false;
    void readCreateEventDraft(user.id)
      .then((saved) => {
        if (cancelled || !saved) return;
        setForm({
          ...INITIAL,
          ...saved.form,
          seatingType: saved.form.seatingType ?? (saved.venueLayout ? "mixed" : "standard"),
          tiers:
            Array.isArray(saved.form.tiers) && saved.form.tiers.length > 0
              ? saved.form.tiers
              : DEFAULT_EDITABLE_TIERS,
        });
        if (saved.venueLayout) {
          setVenueLayout(saved.venueLayout);
        }
        setDraftRestored(true);
      })
      .finally(() => {
        if (!cancelled) setDraftHydrated(true);
      });
    return () => {
      cancelled = true;
    };
  }, [editId, user?.id]);

  // Auto-save new event draft so upgrading a plan or returning later never loses filled fields.
  useEffect(() => {
    if (editId || !user?.id || !draftHydrated) return;
    const timer = setTimeout(() => {
      void saveCreateEventDraft(user.id, { form, venueLayout });
    }, 350);
    return () => clearTimeout(timer);
  }, [editId, user?.id, draftHydrated, form, venueLayout]);

  // Pick up any 2D/3D room layout saved in the Venue Builder and refresh subscription
  // whenever returning to this screen (e.g. right after upgrading a plan).
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void readDraftVenueLayout().then((draft) => {
        if (active && draft) {
          setVenueLayout(draft);
          setForm((prev) =>
            prev.seatingType === "standard" ? { ...prev, seatingType: "reserved" } : prev,
          );
        }
      });
      if (!editId) {
        void refreshOrganiserSubscription().catch(() => {});
      }
      return () => {
        active = false;
      };
    }, [editId, refreshOrganiserSubscription]),
  );

  // Clear the plan-upgrade gate automatically as soon as an active package with posts is detected.
  useEffect(() => {
    if (!noActivePackage && needsPlanUpgrade) {
      setNeedsPlanUpgrade(false);
      setPlanNoticeMessage(null);
      setError(null);
    }
  }, [noActivePackage, needsPlanUpgrade]);

  const handleOpenUpgradePlan = useCallback(async () => {
    if (Platform.OS !== "web") {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    if (!editId && user?.id) {
      await saveCreateEventDraft(user.id, { form, venueLayout });
    }
    router.push({
      pathname: "/organiser/subscribe" as any,
      params: { returnTo: "create-event" },
    });
  }, [editId, user?.id, form, venueLayout, router]);

  const handleDiscardDraft = useCallback(async () => {
    if (Platform.OS !== "web") {
      void Haptics.selectionAsync();
    }
    setForm(INITIAL);
    setVenueLayout(null);
    setDraftRestored(false);
    setError(null);
    setNeedsPlanUpgrade(false);
    setPlanNoticeMessage(null);
    await saveDraftVenueLayout(null);
    if (user?.id) {
      await clearCreateEventDraft(user.id);
    }
  }, [user?.id]);

  useEffect(() => {
    if (!editId || !user) return;
    let cancelled = false;
    fetchPublisherEvent(user.id, editId)
      .then(async (event) => {
        if (cancelled) return;
        if (event) {
          const loaded = toForm(event);
          const savedCfg = await getEventTicketingConfig(event.id);
          const savedVenue = await getEventVenueLayout(event.id);
          if (cancelled) return;
          if (savedVenue) {
            setVenueLayout(savedVenue);
          }
          const inferredSeating: VenueSeatingType =
            savedCfg?.seatingType ?? (savedVenue ? "mixed" : "standard");
          const hydrated: FormState = savedCfg
            ? {
                ...loaded,
                ticketingMode: savedCfg.mode,
                seatingType: inferredSeating,
                rsvpEnabled: savedCfg.rsvpEnabled,
                requiresApproval: savedCfg.requiresApproval,
                tiers:
                  savedCfg.tiers.length > 0 && event.isPaid
                    ? tiersToEditable(savedCfg.tiers)
                    : loaded.tiers,
              }
            : { ...loaded, seatingType: inferredSeating };
          setForm(hydrated);
          setInitialSnapshot(serializeComparable(hydrated, savedVenue ?? null));
        } else {
          setError("This event no longer exists.");
        }
      })
      .catch(
        (err) =>
          !cancelled && setError(describeProfileError(err, "We couldn't load this event.")),
      )
      .finally(() => !cancelled && setLoadingEvent(false));
    return () => {
      cancelled = true;
    };
  }, [editId, user]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setError(null);
    setForm((f) => ({ ...f, [key]: value }));
  };

  const hasChanges = useMemo(() => {
    if (!editId || initialSnapshot === null) return true;
    return serializeComparable(form, venueLayout) !== initialSnapshot;
  }, [editId, form, venueLayout, initialSnapshot]);

  const isValid = Boolean(
    form.image.trim() &&
      form.title.trim() &&
      form.description.trim() &&
      form.category &&
      form.location.trim() &&
      form.date.trim() &&
      form.time.trim(),
  );

  const canSubmit = isValid && !submitting && (!editId || hasChanges);

  async function chooseEventImage(source: "library" | "camera") {
    if (pickingImage) return;
    setPickingImage(true);
    setImageError(null);
    try {
      if (Platform.OS !== "web" && source === "camera") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setImageError(
            "Allow camera access in your phone settings, or choose a photo from your gallery.",
          );
          return;
        }
      } else if (Platform.OS === "ios" && source === "library") {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted && permission.accessPrivileges !== "limited") {
          setImageError(
            "Allow photo access in your phone settings so you can choose an event image.",
          );
          return;
        }

      }
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ["images"],
        quality: 0.9,
      };
      const result =
        source === "camera"
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options);
      const selected = result.canceled ? undefined : result.assets[0];
      if (selected) {
        setError(null);
        setCropSource({ uri: selected.uri, width: selected.width, height: selected.height });
      }
    } catch {
      setImageError(
        source === "camera"
          ? "We couldn't open the camera. Try choosing a photo instead."
          : "We couldn't open your photos. Check photo access and try again.",
      );
    } finally {
      setPickingImage(false);
    }
  }

  async function useCurrentLocation() {
    setError(null);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setError("Allow location access to use your current position as the venue.");
        return;
      }
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const { latitude, longitude } = position.coords;
      let label = `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
      try {
        const addresses = await Location.reverseGeocodeAsync({ latitude, longitude });
        const address = addresses[0];
        if (address) {
          label =
            [
              address.name,
              address.street,
              address.city || address.subregion,
              address.country,
            ]
              .filter(Boolean)
              .filter((part, index, parts) => parts.indexOf(part) === index)
              .join(", ") || label;
        }
      } catch {
        // Coordinates remain valid even when the platform geocoder is unavailable.
      }
      setForm((current) => ({ ...current, location: label, latitude, longitude }));
    } catch (locationError) {
      setError(
        describeProfileError(
          locationError,
          "We couldn't read your current location. You can search for the venue instead.",
        ),
      );
    }
  }

  async function handleSubmit() {
    if (!canSubmit || !user) return;
    if (
      form.isPaid &&
      form.ticketingMode === "in_app" &&
      form.seatingType === "reserved" &&
      !venueLayout
    ) {
      setError("Choose a saved venue template or design your 2D/3D venue map for reserved seating.");
      return;
    }
    const input = toInput(form, venueLayout);
    const problem = validateEventInput(input);
    if (problem) {
      setError(problem);
      return;
    }
    if (!editId && (!user.organiserSubscription || user.organiserSubscription.postsRemaining === 0)) {
      const msg =
        user.organiserSubscription?.postsRemaining === 0
          ? "You've used all your event posts. Upgrade or buy a plan to publish — your event details are saved."
          : "No active package found. Buy or upgrade a plan to publish — your event details are saved.";
      setNeedsPlanUpgrade(true);
      setPlanNoticeMessage(msg);
      setError(null);
      await saveCreateEventDraft(user.id, { form, venueLayout });
      return;
    }
    setSubmitting(true);
    setError(null);
    setNeedsPlanUpgrade(false);
    setPlanNoticeMessage(null);
    try {
      let savedEvent: PublisherEvent;
      if (editId) {
        savedEvent = await updatePublisherEvent(user.id, editId, input);
      } else {
        savedEvent = await createPublisherEvent(user.id, user.organisation?.name ?? user.username, {
          ...input,
          organisationId: user.organisation?.id,
        });
        await consumePost();
      }
      const tiersToSave = form.isPaid
        ? editableToTiers(form.tiers, form.requiresApproval, savedEvent.currency || "RWF")
        : [
            {
              ...defaultFreeTier(
                savedEvent.currency || "RWF",
                form.capacity.trim() ? Number(form.capacity) : undefined,
              ),
              requiresApproval: form.requiresApproval,
            },
          ];
      await saveEventTicketingConfig({
        eventId: savedEvent.id,
        mode: form.isPaid ? form.ticketingMode : "in_app",
        seatingType: form.isPaid && form.ticketingMode === "in_app" ? form.seatingType : "standard",
        rsvpEnabled: !form.isPaid ? form.rsvpEnabled : false,
        requiresApproval: false,
        tiers: tiersToSave,
        updatedAt: new Date().toISOString(),
      });
      if (
        form.isPaid &&
        form.ticketingMode === "in_app" &&
        form.seatingType !== "standard" &&
        venueLayout
      ) {
        await saveEventVenueLayout({ ...venueLayout, eventId: savedEvent.id });
      } else if (editId && (!venueLayout || form.seatingType === "standard")) {
        await removeEventVenueLayout(savedEvent.id);
      }
      await saveDraftVenueLayout(null);
      if (!editId) {
        await clearCreateEventDraft(user.id);
      }
      void refreshEvents();
      if (Platform.OS !== "web") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
      if (!user.isBusinessAccount) router.replace("/(tabs)" as any);
      else if (router.canGoBack()) router.back();
      else router.replace("/business/dashboard" as any);
    } catch (err) {
      if (__DEV__) {
        console.warn("[create-event] submit failed:", err);
      }
      const fallback = editId
        ? "We couldn't save your changes."
        : "We couldn't publish your event.";
      let msg = describeProfileError(err, fallback);
      // Surface actionable server messages (e.g. 502 Cloudinary image error or 503) instead of a generic blind fallback.
      if (msg === fallback && err instanceof ApiError) {
        const cleanServerMsg = err.message?.trim();
        if (
          cleanServerMsg &&
          !/^request failed/i.test(cleanServerMsg) &&
          !/\/api\/v\d+\//i.test(cleanServerMsg) &&
          cleanServerMsg !== "This service is temporarily unavailable. Please try again later."
        ) {
          msg = cleanServerMsg;
        } else {
          msg = `${fallback} (HTTP ${err.status}${err.code ? ` · ${err.code}` : ""})`;
        }
      }
      if (!editId && isPackageRequiredError(err, msg)) {
        setNeedsPlanUpgrade(true);
        setPlanNoticeMessage(
          `${msg} Your event details are saved — upgrade or buy a plan and come right back to publish.`,
        );
        setError(null);
        await saveCreateEventDraft(user.id, { form, venueLayout });
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  }

  const activePillBg = palette.blue;
  const activePillText = palette.onBlue;
  const inputStyle = [
    styles.input,
    {
      backgroundColor: palette.surfaceRaised,
      borderColor: palette.line,
      color: palette.text,
    },
  ];
  const footerBg = palette.dark ? "rgba(10, 12, 16, 0.86)" : "rgba(255, 255, 255, 0.92)";

  const editStatusPill =
    editId && !loadingEvent ? (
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
        title={editId ? "Edit event" : "New event"}
        subtitle={editId && form.title ? form.title : undefined}
        disabled={submitting}
        rightSlot={editStatusPill}
      />

      {loadingEvent ? (
        <View style={styles.loading}>
          <ActivityIndicator color={palette.accent} accessibilityLabel="Loading event" />
          <Text style={[styles.loadingText, { color: palette.muted }]}>Loading event details…</Text>
        </View>
      ) : (
        <KeyboardAvoidingView
          style={styles.kav}
          behavior="padding"
          automaticOffset={Platform.OS !== "web"}
        >
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={[
              styles.content,
              { paddingBottom: Math.max(insets.bottom, 20) + 16 },
            ]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* Restored Draft Notice */}
            {!editId && draftRestored && hasDraftContent(form, venueLayout) ? (
              <View
                style={[
                  styles.draftBanner,
                  {
                    backgroundColor: palette.surfaceRaised,
                    borderColor: palette.line,
                  },
                ]}
              >
                <View style={styles.draftBannerLeft}>
                  <Ionicons name="bookmark-outline" size={16} color={palette.accent} />
                  <Text style={[styles.draftBannerText, { color: palette.text }]}>
                    Saved draft restored — ready to publish
                  </Text>
                </View>
                <Pressable
                  onPress={() => void handleDiscardDraft()}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Discard saved event draft"
                >
                  <Text style={[styles.draftDiscardText, { color: palette.muted }]}>Clear</Text>
                </Pressable>
              </View>
            ) : null}

            {/* Proactive Upgrade Banner when organiser has no active publishing package */}
            {noActivePackage ? (
              <View
                style={[
                  styles.planBanner,
                  {
                    backgroundColor: palette.dark
                      ? "rgba(245, 184, 46, 0.12)"
                      : "rgba(245, 184, 46, 0.14)",
                    borderColor: "rgba(245, 184, 46, 0.45)",
                  },
                ]}
              >
                <View style={styles.planBannerBody}>
                  <View style={styles.planBannerTitleRow}>
                    <Ionicons name="card-outline" size={16} color="#F5B82E" />
                    <Text style={[styles.planBannerTitle, { color: palette.text }]}>
                      {user?.organiserSubscription?.postsRemaining === 0
                        ? "Out of event posts"
                        : "No active package"}
                    </Text>
                  </View>
                  <Text style={[styles.planBannerSub, { color: palette.muted }]}>
                    Fill in your details now — your draft is saved automatically when you upgrade.
                  </Text>
                </View>
                <Pressable
                  onPress={() => void handleOpenUpgradePlan()}
                  style={({ pressed }) => [
                    styles.planBannerBtn,
                    pressed && { opacity: 0.85 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Upgrade or buy a plan"
                >
                  <Text style={styles.planBannerBtnText}>Upgrade</Text>
                </Pressable>
              </View>
            ) : null}

            {/* Hero Cover Poster */}
            <View style={styles.coverBlock}>
              {form.image ? (
                <View
                  style={[
                    styles.imagePreview,
                    { backgroundColor: palette.surface, borderColor: palette.line },
                  ]}
                >
                  <Image
                    source={getEventImage(form.image)}
                    style={styles.imagePreviewMedia}
                    resizeMode="cover"
                    accessibilityLabel="Selected event cover"
                  />
                  <LinearGradient
                    colors={["rgba(0,0,0,0.0)", "rgba(0,0,0,0.18)", "rgba(0,0,0,0.72)"]}
                    locations={[0, 0.5, 1]}
                    style={StyleSheet.absoluteFill}
                  />

                  <View style={styles.coverOverlayBar}>
                    <View style={styles.coverOverlayActions}>
                      <Pressable
                        onPress={() => chooseEventImage("library")}
                        disabled={pickingImage}
                        accessibilityRole="button"
                        accessibilityLabel="Replace event image from gallery"
                        style={({ pressed }) => [
                          styles.coverGlassPill,
                          { opacity: pressed ? 0.78 : 1 },
                        ]}
                      >
                        <Ionicons name="images-outline" size={15} color="#FFFFFF" />
                        <Text style={styles.coverGlassText}>Replace</Text>
                      </Pressable>

                      {Platform.OS !== "web" ? (
                        <Pressable
                          onPress={() => chooseEventImage("camera")}
                          disabled={pickingImage}
                          accessibilityRole="button"
                          accessibilityLabel="Take event image with camera"
                          style={({ pressed }) => [
                            styles.coverGlassPill,
                            { opacity: pressed ? 0.78 : 1 },
                          ]}
                        >
                          <Ionicons name="camera-outline" size={15} color="#FFFFFF" />
                          <Text style={styles.coverGlassText}>Camera</Text>
                        </Pressable>
                      ) : null}
                    </View>

                    <Pressable
                      onPress={() => set("image", "")}
                      disabled={pickingImage}
                      accessibilityRole="button"
                      accessibilityLabel="Remove event image"
                      style={({ pressed }) => [
                        styles.coverRemoveBtn,
                        { opacity: pressed ? 0.72 : 1 },
                      ]}
                    >
                      <Ionicons name="trash-outline" size={16} color={palette.danger} />
                    </Pressable>
                  </View>
                </View>
              ) : (
                <Pressable
                  onPress={() => chooseEventImage("library")}
                  disabled={pickingImage}
                  accessibilityRole="button"
                  accessibilityLabel="Choose required event image"
                  style={({ pressed }) => [
                    styles.imageEmpty,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.line,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <View style={[styles.imageEmptyIcon, { backgroundColor: palette.blueSoft }]}>
                    {pickingImage ? (
                      <ActivityIndicator color={palette.blue} />
                    ) : (
                      <Ionicons name="image-outline" size={26} color={palette.blue} />
                    )}
                  </View>
                  <Text style={[styles.imageEmptyTitle, { color: palette.text }]}>
                    Add event cover poster
                  </Text>
                  <Text style={[styles.imageEmptyCopy, { color: palette.muted }]}>
                    Tap to pick from gallery. 4:5 portrait looks crisp in the feed.
                  </Text>
                  <View style={styles.emptyUploadRow}>
                    <View style={[styles.emptyUploadPill, { backgroundColor: palette.blue }]}>
                      <Ionicons name="images-outline" size={14} color={palette.onBlue} />
                      <Text style={[styles.emptyUploadPillText, { color: palette.onBlue }]}>Gallery</Text>
                    </View>
                    {Platform.OS !== "web" ? (
                      <Pressable
                        onPress={() => chooseEventImage("camera")}
                        disabled={pickingImage}
                        style={[
                          styles.emptyUploadPill,
                          {
                            backgroundColor: palette.surfaceRaised,
                            borderWidth: StyleSheet.hairlineWidth,
                            borderColor: palette.line,
                          },
                        ]}
                      >
                        <Ionicons name="camera-outline" size={14} color={palette.text} />
                        <Text style={[styles.emptyUploadPillText, { color: palette.text }]}>
                          Camera
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </Pressable>
              )}

              {imageError ? (
                <Text style={[styles.imageError, { color: palette.danger }]} accessibilityLiveRegion="polite">
                  {imageError}
                </Text>
              ) : null}
            </View>

            {/* Section 1: Event details */}
            <View
              style={[
                styles.section,
                { backgroundColor: palette.surface, borderColor: palette.line },
              ]}
            >
              <SectionHeading icon="document-text-outline" title="Event details" palette={palette} />

              <Field
                label="Event title"
                hint={`${form.title.length}/${EVENT_TITLE_MAX}`}
                required
                palette={palette}
              >
                <TextInput
                  style={inputStyle}
                  placeholder="e.g. Summer Jazz Night"
                  placeholderTextColor={palette.muted}
                  value={form.title}
                  maxLength={EVENT_TITLE_MAX}
                  onChangeText={(v) => set("title", v)}
                />
              </Field>

              <Field
                label="Description"
                hint={`${form.description.length}/${EVENT_DESCRIPTION_MAX}`}
                required
                palette={palette}
              >
                <TextInput
                  style={[inputStyle, styles.textarea]}
                  placeholder="Tell attendees what to expect..."
                  placeholderTextColor={palette.muted}
                  value={form.description}
                  maxLength={EVENT_DESCRIPTION_MAX}
                  onChangeText={(v) => set("description", v)}
                  multiline
                  numberOfLines={4}
                  textAlignVertical="top"
                />
              </Field>

              <Field label="Category" required palette={palette}>
                <View style={styles.catGrid}>
                  {NON_ALL_CATEGORIES.map((cat) => {
                    const selected = form.category === cat;
                    return (
                      <Pressable
                        key={cat}
                        onPress={() => set("category", cat)}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        style={({ pressed }) => [
                          styles.catChip,
                          {
                            backgroundColor: selected ? activePillBg : palette.surfaceRaised,
                            borderColor: selected ? activePillBg : palette.line,
                            opacity: pressed ? 0.8 : 1,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.catChipText,
                            { color: selected ? activePillText : palette.muted },
                          ]}
                        >
                          {cat}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </Field>
            </View>

            {/* Section 2: Schedule & venue */}
            <View
              style={[
                styles.section,
                { backgroundColor: palette.surface, borderColor: palette.line },
              ]}
            >
              <SectionHeading icon="calendar-outline" title="Schedule & venue" palette={palette} />

              <EventScheduleFields
                date={form.date}
                time={form.time}
                endDate={form.endDate}
                endTime={form.endTime}
                onDate={(value) => {
                  setError(null);
                  setForm((f) => ({
                    ...f,
                    date: value,
                    endDate: f.endDate && f.endDate < value ? "" : f.endDate,
                  }));
                }}
                onTime={(value) => set("time", value)}
                onEndDate={(value) => set("endDate", value)}
                onEndTime={(value) => set("endTime", value)}
              />

              <Field label="Venue / Address" required palette={palette}>
                <LocationAutocompleteInput
                  value={form.location}
                  onChangeText={(v) => {
                    set("location", v);
                    setForm((current) => ({ ...current, latitude: undefined, longitude: undefined }));
                  }}
                  onSelectSuggestion={(suggestion) => {
                    setForm((current) => ({
                      ...current,
                      latitude: suggestion.latitude,
                      longitude: suggestion.longitude,
                    }));
                  }}
                  placeholder="e.g. Kigali Convention Centre"
                  colors={colors}
                  showMapPreview
                />
                <Pressable
                  onPress={() => void useCurrentLocation()}
                  style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    alignSelf: "flex-start",
                    gap: 6,
                    marginTop: 8,
                    opacity: pressed ? 0.7 : 1,
                  })}
                  accessibilityRole="button"
                  accessibilityLabel="Use my current location"
                >
                  <Ionicons name="navigate-outline" size={16} color={palette.blue} />
                  <Text style={{ color: palette.blue, fontFamily: "Inter_600SemiBold", fontSize: 13 }}>
                    Use my current location
                  </Text>
                </Pressable>
                <Text style={[styles.fieldHint, { color: palette.muted }]}>Choose a suggested venue so nearby event alerts can use its exact coordinates.</Text>
              </Field>

              <Field label="Nearby alert radius (meters)" hint="50–100000" palette={palette}>
                <TextInput
                  style={[styles.iconInputText, styles.radiusInput, { color: palette.text, backgroundColor: palette.surfaceRaised, borderColor: palette.line }]}
                  value={form.radiusMeters}
                  onChangeText={(value) => set("radiusMeters", value.replace(/[^0-9]/g, ""))}
                  keyboardType="number-pad"
                  placeholder="250"
                  placeholderTextColor={palette.muted}
                />
              </Field>

              <Field label="Capacity" hint="Optional" palette={palette}>
                <View
                  style={[
                    styles.iconInput,
                    { backgroundColor: palette.surfaceRaised, borderColor: palette.line },
                  ]}
                >
                  <Ionicons name="people-outline" size={17} color={palette.muted} />
                  <TextInput
                    style={[styles.iconInputText, { color: palette.text }]}
                    placeholder="e.g. 500"
                    placeholderTextColor={palette.muted}
                    value={form.capacity}
                    onChangeText={(v) => set("capacity", v)}
                    keyboardType="number-pad"
                  />
                </View>
              </Field>
            </View>

            {/* Section 3: Admission & tickets */}
            <View
              style={[
                styles.section,
                { backgroundColor: palette.surface, borderColor: palette.line },
              ]}
            >
              <SectionHeading icon="ticket-outline" title="Admission & tickets" palette={palette} />

              {/* Full-rounded segmented toggle */}
              <View
                accessibilityRole="radiogroup"
                style={[
                  styles.segmentedWrap,
                  { backgroundColor: palette.surfaceRaised, borderColor: palette.line },
                ]}
              >
                {(
                  [
                    { paid: false, title: "Free entry", icon: "people-outline" },
                    { paid: true, title: "Paid entry", icon: "ticket-outline" },
                  ] as const
                ).map((option) => {
                  const selected = form.isPaid === option.paid;
                  return (
                    <Pressable
                      key={option.title}
                      onPress={() => set("isPaid", option.paid)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      style={[
                        styles.segmentBtn,
                        selected && { backgroundColor: activePillBg },
                      ]}
                    >
                      <Ionicons
                        name={option.icon}
                        size={15}
                        color={selected ? activePillText : palette.muted}
                      />
                      <Text
                        style={[
                          styles.segmentText,
                          { color: selected ? activePillText : palette.muted },
                        ]}
                      >
                        {option.title}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <TicketTierBuilder
                isPaid={form.isPaid}
                ticketingMode={form.ticketingMode}
                onChangeMode={(mode) => set("ticketingMode", mode)}
                rsvpEnabled={form.rsvpEnabled}
                onChangeRsvpEnabled={(v) => set("rsvpEnabled", v)}
                requiresApproval={form.requiresApproval}
                onChangeRequiresApproval={(v) => set("requiresApproval", v)}
                tiers={form.tiers}
                onChangeTiers={(next) => set("tiers", next)}
                websiteUrl={form.websiteUrl}
                onChangeWebsiteUrl={(v) => set("websiteUrl", v)}
                legacyPrice={form.price}
                onChangeLegacyPrice={(v) => set("price", v)}
                palette={palette}
              />

              {form.isPaid && form.ticketingMode === "in_app" ? (
                <View style={[styles.venueCard, { borderColor: palette.line }]}>
                  <View style={styles.seatingHeaderRow}>
                    <Ionicons name="map-outline" size={16} color="#F5B82E" />
                    <Text style={[styles.venueCardTitle, { color: palette.text }]}>
                      Seating & Venue Layout Mode
                    </Text>
                  </View>

                  <View style={styles.seatingModeGrid}>
                    {SEATING_OPTIONS.map((opt) => {
                      const active = form.seatingType === opt.value;
                      return (
                        <Pressable
                          key={opt.value}
                          onPress={() => {
                            if (Platform.OS !== "web") void Haptics.selectionAsync();
                            set("seatingType", opt.value);
                          }}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: active }}
                          style={[
                            styles.seatingModeCard,
                            {
                              backgroundColor: active
                                ? "rgba(245, 184, 46, 0.12)"
                                : palette.surfaceRaised,
                              borderColor: active ? "#F5B82E" : palette.line,
                            },
                          ]}
                        >
                          <Ionicons
                            name={opt.icon}
                            size={16}
                            color={active ? "#F5B82E" : palette.muted}
                          />
                          <Text
                            style={[
                              styles.seatingModeTitle,
                              { color: active ? "#FFFFFF" : palette.text },
                            ]}
                          >
                            {opt.title}
                          </Text>
                          <Text
                            style={[styles.seatingModeSub, { color: palette.muted }]}
                            numberOfLines={2}
                          >
                            {opt.subtitle}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {form.seatingType !== "standard" ? (
                    <View style={[styles.venueSubBox, { borderColor: palette.line, backgroundColor: palette.surfaceRaised }]}>
                      <View style={styles.venueCardHeader}>
                        <Ionicons name="cube-outline" size={18} color="#F5B82E" />
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={[styles.venueCardTitle, { color: palette.text }]}>
                            2D / 3D Venue Designer{" "}
                            <Text style={{ color: form.seatingType === "reserved" ? "#F5B82E" : palette.muted, fontFamily: "Inter_500Medium" }}>
                              {form.seatingType === "reserved" ? "(Required)" : "(Reserved + GA)"}
                            </Text>
                          </Text>
                          <Text style={[styles.venueCardSub, { color: palette.muted }]}>
                            {venueLayout
                              ? (() => {
                                  const s = summarizeVenueLayout(venueLayout);
                                  return `${venueLayout.name} · ${s.totalBookable} bookable units · ${s.totalSeats} seats${s.lowestPrice ? ` · From RWF ${s.lowestPrice.toLocaleString()}` : ""}`;
                                })()
                              : "Pick a reusable layout from My Venue Designs or build a new 2D & 3D floor plan."}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.venueCardActions}>
                        <Pressable
                          onPress={async () => {
                            if (venueLayout) await saveDraftVenueLayout(venueLayout);
                            router.push({
                              pathname: "/business/venue-builder",
                              params: editId ? { eventId: editId } : {},
                            } as any);
                          }}
                          style={({ pressed }) => [
                            styles.venuePrimaryPill,
                            pressed && { opacity: 0.85 },
                          ]}
                          accessibilityRole="button"
                        >
                          <Ionicons
                            name={venueLayout ? "create-outline" : "grid-outline"}
                            size={14}
                            color="#141108"
                          />
                          <Text style={styles.venuePrimaryPillText}>
                            {venueLayout ? "Edit 2D / 3D Venue" : "New Venue Design"}
                          </Text>
                        </Pressable>

                        <Pressable
                          onPress={() => {
                            router.push({
                              pathname: "/business/venue-designs",
                              params: { pickFor: "create-event", ...(editId ? { eventId: editId } : {}) },
                            } as any);
                          }}
                          style={({ pressed }) => [
                            styles.venueSecondaryPill,
                            { borderColor: palette.line },
                            pressed && { opacity: 0.8 },
                          ]}
                          accessibilityRole="button"
                        >
                          <Ionicons name="albums-outline" size={14} color="#F5B82E" />
                          <Text style={[styles.venueSecondaryPillText, { color: palette.text }]}>
                            Templates
                          </Text>
                        </Pressable>

                        {venueLayout ? (
                          <Pressable
                            onPress={() => {
                              setVenueLayout(null);
                              void saveDraftVenueLayout(null);
                            }}
                            style={({ pressed }) => [
                              styles.venueRemoveBtn,
                              pressed && { opacity: 0.72 },
                            ]}
                            accessibilityRole="button"
                          >
                            <Ionicons name="trash-outline" size={14} color="#FCA5A5" />
                          </Pressable>
                        ) : null}
                      </View>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>

            {/* Centered independent Publish Event button at the bottom of the form */}
            <View style={styles.bottomSubmitWrap}>
              {needsPlanUpgrade ? (
                <View
                  style={[
                    styles.upgradePromptCard,
                    {
                      backgroundColor: palette.surfaceRaised,
                      borderColor: "rgba(245, 184, 46, 0.55)",
                    },
                  ]}
                >
                  <View style={styles.upgradePromptHeader}>
                    <View style={styles.upgradePromptIcon}>
                      <Ionicons name="card-outline" size={19} color="#F5B82E" />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[styles.upgradePromptTitle, { color: palette.text }]}>
                        Active package required
                      </Text>
                      <Text style={[styles.upgradePromptBody, { color: palette.muted }]}>
                        {planNoticeMessage ||
                          "No active package found. Buy or upgrade a plan to publish — your event details are safely saved."}
                      </Text>
                    </View>
                  </View>
                  <Pressable
                    onPress={() => void handleOpenUpgradePlan()}
                    style={({ pressed }) => [
                      styles.upgradePromptBtn,
                      pressed && { opacity: 0.88, transform: [{ scale: 0.985 }] },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Upgrade or buy plan"
                  >
                    <Text style={styles.upgradePromptBtnText}>Upgrade / Buy Plan</Text>
                    <Ionicons name="arrow-forward" size={16} color="#141108" />
                  </Pressable>
                </View>
              ) : null}

              {error ? (
                <View style={styles.floatingErrorWrap}>
                  <InlineError message={error} />
                </View>
              ) : null}

              <Pressable
                onPress={handleSubmit}
                disabled={!canSubmit}
                accessibilityRole="button"
                accessibilityLabel={editId ? "Save changes" : "Publish event"}
                style={({ pressed }) => [
                  styles.submitBtn,
                  {
                    backgroundColor: canSubmit ? palette.blue : palette.surfaceRaised,
                    borderColor: canSubmit ? palette.blue : palette.line,
                    borderWidth: canSubmit ? 0 : StyleSheet.hairlineWidth,
                    opacity: submitting ? 0.8 : pressed && canSubmit ? 0.88 : 1,
                    transform: [{ scale: pressed && canSubmit ? 0.98 : 1 }],
                  },
                ]}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color={palette.onBlue} />
                ) : (
                  <Ionicons
                    name={editId ? "checkmark-circle" : "paper-plane-outline"}
                    size={18}
                    color={canSubmit ? palette.onBlue : palette.muted}
                  />
                )}
                <Text
                  style={[
                    styles.submitText,
                    { color: canSubmit ? palette.onBlue : palette.muted },
                  ]}
                >
                  {submitting
                    ? editId
                      ? "Saving changes…"
                      : "Publishing…"
                    : editId
                    ? hasChanges
                      ? "Save changes"
                      : "No unsaved changes"
                    : "Publish event"}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      )}

      <CoverImageCropper
        visible={!!cropSource}
        imageUri={cropSource?.uri ?? null}
        imageWidth={cropSource?.width ?? 0}
        imageHeight={cropSource?.height ?? 0}
        aspect={[4, 5]}
        onCancel={() => setCropSource(null)}
        onConfirm={(cropped) => {
          setForm((current) => ({
            ...current,
            image: cropped.uri,
            imageMimeType: cropped.mimeType,
            imageFileName: cropped.fileName,
          }));
          setCropSource(null);
          if (Platform.OS !== "web") void Haptics.selectionAsync();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fieldHint: {
    marginTop: 6,
    fontSize: 12,
    lineHeight: 17,
    fontFamily: "Inter_400Regular",
  },
  radiusInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  root: { flex: 1 },
  kav: { flex: 1 },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 24,
    gap: 16,
  },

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

  coverBlock: { gap: 8 },
  imagePreview: {
    width: "100%",
    aspectRatio: 16 / 10,
    overflow: "hidden",
    borderRadius: 22,
    borderWidth: 1,
    position: "relative",
  },
  imagePreviewMedia: {
    width: "100%",
    height: "100%",
  },
  coverOverlayBar: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  coverOverlayActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  coverGlassPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 36,
    paddingHorizontal: 13,
    borderRadius: 999,
    backgroundColor: "rgba(10, 12, 18, 0.72)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.20)",
  },
  coverGlassText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  coverRemoveBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(10, 12, 18, 0.72)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(248, 113, 113, 0.35)",
  },

  imageEmpty: {
    minHeight: 186,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    borderWidth: 1,
    borderStyle: "dashed",
    padding: 20,
    gap: 6,
  },
  imageEmptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  imageEmptyTitle: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  imageEmptyCopy: {
    textAlign: "center",
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_400Regular",
    maxWidth: 260,
  },
  emptyUploadRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 8,
  },
  emptyUploadPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 999,
  },
  emptyUploadPillText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  imageError: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: "Inter_500Medium",
  },

  section: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
  sectionHeading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sectionTitle: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },

  field: { gap: 6 },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  label: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  labelHint: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14.5,
    fontFamily: "Inter_400Regular",
  },
  textarea: {
    minHeight: 110,
    paddingTop: 12,
  },
  iconInput: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 46,
    gap: 10,
  },
  iconInputText: {
    flex: 1,
    fontSize: 14.5,
    fontFamily: "Inter_400Regular",
  },
  currencySymbol: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.3,
  },

  catGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  catChip: {
    paddingHorizontal: 13,
    height: 34,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  catChipText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },

  segmentedWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 999,
    borderWidth: 1,
    padding: 3,
    gap: 3,
  },
  segmentBtn: {
    flex: 1,
    height: 38,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  segmentText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },

  infoBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  infoText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    lineHeight: 18,
  },

  bottomSubmitWrap: {
    alignItems: "center",
    paddingTop: 8,
    paddingBottom: 6,
    gap: 12,
  },
  venueCard: {
    marginTop: 4,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  seatingHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  seatingModeGrid: {
    flexDirection: "row",
    gap: 8,
  },
  seatingModeCard: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    padding: 10,
    gap: 4,
  },
  seatingModeTitle: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  seatingModeSub: {
    fontSize: 10.5,
    lineHeight: 14,
    fontFamily: "Inter_400Regular",
  },
  venueSubBox: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  venueCardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  venueCardTitle: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  venueCardSub: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: "Inter_400Regular",
  },
  venueCardActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  venuePrimaryPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
  venuePrimaryPillText: {
    color: "#141108",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  venueSecondaryPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: "rgba(255,255,255,0.04)",
  },
  venueSecondaryPillText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  venueRemoveBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 10,
    height: 36,
    borderRadius: 999,
    backgroundColor: "rgba(239, 68, 68, 0.14)",
  },
  venueRemoveText: {
    color: "#FCA5A5",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  floatingErrorWrap: {
    width: "100%",
  },
  submitBtn: {
    alignSelf: "center",
    minWidth: 210,
    paddingHorizontal: 32,
    height: 50,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    shadowColor: "#000000",
    shadowOpacity: 0.36,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  submitText: {
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
  },
  draftBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  draftBannerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  draftBannerText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
    flex: 1,
  },
  draftDiscardText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  planBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  planBannerBody: {
    flex: 1,
    gap: 3,
  },
  planBannerTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  planBannerTitle: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  planBannerSub: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: "Inter_400Regular",
  },
  planBannerBtn: {
    backgroundColor: "#F5B82E",
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  planBannerBtnText: {
    color: "#141108",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  upgradePromptCard: {
    width: "100%",
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
  upgradePromptHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  upgradePromptIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  upgradePromptTitle: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  upgradePromptBody: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
  },
  upgradePromptBtn: {
    backgroundColor: "#F5B82E",
    height: 46,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  upgradePromptBtnText: {
    color: "#141108",
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
});
