/**
 * Compose the already-authoritative result snapshot with display-only context.
 * This module deliberately performs no rules, history, or topology calculations.
 */
export function createResultPresentationData({
    matchResult,
    matchConfig = null,
    mapMetadata = {},
    finalTopology = null
} = {}) {
    if (!matchResult || typeof matchResult !== 'object' ||
        !matchResult.players || !matchResult.events || !Number.isFinite(matchResult.durationMs)) {
        throw new TypeError('对局结算展示需要有效的 MatchResult 快照');
    }
    const areaCount = Number.isSafeInteger(mapMetadata.areaCount) && mapMetadata.areaCount > 0
        ? mapMetadata.areaCount
        : null;
    const seed = Number.isSafeInteger(mapMetadata.seed) && mapMetadata.seed >= 0
        ? mapMetadata.seed
        : null;
    return Object.freeze({
        result: matchResult,
        playersConfig: matchResult.playersConfig ?? matchConfig?.players ?? null,
        map: Object.freeze({ areaCount, seed }),
        topology: finalTopology ?? null
    });
}
