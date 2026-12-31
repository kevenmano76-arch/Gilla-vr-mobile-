import { GillaGame } from './game.js';
import { GameNetwork } from './network.js';
import { VoiceChat } from './voice.js';
import { PCMenu } from './pc-menu.js';
import { Joystick } from './controls.js';
import { loadSettings, saveSettings, sanitizeSettings, normalizeServerUrl } from './settings.js';

const byId = (id) => document.getElementById(id);
const settings = loadSettings();
let game;
let network;
let voice;
let pcMenu;
let leftJoystick;
let rightJoystick;
let settingsOpen = false;
let layoutEditing = false;
let currentServer = null;
let currentPlayer = null;
let toastTimer;
let lookPointer = null;
let lookLast = { x: 0, y: 0 };

function toast(message, error = false) {
  const element = byId('toast');
  element.textContent = String(message || '');
  element.classList.toggle('error', Boolean(error));
  element.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('show'), 3600);
}

function addChat(message) {
  const list = byId('chat-messages');
  const line = document.createElement('div');
  line.className = 'chat-message';
  const name = document.createElement('b');
  name.textContent = `${message.player?.name || 'Sistema'}: `;
  line.append(name, document.createTextNode(message.text || ''));
  list.append(line);
  while (list.children.length > 60) list.firstElementChild.remove();
  list.scrollTop = list.scrollHeight;
}

function updateServer(server, player) {
  currentServer = server;
  currentPlayer = player;
  byId('server-code').textContent = server?.code || 'OFFLINE';
  byId('chat-code').textContent = server?.code || 'OFFLINE';
  if (server) addChat({ player: { name: 'Sistema' }, text: `Sala ${server.code} · ${server.playerCount}/${server.maxPlayers} jogadores.` });
}

function updateVoiceButton() {
  const enabled = Boolean(voice?.enabled);
  byId('voice-button').textContent = `Voz: ${enabled ? 'on' : 'off'}`;
  byId('voice-button').setAttribute('aria-pressed', String(enabled));
  byId('voice-enabled').checked = enabled;
}

function updateModeUI() {
  const two = settings.mode === 'two';
  byId('right-cluster').classList.toggle('hidden', !two);
  byId('left-hand-controls').classList.toggle('hidden', !two);
  byId('right-hand-controls').classList.toggle('hidden', !two);
  byId('left-stick').classList.toggle('small-joystick', two);
  byId('turn-controls').classList.toggle('hidden', !settings.turnButtons || pcMenu?.isOpen);
  byId('walk-controls').classList.toggle('hidden', Boolean(pcMenu?.isOpen));
  leftJoystick?.setEnabled(!layoutEditing && !settingsOpen && !pcMenu?.isOpen);
  rightJoystick?.setEnabled(two && !layoutEditing && !settingsOpen && !pcMenu?.isOpen);
}

function applyLayout() {
  for (const [key, value] of Object.entries(settings.layout)) {
    const element = document.querySelector(`[data-layout-key="${key}"]`);
    if (!element) continue;
    element.style.left = `${value.x * 100}%`;
    element.style.top = `${value.y * 100}%`;
  }
}

function syncSettingsFromForm() {
  const next = {
    ...settings,
    mode: byId('mode-select').value,
    sensitivity: Number(byId('sensitivity').value),
    snapAngle: Number(byId('snap-angle').value),
    turnButtons: byId('turn-buttons').checked,
    dragLook: byId('drag-look').checked,
    playerName: settings.playerName,
    serverUrl: settings.serverUrl,
  };
  return sanitizeSettings(next);
}

function applySettings(next, { persist = true } = {}) {
  const clean = sanitizeSettings(next);
  Object.keys(settings).forEach((key) => delete settings[key]);
  Object.assign(settings, clean);
  if (persist) saveSettings(settings);
  game?.setSettings(settings);
  network?.setUrl(normalizeServerUrl(settings.serverUrl, network?.url || ''));
  byId('mode-select').value = settings.mode;
  byId('sensitivity').value = settings.sensitivity;
  byId('sensitivity-value').value = settings.sensitivity.toFixed(1).replace('.', ',');
  byId('snap-angle').value = settings.snapAngle;
  byId('snap-angle-value').value = `${settings.snapAngle}°`;
  byId('turn-buttons').checked = settings.turnButtons;
  byId('drag-look').checked = settings.dragLook;
  byId('voice-enabled').checked = voice?.enabled || false;
  applyLayout();
  updateModeUI();
}

function openSettings() {
  settingsOpen = true;
  byId('settings-panel').classList.remove('hidden');
  game?.setMenuOpen(true);
  updateModeUI();
  byId('mode-select').focus();
}

function closeSettings() {
  settingsOpen = false;
  layoutEditing = false;
  byId('settings-panel').classList.add('hidden');
  byId('layout-help').classList.add('hidden');
  byId('layout-edit').textContent = 'Editar posição dos botões';
  game?.setMenuOpen(Boolean(pcMenu?.isOpen));
  updateModeUI();
}

async function toggleVoice() {
  const enabled = await voice.toggle();
  settings.voiceEnabled = enabled;
  saveSettings(settings);
  updateVoiceButton();
  if (enabled && !network.connected) toast('Microfone pronto. Entre em uma sala para falar com outros jogadores.');
}

function openPC() {
  if (!game?.ready || pcMenu?.isOpen) return;
  pcMenu.open();
}

function closePC() {
  pcMenu?.close();
}

async function enterServer(result) {
  if (!result?.server || !result?.player) throw new Error('Resposta de entrada inválida.');
  settings.serverUrl = normalizeServerUrl(settings.serverUrl, network.url);
  settings.playerName = result.player.name || settings.playerName;
  saveSettings(settings);
  network.setUrl(settings.serverUrl);
  network.authenticated = false;
  updateServer(result.server, result.player);
  pcMenu.close();
  network.connect({
    code: result.server.code,
    playerId: result.player.id,
    token: result.player.token,
  });
  toast(`Entrando na sala ${result.server.code}…`);
}

function setupJoysticks() {
  leftJoystick = new Joystick(byId('left-stick'), (value) => game?.setMoveInput('left', value));
  rightJoystick = new Joystick(byId('right-stick'), (value) => game?.setMoveInput('right', value));
}

function setupFingerButtons() {
  const refresh = (side) => {
    document.querySelectorAll(`.finger-button[data-side="${side}"]`).forEach((button) => {
      const normalized = side === 'left' ? 'L' : 'R';
      button.setAttribute('aria-pressed', String(Boolean(game?.fingerState[normalized][button.dataset.finger])));
    });
  };
  document.querySelectorAll('.finger-button').forEach((button) => {
    button.addEventListener('click', () => {
      if (!game || settings.mode !== 'two') return;
      const side = button.dataset.side;
      const finger = Number(button.dataset.finger);
      const closed = button.getAttribute('aria-pressed') !== 'true';
      game.setFinger(side, finger, closed);
      button.setAttribute('aria-pressed', String(closed));
      refresh(side);
    });
  });
  document.querySelectorAll('[data-hand-action]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!game || settings.mode !== 'two') return;
      const side = button.dataset.side;
      game.setHandAction(side, button.dataset.handAction);
      refresh(side);
    });
  });
}

function setupLayoutDragging() {
  document.querySelectorAll('[data-layout-key]').forEach((element) => {
    let drag = null;
    element.addEventListener('pointerdown', (event) => {
      if (!layoutEditing) return;
      event.preventDefault();
      event.stopPropagation();
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: parseFloat(element.style.left) || 0, top: parseFloat(element.style.top) || 0 };
      element.setPointerCapture?.(event.pointerId);
    });
    element.addEventListener('pointermove', (event) => {
      if (!drag || drag.id !== event.pointerId) return;
      event.preventDefault();
      const rect = byId('app').getBoundingClientRect();
      const left = Math.max(2, Math.min(95, drag.left + ((event.clientX - drag.x) / rect.width) * 100));
      const top = Math.max(5, Math.min(95, drag.top + ((event.clientY - drag.y) / rect.height) * 100));
      element.style.left = `${left}%`;
      element.style.top = `${top}%`;
      settings.layout[element.dataset.layoutKey] = { x: left / 100, y: top / 100 };
    });
    const stop = (event) => {
      if (drag?.id === event.pointerId) drag = null;
    };
    element.addEventListener('pointerup', stop);
    element.addEventListener('pointercancel', stop);
  });
}

function setupLook() {
  const canvas = byId('game-canvas');
  canvas.addEventListener('pointerdown', (event) => {
    if (!settings.dragLook || game?.menuOpen || event.button > 0) return;
    lookPointer = event.pointerId;
    lookLast = { x: event.clientX, y: event.clientY };
    canvas.setPointerCapture?.(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (lookPointer !== event.pointerId) return;
    game?.look(event.clientX - lookLast.x, event.clientY - lookLast.y);
    lookLast = { x: event.clientX, y: event.clientY };
  });
  const stop = (event) => {
    if (lookPointer === event.pointerId) lookPointer = null;
  };
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
}

function setupUI() {
  setupJoysticks();
  setupFingerButtons();
  setupLayoutDragging();
  setupLook();
  applyLayout();
  applySettings(settings, { persist: false });

  byId('settings-button').addEventListener('click', openSettings);
  byId('close-settings').addEventListener('click', closeSettings);
  byId('save-settings').addEventListener('click', () => {
    applySettings(syncSettingsFromForm());
    layoutEditing = false;
    byId('layout-help').classList.add('hidden');
    byId('layout-edit').textContent = 'Editar posição dos botões';
    updateModeUI();
    toast('Configurações e layout salvos.');
  });
  byId('mode-select').addEventListener('change', () => applySettings(syncSettingsFromForm()));
  byId('sensitivity').addEventListener('input', () => {
    byId('sensitivity-value').value = Number(byId('sensitivity').value).toFixed(1).replace('.', ',');
  });
  byId('snap-angle').addEventListener('input', () => {
    byId('snap-angle-value').value = `${byId('snap-angle').value}°`;
  });
  byId('layout-edit').addEventListener('click', () => {
    layoutEditing = !layoutEditing;
    byId('layout-help').classList.toggle('hidden', !layoutEditing);
    byId('layout-edit').textContent = layoutEditing ? 'Cancelar edição' : 'Editar posição dos botões';
    updateModeUI();
  });
  byId('respawn-button').addEventListener('click', () => game?.respawn());
  byId('turn-left').addEventListener('click', () => game?.snapTurn(-1));
  byId('turn-right').addEventListener('click', () => game?.snapTurn(1));
  byId('interact-button').addEventListener('click', openPC);
  byId('voice-button').addEventListener('click', toggleVoice);
  byId('voice-enabled').addEventListener('change', async (event) => {
    if (event.target.checked !== Boolean(voice?.enabled)) await toggleVoice();
  });
  byId('chat-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = byId('chat-input');
    if (!input.value.trim()) return;
    if (!network.sendChat(input.value.trim())) toast('Entre em uma sala para usar o chat.', true);
    else input.value = '';
  });

  window.addEventListener('keydown', (event) => {
    if (pcMenu?.isOpen && pcMenu.handleKey(event)) return;
    if (event.key === 'Escape' && settingsOpen) {
      closeSettings();
      return;
    }
    if ((event.key === 'e' || event.key === 'E') && !event.repeat && game?.pcNear && !settingsOpen) {
      openPC();
      return;
    }
    if (!game?.menuOpen) game?.keys.add(event.code);
  });
  window.addEventListener('keyup', (event) => game?.keys.delete(event.code));
  window.addEventListener('blur', () => game?.keys.clear());

  globalThis.GillaAndroidBack = () => {
    if (pcMenu?.isOpen) { closePC(); return true; }
    if (settingsOpen) { closeSettings(); return true; }
    return false;
  };
}

async function boot() {
  const webUrl = globalThis.location?.protocol === 'http:' || globalThis.location?.protocol === 'https:' ? globalThis.location.origin : '';
  network = new GameNetwork({ url: normalizeServerUrl(settings.serverUrl, webUrl) });
  voice = new VoiceChat({
    network,
    onStatus: (message) => { byId('voice-button').title = message; },
    onLevel: () => {},
  });
  pcMenu = new PCMenu({
    network,
    settings,
    callbacks: {
      onOpen: () => {
        game?.setMenuOpen(true);
        updateModeUI();
      },
      onClose: () => {
        game?.setMenuOpen(settingsOpen);
        updateModeUI();
      },
      onColor: (color) => {
        settings.color = color;
        saveSettings(settings);
        game?.setColor(color);
      },
      onSettings: (next) => {
        const wantsVoice = Boolean(next.voiceEnabled);
        applySettings(next);
        if (wantsVoice !== Boolean(voice?.enabled)) toggleVoice();
      },
      onLayout: () => {
        pcMenu.close();
        openSettings();
        layoutEditing = true;
        byId('layout-help').classList.remove('hidden');
        updateModeUI();
      },
      onEnterServer: enterServer,
      onToast: toast,
      onError: (error) => toast(error.message || error, true),
    },
  });
  game = new GillaGame({
    canvas: byId('game-canvas'),
    network,
    settings,
    callbacks: {
      onLoading: (message) => { if (message) byId('loading-message').textContent = message; },
      onReady: () => {
        byId('loading').classList.add('hidden');
        globalThis.GillaReady = true;
      },
      onServer: updateServer,
      onChat: addChat,
      onStatus: (message) => { byId('voice-button').title = message; },
      onError: (error) => toast(error.message || error, true),
      onAudio: (samples) => voice.play(samples),
      onDisconnect: () => { network.authenticated = false; },
      onPCProximity: (near) => {
        byId('interact-button').classList.toggle('hidden', !near || pcMenu.isOpen || settingsOpen);
        byId('interaction-hint').classList.toggle('hidden', !near || pcMenu.isOpen || settingsOpen);
      },
      onTimer: (seconds) => {
        byId('timer').textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
      },
    },
  });
  setupUI();
  await game.init();
  globalThis.Gilla = {
    game,
    network,
    voice,
    pcMenu,
    settings,
    openPC,
    closePC,
    getState: () => game.getDebugState(),
  };
}

boot().catch((error) => {
  console.error(error);
  byId('loading').classList.remove('hidden');
  byId('loading').querySelector('h1').textContent = 'Não foi possível iniciar o jogo';
  byId('loading-message').textContent = error.message || String(error);
  globalThis.GillaBootError = error.message || String(error);
});
