import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { Venue3DFrame, type Venue3DFrameHandle } from "@/components/ticketing/Venue3DFrame";
import type { VenueItem, VenueLayout } from "@/types/venue";
import { hapticTick } from "@/utils/haptics";
import {
  parseVenue3DMessage,
  defaultVenue3DMood,
  serializeLayoutFor3D,
  venue3DKey,
  type Venue3DCameraPreset,
  type Venue3DFocus,
  type Venue3DLightingMood,
} from "@/utils/venue3dProtocol";
import { buildVenue3DSceneHtml } from "@/utils/venue3dSceneHtml";

export const VENUE_OVERVIEW_FOCUS: Venue3DFocus = { itemId: null, seatId: null, view: "overview" };

interface Venue3DViewportProps {
  layout: VenueLayout;
  selectedIds?: string[];
  pickedSeatIds?: string[];
  /** Which section or seat the camera is on. Leave unset for direct selection (organiser tools). */
  focus?: Venue3DFocus;
  onFocusChange?: (focus: Venue3DFocus) => void;
  onSelectItem?: (item: VenueItem) => void;
  /** Reports whether the full engine is running; the basic fallback has no seat view. */
  onSeatViewSupport?: (supported: boolean) => void;
  /** Optional fullscreen expand handler shown as a top-right control in the 3D viewport. */
  onExpand?: () => void;
  /** Show subtle first-time orbit/tap guidance pill until the user interacts. */
  showGestureHint?: boolean;
  height?: number;
}

const CAMERA_PRESETS: ReadonlyArray<{
  preset: Venue3DCameraPreset;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
}> = [
  { preset: "isometric", label: "Overview", icon: "cube-outline" },
  { preset: "stage", label: "Stage", icon: "mic-outline" },
  { preset: "entrance", label: "Entrance", icon: "enter-outline" },
  { preset: "seat_sightline", label: "Seat view", icon: "eye-outline" },
  { preset: "top", label: "Top", icon: "grid-outline" },
];

const LIGHTING_MOODS: ReadonlyArray<{
  mood: Venue3DLightingMood;
  label: string;
}> = [
  { mood: "concert", label: "Concert" },
  { mood: "gala", label: "Gala" },
  { mood: "daylight", label: "Bright" },
];

const NO_IDS: string[] = [];

function loadEngineSource(): string {
  // Loaded on first use: the engine is about 670 KB and most screens never need it
  return (require("@/utils/vendor/threeSource") as { THREE_SOURCE: string }).THREE_SOURCE;
}

export function Venue3DViewport({
  layout,
  selectedIds = NO_IDS,
  pickedSeatIds = NO_IDS,
  focus,
  onFocusChange,
  onSelectItem,
  onSeatViewSupport,
  onExpand,
  showGestureHint = false,
  height = 350,
}: Venue3DViewportProps) {
  const [activeCamera, setActiveCamera] = useState<Venue3DCameraPreset>("isometric");
  const [hintDismissed, setHintDismissed] = useState(false);
  const venueKey = venue3DKey(layout);
  const [cameraVenueKey, setCameraVenueKey] = useState(venueKey);
  const [lightingMood, setLightingMood] = useState<Venue3DLightingMood>(() => defaultVenue3DMood(layout));
  if (cameraVenueKey !== venueKey) {
    // The scene returns to its overview for a new venue; keep the buttons in step
    setCameraVenueKey(venueKey);
    setActiveCamera("isometric");
    setLightingMood(defaultVenue3DMood(layout));
  }
  const [readyCount, setReadyCount] = useState(0);
  const frameRef = useRef<Venue3DFrameHandle | null>(null);
  const browsing = Boolean(onFocusChange);

  const snapshot = useMemo(
    () => serializeLayoutFor3D(layout, selectedIds, lightingMood, pickedSeatIds),
    [layout, selectedIds, lightingMood, pickedSeatIds],
  );
  const snapshotKey = useMemo(() => JSON.stringify(snapshot), [snapshot]);

  // Build HTML once on mount; later changes are streamed into the running scene
  const [initial] = useState(() => ({
    html: buildVenue3DSceneHtml(snapshot, loadEngineSource()),
    key: snapshotKey,
  }));
  const sentKeyRef = useRef(initial.key);

  useEffect(() => {
    if (!readyCount || sentKeyRef.current === snapshotKey) return;
    sentKeyRef.current = snapshotKey;
    frameRef.current?.send({ type: "SYNC_LAYOUT", payload: snapshot });
  }, [readyCount, snapshot, snapshotKey]);

  const focusItemId = focus?.itemId ?? null;
  const focusSeatId = focus?.seatId ?? null;
  const focusView = focus?.view ?? "overview";
  useEffect(() => {
    if (!readyCount || !browsing) return;
    frameRef.current?.send({
      type: "SET_FOCUS",
      payload: { itemId: focusItemId, seatId: focusSeatId, view: focusView },
    });
  }, [readyCount, browsing, focusItemId, focusSeatId, focusView]);

  const handleSelectCamera = (preset: Venue3DCameraPreset) => {
    hapticTick();
    setHintDismissed(true);
    setActiveCamera(preset);
    frameRef.current?.send({
      type: "SET_CAMERA",
      payload: { preset, targetItemId: selectedIds[0] ?? null },
    });
  };

  const handleCycleLighting = () => {
    hapticTick();
    const idx = LIGHTING_MOODS.findIndex((m) => m.mood === lightingMood);
    setLightingMood(LIGHTING_MOODS[(idx + 1) % LIGHTING_MOODS.length].mood);
  };

  const handleBack = () => {
    hapticTick();
    setActiveCamera("isometric");
    onFocusChange?.(
      focusView === "seat"
        ? { itemId: focusItemId, seatId: null, view: "section" }
        : VENUE_OVERVIEW_FOCUS,
    );
  };

  const handleRawMessage = useCallback(
    (raw: string) => {
      const msg = parseVenue3DMessage(raw);
      if (!msg) return;
      if (msg.type === "SCENE_READY") {
        sentKeyRef.current = initial.key;
        setReadyCount((n) => n + 1);
        onSeatViewSupport?.(msg.engine === "three");
        return;
      }
      const item = layout.items.find((i) => i.id === msg.itemId);
      if (!item) return;
      if (!onFocusChange) {
        hapticTick();
        onSelectItem?.(item);
        return;
      }
      if (!item.bookable) return;
      hapticTick();
      setHintDismissed(true);
      onFocusChange(
        msg.type === "SEAT_SELECTED"
          ? { itemId: item.id, seatId: msg.seatId, view: "seat" }
          : { itemId: item.id, seatId: null, view: "section" },
      );
    },
    [initial.key, layout.items, onFocusChange, onSeatViewSupport, onSelectItem],
  );

  const currentLightingLabel =
    LIGHTING_MOODS.find((m) => m.mood === lightingMood)?.label ?? "Concert";
  const presets = browsing
    ? CAMERA_PRESETS.filter((cam) => cam.preset !== "seat_sightline")
    : CAMERA_PRESETS;

  return (
    <View style={[styles.root, { height }]}>
      <Venue3DFrame ref={frameRef} html={initial.html} onRawMessage={handleRawMessage} />

      {readyCount === 0 ? (
        <View style={styles.loading} pointerEvents="none">
          <ActivityIndicator color="#0A84FF" />
          <Text style={styles.loadingText}>Setting the stage…</Text>
        </View>
      ) : null}

      <View style={styles.topOverlay} pointerEvents="box-none">
        <View style={styles.topBarRow} pointerEvents="box-none">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.cameraBar}
            style={styles.cameraScroll}
          >
            {focusItemId ? (
              <Pressable
                onPress={handleBack}
                style={[styles.camPill, styles.camPillActive]}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={focusView === "seat" ? "Back to section" : "Back to full venue"}
              >
                <Ionicons name="arrow-back" size={13} color="#FFFFFF" />
                <Text style={[styles.camText, styles.camTextActive]}>Back</Text>
              </Pressable>
            ) : (
              presets.map((cam) => {
                const active = activeCamera === cam.preset;
                return (
                  <Pressable
                    key={cam.preset}
                    onPress={() => handleSelectCamera(cam.preset)}
                    style={[styles.camPill, active && styles.camPillActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Ionicons name={cam.icon} size={12} color={active ? "#FFFFFF" : "#E2E8F0"} />
                    <Text style={[styles.camText, active && styles.camTextActive]}>{cam.label}</Text>
                  </Pressable>
                );
              })
            )}

            <Pressable
              onPress={handleCycleLighting}
              style={styles.lightPill}
              accessibilityRole="button"
              accessibilityLabel={`Lighting: ${currentLightingLabel}. Tap to change`}
            >
              <Ionicons name="sunny-outline" size={12} color="#0A84FF" />
              <Text style={styles.lightText}>{currentLightingLabel}</Text>
            </Pressable>
          </ScrollView>

          {onExpand ? (
            <Pressable
              onPress={() => {
                hapticTick();
                setHintDismissed(true);
                onExpand();
              }}
              style={({ pressed }) => [styles.expandBtn, pressed && { opacity: 0.78 }]}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Open full-screen 3D venue seat picker"
            >
              <Ionicons name="expand-outline" size={15} color="#FFFFFF" />
            </Pressable>
          ) : null}
        </View>
      </View>

      {showGestureHint && readyCount > 0 && !hintDismissed && !focusItemId ? (
        <View style={styles.gestureHintWrap} pointerEvents="none">
          <View style={styles.gestureHintPill}>
            <Ionicons name="hand-left-outline" size={12} color="#64B5FF" />
            <Text style={styles.gestureHintText}>Drag to orbit · Tap a section or seat</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: "100%",
    position: "relative",
    backgroundColor: "#08080B",
    overflow: "hidden",
  },
  topOverlay: {
    position: "absolute",
    top: 8,
    left: 8,
    right: 8,
  },
  topBarRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  cameraScroll: {
    flex: 1,
  },
  expandBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(10, 10, 14, 0.84)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
  },
  gestureHintWrap: {
    position: "absolute",
    left: 10,
    right: 10,
    bottom: 10,
    alignItems: "center",
  },
  gestureHintPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(10, 10, 14, 0.82)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.30)",
  },
  gestureHintText: {
    color: "rgba(255, 255, 255, 0.86)",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  cameraBar: {
    gap: 6,
    paddingRight: 16,
  },
  camPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    height: 30,
    borderRadius: 999,
    backgroundColor: "rgba(12, 12, 18, 0.80)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  camPillActive: {
    backgroundColor: "#0A84FF",
    borderColor: "#0A84FF",
  },
  camText: {
    color: "#E2E8F0",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  camTextActive: {
    color: "#FFFFFF",
  },
  lightPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    height: 30,
    borderRadius: 999,
    backgroundColor: "rgba(10, 132, 255, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.42)",
  },
  lightText: {
    color: "#0A84FF",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  loading: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    backgroundColor: "#08080B",
  },
  loadingText: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
});
