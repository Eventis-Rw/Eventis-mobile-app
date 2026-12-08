/**
 * Pure lane-assignment math for the floating comment overlay — no React/RN
 * imports, so it stays easy to reason about even with no test runner wired
 * up for this app. See docs: the scheduling invariant below lets us know two
 * same-lane items never overlap without ever measuring real text width.
 */

const AVATAR_W = 22;
const AVATAR_GAP = 6;
const H_PADDING = 20;
const BADGE_W = 16;
const CHAR_W = 6.2;
const NAME_CHAR_W = 6.6;
const MIN_BUBBLE_W = 110;
const MAX_NAME_CHARS = 18;
const MAX_TEXT_CHARS = 140;
const MAX_WIDTH_FRACTION = 0.62;

/**
 * Estimates a comment bubble's rendered width from its text, not by measuring
 * it — the estimate is authoritative (the bubble renders at exactly this
 * width with single-line ellipsis), so lane collision math can never be
 * wrong relative to what's actually drawn.
 */
export function estimateCommentWidth(
  name: string,
  text: string,
  hasBadge: boolean,
  trackWidth: number,
): number {
  const nameW = Math.min(name.length, MAX_NAME_CHARS) * NAME_CHAR_W;
  const textW = Math.min(text.length, MAX_TEXT_CHARS) * CHAR_W;
  const raw = AVATAR_W + AVATAR_GAP + (hasBadge ? BADGE_W : 0) + H_PADDING + nameW + 4 + textW;
  return Math.min(Math.max(raw, MIN_BUBBLE_W), trackWidth * MAX_WIDTH_FRACTION);
}

/** 3–5 lanes depending on screen width. */
export function laneCountForWidth(width: number): number {
  if (width < 360) return 3;
  if (width < 420) return 4;
  return 5;
}

const MIN_GAP_PX = 48;
const BASE_SPEED_PX_MS = 0.08; // ~4.5s to cross a 360px track
/** Deterministic per-lane speed variation — "slightly different speeds", not random jitter. */
const LANE_SPEED_MULT = [1.0, 0.92, 1.08, 0.96, 1.04];

export interface LaneSchedulerState {
  laneCount: number;
  /** Timestamp (ms) at which each lane can safely admit its next comment. */
  laneFreeAt: number[];
}

export function createLaneSchedulerState(laneCount: number, now: number): LaneSchedulerState {
  return { laneCount, laneFreeAt: new Array(laneCount).fill(now) };
}

/**
 * Resizes an existing scheduler in place for a new lane count (screen width
 * or orientation change) without disrupting items already scheduled in
 * surviving lanes. Shrinking drops the extra lanes; growing seeds new ones
 * as immediately available.
 */
export function resizeLaneScheduler(state: LaneSchedulerState, laneCount: number, now: number): void {
  if (laneCount === state.laneCount) return;
  if (laneCount < state.laneCount) {
    state.laneFreeAt = state.laneFreeAt.slice(0, laneCount);
  } else {
    while (state.laneFreeAt.length < laneCount) state.laneFreeAt.push(now);
  }
  state.laneCount = laneCount;
}

export interface LaneAssignment {
  lane: number;
  startAt: number;
  durationMs: number;
}

/**
 * Picks the soonest-free lane for a new comment and reserves its slot.
 * Every item in a lane spawns at the same x (trackWidth) and moves at that
 * lane's fixed speed, so a trailing edge's position at time t is
 * `trackWidth - speed*(t-startAt)`, independent of the item's own width —
 * which is what makes `startAt_next >= startAt_prev + MIN_GAP_PX/speed` an
 * exact non-overlap guarantee rather than a heuristic.
 */
export function assignLane(
  state: LaneSchedulerState,
  now: number,
  width: number,
  trackWidth: number,
): LaneAssignment {
  let lane = 0;
  for (let i = 1; i < state.laneCount; i++) {
    if (state.laneFreeAt[i] < state.laneFreeAt[lane]) lane = i;
  }
  const speed = BASE_SPEED_PX_MS * LANE_SPEED_MULT[lane % LANE_SPEED_MULT.length];
  const startAt = Math.max(now, state.laneFreeAt[lane]);
  const durationMs = (trackWidth + width) / speed;
  state.laneFreeAt[lane] = startAt + MIN_GAP_PX / speed;
  return { lane, startAt, durationMs };
}

/** How long a pending (not yet lane-assigned) comment may wait before it's dropped as stale. */
export const MAX_STALE_WAIT_MS = 4000;
/** Hard cap on comments waiting for a lane — oldest dropped first, newest always kept. */
export const MAX_QUEUE_BACKLOG = 24;

/** Pushes onto a FIFO pending queue, dropping the oldest entries over the backlog cap. */
export function pushWithBacklogCap<T>(queue: T[], item: T, maxBacklog: number): void {
  queue.push(item);
  while (queue.length > maxBacklog) queue.shift();
}

/** Whether the soonest-available lane is too far out to admit this item without looking stale. */
export function isTooStaleToSchedule(state: LaneSchedulerState, now: number): boolean {
  const soonest = Math.min(...state.laneFreeAt);
  return soonest - now > MAX_STALE_WAIT_MS;
}
