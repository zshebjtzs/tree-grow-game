/** Frontier mode identity. Its ruleset extends Quick's growth constraints. */
export const FRONTIER_CLOCK_CONFIG = Object.freeze({ initialTimeMs: 60_000, incrementMs: 0 });
export const FRONTIER_DECISION_TIME_MS = 4_000;
export const FRONTIER_MODE = Object.freeze({
    id: 'frontier',
    name: '边境争夺',
    rulesetId: 'frontier',
    rulesVersion: 1,
    aiProviderId: 'frontier-search',
    capabilities: Object.freeze({
        clock: true,
        maxAISides: 1,
        persistence: true,
        replay: true
    })
});
