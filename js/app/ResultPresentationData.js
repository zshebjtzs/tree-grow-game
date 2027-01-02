/**
 * Compose authoritative match and ruleset snapshots with display-only context.
 * This module performs no rules, history, or topology calculations.
 */
export function createQuickStatisticsSummary(quickState) {
    if (quickState == null) return null;
    if (quickState.version !== 2 || !quickState.budgets || !quickState.beaconScore ||
        !quickState.statistics || !['red', 'blue'].every(side =>
            Number.isSafeInteger(quickState.budgets[side]?.current) &&
            Number.isSafeInteger(quickState.budgets[side]?.maximum) &&
            Number.isSafeInteger(quickState.budgets[side]?.spent) &&
            Number.isSafeInteger(quickState.beaconScore[side]))) {
        throw new TypeError('Quick v2 统计摘要需要有效的拓扑状态');
    }
    const sides = Object.fromEntries(['red', 'blue'].map(side => [side, Object.freeze({
        budget: quickState.budgets[side].current,
        budgetMaximum: quickState.budgets[side].maximum,
        budgetSpent: quickState.budgets[side].spent,
        beaconScore: quickState.beaconScore[side],
        growths: quickState.statistics.growths[side],
        attacks: quickState.statistics.attacks[side],
        destroyedNodes: quickState.statistics.destroyedNodes[side],
        fortressCreations: quickState.statistics.fortressCreations[side],
        beaconsCaptured: quickState.statistics.beaconsCaptured[side],
        debt: quickState.debt?.[side] || 0,
        borrowedTotal: quickState.ledger?.[side]?.borrowedTotal || 0,
        repaidTotal: quickState.ledger?.[side]?.repaidTotal || 0,
        grossSpent: quickState.ledger?.[side]?.grossSpent ?? quickState.budgets[side].spent ?? 0,
        recovered: quickState.ledger?.[side]?.recovered ?? quickState.budgets[side].gained ?? 0,
        netSpent: quickState.ledger?.[side]
            ? quickState.ledger[side].grossSpent - quickState.ledger[side].recovered
            : (quickState.budgets[side].spent ?? 0) - (quickState.budgets[side].gained ?? 0),
        prunes: quickState.extensionStatistics?.prunes?.[side] || 0,
        cuts: quickState.extensionStatistics?.cuts?.[side] || 0,
        stabilized: quickState.extensionStatistics?.stabilized?.[side] || 0,
        relayCaptures: quickState.extensionStatistics?.relayCaptures?.[side] || 0,
        linksBroken: quickState.extensionStatistics?.linksBroken?.[side] || 0
    })]));
    return Object.freeze({
        phase: quickState.phase,
        round: quickState.round,
        ply: quickState.ply,
        suddenDeathRounds: quickState.suddenDeathRounds,
        beaconsExpired: quickState.statistics.beaconsExpired,
        rulesetVersion: quickState.rulesetVersion || '1.0',
        sides: Object.freeze(sides)
    });
}

export function createResultPresentationData({
    matchResult,
    matchConfig = null,
    mapMetadata = {},
    finalTopology = null,
    quickState = null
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
        topology: finalTopology ?? null,
        quickStatistics: createQuickStatisticsSummary(quickState)
    });
}
