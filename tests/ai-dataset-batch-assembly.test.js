import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { createNeuralAIPositionSamples } from '../scripts/ai-position-fixtures.js';
import { createSaveHistoryBatchManifest, writeJsonFile } from '../scripts/collect-ai-save-history.js';
import { assembleNeuralAIDatasetBatches } from '../scripts/assemble-ai-dataset-batches.js';

function hash(value) {
    return createHash('sha256').update(value).digest('hex');
}

function writeBatch(batchRoot, inputSamples, key, difficulty = 'beginner') {
    const sourceHash = hash(key);
    const samples = inputSamples.map(sample => ({
        ...structuredClone(sample),
        source: {
            ...sample.source,
            rawSaveSha256: sourceHash,
            rawSaveSizeBytes: key.length,
            rawSaveEncoding: 'test-fixture'
        }
    }));
    const report = {
        collectorVersion: 'dataset-tool-v1',
        difficulty,
        inputFileCount: 1,
        processedFileCount: 1,
        importedFileCount: 1,
        compatibilityRejectedFileCount: 0,
        duplicateArchiveCount: 0,
        duplicateHistoryCount: 0,
        acceptedSampleCount: samples.length,
        quarantined: [],
        failures: [],
        files: [],
        compatibilityRejected: [],
        duplicateArchives: [],
        duplicateHistories: []
    };
    const sourceArchives = [{
        fileName: `${key}.sav`,
        rawSaveSha256: sourceHash,
        rawSaveSizeBytes: key.length,
        rawSaveEncoding: 'test-fixture'
    }];
    const manifest = createSaveHistoryBatchManifest({
        samples,
        report,
        difficulty,
        sourceArchives
    });
    const directory = join(batchRoot, manifest.batchId);
    mkdirSync(directory, { recursive: true });
    writeJsonFile(join(directory, 'samples.json'), { schemaVersion: 1, samples });
    writeJsonFile(join(directory, 'report.json'), report);
    writeJsonFile(join(directory, 'batch-manifest.json'), manifest);
    return { directory, manifest, samples, report };
}

function run(scriptUrl, args) {
    return spawnSync(process.execPath, [fileURLToPath(scriptUrl), ...args], { encoding: 'utf8' });
}

test('assembles immutable batches, deduplicates identical sample IDs and keeps provenance', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-batch-assembly-'));
    try {
        const source = createNeuralAIPositionSamples()[0];
        const first = writeBatch(directory, [source], 'source-a');
        const second = writeBatch(directory, [source], 'source-b', 'easy');

        const result = assembleNeuralAIDatasetBatches(directory);
        assert.equal(result.report.valid, true);
        assert.equal(result.report.summary.sourceBatchCount, 2);
        assert.equal(result.report.summary.receivedSampleCount, 2);
        assert.equal(result.report.summary.acceptedSampleCount, 1);
        assert.equal(result.report.summary.duplicateSampleCount, 1);
        assert.equal(result.samples.length, 1);
        assert.equal(result.report.duplicates[0].sampleId, source.sampleId);
        assert.notEqual(first.manifest.batchId, second.manifest.batchId);
        assert.match(result.manifest.assemblyId, /^tg-assembled-dataset-[a-f0-9]{24}$/);
        assert.equal(result.manifest.sampleSetSha256, result.report.sampleSetSha256);
        assert.equal(assembleNeuralAIDatasetBatches(directory).manifest.assemblyId, result.manifest.assemblyId);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('preserves different teacher labels when teacher identity is part of sample identity', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-teacher-assembly-'));
    try {
        const base = createNeuralAIPositionSamples().find(sample => sample.legalActions.length > 0);
        const makeTeacherSample = teacherId => {
            const sample = structuredClone(base);
            sample.sampleId = `${base.sampleId}-${teacherId}`;
            sample.labels.teacherPolicy = {
                kind: 'chosen-action',
                teacherId,
                perspective: sample.position.sideToMove,
                actions: [{ action: sample.legalActions[0], probability: 1 }]
            };
            return sample;
        };
        writeBatch(directory, [makeTeacherSample('teacher-beginner')], 'teacher-beginner', 'beginner');
        writeBatch(directory, [makeTeacherSample('teacher-expert')], 'teacher-expert', 'expert');

        const result = assembleNeuralAIDatasetBatches(directory);
        assert.equal(result.report.valid, true);
        assert.equal(result.samples.length, 2);
        assert.deepEqual(
            result.report.distributions.teacherPolicy,
            { 'teacher-beginner': 1, 'teacher-expert': 1 }
        );
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('rejects the same sample ID when state or labels conflict across batches', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-batch-conflict-'));
    try {
        const source = createNeuralAIPositionSamples()[0];
        const conflicting = structuredClone(source);
        conflicting.positionIndex += 1;
        writeBatch(directory, [source], 'conflict-a');
        writeBatch(directory, [conflicting], 'conflict-b');

        const result = assembleNeuralAIDatasetBatches(directory);
        assert.equal(result.report.valid, false);
        assert.equal(result.report.summary.conflictCount, 1);
        assert.equal(result.report.conflicts[0].code, 'SAMPLE_ID_CONTENT_CONFLICT');
        assert.equal(result.manifest, null);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('reports semantically invalid samples instead of assembling them', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-batch-invalid-sample-'));
    try {
        const invalid = structuredClone(createNeuralAIPositionSamples()[0]);
        invalid.position.gameState.currentTurn = invalid.position.sideToMove === 'red' ? 'blue' : 'red';
        writeBatch(directory, [invalid], 'invalid-sample');

        const result = assembleNeuralAIDatasetBatches(directory);
        assert.equal(result.report.valid, false);
        assert.equal(result.report.summary.invalidSampleCount, 1);
        assert.equal(result.report.invalidSamples[0].sampleId, invalid.sampleId);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('rejects modified or incomplete source batches rather than silently skipping them', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-batch-tamper-'));
    try {
        const batch = writeBatch(directory, [createNeuralAIPositionSamples()[0]], 'tampered');
        writeFileSync(join(batch.directory, 'samples.json'), '{}', 'utf8');

        const result = assembleNeuralAIDatasetBatches(directory);
        assert.equal(result.report.valid, false);
        assert.equal(result.report.summary.invalidBatchCount, 1);
        assert.equal(result.report.invalidBatches[0].code, 'BATCH_VERIFICATION_FAILED');
        assert.equal(result.samples.length, 0);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('end-to-end assembly output feeds quality analysis, splitting and split audit', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-assembly-pipeline-'));
    try {
        const batchRoot = join(directory, 'batches');
        const assembledDir = join(directory, 'assembled');
        const splitDir = join(directory, 'split');
        const auditPath = join(directory, 'split-audit.json');
        const qualityPath = join(directory, 'quality-report.json');
        const samples = createNeuralAIPositionSamples().map(sample => ({
            ...sample,
            // Keep fixture provenance groups independent so the real splitter can
            // exercise train/validation/test assignment rather than rejecting one
            // synthetic super-group.
            splitGroupId: `assembly-pipeline-${sample.gameId}`
        }));
        const firstCut = Math.ceil(samples.length / 3);
        const secondCut = Math.ceil(samples.length * 2 / 3);

        writeBatch(batchRoot, samples.slice(0, firstCut), 'batch-one');
        writeBatch(batchRoot, samples.slice(firstCut, secondCut), 'batch-two', 'easy');
        writeBatch(batchRoot, [...samples.slice(secondCut), samples[0]], 'batch-three', 'expert');

        const assembleCli = run(new URL('../scripts/assemble-ai-dataset-batches.js', import.meta.url), [
            '--batch-root', batchRoot,
            '--output-dir', assembledDir
        ]);
        assert.equal(assembleCli.status, 0, assembleCli.stderr);

        const assembled = JSON.parse(readFileSync(join(assembledDir, 'samples.json'), 'utf8'));
        const assemblyManifest = JSON.parse(readFileSync(join(assembledDir, 'assembly-manifest.json'), 'utf8'));
        const assemblyReport = JSON.parse(readFileSync(join(assembledDir, 'assembly-report.json'), 'utf8'));
        assert.equal(assembled.samples.length, samples.length);
        assert.equal(assemblyManifest.sampleCount, samples.length);
        assert.equal(assemblyReport.summary.duplicateSampleCount, 1);

        const qualityCli = run(new URL('../scripts/analyze-ai-dataset-quality.js', import.meta.url), [
            '--input', join(assembledDir, 'samples.json'),
            '--output', qualityPath
        ]);
        assert.equal(qualityCli.status, 0, qualityCli.stderr);

        const splitCli = run(new URL('../scripts/split-ai-dataset.js', import.meta.url), [
            '--input', join(assembledDir, 'samples.json'),
            '--output-dir', splitDir,
            '--seed', 'assembled-batch-pipeline-v1'
        ]);
        assert.equal(splitCli.status, 0, splitCli.stderr);

        const auditCli = run(new URL('../scripts/audit-ai-dataset-split.js', import.meta.url), [
            '--input-dir', splitDir,
            '--output', auditPath
        ]);
        assert.equal(auditCli.status, 0, auditCli.stderr);

        const finalQuality = run(new URL('../scripts/analyze-ai-dataset-quality.js', import.meta.url), [
            '--input', join(assembledDir, 'samples.json'),
            '--split-audit', auditPath,
            '--output', qualityPath
        ]);
        assert.equal(finalQuality.status, 0, finalQuality.stderr);
        const finalReport = JSON.parse(readFileSync(qualityPath, 'utf8'));
        assert.equal(finalReport.readiness.stages.joint.evidence.splitAudit.valid, true);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('assembly CLI refuses to overwrite a non-empty output directory', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-assembly-immutable-'));
    try {
        const batchRoot = join(directory, 'batches');
        const outputDir = join(directory, 'assembled');
        writeBatch(batchRoot, [createNeuralAIPositionSamples()[0]], 'immutable');
        mkdirSync(outputDir, { recursive: true });
        writeFileSync(join(outputDir, 'keep.txt'), 'immutable');

        const result = run(new URL('../scripts/assemble-ai-dataset-batches.js', import.meta.url), [
            '--batch-root', batchRoot,
            '--output-dir', outputDir
        ]);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /refusing to overwrite/);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});


test('assembly CLI rejects output nested inside the source batch root', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-assembly-overlap-'));
    try {
        const batchRoot = join(directory, 'batches');
        writeBatch(batchRoot, [createNeuralAIPositionSamples()[0]], 'overlap');
        const outputDir = join(batchRoot, 'assembled');
        const result = run(new URL('../scripts/assemble-ai-dataset-batches.js', import.meta.url), [
            '--batch-root', batchRoot,
            '--output-dir', outputDir
        ]);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /output directory must be outside the source batch root/);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});
