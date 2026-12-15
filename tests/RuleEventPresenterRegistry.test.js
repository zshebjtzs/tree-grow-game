import test from 'node:test';
import assert from 'node:assert/strict';
import { RuleEventPresenterRegistry } from '../js/presentation/RuleEventPresenterRegistry.js';

test('resolves a presenter by mode identity and event type', () => {
    const registry = new RuleEventPresenterRegistry();
    const presenter = { present: event => ({ summary: event.value }) };
    registry.register({ modeId: 'classic', eventType: 'combat', presenter });
    assert.deepEqual(registry.present('classic', { type: 'combat', value: 'resolved' }), { summary: 'resolved' });
});

test('rejects duplicate, unknown, and malformed presenter registrations', () => {
    const registry = new RuleEventPresenterRegistry();
    const definition = { modeId: 'classic', eventType: 'combat', presenter: { present: () => ({}) } };
    registry.register(definition);
    assert.throws(() => registry.register(definition), /already registered/);
    assert.throws(() => registry.present('sandbox', { type: 'combat' }), /No presenter registered/);
    assert.throws(() => registry.register({ modeId: 'classic', eventType: 'growth', presenter: {} }), /must implement/);
});
