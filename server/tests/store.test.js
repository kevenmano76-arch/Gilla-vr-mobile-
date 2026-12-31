import test from 'node:test';
import assert from 'node:assert/strict';
import { GameServerStore, StoreError } from '../src/store.js';
import { createApiServer } from '../src/http.js';

test('cria servidor público e lista sem expor dados sensíveis', () => {
  const store = new GameServerStore();
  const created = store.createServer({ name: 'Lobby Teste', maxPlayers: 10 });
  assert.equal(created.server.playerCount, 1);
  assert.equal(created.server.maxPlayers, 10);
  assert.equal(created.server.isPrivate, false);
  assert.equal(store.listPublicServers().length, 1);
  assert.equal('passwordHash' in created.server, false);
});

test('servidor privado exige a senha correta', () => {
  const store = new GameServerStore();
  const created = store.createServer({
    name: 'Privado',
    isPrivate: true,
    password: 'segredo',
  });
  assert.equal(store.listPublicServers().length, 0);
  assert.throws(
    () => store.joinServer(created.server.code, { password: 'errada' }),
    (error) => error instanceof StoreError && error.status === 403,
  );
  const joined = store.joinServer(created.server.code, {
    playerName: 'Jogador',
    password: 'segredo',
  });
  assert.equal(joined.server.playerCount, 2);
});

test('respeita o limite máximo de 10 jogadores', () => {
  const store = new GameServerStore();
  const created = store.createServer({ name: 'Cheio', maxPlayers: 2 });
  store.joinServer(created.server.code, { playerName: 'Dois' });
  assert.throws(
    () => store.joinServer(created.server.code, { playerName: 'Três' }),
    (error) => error instanceof StoreError && error.status === 409,
  );
  assert.throws(
    () => store.createServer({ name: 'Inválido', maxPlayers: 11 }),
    (error) => error instanceof StoreError && error.status === 400,
  );
});

test('API HTTP cria e lista servidores', async (t) => {
  const server = createApiServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  const createdResponse = await fetch(`${base}/api/servers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'API Teste', maxPlayers: 10 }),
  });
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  assert.match(created.server.code, /^[A-Z2-9]{6}$/);

  const listResponse = await fetch(`${base}/api/servers`);
  const list = await listResponse.json();
  assert.equal(list.servers.length, 1);
  assert.equal(list.servers[0].name, 'API Teste');
});
