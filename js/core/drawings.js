// Рисунки хранятся как независимые штрихи; ластик удаляет весь штрих.
export const SCENE_WIDTH=1600;
export const SCENE_HEIGHT=900;
const finitePoint=p=>p && Number.isFinite(p.x) && Number.isFinite(p.y);
export function pointSegmentDistance(p,a,b){
  const dx=b.x-a.x,dy=b.y-a.y,len=dx*dx+dy*dy;
  const t=len ? Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/len)) : 0;
  return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
}
function segmentDistance(a,b,c,d){
  const cross=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
  const ab1=cross(a,b,c),ab2=cross(a,b,d),cd1=cross(c,d,a),cd2=cross(c,d,b);
  if (((ab1<0&&ab2>0)||(ab1>0&&ab2<0)) && ((cd1<0&&cd2>0)||(cd1>0&&cd2<0)))return 0;
  return Math.min(pointSegmentDistance(a,c,d),pointSegmentDistance(b,c,d),pointSegmentDistance(c,a,b),pointSegmentDistance(d,a,b));
}
export function eraseStrokeAt(strokes,a,b=a,radius=0){
  if(!Array.isArray(strokes)||!finitePoint(a)||!finitePoint(b))return false;
  let removed=false;
  for(let i=strokes.length-1;i>=0;i--){const stroke=strokes[i],points=Array.isArray(stroke.points)?stroke.points.filter(finitePoint):[];if(!points.length)continue;
    const limit=Math.max(0,radius)+(Number(stroke.width)||0)/2;let hit=points.length===1?pointSegmentDistance(points[0],a,b)<=limit:false;
    for(let j=1;j<points.length&&!hit;j++)hit=segmentDistance(a,b,points[j-1],points[j])<=limit;
    if(hit){strokes.splice(i,1);removed=true;}
  }
  return removed;
}
export function appendStrokePoint(stroke,p,minDistance=0){
  if(!finitePoint(p)||stroke.points.length>=2048)return false;
  const last=stroke.points.at(-1);if(last&&Math.hypot(p.x-last.x,p.y-last.y)<minDistance)return false;
  stroke.points.push({x:Math.round(p.x*1000)/1000,y:Math.round(p.y*1000)/1000});return true;
}
export function drawMapStrokes(ctx,strokes,gridX,gridY,g){
  ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
  for(const s of strokes||[]){const pts=Array.isArray(s.points)?s.points.filter(finitePoint):[];if(!pts.length)continue;ctx.beginPath();ctx.strokeStyle=s.color||'#ffcf67';ctx.lineWidth=Math.max(0.5,Math.min(2,Number(s.width)||.08)*g);ctx.moveTo(gridX(pts[0].x),gridY(pts[0].y));if(pts.length===1)ctx.lineTo(gridX(pts[0].x)+0.001,gridY(pts[0].y));else for(let i=1;i<pts.length;i++)ctx.lineTo(gridX(pts[i].x),gridY(pts[i].y));ctx.stroke();}
  ctx.restore();
}
const NS='http://www.w3.org/2000/svg';
function svgEl(name,attrs={}){const node=document.createElementNS(NS,name);for(const [key,val] of Object.entries(attrs))node.setAttribute(key,String(val));return node;}
export function sceneStrokePath(stroke){
  const pts=Array.isArray(stroke.points)?stroke.points.filter(finitePoint):[];
  if(!pts.length)return null;
  const d=pts.length===1?`M ${pts[0].x} ${pts[0].y} l 0.001 0`:`M ${pts.map(p=>`${p.x} ${p.y}`).join(' L ')}`;
  return svgEl('path',{d,fill:'none',stroke:stroke.color||'#ffcf67','stroke-width':Math.max(1,Math.min(100,Number(stroke.width)||8)),'stroke-linecap':'round','stroke-linejoin':'round'});
}
export function sceneDrawingLayer(strokes,interactive=false){
  const svg=svgEl('svg',{viewBox:`0 0 ${SCENE_WIDTH} ${SCENE_HEIGHT}`,preserveAspectRatio:'none',class:'scene-drawing-layer'+(interactive?' interactive':''),'aria-label':interactive?'Рисование на сцене':'Рисунок сцены'});
  for(const s of strokes||[]){const path=sceneStrokePath(s);if(path)svg.append(path);}return svg;
}
