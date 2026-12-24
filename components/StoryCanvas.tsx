import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Image,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
  type TextStyle,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Reanimated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

export type StoryFont = "modern" | "classic" | "neon" | "typewriter" | "strong";
export type StoryHighlight = "none" | "solid" | "soft";

export type StoryOverlay = {
  id: string;
  text: string;
  kind: "text" | "sticker";
  x: number;
  y: number;
  color: string;
  style: "bold" | "classic" | "label";
  font?: StoryFont;
  highlight?: StoryHighlight;
  size: number;
  align?: "left" | "center" | "right";
};

export function resolveStoryFont(overlay: Pick<StoryOverlay, "style" | "font">): StoryFont {
  if (overlay.font) return overlay.font;
  return overlay.style === "classic" ? "classic" : "modern";
}

export function resolveStoryHighlight(overlay: Pick<StoryOverlay, "style" | "highlight">): StoryHighlight {
  if (overlay.highlight) return overlay.highlight;
  return overlay.style === "label" ? "solid" : "none";
}

/** Shared Instagram typography resolver used identically in the text editor and on-canvas layers. */
export function getStoryTextVisuals(
  overlay: Pick<StoryOverlay, "color" | "style" | "font" | "highlight" | "size" | "align">,
): TextStyle {
  const font = resolveStoryFont(overlay);
  const highlight = resolveStoryHighlight(overlay);
  const isWhite = overlay.color.toUpperCase() === "#FFFFFF";
  const isDark = overlay.color.toUpperCase() === "#08111F" || overlay.color.toUpperCase() === "#000000";

  let fontStyle: TextStyle;
  switch (font) {
    case "classic":
      fontStyle = {
        fontFamily: Platform.OS === "ios" ? "Georgia" : "serif",
        fontWeight: "600",
        letterSpacing: 0.2,
      };
      break;
    case "neon":
      fontStyle = {
        fontFamily: "Inter_600SemiBold",
        fontStyle: "italic",
        letterSpacing: 0.6,
        textShadowColor: isDark ? "rgba(255,255,255,0.85)" : overlay.color,
        textShadowOffset: { width: 0, height: 0 },
        textShadowRadius: 16,
      };
      break;
    case "typewriter":
      fontStyle = {
        fontFamily: Platform.OS === "ios" ? "Courier" : "monospace",
        fontWeight: "700",
        letterSpacing: 0.1,
      };
      break;
    case "strong":
      fontStyle = {
        fontFamily: "Inter_800ExtraBold",
        textTransform: "uppercase",
        letterSpacing: 0.8,
      };
      break;
    case "modern":
    default:
      fontStyle = {
        fontFamily: "Inter_700Bold",
        letterSpacing: -0.3,
      };
      break;
  }

  let color = overlay.color;
  let backgroundColor: string | undefined;
  let paddingHorizontal = 8;
  let paddingVertical = 4;
  let borderRadius = 10;

  if (highlight === "solid") {
    backgroundColor = isWhite ? "#FFFFFF" : overlay.color;
    color = isWhite ? "#08111F" : isDark ? "#FFFFFF" : "#FFFFFF";
    if (overlay.color.toUpperCase() === "#F5B82E" || overlay.color.toUpperCase() === "#FACC15") {
      color = "#141108";
    }
    paddingHorizontal = 14;
    paddingVertical = 7;
    borderRadius = 12;
  } else if (highlight === "soft") {
    backgroundColor = isDark ? "rgba(255, 255, 255, 0.78)" : "rgba(0, 0, 0, 0.54)";
    paddingHorizontal = 14;
    paddingVertical = 7;
    borderRadius = 12;
  }

  const shadowStyle: TextStyle =
    highlight === "none" && font !== "neon"
      ? {
          textShadowColor: "rgba(0, 0, 0, 0.72)",
          textShadowOffset: { width: 0, height: 2 },
          textShadowRadius: 8,
        }
      : {};

  return {
    ...fontStyle,
    ...shadowStyle,
    color,
    backgroundColor,
    fontSize: overlay.size,
    lineHeight: Math.round(overlay.size * 1.24),
    textAlign: overlay.align || "center",
    paddingHorizontal,
    paddingVertical,
    borderRadius,
    overflow: "hidden",
  };
}

export const STORY_BACKGROUNDS = [
  {
    name: "Sunset",
    color: "#EA580C",
    gradient: ["#F59E0B", "#EA580C", "#BE185D"] as const,
    foreground: "#FFFFFF",
  },
  {
    name: "Gold Noir",
    color: "#1B1508",
    gradient: ["#3B2B0A", "#171208", "#08080A"] as const,
    foreground: "#FFFFFF",
  },
  {
    name: "Berry",
    color: "#9333EA",
    gradient: ["#EC4899", "#9333EA", "#4C1D95"] as const,
    foreground: "#FFFFFF",
  },
  {
    name: "Ocean",
    color: "#0284C7",
    gradient: ["#38BDF8", "#2563EB", "#1E1B4B"] as const,
    foreground: "#FFFFFF",
  },
  {
    name: "Emerald",
    color: "#059669",
    gradient: ["#10B981", "#047857", "#064E3B"] as const,
    foreground: "#FFFFFF",
  },
  {
    name: "Crimson",
    color: "#E11D48",
    gradient: ["#FB7185", "#E11D48", "#4C0519"] as const,
    foreground: "#FFFFFF",
  },
  {
    name: "Midnight",
    color: "#0F172A",
    gradient: ["#1E293B", "#0F172A", "#020617"] as const,
    foreground: "#FFFFFF",
  },
  {
    name: "Cloud",
    color: "#F1F5FA",
    gradient: ["#FFFFFF", "#F1F5F9", "#DCE4EE"] as const,
    foreground: "#08111F",
  },
] as const;

export function resolveStoryGradient(background: string): readonly [string, string, ...string[]] | null {
  const normalized = (background || "").trim().toLowerCase();
  const match = STORY_BACKGROUNDS.find((bg) => bg.color.toLowerCase() === normalized);
  if (match) return match.gradient;
  // Legacy solid color fallbacks so older saved stories look lush too
  if (normalized === "#080b10" || normalized === "#101827") return STORY_BACKGROUNDS[1].gradient;
  if (normalized === "#075da3" || normalized === "#182c43") return STORY_BACKGROUNDS[3].gradient;
  if (normalized === "#7a1f5c" || normalized === "#4c1d95") return STORY_BACKGROUNDS[2].gradient;
  if (normalized === "#1f5c3a") return STORY_BACKGROUNDS[4].gradient;
  if (normalized === "#c2410c") return STORY_BACKGROUNDS[0].gradient;
  return null;
}

type CanvasProps = {
  media?: React.ReactNode;
  onImageLoad?: () => void;
  onImageError?: () => void;
  image?: ImageSourcePropType;
  background: string;
  fit: "cover" | "contain";
  fullScreen?: boolean;
  /** Enables Instagram-style pinch-to-zoom, 2-finger rotate & drag on the photo/video. */
  interactiveMedia?: boolean;
  /** Incrementing key to reset photo pan/zoom/rotation cleanly. */
  mediaTransformResetKey?: number;
  /** Hides the layer currently open in the fullscreen text editor to prevent ghost double-rendering. */
  hiddenLayerId?: string;
  overlays: StoryOverlay[];
  selectedId?: string;
  editable?: boolean;
  onSelect?: (id: string) => void;
  onMove?: (id: string, x: number, y: number) => void;
  /** A press without dragging, e.g. to open the text editor. */
  onTapLayer?: (id: string) => void;
  /** Tap on empty canvas background (used to start typing like Instagram). */
  onTapCanvas?: () => void;
  /** When a layer is dragged on the canvas */
  onDragChange?: (dragging: boolean, normX: number, normY: number) => void;
};

function MusicEqualizer() {
  const bar1 = useRef(new Animated.Value(4)).current;
  const bar2 = useRef(new Animated.Value(11)).current;
  const bar3 = useRef(new Animated.Value(7)).current;

  useEffect(() => {
    const anim1 = Animated.loop(
      Animated.sequence([
        Animated.timing(bar1, { toValue: 14, duration: 280, useNativeDriver: false }),
        Animated.timing(bar1, { toValue: 3, duration: 260, useNativeDriver: false }),
      ])
    );
    const anim2 = Animated.loop(
      Animated.sequence([
        Animated.timing(bar2, { toValue: 4, duration: 240, useNativeDriver: false }),
        Animated.timing(bar2, { toValue: 15, duration: 310, useNativeDriver: false }),
      ])
    );
    const anim3 = Animated.loop(
      Animated.sequence([
        Animated.timing(bar3, { toValue: 13, duration: 320, useNativeDriver: false }),
        Animated.timing(bar3, { toValue: 4, duration: 250, useNativeDriver: false }),
      ])
    );
    anim1.start();
    anim2.start();
    anim3.start();
    return () => {
      anim1.stop();
      anim2.stop();
      anim3.stop();
    };
  }, [bar1, bar2, bar3]);

  return (
    <View style={styles.equalizerRow}>
      <Animated.View style={[styles.equalizerBar, { height: bar1 }]} />
      <Animated.View style={[styles.equalizerBar, { height: bar2 }]} />
      <Animated.View style={[styles.equalizerBar, { height: bar3 }]} />
    </View>
  );
}

function StoryLayer({
  overlay,
  width,
  height,
  selected,
  editable,
  onSelect,
  onMove,
  onTap,
  onDragChange,
}: {
  overlay: StoryOverlay;
  width: number;
  height: number;
  selected: boolean;
  editable: boolean;
  onSelect?: CanvasProps["onSelect"];
  onMove?: CanvasProps["onMove"];
  onTap?: CanvasProps["onTapLayer"];
  onDragChange?: CanvasProps["onDragChange"];
}) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const translation = useRef(new Animated.ValueXY()).current;
  const latest = useRef({ overlay, width, height, editable, onSelect, onMove, onTap, onDragChange, size });
  latest.current = { overlay, width, height, editable, onSelect, onMove, onTap, onDragChange, size };

  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => latest.current.editable,
    onPanResponderGrant: () => {
      latest.current.onSelect?.(latest.current.overlay.id);
      latest.current.onDragChange?.(true, latest.current.overlay.x, latest.current.overlay.y);
    },
    onPanResponderMove: (_, gesture) => {
      const current = latest.current;
      const minX = current.size.width / 2 - current.overlay.x * current.width;
      const maxX = current.width - current.size.width / 2 - current.overlay.x * current.width;
      const minY = current.size.height / 2 - current.overlay.y * current.height;
      const maxY = current.height - current.size.height / 2 - current.overlay.y * current.height;
      translation.setValue({
        x: Math.max(minX, Math.min(maxX, gesture.dx)),
        y: Math.max(minY, Math.min(maxY, gesture.dy)),
      });
      const normX = Math.max(0, Math.min(1, (current.overlay.x * current.width + gesture.dx) / Math.max(1, current.width)));
      const normY = Math.max(0, Math.min(1, (current.overlay.y * current.height + gesture.dy) / Math.max(1, current.height)));
      current.onDragChange?.(true, normX, normY);
    },
    onPanResponderRelease: (_, gesture) => {
      const current = latest.current;
      const normX = Math.max(0, Math.min(1, (current.overlay.x * current.width + gesture.dx) / Math.max(1, current.width)));
      const normY = Math.max(0, Math.min(1, (current.overlay.y * current.height + gesture.dy) / Math.max(1, current.height)));
      current.onDragChange?.(false, normX, normY);

      if (Math.abs(gesture.dx) < 6 && Math.abs(gesture.dy) < 6) {
        translation.setValue({ x: 0, y: 0 });
        current.onTap?.(current.overlay.id);
        return;
      }
      const x = Math.max(current.size.width / 2, Math.min(current.width - current.size.width / 2, current.overlay.x * current.width + gesture.dx));
      const y = Math.max(current.size.height / 2, Math.min(current.height - current.size.height / 2, current.overlay.y * current.height + gesture.dy));
      current.onMove?.(current.overlay.id, x / Math.max(1, current.width), y / Math.max(1, current.height));
      translation.setValue({ x: 0, y: 0 });
    },
    onPanResponderTerminate: () => {
      latest.current.onDragChange?.(false, 0, 0);
      translation.setValue({ x: 0, y: 0 });
    },
  }), [translation]);

  // Instagram Badge Detection
  const text = overlay.text.trim();
  const isLocation = text.startsWith("📍");
  const isMusic = text.startsWith("🎵") || text.startsWith("🎶");
  const isTicket = text.startsWith("🎟️") || text.startsWith("⚡");
  const isPureEmoji = !isLocation && !isMusic && !isTicket && text.length <= 4 && !/[a-zA-Z0-9]/.test(text);
  const cleanBadgeText = text.replace(/^[📍🎵🎶🎟️⚡]\s*/, "");

  return (
    <Animated.View
      {...(editable ? responder.panHandlers : {})}
      onLayout={(event) => {
        const { width: nextWidth, height: nextHeight } = event.nativeEvent.layout;
        setSize((previous) => previous.width === nextWidth && previous.height === nextHeight ? previous : { width: nextWidth, height: nextHeight });
      }}
      accessible={editable}
      accessibilityRole={editable ? "button" : undefined}
      accessibilityLabel={`${overlay.kind}: ${overlay.text}`}
      accessibilityHint={editable ? "Drag to reposition. Select to edit or remove." : undefined}
      onAccessibilityTap={() => onSelect?.(overlay.id)}
      style={[
        styles.layer,
        {
          maxWidth: width * 0.9,
          left: Math.max(0, Math.min(width - size.width, overlay.x * width - size.width / 2)),
          top: Math.max(0, Math.min(height - size.height, overlay.y * height - size.height / 2)),
          transform: translation.getTranslateTransform(),
        },
      ]}
    >
      {isMusic ? (
        <View style={styles.musicBadgePill}>
          <Ionicons name="musical-notes" size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
          <Text style={styles.musicBadgeText} numberOfLines={1}>
            {cleanBadgeText || "Song · Artist"}
          </Text>
          <MusicEqualizer />
        </View>
      ) : isLocation ? (
        <View style={styles.locationBadgePill}>
          <Ionicons name="location-sharp" size={17} color="#E1306C" style={{ marginRight: 5 }} />
          <Text style={styles.locationBadgeText} numberOfLines={1}>
            {cleanBadgeText}
          </Text>
        </View>
      ) : isTicket ? (
        <View style={styles.ticketBadgePill}>
          <Ionicons name="ticket" size={17} color="#FACC15" style={{ marginRight: 6 }} />
          <Text style={styles.ticketBadgeText} numberOfLines={1}>
            {cleanBadgeText}
          </Text>
        </View>
      ) : isPureEmoji ? (
        <Text style={[styles.pureEmojiText, { fontSize: Math.max(34, overlay.size * 1.3) }]}>
          {text}
        </Text>
      ) : (
        <Text
          numberOfLines={overlay.kind === "text" ? 10 : 2}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          style={[styles.layerText, getStoryTextVisuals(overlay)]}
        >
          {overlay.text}
        </Text>
      )}
    </Animated.View>
  );
}

/** A portrait canvas; normalized positions stay consistent in the larger preview. */
export function StoryCanvas({
  image,
  background,
  fit,
  fullScreen = false,
  interactiveMedia = false,
  mediaTransformResetKey = 0,
  hiddenLayerId,
  overlays,
  selectedId,
  editable = false,
  onSelect,
  onMove,
  onTapLayer,
  onTapCanvas,
  onDragChange,
  media,
  onImageLoad,
  onImageError,
}: CanvasProps) {
  const [size, setSize] = useState({ width: 0, height: 0 });

  // Instagram-style pinch-to-zoom, 2-finger rotate & drag on photo/video
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const rotation = useSharedValue(0);
  const savedRotation = useSharedValue(0);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const savedTranslateX = useSharedValue(0);
  const savedTranslateY = useSharedValue(0);

  useEffect(() => {
    scale.value = withSpring(1, { damping: 18, stiffness: 220 });
    savedScale.value = 1;
    rotation.value = withSpring(0, { damping: 18, stiffness: 220 });
    savedRotation.value = 0;
    translateX.value = withSpring(0, { damping: 18, stiffness: 220 });
    translateY.value = withSpring(0, { damping: 18, stiffness: 220 });
    savedTranslateX.value = 0;
    savedTranslateY.value = 0;
  }, [mediaTransformResetKey, fit, scale, savedScale, rotation, savedRotation, translateX, translateY, savedTranslateX, savedTranslateY]);

  const mediaGesture = useMemo(() => {
    const pan = Gesture.Pan()
      .enabled(interactiveMedia && Boolean(image || media))
      .minDistance(6)
      .onUpdate((e) => {
        translateX.value = savedTranslateX.value + e.translationX;
        translateY.value = savedTranslateY.value + e.translationY;
      })
      .onEnd(() => {
        savedTranslateX.value = translateX.value;
        savedTranslateY.value = translateY.value;
      });

    const pinch = Gesture.Pinch()
      .enabled(interactiveMedia && Boolean(image || media))
      .onUpdate((e) => {
        scale.value = Math.max(0.42, Math.min(3.2, savedScale.value * e.scale));
      })
      .onEnd(() => {
        savedScale.value = scale.value;
      });

    const rotate = Gesture.Rotation()
      .enabled(interactiveMedia && Boolean(image || media))
      .onUpdate((e) => {
        rotation.value = savedRotation.value + e.rotation;
      })
      .onEnd(() => {
        savedRotation.value = rotation.value;
      });

    const tap = Gesture.Tap()
      .enabled(Boolean(onTapCanvas))
      .maxDuration(240)
      .runOnJS(true)
      .onEnd((_e, success) => {
        if (success) onTapCanvas?.();
      });

    return Gesture.Race(tap, Gesture.Simultaneous(pan, pinch, rotate));
  }, [
    interactiveMedia,
    image,
    media,
    onTapCanvas,
    translateX,
    translateY,
    savedTranslateX,
    savedTranslateY,
    scale,
    savedScale,
    rotation,
    savedRotation,
  ]);

  const mediaTransformStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
      { rotate: `${rotation.value}rad` },
    ],
  }));

  const gradientColors = resolveStoryGradient(background);
  const mediaContent = media ?? (
    image ? (
      <Image
        source={image}
        style={styles.photo}
        resizeMode={fit}
        accessibilityLabel="Story photo"
        onLoad={onImageLoad}
        onError={onImageError}
      />
    ) : gradientColors ? (
      <LinearGradient
        pointerEvents="none"
        colors={gradientColors}
        start={{ x: 0.12, y: 0 }}
        end={{ x: 0.88, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    ) : null
  );

  return (
    <View
      style={[
        fullScreen ? styles.canvasFullScreen : styles.canvas,
        { backgroundColor: background },
      ]}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        setSize((previous) => previous.width === width && previous.height === height ? previous : { width, height });
      }}
    >
      {/* Always show blurred ambient backdrop behind photos when zoomed/fitted like Instagram */}
      {image && (fit === "contain" || interactiveMedia) ? (
        <>
          <Image
            source={image}
            style={styles.photo}
            resizeMode="cover"
            blurRadius={34}
            accessibilityElementsHidden
          />
          <View pointerEvents="none" style={styles.ambientVeil} />
        </>
      ) : null}

      {interactiveMedia || onTapCanvas ? (
        <GestureDetector gesture={mediaGesture}>
          <Reanimated.View style={[StyleSheet.absoluteFill, interactiveMedia ? mediaTransformStyle : undefined]}>
            {mediaContent}
          </Reanimated.View>
        </GestureDetector>
      ) : (
        mediaContent
      )}

      {size.width > 0 ? overlays.filter((overlay) => overlay.id !== hiddenLayerId).map((overlay) => (
        <StoryLayer
          key={overlay.id}
          overlay={{
            ...overlay,
            size: fullScreen ? overlay.size : overlay.size * (size.width / 320),
          }}
          width={size.width}
          height={size.height}
          selected={selectedId === overlay.id}
          editable={editable}
          onSelect={onSelect}
          onMove={onMove}
          onTap={onTapLayer}
          onDragChange={onDragChange}
        />
      )) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  canvas: { width: "100%", aspectRatio: 9 / 16, overflow: "hidden", borderRadius: 22 },
  canvasFullScreen: { width: "100%", height: "100%", overflow: "hidden", borderRadius: 0 },
  photo: { position: "absolute", top: 0, left: 0, width: "100%", height: "100%" },
  ambientVeil: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.28)" },
  backgroundDecor: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, overflow: "hidden" },
  ring: { position: "absolute", width: 420, height: 420, borderRadius: 210, borderWidth: 1, borderColor: "rgba(112,189,245,0.14)", right: -170, top: -80 },
  smallRing: { position: "absolute", width: 320, height: 320, borderRadius: 160, borderWidth: 1, borderColor: "rgba(112,189,245,0.14)", left: -160, bottom: -50 },
  layer: { position: "absolute", padding: 2 },
  layerText: { textAlign: "center", paddingHorizontal: 7, paddingVertical: 5 },
  shadowText: { textShadowColor: "rgba(0,0,0,0.7)", textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 8 },
  labelText: { backgroundColor: "#FFFFFF", borderRadius: 9, overflow: "hidden" },

  // Instagram Interactive Badges
  musicBadgePill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(18, 24, 38, 0.88)",
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.2)",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.4,
    shadowRadius: 6,
  },
  musicBadgeText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    marginRight: 8,
    maxWidth: 160,
  },
  equalizerRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    height: 16,
    gap: 2,
    marginLeft: 2,
  },
  equalizerBar: {
    width: 3,
    backgroundColor: "#F5B82E",
    borderRadius: 1.5,
  },
  locationBadgePill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
  },
  locationBadgeText: {
    color: "#08111F",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    maxWidth: 180,
  },
  ticketBadgePill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(0, 0, 0, 0.92)",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(250, 204, 21, 0.5)",
    shadowColor: "#FACC15",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
  },
  ticketBadgeText: {
    color: "#FACC15",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
    maxWidth: 180,
  },
  pureEmojiText: {
    textAlign: "center",
    padding: 2,
  },
});
