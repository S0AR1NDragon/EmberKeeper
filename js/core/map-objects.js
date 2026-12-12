import { dungeonDecor } from './dungeon.js';

// Объекты карты: старые записи читаются без миграции и без потери данных.
const INTERACTIVE = new Set(['chest', 'barrel', 'door', 'stairs', 'portal', 'trap', 'potion', 'weapon', 'quest', 'note']);
const VISION_BLOCKERS = new Set(['door', 'column_whole', 'pillar_square', 'pillar_round']);
export function objectKind(p) {
  return p?.objectKind === 'interactive' || p?.objectKind === 'decoration' ? p.objectKind : INTERACTIVE.has(p?.icon) ? 'interactive' : 'decoration';
}
export function objectBlocksVision(p) {
  return p?.blocksVision == null ? VISION_BLOCKERS.has(p?.icon) && !(p?.icon === 'door' && p?.open) : !!p.blocksVision && !(p?.icon === 'door' && p?.open);
}
// Perimeter follows the object even after moving, resizing or rotation.
export function objectVisionWalls(props = []) {
  const walls = [];
  for (const p of props) {
    if (!objectBlocksVision(p) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const size = Math.max(.01, Number(p.cells) || 1), cx=p.x+size/2, cy=p.y+size/2;
    const angle=(Number(p.rotation)||0)*Math.PI/180, cos=Math.cos(angle), sin=Math.sin(angle);
    const point=(x,y)=>({x:cx+x*cos-y*sin,y:cy+x*sin+y*cos});
    // Doors are thin, columns occupy their footprint.
    const halfWidth=size/2, halfHeight=p.icon==='door'?size*.08:size/2;
    const points=[point(-halfWidth,-halfHeight),point(halfWidth,-halfHeight),point(halfWidth,halfHeight),point(-halfWidth,halfHeight)];
    for(let i=0;i<4;i++){const a=points[i],b=points[(i+1)%4];walls.push({x1:a.x,y1:a.y,x2:b.x,y2:b.y,kind:'wall'});}
  }
  return walls;
}

const decorCache = new WeakMap();
export function dungeonRoomDecor(room) {
  if (!room) return [];
  const signature = JSON.stringify([room.module,room.variant,room.cells]);
  const cached = decorCache.get(room);
  if (cached?.signature === signature) return cached.items;
  const items = dungeonDecor(room);
  decorCache.set(room, {signature,items});
  return items;
}
export function dungeonObjectVisionWalls(dungeon) {
  const columns=[];
  for (const room of dungeon?.rooms || []) for (const [index,item] of dungeonRoomDecor(room).entries()) {
    if ((room.removedDecor || []).includes(index)) continue;
    if (['column-whole','pillar-square'].includes(item.name)) columns.push({x:item.x,y:item.y,cells:item.size,icon:'column_whole',rotation:item.angle||0});
  }
  return objectVisionWalls(columns);
}
