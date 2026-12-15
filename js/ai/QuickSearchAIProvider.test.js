import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { AI_PROVIDER_REGISTRY } from './AIProviderRegistry.js';
import { QuickSearchAIProvider } from './QuickSearchAIProvider.js';

const adjacency = {
    1: [2], 2: [1, 3], 3: [2, 4],
    4: [3, 5], 5: [4, 6], 6: [5]
};
const areaCenters = Array.from({ length: 6 }, (_, index) => [index * 10, 0]);

test('Quick Search provider is registered with its own identity', () => {
    assert.equal(AI_PROVIDER_REGISTRY.has('quick-search'), true);
    const provider = AI_PROVIDER_REGISTRY.create('quick-search', {
        modeId: 'quick',
        rulesetId: 'quick',
        difficulty: 'beginner',
        adjacency,
        areaCenters,
        rulesetConfig: { maxFortresses: 0 }
    });
    assert.equal(provider.id, 'quick-search');
});

test('Quick Search provider preserves an immediate winning decision', () => {
    const game = new GameState();
    game.currentTurn = 'blue';
    game.addNode(null, 50, 0, 6, 'red');
    const blueRoot = game.addNode(null, 40, 0, 5, 'blue');
    const provider = new QuickSearchAIProvider({
        modeId: 'quick',
        rulesetId: 'quick',
        difficulty: 'beginner',
        adjacency,
        areaCenters,
        rulesetConfig: { maxFortresses: 0 }
    });

    const result = provider.decide({
        gameStateData: { ...game.toJSON(), redBaseId: 6, blueBaseId: 5 },
        playerSide: 'blue'
    });

    assert.equal(provider.id, 'quick-search');
    assert.equal(result.move.parentNodeId, blueRoot.id);
    assert.equal(result.move.targetAreaId, 6);
});

test('Quick Search provider rejects unsupported mode and ruleset identities', () => {
    const options = {
        difficulty: 'beginner',
        adjacency,
        areaCenters,
        rulesetConfig: { maxFortresses: 0 }
    };
    assert.throws(() => new QuickSearchAIProvider({
        ...options, modeId: 'classic', rulesetId: 'quick'
    }), /does not support mode\\/ruleset/);
    assert.throws(() => new QuickSearchAIProvider({
        ...options, modeId: 'quick', rulesetId: 'classic'
    }), /does not support mode\\/ruleset/);
});
