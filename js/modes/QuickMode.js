/**
 * Quick mode identity and provider capabilities.
 *
 * Q2 enables human-vs-human Quick matches. AI, persistence/replay, and clock
 * integration remain intentionally unavailable until their dedicated phases.
 */
export const QUICK_MODE = Object.freeze({
    id: 'quick',
    name: '快攻模式',
    rulesetId: 'quick',
    rulesVersion: 1,
    capabilities: Object.freeze({ clock: false })
});
