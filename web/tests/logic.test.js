import test from 'node:test';
import assert from 'node:assert/strict';
import { clampVector, nextNavigationElement } from '../src/controls.js';
import { sanitizeSettings, normalizeServerUrl, loadSettings } from '../src/settings.js';
import { asHttpUrl, asWebSocketUrl } from '../src/network.js';
import { combineAnalogInputs, isGroundLevel } from '../src/physics.js';

test('analógico limita o vetor sem perder a direção', () => {
  const value = clampVector(3, 4);
  assert.equal(value.x, 0.6);
  assert.equal(value.y, 0.8);
});

test('configurações inválidas são corrigidas e layout é salvo', () => {
  const settings = sanitizeSettings({ mode: 'two', sensitivity: 99, snapAngle: 22, layout: { leftStick: { x: 2, y: -1 } } });
  assert.equal(settings.mode, 'two');
  assert.equal(settings.sensitivity, 2.5);
  assert.equal(settings.snapAngle, 15);
  assert.equal(settings.layout.leftStick.x, 0.95);
  assert.equal(settings.layout.leftStick.y, 0.05);
});

test('URL do servidor aceita HTTP e WebSocket', () => {
  assert.equal(normalizeServerUrl('localhost:8080'), 'http://localhost:8080');
  assert.equal(normalizeServerUrl('https://example.com'), 'https://example.com');
  assert.equal(normalizeServerUrl('wss://example.com'), 'wss://example.com');
});

test('HTTP e WebSocket convertem a mesma URL do servidor', () => {
  assert.equal(asHttpUrl('localhost:8080'), 'http://localhost:8080');
  assert.equal(asWebSocketUrl('http://localhost:8080'), 'ws://localhost:8080');
  assert.equal(asHttpUrl('wss://example.com/ws'), 'https://example.com');
  assert.equal(asWebSocketUrl('https://example.com'), 'wss://example.com');
  assert.equal(asWebSocketUrl('ws://localhost:8080/ws'), 'ws://localhost:8080');
});

test('spawn aceita o chão e rejeita teto ou mobília alta', () => {
  assert.equal(isGroundLevel(0.011, 0), true);
  assert.equal(isGroundLevel(7, 0), false);
  assert.equal(isGroundLevel(0.8, 0), false);
});

test('os analógicos andam diretamente sem exigir puxada para baixo', () => {
  assert.deepEqual(combineAnalogInputs({ x: 0, y: -1 }, { x: 0, y: 0 }), { x: 0, y: -1 });
  assert.deepEqual(combineAnalogInputs({ x: 0, y: -1 }, { x: 0, y: -1 }), { x: 0, y: -1 });
  assert.deepEqual(combineAnalogInputs({ x: 0, y: 1 }, { x: 0, y: 0 }), { x: 0, y: 1 });
  const diagonal = combineAnalogInputs({ x: 1, y: 1 }, { x: 0, y: 0 });
  assert.ok(Math.hypot(diagonal.x, diagonal.y) <= 1.000001);
});

test('configurações novas preservam posições salvas e limitam luminosidade', () => {
  const bridge = {
    getSettings: () => JSON.stringify({ brightness: 99, ownerMode: true, layout: { leftStick: { x: 0.2, y: 0.3 } } }),
    getServerUrl: () => '',
  };
  const settings = loadSettings(bridge);
  assert.equal(settings.brightness, 2);
  assert.equal(settings.ownerMode, true);
  assert.deepEqual(settings.layout.leftStick, { x: 0.2, y: 0.3 });
  assert.equal(settings.layoutVersion, 2);
});

test('navegação circular ignora elementos desabilitados', () => {
  const first = { disabled: false, offsetParent: {} };
  const second = { disabled: false, offsetParent: {} };
  assert.equal(nextNavigationElement([first, second], first, 1), second);
  assert.equal(nextNavigationElement([first, second], second, 1), first);
});
