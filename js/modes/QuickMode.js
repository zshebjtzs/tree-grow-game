/**
 * Quick mode identity and provider capabilities.
 *
 * Quick uses its own search AI provider. Persistence/replay and clock
 * integration remain intentionally unavailable until their dedicated phases.
 */
export const QUICK_MODE = Object.freeze({
    id: 'quick',
    name: '快攻模式',
    rulesetId: 'quick',
    rulesVersion: 1,
    aiProviderId: 'quick-search',
    capabilities: Object.freeze({ clock: false, maxAISides: 1, persistence: true, replay: true })
});
