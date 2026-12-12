import { GameState } from '../js/game/GameState.js';
import { RuleEngine } from '../js/game/RuleEngine.js';
import { TreeGrowAIAdapter } from '../js/ai/TreeGrowAIAdapter.js';
import { MapManager, MAP_GENERATOR_VERSION } from '../js/core/MapManager.js';
import { createRandom } from '../js/core/SeededRandom.js';
import { RULESET_ID, RULES_VERSION } from '../js/game/RuleEngine.js';

const AREA_COUNT = 50;

function createSparseFixture() {
    const adjacency = {};
    const edges = Array.from({ length: AREA_COUNT + 1 }, () => new Set());
    const connect = (left, right) => {
        edges[left].add(right);
        edges[right].add(left);
    };

    for (let area = 1; area <= AREA_COUNT; area++) {
        connect(area, area === AREA_COUNT ? 1 : area + 1);
        connect(area, ((area + 12) % AREA_COUNT) + 1);
    }
    for (let area = 1; area <= AREA_COUNT; area++) {
        adjacency[area] = [...edges[area]];
    }

    const areaCenters = Array.from({ length: AREA_COUNT }, (_, index) => [index * 10, 0]);
    const game = new GameState();

    game.currentTurn = 'red';
    game.addNode(null, 0, 0, 1, 'red');
    const redBranch = game.addNode(1, 10, 0, 2, 'red');
    game.addNode(redBranch.id, 20, 0, 3, 'red');

    game.currentTurn = 'blue';
    game.addNode(null, 250, 0, 26, 'blue');
    const blueBranch = game.addNode(4, 260, 0, 27, 'blue');
    game.addNode(blueBranch.id, 270, 0, 28, 'blue');
    // Area 40 is connected to area 27 by the fixture's long-range chord.
    game.addNode(blueBranch.id, 390, 0, 40, 'blue');

    return {
        id: 'benchmark-sparse-v1',
        name: 'sparse',
        categories: ['opening', 'sparse-expansion'],
        rulesetId: RULESET_ID,
        rulesVersion: RULES_VERSION,
        mapGeneratorVersion: 'synthetic-graph-v1',
        source: { kind: 'synthetic', sourceId: 'position-suite/benchmark-sparse-v1' },
        splitGroupId: 'split-synthetic-chord-graph-v1',
        snapshot: { ...game.toJSON(), redBaseId: 1, blueBaseId: 26 },
        adjacency,
        areaCenters
    };
}

function createQuietFixture() {
    const adjacency = {};
    for (let area = 1; area <= AREA_COUNT; area++) adjacency[area] = [];
    const connect = (left, right) => {
        if (!adjacency[left].includes(right)) adjacency[left].push(right);
        if (!adjacency[right].includes(left)) adjacency[right].push(left);
    };

    for (let area = 1; area < AREA_COUNT; area++) connect(area, area + 1);
    connect(2, 4);
    connect(3, 5);
    connect(4, 6);
    connect(5, 9);
    connect(6, 10);
    connect(49, 47);
    connect(49, 48);
    connect(48, 46);
    connect(47, 45);
    connect(46, 42);
    connect(45, 43);

    const game = new GameState();
    game.currentTurn = 'red';
    const redRoot = game.addNode(null, 0, 0, 1, 'red');
    const redBranch = game.addNode(redRoot.id, 10, 0, 2, 'red');
    const redLeft = game.addNode(redBranch.id, 20, 0, 3, 'red');
    const redRight = game.addNode(redBranch.id, 30, 0, 4, 'red');
    game.addNode(redLeft.id, 40, 0, 5, 'red');
    game.addNode(redRight.id, 50, 0, 6, 'red');

    game.currentTurn = 'blue';
    const blueRoot = game.addNode(null, 490, 0, 50, 'blue');
    const blueBranch = game.addNode(blueRoot.id, 480, 0, 49, 'blue');
    const blueLeft = game.addNode(blueBranch.id, 470, 0, 48, 'blue');
    const blueRight = game.addNode(blueBranch.id, 460, 0, 47, 'blue');
    game.addNode(blueLeft.id, 450, 0, 46, 'blue');
    game.addNode(blueRight.id, 440, 0, 45, 'blue');

    return {
        id: 'benchmark-quiet-v1',
        name: 'quiet',
        categories: ['quiet-expansion', 'branching'],
        rulesetId: RULESET_ID,
        rulesVersion: RULES_VERSION,
        mapGeneratorVersion: 'synthetic-graph-v1',
        source: { kind: 'synthetic', sourceId: 'position-suite/benchmark-quiet-v1' },
        splitGroupId: 'split-synthetic-quiet-graph-v1',
        snapshot: { ...game.toJSON(), redBaseId: 1, blueBaseId: 50 },
        adjacency,
        areaCenters: Array.from({ length: AREA_COUNT }, (_, index) => [index * 10, 0])
    };
}

function createConnectedFixture(kind) {
    const sparse = createSparseFixture();
    const game = new GameState();

    if (kind === 'branching') {
        game.currentTurn = 'red';
        const redRoot = game.addNode(null, 0, 0, 1, 'red');
        const redBranch = game.addNode(redRoot.id, 10, 0, 2, 'red');
        game.addNode(redBranch.id, 20, 0, 3, 'red');
        game.addNode(redBranch.id, 150, 0, 15, 'red');

        game.currentTurn = 'blue';
        const blueRoot = game.addNode(null, 250, 0, 26, 'blue');
        const blueBranch = game.addNode(blueRoot.id, 260, 0, 27, 'blue');
        game.addNode(blueBranch.id, 270, 0, 28, 'blue');
        game.addNode(blueBranch.id, 390, 0, 40, 'blue');
    } else if (kind === 'combat' || kind === 'combat-safe') {
        game.currentTurn = 'red';
        const redRoot = game.addNode(null, 0, 0, 1, 'red');
        const redBranch = game.addNode(redRoot.id, 130, 0, 14, 'red');
        game.addNode(redBranch.id, 140, 0, 15, 'red');
        if (kind === 'combat-safe') {
            // The second child makes area 14 a branching ancestor. Combat on
            // area 15 removes that child but must preserve the branch and root.
            game.addNode(redBranch.id, 120, 0, 13, 'red');
        }

        game.currentTurn = 'blue';
        const blueRoot = game.addNode(null, 250, 0, 26, 'blue');
        const blueBranch = game.addNode(blueRoot.id, 260, 0, 27, 'blue');
        game.addNode(blueBranch.id, 270, 0, 28, 'blue');
    } else {
        throw new TypeError(`Unknown benchmark fixture: ${kind}`);
    }

    return {
        id: `benchmark-${kind}-v1`,
        name: kind,
        categories: kind === 'branching'
            ? ['branching', 'multi-route-expansion']
            : kind === 'combat'
                ? ['combat-proximity', 'root-cascade-positive']
                : ['combat-proximity', 'root-cascade-negative'],
        expectedFacts: kind === 'combat'
            ? {
                legalAttackExists: true,
                attackerSide: 'blue',
                attackTargetAreaId: 15,
                removesDefendingRoot: true
            }
            : kind === 'combat-safe'
                ? {
                    legalAttackExists: true,
                    attackerSide: 'blue',
                    attackTargetAreaId: 15,
                    removesDefendingRoot: false
                }
                : {},
        tacticalLabels: kind === 'combat'
            ? [{
                name: 'cascade-loss',
                value: true,
                perspective: 'blue',
                verifier: 'rule-engine-simulation',
                verificationDepth: 1
            }]
            : kind === 'combat-safe'
                ? [{
                    name: 'branch-protection',
                    value: true,
                    perspective: 'blue',
                    verifier: 'rule-engine-simulation',
                    verificationDepth: 1
                }]
                : [],
        splitGroupId: 'split-synthetic-chord-graph-v1',
        rulesetId: RULESET_ID,
        rulesVersion: RULES_VERSION,
        mapGeneratorVersion: 'synthetic-graph-v1',
        source: { kind: 'synthetic', sourceId: `position-suite/benchmark-${kind}-v1` },
        snapshot: { ...game.toJSON(), redBaseId: 1, blueBaseId: 26 },
        adjacency: sparse.adjacency,
        areaCenters: sparse.areaCenters
    };
}

function createGeneratedOpeningFixture(mapSeed) {
    const mapWidth = 1800;
    const mapHeight = 1200;
    const manager = new MapManager(mapWidth, mapHeight);
    manager.generateMap(AREA_COUNT, 6, createRandom(mapSeed));

    const areaCenters = manager.areas.map(area => [...area.center]);
    const adjacency = manager.adjacency;
    const redBaseId = 1;
    const blueBaseId = AREA_COUNT;
    const redBranchAreaId = (adjacency[redBaseId] || []).find(areaId =>
        areaId !== blueBaseId
    );
    if (!redBranchAreaId) {
        throw new Error('Generated map has no legal first branch for the red root');
    }

    const blueBranchAreaId = (adjacency[blueBaseId] || []).find(areaId =>
        areaId !== redBaseId && areaId !== redBranchAreaId
    );
    if (!blueBranchAreaId) {
        throw new Error('Generated map has no legal first branch for the blue root');
    }

    const game = new GameState();
    game.currentTurn = 'red';
    const redRoot = game.addNode(
        null, areaCenters[redBaseId - 1][0], areaCenters[redBaseId - 1][1],
        redBaseId, 'red'
    );
    game.addNode(
        redRoot.id,
        areaCenters[redBranchAreaId - 1][0],
        areaCenters[redBranchAreaId - 1][1],
        redBranchAreaId,
        'red'
    );

    game.currentTurn = 'blue';
    const blueRoot = game.addNode(
        null, areaCenters[blueBaseId - 1][0], areaCenters[blueBaseId - 1][1],
        blueBaseId, 'blue'
    );
    game.addNode(
        blueRoot.id,
        areaCenters[blueBranchAreaId - 1][0],
        areaCenters[blueBranchAreaId - 1][1],
        blueBranchAreaId,
        'blue'
    );

    return {
        id: `generated-voronoi-opening-seed-${mapSeed}-v1`,
        name: 'generated-opening',
        categories: ['opening', 'production-voronoi-map'],
        rulesetId: RULESET_ID,
        rulesVersion: RULES_VERSION,
        mapGeneratorVersion: String(MAP_GENERATOR_VERSION),
        source: {
            kind: 'synthetic',
            sourceId: `position-suite/generated-voronoi-seed-${mapSeed}`,
            mapSource: 'map-manager-seeded'
        },
        mapSeed,
        splitGroupId: `split-map-seed-${mapSeed}`,
        mapWidth,
        mapHeight,
        areaCount: AREA_COUNT,
        seeds: manager.seeds.map(seed => [...seed]),
        snapshot: {
            ...game.toJSON(),
            redBaseId,
            blueBaseId
        },
        adjacency: structuredClone(adjacency),
        areaCenters
    };
}


function createCycleMap() {
    const adjacency = {};
    for (let areaId = 1; areaId <= AREA_COUNT; areaId++) {
        const previous = areaId === 1 ? AREA_COUNT : areaId - 1;
        const next = areaId === AREA_COUNT ? 1 : areaId + 1;
        adjacency[areaId] = [previous, next];
    }
    return {
        adjacency,
        areaCenters: Array.from({ length: AREA_COUNT }, (_, index) => [index * 10, 0])
    };
}

function createGridMap() {
    const width = 10;
    const height = 5;
    const adjacency = {};
    const areaCenters = [];
    for (let row = 0; row < height; row++) {
        for (let column = 0; column < width; column++) {
            const areaId = row * width + column + 1;
            const neighbors = [];
            if (column > 0) neighbors.push(areaId - 1);
            if (column + 1 < width) neighbors.push(areaId + 1);
            if (row > 0) neighbors.push(areaId - width);
            if (row + 1 < height) neighbors.push(areaId + width);
            adjacency[areaId] = neighbors;
            areaCenters.push([column * 100, row * 100]);
        }
    }
    return { adjacency, areaCenters };
}

function createCuratedFixture({
    id,
    categories,
    adjacency,
    areaCenters,
    mapGeneratorVersion,
    splitGroupId,
    redBaseId,
    blueBaseId,
    redEdges = [],
    blueEdges = [],
    sideToMove = 'blue',
    expectedFacts = {},
    tacticalLabels = [],
    mapSeed = null,
    mapSource = mapGeneratorVersion
}) {
    const game = new GameState();
    const rules = new RuleEngine({ adjacency });
    const roots = {};

    for (const [owner, areaId] of [['red', redBaseId], ['blue', blueBaseId]]) {
        game.currentTurn = owner;
        const center = areaCenters[areaId - 1];
        roots[owner] = game.addNode(null, center[0], center[1], areaId, owner);
        if (!roots[owner]) throw new Error(`${id}: failed to create ${owner} root`);
    }

    const addEdges = (owner, edges) => {
        for (const [parentAreaId, targetAreaId] of edges) {
            game.currentTurn = owner;
            const parent = game.getAliveNodesByOwner(owner).find(node =>
                node.areaId === parentAreaId
            );
            if (!parent) {
                throw new Error(`${id}: missing ${owner} parent at area ${parentAreaId}`);
            }
            const validation = rules.canGrow(game, parent, targetAreaId, {
                ownBaseId: owner === 'red' ? redBaseId : blueBaseId,
                enemyBaseId: owner === 'red' ? blueBaseId : redBaseId
            });
            if (!validation.allowed) {
                throw new Error(
                    `${id}: illegal curated edge ${owner} ${parentAreaId}->${targetAreaId}: ${validation.reason}`
                );
            }
            const center = areaCenters[targetAreaId - 1];
            const child = game.addNode(parent.id, center[0], center[1], targetAreaId, owner);
            if (!child) throw new Error(`${id}: failed to add area ${targetAreaId}`);
        }
    };

    addEdges('red', redEdges);
    addEdges('blue', blueEdges);
    game.currentTurn = sideToMove;

    return {
        id,
        name: id.replace(/-v1$/, ''),
        categories,
        expectedFacts,
        tacticalLabels,
        rulesetId: RULESET_ID,
        rulesVersion: RULES_VERSION,
        mapGeneratorVersion,
        source: {
            kind: 'synthetic',
            sourceId: `position-suite/${id}`,
            mapSource
        },
        splitGroupId,
        mapSeed,
        areaCount: areaCenters.length,
        snapshot: {
            ...game.toJSON(),
            redBaseId,
            blueBaseId
        },
        adjacency: structuredClone(adjacency),
        areaCenters: areaCenters.map(center => [...center])
    };
}

function createCuratedSyntheticFixtures() {
    const sparse = createSparseFixture();
    const cycle = createCycleMap();
    const grid = createGridMap();
    const sparseOptions = {
        adjacency: sparse.adjacency,
        areaCenters: sparse.areaCenters,
        mapGeneratorVersion: 'synthetic-graph-v1',
        splitGroupId: 'split-synthetic-chord-graph-v1',
        redBaseId: 1,
        blueBaseId: 26
    };
    const cycleOptions = {
        ...cycle,
        mapGeneratorVersion: 'synthetic-cycle-v1',
        splitGroupId: 'split-synthetic-cycle-v1',
        redBaseId: 1,
        blueBaseId: 26
    };
    const gridOptions = {
        ...grid,
        mapGeneratorVersion: 'synthetic-grid-5x10-v1',
        splitGroupId: 'split-synthetic-grid-5x10-v1',
        redBaseId: 1,
        blueBaseId: 50
    };

    const chain = (start, end, step = 1) => {
        const edges = [];
        for (let area = start; area !== end; area += step) {
            edges.push([area, area + step]);
        }
        return edges;
    };

    const defenseBlueEdges = [[26, 39], [39, 2]];
    const endgameRedEdges = chain(1, 25, 1);
    const endgameBlueEdges = chain(26, 50, 1);
    const lowMobilityRedEdges = chain(1, 48, 1);

    return [
        createCuratedFixture({
            ...sparseOptions,
            id: 'synthetic-midgame-balanced-v1',
            categories: ['midgame', 'balanced-development', 'multi-frontier'],
            redEdges: [[1, 2], [2, 3], [3, 4], [4, 5], [2, 15], [15, 16]],
            blueEdges: [[26, 27], [27, 28], [28, 29], [29, 30], [27, 40], [40, 41]],
            sideToMove: 'red'
        }),
        createCuratedFixture({
            ...sparseOptions,
            id: 'synthetic-midgame-branching-v1',
            categories: ['midgame', 'branching', 'multi-route-expansion'],
            redEdges: [[1, 2], [2, 3], [2, 15], [3, 4], [15, 16], [16, 17], [4, 5]],
            blueEdges: [[26, 27], [27, 28], [27, 40], [28, 29], [29, 30], [40, 41], [41, 42]],
            sideToMove: 'blue'
        }),
        createCuratedFixture({
            ...sparseOptions,
            id: 'synthetic-frontier-contest-v1',
            categories: ['midgame', 'frontier-contest', 'route-race'],
            redEdges: chain(1, 10, 1),
            blueEdges: chain(26, 17, -1),
            sideToMove: 'red'
        }),
        createCuratedFixture({
            ...sparseOptions,
            id: 'synthetic-multi-branch-pressure-v1',
            categories: ['midgame', 'branching', 'pressure'],
            redEdges: [[1, 2], [2, 3], [2, 15], [3, 4], [4, 5], [15, 16], [16, 17], [17, 18]],
            blueEdges: [[26, 27], [27, 28], [27, 40], [28, 29], [29, 30], [40, 41], [41, 42], [42, 43]],
            sideToMove: 'blue'
        }),
        createCuratedFixture({
            ...sparseOptions,
            id: 'synthetic-mandatory-defense-v1',
            categories: ['defense', 'base-threat', 'root-cascade'],
            blueEdges: defenseBlueEdges,
            sideToMove: 'red',
            expectedFacts: {
                defensiveAttackExists: true,
                attackerSide: 'red',
                attackTargetAreaId: 2,
                removesAttackingRootTree: true,
                enemyImmediateBaseThreat: true
            },
            tacticalLabels: [{
                name: 'mandatory-defense',
                value: true,
                perspective: 'red',
                verifier: 'rule-engine-simulation',
                verificationDepth: 1
            }]
        }),
        createCuratedFixture({
            ...cycleOptions,
            id: 'synthetic-full-board-endgame-v1',
            categories: ['endgame', 'forced-win', 'single-legal-action'],
            redEdges: endgameRedEdges,
            blueEdges: endgameBlueEdges,
            sideToMove: 'red',
            expectedFacts: {
                legalActionCount: 1,
                immediateWinExists: true,
                winningTargetAreaId: 26
            },
            tacticalLabels: [{
                name: 'immediate-win',
                value: true,
                perspective: 'red',
                verifier: 'rule-engine-legal-action',
                verificationDepth: 1
            }]
        }),
        createCuratedFixture({
            ...gridOptions,
            id: 'synthetic-grid-complex-topology-v1',
            categories: ['complex-topology', 'midgame', 'branching'],
            redEdges: [[1, 2], [2, 3], [3, 4], [3, 13], [13, 14], [14, 15]],
            blueEdges: [[50, 49], [49, 48], [48, 47], [48, 38], [38, 37], [37, 36]],
            sideToMove: 'red'
        }),
        createCuratedFixture({
            ...cycleOptions,
            id: 'synthetic-low-mobility-endgame-v1',
            categories: ['endgame', 'low-mobility', 'forced-extension'],
            redEdges: lowMobilityRedEdges,
            sideToMove: 'red',
            expectedFacts: { legalActionCount: 1, onlyLegalTargetAreaId: 49 }
        })
    ];
}

function findShortestPath(adjacency, start, target) {
    const queue = [start];
    const previous = new Map([[start, null]]);
    for (let head = 0; head < queue.length; head++) {
        const current = queue[head];
        if (current === target) break;
        for (const neighbor of adjacency[current] || []) {
            if (previous.has(neighbor)) continue;
            previous.set(neighbor, current);
            queue.push(neighbor);
        }
    }
    if (!previous.has(target)) return null;
    const path = [];
    for (let cursor = target; cursor !== null; cursor = previous.get(cursor)) {
        path.push(cursor);
    }
    return path.reverse();
}

function findMapDiameterPath(adjacency) {
    let bestPath = null;
    for (let start = 1; start <= AREA_COUNT; start++) {
        for (let target = start + 1; target <= AREA_COUNT; target++) {
            const path = findShortestPath(adjacency, start, target);
            if (path && (!bestPath || path.length > bestPath.length)) bestPath = path;
        }
    }
    return bestPath;
}

function createGeneratedMidgameFixture(mapSeed) {
    const mapWidth = 1800;
    const mapHeight = 1200;
    const manager = new MapManager(mapWidth, mapHeight);
    manager.generateMap(AREA_COUNT, 6, createRandom(mapSeed));
    const areaCenters = manager.areas.map(area => [...area.center]);
    const adjacency = structuredClone(manager.adjacency);
    const path = findMapDiameterPath(adjacency);
    if (!path || path.length < 8) {
        throw new Error(`Generated map seed ${mapSeed} has insufficient graph diameter for a midgame fixture`);
    }

    const redBaseId = path[0];
    const blueBaseId = path[path.length - 1];
    const redEdges = [
        [path[0], path[1]],
        [path[1], path[2]],
        [path[2], path[3]]
    ];
    const last = path.length - 1;
    const blueEdges = [
        [path[last], path[last - 1]],
        [path[last - 1], path[last - 2]],
        [path[last - 2], path[last - 3]]
    ];

    const fixture = createCuratedFixture({
        id: `generated-voronoi-midgame-seed-${mapSeed}-v1`,
        categories: ['midgame', 'production-voronoi-map', 'frontier-development'],
        adjacency,
        areaCenters,
        mapGeneratorVersion: String(MAP_GENERATOR_VERSION),
        splitGroupId: `split-map-seed-${mapSeed}`,
        redBaseId,
        blueBaseId,
        redEdges,
        blueEdges,
        sideToMove: 'red',
        mapSeed,
        mapSource: 'map-manager-seeded'
    });
    return {
        ...fixture,
        mapWidth,
        mapHeight,
        seeds: manager.seeds.map(seed => [...seed])
    };
}

/**
 * Return deterministic synthetic positions used by the AI benchmark.
 *
 * These fixtures are intentionally synthetic graph fixtures, not maps
 * exported by the production Voronoi map generator.
 */
export function createBenchmarkPositionFixtures() {
    return [
        createSparseFixture(),
        createQuietFixture(),
        createConnectedFixture('branching'),
        createConnectedFixture('combat')
    ];
}

/**
 * Return the complete current neural-AI regression suite, including production
 * map samples that are intentionally excluded from the search microbenchmark.
 */
const GENERATED_OPENING_SEEDS = [20261129, 20261130, 20261131, 20261132];
const GENERATED_MIDGAME_SEEDS = [
    20261133, 20261134, 20261135, 20261136,
    20261137, 20261138, 20261139, 20261140
];

export function createNeuralAIPositionFixtures() {
    return [
        ...createBenchmarkPositionFixtures(),
        createConnectedFixture('combat-safe'),
        ...createCuratedSyntheticFixtures(),
        ...GENERATED_OPENING_SEEDS.map(createGeneratedOpeningFixture),
        ...GENERATED_MIDGAME_SEEDS.map(createGeneratedMidgameFixture)
    ];
}

export function createNeuralAIPositionSamples() {
    return createNeuralAIPositionFixtures().map(fixture => {
        const adapter = new TreeGrowAIAdapter({
            adjacency: fixture.adjacency,
            areaCenters: fixture.areaCenters
        });
        const moves = adapter.generateMoves(
            adapter.createState(fixture.snapshot),
            fixture.snapshot.currentTurn,
            { red: fixture.snapshot.redBaseId, blue: fixture.snapshot.blueBaseId }
        );
        const gameState = Object.fromEntries(Object.entries(fixture.snapshot).filter(([key]) =>
            !['redBaseId', 'blueBaseId'].includes(key)
        ));
        return {
            schemaVersion: 1,
            sampleId: `${fixture.id}-sample-v1`,
            gameId: `position-suite-game-${fixture.id}`,
            positionIndex: 0,
            rulesetId: fixture.rulesetId,
            rulesVersion: fixture.rulesVersion,
            mapGeneratorVersion: fixture.mapGeneratorVersion,
            featureVersion: 'raw-state-v1',
            source: {
                ...fixture.source,
                collectorVersion: 'position-suite-v1'
            },
            map: {
                seed: fixture.mapSeed ?? null,
                areaCount: fixture.areaCenters.length,
                areaCenters: fixture.areaCenters.map(center => [...center]),
                adjacency: structuredClone(fixture.adjacency)
            },
            position: {
                sideToMove: fixture.snapshot.currentTurn,
                redBaseId: fixture.snapshot.redBaseId,
                blueBaseId: fixture.snapshot.blueBaseId,
                gameState
            },
            legalActions: moves.map(move => ({
                parentNodeId: move.parentNodeId,
                targetAreaId: move.targetAreaId
            })),
            labels: {
                teacherPolicy: null,
                teacherValue: null,
                outcome: null,
                tactical: fixture.tacticalLabels || []
            },
            splitGroupId: fixture.splitGroupId || 'split-synthetic-chord-graph-v1'
        };
    });
}
