import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import {
  EventisSaveIcon,
  EventisShareIcon,
} from "@/components/icons/EventisActionIcons";
import { useColors } from "@/hooks/useColors";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

interface ProfileSectionProps {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
}

/** Titled block on the profile screen with an optional "See all" style link. */
export function ProfileSection({ title, actionLabel, onAction, children }: ProfileSectionProps) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title.toUpperCase()}</Text>
        {actionLabel && onAction ? (
          <Pressable
            onPress={onAction}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`${actionLabel}: ${title}`}
            style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
          >
            <Text style={styles.sectionAction}>{actionLabel}</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

export interface ProfileStat {
  label: string;
  value: number | string;
  icon: IconName;
  onPress?: () => void;
}

export function ProfileStatGrid({ stats }: { stats: ProfileStat[] }) {
  return (
    <View style={styles.statGrid}>
      {stats.map((stat) => (
        <Pressable
          key={stat.label}
          onPress={stat.onPress}
          disabled={!stat.onPress}
          style={({ pressed }) => [styles.statCell, { opacity: pressed && stat.onPress ? 0.8 : 1 }]}
          accessibilityRole={stat.onPress ? "button" : "text"}
          accessibilityLabel={`${stat.value} ${stat.label}`}
        >
          <View style={styles.statCard}>
            <View style={styles.statIconBadge}>
              <Ionicons name={stat.icon} size={16} color="#F5B82E" />
            </View>
            <Text style={styles.statValue}>{stat.value}</Text>
            <Text style={styles.statLabel} numberOfLines={1}>
              {stat.label}
            </Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

interface ProfileNavRowProps {
  icon: IconName;
  label: string;
  sublabel?: string;
  onPress: () => void;
}

export function ProfileNavRow({ icon, label, sublabel, onPress }: ProfileNavRowProps) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.navRow, { opacity: pressed ? 0.72 : 1 }]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={styles.navIcon}>
        {icon === "bookmark" || icon === "bookmark-outline" ? (
          <EventisSaveIcon saved={icon === "bookmark"} size={18} color="#F5B82E" />
        ) : icon === "share-social" || icon === "share-social-outline" ? (
          <EventisShareIcon size={18} color="#F5B82E" />
        ) : (
          <Ionicons name={icon} size={18} color="#F5B82E" />
        )}
      </View>
      <View style={styles.navCopy}>
        <Text style={styles.navLabel}>{label}</Text>
        {sublabel ? (
          <Text style={styles.navSublabel} numberOfLines={1}>
            {sublabel}
          </Text>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={16} color="rgba(255, 255, 255, 0.36)" />
    </Pressable>
  );
}

/** Groups rows into one sleek Eventis obsidian card with subtle dividers. */
export function ProfileCard({ children }: { children: React.ReactNode }) {
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={styles.card}>
      {rows.map((row, i) => (
        <React.Fragment key={i}>
          {i > 0 ? <View style={styles.divider} /> : null}
          {row}
        </React.Fragment>
      ))}
    </View>
  );
}

type SectionStateProps =
  | { kind: "loading"; message: string }
  | { kind: "empty"; icon: IconName; title: string; message: string; actionLabel?: string; onAction?: () => void }
  | { kind: "error"; message: string; onRetry: () => void };

/** Inline loading / empty / error placeholder for a single profile section. */
export function SectionState(props: SectionStateProps) {
  const colors = useColors();

  if (props.kind === "loading") {
    return (
      <View style={styles.state}>
        <ActivityIndicator color="#F5B82E" />
        <Text style={styles.stateText}>{props.message}</Text>
      </View>
    );
  }

  const isError = props.kind === "error";
  const actionLabel = isError ? "Try again" : props.actionLabel;
  const onAction = isError ? props.onRetry : props.onAction;

  return (
    <View style={styles.state}>
      <View
        style={[
          styles.stateIconRing,
          isError ? styles.stateIconRingError : styles.stateIconRingGold,
        ]}
      >
        {!isError && (props.icon === "bookmark" || props.icon === "bookmark-outline") ? (
          <EventisSaveIcon saved={props.icon === "bookmark"} size={24} color="#F5B82E" />
        ) : (
          <Ionicons
            name={isError ? "cloud-offline-outline" : props.icon}
            size={24}
            color={isError ? colors.destructive : "#F5B82E"}
          />
        )}
      </View>
      <Text style={styles.stateTitle}>
        {isError ? "Couldn't load this section" : props.title}
      </Text>
      <Text style={styles.stateText}>{props.message}</Text>
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          style={({ pressed }) => [styles.stateBtn, { opacity: pressed ? 0.85 : 1 }]}
          accessibilityRole="button"
        >
          <Text style={styles.stateBtnText}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Single-select filter pills with optional counts. */
export function FilterChips<K extends string>({
  options,
  active,
  onChange,
}: {
  options: { key: K; label: string; count: number }[];
  active: K;
  onChange: (key: K) => void;
}) {
  return (
    <View style={styles.chips} accessibilityRole="tablist">
      {options.map((option) => {
        const selected = option.key === active;
        return (
          <Pressable
            key={option.key}
            onPress={() => onChange(option.key)}
            style={({ pressed }) => [
              styles.chip,
              selected ? styles.chipActive : styles.chipInactive,
              { opacity: pressed ? 0.82 : 1 },
            ]}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
          >
            <Text style={[styles.chipText, selected ? styles.chipTextActive : styles.chipTextInactive]}>
              {option.label}
              {option.count ? ` · ${option.count}` : ""}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function InlineError({ message }: { message: string }) {
  const colors = useColors();
  return (
    <View style={styles.inlineError} accessibilityLiveRegion="polite">
      <Ionicons name="alert-circle" size={16} color={colors.destructive} />
      <Text style={[styles.inlineErrorText, { color: colors.destructive }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 11 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
  },
  sectionTitle: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 11.5,
    letterSpacing: 1,
    fontFamily: "Inter_600SemiBold",
  },
  sectionAction: {
    color: "#F5B82E",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  statGrid: { flexDirection: "row", gap: 10 },
  statCell: { flex: 1 },
  statCard: {
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 8,
    gap: 5,
    borderRadius: 20,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  statIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 11,
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  statValue: {
    color: "#FFFFFF",
    fontSize: 19,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  statLabel: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  card: {
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 22,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  navRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
  },
  navIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  navCopy: { flex: 1, minWidth: 0 },
  navLabel: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
  },
  navSublabel: {
    color: "rgba(255, 255, 255, 0.52)",
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    marginTop: 1.5,
  },
  state: {
    alignItems: "center",
    paddingVertical: 30,
    paddingHorizontal: 22,
    gap: 8,
    borderRadius: 22,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  stateIconRing: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  stateIconRingGold: {
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.24)",
  },
  stateIconRingError: {
    backgroundColor: "rgba(239, 68, 68, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(239, 68, 68, 0.24)",
  },
  stateTitle: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  stateText: {
    color: "rgba(255, 255, 255, 0.58)",
    fontSize: 13.5,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  stateBtn: {
    marginTop: 10,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
  stateBtnText: {
    color: "#141108",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  chips: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  chip: {
    paddingHorizontal: 14,
    minHeight: 36,
    justifyContent: "center",
    borderRadius: 999,
    borderWidth: 1,
  },
  chipActive: {
    backgroundColor: "#F5B82E",
    borderColor: "#F5B82E",
  },
  chipInactive: {
    backgroundColor: "#151519",
    borderColor: "rgba(255, 255, 255, 0.09)",
  },
  chipText: { fontSize: 13 },
  chipTextActive: {
    color: "#141108",
    fontFamily: "Inter_700Bold",
  },
  chipTextInactive: {
    color: "rgba(255, 255, 255, 0.78)",
    fontFamily: "Inter_500Medium",
  },
  inlineError: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 4 },
  inlineErrorText: { flex: 1, fontSize: 13, fontFamily: "Inter_500Medium" },
});
