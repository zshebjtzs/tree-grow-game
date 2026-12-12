import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

import { MapManager, MAP_GENERATOR_VERSION } from '../js/core/MapManager.js';
import { GameState } from '../js/game/GameState.js';
import { MatchTracker } from '../js/game/MatchTracker.js';
import { AIController } from '../js/ai/AIController.js';
import { DIFFICULTY_LEVELS } from '../js/ai/DifficultyProfiles.js';
import { RULESET_ID, RULES_VERSION } from '../js/game/RuleEngine.js';
import { assessHistoricalSaveCompatibility } from '../js/storage/HistoricalSaveCompatibility.js';
import { collectNeuralAIDataset, DATASET_COLLECTOR_VERSION } from './ai-dataset-collector.js';

const SAVE_MAGIC = Buffer.from([0x54, 0x47, 0x53, 0x56, 0x01, 0x0a]);
export const SAVE_HISTORY_IMPORTER_VERSION = 'save-history-import-v1';

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function canonicalize(value) {
    if (Array.isArray(value)) return value.map(canonicalize);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
}

function sha256(value) {
    const text = typeof value === 'string' ? value : JSON.stringify(canonicalize(value));
    return createHash('sha256').update(text, 'utf8').digest('hex');
}

function describeSaveArchive(path, bytes) {
    const isCompressedSave = bytes.subarray(0, SAVE_MAGIC.length).equals(SAVE_MAGIC);
    return {
        fileName: basename(path),
        rawSaveSha256: createHash('sha256').update(bytes).digest('hex'),
        rawSaveSizeBytes: bytes.length,
        rawSaveEncoding: isCompressedSave ? 'tgsv-gzip-v1' : 'plain-json-utf8'
    };
}

export function discoverSaveArchiveFiles(inputDir) {
    const directory = resolve(inputDir);
    if (!existsSync(directory)) throw new Error(`Input directory does not exist: ${basename(directory)}`);
    return readdirSync(directory, { withFileTypes: true })
        .filter(entry => entry.isFile() && /\.(sav|json|tgsv)$/i.test(entry.name))
        .map(entry => join(directory, entry.name))
        .sort((a, b) => {
            const left = basename(a);
            const right = basename(b);
            return left < right ? -1 : left > right ? 1 : 0;
        });
}

function readSaveWithMetadata(path) {
    const bytes = readFileSync(path);
    const isCompressedSave = bytes.subarray(0, SAVE_MAGIC.length).equals(SAVE_MAGIC);
    const sourceArchive = describeSaveArchive(path, bytes);
    try {
        const jsonBytes = isCompressedSave
            ? gunzipSync(bytes.subarray(SAVE_MAGIC.length))
            : bytes;
        return {
            rawData: JSON.parse(jsonBytes.toString('utf8')),
            sourceArchive
        };
    } catch (error) {
        error.sourceArchive = sourceArchive;
        throw error;
    }
}

function confirmedOutcome(validated) {
    const history = validated.history;
    if (history.historyIncomplete || !history.actions.length) return null;
    const finalSnapshot = history.actions.at(-1).after;
    const result = finalSnapshot?.lastMatchResult;
    const tracker = finalSnapshot?.matchTracker
        ? MatchTracker.fromJSON(finalSnapshot.matchTracker)
        : null;
    if (finalSnapshot?.gameState?.isGameOver !== true ||
        !result || result.schemaVersion !== 1 ||
        !['red', 'blue'].includes(result.winner) ||
        !tracker || !tracker.finished || !Number.isFinite(tracker.endedAt)) {
        return null;
    }
    const victory = [...tracker.events].reverse().find(event => event.type === 'VICTORY');
    if (!victory || victory.side !== result.winner ||
        !['enemy_base_reached', 'all_roots_destroyed'].includes(victory.reason)) {
        return null;
    }
    return {
        winner: result.winner,
        result: 'win',
        perspective: 'red',
        value: result.winner === 'red' ? 1 : -1,
        termination: victory.reason,
        gameComplete: true
    };
}

function createGameIdentity(rawData, history) {
    const identity = {
        mapSeeds: rawData.mapSeeds,
        generationSeed: rawData.generationSeed ?? null,
        mapGeneratorVersion: rawData.mapGeneratorVersion,
        redBaseId: rawData.redBaseId,
        blueBaseId: rawData.blueBaseId,
        initialSnapshot: history.initialSnapshot,
        actions: history.actions.map(record => ({
            side: record.side,
            action: record.action,
            before: record.before,
            after: record.after
        }))
    };
    return `save-history-${sha256(identity)}`;
}

/**
 * Convert one ReplaySaveValidator-approved history into Schema v1 samples.
 * Teacher inference labels historical states; it never advances or generates a game.
 */
export function buildSaveHistorySamples(rawData, validated, { difficulty = 'hard' } = {}) {
    if (!DIFFICULTY_LEVELS.includes(difficulty)) throw new TypeError(`Unknown teacher difficulty: ${difficulty}`);
    const { history, mapManager, mapAreas } = validated;
    if (!history || history.historyIncomplete || history.actions.length === 0) {
        throw new Error('A complete, non-empty match history is required; incomplete save histories are not eligible.');
    }
    if (history.rulesetVersion !== RULES_VERSION) {
        throw new Error(`History ruleset version ${history.rulesetVersion} does not match runtime version ${RULES_VERSION}.`);
    }
    if (!Number.isInteger(rawData.mapGeneratorVersion) ||
        rawData.mapGeneratorVersion !== MAP_GENERATOR_VERSION) {
        throw new Error('Save mapGeneratorVersion is missing or does not match the current verified generator.');
    }
    if (rawData.generationSeed != null &&
        (!Number.isInteger(rawData.generationSeed) || rawData.generationSeed < 0)) {
        throw new Error('Save generationSeed is invalid.');
    }

    const gameId = createGameIdentity(rawData, history);
    const mapGeneratorVersion = String(rawData.mapGeneratorVersion);
    const mapSeed = rawData.generationSeed ?? null;
    const mapFingerprint = sha256({
        mapGeneratorVersion,
        mapSeeds: rawData.mapSeeds,
        adjacency: mapManager.adjacency,
        centers: mapAreas.map(area => area.center)
    });
    const splitGroupId = mapSeed === null
        ? `map-topology-${mapFingerprint}`
        : `map-v${mapGeneratorVersion}-seed-${mapSeed}`;
    const areaCenters = mapAreas.map(area => [...area.center]);
    const adjacency = Object.fromEntries(Object.entries(mapManager.adjacency)
        .map(([id, neighbors]) => [id, [...neighbors]]));
    const bases = { red: rawData.redBaseId, blue: rawData.blueBaseId };
    const teacher = new AIController(difficulty, adjacency, areaCenters);
    const adapter = teacher.adapter;
    const teacherId = `treegrow-search-${difficulty}-classic-v${RULES_VERSION}`;
    const outcome = confirmedOutcome(validated);
    const samples = [];
    const skipped = [];

    for (const record of history.actions) {
        if (record.action.type !== 'growth') {
            skipped.push({ sequence: record.sequence, reason: 'non-growth-action' });
            continue;
        }
        const state = GameState.fromJSON(record.before.gameState);
        if (state.currentTurn !== record.side || state.isGameOver) {
            throw new Error(`History action ${record.sequence} does not describe a live position for its recorded side.`);
        }
        const legalActions = adapter.generateMoves(state, record.side, bases).map(move => ({
            parentNodeId: move.parentNodeId,
            targetAreaId: move.targetAreaId
        }));
        const sampleId = `${gameId}-${teacherId}-ply-${String(record.sequence).padStart(6, '0')}`;
        const sample = {
            schemaVersion: 1,
            sampleId,
            gameId,
            positionIndex: record.sequence,
            rulesetId: RULESET_ID,
            rulesVersion: `classic-v${RULES_VERSION}`,
            mapGeneratorVersion,
            featureVersion: 'raw-state-v1',
            source: {
                kind: 'save-history',
                sourceId: gameId,
                collectorVersion: DATASET_COLLECTOR_VERSION
            },
            map: {
                seed: mapSeed,
                areaCount: mapAreas.length,
                areaCenters,
                adjacency
            },
            position: {
                sideToMove: record.side,
                redBaseId: rawData.redBaseId,
                blueBaseId: rawData.blueBaseId,
                gameState: state.toJSON()
            },
            legalActions,
            labels: {
                teacherPolicy: null,
                teacherValue: null,
                outcome: outcome ? structuredClone(outcome) : null,
                tactical: []
            },
            splitGroupId
        };

        if (legalActions.length > 0) {
            const selected = teacher.getBestMove({ ...state.toJSON(), redBaseId: bases.red, blueBaseId: bases.blue }, record.side);
            const selectedKey = selected
                ? `${selected.parentNodeId}:${selected.targetAreaId}`
                : null;
            const legalKeys = new Set(legalActions.map(action => `${action.parentNodeId}:${action.targetAreaId}`));
            if (selectedKey && !legalKeys.has(selectedKey)) {
                throw new Error(`Teacher returned a non-legal action at history position ${record.sequence}.`);
            }
            if (selectedKey) {
                const stats = teacher.lastSearchStats || {};
                sample.labels.teacherPolicy = {
                    kind: 'chosen-action',
                    teacherId,
                    perspective: record.side,
                    actions: [{
                        action: {
                            parentNodeId: selected.parentNodeId,
                            targetAreaId: selected.targetAreaId
                        },
                        probability: 1.0
                    }],
                    searchConfig: {
                        difficulty,
                        configuredTargetMs: stats.configuredTargetMs ?? null,
                        completedDepth: stats.completedDepth ?? null,
                        nodes: stats.nodes ?? null,
                        elapsedMs: stats.totalMs ?? null,
                        preparationComplete: stats.preparationComplete ?? null,
                        tacticalDecisionComplete: stats.tacticalDecisionComplete ?? null,
                        decisionReason: stats.decisionReason ?? null,
                        tacticalSignals: {
                            immediateWinningMove: stats.immediateWinningMove ?? null,
                            structuralDefense: stats.structuralDefense ?? null,
                            structuralRiskDetected: stats.structuralRiskDetected ?? null,
                            forcedWinInTwoMoves: stats.forcedWinInTwoMoves ?? null,
                            forcedMaterialGainInTwoMoves: stats.forcedMaterialGainInTwoMoves ?? null,
                            forcedTacticalSequenceInThreeMoves: stats.forcedTacticalSequenceInThreeMoves ?? null,
                            counterattackSequence: stats.counterattackSequence ?? null,
                            inducementValidated: stats.inducementValidated ?? null,
                            sacrificeValidated: stats.sacrificeValidated ?? null
                        }
                    }
                };
            } else {
                skipped.push({ sequence: record.sequence, reason: 'teacher-returned-no-action' });
            }
        } else {
            skipped.push({ sequence: record.sequence, reason: 'no-legal-actions' });
        }
        samples.push(sample);
    }

    return {
        gameId,
        splitGroupId,
        samples,
        skipped,
        outcomeAttached: Boolean(outcome),
        historyActionCount: history.actions.length
    };
}

function parseArgs(argv) {
    const options = { inputs: [], inputDir: null, output: null, batchRoot: null, difficulty: 'hard' };
    for (let index = 0; index < argv.length; index++) {
        const arg = argv[index];
        if (arg === '--input') options.inputs.push(argv[++index] || '');
        else if (arg === '--input-dir') options.inputDir = argv[++index] || null;
        else if (arg === '--output') options.output = argv[++index] || null;
        else if (arg === '--batch-root') options.batchRoot = argv[++index] || null;
        else if (arg === '--difficulty') options.difficulty = argv[++index] || '';
        else if (arg === '--help' || arg === '-h') {
            console.log('Usage: npm run collect:ai-save-history -- (--input match.sav [--input another.sav] | --input-dir ./save-inbox) (--output ./samples.json | --batch-root ./dataset/batches) [--difficulty beginner|easy|medium|hard|expert|master]');
            process.exit(0);
        } else throw new Error(`Unknown argument: ${arg}`);
    }
    const hasExplicitInputs = options.inputs.length > 0;
    if (hasExplicitInputs === Boolean(options.inputDir) || options.inputs.some(path => !path)) {
        throw new Error('Provide exactly one input mode: repeated --input or --input-dir.');
    }
    if (Boolean(options.output) === Boolean(options.batchRoot)) {
        throw new Error('Provide exactly one output mode: --output or --batch-root.');
    }
    if (options.inputDir && !options.batchRoot) {
        throw new Error('--input-dir requires --batch-root; directory intake always creates immutable batches.');
    }
    if (!DIFFICULTY_LEVELS.includes(options.difficulty)) {
        throw new Error(`Unknown difficulty: ${options.difficulty}`);
    }
    return options;
}

export function summarizeSaveHistorySamples(samples) {
    const unique = values => new Set(values.filter(value => value !== null && value !== undefined));
    const policySamples = samples.filter(sample => sample.labels?.teacherPolicy);
    const depthDistribution = {};
    const tacticalCompletion = { true: 0, false: 0, unknown: 0 };
    for (const sample of policySamples) {
        const config = sample.labels.teacherPolicy.searchConfig || {};
        const depth = Number.isInteger(config.completedDepth) ? String(config.completedDepth) : 'unknown';
        depthDistribution[depth] = (depthDistribution[depth] || 0) + 1;
        const tactical = config.tacticalDecisionComplete;
        tacticalCompletion[tactical === true ? 'true' : tactical === false ? 'false' : 'unknown']++;
    }
    return {
        uniqueGameCount: unique(samples.map(sample => sample.gameId)).size,
        uniqueSplitGroupCount: unique(samples.map(sample => sample.splitGroupId)).size,
        uniqueMapSeedCount: unique(samples.map(sample => sample.map?.seed)).size,
        labelCoverage: {
            teacherPolicy: policySamples.length,
            teacherValue: samples.filter(sample => sample.labels?.teacherValue).length,
            outcome: samples.filter(sample => sample.labels?.outcome).length,
            tactical: samples.filter(sample => Array.isArray(sample.labels?.tactical) && sample.labels.tactical.length > 0).length
        },
        searchCompletion: { completedDepth: depthDistribution, tacticalDecisionComplete: tacticalCompletion }
    };
}

function serializeJson(value) {
    return JSON.stringify(value, null, 2) + '\n';
}

export function writeJsonFile(path, value) {
    const outputPath = resolve(path);
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, serializeJson(value), 'utf8');
    return outputPath;
}
function inspectArchiveFile(path) {
    try {
        const bytes = readFileSync(path);
        return { path, sourceArchive: describeSaveArchive(path, bytes) };
    } catch (error) {
        return { path, fileName: basename(path), error: error.code || error.message };
    }
}

function createBatchConfiguration(difficulty) {
    return {
        saveHistoryImporterVersion: SAVE_HISTORY_IMPORTER_VERSION,
        collectorVersion: DATASET_COLLECTOR_VERSION,
        teacherId: `treegrow-search-${difficulty}-classic-v${RULES_VERSION}`,
        difficulty,
        rulesetId: RULESET_ID,
        rulesVersion: `classic-v${RULES_VERSION}`,
        mapGeneratorVersion: String(MAP_GENERATOR_VERSION),
        featureVersion: 'raw-state-v1'
    };
}

export function readVerifiedSaveHistoryBatch(batchDirectory) {
    const directory = resolve(batchDirectory);
    const batchName = basename(directory);
    const manifestPath = join(directory, 'batch-manifest.json');
    const samplesPath = join(directory, 'samples.json');
    const reportPath = join(directory, 'report.json');
    let manifest;
    try {
        manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    } catch (error) {
        throw new Error(`Cannot read batch manifest ${batchName}: ${error.message}`);
    }
    if (manifest.batchManifestVersion !== 1 || !Array.isArray(manifest.sourceArchives) ||
        !isRecord(manifest.configuration) || !isRecord(manifest.identity) ||
        !isRecord(manifest.identity.configuration) ||
        typeof manifest.configurationSha256 !== 'string' ||
        typeof manifest.batchIdentitySha256 !== 'string' ||
        manifest.configurationSha256 !== sha256(manifest.configuration) ||
        sha256(manifest.identity.configuration) !== manifest.configurationSha256 ||
        sha256(manifest.identity) !== manifest.batchIdentitySha256 ||
        manifest.batchId !== `tg-save-batch-${manifest.batchIdentitySha256.slice(0, 24)}` ||
        manifest.batchId !== batchName) {
        throw new Error(`Batch manifest ${batchName} has an unsupported or incomplete identity.`);
    }
    const manifestHashes = manifest.sourceArchives.map(archive => archive?.rawSaveSha256);
    const identityHashes = manifest.identity.sourceArchiveHashes;
    if (!Array.isArray(identityHashes) ||
        JSON.stringify([...manifestHashes].sort()) !== JSON.stringify([...identityHashes].sort()) ||
        new Set(manifestHashes).size !== manifestHashes.length ||
        manifestHashes.some(hash => typeof hash !== 'string' || !/^[a-f0-9]{64}$/i.test(hash)) ||
        manifest.sourceArchives.some(archive =>
            !isRecord(archive) || typeof archive.fileName !== 'string' || !archive.fileName.trim() ||
            !Number.isInteger(archive.rawSaveSizeBytes) || archive.rawSaveSizeBytes < 0 ||
            typeof archive.rawSaveEncoding !== 'string' || !archive.rawSaveEncoding.trim()
        )) {
        throw new Error(`Batch manifest ${batchName} has inconsistent source archive metadata.`);
    }
    if (!existsSync(samplesPath) || !existsSync(reportPath) ||
        typeof manifest.samplesFileSha256 !== 'string' ||
        typeof manifest.reportFileSha256 !== 'string' ||
        createHash('sha256').update(readFileSync(samplesPath)).digest('hex') !== manifest.samplesFileSha256 ||
        createHash('sha256').update(readFileSync(reportPath)).digest('hex') !== manifest.reportFileSha256) {
        throw new Error(`Batch ${batchName} is incomplete or its exported files were modified.`);
    }
    let samplesPayload;
    let report;
    try {
        samplesPayload = JSON.parse(readFileSync(samplesPath, 'utf8'));
        report = JSON.parse(readFileSync(reportPath, 'utf8'));
    } catch (error) {
        throw new Error(`Batch ${batchName} contains unreadable exported JSON: ${error.message}`);
    }
    if (!isRecord(samplesPayload) || samplesPayload.schemaVersion !== 1 ||
        !Array.isArray(samplesPayload.samples) || !isRecord(report) ||
        samplesPayload.samples.length !== manifest.sampleCount ||
        sha256([...samplesPayload.samples].sort((a, b) => String(a?.sampleId ?? '').localeCompare(String(b?.sampleId ?? '')))) !== manifest.sampleSetSha256) {
        throw new Error(`Batch ${batchName} has inconsistent sample-set metadata.`);
    }
    return { manifest, samples: samplesPayload.samples, report };
}

export function findPreviouslyImportedSaveArchives(batchRoot, { difficulty = 'hard' } = {}) {
    const root = resolve(batchRoot);
    const imported = new Map();
    const currentConfigurationSha256 = sha256(createBatchConfiguration(difficulty));
    if (!existsSync(root)) return imported;
    const entries = readdirSync(root, { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const entry of entries) {
        const batchDirectory = join(root, entry.name);
        const manifestPath = join(batchDirectory, 'batch-manifest.json');
        if (!existsSync(manifestPath)) continue;
        const { manifest } = readVerifiedSaveHistoryBatch(batchDirectory);
        // Re-import is skipped only for the exact same importer/teacher/runtime configuration.
        if (manifest.configurationSha256 !== currentConfigurationSha256) continue;
        for (const archive of manifest.sourceArchives) {
            if (!imported.has(archive.rawSaveSha256)) imported.set(archive.rawSaveSha256, manifest.batchId);
        }
    }
    return imported;
}

export function createSaveHistoryBatchManifest({
    samples,
    report,
    difficulty,
    sourceArchives,
    preSkipped = []
}) {
    const archivesByHash = new Map();
    for (const archive of sourceArchives) {
        if (archive?.rawSaveSha256 && !archivesByHash.has(archive.rawSaveSha256)) {
            archivesByHash.set(archive.rawSaveSha256, {
                fileName: archive.fileName,
                rawSaveSha256: archive.rawSaveSha256,
                rawSaveSizeBytes: archive.rawSaveSizeBytes,
                rawSaveEncoding: archive.rawSaveEncoding
            });
        }
    }
    const normalizedArchives = [...archivesByHash.values()]
        .sort((a, b) => a.rawSaveSha256.localeCompare(b.rawSaveSha256));
    const configuration = createBatchConfiguration(difficulty);
    const configurationSha256 = sha256(configuration);
    const identity = {
        sourceArchiveHashes: normalizedArchives.map(archive => archive.rawSaveSha256),
        failedInputs: (report.failures || [])
            .filter(item => !item.sourceArchive?.rawSaveSha256)
            .map(item => ({ fileName: item.fileName, error: item.error }))
            .sort((a, b) => a.fileName.localeCompare(b.fileName) || a.error.localeCompare(b.error)),
        configuration
    };
    const identitySha256 = sha256(identity);
    const samplesFileSha256 = createHash('sha256')
        .update(serializeJson({ schemaVersion: 1, samples }), 'utf8')
        .digest('hex');
    const reportFileSha256 = createHash('sha256')
        .update(serializeJson(report), 'utf8')
        .digest('hex');
    const duplicateArchiveFiles = (report.duplicateArchiveCount || 0) +
        preSkipped.filter(item => item.reason === 'duplicate-archive-in-input').length;
    const alreadyImportedFiles = preSkipped.filter(item => item.reason === 'already-imported').length;
    return {
        batchManifestVersion: 1,
        batchId: `tg-save-batch-${identitySha256.slice(0, 24)}`,
        createdAt: new Date().toISOString(),
        batchIdentitySha256: identitySha256,
        configuration,
        configurationSha256,
        identity,
        samplesFileSha256,
        reportFileSha256,
        versions: configuration,
        sourceArchives: normalizedArchives,
        inputSummary: {
            receivedFiles: report.inputFileCount,
            processedFiles: report.processedFileCount ?? report.inputFileCount,
            importedFiles: report.importedFileCount,
            compatibilityRejectedFiles: report.compatibilityRejectedFileCount,
            failedFiles: report.failures.length,
            duplicateArchiveFiles,
            duplicateHistoryFiles: report.duplicateHistoryCount || 0,
            alreadyImportedFiles,
            acceptedSamples: report.acceptedSampleCount,
            quarantinedSamples: report.quarantined.length
        },
        sampleCount: samples.length,
        sampleSetSha256: sha256([...samples].sort((a, b) => a.sampleId.localeCompare(b.sampleId)))
    };
}

function prepareBatchInputs(inputPaths, batchRoot, { difficulty = 'hard' } = {}) {
    const previouslyImported = findPreviouslyImportedSaveArchives(batchRoot, { difficulty });
    const seenInCurrentInput = new Map();
    const processPaths = [];
    const sourceArchives = [];
    const preSkipped = [];
    for (const inputPath of inputPaths) {
        const inspected = inspectArchiveFile(inputPath);
        if (!inspected.sourceArchive) {
            processPaths.push(inputPath);
            continue;
        }
        const archive = inspected.sourceArchive;
        const existingBatchId = previouslyImported.get(archive.rawSaveSha256);
        if (existingBatchId) {
            preSkipped.push({
                fileName: archive.fileName,
                sourceArchive: archive,
                reason: 'already-imported',
                existingBatchId
            });
            continue;
        }
        const previousFileName = seenInCurrentInput.get(archive.rawSaveSha256);
        if (previousFileName) {
            preSkipped.push({
                fileName: archive.fileName,
                sourceArchive: archive,
                reason: 'duplicate-archive-in-input',
                duplicateOfFileName: previousFileName
            });
            continue;
        }
        seenInCurrentInput.set(archive.rawSaveSha256, archive.fileName);
        sourceArchives.push(archive);
        processPaths.push(inputPath);
    }
    return { processPaths, sourceArchives, preSkipped };
}

export function collectSaveHistoryFiles(inputPaths, { difficulty = 'hard' } = {}) {
    const samples = [];
    const files = [];
    const failures = [];
    const compatibilityRejected = [];
    const duplicateArchives = [];
    const duplicateHistories = [];
    const seenArchiveHashes = new Map();
    const seenGameIds = new Map();
    for (const inputPath of inputPaths) {
        const fileName = basename(inputPath);
        if (!existsSync(inputPath)) {
            failures.push({ fileName, sourceArchive: null, error: 'file-not-found' });
            continue;
        }
        let sourceArchive = null;
        try {
            const decoded = readSaveWithMetadata(inputPath);
            const rawData = decoded.rawData;
            sourceArchive = decoded.sourceArchive;
            const previousArchive = seenArchiveHashes.get(sourceArchive.rawSaveSha256);
            if (previousArchive) {
                duplicateArchives.push({
                    fileName,
                    sourceArchive,
                    duplicateOfFileName: previousArchive
                });
                continue;
            }
            seenArchiveHashes.set(sourceArchive.rawSaveSha256, fileName);

            const compatibility = assessHistoricalSaveCompatibility(rawData, {
                expectedMapGeneratorVersion: MAP_GENERATOR_VERSION,
                expectedRulesetVersion: RULES_VERSION,
                includeValidated: true
            });
            if (!compatibility.status.trainingEligible) {
                compatibilityRejected.push({
                    fileName,
                    sourceArchive,
                    status: compatibility.status,
                    source: compatibility.source,
                    history: compatibility.history,
                    reasons: compatibility.reasons
                });
                continue;
            }

            const validated = compatibility.validated;
            if (!validated) {
                throw new Error('Compatibility gate approved the save without returning its validated representation.');
            }
            const gameId = createGameIdentity(rawData, validated.history);
            const previousGame = seenGameIds.get(gameId);
            if (previousGame) {
                duplicateHistories.push({
                    fileName,
                    sourceArchive,
                    gameId,
                    duplicateOfFileName: previousGame
                });
                continue;
            }

            const result = buildSaveHistorySamples(rawData, validated, { difficulty });
            seenGameIds.set(gameId, fileName);
            const provenance = {
                rawSaveSha256: sourceArchive.rawSaveSha256,
                rawSaveSizeBytes: sourceArchive.rawSaveSizeBytes,
                rawSaveEncoding: sourceArchive.rawSaveEncoding
            };
            samples.push(...result.samples.map(sample => ({
                ...sample,
                source: { ...sample.source, ...provenance }
            })));
            files.push({
                fileName,
                sourceArchive,
                gameId: result.gameId,
                historyActionCount: result.historyActionCount,
                sampleCount: result.samples.length,
                skipped: result.skipped,
                outcomeAttached: result.outcomeAttached,
                compatibility: {
                    schemaVersion: compatibility.source.schemaVersion,
                    mapGeneratorVersion: compatibility.source.mapGeneratorVersion,
                    rulesetVersion: compatibility.source.rulesetVersion,
                    historyRulesetVersion: compatibility.history.rulesetVersion
                }
            });
        } catch (error) {
            sourceArchive = error.sourceArchive ?? sourceArchive;
            if (sourceArchive?.rawSaveSha256) {
                const previousArchive = seenArchiveHashes.get(sourceArchive.rawSaveSha256);
                if (previousArchive) {
                    duplicateArchives.push({
                        fileName,
                        sourceArchive,
                        duplicateOfFileName: previousArchive
                    });
                    continue;
                }
                seenArchiveHashes.set(sourceArchive.rawSaveSha256, fileName);
            }
            failures.push({
                fileName,
                sourceArchive,
                error: error.message
            });
        }
    }
    const collection = collectNeuralAIDataset(samples, { batchId: 'verified-save-history-import' });
    return {
        samples: collection.accepted,
        report: {
            collectorVersion: collection.collectorVersion,
            difficulty,
            inputFileCount: inputPaths.length,
            importedFileCount: files.length,
            compatibilityRejectedFileCount: compatibilityRejected.length,
            duplicateArchiveCount: duplicateArchives.length,
            duplicateHistoryCount: duplicateHistories.length,
            acceptedSampleCount: collection.accepted.length,
            quarantined: collection.quarantined,
            duplicateArchives,
            duplicateHistories,
            compatibilityRejected,
            failures,
            files,
            dataQuality: summarizeSaveHistorySamples(collection.accepted)
        }
    };
}

async function main() {
    const options = parseArgs(process.argv.slice(2));
    const inputPaths = options.inputDir
        ? discoverSaveArchiveFiles(options.inputDir)
        : options.inputs.map(path => resolve(path));
    if (!inputPaths.length) throw new Error('No supported save archives were found in the input selection.');

    if (options.batchRoot) {
        const batchRoot = resolve(options.batchRoot);
        if (options.inputDir) {
            const inputDirectory = resolve(options.inputDir);
            if (batchRoot === inputDirectory || batchRoot.startsWith(`${inputDirectory}${sep}`)) {
                throw new Error('The batch root must be outside the input directory; keep inbox files separate from generated batch JSON.');
            }
        }
        const prepared = prepareBatchInputs(inputPaths, batchRoot, { difficulty: options.difficulty });
        if (!prepared.processPaths.length) {
            console.log(`[AI Save History] no new archives; alreadyImported=${prepared.preSkipped.length}`);
            return;
        }
        const { samples, report } = collectSaveHistoryFiles(prepared.processPaths, { difficulty: options.difficulty });
        report.inputFileCount = inputPaths.length;
        report.processedFileCount = prepared.processPaths.length;
        report.preSkipped = prepared.preSkipped;
        report.alreadyImportedFileCount = prepared.preSkipped.filter(item => item.reason === 'already-imported').length;
        const batchManifest = createSaveHistoryBatchManifest({
            samples,
            report,
            difficulty: options.difficulty,
            sourceArchives: prepared.sourceArchives,
            preSkipped: prepared.preSkipped
        });
        const batchDirectory = join(batchRoot, batchManifest.batchId);
        if (existsSync(batchDirectory) && readdirSync(batchDirectory).length > 0) {
            throw new Error(`refusing to overwrite an existing immutable batch: ${batchManifest.batchId}`);
        }
        mkdirSync(batchDirectory, { recursive: true });
        const samplesPath = join(batchDirectory, 'samples.json');
        const reportPath = join(batchDirectory, 'report.json');
        const manifestPath = join(batchDirectory, 'batch-manifest.json');
        writeJsonFile(samplesPath, { schemaVersion: 1, samples });
        writeJsonFile(reportPath, report);
        writeJsonFile(manifestPath, batchManifest);
        console.log(`[AI Save History] batch=${batchManifest.batchId}, accepted=${samples.length}, importedFiles=${report.importedFileCount}/${report.inputFileCount}`);
        console.log(`[AI Save History] batch directory: ${batchDirectory}`);
        if (report.failures.length || report.compatibilityRejected.length || report.quarantined.length || !samples.length) process.exitCode = 2;
        return;
    }

    const { samples, report } = collectSaveHistoryFiles(inputPaths, { difficulty: options.difficulty });
    const outputPath = resolve(options.output);
    const reportPath = `${outputPath}.report.json`;
    writeJsonFile(outputPath, { schemaVersion: 1, samples });
    writeJsonFile(reportPath, report);
    console.log(`[AI Save History] accepted=${samples.length}, importedFiles=${report.importedFileCount}/${report.inputFileCount}`);
    console.log(`[AI Save History] samples: ${outputPath}`);
    console.log(`[AI Save History] report: ${reportPath}`);
    if (report.failures.length || report.compatibilityRejected.length || report.quarantined.length || !samples.length) process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    await main().catch(error => {
        console.error(`[AI Save History] ${error.message}`);
        process.exitCode = 1;
    });
}
