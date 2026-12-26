export function getTopologyBoundsCenter(nodes,dimensions={width:1800,height:1200}) {
    const alive=(Array.isArray(nodes)?nodes:[]).filter(node=>!node.isDestroyed&&Number.isFinite(node.x)&&Number.isFinite(node.y));
    if(!alive.length)return{x:dimensions.width/2,y:dimensions.height/2};
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(const node of alive){minX=Math.min(minX,node.x);minY=Math.min(minY,node.y);maxX=Math.max(maxX,node.x);maxY=Math.max(maxY,node.y);}
    return{x:(minX+maxX)/2,y:(minY+maxY)/2};
}
