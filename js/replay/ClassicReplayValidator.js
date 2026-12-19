import { GameState } from '../game/GameState.js';
import { MatchTracker } from '../game/MatchTracker.js';

function validateClassicSnapshot(snapshot, mapManager, areaIds, redBaseId, blueBaseId) {
    if (!snapshot || typeof snapshot !== 'object' ||
        !snapshot.gameState || typeof snapshot.gameState !== 'object' ||
        !(snapshot.matchTracker === null || typeof snapshot.matchTracker === 'object') ||
        !(snapshot.lastMatchResult == null || typeof snapshot.lastMatchResult === 'object')) {
        throw new TypeError('棋谱快照结构无效');
    }

    const game = GameState.fromJSON(snapshot.gameState);
    for (const node of game.nodes) {
        if (node.x < 0 || node.x > 1800 || node.y < 0 || node.y > 1200 ||
            !areaIds.has(node.areaId) || mapManager.getAreaAtPoint(node.x, node.y) !== node.areaId) {
            throw new TypeError('棋谱节点坐标与所属地图区域不一致');
        }
        if (node.isRoot && node.areaId !== (node.owner === 'red' ? redBaseId : blueBaseId)) {
            throw new TypeError('棋谱根节点与所属方基地不一致');
        }
    }

    if (snapshot.matchTracker !== null) {
        const tracker = MatchTracker.fromJSON(snapshot.matchTracker);
        if (!tracker || tracker.events.some((event, index) =>
            !event || event.id !== index + 1 ||
            (!['red', 'blue'].includes(event.side) && !(event.type === 'VICTORY' && event.side === null && event.reason === 'timeout')) ||
            typeof event.type !== 'string' || !Number.isInteger(event.turn) ||
            !Number.isFinite(event.at))) {
            throw new TypeError('棋谱中的对局统计数据无效');
        }
    }
    if (snapshot.lastMatchResult != null &&
        (!Number.isInteger(snapshot.lastMatchResult.schemaVersion) ||
            !['red', 'blue', null].includes(snapshot.lastMatchResult.winner))) {
        throw new TypeError('棋谱中的对局结果数据无效');
    }
    return game;
}

/**
 * Classic-only semantic replay validation.
 * Generic payload integrity and history-chain checks belong to
 * ReplaySaveValidator; this module owns GameState and Classic action meaning.
 */
export class ClassicReplayValidator {
    static validate({ data, history, mapManager, areaIds }) {
        const { redBaseId, blueBaseId } = data;
        const currentGame = validateClassicSnapshot({
            gameState: data.gameState,
            matchTracker: data.matchTracker ?? null,
            lastMatchResult: data.lastMatchResult ?? null
        }, mapManager, areaIds, redBaseId, blueBaseId);

        let beforeGame = validateClassicSnapshot(
            history.initialSnapshot, mapManager, areaIds, redBaseId, blueBaseId
        );

        for (const [index, actionRecord] of history.actions.entries()) {
            const action = actionRecord.action;
            const afterGame = validateClassicSnapshot(
                actionRecord.after, mapManager, areaIds, redBaseId, blueBaseId
            );
            const nextSide = actionRecord.side === 'red' ? 'blue' : 'red';
            if (beforeGame.isGameOver || beforeGame.currentTurn !== actionRecord.side) {
                throw new TypeError(`棋谱第 ${index + 1} 步的行动方与行动前回合不一致`);
            }
            if (!afterGame.isGameOver && afterGame.currentTurn !== nextSide) {
                throw new TypeError(`棋谱第 ${index + 1} 步结束后没有正确切换行动方`);
            }

            if (action.type === 'growth') {
                if (!Number.isInteger(action.parentNodeId) || action.parentNodeId < 1 ||
                    !Number.isInteger(action.targetAreaId) || !areaIds.has(action.targetAreaId) ||
                    !Number.isInteger(action.nodeId) || action.nodeId < 1 ||
                    typeof action.isAttack !== 'boolean' ||
                    (action.path != null && (!Array.isArray(action.path) || action.path.length < 2 ||
                        !action.path.every(id => Number.isInteger(id) && areaIds.has(id))))) {
                    throw new TypeError(`棋谱第 ${index + 1} 步的生长行动字段无效`);
                }
                const parent = beforeGame.getNode(action.parentNodeId);
                if (!parent || parent.owner !== actionRecord.side || parent.isDestroyed ||
                    action.nodeId !== beforeGame.nodeIdCounter + 1 ||
                    afterGame.nodeIdCounter !== action.nodeId) {
                    throw new TypeError(`棋谱第 ${index + 1} 步引用了无效的父节点或新节点编号`);
                }
                if (action.path != null) {
                    if (action.path[0] !== parent.areaId ||
                        action.path[action.path.length - 1] !== action.targetAreaId) {
                        throw new TypeError(`棋谱第 ${index + 1} 步的生长路径端点无效`);
                    }
                    for (let pathIndex = 1; pathIndex < action.path.length; pathIndex++) {
                        const from = action.path[pathIndex - 1];
                        const to = action.path[pathIndex];
                        if (!(mapManager.adjacency[from] || []).includes(to)) {
                            throw new TypeError(`棋谱第 ${index + 1} 步包含不连通的地图路径`);
                        }
                    }
                }
            } else if (action.type === 'skip') {
                if (afterGame.nodeIdCounter !== beforeGame.nodeIdCounter ||
                    afterGame.isGameOver || afterGame.currentTurn !== nextSide) {
                    throw new TypeError(`棋谱第 ${index + 1} 步的跳过回合状态无效`);
                }
            } else {
                throw new TypeError(`棋谱第 ${index + 1} 步包含未知行动类型`);
            }
            beforeGame = afterGame;
        }

        return currentGame;
    }
}
