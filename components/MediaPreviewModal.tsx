import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { ChatVideoBubble } from "@/components/ChatVideoBubble";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { CoverImageCropper } from "@/components/media/CoverImageCropper";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useChatColors } from "@/hooks/useChatColors";

export type PreviewMediaItem = {
  kind: "image" | "video";
  uri: string;
  mimeType: string;
  fileName: string;
  durationMs?: number;
  width?: number;
  height?: number;
};

function formatDurationBadge(durationMs?: number) {
  if (!durationMs || durationMs <= 0) return "Video";
  const sec = Math.max(1, Math.round(durationMs / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

/**
 * WhatsApp-style full-screen media preview & caption editor shown after
 * choosing one or more photos/videos from the + attachment sheet or camera.
 */
export function MediaPreviewModal({
  visible,
  items,
  recipientName,
  initialCaption = "",
  sending = false,
  accentColor,
  onAddMore,
  onRemoveItem,
  onUpdateItem,
  onSend,
  onClose,
}: {
  visible: boolean;
  items: PreviewMediaItem[];
  recipientName: string;
  initialCaption?: string;
  sending?: boolean;
  accentColor?: string;
  onAddMore?: () => void;
  onRemoveItem: (index: number) => void;
  onUpdateItem?: (index: number, next: PreviewMediaItem) => void;
  onSend: (caption: string, options?: { viewOnce?: boolean }) => void;
  onClose: () => void;
}) {
  const insets = useAppSafeAreaInsets();
  const colors = useChatColors();
  const accent = accentColor ?? colors.primary;
  const [activeIndex, setActiveIndex] = useState(0);
  const [caption, setCaption] = useState(initialCaption);
  const [cropping, setCropping] = useState(false);
  const [viewOnce, setViewOnce] = useState(false);
  const [viewOnceToast, setViewOnceToast] = useState(false);
  const viewOnceToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasImages = items.some((item) => item.kind === "image");

  useEffect(() => {
    if (visible) {
      setCaption(initialCaption);
      setActiveIndex(0);
      setViewOnce(false);
      setViewOnceToast(false);
      if (viewOnceToastTimer.current) clearTimeout(viewOnceToastTimer.current);
    }
  }, [visible, initialCaption]);

  useEffect(() => {
    return () => {
      if (viewOnceToastTimer.current) clearTimeout(viewOnceToastTimer.current);
    };
  }, []);

  const toggleViewOnce = () => {
    setViewOnce((prev) => {
      const next = !prev;
      if (viewOnceToastTimer.current) clearTimeout(viewOnceToastTimer.current);
      if (next) {
        setViewOnceToast(true);
        viewOnceToastTimer.current = setTimeout(() => setViewOnceToast(false), 1500);
      } else {
        setViewOnceToast(false);
      }
      return next;
    });
  };

  useEffect(() => {
    if (activeIndex >= items.length && items.length > 0) {
      setActiveIndex(items.length - 1);
    }
  }, [activeIndex, items.length]);

  const current = items[activeIndex];

  return (
    <Modal
      visible={visible && items.length > 0}
      animationType="fade"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.screen}>
        {/* Top bar: Close, counter, and delete current item */}
        <View style={[styles.topBar, { paddingTop: insets.top + 10 }]}>
          <Pressable
            onPress={onClose}
            disabled={sending}
            accessibilityRole="button"
            accessibilityLabel="Close media preview"
            style={({ pressed }) => [
              styles.topCircleBtn,
              { opacity: pressed ? 0.72 : 1 },
            ]}
          >
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </Pressable>

          {items.length > 1 ? (
            <View style={styles.counterPill}>
              <Text style={styles.counterText}>
                {activeIndex + 1} / {items.length}
              </Text>
            </View>
          ) : (
            <View />
          )}

          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {current?.kind === "image" && onUpdateItem ? (
              <Pressable
                onPress={() => setCropping(true)}
                disabled={sending}
                accessibilityRole="button"
                accessibilityLabel="Crop photo"
                style={({ pressed }) => [
                  styles.topCircleBtn,
                  { opacity: pressed ? 0.72 : 1 },
                ]}
              >
                <Ionicons name="crop-outline" size={20} color="#FFFFFF" />
              </Pressable>
            ) : null}

            <Pressable
              onPress={() => onRemoveItem(activeIndex)}
              disabled={sending}
              accessibilityRole="button"
              accessibilityLabel="Remove this item"
              style={({ pressed }) => [
                styles.topCircleBtn,
                { opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <Ionicons name="trash-outline" size={20} color="#FFFFFF" />
            </Pressable>
          </View>
        </View>

        {/* Full-screen media stage */}
        <View style={styles.stage}>
          {current?.kind === "video" ? (
            <View style={styles.videoWrap}>
              <ChatVideoBubble uri={current.uri} />
              <View style={styles.videoDurationPill}>
                <Ionicons name="videocam" size={13} color="#FFFFFF" />
                <Text style={styles.videoDurationText}>
                  {formatDurationBadge(current.durationMs)}
                </Text>
              </View>
            </View>
          ) : current ? (
            <Image
              source={{ uri: current.uri }}
              style={styles.fullImage}
              resizeMode="contain"
            />
          ) : null}
        </View>

        {/* Bottom caption dock + multi-select thumbnail strip */}
        <KeyboardAvoidingView
          behavior="padding"
          automaticOffset={Platform.OS !== "web"}
        >
          <View
            style={[
              styles.bottomDock,
              { paddingBottom: Math.max(insets.bottom, 12) + 8 },
            ]}
          >
            {/* Thumbnail strip + Add more (+) button */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.thumbStrip}
              keyboardShouldPersistTaps="handled"
            >
              {items.map((item, idx) => {
                const selected = idx === activeIndex;
                return (
                  <Pressable
                    key={`${item.uri}-${idx}`}
                    onPress={() => setActiveIndex(idx)}
                    style={[
                      styles.thumbItem,
                      selected && {
                        borderColor: accent,
                        borderWidth: 2,
                      },
                    ]}
                  >
                    {item.kind === "video" ? (
                      <View style={styles.thumbVideo}>
                        <Ionicons name="videocam" size={20} color="#FFFFFF" />
                      </View>
                    ) : (
                      <Image
                        source={{ uri: item.uri }}
                        style={StyleSheet.absoluteFill}
                        resizeMode="cover"
                      />
                    )}
                  </Pressable>
                );
              })}

              {onAddMore && items.length < 8 ? (
                <Pressable
                  onPress={onAddMore}
                  disabled={sending}
                  accessibilityRole="button"
                  accessibilityLabel="Add more photos"
                  style={({ pressed }) => [
                    styles.thumbAddBtn,
                    { opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <Ionicons name="add" size={24} color="#FFFFFF" />
                </Pressable>
              ) : null}
            </ScrollView>

            {viewOnceToast && viewOnce && hasImages ? (
              <View pointerEvents="none" style={styles.viewOnceBanner}>
                <Text style={styles.viewOnceBannerText}>View once</Text>
              </View>
            ) : null}

            {/* Caption input pill + View Once (①) toggle */}
            <View style={styles.captionBar}>
              <TextInput
                value={caption}
                onChangeText={setCaption}
                editable={!sending}
                placeholder="Add a caption…"
                placeholderTextColor="rgba(255,255,255,0.58)"
                style={styles.captionInput}
                multiline
                maxLength={1000}
                accessibilityLabel="Add a caption"
              />
              {hasImages ? (
                <Pressable
                  onPress={toggleViewOnce}
                  disabled={sending}
                  hitSlop={6}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: viewOnce }}
                  accessibilityLabel={
                    viewOnce ? "Disable view once" : "Set photo to view once"
                  }
                  style={({ pressed }) => [
                    styles.viewOnceBtn,
                    viewOnce
                      ? {
                          backgroundColor: accent,
                          borderColor: accent,
                          borderStyle: "solid",
                        }
                      : styles.viewOnceBtnOff,
                    { opacity: pressed ? 0.78 : 1 },
                  ]}
                >
                  <Text
                    style={[
                      styles.viewOnceBtnText,
                      { color: viewOnce ? "#141108" : "#FFFFFF" },
                    ]}
                  >
                    1
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {/* Recipient chip + Eventis Send button */}
            <View style={styles.sendRow}>
              <View style={styles.recipientChip}>
                <Text numberOfLines={1} style={styles.recipientText}>
                  {recipientName}
                </Text>
              </View>

              <Pressable
                onPress={() =>
                  onSend(caption.trim(), {
                    viewOnce: viewOnce && hasImages,
                  })
                }
                disabled={sending}
                accessibilityRole="button"
                accessibilityLabel={
                  items.length > 1
                    ? `Send ${items.length} items`
                    : viewOnce && hasImages
                      ? "Send view once photo"
                      : "Send media"
                }
                style={({ pressed }) => [
                  styles.sendBtn,
                  {
                    backgroundColor: accent,
                    opacity: sending ? 0.65 : pressed ? 0.82 : 1,
                  },
                ]}
              >
                {sending ? (
                  <ActivityIndicator size="small" color="#141108" />
                ) : (
                  <>
                    {items.length > 1 ? (
                      <Text style={styles.sendCountText}>{items.length}</Text>
                    ) : null}
                    <Ionicons name="send" size={19} color="#141108" />
                  </>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>

        <CoverImageCropper
          visible={cropping && current?.kind === "image"}
          imageUri={current?.kind === "image" ? current.uri : null}
          imageWidth={current?.width ?? 0}
          imageHeight={current?.height ?? 0}
          aspect={[4, 5]}
          title="Crop photo"
          accentColor={accent}
          filePrefix="chat-photo"
          onCancel={() => setCropping(false)}
          onConfirm={(cropped) => {
            if (current && onUpdateItem) {
              onUpdateItem(activeIndex, {
                ...current,
                uri: cropped.uri,
                mimeType: cropped.mimeType,
                fileName: cropped.fileName,
              });
            }
            setCropping(false);
          }}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#000000",
    justifyContent: "space-between",
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingBottom: 8,
    zIndex: 2,
  },
  topCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  counterPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  counterText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    fontVariant: ["tabular-nums"],
  },
  stage: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  fullImage: {
    width: "100%",
    height: "100%",
  },
  videoWrap: {
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  videoDurationPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  videoDurationText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  bottomDock: {
    paddingHorizontal: 14,
    paddingTop: 10,
    backgroundColor: "rgba(0,0,0,0.78)",
    gap: 10,
  },
  thumbStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  thumbItem: {
    width: 50,
    height: 50,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "#18181B",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
  },
  thumbVideo: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#27272A",
  },
  thumbAddBtn: {
    width: 50,
    height: 50,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    backgroundColor: "rgba(255,255,255,0.10)",
    alignItems: "center",
    justifyContent: "center",
  },
  viewOnceBanner: {
    alignSelf: "center",
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(18, 18, 22, 0.88)",
  },
  viewOnceBannerText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  captionBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(255,255,255,0.14)",
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.18)",
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 8,
    minHeight: 46,
    maxHeight: 110,
  },
  captionInput: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    paddingVertical: 0,
  },
  viewOnceBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  viewOnceBtnOff: {
    backgroundColor: "transparent",
    borderColor: "rgba(255, 255, 255, 0.72)",
    borderStyle: "dashed",
  },
  viewOnceBtnText: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  sendRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  recipientChip: {
    maxWidth: "70%",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  recipientText: {
    color: "rgba(255,255,255,0.92)",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  sendBtn: {
    minWidth: 48,
    height: 48,
    borderRadius: 24,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  sendCountText: {
    color: "#141108",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
});
