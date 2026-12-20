import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { ModeRegistry } from './ModeRegistry.js';
import { RulesetRegistry } from './RulesetRegistry.js';
import { CAMPAIGN_MODE } from './CampaignMode.js';
import { CAMPAIGN_RULESET, CampaignRuleset } from './CampaignRuleset.js';

function createMap() {
    const areas = Array.from({ length: 6 }, (_, index) => ({
        id: index + 1,
        center: [50 + index * 100, 50],
        vertices: [[index * 100, 0], [(index + 1) * 100, 0], [(index + 1) * 100, 100], [index * 100, 100]]
    }));
    return {
        width: 600,
        height: 100,
        areas,
        adjacency: Object.fromEntries(areas.map(area => [
            area.id,
            [area.id - 1, area.id + 1].filter(id => id >= 1 && id <= areas.length)
        ]))
    };
}

function createCampaign() {
    const mapManager = createMap();
    const ruleset = new CampaignRuleset({ mapManager });
    const game = new GameState();
    game.addNode(null, 50, 50, 1, 'red');
    game.addNode(null, 550, 50, 6, 'blue');
    ruleset.initializeCampaign(game, 1, 6);
    return { mapManager, ruleset, game };
}

function finishTurn(ruleset, game, side) {
    assert.equal(game.currentTurn, side);
    ruleset.completePlayerTurn(game, side);
    game.switchTurn();
}

test('Campaign mode and ruleset register independently from Classic and Quick', () => {
    const modes = new ModeRegistry();
    const rulesets = new RulesetRegistry();
    modes.register(CAMPAIGN_MODE);
    rulesets.register(CAMPAIGN_RULESET);
    const mode = modes.get('campaign');
    const runtime = rulesets.create(mode.rulesetId, { mapManager: createMap() });
    assert.equal(mode.name, '战役模式');
    assert.equal(mode.rulesVersion, 4);
    assert.equal(runtime.rulesVersion, 4);
    assert.equal(mode.aiProviderId, undefined);
    assert.equal(mode.capabilities.persistence, false);
    assert.equal(mode.capabilities.maxAISides, 0);
    assert.ok(runtime instanceof CampaignRuleset);
});

test('Campaign partitions fixed home territories by polygon area and records separate bases', () => {
    const { ruleset, game } = createCampaign();
    const snapshot = ruleset.getCampaignSnapshot(game);
    assert.equal(ruleset.bases.red.areaId, 1);
    assert.equal(ruleset.bases.blue.areaId, 6);
    assert.equal(ruleset.territories.ownerByArea[1], 'red');
    assert.equal(ruleset.territories.ownerByArea[6], 'blue');
    assert.ok(ruleset.territories.neutralAreaIds.length > 0);
    assert.ok(ruleset.territories.actualAreaRatio.red >= 0.1);
    assert.ok(ruleset.territories.actualAreaRatio.blue >= 0.1);
    assert.equal(snapshot.round, 0);
});

test('Campaign confirms initial stable control after both sides complete a later turn', () => {
    const { ruleset, game } = createCampaign();
    const before = ruleset.getCampaignSnapshot(game);
    assert.notEqual(before.controlByArea[2].status, 'stable');

    finishTurn(ruleset, game, 'red');
    const afterRed = ruleset.getCampaignSnapshot(game);
    assert.notEqual(afterRed.controlByArea[2].status, 'stable');
    finishTurn(ruleset, game, 'blue');

    const snapshot = ruleset.getCampaignSnapshot(game);
    assert.equal(snapshot.controlByArea[2].status, 'stable');
    assert.equal(snapshot.round, 1);
    assert.equal(snapshot.sourceEssence.red, 3);
    assert.equal(snapshot.sourceEssence.blue, 3);
    assert.deepEqual(snapshot.incomeBreakdown.red, { base: 2, territory: 1, specialArea: 0, worldEvent: 0, total: 3 });
    assert.deepEqual(snapshot.incomeBreakdown.blue, { base: 2, territory: 1, specialArea: 0, worldEvent: 0, total: 3 });
});

test('The action that first creates stable-control conditions does not count toward confirmation', () => {
    const { ruleset, game } = createCampaign();
    const child = game.addNode(1, 250, 50, 3, 'red');
    assert.ok(child);

    finishTurn(ruleset, game, 'red');
    finishTurn(ruleset, game, 'blue');
    assert.notEqual(ruleset.getCampaignSnapshot(game).controlByArea[3].status, 'stable');

    finishTurn(ruleset, game, 'red');
    assert.equal(ruleset.getCampaignSnapshot(game).controlByArea[3].status, 'stable');
});

test('Campaign influence uses the strongest same-side node rather than stacking', () => {
    const mapManager = createMap();
    const ruleset = new CampaignRuleset({ mapManager });
    const game = new GameState();
    game.addNode(null, 100, 300, 1, 'red');
    game.addNode(null, 110, 300, 1, 'red');
    game.addNode(null, 600, 300, 6, 'blue');
    ruleset.initializeCampaign(game, 1, 6);
    const snapshot = ruleset.getCampaignSnapshot(game);
    assert.ok(snapshot.controlByArea[1].redInfluence > 48 && snapshot.controlByArea[1].redInfluence < 50);
    assert.equal(snapshot.counts.red.stable, 0);
    assert.equal(snapshot.sourceEssence.red, 0);
});

test('Only stable-controlled neutral areas produce source essence income', () => {
    const { ruleset, game } = createCampaign();
    finishTurn(ruleset, game, 'red');
    finishTurn(ruleset, game, 'blue');
    const snapshot = ruleset.getCampaignSnapshot(game);
    assert.equal(snapshot.incomeBreakdown.red.territory, 1);
    assert.equal(snapshot.incomeBreakdown.blue.territory, 1);
    assert.equal(snapshot.territories.ownerByArea[2], 'neutral');
    assert.equal(snapshot.territories.ownerByArea[5], 'neutral');
});

test('Campaign tactical scenario configuration is validated and supplies item cost and zone duration', () => {
    const mapManager = createMap();
    const ruleset = new CampaignRuleset({
        mapManager,
        itemCosts: { thorn: 1, 'forbidden-zone': 2 },
        forbiddenZoneDurationRounds: 2
    });
    const game = new GameState();
    game.addNode(null, 50, 50, 1, 'red');
    game.addNode(null, 550, 50, 6, 'blue');
    ruleset.initializeCampaign(game, 1, 6);
    finishTurn(ruleset, game, 'red');
    finishTurn(ruleset, game, 'blue');
    const thornNode = game.addNode(1, 150, 50, 2, 'red');
    const thornResult = ruleset.useItem({
        itemId: 'thorn', owner: 'red', gameState: game, targetNodeId: thornNode.id
    });
    assert.equal(thornResult.ok, true);
    assert.equal(thornResult.cost, 1);
    assert.equal(ruleset.getCampaignSnapshot(game).sourceEssence.red, 2);
    assert.equal(game.currentTurn, 'red');
    assert.equal(ruleset.getCampaignSnapshot(game).round, 1);

    const zoneResult = ruleset.useItem({
        itemId: 'forbidden-zone', owner: 'red', gameState: game, targetAreaIds: [3]
    });
    assert.equal(zoneResult.ok, true);
    assert.equal(zoneResult.cost, 2);
    assert.equal(ruleset.getTacticalSnapshot(game).areaEffects[0].expiresAtRound, 3);
    assert.deepEqual(ruleset.getTacticalConfig(), {
        itemCosts: { thorn: 1, 'forbidden-zone': 2 },
        forbiddenZoneDurationRounds: 2
    });
});

test('Campaign rejects invalid tactical scenario cost and duration values', () => {
    assert.throws(() => new CampaignRuleset({ mapManager: createMap(), itemCosts: { thorn: -1 } }), /Invalid Campaign item cost/);
    assert.throws(() => new CampaignRuleset({ mapManager: createMap(), forbiddenZoneDurationRounds: 0 }), /positive integer/);
});

test('Campaign exposes the world evolution snapshot and keeps its own scenario configuration', () => {
    const mapManager = createMap();
    const ruleset = new CampaignRuleset({
        mapManager,
        worldConfig: {
            phaseDurations: { awakening: 2, active: 3, turmoil: 4 },
            eventChance: { awakening: 0, active: 0, turmoil: 0 }
        }
    });
    const game = new GameState();
    game.addNode(null, 50, 50, 1, 'red');
    game.addNode(null, 550, 50, 6, 'blue');
    ruleset.initializeCampaign(game, 1, 6);
    const snapshot = ruleset.getCampaignSnapshot(game);
    assert.equal(snapshot.worldEvolution.phase, 'awakening');
    assert.equal(snapshot.worldEvolution.config.phaseDurations.awakening, 2);
    assert.equal(ruleset.getMapOverlay(game).worldEvolution.phase, 'awakening');
});

test('Campaign world actions are restricted to the active player turn', () => {
    const { ruleset, game } = createCampaign();
    const investment = ruleset.investEnergyCore({ eventId: 1, side: 'blue', gameState: game });
    const recovery = ruleset.recoverProbe({ eventId: 1, side: 'blue', gameState: game });
    assert.equal(investment.ok, false);
    assert.match(investment.reason, /当前回合/);
    assert.equal(recovery.ok, false);
    assert.match(recovery.reason, /当前回合/);
});

test('Campaign Stage 1 has no premature victory condition', () => {
    const { ruleset, game } = createCampaign();
    assert.equal(ruleset.getVictoryResult(game, { owner: 'red', targetAreaId: 6, enemyBaseId: 6 }), null);
});
