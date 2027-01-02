import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import {
    normalizeQuickExtensions, createQuickExtensionState, applyQuickBudgetCost,
    applyQuickBudgetIncome, executeQuickPrune, executeQuickCutEdge,
    processQuickTurnStart, isQuickEdgeUnstable
} from './QuickExtensionSystem.js';

function quickState() {
    const state = createQuickExtensionState({ initialBudget: 10, budgetCap: 20 });
    state.budgets = {
        red: { current: 10, maximum: 20, spent: 0, gained: 0, peak: 10 },
        blue: { current: 10, maximum: 20, spent: 0, gained: 0, peak: 10 }
    };
    state.statistics = { budgetSpent: { red: 0, blue: 0 }, budgetGained: { red: 0, blue: 0 }, beaconsCaptured: { red: 0, blue: 0 } };
    state.eventLog = [];
    state.beacons = [];
    state.round = 1;
    state.phase = 'open';
    state.turnSequence = 1;
    return state;
}

test('extension configuration defaults on and rejects unknown keys', () => {
    assert.equal(normalizeQuickExtensions().prune, true);
    assert.equal(normalizeQuickExtensions({ cutEdge: false }).cutEdge, false);
    assert.equal(normalizeQuickExtensions({ prune: false, overdraft: false }).prune, false);
    assert.throws(() => normalizeQuickExtensions({ unknown: true }), TypeError);
    assert.throws(() => normalizeQuickExtensions({ prune: 1 }), TypeError);
});

test('overdraft pays only the actual shortfall and records gross spending once', () => {
    const quick = quickState();
    quick.budgets.red.current = 3;
    const result = applyQuickBudgetCost(quick, 'red', 5, 'cut-edge');
    assert.equal(result.ok, true);
    assert.equal(result.borrowed, 2);
    assert.equal(quick.debt.red, 2);
    assert.equal(quick.ledger.red.grossSpent, 5);
    assert.equal(quick.ledger.red.borrowedTotal, 2);
    assert.equal(quick.budgets.red.current, 0);
});

test('overdraft is one-time and rejects a shortfall greater than six', () => {
    const quick = quickState();
    quick.budgets.red.current = 0;
    assert.equal(applyQuickBudgetCost(quick, 'red', 7, 'test').ok, false);
    assert.equal(applyQuickBudgetCost(quick, 'red', 5, 'test').ok, true);
    assert.equal(applyQuickBudgetCost(quick, 'red', 1, 'test').ok, false);
});

test('income records only the amount actually admitted by the budget cap', () => {
    const quick = quickState();
    quick.budgets.red.current = 19;
    assert.equal(applyQuickBudgetIncome(quick, 'red', 4, 'prune'), 1);
    assert.equal(quick.ledger.red.recovered, 1);
});

test('PRUNE only accepts eligible own leaf nodes and enforces one per turn', () => {
    const game = new GameState();
    game.currentTurn = 'red';
    const root = game.addNode(null, 0, 0, 1, 'red');
    const leaf = game.addNode(root.id, 1, 1, 2, 'red');
    const quick = quickState();
    const result = executeQuickPrune({ gameState: game, quick, nodeId: leaf.id, side: 'red' });
    assert.equal(result.ok, true);
    assert.equal(result.recovered, 4);
    assert.equal(executeQuickPrune({ gameState: game, quick, nodeId: leaf.id, side: 'red' }).ok, false);
});

test('CUT_EDGE rejects root edges and destabilizes a valid enemy non-root edge', () => {
    const game = new GameState();
    game.currentTurn = 'blue';
    const blueRoot = game.addNode(null, 0, 0, 1, 'blue');
    const blueBranch = game.addNode(blueRoot.id, 1, 1, 2, 'blue');
    const blueLeaf = game.addNode(blueBranch.id, 2, 2, 3, 'blue');
    game.currentTurn = 'red';
    const quick = quickState();
    assert.equal(executeQuickCutEdge({ gameState: game, quick, parentId: blueRoot.id, childId: blueBranch.id, side: 'red' }).ok, false);
    assert.equal(executeQuickCutEdge({ gameState: game, quick, parentId: blueBranch.id, childId: blueLeaf.id, side: 'red' }).ok, true);
    assert.equal(isQuickEdgeUnstable(quick, blueBranch.id, blueLeaf.id), true);
});

test('turn start repays debt and expires owned temporary effects', () => {
    const game = new GameState();
    const quick = quickState();
    quick.debt.red = 2;
    quick.ledger.red.debtRemaining = 2;
    quick.budgets.red.current = 5;
    quick.prunedNodes.push({ nodeId: 3, owner: 'red', remainingTurns: 1 });
    quick.unstableEdges.push({ edgeId: '2:3', owner: 'red', remainingTurns: 1 });
    const events = processQuickTurnStart({ gameState: game, quick, side: 'red' });
    assert.equal(quick.debt.red, 0);
    assert.equal(quick.budgets.red.current, 3);
    assert.equal(quick.prunedNodes.length, 0);
    assert.equal(quick.unstableEdges.length, 0);
    assert.ok(events.some(event => event.type === 'NODE_STUMP_REMOVED'));
    assert.ok(events.some(event => event.type === 'EDGE_RESTORED'));
});

test('disabled extensions reject their actions without changing the budget', () => {
    const game = new GameState();
    game.currentTurn = 'red';
    const root = game.addNode(null, 0, 0, 1, 'red');
    const leaf = game.addNode(root.id, 1, 1, 2, 'red');
    const quick = quickState();
    quick.extensions = normalizeQuickExtensions({ prune: false, overdraft: false, cutEdge: false });
    quick.budgets.red.current = 0;
    assert.equal(executeQuickPrune({ gameState: game, quick, nodeId: leaf.id, side: 'red' }).ok, false);
    assert.equal(executeQuickCutEdge({ gameState: game, quick, parentId: root.id, childId: leaf.id, side: 'blue' }).ok, false);
    assert.equal(applyQuickBudgetCost(quick, 'red', 4, 'growth').ok, false);
    assert.equal(quick.budgets.red.current, 0);
});

test('two-turn temporary effects expire after two owned turn-start boundaries', () => {
    const game = new GameState();
    const quick = quickState();
    quick.prunedNodes.push({ nodeId: 3, owner: 'red', remainingTurns: 2 });
    quick.unstableEdges.push({ edgeId: '2:3', owner: 'red', remainingTurns: 2 });
    quick.relays.push({ beaconId: 1, areaId: 2, owner: 'red', overloaded: true, overloadRemaining: 2 });
    processQuickTurnStart({ gameState: game, quick, side: 'red' });
    assert.equal(quick.prunedNodes[0].remainingTurns, 1);
    assert.equal(quick.unstableEdges[0].remainingTurns, 1);
    assert.equal(quick.relays[0].overloadRemaining, 1);
    processQuickTurnStart({ gameState: game, quick, side: 'red' });
    assert.equal(quick.prunedNodes.length, 0);
    assert.equal(quick.unstableEdges.length, 0);
    assert.equal(quick.relays[0].overloadRemaining, 0);
    assert.equal(quick.relays[0].overloaded, false);
});
