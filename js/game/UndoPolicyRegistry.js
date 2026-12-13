import { ClassicUndoPolicy } from './ClassicUndoPolicy.js';

function requireId(value) {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new TypeError('Undo policy id must be a non-empty string');
    }
    return value;
}

export class UndoPolicyRegistry {
    #factories = new Map();

    register({ id, create }) {
        const normalizedId = requireId(id);
        if (typeof create !== 'function') throw new TypeError('Undo policy factory must be a function');
        if (this.#factories.has(normalizedId)) throw new Error(`Undo policy already registered: ${normalizedId}`);
        const definition = Object.freeze({ id: normalizedId, create });
        this.#factories.set(normalizedId, definition);
        return definition;
    }

    has(id) {
        return this.#factories.has(requireId(id));
    }

    create(id) {
        const normalizedId = requireId(id);
        const definition = this.#factories.get(normalizedId);
        if (!definition) throw new RangeError(`Unknown undo policy: ${normalizedId}`);
        const policy = definition.create();
        if (!policy || policy.id !== normalizedId ||
            typeof policy.canUndo !== 'function' ||
            typeof policy.consumeUndo !== 'function' ||
            typeof policy.onActionCompleted !== 'function') {
            throw new TypeError(`Undo policy factory returned an incompatible policy: ${normalizedId}`);
        }
        return policy;
    }
}

export const DEFAULT_UNDO_POLICIES = new UndoPolicyRegistry();
DEFAULT_UNDO_POLICIES.register({
    id: 'classic',
    create: () => new ClassicUndoPolicy()
});
