import { GameState } from '../game/GameState.js';
import { ClassicReplayValidator } from './ClassicReplayValidator.js';
import { QuickRuleEngine, QuickRuleset, getQuickFortressLimit } from '../modes/QuickRuleset.js';
import { getQuickAliveNodesByOwner, getQuickNodeDegree, normalizeQuickExtensions } from '../modes/QuickExtensionSystem.js';
import { resolveQuickTiebreak } from '../modes/QuickBeaconSystem.js';
import { validateQuickTopologyState, getQuickBudgetConfig } from '../modes/QuickTopologyState.js';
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

function isPrefix(previous, next) {
    return previous.length <= next.length &&
        previous.every((event, index) => JSON.stringify(event) === JSON.stringify(next[index]));
}

function validateQuickV2Snapshot(snapshot, areaCount, mapManager, label) {
    if (!snapshot?.gameState?.quickState) throw new TypeError(`${label}缺少 Quick v2 拓扑状态`);
    const game = GameState.fromJSON(snapshot.gameState);
    const quick = validateQuickTopologyState(game.quickState, areaCount);
    for (const node of game.nodes) {
        if (node.areaId < 1 || node.areaId > areaCount ||
            node.x < 0 || node.x > 1800 || node.y < 0 || node.y > 1200 ||
            mapManager.getAreaAtPoint(node.x, node.y) !== node.areaId) {
            throw new TypeError(`${label}包含与地图不一致的节点`);
        }
    }
    for (const side of ['red', 'blue']) {
        const roots = game.getPlayerRootNodes(side);
        if (roots.length > 2) throw new TypeError(`${label}的根节点数量超过 Quick v2 上限`);
        const fortresses = getQuickAliveNodesByOwner(game, quick, side).filter(node => getQuickNodeDegree(quick, node) >= 4);
        if (fortresses.length > 1) throw new TypeError(`${label}的堡垒数量超过 Quick v2 上限`);
    }
    return { game, quick };
}

function validateQuickV2Ledger(quick, areaCount, label, game = null) {
    const initial = getQuickBudgetConfig(areaCount).initial;
    for (const side of ['red', 'blue']) {
        const budget = quick.budgets[side];
        const spent = quick.eventLog.filter(event => event.type === 'budget-spent' && event.side === side)
            .reduce((sum, event) => sum + event.amount, 0);
        const gained = quick.eventLog.filter(event => event.type === 'budget-gained' && event.side === side)
            .reduce((sum, event) => sum + event.amount, 0);
        const decayed = quick.eventLog.filter(event => event.type === 'budget-decayed' && event.side === side)
            .reduce((sum, event) => sum + event.amount, 0);
        const extension = quick.rulesetVersion === '1.1';
        const ledger = extension ? quick.ledger?.[side] : null;
        const repaid = extension ? ledger?.repaidTotal : 0;
        const borrowed = extension ? ledger?.borrowedTotal : 0;
        const expected = extension
            ? Math.max(0, Math.min(budget.maximum, initial + borrowed - spent + gained - decayed - repaid))
            : Math.max(0, Math.min(budget.maximum, initial - spent + gained - decayed));
        if (spent !== budget.spent || gained !== budget.gained ||
            spent !== quick.statistics.budgetSpent[side] ||
            gained !== quick.statistics.budgetGained[side] ||
            budget.current !== expected ||
            (extension && (!ledger || ledger.grossSpent !== spent || ledger.recovered !== gained ||
                ledger.currentBudget !== budget.current || ledger.initialBudget !== initial ||
                ledger.budgetCap !== budget.maximum || ledger.debtRemaining !== quick.debt[side] ||
                ledger.debtRemaining !== borrowed - repaid || quick.extensionStatistics.borrowed[side] !== borrowed ||
                quick.extensionStatistics.recovered[side] !== gained ||
                quick.extensionStatistics.debtPeak[side] > 6))) {
            throw new TypeError(`${label}的${side}方预算流水与余额不一致`);
        }
    }
    if (quick.rulesetVersion === '1.1') {
        const prunedIds = new Set();
        for (const item of quick.prunedNodes) {
            const node = game?.getNode(item.nodeId);
            if (!node || node.isDestroyed || node.owner !== item.owner || node.areaId !== item.areaId ||
                node.parentId !== item.parentId || node.isRoot || node.childrenIds.length !== 0 ||
                ![1, 2].includes(item.remainingTurns) || prunedIds.has(item.nodeId)) {
                throw new TypeError(`${label}包含无效的枯枝残桩`);
            }
            prunedIds.add(item.nodeId);
        }
        const unstableIds = new Set();
        for (const item of quick.unstableEdges) {
            const parent = game?.getNode(item.parentId);
            const child = game?.getNode(item.childId);
            const edgeId = `${item.parentId}:${item.childId}`;
            if (!parent || !child || parent.isDestroyed || child.isDestroyed || parent.isRoot || child.parentId !== parent.id ||
                parent.owner !== child.owner || !['red', 'blue'].includes(item.owner) ||
                ![1, 2].includes(item.remainingTurns) || item.edgeId !== edgeId ||
                unstableIds.has(edgeId)) throw new TypeError(`${label}包含无效的不稳定边`);
            unstableIds.add(edgeId);
        }
        for (const relay of quick.relays) {
            const beacon = quick.beacons.find(item => item.id === relay.beaconId);
            if (!beacon || beacon.status !== 'captured' || beacon.capturedBy !== relay.owner ||
                beacon.areaId !== relay.areaId || ![0, 1, 2].includes(relay.overloadRemaining) ||
                typeof relay.overloaded !== 'boolean' ||
                relay.overloaded !== (relay.overloadRemaining > 0)) {
                throw new TypeError(`${label}包含无效的信标中继`);
            }
        }
    }
    const growths = { red: 0, blue: 0 };
    for (const event of quick.eventLog) {
        if (!event || typeof event.type !== 'string' || !Number.isSafeInteger(event.round) || event.round < 1) {
            throw new TypeError(`${label}包含无效的 Quick 规则事件`);
        }
        if (event.type === 'growth') {
            if (!['red', 'blue'].includes(event.side)) throw new TypeError(`${label}包含无效生长事件`);
            growths[event.side]++;
        }
    }
    for (const side of ['red', 'blue']) {
        if (growths[side] !== quick.statistics.growths[side] ||
            quick.statistics.attacks[side] > quick.statistics.growths[side]) {
            throw new TypeError(`${label}的行动统计与事件日志不一致`);
        }
    }
    if (quick.rulesetVersion === '1.1') {
        const seenEdges = new Set();
        for (const item of quick.unstableEdges) {
            if (!item || !Number.isSafeInteger(item.parentId) || !Number.isSafeInteger(item.childId) ||
                !['red', 'blue'].includes(item.owner) || ![1, 2].includes(item.remainingTurns)) {
                throw new TypeError(`${label}包含无效的不稳定边`);
            }
            const edgeId = `${item.parentId}:${item.childId}`;
            if (seenEdges.has(edgeId) || item.edgeId !== edgeId) throw new TypeError(`${label}包含重复的不稳定边`);
            seenEdges.add(edgeId);
        }
        for (const beacon of quick.beacons) {
            if (beacon.status === 'linked' && (!['red', 'blue'].includes(beacon.linkedBy) ||
                !Number.isSafeInteger(beacon.linkTurn) || !Number.isSafeInteger(beacon.stabilizeAtTurn))) {
                throw new TypeError(`${label}包含无效的信标接入状态`);
            }
            if (beacon.status !== 'linked' && (beacon.linkedBy !== null ||
                beacon.linkTurn !== null || beacon.stabilizeAtTurn !== null)) {
                throw new TypeError(`${label}的非接入信标包含残留接入状态`);
            }
        }
    }
    const captured = { red: 0, blue: 0 };
    let expired = 0;
    for (const beacon of quick.beacons) {
        if (beacon.status === 'captured') {
            if (!['red', 'blue'].includes(beacon.capturedBy)) throw new TypeError(`${label}包含缺少夺取方的信标`);
            captured[beacon.capturedBy]++;
        } else if (beacon.capturedBy !== null) {
            throw new TypeError(`${label}的未夺取信标包含非法夺取方`);
        }
        if (beacon.status === 'expired') expired++;
        if (['active', 'linked'].includes(beacon.status) &&
            (!Number.isSafeInteger(beacon.startedRound) || !Number.isSafeInteger(beacon.expiresRound) ||
                beacon.expiresRound < beacon.startedRound)) {
            throw new TypeError(`${label}包含无效的信标活动窗口`);
        }
    }
    if (captured.red !== quick.beaconScore.red || captured.blue !== quick.beaconScore.blue ||
        captured.red !== quick.statistics.beaconsCaptured.red ||
        captured.blue !== quick.statistics.beaconsCaptured.blue ||
        expired !== quick.statistics.beaconsExpired ||
        quick.ply !== quick.statistics.growths.red + quick.statistics.growths.blue) {
        throw new TypeError(`${label}的信标得分或行动统计与状态不一致`);
    }
    const activeCount = quick.beacons.filter(beacon => beacon.status === 'active' || beacon.status === 'linked').length;
    const unresolvedCount = quick.beacons.filter(beacon => beacon.status === 'scheduled' || beacon.status === 'active' || beacon.status === 'linked').length;
    const activatedEvents = quick.eventLog.filter(event => event.type === 'beacon-activated').length;
    const capturedEvents = quick.eventLog.filter(event => event.type === 'beacon-captured').length;
    const expiredEvents = quick.eventLog.filter(event => event.type === 'beacon-expired').length;
    if (activatedEvents !== 3 - quick.beacons.filter(beacon => beacon.status === 'scheduled').length ||
        capturedEvents !== captured.red + captured.blue || expiredEvents !== expired ||
        (quick.phase === 'deploy' && quick.beacons.some(beacon => beacon.status !== 'scheduled')) ||
        (quick.phase === 'beacon_window' && activeCount === 0) ||
        (quick.phase === 'open' && (activeCount > 0 || unresolvedCount === 0)) ||
        (quick.phase === 'sudden_death' && unresolvedCount !== 0)) {
        throw new TypeError(`${label}的信标阶段与事件日志不一致`);
    }
    if (quick.phase === 'settled') {
        const result = quick.result;
        const validReasons = ['sudden_death_tiebreak', 'sudden_death_draw', 'beacon-score',
            'all_roots_destroyed', 'enemy_base_reached'];
        if (!result || !['red', 'blue', null].includes(result.winner) || !validReasons.includes(result.reason)) {
            throw new TypeError(`${label}的终局结算记录无效`);
        }
        if (['sudden_death_tiebreak', 'sudden_death_draw'].includes(result.reason) &&
            (unresolvedCount !== 0 || quick.suddenDeathRounds < 6)) {
            throw new TypeError(`${label}的突袭决胜终局条件无效`);
        }
        if (result.reason === 'beacon-score' &&
            (!result.winner || quick.beaconScore[result.winner] < 3)) {
            throw new TypeError(`${label}的信标得分终局条件无效`);
        }
        if (result.reason === 'all_roots_destroyed' &&
            (!result.winner || game?.getPlayerRootNodes(result.winner === 'red' ? 'blue' : 'red').length !== 0)) {
            throw new TypeError(`${label}的根节点终局条件无效`);
        }
        if (['sudden_death_tiebreak', 'sudden_death_draw'].includes(result.reason)) {
            const computed = resolveQuickTiebreak(game, quick);
            if (computed.winner !== result.winner || computed.reason !== result.reason ||
                JSON.stringify(computed.metrics) !== JSON.stringify(result.metrics)) {
                throw new TypeError(`${label}的突袭决胜比较结果与实际拓扑账本不一致`);
            }
        }
    }
    if (quick.phase !== 'settled' && quick.result !== null) {
        throw new TypeError(`${label}在未结束阶段包含终局结果`);
    }
}

function validateQuickV2({ data, history, mapManager }) {
    const areaCount = data.areaCount ?? data.mapSeeds.length;
    if (!Number.isSafeInteger(areaCount) || areaCount < 24 || areaCount > 40 ||
        data.mapSeeds.length !== areaCount) {
        throw new TypeError('Quick v2 存档地图区域数量必须为 24 至 40');
    }
    const rulesetVersion = data.rulesetVersion ?? '1.0';
    if (!['1.0', '1.1'].includes(rulesetVersion)) throw new RangeError('不支持的快攻产品规则版本');
    const expectedConfigKeys = rulesetVersion === '1.1'
        ? ['maxFortresses', 'quickExtensions']
        : ['maxFortresses'];
    if (data.rulesetConfig?.maxFortresses !== 1) {
        throw new TypeError('Quick v2 的每方堡垒上限必须为 1');
    }
    if (Object.keys(data.rulesetConfig || {}).length !== expectedConfigKeys.length ||
        expectedConfigKeys.some(key => !Object.hasOwn(data.rulesetConfig, key))) {
        throw new TypeError('Quick 规则配置与规则版本不匹配');
    }
    const snapshots = [history.initialSnapshot, ...history.actions.flatMap(record => [record.before, record.after])];
    const configuredExtensions = rulesetVersion === '1.1'
        ? normalizeQuickExtensions(data.rulesetConfig.quickExtensions)
        : null;
    if (rulesetVersion === '1.0' && data.rulesetConfig?.quickExtensions !== undefined) {
        throw new TypeError('Quick 1.0 存档不能包含 1.1 扩展配置');
    }
    let previousQuick = null;
    for (let index = 0; index < snapshots.length; index++) {
        const validated = validateQuickV2Snapshot(snapshots[index], areaCount, mapManager,
            index === 0 ? '棋谱初始局面' : `棋谱第 ${Math.ceil(index / 2)} 步`);
        const { quick } = validated;
        if ((quick.rulesetVersion || '1.0') !== rulesetVersion) {
            throw new TypeError('快攻存档元数据与历史快照的规则版本不一致');
        }
        if (rulesetVersion === '1.1' &&
            JSON.stringify(normalizeQuickExtensions(quick.extensions)) !== JSON.stringify(configuredExtensions)) {
            throw new TypeError('Quick 1.1 扩展配置与历史快照不一致');
        }
        validateQuickV2Ledger(quick, areaCount, 'Quick 状态', validated.game);
        if (previousQuick && !isPrefix(previousQuick.eventLog, quick.eventLog)) {
            throw new TypeError('Quick 规则事件日志在历史快照之间发生回退或篡改');
        }
        if (previousQuick && (quick.ply < previousQuick.ply || quick.round < previousQuick.round)) {
            throw new TypeError('Quick 行动序号或轮次不能倒退');
        }
        previousQuick = quick;
    }

    const engine = new QuickRuleEngine(mapManager, 1);
    const quickRuleset = new QuickRuleset({
        mapManager, areaCount,
        seed: Number.isSafeInteger(data.generationSeed) ? data.generationSeed : 0
    });
    let previousGame = validateQuickV2Snapshot(history.initialSnapshot, areaCount, mapManager, '棋谱初始局面').game;
    const replayedGrowths = { red: 0, blue: 0 }, replayedAttacks = { red: 0, blue: 0 };
    for (const [index, record] of history.actions.entries()) {
        const before = validateQuickV2Snapshot(record.before, areaCount, mapManager, `棋谱第 ${index + 1} 步行动前`);
        const after = validateQuickV2Snapshot(record.after, areaCount, mapManager, `棋谱第 ${index + 1} 步行动后`);
        if (before.game.currentTurn !== record.side || before.game.isGameOver) {
            throw new TypeError(`棋谱第 ${index + 1} 步的行动方与行动前状态不一致`);
        }
        const nextSide = record.side === 'red' ? 'blue' : 'red';
        if (!after.game.isGameOver && after.game.currentTurn !== nextSide) {
            throw new TypeError(`棋谱第 ${index + 1} 步结束后没有正确切换行动方`);
        }
        if (record.action.type === 'growth') {
            const action = record.action;
            replayedGrowths[record.side]++;
            if (action.isAttack === true) replayedAttacks[record.side]++;
            const parent = before.game.getNode(action.parentNodeId);
            if (!parent || parent.owner !== record.side || action.nodeId !== before.game.nodeIdCounter + 1 ||
                after.game.nodeIdCounter !== action.nodeId) {
                throw new TypeError(`棋谱第 ${index + 1} 步引用了无效节点`);
            }
            const legal = engine.canGrow(before.game, parent, action.targetAreaId);
            if (!legal.allowed) throw new TypeError(`棋谱第 ${index + 1} 步违反 Quick v2 规则：${legal.reason}`);
            const created = after.game.getNode(action.nodeId);
            if (!created || created.parentId !== parent.id || created.owner !== record.side ||
                created.areaId !== action.targetAreaId) {
                throw new TypeError(`棋谱第 ${index + 1} 步的新节点与行动描述不一致`);
            }
            const delta = after.quick.ply - before.quick.ply;
            if (delta !== 1) throw new TypeError(`棋谱第 ${index + 1} 步没有正确推进 Quick 行动序号`);
            const newGrowthEvents = after.quick.eventLog.slice(before.quick.eventLog.length)
                .filter(event => event.type === 'growth');
            if (newGrowthEvents.length !== 1 ||
                newGrowthEvents[0].side !== record.side ||
                newGrowthEvents[0].nodeId !== action.nodeId ||
                newGrowthEvents[0].targetAreaId !== action.targetAreaId) {
                throw new TypeError(`棋谱第 ${index + 1} 步与 Quick 生长事件日志不一致`);
            }
        } else if (record.action.type === 'skip' || record.action.type === 'prune' || record.action.type === 'cut-edge') {
            if (record.action.type !== 'skip' && before.quick.rulesetVersion !== '1.1') {
                throw new TypeError(`棋谱第 ${index + 1} 步在 Quick 1.0 中包含 1.1 专属行动`);
            }
            const replayGame = before.game.clone();
            replayGame.currentTurn = record.side;
            if (record.action.type === 'prune') {
                const result = quickRuleset.executePruneAction(replayGame, record.action.nodeId, record.side);
                if (!result.ok) throw new TypeError(`棋谱第 ${index + 1} 步的剪枝行动无效：${result.reason}`);
            } else if (record.action.type === 'cut-edge') {
                const result = quickRuleset.executeCutEdgeAction(replayGame, record.action.parentId, record.action.childId, record.side);
                if (!result.ok) throw new TypeError(`棋谱第 ${index + 1} 步的切断行动无效：${result.reason}`);
            }
            quickRuleset.advanceTurn(replayGame);
            if (after.game.nodeIdCounter !== replayGame.nodeIdCounter ||
                JSON.stringify(after.quick) !== JSON.stringify(replayGame.quickState) ||
                after.game.currentTurn !== replayGame.currentTurn ||
                after.game.isGameOver !== replayGame.isGameOver) {
                throw new TypeError(`棋谱第 ${index + 1} 步的非生长行动重演结果不一致`);
            }
        } else {
            throw new TypeError(`棋谱第 ${index + 1} 步包含未知行动类型`);
        }
        previousGame = after.game;
    }
    const current = validateQuickV2Snapshot({
        gameState: data.gameState,
        matchTracker: data.matchTracker ?? null,
        lastMatchResult: data.lastMatchResult ?? null
    }, areaCount, mapManager, '当前对局');
    if ((current.quick.rulesetVersion || '1.0') !== rulesetVersion) {
        throw new TypeError('当前对局与存档头的 Quick 规则版本不一致');
    }
    validateQuickV2Ledger(current.quick, areaCount, '当前对局', current.game);
    for (const side of ['red', 'blue']) {
        if (replayedGrowths[side] !== current.quick.statistics.growths[side] ||
            replayedAttacks[side] !== current.quick.statistics.attacks[side]) {
            throw new TypeError(`棋谱第 ${history.actions.length} 步后的行动统计与 Quick 统计不一致`);
        }
    }
    if (!isPrefix(previousGame.quickState.eventLog, current.quick.eventLog)) {
        throw new TypeError('当前对局的 Quick 事件日志与棋谱末端不一致');
    }
    return current.game;
}

/**
 * Quick v1 keeps its historical Classic-shaped validator. Quick v2 validates
 * its ruleset-owned topology state, resource ledger, beacon events and action
 * transitions without imposing Classic's single-base assumptions.
 */
export class QuickReplayValidator {
    static validate({ data, history, mapManager, areaIds }) {
        if (data.rulesVersion === 2) {
            if (data.clock != null) normalizeClockSaveData(data.clock);
            return validateQuickV2({ data, history, mapManager });
        }
        if (data.rulesVersion !== 1) throw new RangeError('不支持的快攻规则版本');
        const maxFortresses = readQuickConfig(data);
        if (data.clock != null) normalizeClockSaveData(data.clock);
        const currentGame = ClassicReplayValidator.validate({ data, history, mapManager, areaIds });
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
                ownBaseId, enemyBaseId
            });
            if (!result.allowed) throw new TypeError(`棋谱第 ${index + 1} 步违反快攻模式规则：${result.reason}`);
        }
        validateQuickState({
            gameState: data.gameState,
            matchTracker: data.matchTracker ?? null,
            lastMatchResult: data.lastMatchResult ?? null
        }, maxFortresses, '当前对局');
        return currentGame;
    }
}
