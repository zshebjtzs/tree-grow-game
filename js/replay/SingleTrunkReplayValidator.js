import { GameState } from '../game/GameState.js';
import { ClassicReplayValidator } from './ClassicReplayValidator.js';
import { SingleTrunkRuleEngine } from '../modes/SingleTrunkRuleset.js';
import { normalizeClockSaveData } from '../clock/ClockConfig.js';
import { validateSingleTrunkBaseEdges } from '../modes/SingleTrunkBaseSelection.js';

function normalizeLegacyRootExtraLives(data, history) {
    const snapshots = [
        history.initialSnapshot,
        ...history.actions.flatMap(record => [record.before, record.after]),
        {
            gameState: data.gameState,
            matchTracker: data.matchTracker ?? null,
            lastMatchResult: data.lastMatchResult ?? null
        }
    ];
    const rootNodes = snapshots.flatMap(snapshot =>
        Array.isArray(snapshot?.gameState?.nodes)
            ? snapshot.gameState.nodes.filter(node => node?.isRoot === true)
            : []
    );
    const isLegacy = rootNodes.length > 0 && rootNodes.every(node =>
        node.maxExtraLives === undefined && node.remainingExtraLives === undefined
    );
    if (isLegacy) {
        for (const node of rootNodes) {
            node.maxExtraLives = 1;
            node.remainingExtraLives = 1;
        }
    }
}

function validateSingleTrunkSnapshot(snapshot, label, { initial = false } = {}) {
    const game = GameState.fromJSON(snapshot.gameState);
    for (const side of ['red', 'blue']) {
        const rootCount = game.getPlayerRootNodes(side).length;
        if (initial ? rootCount !== 3 : rootCount > 3) {
            throw new TypeError(`${label}的${side === 'red' ? '红方' : '蓝方'}根节点数量不符合单干线模式规则`);
        }
    }
    for (const node of game.nodes) {
        if (node.isRoot) {
            if (node.maxExtraLives !== 1 || ![0, 1].includes(node.remainingExtraLives)) {
                throw new TypeError(label + '包含不符合单干线模式配置的根节点额外生命值');
            }
        } else if ((node.maxExtraLives ?? 0) !== 0 || (node.remainingExtraLives ?? 0) !== 0) {
            throw new TypeError(label + '的非根节点不能拥有根节点额外生命值');
        }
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
        normalizeLegacyRootExtraLives(data, history);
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
