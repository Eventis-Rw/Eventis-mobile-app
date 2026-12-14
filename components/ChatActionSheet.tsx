import { Ionicons } from "@expo/vector-icons";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import {
  BlurredSheetBackdrop,
  BlurredSheetModal,
  BlurredSheetSurface,
} from "@/components/BlurredSheet";
import { useChatColors } from "@/hooks/useChatColors";

export interface ChatAction {
  label: string;
  subtitle?: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  iconColor?: string;
  iconBg?: string;
  destructive?: boolean;
  /** Keeps the modal open when transitioning to a nested view inside the same modal (avoids iOS dual-Modal collisions). */
  keepOpen?: boolean;
  onPress: () => void;
}

export function ChatActionSheet({
  visible,
  title,
  subtitle,
  actions,
  header,
  preview,
  customContent,
  hideMenu = false,
  layout = "grid",
  presentation = "sheet",
  inline = false,
  onClose,
}: {
  visible: boolean;
  title?: string;
  subtitle?: string;
  actions: ChatAction[];
  header?: React.ReactNode;
  /** Optional focused message preview rendered above the centered context menu. */
  preview?: React.ReactNode;
  /** Replaces header, preview, and action menu inside the same centered glass modal (e.g. Delete confirmation). */
  customContent?: React.ReactNode;
  /** Hides the action list & preview when the header expands into a full picker (e.g. All Emojis). */
  hideMenu?: boolean;
  layout?: "grid" | "list";
  /** "sheet" slides up from the bottom; "centered" renders a WhatsApp-style centered frosted modal. */
  presentation?: "sheet" | "centered";
  /** Docked in the chat layout (like the emoji panel) instead of a full-screen modal — keeps the composer visible above it, WhatsApp-style. */
  inline?: boolean;
  onClose: () => void;
}) {
  const colors = useChatColors();
  const insets = useAppSafeAreaInsets();
  const isGrid = layout === "grid";

  if (inline && !visible) return null;

  if (presentation === "centered") {
    return (
      <BlurredSheetModal
        visible={visible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={onClose}
      >
        <View style={styles.centeredOverlay}>
          <BlurredSheetBackdrop intensity={36} />
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, styles.centeredScrim]}
          />
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onClose}
            accessibilityLabel="Dismiss actions"
          />

          <View
            pointerEvents="box-none"
            style={[
              styles.centeredStack,
              {
                paddingTop: Math.max(insets.top, 20) + 12,
                paddingBottom: Math.max(insets.bottom, 20) + 12,
              },
            ]}
          >
            {customContent ? (
              customContent
            ) : (
              <>
                {header ? <View style={styles.centeredHeader}>{header}</View> : null}

                {!hideMenu && preview ? (
                  <View style={styles.centeredPreviewWrap}>{preview}</View>
                ) : null}

                {!hideMenu ? (
                  <View
                    accessibilityViewIsModal
                    style={styles.centeredMenuCard}
                  >
                    <BlurredSheetBackdrop
                      intensity={88}
                      borderRadiusStyle={styles.centeredMenuRadius}
                    />
                    <View style={styles.centeredMenuVeil} pointerEvents="none" />
                    <ScrollView
                      showsVerticalScrollIndicator={false}
                      bounces={false}
                    >
                      {actions.map((action, index) => (
                        <Pressable
                          key={`${action.label}-${index}`}
                          onPress={() => {
                            if (!action.keepOpen) onClose();
                            action.onPress();
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={action.label}
                          style={({ pressed }) => [
                            styles.centeredRow,
                            index > 0 && styles.centeredRowDivider,
                            pressed && styles.centeredRowPressed,
                          ]}
                        >
                          <View style={styles.centeredRowCopy}>
                            <Text
                              style={[
                                styles.centeredRowLabel,
                                {
                                  color: action.destructive
                                    ? "#EF4444"
                                    : "#F8FAFC",
                                },
                              ]}
                              numberOfLines={1}
                            >
                              {action.label}
                            </Text>
                            {action.subtitle ? (
                              <Text
                                style={styles.centeredRowSub}
                                numberOfLines={1}
                              >
                                {action.subtitle}
                              </Text>
                            ) : null}
                          </View>
                          <Ionicons
                            name={action.icon}
                            size={20}
                            color={
                              action.destructive
                                ? "#EF4444"
                                : action.iconColor ?? "rgba(248, 250, 252, 0.88)"
                            }
                          />
                        </Pressable>
                      ))}
                    </ScrollView>
                  </View>
                ) : null}
              </>
            )}
          </View>
        </View>
      </BlurredSheetModal>
    );
  }

  const body = (
    <>
      {!inline ? <View style={styles.handle} /> : null}
      {header}

      {title && !isGrid ? (
        <Text
          accessibilityRole="header"
          style={[styles.title, { color: colors.foreground }]}
        >
          {title}
        </Text>
      ) : null}

      {subtitle && !isGrid ? (
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          {subtitle}
        </Text>
      ) : null}

      {isGrid ? (
        /* WhatsApp-style attachment grid */
        <View style={[styles.gridContainer, inline && styles.gridContainerCompact]}>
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
                styles.gridItem,
                inline && styles.gridItemCompact,
                {
                  opacity: pressed ? 0.7 : 1,
                  transform: [{ scale: pressed ? 0.93 : 1 }],
                },
              ]}
            >
              <View
                style={[
                  styles.gridCircle,
                  inline && styles.gridCircleCompact,
                  {
                    backgroundColor: inline
                      ? colors.secondary
                      : action.iconBg ?? (action.destructive ? "#EF4444" : "#8B5CF6"),
                  },
                ]}
              >
                <Ionicons
                  name={action.icon}
                  size={inline ? 16 : 26}
                  color={
                    inline
                      ? action.iconBg ?? (action.destructive ? "#EF4444" : colors.primary)
                      : action.iconColor ?? "#FFFFFF"
                  }
                />
              </View>
              <Text
                numberOfLines={1}
                style={[
                  styles.gridLabel,
                  inline && styles.gridLabelCompact,
                  { color: colors.foreground },
                ]}
              >
                {action.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : (
        /* Classic list format (for message actions / reporting) */
        <>
          <ScrollView showsVerticalScrollIndicator={false}>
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
                  styles.action,
                  {
                    backgroundColor: pressed ? colors.secondary : "transparent",
                  },
                ]}
              >
                <View
                  style={[
                    styles.actionIconBox,
                    {
                      backgroundColor:
                        action.iconBg ??
                        (action.destructive
                          ? "rgba(239, 68, 68, 0.12)"
                          : colors.secondary),
                    },
                  ]}
                >
                  <Ionicons
                    name={action.icon}
                    size={22}
                    color={
                      action.iconColor ??
                      (action.destructive ? colors.destructive : colors.primary)
                    }
                  />
                </View>
                <View style={styles.actionTextBox}>
                  <Text
                    style={[
                      styles.label,
                      {
                        color: action.destructive
                          ? colors.destructive
                          : colors.foreground,
                      },
                    ]}
                  >
                    {action.label}
                  </Text>
                  {action.subtitle ? (
                    <Text
                      style={[
                        styles.actionSubtitle,
                        { color: colors.mutedForeground },
                      ]}
                      numberOfLines={1}
                    >
                      {action.subtitle}
                    </Text>
                  ) : null}
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={16}
                  color={colors.mutedForeground}
                  style={{ opacity: 0.5 }}
                />
              </Pressable>
            ))}
          </ScrollView>
          {!inline ? (
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              style={[styles.cancel, { backgroundColor: colors.secondary }]}
            >
              <Text style={[styles.cancelLabel, { color: colors.foreground }]}>
                Cancel
              </Text>
            </Pressable>
          ) : null}
        </>
      )}
    </>
  );

  if (inline) {
    return (
      <BlurredSheetSurface
        accessibilityViewIsModal
        style={[
          styles.inlinePanel,
          { paddingBottom: Math.max(insets.bottom, 10) },
        ]}
      >
        {body}
      </BlurredSheetSurface>
    );
  }

  return (
    <BlurredSheetModal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={[styles.overlay, { backgroundColor: "rgba(0, 0, 0, 0.30)" }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Dismiss actions"
        />
        <BlurredSheetSurface
          accessibilityViewIsModal
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, 16) + 12 },
          ]}
        >
          {body}
        </BlurredSheetSurface>
      </View>
    </BlurredSheetModal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0, 0, 0, 0.52)",
  },
  sheet: {
    width: "100%",
    maxWidth: 580,
    alignSelf: "center",
    maxHeight: "82%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: 0,
    paddingHorizontal: 16,
    paddingTop: 12,
    elevation: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.25,
    shadowRadius: 18,
  },
  /* Docked panel below the composer, like the emoji picker — no overlay/backdrop. */
  inlinePanel: {
    width: "100%",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingTop: 10,
    paddingBottom: 10,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(150, 150, 150, 0.4)",
    alignSelf: "center",
    marginBottom: 16,
  },
  /* WhatsApp-style Grid Layout */
  gridContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-start",
    paddingHorizontal: 8,
    paddingBottom: 8,
  },
  gridContainerCompact: {
    paddingHorizontal: 0,
    paddingBottom: 0,
  },
  gridItem: {
    width: "33.33%",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
  },
  gridItemCompact: {
    width: "25%",
    paddingVertical: 4,
  },
  gridCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 4,
    elevation: 4,
  },
  /* Compact, WhatsApp-sized circle for the panel docked above the keyboard. */
  gridCircleCompact: {
    width: 38,
    height: 38,
    borderRadius: 19,
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
  },
  gridLabel: {
    marginTop: 8,
    fontFamily: "Inter_500Medium",
    fontSize: 12.5,
    textAlign: "center",
  },
  gridLabelCompact: {
    marginTop: 4,
    fontSize: 10,
  },
  /* List Layout (for context / message actions) */
  title: {
    fontFamily: "Inter_700Bold",
    fontSize: 18,
    marginBottom: 6,
    paddingHorizontal: 8,
  },
  subtitle: {
    fontFamily: "Inter_400Regular",
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 12,
    paddingHorizontal: 8,
  },
  action: {
    minHeight: 54,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  actionIconBox: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  actionTextBox: {
    flex: 1,
    gap: 2,
  },
  label: { fontFamily: "Inter_600SemiBold", fontSize: 15 },
  actionSubtitle: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
  },
  cancel: {
    minHeight: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 14,
  },
  cancelLabel: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 15,
  },
  /* WhatsApp-style Centered Focused Modal */
  centeredOverlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  centeredScrim: {
    backgroundColor: "rgba(5, 6, 10, 0.34)",
  },
  centeredStack: {
    width: "86%",
    maxWidth: 332,
    maxHeight: "84%",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  centeredHeader: {
    width: "100%",
    alignItems: "center",
  },
  centeredPreviewWrap: {
    width: "100%",
  },
  centeredMenuRadius: {
    borderRadius: 22,
  },
  centeredMenuCard: {
    width: "100%",
    maxWidth: 276,
    maxHeight: 350,
    borderRadius: 22,
    overflow: "hidden",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.24)",
    borderTopColor: "rgba(255, 255, 255, 0.36)",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.42,
    shadowRadius: 24,
    elevation: 18,
  },
  centeredMenuVeil: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(16, 18, 24, 0.28)",
  },
  centeredRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 14,
    paddingHorizontal: 18,
    minHeight: 48,
    paddingVertical: 11,
  },
  centeredRowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.12)",
  },
  centeredRowPressed: {
    backgroundColor: "rgba(255, 255, 255, 0.12)",
  },
  centeredRowCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  centeredRowLabel: {
    fontFamily: "Inter_500Medium",
    fontSize: 15.5,
  },
  centeredRowSub: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    color: "rgba(226, 232, 240, 0.56)",
  },
});
