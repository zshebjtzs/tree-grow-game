import {LobbyTopologyModel} from './LobbyTopologyModel.js';
import {LobbyRenderer} from './LobbyRenderer.js';
import {LobbyInteraction} from './LobbyInteraction.js';
export class LobbyScene{
 constructor(canvas,{onInteraction=()=>{},onModelUpdate=()=>{}}={}){if(!canvas||canvas.tagName!=='CANVAS')throw new TypeError('LobbyScene requires a canvas element');this.canvas=canvas;this.model=new LobbyTopologyModel();this.renderer=new LobbyRenderer(canvas);this.interaction=new LobbyInteraction(canvas,this.model,onInteraction,this.renderer.layout);this.onModelUpdate=onModelUpdate;this.rafId=0;this.lastFrame=0;this.speed=1;this.userPaused=false;this.pageHidden=Boolean(document.hidden);this.reducedMotion=false;this.dimmed=false;this.disposed=false;this.frame=t=>this.#frame(t);this.visibility=()=>{this.pageHidden=Boolean(document.hidden);this.#syncLoop();};document.addEventListener('visibilitychange',this.visibility);if(typeof ResizeObserver==='function'){this.resizeObserver=new ResizeObserver(entries=>{const r=entries[0]?.contentRect;if(r)this.resize(r.width,r.height);});this.resizeObserver.observe(canvas.parentElement||canvas);}else{this.resizeWindow=()=>{const r=(canvas.parentElement||canvas).getBoundingClientRect();this.resize(r.width,r.height);};window.addEventListener('resize',this.resizeWindow,{passive:true});this.resizeWindow();}if(this.resizeObserver){const host=canvas.parentElement||canvas;this.resize(host.clientWidth||1,host.clientHeight||1);}this.#renderStatic();}
 resize(w,h){if(this.disposed||w<=0||h<=0)return;this.renderer.resize(w,h);this.#renderStatic();}
 start(){if(this.disposed)return false;this.userPaused=false;this.#syncLoop();return true;}
 pause(){if(this.disposed)return;this.userPaused=true;this.#syncLoop();}
 resume(){if(this.disposed)return;this.userPaused=false;this.#syncLoop();}
 reset(){if(this.disposed)return;this.model.reset();this.#renderStatic();this.onModelUpdate(this.model.getStats());}
 setSpeed(v){if(Number.isFinite(v))this.speed=Math.max(0,Math.min(1,v));}
 setSafeBounds(bounds){this.renderer.layout.setSafeBounds(bounds);this.renderer.curvesDirty=true;this.#renderStatic();}
 setDimmed(v){this.dimmed=Boolean(v);this.#renderStatic();}
 setReducedMotion(v){this.reducedMotion=Boolean(v);this.#syncLoop();this.#renderStatic();}
 setTheme(v){this.renderer.setTheme(v);this.#renderStatic();}
 #syncLoop(){const run=!this.disposed&&!this.userPaused&&!this.pageHidden&&!this.reducedMotion;if(run&&!this.rafId){this.lastFrame=0;this.rafId=requestAnimationFrame(this.frame);}else if(!run&&this.rafId){cancelAnimationFrame(this.rafId);this.rafId=0;this.lastFrame=0;this.#renderStatic();}}
 #frame(t){this.rafId=0;if(this.disposed||this.userPaused||this.pageHidden||this.reducedMotion)return;const dt=this.lastFrame?Math.min(50,t-this.lastFrame):16.67;this.lastFrame=t;this.model.update(dt*this.speed);this.renderer.render(this.model,this.interaction.getState(),t,false,this.dimmed);this.onModelUpdate(this.model.getStats());this.rafId=requestAnimationFrame(this.frame);}
 #renderStatic(){if(!this.disposed)this.renderer.render(this.model,this.interaction.getState(),performance.now(),this.reducedMotion,this.dimmed);}
 dispose(){if(this.disposed)return;this.disposed=true;if(this.rafId)cancelAnimationFrame(this.rafId);this.rafId=0;document.removeEventListener('visibilitychange',this.visibility);this.resizeObserver?.disconnect();if(this.resizeWindow)window.removeEventListener('resize',this.resizeWindow);this.interaction.dispose();this.lastFrame=0;}
}
