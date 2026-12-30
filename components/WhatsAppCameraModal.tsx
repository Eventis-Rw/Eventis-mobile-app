import { Ionicons } from "@expo/vector-icons";
import {
  CameraView,
  useCameraPermissions,
  useMicrophonePermissions,
  type CameraMode,
  type CameraType,
  type FlashMode,
} from "expo-camera";
import { LinearGradient } from "expo-linear-gradient";
import * as MediaLibrary from "expo-media-library/legacy";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import type { PreviewMediaItem } from "@/components/MediaPreviewModal";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";

type RecentMediaAsset = Awaited<
  ReturnType<typeof MediaLibrary.getAssetsAsync>
>["assets"][number];

function formatDuration(sec?: number) {
  if (!sec || sec <= 0) return "0:00";
  const rounded = Math.max(1, Math.round(sec));
  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, "0")}`;
}

/**
 * WhatsApp-style full-screen camera + gallery experience:
 * - Full-bleed live camera viewfinder (photo & video capture, flash toggle, front/back flip)
 * - Horizontal recent-gallery photo/video strip right above the shutter (tap to multi-select)
 * - Bottom-left gallery thumbnail shortcut to open the full device gallery picker
 */
export function WhatsAppCameraModal({
  visible,
  allowVideos = true,
  isDemoMode = false,
  maxSelection = 8,
  accentColor = "#0A84FF",
  onCaptureOrSelect,
  onOpenFullGallery,
  onFallbackSystemCamera,
  onRecordingStateChange,
  onClose,
}: {
  visible: boolean;
  allowVideos?: boolean;
  isDemoMode?: boolean;
  maxSelection?: number;
  accentColor?: string;
  onCaptureOrSelect: (items: PreviewMediaItem[]) => void;
  onOpenFullGallery: () => void;
  onFallbackSystemCamera?: () => void;
  onRecordingStateChange?: (recording: boolean) => void;
  onClose: () => void;
}) {
  const insets = useAppSafeAreaInsets();
  const cameraRef = useRef<CameraView | null>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [micPermission, requestMicPermission] = useMicrophonePermissions();

  const [facing, setFacing] = useState<CameraType>("back");
  const [flash, setFlash] = useState<FlashMode>("off");
  const [captureMode, setCaptureMode] = useState<CameraMode>("picture");
  const [cameraReady, setCameraReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [assets, setAssets] = useState<RecentMediaAsset[]>([]);
  const [loadingGallery, setLoadingGallery] = useState(false);
  const [galleryPerm, setGalleryPerm] = useState<"unknown" | "granted" | "denied">("unknown");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [resolving, setResolving] = useState(false);

  const loadRecentGallery = useCallback(
    async (requestIfNeeded: boolean) => {
      if (Platform.OS === "web") {
        setGalleryPerm("denied");
        return;
      }
      try {
        setLoadingGallery(true);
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
          setGalleryPerm("denied");
          setAssets([]);
          return;
        }
        setGalleryPerm("granted");
        const page = await MediaLibrary.getAssetsAsync({
          first: 30,
          mediaType: allowVideos ? ["photo", "video"] : ["photo"],
          sortBy: ["creationTime"],
        });
        setAssets(page.assets);
      } catch {
        setGalleryPerm("denied");
        setAssets([]);
      } finally {
        setLoadingGallery(false);
      }
    },
    [allowVideos],
  );

  const askedCameraPermRef = useRef(false);
  const recordingStartAtRef = useRef<number>(0);
  const recordingCancelledRef = useRef(false);

  // Request camera permission & load gallery strip when modal opens
  useEffect(() => {
    if (!visible) {
      askedCameraPermRef.current = false;
      recordingCancelledRef.current = false;
      setSelectedIds([]);
      setRecording(false);
      setRecordingSec(0);
      setCapturing(false);
      setCameraReady(false);
      setCameraError(null);
      setCaptureMode("picture");
      return;
    }

    if (
      Platform.OS !== "web" &&
      !askedCameraPermRef.current &&
      cameraPermission &&
      !cameraPermission.granted &&
      cameraPermission.canAskAgain
    ) {
      askedCameraPermRef.current = true;
      void requestCameraPermission().catch(() => {});
    }
    void loadRecentGallery(galleryPerm === "unknown");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Live recording timer
  useEffect(() => {
    if (!recording) {
      setRecordingSec(0);
      return;
    }
    const timer = setInterval(() => {
      setRecordingSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [recording]);

  const cycleFlash = () => {
    setFlash((prev) => (prev === "off" ? "on" : prev === "on" ? "auto" : "off"));
  };

  const toggleFacing = () => {
    if (recording) return;
    setCameraReady(false);
    setFacing((prev) => (prev === "back" ? "front" : "back"));
  };

  const handleClose = () => {
    if (recording) {
      recordingCancelledRef.current = true;
      try {
        cameraRef.current?.stopRecording();
      } catch {
        // Ignore stop errors on dismiss.
      }
      setRecording(false);
      onRecordingStateChange?.(false);
    }
    onClose();
  };

  const handleTakePhoto = async () => {
    if (!cameraRef.current || !cameraReady || capturing || recording) return;
    setCapturing(true);
    setCameraError(null);
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: isDemoMode ? 0.35 : 0.8,
        base64: isDemoMode,
      });
      if (!photo?.uri) return;
      const uri =
        isDemoMode && photo.base64
          ? `data:image/jpeg;base64,${photo.base64}`
          : photo.uri;
      const item: PreviewMediaItem = {
        kind: "image",
        uri,
        mimeType: "image/jpeg",
        fileName: `photo-${Date.now()}.jpg`,
        width: photo.width,
        height: photo.height,
      };
      onClose();
      onCaptureOrSelect([item]);
    } catch {
      setCameraError("Could not take photo. Please try again.");
    } finally {
      setCapturing(false);
    }
  };

  const handleToggleVideoRecord = async () => {
    if (!cameraRef.current || !cameraReady || !allowVideos) return;
    if (recording) {
      try {
        cameraRef.current.stopRecording();
      } catch {
        setRecording(false);
        onRecordingStateChange?.(false);
      }
      return;
    }

    setCameraError(null);
    if (!micPermission?.granted) {
      const asked = await requestMicPermission();
      if (!asked.granted) {
        setCameraError("Allow microphone access to record videos with audio.");
        return;
      }
    }

    recordingCancelledRef.current = false;
    recordingStartAtRef.current = Date.now();
    setRecording(true);
    onRecordingStateChange?.(true);
    try {
      const recorded = await cameraRef.current.recordAsync({
        maxDuration: 60,
      });
      if (recordingCancelledRef.current) {
        return;
      }
      if (recorded?.uri) {
        const elapsedMs = Math.max(1000, Date.now() - recordingStartAtRef.current);
        const item: PreviewMediaItem = {
          kind: "video",
          uri: recorded.uri,
          mimeType: "video/mp4",
          fileName: `video-${Date.now()}.mp4`,
          durationMs: elapsedMs,
        };
        onClose();
        onCaptureOrSelect([item]);
      }
    } catch {
      setCameraError("Could not record video. Please try again.");
    } finally {
      setRecording(false);
      onRecordingStateChange?.(false);
    }
  };

  const handleShutterPress = () => {
    if (captureMode === "video" && allowVideos) {
      void handleToggleVideoRecord();
    } else {
      void handleTakePhoto();
    }
  };

  const toggleSelectAsset = (assetId: string) => {
    if (recording || resolving) return;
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
          // Keep asset.uri fallback.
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
        onCaptureOrSelect(resolved);
      }
    } finally {
      setResolving(false);
    }
  };

  const handleOpenGalleryPicker = () => {
    if (recording) return;
    onClose();
    setTimeout(() => {
      onOpenFullGallery();
    }, 120);
  };

  const latestThumbUri = assets[0]?.uri;
  const flashIconName =
    flash === "on"
      ? "flash"
      : flash === "auto"
        ? "flash-outline"
        : "flash-off-outline";

  return (
    <Modal
      visible={visible}
      animationType="slide"
      statusBarTranslucent
      presentationStyle="fullScreen"
      onRequestClose={handleClose}
    >
      <View style={styles.root}>
        {/* Full-screen Live Camera Viewfinder */}
        {Platform.OS !== "web" && cameraPermission?.granted ? (
          <CameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing={facing}
            flash={flash}
            mode={captureMode}
            mirror={facing === "front"}
            onCameraReady={() => setCameraReady(true)}
            onMountError={() =>
              setCameraError("Could not start camera. You can still pick from gallery below.")
            }
          />
        ) : (
          <View style={styles.permissionFallback}>
            <View style={styles.permissionIconWrap}>
              <Ionicons name="camera-outline" size={34} color={accentColor} />
            </View>
            <Text style={styles.permissionTitle}>
              {Platform.OS === "web"
                ? "Camera & Gallery"
                : "Camera access needed"}
            </Text>
            <Text style={styles.permissionSub}>
              {Platform.OS === "web"
                ? "Take a photo or choose images from your device gallery."
                : "Allow camera permission to take photos and videos, or pick directly from your gallery below."}
            </Text>
            <View style={styles.permissionActions}>
              {Platform.OS === "web" ? (
                <>
                  {onFallbackSystemCamera ? (
                    <Pressable
                      onPress={() => {
                        onClose();
                        setTimeout(() => onFallbackSystemCamera(), 120);
                      }}
                      style={({ pressed }) => [
                        styles.permPrimaryBtn,
                        { backgroundColor: accentColor, opacity: pressed ? 0.85 : 1 },
                      ]}
                    >
                      <Ionicons name="camera" size={16} color="#FFFFFF" />
                      <Text style={styles.permPrimaryText}>Take photo</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    onPress={handleOpenGalleryPicker}
                    style={({ pressed }) => [
                      styles.permSecondaryBtn,
                      { opacity: pressed ? 0.8 : 1 },
                    ]}
                  >
                    <Ionicons name="images-outline" size={16} color="#FFFFFF" />
                    <Text style={styles.permSecondaryText}>Choose from gallery</Text>
                  </Pressable>
                </>
              ) : cameraPermission?.canAskAgain === false ? (
                <Pressable
                  onPress={() => void Linking.openSettings().catch(() => {})}
                  style={({ pressed }) => [
                    styles.permPrimaryBtn,
                    { backgroundColor: accentColor, opacity: pressed ? 0.85 : 1 },
                  ]}
                >
                  <Text style={styles.permPrimaryText}>Open Settings</Text>
                </Pressable>
              ) : (
                <Pressable
                  onPress={() => void requestCameraPermission()}
                  style={({ pressed }) => [
                    styles.permPrimaryBtn,
                    { backgroundColor: accentColor, opacity: pressed ? 0.85 : 1 },
                  ]}
                >
                  <Text style={styles.permPrimaryText}>Allow Camera</Text>
                </Pressable>
              )}
            </View>
          </View>
        )}

        {/* Top atmospheric legibility scrim */}
        <LinearGradient
          colors={["rgba(0,0,0,0.62)", "transparent"]}
          style={[styles.topScrim, { height: insets.top + 84 }]}
          pointerEvents="none"
        />

        {/* Bottom atmospheric legibility scrim */}
        <LinearGradient
          colors={["transparent", "rgba(0,0,0,0.65)", "rgba(0,0,0,0.92)"]}
          locations={[0, 0.45, 1]}
          style={[styles.bottomScrim, { height: 270 + insets.bottom }]}
          pointerEvents="none"
        />

        {/* Top Bar: Close + Recording Badge + Flash */}
        <View style={[styles.topBar, { paddingTop: insets.top + 10 }]}>
          <Pressable
            onPress={handleClose}
            accessibilityRole="button"
            accessibilityLabel="Close camera"
            hitSlop={8}
            style={({ pressed }) => [
              styles.topCircleBtn,
              { opacity: pressed ? 0.72 : 1 },
            ]}
          >
            <Ionicons name="close" size={23} color="#FFFFFF" />
          </Pressable>

          {recording ? (
            <View style={styles.recPill}>
              <View style={styles.recDot} />
              <Text style={styles.recText}>{formatDuration(recordingSec)}</Text>
            </View>
          ) : cameraError ? (
            <View style={styles.errorPill}>
              <Text numberOfLines={1} style={styles.errorPillText}>
                {cameraError}
              </Text>
            </View>
          ) : (
            <View />
          )}

          {Platform.OS !== "web" && cameraPermission?.granted ? (
            <Pressable
              onPress={cycleFlash}
              disabled={recording}
              accessibilityRole="button"
              accessibilityLabel={`Flash ${flash}`}
              hitSlop={8}
              style={({ pressed }) => [
                styles.topCircleBtn,
                {
                  borderColor:
                    flash === "on"
                      ? accentColor
                      : "rgba(255, 255, 255, 0.18)",
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <Ionicons
                name={flashIconName}
                size={20}
                color={flash === "on" ? accentColor : "#FFFFFF"}
              />
              {flash === "auto" ? (
                <Text style={styles.flashAutoBadge}>A</Text>
              ) : null}
            </Pressable>
          ) : (
            <View style={{ width: 40 }} />
          )}
        </View>

        {/* Bottom Controls Dock: Gallery Strip + Shutter Bar + Mode Switch */}
        <View
          style={[
            styles.bottomDock,
            { paddingBottom: Math.max(insets.bottom, 14) + 8 },
          ]}
        >
          {/* Floating multi-select confirm bar when photos are picked from strip */}
          {selectedIds.length > 0 ? (
            <View style={styles.selectionBar}>
              <Pressable
                onPress={() => setSelectedIds([])}
                disabled={resolving}
                style={styles.selectionClearBtn}
              >
                <Text style={styles.selectionClearText}>
                  Clear ({selectedIds.length})
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void handleConfirmSelected()}
                disabled={resolving}
                accessibilityRole="button"
                accessibilityLabel={`Continue with ${selectedIds.length} selected items`}
                style={({ pressed }) => [
                  styles.selectionNextBtn,
                  {
                    backgroundColor: accentColor,
                    opacity: resolving ? 0.65 : pressed ? 0.85 : 1,
                  },
                ]}
              >
                {resolving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Text style={styles.selectionNextText}>
                      Next ({selectedIds.length})
                    </Text>
                    <Ionicons name="arrow-forward" size={15} color="#FFFFFF" />
                  </>
                )}
              </Pressable>
            </View>
          ) : null}

          {/* WhatsApp-style Recent Gallery Strip */}
          {!recording && Platform.OS !== "web" ? (
            <View style={styles.galleryStripWrap}>
              {loadingGallery && assets.length === 0 ? (
                <View style={styles.galleryStripFallback}>
                  <ActivityIndicator size="small" color={accentColor} />
                </View>
              ) : galleryPerm === "denied" ? (
                <Pressable
                  onPress={() => void loadRecentGallery(true)}
                  style={styles.galleryPermPill}
                >
                  <Ionicons name="images-outline" size={16} color={accentColor} />
                  <Text style={styles.galleryPermText}>
                    Allow gallery access for recent photos
                  </Text>
                </Pressable>
              ) : assets.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.galleryStrip}
                >
                  {assets.map((asset) => {
                    const order = selectedIds.indexOf(asset.id);
                    const isSelected = order >= 0;
                    const isVideo = asset.mediaType === "video";
                    return (
                      <Pressable
                        key={asset.id}
                        onPress={() => toggleSelectAsset(asset.id)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: isSelected }}
                        accessibilityLabel={isVideo ? "Gallery video" : "Gallery photo"}
                        style={[
                          styles.galleryTile,
                          {
                            borderColor: isSelected
                              ? accentColor
                              : "rgba(255, 255, 255, 0.22)",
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
                              ? { backgroundColor: accentColor, borderColor: "#FFFFFF" }
                              : {
                                  backgroundColor: "rgba(0, 0, 0, 0.36)",
                                  borderColor: "rgba(255, 255, 255, 0.85)",
                                },
                          ]}
                        >
                          {isSelected ? (
                            <Text style={styles.selectBadgeText}>{order + 1}</Text>
                          ) : null}
                        </View>
                        {isVideo ? (
                          <View style={styles.videoTag}>
                            <Ionicons name="videocam" size={9} color="#FFFFFF" />
                            <Text style={styles.videoTagText}>
                              {formatDuration(asset.duration)}
                            </Text>
                          </View>
                        ) : null}
                      </Pressable>
                    );
                  })}
                </ScrollView>
              ) : null}
            </View>
          ) : null}

          {/* Shutter Controls Row: Gallery Picker (Left) | Shutter (Center) | Flip Camera (Right) */}
          <View style={styles.shutterRow}>
            <Pressable
              onPress={handleOpenGalleryPicker}
              disabled={recording}
              accessibilityRole="button"
              accessibilityLabel="Open photo gallery"
              style={({ pressed }) => [
                styles.galleryBtn,
                { opacity: recording ? 0.35 : pressed ? 0.78 : 1 },
              ]}
            >
              {latestThumbUri ? (
                <Image
                  source={{ uri: latestThumbUri }}
                  style={StyleSheet.absoluteFill}
                  resizeMode="cover"
                />
              ) : (
                <Ionicons name="images-outline" size={22} color="#FFFFFF" />
              )}
              <View style={styles.galleryBtnOverlay}>
                <Ionicons name="images" size={12} color="#FFFFFF" />
              </View>
            </Pressable>

            <Pressable
              onPress={handleShutterPress}
              disabled={
                capturing ||
                (Platform.OS !== "web" && (!cameraPermission?.granted || !cameraReady))
              }
              accessibilityRole="button"
              accessibilityLabel={
                captureMode === "video"
                  ? recording
                    ? "Stop recording video"
                    : "Start recording video"
                  : "Take photo"
              }
              style={({ pressed }) => [
                styles.shutterOuter,
                {
                  borderColor:
                    captureMode === "video" ? "#EF4444" : "#FFFFFF",
                  opacity:
                    capturing ||
                    (Platform.OS !== "web" && (!cameraPermission?.granted || !cameraReady))
                      ? 0.45
                      : 1,
                  transform: [{ scale: pressed ? 0.93 : 1 }],
                },
              ]}
            >
              {capturing ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <View
                  style={[
                    styles.shutterInner,
                    captureMode === "video"
                      ? recording
                        ? styles.shutterInnerStop
                        : styles.shutterInnerVideo
                      : styles.shutterInnerPhoto,
                  ]}
                />
              )}
            </Pressable>

            <Pressable
              onPress={toggleFacing}
              disabled={recording || Platform.OS === "web" || !cameraPermission?.granted}
              accessibilityRole="button"
              accessibilityLabel="Switch front and back camera"
              style={({ pressed }) => [
                styles.sideCircleBtn,
                {
                  opacity:
                    recording || Platform.OS === "web" || !cameraPermission?.granted
                      ? 0.35
                      : pressed
                        ? 0.72
                        : 1,
                },
              ]}
            >
              <Ionicons name="camera-reverse-outline" size={23} color="#FFFFFF" />
            </Pressable>
          </View>

          {/* Subtle Photo / Video mode tabs (just like WhatsApp) */}
          {allowVideos && Platform.OS !== "web" && !recording ? (
            <View style={styles.modeRow}>
              <Pressable
                onPress={() => setCaptureMode("video")}
                style={[
                  styles.modePill,
                  captureMode === "video" && styles.modePillActive,
                ]}
              >
                <Text
                  style={[
                    styles.modeText,
                    captureMode === "video" && { color: accentColor },
                  ]}
                >
                  VIDEO
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setCaptureMode("picture")}
                style={[
                  styles.modePill,
                  captureMode === "picture" && styles.modePillActive,
                ]}
              >
                <Text
                  style={[
                    styles.modeText,
                    captureMode === "picture" && { color: accentColor },
                  ]}
                >
                  PHOTO
                </Text>
              </Pressable>
            </View>
          ) : (
            <Text style={styles.hintText}>
              Tap shutter to shoot or pick photos from gallery
            </Text>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#06070A",
  },
  topScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
  bottomScrim: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
  },
  topBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
  },
  topCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(14, 16, 22, 0.56)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  flashAutoBadge: {
    position: "absolute",
    right: 6,
    bottom: 5,
    color: "#FFFFFF",
    fontSize: 8.5,
    fontFamily: "Inter_700Bold",
  },
  recPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(239, 68, 68, 0.88)",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  recDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: "#FFFFFF",
  },
  recText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
    fontVariant: ["tabular-nums"],
  },
  errorPill: {
    maxWidth: "66%",
    backgroundColor: "rgba(18, 20, 26, 0.82)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.16)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  errorPillText: {
    color: "#FCA5A5",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  permissionFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    paddingBottom: 180,
    gap: 10,
    backgroundColor: "#08090D",
  },
  permissionIconWrap: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: "rgba(10, 132, 255, 0.12)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.30)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  permissionTitle: {
    color: "#FFFFFF",
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  permissionSub: {
    color: "rgba(226, 232, 240, 0.68)",
    fontSize: 13.5,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  permissionActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 8,
  },
  permPrimaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 999,
  },
  permPrimaryText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  permSecondaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.10)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
  },
  permSecondaryText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  bottomDock: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10,
    gap: 14,
  },
  selectionBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
  },
  selectionClearBtn: {
    backgroundColor: "rgba(18, 20, 26, 0.74)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
  },
  selectionClearText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  selectionNextBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 999,
  },
  selectionNextText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  galleryStripWrap: {
    minHeight: 68,
    justifyContent: "center",
  },
  galleryStripFallback: {
    height: 68,
    alignItems: "center",
    justifyContent: "center",
  },
  galleryPermPill: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: "rgba(18, 20, 26, 0.72)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.16)",
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
  },
  galleryPermText: {
    color: "#F8FAFC",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  galleryStrip: {
    paddingHorizontal: 14,
    gap: 7,
    alignItems: "center",
  },
  galleryTile: {
    width: 66,
    height: 66,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  selectedScrim: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(0, 0, 0, 0.22)",
  },
  selectBadge: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  selectBadgeText: {
    color: "#FFFFFF",
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  videoTag: {
    position: "absolute",
    left: 4,
    bottom: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    backgroundColor: "rgba(0, 0, 0, 0.68)",
    paddingHorizontal: 4,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  videoTagText: {
    color: "#FFFFFF",
    fontSize: 9.5,
    fontFamily: "Inter_600SemiBold",
    fontVariant: ["tabular-nums"],
  },
  shutterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 30,
  },
  galleryBtn: {
    width: 46,
    height: 46,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: "rgba(255, 255, 255, 0.14)",
    borderWidth: 1.5,
    borderColor: "rgba(255, 255, 255, 0.32)",
    alignItems: "center",
    justifyContent: "center",
  },
  galleryBtnOverlay: {
    position: "absolute",
    right: 3,
    bottom: 3,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "rgba(0, 0, 0, 0.62)",
    alignItems: "center",
    justifyContent: "center",
  },
  shutterOuter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 4,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.18)",
  },
  shutterInner: {
    alignItems: "center",
    justifyContent: "center",
  },
  shutterInnerPhoto: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: "#FFFFFF",
  },
  shutterInnerVideo: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: "#EF4444",
  },
  shutterInnerStop: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: "#EF4444",
  },
  sideCircleBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  modeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    marginTop: -2,
  },
  modePill: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 999,
  },
  modePillActive: {
    backgroundColor: "rgba(255, 255, 255, 0.12)",
  },
  modeText: {
    color: "rgba(255, 255, 255, 0.62)",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.8,
  },
  hintText: {
    color: "rgba(255, 255, 255, 0.62)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
    textAlign: "center",
  },
});
