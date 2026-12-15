import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('match HUD exposes phase, selection, and critical-root status', async () => {
    const html = await read('../index.html');
    const main = await read('../js/main.js');
    const css = await read('../css/style.css');
    for (const id of ['phase-indicator', 'selection-indicator', 'threat-indicator']) {
        assert.match(html, new RegExp(`id="${id}"`));
    }
    assert.match(main, /phaseIndicator\.dataset\.state = phaseState/);
    assert.match(main, /selectionIndicator\.dataset\.state = 'selected'/);
    assert.match(main, /view\.rootCounts\[side\]/);
    assert.match(css, /\.threat-chip/);
});

test('match presentation reads GameState only through the Ruleset view contract', async () => {
    const main = await read('../js/main.js');
    for (const name of ['updateUI', 'refreshLegalAreaHighlights', 'renderGame', 'updateUndoControls']) {
        const start = main.indexOf(`function ${name}(`);
        assert.notEqual(start, -1, name + ' should exist');
        const end = main.indexOf('\\nfunction ', start + 10);
        const body = main.slice(start, end < 0 ? main.length : end);
        assert.doesNotMatch(body, /\\bgame\\./, name + ' must not read GameState directly');
    }
    assert.match(main, /ruleset\\.getPresentationSnapshot\\(game/);
});

test('contextual match actions are hidden outside their valid states', async () => {
    const main = await read('../js/main.js');
    assert.match(main, /pauseBtn\.hidden = !matchInProgress/);
    assert.match(main, /endTurnBtn\.hidden = !humanTurn/);
    assert.match(main, /visible: matchInProgress && !isAIPlayer\('red'\)/);
});

test('replay HUD announces playback, pause, and terminal position', async () => {
    const html = await read('../index.html');
    const main = await read('../js/main.js');
    assert.match(html, /id="replay-playback-status"/);
    assert.match(main, /'正在播放'/);
    assert.match(main, /'已到终局'/);
    assert.match(main, /updateReplayPlaybackStatus\(event\)/);
});
