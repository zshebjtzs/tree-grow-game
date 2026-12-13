import { GameState } from '../game/GameState.js';
import { MatchHistory } from '../game/MatchHistory.js';
import { MatchTracker } from '../game/MatchTracker.js';
import { MapManager } from '../core/MapManager.js';
import { getMatchMode } from '../app/MatchSides.js';
import { migrateSaveData } from '../storage/SaveMigration.js';
import { normalizeClockSaveData } from '../clock/ClockConfig.js';

// Compare JSON-shaped values without constructing two additional full-size
// serialized strings. Object key order is not semantically significant.
function same(a, b) {
    if (Object.is(a, b)) return true;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    if (aKeys.length !== bKeys.length) return false;
    for (const key of aKeys) {
        if (!Object.prototype.hasOwnProperty.call(b, key) || !same(a[key], b[key])) return false;
    }
    return true;
}

function validateSnapshot(snapshot, mapManager, areaIds, redBaseId, blueBaseId) {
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
            !event || event.id !== index + 1 || !['red', 'blue'].includes(event.side) ||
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

export class ReplaySaveValidator {
    static validate(rawData, { migration: suppliedMigration = null, allowUnsupportedRulesVersion = false } = {}) {
        if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
            throw new TypeError('存档必须是 JSON 对象');
        }
        const migration = suppliedMigration ?? migrateSaveData(rawData);
        if (!migration || typeof migration !== 'object' ||
            !migration.data || typeof migration.data !== 'object' ||
            !migration.report || typeof migration.report !== 'object') {
            throw new TypeError('存档迁移结果无效');
        }
        const data = migration.data;
        // Until additional modes register persistence providers, only the
        // explicitly supported Classic identity may enter the Classic path.
        if (data.modeId !== 'classic' || data.rulesetId !== 'classic' ||
            (!allowUnsupportedRulesVersion && data.rulesVersion !== 1)) {
            throw new TypeError('当前版本不支持该存档对应的游戏模式或规则版本');
        }
        const clockSave = data.clock == null ? null : normalizeClockSaveData(data.clock);
        if (!Array.isArray(data.mapSeeds) || data.mapSeeds.length < 20 || data.mapSeeds.length > 100 ||
            (data.areaCount != null && data.areaCount !== data.mapSeeds.length) ||
            (data.generationSeed != null && (!Number.isInteger(data.generationSeed) || data.generationSeed < 0 || data.generationSeed > 0xffffffff)) ||
            (data.mapGeneratorVersion != null && (!Number.isInteger(data.mapGeneratorVersion) || data.mapGeneratorVersion < 1)) ||
            !data.mapSeeds.every(seed => Array.isArray(seed) && seed.length === 2 &&
                Number.isFinite(seed[0]) && Number.isFinite(seed[1]) &&
                seed[0] >= 0 && seed[0] <= 1800 && seed[1] >= 0 && seed[1] <= 1200)) {
            throw new TypeError('存档地图种子无效或地图区域数量不正确');
        }
        if (data.gamePhase != null && data.gamePhase !== 'playing') {
            throw new TypeError('只有正式对局开始后的存档可以进入回放');
        }
        if (!Number.isInteger(data.redBaseId) || !Number.isInteger(data.blueBaseId) ||
            data.redBaseId < 1 || data.blueBaseId < 1 || data.redBaseId === data.blueBaseId) {
            throw new TypeError('存档双方基地信息无效');
        }
        const playersConfig = data.playersConfig;

        const mapManager = new MapManager(1800, 1200);
        const mapAreas = mapManager.loadMapFromSeeds(data.mapSeeds);
        const areaIds = new Set(mapAreas.map(area => area.id));
        if (!areaIds.has(data.redBaseId) || !areaIds.has(data.blueBaseId)) {
            throw new TypeError('存档基地引用了不存在的地图区域');
        }

        const currentGame = GameState.fromJSON(data.gameState);
        for (const node of currentGame.nodes) {
            if (node.x < 0 || node.x > 1800 || node.y < 0 || node.y > 1200 ||
                !areaIds.has(node.areaId) || mapManager.getAreaAtPoint(node.x, node.y) !== node.areaId) {
                throw new TypeError('当前棋盘节点与地图区域不一致');
            }
            if (node.isRoot && node.areaId !== (node.owner === 'red' ? data.redBaseId : data.blueBaseId)) {
                throw new TypeError('根节点与所属方基地不一致');
            }
        }
        if (data.matchTracker != null && !MatchTracker.fromJSON(data.matchTracker)) {
            throw new TypeError('存档对局统计数据无效');
        }

        const currentSnapshot = MatchHistory.capture({
            gameState: currentGame.toJSON(),
            matchTracker: data.matchTracker ?? null,
            lastMatchResult: data.lastMatchResult ?? null
        });

        let history;
        const warnings = [];
        if (data.matchHistory == null) {
            history = MatchHistory.start(currentSnapshot, {
                rulesetId: data.rulesetId,
                rulesetVersion: data.rulesVersion,
                historyIncomplete: true
            });
            warnings.push('该存档没有历史棋谱，只能查看保存时的局面，无法还原此前行动。');
        } else {
            history = MatchHistory.fromJSON(data.matchHistory);
        }
        if (history.rulesetId !== data.rulesetId || history.rulesetVersion !== data.rulesVersion) {
            throw new TypeError('存档元数据与棋谱规则身份不一致');
        }

        let previousSnapshot = history.initialSnapshot;
        // The initial position is validated once. Each subsequent "before"
        // snapshot must equal the already-validated previous "after" snapshot,
        // so validating it again would repeat all node and tracker checks.
        let beforeGame = validateSnapshot(
            previousSnapshot, mapManager, areaIds, data.redBaseId, data.blueBaseId
        );
        for (const [index, actionRecord] of history.actions.entries()) {
            if (!same(actionRecord.before, previousSnapshot)) {
                throw new TypeError(`棋谱第 ${index + 1} 步与前一步状态无法衔接`);
            }

            const action = actionRecord.action;
            const afterGame = validateSnapshot(
                actionRecord.after, mapManager, areaIds, data.redBaseId, data.blueBaseId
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
            previousSnapshot = actionRecord.after;
            beforeGame = afterGame;
        }

        if (!same(previousSnapshot, currentSnapshot)) {
            throw new TypeError('棋谱末端快照与存档当前棋盘不一致');
        }
        if (history.historyIncomplete && warnings.length === 0) {
            warnings.push('该棋谱只包含一个不完整历史段；历史起点之前的行动不可恢复。');
        }

        // ReplaySession only consumes the normalized history and metadata.
        // Shallow-copy the top-level save instead of duplicating every map and
        // current-position field. The validated history is passed separately.
        const normalizedData = {
            ...data,
            // The validated MatchHistory instance is returned separately. Keeping
            // the parsed JSON reference here avoids another full history clone.
            matchTracker: currentSnapshot.matchTracker,
            lastMatchResult: currentSnapshot.lastMatchResult,
            ...(clockSave ? { clock: clockSave } : {})
        };
        return {
            data: normalizedData,
            history,
            mapManager,
            mapAreas,
            currentGame,
            warnings,
            metadata: {
                modeId: data.modeId,
                rulesetId: data.rulesetId,
                rulesVersion: data.rulesVersion,
                rulesVersionSupported: data.rulesVersion === 1,
                engineVersion: data.engineVersion,
                legacyMetadata: data.legacyMetadata === true,
                mode: getMatchMode({ players: playersConfig }),
                playersConfig,
                playerSide: data.playerSide === 'blue' ? 'blue' : 'red',
                difficulty: data.difficulty || 'medium',
                redBaseId: data.redBaseId,
                blueBaseId: data.blueBaseId,
                areaCount: data.areaCount ?? data.mapSeeds.length,
                generationSeed: data.generationSeed ?? null,
                mapGeneratorVersion: data.mapGeneratorVersion ?? null,
                clock: clockSave,
                migration: migration.report
            }
        };
    }
}
