import { ClassicRuleset } from './ClassicRuleset.js';

const SIDES = Object.freeze(['red', 'blue']);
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
 * Exploratory Campaign ruleset.
 *
 * It deliberately reuses Classic node growth and combat while keeping
 * territory control and the source-essence economy in a separate mode-owned
 * state. This first prototype has no Campaign victory condition.
 */
export class CampaignRuleset extends ClassicRuleset {
    #territories = null;
    #stableOwners = new Map();
    #pendingControl = new Map();
    #roundSides = new Set();
    #sourceEssence = { red: 0, blue: 0 };
    #lastIncome = { red: 0, blue: 0 };
    #round = 0;
    #distanceUnit = 1;

    constructor(options = {}) {
        super({ mapManager: options.mapManager });
        this.id = 'campaign';
        this.rulesVersion = 1;
        this.initialRootCount = 3;
        this.mapManager = options.mapManager;
        this.#distanceUnit = Math.sqrt(
            (this.mapManager.width * this.mapManager.height) / Math.max(1, this.mapManager.areas.length)
        );
    }

    getInitialRootCount() {
        return this.initialRootCount;
    }

    initializeCampaign(gameState, redBaseId, blueBaseId) {
        if (!gameState || typeof gameState.getAliveNodes !== 'function') {
            throw new TypeError('Campaign initialization requires a GameState');
        }
        this.#territories = createTerritoryPartition(this.mapManager, redBaseId, blueBaseId);
        this.#stableOwners.clear();
        this.#pendingControl.clear();
        this.#roundSides.clear();
        this.#sourceEssence = { red: 0, blue: 0 };
        this.#lastIncome = { red: 0, blue: 0 };
        this.#round = 0;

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
            controlByArea[areaId] = {
                owner,
                status,
                redInfluence: Number(influence[areaId].red.toFixed(1)),
                blueInfluence: Number(influence[areaId].blue.toFixed(1)),
                territoryOwner: this.#territories.ownerByArea[areaId]
            };
            stableOwnerByArea[areaId] = stableOwner || 'neutral';
            if (stableOwner) counts[stableOwner].stable++;
            else if (preliminaryOwner) counts[preliminaryOwner].preliminary++;
            else counts.neutral++;
        }

        return freezeSnapshot({
            round: this.#round,
            sourceEssence: { ...this.#sourceEssence },
            lastIncome: { ...this.#lastIncome },
            counts,
            territories: this.#territories,
            controlByArea,
            stableOwnerByArea
        });
    }

    completePlayerTurn(gameState, completedSide) {
        if (!gameState || !SIDES.includes(completedSide) || gameState.currentTurn !== completedSide) {
            throw new TypeError('Campaign turn completion requires the current player side');
        }
        if (!this.#territories) throw new TypeError('Campaign territories are not initialized');

        const influence = this.#calculateInfluence(gameState);
        for (const area of this.mapManager.areas) {
            const areaId = area.id;
            const candidate = this.#getStableCandidate(influence[areaId]);
            const stableOwner = this.#stableOwners.get(areaId) || null;

            if (stableOwner && stableOwner === candidate) continue;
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

            pending.completedTurns[completedSide]++;
            if (pending.completedTurns.red >= 1 && pending.completedTurns.blue >= 1) {
                this.#stableOwners.set(areaId, candidate);
                this.#pendingControl.delete(areaId);
            }
        }

        this.#roundSides.add(completedSide);
        const roundCompleted = this.#roundSides.size === 2;
        if (roundCompleted) {
            const snapshot = this.getCampaignSnapshot(gameState);
            const income = { red: 2, blue: 2 };
            for (const areaId of this.#territories.neutralAreaIds) {
                const owner = this.#stableOwners.get(areaId);
                if (owner) income[owner]++;
            }
            for (const side of SIDES) this.#sourceEssence[side] += income[side];
            this.#lastIncome = income;
            this.#round++;
            this.#roundSides.clear();
        }

        return this.getCampaignSnapshot(gameState);
    }

    getVictoryResult() {
        return null;
    }
}

export const CAMPAIGN_RULESET = Object.freeze({
    id: 'campaign',
    rulesVersion: 1,
    createRuntime: options => new CampaignRuleset(options)
});
