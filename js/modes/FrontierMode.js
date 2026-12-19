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

/** Convert the live turn-clock snapshot into its persisted, per-side representation. */
export function createFrontierDecisionClockSaveData(snapshot, fallbackActiveSide) {
    if (!snapshot?.remainingMs || typeof snapshot.remainingMs !== 'object') {
        throw new TypeError('Invalid Frontier decision clock snapshot');
    }
    const activeSide = snapshot.activeSide ?? fallbackActiveSide;
    if (!['red', 'blue'].includes(activeSide)) {
        throw new TypeError('Invalid Frontier decision clock active side');
    }
    const remainingMs = {};
    for (const side of ['red', 'blue']) {
        const value = snapshot.remainingMs[side];
        if (!Number.isFinite(value) || value < 0) {
            throw new TypeError(`Invalid Frontier decision clock balance: ${side}`);
        }
        // MatchClock initializes each side with its 30-second base duration;
        // a side that has not taken its first turn still has the 4-second turn allowance.
        remainingMs[side] = Math.floor(Math.min(value, FRONTIER_DECISION_TIME_MS));
    }
    return Object.freeze({ version: 1, remainingMs: Object.freeze(remainingMs), activeSide });
}
