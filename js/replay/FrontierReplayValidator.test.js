import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { MatchHistory } from '../game/MatchHistory.js';
import { FrontierRuleset } from '../modes/FrontierRuleset.js';
import { createFrontierDecisionClockSaveData, FRONTIER_DECISION_TIME_MS } from '../modes/FrontierMode.js';
import { FrontierReplayValidator } from './FrontierReplayValidator.js';

function createPathMap(count = 20) {
    const areas = Array.from({ length: count }, (_, index) => ({ id: index + 1, center: [index * 10, 0] }));
    const adjacency = Object.fromEntries(Array.from({ length: count }, (_, index) => [
        index + 1, [index, index + 2].filter(id => id >= 1 && id <= count)
    ]));
    return {
        areas, adjacency,
        getAreaAtPoint: x => Math.max(1, Math.min(count, Math.round(x / 10) + 1))
    };
}

function createReplayFixture({ enemyTerritoryIntrusion = false } = {}) {
    const mapManager = createPathMap();
    const ruleset = new FrontierRuleset({ mapManager, maxFortresses: 1 });
    const territories = ruleset.initializeTerritories(1, 20);
    const game = new GameState();
    const redRoot = game.addNode(null, 0, 0, 1, 'red');
    game.addNode(null, 1, 0, 1, 'red');
    game.currentTurn = 'blue';
    game.addNode(null, 190, 0, 20, 'blue');
    game.addNode(null, 191, 0, 20, 'blue');
    if (enemyTerritoryIntrusion) {
        game.currentTurn = 'red';
        game.addNode(redRoot.id, 190, 0, 20, 'red');
    }
    const snapshot = { gameState: game.toJSON(), matchTracker: null, lastMatchResult: null };
    const history = MatchHistory.start(snapshot, { rulesetId: 'frontier', rulesetVersion: 1 });
    const data = {
        modeId: 'frontier', rulesetId: 'frontier', rulesVersion: 1,
        rulesetConfig: { maxFortresses: 1, territories: ruleset.getTerritoryConfig() },
        mapSeeds: mapManager.areas.map(area => area.center), areaCount: 20,
        redBaseId: 1, blueBaseId: 20, gamePhase: 'playing',
        gameState: game.toJSON(), matchTracker: null, lastMatchResult: null,
        clock: { version: 1, config: { initialTimeMs: 60_000, incrementMs: 0 },
            remainingMs: { red: 60_000, blue: 60_000 } }
    };
    return { data, history, mapManager, areaIds: new Set(mapManager.areas.map(area => area.id)) };
}

test('Frontier replay validates fixed territory metadata and mandatory clock', () => {
    const fixture = createReplayFixture();
    const game = FrontierReplayValidator.validate(fixture);
    assert.equal(game.getPlayerRootNodes('red').length, 2);
    assert.equal(game.getPlayerRootNodes('blue').length, 2);
});

test('Frontier replay rejects nodes inside the opponent exclusive territory', () => {
    const fixture = createReplayFixture({ enemyTerritoryIntrusion: true });
    assert.throws(() => FrontierReplayValidator.validate(fixture), /敌方专属领土/);
});

test('Frontier replay rejects non-standard time controls', () => {
    const fixture = createReplayFixture();
    fixture.data.clock.config.initialTimeMs = 180_000;
    assert.throws(() => FrontierReplayValidator.validate(fixture), /固定为 1 分钟/);
});

test('Frontier decision clock save data preserves both side balances as integers', () => {
    const saved = createFrontierDecisionClockSaveData({
        activeSide: null,
        remainingMs: { red: 2_345.8, blue: FRONTIER_DECISION_TIME_MS }
    }, 'red');
    assert.deepEqual(saved, {
        version: 1,
        remainingMs: { red: 2_345, blue: FRONTIER_DECISION_TIME_MS },
        activeSide: 'red'
    });
});

test('Frontier decision clock save data normalizes sides that have not started a turn', () => {
    const saved = createFrontierDecisionClockSaveData({
        activeSide: 'red',
        remainingMs: { red: 3_200, blue: 30_000 }
    }, 'red');
    assert.deepEqual(saved, {
        version: 1,
        remainingMs: { red: 3_200, blue: FRONTIER_DECISION_TIME_MS },
        activeSide: 'red'
    });
});
