const LOCAL_MUTE_KEY='treegrow.lobby.audioMuted';
const SOUNDS=Object.freeze({
    'node-hover':[{frequency:587.33,duration:.038,offset:0}],
    'button-hover':[{frequency:520,duration:.045,offset:0}],
    'button-press':[{frequency:392,duration:.055,offset:0}],
    'drawer-open':[{frequency:392,duration:.07,offset:0},{frequency:523.25,duration:.085,offset:.055}],
    'drawer-close':[{frequency:523.25,duration:.055,offset:0},{frequency:392,duration:.07,offset:.045}],
    'mode-change':[{frequency:440,duration:.055,offset:0},{frequency:587.33,duration:.07,offset:.05}],
    'start-confirm':[{frequency:392,duration:.095,offset:0},{frequency:523.25,duration:.095,offset:.075},{frequency:783.99,duration:.16,offset:.15}]
});
function readMuted(storage) {
    try{return storage?.getItem(LOCAL_MUTE_KEY)==='true';}catch{return false;}
}
export class LobbyAudio {
    constructor(audio,{button=null,storage=null}={}) {
        if(storage===null){try{storage=globalThis.localStorage;}catch{storage=null;}}
        if(!audio||typeof audio.unlock!=='function'||typeof audio.playSequence!=='function')throw new TypeError('LobbyAudio 需要共享 AudioController');
        this.audio=audio;this.storage=storage;this.button=button;this.muted=readMuted(storage);
        this.bus=null;this.ambient=null;this.unlocked=false;this.unlocking=null;this.active=true;this.nextGrainAt=0;this.disposed=false;
        this.toggle=()=>this.setMuted(!this.muted);
        this.gesture=()=>this.#unlock();
        this.click=e=>{const target=e.target.closest?.('button');if(!target||target===this.button)return;this.play('button-press');};
        this.hover=e=>{const target=e.target.closest?.('button');if(!target||target===this.button||target.contains(e.relatedTarget))return;this.play('button-hover');};
        this.button?.addEventListener('click',this.toggle);
        document.addEventListener('pointerdown',this.gesture,{capture:true,passive:true});
        document.addEventListener('keydown',this.gesture,{capture:true});
        document.addEventListener('pointerover',this.hover,{passive:true});
        document.addEventListener('click',this.click,true);
        this.#syncButton();
    }
    async #unlock() {
        if(this.disposed)return;
        if(this.unlocked){this.#startAmbient();return;}
        if(this.unlocking)return this.unlocking;
        this.unlocking=(async()=>{
            const ok=await this.audio.unlock();
            if(!ok||this.disposed)return;
            this.bus=this.audio.createBus();
            if(!this.bus)return;
            this.unlocked=true;
            this.audio.setBusGain(this.bus,this.muted?0:1);
            if(!this.muted)this.#startAmbient();
        })();
        try{await this.unlocking;}finally{this.unlocking=null;}
    }
    #startAmbient() {
        if(this.disposed||!this.active||this.muted||this.audio.muted||this.ambient||!this.bus||this.audio.context?.state!=='running')return;
        this.ambient=this.audio.startAmbient({destination:this.bus,frequencies:[110,110.5],gain:.022});
        this.nextGrainAt=(globalThis.performance?.now?.()??Date.now())+8000+Math.random()*4000;
    }
    play(name) {
        if(this.disposed||!this.active||this.muted||this.audio.muted||this.audio.volume<=0||!this.bus)return false;
        if(name==='mode-change')return this.audio.playNoise({destination:this.bus,frequency:1100,duration:.05,gain:.012});
        return this.audio.playSequence(SOUNDS[name]||SOUNDS['button-hover'],{destination:this.bus,peakGain:.12});
    }
    update(now=globalThis.performance?.now?.()??Date.now()) {
        if(this.disposed||this.muted||this.audio.muted||!this.ambient||now<this.nextGrainAt)return;
        this.audio.playNoise({destination:this.bus,frequency:900+Math.random()*900,duration:.045,gain:.006});
        this.nextGrainAt=now+8000+Math.random()*4000;
    }
    setMuted(value) {
        this.muted=Boolean(value);
        try{this.storage?.setItem(LOCAL_MUTE_KEY,String(this.muted));}catch{}
        if(this.muted&&this.ambient){this.audio.stopAmbient(this.ambient);this.ambient=null;}
        else if(!this.muted)this.#startAmbient();
        this.audio.setBusGain(this.bus,this.muted?0:1);
        this.#syncButton();
    }
    setLobbyActive(active) {
        this.active=Boolean(active);
        if(!this.active&&this.ambient){this.audio.stopAmbient(this.ambient);this.ambient=null;}
    }
    setGlobalEnabled(enabled) {
        if(!enabled&&this.ambient){this.audio.stopAmbient(this.ambient);this.ambient=null;}
        else if(enabled)this.audio.unlock().then(()=>this.#startAmbient()).catch(()=>{});
    }
    #syncButton() {
        if(!this.button)return;
        this.button.setAttribute('aria-pressed',String(this.muted));
        this.button.setAttribute('aria-label',this.muted?'开启大厅音效':'关闭大厅音效');
        this.button.title=this.muted?'开启大厅音效':'关闭大厅音效';
        this.button.textContent=this.muted?'♫̸':'♫';
    }
    dispose() {
        if(this.disposed)return;this.disposed=true;
        this.button?.removeEventListener('click',this.toggle);
        document.removeEventListener('pointerdown',this.gesture,true);
        document.removeEventListener('keydown',this.gesture,true);
        document.removeEventListener('pointerover',this.hover);
        document.removeEventListener('click',this.click,true);
        if(this.ambient)this.audio.stopAmbient(this.ambient);
        this.ambient=null;
        if(this.bus){this.audio.setBusGain(this.bus,0);this.audio.disconnectBus?.(this.bus);}
        this.bus=null;
    }
}
