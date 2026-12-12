import { Ionicons } from "@expo/vector-icons";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { ChatActionSheet } from "@/components/ChatActionSheet";
import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { useCall } from "@/context/CallContext";
import { useChat } from "@/context/ChatContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useChatColors } from "@/hooks/useChatColors";
import { mediaUnavailableReason } from "@/services/liveMedia";

export default function ContactDetails() {
  const { id, conversationId } = useLocalSearchParams<{
    id: string;
    conversationId?: string;
  }>();
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const colors = useChatColors();
  const chat = useChat();
  const callActions = useCall();
  const contact = chat.getContact(id);
  const conversation =
    (conversationId ? chat.getConversation(conversationId) : undefined) ??
    chat.conversations.find((item) => !item.isGroup && item.contactId === id);

  const [action, setAction] = useState<
    "block" | "report" | "clear" | "delete" | null
  >(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [contact?.avatarUrl]);

  const back = () =>
    router.canGoBack() ? router.back() : router.replace("/chat");

  async function run(fn: () => Promise<unknown>) {
    setError("");
    try {
      await fn();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Please try again.");
    }
  }

  const startCall = (type: "VOICE" | "VIDEO") => {
    if (!contact) return;
    const isExpoGo =
      __DEV__ &&
      (Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
        Constants.appOwnership === "expo" ||
        Boolean(mediaUnavailableReason()));
    if (chat.isDemoMode && !isExpoGo) {
      setError("Sign in with an Eventis account to call people in the app.");
      return;
    }
    if (!contact.isEventisUser) {
      setError("In-app calls are available with Eventis members only.");
      return;
    }
    if (contact.blocked) {
      setError("Unblock this contact before calling.");
      return;
    }
    void run(async () => {
      const targetConversation =
        conversation ?? (await chat.startConversation(contact.id));
      await callActions.startCall(targetConversation.id, type, contact.name, {
        avatarUrl: contact.avatarUrl,
        service: "EVENTIS",
      });
    });
  };

  if (!contact)
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text style={{ color: colors.foreground }}>Contact unavailable</Text>
        <Pressable onPress={back} accessibilityRole="button">
          <Text style={{ color: colors.primary }}>Go back</Text>
        </Pressable>
      </View>
    );

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 28 },
        ]}
      >
        <View style={styles.header}>
          <Pressable
            onPress={back}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={({ pressed }) => [
              styles.backCircle,
              {
                backgroundColor: colors.secondary,
                borderColor: colors.border,
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            <Ionicons name="chevron-back" size={20} color={colors.foreground} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>
            Contact info
          </Text>
          <View style={{ width: 40, height: 40 }} />
        </View>

        <View style={styles.identity}>
          {contact.avatarUrl && !avatarFailed ? (
            <View style={[styles.avatar, { overflow: "hidden", backgroundColor: colors.secondary }]}>
              <Image
                source={{ uri: contact.avatarUrl }}
                style={styles.avatarImg}
                resizeMode="cover"
                onError={() => setAvatarFailed(true)}
                accessibilityLabel={`Photo of ${contact.name}`}
              />
            </View>
          ) : (
            <View
              style={[
                styles.avatar,
                styles.avatarFallback,
                {
                  backgroundColor: "rgba(245, 184, 46, 0.14)",
                  borderWidth: 1,
                  borderColor: "rgba(245, 184, 46, 0.30)",
                },
              ]}
            >
              <Ionicons
                name="person"
                size={42}
                color={colors.primary}
              />
            </View>
          )}
          <Text
            numberOfLines={2}
            maxFontSizeMultiplier={1.35}
            style={[styles.name, { color: colors.foreground }]}
          >
            {contact.name}
          </Text>
          {contact.phone ? (
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
              style={[styles.phone, { color: colors.mutedForeground }]}
            >
              {contact.phone}
            </Text>
          ) : null}
          <Text style={[styles.subtitle, { color: colors.primary }]}>
            {contact.isEventisUser
              ? "Eventis contact"
              : "Not on Eventis yet"}
          </Text>
        </View>

        {/* WhatsApp-style quick actions row */}
        {contact.isEventisUser ? (
          <View style={styles.quickGrid}>
            <Pressable
              onPress={() => startCall("VOICE")}
              disabled={contact.blocked}
              accessibilityRole="button"
              accessibilityLabel="Audio call"
              style={({ pressed }) => [
                styles.quickTile,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  opacity: contact.blocked ? 0.45 : pressed ? 0.72 : 1,
                },
              ]}
            >
              <Ionicons name="call-outline" size={21} color={colors.primary} />
              <Text style={[styles.quickLabel, { color: colors.foreground }]}>
                Audio
              </Text>
            </Pressable>

            <Pressable
              onPress={() => startCall("VIDEO")}
              disabled={contact.blocked}
              accessibilityRole="button"
              accessibilityLabel="Video call"
              style={({ pressed }) => [
                styles.quickTile,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  opacity: contact.blocked ? 0.45 : pressed ? 0.72 : 1,
                },
              ]}
            >
              <Ionicons
                name="videocam-outline"
                size={21}
                color={colors.primary}
              />
              <Text style={[styles.quickLabel, { color: colors.foreground }]}>
                Video
              </Text>
            </Pressable>

            {conversation ? (
              <Pressable
                onPress={() =>
                  router.replace({
                    pathname: "/chat/[id]",
                    params: {
                      id: conversation.id,
                      openSearch: String(Date.now()),
                    },
                  } as never)
                }
                accessibilityRole="button"
                accessibilityLabel="Search messages"
                style={({ pressed }) => [
                  styles.quickTile,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                <Ionicons
                  name="search-outline"
                  size={21}
                  color={colors.primary}
                />
                <Text style={[styles.quickLabel, { color: colors.foreground }]}>
                  Search
                </Text>
              </Pressable>
            ) : null}

            {conversation ? (
              <Pressable
                onPress={() =>
                  void run(async () => {
                    const nextMuted = !conversation.muted;
                    await chat.setMuted(conversation.id, nextMuted);
                    setNotice(
                      nextMuted
                        ? "Notifications muted"
                        : "Notifications unmuted",
                    );
                  })
                }
                accessibilityRole="button"
                accessibilityLabel={
                  conversation.muted ? "Unmute conversation" : "Mute conversation"
                }
                style={({ pressed }) => [
                  styles.quickTile,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                <Ionicons
                  name={
                    conversation.muted
                      ? "notifications-off"
                      : "notifications-outline"
                  }
                  size={21}
                  color={colors.primary}
                />
                <Text style={[styles.quickLabel, { color: colors.foreground }]}>
                  {conversation.muted ? "Unmute" : "Mute"}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {contact.headline ? (
          <View
            style={[
              styles.card,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.label, { color: colors.mutedForeground }]}>
              About
            </Text>
            <Text style={[styles.about, { color: colors.foreground }]}>
              {contact.headline}
            </Text>
          </View>
        ) : null}

        <Pressable
          onPress={() =>
            router.push({
              pathname: "/chat/edit-contact/[id]",
              params: { id: contact.id },
            } as never)
          }
          accessibilityRole="button"
          style={[styles.row, { borderBottomColor: colors.border }]}
        >
          <Ionicons name="pencil-outline" size={21} color={colors.primary} />
          <Text style={[styles.rowLabel, { color: colors.foreground }]}>
            {contact.isInAddressBook ? "Edit contact" : "Add to contacts"}
          </Text>
          <Ionicons
            name="chevron-forward"
            size={18}
            color={colors.mutedForeground}
          />
        </Pressable>

        {contact.isEventisUser ? (
          <Pressable
            onPress={() =>
              void run(async () => {
                const target =
                  conversation ?? (await chat.startConversation(id));
                router.dismissTo({
                  pathname: "/chat/[id]",
                  params: { id: target.id },
                });
              })
            }
            disabled={contact.blocked}
            accessibilityRole="button"
            style={[styles.row, { borderBottomColor: colors.border }]}
          >
            <Ionicons
              name="chatbubble-outline"
              size={21}
              color={contact.blocked ? colors.disabled : colors.primary}
            />
            <Text
              style={[
                styles.rowLabel,
                {
                  color: contact.blocked ? colors.disabled : colors.foreground,
                },
              ]}
            >
              Message
            </Text>
          </Pressable>
        ) : (
          <>
            <Pressable
              onPress={() => void run(() => chat.inviteContact(contact.id, "share"))}
              accessibilityRole="button"
              style={[styles.row, { borderBottomColor: colors.border }]}
            >
              <Ionicons
                name="share-social-outline"
                size={21}
                color={colors.primary}
              />
              <Text style={[styles.rowLabel, { color: colors.foreground }]}>
                {contact.invited
                  ? "Invite again via any app"
                  : "Invite to Eventis"}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void run(() => chat.inviteContact(contact.id, "whatsapp"))}
              accessibilityRole="button"
              style={[styles.row, { borderBottomColor: colors.border }]}
            >
              <Ionicons
                name="logo-whatsapp"
                size={21}
                color="#25D366"
              />
              <Text style={[styles.rowLabel, { color: colors.foreground }]}>
                Invite via WhatsApp
              </Text>
            </Pressable>
            {contact.phone ? (
              <Pressable
                onPress={() => void run(() => chat.inviteContact(contact.id, "sms"))}
                accessibilityRole="button"
                style={[styles.row, { borderBottomColor: colors.border }]}
              >
                <Ionicons
                  name="chatbox-outline"
                  size={21}
                  color={colors.primary}
                />
                <Text style={[styles.rowLabel, { color: colors.foreground }]}>
                  Send via SMS
                </Text>
              </Pressable>
            ) : null}
          </>
        )}

        {conversation ? (
          <>
            <Pressable
              onPress={() => setAction("clear")}
              accessibilityRole="button"
              style={[styles.row, { borderBottomColor: colors.border }]}
            >
              <Ionicons
                name="trash-outline"
                size={21}
                color={colors.destructive}
              />
              <Text style={[styles.rowLabel, { color: colors.destructive }]}>
                Clear chat
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setAction("delete")}
              accessibilityRole="button"
              style={[styles.row, { borderBottomColor: colors.border }]}
            >
              <Ionicons
                name="close-circle-outline"
                size={21}
                color={colors.destructive}
              />
              <Text style={[styles.rowLabel, { color: colors.destructive }]}>
                Delete chat
              </Text>
            </Pressable>
          </>
        ) : null}

        {contact.isEventisUser || chat.isDemoMode ? (
          <>
            <Pressable
              onPress={() => setAction("block")}
              accessibilityRole="button"
              style={[styles.row, { borderBottomColor: colors.border }]}
            >
              <Ionicons
                name="ban-outline"
                size={21}
                color={colors.destructive}
              />
              <Text style={[styles.rowLabel, { color: colors.destructive }]}>
                {contact.blocked ? "Unblock contact" : "Block contact"}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setAction("report")}
              accessibilityRole="button"
              style={[styles.row, { borderBottomColor: "transparent" }]}
            >
              <Ionicons
                name="flag-outline"
                size={21}
                color={colors.destructive}
              />
              <Text style={[styles.rowLabel, { color: colors.destructive }]}>
                Report contact
              </Text>
            </Pressable>
          </>
        ) : null}

        <Text style={[styles.disclaimer, { color: colors.mutedForeground }]}>
          {chat.isDemoMode
            ? "Local demo: blocking applies on this device. Reports are saved locally and are not submitted to a moderation team."
            : "Blocking and reports are handled by Eventis moderation."}
        </Text>

        {notice ? (
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.notice, { color: colors.primary }]}
          >
            {notice}
          </Text>
        ) : null}
        {error ? (
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.notice, { color: colors.destructive }]}
          >
            {error}
          </Text>
        ) : null}
      </ScrollView>

      <ChatConfirmDialog
        visible={action === "block"}
        title={
          contact.blocked ? "Unblock this contact?" : "Block this contact?"
        }
        description={
          contact.blocked
            ? "You will be able to message this contact again."
            : chat.isDemoMode
              ? "You will not be able to send or simulate receiving messages from this contact on this device."
              : "You will not be able to message or call this contact."
        }
        confirmLabel={contact.blocked ? "Unblock" : "Block"}
        destructive={!contact.blocked}
        onConfirm={() => {
          setAction(null);
          void run(() => chat.setBlocked(id, !contact.blocked));
        }}
        onClose={() => setAction(null)}
      />

      <ChatConfirmDialog
        visible={action === "clear"}
        title="Clear this conversation?"
        description="All messages will be removed from this device. The contact stays in your chats."
        confirmLabel="Clear"
        destructive
        onConfirm={() => {
          setAction(null);
          if (!conversation) return;
          void run(async () => {
            await chat.clearConversation(conversation.id);
            setNotice("Chat cleared");
          });
        }}
        onClose={() => setAction(null)}
      />

      <ChatConfirmDialog
        visible={action === "delete"}
        title="Delete this conversation?"
        description="This removes the chat and its messages from this device. You can start a new chat with this contact later."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          setAction(null);
          if (!conversation) return;
          void run(async () => {
            await chat.clearConversation(conversation.id, true);
            router.dismissTo("/chat");
          });
        }}
        onClose={() => setAction(null)}
      />

      <ChatActionSheet
        visible={action === "report"}
        title="Why are you reporting?"
        subtitle={
          chat.isDemoMode
            ? "Choose a reason. This demo saves the report locally only."
            : "Choose a reason. Your report is sent to Eventis moderation."
        }
        actions={["Spam", "Harassment", "Inappropriate content", "Other"].map(
          (reason) => ({
            label: reason,
            icon: "flag-outline",
            onPress: () =>
              void run(async () => {
                await chat.reportContact(id, reason);
                setNotice(
                  chat.isDemoMode
                    ? "Report saved locally — not submitted"
                    : "Report submitted to Eventis moderation",
                );
              }),
          }),
        )}
        onClose={() => setAction(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center" },
  scroll: { flex: 1, width: "100%" },
  content: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    paddingHorizontal: 20,
  },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 15 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  backCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  back: { width: 44, height: 44, justifyContent: "center" },
  headerTitle: { fontFamily: "Inter_700Bold", fontSize: 18 },
  identity: {
    width: "100%",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingTop: 20,
    paddingBottom: 18,
    gap: 6,
  },
  avatar: { width: 104, height: 104, borderRadius: 52, marginBottom: 8 },
  avatarImg: { width: "100%", height: "100%", borderRadius: 52 },
  avatarFallback: { alignItems: "center", justifyContent: "center" },
  name: {
    maxWidth: "100%",
    fontFamily: "Inter_800ExtraBold",
    fontSize: 24,
    textAlign: "center",
  },
  phone: { fontSize: 14 },
  subtitle: { fontFamily: "Inter_600SemiBold", fontSize: 12 },
  quickGrid: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 16,
  },
  quickTile: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 13,
    borderRadius: 16,
    borderWidth: 1,
  },
  quickLabel: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 12,
  },
  card: { padding: 16, borderWidth: 1, borderRadius: 16, marginBottom: 12 },
  label: { fontSize: 11, marginBottom: 5 },
  about: { fontFamily: "Inter_500Medium", fontSize: 14 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    minHeight: 54,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 4,
  },
  rowLabel: { flex: 1, fontFamily: "Inter_500Medium", fontSize: 14.5 },
  disclaimer: { fontSize: 11, lineHeight: 18, marginTop: 20 },
  notice: { fontSize: 13, lineHeight: 20, marginTop: 12 },
});
