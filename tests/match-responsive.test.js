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
    assert.match(layout, /statusbarHeight: 76/);
});
test('compact layouts keep sidebars in the same in-flow side columns', async () => {
    const css = await read('../css/style.css'), main = await read('../js/main.js');
    assert.match(css, /\.game-workspace\[data-layout-mode="compact"\]\{[\s\S]*?grid-template-columns:auto 8px minmax\(0,1fr\) 8px auto/);
    assert.match(css, /\.replay-content\[data-layout-mode="compact"\]\{[\s\S]*?grid-template-columns:auto 8px minmax\(0,1fr\) 8px auto/);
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

test('compact sidebars remain in-flow edge rails and never float over map controls', async () => {
    const css = await read('../css/style.css');
    assert.ok(css.includes('.game-workspace[data-layout-mode="compact"]>.match-sidebar:not([open]){'));
    assert.ok(css.includes('width:44px;height:auto;min-height:0;max-height:none;flex:0 0 44px'));
    assert.ok(css.includes('.game-workspace[data-layout-mode="compact"]>.match-sidebar{\n    position:relative;z-index:auto;top:auto;right:auto;bottom:auto;left:auto;'));
    assert.ok(css.includes('.game-workspace[data-layout-mode="compact"]>.sidebar-resize-handle{display:block!important}'));
    assert.ok(css.includes('.replay-content[data-layout-mode="compact"]>.replay-sidebar{\n    position:relative;z-index:auto;top:auto;right:auto;bottom:auto;left:auto;'));
    assert.ok(!css.includes('position:absolute;z-index:10;top:8px;bottom:8px;width:min(360px'));
});
test('match HUD height is fixed to its manual preference and cannot flex with map zoom', async () => {
    const css = await read('../css/style.css');
    assert.ok(css.includes('flex:0 0 var(--statusbar-height,76px);flex-shrink:0'));
    assert.ok(css.includes('max-height:var(--statusbar-height,76px)'));\n    assert.ok(css.includes('max-height:160px'));\n    assert.match(main, /Math\.min\(160, Math\.round\(value\)\)/);
    assert.ok(css.includes('.game-screen{height:100vh;height:100dvh;min-height:0;overflow:hidden}'));
});


test('large manual status HUD cannot collapse the live workspace or its sidebars', async () => {
    const css = await read('../css/style.css');
    assert.match(css, /\.game-screen\{[\s\S]*?height:auto;min-height:100vh;min-height:100dvh;[\s\S]*?overflow-x:hidden;overflow-y:auto/);
    assert.match(css, /\.game-workspace\{\s*flex:1 0 280px;min-height:280px\s*\}/);
});
