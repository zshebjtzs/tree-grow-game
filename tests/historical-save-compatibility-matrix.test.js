import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { assessHistoricalSaveCompatibility } from '../js/storage/HistoricalSaveCompatibility.js';

const matrix = JSON.parse(readFileSync(
    new URL('../docs/architecture/HISTORICAL-SAVE-COMPATIBILITY-MATRIX.json', import.meta.url),
    'utf8'
));

test('compatibility matrix declares the current admission targets and evidence categories', () => {
    assert.equal(matrix.matrixVersion, 1);
    assert.deepEqual(matrix.targetRuntime, {
        mapGeneratorVersion: 1,
        rulesetVersion: 1,
        supportedSchemaVersions: [1, 2]
    });
    assert.ok(matrix.entries.some(entry => entry.classification === 'real-user-supplied-observation'));
    assert.ok(matrix.entries.some(entry => entry.classification === 'synthetic-example'));
    assert.ok(matrix.entries.some(entry => entry.classification === 'synthetic-regression-fixture'));
});

test('matrix snapshot fixture matches its declared restore/replay/training classification', () => {
    const entry = matrix.entries.find(item => item.id === 'v1.7.0-snapshot-example');
    assert.ok(entry);
    const rawData = JSON.parse(readFileSync(
        new URL('../docs/examples/tree-grow-v1.7.0-save-example.json', import.meta.url),
        'utf8'
    ));
    const result = assessHistoricalSaveCompatibility(rawData, {
        expectedMapGeneratorVersion: matrix.targetRuntime.mapGeneratorVersion,
        expectedRulesetVersion: matrix.targetRuntime.rulesetVersion
    });

    assert.deepEqual(result.status, entry.expectedStatus);
    assert.equal(rawData.schemaVersion, entry.schemaVersion);
});

test('real user-supplied save observation is never mislabeled as a retained fixture', () => {
    const entry = matrix.entries.find(item => item.id === 'user-supplied-v1.7-legacy-save-observation');
    assert.ok(entry);
    assert.equal(entry.classification, 'real-user-supplied-observation');
    assert.equal(entry.rawFixtureRetained, false);
    assert.equal(entry.fixture, null);
    assert.equal(entry.expectedStatus.replayable, false);
    assert.equal(entry.expectedStatus.trainingEligible, false);
});
