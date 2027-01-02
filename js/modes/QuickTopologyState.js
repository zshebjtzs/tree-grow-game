import { createQuickExtensionState, normalizeQuickExtensions, QUICK_EXTENSION_DEFAULTS } from './QuickExtensionSystem.js';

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
export function createQuickTopologyState(areaCount, beaconCandidates = [], extensions = {}, rulesetVersion = '1.0') {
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
    if (state.rulesetVersion === '1.1') {
        if (!Number.isSafeInteger(state.turnSequence) || state.turnSequence < 0 ||
            (state.suddenDeathDecayPending !== undefined && typeof state.suddenDeathDecayPending !== 'boolean')) {
            throw new TypeError('Quick 1.1 turn sequence is invalid');
        }
        for (const side of ['red', 'blue']) {
            const ledger = state.ledger[side];
            const stats = state.extensionStatistics;
            if (!ledger || ![
                ledger.initialBudget, ledger.budgetCap, ledger.currentBudget,
                ledger.grossSpent, ledger.borrowedTotal, ledger.debtRemaining,
                ledger.recovered, ledger.repaidTotal
            ].every(value => Number.isSafeInteger(value) && value >= 0) ||
                ledger.initialBudget !== limits.initial || ledger.budgetCap !== limits.maximum ||
                ledger.currentBudget !== state.budgets[side].current ||
                ledger.grossSpent !== state.budgets[side].spent ||
                ledger.recovered !== state.budgets[side].gained ||
                ledger.debtRemaining !== state.debt[side] ||
                ledger.debtRemaining !== ledger.borrowedTotal - ledger.repaidTotal ||
                ledger.borrowedTotal > 6 || ledger.repaidTotal > ledger.borrowedTotal ||
                state.debt.used[side] !== (ledger.borrowedTotal > 0) ||
                !stats || ![
                    stats.prunes?.[side], stats.recovered?.[side], stats.borrowed?.[side],
                    stats.debtPeak?.[side], stats.cuts?.[side], stats.stabilized?.[side],
                    stats.relayCaptures?.[side], stats.linksBroken?.[side]
                ].every(value => Number.isSafeInteger(value) && value >= 0) ||
                stats.borrowed[side] !== ledger.borrowedTotal ||
                stats.recovered[side] !== ledger.recovered ||
                stats.debtPeak[side] > 6 ||
                typeof state.turnActions.pruneUsed?.[side] !== 'boolean' ||
                typeof state.turnActions.cutUsed?.[side] !== 'boolean') {
                throw new TypeError('Quick 1.1 budget ledger or extension statistics are invalid');
            }
        }
        const prunedIds = new Set();
        for (const item of state.prunedNodes) {
            if (!item || !Number.isSafeInteger(item.nodeId) || !Number.isSafeInteger(item.parentId) ||
                !Number.isSafeInteger(item.areaId) || !['red', 'blue'].includes(item.owner) ||
                ![1, 2].includes(item.remainingTurns) || prunedIds.has(item.nodeId)) {
                throw new TypeError('Quick 1.1 pruned-node state is invalid');
            }
            prunedIds.add(item.nodeId);
        }
        const unstableIds = new Set();
        for (const item of state.unstableEdges) {
            const edgeId = item && `${item.parentId}:${item.childId}`;
            if (!item || !Number.isSafeInteger(item.parentId) || !Number.isSafeInteger(item.childId) ||
                !['red', 'blue'].includes(item.owner) || ![1, 2].includes(item.remainingTurns) ||
                item.edgeId !== edgeId || unstableIds.has(edgeId)) {
                throw new TypeError('Quick 1.1 unstable-edge state is invalid');
            }
            unstableIds.add(edgeId);
        }
        for (const relay of state.relays) {
            if (!relay || !Number.isSafeInteger(relay.beaconId) || !Number.isSafeInteger(relay.areaId) ||
                !['red', 'blue'].includes(relay.owner) || typeof relay.overloaded !== 'boolean' ||
                ![0, 1, 2].includes(relay.overloadRemaining) ||
                relay.overloaded !== (relay.overloadRemaining > 0)) {
                throw new TypeError('Quick 1.1 relay state is invalid');
            }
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
            !([undefined, null].includes(beacon.linkedBy) || ['red','blue'].includes(beacon.linkedBy)) ||
            !([undefined, null].includes(beacon.linkTurn) || Number.isSafeInteger(beacon.linkTurn)) ||
            !([undefined, null].includes(beacon.stabilizeAtTurn) || Number.isSafeInteger(beacon.stabilizeAtTurn)) ||
            !([undefined, null].includes(beacon.capturedTurn) || Number.isSafeInteger(beacon.capturedTurn)) ||
            (beacon.status === 'linked' && (state.rulesetVersion !== '1.1' || !beacon.linkedBy ||
                !Number.isSafeInteger(beacon.linkTurn) || !Number.isSafeInteger(beacon.stabilizeAtTurn))) ||
            (state.rulesetVersion === '1.1' && beacon.status === 'captured' &&
                (!beacon.capturedBy || !Number.isSafeInteger(beacon.capturedTurn))) ||
            (state.rulesetVersion === '1.1' && beacon.status !== 'linked' &&
                (beacon.linkedBy !== null || beacon.linkTurn !== null || beacon.stabilizeAtTurn !== null))) {
            throw new TypeError('Quick v2 beacon state is invalid');
        }
        ids.add(beacon.id);
    }
    if (!Number.isSafeInteger(state.suddenDeathRounds) || state.suddenDeathRounds < 0 || state.suddenDeathRounds > 6) {
        throw new TypeError('Quick v2 sudden-death state is invalid');
    }
    return state;
}
