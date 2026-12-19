/** Single Trunk is Classic with one authoritative growth constraint. */
export const SINGLE_TRUNK_MODE = Object.freeze({
    id: 'single-trunk',
    name: '单干线模式',
    rulesetId: 'single-trunk',
    rulesVersion: 1,
    aiProviderId: 'single-trunk-search',
    capabilities: Object.freeze({ clock: true, maxAISides: 1, persistence: true, replay: true })
});
