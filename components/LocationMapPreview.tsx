import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import React, { useMemo, useRef, useState } from "react";
import {
  Image,
  Linking,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

const TILE_SIZE = 256;
const MAP_HEIGHT = 196;
const MIN_ZOOM = 13;
const MAX_ZOOM = 18;

export interface MapPinCoords {
  latitude: number;
  longitude: number;
}

function tileUrlsFor(zoom: number, tx: number, ty: number): string[] {
  const sub = ["a", "b", "c", "d"][(tx + ty) & 3];
  return [
    `https://tile.openstreetmap.org/${zoom}/${tx}/${ty}.png`,
    `https://${sub}.basemaps.cartocdn.com/rastertiles/voyager/${zoom}/${tx}/${ty}@2x.png`,
    `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${ty}/${tx}`,
  ];
}

function PreviewMapTile({
  urls,
  left,
  top,
}: {
  urls: string[];
  left: number;
  top: number;
}) {
  const [providerIdx, setProviderIdx] = useState(0);
  const uri = urls[Math.min(providerIdx, urls.length - 1)];
  return (
    <Image
      source={{
        uri,
        headers: uri.includes("openstreetmap.org")
          ? { "User-Agent": "EventisMobile/1.0 (https://eventis.rw)" }
          : undefined,
      }}
      onError={() => {
        setProviderIdx((idx) => (idx + 1 < urls.length ? idx + 1 : idx));
      }}
      style={[styles.tile, { left, top }]}
      resizeMode="cover"
    />
  );
}

function latLngToTileGrid(lat: number, lng: number, zoom: number) {
  const n = 2 ** zoom;
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const exactX = ((lng + 180) / 360) * n;
  const exactY =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;

  const centerX = Math.floor(exactX);
  const centerY = Math.floor(exactY);
  const fracX = exactX - centerX;
  const fracY = exactY - centerY;

  const tiles: { key: string; urls: string[]; col: number; row: number }[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const tx = (((centerX + dx) % n) + n) % n;
      const ty = Math.max(0, Math.min(n - 1, centerY + dy));
      tiles.push({
        key: `${zoom}-${ty}-${tx}`,
        urls: tileUrlsFor(zoom, tx, ty),
        col: dx + 1,
        row: dy + 1,
      });
    }
  }
  return { tiles, fracX, fracY };
}

function shiftCoordsByPixels(
  lat: number,
  lng: number,
  dxPx: number,
  dyPx: number,
  zoom: number,
): MapPinCoords {
  const worldPx = TILE_SIZE * 2 ** zoom;
  const rad = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
  const x = ((lng + 180) / 360) * worldPx - dxPx;
  const y =
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * worldPx - dyPx;

  const nextLng = (x / worldPx) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / worldPx;
  const nextLat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return {
    latitude: Math.max(-85, Math.min(85, nextLat)),
    longitude: ((((nextLng + 180) % 360) + 360) % 360) - 180,
  };
}

export interface LocationMapPreviewProps {
  coords: MapPinCoords;
  label: string;
  isPreviewOnly?: boolean;
  onAdjustCoords?: (coords: MapPinCoords) => void;
  borderColor: string;
  surfaceColor: string;
  textColor: string;
  mutedColor: string;
}

/**
 * Live interactive street-map preview shown directly beneath the Venue / Address
 * field while creating an event:
 * - Updates immediately as the organiser types or picks a suggestion
 * - Supports drag-to-fine-tune the pin, zoom in/out, and 1-tap verification in Google Maps
 */
export function LocationMapPreview({
  coords,
  label,
  isPreviewOnly = false,
  onAdjustCoords,
  borderColor,
  surfaceColor,
  textColor,
  mutedColor,
}: LocationMapPreviewProps) {
  const [mapWidth, setMapWidth] = useState(320);
  const [zoom, setZoom] = useState(15);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const coordsRef = useRef(coords);
  const zoomRef = useRef(zoom);
  const onAdjustRef = useRef(onAdjustCoords);
  coordsRef.current = coords;
  zoomRef.current = zoom;
  onAdjustRef.current = onAdjustCoords;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, g) =>
          Boolean(onAdjustRef.current) && (Math.abs(g.dx) > 6 || Math.abs(g.dy) > 6),
        onPanResponderMove: (_, g) => {
          setDragOffset({ x: g.dx, y: g.dy });
        },
        onPanResponderRelease: (_, g) => {
          setDragOffset({ x: 0, y: 0 });
          if (!onAdjustRef.current || (Math.abs(g.dx) < 4 && Math.abs(g.dy) < 4)) return;
          const next = shiftCoordsByPixels(
            coordsRef.current.latitude,
            coordsRef.current.longitude,
            g.dx,
            g.dy,
            zoomRef.current,
          );
          if (Platform.OS !== "web") {
            void Haptics.selectionAsync();
          }
          onAdjustRef.current(next);
        },
        onPanResponderTerminate: () => {
          setDragOffset({ x: 0, y: 0 });
        },
      }),
    [],
  );

  const tileData = useMemo(
    () => latLngToTileGrid(coords.latitude, coords.longitude, zoom),
    [coords.latitude, coords.longitude, zoom],
  );

  const gridLeft = Math.round(mapWidth / 2 - (1 + tileData.fracX) * TILE_SIZE + dragOffset.x);
  const gridTop = Math.round(MAP_HEIGHT / 2 - (1 + tileData.fracY) * TILE_SIZE + dragOffset.y);

  const openInGoogleMaps = () => {
    if (Platform.OS !== "web") {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    const q = `${coords.latitude.toFixed(6)},${coords.longitude.toFixed(6)}`;
    const url =
      Platform.OS === "ios"
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`
        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
    void Linking.openURL(url).catch(() => {});
  };

  return (
    <View style={[styles.card, { borderColor, backgroundColor: surfaceColor }]}>
      <View
        style={styles.mapFrame}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          if (w > 0) setMapWidth(w);
        }}
        {...panResponder.panHandlers}
      >
        <View style={[styles.tileGrid, { left: gridLeft, top: gridTop }]}>
          {tileData.tiles.map((tile) => (
            <PreviewMapTile
              key={tile.key}
              urls={tile.urls}
              left={tile.col * TILE_SIZE}
              top={tile.row * TILE_SIZE}
            />
          ))}
        </View>

        {/* Centered Eventis Gold Location Pin */}
        <View pointerEvents="none" style={styles.pinWrap}>
          <View style={styles.pinHalo} />
          <View style={styles.pinBadge}>
            <Ionicons name="location" size={18} color="#141108" />
          </View>
          <View style={styles.pinStem} />
        </View>

        {/* Top-left live status badge */}
        <View pointerEvents="none" style={styles.statusPill}>
          <View style={styles.statusDot} />
          <Text style={styles.statusText}>
            {isPreviewOnly ? "Live preview" : "Pinned location"}
          </Text>
        </View>

        {/* Right zoom controls */}
        <View style={styles.zoomCol}>
          <Pressable
            onPress={() => setZoom((z) => Math.min(MAX_ZOOM, z + 1))}
            style={({ pressed }) => [styles.zoomBtn, pressed && { opacity: 0.78 }]}
            accessibilityRole="button"
            accessibilityLabel="Zoom in map"
          >
            <Ionicons name="add" size={17} color="#FFFFFF" />
          </Pressable>
          <Pressable
            onPress={() => setZoom((z) => Math.max(MIN_ZOOM, z - 1))}
            style={({ pressed }) => [styles.zoomBtn, pressed && { opacity: 0.78 }]}
            accessibilityRole="button"
            accessibilityLabel="Zoom out map"
          >
            <Ionicons name="remove" size={17} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>

      <View style={styles.footer}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[styles.footerVenue, { color: textColor }]} numberOfLines={1}>
            {label || "Selected venue"}
          </Text>
          <Text style={[styles.footerCoords, { color: mutedColor }]} numberOfLines={1}>
            {coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)} · Drag map to fine-tune pin
          </Text>
        </View>
        <Pressable
          onPress={openInGoogleMaps}
          style={({ pressed }) => [styles.gmapsBtn, pressed && { opacity: 0.8 }]}
          accessibilityRole="button"
          accessibilityLabel="Open location in Google Maps"
        >
          <Ionicons name="map-outline" size={14} color="#141108" />
          <Text style={styles.gmapsBtnText}>Google Maps</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 10,
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  mapFrame: {
    width: "100%",
    height: MAP_HEIGHT,
    overflow: "hidden",
    backgroundColor: "#E5E7EB",
    position: "relative",
  },
  tileGrid: {
    position: "absolute",
    width: TILE_SIZE * 3,
    height: TILE_SIZE * 3,
  },
  tile: {
    position: "absolute",
    width: TILE_SIZE,
    height: TILE_SIZE,
  },
  pinWrap: {
    position: "absolute",
    left: "50%",
    top: "50%",
    marginLeft: -18,
    marginTop: -38,
    width: 36,
    height: 44,
    alignItems: "center",
    justifyContent: "flex-end",
  },
  pinHalo: {
    position: "absolute",
    bottom: 0,
    width: 24,
    height: 10,
    borderRadius: 12,
    backgroundColor: "rgba(20, 17, 8, 0.28)",
  },
  pinBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#F5B82E",
    borderWidth: 2.5,
    borderColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  pinStem: {
    width: 3,
    height: 8,
    backgroundColor: "#141108",
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
    marginTop: -1,
  },
  statusPill: {
    position: "absolute",
    top: 10,
    left: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(12, 12, 16, 0.82)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#F5B82E",
  },
  statusText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  zoomCol: {
    position: "absolute",
    right: 10,
    top: 10,
    gap: 6,
  },
  zoomBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: "rgba(12, 12, 16, 0.82)",
    alignItems: "center",
    justifyContent: "center",
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  footerVenue: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  footerCoords: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  gmapsBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#F5B82E",
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
  },
  gmapsBtnText: {
    color: "#141108",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
});
