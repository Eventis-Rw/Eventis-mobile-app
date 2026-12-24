import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, View } from "react-native";

import {
  EventisSaveIcon,
  EventisShareIcon,
} from "@/components/icons/EventisActionIcons";
import { useTheme, type ThemePreference } from "@/context/ThemeContext";
import { useColors } from "@/hooks/useColors";
import { hapticTick } from "@/utils/haptics";

type IconName = React.ComponentProps<typeof Ionicons>["name"];
type Tone = "success" | "warning" | "destructive" | "primary" | "mutedForeground";

/**
 * Clean native grouped settings section: quiet header, crisp obsidian card,
 * and inset hairline dividers aligned to row text.
 */
export function SettingsGroup({
  title,
  footer,
  footerTone = "muted",
  children,
}: {
  title?: string;
  footer?: string;
  /** `error` for a failed save under the group. */
  footerTone?: "muted" | "error";
  children: React.ReactNode;
}) {
  const colors = useColors();
  const rows = React.Children.toArray(children).filter(Boolean);
  if (!rows.length) return null;
  return (
    <View style={styles.group}>
      {title ? (
        <Text style={styles.groupTitle} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      <View style={styles.card}>
        {rows.map((row, i) => (
          <React.Fragment key={i}>
            {i > 0 ? <View style={styles.divider} /> : null}
            {row}
          </React.Fragment>
        ))}
      </View>
      {footer ? (
        <Text
          style={[styles.footer, { color: footerTone === "error" ? colors.destructive : "rgba(255, 255, 255, 0.44)" }]}
          accessibilityLiveRegion={footerTone === "error" ? "polite" : "none"}
        >
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

interface SettingsRowProps {
  icon: IconName;
  iconColor?: string;
  label: string;
  sublabel?: string;
  /** Short status label on the right, e.g. "Verified". */
  badge?: { text: string; tone: Tone };
  /** Omit for a status-only row (no chevron, not pressable). */
  onPress?: () => void;
  destructive?: boolean;
  busy?: boolean;
  /** Opens outside the app (mail, browser): shows an external icon instead of a chevron. */
  external?: boolean;
  /** Override trailing icon (e.g. chevron-down for expandable rows). */
  trailingIcon?: IconName;
}

export function SettingsRow({
  icon,
  iconColor,
  label,
  sublabel,
  badge,
  onPress,
  destructive,
  busy,
  external,
  trailingIcon,
}: SettingsRowProps) {
  const colors = useColors();
  const tint = destructive ? "#F87171" : (iconColor ?? "rgba(255, 255, 255, 0.78)");
  const content = (
    <>
      <View style={styles.iconSlot}>
        {icon === "share-social" || icon === "share-social-outline" ? (
          <EventisShareIcon size={19} color={tint} />
        ) : icon === "bookmark" || icon === "bookmark-outline" ? (
          <EventisSaveIcon saved={icon === "bookmark"} size={19} color={tint} />
        ) : icon === "log-out-outline" || icon === "log-out" ? (
          <MaterialIcons name="logout" size={20} color={tint} />
        ) : (
          <Ionicons name={icon} size={20} color={tint} />
        )}
      </View>
      <View style={styles.copy}>
        <Text
          style={[styles.label, { color: destructive ? "#F87171" : "#FFFFFF" }]}
          numberOfLines={1}
        >
          {label}
        </Text>
        {sublabel ? (
          <Text style={styles.sublabel} numberOfLines={2}>
            {sublabel}
          </Text>
        ) : null}
      </View>
      {badge ? (
        <View style={[styles.badge, { backgroundColor: `${colors[badge.tone]}1E` }]}>
          <Text style={[styles.badgeText, { color: colors[badge.tone] }]}>{badge.text}</Text>
        </View>
      ) : null}
      {busy ? (
        <ActivityIndicator size="small" color={tint} />
      ) : onPress && !destructive ? (
        <Ionicons
          name={trailingIcon ?? (external ? "open-outline" : "chevron-forward")}
          size={16}
          color="rgba(255, 255, 255, 0.3)"
        />
      ) : null}
    </>
  );

  if (!onPress) {
    return (
      <View style={styles.row} accessible accessibilityLabel={[label, sublabel, badge?.text].filter(Boolean).join(", ")}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      accessibilityRole={external ? "link" : "button"}
      accessibilityLabel={[label, sublabel, badge?.text].filter(Boolean).join(", ")}
      accessibilityState={{ busy }}
    >
      {content}
    </Pressable>
  );
}

/** A setting that saves when switched. Shows a spinner while the save is in flight. */
export function SettingsToggleRow({
  icon,
  label,
  sublabel,
  value,
  onChange,
  pending,
  disabled,
}: {
  icon: IconName;
  label: string;
  sublabel?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  pending?: boolean;
  disabled?: boolean;
}) {
  const colors = useColors();
  return (
    <View style={styles.row}>
      <View style={styles.iconSlot}>
        <Ionicons name={icon} size={20} color="rgba(255, 255, 255, 0.78)" />
      </View>
      <View style={styles.copy}>
        <Text style={styles.label}>{label}</Text>
        {sublabel ? (
          <Text style={styles.sublabel} numberOfLines={2}>
            {sublabel}
          </Text>
        ) : null}
      </View>
      {pending ? <ActivityIndicator size="small" color={colors.primary} /> : null}
      <Switch
        value={value}
        onValueChange={(next) => {
          hapticTick();
          onChange(next);
        }}
        disabled={disabled || pending}
        trackColor={{ true: "#F5B82E", false: "#2A2A32" }}
        thumbColor="#FFFFFF"
        ios_backgroundColor="#2A2A32"
        accessibilityLabel={label}
        accessibilityHint={sublabel}
        accessibilityState={{ checked: value, busy: pending, disabled: disabled || pending }}
      />
    </View>
  );
}

const THEME_OPTIONS: { id: ThemePreference; label: string; icon: IconName }[] = [
  { id: "system", label: "Auto", icon: "phone-portrait-outline" },
  { id: "light", label: "Light", icon: "sunny-outline" },
  { id: "dark", label: "Dark", icon: "moon-outline" },
];

/** Light / dark / follow-the-device. Applies immediately and is remembered on the device. */
export function AppearanceRow() {
  const colors = useColors();
  const { preference, setPreference } = useTheme();
  return (
    <View style={styles.appearance}>
      <View style={styles.appearanceHeader}>
        <View style={styles.iconSlot}>
          <Ionicons name="contrast-outline" size={20} color="rgba(255, 255, 255, 0.78)" />
        </View>
        <View style={styles.copy}>
          <Text style={styles.label}>Appearance</Text>
          <Text style={styles.sublabel}>Auto follows your device</Text>
        </View>
      </View>
      <View style={[styles.segment, { backgroundColor: "#1D1D23" }]} accessibilityRole="radiogroup">
        {THEME_OPTIONS.map((option) => {
          const selected = preference === option.id;
          return (
            <Pressable
              key={option.id}
              onPress={() => {
                hapticTick();
                setPreference(option.id);
              }}
              style={[styles.segmentOption, selected && { backgroundColor: colors.primary }]}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={`${option.label} theme`}
            >
              <Ionicons name={option.icon} size={14} color={selected ? "#141108" : "rgba(255, 255, 255, 0.6)"} />
              <Text
                style={[
                  styles.segmentText,
                  { color: selected ? "#141108" : "rgba(255, 255, 255, 0.6)", fontFamily: selected ? "Inter_600SemiBold" : "Inter_400Regular" },
                ]}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 7 },
  groupTitle: {
    color: "rgba(255, 255, 255, 0.46)",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    paddingHorizontal: 6,
  },
  card: {
    backgroundColor: "#141418",
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.07)",
    overflow: "hidden",
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.07)",
    marginLeft: 54,
  },
  footer: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: "Inter_400Regular",
    paddingHorizontal: 6,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 50,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  rowPressed: {
    backgroundColor: "rgba(255, 255, 255, 0.045)",
  },
  iconSlot: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  copy: { flex: 1, minWidth: 0, gap: 1.5 },
  label: {
    color: "#FFFFFF",
    fontSize: 15,
    lineHeight: 20,
    fontFamily: "Inter_500Medium",
  },
  sublabel: {
    color: "rgba(255, 255, 255, 0.46)",
    fontSize: 12.5,
    lineHeight: 17,
    fontFamily: "Inter_400Regular",
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    flexShrink: 0,
  },
  badgeText: { fontSize: 11.5, fontFamily: "Inter_600SemiBold" },
  appearance: { paddingHorizontal: 14, paddingVertical: 12, gap: 10 },
  appearanceHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  segment: { flexDirection: "row", borderRadius: 10, padding: 3, gap: 3 },
  segmentOption: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 36,
    borderRadius: 8,
  },
  segmentText: { fontSize: 13 },
});
