import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../game/GameState.js';
import { ClassicRuleset } from './ClassicRuleset.js';
import { QuickRuleset, QUICK_RULESET, getQuickFortressLimit } from './QuickRuleset.js';
import { RulesetRegistry } from './RulesetRegistry.js';

const adjacency = Object.fromEntries(
    Array.from({ length: 20 }, (_, index) => [
        index + 1,
        Array.from({ length: 20 }, (_, neighbor) => neighbor + 1)
            .filter(areaId => areaId !== index + 1)
    ])
);
const mapAreas = Array.from({ length: 20 }, (_, index) => ({
    id: index + 1,
    center: [index * 10, 0]
}));

function createRuleset(maxFortresses = 1, areaCount = 20) {
    return new QuickRuleset({
        mapManager: { adjacency, areas: mapAreas.slice(0, areaCount) },
        maxFortresses
    });
}

function addDegreeThreeBranch(state, owner = 'red', areaOffset = 0) {
    state.currentTurn = owner;
    const root = state.addNode(null, 0, 0, 1 + areaOffset, owner);
    const branch = state.addNode(root.id, 0, 0, 2 + areaOffset, owner);
    state.addNode(branch.id, 0, 0, 3 + areaOffset, owner);
    state.addNode(branch.id, 0, 0, 4 + areaOffset, owner);
    return { root, branch };
}

test('Quick ruleset is independently registered and declares two initial roots', () => {
    const registry = new RulesetRegistry();
    registry.register(QUICK_RULESET);
    const runtime = registry.create('quick', {
        mapManager: { adjacency, areas: mapAreas },
        maxFortresses: 1
    });
    assert.equal(runtime.id, 'quick');
    assert.equal(runtime.rulesVersion, 1);
    assert.equal(runtime.getInitialRootCount(), 2);
});

test('fortress upper limit follows floor(sqrt(N / 10))', () => {
    assert.equal(getQuickFortressLimit(2), 0);
    assert.equal(getQuickFortressLimit(10), 1);
    assert.equal(getQuickFortressLimit(40), 2);
    assert.equal(getQuickFortressLimit(100), 3);
    assert.throws(() => getQuickFortressLimit(0), TypeError);
});

test('Quick configuration rejects values outside the map-derived range', () => {
    assert.throws(() => createRuleset(2, 10), RangeError);
    assert.throws(() => createRuleset(-1, 20), RangeError);
    assert.throws(() => new QuickRuleset({
        mapManager: { adjacency },
        maxFortresses: 0
    }), TypeError);
});

test('each side can place at most two roots', () => {
    const ruleset = createRuleset();
    const state = ruleset.createInitialState();
    assert.ok(ruleset.placeRootNode(state, 0, 0, 1, 'red'));
    assert.ok(ruleset.placeRootNode(state, 0, 0, 2, 'red'));
    assert.equal(ruleset.placeRootNode(state, 0, 0, 3, 'red'), null);
    assert.ok(ruleset.placeRootNode(state, 0, 0, 4, 'blue'));
    assert.ok(ruleset.placeRootNode(state, 0, 0, 5, 'blue'));
    assert.equal(ruleset.placeRootNode(state, 0, 0, 6, 'blue'), null);
});

test('a degree-three ordinary branch can form a fortress below its side limit', () => {
    const ruleset = createRuleset(1);
    const state = ruleset.createInitialState();
    const { branch } = addDegreeThreeBranch(state);
    const result = ruleset.executeGrowthAction({
        gameState: state, mapAreas, parentNodeId: branch.id,
        targetAreaId: 5, owner: 'red'
    });
    assert.equal(result.ok, true);
    assert.equal(branch.getDegree(), 4);
    assert.equal(ruleset.getFortressCount(state, 'red'), 1);
});

test('fortress limit is per side and is not shared between players', () => {
    const ruleset = createRuleset(1);
    const state = ruleset.createInitialState();
    const red = addDegreeThreeBranch(state, 'red', 0);
    state.addNode(red.branch.id, 0, 0, 5, 'red');
    const blue = addDegreeThreeBranch(state, 'blue', 5);

    state.currentTurn = 'blue';
    assert.equal(ruleset.getFortressCount(state, 'red'), 1);
    assert.equal(ruleset.getFortressCount(state, 'blue'), 0);
    const result = ruleset.executeGrowthAction({
        gameState: state, mapAreas, parentNodeId: blue.branch.id,
        targetAreaId: 10, owner: 'blue'
    });
    assert.equal(result.ok, true);
    assert.equal(ruleset.getFortressCount(state, 'blue'), 1);
});

test('at the limit, only growth that would create another fortress is blocked', () => {
    const ruleset = createRuleset(1);
    const state = ruleset.createInitialState();
    const existing = addDegreeThreeBranch(state);
    state.addNode(existing.branch.id, 0, 0, 5, 'red');
    const candidate = addDegreeThreeBranch(state, 'red', 5);
    state.currentTurn = 'red';

    assert.equal(ruleset.getFortressCount(state, 'red'), 1);
    assert.equal(ruleset.canGrow(state, candidate.branch, 11).allowed, false);
    const ordinaryParent = state.getNode(candidate.branch.childrenIds[0]);
    state.addNode(ordinaryParent.id, 0, 0, 12, 'red');
    assert.equal(ordinaryParent.getDegree(), 2);
    assert.equal(ruleset.canGrow(state, ordinaryParent, 13).allowed, true);
});

test('destroying a fortress connection immediately releases its slot', () => {
    const ruleset = createRuleset(1);
    const state = ruleset.createInitialState();
    const fortressCandidate = addDegreeThreeBranch(state);
    const removedConnection = state.addNode(fortressCandidate.branch.id, 0, 0, 5, 'red');
    const nextCandidate = addDegreeThreeBranch(state, 'red', 5);
    state.currentTurn = 'red';

    assert.equal(fortressCandidate.branch.getDegree(), 4);
    assert.equal(ruleset.canGrow(state, nextCandidate.branch, 11).allowed, false);
    state.deleteNodes([removedConnection.id]);
    assert.equal(fortressCandidate.branch.getDegree(), 3);
    assert.equal(ruleset.getFortressCount(state, 'red'), 0);
    assert.equal(ruleset.canGrow(state, nextCandidate.branch, 11).allowed, true);
});

test('a fortress node cannot be used as a growth origin', () => {
    const ruleset = createRuleset(1);
    const state = ruleset.createInitialState();
    const { branch } = addDegreeThreeBranch(state);
    state.addNode(branch.id, 0, 0, 5, 'red');
    state.currentTurn = 'red';

    assert.equal(ruleset.canGrow(state, branch, 6).allowed, false);
    assert.deepEqual(ruleset.getLegalGrowthAreas(state, branch, [6]), []);
});

test('zero fortress capacity blocks fortress creation but leaves ordinary growth available', () => {
    const ruleset = createRuleset(0);
    const state = ruleset.createInitialState();
    const { root, branch } = addDegreeThreeBranch(state);

    assert.equal(ruleset.canGrow(state, branch, 5).allowed, false);
    const ordinaryParent = state.getNode(branch.childrenIds[0]);
    state.addNode(ordinaryParent.id, 0, 0, 6, 'red');
    assert.equal(ordinaryParent.getDegree(), 2);
    assert.equal(ruleset.canGrow(state, ordinaryParent, 7).allowed, true);
});

test('Classic rules remain unchanged by Quick-specific restrictions', () => {
    const quickState = new GameState();
    const { branch } = addDegreeThreeBranch(quickState);
    quickState.addNode(branch.id, 0, 0, 5, 'red');
    quickState.currentTurn = 'red';
    const classic = new ClassicRuleset({ mapManager: { adjacency } });

    assert.equal(classic.canGrow(quickState, branch, 6).allowed, true);
});
