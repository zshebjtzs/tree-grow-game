import { TreeGrowAIAdapter } from './TreeGrowAIAdapter.js';
import { QuickRuleset, QuickRuleEngine } from '../modes/QuickRuleset.js';
import { QUICK_DEFAULTS } from '../modes/QuickTopologyState.js';
import { getQuickAliveNodesByOwner, isQuickEdgeUnstable, isQuickNodePruned } from '../modes/QuickExtensionSystem.js';

/**
 * Quick v2 search adapter. Every simulated action is resolved by the same
 * QuickRuleset used by the live match, including budget, combat rewards,
 * beacon control and round settlement.
 */
export class QuickAIAdapter extends TreeGrowAIAdapter {
    constructor({ adjacency, areaCenters, profile, rulesetConfig = {}, maxFortresses } = {}) {
        const legacyMode = Number.isSafeInteger(maxFortresses);
        if (!Array.isArray(areaCenters) || areaCenters.length < 1 ||
            (!legacyMode && (areaCenters.length < 24 || areaCenters.length > 40))) {
            throw new TypeError('Quick v2 AI requires 24–40 area centers');
        }
        if (legacyMode) {
            const maximum = Math.floor(Math.sqrt(areaCenters.length / 10));
            if (maxFortresses < 0 || maxFortresses > maximum) {
                throw new RangeError(`Quick AI maxFortresses must be between 0 and ${maximum}`);
            }
        }
        super({ adjacency, areaCenters, profile });
        this.legacyMode = legacyMode;
        if (this.legacyMode) {
            this.ruleEngine = new QuickRuleEngine({ adjacency: this.adjacency }, maxFortresses);
            this.mapAreas = null;
            this.quickRuleset = null;
            return;
        }
        const mapAreas = areaCenters.map((center, index) => ({ id: index + 1, center }));
        const mapManager = { areas: mapAreas, adjacency: adjacency || {} };
        this.mapAreas = mapAreas;
        this.quickRuleset = new QuickRuleset({
            mapManager, areaCount: mapAreas.length,
            seed: Number.isSafeInteger(rulesetConfig.seed) ? rulesetConfig.seed : 0,
            rulesetVersion: rulesetConfig.rulesetVersion,
            quickExtensions: rulesetConfig.quickExtensions
        });
        this.ruleEngine = new QuickRuleEngine(mapManager, QUICK_DEFAULTS.fortressLimit);
        const baseScoreMove = this.positionEvaluator.scoreMove.bind(this.positionEvaluator);
        const baseEvaluateState = this.positionEvaluator.evaluateState.bind(this.positionEvaluator);
        const evaluateQuickState = (game, side, bases) => {
            const quick = game.quickState;
            const ownStumps = quick?.prunedNodes?.filter(item => item.owner === side).length || 0;
            const enemy = side === 'red' ? 'blue' : 'red';
            const enemyStumps = quick?.prunedNodes?.filter(item => item.owner === enemy).length || 0;
            return baseEvaluateState(game, side, bases) + (enemyStumps - ownStumps) * 28;
        };
        this.positionEvaluator.scoreMove = (game, move, side, bases, simulatedNext = null) => {
            const next = simulatedNext || this.simulateMove(game, move, side, bases, { alreadyValidated: true });
            if (move.type && move.type !== 'growth') {
                if (!next) return -100000;
                return (evaluateQuickState(next, side, bases) - evaluateQuickState(game, side, bases)) * 0.8 +
                    this.getQuickStrategicValue(next, side) -
                    this.getQuickStrategicValue(game, side) * 0.35;
            }
            return baseScoreMove(game, move, side, bases, next) +
                this.getQuickStrategicValue(next || game, side) -
                this.getQuickStrategicValue(game, side) * 0.35;
        };
        this.positionEvaluator.evaluateState = (game, perspective, bases) => {
            const enemy = perspective === 'red' ? 'blue' : 'red';
            return evaluateQuickState(game, perspective, bases) +
                this.getQuickStrategicValue(game, perspective) -
                this.getQuickStrategicValue(game, enemy);
        };
    }

    getPositionKey(state) {
        if (this.legacyMode) return super.getPositionKey(state);
        const base = super.getPositionKey(state);
        return state.quickState ? base + ':' + JSON.stringify({
            phase: state.quickState.phase, round: state.quickState.round,
            budgets: state.quickState.budgets, beaconScore: state.quickState.beaconScore,
            beacons: state.quickState.beacons.map(({ id, areaId, status, progressOwner, stableRounds, linkedBy, stabilizeAtTurn }) =>
                [id, areaId, status, progressOwner, stableRounds, linkedBy, stabilizeAtTurn]),
            debt: state.quickState.debt,
            ledger: state.quickState.ledger,
            relays: state.quickState.relays,
            unstableEdges: state.quickState.unstableEdges,
            prunedNodes: state.quickState.prunedNodes,
            extensions: state.quickState.extensions,
            turnSequence: state.quickState.turnSequence,
            turnActions: state.quickState.turnActions,
            suddenDeathDecayPending: state.quickState.suddenDeathDecayPending,
            suddenDeathRounds: state.quickState.suddenDeathRounds
        }) : base;
    }

    getQuickStrategicValue(game, side) {
        if (this.legacyMode) return 0;
        const quick = game.quickState;
        if (!quick) return 0;
        const enemy = side === 'red' ? 'blue' : 'red';
        const budget = quick.budgets?.[side]?.current || 0;
        const enemyBudget = quick.budgets?.[enemy]?.current || 0;
        const debt = quick.debt?.[side] || 0;
        const enemyDebt = quick.debt?.[enemy] || 0;
        let value = (quick.beaconScore?.[side] || 0) * 520 + (budget - enemyBudget) * 1.35 -
            debt * 34 + enemyDebt * 34;
        for (const beacon of quick.beacons || []) {
            if (!['active', 'linked'].includes(beacon.status)) continue;
            const own = getQuickAliveNodesByOwner(game, quick, side);
            const opposing = getQuickAliveNodesByOwner(game, quick, enemy);
            const distance = nodes => {
                let best = Infinity;
                for (const node of nodes) {
                    const queue = [[node.areaId, 0]], visited = new Set([node.areaId]);
                    for (let head = 0; head < queue.length; head++) {
                        const [areaId, depth] = queue[head];
                        if (areaId === beacon.areaId) { best = Math.min(best, depth); break; }
                        for (const next of this.adjacency[areaId] || []) {
                            if (visited.has(next)) continue;
                            visited.add(next);
                            if (next !== beacon.areaId && game.getAliveNodes().some(item => item.areaId === next)) continue;
                            queue.push([next, depth + 1]);
                        }
                    }
                }
                return best;
            };
            const ownDistance = distance(own), enemyDistance = distance(opposing);
            if (beacon.status === 'linked' && beacon.linkedBy === side) value += 300;
            else if (beacon.status === 'linked' && beacon.linkedBy === enemy) value -= 360;
            else if (beacon.progressOwner === side) value += 180 + beacon.stableRounds * 24;
            else if (beacon.progressOwner === enemy) value -= 180 + beacon.stableRounds * 24;
            if (Number.isFinite(ownDistance)) value += Math.max(0, 7 - ownDistance) * 22;
            if (Number.isFinite(enemyDistance)) value -= Math.max(0, 7 - enemyDistance) * 22;
        }
        for (const relay of quick.relays || []) {
            const relayValue = relay.overloaded ? 18 : 55;
            value += relay.owner === side ? relayValue : -relayValue;
        }
        for (const edge of quick.unstableEdges || []) {
            value += edge.owner === side ? 12 : -12;
        }
        return value;
    }

    generateMoves(game, side, bases) {
        if (this.legacyMode) return super.generateMoves(game, side, bases);
        const aliveNodes = game.getAliveNodes();
        const occupiedBySide = new Set(game.getAliveNodesByOwner(side).map(node => node.areaId));
        const enemyAreas = new Set(aliveNodes.filter(node => node.owner !== side).map(node => node.areaId));
        const moves = [];
        for (const parent of getQuickAliveNodesByOwner(game, game.quickState, side)) {
            if (parent.isFrozen || (parent.isRoot && parent.hasUsedRootGrowth && !this.quickRuleset.allowRootRegrowth)) continue;
            const firstRootBranch = parent.isRoot && !parent.hasUsedRootGrowth && parent.childrenIds.length === 0;
            const targets = firstRootBranch
                ? this.getRootGrowthTargets(parent, {
                    ownAreaCount: new Set(getQuickAliveNodesByOwner(game, game.quickState, side).map(node => node.areaId)).size,
                    occupiedAreas: new Set(aliveNodes.map(node => node.areaId))
                })
                : (this.adjacency[parent.areaId] || []);
            for (const targetAreaId of targets) {
                if (!this.areaCenters[targetAreaId - 1] || occupiedBySide.has(targetAreaId)) continue;
                const result = this.quickRuleset.canGrow(game, parent, targetAreaId, {
                    ownBaseId: bases[side],
                    enemyBaseId: bases[side === 'red' ? 'blue' : 'red'],
                });
                if (!result.allowed) continue;
                const center = this.areaCenters[targetAreaId - 1];
                moves.push({
                    parentNodeId: parent.id, targetAreaId,
                    x: center[0], y: center[1], attacks: enemyAreas.has(targetAreaId),
                    budgetCost: result.budgetCost ?? 0,
                    beaconId: result.beaconId ?? null
                });
            }
        }
        const quick = game.quickState;
        if (quick?.extensions?.prune) {
            for (const node of getQuickAliveNodesByOwner(game, quick, side)) {
                if (!node.isRoot && !node.isFrozen && node.childrenIds.length === 0 && node.getDegree() === 1) {
                    moves.push({ type: 'prune', nodeId: node.id });
                }
            }
        }
        if (quick?.extensions?.cutEdge) {
            for (const child of game.getAliveNodes().filter(node => node.owner !== side && !node.isRoot && !isQuickNodePruned(quick, node.id))) {
                const parent = game.getNode(child.parentId);
                if (!parent || parent.isRoot || parent.owner === side ||
                    isQuickEdgeUnstable(quick, parent.id, child.id)) continue;
                moves.push({ type: 'cut-edge', parentId: parent.id, childId: child.id });
            }
        }
        return moves;
    }

    simulateMove(game, move, side, bases, { alreadyValidated = false } = {}) {
        if (this.legacyMode) return super.simulateMove(game, move, side, bases, { alreadyValidated });
        const next = game.clone();
        next.currentTurn = side;
        const enemy = side === 'red' ? 'blue' : 'red';
        if (move.type === 'prune') {
            const result = this.quickRuleset.executePruneAction(next, move.nodeId, side);
            if (!result.ok) return null;
        } else if (move.type === 'cut-edge') {
            const result = this.quickRuleset.executeCutEdgeAction(next, move.parentId, move.childId, side);
            if (!result.ok) return null;
        } else {
            const result = this.quickRuleset.executeGrowthAction({
                gameState: next, mapAreas: this.mapAreas,
                parentNodeId: move.parentNodeId, targetAreaId: move.targetAreaId,
                owner: side, ownBaseId: bases[side], enemyBaseId: bases[enemy]
            });
            if (!result.ok) return null;
            const child = result.node;
            if (move.targetAreaId === bases[enemy]) {
                next.isGameOver = true;
                return next;
            }
            const defender = next.getAliveNodes().find(node =>
                node.id !== child.id && node.owner === enemy && node.areaId === move.targetAreaId
            );
            if (defender) {
                const combat = this.quickRuleset.resolveCombat(next, child, defender);
                this.quickRuleset.applyCombatResult(next, combat);
            }
        }
        const victory = this.quickRuleset.getVictoryResult(next);
        if (victory) {
            next.isGameOver = true;
            return next;
        }
        this.quickRuleset.advanceTurn(next);
        if (this.quickRuleset.getVictoryResult(next)) next.isGameOver = true;
        return next;
    }

    simulatePass(game, side) {
        if (this.legacyMode) return super.simulatePass(game, side);
        const next = game.clone();
        next.currentTurn = side;
        this.quickRuleset.advanceTurn(next);
        if (this.quickRuleset.getVictoryResult(next)) next.isGameOver = true;
        return next;
    }
}
