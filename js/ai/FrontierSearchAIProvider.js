import { AIController } from './AIController.js';
import { getDifficultyProfile } from './DifficultyProfiles.js';
import { FrontierAIAdapter } from './FrontierAIAdapter.js';

export class FrontierSearchAIProvider {
    constructor({ modeId, rulesetId, difficulty, adjacency, areaCenters, rulesetConfig } = {}) {
        if (modeId !== 'frontier' || rulesetId !== 'frontier') {
            throw new RangeError(`Frontier Search AI does not support mode/ruleset: ${modeId}/${rulesetId}`);
        }
        const adapter = new FrontierAIAdapter({
            adjacency,
            areaCenters,
            profile: getDifficultyProfile(difficulty),
            maxFortresses: rulesetConfig?.maxFortresses,
            territoryOwnerByArea: rulesetConfig?.territoryOwnerByArea,
            centralAreaId: rulesetConfig?.centralAreaId,
            centralValue: rulesetConfig?.centralValue
        });
        this.id = 'frontier-search';
        this.controller = new AIController(difficulty, adjacency, areaCenters, adapter);
    }

    decide({ gameStateData, playerSide, onProgress = null } = {}) {
        if (!gameStateData || typeof gameStateData !== 'object') {
            throw new TypeError('Frontier Search AI requires a game state snapshot');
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

export const FRONTIER_SEARCH_AI_PROVIDER = Object.freeze({
    id: 'frontier-search',
    createRuntime: options => new FrontierSearchAIProvider(options)
});
