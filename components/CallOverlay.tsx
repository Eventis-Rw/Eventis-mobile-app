import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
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
import {
  MAX_GROUP_CALL_PARTICIPANTS,
  type AddCallContact,
  type CallContextValue,
  type CameraFacingMode,
  type GroupCallParticipant,
} from "@/context/CallContext";
import { useChat } from "@/context/ChatContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import type { ChatContact } from "@/services/chatService";

function initialsOf(name: string) {
  const parts = name
    .replace(/^@+/, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
  }
  return parts[0]?.charAt(0).toUpperCase() || "?";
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
      (isLandscape
        ? 180
        : call?.isGroup
          ? call?.isPreview
            ? 248
            : 204
          : call?.isPreview
            ? 320
            : 275),
  );
  const gridMaxWidth = Math.min(winWidth - 40, isLandscape ? 580 : 412);
  const dockMaxWidth = Math.min(winWidth - 28, isLandscape ? 460 : 396);
  const tileHeights = useMemo(
    () => ({
      solo: Math.round(Math.min(286, Math.max(198, stageHeight * 0.66))),
      duo: Math.round(Math.min(252, Math.max(174, stageHeight * 0.58))),
      grid: Math.round(Math.min(184, Math.max(136, stageHeight * 0.43))),
      trioBottom: Math.round(Math.min(150, Math.max(116, stageHeight * 0.35))),
      compact: Math.round(Math.min(142, Math.max(112, stageHeight * 0.31))),
      dense3: Math.round(Math.min(126, Math.max(98, stageHeight * 0.26))),
      dense4: Math.round(Math.min(102, Math.max(82, stageHeight * 0.21))),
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
  const [peerAvatarFailed, setPeerAvatarFailed] = useState(false);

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
    setPeerAvatarFailed(false);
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
    // For larger calls (7–32 people), float active speakers to the top so whoever is speaking stays visible in row 1.
    if (merged.length >= 7) {
      return [...merged].sort((a, b) => {
        if (a.isSpeaking !== b.isSpeaking) return a.isSpeaking ? -1 : 1;
        if (a.isLocal !== b.isLocal) return a.isLocal ? -1 : 1;
        return 0;
      });
    }
    return merged;
  }, [groupParticipants, invitedContacts]);

  const currentCallCount = Math.max(
    displayedParticipants.length,
    call?.isGroup ? 1 : 2,
  );
  const atGroupLimit = currentCallCount >= MAX_GROUP_CALL_PARTICIPANTS;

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
  const showPeerAvatar = Boolean(avatar && !peerAvatarFailed);
  const initials = initialsOf(call.peerName);

  const isFindLove = call.service === "FINDLOVE";
  const isGroup = Boolean(call.isGroup);
  const brandAccent = isFindLove
    ? isDark
      ? "#F0599A"
      : "#DB2777"
    : colors.primary;
  const brandOnAccent = isFindLove ? "#FFFFFF" : "#FFFFFF";
  const gradientColors: readonly [string, string, string] = isFindLove
    ? isDark
      ? [colors.background, colors.card, colors.background]
      : [colors.background, colors.secondary, colors.background]
    : isDark
      ? ["#0B0A08", "#17130B", "#08080A"]
      : [colors.background, colors.secondary, colors.background];

  const video = call.type === "VIDEO";
  const ringing = call.status === "RINGING";
  const incoming = ringing && call.direction === "incoming";
  const peerRinging = Boolean(call.peerRinging);
  const connected = !ringing && call.connectionState === "connected";
  const showCallTimer = Boolean(
    connected &&
      call.connectedAt &&
      (!isGroup || groupParticipants.length > 1 || call.isPreview),
  );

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
    Boolean(localStream?.getVideoTracks?.().length > 0 || call.isPreview);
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
    : { label: "End call", icon: "call", rotateIcon: true };
  const showAmbientPhoto = Boolean(
    avatar && !showDirectVideo && !showGroupStage && !isScreenSharing,
  );

  const onMedia = showDirectVideo || showExpandedGroupScreen;
  const heroFg = "#FFFFFF";
  const heroMuted = onMedia ? "rgba(255,255,255,0.85)" : "rgba(255,255,255,0.68)";
  const pillBg = onMedia ? "rgba(0,0,0,0.52)" : "rgba(255,255,255,0.08)";
  const pillBorder = onMedia ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.12)";
  const headerBtnBg = onMedia ? "rgba(0,0,0,0.48)" : "rgba(255,255,255,0.10)";
  const headerBtnBorder = onMedia ? "rgba(255,255,255,0.18)" : "rgba(255,255,255,0.14)";
  const headerBtnIcon = "#FFFFFF";
  const dockBg = "rgba(20, 20, 25, 0.92)";
  const dockBorder = "rgba(255, 255, 255, 0.10)";
  const dockFg = "rgba(255,255,255,0.9)";
  const utilIdleBg = "rgba(255,255,255,0.09)";
  const utilIdleBorder = "rgba(255,255,255,0.12)";
  const utilIdleIcon = "#FFFFFF";
  const utilActiveBg = isFindLove ? "#FFFFFF" : brandAccent;
  const utilActiveIcon = isFindLove ? "#111113" : brandOnAccent;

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
            ? groupParticipants.length <= 1
              ? invitedContacts.length > 0
                ? "Ringing…"
                : "Calling group…"
              : `${groupParticipants.length} in call`
            : "Connected"
          : "Connecting…";

  const statusDotColor = call.error
    ? "#EF4444"
    : connected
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

  const avatarSize = isCompact ? 128 : 156;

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
                  ? "rgba(14, 14, 18, 0.96)"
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
                  {showPeerAvatar ? (
                    <Image
                      source={{ uri: avatar! }}
                      style={callStyles.minimizedAvatar}
                      resizeMode="cover"
                      onError={() => setPeerAvatarFailed(true)}
                    />
                  ) : (
                    <View
                      style={[
                        callStyles.minimizedAvatar,
                        { backgroundColor: "#1C1C22" },
                      ]}
                    >
                      <Text style={[callStyles.minimizedInitials, { color: "#FFFFFF" }]}>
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
                        style={[callStyles.minimizedStatus, { color: "#0A84FF" }]}
                      >
                        Sharing
                      </Text>
                      {showCallTimer && call.connectedAt ? (
                        <CallDuration
                          start={call.connectedAt}
                          compact
                          color="rgba(255,255,255,0.72)"
                        />
                      ) : null}
                    </>
                  ) : showCallTimer && !call.error && call.connectedAt ? (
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
                        { color: call.error ? "#FCA5A5" : brandAccent },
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
                  <MaterialIcons name="stop-screen-share" size={15} color="#FFFFFF" />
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
                      ? utilActiveBg
                      : "rgba(255,255,255,0.12)",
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
                  color={muted ? utilActiveIcon : "#FFFFFF"}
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
      <View style={[callStyles.screen, { backgroundColor: "#08080A" }]}>
        {/* Clean single-color obsidian call canvas — no gradient blobs or zoomed ambient photo */}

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
            <View
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: "#08080A",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 12,
                },
              ]}
            >
              <View style={callStyles.selfFullPreviewAvatar}>
                {user?.avatarUrl ? (
                  <Image
                    source={{ uri: user.avatarUrl }}
                    style={StyleSheet.absoluteFill}
                    resizeMode="cover"
                  />
                ) : (
                  <Text style={callStyles.selfFullPreviewInitials}>
                    {initialsOf(user?.username || user?.businessName || "You")}
                  </Text>
                )}
              </View>
              <View style={callStyles.selfFullPreviewChip}>
                <Ionicons
                  name="videocam-outline"
                  size={14}
                  color={brandAccent}
                />
                <Text style={callStyles.selfFullPreviewChipText}>
                  {facingMode === "user" ? "Front camera" : "Back camera"}
                </Text>
              </View>
            </View>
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
              {/* Whisper-quiet borderless encryption trust line */}
              <View style={callStyles.encryptedLine}>
                <Ionicons
                  name="lock-closed"
                  size={10.5}
                  color="rgba(255, 255, 255, 0.46)"
                />
                <Text style={callStyles.encryptedText}>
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
                      { color: "#FCA5A5" },
                    ]}
                    numberOfLines={1}
                  >
                    {call.error}
                  </Text>
                ) : showCallTimer && call.connectedAt ? (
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
                    {showGroupStage
                      ? `${statusText} · ${displayedParticipants.length} in call`
                      : statusText}
                  </Text>
                )}
              </View>
            </View>

            {!incoming && (showGroupStage || video) && canAddPeople ? (
              <Pressable
                onPress={() => {
                  setAddNotice(null);
                  setAddedThisSession(0);
                  setAddSheetOpen(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Add participant to call"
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
                  size={19}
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
                        { color: activeTab ? brandOnAccent : heroFg },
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
              accessibilityRole={Platform.OS === "web" ? undefined : "button"}
              accessibilityLabel={
                showSelfFullScreen
                  ? `Switch back to ${call.peerName}'s video`
                  : "View your video full screen"
              }
              style={({ pressed }) => [
                callStyles.pipContainer,
                {
                  top: insets.top + (call.isPreview ? 124 : 84),
                  width: isCompact ? 88 : 104,
                  height: isCompact ? 124 : 148,
                  transform: [{ scale: pressed ? 0.96 : 1 }],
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
                  <View style={callStyles.pipPreviewPlaceholder}>
                    {showPeerAvatar ? (
                      <Image
                        source={{ uri: avatar! }}
                        style={callStyles.pipAvatarImg}
                        resizeMode="cover"
                        onError={() => setPeerAvatarFailed(true)}
                      />
                    ) : (
                      <View style={callStyles.pipAvatarFallback}>
                        <Text style={callStyles.pipAvatarInitials}>
                          {initials}
                        </Text>
                      </View>
                    )}
                    <Text
                      numberOfLines={1}
                      style={callStyles.pipPreviewLabel}
                    >
                      {call.peerName.split(" ")[0]}
                    </Text>
                  </View>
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
                <View style={callStyles.pipPreviewPlaceholder}>
                  {user?.avatarUrl ? (
                    <Image
                      source={{ uri: user.avatarUrl }}
                      style={callStyles.pipAvatarImg}
                      resizeMode="cover"
                    />
                  ) : (
                    <View style={callStyles.pipAvatarFallback}>
                      <Text style={callStyles.pipAvatarInitials}>
                        {initialsOf(user?.username || user?.businessName || "You")}
                      </Text>
                    </View>
                  )}
                  <Text style={callStyles.pipPreviewLabel}>
                    {facingMode === "user" ? "Front" : "Back"}
                  </Text>
                </View>
              )}
              {canFlipCamera ? (
                <Pressable
                  onPress={(e) => {
                    e.stopPropagation();
                    void flipCamera();
                  }}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Flip camera"
                  style={({ pressed }) => [
                    callStyles.pipCameraFlipBtn,
                    { opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <BlurView
                    intensity={42}
                    tint="dark"
                    blurMethod="dimezisBlurViewSdk31Plus"
                    style={StyleSheet.absoluteFill}
                  />
                  <Ionicons
                    name="camera-reverse-outline"
                    size={13}
                    color="#FFFFFF"
                  />
                </Pressable>
              ) : null}
              <View style={callStyles.pipFlipBadge}>
                <BlurView
                  intensity={42}
                  tint="dark"
                  blurMethod="dimezisBlurViewSdk31Plus"
                  style={StyleSheet.absoluteFill}
                />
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
                  <MaterialIcons name="screen-share" size={14} color="#0A84FF" />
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
                  <Ionicons name="search-outline" size={12} color="#0A84FF" />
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
                  <MaterialIcons name="stop-screen-share" size={15} color="#FFFFFF" />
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
                        <MaterialIcons name="screen-share" size={24} color={brandAccent} />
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
                        <MaterialIcons name="stop-screen-share" size={16} color="#FFFFFF" />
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

              {(() => {
                const total = displayedParticipants.length;
                const cols =
                  total <= 1 ? 1 : total <= 6 ? 2 : total <= 12 ? 3 : 4;
                const gridGap = cols >= 4 ? 6 : cols === 3 || total >= 5 ? 8 : 10;
                const baseTileWidth =
                  cols === 1
                    ? Math.round(gridMaxWidth * 0.84)
                    : Math.floor((gridMaxWidth - gridGap * (cols - 1)) / cols);
                return (
                  <View
                    style={[
                      callStyles.groupGrid,
                      {
                        width: gridMaxWidth,
                        gap: gridGap,
                        justifyContent:
                          cols === 1 ? "center" : "flex-start",
                      },
                    ]}
                  >
                    {displayedParticipants.map((member, index) => {
                      const layoutMode: GroupTileLayoutMode =
                        total === 1
                          ? "solo"
                          : total === 2
                            ? "duo"
                            : total === 3 && index === 2
                              ? "trioBottom"
                              : total <= 4
                                ? "grid"
                                : total <= 6
                                  ? "compact"
                                  : total <= 12
                                    ? "dense3"
                                    : "dense4";
                      const tileWidth =
                        layoutMode === "trioBottom"
                          ? gridMaxWidth
                          : baseTileWidth;
                      const tileHeight =
                        layoutMode === "solo"
                          ? tileHeights.solo
                          : layoutMode === "duo"
                            ? tileHeights.duo
                            : layoutMode === "trioBottom"
                              ? tileHeights.trioBottom
                              : layoutMode === "grid"
                                ? tileHeights.grid
                                : layoutMode === "compact"
                                  ? tileHeights.compact
                                  : layoutMode === "dense3"
                                    ? tileHeights.dense3
                                    : tileHeights.dense4;
                      return (
                        <GroupParticipantTile
                          key={member.id}
                          member={member}
                          video={video}
                          revision={groupRevision}
                          accent={brandAccent}
                          accentInk={brandOnAccent}
                          layoutMode={layoutMode}
                          tileWidth={tileWidth}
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
                );
              })()}

              {displayedParticipants.length === 1 ? (
                <View style={callStyles.waitingRow}>
                  <Animated.View
                    style={[
                      callStyles.waitingPulseDot,
                      { opacity: sharePulse },
                    ]}
                  />
                  <Text style={callStyles.waitingBannerText}>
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
                    backgroundColor: "#141419",
                    borderColor: "rgba(10, 132, 255, 0.30)",
                  },
                ]}
              >
                <View
                  style={[
                    callStyles.selfShareIconRing,
                    {
                      backgroundColor: "rgba(10, 132, 255, 0.14)",
                      borderColor: "rgba(10, 132, 255, 0.38)",
                    },
                  ]}
                >
                  <MaterialIcons name="screen-share" size={28} color={brandAccent} />
                </View>
                <Text
                  style={[
                    callStyles.selfShareTitle,
                    { color: "#FFFFFF" },
                  ]}
                >
                  You’re sharing your screen
                </Text>
                <Text
                  style={[
                    callStyles.selfShareSub,
                    { color: "rgba(255, 255, 255, 0.62)" },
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
                        backgroundColor: "#1F1F26",
                        borderColor: "rgba(255, 255, 255, 0.10)",
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <Ionicons
                      name="chevron-down"
                      size={16}
                      color="#FFFFFF"
                    />
                    <Text
                      style={[
                        callStyles.selfShareMinText,
                        { color: "#FFFFFF" },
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
                    <MaterialIcons
                      name="stop-screen-share"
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
                  { width: avatarSize, height: avatarSize },
                ]}
              >
                <View
                  style={[
                    callStyles.avatarCircle,
                    {
                      width: avatarSize,
                      height: avatarSize,
                      borderRadius: avatarSize / 2,
                      backgroundColor: "#18181E",
                    },
                  ]}
                >
                  {showPeerAvatar ? (
                    <Image
                      source={{ uri: avatar! }}
                      style={StyleSheet.absoluteFill}
                      resizeMode="cover"
                      onError={() => setPeerAvatarFailed(true)}
                    />
                  ) : (
                    <View style={[StyleSheet.absoluteFill, callStyles.avatarMonogramWrap]}>
                      <Text
                        style={[
                          callStyles.initials,
                          { color: "#FFFFFF" },
                          isCompact && { fontSize: 40 },
                        ]}
                      >
                        {initials}
                      </Text>
                    </View>
                  )}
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
                    {isGroup ? "Join" : "Answer"}
                  </Text>
                </View>
              </View>
            ) : showGroupStage || video ? (
              <View style={callStyles.groupGlassDock}>
                <BlurView
                  intensity={56}
                  tint="dark"
                  blurMethod="dimezisBlurViewSdk31Plus"
                  style={StyleSheet.absoluteFill}
                />
                <View style={callStyles.groupGlassDockRow}>
                  <CallUtilityButton
                    label="Speaker"
                    icon={
                      speakerEnabled ? "volume-high" : "volume-medium-outline"
                    }
                    active={speakerEnabled}
                    compact={isCompact}
                    circleSizeOverride={isCompact ? 46 : 52}
                    iconSizeOverride={isCompact ? 20 : 22}
                    labelSizeOverride={10.5}
                    idleBg="rgba(255, 255, 255, 0.08)"
                    idleBorder="rgba(255, 255, 255, 0.13)"
                    idleIcon={utilIdleIcon}
                    activeBg={utilActiveBg}
                    activeIcon={utilActiveIcon}
                    labelColor={dockFg}
                    onPress={() => void toggleSpeaker()}
                  />

                  <CallUtilityButton
                    label={muted ? "Unmute" : "Mute"}
                    icon={muted ? "mic-off" : "mic-outline"}
                    active={muted}
                    compact={isCompact}
                    circleSizeOverride={isCompact ? 46 : 52}
                    iconSizeOverride={isCompact ? 20 : 22}
                    labelSizeOverride={10.5}
                    idleBg="rgba(255, 255, 255, 0.08)"
                    idleBorder="rgba(255, 255, 255, 0.13)"
                    idleIcon={utilIdleIcon}
                    activeBg={utilActiveBg}
                    activeIcon={utilActiveIcon}
                    labelColor={dockFg}
                    disabled={
                      ringing && !localStream && !groupRoom && !call.isPreview
                    }
                    onPress={toggleMute}
                  />

                  <CallUtilityButton
                    label={
                      video ? (cameraEnabled ? "Camera" : "Cam off") : "Video"
                    }
                    icon={
                      video
                        ? cameraEnabled
                          ? "videocam"
                          : "videocam-off-outline"
                        : "videocam-outline"
                    }
                    active={video && !cameraEnabled}
                    compact={isCompact}
                    circleSizeOverride={isCompact ? 46 : 52}
                    iconSizeOverride={isCompact ? 20 : 22}
                    labelSizeOverride={10.5}
                    idleBg="rgba(255, 255, 255, 0.08)"
                    idleBorder="rgba(255, 255, 255, 0.13)"
                    idleIcon={utilIdleIcon}
                    activeBg={utilActiveBg}
                    activeIcon={utilActiveIcon}
                    labelColor={dockFg}
                    disabled={
                      video
                        ? ringing &&
                          !localStream &&
                          !groupRoom &&
                          !call.isPreview
                        : !connected && !call.isPreview
                    }
                    onPress={() => void toggleCamera()}
                  />

                  <CallUtilityButton
                    label={isScreenSharing ? "Stop" : "Share"}
                    materialIcon={
                      isScreenSharing ? "stop-screen-share" : "screen-share"
                    }
                    active={isScreenSharing}
                    compact={isCompact}
                    circleSizeOverride={isCompact ? 46 : 52}
                    iconSizeOverride={isCompact ? 20 : 22}
                    labelSizeOverride={10.5}
                    idleBg="rgba(255, 255, 255, 0.08)"
                    idleBorder="rgba(255, 255, 255, 0.13)"
                    idleIcon={utilIdleIcon}
                    activeBg={brandAccent}
                    activeIcon={brandOnAccent}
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

                  <Pressable
                    onPress={() => void endCall()}
                    accessibilityRole="button"
                    accessibilityLabel="End call"
                    style={({ pressed }) => [
                      callStyles.utilitySlot,
                      {
                        gap: 5,
                        opacity: pressed ? 0.82 : 1,
                        transform: [{ scale: pressed ? 0.93 : 1 }],
                      },
                    ]}
                  >
                    <View
                      style={[
                        callStyles.groupEndCircle,
                        isCompact && callStyles.groupEndCircleCompact,
                      ]}
                    >
                      <Ionicons
                        name="call"
                        size={isCompact ? 20 : 22}
                        color="#FFFFFF"
                        style={{ transform: [{ rotate: "135deg" }] }}
                      />
                    </View>
                    <Text
                      numberOfLines={1}
                      style={[
                        callStyles.utilityLabel,
                        { color: dockFg, fontSize: 10.5 },
                      ]}
                    >
                      End
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={callStyles.activeDockGrid}>
                {/* Row 1: Core audio & video controls (3 columns) */}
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
                    icon={muted ? "mic-off" : "mic-outline"}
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

                  <CallUtilityButton
                    label={
                      video ? (cameraEnabled ? "Camera" : "Cam off") : "Video"
                    }
                    icon={
                      video
                        ? cameraEnabled
                          ? "videocam"
                          : "videocam-off-outline"
                        : "videocam-outline"
                    }
                    active={video && !cameraEnabled}
                    compact={isCompact}
                    idleBg={utilIdleBg}
                    idleBorder={utilIdleBorder}
                    idleIcon={utilIdleIcon}
                    activeBg={utilActiveBg}
                    activeIcon={utilActiveIcon}
                    labelColor={dockFg}
                    disabled={
                      video
                        ? ringing && !localStream && !groupRoom && !call.isPreview
                        : !connected && !call.isPreview
                    }
                    onPress={() => void toggleCamera()}
                  />
                </View>

                {/* Row 2: Secondary call controls (3 columns — single Add button, no duplicate) */}
                <View style={callStyles.utilityRow}>
                  {showShareInDock ? (
                    <CallUtilityButton
                      label={isScreenSharing ? "Stop" : "Share"}
                      materialIcon={
                        isScreenSharing ? "stop-screen-share" : "screen-share"
                      }
                      active={isScreenSharing}
                      compact={isCompact}
                      idleBg={utilIdleBg}
                      idleBorder={utilIdleBorder}
                      idleIcon={utilIdleIcon}
                      activeBg={brandAccent}
                      activeIcon={brandOnAccent}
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
                  ) : (
                    <View style={callStyles.utilitySpacer} />
                  )}

                  {canAddPeople ? (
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
                  ) : (
                    <View style={callStyles.utilitySpacer} />
                  )}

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
                  ) : (
                    <CallUtilityButton
                      label="Chat"
                      icon="chatbubble-outline"
                      compact={isCompact}
                      idleBg={utilIdleBg}
                      idleBorder={utilIdleBorder}
                      idleIcon={utilIdleIcon}
                      activeBg={utilActiveBg}
                      activeIcon={utilActiveIcon}
                      labelColor={dockFg}
                      onPress={() => setMinimized(true)}
                    />
                  )}
                </View>

                {/* Row 3: Centered iconic End Call button */}
                <View style={callStyles.endRow}>
                  <Pressable
                    onPress={() => void endCall()}
                    accessibilityRole="button"
                    accessibilityLabel={endAction.label}
                    style={({ pressed }) => [
                      callStyles.endCallCircle,
                      isCompact && callStyles.endCallCircleCompact,
                      {
                        opacity: pressed ? 0.85 : 1,
                        transform: [{ scale: pressed ? 0.94 : 1 }],
                      },
                    ]}
                  >
                    <Ionicons
                      name={endAction.icon}
                      size={isCompact ? 26 : 29}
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

        {/* Clean centered Screen Share / Switch-to-Video Dialog (elevated above call controls, no nested Modal for iOS safety) */}
        {sharePromptOpen ? (
          <View style={callStyles.shareDialogOverlay} pointerEvents="auto">
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setSharePromptOpen(false)}
              accessibilityLabel="Cancel screen sharing"
            />
            <View style={callStyles.shareDialogCard}>
              <BlurView
                intensity={52}
                tint="dark"
                blurMethod="dimezisBlurViewSdk31Plus"
                style={StyleSheet.absoluteFill}
              />
              <Text style={callStyles.sharePromptTitle}>
                {video ? "Share screen?" : "Switch to video call?"}
              </Text>
              <Text style={callStyles.sharePromptBody}>
                {video
                  ? `Everything on your screen will be visible to ${
                      isGroup ? "everyone in this call" : call.peerName
                    }, including notifications.`
                  : "To share your screen, switch this call from audio to video first."}
              </Text>
              <View style={callStyles.sharePromptActions}>
                <Pressable
                  onPress={() => setSharePromptOpen(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel"
                  style={({ pressed }) => [
                    callStyles.shareCancelBtn,
                    { opacity: pressed ? 0.75 : 1 },
                  ]}
                >
                  <Text style={callStyles.shareCancelText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setSharePromptOpen(false);
                    if (!video) {
                      void toggleCamera();
                    } else {
                      void toggleScreenShare();
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={video ? "Share screen" : "Switch to video"}
                  style={({ pressed }) => [
                    callStyles.shareStartBtn,
                    {
                      backgroundColor: brandAccent,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <Text style={[callStyles.shareStartText, { color: brandOnAccent }]}>
                    {video ? "Share" : "Switch to video"}
                  </Text>
                </Pressable>
              </View>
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
                  backgroundColor: "#121216",
                  borderColor: "rgba(255, 255, 255, 0.10)",
                  maxHeight: Math.min(winHeight * 0.78, 560),
                  paddingBottom: Math.max(insets.bottom, 14) + 10,
                },
              ]}
            >
              <View
                style={[
                  callStyles.addSheetHandle,
                  { backgroundColor: "rgba(255, 255, 255, 0.20)" },
                ]}
              />

              <View style={callStyles.addSheetHeader}>
                <View style={callStyles.addSheetHeaderCopy}>
                  <Text
                    style={[callStyles.addSheetTitle, { color: "#FFFFFF" }]}
                  >
                    Add to call
                  </Text>
                  <Text
                    style={[
                      callStyles.addSheetSubtitle,
                      { color: "rgba(255, 255, 255, 0.56)" },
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
                      backgroundColor: "#1E1E26",
                      opacity: pressed ? 0.72 : 1,
                    },
                  ]}
                >
                  <Ionicons name="close" size={18} color="#FFFFFF" />
                </Pressable>
              </View>

              {/* Compact "In this call" pill strip */}
              <View style={callStyles.inCallStripWrap}>
                <Text
                  style={[
                    callStyles.inCallStripLabel,
                    { color: "rgba(255, 255, 255, 0.46)" },
                  ]}
                >
                  In this call · {currentCallCount} / {MAX_GROUP_CALL_PARTICIPANTS}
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
                            backgroundColor: "#1A1A22",
                            borderColor: "rgba(255, 255, 255, 0.08)",
                          },
                        ]}
                      >
                        <View
                          style={[
                            callStyles.inCallChipAvatar,
                            {
                              backgroundColor: member.isLocal
                                ? brandAccent
                                : "#262630",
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
                                  color: member.isLocal
                                    ? brandOnAccent
                                    : "#FFFFFF",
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
                            { color: "#FFFFFF" },
                          ]}
                        >
                          {member.name.split(" ")[0]}
                        </Text>
                        <View
                          style={[
                            callStyles.inCallChipDot,
                            {
                              backgroundColor: member.isRinging
                                ? "#0A84FF"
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
                  {
                    backgroundColor: "#1A1A22",
                    borderColor: "rgba(255, 255, 255, 0.08)",
                  },
                ]}
              >
                <Ionicons
                  name="search-outline"
                  size={18}
                  color="rgba(255, 255, 255, 0.48)"
                />
                <TextInput
                  value={addSearch}
                  onChangeText={setAddSearch}
                  placeholder="Search contacts or Eventis users..."
                  placeholderTextColor="rgba(255, 255, 255, 0.42)"
                  style={[
                    callStyles.addSearchInput,
                    { color: "#FFFFFF" },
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
                      color="rgba(255, 255, 255, 0.48)"
                    />
                  </Pressable>
                ) : null}
              </View>

              {atGroupLimit ? (
                <View
                  style={[
                    callStyles.addNoticeRow,
                    { backgroundColor: "rgba(10, 132, 255, 0.14)" },
                  ]}
                >
                  <Ionicons
                    name="people-outline"
                    size={16}
                    color={brandAccent}
                  />
                  <Text style={[callStyles.addNoticeText, { color: "#FFFFFF" }]}>
                    Group call limit reached ({MAX_GROUP_CALL_PARTICIPANTS} / {MAX_GROUP_CALL_PARTICIPANTS})
                  </Text>
                </View>
              ) : addNotice ? (
                <View
                  style={[
                    callStyles.addNoticeRow,
                    {
                      backgroundColor:
                        addNoticeTone === "error"
                          ? "rgba(239, 68, 68, 0.16)"
                          : "rgba(10, 132, 255, 0.14)",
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
                    color={addNoticeTone === "error" ? "#FCA5A5" : brandAccent}
                  />
                  <Text
                    style={[
                      callStyles.addNoticeText,
                      {
                        color:
                          addNoticeTone === "error"
                            ? "#FCA5A5"
                            : "#FFFFFF",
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
                keyboardShouldPersistTaps="always"
                style={callStyles.addList}
                showsVerticalScrollIndicator={false}
                ListEmptyComponent={
                  <Text
                    style={[
                      callStyles.addEmptyText,
                      { color: "rgba(255, 255, 255, 0.48)" },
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
                        { borderBottomColor: "rgba(255, 255, 255, 0.06)" },
                      ]}
                    >
                      <View
                        style={[
                          callStyles.addAvatar,
                          { backgroundColor: "#1E1E26" },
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
                              { color: "#FFFFFF" },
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
                            { color: "#FFFFFF" },
                          ]}
                        >
                          {item.name}
                        </Text>
                        {item.phone ? (
                          <Text
                            numberOfLines={1}
                            style={[
                              callStyles.addRowSub,
                              { color: "rgba(255, 255, 255, 0.50)" },
                            ]}
                          >
                            {item.phone}
                          </Text>
                        ) : null}
                      </View>
                      <Pressable
                        disabled={
                          alreadyIn ||
                          isRingingInvite ||
                          atGroupLimit ||
                          Boolean(addBusyId)
                        }
                        onPress={() => void handleInvitePerson(item)}
                        style={({ pressed }) => [
                          callStyles.addActionBtn,
                          {
                            backgroundColor:
                              alreadyIn || isRingingInvite || atGroupLimit
                                ? "#1E1E26"
                                : brandAccent,
                            opacity: atGroupLimit && !alreadyIn && !isRingingInvite
                              ? 0.45
                              : pressed
                                ? 0.78
                                : 1,
                          },
                        ]}
                      >
                        {busy ? (
                          <ActivityIndicator size="small" color={brandOnAccent} />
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
                                { color: "rgba(255, 255, 255, 0.62)" },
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
                                { color: "#0A84FF" },
                              ]}
                            >
                              Ringing
                            </Text>
                          </View>
                        ) : (
                          <View style={callStyles.addActionInner}>
                            <Ionicons name="add" size={16} color={brandOnAccent} />
                            <Text style={[callStyles.addActionBtnText, { color: brandOnAccent }]}>Add</Text>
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
                      backgroundColor: brandAccent,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      callStyles.addDoneBtnText,
                      { color: brandOnAccent },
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

type GroupTileLayoutMode =
  | "solo"
  | "duo"
  | "trioBottom"
  | "grid"
  | "compact"
  | "dense3"
  | "dense4";

function GroupParticipantTile({
  member,
  video,
  revision,
  accent,
  accentInk,
  layoutMode,
  tileWidth,
  tileHeight,
  avatarUrl,
}: {
  member: GroupCallParticipant;
  video: boolean;
  revision: number;
  accent: string;
  accentInk: string;
  layoutMode: GroupTileLayoutMode;
  tileWidth: number;
  tileHeight: number;
  avatarUrl?: string;
}) {
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  const isDense = layoutMode === "dense3" || layoutMode === "dense4";
  const isUltraDense = layoutMode === "dense4";
  const hasLiveVideo = Boolean(video && member.hasVideo && member.participant);
  const showAvatarPhoto = Boolean(avatarUrl && !avatarFailed);
  const avatarSize =
    layoutMode === "solo"
      ? 96
      : layoutMode === "duo"
        ? 80
        : layoutMode === "grid"
          ? 70
          : layoutMode === "dense4"
            ? 38
            : layoutMode === "dense3"
              ? 48
              : 56;
  const initialsFontSize =
    layoutMode === "solo"
      ? 32
      : layoutMode === "duo"
        ? 27
        : layoutMode === "grid"
          ? 23
          : layoutMode === "dense4"
            ? 14
            : layoutMode === "dense3"
              ? 17
              : 19;
  const tileRadius = isUltraDense ? 16 : layoutMode === "dense3" ? 20 : 24;
  const displayName = isDense ? member.name.split(" ")[0] : member.name;

  const showStatusBadge = !member.isRinging && (member.isMuted || member.isSpeaking);

  return (
    <View
      style={[
        callStyles.groupTile,
        {
          width: tileWidth,
          height: tileHeight,
          borderRadius: tileRadius,
          backgroundColor: "#141419",
          borderColor: member.isSpeaking
            ? accent
            : member.isRinging
              ? "rgba(10, 132, 255, 0.36)"
              : "rgba(255, 255, 255, 0.08)",
          borderWidth: member.isSpeaking ? 2 : 1,
          opacity: member.isRinging ? 0.90 : 1,
        },
      ]}
    >
      {hasLiveVideo && member.participant ? (
        <>
          <BroadcastVideo participant={member.participant} revision={revision} />
          <LinearGradient
            colors={["transparent", "rgba(0, 0, 0, 0.64)"]}
            style={callStyles.groupTileScrim}
            pointerEvents="none"
          />
        </>
      ) : (
        <View
          style={[
            callStyles.groupAvatarWrap,
            isDense && { paddingBottom: isUltraDense ? 14 : 16 },
          ]}
        >
          <View
            style={[
              callStyles.groupAvatarCircle,
              {
                width: avatarSize,
                height: avatarSize,
                borderRadius: avatarSize / 2,
                backgroundColor: "#1F1F27",
              },
            ]}
          >
            {showAvatarPhoto ? (
              <Image
                source={{ uri: avatarUrl! }}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
                onError={() => setAvatarFailed(true)}
              />
            ) : (
              <Text
                style={[
                  callStyles.groupAvatarInitials,
                  { fontSize: initialsFontSize },
                ]}
              >
                {initialsOf(member.name)}
              </Text>
            )}
          </View>
        </View>
      )}

      {member.isRinging ? (
        <View
          style={[
            callStyles.groupRingingTopBadge,
            isDense && {
              top: 6,
              left: 6,
              paddingHorizontal: isUltraDense ? 5 : 7,
              paddingVertical: 2.5,
            },
          ]}
        >
          <View style={callStyles.ringingSmallDot} />
          {!isUltraDense ? (
            <Text
              style={[
                callStyles.groupRingingTopText,
                isDense && { fontSize: 9.5 },
              ]}
            >
              Ringing…
            </Text>
          ) : null}
        </View>
      ) : null}

      <View
        style={[
          callStyles.groupTileFooter,
          isDense && {
            left: isUltraDense ? 5 : 7,
            right: isUltraDense ? 5 : 7,
            bottom: isUltraDense ? 5 : 7,
            gap: 4,
          },
        ]}
      >
        <View
          style={[
            callStyles.groupTileNamePill,
            isDense && {
              paddingHorizontal: isUltraDense ? 6 : 7,
              paddingVertical: isUltraDense ? 2.5 : 3,
            },
            {
              backgroundColor: hasLiveVideo
                ? "rgba(10, 10, 14, 0.66)"
                : "rgba(255, 255, 255, 0.07)",
            },
          ]}
        >
          <Text
            numberOfLines={1}
            style={[
              callStyles.groupTileNameText,
              isDense && { fontSize: isUltraDense ? 10 : 11 },
            ]}
          >
            {displayName}
          </Text>
        </View>

        {showStatusBadge ? (
          <View
            style={[
              callStyles.groupMicBadge,
              isDense && {
                width: isUltraDense ? 18 : 20,
                height: isUltraDense ? 18 : 20,
                borderRadius: isUltraDense ? 9 : 10,
              },
              member.isMuted
                ? {
                    backgroundColor: "rgba(10, 132, 255, 0.18)",
                    borderWidth: 1,
                    borderColor: "rgba(10, 132, 255, 0.52)",
                  }
                : {
                    backgroundColor: accent,
                  },
            ]}
          >
            <Ionicons
              name={member.isMuted ? "mic-off" : "volume-high"}
              size={isUltraDense ? 10 : isDense ? 11 : 12}
              color={member.isMuted ? accent : accentInk}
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
  materialIcon,
  active,
  compact,
  circleSizeOverride,
  iconSizeOverride,
  labelSizeOverride,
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
  icon?: keyof typeof Ionicons.glyphMap;
  materialIcon?: keyof typeof MaterialIcons.glyphMap;
  active?: boolean;
  compact?: boolean;
  circleSizeOverride?: number;
  iconSizeOverride?: number;
  labelSizeOverride?: number;
  disabled?: boolean;
  idleBg: string;
  idleBorder: string;
  idleIcon: string;
  activeBg: string;
  activeIcon: string;
  labelColor: string;
  onPress: () => void;
}) {
  const circleSize = circleSizeOverride ?? (compact ? 54 : 62);
  const iconSize = iconSizeOverride ?? (compact ? 23 : 25);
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
        labelSizeOverride ? { gap: 5 } : undefined,
        {
          opacity: disabled ? 0.36 : pressed ? 0.78 : 1,
          transform: [{ scale: pressed && !disabled ? 0.93 : 1 }],
        },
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
            : { backgroundColor: idleBg, borderWidth: StyleSheet.hairlineWidth, borderColor: idleBorder },
        ]}
      >
        {materialIcon ? (
          <MaterialIcons
            name={materialIcon}
            size={iconSize}
            color={active ? activeIcon : idleIcon}
          />
        ) : icon ? (
          <Ionicons
            name={icon}
            size={iconSize}
            color={active ? activeIcon : idleIcon}
          />
        ) : null}
      </View>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.85}
        style={[
          callStyles.utilityLabel,
          { color: labelColor },
          labelSizeOverride ? { fontSize: labelSizeOverride } : undefined,
        ]}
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
    backgroundColor: "#0A84FF",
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
  shareDialogOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 100,
    elevation: 32,
    backgroundColor: "rgba(0, 0, 0, 0.66)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  shareDialogCard: {
    width: "100%",
    maxWidth: 320,
    borderRadius: 26,
    overflow: "hidden",
    backgroundColor: "rgba(21, 21, 25, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 18,
    gap: 8,
    shadowColor: "#000",
    shadowOpacity: 0.42,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 24,
  },
  sharePromptTitle: {
    color: "#FFFFFF",
    fontSize: 17.5,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
    letterSpacing: -0.2,
  },
  sharePromptBody: {
    color: "rgba(255, 255, 255, 0.64)",
    fontSize: 13.5,
    lineHeight: 19.5,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  sharePromptActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    width: "100%",
    marginTop: 14,
  },
  shareCancelBtn: {
    flex: 1,
    height: 46,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  shareCancelText: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
  },
  shareStartBtn: {
    flex: 1,
    height: 46,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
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
    borderColor: "rgba(10, 132, 255, 0.36)",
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
    borderRadius: 24,
    overflow: "hidden",
    backgroundColor: "#121216",
    borderWidth: 1,
    marginBottom: 12,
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
    borderColor: "rgba(10, 132, 255, 0.32)",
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
  encryptedLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4.5,
    marginBottom: 2,
  },
  encryptedText: {
    color: "rgba(255, 255, 255, 0.46)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
    letterSpacing: 0.1,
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
  topGlassCapsule: {
    height: 40,
    borderRadius: 20,
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255, 255, 255, 0.07)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
    paddingHorizontal: 3,
  },
  topCapsuleAction: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  selfFullPreviewAvatar: {
    width: 112,
    height: 112,
    borderRadius: 56,
    overflow: "hidden",
    backgroundColor: "#18181E",
    alignItems: "center",
    justifyContent: "center",
  },
  selfFullPreviewInitials: {
    color: "#FFFFFF",
    fontSize: 38,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.5,
  },
  selfFullPreviewChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  selfFullPreviewChipText: {
    color: "rgba(255, 255, 255, 0.82)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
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
    right: 16,
    width: 104,
    height: 148,
    borderRadius: 22,
    backgroundColor: "#141419",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.18)",
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  pipCameraFlipBtn: {
    position: "absolute",
    left: 7,
    bottom: 7,
    width: 26,
    height: 26,
    borderRadius: 13,
    overflow: "hidden",
    backgroundColor: "rgba(10, 10, 14, 0.48)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  pipFlipBadge: {
    position: "absolute",
    right: 7,
    bottom: 7,
    width: 26,
    height: 26,
    borderRadius: 13,
    overflow: "hidden",
    backgroundColor: "rgba(10, 10, 14, 0.48)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  pipPreviewPlaceholder: {
    flex: 1,
    backgroundColor: "#141419",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 8,
  },
  pipAvatarImg: {
    width: 46,
    height: 46,
    borderRadius: 23,
  },
  pipAvatarFallback: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "#22222B",
    alignItems: "center",
    justifyContent: "center",
  },
  pipAvatarInitials: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  pipPreviewLabel: {
    color: "rgba(255,255,255,0.72)",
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
    gap: 14,
    paddingHorizontal: 2,
  },
  groupGrid: {
    width: "100%",
    maxWidth: 412,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    justifyContent: "space-between",
  },
  groupTile: {
    borderRadius: 24,
    overflow: "hidden",
    justifyContent: "center",
    alignItems: "center",
  },
  groupTileSolo: {
    width: "84%",
    marginHorizontal: "8%",
    height: 248,
  },
  groupTileDuo: {
    width: "48.4%",
    height: 214,
  },
  groupTileTrioBottom: {
    width: "100%",
    height: 140,
  },
  groupTilePair: {
    width: "48.4%",
    height: 168,
  },
  groupTileCompact: {
    width: "48.4%",
    height: 134,
  },
  groupAvatarWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: 18,
  },
  groupAvatarCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  groupAvatarInitials: {
    color: "#FFFFFF",
    fontSize: 24,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  groupRingingTopBadge: {
    position: "absolute",
    top: 10,
    left: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(10, 10, 14, 0.72)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.28)",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
  },
  groupRingingTopText: {
    color: "#0A84FF",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  groupTileFooter: {
    position: "absolute",
    left: 10,
    right: 10,
    bottom: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  groupTileNamePill: {
    flexShrink: 1,
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 99,
  },
  groupTileNameText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: -0.1,
  },
  groupMicBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  waitingRow: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#141419",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.08)",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 99,
  },
  waitingPulseDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: "#0A84FF",
  },
  waitingBannerText: {
    color: "rgba(255, 255, 255, 0.78)",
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
    width: 192,
    height: 192,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  avatarAura: {
    position: "absolute",
  },
  avatarOuterRing: {
    padding: 3.5,
    borderRadius: 84,
    borderWidth: 2,
    position: "relative",
    shadowOpacity: 0.28,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  avatarCircle: {
    width: 156,
    height: 156,
    borderRadius: 78,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarMonogramWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  avatarStatusDot: {
    position: "absolute",
    right: 8,
    bottom: 8,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 3,
  },
  initials: { color: "#0A84FF", fontSize: 48, fontFamily: "Inter_700Bold", letterSpacing: -0.5 },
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

  activeDockGrid: {
    width: "100%",
    maxWidth: 316,
    alignItems: "center",
    gap: 20,
    paddingBottom: 6,
  },
  groupGlassDock: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 999,
    overflow: "hidden",
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
    shadowColor: "#000000",
    shadowOpacity: 0.34,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  groupGlassDockRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
  },
  groupEndCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#EF4444",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#EF4444",
    shadowOpacity: 0.38,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  groupEndCircleCompact: {
    width: 46,
    height: 46,
    borderRadius: 23,
  },
  utilityRow: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  utilitySlot: {
    flex: 1,
    alignItems: "center",
    gap: 8,
  },
  utilitySpacer: {
    flex: 1,
  },
  utilityCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: "center",
    justifyContent: "center",
  },
  utilityLabel: {
    color: "rgba(255,255,255,0.82)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    letterSpacing: 0.1,
  },

  endRow: {
    alignItems: "center",
    width: "100%",
    marginTop: 6,
  },
  endCallCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: "#EF4444",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#EF4444",
    shadowOpacity: 0.42,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  endCallCircleCompact: {
    width: 62,
    height: 62,
    borderRadius: 31,
  },

  addSheetOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 40,
    elevation: 24,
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
    backgroundColor: "#0A84FF",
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
