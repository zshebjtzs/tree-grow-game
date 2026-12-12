import { createHash } from 'node:crypto';
import { collectNeuralAIDataset } from './ai-dataset-collector.js';

export const DATASET_SPLITTER_VERSION = 'dataset-split-v1';
export const DATASET_HASH_ALGORITHM = 'sha256';
const SPLIT_NAMES = ['train', 'validation', 'test'];
const DEFAULT_RATIOS = { train: 0.8, validation: 0.1, test: 0.1 };

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function canonicalize(value) {
    if (Array.isArray(value)) return value.map(canonicalize);
    if (!isRecord(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
}

export function canonicalJSONStringify(value) {
    return JSON.stringify(canonicalize(value));
}

export function sha256(value) {
    const input = typeof value === 'string' ? value : canonicalJSONStringify(value);
    return createHash('sha256').update(input, 'utf8').digest('hex');
}

function sampleContentFingerprint(sample) {
    const { sampleId, gameId, positionIndex, splitGroupId, source, ...content } = sample;
    return sha256(content);
}

function normalizeRatios(ratios = DEFAULT_RATIOS) {
    if (!isRecord(ratios) || SPLIT_NAMES.some(name => !Number.isFinite(ratios[name]) || ratios[name] <= 0)) {
        throw new TypeError('ratios must define positive finite train, validation and test values');
    }
    const total = SPLIT_NAMES.reduce((sum, name) => sum + ratios[name], 0);
    if (Math.abs(total - 1) > 1e-9) throw new RangeError('split ratios must sum to 1');
    return Object.fromEntries(SPLIT_NAMES.map(name => [name, ratios[name]]));
}

function createDisjointSet(size) {
    const parent = Array.from({ length: size }, (_, index) => index);
    const rank = Array(size).fill(0);
    function find(value) {
        if (parent[value] !== value) parent[value] = find(parent[value]);
        return parent[value];
    }
    function union(a, b) {
        let rootA = find(a);
        let rootB = find(b);
        if (rootA === rootB) return;
        if (rank[rootA] < rank[rootB]) [rootA, rootB] = [rootB, rootA];
        parent[rootB] = rootA;
        if (rank[rootA] === rank[rootB]) rank[rootA]++;
    }
    return { find, union };
}

function deriveGroups(samples) {
    const sets = createDisjointSet(samples.length);
    const firstByKey = new Map();
    samples.forEach((sample, index) => {
        const keys = [`game:${sample.gameId}`, `split-group:${sample.splitGroupId}`];
        if (sample.map.seed !== null && sample.map.seed !== undefined) {
            keys.push(`map:${sample.mapGeneratorVersion}:${sample.map.seed}`);
        }
        for (const key of keys) {
            if (firstByKey.has(key)) sets.union(index, firstByKey.get(key));
            else firstByKey.set(key, index);
        }
    });
    const components = new Map();
    samples.forEach((sample, index) => {
        const root = sets.find(index);
        if (!components.has(root)) components.set(root, []);
        components.get(root).push(sample);
    });
    return [...components.values()].map(group => {
        const groupIds = [...new Set(group.map(sample => sample.splitGroupId))].sort();
        const gameIds = [...new Set(group.map(sample => sample.gameId))].sort();
        const mapKeys = [...new Set(group
            .filter(sample => sample.map.seed !== null && sample.map.seed !== undefined)
            .map(sample => `${sample.mapGeneratorVersion}:${sample.map.seed}`))].sort();
        return { key: sha256({ groupIds, gameIds, mapKeys }), samples: group };
    }).sort((a, b) => a.key.localeCompare(b.key));
}

function assignGroups(groups, ratios, seed, totalSamples) {
    if (groups.length < SPLIT_NAMES.length) {
        throw new RangeError(`at least ${SPLIT_NAMES.length} independent groups are required; received ${groups.length}`);
    }
    const ordered = [...groups].sort((a, b) =>
        b.samples.length - a.samples.length ||
        sha256(`${seed}:${a.key}`).localeCompare(sha256(`${seed}:${b.key}`))
    );
    const totals = Object.fromEntries(SPLIT_NAMES.map(name => [name, 0]));
    const assigned = Object.fromEntries(SPLIT_NAMES.map(name => [name, []]));
    for (const group of ordered) {
        const empty = SPLIT_NAMES.filter(name => assigned[name].length === 0);
        let target;
        if (empty.length) {
            target = empty.sort((a, b) => ratios[b] - ratios[a] || SPLIT_NAMES.indexOf(a) - SPLIT_NAMES.indexOf(b))[0];
        } else {
            target = [...SPLIT_NAMES].sort((a, b) => {
                const targetA = totalSamples * ratios[a];
                const targetB = totalSamples * ratios[b];
                const scoreA = (totals[a] + group.samples.length - targetA) ** 2 - (totals[a] - targetA) ** 2;
                const scoreB = (totals[b] + group.samples.length - targetB) ** 2 - (totals[b] - targetB) ** 2;
                return scoreA - scoreB || SPLIT_NAMES.indexOf(a) - SPLIT_NAMES.indexOf(b);
            })[0];
        }
        assigned[target].push(group);
        totals[target] += group.samples.length;
    }
    return Object.fromEntries(SPLIT_NAMES.map(name => [
        name,
        assigned[name].flatMap(group => group.samples).sort((a, b) => a.sampleId.localeCompare(b.sampleId))
    ]));
}

function inspectLeakage(splits) {
    const locations = new Map();
    const errors = [];
    for (const splitName of SPLIT_NAMES) {
        for (const sample of splits[splitName] || []) {
            const keys = [`game:${sample.gameId}`, `split-group:${sample.splitGroupId}`];
            if (sample.map.seed !== null && sample.map.seed !== undefined) {
                keys.push(`map:${sample.mapGeneratorVersion}:${sample.map.seed}`);
            }
            for (const key of keys) {
                if (locations.has(key) && locations.get(key) !== splitName) {
                    errors.push({ code: 'GROUP_LEAKAGE', key, splits: [locations.get(key), splitName] });
                } else locations.set(key, splitName);
            }
        }
    }
    return errors;
}

function splitStats(samples, ratio) {
    return {
        sampleCount: samples.length,
        splitGroupCount: new Set(samples.map(sample => sample.splitGroupId)).size,
        targetRatio: ratio,
        actualRatio: 0
    };
}

export function splitNeuralAIDataset(samples, {
    seed = 'treegrow-dataset-split-v1',
    ratios = DEFAULT_RATIOS,
    batchId = 'dataset-split'
} = {}) {
    if (typeof seed !== 'string' || !seed.trim()) throw new TypeError('seed must be a non-empty string');
    const normalizedRatios = normalizeRatios(ratios);
    const collection = collectNeuralAIDataset(samples, { batchId });
    if (collection.quarantined.length) {
        throw new Error(`cannot split invalid dataset: ${collection.quarantined.length} sample(s) failed Schema v1 validation`);
    }
    const fingerprints = new Set();
    for (const sample of collection.accepted) {
        const fingerprint = sampleContentFingerprint(sample);
        if (fingerprints.has(fingerprint)) throw new Error(`duplicate sample content detected: ${sample.sampleId}`);
        fingerprints.add(fingerprint);
    }
    const groups = deriveGroups(collection.accepted);
    const splits = assignGroups(groups, normalizedRatios, seed, collection.accepted.length);
    const leakage = inspectLeakage(splits);
    if (leakage.length) throw new Error(`split leakage detected: ${JSON.stringify(leakage)}`);

    const total = collection.accepted.length;
    const stats = Object.fromEntries(SPLIT_NAMES.map(name => {
        const value = splitStats(splits[name], normalizedRatios[name]);
        value.actualRatio = total ? value.sampleCount / total : 0;
        return [name, value];
    }));
    const manifest = {
        manifestVersion: 1,
        splitterVersion: DATASET_SPLITTER_VERSION,
        hashAlgorithm: DATASET_HASH_ALGORITHM,
        seed,
        ratios: normalizedRatios,
        schemaVersion: 1,
        collectorVersion: collection.collectorVersion,
        batchId,
        totalSamples: total,
        totalGroups: groups.length,
        splits: Object.fromEntries(SPLIT_NAMES.map(name => [name, {
            ...stats[name],
            sha256: sha256(splits[name])
        }])),
        leakageCheck: { passed: true, checkedKeys: ['gameId', 'splitGroupId', 'mapGeneratorVersion+map.seed'] },
        sampleSetSha256: sha256([...collection.accepted].sort((a, b) => a.sampleId.localeCompare(b.sampleId)))
    };
    return { splits, manifest };
}

export function verifyNeuralAIDatasetExport({ splits, manifest }) {
    const errors = [];
    if (!isRecord(splits) || !isRecord(manifest) || manifest.manifestVersion !== 1) {
        return { valid: false, errors: [{ code: 'EXPORT_SHAPE_INVALID' }] };
    }
    for (const name of SPLIT_NAMES) {
        const samples = splits[name];
        if (!Array.isArray(samples)) {
            errors.push({ code: 'SPLIT_MISSING', split: name });
            continue;
        }
        const expected = manifest.splits?.[name];
        if (!expected || expected.sampleCount !== samples.length) errors.push({ code: 'SAMPLE_COUNT_MISMATCH', split: name });
        if (expected?.sha256 !== sha256([...samples].sort((a, b) => String(a?.sampleId ?? '').localeCompare(String(b?.sampleId ?? ''))))) {\n            errors.push({ code: 'SPLIT_HASH_MISMATCH', split: name });\n        }
        if (expected?.splitGroupCount !== new Set(samples.map(sample => sample.splitGroupId)).size) {
            errors.push({ code: 'GROUP_COUNT_MISMATCH', split: name });
        }
    }
    const allSamples = SPLIT_NAMES.flatMap(name => Array.isArray(splits[name]) ? splits[name] : []);
    if (allSamples.length !== manifest.totalSamples) errors.push({ code: 'TOTAL_SAMPLE_COUNT_MISMATCH' });
    if (deriveGroups(allSamples).length !== manifest.totalGroups) errors.push({ code: 'TOTAL_GROUP_COUNT_MISMATCH' });
    const sampleIds = allSamples.map(sample => sample.sampleId);
    if (new Set(sampleIds).size !== sampleIds.length) errors.push({ code: 'DUPLICATE_SAMPLE_ID' });
    errors.push(...inspectLeakage(splits));
    const expectedSetHash = sha256([...allSamples].sort((a, b) => a.sampleId.localeCompare(b.sampleId)));
    if (manifest.sampleSetSha256 !== expectedSetHash) errors.push({ code: 'SAMPLE_SET_HASH_MISMATCH' });
    return { valid: errors.length === 0, errors };
}
