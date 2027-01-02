import { QUICK_DEFAULTS } from './QuickTopologyState.js';
import {
    applyQuickBudgetIncome, getQuickReliableBeaconChain,
    isQuickEdgeUnstable, isQuickNodePruned
} from './QuickExtensionSystem.js';
function hash(value) {
    let result = 2166136261;
    for (const char of String(value)) { result ^= char.charCodeAt(0); result = Math.imul(result, 16777619); }
    return result >>> 0;
}
function graphDistance(adjacency, start, target, limit = Infinity) {
    if (start === target) return 0;
    const queue = [[start,0]], visited = new Set([start]);
    for (let i=0;i<queue.length;i++) {
        const [current,distance] = queue[i];
        if (distance >= limit) continue;
        for (const next of adjacency[current] || []) {
            if (next === target) return distance+1;
            if (visited.has(next)) continue;
            visited.add(next); queue.push([next,distance+1]);
        }
    }
    return Infinity;
}
export function selectQuickBeaconCandidates(mapManager, count = QUICK_DEFAULTS.beaconCount, seed = 0, excludedAreaIds = [], baseAreaIds = null) {
    const areas = mapManager?.areas, adjacency = mapManager?.adjacency;
    if (!Array.isArray(areas) || areas.length < count || !adjacency || typeof adjacency !== 'object' || !Array.isArray(excludedAreaIds)) {
        throw new TypeError('Quick beacon selection requires enough map areas and adjacency');
    }
    const center = areas.reduce((sum, area) => [sum[0]+area.center[0]/areas.length,sum[1]+area.center[1]/areas.length],[0,0]);
    const excluded = new Set(excludedAreaIds);
    const sideDistance = (side, areaId) => {
        const bases = Array.isArray(baseAreaIds?.[side]) ? baseAreaIds[side] : [];
        if (!bases.length) return null;
        const distances = bases.map(baseId => graphDistance(adjacency, baseId, areaId));
        return Math.min(...distances.map(value => Number.isFinite(value) ? value : areas.length + 1));
    };
    const allRanked = areas.map(area => {
        const redDistance = sideDistance('red', area.id);
        const blueDistance = sideDistance('blue', area.id);
        return {
            id: area.id,
            centrality: Math.hypot(area.center[0]-center[0],area.center[1]-center[1]),
            distanceBalance: redDistance === null || blueDistance === null ? 0 : Math.abs(redDistance-blueDistance),
            tie: hash(String(seed)+':'+area.id)
        };
    }).sort((a,b)=>a.distanceBalance-b.distanceBalance||a.centrality-b.centrality||a.tie-b.tie||a.id-b.id);
    const ranked = allRanked.filter(area => !excluded.has(area.id));
    const selected=[];
    for(const candidate of ranked) {
        if(selected.every(id=>graphDistance(adjacency,id,candidate.id,1)>1)) selected.push(candidate.id);
        if(selected.length===count) break;
    }
    if(selected.length<count) for(const candidate of allRanked) {
        if(!selected.includes(candidate.id)) selected.push(candidate.id);
        if(selected.length===count) break;
    }
    return Object.freeze(selected);
}
export function getQuickBeaconController(gameState, areaId, quick = null) {
    const occupants=gameState.getAliveNodes().filter(node=>
        node.areaId===areaId && !isQuickNodePruned(quick, node.id));
    if(!occupants.length) return null;
    const owners=new Set(occupants.map(node=>node.owner));
    return owners.size===1?occupants[0].owner:null;
}
export function refreshQuickBeaconControl(gameState, state) {
    const changes = [];
    for (const beacon of state.beacons) {
        if (!['active', 'linked'].includes(beacon.status)) continue;
        const controller = getQuickBeaconController(gameState, beacon.areaId, state);
        if (beacon.status === 'linked') {
            const chain = getQuickReliableBeaconChain(gameState, state, beacon.linkedBy, beacon);
            if (controller !== beacon.linkedBy || !chain) {
                const previous = beacon.linkedBy;
                beacon.status = 'active';
                beacon.linkedBy = null;
                beacon.linkTurn = null;
                beacon.stabilizeAtTurn = null;
                beacon.progressOwner = null;
                beacon.stableRounds = 0;
                if (previous && state.extensionStatistics) state.extensionStatistics.linksBroken[previous]++;
                const event = {
                    type: 'BEACON_LINK_BROKEN', round: state.round,
                    beaconId: beacon.id, areaId: beacon.areaId, side: previous
                };
                state.eventLog.push(event);
                changes.push(Object.freeze(event));
            }
            continue;
        }
        if (controller === beacon.progressOwner) continue;
        const previous = beacon.progressOwner;
        beacon.progressOwner = controller;
        beacon.stableRounds = 0;
        const event = {
            type: 'beacon-control-changed', round: state.round,
            beaconId: beacon.id, areaId: beacon.areaId, previous, controller
        };
        state.eventLog.push(event);
        changes.push(Object.freeze(event));
    }
    return Object.freeze(changes);
}

function captureQuickBeacon(gameState, state, beacon, side, { relay = null } = {}) {
    beacon.status = 'captured';
    beacon.capturedBy = side;
    beacon.capturedTurn = state.turnSequence ?? state.ply;
    beacon.progressOwner = side;
    beacon.linkedBy = null;
    beacon.linkTurn = null;
    beacon.stabilizeAtTurn = null;
    state.beaconScore[side] += QUICK_DEFAULTS.beaconScore;
    state.statistics.beaconsCaptured[side]++;
    if (state.rulesetVersion === '1.1') {
        applyQuickBudgetIncome(state, side, QUICK_DEFAULTS.beaconReward, 'beacon-captured');
        if (relay) {
            relay.overloaded = true;
            relay.overloadRemaining = 2;
            state.eventLog.push({
                type: 'RELAY_OVERLOADED', round: state.round, side,
                beaconId: relay.beaconId, areaId: relay.areaId, remainingTurns: 2
            });
        } else if (state.extensions?.beaconRelay) {
            state.relays.push({
                beaconId: beacon.id, areaId: beacon.areaId, owner: side,
                overloaded: false, overloadRemaining: 0
            });
        }
        if (state.extensions?.beaconStability) state.extensionStatistics.stabilized[side]++;
    } else {
        changeBudget(state, side, QUICK_DEFAULTS.beaconReward, 'beacon-captured');
    }
    const event = { type: 'beacon-captured', round: state.round, beaconId: beacon.id, areaId: beacon.areaId, side };
    state.eventLog.push(event);
    return event;
}

export function processQuickBeaconTurnEnd(gameState, state, side) {
    if (state.rulesetVersion !== '1.1') return Object.freeze([]);
    const events = [];
    for (const beacon of state.beacons) {
        if (beacon.status === 'linked') {
            const controller = getQuickBeaconController(gameState, beacon.areaId, state);
            const chain = getQuickReliableBeaconChain(gameState, state, beacon.linkedBy, beacon);
            if (controller !== beacon.linkedBy || !chain) {
                const previous = beacon.linkedBy;
                beacon.status = 'active';
                beacon.linkedBy = null;
                beacon.linkTurn = null;
                beacon.stabilizeAtTurn = null;
                beacon.progressOwner = null;
                state.extensionStatistics.linksBroken[previous]++;
                const event = { type: 'BEACON_LINK_BROKEN', round: state.round, side: previous, beaconId: beacon.id };
                state.eventLog.push(event);
                events.push(event);
            }
            continue;
        }
        if (beacon.status !== 'active' || getQuickBeaconController(gameState, beacon.areaId, state) !== side) continue;
        const chain = getQuickReliableBeaconChain(gameState, state, side, beacon);
        if (!chain) continue;
        let relay = null;
        if (state.extensions?.beaconRelay) {
            relay = state.relays.find(item => chain.some(node => node.areaId === item.areaId) &&
                item.owner === side && !item.overloaded && item.overloadRemaining === 0 &&
                !isQuickNodePruned(state, gameState.getAliveNodes().find(node => node.areaId === item.areaId && node.owner === side)?.id) &&
                !gameState.getAliveNodes().find(node => node.areaId === item.areaId && node.owner === side)?.isFrozen);
        }
        if (relay) {
            const event = captureQuickBeacon(gameState, state, beacon, side, { relay });
            state.extensionStatistics.relayCaptures[side]++;
            events.push(event);
            continue;
        }
        if (state.extensions?.beaconStability) {
            beacon.status = 'linked';
            beacon.linkedBy = side;
            beacon.linkTurn = state.turnSequence;
            beacon.stabilizeAtTurn = state.turnSequence + 2;
            beacon.progressOwner = side;
            beacon.stableRounds = 0;
            const event = {
                type: 'BEACON_LINKED', round: state.round, side,
                beaconId: beacon.id, areaId: beacon.areaId,
                linkTurn: beacon.linkTurn, stabilizeAtTurn: beacon.stabilizeAtTurn
            };
            state.eventLog.push(event);
            events.push(event);
        } else {
            const event = captureQuickBeacon(gameState, state, beacon, side);
            events.push(event);
        }
    }
    return Object.freeze(events.map(event => Object.freeze(event)));
}

