import test from 'node:test';
import assert from 'node:assert/strict';
import { MapManager } from '../core/MapManager.js';
import { GameState } from '../game/GameState.js';
import { createQuickTopologyState } from '../modes/QuickTopologyState.js';
import { QuickReplayValidator, readQuickConfig } from './QuickReplayValidator.js';

function fixture() {
    const areaCount = 24;
    const mapSeeds = Array.from({ length: areaCount }, (_, index) => [
        90 + (index % 6) * 260,
        90 + Math.floor(index / 6) * 300
    ]);
    const mapManager = new MapManager(1800, 1200);
    mapManager.loadMapFromSeeds(mapSeeds);
    const game = new GameState();
    game.quickState = createQuickTopologyState(areaCount, [1, 2, 3]);
    const snapshot = { gameState: game.toJSON(), matchTracker: null, lastMatchResult: null };
    const data = {
        rulesVersion: 2, rulesetConfig: { maxFortresses: 1 },
        areaCount, mapSeeds, gameState: game.toJSON(),
        matchTracker: null, lastMatchResult: null
    };
    const history = { initialSnapshot: snapshot, actions: [] };
    return { data, history, mapManager };
}

test('Quick v2 replay accepts a valid initial topology snapshot', () => {
    const input = fixture();
    const areaIds = new Set(input.mapManager.areas.map(area => area.id));
    const game = QuickReplayValidator.validate({ ...input, areaIds });
    assert.equal(game.quickState.version, 2);
    assert.equal(game.quickState.phase, 'deploy');
});

test('Quick v2 replay rejects an altered budget without a matching ledger', () => {
    const input = fixture();
    input.data.gameState.quickState.budgets.red.current--;
    input.history.initialSnapshot.gameState.quickState.budgets.red.current--;
    const areaIds = new Set(input.mapManager.areas.map(area => area.id));
    assert.throws(() => QuickReplayValidator.validate({ ...input, areaIds }), /预算流水与余额不一致/);
});

test('Quick v2 configuration fixes the fortress cap at one', () => {
    const input = fixture();
    input.data.rulesetConfig.maxFortresses = 2;
    const areaIds = new Set(input.mapManager.areas.map(area => area.id));
    assert.throws(() => QuickReplayValidator.validate({ ...input, areaIds }), /堡垒上限必须为 1/);
});

test('Quick v1 config keeps its historical map-derived fortress range', () => {
    assert.equal(readQuickConfig({
        areaCount: 40, rulesetConfig: { maxFortresses: 2 }
    }), 2);
});
