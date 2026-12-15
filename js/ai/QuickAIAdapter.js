import { TreeGrowAIAdapter } from './TreeGrowAIAdapter.js';
import { QuickRuleEngine, getQuickFortressLimit } from '../modes/QuickRuleset.js';

/**
 * Reuses TreeGrow's search/evaluation contract while enforcing Quick's
 * fortress constraints during candidate generation and move simulation.
 */
export class QuickAIAdapter extends TreeGrowAIAdapter {
    constructor({ adjacency, areaCenters, profile, maxFortresses } = {}) {
        if (!Array.isArray(areaCenters) || areaCenters.length < 1) {
            throw new TypeError('Quick AI requires a non-empty area-center list');
        }
        const maximum = getQuickFortressLimit(areaCenters.length);
        if (!Number.isSafeInteger(maxFortresses) || maxFortresses < 0 || maxFortresses > maximum) {
            throw new RangeError(`Quick AI maxFortresses must be between 0 and ${maximum}`);
        }

        super({ adjacency, areaCenters, profile });
        this.ruleEngine = new QuickRuleEngine({ adjacency: this.adjacency }, maxFortresses);
    }
}
