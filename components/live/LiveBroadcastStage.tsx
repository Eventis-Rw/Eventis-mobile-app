import type { Participant } from "livekit-client";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { BootstrapIcon } from "@/components/icons/BootstrapIcons";
import { Ionicons } from "@expo/vector-icons";
import type { LiveVoice } from "@/hooks/useLiveBroadcast";
import type { LivePerson } from "@/services/liveState";
import {
  liveStageMembers,
  type LiveStageMember,
  type LiveStageActions,
} from "@/services/liveStage";
import { BroadcastVideo } from "./BroadcastVideo";
import { LiveAvatar, liveColors as c } from "./LivePrimitives";
import { LiveSpeakingAvatar, LiveSpeakingBars } from "./LiveSpeakingIndicator";

/** Audio Live supports up to 12 simultaneous active speakers (1 host + 11 guests) + unlimited listeners. */
const AUDIO_MAX_GUESTS = 11;
/** Video Live supports up to 6 simultaneous cameras (1 host + 5 guests) + unlimited viewers. */
const VIDEO_MAX_GUESTS = 5;

function StageTile({
  member,
  revision,
  compact,
  shared,
  demo,
  actions,
  localFacing,
}: {
  member: LiveStageMember;
  revision: number;
  compact: boolean;
  shared: boolean;
  demo: boolean;
  actions: LiveStageActions;
  localFacing?: "user" | "environment";
}) {
  const [height, setHeight] = useState(200);
  const {
    participant,
    person,
    isHost,
    hasVideo,
    microphone,
    speaking,
    cameraPending,
  } = member;
  const status = demo
    ? isHost
      ? "Host"
      : "Guest"
    : !participant
      ? "Joining…"
      : !microphone
        ? "Muted"
        : speaking
          ? "Speaking"
          : "Listening";
  const video = hasVideo && participant;
  const own = person.id === actions.ownId;
  const canManage = shared && (actions.isHost || own);
  const avatarSize = compact
    ? Math.max(32, Math.min(54, height * 0.3))
    : Math.max(48, Math.min(84, height * 0.29));

  return (
    <View
      testID={`live-stage-${isHost ? "host" : "guest"}`}
      onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
      accessibilityLabel={`${person.name}, ${isHost ? "host" : "guest"}, ${status.toLowerCase()}`}
      style={[
        styles.tile,
        shared && styles.sharedTile,
        speaking && shared && styles.speakingTile,
      ]}
    >
      {video ? (
        <BroadcastVideo
          participant={participant}
          revision={revision}
          localFacing={localFacing}
        />
      ) : (
        <View style={styles.fallback}>
          <LiveSpeakingAvatar
            size={compact ? "small" : "large"}
            speaking={speaking}
          >
            <LiveAvatar person={person} size={avatarSize} />
          </LiveSpeakingAvatar>
          {cameraPending ? (
            <ActivityIndicator
              size="small"
              color={c.blue}
              accessibilityLabel="Loading camera"
            />
          ) : !compact ? (
            <Text style={styles.hint}>
              {!participant && !demo ? "Joining…" : "Camera off"}
            </Text>
          ) : null}
        </View>
      )}
      <Pressable
        style={StyleSheet.absoluteFill}
        accessibilityRole="button"
        accessibilityLabel={`Like ${person.name}'s video`}
        onPress={actions.onLike}
      />
      {isHost && shared ? (
        <View pointerEvents="none" style={styles.hostBadge}>
          <Text style={styles.hostText}>Host</Text>
        </View>
      ) : null}
      {shared ? (
        <View pointerEvents="box-none" style={styles.namePlate}>
          <Pressable
            disabled={!canManage}
            accessibilityRole={canManage ? "button" : undefined}
            accessibilityLabel={
              canManage
                ? own
                  ? "Your stage controls"
                  : `Manage ${person.name}`
                : person.name
            }
            onPress={() => actions.onMember(person)}
            hitSlop={8}
            style={styles.namePill}
          >
            <Text numberOfLines={1} style={styles.name}>
              {person.name}
              {own ? " · You" : ""}
            </Text>
            {canManage ? (
              <BootstrapIcon name="chevron-down" size={11} color="#FFF" />
            ) : null}
          </Pressable>
          <View pointerEvents="none">
            {speaking ? (
              <LiveSpeakingBars speaking />
            ) : (
              <BootstrapIcon
                name={microphone ? "mic-fill" : "mic-mute"}
                size={13}
                color={microphone ? "#FFF" : "#D8DBE4"}
              />
            )}
          </View>
        </View>
      ) : null}
    </View>
  );
}

type AudioDensity = "hero" | "standard" | "compact";

function AudioSeat({
  member,
  actions,
  demo,
  density,
}: {
  member?: LiveStageMember;
  actions: LiveStageActions;
  demo: boolean;
  density: AudioDensity;
}) {
  const own = member?.person.id === actions.ownId;
  const interactive = member ? actions.isHost || own : !actions.emptyDisabled;
  const speaking = !!member?.speaking;
  const isRequested = !member && !!actions.requested;

  const avatarSize =
    density === "hero" ? 80 : density === "compact" ? 54 : 66;
  const slotSize =
    density === "hero" ? 94 : density === "compact" ? 66 : 78;
  const seatWidth =
    density === "hero"
      ? "46%"
      : density === "compact"
        ? "25%"
        : "33.333%";

  return (
    <Pressable
      testID={
        member
          ? `live-stage-${member.isHost ? "host" : "guest"}`
          : "live-audio-open-seat"
      }
      accessibilityRole={interactive ? "button" : undefined}
      accessibilityLabel={
        member
          ? `${member.person.name}, ${member.isHost ? "host" : "guest"}${own ? ", your controls" : ""}, ${speaking ? "speaking" : member.microphone ? "listening" : "muted"}`
          : actions.emptyLabel
      }
      accessibilityState={{ disabled: !interactive }}
      disabled={!interactive}
      onPress={() =>
        member ? actions.onMember(member.person) : actions.onEmpty()
      }
      style={({ pressed }) => [
        styles.audioSeat,
        { width: seatWidth, opacity: pressed && interactive ? 0.72 : 1 },
      ]}
    >
      {member ? (
        <>
          <View
            style={[
              styles.audioAvatarSlot,
              { width: slotSize, height: slotSize },
            ]}
          >
            <LiveSpeakingAvatar size="small" minimal speaking={speaking}>
              <LiveAvatar person={member.person} size={avatarSize} />
            </LiveSpeakingAvatar>
            {speaking ? (
              <View style={styles.audioSpeakingBadge}>
                <LiveSpeakingBars speaking />
              </View>
            ) : !demo && !member.microphone ? (
              <View style={styles.audioMutedBadge}>
                <Ionicons name="mic-off" size={11} color="#FFFFFF" />
              </View>
            ) : null}
          </View>
          <Text
            numberOfLines={1}
            style={[
              styles.audioName,
              density === "compact" && styles.audioNameCompact,
              own && styles.audioNameOwn,
            ]}
          >
            {own ? "You" : member.person.name}
          </Text>
          <Text
            numberOfLines={1}
            style={[
              styles.audioRole,
              member.isHost && styles.audioRoleHost,
              !member.isHost && speaking && styles.audioRoleSpeaking,
            ]}
          >
            {member.isHost
              ? "Host"
              : speaking
                ? "Speaking"
                : !member.participant && !demo
                  ? "Joining…"
                  : "Co-host"}
          </Text>
        </>
      ) : (
        <>
          <View
            style={[
              styles.audioAvatarSlot,
              { width: slotSize, height: slotSize },
            ]}
          >
            <View
              style={[
                styles.audioAdd,
                {
                  width: avatarSize,
                  height: avatarSize,
                  borderRadius: avatarSize / 2,
                },
                isRequested && styles.audioAddRequested,
                actions.emptyDisabled && styles.audioAddDisabled,
              ]}
            >
              <Ionicons
                name={
                  isRequested
                    ? "close"
                    : actions.isHost
                      ? "person-add-outline"
                      : "add"
                }
                size={density === "compact" ? 20 : 24}
                color={
                  isRequested || actions.isHost
                    ? "#0A84FF"
                    : actions.emptyDisabled
                      ? "#52525B"
                      : "rgba(255, 255, 255, 0.78)"
                }
              />
            </View>
          </View>
          <Text
            numberOfLines={1}
            style={[
              styles.audioName,
              density === "compact" && styles.audioNameCompact,
              styles.audioEmptyName,
              (isRequested || actions.isHost) && styles.audioEmptyRequested,
            ]}
          >
            {actions.emptyDisabled
              ? "On stage"
              : actions.isHost
                ? "Invite"
                : isRequested
                  ? "Cancel"
                  : "Request"}
          </Text>
          <Text numberOfLines={1} style={styles.audioRole}>
            {actions.isHost
              ? "Add speaker"
              : isRequested
                ? "Pending"
                : "Join mic"}
          </Text>
        </>
      )}
    </Pressable>
  );
}

function ListenerSeat({
  person,
  own,
  canInvite,
  onPress,
}: {
  person: LivePerson;
  own: boolean;
  canInvite: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      disabled={!canInvite || own}
      accessibilityRole={canInvite && !own ? "button" : undefined}
      accessibilityLabel={
        canInvite && !own
          ? `${person.name}, listener. Tap to manage or invite.`
          : `${person.name}, listener`
      }
      onPress={onPress}
      style={({ pressed }) => [
        styles.listenerCell,
        { opacity: pressed && canInvite && !own ? 0.68 : 1 },
      ]}
    >
      <View style={styles.listenerAvatarRing}>
        <LiveAvatar person={person} size={46} />
      </View>
      <Text
        numberOfLines={1}
        style={[styles.listenerName, own && { color: "#0A84FF" }]}
      >
        {own ? "You" : person.name}
      </Text>
    </Pressable>
  );
}

export function LiveBroadcastStage({
  participants,
  revision,
  voice,
  hostId,
  host,
  guests,
  audience = [],
  mode,
  connected,
  actions,
  demo = false,
  placeholderHost = false,
  localFacing,
}: {
  participants: Participant[];
  revision: number;
  voice: LiveVoice;
  hostId: string;
  host: LivePerson;
  guests: LivePerson[];
  audience?: LivePerson[];
  mode: "video" | "voice";
  connected: boolean;
  actions: LiveStageActions;
  demo?: boolean;
  placeholderHost?: boolean;
  localFacing?: "user" | "environment";
}) {
  "use no memo";
  const audio = mode === "voice";
  const maxGuests = audio ? AUDIO_MAX_GUESTS : VIDEO_MAX_GUESTS;

  const members = useMemo(
    () =>
      liveStageMembers(
        participants,
        { ...host, id: hostId },
        guests,
        voice,
        connected,
        maxGuests,
      ),
    [participants, revision, voice, hostId, host, guests, connected, maxGuests],
  );

  const [leader, ...others] = members;
  const shared = audio || others.length > 0;

  const listeners = useMemo(() => {
    if (!audio) return [];
    const onStageIds = new Set(members.map((m) => m.person.id));
    onStageIds.add(host.id);
    onStageIds.add(hostId);
    const seen = new Set<string>();
    const list: LivePerson[] = [];
    for (const p of audience) {
      if (onStageIds.has(p.id) || seen.has(p.id)) continue;
      seen.add(p.id);
      list.push(p);
    }
    return list;
  }, [audio, audience, members, host.id, hostId]);

  const tile = (member: LiveStageMember, compact: boolean) => (
    <StageTile
      member={member}
      revision={revision}
      compact={compact}
      shared={shared}
      demo={demo || (placeholderHost && member.isHost)}
      actions={actions}
      localFacing={localFacing}
    />
  );

  // Solo Video Live (full-screen 100%)
  if (!shared) {
    return (
      <View testID="live-broadcast-stage" style={styles.canvas}>
        {tile(leader, false)}
      </View>
    );
  }

  // Audio Live — Auto-Balanced Speakers Grid + Virtualized 4-Column Listeners Grid (scales smoothly to 50–500+ users)
  if (audio) {
    const seats: (LiveStageMember | undefined)[] = actions.emptyDisabled
      ? [leader, ...others]
      : [leader, ...others, undefined];
    const density: AudioDensity =
      seats.length <= 2 ? "hero" : seats.length <= 6 ? "standard" : "compact";

    return (
      <View testID="live-broadcast-stage" style={styles.audioWrapper}>
        <FlatList
          data={listeners}
          keyExtractor={(item) => item.id}
          numColumns={4}
          showsVerticalScrollIndicator={false}
          initialNumToRender={20}
          maxToRenderPerBatch={16}
          windowSize={5}
          removeClippedSubviews
          contentContainerStyle={styles.audioListContent}
          columnWrapperStyle={
            listeners.length > 0 ? styles.listenerRow : undefined
          }
          ListHeaderComponent={
            <View style={styles.speakersBlock}>
              <View
                style={[
                  styles.audioGrid,
                  density === "compact" && styles.audioGridCompact,
                ]}
              >
                {seats.map((member, index) => (
                  <AudioSeat
                    key={member?.person.id ?? `empty-${index}`}
                    member={member}
                    actions={actions}
                    demo={demo}
                    density={density}
                  />
                ))}
              </View>
              {listeners.length > 0 ? (
                <View style={styles.listenersDivider}>
                  <Text style={styles.listenersHeading}>
                    Listeners · {listeners.length}
                  </Text>
                  <View style={styles.listenersRule} />
                  {actions.isHost ? (
                    <Text style={styles.listenersHint}>Tap to invite</Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          }
          renderItem={({ item }) => (
            <ListenerSeat
              person={item}
              own={item.id === actions.ownId}
              canInvite={actions.isHost && !!actions.onListener}
              onPress={() => actions.onListener?.(item)}
            />
          )}
        />
      </View>
    );
  }

  // Video Live — Auto-Balanced Multi-Guest Grid
  const total = members.length;

  // 2 people: stacked top (Host) & bottom (Guest)
  if (total === 2) {
    return (
      <View testID="live-broadcast-stage" style={[styles.canvas, styles.colSplit]}>
        <View style={styles.cell}>{tile(members[0], false)}</View>
        <View style={styles.cell}>{tile(members[1], false)}</View>
      </View>
    );
  }

  // 3 people: Host full-height on the left + 2 guests stacked equally on the right
  if (total === 3) {
    return (
      <View testID="live-broadcast-stage" style={[styles.canvas, styles.rowSplit]}>
        <View style={styles.cell}>{tile(members[0], false)}</View>
        <View style={[styles.colSplit, styles.cell, { paddingHorizontal: 0 }]}>
          <View style={styles.cell}>{tile(members[1], true)}</View>
          <View style={styles.cell}>{tile(members[2], true)}</View>
        </View>
      </View>
    );
  }

  // 4 people: 4 equal parts (symmetric 2×2 grid)
  if (total === 4) {
    return (
      <View testID="live-broadcast-stage" style={[styles.canvas, styles.colSplit]}>
        <View style={[styles.rowSplit, styles.cell, { paddingHorizontal: 0 }]}>
          <View style={styles.cell}>{tile(members[0], true)}</View>
          <View style={styles.cell}>{tile(members[1], true)}</View>
        </View>
        <View style={[styles.rowSplit, styles.cell, { paddingHorizontal: 0 }]}>
          <View style={styles.cell}>{tile(members[2], true)}</View>
          <View style={styles.cell}>{tile(members[3], true)}</View>
        </View>
      </View>
    );
  }

  // 5 people: full-width top (Host) + 2×2 below
  if (total === 5) {
    return (
      <View testID="live-broadcast-stage" style={[styles.canvas, styles.colSplit]}>
        <View style={{ flex: 1.15 }}>{tile(members[0], false)}</View>
        <View style={[styles.rowSplit, styles.cell, { paddingHorizontal: 0 }]}>
          <View style={styles.cell}>{tile(members[1], true)}</View>
          <View style={styles.cell}>{tile(members[2], true)}</View>
        </View>
        <View style={[styles.rowSplit, styles.cell, { paddingHorizontal: 0 }]}>
          <View style={styles.cell}>{tile(members[3], true)}</View>
          <View style={styles.cell}>{tile(members[4], true)}</View>
        </View>
      </View>
    );
  }

  // 6 people: symmetric 2×3 grid
  return (
    <View testID="live-broadcast-stage" style={[styles.canvas, styles.colSplit]}>
      <View style={[styles.rowSplit, styles.cell, { paddingHorizontal: 0 }]}>
        <View style={styles.cell}>{tile(members[0], true)}</View>
        <View style={styles.cell}>{tile(members[1], true)}</View>
      </View>
      <View style={[styles.rowSplit, styles.cell, { paddingHorizontal: 0 }]}>
        <View style={styles.cell}>{tile(members[2], true)}</View>
        <View style={styles.cell}>{tile(members[3], true)}</View>
      </View>
      <View style={[styles.rowSplit, styles.cell, { paddingHorizontal: 0 }]}>
        <View style={styles.cell}>{tile(members[4], true)}</View>
        <View style={styles.cell}>{tile(members[5], true)}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  canvas: { flex: 1, minHeight: 0, backgroundColor: "#08080A" },
  audioWrapper: { flex: 1, minHeight: 0, backgroundColor: "transparent" },
  rowSplit: { flexDirection: "row", gap: 3, paddingHorizontal: 2 },
  colSplit: { flexDirection: "column", gap: 3, paddingHorizontal: 2 },
  cell: { flex: 1, minWidth: 0, minHeight: 0 },
  tile: {
    flex: 1,
    minHeight: 0,
    minWidth: 0,
    overflow: "hidden",
    backgroundColor: "#141418",
  },
  sharedTile: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
  },
  speakingTile: { borderColor: "#0A84FF" },
  fallback: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 4,
    paddingBottom: 22,
  },
  hostBadge: {
    position: "absolute",
    top: 8,
    left: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: "rgba(8, 8, 10, 0.68)",
  },
  hostText: { color: "#0A84FF", fontSize: 10, fontFamily: "Inter_700Bold" },
  namePlate: {
    position: "absolute",
    bottom: 7,
    left: 7,
    right: 7,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 4,
  },
  namePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 1,
    minWidth: 0,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: "rgba(8, 8, 10, 0.64)",
  },
  name: {
    flexShrink: 1,
    color: "#FFF",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  hint: {
    color: "rgba(255,255,255,0.52)",
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    marginTop: 6,
  },
  audioListContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 22,
  },
  speakersBlock: {
    gap: 18,
    marginBottom: 8,
  },
  audioGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    rowGap: 18,
  },
  audioGridCompact: {
    rowGap: 14,
  },
  audioSeat: {
    alignItems: "center",
    paddingHorizontal: 4,
  },
  audioAvatarSlot: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  audioSpeakingBadge: {
    position: "absolute",
    right: 3,
    bottom: 3,
    width: 21,
    height: 21,
    borderRadius: 10.5,
    backgroundColor: "#141418",
    borderWidth: 1.5,
    borderColor: "#0A84FF",
    alignItems: "center",
    justifyContent: "center",
  },
  audioMutedBadge: {
    position: "absolute",
    right: 3,
    bottom: 3,
    width: 21,
    height: 21,
    borderRadius: 10.5,
    backgroundColor: "#EF4444",
    borderWidth: 2,
    borderColor: "#0A0A0D",
    alignItems: "center",
    justifyContent: "center",
  },
  audioAdd: {
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  audioAddRequested: {
    borderWidth: 1.5,
    borderColor: "#0A84FF",
    backgroundColor: "rgba(10, 132, 255, 0.12)",
  },
  audioAddDisabled: { opacity: 0.4 },
  audioName: {
    maxWidth: "100%",
    color: "#F9FAFB",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
    marginTop: 5,
    letterSpacing: -0.1,
  },
  audioNameCompact: {
    fontSize: 11.5,
  },
  audioNameOwn: { color: "#0A84FF" },
  audioEmptyName: { color: "rgba(255, 255, 255, 0.78)" },
  audioEmptyRequested: { color: "#0A84FF" },
  audioRole: {
    color: "rgba(255, 255, 255, 0.46)",
    fontSize: 10.5,
    fontFamily: "Inter_500Medium",
    marginTop: 1.5,
  },
  audioRoleHost: {
    color: "#0A84FF",
    fontFamily: "Inter_600SemiBold",
  },
  audioRoleSpeaking: {
    color: "rgba(10, 132, 255, 0.85)",
  },
  listenersDivider: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingTop: 6,
    paddingHorizontal: 4,
  },
  listenersHeading: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.3,
  },
  listenersRule: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.10)",
  },
  listenersHint: {
    color: "rgba(10, 132, 255, 0.78)",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  listenerRow: {
    justifyContent: "flex-start",
    marginBottom: 14,
  },
  listenerCell: {
    width: "25%",
    alignItems: "center",
    paddingHorizontal: 4,
    gap: 5,
  },
  listenerAvatarRing: {
    padding: 2,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  listenerName: {
    maxWidth: "100%",
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    textAlign: "center",
  },
});
