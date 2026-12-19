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
