import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createApiServer } from '../src/http.js';
import { GameServerStore } from '../src/store.js';
import { attachRealtime } from '../src/realtime.js';

function messageOnce(socket) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Tempo esgotado esperando WebSocket.')), 3000);
    socket.once('message', (data) => {
      clearTimeout(timer);
      resolve(JSON.parse(data.toString()));
    });
    socket.once('error', reject);
  });
}

async function openSocket(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  return socket;
}

test('WebSocket autentica, sincroniza estado e relay de chat', async (t) => {
  const store = new GameServerStore();
  const server = createApiServer(store);
  const realtime = attachRealtime(server, store);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const sockets = [];
  t.after(async () => {
    sockets.forEach((socket) => socket.close());
    realtime.close();
    await new Promise((resolve) => server.close(resolve));
  });

  const createdResponse = await fetch(`${base}/api/servers`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Tempo real', maxPlayers: 10 }),
  });
  const created = await createdResponse.json();
  const first = await openSocket(`ws://127.0.0.1:${port}/ws`);
  sockets.push(first);
  const welcomePromise = messageOnce(first);
  first.send(JSON.stringify({ type: 'authenticate', code: created.server.code, playerId: created.player.id, token: created.player.token }));
  const welcome = await welcomePromise;
  assert.equal(welcome.type, 'welcome');
  assert.equal(welcome.server.code, created.server.code);

  const joinedResponse = await fetch(`${base}/api/servers/${created.server.code}/join`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerName: 'Dois' }),
  });
  const joined = await joinedResponse.json();
  const second = await openSocket(`ws://127.0.0.1:${port}/ws`);
  sockets.push(second);
  const joinedPromise = messageOnce(first);
  const secondWelcomePromise = messageOnce(second);
  second.send(JSON.stringify({ type: 'authenticate', code: created.server.code, playerId: joined.player.id, token: joined.player.token }));
  assert.equal((await joinedPromise).type, 'player-joined');
  assert.equal((await secondWelcomePromise).type, 'welcome');

  const statePromise = messageOnce(first);
  second.send(JSON.stringify({ type: 'state', state: { position: [1, 2, 3], yaw: 1, color: '#22c55e' } }));
  const state = await statePromise;
  assert.equal(state.type, 'state');
  assert.deepEqual(state.state.position, [1, 2, 3]);

  const chatPromise = messageOnce(first);
  second.send(JSON.stringify({ type: 'chat', text: 'Olá' }));
  const chat = await chatPromise;
  assert.equal(chat.type, 'chat');
  assert.equal(chat.text, 'Olá');
  assert.equal(chat.player.name, 'Dois');
});
