import { RuleEngine } from '../game/RuleEngine.js';
import { executeGrowthAction } from '../game/GrowthActionService.js';
import { ClassicRuleset } from './ClassicRuleset.js';
import {
    applyQuickBudgetCost, applyQuickBudgetIncome, executeQuickPrune,
    executeQuickCutEdge, getQuickNodeDegree, getQuickAliveNodesByOwner, getQuickReliableBeaconChain, isQuickNodePruned, processQuickTurnStart,
    normalizeQuickExtensions
} from './QuickExtensionSystem.js';
import {
    QUICK_DEFAULTS, QUICK_RULES_VERSION, createQuickTopologyState,
    getQuickBudgetConfig, validateQuickTopologyState
} from './QuickTopologyState.js';
import {
    activateDueQuickBeacons, processQuickBeaconTurnEnd, refreshQuickBeaconControl, selectQuickBeaconCandidates, settleQuickRound, resolveQuickTiebreak
} from './QuickBeaconSystem.js';

export function getQuickFortressLimit(areaCount) {
    if (!Number.isSafeInteger(areaCount) || areaCount < 1) throw new TypeError('Quick mode areaCount must be a positive safe integer');
    return Math.floor(Math.sqrt(areaCount / 10));
}

function validateQuickConfig({ mapManager, areaCount }) {
    if (!mapManager || typeof mapManager !== 'object' || !Array.isArray(mapManager.areas)) {
        throw new TypeError('QuickRuleset requires a map manager with areas');
    }
    const resolvedAreaCount = areaCount ?? mapManager.areas.length;
    if (mapManager.areas.length !== resolvedAreaCount || resolvedAreaCount < QUICK_DEFAULTS.beaconCount) {
        throw new RangeError('Quick v2 requires at least three map areas and a matching areaCount');
    }
    getQuickBudgetConfig(resolvedAreaCount);
    return { areaCount: resolvedAreaCount };
}

/** Shared graph legality with Quick-specific budget and fortress constraints. */
export class QuickRuleEngine extends RuleEngine {
    constructor(mapManager, maxFortresses = QUICK_DEFAULTS.fortressLimit, { allowRootRegrowth = false } = {}) {
        super(mapManager);
        this.maxFortresses = maxFortresses;
        this.allowRootRegrowth = allowRootRegrowth === true;
    }

    getFortressCount(gameState, owner) {
        return getQuickAliveNodesByOwner(gameState, gameState.quickState, owner).filter(node => getQuickNodeDegree(gameState.quickState, node) >= 4).length;
    }

    canGrow(gameState, parentNode, childAreaId, options = {}) {
        if (!gameState || !parentNode) return { allowed: false, reason: '生长起点不存在' };
        const canonicalParent = gameState.getNode(parentNode.id);
        if (!canonicalParent || canonicalParent !== parentNode) {
            return super.canGrow(gameState, parentNode, childAreaId, options);
        }
        const quick = gameState.quickState;
        if (quick?.phase === 'deploy') return { allowed: false, reason: '双方根节点部署完成前不能生长' };
        const parentDegree = getQuickNodeDegree(quick, canonicalParent);
        if (parentDegree >= 4) return { allowed: false, reason: '快攻模式下堡垒节点不能继续生长' };
        if (isQuickNodePruned(quick, canonicalParent.id)) return { allowed: false, reason: '枯枝残桩不能作为生长起点' };

        const targetEnemy = gameState.getAliveNodes().some(node =>
            node.owner !== canonicalParent.owner && node.areaId === childAreaId
        );
        const cost = targetEnemy ? 0 : (!canonicalParent.isRoot && parentDegree === 3 ? 10 : 6);
        if (quick) {
            const budget = quick.budgets[canonicalParent.owner];
            const debt = quick.debt?.[canonicalParent.owner] ?? 0;
            const shortfall = Math.max(0, cost - budget.current);
            const canBorrow = quick.extensions?.overdraft === true &&
                quick.debt?.used?.[canonicalParent.owner] === false && debt === 0 &&
                shortfall >= 1 && shortfall <= 6;
            if ((shortfall > 0 && !canBorrow) ||
                (debt > 0 && budget.current === 0 && cost > 0) ||
                (debt > 0 && !canonicalParent.isRoot && parentDegree === 3)) {
                return { allowed: false, reason: '拓扑预算不足或债务限制阻止该次生长' };
            }
        }

        const result = super.canGrow(gameState, canonicalParent, childAreaId, options);
        if (!result.allowed) return result;
        if (!canonicalParent.isRoot && canonicalParent.getDegree() === 3 &&
            this.getFortressCount(gameState, canonicalParent.owner) >= this.maxFortresses) {
            return { allowed: false, reason: '已达到快攻模式堡垒数量上限' };
        }
        const beacon = quick?.beacons.find(item => item.status === 'active' && item.areaId === childAreaId);
        return { ...result, budgetCost: cost, beaconId: beacon?.id ?? null };
    }
}

export class QuickRuleset extends ClassicRuleset {
    #quickRuleEngine;

    constructor(options = {}) {
        const config = validateQuickConfig(options);
        super({ mapManager: options.mapManager });
        this.id = 'quick';
        this.rulesVersion = QUICK_RULES_VERSION;
        this.areaCount = config.areaCount;
        this.mapManager = options.mapManager;
        this.beaconSeed = Number.isSafeInteger(options.seed) ? options.seed : 0;
        this.rulesetVersion = options.rulesetVersion ?? '1.1';
        if (!['1.0', '1.1'].includes(this.rulesetVersion)) {
            throw new RangeError('Quick rulesetVersion must be 1.0 or 1.1');
        }
        this.quickExtensions = this.rulesetVersion === '1.1'
            ? normalizeQuickExtensions(options.quickExtensions || {})
            : null;
        // Frontier deliberately keeps the pre-v2 Quick growth contract; only Quick itself
        // receives budget/beacon state and the fixed v2 fortress cap.
        this._quickLegacyMode = options._quickLegacyMode === true;
        this.allowRootRegrowth = options.allowRootRegrowth === true;
        this.maxFortresses = this._quickLegacyMode
            ? (options.maxFortresses ?? getQuickFortressLimit(config.areaCount))
            : QUICK_DEFAULTS.fortressLimit;
        this.initialRootCount = QUICK_DEFAULTS.rootCount;
        this.#quickRuleEngine = new QuickRuleEngine(options.mapManager, this.maxFortresses, {
            allowRootRegrowth: this.allowRootRegrowth
        });
    }

    get adjacency() { return this.#quickRuleEngine.adjacency; }
    getInitialRootCount() { return this.initialRootCount; }
    #mapAreas() { return this.mapManager.areas; }

    #quickState(gameState) {
        if (this.id !== 'quick') return null;
        if (!gameState?.quickState) throw new TypeError('Quick v2 GameState is missing topology state');
        return validateQuickTopologyState(gameState.quickState, this.areaCount);
    }

    createInitialState() {
        if (this.id !== 'quick') return super.createInitialState();
        const state = super.createInitialState();
        const candidates = selectQuickBeaconCandidates(this.mapManager, QUICK_DEFAULTS.beaconCount, this.beaconSeed);
        state.quickState = createQuickTopologyState(this.areaCount, candidates, this.quickExtensions || {}, this.rulesetVersion);
        return state;
    }

    restoreState(snapshot) {
        const state = super.restoreState(snapshot);
        if (this.id === 'quick') this.#quickState(state);
        return state;
    }

    getFortressCount(gameState, owner) {
        if (!gameState || typeof gameState.getAliveNodesByOwner !== 'function' ||
            !['red', 'blue'].includes(owner)) throw new TypeError('Fortress count requires a GameState and valid side');
        return this.#quickRuleEngine.getFortressCount(gameState, owner);
    }

    getLegalGrowthAreas(gameState, parentNode, areaIds, options = {}) {
        const canonicalParent = parentNode && gameState?.getNode?.(parentNode.id);
        return this.#quickRuleEngine.getLegalGrowthAreas(gameState, canonicalParent, areaIds, options);
    }

    canGrow(gameState, parentNode, targetAreaId, options = {}) {
        if (!gameState || !parentNode) return { allowed: false, reason: '生长起点不存在' };
        return this.#quickRuleEngine.canGrow(gameState, gameState.getNode(parentNode.id), targetAreaId, options);
    }

    #spendBudget(state, side, amount, reason) {
        if (state.rulesetVersion !== '1.1') {
            const budget = state.budgets[side];
            budget.current -= amount;
            budget.spent += amount;
            state.statistics.budgetSpent[side] += amount;
            state.eventLog.push({ type: 'budget-spent', round: state.round, side, amount, reason });
            return { ok: true, borrowed: 0, paid: amount };
        }
        const result = applyQuickBudgetCost(state, side, amount, reason);
        if (!result.ok) throw new RangeError(result.reason);
        return result;
    }

    #gainBudget(state, side, amount, reason) {
        if (state.rulesetVersion !== '1.1') {
            const budget = state.budgets[side];
            const actual = Math.min(amount, budget.maximum - budget.current);
            budget.current += actual;
            budget.gained += actual;
            budget.peak = Math.max(budget.peak, budget.current);
            state.statistics.budgetGained[side] += actual;
            state.eventLog.push({ type: 'budget-gained', round: state.round, side, amount: actual, reason });
            return actual;
        }
        return applyQuickBudgetIncome(state, side, amount, reason);
    }

    executePruneAction(gameState, nodeId, side = gameState?.currentTurn) {
        const quick = this.#quickState(gameState);
        const linkedNodeIds = quick.beacons
            .filter(beacon => beacon.status === 'linked')
            .flatMap(beacon => getQuickReliableBeaconChain(gameState, quick, beacon.linkedBy, beacon) || [])
            .map(node => node.id);
        const result = executeQuickPrune({ gameState, quick, nodeId, side, linkedNodeIds });
        if (result.ok) {
            quick.eventLog.push({ type: 'action-prune', round: quick.round, side, nodeId });
        }
        return result;
    }

    executeCutEdgeAction(gameState, parentId, childId, side = gameState?.currentTurn) {
        const quick = this.#quickState(gameState);
        const result = executeQuickCutEdge({ gameState, quick, parentId, childId, side });
        if (result.ok) refreshQuickBeaconControl(gameState, quick);
        return result;
    }

    executeGrowthAction(options) {
        if (this.id !== 'quick') {
            return executeGrowthAction({ ...options, ruleEngine: this.#quickRuleEngine });
        }
        const state = this.#quickState(options.gameState);
        const parent = options.gameState.getNode(options.parentNodeId);
        if (!parent) return { ok: false, reason: '生长起点不存在' };
        if (state.phase === 'deploy') return { ok: false, reason: '双方根节点部署完成前不能生长' };
        const targetEnemy = options.gameState.getAliveNodes().some(node =>
            node.owner !== options.owner && node.areaId === options.targetAreaId
        );
        const parentDegree = getQuickNodeDegree(state, parent);
        const cost = targetEnemy ? 0 : (!parent.isRoot && parentDegree === 3 ? 10 : 6);
        const budget = state.budgets[options.owner];
        const shortfall = Math.max(0, cost - budget.current);
        const debt = state.debt?.[options.owner] ?? 0;
        const canBorrow = state.extensions?.overdraft === true &&
            state.debt?.used?.[options.owner] === false && debt === 0 &&
            shortfall >= 1 && shortfall <= 6;
        if ((shortfall > 0 && !canBorrow) || (debt > 0 && budget.current === 0 && cost > 0) ||
            (debt > 0 && !parent.isRoot && parentDegree === 3)) {
            return { ok: false, reason: '拓扑预算不足或债务限制阻止该次生长' };
        }

        const result = executeGrowthAction({ ...options, ruleEngine: this.#quickRuleEngine });
        if (!result.ok) return result;
        this.#spendBudget(state, options.owner, cost, targetEnemy ? 'attack' : cost === 10 ? 'fortress-growth' : 'growth');
        state.ply++;
        refreshQuickBeaconControl(options.gameState, state);
        state.statistics.growths[options.owner]++;
        if (result.action.isAttack) state.statistics.attacks[options.owner]++;
        if (!parent.isRoot && getQuickNodeDegree(state, parent) === 4) state.statistics.fortressCreations[options.owner]++;
        state.eventLog.push({
            type: 'growth', round: state.round, ply: state.ply, side: options.owner,
            nodeId: result.node.id, targetAreaId: options.targetAreaId, cost
        });
        return result;
    }

    placeRootNode(gameState, x, y, areaId, owner) {
        if (this.id !== 'quick') {
            if (!['red', 'blue'].includes(owner) || gameState.getPlayerRootNodes(owner).length >= this.initialRootCount) return null;
            return super.placeRootNode(gameState, x, y, areaId, owner);
        }
        const state = this.#quickState(gameState);
        if (!['red', 'blue'].includes(owner) || gameState.getPlayerRootNodes(owner).length >= this.initialRootCount) return null;
        const root = super.placeRootNode(gameState, x, y, areaId, owner);
        if (!root) return null;
        const totalRoots = gameState.getPlayerRootNodes('red').length + gameState.getPlayerRootNodes('blue').length;
        if (totalRoots === this.initialRootCount * 2) {
            const excluded = new Set();
            for (const node of gameState.getAliveNodes().filter(item => item.isRoot)) {
                excluded.add(node.areaId);
                for (const neighbor of this.adjacency[node.areaId] || []) excluded.add(neighbor);
            }
            const rootsBySide = {
                red: gameState.getPlayerRootNodes('red').map(node => node.areaId),
                blue: gameState.getPlayerRootNodes('blue').map(node => node.areaId)
            };
            const candidates = selectQuickBeaconCandidates(
                this.mapManager, QUICK_DEFAULTS.beaconCount, this.beaconSeed, [...excluded], rootsBySide
            );
            state.beacons = state.beacons.map((beacon, index) => ({ ...beacon, areaId: candidates[index] }));
            state.phase = 'open';
            state.eventLog.push({ type: 'deployment-complete', round: state.round });
            activateDueQuickBeacons(state);
        }
        return root;
    }

    resolveCombat(gameState, invadingNode, defenderNode) {
        return super.resolveCombat(gameState, invadingNode, defenderNode);
    }

    applyCombatResult(gameState, combatResult) {
        if (this.id !== 'quick') return super.applyCombatResult(gameState, combatResult);
        const state = this.#quickState(gameState);
        const deleted = combatResult.nodesToDelete.map(id => gameState.getNode(id)).filter(Boolean);
        const rootDestroyed = deleted.some(node => node.isRoot);
        const mutation = super.applyCombatResult(gameState, combatResult);
        refreshQuickBeaconControl(gameState, state);
        for (const node of deleted) {
            if (node.owner === gameState.currentTurn) continue;
            state.statistics.destroyedNodes[gameState.currentTurn]++;
            if (isQuickNodePruned(state, node.id)) {
                state.prunedNodes = state.prunedNodes.filter(item => item.nodeId !== node.id);
                continue;
            }
            if (node.isRoot) {
                state.statistics.terminalRootReward[gameState.currentTurn] += 10;
                state.eventLog.push({ type: 'terminal-root-reward', round: state.round,
                    side: gameState.currentTurn, nodeId: node.id, amount: 10 });
                continue;
            }
            if (rootDestroyed) continue;
            const branch = node.childrenIds.length >= 2;
            this.#gainBudget(state, gameState.currentTurn, branch ? 6 : 4,
                branch ? 'branch-destroyed' : 'node-destroyed');
        }
        return mutation;
    }

    getVictoryResult(gameState, options = {}) {
        if (this.id !== 'quick') return super.getVictoryResult(gameState, options);
        const classic = super.getVictoryResult(gameState, options);
        if (classic) return classic;
        const state = this.#quickState(gameState);
        if (state.beaconScore.red >= QUICK_DEFAULTS.targetScore) return Object.freeze({ winner: 'red', reason: 'beacon-score' });
        if (state.beaconScore.blue >= QUICK_DEFAULTS.targetScore) return Object.freeze({ winner: 'blue', reason: 'beacon-score' });
        return state.result;
    }

    advanceTurn(gameState) {
        if (this.id !== 'quick') return super.advanceTurn(gameState);
        const state = this.#quickState(gameState);
        const result = super.advanceTurn(gameState);
        const turnEndEvents = state.rulesetVersion === '1.1'
            ? processQuickBeaconTurnEnd(gameState, state, result.endingOwner)
            : [];
        const immediateVictory = state.rulesetVersion === '1.1' ? this.getVictoryResult(gameState) : null;
        if (immediateVictory) {
            state.phase = 'settled';
            state.result = immediateVictory;
            return Object.freeze({ ...result, quickEvents: Object.freeze(turnEndEvents) });
        }
        const roundEvents = result.endingOwner === 'blue' ? settleQuickRound(gameState, state) : [];
        const turnStartEvents = state.rulesetVersion === '1.1'
            ? (() => {
                state.turnSequence = (state.turnSequence || 0) + 1;
                return processQuickTurnStart({ gameState, quick: state, side: gameState.currentTurn });
            })()
            : [];
        const startVictory = state.rulesetVersion === '1.1' ? this.getVictoryResult(gameState) : null;
        if (startVictory) {
            state.phase = 'settled';
            state.result = startVictory;
            return Object.freeze({
                ...result,
                quickEvents: Object.freeze([...turnStartEvents, ...turnEndEvents, ...roundEvents])
            });
        }
        if (state.rulesetVersion === '1.1' &&
            state.phase !== 'sudden_death' && state.phase !== 'settled' &&
            state.beacons.every(beacon => ['captured', 'expired'].includes(beacon.status))) {
            state.phase = 'sudden_death';
            state.eventLog.push({ type: 'sudden-death-started', round: state.round });
        }
        if (state.rulesetVersion === '1.1' && state.phase === 'sudden_death' &&
            state.suddenDeathRounds >= QUICK_DEFAULTS.suddenDeathMaxRounds &&
            state.suddenDeathDecayPending !== true) {
            state.phase = 'settled';
            state.result = resolveQuickTiebreak(gameState, state);
            state.eventLog.push({
                type: 'sudden-death-settled', round: state.round,
                winner: state.result.winner, reason: state.result.reason
            });
        }
        const events = [...turnEndEvents, ...roundEvents];
        return Object.freeze({
            ...result,
            quickEvents: Object.freeze([...turnStartEvents, ...events]),
            quickSnapshot: this.getQuickSnapshot(gameState)
        });
    }

    getQuickSnapshot(gameState) {
        if (this.id !== 'quick') throw new TypeError('Quick snapshots are only available in Quick mode');
        return Object.freeze(JSON.parse(JSON.stringify(this.#quickState(gameState))));
    }

    getPresentationSnapshot(gameState, selectedNodeId = null) {
        if (this.id !== 'quick') return super.getPresentationSnapshot(gameState, selectedNodeId);
        return Object.freeze({
            ...super.getPresentationSnapshot(gameState, selectedNodeId),
            quick: this.getQuickSnapshot(gameState)
        });
    }
}

export const QUICK_RULESET_V1_0 = Object.freeze({
    id: 'quick',
    rulesVersion: QUICK_RULES_VERSION,
    rulesetVersion: '1.0',
    createRuntime: options => new QuickRuleset({ ...options, rulesetVersion: '1.0' })
});

export const QUICK_RULESET = Object.freeze({
    id: 'quick',
    rulesVersion: QUICK_RULES_VERSION,
    rulesetVersion: '1.1',
    defaultVersion: true,
    createRuntime: options => new QuickRuleset({ ...options, rulesetVersion: options.rulesetVersion ?? '1.1' })
});
