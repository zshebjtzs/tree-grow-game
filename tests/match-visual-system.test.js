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

test('status HUD defaults to 64px and supports the documented 56-220px range', async () => {
    const layout = await read('../js/app/LayoutPreferences.js');
    const main = await read('../js/main.js');
    const html = await read('../index.html');
    assert.match(layout, /statusbarHeight:\s*64/);
    assert.match(layout, /Math\.min\(220, Math\.round\(value\)\)/);
    assert.match(main, /Math\.min\(220, Math\.round\(value\)\)/);
    assert.match(html, /id="statusbar-resize-handle"[^>]*aria-valuemax="220"/);
});
