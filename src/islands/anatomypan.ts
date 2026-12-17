/**
 * Panning the 3D view (two-finger drag on a touch screen, right-drag with a mouse): the pure part. The camera's
 * target may wander from the model's center only as far as the model's own radius, so the figure can be moved up to
 * the face or down to the feet but never lost off the screen. The scene applies the returned shift to the camera
 * and its target together, so the view keeps its angle and distance.
 */
export interface PanPoint {
  x: number;
  y: number;
  z: number;
}

/** How far from the model's center the view may be panned, as a share of the model's radius. */
export const PAN_LIMIT_SHARE = 1;

/** The target moved back inside the allowed ball around `center`; unchanged when it is already inside. */
export function clampPanTarget(target: PanPoint, center: PanPoint, radius: number): PanPoint {
  const limit = Math.max(0, radius) * PAN_LIMIT_SHARE;
  const dx = target.x - center.x;
  const dy = target.y - center.y;
  const dz = target.z - center.z;
  const length = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(length) || length <= limit) return { x: target.x, y: target.y, z: target.z };
  const scale = limit / length;
  return { x: center.x + dx * scale, y: center.y + dy * scale, z: center.z + dz * scale };
}
