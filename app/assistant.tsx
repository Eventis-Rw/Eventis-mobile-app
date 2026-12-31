import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { type ComponentRef, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Animated,
  Easing,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { canUseLiquidGlass, LiquidGlassBackdrop } from "@/components/LiquidGlassSurface";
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

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

const PLATFORM_THEME: Record<
  AssistantPlatform,
  {
    accent: string;
    glowTop: string;
    glowMid: string;
    gradient: readonly [string, string];
    tag: string;
    badgeIcon: IoniconName;
  }
> = {
  EVENTIS: {
    accent: "#0A84FF",
    glowTop: "rgba(10, 132, 255, 0.12)",
    glowMid: "rgba(10, 132, 255, 0.02)",
    gradient: ["#2D9CFF", "#0062D6"],
    tag: "Eventis",
    badgeIcon: "chatbubble-ellipses",
  },
  FINDLOVE: {
    accent: "#FF1F6B",
    glowTop: "rgba(255, 31, 107, 0.12)",
    glowMid: "rgba(255, 31, 107, 0.02)",
    gradient: ["#FF4F8E", "#C90E52"],
    tag: "FindLove",
    badgeIcon: "heart",
  },
};

function iconForSuggestion(text: string, platform: AssistantPlatform): IoniconName {
  const lower = text.toLowerCase();
  if (lower.includes("ticket") || lower.includes("book") || lower.includes("pass")) return "ticket-outline";
  if (lower.includes("refund") || lower.includes("pay") || lower.includes("price")) return "card-outline";
  if (lower.includes("event") || lower.includes("weekend") || lower.includes("hot")) return "calendar-outline";
  if (lower.includes("verif") || lower.includes("safe") || lower.includes("privacy")) return "shield-checkmark-outline";
  if (lower.includes("match") || lower.includes("connect") || lower.includes("message")) return "heart-outline";
  if (lower.includes("organis") || lower.includes("host") || lower.includes("create")) return "megaphone-outline";
  return platform === "FINDLOVE" ? "chatbubbles-outline" : "compass-outline";
}

/** Signature Eventis / FindLove bottom-sheet assistant. */
export default function AssistantScreen() {
  const params = useLocalSearchParams<{ platform?: string }>();
  const platform: AssistantPlatform =
    FIND_LOVE_ENABLED && params.platform === "FINDLOVE" ? "FINDLOVE" : "EVENTIS";

  return (
    <ColorScopeContext.Provider value={platform === "FINDLOVE" ? "love" : "eventis"}>
      <AssistantSheetView platform={platform} />
    </ColorScopeContext.Provider>
  );
}

function AssistantSheetView({ platform }: { platform: AssistantPlatform }) {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [draft, setDraft] = useState("");
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const iosKeyboardPad = useRef(new Animated.Value(0)).current;

  const theme = PLATFORM_THEME[platform];
  const useNativeGlass = canUseLiquidGlass();
  const isIOS = Platform.OS === "ios";
  const topInset = isIOS ? 10 : Math.max(insets.top, 12);
  const closedBottomPad = Math.max(insets.bottom, 16);

  const firstName = user?.username?.trim().split(/\s+/)[0] || "";

  useEffect(() => {
    if (Platform.OS === "web") return;
    const showSub = Keyboard.addListener(
      isIOS ? "keyboardWillShow" : "keyboardDidShow",
      (event) => {
        setKeyboardVisible(true);
        if (isIOS) {
          const height = Math.max(0, event.endCoordinates?.height ?? 0);
          Animated.timing(iosKeyboardPad, {
            toValue: height,
            duration: Math.max(120, Math.min(320, event.duration || 240)),
            easing: Easing.out(Easing.cubic),
            useNativeDriver: false,
          }).start();
        }
        requestAnimationFrame(() => {
          scrollRef.current?.scrollToEnd({ animated: true });
        });
      },
    );
    const hideSub = Keyboard.addListener(
      isIOS ? "keyboardWillHide" : "keyboardDidHide",
      (event) => {
        setKeyboardVisible(false);
        if (isIOS) {
          Animated.timing(iosKeyboardPad, {
            toValue: 0,
            duration: Math.max(120, Math.min(280, event.duration || 200)),
            easing: Easing.out(Easing.cubic),
            useNativeDriver: false,
          }).start();
        }
      },
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [iosKeyboardPad, isIOS]);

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

  const closeSheet = () => {
    hapticTick();
    if (router.canGoBack()) router.back();
    else router.replace((platform === "FINDLOVE" ? "/love/(tabs)" : "/(tabs)") as any);
  };

  const send = (text: string) => {
    if (!chat.send(text)) return;
    hapticLight();
    setDraft("");
    requestAnimationFrame(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    });
  };

  useEffect(() => {
    if (messages.length > 0 || sending) {
      requestAnimationFrame(() => {
        scrollRef.current?.scrollToEnd({ animated: true });
      });
    }
  }, [messages.length, sending]);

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
  const isFresh = messages.length === 0 && !sending;
  const headerClearance = topInset + 64;

  return (
    <View style={styles.root}>
      {/* Subtle signature top ambient wash on pure OLED black */}
      <LinearGradient
        colors={[theme.glowTop, theme.glowMid, "rgba(7, 8, 11, 0)"]}
        locations={[0, 0.42, 1]}
        style={styles.ambientTop}
        pointerEvents="none"
      />

      {/* Main body scrolls cleanly underneath the transparent floating header */}
      <ScrollView
        ref={scrollRef}
        style={styles.list}
        contentContainerStyle={[
          styles.listContent,
          { paddingTop: headerClearance + 14 },
          isFresh && styles.listContentFresh,
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={isIOS ? "interactive" : "on-drag"}
        showsVerticalScrollIndicator={false}
        onContentSizeChange={() => {
          if (messages.length > 0) scrollRef.current?.scrollToEnd({ animated: true });
        }}
      >
        {isFresh ? (
          <View style={styles.editorialHome}>
            {/* Top-left Evie introduction */}
            <View style={styles.introBlock}>
              <LinearGradient
                colors={theme.gradient}
                start={{ x: 0.1, y: 0 }}
                end={{ x: 0.9, y: 1 }}
                style={[styles.emblemSquircle, { shadowColor: theme.accent }]}
              >
                <View style={styles.emblemRim} pointerEvents="none" />
                <Ionicons name={theme.badgeIcon} size={22} color="#FFFFFF" />
              </LinearGradient>

              <Text style={styles.headline}>
                {firstName ? `How can I help, ${firstName}?` : "How can I help today?"}
              </Text>

              <EvieEditorialReply text={welcome} accent={theme.accent} />
            </View>

            {/* Right-aligned sweet starter prompt list */}
            <View style={styles.starterList}>
              {suggestions.slice(0, 4).map((suggestion) => (
                <Pressable
                  key={suggestion}
                  onPress={() => send(suggestion)}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.starterItem,
                    {
                      borderColor: pressed ? `${theme.accent}88` : `${theme.accent}34`,
                      backgroundColor: pressed
                        ? `${theme.accent}22`
                        : "rgba(22, 23, 30, 0.90)",
                      transform: [{ scale: pressed ? 0.97 : 1 }],
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.starterIconDot,
                      { backgroundColor: `${theme.accent}1E` },
                    ]}
                  >
                    <Ionicons
                      name={iconForSuggestion(suggestion, platform)}
                      size={14}
                      color={theme.accent}
                    />
                  </View>
                  <Text style={styles.starterText} numberOfLines={2}>
                    {suggestion}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : (
          <>
            {messages.map((message) => (
              <View key={message.id} style={styles.turn}>
                {message.role === "user" ? (
                  <View
                    accessible
                    accessibilityLabel={`You: ${message.text}`}
                    style={[styles.userPill, { backgroundColor: theme.accent }]}
                  >
                    <Text selectable style={styles.userPillText}>
                      {message.text}
                    </Text>
                  </View>
                ) : (
                  <EvieEditorialReply text={message.text} accent={theme.accent} />
                )}

                {message.actions?.length ? (
                  <View style={styles.actionsRow}>
                    {message.actions.map((action) => (
                      <Pressable
                        key={`${action.type}-${action.label}`}
                        onPress={() => openAction(action)}
                        accessibilityRole={action.type === "link" ? "link" : "button"}
                        style={({ pressed }) => [
                          styles.actionBtn,
                          {
                            borderColor: `${theme.accent}44`,
                            backgroundColor: `${theme.accent}14`,
                            opacity: pressed ? 0.76 : 1,
                          },
                        ]}
                      >
                        <Ionicons
                          name={action.type === "link" ? "open-outline" : "headset-outline"}
                          size={14}
                          color={theme.accent}
                        />
                        <Text style={styles.actionBtnText}>{action.label}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            ))}

            {sending ? <EvieThinkingRow accent={theme.accent} /> : null}

            {error ? (
              <View style={styles.errorCard} accessibilityLiveRegion="polite">
                <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
                <Pressable onPress={chat.retry} accessibilityRole="button" hitSlop={10}>
                  <Text style={[styles.retryText, { color: theme.accent }]}>Try again</Text>
                </Pressable>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>

      {/* Signature floating composer dock */}
      <Animated.View
        style={[
          styles.composerDock,
          isIOS
            ? {
                paddingBottom: Animated.add(
                  iosKeyboardPad,
                  keyboardVisible ? 10 : closedBottomPad,
                ),
              }
            : {
                paddingBottom: keyboardVisible ? 10 : closedBottomPad,
              },
        ]}
      >
        <View
          style={[
            styles.composerSurface,
            {
              borderColor:
                draft.trim().length > 0 ? `${theme.accent}66` : "rgba(255, 255, 255, 0.12)",
            },
          ]}
        >
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Ask Evie..."
            placeholderTextColor="rgba(255, 255, 255, 0.42)"
            accessibilityLabel="Your question"
            multiline
            maxLength={ASSISTANT_MESSAGE_MAX}
            onKeyPress={(event) => {
              const key = event.nativeEvent as unknown as { key: string; shiftKey?: boolean };
              if (Platform.OS !== "web" || key.key !== "Enter" || key.shiftKey) return;
              event.preventDefault();
              send(draft);
            }}
            style={styles.input}
          />
          <Pressable
            onPress={() => send(draft)}
            disabled={!canSend}
            accessibilityRole="button"
            accessibilityLabel="Send"
            accessibilityState={{ disabled: !canSend }}
            hitSlop={6}
            style={({ pressed }) => [
              styles.sendIconBtn,
              {
                opacity: pressed ? 0.65 : 1,
                transform: [{ scale: pressed ? 0.9 : 1 }],
              },
            ]}
          >
            <Ionicons
              name="send"
              size={20}
              color={canSend ? theme.accent : "rgba(255, 255, 255, 0.28)"}
              style={{ marginLeft: 2 }}
            />
          </Pressable>
        </View>
        {!keyboardVisible ? (
          <Text style={styles.footnote}>
            Evie can make mistakes. Please double-check important info.
          </Text>
        ) : null}
      </Animated.View>

      {/* Ultra-transparent floating header over the scroll canvas */}
      <View pointerEvents="box-none" style={[styles.header, { paddingTop: topInset }]}>
        <View style={styles.grabber} pointerEvents="none" />
        <View pointerEvents="box-none" style={styles.headerBar}>
          {messages.length > 0 ? (
            <Pressable
              onPress={() => {
                hapticTick();
                chat.reset();
              }}
              accessibilityRole="button"
              accessibilityLabel="New conversation"
              style={({ pressed }) => [
                styles.circleAction,
                useNativeGlass && styles.glassClearBtn,
                pressed && { opacity: 0.72, transform: [{ scale: 0.93 }] },
              ]}
            >
              <LiquidGlassBackdrop
                glassStyle="clear"
                interactive
                colorScheme="dark"
                borderRadius={999}
                fallbackIntensity={20}
                fallbackTintColor="rgba(16, 17, 22, 0.28)"
              />
              <Ionicons name="create-outline" size={18} color="#FFFFFF" />
            </Pressable>
          ) : (
            <View style={styles.headerSpacer} />
          )}

          <View style={[styles.centerPill, useNativeGlass && styles.glassClearPill]}>
            <LiquidGlassBackdrop
              glassStyle="clear"
              colorScheme="dark"
              borderRadius={999}
              fallbackIntensity={22}
              fallbackTintColor="rgba(16, 17, 22, 0.30)"
            />
            <View style={[styles.onlineDot, { backgroundColor: theme.accent }]} />
            <Text style={styles.centerPillTitle}>Evie</Text>
            <View style={styles.pillDivider} />
            <Text style={[styles.centerPillTag, sending && { color: theme.accent }]}>
              {sending ? "Typing…" : theme.tag}
            </Text>
          </View>

          <Pressable
            onPress={closeSheet}
            accessibilityRole="button"
            accessibilityLabel="Close Evie"
            style={({ pressed }) => [
              styles.circleAction,
              useNativeGlass && styles.glassClearBtn,
              pressed && { opacity: 0.72, transform: [{ scale: 0.93 }] },
            ]}
          >
            <LiquidGlassBackdrop
              glassStyle="clear"
              interactive
              colorScheme="dark"
              borderRadius={999}
              fallbackIntensity={20}
              fallbackTintColor="rgba(16, 17, 22, 0.28)"
            />
            <Ionicons name="close" size={19} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function EvieEditorialReply({ text, accent }: { text: string; accent: string }) {
  return (
    <View
      accessible
      accessibilityLabel={`Evie: ${text}`}
      accessibilityLiveRegion="polite"
      style={styles.evieBubble}
    >
      <View style={[styles.replyRail, { backgroundColor: accent }]} />
      <View style={styles.replyContent}>
        <Text style={[styles.replyAuthor, { color: accent }]}>Evie</Text>
        <Text selectable style={styles.replyText}>
          {text}
        </Text>
      </View>
    </View>
  );
}

function EvieThinkingRow({ accent }: { accent: string }) {
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: 1050,
        easing: Easing.linear,
        useNativeDriver: Platform.OS !== "web",
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [progress]);

  return (
    <View
      accessible
      accessibilityLabel="Evie is typing"
      accessibilityLiveRegion="polite"
      style={[styles.evieBubble, styles.thinkingBubble]}
    >
      <View style={[styles.replyRail, { backgroundColor: accent }]} />
      <View style={styles.thinkingBody}>
        <Text style={[styles.replyAuthor, { color: accent }]}>Evie</Text>
        <View style={styles.typingStatusRow}>
          <Text style={styles.typingLabel}>Typing</Text>
          <View style={styles.dotsRow}>
            {[0, 1, 2].map((idx) => {
              const start = 0.06 + idx * 0.18;
              const peak = start + 0.16;
              const end = peak + 0.2;
              return (
                <Animated.View
                  key={idx}
                  style={[
                    styles.typingDot,
                    {
                      backgroundColor: accent,
                      opacity: progress.interpolate({
                        inputRange: [0, start, peak, end, 1],
                        outputRange: [0.3, 0.3, 1, 0.3, 0.3],
                      }),
                      transform: [
                        {
                          translateY: progress.interpolate({
                            inputRange: [0, start, peak, end, 1],
                            outputRange: [0, 0, -3.5, 0, 0],
                          }),
                        },
                      ],
                    },
                  ]}
                />
              );
            })}
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#07080B",
  },
  ambientTop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 240,
  },
  header: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 10,
    backgroundColor: "transparent",
  },
  grabber: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255, 255, 255, 0.22)",
  },
  headerBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  headerSpacer: {
    width: 38,
    height: 38,
  },
  circleAction: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    backgroundColor: "rgba(255, 255, 255, 0.04)",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  glassClearBtn: {
    backgroundColor: "transparent",
    borderWidth: 0,
  },
  centerPill: {
    height: 36,
    borderRadius: 999,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    backgroundColor: "rgba(255, 255, 255, 0.04)",
    overflow: "hidden",
  },
  glassClearPill: {
    backgroundColor: "transparent",
    borderWidth: 0,
  },
  onlineDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  centerPillTitle: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.15,
  },
  pillDivider: {
    width: StyleSheet.hairlineWidth,
    height: 12,
    backgroundColor: "rgba(255, 255, 255, 0.24)",
  },
  centerPillTag: {
    color: "rgba(255, 255, 255, 0.62)",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 20,
    gap: 18,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
  },
  listContentFresh: {
    flexGrow: 1,
    justifyContent: "space-between",
    paddingBottom: 14,
  },
  editorialHome: {
    flex: 1,
    justifyContent: "space-between",
    gap: 24,
  },
  introBlock: {
    alignItems: "flex-start",
    gap: 12,
  },
  emblemSquircle: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.42,
    shadowRadius: 14,
    elevation: 6,
  },
  emblemRim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.30)",
  },
  headline: {
    color: "#FFFFFF",
    fontSize: 23,
    lineHeight: 29,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: -0.45,
  },
  starterList: {
    alignSelf: "flex-end",
    alignItems: "flex-end",
    width: "100%",
    gap: 9,
  },
  starterItem: {
    maxWidth: "86%",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 10,
    paddingRight: 15,
    paddingVertical: 10,
    borderRadius: 20,
    borderBottomRightRadius: 6,
    borderWidth: 1,
  },
  starterIconDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  starterText: {
    flexShrink: 1,
    color: "rgba(255, 255, 255, 0.94)",
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: -0.1,
  },
  turn: {
    width: "100%",
    gap: 8,
  },
  userPill: {
    alignSelf: "flex-end",
    maxWidth: "80%",
    borderRadius: 20,
    borderBottomRightRadius: 6,
    paddingHorizontal: 15,
    paddingVertical: 11,
  },
  userPillText: {
    color: "#FFFFFF",
    fontSize: 15,
    lineHeight: 21,
    fontFamily: "Inter_500Medium",
  },
  evieBubble: {
    alignSelf: "flex-start",
    maxWidth: "84%",
    flexDirection: "row",
    alignItems: "stretch",
    gap: 10,
    backgroundColor: "rgba(22, 23, 30, 0.92)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.11)",
    borderRadius: 20,
    borderBottomLeftRadius: 6,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  thinkingBubble: {
    minWidth: 110,
  },
  replyRail: {
    width: 2.5,
    borderRadius: 2,
    marginTop: 2,
    marginBottom: 2,
    opacity: 0.92,
  },
  replyContent: {
    flexShrink: 1,
    gap: 4,
  },
  replyAuthor: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  replyText: {
    color: "rgba(255, 255, 255, 0.93)",
    fontSize: 15,
    lineHeight: 22,
    fontFamily: "Inter_400Regular",
  },
  thinkingBody: {
    gap: 5,
  },
  typingStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  typingLabel: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Inter_500Medium",
  },
  dotsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingTop: 2,
  },
  typingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  actionsRow: {
    alignSelf: "flex-start",
    maxWidth: "86%",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  actionBtn: {
    minHeight: 36,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  actionBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  errorCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: "rgba(255, 69, 58, 0.10)",
    borderWidth: 1,
    borderColor: "rgba(255, 69, 58, 0.28)",
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Inter_500Medium",
  },
  retryText: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  composerDock: {
    paddingHorizontal: 16,
    paddingTop: 8,
    gap: 8,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
  },
  footnote: {
    color: "rgba(255, 255, 255, 0.38)",
    fontSize: 11,
    lineHeight: 15,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  composerSurface: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    borderRadius: 22,
    backgroundColor: "#14151B",
    borderWidth: 1,
    paddingLeft: 16,
    paddingRight: 6,
    paddingVertical: 6,
  },
  input: {
    flex: 1,
    minHeight: 36,
    maxHeight: 112,
    paddingTop: 8,
    paddingBottom: 8,
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_400Regular",
  },
  sendIconBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
});
