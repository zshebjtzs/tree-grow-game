const snapshot = node => ({ id:node.id,x:node.x,y:node.y,owner:node.owner,parentId:node.parentId,areaId:node.areaId,isRoot:node.isRoot,childrenIds:[...node.childrenIds] });

/**
 * Creates a rules-fact event snapshot for presentation.
 * Localized copy is deliberately delegated to a mode-specific presenter.
 */
export function createCombatEvent(gameState, attacker, defender, result) {
    if (!gameState || !attacker || !defender || !result || !Array.isArray(result.nodesToDelete)) {
        throw new TypeError('战斗事件需要完整的规则结算结果');
    }
    if (defender.getDegree() > 3) {
        throw new Error('不能为堡垒节点创建战斗事件');
    }

    const deletedIds = new Set(result.nodesToDelete);
    const deletedRoot = gameState.getAliveNodes().find(node =>
        node.isRoot && node.owner === defender.owner && deletedIds.has(node.id)
    );
    const freezeTarget = result.freezeTargetId
        ? gameState.getNode(result.freezeTargetId) || null
        : null;
    const protectedRoots = (result.protectedRootIds || [])
        .map(id => gameState.getNode(id))
        .filter(Boolean);
    const allNodes = gameState.getAliveNodes().map(snapshot);
    const byId = new Map(allNodes.map(node => [node.id, node]));
    const affectedNodes = result.nodesToDelete.map(id => byId.get(id)).filter(Boolean);

    return Object.freeze({
        type: 'combat',
        outcome: freezeTarget ? 'branch-cut' : protectedRoots.length ? 'root-protected' : deletedRoot ? 'tree-destroyed' : 'branch-destroyed',
        attacker: Object.freeze(byId.get(attacker.id) || snapshot(attacker)),
        defender: Object.freeze(byId.get(defender.id) || snapshot(defender)),
        deletedRoot: deletedRoot ? Object.freeze(byId.get(deletedRoot.id) || snapshot(deletedRoot)) : null,
        freezeTarget: freezeTarget ? Object.freeze(byId.get(freezeTarget.id) || snapshot(freezeTarget)) : null,
        protectedRoots: Object.freeze(protectedRoots.map(node => Object.freeze(byId.get(node.id) || snapshot(node)))),
        affectedNodes: Object.freeze(affectedNodes.map(node => Object.freeze(node))),
        allNodes: Object.freeze(allNodes.map(node => Object.freeze(node)))
    });
}
