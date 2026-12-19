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

    constructor({ mapManager, rootExtraLives = 0 } = {}) {
        if (!mapManager || typeof mapManager !== 'object') {
            throw new TypeError('ClassicRuleset requires a map manager');
        }

        if (!Number.isSafeInteger(rootExtraLives) || rootExtraLives < 0) {
            throw new RangeError('rootExtraLives must be a non-negative safe integer');
        }
        this.rootExtraLives = rootExtraLives;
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
        const canonicalParent = parentNode && gameState?.getNode?.(parentNode.id);
        return this.#ruleEngine.getLegalGrowthAreas(gameState, canonicalParent, areaIds, options);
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
        const root = gameState.addNode(null, x, y, areaId, owner);
        if (root) {
            root.maxExtraLives = this.rootExtraLives;
            root.remainingExtraLives = this.rootExtraLives;
        }
        return root;
    }

    applyCombatResult(gameState, combatResult) {
        if (!gameState ||
            typeof gameState.deleteNodes !== 'function' ||
            typeof gameState.getNode !== 'function' ||
            !combatResult ||
            !Array.isArray(combatResult.nodesToDelete)) {
            throw new TypeError('Classic combat application requires a GameState and combat result');
        }

        const protectedRootIds = Array.isArray(combatResult.protectedRootIds)
            ? combatResult.protectedRootIds
            : [];
        const frozenNodeIds = [];
        for (const rootId of protectedRootIds) {
            const root = gameState.getNode(rootId);
            if (!root || !root.isRoot || (root.remainingExtraLives ?? 0) <= 0) continue;
            root.remainingExtraLives--;
            root.isFrozen = true;
            frozenNodeIds.push(root.id);
        }
        const deletedNodeIds = gameState.deleteNodes(combatResult.nodesToDelete);
        let frozenNodeId = null;
        if (combatResult.freezeTargetId !== null && combatResult.freezeTargetId !== undefined) {
            const freezeTarget = gameState.getNode(combatResult.freezeTargetId);
            if (freezeTarget) {
                freezeTarget.isFrozen = true;
                frozenNodeId = freezeTarget.id;
                frozenNodeIds.push(freezeTarget.id);
            }
        }

        return Object.freeze({
            deletedNodeIds: Object.freeze([...deletedNodeIds]),
            frozenNodeId,
            frozenNodeIds: Object.freeze([...new Set(frozenNodeIds)]),
            protectedRootIds: Object.freeze([...protectedRootIds])
        });
    }

    getPresentationSnapshot(gameState, selectedNodeId = null) {
        if (!gameState || typeof gameState.getAliveNodes !== 'function') {
            throw new TypeError('Classic presentation query requires a GameState');
        }
        const aliveNodes = this.getAliveNodes(gameState);
        return Object.freeze({
            currentTurn: this.getCurrentTurn(gameState),
            isGameOver: this.isGameOver(gameState),
            aliveNodes,
            aliveNodeCounts: Object.freeze({
                red: gameState.getAliveNodesByOwner('red').length,
                blue: gameState.getAliveNodesByOwner('blue').length
            }),
            rootCounts: Object.freeze({
                red: gameState.getPlayerRootNodes('red').length,
                blue: gameState.getPlayerRootNodes('blue').length
            }),
            selectedNode: selectedNodeId === null ? null : this.getNode(gameState, selectedNodeId)
        });
    }

    getCurrentTurn(gameState) {
        if (!gameState || !['red', 'blue'].includes(gameState.currentTurn)) {
            throw new TypeError('Classic turn query requires a valid GameState');
        }
        return gameState.currentTurn;
    }

    isGameOver(gameState) {
        if (!gameState || typeof gameState.isGameOver !== 'boolean') {
            throw new TypeError('Classic terminal-state query requires a GameState');
        }
        return gameState.isGameOver;
    }

    getNode(gameState, nodeId) {
        if (!gameState || typeof gameState.getNode !== 'function') {
            throw new TypeError('Classic node query requires a GameState');
        }
        const node = gameState.getNode(nodeId);
        return node ? Object.freeze({ ...node, childrenIds: Object.freeze([...node.childrenIds]) }) : null;
    }

    getAliveNodes(gameState, owner = null) {
        if (!gameState || typeof gameState.getAliveNodes !== 'function') {
            throw new TypeError('Classic node query requires a GameState');
        }
        const nodes = owner === null
            ? gameState.getAliveNodes()
            : gameState.getAliveNodesByOwner(owner);
        return Object.freeze(nodes.map(node => Object.freeze({
            ...node,
            childrenIds: Object.freeze([...node.childrenIds])
        })));
    }

    getPlayerRootNodes(gameState, owner) {
        if (!gameState || typeof gameState.getPlayerRootNodes !== 'function' ||
            !['red', 'blue'].includes(owner)) {
            throw new TypeError('Classic root query requires a GameState and valid side');
        }
        return Object.freeze(gameState.getPlayerRootNodes(owner).map(node => Object.freeze({
            ...node,
            childrenIds: Object.freeze([...node.childrenIds])
        })));
    }

    canGrow(gameState, parentNode, targetAreaId, options = {}) {
        if (!gameState || !parentNode) {
            return { allowed: false, reason: '生长起点不存在' };
        }
        const canonicalParent = gameState.getNode(parentNode.id);
        return this.#ruleEngine.canGrow(gameState, canonicalParent, targetAreaId, options);
    }

    createAIRequestData(gameState, mapAreas, { redBaseId, blueBaseId } = {}) {
        if (!gameState || typeof gameState.toJSON !== 'function' || !Array.isArray(mapAreas)) {
            throw new TypeError('Classic AI request requires a GameState and map areas');
        }
        return Object.freeze({
            gameStateData: gameState.toJSON(),
            adjacency: this.#ruleEngine.adjacency,
            areaCenters: Object.freeze(mapAreas.map(area => Object.freeze([...area.center]))),
            redBaseId,
            blueBaseId
        });
    }

    resolveTutorialAction(gameState, result, owner, { ownBaseId, enemyBaseId } = {}) {
        if (!gameState || !result?.node || !['red', 'blue'].includes(owner) ||
            !Number.isInteger(ownBaseId) || !Number.isInteger(enemyBaseId)) {
            throw new TypeError('Classic tutorial resolution requires a valid action and match sides');
        }
        if (result.node.areaId === enemyBaseId) {
            this.markGameOver(gameState);
            return Object.freeze({ ended: true, winner: owner, reason: 'enemy_base_reached', combat: null });
        }

        const defender = gameState.getAliveNodes().find(node =>
            node.id !== result.node.id && node.owner !== owner && node.areaId === result.node.areaId
        );
        let combat = null;
        let mutation = null;
        if (defender) {
            combat = this.resolveCombat(gameState, result.node, defender);
            mutation = this.applyCombatResult(gameState, combat);
        }

        const victory = this.getVictoryResult(gameState);
        if (victory) {
            this.markGameOver(gameState);
            return Object.freeze({ ended: true, ...victory, combat, mutation });
        }
        return Object.freeze({ ended: false, winner: null, reason: null, combat, mutation });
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
