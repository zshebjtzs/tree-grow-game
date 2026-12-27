import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('live status sidebar is explicitly anchored outside the map grid column', async () => {
    const css = await read('../css/style.css');
    assert.match(css, /\.game-workspace>\.match-sidebar-right\{grid-column:5;grid-row:1\}/);
});
test('status HUD has a persisted manual height and accessible resize control', async () => {
    const html = await read('../index.html'), main = await read('../js/main.js');
    const layout = await read('../js/app/LayoutPreferences.js');
    assert.match(html, /id="statusbar-resize-handle"[^>]*aria-orientation="horizontal"/);
    assert.match(main, /applyStatusbarHeight\(layoutPreferences\.get\('statusbarHeight'\)\)/);
    assert.match(main, /document\.getElementById\('game-screen'\)\?\.style\.setProperty/);
    assert.match(main, /ArrowUp', 'ArrowDown/);
    assert.match(layout, /statusbarHeight: 64/);
    assert.match(main, /Math\\.min\\(110, Math\\.round\\(value\\)\\)/);
    assert.match(layout, /Math\\.min\\(110, Math\\.round\\(value\\)\\)/);
});
test('compact live and replay layouts keep sidebars in-flow beside the map', async () => {
    const css = await read('../css/style.css'), main = await read('../js/main.js');
    assert.match(css, /\.game-workspace\[data-layout-mode="compact"\]\{[\s\S]*?grid-template-columns:auto 8px minmax\(0,1fr\) 8px auto/);
    assert.match(css, /\.replay-content\[data-layout-mode="compact"\]\{[\s\S]*?grid-template-columns:auto 8px minmax\(0,1fr\) 8px auto/);
    assert.match(css, /\.game-workspace\[data-layout-mode="compact"\]>.match-sidebar\{[\s\S]*?position:relative/);
    assert.match(css, /\.replay-content\[data-layout-mode="compact"\]>.replay-sidebar\{[\s\S]*?position:relative/);
    assert.match(css, /\.game-workspace\[data-layout-mode="compact"\]>.sidebar-resize-handle\{display:block!important\}/);
    assert.match(css, /\.replay-content\[data-layout-mode="compact"\]>.sidebar-resize-handle\{display:block!important\}/);
    assert.doesNotMatch(css, /position:absolute;z-index:10;top:8px;bottom:8px;width:min\(360px/);
    assert.match(main, /rect\.width < 1040 \|\| rect\.height < 620/);
    assert.match(main, /workspace\.dataset\.layoutMode = nextMode/);
});
test('game and replay canvases support two-pointer pan and pinch zoom', async () => {
    const main = await read('../js/main.js');
    assert.match(main, /gameTouchPoints/);
    assert.match(main, /replayTouchPoints/);
    assert.match(main, /startDistance/);
    assert.match(main, /pointerType !== 'touch'/);
});
test('status HUD is manually sized and capped at 110px', async () => {
    const css = await read('../css/style.css');
    assert.match(css, /max-height:110px/);
    assert.match(css, /max-height:var\(--statusbar-height,64px\)/);
    assert.match(css, /flex-shrink:0/);
});
test('large status HUD preserves a scrollable match workspace', async () => {
    const css = await read('../css/style.css');
    assert.match(css, /\.game-screen\{[\s\S]*?height:auto;min-height:100vh;min-height:100dvh;[\s\S]*?overflow-x:hidden;overflow-y:auto/);
    assert.match(css, /\.game-workspace\{flex:1 0 280px;min-height:280px\}/);
});
