export class AnimationController {
    constructor({requestFrame=cb=>globalThis.requestAnimationFrame(cb),cancelFrame=id=>globalThis.cancelAnimationFrame(id)}={}) {
        this.requestFrame=requestFrame; this.cancelFrame=cancelFrame; this.frameId=null; this.active=null; this.speed=1; this.enabled=true;
    }
    get isRunning(){return this.active!==null;}
    play({duration=250,onUpdate=()=>{},onComplete=()=>{}}={}) {
        if(!Number.isFinite(duration)||duration<0) throw new TypeError('Animation duration must be non-negative');
        this.cancel();
        if (!this.enabled) { onUpdate(1); onComplete(); return; }
        const task={duration,onUpdate,onComplete,elapsed:0,lastTimestamp:null,speed:this.speed,completed:false};
        this.active=task;
        const tick=timestamp=>{
            if(this.active!==task||task.completed)return;
            if(task.lastTimestamp!==null) task.elapsed+=Math.max(0,timestamp-task.lastTimestamp)*task.speed;
            task.lastTimestamp=timestamp;
            const progress=duration===0?1:Math.min(1,Math.max(0,task.elapsed/duration));
            try{task.onUpdate(progress);}catch(error){this.active=null;this.frameId=null;throw error;}
            if(progress>=1){this.active=null;this.frameId=null;task.completed=true;task.onComplete();}
            else this.frameId=this.requestFrame(tick);
        };
        this.frameId=this.requestFrame(tick);
    }
    setEnabled(enabled) {
        this.enabled = Boolean(enabled);
        if (!this.enabled) this.cancel({ finish: true });
        return this.enabled;
    }
    setSpeed(speed) {
        if(!Number.isFinite(speed)||speed<=0) throw new RangeError('Animation speed must be positive');
        this.speed=speed;
        if(this.active) this.active.speed=speed;
        return speed;
    }
    cancel({finish=false}={}) {
        const task=this.active;if(!task)return false;
        if(this.frameId!==null)this.cancelFrame(this.frameId);
        this.frameId=null;this.active=null;
        if(finish&&!task.completed){task.completed=true;task.onUpdate(1);task.onComplete();}
        return true;
    }
    destroy(){this.cancel();}
}

export class MultiTrackAnimationController {
    constructor({requestFrame=cb=>globalThis.requestAnimationFrame(cb),cancelFrame=id=>globalThis.cancelAnimationFrame(id),documentRef=globalThis.document,onFrame=()=>{}}={}) {
        this.requestFrame=requestFrame;this.cancelFrame=cancelFrame;this.documentRef=documentRef;this.onFrame=onFrame;
        this.tasks=new Map();this.frameId=null;this.speed=1;this.enabled=true;this.supportsFrameBatching=true;this.hidden=Boolean(documentRef?.hidden);
        this._onVisibilityChange=()=>this.setPaused(Boolean(this.documentRef?.hidden));
        this.documentRef?.addEventListener?.('visibilitychange',this._onVisibilityChange);
    }
    get isRunning(){return this.tasks.size>0;}
    get size(){return this.tasks.size;}
    play({id=Symbol('animation'),duration=250,onUpdate=()=>{},onComplete=()=>{}}={}) {
        if(!Number.isFinite(duration)||duration<0)throw new TypeError('Animation duration must be non-negative');
        this.cancel(id);
        if(!this.enabled){onUpdate(1);onComplete();this.onFrame();return id;}
        this.tasks.set(id,{id,duration,onUpdate,onComplete,elapsed:0,lastTimestamp:null,speed:this.speed,completed:false});
        if(!this.hidden)this._schedule();
        return id;
    }
    _schedule(){if(this.frameId===null&&!this.hidden&&this.tasks.size)this.frameId=this.requestFrame(timestamp=>this._tick(timestamp));}
    _tick(timestamp) {
        this.frameId=null;if(this.hidden)return;
        const completed=[];
        for(const task of this.tasks.values()){
            if(task.completed)continue;
            if(task.lastTimestamp!==null)task.elapsed+=Math.max(0,timestamp-task.lastTimestamp)*task.speed;
            task.lastTimestamp=timestamp;
            const progress=task.duration===0?1:Math.min(1,Math.max(0,task.elapsed/task.duration));
            try{task.onUpdate(progress);}catch(error){this.tasks.delete(task.id);queueMicrotask(()=>{throw error;});continue;}
            if(progress>=1)completed.push(task);
        }
        for(const task of completed){if(this.tasks.get(task.id)!==task)continue;this.tasks.delete(task.id);task.completed=true;task.onComplete();}
        this.onFrame();this._schedule();
    }
    setPaused(paused) {
        const next=Boolean(paused);if(next===this.hidden)return this.hidden;this.hidden=next;
        if(next){if(this.frameId!==null)this.cancelFrame(this.frameId);this.frameId=null;for(const task of this.tasks.values())task.lastTimestamp=null;}
        else{for(const task of this.tasks.values())task.lastTimestamp=null;this._schedule();}
        return this.hidden;
    }
    setEnabled(enabled){this.enabled=Boolean(enabled);if(!this.enabled)this.cancelAll({finish:true});return this.enabled;}
    setSpeed(speed){if(!Number.isFinite(speed)||speed<=0)throw new RangeError('Animation speed must be positive');this.speed=speed;for(const task of this.tasks.values())task.speed=speed;return speed;}
    cancel(id,options={}) {
        if(id===undefined)return this.cancelAll(options)>0;
        const task=this.tasks.get(id);if(!task)return false;this.tasks.delete(id);
        if(options.finish&&!task.completed){task.completed=true;task.onUpdate(1);task.onComplete();this.onFrame();}
        if(!this.tasks.size&&this.frameId!==null){this.cancelFrame(this.frameId);this.frameId=null;}
        return true;
    }
    cancelAll(options={}) {
        const tasks=[...this.tasks.values()];this.tasks.clear();
        if(this.frameId!==null)this.cancelFrame(this.frameId);this.frameId=null;
        if(options.finish)for(const task of tasks){if(task.completed)continue;task.completed=true;task.onUpdate(1);task.onComplete();}
        if(tasks.length)this.onFrame();return tasks.length;
    }
    destroy(){this.cancelAll();this.documentRef?.removeEventListener?.('visibilitychange',this._onVisibilityChange);}
}
