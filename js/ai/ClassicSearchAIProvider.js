import { AIController } from './AIController.js';
import { createAIAdapter } from './AIAdapterRegistry.js';
import { getDifficultyProfile } from './DifficultyProfiles.js';

/** Provider wrapper for the existing Classic search/tactical AI stack. */
export class ClassicSearchAIProvider {
    constructor({ modeId, rulesetId, difficulty, adjacency, areaCenters } = {}) {
        if (modeId !== 'classic' || rulesetId !== 'classic') {
            throw new RangeError(`Classic Search AI does not support mode/ruleset: ${modeId}/${rulesetId}`);
        }
        const profile = getDifficultyProfile(difficulty);
        const adapter = createAIAdapter('tree-grow', { adjacency, areaCenters, profile });
        this.id = 'classic-search';
        this.controller = new AIController(difficulty, adjacency, areaCenters, adapter);
    }

    decide({ gameStateData, playerSide, onProgress = null } = {}) {
        if (!gameStateData || typeof gameStateData !== 'object') {
            throw new TypeError('Classic Search AI requires a game state snapshot');
        }
        if (onProgress !== null && typeof onProgress !== 'function') {
            throw new TypeError('AI progress callback must be a function');
        }
        this.controller.onProgress = onProgress;
        const move = this.controller.getBestMove(gameStateData, playerSide);
        return Object.freeze({
            move,
            explanation: this.controller.lastDecisionExplanation,
            searchStats: this.controller.lastSearchStats
        });
    }
}

export const CLASSIC_SEARCH_AI_PROVIDER = Object.freeze({
    id: 'classic-search',
    createRuntime: options => new ClassicSearchAIProvider(options)
});
