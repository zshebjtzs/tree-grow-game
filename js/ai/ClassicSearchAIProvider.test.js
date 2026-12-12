import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { ClassicSearchAIProvider } from './ClassicSearchAIProvider.js';

const adjacency = {
    1: [2], 2: [1, 3], 3: [2, 4],
    4: [3, 5], 5: [4, 6], 6: [5]
};
const areaCenters = Array.from({ length: 6 }, (_, index) => [index * 10, 0]);

test('Classic Search provider preserves an immediate winning decision', () => {
    const game = new GameState();
    game.currentTurn = 'blue';
    game.addNode(null, 50, 0, 6, 'red');
    const blueRoot = game.addNode(null, 40, 0, 5, 'blue');
    const provider = new ClassicSearchAIProvider({
        modeId: 'classic', rulesetId: 'classic', difficulty: 'beginner',
        adjacency, areaCenters
    });
    const result = provider.decide({
        gameStateData: { ...game.toJSON(), redBaseId: 6, blueBaseId: 5 },
        playerSide: 'blue'
    });
    assert.equal(provider.id, 'classic-search');
    assert.equal(result.move.parentNodeId, blueRoot.id);
    assert.equal(result.move.targetAreaId, 6);
});

test('Classic Search provider rejects unsupported mode and ruleset identities', () => {
    const options = { difficulty: 'easy', adjacency, areaCenters };
    assert.throws(() => new ClassicSearchAIProvider({
        ...options, modeId: 'quick', rulesetId: 'classic'
    }), /does not support mode\/ruleset/);
    assert.throws(() => new ClassicSearchAIProvider({
        ...options, modeId: 'classic', rulesetId: 'other'
    }), /does not support mode\/ruleset/);
});
