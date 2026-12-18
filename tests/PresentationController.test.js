import test from 'node:test';
import assert from 'node:assert/strict';
import {PresentationController} from '../js/presentation/PresentationController.js';
test('growth presentation exposes and clears animation state',()=>{let complete,renders=0;const fake={isRunning:true,play(o){complete=o.onComplete;o.onUpdate(.5);},cancel(){this.isRunning=false;}};const c=new PresentationController({render:()=>renders++,animationController:fake});let done=0;c.playGrowth({node:{id:2,x:20,y:30},parent:{id:1,x:10,y:15},onComplete:()=>done++});assert.equal(c.animationState.progress,.5);complete();assert.equal(c.animationState,null);assert.equal(done,1);assert.equal(renders,2);});
test('cancel clears active presentation state',()=>{const c=new PresentationController({animationController:{isRunning:false,play(){},cancel(){}}});c.animationState={type:'growth'};assert.equal(c.cancel(),true);assert.equal(c.animationState,null);});

test('style changes apply to subsequent growth animation metadata and duration',()=>{
    let played;
    const fake={isRunning:false,play(options){played=options;options.onUpdate(.5);},cancel(){}};
    const c=new PresentationController({animationController:fake});
    c.setStyle('C');
    c.playGrowth({node:{id:2,x:20,y:30},parent:{id:1,x:10,y:15}});
    assert.equal(c.animationState.style,'C');
    assert.equal(played.duration,280);
});

test('freeze presentation carries the selected style into renderer state',()=>{
    let played;
    const c=new PresentationController({animationController:{isRunning:false,play(options){played=options;},cancel(){}}});
    c.setStyle('C');
    c.playFreeze({node:{id:4,x:12,y:18}});
    assert.equal(c.animationState.type,'freeze');
    assert.equal(c.animationState.style,'C');
    assert.equal(played.duration,360);
});

test('reduced motion disables animation playback and can be restored',()=>{const states=[];const fake={isRunning:false,play(){},cancel(){},setEnabled(value){states.push(value);return value;}};const controller=new PresentationController({animationController:fake});assert.equal(controller.setReducedMotion(true),true);assert.deepEqual(states,[false]);assert.equal(controller.setReducedMotion(false),false);assert.deepEqual(states,[false,true]);});
