/**
 * Quick mode identity and provider capabilities.
 *
 * Quick uses its own search AI provider and the shared GameState-based
 * persistence/replay protocol. Clock integration remains a separate phase.
 */
export const QUICK_MODE = Object.freeze({
    id: 'quick',
    name: '快攻模式',
    rulesetId: 'quick',
    rulesVersion: 1,
    aiProviderId: 'quick-search',
    capabilities: Object.freeze({ clock: false, maxAISides: 1, persistence: true, replay: true })
});
