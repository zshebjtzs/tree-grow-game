import test from 'node:test';
import assert from 'node:assert/strict';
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
