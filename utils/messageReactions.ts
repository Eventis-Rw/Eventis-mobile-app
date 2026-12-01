export const REACTION_EMOJIS = ["❤️", "👍", "😂", "😮", "😢", "🙏"] as const;
export type MessageReaction = { userId: string; emoji: string };

export function replaceReaction(
  reactions: MessageReaction[] = [],
  userId: string,
  emoji: string | null,
): MessageReaction[] {
  const others = reactions.filter((reaction) => reaction.userId !== userId);
  return emoji ? [...others, { userId, emoji }] : others;
}

export type MessageReactionUpdate = {
  messageId: string;
  reactions: MessageReaction[];
};
const listeners = new Set<(update: MessageReactionUpdate) => void>();

export function publishMessageReactionUpdate(update: MessageReactionUpdate) {
  listeners.forEach((listener) => listener(update));
}

export function subscribeMessageReactions(
  listener: (update: MessageReactionUpdate) => void,
) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
