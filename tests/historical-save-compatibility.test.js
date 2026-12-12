import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../js/game/GameState.js';
import { MatchHistory } from '../js/game/MatchHistory.js';
import { ReplaySaveValidator } from '../js/replay/ReplaySaveValidator.js';
import { migrateSaveData } from '../js/storage/SaveMigration.js';
import { assessHistoricalSaveCompatibility } from '../js/storage/HistoricalSaveCompatibility.js';

function createSave({ includeHistory = true, schemaVersion = 2, mapGeneratorVersion = 1, rulesetVersion = 1 } = {}) {
    const seeds = Array.from({ length: 50 }, (_, i) => [
        90 + (i % 10) * 170,
        100 + Math.floor(i / 10) * 200
    ]);
    const initial = new GameState();
    initial.addNode(null, seeds[0][0], seeds[0][1], 1, 'red');
    initial.addNode(null, seeds[1][0], seeds[1][1], 2, 'blue');
    const before = MatchHistory.capture({
        gameState: initial.toJSON(),
        matchTracker: null,
        lastMatchResult: null
    });
    const afterGame = initial.clone();
    const child = afterGame.addNode(1, seeds[2][0], seeds[2][1], 3, 'red');
    afterGame.currentTurn = 'blue';
    const after = MatchHistory.capture({
        gameState: afterGame.toJSON(),
        matchTracker: null,
        lastMatchResult: null
    });
    const history = MatchHistory.start(before, { rulesetVersion });
    history.recordAction({
        side: 'red',
        action: {
            type: 'growth',
            owner: 'red',
            parentNodeId: 1,
            targetAreaId: 3,
            nodeId: child.id,
            isAttack: false
        },
        beforeSnapshot: before,
        afterSnapshot: after,
        completedAt: 10
    });

    return {
        schemaVersion,
        gameState: afterGame.toJSON(),
        mapSeeds: seeds,
        areaCount: seeds.length,
        mapGeneratorVersion,
        redBaseId: 1,
        blueBaseId: 2,
        gamePhase: 'playing',
        isAIMode: false,
        playerSide: 'red',
        difficulty: 'medium',
        matchTracker: null,
        lastMatchResult: null,
        ...(includeHistory ? { matchHistory: history.toJSON() } : {})
    };
}

test('admits a complete save only when replay and all training versions match', () => {
    const raw = createSave();
    const result = assessHistoricalSaveCompatibility(raw, {
        expectedMapGeneratorVersion: 1,
        expectedRulesetVersion: 1
    });

    assert.deepEqual(result.status, {
        readable: true,
        positionRestorable: true,
        replayable: true,
        trainingEligible: true
    });
    assert.equal(result.history.actionCount, 1);
    assert.deepEqual(raw.playersConfig, undefined);
});

test('keeps a snapshot-only legacy save restorable but excludes it from replay and training', () => {
    const result = assessHistoricalSaveCompatibility(createSave({ includeHistory: false }), {
        expectedMapGeneratorVersion: 1,
        expectedRulesetVersion: 1
    });

    assert.deepEqual(result.status, {
        readable: true,
        positionRestorable: true,
        replayable: false,
        trainingEligible: false
    });
    assert.ok(result.reasons.some(reason => reason.code === 'history-incomplete'));
});

test('rejects training when the map generator version differs', () => {
    const result = assessHistoricalSaveCompatibility(createSave(), {
        expectedMapGeneratorVersion: 2,
        expectedRulesetVersion: 1
    });

    assert.equal(result.status.replayable, true);
    assert.equal(result.status.trainingEligible, false);
    assert.ok(result.reasons.some(reason => reason.code === 'map-generator-version-mismatch'));
});

test('rejects training when the save ruleset version differs', () => {
    const raw = createSave();
    raw.rulesetVersion = 2;
    const result = assessHistoricalSaveCompatibility(raw, {
        expectedMapGeneratorVersion: 1,
        expectedRulesetVersion: 1
    });

    assert.equal(result.status.replayable, true);
    assert.equal(result.status.trainingEligible, false);
    assert.ok(result.reasons.some(reason => reason.code === 'ruleset-version-mismatch'));
});

test('rejects training when the history ruleset version differs from the target', () => {
    const raw = createSave({ rulesetVersion: 2 });
    raw.rulesetVersion = 1;
    const result = assessHistoricalSaveCompatibility(raw, {
        expectedMapGeneratorVersion: 1,
        expectedRulesetVersion: 1
    });

    assert.equal(result.status.replayable, true);
    assert.equal(result.status.trainingEligible, false);
    assert.ok(result.reasons.some(reason => reason.code === 'history-ruleset-version-mismatch'));
    assert.ok(result.reasons.some(reason => reason.code === 'source-history-ruleset-version-conflict'));
});

test('does not treat a missing schema version as a training-compatible format', () => {
    const raw = createSave();
    delete raw.schemaVersion;
    const result = assessHistoricalSaveCompatibility(raw, {
        expectedMapGeneratorVersion: 1,
        expectedRulesetVersion: 1
    });

    assert.equal(result.status.positionRestorable, true);
    assert.equal(result.status.trainingEligible, false);
    assert.ok(result.reasons.some(reason => reason.code === 'schema-version-unknown'));
});

test('reports unsupported schemas as unreadable without attempting replay', () => {
    const result = assessHistoricalSaveCompatibility({ schemaVersion: 99 });

    assert.deepEqual(result.status, {
        readable: false,
        positionRestorable: false,
        replayable: false,
        trainingEligible: false
    });
    assert.equal(result.reasons[0].code, 'migration-rejected');
});

test('reports malformed replay data separately from readable payload metadata', () => {
    const raw = createSave();
    raw.gameState.nodes[0].x = 9999;
    const result = assessHistoricalSaveCompatibility(raw, {
        expectedMapGeneratorVersion: 1,
        expectedRulesetVersion: 1
    });

    assert.equal(result.status.readable, true);
    assert.equal(result.status.positionRestorable, false);
    assert.equal(result.status.replayable, false);
    assert.equal(result.status.trainingEligible, false);
    assert.equal(result.reasons[0].code, 'replay-validation-failed');
});

test('replay validation can reuse a previously computed migration result', () => {
    const raw = createSave();
    const migration = migrateSaveData(raw);
    const validated = ReplaySaveValidator.validate(raw, { migration });
    assert.equal(validated.history.actionCount, 1);
    assert.equal(validated.metadata.migration.targetSchemaVersion, migration.report.targetSchemaVersion);
});

test('returns the validated replay representation only when explicitly requested', () => {
    const raw = createSave();
    const withoutInternalResult = assessHistoricalSaveCompatibility(raw, {
        expectedMapGeneratorVersion: 1,
        expectedRulesetVersion: 1
    });
    const withInternalResult = assessHistoricalSaveCompatibility(raw, {
        expectedMapGeneratorVersion: 1,
        expectedRulesetVersion: 1,
        includeValidated: true
    });

    assert.equal(withoutInternalResult.validated, null);
    assert.equal(withInternalResult.status.trainingEligible, true);
    assert.equal(withInternalResult.validated.history.actionCount, 1);
});
