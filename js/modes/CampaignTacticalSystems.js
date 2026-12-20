const SIDES = Object.freeze(['red', 'blue']);
const ITEM_IDS = Object.freeze(['thorn', 'forbidden-zone', 'ambush', 'seal', 'accelerate', 'fragment']);

function assertSide(side) {
    if (!SIDES.includes(side)) throw new TypeError('Campaign item owner must be red or blue');
}
function copy(value) {
    return JSON.parse(JSON.stringify(value));
}
function portalId(a, b) {
    return a < b ? `${a}:${b}` : `${b}:${a}`;
}

/**
 * Campaign tactical state. Costs and duration are supplied by the scenario
 * because the current game design has not fixed those values yet.
 * This module deliberately contains no special-node implementation.
 */
export class CampaignTacticalSystems {
    #mapManager;
    #territoryOwnerByArea;
    #boundarySegments = new Map();
    #nodeItems = new Map();
    #areaEffects = new Map();
    #traps = new Map();
    #sealedNodes = new Map();
    #growthBoosts = new Set();
    #sideTurns = { red: 0, blue: 0 };
    #round = 0;
    #nextEffectId = 1;

    constructor({ mapManager, territoryOwnerByArea, minimumBoundaryCoverage = 0.5 } = {}) {
        if (!mapManager || !Array.isArray(mapManager.areas)) {
            throw new TypeError('Campaign tactical systems require a generated Voronoi map');
        }
        if (!territoryOwnerByArea || typeof territoryOwnerByArea !== 'object') {
            throw new TypeError('Campaign tactical systems require fixed territory ownership');
        }
        if (!Number.isFinite(minimumBoundaryCoverage) ||
            minimumBoundaryCoverage <= 0 || minimumBoundaryCoverage > 1) {
            throw new RangeError('minimumBoundaryCoverage must be in (0, 1]');
        }
        this.#mapManager = mapManager;
        this.#territoryOwnerByArea = territoryOwnerByArea;
        this.minimumBoundaryCoverage = minimumBoundaryCoverage;
        this.#buildBoundarySegments();
    }

    #buildBoundarySegments() {
        for (const portal of Object.values(this.#mapManager.portals || {})) {
            const ownerA = this.#territoryOwnerByArea[portal.a1];
            const ownerB = this.#territoryOwnerByArea[portal.a2];
            if (!ownerA || !ownerB || ownerA === ownerB) continue;
            const fixedOwner = ownerA === 'neutral' ? ownerB : ownerA;
            const neutralAreaId = ownerA === 'neutral' ? portal.a1 : portal.a2;
            if (!SIDES.includes(fixedOwner) || this.#territoryOwnerByArea[neutralAreaId] !== 'neutral') continue;
            const id = portalId(portal.a1, portal.a2);
            const segment = Object.freeze({
                id,
                territoryAreaId: ownerA === fixedOwner ? portal.a1 : portal.a2,
                neutralAreaId,
                p1: [...portal.p1],
                p2: [...portal.p2],
                length: portal.length
            });
            const key = `${fixedOwner}:${segment.territoryAreaId}`;
            if (!this.#boundarySegments.has(key)) this.#boundarySegments.set(key, []);
            this.#boundarySegments.get(key).push(segment);
        }
    }

    getBoundarySnapshot(side, gameState, campaignSnapshot) {
        assertSide(side);
        const enemy = side === 'red' ? 'blue' : 'red';
        const aliveNodes = gameState.getAliveNodesByOwner(side);
        const byTerritory = {};
        const openSegmentIds = new Set();

        for (const area of this.#mapManager.areas) {
            if (this.#territoryOwnerByArea[area.id] !== enemy) continue;
            const segments = this.#boundarySegments.get(`${enemy}:${area.id}`) || [];
            if (!segments.length) continue;
            const qualifying = segments.filter(segment => {
                const control = campaignSnapshot.controlByArea[segment.neutralAreaId];
                const hasConnectedNode = aliveNodes.some(node => node.areaId === segment.neutralAreaId);
                return hasConnectedNode && control?.status === 'stable' && control.owner === side;
            });
            const coverage = qualifying.reduce((sum, segment) => sum + segment.length, 0) /
                segments.reduce((sum, segment) => sum + segment.length, 0);
            const open = coverage >= this.minimumBoundaryCoverage;
            if (open) for (const segment of qualifying) openSegmentIds.add(segment.id);
            byTerritory[area.id] = {
                territoryAreaId: area.id,
                totalSegments: segments.length,
                qualifyingSegments: qualifying.length,
                coverage: Number(coverage.toFixed(3)),
                open,
                segments: segments.map(segment => ({
                    id: segment.id,
                    neutralAreaId: segment.neutralAreaId,
                    open: open && qualifying.some(item => item.id === segment.id),
                    p1: [...segment.p1],
                    p2: [...segment.p2]
                }))
            };
        }
        return Object.freeze({
            side,
            minimumCoverage: this.minimumBoundaryCoverage,
            openSegmentIds: Object.freeze([...openSegmentIds]),
            byTerritory: Object.freeze(byTerritory)
        });
    }

    validateGrowth({ gameState, parentNode, targetAreaId, path, side, campaignSnapshot }) {
        assertSide(side);
        if (this.isAreaGrowthBlocked(targetAreaId)) {
            return { allowed: false, reason: '目标区域当前处于禁区或其他禁止生长效果内' };
        }
        const seal = this.#sealedNodes.get(parentNode.id);
        if (seal && seal.owner === side && this.#sideTurns[side] < seal.expiresAfterSideTurn) {
            return { allowed: false, reason: '该节点受到《封印》影响，本回合不能用于生长' };
        }

        const boundary = this.getBoundarySnapshot(side, gameState, campaignSnapshot);
        for (let index = 1; index < path.length; index++) {
            const from = path[index - 1];
            const to = path[index];
            if (this.#territoryOwnerByArea[to] !== (side === 'red' ? 'blue' : 'red')) continue;
            const id = portalId(from, to);
            if (!boundary.openSegmentIds.includes(id)) {
                return { allowed: false, reason: '进入敌方专属领土需要开放对应的局部边界段' };
            }
        }
        return { allowed: true };
    }


    getAreaEffectsForArea(areaId) {
        return [...this.#areaEffects.values()]
            .filter(effect => effect.areaIds.includes(areaId))
            .map(copy);
    }

    getInfluenceBonus(areaId) {
        const result = { red: 0, blue: 0 };
        for (const effect of this.#areaEffects.values()) {
            if (!effect.areaIds.includes(areaId)) continue;
            for (const side of SIDES) {
                const value = effect.effects.influenceBonusBySide?.[side] ?? 0;
                if (Number.isFinite(value)) result[side] += value;
            }
        }
        return result;
    }

    getIncomeBonus(side, stableOwners) {
        assertSide(side);
        let total = 0;
        for (const effect of this.#areaEffects.values()) {
            const configured = effect.effects.sourceEssencePerStableArea;
            const value = typeof configured === 'number'
                ? configured
                : configured?.[side] ?? 0;
            if (!Number.isFinite(value) || value < 0) continue;
            for (const areaId of effect.areaIds) {
                if (stableOwners.get(areaId) === side) total += value;
            }
        }
        return total;
    }

    isAreaGrowthBlocked(areaId) {
        for (const effect of this.#areaEffects.values()) {
            if (effect.areaIds.includes(areaId) && effect.effects.growthBlockedFor?.length) {
                return true;
            }
        }
        return false;
    }


    registerAreaEffect({ owner = null, areaIds, effects, expiresAfterRounds = null } = {}) {
        if (owner !== null) assertSide(owner);
        if (!Array.isArray(areaIds) || areaIds.length === 0 ||
            !areaIds.every(id => this.#mapManager.areas.some(area => area.id === id))) {
            throw new TypeError('Special area effects require one or more valid map area IDs');
        }
        if (!effects || typeof effects !== 'object' || Array.isArray(effects)) {
            throw new TypeError('Special area effects must be an object');
        }
        for (const side of SIDES) {
            const bonus = effects.influenceBonusBySide?.[side];
            if (bonus !== undefined && !Number.isFinite(bonus)) {
                throw new TypeError('Influence bonuses must be finite numbers');
            }
            const income = typeof effects.sourceEssencePerStableArea === 'number'
                ? effects.sourceEssencePerStableArea
                : effects.sourceEssencePerStableArea?.[side];
            if (income !== undefined && (!Number.isFinite(income) || income < 0)) {
                throw new RangeError('Special-area source-essence income must be non-negative');
            }
        }
        if (expiresAfterRounds !== null &&
            (!Number.isSafeInteger(expiresAfterRounds) || expiresAfterRounds < 1)) {
            throw new RangeError('expiresAfterRounds must be a positive integer or null');
        }
        const id = this.#nextEffectId++;
        this.#areaEffects.set(id, {
            id,
            type: 'special-area',
            owner,
            areaIds: [...new Set(areaIds)],
            effects: copy(effects),
            expiresAtRound: expiresAfterRounds === null ? null : this.#round + expiresAfterRounds
        });
        return id;
    }

    removeAreaEffect(effectId) {
        return this.#areaEffects.delete(effectId);
    }

    applyItem({ itemId, owner, gameState, sourceEssence, cost, targetNodeId = null,
        targetAreaIds = null, expiresAfterRounds = null } = {}) {
        assertSide(owner);
        if (!ITEM_IDS.includes(itemId)) return { ok: false, reason: '未知道具' };
        if (!gameState || gameState.currentTurn !== owner || gameState.isGameOver) {
            return { ok: false, reason: '只有当前回合所属方可以使用道具' };
        }
        if (!Number.isSafeInteger(cost) || cost < 0) {
            return { ok: false, reason: '道具成本尚未配置，必须提供非负整数成本' };
        }
        if (!sourceEssence || !Number.isSafeInteger(sourceEssence[owner]) || sourceEssence[owner] < cost) {
            return { ok: false, reason: '源质不足' };
        }
        const node = targetNodeId === null ? null : gameState.getNode(targetNodeId);
        const alive = node && !node.isDestroyed;

        if (itemId === 'thorn') {
            if (!alive || node.owner !== owner) return { ok: false, reason: '《荆棘》必须作用于己方存活节点' };
            if (this.#nodeItems.has(node.id)) return { ok: false, reason: '该节点已有长期道具' };
            this.#nodeItems.set(node.id, { id: 'thorn', owner });
        } else if (itemId === 'forbidden-zone') {
            if (!Array.isArray(targetAreaIds) || targetAreaIds.length === 0 ||
                !targetAreaIds.every(id => this.#mapManager.areas.some(area => area.id === id))) {
                return { ok: false, reason: '《禁区》必须指定至少一个有效地图区域' };
            }
            if (!Number.isSafeInteger(expiresAfterRounds) || expiresAfterRounds < 1) {
                return { ok: false, reason: '《禁区》的持续轮数尚未配置' };
            }
            this.#areaEffects.set(this.#nextEffectId++, {
                id: 'forbidden-zone',
                owner,
                areaIds: [...new Set(targetAreaIds)],
                effects: { growthBlockedFor: ['red', 'blue'] },
                expiresAtRound: this.#round + expiresAfterRounds
            });
        } else if (itemId === 'ambush') {
            if (!Number.isSafeInteger(targetAreaIds?.[0]) ||
                !this.#mapManager.areas.some(area => area.id === targetAreaIds[0])) {
                return { ok: false, reason: '《伏击》必须指定一个有效地图区域' };
            }
            if (gameState.getAliveNodes().some(item => item.areaId === targetAreaIds[0])) {
                return { ok: false, reason: '《伏击》只能布置在当前没有存活节点的空区域' };
            }
            if (this.#traps.has(targetAreaIds[0])) return { ok: false, reason: '该区域已经存在陷阱' };
            this.#traps.set(targetAreaIds[0], { owner, type: 'ambush' });
        } else if (itemId === 'seal') {
            if (!alive || node.owner === owner) return { ok: false, reason: '《封印》必须指定敌方存活节点' };
            this.#sealedNodes.set(node.id, {
                owner: node.owner,
                expiresAfterSideTurn: this.#sideTurns[node.owner] + 1
            });
        } else if (itemId === 'accelerate') {
            if (!alive || node.owner !== owner) return { ok: false, reason: '《催生》必须指定己方存活节点' };
            return { ok: false, reason: '《催生》的额外节点顺序及每回合行动上限冲突尚未定义，未消耗道具或源质' };
        } else {
            return { ok: false, reason: '《断章》的传播边界与节点结算顺序尚未明确，暂不执行' };
        }

        sourceEssence[owner] -= cost;
        return { ok: true, itemId, owner, cost };
    }

    onSuccessfulGrowth(gameState, node) {
        const trap = this.#traps.get(node.areaId);
        if (!trap || trap.owner === node.owner) return null;
        this.#traps.delete(node.areaId);
        const deletedNodeIds = gameState.deleteNodes([node.id]);
        return Object.freeze({
            type: 'ambush',
            owner: trap.owner,
            triggeredAgainst: node.owner,
            targetNodeId: node.id,
            deletedNodeIds: Object.freeze([...deletedNodeIds])
        });
    }

    resolveThornRetaliation(combatResult, invadingNode) {
        if (!combatResult || !invadingNode) return combatResult;
        const triggered = combatResult.nodesToDelete.some(id => this.#nodeItems.get(id)?.id === 'thorn');
        if (!triggered) return combatResult;
        return {
            ...combatResult,
            thornRetaliationNodeId: invadingNode.id
        };
    }

    applyThornRetaliation(gameState, combatResult) {
        const nodeId = combatResult?.thornRetaliationNodeId;
        if (!Number.isSafeInteger(nodeId)) return [];
        const node = gameState.getNode(nodeId);
        if (!node || node.isDestroyed) return [];
        return gameState.deleteNodes([nodeId]);
    }

    cleanupDestroyedNodes(gameState) {
        for (const nodeId of this.#nodeItems.keys()) {
            const node = gameState.getNode(nodeId);
            if (!node || node.isDestroyed) this.#nodeItems.delete(nodeId);
        }
        for (const nodeId of this.#sealedNodes.keys()) {
            const node = gameState.getNode(nodeId);
            if (!node || node.isDestroyed) this.#sealedNodes.delete(nodeId);
        }
        for (const nodeId of this.#growthBoosts) {
            const node = gameState.getNode(nodeId);
            if (!node || node.isDestroyed) this.#growthBoosts.delete(nodeId);
        }
    }

    completePlayerTurn(side) {
        assertSide(side);
        this.#sideTurns[side]++;
        for (const [nodeId, seal] of this.#sealedNodes) {
            if (seal.owner === side && this.#sideTurns[side] >= seal.expiresAfterSideTurn) {
                this.#sealedNodes.delete(nodeId);
            }
        }
    }

    completeFullRound() {
        this.#round++;
        for (const [id, effect] of this.#areaEffects) {
            if (effect.expiresAtRound !== null && effect.expiresAtRound <= this.#round) this.#areaEffects.delete(id);
        }
    }

    getSnapshot() {
        return Object.freeze({
            round: this.#round,
            sideTurns: { ...this.#sideTurns },
            nodeItems: Object.fromEntries([...this.#nodeItems].map(([id, value]) => [id, { ...value }])),
            areaEffects: [...this.#areaEffects.values()].map(copy),
            traps: Object.fromEntries([...this.#traps].map(([id, value]) => [id, { ...value }])),
            sealedNodes: Object.fromEntries([...this.#sealedNodes].map(([id, value]) => [id, { ...value }])),
            growthBoosts: [...this.#growthBoosts]
        });
    }
}

export const CAMPAIGN_ITEM_IDS = ITEM_IDS;
