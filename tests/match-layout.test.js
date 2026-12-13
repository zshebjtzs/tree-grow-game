import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('match map keeps its center grid track when a sidebar or resize handle is hidden', async () => {
    const css = await readFile(new URL('../css/style.css', import.meta.url), 'utf8');
    assert.match(css, /\.game-workspace>\.game-stage\s*\{grid-column:3;grid-row:1\}/);
    assert.match(css, /@media\s*\(max-width:900px\)[\s\S]*?\.game-workspace>\.game-stage\s*\{grid-column:1;grid-row:1\}/);
});

test('compact mode keeps sidebars in the normal grid and the map in the center', async () => {
    const css = await readFile(new URL('../css/style.css', import.meta.url), 'utf8');
    assert.ok(css.includes('grid-template-columns:auto 8px minmax(0,1fr) 8px auto'));
    assert.ok(css.includes('.game-workspace[data-layout-mode="compact"]>.match-sidebar{'));
    assert.ok(css.includes('.game-workspace[data-layout-mode="compact"]>.game-stage{'));
    assert.ok(!css.includes('position:absolute;z-index:10;top:8px;bottom:8px;width:min(360px'));
});
