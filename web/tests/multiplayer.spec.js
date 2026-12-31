import { test, expect } from '@playwright/test';

async function boot(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.waitForFunction(() => window.GillaReady || window.GillaBootError, null, { timeout: 60000 });
  await expect(page.locator('#loading')).toBeHidden({ timeout: 10000 });
  return errors;
}

test('dois clientes sincronizam avatar remoto e chat', async ({ browser }) => {
  const firstContext = await browser.newContext();
  const secondContext = await browser.newContext();
  const first = await firstContext.newPage();
  const second = await secondContext.newPage();
  try {
    const firstErrors = await boot(first);
    const secondErrors = await boot(second);
    const created = await first.evaluate(async () => {
      const response = await fetch('/api/servers', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `Multiplayer ${Date.now()}`, maxPlayers: 10 }),
      });
      return response.json();
    });
    await first.evaluate((auth) => window.Gilla.network.connect(auth), {
      code: created.server.code, playerId: created.player.id, token: created.player.token,
    });
    await expect.poll(() => first.evaluate(() => window.Gilla.network.authenticated), { timeout: 15000 }).toBe(true);

    const joined = await second.evaluate(async (code) => {
      const response = await fetch(`/api/servers/${code}/join`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerName: 'Segundo' }),
      });
      return response.json();
    }, created.server.code);
    await second.evaluate((auth) => window.Gilla.network.connect(auth), {
      code: joined.server.code, playerId: joined.player.id, token: joined.player.token,
    });
    await expect.poll(() => second.evaluate(() => window.Gilla.network.authenticated), { timeout: 15000 }).toBe(true);
    await expect.poll(() => first.evaluate(() => window.Gilla.game.remotePlayers.size), { timeout: 15000 }).toBe(1);
    await expect.poll(() => second.evaluate(() => window.Gilla.game.remotePlayers.size), { timeout: 15000 }).toBe(1);

    const remoteHasModel = await first.evaluate(() => {
      const remote = [...window.Gilla.game.remotePlayers.values()][0];
      let skinned = false;
      remote?.avatar.model.traverse((object) => { if (object.isSkinnedMesh) skinned = true; });
      return Boolean(skinned && remote.avatar.wrapper.visible);
    });
    expect(remoteHasModel).toBe(true);

    await second.evaluate(() => window.Gilla.network.sendState({
      position: [2, 0, 2], yaw: 0.5, color: '#22c55e', moving: true, fingers: {},
    }));
    await expect.poll(() => first.evaluate(() => {
      const remote = [...window.Gilla.game.remotePlayers.values()][0];
      return remote?.target.x;
    })).toBe(2);

    await second.evaluate(() => window.Gilla.network.sendChat('mensagem entre clientes'));
    await expect(first.locator('#chat-messages')).toContainText('mensagem entre clientes');
    expect(firstErrors).toEqual([]);
    expect(secondErrors).toEqual([]);
  } finally {
    await firstContext.close();
    await secondContext.close();
  }
});
