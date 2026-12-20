import test from 'node:test';
import assert from 'node:assert/strict';
import { getDifficultyProfile } from './DifficultyProfiles.js';
import { FrontierAIAdapter } from './FrontierAIAdapter.js';
import { GameState } from '../game/GameState.js';

function createAdapter() {
    const count = 20;
    const adjacency = Object.fromEntries(Array.from({ length: count }, (_, index) => [
        index + 1,
        [index, index + 2].filter(id => id >= 1 && id <= count)
    ]));
    const areaCenters = Array.from({ length: count }, (_, index) => [index * 10, 0]);
    const territoryOwnerByArea = Object.fromEntries(Array.from({ length: count }, (_, index) => [
        index + 1,
        index < 4 ? 'red' : index >= 16 ? 'blue' : 'neutral'
    ]));
    return new FrontierAIAdapter({
        adjacency, areaCenters, profile: getDifficultyProfile('easy'),
        maxFortresses: 1, territoryOwnerByArea, centralAreaId: 10, centralValue: 2
    });
}

test('Frontier AI rejects enemy exclusive territory during candidate validation', () => {
    const adapter = createAdapter();
    const game = new GameState();
    const root = game.addNode(null, 0, 0, 1, 'red');
    game.currentTurn = 'red';
    assert.equal(adapter.ruleEngine.canGrow(game, root, 20).allowed, false);
    assert.equal(adapter.ruleEngine.canGrow(game, root, 2).allowed, true);
});

test('Frontier AI generates ordinary regrowth moves for a root whose first branch was destroyed', () => {
    const adapter = createAdapter();
    const game = new GameState();
    game.currentTurn = 'red';
    const root = game.addNode(null, 0, 0, 1, 'red');
    const destroyedBranch = game.addNode(root.id, 10, 0, 2, 'red');
    game.deleteNodes([destroyedBranch.id]);

    const moves = adapter.generateMoves(game, 'red', { red: 1, blue: 20 });
    assert.ok(moves.some(move =>
        move.parentNodeId === root.id && move.targetAreaId === 2
    ), 'AI should consider the adjacent area as a valid root regrowth target');
    assert.equal(moves.some(move =>
        move.parentNodeId === root.id && move.targetAreaId === 3
    ), false, 'AI must not restore the extended first-root-branch allowance');
  });
  
test('Frontier AI simulation preserves roots and does not use base-destruction victory', () => {
    const adapter = createAdapter();
    const game = new GameState();
    const redRoot = game.addNode(null, 0, 0, 1, 'red');
    const attacker = game.addNode(redRoot.id, 60, 0, 7, 'red');
    game.currentTurn = 'blue';
    const blueRoot = game.addNode(null, 190, 0, 20, 'blue');
    const defender = game.addNode(blueRoot.id, 70, 0, 8, 'blue');
    game.currentTurn = 'red';
    const next = adapter.simulateMove(game, {
        parentNodeId: attacker.id, targetAreaId: 8, x: 70, y: 0
    }, 'red', { red: 1, blue: 20 });
    assert.ok(next);
    assert.equal(next.getPlayerRootNodes('blue').length, 1);
});
