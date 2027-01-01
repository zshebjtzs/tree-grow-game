import { QuickRuleset } from './QuickRuleset.js';
import { generateFrontierTerritories, getFrontierTerritoryOwner, restoreFrontierTerritories, serializeFrontierTerritories } from './FrontierTerritory.js';
import { FrontierScoreTracker } from './FrontierScoreTracker.js';

const VALID_SIDES = new Set(['red', 'blue']);

/**
 * Frontier inherits Quick growth and fortress rules, then adds fixed territory
 * boundaries, permanent root protection and live territory scoring. The shared
 * chess clock resolves the final score when the fixed time control expires.
 */
export class FrontierRuleset extends QuickRuleset {
    #territories = null;
    #scoreTracker = null;

    constructor(options = {}) {
        super({ ...options, allowRootRegrowth: true, _quickLegacyMode: true });
        this.mapManager = options.mapManager;
        this.id = 'frontier';
        this.rulesVersion = 1;
        this.initialRootCount = 2;
    }

    initializeTerritories(redBaseId, blueBaseId) {
        this.#territories = generateFrontierTerritories({
            areas: this.mapManager.areas,
            adjacency: this.adjacency,
            redBaseId,
            blueBaseId
        });
        this.#scoreTracker = new FrontierScoreTracker(this.#territories);
        return this.#territories;
    }

    get territories() {
        return this.#territories;
    }

    getTerritoryOwner(areaId) {
        return getFrontierTerritoryOwner(this.#territories, areaId);
    }

    getTerritoryConfig() {
        return this.#territories ? serializeFrontierTerritories(this.#territories) : null;
    }

    restoreTerritories(config) {
        this.#territories = restoreFrontierTerritories({ territories: config, areas: this.mapManager.areas,
            adjacency: this.adjacency, redBaseId: config?.redBaseId, blueBaseId: config?.blueBaseId });
        this.#scoreTracker = new FrontierScoreTracker(this.#territories);
        return this.#territories;
    }

    getCentralArea() {
        if (!this.#territories) return null;
        return Object.freeze({
            areaId: this.#territories.centralAreaId,
            value: this.#territories.centralValue
        });
    }

    canGrow(gameState, parentNode, targetAreaId, options = {}) {
        if (!this.#territories) {
            return { allowed: false, reason: '边境争夺领土尚未初始化' };
        }
        if (!VALID_SIDES.has(parentNode?.owner)) {
            return { allowed: false, reason: '生长起点所属方无效' };
        }
        const territoryOwner = this.getTerritoryOwner(targetAreaId);
        if (territoryOwner === null) {
            return { allowed: false, reason: '目标区域不存在' };
        }
        if (territoryOwner !== 'neutral' && territoryOwner !== parentNode.owner) {
            return { allowed: false, reason: '不能进入敌方专属领土' };
        }
        return super.canGrow(gameState, parentNode, targetAreaId, options);
    }

    getLegalGrowthAreas(gameState, parentNode, areaIds, options = {}) {
        if (!Array.isArray(areaIds)) {
            throw new TypeError('areaIds must be an array');
        }
        return areaIds.filter(areaId => this.canGrow(gameState, parentNode, areaId, options).allowed);
    }

    executeGrowthAction(options = {}) {
        const parentNode = options.gameState?.getNode?.(options.parentNodeId);
        const validation = this.canGrow(
            options.gameState,
            parentNode,
            options.targetAreaId,
            options
        );
        if (!validation.allowed) {
            return { ok: false, reason: validation.reason, node: null, action: null };
        }
        return super.executeGrowthAction(options);
    }

    resolveCombat(gameState, invadingNode, defenderNode) {
        const result = super.resolveCombat(gameState, invadingNode, defenderNode);
        const rootIds = new Set(
            gameState.getAliveNodes().filter(node => node.isRoot).map(node => node.id)
        );
        return Object.freeze({
            ...result,
            nodesToDelete: Object.freeze(result.nodesToDelete.filter(id => !rootIds.has(id)))
        });
    }

    applyCombatResult(gameState, combatResult) {
        if (!gameState || !Array.isArray(combatResult?.nodesToDelete)) {
            throw new TypeError('Frontier combat application requires a GameState and combat result');
        }
        const protectedResult = {
            ...combatResult,
            nodesToDelete: combatResult.nodesToDelete.filter(id => !gameState.getNode(id)?.isRoot)
        };
        return super.applyCombatResult(gameState, protectedResult);
    }

    getScoreSnapshot(gameState) {
        if (!this.#scoreTracker) {
            throw new TypeError('Frontier scoring requires initialized territories');
        }
        return this.#scoreTracker.getSnapshot(gameState);
    }

    getVictoryResult() {
        // Frontier never ends through base invasion or root destruction.
        // The shared chess clock resolves the final score when time expires.
        return null;
    }
}

export const FRONTIER_RULESET = Object.freeze({
    id: 'frontier',
    rulesVersion: 1,
    createRuntime: options => new FrontierRuleset(options)
});
