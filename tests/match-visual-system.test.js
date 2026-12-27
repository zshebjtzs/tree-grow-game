import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('live match screen loads its scoped visual system after shared presentation styles', async () => {
    const html = await read('../index.html');
    const lobby = html.indexOf('./css/lobby.css');
    const match = html.indexOf('./css/match.css');
    assert.ok(lobby >= 0 && match > lobby);
});

test('match visual tokens preserve red and blue faction identity in both themes', async () => {
    const css = await read('../css/match.css');
    assert.match(css, /--match-red:\s*#ff6672/);
    assert.match(css, /--match-blue:\s*#73a6ff/);
    assert.match(css, /--tg-map-red:/);
    assert.match(css, /--tg-map-blue:/);
    assert.match(css, /:root\[data-theme="light"\]\s+#game-screen/);
    assert.doesNotMatch(css, /绿方|橙方|--faction-a|--faction-b/);
});

test('mobile match sidebars overlay the map without replacing the existing details controls', async () => {
    const css = await read('../css/match.css');
    assert.match(css, /@media\s*\(max-width:\s*900px\)/);
    assert.match(css, /\.game-workspace\[data-layout-mode="compact"\]\s*>\s*\.match-sidebar\s*\{[\s\S]*?position:\s*absolute/);
    assert.match(css, /\.match-sidebar-left\s*\{\s*left:\s*8px/);
    assert.match(css, /\.match-sidebar-right\s*\{\s*right:\s*8px/);
    assert.match(css, /\.match-sidebar:not\(\[open\]\)/);
    assert.match(css, /\.sidebar-resize-handle\s*\{\s*display:\s*none/);
    assert.match(css, /min-width:\s*44px/);
    assert.match(css, /min-height:\s*44px/);
});

test('CanvasDrawer resolves match-specific map tokens from the owning match screen', async () => {
    const source = await read('../js/renderer/CanvasDrawer.js');
    assert.match(source, /function getMapPalette\(canvas = null\)/);
    assert.match(source, /canvas\?\.closest\?\.\('#game-screen'\)/);
    assert.match(source, /getMapPalette\(this\.canvas\)/);
    assert.match(source, /palette\.atmosphere\[0\]/);
    assert.match(source, /palette\.rimGlow/);
});

test('status HUD defaults to 64px and supports the documented 56-110px range', async () => {
    const layout = await read('../js/app/LayoutPreferences.js');
    const main = await read('../js/main.js');
    const html = await read('../index.html');
    assert.match(layout, /statusbarHeight:\s*64/);
    assert.match(layout, /Math\.min\(110, Math\.round\(value\)\)/);
    assert.match(main, /Math\.min\(110, Math\.round\(value\)\)/);
    assert.match(html, /id="statusbar-resize-handle"[^>]*aria-valuemax="110"/);
});

test('status HUD uses document-wide mouse dragging and touch pointer fallback, then persists the final height', async () => {
    const main = await read('../js/main.js');
    assert.match(main, /addEventListener\('mousedown', event => beginStatusbarResize\(event, false\)\)/);
    assert.match(main, /window\.addEventListener\(pointerMode \? 'pointermove' : 'mousemove', move, \{ capture: true, passive: false \}\)/);
    assert.match(main, /window\.addEventListener\(pointerMode \? 'pointerup' : 'mouseup', finish, true\)/);
    assert.match(main, /window\.addEventListener\('pointercancel', finish, true\)/);
    assert.match(main, /layoutPreferences\.set\('statusbarHeight', appliedHeight\)/);
    assert.match(main, /applyStatusbarHeight\(startHeight \+ startY - moveEvent\.clientY\)/);
    assert.match(main, /getComputedStyle\(gameScreen\)\.getPropertyValue\('--statusbar-height'\)/);
});
test('match event metadata links map hover, side panels and topology metrics', async () => {
    const main = await read('../js/main.js');
    assert.match(main, /event\.eventId/);
    assert.match(main, /dataset\.nodeIds=event\.nodeIds\.join/);
    assert.match(main, /syncNodeHoverPanels\(nextNode\)/);
    assert.match(main, /match-topology-metrics/);
    assert.match(main, /vertices:alive\.length/);
    assert.match(main, /edges:alive\.reduce/);
});
test('map presentation keeps red and blue shape and line encodings distinct', async () => {
    const renderer = await read('../js/renderer/CanvasDrawer.js');
    assert.match(renderer, /const red=node\.owner==='red'/);
    assert.match(renderer, /diamond\(10\)/);
    assert.match(renderer, /circle\(10\)/);
    assert.match(renderer, /factionEncoding && node\.owner === 'red' \? \[5,4\]/);
    assert.match(renderer, /tracePolylineProgress/);
});
test('turn transitions and mobile effect budget reuse the shared presentation layer', async () => {
    const main = await read('../js/main.js');
    const renderer = await read('../js/renderer/CanvasDrawer.js');
    const css = await read('../css/match.css');
    assert.match(main, /presentation\.playTransition/);
    assert.match(renderer, /compactEffects \|\| style === 'A'/);
    assert.match(css, /\.game-header\{backdrop-filter:none\}/);
});

test('node hover links are cleared when a match is reset or undone', async () => {
    const main = await read('../js/main.js');
    assert.match(main, /hoverNodeId = null;\s*syncNodeHoverPanels\(null\);/);
    assert.match(main, /\[aiExplanation,combatExplanation,actionFeedback\]/);
});

test('replay stage two preserves native progress and virtualized action-list hooks', async () => {
    const html = await read('../index.html');
    const main = await read('../js/main.js');
    assert.match(html, /id="replay-progress"[^>]*type="range"/);
    assert.match(html, /id="replay-action-list"/);
    assert.match(html, /id="replay-audio-mute-btn"/);
    assert.match(html, /id="replay-audio-volume"/);
    assert.match(main, /aria-valuetext/);
    assert.match(main, /replayTransition\.run\(replayContent/);
});
test('replay terminal marker stays in the canvas timeline and hidden pages pause redraws', async () => {
    const timeline = await read('../js/replay/ReplayVisualTimeline.js');
    assert.match(timeline, /context\.arc\(w - 5, center, 3\.1/);
    assert.match(timeline, /if \(frame \|\| document\.hidden\) return/);
    assert.match(timeline, /document\.addEventListener\('visibilitychange', handleVisibilityChange\)/);
});
test('replay controls expose accessible icon labels and a staged reduced-motion-safe transition', async () => {
    const html = await read('../index.html');
    const css = await read('../css/replay.css');
    const controller = await read('../js/replay/ReplayTransitionController.js');
    assert.match(html, /aria-label="导入 \.sav 存档"/);
    assert.match(html, /aria-label="回放音效设置"/);
    assert.match(css, /replay-outline-draw/);
    assert.match(css, /replay-panel-enter-left/);
    assert.match(css, /replay-timeline-enter/);
    assert.match(controller, /if \(!root\?\.classList \|\| reducedMotion\) return false/);
});
test('match shell keeps the status HUD as a real resizable flex row at every viewport width', async () => {
    const match = await read('../css/match.css');
    assert.match(match, /#game-screen\.game-screen\s*\{[\s\S]*?height:\s*100dvh[\s\S]*?min-height:\s*0[\s\S]*?overflow:\s*hidden/);
    assert.match(match, /#game-screen \.game-workspace\s*\{\s*flex:\s*1 1 0;\s*min-height:\s*0;/);
    assert.match(match, /#game-screen #statusbar-resize-handle\s*\{[\s\S]*?z-index:\s*20[\s\S]*?pointer-events:\s*auto/);
    assert.match(match, /#game-screen #statusbar-resize-handle\s*\{[\s\S]*?flex:\s*0 0 8px/);
    assert.match(match, /#game-screen #game-status-area\s*\{[\s\S]*?flex:\s*0 0 var\(--statusbar-height, 64px\)[\s\S]*?height:\s*var\(--statusbar-height, 64px\)/);
});


test('match workspace derives node context, adjacency, recent actions and faction summary', async () => {
    const module = await read('../js/app/MatchWorkspaceViewModel.js');
    assert.match(module, /deriveMatchWorkspaceView/);
    assert.match(module, /childrenIds/);
    assert.match(module, /recentActions/);
    assert.match(module, /workspace-node-context/);
});
test('match workspace exposes dismissible persisted fullscreen hint and context modules', async () => {
    const html = await read('../index.html'), main = await read('../js/main.js');
    assert.match(html, /workspace-node-context/);
    assert.match(html, /workspace-event-list/);
    assert.match(html, /workspace-situation/);
    assert.match(html, /fullscreen-tip-dismiss/);
    assert.match(main, /treeGrow:matchFullscreenHintDismissed/);
    assert.match(main, /deriveMatchWorkspaceView/);
});

test('live HUD is grouped by match, action, situation and topology responsibilities', async () => {
    const html = await read('../index.html'), main = await read('../js/main.js');
    for (const group of ['match', 'action', 'situation', 'topology']) {
        assert.match(html, new RegExp('data-hud-group="' + group + '"'));
    }
    assert.match(main, /data-hud-group="topology"/);
});
