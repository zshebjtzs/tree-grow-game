import test from 'node:test';
import assert from 'node:assert/strict';
import { ClassicRuleset, CLASSIC_RULESET } from './ClassicRuleset.js';
import { RulesetRegistry } from './RulesetRegistry.js';
function fixture() {
    const mapManager = { adjacency: { 1: [2], 2: [1, 3], 3: [2] } };
    const mapAreas = [{ id: 1, center: [0, 0] }, { id: 2, center: [10, 0] }, { id: 3, center: [20, 0] }];
    return { ruleset: new ClassicRuleset({ mapManager }), mapAreas };
}
test('Classic factory is registered under its ruleset identity', () => {
    const registry = new RulesetRegistry();
    registry.register(CLASSIC_RULESET);
    const runtime = registry.create('classic', { mapManager: { adjacency: { 1: [2], 2: [1] } } });
    assert.equal(runtime.id, 'classic');
    assert.equal(runtime.rulesVersion, 1);
    assert.equal(typeof runtime.getInitialRootCount, 'function');
    assert.equal(runtime.getInitialRootCount(), 3);
});
test('creates and restores detached GameState instances', () => {
    const { ruleset } = fixture();
    const state = ruleset.createInitialState();
    state.addNode(null, 0, 0, 1, 'red');
    const restored = ruleset.restoreState(state.toJSON());
    assert.notEqual(restored, state);
    assert.deepEqual(restored.toJSON(), state.toJSON());
});
test('validates and executes growth through the existing authoritative service', () => {
    const { ruleset, mapAreas } = fixture();
    const state = ruleset.createInitialState();
    state.addNode(null, 0, 0, 1, 'red');
    state.addNode(null, 20, 0, 3, 'blue');
    assert.deepEqual(ruleset.getLegalGrowthAreas(state, state.getNode(1), [1, 2, 3], { ownBaseId: 1, enemyBaseId: 3 }), [2]);
    const result = ruleset.executeGrowthAction({ gameState: state, mapAreas, parentNodeId: 1, targetAreaId: 2, owner: 'red', ownBaseId: 1, enemyBaseId: 3 });
    assert.equal(result.ok, true);
    assert.equal(result.node.areaId, 2);
});
test('delegates combat resolution without applying presentation mutations', () => {
    const { ruleset } = fixture();
    const state = ruleset.createInitialState();
    const redRoot = state.addNode(null, 0, 0, 1, 'red');
    const attacker = state.addNode(redRoot.id, 10, 0, 2, 'red');
    const blueRoot = state.addNode(null, 20, 0, 3, 'blue');
    const result = ruleset.resolveCombat(state, attacker, blueRoot);
    assert.deepEqual(result.nodesToDelete, [blueRoot.id]);
    assert.equal(state.getNode(blueRoot.id), blueRoot);
});
test('owns base and root-destruction victory semantics', () => {
    const { ruleset } = fixture();
    const state = ruleset.createInitialState();
    state.addNode(null, 0, 0, 1, 'red');
    state.addNode(null, 20, 0, 3, 'blue');
    assert.deepEqual(ruleset.getVictoryResult(state, { owner: 'red', targetAreaId: 3, enemyBaseId: 3 }), { winner: 'red', reason: 'enemy_base_reached' });
    assert.equal(ruleset.getVictoryResult(state), null);
    state.deleteNodes([1]);
    assert.deepEqual(ruleset.getVictoryResult(state), { winner: 'blue', reason: 'all_roots_destroyed' });
});
test('unfreezes the ending side and advances the turn', () => {
    const { ruleset } = fixture();
    const state = ruleset.createInitialState();
    const redRoot = state.addNode(null, 0, 0, 1, 'red');
    const blueRoot = state.addNode(null, 20, 0, 3, 'blue');
    redRoot.isFrozen = true;
    blueRoot.isFrozen = true;
    const result = ruleset.advanceTurn(state);
    assert.equal(result.endingOwner, 'red');
    assert.equal(result.nextOwner, 'blue');
    assert.deepEqual(result.unfrozenNodeIds, [redRoot.id]);
    assert.equal(redRoot.isFrozen, false);
    assert.equal(blueRoot.isFrozen, true);
    assert.equal(state.currentTurn, 'blue');
});

test('places roots through the ruleset state boundary', () => {
    const { ruleset } = fixture();
    const state = ruleset.createInitialState();

    const root = ruleset.placeRootNode(state, 5, 7, 1, 'red');

    assert.equal(root.isRoot, true);
    assert.equal(root.owner, 'red');
    assert.equal(root.areaId, 1);
});

test('applies combat mutations and freezes the protected ancestor inside the ruleset', () => {
    const { ruleset } = fixture();
    const state = ruleset.createInitialState();
    const redRoot = state.addNode(null, 0, 0, 1, 'red');
    const attacker = state.addNode(redRoot.id, 10, 0, 2, 'red');
    const blueRoot = state.addNode(null, 20, 0, 3, 'blue');
    state.currentTurn = 'blue';
    const branch = state.addNode(blueRoot.id, 30, 0, 3, 'blue');
    const defender = state.addNode(branch.id, 40, 0, 3, 'blue');
    state.addNode(branch.id, 50, 0, 3, 'blue');
    state.currentTurn = 'red';

    const combat = ruleset.resolveCombat(state, attacker, defender);
    const result = ruleset.applyCombatResult(state, combat);

    assert.deepEqual(result.deletedNodeIds, [defender.id]);
    assert.equal(result.frozenNodeId, branch.id);
    assert.equal(state.getNode(defender.id), undefined);
    assert.equal(branch.isFrozen, true);
});

test('marks a match terminal idempotently through the ruleset', () => {
    const { ruleset } = fixture();
    const state = ruleset.createInitialState();

    assert.equal(ruleset.markGameOver(state), true);
    assert.equal(ruleset.markGameOver(state), false);
    assert.equal(state.isGameOver, true);
});

test('runs a complete Classic growth-combat-victory sequence through the ruleset provider', () => {
    const { ruleset, mapAreas } = fixture();
    const state = ruleset.createInitialState();
    state.addNode(null, 0, 0, 1, 'red');
    state.addNode(null, 20, 0, 3, 'blue');

    const openingGrowth = ruleset.executeGrowthAction({
        gameState: state,
        mapAreas,
        parentNodeId: 1,
        targetAreaId: 2,
        owner: 'red',
        ownBaseId: 1,
        enemyBaseId: 99
    });
    assert.equal(openingGrowth.ok, true);

    assert.equal(ruleset.advanceTurn(state).nextOwner, 'blue');
    assert.equal(ruleset.advanceTurn(state).nextOwner, 'red');

    const attack = ruleset.executeGrowthAction({
        gameState: state,
        mapAreas,
        parentNodeId: openingGrowth.node.id,
        targetAreaId: 3,
        owner: 'red',
        ownBaseId: 1,
        enemyBaseId: 99
    });
    assert.equal(attack.ok, true);
    assert.equal(attack.action.isAttack, true);

    const defender = state.getAliveNodes().find(node =>
        node.owner === 'blue' && node.areaId === 3
    );
    const combat = ruleset.resolveCombat(state, attack.node, defender);
    const mutation = ruleset.applyCombatResult(state, combat);
    const victory = ruleset.getVictoryResult(state);

    assert.deepEqual(mutation.deletedNodeIds, [defender.id]);
    assert.deepEqual(victory, { winner: 'red', reason: 'all_roots_destroyed' });
});
