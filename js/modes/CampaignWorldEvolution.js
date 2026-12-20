const SIDES = Object.freeze(['red', 'blue']);
const PHASES = Object.freeze(['awakening', 'active', 'turmoil']);
const PHASE_LABELS = Object.freeze({ awakening: '苏醒期', active: '活跃期', turmoil: '动荡期' });
const EVENT_LABELS = Object.freeze({
    geode: '地脉喷涌',
    crystallization: '晶化蔓延',
    energyCore: '远古能源核心',
    probe: '坠落探测器'
});
const DEFAULT_CONFIG = Object.freeze({
    phaseDurations: Object.freeze({ awakening: 4, active: 6, turmoil: 8 }),
    eventChance: Object.freeze({ awakening: 0.28, active: 0.38, turmoil: 0.48 }),
    maxLargeAreaEvents: 2
});

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}
function assertSide(side) {
    if (!SIDES.includes(side)) throw new TypeError('Campaign side must be red or blue');
}
function stableOwner(stableOwners, areaId) {
    return stableOwners instanceof Map ? stableOwners.get(areaId) || null : stableOwners?.[areaId] || null;
}
function unique(values) {
    return [...new Set(values)];
}

/**
 * Campaign world evolution. All periodic mutations are applied only at the
 * full-round boundary. Values in DEFAULT_CONFIG are playtest parameters.
 */
export class CampaignWorldEvolution {
    #map;
    #territoryOwners;
    #baseAreaIds;
    #random;
    #config;
    #round = 0;
    #phase = 'awakening';
    #events = new Map();
    #preview = null;
    #eventLog = [];
    #nextEventId = 1;
    #privateIntel = { red: false, blue: false };
    #privateForecastBySide = { red: null, blue: null };
    #lastStableOwners = new Map();

    constructor({ mapManager, territoryOwnerByArea, baseAreaIds = [], random = Math.random, config = {} } = {}) {
        if (!mapManager || !Array.isArray(mapManager.areas) || !mapManager.adjacency) {
            throw new TypeError('Campaign world evolution requires a generated map and adjacency graph');
        }
        if (!territoryOwnerByArea || typeof territoryOwnerByArea !== 'object') {
            throw new TypeError('Campaign world evolution requires fixed territory ownership');
        }
        if (typeof random !== 'function') throw new TypeError('Campaign world random source must be a function');
        this.#map = mapManager;
        this.#territoryOwners = territoryOwnerByArea;
        this.#baseAreaIds = [...baseAreaIds];
        this.#random = random;
        this.#config = {
            phaseDurations: { ...DEFAULT_CONFIG.phaseDurations, ...(config.phaseDurations || {}) },
            eventChance: { ...DEFAULT_CONFIG.eventChance, ...(config.eventChance || {}) },
            maxLargeAreaEvents: config.maxLargeAreaEvents ?? DEFAULT_CONFIG.maxLargeAreaEvents
        };
        for (const phase of PHASES) {
            const duration = this.#config.phaseDurations[phase];
            const chance = this.#config.eventChance[phase];
            if (!Number.isSafeInteger(duration) || duration < 1) throw new RangeError('Invalid Campaign phase duration: ' + phase);
            if (!Number.isFinite(chance) || chance < 0 || chance > 1) throw new RangeError('Invalid Campaign event chance: ' + phase);
        }
        if (!Number.isSafeInteger(this.#config.maxLargeAreaEvents) || this.#config.maxLargeAreaEvents < 1) {
            throw new RangeError('maxLargeAreaEvents must be a positive integer');
        }
    }

    #log(type, event, detail = {}) {
        this.#eventLog.push({
            id: this.#eventLog.length + 1,
            round: this.#round,
            type,
            eventId: event?.id ?? null,
            eventType: event?.type ?? null,
            detail: clone(detail)
        });
        if (this.#eventLog.length > 160) this.#eventLog.splice(0, this.#eventLog.length - 160);
    }

    #area(id) {
        return this.#map.areas.find(area => area.id === id) || null;
    }

    #distanceMap(startId) {
        const distance = new Map([[startId, 0]]);
        const queue = [startId];
        for (let index = 0; index < queue.length; index++) {
            const current = queue[index];
            for (const next of this.#map.adjacency[current] || []) {
                if (distance.has(next)) continue;
                distance.set(next, distance.get(current) + 1);
                queue.push(next);
            }
        }
        return distance;
    }

    #occupiedSpecialAreaIds() {
        const result = new Set();
        for (const event of this.#events.values()) {
            if (event.status === 'ended') continue;
            for (const id of event.areaIds || []) result.add(id);
        }
        return result;
    }

    #neutralCandidates(stableOwners, extraBlocked = []) {
        const occupied = this.#occupiedSpecialAreaIds();
        for (const id of extraBlocked) occupied.add(id);
        const neutral = this.#map.areas
            .filter(area => this.#territoryOwners[area.id] === 'neutral' &&
                !occupied.has(area.id) &&
                !this.#baseAreaIds.includes(area.id))
            .map(area => area.id);
        if (this.#baseAreaIds.length < 2) return neutral;
        const redDistances = this.#distanceMap(this.#baseAreaIds[0]);
        const blueDistances = this.#distanceMap(this.#baseAreaIds[1]);
        const fair = neutral.filter(id => {
            const red = redDistances.get(id);
            const blue = blueDistances.get(id);
            if (!Number.isFinite(red) || !Number.isFinite(blue)) return false;
            const max = Math.max(red, blue, 1);
            return Math.abs(red - blue) <= Math.max(2, Math.ceil(max * 0.4));
        });
        // Do not fall back to an obviously one-sided map area. If the map
        // has no reasonably balanced candidate, this event roll is skipped.
        const selected = fair;
        const owners = selected.map(id => stableOwner(stableOwners, id));
        if (owners.length && owners.every(owner => owner && owner === owners[0])) return [];
        return selected;
    }

    #pick(values) {
        if (!values.length) return null;
        const index = Math.min(values.length - 1, Math.floor(this.#random() * values.length));
        return values[index];
    }

    #cluster(startId, candidates, minimum = 2, maximum = 4) {
        const allowed = new Set(candidates);
        const result = [startId];
        const frontier = new Set((this.#map.adjacency[startId] || []).filter(id => allowed.has(id)));
        const target = Math.min(maximum, Math.max(minimum, 2 + Math.floor(this.#random() * 3)));
        while (result.length < target && frontier.size) {
            const next = this.#pick([...frontier].sort((a, b) => a - b));
            frontier.delete(next);
            if (result.includes(next)) continue;
            result.push(next);
            for (const neighbor of this.#map.adjacency[next] || []) {
                if (allowed.has(neighbor) && !result.includes(neighbor)) frontier.add(neighbor);
            }
        }
        return result;
    }

    #phaseForRound(round) {
        const awakeningEnd = this.#config.phaseDurations.awakening;
        const activeEnd = awakeningEnd + this.#config.phaseDurations.active;
        return round < awakeningEnd ? 'awakening' : round < activeEnd ? 'active' : 'turmoil';
    }

    #weights() {
        if (this.#phase === 'awakening') return { geode: 5, probe: 4, energyCore: 1, crystallization: 0 };
        if (this.#phase === 'active') return { geode: 3, probe: 3, energyCore: 4, crystallization: 1 };
        return { geode: 2, probe: 2, energyCore: 2, crystallization: 5 };
    }

    #weightedEventType() {
        const weights = this.#weights();
        const entries = Object.entries(weights).filter(([, weight]) => weight > 0);
        const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
        let roll = this.#random() * total;
        for (const [type, weight] of entries) {
            roll -= weight;
            if (roll < 0) return type;
        }
        return entries[entries.length - 1][0];
    }

    #schedulePreview(stableOwners, occupiedNodeAreaIds = []) {
        const eventWindowEnd = this.#config.phaseDurations.awakening +
            this.#config.phaseDurations.active + this.#config.phaseDurations.turmoil;
        if (this.#preview || this.#round >= eventWindowEnd ||
            this.#random() >= this.#config.eventChance[this.#phase]) return;
        const type = this.#weightedEventType();
        const largeCount = [...this.#events.values()].filter(event =>
            event.type === 'crystallization' && event.status !== 'ended'
        ).length;
        if (type === 'crystallization' && largeCount >= this.#config.maxLargeAreaEvents) return;
        const candidates = this.#neutralCandidates(stableOwners,
            type === 'energyCore' ? occupiedNodeAreaIds : []);
        if (!candidates.length) return;
        let areaIds;
        if (type === 'geode') {
            const start = this.#pick(candidates);
            areaIds = this.#cluster(start, candidates);
        } else if (type === 'probe') {
            const pool = [...candidates];
            areaIds = [];
            while (pool.length && areaIds.length < 4) {
                const index = Math.min(pool.length - 1, Math.floor(this.#random() * pool.length));
                areaIds.push(pool.splice(index, 1)[0]);
            }
        } else {
            areaIds = [this.#pick(candidates)];
        }
        if (!areaIds.length) return;
        const privateIntelFor = SIDES.filter(side => this.#privateIntel[side]);
        this.#preview = {
            type,
            dueRound: this.#round + 1,
            candidateAreaIds: areaIds,
            privateIntelFor
        };
        this.#privateIntel = { red: false, blue: false };
        this.#log('preview', { id: null, type }, {
            category: EVENT_LABELS[type],
            candidateAreaIds: this.#preview.privateIntelFor?.length ? [] : areaIds,
            privateIntelFor: this.#preview.privateIntelFor,
            dueRound: this.#preview.dueRound
        });
    }

    #spawnPreview(stableOwners, occupiedNodeAreaIds = []) {
        if (!this.#preview || this.#preview.dueRound > this.#round) return;
        const preview = this.#preview;
        const candidates = new Set(this.#neutralCandidates(stableOwners,
            preview.type === 'energyCore' ? occupiedNodeAreaIds : []));
        let areaIds = preview.candidateAreaIds.filter(id =>
            this.#territoryOwners[id] === 'neutral' && candidates.has(id));
        if (preview.type === 'geode') {
            const available = new Set(this.#neutralCandidates(stableOwners));
            areaIds = areaIds.length ? this.#cluster(areaIds[0], available) : [];
            if (areaIds.length < 2) areaIds = [];
        } else if (preview.type === 'probe') {
            areaIds = areaIds.length ? [this.#pick(areaIds)] : [];
        } else {
            areaIds = areaIds.length ? [areaIds[0]] : [];
        }
        this.#preview = null;
        if (!areaIds.length) {
            this.#log('skipped', { id: null, type: preview.type }, { reason: '没有满足生成条件的中立区域' });
            return;
        }
        const id = this.#nextEventId++;
        let event;
        if (preview.type === 'geode') {
            event = { id, type: 'geode', status: 'active', areaIds, stockByArea: Object.fromEntries(areaIds.map(areaId => [areaId, 4])) };
        } else if (preview.type === 'crystallization') {
            event = { id, type: 'crystallization', status: 'expanding', originAreaId: areaIds[0], areaIds, maxAreaCount: 4, decayStarted: false };
        } else if (preview.type === 'energyCore') {
            const silent = this.#phase === 'awakening';
            event = {
                id, type: 'energyCore', status: silent ? 'silent' : 'preparing', areaIds,
                availableAtRound: silent ? null : this.#round + 1,
                progress: { red: 0, blue: 0 }, owner: null, roundsRemaining: 0,
                activatedOnce: false, activationPending: false
            };
        } else {
            event = { id, type: 'probe', status: 'landed', areaIds, roundsRemaining: 6, intelForSide: null };
        }
        this.#events.set(id, event);
        if (preview.privateIntelFor) event.privateIntelFor = preview.privateIntelFor;
        this.#privateForecastBySide = { red: null, blue: null };
        this.#log('spawned', event, { areaIds: [...areaIds], privateIntelFor: preview.privateIntelFor });
    }

    #advanceCrystallization(event) {
        if (event.status === 'expanding') {
            if (event.areaIds.length >= event.maxAreaCount) {
                event.status = 'decaying';
                event.decayStarted = true;
                this.#log('decay-started', event);
                return;
            }
            const occupied = this.#occupiedSpecialAreaIds();
            const candidates = unique(event.areaIds.flatMap(id => this.#map.adjacency[id] || []))
                .filter(id => this.#territoryOwners[id] === 'neutral' &&
                    !event.areaIds.includes(id) && !occupied.has(id) && !this.#baseAreaIds.includes(id))
                .sort((a, b) => a - b);
            const next = this.#pick(candidates);
            if (next === null) {
                event.status = 'decaying';
                event.decayStarted = true;
                this.#log('decay-started', event, { reason: '没有合法扩张区域' });
                return;
            }
            event.areaIds.push(next);
            this.#log('expanded', event, { areaId: next, areaIds: [...event.areaIds] });
            if (event.areaIds.length >= event.maxAreaCount) {
                event.status = 'decaying';
                event.decayStarted = true;
                this.#log('decay-started', event, { reason: '达到覆盖上限' });
            }
            return;
        }
        if (event.status === 'decaying') {
            const distance = this.#distanceMap(event.originAreaId);
            const leaves = event.areaIds.filter(id =>
                event.areaIds.filter(other => (this.#map.adjacency[id] || []).includes(other)).length <= 1
            );
            const candidates = leaves.length ? leaves : [...event.areaIds];
            candidates.sort((a, b) => (distance.get(b) || 0) - (distance.get(a) || 0) || a - b);
            const removed = candidates[0];
            event.areaIds = event.areaIds.filter(id => id !== removed);
            this.#log('decayed', event, { areaId: removed, remainingAreaIds: [...event.areaIds] });
            if (!event.areaIds.length) this.#end(event, '晶化区域全部消退');
        }
    }

    #end(event, reason) {
        event.status = 'ended';
        event.endedReason = reason;
        event.areaIds = [];
        this.#log('ended', event, { reason });
    }

    settleFullRound({ stableOwners, sourceEssence, occupiedNodeAreaIds = [], onIncome } = {}) {
        const hasBalances = sourceEssence &&
            Number.isSafeInteger(sourceEssence.red) && Number.isSafeInteger(sourceEssence.blue);
        if (!hasBalances && typeof onIncome !== 'function') {
            throw new TypeError('Campaign world settlement requires source-essence balances or an income callback');
        }
        if (onIncome !== undefined && typeof onIncome !== 'function') {
            throw new TypeError('Campaign world income callback must be a function');
        }
        this.#round++;
        const income = { red: 0, blue: 0 };
        const geodeExtractions = [];
        const runningCores = [];
        const activeProbes = [];
        const activeAtStart = [...this.#events.values()].filter(event => event.status !== 'ended');

        // 1. Capture control transitions and calculate all event income from
        // the stable-control snapshot before changing stock or lifecycles.
        for (const event of activeAtStart) {
            for (const areaId of event.areaIds || []) {
                const key = event.id + ':' + areaId;
                const currentOwner = stableOwner(stableOwners, areaId);
                const previousOwner = this.#lastStableOwners.get(key) || null;
                if (previousOwner !== currentOwner) {
                    this.#log('control-changed', event, { areaId, from: previousOwner, to: currentOwner });
                    this.#lastStableOwners.set(key, currentOwner);
                }
            }
            if (event.type === 'geode' && event.status === 'active') {
                for (const areaId of event.areaIds) {
                    const owner = stableOwner(stableOwners, areaId);
                    const stock = event.stockByArea[areaId] || 0;
                    if (owner && stock > 0) {
                        income[owner]++;
                        geodeExtractions.push({ event, areaId });
                        this.#log('resource-extracted', event, {
                            areaId, owner, amount: 1, remainingStock: stock - 1
                        });
                    }
                }
            } else if (event.type === 'energyCore') {
                if (event.status === 'preparing' && this.#round >= event.availableAtRound) {
                    event.status = 'available';
                    this.#log('available', event);
                } else if (event.status === 'running' && event.roundsRemaining > 0) {
                    income[event.owner] += 2;
                    runningCores.push(event);
                    this.#log('core-income', event, {
                        owner: event.owner, amount: 2, roundsRemaining: event.roundsRemaining - 1
                    });
                }
            } else if (event.type === 'probe' && event.status === 'landed') {
                activeProbes.push(event);
            }
        }

        // 2. Settle base, territory, special-area, and world-event income now.
        if (onIncome) onIncome(Object.freeze({ ...income }));
        else for (const side of SIDES) sourceEssence[side] += income[side];

        // Activation is resolved at the full-round boundary, after the final
        // stable-control snapshot is known. A newly activated core starts
        // paying from the next full round, never retroactively.
        for (const event of activeAtStart) {
            if (event.type !== 'energyCore' || event.status !== 'available' || !event.activationPending) continue;
            const controller = stableOwner(stableOwners, event.areaIds[0]);
            const qualifiedSides = SIDES.filter(side => event.progress[side] >= 3);
            if (controller && qualifiedSides.includes(controller)) {
                event.status = 'running';
                event.owner = controller;
                event.roundsRemaining = 5;
                event.activationPending = false;
                this.#log('core-activated', event, {
                    owner: controller, rounds: 5, incomePerRound: 2,
                    qualifiedSides: [...qualifiedSides]
                });
            }
        }

        // 3. Only after income is credited do finite stock and timers advance.
        for (const { event, areaId } of geodeExtractions) {
            event.stockByArea[areaId]--;
        }
        for (const event of activeAtStart) {
            if (event.type === 'geode' && event.status === 'active' &&
                Object.values(event.stockByArea).every(value => value <= 0)) {
                event.status = 'dissolving';
                event.dissolveAtRound = this.#round + 1;
                this.#log('dissolving', event, { reason: '地脉储量耗尽' });
            }
        }
        for (const event of runningCores) {
            event.roundsRemaining--;
            if (event.roundsRemaining === 0) {
                event.status = 'dormant';
                event.activatedOnce = true;
                this.#log('dormant', event, { reason: '运行周期结束' });
            }
        }
        for (const event of activeProbes) {
            event.roundsRemaining--;
            if (event.roundsRemaining <= 0) this.#end(event, '生成后六个完整轮次无人回收');
        }

        // 4. Advance regional evolution and clean up expired effects.
        for (const event of [...this.#events.values()]) {
            if (event.status === 'dissolving' && this.#round >= event.dissolveAtRound) {
                this.#end(event, '地脉消退完成');
            }
            if (event.type === 'crystallization' && event.status !== 'ended') {
                this.#advanceCrystallization(event);
            }
        }

        // 5. Advance the global phase, then spawn and schedule events. Any new
        // event starts affecting ordinary actions in the following round.
        const previousPhase = this.#phase;
        this.#phase = this.#phaseForRound(this.#round);
        if (previousPhase !== this.#phase) {
            this.#log('phase-changed', null, { from: previousPhase, to: this.#phase, label: PHASE_LABELS[this.#phase] });
            if (this.#phase === 'active') {
                for (const event of this.#events.values()) {
                    if (event.type === 'energyCore' && event.status === 'silent' && !event.activatedOnce) {
                        event.status = 'preparing';
                        event.availableAtRound = this.#round + 1;
                        this.#log('core-preparing', event, { availableAtRound: event.availableAtRound });
                    }
                }
            }
        }
        const occupiedNodes = occupiedNodeAreaIds || [];
        this.#spawnPreview(stableOwners, occupiedNodes);
        this.#schedulePreview(stableOwners, occupiedNodes);
        return Object.freeze({ round: this.#round, income: Object.freeze({ ...income }), snapshot: this.getSnapshot() });
    }

    investEnergyCore({ eventId, side, stableOwners, sourceEssence } = {}) {
        assertSide(side);
        const event = this.#events.get(eventId);
        if (!event || event.type !== 'energyCore' || event.status !== 'available') {
            return { ok: false, reason: '该能源核心当前不可投资' };
        }
        const owner = stableOwner(stableOwners, event.areaIds[0]);
        if (owner !== side) return { ok: false, reason: '只有稳定控制能源核心所在区域的一方可以投资' };
        if (!sourceEssence || sourceEssence[side] < 2) return { ok: false, reason: '至少需要 2 点源质才能投资' };
        if (event.progress[side] >= 3) return { ok: false, reason: '本方激活进度已达到上限' };
        sourceEssence[side] -= 2;
        event.progress[side]++;
        this.#log('core-invested', event, { side, cost: 2, progress: event.progress[side] });
        if (event.progress[side] >= 3) {
            event.activationPending = true;
            this.#log('core-activation-pending', event, { side, progress: 3 });
        }
        return {
            ok: true, cost: 2, progress: event.progress[side],
            status: event.status, activationPending: event.activationPending
        };
    }

    recoverProbe({ eventId, side, stableOwners, sourceEssence } = {}) {
        assertSide(side);
        const event = this.#events.get(eventId);
        if (!event || event.type !== 'probe' || event.status !== 'landed') {
            return { ok: false, reason: '该探测器残骸已经失效或不存在' };
        }
        if (stableOwner(stableOwners, event.areaIds[0]) !== side) {
            return { ok: false, reason: '只有稳定控制残骸所在区域的一方可以回收' };
        }
        if (!sourceEssence || sourceEssence[side] < 1) return { ok: false, reason: '回收需要 1 点源质' };
        sourceEssence[side] -= 1;
        sourceEssence[side] += 5;
        this.#end(event, '已回收');
        const previewAlreadyAnnounced = Boolean(this.#preview);
        if (previewAlreadyAnnounced) {
            // The current public preview has already been announced. The
            // reward therefore applies privately to the next not-yet-announced preview.
            this.#privateIntel[side] = true;
        } else {
            const candidates = this.#neutralCandidates(stableOwners);
            const pool = [...candidates];
            const candidateAreaIds = [];
            while (pool.length && candidateAreaIds.length < 3) {
                const index = Math.min(pool.length - 1, Math.floor(this.#random() * pool.length));
                candidateAreaIds.push(pool.splice(index, 1)[0]);
            }
            const nextPhase = this.#phase === 'awakening' ? '活跃期'
                : this.#phase === 'active' ? '动荡期' : '后续世界演化';
            this.#privateForecastBySide[side] = { nextPhase, candidateAreaIds };
        }
        this.#log('probe-recovered', event, { side, cost: 1, reward: 5, netGain: 4, privateIntel: true });
        this.#log('intel-granted', null, {
            side, previewAlreadyAnnounced,
            forecastAreaCount: this.#privateForecastBySide[side]?.candidateAreaIds.length || 0
        });
        return { ok: true, cost: 1, reward: 5, netGain: 4 };
    }

    getSnapshot() {
        const events = [...this.#events.values()].map(event => clone(event));
        const preview = this.#preview ? {
            type: this.#preview.type,
            label: EVENT_LABELS[this.#preview.type],
            dueRound: this.#preview.dueRound,
            candidateAreaIds: this.#preview.privateIntelFor?.length ? [] : [...this.#preview.candidateAreaIds],
            intelBySide: {
                red: this.#preview.privateIntelFor?.includes('red') ? [...this.#preview.candidateAreaIds] : [],
                blue: this.#preview.privateIntelFor?.includes('blue') ? [...this.#preview.candidateAreaIds] : []
            },
            privateIntelFor: this.#preview.privateIntelFor
        } : null;
        const phaseEndsAtRound = this.#phase === 'awakening'
            ? this.#config.phaseDurations.awakening
            : this.#phase === 'active'
                ? this.#config.phaseDurations.awakening + this.#config.phaseDurations.active
                : this.#config.phaseDurations.awakening + this.#config.phaseDurations.active +
                    this.#config.phaseDurations.turmoil;
        const nextPhase = this.#phase === 'awakening' ? 'active'
            : this.#phase === 'active' ? 'turmoil' : null;
        const phasePreview = nextPhase && this.#round + 1 === phaseEndsAtRound
            ? { phase: nextPhase, label: PHASE_LABELS[nextPhase], dueRound: phaseEndsAtRound }
            : null;
        return Object.freeze({
            round: this.#round,
            phase: this.#phase,
            phaseLabel: PHASE_LABELS[this.#phase],
            phaseEndsAtRound,
            phasePreview,
            events,
            preview,
            pendingIntelBySide: { ...this.#privateIntel },
            privateForecastBySide: clone(this.#privateForecastBySide),
            eventLog: this.#eventLog.map(entry => clone(entry)),
            config: clone(this.#config)
        });
    }

    isAreaGrowthBlocked(areaId) {
        return [...this.#events.values()].some(event =>
            event.type === 'crystallization' && event.status !== 'ended' && event.areaIds.includes(areaId)
        );
    }
}

export const CAMPAIGN_WORLD_EVENT_LABELS = EVENT_LABELS;
