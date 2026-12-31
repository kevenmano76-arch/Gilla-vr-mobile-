import test from 'node:test';
import assert from 'node:assert/strict';
import { clampVector, nextNavigationElement } from '../src/controls.js';
import { sanitizeSettings, normalizeServerUrl } from '../src/settings.js';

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

test('navegação circular ignora elementos desabilitados', () => {
  const first = { disabled: false, offsetParent: {} };
  const second = { disabled: false, offsetParent: {} };
  assert.equal(nextNavigationElement([first, second], first, 1), second);
  assert.equal(nextNavigationElement([first, second], second, 1), first);
});
