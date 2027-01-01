import { normalizeServerUrl } from './settings.js';

function baseUrl(value) {
  return normalizeServerUrl(value, '')
    .replace(/\/ws\/?$/i, '')
    .replace(/\/+$/, '');
}

export function asHttpUrl(value) {
  const normalized = baseUrl(value);
  if (!normalized) return '';
  return normalized.replace(/^ws:/i, 'http:').replace(/^wss:/i, 'https:');
}

export function asWebSocketUrl(value) {
  const normalized = baseUrl(value);
  if (!normalized) return '';
  if (/^wss?:\/\//i.test(normalized)) return normalized;
  return normalized.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
}

export class GameNetwork {
  constructor({ url = '', handlers = {} } = {}) {
    this.url = normalizeServerUrl(url, '');
    this.handlers = handlers;
    this.socket = null;
    this.auth = null;
    this.connected = false;
    this.authenticated = false;
    this.manualClose = false;
    this.connectionId = 0;
  }

  setUrl(url) {
    const next = normalizeServerUrl(url, '');
    if (next === this.url) return;
    this.url = next;
    this.auth = null;
    this.connected = false;
    this.authenticated = false;
    // Ignore the old socket's close event after changing servers. A subsequent
    // connect() creates a fresh connection id and authentication exchange.
    this.connectionId += 1;
    const previous = this.socket;
    this.socket = null;
    previous?.close();
  }

  async request(path, options = {}) {
    const base = asHttpUrl(this.url);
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
    if (!auth?.code || !auth?.playerId || !auth?.token) {
      throw new Error('Dados de autenticação incompletos.');
    }
    const socketUrl = asWebSocketUrl(this.url);
    if (!socketUrl) throw new Error('Informe o endereço do servidor antes de entrar.');
    this.auth = auth;
    this.manualClose = false;
    this.connected = false;
    this.authenticated = false;
    const connectionId = ++this.connectionId;
    const previous = this.socket;
    if (previous && (previous.readyState === WebSocket.OPEN || previous.readyState === WebSocket.CONNECTING)) {
      previous.close();
    }
    const socket = new WebSocket(`${socketUrl.replace(/\/$/, '')}/ws`);
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    const isCurrent = () => this.socket === socket && this.connectionId === connectionId;
    socket.addEventListener('open', () => {
      if (!isCurrent()) return;
      this.connected = true;
      this.handlers.onStatus?.('Conectando à sala…');
      socket.send(JSON.stringify({ type: 'authenticate', ...auth }));
    });
    socket.addEventListener('message', (event) => {
      if (!isCurrent()) return;
      if (typeof event.data !== 'string') {
        if (typeof Blob !== 'undefined' && event.data instanceof Blob) {
          event.data.arrayBuffer().then((buffer) => {
            if (isCurrent()) this.handlers.onAudio?.(new Int16Array(buffer));
          }).catch(() => {});
        } else if (event.data) {
          this.handlers.onAudio?.(new Int16Array(event.data));
        }
        return;
      }
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message.type === 'welcome') this.authenticated = true;
      this.handleMessage(message);
    });
    socket.addEventListener('close', () => {
      if (!isCurrent()) return;
      this.connected = false;
      this.authenticated = false;
      this.handlers.onStatus?.(this.manualClose ? 'Desconectado.' : 'Conexão encerrada.');
      this.handlers.onDisconnect?.();
    });
    socket.addEventListener('error', () => {
      if (!isCurrent()) return;
      this.authenticated = false;
      this.handlers.onStatus?.('Não foi possível conectar ao servidor.');
    });
    return socket;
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
        this.authenticated = false;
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

  sendState(state) { return this.authenticated && this.send({ type: 'state', state }); }
  sendChat(text) { return this.authenticated && this.send({ type: 'chat', text: String(text || '').slice(0, 240) }); }
  sendVoice(level, active) { return this.authenticated && this.send({ type: 'voice', level: Number(level) || 0, active: Boolean(active) }); }

  sendAudio(samples) {
    if (!this.authenticated || this.socket?.readyState !== WebSocket.OPEN || !samples?.length) return false;
    const buffer = samples.buffer.slice(samples.byteOffset, samples.byteOffset + samples.byteLength);
    this.socket.send(buffer);
    return true;
  }

  disconnect() {
    this.manualClose = true;
    this.connectionId += 1;
    const socket = this.socket;
    this.socket = null;
    this.connected = false;
    this.authenticated = false;
    socket?.close();
  }
}
