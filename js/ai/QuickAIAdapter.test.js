import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { getDifficultyProfile } from './DifficultyProfiles.js';
import { QuickAIAdapter } from './QuickAIAdapter.js';

const areaCenters = Array.from({ length: 20 }, (_, index) => [index * 10, 0]);
const adjacency = Object.fromEntries(
    Array.from({ length: areaCenters.length }, (_, index) => [
        index + 1,
        areaCenters.map((_, neighbor) => neighbor + 1).filter(id => id !== index + 1)
    ])
);

function createDegreeThreeBranch() {
    const game = new GameState();
    game.currentTurn = 'red';
    const root = game.addNode(null, 0, 0, 1, 'red');
    const branch = game.addNode(root.id, 10, 0, 2, 'red');
    game.addNode(branch.id, 20, 0, 3, 'red');
    game.addNode(branch.id, 30, 0, 4, 'red');
    return { game, branch };
}

test('Quick AI candidate generation obeys the per-side fortress cap', () => {
    const { game, branch } = createDegreeThreeBranch();
    const adapter = new QuickAIAdapter({
        adjacency,
        areaCenters,
        profile: getDifficultyProfile('beginner'),
        maxFortresses: 0
    });

    const moves = adapter.generateMoves(game, 'red', { red: 20, blue: 19 });
    assert.equal(moves.some(move =>
        move.parentNodeId === branch.id && move.targetAreaId === 5
    ), false);
});

test('Quick AI permits fortress creation while capacity remains', () => {
    const { game, branch } = createDegreeThreeBranch();
    const adapter = new QuickAIAdapter({
        adjacency,
        areaCenters,
        profile: getDifficultyProfile('beginner'),
        maxFortresses: 1
    });

    const moves = adapter.generateMoves(game, 'red', { red: 20, blue: 19 });
    assert.equal(moves.some(move =>
        move.parentNodeId === branch.id && move.targetAreaId === 5
    ), true);
});

test('Quick AI rejects a fortress cap outside the map-derived range', () => {
    assert.throws(() => new QuickAIAdapter({
        adjacency,
        areaCenters: areaCenters.slice(0, 10),
        profile: getDifficultyProfile('beginner'),
        maxFortresses: 2
    }), RangeError);
});
