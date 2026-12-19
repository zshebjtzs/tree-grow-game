import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { GameState } from '../js/game/GameState.js';
import { MatchHistory } from '../js/game/MatchHistory.js';
import { ReplaySaveValidator, repairSingleTrunkTerminalHistoryGap } from '../js/replay/ReplaySaveValidator.js';
import { DIFFICULTY_LEVELS } from '../js/ai/DifficultyProfiles.js';

function createFixture({ includeHistory = true, difficulty = 'medium' } = {}) {
    const seeds = Array.from({ length: 50 }, (_, i) => [
        90 + (i % 10) * 170,
        100 + Math.floor(i / 10) * 200
    ]);
    const initial = new GameState();
    initial.addNode(null, seeds[0][0], seeds[0][1], 1, 'red');
    initial.addNode(null, seeds[1][0], seeds[1][1], 2, 'blue');
    const before = MatchHistory.capture({ gameState: initial.toJSON(), matchTracker: null, lastMatchResult: null });
    const afterGame = initial.clone();
    const child = afterGame.addNode(1, seeds[2][0], seeds[2][1], 3, 'red');
    afterGame.currentTurn = 'blue';
    const after = MatchHistory.capture({ gameState: afterGame.toJSON(), matchTracker: null, lastMatchResult: null });
    const history = MatchHistory.start(before);
    history.recordAction({
        side: 'red',
        action: { type: 'growth', owner: 'red', parentNodeId: 1, targetAreaId: 3, nodeId: child.id, isAttack: false },
        beforeSnapshot: before,
        afterSnapshot: after,
        completedAt: 10
    });
    const data = {
        schemaVersion: 2,
        gameState: afterGame.toJSON(),
        mapSeeds: seeds,
        redBaseId: 1,
        blueBaseId: 2,
        gamePhase: 'playing',
        isAIMode: false,
        playerSide: 'red',
        difficulty,
        matchTracker: null,
        lastMatchResult: null,
        ...(includeHistory ? { matchHistory: history.toJSON() } : {})
    };
    return { data, before, after };
}

test('repairs the legacy Single Trunk terminal snapshot overwrite without changing valid histories', () => {
    const initial = { gameState: { isGameOver: false }, matchTracker: { finished: false }, lastMatchResult: null };
    const beforeFinal = { gameState: { isGameOver: false, marker: 2 }, matchTracker: { finished: false }, lastMatchResult: null };
    const terminal = { gameState: { isGameOver: true, marker: 3 }, matchTracker: { finished: true }, lastMatchResult: { winner: 'blue' } };
    const history = {
        actions: [
            { action: { type: 'growth' }, after: structuredClone(terminal) },
            { action: { type: 'growth' }, before: structuredClone(beforeFinal), after: structuredClone(terminal) }
        ]
    };
    const data = { modeId: 'single-trunk', rulesetId: 'single-trunk', ...structuredClone(terminal) };
    assert.equal(repairSingleTrunkTerminalHistoryGap(data, history), true);
    assert.deepEqual(history.actions[0].after, beforeFinal);

    const validHistory = {
        actions: [
            { action: { type: 'growth' }, after: structuredClone(beforeFinal) },
            { action: { type: 'growth' }, before: structuredClone(beforeFinal), after: structuredClone(terminal) }
        ]
    };
    assert.equal(repairSingleTrunkTerminalHistoryGap(data, validHistory), false);
});

test('validates a complete history and keeps its internal copy isolated from input data', () => {
    const { data } = createFixture();
    const result = ReplaySaveValidator.validate(data);
    assert.equal(result.history.actionCount, 1);
    assert.equal(result.warnings.length, 0);
    assert.equal(result.metadata.redBaseId, 1);
    result.history.actions.length = 0;
    assert.equal(data.matchHistory.actions.length, 1);
});

test('legacy save without history is replayable only as its saved position', () => {
    const { data } = createFixture({ includeHistory: false });
    const result = ReplaySaveValidator.validate(data);
    assert.equal(result.history.actionCount, 0);
    assert.equal(result.history.historyIncomplete, true);
    assert.equal(result.warnings.length, 1);
});

test('rejects invalid map, broken action chain, and mismatched history tip', () => {
    const invalidMap = createFixture().data;
    invalidMap.mapSeeds[0][0] = 9999;
    assert.throws(() => ReplaySaveValidator.validate(invalidMap), /地图种子/);

    const brokenChain = createFixture().data;
    brokenChain.matchHistory.actions[0].before.gameState.currentTurn = 'blue';
    assert.throws(() => ReplaySaveValidator.validate(brokenChain), /无法衔接/);

    const mismatchedTip = createFixture().data;
    mismatchedTip.gameState.currentTurn = 'red';
    assert.throws(() => ReplaySaveValidator.validate(mismatchedTip), /末端快照/);
});

test('rejects invalid node coordinates and unknown action types', () => {
    const invalidNode = createFixture().data;
    invalidNode.gameState.nodes[0].x = 1799;
    assert.throws(() => ReplaySaveValidator.validate(invalidNode), /地图区域不一致/);

    const invalidAction = createFixture().data;
    invalidAction.matchHistory.actions[0].action.type = 'teleport';
    assert.throws(() => ReplaySaveValidator.validate(invalidAction), /未知行动类型/);
});

test('skip actions are retained as timeline steps without requiring a map change', () => {
    const { data, after } = createFixture();
    const history = MatchHistory.fromJSON(data.matchHistory);
    const skipped = structuredClone(after);
    skipped.gameState.currentTurn = 'red';
    history.recordAction({
        side: 'blue',
        action: { type: 'skip', owner: 'blue' },
        beforeSnapshot: after,
        afterSnapshot: skipped,
        completedAt: 20
    });
    data.matchHistory = history.toJSON();
    data.gameState = skipped.gameState;
    const result = ReplaySaveValidator.validate(data);
    assert.equal(result.history.actionCount, 2);
    assert.equal(result.history.actions[1].action.type, 'skip');
});

test('rejects a growth record whose path or node sequence is inconsistent', () => {
    const disconnectedPath = createFixture().data;
    disconnectedPath.matchHistory.actions[0].action.path = [1, 1, 3];
    assert.throws(() => ReplaySaveValidator.validate(disconnectedPath), /不连通的地图路径/);

    const invalidNodeSequence = createFixture().data;
    invalidNodeSequence.matchHistory.actions[0].action.nodeId = 9;
    assert.throws(() => ReplaySaveValidator.validate(invalidNodeSequence), /新节点编号/);
});

test('rejects a history action recorded for the wrong side to move', () => {
    const wrongTurn = createFixture().data;
    wrongTurn.matchHistory.initialSnapshot.gameState.currentTurn = 'blue';
    wrongTurn.matchHistory.actions[0].before.gameState.currentTurn = 'blue';
    assert.throws(() => ReplaySaveValidator.validate(wrongTurn), /行动方与行动前回合不一致/);
});


test('validates a long skip-only timeline while reusing the prior validated position', () => {
    const { data, after } = createFixture();
    const history = MatchHistory.fromJSON(data.matchHistory);
    let current = after;
    for (let i = 0; i < 250; i++) {
        const side = current.gameState.currentTurn;
        const next = structuredClone(current);
        next.gameState.currentTurn = side === 'red' ? 'blue' : 'red';
        history.recordAction({
            side,
            action: { type: 'skip', owner: side },
            beforeSnapshot: current,
            afterSnapshot: next,
            completedAt: 100 + i
        });
        current = next;
    }
    data.matchHistory = history.toJSON();
    data.gameState = current.gameState;
    const result = ReplaySaveValidator.validate(data);
    assert.equal(result.history.actionCount, 251);
    assert.equal(result.data.gameState.currentTurn, current.gameState.currentTurn);
});


test('validates the checked-in v1.7.0 save example through replay import', () => {
    const example = JSON.parse(readFileSync(
        new URL('../docs/examples/tree-grow-v1.7.0-save-example.json', import.meta.url),
        'utf8'
    ));
    const result = ReplaySaveValidator.validate(example);
    assert.equal(result.metadata.mode, 'pve');
    assert.equal(result.metadata.mapGeneratorVersion, 1);
    assert.equal(result.history.historyIncomplete, true);
    assert.ok(result.warnings.length > 0);
});

test('uses the shared migration path for v1.7 bare player configuration', () => {
    const { data } = createFixture({ difficulty: 'advanced' });
    data.isAIMode = true;
    data.playerSide = 'red';
    data.playersConfig = {
        red: { control: 'human', difficulty: null },
        blue: { control: 'ai', difficulty: 'advanced' }
    };
    const result = ReplaySaveValidator.validate(data);
    assert.deepEqual(result.metadata.playersConfig, data.playersConfig);
    assert.equal(result.metadata.mode, 'pve');
    assert.equal(result.metadata.migration.migrations[0].id, 'normalize-player-configuration');
});

test('uses the shared migration path for legacy saves without playersConfig', () => {
    const { data } = createFixture({ difficulty: 'advanced' });
    data.isAIMode = true;
    data.playerSide = 'blue';
    const result = ReplaySaveValidator.validate(data);
    assert.deepEqual(result.metadata.playersConfig, {
        red: { control: 'ai', difficulty: 'advanced' },
        blue: { control: 'human', difficulty: null }
    });
    assert.equal(result.metadata.migration.migrations[0].id, 'derive-player-configuration-from-legacy-fields');
});

test('accepts every canonical AI difficulty in replay save metadata', () => {
    for (const difficulty of DIFFICULTY_LEVELS) {
        const { data } = createFixture({ difficulty });
        const result = ReplaySaveValidator.validate(data);
        assert.equal(result.metadata.difficulty, difficulty);
    }
});

test('validates optional clock metadata without creating a live replay clock', () => {
    const { data } = createFixture();
    data.clock = { version: 1, config: { initialTimeMs: 300_000, incrementMs: 5_000 }, remainingMs: { red: 245_000, blue: 180_000 } };
    const result = ReplaySaveValidator.validate(data);
    assert.deepEqual(result.metadata.clock, data.clock);
    assert.deepEqual(result.data.clock, data.clock);
});

test('rejects malformed optional clock metadata during replay import', () => {
    const { data } = createFixture();
    data.clock = { version: 1, config: { initialTimeMs: 10_000, incrementMs: 0 }, remainingMs: { red: 1, blue: 1 } };
    assert.throws(() => ReplaySaveValidator.validate(data), /initialTimeMs/);
});


test('upgrades historical saves to an explicit legacy Classic replay identity', () => {
    const { data } = createFixture();
    const result = ReplaySaveValidator.validate(data);
    assert.equal(result.data.schemaVersion, 3);
    assert.equal(result.metadata.modeId, 'classic');
    assert.equal(result.metadata.rulesetId, 'classic');
    assert.equal(result.metadata.rulesVersion, 1);
    assert.equal(result.metadata.legacyMetadata, true);
});

test('accepts complete schema v3 identity metadata and preserves it in replay metadata', () => {
    const { data } = createFixture();
    data.schemaVersion = 3;
    data.modeId = 'classic';
    data.rulesetId = 'classic';
    data.rulesVersion = 1;
    data.engineVersion = '2.0.0';
    data.matchHistory.rulesetId = 'classic';
    const result = ReplaySaveValidator.validate(data);
    assert.equal(result.metadata.modeId, 'classic');
    assert.equal(result.metadata.rulesetId, 'classic');
    assert.equal(result.metadata.rulesVersion, 1);
    assert.equal(result.metadata.engineVersion, '2.0.0');
    assert.equal(result.metadata.legacyMetadata, false);
});

test('rejects unsupported explicit mode and ruleset identities instead of falling back to Classic', () => {
    const { data } = createFixture();
    data.schemaVersion = 3;
    data.modeId = 'unknown-mode';
    data.rulesetId = 'unknown-rules';
    data.rulesVersion = 1;
    data.engineVersion = '2.0.0';
    assert.throws(() => ReplaySaveValidator.validate(data), /不支持该存档对应的游戏模式或规则版本/);
});

test('rejects replay metadata that conflicts with the embedded history ruleset identity', () => {
    const { data } = createFixture();
    data.schemaVersion = 3;
    data.modeId = 'classic';
    data.rulesetId = 'classic';
    data.rulesVersion = 1;
    data.engineVersion = '2.0.0';
    data.matchHistory.rulesetId = 'other-rules';
    assert.throws(() => ReplaySaveValidator.validate(data), /元数据与棋谱规则身份不一致/);
});


test('validates Quick save identity and carries its ruleset configuration into replay metadata', () => {
    const { data } = createFixture({ includeHistory: false });
    data.schemaVersion = 3;
    data.modeId = 'quick';
    data.rulesetId = 'quick';
    data.rulesVersion = 1;
    data.engineVersion = '2.0.0';
    data.rulesetConfig = { maxFortresses: 1 };

    const result = ReplaySaveValidator.validate(data);
    assert.equal(result.metadata.modeId, 'quick');
    assert.equal(result.metadata.rulesetId, 'quick');
    assert.deepEqual(result.metadata.rulesetConfig, { maxFortresses: 1 });
    assert.equal(result.history.historyIncomplete, true);
});

test('rejects Quick replay metadata with a fortress cap above the map-derived maximum', () => {
    const { data } = createFixture({ includeHistory: false });
    data.schemaVersion = 3;
    data.modeId = 'quick';
    data.rulesetId = 'quick';
    data.rulesVersion = 1;
    data.engineVersion = '2.0.0';
    data.rulesetConfig = { maxFortresses: 3 };

    assert.throws(() => ReplaySaveValidator.validate(data), /堡垒上限/);
});

test('accepts Quick replay clock metadata without starting a live clock', () => {
    const { data } = createFixture({ includeHistory: false });
    data.schemaVersion = 3;
    data.modeId = 'quick';
    data.rulesetId = 'quick';
    data.rulesVersion = 1;
    data.engineVersion = '2.0.0';
    data.rulesetConfig = { maxFortresses: 1 };
    data.clock = {
        version: 1,
        config: { initialTimeMs: 300_000, incrementMs: 5_000 },
        remainingMs: { red: 245_000, blue: 180_000 }
    };

    const result = ReplaySaveValidator.validate(data);
    assert.deepEqual(result.metadata.clock, data.clock);
    assert.deepEqual(result.data.clock, data.clock);
});

test('new adaptive map dimensions are used to rebuild replay geometry', () => {
    const data = createFixture().data;
    data.mapDimensions = { width: 2400, height: 1600 };
    const result = ReplaySaveValidator.validate(data);
    assert.equal(result.mapManager.width, 2400);
    assert.equal(result.mapManager.height, 1600);
    assert.deepEqual(result.metadata.mapDimensions, { width: 2400, height: 1600 });
    assert.equal(result.metadata.mapDimensionsLegacy, false);
});

test('legacy replay without map dimensions keeps the historical fixed world', () => {
    const result = ReplaySaveValidator.validate(createFixture().data);
    assert.equal(result.mapManager.width, 1800);
    assert.equal(result.mapManager.height, 1200);
    assert.equal(result.metadata.mapDimensionsLegacy, true);
    assert.deepEqual(result.data.mapDimensions, { width: 1800, height: 1200 });
});

test('replay validator rejects malformed dimensions and seeds outside the declared world', () => {
    const malformed = createFixture().data;
    malformed.mapDimensions = { width: 1800, height: 1200, extra: 1 };
    assert.throws(() => ReplaySaveValidator.validate(malformed), /dimensions are invalid/);
    const outside = createFixture().data;
    outside.mapDimensions = { width: 1000, height: 1200 };
    assert.throws(() => ReplaySaveValidator.validate(outside), /尺寸/);
});
