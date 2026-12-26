const AI_LEVELS = Object.freeze([
    { value: 'beginner', label: '入门', depth: 1 },
    { value: 'easy', label: '简单', depth: 2 },
    { value: 'medium', label: '普通', depth: 4 },
    { value: 'advanced', label: '进阶', depth: 5 },
    { value: 'hard', label: '困难', depth: 9 },
    { value: 'expert', label: '专家', depth: 10 }
]);
const playerGroup = (difficultyLevels = AI_LEVELS, supportsAI = true) => {
    const controlOptions = [{value:'human',label:'人工'}, ...(supportsAI ? [{value:'ai',label:'AI'}] : [])];
    return ({
    id: 'players', title: '对战双方', description: '选择双方控制方式；AI 难度使用当前搜索预算。',
    fields: [
        { id: 'red-control', label: '红方控制', type: 'segmented', targetId: 'red-control-select', options: controlOptions },
        { id: 'red-difficulty', label: '红方 AI 难度', type: 'slider', targetId: 'red-difficulty-select', options: difficultyLevels, visibleWhen: { targetId:'red-control-select', value:'ai' } },
        { id: 'blue-control', label: '蓝方控制', type: 'segmented', targetId: 'blue-control-select', options: controlOptions },
        { id: 'blue-difficulty', label: '蓝方 AI 难度', type: 'slider', targetId: 'blue-difficulty-select', options: difficultyLevels, visibleWhen: { targetId:'blue-control-select', value:'ai' } }
    ]
    });
};
const mapGroup = modeId => ({
    id: 'map', title: '地图生成', advanced: true, description: '区域数量与种子共同决定地图；种子留空时自动生成。',
    fields: [
        { id:'area-count', label:'区域数量', type:'number', targetId:'area-count-input', min: modeId==='campaign'?100:20, max:100, step:1, disabled:modeId==='campaign', hint:modeId==='campaign'?'战役模式使用 100 个区域。': '支持 20–100 个区域。' },
        { id:'map-seed', label:'地图种子', type:'seed', targetId:'generation-seed-input', min:0, max:4294967295, step:1, placeholder:'留空则随机生成', hint:'相同种子与区域数量将复现相同地图。' }
    ]
});
const clockGroup = modeId => ({
    id:'clock', title:'棋钟', advanced:true, description: modeId==='frontier'?'边境争夺使用固定 1 分钟整局棋钟及每回合 4 秒决策时限。':'棋钟可选；AI 思考不消耗玩家时间。',
    fields: modeId==='frontier'
        ? [{id:'frontier-clock-note',label:'固定计时规则',type:'note',text:'整局 1:00 + 0 秒 · 每回合 4 秒决策时限'}]
        : [
            {id:'clock-enabled',label:'启用棋钟',type:'toggle',targetId:'clock-enabled-input'},
            {id:'clock-preset',label:'时间方案',type:'select',targetId:'clock-preset-select',visibleWhen:{targetId:'clock-enabled-input',checked:true},options:[{value:'1+0',label:'1 分钟 + 0 秒'},{value:'3+2',label:'3 分钟 + 2 秒'},{value:'5+5',label:'5 分钟 + 5 秒'},{value:'10+15',label:'10 分钟 + 15 秒'},{value:'60+0',label:'60 分钟 + 0 秒'},{value:'custom',label:'自定义'}]},
            {id:'clock-minutes',label:'每方初始时间 · 分',type:'number',targetId:'clock-initial-minutes',min:0,max:90,step:1,visibleWhen:{all:[{targetId:'clock-enabled-input',checked:true},{targetId:'clock-preset-select',value:'custom'}]}},
            {id:'clock-seconds',label:'每方初始时间 · 秒',type:'number',targetId:'clock-initial-seconds',min:0,max:59,step:1,visibleWhen:{all:[{targetId:'clock-enabled-input',checked:true},{targetId:'clock-preset-select',value:'custom'}]}},
            {id:'clock-increment',label:'每步附加时间 · 秒',type:'number',targetId:'clock-increment-seconds',min:0,max:120,step:1,visibleWhen:{all:[{targetId:'clock-enabled-input',checked:true},{targetId:'clock-preset-select',value:'custom'}]}}
        ]
});
const campaignGroup = () => ({
    id:'campaign-rules',title:'战役规则参数',advanced:true,description:'这些数值沿用现有战役模式配置，不在大厅另建规则。',
    fields:[
        {id:'campaign-thorn',label:'《荆棘》成本',type:'number',targetId:'campaign-cost-thorn',min:0,max:999,step:1,placeholder:'未配置'},
        {id:'campaign-zone',label:'《禁区》成本',type:'number',targetId:'campaign-cost-forbidden-zone',min:0,max:999,step:1,placeholder:'未配置'},
        {id:'campaign-ambush',label:'《伏击》成本',type:'number',targetId:'campaign-cost-ambush',min:0,max:999,step:1,placeholder:'未配置'},
        {id:'campaign-seal',label:'《封印》成本',type:'number',targetId:'campaign-cost-seal',min:0,max:999,step:1,placeholder:'未配置'},
        {id:'campaign-zone-duration',label:'《禁区》持续完整轮次',type:'number',targetId:'campaign-zone-duration',min:1,max:30,step:1,placeholder:'未配置'},
        {id:'campaign-awakening',label:'苏醒期 · 完整轮次',type:'number',targetId:'campaign-phase-awakening',min:1,max:100,step:1},
        {id:'campaign-active',label:'活跃期 · 完整轮次',type:'number',targetId:'campaign-phase-active',min:1,max:100,step:1},
        {id:'campaign-turmoil',label:'动荡期 · 完整轮次',type:'number',targetId:'campaign-phase-turmoil',min:1,max:100,step:1},
        {id:'campaign-awakening-chance',label:'苏醒期事件概率 · %',type:'number',targetId:'campaign-event-chance-awakening',min:0,max:100,step:1},
        {id:'campaign-active-chance',label:'活跃期事件概率 · %',type:'number',targetId:'campaign-event-chance-active',min:0,max:100,step:1},
        {id:'campaign-turmoil-chance',label:'动荡期事件概率 · %',type:'number',targetId:'campaign-event-chance-turmoil',min:0,max:100,step:1}
    ]
});
const modeRuleGroup = modeId => {
    if (modeId==='quick'||modeId==='frontier') return {
        id:'mode-rules',title:'模式规则',advanced:true,description:'堡垒上限范围由当前地图规模动态计算。',
        fields:[{id:'max-fortresses',label:'每方堡垒数量上限',type:'select',targetId:'max-fortresses-select',optionsFromTarget:true}]
    };
    if (modeId==='campaign') return campaignGroup();
    return null;
};
export function getLobbyModeSchema(mode) {
    if (!mode || typeof mode.id!=='string') throw new TypeError('大厅模式定义无效');
    const groups=[playerGroup(mode.difficultyLevels||AI_LEVELS,Boolean(mode.aiProviderId)),mapGroup(mode.id)];
    const ruleGroup=modeRuleGroup(mode.id);if(ruleGroup)groups.push(ruleGroup);
    if(mode.capabilities?.clock)groups.push(clockGroup(mode.id));
    return Object.freeze({
        modeId:mode.id,
        title:mode.name,
        description:mode.description||'选择规则参数并开始对局。',
        playerModes:mode.aiProviderId?['human','ai']:['human'],
        capabilities:mode.capabilities,
        groups:Object.freeze(groups)
    });
}
export { AI_LEVELS };
