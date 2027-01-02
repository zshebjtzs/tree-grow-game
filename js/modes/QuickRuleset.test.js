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
    if (state.quickState) state.quickState.phase = 'open';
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
    assert.equal(runtime.rulesVersion, 2);
    assert.equal(runtime.getInitialRootCount(), 2);
});

test('legacy fortress helper remains available for v1 replay validation', () => {
    assert.equal(getQuickFortressLimit(2), 0);
    assert.equal(getQuickFortressLimit(10), 1);
    assert.equal(getQuickFortressLimit(40), 2);
    assert.equal(getQuickFortressLimit(100), 3);
    assert.throws(() => getQuickFortressLimit(0), TypeError);
});

test('Quick configuration rejects values outside the map-derived range', () => {
    assert.equal(createRuleset(2, 10).maxFortresses, 1);
    assert.equal(createRuleset(-1, 20).maxFortresses, 1);
    assert.throws(() => new QuickRuleset({ mapManager: { adjacency } }), TypeError);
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
    state.addNode(null, 0, 0, 11, 'blue');
    assert.equal(ruleset.canGrow(state, candidate.branch, 11).allowed, false, 'attacks cannot bypass the fortress cap');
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

test('Quick v2 fixes the fortress capacity at one per side', () => {
    const ruleset = createRuleset(1);
    const state = ruleset.createInitialState();
    const { branch } = addDegreeThreeBranch(state);
    state.addNode(branch.id, 0, 0, 5, 'red');
    assert.equal(ruleset.maxFortresses, 1);
    assert.equal(ruleset.getFortressCount(state, 'red'), 1);
});

test('Classic rules remain unchanged by Quick-specific restrictions', () => {
    const quickState = new GameState();
    const { branch } = addDegreeThreeBranch(quickState);
    quickState.addNode(branch.id, 0, 0, 5, 'red');
    quickState.currentTurn = 'red';
    const classic = new ClassicRuleset({ mapManager: { adjacency } });

    assert.equal(classic.canGrow(quickState, branch, 6).allowed, true);
});

test('new Quick matches default to 1.1 while explicit 1.0 retains the historical state shape', () => {
    const latest = createRuleset().createInitialState().quickState;
    const legacy = new QuickRuleset({
        mapManager: { adjacency, areas: mapAreas },
        rulesetVersion: '1.0'
    }).createInitialState().quickState;
    assert.equal(latest.rulesetVersion, '1.1');
    assert.equal(latest.extensions.prune, true);
    assert.equal(latest.extensions.overdraft, true);
    assert.equal(legacy.rulesetVersion, undefined);
    assert.equal(legacy.debt, undefined);
});

test('Quick 1.1 growth can borrow the exact shortfall and still permits free attacks while debt is outstanding', () => {
    const ruleset = createRuleset();
    const state = ruleset.createInitialState();
    state.quickState.phase = 'open';
    state.currentTurn = 'red';
    const root = state.addNode(null, 0, 0, 1, 'red');
    state.quickState.budgets.red.current = 3;
    state.quickState.ledger.red.currentBudget = 3;
    const growth = ruleset.executeGrowthAction({
        gameState: state, mapAreas, parentNodeId: root.id,
        targetAreaId: 6, owner: 'red'
    });
    assert.equal(growth.ok, true);
    assert.equal(state.quickState.debt.red, 3);
    assert.equal(state.quickState.budgets.red.current, 0);
    assert.equal(state.quickState.ledger.red.grossSpent, 6);
    const defender = state.addNode(null, 0, 0, 7, 'blue');
    const attack = ruleset.canGrow(state, growth.node, defender.areaId);
    assert.equal(attack.allowed, true);
    assert.equal(attack.budgetCost, 0);
    assert.equal(ruleset.canGrow(state, growth.node, 8).allowed, false);
});
