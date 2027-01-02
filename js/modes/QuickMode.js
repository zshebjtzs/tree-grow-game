/**
 * Quick mode identity and provider capabilities.
 *
 * Quick uses its own search AI provider and the shared GameState-based
 * persistence/replay protocol and supports the shared optional chess clock.
 */
export const QUICK_MODE = Object.freeze({
    id: 'quick',
    name: '快攻模式',
    rulesetId: 'quick',
    rulesVersion: 2,
    rulesetVersion: '1.1',
    aiProviderId: 'quick-search',
    capabilities: Object.freeze({ clock: true, maxAISides: 1, persistence: true, replay: true })
});
