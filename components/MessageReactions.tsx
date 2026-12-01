import { Pressable, StyleSheet, Text, View } from "react-native";
import { useColors } from "@/hooks/useColors";
import {
  REACTION_EMOJIS,
  type MessageReaction,
} from "@/utils/messageReactions";

export function ReactionPicker({
  reactions = [],
  viewerId,
  onReact,
}: {
  reactions?: MessageReaction[];
  viewerId?: string;
  onReact: (emoji: string | null) => void;
}) {
  const colors = useColors();
  const mine = reactions.find(
    (reaction) => reaction.userId === viewerId,
  )?.emoji;
  return (
    <View style={styles.picker}>
      {REACTION_EMOJIS.map((emoji) => (
        <Pressable
          key={emoji}
          accessibilityRole="button"
          accessibilityLabel={
            mine === emoji ? `Remove ${emoji} reaction` : `React ${emoji}`
          }
          accessibilityState={{ selected: mine === emoji }}
          onPress={() => onReact(mine === emoji ? null : emoji)}
          style={[
            styles.choice,
            {
              backgroundColor:
                mine === emoji ? colors.primary + "30" : colors.secondary,
            },
          ]}
        >
          <Text style={styles.emoji}>{emoji}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function MessageReactions({
  reactions = [],
  viewerId,
  onPress,
}: {
  reactions?: MessageReaction[];
  viewerId?: string;
  onPress: () => void;
}) {
  const colors = useColors();
  const counts = new Map<string, number>();
  for (const reaction of reactions)
    counts.set(reaction.emoji, (counts.get(reaction.emoji) ?? 0) + 1);
  if (!counts.size) return null;
  return (
    <View style={styles.counts}>
      {[...counts].map(([emoji, count]) => {
        const mine = reactions.some(
          (reaction) =>
            reaction.userId === viewerId && reaction.emoji === emoji,
        );
        return (
          <Pressable
            key={emoji}
            onPress={(event) => {
              event.stopPropagation();
              onPress();
            }}
            accessibilityRole="button"
            accessibilityLabel={`${emoji}, ${count} reaction${count === 1 ? "" : "s"}${mine ? ", including yours" : ""}. Change your reaction`}
            style={[
              styles.pill,
              {
                backgroundColor: mine
                  ? colors.primary + "30"
                  : colors.secondary,
                borderColor: mine ? colors.primary : colors.border,
              },
            ]}
          >
            <Text style={{ color: colors.foreground }}>
              {emoji} {count}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
const styles = StyleSheet.create({
  picker: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 4,
    paddingVertical: 12,
    paddingHorizontal: 8,
  },
  choice: {
    minWidth: 42,
    minHeight: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  emoji: { fontSize: 24 },
  counts: { flexDirection: "row", flexWrap: "wrap", gap: 4, paddingTop: 6 },
  pill: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
});
