import test from 'node:test';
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
        assert.equal(manifest.batchId, 'position-suite-v1');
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
        writeFileSync(input, JSON.stringify({ samples: allSamples() }));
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
    assert.deepEqual(first.manifest, second.manifest);
    const other = splitNeuralAIDataset(samples, { seed: 'other-seed' });
    assert.notDeepEqual(other.splits, first.splits);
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
