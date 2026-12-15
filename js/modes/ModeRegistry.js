const REQUIRED_STRING_FIELDS = ['id', 'name', 'rulesetId'];

function requireNonEmptyString(value, field) {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new TypeError(`Invalid mode definition: ${field} must be a non-empty string`);
    }
    return value;
}

function normalizeModeDefinition(definition) {
    if (!definition || typeof definition !== 'object' || Array.isArray(definition)) {
        throw new TypeError('Invalid mode definition');
    }

    const normalized = {};
    for (const field of REQUIRED_STRING_FIELDS) {
        normalized[field] = requireNonEmptyString(definition[field], field);
    }

    if (!Number.isSafeInteger(definition.rulesVersion) || definition.rulesVersion < 1) {
        throw new TypeError('Invalid mode definition: rulesVersion must be a positive safe integer');
    }
    normalized.rulesVersion = definition.rulesVersion;
    if (definition.aiProviderId !== undefined) {
        normalized.aiProviderId = requireNonEmptyString(definition.aiProviderId, 'aiProviderId');
    }

    const capabilities = definition.capabilities === undefined ? {} : definition.capabilities;
    if (!capabilities || typeof capabilities !== 'object' || Array.isArray(capabilities)) {
        throw new TypeError('Invalid mode definition: capabilities must be an object');
    }
    const capabilitiesPrototype = Object.getPrototypeOf(capabilities);
    if (capabilitiesPrototype !== Object.prototype && capabilitiesPrototype !== null) {
        throw new TypeError('Invalid mode definition: capabilities must be a plain object');
    }
    if (capabilities.clock !== undefined && typeof capabilities.clock !== 'boolean') {
        throw new TypeError('Invalid mode definition: capabilities.clock must be a boolean');
    }
    if (capabilities.maxAISides !== undefined &&
        (!Number.isSafeInteger(capabilities.maxAISides) ||
            capabilities.maxAISides < 0 || capabilities.maxAISides > 2)) {
        throw new TypeError('Invalid mode definition: capabilities.maxAISides must be an integer from 0 to 2');
    }
    for (const capability of ['persistence', 'replay']) {
        if (capabilities[capability] !== undefined && typeof capabilities[capability] !== 'boolean') {
            throw new TypeError(`Invalid mode definition: capabilities.${capability} must be a boolean`);
        }
    }
    normalized.capabilities = Object.freeze({
        clock: capabilities.clock === true,
        persistence: capabilities.persistence === true,
        replay: capabilities.replay === true,
        ...(capabilities.maxAISides === undefined ? {} : { maxAISides: capabilities.maxAISides })
    });

    return Object.freeze(normalized);
}

/**
 * Stores the available game mode definitions.
 *
 * The registry owns mode identity and lookup only. It does not create
 * runtimes, execute rules, or silently substitute a fallback mode.
 */
export class ModeRegistry {
    #modes = new Map();

    register(definition) {
        const mode = normalizeModeDefinition(definition);
        if (this.#modes.has(mode.id)) {
            throw new Error(`Game mode already registered: ${mode.id}`);
        }

        this.#modes.set(mode.id, mode);
        return mode;
    }

    get(modeId) {
        requireNonEmptyString(modeId, 'modeId');
        const mode = this.#modes.get(modeId);
        if (!mode) {
            throw new RangeError(`Unknown game mode: ${modeId}`);
        }
        return mode;
    }

    has(modeId) {
        requireNonEmptyString(modeId, 'modeId');
        return this.#modes.has(modeId);
    }

    list() {
        return Object.freeze([...this.#modes.values()]);
    }
}
