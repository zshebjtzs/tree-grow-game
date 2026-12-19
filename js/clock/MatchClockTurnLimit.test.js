import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchClock } from './MatchClock.js';

function createFixture() {
    let now = 0;
    let nextId = 1;
    const intervals = new Map();
    const timedOut = [];
    const clock = new MatchClock({ initialTimeMs: 30_000, incrementMs: 0 }, {
        turnLimitMs: 4_000,
        now: () => now,
        setInterval: callback => { const id = nextId++; intervals.set(id, callback); return id; },
        clearInterval: id => intervals.delete(id),
        onTimeout: side => timedOut.push(side)
    });
    return {
        clock, timedOut,
        advance(ms) {
            now += ms;
            for (const callback of [...intervals.values()]) callback();
        }
    };
}

test('MatchClock turnLimitMs resets the active side to four seconds each turn', () => {
    const fixture = createFixture();
    fixture.clock.startTurn('red');
    fixture.advance(1_500);
    assert.equal(Math.round(fixture.clock.getSnapshot().remainingMs.red), 2_500);
    assert.equal(fixture.clock.completeAction('red'), true);
    fixture.clock.startTurn('blue');
    assert.equal(fixture.clock.getSnapshot().remainingMs.blue, 4_000);
    assert.equal(fixture.clock.getSnapshot().remainingMs.red, 2_500);
});

test('MatchClock can start the next turn after a decision timeout', () => {
    const fixture = createFixture();
    fixture.clock.startTurn('red');
    fixture.advance(4_000);
    assert.deepEqual(fixture.timedOut, ['red']);
    assert.equal(fixture.clock.status, 'timeout');
    assert.equal(fixture.clock.startTurn('blue'), true);
    assert.equal(fixture.clock.status, 'active');
    assert.equal(fixture.clock.getSnapshot().remainingMs.blue, 4_000);
});

test('turn-limited MatchClock preserves remaining decision time while paused', () => {
    const fixture = createFixture();
    fixture.clock.startTurn('blue');
    fixture.advance(1_250);
    assert.equal(fixture.clock.pause(), true);
    assert.equal(Math.round(fixture.clock.getSnapshot().remainingMs.blue), 2_750);
    assert.equal(fixture.clock.resume(), true);
});
