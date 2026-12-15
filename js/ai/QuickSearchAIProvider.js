import { AIController } from './AIController.js';
import { getDifficultyProfile } from './DifficultyProfiles.js';
import { QuickAIAdapter } from './QuickAIAdapter.js';

/** Search provider for Quick; it shares the Classic search stack but not its rules. */
export class QuickSearchAIProvider {
    constructor({
        modeId,
        rulesetId,
        difficulty,
        adjacency,
        areaCenters,
        rulesetConfig
    } = {}) {
        if (modeId !== 'quick' || rulesetId !== 'quick') {
            throw new RangeError(`Quick Search AI does not support mode/ruleset: ${modeId}/${rulesetId}`);
        }

        const profile = getDifficultyProfile(difficulty);
        const adapter = new QuickAIAdapter({
            adjacency,
            areaCenters,
            profile,
            maxFortresses: rulesetConfig?.maxFortresses
        });

        this.id = 'quick-search';
        this.controller = new AIController(difficulty, adjacency, areaCenters, adapter);
    }

    decide({ gameStateData, playerSide, onProgress = null } = {}) {
        if (!gameStateData || typeof gameStateData !== 'object') {
            throw new TypeError('Quick Search AI requires a game state snapshot');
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

export const QUICK_SEARCH_AI_PROVIDER = Object.freeze({
    id: 'quick-search',
    createRuntime: options => new QuickSearchAIProvider(options)
});
