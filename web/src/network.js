import { normalizeServerUrl } from './settings.js';

function asWebSocketUrl(value) {
  const normalized = normalizeServerUrl(value);
  if (!normalized) return '';
  if (normalized.startsWith('wss://') || normalized.startsWith('ws://')) return normalized;
  return normalized.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
}

export class GameNetwork {
  constructor({ url = '', handlers = {} } = {}) {
    this.url = normalizeServerUrl(url);
    this.handlers = handlers;
    this.socket = null;
    this.auth = null;
    this.connected = false;
    this.manualClose = false;
  }

  setUrl(url) {
    this.url = normalizeServerUrl(url);
  }

  async request(path, options = {}) {
    const base = normalizeServerUrl(this.url);
    if (!base) throw new Error('Informe o endereço do servidor.');
    const response = await fetch(`${base.replace(/\/$/, '')}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    });
    let payload = {};
    try { payload = await response.json(); } catch { payload = { error: 'Resposta inválida do servidor.' }; }
    if (!response.ok) throw new Error(payload.error || `Servidor respondeu ${response.status}.`);
    return payload;
  }

  listServers() { return this.request('/api/servers'); }

  createServer(data) {
    return this.request('/api/servers', { method: 'POST', body: JSON.stringify(data) });
  }

  joinServer(code, data) {
    return this.request(`/api/servers/${encodeURIComponent(code)}/join`, {
      method: 'POST', body: JSON.stringify(data),
    });
  }

  connect(auth) {
    this.auth = auth;
    this.manualClose = false;
    const socketUrl = asWebSocketUrl(this.url);
    if (!socketUrl) throw new Error('Informe o endereço do servidor antes de entrar.');
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      this.socket.close();
    }
    this.socket = new WebSocket(`${socketUrl.replace(/\/$/, '')}/ws`);
    this.socket.addEventListener('open', () => {
      this.connected = true;
      this.handlers.onStatus?.('Conectando à sala…');
      this.socket.send(JSON.stringify({ type: 'authenticate', ...auth }));
    });
    this.socket.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') {
        this.handlers.onAudio?.(new Int16Array(event.data));
        return;
      }
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      this.handleMessage(message);
    });
    this.socket.addEventListener('close', () => {
      this.connected = false;
      this.handlers.onStatus?.(this.manualClose ? 'Desconectado.' : 'Conexão encerrada.');
      this.handlers.onDisconnect?.();
    });
    this.socket.addEventListener('error', () => {
      this.handlers.onStatus?.('Não foi possível conectar ao servidor.');
    });
    return this.socket;
  }

  handleMessage(message) {
    switch (message.type) {
      case 'welcome':
        this.handlers.onWelcome?.(message);
        this.handlers.onStatus?.(`Entrado em ${message.server?.code || this.auth?.code}.`);
        break;
      case 'player-joined':
        this.handlers.onPlayerJoined?.(message.player);
        break;
      case 'player-left':
        this.handlers.onPlayerLeft?.(message.playerId);
        break;
      case 'state':
        this.handlers.onState?.(message);
        break;
      case 'chat':
        this.handlers.onChat?.(message);
        break;
      case 'voice':
        this.handlers.onVoice?.(message);
        break;
      case 'error':
        this.handlers.onError?.(new Error(message.error || 'Erro do servidor.'));
        break;
      default:
        break;
    }
  }

  send(message) {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  sendState(state) { return this.send({ type: 'state', state }); }
  sendChat(text) { return this.send({ type: 'chat', text: String(text || '').slice(0, 240) }); }
  sendVoice(level, active) { return this.send({ type: 'voice', level: Number(level) || 0, active: Boolean(active) }); }

  sendAudio(samples) {
    if (this.socket?.readyState !== WebSocket.OPEN || !samples?.length) return false;
    this.socket.send(samples.buffer);
    return true;
  }

  disconnect() {
    this.manualClose = true;
    this.socket?.close();
    this.socket = null;
    this.connected = false;
  }
}
