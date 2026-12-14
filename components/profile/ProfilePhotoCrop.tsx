import { Ionicons } from "@expo/vector-icons";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import React, { useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";

type Photo = Pick<ImagePicker.ImagePickerAsset, "uri" | "height" | "width">;

export async function chooseProfilePhoto(): Promise<Photo | undefined> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: false,
    quality: 1,
  });
  if (result.canceled) return;
  const asset = result.assets[0];
  if (asset.width && asset.height) return asset;
  const size = await Image.getSize(asset.uri);
  return { uri: asset.uri, ...size };
}

const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));

export function ProfilePhotoCrop({
  photo,
  onSave,
  onCancel,
  aspectRatio = 1,
  circular = true,
}: {
  photo: Photo;
  /** Width / height of the saved image. Existing avatar callers remain square. */
  aspectRatio?: number;
  circular?: boolean;
  onSave: (uri: string) => void;
  onCancel: () => void;
}) {
  const insets = useAppSafeAreaInsets();
  const [stage, setStage] = useState({ width: 0, height: 0 });
  const [position, setPosition] = useState({ x: 0.5, y: 0.5 });
  const [size, setSize] = useState(0.8);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const origin = useRef({ x: 0, y: 0 });
  const scale = Math.min(
    stage.width / photo.width,
    stage.height / photo.height,
  );
  const w = photo.width * scale,
    h = photo.height * scale;
  const ratio = circular ? 1 : Math.max(0.1, aspectRatio);
  const cropWidth = Math.min(w, h * ratio) * size;
  const cropHeight = cropWidth / ratio;
  const left = (w - cropWidth) * position.x,
    top = (h - cropHeight) * position.y;
  const current = useRef({ left, top });
  current.current = { left, top };
  const drag = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          origin.current = { x: current.current.left, y: current.current.top };
        },
        onPanResponderMove: (_, g) =>
          setPosition({
            x: clamp((origin.current.x + g.dx) / Math.max(w - cropWidth, 1), 0, 1),
            y: clamp((origin.current.y + g.dy) / Math.max(h - cropHeight, 1), 0, 1),
          }),
      }),
    [w, h, cropWidth, cropHeight],
  );

  const save = async () => {
    if (!scale || busy) return;
    setBusy(true);
    setError("");
    let context: ReturnType<typeof ImageManipulator.manipulate> | undefined;
    try {
      context = ImageManipulator.manipulate(photo.uri);
      const pixels = Math.max(1, Math.round(cropWidth / scale));
      const pixelHeight = Math.max(1, Math.round(cropHeight / scale));
      context.crop({
        originX: clamp(Math.round(left / scale), 0, photo.width - pixels),
        originY: clamp(Math.round(top / scale), 0, photo.height - pixelHeight),
        width: pixels,
        height: pixelHeight,
      });
      if (pixels > 768) context.resize({ width: 768 });
      const cropped = await context.renderAsync();
      try {
        const result = await cropped.saveAsync({
          format: SaveFormat.JPEG,
          compress: 0.85,
        });
        onSave(result.uri);
      } finally {
        cropped.release();
      }
    } catch {
      setError("Couldn’t crop this photo. Try again or choose another photo.");
    } finally {
      context?.release();
      setBusy(false);
    }
  };

  return (
    <Modal
      visible
      animationType="slide"
      onRequestClose={() => {
        if (!busy) onCancel();
      }}
    >
      <View
        style={[
          styles.screen,
          { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 },
        ]}
      >
        <View style={styles.bar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel crop"
            onPress={onCancel}
            disabled={busy}
            hitSlop={10}
          >
            <Ionicons name="close" size={26} color="white" />
          </Pressable>
          <Text style={styles.title}>Crop photo</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void save()}
            disabled={busy || !cropWidth}
            style={styles.save}
          >
            {busy ? (
              <ActivityIndicator color="#141108" size="small" />
            ) : (
              <Text style={styles.saveText}>Save</Text>
            )}
          </Pressable>
        </View>
        <View
          style={styles.stage}
          onLayout={(e) => setStage(e.nativeEvent.layout)}
        >
          {scale > 0 && (
            <View
              style={{ width: w, height: h, overflow: "hidden" }}
              {...drag.panHandlers}
            >
              <Image
                source={{ uri: photo.uri }}
                style={StyleSheet.absoluteFill}
                resizeMode="stretch"
              />
              <Svg pointerEvents="none" width={w} height={h}>
                <Path
                  fill="rgba(0,0,0,0.62)"
                  fillRule="evenodd"
                  d={circular
                    ? `M0 0H${w}V${h}H0Z M${left} ${top + cropWidth / 2}a${cropWidth / 2} ${cropWidth / 2} 0 1 0 ${cropWidth} 0a${cropWidth / 2} ${cropWidth / 2} 0 1 0 ${-cropWidth} 0Z`
                    : `M0 0H${w}V${h}H0Z M${left} ${top}h${cropWidth}v${cropHeight}h${-cropWidth}Z`}
                />
                {circular ? <Circle
                  cx={left + cropWidth / 2}
                  cy={top + cropHeight / 2}
                  r={cropWidth / 2}
                  fill="none"
                  stroke="white"
                  strokeWidth={2}
                /> : <Rect x={left} y={top} width={cropWidth} height={cropHeight} fill="none" stroke="white" strokeWidth={2} />}
              </Svg>
            </View>
          )}
        </View>
        <Text style={styles.hint}>
          {error || (circular ? "Drag the circle to frame your photo" : "Drag the frame to crop your picture")}
        </Text>
        <View style={styles.adjust}>
          {([-1, 1] as const).map((direction) => (
            <Pressable
              key={direction}
              style={styles.control}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={
                direction < 0 ? "Smaller crop" : "Larger crop"
              }
              onPress={() => setSize((s) => clamp(s + direction * 0.1, 0.2, 1))}
            >
              <Ionicons
                name={direction < 0 ? "remove" : "add"}
                size={24}
                color="white"
              />
            </Pressable>
          ))}
        </View>
      </View>
    </Modal>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#08080A" },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 12,
  },
  title: { color: "white", fontSize: 18, fontFamily: "Inter_700Bold" },
  save: {
    minWidth: 70,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F5B82E",
  },
  saveText: { color: "#141108", fontSize: 14, fontFamily: "Inter_700Bold" },
  stage: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#040406",
  },
  hint: {
    color: "#E3E8EF",
    textAlign: "center",
    fontFamily: "Inter_500Medium",
    marginHorizontal: 12,
    marginTop: 20,
  },
  adjust: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 18,
    paddingTop: 14,
  },
  control: {
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
});
