export const DEFAULT_SETTINGS = Object.freeze({
  mode: 'one',
  sensitivity: 1,
  snapAngle: 45,
  turnButtons: true,
  dragLook: true,
  voiceEnabled: false,
  brightness: 1,
  ownerMode: false,
  layoutVersion: 2,
  color: '#8b5cf6',
  playerName: 'Jogador',
  serverUrl: '',
  layout: Object.freeze({
    leftStick: { x: 0.035, y: 0.72 },
    rightStick: { x: 0.76, y: 0.72 },
    turnControls: { x: 0.5, y: 0.9 },
  }),
});

const NUMBER_KEYS = ['sensitivity', 'snapAngle', 'brightness'];
const BOOLEAN_KEYS = ['turnButtons', 'dragLook', 'voiceEnabled', 'ownerMode'];

export function sanitizeSettings(input = {}) {
  const source = input && typeof input === 'object' ? input : {};
  const result = {
    ...DEFAULT_SETTINGS,
    ...source,
    layout: { ...DEFAULT_SETTINGS.layout, ...(source.layout && typeof source.layout === 'object' ? source.layout : {}) },
  };
  result.mode = result.mode === 'two' ? 'two' : 'one';
  for (const key of NUMBER_KEYS) {
    const value = Number(result[key]);
    result[key] = Number.isFinite(value) ? value : DEFAULT_SETTINGS[key];
  }
  result.sensitivity = Math.min(2.5, Math.max(0.3, result.sensitivity));
  result.snapAngle = Math.min(90, Math.max(15, Math.round(result.snapAngle / 15) * 15));
  result.brightness = Math.min(2, Math.max(0.5, result.brightness));
  result.layoutVersion = 2;
  for (const key of BOOLEAN_KEYS) result[key] = Boolean(result[key]);
  result.color = /^#[0-9a-f]{6}$/i.test(result.color) ? result.color : DEFAULT_SETTINGS.color;
  result.playerName = String(result.playerName || 'Jogador').trim().slice(0, 32) || 'Jogador';
  result.serverUrl = String(result.serverUrl || '').trim();
  for (const [key, fallback] of Object.entries(DEFAULT_SETTINGS.layout)) {
    const value = result.layout[key];
    if (!value || !Number.isFinite(Number(value.x)) || !Number.isFinite(Number(value.y))) {
      result.layout[key] = { ...fallback };
    } else {
      result.layout[key] = {
        x: Math.min(0.95, Math.max(0.02, Number(value.x))),
        y: Math.min(0.95, Math.max(0.05, Number(value.y))),
      };
    }
  }
  return result;
}

function readBridge(bridge, method) {
  try {
    return typeof bridge?.[method] === 'function' ? bridge[method]() : null;
  } catch {
    return null;
  }
}

export function loadSettings(bridge = globalThis.GillaAndroid) {
  let stored = {};
  try {
    const parsed = JSON.parse(localStorage.getItem('gilla.settings.v1') || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) stored = parsed;
  } catch {
    stored = {};
  }
  const native = readBridge(bridge, 'getSettings');
  if (native) {
    try {
      const parsed = JSON.parse(native);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) stored = { ...stored, ...parsed };
    } catch {
      // An invalid native preference must not prevent the game from starting.
    }
  }
  const serverUrl = readBridge(bridge, 'getServerUrl');
  if (serverUrl) stored = { ...stored, serverUrl };
  // Merge missing layout entries, but never discard a player's saved positions.
  return sanitizeSettings(stored);
}

export function saveSettings(settings, bridge = globalThis.GillaAndroid) {
  const clean = sanitizeSettings(settings);
  try {
    localStorage.setItem('gilla.settings.v1', JSON.stringify(clean));
  } catch {
    // localStorage can be disabled; native preferences remain available.
  }
  try {
    bridge?.saveSettings?.(JSON.stringify(clean));
    if (clean.serverUrl) bridge?.setServerUrl?.(clean.serverUrl);
  } catch {
    // The web build still works without the Android bridge.
  }
  return clean;
}

export function normalizeServerUrl(value, fallback = globalThis.location?.origin || '') {
  const raw = String(value || fallback || '').trim();
  if (!raw) return '';
  if (/^wss?:\/\//i.test(raw)) return raw;
  if (/^https?:\/\//i.test(raw)) return raw;
  return `http://${raw}`;
}
