import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { getQuickBudgetConfig, createQuickTopologyState, validateQuickTopologyState } from './QuickTopologyState.js';
import { refreshQuickBeaconControl, selectQuickBeaconCandidates, settleQuickRound } from './QuickBeaconSystem.js';
import { QuickRuleset } from './QuickRuleset.js';

function gridMap(size = 24) {
    const areas = Array.from({ length: size }, (_, i) => ({ id: i + 1, center: [i % 6, Math.floor(i / 6)] }));
    const adjacency = Object.fromEntries(areas.map(area => [area.id, areas
        .filter(other => other.id !== area.id &&
            Math.abs(other.center[0] - area.center[0]) + Math.abs(other.center[1] - area.center[1]) === 1)
        .map(other => other.id)]));
    return { areas, adjacency };
}

test('Quick v2 derives the standard topology budgets from map size', () => {
    assert.deepEqual(getQuickBudgetConfig(24), { initial: 45, maximum: 60 });
    assert.deepEqual(getQuickBudgetConfig(32), { initial: 60, maximum: 80 });
    assert.deepEqual(getQuickBudgetConfig(40), { initial: 75, maximum: 100 });
});

test('beacon candidates are deterministic, unique, and spatially separated where possible', () => {
    const map = gridMap();
    const first = selectQuickBeaconCandidates(map, 3, 123);
    const second = selectQuickBeaconCandidates(map, 3, 123);
    assert.deepEqual(first, second);
    assert.equal(new Set(first).size, 3);
    for (let i = 0; i < first.length; i++) {
        for (let j = i + 1; j < first.length; j++) {
            assert.equal(map.adjacency[first[i]].includes(first[j]), false);
        }
    }
});

test('Quick topology state validates and survives GameState cloning and serialization', () => {
    const map = gridMap();
    const state = new GameState();
    state.quickState = createQuickTopologyState(24, [2, 12, 23]);
    validateQuickTopologyState(state.quickState, 24);
    assert.deepEqual(state.clone().quickState, state.quickState);
    assert.deepEqual(GameState.fromJSON(state.toJSON()).quickState, state.quickState);
    assert.throws(() => validateQuickTopologyState({ ...state.quickState, phase: 'unknown' }, 24), TypeError);
});

test('a beacon scores only after four complete rounds of continuous control', () => {
    const state = new GameState();
    state.quickState = createQuickTopologyState(24, [2, 12, 23]);
    const quick = state.quickState;
    quick.phase = 'beacon_window';
    quick.round = 4;
    Object.assign(quick.beacons[0], {
        status: 'active', startedRound: 4, expiresRound: 7
    });
    const root = state.addNode(null, 0, 0, 1, 'red');
    state.addNode(root.id, 1, 0, 2, 'red');
    for (let round = 4; round <= 7; round++) settleQuickRound(state, quick);
    assert.equal(quick.beaconScore.red, 1);
    assert.equal(quick.beacons[0].status, 'captured');
    assert.equal(quick.beacons[0].capturedBy, 'red');
    assert.equal(quick.budgets.red.current, 57);
});

test('an expired beacon penalizes both sides and never destroys nodes', () => {
    const state = new GameState();
    state.quickState = createQuickTopologyState(24, [2, 12, 23]);
    const quick = state.quickState;
    quick.phase = 'beacon_window';
    quick.round = 4;
    Object.assign(quick.beacons[0], { status: 'active', startedRound: 4, expiresRound: 7 });
    const root = state.addNode(null, 0, 0, 1, 'red');
    const node = state.addNode(root.id, 1, 0, 2, 'red');
    for (let round = 4; round <= 7; round++) {
        if (round === 6) state.deleteNodes([node.id]);
        settleQuickRound(state, quick);
    }
    assert.equal(quick.beacons[0].status, 'expired');
    assert.equal(quick.beaconScore.red, 0);
    assert.equal(quick.budgets.red.current, 41);
    assert.equal(quick.budgets.blue.current, 41);
});

test('four root placements finish deployment and initialize Quick v2 runtime state', () => {
    const map = gridMap();
    const ruleset = new QuickRuleset({ mapManager: map, seed: 9 });
    const state = ruleset.createInitialState();
    assert.equal(state.quickState.phase, 'deploy');
    ruleset.placeRootNode(state, 0, 0, 1, 'red');
    ruleset.placeRootNode(state, 1, 0, 2, 'red');
    ruleset.placeRootNode(state, 2, 0, 3, 'blue');
    ruleset.placeRootNode(state, 3, 0, 4, 'blue');
    assert.equal(state.quickState.phase, 'open');
    assert.equal(state.quickState.beacons.length, 3);
    const excluded = new Set([1, 2, 3, 4, ...map.adjacency[1], ...map.adjacency[2], ...map.adjacency[3], ...map.adjacency[4]]);
    assert.ok(state.quickState.beacons.every(beacon => !excluded.has(beacon.areaId)));
    assert.equal(ruleset.rulesVersion, 2);
});

test('ordinary growth spends six budget while attacks are free', () => {
    const map = gridMap();
    const ruleset = new QuickRuleset({ mapManager: map });
    const state = ruleset.createInitialState();
    const red = ruleset.placeRootNode(state, 0, 0, 1, 'red');
    ruleset.placeRootNode(state, 1, 0, 20, 'red');
    const blue = ruleset.placeRootNode(state, 2, 0, 8, 'blue');
    state.currentTurn = 'blue';
    const blueChild = state.addNode(blue.id, 0, 1, 7, 'blue');
    state.currentTurn = 'red';
    ruleset.placeRootNode(state, 4, 0, 21, 'blue');
    const before = state.quickState.budgets.red.current;
    const growth = ruleset.executeGrowthAction({
        gameState: state, mapAreas: map.areas, parentNodeId: red.id,
        targetAreaId: 7, owner: 'red', enemyBaseId: 8
    });
    assert.equal(growth.ok, true);
    assert.equal(growth.action.isAttack, true);
    assert.equal(state.quickState.budgets.red.current, before);
    assert.equal(state.quickState.statistics.attacks.red, 1);
    assert.ok(blueChild);
});

test('beacon control loss resets the continuous-control owner', () => {
    const state = new GameState();
    state.quickState = createQuickTopologyState(24, [2, 12, 23]);
    const quick = state.quickState;
    quick.phase = 'beacon_window';
    quick.round = 4;
    Object.assign(quick.beacons[0], { status: 'active', startedRound: 4, expiresRound: 7 });
    const root = state.addNode(null, 0, 0, 1, 'red');
    const node = state.addNode(root.id, 1, 0, 2, 'red');
    refreshQuickBeaconControl(state, quick);
    assert.equal(quick.beacons[0].progressOwner, 'red');
    state.deleteNodes([node.id]);
    refreshQuickBeaconControl(state, quick);
    assert.equal(quick.beacons[0].progressOwner, null);
    assert.equal(quick.beacons[0].stableRounds, 0);
});

test('combat rewards ordinary nodes, while root destruction is recorded only as terminal reward', () => {
    const map = gridMap();
    const ruleset = new QuickRuleset({ mapManager: map });
    const state = ruleset.createInitialState();
    const redRoot = ruleset.placeRootNode(state, 0, 0, 1, 'red');
    state.currentTurn = 'blue';
    const blueRoot = ruleset.placeRootNode(state, 1, 0, 8, 'blue');
    const blueChild = state.addNode(blueRoot.id, 0, 1, 7, 'blue');
    state.currentTurn = 'red';
    const before = state.quickState.budgets.red.current;
    ruleset.applyCombatResult(state, { nodesToDelete: [blueChild.id], protectedRootIds: [], freezeTargetId: null });
    assert.equal(state.quickState.budgets.red.current, before + 4);
    assert.equal(state.quickState.statistics.destroyedNodes.red, 1);

    state.currentTurn = 'blue';
    const blueRootAgain = state.addNode(null, 2, 0, 9, 'blue');
    const blueDescendant = state.addNode(blueRootAgain.id, 3, 0, 10, 'blue');
    state.currentTurn = 'red';
    const beforeTerminal = state.quickState.budgets.red.current;
    ruleset.applyCombatResult(state, {
        nodesToDelete: [blueRootAgain.id, blueDescendant.id],
        protectedRootIds: [], freezeTargetId: null
    });
    assert.equal(state.quickState.budgets.red.current, beforeTerminal);
    assert.equal(state.quickState.statistics.terminalRootReward.red, 10);
    assert.ok(redRoot);
});

test('sudden death decays both budgets for six full rounds and settles deterministically', () => {
    const state = new GameState();
    state.quickState = createQuickTopologyState(24, [2, 12, 23]);
    state.quickState.phase = 'sudden_death';
    state.quickState.round = 20;
    for (const beacon of state.quickState.beacons) beacon.status = 'expired';
    state.addNode(null, 0, 0, 1, 'red');
    state.currentTurn = 'blue';
    state.addNode(null, 0, 0, 24, 'blue');
    for (let i = 0; i < 6; i++) settleQuickRound(state, state.quickState);
    assert.equal(state.quickState.phase, 'settled');
    assert.equal(state.quickState.suddenDeathRounds, 6);
    assert.equal(state.quickState.budgets.red.current, 33);
    assert.equal(state.quickState.budgets.blue.current, 33);
    assert.deepEqual(state.quickState.result, {
        winner: null, reason: 'sudden_death_draw',
        metrics: {
            red: { score: 0, roots: 1, areas: 1, nodes: 1 },
            blue: { score: 0, roots: 1, areas: 1, nodes: 1 }
        }
    });
});
