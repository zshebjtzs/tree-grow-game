import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReplayDensity } from '../js/replay/ReplayVisualTimeline.js';

test('replay density preserves red and blue action lanes', () => {
    const density = buildReplayDensity(Uint8Array.from([0, 1, 2, 1]), 3);
    assert.equal(density[0] & 1, 1);
    assert.equal(density[1] & 2, 2);
    assert.equal(density[2] & 1, 1);
});

test('replay density aggregates actions that share a pixel', () => {
    const density = buildReplayDensity(Uint8Array.from([0, 1, 2, 1, 2]), 1);
    assert.equal(density.length, 1);
    assert.equal(density[0], 3);
});

test('replay density handles an empty history and zero width', () => {
    assert.deepEqual([...buildReplayDensity(new Uint8Array(), 0)], [0]);
    assert.deepEqual([...buildReplayDensity(Uint8Array.from([0]), 2)], [0, 0]);
});

test('replay density supports large histories without per-action DOM data', () => {
    const sides = new Uint8Array(100001);
    for (let i = 1; i < sides.length; i++) sides[i] = i % 2 ? 1 : 2;
    const density = buildReplayDensity(sides, 1200);
    assert.equal(density.length, 1200);
    assert.ok(density.every(value => value === 3));
});
