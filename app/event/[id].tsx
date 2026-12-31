import { useRequireAccount } from "@/context/AccountPromptContext";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "@/utils/haptics";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  ImageBackground,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  Easing,
  Extrapolation,
  FadeInDown,
  FadeInUp,
  interpolate,
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { EventInteractions } from "@/components/EventInteractions";
import { EventLocationMapCard } from "@/components/EventLocationMapCard";
import {
  canUseLiquidGlass,
  LiquidGlassBackdrop,
  LiquidGlassGroup,
} from "@/components/LiquidGlassSurface";
import { LumaCheckoutSheet } from "@/components/ticketing/LumaCheckoutSheet";
import { Venue3DExplorerModal } from "@/components/ticketing/Venue3DExplorerModal";
import { VenueMapCanvas } from "@/components/ticketing/VenueMapCanvas";
import { useBookings } from "@/context/BookingsContext";
import {
  getEventTicketingConfig,
  lowestTierPrice,
  resolveEventTicketing,
  type EventTicketingConfig,
} from "@/services/ticketingService";
import {
  availableSeatsForItem,
  getEventVenueLayout,
  isVenueItemSoldOut,
  sanitizeVenueLayoutForCustomer,
  summarizeVenueLayout,
  type VenueItem,
  type VenueLayout,
} from "@/services/venueLayoutService";
import type { VenueSeat } from "@/types/venue";
import { resolveEffectiveItemPrice } from "@/utils/venueGeometry";
import {
  applyVenueAvailabilityPatch,
  useVenueRealtimeSync,
} from "@/services/venueRealtimeService";
import {
  EventisImpressionsIcon,
  EventisSaveIcon,
  EventisShareIcon,
} from "@/components/icons/EventisActionIcons";
import { getEventImage } from "@/constants/eventImages";
import { useEventClock } from "@/hooks/useEventClock";
import { formatEventLocation, getEventTiming } from "@/constants/eventPresentation";
import { getAccountType, useAuth } from "@/context/AuthContext";
import { useChat } from "@/context/ChatContext";
import { useFindLoveChatOptional } from "@/context/FindLoveChatContext";
import { useFindLoveDemoOptional } from "@/context/FindLoveDemoContext";
import { useEvents, useListedEvent } from "@/context/EventsContext";
import { useStories } from "@/context/StoriesContext";
import { BlurredSheetBackdrop, BlurredSheetModal } from "@/components/BlurredSheet";
import { useTheme } from "@/context/ThemeContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { useSavedOrganisers } from "@/hooks/useSavedOrganisers";
import { organiserIdFromName } from "@/services/profileService";
import { eventShareText, shareEvent } from "@/utils/shareEvent";
import { useAnalytics } from "@/context/AnalyticsContext";
import type { AnalyticsSource } from "@/services/analyticsService";
import { admissionLabel, hasTicketPrice, ticketLink } from "@/utils/admission";

function triggerLightHaptic() {
  if (Platform.OS !== "web") {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }
}

export default function EventDetailScreen() {
  const { id, source: routeSource } = useLocalSearchParams<{ id: string; source?: string }>();
  const source: AnalyticsSource = routeSource === "home" || routeSource === "category" || routeSource === "search" || routeSource === "stories" ? routeSource : "direct";
  const { records, trackEvent, foreground } = useAnalytics();
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  const colors = useColors();
  const { scheme } = useTheme();
  const styles = useMemo(() => createStyles({ ...colors, card: "#151519" }), [colors]);
  const insets = useAppSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const heroHeight = Math.round(Math.min(485, Math.max(365, windowHeight * 0.54)));
  const topBarHeight = insets.top + 60;
  const dockScrollY = Math.max(1, heroHeight - topBarHeight);
  const collapseScrollY = dockScrollY + 14;
  const scrollY = useSharedValue(0);
  const scrollViewRef = useRef<any>(null);
  const dockedShared = useSharedValue(false);
  const [isCollapsedDocked, setIsCollapsedDocked] = useState(false);
  const ambientPhase = useSharedValue(0);

  useEffect(() => {
    ambientPhase.value = withRepeat(
      withTiming(1, { duration: 12000, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
  }, [ambientPhase]);

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      const y = e.contentOffset.y;
      scrollY.value = y;
      const shouldDock = y >= collapseScrollY - 10;
      if (shouldDock !== dockedShared.value) {
        dockedShared.value = shouldDock;
        runOnJS(setIsCollapsedDocked)(shouldDock);
      }
    },
  }, [collapseScrollY]);

  const pinnedPhotoStyle = useAnimatedStyle(() => {
    const pull = scrollY.value < 0 ? -scrollY.value : 0;
    const scale = 1 + Math.min(0.18, pull / windowHeight);
    return {
      transform: [{ scale }],
    };
  }, [windowHeight]);

  // Apple Music living multi-tone banner mesh — gently zooms & breathes while adopting every color of the banner
  const ambientMeshStyle = useAnimatedStyle(() => {
    const t = ambientPhase.value;
    return {
      transform: [
        { scale: 1.36 + t * 0.08 },
        { translateX: (t - 0.5) * 18 },
        { translateY: (0.5 - t) * 12 },
      ],
    };
  });

  // Deep ambient blur fades in cleanly as the user scrolls past the hero banner
  const pinnedBlurStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [14, Math.max(80, heroHeight * 0.46)],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }), [heroHeight]);

  const heroMetaFadeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [0, dockScrollY * 0.65],
      [1, 0],
      Extrapolation.CLAMP,
    ),
  }), [dockScrollY]);

  const topBarBackdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [Math.max(0, dockScrollY - 56), collapseScrollY + 12],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }), [dockScrollY, collapseScrollY]);

  // Expanded circles inside ScrollView fade cleanly as they reach the top bar
  const expandedCirclesAnimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [Math.max(0, collapseScrollY - 40), collapseScrollY + 4],
      [1, 0],
      Extrapolation.CLAMP,
    ),
    transform: [
      {
        scale: interpolate(
          scrollY.value,
          [Math.max(0, collapseScrollY - 40), collapseScrollY + 4],
          [1, 0.92],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }), [collapseScrollY]);

  // Compacted pinned pills glide smoothly into place right beneath the top bar once circles scroll up
  const collapsedPillsAnimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [Math.max(0, collapseScrollY - 12), collapseScrollY + 24],
      [0, 1],
      Extrapolation.CLAMP,
    ),
    transform: [
      {
        translateY: interpolate(
          scrollY.value,
          [Math.max(0, collapseScrollY - 12), collapseScrollY + 24],
          [-10, 0],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }), [collapseScrollY]);

  const router = useRouter();

  const { user, toggleSaveEvent } = useAuth();
  const { bookings } = useBookings();
  const requireAccount = useRequireAccount();
  const { event, isLoading } = useListedEvent(id);
  const { events } = useEvents();
  const { collections: storyCollections } = useStories();
  const [hostAvatarFailed, setHostAvatarFailed] = useState(false);
  const [savedTicketingCfg, setSavedTicketingCfg] = useState<EventTicketingConfig | null>(null);
  const [venueLayout, setVenueLayout] = useState<VenueLayout | null>(null);
  const [previewTableId, setPreviewTableId] = useState<string | null>(null);
  const [previewSeatIds, setPreviewSeatIds] = useState<string[]>([]);
  const [previewCategoryFilter, setPreviewCategoryFilter] = useState<string | null>(null);
  const [showFullScreen3D, setShowFullScreen3D] = useState(false);
  const [showCheckoutSheet, setShowCheckoutSheet] = useState(false);

  const safeCustomerVenueLayout = useMemo(
    () => (venueLayout ? sanitizeVenueLayoutForCustomer(venueLayout) : null),
    [venueLayout],
  );
  const venueSummary = useMemo(
    () => (safeCustomerVenueLayout ? summarizeVenueLayout(safeCustomerVenueLayout) : null),
    [safeCustomerVenueLayout],
  );

  const previewVenueCategories = useMemo(() => {
    if (!safeCustomerVenueLayout) return [];
    const map = new Map<string, { name: string; minPrice: number }>();
    for (const item of safeCustomerVenueLayout.items) {
      if (!item.bookable || item.visible === false) continue;
      const cat = (item.ticketCategoryName || item.sectionName || "").trim();
      if (!cat) continue;
      const { price } = resolveEffectiveItemPrice(item, safeCustomerVenueLayout);
      const prev = map.get(cat);
      if (!prev) {
        map.set(cat, { name: cat, minPrice: price });
      } else {
        map.set(cat, { name: cat, minPrice: Math.min(prev.minPrice, price) });
      }
    }
    return Array.from(map.values());
  }, [safeCustomerVenueLayout]);

  const filteredPreviewVenueLayout = useMemo<VenueLayout | null>(() => {
    if (!safeCustomerVenueLayout) return null;
    if (!previewCategoryFilter) return safeCustomerVenueLayout;
    return {
      ...safeCustomerVenueLayout,
      items: safeCustomerVenueLayout.items.map((item) => {
        if (!item.bookable) return item;
        const cat = (item.ticketCategoryName || item.sectionName || "").trim();
        return cat === previewCategoryFilter ? item : { ...item, visible: false };
      }),
    };
  }, [safeCustomerVenueLayout, previewCategoryFilter]);

  const handlePreviewSelectItem = useCallback((item: VenueItem) => {
    if (isVenueItemSoldOut(item)) return;
    setPreviewTableId(item.id);
    setPreviewSeatIds([]);
  }, []);

  const handlePreviewToggleSeat = useCallback((item: VenueItem, seat: VenueSeat) => {
    if (isVenueItemSoldOut(item)) return;
    if (seat.status !== "available" && seat.status !== "selected") return;
    setPreviewTableId((prevTable) => {
      if (prevTable !== item.id) {
        setPreviewSeatIds([seat.id]);
        return item.id;
      }
      setPreviewSeatIds((prev) => {
        if (prev.includes(seat.id)) return prev.filter((id) => id !== seat.id);
        if (prev.length >= 10) return prev;
        return [...prev, seat.id];
      });
      return prevTable;
    });
  }, []);

  const handleClearPreviewSelection = useCallback(() => {
    setPreviewTableId(null);
    setPreviewSeatIds([]);
  }, []);

  const previewSelectionSummary = useMemo(() => {
    if (!safeCustomerVenueLayout || !previewTableId) return null;
    const item = safeCustomerVenueLayout.items.find((i) => i.id === previewTableId);
    if (!item || isVenueItemSoldOut(item)) return null;
    const { price } = resolveEffectiveItemPrice(item, safeCustomerVenueLayout);
    const cur = item.currency || event?.currency || "RWF";
    if (item.bookMode === "seat") {
      if (previewSeatIds.length === 0) return null;
      return {
        label: `${item.label} · ${previewSeatIds.length} ${previewSeatIds.length === 1 ? "seat" : "seats"}`,
        priceText: price > 0 ? `${cur} ${(price * previewSeatIds.length).toLocaleString()}` : "Free",
      };
    }
    if (item.bookMode === "table") {
      return {
        label: `${item.label} · Whole table (${item.seats} seats)`,
        priceText: price > 0 ? `${cur} ${price.toLocaleString()}` : "Free",
      };
    }
    const minGuests = Math.max(1, Math.min(item.minOccupancy ?? 1, availableSeatsForItem(item)));
    return {
      label: `${item.label} · ${minGuests}+ guests`,
      priceText: price > 0 ? `${cur} ${(price * minGuests).toLocaleString()}` : "Free",
    };
  }, [safeCustomerVenueLayout, previewTableId, previewSeatIds, event?.currency]);

  // Real-time Socket.IO availability sync for customers browsing the event page / checkout
  useVenueRealtimeSync(event?.id, {
    enabled: Boolean(event?.id && venueLayout),
    pollIntervalMs: 20_000,
    onPatch: (patch) => {
      setVenueLayout((prev) => (prev ? applyVenueAvailabilityPatch(prev, patch) : prev));
    },
    onLayoutUpdated: () => {
      if (event?.id) {
        void getEventVenueLayout(event.id).then((v) => {
          if (v) setVenueLayout(v);
        });
      }
    },
    onPollRefresh: () => {
      if (event?.id && (showCheckoutSheet || showFullScreen3D)) {
        void getEventVenueLayout(event.id).then((v) => {
          if (v) setVenueLayout(v);
        });
      }
    },
  });

  useEffect(() => {
    setPreviewTableId(null);
    setPreviewSeatIds([]);
    setPreviewCategoryFilter(null);
    setShowFullScreen3D(false);
    if (!event?.id) {
      setSavedTicketingCfg(null);
      setVenueLayout(null);
    }
  }, [event?.id]);

  // Reload ticketing config & 3D venue seating whenever the screen gains focus
  // so edits saved by the organiser appear immediately on Event Detail.
  useFocusEffect(
    useCallback(() => {
      if (!event?.id) return;
      let active = true;
      void Promise.all([
        getEventTicketingConfig(event.id),
        getEventVenueLayout(event.id),
      ]).then(([cfg, vLayout]) => {
        if (active) {
          setSavedTicketingCfg(cfg);
          setVenueLayout(vLayout);
        }
      });
      return () => {
        active = false;
      };
    }, [event?.id]),
  );

  const ticketingConfig = useMemo(
    () => (event ? resolveEventTicketing(event, savedTicketingCfg) : null),
    [event, savedTicketingCfg],
  );
  const effectiveSeatingType = useMemo(() => {
    if (savedTicketingCfg?.seatingType) return savedTicketingCfg.seatingType;
    if (safeCustomerVenueLayout && venueSummary && venueSummary.totalBookable > 0) {
      return "reserved";
    }
    return "standard";
  }, [savedTicketingCfg?.seatingType, safeCustomerVenueLayout, venueSummary]);

  const activeUserBookings = useMemo(
    () =>
      event
        ? bookings.filter((b) => b.eventId === event.id && b.status !== "cancelled")
        : [],
    [bookings, event],
  );
  const activeUserBooking = activeUserBookings[0];

  const isEventHost = Boolean(user && event?.ownerId && event.ownerId === user.id);

  const resolvedOrganizerAvatar = useMemo(() => {
    if (!event) return undefined;
    const direct = event.organizerAvatarUrl?.trim();
    if (direct) return direct;
    if (user && event.ownerId && event.ownerId === user.id) {
      const own = user.organisation?.logoUrl || user.avatarUrl;
      if (own?.trim()) return own.trim();
    }
    const normalizedName = event.organizer.trim().toLowerCase();
    const match = storyCollections.find(
      (g) =>
        (event.organisationId && g.id === event.organisationId) ||
        (event.ownerId && g.id === event.ownerId) ||
        g.organizerName.trim().toLowerCase() === normalizedName,
    );
    return match?.organizerAvatar?.trim() || undefined;
  }, [event, user, storyCollections]);

  useEffect(() => {
    setHostAvatarFailed(false);
  }, [resolvedOrganizerAvatar]);
  const { conversations, getContact, sendMessage } = useChat();

  const [showShareModal, setShowShareModal] = useState(false);
  const [showOptionsModal, setShowOptionsModal] = useState(false);
  useEffect(() => { if (!user) { setShowShareModal(false); setShowOptionsModal(false); } }, [user?.id]);
  const [reportState, setReportState] = useState<"idle" | "reported">("idle");

  const [chatSearch, setChatSearch] = useState("");
  const [sentChatIds, setSentChatIds] = useState<Record<string, boolean>>({});
  const [copyFeedback, setCopyFeedback] = useState(false);
  const [sendingAll, setSendingAll] = useState(false);
  const [shareError, setShareError] = useState("");
  const saving = useRef(false);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);

  // Featured & related events (prioritize same category or popular, excluding current event)
  const featuredEvents = useMemo(() => {
    if (!event) return [];
    const others = events.filter((e) => e.id !== event.id);
    const sameCategory = others.filter((e) => e.category === event.category);
    const otherCategories = others.filter((e) => e.category !== event.category);
    // Up to 6 related events for the smooth horizontal swipe carousel
    return [...sameCategory, ...otherCategories].slice(0, 6);
  }, [events, event]);
  useEffect(() => {
    if (!event || !focused || !foreground || showShareModal || showOptionsModal) return;
    trackEvent(event, "detail_view", source);
  }, [event, focused, foreground, trackEvent, source, showShareModal, showOptionsModal]);
  const isSaved = user?.savedEvents.includes(id ?? "") ?? false;
  const palette = { accent: colors.primary };
  const now = useEventClock();
  const timing = event ? getEventTiming(event, now) : null;

  // Saving organisers is deferred to a future release (kept disabled in UI for now).
  const savedOrganisers = useSavedOrganisers({ active: false });
  const [saveOrganiserError, setSaveOrganiserError] = useState<string | null>(null);
  const organiserId = event ? organiserIdFromName(event.organizer) : "";
  const isOrganiserSaved = savedOrganisers.isSaved(organiserId);

  const openOrganiser = useCallback(() => {
    if (!event) return;
    router.push({ pathname: "/organiser-profile/[id]", params: { id: organiserId, name: event.organizer } } as never);
  }, [event, organiserId, router]);

  const toggleSaveOrganiser = useCallback(async () => {
    if (!event) return;
    if (!requireAccount("save")) return;
    Haptics.selectionAsync();
    setSaveOrganiserError(await savedOrganisers.toggle({ id: organiserId, name: event.organizer, location: event.city }));
  }, [event, savedOrganisers, organiserId, requireAccount]);

  // Actions
  const handleSave = useCallback(async () => {
    if (!event || saving.current || !requireAccount("save")) return;
    saving.current = true;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      if (await toggleSaveEvent(event.id)) trackEvent(event, isSaved ? "unsave" : "save", "details");
    } finally { saving.current = false; }
  }, [event, toggleSaveEvent, isSaved, trackEvent, requireAccount]);

  const handleOpenShare = useCallback(() => {
    if (!requireAccount("share")) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setChatSearch("");
    setShowShareModal(true);
  }, [requireAccount]);

  const handleCopyLink = useCallback(async () => {
    if (!requireAccount("share")) return;
    if (!event) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await Clipboard.setStringAsync(`https://eventis.app/event/${event.id}`);
    trackEvent(event, "link_copy", "details");
    setCopyFeedback(true);
    setTimeout(() => setCopyFeedback(false), 2000);
  }, [event, trackEvent, requireAccount]);

  const handleNativeShare = useCallback(() => {
    if (!requireAccount("share")) return;
    if (!event) return;
    setShowShareModal(false);
    // Let the share-sheet modal finish its dismiss animation before handing off
    // to the native share Intent — firing it in the same tick races the modal's
    // closing window transition on Android release builds and gets swallowed.
    setTimeout(async () => {
      if (await shareEvent(event)) trackEvent(event, "share", "details");
    }, 300);
  }, [event, trackEvent, requireAccount]);

  const handleSendToChat = useCallback(
    async (convId: string) => {
      if (!event || sentChatIds[convId]) return;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setSentChatIds((prev) => ({ ...prev, [convId]: true }));
      const shareText = eventShareText(event);
      try {
        setShareError("");
        await sendMessage(convId, shareText);
        trackEvent(event, "share", "details");
      } catch {
        setSentChatIds((prev) => ({ ...prev, [convId]: false }));
        setShareError("Couldn't send this event. Please try again.");
      }
    },
    [event, sendMessage, sentChatIds, trackEvent]
  );

  const findLoveChat = useFindLoveChatOptional();
  const findLoveDemo = useFindLoveDemoOptional();
  const loveConnections = findLoveDemo?.connections ?? [];

  const handleSendToFindLove = useCallback(
    async (profileId: string) => {
      const key = `love:${profileId}`;
      if (!event || !findLoveChat || sentChatIds[key]) return;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setSentChatIds((prev) => ({ ...prev, [key]: true }));
      const shareText = eventShareText(event);
      try {
        setShareError("");
        await findLoveChat.sendMessage(profileId, { kind: "text", text: shareText });
        trackEvent(event, "share", "details");
      } catch {
        setSentChatIds((prev) => ({ ...prev, [key]: false }));
        setShareError("Couldn't send this event to FindLove. Please try again.");
      }
    },
    [event, findLoveChat, sentChatIds, trackEvent]
  );

  const handleSendToAllChats = useCallback(async () => {
    if (!event || !conversations.length || sendingAll) return;
    setSendingAll(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const shareText = eventShareText(event);
    try {
      setShareError("");
      for (const conv of conversations) {
        if (sentChatIds[conv.id]) continue;
        await sendMessage(conv.id, shareText);
        setSentChatIds((prev) => ({ ...prev, [conv.id]: true }));
        trackEvent(event, "share", "details");
      }
    } catch { setShareError("Some events couldn't be sent. Try again to send the remaining ones."); }
    finally { setSendingAll(false); }
  }, [conversations, sendingAll, event, sendMessage, sentChatIds, trackEvent]);

  const handleShareToChat = useCallback(() => {
    if (!event) return;
    setShowShareModal(false);
    router.push({
      pathname: "/chat",
      params: { eventId: event.id, eventTitle: event.title },
    } as never);
  }, [event, router]);

  const handleReport = useCallback(() => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    setReportState("reported");
    setTimeout(() => {
      setShowOptionsModal(false);
      setReportState("idle");
    }, 1600);
  }, []);

  const openMaps = useCallback(async () => {
    if (!event) return;
    const query = encodeURIComponent(`${formatEventLocation(event)}`);
    try {
      await Linking.openURL(`https://maps.google.com/?q=${query}`);
      trackEvent(event, "directions_click", "details");
    } catch { /* An unavailable maps app isn't a completed action. */ }
  }, [event, trackEvent, requireAccount]);

  // Paid entry: supports Luma in-app checkout by default, or external organiser link when configured.
  const ticketUrl = event && timing?.kind !== "ended" ? ticketLink(event) : undefined;
  const useInAppTicketing = Boolean(
    event &&
      timing?.kind !== "ended" &&
      ticketingConfig &&
      ((event.isPaid && ticketingConfig.mode === "in_app") ||
        (!event.isPaid && ticketingConfig.rsvpEnabled)),
  );
  const useExternalTicketing = Boolean(
    !useInAppTicketing && ticketUrl,
  );
  const startingTierPrice = ticketingConfig ? lowestTierPrice(ticketingConfig) : null;
  const isPaidTicket = Boolean(
    event &&
      event.isPaid &&
      (startingTierPrice === null || startingTierPrice > 0),
  );
  const displayTicketPrice =
    event && event.isPaid
      ? startingTierPrice && startingTierPrice > 0
        ? ticketingConfig && ticketingConfig.tiers.length > 1
          ? `From ${event.currency} ${startingTierPrice.toLocaleString()}`
          : `${event.currency} ${startingTierPrice.toLocaleString()}`
        : admissionLabel(event)
      : "Free";

  const openLumaCheckout = useCallback(() => {
    if (!requireAccount("book")) return;
    if (!event || getEventTiming(event).kind === "ended") return;
    triggerLightHaptic();
    setShowCheckoutSheet(true);
  }, [event, requireAccount]);

  const openUserTicket = useCallback(() => {
    if (!activeUserBooking) return;
    triggerLightHaptic();
    router.push({ pathname: "/ticket/[id]", params: { id: activeUserBooking.id } } as any);
  }, [activeUserBooking, router]);

  const openGuestManager = useCallback(() => {
    if (!event) return;
    triggerLightHaptic();
    router.push({ pathname: "/business/guests/[id]", params: { id: event.id } } as any);
  }, [event, router]);

  const openTickets = useCallback(async () => {
    if (!requireAccount("book")) return;
    if (!event || !ticketUrl || getEventTiming(event).kind === "ended") return;
    try {
      await Linking.openURL(ticketUrl);
      trackEvent(event, "website_click", "details");
    } catch { /* Only record successful hand-offs. */ }
  }, [event, ticketUrl, trackEvent, requireAccount]);

  const openWebsite = useCallback(async () => {
    if (!event?.organizerWebsite || (event.isPaid && getEventTiming(event).kind === "ended")) return;
    try {
      await Linking.openURL(event.organizerWebsite);
      trackEvent(event, "website_click", "details");
    } catch { /* Only record successful hand-offs. */ }
  }, [event, trackEvent, requireAccount]);

  const filteredConversations = useMemo(() => {
    if (!chatSearch.trim()) return conversations;
    const q = chatSearch.toLowerCase();
    return conversations.filter((c) => {
      const contact = getContact(c.contactId);
      return (
        contact?.name.toLowerCase().includes(q) ||
        contact?.headline.toLowerCase().includes(q) ||
        c.lastMessage.toLowerCase().includes(q)
      );
    });
  }, [conversations, chatSearch, getContact]);

  const filteredLoveConnections = useMemo(() => {
    if (!chatSearch.trim()) return loveConnections;
    const q = chatSearch.toLowerCase();
    return loveConnections.filter(
      (p) =>
        p.username.toLowerCase().includes(q) ||
        (p.city ?? "").toLowerCase().includes(q) ||
        (p.neighborhood ?? "").toLowerCase().includes(q),
    );
  }, [loveConnections, chatSearch]);

  if (!event || !timing) {
    return (
      <View style={[styles.notFound, { backgroundColor: colors.background }]}>
        {isLoading ? (
          <ActivityIndicator color={colors.primary} size="large" />
        ) : (
          <>
            <View style={[styles.notFoundIconCircle, { backgroundColor: colors.glass }]}>
              <Ionicons name="calendar-outline" size={32} color={colors.mutedForeground} />
            </View>
            <Text style={[styles.notFoundText, { color: colors.foreground }]}>Event not found</Text>
            <Text style={[styles.notFoundSub, { color: colors.mutedForeground }]}>
              This event may have been removed or is no longer accessible.
            </Text>
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              style={[styles.notFoundBtn, { backgroundColor: colors.primary }]}
            >
              <Text style={[styles.notFoundBtnText, { color: colors.primaryForeground }]}>Go back</Text>
            </Pressable>
          </>
        )}
      </View>
    );
  }

  const localViewCount = records.filter(
    (record) => record.entityType === "event" && record.entityId === event.id && record.type === "detail_view",
  ).length;
  const viewsCount = event.ownerId
    ? Math.max(event.viewCount ?? 0, localViewCount)
    : localViewCount;
  const formattedViews =
    viewsCount >= 1000
      ? `${(viewsCount / 1000).toFixed(viewsCount >= 10000 ? 0 : 1)}K`
      : String(viewsCount);

  const instructions = (event.instructions ?? []).map((item) => item.trim()).filter(Boolean);
  // Free entry, a paid event with its ticket price, or paid entry whose price is set on the ticket page.
  const ticketPriced = hasTicketPrice(event);
  const price = admissionLabel(event);

  const isLongDescription = event.description.length > 220;
  const webBlurStyle =
    Platform.OS === "web"
      ? ({
          backdropFilter: "blur(28px) saturate(1.5)",
          WebkitBackdropFilter: "blur(28px) saturate(1.5)",
        } as any)
      : null;

  return (
    <View style={[styles.root, { backgroundColor: "#000000" }]}>
      {/* LAYER 1: EVENT BANNER BACKDROP — recognizable banner with slight clean blur at rest, deepening on scroll */}
      <Animated.View
        pointerEvents="none"
        style={[styles.pinnedPhotoLayer, pinnedPhotoStyle]}
      >
        {/* Single-layer event banner at 1x scale with a very subtle light blur */}
        <Image
          source={getEventImage(event.image)}
          style={styles.heroBannerImg}
          resizeMode="cover"
          blurRadius={Platform.OS === "ios" ? 3 : 1}
        />

        {/* Minimal scrim — keeps the event banner bright and clear */}
        <LinearGradient
          colors={[
            "rgba(8,8,10,0.14)",
            "rgba(8,8,10,0.0)",
            "rgba(8,8,10,0.0)",
            "rgba(8,8,10,0.08)",
            "rgba(8,8,10,0.18)",
          ]}
          locations={[0, 0.24, 0.52, 0.78, 1]}
          style={StyleSheet.absoluteFill}
        />

        {/* Deep living banner color wash that takes over smoothly as you scroll */}
        <Animated.View style={[styles.pinnedBlurLayer, pinnedBlurStyle]}>
          <Animated.Image
            source={getEventImage(event.image)}
            style={[styles.heroBannerImg, ambientMeshStyle]}
            resizeMode="cover"
            blurRadius={Platform.OS === "ios" ? 56 : 36}
          />
          <View style={styles.pinnedBlurTint} />
        </Animated.View>
      </Animated.View>

      {/* LAYER 2: FULL-SCREEN SCROLLVIEW (content scrolls UP right over the full-screen blurred photo) */}
      <Animated.ScrollView
        ref={scrollViewRef}
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 112 },
        ]}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={onScroll}
      >
        {/* Transparent Hero Window — showcases the full-screen photo & carries badges/title up on scroll */}
        <View style={[styles.heroSpacer, { height: heroHeight }]}>
          <Animated.View style={[styles.heroBottomWrap, heroMetaFadeStyle]}>
            {/* Badges Row */}
            <View style={styles.badgeRow}>
              {/* Timing badge */}
              <View
                style={[
                  styles.statusBadge,
                  timing.kind === "live"
                    ? styles.liveBadge
                    : { backgroundColor: "rgba(255,255,255,0.14)" },
                ]}
              >
                {timing.kind === "live" && <View style={styles.livePulseDot} />}
                <Text style={styles.statusBadgeText}>
                  {timing.kind === "live" ? "LIVE NOW" : timing.label.toUpperCase()}
                </Text>
              </View>

              {/* Category Pill */}
              <View style={styles.heroGlassPill}>
                <Text style={styles.heroGlassPillText}>{event.category}</Text>
              </View>

              {/* Price Indicator */}
              <View style={[styles.heroGlassPill, styles.heroPricePill]}>
                <Text style={[styles.heroGlassPillText, { color: "#FFFFFF" }]}>{price}</Text>
              </View>
            </View>

            {/* Event Title */}
            <Text style={styles.heroTitle} numberOfLines={2}>{event.title}</Text>
          </Animated.View>
        </View>

        {/* TRANSLUCENT CONTENT FLOW — floats over the full-screen blurred photo */}
        <View
          style={[
            styles.contentSheet,
            {
              minHeight: Math.max(480, windowHeight - topBarHeight),
            },
          ]}
        >
          {/* SEPARATE FROSTED CIRCULAR ACTIONS (Directions, Share, Host) — scroll up & morph into collapsed top pills */}
          <Animated.View style={[styles.quickCirclesSection, expandedCirclesAnimStyle]}>
            <View style={styles.quickCirclesRow}>
              <Pressable
                onPress={() => {
                  triggerLightHaptic();
                  void openMaps();
                }}
                style={({ pressed }) => [
                  styles.quickCircleAction,
                  pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Get directions"
              >
                <View style={[styles.quickCircleBtn, webBlurStyle]}>
                  {Platform.OS === "ios" ? (
                    <BlurView tint="dark" intensity={50} style={StyleSheet.absoluteFill} pointerEvents="none" />
                  ) : null}
                  <Ionicons name="navigate-outline" size={18} color="#FFFFFF" />
                </View>
                <Text style={styles.quickCircleLabel} numberOfLines={1}>Directions</Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  triggerLightHaptic();
                  handleOpenShare();
                }}
                style={({ pressed }) => [
                  styles.quickCircleAction,
                  pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Share event"
              >
                <View style={[styles.quickCircleBtn, webBlurStyle]}>
                  {Platform.OS === "ios" ? (
                    <BlurView tint="dark" intensity={50} style={StyleSheet.absoluteFill} pointerEvents="none" />
                  ) : null}
                  <EventisShareIcon size={18} color="#FFFFFF" />
                </View>
                <Text style={styles.quickCircleLabel} numberOfLines={1}>Share</Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  triggerLightHaptic();
                  openOrganiser();
                }}
                style={({ pressed }) => [
                  styles.quickCircleAction,
                  pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
                ]}
                accessibilityRole="button"
                accessibilityLabel="View host"
              >
                <View style={[styles.quickCircleBtn, webBlurStyle]}>
                  {Platform.OS === "ios" ? (
                    <BlurView tint="dark" intensity={50} style={StyleSheet.absoluteFill} pointerEvents="none" />
                  ) : null}
                  <Ionicons name="person-outline" size={18} color="#FFFFFF" />
                </View>
                <Text style={styles.quickCircleLabel} numberOfLines={1}>Host</Text>
              </Pressable>
            </View>
          </Animated.View>

          {/* MAIN CONTENT BODY */}
          <Animated.View
            entering={Platform.OS !== "web" ? FadeInDown.delay(140).springify() : undefined}
            style={styles.contentContainer}
          >
          {/* CLEAN ENGAGEMENT ROW: Like, Comment & Impressions */}
          <View style={styles.socialBar}>
            <EventInteractions
              event={
                resolvedOrganizerAvatar
                  ? { ...event, organizerAvatarUrl: resolvedOrganizerAvatar }
                  : event
              }
              viewer={user}
            />
            <View
              style={styles.impressionsBadge}
              accessibilityLabel={`${formattedViews} views`}
            >
              <EventisImpressionsIcon size={18} color="rgba(255, 255, 255, 0.86)" />
              <Text style={styles.impressionsCount}>{formattedViews}</Text>
            </View>
          </View>

          {/* SECTION: SCHEDULE & ADMISSION (Open-canvas, box-free, bare icons matching Apple Music / Luma) */}
          <View style={styles.openSectionHeader}>
            <Text style={styles.openSectionEyebrow}>Details</Text>
            <View style={styles.openSectionHairline} />
          </View>

          <View style={styles.openSpecList}>
            {/* Row 1: Date & Time */}
            <View style={styles.specRow}>
              <Ionicons
                name="calendar-outline"
                size={20}
                color="#64B5FF"
                style={styles.specBareIcon}
              />
              <View style={styles.specInfoCol}>
                <Text style={styles.specMainText}>
                  {event.endDate && event.endDate !== event.date
                    ? `${formatFullDate(event.date)} – ${formatFullDate(event.endDate)}`
                    : formatFullDate(event.date)}
                </Text>
                <Text style={styles.specSubText}>
                  {event.time} {event.endTime ? `– ${event.endTime}` : "onwards"} · {timing.label}
                </Text>
              </View>
            </View>

            {/* Row 2: Admission & Tickets */}
            <View style={[styles.specRow, styles.specRowLast]}>
              <Ionicons
                name={activeUserBooking ? "qr-code-outline" : "ticket-outline"}
                size={20}
                color="#64B5FF"
                style={styles.specBareIcon}
              />
              <View style={styles.specInfoCol}>
                <Text style={styles.specMainText} testID="admission-label">
                  {activeUserBooking
                    ? "You're going"
                    : event.isPaid
                      ? displayTicketPrice
                      : "Free entry"}
                </Text>
                <Text style={styles.specSubText}>
                  {timing.kind === "ended"
                    ? "This event has ended"
                    : activeUserBooking
                      ? activeUserBookings.length > 1
                        ? `${activeUserBookings.length} individual passes · ${activeUserBookings.map((b) => b.attendeeName || "Guest").slice(0, 2).join(", ")}${activeUserBookings.length > 2 ? ` +${activeUserBookings.length - 2}` : ""}`
                        : `${activeUserBooking.attendeeName ? `${activeUserBooking.attendeeName} · ` : ""}${activeUserBooking.tierName ?? (activeUserBooking.isPaid ? "Pass" : "RSVP")} · ${activeUserBooking.ticketCode}`
                      : useInAppTicketing
                        ? event.isPaid
                          ? venueLayout && effectiveSeatingType !== "standard"
                            ? `${effectiveSeatingType === "mixed" ? "Mixed seating (Reserved 3D + GA)" : "Reserved seating"} · ${venueLayout.name} (${summarizeVenueLayout(venueLayout).availableTables} open)`
                            : `${ticketingConfig && ticketingConfig.tiers.length > 1 ? `${ticketingConfig.tiers.length} ticket tiers · ` : ""}MTN MoMo & Airtel Money · Instant QR pass`
                          : "1-tap RSVP · Instant digital QR pass"
                        : event.isPaid
                          ? ticketPriced
                            ? "Buy tickets on the organiser's page"
                            : "Price on the organiser's ticket page"
                          : "Open admission · No ticket needed"}
                </Text>
                {timing.kind !== "ended" &&
                ((activeUserBooking && event.isPaid && useInAppTicketing) || isEventHost) ? (
                  <View style={styles.ticketActionRow}>
                    {activeUserBooking && event.isPaid && useInAppTicketing ? (
                      <Pressable
                        onPress={openLumaCheckout}
                        accessibilityRole="button"
                        accessibilityLabel="Book another ticket for someone else"
                        style={({ pressed }) => [styles.hostGuestsBtn, { opacity: pressed ? 0.82 : 1 }]}
                      >
                        <Ionicons name="person-add-outline" size={14} color="#64B5FF" />
                        <Text style={styles.hostGuestsBtnText}>Book for another</Text>
                      </Pressable>
                    ) : null}

                    {isEventHost ? (
                      <Pressable
                        onPress={openGuestManager}
                        accessibilityRole="button"
                        accessibilityLabel="Open guest list and QR check-in scanner"
                        style={({ pressed }) => [styles.hostGuestsBtn, { opacity: pressed ? 0.82 : 1 }]}
                      >
                        <Ionicons name="scan-outline" size={14} color="#64B5FF" />
                        <Text style={styles.hostGuestsBtnText}>Guests & Check-in</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : timing.kind === "ended" && isEventHost ? (
                  <Pressable
                    onPress={openGuestManager}
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.hostGuestsBtn, { marginTop: 10, opacity: pressed ? 0.82 : 1 }]}
                  >
                    <Ionicons name="people-outline" size={14} color="#64B5FF" />
                    <Text style={styles.hostGuestsBtnText}>View guest list</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          </View>

          {/* SECTION: INTERACTIVE 3D VENUE SEAT PICKER (Reserved & Mixed seating) */}
          {effectiveSeatingType !== "standard" &&
          safeCustomerVenueLayout &&
          filteredPreviewVenueLayout &&
          venueSummary &&
          venueSummary.totalBookable > 0 &&
          timing.kind !== "ended" ? (
            <View style={styles.venuePreviewSection}>
              <View style={styles.venuePreviewHeader}>
                <View style={{ flex: 1, gap: 3 }}>
                  <View style={styles.venuePreviewEyebrowRow}>
                    <Ionicons name="cube-outline" size={12} color="#64B5FF" />
                    <Text style={styles.venuePreviewEyebrow}>
                      {effectiveSeatingType === "mixed"
                        ? "MIXED SEATING · RESERVED + GA"
                        : "RESERVED SEATING · 3D VENUE"}
                    </Text>
                  </View>
                  <Text style={styles.venuePreviewTitle} numberOfLines={1}>
                    {safeCustomerVenueLayout.name}
                  </Text>
                  <Text style={styles.venuePreviewSub}>
                    {venueSummary.availableSeats.toLocaleString()} seats available · {venueSummary.availableTables} of {venueSummary.totalBookable} open
                    {venueSummary.lowestPrice ? ` · From ${event.currency || "RWF"} ${venueSummary.lowestPrice.toLocaleString()}` : ""}
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    triggerLightHaptic();
                    setShowFullScreen3D(true);
                  }}
                  style={({ pressed }) => [styles.venuePreviewExpandBtn, pressed && { opacity: 0.82 }]}
                  accessibilityRole="button"
                  accessibilityLabel="Expand 3D venue seat picker to full screen"
                >
                  <Ionicons name="expand-outline" size={14} color="#FFFFFF" />
                  <Text style={styles.venuePreviewExpandText}>Full Screen</Text>
                </Pressable>
              </View>

              {effectiveSeatingType === "mixed" &&
              ticketingConfig &&
              ticketingConfig.tiers.length > 0 ? (
                <View style={styles.mixedGaBanner}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.mixedGaTitle}>
                      General Admission also available
                    </Text>
                    <Text style={styles.mixedGaSub} numberOfLines={1}>
                      {ticketingConfig.tiers
                        .slice(0, 3)
                        .map((t) =>
                          t.price > 0
                            ? `${t.name} (${t.currency || event.currency || "RWF"} ${t.price.toLocaleString()})`
                            : t.name,
                        )
                        .join(" · ")}
                    </Text>
                  </View>
                  <Pressable
                    onPress={openLumaCheckout}
                    style={({ pressed }) => [styles.mixedGaBtn, pressed && { opacity: 0.84 }]}
                    accessibilityRole="button"
                  >
                    <Text style={styles.mixedGaBtnText}>GA Tickets</Text>
                  </Pressable>
                </View>
              ) : null}

              {previewVenueCategories.length > 1 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.venueZoneFilterRow}
                >
                  <Pressable
                    onPress={() => {
                      triggerLightHaptic();
                      setPreviewCategoryFilter(null);
                    }}
                    style={[
                      styles.venueZoneChip,
                      previewCategoryFilter === null && styles.venueZoneChipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.venueZoneChipText,
                        previewCategoryFilter === null && styles.venueZoneChipTextActive,
                      ]}
                    >
                      All zones
                    </Text>
                  </Pressable>
                  {previewVenueCategories.map((cat) => {
                    const active = previewCategoryFilter === cat.name;
                    return (
                      <Pressable
                        key={cat.name}
                        onPress={() => {
                          triggerLightHaptic();
                          setPreviewCategoryFilter(active ? null : cat.name);
                        }}
                        style={[
                          styles.venueZoneChip,
                          active && styles.venueZoneChipActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.venueZoneChipText,
                            active && styles.venueZoneChipTextActive,
                          ]}
                        >
                          {cat.name}
                          {cat.minPrice > 0 ? ` · ${event.currency || "RWF"} ${cat.minPrice.toLocaleString()}` : ""}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              ) : null}

              {showFullScreen3D || showCheckoutSheet ? (
                <View style={styles.venuePreviewPaused}>
                  <Ionicons name="cube-outline" size={26} color="#64B5FF" />
                  <Text style={styles.venuePreviewPausedText}>
                    3D Seat Picker active
                  </Text>
                </View>
              ) : (
                <VenueMapCanvas
                  layout={filteredPreviewVenueLayout}
                  mode="select"
                  selectedId={previewTableId}
                  pickedSeatIds={previewSeatIds}
                  onSelectItem={handlePreviewSelectItem}
                  onSelectSeat={handlePreviewToggleSeat}
                  onExpand3D={() => setShowFullScreen3D(true)}
                  confirmSelection
                  showGestureHint
                  legendVariant="compact"
                  height={360}
                  showLegend
                />
              )}

              {previewSelectionSummary ? (
                <View style={styles.venueSelectedTray}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.venueSelectedLabel} numberOfLines={1}>
                      {previewSelectionSummary.label}
                    </Text>
                    <Text style={styles.venueSelectedPrice}>
                      {previewSelectionSummary.priceText}
                    </Text>
                  </View>
                  <Pressable
                    onPress={handleClearPreviewSelection}
                    style={({ pressed }) => [styles.venueSelectedClearBtn, pressed && { opacity: 0.78 }]}
                    accessibilityRole="button"
                    accessibilityLabel="Clear selected seat"
                  >
                    <Ionicons name="close" size={16} color="rgba(255,255,255,0.78)" />
                  </Pressable>
                  <Pressable
                    onPress={openLumaCheckout}
                    style={({ pressed }) => [styles.venuePreviewCta, pressed && { opacity: 0.88 }]}
                    accessibilityRole="button"
                  >
                    <Ionicons name="ticket" size={14} color="#FFFFFF" />
                    <Text style={styles.venuePreviewCtaText}>Continue</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* SECTION: LOCATION & MAP CARD (Luma-style open header + rounded street map card) */}
          <View style={styles.locationMapSectionWrap}>
            <EventLocationMapCard
              location={event.location}
              city={event.city}
              fullAddress={formatEventLocation(event)}
              accentColor={colors.primary}
              onPress={openMaps}
            />
          </View>

          {/* SECTION: HOSTED BY ORGANIZER (Open-canvas Luma / Apple Music layout) */}
          <View style={styles.openSectionBlock}>
            <View style={styles.openSectionHeaderRow}>
              <Text style={styles.openSectionEyebrow}>Host</Text>
              <Pressable
                onPress={openOrganiser}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`View ${event.organizer}'s profile`}
                style={({ pressed }) => [pressed && { opacity: 0.7 }]}
              >
                <Text style={styles.openSectionAction}>View profile</Text>
              </Pressable>
            </View>
            <View style={styles.openSectionHairline} />

            <View style={styles.organizerBlock}>
              <View style={styles.organizerHeaderRow}>
                <Pressable
                  style={({ pressed }) => [styles.organizerIdentityTap, { opacity: pressed ? 0.75 : 1 }]}
                  onPress={openOrganiser}
                  accessibilityRole="button"
                  accessibilityLabel={`View ${event.organizer}'s organiser page`}
                >
                  <View style={[styles.organizerAvatar, { backgroundColor: palette.accent }]}>
                    {resolvedOrganizerAvatar && !hostAvatarFailed ? (
                      <Image
                        source={{ uri: resolvedOrganizerAvatar }}
                        style={styles.organizerAvatarImg}
                        resizeMode="cover"
                        onError={() => setHostAvatarFailed(true)}
                      />
                    ) : (
                      <Text style={styles.organizerAvatarLetter}>
                        {event.organizer.charAt(0).toUpperCase()}
                      </Text>
                    )}
                  </View>
                  <View style={styles.organizerMetaCol}>
                    <View style={styles.organizerNameRow}>
                      <Text style={styles.organizerName} numberOfLines={1}>
                        {event.organizer}
                      </Text>
                      <MaterialIcons name="verified" size={16} color={colors.primary} />
                    </View>
                    <Text style={styles.organizerRole} numberOfLines={1}>
                      Verified organiser
                    </Text>
                  </View>
                </Pressable>

                {/* Optional host website icon */}
                <View style={styles.organizerIconActions}>
                  {event.organizerWebsite && (!event.isPaid || timing.kind !== "ended") ? (
                    <Pressable
                      hitSlop={8}
                      style={({ pressed }) => [styles.organizerBareIconBtn, pressed && { opacity: 0.65 }]}
                      onPress={openWebsite}
                      accessibilityRole="button"
                      accessibilityLabel="Visit organizer website"
                    >
                      <Ionicons name="globe-outline" size={20} color="rgba(255,255,255,0.82)" />
                    </Pressable>
                  ) : null}
                </View>
              </View>
              {saveOrganiserError ? (
                <Text style={styles.organizerError} accessibilityLiveRegion="polite">
                  {saveOrganiserError}
                </Text>
              ) : null}
            </View>
          </View>

          {/* SECTION: ABOUT THIS EVENT (Open editorial typography right on the banner's glowing canvas) */}
          <View style={styles.openSectionBlock}>
            <View style={styles.openSectionHeader}>
              <Text style={styles.openSectionEyebrow}>About event</Text>
              <View style={styles.openSectionHairline} />
            </View>

            <View style={styles.aboutBlock}>
              <Text
                style={styles.storyText}
                numberOfLines={descriptionExpanded ? undefined : 5}
              >
                {event.description}
              </Text>

              {isLongDescription && (
                <Pressable
                  onPress={() => setDescriptionExpanded((prev) => !prev)}
                  style={styles.readMoreBtn}
                  hitSlop={8}
                  accessibilityRole="button"
                >
                  <Text style={styles.readMoreText}>
                    {descriptionExpanded ? "Show less" : "Read more"}
                  </Text>
                  <Ionicons
                    name={descriptionExpanded ? "chevron-up" : "chevron-down"}
                    size={14}
                    color="#64B5FF"
                  />
                </Pressable>
              )}

              {/* Tags Badges */}
              {event.tags?.length ? (
                <View style={styles.tagGrid}>
                  {event.tags.map((tag) => (
                    <View key={tag} style={styles.tagPill}>
                      <Text style={styles.tagPillText}>#{tag.replace(/\s+/g, "")}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          </View>

          {/* SECTION: GOOD TO KNOW / BEFORE YOU GO */}
          {instructions.length > 0 && (
            <View style={styles.openSectionBlock}>
              <View style={styles.openSectionHeader}>
                <Text style={styles.openSectionEyebrow}>Before you go</Text>
                <View style={styles.openSectionHairline} />
              </View>

              <View style={styles.guidelinesBlock}>
                {instructions.map((item, idx) => (
                  <View
                    key={item}
                    style={[
                      styles.guidelineRow,
                      idx < instructions.length - 1 && styles.guidelineRowBorder,
                    ]}
                  >
                    <Ionicons name="checkmark-circle-outline" size={18} color="#64B5FF" style={{ marginTop: 1 }} />
                    <Text style={styles.guidelineText}>{item}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}
          {/* SECTION: FEATURED & RELATED EVENTS (Smooth horizontal swipe carousel) */}
          {featuredEvents.length > 0 && (
            <View style={styles.openSectionBlock}>
              <View style={styles.openSectionHeader}>
                <Text style={styles.openSectionEyebrow}>More events you may like</Text>
                <View style={styles.openSectionHairline} />
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                decelerationRate="fast"
                snapToInterval={188}
                snapToAlignment="start"
                style={styles.featuredCarousel}
                contentContainerStyle={styles.featuredCarouselContent}
              >
                {featuredEvents.map((item) => (
                  <Pressable
                    key={item.id}
                    style={({ pressed }) => [
                      styles.featuredGridCard,
                      pressed && { opacity: 0.88, transform: [{ scale: 0.97 }] },
                    ]}
                    onPress={() => router.push({ pathname: "/event/[id]", params: { id: item.id, source: "event_detail" } })}
                    accessibilityRole="button"
                    accessibilityLabel={`View ${item.title}`}
                  >
                    <Image
                      source={getEventImage(item.image)}
                      style={styles.featuredFullImage}
                      resizeMode="cover"
                    />
                    <LinearGradient
                      pointerEvents="none"
                      colors={["rgba(8,8,10,0.22)", "rgba(8,8,10,0.04)", "rgba(8,8,10,0.58)", "rgba(8,8,10,0.92)"]}
                      locations={[0, 0.36, 0.68, 1]}
                      style={StyleSheet.absoluteFill}
                    />

                    <View style={styles.featuredTopRow}>
                      <View style={styles.featuredMiniPrice}>
                        <Text style={[styles.featuredMiniPriceText, { color: "#FFFFFF" }]} numberOfLines={1}>
                          {admissionLabel(item)}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.featuredCardBody}>
                      <Text style={[styles.featuredDateText, { color: "#64B5FF" }]} numberOfLines={1}>
                        {formatDate(item.date)} · {item.time}
                      </Text>
                      <Text style={styles.featuredCardTitle} numberOfLines={2}>
                        {item.title}
                      </Text>
                      <View style={styles.featuredLocationRow}>
                        <Ionicons name="location-outline" size={11} color="rgba(255,255,255,0.75)" />
                        <Text style={styles.featuredLocationText} numberOfLines={1}>
                          {item.city || item.location}
                        </Text>
                      </View>
                    </View>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          )}
          </Animated.View>
        </View>
      </Animated.ScrollView>

      {/* SINGLE SEAMLESS DOCKED TOP-BAR VEIL (soft translucent shade behind top nav + collapsed pills) */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.dockedHeaderVeil,
          { height: topBarHeight + 52 },
          topBarBackdropStyle,
        ]}
      >
        <LinearGradient
          colors={["rgba(8,8,10,0.66)", "rgba(8,8,10,0.44)", "rgba(8,8,10,0.16)", "rgba(8,8,10,0)"]}
          locations={[0, 0.56, 0.84, 1]}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      {/* COLLAPSED / COMPACTED PINNED PILLS (glide in beneath top bar once the big circles scroll away) */}
      <Animated.View
        pointerEvents={isCollapsedDocked ? "box-none" : "none"}
        style={[
          styles.collapsedPillsHost,
          { top: topBarHeight },
          collapsedPillsAnimStyle,
        ]}
      >
        <LiquidGlassGroup spacing={8} style={styles.collapsedPillsRow}>
          <Pressable
            onPress={() => {
              triggerLightHaptic();
              void openMaps();
            }}
            style={({ pressed }) => [
              styles.collapsedPillBtn,
              canUseLiquidGlass() && { backgroundColor: "transparent", borderWidth: 0 },
              webBlurStyle,
              pressed && { opacity: 0.78, transform: [{ scale: 0.95 }] },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Get directions"
          >
            <LiquidGlassBackdrop
              glassStyle="regular"
              interactive
              colorScheme="dark"
              borderRadius={999}
              fallbackIntensity={45}
              fallbackTintColor="rgba(18, 18, 24, 0.36)"
            />
            <Ionicons name="navigate-outline" size={14} color="#FFFFFF" />
            <Text style={styles.collapsedPillText} numberOfLines={1}>Directions</Text>
          </Pressable>

          <Pressable
            onPress={() => {
              triggerLightHaptic();
              handleOpenShare();
            }}
            style={({ pressed }) => [
              styles.collapsedPillBtn,
              canUseLiquidGlass() && { backgroundColor: "transparent", borderWidth: 0 },
              webBlurStyle,
              pressed && { opacity: 0.78, transform: [{ scale: 0.95 }] },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Share event"
          >
            <LiquidGlassBackdrop
              glassStyle="regular"
              interactive
              colorScheme="dark"
              borderRadius={999}
              fallbackIntensity={45}
              fallbackTintColor="rgba(18, 18, 24, 0.36)"
            />
            <EventisShareIcon size={14} color="#FFFFFF" />
            <Text style={styles.collapsedPillText} numberOfLines={1}>Share</Text>
          </Pressable>

          <Pressable
            onPress={() => {
              triggerLightHaptic();
              openOrganiser();
            }}
            style={({ pressed }) => [
              styles.collapsedPillBtn,
              canUseLiquidGlass() && { backgroundColor: "transparent", borderWidth: 0 },
              webBlurStyle,
              pressed && { opacity: 0.78, transform: [{ scale: 0.95 }] },
            ]}
            accessibilityRole="button"
            accessibilityLabel="View host"
          >
            <LiquidGlassBackdrop
              glassStyle="regular"
              interactive
              colorScheme="dark"
              borderRadius={999}
              fallbackIntensity={45}
              fallbackTintColor="rgba(18, 18, 24, 0.36)"
            />
            <Ionicons name="person-outline" size={14} color="#FFFFFF" />
            <Text style={styles.collapsedPillText} numberOfLines={1}>Host</Text>
          </Pressable>
        </LiquidGlassGroup>
      </Animated.View>

      {/* LAYER 3: PINNED FLOATING TOP NAVIGATION BAR */}
      <View
        pointerEvents="box-none"
        style={[styles.pinnedTopBar, { height: topBarHeight, paddingTop: insets.top + 8 }]}
      >
        <FrostedIconButton
          icon="chevron-back"
          label="Back"
          onPress={() => router.back()}
        />

        <Animated.View
          pointerEvents={isCollapsedDocked ? "auto" : "none"}
          style={[styles.pinnedPillHost, topBarBackdropStyle]}
        >
          <Pressable
            onPress={() => {
              triggerLightHaptic();
              scrollViewRef.current?.scrollTo?.({ y: 0, animated: true });
            }}
            accessibilityRole="button"
            accessibilityLabel={`Scroll to top of ${event.title}`}
            style={({ pressed }) => [
              styles.pinnedEventPill,
              webBlurStyle,
              pressed && { opacity: 0.8 },
            ]}
          >
            {Platform.OS === "ios" ? (
              <BlurView tint="dark" intensity={62} style={StyleSheet.absoluteFill} pointerEvents="none" />
            ) : null}
            <Image
              source={getEventImage(event.image)}
              style={styles.pinnedEventThumb}
              resizeMode="cover"
            />
            <View style={styles.pinnedEventCopy}>
              <Text numberOfLines={1} style={styles.pinnedEventTitle}>
                {event.title}
              </Text>
              <Text numberOfLines={1} style={styles.pinnedEventSub}>
                {formatDate(event.date)} · {event.time}
              </Text>
            </View>
          </Pressable>
        </Animated.View>

        <View style={styles.heroTopActions}>
          <FrostedIconButton
            customIcon={
              <EventisSaveIcon
                saved={isSaved}
                size={20}
                color={isSaved ? colors.primary : "#FFFFFF"}
                checkColor={colors.primaryForeground}
              />
            }
            label={isSaved ? "Saved post" : "Save post"}
            active={isSaved}
            onPress={handleSave}
          />
          <FrostedIconButton
            icon="ellipsis-horizontal"
            label="Options"
            onPress={() => { if (requireAccount("continue")) setShowOptionsModal(true); }}
          />
        </View>
      </View>

      {/* SOFT BOTTOM VEIL so scrolling content melts smoothly behind the floating dock */}
      <LinearGradient
        pointerEvents="none"
        colors={["rgba(8,8,10,0)", "rgba(8,8,10,0.44)", "rgba(8,8,10,0.78)"]}
        locations={[0, 0.52, 1]}
        style={[
          styles.stickyBottomVeil,
          { height: Math.max(insets.bottom, 14) + 96 },
        ]}
      />

      {/* FLOATING BOTTOM ACTION DOCK: Frosted Save Pill + Elevated Gold Primary CTA */}
      <View
        pointerEvents="box-none"
        style={[
          styles.stickyBottomHost,
          { bottom: Math.max(insets.bottom, 14) + 8 },
        ]}
      >
        {(() => {
          const isEnded = timing.kind === "ended";
          const primaryLabel = isEnded
            ? "Ended"
            : activeUserBooking
              ? activeUserBookings.length > 1
                ? `${activeUserBookings.length} passes`
                : "Pass"
              : useInAppTicketing || useExternalTicketing
                ? isPaidTicket
                  ? "Buy"
                  : "Register"
                : "Share";

          const useNativeGlass = canUseLiquidGlass();
          return (
            <LiquidGlassGroup spacing={12} style={styles.stickyBottomRow}>
              <View style={styles.stickyBtnSlot}>
                <Pressable
                  onPress={handleSave}
                  accessibilityRole="button"
                  accessibilityLabel={isSaved ? "Remove bookmark" : "Bookmark event"}
                  style={({ pressed }) => [
                    styles.stickyBtnBase,
                    styles.stickyBookmarkBtn,
                    useNativeGlass && { backgroundColor: "transparent", borderWidth: 0 },
                    webBlurStyle,
                    isSaved && !useNativeGlass && styles.stickyBookmarkBtnActive,
                    pressed && { opacity: 0.84, transform: [{ scale: 0.96 }] },
                  ]}
                >
                  <LiquidGlassBackdrop
                    glassStyle="regular"
                    interactive
                    tintColor={isSaved ? "rgba(10, 132, 255, 0.28)" : undefined}
                    colorScheme="dark"
                    borderRadius={999}
                    fallbackIntensity={75}
                    fallbackTintColor="rgba(18, 18, 24, 0.42)"
                  />
                  <EventisSaveIcon
                    saved={isSaved}
                    size={18}
                    color={isSaved ? "#64B5FF" : "#FFFFFF"}
                    checkColor="#FFFFFF"
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.stickyBookmarkText,
                      { color: "#FFFFFF" },
                    ]}
                  >
                    {isSaved ? "Saved" : "Save"}
                  </Text>
                </Pressable>
              </View>

              <View style={styles.stickyBtnSlot}>
                <Pressable
                  onPress={
                    isEnded
                      ? undefined
                      : activeUserBooking
                        ? openUserTicket
                        : useInAppTicketing
                          ? openLumaCheckout
                          : useExternalTicketing
                            ? openTickets
                            : handleOpenShare
                  }
                  disabled={isEnded}
                  testID="get-tickets"
                  accessibilityRole="button"
                  accessibilityLabel={
                    isEnded
                      ? "Event ended"
                      : activeUserBooking
                        ? "View your pass"
                        : useInAppTicketing
                          ? event.isPaid
                            ? "Buy tickets"
                            : "Register for free"
                          : useExternalTicketing
                            ? "Buy a ticket"
                            : "Share event"
                  }
                  style={({ pressed }) => [
                    styles.stickyBtnBase,
                    isEnded && webBlurStyle,
                    isEnded ? styles.stickyPrimaryCtaEnded : styles.stickyPrimaryCtaActive,
                    useNativeGlass && { backgroundColor: "transparent", borderWidth: 0 },
                    pressed && !isEnded && { opacity: 0.9, transform: [{ scale: 0.975 }] },
                  ]}
                >
                  {useNativeGlass || isEnded ? (
                    <LiquidGlassBackdrop
                      glassStyle="regular"
                      interactive={!isEnded}
                      tintColor={isEnded ? undefined : "#0A84FF"}
                      colorScheme="dark"
                      borderRadius={999}
                      fallbackIntensity={70}
                      fallbackTintColor="rgba(18, 18, 24, 0.48)"
                    />
                  ) : null}

                  {isEnded ? (
                    <View style={styles.endedStatusDot} />
                  ) : activeUserBooking ? (
                    <Ionicons name="qr-code-outline" size={18} color="#FFFFFF" />
                  ) : useInAppTicketing || useExternalTicketing ? (
                    <Ionicons name="ticket" size={18} color="#FFFFFF" />
                  ) : (
                    <EventisShareIcon size={18} color="#FFFFFF" />
                  )}

                  <Text
                    numberOfLines={1}
                    style={[
                      styles.stickyPrimaryCtaText,
                      isEnded ? styles.stickyPrimaryCtaEndedText : styles.stickyPrimaryCtaActiveText,
                    ]}
                  >
                    {primaryLabel}
                  </Text>
                </Pressable>
              </View>
            </LiquidGlassGroup>
          );
        })()}
      </View>

      {/* FULL-SCREEN 3D VENUE SEAT PICKER */}
      {safeCustomerVenueLayout && venueSummary && venueSummary.totalBookable > 0 ? (
        <Venue3DExplorerModal
          visible={showFullScreen3D}
          layout={safeCustomerVenueLayout}
          eventTitle={event.title}
          currency={event.currency || "RWF"}
          selectedTableId={previewTableId}
          selectedSeatIds={previewSeatIds}
          onSelectItem={handlePreviewSelectItem}
          onToggleSeat={handlePreviewToggleSeat}
          onClearSelection={handleClearPreviewSelection}
          onClose={() => setShowFullScreen3D(false)}
          onContinueToCheckout={() => {
            setShowFullScreen3D(false);
            openLumaCheckout();
          }}
        />
      ) : null}

      {/* LUMA-STYLE FROSTED BOTTOM-SHEET TICKET CHECKOUT */}
      {ticketingConfig ? (
        <LumaCheckoutSheet
          visible={showCheckoutSheet}
          event={event}
          config={ticketingConfig}
          venueLayout={venueLayout}
          initialTableId={previewTableId}
          initialSeatIds={previewSeatIds}
          onClose={() => {
            setShowCheckoutSheet(false);
            setPreviewTableId(null);
            setPreviewSeatIds([]);
          }}
          onOpenTicket={(bookingId) =>
            router.push({ pathname: "/ticket/[id]", params: { id: bookingId } } as any)
          }
          onBooked={() => {
            void Promise.all([
              getEventTicketingConfig(event.id),
              getEventVenueLayout(event.id),
            ]).then(([cfg, vLayout]) => {
              if (cfg) setSavedTicketingCfg(cfg);
              if (vLayout) setVenueLayout(vLayout);
            });
          }}
        />
      ) : null}

      {/* INSTAGRAM-STYLE TRANSPARENT FROSTED SHARE MODAL */}
      <BlurredSheetModal
        visible={showShareModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowShareModal(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setShowShareModal(false)}
        >
          <Pressable
            style={[styles.shareCard, { backgroundColor: "transparent" }]}
            onPress={(e) => e.stopPropagation()}
          >
            <BlurredSheetBackdrop />

            {/* Handle */}
            <View style={styles.modalHandle} />

            {/* Header */}
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>Share Event</Text>
              <Text style={[styles.modalSubtitle, { color: colors.mutedForeground }]} numberOfLines={1}>
                {event.title}
              </Text>
            </View>

            {/* Search Input */}
            <View style={[styles.modalSearchRow, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
              <Ionicons name="search" size={17} color={colors.mutedForeground} />
              <TextInput
                style={[styles.modalSearchInput, { color: colors.foreground }]}
                placeholder="Search chats..."
                placeholderTextColor={colors.mutedForeground}
                value={chatSearch}
                onChangeText={setChatSearch}
              />
              {chatSearch.length > 0 && (
                <Pressable onPress={() => setChatSearch("")} hitSlop={8}>
                  <Ionicons name="close-circle" size={17} color={colors.mutedForeground} />
                </Pressable>
              )}
            </View>

            {/* Send to all chats button */}
            {conversations.length > 1 && !chatSearch.trim() && (
              <Pressable
                style={[styles.sendAllBtn, { backgroundColor: `${colors.primary}1A`, borderColor: `${colors.primary}33` }]}
                onPress={handleSendToAllChats}
                disabled={sendingAll}
              >
                <EventisShareIcon size={16} color={colors.primary} />
                <Text style={[styles.sendAllBtnText, { color: colors.primary }]}>
                  {sendingAll ? "Sending to all..." : `Send to all (${conversations.length} chats)`}
                </Text>
              </Pressable>
            )}

            {/* Contacts & FindLove Connections list */}
            {shareError ? <Text accessibilityRole="alert" style={{ color: colors.destructive, paddingVertical: 8 }}>{shareError}</Text> : null}
            <ScrollView style={styles.shareChatList} showsVerticalScrollIndicator={false}>
              {filteredLoveConnections.length > 0 && findLoveChat ? (
                <View style={{ marginBottom: 8 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 6 }}>
                    <Ionicons name="heart" size={13} color="#DB2777" />
                    <Text style={{ fontSize: 11.5, fontFamily: "Inter_700Bold", color: "#DB2777", letterSpacing: 0.4 }}>
                      FINDLOVE CONNECTIONS
                    </Text>
                  </View>
                  {filteredLoveConnections.map((profile) => {
                    const isSent = !!sentChatIds[`love:${profile.id}`];
                    return (
                      <View
                        key={`love-${profile.id}`}
                        style={[styles.shareChatItem, { borderBottomColor: colors.border }]}
                      >
                        <View style={styles.shareChatLeft}>
                          {profile.imageUrl ? (
                            <Image source={{ uri: profile.imageUrl }} style={styles.shareChatAvatar} />
                          ) : (
                            <View style={[styles.shareChatAvatarFallback, { backgroundColor: "#DB2777" }]}>
                              <Text style={styles.shareChatAvatarLetter}>
                                {profile.username.charAt(0).toUpperCase()}
                              </Text>
                            </View>
                          )}
                          <View style={styles.shareChatInfo}>
                            <Text style={[styles.shareChatName, { color: colors.foreground }]} numberOfLines={1}>
                              {profile.username}
                            </Text>
                            <Text style={[styles.shareChatDesc, { color: colors.mutedForeground }]} numberOfLines={1}>
                              {profile.neighborhood || profile.city || "FindLove connection"}
                            </Text>
                          </View>
                        </View>

                        <Pressable
                          style={[
                            styles.shareChatSendBtn,
                            isSent
                              ? { backgroundColor: colors.secondary, borderColor: colors.border }
                              : { backgroundColor: "#DB2777", borderColor: "#DB2777" },
                          ]}
                          onPress={() => void handleSendToFindLove(profile.id)}
                        >
                          {isSent ? (
                            <View style={styles.shareSentRow}>
                              <Ionicons name="checkmark" size={13} color={colors.foreground} />
                              <Text style={[styles.shareChatSendText, { color: colors.foreground }]}>Sent</Text>
                            </View>
                          ) : (
                            <Text style={[styles.shareChatSendText, { color: "#FFFFFF" }]}>Send</Text>
                          )}
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              ) : null}

              {filteredConversations.length > 0 ? (
                filteredConversations.map((conv) => {
                  const contact = getContact(conv.contactId);
                  const isSent = !!sentChatIds[conv.id];
                  return (
                    <View
                      key={conv.id}
                      style={[styles.shareChatItem, { borderBottomColor: colors.border }]}
                    >
                      <View style={styles.shareChatLeft}>
                        {contact?.avatarUrl ? (
                          <Image source={{ uri: contact.avatarUrl }} style={styles.shareChatAvatar} />
                        ) : (
                          <View style={[styles.shareChatAvatarFallback, { backgroundColor: colors.primary }]}>
                            <Text style={styles.shareChatAvatarLetter}>
                              {(contact?.name || "U").charAt(0).toUpperCase()}
                            </Text>
                          </View>
                        )}
                        <View style={styles.shareChatInfo}>
                          <Text style={[styles.shareChatName, { color: colors.foreground }]} numberOfLines={1}>
                            {contact?.name || "Attendee"}
                          </Text>
                          <Text style={[styles.shareChatDesc, { color: colors.mutedForeground }]} numberOfLines={1}>
                            {contact?.headline || conv.lastMessage || "Active on Eventis"}
                          </Text>
                        </View>
                      </View>

                      <Pressable
                        style={[
                          styles.shareChatSendBtn,
                          isSent
                            ? { backgroundColor: colors.secondary, borderColor: colors.border }
                            : { backgroundColor: colors.primary, borderColor: colors.primary },
                        ]}
                        onPress={() => handleSendToChat(conv.id)}
                      >
                        {isSent ? (
                          <View style={styles.shareSentRow}>
                            <Ionicons name="checkmark" size={13} color={colors.foreground} />
                            <Text style={[styles.shareChatSendText, { color: colors.foreground }]}>Sent</Text>
                          </View>
                        ) : (
                          <Text style={[styles.shareChatSendText, { color: "#FFFFFF" }]}>Send</Text>
                        )}
                      </Pressable>
                    </View>
                  );
                })
              ) : filteredLoveConnections.length === 0 ? (
                <View style={styles.shareEmptyChats}>
                  <Text style={[styles.shareEmptyChatsText, { color: colors.mutedForeground }]}>
                    {chatSearch ? "No chats match your search." : "No chat history yet."}
                  </Text>
                </View>
              ) : null}
            </ScrollView>

            {/* Bottom Quick Action Circles */}
            <View style={[styles.shareQuickActionsRow, { borderTopColor: colors.border }]}>
              {/* External Apps */}
              <Pressable style={styles.shareQuickAction} onPress={handleNativeShare}>
                <View style={[styles.shareQuickActionCircle, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <EventisShareIcon size={20} color={colors.foreground} />
                </View>
                <Text style={[styles.shareQuickActionLabel, { color: colors.mutedForeground }]}>
                  Share to Apps
                </Text>
              </Pressable>

              {/* Copy link */}
              <Pressable style={styles.shareQuickAction} onPress={handleCopyLink}>
                <View
                  style={[
                    styles.shareQuickActionCircle,
                    {
                      backgroundColor: copyFeedback ? `${colors.primary}22` : colors.card,
                      borderColor: copyFeedback ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Ionicons
                    name={copyFeedback ? "checkmark" : "link"}
                    size={20}
                    color={copyFeedback ? colors.primary : colors.foreground}
                  />
                </View>
                <Text
                  style={[
                    styles.shareQuickActionLabel,
                    { color: copyFeedback ? colors.primary : colors.mutedForeground },
                  ]}
                >
                  {copyFeedback ? "Copied!" : "Copy link"}
                </Text>
              </Pressable>

              {/* Open in Chat */}
              <Pressable style={styles.shareQuickAction} onPress={handleShareToChat}>
                <View style={[styles.shareQuickActionCircle, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Ionicons name="chatbubbles-outline" size={20} color={colors.foreground} />
                </View>
                <Text style={[styles.shareQuickActionLabel, { color: colors.mutedForeground }]}>
                  Event Chat
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </BlurredSheetModal>

      {/* MORE OPTIONS MODAL (3-DOTS SHEET) */}
      <BlurredSheetModal
        visible={showOptionsModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowOptionsModal(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setShowOptionsModal(false)}
        >
          <Pressable
            style={[
              styles.optionsCard,
              {
                backgroundColor: "transparent",
                borderColor:
                  scheme === "dark"
                    ? "rgba(255, 255, 255, 0.18)"
                    : "rgba(255, 255, 255, 0.85)",
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <BlurredSheetBackdrop />

            <View style={[styles.modalHandle, { backgroundColor: scheme === "dark" ? "rgba(255,255,255,0.25)" : "rgba(0,0,0,0.18)" }]} />

            {reportState === "reported" ? (
              <View style={styles.reportFeedbackBox}>
                <Ionicons name="checkmark-circle" size={44} color={colors.primary} />
                <Text style={[styles.reportFeedbackTitle, { color: colors.foreground }]}>
                  Report Submitted
                </Text>
                <Text style={[styles.reportFeedbackSub, { color: colors.mutedForeground }]}>
                  Thank you for letting us know. We will review this event within 24 hours.
                </Text>
              </View>
            ) : (
              <>
                <View style={styles.optionsHeader}>
                  <Text style={[styles.optionsEventTitle, { color: colors.foreground }]} numberOfLines={1}>
                    {event.title}
                  </Text>
                  <Text style={[styles.optionsOrganizer, { color: colors.mutedForeground }]}>
                    Organized by {event.organizer}
                  </Text>
                </View>

                {/* Group 1: Moderation */}
                <View
                  style={[
                    styles.optionsGroup,
                    {
                      backgroundColor: scheme === "dark" ? "rgba(255,255,255,0.06)" : colors.secondary,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Pressable
                    style={[styles.optionsItem, { borderBottomColor: colors.border }]}
                    onPress={handleReport}
                    accessibilityRole="button"
                  >
                    <View style={styles.optionsItemLeft}>
                      <Ionicons name="alert-circle-outline" size={20} color="#EF4444" />
                      <Text style={[styles.optionsItemText, { color: "#EF4444" }]}>Report</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color="#EF4444" />
                  </Pressable>

                  <Pressable
                    style={[styles.optionsItem, { borderBottomWidth: 0 }]}
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                      setShowOptionsModal(false);
                      router.back();
                    }}
                    accessibilityRole="button"
                  >
                    <View style={styles.optionsItemLeft}>
                      <Ionicons name="eye-off-outline" size={20} color={colors.foreground} />
                      <Text style={[styles.optionsItemText, { color: colors.foreground }]}>Not interested</Text>
                    </View>
                  </Pressable>
                </View>

                {/* Group 2: Tools */}
                <View
                  style={[
                    styles.optionsGroup,
                    {
                      backgroundColor: scheme === "dark" ? "rgba(255,255,255,0.06)" : colors.secondary,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Pressable
                    style={[styles.optionsItem, { borderBottomWidth: 0 }]}
                    onPress={async () => {
                      await handleCopyLink();
                      setTimeout(() => setShowOptionsModal(false), 800);
                    }}
                    accessibilityRole="button"
                  >
                    <View style={styles.optionsItemLeft}>
                      <Ionicons
                        name={copyFeedback ? "checkmark-circle" : "link-outline"}
                        size={20}
                        color={copyFeedback ? colors.primary : colors.foreground}
                      />
                      <Text
                        style={[
                          styles.optionsItemText,
                          { color: copyFeedback ? colors.primary : colors.foreground },
                        ]}
                      >
                        {copyFeedback ? "Link copied!" : "Copy link"}
                      </Text>
                    </View>
                  </Pressable>
                </View>

                {/* Cancel Button */}
                <Pressable
                  style={[
                    styles.optionsCancelBtn,
                    {
                      backgroundColor: scheme === "dark" ? "rgba(255,255,255,0.08)" : colors.secondary,
                      borderColor: colors.border,
                    },
                  ]}
                  onPress={() => setShowOptionsModal(false)}
                  accessibilityRole="button"
                >
                  <Text style={[styles.optionsCancelText, { color: colors.foreground }]}>Cancel</Text>
                </Pressable>
              </>
            )}
          </Pressable>
        </Pressable>
      </BlurredSheetModal>
    </View>
  );
}

/** Frosted glass circular top action button */
function FrostedIconButton({
  icon,
  customIcon,
  label,
  onPress,
  iconColor = "#FFFFFF",
  active = false,
}: {
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  customIcon?: React.ReactNode;
  label: string;
  onPress: () => void;
  iconColor?: string;
  active?: boolean;
}) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const useNativeGlass = canUseLiquidGlass();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        if (Platform.OS !== "web") {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }
        onPress();
      }}
      style={({ pressed }) => [
        styles.frostedCircleBtn,
        useNativeGlass && { backgroundColor: "transparent", borderWidth: 0 },
        active && !useNativeGlass && styles.frostedCircleBtnActive,
        pressed && { opacity: 0.8, transform: [{ scale: 0.94 }] },
      ]}
    >
      <LiquidGlassBackdrop
        glassStyle="regular"
        interactive
        tintColor={active ? "rgba(10, 132, 255, 0.30)" : undefined}
        colorScheme="dark"
        borderRadius={999}
        fallbackIntensity={45}
        fallbackTintColor="rgba(18, 18, 24, 0.36)"
      />
      {customIcon ?? (icon ? <Ionicons name={icon} size={20} color={iconColor} /> : null)}
    </Pressable>
  );
}

function formatFullDate(dateStr: string): string {
  const date = new Date(dateStr);
  return date.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatDate(dateStr: string): string {
  const date = new Date(dateStr);
  return date.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

const createStyles = (colors: ReturnType<typeof useColors>) => StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#08080A",
  },
  pinnedPhotoLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#08080A",
    overflow: "hidden",
    zIndex: 0,
  },
  pinnedBlurLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  pinnedBlurTint: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(10, 10, 14, 0.16)",
  },
  scroll: {
    flex: 1,
    zIndex: 2,
    backgroundColor: "transparent",
  },
  scrollContent: {
    flexGrow: 1,
  },

  // HERO SPACER OVER PINNED FULL-SCREEN PHOTO
  heroSpacer: {
    justifyContent: "flex-end",
    position: "relative",
    backgroundColor: "transparent",
  },
  contentSheet: {
    backgroundColor: "transparent",
  },
  dockedHeaderVeil: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
  },
  pinnedTopBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 30,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 8,
    gap: 10,
  },
  pinnedPillHost: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
  },
  pinnedEventPill: {
    maxWidth: "100%",
    height: 42,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
    backgroundColor: Platform.OS === "ios" ? "rgba(18, 19, 28, 0.42)" : "rgba(18, 19, 28, 0.72)",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 6,
    paddingRight: 13,
    overflow: "hidden",
  },
  pinnedEventThumb: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "#181922",
  },
  pinnedEventCopy: {
    flexShrink: 1,
    minWidth: 0,
    justifyContent: "center",
  },
  pinnedEventTitle: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
    lineHeight: 16,
  },
  pinnedEventSub: {
    color: "rgba(255, 255, 255, 0.64)",
    fontSize: 10.5,
    fontFamily: "Inter_400Regular",
    lineHeight: 13,
  },
  heroBannerImg: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: "100%",
    height: "100%",
  },
  heroTopActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  frostedCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Platform.OS === "ios" ? "rgba(255, 255, 255, 0.14)" : "rgba(14, 14, 20, 0.44)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.22)",
    overflow: "hidden",
  },
  frostedCircleBtnActive: {
    borderColor: "rgba(10, 132, 255, 0.5)",
    backgroundColor: "rgba(10, 132, 255, 0.16)",
  },
  heroBottomWrap: {
    paddingHorizontal: 18,
    paddingBottom: 14,
    gap: 8,
  },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.18)",
  },
  liveBadge: {
    backgroundColor: "rgba(239, 68, 68, 0.85)",
    borderColor: "rgba(255, 255, 255, 0.35)",
  },
  livePulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#FFFFFF",
    marginRight: 6,
  },
  statusBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.6,
  },
  heroGlassPill: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(12, 12, 18, 0.54)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.24)",
  },
  heroPricePill: {
    backgroundColor: "#0A84FF",
    borderColor: "rgba(255, 255, 255, 0.22)",
  },
  heroGlassPillText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  heroTitle: {
    color: "#FFFFFF",
    fontSize: 25,
    lineHeight: 30,
    fontFamily: "Inter_900Black",
    letterSpacing: -0.6,
    textShadowColor: "rgba(0,0,0,0.45)",
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 6,
  },

  quickCirclesSection: {
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 10,
  },
  collapsedPillsHost: {
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 25,
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 6,
  },
  collapsedPillsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  collapsedPillBtn: {
    flex: 1,
    height: 34,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 10,
    backgroundColor: Platform.OS === "ios" ? "rgba(255, 255, 255, 0.14)" : "rgba(14, 14, 20, 0.52)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
    overflow: "hidden",
  },
  collapsedPillText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  quickCirclesRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-evenly",
  },
  quickCircleAction: {
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    minWidth: 68,
  },
  quickCircleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Platform.OS === "ios" ? "rgba(255, 255, 255, 0.14)" : "rgba(14, 14, 20, 0.42)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.22)",
    overflow: "hidden",
  },
  quickCircleLabel: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    textShadowColor: "rgba(0,0,0,0.35)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  openSectionBlock: {
    marginTop: 26,
  },
  openSectionHeader: {
    marginBottom: 14,
  },
  openSectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  openSectionEyebrow: {
    color: "rgba(255, 255, 255, 0.76)",
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  openSectionAction: {
    color: "rgba(255, 255, 255, 0.76)",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  openSectionHairline: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.18)",
    marginTop: 8,
  },
  venuePreviewSection: {
    marginHorizontal: 18,
    marginTop: 14,
    padding: 14,
    borderRadius: 20,
    backgroundColor: "rgba(20, 20, 26, 0.88)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.22)",
    gap: 12,
  },
  venuePreviewHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  venuePreviewEyebrowRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  venuePreviewEyebrow: {
    color: "#64B5FF",
    fontSize: 10,
    letterSpacing: 1.0,
    fontFamily: "Inter_700Bold",
  },
  venuePreviewTitle: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  venuePreviewSub: {
    color: "rgba(255,255,255,0.62)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  mixedGaBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: "rgba(10, 132, 255, 0.12)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.34)",
  },
  mixedGaTitle: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  mixedGaSub: {
    color: "rgba(255, 255, 255, 0.68)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  mixedGaBtn: {
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 999,
    backgroundColor: "#0A84FF",
    alignItems: "center",
    justifyContent: "center",
  },
  mixedGaBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  venuePreviewExpandBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  venuePreviewExpandText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  venueZoneFilterRow: {
    gap: 7,
    paddingVertical: 1,
  },
  venueZoneChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  venueZoneChipActive: {
    backgroundColor: "rgba(10, 132, 255, 0.18)",
    borderColor: "#0A84FF",
  },
  venueZoneChipText: {
    color: "rgba(255, 255, 255, 0.74)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  venueZoneChipTextActive: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
  },
  venuePreviewPaused: {
    height: 360,
    borderRadius: 20,
    backgroundColor: "#0C0C10",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.22)",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  venuePreviewPausedText: {
    color: "rgba(255, 255, 255, 0.68)",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  venueSelectedTray: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: "rgba(10, 132, 255, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.32)",
  },
  venueSelectedLabel: {
    color: "rgba(255, 255, 255, 0.80)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  venueSelectedPrice: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  venueSelectedClearBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  venuePreviewCta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 15,
    height: 36,
    borderRadius: 999,
    backgroundColor: "#0A84FF",
  },
  venuePreviewCtaText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  locationMapSectionWrap: {
    marginTop: 26,
  },
  stickyBottomVeil: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 18,
  },
  stickyBottomHost: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  stickyBottomRow: {
    width: "100%",
    maxWidth: 420,
    flexDirection: "row",
    alignItems: "stretch",
    gap: 12,
  },
  stickyBtnSlot: {
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
  },
  stickyBtnBase: {
    width: "100%",
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    overflow: "hidden",
  },
  stickyBookmarkBtn: {
    backgroundColor:
      Platform.OS === "ios"
        ? "rgba(18, 18, 22, 0.56)"
        : "rgba(22, 22, 28, 0.90)",
    borderColor: "rgba(255, 255, 255, 0.26)",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.34,
    shadowRadius: 14,
  },
  stickyBookmarkBtnActive: {
    backgroundColor: "rgba(12, 25, 41, 0.92)",
    borderColor: "rgba(10, 132, 255, 0.72)",
  },
  stickyBookmarkText: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.15,
  },
  stickyPrimaryCtaActive: {
    backgroundColor: "#0A84FF",
    borderColor: "rgba(255, 255, 255, 0.22)",
    shadowColor: "#0A84FF",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.36,
    shadowRadius: 16,
    elevation: 10,
  },
  stickyPrimaryCtaEnded: {
    backgroundColor:
      Platform.OS === "ios"
        ? "rgba(18, 18, 22, 0.52)"
        : "rgba(22, 22, 28, 0.86)",
    borderColor: "rgba(255, 255, 255, 0.20)",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 14,
  },
  endedStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: "rgba(255, 255, 255, 0.38)",
  },
  stickyPrimaryCtaText: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.15,
  },
  stickyPrimaryCtaActiveText: {
    color: "#FFFFFF",
  },
  stickyPrimaryCtaEndedText: {
    color: "rgba(255, 255, 255, 0.68)",
    fontFamily: "Inter_600SemiBold",
  },

  // CONTENT CONTAINER
  contentContainer: {
    paddingHorizontal: 18,
    paddingTop: 8,
  },
  socialBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingVertical: 6,
    marginBottom: 14,
  },
  impressionsBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 4,
  },
  impressionsCount: {
    color: "rgba(255, 255, 255, 0.88)",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },

  // OPEN-CANVAS DETAILS LIST (Box-free, bare icons)
  openSpecList: {
    gap: 14,
  },
  specRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  specRowLast: {
    paddingBottom: 2,
  },
  specBareIcon: {
    marginTop: 2,
  },
  specInfoCol: {
    flex: 1,
  },
  specMainText: {
    color: "#FFFFFF",
    fontSize: 16,
    lineHeight: 21,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: -0.2,
  },
  specSubText: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 13.5,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
    lineHeight: 19,
  },

  // HOSTED BY (Open-canvas single-row host block)
  organizerBlock: {
    gap: 10,
    paddingTop: 14,
  },
  organizerHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  organizerIdentityTap: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  organizerAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: "rgba(10, 132, 255, 0.35)",
    overflow: "hidden",
  },
  organizerAvatarImg: {
    width: "100%",
    height: "100%",
    borderRadius: 24,
  },
  organizerAvatarLetter: {
    color: "#FFFFFF",
    fontSize: 19,
    fontFamily: "Inter_800ExtraBold",
  },
  organizerMetaCol: {
    flex: 1,
    minWidth: 0,
  },
  organizerIconActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  saveOrganiserPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 34,
    paddingHorizontal: 13,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.10)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
  },
  saveOrganiserPillActive: {
    backgroundColor: "rgba(10, 132, 255, 0.14)",
    borderColor: "rgba(10, 132, 255, 0.45)",
  },
  saveOrganiserPillText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  organizerBareIconBtn: {
    padding: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  organizerNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  organizerName: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    flexShrink: 1,
  },
  organizerRole: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  organizerError: { color: "#FCA5A5", fontSize: 13, fontFamily: "Inter_500Medium", marginTop: 8 },
  ticketActionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    marginTop: 10,
  },
  getTicketsBtn: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 15,
    borderRadius: 999,
    backgroundColor: colors.primary,
  },
  hostGuestsBtn: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: "rgba(12, 25, 41, 0.88)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.55)",
  },
  hostGuestsBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  getTicketsText: {
    color: colors.primaryForeground,
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },

  // ABOUT THIS EVENT (Clean typographic single surface)
  aboutBlock: {
    gap: 8,
  },
  storyText: {
    color: "rgba(255, 255, 255, 0.88)",
    fontSize: 15,
    lineHeight: 23,
    fontFamily: "Inter_400Regular",
    textShadowColor: "rgba(0,0,0,0.24)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  readMoreBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-start",
    marginTop: 8,
  },
  readMoreText: {
    color: "#64B5FF",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  tagGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 14,
  },
  tagPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: "rgba(255, 255, 255, 0.11)",
    borderColor: "rgba(255, 255, 255, 0.18)",
  },
  tagPillText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },

  // GUIDELINES (Clean checklist)
  guidelinesBlock: {
    gap: 4,
  },
  guidelineRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 10,
  },
  guidelineRowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.14)",
  },
  guidelineText: {
    color: "rgba(255, 255, 255, 0.86)",
    fontSize: 14,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
    flex: 1,
  },

  // FEATURED EVENTS (Horizontal swipe carousel)
  featuredCarousel: {
    marginHorizontal: -18,
  },
  featuredCarouselContent: {
    paddingHorizontal: 18,
    gap: 12,
    paddingBottom: 4,
  },
  featuredGridCard: {
    width: 176,
    height: 228,
    backgroundColor: "#0D0D10",
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.20)",
    overflow: "hidden",
    justifyContent: "space-between",
    position: "relative",
  },
  featuredFullImage: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: "100%",
    height: "100%",
  },
  featuredTopRow: {
    padding: 10,
    flexDirection: "row",
    alignItems: "center",
  },
  featuredMiniPrice: {
    alignSelf: "flex-start",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "#0A84FF",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
  },
  featuredMiniPriceText: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  featuredCardBody: {
    paddingHorizontal: 11,
    paddingBottom: 11,
    gap: 3,
  },
  featuredDateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  featuredDateText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  featuredCardTitle: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    lineHeight: 19,
    letterSpacing: -0.2,
  },
  featuredLocationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  featuredLocationText: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 11.5,
    fontFamily: "Inter_400Regular",
    flex: 1,
  },

  // MODAL OVERLAYS & SHEETS
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.65)",
    justifyContent: "flex-end",
  },
  modalHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: "center",
    marginBottom: 16,
  },
  modalHeader: {
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 18,
    fontFamily: "Inter_800ExtraBold",
  },
  modalSubtitle: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  shareCard: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 32,
    maxHeight: "82%",
    backgroundColor: colors.card,
    borderColor: colors.border,
    overflow: "hidden",
  },
  modalSearchRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 8,
    marginBottom: 10,
  },
  modalSearchInput: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    padding: 0,
  },
  sendAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 10,
  },
  sendAllBtnText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  shareChatList: {
    maxHeight: 220,
  },
  shareChatItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  shareChatLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
    marginRight: 12,
  },
  shareChatAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
  },
  shareChatAvatarFallback: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  shareChatAvatarLetter: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  shareChatInfo: {
    flex: 1,
  },
  shareChatName: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  shareChatDesc: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  shareChatSendBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
    minWidth: 62,
    alignItems: "center",
  },
  shareSentRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  shareChatSendText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  shareEmptyChats: {
    paddingVertical: 24,
    alignItems: "center",
  },
  shareEmptyChatsText: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  shareQuickActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingTop: 16,
    marginTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  shareQuickAction: {
    alignItems: "center",
    gap: 6,
  },
  shareQuickActionCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  shareQuickActionLabel: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },

  // 3-DOTS OPTIONS MODAL
  optionsCard: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 34,
    backgroundColor: colors.card,
    borderColor: colors.border,
    overflow: "hidden",
  },
  optionsHeader: {
    marginBottom: 16,
  },
  optionsEventTitle: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  optionsOrganizer: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  optionsGroup: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: "hidden",
    marginBottom: 12,
  },
  optionsItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  optionsItemLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  optionsItemText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  optionsCancelBtn: {
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 13,
    alignItems: "center",
    marginTop: 4,
  },
  optionsCancelText: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  reportFeedbackBox: {
    alignItems: "center",
    paddingVertical: 24,
    gap: 8,
  },
  reportFeedbackTitle: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    marginTop: 4,
  },
  reportFeedbackSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    paddingHorizontal: 20,
  },

  // INSIGHTS MODAL
  insightsHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  insightsIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  insightsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: 12,
  },
  insightsMetricCard: {
    width: "48%",
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 4,
  },
  insightsMetricValue: {
    fontSize: 20,
    fontFamily: "Inter_800ExtraBold",
    marginTop: 4,
  },
  insightsMetricLabel: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  insightsEngagementRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 14,
  },
  insightsEngagementTitle: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  insightsEngagementSub: {
    fontSize: 10,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  insightsEngagementValue: {
    fontSize: 18,
    fontFamily: "Inter_800ExtraBold",
  },

  // NOT FOUND STATE
  notFound: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    gap: 10,
  },
  notFoundIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  notFoundText: {
    fontSize: 20,
    fontFamily: "Inter_800ExtraBold",
  },
  notFoundSub: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    marginBottom: 12,
  },
  notFoundBtn: {
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 16,
  },
  notFoundBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
});
