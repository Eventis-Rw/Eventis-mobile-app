import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import React, { useEffect, useMemo, useState } from "react";
import { Image, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

import { fetchPlaceSuggestions } from "@/services/placeSuggestions";

interface Coords {
  lat: number;
  lng: number;
}

const TILE_SIZE = 256;
const MAP_HEIGHT = 186;
const ZOOM = 16;
const BRAND_INK = "#141108";

const geocodeCache = new Map<string, Coords | null>();

function cacheKeyOf(location: string, city?: string) {
  return `${location.trim().toLowerCase()}|${(city ?? "").trim().toLowerCase()}`;
}

async function resolveVenueCoords(
  location: string,
  city: string | undefined,
  signal: AbortSignal,
): Promise<Coords | null> {
  const trimmedLocation = location.trim();
  if (trimmedLocation.length < 3) return null;

  const key = cacheKeyOf(trimmedLocation, city);
  if (geocodeCache.has(key)) {
    return geocodeCache.get(key) ?? null;
  }

  const trimmedCity = city?.trim() ?? "";
  const candidates = Array.from(
    new Set(
      [
        trimmedCity && !trimmedLocation.toLowerCase().includes(trimmedCity.toLowerCase())
          ? `${trimmedLocation}, ${trimmedCity}`
          : trimmedLocation,
        trimmedLocation,
      ].filter((v) => v.length >= 3),
    ),
  );

  for (const query of candidates) {
    try {
      const results = await fetchPlaceSuggestions(query, signal);
      const hit = results.find(
        (item) =>
          typeof item.latitude === "number" &&
          Number.isFinite(item.latitude) &&
          typeof item.longitude === "number" &&
          Number.isFinite(item.longitude),
      );
      if (hit && hit.latitude !== undefined && hit.longitude !== undefined) {
        const coords = { lat: hit.latitude, lng: hit.longitude };
        geocodeCache.set(key, coords);
        return coords;
      }
    } catch {
      if (signal.aborted) throw new Error("aborted");
    }
  }

  geocodeCache.set(key, null);
  return null;
}

function latLngToStreetTileGrid(lat: number, lng: number, zoom: number) {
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

  const tiles: { key: string; uri: string; col: number; row: number }[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const tx = ((centerX + dx) % n + n) % n;
      const ty = Math.max(0, Math.min(n - 1, centerY + dy));
      // Keyless ArcGIS World Street Map (note {z}/{y}/{x} order) — clean Apple-Maps-like
      // light roads, highway shields & nearby places with zero API key or desktop chrome.
      tiles.push({
        key: `${zoom}-${ty}-${tx}`,
        uri: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${ty}/${tx}`,
        col: dx + 1,
        row: dy + 1,
      });
    }
  }
  return { tiles, fracX, fracY };
}

export function EventLocationMapCard({
  location,
  city,
  fullAddress,
  accentColor,
  onPress,
}: {
  location: string;
  city?: string;
  fullAddress: string;
  accentColor: string;
  onPress: () => void;
}) {
  const [cardWidth, setCardWidth] = useState(340);
  const [coords, setCoords] = useState<Coords | null>(() => {
    const key = cacheKeyOf(location, city);
    return geocodeCache.get(key) ?? null;
  });

  useEffect(() => {
    const key = cacheKeyOf(location, city);
    if (geocodeCache.has(key)) {
      setCoords(geocodeCache.get(key) ?? null);
      return;
    }
    setCoords(null);
    const controller = new AbortController();
    resolveVenueCoords(location, city, controller.signal)
      .then((resolved) => {
        if (!controller.signal.aborted) setCoords(resolved);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCoords(null);
      });
    return () => controller.abort();
  }, [location, city]);

  const tileData = useMemo(
    () => (coords ? latLngToStreetTileGrid(coords.lat, coords.lng, ZOOM) : null),
    [coords],
  );

  const trimmedLocation = location.trim();
  if (!trimmedLocation) return null;

  const primaryVenue = trimmedLocation.split(",")[0]?.trim() || trimmedLocation;
  const secondaryLine =
    fullAddress.trim().toLowerCase() !== primaryVenue.toLowerCase()
      ? fullAddress
      : city?.trim() || "";

  const hasValidMap = Boolean(coords && tileData);
  const handleOpenMap = () => {
    if (Platform.OS !== "web") {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    onPress();
  };
  const gridLeft = tileData
    ? Math.round(cardWidth / 2 - (1 + tileData.fracX) * TILE_SIZE)
    : 0;
  const gridTop = tileData
    ? Math.round(MAP_HEIGHT / 2 - (1 + tileData.fracY) * TILE_SIZE)
    : 0;

  return (
    <View style={styles.section}>
      {/* Open Location header: Location (left) + Open on map (top-right, outside the map) */}
      <View style={styles.headerRow}>
        <Text style={styles.eyebrow}>Location</Text>

        {hasValidMap ? (
          <Pressable
            onPress={handleOpenMap}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Open ${primaryVenue} on map`}
            style={({ pressed }) => [
              styles.topRightAction,
              pressed && { opacity: 0.72 },
            ]}
          >
            <Ionicons name="navigate-outline" size={13} color={accentColor} />
            <Text style={[styles.topRightActionText, { color: accentColor }]}>
              Open on map
            </Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.hairline} />

      <Pressable
        disabled={!hasValidMap}
        onPress={handleOpenMap}
        accessibilityRole={hasValidMap ? "button" : undefined}
        accessibilityLabel={`Open ${primaryVenue} on map`}
        style={({ pressed }) => [
          styles.addressBlock,
          !hasValidMap && styles.addressBlockCompact,
          hasValidMap && pressed && { opacity: 0.8 },
        ]}
      >
        <Text style={styles.venueTitle} numberOfLines={2}>
          {primaryVenue}
        </Text>
        {secondaryLine ? (
          <Text style={styles.venueSubtitle} numberOfLines={1}>
            {secondaryLine}
          </Text>
        ) : null}
      </Pressable>

      {/* Clean Apple-Maps-style rounded map card with nearby places & centered pin (hidden if invalid) */}
      {hasValidMap && tileData ? (
        <Animated.View entering={Platform.OS !== "web" ? FadeIn.duration(260) : undefined}>
          <Pressable
            onPress={handleOpenMap}
            accessibilityRole="button"
            accessibilityLabel={`Open ${primaryVenue} on map`}
            onLayout={(e) => {
              const w = Math.round(e.nativeEvent.layout.width);
              if (w > 0 && w !== cardWidth) setCardWidth(w);
            }}
            style={({ pressed }) => [
              styles.mapCard,
              pressed && { opacity: 0.92, transform: [{ scale: 0.992 }] },
            ]}
          >
            {/* 3x3 clean street map tile grid centered precisely on venue */}
            <View
              pointerEvents="none"
              style={[
                styles.tileGrid,
                {
                  left: gridLeft,
                  top: gridTop,
                  width: TILE_SIZE * 3,
                  height: TILE_SIZE * 3,
                },
              ]}
            >
              {tileData.tiles.map((tile) => (
                <Image
                  key={tile.key}
                  source={{ uri: tile.uri }}
                  style={[
                    styles.tile,
                    {
                      left: tile.col * TILE_SIZE,
                      top: tile.row * TILE_SIZE,
                    },
                  ]}
                  resizeMode="cover"
                />
              ))}
            </View>

            {/* Centered white-ringed pin + bold venue label directly beneath (matches reference) */}
            <View pointerEvents="none" style={styles.pinOverlay}>
              <View style={styles.pinWrap}>
                <View style={styles.pinOuterRing}>
                  <View style={[styles.pinInnerCircle, { backgroundColor: accentColor }]}>
                    <Ionicons name="location" size={16} color={BRAND_INK} />
                  </View>
                </View>
                <View style={styles.pinTail} />
              </View>
              <Text style={styles.pinCaption} numberOfLines={2}>
                {primaryVenue}
              </Text>
            </View>
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 0,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  eyebrow: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  topRightAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  topRightActionText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    marginBottom: 12,
  },
  addressBlock: {
    gap: 3,
    marginBottom: 14,
  },
  addressBlockCompact: {
    marginBottom: 0,
  },
  venueTitle: {
    color: "#FFFFFF",
    fontSize: 18,
    lineHeight: 23,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: -0.25,
  },
  venueSubtitle: {
    color: "rgba(255, 255, 255, 0.68)",
    fontSize: 13.5,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
  },
  mapCard: {
    width: "100%",
    height: MAP_HEIGHT,
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: "#EEF0EA",
    position: "relative",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
  },
  tileGrid: {
    position: "absolute",
  },
  tile: {
    position: "absolute",
    width: TILE_SIZE,
    height: TILE_SIZE,
  },
  pinOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    paddingTop: 10,
    gap: 3,
  },
  pinWrap: {
    alignItems: "center",
  },
  pinOuterRing: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.26,
    shadowRadius: 6,
    elevation: 6,
  },
  pinInnerCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  pinTail: {
    width: 8,
    height: 8,
    backgroundColor: "#FFFFFF",
    transform: [{ rotate: "45deg" }],
    marginTop: -5,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 3,
  },
  pinCaption: {
    color: "#18181B",
    fontSize: 12.5,
    lineHeight: 16,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
    textShadowColor: "rgba(255, 255, 255, 0.98)",
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 4,
  },
});
