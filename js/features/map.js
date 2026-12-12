import { drawMapStrokes, appendStrokePoint, eraseStrokeAt } from '../core/drawings.js';
// ============================================================
// EmberKeeper · карта: сетка, туман, свет, стены, токены, шаблоны
// ============================================================

import { createGifPlayer } from '../core/gif-player.js';
import { imageAiStatus, imageAiSetupStatus, openImageAiSetup, openImageAiEditor, openImageAiGenerator } from './image-ai-editor.js';
import { el, icon, clamp, uid, debounce, throttle, deepClone, initials, imageToDataURL, isGifSource } from '../core/util.js';
import { portraitDataURL, drawPropIcon, PROPS, PROP_GROUPS, PROP_ART, DUNGEON_PROP_ART, propImageSrc } from '../core/fx.js';
import { App, bus, newToken, newWall, newProp, newTemplate, newLight, newMap } from '../core/store.js';
import { tokenRole, tokenShape, tokenPath, tokenFrame, linkedTokenImage, heroFrameSettings, FRAME_STYLES, AURA_STYLES, AURA_COLORS, drawTokenAura, auraSuggestedColor, specialFrameOptions, drawSpecialFrame, specialFramePortraitRadius, specialFrameVisualScale, remainsStyle, REMAINS_STYLES, remainsRotation, REMAINS_ROTATIONS, remainsFlip, REMAINS_FLIPS } from '../core/token-art.js';
import { DUNGEON_MODULES, createDungeonMap, attachDungeonModule, capDungeonExit, addDungeonExit, addDungeonRoomInArea, dungeonSconceNormal, dungeonBounds, dungeonSettings, dungeonPaths, dungeonFloor } from '../core/dungeon.js';
import { EFFECT_TYPES, AREA_SHAPES, ACTION_CONDITIONS, tokensInActionArea, tokenCenter, traceActionArea, drawActionEffect, drawActionPreview, drawLingeringEffect, ATTACK_WEAPONS, DAMAGE_TYPES, resistanceForType, calculateActionDamage, TELEPORT_STYLES, drawTeleportEffect, sanitizeMapEffect, primeEffectArt, actionEffectDuration, isBeyondCastRange, drawCastRange, TELEPORT_DURATION } from '../core/map-actions.js';
import { drawTokenConditions, drawConditionLabels, tokenConditions, tokenIsProne, tokenIsInvisible, applyTokenConditions } from '../core/token-conditions.js';
import { instantiateComposite } from '../core/composite-npc.js';
import { mapGroups, groupMembers, playerGroup, compositeForToken, applyCompositeDelta, groupTranslation, syncCompositeInitiative } from '../core/token-groups.js';
import { BUILTIN_SPELLS, spellSettings } from '../core/spellbook.js';
import { objectKind, objectBlocksVision, objectVisionWalls, dungeonRoomDecor, dungeonObjectVisionWalls } from '../core/map-objects.js';
import { generateObjectLoot, formatObjectLoot, MAX_LOOT_GOLD } from '../core/object-loot.js';
import { monsterImage } from './library.js';
import { openProjectionWindow, projectionPause, setProjectionPause, openProjectionPauseSettings, liveBus } from './table.js';
import { settings as SettingsStore } from '../core/db.js';
import { btn, toast, openModal, confirmDialog, promptDialog, field, input, select, textarea, copy, contextMenu, hasModal } from '../core/ui.js';

// ============================================================
// чистая геометрия и видимость (используется редактором и игроками)
// ============================================================

export const Pt = {
  add: (a, b) => ({ x: a.x + b.x, y: a.y + b.y }),
  sub: (a, b) => ({ x: a.x - b.x, y: a.y - b.y }),
  mul: (a, k) => ({ x: a.x * k, y: a.y * k }),
  dot: (a, b) => a.x * b.x + a.y * b.y,
  len: (a) => Math.hypot(a.x, a.y),
  norm: (a) => { const l = Math.hypot(a.x, a.y) || 1; return { x: a.x / l, y: a.y / l }; },
};

export function keyOf(x, y) { return String(x) + ',' + String(y); }
export function cellOf(pt) { return { x: Math.floor(pt.x), y: Math.floor(pt.y) }; }

/** стены блокируют взгляд: сплошная стена и закрытая дверь */
export function wallBlocksVision(w) {
  if (w.blocksVision != null) return w.blocksVision;
  if (w.kind === 'window' || w.kind === 'secret') return false;
  if (w.kind === 'door') return !w.open;
  return true;
}
/** стены блокируют движение: сплошная стена, окно; закрытая дверь — тоже */
export function wallBlocksMove(w) {
  if (w.blocksMove != null) return w.blocksMove;
  if (w.kind === 'secret') return true;
  if (w.kind === 'door') return !w.open;
  return true;
}

/** пересечение отрезков (клеточные координаты) */
export function segIntersect(a, b, c, d) {
  const r = Pt.sub(b, a), s = Pt.sub(d, c);
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-9) return null;
  const qp = Pt.sub(c, a);
  const t = (qp.x * s.y - qp.y * s.x) / den;
  const u = (qp.x * r.y - qp.y * r.x) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return both(Pt.add(a, Pt.mul(r, t)));
  function both(p) { return p; }
}

/**
 * Поле видимости: для каждой клетки — true, если её центр виден.
 * startCells — массив {x,y} (координаты клеток, центры в +0.5)
 * radiusCells — радиус в клетках (Infinity — без лимита)
 */
export function computeVisibility({ cols, rows, walls = [], startCells = [], radiusCells = Infinity }) {
  const vis = new Map();
  // индексы блокирующих стен по граням: вертикальные и горизонтальные
  const vWalls = new Map(); // "x|y" -> блокирует (грань между (x-1,y) и (x,y))
  const hWalls = new Map(); // "x|y" -> блокирует (грань между (x,y-1) и (x,y))
  const put = (map, k) => map.set(k, true);
  for (const w of walls) {
    if (!wallBlocksVision(w)) continue;
    const ax = Math.round(w.x1 * 2) / 2, ay = Math.round(w.y1 * 2) / 2;
    const bx = Math.round(w.x2 * 2) / 2, by = Math.round(w.y2 * 2) / 2;
    if (ax === bx) {
      const x = Math.round(ax);
      const y0 = Math.min(ay, by), y1 = Math.max(ay, by);
      for (let y = y0; y < y1; y++) put(vWalls, x + '|' + y);
    } else if (ay === by) {
      const y = Math.round(ay);
      const x0 = Math.min(ax, bx), x1 = Math.max(ax, bx);
      for (let x = x0; x < x1; x++) put(hWalls, x + '|' + y);
    } else {
      // диагональ — приближаем отрезком из соседних граней
      const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 2;
      for (let i = 0; i < steps; i++) {
        const t0 = i / steps, t1 = (i + 1) / steps;
        const x0 = ax + (bx - ax) * t0, y0 = ay + (by - ay) * t0;
        const x1 = ax + (bx - ax) * t1, y1 = ay + (by - ay) * t1;
        if (Math.abs(x1 - x0) > Math.abs(y1 - y0)) put(hWalls, Math.floor(Math.min(x0, x1)) + '|' + Math.round((y0 + y1) / 2));
        else put(vWalls, Math.round((x0 + x1) / 2) + '|' + Math.floor(Math.min(y0, y1)));
      }
    }
  }

  const R = Number.isFinite(radiusCells) ? radiusCells : Math.max(cols, rows) * 2;
  for (const s of startCells) {
    const sx = Math.floor(s.x), sy = Math.floor(s.y);
    if (sx < 0 || sy < 0 || sx >= cols || sy >= rows) continue;
    const cx = sx + 0.5, cy = sy + 0.5;
    const r2 = R * R;
    const minX = Math.max(0, Math.floor(cx - R)), maxX = Math.min(cols - 1, Math.ceil(cx + R));
    const minY = Math.max(0, Math.floor(cy - R)), maxY = Math.min(rows - 1, Math.ceil(cy + R));
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        if (dx * dx + dy * dy > r2) continue;
        if (vis.has(keyOf(x, y))) continue;
        // шаг по Брезенхэму между центрами клеток
        let bx = sx, by = sy, blocked = false;
        const tx = x, ty = y;
        let guard = 0;
        while ((bx !== tx || by !== ty) && guard++ < 400) {
          const stepX = tx > bx ? 1 : tx < bx ? -1 : 0;
          const stepY = ty > by ? 1 : ty < by ? -1 : 0;
          if (stepX && stepY) {
            // не срезаем углы стен: проверяем оба пути
            const diagXBlocked = vWalls.has((bx + stepX) + '|' + by);
            const diagYBlocked = hWalls.has(bx + '|' + (by + stepY));
            if (diagXBlocked && diagYBlocked) { blocked = true; break; }
            if (diagYBlocked) { bx += stepX; if (vWalls.has((bx) + '|' + by)) { blocked = true; break; } continue; }
            if (diagXBlocked) { by += stepY; if (hWalls.has(bx + '|' + (by))) { blocked = true; break; } continue; }
            bx += stepX; by += stepY;
            if (vWalls.has(bx + '|' + (by - stepY)) || hWalls.has((bx - stepX) + '|' + by)) { blocked = true; break; }
          } else if (stepX) {
            if (vWalls.has((bx + stepX) + '|' + by)) { blocked = true; break; }
            bx += stepX;
          } else {
            if (hWalls.has(bx + '|' + (by + stepY))) { blocked = true; break; }
            by += stepY;
          }
        }
        if (!blocked) vis.set(keyOf(x, y), true);
      }
    }
  }
  return vis;
}

// ============================================================
// непрерывное зрение: круг с тенью от стен (не по клеткам)
// ============================================================

/** Отрезок тесноты для теней: стены + туман ручной кисти второго плана не нужен. */
export function visionSegments(walls) {
  const out = [];
  for (const w of walls || []) {
    if (!wallBlocksVision(w)) continue;
    const a={x:w.x1,y:w.y1}, b={x:w.x2,y:w.y2};
    if(w.kind==='grate') {
      // Отдельные прутья и просветы: обзор перекрывается частично.
      const count=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)*4));
      for(let i=0;i<count;i++){const at=t=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});out.push({a:at(i/count),b:at((i+.42)/count)});}
    } else out.push({a,b,oneWay:w.kind==='elevation',side:w.visionSide===-1?-1:1});
  }
  return out;
}

/** Пересечение луча (ox,oy)+(dx,dy)*t с отрезком: возвращает t (0..maxT) или null. */
function rayHitSegment(ox, oy, dx, dy, seg, maxT) {
  const sx = seg.b.x - seg.a.x, sy = seg.b.y - seg.a.y;
  if(seg.oneWay && (sx*(oy-seg.a.y)-sy*(ox-seg.a.x))*seg.side <= 1e-9) return null;
  // решаем  ox + dx*t = ax + sx*u
  const den = dx * sy - dy * sx;
  if (Math.abs(den) < 1e-9) return null;          // луч параллелен стене
  const qx = seg.a.x - ox, qy = seg.a.y - oy;
  const t = (qx * sy - qy * sx) / den;            // вдоль луча
  const u = (qx * dy - qy * dx) / den;            // вдоль стены
  // u=0 или u=1 — луч попал точно в конец стены: это тоже препятствие,
  // иначе круги «протекают» сквозь стыки стен и через короткие стены
  const eps = 1e-9;
  if (t <= eps || t > maxT || u < -eps || u > 1 + eps) return null;
  return t;
}

/**
 * Круг зрения, обрезанный стенами. Возвращает полигон в мировых координатах
 * (клетки), с вершинами через равные углы и дополнительными точками на стыках
 * стен, чтобы край был точным. Годится и для рисования, и для проверки «видно ли».
 */
export function visionPolygon({ ox, oy, radius, walls = [], rays = 240 }) {
  return visionField({ ox, oy, radius, walls, rays }).pts;
}

/**
 * Поле зрения в виде «веера»: для каждого угла известно, докуда видно.
 * Это и полигон для рисования, и точная проверка «видна ли точка» —
 * без ошибок pointInPolygon на полигонах с зубцами от стен.
 */
export function visionField({ ox, oy, radius, walls = [], rays = 240, segments = null }) {
  // Стены, целиком лежащие за пределами квадрата обзора, не могут
  // пересечь ни один луч этого наблюдателя.
  const segs = (segments || visionSegments(walls)).filter(s => Math.max(s.a.x,s.b.x) >= ox-radius && Math.min(s.a.x,s.b.x) <= ox+radius && Math.max(s.a.y,s.b.y) >= oy-radius && Math.min(s.a.y,s.b.y) <= oy+radius);
  const base = Math.max(24, Math.min(720, Math.round(rays)));
  // углы: равномерно + на каждую вершину стены (чтобы тени были с чёткими краями)
  const angles = new Set();
  for (let i = 0; i < base; i++) angles.add((i / base) * Math.PI * 2);
  for (const s of segs) {
    for (const p of [s.a, s.b]) {
      const a = Math.atan2(p.y - oy, p.x - ox);
      angles.add(a - 0.0004); angles.add(a); angles.add(a + 0.0004);
    }
  }
  const sorted = [...angles].sort((x, y) => x - y);
  const dists = [];
  const pts = [];
  for (const a of sorted) {
    const dx = Math.cos(a), dy = Math.sin(a);
    let best = radius;
    for (const seg of segs) {
      const d = rayHitSegment(ox, oy, dx, dy, seg, best);
      if (d != null && d < best) best = d;
    }
    dists.push(best);
    pts.push({ x: ox + dx * best, y: oy + dy * best });
  }
  // Замыкаем внешний контур, не ведя линию через центр: иначе в круге
  // появляется тёмный клин между первым и последним лучом.
  return { pts, ox, oy, radius, angles: sorted, dists };
}

/**
 * Видна ли точка из наблюдателя: пускаем настоящий луч и смотрим,
 * не перекрывает ли его стена. Так проверка не ошибается на стыках.
 */
export function seesPoint(src, px, py) {
  const dx = px - src.x, dy = py - src.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-9) return true;
  if (dist > src.radius + 1e-6) return false;
  const ux = dx / dist, uy = dy / dist;
  for (const seg of src.segs || []) {
    const hit = rayHitSegment(src.x, src.y, ux, uy, seg, dist);
    if (hit != null && hit < dist - 1e-6) return false;
  }
  return true;
}

/** Точка внутри полигона (для проверки «попал ли токен в поле зрения»). */
export function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * Насколько токен виден в поле зрения: доля его собственных точек, попавших
 * в круги. covered = 1 — виден целиком, 0 < covered < 1 — только краешек
 * (на карте у него вместо имени появляется «?»), 0 — не виден вовсе.
 */
export function sightCoverage(t, sight, extraVisible = null) {
  if (!sight?.length && !extraVisible) return { covered: 1, any: true };
  const half = Math.max(0.005, (Number(t.cells) || 1) / 2);
  const cx = t.x + half, cy = t.y + half;
  const r = half * 0.9;
  const probes = [[0, 0]];
  for (let i = 0; i < 8; i++) probes.push([Math.cos((i / 8) * Math.PI * 2) * r, Math.sin((i / 8) * Math.PI * 2) * r]);
  let hit = 0;
  for (const [dx, dy] of probes) {
    const px = cx + dx, py = cy + dy;
    if (extraVisible?.(px, py) || sight?.some((s) => (s.segs ? seesPoint(s, px, py) : pointInPolygon(px, py, s.poly)))) hit++;
  }
  return { covered: hit / probes.length, any: hit > 0 };
}

// ============================================================
// отрисовка карты (общая для мастера и экрана игроков)
// ============================================================

export function isDeadCreature(t) { return !!t.dead && t.type !== 'player' && tokenRole(t) !== 'object'; }

// The marked square corresponds to a fixed grid cell (col,row). Its bounds
// are expressed in source-image pixels, independently of editor zoom.
export function manualGridTransform({ x, y, size, col, row }) {
  if (![x,y,size,col,row].every(Number.isFinite) || size < 1 || size > 10000) return null;
  return { bgCellPx:size, bgScale:0, bgOffsetX:col-x/size, bgOffsetY:row-y/size };
}

// Re-grid around an unchanged background in map-pixel space. Existing geometry
// is rebased so it does not jump; fog is conservatively resampled.
export function regridPreservingBackground(map, imgWidth, imgHeight, newSize, anchorX=0, anchorY=0) {
  const old=map.gridSize;
  if (map.dungeon) return {ok:false,reason:'Размер сетки модульного подземелья менять нельзя: комнаты построены по клеткам.'};
  if (![old,imgWidth,imgHeight,newSize,anchorX,anchorY].every(Number.isFinite) || old<=0 || imgWidth<=0 || imgHeight<=0 || newSize<1 || newSize>10000) return {ok:false,reason:'Некорректный размер клетки.'};
  const scale=map.bgScale>0 ? map.bgScale : map.bgCellPx>0 ? old/map.bgCellPx : Math.min(map.cols*old/imgWidth,map.rows*old/imgHeight);
  const bx=(map.bgOffsetX||0)*old, by=(map.bgOffsetY||0)*old;
  const originX=anchorX+Math.floor((Math.min(0,bx)-anchorX)/newSize)*newSize;
  const originY=anchorY+Math.floor((Math.min(0,by)-anchorY)/newSize)*newSize;
  const cols=Math.ceil((Math.max(map.cols*old,bx+imgWidth*scale)-originX)/newSize-1e-10);
  const rows=Math.ceil((Math.max(map.rows*old,by+imgHeight*scale)-originY)/newSize-1e-10);
  if(cols<1||rows<1||cols*rows>250000||cols>2000||rows>2000) return {ok:false,reason:'Слишком мелкая сетка для этой карты. Увеличьте размер клетки.'};
  const tx=x=>(x*old-originX)/newSize, ty=y=>(y*old-originY)/newSize;
  // A new cell is revealed only if every old cell it overlaps was revealed.
  function remap(mask) {
    if(!mask || !Object.keys(mask).length) return {};
    const out={};
    for(let y=0;y<rows;y++) for(let x=0;x<cols;x++) {
      const left=(originX+x*newSize)/old, top=(originY+y*newSize)/old;
      const right=(originX+(x+1)*newSize)/old, bottom=(originY+(y+1)*newSize)/old;
      let visible=true;
      for(let oy=Math.floor(top+1e-9);oy<Math.ceil(bottom-1e-9)&&visible;oy++)
        for(let ox=Math.floor(left+1e-9);ox<Math.ceil(right-1e-9);ox++) if(!mask[`${ox},${oy}`]){visible=false;break;}
      if(visible)out[`${x},${y}`]=true;
    }
    return out;
  }
  const fog=remap(map.fog), explored=remap(map.explored);
  for(const collection of ['tokens','props','lights','templates','pins']) for(const item of map[collection]||[]) {
    if (collection === 'tokens') {
      // Token sizes are expressed in grid cells, unlike free-form map props.
      // Preserve the centre on the background while the token follows the new cell size.
      const cells = Number.isFinite(item.cells) && item.cells > 0 ? item.cells : 1;
      if (Number.isFinite(item.x)) item.x = clamp(tx(item.x + cells / 2) - cells / 2, 0, Math.max(0, cols - cells));
      if (Number.isFinite(item.y)) item.y = clamp(ty(item.y + cells / 2) - cells / 2, 0, Math.max(0, rows - cells));
    } else {
      if(Number.isFinite(item.x)) item.x=tx(item.x);
      if(Number.isFinite(item.y)) item.y=ty(item.y);
      if(collection==='props' && Number.isFinite(item.cells)) item.cells*=old/newSize;
    }
  }
  for(const wall of map.walls||[]) {wall.x1=tx(wall.x1);wall.x2=tx(wall.x2);wall.y1=ty(wall.y1);wall.y2=ty(wall.y2);}
  Object.assign(map,{gridSize:newSize,cols,rows,bgScale:scale,bgCellPx:0,bgOffsetX:(bx-originX)/newSize,bgOffsetY:(by-originY)/newSize,fog,explored});
  return {ok:true,originX,originY};
}

export function createMapRenderer(canvas, opts = {}) {
  let ctx = canvas.getContext('2d');
  primeEffectArt();
  let fogCanvas = null, baseCanvas = null, baseKey = '', baseVersion = 0;
  let sightCacheKey = '', sightCache = [], visionWallKey = '', visionWallsCache = [];
  const dungeonTextures = new Map(), gifPlayers = new Map();
  let animationTimer = null;
  let sharedFrame = 0, sharedEffect = null, sharedPreview = null, sharedRange = null;
  let destroyed = false;
  const state = {
    doc: opts.doc || null,
    dpr: window.devicePixelRatio || 1,
    bgImage: null,
    tokenImages: new Map(),
    hover: null,
    dragToken: null,
    sel: null,
    build: null,
    fogPainting: null,
    lastVis: null,
  };

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const d = state.dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(rect.width * d));
    canvas.height = Math.max(1, Math.round(rect.height * d));
  }
  const ro = new ResizeObserver(() => { resize(); paint(); });
  ro.observe(canvas);

  function loadBg() {
    const src = state.doc?.background;
    state.bgImage = null; baseVersion++;
    if (!src) { paint(); return; }
    const img = new Image();
    img.onload = () => { if (state.doc?.background === src) { state.bgImage = img; baseVersion++; paint(); } };
    img.onerror = () => { if (state.doc?.background === src) { state.bgImage = null; baseVersion++; paint(); } };
    img.src = src;
  }

  function gifFrame(src) {
    if(!isGifSource(src))return null;
    if(!gifPlayers.has(src)) {
      gifPlayers.set(src,null);
      createGifPlayer(src).then(player=>{if(!destroyed){gifPlayers.set(src,player);paint();}}).catch(()=>{gifPlayers.set(src,false);});
    }
    const player=gifPlayers.get(src);
    try{return player?.frame?.() || null;}catch {gifPlayers.set(src,false);return null;}
  }

  function tokenImage(token) {
    const src = linkedTokenImage(token, App.c);
    if (!src) return null;
    const animatedImage=gifFrame(src);if(animatedImage)return animatedImage;
    if (state.tokenImages.has(src)) {
      const v = state.tokenImages.get(src);
      return v instanceof Image ? (v.complete && v.naturalWidth > 0 && v.naturalHeight > 0 ? v : null) : null;
    }
    const img = new Image();
    img.onload = () => paint();
    img.onerror = () => { state.tokenImages.set(src, null); paint(); };
    state.tokenImages.set(src, img);
    img.src = src;
    return null;
  }

  const C = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

  function paint() {
    const doc = state.doc;
    if (destroyed || !doc) return;
    const view = opts.view;
    const dpr = state.dpr;
    const W = canvas.width, H = canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.scale(dpr, dpr);
    const cw = W / dpr, ch = H / dpr;
    const g = doc.gridSize * view.zoom;
    const ox = view.ox, oy = view.oy;
    const cols = doc.cols, rows = doc.rows;
    const gridX = (c) => ox + c * g;
    const gridY = (r) => oy + r * g;

    // Статичные слои подземелья занимают большую часть времени кадра.
    // Ключ включает всю изменяемую геометрию, вид и загрузку изображений;
    // ауры, существа, туман и заклинания всегда рисуются отдельно поверх.
    const dungeonKey = doc.dungeon ? JSON.stringify(doc.dungeon) : '';
    const nextBaseKey = JSON.stringify([doc.id,W,H,dpr,g,ox,oy,cols,rows,doc.gridVisible,doc.gridShape,doc.bgScale,doc.bgCellPx,doc.bgOffsetX,doc.bgOffsetY,doc.layers?.walls,!!opts.master,doc.walls,dungeonKey,baseVersion]);
    const cacheBase = !isGifSource(doc.background) && W * H <= 16000000 && typeof document.createElement === 'function';
    const mainCtx = ctx;
    const rebuildBase = !cacheBase || !baseCanvas || baseKey !== nextBaseKey;
    if (cacheBase && rebuildBase) {
      baseCanvas ||= document.createElement('canvas');
      if (baseCanvas.width !== W) baseCanvas.width=W;
      if (baseCanvas.height !== H) baseCanvas.height=H;
      ctx=baseCanvas.getContext('2d');
      ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,W,H);ctx.scale(dpr,dpr);
    }
    if (rebuildBase) {
    // фон вокруг карты
    ctx.fillStyle = '#0a0806';
    ctx.fillRect(0, 0, cw, ch);

    // фон локации: масштаб фона — в пикселях картинки на КЛЕТКУ сетки.
    // bgScale = 0 значит «подогнать»: картинка ужимается так, чтобы шаг её
    // собственной клетки стал равен шагу сетки. Если шаг картинки не задан,
    // вписываем её в поле (старое поведение для квадратных артов).
    const backgroundImage = gifFrame(doc.background) || state.bgImage;
    if (backgroundImage) {
      const cellPx = doc.bgCellPx > 0 ? doc.bgCellPx : 0;
      const scale = doc.bgScale > 0
        ? doc.bgScale * view.zoom
        : (cellPx ? g / cellPx : Math.min((cols * g) / backgroundImage.width, (rows * g) / backgroundImage.height));
      const bw = backgroundImage.width * scale, bh = backgroundImage.height * scale;
      // Сдвиг сохранён в клетках, как и в предыдущих версиях.
      const bx = ox + (doc.bgOffsetX || 0) * g, by = oy + (doc.bgOffsetY || 0) * g;
      ctx.save();
      // фон живёт только внутри поля карты — за её края не вылезает
      ctx.beginPath();
      ctx.rect(ox, oy, cols * g, rows * g);
      ctx.clip();
      ctx.globalAlpha = 0.96;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(backgroundImage, bx, by, bw, bh);
      ctx.restore();
    } else {
      ctx.fillStyle = '#1a1410';
      ctx.fillRect(ox, oy, cols * g, rows * g);
      // лёгкая «бумажная» текстура
      ctx.save();
      ctx.globalAlpha = 0.05;
      ctx.strokeStyle = '#f0c27b';
      for (let i = 0; i < 60; i++) {
        const x = ox + ((i * 97) % (cols * g)), y = oy + ((i * 61) % (rows * g));
        ctx.beginPath(); ctx.arc(x, y, 0.6 + (i % 3) * 0.5, 0, 7); ctx.stroke();
      }
      ctx.restore();
    }

    if (doc.dungeon?.cells?.length) {
      function art(name) {
        if (!dungeonTextures.has(name)) {
          const img = new Image(); img.onload = () => { if (!destroyed) {baseVersion++; paint();} };
          img.src = name.startsWith('decor/') ? `assets/img/dungeon/${name}.webp` : `assets/img/dungeon/${name}.jpg`;
          dungeonTextures.set(name, img);
        }
        const image = dungeonTextures.get(name);
        return image.complete && image.naturalWidth ? image : null;
      }
      ctx.fillStyle = '#0b1110'; ctx.fillRect(ox, oy, cols * g, rows * g);
      const rooms = (doc.dungeon.rooms || []).filter(r => Array.isArray(r.cells) && r.cells.length);
      const floorByCell=new Map();
      for (const room of rooms) {
        const name=dungeonFloor(room);
        for (const [x,y] of room.cells) floorByCell.set(`${x},${y}`,name);
      }
      // All room textures use the same world-aligned scale; older maps with no
      // room records keep the original floor and their existing geometry.
      for (const [x,y] of doc.dungeon.cells) {
        if (gridX(x+1)<0 || gridY(y+1)<0 || gridX(x)>cw || gridY(y)>ch) continue;
        const base=art(floorByCell.get(`${x},${y}`) || 'flagstone-floor');
        ctx.fillStyle = '#44554d'; ctx.fillRect(gridX(x), gridY(y), g + .5, g + .5);
        if (base) {
          const side = base.naturalWidth / 8;
          ctx.drawImage(base, ((x % 8 + 8) % 8) * side, ((y % 8 + 8) % 8) * side, side, side, gridX(x), gridY(y), g + .5, g + .5);
        }
      }
      const pathTexture=art('path-worn');
      if (pathTexture) for (const room of rooms) {
        const paths=dungeonPaths(room,doc.walls || []); if (!paths.length) continue;
        ctx.save(); ctx.beginPath();
        for (const [x,y] of room.cells) ctx.rect(gridX(x),gridY(y),g,g);
        ctx.clip();
        const pattern=ctx.createPattern(pathTexture,'repeat');
        if (pattern && typeof pattern.setTransform==='function') {
          pattern.setTransform(new window.DOMMatrix().translate(gridX(0),gridY(0)).scale(g*8/pathTexture.naturalWidth));
          ctx.strokeStyle=pattern; ctx.lineCap='round'; ctx.lineJoin='round';
          ctx.beginPath();
          for(const path of paths) {
            ctx.moveTo(gridX(path[0][0]),gridY(path[0][1]));
            for(let i=1;i<path.length-1;i++) {
              const [x,y]=path[i], [nx,ny]=path[i+1];
              ctx.quadraticCurveTo(gridX(x),gridY(y),gridX((x+nx)/2),gridY((y+ny)/2));
            }
            const [x,y]=path[path.length-1]; ctx.lineTo(gridX(x),gridY(y));
          }
          // Layered translucent edges soften the path into the original stone.
          for (const [width,alpha] of [[1.18,.08],[.96,.13],[.72,.3]]) {
            ctx.lineWidth=g*width; ctx.globalAlpha=alpha; ctx.stroke();
          }
        }
        ctx.restore();
      }
      // Subtle ambient occlusion hugs real wall segments; clipping to the
      // walkable cells keeps black space and open doorways intact.
      if ((opts.master || doc.layers?.walls !== false) && (doc.walls || []).length) {
        ctx.save(); ctx.beginPath();
        for (const [x,y] of doc.dungeon.cells) ctx.rect(gridX(x),gridY(y),g,g);
        ctx.clip(); ctx.beginPath();
        for (const wall of doc.walls || []) if (wall.kind==='wall') {
          ctx.moveTo(gridX(wall.x1),gridY(wall.y1)); ctx.lineTo(gridX(wall.x2),gridY(wall.y2));
        }
        ctx.lineWidth=g*.24; ctx.lineCap='butt'; ctx.strokeStyle='rgba(0,0,0,.25)';
        ctx.shadowColor='rgba(0,0,0,.75)'; ctx.shadowBlur=Math.max(3,g*.65); ctx.stroke(); ctx.restore();
      }
      // Legacy maps without room records remain usable; they share the same
      // continuous floor, without inventing or moving their walls and tokens.
      for (const room of rooms) {
        const decor=dungeonRoomDecor(room);
        for (const [index,item] of decor.entries()) {
          if ((room.removedDecor || []).includes(index)) continue;
          if (gridX(item.x+item.size+1)<0 || gridY(item.y+item.size+1)<0 || gridX(item.x-1)>cw || gridY(item.y-1)>ch) continue;
          const image=art(`decor/${item.name}`); if (!image) continue;
          const available=item.size*g, scale=Math.min(available/image.naturalWidth,available/image.naturalHeight);
          const width=image.naturalWidth*scale, height=image.naturalHeight*scale;
          const isShelf=item.name==='library';
          ctx.save(); ctx.translate(gridX(item.x+item.size/2),gridY(item.y+item.size/2));
          if (item.angle) { ctx.rotate(item.angle*Math.PI/180); if (item.angle%90) ctx.scale(.707,.707); }
          // The long narrow shelf sits flush on its selected wall, but remains
          // inside the reserved footprint; other objects cast contact shadows.
          if (isShelf) {
            const offset=Math.max(0,(available-height)/2-g*.07);
            const shifts=[[0,-offset],[offset,0],[0,offset],[-offset,0]];
            const shift=shifts[item.side] || [0,0]; ctx.translate(...shift);
            if (item.side===1 || item.side===3) ctx.rotate(Math.PI/2);
          }
          if (item.name==='fountain') ctx.rotate(item.side*Math.PI/2);
          if (['blood','puddle','cracks','moss'].includes(item.name)) ctx.globalAlpha=.68;
          if (item.solid) { ctx.shadowColor='rgba(0,0,0,.7)'; ctx.shadowBlur=Math.max(2,g*.16); ctx.shadowOffsetX=g*.07; ctx.shadowOffsetY=g*.09; }
          ctx.drawImage(image,-width/2,-height/2,width,height); ctx.restore();
        }
      }
      const rubble = (doc.dungeon.collapses || []).length ? art('decor/debris') : null;
      if (rubble) for (const end of doc.dungeon.collapses) {
        ctx.save(); ctx.translate(gridX(end.x+.5),gridY(end.y+.5)); ctx.rotate(end.dir * Math.PI / 2);
        ctx.drawImage(rubble,-g*.48,-g*.48,g*.96,g*.96); ctx.restore();
      }
      // A single generated top-down stone texture follows the actual editable
      // segments; clipping to each segment preserves openings and wall edits.
      const masonry=art('wall-generated');
      if ((opts.master || doc.layers?.walls !== false)) for (const wall of doc.walls || []) {
        if (wall.kind !== 'wall') continue;
        const x1=gridX(wall.x1), y1=gridY(wall.y1), x2=gridX(wall.x2), y2=gridY(wall.y2);
        const dx=x2-x1, dy=y2-y1, length=Math.hypot(dx,dy);
        if (!length) continue;
        const thick=Math.max(3,g*.3);
        ctx.save(); ctx.shadowColor='rgba(0,0,0,.9)'; ctx.shadowBlur=Math.max(3,g*.27); ctx.shadowOffsetY=g*.08;
        ctx.strokeStyle='rgba(0,0,0,.85)'; ctx.lineWidth=thick; ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke(); ctx.restore();
        ctx.save(); ctx.translate(x1,y1); ctx.rotate(Math.atan2(dy,dx));
        ctx.fillStyle='#202322'; ctx.fillRect(0,-thick/2,length,thick);
        if (masonry) {
          ctx.beginPath(); ctx.rect(0,-thick/2,length,thick); ctx.clip();
          const tileLength=g*6, worldStart=Math.abs(wall.x2-wall.x1)>=Math.abs(wall.y2-wall.y1) ? wall.x1 : wall.y1;
          let phase=((worldStart%6)+6)%6*g;
          for(let x=-phase;x<length;x+=tileLength) ctx.drawImage(masonry,x,-thick/2,tileLength,thick);
        }
        ctx.restore();
      }
      // Wall-mounted sconces sit just on the room side of the wall instead
      // of being centred inside its masonry; the bracket faces the wall.
      const dungeonCellSet=new Set(doc.dungeon.cells.map(([x,y])=>`${x},${y}`));
      if ((opts.master || doc.layers?.walls !== false)) for (const w of doc.walls || []) {
        if (w.kind!=='wall') continue;
        const len=Math.hypot(w.x2-w.x1,w.y2-w.y1); if (len<.9 || len>1.01) continue;
        const x=(w.x1+w.x2)/2, y=(w.y1+w.y2)/2;
        const h=Math.abs(Math.round(x*2)*37+Math.round(y*2)*53);
        if (h%11!==0) continue;
        const normal=dungeonSconceNormal(w,dungeonCellSet); if (!normal) continue;
        const lit=h%3!==0, img=art(`decor/torch-${lit?'lit':'out'}`); if (!img) continue;
        const size=g*.50, scale=size/Math.max(img.naturalWidth,img.naturalHeight);
        ctx.save(); ctx.translate(gridX(x+normal[0]*.25),gridY(y+normal[1]*.25));
        ctx.rotate(Math.atan2(normal[1],normal[0]));
        if (lit) { ctx.shadowColor='rgba(255,153,48,.85)'; ctx.shadowBlur=g*.25; }
        ctx.drawImage(img,-img.naturalWidth*scale/2,-img.naturalHeight*scale/2,img.naturalWidth*scale,img.naturalHeight*scale); ctx.restore();
      }
      // Stone finials conceal exposed ends and perpendicular corner seams,
      // without spanning the opening or changing the actual editable walls.
      if ((opts.master || doc.layers?.walls !== false)) {
        const vertices=new Map();
        for (const w of doc.walls || []) {
          if (w.kind!=='wall') continue;
          const axis=Math.abs(w.x2-w.x1)>=Math.abs(w.y2-w.y1) ? 'h' : 'v';
          for (const [x,y] of [[w.x1,w.y1],[w.x2,w.y2]]) {
            const k=`${x},${y}`; if (!vertices.has(k)) vertices.set(k,{x,y,axes:[]});
            vertices.get(k).axes.push(axis);
          }
        }
        const finial=art('decor/column');
        if (finial) for (const v of vertices.values()) {
          if (v.axes.length!==1 && !(v.axes.includes('h')&&v.axes.includes('v'))) continue;
          const size=Math.max(4,g*.34);
          ctx.save(); ctx.shadowColor='rgba(0,0,0,.8)'; ctx.shadowBlur=Math.max(2,g*.12);
          ctx.drawImage(finial,gridX(v.x)-size/2,gridY(v.y)-size/2,size,size); ctx.restore();
        }
      }
    }

    // сетка: поверх подложки, достаточно заметная, чтобы клетки читались на арте
    if (doc.gridVisible && g > 6) {
      ctx.save();
      ctx.beginPath();
      if (doc.dungeon?.cells?.length) {
        for (const [x,y] of doc.dungeon.cells) ctx.rect(gridX(x), gridY(y), g, g);
      } else ctx.rect(ox, oy, cols * g, rows * g);
      ctx.clip();
      ctx.strokeStyle = 'rgba(240,194,123,0.26)';
      ctx.lineWidth = Math.max(1, Math.min(1.6, g * 0.022));
      if (doc.gridShape === 'hex') drawHexGrid(g, ox, oy, cols, rows);
      else {
        ctx.beginPath();
        for (let c = 0; c <= cols; c++) { const x = gridX(c); ctx.moveTo(x, oy); ctx.lineTo(x, oy + rows * g); }
        for (let r = 0; r <= rows; r++) { const y = gridY(r); ctx.moveTo(ox, y); ctx.lineTo(ox + cols * g, y); }
        ctx.stroke();
      }
      ctx.restore();
    }

    // стены
    if ((opts.master || doc.layers?.walls !== false)) drawWalls(doc, gridX, gridY, g);
    }
    if (cacheBase) {
      if (rebuildBase) { baseKey=nextBaseKey; ctx=mainCtx; }
      ctx.drawImage(baseCanvas,0,0,cw,ch);
    }

    // зоны света (мягкие пятна) — под туманом
    const lights = collectLights(doc);
    if (opts.showLights !== false) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const L of lights) {
        const cx = gridX(L.x), cy = gridY(L.y);
        const R = (L.ft / doc.feetPerCell) * g;
        if (R < 3) continue;
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
        grad.addColorStop(0, hexA(L.color, 0.22 * (L.intensity ?? 1)));
        grad.addColorStop(0.65, hexA(L.color, 0.08 * (L.intensity ?? 1)));
        grad.addColorStop(1, hexA(L.color, 0));
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    // шаблоны
    if ((opts.master || doc.layers?.templates !== false)) drawTemplates(doc, gridX, gridY, g);

    // пропсы
    if ((opts.master || doc.layers?.props !== false)) drawProps(doc, gridX, gridY, g);

    // поле зрения (непрерывный круг со стенами) — заодно режет токены по краю
    const sight = sightPolygons(doc,dungeonKey);
    state.sight = sight;

    // Видимые игрокам линии обрезаются по обзору, не раскрывая закрытый туман.
    ctx.save();ctx.beginPath();ctx.rect(ox,oy,cols*g,rows*g);ctx.clip();
    if(!opts.master && doc.fogOn){
      ctx.beginPath();
      for(const sn of sightToScreen(sight,gridX,gridY,g)){if(!sn.pts.length)continue;ctx.moveTo(sn.pts[0].x,sn.pts[0].y);for(let i=1;i<sn.pts.length;i++)ctx.lineTo(sn.pts[i].x,sn.pts[i].y);ctx.closePath();}
      if(!doc.visionMode)for(let x=0;x<cols;x++)for(let y=0;y<rows;y++)if(doc.fog?.[keyOf(x,y)])ctx.rect(gridX(x),gridY(y),g,g);
      ctx.clip('nonzero');
    }
    drawMapStrokes(ctx,doc.drawings,gridX,gridY,g);ctx.restore();

    // Мастер видит те же границы тумана, что и игроки, но полупрозрачно.
    // Слой находится под токенами: даже в закрытой области все фишки различимы.
    if (opts.master) drawFogLayer(doc, gridX, gridY, g, docFog(doc, state.lastVis), sight, W, H, dpr, true);

    // токены — с обрезкой видимым полем: у края виден только кусочек токена
    if ((opts.master || doc.layers?.tokens !== false)) drawTokens(doc, gridX, gridY, g, opts.master ? null : sight);

    // Эффект игроков рисуем до тумана: он не раскрывает закрытые области.
    if((sharedEffect && state.doc?.id===sharedEffect.payload.mapId) || (sharedPreview && state.doc?.id===sharedPreview.mapId) || (sharedRange && state.doc?.id===sharedRange.mapId) || (doc.lingeringEffects||[]).some(e=>e.enabled!==false && (opts.master||!e.hidden))) {
      const p=sharedEffect?(Date.now()-sharedEffect.start)/sharedEffect.duration:0;
      ctx.save();
      if(!opts.master && doc.fogOn){
        ctx.beginPath();
        for(const s of sightToScreen(sight,gridX,gridY,g)) {if(!s.pts.length)continue;ctx.moveTo(s.pts[0].x,s.pts[0].y);for(let i=1;i<s.pts.length;i++)ctx.lineTo(s.pts[i].x,s.pts[i].y);ctx.closePath();}
        if(!doc.visionMode)for(let x=0;x<cols;x++)for(let y=0;y<rows;y++)if(doc.fog?.[keyOf(x,y)])ctx.rect(gridX(x),gridY(y),g,g);
        ctx.clip('nonzero');
      }
      for(const item of doc.lingeringEffects||[])if(item.enabled!==false&&(opts.master||!item.hidden))drawLingeringEffect(ctx,item,Date.now(),gridX,gridY,g);
      if(sharedRange?.mapId===doc.id){
        const {source,range,tokenId}=sharedRange.effect;
        const token=(doc.tokens||[]).find(t=>t.id===tokenId&&!t.hidden),center=token&&tokenCenter(token);
        const sameOrigin=center&&Math.abs(center.x-source.x)<1e-8&&Math.abs(center.y-source.y)<1e-8;
        if(sameOrigin)drawCastRange(ctx,source,range,gridX,gridY,g);
      }
      if(sharedPreview?.mapId===doc.id)drawActionPreview(ctx,sharedPreview.effect,gridX,gridY,g);
      if(sharedEffect?.payload.mapId===doc.id){
        if(sharedEffect.payload.kind==='teleport')drawTeleportEffect(ctx,sharedEffect.payload.effect,p,gridX,gridY,g);
        else drawActionEffect(ctx,sharedEffect.payload.effect,p,gridX,gridY,g);
      }
      ctx.restore();
    }
    // Игрокам туман по-прежнему показывается поверх токенов и эффектов.
    if (!opts.master) drawFogLayer(doc, gridX, gridY, g, opts.fogOverride ?? docFog(doc, state.lastVis), sight, W, H, dpr, false);

    // линейка / сборка стены / выделение
    if (opts.drawOverlay) opts.drawOverlay(ctx, { gridX, gridY, g, cw, ch });
    const gifAnimated = isGifSource(doc.background) || (doc.props || []).some(p=>isGifSource(p.image)) || (doc.tokens || []).some(t=>isGifSource(linkedTokenImage(t,App.c)));
    const animated = gifAnimated || ((opts.master || doc.layers?.tokens !== false) && doc.tokens.some(t => t.auraOn && !isDeadCreature(t) && t.auraAnimated !== false && t.auraOpacity !== 0 && !(opts.asPlayer && t.hidden))) || (doc.lingeringEffects||[]).some(e=>e.enabled!==false&&(opts.master||!e.hidden)) || ((opts.master || doc.layers?.tokens !== false) && doc.tokens.some(t=>!isDeadCreature(t) && !(opts.asPlayer&&t.hidden) && tokenConditions(t).length));
    const reducedMotion = !!SettingsStore.get('honorMotion') || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (animated && !animationTimer && !destroyed && !reducedMotion && !sharedEffect && !opts.isActionAnimating?.()) {
      animationTimer = setTimeout(() => { animationTimer = null; if (!destroyed) paint(); }, document.hidden ? 1000 : 60);
    } else if ((!animated || reducedMotion || sharedEffect || opts.isActionAnimating?.()) && animationTimer) {
      clearTimeout(animationTimer); animationTimer = null;
    }
  }

  function drawHexGrid(g, ox, oy, cols, rows) {
    const r = Math.max(6, g);
    const h = r * Math.sqrt(3);
    for (let y = 0, row = 0; y <= rows * r; y += h / 2, row++) {
      for (let x = (row % 2) * r * 1.5; x <= cols * r; x += r * 3) {
        hexPath(x + ox, y + oy, r);
        ctx.stroke();
      }
    }
  }
  function hexPath(cx, cy, r) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 3 * i;
      const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
  }

  function drawWalls(doc, gx, gy, g) {
    ctx.save();
    for (const w of doc.walls) {
      const x1 = gx(w.x1), y1 = gy(w.y1), x2 = gx(w.x2), y2 = gy(w.y2);
      if (w.kind === 'door') {
        ctx.strokeStyle = w.open ? '#7fa66e' : '#b08948';
        ctx.lineWidth = Math.max(2, g * 0.11);
        ctx.beginPath();
        if (w.open) {
          // открытая дверь — пунктиром и под углом
          ctx.setLineDash([Math.max(2, g * 0.14), Math.max(2, g * 0.1)]);
          const dx = x2 - x1, dy = y2 - y1;
          const len = Math.hypot(dx, dy);
          const nx = x1 + dx * 0.12, ny = y1 + dy * 0.12;
          ctx.moveTo(nx, ny);
          ctx.lineTo(nx + (-dy / len) * len * 0.8, ny + (dx / len) * len * 0.8);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        }
        ctx.strokeStyle = '#2a211a'; ctx.lineWidth = Math.max(1, g * 0.04);
        if (!w.open) { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
      } else if (w.kind === 'elevation' || w.kind === 'grate') {
        ctx.strokeStyle = w.kind==='elevation' ? '#cc9b58' : '#9db7bd';
        ctx.lineWidth=Math.max(2,g*.1);ctx.setLineDash(w.kind==='grate'?[Math.max(2,g*.1),Math.max(2,g*.13)]:[]);
        ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();ctx.setLineDash([]);
      } else if (w.kind === 'window') {
        ctx.strokeStyle = '#6fb0aa';
        ctx.lineWidth = Math.max(1.5, g * 0.08);
        ctx.setLineDash([Math.max(2, g * 0.08), Math.max(2, g * 0.06)]);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.setLineDash([]);
      } else if (w.kind === 'secret') {
        ctx.strokeStyle = '#4a3328';
        ctx.lineWidth = Math.max(1, g * 0.05);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      } else if (!doc.dungeon?.cells?.length) {
        ctx.strokeStyle = '#3a2c22';
        ctx.lineWidth = Math.max(3, g * 0.13);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.strokeStyle = 'rgba(240,194,123,.22)';
        ctx.lineWidth = Math.max(1, g * 0.03);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawProps(doc, gx, gy, g) {
    for (const p of doc.props) {
      if (opts.asPlayer && p.hidden) continue;
      const cx = gx(p.x + p.cells / 2), cy = gy(p.y + p.cells / 2);
      const r = g * (p.cells || 1) * 0.49;
      if (r < 2 || cx + r * 2 < 0 || cy + r * 2 < 0 || cx - r * 2 > canvas.width / state.dpr || cy - r * 2 > canvas.height / state.dpr) continue;
      const meta = PROPS[p.icon] || { color: p.color || '#b08948' };
      // Dungeon props have transparent top-down art; explicit custom uploads
      // retain the normal framed appearance and are never overridden.
      const topDown = objectKind(p) === 'decoration' && (p.image || DUNGEON_PROP_ART[p.icon] || propImageSrc(p));
      if (topDown) {
        const img=tokenImage({image:topDown});
        if (img) {
          const scale=g*(p.cells||1)*.92/Math.max(img.naturalWidth,img.naturalHeight);
          const w=img.naturalWidth*scale,h=img.naturalHeight*scale;
          ctx.save(); ctx.globalAlpha=opts.asPlayer ? .9 : 1;
          if (!['rune','portal'].includes(p.icon)) { ctx.shadowColor='rgba(0,0,0,.75)';ctx.shadowBlur=Math.max(2,g*.13);ctx.shadowOffsetY=g*.07; }
          ctx.translate(cx,cy); ctx.rotate((Number(p.rotation)||0)*Math.PI/180);
          if ((Number(p.rotation)||0)%90) ctx.scale(.707,.707);
          ctx.drawImage(img,-w/2,-h/2,w,h); ctx.restore(); continue;
        }
      }
      ctx.save();
      ctx.globalAlpha = opts.asPlayer ? 0.9 : 1;
      if (p.rotation) { ctx.translate(cx,cy); ctx.rotate(Number(p.rotation)*Math.PI/180); ctx.translate(-cx,-cy); }
      ctx.fillStyle = 'rgba(10,8,6,.42)';
      tokenPath(ctx, 'square', cx, cy + r * .12, r * 1.04); ctx.fill();
      ctx.fillStyle = 'rgba(20,16,12,.9)';
      tokenPath(ctx, 'square', cx, cy, r); ctx.fill();
      const src = propImageSrc(p);
      const img = src ? tokenImage({ image: src }) : null;
      if (img) {
        ctx.save(); tokenPath(ctx, 'square', cx, cy, r); ctx.clip();
        const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
        const sx = ((img.naturalWidth || img.width) - side) / 2, sy = ((img.naturalHeight || img.height) - side) / 2;
        const half = r * Math.SQRT1_2;
        ctx.drawImage(img, sx, sy, side, side, cx - half, cy - half, half * 2, half * 2);
        ctx.restore();
      } else drawPropIcon(ctx, p.icon, cx, cy, r * 0.55, p.color || meta.color);
      tokenFrame(ctx, 'square', cx, cy, r, p.frameColor || p.color || meta.color, p.frameStyle);
      ctx.restore();
    }
  }

  function drawTemplates(doc, gx, gy, g) {
    for (const t of doc.templates) {
      if (opts.asPlayer && (t.hidden || !t.alwaysVisible && !(opts.visibleCells && opts.visibleCells.has(keyOf(Math.floor(t.x), Math.floor(t.y)))))) continue;
      const cx = gx(t.x), cy = gy(t.y);
      const R = (t.sizeFt / doc.feetPerCell) * g;
      ctx.save();
      ctx.strokeStyle = t.color || '#d99b4a';
      ctx.fillStyle = hexA(t.color || '#d99b4a', 0.16);
      ctx.lineWidth = Math.max(1.5, g * 0.05);
      ctx.setLineDash([Math.max(3, g * 0.12), Math.max(2, g * 0.09)]);
      ctx.beginPath();
      if (t.kind === 'circle') {
        ctx.arc(cx, cy, Math.max(2, R), 0, 7);
      } else if (t.kind === 'square') {
        ctx.rect(cx - R, cy - R, R * 2, R * 2);
      } else if (t.kind === 'cone') {
        const a = (t.angle || 0) * Math.PI / 180;
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, Math.max(2, R), a - Math.PI / 5.4, a + Math.PI / 5.4);
        ctx.closePath();
      } else if (t.kind === 'line') {
        const a = (t.angle || 0) * Math.PI / 180;
        const w = Math.max(2, R * 0.25);
        const dx = Math.cos(a), dy = Math.sin(a);
        ctx.moveTo(cx + -dy * w / 2, cy + dx * w / 2);
        ctx.lineTo(cx + dx * R - dy * w / 2, cy + dy * R + dx * w / 2);
        ctx.lineTo(cx + dx * R + dy * w / 2, cy + dy * R - dx * w / 2);
        ctx.lineTo(cx + dy * w / 2, cy - dx * w / 2);
        ctx.closePath();
      }
      ctx.fill(); ctx.stroke();
      if (t.label) {
        ctx.setLineDash([]);
        ctx.fillStyle = t.color || '#d99b4a';
        ctx.font = `600 ${Math.max(9, g * 0.18)}px Nunito, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(t.label, cx, cy - R - 4);
      }
      ctx.restore();
    }
  }

  /** Круги зрения всех наблюдателей на текущем кадре (мировые координаты). */
  function sightPolygons(doc, dungeonKey = '') {
    const out = [];
    if (!doc.fogOn) return out;
    const fpc = doc.feetPerCell || 5;
    // Генерация препятствий декора и повёрнутых объектов не зависит от кадров эффектов.
    const nextVisionWallKey=JSON.stringify([doc.id,doc.walls,doc.visionWalls,(doc.props||[]).map(p=>[p.x,p.y,p.cells,p.rotation,p.icon,p.blocksVision,p.open]),dungeonKey]);
    if(nextVisionWallKey!==visionWallKey){
      visionWallsCache=[...(doc.walls || []), ...(Array.isArray(doc.visionWalls) ? doc.visionWalls : [...objectVisionWalls(doc.props || []), ...dungeonObjectVisionWalls(doc.dungeon)])];
      visionWallKey=nextVisionWallKey;
    }
    const walls=visionWallsCache;
    // Сами анимации не меняют геометрию зрения: не строим полигоны 60 раз в секунду.
    const cacheKey = JSON.stringify([doc.id, doc.visionMode, fpc, doc.playerLight, walls.map(w => [w.x1,w.y1,w.x2,w.y2,w.kind,w.open,w.blocksVision,w.visionSide]), doc.tokens.map(t => [t.id,t.x,t.y,t.cells,t.hidden,t.dead,t.type,t.lightOn,t.lightFt,t.visionFt])]);
    if (cacheKey === sightCacheKey) return sightCache;
    const segs = visionSegments(walls);   // один раз на кадр, а не на каждого наблюдателя
    for (const t of doc.tokens) {
      if (t.hidden || t.dead) continue;
      const isPlayer = t.type === 'player';
      const rFt = Math.max(t.lightOn ? (t.lightFt || 30) : 0, t.visionFt || 0) + (isPlayer ? (doc.playerLight || 0) : 0);
      if (!(isPlayer || t.lightOn || t.visionFt)) continue;
      if (!doc.visionMode && !rFt) continue;
      // При отсутствии настроенного радиуса герой видит на 30 футов,
      // иначе стандартный токен (0 футов) фактически видит лишь себя.
      const radius = Math.max(1, (rFt || (isPlayer ? 30 : 0)) / fpc);
      const ox = t.x + (t.cells || 1) / 2, oy = t.y + (t.cells || 1) / 2;
      const field = visionField({ ox, oy, radius, segments: segs, rays: 200 });
      out.push({ id: t.id, x: ox, y: oy, radius, poly: field.pts, segs });
    }
    sightCacheKey = cacheKey; sightCache = out;
    return out;
  }

  /** Круг зрения в экранных координатах. */
  function sightToScreen(sight, gx, gy, g) {
    return sight.map((s) => ({
      ...s,
      sx: gx(s.x), sy: gy(s.y), sr: s.radius * g,
      pts: s.poly.map((p) => ({ x: gx(p.x), y: gy(p.y) })),
    }));
  }

  /** Обрезать рисунок ровно видимым полем (пересечение всех кругов). */
  function clipToSight(gx, gy, g, sight, doc) {
    const screen = sightToScreen(sight, gx, gy, g);
    ctx.beginPath();
    for (const s of screen) {
      // каждый круг — самостоятельный подпуть: moveTo + closePath внутри цикла,
      // иначе путь «перескакивает» между кругами и обрезка получается кривой
      ctx.moveTo(s.pts[0].x, s.pts[0].y);
      for (let i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i].x, s.pts[i].y);
      ctx.closePath();
    }
    // В ручном режиме ранее открытые клетки тоже остаются видимыми.
    if (!doc.visionMode) for (let c = 0; c < doc.cols; c++) for (let r = 0; r < doc.rows; r++) {
      if (doc.fog?.[keyOf(c, r)]) ctx.rect(gx(c), gy(r), g, g);
    }
    ctx.clip('nonzero');
  }

  function isSharedTeleportHidden(t) {
    if(sharedEffect?.payload.kind!=='teleport'||sharedEffect.payload.mapId!==state.doc?.id||sharedEffect.payload.effect.tokenId!==t.id)return false;
    const p=(Date.now()-sharedEffect.start)/sharedEffect.duration;return p>=.22&&p<.78;
  }
  function drawTokens(doc, gx, gy, g, sight) {
    const ordered = [...doc.tokens].sort((a, b) => (a.dead ? 0 : 1) - (b.dead ? 0 : 1));
    // Ауры — отдельный слой под всеми фишками, чтобы заливка не закрывала соседей.
    for (const t of ordered) {
      if (isSharedTeleportHidden(t) || opts.suppressToken?.(t) || !t.auraOn || isDeadCreature(t) || (t.auraOpacity === 0 && (!t.auraDashed || t.auraDashOpacity === 0)) || (opts.asPlayer && t.hidden)) continue;
      // Проверяем область ауры, а не видимость её владельца: край может
      // попадать в обзор, даже если сама фишка целиком скрыта туманом.
      const cells = t.cells || 1;
      const cx = gx(t.x + cells / 2), cy = gy(t.y + cells / 2);
      const radius = Math.max(g * cells * .46, (Math.max(0, Number(t.auraFt) || 10) / (doc.feetPerCell || 5)) * g);
      ctx.save();
      if (sight?.length) clipToSight(gx, gy, g, sight, doc);
      drawTokenAura(ctx, cx, cy, radius, t.auraStyle, t.auraColor, t.auraAnimated === false || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : performance.now(), paint, { dashed: t.auraDashed, opacity: t.auraOpacity, dashOpacity: t.auraDashOpacity });
      ctx.restore();
    }
    // Состояния — отдельный слой, как ауры: край эффекта виден в обзоре,
    // даже если владелец остался за его границей.
    const reduced = !!SettingsStore.get('honorMotion') || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    for (const t of ordered) {
      if (isDeadCreature(t) || isSharedTeleportHidden(t) || opts.suppressToken?.(t) || (opts.asPlayer && t.hidden) || !tokenConditions(t).length) continue;
      const cells=t.cells||1,cx=gx(t.x+cells/2),cy=gy(t.y+cells/2),r=g*cells*.46;
      ctx.save();if(!opts.master && doc.fogOn)clipToSight(gx,gy,g,sight||[],doc);
      drawTokenConditions(ctx,t,cx,cy,r,performance.now(),paint,reduced);ctx.restore();
    }
    for (const t of ordered) {
      if (isSharedTeleportHidden(t) || opts.suppressToken?.(t) || (opts.asPlayer && t.hidden)) continue;
      const cx = gx(t.x + t.cells / 2), cy = gy(t.y + t.cells / 2);
      const r = g * t.cells * 0.46;
      if (r < 1) continue;
      const selected = state.sel?.type === 'token' && state.sel.id === t.id;
      // токен целиком в тумане — не рисуем вовсе (никто его не видит)
      const manualVisible = !doc.visionMode ? (x, y) => !!doc.fog?.[keyOf(Math.floor(x), Math.floor(y))] : null;
      const cover = sight?.length ? sightCoverage(t, sight, manualVisible) : { covered: 1, any: true };
      if (sight?.length && !cover.any) continue;
      ctx.save();
      // токен частично в поле зрения: рисуется только видимый краешек,
      // и на этом краешке появляется вопросительный знак — «кто-то есть, но кто — не ясно»
      const partial = sight?.length && cover.covered < 0.999;
      if (partial) clipToSight(gx, gy, g, sight, doc);
      const shape = tokenShape(t);
      if (isDeadCreature(t)) {
        // Токен остаётся интерактивным; изображение лишь заменяет его вид и пропадает при оживлении.
        const remainsArt = remainsStyle(t);
        const remains = tokenImage({ image: `assets/img/props/${remainsArt.value}.png` });
        if (remains) {
          const size = g * (t.cells || 1) * remainsArt.scale;
          const flip = remainsFlip(t);
          ctx.save(); ctx.translate(cx, cy); ctx.rotate(remainsRotation(t) * Math.PI / 180);
          ctx.scale(flip === 'horizontal' || flip === 'both' ? -1 : 1, flip === 'vertical' || flip === 'both' ? -1 : 1);
          ctx.drawImage(remains, -size / 2, -size / 2, size, size); ctx.restore();
        } else {
          ctx.fillStyle = '#d7c9ad'; ctx.font = `${Math.max(12, r)}px sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('☠', cx, cy);
        }
        if (partial) {
          ctx.globalAlpha = 1; ctx.font = `700 ${Math.max(9, Math.min(14, g * .22))}px sans-serif`;
          ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.fillText('?', cx, cy + r);
        }
        // Мастер видит пометку скрытого токена, но сами кости остаются непрозрачными.
        if (t.hidden && !opts.asPlayer) {
          ctx.font = `700 ${Math.max(10, Math.min(16, g * .24))}px sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = '#f0c27b'; ctx.fillText('◌', cx, cy - r * .8);
        }
        if (selected) {
          ctx.globalAlpha = 1; ctx.strokeStyle = '#f0c27b'; ctx.lineWidth = Math.max(2, g * .05);
          ctx.setLineDash([Math.max(3, g * .12), Math.max(2, g * .08)]);
          tokenPath(ctx, shape, cx, cy, r + Math.max(3, g * .1)); ctx.stroke(); ctx.setLineDash([]);
        }
        ctx.restore();
        continue;
      }
      const artR = specialFramePortraitRadius(t, r);
      // тень
      ctx.fillStyle = 'rgba(0,0,0,.45)';
      tokenPath(ctx, shape, cx, cy + artR * .12, artR); ctx.fill();
      // тело
      const img = tokenImage(t);
      ctx.save();
      tokenPath(ctx, shape, cx, cy, artR); ctx.clip();
      if (tokenIsInvisible(t)) ctx.globalAlpha = 0.40;
      if (img) {
        ctx.translate(cx, cy);
        ctx.rotate(((Number(t.rotation)||0) + (tokenIsProne(t) ? 90 : 0)) * Math.PI / 180);
        ctx.scale(t.flipX ? -1 : 1, t.flipY ? -1 : 1);
        const s = (artR * 2) / Math.min(img.width, img.height) * (t.imgScale || 1);
        ctx.drawImage(img, -img.width * s / 2, -img.height * s / 2, img.width * s, img.height * s);
      } else {
        if (t.type === 'player') {
          const pi = tokenPortrait(t);
          if (pi) { ctx.save();ctx.translate(cx,cy);ctx.rotate(((Number(t.rotation)||0)+(tokenIsProne(t)?90:0))*Math.PI/180);ctx.drawImage(pi,-artR,-artR,artR*2,artR*2);ctx.restore(); }
          else { ctx.fillStyle = t.color || '#d99b4a'; ctx.fillRect(cx - artR, cy - artR, artR * 2, artR * 2); }
        } else {
          const grad = ctx.createLinearGradient(cx - artR, cy - artR, cx + artR, cy + artR);
          grad.addColorStop(0, t.color || '#d99b4a');
          grad.addColorStop(1, shade(t.color || '#d99b4a'));
          ctx.fillStyle = grad; ctx.fillRect(cx - artR, cy - artR, artR * 2, artR * 2);
        }
      }
      ctx.restore();
      // Видимые изменения на самом портрете дополняют живые эффекты вокруг рамки.
      const states=tokenConditions(t);
      if(states.includes('Окаменел') || states.includes('Ослеплён')) {
        ctx.save();tokenPath(ctx,shape,cx,cy,artR);ctx.clip();
        if(states.includes('Окаменел')){ctx.fillStyle='rgba(119,125,128,.48)';ctx.fillRect(cx-artR,cy-artR,artR*2,artR*2);}
        if(states.includes('Ослеплён')){ctx.translate(cx,cy);ctx.rotate(-.08);ctx.fillStyle='rgba(12,10,16,.76)';ctx.fillRect(-artR,-artR*.31,artR*2,artR*.30);ctx.strokeStyle='rgba(240,227,200,.6)';ctx.lineWidth=Math.max(1,r*.025);ctx.beginPath();ctx.moveTo(-artR,-artR*.16);ctx.lineTo(artR,-artR*.16);ctx.stroke();}
        ctx.restore();
      }
      let hasSpecialFrame = false;
      if (t.specialFrame && t.specialFrame !== 'none') {
        ctx.save();
        if (sight?.length) clipToSight(gx, gy, g, sight, doc);
        hasSpecialFrame = drawSpecialFrame(ctx, t, cx, cy, r, paint);
        ctx.restore();
      }
      // Keep the normal frame only as a fallback while the art loads or fails.
      if (!hasSpecialFrame) tokenFrame(ctx, shape, cx, cy, artR, t.frameColor || t.color || '#b08948', t.frameStyle);
      if (t.dead) {
        ctx.strokeStyle = 'rgba(210,74,58,.85)'; ctx.lineWidth = Math.max(2, g * 0.06);
        ctx.beginPath(); ctx.moveTo(cx - r * 0.6, cy - r * 0.6); ctx.lineTo(cx + r * 0.6, cy + r * 0.6);
        ctx.moveTo(cx + r * 0.6, cy - r * 0.6); ctx.lineTo(cx - r * 0.6, cy + r * 0.6); ctx.stroke();
      }
      if (t.hidden && !opts.asPlayer) {
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = '#000'; tokenPath(ctx, shape, cx, cy, r); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.font = `${Math.max(8, r * 0.5)}px sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(240,194,123,.85)';
        ctx.fillText('◌', cx, cy);
      }
      const visualRadius = r * specialFrameVisualScale(t);
      // имя: у частично видимого токена — «?», чтобы игроки не знали, кто это
      if (g > 22) {
        const label = partial ? '?' : (t.name || '');
        ctx.font = `700 ${Math.max(8, Math.min(13, g * 0.2))}px Nunito, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = 'rgba(10,8,6,.72)';
        const pad = 4, th = Math.max(11, Math.min(15, g * 0.24));
        roundRect(ctx, cx - tw / 2 - pad, cy + visualRadius + 2, tw + pad * 2, th, 4); ctx.fill();
        ctx.fillStyle = t.dead ? 'rgba(200,200,200,.8)' : '#f3e8d6';
        ctx.fillText(label, cx, cy + visualRadius + 2 + th - 3);
        // хп-бар
        if (t.maxHp > 0 && g > 30) {
          const bw = r * 1.7, bh = Math.max(3, g * 0.055);
          const bx = cx - bw / 2, by = cy + visualRadius + th + 4;
          ctx.fillStyle = 'rgba(0,0,0,.55)'; roundRect(ctx, bx, by, bw, bh, bh / 2); ctx.fill();
          const frac = clamp(t.hp / t.maxHp, 0, 1);
          ctx.fillStyle = frac > 0.5 ? '#8fae7d' : frac > 0.25 ? '#d9a44a' : '#c9503c';
          roundRect(ctx, bx, by, bw * frac, bh, bh / 2); ctx.fill();
        }
      }
      if (!partial) drawConditionLabels(ctx,t,cx,cy,visualRadius);
      // обводка выделения
      if (selected) {
        ctx.strokeStyle = '#f0c27b';
        ctx.lineWidth = Math.max(2, g * 0.05);
        ctx.setLineDash([Math.max(3, g * 0.12), Math.max(2, g * 0.08)]);
        tokenPath(ctx, shape, cx, cy, visualRadius + Math.max(3, g * 0.1)); ctx.stroke();
        ctx.setLineDash([]);
      }
      // подсветка текущего хода
      if (opts.currentTurn && t.name && opts.currentTurn === t.name) {
        ctx.strokeStyle = 'rgba(240,194,123,.9)';
        ctx.lineWidth = Math.max(2.5, g * 0.075);
        ctx.beginPath(); ctx.arc(cx, cy, r + Math.max(2, g * 0.07), 0, 7); ctx.stroke();
      }
      ctx.restore();
    }
  }

  const portraitCache = new Map();
  function tokenPortrait(t) {
    if (!t.name) return null;
    if (portraitCache.has(t.name)) return portraitCache.get(t.name);
    const img = new Image();
    img.src = portraitDataURL(t.name, { kind: t.type });
    portraitCache.set(t.name, img.complete ? img : null);
    img.onload = () => { portraitCache.set(t.name, img); paint(); };
    return null;
  }

  function collectLights(doc) {
    const list = [];
    for (const t of doc.tokens) {
      if (t.hidden) continue;
      if (t.lightOn) list.push({ x: t.x + t.cells / 2, y: t.y + t.cells / 2, ft: t.lightFt || 30, color: t.lightColor || '#ffd79b' });
      if (t.auraOn) { /* аура не свет */ }
    }
    for (const l of doc.lights || []) {
      if (l.hidden) continue;
      list.push({ x: l.x, y: l.y, ft: l.ft || 20, color: l.color || '#ffd79b', intensity: l.intensity });
    }
    return list;
  }

  // ---------- туман ----------
  function docFog(doc, visOverride) {
    if (!doc.fogOn) return null;
    if (!doc.visionMode) return doc.fog || {}; // маска открытого тумана
    // В режиме зрения рисуем непрерывные круги, даже если explored ещё пуст:
    // раньше туман «включался» только после первого пересчёта клеток.
    return visOverride || new Map();
  }

  function drawFogLayer(doc, gx, gy, g, fog, sight, width, height, dpr, master) {
    if (!fog) return;
    if (master || fog instanceof Map || sight.length) {
      // destination-out должен вырезать лишь туман, а не фон, рисунки или токены.
      fogCanvas ||= document.createElement('canvas');
      if (fogCanvas.width !== width) fogCanvas.width = width;
      if (fogCanvas.height !== height) fogCanvas.height = height;
      const mainCtx = ctx;
      ctx = fogCanvas.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.scale(dpr, dpr);
      try { drawFog(doc, gx, gy, g, fog); }
      finally { ctx = mainCtx; }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (master) ctx.globalAlpha = 0.45;
      ctx.drawImage(fogCanvas, 0, 0);
      ctx.restore();
    } else drawFog(doc, gx, gy, g, fog);
  }

  function drawFog(doc, gx, gy, g, fog) {
    const cols = doc.cols, rows = doc.rows;
    ctx.save();
    if (fog instanceof Map) {
      // ВИДИМОСТЬ ПО ЛЮДЯМ: тьма сплошным слоем, из неё вырезаются круги зрения.
      // Круги непрерывные (со стенами) — край ровный, а не «лесенкой» по клеткам.
      const W2 = cols * g, H2 = rows * g;
      ctx.fillStyle = 'rgba(8,6,5,.94)';
      ctx.fillRect(gx(0) - g, gy(0) - g, W2 + g * 2, H2 + g * 2);
      const seen = new Map();          // что уже открывали раньше — рисуем полупрозрачным
      if (doc.explored) for (const k of Object.keys(doc.explored)) seen.set(k, true);
      if (seen.size) {
        ctx.save();
        ctx.globalAlpha = 0.55;
        for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
          if (!seen.has(keyOf(c, r))) continue;
          ctx.fillStyle = 'rgba(8,6,5,.92)';
          ctx.fillRect(gx(c), gy(r), g + 0.6, g + 0.6);
        }
        ctx.restore();
      }
    } else if (fog && typeof fog === 'object') {
      // ручная маска: {fog: {клетка: true}} — открытые клетки
      for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
        const hidden = !doc.fog?.[keyOf(c, r)];
        if (!hidden) continue;
        const wasSeen = doc.explored?.[keyOf(c, r)];
        ctx.fillStyle = wasSeen && opts.asPlayer ? 'rgba(8,6,5,.62)' : 'rgba(8,6,5,.94)';
        ctx.fillRect(gx(c), gy(r), g + 0.6, g + 0.6);
      }
    }
    if (fog instanceof Map || (fog && state.sight?.length)) {
      // вырезаем освещённые/видимые области
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      const sight = state.sight || [];
      for (const sn of sight) {
        const sc = sightToScreen([sn], gx, gy, g)[0];
        // Сглаживание только у самой кромки, не по всей области зрения.
        const feather = Math.min(2, sc.sr);
        const grad = ctx.createRadialGradient(sc.sx, sc.sy, Math.max(0, sc.sr - feather), sc.sx, sc.sy, sc.sr);
        grad.addColorStop(0, 'rgba(0,0,0,1)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();          // каждый круг — свой путь, иначе вырезы склеиваются
        ctx.moveTo(sc.pts[0].x, sc.pts[0].y);
        for (let i = 1; i < sc.pts.length; i++) ctx.lineTo(sc.pts[i].x, sc.pts[i].y);
        ctx.closePath();
        ctx.fill('nonzero');
      }
      ctx.restore();
    }
    ctx.restore();
    // сетка поверх тумана
    if (doc.gridVisible && g > 6) {
      ctx.save();
      if (doc.dungeon?.cells?.length) { ctx.beginPath(); for (const [x,y] of doc.dungeon.cells) ctx.rect(gx(x), gy(y), g, g); ctx.clip(); }
      ctx.strokeStyle = 'rgba(240,194,123,0.07)';
      ctx.beginPath();
      for (let c = 0; c <= cols; c++) { const x = gx(c); ctx.moveTo(x, gy(0)); ctx.lineTo(x, gy(rows)); }
      for (let r = 0; r <= rows; r++) { const y = gy(r); ctx.moveTo(gx(0), y); ctx.lineTo(gx(cols), y); }
      ctx.stroke();
      ctx.restore();
    }
  }

  // ---------- вспомогательные ----------
  function hexA(hex, a) {
    try {
      const h = hex.replace('#', '');
      const v = h.length === 3 ? h.split('').map(x => x + x).join('') : h;
      const r = parseInt(v.slice(0, 2), 16), g2 = parseInt(v.slice(2, 4), 16), b = parseInt(v.slice(4, 6), 16);
      return `rgba(${r},${g2},${b},${a})`;
    } catch { return `rgba(240,194,123,${a})`; }
  }
  function shade(hex) {
    try {
      const h = hex.replace('#', '');
      const v = h.length === 3 ? h.split('').map(x => x + x).join('') : h;
      const r = Math.max(0, parseInt(v.slice(0, 2), 16) - 55);
      const g2 = Math.max(0, parseInt(v.slice(2, 4), 16) - 55);
      const b = Math.max(0, parseInt(v.slice(4, 6), 16) - 55);
      return `rgb(${r},${g2},${b})`;
    } catch { return hex; }
  }
  function roundRect(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  resize();
  loadBg();
  paint();

  return {
    state, paint, resize, loadBg,
    playSharedEffect(payload) {
      const data=sanitizeMapEffect(payload);if(!data || data.mapId!==state.doc?.id || destroyed)return false;
      if(data.kind==='range-clear'){sharedRange=null;paint();return true;}
      if(data.kind==='range'){sharedRange=data;paint();return true;}
      if(data.kind==='preview-clear'){sharedPreview=null;paint();return true;}
      if(data.kind==='preview'){sharedPreview=data;paint();return true;}
      sharedPreview=null;cancelAnimationFrame(sharedFrame);
      const reduce=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      sharedEffect={payload:data,start:Date.now(),duration:reduce?350:data.kind==='teleport'?TELEPORT_DURATION:actionEffectDuration(data.effect)};
      const frame=()=>{if(!sharedEffect||destroyed)return;if(Date.now()-sharedEffect.start>=sharedEffect.duration){sharedEffect=null;paint();return;}paint();sharedFrame=requestAnimationFrame(frame);};frame();return true;
    },
    setDoc(doc) {
      if(state.doc?.id!==doc?.id){sharedPreview=null;sharedRange=null;}
      state.doc = doc;
      baseKey='';visionWallKey='';sightCacheKey='';
      state.sel = null;
      state.tokenImages.clear();
      loadBg();
      paint();
    },
    setSel(sel) { state.sel = sel; paint(); },
    setHover(h) { state.hover = h; },
    destroy() { destroyed = true; gifPlayers.clear(); baseCanvas=null; fogCanvas=null; visionWallsCache=[]; sightCache=[]; if(sharedFrame)cancelAnimationFrame(sharedFrame);sharedEffect=null;sharedRange=null; if (animationTimer) clearTimeout(animationTimer); animationTimer = null; ro.disconnect(); },
    tokenImage, portraitCache,
  };
}

// ============================================================
// редактор карты (мастер)
// ============================================================

export const MAP_MODES = [
  {id:'play',label:'Игра',description:'Токены, туман, измерения и действия во время игры'},
  {id:'setup',label:'Настройка карты',description:'Фон, размеры и сетка'},
  {id:'edit',label:'Редактирование',description:'Объекты, стены и свет'},
  {id:'dungeon',label:'Подземелье',description:'Комнаты и проходы'},
];
let lastMapMode='play';
export function mapToolAllowed(mode,tool) {
  if(['select','pan','ruler'].includes(tool))return true;
  return ({play:['token','fog','template','pin','draw','erase-drawing'],setup:[],edit:['prop','wall','door','window','light'],dungeon:['room','dungeon-area','dungeon-exit']}[mode] || []).includes(tool);
}
export function mapCanEditSelection(mode,type) {
  return type==='token' ? mode==='play' : type==='prop' ? mode==='play'||mode==='edit' : type==='template'||type==='pin' ? mode==='play' : mode==='edit';
}

export function renderMap(view, header) {
  const c = App.c;
  view.classList.add('no-scroll');
  let map = c.map(header._mapId) || c.activeMap;
  const v = { ox: 0, oy: 0, zoom: 1, gridSize: map.gridSize || 64, doc: map, fitted: false };

  const canvas = el('canvas');
  const wrap = el('div', { class: 'map-canvas-wrap' }, canvas);
  const panel = el('aside', { class: 'map-panel' });
  const stage = el('div', { class: 'map-stage' }, wrap, panel);
  // лента управления должна лежать полосой НАД картой, а не колонкой слева:
  // .map-stage — горизонтальный флекс (холст + панель), внутрь её класть нельзя
  const page = el('div', { class: 'map-page' });
  view.replaceChildren(page);
  view.classList.remove('no-scroll');

  // ---------- HUD ----------
  const zoomLabel = el('span', { class: 'zoomval' }, '100%');
  const hud = el('div', { class: 'map-hud' });
  const info = el('div', { class: 'map-info' });
  // панель подсказки: что делает выбранный инструмент и его горячая клавиша
  const hintBar = el('div', { class: 'map-hintbar' });
  // лента управления над картой: сетка, привязка, режимы видимости
  const ribbon = el('div', { class: 'map-ribbon' });
  const monitorFrame = el('iframe', { class: 'map-player-monitor-frame', title: 'Предпросмотр экрана игроков', src: location.href.split('#')[0] + '#/player?preview=1', tabindex: '-1' });
  const monitorBody = el('div', { class: 'map-player-monitor-body' }, monitorFrame);
  const pauseButton = el('button', { type: 'button', class: 'btn xs', onclick: () => setProjectionPause({ paused: !projectionPause().paused }) });
  const monitor = el('section', { class: 'map-player-monitor collapsed', 'aria-label': 'Предпросмотр экрана игроков' },
    el('div', { class: 'map-player-monitor-head' }, el('strong', {}, 'Вид игроков'), el('span', { class: 'spacer' }),
      el('button', { class: 'btn xs ghost', title: 'Свернуть предпросмотр', 'aria-label': 'Свернуть предпросмотр', onclick: () => { monitor.classList.toggle('collapsed'); } }, '−')),
    monitorBody,
    el('div', { class: 'map-player-monitor-actions' }, pauseButton,
      el('button', { class: 'btn xs', onclick: openProjectionWindow }, 'Второй экран'),
      el('button', { class: 'btn xs ghost', onclick: openProjectionPauseSettings, title: 'Настроить экран ожидания', 'aria-label': 'Настроить экран ожидания' }, '⚙')));
  const refreshPause = () => { const paused = projectionPause().paused; pauseButton.textContent = paused ? 'Продолжить' : 'Стоп'; pauseButton.classList.toggle('primary', paused); monitor.classList.toggle('paused', paused); };
  const offProjectionPause = bus.on('projection:pause', refreshPause);
  refreshPause();
  wrap.append(info, hud, hintBar, monitor);
  page.append(ribbon, stage);   // сверху лента, под ней карта с панелью
  ribbon._refresh = () => {
    const modeButtons=el('div',{class:'map-modebar','aria-label':'Режим работы с картой'},...MAP_MODES.map(m=>el('button',{
      type:'button',class:'map-mode-button'+(S.mode===m.id?' on':''),title:m.description,'aria-pressed':String(S.mode===m.id),onclick:()=>setMode(m.id),
    },m.label)));
    const common=[el('button',{class:'btn sm'+(S.tool==='select'?' on':''),title:'Выбирать и перемещать',onclick:()=>{setTool('select');ribbon._refresh();}},icon('target'),'Выбрать')];
    const actions=S.mode==='setup' ? [
      btn('Новая локация',{icon:'plus',size:'sm',onClick:addLocation}),
      btn('Фон и размер карты',{icon:'image',size:'sm',onClick:()=>openMapSettings(map)}),
      btn('Ручная настройка клеток',{icon:'grid',size:'sm',onClick:()=>openManualGridFit(map)}),
      el('button',{class:'btn sm ghost'+(map.gridVisible?' on':''),title:'Сетка (G)',onclick:()=>{map.gridVisible=!map.gridVisible;scheduleSave();renderer.paint();ribbon._refresh();}},icon('grid'),'Сетка'),
      el('button',{class:'btn sm ghost'+(map.snap?' on':''),title:'Привязка к клеткам',onclick:()=>{map.snap=!map.snap;scheduleSave();ribbon._refresh();}},icon('target'),'Привязка'),
    ] : S.mode==='edit' ? [
      el('button',{class:'btn sm'+(S.tool==='prop'?' on':''),title:'Добавить объект',onclick:()=>setTool('prop')},icon('chest'),'Добавить объект'),
      el('button',{class:'btn sm'+(S.tool==='wall'?' on':''),title:'Стена',onclick:()=>setTool('wall')},icon('wall'),'Стена'),
      el('label',{class:'check'},el('input',{type:'checkbox',checked:!!map.wallSnap,'aria-label':'Привязка стен к сетке',onchange:e=>{map.wallSnap=e.target.checked;scheduleSave();}}),'Стены к сетке'),
      el('label',{class:'check'},el('input',{type:'checkbox',checked:!!map.wallJoin,'aria-label':'Привязка к концам стен',onchange:e=>{map.wallJoin=e.target.checked;scheduleSave();}}),'Стыковать стены'),
      el('button',{class:'btn sm'+(S.tool==='door'?' on':''),title:'Дверь',onclick:()=>setTool('door')},icon('door'),'Дверь'),
      el('button',{class:'btn sm'+(S.tool==='light'?' on':''),title:'Источник света',onclick:()=>setTool('light')},icon('sun'),'Свет'),
      el('button',{class:'btn sm ghost',title:'Убрать выбранный объект',disabled:!S.sel || !mapCanEditSelection(S.mode,S.sel.type),onclick:deleteSelected},icon('trash'),'Убрать'),
    ] : S.mode==='dungeon' ? [
      el('button',{class:'btn sm ghost dungeon-create',title:'Создать модульное подземелье','aria-label':'Создать модульное подземелье',onclick:openDungeonStart},icon('layers'),'Новое подземелье'),
      btn('Комната',{icon:'layers',size:'sm',onClick:drawRoom}),
      ...(map.dungeon ? [
        btn('Настройки генератора',{icon:'settings',size:'sm',onClick:()=>openDungeonSettings(dungeonSettings(map.dungeon.settings),value=>{map.dungeon.settings=value;c.saveMaps();toast('Настройки генератора сохранены');})}),
        el('button',{class:'btn sm ghost'+(map.dungeon.generationMode!==false?' on':''),'aria-pressed':String(map.dungeon.generationMode!==false),'aria-label':'Режим генерации подземелья',onclick:()=>{map.dungeon.generationMode=map.dungeon.generationMode===false;roomDraft=null;setTool('select');scheduleSave();renderer.paint();ribbon._refresh();}},map.dungeon.generationMode!==false?'Проходы: вкл.':'Проходы: выкл.'),
        ...(map.dungeon.generationMode!==false ? [
          el('button',{class:'btn sm'+(S.tool==='dungeon-area'?' on':''),'aria-label':'Случайная комната в области',onclick:()=>{roomDraft=null;setTool('dungeon-area');}},'Комната в области'),
          el('button',{class:'btn sm'+(S.tool==='dungeon-exit'?' on':''),'aria-label':'Добавить проход вручную',onclick:()=>setTool('dungeon-exit')},'Добавить проход'),
          btn('Проходы',{size:'sm',onClick:openDungeonExits}),
          el('button',{class:'btn sm ghost','aria-label':'Случайно расширить подземелье',onclick:autoDungeon},icon('sparkles'),'Случайно добавить'),
        ] : []),
      ] : []),
    ] : [
      el('button',{class:'btn sm'+(S.tool==='draw'?' on':''),'aria-label':'Рисовать на карте',onclick:()=>{setTool('draw');ribbon._refresh();}},'Рисовать'),
      el('button',{class:'btn sm'+(S.tool==='erase-drawing'?' on':''),'aria-label':'Ластик рисунков карты',onclick:()=>{setTool('erase-drawing');ribbon._refresh();}},'Ластик'),
      ...(S.tool==='draw'?[el('label',{class:'tiny'},'Цвет ',el('input',{type:'color',value:S.drawColor,'aria-label':'Цвет линии карты',oninput:e=>{S.drawColor=e.target.value;}})),el('label',{class:'tiny'},'Толщина ',el('input',{type:'range',min:'2',max:'40',value:String(Math.round(S.drawWidth*100)),'aria-label':'Толщина линии карты',oninput:e=>{S.drawWidth=Number(e.target.value)/100;}}))]:[]),
      btn('Действие: магия / атака',{icon:'sparkles',size:'sm',onClick:()=>pickActionCaster(false)}),
      btn('Книга заклинаний',{icon:'book',size:'sm',onClick:()=>pickActionCaster(true)}),
      ...(S.pickCaster?[btn('Отменить выбор исполнителя',{size:'sm',onClick:cancelCasterPick})]:[]),
      btn(S.multiSelect?'Готово выделять':'Выделить несколько',{size:'sm',cls:S.multiSelect?'primary':'',onClick:()=>{S.multiSelect=!S.multiSelect;ribbon._refresh();renderer.paint();}}),
      btn('Группы',{size:'sm',onClick:openTokenGroups}),
      ...(S.selectedTokens.size?[btn(`Снять выделение (${S.selectedTokens.size})`,{size:'sm',onClick:()=>{S.selectedTokens.clear();S.multiSelect=false;ribbon._refresh();renderer.paint();}})]:[]),
      ...(S.action ? [...(S.action.ready?[btn('Запустить анимацию',{size:'sm',cls:'primary',onClick:launchMapAction}),btn('Изменить выбор',{size:'sm',onClick:()=>{clearActionPreview();S.action.ready=false;S.action.area=null;refreshActionHint();ribbon._refresh();renderer.paint();}})]:S.action.mode==='target'?[...(S.action.missileCount?[btn('Убрать последнюю стрелу',{size:'sm',onClick:()=>{S.action.targets.pop();refreshActionHint();ribbon._refresh();renderer.paint();}})]:[]),btn('Показать контур',{size:'sm',cls:'primary',onClick:finishMapAction})]:[]),btn('Отменить действие',{size:'sm',onClick:cancelMapAction})] : []),
      el('button',{class:'btn sm'+(S.tool==='token'?' on':''),title:'Добавить героя, НПС или существо из базы',onclick:()=>setTool('token')},icon('plus'),'Добавить существо'),
      el('button',{class:'btn sm ghost',title:'Убрать выбранное с карты',disabled:!S.sel || !mapCanEditSelection(S.mode,S.sel.type),onclick:deleteSelected},icon('trash'),'Убрать'),
      el('button',{class:'btn sm ghost'+(map.fogOn?' on':''),title:'Туман войны',onclick:()=>{map.fogOn=!map.fogOn;scheduleSave();recomputeVis();renderer.paint();refreshPanel();emitPlayerThrottled();}},icon(map.fogOn?'fog':'eye'),'Туман'),
      el('button',{class:'btn sm ghost'+(map.visionMode?' on':''),title:'Зрение по свету',onclick:()=>{map.visionMode=!map.visionMode;map.fogOn=true;scheduleSave();recomputeVis();renderer.paint();refreshPanel();}},icon('sun'),'Зрение по свету'),
    ];
    ribbon.replaceChildren(modeButtons,el('div',{class:'rtools'},...common,...actions,el('button',{class:'btn sm ghost',title:'Как видят игроки',onclick:()=>monitor.classList.toggle('collapsed')},icon('eye'),'Как видят игроки')));
    hud.querySelectorAll('[data-tool]').forEach(b=>{b.disabled=!mapToolAllowed(S.mode,b.dataset.tool);});
  };

  // ---------- состояние ----------
  // черновик «комнаты» объявлен до первого кадра: paint() трогает его в оверлее
  let roomDraft = null;
  const S = {
    mode: lastMapMode,
    tool: 'select',
    sel: null,       // {type:'token'|'prop'|'template'|'wall'|'light', id}
    drag: null,
    pan: null,
    wallDraft: null,
    ruler: null,
    handler: null,
    drawColor:'#ffcf67', drawWidth:0.08, drawingDrag:null,
    fogBrush: 1,
    brushMode: 'reveal', // reveal | hide
    vis: null,
    showPanel: window.innerWidth > 1180,
    panelGroups: {}, propGroup: 'storage', propSearch: '', propType: 'auto',
    action:null, actionEffect:null, actionFrame:0, pickCaster:null, multiSelect:false, selectedTokens:new Set(),
  };

  const renderer = createMapRenderer(canvas, {
    doc: map,
    view: v, master: true,
    isActionAnimating:()=>!!S.actionEffect,
    suppressToken:t=>{const a=S.actionEffect;if(!a?.teleport || a.effect.tokenId!==t.id)return false;const p=(Date.now()-a.start)/a.duration;return p>=.22&&p<.78;},
    drawOverlay: (ctx, o) => drawEditorOverlay(ctx, o),
  });

  function setMap(next) {
    if (S.tool==='dungeon-exit' || S.tool==='dungeon-area') { roomDraft=null; setTool('select'); }
    cancelCasterPick();cancelMapAction();cancelActionAnimation();S.selectedTokens.clear();S.multiSelect=false;S.sel=null;renderer.setSel(null);S.drag=null;roomDraft=null;
    map = next;
    v.doc = next;
    v.fitted = false;
    S.handler?.(null);
    renderer.setDoc(next);
    fit();
    refreshHud();
    refreshPanel();
    refreshInfo();
    ribbon._refresh();
    bus.emit('map:changed', map);
  }

  // ---------- видимость ----------
  // Рисуется непрерывно по кругам зрения на каждом кадре (см. sightPolygons),
  // поэтому пересчёт при движении не нужен: достаточно перерисовать.
  // Здесь остаётся только память об уже открытых клетках (для «исследовано»).
  /** Запомнить открытые клетки по текущим кругам зрения (рисует paint). */
  function rememberSeen() {
    if (!map.visionMode || !map.fogOn) { S.vis = null; return; }
    // Круги зрения уже посчитаны в renderer.paint() (state.sight) — берём их,
    // а не строим заново. Здесь только «какие клетки мы уже видели».
    const sight = renderer.state.sight || [];
    const seen = new Map();
    for (const s of sight) {
      const minX = Math.max(0, Math.floor(s.x - s.radius));
      const maxX = Math.min(map.cols - 1, Math.ceil(s.x + s.radius));
      const minY = Math.max(0, Math.floor(s.y - s.radius));
      const maxY = Math.min(map.rows - 1, Math.ceil(s.y + s.radius));
      for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) {
        if (seesPoint(s, x + 0.5, y + 0.5)) seen.set(keyOf(x, y), true);
      }
    }
    renderer.state.lastVis = seen.size ? seen : null;
    let changed = false;
    seen.forEach((_, k) => {
      map.explored = map.explored || {};
      if (!map.explored[k]) { map.explored[k] = true; changed = true; }
    });
    if (changed) scheduleSave();
  }
  const recomputeVis = debounce(() => { rememberSeen(); renderer.paint(); refreshInfo(); }, 60);

  /**
   * Полная перерисовка «сразу», без ожидания debounce: перерисовать круги,
   * запомнить открытые клетки. Зовётся при перетаскивании токена и при
   * смене его света/зрения — на экране и у игроков всё меняется мгновенно.
   */
  function refreshSightNow() {
    renderer.paint();
    rememberSeen();
    refreshInfo();
  }

  function drawEditorOverlay(ctx, o) {
    const { gridX, gridY, g } = o;
    for(const t of map.tokens)if(S.selectedTokens.has(t.id)){const p=tokenCenter(t);ctx.save();ctx.beginPath();ctx.arc(gridX(p.x),gridY(p.y),g*(t.cells||1)*.61,0,Math.PI*2);ctx.strokeStyle='#68e3de';ctx.lineWidth=Math.max(2,g*.06);ctx.setLineDash([g*.12,g*.08]);ctx.stroke();ctx.restore();}
    if (S.action) {
      const a=S.action, color=EFFECT_TYPES.find(t=>t.id===a.effect)?.color || '#b8a3ff';
      const actor=map.tokens.find(t=>t.id===a.actorId);if(actor&&a.castRange!=null)drawCastRange(ctx,tokenCenter(actor),a.castRange,gridX,gridY,g);
      for(const id of a.targets) { const t=actionTarget(id); if(!t)continue; const p=tokenCenter(t);ctx.save();ctx.strokeStyle=color;ctx.lineWidth=Math.max(2,g*.08);ctx.beginPath();ctx.arc(gridX(p.x),gridY(p.y),g*(t.cells||1)*.6,0,7);ctx.stroke();ctx.restore(); }
      if(a.mode==='teleport' && a.hover){const t=map.tokens.find(t=>t.id===a.actorId);if(t){ctx.save();ctx.strokeStyle='#bca5ff';ctx.lineWidth=2;ctx.setLineDash([5,4]);const offset=t.cells<1?(1-t.cells)/2:0;ctx.strokeRect(gridX(Math.floor(a.hover.x)+offset),gridY(Math.floor(a.hover.y)+offset),g*t.cells,g*t.cells);ctx.restore();}}
      if(a.mode==='area' && (a.area||a.hover)){const area=a.area||actionArea(a,a.hover);ctx.save();traceActionArea(ctx,area,gridX,gridY,g);ctx.fillStyle=color;ctx.globalAlpha=.20;ctx.fill();ctx.globalAlpha=.9;ctx.strokeStyle=color;ctx.setLineDash([6,4]);ctx.lineWidth=2;ctx.stroke();ctx.restore();}
    }
    if(S.actionEffect) {const a=S.actionEffect,p=(Date.now()-a.start)/a.duration;if(a.teleport)drawTeleportEffect(ctx,a.effect,p,gridX,gridY,g);else drawActionEffect(ctx,a.effect,p,gridX,gridY,g);}
    if (S.mode === 'play' && S.tool === 'select' && !S.action) for (const effect of map.lingeringEffects || []) {
      const a = effect.area; if (!a) continue;
      ctx.save(); ctx.beginPath(); ctx.arc(gridX(a.x), gridY(a.y), 7, 0, Math.PI * 2);
      ctx.fillStyle = '#f6d590'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#241a11'; ctx.stroke(); ctx.restore();
    }
    if ((S.mode==='edit' || S.mode==='play') && S.sel?.type === 'prop') { const pr=map.props.find(p=>p.id===S.sel.id); if(pr) {ctx.save();ctx.strokeStyle='#ffd987';ctx.lineWidth=2;ctx.setLineDash([5,4]);ctx.strokeRect(gridX(pr.x),gridY(pr.y),g*pr.cells,g*pr.cells);ctx.setLineDash([]);ctx.fillStyle='#ffd987';ctx.fillRect(gridX(pr.x+pr.cells)-5,gridY(pr.y+pr.cells)-5,10,10);ctx.restore();} }
    if (S.mode==='dungeon' && map.dungeon?.exits && map.dungeon.generationMode !== false && S.tool === 'select') {
      for (const e of map.dungeon.exits) {
        const dirs = [[0,-1],[1,0],[0,1],[-1,0]], [dx,dy] = dirs[e.dir];
        const x = gridX(e.x + .5 + dx * .5), y = gridY(e.y + .5 + dy * .5);
        const r = Math.max(10, Math.min(16, g * .26));
        ctx.save(); ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fillStyle = '#d6a64f'; ctx.fill(); ctx.strokeStyle = '#fff0c1'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = '#21190d'; ctx.font = 'bold 19px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('+',x,y); ctx.restore();
      }
    }
    if (roomDraft) {
      const a = roomDraft.a, b = roomDraft.b;
      const x1 = Math.round(Math.min(a.x, b.x)), x2 = Math.round(Math.max(a.x, b.x));
      const y1 = Math.round(Math.min(a.y, b.y)), y2 = Math.round(Math.max(a.y, b.y));
      ctx.save();
      ctx.fillStyle = 'rgba(240,194,123,.12)';
      ctx.fillRect(gridX(x1), gridY(y1), (x2 - x1) * g, (y2 - y1) * g);
      ctx.strokeStyle = '#f0c27b'; ctx.lineWidth = Math.max(2, g * 0.1);
      ctx.setLineDash([Math.max(4, g * 0.16), Math.max(3, g * 0.1)]);
      ctx.strokeRect(gridX(x1), gridY(y1), (x2 - x1) * g, (y2 - y1) * g);
      ctx.restore();
    }
    if(S.mode==='edit' && S.sel?.type==='wall'){
      const w=map.walls.find(x=>x.id===S.sel.id);
      if(w){const x1=gridX(w.x1),y1=gridY(w.y1),x2=gridX(w.x2),y2=gridY(w.y2),dx=x2-x1,dy=y2-y1,len=Math.hypot(dx,dy)||1;
        ctx.save();ctx.strokeStyle='#f0c27b';ctx.lineWidth=3;ctx.setLineDash([6,4]);ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();ctx.setLineDash([]);
        ctx.fillStyle='#f0c27b';for(const [x,y] of [[x1,y1],[x2,y2]]){ctx.beginPath();ctx.arc(x,y,6,0,Math.PI*2);ctx.fill();}
        if(w.kind==='elevation'){const side=w.visionSide===-1?-1:1;ctx.beginPath();ctx.arc((x1+x2)/2-dy/len*14*side,(y1+y2)/2+dx/len*14*side,5,0,Math.PI*2);ctx.fill();}ctx.restore();}
    }
    // стена в процессе рисования
    if (S.wallDraft) {
      const a = S.wallDraft.a, b = S.wallDraft.b;
      ctx.save();
      ctx.strokeStyle = '#f0c27b'; ctx.lineWidth = Math.max(2, g * 0.1);
      ctx.beginPath(); ctx.moveTo(gridX(a.x), gridY(a.y)); ctx.lineTo(gridX(b.x), gridY(b.y)); ctx.stroke();
      ctx.restore();
    }
    // линейка
    if (S.ruler) {
      const { a, b } = S.ruler;
      const dist = Math.hypot(b.x - a.x, b.y - a.y) * map.feetPerCell;
      ctx.save();
      ctx.strokeStyle = '#f0c27b'; ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.moveTo(gridX(a.x), gridY(a.y)); ctx.lineTo(gridX(b.x), gridY(b.y)); ctx.stroke();
      ctx.setLineDash([]);
      const mx = (gridX(a.x) + gridX(b.x)) / 2, my = (gridY(a.y) + gridY(b.y)) / 2;
      const label = `${Math.round(dist)} фт.`;
      ctx.font = '700 12px Nunito, sans-serif';
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(10,8,6,.85)';
      roundRectCtx(ctx, mx - tw / 2 - 6, my - 20, tw + 12, 18, 6); ctx.fill();
      ctx.fillStyle = '#f0c27b'; ctx.textAlign = 'center';
      ctx.fillText(label, mx, my - 7);
      ctx.beginPath(); ctx.arc(gridX(b.x), gridY(b.y), 3, 0, 7); ctx.fill();
      ctx.restore();
    }
    // подсветка наведения при кисти тумана
    if (S.tool === 'fog' && renderer.state.hover) {
      const h = renderer.state.hover;
      const r = S.fogBrush;
      ctx.save();
      ctx.strokeStyle = S.brushMode === 'reveal' ? '#f0c27b' : '#c9503c';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(gridX(h.x - r), gridY(h.y - r), g * (r * 2 + 1), g * (r * 2 + 1));
      ctx.restore();
    }
  }

  function roundRectCtx(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  // ---------- геометрия экрана ----------
  const cellAt = (e) => {
    const r = canvas.getBoundingClientRect();
    return {
      sx: e.clientX - r.left, sy: e.clientY - r.top,
      x: (e.clientX - r.left - v.ox) / (map.gridSize * v.zoom),
      y: (e.clientY - r.top - v.oy) / (map.gridSize * v.zoom),
    };
  };
  const snapPt = (p) => map.snap ? { x: Math.round(p.x * 2) / 2, y: Math.round(p.y * 2) / 2 } : p;
  const wallPoint = (p,exclude=null) => {
    let pt={x:clamp(p.x,0,map.cols),y:clamp(p.y,0,map.rows)};
    if(map.wallSnap) pt={x:Math.round(pt.x*2)/2,y:Math.round(pt.y*2)/2};
    if(map.wallJoin){let best=.35;for(const w of map.walls)if(w!==exclude)for(const q of [{x:w.x1,y:w.y1},{x:w.x2,y:w.y2}]){const d=Math.hypot(p.x-q.x,p.y-q.y);if(d<best){best=d;pt={...q};}}}
    return pt;
  };
  const propSnaps = pr => pr.snapToGrid ?? (objectKind(pr)==='interactive');
  const tokenSnaps = t => tokenRole(t)==='object' ? t.snapToGrid !== false : !!map.snap;
  const snapTokenPosition = (position, cells) => {const offset=cells<1?(1-cells)/2:0;return Math.round(position-offset)+offset;};

  const cellPt = (p) => ({ x: Math.floor(p.x), y: Math.floor(p.y) });

  function fit() {
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    const pad = 24;
    const bounds = dungeonBounds(map.dungeon);
    const x = bounds ? bounds.x - 2 : 0, y = bounds ? bounds.y - 2 : 0;
    const width = bounds ? bounds.right - bounds.x + 4 : map.cols;
    const height = bounds ? bounds.bottom - bounds.y + 4 : map.rows;
    const zx = (r.width - pad * 2) / (width * map.gridSize);
    const zy = (r.height - pad * 2) / (height * map.gridSize);
    v.zoom = clamp(Math.min(zx, zy), 0.15, 4);
    v.ox = (r.width - width * map.gridSize * v.zoom) / 2 - x * map.gridSize * v.zoom;
    v.oy = (r.height - height * map.gridSize * v.zoom) / 2 - y * map.gridSize * v.zoom;
    v.fitted = true;
    renderer.paint();
    refreshHud();
  }

  function zoomAt(factor, sx, sy) {
    const before = { x: (sx - v.ox) / v.zoom, y: (sy - v.oy) / v.zoom };
    v.zoom = clamp(v.zoom * factor, 0.1, 6);
    v.ox = sx - before.x * v.zoom;
    v.oy = sy - before.y * v.zoom;
    v.fitted = false;     // масштаб выбран вручную — не сбрасываем при ресайзе
    renderer.paint();
    refreshHud();
  }

  // ---------- сохранение ----------
  const saveLater = debounce(() => { c.saveMaps(); emitPlayer(); }, 380);
  function scheduleSave() { saveLater(); refreshPanel(); }
  function saveNow() { saveLater.flush(); }
  function emitPlayer() { bus.emit('map:changed', map); }
  // игрокам — не чаще 250 мс: при перетаскивании позиция уходит почти сразу
  const emitPlayerThrottled = throttle(() => emitPlayer(), 100);

  // Действия не рассчитывают правила за мастера: выбор цели, спасброски,
  // сопротивления, высота и закрытие препятствиями подтверждаются вручную.
  function cancelCasterPick() {
    if(!S.pickCaster)return;
    S.pickCaster=null;setTool('select');ribbon._refresh();renderer.paint();
  }
  function pickActionCaster(showBook) {
    if(S.mode!=='play'||S.actionEffect)return;
    if(!map.tokens.some(t=>tokenRole(t)!=='object')){toast('Сначала добавьте существ на карту.',{type:'warn'});return;}
    if(S.action)cancelMapAction();
    setTool('select');S.pickCaster={showBook};
    hintBar.replaceChildren(el('b',{},'Исполнитель'),el('span',{class:'tx'},'Щёлкните на карте героя, врага или НПС, который совершает действие. Esc — отмена.'));
    ribbon._refresh();renderer.paint();
  }
  function openMapAction(showBook = false, actorId = '') {
    if(S.mode!=='play'||S.actionEffect)return;
    const creatures=map.tokens.filter(t=>tokenRole(t)!=='object');
    if(!creatures.length){toast('Сначала добавьте существ на карту.',{type:'warn'});return;}
    const actorToken=creatures.find(t=>t.id===actorId);if(!actorToken){toast('Исполнитель больше не на карте.',{type:'warn'});return;}
    const caster={value:actorToken.id};
    const kind=select([{value:'magic',label:'Магия'},{value:'attack',label:'Атака'},{value:'teleport',label:'Телепортация'}],'magic',{'aria-label':'Вид действия'});
    const label=input('',{placeholder:'Например, Огненный шар или удар мечом','aria-label':'Название действия'});
    const check=select([{value:'attack',label:'Попадание'},{value:'save',label:'Спасбросок'},{value:'automatic',label:'Без проверки'}],'save',{'aria-label':'Общая проверка действия'});
    const onSave=select([{value:'half',label:'Половина урона'},{value:'none',label:'Без урона'},{value:'full',label:'Полный урон'}],'half',{'aria-label':'Общий урон при успешном спасброске'});
    const sharedDamage=input('',{type:'number',min:0,max:99999,placeholder:'Не задан', 'aria-label':'Общий полный урон'});
    const successRule=field('При успешном спасброске',onSave);
    let checkChosen=false;check.addEventListener('change',()=>{checkChosen=true;successRule.hidden=check.value!=='save';});
    kind.addEventListener('change',()=>{if(!checkChosen)check.value=kind.value==='attack'?'attack':'save';successRule.hidden=check.value!=='save';});
    const mode=select([{value:'target',label:'Одна или несколько целей'},{value:'area',label:'Область на карте'}],'target',{'aria-label':'Выбор действия по цели или области'});
    const shape=select(AREA_SHAPES.map(x=>({value:x.id,label:x.label})),'sphere',{'aria-label':'Форма области'});
    const size=input('20',{type:'number',min:1,max:2000,'aria-label':'Размер области в футах'});
    const width=input('5',{type:'number',min:1,max:500,'aria-label':'Ширина линии в футах'});
    const castRange=input('',{type:'number',min:0.01,max:10000,step:'any',placeholder:'Не ограничена', 'aria-label':'Дальность заклинания в футах'});
    const rangePick=el('input',{type:'checkbox','aria-label':'Задать дальность щелчком на карте'});
    const shareRange=el('input',{type:'checkbox','aria-label':'Показать дальность игрокам'});
    const rangeSettings=el('div',{class:'stack-2'},field('Дальность заклинания, футы',castRange,{hint:'Пусто — без ограничения. Расстояние измеряется от центра исполнителя до центра цели или точки области.'}),el('label',{class:'check'},rangePick,'Задать дальность щелчком на карте'),el('label',{class:'check'},shareRange,'Показать дальность игрокам'));
    const teleportStyle=select(TELEPORT_STYLES.map(x=>({value:x.id,label:x.label})),'mist',{'aria-label':'Анимация телепортации'});
    const effect=select(EFFECT_TYPES.map(x=>({value:x.id,label:x.label})),'fire',{'aria-label':'Анимация и тип эффекта'});
    const attackRange=select([{value:'melee',label:'Ближняя'},{value:'ranged',label:'Дальняя (стрела)'}],'melee',{'aria-label':'Дистанция атаки'});
    const weapon=select([{value:'sword',label:'Меч — рубящий'},{value:'spear',label:'Копьё — колющий'},{value:'hammer',label:'Молот — дробящий'}],'sword',{'aria-label':'Оружие ближней атаки'});
    const weaponAura=select([{value:'',label:'Без эффекта'},...DAMAGE_TYPES.map(x=>({value:x.id,label:x.label}))],'',{'aria-label':'Эффект на оружии'});
    const weaponField=field('Оружие',weapon);
    const attackSettings=el('div',{class:'stack-2'},field('Дистанция атаки',attackRange),weaponField,field('Визуальная аура оружия',weaponAura),el('p',{class:'tiny muted'},'Аура меняет только внешний вид. Тип урона оружия и дополнительные эффекты мастер подтверждает отдельно. Дальность и препятствия не проверяются автоматически.'));
    const splash=el('input',{type:'checkbox','aria-label':'Область вокруг каждой цели'});
    const projectile=select([{value:'auto',label:'Автоматически (без снаряда для конуса и линии)'},{value:'yes',label:'Да'},{value:'no',label:'Нет'}],'auto',{'aria-label':'Показывать снаряд'});
    const lingering=el('input',{type:'checkbox','aria-label':'Оставить эффект в области'});
    const boundary=el('input',{type:'checkbox',checked:true,'aria-label':'Показывать границу области'});
    const lineWidthField=field('Ширина линии, футы',width);
    const areaFields=el('div',{class:'stack-2'},field('Форма',shape),el('div',{class:'grid cols-2'},field('Размер, футы',size),lineWidthField),el('div',{class:'tiny muted'},'Для сферы, цилиндра и эманации — радиус; для куба — сторона; для конуса и линии — длина. Основание конуса равно его длине. Эманация, конус и линия от исполнителя не затрагивают его самого. Высоту, укрытия и точное попадание проверяет мастер.'));
    const splashRow=el('label',{class:'check'},splash,'Дополнительно область вокруг каждой цели');
    const damageSettings=el('div',{class:'stack-2'},field('Общая проверка для целей',check),successRule,field('Полный урон для всех целей (необязательно)',sharedDamage,{hint:'Можно оставить пустым или изменить отдельно для каждого существа.'}));
    const targeting=el('div',{class:'stack-2'},field('Выбор',mode),splashRow,areaFields,field('Визуальный эффект',effect),field('Снаряд',projectile),el('label',{class:'check'},boundary,'Показывать границу области во время анимации'),el('label',{class:'check'},lingering,'Оставить анимированный эффект в области после заклинания'),el('p',{class:'tiny muted'},'Выберите одну или несколько целей; область вокруг них добавляется только при включённой настройке.'));
    const missileCount=input('3',{type:'number',min:3,max:20,step:1,'aria-label':'Количество волшебных стрел'});
    const missileEnabled=el('input',{type:'checkbox','aria-label':'Волшебные стрелы'});
    const missileControls=el('div',{class:'stack-2'},el('label',{class:'check'},missileEnabled,'Волшебные стрелы: распределить снаряды по целям'));
    const missileCountField=field('Количество стрел',missileCount,{hint:'3 стрелы на первом уровне и ещё одна за каждый уровень ячейки выше первого.'});
    const bookSelect=select([],'',{'aria-label':'Книга заклинаний'}),bookDescription=el('p',{class:'tiny muted'});
    const refreshBook=()=>{const previous=bookSelect.value;bookSelect.replaceChildren(el('option',{value:''},'Выберите заклинание'),...BUILTIN_SPELLS.map(x=>el('option',{value:'builtin:'+x.id},x.name)),...(c.meta.quickSpells||[]).map(x=>el('option',{value:'custom:'+x.id},'★ '+x.name)));bookSelect.value=previous;};
    const applySpell=raw=>{const x=spellSettings(raw);kind.value='magic';label.value=x.name;mode.value=x.mode;shape.value=x.shape;size.value=x.size;width.value=x.width;effect.value=x.effect;check.value=x.check;onSave.value=x.pass;castRange.value=x.range||'';projectile.value=x.projectile;missileEnabled.checked=!!x.missiles;missileCount.value=x.missiles||3;splash.checked=x.splash;lingering.checked=x.lingering;boundary.checked=x.boundary;sharedDamage.value=x.damage??'';checkChosen=true;successRule.hidden=check.value!=='save';bookDescription.textContent=x.description||'Проверки и последствия подтверждает мастер.';update();};
    bookSelect.addEventListener('change',()=>{const [type,id]=bookSelect.value.split(':');const raw=type==='builtin'?BUILTIN_SPELLS.find(x=>x.id===id):(c.meta.quickSpells||[]).find(x=>x.id===id);if(raw){applySpell(raw);setEditing(false);}else if(showBook)setEditing(false);});
    const bookActions=el('div',{class:'row tight'},btn('Сохранить настройки в книгу',{size:'sm',onClick:()=>{if(kind.value!=='magic'||!label.value.trim()){toast('Выберите магию и укажите название.',{type:'warn'});return;}if(missileEnabled.checked&&(effect.value!=='force'||mode.value!=='target')){toast('Для волшебных стрел выберите силовое поле и цели.',{type:'warn'});return;}const entry={...spellSettings({name:label.value,mode:mode.value,shape:shape.value,size:size.value,width:width.value,effect:effect.value,range:castRange.value,check:check.value,pass:onSave.value,projectile:projectile.value,missiles:missileEnabled.checked?missileCount.value:0,splash:splash.checked,lingering:lingering.checked,boundary:boundary.checked,damage:sharedDamage.value.trim()===''?null:Number(sharedDamage.value),description:(bookSelect.value.startsWith('builtin:')?BUILTIN_SPELLS:c.meta.quickSpells||[]).find(x=>x.id===bookSelect.value.split(':')[1])?.description||''}),id:bookSelect.value.startsWith('custom:')?bookSelect.value.slice(7):uid('spell_')};const entries=(c.meta.quickSpells ||= []),index=entries.findIndex(x=>x.id===entry.id);if(index<0)entries.push(entry);else entries[index]=entry;c.saveMeta();refreshBook();bookSelect.value='custom:'+entry.id;bookDescription.textContent=entry.description||'Проверки и последствия подтверждает мастер.';toast('Заклинание сохранено в кампании.');}}),
      btn('Удалить своё',{size:'sm',onClick:async()=>{if(!bookSelect.value.startsWith('custom:')){toast('Можно удалить только своё заклинание.',{type:'warn'});return;}const id=bookSelect.value.slice(7);if(!await confirmDialog({title:'Удалить заклинание?',text:'Настройка будет удалена из книги кампании.',ok:'Удалить',danger:true}))return;c.meta.quickSpells=(c.meta.quickSpells||[]).filter(x=>x.id!==id);c.saveMeta();refreshBook();bookDescription.textContent='';}}));
    const editor=el('div',{class:'stack-2','aria-label':'Редактирование заклинания'});
    const editButton=btn('Отредактировать',{size:'sm',onClick:()=>setEditing(editor.hidden)});
    const newButton=btn('Создать своё',{size:'sm',onClick:()=>{bookSelect.value='';kind.value='magic';label.value='';bookDescription.textContent='';setEditing(true);label.focus();}});
    const book=el('details',{open:showBook},el('summary',{},'Книга заклинаний'),el('div',{class:'stack-2'},field('Быстрое заклинание',bookSelect),bookDescription,el('div',{class:'row tight'},editButton,newButton)));
    const setEditing=editing=>{editor.hidden=!editing;editButton.textContent=editing?'Скрыть настройки':'Отредактировать';};
    refreshBook();
    const teleportSettings=el('div',{class:'stack-2'},field('Анимация телепортации',teleportStyle),el('p',{class:'tiny muted'},'Выберите клетку назначения на карте. Переносится выбранный исполнитель.'));
    const update=()=>{const teleport=kind.value==='teleport',attack=kind.value==='attack';damageSettings.hidden=teleport;targeting.hidden=teleport||attack;attackSettings.hidden=!attack;weaponField.hidden=attackRange.value==='ranged';teleportSettings.hidden=!teleport;rangeSettings.hidden=attack;missileControls.hidden=teleport||attack;missileCountField.hidden=teleport||attack||!missileEnabled.checked;splashRow.hidden=mode.value!=='target';areaFields.hidden=mode.value==='target'&&!splash.checked;lineWidthField.hidden=shape.value!=='line';};
    mode.addEventListener('change',update);shape.addEventListener('change',update);splash.addEventListener('change',update);kind.addEventListener('change',update);attackRange.addEventListener('change',update);missileEnabled.addEventListener('change',update);update();
    editor.append(el('div',{class:'grid cols-2'},field('Действие',kind),field('Название',label)),damageSettings,attackSettings,targeting,missileControls,teleportSettings,rangeSettings,bookActions);
    setEditing(!showBook);
    let modal;
    modal=openModal({className:'map-action-modal',title:showBook?'Книга заклинаний':'Действие на карте',sub:showBook?'Выберите заклинание и исполнителя, затем отметьте цель на карте.':'Настройте эффект, затем отметьте цели или точку на карте.',size:'md',
      body:el('div',{class:'stack-2'},book,el('div',{class:'map-action-caster'},el('span',{class:'tiny muted'},'Исполнитель'),el('strong',{},actorToken.name)),missileCountField,editor,el('p',{class:'tiny muted'},'Игроки видят анимации в открытых им областях карты.')),
      foot:[btn('Отмена',{onClick:()=>modal.close()}),btn('Выбрать на карте',{cls:'primary',onClick:()=>{
        if(showBook&&!bookSelect.value&&editor.hidden){toast('Выберите заклинание или создайте своё.',{type:'warn'});return;}
        const actor=map.tokens.find(t=>t.id===caster.value);
        if(!actor){toast('Исполнитель больше не на карте.',{type:'warn'});return;}
        const rangeText=castRange.value.trim(),rangeFeet=rangeText===''?null:Number(rangeText),cellFeet=map.feetPerCell||5;
        if(kind.value!=='attack'&&rangeFeet!=null&&(!Number.isFinite(rangeFeet)||rangeFeet<=0||rangeFeet>10000||rangeFeet/cellFeet>2000)){toast('Укажите положительную дальность не больше 10000 футов и 2000 клеток.',{type:'warn'});return;}
        const rangeOptions={castRange:rangeFeet==null?null:rangeFeet/cellFeet,pickingRange:rangePick.checked,shareRange:shareRange.checked,rangePublished:false};
        if(kind.value==='teleport'){
          if(actor.locked){toast('Сначала снимите закрепление токена.',{type:'warn'});return;}
          modal.close();setTool('select');S.action={actorId:actor.id,mode:'teleport',style:teleportStyle.value,targets:[],hover:null,...rangeOptions};if(!S.action.pickingRange)publishCastRange(S.action);refreshActionHint();ribbon._refresh();renderer.paint();return;
        }
        const n=Number(size.value),w=Number(width.value);
        if(kind.value!=='attack'&&(mode.value==='area'||splash.checked)&&(!Number.isFinite(n)||n<1||n>2000||!Number.isFinite(w)||w<1||w>500)){toast('Укажите корректные размеры области.',{type:'warn'});return;}
        const total=sharedDamage.value.trim();
        if(total!==''&&(!Number.isInteger(Number(total))||Number(total)<0||Number(total)>99999)){toast('Общий урон должен быть целым числом от 0 до 99999.',{type:'warn'});return;}
        if(!map.tokens.some(t=>t.id===caster.value)){toast('Исполнитель больше не на карте.',{type:'warn'});return;}
        const missileNumber=Number(missileCount.value);
        if(kind.value==='magic'&&missileEnabled.checked&&(effect.value!=='force'||mode.value!=='target'||splash.checked||!Number.isInteger(missileNumber)||missileNumber<3||missileNumber>20)){toast('Для стрел выберите цели, силовое поле и от 3 до 20 снарядов без области.',{type:'warn'});return;}
        const selectedWeapon=attackRange.value==='ranged'?'arrow':weapon.value;
        const config={actorId:caster.value,kind:kind.value,checkKind:check.value,passEffect:onSave.value,sharedDamage:total===''?null:Number(total),label:label.value.trim(),mode:kind.value==='attack'?'target':mode.value,shape:shape.value,size:n/(map.feetPerCell||5),width:w/(map.feetPerCell||5),effect:kind.value==='attack'?ATTACK_WEAPONS[selectedWeapon]:effect.value,attack:kind.value==='attack'?{range:attackRange.value,weapon:selectedWeapon,aura:weaponAura.value}:null,splash:kind.value!=='attack'&&splash.checked,projectile:missileEnabled.checked&&kind.value==='magic'||projectile.value==='yes'||(projectile.value==='auto'&&!(mode.value==='area'&&(shape.value==='cone'||shape.value==='line'))),boundary:boundary.checked,lingering:kind.value!=='attack'&&lingering.checked,missileCount:kind.value==='magic'&&missileEnabled.checked?missileNumber:0,targets:[],hover:null,...(kind.value==='attack'?{castRange:null,pickingRange:false,shareRange:false,rangePublished:false}:rangeOptions)};
        modal.close();setTool('select');S.action=config;if(!config.pickingRange)publishCastRange(config);refreshActionHint();ribbon._refresh();renderer.paint();
      }})]});
  }
  function refreshActionHint() {
    if(!S.action)return;
    const a=S.action,rangeInfo=a.castRange==null?'':` Дальность: ${Math.round(a.castRange*(map.feetPerCell||5)*10)/10} футов${a.rangePublished?' (показана игрокам)':''}.`;
    const text=a.pickingRange?'Щёлкните на карте, чтобы задать дальность от центра исполнителя. Затем выберите цель или область. Esc — отмена.':a.ready?'Контур показан игрокам, если область им видна. Обсудите выбор и нажмите «Запустить анимацию» или измените выбор.':a.mode==='teleport'?'Щёлкните клетку, в которую переместится токен. Esc — отмена.':a.mode==='area'?'Наведите на точку и щёлкните, чтобы выбрать область. Для линии и конуса направление идёт от исполнителя. Esc — отмена.':a.missileCount?`Щёлкните цель для каждой стрелы (${a.targets.length} / ${a.missileCount}). Одну цель можно выбрать несколько раз. Затем нажмите «Показать контур». Esc — отмена.`:`Щёлкайте существ, чтобы выбрать одну или несколько целей (${a.targets.length}). Затем нажмите «Показать контур». Esc — отмена.`;
    hintBar.replaceChildren(el('b',{},'Действие'),el('span',{class:'tx'},text+rangeInfo));
  }
  function actionArea(a,p) {
    const actor=map.tokens.find(t=>t.id===a.actorId), origin=actor?tokenCenter(actor):p;
    const directional=a.shape==='line'||a.shape==='cone'||a.shape==='emanation';
    return {shape:a.shape,x:directional?origin.x:p.x,y:directional?origin.y:p.y,angle:Math.atan2(p.y-origin.y,p.x-origin.x),size:a.size,width:a.width};
  }
  function cancelMapAction() {
    if(!S.action)return;
    clearActionPreview();clearCastRange();S.action=null;
    if(S.mode==='play' && S.tool==='select'){
      const t=TOOLS.find(x=>x.tool==='select');
      if(t)hintBar.replaceChildren(el('b',{},t.label),el('span',{class:'hk'},t.key),el('span',{class:'tx'},t.hint));
    }
    ribbon._refresh?.();renderer.paint();
  }
  const actionTarget = id => id.startsWith('prop:') ? map.props.find(p => p.id === id.slice(5) && objectKind(p) === 'interactive') : map.tokens.find(t => t.id === id);
  const actionCandidates = () => [...map.tokens.filter(t => tokenRole(t) !== 'object'), ...map.props.filter(p => objectKind(p) === 'interactive')];
  const targetKey = t => map.props.includes(t) ? 'prop:' + t.id : t.id;
  function selectMapActionPoint(p) {
    const a=S.action;if(!a||a.ready||a.confirming)return;
    if(a.pickingRange){
      const actor=map.tokens.find(t=>t.id===a.actorId);if(!actor){cancelMapAction();return;}
      const source=tokenCenter(actor),distance=Math.hypot(p.x-source.x,p.y-source.y);
      if(distance<.01||distance>2000){toast('Выберите точку дальности от 0 до 2000 клеток.',{type:'warn'});return;}
      a.castRange=distance;a.pickingRange=false;publishCastRange(a);refreshActionHint();ribbon._refresh();renderer.paint();return;
    }
    if(a.mode==='teleport'){startTeleport(a,p);return;}
    if(a.mode==='area'){
      a.area=actionArea(a,p);a.impact=a.shape==='emanation'?{x:a.area.x,y:a.area.y}:p;
      a.targets=tokensInActionArea(a.area,actionCandidates(),{originatorId:a.actorId}).map(targetKey);
      finishMapAction();return;
    }
    const hit=hitTest(p);
    const id=hit?.type==='prop' ? 'prop:'+hit.id : hit?.id, target=id&&actionTarget(id);
    if(!target || (hit.type==='token' && tokenRole(target)==='object')){toast('Выберите существо или интерактивный объект.',{type:'warn'});return;}
    if(a.missileCount){if(a.targets.length>=a.missileCount){toast('Все стрелы распределены. Отмените последнюю, чтобы изменить выбор.',{type:'warn'});return;}a.targets.push(id);}else a.targets=a.targets.includes(id)?a.targets.filter(key=>key!==id):[...a.targets,id];
    refreshActionHint();ribbon._refresh();renderer.paint();
  }
  function publishMapEffect(kind,effect,actor,targets=[]) {
    // Явно скрытые мастером существа остаются секретом; обычный туман
    // ограничивает изображение на стороне игрока, а не отменяет анимацию.
    if (!actor || actor.hidden || targets.some(t => t.hidden)) return;
    const payload=sanitizeMapEffect({mapId:map.id,kind,effect});if(!payload)return;
    const live=liveBus(),msg={type:'map:effect',payload};live.send(msg);live.emit(msg);return true;
  }
  function clearActionPreview(){if(!S.action?.previewPublished)return;S.action.previewPublished=false;const payload={mapId:map.id,kind:'preview-clear'};const live=liveBus(),msg={type:'map:effect',payload};live.send(msg);live.emit(msg);}
  function publishCastRange(action) {
    if(!action?.shareRange||action.castRange==null)return;
    const actor=map.tokens.find(t=>t.id===action.actorId),source=actor&&tokenCenter(actor);
    if(!actor||actor.hidden){toast('Дальность не отправлена игрокам: исполнитель скрыт.',{type:'warn'});return;}
    const payload=sanitizeMapEffect({mapId:map.id,kind:'range',effect:{source,range:action.castRange,tokenId:actor.id}});if(!payload)return;
    const live=liveBus(),msg={type:'map:effect',payload};live.send(msg);live.emit(msg);action.rangePublished=true;
  }
  function clearCastRange(){if(!S.action?.rangePublished)return;S.action.rangePublished=false;const msg={type:'map:effect',payload:{mapId:map.id,kind:'range-clear'}};const live=liveBus();live.send(msg);live.emit(msg);}
  async function confirmCastDistance(action,points) {
    if(action.castRange==null)return true;
    const actor=map.tokens.find(t=>t.id===action.actorId);if(!actor)return false;
    const source=tokenCenter(actor),outside=points.filter(p=>isBeyondCastRange(source,p,action.castRange));
    if(!outside.length)return true;
    const feet=map.feetPerCell||5,max=Math.max(...outside.map(p=>Math.hypot(p.x-source.x,p.y-source.y)))*feet;
    action.confirming=true;
    const ok=await confirmDialog({title:'За пределами дальности',text:`${outside.length>1?'Некоторые цели или точки находятся':'Цель или точка находится'} за пределами дальности: до ${Math.round(max*10)/10} футов при допустимых ${Math.round(action.castRange*feet*10)/10}. Продолжить?`,ok:'Всё равно применить',cancel:'Вернуться к выбору'});
    action.confirming=false;return ok&&S.action===action;
  }
  async function startTeleport(action,p) {
    const token=map.tokens.find(t=>t.id===action.actorId);
    if(!token || token.locked){toast('Токен недоступен или закреплён.',{type:'warn'});cancelMapAction();return;}
    const cells=Number(token.cells)||1, offset=cells<1?(1-cells)/2:0, x=Math.floor(p.x)+offset,y=Math.floor(p.y)+offset;
    if(x<0||y<0||x+cells>map.cols||y+cells>map.rows){toast('Токен должен полностью помещаться на карте.',{type:'warn'});return;}
    const dest={x,y}, effect={tokenId:token.id,source:tokenCenter(token),destination:{x:x+cells/2,y:y+cells/2},cells,style:action.style};
    if(!await confirmCastDistance(action,[effect.destination])||S.action!==action)return;
    cancelMapAction();cancelActionAnimation();
    publishMapEffect('teleport',effect,token);
    const reduce=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    S.actionEffect={effect,start:Date.now(),duration:reduce?350:TELEPORT_DURATION,teleport:true,moved:false};
    const tick=()=>{
      const a=S.actionEffect;if(!a?.teleport)return;
      const progress=(Date.now()-a.start)/a.duration;
      if(progress>=.5&&!a.moved){a.moved=true;token.x=dest.x;token.y=dest.y;scheduleSave();saveNow();recomputeVis();emitPlayer();}
      if(progress>=1){S.actionEffect=null;renderer.paint();refreshPanel();toast('Телепортация завершена');return;}
      renderer.paint();S.actionFrame=requestAnimationFrame(tick);
    };tick();
  }
  async function finishMapAction() {
    const a=S.action;if(!a||a.confirming)return;
    const actor=map.tokens.find(t=>t.id===a.actorId);
    if(!actor){cancelMapAction();toast('Исполнитель больше не на карте.',{type:'warn'});return;}
    if(a.mode==='area'&&!a.area){toast('Щёлкните точку области на карте.',{type:'warn'});return;}
    if(a.mode==='target'&&!a.targets.length){toast('Выберите хотя бы одну цель.',{type:'warn'});return;}
    if(a.missileCount&&a.targets.length!==a.missileCount){toast(`Распределите все стрелы: ${a.targets.length} из ${a.missileCount}.`,{type:'warn'});return;}
    const primary=[...new Set(a.targets)].map(actionTarget).filter(Boolean);
    const rangePoints=a.mode==='area'?[{x:a.area.x,y:a.area.y}]:primary.map(tokenCenter);
    if(a.castRange!=null && !await confirmCastDistance(a,rangePoints))return;
    if(S.action!==a)return;
    const splashAreas=[], affectedIds=[...a.targets];
    if(a.mode==='target'&&a.splash){
      for(const t of primary){const p=tokenCenter(t),area={shape:a.shape,x:p.x,y:p.y,angle:Math.atan2(p.y-tokenCenter(actor).y,p.x-tokenCenter(actor).x),size:a.size,width:a.width};
        splashAreas.push(area);
        for(const other of tokensInActionArea(area,actionCandidates(),{originatorId:a.actorId})){const id=targetKey(other);if(!affectedIds.includes(id))affectedIds.push(id);}
      }
    }
    const affected=affectedIds.map(actionTarget).filter(Boolean);
    const positions=a.mode==='area'?[a.impact]:(a.missileCount?a.targets.map(actionTarget).filter(Boolean):primary).map(tokenCenter);
    const effect={source:tokenCenter(actor),targets:positions,area:a.area||null,areas:splashAreas,type:a.effect,projectile:a.projectile,boundary:a.boundary,...(a.missileCount?{missiles:true}:{}),...(a.attack?{attack:a.attack}: {})};
    a.ready=true;a.preparedEffect=effect;a.affectedIds=affected.map(targetKey);a.primaryIds=primary.map(targetKey);
    a.previewPublished=!!publishMapEffect('preview',effect,actor,a.mode==='target'?primary:[]);if(!a.previewPublished)toast('Контур не отправлен игрокам: исполнитель или выбранная точка скрыты.',{type:'warn'});refreshActionHint();ribbon._refresh();renderer.paint();
  }
  function launchMapAction() {
    const a=S.action;if(!a?.ready)return;const actor=map.tokens.find(t=>t.id===a.actorId);if(!actor){cancelMapAction();return;}
    const effect=a.preparedEffect,affected=a.affectedIds.map(actionTarget).filter(Boolean),primary=a.primaryIds.map(actionTarget).filter(Boolean);
    const actionMap=map;cancelMapAction();publishMapEffect('action',effect,actor,a.mode==='target'?primary:[]);
    playMapActionAnimation(effect,()=>{if(map!==actionMap)return;
      if(a.lingering){const areas=[effect.area,...effect.areas].filter(Boolean);if(!areas.length)toast('Для длительного эффекта нужна область.',{type:'warn'});
        for(const area of areas){map.lingeringEffects ||= [];map.lingeringEffects.push({id:uid('fx_'),label:a.label||'Эффект',type:a.effect,area:{...area},enabled:true,hidden:!!actor.hidden});}if(areas.length){scheduleSave();emitPlayer();renderer.paint();}}
      if(S.mode==='play')openActionResults(a,affected);
    });
  }
  function cancelActionAnimation() {
    cancelAnimationFrame(S.actionFrame);S.actionEffect=null;
  }
  function playMapActionAnimation(effect, onDone) {
    cancelAnimationFrame(S.actionFrame);
    const reduce=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    S.actionEffect={effect,start:Date.now(),duration:reduce?350:actionEffectDuration(effect)};
    const tick=()=>{if(!S.actionEffect)return;if(Date.now()-S.actionEffect.start>=S.actionEffect.duration){S.actionEffect=null;renderer.paint();onDone?.();return;}renderer.paint();S.actionFrame=requestAnimationFrame(tick);};
    tick();
  }
  function openActionResults(action, affected) {
    const damageDefault=DAMAGE_TYPES.some(x=>x.id===action.effect)?action.effect:'';
    const rows=affected.map(t=>{
      const linked=map.props.includes(t)?null:t.type==='player'?c.heroes.find(x=>x.id===t.refId):t.type==='npc'?c.npcs.find(x=>x.id===t.refId):c.homebrew.find(x=>x.id===t.refId);
      const operation=select([{value:'none',label:'Без изменения хитов'},{value:'damage',label:'Урон'},{value:'heal',label:'Лечение'}],action.sharedDamage != null?'damage':'none',{'aria-label':`Хиты: ${t.name}`});
      const checkKind=select([{value:'attack',label:'Попадание'},{value:'save',label:'Спасбросок'},{value:'automatic',label:'Без проверки'}],action.checkKind || (action.kind==='attack'?'attack':'save'),{'aria-label':`Проверка: ${t.name}`});
      const outcome=select([],'',{'aria-label':`Результат проверки: ${t.name}`});
      const passEffect=select([{value:'half',label:'Половина урона'},{value:'none',label:'Без урона'},{value:'full',label:'Полный урон'}],action.passEffect || 'half',{'aria-label':`При успехе: ${t.name}`});
      const amount=input(String(action.sharedDamage ?? 0),{type:'number',min:0,max:99999,'aria-label':`Количество хитов: ${t.name}`});
      const damageType=select([{value:'',label:'Не указан'},...DAMAGE_TYPES.map(x=>({value:x.id,label:x.label}))],damageDefault,{'aria-label':`Тип урона: ${t.name}`});
      const resistance=select([{value:'auto',label:'Автоматически по записи'},{value:'yes',label:'Есть сопротивление'},{value:'no',label:'Нет сопротивления'}],'auto',{'aria-label':`Сопротивление: ${t.name}`});
      const result=el('div',{class:'tiny muted','aria-live':'polite'});
      const successField=field('При успешном спасброске',passEffect);
      const outcomeField=field('Результат',outcome);
      const damageFields=el('div',{class:'stack-2'},el('div',{class:'grid cols-2'},field('Проверка',checkKind),outcomeField),successField,el('div',{class:'grid cols-2'},field('Тип урона',damageType),field('Сопротивление',resistance)),result);
      const state=select([{value:'',label:'Не менять состояние'},...ACTION_CONDITIONS.map(x=>({value:x,label:x}))],'',{'aria-label':`Состояние: ${t.name}`});
      const stateOp=select([{value:'add',label:'Добавить'},{value:'remove',label:'Убрать'}],'add',{'aria-label':`Изменение состояния: ${t.name}`});
      const include=el('input',{type:'checkbox',checked:true,'aria-label':`Применить к ${t.name}`});
      const card=el('div',{class:'map-action-result'},el('label',{class:'check'},include,el('b',{},t.name),el('span',{class:'tiny muted'},` · ${t.hp ?? 1}/${t.maxHp ?? 1} хитов`)),el('div',{class:'grid cols-2'},field('Хиты',operation),field('Полный урон / лечение',amount)),damageFields,el('div',{class:'grid cols-2'},field('Состояние',state),field('Что сделать',stateOp)));
      const setOutcomes=()=>{
        const options=checkKind.value==='attack'?[['','Выберите результат'],['hit','Попал'],['miss','Не попал']]:checkKind.value==='save'?[['','Выберите результат'],['fail','Не прошёл'],['pass','Прошёл']]:[['automatic','Без проверки']];
        outcome.replaceChildren(...options.map(([value,label])=>el('option',{value},label)));
        outcomeField.hidden=checkKind.value==='automatic';successField.hidden=checkKind.value!=='save'||outcome.value!=='pass';update();
      };
      const compute=()=>{
        let multiplier='full';
        if(checkKind.value==='attack'&&outcome.value==='miss')multiplier='none';
        if(checkKind.value==='save'&&outcome.value==='pass')multiplier=passEffect.value;
        const found=resistanceForType(damageType.value,t.damageResistances,t.resist,t.resistances,linked?.damageResistances,linked?.resist,linked?.resistances);
        const resisted=resistance.value==='yes'||resistance.value==='auto'&&found.status==='yes';
        return {found,resisted,multiplier,damage:calculateActionDamage(amount.value,multiplier,resisted)};
      };
      const update=()=>{
        damageFields.hidden=operation.value!=='damage';successField.hidden=checkKind.value!=='save'||outcome.value!=='pass';
        const d=compute();let detail=d.found.status==='yes'?'Найдено сопротивление: '+d.found.text:d.found.status==='conditional'?'Условное сопротивление — проверьте и выберите вручную: '+d.found.text:d.found.status==='unknown'?'Укажите тип урона для проверки сопротивлений.':'Сопротивление этого типа не найдено в записи.';
        if(resistance.value!=='auto')detail+=' Ручной выбор мастера.';
        result.textContent=(!outcome.value?'Выберите результат проверки. ':`Итоговый урон: ${d.damage}. `)+detail+' Округление вниз после каждого деления.';
      };
      checkKind.addEventListener('change',setOutcomes);[operation,outcome,passEffect,damageType,resistance].forEach(x=>x.addEventListener('change',update));amount.addEventListener('input',update);setOutcomes();
      return {t,operation,amount,state,stateOp,include,card,compute,outcome,checkKind,resistance,damageType};
    });
    let modal;
    modal=openModal({className:'map-action-modal',title:'Последствия действия',sub:action.label || (action.kind==='attack'?'Атака':'Магия'),size:'md',
      body:el('div',{class:'stack-2'},action.missileCount?el('p',{class:'tiny muted'},'Распределение стрел: '+affected.map(t=>`${t.name}: ${action.targets.filter(id=>id===targetKey(t)).length}`).join(' · ')+'. Укажите суммарный урон для каждой цели вручную.'):null,el('p',{class:'tiny muted'},'Для каждой цели выберите попадание или спасбросок, укажите полный урон и результат. Область определена приблизительно; стены и высота не учитываются.'),...(rows.length?rows.map(r=>r.card):[el('p',{},'В области не найдено целей.')]),el('div',{class:'tiny muted'},'Условные сопротивления, иммунитет, уязвимость и дополнительные эффекты проверяет мастер. Состояния применяются только по вашему выбору.'),),
      foot:[btn('Без изменений',{onClick:()=>modal.close()}),btn('Применить последствия',{cls:'primary',onClick:()=>{
        for(const r of rows){if(!r.include.checked||!map.tokens.includes(r.t) && !map.props.includes(r.t))continue;const n=Number(r.amount.value);if(!Number.isFinite(n)||n<0||n>99999||!Number.isInteger(n)){toast('Количество хитов должно быть целым числом от 0 до 99999.',{type:'warn'});return;}if(r.operation.value==='damage'&&!r.outcome.value){toast(`Укажите результат проверки: ${r.t.name}`,{type:'warn'});return;}if(r.operation.value==='damage'&&!r.damageType.value){toast(`Укажите тип урона: ${r.t.name}`,{type:'warn'});return;}if(r.operation.value==='damage'&&r.resistance.value==='auto'&&r.compute().found.status==='conditional'&&r.compute().multiplier!=='none'){toast(`Уточните условное сопротивление: ${r.t.name}`,{type:'warn'});return;}}
        const onceGroups=new Map();
        if(action.mode==='area'||action.splash)for(const r of rows){if(!r.include.checked||r.operation.value!=='damage'||!map.tokens.includes(r.t))continue;const group=compositeForToken(map,r.t.id);if(group?.version===2&&group.areaDamage==='once'&&group.hpMode!=='separate')onceGroups.set(group.id,{group,damage:Math.max(onceGroups.get(group.id)?.damage||0,r.compute().damage)});}
        for(const r of rows){if(!r.include.checked||!map.tokens.includes(r.t) && !map.props.includes(r.t))continue;const t=r.t,n=Number(r.amount.value);const isObject=map.props.includes(t);if(isObject){if(t.hp==null)t.hp=1;if(t.maxHp==null)t.maxHp=1;}
          const previousHp=t.hp;
          if(r.operation.value==='damage')t.hp=clamp((Number(t.hp)||0)-r.compute().damage,0,Math.max(0,Number(t.maxHp)||0));
          if(r.operation.value==='heal')t.hp=clamp((Number(t.hp)||0)+n,0,Math.max(0,Number(t.maxHp)||0));
          if(!isObject&&r.operation.value!=='none')changePartHp(t,previousHp,r.operation.value==='damage'?-r.compute().damage:null,{suppressMain:r.operation.value==='damage'&&onceGroups.has(compositeForToken(map,t.id)?.id)});
          if(!isObject&&r.operation.value!=='none'&&t.type!=='player'&&tokenRole(t)!=='object'&&compositeForToken(map,t.id)?.version!==2)t.dead=t.hp===0;
          if(!isObject&&r.state.value){const conditions=new Set(t.conditions||[]);if(r.stateOp.value==='add')conditions.add(r.state.value);else conditions.delete(r.state.value);const linked=applyTokenConditions(c,t,[...conditions]);if(linked.heroes){c.saveHeroes();bus.emit('hero:changed');}}
          for(const cb of c.initiative||[])if(cb.tokenId===t.id){cb.hp=t.hp;cb.maxHp=t.maxHp;if(r.state.value){const states=new Set(cb.conditions||[]);if(r.stateOp.value==='add')states.add(r.state.value);else states.delete(r.state.value);cb.conditions=[...states];}}
          if(!isObject)syncLinked(t);
        }
        for(const {group,damage} of onceGroups.values()){const main=map.tokens.find(t=>t.id===group.mainTokenId);if(main){const old=main.hp;main.hp=clamp((Number(main.hp)||0)-damage,0,main.maxHp);changePartHp(main,old,-damage);}}
        c.saveInitiative();bus.emit('init:changed');scheduleSave();renderer.paint();emitPlayer();modal.close();toast('Последствия применены');
      }})]});
  }

  // ---------- инструменты ----------
  function setMode(mode) {
    if(!MAP_MODES.some(m=>m.id===mode) || S.mode===mode)return;
    if(S.drawingDrag){S.drawingDrag=null;scheduleSave();saveNow();}
    if(S.drag) {S.drag=null;scheduleSave();saveNow();}
    cancelCasterPick();cancelMapAction();cancelActionAnimation();S.pan=null;S.fogPainting=false;S.wallDraft=null;S.ruler=null;roomDraft=null;
    S.selectedTokens.clear();S.multiSelect=false;S.sel=null;renderer.setSel(null);S.mode=mode;lastMapMode=mode;
    setTool('select');ribbon._refresh();
  }
  function setTool(tool) {
    if(!mapToolAllowed(S.mode,tool)){toast('Этот инструмент доступен в другом режиме карты.',{type:'warn'});return;}
    if(S.action)cancelMapAction();
    if(S.pickCaster)cancelCasterPick();
    if(S.drawingDrag){S.drawingDrag=null;scheduleSave();saveNow();}
    S.tool = tool;
    if (tool === 'prop' || tool === 'token') { S.showPanel=true; panel.classList.add('open'); }
    S.wallDraft = null;
    S.ruler = null;
    // классы инструмента переключаем через toggle: пустая строка в classList.add
    // бросает исключение «The token provided must not be empty»
    canvas.classList.toggle('ruler', tool === 'ruler');
    canvas.classList.toggle('fogging', tool === 'fog');
    canvas.classList.toggle('walling', tool === 'wall' || tool === 'door');
    canvas.style.cursor=(tool==='draw'||tool==='erase-drawing')?'crosshair':'';
    hud.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === tool));
    const t = TOOLS.find(x => x.tool === tool);
    if (t) {
      hintBar.replaceChildren(
        el('b', {}, t.label), el('span', { class: 'hk' }, t.key === ' ' ? 'пробел' : t.key),
        el('span', { class: 'tx' }, t.hint),
      );
    } else if (tool==='dungeon-area') hintBar.replaceChildren(el('b',{},'Случайная комната'),el('span',{class:'tx'},'Выделите прямоугольную свободную область. Esc — отмена.'));
    else if (tool==='draw'||tool==='erase-drawing') hintBar.replaceChildren(el('b',{},tool==='draw'?'Рисование':'Ластик'),el('span',{class:'tx'},tool==='draw'?'Зажмите и проведите линию. Рисунок сохраняется на карте и виден игрокам в открытых областях.':'Проведите по линии, чтобы стереть весь штрих.'));
    else if (tool==='dungeon-exit') hintBar.replaceChildren(el('b',{},'Новый проход'),el('span',{class:'tx'},'Щёлкните внешнюю стену комнаты. Esc — отмена.'));
    else hintBar.replaceChildren();
    renderer.paint();
    refreshInfo();
    refreshPanel();
  }

  // ---------- события мыши ----------
  let spaceDown = false;
  let lastPointer = { x: 0, y: 0 };

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button === 2) return;
    canvas.setPointerCapture(e.pointerId);
    const p = cellAt(e);
    lastPointer = { x: e.clientX, y: e.clientY };
    const mid = e.button === 1 || spaceDown;

    if (mid || S.tool === 'pan' || (S.tool === 'select' && e.altKey)) {
      S.pan = { ox: v.ox, oy: v.oy, sx: e.clientX, sy: e.clientY };
      v.fitted = false;    // карту сдвинули руками — авто-подгонку больше не навязываем
      canvas.classList.add('panning');
      return;
    }
    if(S.actionEffect)return;
    if(S.pickCaster){const hit=hitTest(p),token=hit?.type==='token'&&map.tokens.find(t=>t.id===hit.id);if(!token||tokenRole(token)==='object'){toast('Выберите на карте героя, врага или НПС.',{type:'warn'});return;}const book=S.pickCaster.showBook;cancelCasterPick();S.sel={type:'token',id:token.id};renderer.setSel(S.sel);openMapAction(book,token.id);return;}
    if(S.action){selectMapActionPoint(p);return;}
    if(S.tool==='draw'||S.tool==='erase-drawing'){
      const point={x:clamp(p.x,0,map.cols),y:clamp(p.y,0,map.rows)};map.drawings ||= [];
      if(p.x<0||p.y<0||p.x>map.cols||p.y>map.rows)return;
      if(S.tool==='draw'){const stroke={id:uid('line_'),color:S.drawColor,width:S.drawWidth,points:[]};appendStrokePoint(stroke,point);map.drawings.push(stroke);S.drawingDrag={stroke,last:point,changed:true,pointerId:e.pointerId};}
      else S.drawingDrag={stroke:null,last:point,changed:eraseStrokeAt(map.drawings,point,point,Math.max(.08,8/(map.gridSize*v.zoom))),pointerId:e.pointerId};
      renderer.paint();return;
    }
    if (S.mode === 'play' && S.tool === 'select') {
      const tolerance = Math.max(.15, 12 / (map.gridSize * v.zoom));
      const effect = [...(map.lingeringEffects || [])].reverse().find(f => f.area && Math.hypot(p.x-f.area.x,p.y-f.area.y) <= tolerance);
      if (effect) { S.drag = { lingering: effect, dx: p.x-effect.area.x, dy: p.y-effect.area.y }; return; }
    }
    if ((S.mode==='edit' || S.mode==='play') && S.tool === 'select' && S.sel?.type === 'prop') {
      const pr=map.props.find(item=>item.id===S.sel.id), tolerance=12/(map.gridSize*v.zoom);
      if(pr && Math.hypot(p.x-pr.x-pr.cells,p.y-pr.y-pr.cells)<tolerance) { S.drag={propResize:pr}; return; }
    }
    // Существа можно перемещать во всех режимах, даже когда выбран другой инструмент.
    const tokenHit=hitTest(p);
    if(tokenHit?.type==='token') {
      const t=map.tokens.find(x=>x.id===tokenHit.id);
      if(S.multiSelect||e.shiftKey){if(S.selectedTokens.has(t.id))S.selectedTokens.delete(t.id);else S.selectedTokens.add(t.id);S.sel=tokenHit;renderer.setSel(tokenHit);ribbon._refresh();renderer.paint();return;}
      if(!S.selectedTokens.has(t.id))S.selectedTokens.clear();
      S.sel=tokenHit;renderer.setSel(tokenHit);
      if(t && !t.locked){const moving=S.selectedTokens.has(t.id)?map.tokens.filter(x=>S.selectedTokens.has(x.id)&&!x.locked):[t];S.drag={token:t,dx:p.x-t.x,dy:p.y-t.y,origins:moving.map(x=>({token:x,x:x.x,y:x.y,cells:x.cells||1}))};}
      else if(t?.locked)toast('Токен закреплён.',{type:'warn'});
      S.showPanel=true;panel.classList.add('open');refreshSightNow();refreshPanel();return;
    }
    if (S.mode==='dungeon' && S.tool === 'select' && !mid && !e.altKey && map.dungeon?.generationMode !== false && map.dungeon?.exits?.length) {
      const dirs = [[0,-1],[1,0],[0,1],[-1,0]];
      const hitExit = map.dungeon.exits.find(ex => { const [dx,dy] = dirs[ex.dir]; return Math.hypot(p.x-ex.x-.5-dx*.5, p.y-ex.y-.5-dy*.5) < Math.max(.25, 16/(map.gridSize*v.zoom)); });
      if (hitExit) { openDungeonExit(hitExit); return; }
    }
    if (S.tool === 'dungeon-exit' && map.dungeon?.generationMode !== false) {
      const occupied=new Set((map.dungeon.cells||[]).map(c=>c.join(','))), dirs=[[0,-1],[1,0],[0,1],[-1,0]], choices=[];
      for (const room of map.dungeon.rooms||[]) for (const [x,y] of room.cells||[]) for (let dir=0;dir<4;dir++) {
        const [dx,dy]=dirs[dir]; if (occupied.has(`${x+dx},${y+dy}`)) continue;
        const ex=x+.5+dx*.5, ey=y+.5+dy*.5;
        const dist=dir%2 ? Math.hypot(p.x-ex,Math.max(0,Math.abs(p.y-ey)-.5)) : Math.hypot(Math.max(0,Math.abs(p.x-ex)-.5),p.y-ey);
        if (dist<.38) choices.push({x,y,dir,dist});
      }
      choices.sort((a,b)=>a.dist-b.dist);
      const choice=choices[0], result=choice ? addDungeonExit(map,choice.x,choice.y,choice.dir) : {ok:false,reason:'Щёлкните внешнюю стену комнаты.'};
      if (!result.ok) {toast(result.reason,{type:'warn'});return;}
      setTool('select'); scheduleSave(); recomputeVis(); renderer.paint(); emitPlayer();
      toast('Проход добавлен. Нажмите «+», чтобы присоединить комнату.'); return;
    }
    if (S.tool === 'ruler') { S.ruler = { a: { x: p.x, y: p.y }, b: { x: p.x, y: p.y } }; renderer.paint(); return; }
    if (S.tool === 'fog') { paintFog(cellPt(p)); S.fogPainting = true; return; }
    if (S.tool === 'room' || S.tool === 'dungeon-area') { roomDraft = { a: snapPt(p), b: snapPt(p) }; renderer.paint(); return; }
    if (S.tool === 'wall' || S.tool === 'door' || S.tool === 'window') {
      const start = wallPoint(p);
      S.wallDraft = { a: start, b: start };
      renderer.paint();
      return;
    }
    if (S.tool === 'template') { addTemplateAt(p); return; }
    if (S.tool === 'prop') { addPropAt(p); return; }
    if (S.tool === 'light') { addLightAt(p); return; }
    if (S.tool === 'token') { addTokenAt(p); return; }
    if (S.tool === 'pin') { addPinAt(p); return; }

    if(S.tool==='select' && S.mode==='edit' && !hitTest(p)) {
      const w=wallNear(p);
      if(w){
        S.sel={type:'wall',id:w.id};renderer.setSel(S.sel);
        const tolerance=Math.max(.18,12/(map.gridSize*v.zoom));
        const endpoint=Math.hypot(p.x-w.x1,p.y-w.y1)<tolerance?1:Math.hypot(p.x-w.x2,p.y-w.y2)<tolerance?2:0;
        S.drag={wall:w,endpoint,start:{x:p.x,y:p.y},original:{x1:w.x1,y1:w.y1,x2:w.x2,y2:w.y2}};
        S.showPanel=true;panel.classList.add('open');refreshPanel();ribbon._refresh();renderer.paint();return;
      }
    }
    // Сгенерированный декор становится обычным перемещаемым объектом,
    // только когда мастер выбрал его. Исходный элемент больше не рисуется.
    if (S.tool === 'select' && S.mode === 'edit' && !hitTest(p)) {
      const rooms=map.dungeon?.rooms || [];
      for (let r=rooms.length-1;r>=0;r--) {
        const room=rooms[r], items=dungeonRoomDecor(room);
        let index=-1;
        for(let i=items.length-1;i>=0;i--) { const item=items[i];if(!(room.removedDecor||[]).includes(i) && p.x>=item.x && p.x<=item.x+item.size && p.y>=item.y && p.y<=item.y+item.size){index=i;break;} }
        if(index<0)continue;
        const item=items[index], aliases={'column-whole':'column_whole','column-broken':'column_broken','pillar-square':'pillar_square','pillar-broken-small':'pillar_broken','bedroll':'bed','camp':'fire','sarcophagus':'coffin_closed','coffin-open':'coffin_open','coffin-upright':'coffin_upright'};
        const icon=aliases[item.name] || (PROPS[item.name] ? item.name : 'note');
        room.removedDecor ||= [];room.removedDecor.push(index);
        map.props.push(newProp({x:item.x,y:item.y,cells:item.size,icon,name:PROPS[icon]?.label || 'Декорация',image:`assets/img/dungeon/decor/${item.name}.webp`,objectKind:'decoration',rotation:item.angle||0,blocksVision:['column-whole','pillar-square'].includes(item.name)}));
        break;
      }
    }
    // выбор
    const hit = hitTest(p);
    if (hit) {
      S.sel = hit;
      renderer.setSel(hit);
      S.handler?.(hit);
      refreshSightNow();
      if (hit.type === 'token') {
        S.showPanel=true; panel.classList.add('open');
        const t = map.tokens.find(x => x.id === hit.id);
        if (t && !t.locked) S.drag = { token: t, dx: p.x - t.x, dy: p.y - t.y };
        // заблокированный токен не тянется — объясняем, а не молчим
        else if (t?.locked) toast('Токен закреплён — снимите замок в инспекторе, чтобы двигать', { type: 'warn' });
      } else if (hit.type === 'prop') {
        const pr = map.props.find(x => x.id === hit.id);
        if (pr) { S.drag = { prop: pr, dx: p.x - pr.x, dy: p.y - pr.y }; S.showPanel=true; panel.classList.add('open'); }
      }
    } else {
      S.sel = null;
      renderer.setSel(null);
      S.handler?.(null);
      if (S.tool === 'select') {
        S.pan = { ox: v.ox, oy: v.oy, sx: e.clientX, sy: e.clientY };
      }
    }
    refreshPanel();
  });

  canvas.addEventListener('pointermove', (e) => {
    const p = cellAt(e);
    renderer.state.hover = { x: p.x, y: p.y };
    if(S.drawingDrag && S.drawingDrag.pointerId===e.pointerId){const d=S.drawingDrag,point={x:clamp(p.x,0,map.cols),y:clamp(p.y,0,map.rows)};
      if(d.stroke)appendStrokePoint(d.stroke,point,0.015);else d.changed=eraseStrokeAt(map.drawings,d.last,point,Math.max(.08,8/(map.gridSize*v.zoom)))||d.changed;
      d.last=point;renderer.paint();return;
    }
    if((S.tool==='draw'||S.tool==='erase-drawing')&&!S.pan){canvas.style.cursor='crosshair';return;}

    if(S.action && !S.pan){S.action.hover=p;renderer.paint();return;}
    if (S.pan) {
      v.ox = S.pan.ox + (e.clientX - S.pan.sx);
      v.oy = S.pan.oy + (e.clientY - S.pan.sy);
      renderer.paint();
      return;
    }
    if (S.ruler) { S.ruler.b = { x: p.x, y: p.y }; renderer.paint(); return; }
    if (S.fogPainting) { paintFog(cellPt(p)); return; }
    if (roomDraft) { roomDraft.b = snapPt(p); renderer.paint(); return; }
    if (S.wallDraft) { S.wallDraft.b = wallPoint(p); renderer.paint(); return; }
    if(S.drag?.wall){
      const {wall:w,endpoint,original:o,start}=S.drag;
      if(endpoint){const q=wallPoint(p,w);w['x'+endpoint]=q.x;w['y'+endpoint]=q.y;}
      else {let dx=p.x-start.x,dy=p.y-start.y;if(map.wallSnap){dx=Math.round((o.x1+dx)*2)/2-o.x1;dy=Math.round((o.y1+dy)*2)/2-o.y1;}
        dx=clamp(dx,-Math.min(o.x1,o.x2),map.cols-Math.max(o.x1,o.x2));dy=clamp(dy,-Math.min(o.y1,o.y2),map.rows-Math.max(o.y1,o.y2));
        w.x1=o.x1+dx;w.x2=o.x2+dx;w.y1=o.y1+dy;w.y2=o.y2+dy;}
      refreshSightNow();emitPlayerThrottled();return;
    }
    if (S.drag?.token) {
      const t = S.drag.token;
      let nx = p.x - S.drag.dx, ny = p.y - S.drag.dy;
      if (tokenSnaps(t)) { nx=snapTokenPosition(nx,t.cells || 1); ny=snapTokenPosition(ny,t.cells || 1); }
      const origins=S.drag.origins||[{token:t,x:t.x,y:t.y,cells:t.cells||1}],start=origins.find(o=>o.token===t)||origins[0];
      const delta=groupTranslation(map,origins,nx-start.x,ny-start.y);
      const moved=origins.some(o=>o.token.x!==o.x+delta.dx||o.token.y!==o.y+delta.dy);
      for(const o of origins){o.token.x=o.x+delta.dx;o.token.y=o.y+delta.dy;}
      if (moved) {
        // зрение живое: пока токен едет, круг уже перестроен на новом месте
        refreshSightNow();
        // и игроки видят это сразу, не дожидаясь отпускания кнопки
        emitPlayerThrottled();
      } else renderer.paint();
      updateHpInfo();
      return;
    }
    if (S.drag?.lingering) {
      const a = S.drag.lingering.area;
      a.x = clamp(p.x - S.drag.dx, 0, map.cols); a.y = clamp(p.y - S.drag.dy, 0, map.rows);
      renderer.paint(); emitPlayerThrottled(); return;
    }
    if (S.drag?.propResize) {
      const pr=S.drag.propResize;
      const wanted=Math.round(Math.max(p.x-pr.x,p.y-pr.y)*2)/2;
      pr.cells=clamp(wanted,.5,8);
      renderer.paint();emitPlayerThrottled();return;
    }
    if (S.drag?.prop) {
      const pr = S.drag.prop;
      let nx = p.x - S.drag.dx, ny = p.y - S.drag.dy;
      if (propSnaps(pr)) { nx = Math.round(nx); ny = Math.round(ny); }
      pr.x = nx; pr.y = ny;
      renderer.paint(); emitPlayerThrottled();
      return;
    }
    if (S.tool === 'fog') renderer.paint();
    // курсор
    const hit = hitTest(p);
    canvas.style.cursor = hit ? 'pointer' : '';
  });

  const endDrag = () => {
    if(S.drawingDrag){const changed=S.drawingDrag.changed;S.drawingDrag=null;if(changed){scheduleSave();saveNow();emitPlayer();}}
    if (S.pan) { S.pan = null; canvas.classList.remove('panning'); }
    if (S.ruler) { S.ruler = null; renderer.paint(); }
    if (S.fogPainting) { S.fogPainting = false; saveNow(); }
    if (roomDraft) {
      const d = roomDraft; roomDraft = null;
      if (S.tool === 'dungeon-area') {
        syncDungeonCreatures(map); const result=addDungeonRoomInArea(map,d.a,d.b);
        if (result.ok) { scheduleSave(); recomputeVis(); emitPlayer(); toast('Случайная комната добавлена. Её проходы можно расширять.'); }
        else toast(result.reason,{type:'warn'});
      } else finishRoom(d.a, d.b);
      S.tool = 'select';
      canvas.classList.remove('walling');
      setTool('select');
    }
    if (S.wallDraft) {
      const { a, b } = S.wallDraft;
      S.wallDraft = null;
      if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 0.01) {
        map.walls.push(newWall({x1:a.x,y1:a.y,x2:b.x,y2:b.y,kind:S.tool==='door'?'door':S.tool==='window'?'window':'wall',open:false}));
        scheduleSave();
        recomputeVis();
      }
    }
    if (S.drag) { S.drag = null; scheduleSave(); saveNow(); recomputeVis(); refreshPanel(); emitPlayer(); }
    renderer.paint();
    refreshHud();
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    const f = e.deltaY < 0 ? 1.1 : 0.9;
    zoomAt(f, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  canvas.addEventListener('dblclick', (e) => {
    if(S.pickCaster||S.action||S.actionEffect)return;
    const p = cellAt(e);
    const hit = hitTest(p);
    if (hit?.type === 'token') openTokenSheet(map.tokens.find(t => t.id === hit.id));
    else if (hit?.type === 'prop' && (S.mode==='edit'||S.mode==='play')) openObjectSettings('Объект',()=>propInspector(map.props.find(pr=>pr.id===hit.id)));
  });

  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if(S.pickCaster||S.action||S.actionEffect)return;
    const p = cellAt(e);
    const wall = wallNear(p);
    const hit = hitTest(p) || (wall ? {type:'wall',id:wall.id} : null);
    if (!hit) {
      contextMenu(e.clientX, e.clientY, [
        { icon: 'target', label: 'Центрировать', onClick: () => { v.ox = canvas.clientWidth / 2 - map.cols * map.gridSize * v.zoom / 2; v.oy = canvas.clientHeight / 2 - map.rows * map.gridSize * v.zoom / 2; renderer.paint(); } },
        { icon: 'ruler', label: 'Линейка', onClick: () => setTool('ruler') },
        { sep: true },
        { icon: 'grid', label: 'Подогнать по размеру', onClick: fit },
      ]);
      return;
    }
    if (hit.type === 'token') {
      const t = map.tokens.find(x => x.id === hit.id);
      contextMenu(e.clientX, e.clientY, [
        { icon: 'heart', label: 'Изменить хиты', onClick: () => openQuickHp(t) },
        { icon: 'edit', label: 'Открыть лист токена', onClick: () => openTokenSheet(t) },
        { icon: 'grid', label: 'Размер токена…', onClick: () => openTokenSize(t) },
        { icon: 'settings', label: 'Настройки токена', onClick: () => openObjectSettings('Токен', () => tokenInspector(t)) },
        { icon: t.hidden ? 'eye' : 'eye-off', label: t.hidden ? 'Показать игрокам' : 'Скрыть от игроков', onClick: () => { t.hidden = !t.hidden; scheduleSave(); recomputeVis(); renderer.paint(); } },
        ...(S.mode!=='play' || t.type === 'player' ? [] : [{ icon: 'copy', label: 'Дублировать', onClick: () => duplicateToken(t) }]),
        { icon: 'copy', label: 'Копировать стиль', onClick: () => { S.styleClip = t; toast('Стиль скопирован'); } },
        { sep: true },
        { icon: t.dead ? 'heart' : 'skull', label: t.dead ? 'Оживить' : 'Повержен', onClick: () => { t.dead = !t.dead; scheduleSave(); renderer.paint(); } },
        ...(S.mode==='play' ? [{ icon: 'trash', label: 'Удалить', danger: true, onClick: () => { removeMapToken(t.id); S.sel = null; scheduleSave(); recomputeVis(); renderer.setSel(null); renderer.paint(); refreshPanel(); } }] : []),
      ]);
    }
    if (hit.type === 'prop' && (S.mode==='edit'||S.mode==='play')) {
      const pr = map.props.find(x => x.id === hit.id);
      contextMenu(e.clientX, e.clientY, [
        { icon: 'edit', label: 'Настроить объект', onClick: () => openObjectSettings('Объект', () => propInspector(pr)) },
        ...(pr.icon==='door' ? [{icon:'door',label:pr.open?'Закрыть дверь':'Открыть дверь',onClick:()=>{pr.open=!pr.open;scheduleSave();recomputeVis();renderer.paint();emitPlayer();}}] : []),
        { icon: pr.hidden ? 'eye' : 'eye-off', label: pr.hidden ? 'Показать' : 'Скрыть', onClick: () => { pr.hidden = !pr.hidden; scheduleSave(); renderer.paint(); } },
        { icon: 'trash', label: 'Удалить', danger: true, onClick: () => { map.props = map.props.filter(x => x.id !== pr.id); S.sel = null; scheduleSave(); renderer.setSel(null); renderer.paint(); refreshPanel(); } },
      ]);
    }
    if (hit.type === 'light' && S.mode==='edit') {
      const light=(map.lights || []).find(x=>x.id===hit.id);
      contextMenu(e.clientX,e.clientY,[
        {icon:'settings',label:'Настроить свет',onClick:()=>openObjectSettings('Свет',()=>lightInspector(light))},
        {icon:'trash',label:'Удалить',danger:true,onClick:()=>{map.lights=map.lights.filter(x=>x.id!==light.id);scheduleSave();recomputeVis();renderer.paint();}},
      ]);
    }
    if (hit.type === 'wall' && (S.mode==='play' || S.mode==='edit')) {
      const w = map.walls.find(x => x.id === hit.id);
      contextMenu(e.clientX, e.clientY, [
        ...(w.kind === 'door' ? [{ icon: 'door', label: w.open ? 'Закрыть дверь' : 'Открыть дверь', onClick: () => { w.open = !w.open; scheduleSave(); recomputeVis(); renderer.paint(); emitPlayer(); } }] : []),
        ...(S.mode==='edit' ? [{ icon: 'trash', label: 'Удалить', danger: true, onClick: () => { map.walls = map.walls.filter(x => x.id !== w.id); scheduleSave(); recomputeVis(); renderer.paint(); } }] : []),
      ]);
    }
  });

  canvas.addEventListener('click', (e) => {
    if(hasModal()||S.action||S.actionEffect)return;
    const p = cellAt(e);
    // клик по двери переключает
    const w = wallNear(p);
    if (w?.kind === 'door' && S.tool === 'select' && S.mode==='play' && !S.action) {
      w.open = !w.open; scheduleSave(); recomputeVis(); renderer.paint(); emitPlayer();
      toast(w.open ? 'Дверь открыта' : 'Дверь закрыта');
    }
    // клик по метке-пину открывает записку
    const pin = (map.pins || []).find(p2 => Math.abs(p2.x - p.x) < 0.7 && Math.abs(p2.y - p.y) < 0.7);
    if (pin && S.tool === 'select' && S.mode==='play') openPin(pin);
  });

  // пробел — панорама
  const onKeyDown = (e) => {
    // capture-фаза: при открытой модалке клавиши принадлежат ей, карту не трогаем
    if (e.key !== 'Escape' && hasModal()) return;
    if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) { spaceDown = true; canvas.classList.add('panning'); }
    if (/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
    const k = e.key.toLowerCase();
    const mapKeys = { v: 'select', s: 'wall', d: 'door', f: 'fog', t: 'template', p: 'prop', r: 'ruler', l: 'light', n: 'token', m: 'pin' };
    if (mapKeys[k] && !e.ctrlKey && !e.metaKey) setTool(mapKeys[k]);
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); /* undo не реализован */ }
    if (k === 'delete' || k === 'backspace') { deleteSelected(); }
    if (k === 'escape') {
      if(S.pickCaster){cancelCasterPick();return;}
      if(S.action){cancelMapAction();return;}
      if(S.selectedTokens.size||S.multiSelect){S.selectedTokens.clear();S.multiSelect=false;ribbon._refresh();renderer.paint();return;}
      if (roomDraft || S.tool === 'room' || S.tool === 'dungeon-exit' || S.tool === 'dungeon-area') {
        roomDraft = null; canvas.classList.remove('walling'); setTool('select'); return;
      }
      S.sel = null; renderer.setSel(null); refreshPanel();
    }
    if (k === '+' || k === '=') zoomAt(1.15, canvas.clientWidth / 2, canvas.clientHeight / 2);
    if (k === '-') zoomAt(1 / 1.15, canvas.clientWidth / 2, canvas.clientHeight / 2);
    if (k === 'g' && S.mode==='setup') { map.gridVisible = !map.gridVisible; scheduleSave(); ribbon._refresh(); renderer.paint(); }
    if (k === 'h') toast('V выбор · S стена · D дверь · F туман · L свет · T шаблон · P объект · R линейка · N токен · M метка · G сетка');
  };
  const onKeyUp = (e) => { if (e.code === 'Space') { spaceDown = false; canvas.classList.remove('panning'); } };
  // capture-фаза: карта получает Esc раньше модалок и меню. Если те оставили
  // «зависший» перехватчик (stopImmediatePropagation), Esc на карте не глохнет.
  // При открытой модалке клавиши ей и принадлежат — см. проверку в onKeyDown.
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('keyup', onKeyUp);

  // ---------- попадания ----------
  function hitTest(p) {
    for (let i = map.tokens.length - 1; i >= 0; i--) {
      const t = map.tokens[i];
      if (p.x >= t.x && p.x <= t.x + t.cells && p.y >= t.y && p.y <= t.y + t.cells) return { type: 'token', id: t.id };
    }
    if(S.mode==='edit' || S.mode==='play') for (let i = map.props.length - 1; i >= 0; i--) {
      const pr = map.props[i];
      if (S.action && objectKind(pr) !== 'interactive') continue;
      if (Math.abs(p.x - pr.x - pr.cells / 2) <= pr.cells / 2 + 0.1 && Math.abs(p.y - pr.y - pr.cells / 2) <= pr.cells / 2 + 0.1) return { type: 'prop', id: pr.id };
    }
    if(S.mode==='edit') for (const l of map.lights || []) {
      if (Math.hypot(p.x - l.x, p.y - l.y) < 0.6) return { type: 'light', id: l.id };
    }
    return null;
  }
  function wallNear(p) {
    for (const w of map.walls) {
      const d = distToSeg({ x: p.x, y: p.y }, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
      if (d < 0.35) return w;
    }
    return null;
  }
  function distToSeg(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const L = dx * dx + dy * dy;
    let t = L ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L : 0;
    t = clamp(t, 0, 1);
    return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
  }

  // ---------- действия ----------
  function paintFog(cell) {
    const r = S.fogBrush;
    const reveal = S.brushMode === 'reveal';
    for (let x = cell.x - r; x <= cell.x + r; x++) for (let y = cell.y - r; y <= cell.y + r; y++) {
      if (x < 0 || y < 0 || x >= map.cols || y >= map.rows) continue;
      if (Math.hypot(x - cell.x, y - cell.y) > r + 0.3) continue;
      map.fog = map.fog || {};
      if (reveal) map.fog[keyOf(x, y)] = true;
      else {
        delete map.fog[keyOf(x, y)];
        delete map.explored?.[keyOf(x, y)];
      }
    }
    recomputeVis();
    renderer.paint();
    emitPlayerThrottled();
  }

  // «Нарисовать комнату»: протяните прямоугольник — вокруг появятся стены,
  // а пол внутри откроется от тумана. Это самый быстрый способ начать карту.
  function drawRoom() {
    if(S.mode!=='dungeon')return;
    S.tool = 'room';
    S.wallDraft = null;
    roomDraft = null;
    canvas.classList.add('walling');
    hud.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', false));
    hintBar.replaceChildren(
      el('b', {}, 'Комната'), el('span', { class: 'hk' }, 'тяните'),
      el('span', { class: 'tx' }, 'Протяните прямоугольник вокруг будущей комнаты: стены построятся по периметру, а пол откроется от тумана. Esc — отмена.'),
    );
    toast('Протяните прямоугольник комнаты');
  }
  function finishRoom(a, b) {
    const x1 = Math.round(Math.min(a.x, b.x)), x2 = Math.round(Math.max(a.x, b.x));
    const y1 = Math.round(Math.min(a.y, b.y)), y2 = Math.round(Math.max(a.y, b.y));
    if (x2 - x1 < 1 || y2 - y1 < 1) return;
    const addWall = (ax, ay, bx, by) => map.walls.push(newWall({ x1: ax, y1: ay, x2: bx, y2: by, kind: 'wall' }));
    addWall(x1, y1, x2, y1); addWall(x2, y1, x2, y2);
    addWall(x2, y2, x1, y2); addWall(x1, y2, x1, y1);
    // пол внутри комнаты открыт, снаружи — туман
    map.fog = map.fog || {};
    for (let cx = x1; cx < x2; cx++) for (let cy = y1; cy < y2; cy++) { delete map.fog[keyOf(cx, cy)]; map.explored[keyOf(cx, cy)] = true; }
    map.fogOn = true; map.visionMode = true;
    scheduleSave(); recomputeVis(); renderer.paint(); refreshPanel(); refreshInfo();
    ribbon._refresh();
    toast('Комната готова: стены, пол и туман настроены');
  }

  function addTokenAt(p) {
    const cell = cellPt(p);
    const groups = [
      {id:'party', label:'Партия', entries:c.heroes.filter(h=>h.inParty!==false).map(h=>({type:'player',id:h.id,data:h}))},
      {id:'reserve', label:'Вне партии', entries:c.heroes.filter(h=>h.inParty===false).map(h=>({type:'player',id:h.id,data:h}))},
      {id:'npc', label:'НПС', entries:c.npcs.map(n=>({type:'npc',id:n.id,data:n}))},
      {id:'mob', label:'Бестиарий', entries:c.homebrew.map(m=>({type:'mob',id:m.id,data:m}))},
    ];
    if (!groups.some(g=>g.entries.length)) { toast('Сначала создайте героя, НПС или существо в бестиарии', {type:'warn'}); return; }
    let group='party', chosen=null, modal;
    const tabs=el('div',{class:'creature-tabs'}), list=el('div',{class:'creature-list',role:'group','aria-label':'Существа'});
    const search=input('',{type:'search',placeholder:'Имя, игрок или описание…','aria-label':'Поиск существ',oninput:()=>draw()});
    const place=btn('Разместить',{cls:'primary',onClick:()=>{
      const e=chosen;
      if (!e) return;
      const a=e.data;
      if (!(e.type==='player' ? c.heroes : e.type==='npc' ? c.npcs : c.homebrew).some(x=>x.id===e.id)) { modal.close(); toast('Запись больше не существует',{type:'warn'}); return; }
      if (e.type==='player' && map.tokens.some(t=>t.type==='player' && t.refId===e.id)) { toast('Этот герой уже на карте',{type:'warn'}); draw(); return; }
      if(e.type==='npc'&&a.composite){try{const result=instantiateComposite(a.composite,a,map,cell,newToken,uid);map.tokens.push(...result.tokens);(map.tokenGroups ||= []).push(result.group);S.sel={type:'token',id:result.group.mainTokenId};renderer.setSel(S.sel);setTool('select');scheduleSave();saveNow();recomputeVis();emitPlayer();refreshPanel();modal.close();return;}catch(err){toast(err.message,{type:'warn'});return;}}
      const hp=e.type==='player' ? a.hp : a.hp || 10;
      const t=newToken({x:cell.x,y:cell.y,type:e.type,refId:e.id,name:a.name || a.n,hp,maxHp:e.type==='player' ? a.maxHp : hp,ac:a.ac || 10,init:a.initiative || a.init || 0,color:a.color || '#7c2a2c',...(e.type==='player'?heroFrameSettings(a,c.maps):{}),conditions:e.type==='player'?[...(a.conditions||[])]:[],image:e.type==='mob' ? monsterImage(a, '', c) : (a.tokenImage || a.portrait || ''),visionFt:a.darkvision || 0,cells:a.size==='Большой'?2:a.size==='Огромный'?3:a.size==='Громадный'?4:1});
      map.tokens.push(t); S.sel={type:'token',id:t.id}; renderer.setSel(S.sel); setTool('select'); scheduleSave(); recomputeVis(); emitPlayerThrottled(); refreshPanel(); modal.close();
    }});
    const draw=()=>{
      const q=search.value.trim().toLocaleLowerCase('ru');
      tabs.replaceChildren(...groups.map(g=>el('button',{type:'button',class:'creature-tab'+(group===g.id?' is-active':''),'aria-pressed':String(group===g.id),onclick:()=>{group=g.id;chosen=null;draw();tabs.querySelector('.is-active')?.focus();}},g.label,el('span',{},String(g.entries.length)))));
      const entries=groups.find(g=>g.id===group).entries.filter(e=>[e.data.name,e.data.n,e.data.player,e.data.klass,e.data.race].filter(Boolean).join(' ').toLocaleLowerCase('ru').includes(q));
      list.replaceChildren(...entries.map(e=>{
        const used=e.type==='player' && map.tokens.some(t=>t.type==='player' && t.refId===e.id);
        return el('button',{type:'button',class:'creature-option'+(chosen?.id===e.id?' is-selected':''),disabled:used,'aria-pressed':String(chosen?.id===e.id),onclick:()=>{chosen=e;draw();list.querySelector('.is-selected')?.focus();}},el('span',{},e.data.name || e.data.n || 'Без имени'),el('small',{},used?'Уже на карте':([e.data.player,e.data.klass,e.data.race].filter(Boolean).join(' · ') || (e.type==='mob'?'Существо бестиария':e.type==='npc'?'НПС':'Герой'))));
      }));
      if(!entries.length) list.append(el('div',{class:'prop-empty'},q?'Ничего не найдено':'Здесь пока нет записей'));
      place.disabled=!chosen;
    };
    draw();
    modal=openModal({title:'Разместить существо',sub:'Выберите категорию и найдите запись кампании',body:el('div',{class:'creature-picker'},tabs,search,list),foot:[btn('Отмена',{onClick:()=>modal.close()}),place]});
  }

  function duplicateToken(t) {
    if(S.mode!=='play')return;
    if (t.type === 'player') { toast('Героя нельзя добавить на карту дважды', {type:'warn'}); return; }
    if(t.compositeInstanceId){toast('Для копии составного существа разместите его заново из списка НПС.',{type:'warn'});return;}
    const cp = deepClone(t);
    cp.id = uid('t_');
    cp.x = clamp(cp.x + 1, 0, map.cols - cp.cells);
    cp.y = clamp(cp.y + 1, 0, map.rows - cp.cells);
    map.tokens.push(cp);
    scheduleSave(); renderer.paint();
  }
  function addPropAt(p) {
    const iconId = S.propKind || 'chest';
    const pr = newProp({ x: 0, y: 0, icon: iconId, name: (PROPS[iconId] || {}).label || 'Объект' });
    pr.objectKind=S.propType === 'auto' ? objectKind(pr) : S.propType;
    const snap=propSnaps(pr);pr.x=snap?Math.floor(p.x):p.x-pr.cells/2;pr.y=snap?Math.floor(p.y):p.y-pr.cells/2;
    map.props.push(pr);
    S.sel = { type: 'prop', id: pr.id };
    renderer.setSel(S.sel);
    setTool('select'); S.showPanel=true; panel.classList.add('open');
    scheduleSave(); renderer.paint(); emitPlayerThrottled(); refreshPanel();
  }
  function addTemplateAt(p) {
    const kind = S.tplKind || 'circle';
    const sizeFt = parseInt(panel.querySelector('#tplSize')?.value || '30', 10);
    const t = newTemplate({ kind, x: p.x, y: p.y, sizeFt, angle: 0 });
    map.templates.push(t);
    S.sel = { type: 'template', id: t.id };
    renderer.setSel(S.sel);
    scheduleSave(); renderer.paint(); refreshPanel();
  }
  function addLightAt(p) {
    const ft = parseInt(panel.querySelector('#lightFt')?.value || '20', 10);
    const l = newLight({ x: p.x, y: p.y, ft });
    map.lights = map.lights || [];
    map.lights.push(l);
    scheduleSave(); renderer.paint(); refreshPanel();
  }
  function addPinAt(p) {
    const pin = { id: uid('pin_'), x: p.x, y: p.y, title: 'Заметка', text: '' };
    map.pins = map.pins || [];
    map.pins.push(pin);
    scheduleSave(); renderer.paint();
    openPin(pin);
  }
  function openPin(pin) {
    const titleIn = input(pin.title || '', { placeholder: 'Заголовок' });
    const textIn = textarea(pin.text || '', { rows: 6, placeholder: 'Текст заметки для мастера…' });
    const m = openModal({
      title: 'Метка на карте', size: 'sm',
      body: el('div', { class: 'stack-2' }, field('Заголовок', titleIn), field('Заметка', textIn)),
      foot: [
        el('button', { class: 'btn danger', onclick: () => { map.pins = (map.pins || []).filter(p2 => p2.id !== pin.id); m.close(); scheduleSave(); renderer.paint(); } }, 'Удалить'),
        el('button', { class: 'btn', onclick: () => m.close() }, 'Закрыть'),
        el('button', { class: 'btn primary', onclick: () => { pin.title = titleIn.value; pin.text = textIn.value; m.close(); scheduleSave(); renderer.paint(); } }, 'Сохранить'),
      ],
    });
  }
  function removeMapToken(id) {
    for(const group of [...mapGroups(map)])if(group.tokenIds?.includes(id)){
      if(group.version===2 && group.mainTokenId===id){group.detached=true;group.kind='group';syncCompositeInitiative(c,map,group,uid);bus.emit('init:changed');}
      else group.tokenIds=group.tokenIds.filter(key=>key!==id);
    }
    S.selectedTokens.delete(id);map.tokens=map.tokens.filter(t=>t.id!==id);
  }

  function deleteSelected() {
    if (!S.sel) return;
    const { type, id } = S.sel;
    if(!mapCanEditSelection(S.mode,type)){toast('Удаление доступно в соответствующем режиме.',{type:'warn'});return;}
    const apply = () => {
      if (type === 'token') removeMapToken(id);
      if (type === 'prop') map.props = map.props.filter(p => p.id !== id);
      if (type === 'template') map.templates = map.templates.filter(t => t.id !== id);
      if (type === 'light') map.lights = map.lights.filter(l => l.id !== id);
      if (type === 'wall') map.walls = map.walls.filter(w => w.id !== id);
      if (type === 'pin') map.pins = map.pins.filter(p => p.id !== id);
      S.sel = null;
      renderer.setSel(null);
      scheduleSave(); recomputeVis(); renderer.paint(); refreshPanel();
    };
    // токен с привязанным героем удаляем только после подтверждения (если включено)
    const linked = type === 'token' && map.tokens.find(t => t.id === id)?.refId;
    const ask = SettingsStore.get('confirmDelete') !== false;
    if (ask && linked) {
      confirmDialog({ title: 'Убрать токен с карты?', text: 'Запись в кампании останется — исчезнет только фишка на этой карте.', ok: 'Убрать', danger: true })
        .then(yes => { if (yes) apply(); });
      return;
    }
    apply();
  }

  // ---------- лист токена ----------
  // Размер относится к этой фишке на текущей карте, а не к исходному листу существа.
  function setTokenSize(t, value) {
    const n=Number(value), max=Math.max(1,Math.min(20,map.cols,map.rows));
    if (!Number.isFinite(n) || !(n===0.25 || n===0.5 || (Number.isInteger(n) && n>=1))) return false;
    const old=Number(t.cells)||1, next=clamp(n,.25,max);
    const cx=t.x+old/2, cy=t.y+old/2;
    if(old<1 || next<1){
      if(tokenSnaps(t)) {const offset=next<1?(1-next)/2:0;t.x=Math.floor(cx)+offset;t.y=Math.floor(cy)+offset;}
      else {t.x=cx-next/2;t.y=cy-next/2;}
    }
    t.cells=next;
    t.x=clamp(t.x,0,Math.max(0,map.cols-next));
    t.y=clamp(t.y,0,Math.max(0,map.rows-next));
    scheduleSave();refreshSightNow();emitPlayer();
    return true;
  }

  function tokenSizeControl(t) {
    const max=Math.max(1,Math.min(20,map.cols,map.rows));
    const sizeInput=el('input',{class:'input sm',type:'number',min:'0.25',max:String(max),step:'any',value:String(t.cells || 1),'aria-label':'Размер токена в клетках'});
    const label=n=>String(n).replace('.',',');
    const dimension=el('span',{class:'token-size-dimension'},`${label(t.cells || 1)} × ${label(t.cells || 1)}`);
    const update=value=>{setTokenSize(t,value);sizeInput.value=String(t.cells || 1);dimension.textContent=`${label(t.cells || 1)} × ${label(t.cells || 1)}`;};
    const step=direction=>{const n=Number(t.cells)||1;return direction<0?(n<=.5?.25:n===1?.5:n-1):(n<.5?.5:n<1?1:n+1);};
    sizeInput.addEventListener('change',()=>{if(sizeInput.value.trim())update(sizeInput.value);else sizeInput.value=String(t.cells || 1);});
    return el('div',{class:'token-size-control'},
      el('label',{class:'token-size-label'},'Размер токена · клетки'),
      el('div',{class:'row tight token-size-row'},
        el('button',{class:'btn sm',type:'button','aria-label':'Уменьшить размер токена',onclick:()=>update(step(-1))},'−'),
        sizeInput,el('button',{class:'btn sm',type:'button','aria-label':'Увеличить размер токена',onclick:()=>update(step(1))},'+'),dimension),
      el('div',{class:'tiny muted'},'0,25 и 0,5 — маленькие фишки по центру клетки при привязке. От 1 — целые клетки. Только для этой фишки на карте.'));
  }

  function openTokenSize(t) {
    if(!t)return;
    const m=openModal({title:'Размер токена',sub:t.name || 'Существо',size:'sm',body:tokenSizeControl(t),foot:[btn('Готово',{cls:'primary',onClick:()=>m.close()})]});
  }

  function openTokenSheet(t) {
    if (!t) return;
    const linked = t.type === 'player' ? c.hero(t.refId) : t.type === 'npc' ? c.npc(t.refId) : null;
    const nameI = input(t.name, { placeholder: 'Имя' });
    const hpI = input(String(t.hp), { type: 'number' });
    const maxI = input(String(t.maxHp), { type: 'number' });
    const acI = input(String(t.ac), { type: 'number' });
    const initI = input(String(t.init), { type: 'number' });
    const notesI = textarea(t.notes || '', { rows: 3 });
    const speedI = input(t.speed || '', { placeholder: '30 футов' });

    const onChange = () => {
      t.name = nameI.value;
      t.maxHp = Math.max(1, parseInt(maxI.value, 10) || 1);
      const nextHp = clamp(parseInt(hpI.value, 10) || 0, 0, t.maxHp);
      if (nextHp !== t.hp && t.type !== 'player' && tokenRole(t) !== 'object' && compositeForToken(map,t.id)?.version!==2) t.dead = nextHp === 0;
      const previousHp=t.hp;t.hp = nextHp;changePartHp(t,previousHp);
      t.ac = parseInt(acI.value, 10) || 10;
      t.init = parseInt(initI.value, 10) || 0;
      t.notes = notesI.value;
      t.speed = speedI.value;
      scheduleSave(); renderer.paint(); refreshPanel();
      // синхронизация с героем
      if (linked && !t.compositeInstanceId) {
        if (t.type === 'player') {
          linked.hp = t.hp; linked.maxHp = t.maxHp; linked.ac = t.ac; linked.initiative = t.init;
          linked.speed = parseInt(t.speed, 10) || linked.speed;
          c.saveHeroes(); bus.emit('hero:changed', linked);
        } else {
          linked.hp = t.hp; linked.ac = t.ac; c.saveNpcs();
        }
      }
    };

    const body = el('div', { class: 'stack-2' },
      el('div', { class: 'row' },
        el('div', { class: 'avatar lg', style: { background: `linear-gradient(135deg, ${t.color}, #33221a)` } }, initials(t.name)),
        el('div', { class: 'field grow' }, el('label', {}, 'Имя'), nameI),
      ),
      el('div', { class: 'grid cols-4' },
        field('Хиты', hpI), field('Максимум', maxI), field('КД', acI), field('Инициатива', initI),
      ),
      el('div', { class: 'row' },
        el('div', { class: 'field grow' }, el('label', {}, 'Скорость'), speedI),
        el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: t.hidden || null, onchange: (e) => { t.hidden = e.target.checked; onChange(); } }), 'Скрыт от игроков'),
        el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: t.dead || null, onchange: (e) => { t.dead = e.target.checked; onChange(); } }), 'Повержен'),
      ),
      tokenSizeControl(t),
      field('Заметки', notesI),
      el('div', { class: 'row' },
        btn(t.type === 'player' ? 'Лист героя' : t.type === 'npc' ? 'Карточка НПС' : 'Запись бестиария', { onClick: () => { m.close(); openLinkedSheet(t); } }),
        btn('Инициатива', { icon: 'clash', onClick: () => { addTokenToInit(t); } }),
      ),
    );
    [nameI, hpI, maxI, acI, initI, notesI, speedI].forEach(i => i.addEventListener('input', onChange));
    const m = openModal({
      title: linked ? linked.name : t.name, sub: 'Лист токена', size: 'sm', body,
      foot: [
        el('button', { class: 'btn danger', onclick: () => { removeMapToken(t.id); m.close(); scheduleSave(); recomputeVis(); renderer.paint(); refreshPanel(); } }, 'Удалить'),
        el('button', { class: 'btn', onclick: () => openObjectSettings('Настройки токена', () => tokenInspector(t)) }, 'Настройки и рамка'),
        el('button', { class: 'btn', onclick: () => openTokenDesigner(t, m) }, 'Оформление'),
        el('button', { class: 'btn primary', onclick: () => { onChange(); m.close(); saveNow(); } }, 'Готово'),
      ],
    });
  }

  function openLinkedSheet(t) {
    if (t.type === 'player') { header.navigate('heroes', { id: t.refId }); }
    else if (t.type === 'npc') { header.navigate('npcs', { id: t.refId }); }
    else if (t.refId) { header.navigate('bestiary', { id: t.refId }); } else toast('У токена нет привязанного листа — оформите его в «Оформлении»', { type: 'warn' });
  }

  function syncGroupInitiative(group) {
    if(!group)return;
    syncCompositeInitiative(c,map,group,uid);bus.emit('init:changed');
  }
  function changePartHp(t,oldHp,amountDelta=null,options={}){const group=applyCompositeDelta(map,t,oldHp,amountDelta,options);if(group)syncGroupInitiative(group);return group;}
  function openTokenGroups() {
    let modal;
    const body=el('div',{class:'stack-2'});
    const selectMembers=members=>{S.selectedTokens=new Set(members.map(t=>t.id));S.multiSelect=false;modal.close();ribbon._refresh();renderer.paint();};
    const addTurn=async group=>{
      const members=groupMembers(map,group);if(!members.length){toast('В группе нет фишек на карте.',{type:'warn'});return;}
      if(c.initiative.some(cb=>cb.groupId===group.id&&cb.groupMapId===map.id)){toast('Группа уже в инициативе.',{type:'warn'});return;}
      const ids=new Set(members.map(t=>t.id));
      if(c.initiative.some(cb=>cb.groupId&&cb.groupMapId===map.id&&mapGroups(map).some(g=>g.id===cb.groupId&&g.tokenIds?.some(id=>ids.has(id))))){toast('Один из участников уже входит в другую группу с общим ходом.',{type:'warn'});return;}
      const heroIds=new Set(members.filter(t=>t.type==='player'&&t.refId).map(t=>t.refId));
      const duplicates=c.initiative.filter(cb=>ids.has(cb.tokenId)||(cb.heroId&&heroIds.has(cb.heroId)));
      if(duplicates.length&&!await confirmDialog({title:'Объединить ходы?',text:`Из инициативы будут убраны отдельные строки участников (${duplicates.length}); вместо них появится одна строка группы. Фишки и их хиты не изменятся.`,ok:'Объединить'}))return;
      const activeReplaced=duplicates.some(cb=>cb.id===c.meta.activeCombatantId);
      c.initiative=c.initiative.filter(cb=>!duplicates.includes(cb));
      const groupEntryId=uid('cb_');c.initiative.push({id:groupEntryId,name:group.name,init:0,bonus:0,hp:group.kind==='composite'?group.hp:1,maxHp:group.kind==='composite'?group.maxHp:1,isPc:false,groupId:group.id,groupMapId:map.id,groupKind:group.kind,conditions:[],notes:'Общий ход; действия выбирает мастер.'});
      if(activeReplaced){c.meta.activeCombatantId=groupEntryId;c.saveMeta();}
      c.saveInitiative();bus.emit('init:changed');toast('Группа добавлена одной строкой в инициативу.');
    };
    const draw=()=>{
      const groups=mapGroups(map),selected=map.tokens.filter(t=>S.selectedTokens.has(t.id));
      const rows=groups.map(group=>{const members=groupMembers(map,group);const hp=group.kind==='composite'?input(String(group.hp),{type:'number',min:0,max:group.maxHp,step:1,'aria-label':`Общие хиты: ${group.name}`,onchange:e=>{const n=Number(e.target.value);if(!Number.isInteger(n)||n<0||n>group.maxHp){e.target.value=group.hp;toast('Укажите допустимое количество хитов.',{type:'warn'});return;}if(group.version===2){const main=map.tokens.find(t=>t.id===group.mainTokenId);if(main){const old=main.hp;main.hp=n;applyCompositeDelta(map,main,old);syncLinked(main);}}else group.hp=n;syncGroupInitiative(group);scheduleSave();emitPlayer();}}):null;
        return el('div',{class:'token-group-card'},el('strong',{},group.name),el('div',{class:'tiny muted'},`${group.kind==='composite'?'Составное существо':'Группа'} · ${members.length} фишек: ${members.map(t=>t.name).join(', ')||'нет'}`),hp?field(`Общие хиты / ${group.maxHp}`,hp):null,
          el('div',{class:'row tight'},btn('Выделить',{size:'sm',onClick:()=>selectMembers(members)}),btn('В инициативу',{size:'sm',onClick:()=>addTurn(group)}),btn('Удалить группу',{size:'sm',cls:'danger',onClick:async()=>{if(!await confirmDialog({title:'Удалить группу?',text:'Фишки и их хиты останутся. Строка группы будет удалена из инициативы.',ok:'Удалить',danger:true}))return;map.tokenGroups=groups.filter(g=>g!==group);const removed=c.initiative.filter(cb=>cb.groupId===group.id&&cb.groupMapId===map.id);c.initiative=c.initiative.filter(cb=>!removed.includes(cb));if(removed.some(cb=>cb.id===c.meta.activeCombatantId)){c.meta.activeCombatantId=c.initiative[0]?.id||null;c.saveMeta();}c.saveInitiative();bus.emit('init:changed');scheduleSave();draw();}})));
      });
      const name=input('',{'aria-label':'Название группы',placeholder:'Например, Гидра или Стража'}),kind=select([{value:'group',label:'Обычная группа'},{value:'composite',label:'Составное существо — общие и отдельные хиты'}],'group',{'aria-label':'Тип группы'}),hp=input('100',{type:'number',min:1,max:99999,step:1,'aria-label':'Максимум общих хитов'}),hpField=field('Общие хиты существа',hp);hpField.hidden=true;kind.addEventListener('change',()=>{hpField.hidden=kind.value!=='composite';});
      body.replaceChildren(el('p',{class:'tiny muted'},'Выделите несколько фишек через «Выделить несколько» или Shift + щелчок. Перетаскивание выделенной фишки переместит всю выборку. Закреплённые фишки остаются на месте.'),
        el('div',{class:'token-group-card'},el('strong',{},'Игроки'),el('div',{class:'tiny muted'},`Автоматическая группа · ${playerGroup(map).length} фишек`),btn('Выделить игроков',{size:'sm',onClick:()=>selectMembers(playerGroup(map))})),...rows,
        el('div',{class:'token-group-card'},el('strong',{},`Создать из выделенных (${selected.length})`),field('Название',name),field('Тип',kind),hpField,el('p',{class:'tiny muted'},'Для составного существа урон по части уменьшает и её хиты, и общий запас; лечение части также восстанавливает общий запас. Общие хиты можно менять отдельно.'),
        btn('Создать группу',{size:'sm',cls:'primary',onClick:()=>{const title=name.value.trim(),max=Number(hp.value);if(!title||selected.length<2){toast('Введите название и выделите минимум две фишки.',{type:'warn'});return;}if(kind.value==='composite'&&(selected.some(t=>t.type==='player'||compositeForToken(map,t.id))||!Number.isInteger(max)||max<1||max>99999)){toast('Выберите свободные неигровые фишки и общие хиты от 1 до 99999.',{type:'warn'});return;}map.tokenGroups ||= [];map.tokenGroups.push({id:uid('group_'),name:title.slice(0,100),kind:kind.value,tokenIds:selected.map(t=>t.id),...(kind.value==='composite'?{hp:max,maxHp:max}:{})});scheduleSave();saveNow();draw();toast('Группа создана.');}})));
    };draw();modal=openModal({title:'Группы фишек',sub:'Перемещение, общий ход и составные существа',size:'md',body});
  }

  function addTokenToInit(t) {
    if(c.initiative.some(cb=>cb.groupId&&cb.groupMapId===map.id&&mapGroups(map).some(g=>g.id===cb.groupId&&g.tokenIds?.includes(t.id)))){toast('Фишка уже входит в группу с общим ходом.',{type:'warn'});return;}
    c.initiative.push({
      id: uid('cb_'), name: t.name, init: 0, bonus: t.init || 0,
      hp: t.hp, maxHp: t.maxHp, ac: t.ac, isPc: t.type === 'player',
      color: t.color, conditions: [], notes: '', tokenId: t.id, refId: t.refId,
    });
    c.saveInitiative();
    bus.emit('init:changed');
    toast('Добавлен в инициативу');
  }

  function openTokenDesigner(t, parent) {
    parent?.close();
    import('./tokens.js').then(mod => mod.openTokenDesigner(t, { map, renderer, onSave: () => { scheduleSave(); renderer.paint(); refreshPanel(); } }));
  }

  function openPropEditor(pr) {
    const nameI = input(pr.name, {});
    const iconSel = select(Object.entries(PROPS).map(([id, v]) => ({ value: id, label: v.label })), pr.icon);
    const cellsI = input(String(pr.cells), { type: 'number', min: 1, max: 8 });
    const noteI = textarea(pr.notes || '', { rows: 3 });
    const m = openModal({
      title: 'Объект на карте', size: 'sm',
      body: el('div', { class: 'stack-2' },
        field('Название', nameI), field('Вид объекта', iconSel), field('Размер (клетки)', cellsI),
        el('div', { class: 'row' },
          el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: pr.hidden || null }), 'Скрыт от игроков'),
          el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: pr.alwaysVisible || null }), 'Виден вне обзора'),
        ),
        field('Заметка', noteI),
      ),
      foot: [
        el('button', { class: 'btn', onclick: () => m.close() }, 'Отмена'),
        el('button', { class: 'btn primary', onclick: () => {
          pr.name = nameI.value; pr.icon = iconSel.value; pr.cells = clamp(parseInt(cellsI.value, 10) || 1, 1, 8);
          pr.notes = noteI.value;
          pr.hidden = m.box.querySelectorAll('input[type=checkbox]')[0].checked;
          pr.alwaysVisible = m.box.querySelectorAll('input[type=checkbox]')[1].checked;
          m.close(); scheduleSave(); renderer.paint(); refreshPanel();
        } }, 'Сохранить'),
      ],
    });
  }

  // ---------- HUD ----------
  function refreshHud() {
    zoomLabel.textContent = Math.round(v.zoom * 100) + '%';
  }

  const TOOLS = [
    { tool: 'select', icon: 'target', label: 'Выбор', key: 'V', hint: 'Щёлкните токен и перетащите его. Двойной клик — лист персонажа. Пустое место: тяните, чтобы сдвинуть карту.' },
    { tool: 'pan', icon: 'compass', label: 'Панорама', key: ' ', hint: 'Тяните карту мышью. В любом инструменте панорама — пробел или Alt+ЛКМ.' },
    { tool: 'wall', icon: 'wall', label: 'Стена', key: 'S', hint: 'Проведите линию по краю стены — она загородит обзор и движение. Тяните от угла к углу клетки.' },
    { tool: 'door', icon: 'door', label: 'Дверь', key: 'D', hint: 'Проведите короткую линию на месте двери. Дверь можно открыть: правый клик по ней на карте.' },
    { tool: 'fog', icon: 'fog', label: 'Туман', key: 'F', hint: 'Зажмите кнопку и водите по клеткам. Переключатель «Открыть/Скрыть» и радиус — в панели справа.' },
    { tool: 'light', icon: 'sun', label: 'Свет', key: 'L', hint: 'Щёлкните, чтобы поставить источник света. Радиус в футах — в панели справа.' },
    { tool: 'template', icon: 'target', label: 'Шаблон', key: 'T', hint: 'Щёлкните, чтобы положить шаблон заклинания (круг, конус, линия). Размер — в панели.' },
    { tool: 'prop', icon: 'chest', label: 'Объект', key: 'P', hint: 'Выберите объект в панели справа и щёлкните по карте: сундук, дверь, костёр…' },
    { tool: 'ruler', icon: 'ruler', label: 'Линейка', key: 'R', hint: 'Тяните от одной точки до другой — покажет расстояние в футах и клетках.' },
    { tool: 'token', icon: 'plus', label: 'Существо из базы', key: 'N', hint: 'Щёлкните по клетке и выберите героя, НПС или существо из бестиария.' },
    { tool: 'pin', icon: 'note', label: 'Метка', key: 'M', hint: 'Щёлкните, чтобы оставить заметку мастера на карте. Игроки её не видят.' },
  ];

  hud.append(
    el('div', { class: 'row tight' },
      ...TOOLS.map(t => el('button', {
        class: 'btn sm icon ghost' + (S.tool === t.tool ? ' on' : ''),
        title: `${t.label} (${t.key})`, 'data-tool': t.tool,
        onclick: () => setTool(t.tool),
      }, icon(t.icon))),
    ),
    el('div', { class: 'sep', style: { width: '1px', height: '20px', background: 'var(--line)' } }),
    el('button', { class: 'btn sm icon ghost', title: 'Приблизить', onclick: () => zoomAt(1.2, canvas.clientWidth / 2, canvas.clientHeight / 2) }, icon('plus')),
    zoomLabel,
    el('button', { class: 'btn sm icon ghost', title: 'Отдалить', onclick: () => zoomAt(1 / 1.2, canvas.clientWidth / 2, canvas.clientHeight / 2) }, icon('minus', 'i')),
    el('button', { class: 'btn sm ghost', title: 'По размеру (0)', onclick: fit }, 'По размеру'),
    el('button', { class: 'btn sm ghost', title: 'Панель', onclick: () => { S.showPanel = !S.showPanel; panel.classList.toggle('open', S.showPanel); } }, icon('menu')),
  );
  // иконки plus/minus
  hud.querySelectorAll('[title="Отдалить"]').forEach(b => b.replaceChildren(icon('minus', 'i')));
  if (!document.getElementById('i-minus')) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('style', 'display:none');
    s.innerHTML = '<symbol id="i-minus" viewBox="0 0 24 24"><path d="M5 12h14"/></symbol>';
    document.body.append(s);
  }

  function refreshInfo() {
    const vis = renderer.state.lastVis;
    const parts = [];
    parts.push(`<b>${map.name}</b>`);
    parts.push(`${map.cols}×${map.rows} · ${map.gridSize}px · ${map.feetPerCell} фт/клетка`);
    if (!map.fogOn) parts.push('туман выключен');
    else if (!map.visionMode) parts.push('туман: вручную');
    else parts.push(`обзор: ${vis ? vis.size : 0} клеток`);
    parts.push(`токенов: ${map.tokens.length}`);
    const hiddenCount = map.tokens.filter(t => t.hidden).length;
    if (hiddenCount) parts.push(`скрыто: ${hiddenCount}`);
    info.innerHTML = parts.join('<br>');
  }

  function updateHpInfo() {
    const t = S.sel?.type === 'token' ? map.tokens.find(x => x.id === S.sel.id) : null;
    if (t) info.innerHTML = `<b>${t.name}</b><br>ХП ${t.hp}/${t.maxHp} · КД ${t.ac} · Иниц. ${t.init}`;
    else refreshInfo();
  }

  // ---------- панель ----------
  function openObjectSettings(title, content) {
    openModal({title, sub:'Настройки выбранного объекта', size:'md', body:content()});
  }

  function panelGroup(id, label, iconName, ...children) {
    const details=el('details', {class:'map-panel-group', open:S.panelGroups[id] || null,
      ontoggle:e=>{ S.panelGroups[id]=e.currentTarget.open; }},
      el('summary', {}, el('span',{class:'map-panel-group-icon'},icon(iconName)), el('span',{class:'map-panel-group-title'},label), icon('chevron-down','i map-panel-group-chevron')),
      el('div',{class:'map-panel-group-body'},...children));
    return details;
  }

  function refreshPanel() {
    ribbon._refresh?.();
    const sections = [];

    // состояние (быстрые действия)
    if(S.mode==='play') sections.push(panelGroup('visibility', 'Видимость игроков', 'eye',
      el('div', { class: 'kicker' }, el('span', {}, 'Быстро'), el('button', { class: 'btn sm ghost', title: 'Как пользоваться картой', onclick: mapGuide }, icon('scroll'))),
      el('div', { class: 'grid cols-2', style: { gap: '6px' } },
        btn('Скрыть всё', { icon: 'eye-off', size: 'sm', onClick: () => { map.fog = {}; map.explored = {}; map.fogOn = true; map.visionMode = false; scheduleSave(); recomputeVis(); renderer.paint(); refreshPanel(); toast('Карта скрыта от игроков'); } }),
        btn('Открыть всё', { icon: 'eye', size: 'sm', onClick: () => { map.fogOn = false; scheduleSave(); recomputeVis(); renderer.paint(); refreshPanel(); toast('Туман выключен'); } }),
        btn('Сквозь стены', { icon: 'flame', size: 'sm', onClick: () => { map.visionMode = !map.visionMode; map.fogOn = true; scheduleSave(); recomputeVis(); refreshPanel(); } }),
        btn('Показать игрокам', { icon: 'screen', size: 'sm', cls: 'soft', onClick: () => header.navigate('table', { mode: 'map' }) }),
      ),
    ));

    // локации
    const locSection = panelGroup('locations', 'Локации', 'map',
      el('div', { class: 'kicker' }, el('span', {}, 'Локации'), el('button', { class: 'btn sm ghost', title: 'Новая локация', disabled:S.mode!=='setup', onclick: addLocation }, icon('plus'))),
      el('div', { class: 'token-list' },
        ...c.maps.map(m => el('div', {
          class: 'token-card' + (m.id === map.id ? ' on' : ''),
          onclick: () => { c.meta.activeMapId = m.id; c.saveMeta(); setMap(m); },
          ondblclick: () => renameLocation(m),
        },
          el('div', { class: 'tok', style: { background: 'var(--panel-3)', color: 'var(--gold)' } }, icon('map')),
          el('div', { class: 'grow' },
            el('div', { class: 'n' }, m.name),
            el('div', { class: 's' }, `${m.cols}×${m.rows} · ${m.tokens.length} токенов`),
          ),
          el('button', { class: 'btn sm icon ghost', title: 'Настройки', disabled:S.mode!=='setup', onclick: (e) => { e.stopPropagation(); openMapSettings(m); } }, icon('settings')),
        )),
      ),
    );
    sections.push(locSection);

    if(S.mode==='play' && (map.lingeringEffects||[]).length) {
      const update=()=>{scheduleSave();renderer.paint();emitPlayerThrottled();refreshPanel();};
      sections.push(el('section',{},el('div',{class:'kicker'},'Длительные эффекты'),el('div',{class:'tiny muted'},'В режиме игры перетащите золотую точку на карте. Игроки её не видят.'),...(map.lingeringEffects||[]).map(f=>{
        const a=f.area;const number=(name,value,change,min,max)=>el('label',{class:'field grow'},el('span',{class:'tiny'},name),el('input',{class:'input sm',type:'number',value:String(value),min,max,step:'0.5',onchange:e=>{const n=Number(e.target.value);if(Number.isFinite(n)&&n>=min&&n<=max){change(n);update();}}}));
        return el('div',{class:'stack-2'},el('b',{},f.label||'Эффект'),el('label',{class:'check'},el('input',{type:'checkbox',checked:f.enabled!==false,onchange:e=>{f.enabled=e.target.checked;update();}}),'Эффект включён'),
          el('label',{class:'check'},el('input',{type:'checkbox',checked:!f.hidden,onchange:e=>{f.hidden=!e.target.checked;update();}}),'Показывать игрокам (с учётом тумана)'),
          el('div',{class:'row'},number('X, клетки',a.x,n=>a.x=n,0,map.cols),number('Y, клетки',a.y,n=>a.y=n,0,map.rows)),
          el('div',{class:'row'},number('Размер, футы',a.size*(map.feetPerCell||5),n=>a.size=n/(map.feetPerCell||5),1,2000),number('Ширина, футы',a.width*(map.feetPerCell||5),n=>a.width=n/(map.feetPerCell||5),1,500)),
          number('Угол, градусы',Math.round(a.angle*180/Math.PI),n=>a.angle=n*Math.PI/180,-360,360),
          btn('Удалить эффект',{size:'sm',cls:'danger',onClick:()=>{map.lingeringEffects=map.lingeringEffects.filter(x=>x.id!==f.id);update();}}));
      })));
    }
    // инспектор
    const sel = S.sel;
    let inspector = null;
    if (sel?.type === 'token') inspector = tokenInspector(map.tokens.find(t => t.id === sel.id));
    else if (sel?.type === 'prop') inspector = propInspector(map.props.find(p => p.id === sel.id));
    else if (sel?.type === 'light') inspector = lightInspector((map.lights || []).find(l => l.id === sel.id));
    else if (sel?.type === 'template') inspector = templateInspector(map.templates.find(t => t.id === sel.id));
    if(sel?.type==='wall' && S.mode==='edit') {
      const w=map.walls.find(x=>x.id===sel.id);
      if(w){const changed=()=>{scheduleSave();recomputeVis();renderer.paint();emitPlayer();};
        sections.unshift(el('section',{},el('div',{class:'kicker'},w.kind==='door'?'Дверь':'Стена'),
          el('div',{class:'tiny muted'},'Перетащите стену целиком или её круглые концы. Золотая отметка показывает сторону, с которой возвышенность закрывает обзор.'),
          w.kind!=='door'?field('Тип стены',select([{value:'wall',label:'Стена — обзор закрыт с двух сторон'},{value:'elevation',label:'Возвышенность — обзор закрыт с одной стороны'},{value:'grate',label:'Решётка — обзор через просветы'}],['wall','elevation','grate'].includes(w.kind)?w.kind:'wall',{'aria-label':'Тип стены',onchange:e=>{w.kind=e.target.value;w.blocksVision=undefined;changed();}})):btn(w.open?'Закрыть дверь':'Открыть дверь',{size:'sm',onClick:()=>{w.open=!w.open;changed();}}),
          w.kind==='elevation'?btn('Поменять закрытую сторону',{size:'sm',onClick:()=>{w.visionSide=w.visionSide===-1?1:-1;changed();}}):null,
          btn('Удалить стену',{size:'sm',cls:'danger',onClick:deleteSelected})));}
    }
    if (S.tool !== 'prop' && sel?.type === 'prop' && map.props.some(p=>p.id===sel.id)) {
      const pr=map.props.find(p=>p.id===sel.id);
      const update=()=>{scheduleSave();renderer.paint();emitPlayerThrottled();};
      const rotate=n=>{pr.rotation=((Number(pr.rotation)||0)+n+360)%360;update();};
      const resize=n=>{ const centerX=pr.x+pr.cells/2,centerY=pr.y+pr.cells/2;pr.cells=clamp(Math.round((pr.cells+n)*2)/2,.5,8);pr.x=centerX-pr.cells/2;pr.y=centerY-pr.cells/2;update();};
      sections.push(el('section',{},el('div',{class:'kicker'},pr.name || 'Объект'),
        el('label',{class:'check'},el('input',{type:'checkbox',checked:propSnaps(pr),'aria-label':'Привязка объекта к сетке',onchange:e=>{pr.snapToGrid=e.target.checked;update();}}),'Привязывать объект к сетке'),
        el('div',{class:'tiny muted'},'Перетащите объект или потяните за угол. Двойной щелчок или ПКМ — все настройки.'),
        el('div',{class:'row tight'},btn('↶ 45°',{size:'sm',onClick:()=>rotate(-45)}),el('span',{class:'tiny'},`${pr.rotation||0}°`),btn('↷ 45°',{size:'sm',onClick:()=>rotate(45)})),
        el('div',{class:'row tight'},btn('−',{size:'sm',onClick:()=>resize(-.5)}),el('span',{class:'tiny'},`${Math.round(pr.cells*100)/100} клеток`),btn('+',{size:'sm',onClick:()=>resize(.5)})),
        el('label',{class:'check'},el('input',{type:'checkbox',checked:!pr.hidden && pr.alwaysVisible || null,onchange:e=>{pr.hidden=false;pr.alwaysVisible=e.target.checked;update();}}),'Показывать игрокам'),
        el('div',{class:'row tight'},btn('Настройки',{size:'sm',onClick:()=>openObjectSettings('Объект',()=>propInspector(pr))}),btn('Ещё объект',{size:'sm',onClick:()=>setTool('prop')}),btn('Удалить',{size:'sm',cls:'danger',onClick:()=>{map.props=map.props.filter(x=>x.id!==pr.id);S.sel=null;renderer.setSel(null);update();}}))));
    } else if (sel?.type === 'token' && S.tool !== 'prop' && S.tool !== 'token' && map.tokens.some(t=>t.id===sel.id)) {
      const t=map.tokens.find(t=>t.id===sel.id);
      sections.unshift(el('section',{},el('div',{class:'kicker'},t.name || 'Существо'),
        tokenSizeControl(t),
        tokenRole(t)==='object' ? el('label',{class:'check'},el('input',{type:'checkbox',checked:t.snapToGrid!==false,'aria-label':'Привязка токена объекта к сетке',onchange:e=>{t.snapToGrid=e.target.checked;scheduleSave();}}),'Привязывать токен объекта к сетке') : null,
        el('div',{class:'tiny muted'},'Перетащите фишку. Изменения и оформление — в листе токена.'),
        el('div',{class:'row tight'},btn('Хиты',{icon:'heart',size:'sm',onClick:()=>openQuickHp(t)}),btn('Лист токена',{icon:'edit',size:'sm',onClick:()=>openTokenSheet(t)}),btn('Оформление',{icon:'image',size:'sm',onClick:()=>openTokenDesigner(t)}),btn('Настройки токена',{size:'sm',onClick:()=>openObjectSettings('Токен',()=>tokenInspector(t))})),
        el('div',{class:'row tight'},btn(t.hidden?'Показать игрокам':'Скрыть от игроков',{icon:t.hidden?'eye':'eye-off',size:'sm',onClick:()=>{t.hidden=!t.hidden;scheduleSave();recomputeVis();renderer.paint();emitPlayerThrottled();}}),...(S.mode==='play'?[btn('Убрать с карты',{icon:'trash',size:'sm',cls:'danger',onClick:deleteSelected})]:[]))));
    } else if (inspector && S.tool !== 'prop' && S.tool !== 'token') sections.push(el('section', {}, el('div', {class:'tiny muted'}, 'Объект выбран. Настройки доступны по правой кнопке мыши.'), btn('Настроить объект', {size:'sm', onClick:()=>openObjectSettings('Настройки объекта',()=>sel.type === 'token' ? tokenInspector(map.tokens.find(t=>t.id===sel.id)) : sel.type === 'prop' ? propInspector(map.props.find(p=>p.id===sel.id)) : sel.type === 'light' ? lightInspector((map.lights || []).find(l=>l.id===sel.id)) : templateInspector(map.templates.find(t=>t.id===sel.id)))})));
    else if(S.mode==='setup') sections.push(panelGroup('layers', 'Слои и сетка', 'layers', layersSection()));

    if (S.tool === 'token') sections.push(el('section', {}, el('div',{class:'kicker'},'Добавить существо'), el('div',{class:'tiny muted'},'Щёлкните клетку на карте и выберите героя, НПС или существо из Бестиария.'), btn('Отмена',{size:'sm',onClick:()=>setTool('select')})));

    // инструменты тумана
    if (S.tool === 'fog') {
      sections.push(el('section', {},
        el('div', { class: 'kicker' }, 'Кисть тумана'),
        el('div', { class: 'seg', style: { width: '100%' } },
          el('button', { class: S.brushMode === 'reveal' ? 'on' : '', onclick: () => { S.brushMode = 'reveal'; refreshPanel(); }, style: { flex: 1 } }, 'Открыть'),
          el('button', { class: S.brushMode === 'hide' ? 'on' : '', onclick: () => { S.brushMode = 'hide'; refreshPanel(); }, style: { flex: 1 } }, 'Скрыть'),
        ),
        el('div', { class: 'field', style: { marginTop: '8px' } },
          el('label', {}, 'Радиус: ' + S.fogBrush),
          el('input', { type: 'range', min: 0, max: 6, value: String(S.fogBrush), oninput: (e) => { S.fogBrush = parseInt(e.target.value, 10); e.target.previousElementSibling.textContent = 'Радиус: ' + S.fogBrush; } }),
        ),
      ));
    }
    // настройки шаблона/света
    if (S.tool === 'template') {
      sections.push(el('section', {},
        el('div', { class: 'kicker' }, 'Шаблон'),
        el('div', { class: 'seg', style: { width: '100%' } },
          ...['circle', 'cone', 'line', 'square'].map(k => el('button', {
            class: (S.tplKind || 'circle') === k ? 'on' : '', onclick: () => { S.tplKind = k; refreshPanel(); },
          }, { circle: 'Круг', cone: 'Конус', line: 'Линия', square: 'Квадрат' }[k])),
        ),
        el('div', { class: 'field', style: { marginTop: '8px' } }, el('label', {}, 'Размер, футов'),
          el('input', { class: 'input sm', id: 'tplSize', type: 'number', value: '30' })),
      ));
    }
    if (S.tool === 'light') {
      sections.push(el('section', {},
        el('div', { class: 'kicker' }, 'Свет'),
        el('div', { class: 'field' }, el('label', {}, 'Радиус, футов'),
          el('input', { class: 'input sm', id: 'lightFt', type: 'number', value: '20' })),
      ));
    }
    if (S.tool === 'prop') {
      sections.unshift(el('section', {class:'prop-library-section'},
        el('div',{class:'prop-library-heading'},
          el('span',{class:'prop-library-icon'},icon('chest')),
          el('div',{},el('div',{class:'prop-library-title'},'Объекты'),el('div',{class:'prop-library-subtitle'},'Выберите и нажмите на карту'))),
        field('Размещение', select([{value:'auto',label:'По умолчанию для объекта'},{value:'decoration',label:'Декорация без рамки'},{value:'interactive',label:'Интерактивный объект'}], S.propType, {'aria-label':'Тип размещаемого объекта',onchange:e=>{S.propType=e.target.value;}})),
        makePropPicker({ selected:S.propKind || 'chest', initialGroup:S.propGroup, initialSearch:S.propSearch,
          onGroup:id=>{S.propGroup=id;}, onSearch:value=>{S.propSearch=value;},
          onChoose:id=>{S.propKind=id; S.propGroup=PROP_GROUPS.find(g=>g.items.includes(id))?.id || S.propGroup;} }),
      ));
    }

    // мини-подсказки
    sections.push(el('section', {},
      el('div', { class: 'tiny faint' },
        'Пробел — панорама · Alt+ЛКМ — панорама · колесо — зум · ПКМ — контекстное меню · двойной клик по токену — лист',
      ),
    ));

    panel.replaceChildren(...sections);
    S.handler = () => refreshPanel();
  }

  // короткая инструкция: что нажимать, чтобы карта работала
  function mapGuide() {
    const row = (k, text) => el('div', { class: 'guide-row' }, el('span', { class: 'guide-k' }, k), el('span', {}, text));
    const mm = openModal({
      title: 'Как пользоваться картой', sub: 'Четыре режима работы', size: 'md',
      body: el('div', { class: 'stack-2 guide' },
        row('1', 'Настройка карты — выберите фон, размер поля и клеток.'),
        row('2', 'Редактирование — размещайте, двигайте и поворачивайте объекты, создавайте стены и свет.'),
        row('3', 'Подземелье — создавайте комнаты и расширяйте их через проходы.'),
        row('4', 'Игра — добавляйте существ, управляйте туманом и открывайте двери.'),
        row('5', 'Токены можно перетаскивать в любом режиме; добавление доступно только в игре.'),
        el('div', { class: 'divider' }),
        el('div', { class: 'tiny faint' }, 'Пробел или Alt+ЛКМ — панорама · колесо — зум · ПКМ — меню · Delete — удалить · Esc — отменить'),
      ),
      foot: [el('button', { class: 'btn primary', onclick: () => mm.close() }, 'Понятно')],
    });
  }

  // A shared compact picker: one category at a time, with optional global search.
  let propPickerId = 0;
  function makePropPicker({selected, initialGroup, initialSearch='', onGroup=()=>{}, onSearch=()=>{}, onChoose}) {
    const radioName = `prop-kind-${++propPickerId}`;
    const labels={architecture:['Архитектура','wall'],furniture:['Мебель','home'],storage:['Запасы','chest'],crypt:['Гробницы','skull'],light:['Освещение','flame'],magic:['Магия','sparkles'],details:['Следы','image'],markers:['Метки','scroll']};
    let current=selected, group=PROP_GROUPS.find(g=>g.id===initialGroup)?.id || PROP_GROUPS.find(g=>g.items.includes(selected))?.id || 'storage';
    const tabs=el('div',{class:'prop-categories','aria-label':'Категории объектов'});
    const cards=el('div',{class:'prop-card-grid'});
    const count=el('div',{class:'prop-results'});
    const search=el('input',{class:'prop-search-input',type:'search',placeholder:'Найти объект…','aria-label':'Поиск объектов',value:initialSearch});
    const draw=()=>{
      const q=search.value.trim().toLocaleLowerCase('ru');
      tabs.replaceChildren(...PROP_GROUPS.map(g=>el('button',{class:'prop-category'+(group===g.id && !q?' is-active':''),type:'button',title:g.label,'aria-pressed':String(group===g.id&&!q),onclick:()=>{group=g.id;search.value='';onSearch('');onGroup(group);draw();tabs.querySelector('.is-active')?.focus();}},icon(labels[g.id][1]),el('span',{},labels[g.id][0]))));
      const active=PROP_GROUPS.find(g=>g.id===group) || PROP_GROUPS[0];
      const ids=(q ? PROP_GROUPS.flatMap(g=>g.items) : active.items).filter(id=>PROPS[id].label.toLocaleLowerCase('ru').includes(q));
      count.replaceChildren(el('strong',{},q ? 'Результаты поиска' : active.label),el('span',{},String(ids.length)));
      cards.replaceChildren(...ids.map(id=>{
        const selectedNow=id===current;
        const node=el('label',{class:'prop-card'+(selectedNow?' is-selected':''),title:PROPS[id].label},
          el('input',{type:'radio',name:radioName,value:id,'data-prop':id,checked:selectedNow || null,onchange:()=>{current=id;onChoose(id);draw();cards.querySelector('input:checked')?.focus();}}),
          el('span',{class:'prop-card-art'},propThumbnail(id)),el('span',{class:'prop-card-label'},PROPS[id].label),
          selectedNow ? el('span',{class:'prop-card-check','aria-hidden':'true'},icon('check')) : null);
        return node;
      }));
      if(!ids.length)cards.append(el('div',{class:'prop-empty'},'Ничего не найдено. Попробуйте другое название.'));
    };
    search.addEventListener('input',()=>{onSearch(search.value);draw();});draw();
    return el('div',{class:'prop-picker'},el('div',{class:'prop-search'},icon('search'),search),tabs,count,cards);
  }

  function propThumbnail(id) {
    return (DUNGEON_PROP_ART[id] || PROP_ART[id])
      ? el('img', { src: DUNGEON_PROP_ART[id] || PROP_ART[id], alt: '', loading: 'lazy', style: { width: '40px', height: '40px', objectFit: 'contain', borderRadius: '6px' } })
      : el('span', { style: { fontSize: '23px' } }, propEmoji(id));
  }

  function propEmoji(id) {
    return { chest: '🧰', door: '🚪', stairs: '🪜', bed: '🛏️', fire: '🔥', barrel: '🛢️', potion: '🧪', weapon: '⚔️', trap: '⚠️', quest: '❕', note: '📜', grave: '🪦' }[id] || '◻';
  }

  function layersSection() {
    return el('div', {},
      el('div', { class: 'kicker' }, 'Слои и настройки'),
      el('div', { class: 'stack-2' },
        toggleRow('Сетка', map.gridVisible, v2 => { map.gridVisible = v2; scheduleSave(); renderer.paint(); }),
        toggleRow('Привязка к клеткам', map.snap, v2 => { map.snap = v2; scheduleSave(); }),
        toggleRow('Туман войны', map.fogOn, v2 => { map.fogOn = v2; scheduleSave(); recomputeVis(); renderer.paint(); }),
        toggleRow('Зрение по свету', map.visionMode, v2 => { map.visionMode = v2; scheduleSave(); recomputeVis(); renderer.paint(); }),
        el('div', { class: 'divider' }),
        toggleRow('Стены', map.layers?.walls !== false, v2 => { map.layers.walls = v2; scheduleSave(); renderer.paint(); }),
        toggleRow('Объекты', map.layers?.props !== false, v2 => { map.layers.props = v2; scheduleSave(); renderer.paint(); }),
        toggleRow('Шаблоны', map.layers?.templates !== false, v2 => { map.layers.templates = v2; scheduleSave(); renderer.paint(); }),
        toggleRow('Токены', map.layers?.tokens !== false, v2 => { map.layers.tokens = v2; scheduleSave(); renderer.paint(); }),
        el('div', { class: 'row', style: { marginTop: '4px' } },
          btn('Настройки локации', { icon: 'settings', size: 'sm', onClick: () => openMapSettings(map) }),
        ),
      ),
    );
  }

  function toggleRow(label, value, onChange) {
    const inEl = el('input', { type: 'checkbox', checked: value || null, onchange: (e) => onChange(e.target.checked) });
    return el('label', { class: 'switch' }, inEl, el('span', { class: 'grow' }, label));
  }

  function tokenInspector(t) {
    if (!t) return layersSection();
    const hpBar = el('div', { class: 'hp-bar' });
    const hpFill = el('i');
    hpBar.append(hpFill);
    const update = () => {
      const frac = clamp(t.hp / Math.max(1, t.maxHp), 0, 1);
      hpFill.style.width = (frac * 100) + '%';
      hpBar.className = 'hp-bar' + (frac <= 0.25 ? ' low' : frac <= 0.5 ? ' mid' : '');
    };
    update();
    const hpInput = el('input', { class: 'input xs', type: 'number', value: String(t.hp) });
    const maxInput = el('input', { class: 'input xs', type: 'number', value: String(t.maxHp) });
    const damage = (amount) => {
      const previousHp=t.hp;t.hp = clamp(t.hp - amount, 0, t.maxHp);changePartHp(t,previousHp,-amount);
      if (t.hp === 0 && compositeForToken(map,t.id)?.version!==2) t.dead = true;
      hpInput.value = t.hp;
      update();
      scheduleSave(); renderer.paint(); refreshPanel();
      syncLinked(t);
    };
    const heal = (amount) => {
      const previousHp=t.hp;t.hp = clamp(t.hp + amount, 0, t.maxHp);changePartHp(t,previousHp);
      if (t.hp > 0 && compositeForToken(map,t.id)?.version!==2) t.dead = false;
      hpInput.value = t.hp;
      update();
      scheduleSave(); renderer.paint(); refreshPanel();
      syncLinked(t);
    };
    hpInput.addEventListener('change', () => { const previousHp=t.hp;t.hp = clamp(parseInt(hpInput.value, 10) || 0, 0, t.maxHp); changePartHp(t,previousHp);if (t.type !== 'player' && tokenRole(t) !== 'object' && compositeForToken(map,t.id)?.version!==2) t.dead = t.hp === 0; update(); scheduleSave(); renderer.paint(); syncLinked(t); });
    maxInput.addEventListener('change', () => { const previousHp=t.hp;t.maxHp = Math.max(1, parseInt(maxInput.value, 10) || 1); t.hp = clamp(t.hp, 0, t.maxHp); changePartHp(t,previousHp);if (t.type !== 'player' && tokenRole(t) !== 'object' && compositeForToken(map,t.id)?.version!==2) t.dead = t.hp === 0; hpInput.value = t.hp; update(); scheduleSave(); renderer.paint(); syncLinked(t); });

    const nameIn = el('input', { class: 'input', value: t.name, onchange: (e) => { t.name = e.target.value; scheduleSave(); renderer.paint(); refreshPanel(); } });

    const conds = el('div', { class: 'chips' });
    const CONDS = ACTION_CONDITIONS;
    const renderConds = () => conds.replaceChildren(...CONDS.map(cd => el('button', {
      class: 'chip' + ((t.conditions || []).includes(cd) ? ' on' : ''),
      onclick: () => {
        t.conditions = t.conditions || [];
        if (t.conditions.includes(cd)) t.conditions = t.conditions.filter(x => x !== cd);
        else t.conditions.push(cd);
        const linked=applyTokenConditions(c,t,t.conditions);
        if(linked.heroes){c.saveHeroes();bus.emit('hero:changed');}
        if(linked.initiative){c.saveInitiative();bus.emit('init:changed');}
        scheduleSave(); renderConds(); renderer.paint(); emitPlayerThrottled();
      },
    }, cd)));
    renderConds();

    return el('div', { class: 'inspector' },
      el('div', { class: 'kicker' }, 'Токен'),
      el('div', { class: 'tok-preview' },
        el('div', { class: 'tok', style: { background: `linear-gradient(135deg, ${t.color}, #2a1e17)` } }, initials(t.name)),
        nameIn,
      ),
      field('Сопротивления этого токена', input(Array.isArray(t.damageResistances) ? t.damageResistances.join(', ') : (t.damageResistances || ''), {placeholder:'Например: огонь, холод', 'aria-label':'Сопротивления токена', onchange:e=>{t.damageResistances=e.target.value.trim();scheduleSave();}}), {hint:'Дополняют сопротивления связанной записи кампании; условия проверяйте вручную.'}),
      field('Роль и форма', select([
        { value: 'hero', label: 'Герой · шестиугольник' }, { value: 'enemy', label: 'Враг · круг' },
        { value: 'ally', label: 'Союзник · восьмиугольник' }, { value: 'neutral', label: 'Нейтральный · восьмиугольник' },
        { value: 'object', label: 'Объект · квадрат' },
      ], tokenRole(t), { onchange: e => { t.role = e.target.value; scheduleSave(); renderer.paint(); refreshPanel(); } })),
      field('Цвет рамки', el('input', { type: 'color', class: 'input sm', value: t.frameColor || t.color || '#b08948', 'aria-label': 'Цвет рамки токена', onchange: e => { t.frameColor = e.target.value; scheduleSave(); renderer.paint(); } })),
      field('Материал рамки', select(FRAME_STYLES, t.frameStyle || 'metal', { 'aria-label': 'Материал рамки токена', onchange: e => { t.frameStyle = e.target.value; scheduleSave(); renderer.paint(); } })),
      specialFrameOptions(t).length > 1 ? field('Особая рамка', select(specialFrameOptions(t), t.specialFrame || 'none', { 'aria-label': 'Особая рамка', onchange: e => { t.specialFrame = e.target.value; scheduleSave(); renderer.paint(); } })) : null,
      t.type !== 'player' && tokenRole(t) !== 'object' ? field('Останки', select([{ value: 'auto', label: 'Автоматически по размеру' }, ...REMAINS_STYLES], t.remainsStyle || 'auto', { 'aria-label': 'Вид останков', onchange: e => { t.remainsStyle = e.target.value === 'auto' ? '' : e.target.value; scheduleSave(); renderer.paint(); } })) : null,
      t.type !== 'player' && tokenRole(t) !== 'object' ? field('Поворот останков', select(REMAINS_ROTATIONS, typeof t.remainsRotation === 'number' && Number.isFinite(t.remainsRotation) ? String(t.remainsRotation) : 'auto', { 'aria-label': 'Поворот останков', onchange: e => { t.remainsRotation = e.target.value === 'auto' ? null : Number(e.target.value); scheduleSave(); renderer.paint(); } })) : null,
      t.type !== 'player' && tokenRole(t) !== 'object' ? field('Отражение останков', select(REMAINS_FLIPS, REMAINS_FLIPS.some(o => o.value === t.remainsFlip) ? t.remainsFlip : 'auto', { 'aria-label': 'Отражение останков', onchange: e => { t.remainsFlip = e.target.value === 'auto' ? '' : e.target.value; scheduleSave(); renderer.paint(); } })) : null,
      el('div', { class: 'stack-2' },
        el('div', { class: 'spread' }, el('span', { class: 'tiny muted' }, 'Хиты'), el('div', { class: 'hp-inline' }, hpInput, el('span', { class: 'muted' }, '/'), maxInput)),
        hpBar,
        el('div', { class: 'row tight' },
          ...[-10, -5, -1].map(n => el('button', { class: 'btn sm', onclick: () => damage(-n) }, String(n))),
          ...['+1', '+5'].map(s => el('button', { class: 'btn sm soft', onclick: () => heal(parseInt(s, 10)) }, s)),
        ),
        el('div', { class: 'attrs' },
          el('div', { class: 'mini' }, el('label', {}, 'КД'), el('input', { class: 'input xs', type: 'number', value: String(t.ac), onchange: (e) => { t.ac = parseInt(e.target.value, 10) || 10; scheduleSave(); syncLinked(t); } })),
          el('div', { class: 'mini' }, el('label', {}, 'Инициатива'), el('input', { class: 'input xs', type: 'number', value: String(t.init), onchange: (e) => { t.init = parseInt(e.target.value, 10) || 0; scheduleSave(); } })),
          el('div', { class: 'mini' }, el('label', {}, 'Размер токена (клеток)'), el('input', { class: 'input xs', type: 'number', min: 0.25, max: Math.min(20,map.cols,map.rows), step: 'any', value: String(t.cells || 1), 'aria-label': 'Размер токена в настройках', onchange: (e) => { if(!e.target.value.trim() || !setTokenSize(t,e.target.value))e.target.value=String(t.cells || 1); else e.target.value=String(t.cells); } })),
          el('div', { class: 'mini' }, el('label', {}, 'Ночное зрение, фт'), el('input', { class: 'input xs', type: 'number', value: String(t.visionFt || 0), onchange: (e) => { t.visionFt = parseInt(e.target.value, 10) || 0; scheduleSave(); refreshSightNow(); emitPlayerThrottled(); } })),
        ),
        el('div', { class: 'swatch-row' }, ...['#d99b4a', '#7c2a2c', '#70a3a2', '#7fa66e', '#8a6fa8', '#8d7a66', '#c9a227', '#c96a6a', '#6fb0aa', '#7b9dd4'].map(col =>
          el('button', { style: { width: '22px', height: '22px', borderRadius: '50%', background: col, border: col === t.color ? '2px solid var(--ink)' : '2px solid transparent', cursor: 'pointer' }, onclick: () => { t.color = col; scheduleSave(); renderer.paint(); refreshPanel(); } }))),
        el('div', { class: 'row tight' },
          el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: t.hidden || null, onchange: (e) => { t.hidden = e.target.checked; scheduleSave(); recomputeVis(); renderer.paint(); } }), 'Скрыт'),
          el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: t.dead || null, onchange: (e) => { t.dead = e.target.checked; scheduleSave(); renderer.paint(); } }), 'Повержен'),
        ),
        // закреплённый токен не перетаскивается: без этой галочки замок было не снять
        el('div', { class: 'row tight' },
          el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: t.locked || null, onchange: (e) => { t.locked = e.target.checked; scheduleSave(); refreshPanel(); } }), 'Закрепить (не двигать)'),
        ),
        el('div', { class: 'row tight' },
          el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: t.auraOn || null, onchange: (e) => { t.auraOn = e.target.checked; scheduleSave(); renderer.paint(); } }), 'Аура'),
          el('input', { class: 'input xs', style: { width: '58px' }, type: 'number', value: String(t.auraFt || 10), title: 'Радиус ауры, фт', onchange: (e) => { t.auraFt = parseInt(e.target.value, 10) || 10; scheduleSave(); renderer.paint(); } }),
        ),
        field('Вид ауры', select(AURA_STYLES, AURA_STYLES.some(a => a.value === t.auraStyle) ? t.auraStyle : 'magic', { 'aria-label': 'Вид ауры', onchange: e => { t.auraColor = auraSuggestedColor(t.auraStyle, t.auraColor, e.target.value); t.auraStyle = e.target.value; scheduleSave(); renderer.paint(); } })),
        field('Цвет ауры', el('div', { class: 'row tight' },
          el('input', { type: 'color', class: 'input sm', value: t.auraColor || '#70a3a2', 'aria-label': 'Цвет ауры', onchange: e => { t.auraColor = e.target.value; scheduleSave(); renderer.paint(); } }),
          btn('Сбросить цвет', { size: 'sm', onClick: () => { t.auraColor = AURA_COLORS[t.auraStyle] || AURA_COLORS.magic; scheduleSave(); renderer.paint(); } }))),
        field('Прозрачность ауры', el('div', { class: 'row tight' },
          el('input', { type: 'range', min: 0, max: 100, step: 1, value: Math.round((1 - (typeof t.auraOpacity === 'number' ? clamp(t.auraOpacity, 0, 1) : 1)) * 100), 'aria-label': 'Прозрачность ауры', oninput: e => { t.auraOpacity = 1 - Number(e.target.value) / 100; e.target.nextElementSibling.textContent = e.target.value + '%'; saveLater(); renderer.paint(); }, onchange: () => scheduleSave() }),
          el('span', { class: 'tiny muted' }, Math.round((1 - (typeof t.auraOpacity === 'number' ? clamp(t.auraOpacity, 0, 1) : 1)) * 100) + '%'))),
        el('label', { class: 'check' }, el('input', { type: 'checkbox', 'aria-label': 'Анимация ауры', checked: t.auraAnimated !== false, onchange: e => { t.auraAnimated = e.target.checked; scheduleSave(); renderer.paint(); } }), 'Анимация ауры'),
        el('label', { class: 'check' }, el('input', { type: 'checkbox', 'aria-label': 'Пунктирная граница ауры', checked: t.auraDashed || null, onchange: e => { t.auraDashed = e.target.checked; scheduleSave(); renderer.paint(); } }), 'Пунктирная граница ауры'),
        field('Прозрачность пунктира', el('div', { class: 'row tight' },
          el('input', { type: 'range', min: 0, max: 100, step: 1, value: Math.round((1 - (typeof t.auraDashOpacity === 'number' ? clamp(t.auraDashOpacity, 0, 1) : 1)) * 100), 'aria-label': 'Прозрачность пунктира', oninput: e => { t.auraDashOpacity = 1 - Number(e.target.value) / 100; e.target.nextElementSibling.textContent = e.target.value + '%'; saveLater(); renderer.paint(); }, onchange: () => scheduleSave() }),
          el('span', { class: 'tiny muted' }, Math.round((1 - (typeof t.auraDashOpacity === 'number' ? clamp(t.auraDashOpacity, 0, 1) : 1)) * 100) + '%'))),
        el('div', { class: 'row tight' },
          el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: t.lightOn || null, onchange: (e) => { t.lightOn = e.target.checked; scheduleSave(); refreshSightNow(); emitPlayerThrottled(); } }), 'Свет'),
          el('input', { class: 'input xs', style: { width: '58px' }, type: 'number', value: String(t.lightFt || 30), title: 'Радиус света, фт', onchange: (e) => { t.lightFt = parseInt(e.target.value, 10) || 30; scheduleSave(); refreshSightNow(); emitPlayerThrottled(); } }),
        ),
        el('div', { class: 'tiny muted', style: { marginTop: '2px' } }, 'Состояния'),
        conds,
      ),
      el('div', { class: 'row tight', style: { marginTop: '4px' } },
        btn('Лист', { icon: 'edit', size: 'sm', onClick: () => openTokenSheet(t) }),
        btn('Оформление', { icon: 'image', size: 'sm', onClick: () => openTokenDesigner(t) }),
        btn('В инициативу', { icon: 'clash', size: 'sm', onClick: () => addTokenToInit(t) }),
        btn('Удалить', { icon: 'trash', size: 'sm', cls: 'danger', onClick: () => { removeMapToken(t.id); S.sel = null; renderer.setSel(null); scheduleSave(); recomputeVis(); renderer.paint(); refreshPanel(); } }),
      ),
    );
  }

  function syncLinked(t) {
    if (t.type === 'player') {
      const h = c.hero(t.refId);
      if (h) { h.hp = t.hp; h.maxHp = t.maxHp; h.ac = t.ac; h.initiative = t.init; c.saveHeroes(); bus.emit('hero:changed'); }
    } else if (t.type === 'npc' && !t.compositeInstanceId) {
      const n = c.npc(t.refId);
      if (n) { n.hp = t.hp; n.ac = t.ac; c.saveNpcs(); }
    }
    emitPlayerThrottled();
  }

  function openQuickHp(t) {
    if(!t || !map.tokens.includes(t))return;
    const value=input('',{type:'number',min:0,max:99999,step:1,inputmode:'numeric',placeholder:'0','aria-label':'Количество хитов'});
    const current=el('strong',{class:'quick-hp-value','aria-live':'polite'}),fill=el('i'),bar=el('div',{class:'hp-bar quick-hp-bar'},fill);
    const update=()=>{current.textContent=`${t.hp ?? 0} / ${t.maxHp ?? 1}`;fill.style.width=`${clamp((Number(t.hp)||0)/Math.max(1,Number(t.maxHp)||1),0,1)*100}%`;};update();
    const apply=direction=>{
      const text=value.value.trim(),amount=Number(text);
      if(!text||!Number.isSafeInteger(amount)||amount<0||amount>99999){toast('Введите целое число от 0 до 99999.',{type:'warn'});return;}
      if(!map.tokens.includes(t)){toast('Токен больше не на карте.',{type:'warn'});modal.close();return;}
      const previousHp=t.hp;
      t.hp=clamp((Number(t.hp)||0)+direction*amount,0,Math.max(0,Number(t.maxHp)||0));
      changePartHp(t,previousHp,direction<0?-amount:t.hp-previousHp);
      if(t.type!=='player'&&tokenRole(t)!=='object'&&compositeForToken(map,t.id)?.version!==2)t.dead=t.hp===0;
      // Не смешиваем одинаковых существ: связываем по id токена или id героя.
      if(t.type==='player'&&t.refId) for(const otherMap of c.maps||[]) for(const other of otherMap.tokens||[]) if(other.type==='player'&&other.refId===t.refId){other.hp=t.hp;other.maxHp=t.maxHp;}
      for(const cb of c.initiative||[])if(cb.tokenId===t.id || (t.type==='player'&&t.refId&&cb.heroId===t.refId)){cb.hp=t.hp;cb.maxHp=t.maxHp;}
      c.saveInitiative();bus.emit('init:changed');syncLinked(t);scheduleSave();saveNow();renderer.paint();emitPlayer();update();value.value='';value.focus();
    };
    const modal=openModal({title:'Хиты · '+(t.name||'Существо'),sub:'Быстро изменить здоровье без открытия листа',size:'sm',body:el('div',{class:'quick-hp'},
      el('div',{class:'quick-hp-heading'},el('span',{},'Текущее здоровье'),current),bar,
      field('Количество',value),el('div',{class:'quick-hp-actions'},
        btn('Нанести урон',{cls:'quick-hp-damage',onClick:()=>apply(-1)}),btn('Вылечить',{cls:'quick-hp-heal',onClick:()=>apply(1)})),
      el('p',{class:'tiny muted'},'Укажите уже рассчитанный итог. Сопротивления и временные хиты автоматически не учитываются.'),compositeForToken(map,t.id)?el('p',{class:'tiny muted'},`Часть существа «${compositeForToken(map,t.id).name}»: урон уменьшает и общий запас хитов.`):null)});
    requestAnimationFrame(()=>value.focus());
  }

  function propInspector(pr) {
    if (!pr) return layersSection();
    const nameI = input(pr.name, { onchange: (e) => { pr.name = e.target.value; scheduleSave(); renderer.paint(); emitPlayerThrottled(); } });
    const sizeI = input(String(pr.cells), { type: 'number', min: 0.5, max: 8, step: 0.5, onchange: (e) => { pr.cells = clamp(Number(e.target.value) || 1, 0.5, 8); e.target.value = String(pr.cells); scheduleSave(); renderer.paint(); emitPlayerThrottled(); } });
    const iconsHost = el('details', {class:'prop-replace'}, el('summary', {}, 'Заменить объект', icon('chevron-down')),
      makePropPicker({selected:pr.icon, onChoose:id=>{const oldLabel=PROPS[pr.icon]?.label; pr.icon=id; if(pr.name===oldLabel){pr.name=PROPS[id].label;nameI.value=pr.name;} scheduleSave();renderer.paint();emitPlayerThrottled();}}));
    const upload = el('input', { type: 'file', accept: 'image/*', 'aria-label': 'Изображение объекта', style: { display: 'none' }, onchange: async e => {
      const file = e.target.files?.[0];
      if (!file || !file.type.startsWith('image/')) return;
      try { pr.image = await imageToDataURL(file, 640); scheduleSave(); renderer.paint(); emitPlayerThrottled(); refreshPanel(); }
      catch { toast('Не удалось загрузить изображение', { type: 'warn' }); }
    } });
    const changed = () => { scheduleSave(); renderer.paint(); emitPlayerThrottled(); };
    const inventory = textarea(pr.inventory || '', {rows:4,'aria-label':'Инвентарь объекта',oninput:e=>{pr.inventory=e.target.value;changed();}});
    const lootBudget = input('100', {type:'number',min:1,max:MAX_LOOT_GOLD,step:1,'aria-label':'Ценность добычи в ЗМ'});
    const lootPreview = el('pre', {class:'small', 'aria-label':'Предпросмотр добычи', style:{whiteSpace:'pre-wrap'}});
    let generatedLoot = '';
    const lootActions = el('div',{class:'row tight',hidden:true},
      btn('Добавить в инвентарь',{size:'sm',onClick:()=>{if(!generatedLoot)return;pr.inventory=[inventory.value.trim(),generatedLoot].filter(Boolean).join('\n\n');inventory.value=pr.inventory;generatedLoot='';lootActions.hidden=true;lootPreview.textContent='';changed();}}),
      btn('Заменить инвентарь',{size:'sm',onClick:async()=>{if(!generatedLoot)return;if(inventory.value.trim() && !await confirmDialog({title:'Заменить инвентарь?', text:'Существующее содержимое будет удалено.', ok:'Заменить', danger:true}))return;pr.inventory=generatedLoot;inventory.value=pr.inventory;generatedLoot='';lootActions.hidden=true;lootPreview.textContent='';changed();}}));
    lootBudget.addEventListener('input',()=>{generatedLoot='';lootActions.hidden=true;lootPreview.textContent='';});
    const lootControls = el('div',{class:'stack-2'}, field('Инвентарь (только мастер)',inventory),
      field('Ценность новой добычи, ЗМ',lootBudget),
      el('p',{class:'tiny muted'},'Целое число от 1 до 1 000 000 ЗМ. Стоимость предметов оценочная; остаток выдаётся монетами.'),
      btn('Сгенерировать добычу',{size:'sm',onClick:()=>{try{generatedLoot=formatObjectLoot(generateObjectLoot(Number(lootBudget.value)));lootPreview.textContent=generatedLoot;lootActions.hidden=false;}catch{generatedLoot='';lootPreview.textContent='';lootActions.hidden=true;toast('Укажите целую ценность от 1 до 1 000 000 ЗМ.',{type:'warn'});}}}),lootPreview,lootActions);
    const interactiveFields = el('div', { class: 'stack-2', hidden: objectKind(pr) !== 'interactive' },
      el('div', { class: 'grid cols-2' },
        field('Хиты', input(String(pr.hp ?? 1), {type:'number',min:0,max:99999,'aria-label':'Хиты объекта',onchange:e=>{pr.hp=clamp(Math.trunc(Number(e.target.value)||0),0,Number(pr.maxHp ?? 1)); e.target.value=pr.hp;changed();}})),
        field('Максимум хитов', input(String(pr.maxHp ?? 1), {type:'number',min:1,max:99999,'aria-label':'Максимум хитов объекта',onchange:e=>{pr.maxHp=clamp(Math.trunc(Number(e.target.value)||1),1,99999);pr.hp=Math.min(pr.hp ?? 1,pr.maxHp);e.target.value=pr.maxHp;changed();}}))),
      ['chest','barrel'].includes(pr.icon) ? lootControls : null,
      ['stairs','portal'].includes(pr.icon) ? el('div', {class:'stack-2'},
        field('Переход в локацию', select([{value:'',label:'Не выбрана'},...(c.maps||[]).filter(m=>m.id!==map.id).map(m=>({value:m.id,label:m.name}))], pr.destinationMapId || '', {'aria-label':'Локация перехода',onchange:e=>{pr.destinationMapId=e.target.value;changed();}})),
        btn('Перейти в локацию', {size:'sm',onClick:()=>{const dest=c.maps.find(m=>m.id===pr.destinationMapId);if(!dest){toast('Сначала выберите локацию.',{type:'warn'});return;}c.meta.activeMapId=dest.id;c.saveMeta();setMap(dest);interactiveFields.closest('[role="dialog"]')?.querySelector('[aria-label="Закрыть"]')?.click();emitPlayer();}})) : null);
    const frameFields=el('div', {class:'stack-2',hidden:objectKind(pr)!=='interactive'},
      field('Цвет рамки', el('input', {type:'color',class:'input sm',value:pr.frameColor||pr.color||'#b08948','aria-label':'Цвет рамки объекта',onchange:e=>{pr.frameColor=e.target.value;changed();}})),
      field('Материал рамки', select(FRAME_STYLES, pr.frameStyle||'metal', {'aria-label':'Материал рамки объекта',onchange:e=>{pr.frameStyle=e.target.value;changed();}})));
    return el('div', { class: 'inspector' },
      el('div', { class: 'kicker' }, 'Объект'),
      field('Название', nameI),
      field('Тип объекта', select([{value:'decoration',label:'Декорация — без рамки'},{value:'interactive',label:'Интерактивный — с рамкой и хитами'}], objectKind(pr), {'aria-label':'Тип объекта',onchange:e=>{pr.objectKind=e.target.value;interactiveFields.hidden=pr.objectKind!=='interactive';frameFields.hidden=pr.objectKind!=='interactive';changed();}})),
      interactiveFields,
      field('Размер (клетки)', sizeI),
      el('label',{class:'check'},el('input',{type:'checkbox',checked:propSnaps(pr),'aria-label':'Привязка объекта к сетке',onchange:e=>{pr.snapToGrid=e.target.checked;changed();}}),'Привязывать объект к сетке'),
      field('Поворот', select(Array.from({length:8},(_,i)=>({value:String(i*45),label:`${i*45}°`})), String(pr.rotation || 0), { 'aria-label':'Поворот объекта', onchange:e=>{ pr.rotation=Number(e.target.value); scheduleSave(); renderer.paint(); emitPlayerThrottled(); } })),
      frameFields,
      el('label', {class:'check'}, el('input', {type:'checkbox',checked:objectBlocksVision(pr), 'aria-label':'Объект закрывает обзор',onchange:e=>{pr.blocksVision=e.target.checked;changed();}}), 'Закрывает обзор'),
      pr.icon==='door' ? el('label',{class:'check'},el('input',{type:'checkbox',checked:!!pr.open,'aria-label':'Дверь открыта',onchange:e=>{pr.open=e.target.checked;changed();}}),'Дверь открыта') : null,
      el('div', { class: 'row tight' }, upload,
        btn('Своя картинка', { icon: 'image', size: 'sm', onClick: () => upload.click() }),
        pr.image ? btn('Сбросить', { size: 'sm', onClick: () => { pr.image = ''; scheduleSave(); renderer.paint(); emitPlayerThrottled(); refreshPanel(); } }) : null),
      iconsHost,
      el('div', { class: 'row tight' },
        el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: pr.hidden || null, onchange: (e) => { pr.hidden = e.target.checked; scheduleSave(); renderer.paint(); emitPlayerThrottled(); } }), 'Скрыт'),
        el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: pr.alwaysVisible || null, onchange: (e) => { pr.alwaysVisible = e.target.checked; scheduleSave(); renderer.paint(); emitPlayerThrottled(); } }), 'Всегда виден'),
      ),
      el('div', { class: 'row tight' },
        btn('Изменить…', { icon: 'edit', size: 'sm', onClick: () => openPropEditor(pr) }),
        btn('Удалить', { icon: 'trash', size: 'sm', cls: 'danger', onClick: () => { map.props = map.props.filter(x => x.id !== pr.id); S.sel = null; renderer.setSel(null); scheduleSave(); renderer.paint(); emitPlayerThrottled(); refreshPanel(); } }),
      ),
    );
  }

  function lightInspector(l) {
    if (!l) return layersSection();
    return el('div', { class: 'inspector' },
      el('div', { class: 'kicker' }, 'Источник света'),
      el('div', { class: 'row' },
        el('div', { class: 'field grow' }, el('label', {}, 'Радиус, футов'),
          el('input', { class: 'input sm', type: 'number', value: String(l.ft), onchange: (e) => { l.ft = parseInt(e.target.value, 10) || 20; scheduleSave(); renderer.paint(); } })),
        el('div', { class: 'field grow' }, el('label', {}, 'Цвет'),
          el('input', { type: 'color', class: 'input sm', value: l.color || '#ffd79b', style: { padding: '3px' }, onchange: (e) => { l.color = e.target.value; scheduleSave(); renderer.paint(); } })),
      ),
      el('div', { class: 'row tight' },
        el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: l.hidden || null, onchange: (e) => { l.hidden = e.target.checked; scheduleSave(); renderer.paint(); } }), 'Скрыт'),
        btn('Удалить', { icon: 'trash', size: 'sm', cls: 'danger', onClick: () => { map.lights = map.lights.filter(x => x.id !== l.id); S.sel = null; renderer.setSel(null); scheduleSave(); renderer.paint(); refreshPanel(); } }),
      ),
    );
  }

  function templateInspector(t) {
    if (!t) return layersSection();
    return el('div', { class: 'inspector' },
      el('div', { class: 'kicker' }, 'Шаблон'),
      el('div', { class: 'seg', style: { width: '100%' } },
        ...['circle', 'cone', 'line', 'square'].map(k => el('button', {
          class: t.kind === k ? 'on' : '', onclick: () => { t.kind = k; scheduleSave(); renderer.paint(); refreshPanel(); },
        }, { circle: 'Круг', cone: 'Конус', line: 'Линия', square: 'Квадрат' }[k])),
      ),
      el('div', { class: 'row' },
        el('div', { class: 'field grow' }, el('label', {}, 'Размер, фт'), el('input', { class: 'input sm', type: 'number', value: String(t.sizeFt), onchange: (e) => { t.sizeFt = parseInt(e.target.value, 10) || 5; scheduleSave(); renderer.paint(); } })),
        el('div', { class: 'field grow' }, el('label', {}, 'Угол'), el('input', { class: 'input sm', type: 'number', value: String(t.angle || 0), onchange: (e) => { t.angle = parseInt(e.target.value, 10) || 0; scheduleSave(); renderer.paint(); } })),
      ),
      el('div', { class: 'row tight' },
        el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: t.hidden || null, onchange: (e) => { t.hidden = e.target.checked; scheduleSave(); renderer.paint(); } }), 'Скрыт'),
        btn('Удалить', { icon: 'trash', size: 'sm', cls: 'danger', onClick: () => { map.templates = map.templates.filter(x => x.id !== t.id); S.sel = null; renderer.setSel(null); scheduleSave(); renderer.paint(); refreshPanel(); } }),
      ),
    );
  }

  // ---------- локации ----------
  function addLocation() {
    if(S.mode!=='setup')return;
    const m = newMap('Локация ' + (c.maps.length + 1), { cols: 30, rows: 20 });
    c.maps.push(m);
    c.meta.activeMapId = m.id;
    c.saveMaps(); c.saveMeta();
    setMap(m);
    toast('Локация создана');
  }
  async function renameLocation(m) {
    if(S.mode!=='setup')return;
    const name = await promptDialog({ title: 'Название локации', value: m.name });
    if (name) { m.name = name; c.saveMaps(); refreshPanel(); }
  }

  // Mark one cell on the original background; keep its grid index fixed while
  // dragging so existing tokens/walls remain attached to their grid cells.
  function openManualGridFit(m) {
    if(S.mode!=='setup'){toast('Перейдите в режим «Настройка карты».',{type:'warn'});return;}
    if (m !== map) { toast('Сначала откройте эту локацию на карте', {type:'warn'}); return; }
    if (m.dungeon) { toast('Сетка модульного подземелья привязана к комнатам и не может быть перенастроена.', {type:'warn'}); return; }
    if (m.gridShape === 'hex') { toast('Ручная настройка доступна для квадратной сетки. Измените тип сетки в настройках локации.', {type:'warn'}); return; }
    const img=renderer.state.bgImage;
    if (!img || !img.naturalWidth || !img.naturalHeight) { toast('Сначала выберите и загрузите фон карты', {type:'warn'}); return; }
    const iw=img.naturalWidth, ih=img.naturalHeight;
    const size=m.bgCellPx > 0 ? m.bgCellPx : m.bgScale > 0 ? m.gridSize/m.bgScale : Math.max(iw/m.cols,ih/m.rows);
    const col=Math.round((m.bgOffsetX || 0)+iw/(2*size)-.5), row=Math.round((m.bgOffsetY || 0)+ih/(2*size)-.5);
    const draft={x:(col-(m.bgOffsetX || 0))*size,y:(row-(m.bgOffsetY || 0))*size,size,col,row};
    const preview=el('canvas',{class:'manual-grid-canvas',width:900,height:Math.round(Math.max(180,Math.min(600,900*ih/iw))), 'aria-label':'Ручная настройка сетки на фоне', role:'img', tabindex:'0'});
    const ctx=preview.getContext('2d');
    const cell=input(String(+size.toFixed(2)),{type:'number',min:1,max:10000,step:'0.1','aria-label':'Размер отмеченной клетки в пикселях изображения'});
    const xInput=input(String(+draft.x.toFixed(2)),{type:'number',step:'0.1','aria-label':'Левый край клетки в пикселях изображения'});
    const yInput=input(String(+draft.y.toFixed(2)),{type:'number',step:'0.1','aria-label':'Верхний край клетки в пикселях изображения'});
    const scale=Math.min(preview.width/iw,preview.height/ih), ox=(preview.width-iw*scale)/2, oy=(preview.height-ih*scale)/2;
    let drag=null;
    function syncInputs(){cell.value=String(+draft.size.toFixed(2));xInput.value=String(+draft.x.toFixed(2));yInput.value=String(+draft.y.toFixed(2));}
    function draw(){
      ctx.clearRect(0,0,preview.width,preview.height); ctx.fillStyle='#090807';ctx.fillRect(0,0,preview.width,preview.height);
      ctx.drawImage(img,ox,oy,iw*scale,ih*scale);
      const x=ox+draft.x*scale,y=oy+draft.y*scale,s=draft.size*scale;
      ctx.save();ctx.beginPath();ctx.rect(ox,oy,iw*scale,ih*scale);ctx.clip();
      if(s>=5){ctx.beginPath();ctx.strokeStyle='rgba(255,210,110,.45)';ctx.lineWidth=1;
        for(let xx=x-Math.ceil((x-ox)/s)*s;xx<=ox+iw*scale;xx+=s){ctx.moveTo(xx,oy);ctx.lineTo(xx,oy+ih*scale);}
        for(let yy=y-Math.ceil((y-oy)/s)*s;yy<=oy+ih*scale;yy+=s){ctx.moveTo(ox,yy);ctx.lineTo(ox+iw*scale,yy);}
        ctx.stroke();}
      ctx.restore();
      ctx.fillStyle='rgba(255,194,80,.2)';ctx.fillRect(x,y,s,s);ctx.lineWidth=3;ctx.strokeStyle='#ffe09a';ctx.strokeRect(x,y,s,s);
      for(const [dx,dy] of [[0,0],[1,0],[0,1],[1,1]]){ctx.fillStyle='#17110c';ctx.fillRect(x+dx*s-7,y+dy*s-7,14,14);ctx.strokeStyle='#ffe09a';ctx.strokeRect(x+dx*s-7,y+dy*s-7,14,14);}
      preview.dataset.square=JSON.stringify({x,y,size:s});
    }
    function point(e){const r=preview.getBoundingClientRect();return {x:(e.clientX-r.left)*preview.width/r.width,y:(e.clientY-r.top)*preview.height/r.height};}
    preview.addEventListener('pointerdown',e=>{
      if(e.button!==0) return;
      const p=point(e), x=ox+draft.x*scale,y=oy+draft.y*scale,s=draft.size*scale;
      const corners=[[0,0],[1,0],[0,1],[1,1]];
      const corner=corners.map(([a,b])=>({point:[a,b],distance:Math.hypot(p.x-(x+a*s),p.y-(y+b*s))})).sort((a,b)=>a.distance-b.distance)[0];
      const handle=corner.distance<=Math.min(16,Math.max(3,s*.25)) ? corner.point : null;
      if(!handle && !(p.x>=x && p.x<=x+s && p.y>=y && p.y<=y+s)) return;
      drag={p, initial:{...draft}, corner:handle}; preview.setPointerCapture(e.pointerId); e.preventDefault();
    });
    preview.addEventListener('pointermove',e=>{
      if(!drag)return; const p=point(e),dx=(p.x-drag.p.x)/scale,dy=(p.y-drag.p.y)/scale, d=drag.initial;
      if(!drag.corner){draft.x=d.x+dx;draft.y=d.y+dy;}
      else {const [cx,cy]=drag.corner, delta=((cx?dx:-dx)+(cy?dy:-dy))/2;
        draft.size=clamp(d.size+delta,1,10000);draft.x=cx?d.x:d.x+d.size-draft.size;draft.y=cy?d.y:d.y+d.size-draft.size;}
      syncInputs();draw();
    });
    preview.addEventListener('pointerup',()=>{drag=null;}); preview.addEventListener('pointercancel',()=>{drag=null;});
    for(const inputEl of [cell,xInput,yInput]) inputEl.addEventListener('input',()=>{
      const sizeValue=Number(cell.value),x=Number(xInput.value),y=Number(yInput.value);
      if(cell.value!=='' && xInput.value!=='' && yInput.value!=='' && manualGridTransform({x,y,size:sizeValue,col,row})) {Object.assign(draft,{x,y,size:sizeValue});draw();}
    });
    draw(); let modal;
    modal=openModal({title:'Ручная настройка клеток',sub:'Совместите квадрат с одной клеткой на изображении',size:'lg',
      body:el('div',{class:'stack-2'},el('div',{class:'hint'},'Перетащите квадрат на нарисованную клетку и потяните за угол. Фон и объекты останутся на месте; открытые области тумана могут немного измениться.'),preview,
        el('details',{},el('summary',{},'Точные значения'),el('div',{class:'grid cols-3'},field('Размер клетки, px',cell),field('Левый край, px',xInput),field('Верхний край, px',yInput)))),
      foot:[btn('Отмена',{onClick:()=>modal.close()}),btn('Применить',{cls:'primary',onClick:()=>{
        if ([cell,xInput,yInput].some(i=>i.value==='')) {toast('Проверьте размер и положение клетки',{type:'warn'});return;}
        const values=manualGridTransform({size:Number(cell.value),x:Number(xInput.value),y:Number(yInput.value),col,row});
        if(!values){toast('Размер клетки должен быть от 1 до 10000 пикселей',{type:'warn'});return;}
        const imageScale=m.bgScale>0 ? m.bgScale : m.bgCellPx>0 ? m.gridSize/m.bgCellPx : Math.min(m.cols*m.gridSize/iw,m.rows*m.gridSize/ih);
        const bx=(m.bgOffsetX||0)*m.gridSize,by=(m.bgOffsetY||0)*m.gridSize;
        const result=regridPreservingBackground(m,iw,ih,Number(cell.value)*imageScale,bx+Number(xInput.value)*imageScale,by+Number(yInput.value)*imageScale);
        if(!result.ok){toast(result.reason,{type:'warn'});return;}
        v.ox+=result.originX*v.zoom;v.oy+=result.originY*v.zoom;v.gridSize=m.gridSize;v.fitted=false;
        m.gridVisible=true;c.saveMaps();recomputeVis();renderer.paint();emitPlayer();refreshPanel();modal.close();toast('Размер клеток изменён, фон сохранён');
      }})]});
  }

  // Ручная калибровка для изображений с уже нарисованной сеткой.
  function openGridFit(m) { openManualGridFit(m); }

  function openMapSettings(m) {
    if(S.mode!=='setup'){toast('Перейдите в режим «Настройка карты».',{type:'warn'});return;}
    const nameI = input(m.name);
    const colsI = input(String(m.cols), { type: 'number', min: 5, max: Math.max(120,m.cols) });
    const rowsI = input(String(m.rows), { type: 'number', min: 5, max: Math.max(120,m.rows) });
    const cellI = input(String(m.gridSize), { type: 'number', min: 1, max: Math.max(10000,m.gridSize), step:'any' });
    const feetI = input(String(m.feetPerCell), { type: 'number', min: 1, max: 50 });
    const bgI = el('input', { type: 'file', accept: 'image/*', class: 'input', style: { padding: '5px' } });
    const bgUrlI = input('', { placeholder: 'или URL картинки' });
    const aiTools=el('div',{class:'row tight'});
    let aiAvailable=false, aiGenerationAvailable=false, aiSetupAvailable=false, aiGenerationSetupAvailable=false;
    const updateAiTools=()=>{
      aiTools.replaceChildren();
      if (aiSetupAvailable && !aiAvailable) aiTools.append(btn('Скачать модель для ИИ',{size:'sm',onClick:()=>openImageAiSetup({isActive:()=>aiTools.isConnected && App.c===c,onReady:()=>{
        imageAiStatus().then(status=>{aiAvailable=!!status.editing;aiGenerationAvailable=!!status.generation;if(aiTools.isConnected)updateAiTools();});
      }})}));
      if (aiGenerationSetupAvailable && !aiGenerationAvailable) aiTools.append(btn('Скачать модель создания карт',{size:'sm',onClick:()=>openImageAiSetup({kind:'generation',isActive:()=>aiTools.isConnected && App.c===c,onReady:()=>{
        imageAiStatus().then(status=>{aiAvailable=!!status.editing;aiGenerationAvailable=!!status.generation;if(aiTools.isConnected)updateAiTools();});
      }})}));
      if (aiGenerationAvailable) aiTools.append(btn('Создать карту с ИИ',{size:'sm',onClick:()=>{
        if (m!==map || S.mode!=='setup' || App.c!==c) {toast('Откройте локацию в режиме настройки карты.',{type:'warn'});return;}
        openImageAiGenerator({exists:()=>App.c===c && c.maps.includes(m) && m===map && S.mode==='setup',apply:result=>{
          const created=newMap('Локация ' + (c.maps.length + 1),{cols:30,rows:30});created.background=result;
          c.maps.push(created);c.meta.activeMapId=created.id;c.saveMaps();c.saveMeta();setMap(created);m2.close();toast('Новая карта создана');
        }});
      }}));
      if (aiAvailable && m.background) aiTools.append(btn('Изменить фон с ИИ',{size:'sm',onClick:async()=>{
        if (m!==map || S.mode!=='setup') {toast('Откройте эту локацию в режиме настройки карты.',{type:'warn'});return;}
        if (isGifSource(m.background) && !await confirmDialog({title:'Изменить GIF?',text:'Результат будет статичным изображением. Исходный GIF можно вернуть.',ok:'Продолжить'})) return;
        openImageAiEditor({read:()=>m.background,exists:()=>c.maps.includes(m) && m===map && S.mode==='setup',write:(result,original)=>{
          m.originalAiBackground ||= original; m.background=result; c.saveMaps(); renderer.loadBg(); renderer.paint(); emitPlayer(); updateAiTools();
        }});
      }}));
      if (m.originalAiBackground) aiTools.append(btn('Вернуть исходный фон',{size:'sm',onClick:async()=>{
        if (!await confirmDialog({title:'Вернуть исходный фон?',text:'Изменения изображения, сделанные ИИ, будут отменены.',ok:'Вернуть'})) return;
        if (!c.maps.includes(m) || m!==map || S.mode!=='setup' || !m.originalAiBackground) return;
        m.background=m.originalAiBackground; delete m.originalAiBackground; c.saveMaps(); renderer.loadBg(); renderer.paint(); emitPlayer(); updateAiTools();
      }}));
    };
    imageAiStatus().then(status=>{aiAvailable=!!status.editing;aiGenerationAvailable=!!status.generation;if (aiTools.isConnected) updateAiTools();});
    imageAiSetupStatus().then(status=>{aiSetupAvailable=!!status.available;if(aiTools.isConnected)updateAiTools();});
    imageAiSetupStatus('generation').then(status=>{aiGenerationSetupAvailable=!!status.available;if(aiTools.isConnected)updateAiTools();});
    updateAiTools();
    bgI.addEventListener('change', async () => {
      const file = bgI.files?.[0];
      if (!file) return;
      const { imageToDataURL } = await import('../core/util.js');
      const data = await imageToDataURL(file, 2000, 0.85);
      if (isGifSource(data)) {
        m.background=data; delete m.originalAiBackground; m.bgScale=0; m.bgCellPx=0; m.bgOffsetX=0; m.bgOffsetY=0;
        c.saveMaps(); renderer.loadBg(); renderer.paint(); updateAiTools();
        if(file.size>3*1024*1024)toast('Большой GIF может замедлить карту и передачу игрокам.',{type:'warn'});
        return;
      }
      // сжимаем большие фоны
      const img = new Image();
      img.onload = () => {
        const maxW = 2400;
        const scale = Math.min(1, maxW / img.width);
        const cv = document.createElement('canvas');
        cv.width = Math.round(img.width * scale); cv.height = Math.round(img.height * scale);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        m.background = cv.toDataURL('image/jpeg', 0.82); delete m.originalAiBackground;
        m.bgScale = 0; m.bgCellPx = 0; m.bgOffsetX = 0; m.bgOffsetY = 0;
        c.saveMaps(); renderer.loadBg(); renderer.paint(); updateAiTools();
      };
      img.src = data;
    });
    const gridShape = select([{ value: 'square', label: 'Квадратная' }, { value: 'hex', label: 'Гексагональная' }], m.gridShape);
    const themeSel = select([
      { value: '', label: 'Без фона (текстура)' },
      { value: 'settings-bg', label: 'Выбрать из галереи ниже' },
    ], '');

    const gallery = el('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: '6px' } },
      ...['street', 'alley', 'sewer'].map((id,i)=>{const src=`assets/img/encounters/${id==='street'?'city-street':id}.jpg`;return el('img',{src,title:['Городская улица','Подворотня','Канализация'][i],loading:'lazy',style:{width:'100%',height:'52px',objectFit:'cover',borderRadius:'7px',cursor:'pointer',border:'1.5px solid var(--line-soft)'},onclick:()=>{m.background=src;delete m.originalAiBackground;m.bgScale=0;m.bgCellPx=0;m.bgOffsetX=0;m.bgOffsetY=0;c.saveMaps();renderer.loadBg();renderer.paint();updateAiTools();toast('Фон выбран');}});}),
      ...['forest', 'dungeon', 'cave', 'field', 'house', 'basement'].flatMap(base => [1, 2].map(n => {
        const src = `assets/battlemaps/${base}-${n}.jpg`;
        return el('img', {
          src, title: `${base} ${n}`, loading: 'lazy',
          style: { width: '100%', height: '52px', objectFit: 'cover', borderRadius: '7px', cursor: 'pointer', border: '1.5px solid var(--line-soft)' },
          onclick: () => { m.background = src; delete m.originalAiBackground; m.bgScale = 0; m.bgCellPx = 0; m.bgOffsetX = 0; m.bgOffsetY = 0; c.saveMaps(); renderer.loadBg(); renderer.paint(); updateAiTools(); toast('Фон выбран'); },
        });
      })),
    );

    const m2 = openModal({
      title: 'Локация', sub: m.name, size: 'lg',
      body: el('div', { class: 'stack-2' },
        el('div', { class: 'grid cols-2' }, field('Название', nameI), field('Тип сетки', gridShape)),
        el('div', { class: 'grid cols-4' },
          field('Колонки', colsI), field('Строки', rowsI), field('Клетка, px', cellI), field('Футов на клетку', feetI),
        ),
        el('div', { class: 'divider' }),
        el('div', { class: 'kicker' }, 'Фон'),
        el('div', { class: 'row' }, bgI, bgUrlI, btn('Применить URL', { size: 'sm', onClick: () => { if (bgUrlI.value) { m.background = bgUrlI.value; delete m.originalAiBackground; m.bgScale = 0; m.bgCellPx = 0; m.bgOffsetX = 0; m.bgOffsetY = 0; c.saveMaps(); renderer.loadBg(); updateAiTools(); } } })),
        gallery,
        aiTools,
        el('div', { class: 'row' },
          btn('Удалить фон', { icon: 'x', size: 'sm', onClick: () => { m.background = ''; delete m.originalAiBackground; c.saveMaps(); renderer.loadBg(); renderer.paint(); updateAiTools(); } }),
          btn('Ручная настройка клеток', { icon: 'grid', size: 'sm', onClick: () => { m2.close(); openManualGridFit(m); } }),
          btn('Подогнать сетку по фону', { icon: 'grid', size: 'sm', onClick: () => { m2.close(); openGridFit(m); } }),
        ),
        el('div', { class: 'divider' }),
        field('Заметки о локации', textarea(m.notes || '', { rows: 3 })),
        el('div', { class: 'row' },
          btn('Показать игрокам', { icon: 'screen', cls: 'soft', size: 'sm', onClick: () => { c.meta.activeMapId = m.id; c.saveMeta(); setMap(m); m2.close(); header.navigate('table', { mode: 'map' }); } }),
          btn('Удалить локацию', { icon: 'trash', cls: 'danger', size: 'sm', onClick: async () => {
            if (c.maps.length <= 1) { toast('Нельзя удалить последнюю локацию', { type: 'warn' }); return; }
            if (await confirmDialog({ title: 'Удалить локацию?', text: m.name, danger: true, ok: 'Удалить' })) {
              c.maps = c.maps.filter(x => x.id !== m.id);
              if (c.meta.activeMapId === m.id) c.meta.activeMapId = c.maps[0].id;
              c.saveMaps(); c.saveMeta(); setMap(c.maps[0]); m2.close(); refreshPanel();
            }
          } }),
        ),
      ),
      foot: [
        el('button', { class: 'btn', onclick: () => m2.close() }, 'Закрыть'),
        el('button', { class: 'btn primary', onclick: () => {
          const nc = clamp(parseInt(colsI.value, 10) || 30, 1, Math.max(120,m.cols));
          const nr = clamp(parseInt(rowsI.value, 10) || 20, 1, Math.max(120,m.rows));
          const nextSize = clamp(Number(cellI.value) || 64, 1, 10000);
          if (m.background && nextSize !== m.gridSize) {
            if (nc !== m.cols || nr !== m.rows) { toast('Изменяйте размер клеток и размеры поля отдельно', {type:'warn'}); return; }
            const img=renderer.state.bgImage;
            if (m !== map || !img?.naturalWidth || !img?.naturalHeight) { toast('Откройте локацию и дождитесь загрузки фона', {type:'warn'}); return; }
            const result=regridPreservingBackground(m,img.naturalWidth,img.naturalHeight,nextSize);
            if(!result.ok){toast(result.reason,{type:'warn'});return;}
            v.ox+=result.originX*v.zoom;v.oy+=result.originY*v.zoom; v.fitted=false;
          } else { if (nc !== m.cols || nr !== m.rows) { m.cols = nc; m.rows = nr; } m.gridSize=nextSize; }
          m.name = nameI.value;
          m.feetPerCell = clamp(parseInt(feetI.value, 10) || 5, 1, 50);
          m.gridShape = gridShape.value;
          c.saveMaps();
          v.gridSize = m.gridSize;
          renderer.paint(); refreshPanel(); emitPlayer(); m2.close();
        } }, 'Сохранить'),
      ],
    });
  }

  // ---------- модульное подземелье ----------
  function creatureFromBestiary(id) {
    const m=c.homebrew.find(x=>x.id===id); if (!m) return null;
    return {refId:m.id,name:m.n,image:monsterImage(m, '', c),hp:Number(m.hp)||10,ac:Number(m.ac)||10};
  }
  function syncDungeonCreatures(target) {
    if (!target.dungeon) return;
    const settings=dungeonSettings(target.dungeon.settings);
    settings.creatureList=settings.creatureList.map(x=>creatureFromBestiary(x.refId)).filter(Boolean);
    target.dungeon.settings=settings;
  }
  function openDungeonSettings(initial, onSave) {
    const current=dungeonSettings(initial);
    const creatures=el('input',{type:'checkbox',checked:current.creatures,'aria-label':'Генерировать существ'});
    const chests=el('input',{type:'checkbox',checked:current.chests,'aria-label':'Генерировать сундуки'});
    const min=input(String(current.minCreatures),{type:'number',min:0,max:30,'aria-label':'Минимум существ'});
    const max=input(String(current.maxCreatures),{type:'number',min:0,max:30,'aria-label':'Максимум существ'});
    const list=el('div',{class:'dungeon-creature-list'});
    function addCreature(data={}) {
      const choices=c.homebrew.map(m=>({value:m.id,label:m.n}));
      if (!choices.length) { toast('Сначала добавьте существ в свой бестиарий',{type:'warn'}); return; }
      const selector=select(choices, data.refId || choices[0].value, {'aria-label':'Существо из бестиария'});
      const row=el('div',{class:'row'},selector,btn('Удалить',{size:'xs',cls:'ghost',onClick:()=>row.remove()}));
      row._values=()=>creatureFromBestiary(selector.value); list.append(row);
    }
    current.creatureList.filter(x=>c.homebrew.some(m=>m.id===x.refId)).forEach(addCreature);
    let modal;
    modal=openModal({ title:'Настройки генератора', sub:'Применяются к новым комнатам этого подземелья. Безопасные комнаты всегда остаются без существ.', size:'lg',
      body:el('div',{class:'stack-3'},el('div',{class:'row'},el('label',{class:'check'},creatures,'Генерировать существ'),el('label',{class:'check'},chests,'Генерировать сундуки')),
        el('div',{class:'dungeon-counts'},field('Минимум существ в комнате',min),field('Максимум существ в комнате',max)),
        el('p',{class:'tiny muted'},'Число выбирается для каждой комнаты отдельно; если свободных клеток мало, существ будет меньше. Сундуки ставятся у стен, не в проходах.'),
        el('div',{class:'row'},el('b',{},'Существа генератора'),el('span',{class:'spacer'}),btn('Добавить существо',{size:'sm',icon:'plus',onClick:()=>addCreature()})), list,
        el('p',{class:'tiny muted'},'Список использует только существа из бестиария кампании. Пустой список не создаёт существ.')),
      foot:[btn('Отмена',{onClick:()=>modal.close()}),btn('Сохранить',{cls:'primary',onClick:()=>{
        const lo=Number(min.value),hi=Number(max.value);
        if (!Number.isInteger(lo)||!Number.isInteger(hi)||lo<0||hi>30||lo>hi) { toast('Укажите целые значения от 0 до 30: минимум не больше максимума',{type:'warn'}); return; }
        const rows=[...list.children].map(r=>r._values());
        if (rows.some(r=>!r || !r.name.trim())) { toast('Укажите имя каждого существа или удалите пустую строку',{type:'warn'}); return; }
        onSave(dungeonSettings({ creatures:creatures.checked,chests:chests.checked,minCreatures:lo,maxCreatures:hi,creatureList:rows })); modal.close();
      }})] });
  }
  function openDungeonStart() {
    if(S.mode!=='dungeon')return;
    const choices = select(DUNGEON_MODULES.filter(m=>m.start!==false).map(m => ({ value:m.id, label:`${m.name} · ${m.kind}` })), 'small', { 'aria-label': 'Стартовая комната' });
    const auto = el('input', { type:'checkbox', 'aria-label':'Сразу случайно расширить подземелье' });
    let config=dungeonSettings();
    const summary=el('div',{class:'tiny muted'});
    const refreshSummary=()=>{ summary.textContent=`Существа: ${config.creatures ? `${config.minCreatures}–${config.maxCreatures}, видов: ${config.creatureList.length}` : 'выключены'} · сундуки: ${config.chests ? 'включены' : 'выключены'}`; };
    refreshSummary();
    let modal;
    modal = openModal({ title:'Новое подземелье', sub:'Создаётся отдельная карта; текущая локация останется на месте.',
      body:el('div',{class:'stack-3'}, field('Стартовый модуль',choices), el('label',{class:'check'},auto,'Сразу добавить до 10 случайных модулей'), summary, btn('Настроить генератор',{icon:'settings',onClick:()=>openDungeonSettings(config,value=>{config=value;refreshSummary();})}), el('p',{class:'tiny muted'},'У проходов появятся значки «+». Комнаты создаются открытыми: скрыть их можно обычным инструментом тумана.')),
      foot:[btn('Отмена',{onClick:()=>modal.close()}),btn('Создать карту',{cls:'primary',onClick:()=>{
        const m=createDungeonMap(choices.value); m.dungeon.settings=config; if (auto.checked) growDungeon(m,10);
        c.maps.push(m); c.meta.activeMapId=m.id; c.saveMaps(); c.saveMeta(); modal.close(); setMap(m); header.navigate('map');
        toast('Подземелье создано: нажмите «+» у прохода');
      }})] });
  }
  function growDungeon(target, count) {
    syncDungeonCreatures(target);
    let added=0, capped=0;
    for (let n=0;n<count;n++) {
      const exits=[...target.dungeon.exits].sort(()=>Math.random()-.5);
      let success=false;
      for (const e of exits) { const result=attachDungeonModule(target,e.id); if (result.capped) { capped++; continue; } if (result.ok) { success=true; added++; break; } }
      if (!success) break;
    }
    return { added, capped };
  }
  function updateDungeon() { scheduleSave(); fit(); refreshPanel(); refreshInfo(); emitPlayer(); }
  function autoDungeon() {
    const {added,capped}=growDungeon(map,10); if (added || capped) { updateDungeon(); toast(`Добавлено модулей: ${added}${capped ? ` · закрыто обвалом: ${capped}` : ''}`); }
    else toast('Нет свободных проходов', {type:'warn'});
  }
  function openDungeonExits() {
    const exits=map.dungeon?.exits || [];
    const dir=['север','восток','юг','запад'];
    let modal;
    modal=openModal({ title:'Открытые проходы', sub:'Можно нажать «+» прямо на карте или выбрать проход здесь.',
      body:el('div',{class:'stack-2'}, ...(exits.length ? exits.map((e,i)=>btn(`Проход ${i+1} · ${dir[e.dir]} · ${e.x+1}, ${e.y+1}`, { onClick:()=>{ modal.close(); openDungeonExit(e); } })) : [el('p',{class:'muted'},'Свободных проходов нет.')])) });
  }
  function openDungeonExit(exit) {
    const choice=select([{value:'random',label:'Случайный модуль'},{value:'collapse',label:'Тупик с обвалом'},...DUNGEON_MODULES.map(m=>({value:m.id,label:`${m.name} · ${m.kind}`}))], 'random', { 'aria-label':'Модуль для прохода' });
    const settings=dungeonSettings(map.dungeon.settings);
    const creatures=el('input',{type:'checkbox',checked:settings.creatures,'aria-label':'Генерировать существ в этой комнате'});
    const chests=el('input',{type:'checkbox',checked:settings.chests,'aria-label':'Генерировать сундуки в этой комнате'});
    let modal;
    modal=openModal({ title:'Добавить к проходу', sub:'Модуль повернётся и соединится с проходом автоматически.', body:el('div',{class:'stack-3'},field('Комната или коридор',choice),el('label',{class:'check'},creatures,'Генерировать существ'),el('label',{class:'check'},chests,'Генерировать сундуки'),el('p',{class:'tiny muted'},'Безопасные комнаты не содержат существ. Тупики не перекроют последний проход, через который можно продолжить строительство.')),
      foot:[btn('Отмена',{onClick:()=>modal.close()}),btn('Добавить',{cls:'primary',onClick:()=>{ syncDungeonCreatures(map); const result=choice.value === 'collapse' ? capDungeonExit(map,exit.id) : attachDungeonModule(map,exit.id,choice.value==='random'?null:choice.value,{populate:{creatures:creatures.checked,chests:chests.checked}}); if (!result.ok) { toast(result.reason,{type:'warn'}); return; } modal.close(); updateDungeon(); if (result.capped) toast('Проход закрыт обвалом'); }})] });
  }

  // ---------- хедер ----------
  header.replaceChildren(
    el('div', { class: 'crumb' },
      el('span', { class: 'k' }, 'Карта'),
      icon('chevron-right', 'i', { width: '12px', height: '12px' }),
      el('span', { class: 'v' }, map.name),
    ),
    el('div', { class: 'spacer' }),
    el('div', { class: 'tools' },
      el('select', {
        class: 'select sm', style: { maxWidth: '190px' }, title: 'Активная локация',
        onchange: (e) => { const m = c.map(e.target.value); if (m) { c.meta.activeMapId = m.id; c.saveMeta(); setMap(m); } },
      }, ...c.maps.map(m => {
        const o = el('option', { value: m.id }, m.name);
        if (m.id === map.id) o.selected = true;
        return o;
      })),
      btn('Экран игроков', { icon: 'screen', size: 'sm', cls: 'primary', onClick: () => header.navigate('table', { mode: 'map' }) }),
    ),
  );

  // ---------- запуск ----------
  requestAnimationFrame(() => {
    renderer.resize();
    fit();
    recomputeVis();
    setTool(S.tool);
    refreshHud();
    refreshPanel();
    refreshInfo();
    ribbon._refresh();
  });

  // при смене размера окна карта не должна сползать: пока её не двигали руками,
  // подгоняем заново под новое полотно
  const onResize = debounce(() => {
    renderer.resize();
    if (v.fitted) fit();
    else renderer.paint();
  }, 120);
  window.addEventListener('resize', onResize);
  document.addEventListener('emberkeeper:settings', () => renderer.paint());

  // применяем режим панели
  if (S.showPanel) panel.classList.add('open');

  // уборка после ухода с экрана: Router._leave снимает всё при переходе
  const onCleanup = (fn) => import('../core/router.js').then((r) => r.Router.onLeave(fn));
  // восстановление текущего хода
  import('../core/store.js').then(({ bus: b }) => {
    const off = b.on('init:changed', () => { renderer.state.currentTurn = window.__emberCurrentTurn || null; renderer.paint(); });
    onCleanup(off);
  });

  // при изменении карты извне
  const offMap = bus.on('map:external', (m) => { if (m && m.id === map.id) { renderer.paint(); refreshPanel(); } });
  const offInitiative = bus.on('init:changed', () => {
    renderer.state.currentTurn = window.__emberCurrentTurn || null;
    // в бою токены двигаются из инициативы — зрение должно обновиться сразу
    renderer.paint();
    recomputeVis();
    emitPlayerThrottled();
  });

  return {
    destroy() {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', onResize);
      if(S.action){clearActionPreview();clearCastRange();}cancelActionAnimation();
      offMap(); offInitiative(); offProjectionPause();
      monitorFrame.src = 'about:blank';
      renderer.destroy();
      view.classList.remove('no-scroll');
    },
  };
}
