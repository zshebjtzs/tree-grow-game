import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

import { validateNeuralAISample } from './ai-dataset-collector.js';
import { readVerifiedSaveHistoryBatch } from './collect-ai-save-history.js';

export const DATASET_BATCH_ASSEMBLER_VERSION = 'save-history-batch-assembler-v1';

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function canonicalize(value) {
    if (Array.isArray(value)) return value.map(canonicalize);
    if (!isRecord(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
}

function sha256(value) {
    const input = typeof value === 'string' ? value : JSON.stringify(canonicalize(value));
    return createHash('sha256').update(input, 'utf8').digest('hex');
}

function serializeJson(value) {
    return JSON.stringify(value, null, 2) + '\n';
}

function countBy(values) {
    const counts = {};
    for (const value of values) {
        const key = value === null || value === undefined || value === '' ? 'unknown' : String(value);
        counts[key] = (counts[key] || 0) + 1;
    }
    return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

function sampleContentFingerprint(sample) {
    const { source, ...content } = sample;
    return sha256(content);
}

function getSampleSource(sample) {
    return {
        sourceId: sample.source?.sourceId ?? null,
        rawSaveSha256: sample.source?.rawSaveSha256 ?? null
    };
}

export function assembleNeuralAIDatasetBatches(batchRoot) {
    const root = resolve(batchRoot);
    if (!existsSync(root)) throw new Error('Batch root does not exist.');
    const directories = readdirSync(root, { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

    const validBatches = [];
    const invalidBatches = [];
    const ignoredDirectories = [];
    for (const entry of directories) {
        const directory = join(root, entry.name);
        const manifestPath = join(directory, 'batch-manifest.json');
        if (!existsSync(manifestPath)) {
            if (readdirSync(directory).length) {
                invalidBatches.push({ batchDirectory: entry.name, code: 'BATCH_MANIFEST_MISSING' });
            } else {
                ignoredDirectories.push(entry.name);
            }
            continue;
        }
        try {
            const batch = readVerifiedSaveHistoryBatch(directory);
            if (batch.manifest.batchId !== entry.name) {
                throw new Error('batch directory name does not match manifest batchId');
            }
            validBatches.push(batch);
        } catch (error) {
            invalidBatches.push({
                batchDirectory: entry.name,
                code: 'BATCH_VERIFICATION_FAILED',
                message: error.message
            });
        }
    }

    const samplesById = new Map();
    const duplicates = [];
    const invalidSamples = [];
    const conflicts = [];
    let receivedSampleCount = 0;

    for (const batch of validBatches) {
        for (const [recordIndex, sample] of batch.samples.entries()) {
            receivedSampleCount++;
            const validation = validateNeuralAISample(sample);
            if (!validation.valid) {
                invalidSamples.push({
                    batchId: batch.manifest.batchId,
                    recordIndex,
                    sampleId: typeof sample?.sampleId === 'string' ? sample.sampleId : null,
                    errors: validation.errors
                });
                continue;
            }
            const existing = samplesById.get(sample.sampleId);
            const fingerprint = sampleContentFingerprint(sample);
            if (!existing) {
                samplesById.set(sample.sampleId, {
                    sample,
                    fingerprint,
                    batchId: batch.manifest.batchId
                });
                continue;
            }
            if (existing.fingerprint === fingerprint) {
                duplicates.push({
                    sampleId: sample.sampleId,
                    keptBatchId: existing.batchId,
                    duplicateBatchId: batch.manifest.batchId,
                    source: getSampleSource(sample)
                });
            } else {
                conflicts.push({
                    code: 'SAMPLE_ID_CONTENT_CONFLICT',
                    sampleId: sample.sampleId,
                    firstBatchId: existing.batchId,
                    conflictingBatchId: batch.manifest.batchId,
                    firstContentSha256: existing.fingerprint,
                    conflictingContentSha256: fingerprint
                });
            }
        }
    }

    const samples = [...samplesById.values()]
        .map(entry => entry.sample)
        .sort((a, b) => a.sampleId.localeCompare(b.sampleId));
    const sampleSetSha256 = sha256(samples);
    const sourceBatches = validBatches.map(batch => ({
        batchId: batch.manifest.batchId,
        batchManifestSha256: sha256(batch.manifest),
        configuration: batch.manifest.configuration,
        sampleCount: batch.manifest.sampleCount,
        sampleSetSha256: batch.manifest.sampleSetSha256
    }));
    const valid = invalidBatches.length === 0 && invalidSamples.length === 0 && conflicts.length === 0 &&
        validBatches.length > 0;
    const report = {
        reportVersion: 'neural-ai-dataset-assembly-v1',
        valid,
        summary: {
            sourceBatchCount: validBatches.length,
            invalidBatchCount: invalidBatches.length,
            ignoredDirectoryCount: ignoredDirectories.length,
            receivedSampleCount,
            acceptedSampleCount: samples.length,
            duplicateSampleCount: duplicates.length,
            invalidSampleCount: invalidSamples.length,
            conflictCount: conflicts.length
        },
        sourceBatches,
        ignoredDirectories,
        invalidBatches,
        duplicates,
        invalidSamples,
        conflicts,
        distributions: {
            teacherPolicy: countBy(samples.map(sample => sample.labels?.teacherPolicy?.teacherId)),
            teacherValue: countBy(samples.map(sample => sample.labels?.teacherValue?.teacherId)),
            rulesetIds: countBy(samples.map(sample => sample.rulesetId)),
            rulesVersions: countBy(samples.map(sample => sample.rulesVersion)),
            mapGeneratorVersions: countBy(samples.map(sample => sample.mapGeneratorVersion)),
            featureVersions: countBy(samples.map(sample => sample.featureVersion))
        },
        sampleCount: samples.length,
        sampleSetSha256
    };

    if (!valid) return { samples, report, manifest: null };

    const identity = {
        assemblerVersion: DATASET_BATCH_ASSEMBLER_VERSION,
        sourceBatches: sourceBatches.map(batch => ({
            batchId: batch.batchId,
            batchManifestSha256: batch.batchManifestSha256
        })),
        sampleSetSha256
    };
    const identitySha256 = sha256(identity);
    const samplesFileSha256 = createHash('sha256')
        .update(serializeJson({ schemaVersion: 1, samples }), 'utf8')
        .digest('hex');
    const reportFileSha256 = createHash('sha256')
        .update(serializeJson(report), 'utf8')
        .digest('hex');
    const manifest = {
        assemblyManifestVersion: 1,
        assemblyId: `tg-assembled-dataset-${identitySha256.slice(0, 24)}`,
        createdAt: new Date().toISOString(),
        assemblerVersion: DATASET_BATCH_ASSEMBLER_VERSION,
        identity,
        identitySha256,
        sourceBatches,
        sampleCount: samples.length,
        sampleSetSha256,
        samplesFileSha256,
        reportFileSha256
    };
    return { samples, report, manifest };
}

function parseArgs(argv) {
    const options = { batchRoot: null, outputDir: null };
    for (let index = 0; index < argv.length; index++) {
        const arg = argv[index];
        if (arg === '--batch-root') options.batchRoot = argv[++index] || null;
        else if (arg === '--output-dir') options.outputDir = argv[++index] || null;
        else if (arg === '--help' || arg === '-h') {
            console.log('Usage: npm run assemble:ai-dataset-batches -- --batch-root ./dataset/batches --output-dir ./dataset/assembled/dataset-v1');
            process.exit(0);
        } else throw new Error(`Unknown argument: ${arg}`);
    }
    if (!options.batchRoot || !options.outputDir) {
        throw new Error('Both --batch-root and --output-dir are required.');
    }
    return options;
}

function writeJson(path, value) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, serializeJson(value), 'utf8');
}

async function main() {
    const options = parseArgs(process.argv.slice(2));
    const outputDir = resolve(options.outputDir);
    const batchRoot = resolve(options.batchRoot);
    if (outputDir === batchRoot || outputDir.startsWith(`${batchRoot}${sep}`)) {
        throw new Error('The assembly output directory must be outside the source batch root.');
    }
    if (existsSync(outputDir) && readdirSync(outputDir).length > 0) {
        throw new Error('refusing to overwrite an existing assembled dataset; choose a new output directory');
    }
    const result = assembleNeuralAIDatasetBatches(options.batchRoot);
    mkdirSync(outputDir, { recursive: true });
    writeJson(join(outputDir, 'assembly-report.json'), result.report);
    if (!result.report.valid) {
        console.error(`[AI Dataset Assembly] rejected: batches=${result.report.summary.sourceBatchCount}, conflicts=${result.report.summary.conflictCount}, invalidSamples=${result.report.summary.invalidSampleCount}, invalidBatches=${result.report.summary.invalidBatchCount}`);
        process.exitCode = 2;
        return;
    }
    writeJson(join(outputDir, 'samples.json'), { schemaVersion: 1, samples: result.samples });
    writeJson(join(outputDir, 'assembly-manifest.json'), result.manifest);
    console.log(`[AI Dataset Assembly] samples=${result.samples.length}, batches=${result.report.summary.sourceBatchCount}, duplicates=${result.report.summary.duplicateSampleCount}`);
    console.log(`[AI Dataset Assembly] output: ${outputDir}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    await main().catch(error => {
        console.error(`[AI Dataset Assembly] ${error.message}`);
        process.exitCode = 1;
    });
}
