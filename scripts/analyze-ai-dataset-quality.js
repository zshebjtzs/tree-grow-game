import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateNeuralAISample } from './ai-dataset-collector.js';

export const DATASET_QUALITY_REPORT_VERSION = 'neural-ai-data-quality-v2';

const SPLIT_NAMES = ['train', 'validation', 'test'];
const SUPPORTED_SPLIT_AUDIT_VERSION = 'dataset-split-audit-v1';

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function canonicalize(value) {
    if (Array.isArray(value)) return value.map(canonicalize);
    if (!isRecord(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
}

function hash(value) {
    return createHash('sha256').update(JSON.stringify(canonicalize(value)), 'utf8').digest('hex');
}

function countBy(values) {
    const result = {};
    for (const value of values) {
        const key = value === null || value === undefined || value === '' ? 'unknown' : String(value);
        result[key] = (result[key] || 0) + 1;
    }
    return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
}

function numericSummary(values) {
    const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (!sorted.length) return { count: 0, min: null, median: null, p95: null, max: null };
    const at = fraction => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
    const median = sorted.length % 2
        ? sorted[Math.floor(sorted.length / 2)]
        : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
    return {
        count: sorted.length,
        min: sorted[0],
        median,
        p95: at(0.95),
        max: sorted.at(-1)
    };
}

function createDisjointSet(size) {
    const parent = Array.from({ length: size }, (_, index) => index);
    const rank = Array(size).fill(0);
    function find(value) {
        if (parent[value] !== value) parent[value] = find(parent[value]);
        return parent[value];
    }
    function union(a, b) {
        let aRoot = find(a);
        let bRoot = find(b);
        if (aRoot === bRoot) return;
        if (rank[aRoot] < rank[bRoot]) [aRoot, bRoot] = [bRoot, aRoot];
        parent[bRoot] = aRoot;
        if (rank[aRoot] === rank[bRoot]) rank[aRoot]++;
    }
    return { find, union };
}

function deriveIndependentGroups(samples) {
    const sets = createDisjointSet(samples.length);
    const firstByKey = new Map();
    samples.forEach((sample, index) => {
        const keys = [];
        if (sample.gameId) keys.push('game:' + sample.gameId);
        if (sample.splitGroupId) keys.push('split-group:' + sample.splitGroupId);
        if (sample.map?.seed !== null && sample.map?.seed !== undefined) {
            keys.push('map:' + sample.mapGeneratorVersion + ':' + sample.map.seed);
        }
        for (const key of keys) {
            if (firstByKey.has(key)) sets.union(index, firstByKey.get(key));
            else firstByKey.set(key, index);
        }
    });
    const groups = new Map();
    samples.forEach((sample, index) => {
        const root = sets.find(index);
        if (!groups.has(root)) groups.set(root, []);
        groups.get(root).push(sample);
    });
    return [...groups.values()];
}

function getLiveNodes(sample) {
    const nodes = sample.position?.gameState?.nodes;
    return Array.isArray(nodes) ? nodes.filter(node => node && node.isDestroyed !== true) : [];
}

function getNodeDepths(nodes) {
    const byId = new Map(nodes.map(node => [node.id, node]));
    const depths = new Map();
    function depthOf(node, visiting = new Set()) {
        if (depths.has(node.id)) return depths.get(node.id);
        if (visiting.has(node.id)) return null;
        visiting.add(node.id);
        const parent = node.parentId === null || node.parentId === undefined ? null : byId.get(node.parentId);
        const parentDepth = parent ? depthOf(parent, visiting) : 0;
        visiting.delete(node.id);
        const depth = parentDepth === null ? null : parentDepth + (parent ? 1 : 0);
        depths.set(node.id, depth);
        return depth;
    }
    for (const node of nodes) depthOf(node);
    return depths;
}

function positionMetrics(sample) {
    const nodes = getLiveNodes(sample);
    const roots = nodes.filter(node => node.isRoot === true);
    const children = nodes.map(node => Array.isArray(node.childrenIds) ? node.childrenIds.length : 0);
    const depths = getNodeDepths(nodes);
    const validDepths = [...depths.values()].filter(Number.isFinite);
    return {
        liveNodeCount: nodes.length,
        occupiedAreaCount: new Set(nodes.map(node => node.areaId).filter(value => value !== null && value !== undefined)).size,
        rootCount: roots.length,
        redRootCount: roots.filter(node => node.owner === 'red').length,
        blueRootCount: roots.filter(node => node.owner === 'blue').length,
        frozenNodeCount: nodes.filter(node => node.isFrozen === true).length,
        branchingNodeCount: children.filter(count => count > 1).length,
        maxChildren: children.length ? Math.max(...children) : 0,
        maxTreeDepth: validDepths.length ? Math.max(...validDepths) : null,
        legalActionCount: Array.isArray(sample.legalActions) ? sample.legalActions.length : 0
    };
}

function actionKey(action) {
    return action && Number.isInteger(action.parentNodeId) && Number.isInteger(action.targetAreaId)
        ? action.parentNodeId + ':' + action.targetAreaId
        : null;
}

function inspectLabels(samples) {
    const errors = [];
    const policyKinds = [];
    const teacherIds = [];
    const selectedParentKinds = [];
    const selectedParentDepths = [];
    const tacticalNames = [];
    const search = {
        completedDepth: [],
        nodes: [],
        elapsedMs: [],
        configuredTargetMs: [],
        tacticalDecisionComplete: [],
        preparationComplete: []
    };
    const outcomes = [];
    const decisionReasons = [];
    const tacticalSignalNames = [
        'immediateWinningMove',
        'structuralDefense',
        'structuralRiskDetected',
        'forcedWinInTwoMoves',
        'forcedMaterialGainInTwoMoves',
        'forcedTacticalSequenceInThreeMoves',
        'counterattackSequence',
        'inducementValidated',
        'sacrificeValidated'
    ];
    const tacticalSignals = Object.fromEntries(tacticalSignalNames.map(name => [name, {
        detected: 0,
        notDetectedOnCompleteSearch: 0,
        unresolved: 0,
        unknown: 0
    }]));
    let policyCount = 0;
    let teacherValueCount = 0;
    let outcomeCount = 0;
    let tacticalSampleCount = 0;
    let policyActionCount = 0;
    let legalPolicyActionCount = 0;

    for (const [recordIndex, sample] of samples.entries()) {
        if (!isRecord(sample)) continue;
        const labels = isRecord(sample.labels) ? sample.labels : {};
        const policy = labels.teacherPolicy;
        if (policy) {
            policyCount++;
            policyKinds.push(policy.kind);
            teacherIds.push(policy.teacherId);
            const legal = new Set((Array.isArray(sample.legalActions) ? sample.legalActions : []).map(actionKey).filter(Boolean));
            const actions = Array.isArray(policy.actions) ? policy.actions : [];
            if (policy.kind === 'chosen-action' && actions.length !== 1) {
                errors.push({ code: 'CHOSEN_ACTION_COUNT_INVALID', category: 'policy-label', sampleId: sample.sampleId, recordIndex, actionCount: actions.length });
            }
            const liveNodes = getLiveNodes(sample);
            const nodesById = new Map(liveNodes.map(node => [node.id, node]));
            const depths = getNodeDepths(liveNodes);
            const probabilitySum = actions.reduce((sum, item) => sum + (Number.isFinite(item?.probability) ? item.probability : 0), 0);
            policyActionCount += actions.length;
            for (const item of actions) {
                const key = actionKey(item?.action);
                if (key && legal.has(key)) legalPolicyActionCount++;
                else errors.push({ code: 'POLICY_ACTION_NOT_LEGAL', category: 'policy-label', sampleId: sample.sampleId, recordIndex, action: item?.action ?? null });
                const parent = nodesById.get(item?.action?.parentNodeId);
                selectedParentKinds.push(parent ? (parent.isRoot === true ? 'root' : 'non-root') : 'unknown');
                selectedParentDepths.push(parent ? depths.get(parent.id) : null);
                if (!Number.isFinite(item?.probability) || item.probability < 0) {
                    errors.push({ code: 'POLICY_PROBABILITY_INVALID', category: 'policy-label', sampleId: sample.sampleId, recordIndex });
                }
            }
            if (actions.length && Math.abs(probabilitySum - 1) > 1e-6) {
                errors.push({ code: 'POLICY_PROBABILITY_SUM_INVALID', category: 'policy-label', sampleId: sample.sampleId, recordIndex, probabilitySum });
            }
            if (policy.perspective !== sample.position?.sideToMove) {
                errors.push({ code: 'POLICY_PERSPECTIVE_MISMATCH', category: 'policy-label', sampleId: sample.sampleId, recordIndex });
            }
            const config = isRecord(policy.searchConfig) ? policy.searchConfig : {};
            decisionReasons.push(config.decisionReason);
            const signalRecord = isRecord(config.tacticalSignals) ? config.tacticalSignals : {};
            for (const name of tacticalSignalNames) {
                const value = signalRecord[name];
                if (value === true) tacticalSignals[name].detected++;
                else if (value === false && config.tacticalDecisionComplete === true) {
                    tacticalSignals[name].notDetectedOnCompleteSearch++;
                } else if (value === false) tacticalSignals[name].unresolved++;
                else tacticalSignals[name].unknown++;
            }
            for (const key of Object.keys(search)) {
                const value = config[key];
                if (key === 'completedDepth' || key === 'nodes' || key === 'elapsedMs' || key === 'configuredTargetMs') {
                    if (Number.isFinite(value)) search[key].push(value);
                } else if (typeof value === 'boolean') {
                    search[key].push(value);
                }
            }
        }
        if (labels.teacherValue !== null && labels.teacherValue !== undefined) teacherValueCount++;
        const outcome = labels.outcome;
        if (outcome) {
            outcomeCount++;
            outcomes.push(outcome.result ?? 'unknown');
            if (outcome.gameComplete !== true) {
                errors.push({ code: 'OUTCOME_NOT_COMPLETE', category: 'outcome-label', sampleId: sample.sampleId, recordIndex });
            } else if (outcome.result === 'draw') {
                if (outcome.winner !== null || outcome.value !== 0) {
                    errors.push({ code: 'OUTCOME_DRAW_INCONSISTENT', category: 'outcome-label', sampleId: sample.sampleId, recordIndex });
                }
            } else if (outcome.result === 'win') {
                const expected = outcome.winner === outcome.perspective ? 1 : -1;
                if (!['red', 'blue'].includes(outcome.winner) ||
                    !['red', 'blue'].includes(outcome.perspective) ||
                    outcome.value !== expected) {
                    errors.push({ code: 'OUTCOME_WIN_INCONSISTENT', category: 'outcome-label', sampleId: sample.sampleId, recordIndex });
                }
            } else {
                errors.push({ code: 'OUTCOME_RESULT_UNKNOWN', category: 'outcome-label', sampleId: sample.sampleId, recordIndex });
            }
        }
        if (Array.isArray(labels.tactical) && labels.tactical.length) {
            tacticalSampleCount++;
            for (const label of labels.tactical) tacticalNames.push(label?.name ?? 'unknown');
        }
    }

    return {
        errors,
        coverage: {
            teacherPolicy: policyCount,
            teacherValue: teacherValueCount,
            outcome: outcomeCount,
            tactical: tacticalSampleCount
        },
        policy: {
            kinds: countBy(policyKinds),
            teachers: countBy(teacherIds),
            selectedParentKinds: countBy(selectedParentKinds),
            selectedParentDepths: numericSummary(selectedParentDepths),
            actionCount: policyActionCount,
            legalActionCount: legalPolicyActionCount,
            legalActionRate: policyActionCount ? legalPolicyActionCount / policyActionCount : null
        },
        outcomeDistribution: countBy(outcomes),
        tacticalLabelDistribution: countBy(tacticalNames),
        teacherTacticalTelemetry: {
            decisionReasons: countBy(decisionReasons),
            signals: tacticalSignals
        },
        teacherSearch: {
            completedDepth: countBy(search.completedDepth),
            tacticalDecisionComplete: countBy(search.tacticalDecisionComplete),
            preparationComplete: countBy(search.preparationComplete),
            nodes: numericSummary(search.nodes),
            elapsedMs: numericSummary(search.elapsedMs),
            configuredTargetMs: numericSummary(search.configuredTargetMs)
        }
    };
}

function classifyValidationError(code) {
    if (code.startsWith('POLICY_') || code.startsWith('CHOSEN_ACTION_')) return 'policy-label';
    if (code.startsWith('TEACHER_VALUE_')) return 'value-label';
    if (code.startsWith('OUTCOME_')) return 'outcome-label';
    if (code.startsWith('TACTICAL_')) return 'tactical-label';
    if (code.startsWith('LEGAL_ACTION')) return 'legal-action';
    if (code === 'RULESET_UNSUPPORTED' || code === 'RULES_VERSION_UNSUPPORTED' ||
        code === 'SCHEMA_VERSION_UNSUPPORTED') return 'version-compatibility';
    if (code === 'GAME_STATE_INVALID' || code === 'TURN_MISMATCH' ||
        code === 'RED_BASE_ROOT_MISSING' || code === 'BLUE_BASE_ROOT_MISSING') {
        return 'state-semantic';
    }
    if (code.startsWith('NODE_') || code.startsWith('AREA_') ||
        code.startsWith('ADJACENCY_') || code === 'MAP_SEED_INVALID' ||
        code === 'BASE_AREA_OUT_OF_RANGE') return 'map-semantic';
    return 'schema-structure';
}

function buildLabelCoverageDetails(samples, validationReport, semanticErrors = []) {
    const definitions = {
        teacherPolicy: ['policy-label', 'legal-action'],
        teacherValue: ['value-label'],
        outcome: ['outcome-label'],
        tactical: ['tactical-label']
    };
    const invalidByCategory = Object.fromEntries(Object.keys(definitions).map(key => [key, new Set()]));
    for (const error of [...validationReport.errors, ...semanticErrors]) {
        for (const [label, categories] of Object.entries(definitions)) {
            if (categories.includes(error.category) && Number.isInteger(error.recordIndex)) {
                invalidByCategory[label].add(error.recordIndex);
            }
        }
    }
    const details = {};
    for (const [label, categories] of Object.entries(definitions)) {
        let presentCount = 0;
        let invalidCount = 0;
        samples.forEach((sample, index) => {
            const labels = isRecord(sample?.labels) ? sample.labels : {};
            const present = label === 'tactical'
                ? Array.isArray(labels.tactical) && labels.tactical.length > 0
                : labels[label] !== null && labels[label] !== undefined;
            if (present) {
                presentCount++;
                if (invalidByCategory[label].has(index)) invalidCount++;
            }
        });
        const validCount = presentCount - invalidCount;
        details[label] = {
            denominator: samples.length,
            presentCount,
            missingCount: samples.length - presentCount,
            validCount,
            invalidCount,
            coverageRate: samples.length ? presentCount / samples.length : null,
            validCoverageRate: samples.length ? validCount / samples.length : null
        };
    }
    return details;
}

function concentrationSummary(counts, denominator) {
    const entries = Object.entries(counts).filter(([key]) => key !== 'unknown')
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const [topKey, count] = entries[0] || [null, 0];
    return {
        topKey,
        count,
        denominator,
        share: denominator ? count / denominator : null
    };
}

function createReadinessStage({ hardBlockers = [], evidenceGaps = [], warnings = [], evidence = {}, limitations = [] }) {
    const status = hardBlockers.length
        ? 'blocked'
        : evidenceGaps.length
            ? 'insufficient-evidence'
            : 'ready';
    return {
        status,
        blockers: hardBlockers,
        evidenceGaps,
        warnings,
        evidence,
        limitations
    };
}

function buildTrainingReadiness({
    validationReport,
    coverageDetails,
    independentGroupCount,
    recordSamples,
    splitAudit,
    datasetContentSha256
}) {
    const sampleValidationBlockers = validationReport.summary.invalidSampleCount > 0
        ? [{
            code: 'INVALID_SAMPLES_PRESENT',
            count: validationReport.summary.invalidSampleCount,
            message: 'Samples failing the authoritative Schema / state / rules validator must be removed from the training export or corrected at source.'
        }]
        : [];
    const versionErrors = validationReport.errors.filter(error => error.category === 'version-compatibility');
    const versionBlockers = versionErrors.length
        ? [{ code: 'VERSION_COMPATIBILITY_ERRORS', count: versionErrors.length }]
        : [];

    const policyCoverage = coverageDetails.teacherPolicy;
    const policyBlockers = [
        ...sampleValidationBlockers,
        ...versionBlockers,
        ...(policyCoverage.invalidCount > 0
            ? [{ code: 'INVALID_POLICY_LABELS', count: policyCoverage.invalidCount }]
            : [])
    ];
    const policyGaps = [];
    if (policyCoverage.validCount === 0) policyGaps.push({
        code: 'NO_VALID_POLICY_SUPERVISION',
        message: 'At least one valid Teacher Policy sample is required.'
    });
    if (independentGroupCount < 3) policyGaps.push({
        code: 'INSUFFICIENT_INDEPENDENT_GROUPS',
        observed: independentGroupCount,
        required: 3
    });
    const policyTeacherCounts = countBy(recordSamples
        .filter(sample => sample.labels?.teacherPolicy !== null && sample.labels?.teacherPolicy !== undefined)
        .map(sample => sample.labels.teacherPolicy.teacherId));
    const policyTeacherTop = concentrationSummary(policyTeacherCounts, policyCoverage.presentCount);
    const policyWarnings = policyTeacherTop.share !== null && policyTeacherTop.share > 0.5
        ? [{ code: 'POLICY_TEACHER_CONCENTRATION', ...policyTeacherTop }]
        : [];
    const policy = createReadinessStage({
        hardBlockers: policyBlockers,
        evidenceGaps: policyGaps,
        warnings: policyWarnings,
        evidence: {
            policyCoverage,
            independentGroupCount,
            teacherDistribution: policyTeacherCounts,
            teacherConcentration: policyTeacherTop
        },
        limitations: [
            'Policy Ready only confirms valid supervised actions and split-group sufficiency; it does not prove that the Teacher is optimal or representative.'
        ]
    });

    const valueCoverage = coverageDetails.teacherValue;
    const outcomeCoverage = coverageDetails.outcome;
    const valueBlockers = [
        ...sampleValidationBlockers,
        ...versionBlockers,
        ...(valueCoverage.invalidCount > 0
            ? [{ code: 'INVALID_VALUE_LABELS', count: valueCoverage.invalidCount }]
            : []),
        ...(outcomeCoverage.invalidCount > 0
            ? [{ code: 'INVALID_OUTCOME_LABELS', count: outcomeCoverage.invalidCount }]
            : [])
    ];
    const valueGaps = [];
    if (valueCoverage.validCount + outcomeCoverage.validCount === 0) valueGaps.push({
        code: 'NO_VALID_VALUE_OR_OUTCOME_SUPERVISION',
        message: 'At least one valid Teacher Value or confirmed Outcome sample is required.'
    });
    if (independentGroupCount < 3) valueGaps.push({
        code: 'INSUFFICIENT_INDEPENDENT_GROUPS',
        observed: independentGroupCount,
        required: 3
    });
    const valueWarnings = [];
    if (valueCoverage.validCount > 0 && outcomeCoverage.validCount === 0) {
        valueWarnings.push({ code: 'VALUE_TEACHER_ONLY', message: 'Current Value supervision comes only from Teacher Value estimates, not confirmed game outcomes.' });
    } else if (valueCoverage.validCount === 0 && outcomeCoverage.validCount > 0) {
        valueWarnings.push({ code: 'OUTCOME_ONLY', message: 'Current Value supervision comes only from confirmed Outcome labels.' });
    }
    const valueTeacherSamples = recordSamples.filter(sample =>
        sample.labels?.teacherValue !== null && sample.labels?.teacherValue !== undefined
    );
    const valueTeacherCounts = countBy(valueTeacherSamples.map(sample => sample.labels.teacherValue.teacherId));
    const valueScaleCounts = countBy(valueTeacherSamples.map(sample => sample.labels.teacherValue.scale));
    const valuePerspectiveCounts = countBy(valueTeacherSamples.map(sample => sample.labels.teacherValue.perspective));
    const knownValueScales = Object.keys(valueScaleCounts).filter(key => key !== 'unknown');
    if (knownValueScales.length > 1) {
        valueBlockers.push({
            code: 'VALUE_SCALE_MIXED',
            observedScales: knownValueScales,
            message: 'Teacher Value targets with different scales cannot be mixed without an explicit normalization contract.'
        });
    }
    if (valueCoverage.validCount > 0 && outcomeCoverage.validCount > 0) {
        valueWarnings.push({
            code: 'MULTIPLE_VALUE_SUPERVISION_PATHS',
            message: 'Teacher Value and confirmed Outcome are both available; choose or explicitly normalize the training target rather than merging them implicitly.'
        });
    }
    const valueTeacherConcentration = concentrationSummary(valueTeacherCounts, valueCoverage.presentCount);
    if (valueTeacherConcentration.share !== null && valueTeacherConcentration.share > 0.5) {
        valueWarnings.push({ code: 'VALUE_TEACHER_CONCENTRATION', ...valueTeacherConcentration });
    }
    const value = createReadinessStage({
        hardBlockers: valueBlockers,
        evidenceGaps: valueGaps,
        warnings: valueWarnings,
        evidence: {
            teacherValueCoverage: valueCoverage,
            outcomeCoverage,
            teacherDistribution: valueTeacherCounts,
            teacherConcentration: valueTeacherConcentration,
            teacherScales: valueScaleCounts,
            teacherPerspectives: valuePerspectiveCounts
        },
        limitations: [
            'Teacher Value estimates and confirmed Outcome targets are different supervision paths and must remain distinguishable in training configuration.'
        ]
    });

    const featureVersions = countBy(recordSamples.map(sample => sample.featureVersion));
    const rulesetIds = countBy(recordSamples.map(sample => sample.rulesetId));
    const rulesVersions = countBy(recordSamples.map(sample => String(sample.rulesVersion)));
    const jointBlockers = [];
    const jointGaps = [];
    const jointWarnings = [];

    if (policy.status === 'blocked') jointBlockers.push({ code: 'POLICY_HEAD_BLOCKED' });
    if (value.status === 'blocked') jointBlockers.push({ code: 'VALUE_HEAD_BLOCKED' });
    if (policy.status === 'insufficient-evidence') jointGaps.push({ code: 'POLICY_HEAD_INSUFFICIENT_EVIDENCE' });
    if (value.status === 'insufficient-evidence') jointGaps.push({ code: 'VALUE_HEAD_INSUFFICIENT_EVIDENCE' });

    const supportedFeatureVersions = Object.keys(featureVersions).filter(key => key !== 'unknown');
    if (supportedFeatureVersions.length !== 1 || supportedFeatureVersions[0] !== 'raw-state-v1') {
        jointBlockers.push({
            code: 'FEATURE_VERSION_INCOMPATIBLE',
            observed: supportedFeatureVersions,
            supported: ['raw-state-v1']
        });
    }
    if (Object.keys(rulesetIds).filter(key => key !== 'unknown').length !== 1 ||
        Object.keys(rulesVersions).filter(key => key !== 'unknown').length !== 1) {
        jointBlockers.push({
            code: 'RULESET_OR_RULES_VERSION_MIXED',
            rulesetIds,
            rulesVersions
        });
    }

    if (!splitAudit) {
        jointGaps.push({ code: 'SPLIT_AUDIT_MISSING' });
    } else {
        if (typeof splitAudit.auditVersion !== 'string' || !splitAudit.auditVersion.trim()) {
            jointGaps.push({ code: 'SPLIT_AUDITOR_VERSION_MISSING' });
        } else if (splitAudit.auditVersion !== SUPPORTED_SPLIT_AUDIT_VERSION) {
            jointBlockers.push({
                code: 'SPLIT_AUDITOR_VERSION_UNSUPPORTED',
                observed: splitAudit.auditVersion,
                supported: SUPPORTED_SPLIT_AUDIT_VERSION
            });
        }
        if (splitAudit.valid !== true) {
            jointBlockers.push({
                code: 'SPLIT_AUDIT_FAILED',
                errors: Array.isArray(splitAudit.errors) ? splitAudit.errors.length : null
            });
        }
        if (splitAudit.datasetContentSha256 !== datasetContentSha256) {
            jointBlockers.push({
                code: 'SPLIT_AUDIT_DATASET_MISMATCH',
                expected: datasetContentSha256,
                observed: splitAudit.datasetContentSha256 ?? null
            });
        }
        if (![1, 2].includes(splitAudit.manifestVersion)) {
            jointBlockers.push({
                code: 'MANIFEST_VERSION_UNSUPPORTED',
                observed: splitAudit.manifestVersion ?? null
            });
        } else if (splitAudit.manifestVersion === 1) {
            jointWarnings.push({
                code: 'LEGACY_MANIFEST_V1',
                message: 'Manifest v1 passed integrity checks but does not carry the expanded v2 provenance identity.'
            });
        }
    }

    const joint = createReadinessStage({
        hardBlockers: jointBlockers,
        evidenceGaps: jointGaps,
        warnings: jointWarnings,
        evidence: {
            policyStatus: policy.status,
            valueStatus: value.status,
            splitAudit: splitAudit ? {
                auditVersion: splitAudit.auditVersion ?? null,
                valid: splitAudit.valid === true,
                manifestVersion: splitAudit.manifestVersion ?? null,
                datasetContentSha256: splitAudit.datasetContentSha256 ?? null
            } : null,
            datasetContentSha256,
            featureVersions,
            rulesetIds,
            rulesVersions
        },
        limitations: [
            'Joint Training Ready only authorizes consideration of a controlled offline training experiment; it does not authorize self-play, tournaments, deployment, or claim model quality.'
        ]
    });

    return { policy, value, joint };
}

function validateDatasetSamples(samples) {
    const errors = [];
    const errorCodeCounts = {};
    let validSampleCount = 0;

    samples.forEach((sample, index) => {
        const result = validateNeuralAISample(sample);
        if (result.valid) {
            validSampleCount++;
            return;
        }
        for (const validationError of result.errors) {
            const code = validationError.code || 'VALIDATION_ERROR_UNKNOWN';
            errorCodeCounts[code] = (errorCodeCounts[code] || 0) + 1;
            errors.push({
                ...validationError,
                category: classifyValidationError(code),
                sampleId: typeof sample?.sampleId === 'string' ? sample.sampleId : null,
                recordIndex: index
            });
        }
    });

    return {
        summary: {
            sampleCount: samples.length,
            validSampleCount,
            invalidSampleCount: samples.length - validSampleCount,
            errorCount: errors.length,
            errorCodeCounts: Object.fromEntries(
                Object.entries(errorCodeCounts).sort(([a], [b]) => a.localeCompare(b))
            )
        },
        errors
    };
}

export function analyzeNeuralAIDataset(samples, { batchId = null, splitAudit = null } = {}) {
    if (!Array.isArray(samples)) throw new TypeError('samples must be an array');
    const errors = [];
    const warnings = [];
    const validationReport = validateDatasetSamples(samples);
    errors.push(...validationReport.errors);
    const ids = new Set();
    const stateFingerprints = new Set();
    const contentFingerprints = new Set();
    const duplicateStateIds = [];
    const duplicateContentIds = [];
    const metrics = samples.map(sample => {
        if (!isRecord(sample)) {
            errors.push({ code: 'SAMPLE_NOT_OBJECT' });
            return null;
        }
        if (typeof sample.sampleId !== 'string' || !sample.sampleId) {
            errors.push({ code: 'SAMPLE_ID_MISSING' });
        } else if (ids.has(sample.sampleId)) {
            errors.push({ code: 'DUPLICATE_SAMPLE_ID', sampleId: sample.sampleId });
        } else ids.add(sample.sampleId);

        const fingerprint = hash({
            map: sample.map,
            position: sample.position,
            legalActions: sample.legalActions
        });
        const { sampleId, gameId, positionIndex, splitGroupId, source, ...content } = sample;
        const contentFingerprint = hash(content);
        if (contentFingerprints.has(contentFingerprint)) {
            duplicateContentIds.push(sample.sampleId ?? null);
            errors.push({ code: 'DUPLICATE_SAMPLE_CONTENT', sampleId: sample.sampleId ?? null });
        } else contentFingerprints.add(contentFingerprint);
        if (stateFingerprints.has(fingerprint)) duplicateStateIds.push(sample.sampleId ?? null);
        else stateFingerprints.add(fingerprint);
        return positionMetrics(sample);
    }).filter(Boolean);

    const groups = deriveIndependentGroups(samples.filter(isRecord));
    const gameCounts = countBy(samples.filter(isRecord).map(sample => sample.gameId));
    const mapCounts = countBy(samples.filter(isRecord).map(sample =>
        sample.map?.seed === null || sample.map?.seed === undefined
            ? null
            : sample.mapGeneratorVersion + ':' + sample.map.seed
    ));
    const mapTopologyCounts = countBy(samples.filter(isRecord).map(sample =>
        isRecord(sample.map) ? hash({
            areaCount: sample.map.areaCount,
            areaCenters: sample.map.areaCenters,
            adjacency: sample.map.adjacency
        }) : null
    ));
    const recordSamples = samples.filter(isRecord);
    const labelReport = inspectLabels(samples);
    errors.push(...labelReport.errors);
    const coverageDetails = buildLabelCoverageDetails(samples, validationReport, labelReport.errors);
    const sideToMoveCounts = countBy(recordSamples.map(sample => sample.position?.sideToMove));
    const teacherValueCounts = countBy(recordSamples.filter(sample => sample.labels?.teacherValue !== null && sample.labels?.teacherValue !== undefined).map(sample => sample.labels.teacherValue.teacherId));
    const tacticalVerifiers = [];
    const tacticalValues = [];
    const tacticalPerspectives = [];
    for (const sample of recordSamples) {
        for (const label of Array.isArray(sample.labels?.tactical) ? sample.labels.tactical : []) {
            tacticalVerifiers.push(label?.verifier);
            tacticalValues.push(label?.value);
            tacticalPerspectives.push(label?.perspective);
        }
    }

    const distributions = {};
    for (const key of [
        'liveNodeCount', 'occupiedAreaCount', 'rootCount', 'redRootCount',
        'blueRootCount', 'frozenNodeCount', 'branchingNodeCount',
        'maxChildren', 'maxTreeDepth', 'legalActionCount'
    ]) {
        distributions[key] = numericSummary(metrics.map(metric => metric[key]));
    }

    const topGameShare = samples.length
        ? Math.max(0, ...Object.values(gameCounts)) / samples.length
        : 0;
    const knownMapCounts = Object.entries(mapCounts).filter(([key]) => key !== 'unknown').map(([, count]) => count);
    const topMapShare = samples.length
        ? Math.max(0, ...knownMapCounts) / samples.length
        : 0;
    const largestGroupShare = samples.length
        ? Math.max(0, ...groups.map(group => group.length)) / samples.length
        : 0;

    if (groups.length < 3) warnings.push({
        code: 'INSUFFICIENT_INDEPENDENT_GROUPS',
        message: 'At least three independent groups are required by the current dataset splitter.',
        observed: groups.length,
        required: 3
    });
    if (topGameShare > 0.5) warnings.push({
        code: 'GAME_CONCENTRATION',
        message: 'More than half of all samples come from one game.',
        share: topGameShare
    });
    if (topMapShare > 0.5) warnings.push({
        code: 'MAP_CONCENTRATION',
        message: 'More than half of all samples come from one map seed.',
        share: topMapShare
    });
    if (largestGroupShare > 0.5) warnings.push({
        code: 'GROUP_CONCENTRATION',
        message: 'More than half of all samples belong to one indivisible split group.',
        share: largestGroupShare
    });
    if (labelReport.coverage.tactical === 0) warnings.push({
        code: 'NO_VERIFIED_TACTICAL_LABELS',
        message: 'No explicit tactical labels are present; search-completion telemetry is not a substitute for tactical ground truth.'
    });
    if (duplicateContentIds.length) warnings.push({
        code: 'DUPLICATE_SAMPLE_CONTENT',
        message: 'Samples with identical training content were found; the N1-D splitter rejects duplicate sample content.',
        count: duplicateContentIds.length,
        sampleIds: duplicateContentIds.slice(0, 20)
    });
    if (duplicateStateIds.length) warnings.push({
        code: 'DUPLICATE_POSITION_STATES',
        message: 'Exact repeated map/state/legal-action snapshots were found.',
        count: duplicateStateIds.length,
        sampleIds: duplicateStateIds.slice(0, 20)
    });
    if (samples.length && labelReport.coverage.teacherPolicy === 0) warnings.push({
        code: 'NO_POLICY_SUPERVISION',
        message: 'No teacher Policy labels are available.'
    });
    if (samples.length && labelReport.coverage.teacherValue + labelReport.coverage.outcome === 0) warnings.push({
        code: 'NO_VALUE_SUPERVISION',
        message: 'Neither teacher Value nor confirmed Outcome labels are available.'
    });

    const datasetContentSha256 = hash(
        [...samples].sort((a, b) => String(a?.sampleId ?? '').localeCompare(String(b?.sampleId ?? '')))
    );
    const trainingReadiness = buildTrainingReadiness({
        validationReport,
        coverageDetails,
        independentGroupCount: groups.length,
        recordSamples,
        splitAudit,
        datasetContentSha256
    });

    const readiness = {
        valid: errors.length === 0,
        independentGroupCount: groups.length,
        canSplit: errors.length === 0 && groups.length >= SPLIT_NAMES.length,
        canTrain: errors.length === 0 &&
            groups.length >= SPLIT_NAMES.length &&
            labelReport.coverage.teacherPolicy > 0 &&
            labelReport.coverage.teacherValue + labelReport.coverage.outcome > 0,
        stages: trainingReadiness,
        notes: [
            'Legacy canTrain retains its previous structural meaning; use stages.policy, stages.value and stages.joint for explicit experiment gating.',
            'Readiness is a structural gate, not a claim that the teacher is strong or that the dataset is representative.',
            'No minimum sample count, tactical coverage target, or model-quality threshold is inferred by this analyzer.'
        ]
    };

    return {
        reportVersion: DATASET_QUALITY_REPORT_VERSION,
        analyzerVersion: DATASET_QUALITY_REPORT_VERSION,
        datasetContentSha256,
        batchId,
        generatedAt: new Date().toISOString(),
        validation: validationReport,
        summary: {
            sampleCount: samples.length,
            uniqueSampleIdCount: ids.size,
            uniqueGameCount: Object.keys(gameCounts).filter(key => key !== 'unknown').length,
            uniqueMapCount: Object.keys(mapCounts).filter(key => key !== 'unknown').length,
            uniqueMapTopologyCount: Object.keys(mapTopologyCounts).filter(key => key !== 'unknown').length,
            independentGroupCount: groups.length,
            duplicatePositionStateCount: duplicateStateIds.length,
            largestGameShare: topGameShare,
            largestMapShare: topMapShare,
            largestSplitGroupShare: largestGroupShare,
            concentration: {
                game: concentrationSummary(gameCounts, samples.length),
                mapSeed: concentrationSummary(mapCounts, samples.length),
                independentGroup: {
                    topKey: groups.length ? 'largest-independent-group' : null,
                    count: Math.max(0, ...groups.map(group => group.length)),
                    denominator: samples.length,
                    share: samples.length ? Math.max(0, ...groups.map(group => group.length)) / samples.length : null
                },
                sideToMove: concentrationSummary(sideToMoveCounts, recordSamples.length),
                policyTeacher: concentrationSummary(labelReport.policy.teachers, labelReport.coverage.teacherPolicy),
                valueTeacher: concentrationSummary(teacherValueCounts, labelReport.coverage.teacherValue)
            }
        },
        diversity: {
            gameSampleCounts: gameCounts,
            mapSampleCounts: mapCounts,
            mapTopologyCounts,
            sideToMoveCounts,
            positionDistributions: distributions
        },
        labels: {
            coverage: labelReport.coverage,
            coverageDetails,
            policy: labelReport.policy,
            teacherValue: {
                teachers: teacherValueCounts,
                scaleDistribution: countBy(recordSamples.filter(sample => sample.labels?.teacherValue !== null && sample.labels?.teacherValue !== undefined).map(sample => sample.labels.teacherValue.scale))
            },
            tactical: {
                verifiers: countBy(tacticalVerifiers),
                values: countBy(tacticalValues),
                perspectives: countBy(tacticalPerspectives)
            },
            outcomeDistribution: labelReport.outcomeDistribution,
            tacticalLabelDistribution: labelReport.tacticalLabelDistribution,
            teacherTacticalTelemetry: labelReport.teacherTacticalTelemetry,
            teacherSearch: labelReport.teacherSearch
        },
        readiness,
        errors,
        warnings
    };
}

function parseArgs(argv) {
    const options = { input: null, output: null, batchId: null, splitAudit: null };
    for (let index = 0; index < argv.length; index++) {
        const arg = argv[index];
        if (arg === '--input') options.input = argv[++index] || null;
        else if (arg === '--output') options.output = argv[++index] || null;
        else if (arg === '--batch-id') options.batchId = argv[++index] || null;
        else if (arg === '--split-audit') options.splitAudit = argv[++index] || null;
        else if (arg === '--help' || arg === '-h') {
            console.log('Usage: npm run analyze:ai-dataset-quality -- --input ./dataset/save-history.json [--output ./dataset/quality-report.json] [--batch-id import-001] [--split-audit ./dataset-export/audit-report.json]');
            process.exit(0);
        } else throw new Error('Unknown argument: ' + arg);
    }
    if (!options.input) throw new Error('One --input is required.');
    return options;
}

export function analyzeNeuralAIDatasetFile(inputPath, { outputPath = null, batchId = null, splitAudit = null } = {}) {
    const parsed = JSON.parse(readFileSync(inputPath, 'utf8'));
    if (!isRecord(parsed) || parsed.schemaVersion !== 1 || !Array.isArray(parsed.samples)) {
        throw new TypeError('Input must be a Schema v1 dataset object with a samples array.');
    }
    const splitAuditReport = splitAudit ? JSON.parse(readFileSync(splitAudit, 'utf8')) : null;
    const report = analyzeNeuralAIDataset(parsed.samples, { batchId, splitAudit: splitAuditReport });
    const target = resolve(outputPath || (resolve(inputPath) + '.quality-report.json'));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, JSON.stringify(report, null, 2) + '\n', 'utf8');
    return { report, outputPath: target, inputFileName: basename(inputPath) };
}

async function main() {
    const options = parseArgs(process.argv.slice(2));
    const result = analyzeNeuralAIDatasetFile(options.input, {
        outputPath: options.output,
        batchId: options.batchId,
        splitAudit: options.splitAudit
    });
    const { report } = result;
    console.log('[AI Dataset Quality] samples=' + report.summary.sampleCount +
        ', groups=' + report.summary.independentGroupCount +
        ', errors=' + report.errors.length +
        ', warnings=' + report.warnings.length);
    console.log('[AI Dataset Quality] report: ' + result.outputPath);
    if (report.errors.length) process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    await main().catch(error => {
        console.error('[AI Dataset Quality] ' + error.message);
        process.exitCode = 1;
    });
}
