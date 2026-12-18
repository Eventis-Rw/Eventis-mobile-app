import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { Venue3DFrame } from "@/components/ticketing/Venue3DFrame";
import type { VenueItem, VenueLayout } from "@/types/venue";
import { hapticTick } from "@/utils/haptics";
import {
  parseVenue3DMessage,
  serializeLayoutFor3D,
  type Venue3DCameraPreset,
  type Venue3DHostMessage,
  type Venue3DLightingMood,
} from "@/utils/venue3dProtocol";
import { buildVenue3DSceneHtml } from "@/utils/venue3dSceneHtml";

interface Venue3DViewportProps {
  layout: VenueLayout;
  selectedIds?: string[];
  onSelectItem?: (item: VenueItem) => void;
  height?: number;
}

const CAMERA_PRESETS: ReadonlyArray<{
  preset: Venue3DCameraPreset;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
}> = [
  { preset: "isometric", label: "3D Angle", icon: "cube-outline" },
  { preset: "stage", label: "Stage", icon: "mic-outline" },
  { preset: "entrance", label: "Entrance", icon: "enter-outline" },
  { preset: "seat_sightline", label: "Seat View", icon: "eye-outline" },
  { preset: "top", label: "Top", icon: "grid-outline" },
];

const LIGHTING_MOODS: ReadonlyArray<{
  mood: Venue3DLightingMood;
  label: string;
}> = [
  { mood: "concert", label: "Club" },
  { mood: "gala", label: "Gala" },
  { mood: "daylight", label: "Bright" },
];

export function Venue3DViewport({
  layout,
  selectedIds = [],
  onSelectItem,
  height = 350,
}: Venue3DViewportProps) {
  const [activeCamera, setActiveCamera] = useState<Venue3DCameraPreset>("isometric");
  const [lightingMood, setLightingMood] = useState<Venue3DLightingMood>("concert");
  const [engineKind, setEngineKind] = useState<"three" | "canvas3d" | null>(null);
  const [outgoingMessage, setOutgoingMessage] = useState<Venue3DHostMessage | null>(null);

  const snapshot = useMemo(
    () => serializeLayoutFor3D(layout, selectedIds, lightingMood),
    [layout, selectedIds, lightingMood],
  );

  // Build HTML once on mount; subsequent updates stream live via postMessage/injectJS
  const [initialHtml] = useState(() => buildVenue3DSceneHtml(snapshot));

  useEffect(() => {
    if (!engineKind) return;
    setOutgoingMessage({ type: "SYNC_LAYOUT", payload: snapshot });
  }, [engineKind, snapshot]);

  const handleSelectCamera = (preset: Venue3DCameraPreset) => {
    hapticTick();
    setActiveCamera(preset);
    setOutgoingMessage({
      type: "SET_CAMERA",
      payload: { preset, targetItemId: selectedIds[0] ?? null },
    });
  };

  const handleCycleLighting = () => {
    hapticTick();
    const idx = LIGHTING_MOODS.findIndex((m) => m.mood === lightingMood);
    const next = LIGHTING_MOODS[(idx + 1) % LIGHTING_MOODS.length].mood;
    setLightingMood(next);
    setOutgoingMessage({ type: "SET_LIGHTING", payload: { mood: next } });
  };

  const handleRawMessage = useCallback(
    (raw: string) => {
      const msg = parseVenue3DMessage(raw);
      if (!msg) return;
      if (msg.type === "SCENE_READY") {
        setEngineKind(msg.engine);
        return;
      }
      if (msg.type === "ITEM_SELECTED") {
        const found = layout.items.find((i) => i.id === msg.itemId);
        if (found) {
          hapticTick();
          onSelectItem?.(found);
        }
      }
    },
    [layout.items, onSelectItem],
  );

  const currentLightingLabel =
    LIGHTING_MOODS.find((m) => m.mood === lightingMood)?.label ?? "Club";

  return (
    <View style={[styles.root, { height }]}>
      <Venue3DFrame
        html={initialHtml}
        outgoingMessage={outgoingMessage}
        onRawMessage={handleRawMessage}
      />

      {/* Top Floating Camera Presets & Lighting Controls */}
      <View style={styles.topOverlay} pointerEvents="box-none">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.cameraBar}
        >
          {CAMERA_PRESETS.map((cam) => {
            const active = activeCamera === cam.preset;
            return (
              <Pressable
                key={cam.preset}
                onPress={() => handleSelectCamera(cam.preset)}
                style={[styles.camPill, active && styles.camPillActive]}
                accessibilityRole="button"
              >
                <Ionicons
                  name={cam.icon}
                  size={12}
                  color={active ? "#141108" : "#E2E8F0"}
                />
                <Text style={[styles.camText, active && styles.camTextActive]}>
                  {cam.label}
                </Text>
              </Pressable>
            );
          })}

          <Pressable
            onPress={handleCycleLighting}
            style={styles.lightPill}
            accessibilityRole="button"
            accessibilityLabel="Switch 3D lighting mood"
          >
            <Ionicons name="sunny-outline" size={12} color="#F5B82E" />
            <Text style={styles.lightText}>{currentLightingLabel}</Text>
          </Pressable>
        </ScrollView>
      </View>

      {/* Engine Status Pill */}
      {engineKind ? (
        <View style={styles.engineBadge} pointerEvents="none">
          <View style={styles.engineDot} />
          <Text style={styles.engineText}>
            {engineKind === "three" ? "WebGL 3D" : "3D Offline"}
          </Text>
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
  cameraBar: {
    gap: 6,
    paddingRight: 16,
  },
  camPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    height: 27,
    borderRadius: 999,
    backgroundColor: "rgba(12, 12, 18, 0.80)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  camPillActive: {
    backgroundColor: "#F5B82E",
    borderColor: "#F5B82E",
  },
  camText: {
    color: "#E2E8F0",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  camTextActive: {
    color: "#141108",
  },
  lightPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    height: 27,
    borderRadius: 999,
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.42)",
  },
  lightText: {
    color: "#F5B82E",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  engineBadge: {
    position: "absolute",
    right: 10,
    bottom: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: "rgba(12, 12, 18, 0.78)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
  },
  engineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#22C55E",
  },
  engineText: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
});
