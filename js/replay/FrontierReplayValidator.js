import { GameState } from '../game/GameState.js';
import { ClassicReplayValidator } from './ClassicReplayValidator.js';
import { QuickRuleEngine, getQuickFortressLimit } from '../modes/QuickRuleset.js';
import { readQuickConfig, validateQuickState } from './QuickReplayValidator.js';
import { restoreFrontierTerritories } from '../modes/FrontierTerritory.js';
import { FrontierScoreTracker } from '../modes/FrontierScoreTracker.js';
import { normalizeClockSaveData } from '../clock/ClockConfig.js';

function sameIds(actual, expected) {
    return actual.length === expected.length &&
        actual.every((id, index) => id === expected[index]);
}

function rootIdsBySide(game) {
    return Object.fromEntries(['red', 'blue'].map(side => [
        side,
        game.getAliveNodesByOwner(side).filter(node => node.isRoot).map(node => node.id).sort((a, b) => a - b)
    ]));
}

function validateFrontierState(snapshot, maxFortresses, territories, expectedRootIds, label) {
    const game = validateQuickState(snapshot, maxFortresses, label);
    const currentRootIds = rootIdsBySide(game);
    for (const side of ['red', 'blue']) {
        if (currentRootIds[side].length !== 2 ||
            !sameIds(currentRootIds[side], expectedRootIds[side])) {
            throw new TypeError(`${label}违反边境争夺根节点永久保护规则`);
        }
    }
    for (const node of game.getAliveNodes()) {
        const owner = territories.ownerByArea[node.areaId];
        if (!owner || (owner !== 'neutral' && owner !== node.owner)) {
            throw new TypeError(`${label}包含进入敌方专属领土的节点`);
        }
    }
    return game;
}

/**
 * Frontier replay validation layers fixed opening territory, Quick growth
 * constraints, permanent roots and its mandatory clock over the shared
 * GameState/action-history protocol.
 */
export class FrontierReplayValidator {
    static validate({ data, history, mapManager, areaIds }) {
        const maxFortresses = readQuickConfig(data, { additionalKeys: ['territories'] });
        const clock = normalizeClockSaveData(data.clock);
        if (data.decisionClock != null) {
            const decision = data.decisionClock;
            if (decision.version !== 1 || !decision.remainingMs || typeof decision.remainingMs !== 'object' ||
                !['red', 'blue'].every(side => Number.isSafeInteger(decision.remainingMs[side]) &&
                    decision.remainingMs[side] >= 0 && decision.remainingMs[side] <= 4_000) ||
                !['red', 'blue'].includes(decision.activeSide)) {
                throw new TypeError('边境争夺决策计时数据无效');
            }
        }
        if (clock.config.initialTimeMs !== 60_000 || clock.config.incrementMs !== 0) {
            throw new TypeError('边境争夺棋钟必须固定为 1 分钟 + 0 秒');
        }

        const territories = restoreFrontierTerritories({
            territories: data.rulesetConfig?.territories,
            areas: mapManager.areas,
            adjacency: mapManager.adjacency,
            redBaseId: data.redBaseId,
            blueBaseId: data.blueBaseId
        });
        const currentGame = ClassicReplayValidator.validate({ data, history, mapManager, areaIds });
        const quickRules = new QuickRuleEngine(mapManager, maxFortresses);

        const initialGame = validateQuickState(history.initialSnapshot, maxFortresses, '棋谱初始局面');
        const expectedRootIds = rootIdsBySide(initialGame);
        validateFrontierState(history.initialSnapshot, maxFortresses, territories, expectedRootIds, '棋谱初始局面');

        for (const [index, record] of history.actions.entries()) {
            const label = `棋谱第 ${index + 1} 步`;
            const before = validateFrontierState(record.before, maxFortresses, territories, expectedRootIds, `${label}行动前`);
            validateFrontierState(record.after, maxFortresses, territories, expectedRootIds, `${label}行动后`);

            if (record.action.type !== 'growth') continue;
            const targetOwner = territories.ownerByArea[record.action.targetAreaId];
            if (targetOwner !== 'neutral' && targetOwner !== record.side) {
                throw new TypeError(`${label}试图进入敌方专属领土`);
            }
            const parent = before.getNode(record.action.parentNodeId);
            const ownBaseId = record.side === 'red' ? data.redBaseId : data.blueBaseId;
            const enemyBaseId = record.side === 'red' ? data.blueBaseId : data.redBaseId;
            const result = quickRules.canGrow(before, parent, record.action.targetAreaId, {
                ownBaseId,
                enemyBaseId
            });
            if (!result.allowed) {
                throw new TypeError(`${label}违反边境争夺生长规则：${result.reason}`);
            }
        }

        validateFrontierState({
            gameState: data.gameState,
            matchTracker: data.matchTracker ?? null,
            lastMatchResult: data.lastMatchResult ?? null
        }, maxFortresses, territories, expectedRootIds, '当前对局');

        const score = new FrontierScoreTracker(territories).getSnapshot(currentGame);
        if (data.lastMatchResult?.frontierScores?.scores) {
            const stored = data.lastMatchResult.frontierScores.scores;
            if (stored.red !== score.scores.red || stored.blue !== score.scores.blue) {
                throw new TypeError('存档最终区域分数与当前棋盘状态不一致');
            }
        }
        if (data.lastMatchResult?.winReason === 'timeout') {
            const expectedWinner = score.scores.red > score.scores.blue ? 'red'
                : score.scores.blue > score.scores.red ? 'blue' : null;
            if (data.lastMatchResult.winner !== expectedWinner) {
                throw new TypeError('存档超时胜负结果与最终区域分数不一致');
            }
        }
        if (data.lastMatchResult?.modeId != null && data.lastMatchResult.modeId !== 'frontier') {
            throw new TypeError('存档最终结果与边境争夺模式身份不一致');
        }
        return currentGame;
    }
}
