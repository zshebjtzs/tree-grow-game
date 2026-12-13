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
test('compact layouts use overlay drawers and actual workspace dimensions', async () => {
    const css = await read('../css/style.css'), main = await read('../js/main.js');
    assert.match(css, /\.game-workspace\[data-layout-mode="compact"\]>.match-sidebar\{position:absolute/);
    assert.match(css, /\.replay-content\[data-layout-mode="compact"\]>.replay-sidebar\{position:absolute/);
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
