const SIDES = Object.freeze(['red', 'blue']);

export const QUICK_EXTENSION_DEFAULTS = Object.freeze({
    prune: true,
    overdraft: true,
    beaconStability: true,
    beaconRelay: true,
    cutEdge: true,
    budgetTiebreak: true
});

export function normalizeQuickExtensions(value = {}) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new TypeError('quickExtensions must be an object');
    }
    const unknown = Object.keys(value).filter(key => !(key in QUICK_EXTENSION_DEFAULTS));
    if (unknown.length) throw new TypeError(`Unknown Quick extensions: ${unknown.join(', ')}`);
    for (const [key, enabled] of Object.entries(value)) {
        if (typeof enabled !== 'boolean') throw new TypeError(`Quick extension ${key} must be a boolean`);
    }
    return Object.freeze(Object.fromEntries(
        Object.entries(QUICK_EXTENSION_DEFAULTS).map(([key, enabled]) => [key, value[key] === undefined ? enabled : value[key] === true])
    ));
}

export function createQuickExtensionState({ extensions, initialBudget, budgetCap } = {}) {
    if (!Number.isSafeInteger(initialBudget) || initialBudget < 0 ||
        !Number.isSafeInteger(budgetCap) || budgetCap < initialBudget) {
        throw new TypeError('Quick extension budget bounds are invalid');
    }
    const config = normalizeQuickExtensions(extensions);
    const ledger = () => ({
        initialBudget, budgetCap, currentBudget: initialBudget,
        grossSpent: 0, borrowedTotal: 0, debtRemaining: 0, recovered: 0, repaidTotal: 0
    });
    return {
        extensions: { ...config },
        debt: { red: 0, blue: 0, used: { red: false, blue: false } },
        ledger: { red: ledger(), blue: ledger() },
        relays: [],
        unstableEdges: [],
        prunedNodes: [],
        turnActions: {
            pruneUsed: { red: false, blue: false },
            cutUsed: { red: false, blue: false }
        },
        extensionStatistics: {
            prunes: { red: 0, blue: 0 },
            recovered: { red: 0, blue: 0 },
            borrowed: { red: 0, blue: 0 },
            debtPeak: { red: 0, blue: 0 },
            cuts: { red: 0, blue: 0 },
            stabilized: { red: 0, blue: 0 },
            relayCaptures: { red: 0, blue: 0 },
            linksBroken: { red: 0, blue: 0 }
        }
    };
}

export function isQuickNodePruned(quick, nodeId) {
    return quick?.prunedNodes?.some(item => item.nodeId === nodeId) === true;
}

export function getQuickNodeDegree(quick, node) {
    if (!node || isQuickNodePruned(quick, node.id)) return 0;
    const prunedChildren = node.childrenIds.filter(id => isQuickNodePruned(quick, id)).length;
    return Math.max(0, node.getDegree() - prunedChildren);
}

export function getQuickAliveNodesByOwner(gameState, quick, side) {
    return gameState.getAliveNodesByOwner(side).filter(node => !isQuickNodePruned(quick, node.id));
}

export function isQuickEdgeUnstable(quick, parentId, childId) {
    const edgeId = `${parentId}:${childId}`;
    return quick?.unstableEdges?.some(item => item.edgeId === edgeId) === true;
}

export function applyQuickBudgetCost(quick, side, cost, reason, { allowOverdraft = true } = {}) {
    if (!quick || !SIDES.includes(side) || !Number.isSafeInteger(cost) || cost < 0) {
        return { ok: false, reason: '预算支付参数无效' };
    }
    const budget = quick.budgets?.[side];
    const ledger = quick.ledger?.[side];
    if (!budget || !ledger) return { ok: false, reason: 'Quick 预算账本不存在' };
    const shortfall = Math.max(0, cost - budget.current);
    if (shortfall > 0) {
        if (!allowOverdraft || quick.extensions?.overdraft !== true ||
            quick.debt.used[side] || quick.debt[side] !== 0 || shortfall > 6) {
            return { ok: false, reason: '拓扑预算不足，且无法使用借贷' };
        }
        quick.debt.used[side] = true;
        quick.debt[side] += shortfall;
        ledger.debtRemaining = quick.debt[side];
        ledger.borrowedTotal += shortfall;
        quick.extensionStatistics.borrowed[side] += shortfall;
        quick.extensionStatistics.debtPeak[side] = Math.max(
            quick.extensionStatistics.debtPeak[side], quick.debt[side]
        );
        budget.current = 0;
        ledger.currentBudget = 0;
        quick.eventLog.push({
            type: 'BUDGET_DEBT_CHANGED', round: quick.round, side,
            delta: shortfall, debt: quick.debt[side], reason: 'overdraft'
        });
    } else {
        budget.current -= cost;
        ledger.currentBudget = budget.current;
    }
    budget.spent += cost;
    quick.statistics.budgetSpent[side] += cost;
    ledger.grossSpent += cost;
    quick.eventLog.push({ type: 'budget-spent', round: quick.round, side, amount: cost, reason });
    return { ok: true, borrowed: shortfall, paid: cost };
}

export function applyQuickBudgetIncome(quick, side, amount, reason) {
    if (!quick || !SIDES.includes(side) || !Number.isSafeInteger(amount) || amount < 0) {
        throw new TypeError('Quick budget income is invalid');
    }
    const budget = quick.budgets[side];
    const actual = Math.min(amount, budget.maximum - budget.current);
    budget.current += actual;
    budget.gained += actual;
    budget.peak = Math.max(budget.peak, budget.current);
    quick.statistics.budgetGained[side] += actual;
    const ledger = quick.ledger[side];
    ledger.currentBudget = budget.current;
    ledger.recovered += actual;
    quick.extensionStatistics.recovered[side] += actual;
    quick.eventLog.push({ type: 'budget-gained', round: quick.round, side, amount: actual, reason });
    return actual;
}

export function executeQuickPrune({ gameState, quick, nodeId, side, linkedNodeIds = [] } = {}) {
    if (!quick?.extensions?.prune) return { ok: false, reason: '主动剪枝扩展已关闭' };
    if (!gameState || !SIDES.includes(side) || gameState.currentTurn !== side) {
        return { ok: false, reason: '当前不能执行剪枝' };
    }
    if (quick.phase === 'deploy' || quick.turnActions.pruneUsed[side]) {
        return { ok: false, reason: '本回合不能再次剪枝' };
    }
    const node = gameState.getNode(nodeId);
    if (!node || node.isDestroyed || node.owner !== side || node.isRoot ||
        node.childrenIds.length !== 0 || node.getDegree() !== 1 || node.isFrozen ||
        isQuickNodePruned(quick, nodeId) || linkedNodeIds.includes(nodeId) ||
        quick.beacons.some(beacon => beacon.areaId === node.areaId)) {
        return { ok: false, reason: '剪枝目标必须是非关键己方叶节点' };
    }
    const grewThisTurn = quick.eventLog.some(event =>
        event.type === 'growth' && event.side === side && event.nodeId === nodeId &&
        event.round === quick.round
    );
    if (grewThisTurn) return { ok: false, reason: '不能剪除本回合刚生长的节点' };

    const suddenDeath = quick.phase === 'sudden_death';
    const reward = suddenDeath ? 5 : 4;
    const actual = applyQuickBudgetIncome(quick, side, reward, 'prune');
    quick.turnActions.pruneUsed[side] = true;
    quick.prunedNodes.push({
        nodeId, areaId: node.areaId, owner: side, parentId: node.parentId,
        remainingTurns: suddenDeath ? 1 : 2
    });
    quick.extensionStatistics.prunes[side]++;
    quick.eventLog.push({
        type: 'NODE_PRUNED', round: quick.round, side, nodeId,
        recovered: actual, remainingTurns: suddenDeath ? 1 : 2
    });
    return { ok: true, nodeId, recovered: actual };
}

export function executeQuickCutEdge({ gameState, quick, parentId, childId, side } = {}) {
    if (!quick?.extensions?.cutEdge) return { ok: false, reason: '拓扑切断扩展已关闭' };
    if (!gameState || !SIDES.includes(side) || gameState.currentTurn !== side ||
        quick.turnActions.cutUsed[side] || quick.phase === 'deploy') {
        return { ok: false, reason: '当前不能执行拓扑切断' };
    }
    const parent = gameState.getNode(parentId);
    const child = gameState.getNode(childId);
    if (!parent || !child || parent.isDestroyed || child.isDestroyed ||
        parent.isRoot || child.parentId !== parent.id || !parent.childrenIds.includes(child.id) ||
        parent.owner === side || child.owner !== parent.owner ||
        isQuickEdgeUnstable(quick, parentId, childId)) {
        return { ok: false, reason: '目标必须是敌方未切断的非根边' };
    }
    const payment = applyQuickBudgetCost(quick, side, 5, 'cut-edge');
    if (!payment.ok) return payment;
    const edgeId = `${parentId}:${childId}`;
    quick.unstableEdges.push({ edgeId, parentId, childId, owner: side, remainingTurns: 2 });
    quick.turnActions.cutUsed[side] = true;
    quick.extensionStatistics.cuts[side]++;
    quick.eventLog.push({
        type: 'EDGE_DESTABILIZED', round: quick.round, side,
        edgeId, parentId, childId, remainingTurns: 2
    });
    return { ok: true, edgeId };
}

export function getQuickReliableBeaconChain(gameState, quick, side, beacon) {
    const occupant = gameState.getAliveNodes().find(node => node.areaId === beacon.areaId && node.owner === side);
    if (!occupant || occupant.isFrozen || isQuickNodePruned(quick, occupant.id)) return null;
    const visited = new Set();
    let node = occupant;
    while (node) {
        if (visited.has(node.id) || node.owner !== side || node.isDestroyed || node.isFrozen ||
            isQuickNodePruned(quick, node.id)) return null;
        visited.add(node.id);
        if (node.isRoot) return [...visited].map(id => gameState.getNode(id));
        const parent = gameState.getNode(node.parentId);
        if (!parent || isQuickEdgeUnstable(quick, parent.id, node.id)) return null;
        node = parent;
    }
    return null;
}

export function processQuickTurnStart({ gameState, quick, side } = {}) {
    if (!gameState || !quick || !SIDES.includes(side)) throw new TypeError('Quick turn-start context is invalid');
    const events = [];
    for (const beacon of quick.beacons) {
        if (beacon.status === 'linked' && beacon.linkedBy === side &&
            beacon.expiresRound >= quick.round &&
            (!beacon.stabilizeAtTurn || beacon.stabilizeAtTurn === quick.turnSequence)) {
            if (beacon.status === 'linked' && getQuickReliableBeaconChain(gameState, quick, side, beacon)) {
                beacon.status = 'captured';
                beacon.capturedBy = side;
                beacon.capturedTurn = quick.turnSequence;
                beacon.linkedBy = null;
                beacon.linkTurn = null;
                beacon.stabilizeAtTurn = null;
                quick.beaconScore[side] += 1;
                quick.statistics.beaconsCaptured[side]++;
                applyQuickBudgetIncome(quick, side, 12, 'beacon-captured');
                if (quick.extensions?.beaconRelay) {
                    quick.relays.push({
                        beaconId: beacon.id, areaId: beacon.areaId, owner: side,
                        overloadRemaining: 0, overloaded: false
                    });
                }
                if (quick.extensions?.beaconStability) quick.extensionStatistics.stabilized[side]++;
                quick.eventLog.push({
                    type: 'beacon-captured', round: quick.round,
                    beaconId: beacon.id, areaId: beacon.areaId, side
                });
                const event = { type: 'BEACON_STABILIZED', round: quick.round, side, beaconId: beacon.id, areaId: beacon.areaId };
                quick.eventLog.push(event);
                events.push(event);
                if (quick.beaconScore[side] >= 3) return Object.freeze(events);
            } else {
                beacon.status = 'active';
                beacon.linkedBy = null;
                beacon.linkTurn = null;
                beacon.stabilizeAtTurn = null;
                quick.extensionStatistics.linksBroken[side]++;
                const event = { type: 'BEACON_LINK_BROKEN', round: quick.round, side, beaconId: beacon.id, areaId: beacon.areaId };
                quick.eventLog.push(event);
                events.push(event);
            }
        }
    }

    for (const beacon of quick.beacons) {
        if (beacon.status === 'captured' || beacon.status === 'expired' ||
            !Number.isSafeInteger(beacon.expiresRound) || beacon.expiresRound >= quick.round) continue;
        const linkedBy = beacon.linkedBy;
        beacon.status = 'expired';
        quick.statistics.beaconsExpired++;
        quick.eventLog.push({
            type: 'beacon-expired', round: quick.round,
            beaconId: beacon.id, areaId: beacon.areaId, side: null
        });
        beacon.linkedBy = null;
        beacon.linkTurn = null;
        beacon.stabilizeAtTurn = null;
        for (const target of SIDES) {
            const before = quick.budgets[target].current;
            quick.budgets[target].current = Math.max(0, before - 4);
            if (quick.ledger?.[target]) quick.ledger[target].currentBudget = quick.budgets[target].current;
            quick.eventLog.push({ type: 'budget-decayed', round: quick.round, side: target, amount: before - quick.budgets[target].current, reason: 'beacon-expired' });
        }
        if (linkedBy) {
            const before = quick.budgets[linkedBy].current;
            quick.budgets[linkedBy].current = Math.max(0, before - 2);
            if (quick.ledger?.[linkedBy]) quick.ledger[linkedBy].currentBudget = quick.budgets[linkedBy].current;
            quick.eventLog.push({ type: 'budget-decayed', round: quick.round, side: linkedBy, amount: before - quick.budgets[linkedBy].current, reason: 'linked-beacon-expired' });
        }
        events.push({ type: 'beacon-expired', round: quick.round, beaconId: beacon.id, linkedBy });
    }

    for (const item of [...quick.prunedNodes]) {
        if (item.owner !== side) continue;
        item.remainingTurns--;
        if (item.remainingTurns <= 0) {
            quick.prunedNodes = quick.prunedNodes.filter(entry => entry !== item);
            const event = { type: 'NODE_STUMP_REMOVED', round: quick.round, side, nodeId: item.nodeId, areaId: item.areaId };
            quick.eventLog.push(event);
            events.push(event);
        }
    }
    for (const item of [...quick.unstableEdges]) {
        if (item.owner !== side) continue;
        item.remainingTurns--;
        if (item.remainingTurns <= 0) {
            quick.unstableEdges = quick.unstableEdges.filter(entry => entry !== item);
            const event = { type: 'EDGE_RESTORED', round: quick.round, side, edgeId: item.edgeId, parentId: item.parentId, childId: item.childId };
            quick.eventLog.push(event);
            events.push(event);
        }
    }
    for (const item of [...quick.relays]) {
        if (item.owner !== side) continue;
        item.overloadRemaining = Math.max(0, (item.overloadRemaining ?? 0) - 1);
        if (item.overloadRemaining === 0) item.overloaded = false;
    }

    const debt = quick.debt[side];
    if (debt > 0) {
        const payment = Math.min(2, quick.budgets[side].current, debt);
        quick.budgets[side].current -= payment;
        quick.debt[side] -= payment;
        quick.ledger[side].currentBudget = quick.budgets[side].current;
        quick.ledger[side].debtRemaining = quick.debt[side];
        if (payment > 0) {
            quick.ledger[side].repaidTotal += payment;
            quick.eventLog.push({
                type: 'BUDGET_DEBT_CHANGED', round: quick.round, side,
                delta: -payment, debt: quick.debt[side], reason: 'repayment'
            });
        }
    }
    quick.turnActions.pruneUsed[side] = false;
    quick.turnActions.cutUsed[side] = false;
    if (side === 'red' && quick.suddenDeathDecayPending === true) {
        for (const target of SIDES) {
            const before = quick.budgets[target].current;
            quick.budgets[target].current = Math.max(0, before - 2);
            if (quick.ledger?.[target]) quick.ledger[target].currentBudget = quick.budgets[target].current;
            quick.eventLog.push({
                type: 'budget-decayed', round: quick.round, side: target,
                amount: before - quick.budgets[target].current, reason: 'sudden-death'
            });
        }
        quick.suddenDeathDecayPending = false;
    }
    return Object.freeze(events);
}
