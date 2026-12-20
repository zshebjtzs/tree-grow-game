/**
 * Campaign mode identity and Stage 1 capability boundary.
 *
 * Campaign currently supports local human-vs-human play only. AI,
 * persistence, replay and campaign-specific victory objectives are added
 * in later implementation stages.
 */
export const CAMPAIGN_MODE = Object.freeze({
    id: 'campaign',
    name: '战役模式',
    rulesetId: 'campaign',
    rulesVersion: 1,
    capabilities: Object.freeze({
        clock: false,
        maxAISides: 0,
        persistence: false,
        replay: false
    })
});
