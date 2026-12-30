import { Ionicons } from "@expo/vector-icons";
import { Asset } from "expo-asset";
import { CameraView, useCameraPermissions, type CameraType } from "expo-camera";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "@/utils/haptics";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import React, { type ComponentRef, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Image,
  Keyboard,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type ImageSourcePropType,
} from "react-native";

import { CoverImageCropper } from "@/components/media/CoverImageCropper";
import {
  getStoryTextVisuals,
  resolveStoryFont,
  resolveStoryHighlight,
  STORY_BACKGROUNDS,
  StoryCanvas,
  type StoryFont,
  type StoryHighlight,
  type StoryOverlay,
} from "@/components/StoryCanvas";
import { StoryVideo } from "@/components/StoryVideo";
import { StoryAvatar } from "@/components/StoryAvatar";
import { useAuth } from "@/context/AuthContext";
import { useStories } from "@/context/StoriesContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import {
  describeStatusError,
  publishStatus,
  type StatusCreateInput,
  type StatusMediaAsset,
  type StatusMediaType,
} from "@/services/statusService";
import { publishLocalStories, type PublishedStory, type StoryDraft } from "@/services/storyService";

const MAX_LAYERS = 8;
const MAX_ITEMS = 10;
const TEXT_COLORS = [
  "#FFFFFF",
  "#08111F",
  "#F5B82E",
  "#FF2D55",
  "#EC4899",
  "#A855F7",
  "#38BDF8",
  "#22C55E",
  "#FF9500",
  "#FACC15",
];
const STICKER_ITEMS = [
  // Interactive Badges
  { label: "📍 Kigali, Rwanda", type: "interactive" },
  { label: "📍 BK Arena", type: "interactive" },
  { label: "📍 Camp Kigali", type: "interactive" },
  { label: "🎵 Afrobeat Vibez · DJ Eventis", type: "interactive" },
  { label: "🎵 Kigali Nights · Kigali Grooves", type: "interactive" },
  { label: "🎟️ Tickets Live", type: "interactive" },
  { label: "🎟️ VIP Access", type: "interactive" },
  { label: "⏰ Starts in 2h", type: "interactive" },
  { label: "🔥 Tonight Only", type: "interactive" },
  { label: "⚡ Sold Out", type: "interactive" },
  { label: "@eventis_rw", type: "interactive" },
  // Events & Vibes
  { label: "✨ New Event", type: "vibes" },
  { label: "🎉 See You There", type: "vibes" },
  { label: "🥂 VIP Tables", type: "vibes" },
  { label: "🎶 Live Music", type: "vibes" },
  { label: "💃 Dance Party", type: "vibes" },
  { label: "🎤 Live Concert", type: "vibes" },
  { label: "🍹 Happy Hour", type: "vibes" },
  { label: "🍾 Bottle Service", type: "vibes" },
  // Emojis
  { label: "🔥", type: "emojis" },
  { label: "✨", type: "emojis" },
  { label: "💙", type: "emojis" },
  { label: "❤️", type: "emojis" },
  { label: "🎉", type: "emojis" },
  { label: "😍", type: "emojis" },
  { label: "🙌", type: "emojis" },
  { label: "🥳", type: "emojis" },
  { label: "💯", type: "emojis" },
  { label: "⚡", type: "emojis" },
  { label: "🥂", type: "emojis" },
  { label: "🍸", type: "emojis" },
  { label: "🕺", type: "emojis" },
  { label: "💃", type: "emojis" },
  { label: "🎤", type: "emojis" },
] as const;

const STORY_FONTS: { id: StoryFont; label: string }[] = [
  { id: "modern", label: "Modern" },
  { id: "classic", label: "Classic" },
  { id: "neon", label: "Neon" },
  { id: "typewriter", label: "Typewriter" },
  { id: "strong", label: "Strong" },
];
const HIGHLIGHT_CYCLE: StoryHighlight[] = ["none", "solid", "soft"];

const OVER = { text: "#FFFFFF", accent: "#70BDF5", danger: "#FF6B6B" };
type Palette = ReturnType<typeof useOrganiserPalette>;
type Ink = {
  bg: string;
  surface: string;
  raised: string;
  line: string;
  text: string;
  muted: string;
  accent: string;
  send: string;
  onSend: string;
  danger: string;
};
const inkFrom = (palette: Palette): Ink => ({
  bg: palette.canvas,
  surface: palette.surface,
  raised: palette.surfaceRaised,
  line: palette.line,
  text: palette.text,
  muted: palette.muted,
  accent: palette.accent,
  send: palette.blue,
  onSend: palette.onBlue,
  danger: palette.danger,
});

function useComposerTheme() {
  const palette = useOrganiserPalette();
  const ink = inkFrom(palette);
  const key = Object.values(ink).join("|");
  const styles = useMemo(() => createStyles(ink), [key]);
  return { ink, styles };
}

type Draft = {
  key: string;
  image?: ImageSourcePropType;
  videoUri?: string;
  mediaFileName?: string;
  mediaMimeType?: string;
  backgroundIndex: number;
  fit: "cover" | "contain";
  overlays: StoryOverlay[];
  caption: string;
};

const hasMedia = (draft: Draft) => Boolean(draft.image || draft.videoUri);
const hasText = (draft: Draft) => draft.overlays.some((layer) => layer.text.trim());
const isEmpty = (draft: Draft) => !hasMedia(draft) && !hasText(draft);

async function resolveDraftMedia(
  draft: Draft,
  mediaType: StatusMediaType,
): Promise<StatusMediaAsset | undefined> {
  if (mediaType === "text") return undefined;
  const imageUri =
    draft.image && typeof draft.image === "object" && !Array.isArray(draft.image)
      ? (draft.image as { uri?: string }).uri
      : undefined;
  const uri = draft.videoUri || imageUri;
  if (uri) return { uri, fileName: draft.mediaFileName, mimeType: draft.mediaMimeType };
  if (mediaType === "image" && typeof draft.image === "number") {
    const asset = Asset.fromModule(draft.image);
    if (!asset.localUri) await asset.downloadAsync();
    return { uri: asset.localUri ?? asset.uri, fileName: `${asset.name}.${asset.type}` };
  }
  return undefined;
}

function RoundIcon({
  icon,
  label,
  onPress,
  active = false,
  disabled = false,
  color = OVER.text,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
  active?: boolean;
  disabled?: boolean;
  color?: string;
}) {
  const { styles } = useComposerTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected: active }}
      style={({ pressed }) => [
        styles.roundIcon,
        {
          backgroundColor: active ? OVER.accent : "rgba(0,0,0,0.58)",
          opacity: disabled ? 0.35 : pressed ? 0.7 : 1,
        },
      ]}
    >
      <Ionicons name={icon} size={21} color={active ? "#08111F" : color} />
    </Pressable>
  );
}

export default function CreateStoryScreen() {
  const palette = useOrganiserPalette();
  const { ink, styles } = useComposerTheme();
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const { user } = useAuth();
  const { addPublishedStory, openStories } = useStories();
  const { width, height } = useWindowDimensions();
  const textInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const cameraRef = useRef<ComponentRef<typeof CameraView>>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>("back");
  const [capturing, setCapturing] = useState(false);
  const nextId = useRef(0);
  const publishLock = useRef(false);

  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [index, setIndex] = useState(0);
  const [selectedId, setSelectedId] = useState<string>();
  const [editingTextId, setEditingTextId] = useState<string>();
  const [stickersOpen, setStickersOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [picking, setPicking] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string>();
  const [flashOn, setFlashOn] = useState(false);
  const [activeStudioMode, setActiveStudioMode] = useState<"TYPE" | "STORY">("STORY");
  const [activeStickerTab, setActiveStickerTab] = useState<"ALL" | "INTERACTIVE" | "VIBES" | "EMOJIS">("ALL");
  const [draggingLayer, setDraggingLayer] = useState(false);
  const [dragOverTrash, setDragOverTrash] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [mediaResetCount, setMediaResetCount] = useState(0);
  const [cropTarget, setCropTarget] = useState<
    | { mode: "add"; fileName?: string; mimeType?: string; source: { uri: string; width: number; height: number } }
    | { mode: "edit"; draftIndex: number; source: { uri: string; width: number; height: number } }
    | null
  >(null);
  const trashScale = useRef(new Animated.Value(1)).current;
  const lastTrashHaptic = useRef(0);

  const editing = drafts.length > 0;
  const current = drafts[Math.min(index, drafts.length - 1)];
  const background = STORY_BACKGROUNDS[current?.backgroundIndex ?? 0] ?? STORY_BACKGROUNDS[0];
  const selected = current?.overlays.find((layer) => layer.id === selectedId);
  const editingLayer = current?.overlays.find((layer) => layer.id === editingTextId);
  const canPublish = editing && drafts.some((draft) => !isEmpty(draft)) && !publishing && !picking;
  const isWideDesktop = Platform.OS === "web" && width > 540;
  const desktopCanvasWidth = isWideDesktop ? Math.min(width - 24, height * (9 / 16)) : undefined;

  // Keep Instagram text editor colors & font bar perched cleanly above the keyboard
  useEffect(() => {
    if (Platform.OS === "web") return;
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const showSub = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(e.endCoordinates?.height ?? 0);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // Real Instagram draggable vertical font-size slider on the left edge
  const editingLayerRef = useRef(editingLayer);
  editingLayerRef.current = editingLayer;
  const sliderStartSizeRef = useRef(28);
  const fontSliderResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          sliderStartSizeRef.current = editingLayerRef.current?.size ?? 28;
        },
        onPanResponderMove: (_, gesture) => {
          const layer = editingLayerRef.current;
          if (!layer) return;
          const next = Math.round(
            Math.max(16, Math.min(54, sliderStartSizeRef.current - gesture.dy * 0.22)),
          );
          updateLayer(layer.id, { size: next });
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Request camera permission smoothly when entering the live camera studio on native
  useEffect(() => {
    if (Platform.OS === "web" || editing) return;
    if (cameraPermission && !cameraPermission.granted && cameraPermission.canAskAgain) {
      void requestCameraPermission().catch(() => {});
    }
  }, [cameraPermission, editing, requestCameraPermission]);

  const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++nextId.current}`;
  const haptic = () => {
    if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => {});
  };

  const updateCurrent = (patch: Partial<Draft> | ((draft: Draft) => Partial<Draft>)) => {
    setDrafts((list) =>
      list.map((draft, i) =>
        i === index ? { ...draft, ...(typeof patch === "function" ? patch(draft) : patch) } : draft,
      ),
    );
  };
  const updateLayer = (id: string, patch: Partial<StoryOverlay>) => {
    updateCurrent((draft) => ({
      overlays: draft.overlays.map((layer) => (layer.id === id ? { ...layer, ...patch } : layer)),
    }));
  };
  const removeLayer = (id: string) => {
    updateCurrent((draft) => ({
      overlays: draft.overlays.filter((layer) => layer.id !== id),
    }));
    setSelectedId(undefined);
    haptic();
  };

  const handleDragChange = (dragging: boolean, normX: number, normY: number) => {
    setDraggingLayer(dragging);
    const isOver = normY > 0.8 && normX > 0.32 && normX < 0.68;
    setDragOverTrash(isOver);

    if (isOver) {
      const now = Date.now();
      if (now - lastTrashHaptic.current > 320) {
        lastTrashHaptic.current = now;
        if (Platform.OS !== "web") {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        }
      }
      Animated.spring(trashScale, {
        toValue: 1.25,
        useNativeDriver: Platform.OS !== "web",
        bounciness: 8,
      }).start();
    } else {
      Animated.spring(trashScale, {
        toValue: 1,
        useNativeDriver: Platform.OS !== "web",
      }).start();
    }

    if (!dragging && isOver && selectedId) {
      removeLayer(selectedId);
      setDragOverTrash(false);
      setDraggingLayer(false);
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    }
  };

  const addLayer = (text: string, kind: StoryOverlay["kind"]): string | undefined => {
    if (!current) return undefined;
    if (current.overlays.length >= MAX_LAYERS) {
      setError(`You can add up to ${MAX_LAYERS} texts and stickers. Remove one to add another.`);
      return undefined;
    }
    const id = newId("layer");
    const textOnly = !hasMedia(current);
    updateCurrent((draft) => ({
      overlays: [
        ...draft.overlays,
        {
          id,
          text,
          kind,
          x: 0.5,
          y:
            kind === "text"
              ? textOnly && !draft.overlays.length
                ? 0.5
                : 0.4
              : 0.68 - (draft.overlays.length % 3) * 0.12,
          color: kind === "text" ? STORY_BACKGROUNDS[draft.backgroundIndex].foreground : "#FFFFFF",
          style: kind === "text" ? "bold" : "label",
          size: kind === "text" ? (textOnly ? 34 : 28) : 24,
        },
      ],
    }));
    setSelectedId(id);
    setError(undefined);
    haptic();
    return id;
  };

  const openTextEditor = (id?: string) => {
    const targetId = id ?? addLayer("", "text");
    if (!targetId) return;
    setSelectedId(targetId);
    setEditingTextId(targetId);
  };

  const closeTextEditor = () => {
    Keyboard.dismiss();
    const id = editingTextId;
    setEditingTextId(undefined);
    if (!id) return;
    const layer = current?.overlays.find((item) => item.id === id);
    if (layer && !layer.text.trim()) {
      const remaining = current.overlays.filter((item) => item.id !== id);
      if (!hasMedia(current) && !remaining.length) {
        removeItem(index);
        return;
      }
      removeLayer(id);
    }
  };

  const removeItem = (at: number) => {
    const remaining = drafts.filter((_, i) => i !== at);
    setDrafts(remaining);
    setIndex(Math.max(0, Math.min(at, remaining.length - 1)));
    setSelectedId(undefined);
    setEditingTextId(undefined);
    setError(undefined);
  };

  const selectItem = (at: number) => {
    if (at === index) return;
    Keyboard.dismiss();
    setIndex(at);
    setSelectedId(undefined);
    setEditingTextId(undefined);
    setError(undefined);
    haptic();
  };

  const cycleTextBackground = () => {
    if (!current) return;
    const next = (current.backgroundIndex + 1) % STORY_BACKGROUNDS.length;
    const previousForeground = STORY_BACKGROUNDS[current.backgroundIndex].foreground;
    updateCurrent((draft) => ({
      backgroundIndex: next,
      overlays: draft.overlays.map((layer) =>
        layer.kind === "text" && layer.color === previousForeground
          ? { ...layer, color: STORY_BACKGROUNDS[next].foreground }
          : layer,
      ),
    }));
    haptic();
  };

  const startTextStory = () => {
    const id = newId("layer");
    setDrafts([
      {
        key: newId("item"),
        backgroundIndex: 0,
        fit: "cover",
        caption: "",
        overlays: [
          {
            id,
            text: "",
            kind: "text",
            x: 0.5,
            y: 0.48,
            color: STORY_BACKGROUNDS[0].foreground,
            style: "bold",
            font: "modern",
            highlight: "none",
            size: 34,
            align: "center",
          },
        ],
      },
    ]);
    setIndex(0);
    setSelectedId(id);
    setEditingTextId(id);
    setError(undefined);
    haptic();
  };

  const chooseMedia = async (camera = false) => {
    if (picking || publishing) return;
    const room = MAX_ITEMS - drafts.length;
    if (room <= 0) {
      setError(`You can share up to ${MAX_ITEMS} stories at once.`);
      return;
    }
    setPicking(true);
    setError(undefined);
    Keyboard.dismiss();
    try {
      if (camera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setError("Allow camera access in your phone settings, or choose from your gallery.");
          return;
        }
      }
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ["images", "videos"],
        quality: 0.88,
        allowsEditing: false,
        allowsMultipleSelection: !camera && room > 1,
        selectionLimit: room,
        orderedSelection: true,
        videoMaxDuration: 60,
        preferredAssetRepresentationMode:
          ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      };
      const result = camera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled || !result.assets.length) return;
      const pickedAssets = result.assets.slice(0, room);
      const additions: Draft[] = pickedAssets.map((asset) => ({
        key: newId("item"),
        image: asset.type === "video" ? undefined : { uri: asset.uri },
        videoUri: asset.type === "video" ? asset.uri : undefined,
        mediaFileName: asset.fileName ?? undefined,
        mediaMimeType: asset.mimeType ?? undefined,
        backgroundIndex: 0,
        fit: "cover",
        overlays: [],
        caption: "",
      }));
      const kept = drafts.filter((draft) => !isEmpty(draft));
      setDrafts([...kept, ...additions]);
      setIndex(kept.length);
      setSelectedId(undefined);
      setEditingTextId(undefined);
      haptic();
    } catch {
      setError(
        camera
          ? "We couldn't open the camera. Try your gallery instead."
          : "We couldn't open your photos. Check photo permissions and try again.",
      );
    } finally {
      setPicking(false);
    }
  };

  const captureFromLiveCamera = async () => {
    if (capturing || picking || publishing) return;
    if (Platform.OS === "web" || !cameraPermission?.granted || !cameraRef.current) {
      await chooseMedia(true);
      return;
    }
    setCapturing(true);
    setError(undefined);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.88 });
      if (!photo?.uri) return;
      const nextDraft: Draft = {
        key: newId("item"),
        image: { uri: photo.uri },
        mediaFileName: `story-${Date.now()}.jpg`,
        mediaMimeType: "image/jpeg",
        backgroundIndex: 0,
        fit: "cover",
        overlays: [],
        caption: "",
      };
      const kept = drafts.filter((draft) => !isEmpty(draft));
      setDrafts([...kept, nextDraft]);
      setIndex(kept.length);
      setSelectedId(undefined);
      setEditingTextId(undefined);
      haptic();
    } catch {
      await chooseMedia(true);
    } finally {
      setCapturing(false);
    }
  };

  const share = async () => {
    if (!canPublish || publishLock.current) return;
    if (!user) {
      setError("Sign in to publish your story.");
      return;
    }
    const ready = drafts.filter((draft) => !isEmpty(draft));
    publishLock.current = true;
    setPublishing(true);
    setError(undefined);
    setSelectedId(undefined);
    Keyboard.dismiss();
    let publishedCount = 0;
    try {
      const inputs: StatusCreateInput[] = [];
      for (const draft of ready) {
        const overlays = draft.overlays.filter((layer) => layer.text.trim());
        const mediaType: StatusMediaType = draft.videoUri ? "video" : draft.image ? "image" : "text";
        const layeredText = overlays.map((layer) => layer.text.trim()).join("\n");
        inputs.push({
          organisationId: user.organisation?.id,
          mediaType,
          media: await resolveDraftMedia(draft, mediaType),
          caption: (draft.caption.trim() || layeredText).slice(0, 1000) || undefined,
          background: STORY_BACKGROUNDS[draft.backgroundIndex].color,
          fit: draft.fit,
          overlays,
        });
      }
      for (const input of inputs) {
        let story: PublishedStory;
        try {
          story = await publishStatus(input);
        } catch (publishErr) {
          // Real uploads must reach the backend so other people can see them.
          if (!user.isDemo) throw publishErr;
          console.warn("API publishStatus failed, fallback to local story storage:", publishErr);
          const localDraft: StoryDraft = {
            mediaType: input.mediaType,
            mediaUrl: input.media?.uri,
            durationMs: 5000,
            eventId: input.eventId,
            organisationId: user.organisation?.id,
            organizerName: user.organisation?.name || user.username || "You",
            organizerAvatar: user.organisation?.logoUrl || user.avatarUrl || "",
            background: input.background || "#101827",
            fit: input.fit ?? "cover",
            overlays: input.overlays ?? [],
            caption: input.caption,
            source: "local",
          };
          const publishedLocals = await publishLocalStories(user.id, [localDraft]);
          story = publishedLocals[0];
        }
        const organisation = user.organisation;
        addPublishedStory(
          organisation && !story.organisationId
            ? {
                ...story,
                organisationId: organisation.id,
                organizerName: organisation.name,
                organizerAvatar: organisation.logoUrl ?? "",
              }
            : story,
        );
        publishedCount += 1;
      }
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      router.replace("/(tabs)");
    } catch (problem) {
      const message = describeStatusError(
        problem,
        "Your story could not be published. Your design is still here — please try again.",
      );
      if (publishedCount > 0) {
        const sent = new Set(ready.slice(0, publishedCount).map((draft) => draft.key));
        setDrafts((list) => list.filter((draft) => !sent.has(draft.key)));
        setIndex(0);
        setError(`${publishedCount} of ${ready.length} stories published. ${message}`);
      } else {
        setError(message);
      }
    } finally {
      publishLock.current = false;
      setPublishing(false);
    }
  };

  const requestClose = () => {
    if (publishing) return;
    Keyboard.dismiss();
    if (drafts.some((draft) => !isEmpty(draft) || draft.caption.trim())) {
      setConfirmDiscard(true);
      return;
    }
    if (editing) {
      setDrafts([]);
      setIndex(0);
      setError(undefined);
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace("/business/dashboard" as never);
  };

  useEffect(() => {
    if (!editingTextId) return;
    const frame = requestAnimationFrame(() => textInputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [editingTextId]);

  const backRef = useRef<() => boolean>(() => false);
  backRef.current = () => {
    if (publishing) return true;
    if (confirmDiscard) {
      setConfirmDiscard(false);
      return true;
    }
    if (editingTextId) {
      closeTextEditor();
      return true;
    }
    if (stickersOpen) {
      setStickersOpen(false);
      return true;
    }
    if (selectedId) {
      setSelectedId(undefined);
      return true;
    }
    if (editing) {
      requestClose();
      return true;
    }
    return false;
  };
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => backRef.current());
    return () => subscription.remove();
  }, []);

  const discardDialog = confirmDiscard ? (
    <View style={styles.dialogBackdrop}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={() => setConfirmDiscard(false)}
        accessibilityLabel="Keep editing"
      />
      <View style={[styles.dialogSheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
        <View style={styles.sheetHandle} />
        <Text style={styles.dialogTitle}>Discard story?</Text>
        <Text style={styles.dialogText}>Your edits won’t be saved.</Text>
        <View style={styles.dialogActionsCol}>
          <Pressable
            onPress={() => {
              setConfirmDiscard(false);
              setDrafts([]);
              setIndex(0);
              setSelectedId(undefined);
              setError(undefined);
            }}
            accessibilityRole="button"
            style={({ pressed }) => [styles.dialogDestructiveBtn, pressed && { opacity: 0.85 }]}
          >
            <Text style={styles.dialogDestructiveText}>Discard</Text>
          </Pressable>
          <Pressable
            onPress={() => setConfirmDiscard(false)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.dialogCancelBtn, pressed && { opacity: 0.8 }]}
          >
            <Text style={styles.dialogCancelText}>Keep editing</Text>
          </Pressable>
        </View>
      </View>
    </View>
  ) : null;

  const storyCropperModal = (
    <CoverImageCropper
      visible={Boolean(cropTarget)}
      imageUri={cropTarget?.source.uri ?? null}
      imageWidth={cropTarget?.source.width ?? 0}
      imageHeight={cropTarget?.source.height ?? 0}
      aspect={[9, 16]}
      title="Crop status photo"
      filePrefix="story-crop"
      onCancel={() => setCropTarget(null)}
      onConfirm={(cropped) => {
        const target = cropTarget;
        setCropTarget(null);
        if (!target) return;
        if (target.mode === "add") {
          const nextDraft: Draft = {
            key: newId("item"),
            image: { uri: cropped.uri },
            mediaFileName: target.fileName ?? cropped.fileName ?? `story-${Date.now()}.jpg`,
            mediaMimeType: cropped.mimeType || "image/jpeg",
            backgroundIndex: 0,
            fit: "cover",
            overlays: [],
            caption: "",
          };
          const kept = drafts.filter((draft) => !isEmpty(draft));
          setDrafts([...kept, nextDraft]);
          setIndex(kept.length);
          setSelectedId(undefined);
          setEditingTextId(undefined);
        } else {
          setDrafts((list) =>
            list.map((draft, i) =>
              i === target.draftIndex
                ? {
                    ...draft,
                    image: { uri: cropped.uri },
                    mediaMimeType: cropped.mimeType || "image/jpeg",
                    fit: "cover",
                  }
                : draft,
            ),
          );
        }
        haptic();
      }}
    />
  );

  /* ========================================================================= */
  /* PHASE 1: INSTAGRAM FULL-SCREEN LIVE CAMERA                                */
  /* ========================================================================= */
  if (!editing || !current) {
    const showLiveCamera = Platform.OS !== "web" && Boolean(cameraPermission?.granted);

    return (
      <View style={[styles.root, { backgroundColor: "#000000" }]}>
        {/* Full-screen live camera viewfinder */}
        {showLiveCamera ? (
          <CameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing={facing}
            flash={flashOn ? "on" : "off"}
          />
        ) : (
          <LinearGradient
            colors={["#16161C", "#09090D", "#000000"]}
            style={styles.cameraFallback}
          >
            {Platform.OS !== "web" ? (
              <Pressable
                onPress={() => void requestCameraPermission()}
                style={styles.cameraPermissionBtn}
                accessibilityRole="button"
              >
                <Ionicons name="camera-outline" size={20} color="#141108" />
                <Text style={styles.cameraPermissionText}>Allow camera</Text>
              </Pressable>
            ) : null}
          </LinearGradient>
        )}

        {/* Soft top & bottom gradient scrims over live camera */}
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0,0,0,0.58)", "rgba(0,0,0,0)"]}
          style={[styles.scrimTop, { height: insets.top + 88 }]}
        />
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.72)"]}
          style={[styles.scrimBottom, { height: Math.max(insets.bottom, 16) + 172 }]}
        />

        {/* Floating Top Controls (Close | Flash) */}
        <View style={[styles.studioTopBar, { paddingTop: insets.top + 10 }]}>
          <Pressable
            onPress={requestClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close story camera"
            style={styles.studioIconBtn}
          >
            <Ionicons name="close" size={26} color="#FFFFFF" />
          </Pressable>

          <Pressable
            onPress={() => {
              setFlashOn((prev) => !prev);
              haptic();
            }}
            style={styles.studioIconBtn}
            accessibilityRole="button"
            accessibilityLabel={flashOn ? "Turn flash off" : "Turn flash on"}
          >
            <Ionicons
              name={flashOn ? "flash" : "flash-off-outline"}
              size={22}
              color={flashOn ? "#F5B82E" : "#FFFFFF"}
            />
          </Pressable>
        </View>

        {/* Floating Left Creation Tool (Aa Create text story) */}
        <View style={styles.studioLeftToolbar}>
          <Pressable
            onPress={startTextStory}
            style={styles.studioSideTool}
            accessibilityRole="button"
            accessibilityLabel="Create text story"
          >
            <View style={styles.studioSideToolCircle}>
              <Text style={styles.studioAaText}>Aa</Text>
            </View>
            <Text style={styles.studioSideToolLabel}>Create</Text>
          </Pressable>
        </View>

        {/* Bottom Floating Shutter Dock + Mode Ribbon */}
        <View style={[styles.studioBottomOverlay, { paddingBottom: Math.max(insets.bottom, 14) + 8 }]}>
          {error ? (
            <Text accessibilityLiveRegion="polite" style={styles.studioErrorText}>
              {error}
            </Text>
          ) : null}

          <View style={styles.studioBottomDock}>
            {/* Gallery Picker Tile (Left) */}
            <Pressable
              onPress={() => void chooseMedia(false)}
              disabled={picking}
              accessibilityRole="button"
              accessibilityLabel="Pick from gallery"
              style={({ pressed }) => [styles.galleryTile, pressed && { opacity: 0.72 }]}
            >
              <View style={styles.galleryTileInner}>
                <Ionicons name="images-outline" size={22} color="#FFFFFF" />
              </View>
            </Pressable>

            {/* Central Instagram Shutter Button */}
            <Pressable
              onPress={() => void captureFromLiveCamera()}
              disabled={picking || capturing}
              accessibilityRole="button"
              accessibilityLabel="Take photo"
              style={({ pressed }) => [styles.igShutterOuter, pressed && { transform: [{ scale: 0.94 }] }]}
            >
              <View style={styles.igShutterInner}>
                {picking || capturing ? (
                  <ActivityIndicator color="#141108" size="small" />
                ) : null}
              </View>
            </Pressable>

            {/* Flip Camera (Right) */}
            <Pressable
              onPress={() => {
                setFacing((prev) => (prev === "back" ? "front" : "back"));
                haptic();
              }}
              accessibilityRole="button"
              accessibilityLabel="Flip camera"
              style={({ pressed }) => [styles.flipCircleBtn, pressed && { opacity: 0.72 }]}
            >
              <Ionicons name="camera-reverse-outline" size={24} color="#FFFFFF" />
            </Pressable>
          </View>

          <View style={styles.modeRibbon}>
            {(["TYPE", "STORY"] as const).map((mode) => (
              <Pressable
                key={mode}
                onPress={() => {
                  setActiveStudioMode(mode);
                  if (mode === "TYPE") startTextStory();
                }}
                style={styles.modeItem}
              >
                <Text
                  style={[
                    styles.modeItemText,
                    activeStudioMode === mode && styles.modeItemTextActive,
                  ]}
                >
                  {mode}
                </Text>
                {activeStudioMode === mode ? <View style={styles.modeActiveDot} /> : null}
              </Pressable>
            ))}
          </View>
        </View>

        {discardDialog}
        {storyCropperModal}
      </View>
    );
  }

  /* ========================================================================= */
  /* PHASE 2: INSTAGRAM STORY EDITOR STUDIO (CANVAS & OVERLAYS)                */
  /* ========================================================================= */
  const mediaItem = hasMedia(current);
  const currentImageUri =
    current.image &&
    typeof current.image === "object" &&
    "uri" in current.image &&
    typeof current.image.uri === "string"
      ? current.image.uri
      : undefined;
  const backgroundVisible = !mediaItem || current.fit === "contain";

  return (
    <View style={[styles.root, { backgroundColor: "#000000" }]}>
      {/* True Instagram Story Editor: large rounded-bottom full-width canvas above pure black share dock */}
      <View style={[styles.igEditorFrame, { paddingTop: Platform.OS === "web" ? 0 : insets.top }]}>
        <View style={isWideDesktop ? { width: desktopCanvasWidth, flex: 1, borderRadius: 20, overflow: "hidden" } : styles.igCanvasCard}>
          <StoryCanvas
            image={current.image}
            background={background.color}
            fit={current.fit}
            fullScreen
            interactiveMedia={!editingTextId && !publishing && mediaItem}
            mediaTransformResetKey={mediaResetCount + index * 100}
            hiddenLayerId={editingTextId}
            overlays={current.overlays}
            editable={!editingTextId && !publishing}
            selectedId={selectedId}
            media={
              current.videoUri ? (
                <StoryVideo
                  key={current.videoUri}
                  uri={current.videoUri}
                  paused={publishing || Boolean(editingTextId)}
                  fit={current.fit}
                />
              ) : undefined
            }
            onSelect={(id) => {
              Keyboard.dismiss();
              setSelectedId(id);
            }}
            onTapLayer={(id) => {
              const layer = current.overlays.find((item) => item.id === id);
              if (layer?.kind === "text") openTextEditor(id);
            }}
            onTapCanvas={() => {
              if (selectedId) {
                setSelectedId(undefined);
                return;
              }
              if (!editingTextId && !publishing) {
                openTextEditor();
              }
            }}
            onMove={(id, x, y) => updateLayer(id, { x, y })}
            onDragChange={handleDragChange}
          />

          {/* Soft top gradient for crisp floating Instagram tools */}
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(0,0,0,0.48)", "rgba(0,0,0,0)"]}
            style={[styles.scrimTop, { height: 78 }]}
          />

          {/* Instagram Top Floating Action Toolbar */}
          {!editingLayer ? (
            <View style={styles.igCanvasTopBar}>
              <RoundIcon
                icon="chevron-back"
                label={drafts.length > 1 ? "Discard stories" : "Discard story"}
                onPress={requestClose}
                disabled={publishing}
              />

              <View style={styles.topTools}>
                {selected ? (
                  <RoundIcon
                    icon="trash-outline"
                    label="Remove selected layer"
                    color="#FF3B30"
                    onPress={() => removeLayer(selected.id)}
                    disabled={publishing}
                  />
                ) : null}

                {/* Authentic Instagram Aa Text Tool */}
                <Pressable
                  onPress={() => openTextEditor()}
                  disabled={publishing}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Add text"
                  style={({ pressed }) => [
                    styles.igToolCircle,
                    { opacity: publishing ? 0.35 : pressed ? 0.72 : 1 },
                  ]}
                >
                  <Text style={styles.igAaIconText}>Aa</Text>
                </Pressable>

                {/* Stickers Icon */}
                <RoundIcon
                  icon="happy-outline"
                  label="Add sticker"
                  onPress={() => {
                    Keyboard.dismiss();
                    setStickersOpen(true);
                  }}
                  disabled={publishing}
                />

                {/* Fit / Fill toggle (resets pinch/zoom cleanly too) or Background Color for text stories */}
                {mediaItem ? (
                  <RoundIcon
                    icon={current.fit === "cover" ? "contract-outline" : "expand-outline"}
                    label={current.fit === "cover" ? "Fit photo" : "Fill screen"}
                    onPress={() => {
                      updateCurrent({ fit: current.fit === "cover" ? "contain" : "cover" });
                      setMediaResetCount((n) => n + 1);
                      haptic();
                    }}
                    disabled={publishing}
                  />
                ) : (
                  <Pressable
                    onPress={cycleTextBackground}
                    disabled={publishing}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={`Background: ${background.name}. Tap to switch`}
                    style={({ pressed }) => [
                      styles.igGradientOrbBtn,
                      { opacity: publishing ? 0.35 : pressed ? 0.72 : 1 },
                    ]}
                  >
                    <LinearGradient
                      colors={background.gradient}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={styles.igGradientOrbFill}
                    />
                  </Pressable>
                )}
              </View>
            </View>
          ) : null}

          {/* Instagram Drag-to-Delete Trash Bin (cleanly inside canvas, never under bottom bar) */}
          {draggingLayer ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.igTrashBin,
                {
                  transform: [{ scale: trashScale }],
                  backgroundColor: dragOverTrash ? "#FF3B30" : "rgba(18, 18, 22, 0.88)",
                  borderColor: dragOverTrash ? "#FF453A" : "rgba(255, 255, 255, 0.32)",
                },
              ]}
            >
              <Ionicons name="trash" size={22} color="#FFFFFF" />
            </Animated.View>
          ) : null}
        </View>

        {/* Clean Pure-Black Instagram Bottom Share Dock (below canvas, never covers photo) */}
        <View style={[styles.igBottomDock, { paddingBottom: Math.max(12, insets.bottom + 6) }]}>
          {error ? (
            <Text accessibilityLiveRegion="polite" style={styles.editorError}>
              {error}
            </Text>
          ) : null}

          {drafts.length > 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.thumbRow}
              keyboardShouldPersistTaps="handled"
            >
              {drafts.map((draft, i) => {
                const active = i === index;
                return (
                  <Pressable
                    key={draft.key}
                    onPress={() => selectItem(i)}
                    disabled={publishing}
                    accessibilityRole={Platform.OS === "web" ? undefined : "button"}
                    accessibilityLabel={`Story ${i + 1} of ${drafts.length}`}
                    accessibilityState={{ selected: active }}
                    style={[
                      styles.thumb,
                      {
                        borderColor: active ? "#F5B82E" : "rgba(255,255,255,0.28)",
                        backgroundColor: STORY_BACKGROUNDS[draft.backgroundIndex].color,
                      },
                    ]}
                  >
                    {draft.image ? (
                      <Image source={draft.image} style={styles.thumbImage} resizeMode="cover" />
                    ) : (
                      <Text style={styles.thumbText} numberOfLines={2}>
                        {draft.overlays.find((l) => l.kind === "text")?.text || "Text"}
                      </Text>
                    )}
                    <Pressable
                      onPress={() => removeItem(i)}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove story ${i + 1}`}
                      style={styles.thumbRemove}
                    >
                      <Ionicons name="close" size={12} color="#FFFFFF" />
                    </Pressable>
                  </Pressable>
                );
              })}

              {drafts.length < MAX_ITEMS ? (
                <Pressable
                  onPress={() => void chooseMedia(false)}
                  disabled={picking || publishing}
                  accessibilityRole="button"
                  accessibilityLabel="Add another photo or video"
                  style={[styles.thumb, styles.thumbAdd]}
                >
                  <Ionicons name="add" size={20} color="#FFFFFF" />
                </Pressable>
              ) : null}
            </ScrollView>
          ) : null}

          <View style={styles.igShareBarRow}>
            <Pressable
              onPress={() => void share()}
              disabled={!canPublish}
              accessibilityRole="button"
              accessibilityLabel="Share to your story"
              style={({ pressed }) => [
                styles.igYourStoryPill,
                (!canPublish || publishing) && { opacity: 0.5 },
                pressed && { opacity: 0.82 },
              ]}
            >
              <StoryAvatar
                name={user?.organisation?.name ?? user?.username ?? "You"}
                uri={user?.organisation?.logoUrl ?? user?.avatarUrl}
                size={30}
                add={false}
              />
              <Text style={styles.igStoryPillTitle} numberOfLines={1}>Your story</Text>
            </Pressable>

            {drafts.length < MAX_ITEMS ? (
              <Pressable
                onPress={() => void chooseMedia(false)}
                disabled={picking || publishing}
                accessibilityRole="button"
                accessibilityLabel="Add another photo or video"
                style={({ pressed }) => [styles.addMoreCircle, pressed && { opacity: 0.78 }]}
              >
                <Ionicons name="images-outline" size={20} color="#FFFFFF" />
              </Pressable>
            ) : null}

            <Pressable
              onPress={() => void share()}
              disabled={!canPublish}
              accessibilityRole="button"
              accessibilityLabel={drafts.length > 1 ? `Publish ${drafts.length} stories` : "Publish story"}
              accessibilityState={{ disabled: !canPublish, busy: publishing }}
              style={({ pressed }) => [
                styles.igSendCircle,
                (!canPublish || publishing) && { opacity: 0.5 },
                pressed && { transform: [{ scale: 0.94 }] },
              ]}
            >
              {publishing ? (
                <ActivityIndicator color="#141108" size="small" />
              ) : (
                <Ionicons name="arrow-forward" size={22} color="#141108" />
              )}
              {drafts.length > 1 && !publishing ? (
                <View style={styles.sendBadge}>
                  <Text style={styles.sendBadgeText}>{drafts.length}</Text>
                </View>
              ) : null}
            </Pressable>
          </View>
        </View>
      </View>

      {/* Authentic Instagram Fullscreen Story Text Studio */}
      {editingLayer ? (() => {
        const activeFont = resolveStoryFont(editingLayer);
        const activeHighlight = resolveStoryHighlight(editingLayer);
        const liveTextStyle = getStoryTextVisuals(editingLayer);
        const sliderPct = Math.max(0, Math.min(100, ((editingLayer.size - 16) / 38) * 100));
        const isLightBg = !mediaItem && background.foreground === "#08111F";

        return (
          <View
            style={[
              styles.igTextEditorBackdrop,
              !mediaItem && { backgroundColor: "transparent" },
            ]}
          >
            {/* Top Bar: Alignment | [A] Highlight | (Gradient Orb for text stories) | Done */}
            <View style={[styles.igTextEditorTopBar, { paddingTop: insets.top + 10 }]}>
              <View style={styles.igEditorTopLeft}>
                <Pressable
                  onPress={() => {
                    const cur = editingLayer.align || "center";
                    const next = cur === "center" ? "left" : cur === "left" ? "right" : "center";
                    updateLayer(editingLayer.id, { align: next });
                    haptic();
                  }}
                  style={styles.igTopIconBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Toggle alignment"
                >
                  <Ionicons
                    name={
                      editingLayer.align === "left"
                        ? "menu-outline"
                        : editingLayer.align === "right"
                        ? "reorder-four-outline"
                        : "reorder-three-outline"
                    }
                    size={22}
                    color="#FFFFFF"
                  />
                </Pressable>

                {/* Highlight Box Toggle [A]: None -> Solid -> Soft */}
                <Pressable
                  onPress={() => {
                    const nextHighlight =
                      HIGHLIGHT_CYCLE[(HIGHLIGHT_CYCLE.indexOf(activeHighlight) + 1) % HIGHLIGHT_CYCLE.length];
                    updateLayer(editingLayer.id, {
                      highlight: nextHighlight,
                      style: nextHighlight === "solid" ? "label" : activeFont === "classic" ? "classic" : "bold",
                    });
                    haptic();
                  }}
                  style={[
                    styles.igTopIconBtn,
                    activeHighlight === "solid" && styles.igHighlightBtnActive,
                    activeHighlight === "soft" && styles.igHighlightBtnSoft,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Cycle text highlight style"
                >
                  <View
                    style={[
                      styles.igHighlightBadge,
                      activeHighlight === "solid" && styles.igHighlightBadgeActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.igHighlightBadgeLetter,
                        activeHighlight === "solid" && { color: "#FFFFFF" },
                      ]}
                    >
                      A
                    </Text>
                  </View>
                </Pressable>

                {/* Live Instagram Gradient Swatch Orb (for text-only stories) */}
                {!mediaItem ? (
                  <Pressable
                    onPress={cycleTextBackground}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={`Background: ${background.name}. Tap to change`}
                    style={({ pressed }) => [
                      styles.igGradientOrbBtn,
                      pressed && { transform: [{ scale: 0.92 }] },
                    ]}
                  >
                    <LinearGradient
                      colors={background.gradient}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={styles.igGradientOrbFill}
                    />
                  </Pressable>
                ) : null}
              </View>

              {/* Clean Instagram-style Done button */}
              <Pressable onPress={closeTextEditor} accessibilityRole="button" hitSlop={10} style={styles.igDoneTextBtn}>
                <Text style={[styles.igDoneTextLabel, isLightBg && { color: "#08111F" }]}>Done</Text>
              </Pressable>
            </View>

            {/* Draggable Instagram Left Vertical Font-Size Slider */}
            <View
              {...fontSliderResponder.panHandlers}
              style={[styles.igSliderTouchArea, { top: insets.top + 92 }]}
              accessibilityLabel="Drag vertically to resize text"
            >
              <View style={[styles.igSliderTrack, isLightBg && { backgroundColor: "rgba(8, 17, 31, 0.2)" }]}>
                <View style={[styles.igSliderFill, isLightBg && { backgroundColor: "#08111F" }, { height: `${sliderPct}%` }]} />
                <View style={[styles.igSliderThumb, isLightBg && { backgroundColor: "#08111F" }, { bottom: `${sliderPct}%` }]} />
              </View>
            </View>

            {/* Center Stage: Live Instagram Typography (tap outside to finish) */}
            <Pressable
              style={styles.igCenterTypingStage}
              onPress={closeTextEditor}
              accessible={false}
            >
              <TextInput
                ref={textInputRef}
                value={editingLayer.text}
                onChangeText={(text) => updateLayer(editingLayer.id, { text })}
                placeholder="Tap to type"
                placeholderTextColor={isLightBg ? "rgba(8,17,31,0.34)" : "rgba(255,255,255,0.48)"}
                selectionColor="#F5B82E"
                multiline
                maxLength={250}
                textAlign={editingLayer.align || "center"}
                accessibilityLabel="Story text"
                blurOnSubmit={false}
                onKeyPress={(e) => {
                  if (Platform.OS === "web" && (e.nativeEvent as any)?.key === "Escape") {
                    closeTextEditor();
                  }
                }}
                style={[styles.igCenterTypingInput, liveTextStyle]}
              />
            </Pressable>

            {/* Bottom Dock (Right Above Keyboard): Instagram Color Swatches + 5 Font Styles */}
            <View
              style={[
                styles.igTypingBottomDock,
                {
                  paddingBottom:
                    keyboardHeight > 0
                      ? (Platform.OS === "ios" ? keyboardHeight + 10 : 12)
                      : Math.max(insets.bottom, 14) + 12,
                },
              ]}
            >
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.igColorPaletteRow}
                keyboardShouldPersistTaps="always"
              >
                {TEXT_COLORS.map((color) => {
                  const isSelected = editingLayer.color.toUpperCase() === color.toUpperCase();
                  return (
                    <Pressable
                      key={color}
                      onPress={() => {
                        updateLayer(editingLayer.id, { color });
                        haptic();
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Text colour ${color}`}
                      style={[
                        styles.igColorDotWrap,
                        isSelected && styles.igColorDotWrapSelected,
                      ]}
                    >
                      <View
                        style={[
                          styles.igColorDotCircle,
                          {
                            backgroundColor: color,
                            borderColor: "#FFFFFF",
                            borderWidth: 1.5,
                          },
                        ]}
                      />
                    </Pressable>
                  );
                })}
              </ScrollView>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.igFontStyleRow}
                keyboardShouldPersistTaps="always"
              >
                {STORY_FONTS.map((f) => {
                  const isActive = activeFont === f.id;
                  return (
                    <Pressable
                      key={f.id}
                      onPress={() => {
                        updateLayer(editingLayer.id, {
                          font: f.id,
                          style:
                            activeHighlight === "solid"
                              ? "label"
                              : f.id === "classic"
                              ? "classic"
                              : "bold",
                        });
                        haptic();
                      }}
                      style={[
                        styles.igFontStylePill,
                        isActive && styles.igFontStylePillActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.igFontStylePillText,
                          f.id === "classic" && { fontFamily: Platform.OS === "ios" ? "Georgia" : "serif" },
                          f.id === "typewriter" && { fontFamily: Platform.OS === "ios" ? "Courier" : "monospace" },
                          f.id === "neon" && { fontStyle: "italic" },
                          f.id === "strong" && { fontFamily: "Inter_800ExtraBold", textTransform: "uppercase" },
                          isActive && styles.igFontStylePillTextActive,
                        ]}
                      >
                        {f.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        );
      })() : null}

      {/* Instagram Sticker Sheet */}
      <Modal
        visible={stickersOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setStickersOpen(false)}
      >
        <Pressable
          style={styles.sheetBackdrop}
          onPress={() => setStickersOpen(false)}
          accessibilityLabel="Close stickers"
        />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}>
          <View style={styles.sheetHandle} />
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Stickers & Badges</Text>
            <Text style={styles.sheetCount}>
              {current.overlays.length}/{MAX_LAYERS}
            </Text>
          </View>

          {/* Sticker Category Tabs */}
          <View style={styles.stickerFilterRow}>
            {(["ALL", "INTERACTIVE", "VIBES", "EMOJIS"] as const).map((tab) => (
              <Pressable
                key={tab}
                onPress={() => {
                  setActiveStickerTab(tab);
                  haptic();
                }}
                style={[
                  styles.stickerFilterPill,
                  activeStickerTab === tab && styles.stickerFilterPillActive,
                ]}
              >
                <Text
                  style={[
                    styles.stickerFilterPillText,
                    activeStickerTab === tab && styles.stickerFilterPillTextActive,
                  ]}
                >
                  {tab}
                </Text>
              </Pressable>
            ))}
          </View>

          <ScrollView style={styles.stickerScroll} contentContainerStyle={styles.stickerGrid} showsVerticalScrollIndicator={false}>
            {STICKER_ITEMS.filter((item) => {
              if (activeStickerTab === "ALL") return true;
              if (activeStickerTab === "INTERACTIVE") return item.type === "interactive";
              if (activeStickerTab === "VIBES") return item.type === "vibes";
              if (activeStickerTab === "EMOJIS") return item.type === "emojis";
              return true;
            }).map((item) => (
              <Pressable
                key={item.label}
                disabled={current.overlays.length >= MAX_LAYERS}
                onPress={() => {
                  if (addLayer(item.label, "sticker")) setStickersOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Add ${item.label} sticker`}
                style={({ pressed }) => [
                  styles.sticker,
                  item.type === "interactive" && styles.stickerInteractive,
                  {
                    opacity: current.overlays.length >= MAX_LAYERS ? 0.4 : pressed ? 0.7 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.stickerText,
                    item.label.length <= 4 && !/[a-zA-Z0-9]/.test(item.label) && styles.stickerEmoji,
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          {current.overlays.length >= MAX_LAYERS ? (
            <Text style={styles.sheetNote}>Remove a text or sticker to add another.</Text>
          ) : null}
        </View>
      </Modal>

      {discardDialog}
      {storyCropperModal}
    </View>
  );
}

function createStyles(INK: Ink) {
  return StyleSheet.create({
    root: { flex: 1 },

    // Instagram Studio Camera Viewport
    cameraFallback: {
      ...StyleSheet.absoluteFill,
      alignItems: "center",
      justifyContent: "center",
    },
    cameraPermissionBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 20,
      height: 44,
      borderRadius: 999,
      backgroundColor: "#F5B82E",
    },
    cameraPermissionText: {
      color: "#141108",
      fontSize: 14.5,
      fontFamily: "Inter_700Bold",
    },
    scrimTop: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
    },
    scrimBottom: {
      position: "absolute",
      bottom: 0,
      left: 0,
      right: 0,
    },
    studioTopBar: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
      paddingBottom: 8,
      zIndex: 10,
    },
    studioIconBtn: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: "rgba(0,0,0,0.42)",
      alignItems: "center",
      justifyContent: "center",
    },
    studioBottomOverlay: {
      position: "absolute",
      bottom: 0,
      left: 0,
      right: 0,
      gap: 14,
      zIndex: 10,
    },
    flipCircleBtn: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: "rgba(0,0,0,0.46)",
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.22)",
      alignItems: "center",
      justifyContent: "center",
    },

    // Left Creation Sidebar Toolbar
    studioLeftToolbar: {
      position: "absolute",
      left: 14,
      top: "24%",
      gap: 18,
    },
    studioSideTool: {
      alignItems: "center",
      gap: 4,
    },
    studioSideToolCircle: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: "rgba(0,0,0,0.55)",
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.2)",
      alignItems: "center",
      justifyContent: "center",
    },
    studioAaText: {
      color: "#FFFFFF",
      fontSize: 18,
      fontFamily: "Inter_800ExtraBold",
    },
    studioSideToolLabel: {
      color: "#FFFFFF",
      fontSize: 10,
      fontFamily: "Inter_600SemiBold",
    },

    studioErrorText: {
      color: "#FF3B30",
      fontSize: 13,
      textAlign: "center",
      marginHorizontal: 16,
      marginBottom: 6,
      fontFamily: "Inter_500Medium",
    },

    // Bottom Shutter Controls Dock
    studioBottomDock: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-around",
      paddingHorizontal: 24,
      paddingTop: 10,
    },
    galleryTile: {
      alignItems: "center",
      gap: 5,
    },
    galleryTileInner: {
      width: 48,
      height: 48,
      borderRadius: 14,
      backgroundColor: "rgba(255,255,255,0.14)",
      borderWidth: 1.5,
      borderColor: "rgba(255,255,255,0.3)",
      alignItems: "center",
      justifyContent: "center",
    },
    dockSubLabel: {
      color: "rgba(255,255,255,0.7)",
      fontSize: 11,
      fontFamily: "Inter_500Medium",
    },
    igShutterOuter: {
      width: 82,
      height: 82,
      borderRadius: 41,
      borderWidth: 4.5,
      borderColor: "#FFFFFF",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "transparent",
    },
    igShutterInner: {
      width: 66,
      height: 66,
      borderRadius: 33,
      backgroundColor: "#FFFFFF",
      alignItems: "center",
      justifyContent: "center",
    },
    igShutterDot: {
      width: 58,
      height: 58,
      borderRadius: 29,
      backgroundColor: "#F5B82E",
    },
    flipBtn: {
      alignItems: "center",
      gap: 5,
    },

    // Mode Selector Ribbon
    modeRibbon: {
      flexDirection: "row",
      justifyContent: "center",
      alignItems: "center",
      gap: 24,
      paddingBottom: 8,
    },
    modeItem: {
      alignItems: "center",
      paddingVertical: 4,
    },
    modeItemText: {
      color: "rgba(255,255,255,0.45)",
      fontSize: 12,
      fontFamily: "Inter_700Bold",
      letterSpacing: 1,
    },
    modeItemTextActive: {
      color: "#FFFFFF",
    },
    modeActiveDot: {
      width: 4,
      height: 4,
      borderRadius: 2,
      backgroundColor: "#FFFFFF",
      marginTop: 2,
    },

    // Instagram Story Editor Frame (rounded-bottom canvas over pure black dock)
    igEditorFrame: {
      flex: 1,
      backgroundColor: "#000000",
    },
    igCanvasCard: {
      flex: 1,
      width: "100%",
      borderRadius: 18,
      overflow: "hidden",
      backgroundColor: "#080B10",
    },
    igCanvasTopBar: {
      position: "absolute",
      top: 12,
      left: 0,
      right: 0,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 14,
      zIndex: 10,
    },
    igToolCircle: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: "rgba(0,0,0,0.48)",
      alignItems: "center",
      justifyContent: "center",
    },
    igAaIconText: {
      color: "#FFFFFF",
      fontSize: 17,
      fontFamily: "Inter_800ExtraBold",
      letterSpacing: -0.5,
    },
    igBottomDock: {
      backgroundColor: "#000000",
      paddingHorizontal: 14,
      paddingTop: 10,
      gap: 10,
    },
    topTools: {
      flexDirection: "row",
      gap: 8,
    },
    roundIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
    },
    addMoreCircle: {
      width: 46,
      height: 46,
      borderRadius: 23,
      backgroundColor: "rgba(255,255,255,0.12)",
      alignItems: "center",
      justifyContent: "center",
    },
    editorError: {
      color: "#FF3B30",
      fontSize: 13,
      textAlign: "center",
      fontFamily: "Inter_500Medium",
    },

    thumbRow: {
      gap: 8,
      paddingVertical: 2,
    },
    thumb: {
      width: 48,
      height: 64,
      borderRadius: 10,
      borderWidth: 2,
      overflow: "hidden",
      alignItems: "center",
      justifyContent: "center",
    },
    thumbImage: {
      ...StyleSheet.absoluteFill,
    },
    thumbText: {
      color: "#FFFFFF",
      fontSize: 9,
      textAlign: "center",
      paddingHorizontal: 3,
      fontFamily: "Inter_600SemiBold",
    },
    thumbRemove: {
      position: "absolute",
      top: 2,
      right: 2,
      width: 18,
      height: 18,
      borderRadius: 9,
      backgroundColor: "rgba(0,0,0,0.75)",
      alignItems: "center",
      justifyContent: "center",
    },
    thumbAdd: {
      backgroundColor: "rgba(255,255,255,0.1)",
      borderColor: "rgba(255,255,255,0.25)",
      borderStyle: "dashed",
    },

    captionRow: {
      flexDirection: "row",
      alignItems: "center",
    },
    captionBox: {
      flex: 1,
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: "rgba(255,255,255,0.08)",
      borderRadius: 22,
      paddingHorizontal: 14,
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.12)",
    },
    captionInput: {
      flex: 1,
      color: "#FFFFFF",
      fontSize: 14,
      fontFamily: "Inter_400Regular",
      paddingVertical: Platform.OS === "ios" ? 10 : 6,
    },

    // Instagram Sharing Row
    igShareBarRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 10,
    },
    igYourStoryPill: {
      flex: 1,
      height: 48,
      borderRadius: 24,
      backgroundColor: "rgba(0,0,0,0.52)",
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 10,
      gap: 10,
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.22)",
    },
    igStoryPillTitle: {
      color: "#FFFFFF",
      fontSize: 14,
      fontFamily: "Inter_600SemiBold",
    },
    igSendCircle: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: "#F5B82E",
      alignItems: "center",
      justifyContent: "center",
    },
    sendBadge: {
      position: "absolute",
      top: -4,
      right: -4,
      minWidth: 20,
      height: 20,
      borderRadius: 10,
      paddingHorizontal: 5,
      backgroundColor: "#F5B82E",
      alignItems: "center",
      justifyContent: "center",
    },
    sendBadgeText: {
      color: "#FFFFFF",
      fontSize: 11,
      fontFamily: "Inter_700Bold",
    },

    // Instagram Typography Studio
    igTextEditorBackdrop: {
      ...StyleSheet.absoluteFill,
      backgroundColor: "rgba(0, 0, 0, 0.44)",
      zIndex: 99,
      justifyContent: "space-between",
    },
    igTextEditorTopBar: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
    },
    igEditorTopLeft: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    igGradientOrbBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      borderWidth: 2,
      borderColor: "#FFFFFF",
      padding: 2,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "rgba(0,0,0,0.22)",
    },
    igGradientOrbFill: {
      width: "100%",
      height: "100%",
      borderRadius: 14,
    },
    igTopIconBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: "rgba(0, 0, 0, 0.36)",
      alignItems: "center",
      justifyContent: "center",
    },
    igHighlightBtnActive: {
      backgroundColor: "#FFFFFF",
    },
    igHighlightBtnSoft: {
      backgroundColor: "rgba(255, 255, 255, 0.28)",
    },
    igHighlightBadge: {
      width: 22,
      height: 22,
      borderRadius: 5,
      borderWidth: 1.5,
      borderColor: "#FFFFFF",
      alignItems: "center",
      justifyContent: "center",
    },
    igHighlightBadgeActive: {
      backgroundColor: "#08111F",
      borderColor: "#08111F",
    },
    igHighlightBadgeLetter: {
      color: "#FFFFFF",
      fontSize: 13,
      fontFamily: "Inter_800ExtraBold",
    },
    igDoneTextBtn: {
      paddingHorizontal: 8,
      paddingVertical: 8,
    },
    igDoneTextLabel: {
      color: "#FFFFFF",
      fontSize: 16,
      fontFamily: "Inter_700Bold",
    },

    // Draggable Left Vertical Font-Size Slider
    igSliderTouchArea: {
      position: "absolute",
      left: 6,
      width: 38,
      height: 180,
      alignItems: "center",
      justifyContent: "center",
      zIndex: 10,
    },
    igSliderTrack: {
      width: 4,
      height: 148,
      borderRadius: 2,
      backgroundColor: "rgba(255, 255, 255, 0.34)",
      position: "relative",
      justifyContent: "flex-end",
    },
    igSliderFill: {
      width: "100%",
      backgroundColor: "#FFFFFF",
      borderRadius: 2,
    },
    igSliderThumb: {
      position: "absolute",
      left: -8,
      marginBottom: -10,
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: "#FFFFFF",
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.4,
      shadowRadius: 3,
    },

    // Center Typing Stage
    igCenterTypingStage: {
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
      paddingHorizontal: 28,
    },
    igCenterTypingInput: {
      minWidth: 160,
      maxWidth: "100%",
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 12,
    },
    igLabelPillBox: {
      borderRadius: 12,
      overflow: "hidden",
    },
    igShadowTextBox: {
      textShadowColor: "rgba(0, 0, 0, 0.85)",
      textShadowOffset: { width: 0, height: 2 },
      textShadowRadius: 8,
    },

    // Bottom Typing Dock (Colors & Font Pills)
    igTypingBottomDock: {
      paddingHorizontal: 12,
      paddingBottom: 16,
      gap: 12,
    },
    igColorPaletteRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 6,
      paddingVertical: 4,
    },
    igColorDotWrap: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: "center",
      justifyContent: "center",
    },
    igColorDotWrapSelected: {
      borderWidth: 2,
      borderColor: "#FFFFFF",
      transform: [{ scale: 1.15 }],
    },
    igColorDotCircle: {
      width: 24,
      height: 24,
      borderRadius: 12,
    },
    igFontStyleRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 4,
      paddingVertical: 2,
    },
    igFontStylePill: {
      paddingHorizontal: 16,
      paddingVertical: 7,
      borderRadius: 18,
      backgroundColor: "rgba(255, 255, 255, 0.14)",
      borderWidth: 1,
      borderColor: "transparent",
    },
    igFontStylePillActive: {
      backgroundColor: "#FFFFFF",
      borderColor: "#FFFFFF",
    },
    igFontStylePillText: {
      color: "rgba(255, 255, 255, 0.8)",
      fontSize: 12,
      fontFamily: "Inter_600SemiBold",
    },
    igFontStylePillTextActive: {
      color: "#08111F",
      fontFamily: "Inter_700Bold",
    },

    // Instagram Drag-to-Delete Trash Bin
    igTrashBin: {
      position: "absolute",
      bottom: 24,
      alignSelf: "center",
      width: 52,
      height: 52,
      borderRadius: 26,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1.5,
      zIndex: 50,
    },

    // Stickers
    sheetBackdrop: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.55)",
    },
    sheet: {
      backgroundColor: "#151519",
      borderTopLeftRadius: 26,
      borderTopRightRadius: 26,
      paddingHorizontal: 18,
      paddingTop: 12,
      gap: 12,
      maxHeight: "75%",
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.14)",
    },
    sheetHandle: {
      alignSelf: "center",
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: "rgba(255,255,255,0.25)",
    },
    sheetHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
    },
    sheetTitle: {
      color: "#FFFFFF",
      fontSize: 18,
      fontFamily: "Inter_700Bold",
    },
    sheetCount: {
      color: "rgba(255,255,255,0.6)",
      fontSize: 13,
      fontFamily: "Inter_500Medium",
    },
    stickerFilterRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingVertical: 2,
    },
    stickerFilterPill: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 14,
      backgroundColor: "rgba(255,255,255,0.08)",
      borderWidth: 1,
      borderColor: "transparent",
    },
    stickerFilterPillActive: {
      backgroundColor: "#F5B82E",
      borderColor: "#F5B82E",
    },
    stickerFilterPillText: {
      color: "rgba(255,255,255,0.7)",
      fontSize: 11,
      fontFamily: "Inter_600SemiBold",
    },
    stickerFilterPillTextActive: {
      color: "#FFFFFF",
      fontFamily: "Inter_700Bold",
    },
    stickerScroll: {
      maxHeight: 280,
    },
    stickerGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 10,
      paddingVertical: 6,
    },
    sticker: {
      minWidth: 56,
      minHeight: 48,
      paddingHorizontal: 14,
      borderRadius: 16,
      backgroundColor: "rgba(255,255,255,0.1)",
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.14)",
    },
    stickerInteractive: {
      backgroundColor: "rgba(0, 163, 255, 0.14)",
      borderColor: "rgba(0, 163, 255, 0.35)",
    },
    stickerText: {
      color: "#FFFFFF",
      fontSize: 13,
      fontFamily: "Inter_700Bold",
    },
    stickerEmoji: {
      fontSize: 26,
    },
    sheetNote: {
      color: "rgba(255,255,255,0.5)",
      fontSize: 12,
      textAlign: "center",
      fontFamily: "Inter_400Regular",
    },

    templateGrid: {
      flexDirection: "row",
      gap: 8,
      paddingVertical: 10,
    },
    templateTile: {
      flex: 1,
      aspectRatio: 9 / 16,
      borderRadius: 14,
      overflow: "hidden",
      backgroundColor: "#1A2234",
    },
    templateShade: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      padding: 8,
      backgroundColor: "rgba(0,0,0,0.55)",
    },
    templateTitle: {
      color: "#FFFFFF",
      fontSize: 12,
      fontFamily: "Inter_600SemiBold",
    },

    // Discard bottom sheet
    dialogBackdrop: {
      ...StyleSheet.absoluteFill,
      backgroundColor: "rgba(0,0,0,0.58)",
      justifyContent: "flex-end",
      zIndex: 999,
    },
    dialogSheet: {
      width: "100%",
      backgroundColor: "#121216",
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: "rgba(255,255,255,0.12)",
      paddingHorizontal: 20,
      paddingTop: 10,
      gap: 8,
    },
    dialogTitle: {
      color: "#FFFFFF",
      fontSize: 18,
      fontFamily: "Inter_700Bold",
      textAlign: "center",
      marginTop: 6,
    },
    dialogText: {
      color: "rgba(255,255,255,0.56)",
      fontSize: 13.5,
      lineHeight: 19,
      fontFamily: "Inter_400Regular",
      textAlign: "center",
      marginBottom: 8,
    },
    dialogActionsCol: {
      gap: 10,
    },
    dialogDestructiveBtn: {
      height: 48,
      borderRadius: 24,
      backgroundColor: "rgba(255, 59, 48, 0.16)",
      borderWidth: 1,
      borderColor: "rgba(255, 59, 48, 0.35)",
      alignItems: "center",
      justifyContent: "center",
    },
    dialogDestructiveText: {
      color: "#FF453A",
      fontSize: 15,
      fontFamily: "Inter_700Bold",
    },
    dialogCancelBtn: {
      height: 48,
      borderRadius: 24,
      backgroundColor: "rgba(255,255,255,0.08)",
      alignItems: "center",
      justifyContent: "center",
    },
    dialogCancelText: {
      color: "#FFFFFF",
      fontSize: 15,
      fontFamily: "Inter_600SemiBold",
    },

    // Done confirmation
    doneWrap: {
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
      padding: 28,
      gap: 16,
    },
    doneIconRing: {
      width: 76,
      height: 76,
      borderRadius: 38,
      backgroundColor: "rgba(0, 163, 255, 0.15)",
      borderWidth: 2,
      borderColor: "#F5B82E",
      alignItems: "center",
      justifyContent: "center",
    },
    doneHeading: {
      fontSize: 22,
      lineHeight: 28,
      textAlign: "center",
      fontFamily: "Inter_700Bold",
    },
    doneText: {
      fontSize: 14,
      lineHeight: 22,
      textAlign: "center",
      fontFamily: "Inter_400Regular",
    },
    primaryButton: {
      minHeight: 52,
      paddingHorizontal: 24,
      borderRadius: 26,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
      width: "100%",
      maxWidth: 280,
    },
    primaryText: {
      color: "#FFFFFF",
      fontSize: 15,
      fontFamily: "Inter_700Bold",
    },
    linkText: {
      fontSize: 14,
      fontFamily: "Inter_600SemiBold",
    },
  });
}
