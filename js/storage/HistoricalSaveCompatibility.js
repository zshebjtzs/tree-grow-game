import { MAP_GENERATOR_VERSION } from '../core/MapManager.js';
import { migrateSaveData } from './SaveMigration.js';
import { ReplaySaveValidator } from '../replay/ReplaySaveValidator.js';

const SUPPORTED_SCHEMA_VERSIONS = new Set([1, 2, 3]);

function addReason(reasons, code, message) {
    reasons.push({ code, message });
}

/**
 * Assess a decoded historical save without changing the source payload.
 *
 * "Position restorable" means the saved board can be reconstructed.
 * "Replayable" additionally requires a complete, non-empty action history.
 * "Training eligible" additionally requires known, explicitly matching
 * schema, map-generator and ruleset versions, including agreement between
 * save-level and history-level ruleset metadata.
 *
 * Game release metadata is reported but is not inferred or used as a proxy
 * for the independently versioned rules and map generator.
 */
export function assessHistoricalSaveCompatibility(rawData, {
    expectedMapGeneratorVersion = MAP_GENERATOR_VERSION,
    expectedRulesetVersion = null,
    includeValidated = false
} = {}) {
    const reasons = [];
    let migration;

    try {
        migration = migrateSaveData(rawData);
    } catch (error) {
        addReason(reasons, 'migration-rejected', error.message);
        return {
            status: {
                readable: false,
                positionRestorable: false,
                replayable: false,
                trainingEligible: false
            },
            source: null,
            migration: null,
            history: null,
            validated: null,
            reasons
        };
    }

    const source = migration.report.source;
    const status = {
        readable: true,
        positionRestorable: false,
        replayable: false,
        trainingEligible: false
    };

    let validated;
    try {
        validated = ReplaySaveValidator.validate(rawData, {
            migration,
            allowUnsupportedRulesVersion: true
        });
        status.positionRestorable = true;
    } catch (error) {
        addReason(reasons, 'replay-validation-failed', error.message);
        return {
            status,
            source,
            migration: migration.report,
            history: null,
            validated: null,
            reasons
        };
    }

    const history = {
        actionCount: validated.history.actionCount,
        incomplete: validated.history.historyIncomplete,
        rulesetVersion: validated.history.rulesetVersion
    };

    if (history.incomplete) {
        addReason(reasons, 'history-incomplete', '存档历史不完整，只能恢复保存时的局面。');
    } else if (history.actionCount === 0) {
        addReason(reasons, 'history-empty', '存档没有可回放的历史行动。');
    } else {
        status.replayable = true;
    }

    if (!SUPPORTED_SCHEMA_VERSIONS.has(source.schemaVersion)) {
        addReason(reasons, 'schema-version-unknown', '训练准入要求明确且受支持的存档 Schema 版本。');
    }
    if (!Number.isInteger(source.mapGeneratorVersion)) {
        addReason(reasons, 'map-generator-version-unknown', '缺少地图生成器版本，不能证明地图语义兼容。');
    } else if (!Number.isInteger(expectedMapGeneratorVersion) ||
        source.mapGeneratorVersion !== expectedMapGeneratorVersion) {
        addReason(reasons, 'map-generator-version-mismatch', '存档地图生成器版本与目标训练环境不一致。');
    }

    if (!Number.isInteger(source.rulesetVersion)) {
        addReason(reasons, 'ruleset-version-unknown', '缺少存档规则版本，不能证明行动语义兼容。');
    } else if (!Number.isInteger(expectedRulesetVersion)) {
        addReason(reasons, 'expected-ruleset-version-required', '必须显式指定目标训练规则版本。');
    } else if (source.rulesetVersion !== expectedRulesetVersion) {
        addReason(reasons, 'ruleset-version-mismatch', '存档规则版本与目标训练环境不一致。');
    }

    if (!Number.isInteger(history.rulesetVersion)) {
        addReason(reasons, 'history-ruleset-version-unknown', '历史棋谱缺少有效规则版本。');
    } else if (!Number.isInteger(expectedRulesetVersion) ||
        history.rulesetVersion !== expectedRulesetVersion) {
        addReason(reasons, 'history-ruleset-version-mismatch', '历史棋谱规则版本与目标训练环境不一致。');
    }

    if (Number.isInteger(source.rulesetVersion) &&
        Number.isInteger(history.rulesetVersion) &&
        source.rulesetVersion !== history.rulesetVersion) {
        addReason(reasons, 'source-history-ruleset-version-conflict', '存档元数据与历史棋谱记录的规则版本互相矛盾。');
    }

    const versionCompatible =
        SUPPORTED_SCHEMA_VERSIONS.has(source.schemaVersion) &&
        Number.isInteger(source.mapGeneratorVersion) &&
        Number.isInteger(expectedMapGeneratorVersion) &&
        source.mapGeneratorVersion === expectedMapGeneratorVersion &&
        Number.isInteger(source.rulesetVersion) &&
        Number.isInteger(history.rulesetVersion) &&
        Number.isInteger(expectedRulesetVersion) &&
        source.rulesetVersion === expectedRulesetVersion &&
        history.rulesetVersion === expectedRulesetVersion;

    status.trainingEligible = status.replayable && versionCompatible;

    return {
        status,
        source,
        migration: migration.report,
        history,
        validated: includeValidated ? validated : null,
        reasons
    };
}
