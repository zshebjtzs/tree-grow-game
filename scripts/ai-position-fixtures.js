import { GameState } from '../js/game/GameState.js';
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
const GENERATED_MAP_SEEDS = [20261129, 20261130, 20261131, 20261132];

export function createNeuralAIPositionFixtures() {
    return [
        ...createBenchmarkPositionFixtures(),
        createConnectedFixture('combat-safe'),
        ...GENERATED_MAP_SEEDS.map(createGeneratedOpeningFixture)
    ];
}
