import { useRequireAccount } from "@/context/AccountPromptContext";
import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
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
  View,
} from "react-native";
import Animated, { FadeInDown, FadeInUp } from "react-native-reanimated";

import { EventInteractions } from "@/components/EventInteractions";
import { getEventImage } from "@/constants/eventImages";
import { useEventClock } from "@/hooks/useEventClock";
import { formatEventLocation, getEventTiming } from "@/constants/eventPresentation";
import { getAccountType, useAuth } from "@/context/AuthContext";
import { useChat } from "@/context/ChatContext";
import { useFindLoveChatOptional } from "@/context/FindLoveChatContext";
import { useFindLoveDemoOptional } from "@/context/FindLoveDemoContext";
import { useEvents, useListedEvent } from "@/context/EventsContext";
import { useTheme } from "@/context/ThemeContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { useSavedOrganisers } from "@/hooks/useSavedOrganisers";
import { organiserIdFromName } from "@/services/profileService";
import { eventShareText, shareEvent } from "@/utils/shareEvent";
import { useAnalytics } from "@/context/AnalyticsContext";
import type { AnalyticsSource } from "@/services/analyticsService";
import { admissionLabel, hasTicketPrice, ticketLink } from "@/utils/admission";

export default function EventDetailScreen() {
  const { id, source: routeSource } = useLocalSearchParams<{ id: string; source?: string }>();
  const source: AnalyticsSource = routeSource === "home" || routeSource === "category" || routeSource === "search" || routeSource === "stories" ? routeSource : "direct";
  const { trackEvent, foreground } = useAnalytics();
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  const colors = useColors();
  const { scheme } = useTheme();
  const styles = createStyles({ ...colors, card: scheme === "dark" ? "#121827" : "#F4F7FC" });
  const insets = useAppSafeAreaInsets();
  const router = useRouter();

  const { user, toggleSaveEvent } = useAuth();
  const requireAccount = useRequireAccount();
  const { event, isLoading } = useListedEvent(id);
  const { events } = useEvents();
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
    // 3 events in a clean single row
    return [...sameCategory, ...otherCategories].slice(0, 3);
  }, [events, event]);
  useEffect(() => {
    if (!event || !focused || !foreground || showShareModal || showOptionsModal) return;
    trackEvent(event, "detail_view", source);
  }, [event, focused, foreground, trackEvent, source, showShareModal, showOptionsModal]);
  const isSaved = user?.savedEvents.includes(id ?? "") ?? false;
  const palette = { accent: colors.primary };
  const now = useEventClock();
  const timing = event ? getEventTiming(event, now) : null;

  // Saving organisers is a customer feature; publishers have no list to save into.
  const savedOrganisers = useSavedOrganisers({ active: !!user && getAccountType(user) === "customer" });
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

  // Paid entry: tickets are bought on the organiser's external ticket link.
  const ticketUrl = event && timing?.kind !== "ended" ? ticketLink(event) : undefined;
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
              <Text style={styles.notFoundBtnText}>Go back</Text>
            </Pressable>
          </>
        )}
      </View>
    );
  }

  const instructions = (event.instructions ?? []).map((item) => item.trim()).filter(Boolean);
  // Free entry, a paid event with its ticket price, or paid entry whose price is set on the ticket page.
  const ticketPriced = hasTicketPrice(event);
  const price = admissionLabel(event);
  const admissionText = event.isPaid ? price : "FREE ENTRY";

  const isLongDescription = event.description.length > 220;
  const webBlurStyle =
    Platform.OS === "web"
      ? ({
          backdropFilter: "blur(28px) saturate(1.5)",
          WebkitBackdropFilter: "blur(28px) saturate(1.5)",
        } as any)
      : null;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 24 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* HERO IMAGE BANNER */}
        <ImageBackground
          source={getEventImage(event.image)}
          style={styles.hero}
          resizeMode="cover"
        >
          {/* Top subtle vignette */}
          <LinearGradient
            colors={["rgba(3,6,18,0.72)", "rgba(3,6,18,0.22)", "transparent"]}
            locations={[0, 0.45, 1]}
            style={[StyleSheet.absoluteFill, { height: 160 }]}
          />

          {/* Bottom rich moody gradient seamlessly blending into the page */}
          <LinearGradient
            colors={["transparent", "rgba(6,9,19,0.55)", "rgba(6,9,19,0.92)", "#060913"]}
            locations={[0, 0.5, 0.82, 1]}
            style={StyleSheet.absoluteFill}
          />

          {/* Floating Top Navigation Bar */}
          <View style={[styles.heroTop, { paddingTop: insets.top + 10 }]}>
            <FrostedIconButton
              icon="chevron-back"
              label="Back"
              onPress={() => router.back()}
            />

            <View style={styles.heroTopActions}>
              <FrostedIconButton
                icon="ellipsis-horizontal"
                label="Options"
                onPress={() => { if (requireAccount("continue")) setShowOptionsModal(true); }}
              />
            </View>
          </View>

          {/* Hero Bottom Meta Info */}
          <View style={styles.heroBottomWrap}>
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
              <View style={[styles.categoryBadge, { backgroundColor: palette.accent }]}>
                <Ionicons name="pricetag-outline" size={11} color="#FFFFFF" style={{ marginRight: 4 }} />
                <Text style={styles.categoryBadgeText}>{event.category.toUpperCase()}</Text>
              </View>

              {/* Price Indicator */}
              <View style={styles.pricePill}>
                <Ionicons
                  name={event.isPaid ? "ticket-outline" : "gift-outline"}
                  size={12}
                  color={colors.primary}
                  style={{ marginRight: 4 }}
                />
                <Text style={styles.pricePillText}>{price}</Text>
              </View>
            </View>

            {/* Event Title */}
            <Text style={styles.heroTitle}>{event.title}</Text>

            {/* Venue & Location Row */}
            <Pressable
              style={styles.heroLocationRow}
              onPress={openMaps}
              accessibilityRole="button"
              accessibilityLabel={`View ${event.location} on map`}
            >
              <View style={styles.locationPinCircle}>
                <Ionicons name="location" size={14} color={colors.primary} />
              </View>
              <Text style={styles.heroLocationText} numberOfLines={1}>
                {formatEventLocation(event)}
              </Text>
              <Ionicons name="chevron-forward" size={14} color="rgba(255,255,255,0.55)" />
            </Pressable>
          </View>
        </ImageBackground>

        {/* MAIN CONTENT BODY */}
        <Animated.View
          entering={Platform.OS !== "web" ? FadeInDown.delay(140).springify() : undefined}
          style={styles.contentContainer}
        >
          {/* INTERACTIVE SOCIAL BAR: Like, Comment, Share, Save */}
          <View style={styles.socialBar}>
            <View style={styles.socialBarLeft}>
              <EventInteractions event={event} viewer={user} />
              <Pressable
                style={({ pressed }) => [styles.socialActionBtn, pressed && { opacity: 0.7 }]}
                onPress={handleOpenShare}
                accessibilityRole="button"
                accessibilityLabel="Share event"
              >
                <Ionicons name="paper-plane-outline" size={20} color={colors.foreground} />
                <Text style={[styles.socialActionText, { color: colors.foreground }]}>Share</Text>
              </Pressable>
            </View>

            <Pressable
              style={({ pressed }) => [styles.socialActionBtn, pressed && { opacity: 0.7 }]}
              onPress={handleSave}
              accessibilityRole="button"
              accessibilityLabel={isSaved ? "Saved post" : "Save post"}
            >
              <Ionicons
                name={isSaved ? "bookmark" : "bookmark-outline"}
                size={20}
                color={isSaved ? colors.primary : colors.foreground}
              />
              <Text style={[styles.socialActionText, { color: isSaved ? colors.primary : colors.foreground }]}>
                {isSaved ? "Saved" : "Save"}
              </Text>
            </Pressable>
          </View>

          {/* SECTION: AT A GLANCE */}
          <Text style={styles.sectionHeadingTitle}>At a glance</Text>

          <View style={styles.specList}>
            {/* Spec 1: Date & Time */}
            <View style={styles.specRow}>
              <View style={[styles.specIconBox, { backgroundColor: `${colors.primary}16` }]}>
                <Ionicons name="calendar-outline" size={20} color={colors.primary} />
              </View>
              <View style={styles.specInfoCol}>
                <Text style={styles.specEyebrow}>DATE & SCHEDULE</Text>
                <Text style={styles.specMainText}>{formatFullDate(event.date)}</Text>
                <Text style={styles.specSubText}>
                  {event.time} {event.endTime ? `– ${event.endTime}` : "onwards"} · {timing.label}
                </Text>
              </View>
            </View>

            {/* Spec 2: Venue & Location */}
            <Pressable
              onPress={openMaps}
              accessibilityRole="button"
              accessibilityLabel={`Open ${event.location} in maps`}
              style={styles.specRow}
            >
              <View style={[styles.specIconBox, { backgroundColor: `${colors.primary}16` }]}>
                <Ionicons name="location-outline" size={20} color={colors.primary} />
              </View>
              <View style={styles.specInfoCol}>
                <Text style={styles.specEyebrow}>VENUE & LOCATION</Text>
                <Text style={styles.specMainText} numberOfLines={1}>{event.location}</Text>
                {formatEventLocation(event) !== event.location && <Text style={styles.specSubText}>{event.city}</Text>}
              </View>
              <View style={[styles.specActionPill, { backgroundColor: `${colors.primary}14`, borderColor: `${colors.primary}20` }]}>
                <Text style={[styles.specActionPillText, { color: colors.primary }]}>Maps</Text>
                <Ionicons name="open-outline" size={13} color={colors.primary} />
              </View>
            </Pressable>

            {/* Spec 3: Admission & Tickets */}
            <View style={[styles.specRow, styles.specRowLast]}>
              <View style={[styles.specIconBox, { backgroundColor: `${colors.primary}16` }]}>
                <Ionicons name="ticket-outline" size={20} color={colors.primary} />
              </View>
              <View style={styles.specInfoCol}>
                <Text style={styles.specEyebrow}>ADMISSION & TICKETS</Text>
                <Text style={styles.specMainText} testID="admission-label">{admissionText}</Text>
                <Text style={styles.specSubText}>
                  {timing.kind === "ended" ? "This event has ended. Admission is closed." : event.isPaid
                    ? ticketPriced
                      ? "Ticket price · Buy on the organiser's ticket page"
                      : "Price shown on the organiser's ticket page"
                    : "No reservation needed · Free community access"}
                </Text>
                {ticketUrl ? (
                  <Pressable
                    onPress={openTickets}
                    accessibilityRole="link"
                    accessibilityLabel="Get tickets"
                    accessibilityHint="Opens the organiser's ticket page"
                    testID="get-tickets"
                    style={({ pressed }) => [styles.getTicketsBtn, { opacity: pressed ? 0.85 : 1 }]}
                  >
                    <Ionicons name="ticket" size={16} color={colors.primaryForeground} />
                    <Text style={styles.getTicketsText}>Get Tickets</Text>
                    <Ionicons name="open-outline" size={14} color={colors.primaryForeground} />
                  </Pressable>
                ) : null}
              </View>
            </View>
          </View>

          {/* SECTION: HOSTED BY ORGANIZER */}
          <View style={styles.sectionDivider} />
          <Text style={styles.sectionHeadingTitle}>Hosted by</Text>

          <View style={styles.organizerBlock}>
            <Pressable
              style={({ pressed }) => [styles.organizerHeaderRow, { opacity: pressed ? 0.75 : 1 }]}
              onPress={openOrganiser}
              accessibilityRole="button"
              accessibilityLabel={`View ${event.organizer}'s organiser page`}
            >
              <View style={[styles.organizerAvatar, { backgroundColor: palette.accent }]}>
                {event.organizerAvatarUrl ? <Image source={{ uri: event.organizerAvatarUrl }} style={styles.organizerAvatar} /> : (<Text style={styles.organizerAvatarLetter}>
                  {event.organizer.charAt(0).toUpperCase()}
                </Text>)}
              </View>
              <View style={styles.organizerMetaCol}>
                <View style={styles.organizerNameRow}>
                  <Text style={styles.organizerName} numberOfLines={1}>
                    {event.organizer}
                  </Text>
                </View>
                <Text style={styles.organizerRole}>Event organiser · View profile</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.mutedForeground} />
            </Pressable>

            {/* Organizer actions */}
            <View style={styles.organizerActionsRow}>
              {savedOrganisers.enabled || !user ? (
                <Pressable
                  style={[styles.organizerBtn, styles.organizerBtnOutline]}
                  onPress={toggleSaveOrganiser}
                  disabled={savedOrganisers.isPending(organiserId)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isOrganiserSaved }}
                  accessibilityLabel={isOrganiserSaved ? "Remove organiser from saved" : "Save organiser"}
                >
                  <Ionicons name={isOrganiserSaved ? "bookmark" : "bookmark-outline"} size={16} color={colors.primary} />
                  <Text style={[styles.organizerBtnText, { color: colors.primary }]}>
                    {isOrganiserSaved ? "Saved" : "Save"}
                  </Text>
                </Pressable>
              ) : null}

              {event.organizerWebsite && (!event.isPaid || timing.kind !== "ended") && (
                <Pressable
                  style={[styles.organizerBtn, styles.organizerBtnOutline]}
                  onPress={openWebsite}
                  accessibilityRole="button"
                  accessibilityLabel="Visit organizer website"
                >
                  <Ionicons name="globe-outline" size={16} color={colors.primary} />
                  <Text style={[styles.organizerBtnText, { color: colors.primary }]}>Website</Text>
                </Pressable>
              )}
            </View>
            {saveOrganiserError ? (
              <Text style={styles.organizerError} accessibilityLiveRegion="polite">
                {saveOrganiserError}
              </Text>
            ) : null}
          </View>

          {/* SECTION: ABOUT THIS EVENT */}
          <View style={styles.sectionDivider} />
          <Text style={styles.sectionHeadingTitle}>About this event</Text>

          <View style={styles.aboutBlock}>
            <Text
              style={styles.storyText}
              numberOfLines={descriptionExpanded ? undefined : 4}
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
                  color={colors.primary}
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

          {/* SECTION: GOOD TO KNOW / BEFORE YOU GO */}
          {instructions.length > 0 && (
            <>
              <View style={styles.sectionDivider} />
              <Text style={styles.sectionHeadingTitle}>Before you go</Text>

              <View style={styles.guidelinesBlock}>
                {instructions.map((item, idx) => (
                  <View
                    key={item}
                    style={[
                      styles.guidelineRow,
                      idx < instructions.length - 1 && styles.guidelineRowBorder,
                    ]}
                  >
                    <View style={styles.guidelineCheckCircle}>
                      <Ionicons name="checkmark" size={13} color={colors.primary} />
                    </View>
                    <Text style={styles.guidelineText}>{item}</Text>
                  </View>
                ))}
              </View>
            </>
          )}
          {/* SECTION: FEATURED & RELATED EVENTS (2 per row, 2-3 rows) */}
          {featuredEvents.length > 0 && (
            <>
              <View style={styles.sectionDivider} />
              <View style={styles.featuredHeaderRow}>
                <Text style={styles.sectionHeadingTitle}>Featured events</Text>
                <Text style={[styles.featuredSubTitle, { color: colors.mutedForeground }]}>
                  More events you may like
                </Text>
              </View>

              <View style={styles.featuredGrid}>
                {featuredEvents.map((item) => (
                  <Pressable
                    key={item.id}
                    style={styles.featuredGridCard}
                    onPress={() => router.push({ pathname: "/event/[id]", params: { id: item.id, source: "event_detail" } })}
                    accessibilityRole="button"
                    accessibilityLabel={`View ${item.title}`}
                  >
                    {/* Event Cover Photo */}
                    <View style={styles.featuredImageWrap}>
                      <ImageBackground
                        source={getEventImage(item.image)}
                        style={styles.featuredGridImage}
                        imageStyle={styles.featuredGridImageInner}
                        resizeMode="cover"
                      />
                    </View>

                    {/* Event Info */}
                    <View style={styles.featuredCardBody}>
                      <View style={styles.featuredDateRow}>
                        <Ionicons name="calendar-outline" size={11} color={colors.primary} />
                        <Text style={[styles.featuredDateText, { color: colors.primary }]}>
                          {formatDate(item.date)} · {item.time}
                        </Text>
                      </View>
                      <Text style={[styles.featuredCardTitle, { color: colors.foreground }]} numberOfLines={2}>
                        {item.title}
                      </Text>
                      <View style={styles.featuredLocationRow}>
                        <Ionicons name="location-outline" size={11} color={colors.mutedForeground} />
                        <Text style={[styles.featuredLocationText, { color: colors.mutedForeground }]} numberOfLines={1}>
                          {item.city || item.location}
                        </Text>
                      </View>
                    </View>
                  </Pressable>
                ))}
              </View>
            </>
          )}
        </Animated.View>
      </ScrollView>

      {/* INSTAGRAM-STYLE TRANSPARENT FROSTED SHARE MODAL */}
      <Modal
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
            style={[styles.shareCard, webBlurStyle]}
            onPress={(e) => e.stopPropagation()}
          >
            {Platform.OS !== "web" ? (
              <BlurView

                tint={scheme === "dark" ? "dark" : "light"}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />
            ) : null}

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
                <Ionicons name="paper-plane" size={16} color={colors.primary} />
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
                  <Ionicons name="share-social" size={20} color={colors.foreground} />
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
      </Modal>

      {/* MORE OPTIONS MODAL (3-DOTS SHEET) */}
      <Modal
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
                backgroundColor: scheme === "dark" ? "#121827" : "#FFFFFF",
                borderColor: colors.border,
              },
              webBlurStyle,
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            {Platform.OS !== "web" ? (
              <BlurView
                tint={scheme === "dark" ? "dark" : "light"}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />
            ) : null}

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
      </Modal>
    </View>
  );
}

/** Frosted glass circular top action button */
function FrostedIconButton({
  icon,
  label,
  onPress,
  iconColor = "#FFFFFF",
  active = false,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
  iconColor?: string;
  active?: boolean;
}) {
  const styles = createStyles(useColors());
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        styles.frostedCircleBtn,
        active && styles.frostedCircleBtnActive,
      ]}
    >
      {Platform.OS !== "web" ? (
        <BlurView tint="dark" style={StyleSheet.absoluteFill} pointerEvents="none" />
      ) : null}
      <Ionicons name={icon} size={20} color={iconColor} />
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
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },

  // HERO
  hero: {
    height: 470,
    justifyContent: "space-between",
    backgroundColor: "#060913",
  },
  heroTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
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
    backgroundColor: "rgba(0, 0, 0, 0.75)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
    overflow: "hidden",
  },
  frostedCircleBtnActive: {
    borderColor: "rgba(56, 189, 248, 0.5)",
    backgroundColor: "rgba(56, 189, 248, 0.16)",
  },
  heroBottomWrap: {
    paddingHorizontal: 20,
    paddingBottom: 32,
    gap: 10,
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
  categoryBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  categoryBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.6,
  },
  pricePill: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(56, 189, 248, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.32)",
  },
  pricePillText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  heroTitle: {
    color: "#FFFFFF",
    fontSize: 32,
    lineHeight: 38,
    fontFamily: "Inter_900Black",
    letterSpacing: -0.8,
    textShadowColor: "rgba(0,0,0,0.45)",
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 6,
  },
  heroLocationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
  },
  locationPinCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(56, 189, 248, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  heroLocationText: {
    color: "rgba(255, 255, 255, 0.82)",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    flex: 1,
  },

  // STATS BAR
  // CONTENT CONTAINER
  contentContainer: {
    paddingHorizontal: 16,
    marginTop: 20,
  },
  socialBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 14,
    marginBottom: 18,
    borderBottomWidth: 0,
  },
  socialBarLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  socialActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 6,
    borderRadius: 16,
  },
  socialActionText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  sectionDivider: {
    height: 0,
    backgroundColor: "transparent",
    marginVertical: 12,
  },
  sectionHeadingTitle: {
    color: colors.foreground,
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
    marginBottom: 14,
  },

  // AT A GLANCE SPECS LIST (Clean, unified on single page)
  specList: {
    backgroundColor: "transparent",
  },
  specRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
    paddingVertical: 14,
    borderBottomWidth: 0,
  },
  specRowLast: {
    borderBottomWidth: 0,
    paddingBottom: 4,
  },
  specIconBox: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  specInfoCol: {
    flex: 1,
  },
  specEyebrow: {
    color: colors.mutedForeground,
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.8,
  },
  specMainText: {
    color: colors.foreground,
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    marginTop: 2,
  },
  specSubText: {
    color: colors.mutedForeground,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: 3,
    lineHeight: 18,
  },
  specActionPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 2,
  },
  specActionPillText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },

  // HOSTED BY (Integrated single-surface layout)
  organizerBlock: {
    gap: 14,
  },
  organizerHeaderRow: {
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
    borderWidth: 1,
    borderColor: colors.border,
  },
  organizerAvatarLetter: {
    color: "#FFFFFF",
    fontSize: 20,
    fontFamily: "Inter_800ExtraBold",
  },
  organizerMetaCol: {
    flex: 1,
  },
  organizerNameRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  organizerName: {
    color: colors.foreground,
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  organizerRole: {
    color: colors.mutedForeground,
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  organizerError: { color: "#FCA5A5", fontSize: 13, fontFamily: "Inter_500Medium", marginTop: 8 },
  organizerActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  organizerBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  organizerBtnOutline: {
    backgroundColor: `${colors.primary}12`,
    borderColor: `${colors.primary}24`,
  },
  getTicketsBtn: {
    marginTop: 10,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: colors.primary,
  },
  getTicketsText: {
    color: colors.primaryForeground,
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  organizerBtnText: {
    color: colors.primary,
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },

  // ABOUT THIS EVENT (Clean typographic single surface)
  aboutBlock: {
    gap: 8,
  },
  storyText: {
    color: colors.mutedForeground,
    fontSize: 14,
    lineHeight: 22,
    fontFamily: "Inter_400Regular",
  },
  readMoreBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-start",
    marginTop: 8,
  },
  readMoreText: {
    color: colors.primary,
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
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  tagPillText: {
    fontSize: 11,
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
    borderBottomWidth: 0,
  },
  guidelineCheckCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  guidelineText: {
    color: colors.mutedForeground,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
    flex: 1,
  },

  // FEATURED EVENTS (3 per row grid)
  featuredHeaderRow: {
    marginBottom: 12,
  },
  featuredSubTitle: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: -8,
  },
  featuredGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 16,
  },
  featuredGridCard: {
    width: "31%",
    gap: 6,
  },
  featuredImageWrap: {
    width: "100%",
    aspectRatio: 1,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: "rgba(255, 255, 255, 0.05)",
  },
  featuredGridImage: {
    width: "100%",
    height: "100%",
    justifyContent: "flex-start",
    alignItems: "flex-start",
    padding: 6,
  },
  featuredGridImageInner: {
    borderRadius: 12,
  },
  featuredTagPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: "rgba(6, 9, 19, 0.8)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
  },
  featuredTagText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontFamily: "Inter_700Bold",
  },
  featuredCardBody: {
    gap: 2,
  },
  featuredDateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  featuredDateText: {
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
  },
  featuredCardTitle: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    lineHeight: 16,
  },
  featuredLocationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  featuredLocationText: {
    fontSize: 10,
    fontFamily: "Inter_400Regular",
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
