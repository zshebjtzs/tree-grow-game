import { AIController } from './AIController.js';
import { getDifficultyProfile } from './DifficultyProfiles.js';
import { SingleTrunkAIAdapter } from './SingleTrunkAIAdapter.js';

/** Search provider for Single Trunk, sharing the existing difficulty/search stack. */
export class SingleTrunkSearchAIProvider {
    constructor({ modeId, rulesetId, difficulty, adjacency, areaCenters } = {}) {
        if (modeId !== 'single-trunk' || rulesetId !== 'single-trunk') {
            throw new RangeError(`Single Trunk Search AI does not support mode/ruleset: ${modeId}/${rulesetId}`);
        }
        const profile = getDifficultyProfile(difficulty);
        const adapter = new SingleTrunkAIAdapter({ adjacency, areaCenters, profile });
        this.id = 'single-trunk-search';
        this.controller = new AIController(difficulty, adjacency, areaCenters, adapter);
    }

    decide({ gameStateData, playerSide, onProgress = null } = {}) {
        if (!gameStateData || typeof gameStateData !== 'object') {
            throw new TypeError('Single Trunk AI requires a game state snapshot');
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

export const SINGLE_TRUNK_SEARCH_AI_PROVIDER = Object.freeze({
    id: 'single-trunk-search',
    createRuntime: options => new SingleTrunkSearchAIProvider(options)
});
