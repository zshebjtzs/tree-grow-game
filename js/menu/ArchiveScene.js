const canvas=document.getElementById('archive-ecosystem-canvas');
if(canvas){
 const host=canvas.parentElement,ctx=canvas.getContext('2d',{alpha:false});
 let width=0,height=0,dpr=1,frame=0,raf=0,visible=true,reduced=false,pointer={x:0,y:0},seed=0x71a3c9;
 const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296};
 const branches=[];
 function build(){
  seed=0x71a3c9;branches.length=0;
  const cx=.51,cy=.83;
  function grow(x,y,angle,length,depth,thickness){
   const bend=(rand()-.5)*.56,ex=x+Math.cos(angle+bend)*length,ey=y+Math.sin(angle+bend)*length;
   branches.push({x,y,ex,ey,angle:angle+bend,length,depth,thickness,curve:(rand()-.5)*.32});
   if(depth<=0)return;
   const split=depth>3?2+(rand()>.78?1:0):2;
   for(let i=0;i<split;i++){
    const spread=(i-(split-1)/2)*(depth>3?.55:.76)+(rand()-.5)*.22;
    grow(ex,ey,angle+bend+spread,length*(.68+rand()*.12),depth-1,thickness*.72);
   }
  }
  grow(cx,cy,-Math.PI/2,.17,6,.008);
 }
 function resize(){
  const r=host.getBoundingClientRect();if(!r.width||!r.height)return;
  width=r.width;height=r.height;dpr=Math.min(2,window.devicePixelRatio||1);
  canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
  ctx.setTransform(dpr,0,0,dpr,0,0);draw(0);
 }
 function palette(){
  return document.documentElement.dataset.theme==='light'
   ?{bg:'#DCD4C3',line:'#64765D',fine:'#8C816D',oxide:'#B56F53',node:'#EEE6D5'}
   :{bg:'#1E1B23',line:'#9AA987',fine:'#766E7A',oxide:'#B56F53',node:'#D6C9AD'};
 }
 function draw(t){
  if(!ctx||!width||!height)return;
  const p=palette();ctx.fillStyle=p.bg;ctx.fillRect(0,0,width,height);
  const sx=width*(.015+pointer.x*.009),sy=height*(.012+pointer.y*.009);
  // Irregular strata: quiet topographic contours, never a regular dashboard grid.
  for(let layer=0;layer<8;layer++){
   ctx.beginPath();const base=height*(.15+layer*.105);
   for(let x=-20;x<=width+20;x+=8){
    const y=base+Math.sin(x*.009+layer*.8+t*.00012)*height*.026+Math.sin(x*.021-layer)*height*.009;
    if(x===-20)ctx.moveTo(x+sx,y+sy);else ctx.lineTo(x+sx,y+sy);
   }
   ctx.strokeStyle=p.fine;ctx.globalAlpha=.13-layer*.009;ctx.lineWidth=.7;ctx.stroke();
  }
  ctx.globalAlpha=1;
  // Botanical topology, branching with taper and subtle animated growth.
  const scale=Math.min(width,height)*1.5,ox=width*.03+sx,oy=height*.04+sy;
  for(const b of branches){
   const progress=reduced?1:Math.min(1,Math.max(.08,(t*.00012+b.depth*.17)%1.22));
   const x=ox+b.x*width,y=oy+b.y*height,ex=ox+(b.x+(b.ex-b.x)*progress)*width,ey=oy+(b.y+(b.ey-b.y)*progress)*height;
   const dx=ex-x,dy=ey-y;
   ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+dx*.48+Math.sin(t*.0002+b.depth)*5,y+dy*.46,ex,ey);
   ctx.strokeStyle=b.depth<2?p.oxide:p.line;ctx.globalAlpha=.26+b.depth*.075;ctx.lineWidth=Math.max(.65,b.thickness*scale);ctx.lineCap='round';ctx.stroke();
   if(progress>.96){
    ctx.beginPath();ctx.arc(ex,ey,Math.max(1.1,b.thickness*scale*.72),0,Math.PI*2);ctx.fillStyle=b.depth<2?p.oxide:p.node;ctx.globalAlpha=.48+b.depth*.06;ctx.fill();
   }
  }
  ctx.globalAlpha=1;
  // A few suspended mineral-like particles.
  for(let i=0;i<42;i++){
   const x=(randAt(i*17+3)*width+Math.sin(t*.00015+i)*7+width)%width;
   const y=(randAt(i*31+7)*height+t*.003*(i%3+1))%height;
   ctx.beginPath();ctx.arc(x,y,((i%4)+1)*.38,0,Math.PI*2);ctx.fillStyle=i%7===0?p.oxide:p.line;ctx.globalAlpha=.22;ctx.fill();
  }
  ctx.globalAlpha=1;
 }
 function randAt(n){let x=(n+0x9e3779b9)>>>0;x^=x>>>16;x=Math.imul(x,0x7feb352d);x^=x>>>15;x=Math.imul(x,0x846ca68b);x^=x>>>16;return(x>>>0)/4294967296}
 function tick(now){raf=0;if(!visible||reduced)return;frame=now;draw(now);raf=requestAnimationFrame(tick)}
 function start(){if(!visible||reduced||raf)return;raf=requestAnimationFrame(tick)}
 function stop(){if(raf){cancelAnimationFrame(raf);raf=0}}
 function motionChanged(){reduced=document.documentElement.dataset.reduceMotion==='true'||matchMedia('(prefers-reduced-motion: reduce)').matches; if(reduced){stop();draw(frame)}else start()}
 new ResizeObserver(resize).observe(host);build();resize();motionChanged();
 document.addEventListener('visibilitychange',()=>{visible=!document.hidden;if(visible)start();else stop()});
 window.addEventListener('resize',resize,{passive:true});
 window.addEventListener('storage',motionChanged);
 document.addEventListener('change',e=>{if(e.target.matches('#setting-reduce-motion'))motionChanged()});
 document.addEventListener('click',e=>{if(e.target.closest('#settings-reset-btn,#settings-import-btn'))setTimeout(motionChanged,0)});
 host.addEventListener('pointermove',e=>{const r=host.getBoundingClientRect();pointer.x=(e.clientX-r.left)/r.width-.5;pointer.y=(e.clientY-r.top)/r.height-.5});
 host.addEventListener('pointerleave',()=>{pointer={x:0,y:0}});
 new MutationObserver(motionChanged).observe(document.documentElement,{attributes:true,attributeFilter:['data-reduce-motion','data-theme']});
}
