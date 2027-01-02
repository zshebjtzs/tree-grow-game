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

test('Quick 1.1 summary exposes extension statistics and budget efficiency', () => {
    const state = {
        ...quickState,
        rulesetVersion: '1.1',
        debt: { red: 2, blue: 0 },
        ledger: {
            red: { currentBudget: 12, grossSpent: 50, borrowedTotal: 2, debtRemaining: 2, recovered: 18, repaidTotal: 0 },
            blue: { currentBudget: 8, grossSpent: 55, borrowedTotal: 0, debtRemaining: 0, recovered: 12, repaidTotal: 0 }
        },
        extensionStatistics: {
            prunes: { red: 2, blue: 1 }, recovered: { red: 18, blue: 12 },
            borrowed: { red: 2, blue: 0 }, debtPeak: { red: 4, blue: 0 },
            cuts: { red: 3, blue: 2 }, stabilized: { red: 1, blue: 2 },
            relayCaptures: { red: 2, blue: 1 }, linksBroken: { red: 1, blue: 3 }
        }
    };
    const summary = createQuickStatisticsSummary(state);
    assert.equal(summary.rulesetVersion, '1.1');
    assert.equal(summary.sides.red.prunes, 2);
    assert.equal(summary.sides.red.borrowedTotal, 2);
    assert.equal(summary.sides.red.netSpent, 32);
    assert.equal(summary.sides.blue.cuts, 2);
    assert.equal(summary.sides.blue.relayCaptures, 1);
    assert.equal(summary.sides.blue.linksBroken, 3);
});
