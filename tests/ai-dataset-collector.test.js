import test from 'node:test';
import assert from 'node:assert/strict';
import { createNeuralAIPositionSamples } from '../scripts/ai-position-fixtures.js';
import {
    collectNeuralAIDataset,
    validateNeuralAISample,
    createPositionSuiteDataset
} from '../scripts/ai-dataset-collector.js';

test('all Position Suite samples satisfy Schema v1 and authoritative legal actions', () => {
    const samples = createNeuralAIPositionSamples();
    assert.equal(samples.length, 25);
    for (const sample of samples) {
        const result = validateNeuralAISample(sample);
        assert.equal(result.valid, true, `${sample.sampleId}: ${JSON.stringify(result.errors)}`);
    }
});

test('collector accepts valid samples and quarantines malformed records without mutation', () => {
    const [valid] = createNeuralAIPositionSamples();
    const invalid = structuredClone(valid);
    invalid.sampleId = 'invalid-map-sample';
    invalid.map.adjacency['1'].push(999);
    const original = structuredClone(invalid);

    const result = collectNeuralAIDataset([valid, invalid], { batchId: 'test-batch' });
    assert.deepEqual(result.summary, { received: 2, accepted: 1, quarantined: 1 });
    assert.equal(result.accepted[0].sampleId, valid.sampleId);
    assert.equal(result.quarantined[0].sampleId, invalid.sampleId);
    assert.ok(result.quarantined[0].errors.some(error => error.code === 'ADJACENCY_REFERENCE_INVALID'));
    assert.deepEqual(invalid, original);
});

test('duplicate sample identities are quarantined deterministically', () => {
    const sample = createNeuralAIPositionSamples()[0];
    const result = collectNeuralAIDataset([sample, structuredClone(sample)]);
    assert.equal(result.summary.accepted, 1);
    assert.equal(result.summary.quarantined, 1);
    assert.equal(result.quarantined[0].errors[0].code, 'DUPLICATE_SAMPLE_ID');
});

test('collector rejects unsupported versions, missing provenance and policy leakage', () => {
    const sample = createNeuralAIPositionSamples()[0];
    sample.schemaVersion = 2;
    sample.source.sourceId = '';
    sample.labels.teacherPolicy = {
        kind: 'chosen-action',
        teacherId: 'test-teacher',
        perspective: sample.position.sideToMove,
        actions: [{ action: { parentNodeId: -1, targetAreaId: 999 }, probability: 1 }]
    };
    const result = validateNeuralAISample(sample);
    assert.equal(result.valid, false);
    const codes = new Set(result.errors.map(error => error.code));
    assert.ok(codes.has('SCHEMA_VERSION_UNSUPPORTED'));
    assert.ok(codes.has('SOURCE_INVALID'));
    assert.ok(codes.has('POLICY_ACTION_INVALID'));
});

test('Position Suite dataset helper returns a reproducible collection report', async () => {
    const result = await createPositionSuiteDataset();
    assert.equal(result.batchId, 'position-suite-v1');
    assert.equal(result.summary.received, 25);
    assert.equal(result.summary.accepted, 25);
    assert.equal(result.summary.quarantined, 0);
});

test('collector requires an array and does not silently default an absent batch', () => {
    assert.throws(() => collectNeuralAIDataset(null), /samples must be an array/);
});
