function requireId(value, field) {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new TypeError(`Invalid AI provider definition: ${field} must be a non-empty string`);
    }
    return value;
}

function normalizeDefinition(definition) {
    if (!definition || typeof definition !== 'object' || Array.isArray(definition)) {
        throw new TypeError('Invalid AI provider definition');
    }
    if (typeof definition.createRuntime !== 'function') {
        throw new TypeError('Invalid AI provider definition: createRuntime must be a function');
    }
    return Object.freeze({
        id: requireId(definition.id, 'id'),
        createRuntime: definition.createRuntime
    });
}

function validateRuntime(runtime, definition) {
    if (!runtime || typeof runtime !== 'object' ||
        runtime.id !== definition.id || typeof runtime.decide !== 'function') {
        throw new TypeError(`AI provider factory returned an incompatible runtime: ${definition.id}`);
    }
    return runtime;
}

/** Selects decision providers independently from mode and ruleset identity. */
export class AIProviderRegistry {
    #definitions = new Map();

    register(definition) {
        const normalized = normalizeDefinition(definition);
        if (this.#definitions.has(normalized.id)) {
            throw new Error(`AI provider already registered: ${normalized.id}`);
        }
        this.#definitions.set(normalized.id, normalized);
        return normalized;
    }

    get(aiProviderId) {
        requireId(aiProviderId, 'aiProviderId');
        const definition = this.#definitions.get(aiProviderId);
        if (!definition) throw new RangeError(`Unknown AI provider: ${aiProviderId}`);
        return definition;
    }

    has(aiProviderId) {
        requireId(aiProviderId, 'aiProviderId');
        return this.#definitions.has(aiProviderId);
    }

    list() {
        return Object.freeze([...this.#definitions.values()]);
    }

    create(aiProviderId, options = {}) {
        const definition = this.get(aiProviderId);
        return validateRuntime(definition.createRuntime(options), definition);
    }
}

import { CLASSIC_SEARCH_AI_PROVIDER } from './ClassicSearchAIProvider.js';
import { QUICK_SEARCH_AI_PROVIDER } from './QuickSearchAIProvider.js';
import { FRONTIER_SEARCH_AI_PROVIDER } from './FrontierSearchAIProvider.js';
import { SINGLE_TRUNK_SEARCH_AI_PROVIDER } from './SingleTrunkSearchAIProvider.js';

export const AI_PROVIDER_REGISTRY = new AIProviderRegistry();
AI_PROVIDER_REGISTRY.register(CLASSIC_SEARCH_AI_PROVIDER);
AI_PROVIDER_REGISTRY.register(QUICK_SEARCH_AI_PROVIDER);
AI_PROVIDER_REGISTRY.register(FRONTIER_SEARCH_AI_PROVIDER);
AI_PROVIDER_REGISTRY.register(SINGLE_TRUNK_SEARCH_AI_PROVIDER);
