import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchClock } from '../js/clock/MatchClock.js';
import { CLOCK_PRESETS, normalizeClockConfig, createClockSaveData, normalizeClockSaveData } from '../js/clock/ClockConfig.js';

class FakeTime {
    now = 0;
    nextId = 1;
    callbacks = new Map();

    setInterval = callback => {
        const id = this.nextId++;
        this.callbacks.set(id, callback);
        return id;
    };

    clearInterval = id => this.callbacks.delete(id);

    advance(milliseconds) {
        this.now += milliseconds;
        for (const callback of [...this.callbacks.values()]) callback();
    }
}

const config = { initialTimeMs: 30_000, incrementMs: 2_000 };

function createClock(fake, callbacks = {}) {
    return new MatchClock(config, {
        now: () => fake.now,
        setInterval: fake.setInterval,
        clearInterval: fake.clearInterval,
        ...callbacks
    });
}

test('exposes the five product presets and validates custom limits', () => {
    assert.deepEqual(CLOCK_PRESETS.map(preset => preset.id), ['1+0', '3+2', '5+5', '10+15', '60+0']);
    assert.deepEqual(normalizeClockConfig({ initialTimeMs: 30_000, incrementMs: 120_000 }), {
        initialTimeMs: 30_000,
        incrementMs: 120_000
    });
    assert.throws(() => normalizeClockConfig({ initialTimeMs: 29_999, incrementMs: 0 }), TypeError);
    assert.throws(() => normalizeClockConfig({ initialTimeMs: 30_000, incrementMs: 120_001 }), TypeError);
    assert.throws(() => normalizeClockConfig({ initialTimeMs: 30_000.5, incrementMs: 0 }), TypeError);
});

test('only the active human side consumes time and a completed action grants increment', () => {
    const fake = new FakeTime();
    const clock = createClock(fake);

    assert.equal(clock.startTurn('red'), true);
    fake.advance(1_500);
    assert.equal(clock.completeAction('red'), true);
    assert.deepEqual(clock.getSnapshot().remainingMs, { red: 30_500, blue: 30_000 });
    assert.equal(clock.status, 'waiting');

    assert.equal(clock.startTurn('blue'), true);
    fake.advance(2_000);
    assert.equal(clock.getSnapshot().remainingMs.blue, 28_000);
    clock.dispose();
});

test('AI turns consume no time and receive no increment', () => {
    const fake = new FakeTime();
    const clock = createClock(fake);

    clock.startTurn('red');
    fake.advance(1_000);
    clock.completeAction('red');
    clock.startTurn('blue', { isHuman: false });
    fake.advance(50_000);

    assert.equal(clock.completeAction('blue'), true);
    assert.deepEqual(clock.getSnapshot().remainingMs, { red: 31_000, blue: 30_000 });
    assert.equal(clock.status, 'waiting');
    clock.dispose();
});

test('pause and resume freeze elapsed time without losing the active side', () => {
    const fake = new FakeTime();
    const clock = createClock(fake);

    clock.startTurn('red');
    fake.advance(1_000);
    assert.equal(clock.pause(), true);
    assert.equal(clock.status, 'paused');
    fake.advance(5_000);
    assert.equal(clock.getSnapshot().remainingMs.red, 29_000);
    assert.equal(clock.resume(), true);
    fake.advance(2_000);
    assert.equal(clock.getSnapshot().remainingMs.red, 27_000);
    clock.dispose();
});

test('timeout is detected from monotonic elapsed time and reported exactly once', () => {
    const fake = new FakeTime();
    const timeouts = [];
    const clock = createClock(fake, { onTimeout: side => timeouts.push(side) });

    clock.startTurn('blue');
    fake.advance(30_000);

    assert.equal(clock.status, 'timeout');
    assert.equal(clock.activeSide, null);
    assert.equal(clock.getSnapshot().remainingMs.blue, 0);
    assert.deepEqual(timeouts, ['blue']);
    assert.equal(clock.refresh(), false);
    assert.deepEqual(timeouts, ['blue']);
});

test('a delayed timer callback charges actual elapsed time rather than callback count', () => {
    const fake = new FakeTime();
    const clock = createClock(fake);

    clock.startTurn('red');
    fake.now += 3_250;
    clock.refresh();

    assert.equal(clock.getSnapshot().remainingMs.red, 26_750);
    clock.dispose();
});

test('finish and dispose are idempotent and release scheduled callbacks', () => {
    const fake = new FakeTime();
    const clock = createClock(fake);

    clock.startTurn('red');
    assert.equal(clock.finish(), true);
    assert.equal(clock.finish(), false);
    assert.equal(fake.callbacks.size, 0);
    assert.equal(clock.dispose(), true);
    assert.equal(clock.dispose(), false);
});

test('validates versioned clock save metadata and incremented balances', () => {
    const saved = normalizeClockSaveData({ version: 1, config, remainingMs: { red: 31_000, blue: 12_345 } });
    assert.deepEqual(saved, { version: 1, config, remainingMs: { red: 31_000, blue: 12_345 } });
    assert.throws(() => normalizeClockSaveData({ version: 2, config, remainingMs: { red: 1, blue: 1 } }), TypeError);
    assert.throws(() => normalizeClockSaveData({ version: 1, config, remainingMs: { red: -1, blue: 1 } }), TypeError);
    assert.throws(() => normalizeClockSaveData({ version: 1, config, remainingMs: { red: 1, blue: NaN } }), TypeError);
});

test('restores a saved clock paused and resumes only after explicit user action', () => {
    const fake = new FakeTime(), clock = createClock(fake);
    assert.equal(clock.restorePaused({ remainingMs: { red: 12_000, blue: 24_000 }, activeSide: 'red' }), true);
    assert.equal(clock.status, 'paused');
    fake.advance(5_000);
    assert.deepEqual(clock.getSnapshot().remainingMs, { red: 12_000, blue: 24_000 });
    assert.equal(clock.resume(), true);
    fake.advance(2_000);
    assert.equal(clock.getSnapshot().remainingMs.red, 10_000);
    clock.dispose();
});

test('restores AI turns paused without activating either clock', () => {
    const fake = new FakeTime(), clock = createClock(fake);
    clock.restorePaused({ remainingMs: { red: 20_000, blue: 15_000 }, activeSide: null });
    assert.equal(clock.status, 'paused');
    assert.equal(clock.resume(), true);
    fake.advance(10_000);
    assert.deepEqual(clock.getSnapshot().remainingMs, { red: 20_000, blue: 15_000 });
    clock.dispose();
});


test('serializes high-resolution runtime balances as non-negative integer milliseconds', () => {
    const saved = createClockSaveData(config, { red: 29_876.54321, blue: 30_000.999 });
    assert.deepEqual(saved, {
        version: 1,
        config,
        remainingMs: { red: 29_876, blue: 30_000 }
    });
    assert.equal(Number.isSafeInteger(saved.remainingMs.red), true);
    assert.equal(Number.isSafeInteger(saved.remainingMs.blue), true);

    assert.throws(() => createClockSaveData(config, { red: Number.NaN, blue: 1 }), /finite and non-negative/);
    assert.throws(() => createClockSaveData(config, { red: -0.1, blue: 1 }), /finite and non-negative/);
    assert.throws(() => createClockSaveData(config, { red: Number.POSITIVE_INFINITY, blue: 1 }), /finite and non-negative/);
});

test('strict clock save validation continues rejecting fractional persisted balances', () => {
    assert.throws(() => normalizeClockSaveData({
        version: 1, config, remainingMs: { red: 1.5, blue: 2 }
    }), /non-negative safe integer/);
});
