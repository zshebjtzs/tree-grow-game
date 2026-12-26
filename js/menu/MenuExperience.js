const SETTINGS_KEY='treeGrow:settings';
function readPreferences(){try{const saved=JSON.parse(localStorage.getItem(SETTINGS_KEY)||'null');return saved?.version===1&&saved.settings&&typeof saved.settings==='object'?saved.settings:{};}catch{return {};}}
function motionIsReduced(){return Boolean(readPreferences().reduceMotion)||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;}
function applyMotionPreference(){document.documentElement.dataset.reduceMotion=String(motionIsReduced());}
applyMotionPreference();
window.addEventListener('storage',event=>{if(event.key===SETTINGS_KEY)applyMotionPreference();});
document.addEventListener('change',event=>{if(event.target.matches('#setting-reduce-motion'))applyMotionPreference();});
document.addEventListener('click',event=>{if(event.target.closest('#settings-reset-btn,#settings-import-btn'))window.setTimeout(applyMotionPreference,0);});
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


/* Menu navigation: visible-screen focus, setup-step semantics and reduced-motion transitions. */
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
const menuScreenObserver=new MutationObserver(records=>{
 for(const record of records){
  if(record.type==='attributes'&&record.attributeName==='hidden'&&!record.target.hidden){
   if(record.target.matches('.setup-wizard-screen'))animateVisibleScreen(record.target);
   focusScreenHeading(record.target);
  }
  if(record.type==='attributes'&&record.attributeName==='class'&&record.target.matches('.setup-step-item')){
   syncSetupStepSemantics();
  }
 }
});
document.querySelectorAll('.menu-screen,.menu-subscreen,.setup-wizard-screen').forEach(node=>{
 menuScreenObserver.observe(node,{attributes:true,attributeFilter:['hidden']});
});
document.querySelectorAll('.setup-step-item').forEach(node=>{
 menuScreenObserver.observe(node,{attributes:true,attributeFilter:['class']});
});
syncSetupStepSemantics();

