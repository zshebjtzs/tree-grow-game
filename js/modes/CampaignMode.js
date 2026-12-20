/**
 * Campaign mode identity and current capability boundary.
 *
 * Campaign currently supports local human-vs-human play only. AI,
 * persistence, replay and campaign-specific victory objectives remain future work.
 */
export const CAMPAIGN_MODE = Object.freeze({
    id: 'campaign',
    name: '战役模式',
    rulesetId: 'campaign',
    rulesVersion: 4,
    capabilities: Object.freeze({
        clock: false,
        maxAISides: 0,
        persistence: false,
        replay: false
    })
});
