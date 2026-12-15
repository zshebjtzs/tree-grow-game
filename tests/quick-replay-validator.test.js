import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../js/game/GameState.js';
import { MatchHistory } from '../js/game/MatchHistory.js';
import { QuickReplayValidator } from '../js/replay/QuickReplayValidator.js';
import { normalizeClockSaveData } from '../js/clock/ClockConfig.js';

const mapSeeds = Array.from({ length: 20 }, (_, index) => [index * 10 + 10, 100]);
const areaIds = new Set(mapSeeds.map((_, index) => index + 1));
const mapManager = {
    adjacency: Object.fromEntries([...areaIds].map(id => [
        id, [...areaIds].filter(other => other !== id)
    ])),
    getAreaAtPoint(x) { return Math.round(x / 10); }
};

function createStateWithRoots() {
    const game = new GameState();
    game.addNode(null, 10, 100, 1, 'red');
    game.addNode(null, 20, 100, 2, 'blue');
    return game;
}

function createData(game, history, maxFortresses = 0) {
    return {
        schemaVersion: 3,
        modeId: 'quick',
        rulesetId: 'quick',
        rulesVersion: 1,
        engineVersion: '2.0.0',
        rulesetConfig: { maxFortresses },
        areaCount: mapSeeds.length,
        mapSeeds,
        redBaseId: 1,
        blueBaseId: 2,
        gamePhase: 'playing',
        gameState: game.toJSON(),
        matchTracker: null,
        lastMatchResult: null,
        matchHistory: history.toJSON()
    };
}

function validate(data) {
    return QuickReplayValidator.validate({
        data,
        history: MatchHistory.fromJSON(data.matchHistory),
        mapManager,
        areaIds
    });
}

test('accepts a valid Quick replay using the shared Classic state protocol', () => {
    const game = createStateWithRoots();
    const snapshot = MatchHistory.capture({
        gameState: game.toJSON(), matchTracker: null, lastMatchResult: null
    });
    const history = MatchHistory.start(snapshot, { rulesetId: 'quick', rulesetVersion: 1 });
    const data = createData(game, history);
    assert.equal(validate(data).nodes.length, 2);
});

test('accepts valid Quick clock metadata without starting a replay clock', () => {
    const game = createStateWithRoots();
    const snapshot = MatchHistory.capture({
        gameState: game.toJSON(), matchTracker: null, lastMatchResult: null
    });
    const history = MatchHistory.start(snapshot, { rulesetId: 'quick', rulesetVersion: 1 });
    const data = createData(game, history);
    data.clock = {
        version: 1,
        config: { initialTimeMs: 300_000, incrementMs: 5_000 },
        remainingMs: { red: 245_000, blue: 180_000 }
    };

    assert.deepEqual(normalizeClockSaveData(data.clock), data.clock);
    assert.equal(validate(data).nodes.length, 2);
});

test('rejects malformed Quick clock metadata', () => {
    const game = createStateWithRoots();
    const snapshot = MatchHistory.capture({
        gameState: game.toJSON(), matchTracker: null, lastMatchResult: null
    });
    const history = MatchHistory.start(snapshot, { rulesetId: 'quick', rulesetVersion: 1 });
    const data = createData(game, history);
    data.clock = {
        version: 1,
        config: { initialTimeMs: 10_000, incrementMs: 0 },
        remainingMs: { red: 1, blue: 1 }
    };

    assert.throws(() => validate(data), /initialTimeMs/);
});

test('rejects a Quick save containing more than two roots for one side', () => {
    const game = createStateWithRoots();
    const snapshot = MatchHistory.capture({
        gameState: game.toJSON(), matchTracker: null, lastMatchResult: null
    });
    const history = MatchHistory.start(snapshot, { rulesetId: 'quick', rulesetVersion: 1 });
    const data = createData(game, history);
    data.gameState.nodes.push(
        {
            id: 3, x: 10, y: 100, owner: 'red', parentId: null,
            childrenIds: [], isRoot: true, hasUsedRootGrowth: false,
            isDestroyed: false, isFrozen: false, areaId: 1
        },
        {
            id: 4, x: 10, y: 100, owner: 'red', parentId: null,
            childrenIds: [], isRoot: true, hasUsedRootGrowth: false,
            isDestroyed: false, isFrozen: false, areaId: 1
        }
    );
    data.gameState.nodeIdCounter = 4;
    assert.equal(GameState.fromJSON(data.gameState).getAliveNodesByOwner('red').filter(node => node.isRoot).length, 3);
    assert.throws(() => validate(data), /根节点数量超过/);
});

test('rejects a Quick save whose fortress count exceeds its configured cap', () => {
    const game = createStateWithRoots();
    const branch = game.addNode(1, 30, 100, 3, 'red');
    game.addNode(branch.id, 40, 100, 4, 'red');
    game.addNode(branch.id, 50, 100, 5, 'red');
    game.addNode(branch.id, 60, 100, 6, 'red');
    const snapshot = MatchHistory.capture({
        gameState: game.toJSON(), matchTracker: null, lastMatchResult: null
    });
    const history = MatchHistory.start(snapshot, { rulesetId: 'quick', rulesetVersion: 1 });
    assert.throws(() => validate(createData(game, history, 0)), /堡垒数量超过/);
});

test('rejects a recorded growth action that creates a fortress beyond the cap', () => {
    const beforeGame = createStateWithRoots();
    const branch = beforeGame.addNode(1, 30, 100, 3, 'red');
    beforeGame.addNode(branch.id, 40, 100, 4, 'red');
    beforeGame.addNode(branch.id, 50, 100, 5, 'red');
    const before = MatchHistory.capture({
        gameState: beforeGame.toJSON(), matchTracker: null, lastMatchResult: null
    });

    const afterGame = beforeGame.clone();
    // The snapshot remains within the fortress cap; the action envelope itself
    // is forged to claim an otherwise illegal fortress-forming move.
    afterGame.addNode(4, 60, 100, 6, 'red');
    afterGame.currentTurn = 'blue';
    const after = MatchHistory.capture({
        gameState: afterGame.toJSON(), matchTracker: null, lastMatchResult: null
    });
    const history = MatchHistory.start(before, { rulesetId: 'quick', rulesetVersion: 1 });
    history.recordAction({
        side: 'red',
        action: { type: 'growth', owner: 'red', parentNodeId: branch.id, targetAreaId: 6, nodeId: 6, isAttack: false },
        beforeSnapshot: before,
        afterSnapshot: after,
        completedAt: 10
    });
    assert.throws(() => validate(createData(afterGame, history, 0)), /违反快攻模式规则/);
});

test('accepts a legal fortress creation when the configured capacity is available', () => {
    const beforeGame = createStateWithRoots();
    const branch = beforeGame.addNode(1, 30, 100, 3, 'red');
    beforeGame.addNode(branch.id, 40, 100, 4, 'red');
    beforeGame.addNode(branch.id, 50, 100, 5, 'red');
    const before = MatchHistory.capture({
        gameState: beforeGame.toJSON(), matchTracker: null, lastMatchResult: null
    });

    const afterGame = beforeGame.clone();
    afterGame.addNode(branch.id, 60, 100, 6, 'red');
    afterGame.currentTurn = 'blue';
    const after = MatchHistory.capture({
        gameState: afterGame.toJSON(), matchTracker: null, lastMatchResult: null
    });
    const history = MatchHistory.start(before, { rulesetId: 'quick', rulesetVersion: 1 });
    history.recordAction({
        side: 'red',
        action: { type: 'growth', owner: 'red', parentNodeId: branch.id, targetAreaId: 6, nodeId: 6, isAttack: false },
        beforeSnapshot: before,
        afterSnapshot: after,
        completedAt: 10
    });
    assert.equal(validate(createData(afterGame, history, 1)).nodes.length, 6);
});

test('rejects a Quick replay with an invalid map-derived fortress cap', () => {
    const game = createStateWithRoots();
    const snapshot = MatchHistory.capture({
        gameState: game.toJSON(), matchTracker: null, lastMatchResult: null
    });
    const history = MatchHistory.start(snapshot, { rulesetId: 'quick', rulesetVersion: 1 });
    assert.throws(() => validate(createData(game, history, 2)), /堡垒上限/);
});
