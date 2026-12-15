import { MapManager } from '../core/MapManager.js';
import { CanvasDrawer } from '../renderer/CanvasDrawer.js';
import { GameState } from '../game/GameState.js';
import { TutorialSession } from './TutorialSession.js';
import { TutorialAIController } from './TutorialAIController.js';
import { TutorialLessonEngine } from './TutorialLessonEngine.js';

const WIDTH = 1800;
const HEIGHT = 1200;
const PROGRESS_KEY = 'treeGrow:tutorialProgress:v1';

const LESSONS = [
    { chapter: '第一章 · 认识棋盘', title: '先认识这张地图', body: '整张地图由许多区域组成。每个区域有自己的编号，区域之间以共享边界连接。你的目标不是随意铺满地图，而是沿着连接关系扩展自己的树。', instruction: '观察地图上的区域编号与红、蓝双方基地。', mode: 'info' },
    { chapter: '第一章 · 认识棋盘', title: '节点与连接', body: '圆点是节点，线段表示父子关系。每个新节点都必须从己方已有节点生长出来，因此你的结构始终是一棵树，而不是任意连线的网络。', instruction: '观察双方根节点。红色是你，蓝色是对手。', mode: 'info' },
    { chapter: '第二章 · 基本操作', title: '完成第一次生长', body: '一次行动分两步：先点击己方可行动节点，再点击地图上高亮的合法区域。普通生长只能进入与父节点区域直接相邻的空区域。', instruction: '先选中红色根节点，再点击任意绿色高亮区域。', mode: 'grow' },
    { chapter: '第二章 · 基本操作', title: '回合与行动顺序', body: '双方轮流行动。完成一次生长后，行动权交给另一方；冻结等状态也会随着回合推进而变化。下方示例当前轮到蓝方，红方不能连续行动。', instruction: '观察当前回合提示，再点击“继续”进入下一节。', mode: 'turn' },
    { chapter: '第二章 · 基本操作', title: '根节点的首次生长', body: '根节点只能生长第一根枝条，之后不能再次作为分叉点。首次生长有特殊距离规则：最多跨越 min(己方已占据区域数, 2) 条边。开局只有一个己方区域，因此首次生长实际上只能跨一条边。', instruction: '记住：根节点只负责伸出第一根枝条，后续扩展从新节点继续。', mode: 'info' },
    { chapter: '第三章 · 战斗规则', title: '攻击与战斗结算', body: '当你把新节点生长到对方占据的普通区域时，会触发战斗。战斗可能摧毁目标枝条；如果攻击叶节点或链节点，规则还会沿父链回溯，找到最近的分叉祖先，并可能使这个非根分叉节点冻结。', instruction: '选中红色根节点，再点击地图上高亮的蓝色节点区域，观察枝条被摧毁和分叉冻结。', mode: 'combat' },
    { chapter: '第三章 · 战斗规则', title: '进入敌方基地', body: '攻击不是点击敌方节点本身，而是选择己方节点，再把目标区域设为敌方占据的区域。成功突入敌方基地即可获胜。堡垒节点不能被攻击。', instruction: '选中红色根节点，再点击紧邻的蓝色基地，完成一次突入。', mode: 'attack' },
    { chapter: '第四章 · 结构与策略', title: '分叉、堡垒与冻结', body: '分叉节点至少有两个子节点；堡垒节点的度数大于 3，二者不是同一个概念。图中会同时展示普通分叉、堡垒和冻结节点。攻击叶节点或链节点时，战斗会沿祖先路径回溯；符合条件的非根分叉祖先可能被冻结。冻结节点暂时不能生长。', instruction: '观察地图中的节点结构，区分普通分叉、堡垒和冻结标记。', mode: 'structures' },
    { chapter: '第五章 · 毕业实战', title: '完整人机实战', body: '现在进入完整对局。你执红方先手，蓝方由简单难度 AI 操作。双方持续轮流行动，直到一方突入敌方基地或失去全部根节点。你可以获胜，也可能失败；结束后会显示结果，不要求重新开始。', instruction: '选择红色节点并完成生长。蓝方 AI 回应后继续你的回合，直到对局结束。', mode: 'practice' },
    { chapter: '教程完成', title: '你已经掌握基本操作', body: '你已经完成从认识棋盘、基本生长到攻击和结构规则的入门流程。正式对局中，胜利条件是突入敌方基地，或摧毁对方全部根节点。建议先进行一局双人或简单难度的人机对战。', instruction: '点击“完成教程”返回主菜单。', mode: 'finish' }
];

function createSeeds() {
    const seeds = [];
    for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 10; col++) {
            const jitterX = ((row * 17 + col * 13) % 19) - 9;
            const jitterY = ((row * 11 + col * 7) % 17) - 8;
            seeds.push([90 + col * 180 + jitterX, 120 + row * 240 + jitterY]);
        }
    }
    return seeds;
}

export function buildScenario(mode, id) {
    const mapManager = new MapManager(WIDTH, HEIGHT);
    const mapSeeds = createSeeds();
    const areas = mapManager.loadMapFromSeeds(mapSeeds);
    const game = new GameState();
    let redBaseId = 1;
    let blueBaseId = areas.length;
    let lessonTargetAreaId = null;

    if (mode === 'structures') {
        let layout = null;
        for (const fortressId of areas.map(area => area.id)) {
            const fortressNeighbors = mapManager.adjacency[fortressId] || [];
            if (fortressNeighbors.length < 4) continue;
            for (const branchId of fortressNeighbors) {
                const branchNeighbors = mapManager.adjacency[branchId] || [];
                const parentId = branchNeighbors.find(id => id !== fortressId);
                const siblingId = branchNeighbors.find(id => id !== fortressId && id !== parentId);
                const fortressChildren = fortressNeighbors.filter(id =>
                    id !== branchId && id !== parentId && id !== siblingId
                );
                if (parentId && siblingId && fortressChildren.length >= 3) {
                    layout = { parentId, branchId, fortressId, siblingId, children: fortressChildren.slice(0, 3) };
                    break;
                }
            }
            if (layout) break;
        }
        if (!layout) throw new Error('教程地图无法构造分叉与堡垒示例');
        const used = new Set([layout.parentId, layout.branchId, layout.fortressId, layout.siblingId, ...layout.children]);
        blueBaseId = areas.map(area => area.id).find(id => !used.has(id));
        if (!blueBaseId) throw new Error('教程地图缺少蓝方基地区域');
        redBaseId = layout.parentId;
        const add = (parentId, areaId, owner = 'red') =>
            game.addNode(parentId, ...areas[areaId - 1].center, areaId, owner);
        const root = add(null, layout.parentId);
        const branch = add(root.id, layout.branchId);
        const fortress = add(branch.id, layout.fortressId);
        const frozenExample = add(branch.id, layout.siblingId);
        for (const childAreaId of layout.children) add(fortress.id, childAreaId);
        frozenExample.isFrozen = true;
        add(null, blueBaseId, 'blue');
    } else if (mode === 'combat') {
        const redBase = 1;
        let layout = null;
        for (const attackAreaId of mapManager.adjacency[redBase] || []) {
            for (const branchId of mapManager.adjacency[attackAreaId] || []) {
                if (branchId === redBase) continue;
                const neighbors = mapManager.adjacency[branchId] || [];
                const rootAreaId = neighbors.find(id => id !== attackAreaId && id !== redBase);
                const siblingAreaId = neighbors.find(id => id !== attackAreaId && id !== redBase && id !== rootAreaId);
                if (rootAreaId && siblingAreaId) {
                    layout = { attackAreaId, branchId, rootAreaId, siblingAreaId };
                    break;
                }
            }
            if (layout) break;
        }
        if (!layout) throw new Error('教程地图无法构造战斗与冻结示例');
        redBaseId = redBase;
        blueBaseId = layout.rootAreaId;
        lessonTargetAreaId = layout.attackAreaId;
        game.addNode(null, ...areas[redBaseId - 1].center, redBaseId, 'red');
        game.currentTurn = 'blue';
        const blueRoot = game.addNode(null, ...areas[blueBaseId - 1].center, blueBaseId, 'blue');
        const branch = game.addNode(blueRoot.id, ...areas[layout.branchId - 1].center, layout.branchId, 'blue');
        game.addNode(branch.id, ...areas[layout.attackAreaId - 1].center, layout.attackAreaId, 'blue');
        game.addNode(branch.id, ...areas[layout.siblingAreaId - 1].center, layout.siblingAreaId, 'blue');
        game.currentTurn = 'red';
    } else {
        const redBase = 1;
        const neighbor = mapManager.adjacency[redBase]?.[0];
        if (!neighbor) throw new Error('教程地图无法生成基地相邻区域');
        redBaseId = redBase;
        blueBaseId = mode === 'attack' ? neighbor : areas.length;
        if (mode === 'attack') lessonTargetAreaId = blueBaseId;
        game.addNode(null, ...areas[redBaseId - 1].center, redBaseId, 'red');
        game.addNode(null, ...areas[blueBaseId - 1].center, blueBaseId, 'blue');
        game.currentTurn = mode === 'turn' ? 'blue' : 'red';
    }
    return {
        id, mapSeeds, gameState: game.toJSON(), redBaseId, blueBaseId, lessonTargetAreaId,
        playerSide: 'red', opponentSide: 'blue', playerLabel: '红方', opponentLabel: '蓝方', opponentBaseId: blueBaseId
    };
}

export class TutorialController {
    constructor({ onExit }) {
        this.onExit = onExit;
        this.screen = document.getElementById('tutorial-screen');
        this.container = document.getElementById('tutorial-canvas-container');
        this.canvas = document.getElementById('tutorialCanvas');
        this.drawer = new CanvasDrawer('tutorialCanvas');
        this.chapter = document.getElementById('tutorial-chapter');
        this.title = document.getElementById('tutorial-title');
        this.body = document.getElementById('tutorial-body');
        this.instruction = document.getElementById('tutorial-instruction');
        this.progress = document.getElementById('tutorial-progress');
        this.feedback = document.getElementById('tutorial-feedback');
        this.nextButton = document.getElementById('tutorial-next');
        this.resetButton = document.getElementById('tutorial-reset');
        this.retryButton = document.getElementById('tutorial-retry');
        this.exitButton = document.getElementById('tutorial-exit');
        this.index = this.loadProgress();
        this.session = null;
        this.selectedNodeId = null;
        this.legalAreaIds = new Set();
        this.completed = false;
        this.aiController = null;
        this.aiThinking = false;
        this.matchEnded = false;
        this.matchResult = null;
        this.nextButton.addEventListener('click', () => this.advance());
        this.resetButton.addEventListener('click', () => this.reset());
        this.retryButton.addEventListener('click', () => this.retryLesson());
        this.exitButton.addEventListener('click', () => this.exit());
        this.canvas.addEventListener('click', event => this.handleCanvasClick(event));
        window.addEventListener('resize', () => this.fit(), { passive: true });
    }

    loadProgress() {
        try {
            const value = Number(localStorage.getItem(PROGRESS_KEY));
            return Number.isInteger(value) ? Math.max(0, Math.min(LESSONS.length - 1, value)) : 0;
        } catch { return 0; }
    }

    saveProgress() {
        try { localStorage.setItem(PROGRESS_KEY, String(this.index)); } catch { /* Storage may be unavailable. */ }
    }

    open() {
        this.screen.hidden = false;
        this.startLesson();
        requestAnimationFrame(() => this.fit());
    }

    fit() {
        if (this.screen.hidden) return;
        this.drawer.fitToContainer(this.container);
        this.render();
    }

    startLesson() {
        const lesson = LESSONS[this.index];
        this.aiController?.cancel();
        this.aiThinking = false;
        this.matchEnded = false;
        this.matchResult = null;
        this.pendingLessonFeedback = null;
        this.retryButton.hidden = true;
        this.selectedNodeId = null;
        this.completed = ['info', 'structures', 'finish'].includes(lesson.mode);
        this.session?.exit();
        const scenario = buildScenario(lesson.mode, 'lesson-' + this.index);
        this.lessonEngine = new TutorialLessonEngine(lesson, scenario);
        this.session = new TutorialSession(scenario, { width: WIDTH, height: HEIGHT });
        this.playerSide = this.session.runtime.playerSide;
        this.opponentSide = this.session.runtime.opponentSide;
        this.playerLabel = this.session.runtime.playerLabel;
        this.opponentLabel = this.session.runtime.opponentLabel;
        this.chapter.textContent = lesson.chapter;
        this.title.textContent = lesson.title;
        this.body.textContent = lesson.body;
        this.instruction.textContent = lesson.instruction;
        this.feedback.textContent = lesson.mode === 'turn' ? `${this.opponentLabel} AI 即将行动，请观察回合交替。` :
            lesson.mode === 'info' || lesson.mode === 'structures' ? '阅读本节内容后继续。' :
            lesson.mode === 'finish' ? '教程已完成。' :
            lesson.mode === 'practice' ? `你执${this.playerLabel}先手。完成行动后，${this.opponentLabel} AI 会自动回应。` : '等待你的操作。';
        this.nextButton.textContent = lesson.mode === 'finish' ? '完成教程' : '继续 →';
        this.nextButton.disabled = !this.completed;
        if (lesson.mode === 'turn' && this.session.runtime.ruleset.getCurrentTurn(this.session.runtime.game) === this.opponentSide) this.requestAIAction();
        this.progress.textContent = '第 ' + (this.index + 1) + ' / ' + LESSONS.length + ' 节';
        this.render();
    }

    render() {
        if (!this.session?.runtime) return;
        const runtime = this.session.runtime;
        this.legalAreaIds = new Set();
        if (this.selectedNodeId !== null && !this.completed && !this.aiThinking && runtime.ruleset.getCurrentTurn(runtime.game) === runtime.playerSide) {
            const parent = runtime.ruleset.getNode(runtime.game, this.selectedNodeId);
            if (parent) {
                this.legalAreaIds = new Set(runtime.ruleset.getLegalGrowthAreas(
                    runtime.game, parent, runtime.mapAreas.map(area => area.id),
                    { ownBaseId: runtime.playerBaseId, enemyBaseId: runtime.opponentBaseId }
                ));
            }
        }
        this.drawer.renderMap(runtime.mapAreas, runtime.redBaseId, runtime.blueBaseId,
            runtime.mapManager.shortEdges || [], this.legalAreaIds, null,
            ['attack', 'combat'].includes(LESSONS[this.index].mode) ? runtime.lessonTargetAreaId ?? (LESSONS[this.index].mode === 'attack' ? runtime.blueBaseId : null) : null);
        this.drawer.renderNodes(runtime.ruleset.getAliveNodes(runtime.game), this.selectedNodeId, [],
            runtime.mapManager.portals);
    }

    handleCanvasClick(event) {
        const lesson = LESSONS[this.index];
        if (this.completed || this.aiThinking || !['grow', 'combat', 'attack', 'practice'].includes(lesson.mode)) return;
        if (this.session.runtime.ruleset.getCurrentTurn(this.session.runtime.game) !== this.session.runtime.playerSide) return;
        const point = this.drawer.getLogicalPoint(event.clientX, event.clientY);
        if (!point) return;
        const runtime = this.session.runtime;
        const areaId = runtime.mapManager.getAreaAtPoint(point.x, point.y);
        if (!areaId) return;
        const nodes = runtime.ruleset.getAliveNodes(runtime.game);
        let clickedNode = [...nodes].reverse().find(node =>
            Math.hypot(node.x - point.x, node.y - point.y) <= 22
        );
        // An enemy-occupied legal destination is an attack target, not a selectable parent.
        if (clickedNode && clickedNode.owner !== runtime.playerSide && this.selectedNodeId !== null &&
            this.legalAreaIds.has(clickedNode.areaId)) clickedNode = null;
        if (clickedNode) {
            if (clickedNode.owner !== runtime.playerSide) {
                this.feedback.textContent = '这是对手节点。请选择己方节点作为生长起点。';
                return;
            }
            const parentCheck = this.lessonEngine.validateParent(clickedNode);
            if (!parentCheck.accepted) {
                this.selectedNodeId = null;
                this.feedback.textContent = parentCheck.feedback;
                this.render();
                return;
            }
            this.selectedNodeId = clickedNode.id;
            this.feedback.textContent = '已选中己方节点。现在点击绿色高亮区域。';
            this.render();
            return;
        }
        if (this.selectedNodeId === null) {
            this.feedback.textContent = '请先点击己方根节点。';
            return;
        }
        const parentNode = runtime.ruleset.getNode(runtime.game, this.selectedNodeId);
        const ruleResult = runtime.ruleset.canGrow(runtime.game, parentNode, areaId, {
            ownBaseId: runtime.playerBaseId,
            enemyBaseId: runtime.opponentBaseId
        });
        const teachingDecision = this.lessonEngine.evaluateAction({
            parentNode,
            targetAreaId: areaId,
            ruleResult
        });
        if (!teachingDecision.accepted) {
            this.feedback.textContent = teachingDecision.feedback;
            return;
        }
        const result = this.session.performGrowth({
            parentNodeId: this.selectedNodeId,
            targetAreaId: areaId,
            owner: runtime.playerSide
        });
        if (!result.ok) {
            this.feedback.textContent = '这一步不合法：' + result.reason + ' 请按提示重新选择。';
            return;
        }
        this.selectedNodeId = null;
        const outcome = this.resolveTutorialAction(result, runtime.playerSide);
        if (outcome.ended) {
            this.render();
            return;
        }
        if (lesson.mode === 'practice' || lesson.mode === 'combat' || lesson.mode === 'attack') {
            const objectiveReached = lesson.mode === 'combat' &&
                areaId === runtime.lessonTargetAreaId && result.action.isAttack;

            if (objectiveReached) {
                this.completed = true;
                this.feedback.textContent = '战斗教学目标完成。观察目标枝条的清除结果，以及分叉祖先是否被冻结。';
                this.nextButton.disabled = false;
            } else {
                this.pendingLessonFeedback = teachingDecision.feedback || null;
                this.finishTutorialTurn(runtime.playerSide);
                this.requestAIAction();
            }
        } else {
            this.finishTutorialTurn(runtime.playerSide);
            this.completed = true;
            this.feedback.textContent = `生长成功。行动权已切换给${this.opponentLabel}，双方按回合轮流行动。`;
            this.nextButton.disabled = false;
        }
        this.render();
    }

    ensureAIController() {
        if (this.aiController) return;
        try {
            this.aiController = new TutorialAIController({
                onDecision: decision => this.handleAIResponse(decision),
                onError: error => {
                    this.aiThinking = false;
                    this.completed = true;
                    this.nextButton.disabled = false;
                    this.feedback.textContent = `${this.opponentLabel} AI 暂时无法行动：` + error + '。本节可以继续，或重置后重试。';
                    this.render();
                }
            });
        } catch (error) {
            this.completed = true;
            this.nextButton.disabled = false;
            this.feedback.textContent = '当前环境无法启动教程 AI：' + (error?.message || String(error)) + '。你可以继续教程。';
        }
    }

    requestAIAction() {
        const runtime = this.session?.runtime;
        if (!runtime || runtime.ruleset.isGameOver(runtime.game) || runtime.ruleset.getCurrentTurn(runtime.game) !== runtime.opponentSide || this.aiThinking || this.completed) return;
        this.ensureAIController();
        if (!this.aiController) return;
        this.aiThinking = true;
        this.selectedNodeId = null;
        this.nextButton.disabled = true;
        this.feedback.textContent = `${this.opponentLabel} AI 正在分析当前局面……`;
        this.render();
        try { this.aiController.request(runtime, 'easy', runtime.opponentSide); }
        catch (error) {
            this.aiThinking = false;
            this.completed = true;
            this.nextButton.disabled = false;
            this.feedback.textContent = `${this.opponentLabel} AI 请求失败：` + (error?.message || String(error)) + '。你可以继续教程。';
        }
    }

    handleAIResponse(decision) {
        const runtime = this.session?.runtime;
        if (!runtime || this.screen.hidden || runtime.ruleset.isGameOver(runtime.game)) return;
        this.aiThinking = false;
        const { parentNodeId, targetAreaId } = decision;
        if (parentNodeId === null && targetAreaId === null) {
            this.finishTutorialTurn(runtime.opponentSide);
            this.afterOpponentTurn();
            return;
        }
        const result = this.session.performGrowth({ parentNodeId, targetAreaId, owner: runtime.opponentSide });
        if (!result.ok) {
            this.completed = true;
            this.nextButton.disabled = false;
            this.feedback.textContent = `${this.opponentLabel} AI 行动未通过规则验证：` + result.reason + '。本节可以继续，建议记录此问题。';
            this.render();
            return;
        }
        const outcome = this.resolveTutorialAction(result, runtime.opponentSide);
        if (!outcome.ended) this.finishTutorialTurn(runtime.opponentSide);
        this.afterOpponentTurn();
    }

    resolveTutorialAction(result, owner) {
        const runtime = this.session.runtime;
        const ownBaseId = owner === runtime.playerSide ? runtime.playerBaseId : runtime.opponentBaseId;
        const enemyBaseId = owner === runtime.playerSide ? runtime.opponentBaseId : runtime.playerBaseId;
        const outcome = runtime.ruleset.resolveTutorialAction(runtime.game, result, owner, {
            ownBaseId,
            enemyBaseId
        });
        if (outcome.ended) this.finishTutorialMatch(outcome.winner, outcome.reason);
        return outcome;
    }

    finishTutorialTurn(owner) {
        const runtime = this.session?.runtime;
        if (!runtime || runtime.ruleset.isGameOver(runtime.game)) return;
        const currentTurn = runtime.ruleset.getCurrentTurn(runtime.game);
        if (currentTurn !== owner) {
            throw new Error('教程回合推进方与当前规则状态不一致');
        }
        runtime.ruleset.advanceTurn(runtime.game);
    }

    afterOpponentTurn() {
        const lesson = LESSONS[this.index];
        const runtime = this.session?.runtime;
        if (!runtime || runtime.ruleset.isGameOver(runtime.game)) return;
        this.render();
        if (lesson.mode === 'turn') {
            this.completed = true;
            this.nextButton.disabled = false;
            this.feedback.textContent = `${this.opponentLabel} AI 已完成行动。现在轮到${this.playerLabel}，双方按回合交替行动。`;
        } else if (['practice', 'combat', 'attack'].includes(lesson.mode)) {
            if (lesson.mode === 'practice') {
                this.feedback.textContent = `${this.opponentLabel} AI 已完成行动。现在轮到你，请继续选择己方节点并生长。`;
            } else {
                const explanation = this.pendingLessonFeedback;
                this.pendingLessonFeedback = null;
                this.feedback.textContent = (explanation ? explanation + ' ' : '') +
                    `${this.opponentLabel} AI 已完成回应。观察局面变化，继续尝试完成本节教学目标。`;
            }
            this.nextButton.disabled = true;
        }
    }

    finishTutorialMatch(winner, reason) {
        this.matchEnded = true;
        this.matchResult = { winner, reason };
        this.retryButton.hidden = winner === this.playerSide;
        this.completed = true;
        this.aiThinking = false;
        this.nextButton.disabled = false;
        const winnerLabel = winner === this.playerSide ? '你（玩家方）' : `${this.opponentLabel} AI`;
        const reasonLabel = reason === 'enemy_base_reached' ? '成功突入敌方基地' : '摧毁对方全部根节点';
        const deviationFeedback = winner === this.opponentSide && this.pendingLessonFeedback
            ? '此前的行动虽然符合规则，但偏离了本节目标。' + this.pendingLessonFeedback + ' 蓝方随后取得胜利。'
            : '';
        this.pendingLessonFeedback = null;
        this.feedback.textContent = '对局结束：' + winnerLabel + '获胜。结束原因：' + reasonLabel + '。' +
            deviationFeedback + '你可以继续教程，也可以选择重试本节。';
        this.instruction.textContent = '本局已经结束。观察胜负原因与行动后果，再决定继续教程或重试本节。';
    }
    advance() {
        if (!this.completed) return;
        if (LESSONS[this.index].mode === 'finish') {
            try { localStorage.removeItem(PROGRESS_KEY); } catch { /* Ignore storage errors. */ }
            this.exit();
            return;
        }
        this.index = Math.min(LESSONS.length - 1, this.index + 1);
        this.saveProgress();
        this.startLesson();
    }

    reset() {
        this.index = 0;
        this.saveProgress();
        this.startLesson();
    }

    retryLesson() {
        if (!this.matchEnded) return;
        this.startLesson();
    }

    exit() {
        this.aiController?.dispose();
        this.aiController = null;
        this.aiThinking = false;
        this.session?.exit();
        this.session = null;
        this.screen.hidden = true;
        this.onExit?.();
    }
}
