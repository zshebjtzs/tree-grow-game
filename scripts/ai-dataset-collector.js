import { GameState } from '../js/game/GameState.js';
import { RuleEngine, RULESET_ID, RULES_VERSION } from '../js/game/RuleEngine.js';
import { TreeGrowAIAdapter } from '../js/ai/TreeGrowAIAdapter.js';

export const DATASET_COLLECTOR_VERSION = 'dataset-tool-v1';

const SOURCE_KINDS = new Set(['synthetic', 'save-history', 'manual', 'teacher-search']);
const SIDES = new Set(['red', 'blue']);

function issue(code, path, message) {
    return { code, path, message };
}

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function finiteInteger(value, min = 0) {
    return Number.isInteger(value) && value >= min;
}

function validateLabels(labels, legalActionKeys, errors) {
    if (!isRecord(labels)) {
        errors.push(issue('LABELS_INVALID', 'labels', 'labels must be an object'));
        return;
    }

    const policy = labels.teacherPolicy;
    if (policy !== null && policy !== undefined) {
        if (!isRecord(policy) || !['search-root-distribution', 'chosen-action'].includes(policy.kind) ||
            typeof policy.teacherId !== 'string' || !policy.teacherId.trim() ||
            !SIDES.has(policy.perspective) || !Array.isArray(policy.actions) || !policy.actions.length) {
            errors.push(issue('POLICY_SHAPE_INVALID', 'labels.teacherPolicy', 'teacher policy metadata or actions are invalid'));
        } else {
            let total = 0;
            const seen = new Set();
            for (const [index, entry] of policy.actions.entries()) {
                const key = entry?.action && `${entry.action.parentNodeId}:${entry.action.targetAreaId}`;
                if (!key || !legalActionKeys.has(key) || seen.has(key)) {
                    errors.push(issue('POLICY_ACTION_INVALID', `labels.teacherPolicy.actions[${index}]`, 'policy action must be unique and belong to legalActions'));
                }
                seen.add(key);
                if (!Number.isFinite(entry?.probability) || entry.probability < 0) {
                    errors.push(issue('POLICY_PROBABILITY_INVALID', `labels.teacherPolicy.actions[${index}].probability`, 'probability must be finite and non-negative'));
                } else total += entry.probability;
            }
            if (policy.kind === 'search-root-distribution' && Math.abs(total - 1) > 1e-6) {
                errors.push(issue('POLICY_NOT_NORMALIZED', 'labels.teacherPolicy.actions', 'search-root-distribution probabilities must sum to 1'));
            }
            if (policy.kind === 'chosen-action' && policy.actions.length !== 1) {
                errors.push(issue('CHOSEN_ACTION_CARDINALITY', 'labels.teacherPolicy.actions', 'chosen-action must contain exactly one action'));
            }
        }
    }

    const value = labels.teacherValue;
    if (value !== null && value !== undefined &&
        (!isRecord(value) || typeof value.teacherId !== 'string' || !value.teacherId.trim() ||
        !SIDES.has(value.perspective) || !Number.isFinite(value.value) ||
        typeof value.scale !== 'string' || !value.scale.trim())) {
        errors.push(issue('TEACHER_VALUE_INVALID', 'labels.teacherValue', 'teacher value requires teacherId, perspective, finite value and scale'));
    }

    const outcome = labels.outcome;
    if (outcome !== null && outcome !== undefined &&
        (!isRecord(outcome) || outcome.gameComplete !== true ||
        !['red', 'blue', null].includes(outcome.winner) ||
        !['win', 'draw'].includes(outcome.result) ||
        !SIDES.has(outcome.perspective) ||
        !Number.isFinite(outcome.value) ||
        typeof outcome.termination !== 'string' || !outcome.termination.trim() ||
        (outcome.result === 'draw' && outcome.winner !== null) ||
        (outcome.result === 'win' && outcome.winner === null))) {
        errors.push(issue('OUTCOME_INVALID', 'labels.outcome', 'outcome must describe a confirmed complete game with consistent winner/result'));
    }

    if (!Array.isArray(labels.tactical ?? [])) {
        errors.push(issue('TACTICAL_LABELS_INVALID', 'labels.tactical', 'tactical labels must be an array'));
    } else {
        for (const [index, label] of (labels.tactical ?? []).entries()) {
            if (!isRecord(label) || typeof label.name !== 'string' || !label.name.trim() ||
                typeof label.value !== 'boolean' && label.value !== 'unknown' ||
                !SIDES.has(label.perspective) ||
                typeof label.verifier !== 'string' || !label.verifier.trim()) {
                errors.push(issue('TACTICAL_LABEL_INVALID', `labels.tactical[${index}]`, 'tactical label requires name, boolean/unknown value, perspective and verifier'));
            }
        }
    }
}

/**
 * Validate a Schema v1 sample without mutating or repairing it.
 * RuleEngine + TreeGrowAIAdapter are authoritative for the legal-action check.
 */
export function validateNeuralAISample(sample) {
    const errors = [];
    const requiredStrings = [
        'sampleId', 'gameId', 'rulesetId', 'mapGeneratorVersion',
        'featureVersion', 'splitGroupId'
    ];
    if (!isRecord(sample)) {
        return { valid: false, errors: [issue('SAMPLE_NOT_OBJECT', '$', 'sample must be an object')] };
    }

    if (sample.schemaVersion !== 1) errors.push(issue('SCHEMA_VERSION_UNSUPPORTED', 'schemaVersion', 'only Schema v1 is supported'));
    for (const field of requiredStrings) {
        if (typeof sample[field] !== 'string' || !sample[field].trim()) {
            errors.push(issue('REQUIRED_STRING_MISSING', field, `${field} must be a non-empty string`));
        }
    }
    if (!finiteInteger(sample.positionIndex)) errors.push(issue('POSITION_INDEX_INVALID', 'positionIndex', 'positionIndex must be a non-negative integer'));
    if (sample.rulesetId !== RULESET_ID) errors.push(issue('RULESET_UNSUPPORTED', 'rulesetId', `unsupported ruleset: expected ${RULESET_ID}`));
    if (sample.rulesVersion !== RULES_VERSION && sample.rulesVersion !== `classic-v${RULES_VERSION}`) {
        errors.push(issue('RULES_VERSION_UNSUPPORTED', 'rulesVersion', 'sample rules version does not match this runtime'));
    }
    if (!isRecord(sample.source) || !SOURCE_KINDS.has(sample.source.kind) ||
        typeof sample.source.sourceId !== 'string' || !sample.source.sourceId.trim()) {
        errors.push(issue('SOURCE_INVALID', 'source', 'source requires a supported kind and non-empty sourceId'));
    }

    const map = sample.map;
    if (!isRecord(map) || !finiteInteger(map.areaCount, 2) ||
        !Array.isArray(map.areaCenters) || map.areaCenters.length !== map.areaCount ||
        !isRecord(map.adjacency)) {
        errors.push(issue('MAP_SHAPE_INVALID', 'map', 'map requires areaCount, matching areaCenters and adjacency'));
    } else {
        const ids = Array.from({ length: map.areaCount }, (_, index) => String(index + 1));
        for (const [index, center] of map.areaCenters.entries()) {
            if (!Array.isArray(center) || center.length !== 2 || !center.every(Number.isFinite)) {
                errors.push(issue('AREA_CENTER_INVALID', `map.areaCenters[${index}]`, 'area center must contain two finite coordinates'));
            }
        }
        for (const id of ids) {
            const neighbors = map.adjacency[id];
            if (!Array.isArray(neighbors)) {
                errors.push(issue('ADJACENCY_ENTRY_MISSING', `map.adjacency.${id}`, 'every area must have an adjacency array'));
                continue;
            }
            const seen = new Set();
            for (const neighbor of neighbors) {
                if (!finiteInteger(neighbor, 1) || neighbor > map.areaCount || neighbor === Number(id) || seen.has(neighbor)) {
                    errors.push(issue('ADJACENCY_REFERENCE_INVALID', `map.adjacency.${id}`, 'neighbors must be unique, in-range area IDs, excluding self'));
                    continue;
                }
                seen.add(neighbor);
                if (!Array.isArray(map.adjacency[String(neighbor)]) ||
                    !map.adjacency[String(neighbor)].includes(Number(id))) {
                    errors.push(issue('ADJACENCY_NOT_SYMMETRIC', `map.adjacency.${id}`, `edge ${id}-${neighbor} is not symmetric`));
                }
            }
        }
        if (map.seed !== null && map.seed !== undefined && !finiteInteger(map.seed)) {
            errors.push(issue('MAP_SEED_INVALID', 'map.seed', 'map seed must be a non-negative integer or null'));
        }
    }

    const position = sample.position;
    if (!isRecord(position) || !SIDES.has(position.sideToMove) ||
        !finiteInteger(position.redBaseId, 1) || !finiteInteger(position.blueBaseId, 1) ||
        position.redBaseId === position.blueBaseId || !isRecord(position.gameState)) {
        errors.push(issue('POSITION_SHAPE_INVALID', 'position', 'position requires side, distinct positive base IDs and gameState'));
    } else if (isRecord(map) && finiteInteger(map.areaCount, 2)) {
        if (position.redBaseId > map.areaCount || position.blueBaseId > map.areaCount) {
            errors.push(issue('BASE_AREA_OUT_OF_RANGE', 'position', 'base IDs must refer to map areas'));
        }
        if (position.sideToMove !== position.gameState.currentTurn) {
            errors.push(issue('TURN_MISMATCH', 'position.sideToMove', 'sideToMove must equal gameState.currentTurn'));
        }
        try {
            const state = GameState.fromJSON(position.gameState);
            const alive = state.getAliveNodes();
            const areaOwnerCounts = new Map();
            const reportedDuplicateOwnerAreas = new Set();
            for (const node of alive) {
                if (node.areaId > map.areaCount) {
                    errors.push(issue('NODE_AREA_OUT_OF_RANGE', 'position.gameState.nodes', `node ${node.id} references an unknown area`));
                }
                const ownerCounts = areaOwnerCounts.get(node.areaId) || new Map();
                const ownerCount = (ownerCounts.get(node.owner) || 0) + 1;
                ownerCounts.set(node.owner, ownerCount);
                areaOwnerCounts.set(node.areaId, ownerCounts);
                if (ownerCount > 1 && !reportedDuplicateOwnerAreas.has(node.areaId)) {
                    reportedDuplicateOwnerAreas.add(node.areaId);
                    errors.push(issue(
                        'AREA_OWNER_OCCUPANCY_DUPLICATE',
                        'position.gameState.nodes',
                        `multiple live ${node.owner} nodes occupy area ${node.areaId}`
                    ));
                }
            }
            if (!alive.some(node => node.isRoot && node.owner === 'red' && node.areaId === position.redBaseId)) {
                errors.push(issue('RED_BASE_ROOT_MISSING', 'position.redBaseId', 'red base must be occupied by a live red root'));
            }
            if (!alive.some(node => node.isRoot && node.owner === 'blue' && node.areaId === position.blueBaseId)) {
                errors.push(issue('BLUE_BASE_ROOT_MISSING', 'position.blueBaseId', 'blue base must be occupied by a live blue root'));
            }
            if (isRecord(map) && isRecord(map.adjacency) && Array.isArray(map.areaCenters)) {
                const adapter = new TreeGrowAIAdapter({ adjacency: map.adjacency, areaCenters: map.areaCenters });
                const bases = { red: position.redBaseId, blue: position.blueBaseId };
                const actions = adapter.generateMoves(state, position.sideToMove, bases)
                    .map(move => ({ parentNodeId: move.parentNodeId, targetAreaId: move.targetAreaId }));
                if (!Array.isArray(sample.legalActions)) {
                    errors.push(issue('LEGAL_ACTIONS_INVALID', 'legalActions', 'legalActions must be an array'));
                } else {
                    const keys = sample.legalActions.map(action => `${action?.parentNodeId}:${action?.targetAreaId}`);
                    if (new Set(keys).size !== keys.length) errors.push(issue('LEGAL_ACTION_DUPLICATE', 'legalActions', 'legal actions must be unique'));
                    if (JSON.stringify(keys) !== JSON.stringify(actions.map(action => `${action.parentNodeId}:${action.targetAreaId}`))) {
                        errors.push(issue('LEGAL_ACTIONS_MISMATCH', 'legalActions', 'stored legal actions differ from authoritative Adapter output or order'));
                    }
                }
                validateLabels(sample.labels, new Set(actions.map(action => `${action.parentNodeId}:${action.targetAreaId}`)), errors);
            }
        } catch (error) {
            errors.push(issue('GAME_STATE_INVALID', 'position.gameState', error.message));
        }
    }

    return { valid: errors.length === 0, errors };
}

/**
 * Collect samples from any trusted producer. Invalid records are retained in
 * quarantine with their original index and deterministic error codes.
 */
export function collectNeuralAIDataset(samples, { batchId = 'manual-batch' } = {}) {
    if (!Array.isArray(samples)) throw new TypeError('samples must be an array');
    const accepted = [];
    const quarantined = [];
    const seenIds = new Set();

    samples.forEach((sample, index) => {
        const validation = validateNeuralAISample(sample);
        if (validation.valid && seenIds.has(sample.sampleId)) {
            validation.valid = false;
            validation.errors.push(issue('DUPLICATE_SAMPLE_ID', 'sampleId', 'sampleId is duplicated in this collection batch'));
        }
        if (validation.valid) {
            seenIds.add(sample.sampleId);
            accepted.push(structuredClone(sample));
        } else {
            quarantined.push({
                batchId,
                recordIndex: index,
                sampleId: typeof sample?.sampleId === 'string' ? sample.sampleId : null,
                errors: validation.errors
            });
        }
    });

    return {
        collectorVersion: DATASET_COLLECTOR_VERSION,
        batchId,
        accepted,
        quarantined,
        summary: {
            received: samples.length,
            accepted: accepted.length,
            quarantined: quarantined.length
        }
    };
}

export function createPositionSuiteDataset() {
    return import('./ai-position-fixtures.js').then(({ createNeuralAIPositionSamples }) =>
        collectNeuralAIDataset(createNeuralAIPositionSamples(), { batchId: 'position-suite-v1' })
    );
}
