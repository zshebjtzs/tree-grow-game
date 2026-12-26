import test from 'node:test';
import assert from 'node:assert/strict';
import { LobbyLayout } from '../js/presentation/lobby/LobbyLayout.js';

test('lobby layout reserves HUD space while preserving normalized topology coordinates', () => {
  const desktop = new LobbyLayout(1440, 900);
  const mobile = new LobbyLayout(390, 844);
  const node = { x: 0.5, y: 0.5 };
  const d = desktop.point(node);
  const m = mobile.point(node);
  assert.ok(d.x < 1440 * 0.57);
  assert.ok(m.y < 844 * 0.59);
  assert.deepEqual(desktop.normalized(d), node);
  assert.deepEqual(mobile.normalized(m), node);
});

test('layout recalculates deterministically across resize breakpoints', () => {
  const layout = new LobbyLayout(1200, 800);
  const before = layout.point({ x: 0.5, y: 0.5 });
  layout.resize(390, 844);
  const after = layout.point({ x: 0.5, y: 0.5 });
  assert.notDeepEqual(after, before);
  assert.equal(layout.contains(after), true);
});
