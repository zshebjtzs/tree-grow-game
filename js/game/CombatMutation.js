/**
 * Apply a resolved combat to a mutable GameState.
 * Durability protection is generic so runtime rules and AI simulations share it.
 */
export function applyCombatMutation(gameState, combatResult) {
    if (!gameState ||
        typeof gameState.deleteNodes !== 'function' ||
        typeof gameState.getNode !== 'function' ||
        !combatResult ||
        !Array.isArray(combatResult.nodesToDelete)) {
        throw new TypeError('Combat mutation requires a GameState and resolved combat result');
    }

    const protectedRootIds = Array.isArray(combatResult.protectedRootIds)
        ? combatResult.protectedRootIds
        : [];
    const frozenNodeIds = [];
    for (const rootId of protectedRootIds) {
        const root = gameState.getNode(rootId);
        if (!root || !root.isRoot || (root.remainingExtraLives ?? 0) <= 0) continue;
        root.remainingExtraLives--;
        root.isFrozen = true;
        frozenNodeIds.push(root.id);
    }

    const deletedNodeIds = gameState.deleteNodes(combatResult.nodesToDelete);
    let frozenNodeId = null;
    if (combatResult.freezeTargetId !== null && combatResult.freezeTargetId !== undefined) {
        const freezeTarget = gameState.getNode(combatResult.freezeTargetId);
        if (freezeTarget) {
            freezeTarget.isFrozen = true;
            frozenNodeId = freezeTarget.id;
            frozenNodeIds.push(freezeTarget.id);
        }
    }

    return Object.freeze({
        deletedNodeIds: Object.freeze([...deletedNodeIds]),
        frozenNodeId,
        frozenNodeIds: Object.freeze([...new Set(frozenNodeIds)]),
        protectedRootIds: Object.freeze([...protectedRootIds])
    });
}
