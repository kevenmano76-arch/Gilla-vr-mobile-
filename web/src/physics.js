// Pure physics helpers are kept separate so spawn and analog movement rules can
// be tested without a WebGL renderer or an Android device.
export function isGroundLevel(height, groundY, tolerance = 0.55) {
  const value = Number(height);
  const ground = Number(groundY);
  if (!Number.isFinite(value) || !Number.isFinite(ground)) return false;
  return value >= ground - 0.2 && value <= ground + tolerance;
}

// Analog inputs are summed and limited to one unit. A single active stick
// therefore provides full walking speed in both one- and two-stick modes.
export function combineAnalogInputs(left = {}, right = {}) {
  const clean = (value) => ({
    x: Math.max(-1, Math.min(1, Number(value?.x) || 0)),
    y: Math.max(-1, Math.min(1, Number(value?.y) || 0)),
  });
  const a = clean(left);
  const b = clean(right);
  const x = a.x + b.x;
  const y = a.y + b.y;
  const length = Math.hypot(x, y);
  if (length > 1) return { x: x / length, y: y / length };
  return { x, y };
}
