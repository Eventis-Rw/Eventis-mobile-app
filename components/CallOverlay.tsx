import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";

import { ScreenShareViewer } from "@/components/call/ScreenShareViewer";
import { BroadcastVideo } from "@/components/live/BroadcastVideo";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import type {
  AddCallContact,
  CallContextValue,
  CameraFacingMode,
  GroupCallParticipant,
} from "@/context/CallContext";
import { useChat } from "@/context/ChatContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import type { ChatContact } from "@/services/chatService";

function initialsOf(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0))
      .join("")
      .toUpperCase() || "?"
  );
}

export function CallOverlay({
  call,
  localStream,
  remoteStream,
  muted,
  cameraEnabled,
  speakerEnabled,
  facingMode,
  isScreenSharing,
  remoteScreenSharing,
  canShareScreen,
  groupRoom,
  groupParticipants,
  groupRevision,
  invitedNames,
  invitedContacts,
  addParticipantToCall,
  acceptCall,
  rejectCall,
  endCall,
  toggleMute,
  toggleCamera,
  toggleSpeaker,
  flipCamera,
  toggleScreenShare,
  stopScreenShare,
  setPreviewStage,
}: CallContextValue) {
  const insets = useAppSafeAreaInsets();
  const { width: winWidth, height: winHeight } = useWindowDimensions();
  const isCompact = winHeight < 720 || winWidth < 375;
  const isLandscape = winWidth > winHeight;
  const stageHeight = Math.max(
    180,
    winHeight -
      insets.top -
      Math.max(insets.bottom, 16) -
      (isLandscape ? 190 : call?.isPreview ? 320 : 275),
  );
  const gridMaxWidth = Math.min(winWidth - 36, isLandscape ? 540 : 380);
  const dockMaxWidth = Math.min(winWidth - 28, isLandscape ? 460 : 396);
  const tileHeights = useMemo(
    () => ({
      solo: Math.round(Math.min(230, Math.max(170, stageHeight * 0.56))),
      duo: Math.round(Math.min(196, Math.max(148, stageHeight * 0.48))),
      grid: Math.round(Math.min(158, Math.max(122, stageHeight * 0.38))),
      trioBottom: Math.round(Math.min(126, Math.max(100, stageHeight * 0.30))),
      compact: Math.round(Math.min(126, Math.max(104, stageHeight * 0.30))),
    }),
    [stageHeight],
  );
  const colors = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const { user } = useAuth();
  const chat = useChat();
  const { getConversation, getContact, searchUsers } = chat;

  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [addSearch, setAddSearch] = useState("");
  const [addBusyId, setAddBusyId] = useState<string | null>(null);
  const [addNotice, setAddNotice] = useState<string | null>(null);
  const [addNoticeTone, setAddNoticeTone] = useState<"success" | "error">("success");
  const [addedThisSession, setAddedThisSession] = useState(0);
  const [directoryResults, setDirectoryResults] = useState<ChatContact[]>([]);
  const [searchingDirectory, setSearchingDirectory] = useState(false);
  const [selfExpanded, setSelfExpanded] = useState(false);
  const [sharePromptOpen, setSharePromptOpen] = useState(false);
  const [screenChromeHidden, setScreenChromeHidden] = useState(false);
  const [screenFitMode, setScreenFitMode] = useState<"contain" | "cover">("contain");
  const [screenZoom, setScreenZoom] = useState(1);
  const [screenZoomResetSignal, setScreenZoomResetSignal] = useState(0);
  const [groupScreenExpanded, setGroupScreenExpanded] = useState(false);

  const acceptPulse = useRef(new Animated.Value(1)).current;
  const ringPulse = useRef(new Animated.Value(0)).current;
  const sharePulse = useRef(new Animated.Value(1)).current;
  const miniOffsetY = useRef(new Animated.Value(0)).current;
  const prevScreenSharingRef = useRef(false);
  const miniBaseY = useRef(0);
  const miniDragBoundsRef = useRef({ min: -48, max: 360 });
  miniDragBoundsRef.current = {
    min: -50,
    max: Math.max(120, winHeight - insets.top - Math.max(insets.bottom, 16) - 180),
  };

  const miniPanResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 8,
        onPanResponderGrant: () => {
          miniOffsetY.stopAnimation((val) => {
            miniBaseY.current = val;
          });
        },
        onPanResponderMove: (_, gesture) => {
          const { min, max } = miniDragBoundsRef.current;
          const next = Math.max(min, Math.min(max, miniBaseY.current + gesture.dy));
          miniOffsetY.setValue(next);
        },
        onPanResponderRelease: (_, gesture) => {
          const { min, max } = miniDragBoundsRef.current;
          const next = Math.max(min, Math.min(max, miniBaseY.current + gesture.dy));
          miniBaseY.current = next;
          miniOffsetY.setValue(next);
        },
      }),
    [miniOffsetY],
  );

  const isIncoming = Boolean(
    call && call.status === "RINGING" && call.direction === "incoming",
  );
  const isRingingPhase = Boolean(call && call.status === "RINGING");

  // Reset UI states automatically when call ends or a new call begins.
  useEffect(() => {
    if (!call) {
      setMinimized(false);
      setSelfExpanded(false);
      setSharePromptOpen(false);
      setScreenChromeHidden(false);
      setScreenFitMode("contain");
      setScreenZoom(1);
      setGroupScreenExpanded(false);
      miniBaseY.current = 0;
      miniOffsetY.setValue(0);
      setAddSheetOpen(false);
      setAddSearch("");
      setAddNotice(null);
      setAddedThisSession(0);
      setDirectoryResults([]);
    }
  }, [call, miniOffsetY]);

  useEffect(() => {
    setMinimized(false);
    setSelfExpanded(false);
    setSharePromptOpen(false);
    setScreenChromeHidden(false);
    setScreenFitMode("contain");
    setScreenZoom(1);
    setGroupScreenExpanded(false);
    miniBaseY.current = 0;
    miniOffsetY.setValue(0);
  }, [call?.id, miniOffsetY]);

  useEffect(() => {
    if (!cameraEnabled || isScreenSharing) setSelfExpanded(false);
  }, [cameraEnabled, isScreenSharing]);

  const anyScreenShareActive = Boolean(
    isScreenSharing ||
      remoteScreenSharing ||
      groupParticipants.some((p) => p.hasScreenShare),
  );

  useEffect(() => {
    if (!anyScreenShareActive) {
      setScreenChromeHidden(false);
      setScreenFitMode("contain");
      setScreenZoom(1);
      setGroupScreenExpanded(false);
      sharePulse.setValue(1);
      return;
    }
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(sharePulse, {
          toValue: 0.35,
          duration: 850,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(sharePulse, {
          toValue: 1,
          duration: 850,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [anyScreenShareActive, sharePulse]);

  // Auto-minimize the call overlay when local screen sharing starts so the user can show their app/screen freely.
  useEffect(() => {
    if (isScreenSharing && !prevScreenSharingRef.current && call && !isIncoming) {
      setAddSheetOpen(false);
      setMinimized(true);
    }
    prevScreenSharingRef.current = isScreenSharing;
  }, [call, isIncoming, isScreenSharing]);

  useEffect(() => {
    if (isIncoming) setMinimized(false);
  }, [isIncoming]);

  // Subtle breathing halo on the caller avatar while Calling / Ringing / Incoming.
  useEffect(() => {
    if (!isRingingPhase) {
      ringPulse.setValue(0);
      return;
    }
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(ringPulse, {
          toValue: 1,
          duration: 1350,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(ringPulse, {
          toValue: 0,
          duration: 100,
          useNativeDriver: true,
        }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [isRingingPhase, ringPulse]);

  // Search Eventis directory when typing in the Add Participant sheet.
  useEffect(() => {
    if (!addSheetOpen) return;
    const q = addSearch.trim();
    if (q.length < 2) {
      setDirectoryResults([]);
      setSearchingDirectory(false);
      return;
    }
    let cancelled = false;
    setSearchingDirectory(true);
    const timer = setTimeout(() => {
      void searchUsers(q, 1)
        .then((page) => {
          if (!cancelled) setDirectoryResults(page.items);
        })
        .catch(() => {
          if (!cancelled) setDirectoryResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingDirectory(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [addSearch, addSheetOpen, searchUsers]);

  // Subtle breathing scale on the incoming Answer button.
  useEffect(() => {
    if (!isIncoming) {
      acceptPulse.setValue(1);
      return;
    }
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(acceptPulse, {
          toValue: 1.07,
          duration: 720,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(acceptPulse, {
          toValue: 1,
          duration: 720,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [isIncoming, acceptPulse]);

  const activeParticipantIds = useMemo(
    () => new Set(groupParticipants.map((p) => p.id)),
    [groupParticipants],
  );

  // Merge live room participants with pending invited contacts so newly added people appear immediately with a "Ringing…" tile.
  const displayedParticipants = useMemo<GroupCallParticipant[]>(() => {
    const existingIds = new Set(groupParticipants.map((p) => p.id));
    const pendingTiles: GroupCallParticipant[] = invitedContacts
      .filter((c) => !existingIds.has(c.id))
      .map((c) => ({
        id: c.id,
        name: c.name,
        avatarUrl: c.avatarUrl,
        isLocal: false,
        isSpeaking: false,
        isMuted: false,
        hasVideo: false,
        isRinging: true,
      }));
    const merged = [...groupParticipants, ...pendingTiles];
    // For a 3-person call, place the 2 remote people side-by-side on top and "You" full-width below.
    if (merged.length === 3) {
      const local = merged.find((p) => p.isLocal);
      const remotes = merged.filter((p) => !p.isLocal);
      if (local && remotes.length === 2) {
        return [...remotes, local];
      }
    }
    return merged;
  }, [groupParticipants, invitedContacts]);

  const currentPeerContactId = useMemo(() => {
    if (!call || call.isGroup) return null;
    const conv = getConversation(call.conversationId);
    return conv?.contactId ?? null;
  }, [call, getConversation]);

  const addableContacts = useMemo(() => {
    const q = addSearch.trim().toLowerCase();
    const byId = new Map<string, ChatContact>();
    for (const c of chat.contacts) {
      if (
        !c.isEventisUser ||
        c.isGroup ||
        c.blocked ||
        c.id.startsWith("group:") ||
        c.id.startsWith("phone:") ||
        (currentPeerContactId && c.id === currentPeerContactId)
      )
        continue;
      if (q && !c.name.toLowerCase().includes(q) && !c.phone.toLowerCase().includes(q))
        continue;
      byId.set(c.id, c);
    }
    for (const c of directoryResults) {
      if (
        !c.isEventisUser ||
        c.isGroup ||
        c.blocked ||
        (currentPeerContactId && c.id === currentPeerContactId) ||
        byId.has(c.id)
      )
        continue;
      byId.set(c.id, c);
    }
    // In Expo Go preview mode, provide sample contacts when the account has fewer than 3 contacts so the user can preview adding people immediately.
    if (call?.isPreview && byId.size < 3) {
      const sampleContacts: ChatContact[] = [
        {
          id: "preview-add-aline",
          name: "Aline Uwase",
          phone: "+250 788 412 090",
          avatarUrl: "",
          headline: "Eventis member",
          isEventisUser: true,
        },
        {
          id: "preview-add-kevin",
          name: "Kevin Mugisha",
          phone: "+250 783 904 211",
          avatarUrl: "",
          headline: "Eventis member",
          isEventisUser: true,
        },
        {
          id: "preview-add-diane",
          name: "Diane Ingabire",
          phone: "+250 789 221 540",
          avatarUrl: "",
          headline: "Eventis member",
          isEventisUser: true,
        },
      ];
      for (const sample of sampleContacts) {
        if (byId.has(sample.id)) continue;
        if (
          q &&
          !sample.name.toLowerCase().includes(q) &&
          !sample.phone.toLowerCase().includes(q)
        )
          continue;
        byId.set(sample.id, sample);
      }
    }
    return [...byId.values()];
  }, [addSearch, call?.isPreview, chat.contacts, currentPeerContactId, directoryResults]);

  if (!call) return null;

  const conversation = getConversation(call.conversationId);
  const avatar =
    call.peerAvatar ||
    (conversation ? getContact(conversation.contactId)?.avatarUrl : undefined);
  const initials = initialsOf(call.peerName);

  const isFindLove = call.service === "FINDLOVE";
  const isGroup = Boolean(call.isGroup);
  const brandAccent = isFindLove
    ? isDark
      ? "#F0599A"
      : "#DB2777"
    : colors.primary;
  const gradientColors: readonly [string, string, string] = isDark
    ? [colors.background, colors.card, colors.background]
    : [colors.background, colors.secondary, colors.background];

  const video = call.type === "VIDEO";
  const ringing = call.status === "RINGING";
  const incoming = ringing && call.direction === "incoming";
  const peerRinging = Boolean(call.peerRinging);
  const connected = !ringing && call.connectionState === "connected";

  const hasRemoteVideo =
    !isGroup &&
    connected &&
    remoteStream?.getVideoTracks?.().length > 0 &&
    (video || remoteScreenSharing);
  const hasLocalVideo =
    !isGroup &&
    video &&
    cameraEnabled &&
    !isScreenSharing &&
    Boolean(localStream || call.isPreview);
  const showSelfFullScreen = selfExpanded && hasLocalVideo;
  const showDirectVideo = hasRemoteVideo || showSelfFullScreen;
  const showGroupStage = isGroup && !incoming && displayedParticipants.length > 0;
  const activeGroupScreenSharer = showGroupStage
    ? displayedParticipants.find((p) => p.hasScreenShare)
    : undefined;
  const showExpandedGroupScreen = Boolean(
    groupScreenExpanded &&
      activeGroupScreenSharer &&
      !activeGroupScreenSharer.isLocal &&
      activeGroupScreenSharer.participant,
  );
  const viewingDirectRemoteScreen = Boolean(
    hasRemoteVideo && remoteScreenSharing && !showSelfFullScreen,
  );
  const viewingZoomableScreen =
    viewingDirectRemoteScreen || showExpandedGroupScreen;
  const activeScreenSharerName = showExpandedGroupScreen
    ? activeGroupScreenSharer?.name || "Participant"
    : call.peerName;
  const hideChromeForScreen = viewingZoomableScreen && screenChromeHidden;
  const screenStageInsetTop = hideChromeForScreen
    ? 0
    : insets.top + (isLandscape ? 56 : 102);
  const screenStageInsetBottom = hideChromeForScreen
    ? 0
    : Math.max(insets.bottom, 16) + (isLandscape ? 132 : isCompact ? 162 : 176);

  // Context-aware label & icon for the primary call termination button.
  const endAction: {
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    rotateIcon: boolean;
  } = isGroup
    ? { label: "Leave call", icon: "exit-outline", rotateIcon: false }
    : ringing || !connected
      ? { label: "Cancel call", icon: "call", rotateIcon: true }
      : video
        ? { label: "End video call", icon: "call", rotateIcon: true }
        : { label: "End voice call", icon: "call", rotateIcon: true };
  const showAmbientPhoto = Boolean(
    avatar && !showDirectVideo && !showGroupStage && !isScreenSharing,
  );

  const onMedia = showDirectVideo || showExpandedGroupScreen;
  const heroFg = onMedia || isDark ? "#FFFFFF" : colors.foreground;
  const heroMuted = onMedia
    ? "rgba(255,255,255,0.85)"
    : isDark
      ? "rgba(255,255,255,0.72)"
      : colors.mutedForeground;
  const pillBg = onMedia
    ? "rgba(0,0,0,0.52)"
    : isDark
      ? "rgba(255,255,255,0.1)"
      : colors.card;
  const pillBorder = onMedia
    ? "rgba(255,255,255,0.22)"
    : isDark
      ? "rgba(255,255,255,0.14)"
      : colors.border;
  const headerBtnBg = onMedia
    ? "rgba(0,0,0,0.48)"
    : isDark
      ? "rgba(255,255,255,0.12)"
      : colors.secondary;
  const headerBtnBorder = onMedia
    ? "rgba(255,255,255,0.18)"
    : isDark
      ? "rgba(255,255,255,0.14)"
      : colors.border;
  const headerBtnIcon = onMedia || isDark ? "#FFFFFF" : colors.foreground;
  const dockBg = isDark
    ? "rgba(20, 20, 22, 0.88)"
    : "rgba(255, 255, 255, 0.94)";
  const dockBorder = isDark ? "rgba(255,255,255,0.12)" : colors.border;
  const dockFg = isDark ? "rgba(255,255,255,0.9)" : colors.foreground;
  const utilIdleBg = isDark ? "rgba(255,255,255,0.12)" : colors.secondary;
  const utilIdleBorder = isDark ? "rgba(255,255,255,0.14)" : colors.border;
  const utilIdleIcon = isDark ? "#FFFFFF" : colors.foreground;
  const utilActiveBg = isDark ? "#FFFFFF" : colors.foreground;
  const utilActiveIcon = isDark ? "#111113" : colors.background;

  const statusText = call.error
    ? call.error
    : incoming
      ? isGroup
        ? video
          ? "Incoming group video call"
          : "Incoming group voice call"
        : video
          ? "Incoming video call"
          : "Incoming voice call"
      : ringing
        ? peerRinging
          ? "Ringing…"
          : "Calling…"
        : connected
          ? isGroup
            ? `${groupParticipants.length} in call`
            : "Connected"
          : "Connecting…";

  const statusDotColor = call.error
    ? "#EF4444"
    : connected || incoming || peerRinging
      ? "#22C55E"
      : brandAccent;

  const canFlipCamera =
    !isScreenSharing &&
    video &&
    cameraEnabled &&
    (Boolean(localStream) || Boolean(groupRoom) || Boolean(call.isPreview));
  const canAddPeople =
    !incoming && !isFindLove && (!chat.isDemoMode || Boolean(call.isPreview));
  const showShareInDock = canShareScreen && !incoming;
  // Keep dock to <= 5 spacious buttons: on video calls with Share visible, "Add" remains in the top-right header.
  const showAddInDock = canAddPeople && !(video && showShareInDock);

  const handleInvitePerson = async (contact: ChatContact) => {
    if (addBusyId) return;
    setAddBusyId(contact.id);
    setAddNotice(null);
    try {
      const target: AddCallContact = {
        id: contact.id,
        name: contact.name,
        avatarUrl: contact.avatarUrl,
      };
      await addParticipantToCall(target);
      setAddedThisSession((n) => n + 1);
      setAddNoticeTone("success");
      setAddNotice(`Calling ${contact.name}…`);
    } catch (err) {
      setAddNoticeTone("error");
      setAddNotice(
        err instanceof Error ? err.message : "Could not add this person.",
      );
    } finally {
      setAddBusyId(null);
    }
  };

  const avatarSize = isCompact ? 122 : 148;
  const ringPulseScale = ringPulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.38],
  });
  const ringPulseOpacity = ringPulse.interpolate({
    inputRange: [0, 0.25, 1],
    outputRange: [0.42, 0.28, 0],
  });

  // Minimized non-blocking floating call bar so the user can chat & scroll freely while on a call.
  if (minimized && !incoming) {
    return (
      <View pointerEvents="box-none" style={callStyles.minimizedHost}>
        {/* Keep hidden web audio alive while minimized on web */}
        {Platform.OS === "web" && !isGroup && remoteStream && !showDirectVideo ? (
          <WebCallVideo
            stream={remoteStream}
            local={false}
            facingMode={facingMode}
            style={{ display: "none" }}
          />
        ) : null}

        <Animated.View
          style={[
            callStyles.minimizedPillWrap,
            {
              top: insets.top + 58,
              transform: [{ translateY: miniOffsetY }],
            },
          ]}
          {...miniPanResponder.panHandlers}
        >
          <View
            style={[
              callStyles.minimizedPill,
              {
                backgroundColor: isDark
                  ? "rgba(18, 24, 34, 0.96)"
                  : "rgba(15, 23, 42, 0.94)",
                borderColor: isScreenSharing
                  ? brandAccent
                  : connected
                    ? "rgba(34, 197, 94, 0.45)"
                    : `${brandAccent}66`,
              },
            ]}
          >
            <Pressable
              onPress={() => setMinimized(false)}
              accessibilityRole="button"
              accessibilityLabel={`Return to call with ${call.peerName}`}
              style={({ pressed }) => [
                callStyles.minimizedMainPress,
                { opacity: pressed ? 0.82 : 1 },
              ]}
            >
              {showDirectVideo ? (
                <View style={callStyles.minimizedVideoThumb}>
                  <CallMediaView
                    stream={remoteStream}
                    facingMode={facingMode}
                    style={StyleSheet.absoluteFill}
                  />
                </View>
              ) : (
                <View style={callStyles.minimizedAvatarWrap}>
                  {avatar ? (
                    <Image
                      source={{ uri: avatar }}
                      style={callStyles.minimizedAvatar}
                      resizeMode="cover"
                    />
                  ) : (
                    <View
                      style={[
                        callStyles.minimizedAvatar,
                        { backgroundColor: brandAccent },
                      ]}
                    >
                      <Text style={callStyles.minimizedInitials}>
                        {initials}
                      </Text>
                    </View>
                  )}
                  <View
                    style={[
                      callStyles.minimizedDot,
                      { backgroundColor: statusDotColor },
                    ]}
                  />
                </View>
              )}

              <View style={callStyles.minimizedCopy}>
                <Text numberOfLines={1} style={callStyles.minimizedName}>
                  {call.peerName}
                </Text>
                <View style={callStyles.minimizedMetaRow}>
                  {isScreenSharing ? (
                    <>
                      <Animated.View
                        style={[
                          callStyles.livePulseDot,
                          { opacity: sharePulse },
                        ]}
                      />
                      <Text
                        numberOfLines={1}
                        style={[callStyles.minimizedStatus, { color: "#38BDF8" }]}
                      >
                        Sharing
                      </Text>
                      {connected && call.connectedAt ? (
                        <CallDuration
                          start={call.connectedAt}
                          compact
                          color="rgba(255,255,255,0.72)"
                        />
                      ) : null}
                    </>
                  ) : connected && !call.error && call.connectedAt ? (
                    <CallDuration
                      start={call.connectedAt}
                      compact
                      color="#86EFAC"
                    />
                  ) : (
                    <Text
                      numberOfLines={1}
                      style={[
                        callStyles.minimizedStatus,
                        { color: call.error ? "#FCA5A5" : "#BAE6FD" },
                      ]}
                    >
                      {statusText}
                    </Text>
                  )}
                  {!isScreenSharing && !isCompact ? (
                    <Text style={callStyles.minimizedHint}>· Tap to expand</Text>
                  ) : null}
                </View>
              </View>
            </Pressable>

            <View style={callStyles.minimizedActions}>
              {isScreenSharing ? (
                <Pressable
                  onPress={() => void stopScreenShare()}
                  accessibilityRole="button"
                  accessibilityLabel="Stop sharing screen"
                  style={({ pressed }) => [
                    callStyles.minimizedStopShareBtn,
                    { opacity: pressed ? 0.78 : 1 },
                  ]}
                >
                  <Ionicons name="stop-circle-outline" size={14} color="#FFFFFF" />
                  <Text style={callStyles.minimizedStopShareText}>Stop</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={toggleMute}
                disabled={ringing && !localStream && !groupRoom && !call.isPreview}
                accessibilityRole="button"
                accessibilityLabel={muted ? "Unmute microphone" : "Mute microphone"}
                style={({ pressed }) => [
                  callStyles.minimizedActionBtn,
                  {
                    backgroundColor: muted
                      ? "#FFFFFF"
                      : "rgba(255,255,255,0.14)",
                    opacity:
                      ringing && !localStream && !groupRoom && !call.isPreview
                        ? 0.4
                        : pressed
                          ? 0.72
                          : 1,
                  },
                ]}
              >
                <Ionicons
                  name={muted ? "mic-off" : "mic"}
                  size={16}
                  color={muted ? "#0F172A" : "#FFFFFF"}
                />
              </Pressable>

              <Pressable
                onPress={() => void endCall()}
                accessibilityRole="button"
                accessibilityLabel={endAction.label}
                style={({ pressed }) => [
                  callStyles.minimizedActionBtn,
                  {
                    backgroundColor: "#EF4444",
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
              >
                <Ionicons
                  name={endAction.icon}
                  size={16}
                  color="#FFFFFF"
                  style={
                    endAction.rotateIcon
                      ? { transform: [{ rotate: "135deg" }] }
                      : undefined
                  }
                />
              </Pressable>
            </View>
          </View>
        </Animated.View>
      </View>
    );
  }

  return (
    <Modal
      visible
      animationType="fade"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => {
        if (!incoming) setMinimized(true);
      }}
    >
      <View style={[callStyles.screen, { backgroundColor: colors.background }]}>
        {/* Brand-themed gradient base */}
        <LinearGradient colors={gradientColors} style={StyleSheet.absoluteFill} />

        {/* Subtle blurred ambient backdrop when peer has a photo (keeps header & avatar crisp) */}
        {showAmbientPhoto && avatar ? (
          <>
            <Image
              source={{ uri: avatar }}
              blurRadius={28}
              style={[StyleSheet.absoluteFill, { opacity: isDark ? 0.32 : 0.16 }]}
              resizeMode="cover"
            />
            <LinearGradient
              colors={
                isDark
                  ? ["rgba(0,0,0,0.68)", "rgba(0,0,0,0.48)", "rgba(0,0,0,0.82)"]
                  : ["rgba(240,244,250,0.84)", "rgba(240,244,250,0.72)", "rgba(240,244,250,0.92)"]
              }
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
          </>
        ) : null}

        {/* Hidden Web audio element for 1-on-1 voice-only WebRTC streams on web */}
        {Platform.OS === "web" && !isGroup && remoteStream && !showDirectVideo && (
          <WebCallVideo
            stream={remoteStream}
            local={false}
            facingMode={facingMode}
            style={{ display: "none" }}
          />
        )}

        {/* Full-screen video for 1-on-1 video calls (remote or expanded self preview) */}
        {showSelfFullScreen ? (
          localStream ? (
            <CallMediaView
              stream={localStream}
              local
              isPip={false}
              facingMode={facingMode}
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <LinearGradient
              colors={
                facingMode === "user"
                  ? ["#27272A", "#18181B", "#09090B"]
                  : ["#14532D", "#18181B", "#09090B"]
              }
              style={[
                StyleSheet.absoluteFill,
                { alignItems: "center", justifyContent: "center", gap: 8 },
              ]}
            >
              <Ionicons
                name={facingMode === "user" ? "person" : "image-outline"}
                size={56}
                color="rgba(255,255,255,0.85)"
              />
              <Text style={[callStyles.pipPreviewLabel, { fontSize: 15 }]}>
                {facingMode === "user" ? "Your front camera" : "Your back camera"}
              </Text>
            </LinearGradient>
          )
        ) : showExpandedGroupScreen && activeGroupScreenSharer?.participant ? (
          <ScreenShareViewer
            resetKey={`${call.id}-${activeGroupScreenSharer.id}-group`}
            resetSignal={screenZoomResetSignal}
            insetTop={screenStageInsetTop}
            insetBottom={screenStageInsetBottom}
            onToggleChrome={() => setScreenChromeHidden((prev) => !prev)}
            onZoomChange={setScreenZoom}
          >
            <BroadcastVideo
              participant={activeGroupScreenSharer.participant}
              revision={groupRevision}
              source="screen_share"
              objectFit={screenFitMode}
            />
          </ScreenShareViewer>
        ) : hasRemoteVideo ? (
          remoteScreenSharing ? (
            <ScreenShareViewer
              resetKey={`${call.id}-direct-screen`}
              resetSignal={screenZoomResetSignal}
              insetTop={screenStageInsetTop}
              insetBottom={screenStageInsetBottom}
              onToggleChrome={() => setScreenChromeHidden((prev) => !prev)}
              onZoomChange={setScreenZoom}
            >
              <CallMediaView
                stream={remoteStream}
                isPip={false}
                objectFit={screenFitMode}
                facingMode={facingMode}
                style={StyleSheet.absoluteFill}
              />
            </ScreenShareViewer>
          ) : (
            <CallMediaView
              stream={remoteStream}
              isPip={false}
              objectFit="cover"
              facingMode={facingMode}
              style={StyleSheet.absoluteFill}
            />
          )
        ) : null}

        {/* Top & bottom readability scrims when video is live (hidden in cinema fullscreen mode) */}
        {(showDirectVideo || showExpandedGroupScreen) && !hideChromeForScreen ? (
          <>
            <LinearGradient
              colors={["rgba(0,0,0,0.72)", "transparent"]}
              style={callStyles.videoTopScrim}
              pointerEvents="none"
            />
            <LinearGradient
              colors={["transparent", "rgba(0,0,0,0.78)"]}
              style={callStyles.videoBottomScrim}
              pointerEvents="none"
            />
          </>
        ) : null}

        <View
          pointerEvents="box-none"
          style={[
            callStyles.layout,
            {
              paddingTop: insets.top + 6,
              paddingBottom: Math.max(insets.bottom, 16) + 16,
            },
          ]}
        >
          {/* Unified WhatsApp-Style Top Header (hidden during cinema fullscreen viewing) */}
          {!hideChromeForScreen ? (
          <View style={callStyles.unifiedHeaderRow}>
            {!incoming ? (
              <Pressable
                onPress={() => {
                  setAddSheetOpen(false);
                  setMinimized(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Minimize call to keep chatting"
                style={({ pressed }) => [
                  callStyles.topCircleBtn,
                  {
                    backgroundColor: headerBtnBg,
                    borderColor: headerBtnBorder,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                <Ionicons
                  name="chevron-down"
                  size={21}
                  color={headerBtnIcon}
                />
              </Pressable>
            ) : (
              <View style={callStyles.topHeaderSpacer} />
            )}

            <View style={callStyles.headerIdentityCenter}>
              <View style={callStyles.encryptedRow}>
                <Ionicons
                  name="lock-closed"
                  size={10}
                  color={heroMuted}
                />
                <Text style={[callStyles.encryptedText, { color: heroMuted }]}>
                  End-to-end encrypted
                </Text>
              </View>

              <Text
                numberOfLines={1}
                style={[
                  callStyles.headerCallerName,
                  { color: heroFg },
                  (showGroupStage || showDirectVideo) &&
                    callStyles.headerCallerNameCompact,
                ]}
              >
                {call.peerName}
              </Text>

              <View
                style={[
                  callStyles.headerStatusRow,
                  call.error
                    ? [
                        callStyles.statusErrorPill,
                        {
                          backgroundColor: "rgba(239,68,68,0.18)",
                          borderColor: "rgba(239,68,68,0.45)",
                        },
                      ]
                    : undefined,
                ]}
              >
                <View
                  style={[
                    callStyles.serviceBadgeDot,
                    { backgroundColor: statusDotColor },
                  ]}
                />
                {call.error ? (
                  <Text
                    style={[
                      callStyles.headerStatusText,
                      { color: isDark || onMedia ? "#FCA5A5" : "#DC2626" },
                    ]}
                    numberOfLines={1}
                  >
                    {call.error}
                  </Text>
                ) : connected && call.connectedAt ? (
                  <>
                    <CallDuration
                      start={call.connectedAt}
                      compact
                      color={heroMuted}
                    />
                    {showGroupStage ? (
                      <Text
                        style={[
                          callStyles.headerStatusText,
                          { color: heroMuted },
                        ]}
                      >
                        · {displayedParticipants.length} in call
                      </Text>
                    ) : null}
                  </>
                ) : (
                  <Text
                    numberOfLines={1}
                    style={[
                      callStyles.headerStatusText,
                      { color: heroMuted },
                    ]}
                  >
                    {statusText}
                  </Text>
                )}
              </View>
            </View>

            {canAddPeople ? (
              <Pressable
                onPress={() => {
                  setAddNotice(null);
                  setAddedThisSession(0);
                  setAddSheetOpen(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Add people to call"
                style={({ pressed }) => [
                  callStyles.topCircleBtn,
                  {
                    backgroundColor: headerBtnBg,
                    borderColor: headerBtnBorder,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                <Ionicons
                  name="person-add-outline"
                  size={18}
                  color={headerBtnIcon}
                />
              </Pressable>
            ) : (
              <View style={callStyles.topHeaderSpacer} />
            )}
          </View>
          ) : (
            <View style={callStyles.cinemaTopRow} pointerEvents="box-none">
              <View style={callStyles.screenShareBadge}>
                <Animated.View
                  style={[callStyles.livePulseDot, { opacity: sharePulse }]}
                />
                <Text style={callStyles.screenShareBadgeText} numberOfLines={1}>
                  {activeScreenSharerName}
                </Text>
              </View>
              <View style={callStyles.cinemaTopControls}>
                {screenZoom > 1.05 ? (
                  <Pressable
                    onPress={() => setScreenZoomResetSignal((n) => n + 1)}
                    accessibilityRole="button"
                    accessibilityLabel="Reset zoom"
                    style={callStyles.screenControlPill}
                  >
                    <Text style={callStyles.screenControlPillText}>
                      {screenZoom.toFixed(1)}× · Reset
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() =>
                    setScreenFitMode((m) => (m === "contain" ? "cover" : "contain"))
                  }
                  accessibilityRole="button"
                  accessibilityLabel={
                    screenFitMode === "contain" ? "Fill screen" : "Fit screen"
                  }
                  style={callStyles.screenControlPill}
                >
                  <Ionicons
                    name={
                      screenFitMode === "contain"
                        ? "expand-outline"
                        : "contract-outline"
                    }
                    size={13}
                    color="#FFFFFF"
                  />
                  <Text style={callStyles.screenControlPillText}>
                    {screenFitMode === "contain" ? "Fill" : "Fit"}
                  </Text>
                </Pressable>
                {showExpandedGroupScreen ? (
                  <Pressable
                    onPress={() => {
                      setGroupScreenExpanded(false);
                      setScreenChromeHidden(false);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Exit full-screen presentation"
                    style={callStyles.screenControlPill}
                  >
                    <Ionicons name="grid-outline" size={13} color="#FFFFFF" />
                    <Text style={callStyles.screenControlPillText}>Grid</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          )}

          {/* Expo Go UI Preview state switcher (never shown in real APK / TestFlight builds) */}
          {call.isPreview && setPreviewStage ? (
            <View style={callStyles.previewSwitcher}>
              {(
                [
                  { id: "calling", label: "Calling" },
                  { id: "ringing", label: "Ringing" },
                  { id: "incoming", label: "Incoming" },
                  { id: "connected", label: "Active" },
                  { id: "group", label: "Group" },
                ] as const
              ).map((tab) => {
                const activeTab =
                  (tab.id === "group" && isGroup) ||
                  (tab.id === "incoming" && !isGroup && incoming) ||
                  (tab.id === "calling" && !isGroup && ringing && !incoming && !peerRinging) ||
                  (tab.id === "ringing" && !isGroup && ringing && !incoming && peerRinging) ||
                  (tab.id === "connected" && !isGroup && connected);
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => setPreviewStage(tab.id)}
                    style={[
                      callStyles.previewChip,
                      {
                        backgroundColor: activeTab ? brandAccent : pillBg,
                        borderColor: activeTab ? brandAccent : pillBorder,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        callStyles.previewChipText,
                        { color: activeTab ? "#FFFFFF" : heroFg },
                      ]}
                    >
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {/* Floating PiP on 1-on-1 Video Calls — tap to swap your video full-screen ↔ caller video */}
          {hasLocalVideo ? (
            <Pressable
              onPress={() => setSelfExpanded((prev) => !prev)}
              accessibilityRole="button"
              accessibilityLabel={
                showSelfFullScreen
                  ? `Switch back to ${call.peerName}'s video`
                  : "View your video full screen"
              }
              style={[
                callStyles.pipContainer,
                {
                  top: insets.top + (call.isPreview ? 126 : 92),
                  width: isCompact ? 86 : 100,
                  height: isCompact ? 122 : 142,
                  borderColor: `${brandAccent}88`,
                },
              ]}
            >
              {showSelfFullScreen ? (
                hasRemoteVideo ? (
                  <CallMediaView
                    stream={remoteStream}
                    isPip
                    facingMode={facingMode}
                    style={StyleSheet.absoluteFill}
                  />
                ) : (
                  <LinearGradient
                    colors={["#1E293B", "#0F172A"]}
                    style={callStyles.pipPreviewPlaceholder}
                  >
                    {avatar ? (
                      <Image
                        source={{ uri: avatar }}
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 22,
                          marginBottom: 4,
                        }}
                        resizeMode="cover"
                      />
                    ) : (
                      <View
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 22,
                          backgroundColor: brandAccent,
                          alignItems: "center",
                          justifyContent: "center",
                          marginBottom: 4,
                        }}
                      >
                        <Text
                          style={{
                            color: "#FFFFFF",
                            fontSize: 16,
                            fontFamily: "Inter_700Bold",
                          }}
                        >
                          {initials}
                        </Text>
                      </View>
                    )}
                    <Text
                      numberOfLines={1}
                      style={callStyles.pipPreviewLabel}
                    >
                      {call.peerName}
                    </Text>
                  </LinearGradient>
                )
              ) : localStream ? (
                <CallMediaView
                  stream={localStream}
                  local
                  isPip
                  facingMode={facingMode}
                  style={StyleSheet.absoluteFill}
                />
              ) : (
                <LinearGradient
                  colors={
                    facingMode === "user"
                      ? ["#27272A", "#18181B"]
                      : ["#14532D", "#18181B"]
                  }
                  style={callStyles.pipPreviewPlaceholder}
                >
                  <Ionicons
                    name={facingMode === "user" ? "person" : "image-outline"}
                    size={26}
                    color="rgba(255,255,255,0.85)"
                  />
                  <Text style={callStyles.pipPreviewLabel}>
                    {facingMode === "user" ? "You (Front)" : "You (Back)"}
                  </Text>
                </LinearGradient>
              )}
              <View style={callStyles.pipFlipBadge}>
                <Ionicons
                  name={
                    showSelfFullScreen
                      ? "contract-outline"
                      : "expand-outline"
                  }
                  size={13}
                  color="#FFFFFF"
                />
              </View>
            </Pressable>
          ) : null}

          {/* Screen sharing status & viewer controls bar (1-on-1 or expanded group screen) */}
          {!hideChromeForScreen &&
          (viewingZoomableScreen || (isScreenSharing && showDirectVideo)) ? (
            <View style={callStyles.screenBannerRow} pointerEvents="box-none">
              {viewingZoomableScreen ? (
                <View style={callStyles.screenShareBadge}>
                  <Animated.View
                    style={[callStyles.livePulseDot, { opacity: sharePulse }]}
                  />
                  <Ionicons name="desktop-outline" size={13} color="#38BDF8" />
                  <Text style={callStyles.screenShareBadgeText} numberOfLines={1}>
                    {activeScreenSharerName} is sharing
                  </Text>
                </View>
              ) : null}

              {viewingZoomableScreen && screenZoom > 1.05 ? (
                <Pressable
                  onPress={() => setScreenZoomResetSignal((n) => n + 1)}
                  accessibilityRole="button"
                  accessibilityLabel="Reset screen zoom"
                  style={callStyles.screenControlPill}
                >
                  <Ionicons name="search-outline" size={12} color="#38BDF8" />
                  <Text style={callStyles.screenControlPillText}>
                    {screenZoom.toFixed(1)}× · Reset
                  </Text>
                </Pressable>
              ) : null}

              {viewingZoomableScreen ? (
                <Pressable
                  onPress={() =>
                    setScreenFitMode((m) => (m === "contain" ? "cover" : "contain"))
                  }
                  accessibilityRole="button"
                  accessibilityLabel={
                    screenFitMode === "contain" ? "Fill screen" : "Fit full screen"
                  }
                  style={callStyles.screenControlPill}
                >
                  <Ionicons
                    name={
                      screenFitMode === "contain"
                        ? "expand-outline"
                        : "contract-outline"
                    }
                    size={13}
                    color="#FFFFFF"
                  />
                  <Text style={callStyles.screenControlPillText}>
                    {screenFitMode === "contain" ? "Fill" : "Fit"}
                  </Text>
                </Pressable>
              ) : null}

              {showExpandedGroupScreen ? (
                <Pressable
                  onPress={() => {
                    setGroupScreenExpanded(false);
                    setScreenChromeHidden(false);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Back to group grid"
                  style={callStyles.screenControlPill}
                >
                  <Ionicons name="grid-outline" size={13} color="#FFFFFF" />
                  <Text style={callStyles.screenControlPillText}>Grid</Text>
                </Pressable>
              ) : null}

              {isScreenSharing && showDirectVideo ? (
                <Pressable
                  onPress={() => void stopScreenShare()}
                  accessibilityRole="button"
                  accessibilityLabel="Stop sharing screen"
                  style={({ pressed }) => [
                    callStyles.screenShareStopPill,
                    { opacity: pressed ? 0.8 : 1 },
                  ]}
                >
                  <Ionicons name="stop-circle-outline" size={14} color="#FFFFFF" />
                  <Text style={callStyles.screenShareStopPillText}>
                    Sharing · Stop
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {/* Center Stage: Group Grid OR Sharing Card OR Centered Circular Caller Avatar */}
          {showGroupStage && !showExpandedGroupScreen ? (
            <ScrollView
              style={callStyles.groupScroll}
              contentContainerStyle={callStyles.groupGridContent}
              showsVerticalScrollIndicator={false}
            >
              {activeGroupScreenSharer ? (
                <View
                  style={[
                    callStyles.groupScreenStage,
                    {
                      maxWidth: gridMaxWidth,
                      height: activeGroupScreenSharer.isLocal
                        ? 172
                        : Math.round(Math.min(340, Math.max(210, stageHeight * 0.54))),
                      borderColor: `${brandAccent}66`,
                    },
                  ]}
                >
                  {activeGroupScreenSharer.isLocal ? (
                    <View style={callStyles.selfShareCardInner}>
                      <View
                        style={[
                          callStyles.selfShareIconRing,
                          { backgroundColor: `${brandAccent}24`, borderColor: `${brandAccent}55` },
                        ]}
                      >
                        <Ionicons name="desktop-outline" size={24} color={brandAccent} />
                      </View>
                      <View style={callStyles.selfShareLiveRow}>
                        <Animated.View
                          style={[callStyles.livePulseDot, { opacity: sharePulse }]}
                        />
                        <Text style={callStyles.selfShareTitle}>
                          You’re sharing your screen
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => void stopScreenShare()}
                        accessibilityRole="button"
                        accessibilityLabel="Stop sharing screen"
                        style={({ pressed }) => [
                          callStyles.selfShareStopBtn,
                          { opacity: pressed ? 0.82 : 1 },
                        ]}
                      >
                        <Ionicons name="stop-circle-outline" size={16} color="#FFFFFF" />
                        <Text style={callStyles.selfShareStopText}>Stop sharing</Text>
                      </Pressable>
                    </View>
                  ) : activeGroupScreenSharer.participant ? (
                    <>
                      <BroadcastVideo
                        participant={activeGroupScreenSharer.participant}
                        revision={groupRevision}
                        source="screen_share"
                        objectFit="contain"
                      />
                      <View style={callStyles.groupScreenStageBadge}>
                        <Animated.View
                          style={[callStyles.livePulseDot, { opacity: sharePulse }]}
                        />
                        <Text style={callStyles.screenShareBadgeText} numberOfLines={1}>
                          {activeGroupScreenSharer.name} is sharing
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => {
                          setGroupScreenExpanded(true);
                          setScreenChromeHidden(false);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`Expand ${activeGroupScreenSharer.name}'s shared screen`}
                        style={({ pressed }) => [
                          callStyles.groupScreenExpandBtn,
                          { opacity: pressed ? 0.78 : 1 },
                        ]}
                      >
                        <Ionicons name="expand-outline" size={14} color="#FFFFFF" />
                        <Text style={callStyles.screenControlPillText}>Full screen</Text>
                      </Pressable>
                    </>
                  ) : null}
                </View>
              ) : null}

              <View style={[callStyles.groupGrid, { maxWidth: gridMaxWidth }]}>
                {displayedParticipants.map((member, index) => {
                  const total = displayedParticipants.length;
                  const layoutMode:
                    | "solo"
                    | "duo"
                    | "trioBottom"
                    | "grid"
                    | "compact" =
                    total === 1
                      ? "solo"
                      : total === 2
                        ? "duo"
                        : total === 3 && index === 2
                          ? "trioBottom"
                          : total >= 5
                            ? "compact"
                            : "grid";
                  const tileHeight =
                    layoutMode === "solo"
                      ? tileHeights.solo
                      : layoutMode === "duo"
                        ? tileHeights.duo
                        : layoutMode === "trioBottom"
                          ? tileHeights.trioBottom
                          : layoutMode === "compact"
                            ? tileHeights.compact
                            : tileHeights.grid;
                  return (
                    <GroupParticipantTile
                      key={member.id}
                      member={member}
                      video={video}
                      revision={groupRevision}
                      accent={brandAccent}
                      isDark={isDark}
                      tileBg={colors.card}
                      tileBorder={colors.border}
                      layoutMode={layoutMode}
                      tileHeight={tileHeight}
                      avatarUrl={
                        member.avatarUrl ||
                        (member.isLocal
                          ? user?.avatarUrl || undefined
                          : getContact(member.id)?.avatarUrl)
                      }
                    />
                  );
                })}
              </View>

              {displayedParticipants.length === 1 ? (
                <View style={callStyles.waitingRow}>
                  <Ionicons
                    name="radio-outline"
                    size={15}
                    color={colors.mutedForeground}
                  />
                  <Text
                    style={[
                      callStyles.waitingBannerText,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    {invitedNames.length
                      ? `Waiting for ${invitedNames.join(", ")} to join…`
                      : "Waiting for others to join…"}
                  </Text>
                </View>
              ) : null}
            </ScrollView>
          ) : isScreenSharing && !showDirectVideo ? (
            <View style={callStyles.hero}>
              <View
                style={[
                  callStyles.selfShareCard,
                  {
                    backgroundColor: isDark
                      ? "rgba(24, 24, 27, 0.86)"
                      : "rgba(255, 255, 255, 0.92)",
                    borderColor: `${brandAccent}55`,
                  },
                ]}
              >
                <View
                  style={[
                    callStyles.selfShareIconRing,
                    {
                      backgroundColor: `${brandAccent}20`,
                      borderColor: `${brandAccent}55`,
                    },
                  ]}
                >
                  <Ionicons name="desktop-outline" size={30} color={brandAccent} />
                </View>
                <Text
                  style={[
                    callStyles.selfShareTitle,
                    { color: colors.foreground },
                  ]}
                >
                  You’re sharing your screen
                </Text>
                <Text
                  style={[
                    callStyles.selfShareSub,
                    { color: colors.mutedForeground },
                  ]}
                >
                  Everything on your display is visible to {call.peerName}. Minimize to switch apps.
                </Text>
                <View style={callStyles.selfShareBtnRow}>
                  <Pressable
                    onPress={() => setMinimized(true)}
                    accessibilityRole="button"
                    accessibilityLabel="Minimize call while sharing screen"
                    style={({ pressed }) => [
                      callStyles.selfShareMinBtn,
                      {
                        backgroundColor: colors.secondary,
                        borderColor: colors.border,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <Ionicons
                      name="chevron-down"
                      size={16}
                      color={colors.foreground}
                    />
                    <Text
                      style={[
                        callStyles.selfShareMinText,
                        { color: colors.foreground },
                      ]}
                    >
                      Minimize
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void stopScreenShare()}
                    accessibilityRole="button"
                    accessibilityLabel="Stop sharing screen"
                    style={({ pressed }) => [
                      callStyles.selfShareStopBtn,
                      { opacity: pressed ? 0.82 : 1 },
                    ]}
                  >
                    <Ionicons
                      name="stop-circle-outline"
                      size={16}
                      color="#FFFFFF"
                    />
                    <Text style={callStyles.selfShareStopText}>Stop sharing</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          ) : !showDirectVideo && !showExpandedGroupScreen ? (
            <View style={callStyles.hero}>
              <View
                style={[
                  callStyles.avatarStage,
                  { width: avatarSize + 64, height: avatarSize + 64 },
                ]}
              >
                {ringing ? (
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      callStyles.avatarPulseRing,
                      {
                        width: avatarSize + 18,
                        height: avatarSize + 18,
                        borderRadius: (avatarSize + 18) / 2,
                        borderColor: statusDotColor,
                        opacity: ringPulseOpacity,
                        transform: [{ scale: ringPulseScale }],
                      },
                    ]}
                  />
                ) : null}

                <View
                  style={[
                    callStyles.avatarOuterRing,
                    {
                      borderColor: connected
                        ? "rgba(34, 197, 94, 0.52)"
                        : `${brandAccent}55`,
                      backgroundColor: connected
                        ? "rgba(34, 197, 94, 0.1)"
                        : `${brandAccent}14`,
                      borderRadius: (avatarSize + 18) / 2,
                    },
                  ]}
                >
                  <View
                    style={[
                      callStyles.avatarCircle,
                      {
                        backgroundColor: brandAccent,
                        width: avatarSize,
                        height: avatarSize,
                        borderRadius: avatarSize / 2,
                      },
                    ]}
                  >
                    {avatar ? (
                      <Image
                        source={{ uri: avatar }}
                        style={StyleSheet.absoluteFill}
                        resizeMode="cover"
                      />
                    ) : (
                      <Text
                        style={[
                          callStyles.initials,
                          isCompact && { fontSize: 38 },
                        ]}
                      >
                        {initials}
                      </Text>
                    )}
                  </View>
                </View>
              </View>
            </View>
          ) : (
            <View style={{ flex: 1 }} pointerEvents="none" />
          )}

          {/* Bottom Control Dock (hidden in distraction-free cinema fullscreen mode) */}
          {!hideChromeForScreen ? (
          <View style={callStyles.dockWrap}>
            {incoming ? (
              <View style={callStyles.incomingDock}>
                <View style={callStyles.incomingSlot}>
                  <Pressable
                    onPress={() => void rejectCall()}
                    accessibilityRole="button"
                    accessibilityLabel="Decline call"
                    style={({ pressed }) => [
                      callStyles.heroCircleBtn,
                      callStyles.declineBtn,
                      { opacity: pressed ? 0.8 : 1 },
                    ]}
                  >
                    <Ionicons
                      name="call"
                      size={30}
                      color="#FFFFFF"
                      style={{ transform: [{ rotate: "135deg" }] }}
                    />
                  </Pressable>
                  <Text style={[callStyles.incomingLabel, { color: heroFg }]}>
                    Decline
                  </Text>
                </View>

                <View style={callStyles.incomingSlot}>
                  <Animated.View style={{ transform: [{ scale: acceptPulse }] }}>
                    <Pressable
                      onPress={() => void acceptCall()}
                      accessibilityRole="button"
                      accessibilityLabel="Accept call"
                      style={({ pressed }) => [
                        callStyles.heroCircleBtn,
                        callStyles.acceptBtn,
                        { opacity: pressed ? 0.82 : 1 },
                      ]}
                    >
                      <Ionicons
                        name={video ? "videocam" : "call"}
                        size={30}
                        color="#FFFFFF"
                      />
                    </Pressable>
                  </Animated.View>
                  <Text style={[callStyles.incomingLabel, { color: heroFg }]}>
                    {isGroup ? "Join" : "Accept"}
                  </Text>
                </View>
              </View>
            ) : (
              <View
                style={[
                  callStyles.activeDockCard,
                  {
                    maxWidth: dockMaxWidth,
                    backgroundColor: dockBg,
                    borderColor: dockBorder,
                    paddingTop: isCompact ? 12 : 15,
                    paddingBottom: isCompact ? 11 : 13,
                    gap: isCompact ? 12 : 15,
                  },
                ]}
              >
                {/* Symmetrical utility actions row */}
                <View style={callStyles.utilityRow}>
                  <CallUtilityButton
                    label="Speaker"
                    icon={
                      speakerEnabled ? "volume-high" : "volume-medium-outline"
                    }
                    active={speakerEnabled}
                    compact={isCompact}
                    idleBg={utilIdleBg}
                    idleBorder={utilIdleBorder}
                    idleIcon={utilIdleIcon}
                    activeBg={utilActiveBg}
                    activeIcon={utilActiveIcon}
                    labelColor={dockFg}
                    onPress={() => void toggleSpeaker()}
                  />

                  <CallUtilityButton
                    label={muted ? "Unmute" : "Mute"}
                    icon={muted ? "mic-off" : "mic"}
                    active={muted}
                    compact={isCompact}
                    idleBg={utilIdleBg}
                    idleBorder={utilIdleBorder}
                    idleIcon={utilIdleIcon}
                    activeBg={utilActiveBg}
                    activeIcon={utilActiveIcon}
                    labelColor={dockFg}
                    disabled={ringing && !localStream && !groupRoom && !call.isPreview}
                    onPress={toggleMute}
                  />

                  {video ? (
                    <CallUtilityButton
                      label={cameraEnabled ? "Camera" : "Cam off"}
                      icon={cameraEnabled ? "videocam" : "videocam-off"}
                      active={!cameraEnabled}
                      compact={isCompact}
                      idleBg={utilIdleBg}
                      idleBorder={utilIdleBorder}
                      idleIcon={utilIdleIcon}
                      activeBg={utilActiveBg}
                      activeIcon={utilActiveIcon}
                      labelColor={dockFg}
                      disabled={ringing && !localStream && !groupRoom && !call.isPreview}
                      onPress={() => void toggleCamera()}
                    />
                  ) : null}

                  {video ? (
                    <CallUtilityButton
                      label="Flip"
                      icon="camera-reverse-outline"
                      compact={isCompact}
                      idleBg={utilIdleBg}
                      idleBorder={utilIdleBorder}
                      idleIcon={utilIdleIcon}
                      activeBg={utilActiveBg}
                      activeIcon={utilActiveIcon}
                      labelColor={dockFg}
                      disabled={!canFlipCamera}
                      onPress={() => void flipCamera()}
                    />
                  ) : null}

                  {showShareInDock ? (
                    <CallUtilityButton
                      label={isScreenSharing ? "Stop" : "Share"}
                      icon={
                        isScreenSharing
                          ? "stop-circle-outline"
                          : "desktop-outline"
                      }
                      active={isScreenSharing}
                      compact={isCompact}
                      idleBg={utilIdleBg}
                      idleBorder={utilIdleBorder}
                      idleIcon={utilIdleIcon}
                      activeBg={brandAccent}
                      activeIcon="#FFFFFF"
                      labelColor={dockFg}
                      disabled={!connected && !call.isPreview}
                      onPress={() => {
                        if (isScreenSharing) {
                          void stopScreenShare();
                        } else {
                          setSharePromptOpen(true);
                        }
                      }}
                    />
                  ) : null}

                  {showAddInDock ? (
                    <CallUtilityButton
                      label="Add"
                      icon="person-add-outline"
                      compact={isCompact}
                      idleBg={utilIdleBg}
                      idleBorder={utilIdleBorder}
                      idleIcon={utilIdleIcon}
                      activeBg={utilActiveBg}
                      activeIcon={utilActiveIcon}
                      labelColor={dockFg}
                      onPress={() => {
                        setAddNotice(null);
                        setAddedThisSession(0);
                        setAddSheetOpen(true);
                      }}
                    />
                  ) : null}
                </View>

                {/* Prominent context-aware End / Leave / Cancel gradient pill */}
                <View style={callStyles.endRow}>
                  <Pressable
                    onPress={() => void endCall()}
                    accessibilityRole="button"
                    accessibilityLabel={endAction.label}
                    style={({ pressed }) => [
                      callStyles.endCallPillWrap,
                      {
                        height: isCompact ? 50 : 54,
                        opacity: pressed ? 0.88 : 1,
                        transform: [{ scale: pressed ? 0.975 : 1 }],
                      },
                    ]}
                  >
                    <LinearGradient
                      colors={["#FF4B5C", "#DC2626"]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={callStyles.endCallPill}
                    >
                      <View style={callStyles.endCallIconBubble}>
                        <Ionicons
                          name={endAction.icon}
                          size={20}
                          color="#FFFFFF"
                          style={
                            endAction.rotateIcon
                              ? { transform: [{ rotate: "135deg" }] }
                              : undefined
                          }
                        />
                      </View>
                      <Text style={callStyles.endCallText} numberOfLines={1}>
                        {endAction.label}
                      </Text>
                    </LinearGradient>
                  </Pressable>
                </View>
              </View>
            )}
          </View>
          ) : (
            <View style={callStyles.cinemaBottomHintWrap} pointerEvents="none">
              <Text style={callStyles.cinemaBottomHint}>
                Pinch to zoom · Tap for controls
              </Text>
            </View>
          )}
        </View>

        {/* Screen Share Privacy Confirmation Sheet */}
        {sharePromptOpen ? (
          <View style={callStyles.addSheetOverlay}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setSharePromptOpen(false)}
              accessibilityLabel="Cancel screen sharing"
            />
            <View
              style={[
                callStyles.shareSheetCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  paddingBottom: Math.max(insets.bottom, 16) + 14,
                },
              ]}
            >
              <View style={callStyles.addSheetHandle} />
              <ScrollView
                showsVerticalScrollIndicator={false}
                bounces={false}
                style={{ width: "100%" }}
                contentContainerStyle={callStyles.shareSheetScrollContent}
              >
              <View
                style={[
                  callStyles.sharePromptIconRing,
                  {
                    backgroundColor: `${brandAccent}18`,
                    borderColor: `${brandAccent}44`,
                  },
                ]}
              >
                <Ionicons name="desktop-outline" size={28} color={brandAccent} />
              </View>
              <Text
                style={[callStyles.sharePromptTitle, { color: colors.foreground }]}
              >
                Share your screen
              </Text>
              <Text
                style={[
                  callStyles.sharePromptBody,
                  { color: colors.mutedForeground },
                ]}
              >
                Everything visible on your display—including notifications, messages, and passwords—will be shared with{" "}
                {isGroup ? "everyone in this call" : call.peerName}.
              </Text>
              <View style={callStyles.sharePromptHints}>
                <View
                  style={[
                    callStyles.shareHintRow,
                    { backgroundColor: colors.secondary },
                  ]}
                >
                  <Ionicons
                    name="layers-outline"
                    size={16}
                    color={brandAccent}
                  />
                  <Text
                    style={[
                      callStyles.shareHintText,
                      { color: colors.foreground },
                    ]}
                  >
                    Call auto-minimizes so you can navigate freely
                  </Text>
                </View>
                <View
                  style={[
                    callStyles.shareHintRow,
                    { backgroundColor: colors.secondary },
                  ]}
                >
                  <Ionicons
                    name="stop-circle-outline"
                    size={16}
                    color="#EF4444"
                  />
                  <Text
                    style={[
                      callStyles.shareHintText,
                      { color: colors.foreground },
                    ]}
                  >
                    Tap Stop anytime on the floating bar to end sharing
                  </Text>
                </View>
              </View>
              <View style={callStyles.sharePromptActions}>
                <Pressable
                  onPress={() => setSharePromptOpen(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel"
                  style={({ pressed }) => [
                    callStyles.shareCancelBtn,
                    {
                      backgroundColor: colors.secondary,
                      borderColor: colors.border,
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      callStyles.shareCancelText,
                      { color: colors.foreground },
                    ]}
                  >
                    Cancel
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setSharePromptOpen(false);
                    void toggleScreenShare();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Start sharing screen"
                  style={({ pressed }) => [
                    callStyles.shareStartBtn,
                    {
                      backgroundColor: brandAccent,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <Ionicons name="radio-outline" size={17} color="#FFFFFF" />
                  <Text style={callStyles.shareStartText}>Start sharing</Text>
                </Pressable>
              </View>
              </ScrollView>
            </View>
          </View>
        ) : null}

        {/* Sleek Add Participant Bottom Sheet */}
        {addSheetOpen ? (
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={callStyles.addSheetOverlay}
          >
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setAddSheetOpen(false)}
              accessibilityLabel="Close add participant sheet"
            />
            <View
              style={[
                callStyles.addSheetCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  maxHeight: Math.min(winHeight * 0.78, 560),
                  paddingBottom: Math.max(insets.bottom, 14) + 10,
                },
              ]}
            >
              <View
                style={[
                  callStyles.addSheetHandle,
                  { backgroundColor: colors.border },
                ]}
              />

              <View style={callStyles.addSheetHeader}>
                <View style={callStyles.addSheetHeaderCopy}>
                  <Text
                    style={[callStyles.addSheetTitle, { color: colors.foreground }]}
                  >
                    Add to call
                  </Text>
                  <Text
                    style={[
                      callStyles.addSheetSubtitle,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    Invite someone to join this {video ? "video" : "voice"} call
                  </Text>
                </View>
                <Pressable
                  onPress={() => setAddSheetOpen(false)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  style={({ pressed }) => [
                    callStyles.addSheetCloseBtn,
                    {
                      backgroundColor: colors.secondary,
                      opacity: pressed ? 0.72 : 1,
                    },
                  ]}
                >
                  <Ionicons name="close" size={18} color={colors.foreground} />
                </Pressable>
              </View>

              {/* Compact "In this call" pill strip */}
              <View style={callStyles.inCallStripWrap}>
                <Text
                  style={[
                    callStyles.inCallStripLabel,
                    { color: colors.mutedForeground },
                  ]}
                >
                  In this call
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={callStyles.inCallStripList}
                >
                  {(displayedParticipants.length > 0
                    ? displayedParticipants
                    : [
                        {
                          id: user?.id ?? "me",
                          name: "You",
                          avatarUrl: user?.avatarUrl || undefined,
                          isLocal: true,
                          isSpeaking: false,
                          isMuted: muted,
                          hasVideo: false,
                          isRinging: false,
                        },
                        {
                          id: currentPeerContactId ?? "peer",
                          name: call.peerName,
                          avatarUrl: avatar,
                          isLocal: false,
                          isSpeaking: false,
                          isMuted: false,
                          hasVideo: false,
                          isRinging: ringing,
                        },
                      ]
                  ).map((member) => {
                    const chipAvatar =
                      member.avatarUrl ||
                      (member.isLocal
                        ? user?.avatarUrl || undefined
                        : getContact(member.id)?.avatarUrl);
                    return (
                      <View
                        key={member.id}
                        style={[
                          callStyles.inCallChip,
                          {
                            backgroundColor: colors.secondary,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <View
                          style={[
                            callStyles.inCallChipAvatar,
                            {
                              backgroundColor: member.isLocal
                                ? brandAccent
                                : isDark
                                  ? "#27272A"
                                  : "#D4D4D8",
                            },
                          ]}
                        >
                          {chipAvatar ? (
                            <Image
                              source={{ uri: chipAvatar }}
                              style={StyleSheet.absoluteFill}
                            />
                          ) : (
                            <Text
                              style={[
                                callStyles.inCallChipInitials,
                                {
                                  color:
                                    member.isLocal || isDark
                                      ? "#FFFFFF"
                                      : "#18181B",
                                },
                              ]}
                            >
                              {initialsOf(member.name)}
                            </Text>
                          )}
                        </View>
                        <Text
                          numberOfLines={1}
                          style={[
                            callStyles.inCallChipName,
                            { color: colors.foreground },
                          ]}
                        >
                          {member.name.split(" ")[0]}
                        </Text>
                        <View
                          style={[
                            callStyles.inCallChipDot,
                            {
                              backgroundColor: member.isRinging
                                ? "#F59E0B"
                                : "#22C55E",
                            },
                          ]}
                        />
                      </View>
                    );
                  })}
                </ScrollView>
              </View>

              <View
                style={[
                  callStyles.addSearchBox,
                  { backgroundColor: colors.input, borderColor: colors.border },
                ]}
              >
                <Ionicons
                  name="search-outline"
                  size={18}
                  color={colors.mutedForeground}
                />
                <TextInput
                  value={addSearch}
                  onChangeText={setAddSearch}
                  placeholder="Search contacts or Eventis users..."
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    callStyles.addSearchInput,
                    { color: colors.foreground },
                  ]}
                  autoCorrect={false}
                />
                {searchingDirectory ? (
                  <ActivityIndicator size="small" color={brandAccent} />
                ) : addSearch ? (
                  <Pressable onPress={() => setAddSearch("")} hitSlop={8}>
                    <Ionicons
                      name="close-circle"
                      size={18}
                      color={colors.mutedForeground}
                    />
                  </Pressable>
                ) : null}
              </View>

              {addNotice ? (
                <View
                  style={[
                    callStyles.addNoticeRow,
                    {
                      backgroundColor:
                        addNoticeTone === "error"
                          ? "rgba(239, 68, 68, 0.14)"
                          : `${brandAccent}16`,
                    },
                  ]}
                >
                  <Ionicons
                    name={
                      addNoticeTone === "error"
                        ? "alert-circle-outline"
                        : "checkmark-circle"
                    }
                    size={16}
                    color={addNoticeTone === "error" ? "#EF4444" : brandAccent}
                  />
                  <Text
                    style={[
                      callStyles.addNoticeText,
                      {
                        color:
                          addNoticeTone === "error"
                            ? "#EF4444"
                            : colors.foreground,
                      },
                    ]}
                  >
                    {addNotice}
                  </Text>
                </View>
              ) : null}

              <FlatList
                data={addableContacts}
                keyExtractor={(item) => item.id}
                keyboardShouldPersistTaps="handled"
                style={callStyles.addList}
                showsVerticalScrollIndicator={false}
                ListEmptyComponent={
                  <Text
                    style={[
                      callStyles.addEmptyText,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    {addSearch.trim()
                      ? "No Eventis users found."
                      : "Type a name or phone to find Eventis users."}
                  </Text>
                }
                renderItem={({ item }) => {
                  const activeMember = displayedParticipants.find(
                    (p) => p.id === item.id,
                  );
                  const alreadyIn = Boolean(
                    activeParticipantIds.has(item.id) && !activeMember?.isRinging,
                  );
                  const isRingingInvite = Boolean(
                    activeMember?.isRinging ||
                      (!alreadyIn && invitedNames.includes(item.name)),
                  );
                  const busy = addBusyId === item.id;
                  return (
                    <View
                      style={[
                        callStyles.addRow,
                        { borderBottomColor: colors.border },
                      ]}
                    >
                      <View
                        style={[
                          callStyles.addAvatar,
                          { backgroundColor: colors.secondary },
                        ]}
                      >
                        {item.avatarUrl ? (
                          <Image
                            source={{ uri: item.avatarUrl }}
                            style={StyleSheet.absoluteFill}
                          />
                        ) : (
                          <Text
                            style={[
                              callStyles.addAvatarText,
                              { color: colors.foreground },
                            ]}
                          >
                            {initialsOf(item.name)}
                          </Text>
                        )}
                      </View>
                      <View style={callStyles.addRowCopy}>
                        <Text
                          numberOfLines={1}
                          style={[
                            callStyles.addRowName,
                            { color: colors.foreground },
                          ]}
                        >
                          {item.name}
                        </Text>
                        {item.phone ? (
                          <Text
                            numberOfLines={1}
                            style={[
                              callStyles.addRowSub,
                              { color: colors.mutedForeground },
                            ]}
                          >
                            {item.phone}
                          </Text>
                        ) : null}
                      </View>
                      <Pressable
                        disabled={alreadyIn || isRingingInvite || Boolean(addBusyId)}
                        onPress={() => void handleInvitePerson(item)}
                        style={({ pressed }) => [
                          callStyles.addActionBtn,
                          {
                            backgroundColor:
                              alreadyIn || isRingingInvite
                                ? colors.secondary
                                : brandAccent,
                            opacity: pressed ? 0.78 : 1,
                          },
                        ]}
                      >
                        {busy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : alreadyIn ? (
                          <View style={callStyles.addActionInner}>
                            <Ionicons
                              name="checkmark"
                              size={14}
                              color="#22C55E"
                            />
                            <Text
                              style={[
                                callStyles.addActionBtnText,
                                { color: colors.mutedForeground },
                              ]}
                            >
                              In call
                            </Text>
                          </View>
                        ) : isRingingInvite ? (
                          <View style={callStyles.addActionInner}>
                            <View style={callStyles.ringingSmallDot} />
                            <Text
                              style={[
                                callStyles.addActionBtnText,
                                { color: colors.foreground },
                              ]}
                            >
                              Ringing
                            </Text>
                          </View>
                        ) : (
                          <View style={callStyles.addActionInner}>
                            <Ionicons name="add" size={16} color="#FFFFFF" />
                            <Text style={callStyles.addActionBtnText}>Add</Text>
                          </View>
                        )}
                      </Pressable>
                    </View>
                  );
                }}
              />

              {addedThisSession > 0 ? (
                <Pressable
                  onPress={() => setAddSheetOpen(false)}
                  style={({ pressed }) => [
                    callStyles.addDoneBtn,
                    {
                      backgroundColor: colors.foreground,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      callStyles.addDoneBtnText,
                      { color: colors.background },
                    ]}
                  >
                    Back to call ({Math.max(displayedParticipants.length, 2)})
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </KeyboardAvoidingView>
        ) : null}
      </View>
    </Modal>
  );
}

function GroupParticipantTile({
  member,
  video,
  revision,
  accent,
  isDark,
  tileBg,
  tileBorder,
  layoutMode,
  tileHeight,
  avatarUrl,
}: {
  member: GroupCallParticipant;
  video: boolean;
  revision: number;
  accent: string;
  isDark: boolean;
  tileBg: string;
  tileBorder: string;
  layoutMode: "solo" | "duo" | "trioBottom" | "grid" | "compact";
  tileHeight: number;
  avatarUrl?: string;
}) {
  const hasVisualMedia = Boolean(
    (video && member.hasVideo && member.participant) || avatarUrl,
  );
  const isCompactAvatar =
    layoutMode === "trioBottom" || layoutMode === "compact" || tileHeight <= 132;
  const tileSizeStyle =
    layoutMode === "solo"
      ? callStyles.groupTileSolo
      : layoutMode === "duo"
        ? callStyles.groupTileDuo
        : layoutMode === "trioBottom"
          ? callStyles.groupTileTrioBottom
          : layoutMode === "compact"
            ? callStyles.groupTileCompact
            : callStyles.groupTilePair;

  return (
    <View
      style={[
        callStyles.groupTile,
        tileSizeStyle,
        { height: tileHeight },
        !isDark && callStyles.groupTileLightShadow,
        {
          backgroundColor: tileBg,
          borderColor: member.isSpeaking
            ? "#22C55E"
            : member.isRinging
              ? `${accent}66`
              : tileBorder,
          borderWidth: member.isSpeaking ? 1.75 : StyleSheet.hairlineWidth,
          opacity: member.isRinging ? 0.92 : 1,
        },
      ]}
    >
      {video && member.hasVideo && member.participant ? (
        <BroadcastVideo participant={member.participant} revision={revision} />
      ) : avatarUrl ? (
        <>
          <Image
            source={{ uri: avatarUrl }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
          />
          <LinearGradient
            colors={["transparent", "rgba(0,0,0,0.68)"]}
            style={callStyles.groupTileScrim}
            pointerEvents="none"
          />
        </>
      ) : (
        <View style={callStyles.groupAvatarWrap}>
          <View
            style={[
              callStyles.groupAvatarCircle,
              isCompactAvatar && callStyles.groupAvatarCircleCompact,
              {
                backgroundColor: member.isLocal
                  ? accent
                  : isDark
                    ? "#27272A"
                    : "#71717A",
              },
            ]}
          >
            <Text
              style={[
                callStyles.groupAvatarInitials,
                isCompactAvatar && callStyles.groupAvatarInitialsCompact,
              ]}
            >
              {initialsOf(member.name)}
            </Text>
          </View>
        </View>
      )}

      {member.isRinging ? (
        <View style={callStyles.groupRingingTopBadge}>
          <View style={callStyles.ringingSmallDot} />
          <Text style={callStyles.groupRingingTopText}>Ringing…</Text>
        </View>
      ) : null}

      <View style={callStyles.groupTileFooter}>
        <Text
          numberOfLines={1}
          style={[
            callStyles.groupTileName,
            {
              backgroundColor: hasVisualMedia
                ? "rgba(0,0,0,0.56)"
                : isDark
                  ? "rgba(255,255,255,0.09)"
                  : "rgba(0,0,0,0.06)",
              color: hasVisualMedia || isDark ? "#FFFFFF" : "#18181B",
            },
          ]}
        >
          {member.name}
        </Text>
        {!member.isRinging ? (
          <View
            style={[
              callStyles.groupMicBadge,
              {
                backgroundColor: member.isMuted
                  ? "rgba(239,68,68,0.88)"
                  : member.isSpeaking
                    ? "rgba(34,197,94,0.92)"
                    : hasVisualMedia
                      ? "rgba(0,0,0,0.54)"
                      : isDark
                        ? "rgba(255,255,255,0.14)"
                        : "rgba(0,0,0,0.12)",
              },
            ]}
          >
            <Ionicons
              name={member.isMuted ? "mic-off" : "mic"}
              size={11}
              color={
                member.isMuted || member.isSpeaking || hasVisualMedia || isDark
                  ? "#FFFFFF"
                  : "#18181B"
              }
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function CallDuration({
  start,
  compact = false,
  color,
  onPhoto = false,
}: {
  start: number;
  compact?: boolean;
  color?: string;
  onPhoto?: boolean;
}) {
  const [seconds, setSeconds] = useState(() =>
    Math.max(0, Math.floor((Date.now() - start) / 1000)),
  );
  useEffect(() => {
    const timer = setInterval(
      () => setSeconds(Math.max(0, Math.floor((Date.now() - start) / 1000))),
      1000,
    );
    return () => clearInterval(timer);
  }, [start]);
  const mins = Math.floor(seconds / 60);
  const secs = String(seconds % 60).padStart(2, "0");
  return (
    <Text
      style={[
        compact ? callStyles.videoTimer : callStyles.statusText,
        color ? { color } : undefined,
        onPhoto ? callStyles.statusTextOnPhoto : undefined,
      ]}
    >
      {String(mins).padStart(2, "0")}:{secs}
    </Text>
  );
}

function CallUtilityButton({
  label,
  icon,
  active,
  compact,
  disabled,
  idleBg,
  idleBorder,
  idleIcon,
  activeBg,
  activeIcon,
  labelColor,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  active?: boolean;
  compact?: boolean;
  disabled?: boolean;
  idleBg: string;
  idleBorder: string;
  idleIcon: string;
  activeBg: string;
  activeIcon: string;
  labelColor: string;
  onPress: () => void;
}) {
  const circleSize = compact ? 44 : 50;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{
        selected: Boolean(active),
        disabled: Boolean(disabled),
      }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        callStyles.utilitySlot,
        compact && { minWidth: 48 },
        { opacity: disabled ? 0.4 : pressed ? 0.72 : 1 },
      ]}
    >
      <View
        style={[
          callStyles.utilityCircle,
          {
            width: circleSize,
            height: circleSize,
            borderRadius: circleSize / 2,
          },
          active
            ? { backgroundColor: activeBg }
            : { backgroundColor: idleBg, borderWidth: 1, borderColor: idleBorder },
        ]}
      >
        <Ionicons
          name={icon}
          size={compact ? 20 : 22}
          color={active ? activeIcon : idleIcon}
        />
      </View>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.85}
        style={[callStyles.utilityLabel, { color: labelColor }]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const callStyles = StyleSheet.create({
  minimizedHost: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9999,
  },
  minimizedPillWrap: {
    position: "absolute",
    left: 12,
    right: 12,
    alignItems: "center",
  },
  minimizedPill: {
    width: "100%",
    maxWidth: 440,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingLeft: 8,
    paddingRight: 10,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    shadowColor: "#000",
    shadowOpacity: 0.28,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  minimizedMainPress: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minWidth: 0,
  },
  minimizedVideoThumb: {
    width: 38,
    height: 46,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "#18181B",
  },
  minimizedAvatarWrap: {
    position: "relative",
    width: 38,
    height: 38,
  },
  minimizedAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  minimizedInitials: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  minimizedDot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 11,
    height: 11,
    borderRadius: 5.5,
    borderWidth: 2,
    borderColor: "#0F172A",
  },
  minimizedCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  minimizedName: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  minimizedMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  minimizedStatus: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
  },
  minimizedHint: {
    color: "rgba(255,255,255,0.58)",
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  minimizedActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  minimizedActionBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  minimizedStopShareBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 16,
    backgroundColor: "#EF4444",
  },
  minimizedStopShareText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  livePulseDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: "#38BDF8",
  },
  cinemaTopRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  cinemaTopControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  cinemaBottomHintWrap: {
    alignItems: "center",
    paddingBottom: 4,
  },
  cinemaBottomHint: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
    backgroundColor: "rgba(9, 9, 11, 0.55)",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    overflow: "hidden",
  },
  screenControlPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(9, 9, 11, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.18)",
  },
  screenControlPillText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  groupScreenExpandBtn: {
    position: "absolute",
    top: 10,
    right: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(9, 9, 11, 0.76)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.22)",
  },
  selfShareLiveRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  shareSheetCard: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 22,
    paddingTop: 12,
    maxHeight: "88%",
    alignItems: "center",
    gap: 8,
  },
  shareSheetScrollContent: {
    alignItems: "center",
    gap: 10,
    paddingBottom: 4,
  },
  sharePromptIconRing: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  sharePromptTitle: {
    fontSize: 19,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  sharePromptBody: {
    fontSize: 13.5,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    paddingHorizontal: 6,
  },
  sharePromptHints: {
    width: "100%",
    gap: 8,
    marginTop: 4,
  },
  shareHintRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
  },
  shareHintText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  sharePromptActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    width: "100%",
    marginTop: 8,
  },
  shareCancelBtn: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  shareCancelText: {
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
  },
  shareStartBtn: {
    flex: 1.4,
    height: 48,
    borderRadius: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  shareStartText: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  screenBannerRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 8,
  },
  screenShareBadge: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
    maxWidth: "56%",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(9, 9, 11, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.36)",
  },
  screenShareBadgeText: {
    flexShrink: 1,
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  screenShareStopPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "#EF4444",
  },
  screenShareStopPillText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  groupScreenStage: {
    width: "100%",
    borderRadius: 22,
    overflow: "hidden",
    backgroundColor: "#09090B",
    borderWidth: 1,
    marginBottom: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  groupScreenStageBadge: {
    position: "absolute",
    top: 10,
    left: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(9, 9, 11, 0.74)",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.32)",
  },
  selfShareCard: {
    width: "100%",
    maxWidth: 320,
    borderRadius: 26,
    borderWidth: 1,
    paddingHorizontal: 20,
    paddingVertical: 22,
    alignItems: "center",
    gap: 10,
  },
  selfShareCardInner: {
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingHorizontal: 16,
  },
  selfShareIconRing: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  selfShareTitle: {
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  selfShareSub: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  selfShareBtnRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 6,
  },
  selfShareMinBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    height: 42,
    paddingHorizontal: 12,
    borderRadius: 21,
    borderWidth: 1,
  },
  selfShareMinText: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  selfShareStopBtn: {
    flex: 1.2,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    backgroundColor: "#EF4444",
  },
  selfShareStopText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },

  screen: { flex: 1, backgroundColor: "#111113" },
  layout: { flex: 1, paddingHorizontal: 18, justifyContent: "space-between" },
  unifiedHeaderRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
    paddingTop: 2,
  },
  topCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  topHeaderSpacer: {
    width: 40,
    height: 40,
  },
  headerIdentityCenter: {
    flex: 1,
    alignItems: "center",
    paddingHorizontal: 4,
    gap: 3,
  },
  encryptedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    opacity: 0.78,
  },
  encryptedText: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  headerCallerName: {
    fontSize: 23,
    lineHeight: 28,
    letterSpacing: -0.4,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
    marginTop: 1,
  },
  headerCallerNameCompact: {
    fontSize: 19,
    lineHeight: 24,
  },
  headerStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 1,
  },
  headerStatusText: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    fontVariant: ["tabular-nums"],
  },
  videoTopScrim: { position: "absolute", top: 0, left: 0, right: 0, height: 150 },
  videoBottomScrim: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: 220,
  },
  photoTopScrim: { position: "absolute", top: 0, left: 0, right: 0, height: 290 },
  photoBottomScrim: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: 310,
  },
  groupTileScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 88,
  },

  topBar: { alignItems: "center", width: "100%" },
  videoHeaderRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  videoHeaderCard: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    maxWidth: "74%",
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 18,
    backgroundColor: "rgba(0,0,0,0.58)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
  },
  groupHeaderRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingTop: 2,
  },
  groupHeaderSpacer: {
    width: 40,
    height: 40,
  },
  groupHeaderCenter: {
    flex: 1,
    alignItems: "center",
  },
  groupHeaderTitle: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
    textAlign: "center",
  },
  groupHeaderMeta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 3,
  },
  topAddBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  serviceBadgeDot: { width: 7, height: 7, borderRadius: 3.5 },
  videoHeaderCopy: { flexShrink: 1 },
  videoName: { color: "#FFFFFF", fontSize: 16, fontFamily: "Inter_700Bold" },
  videoMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 2,
  },
  videoTimer: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
    fontVariant: ["tabular-nums"],
  },
  videoSubError: {
    color: "#FCA5A5",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },

  pipContainer: {
    position: "absolute",
    right: 18,
    width: 102,
    height: 146,
    borderRadius: 20,
    backgroundColor: "#18181B",
    borderWidth: 1.5,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.4,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  pipFlipBadge: {
    position: "absolute",
    right: 8,
    bottom: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  pipPreviewPlaceholder: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  pipPreviewLabel: {
    color: "rgba(255,255,255,0.88)",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  previewSwitcher: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 6,
    marginTop: 8,
  },
  previewChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: 1,
  },
  previewChipText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },

  groupScroll: { flex: 1, marginVertical: 10 },
  groupGridContent: {
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 4,
  },
  groupGrid: {
    width: "100%",
    maxWidth: 356,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    justifyContent: "space-between",
  },
  groupTile: {
    borderRadius: 18,
    overflow: "hidden",
    justifyContent: "center",
    alignItems: "center",
  },
  groupTileLightShadow: {
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  groupTileSolo: {
    width: "78%",
    marginHorizontal: "11%",
    height: 210,
  },
  groupTileDuo: {
    width: "48.6%",
    height: 182,
  },
  groupTileTrioBottom: {
    width: "100%",
    height: 122,
  },
  groupTilePair: {
    width: "48.6%",
    height: 150,
  },
  groupTileCompact: {
    width: "48.6%",
    height: 124,
  },
  groupAvatarWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: 14,
  },
  groupAvatarCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  groupAvatarCircleCompact: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  groupAvatarInitials: {
    color: "#FFFFFF",
    fontSize: 20,
    fontFamily: "Inter_700Bold",
  },
  groupAvatarInitialsCompact: {
    fontSize: 17,
  },
  groupRingingTopBadge: {
    position: "absolute",
    top: 8,
    left: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(0,0,0,0.58)",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
  },
  groupRingingTopText: {
    color: "#FFFFFF",
    fontSize: 10.5,
    fontFamily: "Inter_600SemiBold",
  },
  groupTileFooter: {
    position: "absolute",
    left: 8,
    right: 8,
    bottom: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  groupTileName: {
    flexShrink: 1,
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
    overflow: "hidden",
  },
  groupMicBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  waitingRow: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingVertical: 4,
  },
  waitingBannerText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },

  hero: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
    paddingBottom: 18,
  },
  heroWithFullPhoto: {
    flex: 1,
    justifyContent: "flex-start",
    paddingTop: 8,
    paddingBottom: 0,
  },
  avatarStage: {
    width: 180,
    height: 180,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  avatarPulseRing: {
    position: "absolute",
    borderWidth: 2,
  },
  avatarOuterRing: {
    padding: 8,
    borderRadius: 74,
    borderWidth: 1.5,
  },
  avatarCircle: {
    width: 124,
    height: 124,
    borderRadius: 62,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  initials: { color: "#FFFFFF", fontSize: 42, fontFamily: "Inter_700Bold" },
  peerName: {
    marginTop: 18,
    color: "#FFFFFF",
    textAlign: "center",
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.5,
    fontFamily: "Inter_700Bold",
  },
  peerNameOnPhoto: {
    marginTop: 6,
    fontSize: 34,
    lineHeight: 40,
    textShadowColor: "rgba(0,0,0,0.65)",
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 10,
  },
  subtleHintOnPhoto: {
    color: "rgba(255,255,255,0.86)",
    textShadowColor: "rgba(0,0,0,0.6)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  statusRow: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  statusErrorPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 99,
    borderWidth: 1,
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: {
    color: "#FFFFFF",
    fontSize: 15.5,
    fontFamily: "Inter_500Medium",
    fontVariant: ["tabular-nums"],
  },
  statusTextOnPhoto: {
    textShadowColor: "rgba(0,0,0,0.65)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  subtleHint: {
    marginTop: 10,
    color: "rgba(255,255,255,0.62)",
    fontSize: 12.5,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
  },

  dockWrap: { width: "100%", alignItems: "center" },

  incomingDock: {
    width: "100%",
    maxWidth: 320,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  incomingSlot: { alignItems: "center", gap: 10 },
  heroCircleBtn: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.42,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  declineBtn: { backgroundColor: "#EF4444", shadowColor: "#EF4444" },
  acceptBtn: { backgroundColor: "#22C55E", shadowColor: "#22C55E" },
  incomingLabel: {
    color: "rgba(255,255,255,0.92)",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },

  activeDockCard: {
    width: "100%",
    maxWidth: 400,
    borderRadius: 32,
    paddingHorizontal: 14,
    paddingTop: 16,
    paddingBottom: 14,
    gap: 16,
    backgroundColor: "rgba(20, 20, 22, 0.88)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
  },
  utilityRow: {
    flexDirection: "row",
    justifyContent: "space-evenly",
    alignItems: "flex-start",
    gap: 4,
  },
  utilitySlot: { alignItems: "center", gap: 6, minWidth: 56 },
  utilityCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
  },
  utilityLabel: {
    color: "rgba(255,255,255,0.88)",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },

  endRow: { alignItems: "center", width: "100%" },
  endCallPillWrap: {
    width: "100%",
    borderRadius: 999,
    overflow: "hidden",
    shadowColor: "#EF4444",
    shadowOpacity: 0.38,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 7,
  },
  endCallPill: {
    flex: 1,
    width: "100%",
    height: "100%",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.22)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingHorizontal: 20,
  },
  endCallIconBubble: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255, 255, 255, 0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  endCallText: {
    color: "#FFFFFF",
    fontSize: 15.5,
    letterSpacing: 0.1,
    fontFamily: "Inter_700Bold",
  },

  addSheetOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.58)",
    justifyContent: "flex-end",
  },
  addSheetCard: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
    maxHeight: "78%",
    gap: 12,
  },
  addSheetHandle: {
    alignSelf: "center",
    width: 38,
    height: 4,
    borderRadius: 2,
  },
  addSheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  addSheetHeaderCopy: {
    flex: 1,
  },
  addSheetTitle: {
    fontSize: 19,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  addSheetSubtitle: {
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  addSheetCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  inCallStripWrap: {
    gap: 6,
  },
  inCallStripLabel: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  inCallStripList: {
    gap: 8,
    paddingRight: 8,
  },
  inCallChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingLeft: 4,
    paddingRight: 10,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
  },
  inCallChipAvatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  inCallChipInitials: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  inCallChipName: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
    maxWidth: 90,
  },
  inCallChipDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  addSearchBox: {
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  addSearchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    paddingVertical: 0,
  },
  addNoticeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  addNoticeText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  addList: { maxHeight: 300 },
  addEmptyText: {
    textAlign: "center",
    paddingVertical: 26,
    fontSize: 13.5,
    fontFamily: "Inter_400Regular",
  },
  addRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  addAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  addAvatarText: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  addRowCopy: { flex: 1 },
  addRowName: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  addRowSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  addActionBtn: {
    minWidth: 80,
    height: 34,
    borderRadius: 17,
    paddingHorizontal: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  addActionInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  ringingSmallDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#F59E0B",
  },
  addActionBtnText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  addDoneBtn: {
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  addDoneBtnText: {
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
});

function CallMediaView({
  stream,
  local = false,
  isPip = false,
  objectFit = "cover",
  facingMode = "user",
  style,
}: {
  stream: any;
  local?: boolean;
  isPip?: boolean;
  objectFit?: "cover" | "contain";
  facingMode?: CameraFacingMode;
  style?: any;
}) {
  if (Platform.OS === "web")
    return (
      <WebCallVideo
        stream={stream}
        local={local}
        objectFit={objectFit}
        facingMode={facingMode}
        style={style}
      />
    );
  const { RTCView } =
    require("@livekit/react-native-webrtc") as typeof import("@livekit/react-native-webrtc");
  return (
    <RTCView
      streamURL={stream?.toURL?.()}
      mirror={local && facingMode === "user"}
      zOrder={isPip ? 1 : 0}
      objectFit={objectFit}
      style={style}
    />
  );
}

function WebCallVideo({
  stream,
  local,
  objectFit = "cover",
  facingMode = "user",
  style,
}: {
  stream: any;
  local: boolean;
  objectFit?: "cover" | "contain";
  facingMode?: CameraFacingMode;
  style?: any;
}) {
  const ref = useRef<any>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.srcObject = stream;
      void ref.current.play?.().catch(() => {});
    }
  }, [stream]);
  return React.createElement("video", {
    ref,
    autoPlay: true,
    playsInline: true,
    muted: local,
    style: {
      width: "100%",
      height: "100%",
      objectFit,
      transform: local && facingMode === "user" ? "scaleX(-1)" : undefined,
      ...style,
    },
  });
}
