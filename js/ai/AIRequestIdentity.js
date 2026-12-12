export const AI_REQUEST_PROTOCOL_VERSION = 1;
const IDENTITY_FIELDS = Object.freeze([
    'requestId', 'sessionId', 'modeId', 'rulesetId', 'aiProviderId'
]);

function requireNonEmptyString(value, field) {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new TypeError(`Invalid AI request identity: ${field} must be a non-empty string`);
    }
    return value;
}

export function createAIRequestIdentity(value = {}) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new TypeError('Invalid AI request identity');
    }
    if (value.protocolVersion !== undefined && value.protocolVersion !== AI_REQUEST_PROTOCOL_VERSION) {
        throw new RangeError('Unsupported AI request protocol version');
    }
    if (!Number.isSafeInteger(value.requestId) || value.requestId < 1) {
        throw new TypeError('Invalid AI request identity: requestId must be a positive safe integer');
    }
    return Object.freeze({
        protocolVersion: AI_REQUEST_PROTOCOL_VERSION,
        requestId: value.requestId,
        sessionId: requireNonEmptyString(value.sessionId, 'sessionId'),
        modeId: requireNonEmptyString(value.modeId, 'modeId'),
        rulesetId: requireNonEmptyString(value.rulesetId, 'rulesetId'),
        aiProviderId: requireNonEmptyString(value.aiProviderId, 'aiProviderId')
    });
}

export function matchesAIRequestIdentity(message, expected) {
    return Boolean(message && typeof message === 'object' && expected &&
        message.protocolVersion === expected.protocolVersion &&
        IDENTITY_FIELDS.every(field => message[field] === expected[field]));
}

export function withAIRequestIdentity(identity, payload = {}) {
    if (!identity || typeof identity !== 'object' || !payload || typeof payload !== 'object') {
        throw new TypeError('AI worker messages require an identity and payload');
    }
    return { ...payload, ...identity };
}
