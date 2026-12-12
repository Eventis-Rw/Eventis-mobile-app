import React from "react";
import Svg, { Circle, Path } from "react-native-svg";

interface ActionIconProps {
  size?: number;
  color?: string;
  strokeWidth?: number;
}

interface SaveIconProps extends ActionIconProps {
  saved?: boolean;
  /** Contrasting check color when saved silhouette is filled (defaults to Eventis obsidian ink). */
  checkColor?: string;
}

/**
 * Unique Eventis comment icon: organic pill-oval speech bubble with a graceful
 * bottom-left comma tail and three crisp dots inside — reads immediately as
 * comments/discussion without resembling a chat inbox or Instagram's blank ring.
 */
export function EventisCommentIcon({
  size = 20,
  color = "#FFFFFF",
  strokeWidth = 1.85,
}: ActionIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3.75C6.95 3.75 3.25 7.15 3.25 11.4C3.25 13.45 4.1 15.28 5.52 16.62C5.25 17.92 4.68 19.12 3.92 20.02C5.52 19.92 7.22 19.35 8.55 18.45C9.63 18.84 10.79 19.05 12 19.05C17.05 19.05 20.75 15.65 20.75 11.4C20.75 7.15 17.05 3.75 12 3.75Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx="8.5" cy="11.4" r="1.1" fill={color} />
      <Circle cx="12" cy="11.4" r="1.1" fill={color} />
      <Circle cx="15.5" cy="11.4" r="1.1" fill={color} />
    </Svg>
  );
}

/**
 * Unique Eventis share/forward icon: sleek sweeping curved forward arrow —
 * clean, architectural, and unmistakably distinct from Instagram's paper plane.
 */
export function EventisShareIcon({
  size = 20,
  color = "#FFFFFF",
  strokeWidth = 1.9,
}: ActionIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M14.25 5.25L20.25 10.5L14.25 15.75"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M19.85 10.5H11.6C7.45 10.5 4 13.35 4 17.55V18.75"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/**
 * Unique Eventis save/keepsake icon: softly curved event-pass tag with an
 * inner `+` when unsaved and a filled silhouette with a crisp `✓` when saved —
 * unmistakably distinct from Instagram's sharp V-notch bookmark ribbon.
 */
export function EventisSaveIcon({
  size = 20,
  color = "#FFFFFF",
  strokeWidth = 1.85,
  saved = false,
  checkColor = "#141108",
}: SaveIconProps) {
  const tagPath =
    "M6.5 3.5H17.5C18.88 3.5 20 4.62 20 6V17.4C20 19.35 17.85 20.48 16.25 19.38C14.78 18.36 13.45 17.9 12 17.9C10.55 17.9 9.22 18.36 7.75 19.38C6.15 20.48 4 19.35 4 17.4V6C4 4.62 5.12 3.5 6.5 3.5Z";

  if (saved) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Path
          d={tagPath}
          fill={color}
          stroke={color}
          strokeWidth={1.2}
          strokeLinejoin="round"
        />
        <Path
          d="M8.9 10.85L11.05 13L15.35 8.7"
          stroke={checkColor}
          strokeWidth={2.1}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d={tagPath}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M12 8.25V13.75M9.25 11H14.75"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </Svg>
  );
}

/**
 * Unique Eventis impressions/views icon: clean 3-bar ascending signal glyph
 * matching our stroke weight — shows how many people have watched/viewed a post.
 */
export function EventisImpressionsIcon({
  size = 19,
  color = "#FFFFFF",
  strokeWidth = 1.9,
}: ActionIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6.5 18.25V12.75"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <Path
        d="M12 18.25V6.25"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <Path
        d="M17.5 18.25V10.25"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </Svg>
  );
}
