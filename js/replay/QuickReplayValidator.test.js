import test from 'node:test';
import assert from 'node:assert/strict';
import { MapManager } from '../core/MapManager.js';
import { GameState } from '../game/GameState.js';
import { MatchHistory } from '../game/MatchHistory.js';
import { ReplaySession } from './ReplaySession.js';
import { formatReplayEvent } from './ReplayFormatter.js';
import { DEFAULT_REPLAY_VALIDATORS } from './ReplayValidatorRegistry.js';
import { createQuickTopologyState } from '../modes/QuickTopologyState.js';
import { QuickRuleset } from '../modes/QuickRuleset.js';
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

test('Quick v2 topology survives clone, JSON save/load, history and undo snapshots', () => {
    const input = fixture();
    const original = GameState.fromJSON(input.data.gameState);
    const clone = original.clone();
    clone.quickState.budgets.red.current -= 1;
    assert.notEqual(original.quickState.budgets.red.current, clone.quickState.budgets.red.current);

    const restored = GameState.fromJSON(original.toJSON());
    assert.deepEqual(restored.quickState, original.quickState);

    const history = MatchHistory.start({
        gameState: original.toJSON(), matchTracker: null, lastMatchResult: null
    }, { rulesetId: 'quick', rulesetVersion: 2 });
    const before = MatchHistory.capture({
        gameState: original.toJSON(), matchTracker: null, lastMatchResult: null
    });
    const afterState = original.clone();
    afterState.quickState.round++;
    const after = MatchHistory.capture({
        gameState: afterState.toJSON(), matchTracker: null, lastMatchResult: null
    });
    history.recordAction({
        side: 'red',
        action: { type: 'growth', owner: 'red', parentNodeId: 1, targetAreaId: 2, nodeId: 1, isAttack: false },
        beforeSnapshot: before,
        afterSnapshot: after
    });
    const restoredHistory = MatchHistory.fromJSON(history.toJSON());
    const undo = restoredHistory.undoLatestAction('red');
    assert.deepEqual(undo.snapshot.gameState.quickState, original.quickState);
});

test('Quick v2 rule events are preserved in the replay timeline and formatted', () => {
    const input = fixture();
    const game = GameState.fromJSON(input.data.gameState);
    const history = MatchHistory.start({
        gameState: game.toJSON(), matchTracker: null, lastMatchResult: null
    }, { rulesetId: 'quick', rulesetVersion: 2 });
    const before = MatchHistory.capture({
        gameState: game.toJSON(), matchTracker: null, lastMatchResult: null
    });
    const afterGame = game.clone();
    afterGame.quickState.eventLog.push({
        type: 'beacon-captured', round: 4, beaconId: 1, areaId: 7, side: 'red'
    });
    const after = MatchHistory.capture({
        gameState: afterGame.toJSON(), matchTracker: null, lastMatchResult: null
    });
    history.recordAction({
        side: 'red',
        action: { type: 'growth', owner: 'red', parentNodeId: 1, targetAreaId: 7, nodeId: 1, isAttack: false },
        beforeSnapshot: before,
        afterSnapshot: after
    });
    const session = new ReplaySession({
        schemaVersion: 3, modeId: 'quick', rulesetId: 'quick', rulesVersion: 2
    }, { history });
    const event = session.getTimelineEntryAt(1).events[0];
    assert.equal(event.type, 'beacon-captured');
    assert.equal(event.source, 'quick');
    assert.match(formatReplayEvent(event).title, /夺取信标/);
});

test('Quick replay registry keeps v1 history and adds v2 without fallback', () => {
    assert.equal(DEFAULT_REPLAY_VALIDATORS.isSupported({
        modeId: 'quick', rulesetId: 'quick', rulesVersion: 1
    }), true);
    assert.equal(DEFAULT_REPLAY_VALIDATORS.isSupported({
        modeId: 'quick', rulesetId: 'quick', rulesVersion: 2
    }), true);
    assert.equal(DEFAULT_REPLAY_VALIDATORS.isSupported({
        modeId: 'quick', rulesetId: 'quick', rulesVersion: 3
    }), false);
});

test('Quick 1.1 replay deterministically replays prune and cut-edge actions', () => {
    const input = fixture();
    const game = new GameState();
    game.currentTurn = 'red';
    game.quickState = createQuickTopologyState(24, [8, 16, 22], {}, '1.1');
    game.quickState.phase = 'open';
    const point = areaId => input.data.mapSeeds[areaId - 1];
    const redRootPoint = point(1);
    const redBranchPoint = point(7);
    const pruneLeafPoint = point(13);
    const cutLeafPoint = point(8);
    const blueRootPoint = point(24);
    const redRoot = game.addNode(null, redRootPoint[0], redRootPoint[1], 1, 'red');
    const redBranch = game.addNode(redRoot.id, redBranchPoint[0], redBranchPoint[1], 7, 'red');
    const pruneLeaf = game.addNode(redBranch.id, pruneLeafPoint[0], pruneLeafPoint[1], 13, 'red');
    const cutLeaf = game.addNode(redBranch.id, cutLeafPoint[0], cutLeafPoint[1], 8, 'red');
    game.currentTurn = 'blue';
    game.addNode(null, blueRootPoint[0], blueRootPoint[1], 24, 'blue');
    game.currentTurn = 'red';
    const ruleset = new QuickRuleset({
        mapManager: input.mapManager, areaCount: 24, rulesetVersion: '1.1'
    });
    const initial = MatchHistory.capture({
        gameState: game.toJSON(), matchTracker: null, lastMatchResult: null
    });
    const history = MatchHistory.start(initial, { rulesetId: 'quick', rulesetVersion: 2 });

    const beforePrune = MatchHistory.capture({
        gameState: game.toJSON(), matchTracker: null, lastMatchResult: null
    });
    assert.equal(ruleset.executePruneAction(game, pruneLeaf.id, 'red').ok, true);
    ruleset.advanceTurn(game);
    const afterPrune = MatchHistory.capture({
        gameState: game.toJSON(), matchTracker: null, lastMatchResult: null
    });
    history.recordAction({
        side: 'red', action: { type: 'prune', owner: 'red', nodeId: pruneLeaf.id },
        beforeSnapshot: beforePrune, afterSnapshot: afterPrune
    });

    const beforeCut = MatchHistory.capture({
        gameState: game.toJSON(), matchTracker: null, lastMatchResult: null
    });
    assert.equal(ruleset.executeCutEdgeAction(game, redBranch.id, cutLeaf.id, 'blue').ok, true);
    ruleset.advanceTurn(game);
    const afterCut = MatchHistory.capture({
        gameState: game.toJSON(), matchTracker: null, lastMatchResult: null
    });
    history.recordAction({
        side: 'blue', action: { type: 'cut-edge', owner: 'blue', parentId: redBranch.id, childId: cutLeaf.id },
        beforeSnapshot: beforeCut, afterSnapshot: afterCut
    });

    input.data.rulesetVersion = '1.1';
    input.data.rulesetConfig = {
        maxFortresses: 1,
        quickExtensions: { ...game.quickState.extensions }
    };
    input.data.gameState = game.toJSON();
    input.data.matchHistory = history.toJSON();
    const areaIds = new Set(input.mapManager.areas.map(area => area.id));
    const restored = QuickReplayValidator.validate({ ...input, history, areaIds });
    assert.equal(restored.quickState.rulesetVersion, '1.1');
    assert.equal(restored.quickState.prunedNodes.length, 1);
    assert.equal(restored.quickState.unstableEdges.length, 1);
});
