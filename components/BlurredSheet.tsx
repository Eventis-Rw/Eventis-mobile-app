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
  PanResponder,
  Platform,
  StyleSheet,
  View,
  type ModalProps,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from "react-native";

import { useTheme } from "@/context/ThemeContext";
import { hapticLight, hapticTick } from "@/utils/haptics";

const USE_NATIVE_DRIVER = Platform.OS !== "web";
const SHEET_DISMISS_THRESHOLD = 84;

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

type SheetDismissContextValue = {
  dismiss: () => void;
  visible: boolean;
  haptics: boolean;
};

const SheetDismissContext = createContext<SheetDismissContextValue | null>(null);
const InsideSheetPortalContext = createContext(false);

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
export type BlurredSheetModalProps = ModalProps & {
  /** Subtle tactile landing tap when the sheet opens (default true). */
  haptics?: boolean;
  /** Allow pulling the sheet downward to dismiss with spring + haptic detent (default true). */
  swipeToDismiss?: boolean;
};

export function BlurredSheetModal({
  visible,
  onRequestClose,
  children,
  animationType = "slide",
  transparent = true,
  statusBarTranslucent = true,
  haptics = true,
  swipeToDismiss = true,
  ...rest
}: BlurredSheetModalProps) {
  const portal = useContext(BlurPortalContext);
  const id = useId();
  const wasVisibleRef = useRef(false);
  const onRequestCloseRef = useRef(onRequestClose);
  onRequestCloseRef.current = onRequestClose;

  const dismissValue = useMemo<SheetDismissContextValue | null>(() => {
    if (!swipeToDismiss || !onRequestClose) return null;
    return {
      dismiss: () => onRequestCloseRef.current?.({} as any),
      visible: Boolean(visible),
      haptics,
    };
  }, [swipeToDismiss, Boolean(onRequestClose), visible, haptics]);

  // Crisp, restrained light haptic only when the sheet transitions closed -> open.
  useEffect(() => {
    const isVisible = Boolean(visible);
    if (isVisible && !wasVisibleRef.current && haptics) {
      hapticLight();
    }
    wasVisibleRef.current = isVisible;
  }, [visible, haptics]);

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
        <InsideSheetPortalContext.Provider value={true}>
          <SheetDismissContext.Provider value={dismissValue}>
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
            </Animated.View>
          </SheetDismissContext.Provider>
        </InsideSheetPortalContext.Provider>,
      );
    } else {
      portal.remove(id);
    }
  }, [visible, children, portal, id, anim, dismissValue]);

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
      <InsideSheetPortalContext.Provider value={true}>
        <SheetDismissContext.Provider value={dismissValue}>
          {children}
        </SheetDismissContext.Provider>
      </InsideSheetPortalContext.Provider>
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
  blurTarget: explicitBlurTarget,
}: {
  intensity?: number;
  borderRadiusStyle?: StyleProp<ViewStyle>;
  /** Optional sibling BlurTargetView ref when rendered inline outside BlurredSheetModal. */
  blurTarget?: BlurTargetRef | null;
}) {
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const rootBlurTarget = useAppBlurTarget();
  const insideSheetPortal = useContext(InsideSheetPortalContext);
  // CRITICAL (Android dimezisBlurView): never target the root BlurTargetView
  // from a descendant rendered inline inside it — blurring an ancestor causes
  // recursive draw loops, blank drawers, or freezes on Android phones.
  const safeAndroidTarget =
    explicitBlurTarget ?? (insideSheetPortal ? rootBlurTarget : null);
  const resolvedIntensity = intensity ?? (isDark ? 88 : 82);
  const inlineAndroidFallback = Platform.OS === "android" && !safeAndroidTarget;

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
      ) : Platform.OS === "android" && safeAndroidTarget ? (
        <BlurView
          intensity={Math.min(resolvedIntensity, 96)}
          blurTarget={safeAndroidTarget}
          blurMethod="dimezisBlurViewSdk31Plus"
          blurReductionFactor={4.0}
          tint={isDark ? "dark" : "light"}
          style={StyleSheet.absoluteFill}
        />
      ) : Platform.OS === "web" ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              backdropFilter: "blur(36px) saturate(1.75)",
              WebkitBackdropFilter: "blur(36px) saturate(1.75)",
            } as any,
          ]}
        />
      ) : null}

      {/* Translucent frosted glass tint veil (tuned for Celebrofy obsidian glass & light glass) */}
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: inlineAndroidFallback
              ? isDark
                ? "rgba(18, 19, 24, 0.95)"
                : "rgba(248, 249, 252, 0.96)"
              : isDark
                ? "rgba(18, 18, 22, 0.42)"
                : "rgba(255, 255, 255, 0.54)",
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
  swipeToDismiss = true,
  blurTarget,
  ...rest
}: ViewProps & {
  intensity?: number;
  swipeToDismiss?: boolean;
  blurTarget?: BlurTargetRef | null;
}) {
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const dismissCtx = useContext(SheetDismissContext);
  const canSwipe = Boolean(swipeToDismiss && dismissCtx && Platform.OS !== "web");

  const dragY = useRef(new Animated.Value(0)).current;
  const detentFiredRef = useRef(false);
  const dismissingRef = useRef(false);
  const dismissCtxRef = useRef(dismissCtx);
  dismissCtxRef.current = dismissCtx;

  useEffect(() => {
    if (dismissCtx?.visible) {
      dismissingRef.current = false;
      detentFiredRef.current = false;
      dragY.setValue(0);
    }
  }, [dismissCtx?.visible, dragY]);

  const finishDrag = useCallback(
    (dy: number, vy: number) => {
      if (dismissingRef.current) return;
      const shouldDismiss =
        dy > SHEET_DISMISS_THRESHOLD || (dy > 32 && vy > 0.75);
      if (shouldDismiss && dismissCtxRef.current) {
        dismissingRef.current = true;
        Animated.timing(dragY, {
          toValue: 420,
          duration: 155,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start(() => {
          dismissCtxRef.current?.dismiss();
          dragY.setValue(0);
          dismissingRef.current = false;
          detentFiredRef.current = false;
        });
      } else {
        detentFiredRef.current = false;
        Animated.spring(dragY, {
          toValue: 0,
          tension: 210,
          friction: 22,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }
    },
    [dragY],
  );

  const handleDragMove = useCallback(
    (dy: number) => {
      if (dismissingRef.current) return;
      const next = dy >= 0 ? dy : dy * 0.12;
      dragY.setValue(next);
      if (dy >= SHEET_DISMISS_THRESHOLD && !detentFiredRef.current) {
        detentFiredRef.current = true;
        if (dismissCtxRef.current?.haptics !== false) {
          hapticTick();
        }
      } else if (dy < SHEET_DISMISS_THRESHOLD - 18 && detentFiredRef.current) {
        detentFiredRef.current = false;
      }
    },
    [dragY],
  );

  // Surface-level responder: lets child ScrollViews/FlatLists scroll normally
  // and passes all taps through untouched, while smoothly dragging the sheet
  // down from its handle, header, or any non-scrollable region.
  const surfacePan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, g) =>
          canSwipe && g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.35,
        onPanResponderGrant: () => {
          detentFiredRef.current = false;
        },
        onPanResponderMove: (_, g) => handleDragMove(g.dy),
        onPanResponderRelease: (_, g) => finishDrag(g.dy, g.vy),
        onPanResponderTerminate: (_, g) => finishDrag(g.dy, g.vy),
      }),
    [canSwipe, handleDragMove, finishDrag],
  );

  return (
    <Animated.View
      {...rest}
      {...(canSwipe ? surfacePan.panHandlers : undefined)}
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
        canSwipe ? { transform: [{ translateY: dragY }] } : undefined,
      ]}
    >
      <BlurredSheetBackdrop intensity={intensity} blurTarget={blurTarget} />
      {children}
    </Animated.View>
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
