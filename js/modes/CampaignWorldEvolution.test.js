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

test('world phase transitions are previewed one full round before they occur', () => {
    const world = createWorld({
        eventChance: { awakening: 0, active: 0, turmoil: 0 },
        phaseDurations: { awakening: 2, active: 3, turmoil: 4 }
    });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    assert.equal(world.getSnapshot().phase, 'awakening');
    assert.deepEqual(world.getSnapshot().phasePreview, {
        phase: 'active', label: '活跃期', dueRound: 2
    });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    assert.equal(world.getSnapshot().phase, 'active');
    assert.equal(world.getSnapshot().phasePreview, null);
});

test('preview precedes event creation by one full round', () => {
    const world = createWorld({ random: () => 0.99 });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    const preview = world.getSnapshot().preview;
    assert.ok(preview);
    assert.equal(preview.dueRound, 2);
    assert.equal(world.getSnapshot().events.length, 0);
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    assert.equal(world.getSnapshot().events.length, 1);
});

test('energy cores discovered during awakening remain silent until the active phase', () => {
    const world = createWorld({
        random: () => 0.99,
        phaseDurations: { awakening: 3, active: 2, turmoil: 4 }
    });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    assert.equal(world.getSnapshot().preview.type, 'energyCore');
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    const core = world.getSnapshot().events.find(event => event.type === 'energyCore');
    assert.ok(core);
    assert.equal(core.status, 'silent');
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    assert.equal(world.getSnapshot().phase, 'active');
    assert.equal(world.getSnapshot().events.find(event => event.id === core.id).status, 'preparing');
});

test('energy core requires stable control and two-source investment per progress', () => {
    const world = createWorld({ random: () => 0.6 });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    const preview = world.getSnapshot().preview;
    assert.ok(preview);
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    const core = world.getSnapshot().events.find(event => event.type === 'energyCore');
    assert.ok(core, 'deterministic random source should schedule an energy core');
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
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
    const pending = world.getSnapshot().events.find(event => event.id === core.id);
    assert.equal(pending.status, 'available');
    assert.equal(pending.activationPending, true);
    world.settleFullRound({
        stableOwners: { [core.areaIds[0]]: 'red' },
        sourceEssence: essence
    });
    assert.equal(world.getSnapshot().events.find(event => event.id === core.id).status, 'running');
});

test('crystallization blocks growth only in its current area set and logs lifecycle changes', () => {
    const world = createWorld({ random: () => 0.99 });
    for (let index = 0; index < 3; index++) world.settleFullRound({
        stableOwners: {}, sourceEssence: { red: 0, blue: 0 }
    });
    const crystal = world.getSnapshot().events.find(event => event.type === 'crystallization');
    assert.ok(crystal, 'deterministic random source should schedule crystallization');
    for (const id of crystal.areaIds) assert.equal(world.isAreaGrowthBlocked(id), true);
    assert.ok(world.getSnapshot().eventLog.some(entry => entry.type === 'spawned'));
});

test('event income is separate from base economy and never exceeds depleted geode stock', () => {
    const world = createWorld({ random: () => 0.01 });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    const geode = world.getSnapshot().events.find(event => event.type === 'geode');
    assert.ok(geode, 'deterministic random source should schedule a geode');
    const stable = Object.fromEntries(geode.areaIds.map((id, index) => [id, index % 2 ? 'blue' : 'red']));
    const sourceEssence = { red: 0, blue: 0 };
    const before = world.getSnapshot().events.find(event => event.id === geode.id);
    let stockDuringIncome = null;
    const result = world.settleFullRound({
        stableOwners: stable,
        sourceEssence,
        onIncome: income => {
            stockDuringIncome = world.getSnapshot().events.find(event => event.id === geode.id).stockByArea;
            sourceEssence.red += income.red;
            sourceEssence.blue += income.blue;
        }
    });
    assert.ok(result.income.red + result.income.blue <= geode.areaIds.length);
    assert.equal(sourceEssence.red, result.income.red);
    assert.equal(sourceEssence.blue, result.income.blue);
    assert.ok(before.stockByArea);
    for (const areaId of geode.areaIds) {
        assert.equal(stockDuringIncome[areaId], 4);
        assert.equal(world.getSnapshot().events.find(event => event.id === geode.id).stockByArea[areaId], 3);
    }
});

test('probe recovery requires stable control and grants a one-time net reward', () => {
    const world = createWorld({ random: () => 0.4 });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    const probe = world.getSnapshot().events.find(event => event.type === 'probe');
    assert.ok(probe, 'deterministic random source should schedule a probe');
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

test('probe recovery grants candidate-area intel for the next unannounced event preview', () => {
    const world = createWorld({ random: () => 0.4 });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    const probe = world.getSnapshot().events.find(event => event.type === 'probe');
    assert.ok(probe);
    const essence = { red: 2, blue: 0 };
    const recovered = world.recoverProbe({
        eventId: probe.id, side: 'red', stableOwners: { [probe.areaIds[0]]: 'red' }, sourceEssence: essence
    });
    assert.equal(recovered.ok, true);
    world.settleFullRound({ stableOwners: {}, sourceEssence: essence });
    const preview = world.getSnapshot().preview;
    assert.ok(preview);
    assert.deepEqual(preview.candidateAreaIds, []);
    assert.ok(preview.intelBySide.red.length > 0);
    assert.equal(preview.intelBySide.blue.length, 0);
});

test('simultaneous energy-core thresholds are resolved by final stable control', () => {
    const world = createWorld({ random: () => 0.6 });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    const core = world.getSnapshot().events.find(event => event.type === 'energyCore');
    assert.ok(core);
    const essence = { red: 6, blue: 6 };
    for (let index = 0; index < 3; index++) {
        assert.equal(world.investEnergyCore({
            eventId: core.id, side: 'red',
            stableOwners: { [core.areaIds[0]]: 'red' }, sourceEssence: essence
        }).ok, true);
    }
    for (let index = 0; index < 3; index++) {
        assert.equal(world.investEnergyCore({
            eventId: core.id, side: 'blue',
            stableOwners: { [core.areaIds[0]]: 'blue' }, sourceEssence: essence
        }).ok, true);
    }
    world.settleFullRound({ stableOwners: {}, sourceEssence: essence });
    let snapshot = world.getSnapshot().events.find(event => event.id === core.id);
    assert.equal(snapshot.status, 'available');
    assert.equal(snapshot.activationPending, true);
    world.settleFullRound({
        stableOwners: { [core.areaIds[0]]: 'blue' },
        sourceEssence: essence
    });
    snapshot = world.getSnapshot().events.find(event => event.id === core.id);
    assert.equal(snapshot.status, 'running');
    assert.equal(snapshot.owner, 'blue');
});

test('energy-core income runs for five full rounds and then stops', () => {
    const world = createWorld({ random: () => 0.6 });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    const core = world.getSnapshot().events.find(event => event.type === 'energyCore');
    assert.ok(core, 'deterministic random source should schedule an energy core');
    world.settleFullRound({ stableOwners: {}, sourceEssence: { red: 0, blue: 0 } });
    const essence = { red: 6, blue: 0 };
    for (let i = 0; i < 3; i++) world.investEnergyCore({
        eventId: core.id, side: 'red', stableOwners: { [core.areaIds[0]]: 'red' }, sourceEssence: essence
    });
    world.settleFullRound({
        stableOwners: { [core.areaIds[0]]: 'red' },
        sourceEssence: essence
    });
    let total = 0;
    for (let i = 0; i < 5; i++) {
        const result = world.settleFullRound({
            stableOwners: { [core.areaIds[0]]: 'red' },
            sourceEssence: essence
        });
        total += result.income.red;
    }
    assert.equal(total, 10);
    assert.equal(world.getSnapshot().events.find(event => event.id === core.id).status, 'dormant');
});
