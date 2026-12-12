function requireNonEmptyString(value, field) {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new TypeError(`Invalid ruleset definition: ${field} must be a non-empty string`);
    }
    return value;
}

function normalizeDefinition(definition) {
    if (!definition || typeof definition !== 'object' || Array.isArray(definition)) {
        throw new TypeError('Invalid ruleset definition');
    }

    const normalized = {
        id: requireNonEmptyString(definition.id, 'id'),
        rulesVersion: definition.rulesVersion,
        createRuntime: definition.createRuntime
    };

    if (!Number.isSafeInteger(normalized.rulesVersion) || normalized.rulesVersion < 1) {
        throw new TypeError('Invalid ruleset definition: rulesVersion must be a positive safe integer');
    }
    if (typeof normalized.createRuntime !== 'function') {
        throw new TypeError('Invalid ruleset definition: createRuntime must be a function');
    }

    return Object.freeze(normalized);
}

function validateRuntime(runtime, definition) {
    if (!runtime || typeof runtime !== 'object' ||
        runtime.id !== definition.id ||
        runtime.rulesVersion !== definition.rulesVersion) {
        throw new TypeError(`Ruleset factory returned an incompatible runtime: ${definition.id}`);
    }
    return runtime;
}

/**
 * Registers ruleset runtime factories independently from game-mode identity.
 * Runtime capabilities remain provider-specific rather than being forced into
 * a Classic-shaped interface.
 */
export class RulesetRegistry {
    #definitions = new Map();

    register(definition) {
        const normalized = normalizeDefinition(definition);
        if (this.#definitions.has(normalized.id)) {
            throw new Error(`Ruleset already registered: ${normalized.id}`);
        }

        this.#definitions.set(normalized.id, normalized);
        return normalized;
    }

    get(rulesetId) {
        requireNonEmptyString(rulesetId, 'rulesetId');
        const definition = this.#definitions.get(rulesetId);
        if (!definition) {
            throw new RangeError(`Unknown ruleset: ${rulesetId}`);
        }
        return definition;
    }

    has(rulesetId) {
        requireNonEmptyString(rulesetId, 'rulesetId');
        return this.#definitions.has(rulesetId);
    }

    list() {
        return Object.freeze([...this.#definitions.values()]);
    }

    create(rulesetId, options = {}) {
        const definition = this.get(rulesetId);
        return validateRuntime(definition.createRuntime(options), definition);
    }
}
