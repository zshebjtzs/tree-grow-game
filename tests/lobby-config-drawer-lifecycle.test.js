import test from 'node:test';
import assert from 'node:assert/strict';
import { syncLobbyDrawerBusyState } from '../js/app/LobbyConfigDrawer.js';

function createControls() {
    const attributes = {};
    return {
        startButton: { disabled: false, textContent: '' },
        cancelButton: { disabled: false },
        closeButton: { disabled: false },
        dialog: { setAttribute: (name, value) => { attributes[name] = value; } },
        attributes
    };
}

test('drawer busy state disables all actions and restores persistent DOM controls', () => {
    const controls = createControls();

    syncLobbyDrawerBusyState(controls, true);
    assert.equal(controls.startButton.disabled, true);
    assert.equal(controls.startButton.textContent, '正在准备对局…');
    assert.equal(controls.cancelButton.disabled, true);
    assert.equal(controls.closeButton.disabled, true);
    assert.equal(controls.attributes['aria-busy'], 'true');

    // A later lobby instance reuses the same DOM after the previous one was disposed.
    syncLobbyDrawerBusyState(controls, false);
    assert.equal(controls.startButton.disabled, false);
    assert.equal(controls.startButton.textContent, '开始生长');
    assert.equal(controls.cancelButton.disabled, false);
    assert.equal(controls.closeButton.disabled, false);
    assert.equal(controls.attributes['aria-busy'], 'false');
});

test('drawer busy-state reset is safe when optional controls are absent', () => {
    const dialog = { value: null, setAttribute(name, value) { this.value = [name, value]; } };
    assert.doesNotThrow(() => syncLobbyDrawerBusyState({ dialog }, false));
    assert.deepEqual(dialog.value, ['aria-busy', 'false']);
});
