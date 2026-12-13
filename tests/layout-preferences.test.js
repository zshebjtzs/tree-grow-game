import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LAYOUT_PREFERENCES, LayoutPreferences } from '../js/app/LayoutPreferences.js';

function createStorage(initial = null) {
    let value = initial;
    return {
        getItem(key) { return key === 'treeGrow:layout:v1' ? value : null; },
        setItem(key, next) { if (key === 'treeGrow:layout:v1') value = next; },
        read() { return value; }
    };
}

test('layout preferences use stable defaults when storage is empty', () => {
    const preferences = new LayoutPreferences({ storage: createStorage() });
    assert.deepEqual(preferences.getAll(), DEFAULT_LAYOUT_PREFERENCES);
});

test('layout preferences persist sidebar visibility and widths', () => {
    const storage = createStorage();
    const preferences = new LayoutPreferences({ storage });
    preferences.set('leftSidebarOpen', false);
    preferences.set('rightSidebarWidth', 340);
    const restored = new LayoutPreferences({ storage });
    assert.equal(restored.get('leftSidebarOpen'), false);
    assert.equal(restored.get('rightSidebarWidth'), 340);
});

test('sidebar widths are clamped to supported bounds', () => {
    const preferences = new LayoutPreferences({ storage: createStorage() });
    preferences.set('leftSidebarWidth', 999);
    preferences.set('rightSidebarWidth', 20);
    assert.equal(preferences.get('leftSidebarWidth'), 420);
    assert.equal(preferences.get('rightSidebarWidth'), 180);
});

test('invalid layout preference values are rejected', () => {
    const preferences = new LayoutPreferences({ storage: createStorage() });
    assert.throws(() => preferences.set('leftSidebarOpen', 'false'), /boolean/);
    assert.throws(() => preferences.set('leftSidebarWidth', Number.NaN), /finite/);
    assert.throws(() => preferences.set('unknown', true), /Unknown/);
});

test('malformed stored data falls back to defaults', () => {
    const storage = createStorage('{invalid');
    const preferences = new LayoutPreferences({ storage });
    assert.deepEqual(preferences.getAll(), DEFAULT_LAYOUT_PREFERENCES);
});
