import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { createQuickTopologyState } from './QuickTopologyState.js';
import { processQuickBeaconTurnEnd, refreshQuickBeaconControl } from './QuickBeaconSystem.js';
import { processQuickTurnStart } from './QuickExtensionSystem.js';

function fixture() {
    const game = new GameState();
    const quick = createQuickTopologyState(24, [2, 12, 23], {}, '1.1');
    game.quickState = quick;
    game.currentTurn = 'red';
    quick.phase = 'beacon_window';
    quick.round = 4;
    quick.turnSequence = 1;
    quick.beacons[0] = {
        ...quick.beacons[0], status: 'active', startedRound: 4, expiresRound: 7
    };
    const root = game.addNode(null, 0, 0, 1, 'red');
    const relayNode = game.addNode(root.id, 1, 0, 2, 'red');
    return { game, quick, root, relayNode };
}

test('Quick 1.1 requires one opponent turn before ordinary beacon stabilization', () => {
    const { game, quick } = fixture();
    const linked = processQuickBeaconTurnEnd(game, quick, 'red');
    assert.equal(linked[0].type, 'BEACON_LINKED');
    assert.equal(quick.beacons[0].status, 'linked');
    assert.equal(quick.beacons[0].stabilizeAtTurn, 3);

    quick.turnSequence = 2;
    processQuickTurnStart({ gameState: game, quick, side: 'blue' });
    assert.equal(quick.beacons[0].status, 'linked');
    assert.equal(quick.beaconScore.red, 0);

    quick.turnSequence = 3;
    processQuickTurnStart({ gameState: game, quick, side: 'red' });
    assert.equal(quick.beacons[0].status, 'captured');
    assert.equal(quick.beaconScore.red, 1);
    assert.equal(quick.extensionStatistics.stabilized.red, 1);
    assert.equal(quick.relays.length, 1);
});

test('a broken reliable chain immediately releases a linked beacon', () => {
    const { game, quick, root, relayNode } = fixture();
    processQuickBeaconTurnEnd(game, quick, 'red');
    quick.unstableEdges.push({
        edgeId: root.id + ':' + relayNode.id,
        parentId: root.id, childId: relayNode.id, owner: 'blue', remainingTurns: 2
    });
    const changes = refreshQuickBeaconControl(game, quick);
    assert.equal(quick.beacons[0].status, 'active');
    assert.equal(quick.beacons[0].linkedBy, null);
    assert.ok(changes.some(event => event.type === 'BEACON_LINK_BROKEN'));
});

test('a valid relay accelerates capture and becomes overloaded', () => {
    const { game, quick, relayNode } = fixture();
    processQuickBeaconTurnEnd(game, quick, 'red');
    quick.turnSequence = 3;
    processQuickTurnStart({ gameState: game, quick, side: 'red' });
    assert.equal(quick.beacons[0].status, 'captured');

    const nextNode = game.addNode(relayNode.id, 2, 0, 3, 'red');
    quick.beacons[1] = {
        ...quick.beacons[1], status: 'active', startedRound: 4, expiresRound: 7
    };
    const events = processQuickBeaconTurnEnd(game, quick, 'red');
    assert.equal(quick.beacons[1].status, 'captured');
    assert.equal(quick.extensionStatistics.relayCaptures.red, 1);
    assert.equal(quick.relays[0].overloaded, true);
    assert.equal(quick.relays[0].overloadRemaining, 2);
    assert.ok(quick.relays.some(relay => relay.areaId === nextNode.areaId));
});

test('an un-stabilized link that reaches expiry receives the additional linked penalty', () => {
    const { game, quick } = fixture();
    processQuickBeaconTurnEnd(game, quick, 'red');
    quick.round = 8;
    quick.turnSequence = 3;
    processQuickTurnStart({ gameState: game, quick, side: 'red' });
    assert.equal(quick.beacons[0].status, 'expired');
    assert.equal(quick.budgets.red.current, 39);
    assert.equal(quick.budgets.blue.current, 41);
    assert.equal(quick.statistics.beaconsExpired, 1);
});
