import test from 'node:test';
import assert from 'node:assert/strict';

import { GameState } from '../js/game/GameState.js';
import { MapManager, MAP_GENERATOR_VERSION } from '../js/core/MapManager.js';
import { createRandom } from '../js/core/SeededRandom.js';
import { RuleEngine, RULESET_ID, RULES_VERSION } from '../js/game/RuleEngine.js';
import { TreeGrowAIAdapter } from '../js/ai/TreeGrowAIAdapter.js';
import {
    createBenchmarkPositionFixtures,
    createNeuralAIPositionFixtures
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
    assert.equal(fixtures.length, 9);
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
        assert.equal(fixture.snapshot.currentTurn, 'blue');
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
        item.id.startsWith('generated-voronoi-opening-seed-')
    );
    assert.deepEqual(fixtures.map(fixture => fixture.mapSeed), [
        20261129, 20261130, 20261131, 20261132
    ]);

    for (const fixture of fixtures) {
        assert.equal(fixture.source.kind, 'synthetic');
        assert.equal(fixture.source.mapSource, 'map-manager-seeded');
        assert.equal(fixture.mapGeneratorVersion, String(MAP_GENERATOR_VERSION));
        assert.equal(fixture.areaCount, 50);
        assert.equal(fixture.seeds.length, fixture.areaCount);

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

test('TreeGrow ruleset exposes an explicit version for dataset provenance', () => {
    assert.equal(RULESET_ID, 'classic');
    assert.equal(RULES_VERSION, 1);
});
