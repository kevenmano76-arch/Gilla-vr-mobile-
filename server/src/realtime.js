import { WebSocketServer } from 'ws';

function send(socket, payload) {
  if (socket.readyState === 1) socket.send(JSON.stringify(payload));
}

function publicPlayer(player) {
  return { id: player.id, name: player.name, joinedAt: player.joinedAt };
}

function cleanState(state) {
  const source = state && typeof state === 'object' ? state : {};
  const position = Array.isArray(source.position) ? source.position.slice(0, 3).map(Number) : [0, 0, 0];
  while (position.length < 3) position.push(0);
  return {
    position: position.map((value) => Number.isFinite(value) ? Math.max(-10000, Math.min(10000, value)) : 0),
    yaw: Number.isFinite(Number(source.yaw)) ? Number(source.yaw) : 0,
    pitch: Number.isFinite(Number(source.pitch)) ? Math.max(-1.5, Math.min(1.5, Number(source.pitch))) : 0,
    color: /^#[0-9a-f]{6}$/i.test(source.color) ? source.color : '#8b5cf6',
    moving: Boolean(source.moving),
    fingers: source.fingers && typeof source.fingers === 'object' ? source.fingers : {},
  };
}

export function attachRealtime(server, store) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const rooms = new Map();
  const states = new Map();

  function roomFor(code, create = false) {
    if (!rooms.has(code) && create) rooms.set(code, new Set());
    return rooms.get(code);
  }

  function broadcast(code, payload, except = null) {
    const room = roomFor(code);
    if (!room) return;
    const data = JSON.stringify(payload);
    for (const socket of room) {
      if (socket !== except && socket.readyState === 1) socket.send(data);
    }
  }

  function removeSocket(socket) {
    if (!socket.player) return;
    const { code, player } = socket;
    const room = roomFor(code);
    room?.delete(socket);
    states.get(code)?.delete(player.id);
    socket.player = null;
    try {
      store.leaveServer(code, player.id, player.token);
    } catch {
      // The HTTP leave endpoint may already have removed this player.
    }
    broadcast(code, { type: 'player-left', playerId: player.id });
    if (room?.size === 0) {
      rooms.delete(code);
      states.delete(code);
    }
  }

  wss.on('connection', (socket) => {
    socket.isAlive = true;
    socket.player = null;
    socket.on('pong', () => { socket.isAlive = true; });

    socket.on('message', (data, isBinary) => {
      if (isBinary) {
        if (!socket.player || data.length > 16384) return;
        const room = roomFor(socket.code);
        if (!room) return;
        for (const peer of room) {
          if (peer !== socket && peer.readyState === 1) peer.send(data, { binary: true });
        }
        return;
      }

      let message;
      try { message = JSON.parse(data.toString()); } catch { return; }
      if (!message || typeof message.type !== 'string') return;

      if (message.type === 'authenticate') {
        if (socket.player) {
          send(socket, { type: 'error', error: 'Este socket já está autenticado.' });
          return;
        }
        try {
          const code = String(message.code || '').trim().toUpperCase();
          const { server, player } = store.authorizePlayer(code, message.playerId, message.token);
          socket.code = code;
          socket.player = player;
          const room = roomFor(code, true);
          room.add(socket);
          if (!states.has(code)) states.set(code, new Map());
          const knownStates = states.get(code);
          for (const other of room) {
            if (other === socket || !other.player) continue;
            if (knownStates.has(other.player.id)) {
              send(socket, { type: 'state', playerId: other.player.id, state: knownStates.get(other.player.id) });
            }
          }
          send(socket, {
            type: 'welcome',
            server: store.getPublicServer(code),
            player: publicPlayer(player),
            players: [...server.players.values()].map(publicPlayer),
            states: Object.fromEntries(knownStates),
          });
          broadcast(code, { type: 'player-joined', player: publicPlayer(player) }, socket);
        } catch (error) {
          send(socket, { type: 'error', error: error.message || 'Não foi possível entrar.' });
          socket.close(4001, 'authentication failed');
        }
        return;
      }

      if (!socket.player) {
        send(socket, { type: 'error', error: 'Autentique-se antes de usar a sala.' });
        return;
      }

      switch (message.type) {
        case 'state': {
          const state = cleanState(message.state);
          states.get(socket.code)?.set(socket.player.id, state);
          broadcast(socket.code, {
            type: 'state', playerId: socket.player.id, state,
          }, socket);
          break;
        }
        case 'chat': {
          const text = String(message.text || '').trim().slice(0, 240);
          if (!text) return;
          broadcast(socket.code, {
            type: 'chat', player: publicPlayer(socket.player), text,
          });
          break;
        }
        case 'voice': {
          const level = Math.max(0, Math.min(1, Number(message.level) || 0));
          broadcast(socket.code, {
            type: 'voice', playerId: socket.player.id, level, active: Boolean(message.active),
          }, socket);
          break;
        }
        case 'leave':
          removeSocket(socket);
          socket.close(1000, 'left');
          break;
        default:
          break;
      }
    });

    socket.on('close', () => removeSocket(socket));
    socket.on('error', () => removeSocket(socket));
  });

  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (socket.isAlive === false) {
        socket.terminate();
        continue;
      }
      socket.isAlive = false;
      socket.ping();
    }
  }, 30000);
  wss.on('close', () => clearInterval(heartbeat));
  return wss;
}
