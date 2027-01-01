import { TreeGrowAIAdapter } from './TreeGrowAIAdapter.js';
import { QuickRuleset } from '../modes/QuickRuleset.js';
import { QUICK_DEFAULTS } from '../modes/QuickTopologyState.js';

/**
 * Quick v2 search adapter. Every simulated action is resolved by the same
 * QuickRuleset used by the live match, including budget, combat rewards,
 * beacon control and round settlement.
 */
export class QuickAIAdapter extends TreeGrowAIAdapter {
    constructor({ adjacency, areaCenters, profile, rulesetConfig = {} } = {}) {
        if (!Array.isArray(areaCenters) || areaCenters.length < 24 || areaCenters.length > 40) {
            throw new TypeError('Quick v2 AI requires 24–40 area centers');
        }
        const mapAreas = areaCenters.map((center, index) => ({ id: index + 1, center }));
        const mapManager = { areas: mapAreas, adjacency: adjacency || {} };
        super({ adjacency, areaCenters, profile });
        this.mapAreas = mapAreas;
        this.quickRuleset = new QuickRuleset({
            mapManager, areaCount: mapAreas.length,
            seed: Number.isSafeInteger(rulesetConfig.seed) ? rulesetConfig.seed : 0
        });
        this.ruleEngine = this.quickRuleset;
        const baseScoreMove = this.positionEvaluator.scoreMove.bind(this.positionEvaluator);
        const baseEvaluateState = this.positionEvaluator.evaluateState.bind(this.positionEvaluator);
        this.positionEvaluator.scoreMove = (game, move, side, bases, simulatedNext = null) => {
            const next = simulatedNext || this.simulateMove(game, move, side, bases, { alreadyValidated: true });
            return baseScoreMove(game, move, side, bases, next) +
                this.getQuickStrategicValue(next || game, side) -
                this.getQuickStrategicValue(game, side) * 0.35;
        };
        this.positionEvaluator.evaluateState = (game, perspective, bases) => {
            const enemy = perspective === 'red' ? 'blue' : 'red';
            return baseEvaluateState(game, perspective, bases) +
                this.getQuickStrategicValue(game, perspective) -
                this.getQuickStrategicValue(game, enemy);
        };
    }

    getPositionKey(state) {
        const base = super.getPositionKey(state);
        return state.quickState ? base + ':' + JSON.stringify({
            phase: state.quickState.phase, round: state.quickState.round,
            budgets: state.quickState.budgets, beaconScore: state.quickState.beaconScore,
            beacons: state.quickState.beacons.map(({ id, areaId, status, progressOwner, stableRounds }) =>
                [id, areaId, status, progressOwner, stableRounds]),
            suddenDeathRounds: state.quickState.suddenDeathRounds
        }) : base;
    }

    getQuickStrategicValue(game, side) {
        const quick = game.quickState;
        if (!quick) return 0;
        const enemy = side === 'red' ? 'blue' : 'red';
        const budget = quick.budgets?.[side]?.current || 0;
        const enemyBudget = quick.budgets?.[enemy]?.current || 0;
        let value = (quick.beaconScore?.[side] || 0) * 520 + (budget - enemyBudget) * 1.35;
        for (const beacon of quick.beacons || []) {
            if (beacon.status !== 'active') continue;
            const own = game.getAliveNodesByOwner(side);
            const opposing = game.getAliveNodesByOwner(enemy);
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
            if (beacon.progressOwner === side) value += 180 + beacon.stableRounds * 24;
            else if (beacon.progressOwner === enemy) value -= 180 + beacon.stableRounds * 24;
            if (Number.isFinite(ownDistance)) value += Math.max(0, 7 - ownDistance) * 22;
            if (Number.isFinite(enemyDistance)) value -= Math.max(0, 7 - enemyDistance) * 22;
        }
        return value;
    }

    generateMoves(game, side, bases) {
        const aliveNodes = game.getAliveNodes();
        const occupiedBySide = new Set(game.getAliveNodesByOwner(side).map(node => node.areaId));
        const enemyAreas = new Set(aliveNodes.filter(node => node.owner !== side).map(node => node.areaId));
        const context = this.quickRuleset.getLegalGrowthAreas
            ? null : this.quickRuleset.adjacency;
        const growthContext = this.quickRuleset['__unused'] || this.ruleEngine.createGrowthContext?.(game, side);
        const moves = [];
        for (const parent of game.getAliveNodesByOwner(side)) {
            if (parent.isFrozen || (parent.isRoot && parent.hasUsedRootGrowth && !this.quickRuleset.allowRootRegrowth)) continue;
            const firstRootBranch = parent.isRoot && !parent.hasUsedRootGrowth && parent.childrenIds.length === 0;
            const targets = firstRootBranch
                ? this.getRootGrowthTargets(parent, {
                    ownAreaCount: game.getAliveNodesByOwner(side).length,
                    occupiedAreas: new Set(aliveNodes.map(node => node.areaId))
                })
                : (this.adjacency[parent.areaId] || []);
            for (const targetAreaId of targets) {
                if (!this.areaCenters[targetAreaId - 1] || occupiedBySide.has(targetAreaId)) continue;
                const result = this.quickRuleset.canGrow(game, parent, targetAreaId, {
                    ownBaseId: bases[side],
                    enemyBaseId: bases[side === 'red' ? 'blue' : 'red'],
                    context: growthContext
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
        return moves;
    }

    simulateMove(game, move, side, bases, { alreadyValidated = false } = {}) {
        const next = game.clone();
        next.currentTurn = side;
        const enemy = side === 'red' ? 'blue' : 'red';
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
        const victory = this.quickRuleset.getVictoryResult(next);
        if (victory) {
            next.isGameOver = true;
            return next;
        }
        this.quickRuleset.completePlayerTurn(next, side);
        this.quickRuleset.advanceTurn(next);
        if (this.quickRuleset.getVictoryResult(next)) next.isGameOver = true;
        return next;
    }

    simulatePass(game, side) {
        const next = game.clone();
        next.currentTurn = side;
        this.quickRuleset.completePlayerTurn(next, side);
        this.quickRuleset.advanceTurn(next);
        if (this.quickRuleset.getVictoryResult(next)) next.isGameOver = true;
        return next;
    }
}
