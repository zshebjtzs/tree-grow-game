/**
 * The initial built-in mode.
 *
 * Provider composition is intentionally deferred until the corresponding
 * architecture phase; Phase 1 only establishes a stable mode identity.
 */
export const CLASSIC_MODE = Object.freeze({
    id: 'classic',
    name: '经典模式',
    rulesetId: 'classic',
    rulesVersion: 1,
    aiProviderId: 'classic-search',
    capabilities: Object.freeze({ clock: true, persistence: true, replay: true })
});
