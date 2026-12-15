import { GameState } from '../game/GameState.js';
import { ClassicRuleset } from '../modes/ClassicRuleset.js';
import { MapManager } from '../core/MapManager.js';

/**
 * Build a fresh, validated tutorial runtime from immutable scenario data.
 * A private MapManager is used so failed scenario loading cannot mutate the
 * active match's map or topology.
 */
export function createTutorialScenario(scenario, { width = 1800, height = 1200 } = {}) {
    if (!scenario || typeof scenario !== 'object' ||
        typeof scenario.id !== 'string' || !scenario.id.trim()) {
        throw new TypeError('教学场景必须包含有效的 id');
    }
    if (!Number.isFinite(width) || width <= 0 ||
        !Number.isFinite(height) || height <= 0) {
        throw new TypeError('教学地图尺寸无效');
    }

    const mapManager = new MapManager(width, height);
    const mapAreas = mapManager.loadMapFromSeeds(scenario.mapSeeds);
    const game = GameState.fromJSON(scenario.gameState);

    if (game.isGameOver) {
        throw new TypeError('教学场景不能从已结束的对局状态开始');
    }

    const areaIds = new Set(mapAreas.map(area => area.id));
    const { redBaseId, blueBaseId, lessonTargetAreaId = null } = scenario;
    const playerSide = scenario.playerSide || 'red';
    const opponentSide = scenario.opponentSide || (playerSide === 'red' ? 'blue' : 'red');
    const playerBaseId = scenario.playerBaseId ?? (playerSide === 'red' ? redBaseId : blueBaseId);
    const opponentBaseId = scenario.opponentBaseId ?? (playerSide === 'red' ? blueBaseId : redBaseId);
    if (typeof playerSide !== 'string' || !playerSide.trim() ||
        typeof opponentSide !== 'string' || !opponentSide.trim() || playerSide === opponentSide ||
        !Number.isInteger(playerBaseId) || !areaIds.has(playerBaseId) ||
        !Number.isInteger(opponentBaseId) || !areaIds.has(opponentBaseId) ||
        playerBaseId === opponentBaseId) {
        throw new TypeError('教学场景的双方基地或阵营身份无效');
    }

    for (const node of game.nodes) {
        if (!areaIds.has(node.areaId)) {
            throw new TypeError(`教学节点 #${node.id} 引用了不存在的区域`);
        }
        if (mapManager.getAreaAtPoint(node.x, node.y) !== node.areaId) {
            throw new TypeError(`教学节点 #${node.id} 的坐标与所属区域不一致`);
        }
    }

    const playerRoots = game.getPlayerRootNodes(playerSide);
    const opponentRoots = game.getPlayerRootNodes(opponentSide);
    if (!playerRoots.some(node => node.areaId === playerBaseId) ||
        !opponentRoots.some(node => node.areaId === opponentBaseId)) {
        throw new TypeError('教学场景必须在双方基地中分别包含至少一个存活根节点');
    }
    if (lessonTargetAreaId !== null &&
        (!Number.isInteger(lessonTargetAreaId) || !areaIds.has(lessonTargetAreaId) ||
            !game.getAliveNodesByOwner(opponentSide).some(node =>
                node.areaId === lessonTargetAreaId
            ) ||
            !(mapManager.adjacency[playerBaseId] || []).includes(lessonTargetAreaId))) {
        throw new TypeError('教学目标必须是玩家根节点可直接攻击的对手占据区域');
    }

    return {
        sessionType: 'tutorial',
        scenarioId: scenario.id,
        mapManager,
        mapAreas,
        mapSeeds: mapManager.seeds.map(seed => [...seed]),
        game,
        ruleset: new ClassicRuleset({ mapManager }),
        redBaseId,
        blueBaseId,
        lessonTargetAreaId,
        playerSide,
        opponentSide,
        opponentBaseId,
        playerLabel: scenario.playerLabel || '玩家方',
        opponentLabel: scenario.opponentLabel || '对手',
        playerBaseId
    };
}
