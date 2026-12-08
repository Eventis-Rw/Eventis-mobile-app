import { BlurTargetView, BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type RefObject,
} from "react";
import {
  Animated,
  BackHandler,
  Modal,
  Platform,
  StyleSheet,
  View,
  type ModalProps,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from "react-native";

import { useTheme } from "@/context/ThemeContext";

export type BlurTargetRef = RefObject<ComponentRef<typeof View> | null>;

type PortalEntry = {
  id: string;
  node: React.ReactNode;
};

type BlurPortalContextValue = {
  blurTarget: BlurTargetRef;
  upsert: (id: string, node: React.ReactNode) => void;
  remove: (id: string) => void;
};

const BlurPortalContext = createContext<BlurPortalContextValue | null>(null);

/**
 * Wraps the root navigation tree in a `<BlurTargetView>` on Android and mounts a
 * sibling `<SheetPortalHost>` right next to it in the SAME Android Activity Window.
 *
 * Why this matters:
 * Expo SDK 58 `expo-blur` requires a sibling `blurTarget` ref on Android — otherwise
 * Android silently falls back to `blurMethod="none"` (zero blur). Portaling bottom
 * sheets into this sibling host lets EVERY bottom sheet across Eventis & FindLove
 * render genuine hardware-accelerated Gaussian blur of the live screen behind it!
 */
export function AppBlurTargetProvider({
  children,
  overlay,
}: {
  children: React.ReactNode;
  /** Optional sibling rendered above sheets (e.g. NotificationPopupHost). */
  overlay?: React.ReactNode;
}) {
  const blurTarget = useRef<ComponentRef<typeof View> | null>(null);
  const [entries, setEntries] = useState<PortalEntry[]>([]);

  const upsert = useCallback((id: string, node: React.ReactNode) => {
    setEntries((prev) => {
      const idx = prev.findIndex((item) => item.id === id);
      if (idx === -1) return [...prev, { id, node }];
      const next = prev.slice();
      next[idx] = { id, node };
      return next;
    });
  }, []);

  const remove = useCallback((id: string) => {
    setEntries((prev) => {
      if (!prev.some((item) => item.id === id)) return prev;
      return prev.filter((item) => item.id !== id);
    });
  }, []);

  const value = useMemo(
    () => ({ blurTarget, upsert, remove }),
    [upsert, remove],
  );

  return (
    <BlurPortalContext.Provider value={value}>
      <View style={styles.root}>
        {Platform.OS === "android" ? (
          <BlurTargetView ref={blurTarget} style={styles.root}>
            {children}
          </BlurTargetView>
        ) : (
          <View style={styles.root}>{children}</View>
        )}

        {entries.length > 0 ? (
          <View pointerEvents="box-none" style={styles.portalHost}>
            {entries.map((entry) => (
              <View
                key={entry.id}
                pointerEvents="box-none"
                style={StyleSheet.absoluteFill}
              >
                {entry.node}
              </View>
            ))}
          </View>
        ) : null}

        {overlay}
      </View>
    </BlurPortalContext.Provider>
  );
}

export function useAppBlurTarget(): BlurTargetRef | null {
  return useContext(BlurPortalContext)?.blurTarget ?? null;
}

/**
 * Drop-in replacement for React Native `<Modal animationType="slide">` on bottom sheets.
 * - On iOS & Web: renders native `<Modal>` (native UIBlurEffect & CSS backdrop-filter blur across modals).
 * - On Android: portals into the root `<AppBlurTargetProvider>` sibling host with smooth
 *   slide-up animation and hardware Back button support, unlocking real live Android Gaussian blur!
 */
export function BlurredSheetModal({
  visible,
  onRequestClose,
  children,
  animationType = "slide",
  transparent = true,
  statusBarTranslucent = true,
  ...rest
}: ModalProps) {
  const portal = useContext(BlurPortalContext);
  const id = useId();

  // Android hardware Back button dismissal when portaled
  useEffect(() => {
    if (Platform.OS !== "android" || !portal || !visible) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onRequestClose?.({} as any);
      return true;
    });
    return () => sub.remove();
  }, [portal, visible, onRequestClose]);

  // Smooth fade + subtle rise on Android portal entry
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (Platform.OS !== "android" || !portal) return;
    if (visible) {
      anim.setValue(0);
      Animated.timing(anim, {
        toValue: 1,
        duration: 210,
        useNativeDriver: true,
      }).start();
    }
  }, [visible, portal, anim]);

  useEffect(() => {
    if (Platform.OS !== "android" || !portal) return;
    if (visible) {
      portal.upsert(
        id,
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              opacity: anim,
              transform: [
                {
                  translateY: anim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [26, 0],
                  }),
                },
              ],
            },
          ]}
        >
          {children}
        </Animated.View>,
      );
    } else {
      portal.remove(id);
    }
  }, [visible, children, portal, id, anim]);

  useEffect(() => {
    if (Platform.OS !== "android" || !portal) return;
    return () => portal.remove(id);
  }, [portal, id]);

  if (Platform.OS === "android" && portal) {
    return null;
  }

  return (
    <Modal
      visible={visible}
      transparent={transparent}
      animationType={animationType}
      statusBarTranslucent={statusBarTranslucent}
      onRequestClose={onRequestClose}
      {...rest}
    >
      {children}
    </Modal>
  );
}

/**
 * Reusable frosted glass backdrop surface for any bottom sheet (Light & Dark aware).
 * Place this as the sheet container `<BlurredSheetSurface style={styles.sheet}>...</BlurredSheetSurface>`
 * or drop `<BlurredSheetBackdrop />` as the first child of an existing sheet container.
 */
export function BlurredSheetBackdrop({
  intensity,
  borderRadiusStyle,
}: {
  intensity?: number;
  borderRadiusStyle?: StyleProp<ViewStyle>;
}) {
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const blurTarget = useAppBlurTarget();
  const resolvedIntensity = intensity ?? (isDark ? 88 : 82);

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.backdropClip, borderRadiusStyle]}
    >
      {Platform.OS === "ios" ? (
        <BlurView
          intensity={resolvedIntensity}
          tint={isDark ? "systemUltraThinMaterialDark" : "systemThinMaterialLight"}
          style={StyleSheet.absoluteFill}
        />
      ) : Platform.OS === "android" ? (
        <BlurView
          intensity={resolvedIntensity}
          blurTarget={blurTarget ?? undefined}
          blurMethod="dimezisBlurView"
          blurReductionFactor={2.0}
          tint={isDark ? "dark" : "light"}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              backdropFilter: "blur(36px) saturate(1.75)",
              WebkitBackdropFilter: "blur(36px) saturate(1.75)",
            } as any,
          ]}
        />
      )}

      {/* Translucent frosted glass tint veil (adapts cleanly to Light & Dark mode) */}
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: isDark
              ? "rgba(18, 20, 26, 0.48)"
              : "rgba(255, 255, 255, 0.58)",
          },
        ]}
      />

      {/* Subtle top glass specular highlight sheen */}
      <LinearGradient
        colors={
          isDark
            ? ["rgba(255, 255, 255, 0.15)", "rgba(255, 255, 255, 0.03)", "transparent"]
            : ["rgba(255, 255, 255, 0.60)", "rgba(255, 255, 255, 0.15)", "transparent"]
        }
        locations={[0, 0.35, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={styles.topSheen}
      />
    </View>
  );
}

/**
 * Complete frosted glass bottom sheet container with rounded top corners, crisp
 * specular glass top border, and real live blur behind it on iOS, Android, and Web.
 */
export function BlurredSheetSurface({
  children,
  style,
  intensity,
  ...rest
}: ViewProps & { intensity?: number }) {
  const { scheme } = useTheme();
  const isDark = scheme === "dark";

  return (
    <View
      {...rest}
      style={[
        styles.surface,
        {
          borderColor: isDark
            ? "rgba(255, 255, 255, 0.16)"
            : "rgba(255, 255, 255, 0.80)",
          borderTopColor: isDark
            ? "rgba(255, 255, 255, 0.32)"
            : "rgba(255, 255, 255, 0.96)",
        },
        style,
      ]}
    >
      <BlurredSheetBackdrop intensity={intensity} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  portalHost: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 90,
    elevation: 90,
  },
  backdropClip: {
    overflow: "hidden",
  },
  surface: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    overflow: "hidden",
  },
  topSheen: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 76,
  },
});
