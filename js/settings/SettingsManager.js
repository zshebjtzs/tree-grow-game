const SETTINGS_VERSION=1;
export const DEFAULT_SETTINGS=Object.freeze({theme:'dark',animationStyle:'B',reduceMotion:false,soundEnabled:true,soundVolume:0.32});
const STORAGE_KEY='treeGrow:settings',LEGACY_THEME_KEY='treeGrow:theme';
function isPlainObject(v){return v!==null&&typeof v==='object'&&!Array.isArray(v);}
function normalizeSetting(key,value){
 switch(key){
  case 'theme':if(!['system','dark','light'].includes(value))throw new TypeError('主题设置无效');return value;
  case 'animationStyle':if(!['A','B','C'].includes(value))throw new TypeError('动效风格必须是 A、B 或 C');return value;
  case 'reduceMotion':if(typeof value!=='boolean')throw new TypeError('减少动态效果设置必须是布尔值');return value;
  case 'soundEnabled':if(typeof value!=='boolean')throw new TypeError(`设置 ${key} 必须是布尔值`);return value;
  case 'soundVolume':if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1)throw new RangeError('音量必须是 0 到 1 之间的数字');return value;
  default:return undefined;
 }
}
export class SettingsManager{
 constructor({storage,storageKey=STORAGE_KEY,legacyThemeKey=LEGACY_THEME_KEY,onChange=()=>{}}={}){
  if(storage===undefined){try{storage=globalThis.localStorage;}catch{storage=null;}}
  this.storage=storage;this.storageKey=storageKey;this.legacyThemeKey=legacyThemeKey;this.onChange=onChange;this.listeners=new Set();this.settings={...DEFAULT_SETTINGS};this.#load();this.#applyAll('initialize');
 }
 get(key){return this.settings[key];}
 getAll(){return {...this.settings};}
 set(key,value){if(!Object.hasOwn(DEFAULT_SETTINGS,key))throw new TypeError(`未知设置项：${key}`);const v=normalizeSetting(key,value);if(this.settings[key]===v)return false;this.settings={...this.settings,[key]:v};this.#apply(key,v,'update');this.#save();return true;}
 reset(){this.settings={...DEFAULT_SETTINGS};this.#applyAll('reset');this.#save();return this.getAll();}
 subscribe(listener){if(typeof listener!=='function')throw new TypeError('设置监听器必须是函数');this.listeners.add(listener);return()=>this.listeners.delete(listener);}
 export(){return JSON.stringify({version:SETTINGS_VERSION,settings:this.getAll()},null,2);}
 import(input){
  let data=input;if(typeof input==='string'){try{data=JSON.parse(input);}catch{throw new TypeError('设置文件不是有效的 JSON');}}
  if(!isPlainObject(data)||data.version!==SETTINGS_VERSION||!isPlainObject(data.settings))throw new TypeError('不支持的设置文件格式或版本');
  const next={...DEFAULT_SETTINGS};for(const [key,value] of Object.entries(data.settings)){if(!Object.hasOwn(DEFAULT_SETTINGS,key))continue;next[key]=normalizeSetting(key,value);}
  if(!Object.hasOwn(data.settings,'animationStyle')&&data.settings.animationEnabled===false)next.animationStyle='A';
  this.settings=next;this.#applyAll('import');this.#save();return this.getAll();
 }
 #load(){
  let raw=null;try{raw=this.storage?.getItem(this.storageKey)??null;}catch{}
  if(raw!==null){
   try{const data=JSON.parse(raw);if(isPlainObject(data)&&data.version===SETTINGS_VERSION&&isPlainObject(data.settings)){
    for(const key of Object.keys(DEFAULT_SETTINGS)){try{if(Object.hasOwn(data.settings,key))this.settings[key]=normalizeSetting(key,data.settings[key]);}catch{this.settings[key]=DEFAULT_SETTINGS[key];}}
    if(!Object.hasOwn(data.settings,'animationStyle')&&data.settings.animationEnabled===false)this.settings.animationStyle='A';
    return;
   }}catch{}
   this.#save();return;
  }
  try{const legacy=this.storage?.getItem(this.legacyThemeKey);if(legacy==='dark'||legacy==='light')this.settings.theme=legacy;}catch{}
  this.#save();
 }
 #apply(key,value,reason){
  try{this.onChange(key,value,reason,this.getAll());}catch(error){console.error('应用全局设置失败：',key,error);}
  for(const listener of this.listeners){try{listener(key,value,reason,this.getAll());}catch(error){console.error('全局设置监听器执行失败：',error);}}
 }
 #applyAll(reason){for(const [key,value] of Object.entries(this.settings))this.#apply(key,value,reason);}
 #save(){try{this.storage?.setItem(this.storageKey,JSON.stringify({version:SETTINGS_VERSION,settings:this.getAll()}));}catch(error){console.warn('保存全局设置失败：',error);}}
}