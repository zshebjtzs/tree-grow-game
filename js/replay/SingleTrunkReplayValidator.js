import { GameState } from '../game/GameState.js';
import { ClassicReplayValidator } from './ClassicReplayValidator.js';
import { SingleTrunkRuleEngine } from '../modes/SingleTrunkRuleset.js';
import { normalizeClockSaveData } from '../clock/ClockConfig.js';
import { validateSingleTrunkBaseEdges } from '../modes/SingleTrunkBaseSelection.js';

function validateSingleTrunkSnapshot(snapshot, label, { initial = false } = {}) {
    const game = GameState.fromJSON(snapshot.gameState);
    for (const side of ['red', 'blue']) {
        const rootCount = game.getPlayerRootNodes(side).length;
        if (initial ? rootCount !== 3 : rootCount > 3) {
            throw new TypeError(`${label}的${side === 'red' ? '红方' : '蓝方'}根节点数量不符合单干线模式规则`);
        }
    }
    for (const node of game.nodes) {
        if (node.childrenIds.length > 1) {
            throw new TypeError(`${label}包含分支节点，违反单干线模式规则`);
        }
    }
    return game;
}

/** Validates Single Trunk invariants across every persisted history snapshot/action. */
export class SingleTrunkReplayValidator {
    static validate({ data, history, mapManager, areaIds }) {
        if (data.clock != null) normalizeClockSaveData(data.clock);
        const currentGame = ClassicReplayValidator.validate({ data, history, mapManager, areaIds });
        if (!validateSingleTrunkBaseEdges({
            areas: mapManager.areas,
            redBaseId: data.redBaseId,
            blueBaseId: data.blueBaseId,
            width: mapManager.width,
            height: mapManager.height
        })) {
            throw new TypeError('单干线模式棋谱中的双方基地不在相对的地图边界上');
        }
        const ruleEngine = new SingleTrunkRuleEngine(mapManager);
        validateSingleTrunkSnapshot(history.initialSnapshot, '棋谱初始局面', { initial: history.historyIncomplete !== true });

        for (const [index, record] of history.actions.entries()) {
            const before = validateSingleTrunkSnapshot(record.before, `棋谱第 ${index + 1} 步行动前`);
            validateSingleTrunkSnapshot(record.after, `棋谱第 ${index + 1} 步行动后`);
            if (record.action.type !== 'growth') continue;

            const parent = before.getNode(record.action.parentNodeId);
            if (!parent || parent.childrenIds.length !== 0) {
                throw new TypeError(`棋谱第 ${index + 1} 步从已有后继的节点继续生长`);
            }
            const ownBaseId = record.side === 'red' ? data.redBaseId : data.blueBaseId;
            const enemyBaseId = record.side === 'red' ? data.blueBaseId : data.redBaseId;
            const result = ruleEngine.canGrow(before, parent, record.action.targetAreaId, {
                ownBaseId, enemyBaseId
            });
            if (!result.allowed) {
                throw new TypeError(`棋谱第 ${index + 1} 步违反单干线模式规则：${result.reason}`);
            }
        }

        validateSingleTrunkSnapshot({
            gameState: data.gameState,
            matchTracker: data.matchTracker ?? null,
            lastMatchResult: data.lastMatchResult ?? null
        }, '当前对局');
        return currentGame;
    }
}
