import {
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class StoreError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function makeToken() {
  return randomBytes(32).toString('hex');
}

function hashPassword(password, salt) {
  return scryptSync(String(password), salt, 64).toString('hex');
}

function serverDTO(server) {
  return {
    id: server.id,
    code: server.code,
    name: server.name,
    isPrivate: server.isPrivate,
    maxPlayers: server.maxPlayers,
    playerCount: server.players.size,
    status: server.status,
    createdAt: server.createdAt,
    startedAt: server.startedAt,
  };
}

export class GameServerStore {
  constructor() {
    this.servers = new Map();
  }

  createServer({
    name,
    isPrivate = false,
    password = '',
    maxPlayers = 10,
    hostName = 'Host',
  } = {}) {
    const cleanName = String(name ?? '').trim();
    if (!cleanName) {
      throw new StoreError(400, 'INVALID_NAME', 'Informe o nome do servidor.');
    }
    if (cleanName.length > 40) {
      throw new StoreError(400, 'INVALID_NAME', 'O nome deve ter no máximo 40 caracteres.');
    }

    const playersLimit = Number(maxPlayers);
    if (!Number.isInteger(playersLimit) || playersLimit < 1 || playersLimit > 10) {
      throw new StoreError(400, 'INVALID_PLAYER_LIMIT', 'O máximo deve ser entre 1 e 10 jogadores.');
    }

    const privateServer = Boolean(isPrivate);
    if (privateServer && !String(password ?? '')) {
      throw new StoreError(400, 'PASSWORD_REQUIRED', 'Servidores privados exigem senha.');
    }

    const code = this._newCode();
    const salt = randomBytes(16).toString('hex');
    const server = {
      id: randomUUID(),
      code,
      name: cleanName,
      isPrivate: privateServer,
      maxPlayers: playersLimit,
      passwordSalt: privateServer ? salt : null,
      passwordHash: privateServer ? hashPassword(password, salt) : null,
      hostId: null,
      players: new Map(),
      status: 'lobby',
      createdAt: new Date().toISOString(),
      startedAt: null,
    };
    this.servers.set(code, server);

    const host = this._addPlayer(server, String(hostName || 'Host').trim() || 'Host');
    server.hostId = host.id;
    return {
      server: serverDTO(server),
      player: this._playerDTO(host),
    };
  }

  listPublicServers() {
    return [...this.servers.values()]
      .filter((server) => !server.isPrivate)
      .map(serverDTO);
  }

  getPublicServer(code) {
    return serverDTO(this._getServer(code));
  }

  joinServer(code, { playerName = 'Player', password = '' } = {}) {
    const server = this._getServer(code);
    if (server.status === 'playing') {
      throw new StoreError(409, 'GAME_ALREADY_STARTED', 'A partida já começou.');
    }
    if (server.players.size >= server.maxPlayers) {
      throw new StoreError(409, 'SERVER_FULL', 'O servidor está cheio.');
    }
    if (server.isPrivate && !this._checkPassword(server, password)) {
      throw new StoreError(403, 'INVALID_PASSWORD', 'Senha incorreta.');
    }

    const cleanName = String(playerName || 'Player').trim().slice(0, 32) || 'Player';
    const player = this._addPlayer(server, cleanName);
    return {
      server: serverDTO(server),
      player: this._playerDTO(player),
    };
  }

  leaveServer(code, playerId, token) {
    const server = this._getServer(code);
    this._authorize(server, playerId, token);
    server.players.delete(playerId);

    if (server.players.size === 0) {
      this.servers.delete(server.code);
      return { server: null };
    }
    if (server.hostId === playerId) {
      server.hostId = server.players.keys().next().value;
    }
    return { server: serverDTO(server) };
  }

  startServer(code, playerId, token) {
    const server = this._getServer(code);
    this._authorize(server, playerId, token);
    if (server.hostId !== playerId) {
      throw new StoreError(403, 'HOST_ONLY', 'Somente o host pode iniciar a partida.');
    }
    server.status = 'playing';
    server.startedAt = new Date().toISOString();
    return { server: serverDTO(server) };
  }

  authorizePlayer(code, playerId, token) {
    const server = this._getServer(code);
    const player = this._authorize(server, playerId, token);
    return { server, player };
  }

  _getServer(code) {
    const normalized = String(code || '').trim().toUpperCase();
    const server = this.servers.get(normalized);
    if (!server) {
      throw new StoreError(404, 'SERVER_NOT_FOUND', 'Servidor não encontrado.');
    }
    return server;
  }

  _newCode() {
    let code;
    do {
      code = Array.from({ length: 6 }, () => {
        const index = randomBytes(1)[0] % CODE_ALPHABET.length;
        return CODE_ALPHABET[index];
      }).join('');
    } while (this.servers.has(code));
    return code;
  }

  _addPlayer(server, name) {
    const player = {
      id: randomUUID(),
      token: makeToken(),
      name,
      joinedAt: new Date().toISOString(),
    };
    server.players.set(player.id, player);
    return player;
  }

  _playerDTO(player) {
    return {
      id: player.id,
      token: player.token,
      name: player.name,
    };
  }

  _checkPassword(server, password) {
    const candidate = Buffer.from(hashPassword(password, server.passwordSalt), 'hex');
    const expected = Buffer.from(server.passwordHash, 'hex');
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
  }

  _authorize(server, playerId, token) {
    const player = server.players.get(playerId);
    if (!player || player.token !== token) {
      throw new StoreError(403, 'INVALID_PLAYER', 'Jogador não autorizado.');
    }
    return player;
  }
}
