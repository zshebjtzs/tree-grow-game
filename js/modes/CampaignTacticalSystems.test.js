import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { CampaignTacticalSystems } from './CampaignTacticalSystems.js';

function createSystems() {
    const mapManager = {
        areas: [
            { id: 1, center: [50, 50], vertices: [[0, 0], [100, 0], [100, 100]] },
            { id: 2, center: [150, 50], vertices: [[100, 0], [200, 0], [200, 100]] },
            { id: 3, center: [250, 50], vertices: [[200, 0], [300, 0], [300, 100]] }
        ],
        portals: {
            '1:2': { a1: 1, a2: 2, p1: [100, 0], p2: [100, 100], length: 100 },
            '2:3': { a1: 2, a2: 3, p1: [200, 0], p2: [200, 100], length: 100 }
        }
    };
    const systems = new CampaignTacticalSystems({
        mapManager,
        territoryOwnerByArea: { 1: 'red', 2: 'neutral', 3: 'blue' }
    });
    return { systems, mapManager };
}

function createGame() {
    const game = new GameState();
    const root = game.addNode(null, 50, 50, 1, 'red');
    const enemy = game.addNode(null, 250, 50, 3, 'blue');
    return { game, root, enemy };
}

test('Campaign local boundary opens only when the adjacent neutral region is stably controlled and connected', () => {
    const { systems } = createSystems();
    const { game, root } = createGame();
    const snapshot = {
        controlByArea: {
            2: { status: 'stable', owner: 'red', redInfluence: 80, blueInfluence: 10 }
        }
    };
    const closed = systems.getBoundarySnapshot('red', game, snapshot);
    assert.equal(closed.openSegmentIds.length, 0);
    game.addNode(root.id, 150, 50, 2, 'red');
    const opened = systems.getBoundarySnapshot('red', game, snapshot);
    assert.deepEqual(opened.openSegmentIds, ['2:3']);
    assert.equal(opened.byTerritory[3].open, true);
});

test('Forbidden zones block growth for both sides and expire at their configured full-round boundary', () => {
    const { systems } = createSystems();
    const { game } = createGame();
    const essence = { red: 5, blue: 5 };
    assert.equal(systems.applyItem({
        itemId: 'forbidden-zone', owner: 'red', gameState: game,
        sourceEssence: essence, cost: 2, targetAreaIds: [2], expiresAfterRounds: 1
    }).ok, true);
    assert.equal(essence.red, 3);
    assert.equal(systems.isAreaGrowthBlocked(2), true);
    systems.completeFullRound();
    assert.equal(systems.isAreaGrowthBlocked(2), false);
});

test('Ambush destroys only the newly grown enemy node and consumes itself', () => {
    const { systems } = createSystems();
    const { game, root, enemy } = createGame();
    const essence = { red: 5, blue: 5 };
    assert.equal(systems.applyItem({
        itemId: 'ambush', owner: 'red', gameState: game,
        sourceEssence: essence, cost: 1, targetAreaIds: [2]
    }).ok, true);
    game.currentTurn = 'blue';
    const entrant = game.addNode(enemy.id, 150, 50, 2, 'blue');
    const result = systems.onSuccessfulGrowth(game, entrant);
    assert.deepEqual(result.deletedNodeIds, [entrant.id]);
    assert.ok(game.getNode(root.id));
    assert.equal(systems.getSnapshot().traps[2], undefined);
});

test('Seal blocks the marked enemy node until that owner completes its next turn', () => {
    const { systems } = createSystems();
    const { game, enemy } = createGame();
    const essence = { red: 5, blue: 5 };
    assert.equal(systems.applyItem({
        itemId: 'seal', owner: 'red', gameState: game,
        sourceEssence: essence, cost: 1, targetNodeId: enemy.id
    }).ok, true);
    const validation = systems.validateGrowth({
        gameState: game,
        parentNode: enemy,
        targetAreaId: 2,
        path: [3, 2],
        side: 'blue',
        campaignSnapshot: { controlByArea: {} }
    });
    assert.equal(validation.allowed, false);
    systems.completePlayerTurn('blue');
    const after = systems.validateGrowth({
        gameState: game,
        parentNode: enemy,
        targetAreaId: 2,
        path: [3, 2],
        side: 'blue',
        campaignSnapshot: { controlByArea: {} }
    });
    assert.equal(after.allowed, true);
});

test('Thorn retaliates against the invading node without adding a chain or freeze effect', () => {
    const { systems } = createSystems();
    const { game, root } = createGame();
    const thorn = game.addNode(root.id, 80, 50, 1, 'red');
    const attacker = game.addNode(null, 250, 50, 3, 'blue');
    const essence = { red: 5, blue: 5 };
    assert.equal(systems.applyItem({
        itemId: 'thorn', owner: 'red', gameState: game,
        sourceEssence: essence, cost: 1, targetNodeId: thorn.id
    }).ok, true);
    const combat = systems.resolveThornRetaliation({ nodesToDelete: [thorn.id], freezeTargetId: null }, attacker);
    assert.equal(combat.thornRetaliationNodeId, attacker.id);
    const deleted = systems.applyThornRetaliation(game, combat);
    assert.deepEqual(deleted, [attacker.id]);
    assert.ok(game.getNode(root.id));
    assert.ok(game.getNode(thorn.id));
});

test('Special-area effects can modify influence and stable-control income and can be removed', () => {
    const { systems } = createSystems();
    const effectId = systems.registerAreaEffect({
        owner: 'red',
        areaIds: [2],
        effects: {
            influenceBonusBySide: { red: 12, blue: 0 },
            sourceEssencePerStableArea: { red: 2, blue: 1 }
        }
    });
    assert.deepEqual(systems.getInfluenceBonus(2), { red: 12, blue: 0 });
    assert.equal(systems.getIncomeBonus('red', new Map([[2, 'red']])), 2);
    assert.equal(systems.getIncomeBonus('blue', new Map([[2, 'red']])), 0);
    assert.equal(systems.removeAreaEffect(effectId), true);
    assert.deepEqual(systems.getInfluenceBonus(2), { red: 0, blue: 0 });
});
