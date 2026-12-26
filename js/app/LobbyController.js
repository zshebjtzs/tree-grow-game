import {LobbyScene} from '../presentation/lobby/LobbyScene.js';
import {LobbyAppAdapter} from './LobbyAppAdapter.js';
import {LobbyConfigDrawer} from './LobbyConfigDrawer.js';
import {LobbySaveCard} from './LobbySaveCard.js';
import {LobbyAudio} from '../presentation/lobby/LobbyAudio.js';

export class LobbyController{
 constructor(root,{returning=false}={}){
  this.root=root;this.canvas=root.querySelector('#lobby-canvas');this.tooltip=root.querySelector('#lobby-tooltip');this.topologyControls=root.querySelector('#lobby-topology-controls');
  this.pauseButton=root.querySelector('#lobby-scene-pause');this.resetButton=root.querySelector('#lobby-scene-reset');
  this.nodeCount=root.querySelector('#lobby-node-count');this.edgeCount=root.querySelector('#lobby-edge-count');this.turnCount=root.querySelector('#lobby-turn-count');
  if(!this.canvas)throw new Error('大厅场景缺少 Canvas 容器');
  this.adapter=new LobbyAppAdapter();this.userPaused=false;this.disposed=false;this.transitioning=false;
  this.root.classList.add('lobby-entering');this.introState='intro';this.introCopy=root.querySelector('.home-copy');if(this.introCopy)this.introCopy.inert=true;this.finishIntro=event=>{if(event.target===this.root.querySelector('.home-footer'))this.#finishIntro();};root.addEventListener('animationend',this.finishIntro);root.addEventListener('animationcancel',this.finishIntro);
  this.lastNodeCount=null;this.lastEdgeCount=null;this.lastTurn=null;this.lastHoverNodeId=-1;
  this.scene=new LobbyScene(this.canvas,{onInteraction:s=>this.#tooltip(s),onModelUpdate:s=>this.#stats(s)});
  this.#buildAccessibleTopology();if(returning)this.root.classList.add('lobby-returning');
  this.audio=new LobbyAudio(this.adapter.getAudioController(),{button:root.querySelector('#lobby-audio-toggle')});this.audio.setGlobalEnabled(this.adapter.getSetting('soundEnabled')!==false);
  this.drawer=new LobbyConfigDrawer(root,{adapter:this.adapter,scene:this.scene,onStart:config=>this.#startMatch(config),audio:this.audio});
  this.saveCard=new LobbySaveCard(root,{adapter:this.adapter});
  this.pause=()=>this.#togglePause();this.reset=()=>this.scene.reset();
  this.navigationCapture=e=>this.#navigate(e);
  root.addEventListener('click',this.navigationCapture,true);
  this.pauseButton?.addEventListener('click',this.pause);this.resetButton?.addEventListener('click',this.reset);
  this.rootObserver=new MutationObserver(()=>this.#visibility());this.rootObserver.observe(root,{attributes:true,attributeFilter:['hidden']});
  this.themeObserver=new MutationObserver(()=>this.#preferences());this.themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-reduce-motion']});
  this.motion=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');this.motionChange=()=>this.#preferences();
  this.motion?.addEventListener?.('change',this.motionChange);
  this.settingsUnsubscribe=this.adapter.subscribeSettings((key,value)=>{if(key==='soundEnabled')this.audio.setGlobalEnabled(Boolean(value));});
  this.saveChange=()=>this.saveCard.refresh();this.screenChange=e=>{if(e.detail?.screen==='menu')this.saveCard.refresh();};
  window.addEventListener('treegrow:savechange',this.saveChange);window.addEventListener('treegrow:screenchange',this.screenChange);
  this.safeAreaObserver=typeof ResizeObserver==='function'?new ResizeObserver(()=>this.#updateSafeArea()):null;for(const el of [root.querySelector('.home-copy'),root.querySelector('.home-footer'),root.querySelector('.home-header')])if(el)this.safeAreaObserver?.observe(el);this.safeAreaResize=()=>this.#updateSafeArea();window.addEventListener('resize',this.safeAreaResize,{passive:true});
  this.#preferences();this.#updateSafeArea();this.#visibility();this.#stats(this.scene.model.getStats());
 }
 async #navigate(event){
  const button=event.target.closest?.('button,[role="button"]');if(!button||!this.root.contains(button))return;
  const id=button.id;
  let action=null,transition=true;
  if(id==='new-game-btn'){action=()=>this.drawer.open();transition=false;}
  else if(id==='replay-menu-btn'||id==='hub-library-shortcut')action=()=>this.adapter.openLibrary();
  else if(id==='rules-menu-btn'||id==='hub-guide-shortcut')action=()=>this.adapter.openGuide();
  else if(id==='hub-resume-action'){action=()=>this.#resumeMatch();transition=false;}
  else if(id==='hub-replay-action'){action=()=>this.#replayRecent();transition=false;}
  else if(id==='tutorial-menu-btn')action=()=>this.adapter.openTutorial();
  else if(button.hasAttribute('data-open-about'))action=()=>this.adapter.openAbout();
  else if(button.hasAttribute('data-open-settings'))action=()=>this.adapter.openSettings();
  if(!action)return;
  event.preventDefault();event.stopImmediatePropagation();
  try{if(transition)await this.#withViewTransition(action);else action();}
  catch(error){if(id==='hub-resume-action'||id==='hub-replay-action')this.saveCard.showError(error);else console.error('大厅导航失败：',error);}
 }
 #buildAccessibleTopology(){if(!this.topologyControls)return;this.topologyControls.replaceChildren();const fragment=document.createDocumentFragment();for(const node of this.scene.model.nodes){const button=document.createElement('button');button.type='button';button.dataset.nodeId=String(node.id);const side=node.side==='growth'?'生长方':'对方',kind=node.type==='root'?'根节点':node.type==='branch'?'分叉节点':node.type==='boundary'?'边界节点':'普通节点',degree=this.scene.model.edges.filter(edge=>edge.from===node.id||edge.to===node.id).length;button.textContent=side+' · '+kind+' '+(node.id+1);button.setAttribute('aria-label',side+'，'+kind+'，连接 '+degree+' 条');fragment.append(button);}this.topologyControls.append(fragment);this.topologyFocusIn=e=>{const button=e.target.closest?.('button[data-node-id]');if(button)this.scene.interaction.setFocusedNode(Number(button.dataset.nodeId));};this.topologyFocusOut=e=>{if(!e.relatedTarget||!this.topologyControls.contains(e.relatedTarget))this.scene.interaction.setFocusedNode(-1);};this.topologyControls.addEventListener('focusin',this.topologyFocusIn);this.topologyControls.addEventListener('focusout',this.topologyFocusOut);}
 #updateSafeArea(){const canvas=this.canvas,copy=this.root.querySelector('.home-copy'),footer=this.root.querySelector('.home-footer'),header=this.root.querySelector('.home-header');if(!canvas||!copy||!footer||!header)return;const c=canvas.getBoundingClientRect(),t=copy.getBoundingClientRect(),f=footer.getBoundingClientRect(),h=header.getBoundingClientRect(),mobile=globalThis.innerWidth<=760;const bounds=mobile?{left:12,right:c.width-12,top:h.bottom-c.top+12,bottom:t.top-c.top-12}:{left:12,right:t.left-c.left-24,top:h.bottom-c.top+12,bottom:f.top-c.top-12};this.scene.setSafeBounds(bounds);}
 #finishIntro(){if(this.introState!=='intro')return;this.introState='idle';this.root.classList.remove('lobby-entering');if(this.introCopy)this.introCopy.inert=false;}
 #togglePause(){if(this.drawer.opened||this.transitioning)return;this.userPaused=!this.userPaused;if(this.userPaused)this.scene.pause();else this.scene.resume();if(this.pauseButton){this.pauseButton.setAttribute('aria-pressed',String(this.userPaused));this.pauseButton.textContent=this.userPaused?'继续演示':'暂停演示';}}
 #tooltip(s){this.scene.setSpeed((this.drawer?.opened||s.hoverNodeId>=0||s.focusedNodeId>=0)?0.25:1);if(s.hoverNodeId!==this.lastHoverNodeId&&s.hoverNodeId>=0)this.audio?.play('node-hover');this.lastHoverNodeId=s.hoverNodeId;if(!this.tooltip)return;const id=s.focusedNodeId>=0?s.focusedNodeId:s.hoverNodeId,n=id>=0?this.scene.model.nodes[id]:null;if(!n){this.tooltip.hidden=true;return;}const side=n.side==='growth'?'生长方':'对方',kind=n.type==='root'?'根节点':n.type==='branch'?'分叉节点':n.type==='boundary'?'边界节点':'普通节点',connections=this.scene.model.edges.filter(edge=>edge.from===n.id||edge.to===n.id).length,p=s.pointer||this.scene.renderer.layout.point(n);this.tooltip.textContent=side+' · '+kind+' · 连接 '+connections;this.tooltip.style.left=Math.max(8,Math.min(p.x,this.canvas.clientWidth-170))+'px';this.tooltip.style.top=Math.max(8,Math.min(p.y,this.canvas.clientHeight-36))+'px';this.tooltip.hidden=false;}
 #stats(s){if(this.lastNodeCount!==s.nodeCount&&this.nodeCount)this.nodeCount.textContent=String(s.nodeCount);if(this.lastEdgeCount!==s.edgeCount&&this.edgeCount)this.edgeCount.textContent=String(s.edgeCount);if(this.lastTurn!==s.turn&&this.turnCount)this.turnCount.textContent=String(s.turn).padStart(2,'0');this.lastNodeCount=s.nodeCount;this.lastEdgeCount=s.edgeCount;this.lastTurn=s.turn;this.audio?.update();}
 #visibility(){if(this.root.hidden){this.scene.pause();this.audio?.setLobbyActive(false);return;}this.audio?.setLobbyActive(true);if(!this.userPaused&&!this.drawer?.opened&&!this.transitioning)this.scene.resume();}
 #preferences(){const s=getComputedStyle(document.documentElement);this.scene.setTheme({background:s.getPropertyValue('--lobby-bg').trim(),cell:s.getPropertyValue('--lobby-cell').trim(),line:s.getPropertyValue('--lobby-line').trim(),growth:s.getPropertyValue('--lobby-growth').trim(),growthBright:s.getPropertyValue('--lobby-growth-bright').trim(),rival:s.getPropertyValue('--lobby-rival').trim(),rivalBright:s.getPropertyValue('--lobby-rival-bright').trim(),frontier:s.getPropertyValue('--lobby-frontier').trim()});this.scene.setReducedMotion(document.documentElement.dataset.reduceMotion==='true'||this.motion?.matches===true);if(this.scene.reducedMotion)this.#finishIntro();}
 async #waitCameraPush(){
  if(document.documentElement.dataset.reduceMotion==='true'||this.motion?.matches)return;
  const growthRoot=this.scene.model.nodes.find(node=>node.type==='root'&&node.side==='growth');const cameraPoint=this.scene.renderer.layout.point(growthRoot||this.scene.model.nodes[0]);this.root.style.setProperty('--lobby-camera-x',cameraPoint.x+'px');this.root.style.setProperty('--lobby-camera-y',cameraPoint.y+'px');
  this.root.classList.add('lobby-camera-push','lobby-match-transition');
  await new Promise(resolve=>{
   let done=false;const finish=()=>{if(done)return;done=true;this.canvas.removeEventListener('transitionend',onEnd);clearTimeout(fallback);resolve();};
   const onEnd=e=>{if(e.target===this.canvas&&e.propertyName==='transform')finish();};
   const fallback=setTimeout(finish,680);this.canvas.addEventListener('transitionend',onEnd);
   requestAnimationFrame(()=>{if(!this.root.isConnected)finish();});
  });
 }
 async #withViewTransition(action){
  const reduced=document.documentElement.dataset.reduceMotion==='true'||this.motion?.matches===true;
  if(!reduced&&typeof document.startViewTransition==='function'){
   const transition=document.startViewTransition(()=>action());
   try{await transition.updateCallbackDone;}catch(error){throw error;}
   try{await transition.finished;}catch(error){if(error?.name!=='AbortError')throw error;}
   return;
  }
  action();if(reduced)await new Promise(resolve=>setTimeout(resolve,100));
 }
 async #startMatch(config){
  if(this.transitioning)throw new Error('正在准备对局，请稍候。');
  this.transitioning=true;this.drawer.setBusy(true);
  let prepared=false;
  try{
   this.adapter.startNewMatch(config);prepared=true;
   this.drawer.commit();
   this.drawer.close({commit:true,restoreFocus:false});
   this.scene.pause();this.scene.setDimmed(true);
   await this.#waitCameraPush();
   await this.#withViewTransition(()=>this.adapter.enterGame());
   this.root.classList.remove('lobby-camera-push','lobby-match-transition');
   this.dispose();
  }catch(error){
   this.root.classList.remove('lobby-camera-push','lobby-match-transition');
   if(prepared)this.adapter.cancelPreparedMatch();
   this.transitioning=false;this.scene.setDimmed(false);if(!this.userPaused)this.scene.resume();
   this.drawer.setBusy(false);this.drawer.open();this.drawer.setError(error?.message||'对局启动失败。');
   throw error;
  }
 }
 async #resumeMatch(){
  if(this.transitioning)return;this.transitioning=true;
  try{const summary=this.saveCard.refresh();await this.#withViewTransition(()=>this.adapter.resumeMatch(summary?.cameraTarget||null));this.dispose();}
  catch(error){this.transitioning=false;this.saveCard.showError(error);}
 }
 async #replayRecent(){
  if(this.transitioning)return;this.transitioning=true;
  try{await this.#withViewTransition(()=>this.adapter.openRecentReplay());this.dispose();}
  catch(error){this.transitioning=false;this.saveCard.showError(error);this.saveCard.refresh();}
 }
 dispose(){
  if(this.disposed)return;this.disposed=true;
  this.rootObserver?.disconnect();this.safeAreaObserver?.disconnect();window.removeEventListener('resize',this.safeAreaResize);this.root.removeEventListener('animationend',this.finishIntro);this.root.removeEventListener('animationcancel',this.finishIntro);if(this.introCopy)this.introCopy.inert=false;this.themeObserver?.disconnect();this.motion?.removeEventListener?.('change',this.motionChange);
  this.settingsUnsubscribe?.();window.removeEventListener('treegrow:savechange',this.saveChange);window.removeEventListener('treegrow:screenchange',this.screenChange);
  this.root.removeEventListener('click',this.navigationCapture,true);
  this.pauseButton?.removeEventListener('click',this.pause);this.resetButton?.removeEventListener('click',this.reset);
  this.drawer.dispose();this.saveCard.dispose();this.audio.dispose();this.scene.dispose();
  this.topologyControls?.removeEventListener('focusin',this.topologyFocusIn);this.topologyControls?.removeEventListener('focusout',this.topologyFocusOut);
  this.root.classList.remove('lobby-camera-push','lobby-match-transition','lobby-returning','lobby-entering','lobby-config-open');
  if(this.tooltip)this.tooltip.hidden=true;
 }
}
