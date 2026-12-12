import { normalizeMatchConfig } from '../app/MatchSides.js';
import { DIFFICULTY_LEVELS } from '../ai/DifficultyProfiles.js';

export const CURRENT_SAVE_SCHEMA_VERSION = 2;
const SUPPORTED_SAVE_SCHEMA_VERSIONS = new Set([1, 2]);
const SIDES = ['red', 'blue'];

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readSourceVersion(data) {
    return Object.freeze({
        schemaVersion: data.schemaVersion ?? null,
        gameVersion: typeof data.gameVersion === 'string' ? data.gameVersion : null,
        mapGeneratorVersion: Number.isInteger(data.mapGeneratorVersion) ? data.mapGeneratorVersion : null,
        rulesetVersion: Number.isInteger(data.rulesetVersion)
            ? data.rulesetVersion
            : Number.isInteger(data.matchHistory?.rulesetVersion)
                ? data.matchHistory.rulesetVersion
                : null
    });
}

/**
 * Convert historical save metadata into the canonical in-memory shape.
 *
 * Raw input is never mutated or rewritten. The report keeps source versions
 * separate because payload schema, game release, map generator and ruleset
 * versions describe different compatibility dimensions.
 */
export function migrateSaveData(rawData) {
    if (!isRecord(rawData)) throw new TypeError('存档必须是 JSON 对象');

    const source = readSourceVersion(rawData);
    if (source.schemaVersion !== null &&
        (!Number.isInteger(source.schemaVersion) ||
            !SUPPORTED_SAVE_SCHEMA_VERSIONS.has(source.schemaVersion))) {
        throw new TypeError('暂不支持该版本的存档');
    }
    if (rawData.isAIMode != null && typeof rawData.isAIMode !== 'boolean') {
        throw new TypeError('存档对战模式字段无效');
    }
    if (rawData.playerSide != null && !SIDES.includes(rawData.playerSide)) {
        throw new TypeError('存档玩家阵营字段无效');
    }
    if (rawData.difficulty != null && !DIFFICULTY_LEVELS.includes(rawData.difficulty)) {
        throw new TypeError('存档 AI 难度字段无效');
    }

    const migrations = [];
    let playersConfig;

    if (rawData.playersConfig != null) {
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
            sourceFields: {
                isAIModeKnown: modeKnown,
                playerSideKnown,
                difficultyKnown
            }
        });
    }

    const unknownSourceFields = [];
    if (source.gameVersion === null) unknownSourceFields.push('gameVersion');
    if (source.mapGeneratorVersion === null) unknownSourceFields.push('mapGeneratorVersion');
    if (source.rulesetVersion === null) unknownSourceFields.push('rulesetVersion');

    return {
        data: { ...rawData, playersConfig },
        report: {
            source,
            targetSchemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
            migrations,
            unknownSourceFields
        }
    };
}
