import { QUICK_DEFAULTS } from './QuickTopologyState.js';
import { getQuickAliveNodesByOwner } from './QuickExtensionSystem.js';
import {
    applyQuickBudgetIncome, getQuickReliableBeaconChain,
    isQuickNodePruned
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
    if (state.rulesetVersion === '1.1') {
        state.relays = state.relays.filter(relay => {
            const node = gameState.getAliveNodes().find(item => item.areaId === relay.areaId && item.owner === relay.owner);
            return Boolean(node && !node.isFrozen && !isQuickNodePruned(state, node.id) &&
                getQuickBeaconController(gameState, relay.areaId, state) === relay.owner);
        });
        state.unstableEdges = state.unstableEdges.filter(edge =>
            gameState.getAliveNodes().some(node => node.id === edge.parentId) &&
            gameState.getAliveNodes().some(node => node.id === edge.childId)
        );
    }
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
export function activateDueQuickBeacons(state) {
    const activated=[];
    for(const beacon of state.beacons) if(beacon.status==='scheduled'&&beacon.activationRound===state.round) {
        beacon.status='active'; beacon.startedRound=state.round;
        beacon.expiresRound=state.round+beacon.durationRounds-1; state.phase='beacon_window';
        activated.push(beacon.id);
        state.eventLog.push({type:'beacon-activated',round:state.round,beaconId:beacon.id,areaId:beacon.areaId});
    }
    return activated;
}
function changeBudget(state,side,delta,reason) {
    const budget=state.budgets[side], before=budget.current;
    const after=Math.max(0,Math.min(budget.maximum,before+delta)); budget.current=after;
    if(delta>0) {
        const actual=after-before; budget.gained+=actual; budget.peak=Math.max(budget.peak,after);
        state.statistics.budgetGained[side]+=actual;
    }
    if (state.ledger?.[side]) state.ledger[side].currentBudget = after;
    state.eventLog.push({type:delta>=0?'budget-gained':'budget-decayed',round:state.round,side,amount:Math.abs(after-before),reason});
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
        }
        if (state.extensions?.beaconRelay && !state.relays.some(item => item.beaconId === beacon.id)) {
            state.relays.push({
                beaconId: beacon.id, areaId: beacon.areaId, owner: side,
                overloaded: false, overloadRemaining: 0
            });
        }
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
                const event = { type: 'BEACON_LINK_BROKEN', round: state.round, side: previous, beaconId: beacon.id, areaId: beacon.areaId };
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
            relay = state.relays.find(item => {
                if (item.owner !== side || item.overloaded || item.overloadRemaining !== 0) return false;
                const relayNode = gameState.getAliveNodes().find(node => node.areaId === item.areaId && node.owner === side);
                return Boolean(relayNode && !relayNode.isFrozen && !isQuickNodePruned(state, relayNode.id) &&
                    chain.some(node => node.areaId === item.areaId));
            });
        }
        if (relay) {
            const event = captureQuickBeacon(gameState, state, beacon, side, { relay });
            state.extensionStatistics.relayCaptures[side]++;
            events.push(event);
            if (state.beaconScore[side] >= QUICK_DEFAULTS.targetScore) break;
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
            events.push(captureQuickBeacon(gameState, state, beacon, side));
            if (state.beaconScore[side] >= QUICK_DEFAULTS.targetScore) break;
        }
    }
    return Object.freeze(events.map(event => Object.freeze(event)));
}
export function resolveQuickTiebreak(gameState,state) {
    const metrics=side=>({
        score:state.beaconScore[side],
        roots:gameState.getPlayerRootNodes(side).length,
        areas:new Set(getQuickAliveNodesByOwner(gameState,state,side).map(node=>node.areaId)).size,
        nodes:getQuickAliveNodesByOwner(gameState,state,side).length
    });
    const red=metrics('red'),blue=metrics('blue');
    for(const key of ['score','roots','areas','nodes']) if(red[key]!==blue[key])
        return Object.freeze({winner:red[key]>blue[key]?'red':'blue',reason:'sudden_death_tiebreak',metrics:Object.freeze({red,blue})});
    if (state.rulesetVersion === '1.1' && state.extensions?.budgetTiebreak) {
        for (const side of ['red', 'blue']) {
            const ledger = state.ledger[side];
            const budget = state.budgets[side];
            const netSpent = ledger.grossSpent - ledger.recovered;
            if (side === 'red') { red.budget = budget.current; red.netSpent = netSpent; }
            else { blue.budget = budget.current; blue.netSpent = netSpent; }
        }
        for (const key of ['budget', 'netSpent']) if (red[key] !== blue[key]) {
            const redWins = key === 'budget' ? red[key] > blue[key] : red[key] < blue[key];
            return Object.freeze({ winner: redWins ? 'red' : 'blue', reason: 'sudden_death_tiebreak', metrics: Object.freeze({ red, blue }) });
        }
    }
    return Object.freeze({winner:null,reason:'sudden_death_draw',metrics:Object.freeze({red,blue})});
}
export function settleQuickRound(gameState,state) {
    const completedRound=state.round, events=[];
    if (state.rulesetVersion !== '1.1') {
        for(const beacon of state.beacons) {
            if(beacon.status!=='active'||beacon.startedRound>completedRound) continue;
            const controller=getQuickBeaconController(gameState,beacon.areaId,state);
            if(controller!==beacon.progressOwner) {
                beacon.progressOwner=controller;
                beacon.stableRounds=0;
            } else if(controller!==null) beacon.stableRounds++;
            if(completedRound<beacon.expiresRound) continue;
            if(beacon.progressOwner!==null&&controller===beacon.progressOwner) {
                const winner=beacon.progressOwner;
                const event=captureQuickBeacon(gameState,state,beacon,winner);
                events.push(event);
            } else {
                beacon.status='expired'; state.statistics.beaconsExpired++;
                for(const side of ['red','blue']) changeBudget(state,side,-QUICK_DEFAULTS.beaconExpiryPenalty,'beacon-expired');
                events.push({type:'beacon-expired',beaconId:beacon.id,areaId:beacon.areaId});
                state.eventLog.push({type:'beacon-expired',round:completedRound,beaconId:beacon.id,areaId:beacon.areaId});
            }
        }
    }
    state.round++;
    if(state.phase==='sudden_death') {
        state.suddenDeathRounds++;
        if (state.rulesetVersion === '1.1') state.suddenDeathDecayPending = true;
        else for(const side of ['red','blue']) changeBudget(state,side,-QUICK_DEFAULTS.suddenDeathBudgetDecay,'sudden-death');
    } else if(state.beacons.every(beacon=>['captured','expired'].includes(beacon.status))) {
        state.phase='sudden_death'; state.eventLog.push({type:'sudden-death-started',round:state.round});
    } else state.phase=state.beacons.some(beacon=>beacon.status==='active'||beacon.status==='linked')?'beacon_window':'open';
    activateDueQuickBeacons(state);
    if(state.rulesetVersion !== '1.1' && state.phase==='sudden_death'&&state.suddenDeathRounds>=QUICK_DEFAULTS.suddenDeathMaxRounds) {
        state.phase='settled'; state.result=resolveQuickTiebreak(gameState,state);
        state.eventLog.push({type:'sudden-death-settled',round:state.round,winner:state.result.winner,reason:state.result.reason});
        events.push({type:'sudden-death-settled',...state.result});
    }
    return Object.freeze(events.map(event=>Object.freeze(event)));
}
