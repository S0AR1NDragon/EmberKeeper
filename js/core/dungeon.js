// Modular dungeon prototype. Geometry is stored in ordinary map coordinates;
// walls, tokens and props remain editable by the normal map tools.
import { newMap, newWall, newToken, newProp } from './store.js';
import { uid } from './util.js';
import { DUNGEON_ART_SHAPES } from './dungeon-art-shapes.js';

// Each footprint is sampled from the actual shaped illustration, rather than
// cutting a square illustration to a separately invented room outline.
function illustrated(id,name,kind,art,size,exits,extra={}) {
  const rows=DUNGEON_ART_SHAPES[`${art}-${size}`];
  const cells=rows.flatMap((row,y)=>[...row].flatMap((c,x)=>c==='#'?[[x,y]]:[]));
  return { id,name,kind,art,artSize:size,cells,exits,...extra };
}
export const DUNGEON_MODULES = [
  illustrated('small','Караульная','Комната','alcove',7,[0,1,2,3]),
  illustrated('hall','Зал собраний','Зал','alcove',9,[0,1,2,3]),
  illustrated('large','Большой зал','Зал','alcove',11,[0,1,2,3]),
  illustrated('corridor','Длинный коридор','Коридор','corridor',7,[1,3]),
  illustrated('short','Короткий коридор','Коридор','corridor',5,[1,3]),
  illustrated('cross','Перекрёсток','Перекрёсток','cross',7,[0,1,2,3]),
  illustrated('corner','Поворот коридора','Коридор','corner',7,[0,1]),
  illustrated('alcove','Архив с нишами','Зал','alcove',11,[0,1,2,3]),
  illustrated('prison','Зал с клетками','Тюрьма','alcove',11,[0,1,2,3]),
  illustrated('crypt','Усыпальница','Склеп','crypt',9,[0,1,2]),
  illustrated('vestibule','Вестибюль','Зал','alcove',9,[0,1,2,3]),
  { id:'boss', name:'Зал босса', kind:'Большой зал', art:'boss', artSize:30,
    cells:Array.from({length:20},(_,y)=>Array.from({length:30},(_,x)=>[x,y+5])).flat()
      .filter(([x,y])=> !((x<2||x>=28)&&(y<7||y>=23))), exits:[0,1,2,3] },
  illustrated('shrine','Храм статуи','Святилище','shrine',11,[0,1,2,3]),
  illustrated('workshop','Мастерская алхимика','Мастерская','workshop',9,[0,1,2,3]),
  illustrated('refuge','Безопасный привал','Безопасная комната','refuge',9,[0,1,2],{safe:true}),
  illustrated('sanctuary','Забытое убежище','Безопасная комната','refuge',7,[0,1,2],{safe:true}),
  illustrated('deadend','Запечатанная кладовая','Тупик','deadend',7,[0],{terminal:true,start:false}),
  illustrated('deadcrypt','Гробница без выхода','Тупик','deadend',9,[0],{terminal:true,start:false}),
];
export const DEFAULT_DUNGEON_CREATURES = [
  { name:'Скелет', image:'assets/img/bestiary/undead.jpg', hp:10, ac:10 },
  { name:'Чудовище', image:'assets/img/bestiary/beast.jpg', hp:10, ac:10 },
  { name:'Бес', image:'assets/img/bestiary/fiend.jpg', hp:10, ac:10 },
];
export function dungeonSettings(settings = {}) {
  const count = (v, fallback) => Number.isFinite(Number(v)) ? Math.max(0, Math.min(30, Math.trunc(Number(v)))) : fallback;
  const min = count(settings.minCreatures, 0), max = Math.max(min,count(settings.maxCreatures,3));
  return { creatures: settings.creatures !== false, chests: settings.chests !== false, minCreatures:min, maxCreatures:max,
    creatureList: Array.isArray(settings.creatureList) ? settings.creatureList.filter(c => c && typeof c.name === 'string' && c.name.trim()).map(c => ({ refId: typeof c.refId === 'string' ? c.refId : '', name:c.name.trim().slice(0,80), image:typeof c.image === 'string' ? c.image.slice(0,2048) : '', hp:Math.max(1,Math.min(10000, Math.trunc(Number(c.hp)) || 10)), ac:Math.max(1,Math.min(50, Math.trunc(Number(c.ac)) || 10)) })) : [] };
}

const DIR = [[0,-1],[1,0],[0,1],[-1,0]];
const key = (x,y) => `${x},${y}`;
const pick = (items, rnd) => items[Math.floor(rnd() * items.length)];
function shape(mod, turns) {
  let cells = mod.cells.map(([x,y]) => [x,y]);
  for (let n=0;n<turns;n++) cells = cells.map(([x,y]) => [-y,x]);
  const minX = Math.min(...cells.map(p=>p[0])), minY = Math.min(...cells.map(p=>p[1]));
  cells = cells.map(([x,y]) => [x-minX,y-minY]);
  const set = new Set(cells.map(([x,y]) => key(x,y)));
  const directions = (mod.exits || [0,1,2,3]).map(dir => (dir + turns) % 4);
  const exits = directions.map(dir => {
    const [dx,dy] = DIR[dir];
    const boundary = cells.filter(([x,y]) => !set.has(key(x+dx,y+dy)));
    const edge = dir===0 ? Math.min(...cells.map(p=>p[1])) : dir===1 ? Math.max(...cells.map(p=>p[0])) : dir===2 ? Math.max(...cells.map(p=>p[1])) : Math.min(...cells.map(p=>p[0]));
    const outer = boundary.filter(([x,y]) => (dir%2 ? x : y) === edge).sort((a,b) => dir%2 ? a[1]-b[1] : a[0]-b[0]);
    const [x,y] = outer[Math.floor((outer.length-1)/2)];
    return { x,y,dir };
  });
  let center = mod.artSize != null ? { x:(mod.artSize-1)/2, y:(mod.artSize-1)/2 } : null;
  for (let n=0;center && n<turns;n++) center = { x:-center.y, y:center.x };
  const art = center ? { name:mod.art, size:mod.artSize, cx:center.x-minX+.5, cy:center.y-minY+.5, rotation:turns } : null;
  return { cells, exits, art };
}
function segment(x,y,dir) {
  return [ {x1:x,y1:y,x2:x+1,y2:y}, {x1:x+1,y1:y,x2:x+1,y2:y+1}, {x1:x,y1:y+1,x2:x+1,y2:y+1}, {x1:x,y1:y,x2:x,y2:y+1} ][dir];
}
function addRoom(map, mod, shapeData, ox, oy, usedEntry, populate, rnd) {
  const cells = shapeData.cells.map(([x,y]) => [x+ox,y+oy]);
  const local = new Set(shapeData.cells.map(([x,y])=>key(x,y)));
  const exits = shapeData.exits.map(e => ({ id: uid('exit_'), x:e.x+ox, y:e.y+oy, dir:e.dir }));
  for (const [x,y] of shapeData.cells) for (let dir=0;dir<4;dir++) {
    const [dx,dy] = DIR[dir];
    if (local.has(key(x+dx,y+dy)) || shapeData.exits.some(e => e.x===x && e.y===y && e.dir===dir)) continue;
    map.walls.push(newWall(segment(x+ox,y+oy,dir)));
  }
  const roomId = uid('room_');
  map.dungeon.cells.push(...cells);
  // Prototype rooms start revealed; the normal fog tools can conceal them.
  for (const [x,y] of cells) map.fog[key(x,y)] = true;
  const art = shapeData.art ? { ...shapeData.art, cx:shapeData.art.cx+ox, cy:shapeData.art.cy+oy } : null;
  const room={ id:roomId, module:mod.id, name:mod.name, safe:!!mod.safe, cells, art, variant:Math.min(4,Math.floor(rnd()*5)) };
  map.dungeon.rooms.push(room);
  map.dungeon.exits.push(...exits.filter((_,i)=>i!==usedEntry).map(e => ({ ...e, roomId })));
  if (populate) {
    const settings=dungeonSettings(map.dungeon.settings), options=typeof populate === 'object' ? populate : {};
    const spawnCreatures = (options.creatures ?? settings.creatures) && !mod.safe;
    const spawnChests = options.chests ?? settings.chests;
    const decor = dungeonDecor(room);
    const reserved = decor.filter(d=>d.solid);
    const free = cells.filter(([x,y]) => !exits.some(e => Math.abs(e.x-x)+Math.abs(e.y-y)<2)
      && !reserved.some(d=>x>=d.x && y>=d.y && x<d.x+d.size && y<d.y+d.size));
    const pool = [...free];
    const boundary = ([x,y]) => DIR.some(([dx,dy]) => !local.has(key(x-ox+dx,y-oy+dy)) && !exits.some(e=>e.x===x && e.y===y && e.dir===DIR.findIndex(([a,b])=>a===dx && b===dy)));
    const take = list => { const v=pick(list,rnd); pool.splice(pool.indexOf(v),1); return v; };
    const chests = spawnChests ? Math.floor(rnd()*3) : 0;
    // Chests occupy free wall cells, never the middle or a doorway.
    for (let i=0;i<chests;i++) { const edges=pool.filter(boundary); if (!edges.length) break; const [x,y]=take(edges); map.props.push(newProp({ x,y,icon:'chest',name:'Сундук',alwaysVisible:true })); }
    const monsters = spawnCreatures && settings.creatureList.some(c=>c.refId) ? settings.minCreatures + Math.floor(rnd()*(settings.maxCreatures-settings.minCreatures+1)) : 0;
    for (let i=0;i<monsters && pool.length;i++) { const [x,y]=take(pool); const creature=pick(settings.creatureList.filter(c=>c.refId),rnd); map.tokens.push(newToken({ x,y,...creature,maxHp:creature.hp, type:'mob',role:'enemy' })); }
  }
}
export function createDungeonMap(id = 'small') {
  const mod = DUNGEON_MODULES.find(m=>m.id===id) || DUNGEON_MODULES[0];
  const map = newMap('Подземелье', { cols: 64, rows: 64 });
  map.dungeon = { version:2, cells:[], rooms:[], exits:[], settings:dungeonSettings() };
  // The entrance is visible by default; the GM can switch to vision at any time.
  map.fogOn = true; map.visionMode = false;
  const s = shape(mod,0), maxX=Math.max(...s.cells.map(c=>c[0])), maxY=Math.max(...s.cells.map(c=>c[1]));
  const ox = Math.floor((map.cols-maxX-1)/2), oy = Math.floor((map.rows-maxY-1)/2);
  addRoom(map,mod,s,ox,oy,-1,false,Math.random);
  for (const [x,y] of map.dungeon.cells) map.fog[key(x,y)] = true;
  return map;
}
// Resample a rotated room silhouette to the exact selection dimensions. The
// endpoints map to endpoints so the footprint can touch all four boundaries.
function fitRoomShape(mod,turns,width,height) {
  const original=shape(mod,turns), source=new Set(original.cells.map(([x,y])=>key(x,y)));
  const sw=Math.max(...original.cells.map(c=>c[0]))+1, sh=Math.max(...original.cells.map(c=>c[1]))+1;
  if (mod.id==='boss' && (width<sw || height<sh)) return null;
  const cells=[];
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const sx=Math.round(x*(sw-1)/(width-1)), sy=Math.round(y*(sh-1)/(height-1));
    if(source.has(key(sx,sy))) cells.push([x,y]);
  }
  const set=new Set(cells.map(([x,y])=>key(x,y)));
  if (!cells.length || !cells.some(c=>c[0]===0) || !cells.some(c=>c[0]===width-1) || !cells.some(c=>c[1]===0) || !cells.some(c=>c[1]===height-1)) return null;
  const queue=[cells[0]], seen=new Set([key(...cells[0])]);
  for(let i=0;i<queue.length;i++) for(const [dx,dy] of DIR) {
    const [x,y]=queue[i], nx=x+dx, ny=y+dy, k=key(nx,ny);
    if (set.has(k)&&!seen.has(k)) {seen.add(k);queue.push([nx,ny]);}
  }
  if (seen.size!==cells.length) return null;
  const fitted=shape({cells,exits:original.exits.map(e=>e.dir)},0);
  fitted.art={name:mod.art,size:Math.max(width,height),cx:width/2,cy:height/2,rotation:turns};
  return fitted;
}

// The independent room spans the selection without changing existing rooms.
export function addDungeonRoomInArea(map, a, b, {random=Math.random,populate=true}={}) {
  if (!map?.dungeon || !a || !b || ![a.x,a.y,b.x,b.y].every(Number.isFinite)) return {ok:false,reason:'Выберите область подземелья.'};
  const left=Math.round(Math.min(a.x,b.x)), top=Math.round(Math.min(a.y,b.y));
  const right=Math.round(Math.max(a.x,b.x)), bottom=Math.round(Math.max(a.y,b.y));
  const width=right-left, height=bottom-top;
  if (width<4 || height<4) return {ok:false,reason:'Для комнаты нужна область не менее 4 × 4 клеток.'};
  if (left<1 || top<1 || right>=map.cols || bottom>=map.rows) return {ok:false,reason:'Выделенная область должна находиться внутри карты.'};
  const occupied=new Set((map.dungeon.cells||[]).map(([x,y])=>key(x,y)));
  for (const object of [...(map.tokens||[]),...(map.props||[])]) {
    const n=Math.max(1,Math.ceil(object.cells||1));
    for(let y=Math.floor(object.y);y<Math.floor(object.y)+n;y++) for(let x=Math.floor(object.x);x<Math.floor(object.x)+n;x++) occupied.add(key(x,y));
  }
  // Do not cut or overwrite independently drawn walls in the selection.
  const hitWall=(map.walls||[]).some(w=>Math.max(w.x1,w.x2)>=left && Math.min(w.x1,w.x2)<=right && Math.max(w.y1,w.y2)>=top && Math.min(w.y1,w.y2)<=bottom);
  if (hitWall) return {ok:false,reason:'В выделенной области уже есть стены. Выберите свободное место.'};
  const possibilities=[];
  for (const mod of DUNGEON_MODULES.filter(m=>!['corridor','short','corner','cross'].includes(m.id))) for(let turns=0;turns<4;turns++) {
    const s=fitRoomShape(mod,turns,width,height); if(!s) continue;
    if(s.cells.some(([x,y])=>{const X=x+left,Y=y+top; return occupied.has(key(X,Y)) || DIR.some(([dx,dy])=>occupied.has(key(X+dx,Y+dy)));})) continue;
    if(s.exits.some(e=>{const [dx,dy]=DIR[e.dir], x=e.x+left+dx, y=e.y+top+dy; return x<1||y<1||x>=map.cols-1||y>=map.rows-1;})) continue;
    possibilities.push({mod,s});
  }
  if (!possibilities.length) return {ok:false,reason:'Не удалось вписать комнату в область, не затронув существующую карту.'};
  const chosen=pick(possibilities,random);
  addRoom(map,chosen.mod,chosen.s,left,top,-1,populate,random);
  return {ok:true,module:chosen.mod.id,roomId:map.dungeon.rooms.at(-1).id};
}

// Pick the open side of an exterior wall. The mount is placed just inside it.
export function dungeonSconceNormal(w, cells) {
  if (!w || w.kind!=='wall') return null;
  const x=(w.x1+w.x2)/2, y=(w.y1+w.y2)/2, has=(a,b)=>cells.has(key(a,b));
  if (Math.abs(w.y2-w.y1)<1e-6 && Number.isInteger(y)) {
    const above=has(Math.floor(x),y-1), below=has(Math.floor(x),y);
    return above===below ? null : below ? [0,1] : [0,-1];
  }
  if (Math.abs(w.x2-w.x1)<1e-6 && Number.isInteger(x)) {
    const left=has(x-1,Math.floor(y)), right=has(x,Math.floor(y));
    return left===right ? null : right ? [1,0] : [-1,0];
  }
  return null;
}

function candidatesFor(map, exit, mods) {
  const d=map.dungeon, occupied = new Set(d.cells.map(([x,y])=>key(x,y))), candidates=[];
  for (const mod of mods) for (let rotation=0;rotation<4;rotation++) {
    const s=shape(mod,rotation), entryIndex=s.exits.findIndex(e=>e.dir===(exit.dir+2)%4), entry=s.exits[entryIndex];
    if (!entry) continue;
    const [dx,dy]=DIR[exit.dir], ox=exit.x+dx-entry.x, oy=exit.y+dy-entry.y;
    const cells=s.cells.map(([x,y])=>[x+ox,y+oy]);
    if (cells.some(([x,y])=>x<1||y<1||x>=map.cols-1||y>=map.rows-1||occupied.has(key(x,y)))) continue;
    if (cells.some(([x,y])=>DIR.some(([ax,ay], dir) => {
      const nx=x+ax, ny=y+ay;
      if (!occupied.has(key(nx,ny))) return false;
      if (x===exit.x+dx && y===exit.y+dy && nx===exit.x && ny===exit.y) return false;
      const newOpening=s.exits.some(e=>e.x+ox===x && e.y+oy===y && e.dir===dir);
      const oldOpening=d.exits.some(e=>e.x===nx && e.y===ny && e.dir===(dir+2)%4);
      return newOpening || oldOpening;
    }))) continue;
    if (mod.terminal) {
      const simulated={ ...map, dungeon:{ ...d, cells:[...d.cells,...cells], exits:d.exits.filter(e=>e.id!==exit.id) } };
      const continuing=DUNGEON_MODULES.filter(m=>!m.terminal);
      if (!simulated.dungeon.exits.some(e => candidatesFor(simulated,e,continuing).length)) continue;
    }
    candidates.push({mod,s,ox,oy,entryIndex});
  }
  return candidates;
}

// Close an unusable exit, preferring a short, fully walled dead-end. If even
// one cell is unavailable, seal the existing doorway without touching the
// adjacent room or moving existing objects.
export function capDungeonExit(map, exitId) {
  const d = map.dungeon, exit = d?.exits.find(e => e.id === exitId);
  if (!exit) return { ok:false, reason:'Проход больше недоступен' };
  const [dx,dy] = DIR[exit.dir], occupied = new Set(d.cells.map(([x,y]) => key(x,y)));
  const cells = [];
  for (let n=1; n<=2; n++) {
    const x=exit.x+dx*n, y=exit.y+dy*n;
    if (x<1 || y<1 || x>=map.cols-1 || y>=map.rows-1 || occupied.has(key(x,y))) break;
    if (DIR.some(([ax,ay],dir) => d.exits.some(e => e.id!==exitId && e.x===x+ax && e.y===y+ay && e.dir===(dir+2)%4))) break;
    cells.push([x,y]);
  }
  d.exits = d.exits.filter(e => e.id !== exitId);
  d.collapses ||= [];
  if (cells.length) {
    const minX=Math.min(...cells.map(c=>c[0])), minY=Math.min(...cells.map(c=>c[1]));
    const s={ cells:cells.map(([x,y])=>[x-minX,y-minY]), exits:[{ x:cells[0][0]-minX, y:cells[0][1]-minY, dir:(exit.dir+2)%4 }] };
    addRoom(map,{id:'collapse',name:'Обваленный проход'},s,minX,minY,0,false,Math.random);
    const [x,y]=cells[cells.length-1]; d.collapses.push({x,y,dir:exit.dir});
  } else {
    map.walls.push(newWall(segment(exit.x,exit.y,exit.dir)));
    d.collapses.push({ x:exit.x, y:exit.y, dir:exit.dir });
  }
  return {ok:true, module:'collapse', capped:true, length:cells.length};
}
export function attachDungeonModule(map, exitId, moduleId = null, { populate = true, random = Math.random } = {}) {
  const exit=map.dungeon?.exits.find(e=>e.id===exitId);
  if (!exit) return { ok:false, reason:'Проход больше недоступен' };
  const mods=moduleId ? DUNGEON_MODULES.filter(m=>m.id===moduleId) : DUNGEON_MODULES;
  if (!mods.length) return {ok:false,reason:'Неизвестный модуль'};
  const candidates=candidatesFor(map,exit,mods);
  if (!candidates.length) {
    // A chosen large room or a forbidden terminal must not destroy a usable passage.
    if (moduleId && candidatesFor(map,exit,DUNGEON_MODULES.filter(m=>!m.terminal)).length) return {ok:false,reason:'Этот модуль не помещается. Выберите другой или закройте проход обвалом.'};
    return capDungeonExit(map,exitId);
  }
  const c=pick(candidates,random);
  map.dungeon.exits=map.dungeon.exits.filter(e=>e.id!==exitId);
  addRoom(map,c.mod,c.s,c.ox,c.oy,c.entryIndex,populate,random);
  return {ok:true,module:c.mod.id};
}
// Turn one existing outer wall cell into an editable expansion opening.
export function addDungeonExit(map,x,y,dir) {
  const d=map?.dungeon;
  if (!d || !Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(dir) || dir<0 || dir>3) return {ok:false,reason:'Выберите стену комнаты.'};
  const room=(d.rooms||[]).find(r=>r.cells?.some(c=>c[0]===x && c[1]===y));
  if (!room) return {ok:false,reason:'Здесь нет комнаты подземелья.'};
  if (['corridor','short','corner','cross'].includes(room.module)) return {ok:false,reason:'В коридоре и перекрёстке дополнительные ответвления не предусмотрены.'};
  const [dx,dy]=DIR[dir];
  if (d.cells.some(c=>c[0]===x+dx && c[1]===y+dy)) return {ok:false,reason:'Снаружи уже находится другая комната.'};
  if ((d.exits||[]).some(e=>e.x===x && e.y===y && e.dir===dir)) return {ok:false,reason:'Здесь уже есть проход.'};
  if (dungeonDecor(room).some(a=>a.solid && x>=a.x && y>=a.y && x<a.x+a.size && y<a.y+a.size) || [...(map.tokens||[]),...(map.props||[])].some(p=>x>=p.x && y>=p.y && x<p.x+(p.cells||1) && y<p.y+(p.cells||1))) return {ok:false,reason:'Уберите предмет или существо с клетки прохода.'};
  const edge=segment(x,y,dir), horizontal=dir%2===0;
  const matching=(map.walls||[]).filter(w=>w.kind==='wall' && (horizontal
    ? w.y1===edge.y1 && w.y2===edge.y1 && Math.min(w.x1,w.x2)<=edge.x1 && Math.max(w.x1,w.x2)>=edge.x2
    : w.x1===edge.x1 && w.x2===edge.x1 && Math.min(w.y1,w.y2)<=edge.y1 && Math.max(w.y1,w.y2)>=edge.y2));
  if (matching.length!==1) return {ok:false,reason:'Выберите однозначный участок внешней стены.'};
  const exit={id:uid('exit_'),x,y,dir,roomId:room.id};
  if (!candidatesFor(map,exit,DUNGEON_MODULES.filter(m=>!m.terminal)).length) return {ok:false,reason:'Здесь нет места для присоединения комнаты или коридора.'};
  const wall=matching[0], {id:ignoredId,...style}=wall;
  const parts=[];
  if (horizontal) {
    const min=Math.min(wall.x1,wall.x2), max=Math.max(wall.x1,wall.x2);
    if (min<edge.x1) parts.push(newWall({...style,x1:min,y1:edge.y1,x2:edge.x1,y2:edge.y1}));
    if (edge.x2<max) parts.push(newWall({...style,x1:edge.x2,y1:edge.y1,x2:max,y2:edge.y1}));
  } else {
    const min=Math.min(wall.y1,wall.y2), max=Math.max(wall.y1,wall.y2);
    if (min<edge.y1) parts.push(newWall({...style,x1:edge.x1,y1:min,x2:edge.x1,y2:edge.y1}));
    if (edge.y2<max) parts.push(newWall({...style,x1:edge.x1,y1:edge.y2,x2:edge.x1,y2:max}));
  }
  map.walls.splice(map.walls.indexOf(wall),1,...parts);
  d.exits.push(exit);
  return {ok:true,exit};
}

// Deterministic, strictly top-down decorations on the same globally aligned
// floor. Solid scenery remains inside the room and clear of its openings.
export function dungeonDecor(room) {
  const cells=room?.cells || [];
  if (!cells.length || room.module === 'collapse') return [];
  const set=new Set(cells.map(([x,y])=>key(x,y))), b=dungeonBounds({cells});
  const contains=(x,y)=>set.has(key(x,y));
  const square=(x,y,n,margin=0)=>{ for(let yy=y-margin;yy<y+n+margin;yy++) for(let xx=x-margin;xx<x+n+margin;xx++) if (!contains(xx,yy)) return false; return true; };
  const things=[];
  const variant=Number.isInteger(room.variant) ? ((room.variant%5)+5)%5 : 0;
  const centerX=(b.x+b.right)/2, centerY=(b.y+b.bottom)/2;
  if (['shrine','boss','crypt','large'].includes(room.module)) {
    let best=null;
    for (let n=Math.min(5,b.right-b.x,b.bottom-b.y);n>=2&&!best;n--) {
      const options=[];
      for(let y=b.y;y+n<=b.bottom;y++) for(let x=b.x;x+n<=b.right;x++) if(square(x,y,n)) options.push({x,y,n});
      options.sort((a,c)=>Math.hypot(a.x+a.n/2-centerX,a.y+a.n/2-centerY)-Math.hypot(c.x+c.n/2-centerX,c.y+c.n/2-centerY));
      best=options[0];
    }
    if(best) things.push({ name:'rune', x:best.x, y:best.y, size:best.n, solid:false });
  }
  // Reserve the possible central opening on each outer edge, including the
  // entrance already consumed by the connection. This also works on the
  // player snapshot, where private exit records are deliberately omitted.
  const openings=DIR.map(([dx,dy],dir)=>{
    const edge=dir===0?b.y:dir===1?b.right-1:dir===2?b.bottom-1:b.x;
    const boundary=cells.filter(([x,y])=>(dir%2?x:y)===edge && !contains(x+dx,y+dy))
      .sort((a,c)=>dir%2?a[1]-c[1]:a[0]-c[0]);
    return boundary[Math.floor((boundary.length-1)/2)];
  }).filter(Boolean);
  // Cobwebs cling to real concave floor corners, never float in the room.
  // They are a floor overlay, drawn below furniture and do not reserve cells.
  if (!['refuge','sanctuary','short'].includes(room.module)) {
    const corners=[];
    for(let y=b.y;y+2<=b.bottom;y++) for(let x=b.x;x+2<=b.right;x++) {
      if (!square(x,y,2)) continue;
      if (openings.some(([ex,ey])=>ex>=x-1&&ex<=x+2&&ey>=y-1&&ey<=y+2)) continue;
      const pairs=[ [!contains(x,y-1),!contains(x-1,y)], [!contains(x+1,y-1),!contains(x+2,y)], [!contains(x+1,y+2),!contains(x+2,y+1)], [!contains(x,y+2),!contains(x-1,y+1)] ];
      const corner=pairs.findIndex(([u,v])=>u&&v);
      if (corner>=0) corners.push({x,y,angle:corner*90});
    }
    corners.sort((a,c)=>a.y-c.y || a.x-c.x);
    if(corners.length) {
      const first=corners[variant%corners.length];
      things.push({name:'web',x:first.x,y:first.y,size:2,solid:false,angle:first.angle});
    }
  }
  // Place furniture against straight boundary stretches, avoiding openings.

  const themes={ shrine:['statue','altar','fountain','statue','column-whole','column-broken'], boss:['statue','altar','fountain','statue','column-whole','column-whole','column-broken','column-broken','ruins','cage'], workshop:['workbench','library','crates','sacks','fountain'], crypt:['sarcophagus','coffin-open','statue','coffin-upright','sarcophagus'], deadcrypt:['sarcophagus','coffin-open','coffin-upright','statue'], refuge:['camp','bedroll','sacks','fountain'], sanctuary:['camp','bedroll','fountain','library'], alcove:['library','library','workbench','statue'], hall:['workbench','library','statue','fountain'], large:['statue','fountain','ruins','statue'], vestibule:['statue','fountain','column-whole','column-broken','ruins'], prison:['cage','cage','cage','column-broken'], small:['crates','sacks','bedroll'], deadend:['crates','sacks','ruins'], cross:[], corner:[], corridor:[], short:[] };
  const types=themes[room.module] || [];
  const used=new Set();
  for(const name of types) {
    const candidates=[];
    for(let y=b.y;y+2<=b.bottom;y++) for(let x=b.x;x+2<=b.right;x++) {
      if (!square(x,y,2)) continue;
      if (openings.some(([ex,ey]) => { for (let yy=y;yy<y+2;yy++) for(let xx=x;xx<x+2;xx++) if (Math.abs(ex-xx)+Math.abs(ey-yy)<2) return true; return false; })) continue;
      if ([key(x,y),key(x+1,y),key(x,y+1),key(x+1,y+1)].some(k=>used.has(k))) continue;
      const walls=[
        !contains(x,y-1)&&!contains(x+1,y-1),
        !contains(x+2,y)&&!contains(x+2,y+1),
        !contains(x,y+2)&&!contains(x+1,y+2),
        !contains(x-1,y)&&!contains(x-1,y+1),
      ];
      const wallSide=walls.findIndex(Boolean);
      if (wallSide<0 && (name==='library' || name==='fountain')) continue;
      const side=wallSide<0 ? 0 : wallSide;
      const separation=things.filter(t=>t.solid).reduce((n,t)=>Math.min(n,Math.hypot(x-t.x,y-t.y)),Infinity);
      candidates.push({x,y,side,separation,wall:wallSide>=0,score:Math.hypot(x+1-centerX,y+1-centerY)});
    }
    // Five stable spatial layouts per room type, persisted in the room.
    const order=(p)=>[p.y*97+p.x, p.x*97-p.y, -p.y*97-p.x, -p.x*97+p.y, (p.x*31+p.y*17)%101][variant];
    if (name.startsWith('column-') && room.module==='boss') {
      // A hall this large needs structural pillars inside, not only ornaments
      // against its perimeter. Arrange them around the central fighting space.
      const n=things.filter(t=>t.name.startsWith('column-')).length;
      const targets=[[-.23,-.23],[.23,-.23],[-.23,.23],[.23,.23]];
      const [tx,ty]=targets[(n+variant)%targets.length];
      const px=centerX+tx*(b.right-b.x), py=centerY+ty*(b.bottom-b.y);
      candidates.sort((a,c)=>Math.hypot(a.x+1-px,a.y+1-py)-Math.hypot(c.x+1-px,c.y+1-py));
    } else candidates.sort((a,c)=>Number(c.wall)-Number(a.wall) || (order(a)-order(c))*.004 || c.separation-a.separation || c.score-a.score);
    if(!candidates.length) continue;
    const {x,y,side}=candidates[0];
    for(let yy=y;yy<y+2;yy++) for(let xx=x;xx<x+2;xx++) used.add(key(xx,yy));
    things.push({name,x,y,size:2,solid:true,side});
  }
  // Smaller floor details make rooms feel inhabited without filling every
  // walking lane. They use unoccupied cells and avoid all possible doorways.
  const details={shrine:['web','ruins','pillar-square'],boss:['skeleton','ruins','web','pillar-square','pillar-broken-small'],workshop:['web','skeleton'],crypt:['skeleton','web','web'],deadcrypt:['skeleton','web','web'],refuge:['bedroll'],sanctuary:['bedroll'],alcove:['web','skeleton'],hall:['skeleton','web'],large:['skeleton','ruins','web','pillar-square','pillar-broken-small'],vestibule:['web','ruins','pillar-square'],small:['web','skeleton'],deadend:['skeleton','web'],prison:['skeleton','web','web','torch-floor'],corridor:['web'],short:['web'],corner:['web'],cross:['web']};
  for (const name of (details[room.module] || []).filter(name=>name!=='web')) {
    // A human skeleton is about two grid cells long, not a tiny icon.
    const size=(name==='skeleton' || name==='web') ? 2 : 1;
    const options=[];
    for (let y=b.y;y+size<=b.bottom;y++) for (let x=b.x;x+size<=b.right;x++) {
      if (!square(x,y,size)) continue;
      let clear=true;
      for(let yy=y;yy<y+size;yy++) for(let xx=x;xx<x+size;xx++) {
        if (used.has(key(xx,yy)) || openings.some(([ex,ey])=>Math.abs(ex-xx)+Math.abs(ey-yy)<2)) clear=false;
      }
      if (!clear) continue;
      const edge=DIR.filter(([dx,dy])=>!contains(x+dx,y+dy)).length;
      let webAngle=0;
      if (name==='web') {
        const top=!contains(x,y-1)&&!contains(x+1,y-1), right=!contains(x+2,y)&&!contains(x+2,y+1);
        const bottom=!contains(x,y+2)&&!contains(x+1,y+2), left=!contains(x-1,y)&&!contains(x-1,y+1);
        if (top&&left) webAngle=0;
        else if (top&&right) webAngle=90;
        else if (bottom&&right) webAngle=180;
        else if (bottom&&left) webAngle=270;
        else continue;
      }
      const distance=things.filter(t=>t.solid).reduce((d,t)=>Math.min(d,Math.hypot(x+size/2-(t.x+t.size/2),y+size/2-(t.y+t.size/2))),100);
      options.push({x,y,edge,distance,webAngle});
    }
    options.sort((a,c)=>c.edge-a.edge || c.distance-a.distance || a.y-c.y || a.x-c.x);
    if (!options.length) continue;
    const {x,y,webAngle}=options[0];
    for(let yy=y;yy<y+size;yy++) for(let xx=x;xx<x+size;xx++) used.add(key(xx,yy));
    things.push({name,x,y,size,solid:name!=='web',side:0, angle:name==='web' ? webAngle : name==='skeleton' || name==='torch-floor' ? ((variant%2) ? 45 : 0) : 0});
  }
  const stains={shrine:['cracks','moss'],boss:['blood','cracks','puddle'],workshop:['puddle','cracks'],crypt:['blood','cracks','moss'],deadcrypt:['blood','cracks'],refuge:['puddle','moss'],sanctuary:['moss','cracks'],alcove:['cracks','moss'],hall:['blood','cracks'],large:['cracks','puddle','blood'],vestibule:['puddle','cracks'],small:['blood','cracks'],deadend:['blood','moss'],prison:['blood','cracks','puddle'],corridor:['cracks'],short:['puddle'],corner:['cracks'],cross:['puddle','cracks']};
  for (const name of stains[room.module] || []) {
    const options=[];
    for(let y=b.y;y+2<=b.bottom;y++) for(let x=b.x;x+2<=b.right;x++) {
      if (!square(x,y,2)) continue;
      if ([key(x,y),key(x+1,y),key(x,y+1),key(x+1,y+1)].some(k=>used.has(k))) continue;
      const distance=things.filter(t=>t.name!=='rune').reduce((d,t)=>Math.min(d,Math.hypot(x+1-(t.x+t.size/2),y+1-(t.y+t.size/2))),100);
      options.push({x,y,distance});
    }
    options.sort((a,c)=>c.distance-a.distance || a.y-c.y || a.x-c.x);
    if (!options.length) continue;
    const {x,y}=options[0];
    for(let yy=y;yy<y+2;yy++) for(let xx=x;xx<x+2;xx++) used.add(key(xx,yy));
    things.push({name,x,y,size:2,solid:false});
  }
  const accentCells=cells.filter(([x,y])=>!used.has(key(x,y)) && !openings.some(([ex,ey])=>ex===x&&ey===y));
  if (accentCells.length) {
    accentCells.sort((a,c)=>Math.hypot(a[0]+.5-centerX,a[1]+.5-centerY)-Math.hypot(c[0]+.5-centerX,c[1]+.5-centerY));
    const [x,y]=accentCells[0];
    things.push({name:'cracks',x,y,size:1,solid:false,angle:variant*45});
  }
  // The artwork faces south at angle zero. Aim each statue toward a nearby
  // partner or the room interior instead of leaving every figure facing down.
  const statues=things.filter(t=>t.name==='statue');
  const centreCell=[...cells].sort((a,c)=>Math.hypot(a[0]+.5-centerX,a[1]+.5-centerY)-Math.hypot(c[0]+.5-centerX,c[1]+.5-centerY) || a[1]-c[1] || a[0]-c[0])[0];
  const pos=t=>[t.x+t.size/2,t.y+t.size/2];
  const nearest=t=>statues.filter(s=>s!==t).map(s=>({s,d:Math.hypot(pos(s)[0]-pos(t)[0],pos(s)[1]-pos(t)[1])})).sort((a,c)=>a.d-c.d)[0];
  for (const statue of statues) {
    const [x,y]=pos(statue), partner=nearest(statue);
    const target=partner && partner.d<=5 && nearest(partner.s)?.s===statue ? pos(partner.s) : [centreCell[0]+.5,centreCell[1]+.5];
    let dx=target[0]-x, dy=target[1]-y;
    if (Math.hypot(dx,dy)<.01) { const inward=[[0,1],[-1,0],[0,-1],[1,0]][statue.side] || [0,1]; [dx,dy]=inward; }
    const targetAngle=Math.atan2(dy,dx);
    const choices=Array.from({length:8},(_,i)=>{
      const angle=i*Math.PI/4, vx=Math.cos(angle), vy=Math.sin(angle), probe=statue.size*.75;
      const inside=contains(Math.floor(x+vx*probe),Math.floor(y+vy*probe));
      const error=Math.abs(Math.atan2(Math.sin(angle-targetAngle),Math.cos(angle-targetAngle)));
      return {angle,inside,error};
    });
    choices.sort((a,c)=>Number(c.inside)-Number(a.inside) || a.error-c.error);
    statue.angle=((Math.round(choices[0].angle*180/Math.PI-90)+360)%360);
  }
  return things;
}
export function dungeonBounds(dungeon) {
  const cells=dungeon?.cells || [];
  if (!cells.length) return null;
  return { x:Math.min(...cells.map(c=>c[0])), y:Math.min(...cells.map(c=>c[1])), right:Math.max(...cells.map(c=>c[0]))+1, bottom:Math.max(...cells.map(c=>c[1]))+1 };
}

// Stable for old saves too; the room variant is already sent to players.
export function dungeonFloor(room) {
  const floors=['flagstone-floor','floor-ash','floor-umber','floor-crypt'];
  const module=typeof room?.module==='string' ? room.module : '';
  let hash=0; for (const c of module) hash=(hash*31+c.charCodeAt(0))>>>0;
  const variant=Number.isInteger(room?.variant) ? room.variant : 0;
  return floors[((hash+variant)%floors.length+floors.length)%floors.length];
}

// Reconstruct actual openings from the current editable walls, not the private
// generator exits: consumed entrances and legacy/player snapshots work too.
export function dungeonPaths(room, walls=[]) {
  const cells=room?.cells || [];
  if (!cells.length) return [];
  const set=new Set(cells.map(([x,y])=>key(x,y)));
  const blocked=new Set();
  for (const w of walls) {
    if (w.kind !== 'wall') continue;
    if (w.y1===w.y2 && Number.isInteger(w.y1)) {
      for(let x=Math.ceil(Math.min(w.x1,w.x2));x<Math.floor(Math.max(w.x1,w.x2));x++) blocked.add(`h,${x},${w.y1}`);
    } else if (w.x1===w.x2 && Number.isInteger(w.x1)) {
      for(let y=Math.ceil(Math.min(w.y1,w.y2));y<Math.floor(Math.max(w.y1,w.y2));y++) blocked.add(`v,${w.x1},${y}`);
    }
  }
  const edge=(x,y,dir)=>[ `h,${x},${y}`, `v,${x+1},${y}`, `h,${x},${y+1}`, `v,${x},${y}` ][dir];
  const openings=[];
  for(const [x,y] of cells) for(let d=0;d<4;d++) {
    const [dx,dy]=DIR[d];
    if (!set.has(key(x+dx,y+dy)) && !blocked.has(edge(x,y,d))) openings.push({x,y,dir:d});
  }
  if (!openings.length) return [];
  const bounds=dungeonBounds({cells}), cx=(bounds.x+bounds.right)/2, cy=(bounds.y+bounds.bottom)/2;
  const [hx,hy]=[...cells].sort((a,b)=>Math.hypot(a[0]+.5-cx,a[1]+.5-cy)-Math.hypot(b[0]+.5-cx,b[1]+.5-cy) || a[1]-b[1] || a[0]-b[0])[0];
  // BFS respects edited walls inside a room and keeps every route in its cells.
  const queue=[[hx,hy]], previous=new Map([[key(hx,hy),null]]);
  for(let i=0;i<queue.length;i++) {
    const [x,y]=queue[i];
    for(let d=0;d<4;d++) { const [dx,dy]=DIR[d], nx=x+dx, ny=y+dy, k=key(nx,ny);
      if(set.has(k) && !blocked.has(edge(x,y,d)) && !previous.has(k)) {previous.set(k,[x,y]);queue.push([nx,ny]);}
    }
  }
  return openings.flatMap(o=>{
    if(!previous.has(key(o.x,o.y))) return [];
    const [dx,dy]=DIR[o.dir], path=[[o.x+.5+dx*.5,o.y+.5+dy*.5],[o.x+.5,o.y+.5]];
    let p=[o.x,o.y];
    while(previous.get(key(...p))) { p=previous.get(key(...p)); path.push([p[0]+.5,p[1]+.5]); }
    return [path];
  });
}
