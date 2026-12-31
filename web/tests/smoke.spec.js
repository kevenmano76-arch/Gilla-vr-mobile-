import { test, expect } from '@playwright/test';

async function boot(page) {
  const errors = [];
  page.on('pageerror', (error) => {
    errors.push(error.message);
    console.log('PAGE ERROR:', error.message);
  });
  page.on('console', (message) => {
    if (message.type() === 'error') console.log('BROWSER ERROR:', message.text());
  });
  await page.goto('/');
  await page.waitForFunction(() => window.GillaReady || window.GillaBootError, null, { timeout: 60000 }).catch(() => {});
  console.log('BOOT STATE:', await page.evaluate(() => ({
    ready: window.GillaReady,
    error: window.GillaBootError,
    loading: document.getElementById('loading-message')?.textContent,
  })));
  await expect(page.locator('#loading')).toBeHidden({ timeout: 10000 });
  return errors;
}

test('carrega os GLBs e alterna os controles sem erros de JavaScript', async ({ page }) => {
  const errors = await boot(page);
  await expect(page.locator('#game-canvas')).toBeVisible();
  const state = await page.evaluate(() => window.Gilla?.getState());
  expect(state.ready).toBe(true);
  expect(state.colliders).toBeGreaterThan(0);
  expect(state.localHandMeshes).toBeGreaterThan(0);

  await page.locator('#settings-button').click();
  await page.locator('#mode-select').selectOption('two');
  await expect(page.locator('#right-cluster')).toBeVisible();
  await expect(page.locator('#left-hand-controls')).toBeVisible();
  await expect(page.locator('#right-hand-controls')).toBeVisible();
  await page.locator('#save-settings').click();
  await page.locator('#close-settings').click();

  await page.locator('#settings-button').click();
  await page.locator('#mode-select').selectOption('one');
  await page.locator('#save-settings').click();
  await page.locator('#close-settings').click();
  await expect(page.locator('#right-cluster')).toBeHidden();
  await expect(page.locator('#left-hand-controls')).toBeHidden();

  await page.evaluate(() => window.Gilla.openPC());
  await expect(page.locator('#pc-menu')).toBeVisible();
  await expect(page.locator('#walk-controls')).toBeHidden();
  await expect(page.locator('[data-tab="enter"]')).toBeVisible();
  await expect(page.locator('[data-tab="color"]')).toBeVisible();
  await expect(page.locator('[data-tab="config"]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('1.2 Config, layout, luminosidade e Dono funcionam', async ({ page }) => {
  const errors = await boot(page);
  await page.locator('#settings-button').click();
  const brightness = await page.evaluate(() => window.Gilla.settings.brightness);
  await page.locator('#increase-brightness').click();
  expect(await page.evaluate(() => window.Gilla.settings.brightness)).toBeGreaterThan(brightness);
  await page.locator('#owner-button').click();
  expect(await page.evaluate(() => window.Gilla.getState().ownerMode)).toBe(true);
  expect(await page.evaluate(() => window.Gilla.game.playerBody.collisionResponse)).toBe(false);
  await page.locator('#owner-button').click();
  expect(await page.evaluate(() => window.Gilla.getState().ownerMode)).toBe(false);

  await page.locator('#layout-edit').click();
  await expect(page.locator('#layout-toolbar')).toBeVisible();
  const before = await page.evaluate(() => ({ ...window.Gilla.settings.layout.leftStick }));
  const stick = await page.locator('#left-stick').boundingBox();
  expect(stick).not.toBeNull();
  await page.mouse.move(stick.x + stick.width / 2, stick.y + stick.height / 2);
  await page.mouse.down();
  await page.mouse.move(stick.x + stick.width / 2 + 45, stick.y + stick.height / 2 - 20, { steps: 5 });
  await page.mouse.up();
  const after = await page.evaluate(() => ({ ...window.Gilla.settings.layout.leftStick }));
  expect(after.x).not.toBe(before.x);
  await page.locator('#save-layout').click();
  await expect(page.locator('#layout-toolbar')).toBeHidden();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('gilla.settings.v1')).layout.leftStick);
  expect(saved.x).toBe(after.x);
  expect(errors).toEqual([]);
});

test('spawn, movimento nos dois modos e impulso da mão funcionam', async ({ page }) => {
  const errors = await boot(page);
  const initial = await page.evaluate(() => window.Gilla.getState());
  expect(initial.respawn[1]).toBeLessThan(1);
  expect(initial.localArmMeshes).toBeGreaterThanOrEqual(2);

  await page.evaluate(() => {
    const game = window.Gilla.game;
    game.respawn();
    game.yaw = 0;
    game.setMoveInput('left', { x: 0, y: -1 });
  });
  const oneBefore = await page.evaluate(() => window.Gilla.getState().position);
  await page.waitForTimeout(450);
  const oneAfter = await page.evaluate(() => window.Gilla.getState().position);
  expect(oneAfter[2]).toBeLessThan(oneBefore[2] - 0.05);
  await page.evaluate(() => window.Gilla.game.setMoveInput('left', { x: 0, y: 0 }));

  await page.locator('#settings-button').click();
  await page.locator('#mode-select').selectOption('two');
  await page.locator('#save-settings').click();
  await page.locator('#close-settings').click();
  await page.evaluate(() => {
    const game = window.Gilla.game;
    game.respawn();
    game.yaw = 0;
    game.setMoveInput('left', { x: 0, y: -1 });
    game.setMoveInput('right', { x: 0, y: -1 });
  });
  const twoBefore = await page.evaluate(() => window.Gilla.getState().position);
  await page.waitForTimeout(450);
  const twoAfter = await page.evaluate(() => window.Gilla.getState().position);
  expect(twoAfter[2]).toBeLessThan(twoBefore[2] - 0.05);

  await page.evaluate(() => {
    const game = window.Gilla.game;
    game.respawn();
    game.yaw = 0;
    game.setMoveInput('left', { x: 0, y: 1 });
    game.setMoveInput('right', { x: 0, y: 0 });
  });
  await expect.poll(() => page.evaluate(() => window.Gilla.getState().handPushCount), { timeout: 6000 }).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.Gilla.getState().lastHandImpulse.deltaVelocity)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.Gilla.game.localArmMeshes.every((arm) => arm.mesh.visible))).toBe(true);
  expect(errors).toEqual([]);
});

test('dedos, cor com Enter, servidor e chat funcionam', async ({ page }) => {
  const errors = await boot(page);
  await page.locator('#settings-button').click();
  await page.locator('#mode-select').selectOption('two');
  await page.locator('#save-settings').click();
  await page.locator('#close-settings').click();

  const finger = page.locator('.finger-button[data-side="left"][data-finger="1"]');
  await finger.click();
  await expect(finger).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.Gilla.game.fingerState.L[1])).toBe(1);
  await finger.click();
  await expect(finger).toHaveAttribute('aria-pressed', 'false');

  await page.evaluate(() => window.Gilla.openPC());
  await page.locator('[data-tab="color"]').click();
  const originalColor = await page.evaluate(() => window.Gilla.settings.color);
  const newColor = originalColor === '#22c55e' ? '#ef4444' : '#22c55e';
  await page.locator(`[data-color="${newColor}"]`).click();
  expect(await page.evaluate(() => window.Gilla.settings.color)).toBe(originalColor);
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.Gilla.settings.color)).toBe(newColor);

  await page.locator('[data-tab="enter"]').click();
  await page.locator('#pc-server-url').fill('http://127.0.0.1:8080');
  await page.locator('#pc-player-name').fill('Teste CI');
  await page.locator('#pc-server-name').fill(`Sala CI ${Date.now()}`);
  await page.locator('#pc-max').fill('10');
  await page.locator('#pc-visibility').selectOption('public');
  await page.locator('[data-action="create"]').click();
  await page.waitForFunction(() => window.Gilla.network.authenticated === true, null, { timeout: 15000 });
  const code = await page.locator('#server-code').textContent();
  expect(code).toMatch(/^[A-Z0-9]{6}$/);
  await expect(page.locator('#chat-code')).toHaveText(code);

  await page.locator('#chat-input').fill('teste de chat');
  await page.locator('#chat-form button').click();
  await expect(page.locator('#chat-messages')).toContainText('teste de chat');
  expect(errors).toEqual([]);
});
