import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { getDifficultyProfile } from './DifficultyProfiles.js';
import { QuickAIAdapter } from './QuickAIAdapter.js';
import { createQuickTopologyState } from '../modes/QuickTopologyState.js';

const areaCenters = Array.from({ length: 24 }, (_, index) => [index * 10, (index % 4) * 10]);
const adjacency = Object.fromEntries(areaCenters.map((_, index) => [
    index + 1, areaCenters.map((__, neighbor) => neighbor + 1).filter(id => id !== index + 1)
]));
function createGame() {
    const game = new GameState();
    game.currentTurn = 'red';
    game.quickState = createQuickTopologyState(24, [8, 16, 22]);
    game.quickState.phase = 'open';
    return game;
}
function createAdapter() {
    return new QuickAIAdapter({ adjacency, areaCenters, profile: getDifficultyProfile('beginner') });
}
test('Quick v2 AI rejects growth when topology budget is insufficient', () => {
    const game = createGame();
    const root = game.addNode(null, 0, 0, 1, 'red');
    const adapter = createAdapter();
    game.quickState.budgets.red.current = 5;
    const moves = adapter.generateMoves(game, 'red', { red: 24, blue: 23 });
    assert.equal(moves.some(move => move.parentNodeId === root.id), false);
});
test('Quick v2 AI simulates legal growth through QuickRuleset and charges budget', () => {
    const game = createGame();
    const root = game.addNode(null, 0, 0, 1, 'red');
    game.addNode(null, 230, 0, 24, 'blue');
    const adapter = createAdapter();
    const moves = adapter.generateMoves(game, 'red', { red: 1, blue: 24 });
    const move = moves.find(item => item.parentNodeId === root.id && item.targetAreaId === 2);
    assert.ok(move);
    const next = adapter.simulateMove(game, move, 'red', { red: 1, blue: 24 });
    assert.ok(next);
    assert.equal(next.quickState.budgets.red.current, 39);
    assert.equal(next.quickState.budgets.red.spent, 6);
    assert.equal(next.quickState.ply, 1);
});
test('Quick v2 AI position keys include budgets and beacon progress', () => {
    const game = createGame();
    const adapter = createAdapter();
    const before = adapter.getPositionKey(game);
    game.quickState.budgets.red.current -= 1;
    assert.notEqual(adapter.getPositionKey(game), before);
});
test('Quick AI legacy adapter preserves Frontier fortress-limit validation', () => {
    assert.throws(() => new QuickAIAdapter({
        adjacency, areaCenters: areaCenters.slice(0, 10),
        profile: getDifficultyProfile('beginner'), maxFortresses: 2
    }), RangeError);
});

test('Quick 1.1 AI generates and simulates pruning and edge-disruption actions', () => {
    const game = new GameState();
    game.currentTurn = 'red';
    game.quickState = createQuickTopologyState(24, [8, 16, 22], {}, '1.1');
    game.quickState.phase = 'open';
    const redRoot = game.addNode(null, 0, 0, 1, 'red');
    const redLeaf = game.addNode(redRoot.id, 10, 0, 2, 'red');
    game.currentTurn = 'blue';
    const blueRoot = game.addNode(null, 230, 0, 24, 'blue');
    const blueBranch = game.addNode(blueRoot.id, 220, 0, 23, 'blue');
    const blueLeaf = game.addNode(blueBranch.id, 210, 0, 22, 'blue');
    game.currentTurn = 'red';
    const adapter = createAdapter();
    const moves = adapter.generateMoves(game, 'red', { red: 1, blue: 24 });
    const prune = moves.find(move => move.type === 'prune' && move.nodeId === redLeaf.id);
    const cut = moves.find(move => move.type === 'cut-edge' && move.childId === blueLeaf.id);
    assert.ok(prune);
    assert.ok(cut);
    assert.ok(Number.isFinite(adapter.positionEvaluator.scoreMove(game, prune, 'red', { red: 1, blue: 24 })));
    assert.ok(Number.isFinite(adapter.positionEvaluator.scoreMove(game, cut, 'red', { red: 1, blue: 24 })));

    const pruned = adapter.simulateMove(game, prune, 'red', { red: 1, blue: 24 });
    assert.ok(pruned);
    assert.equal(pruned.quickState.prunedNodes.length, 1);

    const cutGame = game.clone();
    cutGame.quickState.budgets.red.current = 10;
    cutGame.quickState.ledger.red.currentBudget = 10;
    const cutResult = adapter.simulateMove(cutGame, cut, 'red', { red: 1, blue: 24 });
    assert.ok(cutResult);
    assert.equal(cutResult.quickState.unstableEdges.length, 1);
});

test('Quick 1.1 AI position keys include debt, relay and disrupted-edge state', () => {
    const game = new GameState();
    game.quickState = createQuickTopologyState(24, [8, 16, 22], {}, '1.1');
    const adapter = createAdapter();
    const before = adapter.getPositionKey(game);
    game.quickState.debt.red = 2;
    assert.notEqual(adapter.getPositionKey(game), before);
    const afterDebt = adapter.getPositionKey(game);
    game.quickState.relays.push({ beaconId: 1, areaId: 8, owner: 'red', overloaded: false, overloadRemaining: 0 });
    assert.notEqual(adapter.getPositionKey(game), afterDebt);
});
