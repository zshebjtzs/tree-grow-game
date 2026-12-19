/** Frontier mode identity. Its ruleset extends Quick's growth constraints. */
export const FRONTIER_MODE = Object.freeze({
    id: 'frontier',
    name: '边境争夺',
    rulesetId: 'frontier',
    rulesVersion: 1,
    capabilities: Object.freeze({
        clock: true,
        maxAISides: 0,
        persistence: false,
        replay: false
    })
});
