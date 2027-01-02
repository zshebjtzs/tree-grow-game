function requireNonEmptyString(value, field) {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new TypeError(`Invalid ruleset definition: ${field} must be a non-empty string`);
    }
    return value;
}
function normalizeDefinition(definition) {
    if (!definition || typeof definition !== 'object' || Array.isArray(definition)) throw new TypeError('Invalid ruleset definition');
    const normalized = {
        id: requireNonEmptyString(definition.id, 'id'),
        rulesVersion: definition.rulesVersion,
        rulesetVersion: definition.rulesetVersion == null ? null : requireNonEmptyString(definition.rulesetVersion, 'rulesetVersion'),
        defaultVersion: definition.defaultVersion === true,
        createRuntime: definition.createRuntime
    };
    if (!Number.isSafeInteger(normalized.rulesVersion) || normalized.rulesVersion < 1) throw new TypeError('Invalid ruleset definition: rulesVersion must be a positive safe integer');
    if (typeof normalized.createRuntime !== 'function') throw new TypeError('Invalid ruleset definition: createRuntime must be a function');
    if (normalized.defaultVersion && normalized.rulesetVersion === null) throw new TypeError('Invalid ruleset definition: defaultVersion requires rulesetVersion');
    return Object.freeze(normalized);
}
function validateRuntime(runtime, definition) {
    if (!runtime || typeof runtime !== 'object' || runtime.id !== definition.id ||
        runtime.rulesVersion !== definition.rulesVersion ||
        (definition.rulesetVersion !== null && runtime.rulesetVersion !== definition.rulesetVersion)) {
        throw new TypeError(`Ruleset factory returned an incompatible runtime: ${definition.id}`);
    }
    return runtime;
}
export class RulesetRegistry {
    #definitions = new Map();
    #defaults = new Map();
    register(definition) {
        const normalized = normalizeDefinition(definition);
        const key = normalized.rulesetVersion === null ? normalized.id : `${normalized.id}@${normalized.rulesetVersion}`;
        if (this.#definitions.has(key)) throw new Error(`Ruleset already registered: ${key}`);
        this.#definitions.set(key, normalized);
        if (!this.#defaults.has(normalized.id) || normalized.defaultVersion) this.#defaults.set(normalized.id, normalized);
        return normalized;
    }
    get(rulesetId, rulesetVersion = null) {
        requireNonEmptyString(rulesetId, 'rulesetId');
        if (rulesetVersion !== null) {
            requireNonEmptyString(rulesetVersion, 'rulesetVersion');
            const exact = this.#definitions.get(`${rulesetId}@${rulesetVersion}`) || this.#definitions.get(rulesetId);
            if (!exact) throw new RangeError(`Unknown ruleset: ${rulesetId}@${rulesetVersion}`);
            return exact;
        }
        const definition = this.#defaults.get(rulesetId);
        if (!definition) throw new RangeError(`Unknown ruleset: ${rulesetId}`);
        return definition;
    }
    has(rulesetId, rulesetVersion = null) {
        requireNonEmptyString(rulesetId, 'rulesetId');
        if (rulesetVersion !== null) return this.#definitions.has(`${rulesetId}@${rulesetVersion}`) || this.#definitions.has(rulesetId);
        return this.#defaults.has(rulesetId);
    }
    list() { return Object.freeze([...this.#definitions.values()]); }
    create(rulesetId, options = {}) {
        const definition = this.get(rulesetId, options.rulesetVersion ?? null);
        return validateRuntime(definition.createRuntime(options), definition);
    }
}
