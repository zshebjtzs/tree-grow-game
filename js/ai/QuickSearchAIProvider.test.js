import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { AI_PROVIDER_REGISTRY } from './AIProviderRegistry.js';
import { QuickSearchAIProvider } from './QuickSearchAIProvider.js';
import { createQuickTopologyState } from '../modes/QuickTopologyState.js';

const areaCenters = Array.from({ length: 24 }, (_, index) => [index * 10, 0]);
const adjacency = Object.fromEntries(areaCenters.map((_, index) => [
    index + 1,
    areaCenters.map((__, neighbor) => neighbor + 1).filter(id => id !== index + 1)
]));
function createProvider() {
    return new QuickSearchAIProvider({
        modeId: 'quick', rulesetId: 'quick', difficulty: 'beginner',
        adjacency, areaCenters, rulesetConfig: {}
    });
}
test('Quick Search provider is registered with its own identity', () => {
    assert.equal(AI_PROVIDER_REGISTRY.has('quick-search'), true);
    assert.equal(createProvider().id, 'quick-search');
});
test('Quick Search provider preserves an immediate winning decision', () => {
    const game = new GameState();
    game.currentTurn = 'blue';
    game.quickState = createQuickTopologyState(24, [8, 16, 22]);
    game.quickState.phase = 'open';
    game.addNode(null, 50, 0, 6, 'red');
    const blueRoot = game.addNode(null, 40, 0, 5, 'blue');
    const provider = createProvider();
    const result = provider.decide({
        gameStateData: { ...game.toJSON(), redBaseId: 6, blueBaseId: 5 },
        playerSide: 'blue'
    });
    assert.equal(provider.id, 'quick-search');
    assert.equal(result.move.parentNodeId, blueRoot.id);
    assert.equal(result.move.targetAreaId, 6);
});
test('Quick Search provider rejects unsupported mode and ruleset identities', () => {
    const options = { difficulty: 'beginner', adjacency, areaCenters, rulesetConfig: {} };
    assert.throws(() => new QuickSearchAIProvider({ ...options, modeId: 'classic', rulesetId: 'quick' }), /does not support mode\/ruleset/);
    assert.throws(() => new QuickSearchAIProvider({ ...options, modeId: 'quick', rulesetId: 'classic' }), /does not support mode\/ruleset/);
});
