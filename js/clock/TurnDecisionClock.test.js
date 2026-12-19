import test from 'node:test';
import assert from 'node:assert/strict';
import { TurnDecisionClock } from './TurnDecisionClock.js';

function createClock() {
    let now = 0, nextId = 1;
    const tasks = new Map();
    const timeouts = [];
    const clock = new TurnDecisionClock({
        now: () => now,
        setInterval: callback => { const id = nextId++; tasks.set(id, callback); return id; },
        clearInterval: id => tasks.delete(id),
        onTimeout: side => timeouts.push(side)
    });
    return {
        clock, timeouts,
        advance: ms => { now += ms; for (const callback of [...tasks.values()]) callback(); }
    };
}

test('decision clock grants a fresh four-second window to each turn', () => {
    const fixture = createClock();
    fixture.clock.startTurn('red');
    fixture.advance(1_500);
    assert.equal(Math.round(fixture.clock.getSnapshot().remainingMs), 2_500);
    assert.equal(fixture.clock.completeTurn('red'), true);
    fixture.clock.startTurn('blue');
    assert.equal(fixture.clock.getSnapshot().remainingMs, 4_000);
    assert.deepEqual(fixture.timeouts, []);
});

test('decision clock times out the active side once', () => {
    const fixture = createClock();
    fixture.clock.startTurn('blue');
    fixture.advance(4_000);
    assert.equal(fixture.clock.status, 'timeout');
    assert.deepEqual(fixture.timeouts, ['blue']);
    assert.equal(fixture.clock.startTurn('red'), true);
    assert.equal(fixture.clock.getSnapshot().remainingMs, 4_000);
});

test('decision clock pause and restore preserve the remaining decision time', () => {
    const fixture = createClock();
    fixture.clock.startTurn('red');
    fixture.advance(1_200);
    assert.equal(fixture.clock.pause(), true);
    assert.equal(Math.round(fixture.clock.getSnapshot().remainingMs), 2_800);
    const restored = new TurnDecisionClock({ now: () => 0, setInterval: () => 1, clearInterval: () => {} });
    assert.equal(restored.restorePaused({ remainingMs: 2_800, activeSide: 'red' }), true);
    assert.equal(restored.status, 'paused');
    assert.equal(restored.getSnapshot().remainingMs, 2_800);
});
