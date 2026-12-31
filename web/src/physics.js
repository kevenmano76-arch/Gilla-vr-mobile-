// Pure physics helpers are kept separate so the spawn and hand-push rules can
// be tested without a WebGL renderer or an Android device.
export function isGroundLevel(height, groundY, tolerance = 0.55) {
  const value = Number(height);
  const ground = Number(groundY);
  if (!Number.isFinite(value) || !Number.isFinite(ground)) return false;
  return value >= ground - 0.2 && value <= ground + tolerance;
}

export function handPushForce(stickY, downwardSpeed = 0) {
  const stick = Math.min(1, Math.abs(Number(stickY) || 0));
  const impact = Math.min(1, Math.max(0, Number(downwardSpeed) || 0) / 4);
  return Math.max(stick, impact);
}

export function handImpulseDeltaV(force) {
  const value = Math.min(1.25, Math.max(0, Number(force) || 0));
  return value * 0.55;
}
