import { AnimationController } from './AnimationController.js';
import { FREEZE_ANIMATION_DURATION_MS, GROWTH_ANIMATION_DURATION_MS, getCombatAnimationDurationMs } from './AnimationDurations.js';
import { getStyledAnimationDurationMs, normalizeAnimationStyle } from './AnimationStyle.js';
export class PresentationController {
    constructor({render=()=>{},animationController=new AnimationController()}={}) {
        this.render=render;this.animations=animationController;this.animationState=null;this.combatState=null;this.style='B';
    }
    setStyle(style) {
        this.style = normalizeAnimationStyle(style);
        if (this.animationState) this.animationState.style = this.style;
        if (this.combatState) this.combatState.style = this.style;
        if (this.animationState || this.combatState) this.render();
        return this.style;
    }
    setReducedMotion(reduced) {
        this.reducedMotion = Boolean(reduced);
        this.animations.setEnabled(!this.reducedMotion);
        return this.reducedMotion;
    }
    playCombat({ event, duration = getCombatAnimationDurationMs(event?.affectedNodes?.length ?? 0), onComplete = () => {} }) {
        if (!event || !Array.isArray(event.affectedNodes)) throw new TypeError('Combat presentation requires a complete combat event');
        this.cancel();
        this.combatState = { type: 'combat', event, progress: 0, style: this.style };
        this.animations.play({
            duration: getStyledAnimationDurationMs(duration, this.style),
            onUpdate: progress => { if (this.combatState) { this.combatState.progress = progress; this.render(); } },
            onComplete: () => { this.combatState = null; this.render(); onComplete(); }
        });
    }
    playFreeze({node,duration=FREEZE_ANIMATION_DURATION_MS,onComplete=()=>{}}) {
        if(!node||![node.x,node.y].every(Number.isFinite))throw new TypeError('Freeze presentation requires a valid node snapshot');
        this.cancel();
        this.animationState={type:'freeze',nodeId:node.id,node:{...node},progress:0,style:this.style};
        this.animations.play({
            duration:getStyledAnimationDurationMs(duration,this.style),
            onUpdate:progress=>{if(this.animationState){this.animationState.progress=progress;this.render();}},
            onComplete:()=>{this.animationState=null;this.render();onComplete();}
        });
    }
    playGrowth({node,parent,duration=GROWTH_ANIMATION_DURATION_MS,onComplete=()=>{}}) {
        if(!node||!parent||![node.x,node.y,parent.x,parent.y].every(Number.isFinite))throw new TypeError('Growth animation requires valid node and parent snapshots');
        this.cancel();
        this.animationState={type:'growth',nodeId:node.id,parentId:parent.id,node:{...node},parent:{...parent},progress:0,style:this.style};
        this.animations.play({
            duration: getStyledAnimationDurationMs(duration, this.style),
            onUpdate:progress=>{if(this.animationState){this.animationState.progress=progress;this.render();}},
            onComplete:()=>{this.animationState=null;this.render();onComplete();}
        });
    }
    cancel(){this.animations.cancel();const active=this.animationState!==null||this.combatState!==null;this.animationState=null;this.combatState=null;if(active)this.render();return active;}
    get isRunning(){return this.animations.isRunning;}
}