import { readFileSync, writeFileSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sha256, verifyNeuralAIDatasetExport } from './ai-dataset-splitter.js';

export const DATASET_SPLIT_AUDITOR_VERSION = 'dataset-split-audit-v1';
const SPLIT_NAMES = ['train', 'validation', 'test'];

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (!isRecord(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

function fingerprint(value) {
    return sha256(canonical(value));
}

function addIndex(index, key, location) {
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(location);
}

function crossSplitFindings(index, code, dimension) {
    const findings = [];
    for (const [key, locations] of index) {
        const splitNames = [...new Set(locations.map(item => item.split))].sort();
        if (splitNames.length < 2) continue;
        findings.push({
            code,
            dimension,
            fingerprint: key,
            splits: splitNames,
            samples: locations.map(({ split, sampleId }) => ({ split, sampleId }))
                .sort((a, b) => a.split.localeCompare(b.split) || String(a.sampleId).localeCompare(String(b.sampleId)))
        });
    }
    return findings;
}

function getGroupKeys(sample) {
    const keys = [];
    if (typeof sample.gameId === 'string' && sample.gameId) keys.push(['gameId', sample.gameId]);
    if (typeof sample.splitGroupId === 'string' && sample.splitGroupId) keys.push(['splitGroupId', sample.splitGroupId]);
    if (sample.map?.seed !== null && sample.map?.seed !== undefined) {
        keys.push(['mapGeneratorVersion+seed', `${sample.mapGeneratorVersion}:${sample.map.seed}`]);
    }
    const source = isRecord(sample.source) ? sample.source : {};
    // sourceId is intentionally excluded: Schema v1 defines it as a generic
    // traceability identifier, not necessarily an archive identity.
    for (const field of ['archiveId', 'sourceArchiveId', 'archiveSha256', 'sourceArchiveSha256', 'rawSaveSha256']]) {
        if (typeof source[field] === 'string' && source[field].trim()) {
            keys.push([`source.${field}`, source[field].trim()]);
        }
    }
    return keys;
}

function stateFingerprint(sample) {
    // Ignore labels, source metadata, sample/game IDs and object key order.
    // Same map + complete position snapshot is the same decision state.
    return fingerprint({
        map: sample.map,
        mapGeneratorVersion: sample.mapGeneratorVersion,
        rulesetId: sample.rulesetId,
        rulesVersion: sample.rulesVersion,
        position: sample.position
    });
}

function contentFingerprint(sample) {
    const { sampleId, gameId, positionIndex, splitGroupId, source, labels, ...content } = sample;
    return fingerprint(content);
}

export function auditNeuralAIDatasetExport({ splits, manifest }) {
    const errors = [];
    const warnings = [];
    if (!isRecord(splits) || !isRecord(manifest)) {
        return {
            auditVersion: DATASET_SPLIT_AUDITOR_VERSION,
            valid: false,
            manifestSha256: null,
            summary: { sampleCount: 0, splitCounts: {}, independentGroupCount: 0 },
            errors: [{ code: 'EXPORT_SHAPE_INVALID' }],
            warnings: []
        };
    }

    const manifestVerification = verifyNeuralAIDatasetExport({ splits, manifest });
    errors.push(...manifestVerification.errors.map(error => ({ ...error, category: 'manifest-integrity' })));

    const groupIndex = new Map();
    const stateIndex = new Map();
    const contentIndex = new Map();
    const sampleIdIndex = new Map();
    const splitCounts = {};
    const allSamples = [];
    const presentSplits = new Set();

    for (const splitName of SPLIT_NAMES) {
        const samples = splits[splitName];
        if (!Array.isArray(samples)) {
            splitCounts[splitName] = 0;
            continue;
        }
        presentSplits.add(splitName);
        splitCounts[splitName] = samples.length;
        samples.forEach((sample, recordIndex) => {
            const location = {
                split: splitName,
                sampleId: typeof sample?.sampleId === 'string' ? sample.sampleId : null,
                recordIndex
            };
            allSamples.push({ sample, location });
            if (!isRecord(sample)) {
                errors.push({ code: 'SAMPLE_NOT_OBJECT', category: 'sample-integrity', ...location });
                return;
            }
            if (typeof sample.sampleId === 'string' && sample.sampleId) {
                addIndex(sampleIdIndex, sample.sampleId, location);
            } else {
                errors.push({ code: 'SAMPLE_ID_MISSING', category: 'sample-integrity', ...location });
            }
            for (const [dimension, value] of getGroupKeys(sample)) {
                addIndex(groupIndex, `${dimension}:${value}`, location);
            }
            addIndex(stateIndex, stateFingerprint(sample), location);
            addIndex(contentIndex, contentFingerprint(sample), location);
        });
    }

    for (const [sampleId, locations] of sampleIdIndex) {
        if (locations.length > 1) {
            errors.push({
                code: 'DUPLICATE_SAMPLE_ID',
                category: 'sample-integrity',
                sampleId,
                locations: locations.map(({ split, recordIndex }) => ({ split, recordIndex }))
            });
        }
    }

    errors.push(...crossSplitFindings(groupIndex, 'GROUP_LEAKAGE', 'provenance-group')
        .map(error => ({ ...error, category: 'split-leakage' })));
    errors.push(...crossSplitFindings(stateIndex, 'POSITION_STATE_LEAKAGE', 'canonical-position-state')
        .map(error => ({ ...error, category: 'split-leakage' })));
    errors.push(...crossSplitFindings(contentIndex, 'SAMPLE_CONTENT_LEAKAGE', 'canonical-sample-content')
        .map(error => ({ ...error, category: 'split-leakage' })));

    const groupKeys = new Set();
    for (const { sample } of allSamples) {
        if (!isRecord(sample)) continue;
        for (const [dimension, value] of getGroupKeys(sample)) groupKeys.add(`${dimension}:${value}`);
    }
    const uniqueGameIds = new Set(allSamples.map(({ sample }) => sample?.gameId).filter(value => typeof value === 'string'));
    const uniqueStates = new Set(allSamples.filter(({ sample }) => isRecord(sample)).map(({ sample }) => stateFingerprint(sample)));

    if (manifest.leakageCheck?.passed !== true) {
        errors.push({ code: 'MANIFEST_LEAKAGE_CHECK_NOT_PASSED', category: 'manifest-integrity' });
    }
    if (manifest.hashAlgorithm !== 'sha256') {
        errors.push({ code: 'HASH_ALGORITHM_UNSUPPORTED', category: 'manifest-integrity', observed: manifest.hashAlgorithm ?? null });
    }
    if (SPLIT_NAMES.some(name => !presentSplits.has(name))) {
        errors.push({
            code: 'SPLIT_FILE_MISSING',
            category: 'manifest-integrity',
            missingSplits: SPLIT_NAMES.filter(name => !presentSplits.has(name))
        });
    }

    if (allSamples.length === 0) warnings.push({ code: 'EMPTY_EXPORT' });
    const sameSplitStateDuplicates = [...stateIndex.values()]
        .filter(locations => new Set(locations.map(item => item.split)).size === 1 && locations.length > 1).length;
    if (sameSplitStateDuplicates) {
        warnings.push({
            code: 'DUPLICATE_POSITION_STATES_WITHIN_SPLIT',
            count: sameSplitStateDuplicates,
            message: 'Repeated canonical states exist within a split; they do not constitute cross-split leakage but may overweight repeated positions.'
        });
    }

    return {
        auditVersion: DATASET_SPLIT_AUDITOR_VERSION,
        manifestVersion: manifest.manifestVersion ?? null,
        datasetContentSha256: manifest.datasetContentSha256 ?? manifest.sampleSetSha256 ?? null,
        valid: errors.length === 0,
        manifestSha256: fingerprint(manifest),
        summary: {
            sampleCount: allSamples.length,
            splitCounts,
            uniqueSampleIdCount: sampleIdIndex.size,
            independentGroupKeyCount: groupKeys.size,
            uniqueGameCount: uniqueGameIds.size,
            uniquePositionStateCount: uniqueStates.size,
            crossSplitLeakageCount: errors.filter(error => error.category === 'split-leakage').length
        },
        errors,
        warnings
    };
}

export function auditNeuralAIDatasetExportDirectory(inputDir, { outputPath = null } = {}) {
    const directory = resolve(inputDir);
    const splits = {};
    const fileErrors = [];
    for (const splitName of SPLIT_NAMES) {
        const path = resolve(directory, `${splitName}.json`);
        try {
            const payload = JSON.parse(readFileSync(path, 'utf8'));
            if (!isRecord(payload) || payload.schemaVersion !== 1 || payload.split !== splitName || !Array.isArray(payload.samples)) {
                fileErrors.push({ code: 'SPLIT_FILE_SHAPE_INVALID', split: splitName });
                continue;
            }
            splits[splitName] = payload.samples;
        } catch (error) {
            if (error.code !== 'ENOENT') {
                fileErrors.push({ code: 'SPLIT_FILE_UNREADABLE', split: splitName, message: error.message });
            }
        }
    }
    let manifest = {};
    try {
        manifest = JSON.parse(readFileSync(resolve(directory, 'manifest.json'), 'utf8'));
    } catch (error) {
        fileErrors.push({
            code: error.code === 'ENOENT' ? 'MANIFEST_FILE_MISSING' : 'MANIFEST_FILE_UNREADABLE',
            message: error.message
        });
    }
    const report = auditNeuralAIDatasetExport({ splits, manifest });
    report.errors.push(...fileErrors);
    report.valid = report.errors.length === 0;
    if (outputPath) {
        const target = resolve(outputPath);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    }
    return report;
}

function parseArgs(argv) {
    const options = { inputDir: null, output: null };
    for (let index = 0; index < argv.length; index++) {
        const arg = argv[index];
        if (arg === '--input-dir') options.inputDir = argv[++index] || null;
        else if (arg === '--output') options.output = argv[++index] || null;
        else if (arg === '--help' || arg === '-h') {
            console.log('Usage: node scripts/audit-ai-dataset-split.js --input-dir ./dataset-export [--output ./dataset-export/audit-report.json]');
            process.exit(0);
        } else throw new Error(`Unknown argument: ${arg}`);
    }
    if (!options.inputDir) throw new Error('One --input-dir is required.');
    return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    try {
        const options = parseArgs(process.argv.slice(2));
        const report = auditNeuralAIDatasetExportDirectory(options.inputDir, { outputPath: options.output });
        console.log(`[AI Dataset Split Audit] samples=${report.summary.sampleCount}, errors=${report.errors.length}, warnings=${report.warnings.length}`);
        if (report.errors.length) process.exitCode = 2;
    } catch (error) {
        console.error(`[AI Dataset Split Audit] ${error.message}`);
        process.exitCode = 1;
    }
}
