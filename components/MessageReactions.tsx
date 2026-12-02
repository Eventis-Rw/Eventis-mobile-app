import { Pressable, StyleSheet, Text, View } from "react-native";

import { useChatColors } from "@/hooks/useChatColors";
import {
  REACTION_EMOJIS,
  type MessageReaction,
} from "@/utils/messageReactions";

export function ReactionPicker({
  reactions = [],
  viewerId,
  accentColor,
  onReact,
}: {
  reactions?: MessageReaction[];
  viewerId?: string;
  accentColor?: string;
  onReact: (emoji: string | null) => void;
}) {
  const colors = useChatColors();
  const accent = accentColor ?? colors.primary;
  const mine = reactions.find(
    (reaction) => reaction.userId === viewerId,
  )?.emoji;

  return (
    <View style={styles.pickerWrap}>
      <View
        style={[
          styles.pickerBar,
          {
            backgroundColor: colors.secondary,
            borderColor: colors.border,
          },
        ]}
      >
        {REACTION_EMOJIS.map((emoji) => {
          const isSelected = mine === emoji;
          return (
            <Pressable
              key={emoji}
              accessibilityRole="button"
              accessibilityLabel={
                isSelected ? `Remove ${emoji} reaction` : `React ${emoji}`
              }
              accessibilityState={{ selected: isSelected }}
              onPress={() => onReact(isSelected ? null : emoji)}
              style={({ pressed }) => [
                styles.choice,
                isSelected && {
                  backgroundColor: `${accent}22`,
                  borderColor: accent,
                  borderWidth: 1.5,
                },
                {
                  transform: [{ scale: pressed ? 0.86 : 1 }],
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Text style={styles.emoji}>{emoji}</Text>
              {isSelected ? (
                <View
                  style={[
                    styles.activeDot,
                    { backgroundColor: accent },
                  ]}
                />
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function MessageReactions({
  reactions = [],
  viewerId,
  align = "left",
  accentColor,
  onPress,
}: {
  reactions?: MessageReaction[];
  viewerId?: string;
  align?: "left" | "right";
  accentColor?: string;
  onPress: () => void;
}) {
  const colors = useChatColors();
  const accent = accentColor ?? colors.primary;
  if (!reactions.length) return null;

  const counts = new Map<string, number>();
  for (const reaction of reactions) {
    counts.set(reaction.emoji, (counts.get(reaction.emoji) ?? 0) + 1);
  }
  if (!counts.size) return null;

  // Sort by highest frequency first, display up to 3 distinct emojis in one sleek pill.
  const ordered = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const topEmojis = ordered.slice(0, 3).map(([emoji]) => emoji);
  const totalCount = reactions.length;
  const hasMine = Boolean(
    viewerId && reactions.some((reaction) => reaction.userId === viewerId),
  );

  const accessibilitySummary = ordered
    .map(([emoji, count]) => `${emoji} ${count}`)
    .join(", ");

  return (
    <Pressable
      onPress={(event) => {
        event.stopPropagation();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={`Reactions: ${accessibilitySummary}${hasMine ? ", including yours" : ""}. Tap to change your reaction`}
      style={({ pressed }) => [
        styles.floatingCapsule,
        {
          alignSelf: align === "right" ? "flex-end" : "flex-start",
          backgroundColor: colors.card,
          borderColor: hasMine
            ? `${accent}80`
            : colors.isDark
              ? "rgba(255,255,255,0.12)"
              : colors.wallpaper,
          opacity: pressed ? 0.78 : 1,
          transform: [{ scale: pressed ? 0.94 : 1 }],
        },
      ]}
    >
      <View style={styles.emojiCluster}>
        {topEmojis.map((emoji) => (
          <Text key={emoji} style={styles.badgeEmoji}>
            {emoji}
          </Text>
        ))}
      </View>
      {totalCount > 1 ? (
        <Text
          style={[
            styles.badgeCount,
            { color: hasMine ? accent : colors.mutedForeground },
          ]}
        >
          {totalCount}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pickerWrap: {
    paddingTop: 2,
    paddingBottom: 12,
  },
  pickerBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  choice: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  emoji: {
    fontSize: 25,
    lineHeight: 30,
  },
  activeDot: {
    position: "absolute",
    bottom: 3,
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  floatingCapsule: {
    marginTop: -9,
    marginHorizontal: 10,
    marginBottom: 2,
    minWidth: 28,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    paddingHorizontal: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    zIndex: 2,
    shadowColor: "#000",
    shadowOpacity: 0.14,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 3,
  },
  emojiCluster: {
    flexDirection: "row",
    alignItems: "center",
    gap: 1,
  },
  badgeEmoji: {
    fontSize: 13.5,
    lineHeight: 16,
  },
  badgeCount: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
    fontVariant: ["tabular-nums"],
    marginLeft: 1,
  },
});
