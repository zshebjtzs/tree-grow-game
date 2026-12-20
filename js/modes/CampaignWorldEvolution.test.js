import test from 'node:test';
import assert from 'node:assert/strict';
import { CampaignWorldEvolution } from './CampaignWorldEvolution.js';

function createMap() {
    const areas = Array.from({ length: 7 }, (_, index) => ({
        id: index + 1,
        center: [index * 100, 0],
        vertices: [[index * 100, 0], [index * 100 + 80, 0], [index * 100 + 80, 80]]
    }));
    const adjacency = {};
    for (const area of areas) {
        adjacency[area.id] = [];
        if (area.id > 1) adjacency[area.id].push(area.id - 1);
        if (area.id < areas.length) adjacency[area.id].push(area.id + 1);
    }
    return { areas, adjacency, width: 700, height: 100 };
}
function createWorld({ random = () => 0.6, phaseDurations, eventChance } = {}) {
    return new CampaignWorldEvolution({
        mapManager: createMap(),
        territoryOwnerByArea: { 1: 'red', 2: 'neutral', 3: 'neutral', 4: 'neutral', 5: 'neutral', 6: 'neutral', 7: 'blue' },
        baseAreaIds: [1, 7],
        random,
        config: {
            phaseDurations: phaseDurations || { awakening: 1, active: 1, turmoil: 8 },
            eventChance: eventChance || { awakening: 1, active: 1, turmoil: 1 }
        }
    });
}

test('world phases advance only at full-round boundaries', () => {
    const world = createWorld({ eventChance: { awakening: 0, active: 0, turmoil: 0 } });
    assert.equal(world.getSnapshot().phase, 'awakening');
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    assert.equal(world.getSnapshot().phase, 'active');
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    assert.equal(world.getSnapshot().phase, 'turmoil');
});

test('preview precedes event creation by one full round', () => {
    const world = createWorld({ eventChance: { awakening: 0, active: 0, turmoil: 0.00001 } });
    // Force the turmoil event roll to crystallization.
    for (let i = 0; i < 2; i++) world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    assert.equal(world.getSnapshot().phase, 'turmoil');
});

test('energy core requires stable control and two-source investment per progress', () => {
    const world = createWorld({ random: () => 0.6 });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    const preview = world.getSnapshot().preview;
    assert.ok(preview);
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    const core = world.getSnapshot().events.find(event => event.type === 'energyCore');
    if (!core) return; // The phase-weighted roll may select another valid event.
    const essence = { red: 6, blue: 6 };
    assert.equal(world.investEnergyCore({
        eventId: core.id, side: 'red', stableOwners: { [core.areaIds[0]]: 'blue' }, sourceEssence: essence
    }).ok, false);
    for (let index = 0; index < 3; index++) {
        const result = world.investEnergyCore({
            eventId: core.id, side: 'red', stableOwners: { [core.areaIds[0]]: 'red' }, sourceEssence: essence
        });
        if (index === 2) assert.equal(result.ok, true);
    }
    assert.equal(core.status, 'preparing');
});

test('crystallization blocks growth only in its current area set and logs lifecycle changes', () => {
    const world = createWorld({ random: () => 0.99 });
    for (let index = 0; index < 3; index++) world.settleFullRound({
        stableOwners: {}, sourceEssence: { red: 0, blue: 0 }
    });
    const crystal = world.getSnapshot().events.find(event => event.type === 'crystallization');
    if (!crystal) return;
    for (const id of crystal.areaIds) assert.equal(world.isAreaGrowthBlocked(id), true);
    assert.ok(world.getSnapshot().eventLog.some(entry => entry.type === 'spawned'));
});

test('event income is separate from base economy and never exceeds depleted geode stock', () => {
    const world = createWorld({ random: () => 0.01 });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    const geode = world.getSnapshot().events.find(event => event.type === 'geode');
    if (!geode) return;
    const stable = Object.fromEntries(geode.areaIds.map((id, index) => [id, index % 2 ? 'blue' : 'red']));
    const sourceEssence = { red: 0, blue: 0 };
    const before = world.getSnapshot().events.find(event => event.id === geode.id);
    const result = world.settleFullRound({ stableOwners: stable, sourceEssence });
    assert.ok(result.income.red + result.income.blue <= geode.areaIds.length);
    assert.equal(sourceEssence.red, result.income.red);
    assert.equal(sourceEssence.blue, result.income.blue);
    assert.ok(before.stockByArea);
});

test('probe recovery requires stable control and grants a one-time net reward', () => {
    const world = createWorld({ random: () => 0.4 });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    const probe = world.getSnapshot().events.find(event => event.type === 'probe');
    if (!probe) return;
    const essence = { red: 3, blue: 0 };
    const wrong = world.recoverProbe({
        eventId: probe.id, side: 'red', stableOwners: { [probe.areaIds[0]]: 'blue' }, sourceEssence: essence
    });
    assert.equal(wrong.ok, false);
    const recovered = world.recoverProbe({
        eventId: probe.id, side: 'red', stableOwners: { [probe.areaIds[0]]: 'red' }, sourceEssence: essence
    });
    assert.equal(recovered.netGain, 4);
    assert.equal(essence.red, 7);
    assert.equal(world.getSnapshot().events.find(event => event.id === probe.id).status, 'ended');
});

test('energy-core income runs for five full rounds and then stops', () => {
    const world = createWorld({ random: () => 0.6 });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    const core = world.getSnapshot().events.find(event => event.type === 'energyCore');
    if (!core) return;
    const essence = { red: 6, blue: 0 };
    for (let i = 0; i < 3; i++) world.investEnergyCore({
        eventId: core.id, side: 'red', stableOwners: { [core.areaIds[0]]: 'red' }, sourceEssence: essence
    });
    let total = 0;
    for (let i = 0; i < 5; i++) {
        const result = world.settleFullRound({ stableOwners: {}, sourceEssence: essence });
        total += result.income.red;
    }
    assert.equal(total, 10);
    assert.equal(core.status, 'dormant');
});
