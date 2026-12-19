import { MatchHistory } from '../game/MatchHistory.js';
import { MapManager } from '../core/MapManager.js';
import { getMatchMode } from '../app/MatchSides.js';
import { migrateSaveData } from '../storage/SaveMigration.js';
import { normalizeClockSaveData } from '../clock/ClockConfig.js';
import { DEFAULT_REPLAY_VALIDATORS } from './ReplayValidatorRegistry.js';
import { resolveMapDimensions } from '../renderer/MapLayout.js';

// Compare JSON-shaped values without constructing additional serialized copies.
// This is part of the generic history-chain validator, not Classic rule logic.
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

/**
 * Repairs a narrowly identifiable legacy Single Trunk history bug.
 * Before the final growth action was appended, finishMatch overwrote the
 * previous action's after-snapshot with the terminal state. The pending
 * action's before-snapshot is the authoritative bridge in this exact case.
 */
export function repairSingleTrunkTerminalHistoryGap(data, history) {
    if (data?.modeId !== 'single-trunk' || data?.rulesetId !== 'single-trunk' ||
        !Array.isArray(history?.actions) || history.actions.length < 2) return false;

    const previous = history.actions[history.actions.length - 2];
    const last = history.actions[history.actions.length - 1];
    const currentSnapshot = {
        gameState: data.gameState,
        matchTracker: data.matchTracker ?? null,
        lastMatchResult: data.lastMatchResult ?? null
    };

    if (last.action?.type !== 'growth' ||
        last.before?.gameState?.isGameOver !== false ||
        last.after?.gameState?.isGameOver !== true ||
        last.after?.matchTracker?.finished !== true ||
        !same(last.after, currentSnapshot) ||
        !same(previous.after, last.after) ||
        same(previous.after, last.before)) return false;

    previous.after = JSON.parse(JSON.stringify(last.before));
    return true;
}

function validateGenericSnapshotShape(snapshot, label) {
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot) ||
        !snapshot.gameState || typeof snapshot.gameState !== 'object' || Array.isArray(snapshot.gameState) ||
        !(snapshot.matchTracker === null || (snapshot.matchTracker && typeof snapshot.matchTracker === 'object' && !Array.isArray(snapshot.matchTracker))) ||
        !(snapshot.lastMatchResult == null || (typeof snapshot.lastMatchResult === 'object' && !Array.isArray(snapshot.lastMatchResult)))) {
        throw new TypeError(`${label}快照结构无效`);
    }
}

/**
 * Validates shared save structure and the action/snapshot chain.
 * Ruleset-specific state and action semantics are delegated to the selected
 * replay validator. This module deliberately does not parse GameState or
 * assume that every Ruleset has growth/skip actions or alternating sides.
 */
export class ReplaySaveValidator {
    static validate(rawData, { migration: suppliedMigration = null, allowUnsupportedRulesVersion = false, replayValidatorRegistry = DEFAULT_REPLAY_VALIDATORS } = {}) {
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

        const rulesVersionSupported = replayValidatorRegistry.isSupported({
            modeId: data.modeId,
            rulesetId: data.rulesetId,
            rulesVersion: data.rulesVersion
        });
        let validateRulesetReplay;
        try {
            validateRulesetReplay = replayValidatorRegistry.resolve({
                modeId: data.modeId,
                rulesetId: data.rulesetId,
                rulesVersion: data.rulesVersion,
                allowUnsupportedRulesVersion
            });
        } catch (error) {
            throw new TypeError('当前版本不支持该存档对应的游戏模式或规则版本', { cause: error });
        }

        // A non-Classic ruleset may own its state and history envelope. Keep
        // the shared save codec and identity dispatch, but delegate the complete
        // opaque history chain to that ruleset instead of imposing Classic's
        // map/base/GameState/MatchHistory shape.
        if (data.replayProtocol === 'ruleset-owned') {
            const replay = validateRulesetReplay({
                data,
                history: data.matchHistory ?? null
            });
            if (!replay || typeof replay !== 'object' ||
                !replay.history || typeof replay.history !== 'object' ||
                !Array.isArray(replay.history.actions) ||
                !replay.history.initialSnapshot ||
                !replay.currentState || typeof replay.currentState !== 'object') {
                throw new TypeError('规则集自主管理的回放验证结果无效');
            }
            return {
                data,
                history: replay.history,
                mapManager: null,
                mapAreas: null,
                currentGame: replay.currentState,
                warnings: [],
                metadata: {
                    modeId: data.modeId,
                    rulesetId: data.rulesetId,
                    rulesVersion: data.rulesVersion,
                    rulesVersionSupported,
                    engineVersion: data.engineVersion,
                    legacyMetadata: data.legacyMetadata === true,
                    replayProtocol: 'ruleset-owned',
                    playersConfig: data.playersConfig ?? null,
                    migration: migration.report
                }
            };
        }

        const clockSave = data.clock == null ? null : normalizeClockSaveData(data.clock);
        if (!Array.isArray(data.mapSeeds) || data.mapSeeds.length < 20 || data.mapSeeds.length > 100 ||
            (data.areaCount != null && data.areaCount !== data.mapSeeds.length) ||
            (data.generationSeed != null && (!Number.isInteger(data.generationSeed) || data.generationSeed < 0 || data.generationSeed > 0xffffffff)) ||
            (data.mapGeneratorVersion != null && (!Number.isInteger(data.mapGeneratorVersion) || data.mapGeneratorVersion < 1)) ||
            !data.mapSeeds.every(seed => Array.isArray(seed) && seed.length === 2 &&
                Number.isFinite(seed[0]) && Number.isFinite(seed[1]))) {
            throw new TypeError('存档地图种子无效或地图区域数量不正确');
        }
        const mapDimensions = resolveMapDimensions(data, data.areaCount ?? data.mapSeeds.length);
        if (!data.mapSeeds.every(seed => seed[0] >= 0 && seed[0] <= mapDimensions.width && seed[1] >= 0 && seed[1] <= mapDimensions.height)) {
            throw new TypeError('存档地图种子超出声明的地图尺寸');
        }
        if (data.gamePhase != null && data.gamePhase !== 'playing') {
            throw new TypeError('只有正式对局开始后的存档可以进入回放');
        }
        if (!Number.isInteger(data.redBaseId) || !Number.isInteger(data.blueBaseId) ||
            data.redBaseId < 1 || data.blueBaseId < 1 || data.redBaseId === data.blueBaseId) {
            throw new TypeError('存档双方基地信息无效');
        }
        if (!data.gameState || typeof data.gameState !== 'object' || Array.isArray(data.gameState)) {
            throw new TypeError('存档当前状态结构无效');
        }

        const playersConfig = data.playersConfig;
        const mapManager = new MapManager(mapDimensions.width, mapDimensions.height);
        const mapAreas = mapManager.loadMapFromSeeds(data.mapSeeds);
        const areaIds = new Set(mapAreas.map(area => area.id));
        if (!areaIds.has(data.redBaseId) || !areaIds.has(data.blueBaseId)) {
            throw new TypeError('存档基地引用了不存在的地图区域');
        }

        const currentSnapshot = {
            gameState: data.gameState,
            matchTracker: data.matchTracker ?? null,
            lastMatchResult: data.lastMatchResult ?? null
        };
        validateGenericSnapshotShape(currentSnapshot, '当前对局');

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
            repairSingleTrunkTerminalHistoryGap(data, history);
        }
        if (history.rulesetId !== data.rulesetId || history.rulesetVersion !== data.rulesVersion) {
            throw new TypeError('存档元数据与棋谱规则身份不一致');
        }

        let previousSnapshot = history.initialSnapshot;
        validateGenericSnapshotShape(previousSnapshot, '初始历史');
        for (const [index, actionRecord] of history.actions.entries()) {
            if (!same(actionRecord.before, previousSnapshot)) {
                throw new TypeError(`棋谱第 ${index + 1} 步与前一步状态无法衔接`);
            }
            validateGenericSnapshotShape(actionRecord.after, `棋谱第 ${index + 1} 步`);
            previousSnapshot = actionRecord.after;
        }
        // Run the selected semantic validator before the final tip comparison.
        // This preserves actionable rule/state errors instead of masking them
        // behind a generic mismatch when the current snapshot itself is malformed.
        const currentGame = validateRulesetReplay({
            data,
            history,
            mapManager,
            areaIds
        });

        if (!same(previousSnapshot, currentSnapshot)) {
            throw new TypeError('棋谱末端快照与存档当前棋盘不一致');
        }

        if (history.historyIncomplete && warnings.length === 0) {
            warnings.push('该棋谱只包含一个不完整历史段；历史起点之前的行动不可恢复。');
        }

        const normalizedData = {
            ...data,
            mapDimensions: { width: mapDimensions.width, height: mapDimensions.height },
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
                rulesetConfig: data.rulesetConfig ?? {},
                rulesVersionSupported,
                engineVersion: data.engineVersion,
                legacyMetadata: data.legacyMetadata === true,
                mode: getMatchMode({ players: playersConfig }),
                playersConfig,
                playerSide: data.playerSide === 'blue' ? 'blue' : 'red',
                difficulty: data.difficulty || 'medium',
                redBaseId: data.redBaseId,
                blueBaseId: data.blueBaseId,
                areaCount: data.areaCount ?? data.mapSeeds.length,
                mapDimensions: { width: mapDimensions.width, height: mapDimensions.height },
                mapDimensionsLegacy: mapDimensions.legacy,
                generationSeed: data.generationSeed ?? null,
                mapGeneratorVersion: data.mapGeneratorVersion ?? null,
                clock: clockSave,
                migration: migration.report
            }
        };
    }
}
