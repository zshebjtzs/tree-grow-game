import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildVerdictSigilModel,
    buildVerdictSigilForestLayout
} from '../js/presentation/ResultVerdictSigilRenderer.js';

function result(winner = 'red', red = {}, blue = {}, extra = {}) {
    const defaults = {
        survivingRoots: 1,
        survivingNodes: 8,
        maxBranching: 3,
        maxDepth: 4
    };
    return {
        winner,
        winReason: winner === null ? 'draw' : 'all_roots_destroyed',
        totalTurns: 93,
        players: {
            red: { ...defaults, ...red },
            blue: { ...defaults, ...blue }
        },
        ...extra
    };
}

test('sigil preserves exact root/node/turn metrics and winner identity', () => {
    const model = buildVerdictSigilModel(result('red',
        { survivingRoots: 3, survivingNodes: 24 },
        { survivingRoots: 0, survivingNodes: 0 }));
    assert.equal(model.winner, 'red');
    assert.equal(model.totalTurns, 93);
    assert.equal(model.sides[0].roots, 3);
    assert.equal(model.sides[0].nodes, 24);
    assert.equal(model.sides[0].visibleNodes, 24);
    assert.equal(model.sides[0].visibleRoots, 3);
    assert.equal(model.sides[0].compressed, false);
    assert.equal(model.sides[1].roots, 0);
    assert.equal(model.sides[1].nodes, 0);
});

test('draw sigil keeps both factions active and balanced', () => {
    const model = buildVerdictSigilModel(result(null));
    assert.equal(model.outcome, 'draw');
    assert.equal(model.sides[0].active, true);
    assert.equal(model.sides[1].active, true);
});

test('extreme counts retain truthful labels and use bounded visual representation', () => {
    const model = buildVerdictSigilModel(result('blue', {}, {
        survivingRoots: 999,
        survivingNodes: 100000,
        maxBranching: 999,
        maxDepth: 999
    }));
    assert.equal(model.sides[1].branching, 4);
    assert.equal(model.sides[1].depth, 3);
    assert.equal(model.sides[1].roots, 999);
    assert.equal(model.sides[1].nodes, 100000);
    assert.equal(model.sides[1].visibleNodes, 32);
    assert.equal(model.sides[1].compressed, true);
});

test('missing or invalid terminal data does not fabricate a sigil model', () => {
    assert.equal(buildVerdictSigilModel(null), null);
    assert.equal(buildVerdictSigilModel({ winner: 'red', players: {} }), null);
    const model = buildVerdictSigilModel(result('red',
        { survivingRoots: null, survivingNodes: null },
        { survivingRoots: null, survivingNodes: null }));
    assert.equal(model, null);
});

test('missing metrics on one side do not generate a fabricated branch structure', () => {
    const model = buildVerdictSigilModel(result('red', {},
        { survivingRoots: null, survivingNodes: null, maxBranching: null, maxDepth: null }));
    assert.equal(model.sides[1].hasTerminalData, false);
    assert.equal(model.sides[1].visibleNodes, null);
    assert.equal(model.sides[1].active, false);
});

test('root/node inconsistencies are rejected rather than drawn as a false forest', () => {
    const model = buildVerdictSigilModel(result('red',
        { survivingRoots: 4, survivingNodes: 2 }, {}));
    assert.equal(model.sides[0].hasTerminalData, false);
});

test('a resignation does not imply destroyed roots when the loser still has survivors', () => {
    const model = buildVerdictSigilModel(result('red',
        { survivingRoots: 2, survivingNodes: 11 },
        { survivingRoots: 1, survivingNodes: 5 },
        { winReason: 'resignation' }));
    assert.equal(model.winReason, 'resignation');
    assert.equal(model.sides[1].roots, 1);
    assert.equal(model.sides[1].nodes, 5);
});

test('forest visualization compresses when historical branching/depth bounds cannot fit all nodes', () => {
    const model = buildVerdictSigilModel(result('red',
        { survivingRoots: 3, survivingNodes: 24, maxBranching: 1, maxDepth: 1 },
        { survivingRoots: 0, survivingNodes: 0 }));
    assert.equal(model.sides[0].visibleRoots, 3);
    assert.equal(model.sides[0].visibleNodes, 6);
    assert.equal(model.sides[0].nodes, 24);
    assert.equal(model.sides[0].compressed, true);
});


test('forest crown grows upward in distinct tiers with clear root clearance', () => {
    const match = result('red',
        { survivingRoots: 3, survivingNodes: 24, maxBranching: 3, maxDepth: 3 },
        { survivingRoots: 0, survivingNodes: 0 });
    const forest = buildVerdictSigilForestLayout(match, 'red');
    const roots = forest.filter(node => node.parentId === null);
    const firstTier = forest.filter(node => node.depth === 1);
    const secondTier = forest.filter(node => node.depth === 2);
    const thirdTier = forest.filter(node => node.depth === 3);
    assert.equal(roots.length, 3);
    assert.ok(firstTier.length > 0 && secondTier.length > 0 && thirdTier.length > 0);
    assert.ok(roots.every(root => root.y === 112));
    assert.ok(firstTier.every(node => node.y === 88));
    assert.ok(secondTier.every(node => node.y === 70));
    assert.ok(thirdTier.every(node => node.y === 52));
    assert.ok(roots.every(root => firstTier.some(node => node.rootIndex === root.rootIndex)));
    assert.ok(firstTier.every(node => {
        const parent = roots.find(root => root.rootIndex === node.rootIndex);
        return parent.y - node.y >= 24;
    }));
});

test('forest crown remains vertically layered when maximum depth changes', () => {
    const shallow = buildVerdictSigilForestLayout(result('blue',
        { survivingRoots: 0, survivingNodes: 0 },
        { survivingRoots: 1, survivingNodes: 12, maxBranching: 3, maxDepth: 1 }), 'blue');
    const deep = buildVerdictSigilForestLayout(result('blue',
        { survivingRoots: 0, survivingNodes: 0 },
        { survivingRoots: 1, survivingNodes: 12, maxBranching: 3, maxDepth: 3 }), 'blue');
    assert.ok(shallow.filter(node => node.depth === 1).every(node => node.y === 88));
    assert.ok(deep.filter(node => node.depth === 1).every(node => node.y === 88));
    assert.ok(deep.some(node => node.depth === 3 && node.y === 52));
});

test('forest layout rejects unknown factions and keeps blue roots on the blue side', () => {
    const match = result('blue',
        { survivingRoots: 0, survivingNodes: 0 },
        { survivingRoots: 3, survivingNodes: 24, maxBranching: 3, maxDepth: 3 });
    assert.deepEqual(buildVerdictSigilForestLayout(match, 'green'), []);
    const forest = buildVerdictSigilForestLayout(match, 'blue');
    const roots = forest.filter(node => node.parentId === null);
    assert.equal(roots.length, 3);
    assert.ok(roots.every(root => root.x > 130));
});
