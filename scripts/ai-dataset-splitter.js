import { createHash } from 'node:crypto';
import { collectNeuralAIDataset } from './ai-dataset-collector.js';
import { DATASET_QUALITY_REPORT_VERSION } from './analyze-ai-dataset-quality.js';

export const DATASET_SPLITTER_VERSION = 'dataset-split-v2';
export const DATASET_MANIFEST_VERSION = 2;
const LEGACY_DATASET_SPLITTER_VERSION = 'dataset-split-v1';
const V2_ONLY_MANIFEST_FIELDS = [
    'datasetId', 'datasetVersionId', 'datasetContentSha256', 'createdAt',
    'versions', 'inputSummary', 'sourceFiles', 'analyzerVersion',
    'manifestIdentitySha256'
];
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

function getProvenanceGroupKeys(sample, { includeSourceArchive = true } = {}) {
    const keys = [
        `game:${sample.gameId}`,
        `split-group:${sample.splitGroupId}`
    ];
    if (sample.map.seed !== null && sample.map.seed !== undefined) {
        keys.push(`map:${sample.mapGeneratorVersion}:${sample.map.seed}`);
    }
    if (includeSourceArchive && isRecord(sample.source)) {
        // sourceId remains a generic traceability ID, not an archive identity.
        for (const field of ['archiveId', 'sourceArchiveId', 'archiveSha256', 'sourceArchiveSha256', 'rawSaveSha256']) {
            const value = sample.source[field];
            if (typeof value === 'string' && value.trim()) {
                keys.push(`source.${field}:${value.trim()}`);
            }
        }
    }
    return keys;
}

function deriveGroups(samples, options = {}) {
    const sets = createDisjointSet(samples.length);
    const firstByKey = new Map();
    samples.forEach((sample, index) => {
        const keys = getProvenanceGroupKeys(sample, options);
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

function inspectLeakage(splits, options = {}) {
    const locations = new Map();
    const errors = [];
    for (const splitName of SPLIT_NAMES) {
        for (const sample of splits[splitName] || []) {
            const keys = getProvenanceGroupKeys(sample, options);
            for (const key of keys) {
                if (locations.has(key) && locations.get(key) !== splitName) {
                    errors.push({ code: 'GROUP_LEAKAGE', key, splits: [locations.get(key), splitName] });
                } else locations.set(key, splitName);
            }
        }
    }
    return errors;
}

function uniqueSorted(values) {
    return [...new Set(values.filter(value => typeof value === 'string' && value.trim()))].sort();
}

function normalizeSourceFiles(sourceFiles) {
    if (!Array.isArray(sourceFiles)) throw new TypeError('sourceFiles must be an array');
    return sourceFiles.map(file => {
        if (!isRecord(file) || typeof file.fileName !== 'string' || !file.fileName.trim() ||
            !Number.isInteger(file.byteSize) || file.byteSize < 0 ||
            typeof file.encoding !== 'string' || !file.encoding.trim() ||
            typeof file.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(file.sha256)) {
            throw new TypeError('each source file requires fileName, byteSize, encoding and a SHA-256 digest');
        }
        return {
            fileName: file.fileName,
            byteSize: file.byteSize,
            encoding: file.encoding,
            sha256: file.sha256.toLowerCase()
        };
    }).sort((a, b) => a.fileName.localeCompare(b.fileName) || a.sha256.localeCompare(b.sha256));
}

function buildVersionMetadata(samples, collectorVersion) {
    return {
        datasetSchemaVersion: 1,
        collectorVersion,
        splitterVersion: DATASET_SPLITTER_VERSION,
        analyzerVersion: DATASET_QUALITY_REPORT_VERSION,
        rulesetIds: uniqueSorted(samples.map(sample => sample.rulesetId)),
        rulesVersions: uniqueSorted(samples.map(sample => String(sample.rulesVersion))),
        mapGeneratorVersions: uniqueSorted(samples.map(sample => sample.mapGeneratorVersion)),
        featureVersions: uniqueSorted(samples.map(sample => sample.featureVersion))
    };
}

function manifestIdentityPayload(manifest) {
    return {
        datasetId: manifest.datasetId,
        datasetVersionId: manifest.datasetVersionId,
        datasetContentSha256: manifest.datasetContentSha256,
        createdAt: manifest.createdAt,
        versions: manifest.versions,
        inputSummary: manifest.inputSummary,
        sourceFiles: manifest.sourceFiles,
        splitterVersion: manifest.splitterVersion,
        seed: manifest.seed,
        ratios: manifest.ratios,
        schemaVersion: manifest.schemaVersion,
        collectorVersion: manifest.collectorVersion,
        analyzerVersion: manifest.analyzerVersion,
        batchId: manifest.batchId,
        totalSamples: manifest.totalSamples,
        totalGroups: manifest.totalGroups,
        splits: manifest.splits,
        leakageCheck: manifest.leakageCheck,
        sampleSetSha256: manifest.sampleSetSha256
    };
}

function createDatasetVersionIdentity({ datasetId, seed, ratios, versions }) {
    return `tg-version-${sha256({
        manifestVersion: DATASET_MANIFEST_VERSION,
        datasetId,
        seed,
        ratios,
        versions
    }).slice(0, 24)}`;
}

function splitStats(samples, ratio) {
    return {
        sampleCount: samples.length,
        splitGroupCount: deriveGroups(samples).length,
        targetRatio: ratio,
        actualRatio: 0
    };
}

export function splitNeuralAIDataset(samples, {
    seed = 'treegrow-dataset-split-v2',
    ratios = DEFAULT_RATIOS,
    batchId = 'dataset-split',
    sourceFiles = []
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
    const sourceFileMetadata = normalizeSourceFiles(sourceFiles);
    const sampleSetSha256 = sha256([...collection.accepted].sort((a, b) => a.sampleId.localeCompare(b.sampleId)));
    const datasetId = `tg-dataset-${sampleSetSha256.slice(0, 24)}`;
    const versions = buildVersionMetadata(collection.accepted, collection.collectorVersion);
    const datasetVersionId = createDatasetVersionIdentity({
        datasetId,
        seed,
        ratios: normalizedRatios,
        versions
    });
    const manifest = {
        manifestVersion: DATASET_MANIFEST_VERSION,
        datasetId,
        datasetVersionId,
        datasetContentSha256: sampleSetSha256,
        createdAt: new Date().toISOString(),
        hashAlgorithm: DATASET_HASH_ALGORITHM,
        versions,
        inputSummary: {
            receivedSamples: collection.summary.received,
            acceptedSamples: collection.summary.accepted,
            rejectedSamples: 0,
            quarantinedSamples: collection.summary.quarantined
        },
        sourceFiles: sourceFileMetadata,
        splitterVersion: DATASET_SPLITTER_VERSION,
        seed,
        ratios: normalizedRatios,
        schemaVersion: 1,
        collectorVersion: collection.collectorVersion,
        analyzerVersion: DATASET_QUALITY_REPORT_VERSION,
        batchId,
        totalSamples: total,
        totalGroups: groups.length,
        splits: Object.fromEntries(SPLIT_NAMES.map(name => [name, {
            ...stats[name],
            sha256: sha256(splits[name])
        }])),
        leakageCheck: { passed: true, checkedKeys: ['gameId', 'splitGroupId', 'mapGeneratorVersion+map.seed', 'source.archiveId', 'source.sourceArchiveId', 'source.archiveSha256', 'source.sourceArchiveSha256', 'source.rawSaveSha256'] },
        sampleSetSha256
    };
    manifest.manifestIdentitySha256 = sha256(manifestIdentityPayload(manifest));
    return { splits, manifest };
}

export function verifyNeuralAIDatasetExport({ splits, manifest }) {
    const errors = [];
    if (!isRecord(splits) || !isRecord(manifest) || ![1, DATASET_MANIFEST_VERSION].includes(manifest.manifestVersion)) {
        return { valid: false, errors: [{ code: 'EXPORT_SHAPE_INVALID' }] };
    }
    if (manifest.manifestVersion === 1) {
        const v2Fields = V2_ONLY_MANIFEST_FIELDS.filter(field => Object.hasOwn(manifest, field));
        if (manifest.splitterVersion !== LEGACY_DATASET_SPLITTER_VERSION || v2Fields.length) {
            errors.push({
                code: 'MANIFEST_VERSION_DOWNGRADE_DETECTED',
                observedSplitterVersion: manifest.splitterVersion ?? null,
                v2Fields
            });
        }
    }
    for (const name of SPLIT_NAMES) {
        const samples = splits[name];
        if (!Array.isArray(samples)) {
            errors.push({ code: 'SPLIT_MISSING', split: name });
            continue;
        }
        const expected = manifest.splits?.[name];
        if (!expected || expected.sampleCount !== samples.length) errors.push({ code: 'SAMPLE_COUNT_MISMATCH', split: name });
        if (expected?.sha256 !== sha256([...samples].sort((a, b) => String(a?.sampleId ?? '').localeCompare(String(b?.sampleId ?? ''))))) {
            errors.push({ code: 'SPLIT_HASH_MISMATCH', split: name });
        }
        const actualSplitGroupCount = manifest.manifestVersion === DATASET_MANIFEST_VERSION
            ? deriveGroups(samples).length
            : new Set(samples.map(sample => sample.splitGroupId)).size;
        if (expected?.splitGroupCount !== actualSplitGroupCount) {
            errors.push({ code: 'GROUP_COUNT_MISMATCH', split: name });
        }
    }
    const allSamples = SPLIT_NAMES.flatMap(name => Array.isArray(splits[name]) ? splits[name] : []);
    if (allSamples.length !== manifest.totalSamples) errors.push({ code: 'TOTAL_SAMPLE_COUNT_MISMATCH' });
    if (deriveGroups(allSamples, { includeSourceArchive: manifest.manifestVersion === DATASET_MANIFEST_VERSION }).length !== manifest.totalGroups) errors.push({ code: 'TOTAL_GROUP_COUNT_MISMATCH' });
    const sampleIds = allSamples.map(sample => sample.sampleId);
    if (new Set(sampleIds).size !== sampleIds.length) errors.push({ code: 'DUPLICATE_SAMPLE_ID' });
    errors.push(...inspectLeakage(splits, { includeSourceArchive: manifest.manifestVersion === DATASET_MANIFEST_VERSION }));
    const expectedSetHash = sha256([...allSamples].sort((a, b) => a.sampleId.localeCompare(b.sampleId)));
    if (manifest.sampleSetSha256 !== expectedSetHash) errors.push({ code: 'SAMPLE_SET_HASH_MISMATCH' });
    if (manifest.manifestVersion === DATASET_MANIFEST_VERSION) {
        if (manifest.datasetContentSha256 !== expectedSetHash) {
            errors.push({ code: 'DATASET_CONTENT_HASH_MISMATCH' });
        }
        const expectedDatasetId = `tg-dataset-${expectedSetHash.slice(0, 24)}`;
        if (manifest.datasetId !== expectedDatasetId) errors.push({ code: 'DATASET_ID_MISMATCH' });
        const expectedVersionId = createDatasetVersionIdentity({
            datasetId: expectedDatasetId,
            seed: manifest.seed,
            ratios: manifest.ratios,
            versions: manifest.versions
        });
        if (manifest.datasetVersionId !== expectedVersionId) errors.push({ code: 'DATASET_VERSION_ID_MISMATCH' });
        if (!isRecord(manifest.inputSummary) ||
            !Number.isInteger(manifest.inputSummary.receivedSamples) ||
            manifest.inputSummary.receivedSamples < manifest.totalSamples ||
            manifest.inputSummary.acceptedSamples !== manifest.totalSamples ||
            manifest.inputSummary.quarantinedSamples !== 0 ||
            manifest.inputSummary.rejectedSamples !== 0) {
            errors.push({ code: 'INPUT_SUMMARY_INVALID' });
        }
        if (!isRecord(manifest.versions) ||
            manifest.versions.datasetSchemaVersion !== 1 ||
            manifest.versions.collectorVersion !== manifest.collectorVersion ||
            manifest.versions.splitterVersion !== manifest.splitterVersion ||
            manifest.versions.analyzerVersion !== manifest.analyzerVersion ||
            !Array.isArray(manifest.versions.rulesetIds) ||
            !Array.isArray(manifest.versions.rulesVersions) ||
            !Array.isArray(manifest.versions.mapGeneratorVersions) ||
            !Array.isArray(manifest.versions.featureVersions) ||
            manifest.schemaVersion !== 1 ||
            manifest.hashAlgorithm !== DATASET_HASH_ALGORITHM) {
            errors.push({ code: 'MANIFEST_VERSION_METADATA_INVALID' });
        }
        if (!Array.isArray(manifest.sourceFiles) || manifest.sourceFiles.some(file =>
            !isRecord(file) || typeof file.fileName !== 'string' || !file.fileName.trim() ||
            !Number.isInteger(file.byteSize) || file.byteSize < 0 ||
            typeof file.encoding !== 'string' || !file.encoding.trim() ||
            !/^[a-f0-9]{64}$/i.test(file.sha256 ?? '')
        )) {
            errors.push({ code: 'SOURCE_FILE_METADATA_INVALID' });
        }
        if (typeof manifest.createdAt !== 'string' || !Number.isFinite(Date.parse(manifest.createdAt))) {
            errors.push({ code: 'MANIFEST_CREATED_AT_INVALID' });
        }
        if (manifest.manifestIdentitySha256 !== sha256(manifestIdentityPayload(manifest))) {
            errors.push({ code: 'MANIFEST_IDENTITY_HASH_MISMATCH' });
        }
    }
    return { valid: errors.length === 0, errors };
}
