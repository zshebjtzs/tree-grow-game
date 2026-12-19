import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { ClassicRuleset } from './ClassicRuleset.js';
import { SingleTrunkRuleset, SINGLE_TRUNK_RULESET } from './SingleTrunkRuleset.js';
import { RulesetRegistry } from './RulesetRegistry.js';
import { resolveCombat } from '../game/CombatResolver.js';

const adjacency = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [
    index + 1,
    Array.from({ length: 20 }, (_, neighbor) => neighbor + 1).filter(id => id !== index + 1)
]));
const mapAreas = Array.from({ length: 20 }, (_, index) => ({ id: index + 1, center: [index * 10, 0] }));
const mapManager = { adjacency, areas: mapAreas };

test('Single Trunk is independently registered and declares three roots', () => {
    const registry = new RulesetRegistry();
    registry.register(SINGLE_TRUNK_RULESET);
    const runtime = registry.create('single-trunk', { mapManager });
    assert.equal(runtime.id, 'single-trunk');
    assert.equal(runtime.rulesVersion, 1);
    assert.equal(runtime.getInitialRootCount(), 3);
});

test('each side can place exactly three roots', () => {
    const ruleset = new SingleTrunkRuleset({ mapManager });
    const state = ruleset.createInitialState();
    for (let id = 1; id <= 3; id++) assert.ok(ruleset.placeRootNode(state, 0, 0, id, 'red'));
    assert.equal(ruleset.placeRootNode(state, 0, 0, 4, 'red'), null);
    for (let id = 5; id <= 7; id++) assert.ok(ruleset.placeRootNode(state, 0, 0, id, 'blue'));
    assert.equal(ruleset.placeRootNode(state, 0, 0, 8, 'blue'), null);
});

test('a node may grow once but cannot create a second successor', () => {
    const ruleset = new SingleTrunkRuleset({ mapManager });
    const state = new GameState();
    state.currentTurn = 'red';
    const root = state.addNode(null, 0, 0, 1, 'red');
    const trunk = state.addNode(root.id, 10, 0, 2, 'red');
    assert.equal(ruleset.canGrow(state, trunk, 3).allowed, true);
    const first = ruleset.executeGrowthAction({
        gameState: state, mapAreas, parentNodeId: trunk.id, targetAreaId: 3, owner: 'red'
    });
    assert.equal(first.ok, true);
    assert.equal(ruleset.canGrow(state, trunk, 4).allowed, false);
    assert.deepEqual(ruleset.getLegalGrowthAreas(state, trunk, [4, 5]), []);
});

test('players may independently extend any of their three trunks', () => {
    const ruleset = new SingleTrunkRuleset({ mapManager });
    const state = new GameState();
    state.currentTurn = 'red';
    const roots = [1, 5, 9].map(id => state.addNode(null, 0, 0, id, 'red'));
    for (const [index, root] of roots.entries()) {
        const result = ruleset.executeGrowthAction({
            gameState: state, mapAreas, parentNodeId: root.id,
            targetAreaId: [2, 6, 10][index], owner: 'red'
        });
        assert.equal(result.ok, true);
    }
    assert.equal(state.nodes.filter(node => node.owner === 'red' && node.isRoot).length, 3);
    assert.equal(roots.every(root => root.childrenIds.length === 1), true);
});

test('Classic growth remains unchanged by Single Trunk restrictions', () => {
    const state = new GameState();
    state.currentTurn = 'red';
    const root = state.addNode(null, 0, 0, 1, 'red');
    const trunk = state.addNode(root.id, 0, 0, 2, 'red');
    state.addNode(trunk.id, 0, 0, 3, 'red');
    const classic = new ClassicRuleset({ mapManager });
    assert.equal(classic.canGrow(state, trunk, 4).allowed, true);
});

test('Single Trunk roots receive one extra life and survive the first lethal chain hit frozen', () => {
    const ruleset = new SingleTrunkRuleset({ mapManager });
    const state = new GameState();
    state.currentTurn = 'red';
    const redRoot = ruleset.placeRootNode(state, 0, 0, 1, 'red');
    const redChild = state.addNode(redRoot.id, 10, 0, 2, 'red');
    state.currentTurn = 'blue';
    const blueRoot = state.addNode(null, 20, 0, 3, 'blue');

    assert.equal(redRoot.maxExtraLives, 1);
    assert.equal(redRoot.remainingExtraLives, 1);

    const firstCombat = resolveCombat(state, blueRoot, redChild);
    assert.deepEqual(firstCombat.protectedRootIds, [redRoot.id]);
    const firstMutation = ruleset.applyCombatResult(state, firstCombat);
    assert.deepEqual(firstMutation.deletedNodeIds, [redChild.id]);
    assert.equal(state.getNode(redRoot.id), redRoot);
    assert.equal(redRoot.remainingExtraLives, 0);
    assert.equal(redRoot.isFrozen, true);
    assert.deepEqual(redRoot.childrenIds, []);

    const frozenSnapshot = state.toJSON();
    const restoredFrozen = GameState.fromJSON(frozenSnapshot);
    assert.equal(restoredFrozen.getNode(redRoot.id).remainingExtraLives, 0);
    assert.equal(restoredFrozen.getNode(redRoot.id).isFrozen, true);

    // The defender's next turn is frozen; the freeze expires after that turn.
    ruleset.advanceTurn(state);
    assert.equal(state.currentTurn, 'red');
    assert.equal(redRoot.isFrozen, true);
    ruleset.advanceTurn(state);
    assert.equal(state.currentTurn, 'blue');
    assert.equal(redRoot.isFrozen, false);

    const secondCombat = resolveCombat(state, blueRoot, redRoot);
    assert.deepEqual(secondCombat.protectedRootIds, []);
    const secondMutation = ruleset.applyCombatResult(state, secondCombat);
    assert.ok(secondMutation.deletedNodeIds.includes(redRoot.id));
    assert.equal(state.getNode(redRoot.id), undefined);
});

test('root extra lives are configurable and disabled for Classic by default', () => {
    const classic = new ClassicRuleset({ mapManager });
    const classicState = classic.createInitialState();
    const classicRoot = classic.placeRootNode(classicState, 0, 0, 1, 'red');
    assert.equal(classicRoot.maxExtraLives, 0);
    assert.equal(classicRoot.remainingExtraLives, 0);

    const campaignLike = new ClassicRuleset({ mapManager, rootExtraLives: 3 });
    const campaignState = campaignLike.createInitialState();
    const campaignRoot = campaignLike.placeRootNode(campaignState, 0, 0, 1, 'red');
    assert.equal(campaignRoot.maxExtraLives, 3);
    assert.equal(campaignRoot.remainingExtraLives, 3);
});

test('a root can regrow after its extra life preserves it from trunk destruction', () => {
    const ruleset = new SingleTrunkRuleset({ mapManager });
    const state = new GameState();
    state.currentTurn = 'red';
    const root = ruleset.placeRootNode(state, 0, 0, 1, 'red');
    const originalTrunk = state.addNode(root.id, 10, 0, 2, 'red');
    state.currentTurn = 'blue';
    const attacker = state.addNode(null, 20, 0, 3, 'blue');

    const combat = resolveCombat(state, attacker, originalTrunk);
    ruleset.applyCombatResult(state, combat);
    assert.equal(root.remainingExtraLives, 0);
    assert.equal(root.isFrozen, true);
    assert.deepEqual(root.childrenIds, []);
    assert.equal(root.hasUsedRootGrowth, true);

    // Let the root's one-turn freeze expire.
    ruleset.advanceTurn(state);
    ruleset.advanceTurn(state);
    state.currentTurn = 'red';

    const canRegrow = ruleset.canGrow(state, root, 4);
    assert.equal(canRegrow.allowed, true);
    const regrowth = ruleset.executeGrowthAction({
        gameState: state, mapAreas, parentNodeId: root.id, targetAreaId: 4, owner: 'red'
    });
    assert.equal(regrowth.ok, true);
    assert.deepEqual(root.childrenIds, [regrowth.node.id]);

    assert.equal(ruleset.canGrow(state, root, 5).allowed, false,
        'a root with a living successor must not branch');

    const classic = new ClassicRuleset({ mapManager });
    assert.equal(classic.canGrow(state, root, 6).allowed, false,
        'Classic must retain its original one-time root growth restriction');
});
