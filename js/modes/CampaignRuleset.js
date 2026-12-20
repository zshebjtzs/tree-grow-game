import { ClassicRuleset } from './ClassicRuleset.js';
import { RuleEngine } from '../game/RuleEngine.js';
import { executeGrowthAction as executeSharedGrowthAction } from '../game/GrowthActionService.js';
import { CampaignTacticalSystems } from './CampaignTacticalSystems.js';
import { CampaignWorldEvolution } from './CampaignWorldEvolution.js';

const SIDES = Object.freeze(['red', 'blue']);
const CONFIGURABLE_CAMPAIGN_ITEMS = Object.freeze(['thorn', 'forbidden-zone', 'ambush', 'seal']);
const CONTROL_MINIMUM = 40;
const CONTROL_MARGIN = 30;
const INFLUENCE_MAXIMUM = 100;
const INFLUENCE_DECAY = 20;
const TERRITORY_AREA_RATIO = 0.10;

function polygonArea(area) {
    const vertices = area?.vertices;
    if (!Array.isArray(vertices) || vertices.length < 3) return 1;
    let twiceArea = 0;
    for (let index = 0; index < vertices.length; index++) {
        const current = vertices[index];
        const next = vertices[(index + 1) % vertices.length];
        twiceArea += current[0] * next[1] - next[0] * current[1];
    }
    return Math.max(1, Math.abs(twiceArea) / 2);
}

function createTerritoryPartition(mapManager, redBaseId, blueBaseId) {
    const areas = mapManager.areas;
    const areaById = new Map(areas.map(area => [area.id, area]));
    if (!areaById.has(redBaseId) || !areaById.has(blueBaseId) || redBaseId === blueBaseId) {
        throw new RangeError('Campaign requires two distinct base areas on the map');
    }

    const areaWeights = new Map(areas.map(area => [area.id, polygonArea(area)]));
    const totalArea = [...areaWeights.values()].reduce((sum, value) => sum + value, 0);
    const targetArea = totalArea * TERRITORY_AREA_RATIO;
    const claimed = new Set([redBaseId, blueBaseId]);
    const territories = { red: [redBaseId], blue: [blueBaseId] };
    const territoryAreas = {
        red: areaWeights.get(redBaseId),
        blue: areaWeights.get(blueBaseId)
    };

    function claimNext(side) {
        const candidates = new Set();
        for (const areaId of territories[side]) {
            for (const neighbor of mapManager.adjacency[areaId] || []) {
                if (!claimed.has(neighbor)) candidates.add(neighbor);
            }
        }
        const next = [...candidates].sort((a, b) => {
            const deltaA = Math.abs(targetArea - territoryAreas[side] - areaWeights.get(a));
            const deltaB = Math.abs(targetArea - territoryAreas[side] - areaWeights.get(b));
            return deltaA - deltaB || a - b;
        })[0];
        if (next === undefined) return false;
        territories[side].push(next);
        territoryAreas[side] += areaWeights.get(next);
        claimed.add(next);
        return true;
    }

    while (territories.red.length + territories.blue.length < areas.length &&
        (territoryAreas.red < targetArea || territoryAreas.blue < targetArea)) {
        const side = territoryAreas.red / targetArea <= territoryAreas.blue / targetArea ? 'red' : 'blue';
        if (territoryAreas[side] >= targetArea) {
            const other = side === 'red' ? 'blue' : 'red';
            if (territoryAreas[other] >= targetArea || !claimNext(other)) break;
        } else if (!claimNext(side)) {
            break;
        }
    }

    const ownerByArea = Object.fromEntries(areas.map(area => [
        area.id,
        territories.red.includes(area.id) ? 'red'
            : territories.blue.includes(area.id) ? 'blue' : 'neutral'
    ]));
    return Object.freeze({
        red: Object.freeze([...territories.red]),
        blue: Object.freeze([...territories.blue]),
        ownerByArea: Object.freeze(ownerByArea),
        neutralAreaIds: Object.freeze(areas.map(area => area.id).filter(id => ownerByArea[id] === 'neutral')),
        targetAreaRatio: TERRITORY_AREA_RATIO,
        actualAreaRatio: Object.freeze({
            red: territoryAreas.red / totalArea,
            blue: territoryAreas.blue / totalArea
        })
    });
}

function freezeSnapshot(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const child of Object.values(value)) freezeSnapshot(child);
    }
    return value;
}

/**
 * Campaign's first formal ruleset slice.
 *
 * It reuses the established node-growth and combat implementation while
 * owning Campaign-specific bases, fixed home territories, influence control,
 * full-round progression and source-essence economy.
 */
export class CampaignRuleset extends ClassicRuleset {
    #territories = null;
    #bases = null;
    #stableOwners = new Map();
    #pendingControl = new Map();
    #roundSides = new Set();
    #sourceEssence = { red: 0, blue: 0 };
    #lastIncome = { red: 0, blue: 0 };
    #incomeBreakdown = {
        red: { base: 0, territory: 0, specialArea: 0, worldEvent: 0, total: 0 },
        blue: { base: 0, territory: 0, specialArea: 0, worldEvent: 0, total: 0 }
    };
    #round = 0;
    #distanceUnit = 1;
    #campaignRuleEngine;
    #tactical = null;
    #minimumBoundaryCoverage = 0.5;
    #itemCosts = {};
    #forbiddenZoneDurationRounds = null;
    #world = null;
    #worldConfig = {};
    #worldRandom = Math.random;

    constructor(options = {}) {
        super({ mapManager: options.mapManager });
        if (!options.mapManager || !Array.isArray(options.mapManager.areas)) {
            throw new TypeError('Campaign requires an initialized map manager');
        }
        this.id = 'campaign';
        this.rulesVersion = 4;
        this.initialRootCount = 3;
        this.mapManager = options.mapManager;
        this.#minimumBoundaryCoverage = options.minimumBoundaryCoverage ?? 0.5;
        this.#worldConfig = options.worldConfig ?? {};
        this.#worldRandom = options.random ?? Math.random;
        const configuredCosts = options.itemCosts ?? {};
        if (!configuredCosts || typeof configuredCosts !== 'object' || Array.isArray(configuredCosts)) {
            throw new TypeError('Campaign itemCosts must be an object');
        }
        for (const [itemId, cost] of Object.entries(configuredCosts)) {
            if (!CONFIGURABLE_CAMPAIGN_ITEMS.includes(itemId) || !Number.isSafeInteger(cost) || cost < 0) {
                throw new RangeError('Invalid Campaign item cost: ' + itemId);
            }
            this.#itemCosts[itemId] = cost;
        }
        this.#forbiddenZoneDurationRounds = options.forbiddenZoneDurationRounds ?? null;
        if (this.#forbiddenZoneDurationRounds !== null &&
            (!Number.isSafeInteger(this.#forbiddenZoneDurationRounds) || this.#forbiddenZoneDurationRounds < 1)) {
            throw new RangeError('Campaign forbidden-zone duration must be a positive integer or null');
        }
        this.#campaignRuleEngine = new RuleEngine(this.mapManager);
        this.#distanceUnit = Math.sqrt(
            (this.mapManager.width * this.mapManager.height) /
            Math.max(1, this.mapManager.areas.length)
        );
    }

    getInitialRootCount() {
        return this.initialRootCount;
    }

    initializeCampaign(gameState, redBaseId, blueBaseId) {
        if (!gameState || typeof gameState.getAliveNodes !== 'function') {
            throw new TypeError('Campaign initialization requires a GameState');
        }
        const redArea = this.mapManager.areas.find(area => area.id === redBaseId);
        const blueArea = this.mapManager.areas.find(area => area.id === blueBaseId);
        if (!redArea || !blueArea || redBaseId === blueBaseId) {
            throw new RangeError('Campaign bases must occupy two distinct map areas');
        }

        this.#territories = createTerritoryPartition(this.mapManager, redBaseId, blueBaseId);
        this.#tactical = new CampaignTacticalSystems({
            mapManager: this.mapManager,
            territoryOwnerByArea: this.#territories.ownerByArea,
            minimumBoundaryCoverage: this.#minimumBoundaryCoverage
        });
        this.#world = new CampaignWorldEvolution({
            mapManager: this.mapManager,
            territoryOwnerByArea: this.#territories.ownerByArea,
            baseAreaIds: [redBaseId, blueBaseId],
            random: this.#worldRandom,
            config: this.#worldConfig
        });
        this.#bases = Object.freeze({
            red: Object.freeze({ owner: 'red', areaId: redBaseId, x: redArea.center[0], y: redArea.center[1] }),
            blue: Object.freeze({ owner: 'blue', areaId: blueBaseId, x: blueArea.center[0], y: blueArea.center[1] })
        });
        this.#stableOwners.clear();
        this.#pendingControl.clear();
        this.#roundSides.clear();
        this.#sourceEssence = { red: 0, blue: 0 };
        this.#lastIncome = { red: 0, blue: 0 };
        this.#incomeBreakdown = {
            red: { base: 0, territory: 0, specialArea: 0, worldEvent: 0, total: 0 },
            blue: { base: 0, territory: 0, specialArea: 0, worldEvent: 0, total: 0 }
        };
        this.#round = 0;

        // Initial qualifying regions begin their confirmation window now.
        // The action that first creates a qualifying state is never counted
        // as one of the two subsequent player turns.
        const influence = this.#calculateInfluence(gameState);
        for (const area of this.mapManager.areas) {
            const candidate = this.#getStableCandidate(influence[area.id]);
            if (candidate) {
                this.#pendingControl.set(area.id, {
                    side: candidate,
                    completedTurns: { red: 0, blue: 0 }
                });
            }
        }
        return this.getCampaignSnapshot(gameState);
    }

    get territories() {
        return this.#territories;
    }

    get bases() {
        return this.#bases;
    }

    getTerritoryConfig() {
        if (!this.#territories || !this.#bases) return null;
        return {
            redBaseId: this.#bases.red.areaId,
            blueBaseId: this.#bases.blue.areaId,
            redTerritory: [...this.#territories.red],
            blueTerritory: [...this.#territories.blue]
        };
    }

    #calculateInfluence(gameState) {
        if (!this.#territories) throw new TypeError('Campaign territories are not initialized');
        const nodes = gameState.getAliveNodes();
        const result = {};
        for (const area of this.mapManager.areas) {
            const influence = { red: 0, blue: 0 };
            for (const node of nodes) {
                const distance = Math.hypot(
                    node.x - area.center[0],
                    node.y - area.center[1]
                ) / this.#distanceUnit;
                const value = Math.max(0, INFLUENCE_MAXIMUM - INFLUENCE_DECAY * distance);
                influence[node.owner] = Math.max(influence[node.owner], value);
            }
            const areaBonus = this.#tactical?.getInfluenceBonus(area.id);
            if (areaBonus) {
                influence.red += areaBonus.red;
                influence.blue += areaBonus.blue;
            }
            result[area.id] = influence;
        }
        return result;
    }

    #getStableCandidate(influence) {
        if (!influence) return null;
        const redWins = influence.red >= CONTROL_MINIMUM &&
            influence.red - influence.blue >= CONTROL_MARGIN;
        const blueWins = influence.blue >= CONTROL_MINIMUM &&
            influence.blue - influence.red >= CONTROL_MARGIN;
        if (redWins) return 'red';
        if (blueWins) return 'blue';
        return null;
    }

    #getPreliminaryOwner(influence) {
        if (!influence || influence.red === influence.blue) return null;
        const owner = influence.red > influence.blue ? 'red' : 'blue';
        return influence[owner] > 0 ? owner : null;
    }

    getCampaignSnapshot(gameState) {
        if (!this.#territories) throw new TypeError('Campaign territories are not initialized');
        const influence = this.#calculateInfluence(gameState);
        const controlByArea = {};
        const stableOwnerByArea = {};
        const pendingControlByArea = {};
        const counts = {
            red: { preliminary: 0, stable: 0 },
            blue: { preliminary: 0, stable: 0 },
            neutral: 0
        };

        for (const area of this.mapManager.areas) {
            const areaId = area.id;
            const stableOwner = this.#stableOwners.get(areaId) || null;
            const preliminaryOwner = this.#getPreliminaryOwner(influence[areaId]);
            const owner = stableOwner || preliminaryOwner;
            const status = stableOwner ? 'stable' : preliminaryOwner ? 'preliminary' : 'neutral';
            const pending = this.#pendingControl.get(areaId);
            controlByArea[areaId] = {
                owner,
                status,
                redInfluence: Number(influence[areaId].red.toFixed(1)),
                blueInfluence: Number(influence[areaId].blue.toFixed(1)),
                territoryOwner: this.#territories.ownerByArea[areaId]
            };
            stableOwnerByArea[areaId] = stableOwner || 'neutral';
            if (pending) {
                pendingControlByArea[areaId] = {
                    side: pending.side,
                    completedTurns: { ...pending.completedTurns }
                };
            }
            if (stableOwner) counts[stableOwner].stable++;
            else if (preliminaryOwner) counts[preliminaryOwner].preliminary++;
            else counts.neutral++;
        }

        return freezeSnapshot({
            round: this.#round,
            sourceEssence: { ...this.#sourceEssence },
            lastIncome: { ...this.#lastIncome },
            incomeBreakdown: {
                red: { ...this.#incomeBreakdown.red },
                blue: { ...this.#incomeBreakdown.blue }
            },
            counts,
            bases: this.#bases,
            territories: this.#territories,
            controlByArea,
            stableOwnerByArea,
            pendingControlByArea,
            worldEvolution: this.#world?.getSnapshot() || null
        });
    }

    getMapOverlay(gameState) {
        if (!this.#territories || !gameState) return null;
        const snapshot = this.getCampaignSnapshot(gameState);
        return {
            ownerByArea: this.#territories.ownerByArea,
            controlByArea: snapshot.controlByArea,
            tactical: this.getTacticalSnapshot(gameState),
            worldEvolution: this.#world?.getSnapshot() || null
        };
    }


    getLegalGrowthAreas(gameState, parentNode, areaIds, options = {}) {
        if (!Array.isArray(areaIds)) throw new TypeError('areaIds 必须是区域 ID 数组');
        return areaIds.filter(areaId => this.canGrow(gameState, parentNode, areaId, options).allowed);
    }

    canGrow(gameState, parentNode, targetAreaId, options = {}) {
        if (!gameState || !parentNode || !this.#tactical) {
            return { allowed: false, reason: '战役模式尚未完成初始化' };
        }
        const validation = this.#campaignRuleEngine.canGrow(gameState, parentNode, targetAreaId, options);
        if (!validation.allowed) return validation;
        if (this.#world?.isAreaGrowthBlocked(targetAreaId)) {
            return { allowed: false, reason: '该区域正处于晶化状态，暂时禁止新生长' };
        }
        const tactical = this.#tactical.validateGrowth({
            gameState,
            parentNode,
            targetAreaId,
            path: validation.path,
            side: parentNode.owner,
            campaignSnapshot: this.getCampaignSnapshot(gameState)
        });
        return tactical.allowed ? validation : tactical;
    }

    executeGrowthAction(options) {
        return executeSharedGrowthAction({
            ...options,
            ruleEngine: this.#campaignRuleEngine,
            validateTargetArea: ({ gameState, parentNode, targetAreaId, path }) => {
                if (this.#world?.isAreaGrowthBlocked(targetAreaId)) {
                    return { allowed: false, reason: '该区域正处于晶化状态，暂时禁止新生长' };
                }
                return this.#tactical.validateGrowth({
                    gameState,
                    parentNode,
                    targetAreaId,
                    path,
                    side: parentNode.owner,
                    campaignSnapshot: this.getCampaignSnapshot(gameState)
                });
            }
        });
    }

    getTacticalConfig() {
        return Object.freeze({
            itemCosts: Object.freeze({ ...this.#itemCosts }),
            forbiddenZoneDurationRounds: this.#forbiddenZoneDurationRounds
        });
    }

    useItem(options) {
        if (!this.#tactical) return { ok: false, reason: '战役模式尚未完成初始化' };
        const result = this.#tactical.applyItem({
            ...options,
            cost: options.cost ?? this.#itemCosts[options.itemId],
            expiresAfterRounds: options.expiresAfterRounds ?? this.#forbiddenZoneDurationRounds,
            sourceEssence: this.#sourceEssence
        });
        return result.ok ? { ...result, snapshot: this.getTacticalSnapshot(options.gameState) } : result;
    }

    getTacticalSnapshot(gameState) {
        if (!this.#tactical || !gameState) return null;
        const campaign = this.getCampaignSnapshot(gameState);
        return Object.freeze({
            ...this.#tactical.getSnapshot(),
            boundaryAccess: {
                red: this.#tactical.getBoundarySnapshot('red', gameState, campaign),
                blue: this.#tactical.getBoundarySnapshot('blue', gameState, campaign)
            }
        });
    }

    getWorldEvolutionSnapshot() {
        return this.#world?.getSnapshot() || null;
    }

    investEnergyCore({ eventId, side, gameState } = {}) {
        if (!this.#world || !gameState) return { ok: false, reason: '战役世界尚未初始化' };
        if (!SIDES.includes(side) || gameState.currentTurn !== side || gameState.isGameOver) {
            return { ok: false, reason: '只有当前回合的玩家可以投资能源核心' };
        }
        const result = this.#world.investEnergyCore({
            eventId, side, stableOwners: this.#stableOwners, sourceEssence: this.#sourceEssence
        });
        return result.ok ? { ...result, snapshot: this.getCampaignSnapshot(gameState) } : result;
    }

    recoverProbe({ eventId, side, gameState } = {}) {
        if (!this.#world || !gameState) return { ok: false, reason: '战役世界尚未初始化' };
        if (!SIDES.includes(side) || gameState.currentTurn !== side || gameState.isGameOver) {
            return { ok: false, reason: '只有当前回合的玩家可以回收探测器' };
        }
        const result = this.#world.recoverProbe({
            eventId, side, stableOwners: this.#stableOwners, sourceEssence: this.#sourceEssence
        });
        return result.ok ? { ...result, snapshot: this.getCampaignSnapshot(gameState) } : result;
    }

    registerSpecialAreaEffect(options) {
        if (!this.#tactical) throw new TypeError('Campaign has not been initialized');
        return this.#tactical.registerAreaEffect(options);
    }

    removeSpecialAreaEffect(effectId) {
        return this.#tactical?.removeAreaEffect(effectId) || false;
    }

    onSuccessfulGrowth(gameState, node) {
        if (!this.#tactical) return null;
        const result = this.#tactical.onSuccessfulGrowth(gameState, node);
        this.#tactical.cleanupDestroyedNodes(gameState);
        return result;
    }

    completePlayerTurn(gameState, completedSide) {
        if (!gameState || !SIDES.includes(completedSide) || gameState.currentTurn !== completedSide) {
            throw new TypeError('Campaign turn completion requires the current player side');
        }
        if (!this.#territories) throw new TypeError('Campaign territories are not initialized');
        if (this.#roundSides.has(completedSide)) {
            throw new Error('Campaign player turn was already counted in the current full round');
        }

        this.#tactical?.completePlayerTurn(completedSide);
        const influence = this.#calculateInfluence(gameState);
        for (const area of this.mapManager.areas) {
            const areaId = area.id;
            const candidate = this.#getStableCandidate(influence[areaId]);
            const stableOwner = this.#stableOwners.get(areaId) || null;

            if (stableOwner && stableOwner === candidate) {
                this.#pendingControl.delete(areaId);
                continue;
            }
            if (stableOwner) this.#stableOwners.delete(areaId);

            if (!candidate) {
                this.#pendingControl.delete(areaId);
                continue;
            }

            const pending = this.#pendingControl.get(areaId);
            if (!pending || pending.side !== candidate) {
                this.#pendingControl.set(areaId, {
                    side: candidate,
                    completedTurns: { red: 0, blue: 0 }
                });
                continue;
            }

            // Only turns completed after the confirmation window began count.
            pending.completedTurns[completedSide]++;
            if (pending.completedTurns.red >= 1 && pending.completedTurns.blue >= 1) {
                this.#stableOwners.set(areaId, candidate);
                this.#pendingControl.delete(areaId);
            }
        }

        this.#roundSides.add(completedSide);
        if (this.#roundSides.size === SIDES.length) {
            const territoryIncome = { red: 0, blue: 0 };
            const specialAreaIncome = { red: 0, blue: 0 };
            for (const areaId of this.#territories.neutralAreaIds) {
                const owner = this.#stableOwners.get(areaId);
                if (owner) territoryIncome[owner]++;
            }
            for (const side of SIDES) {
                specialAreaIncome[side] = this.#tactical?.getIncomeBonus(side, this.#stableOwners) || 0;
            }
            const applyRoundIncome = worldEventIncome => {
                for (const side of SIDES) {
                    const baseIncome = 2;
                    const eventIncome = worldEventIncome?.[side] || 0;
                    const total = baseIncome + territoryIncome[side] + specialAreaIncome[side] + eventIncome;
                    this.#sourceEssence[side] += total;
                    this.#lastIncome[side] = total;
                    this.#incomeBreakdown[side] = {
                        base: baseIncome,
                        territory: territoryIncome[side],
                        specialArea: specialAreaIncome[side],
                        worldEvent: eventIncome,
                        total
                    };
                }
            };
            const worldResult = this.#world?.settleFullRound({
                stableOwners: this.#stableOwners,
                sourceEssence: this.#sourceEssence,
                occupiedNodeAreaIds: gameState.getAliveNodes().map(node => node.areaId),
                onIncome: applyRoundIncome
            });
            if (!worldResult) applyRoundIncome({ red: 0, blue: 0 });
            this.#round++;
            this.#tactical?.completeFullRound();
            this.#roundSides.clear();
        }

        return this.getCampaignSnapshot(gameState);
    }

    resolveCombat(gameState, invadingNode, defenderNode) {
        const combat = super.resolveCombat(gameState, invadingNode, defenderNode);
        return this.#tactical?.resolveThornRetaliation(combat, invadingNode) || combat;
    }

    applyCombatResult(gameState, combatResult) {
        const mutation = super.applyCombatResult(gameState, combatResult);
        const retaliated = this.#tactical?.applyThornRetaliation(gameState, combatResult) || [];
        this.#tactical?.cleanupDestroyedNodes(gameState);
        return Object.freeze({
            ...mutation,
            deletedNodeIds: Object.freeze([...new Set([...mutation.deletedNodeIds, ...retaliated])])
        });
    }

    getVictoryResult() {
        // Stage 1 is an open-ended strategic sandbox. Campaign victory
        // objectives are intentionally introduced in the later strategy phase.
        return null;
    }
}

export const CAMPAIGN_RULESET = Object.freeze({
    id: 'campaign',
    rulesVersion: 4,
    createRuntime: options => new CampaignRuleset(options)
});
