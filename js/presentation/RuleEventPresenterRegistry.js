function requireText(value, label) {
    if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${label} must be a non-empty string`);
    return value;
}

/** Resolves localized rule-event presenters without embedding mode copy in shared UI code. */
export class RuleEventPresenterRegistry {
    #presenters = new Map();

    register({ modeId, eventType, presenter }) {
        const mode = requireText(modeId, 'modeId');
        const type = requireText(eventType, 'eventType');
        if (!presenter || typeof presenter.present !== 'function') {
            throw new TypeError('Rule event presenter must implement present(event)');
        }
        const key = `${mode}:${type}`;
        if (this.#presenters.has(key)) throw new Error(`Rule event presenter already registered: ${key}`);
        this.#presenters.set(key, presenter);
        return presenter;
    }

    present(modeId, event) {
        const mode = requireText(modeId, 'modeId');
        const type = requireText(event?.type, 'event.type');
        const presenter = this.#presenters.get(`${mode}:${type}`);
        if (!presenter) throw new RangeError(`No presenter registered for ${mode}:${type}`);
        return presenter.present(event);
    }
}
