import { GameState } from '../game/GameState.js';
import { RuleEngine } from '../game/RuleEngine.js';
import { executeGrowthAction } from '../game/GrowthActionService.js';
import { resolveCombat } from '../game/CombatResolver.js';

/**
 * Classic's authoritative rules adapter.
 *
 * Existing algorithms remain unchanged; this runtime is the application
 * boundary for invoking them. Presentation and scheduling stay outside.
 */
export class ClassicRuleset {
    #ruleEngine;

    constructor({ mapManager } = {}) {
        if (!mapManager || typeof mapManager !== 'object') {
            throw new TypeError('ClassicRuleset requires a map manager');
        }

        this.id = 'classic';
        this.rulesVersion = 1;
        this.#ruleEngine = new RuleEngine(mapManager);
    }

    get adjacency() {
        return this.#ruleEngine.adjacency;
    }

    createInitialState() {
        return new GameState();
    }

    restoreState(snapshot) {
        return GameState.fromJSON(snapshot);
    }

    getLegalGrowthAreas(gameState, parentNode, areaIds, options = {}) {
        return this.#ruleEngine.getLegalGrowthAreas(gameState, parentNode, areaIds, options);
    }

    executeGrowthAction(options) {
        return executeGrowthAction({
            ...options,
            ruleEngine: this.#ruleEngine
        });
    }

    resolveCombat(gameState, invadingNode, defenderNode) {
        return resolveCombat(gameState, invadingNode, defenderNode);
    }

    placeRootNode(gameState, x, y, areaId, owner) {
        if (!gameState || typeof gameState.addNode !== 'function') {
            throw new TypeError('Classic root placement requires a GameState');
        }
        return gameState.addNode(null, x, y, areaId, owner);
    }

    applyCombatResult(gameState, combatResult) {
        if (!gameState ||
            typeof gameState.deleteNodes !== 'function' ||
            typeof gameState.getNode !== 'function' ||
            !combatResult ||
            !Array.isArray(combatResult.nodesToDelete)) {
            throw new TypeError('Classic combat application requires a GameState and combat result');
        }

        const deletedNodeIds = gameState.deleteNodes(combatResult.nodesToDelete);
        let frozenNodeId = null;
        if (combatResult.freezeTargetId !== null && combatResult.freezeTargetId !== undefined) {
            const freezeTarget = gameState.getNode(combatResult.freezeTargetId);
            if (freezeTarget) {
                freezeTarget.isFrozen = true;
                frozenNodeId = freezeTarget.id;
            }
        }

        return Object.freeze({
            deletedNodeIds: Object.freeze([...deletedNodeIds]),
            frozenNodeId
        });
    }

    markGameOver(gameState) {
        if (!gameState || typeof gameState !== 'object' || !('isGameOver' in gameState)) {
            throw new TypeError('Classic terminal-state update requires a GameState');
        }
        if (gameState.isGameOver) return false;
        gameState.isGameOver = true;
        return true;
    }

    getVictoryResult(gameState, {
        owner = null,
        targetAreaId = null,
        enemyBaseId = null
    } = {}) {
        if (!gameState || typeof gameState.getPlayerRootNodes !== 'function') {
            throw new TypeError('Classic victory evaluation requires a GameState');
        }

        if (targetAreaId !== null && enemyBaseId !== null && targetAreaId === enemyBaseId) {
            if (!['red', 'blue'].includes(owner)) {
                throw new TypeError('Base victory requires a valid acting side');
            }
            return Object.freeze({ winner: owner, reason: 'enemy_base_reached' });
        }

        if (gameState.getPlayerRootNodes('red').length === 0) {
            return Object.freeze({ winner: 'blue', reason: 'all_roots_destroyed' });
        }
        if (gameState.getPlayerRootNodes('blue').length === 0) {
            return Object.freeze({ winner: 'red', reason: 'all_roots_destroyed' });
        }

        return null;
    }

    advanceTurn(gameState) {
        if (!gameState ||
            typeof gameState.getAliveNodesByOwner !== 'function' ||
            typeof gameState.switchTurn !== 'function') {
            throw new TypeError('Classic turn advancement requires a GameState');
        }

        const endingOwner = gameState.currentTurn;
        const unfrozenNodeIds = [];
        for (const node of gameState.getAliveNodesByOwner(endingOwner)) {
            if (!node.isFrozen) continue;
            node.isFrozen = false;
            unfrozenNodeIds.push(node.id);
        }

        const nextOwner = gameState.switchTurn();
        return Object.freeze({
            endingOwner,
            nextOwner,
            unfrozenNodeIds: Object.freeze(unfrozenNodeIds)
        });
    }
}

export const CLASSIC_RULESET = Object.freeze({
    id: 'classic',
    rulesVersion: 1,
    createRuntime: options => new ClassicRuleset(options)
});
