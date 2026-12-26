import { getLobbyModeSchema, AI_LEVELS } from '../presentation/lobby/LobbyModeSchemas.js';

function make(tag, className, text) {
    const element=document.createElement(tag);
    if(className)element.className=className;
    if(text!==undefined)element.textContent=String(text);
    return element;
}
function dispatch(target, type='change') {
    if(!target)return;
    target.dispatchEvent(new Event(type,{bubbles:true}));
}

export function syncLobbyDrawerBusyState({startButton,cancelButton,closeButton,dialog},busy) {
    const isBusy=Boolean(busy);
    if(startButton){startButton.disabled=isBusy;startButton.textContent=isBusy?'正在准备对局…':'开始生长';}
    if(cancelButton)cancelButton.disabled=isBusy;
    if(closeButton)closeButton.disabled=isBusy;
    dialog?.setAttribute('aria-busy',String(isBusy));
}
export class LobbyConfigDrawer {
    constructor(root,{adapter,scene,onStart=()=>{},audio=null}={}) {
        if(!root||!adapter||!scene)throw new TypeError('LobbyConfigDrawer 缺少依赖');
        this.root=root;this.adapter=adapter;this.scene=scene;this.onStart=onStart;this.audio=audio;
        this.layer=root.querySelector('#lobby-config-layer');
        this.dialog=root.querySelector('#lobby-config-drawer');
        this.modeList=root.querySelector('#lobby-mode-list');
        this.fieldsHost=root.querySelector('#lobby-config-fields');
        this.error=root.querySelector('#lobby-config-error');
        this.startButton=root.querySelector('#lobby-config-start');
        this.cancelButton=root.querySelector('#lobby-config-cancel');
        this.closeButton=root.querySelector('#lobby-config-close');
        if(!this.layer||!this.dialog||!this.modeList||!this.fieldsHost)throw new Error('大厅配置抽屉缺少必要 DOM');
        this.modes=adapter.getAvailableModes();
        this.selectedModeId=adapter.getFormState()['mode-select']||this.modes[0]?.id||'classic';
        this.confirmedState=adapter.getFormState();
        this.returnFocus=null;this.busy=false;this.opened=false;
        this.viewport=globalThis.visualViewport||null;
        this.viewportUpdate=()=>this.#updateViewport();
        this.viewport?.addEventListener('resize',this.viewportUpdate);
        this.viewport?.addEventListener('scroll',this.viewportUpdate);
        this.click=e=>this.#click(e);this.keydown=e=>this.#keydown(e);
        this.change=e=>this.#change(e);
        this.cancel=()=>this.close();
        this.start=()=>this.#start();
        this.layer.addEventListener('click',this.click);
        this.dialog.addEventListener('change',this.change);
        this.dialog.addEventListener('input',this.change);
        this.cancelButton?.addEventListener('click',this.cancel);
        this.closeButton?.addEventListener('click',this.cancel);
        this.startButton?.addEventListener('click',this.start);
        this.#render();
        // The lobby root survives controller disposal, so never trust stale DOM state.
        this.setBusy(false);
        this.#updateValidity();
    }
    open() {
        if(this.busy||this.opened)return;
        this.returnFocus=document.activeElement;
        this.returnFocus?.setAttribute?.('aria-expanded','true');
        this.adapter.applyFormState(this.confirmedState);
        this.selectedModeId=this.adapter.getFormState()['mode-select']||this.selectedModeId;
        this.#render();
        this.layer.hidden=false;this.opened=true;
        this.#updateViewport();
        this.dialog.getBoundingClientRect();
        this.root.classList.add('lobby-config-open');
        this.scene.setSpeed(.25);this.scene.setDimmed(true);
        this.#updateValidity();
        document.addEventListener('keydown',this.keydown,true);
        this.dialog.focus();
        this.audio?.play('drawer-open');
    }
    close({commit=false,restoreFocus=true}={}) {
        if(!this.opened)return;
        if(commit)this.confirmedState=this.adapter.getFormState();
        else this.adapter.applyFormState(this.confirmedState);
        this.opened=false;this.layer.hidden=true;this.root.classList.remove('lobby-config-open');
        this.returnFocus?.setAttribute?.('aria-expanded','false');
        this.scene.setSpeed(1);this.scene.setDimmed(false);
        document.removeEventListener('keydown',this.keydown,true);
        this.#setError('');
        if(restoreFocus)this.returnFocus?.focus?.();
        this.audio?.play('drawer-close');
    }
    commit(){this.confirmedState=this.adapter.getFormState();}
    setBusy(value) {
        this.busy=Boolean(value);
        syncLobbyDrawerBusyState(this,this.busy);
    }
    setError(message) {
        this.#setError(message);
        if(message)this.error?.scrollIntoView?.({block:'nearest'});
    }
    #setError(message) {
        if(!this.error)return;
        this.error.textContent=message||'';
        this.error.hidden=!message;
    }
    #updateViewport() {
        if(!this.viewport)return;
        const layoutHeight=globalThis.innerHeight||document.documentElement.clientHeight;
        this.root.style.setProperty('--lobby-layout-height',layoutHeight+'px');
        this.root.style.setProperty('--lobby-viewport-height',Math.max(240,this.viewport.height)+'px');
        this.root.style.setProperty('--lobby-viewport-offset',Math.max(0,this.viewport.offsetTop)+'px');
    }
    #click(event) {
        if(event.target===this.layer||event.target.classList?.contains('lobby-config-backdrop')){this.close();return;}
        const segment=event.target.closest?.('[data-lobby-type="segmented-button"]');
        if(!segment)return;
        const target=document.getElementById(segment.dataset.lobbyTarget);if(!target)return;
        target.value=segment.dataset.lobbyValue;
        dispatch(target,'change');
        if(target.id==='red-control-select'||target.id==='blue-control-select')this.adapter.syncPlayerFields();
        this.#syncControlValues();this.#syncVisibility();this.#setError('');this.#updateValidity();
    }
    #keydown(event) {
        if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(!this.busy)this.close();return;}
        if(event.key!=='Tab')return;
        const focusable=[...this.dialog.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),[tabindex="0"]')].filter(el=>!el.closest('[hidden]'));
        if(!focusable.length){event.preventDefault();this.dialog.focus();return;}
        const first=focusable[0],last=focusable[focusable.length-1];
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
    }
    #change(event) {
        const control=event.target.closest('[data-lobby-target]');
        if(!control)return;
        const targetId=control.dataset.lobbyTarget,target=document.getElementById(targetId);
        if(!target)return;
        if(control.dataset.lobbyType==='range') {
            const options=JSON.parse(control.dataset.lobbyOptions||'[]');
            const option=options[Number(control.value)];
            if(option)target.value=option.value;
        } else if(target.type==='checkbox') target.checked=control.checked;
        else target.value=control.value;
        dispatch(target,event.type==='input'?'input':'change');
        if(targetId==='mode-select')this.selectedModeId=target.value;
        if(targetId==='area-count-input')this.adapter.syncModeFields();
        if(targetId==='red-control-select'||targetId==='blue-control-select')this.adapter.syncPlayerFields();
        if(targetId==='clock-enabled-input'||targetId==='clock-preset-select')this.adapter.syncClockFields();
        if(targetId==='mode-select')this.#render();
        else {this.#syncControlValues();this.#syncVisibility();this.#updateValidity();}
        this.#setError('');
    }
    #render() {
        const selected=this.modes.find(mode=>mode.id===this.selectedModeId)||this.modes[0];
        if(!selected)return;
        this.selectedModeId=selected.id;
        this.modeList.replaceChildren();
        for(const mode of this.modes) {
            const button=make('button','lobby-mode-choice');
            button.type='button';button.dataset.modeId=mode.id;button.setAttribute('aria-pressed',String(mode.id===selected.id));
            const name=make('strong','',mode.name),description=make('small','',mode.description);
            const tags=make('span','lobby-mode-tags');
            tags.textContent=[mode.aiProviderId?'人机':'本地双人',mode.capabilities.clock?'棋钟':null,mode.capabilities.persistence?'存档':null,mode.capabilities.replay?'回放':null].filter(Boolean).join(' · ');
            button.append(name,description,tags);
            button.addEventListener('click',()=>this.#selectMode(mode.id));
            this.modeList.append(button);
        }
        this.schema=getLobbyModeSchema(selected);
        this.fieldsById=new Map(this.schema.groups.flatMap(group=>group.fields).map(field=>[field.id,field]));
        const schema=this.schema;
        const title=this.dialog.querySelector('#lobby-config-mode-title');
        const description=this.dialog.querySelector('#lobby-config-mode-description');
        if(title)title.textContent=schema.title;
        if(description)description.textContent=schema.description;
        this.fieldsHost.replaceChildren();
        for(const group of schema.groups) {
            const section=group.advanced?make('details','lobby-config-group lobby-config-group-advanced'):make('section','lobby-config-group');
            section.dataset.groupId=group.id;
            const heading=make(group.advanced?'summary':'div','lobby-config-group-heading');
            heading.append(make('h3','',group.title),make('p','',group.description));
            const grid=make('div','lobby-config-field-grid');
            for(const field of group.fields)grid.append(this.#renderField(field));
            section.append(heading,grid);this.fieldsHost.append(section);
        }
        this.#syncControlValues();this.#syncVisibility();this.#updateValidity();
    }
    #selectMode(modeId) {
        this.adapter.setMode(modeId);this.selectedModeId=modeId;
        this.#render();this.audio?.play('mode-change');
    }
    #renderField(field) {
        const wrapper=make(field.type==='segmented'?'div':'label','lobby-config-field');wrapper.dataset.fieldId=field.id;
        const caption=make('span','lobby-config-field-label',field.label);wrapper.append(caption);
        if(field.type==='note') {
            wrapper.classList.add('lobby-config-note');wrapper.append(make('strong','',field.text));return wrapper;
        }
        const normalizedType=field.type==='slider'?'range':field.type==='segmented'?'segmented':field.type==='toggle'?'checkbox':field.type==='seed'?'number':field.type;
        if(normalizedType==='segmented') {
            const group=make('div','lobby-segmented');group.setAttribute('role','group');group.setAttribute('aria-label',field.label);
            for(const option of field.options||[]) {
                const button=make('button','',option.label);button.type='button';
                button.dataset.lobbyTarget=field.targetId;button.dataset.lobbyType='segmented-button';button.dataset.lobbyValue=option.value;
                button.setAttribute('aria-pressed','false');group.append(button);
            }
            wrapper.append(group);
            if(field.hint)wrapper.append(make('small','lobby-config-field-hint',field.hint));
            return wrapper;
        }
        const control=normalizedType==='select'?make('select','lobby-config-control')
            :make('input','lobby-config-control');
        control.dataset.lobbyTarget=field.targetId;control.dataset.lobbyType=normalizedType;
        control.id='lobby-field-'+field.id;
        if(normalizedType==='select') {
            let options=field.options||[];
            if(field.optionsFromTarget) {
                const source=document.getElementById(field.targetId);
                options=source?[...source.options].map(o=>({value:o.value,label:o.textContent})):options;
            }
            for(const option of options){const item=make('option','',option.label);item.value=option.value;control.append(item);}
        } else if(normalizedType==='range') {
            control.type='range';control.min='0';control.max=String((field.options||AI_LEVELS).length-1);control.step='1';
            control.dataset.lobbyOptions=JSON.stringify(field.options||AI_LEVELS);
        } else if(normalizedType==='checkbox') {
            control.type='checkbox';control.className='lobby-config-checkbox';
        } else {
            control.type='number';for(const key of ['min','max','step','placeholder'])if(field[key]!==undefined)control[key]=String(field[key]);
        }
        if(field.disabled)control.disabled=true;
        wrapper.htmlFor=control.id;wrapper.append(control);
        if(normalizedType==='range') {
            const value=make('strong','lobby-config-range-value');value.dataset.rangeValue=field.id;wrapper.append(value);
        }
        if(field.hint)wrapper.append(make('small','lobby-config-field-hint',field.hint));
        return wrapper;
    }
    #syncControlValues() {
        for(const control of this.fieldsHost.querySelectorAll('[data-lobby-target]')) {
            const target=document.getElementById(control.dataset.lobbyTarget);if(!target)continue;
            if(control.dataset.lobbyType==='segmented-button'){
                const option=[...target.options].find(item=>item.value===control.dataset.lobbyValue);
                control.disabled=Boolean(option?.disabled);
                control.setAttribute('aria-pressed',String(control.dataset.lobbyValue===target.value));
                continue;
            }
            if(control.dataset.lobbyType==='range') {
                const options=JSON.parse(control.dataset.lobbyOptions||'[]');
                const index=Math.max(0,options.findIndex(o=>o.value===target.value));
                control.value=String(index);
                const value=this.fieldsHost.querySelector('[data-range-value="'+control.closest('[data-field-id]')?.dataset.fieldId+'"]');
                if(value){const option=options[index];value.textContent=option?option.label+' · 搜索深度 '+option.depth:'—';}
            } else if(target.type==='checkbox')control.checked=target.checked;
            else {
                const field=control.closest('[data-field-id]');
                const descriptor=this.fieldsById?.get(field?.dataset.fieldId);
                if(control.tagName==='SELECT'&&descriptor?.optionsFromTarget){
                    const selected=target.value;control.replaceChildren(...[...target.options].map(option=>{const item=make('option','',option.textContent);item.value=option.value;return item;}));control.value=selected;
                } else if(control.tagName==='SELECT'&&![...control.options].some(option=>option.value===target.value)){
                    const option=make('option','',target.value);option.value=target.value;control.append(option);
                }
                control.value=target.value;
            }
        }
    }
    #syncVisibility() {
        for(const wrapper of this.fieldsHost.querySelectorAll('[data-field-id]')) {
            const field=this.fieldsById?.get(wrapper.dataset.fieldId);
            if(!field?.visibleWhen){wrapper.hidden=false;continue;}
            const rules=field.visibleWhen.all||[field.visibleWhen];
            const visible=rules.every(rule=>{const target=document.getElementById(rule.targetId);return rule.checked!==undefined?Boolean(target?.checked)===rule.checked:target?.value===rule.value;});
            wrapper.hidden=!visible;
        }
    }
    #updateValidity() {
        if(!this.startButton||this.busy)return;
        try{this.adapter.validateNewMatch();this.startButton.disabled=false;if(this.opened)this.#setError('');}
        catch(error){this.startButton.disabled=true;if(this.opened)this.#setError(error?.message||'请检查必填配置项。');}
    }
    async #start() {
        if(this.busy)return;
        this.#setError('');
        let config;
        try{config=this.adapter.validateNewMatch();}
        catch(error){this.#setError(error?.message||'配置无效，请检查输入。');return;}
        this.setBusy(true);this.audio?.play('start-confirm');
        try{await this.onStart(config);}
        catch(error){this.setBusy(false);this.#setError(error?.message||'无法启动对局，请检查配置。');return;}
        this.confirmedState=this.adapter.getFormState();
    }
    dispose() {
        // Reset persistent DOM even when close() is a no-op because the layer is hidden.
        this.setBusy(false);
        this.close({restoreFocus:false});
        this.layer.removeEventListener('click',this.click);
        this.viewport?.removeEventListener('resize',this.viewportUpdate);
        this.viewport?.removeEventListener('scroll',this.viewportUpdate);
        this.dialog.removeEventListener('change',this.change);
        this.dialog.removeEventListener('input',this.change);
        this.cancelButton?.removeEventListener('click',this.cancel);
        this.closeButton?.removeEventListener('click',this.cancel);
        this.startButton?.removeEventListener('click',this.start);
    }
}
