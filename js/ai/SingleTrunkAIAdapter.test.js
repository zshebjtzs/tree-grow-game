import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { getDifficultyProfile } from './DifficultyProfiles.js';
import { SingleTrunkAIAdapter } from './SingleTrunkAIAdapter.js';

const areaCenters = Array.from({ length: 20 }, (_, index) => [index * 10, 0]);
const adjacency = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [
    index + 1, areaCenters.map((_, neighbor) => neighbor + 1).filter(id => id !== index + 1)
]));

test('Single Trunk AI candidate generation never branches from an existing node', () => {
    const game = new GameState();
    game.currentTurn = 'red';
    const root = game.addNode(null, 0, 0, 1, 'red');
    const trunk = game.addNode(root.id, 10, 0, 2, 'red');
    const adapter = new SingleTrunkAIAdapter({
        adjacency, areaCenters, profile: getDifficultyProfile('beginner')
    });
    const moves = adapter.generateMoves(game, 'red', { red: 20, blue: 19 });
    assert.equal(moves.some(move => move.parentNodeId === trunk.id), true);
    game.addNode(trunk.id, 20, 0, 3, 'red');
    const after = adapter.generateMoves(game, 'red', { red: 20, blue: 19 });
    assert.equal(after.some(move => move.parentNodeId === trunk.id), false);
});

test('Single Trunk AI simulation consumes root extra life instead of deleting the root', () => {
    const game = new GameState();
    game.currentTurn = 'red';
    const redRoot = game.addNode(null, 0, 0, 1, 'red');
    redRoot.maxExtraLives = 1;
    redRoot.remainingExtraLives = 1;
    game.addNode(redRoot.id, 10, 0, 2, 'red');
    game.currentTurn = 'blue';
    const blueRoot = game.addNode(null, 20, 0, 3, 'blue');
    const adapter = new SingleTrunkAIAdapter({
        adjacency, areaCenters, profile: getDifficultyProfile('beginner')
    });

    const next = adapter.simulateMove(game, {
        parentNodeId: blueRoot.id, targetAreaId: 2, x: 20, y: 0
    }, 'blue', { red: 1, blue: 3 }, { alreadyValidated: true });

    assert.ok(next);
    assert.equal(next.getNode(redRoot.id).remainingExtraLives, 0);
    assert.equal(next.getNode(redRoot.id).isFrozen, true);
    assert.equal(next.getNode(redRoot.id).childrenIds.length, 0);
});

test('Single Trunk AI can regrow from a root after its former trunk is destroyed', () => {
    const game = new GameState();
    game.currentTurn = 'red';
    const root = game.addNode(null, 0, 0, 1, 'red');
    const oldTrunk = game.addNode(root.id, 10, 0, 2, 'red');
    game.deleteNodes([oldTrunk.id]);
    assert.equal(root.hasUsedRootGrowth, true);
    assert.deepEqual(root.childrenIds, []);

    const adapter = new SingleTrunkAIAdapter({
        adjacency, areaCenters, profile: getDifficultyProfile('beginner')
    });
    const moves = adapter.generateMoves(game, 'red', { red: 20, blue: 19 });
    assert.ok(moves.some(move => move.parentNodeId === root.id),
        'AI should consider adjacent regrowth from an empty root');
});
