import { MapManager } from './core/MapManager.js';
import { createRandom, createRandomSeed } from './core/SeededRandom.js';
import { getMapDimensions } from './renderer/MapLayout.js';
import { CanvasDrawer } from './renderer/CanvasDrawer.js';
import { GameState } from './game/GameState.js';
import { CampaignRuleset } from './modes/CampaignRuleset.js';

const AREA_COUNT = 100;
const canvas = document.getElementById('campaignCanvas');
const mapStage = document.getElementById('map-stage');
const drawer = new CanvasDrawer('campaignCanvas');
const ui = {
    turn: document.getElementById('turn-value'),
    round: document.getElementById('round-value'),
    redSource: document.getElementById('red-source'),
    blueSource: document.getElementById('blue-source'),
    redIncome: document.getElementById('red-income'),
    blueIncome: document.getElementById('blue-income'),
    control: document.getElementById('control-summary'),
    territory: document.getElementById('territory-summary'),
    stage: document.getElementById('stage-title'),
    hint: document.getElementById('game-hint'),
    area: document.getElementById('area-info'),
    settlement: document.getElementById('last-settlement'),
    endTurn: document.getElementById('end-turn-btn'),
    mapMeta: document.getElementById('map-meta')
};

let mapManager = null;
let mapAreas = [];
let ruleset = null;
let game = null;
let redBaseId = null;
let blueBaseId = null;
let generationSeed = null;
let openingRandom = Math.random;
let phase = 'select-red';
let selectedNodeId = null;
let legalAreaIds = new Set();
let hoveredAreaId = null;
let lastSnapshot = null;

function setHint(message) { ui.hint.textContent = message; }

function renderMap() {
    if (!ruleset || !game) return;
    const campaignActive = phase === 'playing' && Boolean(ruleset.territories);
    if (campaignActive) lastSnapshot = ruleset.getCampaignSnapshot(game);
    const visibleOwners = campaignActive
        ? Object.fromEntries(Object.entries(lastSnapshot.controlByArea).map(([id, area]) => [
            id, area.owner || 'neutral'
        ]))
        : null;
    const overlay = visibleOwners ? { ownerByArea: visibleOwners } : null;
    drawer.renderMap(
        mapAreas, redBaseId, blueBaseId, mapManager.shortEdges || [],
        legalAreaIds, hoveredAreaId, null, overlay, mapManager.portals
    );
    drawer.renderNodes(game.getAliveNodes(), selectedNodeId, [], mapManager.portals);
    renderHUD();
}

function renderHUD() {
    if (!lastSnapshot) return;
    ui.turn.textContent = phase === 'playing'
        ? (game.currentTurn === 'red' ? '红方行动' : '蓝方行动')
        : phase === 'select-red' ? '选择红方基地' : '选择蓝方基地';
    ui.round.textContent = '完整轮次 ' + lastSnapshot.round;
    ui.redSource.textContent = String(lastSnapshot.sourceEssence.red);
    ui.blueSource.textContent = String(lastSnapshot.sourceEssence.blue);
    ui.redIncome.textContent = '本轮收入 +' + lastSnapshot.lastIncome.red;
    ui.blueIncome.textContent = '本轮收入 +' + lastSnapshot.lastIncome.blue;
    ui.control.textContent = '红 ' + lastSnapshot.counts.red.stable +
        ' 稳定 / ' + lastSnapshot.counts.red.preliminary + ' 初步 · 蓝 ' +
        lastSnapshot.counts.blue.stable + ' 稳定 / ' +
        lastSnapshot.counts.blue.preliminary + ' 初步';
    const t = lastSnapshot.territories;
    ui.territory.textContent = '固定领土约 红 ' +
        Math.round(t.actualAreaRatio.red * 100) + '% · 蓝 ' +
        Math.round(t.actualAreaRatio.blue * 100) + '% · 其余中立';
    ui.stage.textContent = phase === 'playing' ? '战役沙盒进行中' : '基地部署';
    ui.mapMeta.textContent = AREA_COUNT + ' 个区域 · Seed ' + generationSeed;
    ui.endTurn.disabled = phase !== 'playing';
    if (lastSnapshot.round > 0) {
        ui.settlement.textContent = '第 ' + lastSnapshot.round + ' 轮结算：红方 +' +
            lastSnapshot.lastIncome.red + ' 源质 · 蓝方 +' +
            lastSnapshot.lastIncome.blue + ' 源质';
    }
}

function updateAreaInfo(areaId) {
    if (!lastSnapshot || !Number.isSafeInteger(areaId)) {
        ui.area.textContent = '点击地图区域查看影响力。';
        return;
    }
    const area = lastSnapshot.controlByArea[areaId];
    if (!area) return;
    const owner = area.owner === 'red' ? '红方' : area.owner === 'blue' ? '蓝方' : '无';
    const fixed = area.territoryOwner === 'red' ? '红方专属领土' :
        area.territoryOwner === 'blue' ? '蓝方专属领土' : '中立区';
    const status = area.status === 'stable' ? '稳定控制' :
        area.status === 'preliminary' ? '初步控制' : '中立';
    ui.area.textContent = '区域 #' + areaId + '\n' + fixed +
        '\n当前状态：' + status + (area.owner ? ' · ' + owner : '') +
        '\n红方影响力：' + area.redInfluence +
        '\n蓝方影响力：' + area.blueInfluence;
}

function generateRoots(areaId, owner) {
    const area = mapAreas.find(item => item.id === areaId);
    if (!area) return;
    const count = ruleset.getInitialRootCount();
    const placed = [];
    let attempts = 0;
    while (placed.length < count && attempts < 1200) {
        attempts++;
        const x = area.center[0] + (openingRandom() - 0.5) * 90;
        const y = area.center[1] + (openingRandom() - 0.5) * 90;
        if (mapManager.getAreaAtPoint(x, y) !== areaId) continue;
        if (placed.some(node => Math.hypot(node.x - x, node.y - y) < 20)) continue;
        const node = ruleset.placeRootNode(game, x, y, areaId, owner);
        if (node) placed.push(node);
    }
    if (placed.length !== count) {
        for (let radius = 3; placed.length < count && radius <= 45; radius += 3) {
            for (let angle = 0; angle < 360 && placed.length < count; angle += 20) {
                const radians = angle * Math.PI / 180;
                const x = area.center[0] + Math.cos(radians) * radius;
                const y = area.center[1] + Math.sin(radians) * radius;
                if (mapManager.getAreaAtPoint(x, y) !== areaId) continue;
                if (placed.some(node => Math.hypot(node.x - x, node.y - y) < 18)) continue;
                const node = ruleset.placeRootNode(game, x, y, areaId, owner);
                if (node) placed.push(node);
            }
        }
    }
}

function legalTargets(node) {
    if (!node || node.owner !== game.currentTurn || node.isFrozen) return new Set();
    return new Set(ruleset.getLegalGrowthAreas(
        game, node, mapAreas.map(area => area.id),
        {
            ownBaseId: node.owner === 'red' ? redBaseId : blueBaseId,
            enemyBaseId: node.owner === 'red' ? blueBaseId : redBaseId
        }
    ));
}

function completeTurn(owner) {
    ruleset.completePlayerTurn(game, owner);
    ruleset.advanceTurn(game);
    selectedNodeId = null;
    legalAreaIds = new Set();
    renderMap();
    setHint((game.currentTurn === 'red' ? '红方' : '蓝方') +
        '行动：选择己方节点，再点击高亮区域生长或攻击。');
}

function growInto(areaId) {
    const parent = game.getNode(selectedNodeId);
    const owner = game.currentTurn;
    const result = ruleset.executeGrowthAction({
        gameState: game,
        mapAreas,
        parentNodeId: parent.id,
        targetAreaId: areaId,
        owner,
        ownBaseId: owner === 'red' ? redBaseId : blueBaseId,
        enemyBaseId: owner === 'red' ? blueBaseId : redBaseId
    });
    if (!result.ok) {
        setHint(result.reason || '该行动不合法。');
        return;
    }
    const rival = game.getAliveNodes().find(node =>
        node.id !== result.node.id && node.owner !== owner && node.areaId === result.node.areaId
    );
    let combatSummary = '';
    if (rival) {
        const combat = ruleset.resolveCombat(game, result.node, rival);
        const mutation = ruleset.applyCombatResult(game, combat);
        combatSummary = ' · 战斗摧毁 ' + mutation.deletedNodeIds.length + ' 个节点';
    }
    completeTurn(owner);
    setHint((owner === 'red' ? '红方' : '蓝方') +
        '完成生长：进入区域 #' + areaId + combatSummary + '。');
}

function handleMapClick(event) {
    if (!drawer.isLocked) return;
    const point = drawer.getLogicalPoint(event.clientX, event.clientY);
    if (!point) return;
    const areaId = mapManager.getAreaAtPoint(point.x, point.y);
    if (areaId === null) return;

    if (phase === 'select-red') {
        redBaseId = areaId;
        phase = 'select-blue';
        setHint('红方基地已确定。请点击另一个区域选择蓝方基地。');
        renderMap();
        return;
    }
    if (phase === 'select-blue') {
        if (areaId === redBaseId) {
            setHint('蓝方基地不能与红方基地重合。');
            return;
        }
        blueBaseId = areaId;
        generateRoots(redBaseId, 'red');
        generateRoots(blueBaseId, 'blue');
        ruleset.initializeCampaign(game, redBaseId, blueBaseId);
        phase = 'playing';
        renderMap();
        setHint('红方先行动。选择一个己方节点，再点击地图上高亮的合法区域。');
        return;
    }
    if (phase !== 'playing') return;

    if (selectedNodeId !== null && legalAreaIds.has(areaId)) {
        growInto(areaId);
        return;
    }

    const aliveNodes = game.getAliveNodes();
    const clickedNode = [...aliveNodes].reverse().find(node =>
        Math.hypot(node.x - point.x, node.y - point.y) <= 19
    );
    if (clickedNode) {
        if (clickedNode.owner !== game.currentTurn) {
            setHint('不能选择对方的节点。若要攻击，请先选择己方节点，再点击目标区域。');
            return;
        }
        selectedNodeId = clickedNode.id;
        legalAreaIds = legalTargets(clickedNode);
        renderMap();
        setHint('已选择节点 #' + clickedNode.id + '。高亮区域为合法生长/攻击目标。');
        return;
    }

    selectedNodeId = null;
    legalAreaIds = new Set();
    renderMap();
    updateAreaInfo(areaId);
}

function handlePointerMove(event) {
    const point = drawer.getLogicalPoint(event.clientX, event.clientY);
    if (!point) return;
    const areaId = mapManager.getAreaAtPoint(point.x, point.y);
    if (areaId === hoveredAreaId) return;
    hoveredAreaId = areaId;
    renderMap();
}

function startNewMap() {
    generationSeed = createRandomSeed();
    openingRandom = createRandom((generationSeed ^ 0x9e3779b9) >>> 0);
    const dimensions = getMapDimensions(AREA_COUNT);
    mapManager = new MapManager(dimensions.width, dimensions.height);
    drawer.setWorldSize(dimensions.width, dimensions.height, AREA_COUNT);
    drawer.fitToContainer(mapStage);
    mapAreas = mapManager.generateMap(AREA_COUNT, 6, createRandom(generationSeed));
    ruleset = new CampaignRuleset({ mapManager });
    game = ruleset.createInitialState();
    redBaseId = null;
    blueBaseId = null;
    phase = 'select-red';
    selectedNodeId = null;
    legalAreaIds = new Set();
    hoveredAreaId = null;
    lastSnapshot = null;
    ui.area.textContent = '点击地图区域查看影响力。';
    ui.settlement.textContent = '尚未完成完整轮次。';
    drawer.renderMap(mapAreas);
    drawer.renderNodes([]);
    lastSnapshot = {
        round: 0,
        sourceEssence: { red: 0, blue: 0 },
        lastIncome: { red: 0, blue: 0 },
        counts: { red: { stable: 0, preliminary: 0 }, blue: { stable: 0, preliminary: 0 }, neutral: AREA_COUNT },
        territories: { actualAreaRatio: { red: 0, blue: 0 } },
        controlByArea: {}
    };
    renderHUD();
    setHint('请点击地图区域，为红方选择基地。');
}

canvas.addEventListener('click', handleMapClick);
canvas.addEventListener('pointermove', handlePointerMove);
ui.endTurn.addEventListener('click', () => {
    if (phase !== 'playing') return;
    const owner = game.currentTurn;
    completeTurn(owner);
    setHint((owner === 'red' ? '红方' : '蓝方') + '跳过本回合。');
});

document.getElementById('new-map-btn').addEventListener('click', startNewMap);
window.addEventListener('resize', () => drawer.fitToContainer(mapStage));
startNewMap();
