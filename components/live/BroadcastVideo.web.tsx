import React, { useEffect, useMemo, useRef } from "react";
import { Track, type Participant } from "livekit-client";

export function BroadcastVideo({
  participant,
  revision,
  source = "camera",
  objectFit,
}: {
  participant: Participant;
  revision: number;
  source?: "camera" | "screen_share";
  objectFit?: "cover" | "contain";
}) {
  const element = useRef<HTMLVideoElement>(null);
  const media = useMemo(() => {
    const trackSource =
      source === "screen_share" ? Track.Source.ScreenShare : Track.Source.Camera;
    const publication = participant.getTrackPublication(trackSource);
    const isCamera = source === "camera";
    return {
      track: publication?.track,
      muted: publication?.isMuted,
      mirror:
        isCamera &&
        participant.isLocal &&
        publication?.track?.mediaStreamTrack?.getSettings?.()?.facingMode === "user",
    };
  }, [participant, revision, source]);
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
