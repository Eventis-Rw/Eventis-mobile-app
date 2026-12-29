import React, { useEffect, useMemo, useRef } from "react";
import { Track, type Participant } from "livekit-client";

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
  const element = useRef<HTMLVideoElement>(null);
  const media = useMemo(() => {
    const trackSource =
      source === "screen_share" ? Track.Source.ScreenShare : Track.Source.Camera;
    const publication = participant.getTrackPublication(trackSource);
    const isCamera = source === "camera";
    const trackFacing =
      publication?.track?.mediaStreamTrack?.getSettings?.()?.facingMode;
    const isFront =
      localFacing !== undefined
        ? localFacing === "user"
        : trackFacing !== undefined
          ? trackFacing === "user"
          : true;
    return {
      track: publication?.track,
      muted: publication?.isMuted,
      mirror: isCamera && participant.isLocal && isFront,
    };
  }, [participant, revision, source, localFacing]);
  const track = media.track;
  useEffect(() => {
    const video = element.current;
    if (!track || !video) return;
    track.attach(video);
    if (participant.isLocal) video.muted = true;
    void video.play().catch(() => {});
    return () => {
      track.detach(video);
    };
  }, [track, participant.isLocal]);
  if (!track || media.muted) return null;
  const resolvedFit = objectFit ?? (source === "screen_share" ? "contain" : "cover");
  return (
    <video
      ref={element}
      autoPlay
      playsInline
      muted={participant.isLocal}
      aria-label={`${participant.name || "Participant"} ${source === "screen_share" ? "screen" : "camera"}`}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        objectFit: resolvedFit,
        background: "#000",
        transform: media.mirror ? "scaleX(-1)" : undefined,
      }}
    />
  );
}
