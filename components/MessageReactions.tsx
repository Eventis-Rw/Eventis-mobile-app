import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { BlurredSheetBackdrop } from "@/components/BlurredSheet";
import { useChatColors } from "@/hooks/useChatColors";
import { hapticTick } from "@/utils/haptics";
import {
  REACTION_EMOJIS,
  type MessageReaction,
} from "@/utils/messageReactions";

type EmojiEntry = { emoji: string; keywords: string };

const EMOJI_CATEGORIES: {
  id: string;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  items: EmojiEntry[];
}[] = [
  {
    id: "smileys",
    label: "Smileys",
    icon: "happy-outline",
    items: [
      { emoji: "😀", keywords: "grin smile happy" },
      { emoji: "😃", keywords: "smile happy joy" },
      { emoji: "😄", keywords: "laugh smile happy" },
      { emoji: "😁", keywords: "grin beam" },
      { emoji: "😆", keywords: "laugh haha" },
      { emoji: "😅", keywords: "sweat laugh relief" },
      { emoji: "🤣", keywords: "rofl laugh funny" },
      { emoji: "😂", keywords: "joy tears laugh" },
      { emoji: "🙂", keywords: "slight smile" },
      { emoji: "😉", keywords: "wink" },
      { emoji: "😊", keywords: "blush warm smile" },
      { emoji: "😇", keywords: "angel innocent" },
      { emoji: "🥰", keywords: "love hearts adore" },
      { emoji: "😍", keywords: "heart eyes love" },
      { emoji: "🤩", keywords: "star struck amazed" },
      { emoji: "😘", keywords: "kiss love" },
      { emoji: "😋", keywords: "yum delicious" },
      { emoji: "😜", keywords: "wink tongue playful" },
      { emoji: "🤪", keywords: "crazy goofy" },
      { emoji: "🤨", keywords: "raised eyebrow" },
      { emoji: "🧐", keywords: "monocle curious" },
      { emoji: "🤓", keywords: "nerd glasses" },
      { emoji: "😎", keywords: "cool sunglasses" },
      { emoji: "🥳", keywords: "party celebrate" },
      { emoji: "😏", keywords: "smirk" },
      { emoji: "😒", keywords: "unamused" },
      { emoji: "🙄", keywords: "eye roll" },
      { emoji: "😬", keywords: "grimace awkward" },
      { emoji: "😌", keywords: "relieved peaceful" },
      { emoji: "😔", keywords: "pensive sad" },
      { emoji: "😴", keywords: "sleep tired" },
      { emoji: "🤒", keywords: "sick" },
      { emoji: "🤯", keywords: "mind blown shocked" },
      { emoji: "😳", keywords: "flushed embarrassed" },
      { emoji: "🥺", keywords: "pleading puppy eyes" },
      { emoji: "😢", keywords: "cry sad tear" },
      { emoji: "😭", keywords: "sob crying" },
      { emoji: "😤", keywords: "huff proud" },
      { emoji: "😠", keywords: "angry mad" },
      { emoji: "🤬", keywords: "cursing furious" },
      { emoji: "😱", keywords: "scream shocked" },
      { emoji: "🤔", keywords: "thinking hmm" },
      { emoji: "🤭", keywords: "giggle oops" },
      { emoji: "🤫", keywords: "shh quiet secret" },
      { emoji: "🫡", keywords: "salute respect" },
      { emoji: "🤗", keywords: "hug warm" },
      { emoji: "😮", keywords: "wow surprised" },
      { emoji: "🫠", keywords: "melting" },
    ],
  },
  {
    id: "gestures",
    label: "Hands",
    icon: "hand-left-outline",
    items: [
      { emoji: "👍", keywords: "thumbs up yes good ok" },
      { emoji: "👎", keywords: "thumbs down no" },
      { emoji: "👏", keywords: "clap applause bravo" },
      { emoji: "🙌", keywords: "raised hands praise yay" },
      { emoji: "🫶", keywords: "heart hands love" },
      { emoji: "🙏", keywords: "pray please thanks" },
      { emoji: "🤝", keywords: "handshake deal agree" },
      { emoji: "👌", keywords: "ok perfect" },
      { emoji: "🤌", keywords: "chefs kiss" },
      { emoji: "✌️", keywords: "peace victory" },
      { emoji: "🤞", keywords: "crossed fingers luck" },
      { emoji: "🤟", keywords: "love you rock" },
      { emoji: "🤘", keywords: "rock on concert" },
      { emoji: "🤙", keywords: "call me shaka" },
      { emoji: "👋", keywords: "wave hello bye" },
      { emoji: "💪", keywords: "muscle strong flex" },
      { emoji: "🫵", keywords: "point you" },
      { emoji: "☝️", keywords: "point up one" },
      { emoji: "👀", keywords: "eyes look watching" },
      { emoji: "🧠", keywords: "brain smart" },
      { emoji: "💃", keywords: "dance party" },
      { emoji: "🕺", keywords: "dance groove" },
      { emoji: "🏃", keywords: "run on my way" },
      { emoji: "🫂", keywords: "hug embrace" },
    ],
  },
  {
    id: "hearts",
    label: "Hearts",
    icon: "heart-outline",
    items: [
      { emoji: "❤️", keywords: "red heart love" },
      { emoji: "🧡", keywords: "orange heart" },
      { emoji: "💛", keywords: "yellow gold heart" },
      { emoji: "💚", keywords: "green heart" },
      { emoji: "💙", keywords: "blue heart" },
      { emoji: "💜", keywords: "purple heart" },
      { emoji: "🖤", keywords: "black heart" },
      { emoji: "🤍", keywords: "white heart" },
      { emoji: "🤎", keywords: "brown heart" },
      { emoji: "❤️‍🔥", keywords: "heart on fire passion" },
      { emoji: "💖", keywords: "sparkling heart" },
      { emoji: "💗", keywords: "growing heart" },
      { emoji: "💓", keywords: "beating heart" },
      { emoji: "💞", keywords: "revolving hearts" },
      { emoji: "💕", keywords: "two hearts" },
      { emoji: "💔", keywords: "broken heart" },
      { emoji: "💘", keywords: "cupid arrow heart" },
      { emoji: "💝", keywords: "gift heart" },
      { emoji: "💯", keywords: "100 hundred perfect" },
      { emoji: "🔥", keywords: "fire lit hot" },
      { emoji: "✨", keywords: "sparkles shine" },
      { emoji: "⭐", keywords: "star" },
      { emoji: "🌟", keywords: "glowing star" },
      { emoji: "⚡", keywords: "lightning energy" },
    ],
  },
  {
    id: "events",
    label: "Events",
    icon: "sparkles-outline",
    items: [
      { emoji: "🎉", keywords: "party popper celebrate" },
      { emoji: "🎊", keywords: "confetti ball" },
      { emoji: "🎈", keywords: "balloon" },
      { emoji: "🎂", keywords: "birthday cake" },
      { emoji: "🥂", keywords: "cheers champagne toast" },
      { emoji: "🍻", keywords: "beers cheers" },
      { emoji: "🍾", keywords: "champagne bottle" },
      { emoji: "🎵", keywords: "music note" },
      { emoji: "🎶", keywords: "music notes" },
      { emoji: "🎤", keywords: "mic concert sing" },
      { emoji: "🎧", keywords: "headphones dj" },
      { emoji: "🎸", keywords: "guitar live" },
      { emoji: "🥁", keywords: "drum afrobeats" },
      { emoji: "🎬", keywords: "movie cinema" },
      { emoji: "🎭", keywords: "theater drama" },
      { emoji: "🎟️", keywords: "ticket pass" },
      { emoji: "🏆", keywords: "trophy win" },
      { emoji: "🥇", keywords: "first gold medal" },
      { emoji: "⚽", keywords: "football soccer" },
      { emoji: "🏀", keywords: "basketball" },
      { emoji: "📍", keywords: "location pin" },
      { emoji: "✈️", keywords: "flight travel" },
      { emoji: "🚗", keywords: "car drive" },
      { emoji: "🌙", keywords: "night moon" },
    ],
  },
  {
    id: "food",
    label: "Food",
    icon: "cafe-outline",
    items: [
      { emoji: "☕", keywords: "coffee cafe" },
      { emoji: "🍵", keywords: "tea" },
      { emoji: "🍹", keywords: "cocktail drink" },
      { emoji: "🍷", keywords: "wine" },
      { emoji: "🍕", keywords: "pizza" },
      { emoji: "🍔", keywords: "burger" },
      { emoji: "🍟", keywords: "fries" },
      { emoji: "🍗", keywords: "chicken grill" },
      { emoji: "🥩", keywords: "steak meat" },
      { emoji: "🌮", keywords: "taco" },
      { emoji: "🍣", keywords: "sushi" },
      { emoji: "🍜", keywords: "noodles" },
      { emoji: "🥗", keywords: "salad" },
      { emoji: "🍰", keywords: "cake dessert" },
      { emoji: "🍫", keywords: "chocolate" },
      { emoji: "🍦", keywords: "ice cream" },
    ],
  },
  {
    id: "symbols",
    label: "More",
    icon: "checkmark-circle-outline",
    items: [
      { emoji: "✅", keywords: "check done yes" },
      { emoji: "❌", keywords: "no cross cancel" },
      { emoji: "❓", keywords: "question" },
      { emoji: "❗", keywords: "exclamation important" },
      { emoji: "💬", keywords: "chat speech" },
      { emoji: "📣", keywords: "announce megaphone" },
      { emoji: "🔔", keywords: "bell alert" },
      { emoji: "⏰", keywords: "alarm time" },
      { emoji: "📅", keywords: "calendar date" },
      { emoji: "📸", keywords: "camera photo" },
      { emoji: "🎁", keywords: "gift present" },
      { emoji: "💎", keywords: "diamond gem" },
      { emoji: "👑", keywords: "crown king queen" },
      { emoji: "🚀", keywords: "rocket launch" },
      { emoji: "🌍", keywords: "world africa earth" },
      { emoji: "☀️", keywords: "sun bright" },
    ],
  },
];

const ALL_EMOJI_ENTRIES: EmojiEntry[] = EMOJI_CATEGORIES.flatMap((c) => c.items);

export function ReactionPicker({
  reactions = [],
  viewerId,
  accentColor,
  floating = false,
  onReact,
  onExpandChange,
}: {
  reactions?: MessageReaction[];
  viewerId?: string;
  accentColor?: string;
  /** Compact floating blurring-glass pill for the WhatsApp-style centered context modal. */
  floating?: boolean;
  onReact: (emoji: string | null) => void;
  /** Notifies parent modal when user toggles the full all-emojis glass drawer via '+'. */
  onExpandChange?: (expanded: boolean) => void;
}) {
  const colors = useChatColors();
  const accent = accentColor ?? colors.primary;
  const mine = reactions.find(
    (reaction) => reaction.userId === viewerId,
  )?.emoji;

  const [expanded, setExpanded] = useState(false);
  const [activeCategory, setActiveCategory] = useState(EMOJI_CATEGORIES[0].id);
  const [search, setSearch] = useState("");

  const toggleExpanded = (next: boolean) => {
    setExpanded(next);
    if (!next) setSearch("");
    onExpandChange?.(next);
  };

  const visibleEmojis = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return ALL_EMOJI_ENTRIES.filter(
        (item) => item.keywords.includes(q) || item.emoji.includes(q),
      );
    }
    return (
      EMOJI_CATEGORIES.find((cat) => cat.id === activeCategory)?.items ??
      EMOJI_CATEGORIES[0].items
    );
  }, [activeCategory, search]);

  if (floating && expanded) {
    return (
      <View style={styles.allEmojisCard}>
        <BlurredSheetBackdrop
          intensity={90}
          borderRadiusStyle={styles.allEmojisRadius}
        />
        <View style={styles.allEmojisGlassVeil} pointerEvents="none" />

        {/* Header: Back + Search */}
        <View style={styles.allEmojisTopBar}>
          <Pressable
            onPress={() => toggleExpanded(false)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Back to message actions"
            style={({ pressed }) => [
              styles.allEmojisBackBtn,
              { opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
          </Pressable>
          <View style={styles.allEmojisSearchBox}>
            <Ionicons name="search" size={15} color="rgba(255, 255, 255, 0.54)" />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search emojis…"
              placeholderTextColor="rgba(255, 255, 255, 0.44)"
              style={styles.allEmojisSearchInput}
              autoCorrect={false}
              returnKeyType="search"
            />
            {search.length > 0 ? (
              <Pressable
                onPress={() => setSearch("")}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Clear emoji search"
              >
                <Ionicons
                  name="close-circle"
                  size={16}
                  color="rgba(255, 255, 255, 0.5)"
                />
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* Category Pills */}
        {!search.trim() ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryRow}
          >
            {EMOJI_CATEGORIES.map((cat) => {
              const isActive = cat.id === activeCategory;
              return (
                <Pressable
                  key={cat.id}
                  onPress={() => {
                    hapticTick();
                    setActiveCategory(cat.id);
                  }}
                  style={({ pressed }) => [
                    styles.categoryTab,
                    isActive && {
                      backgroundColor: `${accent}26`,
                      borderColor: `${accent}66`,
                    },
                    { opacity: pressed ? 0.78 : 1 },
                  ]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isActive }}
                  accessibilityLabel={cat.label}
                >
                  <Ionicons
                    name={cat.icon}
                    size={15}
                    color={isActive ? accent : "rgba(255, 255, 255, 0.65)"}
                  />
                  <Text
                    style={[
                      styles.categoryTabText,
                      { color: isActive ? accent : "rgba(255, 255, 255, 0.7)" },
                    ]}
                  >
                    {cat.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {/* Scrollable Emoji Grid */}
        <ScrollView
          style={styles.allEmojisScroll}
          contentContainerStyle={styles.allEmojisGrid}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {visibleEmojis.length > 0 ? (
            visibleEmojis.map((entry) => {
              const isSelected = mine === entry.emoji;
              return (
                <Pressable
                  key={`${entry.emoji}-${entry.keywords}`}
                  onPress={() => {
                    hapticTick();
                    onReact(isSelected ? null : entry.emoji);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={
                    isSelected
                      ? `Remove ${entry.emoji} reaction`
                      : `React ${entry.emoji}`
                  }
                  style={({ pressed }) => [
                    styles.gridEmojiBtn,
                    isSelected && {
                      backgroundColor: `${accent}2A`,
                      borderColor: accent,
                      borderWidth: 1,
                    },
                    {
                      opacity: pressed ? 0.72 : 1,
                      transform: [{ scale: pressed ? 0.88 : 1 }],
                    },
                  ]}
                >
                  <Text style={styles.gridEmojiText}>{entry.emoji}</Text>
                </Pressable>
              );
            })
          ) : (
            <Text style={styles.emptySearchText}>No matching emojis</Text>
          )}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={[styles.pickerWrap, floating && styles.pickerWrapFloating]}>
      <View
        style={[
          styles.pickerBar,
          floating
            ? styles.pickerBarFloating
            : {
                backgroundColor: colors.secondary,
                borderColor: colors.border,
              },
        ]}
      >
        {floating ? (
          <>
            <BlurredSheetBackdrop
              intensity={90}
              borderRadiusStyle={styles.pickerBarRadius}
            />
            <View style={styles.pickerGlassVeil} pointerEvents="none" />
          </>
        ) : null}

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
              onPress={() => {
                hapticTick();
                onReact(isSelected ? null : emoji);
              }}
              style={({ pressed }) => [
                styles.choice,
                floating && styles.choiceCompact,
                isSelected && {
                  backgroundColor: `${accent}26`,
                  borderColor: accent,
                  borderWidth: 1.5,
                },
                {
                  transform: [{ scale: pressed ? 0.86 : 1 }],
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Text style={[styles.emoji, floating && styles.emojiCompact]}>
                {emoji}
              </Text>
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

        {floating ? (
          <Pressable
            onPress={() => {
              hapticTick();
              toggleExpanded(true);
            }}
            accessibilityRole="button"
            accessibilityLabel="More emojis"
            style={({ pressed }) => [
              styles.moreEmojiBtn,
              {
                opacity: pressed ? 0.72 : 1,
                transform: [{ scale: pressed ? 0.9 : 1 }],
              },
            ]}
          >
            <Ionicons name="add" size={20} color="#FFFFFF" />
          </Pressable>
        ) : null}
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
          opacity: pressed ? 0.72 : 1,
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
            { color: hasMine ? accent : "rgba(248, 250, 252, 0.85)" },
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
    paddingBottom: 12,
  },
  pickerWrapFloating: {
    paddingBottom: 0,
    width: "100%",
    alignItems: "center",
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
  pickerBarRadius: {
    borderRadius: 999,
  },
  pickerBarFloating: {
    width: "100%",
    overflow: "hidden",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderColor: "rgba(255, 255, 255, 0.24)",
    borderTopColor: "rgba(255, 255, 255, 0.36)",
    paddingHorizontal: 8,
    paddingVertical: 6,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.38,
    shadowRadius: 20,
    elevation: 14,
  },
  pickerGlassVeil: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(18, 20, 26, 0.24)",
  },
  choice: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  choiceCompact: {
    width: 39,
    height: 39,
    borderRadius: 20,
  },
  emoji: {
    fontSize: 25,
    lineHeight: 30,
  },
  emojiCompact: {
    fontSize: 23,
    lineHeight: 28,
  },
  moreEmojiBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.24)",
    alignItems: "center",
    justifyContent: "center",
  },
  activeDot: {
    position: "absolute",
    bottom: 2,
    width: 4,
    height: 4,
    borderRadius: 2,
  },

  /* Expanded All-Emojis Glassmorphism Modal Card */
  allEmojisCard: {
    width: "100%",
    maxHeight: 360,
    borderRadius: 24,
    overflow: "hidden",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.24)",
    borderTopColor: "rgba(255, 255, 255, 0.38)",
    paddingTop: 12,
    paddingBottom: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.44,
    shadowRadius: 26,
    elevation: 18,
  },
  allEmojisRadius: {
    borderRadius: 24,
  },
  allEmojisGlassVeil: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(16, 18, 24, 0.32)",
  },
  allEmojisTopBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  allEmojisBackBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  allEmojisSearchBox: {
    flex: 1,
    height: 36,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.10)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.16)",
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  allEmojisSearchInput: {
    flex: 1,
    color: "#FFFFFF",
    fontFamily: "Inter_400Regular",
    fontSize: 13.5,
    paddingVertical: 0,
  },
  categoryRow: {
    paddingHorizontal: 12,
    paddingBottom: 10,
    gap: 7,
  },
  categoryTab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  categoryTabText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 12,
  },
  allEmojisScroll: {
    maxHeight: 245,
  },
  allEmojisGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 10,
    paddingBottom: 6,
  },
  gridEmojiBtn: {
    width: "16.66%",
    height: 46,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  gridEmojiText: {
    fontSize: 26,
    lineHeight: 31,
  },
  emptySearchText: {
    width: "100%",
    textAlign: "center",
    color: "rgba(255, 255, 255, 0.56)",
    fontFamily: "Inter_400Regular",
    fontSize: 13,
    paddingVertical: 24,
  },

  floatingCapsule: {
    marginTop: -8,
    marginHorizontal: 8,
    marginBottom: 2,
    backgroundColor: "transparent",
    borderWidth: 0,
    paddingHorizontal: 2,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    zIndex: 2,
  },
  emojiCluster: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  badgeEmoji: {
    fontSize: 16,
    lineHeight: 20,
    textShadowColor: "rgba(0, 0, 0, 0.45)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  badgeCount: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
    fontVariant: ["tabular-nums"],
    marginLeft: 1,
  },
});
