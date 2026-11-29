import test from 'node:test';
import assert from 'node:assert/strict';

import { GameState } from '../js/game/GameState.js';
import { MatchHistory } from '../js/game/MatchHistory.js';
import { ReplaySaveValidator } from '../js/replay/ReplaySaveValidator.js';
import { buildSaveHistorySamples } from '../scripts/collect-ai-save-history.js';

function createFixture({ includeHistory = true, mapGeneratorVersion = 1 } = {}) {
    const seeds = Array.from({ length: 50 }, (_, i) => [
        90 + (i % 10) * 170,
        100 + Math.floor(i / 10) * 200
    ]);
    const initial = new GameState();
    initial.addNode(null, seeds[0][0], seeds[0][1], 1, 'red');
    initial.addNode(null, seeds[1][0], seeds[1][1], 2, 'blue');
    const before = MatchHistory.capture({
        gameState: initial.toJSON(), matchTracker: null, lastMatchResult: null
    });
    const afterGame = initial.clone();
    const child = afterGame.addNode(1, seeds[2][0], seeds[2][1], 3, 'red');
    afterGame.currentTurn = 'blue';
    const after = MatchHistory.capture({
        gameState: afterGame.toJSON(), matchTracker: null, lastMatchResult: null
    });
    const history = MatchHistory.start(before);
    history.recordAction({
        side: 'red',
        action: {
            type: 'growth', owner: 'red', parentNodeId: 1,
            targetAreaId: 3, nodeId: child.id, isAttack: false
        },
        beforeSnapshot: before,
        afterSnapshot: after,
        completedAt: 10
    });
    const data = {
        schemaVersion: 2,
        gameState: afterGame.toJSON(),
        mapSeeds: seeds,
        generationSeed: 12345,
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
    return data;
}

test('collects teacher-labeled samples from validated historical positions without changing history', () => {
    const data = createFixture();
    const validated = ReplaySaveValidator.validate(data);
    const beforeActionCount = validated.history.actions.length;
    const result = buildSaveHistorySamples(data, validated, { difficulty: 'beginner' });

    assert.equal(result.historyActionCount, 1);
    assert.equal(result.samples.length, 1);
    assert.equal(validated.history.actions.length, beforeActionCount);
    const sample = result.samples[0];
    assert.equal(sample.source.kind, 'save-history');
    assert.equal(sample.position.sideToMove, 'red');
    assert.equal(sample.map.seed, 12345);
    assert.equal(sample.mapGeneratorVersion, '1');
    assert.equal(sample.rulesVersion, 'classic-v1');
    assert.equal(sample.labels.teacherPolicy?.kind, 'chosen-action');
    assert.equal(sample.labels.teacherPolicy?.actions.length, 1);
    assert.equal(sample.labels.teacherPolicy?.actions[0].probability, 1);
    assert.equal(sample.labels.teacherValue, null);
    assert.equal(sample.labels.outcome, null);
    assert.equal(sample.legalActions.some(action =>
        action.parentNodeId === sample.labels.teacherPolicy.actions[0].action.parentNodeId &&
        action.targetAreaId === sample.labels.teacherPolicy.actions[0].action.targetAreaId
    ), true);
    assert.equal(JSON.stringify(sample).includes('fileName'), false);
});

test('refuses histories without a complete action timeline', () => {
    const data = createFixture({ includeHistory: false });
    const validated = ReplaySaveValidator.validate(data);
    assert.throws(
        () => buildSaveHistorySamples(data, validated),
        /complete, non-empty match history/
    );
});

test('refuses saves whose map generator version cannot be tied to the current generator', () => {
    const data = createFixture({ mapGeneratorVersion: 999 });
    const validated = ReplaySaveValidator.validate(data);
    assert.throws(
        () => buildSaveHistorySamples(data, validated),
        /does not match the current verified generator/
    );
});

test('does not invent a confirmed outcome for an unfinished history', () => {
    const data = createFixture();
    const validated = ReplaySaveValidator.validate(data);
    const result = buildSaveHistorySamples(data, validated);
    assert.equal(result.outcomeAttached, false);
    assert.equal(result.samples[0].labels.outcome, null);
});
