import { RuleEngine } from '../game/RuleEngine.js';
import { executeGrowthAction } from '../game/GrowthActionService.js';
import { ClassicRuleset } from './ClassicRuleset.js';

/** Classic growth validation plus the invariant that every node has <= 1 child. */
export class SingleTrunkRuleEngine extends RuleEngine {
    canGrow(gameState, parentNode, childAreaId, options = {}) {
        if (!gameState || !parentNode) {
            return { allowed: false, reason: '生长起点不存在' };
        }
        const canonicalParent = gameState.getNode(parentNode.id);
        if (!canonicalParent || canonicalParent !== parentNode) {
            return super.canGrow(gameState, parentNode, childAreaId, options);
        }
        if (canonicalParent.childrenIds.length > 0) {
            return { allowed: false, reason: '单干线模式下，每个节点最多只能拥有一个后继节点' };
        }
        return super.canGrow(gameState, canonicalParent, childAreaId, options);
    }
}

/**
 * Single Trunk reuses Classic combat, turn, victory and state behavior.
 * Root capacity, configurable root durability and authoritative growth validation differ.
 */
export class SingleTrunkRuleset extends ClassicRuleset {
    #singleTrunkRuleEngine;

    constructor(options = {}) {
        super({ ...options, rootExtraLives: options.rootExtraLives ?? 1 });
        this.id = 'single-trunk';
        this.rulesVersion = 1;
        this.initialRootCount = 3;
        this.#singleTrunkRuleEngine = new SingleTrunkRuleEngine(options.mapManager);
    }

    get adjacency() {
        return this.#singleTrunkRuleEngine.adjacency;
    }

    getInitialRootCount() {
        return this.initialRootCount;
    }

    getLegalGrowthAreas(gameState, parentNode, areaIds, options = {}) {
        const canonicalParent = parentNode && gameState?.getNode?.(parentNode.id);
        return this.#singleTrunkRuleEngine.getLegalGrowthAreas(gameState, canonicalParent, areaIds, options);
    }

    canGrow(gameState, parentNode, targetAreaId, options = {}) {
        if (!gameState || !parentNode) {
            return { allowed: false, reason: '生长起点不存在' };
        }
        const canonicalParent = gameState.getNode(parentNode.id);
        return this.#singleTrunkRuleEngine.canGrow(gameState, canonicalParent, targetAreaId, options);
    }

    executeGrowthAction(options) {
        return executeGrowthAction({
            ...options,
            ruleEngine: this.#singleTrunkRuleEngine
        });
    }

    placeRootNode(gameState, x, y, areaId, owner) {
        if (!gameState || typeof gameState.getPlayerRootNodes !== 'function' ||
            typeof gameState.addNode !== 'function' || !['red', 'blue'].includes(owner)) {
            throw new TypeError('Single Trunk root placement requires a GameState and valid side');
        }
        if (gameState.getPlayerRootNodes(owner).length >= this.initialRootCount) return null;
        const root = gameState.addNode(null, x, y, areaId, owner);
        if (root) {
            root.maxExtraLives = this.rootExtraLives;
            root.remainingExtraLives = this.rootExtraLives;
        }
        return root;
    }
}

export const SINGLE_TRUNK_RULESET = Object.freeze({
    id: 'single-trunk',
    rulesVersion: 1,
    createRuntime: options => new SingleTrunkRuleset(options)
});
