import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { splitNeuralAIDataset, sha256 } from '../scripts/ai-dataset-splitter.js';
import {
    auditNeuralAIDatasetExport,
    auditNeuralAIDatasetExportDirectory
} from '../scripts/audit-ai-dataset-split.js';
import { createNeuralAIPositionSamples } from '../scripts/ai-position-fixtures.js';

function createExport() {
    const samples = createNeuralAIPositionSamples().map((sample, index) => ({
        ...structuredClone(sample),
        gameId: `audit-game-${index}`,
        splitGroupId: `audit-group-${index}`,
        map: { ...structuredClone(sample.map), seed: null },
        source: { ...sample.source, sourceId: `generic-source-${index}` }
    }));
    return splitNeuralAIDataset(samples, { seed: 'split-audit-test' });
}

function cloneAcrossSplits(result) {
    const copy = structuredClone(result);
    const sourceSplit = Object.keys(copy.splits).find(name => copy.splits[name].length > 0);
    const targetSplit = Object.keys(copy.splits).find(name => name !== sourceSplit);
    const original = copy.splits[sourceSplit][0];
    const leaked = structuredClone(original);
    leaked.sampleId = 'cross-split-state-copy';
    leaked.gameId = 'independent-game';
    leaked.splitGroupId = 'independent-group';
    leaked.source = { kind: 'manual', sourceId: 'unrelated-generic-source' };
    leaked.labels = { teacherPolicy: null, teacherValue: null, outcome: null, tactical: [] };
    copy.splits[targetSplit].push(leaked);
    return { copy, sourceSplit, targetSplit, leaked };
}

test('independent split audit accepts an intact splitter export', () => {
    const result = createExport();
    const report = auditNeuralAIDatasetExport(result);

    assert.equal(report.valid, true, JSON.stringify(report.errors));
    assert.equal(report.summary.sampleCount, result.manifest.totalSamples);
    assert.equal(report.summary.crossSplitLeakageCount, 0);
    assert.equal(report.auditVersion, 'dataset-split-audit-v1');
});

test('auditor detects same canonical position across splits despite changed labels and provenance', () => {
    const result = createExport();
    const { copy, targetSplit, leaked } = cloneAcrossSplits(result);
    // Keep Manifest internally consistent so this test isolates semantic leakage.
    copy.manifest.splits[targetSplit].sampleCount = copy.splits[targetSplit].length;
    copy.manifest.splits[targetSplit].splitGroupCount = new Set(copy.splits[targetSplit].map(sample => sample.splitGroupId)).size;
    copy.manifest.splits[targetSplit].sha256 = sha256(
        [...copy.splits[targetSplit]].sort((a, b) => a.sampleId.localeCompare(b.sampleId))
    );
    copy.manifest.totalSamples++;
    copy.manifest.totalGroups++;
    const all = Object.values(copy.splits).flat();
    copy.manifest.sampleSetSha256 = sha256(
        [...all].sort((a, b) => a.sampleId.localeCompare(b.sampleId))
    );

    const report = auditNeuralAIDatasetExport(copy);
    assert.equal(report.errors.some(error => error.code === 'POSITION_STATE_LEAKAGE'), true);
    assert.equal(report.errors.some(error => error.code === 'SAMPLE_CONTENT_LEAKAGE'), true);
    assert.equal(report.errors.some(error => error.code === 'GROUP_LEAKAGE'), false);
});

test('auditor detects explicit source archive identity but does not group generic sourceId', () => {
    const result = createExport();
    const { copy, targetSplit } = cloneAcrossSplits(result);
    const source = Object.values(copy.splits).flat()[0];
    const leaked = copy.splits[targetSplit].at(-1);
    source.source.archiveSha256 = 'archive-hash-shared';
    leaked.source.archiveSha256 = 'archive-hash-shared';
    const report = auditNeuralAIDatasetExport(copy);

    assert.equal(report.errors.some(error =>
        error.code === 'GROUP_LEAKAGE' && error.dimension === 'provenance-group'
    ), true);
});

test('auditor detects duplicate sample IDs and manifest tampering', () => {
    const result = createExport();
    const firstSplit = Object.keys(result.splits).find(name => result.splits[name].length);
    const secondSplit = Object.keys(result.splits).find(name => name !== firstSplit);
    result.splits[secondSplit].push(structuredClone(result.splits[firstSplit][0]));

    const report = auditNeuralAIDatasetExport(result);
    assert.equal(report.errors.some(error => error.code === 'DUPLICATE_SAMPLE_ID'), true);
    assert.equal(report.errors.some(error => error.code === 'SPLIT_HASH_MISMATCH'), true);
});

test('auditor verifies manifest and reports missing split exports', () => {
    const result = createExport();
    delete result.splits.validation;
    const report = auditNeuralAIDatasetExport(result);

    assert.equal(report.valid, false);
    assert.equal(report.errors.some(error => error.code === 'SPLIT_MISSING'), true);
    assert.equal(report.errors.some(error => error.code === 'SPLIT_FILE_MISSING'), true);
});

test('split hash verification is independent of sample array order', () => {
    const result = createExport();
    for (const samples of Object.values(result.splits)) samples.reverse();
    const report = auditNeuralAIDatasetExport(result);

    assert.equal(report.errors.some(error => error.code === 'SPLIT_HASH_MISMATCH'), false);
    assert.equal(report.valid, true, JSON.stringify(report.errors));
});

test('directory API audits reloaded files without rerunning the splitter', () => {
    const result = createExport();
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-split-audit-'));
    try {
        for (const split of ['train', 'validation', 'test']) {
            writeFileSync(join(directory, `${split}.json`), JSON.stringify({
                schemaVersion: 1,
                split,
                samples: result.splits[split]
            }));
        }
        writeFileSync(join(directory, 'manifest.json'), JSON.stringify(result.manifest));
        const report = auditNeuralAIDatasetExportDirectory(directory);
        assert.equal(report.valid, true, JSON.stringify(report.errors));
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('directory audit reports missing split files instead of aborting', () => {
    const result = createExport();
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-split-audit-missing-'));
    try {
        for (const split of ['train', 'test']) {
            writeFileSync(join(directory, `${split}.json`), JSON.stringify({
                schemaVersion: 1,
                split,
                samples: result.splits[split]
            }));
        }
        writeFileSync(join(directory, 'manifest.json'), JSON.stringify(result.manifest));
        const report = auditNeuralAIDatasetExportDirectory(directory);
        assert.equal(report.valid, false);
        assert.equal(report.errors.some(error => error.code === 'SPLIT_FILE_MISSING'), true);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});


test('auditor recognizes the rawSaveSha256 provenance field emitted by save-history collection', () => {
    const result = createExport();
    const { copy, targetSplit } = cloneAcrossSplits(result);
    const source = Object.values(copy.splits).flat()[0];
    const leaked = copy.splits[targetSplit].at(-1);
    source.source.rawSaveSha256 = 'b'.repeat(64);
    leaked.source.rawSaveSha256 = 'b'.repeat(64);

    const report = auditNeuralAIDatasetExport(copy);
    assert.equal(report.errors.some(error =>
        error.code === 'GROUP_LEAKAGE' && error.dimension === 'provenance-group'
    ), true);
});
