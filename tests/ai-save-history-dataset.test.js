import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { basename, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { GameState } from '../js/game/GameState.js';
import { MatchHistory } from '../js/game/MatchHistory.js';
import { ReplaySaveValidator } from '../js/replay/ReplaySaveValidator.js';
import { buildSaveHistorySamples, collectSaveHistoryFiles, createSaveHistoryBatchManifest, discoverSaveArchiveFiles, findPreviouslyImportedSaveArchives, summarizeSaveHistorySamples, writeJsonFile } from '../scripts/collect-ai-save-history.js';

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
        assert.equal(result.report.importedFileCount, 1);
        assert.equal(result.report.failures.length, 0);
        assert.equal(result.report.compatibilityRejectedFileCount, 0);
        assert.equal(result.report.duplicateHistoryCount, 1);
        assert.equal(result.report.files.length, 1);
        assert.equal(result.report.duplicateHistories[0].gameId, result.report.files[0].gameId);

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
        assert.deepEqual(result.report.files.map(file => file.sourceArchive), [expected[0]]);
        // Different byte encodings of the same complete game history are
        // classified before teacher inference and do not create duplicate samples.
        assert.equal(result.samples.length, 1);
        assert.equal(result.samples[0].source.rawSaveSha256, expected[0].rawSaveSha256);
        assert.ok(Number.isInteger(result.samples[0].source.rawSaveSizeBytes));
        assert.equal(result.samples[0].source.rawSaveEncoding, 'plain-json-utf8');
        assert.equal(result.report.quarantined.length, 0);
        assert.equal(result.report.duplicateHistories[0].sourceArchive.rawSaveSha256, expected[1].rawSaveSha256);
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


test('skips byte-identical archives before compatibility validation and teacher inference', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-identical-archive-'));
    try {
        const path = join(directory, 'same-save.json');
        writeFileSync(path, JSON.stringify(createFixture()), 'utf8');
        const result = collectSaveHistoryFiles([path, path], { difficulty: 'beginner' });

        assert.equal(result.report.importedFileCount, 1);
        assert.equal(result.report.duplicateArchiveCount, 1);
        assert.equal(result.report.duplicateHistoryCount, 0);
        assert.equal(result.report.duplicateArchives[0].duplicateOfFileName, 'same-save.json');
        assert.equal(result.samples.length, 1);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('discovers supported save files in deterministic non-recursive order', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-save-inbox-'));
    try {
        writeFileSync(join(directory, 'z-last.sav'), 'not parsed by discovery');
        writeFileSync(join(directory, 'a-first.JSON'), '{}');
        writeFileSync(join(directory, 'middle.tgsv'), 'not parsed by discovery');
        writeFileSync(join(directory, 'ignore.txt'), 'ignored');
        mkdirSyncForTest(join(directory, 'nested'));
        writeFileSync(join(directory, 'nested', 'hidden.sav'), 'ignored');

        assert.deepEqual(
            discoverSaveArchiveFiles(directory).map(path => basename(path)),
            ['a-first.JSON', 'middle.tgsv', 'z-last.sav']
        );
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('batch identity is stable across input ordering and teacher configuration changes', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-batch-identity-'));
    try {
        const paths = ['one.json', 'two.json'].map(name => {
            const path = join(directory, name);
            writeFileSync(path, JSON.stringify(createFixture()), 'utf8');
            return path;
        });
        const sourceArchives = paths.map(path => {
            const bytes = readFileSync(path);
            return {
                fileName: basename(path),
                rawSaveSha256: createHash('sha256').update(bytes).digest('hex'),
                rawSaveSizeBytes: bytes.length,
                rawSaveEncoding: 'plain-json-utf8'
            };
        });
        const { samples, report } = collectSaveHistoryFiles(paths, { difficulty: 'beginner' });
        const base = createSaveHistoryBatchManifest({ samples, report, difficulty: 'beginner', sourceArchives });
        const reversed = createSaveHistoryBatchManifest({
            samples,
            report,
            difficulty: 'beginner',
            sourceArchives: [...sourceArchives].reverse()
        });
        const otherTeacher = createSaveHistoryBatchManifest({
            samples,
            report,
            difficulty: 'easy',
            sourceArchives
        });

        assert.equal(base.batchId, reversed.batchId);
        assert.notEqual(base.batchId, otherTeacher.batchId);
        assert.match(base.batchId, /^tg-save-batch-[a-f0-9]{24}$/);
        assert.match(base.sampleSetSha256, /^[a-f0-9]{64}$/);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('batch CLI imports an inbox incrementally and skips previously imported archive hashes', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-incremental-import-'));
    try {
        const inbox = join(directory, 'inbox');
        const batchRoot = join(directory, 'batches');
        mkdirSyncForTest(inbox);
        const firstPath = join(inbox, '01-first.json');
        writeFileSync(firstPath, JSON.stringify(createFixture()), 'utf8');

        const cli = fileURLToPath(new URL('../scripts/collect-ai-save-history.js', import.meta.url));
        const run = () => spawnSync(process.execPath, [
            cli,
            '--input-dir', inbox,
            '--batch-root', batchRoot,
            '--difficulty', 'beginner'
        ], { encoding: 'utf8' });

        const first = run();
        assert.equal(first.status, 0, first.stderr);
        const firstDirectories = readdirSync(batchRoot).sort();
        assert.equal(firstDirectories.length, 1);
        const firstManifest = JSON.parse(readFileSync(join(batchRoot, firstDirectories[0], 'batch-manifest.json'), 'utf8'));
        assert.equal(firstManifest.inputSummary.importedFiles, 1);
        assert.equal(firstManifest.inputSummary.acceptedSamples, 1);
        assert.match(firstManifest.configurationSha256, /^[a-f0-9]{64}$/);
        assert.equal(
            firstManifest.samplesFileSha256,
            createHash('sha256').update(readFileSync(join(batchRoot, firstDirectories[0], 'samples.json'))).digest('hex')
        );
        assert.equal(
            firstManifest.reportFileSha256,
            createHash('sha256').update(readFileSync(join(batchRoot, firstDirectories[0], 'report.json'))).digest('hex')
        );

        const secondData = createFixture();
        secondData.generationSeed = 54321;
        writeFileSync(join(inbox, '02-second.json'), JSON.stringify(secondData), 'utf8');
        const second = run();
        assert.equal(second.status, 0, second.stderr);
        const secondDirectories = readdirSync(batchRoot).sort();
        assert.equal(secondDirectories.length, 2);
        const secondBatchDirectory = secondDirectories.find(name => name !== firstDirectories[0]);
        const secondReport = JSON.parse(readFileSync(join(batchRoot, secondBatchDirectory, 'report.json'), 'utf8'));
        const secondManifest = JSON.parse(readFileSync(join(batchRoot, secondBatchDirectory, 'batch-manifest.json'), 'utf8'));
        assert.equal(secondReport.inputFileCount, 2);
        assert.equal(secondReport.processedFileCount, 1);
        assert.equal(secondReport.alreadyImportedFileCount, 1);
        assert.equal(secondManifest.inputSummary.alreadyImportedFiles, 1);
        assert.equal(secondManifest.inputSummary.importedFiles, 1);

        const third = run();
        assert.equal(third.status, 0, third.stderr);
        assert.match(third.stdout, /no new archives/);
        assert.equal(readdirSync(batchRoot).length, 2);

        const alternateTeacher = spawnSync(process.execPath, [
            cli,
            '--input-dir', inbox,
            '--batch-root', batchRoot,
            '--difficulty', 'easy'
        ], { encoding: 'utf8' });
        assert.equal(alternateTeacher.status, 0, alternateTeacher.stderr);
        const allBatchDirectories = readdirSync(batchRoot).sort();
        assert.equal(allBatchDirectories.length, 3);
        const alternateDirectory = allBatchDirectories.find(name =>
            name !== firstDirectories[0] && name !== secondBatchDirectory
        );
        const alternateSamples = JSON.parse(readFileSync(
            join(batchRoot, alternateDirectory, 'samples.json'), 'utf8'
        )).samples;
        assert.equal(alternateSamples.length, 2);
        assert.ok(alternateSamples.every(sample => sample.sampleId.includes('treegrow-search-easy')));

    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

function mkdirSyncForTest(path) {
    mkdirSync(path, { recursive: true });
}


test('batch registry rejects modified evidence instead of silently skipping source archives', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-batch-registry-integrity-'));
    try {
        const inbox = join(directory, 'inbox');
        const batchRoot = join(directory, 'batches');
        mkdirSyncForTest(inbox);
        writeFileSync(join(inbox, 'save.json'), JSON.stringify(createFixture()), 'utf8');
        const cli = fileURLToPath(new URL('../scripts/collect-ai-save-history.js', import.meta.url));
        const result = spawnSync(process.execPath, [
            cli, '--input-dir', inbox, '--batch-root', batchRoot, '--difficulty', 'beginner'
        ], { encoding: 'utf8' });
        assert.equal(result.status, 0, result.stderr);

        const batchDirectory = readdirSync(batchRoot)[0];
        const reportPath = join(batchRoot, batchDirectory, 'report.json');
        writeFileSync(reportPath, '{}', 'utf8');
        assert.throws(
            () => findPreviouslyImportedSaveArchives(batchRoot, { difficulty: 'beginner' }),
            /exported files were modified/
        );
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});


test('batch CLI rejects an output root nested inside the save inbox', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-inbox-output-overlap-'));
    try {
        const inbox = join(directory, 'inbox');
        mkdirSyncForTest(inbox);
        writeFileSync(join(inbox, 'save.json'), JSON.stringify(createFixture()), 'utf8');
        const cli = fileURLToPath(new URL('../scripts/collect-ai-save-history.js', import.meta.url));
        const result = spawnSync(process.execPath, [
            cli,
            '--input-dir', inbox,
            '--batch-root', join(inbox, 'batches'),
            '--difficulty', 'beginner'
        ], { encoding: 'utf8' });

        assert.equal(result.status, 1);
        assert.match(result.stderr, /batch root must be outside the input directory/);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});
