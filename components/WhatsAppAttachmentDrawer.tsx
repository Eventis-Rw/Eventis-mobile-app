import { Ionicons } from "@expo/vector-icons";
import * as MediaLibrary from "expo-media-library/legacy";
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import type { ChatAction } from "@/components/ChatActionSheet";
import type { PreviewMediaItem } from "@/components/MediaPreviewModal";
import { BlurredSheetSurface, type BlurTargetRef } from "@/components/BlurredSheet";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useChatColors } from "@/hooks/useChatColors";

type RecentMediaAsset = Awaited<
  ReturnType<typeof MediaLibrary.getAssetsAsync>
>["assets"][number];

function formatSec(durationSec?: number) {
  if (!durationSec || durationSec <= 0) return "0:00";
  const rounded = Math.max(1, Math.round(durationSec));
  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, "0")}`;
}

export interface FeaturedDrawerAction {
  label: string;
  subtitle: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  iconBg: string;
  iconColor?: string;
  onPress: () => void;
}

/**
 * WhatsApp-style inline attachment drawer docked below the chat composer:
 * - Optional featured hero cards on top (e.g. Poll & List in group chats).
 * - Displays attachment shortcuts in a clean column/row grid (no horizontal scroll).
 * - Shows recent saved photos/videos underneath (multi-select up to 8).
 */
export function WhatsAppAttachmentDrawer({
  visible,
  actions,
  featuredActions,
  hubAction,
  maxSelection = 8,
  allowVideos = true,
  accentColor,
  blurTarget,
  onOpenFullGallery,
  onConfirmAssets,
  onClose,
}: {
  visible: boolean;
  actions: ChatAction[];
  featuredActions?: FeaturedDrawerAction[];
  hubAction?: { label: string; count: number; onPress: () => void };
  maxSelection?: number;
  allowVideos?: boolean;
  accentColor?: string;
  /** Optional sibling BlurTargetView ref for safe Android blur when docked inline. */
  blurTarget?: BlurTargetRef | null;
  onOpenCamera?: () => void;
  onOpenFullGallery: () => void;
  onSwitchToKeyboard?: () => void;
  onConfirmAssets: (items: PreviewMediaItem[]) => void;
  onClose: () => void;
}) {
  const colors = useChatColors();
  const accent = accentColor ?? colors.primary;
  const insets = useAppSafeAreaInsets();
  const [assets, setAssets] = useState<RecentMediaAsset[]>([]);
  const [loading, setLoading] = useState(false);
  const [permissionState, setPermissionState] = useState<
    "unknown" | "granted" | "denied"
  >("unknown");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [resolving, setResolving] = useState(false);

  const loadRecentPhotos = useCallback(
    async (requestIfNeeded: boolean) => {
      if (Platform.OS === "web") {
        setPermissionState("denied");
        return;
      }
      try {
        setLoading(true);
        const granular: MediaLibrary.GranularPermission[] = allowVideos
          ? ["photo", "video"]
          : ["photo"];
        const current = await MediaLibrary.getPermissionsAsync(false, granular);
        let granted = current.granted;
        if (!granted && requestIfNeeded) {
          const asked = await MediaLibrary.requestPermissionsAsync(false, granular);
          granted = asked.granted;
        }
        if (!granted) {
          setPermissionState("denied");
          setAssets([]);
          return;
        }
        setPermissionState("granted");
        const page = await MediaLibrary.getAssetsAsync({
          first: 24,
          mediaType: allowVideos ? ["photo", "video"] : ["photo"],
          sortBy: ["creationTime"],
        });
        setAssets(page.assets);
      } catch {
        setPermissionState("denied");
        setAssets([]);
      } finally {
        setLoading(false);
      }
    },
    [allowVideos],
  );

  // Defer MediaStore lookup slightly so the drawer renders instantaneously on Android
  // even while the soft keyboard is collapsing.
  useEffect(() => {
    if (!visible) {
      setSelectedIds([]);
      return;
    }
    const timer = setTimeout(() => {
      void loadRecentPhotos(permissionState === "unknown");
    }, 120);
    return () => clearTimeout(timer);
  }, [visible, loadRecentPhotos, permissionState]);

  if (!visible) return null;

  const toggleSelect = (assetId: string) => {
    setSelectedIds((current) => {
      if (current.includes(assetId)) {
        return current.filter((id) => id !== assetId);
      }
      if (current.length >= maxSelection) return current;
      return [...current, assetId];
    });
  };

  const handleConfirmSelected = async () => {
    if (!selectedIds.length || resolving) return;
    setResolving(true);
    try {
      const picked = selectedIds
        .map((id) => assets.find((a) => a.id === id))
        .filter((a): a is RecentMediaAsset => Boolean(a));
      const resolved: PreviewMediaItem[] = [];
      for (const asset of picked) {
        let localUri = asset.uri;
        try {
          const info = await MediaLibrary.getAssetInfoAsync(asset.id);
          if (info.localUri) localUri = info.localUri;
        } catch {
          // Fall back to asset.uri if localUri lookup fails.
        }
        const isVideo = asset.mediaType === "video";
        resolved.push({
          kind: isVideo ? "video" : "image",
          uri: localUri,
          mimeType: isVideo ? "video/mp4" : "image/jpeg",
          fileName:
            asset.filename ||
            `${isVideo ? "video" : "photo"}-${Date.now()}.${isVideo ? "mp4" : "jpg"}`,
          durationMs:
            isVideo && asset.duration ? Math.round(asset.duration * 1000) : undefined,
          width: asset.width,
          height: asset.height,
        });
      }
      if (resolved.length > 0) {
        setSelectedIds([]);
        onClose();
        onConfirmAssets(resolved);
      }
    } finally {
      setResolving(false);
    }
  };

  return (
    <BlurredSheetSurface
      blurTarget={blurTarget}
      swipeToDismiss={false}
      style={[
        styles.drawer,
        {
          paddingBottom: Math.max(insets.bottom, 10) + 6,
        },
      ]}
    >
      {/* 0. Featured Group Tools Hero Cards (Poll & List) */}
      {featuredActions && featuredActions.length > 0 ? (
        <View style={styles.featuredSection}>
          <View style={styles.featuredRow}>
            {featuredActions.map((item, idx) => (
              <Pressable
                key={`${item.label}-${idx}`}
                onPress={() => {
                  onClose();
                  item.onPress();
                }}
                accessibilityRole="button"
                accessibilityLabel={`${item.label}. ${item.subtitle}`}
                style={({ pressed }) => [
                  styles.featuredCard,
                  {
                    backgroundColor: colors.isDark
                      ? "rgba(255, 255, 255, 0.06)"
                      : "rgba(15, 23, 42, 0.05)",
                    borderColor: colors.isDark
                      ? "rgba(255, 255, 255, 0.11)"
                      : "rgba(15, 23, 42, 0.09)",
                    opacity: pressed ? 0.78 : 1,
                    transform: [{ scale: pressed ? 0.97 : 1 }],
                  },
                ]}
              >
                <View
                  style={[
                    styles.featuredIconCircle,
                    { backgroundColor: item.iconBg },
                  ]}
                >
                  <Ionicons
                    name={item.icon}
                    size={20}
                    color={item.iconColor ?? "#FFFFFF"}
                  />
                </View>
                <View style={styles.featuredCopy}>
                  <Text
                    numberOfLines={1}
                    style={[styles.featuredTitle, { color: colors.foreground }]}
                  >
                    {item.label}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.featuredSub,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    {item.subtitle}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>

          {hubAction && hubAction.count > 0 ? (
            <Pressable
              onPress={() => {
                onClose();
                hubAction.onPress();
              }}
              accessibilityRole="button"
              accessibilityLabel={`${hubAction.label} (${hubAction.count})`}
              style={({ pressed }) => [
                styles.hubRow,
                {
                  backgroundColor: colors.isDark
                    ? "rgba(245, 184, 46, 0.10)"
                    : "rgba(245, 184, 46, 0.12)",
                  borderColor: "rgba(245, 184, 46, 0.28)",
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <Ionicons name="layers-outline" size={16} color={accent} />
              <Text
                numberOfLines={1}
                style={[styles.hubRowText, { color: colors.foreground }]}
              >
                {hubAction.label} · {hubAction.count}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={15}
                color={colors.mutedForeground}
              />
            </Pressable>
          ) : null}

          <View style={[styles.divider, { backgroundColor: colors.border, marginHorizontal: 0 }]} />
        </View>
      ) : null}

      {/* 1. Attachment Shortcuts Grid (columns & rows, no horizontal scroll) */}
      <View style={styles.shortcutGrid}>
        {actions.map((action, index) => (
          <Pressable
            key={`${action.label}-${index}`}
            onPress={() => {
              onClose();
              action.onPress();
            }}
            accessibilityRole="button"
            accessibilityLabel={action.label}
            style={({ pressed }) => [
              styles.shortcutItem,
              {
                width:
                  actions.length <= 5
                    ? (`${100 / Math.max(actions.length, 1)}%` as `${number}%`)
                    : actions.length === 6
                      ? "33.33%"
                      : "25%",
                opacity: pressed ? 0.72 : 1,
                transform: [{ scale: pressed ? 0.94 : 1 }],
              },
            ]}
          >
            <View
              style={[
                styles.shortcutCircle,
                {
                  backgroundColor: action.iconBg ?? accent,
                },
              ]}
            >
              <Ionicons
                name={action.icon}
                size={21}
                color={action.iconColor ?? "#FFFFFF"}
              />
            </View>
            <Text
              numberOfLines={1}
              style={[styles.shortcutLabel, { color: colors.foreground }]}
            >
              {action.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={[styles.divider, { backgroundColor: colors.border }]} />

      {/* 2. Recent Photos Header UNDERNEATH */}
      <View style={styles.headerRow}>
        <Text
          style={[
            styles.headerTitle,
            {
              color:
                selectedIds.length > 0 ? accent : colors.mutedForeground,
            },
          ]}
        >
          {selectedIds.length > 0
            ? `${selectedIds.length} selected`
            : allowVideos
              ? "Recent photos & videos"
              : "Recent photos"}
        </Text>

        {selectedIds.length > 0 ? (
          <View style={styles.headerActions}>
            <Pressable
              onPress={() => setSelectedIds([])}
              disabled={resolving}
              hitSlop={8}
              style={styles.headerLinkBtn}
            >
              <Text
                style={[
                  styles.headerLinkText,
                  { color: colors.mutedForeground },
                ]}
              >
                Clear
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void handleConfirmSelected()}
              disabled={resolving}
              accessibilityRole="button"
              accessibilityLabel={`Preview ${selectedIds.length} selected items`}
              style={({ pressed }) => [
                styles.nextPillBtn,
                {
                  backgroundColor: accent,
                  opacity: resolving ? 0.65 : pressed ? 0.8 : 1,
                },
              ]}
            >
              {resolving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Text style={styles.nextPillText}>
                    Next ({selectedIds.length})
                  </Text>
                  <Ionicons name="arrow-forward" size={14} color="#FFFFFF" />
                </>
              )}
            </Pressable>
          </View>
        ) : null}
      </View>

      {/* 3. Recent Saved Images Strip ONLY (no Camera tile) */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.photoStrip}
        keyboardShouldPersistTaps="handled"
      >
        {loading && assets.length === 0 ? (
          <View style={styles.loadingTile}>
            <ActivityIndicator size="small" color={accent} />
          </View>
        ) : permissionState === "denied" ? (
          <Pressable
            onPress={() => void loadRecentPhotos(true)}
            accessibilityRole="button"
            accessibilityLabel="Allow photo access"
            style={[
              styles.permTile,
              {
                backgroundColor: colors.secondary,
                borderColor: colors.border,
              },
            ]}
          >
            <Ionicons name="images-outline" size={20} color={accent} />
            <Text style={[styles.permTitle, { color: colors.foreground }]}>
              Show recent photos
            </Text>
            <Text
              style={[styles.permSub, { color: colors.mutedForeground }]}
              numberOfLines={1}
            >
              Tap to allow photo library access
            </Text>
          </Pressable>
        ) : assets.length === 0 ? (
          <Pressable
            onPress={() => {
              onClose();
              onOpenFullGallery();
            }}
            accessibilityRole="button"
            accessibilityLabel="Browse photos"
            style={[
              styles.permTile,
              {
                backgroundColor: colors.secondary,
                borderColor: colors.border,
              },
            ]}
          >
            <Ionicons name="images-outline" size={20} color={accent} />
            <Text style={[styles.permTitle, { color: colors.foreground }]}>
              No recent photos found
            </Text>
            <Text
              style={[styles.permSub, { color: colors.mutedForeground }]}
              numberOfLines={1}
            >
              Tap to open your photo library
            </Text>
          </Pressable>
        ) : (
          assets.map((asset) => {
            const selectedOrder = selectedIds.indexOf(asset.id);
            const isSelected = selectedOrder >= 0;
            const isVideo = asset.mediaType === "video";
            return (
              <Pressable
                key={asset.id}
                onPress={() => toggleSelect(asset.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isSelected }}
                accessibilityLabel={isVideo ? "Recent video" : "Recent photo"}
                style={[
                  styles.photoTile,
                  {
                    backgroundColor: colors.secondary,
                    borderColor: isSelected ? accent : colors.border,
                    borderWidth: isSelected ? 2 : StyleSheet.hairlineWidth,
                  },
                ]}
              >
                <Image
                  source={{ uri: asset.uri }}
                  style={StyleSheet.absoluteFill}
                  resizeMode="cover"
                />
                {isSelected ? <View style={styles.selectedScrim} /> : null}
                <View
                  style={[
                    styles.selectBadge,
                    isSelected
                      ? { backgroundColor: accent, borderColor: "#FFFFFF" }
                      : {
                          backgroundColor: "rgba(0,0,0,0.34)",
                          borderColor: "rgba(255,255,255,0.85)",
                        },
                  ]}
                >
                  {isSelected ? (
                    <Text style={styles.selectBadgeNum}>{selectedOrder + 1}</Text>
                  ) : null}
                </View>
                {isVideo ? (
                  <View style={styles.videoTag}>
                    <Ionicons name="videocam" size={10} color="#FFFFFF" />
                    <Text style={styles.videoTagText}>
                      {formatSec(asset.duration)}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </BlurredSheetSurface>
  );
}

const styles = StyleSheet.create({
  drawer: {
    width: "100%",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    gap: 10,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    gap: 8,
  },
  headerTitle: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerLinkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  headerLinkText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  nextPillBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  nextPillText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  photoStrip: {
    paddingHorizontal: 12,
    gap: 8,
    alignItems: "center",
  },
  loadingTile: {
    width: 82,
    height: 82,
    alignItems: "center",
    justifyContent: "center",
  },
  permTile: {
    height: 82,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: "center",
    gap: 3,
    minWidth: 195,
  },
  permTitle: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  permSub: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  photoTile: {
    width: 82,
    height: 82,
    borderRadius: 12,
    overflow: "hidden",
  },
  selectedScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.18)",
  },
  selectBadge: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 21,
    height: 21,
    borderRadius: 10.5,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  selectBadgeNum: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  videoTag: {
    position: "absolute",
    left: 5,
    bottom: 5,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "rgba(0,0,0,0.62)",
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 6,
  },
  videoTagText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
    fontVariant: ["tabular-nums"],
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 12,
  },
  featuredSection: {
    paddingHorizontal: 14,
    paddingTop: 2,
    gap: 10,
  },
  featuredRow: {
    flexDirection: "row",
    gap: 10,
  },
  featuredCard: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  featuredIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  featuredCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  featuredTitle: {
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  featuredSub: {
    fontSize: 11.5,
    fontFamily: "Inter_400Regular",
  },
  hubRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  hubRowText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  shortcutGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 10,
    paddingTop: 2,
    rowGap: 12,
  },
  shortcutItem: {
    alignItems: "center",
    paddingHorizontal: 4,
    gap: 5,
  },
  shortcutCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  shortcutLabel: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    textAlign: "center",
  },
});
