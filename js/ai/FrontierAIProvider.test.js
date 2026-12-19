import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_PROVIDER_REGISTRY } from './AIProviderRegistry.js';

test('Frontier search AI is registered and binds its independent mode/ruleset identity', () => {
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
    const provider = AI_PROVIDER_REGISTRY.create('frontier-search', {
        modeId: 'frontier',
        rulesetId: 'frontier',
        difficulty: 'easy',
        adjacency,
        areaCenters,
        rulesetConfig: {
            maxFortresses: 1,
            territoryOwnerByArea,
            centralAreaId: 10,
            centralValue: 2
        }
    });
    assert.equal(provider.id, 'frontier-search');
    assert.throws(() => AI_PROVIDER_REGISTRY.create('frontier-search', {
        modeId: 'quick', rulesetId: 'quick'
    }), /does not support mode\/ruleset/);
});
