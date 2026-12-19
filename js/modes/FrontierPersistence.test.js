import test from 'node:test';
import assert from 'node:assert/strict';
import { FrontierRuleset } from './FrontierRuleset.js';
import { restoreFrontierTerritories } from './FrontierTerritory.js';

function createPathMap(count = 20) {
    return {
        areas: Array.from({ length: count }, (_, index) => ({
            id: index + 1, center: [index * 10, 0]
        })),
        adjacency: Object.fromEntries(Array.from({ length: count }, (_, index) => [
            index + 1,
            [index, index + 2].filter(id => id >= 1 && id <= count)
        ]))
    };
}

test('Frontier persists and restores the exact fixed opening territory partition', () => {
    const mapManager = createPathMap();
    const original = new FrontierRuleset({ mapManager, maxFortresses: 1 });
    const generated = original.initializeTerritories(1, 20);
    const saved = original.getTerritoryConfig();

    const restored = new FrontierRuleset({ mapManager, maxFortresses: 1 });
    const loaded = restored.restoreTerritories(saved);
    assert.deepEqual(loaded.ownerByArea, generated.ownerByArea);
    assert.deepEqual(loaded.redTerritory, generated.redTerritory);
    assert.deepEqual(loaded.blueTerritory, generated.blueTerritory);
    assert.equal(restored.getTerritoryConfig().centralAreaId, generated.centralAreaId);
    assert.equal(restored.getTerritoryConfig().centralValue, generated.centralValue);
});

test('Frontier rejects a persisted ownership map that conflicts with its territory lists', () => {
    const mapManager = createPathMap();
    const original = new FrontierRuleset({ mapManager, maxFortresses: 1 });
    const generated = original.initializeTerritories(1, 20);
    const saved = original.getTerritoryConfig();
    const tampered = {
        ...saved,
        ownerByArea: { ...saved.ownerByArea, [generated.redTerritory[0]]: 'blue' }
    };
    assert.throws(() => restoreFrontierTerritories({
        territories: tampered,
        areas: mapManager.areas,
        adjacency: mapManager.adjacency,
        redBaseId: 1,
        blueBaseId: 20
    }), /owner|ownership/i);
});
