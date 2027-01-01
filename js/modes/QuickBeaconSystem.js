import { QUICK_DEFAULTS } from './QuickTopologyState.js';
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
export function getQuickBeaconController(gameState, areaId) {
    const occupants=gameState.getAliveNodes().filter(node=>node.areaId===areaId);
    if(!occupants.length) return null;
    const owners=new Set(occupants.map(node=>node.owner));
    return owners.size===1?occupants[0].owner:null;
}
export function refreshQuickBeaconControl(gameState, state) {
    const changes = [];
    for (const beacon of state.beacons) {
        if (beacon.status !== 'active') continue;
        const controller = getQuickBeaconController(gameState, beacon.areaId);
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
    if(delta>0) { const actual=after-before; budget.gained+=actual; budget.peak=Math.max(budget.peak,after); state.statistics.budgetGained[side]+=actual; }
    state.eventLog.push({type:delta>=0?'budget-gained':'budget-decayed',round:state.round,side,amount:Math.abs(after-before),reason});
}
export function resolveQuickTiebreak(gameState,state) {
    const metrics=side=>({score:state.beaconScore[side],roots:gameState.getPlayerRootNodes(side).length,
        areas:new Set(gameState.getAliveNodesByOwner(side).map(node=>node.areaId)).size,
        nodes:gameState.getAliveNodesByOwner(side).length});
    const red=metrics('red'),blue=metrics('blue');
    for(const key of ['score','roots','areas','nodes']) if(red[key]!==blue[key])
        return Object.freeze({winner:red[key]>blue[key]?'red':'blue',reason:'sudden_death_tiebreak',metrics:Object.freeze({red,blue})});
    return Object.freeze({winner:null,reason:'sudden_death_draw',metrics:Object.freeze({red,blue})});
}
export function settleQuickRound(gameState,state) {
    const completedRound=state.round, events=[];
    for(const beacon of state.beacons) {
        if(beacon.status!=='active'||beacon.startedRound>completedRound) continue;
        const controller=getQuickBeaconController(gameState,beacon.areaId);
        if(controller!==beacon.progressOwner) {
            beacon.progressOwner=controller;
            beacon.stableRounds=0;
        } else if(controller!==null) beacon.stableRounds++;
        if(completedRound<beacon.expiresRound) continue;
        // Control is sampled after every authoritative growth/combat mutation.
        // Holding the same connected ownership through the window is sufficient;
        // the number of completed rounds is retained for statistics only.
        if(beacon.progressOwner!==null&&controller===beacon.progressOwner) {
            const winner=beacon.progressOwner; beacon.status='captured'; beacon.capturedBy=winner;
            state.beaconScore[winner]+=QUICK_DEFAULTS.beaconScore; state.statistics.beaconsCaptured[winner]++;
            changeBudget(state,winner,QUICK_DEFAULTS.beaconReward,'beacon-captured');
            events.push({type:'beacon-captured',beaconId:beacon.id,areaId:beacon.areaId,side:winner});
        } else {
            beacon.status='expired'; state.statistics.beaconsExpired++;
            for(const side of ['red','blue']) changeBudget(state,side,-QUICK_DEFAULTS.beaconExpiryPenalty,'beacon-expired');
            events.push({type:'beacon-expired',beaconId:beacon.id,areaId:beacon.areaId});
        }
        state.eventLog.push({type:events.at(-1).type,round:completedRound,beaconId:beacon.id,areaId:beacon.areaId,side:beacon.capturedBy});
    }
    state.round++;
    if(state.phase==='sudden_death') {
        state.suddenDeathRounds++;
        for(const side of ['red','blue']) changeBudget(state,side,-QUICK_DEFAULTS.suddenDeathBudgetDecay,'sudden-death');
    } else if(state.beacons.every(beacon=>['captured','expired'].includes(beacon.status))) {
        state.phase='sudden_death'; state.eventLog.push({type:'sudden-death-started',round:state.round});
    } else state.phase=state.beacons.some(beacon=>beacon.status==='active')?'beacon_window':'open';
    activateDueQuickBeacons(state);
    if(state.phase==='sudden_death'&&state.suddenDeathRounds>=QUICK_DEFAULTS.suddenDeathMaxRounds) {
        state.phase='settled'; state.result=resolveQuickTiebreak(gameState,state);
        state.eventLog.push({type:'sudden-death-settled',round:state.round,winner:state.result.winner,reason:state.result.reason});
        events.push({type:'sudden-death-settled',...state.result});
    }
    return Object.freeze(events.map(event=>Object.freeze(event)));
}
