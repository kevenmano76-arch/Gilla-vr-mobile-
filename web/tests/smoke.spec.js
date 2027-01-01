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
  const orientation = await page.evaluate(() => {
    const game = window.Gilla.game;
    const alignments = [];
    for (const yaw of [0, 1.2, -2.4]) {
      game.yaw = yaw;
      game.pitch = 0;
      game.avatarYaw = yaw + Math.PI;
      game.updateCamera();
      game.updateLocalAvatar(1);
      game.scene.updateMatrixWorld(true);
      const head = game.localAvatar.bones.head_03.getWorldPosition(game.camera.position.clone());
      const left = game.localAvatar.bones.eye_L_04.getWorldPosition(game.camera.position.clone());
      const right = game.localAvatar.bones.eye_R_05.getWorldPosition(game.camera.position.clone());
      const avatarForward = left.add(right).multiplyScalar(0.5).sub(head);
      avatarForward.y = 0;
      avatarForward.normalize();
      const cameraForward = game.camera.getWorldDirection(game.camera.position.clone());
      cameraForward.y = 0;
      cameraForward.normalize();
      alignments.push(avatarForward.dot(cameraForward));
    }
    game.yaw = 0;
    game.avatarYaw = Math.PI;
    game.updateCamera();
    return Math.min(...alignments);
  });
  expect(orientation).toBeGreaterThan(0.95);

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

test('1.3 Config, layout, luminosidade e Dono funcionam', async ({ page }) => {
  const errors = await boot(page);
  await page.locator('#settings-button').click();
  const brightness = await page.evaluate(() => window.Gilla.settings.brightness);
  await page.locator('#increase-brightness').click();
  expect(await page.evaluate(() => window.Gilla.settings.brightness)).toBeGreaterThan(brightness);
  await page.locator('#owner-button').click();
  expect(await page.evaluate(() => window.Gilla.getState().ownerMode)).toBe(true);
  expect(await page.evaluate(() => window.Gilla.game.playerBody.collisionResponse)).toBe(false);
  expect(await page.evaluate(() => window.Gilla.game.localAvatar.wrapper.visible)).toBe(true);
  expect(await page.evaluate(() => window.Gilla.game.localAvatar.originalMeshes.some((mesh) => mesh.visible))).toBe(true);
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

test('spawn e movimento direto nos dois modos não dependem de impulso da mão', async ({ page }) => {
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
    game.setMoveInput('left', { x: 0, y: 0 });
    game.setMoveInput('right', { x: 0, y: -1 });
  });
  const oneStickBefore = await page.evaluate(() => window.Gilla.getState().position);
  await page.waitForTimeout(450);
  const oneStickAfter = await page.evaluate(() => window.Gilla.getState().position);
  expect(oneStickAfter[2]).toBeLessThan(oneStickBefore[2] - 0.05);

  await page.evaluate(() => {
    const game = window.Gilla.game;
    game.respawn();
    game.yaw = 0;
    game.setMoveInput('left', { x: 0, y: 1 });
    game.setMoveInput('right', { x: 0, y: 0 });
  });
  await page.waitForTimeout(900);
  expect(await page.evaluate(() => window.Gilla.getState().handPushCount)).toBe(0);
  expect(await page.evaluate(() => window.Gilla.getState().lastHandImpulse)).toBeNull();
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

test('Dono move a câmera sem mover o corpo e mantém o macaco visível', async ({ page }) => {
  const errors = await boot(page);
  await page.evaluate(() => {
    const game = window.Gilla.game;
    game.setMenuOpen(false);
    game.setOwnerMode(true, { respawn: false });
    game.setMoveInput('left', { x: 0, y: -1 });
  });
  const before = await page.evaluate(() => window.Gilla.getState());
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => window.Gilla.getState());
  expect(after.ownerMode).toBe(true);
  expect(Math.hypot(
    after.position[0] - before.position[0],
    after.position[1] - before.position[1],
    after.position[2] - before.position[2],
  )).toBeLessThan(0.001);
  expect(Math.hypot(
    after.cameraPosition[0] - before.cameraPosition[0],
    after.cameraPosition[1] - before.cameraPosition[1],
    after.cameraPosition[2] - before.cameraPosition[2],
  )).toBeGreaterThan(0.05);
  expect(after.avatarVisible).toBe(true);
  expect(await page.evaluate(() => window.Gilla.game.localAvatar.originalMeshes.some((mesh) => mesh.visible))).toBe(true);
  await page.evaluate(() => {
    const game = window.Gilla.game;
    game.setMoveInput('left', { x: 0, y: 0 });
    game.setOwnerMode(false, { respawn: false });
  });
  expect(await page.evaluate(() => window.Gilla.game.playerBody.collisionResponse)).toBe(true);
  expect(errors).toEqual([]);
});

test('marcador do PC está no mundo 3D e foto não mostra interface', async ({ page }) => {
  const errors = await boot(page);
  const marker = await page.evaluate(() => {
    const game = window.Gilla.game;
    return {
      exists: Boolean(game.pcMarker),
      visible: Boolean(game.pcMarker?.visible),
      hudButton: Boolean(document.getElementById('interact-button')),
      markerPosition: game.pcMarker?.position.toArray(),
      computerPosition: game.computerPosition?.toArray(),
    };
  });
  expect(marker.exists).toBe(true);
  expect(marker.visible).toBe(true);
  expect(marker.hudButton).toBe(false);
  expect(marker.markerPosition).toHaveLength(3);
  expect(marker.computerPosition).toHaveLength(3);

  const interaction = await page.evaluate(() => {
    const game = window.Gilla.game;
    const marker = game.pcMarker;
    game.camera.position.set(marker.position.x, marker.position.y, marker.position.z + 3);
    game.camera.lookAt(marker.position);
    game.camera.updateMatrixWorld();
    game.scene.updateMatrixWorld(true);
    game.pcNear = true;
    game.menuOpen = false;
    const projected = marker.position.clone().project(game.camera);
    const rect = game.canvas.getBoundingClientRect();
    let requested = false;
    game.callbacks.onPCRequest = () => { requested = true; };
    const hit = game.tryInteractAt(
      rect.left + (projected.x + 1) * rect.width / 2,
      rect.top + (1 - projected.y) * rect.height / 2,
    );
    return { hit, requested };
  });
  expect(interaction.hit).toBe(true);
  expect(interaction.requested).toBe(true);

  await page.locator('#photo-button').click();
  await expect(page.locator('#photo-viewer')).toBeVisible();
  await expect(page.locator('#hud')).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.getElementById('photo-image').naturalWidth)).toBeGreaterThan(0);
  const photo = await page.evaluate(() => {
    const image = document.getElementById('photo-image');
    const canvas = document.getElementById('game-canvas');
    return {
      open: window.Gilla.isPhotoOpen(),
      source: image.src,
      width: image.naturalWidth,
      height: image.naturalHeight,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      objectFit: getComputedStyle(image).objectFit,
    };
  });
  expect(photo.open).toBe(true);
  expect(photo.source.startsWith('data:image/png')).toBe(true);
  expect(photo.width).toBe(photo.canvasWidth);
  expect(photo.height).toBe(photo.canvasHeight);
  expect(photo.objectFit).toBe('contain');
  await page.locator('#photo-viewer').click();
  await expect(page.locator('#photo-viewer')).toBeHidden();
  await expect(page.locator('#hud')).toBeVisible();
  expect(errors).toEqual([]);
});
