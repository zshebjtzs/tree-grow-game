import { TreeGrowAIAdapter } from './TreeGrowAIAdapter.js';
import { SingleTrunkRuleEngine } from '../modes/SingleTrunkRuleset.js';

/** Existing search/evaluation stack with Single Trunk's authoritative rules. */
export class SingleTrunkAIAdapter extends TreeGrowAIAdapter {
    constructor({ adjacency, areaCenters, profile } = {}) {
        if (!Array.isArray(areaCenters) || areaCenters.length < 1) {
            throw new TypeError('Single Trunk AI requires a non-empty area-center list');
        }
        super({ adjacency, areaCenters, profile });
        this.ruleEngine = new SingleTrunkRuleEngine({ adjacency: this.adjacency });
    }
}
