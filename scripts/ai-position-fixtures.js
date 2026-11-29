import { GameState } from '../js/game/GameState.js';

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
        source: 'synthetic-benchmark',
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
        source: 'synthetic-benchmark',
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
    } else if (kind === 'combat') {
        game.currentTurn = 'red';
        const redRoot = game.addNode(null, 0, 0, 1, 'red');
        const redBranch = game.addNode(redRoot.id, 130, 0, 14, 'red');
        game.addNode(redBranch.id, 140, 0, 15, 'red');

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
            : ['combat-proximity', 'tactical-contact'],
        expectedFacts: kind === 'combat'
            ? {
                legalAttackExists: true,
                attackerSide: 'blue',
                attackTargetAreaId: 15,
                removesDefendingRoot: true
            }
            : {},
        source: 'synthetic-benchmark',
        snapshot: { ...game.toJSON(), redBaseId: 1, blueBaseId: 26 },
        adjacency: sparse.adjacency,
        areaCenters: sparse.areaCenters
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
