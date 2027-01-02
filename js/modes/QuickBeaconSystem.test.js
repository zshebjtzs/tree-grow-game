import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { createQuickTopologyState } from './QuickTopologyState.js';
import { processQuickBeaconTurnEnd, refreshQuickBeaconControl, resolveQuickTiebreak } from './QuickBeaconSystem.js';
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

test('a linked beacon stabilizes before expiry when the owner starts the next turn', () => {
    const { game, quick } = fixture();
    processQuickBeaconTurnEnd(game, quick, 'red');
    quick.round = 8;
    quick.turnSequence = 3;
    game.currentTurn = 'red';

    const events = processQuickTurnStart({ gameState: game, quick, side: 'red' });

    assert.equal(quick.beacons[0].status, 'captured');
    assert.equal(quick.beacons[0].capturedBy, 'red');
    assert.equal(quick.beaconScore.red, 1);
    assert.equal(quick.statistics.beaconsExpired, 0);
    assert.ok(events.some(event => event.type === 'BEACON_STABILIZED'));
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
        ...quick.beacons[1], areaId: 3, status: 'active', startedRound: 4, expiresRound: 7
    };
    const events = processQuickBeaconTurnEnd(game, quick, 'red');
    assert.equal(quick.beacons[1].status, 'captured');
    assert.equal(quick.extensionStatistics.relayCaptures.red, 1);
    assert.equal(quick.relays[0].overloaded, true);
    assert.equal(quick.relays[0].overloadRemaining, 2);
    assert.ok(quick.relays.some(relay => relay.areaId === nextNode.areaId));
});

test('a linked beacon expires on the opponent turn and applies the additional linked penalty', () => {
    const { game, quick } = fixture();
    processQuickBeaconTurnEnd(game, quick, 'red');
    quick.round = 8;
    quick.turnSequence = 2;
    game.currentTurn = 'blue';
    processQuickTurnStart({ gameState: game, quick, side: 'blue' });
    assert.equal(quick.beacons[0].status, 'expired');
    assert.equal(quick.budgets.red.current, 39);
    assert.equal(quick.budgets.blue.current, 41);
    assert.equal(quick.statistics.beaconsExpired, 1);
});

test('Quick 1.1 sudden-death tiebreak uses budget then net-spend efficiency', () => {
    const { game, quick } = fixture();
    game.currentTurn = 'blue';
    const blueRoot = game.addNode(null, 10, 0, 24, 'blue');
    game.addNode(blueRoot.id, 11, 0, 23, 'blue');
    game.currentTurn = 'red';
    quick.phase = 'sudden_death';
    quick.suddenDeathRounds = 6;
    quick.beaconScore = { red: 1, blue: 1 };
    quick.budgets.red.current = 10;
    quick.budgets.blue.current = 10;
    quick.ledger.red.currentBudget = 10;
    quick.ledger.blue.currentBudget = 10;
    quick.ledger.red.grossSpent = 20;
    quick.ledger.red.recovered = 5;
    quick.ledger.blue.grossSpent = 30;
    quick.ledger.blue.recovered = 5;
    const result = resolveQuickTiebreak(game, quick);
    assert.equal(result.winner, 'red');
    assert.equal(result.reason, 'sudden_death_tiebreak');
    assert.equal(result.metrics.red.netSpent, 15);
    assert.equal(result.metrics.blue.netSpent, 25);
});

test('Quick 1.1 can disable budget tiebreak metrics independently', () => {
    const { game, quick } = fixture();
    game.currentTurn = 'blue';
    const blueRoot = game.addNode(null, 10, 0, 24, 'blue');
    game.addNode(blueRoot.id, 11, 0, 23, 'blue');
    game.currentTurn = 'red';
    quick.extensions = Object.freeze({ ...quick.extensions, budgetTiebreak: false });
    quick.budgets.red.current = 10;
    quick.budgets.blue.current = 9;
    const result = resolveQuickTiebreak(game, quick);
    assert.equal(result.winner, null);
    assert.equal(result.reason, 'sudden_death_draw');
});

test('Quick 1.1 compares remaining budget before net spending', () => {
    const { game, quick } = fixture();
    game.currentTurn = 'blue';
    const blueRoot = game.addNode(null, 10, 0, 24, 'blue');
    game.addNode(blueRoot.id, 11, 0, 23, 'blue');
    game.currentTurn = 'red';
    quick.budgets.red.current = 11;
    quick.budgets.blue.current = 10;
    quick.ledger.red.currentBudget = 11;
    quick.ledger.blue.currentBudget = 10;
    quick.ledger.red.grossSpent = 40;
    quick.ledger.red.recovered = 5;
    quick.ledger.blue.grossSpent = 20;
    quick.ledger.blue.recovered = 5;
    const result = resolveQuickTiebreak(game, quick);
    assert.equal(result.winner, 'red');
    assert.equal(result.metrics.red.netSpent, 35);
    assert.equal(result.metrics.blue.netSpent, 15);
});
