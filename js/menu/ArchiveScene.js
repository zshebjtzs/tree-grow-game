const canvas=document.getElementById('archive-ecosystem-canvas');
if(canvas){
 const host=canvas.parentElement,ctx=canvas.getContext('2d',{alpha:false});
 let width=0,height=0,dpr=1,frame=0,raf=0,visible=true,reduced=false,pointer={x:0,y:0},seed=0x71a3c9;
 const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296};
 const branches=[];
 function build(){
  seed=0x71a3c9;branches.length=0;
  const systems=[
   {x:.31,y:.82,a:-1.72,l:.145,d:5,w:.009},
   {x:.48,y:.88,a:-1.48,l:.19,d:6,w:.011},
   {x:.67,y:.84,a:-1.38,l:.155,d:5,w:.008},
   {x:.79,y:.88,a:-1.82,l:.105,d:4,w:.006}
  ];
  function grow(x,y,angle,length,depth,thickness,side=0){
   const bend=(rand()-.5)*.7+side*.045;
   const heading=angle+bend;
   const ex=x+Math.cos(heading)*length,ey=y+Math.sin(heading)*length;
   branches.push({x,y,ex,ey,angle:heading,length,depth,thickness,curve:(rand()-.5)*.4,side});
   if(depth<=0)return;
   const split=depth>4?2+(rand()>.64?1:0):2;
   for(let i=0;i<split;i++){
    const bias=(i-(split-1)/2)*(depth>4?.48:.72);
    const drift=(rand()-.5)*.28;
    grow(ex,ey,heading+bias+drift,length*(.65+rand()*.17),depth-1,thickness*(.68+rand()*.06),side+(i-(split-1)/2)*.12);
   }
  }
  systems.forEach((s,i)=>grow(s.x,s.y,s.a,s.l,s.d,s.w,i-1.5));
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
  // Layered, irregular field contours: subtle enough to remain atmosphere rather than a grid.
  for(let layer=0;layer<9;layer++){
   ctx.beginPath();const base=height*(.11+layer*.105);
   for(let x=-24;x<=width+24;x+=7){
    const y=base+Math.sin(x*.007+layer*.63+t*.00008)*height*.031+Math.sin(x*.019-layer*1.7)*height*.012;
    if(x===-24)ctx.moveTo(x+sx,y+sy);else ctx.lineTo(x+sx,y+sy);
   }
   ctx.strokeStyle=p.fine;ctx.globalAlpha=.15-layer*.009;ctx.lineWidth=layer%3===0?1:.55;ctx.stroke();
  }
  // A few incomplete specimen/isoline loops give the field a sense of scale.
  for(let i=0;i<5;i++){
   const cx=width*(.12+i*.19),cy=height*(.2+(i%2)*.39),rx=width*(.07+i*.006),ry=height*(.055+i*.004);
   ctx.beginPath();
   for(let a=0;a<Math.PI*1.72;a+=.035){
    const wobble=1+.055*Math.sin(a*5+i)+.025*Math.sin(a*11-i);
    const x=cx+Math.cos(a)*rx*wobble,y=cy+Math.sin(a)*ry*wobble;
    if(a===0)ctx.moveTo(x+sx,y+sy);else ctx.lineTo(x+sx,y+sy);
   }
   ctx.strokeStyle=p.fine;ctx.globalAlpha=.075;ctx.lineWidth=.65;ctx.stroke();
  }
  ctx.globalAlpha=1;
  // Several asymmetrical growth systems with tapered branches and visible fine twigs.
  const scale=Math.min(width,height)*1.5,ox=width*.03+sx,oy=height*.04+sy;
  for(const b of branches){
   const progress=reduced?1:Math.min(1,Math.max(.08,(t*.0001+b.depth*.13+b.side*.025)%1.2));
   const x=ox+b.x*width,y=oy+b.y*height,ex=ox+(b.x+(b.ex-b.x)*progress)*width,ey=oy+(b.y+(b.ey-b.y)*progress)*height;
   const dx=ex-x,dy=ey-y;
   ctx.beginPath();ctx.moveTo(x,y);
   ctx.quadraticCurveTo(x+dx*.48+Math.sin(t*.00016+b.depth+b.side)*6,y+dy*.46,ex,ey);
   ctx.strokeStyle=b.depth<2?p.oxide:p.line;ctx.globalAlpha=.3+b.depth*.068;
   ctx.lineWidth=Math.max(.55,b.thickness*scale);ctx.lineCap='round';ctx.stroke();
   if(progress>.96){
    const radius=Math.max(.75,b.thickness*scale*.66);
    ctx.beginPath();ctx.arc(ex,ey,radius,0,Math.PI*2);
    ctx.fillStyle=b.depth<2?p.oxide:p.node;ctx.globalAlpha=.52+b.depth*.045;ctx.fill();
    if(b.depth===0){
     ctx.beginPath();ctx.ellipse(ex+Math.sin(b.angle)*3,ey-2,2.4,4.2,b.angle,0,Math.PI*2);
     ctx.fillStyle=p.line;ctx.globalAlpha=.48;ctx.fill();
    }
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
