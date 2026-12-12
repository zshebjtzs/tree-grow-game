import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createNeuralAIPositionSamples } from '../scripts/ai-position-fixtures.js';
import {
    analyzeNeuralAIDataset,
    analyzeNeuralAIDatasetFile
} from '../scripts/analyze-ai-dataset-quality.js';

function createSample(index, overrides = {}) {
    const sample = {
        schemaVersion: 1,
        sampleId: 'sample-' + index,
        gameId: 'game-' + index,
        positionIndex: 1,
        rulesetId: 'classic',
        rulesVersion: 'classic-v1',
        mapGeneratorVersion: '1',
        featureVersion: 'raw-state-v1',
        source: { kind: 'save-history', sourceId: 'game-' + index },
        map: {
            seed: 1000 + index,
            areaCount: 4,
            areaCenters: [[0, 0], [1, 0], [0, 1], [1, 1]],
            adjacency: { 1: [2, 3], 2: [1, 4], 3: [1, 4], 4: [2, 3] }
        },
        position: {
            sideToMove: 'red',
            redBaseId: 1,
            blueBaseId: 4,
            gameState: {
                nodes: [
                    { id: 1, x: 0, y: 0, owner: 'red', areaId: 1, parentId: null, childrenIds: [2], isRoot: true, isDestroyed: false, isFrozen: false },
                    { id: 2, x: 1, y: 0, owner: 'red', areaId: 2, parentId: 1, childrenIds: [], isRoot: false, isDestroyed: false, isFrozen: false },
                    { id: 3, x: 1, y: 1, owner: 'blue', areaId: 4, parentId: null, childrenIds: [], isRoot: true, isDestroyed: false, isFrozen: false }
                ],
                currentTurn: 'red',
                nodeIdCounter: 3,
                isGameOver: false
            }
        },
        legalActions: [{ parentNodeId: 2, targetAreaId: 4 }],
        labels: {
            teacherPolicy: {
                kind: 'chosen-action',
                teacherId: 'treegrow-search-hard-classic-v1',
                perspective: 'red',
                actions: [{ action: { parentNodeId: 2, targetAreaId: 4 }, probability: 1 }],
                searchConfig: {
                    completedDepth: 4,
                    nodes: 120,
                    elapsedMs: 25,
                    configuredTargetMs: 100,
                    preparationComplete: true,
                    tacticalDecisionComplete: false
                }
            },
            teacherValue: null,
            outcome: {
                winner: 'red',
                result: 'win',
                perspective: 'red',
                value: 1,
                termination: 'enemy_base_reached',
                gameComplete: true
            },
            tactical: []
        },
        splitGroupId: 'map-' + index
    };
    return { ...sample, ...overrides };
}

test('reports structural diversity, label coverage and training readiness', () => {
    const samples = Array.from({ length: 4 }, (_, index) => createSample(index));
    const report = analyzeNeuralAIDataset(samples, { batchId: 'fixture' });

    assert.equal(report.reportVersion, 'neural-ai-data-quality-v2');
    assert.equal(report.summary.sampleCount, 4);
    assert.equal(report.summary.uniqueGameCount, 4);
    assert.equal(report.summary.uniqueMapCount, 4);
    assert.equal(report.summary.independentGroupCount, 4);
    assert.equal(report.labels.coverage.teacherPolicy, 4);
    assert.equal(report.labels.coverage.outcome, 4);
    assert.equal(report.labels.policy.legalActionRate, 1);
    assert.deepEqual(report.labels.policy.selectedParentKinds, { 'non-root': 4 });
    assert.equal(report.summary.uniqueMapTopologyCount, 1);
    assert.equal(report.labels.teacherSearch.completedDepth['4'], 4);
    assert.equal(report.diversity.positionDistributions.liveNodeCount.median, 3);
    assert.equal(report.readiness.canSplit, true);
    assert.equal(report.readiness.canTrain, true);
    assert.equal(report.errors.length, 0);
});

test('detects illegal policy actions, perspective mismatches and inconsistent outcomes', () => {
    const sample = createSample(1);
    sample.labels.teacherPolicy.actions[0].action.targetAreaId = 99;
    sample.labels.teacherPolicy.perspective = 'blue';
    sample.labels.outcome.value = -1;

    const report = analyzeNeuralAIDataset([sample]);
    const codes = new Set(report.errors.map(error => error.code));
    assert.equal(codes.has('POLICY_ACTION_NOT_LEGAL'), true);
    assert.equal(codes.has('POLICY_PERSPECTIVE_MISMATCH'), true);
    assert.equal(codes.has('OUTCOME_WIN_INCONSISTENT'), true);
    assert.equal(report.readiness.canTrain, false);
});

test('counts only explicit tactical labels and does not infer tactics from search telemetry', () => {
    const sample = createSample(1);
    sample.labels.tactical = [{ name: 'mandatory-defense', value: true, perspective: 'red', verifier: 'manual-review' }];
    sample.labels.teacherPolicy.searchConfig.tacticalSignals = {
        immediateWinningMove: true,
        structuralDefense: false
    };
    const report = analyzeNeuralAIDataset([sample]);

    assert.equal(report.labels.coverage.tactical, 1);
    assert.deepEqual(report.labels.tacticalLabelDistribution, { 'mandatory-defense': 1 });
    assert.equal(report.labels.teacherSearch.tacticalDecisionComplete.false, 1);
    assert.equal(report.labels.teacherTacticalTelemetry.signals.immediateWinningMove.detected, 1);
    assert.equal(report.labels.teacherTacticalTelemetry.signals.structuralDefense.unresolved, 1);
});

test('warns when independent groups are insufficient and tactical labels are absent', () => {
    const first = createSample(1, { gameId: 'same-game', splitGroupId: 'same-map', map: { ...createSample(1).map, seed: 7 } });
    const second = createSample(2, { gameId: 'same-game', splitGroupId: 'same-map', map: { ...createSample(2).map, seed: 7 } });
    const report = analyzeNeuralAIDataset([first, second]);
    const codes = new Set(report.warnings.map(warning => warning.code));

    assert.equal(report.summary.independentGroupCount, 1);
    assert.equal(report.readiness.canSplit, false);
    assert.equal(report.readiness.canTrain, false);
    assert.equal(codes.has('INSUFFICIENT_INDEPENDENT_GROUPS'), true);
    assert.equal(codes.has('NO_VERIFIED_TACTICAL_LABELS'), true);
});

test('detects duplicate sample IDs and exact repeated position states', () => {
    const first = createSample(1);
    const second = createSample(2, {
        sampleId: first.sampleId,
        gameId: 'different-game',
        splitGroupId: 'different-map',
        map: structuredClone(first.map)
    });
    const report = analyzeNeuralAIDataset([first, second]);

    assert.equal(report.errors.some(error => error.code === 'DUPLICATE_SAMPLE_ID'), true);
    assert.equal(report.errors.some(error => error.code === 'DUPLICATE_SAMPLE_CONTENT'), true);
    assert.equal(report.summary.duplicatePositionStateCount, 1);
    assert.equal(report.warnings.some(warning => warning.code === 'DUPLICATE_POSITION_STATES'), true);
});

test('reports unknown teacher search telemetry without treating it as a failed search', () => {
    const sample = createSample(1);
    sample.labels.teacherPolicy.searchConfig = {};
    const report = analyzeNeuralAIDataset([sample]);

    assert.deepEqual(report.labels.teacherSearch.completedDepth, {});
    assert.equal(report.labels.teacherSearch.nodes.count, 0);
    assert.equal(report.labels.teacherSearch.tacticalDecisionComplete.unknown, undefined);
    assert.equal(report.labels.teacherTacticalTelemetry.signals.immediateWinningMove.unknown, 1);
    assert.equal(report.errors.length, 0);
});

test('reads Schema v1 JSON and writes a quality report to a nested output directory', () => {
    const directory = mkdtempSync(join(tmpdir(), 'treegrow-quality-'));
    try {
        const input = join(directory, 'samples.json');
        const output = join(directory, 'reports', 'quality.json');
        const samples = Array.from({ length: 3 }, (_, index) => createSample(index));
        writeFileSync(input, JSON.stringify({ schemaVersion: 1, samples }), 'utf8');

        const result = analyzeNeuralAIDatasetFile(input, { outputPath: output, batchId: 'cli-test' });
        const saved = JSON.parse(readFileSync(output, 'utf8'));
        assert.equal(result.report.summary.sampleCount, 3);
        assert.equal(saved.batchId, 'cli-test');
        assert.equal(saved.readiness.canSplit, true);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('rejects empty chosen-action labels and invalid policy probabilities', () => {
    const empty = createSample(1);
    empty.labels.teacherPolicy.actions = [];
    const invalidProbability = createSample(2);
    invalidProbability.labels.teacherPolicy.actions[0].probability = 0.5;

    const report = analyzeNeuralAIDataset([empty, invalidProbability]);
    const codes = new Set(report.errors.map(error => error.code));
    assert.equal(codes.has('CHOSEN_ACTION_COUNT_INVALID'), true);
    assert.equal(codes.has('POLICY_PROBABILITY_SUM_INVALID'), true);
});

test('auditor revalidates Schema v1 samples with the authoritative collector validator', () => {
    const sample = createNeuralAIPositionSamples()[0];
    const report = analyzeNeuralAIDataset([sample]);

    assert.equal(report.validation.summary.sampleCount, 1);
    assert.equal(report.validation.summary.validSampleCount, 1);
    assert.equal(report.validation.summary.invalidSampleCount, 0);
    assert.equal(report.validation.errors.length, 0);
    assert.equal(report.errors.length, 0);
});

test('auditor rejects self-reported legal actions that disagree with the rules adapter', () => {
    const sample = createSample(1);
    const forgedAction = { parentNodeId: 999, targetAreaId: 999 };
    sample.legalActions.push(forgedAction);
    sample.labels.teacherPolicy.actions = [{ action: forgedAction, probability: 1 }];

    const report = analyzeNeuralAIDataset([sample]);
    const validationCodes = new Set(report.validation.errors.map(error => error.code));

    assert.equal(validationCodes.has('LEGAL_ACTIONS_MISMATCH'), true);
    assert.equal(validationCodes.has('POLICY_ACTION_INVALID'), true);
    assert.equal(report.validation.summary.invalidSampleCount, 1);
    assert.equal(report.readiness.valid, false);
    assert.equal(report.readiness.canTrain, false);
});

test('auditor detects broken parent-child state references through GameState.fromJSON', () => {
    const sample = createSample(1);
    sample.position.gameState.nodes[1].parentId = null;

    const report = analyzeNeuralAIDataset([sample]);
    assert.equal(
        report.validation.errors.some(error => error.code === 'GAME_STATE_INVALID'),
        true
    );
    assert.equal(report.validation.summary.invalidSampleCount, 1);
    assert.equal(report.readiness.valid, false);
});


test('auditor classifies version, state, map and label validation findings separately', () => {
    const sample = createSample(1);
    sample.rulesVersion = 'future-rules-v99';
    sample.position.gameState.nodes[1].parentId = null;
    sample.map.adjacency['1'] = [];

    const report = analyzeNeuralAIDataset([sample]);
    const categories = new Set(report.validation.errors.map(error => error.category));

    assert.equal(categories.has('version-compatibility'), true);
    assert.equal(categories.has('state-semantic'), true);
    assert.equal(categories.has('map-semantic'), true);
});

test('auditor detects duplicate same-owner area occupancy', () => {
    const sample = createSample(1);
    sample.position.gameState.nodes[1].areaId = 1;

    const report = analyzeNeuralAIDataset([sample]);
    assert.equal(
        report.validation.errors.some(error => error.code === 'AREA_OWNER_OCCUPANCY_DUPLICATE'),
        true
    );
    assert.equal(report.validation.errors.some(error => error.category === 'map-semantic'), true);
    assert.equal(report.validation.summary.invalidSampleCount, 1);
});

test('auditor reports invalid Policy probability, Value and Outcome labels', () => {
    const sample = createSample(1);
    sample.labels.teacherPolicy.actions[0].probability = -0.25;
    sample.labels.teacherValue = {
        teacherId: 'test-teacher',
        perspective: 'red',
        value: Number.POSITIVE_INFINITY,
        scale: 'raw-evaluator'
    };
    sample.labels.outcome = {
        gameComplete: true,
        winner: 'red',
        result: 'draw',
        perspective: 'red',
        value: 0,
        termination: 'ruleset-terminal'
    };

    const report = analyzeNeuralAIDataset([sample]);
    const codes = new Set(report.validation.errors.map(error => error.code));

    assert.equal(codes.has('POLICY_PROBABILITY_INVALID'), true);
    assert.equal(codes.has('TEACHER_VALUE_INVALID'), true);
    assert.equal(codes.has('OUTCOME_INVALID'), true);
    assert.equal(report.validation.summary.invalidSampleCount, 1);
});

test('auditor explicitly rejects unsupported dataset schema and rules versions', () => {
    const sample = createSample(1);
    sample.schemaVersion = 99;
    sample.rulesVersion = 'classic-v999';

    const report = analyzeNeuralAIDataset([sample]);
    const codes = new Set(report.validation.errors.map(error => error.code));

    assert.equal(codes.has('SCHEMA_VERSION_UNSUPPORTED'), true);
    assert.equal(codes.has('RULES_VERSION_UNSUPPORTED'), true);
    assert.equal(
        report.validation.errors.filter(error => error.category === 'version-compatibility').length,
        2
    );
});


test('reports side-to-move distributions and explicit teacher concentration denominators', () => {
    const red = createSample(1);
    const blue = createSample(2, {
        position: {
            ...createSample(2).position,
            sideToMove: 'blue',
            gameState: { ...createSample(2).position.gameState, currentTurn: 'blue' }
        }
    });
    const report = analyzeNeuralAIDataset([red, blue]);

    assert.deepEqual(report.diversity.sideToMoveCounts, { blue: 1, red: 1 });
    assert.deepEqual(report.summary.concentration.sideToMove, {
        topKey: 'blue', count: 1, denominator: 2, share: 0.5
    });
    assert.equal(report.summary.concentration.policyTeacher.denominator, 2);
    assert.equal(report.summary.concentration.independentGroup.denominator, 2);
});

test('reports per-label valid, invalid, missing counts and denominators', () => {
    const valid = createSample(1);
    const invalid = createSample(2);
    invalid.labels.teacherPolicy.actions[0].probability = -0.5;
    invalid.labels.teacherValue = {
        teacherId: 'teacher-value',
        perspective: 'red',
        value: Number.POSITIVE_INFINITY,
        scale: 'raw'
    };
    invalid.labels.outcome = {
        gameComplete: true,
        winner: 'red',
        result: 'draw',
        perspective: 'red',
        value: 0,
        termination: 'ruleset-terminal'
    };
    const missing = createSample(3);
    missing.labels.teacherPolicy = null;
    missing.labels.teacherValue = null;
    missing.labels.outcome = null;
    missing.labels.tactical = [];

    const report = analyzeNeuralAIDataset([valid, invalid, missing]);

    assert.deepEqual(report.labels.coverageDetails.teacherPolicy, {
        denominator: 3,
        presentCount: 2,
        missingCount: 1,
        validCount: 1,
        invalidCount: 1,
        coverageRate: 2 / 3,
        validCoverageRate: 1 / 3
    });
    assert.equal(report.labels.coverageDetails.teacherValue.invalidCount, 1);
    assert.equal(report.labels.coverageDetails.outcome.invalidCount, 1);
    assert.equal(report.labels.coverageDetails.tactical.denominator, 3);
    assert.deepEqual(report.labels.teacherValue.teachers, { 'teacher-value': 1 });
});

test('reports tactical verifier, value and perspective without inferring missing labels', () => {
    const sample = createSample(1);
    sample.labels.tactical = [
        { name: 'mandatory-defense', value: true, perspective: 'red', verifier: 'rule-check' },
        { name: 'root-threat', value: 'unknown', perspective: 'blue', verifier: 'manual-review' }
    ];
    const report = analyzeNeuralAIDataset([sample]);

    assert.deepEqual(report.labels.tactical.verifiers, {
        'manual-review': 1,
        'rule-check': 1
    });
    assert.deepEqual(report.labels.tactical.values, { true: 1, unknown: 1 });
    assert.deepEqual(report.labels.tactical.perspectives, { blue: 1, red: 1 });
    assert.equal(report.labels.coverageDetails.tactical.presentCount, 1);
    assert.equal(report.labels.coverageDetails.tactical.denominator, 1);
});

test('quality report records a stable content hash independent of input ordering', () => {
    const samples = [createSample(1), createSample(2), createSample(3)];
    const first = analyzeNeuralAIDataset(samples);
    const second = analyzeNeuralAIDataset([...samples].reverse());

    assert.match(first.datasetContentSha256, /^[a-f0-9]{64}$/);
    assert.equal(first.datasetContentSha256, second.datasetContentSha256);
    assert.equal(first.analyzerVersion, first.reportVersion);
});

test('Policy Ready can be established independently of Value readiness', () => {
    const samples = Array.from({ length: 3 }, (_, index) => {
        const sample = createSample(index);
        sample.labels.teacherValue = null;
        sample.labels.outcome = null;
        return sample;
    });
    const report = analyzeNeuralAIDataset(samples);

    assert.equal(report.readiness.stages.policy.status, 'ready');
    assert.equal(report.readiness.stages.value.status, 'insufficient-evidence');
    assert.equal(report.readiness.stages.joint.status, 'insufficient-evidence');
    assert.equal(report.readiness.canTrain, false);
});

test('Value Ready can be established independently of Policy readiness', () => {
    const samples = Array.from({ length: 3 }, (_, index) => {
        const sample = createSample(index);
        sample.labels.teacherPolicy = null;
        return sample;
    });
    const report = analyzeNeuralAIDataset(samples);

    assert.equal(report.readiness.stages.policy.status, 'insufficient-evidence');
    assert.equal(report.readiness.stages.value.status, 'ready');
    assert.equal(report.readiness.stages.value.warnings.some(warning => warning.code === 'OUTCOME_ONLY'), true);
    assert.equal(report.readiness.stages.joint.status, 'insufficient-evidence');
});

test('Joint Training Ready requires both heads and a matching successful split audit', () => {
    const samples = Array.from({ length: 3 }, (_, index) => createSample(index));
    const withoutAudit = analyzeNeuralAIDataset(samples);
    const splitAudit = {
        auditVersion: 'dataset-split-audit-v1',
        manifestVersion: 2,
        valid: true,
        datasetContentSha256: withoutAudit.datasetContentSha256,
        errors: []
    };
    const withAudit = analyzeNeuralAIDataset(samples, { splitAudit });

    assert.equal(withAudit.readiness.stages.policy.status, 'ready');
    assert.equal(withAudit.readiness.stages.value.status, 'ready');
    assert.equal(withAudit.readiness.stages.joint.status, 'ready');

    const failedAudit = analyzeNeuralAIDataset(samples, {
        splitAudit: { ...splitAudit, valid: false, errors: [{ code: 'POSITION_STATE_LEAKAGE' }] }
    });
    assert.equal(failedAudit.readiness.stages.joint.status, 'blocked');

    const mismatchedAudit = analyzeNeuralAIDataset(samples, {
        splitAudit: { ...splitAudit, datasetContentSha256: '0'.repeat(64) }
    });
    assert.equal(mismatchedAudit.readiness.stages.joint.status, 'blocked');
});

test('invalid Policy labels block Policy and Joint readiness', () => {
    const samples = Array.from({ length: 3 }, (_, index) => createSample(index));
    samples[0].labels.teacherPolicy.actions[0].probability = -0.1;
    const preliminary = analyzeNeuralAIDataset(samples);
    const splitAudit = {
        auditVersion: 'dataset-split-audit-v1',
        manifestVersion: 2,
        valid: true,
        datasetContentSha256: preliminary.datasetContentSha256,
        errors: []
    };
    const report = analyzeNeuralAIDataset(samples, { splitAudit });

    assert.equal(report.readiness.stages.policy.status, 'blocked');
    assert.equal(report.readiness.stages.value.status, 'blocked');
    assert.equal(report.readiness.stages.joint.status, 'blocked');
    assert.equal(report.readiness.stages.policy.blockers.some(blocker => blocker.code === 'INVALID_POLICY_LABELS'), true);
});

test('Joint readiness blocks unsupported feature versions without inventing sample-count thresholds', () => {
    const samples = Array.from({ length: 3 }, (_, index) => {
        const sample = createSample(index);
        sample.featureVersion = 'future-unknown-feature-v9';
        return sample;
    });
    const preliminary = analyzeNeuralAIDataset(samples);
    const report = analyzeNeuralAIDataset(samples, {
        splitAudit: {
            auditVersion: 'dataset-split-audit-v1',
            manifestVersion: 2,
            valid: true,
            datasetContentSha256: preliminary.datasetContentSha256,
            errors: []
        }
    });

    assert.equal(report.readiness.stages.policy.status, 'ready');
    assert.equal(report.readiness.stages.value.status, 'ready');
    assert.equal(report.readiness.stages.joint.status, 'blocked');
    assert.equal(report.readiness.stages.joint.blockers.some(blocker => blocker.code === 'FEATURE_VERSION_INCOMPATIBLE'), true);
});

test('Value readiness blocks mixed Teacher Value scales and reports target-path coexistence', () => {
    const samples = Array.from({ length: 3 }, (_, index) => {
        const sample = createSample(index);
        sample.labels.teacherValue = {
            teacherId: 'teacher-value-v1',
            perspective: 'red',
            value: 12 + index,
            scale: index === 0 ? 'raw-evaluator' : 'normalized-0-1'
        };
        return sample;
    });
    const report = analyzeNeuralAIDataset(samples);

    assert.equal(report.readiness.stages.value.status, 'blocked');
    assert.equal(report.readiness.stages.value.blockers.some(blocker => blocker.code === 'VALUE_SCALE_MIXED'), true);
    assert.equal(report.readiness.stages.value.warnings.some(warning => warning.code === 'MULTIPLE_VALUE_SUPERVISION_PATHS'), true);
    assert.deepEqual(report.readiness.stages.value.evidence.teacherScales, {
        'normalized-0-1': 2,
        'raw-evaluator': 1
    });
});


test('Policy readiness blocks semantic perspective and probability inconsistencies', () => {
    const perspectiveMismatch = Array.from({ length: 3 }, (_, index) => createSample(index));
    perspectiveMismatch[0].labels.teacherPolicy.perspective = 'blue';
    const perspectiveReport = analyzeNeuralAIDataset(perspectiveMismatch);

    assert.equal(perspectiveReport.readiness.stages.policy.status, 'blocked');
    assert.equal(perspectiveReport.labels.coverageDetails.teacherPolicy.invalidCount, 1);
    assert.equal(
        perspectiveReport.readiness.stages.policy.blockers.some(blocker => blocker.code === 'INVALID_POLICY_LABELS'),
        true
    );

    const probabilityMismatch = Array.from({ length: 3 }, (_, index) => createSample(index));
    probabilityMismatch[0].labels.teacherPolicy.actions[0].probability = 0.5;
    const probabilityReport = analyzeNeuralAIDataset(probabilityMismatch);

    assert.equal(probabilityReport.readiness.stages.policy.status, 'blocked');
    assert.equal(probabilityReport.labels.coverageDetails.teacherPolicy.invalidCount, 1);
});

test('Value readiness blocks semantically inconsistent Outcome labels', () => {
    const samples = Array.from({ length: 3 }, (_, index) => {
        const sample = createSample(index);
        sample.labels.teacherValue = null;
        return sample;
    });
    samples[0].labels.outcome = {
        gameComplete: true,
        winner: 'red',
        result: 'win',
        perspective: 'red',
        value: -1,
        termination: 'ruleset-terminal'
    };

    const report = analyzeNeuralAIDataset(samples);

    assert.equal(report.readiness.stages.value.status, 'blocked');
    assert.equal(report.labels.coverageDetails.outcome.invalidCount, 1);
    assert.equal(
        report.readiness.stages.value.blockers.some(blocker => blocker.code === 'INVALID_OUTCOME_LABELS'),
        true
    );
});


test('semantic label findings retain original record indexes when malformed records precede them', () => {
    const valid = createSample(1);
    const invalid = createSample(2);
    invalid.labels.teacherPolicy.perspective = 'blue';
    const report = analyzeNeuralAIDataset([null, valid, invalid]);

    assert.equal(report.labels.coverageDetails.teacherPolicy.invalidCount, 1);
    assert.equal(report.labels.coverageDetails.teacherPolicy.validCount, 1);
    assert.equal(report.validation.errors.some(error => error.recordIndex === 0), true);
    assert.equal(report.readiness.stages.policy.status, 'blocked');
});


test('Joint readiness blocks an unknown split auditor version', () => {
    const samples = Array.from({ length: 3 }, (_, index) => createSample(index));
    const preliminary = analyzeNeuralAIDataset(samples);
    const report = analyzeNeuralAIDataset(samples, {
        splitAudit: {
            auditVersion: 'unrecognized-auditor-v99',
            manifestVersion: 2,
            valid: true,
            datasetContentSha256: preliminary.datasetContentSha256,
            errors: []
        }
    });

    assert.equal(report.readiness.stages.policy.status, 'ready');
    assert.equal(report.readiness.stages.value.status, 'ready');
    assert.equal(report.readiness.stages.joint.status, 'blocked');
    assert.equal(
        report.readiness.stages.joint.blockers.some(blocker => blocker.code === 'SPLIT_AUDITOR_VERSION_UNSUPPORTED'),
        true
    );
});
