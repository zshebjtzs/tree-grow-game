import { ClassicReplayValidator } from './ClassicReplayValidator.js';
import { QuickReplayValidator } from './QuickReplayValidator.js';
import { FrontierReplayValidator } from './FrontierReplayValidator.js';
import { SingleTrunkReplayValidator } from './SingleTrunkReplayValidator.js';

function requireId(value, field) {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new TypeError(`Replay validator ${field} must be a non-empty string`);
    }
    return value;
}

/**
 * Maps persisted mode/ruleset identities to semantic replay validators.
 * Generic save structure remains independent of each ruleset's GameState and
 * Action payload. Unsupported identities fail closed.
 */
export class ReplayValidatorRegistry {
    #validators = new Map();

    register({ modeId, rulesetId, supportedVersions, validate }) {
        const normalizedModeId = requireId(modeId, 'modeId');
        const normalizedRulesetId = requireId(rulesetId, 'rulesetId');
        if (!Array.isArray(supportedVersions) || supportedVersions.length === 0 ||
            !supportedVersions.every(version => Number.isSafeInteger(version) && version > 0)) {
            throw new TypeError('Replay validator supportedVersions must contain positive safe integers');
        }
        if (typeof validate !== 'function') throw new TypeError('Replay validator validate must be a function');
        const key = `${normalizedModeId}:${normalizedRulesetId}`;
        if (this.#validators.has(key)) throw new Error(`Replay validator already registered: ${key}`);
        const definition = Object.freeze({
            modeId: normalizedModeId,
            rulesetId: normalizedRulesetId,
            supportedVersions: Object.freeze([...new Set(supportedVersions)]),
            validate
        });
        this.#validators.set(key, definition);
        return definition;
    }

    isSupported({ modeId, rulesetId, rulesVersion }) {
        const key = `${modeId}:${rulesetId}`;
        return this.#validators.get(key)?.supportedVersions.includes(rulesVersion) === true;
    }

    resolve({ modeId, rulesetId, rulesVersion, allowUnsupportedRulesVersion = false }) {
        requireId(modeId, 'modeId');
        requireId(rulesetId, 'rulesetId');
        const key = `${modeId}:${rulesetId}`;
        const definition = this.#validators.get(key);
        if (!definition) throw new RangeError(`Unsupported replay identity: ${key}`);
        if (!Number.isSafeInteger(rulesVersion) || rulesVersion < 1 ||
            (!allowUnsupportedRulesVersion && !definition.supportedVersions.includes(rulesVersion))) {
            throw new RangeError(`Unsupported replay rules version: ${key}@${rulesVersion}`);
        }
        return definition.validate;
    }
}

export const DEFAULT_REPLAY_VALIDATORS = new ReplayValidatorRegistry();
DEFAULT_REPLAY_VALIDATORS.register({
    modeId: 'classic',
    rulesetId: 'classic',
    supportedVersions: [1],
    validate: options => ClassicReplayValidator.validate(options)
});
DEFAULT_REPLAY_VALIDATORS.register({
    modeId: 'quick',
    rulesetId: 'quick',
    supportedVersions: [1, 2],
    validate: options => QuickReplayValidator.validate(options)
});

DEFAULT_REPLAY_VALIDATORS.register({
    modeId: 'frontier', rulesetId: 'frontier', supportedVersions: [1],
    validate: options => FrontierReplayValidator.validate(options)
});
DEFAULT_REPLAY_VALIDATORS.register({
    modeId: 'single-trunk', rulesetId: 'single-trunk', supportedVersions: [1],
    validate: options => SingleTrunkReplayValidator.validate(options)
});
