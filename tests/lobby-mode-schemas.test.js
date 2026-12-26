import test from 'node:test';
import assert from 'node:assert/strict';
import { getLobbyModeSchema } from '../js/presentation/lobby/LobbyModeSchemas.js';

const difficultyLevels=[
    {value:'beginner',label:'入门',depth:1},{value:'easy',label:'简单',depth:2},
    {value:'medium',label:'普通',depth:4},{value:'advanced',label:'进阶',depth:5},
    {value:'hard',label:'困难',depth:9},{value:'expert',label:'专家',depth:10}
];
const mode=(id,capabilities={},aiProviderId='search')=>({
    id,name:id,rulesetId:id,aiProviderId,capabilities,difficultyLevels
});
const group=(schema,id)=>schema.groups.find(item=>item.id===id);
const field=(schema,id)=>schema.groups.flatMap(item=>item.fields).find(item=>item.id===id);

test('all modes receive common player and map configuration schemas',()=>{
    for(const id of ['classic','quick','single-trunk','frontier','campaign']){
        const schema=getLobbyModeSchema(mode(id,{clock:id!=='campaign'}));
        assert.equal(schema.modeId,id);
        assert.ok(group(schema,'players'));
        assert.ok(group(schema,'map'));
        assert.equal(field(schema,'red-control').type,'segmented');
        assert.equal(field(schema,'red-difficulty').type,'slider');
        assert.deepEqual(field(schema,'red-difficulty').options.map(item=>item.depth),[1,2,4,5,9,10]);
    }
});

test('Quick and Frontier expose only their shared fortress-limit rule control',()=>{
    for(const id of ['quick','frontier']){
        const schema=getLobbyModeSchema(mode(id,{clock:true}));
        assert.ok(field(schema,'max-fortresses'));
        assert.equal(field(schema,'max-fortresses').optionsFromTarget,true);
    }
    assert.equal(field(getLobbyModeSchema(mode('classic',{clock:true})),'max-fortresses'),undefined);
});

test('Frontier clock is fixed and Campaign remains local-only without persistence or replay',()=>{
    const frontier=getLobbyModeSchema(mode('frontier',{clock:true,persistence:true,replay:true}));
    assert.equal(field(frontier,'frontier-clock-note').type,'note');
    assert.equal(field(frontier,'clock-enabled'),undefined);
    const campaign=getLobbyModeSchema(mode('campaign',{clock:false,persistence:false,replay:false},null));
    assert.equal(group(campaign,'clock'),undefined);
    assert.equal(group(campaign,'campaign-rules').fields.length,11);
    assert.deepEqual(campaign.playerModes,['human']);
    assert.deepEqual(field(campaign,'red-control').options,[{value:'human',label:'人工'}]);
    assert.equal(field(campaign,'area-count').min,100);
    assert.equal(field(campaign,'area-count').disabled,true);
});

test('clock custom controls depend on both the clock toggle and custom preset',()=>{
    const schema=getLobbyModeSchema(mode('classic',{clock:true}));
    const expected=[
        {targetId:'clock-enabled-input',checked:true},
        {targetId:'clock-preset-select',value:'custom'}
    ];
    for(const id of ['clock-minutes','clock-seconds','clock-increment']){
        assert.deepEqual(field(schema,id).visibleWhen.all,expected,`${id} must require an enabled custom clock`);
    }
    const campaign=getLobbyModeSchema(mode('campaign',{clock:false},null));
    for(const id of ['red-control','blue-control']){
        assert.deepEqual(field(campaign,id).options,[{value:'human',label:'人工'}]);
    }
    const aiMode=getLobbyModeSchema(mode('classic',{clock:true}));
    assert.deepEqual(field(aiMode,'blue-control').options,field(aiMode,'red-control').options);
});
