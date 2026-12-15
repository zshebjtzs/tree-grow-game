import { normalizeMatchConfig } from '../app/MatchSides.js';
import { DIFFICULTY_LEVELS } from '../ai/DifficultyProfiles.js';

export const CURRENT_SAVE_SCHEMA_VERSION = 3;
export const CURRENT_ENGINE_VERSION = '1.7.0';
const SUPPORTED_SAVE_SCHEMA_VERSIONS = new Set([1, 2, 3]);
const LEGACY_SAVE_SCHEMA_VERSIONS = new Set([null, 1, 2]);
const SIDES = ['red', 'blue'];

function copyRecord(value) {
    if (!isRecord(value)) throw new TypeError('规则集自主管理的玩家配置必须是对象');
    return JSON.parse(JSON.stringify(value));
}

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireIdentifier(value, field) {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new TypeError(`存档身份字段 ${field} 无效`);
    }
    return value;
}

function readSourceVersion(data) {
    const rulesVersion = Number.isInteger(data.rulesVersion) ? data.rulesVersion : null;
    const historicalRulesetVersion = Number.isInteger(data.rulesetVersion)
        ? data.rulesetVersion
        : Number.isInteger(data.matchHistory?.rulesetVersion)
            ? data.matchHistory.rulesetVersion
            : rulesVersion;
    return Object.freeze({
        schemaVersion: data.schemaVersion ?? null,
        gameVersion: typeof data.gameVersion === 'string' ? data.gameVersion : null,
        engineVersion: typeof data.engineVersion === 'string' ? data.engineVersion : null,
        modeId: typeof data.modeId === 'string' ? data.modeId : null,
        rulesetId: typeof data.rulesetId === 'string' ? data.rulesetId : null,
        mapGeneratorVersion: Number.isInteger(data.mapGeneratorVersion) ? data.mapGeneratorVersion : null,
        rulesVersion,
        // Preserve the pre-v3 compatibility field independently. Historical
        // dataset checks use it to detect conflicts with embedded history.
        rulesetVersion: historicalRulesetVersion
    });
}

/**
 * Convert historical save metadata into the canonical in-memory shape.
 * Schema migrations and ruleset identity are separate compatibility axes.
 * Only known pre-v3 payloads may receive the documented legacy Classic
 * identity. A v3 payload must carry an explicit complete identity tuple.
 * Raw input is never mutated.
 */
export function migrateSaveData(rawData) {
    if (!isRecord(rawData)) throw new TypeError('存档必须是 JSON 对象');

    const source = readSourceVersion(rawData);
    if (source.schemaVersion !== null &&
        (!Number.isInteger(source.schemaVersion) ||
            !SUPPORTED_SAVE_SCHEMA_VERSIONS.has(source.schemaVersion))) {
        throw new TypeError('暂不支持该版本的存档');
    }
    const rulesetOwnsReplayEnvelope = rawData.replayProtocol === 'ruleset-owned';
    if (!rulesetOwnsReplayEnvelope) {
        if (rawData.isAIMode != null && typeof rawData.isAIMode !== 'boolean') {
            throw new TypeError('存档对战模式字段无效');
        }
        if (rawData.playerSide != null && !SIDES.includes(rawData.playerSide)) {
            throw new TypeError('存档玩家阵营字段无效');
        }
        if (rawData.difficulty != null && !DIFFICULTY_LEVELS.includes(rawData.difficulty)) {
            throw new TypeError('存档 AI 难度字段无效');
        }
    }

    const hasIdentityFields = ['modeId', 'rulesetId', 'rulesVersion'].some(key =>
        Object.hasOwn(rawData, key)
    );
    let identity;
    if (hasIdentityFields) {
        identity = {
            modeId: requireIdentifier(rawData.modeId, 'modeId'),
            rulesetId: requireIdentifier(rawData.rulesetId, 'rulesetId'),
            rulesVersion: rawData.rulesVersion
        };
        if (!Number.isSafeInteger(identity.rulesVersion) || identity.rulesVersion < 1) {
            throw new TypeError('存档规则版本无效');
        }
        if (rawData.schemaVersion === 3 &&
            (typeof rawData.engineVersion !== 'string' || rawData.engineVersion.trim().length === 0)) {
            throw new TypeError('新格式存档缺少有效的 engineVersion');
        }
    } else {
        if (!LEGACY_SAVE_SCHEMA_VERSIONS.has(source.schemaVersion)) {
            throw new TypeError('新格式存档缺少明确的模式与规则身份');
        }
        identity = {
            modeId: 'classic',
            rulesetId: 'classic',
            rulesVersion: source.rulesVersion ?? (Number.isInteger(rawData.matchHistory?.rulesetVersion) ? rawData.matchHistory.rulesetVersion : 1)
        };
    }

    const migrations = [];
    let playersConfig;

    if (rulesetOwnsReplayEnvelope) {
        // Opaque ruleset-owned saves must not inherit Classic's red/blue seat
        // and difficulty defaults. The owning ruleset validates its own config.
        playersConfig = rawData.playersConfig == null ? null : copyRecord(rawData.playersConfig);
    } else if (rawData.playersConfig != null) {
        const savedConfig = rawData.playersConfig;
        const configInput = isRecord(savedConfig) &&
            (Object.hasOwn(savedConfig, 'players') || Object.hasOwn(savedConfig, 'mode'))
            ? savedConfig
            : { players: savedConfig };
        playersConfig = normalizeMatchConfig(configInput).players;
        migrations.push({
            id: 'normalize-player-configuration',
            fromSchemaVersion: source.schemaVersion,
            toSchemaVersion: CURRENT_SAVE_SCHEMA_VERSION
        });
    } else {
        const modeKnown = typeof rawData.isAIMode === 'boolean';
        const playerSideKnown = SIDES.includes(rawData.playerSide);
        const difficultyKnown = DIFFICULTY_LEVELS.includes(rawData.difficulty);
        playersConfig = normalizeMatchConfig({
            mode: rawData.isAIMode ? 'pve' : 'pvp',
            playerSide: rawData.playerSide === 'blue' ? 'blue' : 'red',
            difficulty: difficultyKnown ? rawData.difficulty : 'medium'
        }).players;
        migrations.push({
            id: 'derive-player-configuration-from-legacy-fields',
            fromSchemaVersion: source.schemaVersion,
            toSchemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
            sourceFields: { isAIModeKnown: modeKnown, playerSideKnown, difficultyKnown }
        });
    }

    const legacyMetadata = !hasIdentityFields;
    if (legacyMetadata) {
        migrations.push({
            id: 'assign-legacy-classic-identity',
            fromSchemaVersion: source.schemaVersion,
            toSchemaVersion: CURRENT_SAVE_SCHEMA_VERSION
        });
    }

    const unknownSourceFields = [];
    if (source.gameVersion === null && source.engineVersion === null) unknownSourceFields.push('engineVersion');
    if (source.mapGeneratorVersion === null) unknownSourceFields.push('mapGeneratorVersion');
    if (source.rulesVersion === null && source.rulesetVersion === null) unknownSourceFields.push('rulesVersion');

    return {
        data: {
            ...rawData,
            schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
            ...identity,
            engineVersion: source.engineVersion ?? source.gameVersion ?? null,
            legacyMetadata,
            playersConfig
        },
        report: { source, targetSchemaVersion: CURRENT_SAVE_SCHEMA_VERSION, migrations, unknownSourceFields }
    };
}
