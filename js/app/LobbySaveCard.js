function drawPreview(canvas,summary) {
    const width=canvas.clientWidth||176,height=canvas.clientHeight||72,dpr=Math.min(2,globalThis.devicePixelRatio||1);
    canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
    const ctx=canvas.getContext('2d');if(!ctx)return;
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);
    const nodes=(summary.preview?.nodes||[]).filter(n=>!n.isDestroyed&&Number.isFinite(n.x)&&Number.isFinite(n.y));
    if(!nodes.length)return;
    const dimensions=summary.preview.dimensions||{width:1800,height:1200};
    const pad=8,scale=Math.min((width-pad*2)/dimensions.width,(height-pad*2)/dimensions.height);
    const offsetX=(width-dimensions.width*scale)/2,offsetY=(height-dimensions.height*scale)/2;
    const byId=new Map(nodes.map(n=>[n.id,n]));
    ctx.lineWidth=1;ctx.globalAlpha=.62;
    for(const node of nodes){const parent=byId.get(node.parentId);if(!parent)continue;ctx.strokeStyle=node.owner==='red'?'#D98A62':'#9DBF72';ctx.beginPath();ctx.moveTo(offsetX+parent.x*scale,offsetY+parent.y*scale);ctx.lineTo(offsetX+node.x*scale,offsetY+node.y*scale);ctx.stroke();}
    ctx.globalAlpha=1;
    for(const node of nodes){ctx.fillStyle=node.owner==='red'?'#D98A62':'#9DBF72';ctx.beginPath();ctx.arc(offsetX+node.x*scale,offsetY+node.y*scale,node.isRoot?2.7:1.65,0,Math.PI*2);ctx.fill();}
}
export class LobbySaveCard {
    constructor(root,{adapter,onResume=()=>{},onReplay=()=>{}}={}) {
        this.root=root;this.adapter=adapter;this.onResume=onResume;this.onReplay=onReplay;
        this.card=root.querySelector('#lobby-save-card');this.canvas=root.querySelector('#lobby-save-preview');
        this.title=root.querySelector('#hub-resume-title');this.description=root.querySelector('#hub-resume-description');
        this.resumeButton=root.querySelector('#hub-resume-action');this.replayButton=root.querySelector('#hub-replay-action');
        this.error=root.querySelector('#lobby-save-error');
        this.resume=()=>this.#resume();this.replay=()=>this.#replay();
        this.resumeButton?.addEventListener('click',this.resume);this.replayButton?.addEventListener('click',this.replay);
        this.refresh();
    }
    refresh() {
        const summary=this.adapter.getRecentSaveSummary();
        if(!summary){if(this.card)this.card.hidden=true;return null;}
        if(this.card)this.card.hidden=false;
        if(this.title)this.title.textContent=summary.modeName+' · '+(summary.gamePhase==='selectBlue'?'等待蓝方部署':'进行中');
        if(this.description)this.description.textContent='地图 '+summary.areaCount+' 区域 · '+summary.actionCount+' 次行动 · 红 '+summary.nodeCounts.red+' / 蓝 '+summary.nodeCounts.blue+' 节点';
        if(this.resumeButton)this.resumeButton.disabled=false;
        if(this.replayButton){this.replayButton.hidden=!summary.capabilities.replay;this.replayButton.disabled=!summary.capabilities.replay;}
        if(this.canvas)drawPreview(this.canvas,summary);
        if(this.error){this.error.hidden=true;this.error.textContent='';}
        return summary;
    }
    async #resume(){if(!this.resumeButton||this.resumeButton.disabled)return;this.resumeButton.disabled=true;try{await this.onResume();}catch(error){this.#showError(error);}finally{this.refresh();}}
    async #replay(){if(!this.replayButton||this.replayButton.disabled)return;this.replayButton.disabled=true;try{await this.onReplay();}catch(error){this.#showError(error);}finally{this.refresh();}}
    #showError(error){if(this.error){this.error.textContent=error?.message||'无法打开最近对局。';this.error.hidden=false;}}
    dispose(){this.resumeButton?.removeEventListener('click',this.resume);this.replayButton?.removeEventListener('click',this.replay);}
}
