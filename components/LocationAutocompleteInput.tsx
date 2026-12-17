import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { LocationMapPreview, type MapPinCoords } from "@/components/LocationMapPreview";
import { useOrganiserColors } from "@/hooks/useOrganiserPalette";
import {
  fetchVenueSuggestions,
  formatPlaceSuggestion,
  placeSuggestionIcon,
  resolvePlaceCoords,
  reverseGeocodeCoords,
  type PlaceSuggestion,
} from "@/services/placeSuggestions";

export interface LocationAutocompleteInputProps {
  value: string;
  onChangeText: (value: string) => void;
  onSelectSuggestion?: (suggestion: PlaceSuggestion) => void;
  placeholder?: string;
  colors: ReturnType<typeof useOrganiserColors>;
  /** Shows a live interactive street map directly below the input as the organiser types or pins a venue. */
  showMapPreview?: boolean;
}

const SEARCH_DEBOUNCE_MS = 280;

export function LocationAutocompleteInput({
  value,
  onChangeText,
  onSelectSuggestion,
  placeholder,
  colors,
  showMapPreview = false,
}: LocationAutocompleteInputProps) {
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [open, setOpen] = useState(false);
  const [pinnedCoords, setPinnedCoords] = useState<MapPinCoords | null>(null);
  const [previewCoords, setPreviewCoords] = useState<MapPinCoords | null>(null);
  const [previewLabel, setPreviewLabel] = useState<string>("");
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const reverseAbortRef = useRef<AbortController | null>(null);
  const skipNextSearch = useRef(false);
  const initialGeocodedRef = useRef(false);

  // If the form opens with an existing venue (e.g. Edit Event or restored draft),
  // resolve its map pin once so the organiser immediately sees it on the map.
  useEffect(() => {
    if (!showMapPreview || initialGeocodedRef.current) return;
    const trimmed = value.trim();
    if (trimmed.length < 3 || pinnedCoords) return;
    initialGeocodedRef.current = true;
    const controller = new AbortController();
    void fetchVenueSuggestions(trimmed, controller.signal)
      .then(async (hits) => {
        if (controller.signal.aborted || hits.length === 0) return;
        const first = hits[0]!;
        const resolved = await resolvePlaceCoords(first, controller.signal);
        if (!controller.signal.aborted && resolved) {
          setPinnedCoords(resolved);
          setPreviewLabel(formatPlaceSuggestion(first));
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [showMapPreview, value, pinnedCoords]);

  useEffect(() => {
    if (skipNextSearch.current) {
      skipNextSearch.current = false;
      return;
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    abortRef.current?.abort();
    const query = value.trim();
    if (query.length < 2) {
      setSuggestions([]);
      setPreviewCoords(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    debounceRef.current = setTimeout(() => {
      const controller = new AbortController();
      abortRef.current = controller;
      fetchVenueSuggestions(query, controller.signal)
        .then(async (results) => {
          if (controller.signal.aborted) return;
          setSuggestions(results);
          setOpen(results.length > 0);
          if (showMapPreview && results.length > 0) {
            const top = results[0]!;
            const resolved = await resolvePlaceCoords(top, controller.signal);
            if (!controller.signal.aborted && resolved) {
              setPreviewCoords(resolved);
              setPreviewLabel(formatPlaceSuggestion(top));
            }
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [value, showMapPreview]);

  async function handleSelect(suggestion: PlaceSuggestion) {
    skipNextSearch.current = true;
    setSuggestions([]);
    setOpen(false);
    const formatted = formatPlaceSuggestion(suggestion);
    onChangeText(formatted);
    setPreviewLabel(formatted);
    const resolved = await resolvePlaceCoords(suggestion);
    if (resolved) {
      setPinnedCoords(resolved);
      setPreviewCoords(resolved);
      onSelectSuggestion?.({
        ...suggestion,
        latitude: resolved.latitude,
        longitude: resolved.longitude,
      });
    } else {
      onSelectSuggestion?.(suggestion);
    }
  }

  async function handleUseCurrentLocation() {
    if (locatingGps) return;
    setLocatingGps(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return;
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const coords: MapPinCoords = {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      };
      setPinnedCoords(coords);
      setPreviewCoords(coords);
      setOpen(false);
      setSuggestions([]);
      const rev = await reverseGeocodeCoords(coords.latitude, coords.longitude);
      if (rev) {
        skipNextSearch.current = true;
        const formatted = formatPlaceSuggestion(rev);
        setPreviewLabel(formatted);
        onChangeText(formatted);
        onSelectSuggestion?.(rev);
      } else {
        skipNextSearch.current = true;
        const fallbackText = `${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`;
        setPreviewLabel(fallbackText);
        onChangeText(fallbackText);
        onSelectSuggestion?.({ id: fallbackText, label: fallbackText, secondaryLabel: "", ...coords });
      }
    } catch {
      // Ignore transient GPS timeout.
    } finally {
      setLocatingGps(false);
    }
  }

  function handleAdjustPin(next: MapPinCoords) {
    setPinnedCoords(next);
    setPreviewCoords(next);
    onSelectSuggestion?.({
      id: `${next.latitude},${next.longitude}`,
      label: value,
      secondaryLabel: "",
      ...next,
    });
    reverseAbortRef.current?.abort();
    const controller = new AbortController();
    reverseAbortRef.current = controller;
    void reverseGeocodeCoords(next.latitude, next.longitude, controller.signal)
      .then((rev) => {
        if (controller.signal.aborted || !rev) return;
        skipNextSearch.current = true;
        const formatted = formatPlaceSuggestion(rev);
        setPreviewLabel(formatted);
        onChangeText(formatted);
        onSelectSuggestion?.(rev);
      })
      .catch(() => {});
  }

  const activeMapCoords = previewCoords ?? pinnedCoords;
  const isLivePreview = Boolean(open && previewCoords && previewCoords !== pinnedCoords);

  return (
    <View>
      <View style={[styles.inputRow, { backgroundColor: colors.input, borderColor: colors.border }]}>
        <Ionicons name="location-outline" size={18} color={colors.mutedForeground} />
        <TextInput
          style={[styles.inputText, { color: colors.foreground }]}
          placeholder={placeholder}
          placeholderTextColor={colors.mutedForeground}
          value={value}
          onChangeText={(next) => {
            setPinnedCoords(null);
            onChangeText(next);
          }}
          onFocus={() => setOpen(suggestions.length > 0)}
          onBlur={() => setTimeout(() => setOpen(false), 180)}
        />
        {loading || locatingGps ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : showMapPreview && Platform.OS !== "web" ? (
          <Pressable
            onPress={() => void handleUseCurrentLocation()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Use my current location"
          >
            <Ionicons name="locate-outline" size={18} color={colors.primary} />
          </Pressable>
        ) : null}
      </View>

      {open && suggestions.length > 0 ? (
        <View style={[styles.dropdown, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {suggestions.map((item) => (
            <Pressable
              key={item.id}
              style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
              onPress={() => void handleSelect(item)}
              accessibilityRole="button"
              accessibilityLabel={formatPlaceSuggestion(item)}
            >
              <Ionicons name={placeSuggestionIcon(item.category) as any} size={16} color={colors.primary} />
              <View style={styles.rowText}>
                <Text style={[styles.rowLabel, { color: colors.foreground }]} numberOfLines={1}>
                  {item.label}
                </Text>
                {item.secondaryLabel ? (
                  <Text style={[styles.rowSub, { color: colors.mutedForeground }]} numberOfLines={1}>
                    {item.secondaryLabel}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}

      {showMapPreview && activeMapCoords ? (
        <LocationMapPreview
          coords={activeMapCoords}
          label={previewLabel || value.trim()}
          isPreviewOnly={isLivePreview}
          onAdjustCoords={handleAdjustPin}
          borderColor={colors.border}
          surfaceColor={colors.card}
          textColor={colors.foreground}
          mutedColor={colors.mutedForeground}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  inputText: { flex: 1, fontSize: 15, fontFamily: "Inter_400Regular" },
  dropdown: { marginTop: 6, borderRadius: 12, borderWidth: 1, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 10 },
  rowText: { flex: 1 },
  rowLabel: { fontSize: 14, fontFamily: "Inter_500Medium" },
  rowSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
});
