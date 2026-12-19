import { GameState } from '../game/GameState.js';
import { ClassicReplayValidator } from './ClassicReplayValidator.js';
import { QuickRuleEngine, getQuickFortressLimit } from '../modes/QuickRuleset.js';
import { normalizeClockSaveData } from '../clock/ClockConfig.js';

export function readQuickConfig(data, { additionalKeys = [] } = {}) {
    const config = data.rulesetConfig;
    if (!config || typeof config !== 'object' || Array.isArray(config) ||
        Object.keys(config).some(key => key !== 'maxFortresses' && !additionalKeys.includes(key))) {
        throw new TypeError('快攻模式存档缺少有效的规则配置');
    }
    const maximum = getQuickFortressLimit(data.areaCount ?? data.mapSeeds?.length);
    if (!Number.isSafeInteger(config.maxFortresses) ||
        config.maxFortresses < 0 || config.maxFortresses > maximum) {
        throw new RangeError(`快攻模式存档的堡垒上限必须在 0 至 ${maximum} 之间`);
    }
    return config.maxFortresses;
}

export function validateQuickState(snapshot, maxFortresses, label) {
    const game = GameState.fromJSON(snapshot.gameState);
    for (const side of ['red', 'blue']) {
        const ownedNodes = game.getAliveNodesByOwner(side);
        const rootCount = ownedNodes.filter(node => node.isRoot).length;
        if (rootCount > 2) {
            throw new TypeError(`${label}的${side === 'red' ? '红方' : '蓝方'}根节点数量超过快攻模式上限`);
        }
        const fortressCount = ownedNodes.filter(node => node.getDegree() >= 4).length;
        if (fortressCount > maxFortresses) {
            throw new TypeError(`${label}的${side === 'red' ? '红方' : '蓝方'}堡垒数量超过快攻模式上限`);
        }
    }
    return game;
}

/**
 * Quick replay validation layers Quick's mode-specific constraints over the
 * shared Classic GameState/history protocol. It does not duplicate the common
 * snapshot, action-envelope, map, or turn-chain validation.
 */
export class QuickReplayValidator {
    static validate({ data, history, mapManager, areaIds }) {
        const maxFortresses = readQuickConfig(data);
        // Clock metadata is validated and retained, but replay playback never starts a live clock.
        if (data.clock != null) normalizeClockSaveData(data.clock);
        const currentGame = ClassicReplayValidator.validate({
            data, history, mapManager, areaIds
        });
        const quickRules = new QuickRuleEngine(mapManager, maxFortresses);

        validateQuickState(history.initialSnapshot, maxFortresses, '棋谱初始局面');
        for (const [index, record] of history.actions.entries()) {
            const before = validateQuickState(record.before, maxFortresses, `棋谱第 ${index + 1} 步行动前`);
            validateQuickState(record.after, maxFortresses, `棋谱第 ${index + 1} 步行动后`);

            if (record.action.type !== 'growth') continue;
            const parent = before.getNode(record.action.parentNodeId);
            const ownBaseId = record.side === 'red' ? data.redBaseId : data.blueBaseId;
            const enemyBaseId = record.side === 'red' ? data.blueBaseId : data.redBaseId;
            const result = quickRules.canGrow(before, parent, record.action.targetAreaId, {
                ownBaseId,
                enemyBaseId
            });
            if (!result.allowed) {
                throw new TypeError(`棋谱第 ${index + 1} 步违反快攻模式规则：${result.reason}`);
            }
        }

        validateQuickState({
            gameState: data.gameState,
            matchTracker: data.matchTracker ?? null,
            lastMatchResult: data.lastMatchResult ?? null
        }, maxFortresses, '当前对局');
        return currentGame;
    }
}

