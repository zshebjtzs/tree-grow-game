import { RuleEngine } from '../game/RuleEngine.js';
import { executeGrowthAction } from '../game/GrowthActionService.js';
import { ClassicRuleset } from './ClassicRuleset.js';

export function getQuickFortressLimit(areaCount) {
    if (!Number.isSafeInteger(areaCount) || areaCount < 1) {
        throw new TypeError('Quick mode areaCount must be a positive safe integer');
    }
    return Math.floor(Math.sqrt(areaCount / 10));
}

function validateQuickConfig({ mapManager, areaCount, maxFortresses }) {
    if (!mapManager || typeof mapManager !== 'object') {
        throw new TypeError('QuickRuleset requires a map manager');
    }
    const resolvedAreaCount = areaCount ?? mapManager.areas?.length;
    const upperLimit = getQuickFortressLimit(resolvedAreaCount);
    if (!Number.isSafeInteger(maxFortresses) || maxFortresses < 0 || maxFortresses > upperLimit) {
        throw new RangeError(`maxFortresses must be an integer between 0 and ${upperLimit}`);
    }
    return { areaCount: resolvedAreaCount, maxFortresses };
}

/**
 * Quick's rules are Classic rules plus its fortress-specific growth limits.
 * The underlying RuleEngine remains shared and unchanged, so Classic behavior
 * is not affected by this mode.
 */
export class QuickRuleEngine extends RuleEngine {
    constructor(mapManager, maxFortresses, { allowRootRegrowth = false } = {}) {
        super(mapManager);
        this.maxFortresses = maxFortresses;
        this.allowRootRegrowth = allowRootRegrowth === true;
    }

    getFortressCount(gameState, owner) {
        return gameState.getAliveNodesByOwner(owner)
            .filter(node => node.getDegree() >= 4).length;
    }

    canGrow(gameState, parentNode, childAreaId, options = {}) {
        if (!gameState || !parentNode) {
            return { allowed: false, reason: '生长起点不存在' };
        }

        const canonicalParent = gameState.getNode(parentNode.id);
        if (!canonicalParent || canonicalParent !== parentNode) {
            return super.canGrow(gameState, parentNode, childAreaId, options);
        }

        if (canonicalParent.getDegree() >= 4) {
            return { allowed: false, reason: '快攻模式下堡垒节点不能继续生长' };
        }

        const baseResult = super.canGrow(gameState, canonicalParent, childAreaId, options);
        if (!baseResult.allowed) return baseResult;

        // A non-root node with degree 3 becomes a fortress when it gains
        // one more connection. Count live fortresses per owner, not globally.
        if (!canonicalParent.isRoot &&
            canonicalParent.getDegree() === 3 &&
            this.getFortressCount(gameState, canonicalParent.owner) >= this.maxFortresses) {
            return { allowed: false, reason: '已达到快攻模式堡垒数量上限' };
        }

        return baseResult;
    }
}

/**
 * Quick ruleset runtime.
 *
 * It reuses Classic state, combat, turn, and victory behavior while replacing
 * only the authoritative growth validation with Quick-specific constraints.
 */
export class QuickRuleset extends ClassicRuleset {
    #quickRuleEngine;

    constructor(options = {}) {
        const config = validateQuickConfig(options);
        super({ mapManager: options.mapManager });
        this.id = 'quick';
        this.rulesVersion = 1;
        this.areaCount = config.areaCount;
        this.mapManager = options.mapManager;
        this.maxFortresses = config.maxFortresses;
        this.initialRootCount = 2;
        this.allowRootRegrowth = options.allowRootRegrowth === true;
        this.#quickRuleEngine = new QuickRuleEngine(options.mapManager, config.maxFortresses, {
            allowRootRegrowth: this.allowRootRegrowth
        });
    }

    get adjacency() {
        return this.#quickRuleEngine.adjacency;
    }

    getInitialRootCount() {
        return this.initialRootCount;
    }

    getFortressCount(gameState, owner) {
        if (!gameState || typeof gameState.getAliveNodesByOwner !== 'function' ||
            !['red', 'blue'].includes(owner)) {
            throw new TypeError('Fortress count requires a GameState and valid side');
        }
        return this.#quickRuleEngine.getFortressCount(gameState, owner);
    }

    getLegalGrowthAreas(gameState, parentNode, areaIds, options = {}) {
        const canonicalParent = parentNode && gameState?.getNode?.(parentNode.id);
        return this.#quickRuleEngine.getLegalGrowthAreas(gameState, canonicalParent, areaIds, options);
    }

    canGrow(gameState, parentNode, targetAreaId, options = {}) {
        if (!gameState || !parentNode) {
            return { allowed: false, reason: '生长起点不存在' };
        }
        const canonicalParent = gameState.getNode(parentNode.id);
        return this.#quickRuleEngine.canGrow(gameState, canonicalParent, targetAreaId, options);
    }

    executeGrowthAction(options) {
        return executeGrowthAction({
            ...options,
            ruleEngine: this.#quickRuleEngine
        });
    }

    placeRootNode(gameState, x, y, areaId, owner) {
        if (!gameState || typeof gameState.getPlayerRootNodes !== 'function' ||
            typeof gameState.addNode !== 'function' || !['red', 'blue'].includes(owner)) {
            throw new TypeError('Quick root placement requires a GameState and valid side');
        }
        if (gameState.getPlayerRootNodes(owner).length >= this.initialRootCount) {
            return null;
        }
        return gameState.addNode(null, x, y, areaId, owner);
    }
}

export const QUICK_RULESET = Object.freeze({
    id: 'quick',
    rulesVersion: 1,
    createRuntime: options => new QuickRuleset(options)
});
