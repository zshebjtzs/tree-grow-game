// js/main.js
import { ASSETS } from './config/assets.js';
import { deriveMatchWorkspaceView, createMatchWorkspaceController } from './app/MatchWorkspaceViewModel.js';
import { createResultPresentationData, createQuickStatisticsSummary } from './app/ResultPresentationData.js';
import { createComparisonBarData } from './app/ResultComparisonBar.js';
import { getTopologyBoundsCenter } from './presentation/lobby/TopologySummary.js';
import { GameState } from './game/GameState.js';
import { AppState } from './app/AppState.js';
import { MatchLifecycle } from './app/MatchLifecycle.js';
import { ModeRegistry } from './modes/ModeRegistry.js';
import { CLASSIC_MODE } from './modes/ClassicMode.js';
import { QUICK_MODE } from './modes/QuickMode.js';
import { SINGLE_TRUNK_MODE } from './modes/SingleTrunkMode.js';
import { getSingleTrunkBoundarySides, getOppositeSingleTrunkBoundarySide, getSingleTrunkBoundarySideLabel, validateSingleTrunkBaseEdges } from './modes/SingleTrunkBaseSelection.js';
import { FRONTIER_MODE, FRONTIER_CLOCK_CONFIG, FRONTIER_DECISION_TIME_MS, createFrontierDecisionClockSaveData } from './modes/FrontierMode.js';
import { CAMPAIGN_MODE } from './modes/CampaignMode.js';
import { MapManager, MAP_GENERATOR_VERSION } from './core/MapManager.js';
import { createRandom, createRandomSeed, normalizeSeed, normalizeSeedFromDecimalString, MAX_SEED } from './core/SeededRandom.js';
import { CanvasDrawer } from './renderer/CanvasDrawer.js';
import { getMapDimensions, resolveMapDimensions } from './renderer/MapLayout.js';
import { isMapPanStart, createMapPanGesture, updateMapPanGesture, matchesMapPanPointer } from './renderer/MapPanGesture.js';
import { RulesetRegistry } from './modes/RulesetRegistry.js';
import { CLASSIC_RULESET } from './modes/ClassicRuleset.js';
import { QUICK_RULESET, QUICK_RULESET_V1_0, getQuickFortressLimit } from './modes/QuickRuleset.js';
import { normalizeQuickExtensions, QUICK_EXTENSION_DEFAULTS } from './modes/QuickExtensionSystem.js';
import { SINGLE_TRUNK_RULESET } from './modes/SingleTrunkRuleset.js';
import { FRONTIER_RULESET } from './modes/FrontierRuleset.js';
import { CAMPAIGN_RULESET } from './modes/CampaignRuleset.js';
import { FrontierScoreTracker } from './modes/FrontierScoreTracker.js';
import { PresentationController } from './presentation/PresentationController.js';
import { createCombatEvent } from './presentation/CombatEvent.js';
import { ClassicCombatEventPresenter } from './presentation/ClassicCombatEventPresenter.js';
import { RuleEventPresenterRegistry } from './presentation/RuleEventPresenterRegistry.js';
import { getMatchCombatAnimationDurationMs } from './presentation/AnimationDurations.js';
import { normalizeAnimationStyle } from './presentation/AnimationStyle.js';
import { AudioController } from './presentation/AudioController.js';
import { captureResultTopology, drawResultTopology, drawResultTopologyHighlights } from './presentation/ResultTopologyRenderer.js';
import { renderVerdictSigil } from './presentation/ResultVerdictSigilRenderer.js';
import { ReplayTransitionController } from './replay/ReplayTransitionController.js';
import { MatchTracker } from './game/MatchTracker.js';
import { MatchHistory } from './game/MatchHistory.js';
import { UndoManager } from './game/UndoManager.js';
import { createRematchConfig } from './app/RematchConfig.js';
import { normalizeMatchConfig, isAIControlled, getAIConfig, getAISides, getMatchMode } from './app/MatchSides.js';
import { getDifficultyLabel, getDifficultyProfile, DIFFICULTY_LEVELS } from './ai/DifficultyProfiles.js';
import { createAIRequestIdentity, matchesAIRequestIdentity } from './ai/AIRequestIdentity.js';
import { AIWorkerClient } from './ai/AIWorkerClient.js';
import { TutorialController } from './tutorial/TutorialController.js';
import { ReplaySession } from './replay/ReplaySession.js';
import { ReplayController } from './replay/ReplayController.js';
import { ReplayAnimationController } from './replay/ReplayAnimationController.js';
import { ReplayAudioScheduler } from './replay/ReplayAudioScheduler.js';
import { ReplayNavigationState } from './replay/ReplayNavigationState.js';
import { ReplaySaveValidator } from './replay/ReplaySaveValidator.js';
import { encodeSaveFile, decodeSaveFile } from './storage/SaveCodec.js';
import { migrateSaveData, CURRENT_SAVE_SCHEMA_VERSION, CURRENT_ENGINE_VERSION } from './storage/SaveMigration.js';
import { formatReplayAction, formatReplayEvent } from './replay/ReplayFormatter.js';
import { computeTimelineWindow } from './replay/ReplayTimelineWindow.js';
import { SettingsManager } from './settings/SettingsManager.js';
import { MatchClock } from './clock/MatchClock.js';
import { LayoutPreferences } from './app/LayoutPreferences.js';
import { CLOCK_PRESETS, normalizeClockConfig, normalizeClockSaveData, createClockSaveData } from './clock/ClockConfig.js';

// Apply shared brand assets to every UI entry point.
document.querySelectorAll('.brand-logo').forEach(image => { image.src = ASSETS.brand.logo; });

// 1. 初始化各模块

const layoutPreferences = new LayoutPreferences();
function applyLayoutPreferenceStyles() {
    const preferences = layoutPreferences.getAll();
    for (const workspace of document.querySelectorAll('[data-layout-workspace]')) {
        workspace.style.setProperty('--left-sidebar-width', `${preferences.leftSidebarWidth}px`);
        workspace.style.setProperty('--right-sidebar-width', `${preferences.rightSidebarWidth}px`);
        for (const sidebar of workspace.querySelectorAll('[data-sidebar]')) {
            const side = sidebar.dataset.sidebar;
            sidebar.open = preferences[`${side}SidebarOpen`];
        }
        for (const handle of workspace.querySelectorAll('[data-resize-handle]')) {
            const side = handle.dataset.resizeHandle;
            const sidebar = workspace.querySelector(`[data-sidebar="${side}"]`);
            handle.hidden = !sidebar?.open;
            handle.setAttribute('aria-valuenow', String(preferences[`${side}SidebarWidth`]));
        }
    }
}
const statusbarResizeHandle = document.getElementById('statusbar-resize-handle');
function applyStatusbarHeight(value) {
    const height = Math.max(56, Math.min(110, Math.round(value)));
    document.getElementById('game-screen')?.style.setProperty('--statusbar-height', `${height}px`);
    if (statusbarResizeHandle) statusbarResizeHandle.setAttribute('aria-valuenow', String(height));
    return height;
}
applyStatusbarHeight(layoutPreferences.get('statusbarHeight'));
applyLayoutPreferenceStyles();

function updateWorkspaceLayoutMode(workspace) {
    const rect = workspace.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nextMode = rect.width < 1040 || rect.height < 620 ? 'compact' : 'wide';
    if (workspace.dataset.layoutMode === nextMode) return;
    workspace.dataset.layoutMode = nextMode;
    if (nextMode === 'compact') {
        const opened = [...workspace.querySelectorAll('[data-sidebar][open]')];
        opened.slice(0, -1).forEach(sidebar => { sidebar.open = false; });
    }
}
if ('ResizeObserver' in window) {
    const workspaceObserver = new ResizeObserver(entries => entries.forEach(entry => updateWorkspaceLayoutMode(entry.target)));
    document.querySelectorAll('[data-layout-workspace]').forEach(workspace => workspaceObserver.observe(workspace));
} else {
    const updateAllWorkspaceModes = () => document.querySelectorAll('[data-layout-workspace]').forEach(updateWorkspaceLayoutMode);
    window.addEventListener('resize', updateAllWorkspaceModes, { passive: true });
    updateAllWorkspaceModes();
}

for (const sidebar of document.querySelectorAll('[data-sidebar]')) {
    sidebar.addEventListener('toggle', () => {
        const side = sidebar.dataset.sidebar;
        layoutPreferences.set(`${side}SidebarOpen`, sidebar.open);
        const ownerWorkspace = sidebar.closest('[data-layout-workspace]');
        if (ownerWorkspace?.dataset.layoutMode === 'compact' && sidebar.open) {
            const other = ownerWorkspace.querySelector(`[data-sidebar="${side === 'left' ? 'right' : 'left'}"]`);
            if (other?.open) other.open = false;
        }
        for (const workspace of document.querySelectorAll('[data-layout-workspace]')) {
            const counterpart = workspace.querySelector(`[data-sidebar="${side}"]`);
            if (counterpart && counterpart !== sidebar) counterpart.open = sidebar.open;
            const handle = workspace.querySelector(`[data-resize-handle="${side}"]`);
            if (handle) handle.hidden = !sidebar.open;
        }
    });
}
document.addEventListener('click', event => {
    document.querySelectorAll('[data-layout-workspace][data-layout-mode="compact"]').forEach(workspace => {
        if (workspace.contains(event.target) && !event.target.closest('[data-sidebar]')) {
            workspace.querySelectorAll('[data-sidebar][open]').forEach(sidebar => { sidebar.open = false; });
        }
    });
});

function beginStatusbarResize(event, pointerMode) {
    if (event.button !== 0 || statusbarResizeHandle.classList.contains('is-resizing')) return;
    event.preventDefault();
    const currentHeight = Number.parseFloat(getComputedStyle(gameScreen).getPropertyValue('--statusbar-height'));
    const startHeight = Number.isFinite(currentHeight) && currentHeight > 0
        ? currentHeight
        : layoutPreferences.get('statusbarHeight');
    const startY = event.clientY;
    const pointerId = pointerMode ? event.pointerId : null;
    statusbarResizeHandle.classList.add('is-resizing');

    const move = moveEvent => {
        if (pointerMode && moveEvent.pointerId !== pointerId) return;
        applyStatusbarHeight(startHeight + startY - moveEvent.clientY);
        moveEvent.preventDefault?.();
    };
    const finish = finishEvent => {
        if (pointerMode && finishEvent && finishEvent.pointerId !== pointerId) return;
        window.removeEventListener(pointerMode ? 'pointermove' : 'mousemove', move, true);
        window.removeEventListener(pointerMode ? 'pointerup' : 'mouseup', finish, true);
        if (pointerMode) window.removeEventListener('pointercancel', finish, true);
        statusbarResizeHandle.classList.remove('is-resizing');
        const appliedHeight = Number.parseInt(gameScreen.style.getPropertyValue('--statusbar-height'), 10) || startHeight;
        layoutPreferences.set('statusbarHeight', appliedHeight);
        applyStatusbarHeight(layoutPreferences.get('statusbarHeight'));
    };

    // Track the full drag at window capture phase, not on the 8px separator.
    window.addEventListener(pointerMode ? 'pointermove' : 'mousemove', move, { capture: true, passive: false });
    window.addEventListener(pointerMode ? 'pointerup' : 'mouseup', finish, true);
    if (pointerMode) window.addEventListener('pointercancel', finish, true);
}
statusbarResizeHandle?.addEventListener('mousedown', event => beginStatusbarResize(event, false));
// Touch and pen use Pointer Events; desktop mouse uses mouse events.
statusbarResizeHandle?.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse') return;
    beginStatusbarResize(event, true);
});
statusbarResizeHandle?.addEventListener('keydown', event => {
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const step = event.shiftKey ? 24 : 12;
    layoutPreferences.set('statusbarHeight', layoutPreferences.get('statusbarHeight') + (event.key === 'ArrowUp' ? step : -step));
    applyStatusbarHeight(layoutPreferences.get('statusbarHeight'));
});
let sidebarResizeGesture = null;
function applySidebarWidth(side, value) {
    const width = Math.max(180, Math.min(420, Math.round(value)));
    for (const workspace of document.querySelectorAll('[data-layout-workspace]')) {
        workspace.style.setProperty(`--${side}-sidebar-width`, `${width}px`);
        const handle = workspace.querySelector(`[data-resize-handle="${side}"]`);
        if (handle) handle.setAttribute('aria-valuenow', String(width));
    }
    return width;
}
function updateSidebarWidth(side, value) {
    const key = `${side}SidebarWidth`;
    layoutPreferences.set(key, value);
    applySidebarWidth(side, layoutPreferences.get(key));
}
for (const handle of document.querySelectorAll('[data-resize-handle]')) {
    handle.addEventListener('pointerdown', event => {
        if (window.matchMedia('(max-width: 900px)').matches) return;
        if (event.button !== 0) return;
        event.preventDefault();
        const side = handle.dataset.resizeHandle;
        sidebarResizeGesture = {
            pointerId: event.pointerId,
            side,
            startX: event.clientX,
            startWidth: layoutPreferences.get(`${side}SidebarWidth`),
            handle
        };
        handle.classList.add('is-resizing');
        handle.setPointerCapture?.(event.pointerId);
    });
    handle.addEventListener('pointermove', event => {
        if (!sidebarResizeGesture || sidebarResizeGesture.pointerId !== event.pointerId) return;
        const delta = event.clientX - sidebarResizeGesture.startX;
        const direction = sidebarResizeGesture.side === 'left' ? 1 : -1;
        sidebarResizeGesture.currentWidth = applySidebarWidth(
            sidebarResizeGesture.side,
            sidebarResizeGesture.startWidth + delta * direction
        );
    });
    const finishSidebarResize = event => {
        if (!sidebarResizeGesture || (event && sidebarResizeGesture.pointerId !== event.pointerId)) return;
        const gesture = sidebarResizeGesture;
        gesture.handle.classList.remove('is-resizing');
        if (Number.isFinite(gesture.currentWidth)) {
            layoutPreferences.set(`${gesture.side}SidebarWidth`, gesture.currentWidth);
        }
        sidebarResizeGesture = null;
    };
    handle.addEventListener('pointerup', finishSidebarResize);
    handle.addEventListener('pointercancel', finishSidebarResize);
    handle.addEventListener('lostpointercapture', finishSidebarResize);
    handle.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        const side = handle.dataset.resizeHandle;
        const grows = side === 'left' ? event.key === 'ArrowRight' : event.key === 'ArrowLeft';
        const direction = grows ? 1 : -1;
        updateSidebarWidth(side, layoutPreferences.get(`${side}SidebarWidth`) + direction * (event.shiftKey ? 32 : 12));
    });
}

const appState = new AppState();
const modeRegistry = new ModeRegistry();
modeRegistry.register(CLASSIC_MODE);
modeRegistry.register(QUICK_MODE);
modeRegistry.register(SINGLE_TRUNK_MODE);
modeRegistry.register(FRONTIER_MODE);
modeRegistry.register(CAMPAIGN_MODE);
const rulesetRegistry = new RulesetRegistry();
rulesetRegistry.register(CLASSIC_RULESET);
rulesetRegistry.register(QUICK_RULESET_V1_0);
rulesetRegistry.register(QUICK_RULESET);
rulesetRegistry.register(SINGLE_TRUNK_RULESET);
rulesetRegistry.register(FRONTIER_RULESET);
rulesetRegistry.register(CAMPAIGN_RULESET);
const themeToggle = document.getElementById('theme-toggle');
const THEME_STORAGE_KEY = 'treeGrow:theme';
const colorSchemePreference = globalThis.matchMedia?.('(prefers-color-scheme: light)');
let settingsManager = null;
function resolveTheme(preference) {
    if (preference === 'system') return colorSchemePreference?.matches ? 'light' : 'dark';
    return preference === 'light' ? 'light' : 'dark';
}
function applyTheme(theme, persist = true) {
    const preference = ['system', 'light', 'dark'].includes(theme) ? theme : 'dark';
    const normalizedTheme = resolveTheme(preference);
    document.documentElement.dataset.theme = normalizedTheme;
    document.documentElement.dataset.themePreference = preference;
    const browserThemeColor = document.getElementById('browser-theme-color');
    if (browserThemeColor) browserThemeColor.content = normalizedTheme === 'light' ? '#f2f5f3' : '#101722';
    if (themeToggle) {
        const isLight = normalizedTheme === 'light';
        themeToggle.setAttribute('aria-pressed', String(isLight));
        themeToggle.setAttribute('aria-label', isLight ? '切换到深色主题' : '切换到浅色主题');
        themeToggle.title = isLight ? '切换到深色主题' : '切换到浅色主题';
        themeToggle.querySelector('.theme-toggle-icon').textContent = isLight ? '☾' : '☀';
        themeToggle.querySelector('.theme-toggle-label').textContent = isLight ? '深色' : '浅色';
    }
    if (persist) {
        try {
            if (preference === 'system') localStorage.removeItem(THEME_STORAGE_KEY);
            else localStorage.setItem(THEME_STORAGE_KEY, preference);
        } catch (error) { console.warn('保存主题偏好失败：', error); }
    }
}
applyTheme(document.documentElement.dataset.themePreference || document.documentElement.dataset.theme, false);

function mountThemeToggle() {
    const activeScreen = document.querySelector('#app > section:not([hidden])');
    const host = activeScreen?.querySelector('[data-theme-host]');
    if (host && themeToggle && themeToggle.parentElement !== host) host.appendChild(themeToggle);
}

themeToggle?.addEventListener('click', () => {
    const nextTheme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    if (settingsManager) settingsManager.set('theme', nextTheme);
    else applyTheme(nextTheme);
});

const themeHostObserver = new MutationObserver(mountThemeToggle);
themeHostObserver.observe(document.getElementById('app'), {
    subtree: true,
    attributes: true,
    attributeFilter: ['hidden']
});
mountThemeToggle();

let activeMatchConfig = null;
let activeModeConfig = Object.freeze({ modeId: 'classic', rulesetConfig: Object.freeze({}) });
let matchTracker = null;
let matchHistory = null;
let matchClock = null;
let decisionClock = null;
let pendingDecisionTimeoutSide = null;
let undoManager = null;
let lastMatchResult = null;
let lastResultTopologySnapshot = null;
let lastResultQuickSnapshot = null;
const LAST_MATCH_KEY = 'treeGrow:lastMatch:v1';
let mapManager = new MapManager(1800, 1200);
// Declare before the initial ruleset is created; the factory's default parameter
// reads this binding during module initialization.
let generationSeed = null;
function createRulesetForMode(modeId = 'classic', rulesetConfig = {}, mapManagerOverride = mapManager, seedOverride = generationSeed) {
    const mode = modeRegistry.get(modeId);
    const runtimeOptions = { mapManager: mapManagerOverride, ...rulesetConfig };
    if (modeId === 'campaign') {
        runtimeOptions.random = seedOverride == null
            ? Math.random
            : createRandom((seedOverride ^ 0xc4a9f17b) >>> 0);
    }
    return rulesetRegistry.create(mode.rulesetId, runtimeOptions);
}
let ruleset = createRulesetForMode();
let game = ruleset.createInitialState();
let mapAreas = [];
let mapAreaCount = 50;
let openingRandom = Math.random;
const drawer = new CanvasDrawer('gameCanvas');
const replayDrawer = new CanvasDrawer('replayCanvas');
let replaySession = null;
let replayController = null;
let replayAnimationController = null;
let replayMapManager = null;
let replayMapAreas = [];
let replayMetadata = null;
let panGesture = null;
let replayPanGesture = null;
let spacePanActive = false;
let replayImportWorker = null;
let replayImportRequestId = 0;
let replayTimelineEntries = [];
let replayPreviewStep = null;
let replaySelectedTarget = null;
let replayDragStartStep = null;
let replayDragActive = false;
let replaySeekToken = 0;
const replayNavigation = new ReplayNavigationState();
const REPLAY_TIMELINE_ROW_HEIGHT = 44;
let presentation;
let hoverAreaId = null;
let hoverNodeId = null;
let latestCombatEvent = null;
let feedbackTimeoutId = null;

// 2. 游戏阶段与状态变量
let gamePhase = 'selectRed';
let redBaseId = null;
let blueBaseId = null;
let selectedNodeId = null;
let workspacePinnedNodeId = null;
let legalAreaIds = new Set();
let campaignItemTargeting = null;
let campaignItemStatusMessage = '道具不消耗回合。选择道具后，在地图上指定目标。';
let campaignItemStatusState = 'info';

let dyingNodes = [];
let isAnimating = false;
let isPaused = false;
let combatTimeoutId = null;

// --- AI 相关变量 ---
let isAIMode = false;       
let isAIThinking = false;
let aiProgress = null;
let aiTargetAreaId = null;
let aiWorkerClient = null;
let aiRequestId = 0;
let aiRequestSessionId = null;
let aiRequestIdentity = null;
let loadRequestId = 0;         

// 3. 获取 UI 控件
const turnIndicator = document.getElementById('turnIndicator');
const gameHint = document.getElementById('game-hint');
const phaseIndicator = document.getElementById('phase-indicator');
const selectionIndicator = document.getElementById('selection-indicator');
const threatIndicator = document.getElementById('threat-indicator');
const stageCaption = document.getElementById('stage-caption-text');
const endTurnBtn = document.getElementById('endTurn');
const undoRedBtn = document.getElementById('undo-red-btn');
const undoBlueBtn = document.getElementById('undo-blue-btn');
const undoPlayerBtn = document.getElementById('undo-player-btn');
const saveBtn = document.getElementById('saveBtn');
const loadBtn = document.getElementById('loadBtn');
const pauseBtn = document.getElementById('pauseBtn');
const restartBtn = document.getElementById('restartBtn');
const menuBtn = document.getElementById('menuBtn');
const redNodeCount = document.getElementById('red-node-count');
const blueNodeCount = document.getElementById('blue-node-count');
const modeIndicator = document.getElementById('mode-indicator');
const mapSeedIndicator = document.getElementById('map-seed-indicator');
const zoomOutBtn = document.getElementById('zoom-out-btn');
const zoomInBtn = document.getElementById('zoom-in-btn');
const fitMapBtn = document.getElementById('fit-map-btn');
const zoomLevel = document.getElementById('zoom-level');
const viewportModeBtn = document.getElementById('viewport-mode-btn');
const resetViewportBtn = document.getElementById('reset-viewport-btn');
const modeSelect = document.getElementById('mode-select');
const quickModeOptions = document.getElementById('quick-mode-options');
const maxFortressesSelect = document.getElementById('max-fortresses-select');
const clockSetupPanel = document.querySelector('.clock-setup-panel');
const frontierScoreHud = document.getElementById('frontier-score-hud');
const frontierRedScore = document.getElementById('frontier-red-score');
const frontierBlueScore = document.getElementById('frontier-blue-score');
const frontierTerritorySummary = document.getElementById('frontier-territory-summary');
const frontierCentralSummary = document.getElementById('frontier-central-summary');
const redControlSelect = document.getElementById('red-control-select');
const blueControlSelect = document.getElementById('blue-control-select');
const redDifficultySelect = document.getElementById('red-difficulty-select');
const blueDifficultySelect = document.getElementById('blue-difficulty-select');
const redDifficultyGroup = document.getElementById('red-difficulty-group');
const blueDifficultyGroup = document.getElementById('blue-difficulty-group');
const areaCountInput = document.getElementById('area-count-input');
const generationSeedInput = document.getElementById('generation-seed-input');
const clockEnabledInput = document.getElementById('clock-enabled-input');
const clockPresetSelect = document.getElementById('clock-preset-select');
const clockCustomFields = document.getElementById('clock-custom-fields');
const clockInitialMinutesInput = document.getElementById('clock-initial-minutes');
const clockInitialSecondsInput = document.getElementById('clock-initial-seconds');
const clockIncrementSecondsInput = document.getElementById('clock-increment-seconds');
const clockHud = document.getElementById('clock-hud');
const redClockValue = document.getElementById('red-clock-value');
const blueClockValue = document.getElementById('blue-clock-value');
const clockHudStatus = document.getElementById('clock-hud-status');
function isAIPlayer(side) {
    return Boolean(activeMatchConfig && isAIControlled(activeMatchConfig, side));
}
function updateMapSeedIndicator() {
    if (mapSeedIndicator) mapSeedIndicator.textContent = `地图 ${mapAreaCount} · Seed ${generationSeed ?? '—'}`;
}
function getSideDifficulty(side) {
    return getAIConfig(activeMatchConfig, side)?.difficulty || 'medium';
}
function syncPlayerSetupFields() {
    const mode = modeRegistry.get(modeSelect.value);
    const aiAvailable = Boolean(mode.aiProviderId);
    const maxAISides = Number.isSafeInteger(mode.capabilities.maxAISides)
        ? mode.capabilities.maxAISides
        : 2;
    const selectedControls = [redControlSelect, blueControlSelect];
    let selectedAISides = selectedControls.filter(select => select.value === 'ai').length;
    for (const select of [blueControlSelect, redControlSelect]) {
        if (selectedAISides <= maxAISides) break;
        if (select.value === 'ai') {
            select.value = 'human';
            selectedAISides--;
        }
    }
    for (const select of selectedControls) {
        const aiOption = select.querySelector('option[value="ai"]');
        const atLimit = selectedAISides >= maxAISides && select.value !== 'ai';
        if (aiOption) aiOption.disabled = !aiAvailable || atLimit;
        if (!aiAvailable && select.value === 'ai') select.value = 'human';
    }
    redDifficultyGroup.hidden = redControlSelect.value !== 'ai';
    blueDifficultyGroup.hidden = blueControlSelect.value !== 'ai';
}
function syncModeSetupFields() {
    const mode = modeRegistry.get(modeSelect.value);
    const quickMode = mode.id === 'quick' || mode.id === 'frontier';
    const frontierMode = mode.id === 'frontier';
    const campaignMode = mode.id === 'campaign';
    const campaignModeOptions = document.getElementById('campaign-mode-options');
    if (campaignModeOptions) campaignModeOptions.hidden = !campaignMode;
    areaCountInput.min = campaignMode ? '100' : mode.id === 'quick' ? '24' : '20';
    areaCountInput.max = mode.id === 'quick' ? '40' : '100';
    if (campaignMode) areaCountInput.value = '100';
    else if (mode.id === 'quick' && (Number(areaCountInput.value) < 24 || Number(areaCountInput.value) > 40)) areaCountInput.value = '32';
    else if (Number(areaCountInput.value) > 100) areaCountInput.value = '100';
    quickModeOptions.hidden = !quickMode;
    const modeHint = quickModeOptions.querySelector('.map-setup-hint');
    if (modeHint) modeHint.textContent = frontierMode
        ? '边境争夺沿用快攻生长与堡垒规则；双方专属领土各约 15%，控制中立区域获得分数。整局棋钟为 1 分钟 + 0 秒，每回合另有 4 秒决策时限，超时自动跳过。'
        : '地图规模 24–40 区域，标准规模为 32；每方固定 1 个堡垒上限。通过拓扑预算与周期信标争夺决定胜负。';
    if (clockSetupPanel) clockSetupPanel.hidden = mode.capabilities.clock !== true;
    if (frontierMode) {
        clockEnabledInput.checked = true;
        clockEnabledInput.disabled = true;
        clockPresetSelect.value = '1+0';
        clockPresetSelect.disabled = true;
        if (clockCustomFields) clockCustomFields.hidden = true;
    } else {
        clockEnabledInput.disabled = false;
        clockPresetSelect.disabled = false;
        syncClockSetupFields();
    }

    const fortressSetupField = maxFortressesSelect.closest('.setup-field');
    if (fortressSetupField) fortressSetupField.hidden = !frontierMode;
    const areaCount = Number(areaCountInput.value);
    const resolvedAreaCount = Number.isSafeInteger(areaCount) && areaCount > 0 ? areaCount : 50;
    const maximum = getQuickFortressLimit(resolvedAreaCount);
    const previous = Number(maxFortressesSelect.value);
    maxFortressesSelect.replaceChildren(...Array.from({ length: maximum + 1 }, (_, value) => {
        const option = document.createElement('option');
        option.value = String(value);
        option.textContent = String(value);
        return option;
    }));
    maxFortressesSelect.value = String(Number.isSafeInteger(previous) && previous >= 0 && previous <= maximum
        ? previous
        : Math.min(1, maximum));
    syncPlayerSetupFields();
}
function readModeSetupConfig(areaCount = Number(areaCountInput.value)) {
    const modeId = modeSelect.value;
    if (modeId === 'campaign') {
        const itemCosts = {};
        for (const itemId of ['thorn', 'forbidden-zone', 'ambush', 'seal']) {
            const input = document.getElementById('campaign-cost-' + itemId);
            if (!input || input.value.trim() === '') continue;
            const cost = Number(input.value);
            if (!Number.isSafeInteger(cost) || cost < 0 || cost > 999) {
                throw new TypeError('战术道具成本必须是 0–999 之间的整数。');
            }
            itemCosts[itemId] = cost;
        }
        const durationInput = document.getElementById('campaign-zone-duration');
        const duration = durationInput?.value.trim() === '' ? null : Number(durationInput.value);
        if (duration !== null && (!Number.isSafeInteger(duration) || duration < 1 || duration > 30)) {
            throw new TypeError('禁区持续时间必须是 1–30 个完整轮次。');
        }
        const readWorldInteger = (id, fallback, minimum, maximum, label) => {
            const input = document.getElementById(id);
            const value = input?.value.trim() === '' ? fallback : Number(input.value);
            if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
                throw new TypeError(label + '必须是 ' + minimum + '–' + maximum + ' 之间的整数。');
            }
            return value;
        };
        const phaseDurations = {
            awakening: readWorldInteger('campaign-phase-awakening', 4, 1, 100, '苏醒期长度'),
            active: readWorldInteger('campaign-phase-active', 6, 1, 100, '活跃期长度'),
            turmoil: readWorldInteger('campaign-phase-turmoil', 8, 1, 100, '动荡期长度')
        };
        const eventChance = {
            awakening: readWorldInteger('campaign-event-chance-awakening', 28, 0, 100, '苏醒期事件概率') / 100,
            active: readWorldInteger('campaign-event-chance-active', 38, 0, 100, '活跃期事件概率') / 100,
            turmoil: readWorldInteger('campaign-event-chance-turmoil', 48, 0, 100, '动荡期事件概率') / 100
        };
        return {
            modeId,
            rulesetConfig: {
                itemCosts,
                forbiddenZoneDurationRounds: duration,
                worldConfig: { phaseDurations, eventChance, maxLargeAreaEvents: 2 }
            }
        };
    }
    if (modeId === 'classic' || modeId === 'single-trunk') return { modeId, rulesetConfig: {} };
    if (modeId === 'quick') return { modeId, rulesetConfig: { maxFortresses: 1, quickExtensions: { ...QUICK_EXTENSION_DEFAULTS } } };
    if (modeId !== 'frontier') throw new RangeError(`未知游戏模式：${modeId}`);
    const maximum = getQuickFortressLimit(areaCount);
    const maxFortresses = Number(maxFortressesSelect.value);
    if (!Number.isSafeInteger(maxFortresses) || maxFortresses < 0 || maxFortresses > maximum) {
        throw new RangeError(`快攻模式堡垒上限必须在 0 至 ${maximum} 之间。`);
    }
    return { modeId, rulesetConfig: { maxFortresses } };
}
function applyModeSetupConfig(modeConfig) {
    modeSelect.value = ['quick', 'single-trunk', 'frontier', 'campaign'].includes(modeConfig?.modeId) ? modeConfig.modeId : 'classic';
    syncModeSetupFields();
    if (['quick', 'frontier'].includes(modeSelect.value) && Number.isSafeInteger(modeConfig?.rulesetConfig?.maxFortresses)) {
        maxFortressesSelect.value = String(modeConfig.rulesetConfig.maxFortresses);
    }
    const costs = modeConfig?.rulesetConfig?.itemCosts || {};
    for (const itemId of ['thorn', 'forbidden-zone', 'ambush', 'seal']) {
        const input = document.getElementById('campaign-cost-' + itemId);
        if (input) input.value = Number.isSafeInteger(costs[itemId]) ? String(costs[itemId]) : '';
    }
    const durationInput = document.getElementById('campaign-zone-duration');
    if (durationInput) durationInput.value = Number.isSafeInteger(modeConfig?.rulesetConfig?.forbiddenZoneDurationRounds)
        ? String(modeConfig.rulesetConfig.forbiddenZoneDurationRounds) : '';
    const worldConfig = modeConfig?.rulesetConfig?.worldConfig || {};
    const phaseDefaults = { awakening: 4, active: 6, turmoil: 8 };
    const chanceDefaults = { awakening: 28, active: 38, turmoil: 48 };
    for (const phase of ['awakening', 'active', 'turmoil']) {
        const durationField = document.getElementById('campaign-phase-' + phase);
        const chanceField = document.getElementById('campaign-event-chance-' + phase);
        if (durationField) durationField.value = String(worldConfig.phaseDurations?.[phase] ?? phaseDefaults[phase]);
        if (chanceField) chanceField.value = String(Math.round((worldConfig.eventChance?.[phase] ?? chanceDefaults[phase] / 100) * 100));
    }
}
function readSetupConfig() {
    const mode = modeRegistry.get(modeSelect.value);
    const config = normalizeMatchConfig({ players: {
        red: { control: redControlSelect.value, difficulty: redControlSelect.value === 'ai' ? redDifficultySelect.value : null },
        blue: { control: blueControlSelect.value, difficulty: blueControlSelect.value === 'ai' ? blueDifficultySelect.value : null }
    }});
    if (!mode.aiProviderId && getAISides(config).length > 0) {
        throw new TypeError(`${mode.name}当前尚未接入 AI 对战。`);
    }
    const maxAISides = Number.isSafeInteger(mode.capabilities.maxAISides)
        ? mode.capabilities.maxAISides
        : 2;
    if (getAISides(config).length > maxAISides) {
        throw new TypeError(`${mode.name}最多支持 ${maxAISides} 方使用 AI。`);
    }
    return config;
}
function applySetupConfig(config) {
    const normalized = normalizeMatchConfig(config);
    for (const side of ['red', 'blue']) {
        const player = normalized.players[side];
        (side === 'red' ? redControlSelect : blueControlSelect).value = player.control;
        if (player.control === 'ai') (side === 'red' ? redDifficultySelect : blueDifficultySelect).value = player.difficulty;
    }
    syncPlayerSetupFields();
}
function readMapSetupConfig() {
    const areaCount = Number(areaCountInput.value);
    const minimum = modeSelect.value === 'campaign' ? 100 : modeSelect.value === 'quick' ? 24 : 20;
    const maximum = modeSelect.value === 'quick' ? 40 : 100;
    if (!Number.isInteger(areaCount) || areaCount < minimum || areaCount > maximum) {
        throw new TypeError('当前模式的区域数量必须是 ' + minimum + '–' + maximum + ' 之间的整数。');
    }
    const rawSeed = generationSeedInput.value.trim();
    if (rawSeed !== '' && !/^[0-9]+$/.test(rawSeed)) {
        throw new TypeError('地图种子必须是非负整数，只能包含数字。');
    }
    const seed = rawSeed === '' ? null : normalizeSeedFromDecimalString(rawSeed);
    return { areaCount, seed };
}
function applyMapSetupConfig(config) {
    areaCountInput.value = String(config.areaCount);
    generationSeedInput.value = config.seed == null ? '' : String(config.seed);
}
function syncClockSetupFields() {
    if (clockCustomFields) clockCustomFields.hidden =
        !clockEnabledInput?.checked || clockPresetSelect?.value !== 'custom';
}
function readClockSetupConfig() {
    if (!clockEnabledInput?.checked) return null;
    if (clockPresetSelect.value !== 'custom') {
        const preset = CLOCK_PRESETS.find(item => item.id === clockPresetSelect.value);
        if (!preset) throw new TypeError('请选择有效的棋钟预设方案。');
        return normalizeClockConfig(preset);
    }
    const minutes = Number(clockInitialMinutesInput.value);
    const seconds = Number(clockInitialSecondsInput.value);
    const incrementSeconds = Number(clockIncrementSecondsInput.value);
    if (!Number.isInteger(minutes) || !Number.isInteger(seconds) ||
        !Number.isInteger(incrementSeconds) || minutes < 0 || seconds < 0 ||
        seconds > 59 || incrementSeconds < 0 || incrementSeconds > 120) {
        throw new TypeError('自定义棋钟时间格式无效。');
    }
    return normalizeClockConfig({
        initialTimeMs: (minutes * 60 + seconds) * 1000,
        incrementMs: incrementSeconds * 1000
    });
}
function formatClockTime(milliseconds) {
    const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
    return `${String(Math.floor(totalSeconds / 60)).padStart(2, '0')}:${String(totalSeconds % 60).padStart(2, '0')}`;
}
function renderDecisionClockHUD(snapshot = decisionClock?.getSnapshot()) {
    const element = document.getElementById('frontier-decision-clock');
    if (!element) return;
    const enabled = Boolean(decisionClock && snapshot && activeModeConfig?.modeId === 'frontier' && gamePhase === 'playing');
    element.hidden = !enabled;
    if (!enabled) return;
    const remainingMs = snapshot.activeSide ? snapshot.remainingMs[snapshot.activeSide]
        : Math.min(snapshot.remainingMs.red, snapshot.remainingMs.blue);
    const seconds = Math.ceil(Math.max(0, remainingMs) / 1000);
    element.textContent = `本回合决策时间：${seconds} 秒`;
    element.dataset.urgent = String(seconds <= 1);
}
function renderClockHUD(snapshot = matchClock?.getSnapshot()) {
    if (!clockHud) return;
    const enabled = Boolean(matchClock && snapshot);
    clockHud.hidden = !enabled;
    if (!enabled) return;
    redClockValue.textContent = formatClockTime(snapshot.remainingMs.red);
    blueClockValue.textContent = formatClockTime(snapshot.remainingMs.blue);
    for (const [side, element] of [['red', redClockValue.parentElement], ['blue', blueClockValue.parentElement]]) {
        element.dataset.active = String(snapshot.activeSide === side && snapshot.status === 'active');
        element.dataset.low = String(snapshot.remainingMs[side] <= 30_000);
    }
    if (snapshot.status === 'paused') clockHudStatus.textContent = '已暂停 · 继续对局后恢复计时';
    else if (snapshot.status === 'timeout') clockHudStatus.textContent = '超时 · 对局已结束';
    else if (snapshot.status === 'finished') clockHudStatus.textContent = '对局结束';
    else if (snapshot.activeSide) clockHudStatus.textContent = `${snapshot.activeSide === 'red' ? '红方' : '蓝方'}计时中`;
    else clockHudStatus.textContent = 'AI 思考或等待回合 · 玩家计时暂停';
}
function getClockSaveData() {
    if (!matchClock) return null;
    if (!['finished', 'timeout'].includes(matchClock.status) && !matchClock.refresh()) return null;
    const config = matchLifecycle.current?.config?.clock;
    if (!config) throw new TypeError('当前对局的棋钟配置缺失');
    return createClockSaveData(config, matchClock.getSnapshot().remainingMs);
}
clockEnabledInput?.addEventListener('change', syncClockSetupFields);
clockPresetSelect?.addEventListener('change', syncClockSetupFields);
syncClockSetupFields();
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        persistLastMatch();
    } else {
        matchClock?.refresh();
        decisionClock?.refresh();
        renderClockHUD();
        renderDecisionClockHUD();
    }
});
window.addEventListener('pagehide', () => persistLastMatch());
const startGameBtn = document.getElementById('start-game-btn');
const menuScreen = document.getElementById('menu-screen');
const setupScreen = document.getElementById('setup-screen');
const gameScreen = document.getElementById('game-screen');
const fullscreenTip = document.getElementById('fullscreen-tip');
const FULLSCREEN_HINT_KEY = 'treeGrow:matchFullscreenHintDismissed';
function syncFullscreenTip() {
    if (!fullscreenTip) return;
    const viewportFillsScreen = window.screen
        && window.innerHeight >= window.screen.height - 80
        && window.innerWidth >= window.screen.width - 40;
    let dismissed = false;
    try { dismissed = localStorage.getItem(FULLSCREEN_HINT_KEY) === 'true'; } catch {}
    fullscreenTip.hidden = dismissed || Boolean(document.fullscreenElement) || Boolean(viewportFillsScreen);
}
document.getElementById('fullscreen-tip-dismiss')?.addEventListener('click', () => {
    try { localStorage.setItem(FULLSCREEN_HINT_KEY, 'true'); } catch {}
    if (fullscreenTip) fullscreenTip.hidden = true;
});
window.addEventListener('resize', syncFullscreenTip, { passive: true });
document.addEventListener('fullscreenchange', syncFullscreenTip);
syncFullscreenTip();
const resultScreen = document.getElementById('result-screen');
const replayScreen = document.getElementById('replay-screen');
const replayMenuBtn = document.getElementById('replay-menu-btn');
const replayMenuBtnTop = document.getElementById('replay-menu-btn-top');
const replayImportBtn = document.getElementById('replay-import-btn');
const replayEmptyImportBtn = document.getElementById('replay-empty-import-btn');
const replayFileInput = document.getElementById('replay-file-input');
const replayFileName = document.getElementById('replay-file-name');
const replayEmpty = document.getElementById('replay-empty');
const replayContent = document.getElementById('replay-content');
const replayTransition = new ReplayTransitionController();
const replayError = document.getElementById('replay-error');
const replayImportProgress = document.getElementById('replay-import-progress');
const replayImportProgressBar = document.getElementById('replay-import-progress-bar');
const replayImportProgressText = document.getElementById('replay-import-progress-text');
const replayImportCancelBtn = document.getElementById('replay-import-cancel-btn');
const replayWarning = document.getElementById('replay-warning');
const replayMetadataPanel = document.getElementById('replay-metadata');
const replayActionCount = document.getElementById('replay-action-count');
const replayActionList = document.getElementById('replay-action-list');
const replayPositionTitle = document.getElementById('replay-position-title');
const replayPositionMeta = document.getElementById('replay-position-meta');
const replayPlaybackStatus = document.getElementById('replay-playback-status');
const replayDetailStep = document.getElementById('replay-detail-step');
const replayActionDetail = document.getElementById('replay-action-detail');
const replayCurrentStep = document.getElementById('replay-current-step');
const replayTotalSteps = document.getElementById('replay-total-steps');
const replayProgress = document.getElementById('replay-progress');
const replayFirstBtn = document.getElementById('replay-first-btn');
const replayPrevBtn = document.getElementById('replay-prev-btn');
const replayPlayBtn = document.getElementById('replay-play-btn');
const replayNextBtn = document.getElementById('replay-next-btn');
const replayLastBtn = document.getElementById('replay-last-btn');
const replaySpeedSelect = document.getElementById('replay-speed-select');
const replayAudioMuteBtn = document.getElementById('replay-audio-mute-btn');
const replayAudioVolume = document.getElementById('replay-audio-volume');
const resultTitle = document.getElementById('result-title');
const resultSubtitle = document.getElementById('result-subtitle');
const resultMeta = document.getElementById('result-meta');
const resultOverview = document.getElementById('result-overview');
const resultStrategy = document.getElementById('result-strategy');
const resultCombat = document.getElementById('result-combat');
const resultEvents = document.getElementById('result-events');
const resultEventsEmpty = document.getElementById('result-events-empty');
const resultMenuBtn = document.getElementById('result-menu-btn');
const resultSaveBtn = document.getElementById('result-save-btn');
const resultSaveStatus = document.getElementById('result-save-status');
const resultWinnerBadge = document.getElementById('result-winner-badge');
const resultWinnerStatus = document.getElementById('result-winner-status');
const resultTopologyLabel = document.getElementById('result-topology-label');
const resultVerdictSigil = document.getElementById('result-verdict-sigil');
const resultTopologyCanvas = document.getElementById('result-topology-canvas');
const resultTopologyHighlight = document.getElementById('result-topology-highlight');
const resultTopologyCount = document.getElementById('result-topology-count');
const resultUndoRedBtn = document.getElementById('result-undo-red-btn');
const resultUndoBlueBtn = document.getElementById('result-undo-blue-btn');
const resultUndoPlayerBtn = document.getElementById('result-undo-player-btn');
const resultRematchBtn = document.getElementById('result-rematch-btn');
const newGameBtn = document.getElementById('new-game-btn');
const continueGameBtn = document.getElementById('continue-game-btn');
const loadMenuBtn = document.getElementById('load-menu-btn');
const backToMenuBtn = document.getElementById('back-to-menu-btn');
const rulesMenuBtn = document.getElementById('rules-menu-btn');
const rulesPanel = document.getElementById('rules-panel');
const closeRulesBtn = document.getElementById('close-rules-btn');
const actionFeedback = document.getElementById('action-feedback');
const combatExplanation = document.getElementById('combat-explanation');
const combatExplanationTitle = document.getElementById('combat-explanation-title');
const combatExplanationDetail = document.getElementById('combat-explanation-detail');
const combatExplanationMeta = document.getElementById('combat-explanation-meta');
const aiExplanation = document.getElementById('ai-explanation');
const aiExplanationSummary = document.getElementById('ai-explanation-summary');
const aiExplanationDetails = document.getElementById('ai-explanation-details');
const aiExplanationStats = document.getElementById('ai-explanation-stats');

presentation = new PresentationController({
 render:()=>renderGame(),
 onEvent:event=>{if(event.phase!=='start'||event.type==='transition')return;for(const element of [aiExplanation,combatExplanation,actionFeedback]){if(!element||element.hidden)continue;element.dataset.eventId=event.eventId;element.dataset.eventType=event.type;element.dataset.nodeIds=event.nodeIds.join(',');element.dataset.nodeId=String(event.nodeIds[0]??'');element.classList.remove('match-event-pulse');void element.offsetWidth;element.classList.add('match-event-pulse');}}
});
const ruleEventPresenters = new RuleEventPresenterRegistry();
ruleEventPresenters.register({ modeId: CLASSIC_MODE.id, eventType: 'combat', presenter: new ClassicCombatEventPresenter() });
const audio = new AudioController();
const prefersReducedMotion = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
function applyGlobalSetting(key, value, reason) {
    if (key === 'theme') {
        applyTheme(value, false);
        if (reason !== 'initialize') {
            if (!gameScreen.hidden) renderGame();
            redrawReplayForTheme();
        }
    }
    else if (key === 'animationStyle') { const style = normalizeAnimationStyle(value); presentation.setStyle(style); replayAnimationController?.setStyle(style); document.documentElement.dataset.animationStyle = style; }
    else if (key === 'reduceMotion') { const enabled = Boolean(value) || prefersReducedMotion(); presentation.setReducedMotion(enabled); replayAnimationController?.setEnabled(!enabled); document.documentElement.dataset.reduceMotion = String(enabled); }
    else if (key === 'soundEnabled') { audio.setMuted(!value); syncAudioControls(); }
    else if (key === 'soundVolume') { audio.setVolume(value); syncAudioControls(); }
}
const matchLifecycle = new MatchLifecycle({
    onDispose: () => {
        invalidateAIRequest();
        try { presentation.cancel(); } catch (error) { console.error('清理对局动画失败：', error); }
        if (combatTimeoutId !== null) { clearTimeout(combatTimeoutId); combatTimeoutId = null; }
        if (feedbackTimeoutId !== null) { clearTimeout(feedbackTimeoutId); feedbackTimeoutId = null; }
        if (actionFeedback) actionFeedback.hidden = true;
        try { audio.stopAll(); } catch (error) { console.error('停止对局音效失败：', error); }
        clearCombatExplanation();
        clearAIExplanation();
        aiTargetAreaId = null;
        dyingNodes = [];
        isAnimating = false;
        isAIThinking = false;
        isPaused = false;
    }
});
function startModeMatchContext(modeId, config, mapConfig, rulesetConfig = {}, clockConfig = null) {
    const mode = modeRegistry.get(modeId);
    const normalizedClockConfig = mode.id === 'frontier'
        ? normalizeClockConfig(FRONTIER_CLOCK_CONFIG)
        : mode.capabilities.clock && clockConfig != null
            ? normalizeClockConfig(clockConfig)
            : null;
    const context = matchLifecycle.start({
        modeId: mode.id,
        rulesetId: mode.rulesetId,
        config: {
            players: config.players,
            map: {
                areaCount: mapConfig.areaCount,
                seed: mapConfig.seed,
                generatorVersion: MAP_GENERATOR_VERSION
            },
            rulesVersion: mode.rulesVersion,
            ...(mode.aiProviderId ? { aiProviderId: mode.aiProviderId } : {}),
            rulesetConfig,
            clock: mode.capabilities.clock ? normalizedClockConfig : null
        }
    });

    matchClock = null;
    decisionClock = null;
    if (mode.id === 'frontier') {
        const timer = new MatchClock({ initialTimeMs: 30_000, incrementMs: 0 }, {
            turnLimitMs: FRONTIER_DECISION_TIME_MS,
            onTimeout: side => handleDecisionTimeout(side),
            onChange: snapshot => renderDecisionClockHUD(snapshot)
        });
        decisionClock = timer;
        renderDecisionClockHUD();
        context.registerCleanup(() => { timer.dispose(); if (decisionClock === timer) decisionClock = null; renderDecisionClockHUD(null); });
    }
    if (normalizedClockConfig && mode.capabilities.clock) {
        const clock = new MatchClock(normalizedClockConfig, {
            onTimeout: loser => finishMatch(loser === 'red' ? 'blue' : 'red', 'timeout'),
            onChange: snapshot => renderClockHUD(snapshot)
        });
        matchClock = clock;
        renderClockHUD();
        context.registerCleanup(() => {
            clock.dispose();
            if (matchClock === clock) matchClock = null;
            renderClockHUD(null);
        });
    }
    return context;
}
function startClassicMatchContext(config, mapConfig, clockConfig = null) {
    return startModeMatchContext('classic', config, mapConfig, {}, clockConfig);
}
const audioMuteBtn = document.getElementById('audio-mute-btn');
const audioVolume = document.getElementById('audio-volume');
function syncAudioControls() {
    for (const button of [audioMuteBtn, replayAudioMuteBtn]) {
        if (!button) continue;
        button.textContent = audio.muted ? '音效：关' : '音效：开';
        button.setAttribute('aria-pressed', String(audio.muted));
    }
    for (const control of [audioVolume, replayAudioVolume]) {
        if (control) control.value = String(audio.volume);
    }
}
const unlockAudioFromGesture = () => {
    audio.unlock().then(unlocked => {
        if (unlocked) window.dispatchEvent(new Event('treegrow:audio-unlocked'));
    });
};
document.addEventListener('pointerdown', unlockAudioFromGesture, { capture: true, passive: true });
document.addEventListener('keydown', event => {
    if (!['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) unlockAudioFromGesture();
}, { capture: true });
syncAudioControls();
settingsManager = new SettingsManager({ onChange: applyGlobalSetting });
colorSchemePreference?.addEventListener?.('change', () => {
    if (settingsManager.get('theme') === 'system') {
        applyTheme('system', false);
        renderGame();
        redrawReplayForTheme();
    }
});
const motionPreference = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
motionPreference?.addEventListener?.('change', event => {
    const enabled = settingsManager.get('reduceMotion') || event.matches;
    presentation.setReducedMotion(enabled);
    replayAnimationController?.setEnabled(!enabled);
    document.documentElement.dataset.reduceMotion = String(enabled);
});

const settingsModal=document.getElementById('global-settings-modal'),settingsDialog=settingsModal?.querySelector('.settings-dialog');
const settingsTheme=document.getElementById('setting-theme'),settingsAnimationStyle=document.getElementById('setting-animation-style'),settingsReduceMotion=document.getElementById('setting-reduce-motion'),settingsSound=document.getElementById('setting-sound'),settingsVolume=document.getElementById('setting-volume'),settingsVolumeValue=document.getElementById('setting-volume-value'),settingsStatus=document.getElementById('settings-status');
let settingsReturnFocus=null;
function syncSettingsDialog(){if(!settingsManager)return;const v=settingsManager.getAll();settingsTheme.value=v.theme;settingsAnimationStyle.value=v.animationStyle;settingsReduceMotion.checked=v.reduceMotion;settingsSound.checked=v.soundEnabled;settingsVolume.value=String(v.soundVolume);settingsVolumeValue.textContent=`${Math.round(v.soundVolume*100)}%`;}
function setSettingsStatus(message,isError=false){settingsStatus.textContent=message;settingsStatus.dataset.error=String(isError);}
let settingsReturnScreen = 'menu';
function openSettings() {
    if (!settingsModal || !settingsDialog) return;
    settingsReturnFocus = document.activeElement;
    settingsReturnScreen = appState.screen;
    syncSettingsDialog();
    setSettingsStatus('');
    showAppScreen('settings');
    settingsDialog.focus();
}
function closeSettings() {
    if (!settingsModal || settingsModal.hidden) return;
    navigateBack(settingsReturnScreen);
}
document.querySelectorAll('[data-open-settings]').forEach(b=>b.addEventListener('click',openSettings));document.querySelectorAll('[data-close-settings]').forEach(e=>e.addEventListener('click',closeSettings));document.getElementById('settings-close-btn')?.addEventListener('click',closeSettings);document.getElementById('settings-page-back-btn')?.addEventListener('click',closeSettings);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&settingsModal&&!settingsModal.hidden)closeSettings();});
settingsTheme?.addEventListener('change',()=>settingsManager.set('theme',settingsTheme.value));settingsAnimationStyle?.addEventListener('change',()=>settingsManager.set('animationStyle',settingsAnimationStyle.value));settingsReduceMotion?.addEventListener('change',()=>settingsManager.set('reduceMotion',settingsReduceMotion.checked));
settingsSound?.addEventListener('change',()=>{settingsManager.set('soundEnabled',settingsSound.checked);if(settingsSound.checked)audio.unlock().then(()=>audio.play('resume'));else audio.stopAll();});
settingsVolume?.addEventListener('input',()=>{settingsManager.set('soundVolume',Number(settingsVolume.value));settingsVolumeValue.textContent=`${Math.round(Number(settingsVolume.value)*100)}%`;});
document.getElementById('settings-export-btn')?.addEventListener('click',()=>{const blob=new Blob([settingsManager.export()],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='tree-grow-settings.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);setSettingsStatus('设置文件已导出。');});
const settingsImportFile=document.getElementById('settings-import-file');document.getElementById('settings-import-btn')?.addEventListener('click',()=>settingsImportFile?.click());
settingsImportFile?.addEventListener('change',async()=>{const file=settingsImportFile.files?.[0];if(!file)return;try{settingsManager.import(await file.text());syncSettingsDialog();setSettingsStatus('设置已导入并立即生效。');}catch(error){setSettingsStatus(error.message||'设置导入失败。',true);}finally{settingsImportFile.value='';}});
document.getElementById('settings-reset-btn')?.addEventListener('click',()=>{if(!confirm('恢复默认设置？这将覆盖当前的主题、动效风格和音效偏好。'))return;settingsManager.reset();syncSettingsDialog();setSettingsStatus('已恢复默认设置。');});
settingsManager.subscribe(()=>{if(settingsModal&&!settingsModal.hidden)syncSettingsDialog();});syncSettingsDialog();

function showFeedback(message, type = 'info', duration = 1900) {
    if (!actionFeedback) return;
    actionFeedback.textContent = message;
    actionFeedback.dataset.type = type;
    actionFeedback.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
    actionFeedback.hidden = false;
    if (feedbackTimeoutId !== null) window.clearTimeout(feedbackTimeoutId);
    const sessionId = matchLifecycle.current?.sessionId ?? null;
    feedbackTimeoutId = window.setTimeout(() => {
        if ((matchLifecycle.current?.sessionId ?? null) !== sessionId) return;
        actionFeedback.hidden = true;
        feedbackTimeoutId = null;
    }, duration);
}
function showCombatExplanation(event, facts = null) {
    if (!combatExplanation) return;
    latestCombatEvent = facts;
    combatExplanationTitle.textContent = event.title;
    combatExplanationDetail.textContent = event.description;
    combatExplanationMeta.textContent = event.meta;
    combatExplanation.hidden = false;
}
function clearCombatExplanation() { latestCombatEvent = null; if (combatExplanation) combatExplanation.hidden = true; }
function showAIExplanation(explanation) {
    if (!aiExplanation || !explanation) return;
    aiExplanationSummary.textContent = explanation.summary || '';
    aiExplanationDetails.replaceChildren();
    for (const detail of (Array.isArray(explanation.details) ? explanation.details : [])) {
        const item = document.createElement('li');
        item.textContent = String(detail);
        aiExplanationDetails.appendChild(item);
    }
    const stats = explanation.search;
    aiExplanationStats.textContent = stats
        ? `搜索完成：深度 ${stats.completedDepth} · ${stats.nodes} 个节点 · ${Number(stats.elapsedMs).toFixed(1)} ms · 置换命中 ${stats.transpositionHits}`
        : '行动由当前难度的候选评估与战术规则选出。';
    aiExplanation.hidden = false;
}
function clearAIExplanation() {
    if (aiExplanation) aiExplanation.hidden = true;
    if (aiExplanationDetails) aiExplanationDetails.replaceChildren();
}
function formatAIProgress(progress) {
    if (!progress) return '正在启动计算…';
    if (progress.phase === 'generating') return '正在生成合法候选行动…';
    if (progress.phase === 'evaluating') return `候选评估 ${progress.completedCandidates}/${progress.totalCandidates}`;
    if (progress.phase === 'tactics') return '正在检查战术威胁与防守回应…';
    if (progress.phase === 'search') {
        return `搜索深度 ${progress.completedDepth}/${progress.maxDepth} · ${progress.nodes} 节点 · ${Number(progress.elapsedMs).toFixed(0)} ms`;
    }
    if (progress.phase === 'complete') return '计算完成，准备执行行动…';
    return '正在分析当前局面…';
}
function captureHistorySnapshot() {
    return MatchHistory.capture({ gameState: game.toJSON(), matchTracker: matchTracker?.toJSON() || null, lastMatchResult });
}

function recordCompletedGrowth(owner, action, beforeSnapshot) {
    if (!matchHistory || !undoManager || !beforeSnapshot) return;
    matchHistory.recordAction({ side: owner, action, beforeSnapshot, afterSnapshot: captureHistorySnapshot() });
    undoManager.onActionCompleted(owner);
    updateUndoControls();
    persistLastMatch();
}

function undoMatchAction(side) {
    // Timed undo would require restoring both clocks from the same action
    // snapshot; until clock history is part of the save/history contract,
    // disallow it rather than allowing free time or turn desynchronization.
    if (matchClock) return false;
    if (!undoManager?.canUndo(side, { history: matchHistory, gamePhase, isAnimating, isAIThinking, isPaused })) return false;
    const result = matchHistory.undoLatestAction(side);
    if (!result) return false;
    undoManager.consumeUndo(side);
    invalidateAIRequest();
    presentation.cancel();
    if (combatTimeoutId !== null) { clearTimeout(combatTimeoutId); combatTimeoutId = null; }
    isAnimating = false; isPaused = false; dyingNodes = []; selectedNodeId = null; quickActionMode = null;
    hoverAreaId = null; hoverNodeId = null; syncNodeHoverPanels(null); aiTargetAreaId = null; legalAreaIds = new Set();
    clearCombatExplanation(); clearAIExplanation();
    game = ruleset.restoreState(result.snapshot.gameState);
    matchTracker = result.snapshot.matchTracker ? MatchTracker.fromJSON(result.snapshot.matchTracker) : null;
    lastMatchResult = result.snapshot.lastMatchResult || null;
    if (matchLifecycle.current?.isCompleted) {
        const completedContext = matchLifecycle.current;
        matchLifecycle.start({
            modeId: completedContext.modeId,
            rulesetId: completedContext.rulesetId,
            config: completedContext.config
        });
    }
    lastResultTopologySnapshot = null;
    lastResultQuickSnapshot = null;
    if (game.isGameOver || appState.screen === 'result') showAppScreen('game');
    updateUI(); renderGame();
    if (isAIMode && gamePhase === 'playing' && !game.isGameOver &&
        isAIPlayer(game.currentTurn)) triggerAITurn();
    return true;
}

function finishMatch(winner, reason, { deferHistorySnapshot = false } = {}) {
    pendingDecisionTimeoutSide = null;
    let frontierScoreSnapshot = null;
    if (activeModeConfig?.modeId === 'frontier' && reason === 'timeout') {
        frontierScoreSnapshot = ruleset.getScoreSnapshot(game);
        winner = frontierScoreSnapshot.scores.red > frontierScoreSnapshot.scores.blue
            ? 'red'
            : frontierScoreSnapshot.scores.blue > frontierScoreSnapshot.scores.red
                ? 'blue'
                : null;
    }
    if (!ruleset.markGameOver(game)) return;
    lastResultTopologySnapshot = captureResultTopology(game);
    lastResultQuickSnapshot = activeModeConfig?.modeId === 'quick' ? ruleset.getQuickSnapshot(game) : null;
    matchClock?.finish();
    decisionClock?.finish();
    const context = matchLifecycle.current;
    if (context?.isActive) matchLifecycle.complete(context.sessionId);
    const baseResult = matchTracker?.finish(winner, reason, game) || null;
    lastMatchResult = baseResult
        ? Object.freeze({
            ...baseResult,
            modeId: activeModeConfig?.modeId || 'classic',
            ...(frontierScoreSnapshot ? { frontierScores: frontierScoreSnapshot } : {}),
            ...(lastResultQuickSnapshot ? { quickSummary: createQuickStatisticsSummary(lastResultQuickSnapshot) } : {})
        })
        : null;
    // A growth victory is finalized before its action is appended to history.
    // In that case, recordCompletedGrowth will capture the terminal snapshot
    // after this function returns; updating the previous record here would
    // overwrite its after-state with a state that already includes the pending action.
    if (!deferHistorySnapshot) matchHistory?.updateCurrentSnapshot(captureHistorySnapshot());
    updateUndoControls();
    try { localStorage.removeItem(LAST_MATCH_KEY); } catch (error) { console.warn('清理已结束对局恢复记录失败：', error); }
    if (lastMatchResult) { renderMatchResult(lastMatchResult); showAppScreen('result'); audio.play('victory'); }
}
function formatMatchDuration(milliseconds) {
    const seconds = Math.max(0, Math.floor(milliseconds / 1000));
    const hours = Math.floor(seconds / 3600), minutes = Math.floor((seconds % 3600) / 60), remainder = seconds % 60;
    return hours ? hours + '小时 ' + minutes + '分' : minutes ? minutes + '分 ' + remainder + '秒' : remainder + '秒';
}
function resultSideLabel(side, result) {
    if (side === null) return '平局';
    const faction = side === 'red' ? '红方' : '蓝方';
    return activeMatchConfig ? `${faction} · ${isAIPlayer(side) ? 'AI' : '玩家'}` : faction;
}
function appendResultText(parent, tag, className, value) { const el = document.createElement(tag); if (className) el.className = className; el.textContent = String(value); parent.appendChild(el); return el; }
function resultEventNodeIds(event) {
    return [...new Set([event.nodeId, event.attackerNodeId, event.defenderNodeId]
        .filter(Number.isSafeInteger))];
}
function highlightResultTopology(nodeIds = []) {
    drawResultTopologyHighlights(resultTopologyHighlight, lastResultTopologySnapshot, nodeIds);
}
function renderResultComparison(container, result, rows) {
    container.replaceChildren();
    const head = document.createElement('div');
    head.className = 'result-compare-head';
    appendResultText(head, 'span', '', '统计指标');
    appendResultText(head, 'span', '', resultSideLabel('red', result));
    appendResultText(head, 'span', '', resultSideLabel('blue', result));
    container.appendChild(head);
    for (const [label, getter] of rows) {
        const row = document.createElement('div');
        row.className = 'result-compare-row';
        row.tabIndex = 0;
        row.setAttribute('role', 'group');
        row.setAttribute('aria-label', label);
        const redRaw = getter(result.players.red, 'red', result);
        const blueRaw = getter(result.players.blue, 'blue', result);
        appendResultText(row, 'span', '', label);
        const redCell = appendResultText(row, 'strong', '', redRaw);
        const blueCell = appendResultText(row, 'strong', '', blueRaw);
        redCell.dataset.side = 'red';
        blueCell.dataset.side = 'blue';
        const highlightSide = side => highlightResultTopology(
            lastResultTopologySnapshot?.nodes?.filter(node => node.owner === side).map(node => node.id) || []
        );
        for (const [cell, side] of [[redCell, 'red'], [blueCell, 'blue']]) {
            cell.addEventListener('mouseenter', () => highlightSide(side));
            cell.addEventListener('mouseleave', () => highlightResultTopology([]));
            cell.addEventListener('focus', () => highlightSide(side));
            cell.addEventListener('blur', () => highlightResultTopology([]));
        }
        const metric = rows.find(item => item[0] === label);
        const polarity = metric?.[2] || 'higher';
        const unit = metric?.[3] ?? 1;
        const comparison = createComparisonBarData(redRaw, blueRaw, { polarity, unit });
        const meter = document.createElement('div');
        meter.className = 'result-compare-meter' + (comparison.state === 'neutral' ? ' is-neutral' : '');
        meter.setAttribute('role', 'img');
        meter.tabIndex = 0;
        const redBar = document.createElement('span');
        redBar.className = 'meter-red';
        const blueBar = document.createElement('span');
        blueBar.className = 'meter-blue';
        const splitMarker = document.createElement('span');
        splitMarker.className = 'split-marker';
        const redEndpoint = document.createElement('span');
        redEndpoint.className = 'meter-endpoint meter-endpoint-red';
        const blueEndpoint = document.createElement('span');
        blueEndpoint.className = 'meter-endpoint meter-endpoint-blue';
        // CSS owns the 50% animation start state; inline widths would override
        // the data-driven widths in the .is-animated state.
        meter.style.setProperty('--red-share', comparison.redShare * 100 + '%');
        meter.style.setProperty('--blue-share', comparison.blueShare * 100 + '%');
        meter.style.setProperty('--split-position', '50%');
        meter.setAttribute('aria-label', comparison.ariaLabel(label));
        meter.title = comparison.tooltip(label);
        meter.dataset.tooltip = comparison.tooltip(label);
        meter.addEventListener('click', () => {
            meter.dataset.tooltipVisible = meter.dataset.tooltipVisible === 'true' ? 'false' : 'true';
        });
        meter.addEventListener('keydown', event => {
            if (event.key === 'Escape') meter.dataset.tooltipVisible = 'false';
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                meter.dataset.tooltipVisible = meter.dataset.tooltipVisible === 'true' ? 'false' : 'true';
            }
        });
        meter.addEventListener('blur', () => { meter.dataset.tooltipVisible = 'false'; });
        if (comparison.state === 'neutral') meter.classList.add('is-empty');
        if (comparison.redShare === 0) meter.classList.add('is-zero-red');
        if (comparison.blueShare === 0) meter.classList.add('is-zero-blue');
        meter.append(redEndpoint, redBar, blueBar, blueEndpoint, splitMarker);
        row.appendChild(meter);
        const animateComparison = () => {
            meter.style.setProperty('--split-position', comparison.redShare * 100 + '%');
            meter.classList.add('is-animated');
        };
        if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
            requestAnimationFrame(animateComparison);
        } else {
            meter.style.setProperty('--split-position', comparison.redShare * 100 + '%');
            meter.classList.add('is-animated');
        }
        const activate = () => {
            row.classList.add('is-linked');
            highlightResultTopology(lastResultTopologySnapshot?.nodes?.map(node => node.id) || []);
        };
        const deactivate = () => {
            row.classList.remove('is-linked');
            highlightResultTopology([]);
        };
        row.addEventListener('mouseenter', activate);
        row.addEventListener('mouseleave', deactivate);
        row.addEventListener('focus', activate);
        row.addEventListener('blur', deactivate);
        container.appendChild(row);
    }
}
function describeMatchEvent(event, result) {
    const side = resultSideLabel(event.side, result);
    switch (event.type) {
        case 'GROWTH': return { title: side + (event.isAttack ? ' 发起区域攻击' : ' 完成生长'), detail: '进入区域 #' + event.areaId };
        case 'COMBAT': return { title: side + ' 触发战斗 · ' + event.destroyedNodes + ' 个节点被摧毁', detail: event.outcome === 'branch-cut' ? '切断目标枝条' : event.outcome === 'branch-destroyed' ? '摧毁分叉节点及其后代' : event.outcome === 'tree-destroyed' ? '摧毁整棵防守树' : '完成战斗结算' };
        case 'FREEZE': return { title: side + ' 的节点被冻结', detail: '节点 #' + event.nodeId + ' · 由' + resultSideLabel(event.causedBy, result) + '的攻击造成' };
        case 'ROOT_DESTROYED': return { title: side + ' 根节点被摧毁', detail: '本次损失 ' + event.count + ' 个，剩余 ' + event.remaining + ' 个' };
        case 'VICTORY': return event.side === null
            ? { title: '双方平局', detail: event.reason === 'sudden_death_draw' ? '突袭决胜结束，双方拓扑指标完全相同' : '棋钟耗尽，双方当前区域分数相同' }
            : { title: side + ' 获胜', detail: event.reason === 'enemy_base_reached' ? '成功突入敌方基地'
                : event.reason === 'timeout' ? '对方棋钟耗尽'
                    : event.reason === 'beacon-score' ? '率先达到信标胜利分数'
                        : event.reason === 'sudden_death_tiebreak' ? '突袭决胜结束，拓扑指标领先'
                            : '摧毁对方全部根节点' };
        default: return null;
    }
}
function renderMatchResult(matchResult) {
    const presentationData = createResultPresentationData({
        matchResult,
        matchConfig: activeMatchConfig,
        mapMetadata: { areaCount: mapAreaCount, seed: generationSeed },
        finalTopology: lastResultTopologySnapshot,
        quickState: lastResultQuickSnapshot
    });
    const result = presentationData.result;
    const winnerLabel = resultSideLabel(result.winner, result);
    const aiSides = activeMatchConfig ? getAISides(activeMatchConfig) : [];
    const humanSides = ['red', 'blue'].filter(side => !aiSides.includes(side));
    const playerWon = result.winner !== null && humanSides.includes(result.winner);
    resultTitle.textContent = result.winner === null ? '平局'
        : aiSides.length === 1 ? (playerWon ? '胜利' : '失败')
            : winnerLabel + '获胜';
    resultSubtitle.textContent = result.modeId === 'frontier' && result.winReason === 'timeout'
        ? '胜利条件：棋钟耗尽，比较双方当前区域分数'
        : result.winReason === 'enemy_base_reached' ? '胜利条件：成功突入敌方基地'
            : result.winReason === 'timeout' ? '胜利条件：对方棋钟耗尽'
                : result.winReason === 'all_roots_destroyed' ? '胜利条件：摧毁对方全部根节点'
                    : result.winReason === 'beacon-score' ? '胜利条件：率先获得 3 个信标分数'
                        : result.winReason === 'sudden_death_tiebreak' ? '胜利条件：突袭决胜结束，按信标分数、存活根节点、占领区域和存活节点依次比较'
                            : result.winReason === 'sudden_death_draw' ? '胜利条件：突袭决胜结束，双方拓扑指标完全相同'
                                : '对局已结束';
    const resultOutcome = result.winner === null ? 'draw' : aiSides.length === 1 && !playerWon ? 'loss' : 'win';
    resultScreen.dataset.resultOutcome = resultOutcome;
    resultWinnerBadge.dataset.side = result.winner === null ? 'draw' : result.winner;
    resultWinnerBadge.replaceChildren();
    const winnerSymbol = document.createElement('i');
    winnerSymbol.className = 'result-faction-symbol';
    winnerSymbol.setAttribute('aria-hidden', 'true');
    const winnerText = document.createElement('span');
    winnerText.textContent = result.winner === null ? '双方 · 未分胜负' : winnerLabel;
    resultWinnerBadge.append(winnerSymbol, winnerText);
    resultWinnerStatus.textContent = resultOutcome === 'draw' ? '平局' : resultOutcome === 'loss' ? '落败' : '获胜';
    setResultSaveStatus('', 'info');
    resultMeta.replaceChildren();
    const modeLabel = result.mode === 'ai-vs-ai' ? 'AI 对战' : result.mode === 'pve' ? '人机对战' : '双人对战';
    const aiSummary = ['red', 'blue'].filter(isAIPlayer).map(side =>
        `${side === 'red' ? '红方' : '蓝方'} AI · ${getDifficultyLabel(getSideDifficulty(side))}`);
    const gameModeLabel = result.modeId === 'frontier' ? '边境争夺' : result.modeId === 'quick' ? '快攻模式' : result.modeId === 'single-trunk' ? '单干线模式' : result.modeId === 'campaign' ? '战役模式' : '经典模式';
    const opponentLabel = aiSummary.length ? aiSummary.join(' / ') : result.mode === 'pvp' ? '双方玩家' : '对手信息不可用';
    const meta = [
        ['MATCH', modeLabel],
        ['RULESET', gameModeLabel],
        ['OPPONENT', opponentLabel],
        ['AREAS', presentationData.map.areaCount === null ? null : String(presentationData.map.areaCount)],
        ['SEED', presentationData.map.seed === null ? null : String(presentationData.map.seed)],
        ['TURN', Number.isFinite(result.totalTurns) ? String(result.totalTurns) : null]
    ];
    if (result.historyIncomplete) meta.push(['HISTORY', '部分历史数据不可用']);
    meta.forEach(([label, value]) => {
        if (value === null || value === undefined || value === '') return;
        const item = document.createElement('span');
        item.className = 'result-meta-item';
        item.dataset.field = label.toLowerCase();
        appendResultText(item, 'small', '', label);
        appendResultText(item, 'strong', '', value);
        resultMeta.appendChild(item);
    });

    const overview = [
        ['对局时长', formatMatchDuration(result.durationMs), null],
        ['总回合数', result.totalTurns + ' TURN', null],
        ['红方最终存活', result.players.red.survivingNodes + ' 节点 · ' + result.players.red.survivingRoots + ' 根', 'red'],
        ['蓝方最终存活', result.players.blue.survivingNodes + ' 节点 · ' + result.players.blue.survivingRoots + ' 根', 'blue']
    ];
    if (result.frontierScores?.scores) overview.push(
        ['红方最终区域分数', result.frontierScores.scores.red, 'red'],
        ['蓝方最终区域分数', result.frontierScores.scores.blue, 'blue']
    );    if (presentationData.quickStatistics) {
        const quick = presentationData.quickStatistics;
        overview.push(
            ['红方剩余预算', quick.sides.red.budget + ' / ' + quick.sides.red.budgetMaximum, 'red'],
            ['蓝方剩余预算', quick.sides.blue.budget + ' / ' + quick.sides.blue.budgetMaximum, 'blue'],
            ['红方信标得分', quick.sides.red.beaconScore, 'red'],
            ['蓝方信标得分', quick.sides.blue.beaconScore, 'blue'],
            ['双方累计预算消耗', quick.sides.red.grossSpent + quick.sides.blue.grossSpent, null],
            ['红方预算净消耗', quick.sides.red.netSpent, 'red'],
            ['蓝方预算净消耗', quick.sides.blue.netSpent, 'blue'],
            ['红方剪枝 / 回收', quick.sides.red.prunes + ' 次 / ' + quick.sides.red.recovered, 'red'],
            ['蓝方剪枝 / 回收', quick.sides.blue.prunes + ' 次 / ' + quick.sides.blue.recovered, 'blue'],
            ['借贷总额 / 未偿债务', (quick.sides.red.borrowedTotal + quick.sides.blue.borrowedTotal) + ' / ' + (quick.sides.red.debt + quick.sides.blue.debt), null],
            ['拓扑切断次数', quick.sides.red.cuts + quick.sides.blue.cuts, null],
            ['稳定夺取 / 中继加速', (quick.sides.red.stabilized + quick.sides.blue.stabilized) + ' / ' + (quick.sides.red.relayCaptures + quick.sides.blue.relayCaptures), null],
            ['接入被中断次数', quick.sides.red.linksBroken + quick.sides.blue.linksBroken, null],
            ['信标过期次数', quick.beaconsExpired, null],
            ['规则版本', quick.rulesetVersion, null],
            ['终局阶段', quick.phase === 'sudden_death' ? '突袭决胜' : quick.phase === 'settled' ? '已结算' : '常规阶段', null]
        );
    }
    resultOverview.replaceChildren();
    for (const [label, value, side] of overview) {
        const card = document.createElement('div');
        card.className = 'result-overview-card';
        if (side) card.dataset.side = side;
        if (side && label.includes('最终存活') && result.players[side].survivingNodes === 0) card.dataset.empty = 'true';
        appendResultText(card, 'small', '', label);
        appendResultText(card, 'strong', '', value);
        resultOverview.appendChild(card);
    }
    renderResultComparison(resultStrategy, result, [
        ['历史最大存活节点数', p => p.maxTreeSize, 'higher'],
        ['根节点存活数', p => p.survivingRoots, 'higher'],
        ['最大分支数', p => p.maxBranching, 'higher'],
        ['最大生长深度', p => p.maxDepth, 'higher'],
        ['历史覆盖区域数', p => p.uniqueAreas.length, 'higher']
    ]);
    renderResultComparison(resultCombat, result, [
        ['攻击次数', p => p.attackCount, 'neutral'],
        ['造成摧毁的攻击次数', p => p.successfulAttackCount, 'higher'],
        ['摧毁节点总数', p => p.destroyedNodes, 'higher'],
        ['单次最大摧毁规模', (p, side, r) => r.maxDestructionPerAttack[side], 'higher'],
        ['冻结次数', p => p.freezeCount, 'neutral']
    ]);

    const topologyDrawn = drawResultTopology(resultTopologyCanvas, presentationData.topology);
    drawResultTopologyHighlights(resultTopologyHighlight, presentationData.topology, []);
    const topologyNodes = presentationData.topology?.nodes ?? [];
    const topologyRoots = topologyNodes.filter(node => node.isRoot).length;
    resultTopologyCanvas.hidden = !topologyDrawn;
    resultTopologyHighlight.hidden = !topologyDrawn;
    resultVerdictSigil.hidden = topologyDrawn;
    if (topologyDrawn) {
        resultTopologyLabel.textContent = 'FINAL TOPOLOGY';
        resultTopologyCount.textContent = `${topologyNodes.length} NODES · ${topologyRoots} ROOTS`;
        resultTopologyCount.dataset.state = 'available';
        resultVerdictSigil.replaceChildren();
    } else {
        const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        renderVerdictSigil(resultVerdictSigil, result, { reducedMotion });
        resultTopologyLabel.textContent = 'VERDICT SIGIL';
        const redStats = result.players.red;
        const blueStats = result.players.blue;
        const redRoots = Number.isSafeInteger(redStats?.survivingRoots) ? redStats.survivingRoots : '—';
        const blueRoots = Number.isSafeInteger(blueStats?.survivingRoots) ? blueStats.survivingRoots : '—';
        const redNodes = Number.isSafeInteger(redStats?.survivingNodes) ? redStats.survivingNodes : '—';
        const blueNodes = Number.isSafeInteger(blueStats?.survivingNodes) ? blueStats.survivingNodes : '—';
        const turns = Number.isSafeInteger(result.totalTurns) ? result.totalTurns : '—';
        resultTopologyCount.replaceChildren();
        const appendSigilLabel = (side, text) => {
            const line = document.createElement('span');
            line.className = 'result-sigil-line';
            line.dataset.side = side;
            const symbol = document.createElement('i');
            symbol.className = 'result-sigil-symbol';
            symbol.setAttribute('aria-hidden', 'true');
            const label = document.createElement('span');
            label.textContent = text;
            line.append(symbol, label);
            resultTopologyCount.appendChild(line);
        };
        appendSigilLabel('red', `RED ROOT ${redRoots} · NODE ${redNodes}`);
        appendSigilLabel('blue', `BLUE ROOT ${blueRoots} · NODE ${blueNodes} · TURN ${turns}`);
        resultTopologyCount.setAttribute('aria-label',
            `红方根节点 ${redRoots}，节点 ${redNodes}；蓝方根节点 ${blueRoots}，节点 ${blueNodes}；回合 ${turns}`);
        resultTopologyCount.title = '根数、节点数与回合数来自真实结算数据；枝条、领地与前线为程序化示意';
        resultTopologyCount.dataset.state = 'sigil';
    }

    resultEvents.replaceChildren();
    const important = result.events.filter(event => event.type !== 'GROWTH' || event.isAttack).slice(-5).reverse();
    let renderedEventCount = 0;
    important.forEach((event, index) => {
        const description = describeMatchEvent(event, result);
        if (!description) return;
        renderedEventCount++;
        const item = document.createElement('li');
        item.className = 'result-event';
        item.tabIndex = 0;
        item.setAttribute('role', 'button');
        item.setAttribute('aria-pressed', 'false');
        item.dataset.side = ['red', 'blue'].includes(event.side) ? event.side : 'draw';
        const nodeIds = resultEventNodeIds(event);
        item.dataset.nodeIds = nodeIds.join(',');
        const indexLabel = document.createElement('span');
        indexLabel.className = 'result-event-index';
        appendResultText(indexLabel, 'span', '', String(index + 1).padStart(2, '0'));
        const content = document.createElement('div');
        appendResultText(content, 'strong', '', description.title);
        appendResultText(content, 'small', '', '第 ' + event.turn + ' 回合 · ' + description.detail);
        item.append(indexLabel, content);
        const relatedCombatRows = [...resultCombat.querySelectorAll('.result-compare-row')].filter(row => {
            const label = row.querySelector('span')?.textContent || '';
            return event.type === 'COMBAT' ? label.includes('摧毁') :
                event.type === 'ROOT_DESTROYED' ? label.includes('根节点') : false;
        });
        const activate = () => {
            item.classList.add('is-active');
            relatedCombatRows.forEach(row => row.classList.add('is-linked'));
            highlightResultTopology(nodeIds);
        };
        const deactivate = () => {
            if (item.getAttribute('aria-pressed') !== 'true') {
                item.classList.remove('is-active');
                relatedCombatRows.forEach(row => row.classList.remove('is-linked'));
                highlightResultTopology([]);
            }
        };
        const togglePinned = () => {
            const next = item.getAttribute('aria-pressed') !== 'true';
            resultEvents.querySelectorAll('.result-event').forEach(other => {
                other.setAttribute('aria-pressed', 'false');
                other.classList.remove('is-active');
            });
            resultCombat.querySelectorAll('.result-compare-row').forEach(row => row.classList.remove('is-linked'));
            item.setAttribute('aria-pressed', String(next));
            if (next) activate();
            else highlightResultTopology([]);
        };
        item.addEventListener('mouseenter', activate);
        item.addEventListener('mouseleave', deactivate);
        item.addEventListener('focus', activate);
        item.addEventListener('blur', deactivate);
        item.addEventListener('click', togglePinned);
        item.addEventListener('keydown', eventKey => {
            if (eventKey.key === 'Enter' || eventKey.key === ' ') {
                eventKey.preventDefault();
                togglePinned();
            } else if (eventKey.key === 'Escape') {
                item.setAttribute('aria-pressed', 'false');
                item.classList.remove('is-active');
                relatedCombatRows.forEach(row => row.classList.remove('is-linked'));
                highlightResultTopology([]);
            }
        });
        resultEvents.appendChild(item);
    });
    resultEventsEmpty.hidden = renderedEventCount > 0;
}

function flashTurnIndicator() {
    if (!turnIndicator) return;
    turnIndicator.classList.remove('turn-flash');
    void turnIndicator.offsetWidth;
    turnIndicator.classList.add('turn-flash');
}
// --- AI Worker 初始化 ---
function failAITurn(message) {
    console.error('AI 对战不可继续:', message);
    invalidateAIRequest();
    ruleset.markGameOver(game);
    updateUI();
    renderGame();
    alert('AI 行动发生错误，已停止本局游戏。请检查 Worker 环境或重新配置双方控制方式。');
}

function handleAIWorkerError(error) {
    const context = matchLifecycle.current;
    if (!aiRequestSessionId || !context?.isActive || context.sessionId !== aiRequestSessionId) return;
    failAITurn(error?.message || 'Worker 加载或运行失败');
}

// 接收 AI 动作并复核后接入主战场逻辑
function handleAIWorkerMessage(message) {
    const context = matchLifecycle.current;
    if (!aiRequestIdentity) return;
    if (!message || !matchesAIRequestIdentity(message, aiRequestIdentity) ||
        message.requestId !== aiRequestId ||
        message.sessionId !== aiRequestSessionId ||
        !context?.isActive || context.sessionId !== message.sessionId ||
        context.modeId !== message.modeId ||
        context.rulesetId !== message.rulesetId ||
        context.config.aiProviderId !== message.aiProviderId) {
        console.warn('【AI 响应拒绝】当前 Worker 返回了不匹配的请求身份:', message?.requestId);
        failAITurn('AI Worker 响应身份与当前请求不匹配');
        return;
    }
    if (message.type === 'progress') {
        if (isAIThinking) {
            aiProgress = message.progress || null;
            updateUI();
        }
        return;
    }
    if (message.type && message.type !== 'decision') {
        console.warn('忽略未知 AI Worker 消息类型:', message.type);
        return;
    }

    // A terminal response consumes this request. Duplicate decisions must
    // not be able to apply the same action twice within one match session.
    aiRequestSessionId = null;
    aiRequestIdentity = null;
    if (message.error) {
        console.error('❌ 收到 AI 内部报错:', message.error);
        failAITurn(message.error);
        return;
    }

    console.log('【AI 追踪 4】主线程收到了 Worker 的返回值:', message);
    const { parentNodeId, targetAreaId } = message;
    const moveType = message.moveType || 'growth';
    isAIThinking = false;
    aiProgress = null;
    updateUI();

    if (moveType === 'prune' || moveType === 'cut-edge') {
        if (activeModeConfig?.modeId !== 'quick') {
            failAITurn('非 Quick 模式收到 Quick 专属行动');
            return;
        }
        showAIExplanation(message.explanation);
        const payload = moveType === 'prune'
            ? { nodeId: message.nodeId }
            : { parentId: message.parentId, childId: message.childId };
        const validPayload = moveType === 'prune'
            ? Number.isSafeInteger(payload.nodeId) && payload.nodeId > 0
            : Number.isSafeInteger(payload.parentId) && payload.parentId > 0 &&
                Number.isSafeInteger(payload.childId) && payload.childId > 0;
        if (!validPayload || !performQuickNonGrowthAction(moveType, payload, { allowAI: true })) {
            failAITurn('AI 返回的 Quick 扩展行动无效或未通过规则验证');
        }
        return;
    }
    if (moveType !== 'growth') {
        failAITurn('AI 返回了未知的行动类型');
        return;
    }

    // Null/Null is the only valid representation of "no legal move".
    if (parentNodeId === null && targetAreaId === null) {
        showAIExplanation(message.explanation);
        console.log('【AI 判定】当前无合法落子点，自动跳过回合。');
        performSkipTurn();
        return;
    }
    if (!Number.isSafeInteger(parentNodeId) || parentNodeId < 1 ||
        !Number.isSafeInteger(targetAreaId) || targetAreaId < 1) {
        failAITurn('AI 返回了格式无效的落子结果');
        return;
    }

    const beforeActionSnapshot = captureHistorySnapshot();
    const growthResult = ruleset.executeGrowthAction({
        gameState: game,
        mapAreas,
        parentNodeId,
        targetAreaId,
        owner: game.currentTurn,
        ownBaseId: game.currentTurn === 'red' ? redBaseId : blueBaseId,
        enemyBaseId: game.currentTurn === 'red' ? blueBaseId : redBaseId
    });
    if (!growthResult.ok) {
        failAITurn(`AI 行动未通过统一规则验证：${growthResult.reason}`);
        return;
    }
    const newNode = growthResult.node;

    console.log(`【AI执行】父节点 ${parentNodeId} -> 新节点 ${newNode.id} (区域 ${targetAreaId})`);
    showAIExplanation(message.explanation);
    aiTargetAreaId = targetAreaId;
    selectedNodeId = null;
    renderGame();
    processSuccessfulGrowth(newNode, game.currentTurn, beforeActionSnapshot, growthResult.action);
}

aiWorkerClient = new AIWorkerClient({
    workerFactory: typeof Worker === 'function'
        ? () => new Worker(new URL('./ai/AIWorker.js', import.meta.url), { type: 'module' })
        : null,
    onMessage: handleAIWorkerMessage,
    onError: handleAIWorkerError
});

if (!aiWorkerClient.available) {
    console.warn('浏览器不支持 Web Worker，AI 模式无法运行。');
    redControlSelect.querySelector('option[value="ai"]').disabled = true;
    blueControlSelect.querySelector('option[value="ai"]').disabled = true;
}

// --- 【核心提取】通用成长后处理函数（人类和 AI 共用） ---
function processSuccessfulGrowth(newNode, owner, beforeActionSnapshot, action) {
    if (decisionClock && !decisionClock.completeAction(owner)) return;
    if (matchClock && !matchClock.completeAction(owner)) return;
    const context = matchLifecycle.current;
    if (!context?.isActive) return;
    const sessionId = context.sessionId;
    const isCurrentSession = () => matchLifecycle.isCurrent(sessionId) &&
        matchLifecycle.current?.isActive === true;
    const enemyBaseId = owner === 'red' ? blueBaseId : redBaseId;
    const isAttack = newNode.areaId !== enemyBaseId && game.getAliveNodes().some(node => node.id !== newNode.id && node.owner !== owner && node.areaId === newNode.areaId);
    matchTracker?.recordGrowth(game, newNode, { isAttack });
    audio.play('growth');
    selectedNodeId = null;
    const parentNode = newNode.parentId === null ? null : game.getNode(newNode.parentId);
    isAnimating = true;
    updateUI();

    const finishGrowth = () => {
        if (!isCurrentSession()) return;
        isAnimating = false;
        if (isAIPlayer(owner)) {
            aiTargetAreaId = null;
            renderGame();
        }
        const ambushResult = activeModeConfig?.modeId === 'campaign'
            ? ruleset.onSuccessfulGrowth(game, newNode)
            : null;
        if (ambushResult) {
            matchTracker?.syncAfterMutation(game);
            showFeedback('《伏击》触发：新生长的节点被陷阱摧毁。', 'warning', 2600);
            performTurnSwitch();
            recordCompletedGrowth(owner, action, beforeActionSnapshot);
            updateUI();
            renderGame();
            return;
        }
        const enemyBaseId = owner === 'red' ? blueBaseId : redBaseId;
        const victory = ruleset.getVictoryResult(game, {
            owner,
            targetAreaId: newNode.areaId,
            enemyBaseId
        });
        if (victory) {
            finishMatch(victory.winner, victory.reason, { deferHistorySnapshot: true });
            showFeedback(`${owner === 'red' ? '红方' : '蓝方'}成功突入敌方基地，获得胜利。`, 'success', 3600);
            audio.play('victory');
            updateUI(); renderGame();
            recordCompletedGrowth(owner, action, beforeActionSnapshot);
            return;
        }
        const rivalNode = game.getAliveNodes().find(node =>
            node.id !== newNode.id && node.owner !== owner && node.areaId === newNode.areaId
        );
        if (!rivalNode) {
            showFeedback(`生长成功：进入区域 ${newNode.areaId}。`, 'success');
            performTurnSwitch();
            recordCompletedGrowth(owner, action, beforeActionSnapshot);
            return;
        }
        const combat = ruleset.resolveCombat(game, newNode, rivalNode);
        const nodesToDelete = [...new Set(combat.nodesToDelete)];
        const combatEvent = createCombatEvent(game, newNode, rivalNode, combat);
        const combatPresentation = ruleEventPresenters.present(CLASSIC_MODE.id, combatEvent);
        matchTracker?.recordCombat(combatEvent, combat);
        showCombatExplanation(combatPresentation, combatEvent);
        showFeedback(combatPresentation.title, 'warning', 2600);
        audio.play('combat');

        const finishCombat = () => {
            if (!isCurrentSession()) return;
            const combatMutation = ruleset.applyCombatResult(game, combat);
            matchTracker?.syncAfterMutation(game);
            dyingNodes = [];
            if (combatMutation.deletedNodeIds.length > 0) audio.play('destroy');
            if (combatMutation.frozenNodeIds?.length || combatMutation.frozenNodeId !== null) {
                audio.play('freeze');
                for (const nodeId of combatMutation.frozenNodeIds || [combatMutation.frozenNodeId]) {
                    const frozenNode = game.getNode(nodeId);
                    if (frozenNode) presentation.playFreeze({ node: { id: frozenNode.id, x: frozenNode.x, y: frozenNode.y } });
                }
            }
            isAnimating = false;
            const victory = ruleset.getVictoryResult(game);
            if (victory) {
                finishMatch(victory.winner, victory.reason);
                const loserLabel = victory.winner === 'red' ? '蓝方' : '红方';
                const winnerLabel = victory.winner === 'red' ? '红方' : '蓝方';
                showFeedback(`${loserLabel}全部根节点被摧毁，${winnerLabel}获胜。`, 'success', 3600);
                audio.play('victory');
            } else performTurnSwitch();
            recordCompletedGrowth(owner, action, beforeActionSnapshot);
            updateUI();
            renderGame();
        };

        if (nodesToDelete.length === 0) {
            const combatMutation = ruleset.applyCombatResult(game, combat);
            if (combatMutation.frozenNodeIds?.length || combatMutation.frozenNodeId !== null) {
                audio.play('freeze');
                for (const nodeId of combatMutation.frozenNodeIds || [combatMutation.frozenNodeId]) {
                    const frozenNode = game.getNode(nodeId);
                    if (frozenNode) presentation.playFreeze({ node: { id: frozenNode.id, x: frozenNode.x, y: frozenNode.y } });
                }
            }
            matchTracker?.syncAfterMutation(game);
            isAnimating = false;
            performTurnSwitch();
            recordCompletedGrowth(owner, action, beforeActionSnapshot);
            updateUI();
            renderGame();
            return;
        }

        isAnimating = true;
        dyingNodes = [];
        updateUI();
        presentation.playCombat({
            event: combatEvent,
            duration: getMatchCombatAnimationDurationMs(nodesToDelete.length),
            onComplete: finishCombat
        });
    };

    if (!parentNode) { finishGrowth(); return; }
    presentation.playGrowth({
        node: { id: newNode.id, x: newNode.x, y: newNode.y, owner: newNode.owner },
        parent: { id: parentNode.id, x: parentNode.x, y: parentNode.y, areaId: parentNode.areaId, childrenIds: [...parentNode.childrenIds] },
        duration: 200,
        onComplete: finishGrowth
    });
}

// --- 切换回合（包含 AI 触发） ---
function performTurnSwitch() {
    if (game.isGameOver || gamePhase !== 'playing' || isAnimating) return;

    // 以 GameState.currentTurn 为唯一权威来源，避免调用方传错属主。
    // 这里清理的是刚结束行动的玩家；防守方被冻结节点仍保留到其行动结束。
    if (activeModeConfig?.modeId === 'campaign') {
        ruleset.completePlayerTurn(game, game.currentTurn);
    }
    const turnResult = ruleset.advanceTurn(game);
    // Rulesets may settle a round-level objective while advancing the turn.
    // Resolve that terminal result before starting clocks or scheduling AI.
    const postTurnVictory = ruleset.getVictoryResult(game);
    if (postTurnVictory) {
        finishMatch(postTurnVictory.winner, postTurnVictory.reason);
        updateUI();
        renderGame();
        return;
    }
    matchClock?.startTurn(game.currentTurn, { isHuman: !isAIPlayer(game.currentTurn) });
    decisionClock?.startTurn(game.currentTurn);
    if (turnResult.unfrozenNodeIds.length > 0) {
        console.log(`【解冻】${turnResult.endingOwner} 完成行动，解除 ${turnResult.unfrozenNodeIds.length} 个冻结节点。`);
    }
    audio.play('turn');
    selectedNodeId = null;
    presentation.playTransition({ nodeIds: game.getAliveNodes().map(node => node.id), duration: 240 });
    flashTurnIndicator();
    updateUI();
    renderGame();

    if (isAIPlayer(game.currentTurn) && !game.isGameOver && !isAIThinking) {
        triggerAITurn();
    }
}

// --- 主动跳过回合（针对玩家或 AI 无棋可走） ---
function handleDecisionTimeout(side) {
    if (activeModeConfig?.modeId !== 'frontier' || gamePhase !== 'playing' || game.isGameOver ||
        game.currentTurn !== side || isAnimating) return;
    if (isPaused) { pendingDecisionTimeoutSide = side; return; }
    if (isAIPlayer(side)) invalidateAIRequest();
    selectedNodeId = null;
    showFeedback(`${side === 'red' ? '红方' : '蓝方'}决策超时，自动跳过本回合。`, 'warning', 1800);
    performSkipTurn({ decisionTimeout: true });
}
function performSkipTurn({ decisionTimeout = false } = {}) {
    campaignItemTargeting = null;
    setCampaignItemStatus('道具不消耗回合。选择道具后，在地图上指定目标。', 'info');
    const skippingSide = game.currentTurn;
    if (!decisionTimeout && decisionClock && !decisionClock.completeAction(skippingSide)) return;
    if (matchClock && !matchClock.completeAction(skippingSide)) return;
    const beforeSkipSnapshot = matchHistory ? captureHistorySnapshot() : null;
    matchTracker?.recordSkip(skippingSide);
    // Skipping is a turn completion, not a separate state transition.
    // Reuse the authoritative cleanup/switch/AI path so frozen nodes and
    // AI scheduling cannot diverge from a normal completed action.
    performTurnSwitch();
    if (matchHistory && beforeSkipSnapshot) {
        matchHistory.recordAction({
            side: skippingSide,
            action: { type: 'skip', owner: skippingSide, ...(decisionTimeout ? { reason: 'decision-timeout' } : {}) },
            beforeSnapshot: beforeSkipSnapshot,
            afterSnapshot: captureHistorySnapshot()
        });
        persistLastMatch();
    }
}

function invalidateAIRequest() {
    aiRequestId++;
    aiRequestSessionId = null;
    aiRequestIdentity = null;
    aiWorkerClient?.cancel();
    isAIThinking = false;
    aiProgress = null;
}

// --- 触发 AI 运算 ---
function triggerAITurn() {
    console.log('【AI 追踪 1】检测到 AI 回合，准备发送消息给 Worker');
    const context = matchLifecycle.current;
    if (!context?.isActive) return;
    const sessionId = context.sessionId;
    const aiSide = game.currentTurn;
    if (isPaused || !isAIPlayer(aiSide) || isAIThinking || game.isGameOver) return;
    if (!aiWorkerClient?.available) {
        failAITurn('当前环境不支持 AI Worker');
        return;
    }
    isAIThinking = true;
    aiProgress = { phase: 'starting' };
    clearAIExplanation();
    updateUI();

    const gameStateData = game.toJSON();

    // 【核心改动】把地图拓扑结构和区域中心直接传过去！
    const adjacency = ruleset.adjacency;
    const areaCenters = mapAreas.map(area => area.center);

    const aiProviderId = context.config.aiProviderId;
    if (typeof aiProviderId !== 'string' || aiProviderId.length === 0) {
        failAITurn('当前对局未配置有效的 AI Provider');
        return;
    }
    const requestId = ++aiRequestId;
    const identity = createAIRequestIdentity({
        requestId, sessionId, modeId: context.modeId,
        rulesetId: context.rulesetId, aiProviderId
    });
    aiRequestIdentity = identity;
    aiRequestSessionId = sessionId;
    try {
        aiWorkerClient.request({
            ...identity,
            ...(ruleset.rulesetVersion ? { rulesetVersion: ruleset.rulesetVersion } : {}),
            gameStateData: gameStateData,
            adjacency: adjacency,
            areaCenters: areaCenters,
            rulesetConfig: {
                ...(context.config.rulesetConfig || {}),
                ...(context.modeId === 'frontier' && ruleset.territories ? {
                    territoryOwnerByArea: ruleset.territories.ownerByArea,
                    centralAreaId: ruleset.territories.centralAreaId,
                    centralValue: ruleset.territories.centralValue
                } : {})
            },
            difficulty: getSideDifficulty(aiSide),
            playerSide: aiSide,
            redBaseId: redBaseId,
            blueBaseId: blueBaseId
        });
    } catch (error) {
        failAITurn(error?.message || '无法向 AI Worker 发送请求');
    }
}

// 界面更新函数
function updateUndoControls() {
    const matchInProgress = gamePhase === 'playing' && !ruleset.isGameOver(game);
    const controls = [
        { button: undoRedBtn, side: 'red', visible: matchInProgress && !isAIPlayer('red') && (undoManager?.getState('red').remaining ?? 0) > 0 },
        { button: undoBlueBtn, side: 'blue', visible: matchInProgress && !isAIPlayer('blue') && (undoManager?.getState('blue').remaining ?? 0) > 0 },
        { button: undoPlayerBtn, side: 'red', visible: false },
        { button: resultUndoRedBtn, side: 'red', visible: !isAIPlayer('red') && ruleset.isGameOver(game) },
        { button: resultUndoBlueBtn, side: 'blue', visible: !isAIPlayer('blue') && ruleset.isGameOver(game) },
        { button: resultUndoPlayerBtn, side: 'red', visible: false }
    ];
    for (const { button, side, visible } of controls) {
        if (!button) continue;
        button.hidden = !visible;
        if (!visible || !undoManager) { button.disabled = true; continue; }
        const state = undoManager.getState(side);
        button.replaceChildren();
        appendResultText(button, 'span', 'undo-action-icon', '↶');
        appendResultText(button, 'span', 'undo-label', `${side === 'red' ? '红方' : '蓝方'}悔棋 · 剩余 ${state.remaining}`);
        const uses = document.createElement('span');
        uses.className = 'undo-uses';
        uses.setAttribute('aria-hidden', 'true');
        for (let index = 0; index < undoManager.maxUses; index++) {
            const tick = document.createElement('i');
            if (index < state.remaining) tick.className = 'is-available';
            uses.appendChild(tick);
        }
        button.appendChild(uses);
        const undoContext = { history: matchHistory, gamePhase, isAnimating, isAIThinking, isPaused };
        const canUndo = !matchClock && undoManager.canUndo(side, undoContext);
        const disabledReason = matchClock ? '启用棋钟时暂不支持悔棋'
            : state.remaining === 0 ? '本方悔棋次数已用完'
                : state.coolingDown ? '完成一次新的有效生长后才能再次悔棋'
                    : !matchHistory?.canUndo(side) ? '没有可撤销的本方行动记录'
                        : gamePhase !== 'playing' ? '当前对局阶段不允许悔棋'
                            : isAnimating ? '动画执行期间不能悔棋'
                                : isAIThinking ? 'AI 正在思考，暂时不能悔棋'
                                    : isPaused ? '对局暂停期间不能悔棋'
                                        : !canUndo ? '当前规则状态不允许悔棋' : '撤销本方最近一次行动及其后的所有行动';
        button.disabled = !canUndo;
        button.title = disabledReason;
        button.setAttribute('aria-label', `${side === 'red' ? '红方' : '蓝方'}悔棋，剩余 ${state.remaining} 次。${disabledReason}`);
    }
}

function renderCampaignHUD() {
    const hud = document.getElementById('campaign-hud');
    const visible = activeModeConfig?.modeId === 'campaign' &&
        gamePhase === 'playing' && Boolean(ruleset?.territories);
    if (hud) hud.hidden = !visible;
    if (!visible) {
        const tacticsPanel = document.getElementById('campaign-tactics');
        const worldPanel = document.getElementById('campaign-world-panel');
        if (tacticsPanel) tacticsPanel.hidden = true;
        if (worldPanel) worldPanel.hidden = true;
        return;
    }

    const snapshot = ruleset.getCampaignSnapshot(game);
    const setText = (id, value) => {
        const element = document.getElementById(id);
        if (element) element.textContent = String(value);
    };
    setText('campaign-round-value', snapshot.round);
    setText('campaign-red-source', snapshot.sourceEssence.red);
    setText('campaign-blue-source', snapshot.sourceEssence.blue);
    setText('campaign-red-income', '+' + snapshot.lastIncome.red + ' / 完整轮次');
    setText('campaign-blue-income', '+' + snapshot.lastIncome.blue + ' / 完整轮次');
    setText('campaign-red-control', snapshot.counts.red.stable + ' 稳定 · ' + snapshot.counts.red.preliminary + ' 初步');
    setText('campaign-blue-control', snapshot.counts.blue.stable + ' 稳定 · ' + snapshot.counts.blue.preliminary + ' 初步');
    setText('campaign-territory-summary',
        '固定领土：红 ' + Math.round(snapshot.territories.actualAreaRatio.red * 100) +
        '% · 蓝 ' + Math.round(snapshot.territories.actualAreaRatio.blue * 100) +
        '% · 中立 ' + snapshot.territories.neutralAreaIds.length + ' 区域');
    setText('campaign-income-breakdown',
        '本轮收入：基础 +2；区域控制 红 +' + snapshot.incomeBreakdown.red.territory +
        ' / 蓝 +' + snapshot.incomeBreakdown.blue.territory +
        ' · 特殊区域 红 +' + snapshot.incomeBreakdown.red.specialArea +
        ' / 蓝 +' + snapshot.incomeBreakdown.blue.specialArea +
        ' · 世界事件 红 +' + (snapshot.incomeBreakdown.red.worldEvent || 0) +
        ' / 蓝 +' + (snapshot.incomeBreakdown.blue.worldEvent || 0));
    const tacticalSnapshot = ruleset.getTacticalSnapshot(game);
    const areaDetail = document.getElementById('campaign-area-detail');
    if (areaDetail) {
        const area = Number.isSafeInteger(hoverAreaId) ? snapshot.controlByArea[hoverAreaId] : null;
        if (!area) {
            areaDetail.textContent = '将指针移至地图区域，可查看该区域的归属、控制状态与双方影响力。';
        } else {
            const territory = area.territoryOwner === 'red' ? '红方专属领土'
                : area.territoryOwner === 'blue' ? '蓝方专属领土' : '中立区';
            const control = area.status === 'stable' ? '稳定控制'
                : area.status === 'preliminary' ? '初步控制' : '中立';
            const baseLabel = snapshot.bases.red.areaId === hoverAreaId ? ' · 红方基地'
                : snapshot.bases.blue.areaId === hoverAreaId ? ' · 蓝方基地' : '';
            const currentSide = game.currentTurn;
            const boundary = tacticalSnapshot.boundaryAccess[currentSide]?.byTerritory?.[hoverAreaId];
            const boundaryLabel = boundary
                ? '\n本方准入边界：' + (boundary.open ? '开放' : '封锁') +
                    ' · 覆盖 ' + Math.round(boundary.coverage * 100) + '%'
                : '';
            const activeEffects = tacticalSnapshot.areaEffects
                .filter(effect => effect.areaIds.includes(hoverAreaId))
                .map(effect => effect.id + '（' +
                    (effect.effects.growthBlockedFor?.length ? '禁止生长' : '') +
                    (effect.effects.influenceBonusBySide ? '影响力修正' : '') +
                    (effect.effects.sourceEssencePerStableArea !== undefined ? '源质收益' : '') +
                    '）')
                .join('、');
            const effectLabel = activeEffects ? '\n特殊区域效果：' + activeEffects : '';
            areaDetail.textContent = '区域 #' + hoverAreaId + ' · ' + territory + ' · ' + control + baseLabel +
                '\n红方影响力 ' + area.redInfluence + ' · 蓝方影响力 ' + area.blueInfluence +
                boundaryLabel + effectLabel;
        }
    }
    renderCampaignTacticsPanel();
    renderCampaignWorldPanel();
}

const CAMPAIGN_ITEM_UI = Object.freeze([
    { id: 'thorn', name: '荆棘', target: 'node', instruction: '点击一个尚未附着长期道具的己方存活节点。' },
    { id: 'forbidden-zone', name: '禁区', target: 'area', instruction: '点击一个地图区域指定禁区范围；再次点击可取消选择。' },
    { id: 'ambush', name: '伏击', target: 'area', instruction: '点击一个当前没有存活节点、也没有陷阱的空区域。' },
    { id: 'seal', name: '封印', target: 'node', instruction: '点击一个尚未被封印的敌方存活节点。' },
    { id: 'fragment', name: '断章', target: 'node', instruction: '连锁传播边界与结算顺序尚未明确，暂不开放。' },
    { id: 'accelerate', name: '催生', target: 'node', instruction: '额外节点与每回合行动上限存在冲突，暂不开放。' }
]);

function setCampaignItemStatus(message, state = 'info') {
    campaignItemStatusMessage = String(message);
    campaignItemStatusState = state;
    const status = document.getElementById('campaign-item-status');
    if (status) {
        status.textContent = campaignItemStatusMessage;
        status.dataset.state = campaignItemStatusState;
    }
}

function renderCampaignTacticsPanel() {
    const panel = document.getElementById('campaign-tactics');
    const visible = activeModeConfig?.modeId === 'campaign' &&
        gamePhase === 'playing' && Boolean(ruleset?.territories);
    if (panel) panel.hidden = !visible;
    if (!visible) return;

    const side = game.currentTurn;
    const sideLabel = side === 'red' ? '红方回合' : '蓝方回合';
    const sideElement = document.getElementById('campaign-tactics-side');
    if (sideElement) sideElement.textContent = sideLabel;
    const config = ruleset.getTacticalConfig();
    const essence = ruleset.getCampaignSnapshot(game).sourceEssence[side];
    const humanTurn = !isPaused && !isAnimating && !isAIThinking && !isAIPlayer(side) && !game.isGameOver;

    for (const definition of CAMPAIGN_ITEM_UI) {
        const button = document.querySelector('[data-campaign-item="' + definition.id + '"]');
        if (!button) continue;
        const cost = config.itemCosts[definition.id];
        const costElement = button.querySelector('.campaign-item-cost');
        if (costElement) costElement.textContent = Number.isSafeInteger(cost)
            ? (cost === 0 ? '免费' : cost + ' 源质')
            : (definition.id === 'fragment' || definition.id === 'accelerate' ? '未开放' : '成本待配置');
        let reason = '';
        if (definition.id === 'fragment' || definition.id === 'accelerate') reason = definition.instruction;
        else if (!humanTurn) reason = '当前不是可操作的人类回合';
        else if (!Number.isSafeInteger(cost)) reason = '请先在对局配置中设置该道具成本';
        else if (essence < cost) reason = '当前源质不足';
        else if (definition.id === 'forbidden-zone' && !Number.isSafeInteger(config.forbiddenZoneDurationRounds)) reason = '请先配置禁区持续完整轮次';
        button.disabled = Boolean(reason);
        button.title = reason || definition.instruction;
        button.classList.toggle('is-selected', campaignItemTargeting?.itemId === definition.id);
        button.setAttribute('aria-pressed', String(campaignItemTargeting?.itemId === definition.id));
    }

    const targetPanel = document.getElementById('campaign-item-targeting');
    if (targetPanel) targetPanel.hidden = !campaignItemTargeting;
    const confirm = document.getElementById('campaign-item-confirm');
    const cancel = document.getElementById('campaign-item-cancel');
    if (campaignItemTargeting) {
        const definition = CAMPAIGN_ITEM_UI.find(item => item.id === campaignItemTargeting.itemId);
        const cost = config.itemCosts[campaignItemTargeting.itemId];
        const title = document.getElementById('campaign-targeting-title');
        const instruction = document.getElementById('campaign-targeting-instruction');
        const selection = document.getElementById('campaign-targeting-selection');
        const step = document.getElementById('campaign-targeting-step');
        if (title) title.textContent = '部署《' + definition.name + '》';
        if (instruction) instruction.textContent = definition.instruction;
        if (step) step.textContent = definition.target === 'node' ? 'TARGET SELECT' : 'AREA SELECT';
        let selectedText = '尚未选择目标';
        let hasTarget = false;
        if (definition.target === 'node' && campaignItemTargeting.targetNodeId !== null) {
            selectedText = '目标节点 #' + campaignItemTargeting.targetNodeId;
            hasTarget = true;
        } else if (campaignItemTargeting.selectedAreaIds.length) {
            selectedText = '已选择区域：' + campaignItemTargeting.selectedAreaIds.map(id => '#' + id).join('、');
            hasTarget = true;
        }
        const costSummary = Number.isSafeInteger(cost)
            ? (cost === 0 ? '免费使用' : '成本 ' + cost + ' 源质 · 部署后余额 ' + (essence - cost))
            : '成本尚未配置';
        if (selection) selection.textContent = selectedText + '\n' + costSummary;
        if (confirm) confirm.textContent = Number.isSafeInteger(cost)
            ? (cost === 0 ? '确认部署 · 免费' : '确认部署 · -' + cost)
            : '确认部署';
        const durationSummary = document.getElementById('campaign-zone-duration-summary');
        if (durationSummary) {
            durationSummary.hidden = definition.id !== 'forbidden-zone';
            durationSummary.textContent = definition.id === 'forbidden-zone'
                ? '持续时间：' + config.forbiddenZoneDurationRounds + ' 个完整轮次' : '';
        }
        if (confirm) confirm.disabled = !humanTurn || !hasTarget || !Number.isSafeInteger(cost) || essence < cost;
        if (cancel) cancel.disabled = false;
    } else {
        if (confirm) { confirm.disabled = true; confirm.textContent = '确认部署'; }
        if (cancel) cancel.disabled = true;
    }
    const status = document.getElementById('campaign-item-status');
    if (status) {
        status.textContent = campaignItemStatusMessage;
        status.dataset.state = campaignItemStatusState;
    }
}

function renderCampaignWorldPanel() {
    const panel = document.getElementById('campaign-world-panel');
    const visible = activeModeConfig?.modeId === 'campaign' &&
        gamePhase === 'playing' && Boolean(ruleset?.territories);
    if (panel) panel.hidden = !visible;
    if (!visible) return;

    const world = ruleset.getWorldEvolutionSnapshot();
    const campaign = ruleset.getCampaignSnapshot(game);
    const side = game.currentTurn;
    const humanTurn = !isPaused && !isAnimating && !isAIThinking && !isAIPlayer(side) && !game.isGameOver;
    const phase = document.getElementById('campaign-world-phase');
    if (phase) phase.textContent = world?.phaseLabel || '世界阶段';
    const previewElement = document.getElementById('campaign-world-preview');
    if (previewElement) {
        const preview = world?.preview;
        const phaseNotice = world?.phasePreview
            ? '阶段预告：下一完整轮次进入' + world.phasePreview.label + '。'
            : '';
        if (!preview) {
            const forecast = world?.privateForecastBySide?.[side];
            if (forecast) {
                previewElement.textContent = '专属情报：' + forecast.nextPhase + '阶段的事件候选方向。' +
                    (forecast.candidateAreaIds.length
                        ? '\\n可能区域：' + forecast.candidateAreaIds.map(id => '#' + id).join('、')
                        : '\\n当前尚无合适的候选区域') +
                    '\\n这只是方向预览，不代表事件已经排定。';
            } else {
                previewElement.textContent = world?.pendingIntelBySide?.[side]
                    ? '已获得下一次世界事件的专属预告，等待世界生成下一项预告。'
                    : (phaseNotice || ('当前没有待发生的世界事件。世界阶段：' + (world?.phaseLabel || '苏醒期') + '。'));
            }
        } else {
            const privateAreas = preview.intelBySide?.[side] || [];
            const visibleAreas = privateAreas.length ? privateAreas : preview.candidateAreaIds || [];
            previewElement.textContent = phaseNotice + (phaseNotice ? '\\n' : '') +
                '事件预告：' + preview.label + ' · 预计第 ' + preview.dueRound +
                ' 完整轮次发生' + (visibleAreas.length ? '\\n候选区域：' + visibleAreas.map(id => '#' + id).join('、') :
                    '\\n候选区域范围暂不公开');
        }
    }

    const list = document.getElementById('campaign-world-events');
    if (list) {
        list.replaceChildren();
        const events = (world?.events || []).filter(event => event.status !== 'ended');
        const labels = { geode: '地脉喷涌', crystallization: '晶化蔓延', energyCore: '远古能源核心', probe: '坠落探测器' };
        const statusLabels = {
            active: '正在涌现', expanding: '扩张中', decaying: '消退中', dissolving: '储量耗尽 · 待消退',
            silent: '沉寂', preparing: '启动准备', available: '可以投资', running: '运行中', dormant: '休眠',
            landed: '等待回收'
        };
        for (const event of events) {
            const card = document.createElement('article');
            card.className = 'campaign-world-event';
            const head = document.createElement('div');
            head.className = 'campaign-world-event-head';
            const title = document.createElement('strong');
            title.textContent = labels[event.type] || event.type;
            const status = document.createElement('span');
            status.textContent = event.type === 'energyCore' && event.status === 'available' && event.activationPending
                ? '等待完整轮次结算激活'
                : statusLabels[event.status] || event.status;
            head.append(title, status);
            card.append(head);
            const detail = document.createElement('p');
            detail.textContent = '区域：' + (event.areaIds || []).map(id => '#' + id).join('、');
            if (event.type === 'geode') {
                const remaining = Object.values(event.stockByArea || {}).reduce((sum, value) => sum + value, 0);
                detail.textContent += ' · 剩余储量 ' + remaining;
            } else if (event.type === 'crystallization') {
                detail.textContent += ' · 覆盖 ' + event.areaIds.length + '/' + event.maxAreaCount + ' 区域';
            } else if (event.type === 'energyCore') {
                detail.textContent += ' · 红方进度 ' + event.progress.red + '/3 · 蓝方进度 ' + event.progress.blue + '/3';
                if (event.status === 'silent') detail.textContent += ' · 活跃期到来后进入启动准备';
                if (event.status === 'preparing') detail.textContent += ' · 预计第 ' + event.availableAtRound + ' 轮开放投资';
                if (event.activationPending) detail.textContent += ' · 激活将在完整轮次结算时判定';
                if (event.status === 'running') {
                    detail.textContent += ' · 归属' + (event.owner === 'red' ? '红方' : '蓝方') +
                        ' · 每完整轮次 +2 源质 · 剩余 ' + event.roundsRemaining + ' 轮';
                }
                if (event.status === 'dormant') detail.textContent += ' · 本局不再启动';
            } else if (event.type === 'probe') {
                detail.textContent += ' · 回收倒计时 ' + event.roundsRemaining + ' 轮';
            }
            card.append(detail);

            const areaId = event.areaIds?.[0];
            const stableOwner = campaign.stableOwnerByArea?.[areaId];
            const essence = campaign.sourceEssence[side];
            let action = null;
            if (event.type === 'energyCore' && event.status === 'available') {
                action = document.createElement('button');
                action.type = 'button';
                action.className = 'button button-secondary';
                action.dataset.campaignWorldAction = 'invest';
                action.dataset.eventId = String(event.id);
                action.textContent = event.progress[side] >= 3
                    ? '本方进度已满 · 等待结算'
                    : '投入 2 源质 · 增加 1 点进度';
                action.disabled = !humanTurn || stableOwner !== side || essence < 2 || event.progress[side] >= 3;
                action.title = stableOwner !== side ? '需要稳定控制能源核心所在区域'
                    : event.progress[side] >= 3 ? '本方激活进度已达到上限'
                        : essence < 2 ? '至少需要 2 点源质' : '';
            } else if (event.type === 'probe' && event.status === 'landed') {
                action = document.createElement('button');
                action.type = 'button';
                action.className = 'button button-secondary';
                action.dataset.campaignWorldAction = 'recover';
                action.dataset.eventId = String(event.id);
                action.textContent = '支付 1 源质 · 回收并获得 5 源质';
                action.disabled = !humanTurn || stableOwner !== side || essence < 1;
                action.title = stableOwner !== side ? '需要稳定控制残骸所在区域' : essence < 1 ? '至少需要 1 点源质' : '';
            }
            if (action) card.append(action);
            list.append(card);
        }
        if (!events.length) {
            const empty = document.createElement('p');
            empty.className = 'campaign-world-empty';
            empty.textContent = '尚无活动中的世界事件。';
            list.append(empty);
        }
    }

    const log = document.getElementById('campaign-world-log');
    if (log) {
        log.replaceChildren();
        const eventNames = { geode: '地脉喷涌', crystallization: '晶化蔓延', energyCore: '远古能源核心', probe: '坠落探测器' };
        const logLabels = {
            preview: '出现预告', spawned: '正式发生', expanded: '区域扩张', decayed: '区域消退',
            'resource-extracted': '提取源质', 'core-invested': '投入源质', 'core-activated': '设施激活',
            'core-income': '设施收益', 'core-preparing': '进入启动准备',
            'core-activation-pending': '达到激活门槛，等待结算', 'core-activated': '设施激活',
            'probe-recovered': '探测器回收', 'intel-granted': '获得专属情报', ended: '事件结束',
            'phase-changed': '世界阶段变化', skipped: '事件跳过', dissolving: '资源耗尽',
            'control-changed': '区域稳定控制方变化', 'decay-started': '进入消退阶段',
            available: '设施开放投资', dormant: '设施进入休眠'
        };
        for (const entry of (world?.eventLog || []).slice(-5).reverse()) {
            const item = document.createElement('li');
            let detail = '';
            if (Number.isSafeInteger(entry.detail?.areaId)) detail += ' · 区域 #' + entry.detail.areaId;
            if (Number.isSafeInteger(entry.detail?.amount)) detail += ' · ' + (entry.detail.owner === 'blue' ? '蓝方' : '红方') + ' +' + entry.detail.amount + ' 源质';
            if (entry.type === 'control-changed') {
                const ownerLabel = value => value === 'red' ? '红方' : value === 'blue' ? '蓝方' : '中立';
                detail += ' · ' + ownerLabel(entry.detail.from) + ' → ' + ownerLabel(entry.detail.to);
            }
            if (entry.detail?.reason) detail += ' · ' + entry.detail.reason;
            if (entry.type === 'phase-changed' && entry.detail?.label) detail = ' · 进入' + entry.detail.label;
            item.textContent = '第 ' + entry.round + ' 轮 · ' +
                (eventNames[entry.eventType] || '世界') + ' · ' + (logLabels[entry.type] || entry.type) + detail;
            log.append(item);
        }
        if (!log.children.length) {
            const item = document.createElement('li');
            item.textContent = '世界记录将在事件预告或阶段变化时出现。';
            log.append(item);
        }
    }
}

let quickActionMode = null;

function performQuickNonGrowthAction(type, payload = {}, { allowAI = false } = {}) {
    if (activeModeConfig?.modeId !== 'quick' || gamePhase !== 'playing' ||
        isPaused || isAnimating || isAIThinking || (isAIPlayer(game.currentTurn) && !allowAI)) return false;
    const owner = game.currentTurn;
    const preview = game.clone();
    const previewResult = type === 'prune'
        ? ruleset.executePruneAction(preview, payload.nodeId, owner)
        : type === 'cut-edge'
            ? ruleset.executeCutEdgeAction(preview, payload.parentId, payload.childId, owner)
            : { ok: false, reason: '未知的 Quick 行动' };
    if (!previewResult.ok) {
        showFeedback(previewResult.reason || '该行动当前不合法。', 'warning');
        return false;
    }
    if (decisionClock && !decisionClock.completeAction(owner)) return false;
    if (matchClock && !matchClock.completeAction(owner)) return false;
    const beforeSnapshot = captureHistorySnapshot();
    const result = type === 'prune'
        ? ruleset.executePruneAction(game, payload.nodeId, owner)
        : ruleset.executeCutEdgeAction(game, payload.parentId, payload.childId, owner);
    if (!result.ok) {
        showFeedback(result.reason || '行动执行失败。', 'warning');
        return false;
    }
    selectedNodeId = null;
    quickActionMode = null;
    showFeedback(type === 'prune'
        ? '剪枝完成：已回收 ' + result.recovered + ' 点预算。'
        : '拓扑切断完成：目标边进入不稳定状态。', 'success', 2200);
    performTurnSwitch();
    recordCompletedGrowth(owner, {
        type, owner,
        ...(type === 'prune' ? { nodeId: payload.nodeId } : { parentId: payload.parentId, childId: payload.childId })
    }, beforeSnapshot);
    updateUI();
    renderGame();
    return true;
}

function renderQuickHUD() {
    const quickSnapshot = activeModeConfig?.modeId === 'quick' && game
        ? ruleset.getPresentationSnapshot(game).quick : null;
    const visible = Boolean(quickSnapshot);
    let panel = document.getElementById('quick-topology-hud');
    if (!panel) {
        const content = document.querySelector('#game-right-sidebar .match-sidebar-content');
        if (!content) return;
        panel = document.createElement('section');
        panel.id = 'quick-topology-hud';
        panel.className = 'info-slot quick-topology-hud';
        panel.setAttribute('aria-label', '快攻模式拓扑预算与信标');
        panel.innerHTML = `
            <div class="info-slot-heading">时限拓扑 · QUICK 1.1</div>
            <div class="quick-phase-line"><strong data-quick="phase">部署阶段</strong><span data-quick="round">第 1 轮</span></div>
            <div class="quick-budget-grid">
                <div class="quick-budget-side quick-red"><span>红方预算</span><strong data-quick="red-budget">0 / 0</strong><small data-quick="red-debt"></small><i><b data-quick="red-bar"></b></i></div>
                <div class="quick-budget-side quick-blue"><span>蓝方预算</span><strong data-quick="blue-budget">0 / 0</strong><small data-quick="blue-debt"></small><i><b data-quick="blue-bar"></b></i></div>
            </div>
            <div class="quick-score-line"><span>信标得分</span><strong><b data-quick="red-score">0</b> <em>:</em> <b data-quick="blue-score">0</b> <small>/ 3</small></strong></div>
            <div class="quick-beacon-list" data-quick="beacons"></div>
            <p class="quick-action-cost" data-quick="cost">选择己方节点查看行动预算成本。</p>
            <div class="quick-extension-actions">
                <button type="button" data-quick-action="prune">剪枝回收</button>
                <button type="button" data-quick-action="cut-edge">切断敌方边</button>
            </div>
            <p class="quick-phase-note" data-quick="note" role="status" aria-live="polite"></p>
        `;
        panel.addEventListener('click', event => {
            const button = event.target.closest('[data-quick-action]');
            if (!button) return;
            if (button.dataset.quickAction === 'prune') {
                if (!selectedNodeId) {
                    showFeedback('先选择一个符合条件的己方叶节点。', 'warning');
                    return;
                }
                performQuickNonGrowthAction('prune', { nodeId: selectedNodeId });
            } else if (button.dataset.quickAction === 'cut-edge') {
                if (isAIPlayer(game.currentTurn) || isPaused || isAnimating || isAIThinking) return;
                quickActionMode = quickActionMode === 'cut-edge' ? null : 'cut-edge';
                selectedNodeId = null;
                showFeedback(quickActionMode ? '切断模式已启用：点击敌方非根边的子节点。' : '已退出切断模式。', 'info');
                updateUI();
                renderGame();
            }
        });
        const anchor = content.querySelector('[data-workspace-module="situation"]');
        content.insertBefore(panel, anchor?.nextSibling || content.firstChild);
    }
    panel.hidden = !visible;
    if (!visible) return;
    const state = quickSnapshot;
    const labels = { deploy: '根节点部署', open: '拓扑扩张', beacon_window: '信标争夺', sudden_death: '终局加速', settled: '对局结算' };
    const set = (key, value) => { const element = panel.querySelector('[data-quick="' + key + '"]'); if (element) element.textContent = String(value); };
    set('phase', labels[state.phase] || state.phase);
    set('round', '第 ' + state.round + ' 轮');
    for (const side of ['red', 'blue']) {
        const budget = state.budgets[side];
        set(side + '-budget', budget.current + ' / ' + budget.maximum);
        const debt = state.debt?.[side] || 0;
        set(side + '-debt', debt > 0 ? 'DEBT ' + debt + ' · 每回合偿还 2' : (state.debt?.used?.[side] ? '借贷已使用' : '可用借贷 ≤6'));
        const bar = panel.querySelector('[data-quick="' + side + '-bar"]');
        if (bar) bar.style.width = Math.max(0, Math.min(100, budget.current / budget.maximum * 100)) + '%';
        set(side + '-score', state.beaconScore[side]);
    }
    const list = panel.querySelector('[data-quick="beacons"]');
    if (list) {
        list.replaceChildren();
        for (const beacon of state.beacons) {
            const row = document.createElement('div');
            row.className = 'quick-beacon-row';
            const status = beacon.status === 'scheduled' ? '待激活 · 第 ' + beacon.activationRound + ' 轮'
                : beacon.status === 'active' ? '争夺中 · 剩余 ' + Math.max(0, beacon.expiresRound - state.round + 1) + ' 轮'
                : beacon.status === 'linked' ? (beacon.linkedBy === 'red' ? '红方接入 · 等待稳定' : '蓝方接入 · 等待稳定')
                : beacon.status === 'captured' ? (beacon.capturedBy === 'red' ? '红方已夺取' : '蓝方已夺取') : '已过期';
            row.innerHTML = '<span class="quick-beacon-index">B' + beacon.id + '</span><span class="quick-beacon-copy"><strong>区域 #' + beacon.areaId + '</strong><small>' + status + '</small></span>';
            if (beacon.progressOwner) row.dataset.owner = beacon.progressOwner;
            list.append(row);
        }
    }
    const selected = selectedNodeId ? game.getNode(selectedNodeId) : null;
    const cost = selected && !selected.isDestroyed && selected.owner === game.currentTurn
        ? (selected.getDegree() === 3 && !selected.isRoot ? 10 : 6)
        : null;
    set('cost', cost === null ? '选择己方节点查看行动预算成本。' : '当前节点生长成本：' + cost + ' 点预算；攻击不消耗预算。');
    const humanTurn = gamePhase === 'playing' && !isPaused && !isAnimating &&
        !isAIThinking && !isAIPlayer(game.currentTurn);
    const pruneButton = panel.querySelector('[data-quick-action="prune"]');
    const cutButton = panel.querySelector('[data-quick-action="cut-edge"]');
    if (pruneButton) {
        pruneButton.disabled = !humanTurn || !state.extensions?.prune || !selected ||
            selected.owner !== game.currentTurn;
        pruneButton.textContent = state.extensions?.prune ? '剪枝回收所选叶节点' : '剪枝已关闭';
    }
    if (cutButton) {
        cutButton.disabled = !humanTurn || !state.extensions?.cutEdge;
        cutButton.dataset.active = String(quickActionMode === 'cut-edge');
        cutButton.textContent = quickActionMode === 'cut-edge' ? '取消切断选择' : '选择敌方边进行切断';
    }
    const activeRelayCount = (state.relays || []).filter(relay => relay.owner === game.currentTurn).length;
    const unstableCount = (state.unstableEdges || []).length;
    const note = quickActionMode === 'cut-edge'
        ? '切断模式：点击敌方非根边的子节点，切断其与父节点之间的边。'
        : state.phase === 'sudden_death'
            ? '突袭决胜：预算按完整轮次衰减；当前有 ' + unstableCount + ' 条不稳定边。'
            : state.beacons.some(beacon => beacon.status === 'linked')
                ? '信标已接入：必须守过对方行动回合，链路可被切断或冻结。'
                : '剪枝可回收预算；中继可加速后续信标夺取。当前己方中继：' + activeRelayCount + '。';
    set('note', note);
}

function renderFrontierScoreHUD() {
    const territories = activeModeConfig?.modeId === 'frontier' ? ruleset.territories : null;
    const visible = Boolean(territories && gamePhase === 'playing');
    if (frontierScoreHud) frontierScoreHud.hidden = !visible;
    if (!visible) return;
    const snapshot = ruleset.getScoreSnapshot(game);
    if (frontierRedScore) frontierRedScore.textContent = String(snapshot.scores.red);
    if (frontierBlueScore) frontierBlueScore.textContent = String(snapshot.scores.blue);
    if (frontierTerritorySummary) frontierTerritorySummary.textContent =
        `专属领土 红 ${territories.redTerritory.length} · 蓝 ${territories.blueTerritory.length} · 中立 ${territories.neutralAreaIds.length}`;
    if (frontierCentralSummary) frontierCentralSummary.textContent =
        `中央区域 #${territories.centralAreaId} · ${territories.centralValue} 分`;
}

function updateMatchTopologyMetrics(view) {
 const row=document.querySelector('#game-status-area [data-hud-group="topology"]') || document.querySelector('#game-status-area .status-row');if(!row)return;let metrics=document.getElementById('match-topology-metrics');
 if(!metrics){metrics=document.createElement('span');metrics.id='match-topology-metrics';metrics.className='match-topology-metrics';metrics.setAttribute('aria-label','当前拓扑统计');metrics.innerHTML='<span>|V| <strong data-metric="vertices">0</strong></span><span>|E| <strong data-metric="edges">0</strong></span><span>TURN <strong data-metric="turn">—</strong></span>';row.appendChild(metrics);}
 const alive=view.aliveNodes||[],values={vertices:alive.length,edges:alive.reduce((n,node)=>n+(node.parentId!==null?1:0),0),turn:view.currentTurn==='red'?'红方':'蓝方'};
 for(const[key,value]of Object.entries(values)){const target=metrics.querySelector('[data-metric="'+key+'"]');if(!target||target.textContent===String(value))continue;target.textContent=String(value);target.classList.remove('metric-value-change');void target.offsetWidth;target.classList.add('metric-value-change');}
}
const matchWorkspaceController = createMatchWorkspaceController({
    root: document,
    onSelectNode: nodeId => { workspacePinnedNodeId = nodeId; hoverNodeId = nodeId; syncNodeHoverPanels(nodeId); renderGame(); updateUI(); },
    onHoverNode: nodeId => { hoverNodeId = nodeId; syncNodeHoverPanels(nodeId); renderGame(); },
    onLocateNode: nodeId => {
        const node = game?.getNode?.(nodeId);
        if (!node || node.isDestroyed || !canvasContainer || !gameCanvas) return;
        const canvasRect = gameCanvas.getBoundingClientRect();
        const containerRect = canvasContainer.getBoundingClientRect();
        const scaleX = canvasRect.width / drawer.logicalWidth;
        const scaleY = canvasRect.height / drawer.logicalHeight;
        const screenX = canvasRect.left + node.x * scaleX;
        const screenY = canvasRect.top + node.y * scaleY;
        drawer.setPan(drawer.offsetX + containerRect.left + containerRect.width / 2 - screenX,
            drawer.offsetY + containerRect.top + containerRect.height / 2 - screenY);
        updateZoomUI(); renderGame();
    }
});
function updateUI() {
    const view = ruleset.getPresentationSnapshot(game, selectedNodeId);
    const matchInProgress = gamePhase === 'playing' && !view.isGameOver;
    const humanTurn = matchInProgress && !isPaused && !isAnimating && !isAIThinking && !isAIPlayer(view.currentTurn);
    if (pauseBtn) {
        pauseBtn.hidden = !matchInProgress;
        pauseBtn.textContent = isPaused ? '继续' : '暂停';
        pauseBtn.disabled = isAnimating || isAIThinking;
    }
    if (endTurnBtn) {
        endTurnBtn.hidden = !humanTurn;
        endTurnBtn.textContent = '跳过回合';
        endTurnBtn.disabled = !humanTurn;
    }
    renderClockHUD();
    renderDecisionClockHUD();
    renderFrontierScoreHUD();
    renderQuickHUD();
    renderCampaignHUD();
    if (restartBtn) restartBtn.disabled = isAnimating || isAIThinking;
    if (menuBtn) menuBtn.disabled = isAnimating || isAIThinking;
    const currentMode = activeModeConfig ? modeRegistry.get(activeModeConfig.modeId) : null;
    const persistenceAvailable = currentMode?.capabilities.persistence === true;
    if (saveBtn) { saveBtn.disabled = !persistenceAvailable; saveBtn.title = persistenceAvailable ? '保存对局' : '当前模式暂不支持存档'; }
    if (loadBtn) { loadBtn.disabled = !persistenceAvailable; loadBtn.title = persistenceAvailable ? '读取存档' : '当前模式暂不支持存档'; }
    if (resultSaveBtn) { resultSaveBtn.disabled = !persistenceAvailable; resultSaveBtn.title = persistenceAvailable ? '保存对局' : '当前模式暂不支持存档'; }
    if (redNodeCount) redNodeCount.textContent = String(view.aliveNodeCounts.red);
    if (blueNodeCount) blueNodeCount.textContent = String(view.aliveNodeCounts.blue);
    updateMatchTopologyMetrics(view);
    if (modeIndicator) {
        const mode = getMatchMode(activeMatchConfig || { players: { red: { control: 'human' }, blue: { control: 'human' } } });
        const matchTypeLabel = mode === 'ai-vs-ai' ? 'AI vs AI' : mode === 'pve' ? '人机对战' : '双人对战';
        modeIndicator.textContent = activeModeConfig?.modeId === 'campaign'
            ? '战役模式 · 双人对战'
            : activeModeConfig?.modeId === 'quick'
                ? `快攻模式 · ${matchTypeLabel}`
            : activeModeConfig?.modeId === 'frontier'
                ? `边境争夺 · ${matchTypeLabel}`
                : activeModeConfig?.modeId === 'single-trunk'
                    ? `单干线模式 · ${matchTypeLabel}`
                    : matchTypeLabel;
    }
    if (isPaused) turnIndicator.textContent = '对局已暂停';
    else if (view.isGameOver) turnIndicator.textContent = '对局已结束';
    else if (gamePhase === 'selectRed') turnIndicator.textContent = '请为红方选择基地';
    else if (gamePhase === 'selectBlue') turnIndicator.textContent = '请为蓝方选择基地';
    else if (isAIThinking) turnIndicator.innerHTML = `AI 对手正在思考…<small class="ai-progress-detail">${formatAIProgress(aiProgress)}</small>`;
    else if (isAnimating) turnIndicator.textContent = '行动结算中';
    else {
        const currentLabel = view.currentTurn === 'red' ? '红方' : '蓝方';
        const playerLabel = isAIPlayer(view.currentTurn) ? `AI ${currentLabel}` : `玩家 ${currentLabel}`;
        turnIndicator.textContent = `当前回合：${playerLabel}`;
    }
    updateUndoControls();

    let phaseText = '行动中', phaseState = 'active';
    if (isPaused) { phaseText = '已暂停'; phaseState = 'paused'; }
    else if (view.isGameOver) { phaseText = '对局结束'; phaseState = 'finished'; }
    else if (gamePhase === 'selectRed') { phaseText = '红方部署'; phaseState = 'setup'; }
    else if (gamePhase === 'selectBlue') { phaseText = '蓝方部署'; phaseState = 'setup'; }
    else if (isAIThinking) { phaseText = 'AI 思考'; phaseState = 'thinking'; }
    else if (isAnimating) { phaseText = '行动处理中'; phaseState = 'busy'; }
    if (phaseIndicator) { phaseIndicator.textContent = phaseText; phaseIndicator.dataset.state = phaseState; }

    const selectedNode = view.selectedNode;
    const workspaceView = deriveMatchWorkspaceView({
        gameState: game,
        selectedNodeId: workspacePinnedNodeId ?? selectedNodeId,
        hoverNodeId,
        actions: matchHistory?.actions ?? [],
        currentTurn: view.currentTurn,
        phase: gamePhase,
        aiThinking: isAIThinking,
        aiAvailable: isAIMode && (isAIThinking || Boolean(aiExplanation && !aiExplanation.hidden)),
        combatAvailable: Boolean(combatExplanation && !combatExplanation.hidden),
        combatEvent: latestCombatEvent,
        modeId: activeModeConfig?.modeId ?? 'classic'
    });
    matchWorkspaceController.render(workspaceView);
    syncNodeHoverPanels(workspacePinnedNodeId ?? hoverNodeId);
    if (selectionIndicator) {
        if (selectedNode && !selectedNode.isDestroyed) {
            selectionIndicator.textContent = `${selectedNode.isRoot ? '根节点' : '节点'} #${selectedNode.id} · ${legalAreaIds.size} 个合法目标`;
            selectionIndicator.dataset.state = 'selected';
        } else if (gamePhase === 'selectRed') {
            selectionIndicator.textContent = '等待红方部署基地'; selectionIndicator.dataset.state = 'idle';
        } else if (gamePhase === 'selectBlue') {
            selectionIndicator.textContent = '等待蓝方部署基地'; selectionIndicator.dataset.state = 'idle';
        } else if (isPaused || view.isGameOver || isAIThinking || isAnimating) {
            selectionIndicator.textContent = '当前不可选择节点'; selectionIndicator.dataset.state = 'inactive';
        } else {
            selectionIndicator.textContent = '尚未选择节点'; selectionIndicator.dataset.state = 'idle';
        }
    }
    if (threatIndicator) {
        const warnings = matchInProgress ? ['red', 'blue'].map(side => ({
            label: side === 'red' ? '红方' : '蓝方', count: view.rootCounts[side]
        })).filter(item => item.count === 1) : [];
        threatIndicator.hidden = warnings.length === 0;
        threatIndicator.textContent = warnings.length ? `根节点警戒：${warnings.map(item => `${item.label}仅剩 1 个`).join(' · ')}` : '';
    }
    if (stageCaption && gameHint) {
        if (isPaused) { stageCaption.textContent = '已暂停'; gameHint.textContent = '对局已暂停。点击“继续”恢复操作。'; }
        else if (view.isGameOver) { stageCaption.textContent = '对局结束'; gameHint.textContent = '本局已结束。可查看结果，或进入回放分析行动记录。'; }
        else if (gamePhase === 'selectRed') {
            stageCaption.textContent = '基地部署';
            gameHint.textContent = activeModeConfig?.modeId === 'single-trunk'
                ? '红方先选择基地：请点击矩形地图四条边之一上的区域。'
                : '点击地图区域，为红方选择基地。';
        }
        else if (gamePhase === 'selectBlue') {
            stageCaption.textContent = '基地部署';
            if (activeModeConfig?.modeId === 'single-trunk') {
                const redSides = getSingleTrunkBoundarySides(
                    mapAreas.find(area => area.id === redBaseId), mapManager.width, mapManager.height
                );
                const oppositeLabels = redSides.map(side =>
                    getSingleTrunkBoundarySideLabel(getOppositeSingleTrunkBoundarySide(side))
                );
                gameHint.textContent = '红方基地位于' + redSides.map(getSingleTrunkBoundarySideLabel).join(' / ') +
                    '，蓝方只能在对边（' + oppositeLabels.join(' / ') + '）选择基地。';
            } else {
                gameHint.textContent = '红方基地已确定。点击另一个区域，为蓝方选择基地。';
            }
        }
        else if (isAIThinking) { stageCaption.textContent = 'AI 思考'; gameHint.textContent = `AI 对手正在分析局面。当前进度：${formatAIProgress(aiProgress)}`; }
        else if (isAnimating) { stageCaption.textContent = '行动处理中'; gameHint.textContent = '当前行动正在结算，请稍候。'; }
        else if (selectedNode && !selectedNode.isDestroyed) {
            stageCaption.textContent = '选择生长目标';
            gameHint.textContent = legalAreaIds.size > 0
                ? `已选择${selectedNode.isRoot ? '根节点' : '节点'} #${selectedNode.id}。地图已高亮 ${legalAreaIds.size} 个合法目标区域，点击其中一个完成生长。`
                : `节点 #${selectedNode.id} 当前没有合法目标。请选择其他节点，或跳过回合。`;
        } else {
            stageCaption.textContent = '对局进行中';
            gameHint.textContent = `${view.currentTurn === 'red' ? '红方' : '蓝方'}行动：选择一个未冻结且可生长的己方节点，地图将显示合法目标区域。`;
        }
    }
}


function generateRootNodesInArea(areaId, owner, count = ruleset.getInitialRootCount?.() ?? 3) {
    const area = mapAreas.find(a => a.id === areaId);
    if (!area) return [];
    const center = area.center;
    const nodes = [];
    let attempts = 0;
    while (nodes.length < count && attempts < 1000) {
        attempts++;
        const dx = (openingRandom() - 0.5) * 80;
        const dy = (openingRandom() - 0.5) * 80;
        const px = center[0] + dx;
        const py = center[1] + dy;
        if (mapManager.getAreaAtPoint(px, py) === areaId) {
            let tooClose = false;
            for (let n of nodes) { const dist = Math.hypot(n.x - px, n.y - py); if (dist < 15) { tooClose = true; break; } }
            if (!tooClose) {
                const node = ruleset.placeRootNode(game, px, py, areaId, owner);
                if (node) nodes.push(node);
            }
        }
    }
    // If random placement failed, scan deterministic offsets but still verify
    // point-location. Never create a node whose coordinates belong to another cell.
    for (let radius = 2; nodes.length < count && radius <= 40; radius += 2) {
        for (let angle = 0; angle < 360 && nodes.length < count; angle += 15) {
            const radians = angle * Math.PI / 180;
            const px = center[0] + Math.cos(radians) * radius;
            const py = center[1] + Math.sin(radians) * radius;
            if (mapManager.getAreaAtPoint(px, py) !== areaId) continue;
            if (nodes.some(n => Math.hypot(n.x - px, n.y - py) < 15)) continue;
            const node = ruleset.placeRootNode(game, px, py, areaId, owner);
            if (node) nodes.push(node);
        }
    }
    console.log(`【开局】在区域 ${areaId} 为 ${owner} 生成了 ${nodes.length} 个根节点`);
    return nodes;
}

drawer.renderMap(mapAreas);
drawer.renderNodes(ruleset.getPresentationSnapshot(game, selectedNodeId).aliveNodes, selectedNodeId);
updateUI();
showAppScreen('menu');

// 存读档逻辑
function getMatchPersistenceMetadata() {
    const context = matchLifecycle.current;
    if (!context) throw new TypeError('当前对局缺少 MatchContext');
    const mode = modeRegistry.get(context.modeId);
    const rulesetDefinition = rulesetRegistry.get(context.rulesetId);
    if (mode.rulesetId !== rulesetDefinition.id || mode.rulesVersion !== rulesetDefinition.rulesVersion) {
        throw new TypeError('当前对局的模式与规则身份不一致');
    }
    const persistedRulesetConfig = { ...(context.config.rulesetConfig || {}) };
    let persistedRulesetVersion = null;
    if (context.modeId === 'quick') {
        const quick = ruleset.getQuickSnapshot(game);
        persistedRulesetVersion = quick.rulesetVersion || '1.0';
        delete persistedRulesetConfig.rulesetVersion;
        if (persistedRulesetVersion === '1.1') persistedRulesetConfig.quickExtensions = quick.extensions;
        else delete persistedRulesetConfig.quickExtensions;
    }
    if (context.modeId === 'frontier' && typeof ruleset.getTerritoryConfig === 'function') {
        const territories = ruleset.getTerritoryConfig();
        if (territories) persistedRulesetConfig.territories = territories;
    }
    return {
        modeId: context.modeId,
        rulesetId: context.rulesetId,
        rulesVersion: rulesetDefinition.rulesVersion,
        ...(persistedRulesetVersion ? { rulesetVersion: persistedRulesetVersion } : {}),
        rulesetConfig: persistedRulesetConfig,
        engineVersion: CURRENT_ENGINE_VERSION
    };
}

async function getGameBlob({ silent = false } = {}) {
    const mode = activeModeConfig ? modeRegistry.get(activeModeConfig.modeId) : null;
    if (mode?.capabilities.persistence !== true) {
        if (!silent) alert('当前模式暂不支持存档。');
        return null;
    }
    if (isAnimating || isAIThinking) {
        if (!silent) alert('当前战斗动画或 AI 运算尚未结束，请稍后再保存。');
        return null;
    }
    if (gamePhase !== 'playing') {
        if (!silent) alert('请先完成双方基地选择并正式开始游戏，再进行保存。');
        return null;
    }
    const clockSave = getClockSaveData();
    if (matchClock && !clockSave) return null;
    const data = {
        schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
        ...getMatchPersistenceMetadata(),
        gameState: game.toJSON(),
        mapSeeds: mapManager.seeds,
        mapDimensions: { width: mapManager.width, height: mapManager.height },
        areaCount: mapAreaCount,
        generationSeed,
        mapGeneratorVersion: MAP_GENERATOR_VERSION,
        redBaseId: redBaseId,
        blueBaseId: blueBaseId,
        gamePhase: gamePhase,
        isAIMode: isAIMode,
        playersConfig: activeMatchConfig?.players || null,
        playerSide: 'red',
        difficulty: activeMatchConfig?.players?.red?.difficulty || activeMatchConfig?.players?.blue?.difficulty || 'medium',
        matchTracker: matchTracker?.toJSON() || null,
        matchHistory: matchHistory?.toJSON() || null,
        undoManager: undoManager?.toJSON() || null,
        lastMatchResult,
        ...(clockSave ? { clock: clockSave } : {}),
        ...(decisionClock ? { decisionClock: createFrontierDecisionClockSaveData(decisionClock.getSnapshot(), game.currentTurn) } : {})
    };
    return encodeSaveFile(data);
}

function setResultSaveStatus(message, state = 'info') {
    if (!resultSaveStatus) return;
    resultSaveStatus.textContent = message;
    resultSaveStatus.dataset.state = state;
    resultSaveStatus.hidden = !message;
}
async function saveGame({ silent = false } = {}) {
    let blob = null;
    if (silent) setResultSaveStatus('正在准备对局存档…', 'info');
    try {
        blob = await getGameBlob({ silent });
        if (!blob) {
            if (silent) setResultSaveStatus('当前对局暂时无法保存。', 'error');
            return false;
        }
        if ('showSaveFilePicker' in window) {
            const handle = await window.showSaveFilePicker({
                suggestedName: 'growth_tree_save.sav',
                types: [{
                    description: '生长树存档文件',
                    accept: { 'application/octet-stream': ['.sav'] }
                }]
            });
            const writable = await handle.createWritable();
            await writable.write(blob);
            await writable.close();
            if (silent) { setResultSaveStatus(`存档已保存：${handle.name}`, 'success'); audio.play('turn'); }
            else alert(`✅ 存档已成功保存到：${handle.name}`);
            return true;
        }
        fallbackDownload(blob, { silent });
        if (silent) { setResultSaveStatus('已开始下载 .sav 存档文件。', 'success'); audio.play('turn'); }
        return true;
    } catch (err) {
        if (err.name === 'AbortError') {
            if (silent) setResultSaveStatus('', 'info');
            return false;
        }
        console.error('保存出错：', err);
        if (blob) {
            fallbackDownload(blob, { silent });
            if (silent) setResultSaveStatus('原生保存不可用，已改为下载 .sav 文件。', 'success');
            return true;
        }
        if (silent) setResultSaveStatus(err?.message || '存档生成失败，请稍后重试。', 'error');
        else alert('❌ 存档生成失败，请检查控制台报错。');
        return false;
    }
}

// 兜底下载方案
function fallbackDownload(blob, { silent = false } = {}) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'growth_tree_save.sav';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    if (!silent) alert('💾 游戏已以 .sav 文件下载，请在浏览器下载文件夹中查找。');
    return true;
}
async function loadGame() {
    const requestId = ++loadRequestId;
    try {
        let file;
        if ('showOpenFilePicker' in window) {
            const [handle] = await window.showOpenFilePicker({
                types: [{ description: '生长树存档文件', accept: { 'application/octet-stream': ['.sav'], 'application/json': ['.json'] } }],
                multiple: false
            });
            file = await handle.getFile();
        } else {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.sav,.json';
            const filePromise = new Promise(resolve => {
                input.addEventListener('change', event => resolve(event.target.files?.[0] ?? null), { once: true });
                input.addEventListener('cancel', () => resolve(null), { once: true });
            });
            input.click();
            file = await filePromise;
            if (!file) return;
        }
        const decoded = await decodeSaveFile(file);
        if (requestId !== loadRequestId) return;
        applyLoadedGameData(decoded, file.name);
    } catch (err) {
        if (err.name !== 'AbortError') {
            console.error('读档出错：', err);
            alert('❌ 读取存档失败，请检查文件或控制台报错。');
        }
    }
}

function applyLoadedGameData(rawData, sourceName = '存档') {
        const migration = migrateSaveData(rawData);
        const data = migration.data;
        const mode = modeRegistry.get(data.modeId);
        const rulesetDefinition = rulesetRegistry.get(data.rulesetId);
        if (mode.capabilities.persistence !== true ||
            mode.rulesetId !== data.rulesetId ||
            mode.rulesVersion !== data.rulesVersion ||
            rulesetDefinition.rulesVersion !== data.rulesVersion) {
            throw new TypeError('当前版本不支持该存档对应的游戏模式或规则版本');
        }
        loadRequestId++;
        // 先在临时对象中完整验证存档，失败时不触碰当前游戏。
        if (!Array.isArray(data.mapSeeds) || data.mapSeeds.length < 20 || data.mapSeeds.length > 100 ||
            (data.areaCount != null && data.areaCount !== data.mapSeeds.length) ||
            (data.generationSeed != null && (!Number.isInteger(data.generationSeed) || data.generationSeed < 0 || data.generationSeed > MAX_SEED)) ||
            !data.mapSeeds.every(seed => Array.isArray(seed) && seed.length === 2 &&
                Number.isFinite(seed[0]) && Number.isFinite(seed[1])) ||
            !['selectBlue', 'playing'].includes(data.gamePhase) ||
            !Number.isInteger(data.redBaseId) || data.redBaseId < 1 ||
            (data.gamePhase === 'playing' &&
                (!Number.isInteger(data.blueBaseId) || data.blueBaseId < 1)) ||
            (data.gamePhase === 'selectBlue' && data.blueBaseId !== null)) {
            throw new TypeError('存档地图或阶段字段无效');
        }

        const mapDimensions = resolveMapDimensions(data, data.areaCount ?? data.mapSeeds.length);
        if (!data.mapSeeds.every(seed => seed[0] >= 0 && seed[0] <= mapDimensions.width && seed[1] >= 0 && seed[1] <= mapDimensions.height)) {
            throw new TypeError('存档地图种子超出声明的地图尺寸');
        }

        const rawRulesetConfig = data.rulesetConfig ?? (mode.id === 'classic' ? {} : null);
        if (!rawRulesetConfig || typeof rawRulesetConfig !== 'object' ||
            Array.isArray(rawRulesetConfig) ||
            Object.getPrototypeOf(rawRulesetConfig) !== Object.prototype) {
            throw new TypeError('存档规则配置无效');
        }
        let rulesetConfig;
        if (mode.id === 'classic' || mode.id === 'single-trunk') {
            if (Object.keys(rawRulesetConfig).length !== 0) {
                throw new TypeError(`${mode.name}存档包含未知规则配置`);
            }
            rulesetConfig = {};
        } else if (mode.id === 'quick') {
            const maximum = getQuickFortressLimit(data.mapSeeds.length);
            const quickVersion = data.rulesetVersion ?? '1.0';
            if (!['1.0', '1.1'].includes(quickVersion)) {
                throw new TypeError('不支持的快攻规则版本');
            }
            const expectedKeys = quickVersion === '1.1'
                ? ['maxFortresses', 'quickExtensions']
                : ['maxFortresses'];
            if (Object.keys(rawRulesetConfig).length !== expectedKeys.length ||
                expectedKeys.some(key => !Object.hasOwn(rawRulesetConfig, key)) ||
                !Number.isSafeInteger(rawRulesetConfig.maxFortresses) ||
                rawRulesetConfig.maxFortresses < 0 || rawRulesetConfig.maxFortresses > maximum) {
                throw new TypeError(`快攻模式存档的堡垒上限必须在 0 至 ${maximum} 之间，且扩展配置必须与规则版本一致`);
            }
            rulesetConfig = { maxFortresses: rawRulesetConfig.maxFortresses };
            if (quickVersion === '1.1') {
                rulesetConfig.quickExtensions = normalizeQuickExtensions(rawRulesetConfig.quickExtensions);
            }
            rulesetConfig.rulesetVersion = quickVersion;
        } else if (mode.id === 'frontier') {
            const maximum = getQuickFortressLimit(data.mapSeeds.length);
            const expectedKeys = data.gamePhase === 'playing' ? ['maxFortresses', 'territories'] : ['maxFortresses'];
            if (Object.keys(rawRulesetConfig).length !== expectedKeys.length || expectedKeys.some(key => !Object.hasOwn(rawRulesetConfig, key)) ||
                !Number.isSafeInteger(rawRulesetConfig.maxFortresses) || rawRulesetConfig.maxFortresses < 0 || rawRulesetConfig.maxFortresses > maximum) {
                throw new TypeError(`边境争夺存档的堡垒配置必须在 0 至 ${maximum} 之间，且领土配置必须与对局阶段一致`);
            }
            rulesetConfig = { maxFortresses: rawRulesetConfig.maxFortresses };
            if (data.gamePhase === 'playing') rulesetConfig.territories = rawRulesetConfig.territories;
        } else {
            throw new TypeError('当前版本不支持该模式的存档协议');
        }

        // Rebuild on a temporary manager so a bad save cannot mutate the active map.
        const restoredMapManager = new MapManager(mapDimensions.width, mapDimensions.height);
        const restoredMapAreas = restoredMapManager.loadMapFromSeeds(data.mapSeeds);
        const areaIds = new Set(restoredMapAreas.map(area => area.id));
        const restoredRuleset = rulesetRegistry.create(data.rulesetId, {
            mapManager: restoredMapManager,
            maxFortresses: rulesetConfig.maxFortresses,
            rulesetVersion: rulesetConfig.rulesetVersion,
            quickExtensions: rulesetConfig.quickExtensions
        });
        if (mode.id === 'frontier' && data.gamePhase === 'playing') restoredRuleset.restoreTerritories(rulesetConfig.territories);
        const replayValidation = ['quick', 'single-trunk', 'frontier'].includes(mode.id) && data.gamePhase === 'playing'
            ? ReplaySaveValidator.validate(data)
            : null;
        // Replay validation may migrate legacy Single Trunk durability fields.
        const restoredGame = GameState.fromJSON(data.gameState);
        for (const side of ['red', 'blue']) {
            if (restoredGame.getPlayerRootNodes(side).length > restoredRuleset.getInitialRootCount()) {
                throw new TypeError('存档根节点数量超过当前模式限制');
            }
            if (typeof restoredRuleset.getFortressCount === 'function' &&
                restoredRuleset.getFortressCount(restoredGame, side) > (rulesetConfig.maxFortresses ?? Number.MAX_SAFE_INTEGER)) {
                throw new TypeError('存档堡垒数量超过当前模式限制');
            }
        }
        if (!areaIds.has(data.redBaseId) ||
            (data.blueBaseId !== null && (!areaIds.has(data.blueBaseId) || data.blueBaseId === data.redBaseId)) ||
            restoredGame.nodes.some(node => !areaIds.has(node.areaId))) {
            throw new TypeError('存档节点或基地引用了不存在的区域');
        }
        if (mode.id === 'single-trunk' && !validateSingleTrunkBaseEdges({
            areas: restoredMapAreas, redBaseId: data.redBaseId, blueBaseId: data.blueBaseId,
            width: restoredMapManager.width, height: restoredMapManager.height
        })) {
            throw new TypeError('单干线模式存档中的双方基地不在相对的地图边界上');
        }

        // Validate all persisted match metadata against the detached game before
        // mutating the currently active match.
        const restoredConfig = normalizeMatchConfig({ players: data.playersConfig });
        const restoredAISides = getAISides(restoredConfig);
        const maxAISides = Number.isSafeInteger(mode.capabilities.maxAISides)
            ? mode.capabilities.maxAISides
            : 2;
        if ((!mode.aiProviderId && restoredAISides.length > 0) ||
            restoredAISides.length > maxAISides) {
            throw new TypeError('存档玩家配置与当前模式的 AI 能力不兼容');
        }
        const restoredIsAIMode = restoredAISides.length > 0;
        const restoredTracker = MatchTracker.fromJSON(data.matchTracker) ||
            MatchTracker.start(restoredGame, restoredConfig, { historyIncomplete: true });
        const restoredResult = data.lastMatchResult || null;
        const restoredClock = data.clock == null ? null : normalizeClockSaveData(data.clock);
        const restoredDecisionClock = data.decisionClock == null ? null : data.decisionClock;
        if (mode.id === 'frontier' && restoredDecisionClock &&
            (restoredDecisionClock.version !== 1 || !restoredDecisionClock.remainingMs || typeof restoredDecisionClock.remainingMs !== 'object' ||
             !['red', 'blue'].every(side => Number.isSafeInteger(restoredDecisionClock.remainingMs[side]) && restoredDecisionClock.remainingMs[side] >= 0 && restoredDecisionClock.remainingMs[side] <= FRONTIER_DECISION_TIME_MS) ||
             !['red', 'blue'].includes(restoredDecisionClock.activeSide) ||
             restoredDecisionClock.activeSide !== restoredGame.currentTurn)) throw new TypeError('边境争夺决策计时存档无效');
        if (mode.id !== 'frontier' && restoredDecisionClock) throw new TypeError('非边境争夺模式不能包含决策计时');
        if (restoredClock && !mode.capabilities.clock) {
            throw new TypeError('该模式不支持存档中的棋钟配置');
        }
        const restoredSnapshot = {
            gameState: restoredGame.toJSON(),
            matchTracker: restoredTracker?.toJSON() || null,
            lastMatchResult: restoredResult
        };
        const restoredHistory = replayValidation?.history || (data.matchHistory
            ? MatchHistory.fromJSON(data.matchHistory)
            : MatchHistory.start(restoredSnapshot, {
                rulesetId: data.rulesetId,
                rulesetVersion: data.rulesVersion,
                historyIncomplete: true
            }));
        if (restoredHistory.rulesetId !== data.rulesetId ||
            restoredHistory.rulesetVersion !== data.rulesVersion) {
            throw new TypeError('存档元数据与棋谱规则身份不一致');
        }
        const historyTip = restoredHistory.actions.length
            ? restoredHistory.actions[restoredHistory.actions.length - 1].after
            : restoredHistory.initialSnapshot;
        if (JSON.stringify(historyTip) !== JSON.stringify(restoredSnapshot)) {
            throw new TypeError('存档棋谱末端与当前对局状态不一致');
        }
        const restoredUndo = data.undoManager
            ? UndoManager.fromJSON(data.undoManager)
            : new UndoManager({ players: restoredConfig.players });
        if (JSON.stringify(restoredUndo.playersConfig) !== JSON.stringify(restoredConfig.players)) {
            throw new TypeError('存档悔棋配置与对局模式不一致');
        }

        activeModeConfig = Object.freeze({
            modeId: mode.id,
            rulesetConfig: Object.freeze(['classic', 'single-trunk'].includes(mode.id) ? {} : {
                maxFortresses: rulesetConfig.maxFortresses,
                ...(mode.id === 'quick' ? {
                    rulesetVersion: rulesetConfig.rulesetVersion,
                    ...(rulesetConfig.quickExtensions ? { quickExtensions: rulesetConfig.quickExtensions } : {})
                } : {})
            })
        });
        startModeMatchContext(mode.id, restoredConfig, {
            areaCount: restoredMapAreas.length,
            seed: data.generationSeed ?? null
        }, rulesetConfig, restoredClock?.config ?? null);
        if (!restoredGame.isGameOver && data.gamePhase === 'playing') {
            decisionClock?.restorePaused({ remainingMs: restoredDecisionClock?.remainingMs ?? { red: FRONTIER_DECISION_TIME_MS, blue: FRONTIER_DECISION_TIME_MS },
                activeSide: restoredDecisionClock?.activeSide ?? restoredGame.currentTurn });
        }
        if (restoredClock && !restoredGame.isGameOver && data.gamePhase === 'playing') {
            matchClock?.restorePaused({
                remainingMs: restoredClock.remainingMs,
                activeSide: isAIControlled(restoredConfig, restoredGame.currentTurn)
                    ? null
                    : restoredGame.currentTurn
            });
        } else if (restoredClock && restoredGame.isGameOver) {
            matchClock?.restorePaused({ remainingMs: restoredClock.remainingMs, activeSide: null });
            matchClock?.finish();
        } else if (restoredGame.isGameOver) {
            matchClock?.finish();
        }
        if (combatTimeoutId !== null) {
            clearTimeout(combatTimeoutId);
            combatTimeoutId = null;
        }
        isAnimating = false;
        isPaused = Boolean(restoredClock && data.gamePhase === 'playing' && !restoredGame.isGameOver);
        dyingNodes = [];
        clearCombatExplanation();
        mapManager = restoredMapManager;
        mapAreas = restoredMapAreas;
        mapAreaCount = restoredMapAreas.length;
        drawer.setWorldSize(mapDimensions.width, mapDimensions.height, mapDimensions.legacy ? 50 : mapAreaCount);
        generationSeed = data.generationSeed ?? null;
        openingRandom = generationSeed == null ? Math.random : createRandom((generationSeed ^ 0x9e3779b9) >>> 0);
        applyMapSetupConfig({ areaCount: mapAreaCount, seed: generationSeed });
        applyModeSetupConfig(activeModeConfig);
        updateMapSeedIndicator();
        game = restoredGame;

        // Restore the match mode and difficulty saved with the game.
        // Older saves do not contain these fields; retain the current UI choice for compatibility.
        isAIMode = restoredIsAIMode;
        applySetupConfig(restoredConfig);

        // 恢复变量
        redBaseId = data.redBaseId;
        blueBaseId = data.blueBaseId;
        gamePhase = data.gamePhase;
        selectedNodeId = null;
        legalAreaIds = new Set();

        // 重建规则引擎
        ruleset = createRulesetForMode(mode.id, { maxFortresses: rulesetConfig.maxFortresses });
        if (mode.id === 'frontier' && data.gamePhase === 'playing') ruleset.restoreTerritories(rulesetConfig.territories);

        activeMatchConfig = restoredConfig;
        matchTracker = restoredTracker;
        lastMatchResult = restoredResult;
        matchHistory = restoredHistory;
        undoManager = restoredUndo;
        appState.startMatch(activeMatchConfig);
        if (restoredGame.isGameOver && matchLifecycle.current?.isActive) {
            matchLifecycle.complete(matchLifecycle.current.sessionId);
        }
        renderGame();
        updateUI();
        if (game.isGameOver && lastMatchResult) {
            renderMatchResult(lastMatchResult);
            showAppScreen('result');
        } else {
            showAppScreen('game');
        }
        if (!isPaused && isAIPlayer(game.currentTurn) && gamePhase === 'playing' && !game.isGameOver) {
            triggerAITurn();
        }
        console.log('【读档成功】已恢复之前进度！');
        if (sourceName !== '最近一次对局') alert(`✅ 读档成功！读取到文件：${sourceName}`);
}

saveBtn.addEventListener('click', saveGame);
resultSaveBtn?.addEventListener('click', () => saveGame({ silent: true }));
loadBtn.addEventListener('click', loadGame);
redControlSelect.addEventListener('change', syncPlayerSetupFields);
blueControlSelect.addEventListener('change', syncPlayerSetupFields);
modeSelect.addEventListener('change', syncModeSetupFields);
areaCountInput.addEventListener('input', syncModeSetupFields);
syncModeSetupFields();

function showAppScreen(screen, { fromHistory = false } = {}) {
    if (screen !== 'replay') {
        replaySeekToken++;
        replayNavigation.clear();
        if (replayController?.isPlaying) replayController.pause();
        else replayAnimationController?.cancel();
    }
    if (fromHistory) appState.navigateFromHistory(screen);
    else {
        appState.navigate(screen);
        if (history.state?.treeGrowScreen !== screen) { try { history.pushState({ treeGrowScreen: screen }, '', location.pathname + location.search); } catch {} }
    }
    menuScreen.hidden = screen !== 'menu';
    document.getElementById('mode-selection-screen').hidden = screen !== 'mode-selection';
    document.getElementById('library-screen').hidden = screen !== 'library';
    document.getElementById('guide-screen').hidden = screen !== 'guide';
    document.getElementById('about-screen').hidden = screen !== 'about';
    document.getElementById('settings-screen').hidden = screen !== 'settings';
    settingsModal.hidden = screen !== 'settings';
    setupScreen.hidden = screen !== 'setup';
    gameScreen.hidden = screen !== 'game';
    resultScreen.hidden = screen !== 'result';
    replayScreen.hidden = screen !== 'replay';
    document.body.dataset.screen = screen;
    mountThemeToggle();
    if (screen !== 'game') finishPanGesture();
    if (screen !== 'replay') finishReplayPanGesture();
    if (screen === 'result') {
        const resultScroll = resultScreen.querySelector('.result-scroll');
        if (resultScroll) resultScroll.scrollTop = 0;
    }
    if (screen === 'game') requestAnimationFrame(() => fitGameCanvas());
    if (screen === 'replay' && replaySession) requestAnimationFrame(() => fitReplayCanvas());
    if (screen === 'menu') updateMenuUI();
    window.dispatchEvent(new CustomEvent('treegrow:screenchange', { detail: { screen } }));
}

try { if (!history.state?.treeGrowScreen) history.replaceState({ treeGrowScreen: 'menu' }, '', location.pathname + location.search); } catch {}
window.addEventListener('popstate', event => {
    const target = event.state?.treeGrowScreen || 'menu';
    showAppScreen(target, { fromHistory: true });
    if (target !== 'settings') settingsReturnFocus?.focus?.();
});
function navigateBack(fallback = 'menu') {
    if (history.state?.treeGrowScreen) history.back();
    else showAppScreen(fallback);
}

function fitReplayCanvas() {
    if (!replaySession || replayScreen.hidden) return;
    replayDrawer.fitToContainer(document.getElementById('replay-canvas-container'));
    renderReplayPosition(replaySession.getCurrentSnapshot(), replaySession.currentStep);
    updateReplayZoomUI();
}

function redrawReplayForTheme() {
    if (!replaySession || !replayMapManager || !replayMetadata || replayScreen.hidden) return;
    replayDrawer.renderMap(replayMapAreas, replayMetadata.redBaseId, replayMetadata.blueBaseId,
        replayMapManager.shortEdges || [], new Set(), null, null,
        replayMetadata.modeId === 'frontier' ? replayMetadata.rulesetConfig?.territories : null,
        replayMapManager.portals);
    renderReplayPosition(replaySession.getCurrentSnapshot(), replaySession.currentStep);
}

function appendReplayMeta(label, value) {
    const item = document.createElement('div');
    item.className = 'replay-meta-item';
    const caption = document.createElement('small');
    caption.textContent = label;
    const content = document.createElement('strong');
    content.textContent = String(value);
    item.append(caption, content);
    replayMetadataPanel.appendChild(item);
}

function renderReplayMetadata(fileName, warnings) {
    replayFileName.textContent = fileName || '已导入存档';
    replayMetadataPanel.replaceChildren();
    const replayModeLabel = replayMetadata.mode === 'ai-vs-ai' ? 'AI vs AI'
        : replayMetadata.mode === 'pve' ? '人机对战' : '双人对战';
    appendReplayMeta('对战模式', replayModeLabel);
    appendReplayMeta('游戏模式', replayMetadata.modeId === 'frontier' ? '边境争夺' : replayMetadata.modeId === 'quick' ? '快攻模式' : replayMetadata.modeId === 'single-trunk' ? '单干线模式' : '经典模式');
    if (replayMetadata.modeId === 'quick' || replayMetadata.modeId === 'frontier') {
        appendReplayMeta('每方堡垒上限', String(replayMetadata.rulesetConfig?.maxFortresses ?? '未知'));
    }
    if (replayMetadata.modeId === 'frontier') {
        const territories = replayMetadata.rulesetConfig?.territories;
        appendReplayMeta('中央争夺点', territories ? `区域 ${territories.centralAreaId} · ${territories.centralValue} 分` : '缺失');
        appendReplayMeta('固定领土', territories ? `红 ${territories.redTerritory.length} · 蓝 ${territories.blueTerritory.length} · 中立 ${territories.neutralAreaIds.length}` : '缺失');
    }
    if (replayMetadata.clock) {
        const clock = replayMetadata.clock;
        const incrementSeconds = clock.config.incrementMs / 1000;
        appendReplayMeta('棋钟方案', `${formatClockTime(clock.config.initialTimeMs)} + ${incrementSeconds}s`);
        appendReplayMeta('红方保存时剩余', formatClockTime(clock.remainingMs.red));
        appendReplayMeta('蓝方保存时剩余', formatClockTime(clock.remainingMs.blue));
    }
    if (replayMetadata.playersConfig) {
        for (const side of ['red', 'blue']) {
            const player = replayMetadata.playersConfig[side];
            const sideName = side === 'red' ? '红方' : '蓝方';
            appendReplayMeta(sideName + '控制', player.control === 'ai' ? 'AI' : '人工');
            if (player.control === 'ai') appendReplayMeta(sideName + ' AI 难度', getDifficultyLabel(player.difficulty));
        }
    }
    appendReplayMeta('地图区域', replayMetadata.areaCount + ' 个');
    appendReplayMeta('地图种子', replayMetadata.generationSeed == null ? '旧版存档未记录' : String(replayMetadata.generationSeed));
    appendReplayMeta('地图生成器版本', replayMetadata.mapGeneratorVersion == null ? '旧版存档未记录' : String(replayMetadata.mapGeneratorVersion));
    appendReplayMeta('红方基地', '区域 ' + replayMetadata.redBaseId);
    appendReplayMeta('蓝方基地', '区域 ' + replayMetadata.blueBaseId);
    appendReplayMeta('历史记录', replaySession.historyIncomplete ? '不完整' : '完整');
    replayWarning.textContent = warnings.join(' ') || '';
    replayWarning.hidden = warnings.length === 0;
    replayActionCount.textContent = replaySession.totalSteps + ' 步';
}

function summarizeReplayEvents(events) {
    const summaries = [];
    for (const event of events || []) {
        if (event.type === 'COMBAT' && event.destroyedNodes > 0) summaries.push(`摧毁 ${event.destroyedNodes} 个节点`);
        else if (event.type === 'FREEZE') summaries.push(`冻结节点 #${event.nodeId}`);
        else if (event.type === 'ROOT_DESTROYED') summaries.push(`根节点损失 ${event.count} 个`);
        else if (event.type === 'VICTORY') summaries.push(event.side === null ? '双方平局' : `${event.side === 'red' ? '红方' : '蓝方'}获胜`);
        else if (event.type === 'beacon-captured') summaries.push(`${event.side === 'red' ? '红方' : '蓝方'}夺取信标 #${event.beaconId}`);
        else if (event.type === 'beacon-expired') summaries.push(`信标 #${event.beaconId} 过期`);
        else if (event.type === 'sudden-death-started') summaries.push('进入突袭决胜');
        else if (event.type === 'sudden-death-settled') summaries.push('突袭决胜结算');
    }
    return summaries.join(' · ');
}
function renderReplayTimelineWindow() {
    if (!replaySession || replayTimelineEntries.length === 0) return;
    const range = computeTimelineWindow(replayTimelineEntries.length, replayActionList.scrollTop,
        replayActionList.clientHeight || REPLAY_TIMELINE_ROW_HEIGHT * 8, REPLAY_TIMELINE_ROW_HEIGHT, 8);
    replayActionList.replaceChildren();
    const spacer = height => {
        if (height <= 0) return;
        const li = document.createElement('li');
        li.className = 'replay-timeline-spacer';
        li.setAttribute('aria-hidden', 'true');
        li.style.height = height + 'px';
        replayActionList.appendChild(li);
    };
    spacer(range.top);
    for (let index = range.start; index < range.end; index++) {
        const entry = replayTimelineEntries[index];
        const li = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'replay-action-item' + (entry.step === (replayPreviewStep ?? replaySession.currentStep) ? ' active' : '');
        button.dataset.step = String(entry.step);
        button.dataset.side = entry.side || 'neutral';
        const stepLabel = document.createElement('span');
        stepLabel.className = 'replay-action-index';
        stepLabel.textContent = entry.step === 0 ? 'START' : String(entry.step).padStart(3, '0');
        const copy = document.createElement('span');
        copy.className = 'replay-action-copy';
        const heading = document.createElement('strong');
        heading.textContent = entry.title;
        const sub = document.createElement('small');
        sub.textContent = entry.detail;
        copy.append(heading, sub);
        button.append(stepLabel, copy);
        button.addEventListener('click', () => { void commitReplaySeek(entry.step); });
        li.appendChild(button);
        replayActionList.appendChild(li);
    }
    spacer(range.bottom);
}
function ensureReplayTimelineStepVisible(step) {
    const top = step * REPLAY_TIMELINE_ROW_HEIGHT;
    const bottom = top + REPLAY_TIMELINE_ROW_HEIGHT;
    if (top < replayActionList.scrollTop) replayActionList.scrollTop = top;
    else if (bottom > replayActionList.scrollTop + replayActionList.clientHeight)
        replayActionList.scrollTop = Math.max(0, bottom - replayActionList.clientHeight);
    renderReplayTimelineWindow();
}
function renderReplayTimeline() {
    replayTimelineEntries = [{
        step: 0,
        title: replaySession.historyIncomplete ? '可恢复历史起点' : '开局初始局面',
        detail: replaySession.historyIncomplete ? '此存档仅保留该历史段及之后的行动' : '双方基地与根节点部署完成'
    }];
    for (let step = 1; step <= replaySession.totalSteps; step++) {
        const entry = replaySession.getTimelineEntryAt(step);
        const formatted = formatReplayAction({ side: entry.side, action: entry.action }, replayMetadata);
        replayTimelineEntries.push({
            step, side: entry.side, title: formatted.title,
            detail: [formatted.detail, summarizeReplayEvents(entry.events)].filter(Boolean).join(' · ')
        });
    }
    replayActionList.scrollTop = 0;
    renderReplayTimelineWindow();
    const sideCodes = new Uint8Array(replayTimelineEntries.length);
    for (let index = 1; index < replayTimelineEntries.length; index++) {
        sideCodes[index] = replayTimelineEntries[index].side === 'red' ? 1
            : replayTimelineEntries[index].side === 'blue' ? 2 : 0;
    }
    window.dispatchEvent(new CustomEvent('treegrow:replay-timeline-data', {
        detail: { totalSteps: replaySession.totalSteps, sideCodes }
    }));
}
function renderReplayStats(gameState, snapshot) {
    const redNodes = gameState.getAliveNodesByOwner('red');
    const blueNodes = gameState.getAliveNodesByOwner('blue');
    const aliveNodes = [...redNodes, ...blueNodes];
    const occupiedAreas = new Set(aliveNodes.map(node => node.areaId)).size;
    const frozenNodes = aliveNodes.filter(node => node.isFrozen).length;
    const winner = snapshot?.lastMatchResult?.winner;
    const stats = document.createElement('div');
    stats.className = 'replay-stats';
    const values = [
        ['红方节点', redNodes.length],
        ['蓝方节点', blueNodes.length],
        ['红方根节点', gameState.getPlayerRootNodes('red').length],
        ['蓝方根节点', gameState.getPlayerRootNodes('blue').length],
        ['占据区域', occupiedAreas],
        ['冻结节点', frozenNodes],
        ['当前行动方', gameState.currentTurn === 'red' ? '红方' : '蓝方'],
        ['对局状态', winner ? (winner === 'red' ? '红方获胜' : '蓝方获胜') : gameState.isGameOver ? '已结束' : '进行中']
    ];
    const quick = snapshot?.gameState?.quickState;
    if (replayMetadata?.modeId === 'quick' && quick?.version === 2) {
        values.push(
            ['红方预算', quick.budgets.red.current + ' / ' + quick.budgets.red.maximum],
            ['蓝方预算', quick.budgets.blue.current + ' / ' + quick.budgets.blue.maximum],
            ['红方信标分', quick.beaconScore.red],
            ['蓝方信标分', quick.beaconScore.blue],
            ['拓扑阶段', quick.phase],
            ['完整轮次', quick.round],
            ['行动序号', quick.ply]
        );
    }
    if (replayMetadata?.modeId === 'frontier' && replayMetadata.rulesetConfig?.territories) {
        const score = new FrontierScoreTracker(replayMetadata.rulesetConfig.territories).getSnapshot(gameState);
        values.push(['红方区域分数', score.scores.red], ['蓝方区域分数', score.scores.blue]);
    }
    for (const [label, value] of values) {
        const item = document.createElement('div');
        item.className = 'replay-stat';
        const caption = document.createElement('small');
        caption.textContent = label;
        const content = document.createElement('strong');
        content.textContent = String(value);
        item.append(caption, content);
        stats.appendChild(item);
    }
    return stats;
}

function updateReplayPlaybackStatus(state = null) {
    if (!replayPlaybackStatus) return;
    const isPlaying = state?.isPlaying ?? Boolean(replayController?.isPlaying);
    const currentStep = state?.currentStep ?? replayController?.currentStep ?? 0;
    const totalSteps = state?.totalSteps ?? replayController?.totalSteps ?? replaySession?.totalSteps ?? 0;
    const status = isPlaying ? '正在播放'
        : totalSteps > 0 && currentStep >= totalSteps ? '已到终局'
        : currentStep === 0 ? '回放就绪' : '已暂停';
    replayPlaybackStatus.textContent = status;
    replayPlaybackStatus.dataset.state = isPlaying ? 'playing' : status === '已到终局' ? 'finished' : 'paused';
}

function renderReplayPosition(snapshot, step) {
    if (!replaySession || !replayMapManager || !replayMetadata) return;
    replayPreviewStep = null;
    replaySelectedTarget = null;
    const replayGame = GameState.fromJSON(snapshot.gameState);
    replayDrawer.renderMap(
        replayMapAreas, replayMetadata.redBaseId, replayMetadata.blueBaseId,
        replayMapManager.shortEdges || [], new Set(), replaySelectedTarget?.areaId ?? null, null,
        replayMetadata.modeId === 'frontier' ? replayMetadata.rulesetConfig?.territories : null,
        replayMapManager.portals,
        replayMetadata.modeId === 'quick' ? replayGame.quickState : null,
        replayGame.currentTurn
    );
    replayDrawer.renderNodes(replayGame.getAliveNodes(), replaySelectedTarget?.nodeId ?? null, [], replayMapManager.portals,
        null, null, null, null, null, null,
        replayMetadata.modeId === 'quick' ? replayGame.quickState : null, replayGame.currentTurn);
    const record = step > 0 ? replaySession.getActionViewAt(step) : null;
    const timelineEntry = step > 0 ? replaySession.getTimelineEntryAt(step) : null;
    replayPositionTitle.textContent = record
        ? formatReplayAction(record, replayMetadata).title
        : (replaySession.historyIncomplete ? '历史起点（不完整）' : '开局初始局面');
    replayPositionMeta.textContent = `第 ${step} / ${replaySession.totalSteps} 步 · ${replayGame.currentTurn === 'red' ? '红方' : '蓝方'}行动`;
    replayDetailStep.textContent = step === 0
        ? (replaySession.historyIncomplete ? '历史起点' : '开局')
        : '第 ' + step + ' 步';
    replayCurrentStep.textContent = String(step);
    replayTotalSteps.textContent = String(replaySession.totalSteps);
    replayProgress.max = String(replaySession.totalSteps);
    replayProgress.value = String(step);
    replayProgress.setAttribute('aria-valuetext', replaySession.totalSteps > 0
        ? (step >= replaySession.totalSteps ? `终局，第 ${step} 步，共 ${replaySession.totalSteps} 步` : `第 ${step} 步，共 ${replaySession.totalSteps} 步`)
        : '尚无行动');
    window.dispatchEvent(new CustomEvent('treegrow:replay-position', { detail: { step, totalSteps: replaySession.totalSteps } }));
    replayFirstBtn.disabled = step === 0;
    replayPrevBtn.disabled = step === 0;
    replayNextBtn.disabled = step >= replaySession.totalSteps;
    replayLastBtn.disabled = step >= replaySession.totalSteps;
    replayPlayBtn.disabled = step >= replaySession.totalSteps && !replayController?.isPlaying;
    replayPlayBtn.textContent = replayController?.isPlaying ? '暂停' : '播放';

    ensureReplayTimelineStepVisible(step);

    replayActionDetail.replaceChildren();
    const title = document.createElement('p');
    title.className = 'replay-detail-title';
    const subtitle = document.createElement('p');
    subtitle.className = 'replay-detail-subtitle';
    if (record) {
        const formatted = formatReplayAction(record, replayMetadata);
        title.textContent = formatted.title;
        subtitle.textContent = formatted.detail;
    } else {
        title.textContent = replaySession.historyIncomplete ? '可恢复历史起点' : '双方根节点部署完成';
        subtitle.textContent = replaySession.historyIncomplete
            ? '该存档没有完整的开局记录，无法还原此历史段之前的行动。'
            : '这是棋谱记录的第一个可恢复局面。';
    }
    replayActionDetail.append(title, subtitle, renderReplayStats(replayGame, snapshot));

    updateReplayPlaybackStatus({ currentStep: step, totalSteps: replaySession.totalSteps });

    if (record) {
        const events = timelineEntry?.events || [];
        const eventList = document.createElement('ul');
        eventList.className = 'replay-event-list';
        if (events.length === 0) {
            const item = document.createElement('li');
            const text = document.createElement('small');
            text.textContent = record.action.type === 'skip'
                ? '跳过回合：棋盘没有发生变化。'
                : '本步没有额外记录战斗或特殊事件。';
            item.appendChild(text);
            eventList.appendChild(item);
        } else {
            for (const event of events) {
                const formatted = formatReplayEvent(event, replayMetadata);
                if (!formatted) continue;
                const item = document.createElement('li');
                const heading = document.createElement('strong');
                heading.textContent = formatted.title;
                const detail = document.createElement('small');
                detail.textContent = formatted.detail;
                item.append(heading, detail);
                const beacon = Number.isSafeInteger(event.beaconId)
                    ? replayGame.quickState?.beacons?.find(value => value.id === event.beaconId)
                    : null;
                const node = Number.isSafeInteger(event.nodeId) ? replayGame.getNode(event.nodeId)
                    : Number.isSafeInteger(event.childId) ? replayGame.getNode(event.childId)
                    : Number.isSafeInteger(event.parentId) ? replayGame.getNode(event.parentId)
                    : null;
                const areaId = event.areaId ?? beacon?.areaId ?? node?.areaId ?? null;
                if (node || Number.isSafeInteger(areaId)) {
                    item.dataset.target = 'true';
                    item.setAttribute('role', 'button');
                    item.tabIndex = 0;
                    const selectTarget = () => {
                        replaySelectedTarget = {
                            nodeId: node?.id ?? replayGame.getAliveNodes().find(value =>
                                value.areaId === areaId && (!event.side || value.owner === event.side))?.id ?? null,
                            areaId
                        };
                        replayDrawer.renderMap(
                            replayMapAreas, replayMetadata.redBaseId, replayMetadata.blueBaseId,
                            replayMapManager.shortEdges || [], new Set(), areaId, null,
                            replayMetadata.modeId === 'frontier' ? replayMetadata.rulesetConfig?.territories : null,
                            replayMapManager.portals,
                            replayMetadata.modeId === 'quick' ? replayGame.quickState : null,
                            replayGame.currentTurn
                        );
                        replayDrawer.renderNodes(replayGame.getAliveNodes(), replaySelectedTarget.nodeId, [], replayMapManager.portals,
                            null, null, null, null, null, null,
                            replayMetadata.modeId === 'quick' ? replayGame.quickState : null, replayGame.currentTurn);
                        eventList.querySelectorAll('[data-target="true"]').forEach(element => element.removeAttribute('aria-current'));
                        item.setAttribute('aria-current', 'true');
                    };
                    item.addEventListener('click', selectTarget);
                    item.addEventListener('keydown', keyEvent => {
                        if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
                            keyEvent.preventDefault();
                            selectTarget();
                        }
                    });
                }
                eventList.appendChild(item);
            }
        }
        replayActionDetail.appendChild(eventList);
    }
}

function renderReplayPreview(step) {
    if (!replaySession || !replayMapManager || !replayMetadata) return;
    const boundedStep = Math.max(0, Math.min(replaySession.totalSteps, Math.trunc(step)));
    const snapshot = replaySession.getSnapshotViewAt(boundedStep);
    const replayGame = GameState.fromJSON(snapshot.gameState);
    replayPreviewStep = boundedStep;
    replayDrawer.renderMap(
        replayMapAreas, replayMetadata.redBaseId, replayMetadata.blueBaseId,
        replayMapManager.shortEdges || [], new Set(), null, null,
        replayMetadata.modeId === 'frontier' ? replayMetadata.rulesetConfig?.territories : null,
        replayMapManager.portals,
        replayMetadata.modeId === 'quick' ? replayGame.quickState : null,
        replayGame.currentTurn
    );
    replayDrawer.renderNodes(replayGame.getAliveNodes(), null, [], replayMapManager.portals,
        null, null, null, null, null, null,
        replayMetadata.modeId === 'quick' ? replayGame.quickState : null, replayGame.currentTurn);
    replayCurrentStep.textContent = String(boundedStep);
    replayProgress.value = String(boundedStep);
    replayPositionMeta.textContent = `预览第 ${boundedStep} / ${replaySession.totalSteps} 步 · 松开以定位`;
    ensureReplayTimelineStepVisible(boundedStep);
}

async function commitReplaySeek(step, { animateAdjacent = true } = {}) {
    if (!replaySession || !replayController) return false;
    const request = replayNavigation.request(
        Number(step), replaySession.currentStep, replaySession.totalSteps
    );
    const { fromStep, target, changed } = request;
    replayDragActive = false;
    replayPreviewStep = null;
    if (!changed) {
        if (target === replaySession.currentStep) {
            renderReplayPosition(replaySession.getCurrentSnapshotView(), target);
        }
        return false;
    }

    const token = ++replaySeekToken;
    // A newer navigation request supersedes the current animation immediately.
    replayController.pause();
    if (animateAdjacent && target === fromStep + 1 && replayAnimationController) {
        try {
            // The animation timeline is reconstructed from the target step's
            // validated snapshots, so skipped intermediate animations are safe.
            const completed = await replayAnimationController.playStep(target);
            if (token !== replaySeekToken) return false;
            if (completed) {
                replayNavigation.clear();
                replayController.goTo(target);
                return true;
            }
        } catch (error) {
            console.error('回放定位动画失败：', error);
        }
    }
    if (token !== replaySeekToken) return false;
    replayNavigation.clear();
    replayController.goTo(target);
    return true;
}

function installValidatedReplay(validated, fileName = '存档') {
    replaySeekToken++;
    replayNavigation.clear();
    replayController?.dispose();
    replayAnimationController?.destroy();
    replayAnimationController = null;
    replaySession = new ReplaySession(validated.data, {
        history: validated.history,
        validatedHistory: validated.validatedHistory === true
    });
    replayMapManager = validated.mapManager;
    replayMapAreas = validated.mapAreas;
    replayMetadata = validated.metadata;
    replayDrawer.setWorldSize(replayMetadata.mapDimensions.width, replayMetadata.mapDimensions.height,
        replayMetadata.mapDimensionsLegacy ? 50 : replayMetadata.areaCount);
    replayDrawer.setMode('locked');
    replayDrawer.resetViewport();
    replayDrawer.renderMap(replayMapAreas, replayMetadata.redBaseId, replayMetadata.blueBaseId,
        replayMapManager.shortEdges || [], new Set(), null, null,
        replayMetadata.modeId === 'frontier' ? replayMetadata.rulesetConfig?.territories : null,
        replayMapManager.portals);
    replaySpeedSelect.value = '1';
    replayContent.hidden = false;
    replayEmpty.hidden = true;
    replayError.hidden = true;
    renderReplayMetadata(fileName, validated.warnings);
    renderReplayTimeline();
    replayAnimationController = new ReplayAnimationController({
        session: replaySession,
        renderFrame: frame => replayDrawer.renderNodes(
            frame.nodes, null, [], replayMapManager?.portals || {},
            frame.animationState || null, frame.combatState || null
        ),
        audioScheduler: new ReplayAudioScheduler({ audioController: audio })
    });
    replayAnimationController.setStyle(settingsManager.get('animationStyle'));
    replayAnimationController.setEnabled(!settingsManager.get('reduceMotion') && !prefersReducedMotion());
    replayController = new ReplayController(replaySession, {
        onChange: event => {
            updateReplayPlaybackStatus(event);
            if (event.type !== 'speed') renderReplayPosition(event.snapshot, event.currentStep);
        },
        animateStep: ({ toStep }) => replayAnimationController.playStep(toStep),
        cancelAnimation: () => replayAnimationController?.cancel(),
        setAnimationSpeed: speed => replayAnimationController?.setSpeed(speed),
        onError: error => {
            console.error('回放动画执行失败：', error);
            showFeedback('回放动画发生错误，已停止播放。', 'warning');
        }
    });
    replayController.goTo(0);
    requestAnimationFrame(() => {
        fitReplayCanvas();
        replayTransition.run(replayContent, {
            reducedMotion: settingsManager.get('reduceMotion') || prefersReducedMotion()
        });
    });
}
function openReplayFromSave(rawData, fileName = '存档') {
    installValidatedReplay(ReplaySaveValidator.validate(rawData), fileName);
}
function setReplayImportProgress(progress, message) {
    replayImportProgress.hidden = false;
    replayImportProgressBar.value = Math.max(0, Math.min(100, progress));
    replayImportProgressText.textContent = message;
}
function finishReplayImport() {
    replayImportWorker?.terminate();
    replayImportWorker = null;
    replayImportProgress.hidden = true;
    replayImportCancelBtn.disabled = false;
}
function cancelReplayImport() {
    if (!replayImportWorker) return;
    replayImportRequestId++;
    finishReplayImport();
    replayImportProgressText.textContent = '已取消导入';
}
function installWorkerValidatedReplay(result, fileName) {
    const history = result.data.matchHistory;
    const dimensions = resolveMapDimensions(result.data, result.data.areaCount ?? result.data.mapSeeds.length);
    const mapManager = new MapManager(dimensions.width, dimensions.height);
    const mapAreas = mapManager.loadMapFromSeeds(result.data.mapSeeds);
    installValidatedReplay({
        data: result.data, history, validatedHistory: true, mapManager, mapAreas,
        warnings: result.warnings || [], metadata: result.metadata
    }, fileName);
}
async function importReplayFile(file) {
    if (!file) return;
    replaySeekToken++;
    replayTransition.cancel();
    replayNavigation.clear();
    replayController?.pause();
    cancelReplayImport();
    const requestId = ++replayImportRequestId;
    replayError.hidden = true;
    replayImportCancelBtn.disabled = typeof Worker !== 'function';
    setReplayImportProgress(3, '正在启动后台导入…');
    try {
        if (typeof Worker === 'function') {
            const worker = new Worker(new URL('./replay/ReplayImportWorker.js', import.meta.url), { type: 'module' });
            replayImportWorker = worker;
            worker.onmessage = event => {
                if (requestId !== replayImportRequestId || replayImportWorker !== worker) return;
                const message = event.data || {};
                if (message.type === 'progress') {
                    setReplayImportProgress(message.progress, message.message);
                    return;
                }
                finishReplayImport();
                if (message.type === 'complete') {
                    try {
                        installWorkerValidatedReplay(message.result, file.name);
                        replayImportProgressText.textContent = '导入完成';
                    } catch (error) {
                        replayError.textContent = '导入失败：' + (error?.message || '无法创建回放会话');
                        replayError.hidden = false;
                    }
                } else {
                    replayError.textContent = '导入失败：' + (message.error || '存档格式无效');
                    replayError.hidden = false;
                }
            };
            worker.onerror = event => {
                if (requestId !== replayImportRequestId) return;
                finishReplayImport();
                replayError.textContent = '后台导入失败：' + (event.message || 'Worker 执行异常');
                replayError.hidden = false;
            };
            worker.postMessage({ type: 'import', file });
            return;
        }
        setReplayImportProgress(15, '当前环境不支持后台线程，正在主线程解析存档…');
        const data = await decodeSaveFile(file);
        setReplayImportProgress(35, '正在验证棋谱…');
        openReplayFromSave(data, file.name);
        replayImportProgressText.textContent = '导入完成';
    } catch (error) {
        finishReplayImport();
        console.error('导入回放存档失败：', error);
        replayError.textContent = '导入失败：' + (error?.message || '存档格式无效');
        replayError.hidden = false;
    }
}
replayMenuBtn?.addEventListener('click', openLibrary);
replayMenuBtnTop?.addEventListener('click', () => navigateBack('library'));
replayImportBtn?.addEventListener('click', () => replayFileInput?.click());
replayEmptyImportBtn?.addEventListener('click', () => replayFileInput?.click());
replayImportCancelBtn?.addEventListener('click', cancelReplayImport);
replayActionList?.addEventListener('scroll', renderReplayTimelineWindow, { passive: true });
replayFileInput?.addEventListener('change', event => {
    const file = event.target.files?.[0] || null;
    event.target.value = '';
    importReplayFile(file);
});
replayFirstBtn?.addEventListener('click', () => { replaySeekToken++; replayNavigation.clear(); replayController?.first(); });
replayPrevBtn?.addEventListener('click', () => {
    if (!replaySession) return;
    const base = replayNavigation.getBaseStep(replaySession.currentStep);
    void commitReplaySeek(base - 1, { animateAdjacent: false });
});
replayNextBtn?.addEventListener('click', () => {
    if (!replaySession) return;
    const base = replayNavigation.getBaseStep(replaySession.currentStep);
    void commitReplaySeek(base + 1);
});
replayLastBtn?.addEventListener('click', () => { replaySeekToken++; replayNavigation.clear(); replayController?.last(); });
replayPlayBtn?.addEventListener('click', () => {
    if (!replayController) return;
    replaySeekToken++;
    replayNavigation.clear();
    if (replayController.isPlaying) replayController.pause();
    else replayController.play();
    renderReplayPosition(replaySession.getCurrentSnapshot(), replaySession.currentStep);
});
replayProgress?.addEventListener('pointerdown', () => {
    if (!replaySession) return;
    replayNavigation.clear();
    replaySeekToken++;
    replayController?.pause();
    replayDragStartStep = replaySession.currentStep;
    replayDragActive = true;
});
replayProgress?.addEventListener('input', event => {
    if (!replaySession) return;
    if (!replayDragActive) {
        replayNavigation.clear();
        replaySeekToken++;
        replayController?.pause();
        replayDragStartStep = replaySession.currentStep;
        replayDragActive = true;
    }
    renderReplayPreview(Number(event.target.value));
});
function finishReplayTimelineDrag() {
    if (!replayDragActive || replayDragStartStep === null) return;
    const target = Number(replayProgress.value);
    replayDragActive = false;
    replayDragStartStep = null;
    void commitReplaySeek(target, { animateAdjacent: true });
}
replayProgress?.addEventListener('pointerup', finishReplayTimelineDrag);
replayProgress?.addEventListener('pointercancel', finishReplayTimelineDrag);
replayProgress?.addEventListener('change', finishReplayTimelineDrag);
replayProgress?.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) return;
    if (!replayDragActive && replaySession) {
        replayNavigation.clear();
        replayController?.pause();
        replayDragStartStep = replaySession.currentStep;
        replayDragActive = true;
    }
});
replayProgress?.addEventListener('keyup', finishReplayTimelineDrag);
window.addEventListener('pointerup', finishReplayTimelineDrag, { passive: true });
window.addEventListener('pointercancel', finishReplayTimelineDrag, { passive: true });
replaySpeedSelect?.addEventListener('change', event => {
    replayController?.setSpeed(Number(event.target.value));
});
window.addEventListener('resize', () => {
    if (appState.screen === 'replay') fitReplayCanvas();
}, { passive: true });

function hasRecoverableMatch() {
    try {
        const data = JSON.parse(localStorage.getItem(LAST_MATCH_KEY) || 'null');
        return !!data && Array.isArray(data.mapSeeds) &&
            ['selectBlue', 'playing'].includes(data.gamePhase) && Number.isInteger(data.redBaseId);
    } catch { return false; }
}

let selectedSetupMode = 'classic';
const MODE_PRESENTATION = {
    classic: { index: '01 / ORDER', description: '以稳定的规则和对称结构为基础，围绕节点扩张、连锁攻防与根节点展开策略博弈。' },
    quick: { index: '02 / TEMPO', description: '压缩扩张节奏，通过堡垒限制与快速攻防建立优势。' },
    'single-trunk': { index: '03 / LINEAR', description: '限制分支结构，以单一主干上的延伸、部署和判断决定局势。' },
    frontier: { index: '04 / FRONTIER', description: '在固定领土与中立区域之间争夺控制权，围绕区域得分展开竞争。' },
    campaign: { index: '05 / WORLD', description: '在大规模地图中经营长期结构、区域影响和持续演化的世界环境。当前仅开放本地双人对战。' }
};
function renderModeDetail(modeId) {
    const mode = modeRegistry.get(modeId);
    const info = MODE_PRESENTATION[modeId];
    selectedSetupMode = modeId;
    document.querySelectorAll('[data-mode-card]').forEach(card => {
        const active = card.dataset.modeCard === modeId;
        card.classList.toggle('selected', active);
        card.setAttribute('aria-pressed', String(active));
    });
    document.getElementById('mode-detail-index').textContent = info.index;
    document.getElementById('mode-detail-title').textContent = mode.name;
    document.getElementById('mode-detail-description').textContent = info.description;
    const capabilities = [];
    const maxAISides = Number.isSafeInteger(mode.capabilities.maxAISides) ? mode.capabilities.maxAISides : 2;
    capabilities.push(mode.aiProviderId && maxAISides > 0 ? '支持人机对战' : '仅支持本地双人');
    if (mode.capabilities.clock) capabilities.push('支持棋钟');
    if (mode.capabilities.persistence) capabilities.push('支持存档');
    if (mode.capabilities.replay) capabilities.push('支持回放');
    if (modeId === 'frontier') capabilities.push('4 秒回合决策时限');
    if (modeId === 'campaign') capabilities.push('规则持续完善中');
    document.getElementById('mode-detail-capabilities').replaceChildren(...capabilities.map(label => {
        const item = document.createElement('span'); item.className = 'mode-capability'; item.textContent = label; return item;
    }));
}
document.querySelectorAll('[data-mode-card]').forEach(card => card.addEventListener('click', () => renderModeDetail(card.dataset.modeCard)));
renderModeDetail('classic');
document.getElementById('mode-setup-start-btn')?.addEventListener('click', () => {
    modeSelect.value = selectedSetupMode;
    syncModeSetupFields();
    appState.openSetup();
    setSetupStep('players');
    showAppScreen('setup');
});
function setSetupStep(step) {
    const steps = ['players', 'map', 'rules', 'confirm'];
    const index = steps.indexOf(step);
    if (index < 0) return;
    document.querySelectorAll('[data-setup-panel]').forEach(panel => { panel.hidden = panel.dataset.setupPanel !== step; });
    document.querySelectorAll('[data-setup-go]').forEach(button => {
        const buttonIndex = steps.indexOf(button.dataset.setupGo);
        button.classList.toggle('active', buttonIndex === index);
        button.classList.toggle('complete', buttonIndex < index);
        button.disabled = buttonIndex > index;
    });
    document.getElementById('setup-step-count').textContent = String(index + 1).padStart(2, '0') + ' / 04';
    if (step === 'confirm') renderSetupSummary();
    renderSetupLiveSummary();
}
function renderSetupSummary() {
    let players, map, rules, clock;
    try {
        players = readSetupConfig();
        map = readMapSetupConfig();
        rules = readModeSetupConfig(map.areaCount);
        clock = modeSelect.value === 'frontier' ? FRONTIER_CLOCK_CONFIG : readClockSetupConfig();
    } catch (error) {
        document.getElementById('setup-confirm-summary').textContent = error.message;
        return;
    }
    const rows = [
        ['游戏模式', modeRegistry.get(modeSelect.value).name],
        ['红方', players.players.red.control === 'ai' ? 'AI · ' + getDifficultyLabel(players.players.red.difficulty) : '人工'],
        ['蓝方', players.players.blue.control === 'ai' ? 'AI · ' + getDifficultyLabel(players.players.blue.difficulty) : '人工'],
        ['地图规模', map.areaCount + ' 个区域'],
        ['地图种子', map.seed == null ? '随机生成' : String(map.seed)],
        ['棋钟', clock ? formatClockTime(clock.initialTimeMs) + ' + ' + clock.incrementMs / 1000 + ' 秒' : '关闭']
    ];
    if (['quick', 'frontier'].includes(modeSelect.value)) rows.push(['每方堡垒上限', String(rules.rulesetConfig.maxFortresses)]);
    if (modeSelect.value === 'campaign') rows.push(['战役规则', '当前配置的世界阶段与道具参数']);
    const host = document.getElementById('setup-confirm-summary');
    host.replaceChildren();
    for (const [label, value] of rows) {
        const row = document.createElement('div'); row.className = 'setup-summary-row';
        const key = document.createElement('span'); key.textContent = label;
        const content = document.createElement('strong'); content.textContent = value;
        row.append(key, content); host.appendChild(row);
    }
}
function renderSetupLiveSummary() {
    const mode = modeRegistry.get(modeSelect.value);
    document.getElementById('setup-summary-mode').textContent = mode.name;
    const host = document.getElementById('setup-summary-content');
    host.replaceChildren();
    const rows = [
        ['红方', redControlSelect.value === 'ai' ? 'AI' : '人工'],
        ['蓝方', blueControlSelect.value === 'ai' ? 'AI' : '人工'],
        ['地图', areaCountInput.value + ' 个区域'],
        ['棋钟', mode.capabilities.clock && clockEnabledInput.checked ? '已启用' : '关闭']
    ];
    for (const [label, value] of rows) {
        const row = document.createElement('div'); row.className = 'setup-live-row';
        const key = document.createElement('span'); key.textContent = label;
        const content = document.createElement('strong'); content.textContent = value;
        row.append(key, content); host.appendChild(row);
    }
}
document.querySelectorAll('[data-setup-next]').forEach(button => button.addEventListener('click', () => {
    const current = button.closest('[data-setup-panel]')?.dataset.setupPanel;
    if (current === 'players') {
        try { readSetupConfig(); } catch (error) { alert(error.message); return; }
        setSetupStep('map');
    } else if (current === 'map') {
        try { readMapSetupConfig(); } catch (error) { alert(error.message); return; }
        setSetupStep('rules');
    } else if (current === 'rules') {
        try { readModeSetupConfig(); if (modeSelect.value !== 'frontier') readClockSetupConfig(); }
        catch (error) { alert(error.message); return; }
        setSetupStep('confirm');
    }
}));
document.querySelectorAll('[data-setup-prev]').forEach(button => button.addEventListener('click', () => {
    const current = button.closest('[data-setup-panel]')?.dataset.setupPanel;
    setSetupStep(current === 'confirm' ? 'rules' : current === 'rules' ? 'map' : 'players');
}));
document.querySelectorAll('[data-setup-go]').forEach(button => button.addEventListener('click', () => {
    if (!button.disabled) setSetupStep(button.dataset.setupGo);
}));
for (const id of ['red-control-select','blue-control-select','red-difficulty-select','blue-difficulty-select','area-count-input','generation-seed-input','clock-enabled-input','clock-preset-select','max-fortresses-select']) {
    document.getElementById(id)?.addEventListener('change', renderSetupLiveSummary);
    document.getElementById(id)?.addEventListener('input', renderSetupLiveSummary);
}
function updateMenuUI() {
    const recoverable = hasRecoverableMatch();
    continueGameBtn.disabled = !recoverable;
    const resumeAction = document.getElementById('hub-resume-action');
    const resumeTitle = document.getElementById('hub-resume-title');
    const resumeDescription = document.getElementById('hub-resume-description');
    const libraryContinue = document.getElementById('library-continue-btn');
    const libraryDescription = document.getElementById('library-save-description');
    if (resumeAction) resumeAction.disabled = !recoverable;
    if (libraryContinue) libraryContinue.disabled = !recoverable;
    if (recoverable) {
        if (resumeTitle) resumeTitle.textContent = '对局已准备恢复';
        if (resumeDescription) resumeDescription.textContent = '检测到本地自动存档，可以从上次保存的局面继续。';
        if (libraryDescription) libraryDescription.textContent = '检测到可恢复的本地自动存档。恢复后将从保存的局面继续。';
    } else {
        if (resumeTitle) resumeTitle.textContent = '尚无可恢复对局';
        if (resumeDescription) resumeDescription.textContent = '开始一场新对局，或从存档与回放中导入已有记录。';
        if (libraryDescription) libraryDescription.textContent = '尚无可恢复的自动存档。你可以导入此前导出的存档文件。';
    }
    window.dispatchEvent(new CustomEvent('treegrow:savechange'));
}

updateMenuUI();

function persistLastMatch() {
    const mode = activeModeConfig ? modeRegistry.get(activeModeConfig.modeId) : null;
    if (mode?.capabilities.persistence !== true) return;
    if (isAnimating || isAIThinking) return;
    const clockSave = getClockSaveData();
    if (matchClock && !clockSave) return;
    if (game.isGameOver || !['selectBlue', 'playing'].includes(gamePhase) || !redBaseId) return;
    try {
        localStorage.setItem(LAST_MATCH_KEY, JSON.stringify({
            schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
            ...getMatchPersistenceMetadata(),
            gameState: game.toJSON(), mapSeeds: mapManager.seeds,
            mapDimensions: { width: mapManager.width, height: mapManager.height },
            areaCount: mapAreaCount, generationSeed, mapGeneratorVersion: MAP_GENERATOR_VERSION,
            redBaseId, blueBaseId, gamePhase, isAIMode,
            playersConfig: activeMatchConfig?.players || null,
            playerSide: 'red',
            difficulty: activeMatchConfig?.players?.red?.difficulty || activeMatchConfig?.players?.blue?.difficulty || 'medium',
            matchTracker: matchTracker?.toJSON() || null,
            matchHistory: matchHistory?.toJSON() || null,
            undoManager: undoManager?.toJSON() || null,
            lastMatchResult,
            ...(clockSave ? { clock: clockSave } : {}),
            ...(decisionClock ? { decisionClock: createFrontierDecisionClockSaveData(decisionClock.getSnapshot(), game.currentTurn) } : {})
        }));
    } catch (error) { console.warn('最近对局自动保存失败：', error); }
}

function beginNewMatch(configOverride = null, mapConfigOverride = null, clockConfigOverride = undefined, modeConfigOverride = null, options = {}) {
    pendingDecisionTimeoutSide = null;
    lastMatchResult = null;
    loadRequestId++;
    const config = createRematchConfig(configOverride || readSetupConfig());
    const selectedMapConfig = mapConfigOverride || readMapSetupConfig();
    const selectedModeConfig = modeConfigOverride || readModeSetupConfig(selectedMapConfig.areaCount);
    const mode = modeRegistry.get(selectedModeConfig.modeId);
    if (!mode.aiProviderId && getAISides(config).length > 0) {
        throw new TypeError(`${mode.name}当前尚未接入 AI 对战。`);
    }
    const maxAISides = Number.isSafeInteger(mode.capabilities.maxAISides)
        ? mode.capabilities.maxAISides
        : 2;
    if (getAISides(config).length > maxAISides) {
        throw new TypeError(`${mode.name}最多支持 ${maxAISides} 方使用 AI。`);
    }
    const selectedClockConfig = mode.id === 'frontier'
        ? normalizeClockConfig(FRONTIER_CLOCK_CONFIG)
        : mode.capabilities.clock
            ? (clockConfigOverride === undefined ? readClockSetupConfig() : clockConfigOverride)
            : null;
    const nextAreaCount = selectedMapConfig.areaCount;
    const nextGenerationSeed = selectedMapConfig.seed == null ? createRandomSeed() : normalizeSeed(selectedMapConfig.seed);
    // Prepare the map, ruleset runtime and initial state before MatchLifecycle
    // disposes the previous context. Invalid setup must not destroy a live match.
    const worldDimensions = getMapDimensions(nextAreaCount);
    const nextMapManager = new MapManager(worldDimensions.width, worldDimensions.height);
    const nextMapAreas = nextMapManager.generateMap(nextAreaCount, 6, createRandom(nextGenerationSeed));
    const nextRulesetConfig = selectedModeConfig.rulesetConfig || {};
    const nextRuleset = createRulesetForMode(mode.id, nextRulesetConfig, nextMapManager, nextGenerationSeed);
    const nextGame = nextRuleset.createInitialState();
    startModeMatchContext(mode.id, config, { areaCount: nextAreaCount, seed: nextGenerationSeed },
        nextRulesetConfig, selectedClockConfig);
    activeModeConfig = Object.freeze({
        modeId: mode.id,
        rulesetConfig: Object.freeze({ ...nextRulesetConfig })
    });
    mapAreaCount = nextAreaCount;
    mapManager = nextMapManager;
    drawer.setWorldSize(worldDimensions.width, worldDimensions.height, mapAreaCount);
    generationSeed = nextGenerationSeed;
    applyMapSetupConfig({ areaCount: mapAreaCount, seed: selectedMapConfig.seed });
    applyModeSetupConfig(activeModeConfig);
    openingRandom = createRandom((generationSeed ^ 0x9e3779b9) >>> 0);
    updateMapSeedIndicator();
    applySetupConfig(config);
    try { localStorage.removeItem(LAST_MATCH_KEY); } catch (error) { console.warn('清理上一局自动恢复记录失败：', error); }
    if (feedbackTimeoutId !== null) { clearTimeout(feedbackTimeoutId); feedbackTimeoutId = null; }
    if (actionFeedback) actionFeedback.hidden = true;
    activeMatchConfig = config;
    appState.startMatch(config);
    isAIMode = getAISides(config).length > 0;
    clearCombatExplanation();

    // Publish the fully prepared game only after the new MatchContext exists.
    matchTracker = null;
    matchHistory = null;
    undoManager = null;
    mapAreas = nextMapAreas;
    ruleset = nextRuleset;
    game = nextGame;
    
    gamePhase = 'selectRed';
    redBaseId = null;
    blueBaseId = null;
    selectedNodeId = null;
    workspacePinnedNodeId = null;
    legalAreaIds = new Set();
    campaignItemTargeting = null;
    campaignItemStatusMessage = '道具不消耗回合。选择道具后，在地图上指定目标。';
    campaignItemStatusState = 'info';
    hoverAreaId = null;
    hoverNodeId = null;
    syncNodeHoverPanels(null);
    presentation.cancel();
    audio.stopAll();
    dyingNodes = [];
    isAnimating = false;
    isAIThinking = false;
    isPaused = false;
    
    // 重置地图视口与交互模式，避免上一局的缩放/拖动状态泄漏。
    drawer.setMode('locked');
    drawer.resetViewport();
    updateViewportModeUI();
    updateZoomUI();

    // 重新渲染地图
    drawer.renderMap(mapAreas);
    drawer.renderNodes(ruleset.getPresentationSnapshot(game, selectedNodeId).aliveNodes, selectedNodeId);
    updateUI();
    if (!options.deferNavigation) showAppScreen('game');
    console.log('【新游戏】已重置，等待红方选择基地。');
    return Object.freeze({ modeId: mode.id, areaCount: mapAreaCount, seed: generationSeed });
}

newGameBtn.addEventListener('click', () => {
    rulesPanel.hidden = true;
    redControlSelect.value = 'human';
    blueControlSelect.value = 'human';
    redDifficultySelect.value = 'medium';
    blueDifficultySelect.value = 'medium';
    modeSelect.value = 'classic';
    syncPlayerSetupFields();
    areaCountInput.value = '50';
    generationSeedInput.value = '';
    maxFortressesSelect.value = '1';
    syncModeSetupFields();
    selectedSetupMode = 'classic';
    renderModeDetail('classic');
    appState.openModeSelection();
    showAppScreen('mode-selection');
});
backToMenuBtn.addEventListener('click', () => navigateBack('mode-selection'));
rulesMenuBtn.addEventListener('click', () => { appState.openGuide(); showAppScreen('guide'); });
closeRulesBtn.addEventListener('click', () => { rulesPanel.hidden = true; });
continueGameBtn.addEventListener('click', () => {
    try {
        const data = JSON.parse(localStorage.getItem(LAST_MATCH_KEY) || 'null');
        if (!data) throw new Error('没有可继续的对局');
        applyLoadedGameData(data, '最近一次对局');
    } catch (error) {
        console.error('恢复最近对局失败：', error);
        alert('无法恢复最近一次对局，请重新开始或读取存档。');
        updateMenuUI();
    }
});
loadMenuBtn.addEventListener('click', loadGame);
function openLibrary() { appState.openLibrary(); showAppScreen('library'); }
document.querySelectorAll('[data-back-to="menu"]').forEach(button => button.addEventListener('click', () => navigateBack('menu')));
document.getElementById('library-replay-btn')?.addEventListener('click', () => showAppScreen('replay'));
document.getElementById('hub-resume-action')?.addEventListener('click', () => continueGameBtn.click());
document.getElementById('library-continue-btn')?.addEventListener('click', () => continueGameBtn.click());
document.getElementById('hub-guide-shortcut')?.addEventListener('click', () => { appState.openGuide(); showAppScreen('guide'); });
document.getElementById('hub-library-shortcut')?.addEventListener('click', openLibrary);
document.getElementById('guide-tutorial-btn')?.addEventListener('click', () => document.getElementById('tutorial-menu-btn').click());
document.querySelectorAll('[data-open-about]').forEach(button => button.addEventListener('click', () => { appState.openAbout(); showAppScreen('about'); }));
let isStartingMatch = false;
startGameBtn.addEventListener('click', () => {
    if (isStartingMatch) return;
    isStartingMatch = true;
    startGameBtn.disabled = true;
    try { beginNewMatch(); }
    catch (error) { alert(error?.message || '对局配置无效，请检查输入。'); }
    finally { isStartingMatch = false; startGameBtn.disabled = false; }
});

let tutorialReturnScreen = 'menu';
const tutorialController = new TutorialController({
    onExit: () => showAppScreen(tutorialReturnScreen)
});
document.getElementById('tutorial-menu-btn').addEventListener('click', () => {
    tutorialReturnScreen = appState.screen === 'guide' ? 'guide' : 'menu';
    rulesPanel.hidden = true;
    showAppScreen('menu');
    menuScreen.hidden = true;
    tutorialController.open();
});

resultMenuBtn.addEventListener('click', () => { audio.play('resume'); isPaused = false; showAppScreen('menu'); });
resultRematchBtn.addEventListener('click', () => {
    if (!activeMatchConfig) return;
    audio.play('growth');
    lastResultTopologySnapshot = null;
    lastResultQuickSnapshot = null;
    beginNewMatch(activeMatchConfig, { areaCount: mapAreaCount, seed: generationSeed },
        matchLifecycle.current?.config?.clock ?? null, activeModeConfig);
});

function beginCampaignItemTargeting(itemId) {
    if (activeModeConfig?.modeId !== 'campaign' || gamePhase !== 'playing' ||
        isPaused || isAnimating || isAIThinking || isAIPlayer(game.currentTurn)) return;
    const definition = CAMPAIGN_ITEM_UI.find(item => item.id === itemId);
    if (!definition || ['fragment', 'accelerate'].includes(itemId)) return;
    campaignItemTargeting = { itemId, targetNodeId: null, selectedAreaIds: [] };
    selectedNodeId = null;
    setCampaignItemStatus('请在地图上选择《' + definition.name + '》的目标。', 'info');
    renderGame();
    updateUI();
}

function cancelCampaignItemTargeting() {
    if (!campaignItemTargeting) return;
    campaignItemTargeting = null;
    setCampaignItemStatus('已取消道具部署。', 'info');
    renderGame();
    updateUI();
}

function handleCampaignItemMapTarget(areaId, clickedNode) {
    if (!campaignItemTargeting) return;
    const itemId = campaignItemTargeting.itemId;
    const snapshot = ruleset.getTacticalSnapshot(game);
    if (itemId === 'thorn' || itemId === 'seal') {
        if (!clickedNode) {
            setCampaignItemStatus('请直接点击地图上的节点，而不是区域空白处。', 'warning');
            updateUI();
            return;
        }
        if (itemId === 'thorn') {
            if (clickedNode.owner !== game.currentTurn) {
                setCampaignItemStatus('《荆棘》只能附着于己方节点。', 'warning');
                updateUI();
                return;
            }
            if (snapshot.nodeItems[clickedNode.id]) {
                setCampaignItemStatus('该节点已经占用长期道具槽位。', 'warning');
                updateUI();
                return;
            }
        } else {
            if (clickedNode.owner === game.currentTurn) {
                setCampaignItemStatus('《封印》必须指定敌方节点。', 'warning');
                updateUI();
                return;
            }
            if (snapshot.sealedNodes[clickedNode.id]) {
                setCampaignItemStatus('该节点当前已经处于封印状态。', 'warning');
                updateUI();
                return;
            }
        }
        campaignItemTargeting.targetNodeId = clickedNode.id;
        setCampaignItemStatus('已选择节点 #' + clickedNode.id + '。确认后立即生效，不会改变回合。', 'info');
    } else if (itemId === 'ambush') {
        if (game.getAliveNodes().some(node => node.areaId === areaId)) {
            setCampaignItemStatus('《伏击》只能布置在没有存活节点的空区域。', 'warning');
            updateUI();
            return;
        }
        if (snapshot.traps[areaId]) {
            setCampaignItemStatus('该区域已经存在陷阱。', 'warning');
            updateUI();
            return;
        }
        campaignItemTargeting.selectedAreaIds = [areaId];
        setCampaignItemStatus('已选择空区域 #' + areaId + '。陷阱触发一次后自动消耗。', 'info');
    } else if (itemId === 'forbidden-zone') {
        const existingBlock = snapshot.areaEffects.some(effect =>
            effect.areaIds.includes(areaId) && effect.effects?.growthBlockedFor?.length
        );
        if (existingBlock) {
            setCampaignItemStatus('该区域已经受到禁止生长效果影响，不能重复覆盖。', 'warning');
            updateUI();
            return;
        }
        campaignItemTargeting.selectedAreaIds =
            campaignItemTargeting.selectedAreaIds[0] === areaId ? [] : [areaId];
        setCampaignItemStatus(campaignItemTargeting.selectedAreaIds.length
            ? '已选择区域 #' + areaId + '。确认后双方都无法在该区域新生长。'
            : '已取消区域选择，请重新指定禁区范围。', 'info');
    }
    renderGame();
    updateUI();
}

function confirmCampaignItemUse() {
    if (!campaignItemTargeting || activeModeConfig?.modeId !== 'campaign') return;
    const pending = campaignItemTargeting;
    const config = ruleset.getTacticalConfig();
    const result = ruleset.useItem({
        itemId: pending.itemId,
        owner: game.currentTurn,
        gameState: game,
        targetNodeId: pending.targetNodeId,
        targetAreaIds: pending.selectedAreaIds,
        cost: config.itemCosts[pending.itemId],
        expiresAfterRounds: config.forbiddenZoneDurationRounds
    });
    if (!result.ok) {
        setCampaignItemStatus(result.reason, 'warning');
        showFeedback('道具未能使用：' + result.reason, 'warning');
        updateUI();
        return;
    }
    const itemName = CAMPAIGN_ITEM_UI.find(item => item.id === pending.itemId)?.name || pending.itemId;
    campaignItemTargeting = null;
    selectedNodeId = null;
    setCampaignItemStatus('《' + itemName + '》已部署 · 消耗 ' + result.cost + ' 点源质。回合未改变。', 'success');
    renderGame();
    updateUI();
    showFeedback('《' + itemName + '》部署成功，消耗 ' + result.cost + ' 点源质；当前回合保持不变。', 'success', 2600);
}

document.querySelectorAll('[data-campaign-item]').forEach(button => {
    button.addEventListener('click', () => {
        const itemId = button.dataset.campaignItem;
        if (campaignItemTargeting?.itemId === itemId) cancelCampaignItemTargeting();
        else beginCampaignItemTargeting(itemId);
    });
});
document.getElementById('campaign-item-cancel')?.addEventListener('click', cancelCampaignItemTargeting);
document.getElementById('campaign-item-confirm')?.addEventListener('click', confirmCampaignItemUse);
document.getElementById('campaign-world-events')?.addEventListener('click', event => {
    const button = event.target.closest('[data-campaign-world-action]');
    if (!button || activeModeConfig?.modeId !== 'campaign' || !game || game.isGameOver) return;
    const eventId = Number(button.dataset.eventId);
    if (!Number.isSafeInteger(eventId)) return;
    const options = { eventId, side: game.currentTurn, gameState: game };
    const result = button.dataset.campaignWorldAction === 'invest'
        ? ruleset.investEnergyCore(options)
        : ruleset.recoverProbe(options);
    if (!result.ok) {
        showFeedback(result.reason || '世界事件操作失败。', 'warning');
        return;
    }
    if (button.dataset.campaignWorldAction === 'invest') {
        showFeedback('投资成功：消耗 2 点源质，激活进度增加 1。', 'success', 2200);
    } else {
        showFeedback('探测器回收成功：净获得 4 点源质，并获得下一次事件情报。', 'success', 2600);
    }
    updateUI();
    renderGame();
});

// ==========================================
// 画布点击事件
// ==========================================
document.getElementById('gameCanvas').addEventListener('click', (e) => {
    if (!drawer.isLocked) return;
    if (isPaused || isAnimating || isAIThinking) return; 
    const point = drawer.getLogicalPoint(e.clientX, e.clientY);
    if (!point) return;
    const { x, y } = point;

    const clickedAreaId = mapManager.getAreaAtPoint(x, y);
    if (clickedAreaId === null) return;

    // ... 基地选址代码保持不变 ...
    if (gamePhase === 'selectRed') {
        if (activeModeConfig?.modeId === 'single-trunk') {
            const sides = getSingleTrunkBoundarySides(
                mapAreas.find(area => area.id === clickedAreaId), mapManager.width, mapManager.height
            );
            if (sides.length === 0) {
                showFeedback('单干线模式的红方基地必须位于地图边界上。', 'warning');
                return;
            }
        }
        redBaseId = clickedAreaId;
        gamePhase = 'selectBlue';
        drawer.renderMap(mapAreas, redBaseId, null); 
        drawer.renderNodes(ruleset.getPresentationSnapshot(game, selectedNodeId).aliveNodes, selectedNodeId);
        updateUI();
        persistLastMatch();

        // 所有模式统一由玩家先选红方基地，再选蓝方基地；AI 不参与基地选址。
        return;
    }
    if (gamePhase === 'selectBlue') {
        if (activeModeConfig?.modeId === 'single-trunk' &&
            !validateSingleTrunkBaseEdges({
                areas: mapAreas, redBaseId, blueBaseId: clickedAreaId,
                width: mapManager.width, height: mapManager.height
            })) {
            const redSides = getSingleTrunkBoundarySides(
                mapAreas.find(area => area.id === redBaseId), mapManager.width, mapManager.height
            );
            const oppositeLabels = redSides.map(side =>
                getSingleTrunkBoundarySideLabel(getOppositeSingleTrunkBoundarySide(side))
            );
            showFeedback('蓝方基地必须选择红方基地所在边的对边（' +
                oppositeLabels.join(' / ') + '）。', 'warning');
            return;
        }
        // 双人模式走原有的逻辑
        if (clickedAreaId === redBaseId) { showFeedback('该区域已经被红方占领，请选择其他区域。', 'warning'); return; }
        blueBaseId = clickedAreaId;
        if (activeModeConfig?.modeId === 'frontier') {
            ruleset.initializeTerritories(redBaseId, blueBaseId);
        }
        gamePhase = 'playing';
        generateRootNodesInArea(redBaseId, 'red');
        generateRootNodesInArea(blueBaseId, 'blue');
        if (activeModeConfig?.modeId === 'campaign') {
            ruleset.initializeCampaign(game, redBaseId, blueBaseId);
        }
        matchClock?.startTurn(game.currentTurn, { isHuman: !isAIPlayer(game.currentTurn) });
        decisionClock?.startTurn(game.currentTurn);
        matchTracker = MatchTracker.start(game, activeMatchConfig || readSetupConfig());
        matchHistory = MatchHistory.start(captureHistorySnapshot(), {
            rulesetId: matchLifecycle.current?.rulesetId || 'classic',
            rulesetVersion: rulesetRegistry.get(matchLifecycle.current?.rulesetId || 'classic').rulesVersion
        });
        undoManager = activeModeConfig?.modeId === 'campaign'
            ? null
            : new UndoManager({ players: activeMatchConfig?.players || readSetupConfig().players });
        selectedNodeId = null;
        renderGame();
        updateUI();
        persistLastMatch();
        if (isAIPlayer(game.currentTurn)) {
            triggerAITurn();
        }
        return;
    }

    if (game.isGameOver) return;
    const aliveNodes = game.getAliveNodes();
    let clickedNode = null;
    for (let i = aliveNodes.length - 1; i >= 0; i--) {
        const node = aliveNodes[i];
        const dx = node.x - x;
        const dy = node.y - y;
        if ((dx * dx + dy * dy) <= 256) { clickedNode = node; break; }
    }

    if (campaignItemTargeting) {
        handleCampaignItemMapTarget(clickedAreaId, clickedNode);
        return;
    }

    if (activeModeConfig?.modeId === 'quick' && quickActionMode === 'cut-edge') {
        if (!clickedNode || clickedNode.owner === game.currentTurn) {
            showFeedback('请点击敌方边的子节点；根节点直接连接边不可切断。', 'warning');
            return;
        }
        const parent = game.getNode(clickedNode.parentId);
        if (!parent || parent.isRoot) {
            showFeedback('该边与敌方根节点直接相连，不能切断。', 'warning');
            return;
        }
        performQuickNonGrowthAction('cut-edge', { parentId: parent.id, childId: clickedNode.id });
        return;
    }

    // A highlighted enemy-occupied area is a valid attack destination.
    // Clicking the enemy node itself must therefore fall through to target-area handling.
    if (clickedNode && clickedNode.owner !== game.currentTurn &&
        selectedNodeId !== null && legalAreaIds.has(clickedNode.areaId)) {
        clickedNode = null;
    }

    if (clickedNode) {
        // 1. 所有拦截判断：利用卫语句提前阻断非法操作

        // 1.1 如果是对方的节点，直接拦截
        if (clickedNode.owner !== game.currentTurn) {
            showFeedback('这是对手的节点，不能作为生长起点。', 'warning');
            selectedNodeId = null;
            renderGame();
            updateUI();
            return;
        }

        // 1.2 如果是处于冻结状态的节点，直接拦截
        if (clickedNode.isFrozen) {
            showFeedback('该节点本回合处于冻结状态，无法作为生长起点。', 'warning');
            selectedNodeId = null;
            renderGame();
            updateUI();
            return;
        }

        // 1.3 如果是已有子节点的根节点，直接拦截
        if (clickedNode.isRoot && (clickedNode.childrenIds.length > 0 ||
            (!ruleset.allowRootRegrowth && clickedNode.hasUsedRootGrowth))) {
            showFeedback('根节点不能作为分叉点再次生长。', 'warning');
            selectedNodeId = null;
            renderGame();
            updateUI();
            return;
        }

        // 2. 核心选中逻辑：通过所有拦截后，执行选中
        selectedNodeId = clickedNode.id;
        showFeedback(`已选中节点 #${clickedNode.id}，请选择高亮区域。`, 'info', 1500);
        console.log(`已选中父节点 ID: ${selectedNodeId}`);
        renderGame();
        updateUI();
        return;
    }

    if (selectedNodeId === null) {
        showFeedback('请先选择一个可生长的己方节点。', 'warning');
        return;
    }

    if (matchClock && !matchClock.refresh()) return;
    const owner = game.currentTurn;
    const ownBaseId = owner === 'red' ? redBaseId : blueBaseId;
    const enemyBaseId = owner === 'red' ? blueBaseId : redBaseId;
    const beforeActionSnapshot = captureHistorySnapshot();
    const growthResult = ruleset.executeGrowthAction({
        gameState: game,
        mapAreas,
        parentNodeId: selectedNodeId,
        targetAreaId: clickedAreaId,
        owner,
        ownBaseId,
        enemyBaseId
    });
    if (!growthResult.ok) {
        showFeedback(`无法生长：${growthResult.reason}`, 'warning');
        return;
    }

    const newNode = growthResult.node;
    console.log(`【生长成功】父节点 ID: ${growthResult.action.parentNodeId}，新节点 ID: ${newNode.id}，位于区域 ${clickedAreaId}`);
    processSuccessfulGrowth(newNode, owner, beforeActionSnapshot, growthResult.action);
});

pauseBtn.addEventListener('click', () => {
    if (gamePhase !== 'playing' || game.isGameOver || isAnimating || isAIThinking) return;
    isPaused = !isPaused;
    campaignItemTargeting = null;
    setCampaignItemStatus('道具部署已取消。', 'info');
    if (isPaused) {
        matchClock?.pause();
        decisionClock?.pause();
    } else if (pendingDecisionTimeoutSide) {
        const expiredSide = pendingDecisionTimeoutSide;
        pendingDecisionTimeoutSide = null;
        matchClock?.resume();
        handleDecisionTimeout(expiredSide);
    } else {
        matchClock?.resume();
        decisionClock?.resume();
    }
    audio.play(isPaused ? 'pause' : 'resume');
    selectedNodeId = null; updateUI(); renderGame();
    if (!isPaused && isAIPlayer(game.currentTurn)) triggerAITurn();
    persistLastMatch();
});
restartBtn.addEventListener('click', () => {
    if (isAnimating || isAIThinking || !confirm('重新开始将结束当前对局并生成新地图，是否继续？')) return;
    beginNewMatch(activeMatchConfig, { areaCount: mapAreaCount, seed: generationSeed },
        matchLifecycle.current?.config?.clock ?? null, activeModeConfig);
});
menuBtn.addEventListener('click', () => {
    const message = modeRegistry.get(activeModeConfig.modeId).capabilities.persistence
        ? '返回主菜单？当前对局会自动保存，可从主菜单继续。'
        : '返回主菜单？当前对局不会自动保存。';
    if (isAnimating || isAIThinking || !confirm(message)) return;
    if (matchClock) {
        matchClock.pause();
        decisionClock?.pause();
        isPaused = true;
        persistLastMatch();
    } else {
        isPaused = false;
    }
    selectedNodeId = null;
    showAppScreen('menu');
});
document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (campaignItemTargeting) {
        cancelCampaignItemTargeting();
        return;
    }
    if (!gameScreen.hidden && pauseBtn && !pauseBtn.disabled) pauseBtn.click();
});

function toggleAudioMute() {
    settingsManager.set('soundEnabled', !settingsManager.get('soundEnabled'));
    if (audio.muted) audio.stopAll();
    syncAudioControls();
    if (!audio.muted) { audio.unlock().then(() => audio.play('resume')); }
}
function updateAudioVolume(event) {
    settingsManager.set('soundVolume', Number(event.target.value));
    syncAudioControls();
}
audioMuteBtn?.addEventListener('click', toggleAudioMute);
replayAudioMuteBtn?.addEventListener('click', toggleAudioMute);
audioVolume?.addEventListener('input', updateAudioVolume);
replayAudioVolume?.addEventListener('input', updateAudioVolume);

for (const [button, side] of [[undoRedBtn, 'red'], [undoBlueBtn, 'blue'], [undoPlayerBtn, null], [resultUndoRedBtn, 'red'], [resultUndoBlueBtn, 'blue'], [resultUndoPlayerBtn, null]]) {
    button?.addEventListener('click', () => {
        if (!undoMatchAction(side || 'red')) {
            showFeedback('当前无法悔棋：请检查行动记录、冷却状态或对局状态。', 'warning');
        } else if (button === resultUndoRedBtn || button === resultUndoBlueBtn || button === resultUndoPlayerBtn) {
            audio.play('pause');
        }
    });
}

endTurnBtn.addEventListener('click', () => {
    if (isPaused || game.isGameOver || gamePhase !== 'playing' || isAnimating || isAIThinking) return;
    selectedNodeId = null;
    // 所有跳过回合入口统一处理解冻、切换回合及 AI 触发。
    performSkipTurn();
});

function refreshLegalAreaHighlights() {
    const view = ruleset.getPresentationSnapshot(game, selectedNodeId);
    legalAreaIds = new Set();

    // The preview is for the human player's current action only. In PVE,
    // never expose the AI's legal destinations while it is thinking or acting.
    if (gamePhase !== 'playing' || view.isGameOver || isAnimating || isAIThinking ||
        (isAIPlayer(view.currentTurn)) || selectedNodeId === null) {
        return;
    }

    const parentNode = view.selectedNode;
    if (!parentNode || parentNode.isDestroyed || parentNode.owner !== view.currentTurn) {
        return;
    }

    const ownBaseId = view.currentTurn === 'red' ? redBaseId : blueBaseId;
    const enemyBaseId = view.currentTurn === 'red' ? blueBaseId : redBaseId;
    const areaIds = mapAreas.map(area => area.id);
    legalAreaIds = new Set(ruleset.getLegalGrowthAreas(
        game,
        parentNode,
        areaIds,
        { ownBaseId, enemyBaseId }
    ));
}

function renderGame() {
    const presentation = ruleset.getPresentationSnapshot(game);
    refreshLegalAreaHighlights();
    const isCampaign = activeModeConfig?.modeId === 'campaign';
    const tacticalSnapshot = isCampaign ? ruleset.getTacticalSnapshot(game) : null;
    let mapOverlay = isCampaign ? ruleset.getMapOverlay(game)
        : activeModeConfig?.modeId === 'frontier' ? ruleset.territories : null;
    if (isCampaign && mapOverlay?.worldEvolution) {
        const preview = mapOverlay.worldEvolution.preview;
        const currentSide = presentation.currentTurn;
        const privateAreas = preview?.intelBySide?.[currentSide] || [];
        const forecastAreas = mapOverlay.worldEvolution.privateForecastBySide?.[currentSide]?.candidateAreaIds || [];
        const visibleAreas = preview
            ? (privateAreas.length ? privateAreas : preview.candidateAreaIds || [])
            : forecastAreas;
        mapOverlay = {
            ...mapOverlay,
            worldEvolution: {
                ...mapOverlay.worldEvolution,
                visiblePreviewAreaIds: visibleAreas
            }
        };
    }
    if (isCampaign && campaignItemTargeting && mapOverlay) {
        mapOverlay = {
            ...mapOverlay,
            tactical: {
                ...mapOverlay.tactical,
                targeting: {
                    itemId: campaignItemTargeting.itemId,
                    selectedAreaIds: [...campaignItemTargeting.selectedAreaIds]
                }
            }
        };
    }
    drawer.renderMap(
        mapAreas, redBaseId, blueBaseId, mapManager.shortEdges || [],
        legalAreaIds, hoverAreaId, aiTargetAreaId, mapOverlay, mapManager.portals,
        activeModeConfig?.modeId === 'quick' ? presentation.quick : null,
        presentation?.currentTurn ?? null
    );
    drawer.renderNodes(
        presentation.aliveNodes, selectedNodeId, dyingNodes,
        mapManager.portals, presentation?.animationState || null, presentation?.combatStates || null,
        tacticalSnapshot, campaignItemTargeting, presentation?.animationStates || null, hoverNodeId,
        activeModeConfig?.modeId === 'quick' ? presentation.quick : null,
        presentation.currentTurn
    );
    renderCampaignHUD();
    renderQuickHUD();
    persistLastMatch();
}
// Expose a lightweight startup diagnostic after the game module and UI event
// handlers have initialized. The desktop smoke test uses this without touching
// gameplay state or requiring a test-only code path.
const canvasContainer = document.getElementById('canvas-container');
const gameCanvas = document.getElementById('gameCanvas');
const viewportModeHint = document.getElementById('viewport-mode-hint');
let zoomAnchorX = 0;
let zoomAnchorY = 0;
let suppressNextCanvasClick = false;

function updateZoomUI() {
    if (zoomLevel) zoomLevel.textContent = `${Math.round(drawer.zoom * 100)}%`;
    if (zoomOutBtn) zoomOutBtn.disabled = drawer.zoom <= 0.5;
    if (zoomInBtn) zoomInBtn.disabled = drawer.zoom >= 2;
}
function updateViewportModeUI() {
    if (!viewportModeBtn) return;
    viewportModeBtn.textContent = drawer.isLocked ? '解锁地图' : '锁定地图';
    viewportModeBtn.setAttribute('aria-pressed', String(!drawer.isLocked));
    viewportModeBtn.setAttribute('aria-label', drawer.isLocked ? '解锁地图并启用拖动浏览' : '锁定地图并恢复游戏操作');
    if (canvasContainer) {
        canvasContainer.dataset.viewportMode = drawer.mode;
        canvasContainer.setAttribute('aria-describedby', 'viewport-mode-hint');
    }
    if (gameScreen) gameScreen.dataset.viewportMode = drawer.mode;
    if (viewportModeHint) viewportModeHint.textContent = drawer.isLocked
        ? '锁定状态：点击地图进行游戏操作；按住鼠标中键临时平移'
        : '解锁状态：按住鼠标左键拖动地图；也可使用中键或空格 + 左键平移';
}
function fitGameCanvas() {
    if (!canvasContainer || gameScreen.hidden) return;
    drawer.fitToContainer(canvasContainer);
    updateZoomUI();
}
function resetMapViewport(recalculateFit = false) {
    if (recalculateFit) fitGameCanvas();
    drawer.resetViewport();
    updateZoomUI();
}
function setViewportMode(mode) {
    finishPanGesture();
    drawer.setMode(mode);
    updateViewportModeUI();
    gameCanvas.classList.remove('is-panning');
}
zoomOutBtn.addEventListener('click', () => { drawer.setZoom(drawer.zoom - 0.1, zoomAnchorX, zoomAnchorY); updateZoomUI(); });
zoomInBtn.addEventListener('click', () => { drawer.setZoom(drawer.zoom + 0.1, zoomAnchorX, zoomAnchorY); updateZoomUI(); });
fitMapBtn.addEventListener('click', () => {
    drawer.fitMapToContainer(canvasContainer);
    updateZoomUI();
});
resetViewportBtn.addEventListener('click', () => resetMapViewport(false));
viewportModeBtn.addEventListener('click', () => setViewportMode(drawer.isLocked ? 'unlocked' : 'locked'));

for (const control of [pauseBtn, saveBtn, loadBtn, restartBtn, menuBtn, endTurnBtn]) {
    control?.addEventListener('click', event => {
        if (!drawer.isLocked) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, true);
}

gameCanvas.addEventListener('mousemove', event => {
    if (!drawer.isLocked || isPaused || isAnimating || isAIThinking || gamePhase !== 'playing') {
        if (hoverAreaId !== null || hoverNodeId !== null) { hoverAreaId = null; hoverNodeId = null; syncNodeHoverPanels(null); renderGame(); updateUI(); }
        return;
    }
    const point = drawer.getLogicalPoint(event.clientX, event.clientY);
    const areaId = point && selectedNodeId !== null ? mapManager.getAreaAtPoint(point.x, point.y) : null;
    const nextArea = areaId !== null && legalAreaIds.has(areaId) ? areaId : null;
    const nextNode = point ? game.getAliveNodes().find(node => Math.hypot(node.x-point.x,node.y-point.y) <= 20)?.id ?? null : null;
    if (nextArea !== hoverAreaId || nextNode !== hoverNodeId) {
        hoverAreaId = nextArea; hoverNodeId = nextNode; syncNodeHoverPanels(nextNode); renderGame(); updateUI();
    }
});
gameCanvas.addEventListener('mouseleave', () => {
    if (hoverAreaId !== null || hoverNodeId !== null) { hoverAreaId = null; hoverNodeId = null; syncNodeHoverPanels(null); renderGame(); updateUI(); }
});
function syncNodeHoverPanels(nodeId) {
    for (const element of document.querySelectorAll('[data-node-id]')) {
        const linkedIds = (element.dataset.nodeIds || element.dataset.nodeId || '').split(',').filter(Boolean);
        element.classList.toggle('is-node-linked-hover', nodeId !== null && linkedIds.includes(String(nodeId)));
    }
}

function updateZoomAnchor(clientX, clientY) {
    if (!canvasContainer) return;
    const rect = canvasContainer.getBoundingClientRect();
    zoomAnchorX = clientX - (rect.left + rect.width / 2);
    zoomAnchorY = clientY - (rect.top + rect.height / 2);
}
function isKeyboardTextTarget(target) {
    return Boolean(target?.closest?.('input, textarea, select, button, a, [role="button"], [contenteditable="true"], [role="textbox"]'));
}
document.addEventListener('keydown', event => {
    if (event.code !== 'Space' || event.repeat || isKeyboardTextTarget(event.target) || (gameScreen.hidden && replayScreen.hidden)) return;
    spacePanActive = true;
    gameCanvas.classList.add('is-pan-mode');
    document.getElementById('replayCanvas')?.classList.add('is-pan-mode');
    if (!isKeyboardTextTarget(event.target)) event.preventDefault();
});
document.addEventListener('keyup', event => {
    if (event.code !== 'Space') return;
    spacePanActive = false;
    gameCanvas.classList.toggle('is-pan-mode', !drawer.isLocked);
    document.getElementById('replayCanvas')?.classList.remove('is-pan-mode');
});
window.addEventListener('blur', () => {
    spacePanActive = false;
    if (gameCanvas) gameCanvas.classList.toggle('is-pan-mode', !drawer.isLocked);
    document.getElementById('replayCanvas')?.classList.remove('is-pan-mode');
    finishPanGesture();
    finishReplayPanGesture();
});
gameCanvas.addEventListener('contextmenu', event => {
    if (event.button === 1 || !drawer.isLocked || spacePanActive) event.preventDefault();
});
gameCanvas.addEventListener('wheel', event => {
    if (!canvasContainer || gameScreen.hidden) return;
    event.preventDefault();
    updateZoomAnchor(event.clientX, event.clientY);
    const factor = Math.exp(-event.deltaY * 0.0015);
    drawer.setZoom(drawer.zoom * factor, zoomAnchorX, zoomAnchorY);
    updateZoomUI();
}, { passive: false });
gameCanvas.addEventListener('pointerdown', event => {
    if (!isMapPanStart(event, { locked: drawer.isLocked, spacePanActive, allowUnlockedDrag: true }) || !canvasContainer) return;
    event.preventDefault();
    panGesture = createMapPanGesture(event, drawer.offsetX, drawer.offsetY, { suppressClick: true });
    try { gameCanvas.setPointerCapture(event.pointerId); } catch { finishPanGesture(); return; }
    gameCanvas.classList.add('is-panning');
});
gameCanvas.addEventListener('pointermove', event => {
    updateZoomAnchor(event.clientX, event.clientY);
    const delta = updateMapPanGesture(panGesture, event);
    if (!delta) return;
    if (delta.moved) {
        event.preventDefault();
        drawer.setPan(panGesture.originX + delta.dx, panGesture.originY + delta.dy);
    }
});
function finishPanGesture(event) {
    if (!matchesMapPanPointer(panGesture, event)) return;
    const moved = panGesture.moved;
    const suppressClick = panGesture.suppressClick;
    panGesture = null;
    gameCanvas.classList.toggle('is-pan-mode', !drawer.isLocked || spacePanActive);
    gameCanvas.classList.remove('is-panning');
    if (moved || suppressClick) {
        suppressNextCanvasClick = true;
        window.setTimeout(() => { suppressNextCanvasClick = false; }, 0);
    }
}
gameCanvas.addEventListener('pointerup', finishPanGesture);
gameCanvas.addEventListener('pointercancel', finishPanGesture);
gameCanvas.addEventListener('lostpointercapture', finishPanGesture);
gameCanvas.addEventListener('auxclick', event => { if (event.button === 1) event.preventDefault(); });
gameCanvas.addEventListener('click', event => {
    if (!drawer.isLocked || suppressNextCanvasClick) {
        event.stopImmediatePropagation();
        event.preventDefault();
    }
}, true);

const replayCanvas = document.getElementById('replayCanvas');
const replayCanvasContainer = document.getElementById('replay-canvas-container');
function updateReplayZoomUI() {
    const level = document.getElementById('replay-zoom-level');
    const zoomOut = document.getElementById('replay-zoom-out-btn');
    const zoomIn = document.getElementById('replay-zoom-in-btn');
    if (level) level.textContent = `${Math.round(replayDrawer.zoom * 100)}%`;
    if (zoomOut) zoomOut.disabled = replayDrawer.zoom <= 0.5;
    if (zoomIn) zoomIn.disabled = replayDrawer.zoom >= 2;
}
function resetReplayViewport(recalculateFit = false) {
    if (recalculateFit) fitReplayCanvas();
    replayDrawer.resetViewport();
    updateReplayZoomUI();
}
document.getElementById('replay-zoom-out-btn')?.addEventListener('click', () => {
    replayDrawer.setZoom(replayDrawer.zoom - 0.1);
    updateReplayZoomUI();
});
document.getElementById('replay-zoom-in-btn')?.addEventListener('click', () => {
    replayDrawer.setZoom(replayDrawer.zoom + 0.1);
    updateReplayZoomUI();
});
document.getElementById('replay-fit-map-btn')?.addEventListener('click', () => {
    replayDrawer.fitMapToContainer(replayCanvasContainer);
    updateReplayZoomUI();
});
document.getElementById('replay-reset-viewport-btn')?.addEventListener('click', () => resetReplayViewport(false));
replayCanvas?.addEventListener('wheel', event => {
    if (!replayCanvasContainer || replayScreen.hidden) return;
    event.preventDefault();
    const rect = replayCanvasContainer.getBoundingClientRect();
    const anchorX = event.clientX - (rect.left + rect.width / 2);
    const anchorY = event.clientY - (rect.top + rect.height / 2);
    replayDrawer.setZoom(replayDrawer.zoom * Math.exp(-event.deltaY * 0.0015), anchorX, anchorY);
    updateReplayZoomUI();
}, { passive: false });
replayCanvas?.addEventListener('contextmenu', event => {
    if (event.button === 1 || spacePanActive) event.preventDefault();
});
replayCanvas?.addEventListener('pointerdown', event => {
    if (!isMapPanStart(event, { locked: true, spacePanActive, allowUnlockedDrag: false }) || !replayCanvasContainer) return;
    event.preventDefault();
    replayPanGesture = createMapPanGesture(event, replayDrawer.offsetX, replayDrawer.offsetY);
    try { replayCanvas.setPointerCapture(event.pointerId); } catch { finishReplayPanGesture(); return; }
    replayCanvas.classList.add('is-panning');
});
replayCanvas?.addEventListener('pointermove', event => {
    const delta = updateMapPanGesture(replayPanGesture, event);
    if (!delta) return;
    if (delta.moved) {
        event.preventDefault();
        replayDrawer.setPan(replayPanGesture.originX + delta.dx, replayPanGesture.originY + delta.dy);
    }
});
function finishReplayPanGesture(event) {
    if (!matchesMapPanPointer(replayPanGesture, event)) return;
    replayPanGesture = null;
    replayCanvas?.classList.remove('is-panning');
}
replayCanvas?.addEventListener('pointerup', finishReplayPanGesture);
replayCanvas?.addEventListener('pointercancel', finishReplayPanGesture);
replayCanvas?.addEventListener('lostpointercapture', finishReplayPanGesture);
replayCanvas?.addEventListener('auxclick', event => { if (event.button === 1) event.preventDefault(); });
updateReplayZoomUI();

if ('ResizeObserver' in window && replayCanvasContainer) {
    const replayCanvasResizeObserver = new ResizeObserver(() => {
        if (replayPanGesture) finishReplayPanGesture();
        fitReplayCanvas();
    });
    replayCanvasResizeObserver.observe(replayCanvasContainer);
}
if ('ResizeObserver' in window && canvasContainer) {
    const canvasResizeObserver = new ResizeObserver(() => {
        if (panGesture) finishPanGesture();
        fitGameCanvas();
        if (!gameScreen.hidden && mapAreas.length) renderGame();
    });
    canvasResizeObserver.observe(canvasContainer);
} else {
    window.addEventListener('resize', () => {
        if (panGesture) finishPanGesture();
        if (replayPanGesture) finishReplayPanGesture();
        fitGameCanvas();
        if (!gameScreen.hidden && mapAreas.length) renderGame();
        if (!replayScreen.hidden && replaySession) fitReplayCanvas();
    });
}
updateViewportModeUI();
updateZoomUI();
/**
 * Narrow application adapter consumed by the lobby. It deliberately exposes
 * existing setup, lifecycle, persistence and navigation services rather than
 * duplicating their rules in the presentation layer.
 */
const LOBBY_FORM_FIELD_IDS = Object.freeze([
    'mode-select','red-control-select','red-difficulty-select','blue-control-select','blue-difficulty-select',
    'area-count-input','generation-seed-input','max-fortresses-select',
    'campaign-cost-thorn','campaign-cost-forbidden-zone','campaign-cost-ambush','campaign-cost-seal',
    'campaign-zone-duration','campaign-phase-awakening','campaign-phase-active','campaign-phase-turmoil',
    'campaign-event-chance-awakening','campaign-event-chance-active','campaign-event-chance-turmoil',
    'clock-enabled-input','clock-preset-select','clock-initial-minutes','clock-initial-seconds','clock-increment-seconds'
]);
function getLobbyFormState() {
    const state = {};
    for (const id of LOBBY_FORM_FIELD_IDS) {
        const element = document.getElementById(id);
        if (!element) continue;
        state[id] = element.type === 'checkbox' ? element.checked : element.value;
    }
    return state;
}
function applyLobbyFormState(state = {}) {
    for (const [id, value] of Object.entries(state)) {
        const element = document.getElementById(id);
        if (!element) continue;
        if (element.type === 'checkbox') element.checked = Boolean(value);
        else if (value !== undefined && value !== null) element.value = String(value);
    }
    syncModeSetupFields();
    syncPlayerSetupFields();
    syncClockSetupFields();
    renderSetupLiveSummary();
    return getLobbyFormState();
}
function getLobbyRecentSaveSummary() {
    if (!hasRecoverableMatch()) return null;
    try {
        const data = JSON.parse(localStorage.getItem(LAST_MATCH_KEY) || 'null');
        const mode = modeRegistry.get(data.modeId);
        if (mode.capabilities.persistence !== true) return null;
        const nodes = Array.isArray(data.gameState?.nodes) ? data.gameState.nodes : [];
        const alive = nodes.filter(node => !node.isDestroyed);
        return {
            modeId: mode.id,
            modeName: mode.name,
            gamePhase: data.gamePhase,
            areaCount: Number.isInteger(data.areaCount) ? data.areaCount : data.mapSeeds.length,
            actionCount: Array.isArray(data.matchHistory?.actions) ? data.matchHistory.actions.length : 0,
            nodeCounts: {
                red: alive.filter(node => node.owner === 'red').length,
                blue: alive.filter(node => node.owner === 'blue').length
            },
            capabilities: { replay: mode.capabilities.replay === true },
            territorySummary: data.rulesetConfig?.territories
                ? `领土 红 ${data.rulesetConfig.territories.redTerritory?.length || 0} / 蓝 ${data.rulesetConfig.territories.blueTerritory?.length || 0}`
                : '',
            cameraTarget: getTopologyBoundsCenter(alive,data.mapDimensions||{width:1800,height:1200}),
            preview: {
                dimensions: data.mapDimensions || { width: 1800, height: 1200 },
                nodes: nodes.map(node => ({
                    id: node.id, parentId: node.parentId, owner: node.owner,
                    x: node.x, y: node.y, isRoot: node.isRoot, isDestroyed: node.isDestroyed
                }))
            }
        };
    } catch { return null; }
}
function validateLobbyMatch() {
    const matchConfig = readSetupConfig();
    const mapConfig = readMapSetupConfig();
    const modeConfig = readModeSetupConfig(mapConfig.areaCount);
    const mode = modeRegistry.get(modeConfig.modeId);
    const clockConfig = mode.id === 'frontier' ? FRONTIER_CLOCK_CONFIG
        : mode.capabilities.clock ? readClockSetupConfig() : null;
    return Object.freeze({ matchConfig, mapConfig, modeConfig, clockConfig });
}
function openLobbyRecentReplay() {
    const data = JSON.parse(localStorage.getItem(LAST_MATCH_KEY) || 'null');
    if (!data || !modeRegistry.get(data.modeId).capabilities.replay) throw new Error('最近对局没有可用的回放记录。');
    openReplayFromSave(data, '最近一次对局');
    showAppScreen('replay');
    return true;
}
window.TreeGrowApp = Object.freeze({
    getAvailableModes: () => modeRegistry.list().map(mode => ({
        id: mode.id, name: mode.name, rulesetId: mode.rulesetId, aiProviderId: mode.aiProviderId || null,
        capabilities: mode.capabilities,
        description: MODE_PRESENTATION[mode.id]?.description || '',
        difficultyLevels: DIFFICULTY_LEVELS.map(value => ({
            value, label: getDifficultyLabel(value), depth: getDifficultyProfile(value).maxDepth
        }))
    })),
    getFormState: getLobbyFormState,
    applyFormState: applyLobbyFormState,
    setMode: modeId => {
        if (!modeRegistry.has(modeId)) throw new RangeError('未知游戏模式：' + modeId);
        modeSelect.value = modeId; syncModeSetupFields(); return modeId;
    },
    syncModeFields: syncModeSetupFields,
    syncPlayerFields: syncPlayerSetupFields,
    syncClockFields: syncClockSetupFields,
    validateNewMatch: validateLobbyMatch,
    startNewMatch: config => {
        const previousContext = matchLifecycle.current;
        try {
            return beginNewMatch(config.matchConfig, config.mapConfig, config.clockConfig, config.modeConfig, { deferNavigation: true });
        } catch (error) {
            if (matchLifecycle.current && matchLifecycle.current !== previousContext) {
                try { matchLifecycle.dispose(); } catch (cleanupError) { console.error('清理未完成的新对局失败：', cleanupError); }
                if (appState.screen === 'game') { appState.returnToMenu(); showAppScreen('menu'); }
            }
            throw error;
        }
    },
    enterGame: () => showAppScreen('game'),
    cancelPreparedMatch: () => {
        matchLifecycle.dispose();
        appState.returnToMenu();
        showAppScreen('menu');
    },
    resumeMatch: (cameraTarget = null) => {
        const data = JSON.parse(localStorage.getItem(LAST_MATCH_KEY) || 'null');
        if (!data || !hasRecoverableMatch()) throw new Error('没有可恢复的最近对局。');
        const previousContext = matchLifecycle.current;
        try {
            applyLoadedGameData(data, '最近一次对局');
            if(cameraTarget&&Number.isFinite(cameraTarget.x)&&Number.isFinite(cameraTarget.y))requestAnimationFrame(()=>{const width=drawer.logicalWidth||1800,height=drawer.logicalHeight||1200,fit=drawer.fitSize;if(!fit)return;drawer.setPan((.5-cameraTarget.x/width)*fit.width*drawer.zoom,(.5-cameraTarget.y/height)*fit.height*drawer.zoom);updateZoomUI();});
            return true;
        } catch (error) {
            if (matchLifecycle.current && matchLifecycle.current !== previousContext) {
                try { matchLifecycle.dispose(); } catch (cleanupError) { console.error('清理未完成的读档上下文失败：', cleanupError); }
                appState.returnToMenu();
                showAppScreen('menu');
            }
            throw error;
        }
    },
    openRecentReplay: openLobbyRecentReplay,
    getRecentSaveSummary: getLobbyRecentSaveSummary,
    openLibrary,
    openGuide: () => { appState.openGuide(); showAppScreen('guide'); },
    openAbout: () => { appState.openAbout(); showAppScreen('about'); },
    openSettings,
    openTutorial: () => {
        tutorialReturnScreen = appState.screen === 'guide' ? 'guide' : 'menu';
        rulesPanel.hidden = true;
        showAppScreen('menu');
        menuScreen.hidden = true;
        tutorialController.open();
    },
    getAudioController: () => audio,
    getSetting: key => settingsManager.get(key),
    subscribeSettings: listener => settingsManager.subscribe(listener)
});

document.documentElement.dataset.treeGrowAppReady = 'true';
window.dispatchEvent(new CustomEvent('treegrow:appready'));
document.documentElement.dataset.treeGrowAiWorkerAvailable = String(Boolean(aiWorkerClient?.available));


// Mobile two-finger gestures: one finger remains a normal game click; two
// fingers pan and pinch-zoom the live or replay map.
const gameTouchPoints = new Map();
let gamePinchGesture = null;
let gameTouchGestureSuppressed = false;
gameCanvas.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch') return;
    gameTouchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (gameTouchPoints.size !== 2 || !canvasContainer) return;
    const entries = [...gameTouchPoints.entries()];
    const [a, b] = entries.map(([, point]) => point);
    const rect = canvasContainer.getBoundingClientRect();
    const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    gamePinchGesture = {
        pointerIds: entries.map(([id]) => id),
        startDistance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
        startZoom: drawer.zoom, startOffsetX: drawer.offsetX, startOffsetY: drawer.offsetY,
        startCenter: center,
        anchorX: center.x - (rect.left + rect.width / 2),
        anchorY: center.y - (rect.top + rect.height / 2)
    };
    for (const [id] of entries) { try { gameCanvas.setPointerCapture(id); } catch {} }
    gameTouchGestureSuppressed = true;
    event.preventDefault();
});
gameCanvas.addEventListener('pointermove', event => {
    if (event.pointerType !== 'touch' || !gameTouchPoints.has(event.pointerId)) return;
    gameTouchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!gamePinchGesture?.pointerIds.includes(event.pointerId)) return;
    const points = gamePinchGesture.pointerIds.map(id => gameTouchPoints.get(id));
    if (points.some(point => !point)) return;
    const [a, b] = points, center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const distance = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
    drawer.setPan(gamePinchGesture.startOffsetX, gamePinchGesture.startOffsetY);
    drawer.setZoom(gamePinchGesture.startZoom * distance / gamePinchGesture.startDistance,
        gamePinchGesture.anchorX, gamePinchGesture.anchorY);
    drawer.setPan(drawer.offsetX + center.x - gamePinchGesture.startCenter.x,
        drawer.offsetY + center.y - gamePinchGesture.startCenter.y);
    updateZoomUI();
    event.preventDefault();
});
function finishGameTouchGesture(event) {
    if (event.pointerType !== 'touch' || !gameTouchPoints.has(event.pointerId)) return;
    if (gamePinchGesture?.pointerIds.includes(event.pointerId)) gamePinchGesture = null;
    gameTouchPoints.delete(event.pointerId);
    if (gameTouchPoints.size === 0 && gameTouchGestureSuppressed) {
        suppressNextCanvasClick = true;
        window.setTimeout(() => {
            suppressNextCanvasClick = false;
            gameTouchGestureSuppressed = false;
        }, 0);
    }
}
gameCanvas.addEventListener('pointerup', finishGameTouchGesture);
gameCanvas.addEventListener('pointercancel', finishGameTouchGesture);
gameCanvas.addEventListener('lostpointercapture', finishGameTouchGesture);

const replayTouchPoints = new Map();
let replayPinchGesture = null;
replayCanvas?.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch' || !replayCanvasContainer) return;
    replayTouchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (replayTouchPoints.size !== 2) return;
    const entries = [...replayTouchPoints.entries()];
    const [a, b] = entries.map(([, point]) => point);
    const rect = replayCanvasContainer.getBoundingClientRect();
    const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    replayPinchGesture = {
        pointerIds: entries.map(([id]) => id),
        startDistance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
        startZoom: replayDrawer.zoom, startOffsetX: replayDrawer.offsetX, startOffsetY: replayDrawer.offsetY,
        startCenter: center,
        anchorX: center.x - (rect.left + rect.width / 2),
        anchorY: center.y - (rect.top + rect.height / 2)
    };
    for (const [id] of entries) { try { replayCanvas.setPointerCapture(id); } catch {} }
    event.preventDefault();
});
replayCanvas?.addEventListener('pointermove', event => {
    if (event.pointerType !== 'touch' || !replayTouchPoints.has(event.pointerId)) return;
    replayTouchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!replayPinchGesture?.pointerIds.includes(event.pointerId)) return;
    const points = replayPinchGesture.pointerIds.map(id => replayTouchPoints.get(id));
    if (points.some(point => !point)) return;
    const [a, b] = points, center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const distance = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
    replayDrawer.setPan(replayPinchGesture.startOffsetX, replayPinchGesture.startOffsetY);
    replayDrawer.setZoom(replayPinchGesture.startZoom * distance / replayPinchGesture.startDistance,
        replayPinchGesture.anchorX, replayPinchGesture.anchorY);
    replayDrawer.setPan(replayDrawer.offsetX + center.x - replayPinchGesture.startCenter.x,
        replayDrawer.offsetY + center.y - replayPinchGesture.startCenter.y);
    updateReplayZoomUI();
    event.preventDefault();
});
function finishReplayTouchGesture(event) {
    if (event.pointerType !== 'touch' || !replayTouchPoints.has(event.pointerId)) return;
    replayPinchGesture = null;
    replayTouchPoints.delete(event.pointerId);
}
replayCanvas?.addEventListener('pointerup', finishReplayTouchGesture);
replayCanvas?.addEventListener('pointercancel', finishReplayTouchGesture);
replayCanvas?.addEventListener('lostpointercapture', finishReplayTouchGesture);
