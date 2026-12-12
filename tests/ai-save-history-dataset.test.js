import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

import { GameState } from '../js/game/GameState.js';
import { MatchHistory } from '../js/game/MatchHistory.js';
import { ReplaySaveValidator } from '../js/replay/ReplaySaveValidator.js';
import { buildSaveHistorySamples, collectSaveHistoryFiles, summarizeSaveHistorySamples, writeJsonFile } from '../scripts/collect-ai-save-history.js';

function createFixture({ includeHistory = true, mapGeneratorVersion = 1, completed = false } = {}) {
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
    if (completed) afterGame.isGameOver = true;
    const tracker = completed ? {
        schemaVersion: 1, startedAt: 1, endedAt: 20, mode: 'pvp', difficulty: 'medium',
        playersConfig: null, historyIncomplete: false, totalTurns: 1,
        players: {
            red: { growthCount: 1, attackCount: 0, successfulAttackCount: 0, destroyedNodes: 0, freezeCount: 0, rootDestroyedCount: 0, maxTreeSize: 2, maxBranching: 1, maxDepth: 1, uniqueAreas: [1, 3] },
            blue: { growthCount: 0, attackCount: 0, successfulAttackCount: 0, destroyedNodes: 0, freezeCount: 0, rootDestroyedCount: 0, maxTreeSize: 1, maxBranching: 0, maxDepth: 0, uniqueAreas: [2] }
        },
        events: [{ id: 1, type: 'VICTORY', side: 'red', turn: 1, at: 20, reason: 'enemy_base_reached' }],
        maxDestructionPerAttack: { red: 0, blue: 0 }, rootCounts: { red: 1, blue: 1 }, finished: true
    } : null;
    const result = completed ? { schemaVersion: 1, winner: 'red' } : null;
    const after = MatchHistory.capture({
        gameState: afterGame.toJSON(), matchTracker: tracker, lastMatchResult: result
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
        matchTracker: tracker,
        lastMatchResult: result,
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
    assert.equal(typeof sample.labels.teacherPolicy.searchConfig.tacticalSignals, 'object');
    assert.equal(
        Object.values(sample.labels.teacherPolicy.searchConfig.tacticalSignals)
            .every(value => value === null || typeof value === 'boolean'),
        true
    );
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

test('attaches outcome only when terminal result and finished tracker agree', () => {
    const data = createFixture({ completed: true });
    const validated = ReplaySaveValidator.validate(data);
    const result = buildSaveHistorySamples(data, validated, { difficulty: 'beginner' });
    assert.equal(result.outcomeAttached, true);
    assert.deepEqual(result.samples[0].labels.outcome, {
        winner: 'red',
        result: 'win',
        perspective: 'red',
        value: 1,
        termination: 'enemy_base_reached',
        gameComplete: true
    });
});

test('writes strict JSON with a real trailing newline and creates parent directories', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-save-history-'));
    try {
        const output = join(directory, 'nested', 'samples.json');
        writeJsonFile(output, { schemaVersion: 1, samples: [] });
        const text = readFileSync(output, 'utf8');
        assert.equal(text.endsWith('\n'), true);
        assert.equal(text.endsWith('\\n'), false);
        assert.deepEqual(JSON.parse(text), { schemaVersion: 1, samples: [] });
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('summarizes label coverage, independent groups and teacher search completion', () => {
    const data = createFixture();
    const validated = ReplaySaveValidator.validate(data);
    const { samples } = buildSaveHistorySamples(data, validated, { difficulty: 'beginner' });
    const summary = summarizeSaveHistorySamples(samples);
    assert.equal(summary.uniqueGameCount, 1);
    assert.equal(summary.uniqueSplitGroupCount, 1);
    assert.equal(summary.uniqueMapSeedCount, 1);
    assert.equal(summary.labelCoverage.teacherPolicy, 1);
    assert.equal(summary.labelCoverage.teacherValue, 0);
    assert.equal(summary.labelCoverage.outcome, 0);
    assert.equal(Object.values(summary.searchCompletion.tacticalDecisionComplete).reduce((sum, count) => sum + count, 0), 1);
    assert.equal(Object.values(summary.searchCompletion.completedDepth).reduce((sum, count) => sum + count, 0), 1);
});


test('save-history collector imports only saves approved by the compatibility gate', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-compatibility-gate-'));
    try {
        const eligible = createFixture();
        const unknownSchema = createFixture();
        delete unknownSchema.schemaVersion;
        const incomplete = createFixture({ includeHistory: false });
        const conflictingRules = createFixture();
        conflictingRules.rulesetVersion = 1;
        conflictingRules.matchHistory.rulesetVersion = 2;

        const cases = [
            ['eligible.json', eligible],
            ['unknown-schema.json', unknownSchema],
            ['incomplete-history.json', incomplete],
            ['conflicting-rules.json', conflictingRules]
        ];
        const paths = cases.map(([name, data]) => {
            const path = join(directory, name);
            writeFileSync(path, JSON.stringify(data), 'utf8');
            return path;
        });

        const result = collectSaveHistoryFiles(paths, { difficulty: 'beginner' });
        assert.equal(result.report.importedFileCount, 1);
        assert.equal(result.report.compatibilityRejectedFileCount, 3);
        assert.equal(result.report.failures.length, 0);
        assert.equal(result.samples.length, 1);
        assert.equal(result.report.files[0].compatibility.schemaVersion, 2);
        assert.equal(result.report.files[0].compatibility.rulesetVersion, 1);
        assert.deepEqual(
            result.report.compatibilityRejected.map(item => item.fileName).sort(),
            ['conflicting-rules.json', 'incomplete-history.json', 'unknown-schema.json']
        );
        const conflict = result.report.compatibilityRejected.find(item => item.fileName === 'conflicting-rules.json');
        assert.ok(conflict.reasons.some(reason => reason.code === 'source-history-ruleset-version-conflict'));
        const unknown = result.report.compatibilityRejected.find(item => item.fileName === 'unknown-schema.json');
        assert.ok(unknown.reasons.some(reason => reason.code === 'schema-version-unknown'));
        const incompleteResult = result.report.compatibilityRejected.find(item => item.fileName === 'incomplete-history.json');
        assert.ok(incompleteResult.reasons.some(reason => reason.code === 'history-incomplete'));
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('save-history collector reports unreadable files separately from compatibility rejections', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-save-read-error-'));
    try {
        const invalid = join(directory, 'broken.json');
        writeFileSync(invalid, '{not-json', 'utf8');
        const missing = join(directory, 'missing.sav');
        const result = collectSaveHistoryFiles([invalid, missing], { difficulty: 'beginner' });
        assert.equal(result.report.importedFileCount, 0);
        assert.equal(result.report.compatibilityRejectedFileCount, 0);
        assert.equal(result.report.failures.length, 2);
        assert.equal(result.report.failures.some(item => item.error === 'file-not-found'), true);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('keeps the checked-in v1.7.0 snapshot example out of the training dataset', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-v17-compatibility-'));
    try {
        const example = JSON.parse(readFileSync(
            new URL('../docs/examples/tree-grow-v1.7.0-save-example.json', import.meta.url),
            'utf8'
        ));
        const input = join(directory, 'tree-grow-v1.7.0-save-example.json');
        writeFileSync(input, JSON.stringify(example), 'utf8');

        const result = collectSaveHistoryFiles([input], { difficulty: 'beginner' });
        assert.equal(result.samples.length, 0);
        assert.equal(result.report.importedFileCount, 0);
        assert.equal(result.report.compatibilityRejectedFileCount, 1);
        const rejection = result.report.compatibilityRejected[0];
        assert.equal(rejection.fileName, 'tree-grow-v1.7.0-save-example.json');
        assert.ok(rejection.reasons.some(reason => reason.code === 'history-incomplete'));
        assert.ok(rejection.reasons.some(reason => reason.code === 'ruleset-version-unknown'));
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('records byte-exact SHA-256 provenance for plain JSON and TGSV gzip saves', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-save-provenance-'));
    try {
        const data = createFixture();
        const jsonBytes = Buffer.from(JSON.stringify(data), 'utf8');
        const tgsvMagic = Buffer.from([0x54, 0x47, 0x53, 0x56, 0x01, 0x0a]);
        const compressedBytes = Buffer.concat([tgsvMagic, gzipSync(jsonBytes)]);
        const plainPath = join(directory, 'plain-save.json');
        const compressedPath = join(directory, 'compressed-save.sav');
        writeFileSync(plainPath, jsonBytes);
        writeFileSync(compressedPath, compressedBytes);

        const result = collectSaveHistoryFiles([plainPath, compressedPath], { difficulty: 'beginner' });
        assert.equal(result.report.importedFileCount, 2);
        assert.equal(result.report.failures.length, 0);
        assert.equal(result.report.compatibilityRejectedFileCount, 0);
        assert.equal(result.report.files[0].gameId, result.report.files[1].gameId);

        const expected = [
            {
                fileName: 'plain-save.json',
                rawSaveSha256: createHash('sha256').update(jsonBytes).digest('hex'),
                rawSaveSizeBytes: jsonBytes.length,
                rawSaveEncoding: 'plain-json-utf8'
            },
            {
                fileName: 'compressed-save.sav',
                rawSaveSha256: createHash('sha256').update(compressedBytes).digest('hex'),
                rawSaveSizeBytes: compressedBytes.length,
                rawSaveEncoding: 'tgsv-gzip-v1'
            }
        ];
        assert.deepEqual(result.report.files.map(file => file.sourceArchive), expected);
        // Dataset validation quarantines duplicate sample IDs, while the
        // per-file report retains provenance for every source representation.
        assert.equal(result.samples.length, 1);
        assert.equal(result.samples[0].source.rawSaveSha256, expected[0].rawSaveSha256);
        assert.ok(Number.isInteger(result.samples[0].source.rawSaveSizeBytes));
        assert.equal(result.samples[0].source.rawSaveEncoding, 'plain-json-utf8');
        assert.equal(result.report.quarantined.length, 1);
        assert.ok(result.report.quarantined[0].errors.some(error => error.code === 'DUPLICATE_SAMPLE_ID'));
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('preserves raw file hash for compatibility-rejected and malformed archives', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-save-provenance-rejected-'));
    try {
        const incomplete = createFixture({ includeHistory: false });
        const rejectedBytes = Buffer.from(JSON.stringify(incomplete), 'utf8');
        const rejectedPath = join(directory, 'snapshot-only.json');
        writeFileSync(rejectedPath, rejectedBytes);

        const malformedBytes = Buffer.from('{broken-json', 'utf8');
        const malformedPath = join(directory, 'malformed.json');
        writeFileSync(malformedPath, malformedBytes);

        const result = collectSaveHistoryFiles([rejectedPath, malformedPath], { difficulty: 'beginner' });
        assert.equal(result.report.compatibilityRejected.length, 1);
        assert.equal(result.report.failures.length, 1);
        assert.equal(
            result.report.compatibilityRejected[0].sourceArchive.rawSaveSha256,
            createHash('sha256').update(rejectedBytes).digest('hex')
        );
        assert.equal(
            result.report.failures[0].sourceArchive.rawSaveSha256,
            createHash('sha256').update(malformedBytes).digest('hex')
        );
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});
