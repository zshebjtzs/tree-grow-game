import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { ModeRegistry } from './ModeRegistry.js';
import { RulesetRegistry } from './RulesetRegistry.js';
import { FRONTIER_MODE } from './FrontierMode.js';
import { FRONTIER_RULESET, FrontierRuleset } from './FrontierRuleset.js';

function createPathMap(count = 20) {
    return {
        areas: Array.from({ length: count }, (_, index) => ({
            id: index + 1,
            center: [index * 10, 0]
        })),
        adjacency: Object.fromEntries(Array.from({ length: count }, (_, index) => [
            index + 1,
            [index, index + 2].filter(id => id >= 1 && id <= count)
        ]))
    };
}

function createRuleset(mapManager = createPathMap()) {
    const ruleset = new FrontierRuleset({ mapManager, maxFortresses: 1 });
    ruleset.initializeTerritories(1, mapManager.areas.length);
    return ruleset;
}

test('Frontier mode and ruleset register independently from Classic and Quick', () => {
    const modes = new ModeRegistry();
    const rulesets = new RulesetRegistry();
    modes.register(FRONTIER_MODE);
    rulesets.register(FRONTIER_RULESET);
    const mode = modes.get('frontier');
    const runtime = rulesets.create(mode.rulesetId, {
        mapManager: createPathMap(), maxFortresses: 1
    });
    assert.equal(mode.name, '边境争夺');
    assert.equal(mode.rulesetId, 'frontier');
    assert.equal(mode.capabilities.clock, true);
    assert.equal(mode.capabilities.persistence, true);
    assert.equal(mode.capabilities.replay, true);
    assert.ok(runtime instanceof FrontierRuleset);
    assert.equal(runtime.getInitialRootCount(), 2);
});

test('Frontier territory partition is initialized from both selected bases', () => {
    const ruleset = createRuleset();
    assert.equal(ruleset.territories.redBaseId, 1);
    assert.equal(ruleset.territories.blueBaseId, 20);
    assert.equal(ruleset.getTerritoryOwner(1), 'red');
    assert.equal(ruleset.getTerritoryOwner(20), 'blue');
    assert.equal(ruleset.getTerritoryOwner(ruleset.getCentralArea().areaId), 'neutral');
    assert.equal(ruleset.getCentralArea().value, 2);
});

test('Frontier rejects growth into enemy exclusive territory and before initialization', () => {
    const map = createPathMap();
    const ruleset = new FrontierRuleset({ mapManager: map, maxFortresses: 1 });
    const game = new GameState();
    const root = game.addNode(null, 10, 0, 1, 'red');
    assert.equal(ruleset.canGrow(game, root, 20).allowed, false);
    ruleset.initializeTerritories(1, 20);
    assert.equal(ruleset.canGrow(game, root, 20).reason, '不能进入敌方专属领土');
    assert.equal(ruleset.canGrow(game, root, 2).allowed, true);
});

test('Frontier combat never deletes a root, but still deletes its attacked descendants', () => {
    const map = createPathMap();
    const ruleset = createRuleset(map);
    const game = new GameState();
    const redRoot = game.addNode(null, 10, 0, 1, 'red');
    const attacker = game.addNode(redRoot.id, 20, 0, 2, 'red');
    const blueRoot = game.addNode(null, 190, 0, 20, 'blue');
    game.currentTurn = 'blue';
    const defender = game.addNode(blueRoot.id, 180, 0, 19, 'blue');

    const combat = ruleset.resolveCombat(game, attacker, defender);
    assert.ok(!combat.nodesToDelete.includes(blueRoot.id));
    assert.ok(combat.nodesToDelete.includes(defender.id));
    ruleset.applyCombatResult(game, combat);
    assert.equal(game.getNode(blueRoot.id), blueRoot);
    assert.equal(game.getPlayerRootNodes('blue').length, 1);
    assert.equal(game.getNode(defender.id), undefined);
    assert.deepEqual(blueRoot.childrenIds, []);
});

test('Frontier attacking a root preserves the root while removing its existing tree', () => {
    const map = createPathMap();
    const ruleset = createRuleset(map);
    const game = new GameState();
    const redRoot = game.addNode(null, 10, 0, 1, 'red');
    const attacker = game.addNode(redRoot.id, 20, 0, 2, 'red');
    const blueRoot = game.addNode(null, 190, 0, 20, 'blue');
    game.currentTurn = 'blue';
    const defender = game.addNode(blueRoot.id, 180, 0, 19, 'blue');
    const leaf = game.addNode(defender.id, 170, 0, 18, 'blue');

    const combat = ruleset.resolveCombat(game, attacker, blueRoot);
    assert.ok(!combat.nodesToDelete.includes(blueRoot.id));
    assert.ok(combat.nodesToDelete.includes(defender.id));
    assert.ok(combat.nodesToDelete.includes(leaf.id));
    ruleset.applyCombatResult(game, combat);
    assert.equal(game.getNode(blueRoot.id), blueRoot);
    assert.deepEqual(blueRoot.childrenIds, []);
});

test('Frontier root can regrow after its first branch is destroyed, using ordinary adjacent growth', () => {
    const map = createPathMap();
    const ruleset = createRuleset(map);
    const game = new GameState();
    game.currentTurn = 'red';
    const redRoot = game.addNode(null, 10, 0, 1, 'red');
    const firstBranch = game.addNode(redRoot.id, 20, 0, 2, 'red');
    game.currentTurn = 'blue';
    const blueRoot = game.addNode(null, 190, 0, 20, 'blue');
    const blueAttacker = game.addNode(blueRoot.id, 180, 0, 19, 'blue');

    game.currentTurn = 'blue';
    const combat = ruleset.resolveCombat(game, blueAttacker, firstBranch);
    ruleset.applyCombatResult(game, combat);

    assert.deepEqual(redRoot.childrenIds, []);
    assert.equal(redRoot.hasUsedRootGrowth, true);
    game.currentTurn = 'red';

    assert.equal(ruleset.canGrow(game, redRoot, 2).allowed, true,
        'a surviving Frontier root with no living successor can regrow');
    assert.equal(ruleset.canGrow(game, redRoot, 3).allowed, false,
        'regrowth must use ordinary adjacent growth, not the first-branch distance allowance');

    const regrowth = ruleset.executeGrowthAction({
        gameState: game, mapAreas: map.areas, parentNodeId: redRoot.id,
        targetAreaId: 2, owner: 'red'
    });
    assert.equal(regrowth.ok, true);
    assert.deepEqual(redRoot.childrenIds, [regrowth.node.id]);
    assert.equal(ruleset.canGrow(game, redRoot, 3).allowed, false,
        'a root with a living successor must not branch');
  });
  
test('Frontier does not expose Classic or Quick root-destruction victory conditions', () => {
    const ruleset = createRuleset();
    assert.equal(ruleset.getVictoryResult(new GameState()), null);
});
