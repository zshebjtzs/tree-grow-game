/**
 * Campaign sandbox mode identity.
 *
 * The first prototype is local hot-seat only and intentionally has no
 * AI, persistence, replay, or clock integration.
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
