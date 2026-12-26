const NODES = Object.freeze([
    { id: 0, x: .30, y: .78, side: 'growth', type: 'root' },
    { id: 1, x: .37, y: .66, side: 'growth', type: 'branch' },
    { id: 2, x: .23, y: .57, side: 'growth', type: 'normal' },
    { id: 3, x: .47, y: .53, side: 'growth', type: 'branch' },
    { id: 4, x: .15, y: .44, side: 'growth', type: 'boundary' },
    { id: 5, x: .29, y: .40, side: 'growth', type: 'normal' },
    { id: 6, x: .54, y: .38, side: 'growth', type: 'normal' },
    { id: 7, x: .42, y: .28, side: 'growth', type: 'normal' },
    { id: 8, x: .09, y: .30, side: 'growth', type: 'boundary' },
    { id: 9, x: .25, y: .23, side: 'growth', type: 'normal' },
    { id: 10, x: .61, y: .23, side: 'growth', type: 'normal' },
    { id: 11, x: .49, y: .13, side: 'growth', type: 'boundary' },
    { id: 12, x: .76, y: .22, side: 'rival', type: 'root' },
    { id: 13, x: .68, y: .33, side: 'rival', type: 'branch' },
    { id: 14, x: .86, y: .36, side: 'rival', type: 'normal' },
    { id: 15, x: .62, y: .47, side: 'rival', type: 'normal' },
    { id: 16, x: .77, y: .50, side: 'rival', type: 'branch' },
    { id: 17, x: .92, y: .54, side: 'rival', type: 'boundary' },
    { id: 18, x: .57, y: .63, side: 'rival', type: 'boundary' },
    { id: 19, x: .74, y: .67, side: 'rival', type: 'normal' },
    { id: 20, x: .89, y: .75, side: 'rival', type: 'boundary' },
    { id: 21, x: .66, y: .84, side: 'rival', type: 'normal' }
]);
const EDGES = Object.freeze([
    [0,1],[1,2],[1,3],[2,4],[2,5],[4,8],[5,9],[3,6],[3,7],[6,10],[7,11],
    [12,13],[12,14],[13,15],[14,16],[14,17],[15,18],[16,19],[17,20],[19,21],
    [3,15],[6,13],[5,18],[7,10],[16,18]
].map(([from,to],id)=>Object.freeze({id,from,to,side:id>=20?'frontier':id>=11?'rival':'growth'})));
const PHASES = Object.freeze([
    {name:'seed',duration:3000},{name:'grow',duration:6500},{name:'contest',duration:6000},
    {name:'prune',duration:5000},{name:'reset',duration:1800}
]);

/** Presentation-only topology; it never reads or mutates real match state. */
export class LobbyTopologyModel {
    constructor(){this.nodes=NODES;this.edges=EDGES;this.reset();}
    reset(){this.phaseIndex=0;this.phaseElapsed=0;this.turn=1;this.elapsed=0;this.phase='seed';this.phaseProgress=0;this.activeEdgeIndex=-1;}
    update(deltaMs){
        if(!Number.isFinite(deltaMs)||deltaMs<=0)return;
        let remaining=Math.min(deltaMs,100);this.elapsed+=remaining;
        while(remaining>0){
            const phase=PHASES[this.phaseIndex],step=Math.min(remaining,phase.duration-this.phaseElapsed);
            this.phaseElapsed+=step;remaining-=step;
            if(this.phaseElapsed>=phase.duration){
                this.phaseIndex=(this.phaseIndex+1)%PHASES.length;this.phaseElapsed=0;
                if(PHASES[this.phaseIndex].name==='grow')this.turn++;
            }
        }
        const phase=PHASES[this.phaseIndex];this.phase=phase.name;this.phaseProgress=this.phaseElapsed/phase.duration;
        this.activeEdgeIndex=this.phase==='grow'?Math.min(this.edges.length-1,Math.floor(this.phaseProgress*this.edges.length))
            :this.phase==='contest'?Math.floor((this.phaseProgress*.6+.2)*this.edges.length):-1;
    }
    getStats(){return {nodeCount:this.nodes.length,edgeCount:this.edges.length,turn:this.turn,phase:this.phase};}
}
export {NODES as LOBBY_NODES,EDGES as LOBBY_EDGES};
