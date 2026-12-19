import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { FrontierRuleset } from './FrontierRuleset.js';
import { FRONTIER_CLOCK_CONFIG } from './FrontierMode.js';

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

test('Frontier clock contract is fixed to one minute with zero increment', () => {
    assert.deepEqual(FRONTIER_CLOCK_CONFIG, { initialTimeMs: 60_000, incrementMs: 0 });
});

test('Frontier ruleset exposes score snapshots based on current neutral-area control', () => {
    const mapManager = createPathMap();
    const ruleset = new FrontierRuleset({ mapManager, maxFortresses: 1 });
    const territories = ruleset.initializeTerritories(1, 20);
    const game = new GameState();
    const redRoot = game.addNode(null, 0, 0, 1, 'red');
    const neutralArea = territories.neutralAreaIds.find(id => id !== territories.centralAreaId);
    const central = territories.centralAreaId;
    game.addNode(redRoot.id, neutralArea * 10, 0, neutralArea, 'red');
    game.currentTurn = 'blue';
    const blueRoot = game.addNode(null, 190, 0, 20, 'blue');
    game.addNode(blueRoot.id, central * 10, 0, central, 'blue');

    const snapshot = ruleset.getScoreSnapshot(game);
    assert.equal(snapshot.scores.red, 1);
    assert.equal(snapshot.scores.blue, territories.centralValue);
    assert.equal(snapshot.controlByArea[neutralArea], 'red');
    assert.equal(snapshot.controlByArea[central], 'blue');
});

test('Frontier victory evaluation never uses base invasion or root destruction', () => {
    const ruleset = new FrontierRuleset({ mapManager: createPathMap(), maxFortresses: 1 });
    const game = new GameState();
    assert.equal(ruleset.getVictoryResult(game, {
        owner: 'red', targetAreaId: 20, enemyBaseId: 20
    }), null);
    assert.equal(ruleset.getVictoryResult(game), null);
});
