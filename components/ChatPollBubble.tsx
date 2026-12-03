import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useChatColors } from "@/hooks/useChatColors";
import type { ChatPoll } from "@/services/chatService";

export function ChatPollBubble({
  poll,
  yourUserId,
  resolveName,
  onVote,
  onRetract,
  disabled,
  onPrimary = false,
}: {
  poll: ChatPoll;
  yourUserId: string | undefined;
  resolveName: (userId: string) => string;
  onVote: (pollOptionId: string) => void;
  onRetract: () => void;
  disabled?: boolean;
  onPrimary?: boolean;
}) {
  const colors = useChatColors();
  const yourOptionId = yourUserId
    ? poll.options.find((option) => option.voterIds.includes(yourUserId))?.id
    : undefined;

  const fg = onPrimary ? "#FFFFFF" : colors.foreground;
  const mutedFg = onPrimary ? "rgba(255,255,255,0.78)" : colors.mutedForeground;
  const accentFg = onPrimary ? "#FFFFFF" : colors.primary;
  const optionBorder = onPrimary ? "rgba(255,255,255,0.28)" : colors.border;
  const optionBorderMine = onPrimary ? "#FFFFFF" : colors.primary;
  const optionFill = onPrimary ? "rgba(255,255,255,0.16)" : colors.secondary;
  const optionFillMine = onPrimary ? "rgba(255,255,255,0.28)" : `${colors.primary}26`;

  return (
    <View style={styles.wrap}>
      <View style={styles.questionRow}>
        <Ionicons name="bar-chart" size={16} color={accentFg} />
        <Text style={[styles.question, { color: fg }]}>
          {poll.question}
        </Text>
      </View>
      {poll.options.map((option) => {
        const pct =
          poll.totalVotes > 0
            ? Math.round((option.voterIds.length / poll.totalVotes) * 100)
            : 0;
        const mine = option.id === yourOptionId;
        return (
          <Pressable
            key={option.id}
            disabled={disabled}
            onPress={() => (mine ? onRetract() : onVote(option.id))}
            accessibilityRole="button"
            accessibilityLabel={`${option.text}, ${option.voterIds.length} vote${
              option.voterIds.length === 1 ? "" : "s"
            }${mine ? ", your vote" : ""}`}
            style={[
              styles.option,
              { borderColor: mine ? optionBorderMine : optionBorder },
            ]}
          >
            <View
              style={[
                styles.optionFill,
                {
                  width: `${pct}%`,
                  backgroundColor: mine ? optionFillMine : optionFill,
                },
              ]}
            />
            <View style={styles.optionRow}>
              {mine ? (
                <Ionicons name="checkmark-circle" size={15} color={accentFg} />
              ) : null}
              <Text numberOfLines={2} style={[styles.optionText, { color: fg }]}>
                {option.text}
              </Text>
              <Text style={[styles.optionPct, { color: mutedFg }]}>
                {pct}%
              </Text>
            </View>
            {option.voterIds.length > 0 ? (
              <Text numberOfLines={1} style={[styles.voters, { color: mutedFg }]}>
                {option.voterIds
                  .map((id) => (id === yourUserId ? "You" : resolveName(id)))
                  .join(", ")}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
      <Text style={[styles.total, { color: mutedFg }]}>
        {poll.totalVotes} vote{poll.totalVotes === 1 ? "" : "s"} · Tap an option to vote
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 6,
    minWidth: 220,
    maxWidth: 280,
    gap: 7,
  },
  questionRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginBottom: 2,
  },
  question: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  option: {
    borderRadius: 10,
    borderWidth: 1,
    overflow: "hidden",
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  optionFill: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  optionText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  optionPct: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  voters: {
    fontSize: 10.5,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  total: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
});
