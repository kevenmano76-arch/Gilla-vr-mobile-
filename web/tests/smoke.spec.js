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
