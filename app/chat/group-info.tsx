import { buildGroupInviteMessage, shareViaWhatsApp } from "@/utils/inviteShare";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import { ChatActionSheet, type ChatAction } from "@/components/ChatActionSheet";
import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAuth } from "@/context/AuthContext";
import { useCall } from "@/context/CallContext";
import { useChat } from "@/context/ChatContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useChatColors } from "@/hooks/useChatColors";
import { EventisShareIcon } from "@/components/icons/EventisActionIcons";
import {
  DEMO_SELF_ID,
  type ChatConversation,
  type ChatGroupMember,
} from "@/services/chatService";
import { mediaUnavailableReason } from "@/services/liveMedia";

export default function GroupInfoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const colors = useChatColors();
  const chat = useChat();
  const { refreshGroup, listJoinRequests } = chat;
  const callActions = useCall();
  const { user } = useAuth();
  const yourUserId = chat.isDemoMode ? DEMO_SELF_ID : user?.id;

  const [conversation, setConversation] = useState<ChatConversation | null>(null);
  const [members, setMembers] = useState<ChatGroupMember[]>([]);
  const [requests, setRequests] = useState<ChatGroupMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedMember, setSelectedMember] = useState<ChatGroupMember | null>(null);
  const [confirmAction, setConfirmAction] = useState<"leave" | "clear" | "delete" | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editIsPublic, setEditIsPublic] = useState(true);
  const [editRequiresApproval, setEditRequiresApproval] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [conversation?.avatarUrl]);

  const load = useCallback(async () => {
    if (!id) return;
    setError(null);
    try {
      const result = await refreshGroup(id);
      setConversation(result.conversation);
      setMembers(result.members);
      const self = result.members.find((m) => m.userId === yourUserId);
      const isAdmin = self?.role === "OWNER" || self?.role === "ADMIN";
      if (isAdmin && result.conversation.requiresApproval) {
        setRequests(await listJoinRequests(id));
      } else {
        setRequests([]);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load this group.");
    } finally {
      setLoading(false);
    }
  }, [id, listJoinRequests, refreshGroup, yourUserId]);

  const startGroupCall = (type: "VOICE" | "VIDEO") => {
    if (!id || !conversation) return;
    const isExpoGo =
      __DEV__ &&
      (Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
        Constants.appOwnership === "expo" ||
        Boolean(mediaUnavailableReason()));
    if (chat.isDemoMode && !isExpoGo) {
      setError("Sign in with an Eventis account to call people in the app.");
      return;
    }
    void callActions
      .startGroupCall(id, type, conversation.title || "Group Chat", {
        avatarUrl: conversation.avatarUrl,
        service: "EVENTIS",
      })
      .catch((cause) => {
        setError(
          cause instanceof Error
            ? cause.message
            : "The group call could not be started.",
        );
      });
  };

  useEffect(() => {
    void load();
  }, [load]);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/chat"));

  const self = members.find((m) => m.userId === yourUserId);
  const isOwner = self?.role === "OWNER";
  const isAdmin = isOwner || self?.role === "ADMIN";

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That action could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  const openEdit = () => {
    if (!conversation) return;
    setEditTitle(conversation.title ?? "");
    setEditDescription(conversation.description ?? "");
    setEditCategory(conversation.category ?? "");
    setEditIsPublic(conversation.isPublic ?? false);
    setEditRequiresApproval(conversation.requiresApproval ?? false);
    setEditError(null);
    setEditOpen(true);
  };

  async function saveEdit() {
    if (!id) return;
    setBusy(true);
    setEditError(null);
    try {
      await chat.updateGroupSettings(id, {
        title: editTitle.trim() || undefined,
        description: editDescription.trim() || null,
        category: editCategory.trim() || null,
        isPublic: editIsPublic,
        requiresApproval: editIsPublic ? editRequiresApproval : false,
      });
      setEditOpen(false);
      await load();
    } catch (cause) {
      setEditError(cause instanceof Error ? cause.message : "Could not save group settings.");
    } finally {
      setBusy(false);
    }
  }

  async function changeAvatar() {
    if (!id) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      quality: 0.7,
    });
    if (result.canceled) return;
    await run(() => chat.updateGroupAvatar(id, result.assets[0].uri).then(() => undefined));
  }

  const memberActions = (member: ChatGroupMember): ChatAction[] => {
    if (member.userId === yourUserId) return [];
    const actions: ChatAction[] = [];
    if (isAdmin && member.role !== "OWNER") {
      if (member.role === "MEMBER") {
        actions.push({
          label: "Make admin",
          icon: "shield-checkmark-outline",
          onPress: () => void run(() => chat.setGroupMemberRole(id!, member.userId, "ADMIN")),
        });
      } else if (isOwner) {
        actions.push({
          label: "Remove admin",
          icon: "shield-outline",
          onPress: () => void run(() => chat.setGroupMemberRole(id!, member.userId, "MEMBER")),
        });
      }
    }
    if (isOwner && member.role !== "OWNER") {
      actions.push({
        label: "Make group owner",
        icon: "ribbon-outline",
        onPress: () => void run(() => chat.transferGroupOwnership(id!, member.userId)),
      });
    }
    if (isAdmin && (member.role === "MEMBER" || isOwner)) {
      actions.push({
        label: "Remove from group",
        icon: "person-remove-outline",
        destructive: true,
        onPress: () => void run(() => chat.removeGroupMember(id!, member.userId)),
      });
      actions.push({
        label: "Ban from group",
        icon: "ban-outline",
        destructive: true,
        onPress: () => void run(() => chat.setGroupMemberBan(id!, member.userId, true)),
      });
    }
    return actions;
  };

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!conversation) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text style={{ color: colors.foreground }}>{error ?? "Group not found."}</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior="padding"
      automaticOffset={Platform.OS !== "web"}
    >
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <View style={[styles.header, { paddingTop: insets.top + 8, borderBottomColor: colors.border }]}>
          <Pressable
            onPress={back}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={({ pressed }) => [
              styles.headerCircleBtn,
              {
                backgroundColor: colors.secondary,
                borderColor: colors.border,
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            <Ionicons name="chevron-back" size={20} color={colors.foreground} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Group info</Text>
          {isAdmin ? (
            <Pressable
              onPress={openEdit}
              accessibilityRole="button"
              accessibilityLabel="Edit group"
              style={({ pressed }) => [
                styles.headerCircleBtn,
                {
                  backgroundColor: colors.secondary,
                  borderColor: colors.border,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <Ionicons name="create-outline" size={18} color={colors.primary} />
            </Pressable>
          ) : (
            <View style={{ width: 40, height: 40 }} />
          )}
        </View>

        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
          <View style={styles.profile}>
            <Pressable onPress={isAdmin ? () => void changeAvatar() : undefined} disabled={!isAdmin}>
              {conversation.avatarUrl && !avatarFailed ? (
                <View style={[styles.avatar, { overflow: "hidden", backgroundColor: colors.secondary }]}>
                  <Image
                    source={{ uri: conversation.avatarUrl }}
                    style={styles.avatarImg}
                    resizeMode="cover"
                    onError={() => setAvatarFailed(true)}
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
                      borderColor: "rgba(245, 184, 46, 0.32)",
                    },
                  ]}
                >
                  <Ionicons name="people" size={34} color={colors.primary} />
                </View>
              )}
              {isAdmin ? (
                <View style={[styles.avatarEditBadge, { backgroundColor: colors.primary }]}>
                  <Ionicons name="camera" size={13} color={colors.primaryForeground} />
                </View>
              ) : null}
            </Pressable>
            <Text style={[styles.title, { color: colors.foreground }]}>{conversation.title}</Text>
            {conversation.description ? (
              <Text style={[styles.description, { color: colors.mutedForeground }]}>
                {conversation.description}
              </Text>
            ) : null}
            <View style={styles.badgeRow}>
              {conversation.category ? (
                <View style={[styles.badge, { backgroundColor: colors.secondary }]}>
                  <Text style={[styles.badgeText, { color: colors.foreground }]}>{conversation.category}</Text>
                </View>
              ) : null}
              <View style={[styles.badge, { backgroundColor: colors.secondary }]}>
                <Text style={[styles.badgeText, { color: colors.foreground }]}>
                  {conversation.isPublic ? "Public" : "Private"}
                </Text>
              </View>
              {conversation.requiresApproval ? (
                <View style={[styles.badge, { backgroundColor: colors.secondary }]}>
                  <Text style={[styles.badgeText, { color: colors.foreground }]}>Approval required</Text>
                </View>
              ) : null}
            </View>
            {conversation.inviteCode ? (
              <Text style={[styles.inviteCode, { color: colors.mutedForeground }]}>
                Invite code: {conversation.inviteCode}
              </Text>
            ) : null}
          </View>

          {/* WhatsApp-style quick actions row */}
          <View style={styles.quickGrid}>
            <Pressable
              onPress={() => startGroupCall("VOICE")}
              accessibilityRole="button"
              accessibilityLabel="Group audio call"
              style={({ pressed }) => [
                styles.quickTile,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <Ionicons name="call-outline" size={21} color={colors.primary} />
              <Text style={[styles.quickLabel, { color: colors.foreground }]}>
                Audio
              </Text>
            </Pressable>

            <Pressable
              onPress={() => startGroupCall("VIDEO")}
              accessibilityRole="button"
              accessibilityLabel="Group video call"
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
                name="videocam-outline"
                size={21}
                color={colors.primary}
              />
              <Text style={[styles.quickLabel, { color: colors.foreground }]}>
                Video
              </Text>
            </Pressable>

            <Pressable
              onPress={() =>
                router.replace({
                  pathname: "/chat/[id]",
                  params: { id: id!, openAddMembers: String(Date.now()) },
                } as never)
              }
              accessibilityRole="button"
              accessibilityLabel="Add members"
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
                name="person-add-outline"
                size={21}
                color={colors.primary}
              />
              <Text style={[styles.quickLabel, { color: colors.foreground }]}>
                Add
              </Text>
            </Pressable>

            <Pressable
              onPress={() =>
                router.replace({
                  pathname: "/chat/[id]",
                  params: { id: id!, openSearch: String(Date.now()) },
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
              <Ionicons name="search-outline" size={21} color={colors.primary} />
              <Text style={[styles.quickLabel, { color: colors.foreground }]}>
                Search
              </Text>
            </Pressable>
          </View>

          {notice ? (
            <Text style={[styles.noticeText, { color: colors.primary }]}>{notice}</Text>
          ) : null}
          {error ? (
            <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
          ) : null}

          {/* Conversation settings & invite actions */}
          <View style={styles.section}>
            <Pressable
              onPress={() =>
                void run(async () => {
                  const nextMuted = !conversation.muted;
                  await chat.setMuted(id!, nextMuted);
                  setNotice(
                    nextMuted
                      ? "Group notifications muted"
                      : "Group notifications unmuted",
                  );
                })
              }
              accessibilityRole="button"
              style={[styles.actionRow, { borderBottomColor: colors.border }]}
            >
              <Ionicons
                name={
                  conversation.muted
                    ? "notifications-outline"
                    : "notifications-off-outline"
                }
                size={20}
                color={colors.primary}
              />
              <Text style={[styles.actionRowLabel, { color: colors.foreground }]}>
                {conversation.muted ? "Unmute notifications" : "Mute notifications"}
              </Text>
            </Pressable>

            {conversation.inviteCode ? (
              <>
                <Pressable
                  onPress={() => {
                    void Clipboard.setStringAsync(conversation.inviteCode!).then(() =>
                      setNotice(`Invite code copied: ${conversation.inviteCode}`),
                    );
                  }}
                  accessibilityRole="button"
                  style={[styles.actionRow, { borderBottomColor: colors.border }]}
                >
                  <Ionicons name="copy-outline" size={20} color={colors.primary} />
                  <Text style={[styles.actionRowLabel, { color: colors.foreground }]}>
                    Copy invite code
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    void Share.share({
                      title: "Invite to Eventis Group",
                      message: buildGroupInviteMessage(
                        conversation.title || "Group Chat",
                        conversation.inviteCode!,
                      ),
                    }).catch(() => {});
                  }}
                  accessibilityRole="button"
                  style={[styles.actionRow, { borderBottomColor: colors.border }]}
                >
                  <EventisShareIcon size={20} color={colors.primary} />
                  <Text style={[styles.actionRowLabel, { color: colors.foreground }]}>
                    Share invite via any app
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    void shareViaWhatsApp(
                      buildGroupInviteMessage(
                        conversation.title || "Group Chat",
                        conversation.inviteCode!,
                      ),
                    );
                  }}
                  accessibilityRole="button"
                  style={[styles.actionRow, { borderBottomColor: colors.border }]}
                >
                  <Ionicons
                    name="logo-whatsapp"
                    size={20}
                    color="#25D366"
                  />
                  <Text style={[styles.actionRowLabel, { color: colors.foreground }]}>
                    Share invite via WhatsApp
                  </Text>
                </Pressable>
              </>
            ) : null}
          </View>

          {requests.length > 0 ? (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>
                Pending requests ({requests.length})
              </Text>
              {requests.map((request) => (
                <View key={request.userId} style={[styles.memberRow, { borderBottomColor: colors.border }]}>
                  {request.avatarUrl ? (
                    <Image source={{ uri: request.avatarUrl }} style={styles.memberAvatar} />
                  ) : (
                    <View style={[styles.memberAvatar, styles.avatarFallback, { backgroundColor: colors.secondary }]}>
                      <Ionicons name="person" size={16} color={colors.mutedForeground} />
                    </View>
                  )}
                  <Text style={[styles.memberName, { color: colors.foreground }]}>{request.name}</Text>
                  <Pressable
                    disabled={busy}
                    onPress={() => void run(() => chat.approveJoinRequest(id!, request.userId))}
                    style={[styles.pillBtn, { backgroundColor: colors.primary }]}
                  >
                    <Text style={[styles.pillBtnText, { color: colors.primaryForeground }]}>Approve</Text>
                  </Pressable>
                  <Pressable
                    disabled={busy}
                    onPress={() => void run(() => chat.rejectJoinRequest(id!, request.userId))}
                    style={[styles.pillBtn, { backgroundColor: colors.secondary }]}
                  >
                    <Text style={[styles.pillBtnText, { color: colors.foreground }]}>Reject</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}

          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>
              {members.length} member{members.length === 1 ? "" : "s"}
            </Text>
            {members.map((member) => (
              <Pressable
                key={member.userId}
                onPress={() => setSelectedMember(member)}
                disabled={member.userId === yourUserId}
                style={[styles.memberRow, { borderBottomColor: colors.border }]}
              >
                {member.avatarUrl ? (
                  <Image source={{ uri: member.avatarUrl }} style={styles.memberAvatar} />
                ) : (
                  <View style={[styles.memberAvatar, styles.avatarFallback, { backgroundColor: colors.secondary }]}>
                    <Ionicons name="person" size={16} color={colors.mutedForeground} />
                  </View>
                )}
                <Text style={[styles.memberName, { color: colors.foreground }]}>
                  {member.userId === yourUserId ? "You" : member.name}
                </Text>
                {member.role !== "MEMBER" ? (
                  <View style={[styles.badge, { backgroundColor: colors.secondary }]}>
                    <Text style={[styles.badgeText, { color: colors.primary }]}>
                      {member.role === "OWNER" ? "Owner" : "Admin"}
                    </Text>
                  </View>
                ) : null}
                {member.userId !== yourUserId ? (
                  <Ionicons name="ellipsis-vertical" size={16} color={colors.mutedForeground} />
                ) : null}
              </Pressable>
            ))}
          </View>

          <View style={styles.section}>
            <Pressable
              onPress={() => setConfirmAction("clear")}
              style={[styles.actionRow, { borderBottomColor: colors.border }]}
              accessibilityRole="button"
            >
              <Ionicons name="trash-outline" size={20} color={colors.destructive} />
              <Text style={[styles.actionRowLabel, { color: colors.destructive }]}>
                Clear chat
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setConfirmAction("delete")}
              style={[styles.actionRow, { borderBottomColor: colors.border }]}
              accessibilityRole="button"
            >
              <Ionicons
                name="close-circle-outline"
                size={20}
                color={colors.destructive}
              />
              <Text style={[styles.actionRowLabel, { color: colors.destructive }]}>
                Delete chat
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setConfirmAction("leave")}
              style={[styles.actionRow, { borderBottomColor: "transparent" }]}
              accessibilityRole="button"
            >
              <Ionicons name="exit-outline" size={20} color={colors.destructive} />
              <Text style={[styles.actionRowLabel, { color: colors.destructive }]}>
                Leave group
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>

      <ChatActionSheet
        visible={Boolean(selectedMember)}
        layout="list"
        title={selectedMember?.name}
        actions={selectedMember ? memberActions(selectedMember) : []}
        onClose={() => setSelectedMember(null)}
      />

      <ChatConfirmDialog
        visible={confirmAction === "leave"}
        title="Leave group?"
        description="You will need to be re-invited or re-request to join."
        confirmLabel="Leave"
        destructive
        busy={busy}
        onConfirm={() => {
          setConfirmAction(null);
          void run(() => chat.leaveGroup(id!).then(() => router.dismissTo("/chat")));
        }}
        onClose={() => setConfirmAction(null)}
      />

      <ChatConfirmDialog
        visible={confirmAction === "clear"}
        title="Clear this conversation?"
        description="All messages will be removed from this device. You stay in this group."
        confirmLabel="Clear"
        destructive
        busy={busy}
        onConfirm={() => {
          setConfirmAction(null);
          void run(async () => {
            await chat.clearConversation(id!);
            setNotice("Chat cleared");
          });
        }}
        onClose={() => setConfirmAction(null)}
      />

      <ChatConfirmDialog
        visible={confirmAction === "delete"}
        title="Delete this conversation?"
        description="This removes the group chat and its messages from this device."
        confirmLabel="Delete"
        destructive
        busy={busy}
        onConfirm={() => {
          setConfirmAction(null);
          void run(async () => {
            await chat.clearConversation(id!, true);
            router.dismissTo("/chat");
          });
        }}
        onClose={() => setConfirmAction(null)}
      />

      {editOpen ? (
        <View style={[styles.editOverlay, { backgroundColor: colors.overlay }]}>
          <View style={[styles.editSheet, { backgroundColor: colors.card, paddingBottom: insets.bottom + 16 }]}>
            <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>Edit group</Text>
            <TextInput
              value={editTitle}
              onChangeText={setEditTitle}
              placeholder="Group name"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.input, { backgroundColor: colors.input, borderColor: colors.border, color: colors.foreground }]}
            />
            <TextInput
              value={editDescription}
              onChangeText={setEditDescription}
              placeholder="Description"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.input, { backgroundColor: colors.input, borderColor: colors.border, color: colors.foreground }]}
            />
            <TextInput
              value={editCategory}
              onChangeText={setEditCategory}
              placeholder="Category"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.input, { backgroundColor: colors.input, borderColor: colors.border, color: colors.foreground }]}
            />
            <View style={styles.switchRow}>
              <Text style={{ color: colors.foreground, flex: 1 }}>Public group</Text>
              <Switch value={editIsPublic} onValueChange={setEditIsPublic} />
            </View>
            {editIsPublic ? (
              <View style={styles.switchRow}>
                <Text style={{ color: colors.foreground, flex: 1 }}>Require approval to join</Text>
                <Switch value={editRequiresApproval} onValueChange={setEditRequiresApproval} />
              </View>
            ) : null}
            {editError ? <Text style={{ color: colors.destructive, fontSize: 12.5 }}>{editError}</Text> : null}
            <View style={styles.editActions}>
              <Pressable
                onPress={() => setEditOpen(false)}
                disabled={busy}
                style={[styles.modalActionBtn, { backgroundColor: colors.secondary }]}
              >
                <Text style={{ color: colors.foreground, fontFamily: "Inter_600SemiBold" }}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => void saveEdit()}
                disabled={busy}
                style={[styles.modalActionBtn, { backgroundColor: colors.primary }]}
              >
                {busy ? (
                  <ActivityIndicator size="small" color={colors.primaryForeground} />
                ) : (
                  <Text style={{ color: colors.primaryForeground, fontFamily: "Inter_700Bold" }}>Save</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  icon: { width: 50, height: 50, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontFamily: "Inter_700Bold", fontSize: 18 },
  profile: { alignItems: "center", paddingVertical: 24, paddingHorizontal: 20, gap: 6 },
  avatar: { width: 96, height: 96, borderRadius: 48 },
  avatarImg: { width: "100%", height: "100%", borderRadius: 48 },
  avatarFallback: { alignItems: "center", justifyContent: "center" },
  avatarEditBadge: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontFamily: "Inter_700Bold", fontSize: 20, marginTop: 10, textAlign: "center" },
  description: { fontSize: 14, textAlign: "center" },
  badgeRow: { flexDirection: "row", gap: 8, marginTop: 6, flexWrap: "wrap", justifyContent: "center" },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  inviteCode: { fontSize: 12, marginTop: 8 },
  quickGrid: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 20,
    marginBottom: 10,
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
  noticeText: { fontSize: 13, textAlign: "center", paddingHorizontal: 20, paddingBottom: 6, fontFamily: "Inter_500Medium" },
  errorText: { fontSize: 13, textAlign: "center", paddingHorizontal: 20, paddingBottom: 8 },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 52,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  actionRowLabel: { flex: 1, fontSize: 14.5, fontFamily: "Inter_500Medium" },
  section: { paddingHorizontal: 20, paddingTop: 8 },
  sectionTitle: { fontSize: 12.5, fontFamily: "Inter_600SemiBold", textTransform: "uppercase", marginBottom: 6 },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  memberAvatar: { width: 38, height: 38, borderRadius: 19 },
  memberName: { flex: 1, fontSize: 14.5, fontFamily: "Inter_500Medium" },
  pillBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, marginLeft: 6 },
  pillBtnText: { color: "#141108", fontSize: 12.5, fontFamily: "Inter_700Bold" },
  leaveRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 16,
    marginTop: 8,
  },
  leaveText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  editOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: "flex-end",
  },
  editSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    gap: 10,
  },
  input: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  switchRow: { flexDirection: "row", alignItems: "center", paddingVertical: 4 },
  editActions: { flexDirection: "row", gap: 10, marginTop: 8 },
  modalActionBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
});
