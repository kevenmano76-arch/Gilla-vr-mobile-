import { test, expect } from '@playwright/test';

test('carrega os GLBs e alterna os controles sem erros de JavaScript', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('#loading')).toBeHidden({ timeout: 60000 });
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
