import { QuickAIAdapter } from './QuickAIAdapter.js';
import { QuickRuleEngine } from '../modes/QuickRuleset.js';
import { resolveCombat } from '../game/CombatResolver.js';

class FrontierRuleEngine extends QuickRuleEngine {
    constructor(adjacency, maxFortresses, territoryOwnerByArea) {
        super({ adjacency }, maxFortresses, { allowRootRegrowth: true });
        if (!territoryOwnerByArea || typeof territoryOwnerByArea !== 'object' ||
            Array.isArray(territoryOwnerByArea)) {
            throw new TypeError('Frontier AI requires fixed territory ownership');
        }
        this.territoryOwnerByArea = territoryOwnerByArea;
    }

    canGrow(gameState, parentNode, targetAreaId, options = {}) {
        const territoryOwner = this.territoryOwnerByArea[targetAreaId];
        if (territoryOwner === undefined) {
            return { allowed: false, reason: '目标区域不存在' };
        }
        if (territoryOwner !== 'neutral' && territoryOwner !== parentNode?.owner) {
            return { allowed: false, reason: '不能进入敌方专属领土' };
        }
        return super.canGrow(gameState, parentNode, targetAreaId, options);
    }
}

/** Quick search with Frontier territory, scoring and permanent-root semantics. */
export class FrontierAIAdapter extends QuickAIAdapter {
    constructor({ adjacency, areaCenters, profile, maxFortresses, territoryOwnerByArea, centralAreaId, centralValue } = {}) {
        super({ adjacency, areaCenters, profile, maxFortresses });
        if (!Number.isSafeInteger(centralAreaId) || !Number.isSafeInteger(centralValue)) {
            throw new TypeError('Frontier AI requires a valid central scoring area');
        }
        this.territoryOwnerByArea = territoryOwnerByArea;
        this.centralAreaId = centralAreaId;
        this.centralValue = centralValue;
        this.ruleEngine = new FrontierRuleEngine(this.adjacency, maxFortresses, territoryOwnerByArea);

        const baseEvaluator = this.positionEvaluator;
        const scoreDifference = (game, perspective) => {
            const values = { red: 0, blue: 0 };
            const byArea = new Map();
            for (const node of game.getAliveNodes()) {
                if (!byArea.has(node.areaId)) byArea.set(node.areaId, []);
                byArea.get(node.areaId).push(node);
            }
            for (const [areaKey, owner] of Object.entries(this.territoryOwnerByArea)) {
                if (owner !== 'neutral') continue;
                const areaId = Number(areaKey);
                const nodes = byArea.get(areaId) || [];
                const root = nodes.find(node => node.isRoot);
                const occupiedOwners = new Set(nodes.map(node => node.owner));
                const controller = root?.owner || (occupiedOwners.size === 1 ? [...occupiedOwners][0] : null);
                if (controller) values[controller] += areaId === this.centralAreaId ? this.centralValue : 1;
            }
            return values[perspective] - values[perspective === 'red' ? 'blue' : 'red'];
        };
        this.positionEvaluator = {
            scoreMove: (game, move, side, bases, nextState = null) => {
                const next = nextState || this.simulateMove(game, move, side, bases, { alreadyValidated: true });
                const before = scoreDifference(game, side);
                const after = next ? scoreDifference(next, side) : before;
                return baseEvaluator.scoreMove(game, move, side, bases, next) + (after - before) * 32;
            },
            evaluateState: (game, perspective, bases) =>
                baseEvaluator.evaluateState(game, perspective, bases) + scoreDifference(game, perspective) * 48
        };
    }

    simulateMove(game, move, side, bases, { alreadyValidated = false } = {}) {
        const next = game.clone();
        next.currentTurn = side;
        const parent = next.getNode(move.parentNodeId);
        if (!parent) return null;
        if (!alreadyValidated) {
            const validation = this.ruleEngine.canGrow(next, parent, move.targetAreaId, {
                ownBaseId: bases[side],
                enemyBaseId: bases[side === 'red' ? 'blue' : 'red']
            });
            if (!validation.allowed) return null;
        }
        const child = next.addNode(parent.id, move.x, move.y, move.targetAreaId, side);
        if (!child) return null;

        const enemy = side === 'red' ? 'blue' : 'red';
        const defender = next.getAliveNodes().find(node =>
            node.id !== child.id && node.owner === enemy && node.areaId === move.targetAreaId
        );
        if (defender) {
            const combat = resolveCombat(next, child, defender);
            const protectedDeletes = combat.nodesToDelete.filter(id => !next.getNode(id)?.isRoot);
            if (protectedDeletes.length) next.deleteNodes(protectedDeletes);
            if (combat.freezeTargetId) {
                const frozen = next.getNode(combat.freezeTargetId);
                if (frozen) frozen.isFrozen = true;
            }
        }

        for (const node of next.getAliveNodesByOwner(side)) node.isFrozen = false;
        next.switchTurn();
        return next;
    }
}
