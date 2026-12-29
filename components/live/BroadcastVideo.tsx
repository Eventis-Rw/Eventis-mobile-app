import React, { useMemo } from "react";
import type { Participant, Track } from "livekit-client";
import { StyleSheet } from "react-native";

export function BroadcastVideo({
  participant,
  revision,
  source = "camera",
  objectFit,
  localFacing,
}: {
  participant: Participant;
  revision: number;
  source?: "camera" | "screen_share";
  objectFit?: "cover" | "contain";
  localFacing?: "user" | "environment";
}) {
  "use no memo";
  // This component only mounts after prepareLiveMedia succeeds; Expo Go never loads native WebRTC.
  const { VideoTrack } = require("@livekit/react-native") as typeof import("@livekit/react-native");
  const media = useMemo(() => {
    const trackSource = source as Track.Source;
    const publication = participant.getTrackPublication(trackSource);
    const isCamera = source === "camera";
    const trackFacing = publication?.track?.mediaStreamTrack?.getSettings?.()?.facingMode;
    const isFront =
      localFacing !== undefined
        ? localFacing === "user"
        : trackFacing !== undefined
          ? trackFacing === "user"
          : true;
    return {
      publication,
      available: !!publication?.track && !publication.isMuted,
      mirror: isCamera && participant.isLocal && isFront,
    };
  }, [participant, revision, source, localFacing]);
  if (!media.publication || !media.available) return null;
  const resolvedFit = objectFit ?? (source === "screen_share" ? "contain" : "cover");
  return (
    <VideoTrack
      trackRef={{
        participant,
        publication: media.publication,
        source: media.publication.source,
      }}
      style={StyleSheet.absoluteFill}
      objectFit={resolvedFit}
      mirror={media.mirror}
    />
  );
}
