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

test('Campaign mode and ruleset register independently from Classic and Quick', () => {
    const modes = new ModeRegistry();
    const rulesets = new RulesetRegistry();
    modes.register(CAMPAIGN_MODE);
    rulesets.register(CAMPAIGN_RULESET);
    const mode = modes.get('campaign');
    const runtime = rulesets.create(mode.rulesetId, { mapManager: createMap() });
    assert.equal(mode.name, '战役模式');
    assert.equal(mode.aiProviderId, undefined);
    assert.equal(mode.capabilities.persistence, false);
    assert.ok(runtime instanceof CampaignRuleset);
});

test('Campaign partitions home territory by polygon area and leaves a neutral region', () => {
    const { ruleset } = createCampaign();
    const snapshot = ruleset.getCampaignSnapshot(new GameState());
    assert.equal(ruleset.territories.ownerByArea[1], 'red');
    assert.equal(ruleset.territories.ownerByArea[6], 'blue');
    assert.ok(ruleset.territories.neutralAreaIds.length > 0);
    assert.ok(ruleset.territories.actualAreaRatio.red >= 0.1);
    assert.ok(ruleset.territories.actualAreaRatio.blue >= 0.1);
    assert.equal(snapshot.round, 0);
});

test('Campaign confirms stable control only after both sides complete a later turn', () => {
    const { ruleset, game } = createCampaign();
    const areaId = 2;
    const before = ruleset.getCampaignSnapshot(game);
    assert.notEqual(before.controlByArea[areaId].status, 'stable');

    // The initial red root gives red a qualifying influence over area 2.
    ruleset.completePlayerTurn(game, 'red');
    game.switchTurn();
    ruleset.completePlayerTurn(game, 'blue');
    let snapshot = ruleset.getCampaignSnapshot(game);
    assert.equal(snapshot.controlByArea[areaId].status, 'stable');
    assert.equal(snapshot.round, 1);
    assert.equal(snapshot.sourceEssence.red, 3);
    assert.equal(snapshot.sourceEssence.blue, 3);
});

test('Campaign does not stack same-side influence and only stable neutral areas generate income', () => {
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

test('Campaign never ends through Classic root destruction or base invasion', () => {
    const { ruleset, game } = createCampaign();
    assert.equal(ruleset.getVictoryResult(game, { owner: 'red', targetAreaId: 6, enemyBaseId: 6 }), null);
});
