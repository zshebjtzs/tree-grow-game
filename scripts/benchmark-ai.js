import { performance } from 'node:perf_hooks';
import { GameState } from '../js/game/GameState.js';
import { AIController } from '../js/ai/AIController.js';
import { DIFFICULTY_LEVELS } from '../js/ai/DifficultyProfiles.js';
import { createBenchmarkPositionFixtures } from './ai-position-fixtures.js';

const ITERATIONS = 40;
const WARMUP = 5;

function percentile(sorted, fraction) {
    return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
}

const fixtures = createBenchmarkPositionFixtures();
const results = [];

for (const fixture of fixtures) {
    for (const difficulty of DIFFICULTY_LEVELS) {
        const variants = ['hard', 'expert'].includes(difficulty)
            ? ['alpha-beta', 'pvs']
            : ['pvs'];
        const createAI = variant => {
            const ai = new AIController(difficulty, fixture.adjacency, fixture.areaCenters);
            if (variant === 'alpha-beta') {
                const search = ai.searchEngine.search.bind(ai.searchEngine);
                ai.searchEngine.search = options => search({
                    ...options,
                    principalVariationSearch: false
                });
            }
            return ai;
        };
        if (['hard', 'expert'].includes(difficulty)) {
            const baselineAI = createAI('alpha-beta');
            const optimizedAI = createAI('pvs');
            const baselineMove = baselineAI.getBestMove(fixture.snapshot, 'blue');
            const optimizedMove = optimizedAI.getBestMove(fixture.snapshot, 'blue');
            const sameMove = baselineMove?.parentNodeId === optimizedMove?.parentNodeId &&
                baselineMove?.targetAreaId === optimizedMove?.targetAreaId;
            const baselineStats = baselineAI.lastSearchStats;
            const optimizedStats = optimizedAI.lastSearchStats;
            if (!sameMove || baselineStats.value !== optimizedStats.value ||
                baselineStats.completedDepth !== optimizedStats.completedDepth) {
                throw new Error(
                    `PVS parity failed for ${fixture.name}/${difficulty}: ` +
                    `baseline=${JSON.stringify({ baselineMove, baselineStats })}, ` +
                    `optimized=${JSON.stringify({ optimizedMove, optimizedStats })}`
                );
            }
        }
        for (const variant of variants) {
        const ai = createAI(variant);
        const probe = GameState.fromJSON(fixture.snapshot);
        probe.currentTurn = 'blue';
        const legalMoveCount = ai._generateMoves(probe, 'blue', {
            red: fixture.snapshot.redBaseId,
            blue: fixture.snapshot.blueBaseId
        }).length;
        if (legalMoveCount === 0) {
            throw new Error(`Benchmark fixture ${fixture.name} has no legal blue moves for ${difficulty}`);
        }
        for (let index = 0; index < WARMUP; index++) {
            ai.getBestMove(fixture.snapshot, 'blue');
        }

        const samples = [];
        const preparationSamples = [];
        const searchStats = [];
        for (let index = 0; index < ITERATIONS; index++) {
            const start = performance.now();
            ai.getBestMove(fixture.snapshot, 'blue');
            const stats = ai.lastSearchStats;
            const provenTactic = Boolean(
                stats?.immediateWinningMove ||
                stats?.forcedWinInTwoMoves ||
                stats?.forcedMaterialGainInTwoMoves ||
                stats?.forcedTacticalSequenceInThreeMoves
            );
            if (!provenTactic && (stats?.completedDepth ?? 0) < 1) {
                throw new Error(
                    `Search quality regression for ${fixture.name}/${difficulty}: ` +
                    `no proven tactical result and completedDepth=${stats?.completedDepth ?? 0}`
                );
            }
            if (fixture.name === 'quiet' && (
                ai.lastSearchStats?.forcedWinInTwoMoves ||
                ai.lastSearchStats?.forcedMaterialGainInTwoMoves ||
                ai.lastSearchStats?.forcedTacticalSequenceInThreeMoves
            )) {
                throw new Error('Quiet fixture unexpectedly produced a forced tactical sequence');
            }
            const totalElapsedMs = performance.now() - start;
            samples.push(totalElapsedMs);
            if (ai.lastSearchStats) {
                searchStats.push(ai.lastSearchStats);
                preparationSamples.push(ai.lastSearchStats.preparationMs ??
                    Math.max(0, totalElapsedMs - ai.lastSearchStats.elapsedMs));
            }
        }
        samples.sort((a, b) => a - b);
        results.push({
            fixture: fixture.name,
            legalMoveCount,
            difficulty,
            searchVariant: variant,
            samples: samples.length,
            meanMs: Number((samples.reduce((sum, value) => sum + value, 0) / samples.length).toFixed(3)),
            p50Ms: Number(percentile(samples, 0.50).toFixed(3)),
            p95Ms: Number(percentile(samples, 0.95).toFixed(3)),
            maxMs: Number(samples.at(-1).toFixed(3)),
            meanPreparationMs: preparationSamples.length
                ? Number((preparationSamples.reduce((sum, value) => sum + value, 0) /
                    preparationSamples.length).toFixed(3))
                : 0,
            p95PreparationMs: preparationSamples.length
                ? Number(percentile([...preparationSamples].sort((a, b) => a - b), 0.95).toFixed(3))
                : 0,
            meanSearchMs: searchStats.length
                ? Number((searchStats.reduce((sum, item) => sum + item.elapsedMs, 0) /
                    searchStats.length).toFixed(3))
                : 0,
            meanNodes: searchStats.length
                ? Math.round(searchStats.reduce((sum, item) => sum + item.nodes, 0) / searchStats.length)
                : 0,
            maxNodes: searchStats.length ? Math.max(...searchStats.map(item => item.nodes)) : 0,
            meanTacticalSequenceNodes: searchStats.length
                ? Number((searchStats.reduce((sum, item) =>
                    sum + (item.tacticalSequenceNodes || 0), 0) / searchStats.length).toFixed(1))
                : 0,
            tacticalSequenceIncompleteCount: searchStats.filter(item =>
                item.tacticalSequenceComplete === false).length,
            forcedWinInTwoMovesCount: searchStats.filter(item =>
                item.forcedWinInTwoMoves === true).length,
            forcedMaterialGainInTwoMovesCount: searchStats.filter(item =>
                item.forcedMaterialGainInTwoMoves === true).length,
            forcedTacticalSequenceInThreeMovesCount: searchStats.filter(item =>
                item.forcedTacticalSequenceInThreeMoves === true).length,
            counterattackSequenceCount: searchStats.filter(item =>
                item.counterattackSequence === true).length,
            inducementValidatedCount: searchStats.filter(item =>
                item.inducementValidated === true).length,
            sacrificeValidatedCount: searchStats.filter(item =>
                item.sacrificeValidated === true).length,
            meanAspirationResearches: searchStats.length
                ? Number((searchStats.reduce((sum, item) => sum + (item.aspirationResearches || 0), 0) /
                    searchStats.length).toFixed(2))
                : 0,
            meanAspirationOneSidedResearches: searchStats.length
                ? Number((searchStats.reduce((sum, item) =>
                    sum + (item.aspirationOneSidedResearches || 0), 0) /
                    searchStats.length).toFixed(2))
                : 0,
            aspirationOneSidedResearchCount: searchStats.reduce((sum, item) =>
                sum + (item.aspirationOneSidedResearches || 0), 0),
            aspirationFailHighCount: searchStats.reduce((sum, item) =>
                sum + (item.aspirationFailHigh || 0), 0),
            aspirationFailLowCount: searchStats.reduce((sum, item) =>
                sum + (item.aspirationFailLow || 0), 0),
            completedDepthMin: searchStats.length
                ? Math.min(...searchStats.map(item => item.completedDepth))
                : 0,
            completedDepthMax: searchStats.length
                ? Math.max(...searchStats.map(item => item.completedDepth))
                : 0
        });
        }
    }
}

console.log(JSON.stringify({
    benchmark: 'tree-grow-ai-multi-position',
    difficulties: DIFFICULTY_LEVELS,
    node: process.version,
    platform: process.platform,
    architecture: process.arch,
    areas: fixtures[0].areaCenters.length,
    fixtures: fixtures.map(fixture => fixture.name),
    warmup: WARMUP,
    iterations: ITERATIONS,
    results
}, null, 2));
