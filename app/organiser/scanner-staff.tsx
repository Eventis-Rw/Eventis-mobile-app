import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { EventisHeader } from "@/components/EventisHeader";
import { useAccountCapabilities } from "@/hooks/useAccountCapabilities";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import {
  addOrganiserScannerStaff,
  listOrganiserScannerStaff,
  removeOrganiserScannerStaff,
  resetOrganiserScannerStaffAccess,
  updateOrganiserScannerStaff,
  type OrganiserManagedEventOption,
  type ScannerStaffMember,
} from "@/services/scannerStaffService";
import {
  hapticLight,
  hapticRefreshDone,
  hapticRefreshStart,
  hapticTick,
  hapticWarning,
} from "@/utils/haptics";

function statusTone(status: ScannerStaffMember["status"]) {
  if (status === "active") {
    return { label: "ACTIVE", color: "#34D399", bg: "rgba(52, 211, 153, 0.14)" };
  }
  if (status === "invited") {
    return { label: "INVITED", color: "#F5B82E", bg: "rgba(245, 184, 46, 0.14)" };
  }
  return { label: "INACTIVE", color: "#F87171", bg: "rgba(248, 113, 113, 0.14)" };
}

/**
 * Organiser Settings -> Ticket Scanning Staff.
 * Manage email-based TICKET_SCANNER accounts, assign specific events,
 * activate/deactivate, reset access links, and remove staff.
 */
export default function OrganiserScannerStaffScreen() {
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const capabilities = useAccountCapabilities();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [staffList, setStaffList] = useState<ScannerStaffMember[]>([]);
  const [events, setEvents] = useState<OrganiserManagedEventOption[]>([]);

  // Invite / Add Modal
  const [inviteOpen, setInviteOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [selectedEventIds, setSelectedEventIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // Edit Assignments Modal
  const [editingStaff, setEditingStaff] = useState<ScannerStaffMember | null>(null);
  const [editEventIds, setEditEventIds] = useState<string[]>([]);

  // Shareable Invite Link Modal
  const [createdLinkInfo, setCreatedLinkInfo] = useState<{
    email: string;
    name: string;
    inviteUrl?: string;
    loginUrl: string;
    isReset?: boolean;
  } | null>(null);

  const loadData = useCallback(async () => {
    try {
      const data = await listOrganiserScannerStaff();
      setStaffList(data.staff);
      setEvents(data.events);
    } catch {
      // Keep last known state
    }
  }, []);

  useEffect(() => {
    if (!capabilities.isPublisher) {
      setLoading(false);
      return;
    }
    let mounted = true;
    setLoading(true);
    void loadData().finally(() => {
      if (mounted) setLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, [capabilities.isPublisher, loadData]);

  const onRefresh = useCallback(async () => {
    hapticRefreshStart();
    setRefreshing(true);
    try {
      await loadData();
      hapticRefreshDone();
    } finally {
      setRefreshing(false);
    }
  }, [loadData]);

  if (!capabilities.isPublisher) {
    return (
      <View style={styles.root}>
        <EventisHeader
          title="Ticket Scanning Staff"
          align="center"
          onBack={() => router.back()}
        />
        <View style={styles.centered}>
          <Ionicons name="lock-closed-outline" size={38} color="rgba(255,255,255,0.4)" />
          <Text style={styles.emptyTitle}>Organizer Access Required</Text>
          <Text style={styles.emptySub}>
            Only event organizers can add and manage ticket scanning staff.
          </Text>
        </View>
      </View>
    );
  }

  const toggleEventChoice = (
    eventId: string,
    setter: React.Dispatch<React.SetStateAction<string[]>>,
  ) => {
    hapticTick();
    setter((prev) =>
      prev.includes(eventId)
        ? prev.filter((id) => id !== eventId)
        : [...prev, eventId],
    );
  };

  const handleAddStaff = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      Alert.alert("Invalid email", "Enter a valid staff email address.");
      return;
    }
    setSaving(true);
    try {
      const res = await addOrganiserScannerStaff({
        email: cleanEmail,
        name: name.trim() || undefined,
        eventIds: selectedEventIds,
      });
      hapticRefreshDone();
      setInviteOpen(false);
      setEmail("");
      setName("");
      setSelectedEventIds([]);
      setCreatedLinkInfo({
        email: res.staff.email,
        name: res.staff.name,
        inviteUrl: res.inviteUrl,
        loginUrl: res.loginUrl,
      });
      await loadData();
    } catch (err) {
      hapticWarning();
      Alert.alert(
        "Could not add staff",
        err instanceof Error ? err.message : "Please try again.",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAssignments = async () => {
    if (!editingStaff) return;
    setSaving(true);
    try {
      await updateOrganiserScannerStaff(editingStaff.id, {
        eventIds: editEventIds,
      });
      hapticRefreshDone();
      setEditingStaff(null);
      await loadData();
    } catch (err) {
      hapticWarning();
      Alert.alert(
        "Update failed",
        err instanceof Error ? err.message : "Could not update event assignments.",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (member: ScannerStaffMember) => {
    hapticTick();
    const nextStatus = member.status === "inactive" ? "active" : "inactive";
    try {
      await updateOrganiserScannerStaff(member.id, { status: nextStatus });
      await loadData();
    } catch (err) {
      Alert.alert(
        "Update failed",
        err instanceof Error ? err.message : "Could not update staff status.",
      );
    }
  };

  const handleResetAccess = (member: ScannerStaffMember) => {
    Alert.alert(
      `Reset access for ${member.name}?`,
      "This immediately signs out their active scanner sessions and emails them a fresh secure password setup link.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Reset & Resend Email",
          onPress: () => {
            void resetOrganiserScannerStaffAccess(member.id)
              .then((res) => {
                hapticRefreshDone();
                setCreatedLinkInfo({
                  email: res.staff.email,
                  name: res.staff.name,
                  inviteUrl: res.inviteUrl,
                  loginUrl: res.loginUrl,
                  isReset: true,
                });
                return loadData();
              })
              .catch((err) => {
                Alert.alert(
                  "Reset failed",
                  err instanceof Error ? err.message : "Please try again.",
                );
              });
          },
        },
      ],
    );
  };

  const handleRemoveStaff = (member: ScannerStaffMember) => {
    Alert.alert(
      `Remove ${member.name}?`,
      "Their scanner access will be revoked immediately across all assigned events.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => {
            void removeOrganiserScannerStaff(member.id)
              .then(() => {
                hapticWarning();
                return loadData();
              })
              .catch(() => {});
          },
        },
      ],
    );
  };

  return (
    <View style={styles.root}>
      <EventisHeader
        title="Ticket Scanning Staff"
        align="center"
        onBack={() => router.back()}
        right={
          <Pressable
            onPress={() => {
              hapticLight();
              setSelectedEventIds(events[0] ? [events[0].eventId] : []);
              setInviteOpen(true);
            }}
            style={styles.addHeaderBtn}
          >
            <Ionicons name="add" size={18} color="#141108" />
            <Text style={styles.addHeaderText}>Invite</Text>
          </Pressable>
        }
      />

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color="#F5B82E" />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingBottom: Math.max(insets.bottom, 20) + 28 },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void onRefresh()}
              tintColor="#F5B82E"
              colors={["#F5B82E"]}
              progressBackgroundColor="#151519"
            />
          }
        >
          <View style={styles.infoCard}>
            <Ionicons name="shield-checkmark-outline" size={20} color="#F5B82E" />
            <Text style={styles.infoText}>
              Invited staff receive the restricted TICKET_SCANNER role via email with a secure web scanner link. They can only scan tickets for assigned events and cannot view your revenue, full guest list, or other staff.
            </Text>
          </View>

          {staffList.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="people-outline" size={36} color="rgba(255,255,255,0.3)" />
              <Text style={styles.emptyTitle}>No Scanning Staff Yet</Text>
              <Text style={styles.emptySub}>
                Add door staff by email and assign them to specific events so they can verify paid tickets on the Eventis Scanner website.
              </Text>
              <Pressable
                onPress={() => {
                  hapticLight();
                  setSelectedEventIds(events[0] ? [events[0].eventId] : []);
                  setInviteOpen(true);
                }}
                style={styles.primaryBtn}
              >
                <Ionicons name="person-add-outline" size={17} color="#141108" />
                <Text style={styles.primaryBtnText}>Invite First Staff Member</Text>
              </Pressable>
            </View>
          ) : (
            staffList.map((member) => {
              const badge = statusTone(member.status);
              return (
                <View key={member.id} style={styles.staffCard}>
                  <View style={styles.staffTop}>
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>
                        {(member.name.charAt(0) || member.email.charAt(0) || "S").toUpperCase()}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.staffName} numberOfLines={1}>
                        {member.name}
                      </Text>
                      <Text style={styles.staffEmail} numberOfLines={1}>
                        {member.email}
                      </Text>
                      <Text style={styles.staffStats}>
                        {member.totalScansCount} verified check-ins
                        {member.isExistingEventisUser ? " · Existing Eventis user" : ""}
                      </Text>
                    </View>
                    <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                      <Text style={[styles.badgeText, { color: badge.color }]}>
                        {badge.label}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.assignedSection}>
                    <Text style={styles.assignedLabel}>
                      Assigned Events ({member.assignments.length})
                    </Text>
                    {member.assignments.length === 0 ? (
                      <Text style={styles.assignedEmpty}>
                        Not assigned to any event yet
                      </Text>
                    ) : (
                      <View style={styles.eventChipWrap}>
                        {member.assignments.map((a) => (
                          <View key={a.id} style={styles.eventChip}>
                            <Text style={styles.eventChipText} numberOfLines={1}>
                              {a.eventTitle}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )}
                  </View>

                  <View style={styles.cardActions}>
                    <Pressable
                      onPress={() => {
                        hapticLight();
                        setEditingStaff(member);
                        setEditEventIds(member.assignments.map((a) => a.eventId));
                      }}
                      style={styles.actionBtn}
                    >
                      <Ionicons name="calendar-outline" size={14} color="#F5B82E" />
                      <Text style={[styles.actionBtnText, { color: "#F5B82E" }]}>
                        Events
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => void handleToggleActive(member)}
                      style={styles.actionBtn}
                    >
                      <Ionicons
                        name={
                          member.status === "inactive"
                            ? "play-circle-outline"
                            : "pause-circle-outline"
                        }
                        size={14}
                        color="#FFFFFF"
                      />
                      <Text style={styles.actionBtnText}>
                        {member.status === "inactive" ? "Activate" : "Deactivate"}
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => handleResetAccess(member)}
                      style={styles.actionBtn}
                    >
                      <Ionicons name="key-outline" size={14} color="#FFFFFF" />
                      <Text style={styles.actionBtnText}>Reset</Text>
                    </Pressable>

                    <Pressable
                      onPress={() => handleRemoveStaff(member)}
                      style={[styles.actionBtn, { marginLeft: "auto" }]}
                    >
                      <Ionicons name="trash-outline" size={14} color="#F87171" />
                    </Pressable>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* INVITE STAFF MODAL */}
      <Modal
        visible={inviteOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setInviteOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalSheet,
              { paddingBottom: Math.max(insets.bottom, 20) + 12 },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Invite Scanning Staff</Text>
              <Pressable onPress={() => setInviteOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.fieldLabel}>Staff Email Address</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="usher@venue.rw"
                placeholderTextColor="rgba(255,255,255,0.35)"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.input}
              />

              <Text style={styles.fieldLabel}>Staff Full Name (optional)</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="e.g. Aline Mukamana"
                placeholderTextColor="rgba(255,255,255,0.35)"
                style={styles.input}
              />

              <Text style={styles.fieldLabel}>
                Assign to Specific Events ({selectedEventIds.length} selected)
              </Text>
              {events.length === 0 ? (
                <Text style={styles.assignedEmpty}>
                  Publish an event first to assign scanning staff to it.
                </Text>
              ) : (
                <View style={styles.eventSelectList}>
                  {events.map((ev) => {
                    const checked = selectedEventIds.includes(ev.eventId);
                    return (
                      <Pressable
                        key={ev.eventId}
                        onPress={() => toggleEventChoice(ev.eventId, setSelectedEventIds)}
                        style={[
                          styles.eventSelectRow,
                          checked && styles.eventSelectRowActive,
                        ]}
                      >
                        <Ionicons
                          name={checked ? "checkbox" : "square-outline"}
                          size={19}
                          color={checked ? "#F5B82E" : "rgba(255,255,255,0.4)"}
                        />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.eventSelectTitle} numberOfLines={1}>
                            {ev.title}
                          </Text>
                          <Text style={styles.eventSelectMeta} numberOfLines={1}>
                            {ev.startDate} · {ev.location}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              )}

              <Pressable
                onPress={() => void handleAddStaff()}
                disabled={saving}
                style={[styles.modalSubmitBtn, saving && { opacity: 0.6 }]}
              >
                {saving ? (
                  <ActivityIndicator color="#141108" />
                ) : (
                  <Text style={styles.modalSubmitText}>
                    Send Invitation Email
                  </Text>
                )}
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* EDIT ASSIGNED EVENTS MODAL */}
      <Modal
        visible={Boolean(editingStaff)}
        animationType="slide"
        transparent
        onRequestClose={() => setEditingStaff(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalSheet,
              { paddingBottom: Math.max(insets.bottom, 20) + 12 },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                Assign Events · {editingStaff?.name}
              </Text>
              <Pressable onPress={() => setEditingStaff(null)} hitSlop={10}>
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </Pressable>
            </View>

            <ScrollView style={{ maxHeight: 360 }}>
              <View style={styles.eventSelectList}>
                {events.map((ev) => {
                  const checked = editEventIds.includes(ev.eventId);
                  return (
                    <Pressable
                      key={ev.eventId}
                      onPress={() => toggleEventChoice(ev.eventId, setEditEventIds)}
                      style={[
                        styles.eventSelectRow,
                        checked && styles.eventSelectRowActive,
                      ]}
                    >
                      <Ionicons
                        name={checked ? "checkbox" : "square-outline"}
                        size={19}
                        color={checked ? "#F5B82E" : "rgba(255,255,255,0.4)"}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.eventSelectTitle} numberOfLines={1}>
                          {ev.title}
                        </Text>
                        <Text style={styles.eventSelectMeta} numberOfLines={1}>
                          {ev.startDate} · {ev.location}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>

            <Pressable
              onPress={() => void handleSaveAssignments()}
              disabled={saving}
              style={[styles.modalSubmitBtn, saving && { opacity: 0.6 }]}
            >
              {saving ? (
                <ActivityIndicator color="#141108" />
              ) : (
                <Text style={styles.modalSubmitText}>Save Event Access</Text>
              )}
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* INVITE SENT CONFIRMATION + DIRECT SHARE MODAL */}
      <Modal
        visible={Boolean(createdLinkInfo)}
        animationType="fade"
        transparent
        onRequestClose={() => setCreatedLinkInfo(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalSheet,
              { paddingBottom: Math.max(insets.bottom, 20) + 12 },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {createdLinkInfo?.isReset
                  ? "Access Reset Email Sent"
                  : "Staff Invitation Sent"}
              </Text>
              <Pressable onPress={() => setCreatedLinkInfo(null)} hitSlop={10}>
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </Pressable>
            </View>

            {createdLinkInfo ? (
              <View style={{ gap: 12 }}>
                <Text style={styles.infoText}>
                  We emailed <Text style={{ color: "#FFFFFF", fontFamily: "Inter_700Bold" }}>{createdLinkInfo.email}</Text> with their secure Eventis Scanner setup link. You can also copy or share the link directly via WhatsApp:
                </Text>

                <View style={styles.linkBox}>
                  <Text style={styles.linkText} numberOfLines={2}>
                    {createdLinkInfo.inviteUrl ?? createdLinkInfo.loginUrl}
                  </Text>
                </View>

                <View style={{ flexDirection: "row", gap: 10 }}>
                  <Pressable
                    onPress={async () => {
                      await Clipboard.setStringAsync(
                        createdLinkInfo.inviteUrl ?? createdLinkInfo.loginUrl,
                      );
                      hapticRefreshDone();
                      Alert.alert("Copied", "Scanner link copied to clipboard.");
                    }}
                    style={[styles.actionBtn, { flex: 1, justifyContent: "center", height: 44 }]}
                  >
                    <Ionicons name="copy-outline" size={16} color="#FFFFFF" />
                    <Text style={styles.actionBtnText}>Copy Link</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      const target =
                        createdLinkInfo.inviteUrl ?? createdLinkInfo.loginUrl;
                      void Share.share({
                        message: `Hi ${createdLinkInfo.name}, you've been assigned as Eventis Ticket Scanning Staff.\n\nOpen this link to activate & log in to the Eventis Scanner:\n${target}\n\nScanner Login: ${createdLinkInfo.loginUrl}`,
                      }).catch(() => {});
                    }}
                    style={[styles.primaryBtn, { flex: 1, height: 44 }]}
                  >
                    <Ionicons name="share-social-outline" size={16} color="#141108" />
                    <Text style={styles.primaryBtnText}>Share Link</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#08080A" },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
    gap: 10,
  },
  addHeaderBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
  addHeaderText: {
    color: "#141108",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  scroll: {
    padding: 16,
    gap: 12,
  },
  infoCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: "#131317",
    borderRadius: 13,
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.25)",
    padding: 13,
  },
  infoText: {
    flex: 1,
    color: "rgba(255,255,255,0.68)",
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_400Regular",
  },
  emptyCard: {
    backgroundColor: "#131317",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    padding: 24,
    alignItems: "center",
    gap: 10,
  },
  emptyTitle: {
    color: "#FFFFFF",
    fontSize: 16.5,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  emptySub: {
    color: "rgba(255,255,255,0.58)",
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 18,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#F5B82E",
    marginTop: 4,
  },
  primaryBtnText: {
    color: "#141108",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  staffCard: {
    backgroundColor: "#131317",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    padding: 14,
    gap: 12,
  },
  staffTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    color: "#F5B82E",
    fontSize: 15,
    fontFamily: "Inter_800ExtraBold",
  },
  staffName: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  staffEmail: {
    color: "rgba(255,255,255,0.62)",
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
  },
  staffStats: {
    color: "rgba(255,255,255,0.45)",
    fontSize: 11.5,
    marginTop: 2,
    fontFamily: "Inter_500Medium",
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgeText: {
    fontSize: 10.5,
    letterSpacing: 0.6,
    fontFamily: "Inter_800ExtraBold",
  },
  assignedSection: {
    gap: 6,
  },
  assignedLabel: {
    color: "rgba(255,255,255,0.52)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  assignedEmpty: {
    color: "rgba(255,255,255,0.4)",
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
  },
  eventChipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  eventChip: {
    maxWidth: "100%",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
  },
  eventChipText: {
    color: "rgba(255,255,255,0.82)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  cardActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.06)",
    paddingTop: 10,
  },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,0.07)",
  },
  actionBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.72)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: "#121216",
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    paddingHorizontal: 18,
    paddingTop: 18,
    maxHeight: "88%",
    gap: 10,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  modalTitle: {
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_800ExtraBold",
  },
  fieldLabel: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 12.5,
    marginTop: 10,
    marginBottom: 6,
    fontFamily: "Inter_600SemiBold",
  },
  input: {
    height: 44,
    borderRadius: 11,
    paddingHorizontal: 12,
    backgroundColor: "#1B1B22",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  eventSelectList: {
    gap: 8,
  },
  eventSelectRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 11,
    borderRadius: 11,
    backgroundColor: "#1B1B22",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
  },
  eventSelectRowActive: {
    borderColor: "#F5B82E",
    backgroundColor: "rgba(245, 184, 46, 0.1)",
  },
  eventSelectTitle: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  eventSelectMeta: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 11.5,
    marginTop: 1,
    fontFamily: "Inter_400Regular",
  },
  modalSubmitBtn: {
    marginTop: 16,
    height: 48,
    borderRadius: 13,
    backgroundColor: "#F5B82E",
    alignItems: "center",
    justifyContent: "center",
  },
  modalSubmitText: {
    color: "#141108",
    fontSize: 15,
    fontFamily: "Inter_800ExtraBold",
  },
  linkBox: {
    padding: 12,
    borderRadius: 10,
    backgroundColor: "#1B1B22",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
  },
  linkText: {
    color: "#F5B82E",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
});
