/**
 * Normalize a world-avatar heading to [-PI, PI].
 * Do not clamp: yaw is circular, so 3PI/2 is the same direction as -PI/2.
 */
export function normalizeWorldYaw(value) {
  const yaw = Number(value);
  if (!Number.isFinite(yaw)) return null;
  return Math.atan2(Math.sin(yaw), Math.cos(yaw));
}

export function shortestWorldYawDelta(fromValue, toValue) {
  const from = normalizeWorldYaw(fromValue);
  const to = normalizeWorldYaw(toValue);
  if (from === null || to === null) return null;
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}
