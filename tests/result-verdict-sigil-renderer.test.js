import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVerdictSigilModel } from '../js/presentation/ResultVerdictSigilRenderer.js';

function result(winner = 'red', red = {}, blue = {}) {
    const defaults = {
        survivingRoots: 1,
        survivingNodes: 8,
        maxBranching: 3,
        maxDepth: 4
    };
    return {
        winner,
        players: {
            red: { ...defaults, ...red },
            blue: { ...defaults, ...blue }
        }
    };
}

test('verdict sigil model identifies the winning side and preserves real terminal metrics', () => {
    const model = buildVerdictSigilModel(result('red', { survivingRoots: 3, survivingNodes: 24 }, { survivingRoots: 0, survivingNodes: 0 }));
    assert.equal(model.winner, 'red');
    assert.equal(model.sides[0].roots, 3);
    assert.equal(model.sides[0].nodes, 24);
    assert.equal(model.sides[0].active, true);
    assert.equal(model.sides[1].roots, 0);
    assert.equal(model.sides[1].active, false);
    assert.equal(model.sides[1].branchCount, 0);
});

test('draw sigil keeps both factions active and balanced', () => {
    const model = buildVerdictSigilModel(result(null));
    assert.equal(model.outcome, 'draw');
    assert.equal(model.sides[0].active, true);
    assert.equal(model.sides[1].active, true);
});

test('sigil complexity is bounded for extreme match metrics', () => {
    const model = buildVerdictSigilModel(result('blue', {}, {
        survivingRoots: 999,
        survivingNodes: 100000,
        maxBranching: 999,
        maxDepth: 999
    }));
    assert.equal(model.sides[1].branching, 4);
    assert.equal(model.sides[1].depth, 3);
    assert.equal(model.sides[1].terminalCount, 12);
    assert.equal(model.sides[1].branchCount, 7);
    assert.equal(model.sides[1].roots, 999);
});

test('missing or invalid match data does not fabricate a sigil model', () => {
    assert.equal(buildVerdictSigilModel(null), null);
    assert.equal(buildVerdictSigilModel({ winner: 'red', players: {} }), null);
    const model = buildVerdictSigilModel(result('red', {
        survivingRoots: null,
        survivingNodes: null,
        maxBranching: null,
        maxDepth: null
    }, {
        survivingRoots: null,
        survivingNodes: null,
        maxBranching: null,
        maxDepth: null
    }));
    assert.equal(model, null);
});

test('missing metrics on one side do not generate a fabricated branch structure', () => {
    const model = buildVerdictSigilModel(result('red', {}, {
        survivingRoots: null,
        survivingNodes: null,
        maxBranching: null,
        maxDepth: null
    }));
    assert.equal(model.sides[1].hasData, false);
    assert.equal(model.sides[1].branchCount, 0);
    assert.equal(model.sides[1].active, false);
});
