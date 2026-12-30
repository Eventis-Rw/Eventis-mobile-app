import React, { useEffect, useRef } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { BlurredSheetModal } from "@/components/BlurredSheet";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useChatColors } from "@/hooks/useChatColors";
import { hapticLight, hapticTick, hapticWarning } from "@/utils/haptics";

export function ChatConfirmDialog({
  visible,
  title,
  description,
  confirmLabel = "Confirm",
  destructive = false,
  busy = false,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const colors = useChatColors();
  const insets = useAppSafeAreaInsets();
  const wasVisibleRef = useRef(false);

  useEffect(() => {
    if (visible && !wasVisibleRef.current) {
      if (destructive) hapticWarning();
      else hapticLight();
    }
    wasVisibleRef.current = visible;
  }, [visible, destructive]);

  const handleConfirm = () => {
    if (destructive) hapticWarning();
    else hapticTick();
    onConfirm();
  };

  return (
    <BlurredSheetModal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!busy) onClose();
      }}
      statusBarTranslucent
      haptics={false}
      swipeToDismiss={false}
    >
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            if (!busy) onClose();
          }}
          accessibilityLabel="Dismiss sheet"
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, 16) + 12 },
          ]}
        >
          <View style={styles.handle} />
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          {description ? (
            <Text style={styles.description}>{description}</Text>
          ) : null}
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={handleConfirm}
              disabled={busy}
              style={({ pressed }) => [
                styles.confirmBtn,
                destructive
                  ? styles.destructiveBtn
                  : { backgroundColor: colors.primary },
                pressed && { opacity: 0.84 },
              ]}
            >
              <Text
                style={[
                  styles.confirmText,
                  destructive ? styles.destructiveText : { color: "#FFFFFF" },
                ]}
              >
                {busy ? "Please wait…" : confirmLabel}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              disabled={busy}
              style={({ pressed }) => [
                styles.cancelBtn,
                pressed && { opacity: 0.78 },
              ]}
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </BlurredSheetModal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.72)",
    justifyContent: "flex-end",
  },
  sheet: {
    width: "100%",
    backgroundColor: "#141418",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    paddingHorizontal: 20,
    paddingTop: 10,
    elevation: 20,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255, 255, 255, 0.24)",
    alignSelf: "center",
    marginBottom: 14,
  },
  title: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
    fontSize: 18,
    lineHeight: 24,
    textAlign: "center",
  },
  description: {
    color: "rgba(255, 255, 255, 0.68)",
    fontFamily: "Inter_400Regular",
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
    marginTop: 6,
  },
  actions: {
    gap: 10,
    marginTop: 20,
  },
  confirmBtn: {
    width: "100%",
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  destructiveBtn: {
    backgroundColor: "#DC2626",
  },
  confirmText: {
    fontFamily: "Inter_700Bold",
    fontSize: 15,
  },
  destructiveText: {
    color: "#FFFFFF",
  },
  cancelBtn: {
    width: "100%",
    height: 48,
    borderRadius: 24,
    backgroundColor: "#23232B",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  cancelText: {
    color: "#FFFFFF",
    fontFamily: "Inter_600SemiBold",
    fontSize: 15,
  },
});
