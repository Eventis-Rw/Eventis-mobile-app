import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { type ComponentRef, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { EventisHeader, EventisIconButton } from "@/components/EventisHeader";
import { KeyboardAvoidingView, useKeyboardState } from "@/components/KeyboardCompat";
import { useAuth } from "@/context/AuthContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { ColorScopeContext, useColors } from "@/hooks/useColors";
import {
  ASSISTANT_DEFAULTS,
  ASSISTANT_MESSAGE_MAX,
  getAssistantConfig,
  type AssistantAction,
  type AssistantPlatform,
} from "@/services/assistantService";
import { FIND_LOVE_ENABLED } from "@/services/findLoveService";
import { getAssistantChat } from "@/utils/assistantChat";
import { hapticLight, hapticTick } from "@/utils/haptics";
import { EVENTIS_WEB_ORIGIN, openEventisWebPage, openExternalWebUrl } from "@/utils/openEventisWeb";

/** Chat with Evie, the support assistant. `?platform=FINDLOVE` answers for FindLove. */
export default function AssistantScreen() {
  const params = useLocalSearchParams<{ platform?: string }>();
  const platform: AssistantPlatform =
    FIND_LOVE_ENABLED && params.platform === "FINDLOVE" ? "FINDLOVE" : "EVENTIS";

  return (
    <ColorScopeContext.Provider value={platform === "FINDLOVE" ? "love" : "eventis"}>
      <AssistantChatView platform={platform} />
    </ColorScopeContext.Provider>
  );
}

function AssistantChatView({ platform }: { platform: AssistantPlatform }) {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const keyboardVisible = useKeyboardState((state) => state.isVisible);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [draft, setDraft] = useState("");

  const chat = getAssistantChat(platform, user?.id ?? null);
  const { messages, sending, error } = useSyncExternalStore(chat.subscribe, chat.getState, chat.getState);
  const { data: config } = useQuery({
    queryKey: ["assistant-config", platform],
    queryFn: () => getAssistantConfig(platform),
    placeholderData: ASSISTANT_DEFAULTS[platform],
    staleTime: Infinity,
    retry: false,
  });
  const { welcome, suggestions } = config ?? ASSISTANT_DEFAULTS[platform];

  const send = (text: string) => {
    if (!chat.send(text)) return;
    hapticLight();
    setDraft("");
  };

  const openAction = (action: AssistantAction) => {
    hapticTick();
    if (action.type === "contact_support") {
      if (user) router.push("/report-problem" as any);
      else void openEventisWebPage("contact");
      return;
    }
    if (action.url.startsWith(`${EVENTIS_WEB_ORIGIN}/`)) void openExternalWebUrl(action.url);
  };

  const canSend = draft.trim().length > 0 && !sending;

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: colors.background }]}
      behavior="padding"
      automaticOffset={Platform.OS === "ios"}
    >
      <EventisHeader
        title={platform === "FINDLOVE" ? "Evie · FindLove" : "Evie · Eventis"}
        align="center"
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)" as any))}
        right={
          messages.length > 0 ? (
            <EventisIconButton icon="create-outline" accessibilityLabel="Start a new chat" onPress={chat.reset} />
          ) : undefined
        }
      />

      <ScrollView
        ref={scrollRef}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => {
          if (messages.length > 0) scrollRef.current?.scrollToEnd({ animated: true });
        }}
      >
        <Bubble role="evie" text={welcome} />

        {messages.length === 0 ? (
          <View style={styles.chips}>
            {suggestions.map((suggestion) => (
              <Pressable
                key={suggestion}
                onPress={() => send(suggestion)}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.chip,
                  { borderColor: colors.primary, backgroundColor: colors.glass, opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Text style={[styles.chipText, { color: colors.foreground }]}>{suggestion}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {messages.map((message) => (
          <View key={message.id} style={styles.turn}>
            <Bubble role={message.role} text={message.text} />
            {message.actions?.length ? (
              <View style={styles.chips}>
                {message.actions.map((action) => (
                  <Pressable
                    key={`${action.type}-${action.label}`}
                    onPress={() => openAction(action)}
                    accessibilityRole={action.type === "link" ? "link" : "button"}
                    style={({ pressed }) => [
                      styles.chip,
                      styles.actionChip,
                      { borderColor: colors.border, backgroundColor: colors.card, opacity: pressed ? 0.7 : 1 },
                    ]}
                  >
                    <Ionicons
                      name={action.type === "link" ? "open-outline" : "headset-outline"}
                      size={15}
                      color={colors.primary}
                    />
                    <Text style={[styles.chipText, { color: colors.foreground }]}>{action.label}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
        ))}

        {sending ? <TypingBubble /> : null}

        {error ? (
          <View style={styles.error} accessibilityLiveRegion="polite">
            <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
            <Pressable onPress={chat.retry} accessibilityRole="button" hitSlop={10}>
              <Text style={[styles.retry, { color: colors.primary }]}>Try again</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>

      <View
        style={[
          styles.composer,
          { borderTopColor: colors.border, paddingBottom: keyboardVisible ? 10 : Math.max(insets.bottom, 10) },
        ]}
      >
        <View style={styles.inputRow}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Ask Evie a question"
            placeholderTextColor={colors.mutedForeground}
            accessibilityLabel="Your question"
            multiline
            maxLength={ASSISTANT_MESSAGE_MAX}
            onKeyPress={(event) => {
              // Browsers: Enter sends and Shift+Enter adds a line, as in other web chats.
              const key = event.nativeEvent as unknown as { key: string; shiftKey?: boolean };
              if (Platform.OS !== "web" || key.key !== "Enter" || key.shiftKey) return;
              event.preventDefault();
              send(draft);
            }}
            style={[
              styles.input,
              { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border },
            ]}
          />
          <Pressable
            onPress={() => send(draft)}
            disabled={!canSend}
            accessibilityRole="button"
            accessibilityLabel="Send"
            accessibilityState={{ disabled: !canSend }}
            style={({ pressed }) => [
              styles.send,
              { backgroundColor: canSend ? colors.primary : colors.muted, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Ionicons name="arrow-up" size={20} color={canSend ? colors.primaryForeground : colors.mutedForeground} />
          </Pressable>
        </View>
        <Text style={[styles.notice, { color: colors.mutedForeground }]}>
          Evie is an AI and can make mistakes. Never share PINs, passwords or codes.
        </Text>
      </View>
    </KeyboardAvoidingView>
  );
}

function Bubble({ role, text }: { role: "user" | "evie"; text: string }) {
  const colors = useColors();
  const mine = role === "user";
  return (
    <View
      accessible
      accessibilityLabel={`${mine ? "You" : "Evie"}: ${text}`}
      accessibilityLiveRegion={mine ? "none" : "polite"}
      style={[
        styles.bubble,
        mine
          ? [styles.mine, { backgroundColor: colors.primary }]
          : [styles.theirs, { backgroundColor: colors.card }],
      ]}
    >
      <Text selectable style={[styles.bubbleText, { color: mine ? colors.primaryForeground : colors.foreground }]}>
        {text}
      </Text>
    </View>
  );
}

function TypingBubble() {
  const colors = useColors();
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(progress, { toValue: 1, duration: 1100, useNativeDriver: Platform.OS !== "web" }),
    );
    loop.start();
    return () => loop.stop();
  }, [progress]);

  return (
    <View
      accessible
      accessibilityLabel="Evie is typing"
      accessibilityLiveRegion="polite"
      style={[styles.bubble, styles.theirs, styles.typing, { backgroundColor: colors.card }]}
    >
      {[0, 1, 2].map((dot) => (
        <Animated.View
          key={dot}
          style={[
            styles.dot,
            {
              backgroundColor: colors.mutedForeground,
              opacity: progress.interpolate({
                inputRange: [0, 0.15 + dot * 0.2, 0.35 + dot * 0.2, 1],
                outputRange: [0.3, 1, 0.3, 0.3],
              }),
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  list: { flex: 1 },
  listContent: { padding: 16, gap: 12, width: "100%", maxWidth: 720, alignSelf: "center" },
  turn: { gap: 8 },
  bubble: { maxWidth: "86%", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
  mine: { alignSelf: "flex-end", borderBottomRightRadius: 6 },
  theirs: { alignSelf: "flex-start", borderBottomLeftRadius: 6 },
  bubbleText: { fontSize: 15, lineHeight: 21, fontFamily: "Inter_400Regular" },
  typing: { flexDirection: "row", gap: 5, paddingVertical: 15 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 44, borderRadius: 22, borderWidth: 1, paddingHorizontal: 14, justifyContent: "center" },
  actionChip: { flexDirection: "row", alignItems: "center", gap: 7 },
  chipText: { fontSize: 13.5, fontFamily: "Inter_600SemiBold" },
  error: { gap: 6, alignItems: "flex-start" },
  errorText: { fontSize: 13.5, lineHeight: 19, fontFamily: "Inter_500Medium" },
  retry: { fontSize: 14, fontFamily: "Inter_700Bold" },
  composer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, paddingHorizontal: 12, gap: 6 },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: 8, width: "100%", maxWidth: 720, alignSelf: "center" },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 11,
    paddingBottom: 11,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
  },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  notice: { fontSize: 11, textAlign: "center", fontFamily: "Inter_400Regular" },
});
