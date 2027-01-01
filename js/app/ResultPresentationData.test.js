import test from 'node:test';
import assert from 'node:assert/strict';
import { createQuickStatisticsSummary, createResultPresentationData } from './ResultPresentationData.js';

const quickState = {
    version: 2, phase: 'sudden_death', round: 23, ply: 44, suddenDeathRounds: 2,
    beaconScore: { red: 2, blue: 1 },
    budgets: {
        red: { current: 12, maximum: 80, spent: 50 },
        blue: { current: 8, maximum: 80, spent: 55 }
    },
    statistics: {
        growths: { red: 24, blue: 20 }, attacks: { red: 4, blue: 3 },
        destroyedNodes: { red: 7, blue: 5 }, fortressCreations: { red: 1, blue: 1 },
        beaconsCaptured: { red: 2, blue: 1 }, beaconsExpired: 0
    }
};

test('Quick v2 statistics summary exposes immutable result metrics', () => {
    const summary = createQuickStatisticsSummary(quickState);
    assert.equal(summary.phase, 'sudden_death');
    assert.equal(summary.sides.red.budget, 12);
    assert.equal(summary.sides.blue.beaconScore, 1);
    assert.equal(Object.isFrozen(summary.sides.red), true);
});

test('result presentation includes Quick metrics only when supplied', () => {
    const matchResult = { players: { red: {}, blue: {} }, events: [], durationMs: 10 };
    assert.equal(createResultPresentationData({ matchResult }).quickStatistics, null);
    assert.equal(createResultPresentationData({ matchResult, quickState }).quickStatistics.round, 23);
});

test('Quick statistics summary rejects malformed rule state', () => {
    assert.throws(() => createQuickStatisticsSummary({ version: 1 }), TypeError);
});
