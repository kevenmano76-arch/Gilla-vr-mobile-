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
let layoutBackup = null;
let currentServer = null;
let currentPlayer = null;
let toastTimer;
let lookPointer = null;
let lookLast = { x: 0, y: 0 };
let photoOpen = false;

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

function openPhoto() {
  if (!game?.ready || photoOpen) return;
  const photo = game.capturePhoto();
  if (!photo) {
    toast('Não foi possível capturar a foto deste dispositivo.', true);
    return;
  }
  photoOpen = true;
  byId('photo-image').src = photo;
  byId('photo-viewer').classList.remove('hidden');
  document.body.classList.add('photo-open');
  syncMenuState();
}

function closePhoto() {
  if (!photoOpen) return;
  photoOpen = false;
  byId('photo-viewer').classList.add('hidden');
  document.body.classList.remove('photo-open');
  syncMenuState();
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

function syncMenuState() {
  game?.setMenuOpen(photoOpen || settingsOpen || layoutEditing || Boolean(pcMenu?.isOpen));
}

function updateModeUI() {
  const two = settings.mode === 'two';
  const modal = settingsOpen || Boolean(pcMenu?.isOpen);
  byId('right-cluster').classList.toggle('hidden', !two);
  byId('left-hand-controls').classList.toggle('hidden', !two);
  byId('right-hand-controls').classList.toggle('hidden', !two);
  byId('left-stick').classList.toggle('small-joystick', two);
  byId('turn-controls').classList.toggle('hidden', !settings.turnButtons || modal);
  byId('walk-controls').classList.toggle('hidden', Boolean(pcMenu?.isOpen));
  byId('layout-toolbar').classList.toggle('hidden', !layoutEditing);
  document.body.classList.toggle('layout-editing', layoutEditing);
  leftJoystick?.setEnabled(!layoutEditing && !modal);
  rightJoystick?.setEnabled(two && !layoutEditing && !modal);
  document.querySelectorAll('.finger-button, [data-hand-action]').forEach((button) => {
    button.disabled = !two || layoutEditing || modal;
  });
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
    brightness: Number(byId('brightness').value),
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
  byId('brightness').value = settings.brightness;
  byId('brightness-value').value = settings.brightness.toFixed(1).replace('.', ',');
  byId('owner-button').textContent = settings.ownerMode ? 'Dono: on' : 'Dono';
  byId('owner-button').setAttribute('aria-pressed', String(settings.ownerMode));
  byId('turn-buttons').checked = settings.turnButtons;
  byId('drag-look').checked = settings.dragLook;
  byId('voice-enabled').checked = voice?.enabled || false;
  applyLayout();
  updateModeUI();
}

function startLayoutEditing() {
  if (layoutEditing) return;
  if (pcMenu?.isOpen) pcMenu.close();
  layoutBackup = JSON.parse(JSON.stringify(settings.layout));
  layoutEditing = true;
  settingsOpen = false;
  byId('settings-panel').classList.add('hidden');
  byId('layout-help').classList.add('hidden');
  syncMenuState();
  updateModeUI();
}

function finishLayoutEditing(save) {
  if (!layoutEditing) return;
  if (!save && layoutBackup) settings.layout = layoutBackup;
  layoutBackup = null;
  layoutEditing = false;
  byId('layout-help').classList.add('hidden');
  byId('layout-edit').textContent = 'Editar posição dos botões';
  if (save) applySettings(settings);
  else applyLayout();
  syncMenuState();
  updateModeUI();
}

function openSettings() {
  if (layoutEditing) finishLayoutEditing(false);
  if (pcMenu?.isOpen) pcMenu.close();
  settingsOpen = true;
  byId('settings-panel').classList.remove('hidden');
  syncMenuState();
  updateModeUI();
  byId('mode-select').focus();
}

function closeSettings() {
  if (layoutEditing) finishLayoutEditing(false);
  settingsOpen = false;
  byId('settings-panel').classList.add('hidden');
  byId('layout-help').classList.add('hidden');
  byId('layout-edit').textContent = 'Editar posição dos botões';
  syncMenuState();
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
  if (!game?.ready || photoOpen || pcMenu?.isOpen) return;
  pcMenu.open();
}

function closePC() {
  pcMenu?.close();
}

async function enterServer(result) {
  if (!result?.server || !result?.player) throw new Error('Resposta de entrada inválida.');
  const serverUrl = normalizeServerUrl(settings.serverUrl || network.url, '');
  if (!serverUrl) throw new Error('Informe o endereço HTTP(S) do servidor.');
  settings.serverUrl = serverUrl;
  settings.playerName = result.player.name || settings.playerName;
  saveSettings(settings);
  network.setUrl(serverUrl);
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
  const canUseControls = () => game && settings.mode === 'two' && !layoutEditing && !settingsOpen && !pcMenu?.isOpen;
  const refresh = (side) => {
    document.querySelectorAll(`.finger-button[data-side="${side}"]`).forEach((button) => {
      const normalized = side === 'left' ? 'L' : 'R';
      button.setAttribute('aria-pressed', String(Boolean(game?.fingerState?.[normalized]?.[button.dataset.finger])));
    });
  };
  const activate = (button) => {
    if (!canUseControls() || button.disabled) return;
    const side = button.dataset.side;
    if (button.classList.contains('finger-button')) {
      const finger = Number(button.dataset.finger);
      const closed = button.getAttribute('aria-pressed') !== 'true';
      game.setFinger(side, finger, closed);
      button.setAttribute('aria-pressed', String(closed));
    } else {
      game.setHandAction(side, button.dataset.handAction);
    }
    refresh(side);
  };
  document.querySelectorAll('.finger-button, [data-hand-action]').forEach((button) => {
    // Do not let the cluster/layout gesture or the canvas look handler steal
    // the touch. Click remains the keyboard and accessibility path as well.
    button.addEventListener('pointerdown', (event) => event.stopPropagation());
    button.addEventListener('click', (event) => {
      event.preventDefault();
      activate(button);
    });
  });
}

function setupLayoutDragging() {
  document.querySelectorAll('[data-layout-key]').forEach((element) => {
    const key = element.dataset.layoutKey;
    let drag = null;
    element.addEventListener('pointerdown', (event) => {
      if (!layoutEditing || event.target.closest('button, input, select')) return;
      event.preventDefault();
      event.stopPropagation();
      const value = settings.layout[key] || { x: 0.5, y: 0.5 };
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: value.x * 100, top: value.y * 100 };
      element.classList.add('dragging');
      element.setPointerCapture?.(event.pointerId);
    });
    element.addEventListener('pointermove', (event) => {
      if (!drag || drag.id !== event.pointerId) return;
      event.preventDefault();
      const rect = byId('app').getBoundingClientRect();
      const controlRect = element.getBoundingClientRect();
      const centered = key === 'turnControls';
      const widthPercent = (controlRect.width / Math.max(1, rect.width)) * 100;
      const heightPercent = (controlRect.height / Math.max(1, rect.height)) * 100;
      const minX = centered ? widthPercent / 2 + 1 : 1;
      const maxX = centered ? 99 - widthPercent / 2 : 99 - widthPercent;
      const minY = Math.min(90, heightPercent + 2);
      const left = Math.max(minX, Math.min(maxX, drag.left + ((event.clientX - drag.x) / rect.width) * 100));
      const top = Math.max(minY, Math.min(98, drag.top + ((event.clientY - drag.y) / rect.height) * 100));
      element.style.left = `${left}%`;
      element.style.top = `${top}%`;
      settings.layout[key] = { x: left / 100, y: top / 100 };
    });
    const stop = (event) => {
      if (drag?.id !== event.pointerId) return;
      drag = null;
      element.classList.remove('dragging');
      if (element.hasPointerCapture?.(event.pointerId)) element.releasePointerCapture(event.pointerId);
    };
    element.addEventListener('pointerup', stop);
    element.addEventListener('pointercancel', stop);
    element.addEventListener('lostpointercapture', stop);
  });
}

function setupLook() {
  const canvas = byId('game-canvas');
  let lookStart = null;
  canvas.addEventListener('pointerdown', (event) => {
    if (game?.menuOpen || event.button > 0) return;
    lookPointer = event.pointerId;
    lookLast = { x: event.clientX, y: event.clientY };
    lookStart = { x: event.clientX, y: event.clientY, moved: false };
    canvas.setPointerCapture?.(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (lookPointer !== event.pointerId) return;
    if (lookStart && Math.hypot(event.clientX - lookStart.x, event.clientY - lookStart.y) > 6) {
      lookStart.moved = true;
    }
    game?.look(event.clientX - lookLast.x, event.clientY - lookLast.y);
    lookLast = { x: event.clientX, y: event.clientY };
  });
  const stop = (event) => {
    if (lookPointer !== event.pointerId) return;
    const isTap = event.type === 'pointerup' && lookStart && !lookStart.moved;
    lookPointer = null;
    lookStart = null;
    // A tap on the 3D marker opens the PC; a drag remains look/gesture input.
    if (isTap) game?.tryInteractAt(event.clientX, event.clientY);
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
    toast('Configurações e layout salvos.');
  });
  byId('mode-select').addEventListener('change', () => applySettings(syncSettingsFromForm()));
  byId('sensitivity').addEventListener('input', () => {
    byId('sensitivity-value').value = Number(byId('sensitivity').value).toFixed(1).replace('.', ',');
  });
  byId('snap-angle').addEventListener('input', () => {
    byId('snap-angle-value').value = `${byId('snap-angle').value}°`;
  });
  byId('brightness').addEventListener('input', () => applySettings(syncSettingsFromForm()));
  byId('increase-brightness').addEventListener('click', () => {
    const next = syncSettingsFromForm();
    const brightness = Math.min(2, Math.round((next.brightness + 0.2) * 10) / 10);
    if (brightness === next.brightness) {
      toast('A luminosidade já está no máximo.');
      return;
    }
    next.brightness = brightness;
    applySettings(next);
    toast(`Luminosidade: ${brightness.toFixed(1).replace('.', ',')}.`);
  });
  byId('owner-button').addEventListener('click', () => {
    const next = syncSettingsFromForm();
    next.ownerMode = !next.ownerMode;
    applySettings(next);
    toast(next.ownerMode ? 'Dono ativado: voe como observador; o macaco permanece no lugar.' : 'Dono desativado; controle do personagem restaurado.');
  });
  byId('layout-edit').addEventListener('click', () => {
    if (layoutEditing) finishLayoutEditing(false);
    else startLayoutEditing();
  });
  byId('save-layout').addEventListener('click', () => {
    finishLayoutEditing(true);
    toast('Posição dos controles salva.');
  });
  byId('cancel-layout').addEventListener('click', () => finishLayoutEditing(false));
  byId('respawn-button').addEventListener('click', () => game?.respawn());
  byId('turn-left').addEventListener('click', () => game?.snapTurn(-1));
  byId('turn-right').addEventListener('click', () => game?.snapTurn(1));
  byId('photo-button').addEventListener('click', openPhoto);
  byId('photo-viewer').addEventListener('click', closePhoto);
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
    if (event.key === 'Escape' && photoOpen) {
      closePhoto();
      return;
    }
    if (event.key === 'Escape' && layoutEditing) {
      finishLayoutEditing(false);
      return;
    }
    if (pcMenu?.isOpen && pcMenu.handleKey(event)) return;
    if (event.key === 'Escape' && settingsOpen) {
      closeSettings();
      return;
    }
    if ((event.key === 'e' || event.key === 'E') && !event.repeat && game?.pcNear && !settingsOpen && !photoOpen) {
      openPC();
      return;
    }
    if (!game?.menuOpen) game?.keys.add(event.code);
  });
  window.addEventListener('keyup', (event) => game?.keys.delete(event.code));
  window.addEventListener('blur', () => game?.keys.clear());

  globalThis.GillaAndroidBack = () => {
    if (photoOpen) { closePhoto(); return true; }
    if (layoutEditing) { finishLayoutEditing(false); return true; }
    if (pcMenu?.isOpen) { closePC(); return true; }
    if (settingsOpen) { closeSettings(); return true; }
    return false;
  };
}

async function boot() {
  const hostedUrl = globalThis.location?.protocol === 'http:' || globalThis.location?.protocol === 'https:'
    ? globalThis.location.origin
    : '';
  // appassets is only the APK's bundle origin, never a game-server fallback.
  const webUrl = hostedUrl.includes('appassets.androidplatform.net') ? '' : hostedUrl;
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
        syncMenuState();
        updateModeUI();
      },
      onClose: () => {
        syncMenuState();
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
        startLayoutEditing();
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
      onStatus: (message) => {
        byId('voice-button').title = message;
        if (/PC/i.test(message)) toast(message);
      },
      onError: (error) => toast(error.message || error, true),
      onAudio: (samples) => voice.play(samples),
      onDisconnect: () => { network.authenticated = false; },
      onPCRequest: () => openPC(),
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
    openPhoto,
    closePhoto,
    isPhotoOpen: () => photoOpen,
    openSettings,
    closeSettings,
    startLayoutEditing,
    finishLayoutEditing,
    applySettings,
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
