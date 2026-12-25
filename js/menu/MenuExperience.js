const SETTINGS_KEY='treeGrow:settings';
function readPreferences(){try{const saved=JSON.parse(localStorage.getItem(SETTINGS_KEY)||'null');return saved?.version===1&&saved.settings&&typeof saved.settings==='object'?saved.settings:{};}catch{return {};}}
function motionIsReduced(){return Boolean(readPreferences().reduceMotion)||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;}
function applyMotionPreference(){document.documentElement.dataset.reduceMotion=String(motionIsReduced());}
applyMotionPreference();
window.addEventListener('storage',event=>{if(event.key===SETTINGS_KEY)applyMotionPreference();});
document.addEventListener('change',event=>{if(event.target.matches('#setting-reduce-motion'))applyMotionPreference();});
document.addEventListener('click',event=>{if(event.target.closest('#settings-reset-btn,#settings-import-btn'))window.setTimeout(applyMotionPreference,0);});
const scene=document.querySelector('.menu-screen .hub-ecosystem');
if(scene&&!motionIsReduced()){
 let frame=0;
 scene.addEventListener('pointermove',event=>{
  if(frame)return;
  frame=requestAnimationFrame(()=>{
   frame=0;const rect=scene.getBoundingClientRect();
   const x=(event.clientX-rect.left)/Math.max(1,rect.width)-.5;
   const y=(event.clientY-rect.top)/Math.max(1,rect.height)-.5;
   scene.style.setProperty('--scene-x',`${(-x*5).toFixed(2)}px`);
   scene.style.setProperty('--scene-y',`${(-y*5).toFixed(2)}px`);
  });
 });
 scene.addEventListener('pointerleave',()=>{scene.style.setProperty('--scene-x','0px');scene.style.setProperty('--scene-y','0px');});
}
function playMenuTone(kind='tap'){
 const prefs=readPreferences();
 if(prefs.soundEnabled===false||!(prefs.soundVolume>0))return;
 const Audio=window.AudioContext||window.webkitAudioContext;
 if(!Audio)return;
 try{
  const context=playMenuTone.context||(playMenuTone.context=new Audio());
  if(context.state==='suspended')context.resume();
  const now=context.currentTime,volume=Math.min(.12,Math.max(0,prefs.soundVolume*.12));
  const notes=kind==='mode'?[523.25,783.99]:kind==='nav'?[440]:[659.25];
  notes.forEach((frequency,index)=>{
   const oscillator=context.createOscillator(),gain=context.createGain();
   oscillator.type='sine';oscillator.frequency.setValueAtTime(frequency,now+index*.045);
   gain.gain.setValueAtTime(.0001,now+index*.045);
   gain.gain.exponentialRampToValueAtTime(volume/(index+1),now+index*.045+.012);
   gain.gain.exponentialRampToValueAtTime(.0001,now+index*.045+.095);
   oscillator.connect(gain);gain.connect(context.destination);
   oscillator.start(now+index*.045);oscillator.stop(now+index*.045+.11);
  });
 }catch{/* Audio is an optional enhancement; never block navigation. */}
}
document.addEventListener('click',event=>{
 const target=event.target.closest('button,a');
 if(!target||target.disabled||!target.closest('.hub-screen,.menu-subscreen'))return;
 if(target.matches('[data-mode-card]'))playMenuTone('mode');
 else if(target.matches('.hub-nav-item,[data-back-to],.back-link'))playMenuTone('nav');
 else if(target.matches('button,.toolbar-button,.context-action'))playMenuTone('tap');
},true);
function animateVisibleScreen(node){
 if(motionIsReduced()||node.hidden||!node.matches('.menu-screen,.menu-subscreen'))return;
 node.classList.remove('menu-entering');
 void node.offsetWidth;
 node.classList.add('menu-entering');
 const clear=()=>node.classList.remove('menu-entering');
 node.addEventListener('animationend',clear,{once:true});
 window.setTimeout(clear,900);
}
const screenObserver=new MutationObserver(records=>{
 for(const record of records){
  if(record.type==='attributes'&&record.attributeName==='hidden'&&!record.target.hidden)animateVisibleScreen(record.target);
 }
});
document.querySelectorAll('.menu-screen,.menu-subscreen').forEach(node=>screenObserver.observe(node,{attributes:true,attributeFilter:['hidden']}));


/* Archive navigation: visible-screen focus, setup-step semantics and reduced-motion transitions. */
function focusScreenHeading(screen){
 const heading=screen.querySelector('h1,[aria-labelledby]');
 if(!heading)return;
 if(heading.matches('[aria-labelledby]')&&!heading.matches('h1'))return;
 if(!heading.hasAttribute('tabindex'))heading.setAttribute('tabindex','-1');
 requestAnimationFrame(()=>{if(!screen.hidden)heading.focus({preventScroll:true});});
}
function syncSetupStepSemantics(){
 const active=document.querySelector('.setup-step-item.active');
 document.querySelectorAll('.setup-step-item').forEach(item=>{
  if(item===active)item.setAttribute('aria-current','step');
  else item.removeAttribute('aria-current');
 });
}
const archiveScreenObserver=new MutationObserver(records=>{
 for(const record of records){
  if(record.type==='attributes'&&record.attributeName==='hidden'&&!record.target.hidden){
   animateVisibleScreen(record.target);
   focusScreenHeading(record.target);
  }
  if(record.type==='attributes'&&record.attributeName==='class'&&record.target.matches('.setup-step-item')){
   syncSetupStepSemantics();
  }
 }
});
document.querySelectorAll('.menu-screen,.menu-subscreen,.setup-wizard-screen').forEach(node=>{
 archiveScreenObserver.observe(node,{attributes:true,attributeFilter:['hidden']});
});
document.querySelectorAll('.setup-step-item').forEach(node=>{
 archiveScreenObserver.observe(node,{attributes:true,attributeFilter:['class']});
});
syncSetupStepSemantics();

document.addEventListener('keydown',event=>{
 if(event.key!=='Escape')return;
 const active=document.querySelector('.menu-subscreen:not([hidden]),.setup-wizard-screen:not([hidden])');
 if(!active)return;
 const back=active.querySelector('.back-link');
 if(back&&!back.disabled){event.preventDefault();back.click();}
});
