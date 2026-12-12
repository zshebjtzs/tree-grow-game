import test from 'node:test';
import assert from 'node:assert/strict';

import { GameState } from '../js/game/GameState.js';
import { MapManager, MAP_GENERATOR_VERSION } from '../js/core/MapManager.js';
import { createRandom } from '../js/core/SeededRandom.js';
import { RuleEngine, RULESET_ID, RULES_VERSION } from '../js/game/RuleEngine.js';
import { TreeGrowAIAdapter } from '../js/ai/TreeGrowAIAdapter.js';
import {
    createBenchmarkPositionFixtures,
    createNeuralAIPositionFixtures,
    createNeuralAIPositionSamples
} from '../scripts/ai-position-fixtures.js';

function getBases(snapshot) {
    return {
        red: snapshot.redBaseId,
        blue: snapshot.blueBaseId
    };
}

function replayFixture(fixture) {
    const { snapshot, adjacency } = fixture;
    const game = new GameState();
    const rules = new RuleEngine({ adjacency });
    const bases = getBases(snapshot);

    for (const raw of snapshot.nodes) {
        assert.equal(raw.isDestroyed, false, `${fixture.id}: destroyed nodes are not supported by this replay fixture`);
        game.currentTurn = raw.owner;

        if (raw.isRoot) {
            assert.equal(raw.parentId, null, `${fixture.id}: root must not have a parent`);
            const created = game.addNode(null, raw.x, raw.y, raw.areaId, raw.owner);
            assert.ok(created, `${fixture.id}: failed to replay root node #${raw.id}`);
            assert.equal(created.id, raw.id);
            continue;
        }

        const parent = game.getNode(raw.parentId);
        assert.ok(parent, `${fixture.id}: parent #${raw.parentId} must be created before child #${raw.id}`);
        const enemy = raw.owner === 'red' ? 'blue' : 'red';
        const result = rules.canGrow(game, parent, raw.areaId, {
            ownBaseId: bases[raw.owner],
            enemyBaseId: bases[enemy]
        });
        assert.equal(
            result.allowed,
            true,
            `${fixture.id}: node #${raw.id} violates growth rules: ${result.reason}`
        );

        const created = game.addNode(parent.id, raw.x, raw.y, raw.areaId, raw.owner);
        assert.ok(created, `${fixture.id}: failed to replay node #${raw.id}`);
        assert.equal(created.id, raw.id);
    }

    game.currentTurn = snapshot.currentTurn;
    assert.deepEqual(
        game.toJSON(),
        Object.fromEntries(Object.entries(snapshot).filter(([key]) =>
            !['redBaseId', 'blueBaseId'].includes(key)
        )),
        `${fixture.id}: replayed state must exactly match the stored snapshot`
    );
    return game;
}

test('neural AI benchmark fixtures have stable unique identities and coverage labels', () => {
    const fixtures = createNeuralAIPositionFixtures();
    assert.equal(fixtures.length, 25);
    assert.equal(createBenchmarkPositionFixtures().length, 4);

    const ids = fixtures.map(fixture => fixture.id);
    assert.equal(new Set(ids).size, ids.length);

    for (const fixture of fixtures) {
        assert.match(fixture.id, /^[a-z0-9-]+-v1$/);
        assert.ok(Array.isArray(fixture.categories) && fixture.categories.length > 0);
        assert.equal(fixture.source.kind, 'synthetic');
        assert.equal(fixture.rulesetId, RULESET_ID);
        assert.equal(fixture.rulesVersion, RULES_VERSION);
        assert.equal(typeof fixture.mapGeneratorVersion, 'string');
        assert.ok(['red', 'blue'].includes(fixture.snapshot.currentTurn));
    }
});

test('all fixture maps have valid symmetric adjacency and finite area centers', () => {
    for (const fixture of createNeuralAIPositionFixtures()) {
        const { adjacency, areaCenters } = fixture;
        assert.equal(areaCenters.length, 50, `${fixture.id}: unexpected area count`);

        for (let areaId = 1; areaId <= areaCenters.length; areaId++) {
            const center = areaCenters[areaId - 1];
            assert.ok(Array.isArray(center) && center.length === 2);
            assert.ok(center.every(Number.isFinite), `${fixture.id}: invalid center for area ${areaId}`);

            const neighbors = adjacency[areaId];
            assert.ok(Array.isArray(neighbors), `${fixture.id}: missing adjacency for area ${areaId}`);
            assert.equal(new Set(neighbors).size, neighbors.length, `${fixture.id}: duplicate neighbors`);

            for (const neighbor of neighbors) {
                assert.ok(Number.isInteger(neighbor) && neighbor >= 1 && neighbor <= areaCenters.length);
                assert.ok(
                    adjacency[neighbor]?.includes(areaId),
                    `${fixture.id}: adjacency ${areaId}-${neighbor} is not symmetric`
                );
            }
        }
    }
});

test('every benchmark position can be reconstructed through the official growth rules', () => {
    for (const fixture of createNeuralAIPositionFixtures()) {
        const restored = GameState.fromJSON(fixture.snapshot);
        assert.deepEqual(restored.toJSON(), replayFixture(fixture).toJSON(), fixture.id);
    }
});

test('every fixture exposes a deterministic non-empty legal action set from the AI adapter', () => {
    for (const fixture of createNeuralAIPositionFixtures()) {
        const adapter = new TreeGrowAIAdapter({
            adjacency: fixture.adjacency,
            areaCenters: fixture.areaCenters
        });
        const state = adapter.createState(fixture.snapshot);
        const bases = getBases(fixture.snapshot);
        const first = adapter.generateMoves(state, state.currentTurn, bases);
        const second = adapter.generateMoves(state, state.currentTurn, bases);
        const keys = moves => moves.map(move => adapter.getMoveKey(move)).sort();

        assert.ok(first.length > 0, `${fixture.id}: expected at least one legal action`);
        assert.deepEqual(keys(first), keys(second), `${fixture.id}: legal action order/set must be deterministic`);

        const rules = new RuleEngine({ adjacency: fixture.adjacency });
        const context = rules.createGrowthContext(state, state.currentTurn);
        for (const move of first) {
            const parent = state.getNode(move.parentNodeId);
            const enemy = state.currentTurn === 'red' ? 'blue' : 'red';
            const result = rules.canGrow(state, parent, move.targetAreaId, {
                ownBaseId: bases[state.currentTurn],
                enemyBaseId: bases[enemy],
                context
            });
            assert.equal(result.allowed, true, `${fixture.id}: adapter emitted an illegal action`);
        }
    }
});

test('sparse fixture uses a connected long-range chord for its second blue branch', () => {
    const sparse = createNeuralAIPositionFixtures().find(fixture => fixture.id === 'benchmark-sparse-v1');
    assert.ok(sparse);
    assert.ok(sparse.adjacency[27].includes(40));
    assert.equal(sparse.snapshot.nodes.find(node => node.id === 7)?.areaId, 40);
});

test('combat fixture proves a legal attack that removes the defending root tree', () => {
    const fixture = createNeuralAIPositionFixtures().find(item =>
        item.id === 'benchmark-combat-v1'
    );
    assert.ok(fixture);
    assert.deepEqual(fixture.expectedFacts, {
        legalAttackExists: true,
        attackerSide: 'blue',
        attackTargetAreaId: 15,
        removesDefendingRoot: true
    });

    const adapter = new TreeGrowAIAdapter({
        adjacency: fixture.adjacency,
        areaCenters: fixture.areaCenters
    });
    const state = adapter.createState(fixture.snapshot);
    const bases = getBases(fixture.snapshot);
    const attack = adapter.generateMoves(state, 'blue', bases).find(move =>
        move.targetAreaId === fixture.expectedFacts.attackTargetAreaId
    );

    assert.ok(attack, 'expected the blue side to have a legal attack on area 15');
    assert.equal(attack.attacks, true);

    const next = adapter.simulateMove(state, attack, 'blue', bases, {
        alreadyValidated: true
    });
    assert.ok(next);
    assert.equal(next.isGameOver, true);
    assert.equal(next.getPlayerRootNodes('red').length, 0);
    assert.equal(next.getNode(fixture.snapshot.redBaseId), undefined);
});

test('mandatory-defense fixture contains a verified immediate base threat and counterattack', () => {
    const fixture = createNeuralAIPositionFixtures().find(item =>
        item.id === 'synthetic-mandatory-defense-v1'
    );
    assert.ok(fixture);
    const adapter = new TreeGrowAIAdapter({
        adjacency: fixture.adjacency,
        areaCenters: fixture.areaCenters
    });
    const state = adapter.createState(fixture.snapshot);
    const bases = getBases(fixture.snapshot);

    const redDefense = adapter.generateMoves(state, 'red', bases).find(move =>
        move.targetAreaId === fixture.expectedFacts.attackTargetAreaId
    );
    assert.ok(redDefense, 'red must be able to attack the invading chain at area 2');
    assert.equal(redDefense.attacks, true);
    const afterDefense = adapter.simulateMove(state, redDefense, 'red', bases, {
        alreadyValidated: true
    });
    assert.ok(afterDefense);
    assert.equal(afterDefense.getPlayerRootNodes('blue').length, 0);
    assert.equal(afterDefense.getPlayerRootNodes('red').length, 1);

    const blueThreatState = state.clone();
    blueThreatState.currentTurn = 'blue';
    const blueWinningMove = adapter.generateMoves(blueThreatState, 'blue', bases).find(move =>
        move.targetAreaId === fixture.snapshot.redBaseId
    );
    assert.ok(blueWinningMove, 'blue must have an immediate legal attack on the red base');
    assert.equal(blueWinningMove.attacks, true);

    const redMoves = adapter.generateMoves(state, 'red', bases);
    assert.ok(redMoves.length > 1, 'the position should contain tempting non-defensive alternatives');
    for (const move of redMoves) {
        const next = adapter.simulateMove(state, move, 'red', bases, {
            alreadyValidated: true
        });
        assert.ok(next);
        if (move.targetAreaId === fixture.expectedFacts.attackTargetAreaId) {
            assert.equal(next.isGameOver, true);
            assert.equal(next.getPlayerRootNodes('blue').length, 0);
            continue;
        }
        assert.equal(next.isGameOver, false);
        const retainedThreat = adapter.generateMoves(next, 'blue', bases).some(candidate =>
            candidate.targetAreaId === fixture.snapshot.redBaseId
        );
        assert.equal(
            retainedThreat,
            true,
            `non-defensive move to area ${move.targetAreaId} must leave blue's immediate base threat intact`
        );
    }
});

test('full-board endgame has exactly one legal immediate winning action', () => {
    const fixture = createNeuralAIPositionFixtures().find(item =>
        item.id === 'synthetic-full-board-endgame-v1'
    );
    assert.ok(fixture);
    const adapter = new TreeGrowAIAdapter({
        adjacency: fixture.adjacency,
        areaCenters: fixture.areaCenters
    });
    const state = adapter.createState(fixture.snapshot);
    const bases = getBases(fixture.snapshot);
    const moves = adapter.generateMoves(state, 'red', bases);

    assert.equal(moves.length, 1);
    assert.equal(moves[0].targetAreaId, fixture.expectedFacts.winningTargetAreaId);
    const next = adapter.simulateMove(state, moves[0], 'red', bases, {
        alreadyValidated: true
    });
    assert.ok(next?.isGameOver);
});

test('low-mobility endgame has exactly one legal forced extension', () => {
    const fixture = createNeuralAIPositionFixtures().find(item =>
        item.id === 'synthetic-low-mobility-endgame-v1'
    );
    assert.ok(fixture);
    const adapter = new TreeGrowAIAdapter({
        adjacency: fixture.adjacency,
        areaCenters: fixture.areaCenters
    });
    const state = adapter.createState(fixture.snapshot);
    const moves = adapter.generateMoves(state, 'red', getBases(fixture.snapshot));

    assert.equal(moves.length, 1);
    assert.equal(moves[0].targetAreaId, fixture.expectedFacts.onlyLegalTargetAreaId);
});

test('combat-safe fixture distinguishes branch loss from root-tree loss', () => {
    const fixture = createNeuralAIPositionFixtures().find(item =>
        item.id === 'benchmark-combat-safe-v1'
    );
    assert.ok(fixture);
    assert.deepEqual(fixture.expectedFacts, {
        legalAttackExists: true,
        attackerSide: 'blue',
        attackTargetAreaId: 15,
        removesDefendingRoot: false
    });

    const adapter = new TreeGrowAIAdapter({
        adjacency: fixture.adjacency,
        areaCenters: fixture.areaCenters
    });
    const state = adapter.createState(fixture.snapshot);
    const bases = getBases(fixture.snapshot);
    const attack = adapter.generateMoves(state, 'blue', bases).find(move =>
        move.targetAreaId === fixture.expectedFacts.attackTargetAreaId
    );

    assert.ok(attack, 'expected the blue side to have a legal attack on area 15');
    assert.equal(attack.attacks, true);

    const next = adapter.simulateMove(state, attack, 'blue', bases, {
        alreadyValidated: true
    });
    assert.ok(next);
    assert.equal(next.getPlayerRootNodes('red').length, 1);
    assert.ok(next.getNode(fixture.snapshot.redBaseId));
    assert.ok(next.getNode(2), 'the branching ancestor must survive');
    assert.equal(next.getNode(3), undefined, 'the attacked child must be removed');
    assert.ok(next.getNode(4), 'the sibling branch must survive');
});

test('all generated Voronoi fixtures record reproducible map-generator provenance', () => {
    const fixtures = createNeuralAIPositionFixtures().filter(item =>
        item.id.startsWith('generated-voronoi-')
    );
    assert.equal(fixtures.length, 12);
    assert.deepEqual(
        fixtures.filter(item => item.id.includes('-opening-')).map(item => item.mapSeed),
        [20261129, 20261130, 20261131, 20261132]
    );
    assert.deepEqual(
        fixtures.filter(item => item.id.includes('-midgame-')).map(item => item.mapSeed),
        [20261133, 20261134, 20261135, 20261136, 20261137, 20261138, 20261139, 20261140]
    );

    for (const fixture of fixtures) {
        assert.equal(fixture.source.kind, 'synthetic');
        assert.equal(fixture.source.mapSource, 'map-manager-seeded');
        assert.equal(fixture.mapGeneratorVersion, String(MAP_GENERATOR_VERSION));
        assert.equal(fixture.areaCount, 50);
        assert.equal(fixture.seeds.length, fixture.areaCount);
        assert.equal(fixture.splitGroupId, `split-map-seed-${fixture.mapSeed}`);

        const manager = new MapManager(fixture.mapWidth, fixture.mapHeight);
        manager.loadMapFromSeeds(fixture.seeds);
        assert.deepEqual(manager.adjacency, fixture.adjacency, fixture.id);
        assert.deepEqual(
            manager.areas.map(area => area.center),
            fixture.areaCenters,
            fixture.id
        );
    }
});

test('all Position Suite entries materialize complete Dataset Schema v1 sample fields', () => {
    const fixtures = createNeuralAIPositionFixtures();
    const samples = createNeuralAIPositionSamples();
    assert.equal(samples.length, fixtures.length);

    const sampleIds = new Set();
    const gameIds = new Set();
    for (const sample of samples) {
        assert.equal(sample.schemaVersion, 1);
        assert.ok(sample.sampleId && !sampleIds.has(sample.sampleId));
        sampleIds.add(sample.sampleId);
        assert.ok(sample.gameId && !gameIds.has(sample.gameId));
        gameIds.add(sample.gameId);
        assert.equal(sample.positionIndex, 0);
        assert.equal(sample.rulesetId, RULESET_ID);
        assert.equal(sample.rulesVersion, RULES_VERSION);
        assert.equal(typeof sample.mapGeneratorVersion, 'string');
        assert.equal(sample.featureVersion, 'raw-state-v1');
        assert.equal(sample.source.kind, 'synthetic');
        assert.ok(sample.source.sourceId);
        assert.equal(sample.source.collectorVersion, 'position-suite-v1');
        assert.equal(sample.map.areaCount, 50);
        assert.equal(sample.map.areaCenters.length, 50);
        assert.equal(Object.keys(sample.map.adjacency).length, 50);
        assert.equal(sample.position.sideToMove, sample.position.gameState.currentTurn);
        assert.ok(['red', 'blue'].includes(sample.position.sideToMove));
        assert.notEqual(sample.position.redBaseId, sample.position.blueBaseId);
        assert.ok(Array.isArray(sample.legalActions));
        assert.equal(sample.labels.teacherPolicy, null);
        assert.equal(sample.labels.teacherValue, null);
        assert.equal(sample.labels.outcome, null);
        assert.ok(Array.isArray(sample.labels.tactical));
        assert.ok(sample.splitGroupId);
    }
});

test('dataset sample legal actions exactly match deterministic official AI-adapter actions', () => {
    const fixtures = createNeuralAIPositionFixtures();
    const samples = createNeuralAIPositionSamples();
    for (let index = 0; index < fixtures.length; index++) {
        const fixture = fixtures[index];
        const sample = samples[index];
        const adapter = new TreeGrowAIAdapter({
            adjacency: fixture.adjacency,
            areaCenters: fixture.areaCenters
        });
        const state = adapter.createState(fixture.snapshot);
        const moves = adapter.generateMoves(
            state,
            fixture.snapshot.currentTurn,
            getBases(fixture.snapshot)
        );
        const expected = moves.map(move => ({
            parentNodeId: move.parentNodeId,
            targetAreaId: move.targetAreaId
        }));
        assert.deepEqual(sample.legalActions, expected, fixture.id);
        assert.equal(
            new Set(sample.legalActions.map(action =>
                `${action.parentNodeId}:${action.targetAreaId}`
            )).size,
            sample.legalActions.length,
            `${fixture.id}: legal actions must be unique`
        );
    }
});

test('Position Suite split groups isolate production map seeds and synthetic topologies', () => {
    const fixtures = createNeuralAIPositionFixtures();
    const bySeed = fixtures.filter(fixture => Number.isInteger(fixture.mapSeed));
    for (const fixture of bySeed) {
        assert.equal(fixture.splitGroupId, `split-map-seed-${fixture.mapSeed}`);
    }
    assert.equal(
        fixtures.find(fixture => fixture.id === 'synthetic-grid-complex-topology-v1').splitGroupId,
        'split-synthetic-grid-5x10-v1'
    );
    assert.equal(
        fixtures.find(fixture => fixture.id === 'synthetic-full-board-endgame-v1').splitGroupId,
        'split-synthetic-cycle-v1'
    );
});

test('TreeGrow ruleset exposes an explicit version for dataset provenance', () => {
    assert.equal(RULESET_ID, 'classic');
    assert.equal(RULES_VERSION, 1);
});
