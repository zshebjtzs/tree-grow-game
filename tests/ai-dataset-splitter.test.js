import test from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
    splitNeuralAIDataset,
    verifyNeuralAIDatasetExport,
    sha256
} from '../scripts/ai-dataset-splitter.js';
import { createNeuralAIPositionSamples } from '../scripts/ai-position-fixtures.js';

function allSamples() {
    const samples = createNeuralAIPositionSamples();
    return samples.map((sample, index) => ({
        ...structuredClone(sample),
        gameId: `game-${index}`,
        splitGroupId: `group-${index}`,
        map: { ...structuredClone(sample.map), seed: null },
        source: { ...sample.source, sourceId: `split-test-${index}` }
    }));
}

test('the production Position Suite can be split without violating its provenance groups', () => {
    const result = splitNeuralAIDataset(createNeuralAIPositionSamples(), { seed: 'position-suite-n1d-v1' });
    assert.equal(result.manifest.totalSamples, 25);
    assert.ok(result.manifest.totalGroups >= 3);
    assert.ok(['train', 'validation', 'test'].every(name => result.splits[name].length > 0));
    assert.deepEqual(verifyNeuralAIDatasetExport(result), { valid: true, errors: [] });
});

test('split CLI can export the built-in 25-position suite directly', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-position-suite-'));
    try {
        const outputDir = join(directory, 'export');
        const cli = fileURLToPath(new URL('../scripts/split-ai-dataset.js', import.meta.url));
        const result = spawnSync(process.execPath, [cli, '--position-suite', '--output-dir', outputDir, '--seed', 'position-suite-cli-v1'], {
            encoding: 'utf8'
        });
        assert.equal(result.status, 0, result.stderr);
        const splits = {};
        for (const name of ['train', 'validation', 'test']) {
            splits[name] = JSON.parse(readFileSync(join(outputDir, `${name}.json`), 'utf8')).samples;
        }
        const manifest = JSON.parse(readFileSync(join(outputDir, 'manifest.json'), 'utf8'));
        assert.equal(manifest.totalSamples, 25);
        assert.equal(manifest.manifestVersion, 2);
        assert.match(manifest.datasetId, /^tg-dataset-[a-f0-9]{24}$/);
        assert.match(manifest.datasetVersionId, /^tg-version-[a-f0-9]{24}$/);
        assert.equal(manifest.batchId, 'position-suite-v1');
        assert.deepEqual(manifest.sourceFiles, []);
        assert.deepEqual(verifyNeuralAIDatasetExport({ splits, manifest }), { valid: true, errors: [] });
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('split CLI writes and reload-verifies all four export files', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-n1d-'));
    try {
        const input = join(directory, 'samples.json');
        const outputDir = join(directory, 'export');
        const samples = allSamples();
        writeFileSync(input, JSON.stringify({ samples }));
        const cli = fileURLToPath(new URL('../scripts/split-ai-dataset.js', import.meta.url));
        const result = spawnSync(process.execPath, [cli, '--input', input, '--output-dir', outputDir, '--seed', 'cli-test'], {
            encoding: 'utf8'
        });
        assert.equal(result.status, 0, result.stderr);
        const splits = {};
        for (const name of ['train', 'validation', 'test']) {
            const payload = JSON.parse(readFileSync(join(outputDir, `${name}.json`), 'utf8'));
            assert.equal(payload.split, name);
            splits[name] = payload.samples;
        }
        const manifest = JSON.parse(readFileSync(join(outputDir, 'manifest.json'), 'utf8'));
        assert.equal(manifest.sourceFiles.length, 1);
        assert.equal(manifest.sourceFiles[0].fileName, 'samples.json');
        assert.equal(manifest.sourceFiles[0].byteSize, readFileSync(input).length);
        assert.equal(manifest.sourceFiles[0].sha256, createHash('sha256').update(readFileSync(input)).digest('hex'));
        assert.equal(manifest.inputSummary.acceptedSamples, samples.length);
        assert.equal(manifest.inputSummary.quarantinedSamples, 0);
        assert.deepEqual(verifyNeuralAIDatasetExport({ splits, manifest }), { valid: true, errors: [] });
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('split is deterministic and independent of input ordering', () => {
    const samples = allSamples();
    const first = splitNeuralAIDataset(samples, { seed: 'fixed-seed' });
    const second = splitNeuralAIDataset([...samples].reverse(), { seed: 'fixed-seed' });
    assert.deepEqual(first.splits, second.splits);
    assert.equal(first.manifest.datasetId, second.manifest.datasetId);
    assert.equal(first.manifest.datasetVersionId, second.manifest.datasetVersionId);
    assert.equal(first.manifest.datasetContentSha256, second.manifest.datasetContentSha256);
    const other = splitNeuralAIDataset(samples, { seed: 'other-seed' });
    assert.notDeepEqual(other.splits, first.splits);
    assert.equal(other.manifest.datasetId, first.manifest.datasetId);
    assert.notEqual(other.manifest.datasetVersionId, first.manifest.datasetVersionId);
});

test('same gameId, splitGroupId or map seed can never cross splits', () => {
    const samples = allSamples();
    samples[0].gameId = 'shared-game';
    samples[1].splitGroupId = samples[0].splitGroupId;
    samples[2].map.seed = 424242;
    samples[3].map.seed = 424242;
    const { splits } = splitNeuralAIDataset(samples, { seed: 'leak-check' });
    const owner = new Map();
    for (const [splitName, items] of Object.entries(splits)) {
        for (const sample of items) {
            for (const key of [`game:${sample.gameId}`, `group:${sample.splitGroupId}`,
                ...(sample.map.seed === null ? [] : [`map:${sample.mapGeneratorVersion}:${sample.map.seed}`])]) {
                if (owner.has(key)) assert.equal(owner.get(key), splitName, key);
                owner.set(key, splitName);
            }
        }
    }
});

test('manifest hashes and reloaded split export verify; tampering is detected', () => {
    const result = splitNeuralAIDataset(allSamples(), { seed: 'manifest-seed' });
    assert.deepEqual(verifyNeuralAIDatasetExport(result), { valid: true, errors: [] });
    const tampered = structuredClone(result);
    tampered.splits.test[0].source.sourceId = 'tampered-source';
    const verification = verifyNeuralAIDatasetExport(tampered);
    assert.equal(verification.valid, false);
    assert.ok(verification.errors.some(error => error.code === 'SPLIT_HASH_MISMATCH'));
});

test('split refuses invalid samples and insufficient independent groups', () => {
    const samples = allSamples();
    samples[0].schemaVersion = 99;
    assert.throws(() => splitNeuralAIDataset(samples), /failed Schema v1 validation/);
    const coupled = allSamples().map(sample => ({
        ...sample, splitGroupId: 'one-group', gameId: 'one-game',
        map: { ...sample.map, seed: null }
    }));
    assert.throws(() => splitNeuralAIDataset(coupled), /at least 3 independent groups/);
});

test('split rejects invalid ratios and duplicate position content', () => {
    assert.throws(() => splitNeuralAIDataset(allSamples(), {
        ratios: { train: 0.7, validation: 0.2, test: 0.2 }
    }), /sum to 1/);
    const samples = allSamples();
    samples[1] = structuredClone(samples[0]);
    samples[1].sampleId = 'different-sample-id';
    samples[1].gameId = 'different-game';
    samples[1].positionIndex = 999;
    samples[1].splitGroupId = 'different-group';
    samples[1].source = { ...samples[1].source, sourceId: 'different-source' };
    assert.throws(() => splitNeuralAIDataset(samples), /duplicate sample content/);
});

test('canonical hash is independent of object key insertion order', () => {
    assert.equal(sha256({ b: 2, a: 1 }), sha256({ a: 1, b: 2 }));
});

test('Manifest v2 identifies content separately from split configuration', () => {
    const samples = allSamples();
    const first = splitNeuralAIDataset(samples, { seed: 'manifest-identity' });
    const changedRatios = splitNeuralAIDataset(samples, {
        seed: 'manifest-identity',
        ratios: { train: 0.7, validation: 0.2, test: 0.1 }
    });

    assert.equal(first.manifest.datasetId, changedRatios.manifest.datasetId);
    assert.notEqual(first.manifest.datasetVersionId, changedRatios.manifest.datasetVersionId);
    assert.equal(first.manifest.versions.datasetSchemaVersion, 1);
    assert.equal(first.manifest.versions.collectorVersion, 'dataset-tool-v1');
    assert.ok(first.manifest.versions.rulesVersions.length > 0);
    assert.ok(first.manifest.versions.featureVersions.includes('raw-state-v1'));
    assert.equal(first.manifest.inputSummary.receivedSamples, samples.length);
    assert.equal(first.manifest.inputSummary.acceptedSamples, samples.length);
    assert.equal(first.manifest.inputSummary.rejectedSamples, 0);
    assert.match(first.manifest.manifestIdentitySha256, /^[a-f0-9]{64}$/);
});

test('Manifest v2 detects metadata tampering and unknown format versions', () => {
    const result = splitNeuralAIDataset(allSamples(), { seed: 'manifest-integrity' });
    const tampered = structuredClone(result);
    tampered.manifest.sourceFiles.push({
        fileName: 'changed.json',
        byteSize: 1,
        encoding: 'utf-8',
        sha256: 'a'.repeat(64)
    });
    const report = verifyNeuralAIDatasetExport(tampered);
    assert.equal(report.valid, false);
    assert.equal(report.errors.some(error => error.code === 'MANIFEST_IDENTITY_HASH_MISMATCH'), true);

    const unknown = structuredClone(result);
    unknown.manifest.manifestVersion = 999;
    assert.equal(
        verifyNeuralAIDatasetExport(unknown).errors.some(error => error.code === 'EXPORT_SHAPE_INVALID'),
        true
    );
});

test('Manifest v1 exports remain verifiable during the migration window', () => {
    const result = splitNeuralAIDataset(allSamples(), { seed: 'legacy-manifest' });
    const legacy = structuredClone(result);
    legacy.manifest.manifestVersion = 1;
    legacy.manifest.splitterVersion = 'dataset-split-v1';
    for (const key of [
        'datasetId', 'datasetVersionId', 'datasetContentSha256', 'createdAt',
        'versions', 'inputSummary', 'sourceFiles', 'analyzerVersion',
        'manifestIdentitySha256'
    ]) delete legacy.manifest[key];

    assert.deepEqual(verifyNeuralAIDatasetExport(legacy), { valid: true, errors: [] });
});

test('split CLI refuses to overwrite a frozen export directory', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-frozen-dataset-'));
    try {
        const outputDir = join(directory, 'export');
        const cli = fileURLToPath(new URL('../scripts/split-ai-dataset.js', import.meta.url));
        const first = spawnSync(process.execPath, [cli, '--position-suite', '--output-dir', outputDir], {
            encoding: 'utf8'
        });
        assert.equal(first.status, 0, first.stderr);
        const second = spawnSync(process.execPath, [cli, '--position-suite', '--output-dir', outputDir], {
            encoding: 'utf8'
        });
        assert.equal(second.status, 1);
        assert.match(second.stderr, /refusing to overwrite/);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});


test('Manifest v1 keeps its historical splitGroupId-based per-split count contract', () => {
    const samples = allSamples();
    samples[0].gameId = 'legacy-shared-game';
    samples[1].gameId = 'legacy-shared-game';
    const result = splitNeuralAIDataset(samples, { seed: 'legacy-split-group-counts' });
    const legacy = structuredClone(result);
    legacy.manifest.manifestVersion = 1;
    legacy.manifest.splitterVersion = 'dataset-split-v1';
    for (const key of [
        'datasetId', 'datasetVersionId', 'datasetContentSha256', 'createdAt',
        'versions', 'inputSummary', 'sourceFiles', 'analyzerVersion',
        'manifestIdentitySha256'
    ]) delete legacy.manifest[key];
    for (const split of Object.values(legacy.splits)) {
        const name = Object.keys(legacy.splits).find(key => legacy.splits[key] === split);
        legacy.manifest.splits[name].splitGroupCount = new Set(split.map(sample => sample.splitGroupId)).size;
    }

    assert.deepEqual(verifyNeuralAIDatasetExport(legacy), { valid: true, errors: [] });
});

test('Manifest v2 cannot be downgraded to v1 while retaining v2 metadata', () => {
    const result = splitNeuralAIDataset(allSamples(), { seed: 'manifest-downgrade-retained-fields' });
    const downgraded = structuredClone(result);
    downgraded.manifest.manifestVersion = 1;

    const report = verifyNeuralAIDatasetExport(downgraded);
    assert.equal(report.valid, false);
    assert.equal(report.errors.some(error => error.code === 'MANIFEST_VERSION_DOWNGRADE_DETECTED'), true);
});

test('Manifest v2 cannot bypass v2 verification by stripping metadata but retaining the v2 splitter version', () => {
    const result = splitNeuralAIDataset(allSamples(), { seed: 'manifest-downgrade-stripped-fields' });
    const downgraded = structuredClone(result);
    downgraded.manifest.manifestVersion = 1;
    for (const key of [
        'datasetId', 'datasetVersionId', 'datasetContentSha256', 'createdAt',
        'versions', 'inputSummary', 'sourceFiles', 'analyzerVersion',
        'manifestIdentitySha256'
    ]) delete downgraded.manifest[key];

    const report = verifyNeuralAIDatasetExport(downgraded);
    assert.equal(report.valid, false);
    assert.equal(report.errors.some(error => error.code === 'MANIFEST_VERSION_DOWNGRADE_DETECTED'), true);
});


test('source archive identities are grouped before splitting and cannot cross splits', () => {
    const samples = allSamples();
    samples[0].source.rawSaveSha256 = 'a'.repeat(64);
    samples[1].source.rawSaveSha256 = 'a'.repeat(64);
    samples[2].source.archiveId = 'shared-archive-42';
    samples[3].source.sourceArchiveId = 'shared-archive-42';

    const result = splitNeuralAIDataset(samples, { seed: 'archive-provenance-groups' });
    const splitOf = new Map();
    for (const [splitName, items] of Object.entries(result.splits)) {
        for (const sample of items) splitOf.set(sample.sampleId, splitName);
    }

    assert.equal(splitOf.get(samples[0].sampleId), splitOf.get(samples[1].sampleId));
    assert.equal(splitOf.get(samples[2].sampleId), splitOf.get(samples[3].sampleId));
    assert.deepEqual(verifyNeuralAIDatasetExport(result), { valid: true, errors: [] });
    assert.ok(result.manifest.leakageCheck.checkedKeys.includes('source.rawSaveSha256'));
});

test('Manifest splitGroupCount reports connected provenance groups, not raw splitGroupId count', () => {
    const samples = allSamples();
    samples[0].gameId = 'shared-game-group-count';
    samples[1].gameId = 'shared-game-group-count';

    const result = splitNeuralAIDataset(samples, { seed: 'connected-group-counts' });
    const splitGroupTotal = Object.values(result.manifest.splits)
        .reduce((sum, split) => sum + split.splitGroupCount, 0);

    assert.equal(result.manifest.totalGroups, 24);
    assert.equal(splitGroupTotal, result.manifest.totalGroups);
    assert.deepEqual(verifyNeuralAIDatasetExport(result), { valid: true, errors: [] });
});
