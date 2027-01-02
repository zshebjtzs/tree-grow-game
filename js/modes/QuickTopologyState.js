import { createQuickExtensionState, normalizeQuickExtensions } from './QuickExtensionSystem.js';

export const QUICK_RULES_VERSION = 2;
export const QUICK_DEFAULTS = Object.freeze({
    rootCount: 2, fortressLimit: 1, beaconCount: 3,
    beaconRounds: Object.freeze([4, 10, 16]), beaconDurationRounds: 4,
    beaconScore: 1, beaconReward: 12, beaconExpiryPenalty: 4,
    targetScore: 3, suddenDeathMaxRounds: 6, suddenDeathBudgetDecay: 2
});
export function getQuickBudgetConfig(areaCount) {
    if (!Number.isSafeInteger(areaCount) || areaCount < 1) throw new TypeError('Quick areaCount must be a positive safe integer');
    return Object.freeze({ initial: Math.floor(1.875 * areaCount), maximum: Math.floor(2.5 * areaCount) });
}
export function createQuickTopologyState(areaCount, beaconCandidates = [], extensions = {}, rulesetVersion = '1.1') {
    const budget = getQuickBudgetConfig(areaCount);
    if (!Array.isArray(beaconCandidates) || beaconCandidates.length !== 3 ||
        beaconCandidates.some(id => !Number.isSafeInteger(id) || id < 1) || new Set(beaconCandidates).size !== 3) {
        throw new TypeError('Quick beacon candidates must contain three unique positive area IDs');
    }
    const beacons = beaconCandidates.map((areaId, index) => ({
        id: index + 1, areaId, activationRound: QUICK_DEFAULTS.beaconRounds[index],
        durationRounds: 4, status: 'scheduled', startedRound: null, expiresRound: null,
        progressOwner: null, stableRounds: 0, capturedBy: null,
        linkedBy: null, linkTurn: null, stabilizeAtTurn: null, capturedTurn: null
    }));
    const makeBudget = () => ({ current: budget.initial, maximum: budget.maximum, spent: 0, gained: 0, peak: budget.initial });
    return {
        version: 2,
        ...(rulesetVersion === '1.1' ? {
            rulesetVersion: '1.1', turnSequence: 0,
            ...createQuickExtensionState({ extensions: normalizeQuickExtensions(extensions), initialBudget: budget.initial, budgetCap: budget.maximum })
        } : {}),
        phase: 'deploy', round: 1, ply: 0,
        budgets: { red: makeBudget(), blue: makeBudget() }, beacons,
        beaconScore: { red: 0, blue: 0 }, suddenDeathRounds: 0,
        statistics: {
            growths: { red: 0, blue: 0 }, attacks: { red: 0, blue: 0 },
            destroyedNodes: { red: 0, blue: 0 }, fortressCreations: { red: 0, blue: 0 },
            beaconsCaptured: { red: 0, blue: 0 }, beaconsExpired: 0,
            terminalRootReward: { red: 0, blue: 0 },
            budgetSpent: { red: 0, blue: 0 }, budgetGained: { red: 0, blue: 0 }
        }, eventLog: [], result: null
    };
}
export function validateQuickTopologyState(state, areaCount) {
    if (!state || state.version !== 2 || !['deploy','open','beacon_window','sudden_death','settled'].includes(state.phase) ||
        !Number.isSafeInteger(state.round) || state.round < 1 || !Number.isSafeInteger(state.ply) || state.ply < 0 ||
        !state.budgets || !state.beaconScore || !Array.isArray(state.beacons) || state.beacons.length !== 3 ||
        !state.statistics || !Array.isArray(state.eventLog)) throw new TypeError('Quick v2 topology state is malformed');
    if (state.rulesetVersion !== undefined && state.rulesetVersion !== '1.1') {
        throw new TypeError('Quick rulesetVersion is unsupported');
    }
    if (state.rulesetVersion === '1.1') {
        if (!state.extensions || !state.debt || !state.ledger || !state.turnActions ||
            !Array.isArray(state.prunedNodes) || !Array.isArray(state.unstableEdges) ||
            !Array.isArray(state.relays)) throw new TypeError('Quick 1.1 extension state is malformed');
        normalizeQuickExtensions(state.extensions);
        for (const side of ['red', 'blue']) {
            if (!Number.isSafeInteger(state.debt[side]) || state.debt[side] < 0 || state.debt[side] > 6 ||
                typeof state.debt.used?.[side] !== 'boolean' ||
                !state.ledger[side] || !Number.isSafeInteger(state.ledger[side].grossSpent) ||
                !Number.isSafeInteger(state.ledger[side].recovered) ||
                !Number.isSafeInteger(state.ledger[side].debtRemaining)) {
                throw new TypeError('Quick 1.1 debt or ledger state is invalid');
            }
        }
    }
    const limits = getQuickBudgetConfig(areaCount);
    for (const side of ['red','blue']) {
        const b = state.budgets[side];
        if (!b || !Number.isSafeInteger(b.current) || b.current < 0 || b.current > limits.maximum ||
            b.maximum !== limits.maximum || !Number.isSafeInteger(b.spent) || b.spent < 0 ||
            !Number.isSafeInteger(b.gained) || b.gained < 0 || !Number.isSafeInteger(b.peak) ||
            b.peak < b.current || b.peak > limits.maximum ||
            !Number.isSafeInteger(state.beaconScore[side]) || state.beaconScore[side] < 0 || state.beaconScore[side] > 3) {
            throw new TypeError('Quick v2 budget or score state is invalid');
        }
    }
    const ids = new Set();
    for (const beacon of state.beacons) {
        if (!beacon || !Number.isSafeInteger(beacon.id) || ids.has(beacon.id) ||
            !Number.isSafeInteger(beacon.areaId) || beacon.areaId < 1 || beacon.areaId > areaCount ||
            !['scheduled','active','linked','captured','expired'].includes(beacon.status) ||
            !Number.isSafeInteger(beacon.activationRound) || !Number.isSafeInteger(beacon.durationRounds) ||
            beacon.durationRounds < 1 || !Number.isSafeInteger(beacon.stableRounds) || beacon.stableRounds < 0 ||
            !(beacon.progressOwner === null || ['red','blue'].includes(beacon.progressOwner)) ||
            !(beacon.capturedBy === null || ['red','blue'].includes(beacon.capturedBy)) ||
            !(beacon.linkedBy === null || ['red','blue'].includes(beacon.linkedBy)) ||
            !(beacon.linkTurn === null || Number.isSafeInteger(beacon.linkTurn)) ||
            !(beacon.stabilizeAtTurn === null || Number.isSafeInteger(beacon.stabilizeAtTurn)) ||
            !(beacon.capturedTurn === null || Number.isSafeInteger(beacon.capturedTurn)) ||
            (beacon.status === 'linked' && (!beacon.linkedBy || !Number.isSafeInteger(beacon.stabilizeAtTurn)))) {
            throw new TypeError('Quick v2 beacon state is invalid');
        }
        ids.add(beacon.id);
    }
    if (!Number.isSafeInteger(state.suddenDeathRounds) || state.suddenDeathRounds < 0 || state.suddenDeathRounds > 6) {
        throw new TypeError('Quick v2 sudden-death state is invalid');
    }
    return state;
}
