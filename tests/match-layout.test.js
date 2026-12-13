import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('match map keeps its center grid track when a sidebar or resize handle is hidden', async () => {
    const css = await readFile(new URL('../css/style.css', import.meta.url), 'utf8');
    assert.match(css, /\.game-workspace>\.game-stage\s*\{grid-column:3;grid-row:1\}/);
    assert.match(css, /@media\s*\(max-width:900px\)[\s\S]*?\.game-workspace>\.game-stage\s*\{grid-column:1;grid-row:1\}/);
});

test('compact mode keeps the map central while preserving left and right edge rails', async () => {
    const css = await readFile(new URL('../css/style.css', import.meta.url), 'utf8');
    assert.ok(css.includes('.game-workspace[data-layout-mode="compact"]>.match-sidebar-left{left:8px;right:auto}'));
    assert.ok(css.includes('.game-workspace[data-layout-mode="compact"]>.match-sidebar-right{right:8px;left:auto}'));
    assert.ok(css.includes('.game-workspace[data-layout-mode="compact"]>.game-stage{'));
});
