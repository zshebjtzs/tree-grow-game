import {LOBBY_LOBBY_MOBILE_NODE_IDS} from './LobbyTopologyModel.js';
export class LobbyInteraction{
 constructor(canvas,model,onChange=()=>{}){this.canvas=canvas;this.model=model;this.onChange=onChange;this.state={hoverNodeId:-1,pointer:null,ripple:null};this.move=e=>this.#move(e);this.leave=()=>this.#leave();this.down=e=>this.#down(e);canvas.addEventListener('pointermove',this.move,{passive:true});canvas.addEventListener('pointerleave',this.leave,{passive:true});canvas.addEventListener('pointerdown',this.down,{passive:true});}
 getState(){return this.state;}
 #point(e){const r=this.canvas.getBoundingClientRect();return{x:Math.max(0,Math.min(r.width,e.clientX-r.left)),y:Math.max(0,Math.min(r.height,e.clientY-r.top))};}
 #nearest(p){const r=this.canvas.getBoundingClientRect(),limit=Math.max(18,Math.min(28,r.width*.025));let id=-1,best=limit;for(const n of this.model.nodes){if(r.width<=760&&!LOBBY_MOBILE_NODE_IDS.has(n.id))continue;const d=Math.hypot(n.x*r.width-p.x,n.y*r.height-p.y);if(d<best){best=d;id=n.id;}}return id;}
 #move(e){const p=this.#point(e),id=this.#nearest(p),changed=id!==this.state.hoverNodeId;this.state.pointer={...p,active:id>=0};this.state.hoverNodeId=id;this.canvas.style.cursor=id>=0?'pointer':'default';if(changed||id>=0)this.onChange(this.state);}
 #leave(){this.state.hoverNodeId=-1;this.state.pointer=null;this.canvas.style.cursor='default';this.onChange(this.state);}
 #down(e){if(e.button!==0&&e.pointerType!=='touch')return;this.state.ripple={...this.#point(e),startedAt:performance.now()};this.onChange(this.state);}
 dispose(){this.canvas.removeEventListener('pointermove',this.move);this.canvas.removeEventListener('pointerleave',this.leave);this.canvas.removeEventListener('pointerdown',this.down);this.state.pointer=null;this.state.ripple=null;}
}
