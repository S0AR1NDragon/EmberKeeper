import { drawTokenAura, primeAuraStyles } from './token-art.js';

// Универсальные параметры эффектов: визуальный тип независим от формы и правил.
export const EFFECT_TYPES = [
  ['fire','Огонь','#ff742c'], ['cold','Холод','#71dfff'], ['lightning','Молния','#a7caff'],
  ['thunder','Звук','#d2c2ff'], ['acid','Кислота','#a8ef35'], ['poison','Яд','#8bd34c'],
  ['necrotic','Некротическая энергия','#ab76d8'], ['radiant','Излучение','#ffe68a'],
  ['force','Силовое поле','#f08cff'], ['psychic','Психическая энергия','#ed80cf'],
  ['bludgeoning','Дробящий','#dcb98d'], ['piercing','Колющий','#c9dce6'],
  ['slashing','Рубящий','#e6e9f4'], ['healing','Лечение','#69e6ab'], ['magic','Магия без урона','#b8a3ff'],
].map(([id,label,color])=>({id,label,color}));
export const AREA_SHAPES = [
  {id:'sphere',label:'Сфера (радиус)'},{id:'cylinder',label:'Цилиндр (радиус)'},{id:'emanation',label:'Эманация (радиус)'},
  {id:'cube',label:'Куб (сторона)'},{id:'cone',label:'Конус (длина)'},
  {id:'line',label:'Линия (длина и ширина)'},
];
export const ACTION_CONDITIONS = ['Испуган','Отравлен','Ошеломлён','Сбит с ног','Схвачен','Невидим','Ослеплён','Замедлен','Очарован','Без сознания','Парализован','Окаменел','Истощён','Глухой','Опутан','Недеспособен'];

// 2D проекция. Высота и препятствия намеренно не определяются автоматически.
export function pointInActionArea(area, p) {
  const dx=p.x-area.x,dy=p.y-area.y, r=Math.max(0,Number(area.size)||0);
  if(area.shape==='sphere'||area.shape==='cylinder'||area.shape==='emanation') return dx*dx+dy*dy<=r*r+1e-9;
  const a=Number(area.angle)||0, u=dx*Math.cos(a)+dy*Math.sin(a), v=-dx*Math.sin(a)+dy*Math.cos(a);
  if(area.shape==='cube') return Math.abs(dx)<=r/2 && Math.abs(dy)<=r/2;
  if(area.shape==='line') return u>=0 && u<=r && Math.abs(v)<=Math.max(0,Number(area.width)||0)/2;
  if(area.shape==='cone') {const epsilon=1e-9*Math.max(1,r);return u>=-epsilon && u<=r+epsilon && Math.abs(v)<=Math.max(0,u)/2+epsilon;}
  return false;
}
// Исключается только сам источник эманации, конуса или линии. Область,
// размещённая в другой точке, и прочие формы продолжают учитывать источник.
export function tokensInActionArea(area, tokens, {originatorId} = {}) {
  return tokens.filter(t=>{
    if(originatorId!=null && t.id===originatorId && ['emanation','cone','line'].includes(area.shape)) {
      const center=tokenCenter(t);
      if(Math.abs(center.x-area.x)<1e-8 && Math.abs(center.y-area.y)<1e-8)return false;
    }
    const side=Math.max(.01,Number(t.cells)||1), steps=Math.max(2,Math.ceil(side*4));
    for(let x=0;x<=steps;x++) for(let y=0;y<=steps;y++) {
      if(pointInActionArea(area,{x:t.x+side*x/steps,y:t.y+side*y/steps}))return true;
    }
    return false;
  });
}
export function tokenCenter(t) {return {x:t.x+(Number(t.cells)||1)/2,y:t.y+(Number(t.cells)||1)/2};}

export function traceActionArea(ctx, area, gx, gy, g) {
  const x=gx(area.x),y=gy(area.y),r=area.size*g,a=area.angle||0;
  ctx.beginPath();
  if(area.shape==='sphere'||area.shape==='cylinder'||area.shape==='emanation') ctx.arc(x,y,Math.max(1,r),0,Math.PI*2);
  else if(area.shape==='cube') ctx.rect(x-r/2,y-r/2,r,r);
  else {
    const dx=Math.cos(a),dy=Math.sin(a), w=area.shape==='cone'?r/2:area.width*g/2;
    ctx.moveTo(x-dy*(area.shape==='cone'?0:w),y+dx*(area.shape==='cone'?0:w));
    ctx.lineTo(x+dx*r-dy*w,y+dy*r+dx*w);
    ctx.lineTo(x+dx*r+dy*w,y+dy*r-dx*w);
    ctx.lineTo(x+dy*(area.shape==='cone'?0:w),y-dx*(area.shape==='cone'?0:w));ctx.closePath();
  }
}

// Офлайн-иллюстрации и ранее созданные слои аур движутся независимо.
export const EFFECT_ART = {
  burst:'assets/img/effects/arcane-burst.webp',
  portal:'assets/img/effects/portal-ring.webp',
  sigilOuter:'assets/img/effects/sigil-outer.webp',
  sigilInner:'assets/img/effects/sigil-inner.webp',
  sigilSpark:'assets/img/effects/sigil-spark.webp',
  flowers:'assets/img/effects/blossom-vortex.webp',
  fire:'assets/img/effects/fire-blast.webp',
  fireExplosionCore:'assets/img/effects/fire-explosion-core.webp',
  fireExplosionFront:'assets/img/effects/fire-explosion-front.webp',
  groundEmbers:'assets/img/effects/ground-embers.webp',
  groundFlames:'assets/img/effects/ground-flames.webp',
  holyGround:'assets/img/effects/holy-ground.webp',
  lastingFrost:'assets/img/effects/lasting-frost.webp',
  lastingLightning:'assets/img/effects/lasting-lightning.webp',
  lastingNature:'assets/img/effects/lasting-nature.webp',
  lastingAcid:'assets/img/effects/lasting-acid.webp',
  lastingNecrotic:'assets/img/effects/lasting-necrotic.webp',
  lastingPoison:'assets/img/effects/lasting-poison.webp',
  lastingThunder:'assets/img/effects/lasting-thunder.webp',
  lastingForce:'assets/img/effects/lasting-force.webp',
  lastingPsychic:'assets/img/effects/lasting-psychic.webp',
  lastingMagic:'assets/img/effects/lasting-magic.webp',
  lastingBludgeoning:'assets/img/effects/lasting-bludgeoning.webp',
  lastingPiercing:'assets/img/effects/lasting-piercing.webp',
  lastingSlashing:'assets/img/effects/lasting-slashing.webp',
  frost:'assets/img/effects/frost-blast.webp',
  death:'assets/img/effects/death-blast.webp',
  smoke:'assets/img/effects/smoke-plume.webp',
  petal:'assets/img/effects/petal-sprite.webp',
  projectile:'assets/img/effects/projectile.webp',
  arcaneMissile:'assets/img/effects/arcane-missile.webp',
  sword:'assets/img/effects/weapon-sword.webp',
  spear:'assets/img/effects/weapon-spear.webp',
  hammer:'assets/img/effects/weapon-hammer.webp',
  arrow:'assets/img/effects/weapon-arrow.webp',
  boltFire:'assets/img/effects/bolt-fire.webp',
  boltFrost:'assets/img/effects/bolt-frost.webp',
  boltStorm:'assets/img/effects/bolt-storm.webp',
  iceShard:'assets/img/effects/ice-shard.webp',
  boltAcid:'assets/img/effects/bolt-acid.webp',
  boltPoison:'assets/img/effects/bolt-poison.webp',
  boltNecrotic:'assets/img/effects/bolt-necrotic.webp',
  acidDroplet:'assets/img/effects/acid-droplet.webp',
  poisonVapor:'assets/img/effects/poison-vapor.webp',
  necroticWisp:'assets/img/effects/necrotic-wisp.webp',
  boltRadiant:'assets/img/effects/bolt-radiant.webp',
  boltForce:'assets/img/effects/bolt-force.webp',
  boltPsychic:'assets/img/effects/bolt-psychic.webp',
  boltThunder:'assets/img/effects/bolt-thunder.webp',
  radiantFeather:'assets/img/effects/radiant-feather.webp',
  forceShard:'assets/img/effects/force-shard.webp',
  psychicWisp:'assets/img/effects/psychic-wisp.webp',
  thunderWave:'assets/img/effects/thunder-wave.webp',
  boltBludgeoning:'assets/img/effects/bolt-bludgeoning.webp',
  boltPiercing:'assets/img/effects/bolt-piercing.webp',
  boltSlashing:'assets/img/effects/bolt-slashing.webp',
  boltHealing:'assets/img/effects/bolt-healing.webp',
  boltMagic:'assets/img/effects/bolt-magic.webp',
  stoneFragment:'assets/img/effects/stone-fragment.webp',
  metalFragment:'assets/img/effects/metal-fragment.webp',
  healingLeaf:'assets/img/effects/healing-leaf.webp',
  arcaneFragment:'assets/img/effects/arcane-fragment.webp',
  cubeFire:'assets/img/effects/cube-fire.webp',
  cubeFrost:'assets/img/effects/cube-frost.webp',
  cubeArcane:'assets/img/effects/cube-arcane.webp',
  coneFire:'assets/img/effects/cone-fire.webp',
  coneFrost:'assets/img/effects/cone-frost.webp',
  coneArcane:'assets/img/effects/cone-arcane.webp',
  teleportMistDetail:'assets/img/effects/teleport-mist-detail.webp',
  teleportShadowDetail:'assets/img/effects/teleport-shadow-detail.webp',
  teleportStarlightDetail:'assets/img/effects/teleport-starlight-detail.webp',
  layerEmbers:'assets/img/effects/layer-embers.webp',
  layerCrystals:'assets/img/effects/layer-crystals.webp',
  layerEthereal:'assets/img/effects/layer-ethereal.webp',
  lineLightning:'assets/img/effects/line-lightning.webp',
  lineFire:'assets/img/effects/line-fire.webp',
  lineFrost:'assets/img/effects/line-frost.webp',
  lineArcane:'assets/img/effects/line-arcane.webp',
  lineToxic:'assets/img/effects/line-toxic.webp',
  linePhysical:'assets/img/effects/line-physical.webp',
  coneVolumeFire:'assets/img/effects/cone-volume-fire.webp',
  coneVolumeIce:'assets/img/effects/cone-volume-ice.webp',
  coneVolumeMagic:'assets/img/effects/cone-volume-magic.webp',
  coneLayerFlames:'assets/img/effects/cone-layer-flames.webp',
  coneLayerFrost:'assets/img/effects/cone-layer-frost.webp',
  coneLayerEnergy:'assets/img/effects/cone-layer-energy.webp',
  coneDustDetail:'assets/img/effects/cone-dust-detail.webp',
  coneToxicDetail:'assets/img/effects/cone-toxic-detail.webp',
  coneSparkDetail:'assets/img/effects/cone-spark-detail.webp',
  coneLightning:'assets/img/effects/cone-lightning.webp',
  coneThunder:'assets/img/effects/cone-thunder.webp',
  coneAcid:'assets/img/effects/cone-acid.webp',
  conePoison:'assets/img/effects/cone-poison.webp',
  coneNecrotic:'assets/img/effects/cone-necrotic.webp',
  coneRadiant:'assets/img/effects/cone-radiant.webp',
  coneForce:'assets/img/effects/cone-force.webp',
  conePsychic:'assets/img/effects/cone-psychic.webp',
  coneBludgeoning:'assets/img/effects/cone-bludgeoning.webp',
  conePiercing:'assets/img/effects/cone-piercing.webp',
  coneSlashing:'assets/img/effects/cone-slashing.webp',
  coneHealing:'assets/img/effects/cone-healing.webp',
};
export const ACTION_DURATION = 2300;
// Фиксированная скорость в клетках в секунду, независимо от масштаба карты.
export const PROJECTILE_SPEED = 12;
export const PROJECTILE_START = 184;
export const PROJECTILE_IMPACT_DURATION = 1150;
export function projectileArrival(source,target) {
  return PROJECTILE_START+Math.hypot(target.x-source.x,target.y-source.y)*1000/PROJECTILE_SPEED;
}
export function projectileProgress(source,target,elapsed) {
  const duration=projectileArrival(source,target)-PROJECTILE_START;
  return duration<=0?(elapsed>=PROJECTILE_START?1:0):Math.max(0,Math.min(1,(elapsed-PROJECTILE_START)/duration));
}
export function actionEffectDuration(effect) {
  const projectile=effect.attack?effect.attack.range==='ranged':effect.projectile!==false;
  if(!projectile||!effect.source||!Array.isArray(effect.targets)||!effect.targets.length)return ACTION_DURATION;
  const last=effect.missiles ? Math.max(...effect.targets.map((p,i)=>missileArrival(effect.source,p,i))) : Math.max(...effect.targets.map(p=>projectileArrival(effect.source,p)));
  const areaTail=effect.area||effect.areas?.length?ACTION_DURATION*.92:PROJECTILE_IMPACT_DURATION;
  return Math.max(ACTION_DURATION,last+areaTail);
}
// Дротики летят быстрее обычных снарядов; каждый имеет собственную дугу.
export function missileArrival(source,target,index) {
  const distance=Math.hypot(target.x-source.x,target.y-source.y);
  return 100 + (index%4)*18 + distance*1000/(24+(index%5-2)*.8);
}
export function missilePosition(source,target,index,q) {
  const dx=target.x-source.x,dy=target.y-source.y,len=Math.hypot(dx,dy)||1;
  const bend=((index%2?1:-1)*(.25+(index%4)*.12))*Math.min(len,4);
  const arc=Math.sin(Math.PI*q)*bend;
  return {x:source.x+dx*q-dy/len*arc,y:source.y+dy*q+dx/len*arc};
}
function drawArcaneMissiles(ctx,effect,elapsed,gx,gy,g) {
  const source=effect.source;
  effect.targets.forEach((target,i)=>{
    const start=100+(i%4)*18,arrival=missileArrival(source,target,i);
    if(elapsed>=start&&elapsed<arrival){
      const q=clamp01((elapsed-start)/Math.max(1,arrival-start)), p=missilePosition(source,target,i,q), prev=missilePosition(source,target,i,Math.max(0,q-.04));
      const x=gx(p.x),y=gy(p.y),angle=Math.atan2(gy(p.y)-gy(prev.y),gx(p.x)-gx(prev.x));
      ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.globalCompositeOperation='screen';ctx.globalAlpha=.8+(i%3)*.08;
      const art=effectArt('arcaneMissile');if(art)ctx.drawImage(art,-g*1.35,-g*.55,g*1.55,g*1.1);
      ctx.restore();
      glow(ctx,x,y,g*.22,i%2?'#dc83ff':'#b99aff',.55);
      for(let j=0;j<4;j++){const q2=Math.max(0,q-(j+1)*.025),p2=missilePosition(source,target,i,q2);drawArt(ctx,'arcaneFragment',null,gx(p2.x),gy(p2.y),g*(.04+j*.015),i+j+q*4,.55-j*.1);}
    }
    const phase=(elapsed-arrival)/650;
    if(phase>0&&phase<1)impactArt(ctx,gx(target.x),gy(target.y),g*.65,'#dc8fff','magic','force',phase,true);
  });
}
export function isBeyondCastRange(source,target,range) {
  return range!=null && Math.hypot(target.x-source.x,target.y-source.y)>range+1e-9;
}
export const TELEPORT_DURATION = 1900;
const effectImages=new Map(),effectTints=new Map();
let auraArtPrimed=false,effectArtPrimed=false;
export function primeEffectArt() {
  if(typeof Image==='undefined'||effectArtPrimed)return;
  effectArtPrimed=true;
  if(!auraArtPrimed){auraArtPrimed=true;primeAuraStyles(['fire','frost','storm','poison','darkness','radiance','barrier','tentacles','mist','nature','magic']);}
  for(const [id,src] of Object.entries(EFFECT_ART)){
    if(effectImages.has(id))continue;
    const img=new Image(),entry={image:img,ready:false};effectImages.set(id,entry);
    img.onload=()=>{entry.ready=true;};img.onerror=()=>{entry.failed=true;};img.src=src;
  }
}
const UNTINTED_EFFECT_ART = new Set(['flowers','fire','frost','death','smoke','petal','projectile','sword','spear','hammer','arrow','boltFire','boltFrost','boltStorm','iceShard','boltAcid','boltPoison','boltNecrotic','acidDroplet','poisonVapor','necroticWisp','boltRadiant','boltForce','boltPsychic','boltThunder','radiantFeather','forceShard','psychicWisp','thunderWave','boltBludgeoning','boltPiercing','boltSlashing','boltHealing','boltMagic','stoneFragment','metalFragment','healingLeaf','arcaneFragment','cubeFire','cubeFrost','coneFire','coneFrost','coneArcane','teleportMistDetail','teleportShadowDetail','teleportStarlightDetail','layerEmbers','layerCrystals','lineLightning','lineFire','lineFrost','lineToxic','linePhysical','coneVolumeFire','coneVolumeIce','coneLayerFlames','coneLayerFrost','coneDustDetail','coneToxicDetail','coneLightning','coneThunder','coneAcid','conePoison','coneNecrotic','coneRadiant','coneForce','conePsychic','coneBludgeoning','conePiercing','coneSlashing','coneHealing']);
function effectArt(id,color) {
  primeEffectArt();const e=effectImages.get(id);if(!e?.ready)return null;
  if(!color||UNTINTED_EFFECT_ART.has(id)||typeof document==='undefined')return e.image;
  const key=id+':'+color;if(effectTints.has(key))return effectTints.get(key);
  const canvas=document.createElement('canvas'),w=e.image.naturalWidth||e.image.width,h=e.image.naturalHeight||e.image.height;
  if(!w||!h)return e.image;canvas.width=w;canvas.height=h;const c=canvas.getContext('2d');if(!c)return e.image;
  c.drawImage(e.image,0,0);c.globalCompositeOperation='source-atop';c.globalAlpha=.58;c.fillStyle=color;c.fillRect(0,0,w,h);
  if(effectTints.size>=24)effectTints.delete(effectTints.keys().next().value);effectTints.set(key,canvas);return canvas;
}
const AURA_FOR_EFFECT={fire:'fire',cold:'frost',lightning:'storm',thunder:'storm',acid:'poison',poison:'poison',necrotic:'darkness',radiant:'radiance',force:'barrier',psychic:'tentacles',bludgeoning:'mist',piercing:'frost',slashing:'magic',healing:'nature',magic:'magic'};
const TELEPORT_AURA={mist:'mist',flowers:'nature',lightning:'storm',arcane:'magic',shadow:'darkness',starlight:'radiance'};
const clamp01=n=>Math.max(0,Math.min(1,n));
const smooth=n=>{n=clamp01(n);return n*n*(3-2*n);};
function drawArt(ctx,id,color,x,y,r,angle,opacity) {
  const image=effectArt(id,color);if(!image||opacity<=0)return false;
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.globalAlpha=clamp01(opacity);ctx.drawImage(image,-r,-r,r*2,r*2);ctx.restore();return true;
}
function glow(ctx,x,y,r,color,opacity) {
  if(opacity<=0)return;const grad=ctx.createRadialGradient(x,y,0,x,y,Math.max(1,r));
  grad.addColorStop(0,'#ffffff');grad.addColorStop(.12,color);grad.addColorStop(.5,color+'66');grad.addColorStop(1,color+'00');
  ctx.save();ctx.globalAlpha=clamp01(opacity);ctx.fillStyle=grad;ctx.beginPath();ctx.arc(x,y,Math.max(1,r),0,Math.PI*2);ctx.fill();ctx.restore();
}
function sparks(ctx,x,y,r,color,t,count=28) {
  ctx.save();ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineCap='round';
  for(let i=0;i<count;i++){
    const a=i*2.39996+(i%3)*.17, speed=.3+(i%7)*.14,dist=r*(.15+t*speed),px=x+Math.cos(a)*dist,py=y+Math.sin(a)*dist;
    const alpha=(1-smooth(t))*(.3+.7*Math.abs(Math.sin(i*2.1+t*9)));ctx.globalAlpha=alpha;
    const len=Math.max(1,r*.07*(1-t));ctx.lineWidth=Math.max(1,r*.012);ctx.beginPath();ctx.moveTo(px-Math.cos(a)*len,py-Math.sin(a)*len);ctx.lineTo(px,py);ctx.stroke();
  }ctx.restore();
}
// Слои рассчитываются по времени эффекта, а не по числу кадров: на всех
// экранах траектории совпадают независимо от частоты перерисовки.
function smokeLayer(ctx,x,y,r,phase,opacity) {
  const image=effectArt('smoke');if(!image||opacity<=0)return;
  ctx.save();ctx.globalCompositeOperation='source-over';
  for(let i=0;i<3;i++){
    const age=clamp01(phase-i*.12), spread=r*(.55+age*.6), drift=r*age*(.18+i*.09);
    ctx.save();ctx.translate(x+Math.sin(i*3+phase*2)*drift*.35,y-drift);ctx.rotate((i%2?1:-1)*(phase*.42+i*.8));
    ctx.globalAlpha=clamp01(opacity*(.28+i*.08)*(1-age*.5));ctx.drawImage(image,-spread,-spread,spread*2,spread*2);ctx.restore();
  }
  ctx.restore();
}
function emberLayer(ctx,x,y,r,phase,count=26) {
  ctx.save();ctx.globalCompositeOperation='lighter';ctx.lineCap='round';
  for(let i=0;i<count;i++){
    const angle=i*2.39996, speed=.45+(i%7)*.1, distance=r*phase*speed;
    const px=x+Math.cos(angle)*distance,py=y+Math.sin(angle)*distance-r*phase*.42;
    const life=(1-smooth(phase))*(.45+.55*Math.abs(Math.sin(phase*15+i*3)));
    ctx.globalAlpha=clamp01(life);ctx.strokeStyle=i%3?'#ff8b26':'#fff1b2';ctx.lineWidth=Math.max(1,r*.012);
    ctx.beginPath();ctx.moveTo(px-r*.04*Math.cos(angle),py+r*.04);ctx.lineTo(px,py);ctx.stroke();
  }
  ctx.restore();
}
function petalLayer(ctx,x,y,r,phase,arrival) {
  const image=effectArt('petal');if(!image)return;
  const envelope=Math.sin(Math.PI*phase), drift=arrival?1-phase:phase;
  ctx.save();ctx.globalCompositeOperation='source-over';
  for(let i=0;i<28;i++){
    const seed=i*2.39996,angle=seed+phase*(i%2?1.8:-1.35),distance=r*(.24+(i%7)*.14+drift*.38);
    const px=x+Math.cos(angle)*distance,py=y+Math.sin(angle)*distance+Math.sin(phase*5+i)*r*.10-drift*r*.30;
    const size=r*(.075+(i%4)*.025)*(1+.16*Math.sin(phase*7+i));
    ctx.save();ctx.translate(px,py);ctx.rotate(seed+phase*(2+i%3));ctx.scale(.6+.35*Math.abs(Math.cos(phase*5+i)),1);
    ctx.globalAlpha=clamp01(envelope*(.55+(i%4)*.14));ctx.drawImage(image,-size,-size,size*2,size*2);ctx.restore();
  }
  ctx.restore();
}
function glitterLayer(ctx,x,y,r,phase,color) {
  ctx.save();ctx.globalCompositeOperation='lighter';ctx.lineCap='round';
  for(let i=0;i<32;i++){
    const a=i*2.39996-phase*.8,dist=r*(.2+(i%8)*.13),px=x+Math.cos(a)*dist,py=y+Math.sin(a)*dist;
    const twinkle=Math.pow(Math.max(0,Math.sin(phase*14+i*2.3)),5)*Math.sin(Math.PI*phase);
    if(twinkle<.03)continue;const len=Math.max(1,r*(.025+twinkle*.05));
    ctx.globalAlpha=twinkle*.9;ctx.strokeStyle=i%3?color:'#ffffff';ctx.lineWidth=Math.max(1,r*.008);
    ctx.beginPath();ctx.moveTo(px-len,py);ctx.lineTo(px+len,py);ctx.moveTo(px,py-len);ctx.lineTo(px,py+len);ctx.stroke();
  }ctx.restore();
}
// Небольшие художественные слои движутся по самостоятельным орбитам,
// не привязаны к FPS и не занимают всю область одним изображением.
export function orbitDetailState(index,phase,arrival=false) {
  const age=(phase+index*.17320508)%1,direction=arrival?-1:1;
  return {age,life:Math.sin(Math.PI*age),angle:index*2.39996+direction*phase*Math.PI*2,
    distance:.24+age*.72,size:.14+.05*(index%3),rotation:index*1.7-direction*phase*Math.PI*2};
}
function orbitDetailLayer(ctx,x,y,r,kind,color,phase,opacity,arrival=false) {
  const id=kind==='fire'?'layerEmbers':kind==='frost'?'layerCrystals':'layerEthereal';
  const image=effectArt(id,id==='layerEthereal'?color:null);if(!image||opacity<=0)return;
  ctx.save();ctx.globalCompositeOperation='lighter';
  for(let i=0;i<7;i++){
    const state=orbitDetailState(i,phase,arrival),dist=r*state.distance,size=r*state.size;
    ctx.save();ctx.translate(x+Math.cos(state.angle)*dist,y+Math.sin(state.angle)*dist*.8);
    ctx.rotate(state.rotation);ctx.globalAlpha=clamp01(opacity*state.life*.45);
    ctx.drawImage(image,-size,-size,size*2,size*2);ctx.restore();
  }
  ctx.restore();
}
// Многослойный знак: кольца, начертание и искры имеют разные траектории.
// Всё вычисляется из времени события, поэтому мастер и игрок видят одинаковые фазы.
export function sigilLayerState(phase,reverse=false) {
  const p=clamp01(phase),direction=reverse?-1:1;
  return {outer:direction*p*.85,inner:-direction*p*1.35,
    square:direction*(p*1.65+.10),star:-direction*(p*1.1+.20),
    reveal:smooth(p/.32),breath:1+.035*Math.sin(p*Math.PI*4)};
}
function sigilPolygon(ctx,r,count,step,angle,reveal) {
  const total=count*clamp01(reveal);if(total<=0)return;
  const point=i=>{const a=angle+Math.PI*2*((i*step)%count)/count;return [Math.cos(a)*r,Math.sin(a)*r];};
  ctx.beginPath();let from=point(0);ctx.moveTo(...from);
  for(let i=0;i<Math.ceil(total);i++){
    const to=point(i+1),part=Math.min(1,total-i);
    ctx.lineTo(from[0]+(to[0]-from[0])*part,from[1]+(to[1]-from[1])*part);from=to;
  }
  ctx.stroke();
}
export function drawMagicSigil(ctx,x,y,r,phase,color,opacity,reverse=false) {
  if(r<=0||opacity<=0)return;
  const p=clamp01(phase),v=sigilLayerState(p,reverse),rise=smooth(p/.18),fade=1-smooth((p-.72)/.28),alpha=clamp01(opacity*rise*fade);
  if(alpha<=0)return;
  ctx.save();ctx.globalCompositeOperation='lighter';ctx.translate(x,y);
  // Художественные кольца вращаются независимо; центр остаётся прозрачным.
  drawArt(ctx,'sigilOuter',color,0,0,r*1.32*v.breath,v.outer,alpha*.72);
  drawArt(ctx,'sigilInner',color,0,0,r*.92,v.inner,alpha*.54);
  ctx.lineJoin='round';ctx.lineCap='round';
  for(const [stroke,width,strength] of [[color,.025,.18],['#fff5dd',.007,.62]]){
    ctx.strokeStyle=stroke;ctx.lineWidth=Math.max(.5,r*width);ctx.globalAlpha=clamp01(alpha*strength);
    sigilPolygon(ctx,r*.72,4,1,v.square,v.reveal);
    sigilPolygon(ctx,r*.49,4,1,-v.square*.8+.5,v.reveal);
    sigilPolygon(ctx,r*.68,8,3,v.star,v.reveal);
  }
  // Индивидуально пульсирующие искры расходятся от кольца; не одна текстура.
  const image=effectArt('sigilSpark',color);
  if(image)for(let i=0;i<28;i++){
    const age=(p*1.5+i*.61803399)%1,life=Math.sin(Math.PI*age),a=i*2.39996+(reverse?-p:p)*1.2;
    const distance=r*(.68+.46*age+.06*Math.sin(i*3.1)),size=r*(.035+.018*(i%3));
    ctx.save();ctx.translate(Math.cos(a)*distance,Math.sin(a)*distance);ctx.rotate(i+p*2);
    ctx.globalAlpha=clamp01(alpha*life*(.35+.5*Math.abs(Math.sin(p*9+i))));
    ctx.drawImage(image,-size,-size,size*2,size*2);ctx.restore();
  }
  ctx.restore();
}
function lightTrail(ctx,sx,sy,ex,ey,q,g,color,type) {
  const x=sx+(ex-sx)*q,y=sy+(ey-sy)*q,dx=ex-sx,dy=ey-sy,len=Math.hypot(dx,dy)||1;
  ctx.save();ctx.lineCap='round';ctx.lineJoin='round';ctx.shadowColor=color;ctx.shadowBlur=Math.max(6,g*.3);
  for(let layer=0;layer<2;layer++){
    ctx.globalAlpha=layer?.85:.36;ctx.lineWidth=Math.max(1,g*(layer?.035:.16));ctx.strokeStyle=layer?'#ffffff':color;ctx.beginPath();
    const start=Math.max(0,q-.28);ctx.moveTo(sx+dx*start,sy+dy*start);
    for(let i=1;i<=18;i++){const p=start+(q-start)*i/18;let off=0;
      if(type==='lightning'||type==='thunder')off=Math.sin(i*13.2+Math.floor(q*35)*3)*g*.18*(i===18?0:1);
      else off=Math.sin(p*19+q*8)*g*.035;
      ctx.lineTo(sx+dx*p-dy/len*off,sy+dy*p+dx/len*off);
    }ctx.stroke();
  }
  ctx.restore();
  if(type==='fire')smokeLayer(ctx,x-dx/len*g*.25,y-dy/len*g*.25,g*.5,q,.5);
  glow(ctx,x,y,Math.max(9,g*.65),color,.75);
  const head=type==='fire'?'projectile':type==='cold'?'frost':type==='necrotic'||type==='poison'?'death':'burst';
  drawArt(ctx,head,color,x,y,g*.72,Math.atan2(dy,dx),.8);
  if(type!=='fire')drawArt(ctx,'portal',color,x,y,g*.48,-q*2,.35);
  drawArt(ctx,'burst',color,x,y,g*.42,q*4,.65);
  sparks(ctx,x,y,g*.52,color,q*.6,12);if(type==='fire')emberLayer(ctx,x,y,g*.5,q*.6,12);
}
// Стихии используют разные иллюстрации и независимые частицы, а не
// перекраску единого шара. Все частицы привязаны к фазе, не к FPS.
export const ELEMENTAL_PROJECTILE_ART={fire:'boltFire',cold:'boltFrost',lightning:'boltStorm',acid:'boltAcid',poison:'boltPoison',necrotic:'boltNecrotic',radiant:'boltRadiant',force:'boltForce',psychic:'boltPsychic',thunder:'boltThunder',bludgeoning:'boltBludgeoning',piercing:'boltPiercing',slashing:'boltSlashing',healing:'boltHealing',magic:'boltMagic'};
function elementalProjectile(ctx,sx,sy,ex,ey,q,g,color,type) {
  const dx=ex-sx,dy=ey-sy,len=Math.hypot(dx,dy);if(len<.01)return;
  const ux=dx/len,uy=dy/len,nx=-uy,ny=ux,angle=Math.atan2(dy,dx),distance=len*q;
  const x=sx+dx*q,y=sy+dy*q,trail=Math.min(distance,g*2.7),entry=smooth(distance/Math.max(1,g*.4));
  // Ни дым, ни частицы не выходят за плоскость старта.
  ctx.save();ctx.beginPath();ctx.moveTo(sx+nx*g*4,sy+ny*g*4);ctx.lineTo(sx-nx*g*4,sy-ny*g*4);
  ctx.lineTo(x+ux*g*.4-nx*g*4,y+uy*g*.4-ny*g*4);ctx.lineTo(x+ux*g*.4+nx*g*4,y+uy*g*.4+ny*g*4);ctx.closePath();ctx.clip();
  ctx.save();ctx.globalCompositeOperation='lighter';
  // Мягкий центральный след светит независимо от художественного спрайта.
  if(trail>0){
    const grad=ctx.createLinearGradient(x-ux*trail,y-uy*trail,x,y);
    grad.addColorStop(0,color+'00');grad.addColorStop(.65,color+(type==='poison'||type==='necrotic'?'22':'55'));grad.addColorStop(1,color+(type==='poison'||type==='necrotic'?'55':'bb'));
    ctx.strokeStyle=grad;ctx.lineCap='round';ctx.lineWidth=Math.max(1,g*(type==='lightning'?.055:type==='poison'||type==='necrotic'?.06:.13));ctx.beginPath();ctx.moveTo(x-ux*trail,y-uy*trail);ctx.lineTo(x,y);ctx.stroke();
  }
  ctx.restore();
  if(type==='fire'){
    for(let i=0;i<3;i++){
      const d=trail*(.22+i*.27),offset=Math.sin(q*8+i*3)*g*.09;
      smokeLayer(ctx,x-ux*d+nx*offset,y-uy*d+ny*offset,g*(.34+i*.10),q*.55,entry*.45);
    }
  } else if(type==='bludgeoning'){
    for(let i=0;i<3;i++){
      const d=trail*(.2+i*.24),off=Math.sin(q*8+i*3)*g*.08;
      smokeLayer(ctx,x-ux*d+nx*off,y-uy*d+ny*off,g*(.25+i*.09),q*.65,entry*.35);
    }
  } else if(type==='poison'||type==='necrotic'){
    const wisp=type==='poison'?'poisonVapor':'necroticWisp';
    ctx.save();ctx.globalCompositeOperation='lighter';
    for(let i=0;i<6;i++){
      const d=trail*(.12+i*.15),offset=Math.sin(q*8+i*2.1)*g*(.10+i*.018);
      drawArt(ctx,wisp,null,x-ux*d+nx*offset,y-uy*d+ny*offset,g*(.22+i*.055),q*(i%2?1:-1)*2+i,entry*(.25-i*.022));
    }ctx.restore();
  } else if(type==='psychic'||type==='thunder'){
    ctx.save();ctx.globalCompositeOperation='lighter';
    for(let i=0;i<5;i++){
      const d=trail*(.12+i*.17),off=type==='psychic'?Math.sin(q*11+i*2)*g*.18:0;
      const px=x-ux*d+nx*off,py=y-uy*d+ny*off;
      const art=type==='psychic'?'psychicWisp':'thunderWave';
      const r=type==='psychic'?g*(.26+i*.04):g*(.22+i*.055);
      ctx.save();ctx.translate(px,py);ctx.rotate(type==='psychic'?angle+Math.sin(q*8+i)*.3:angle+Math.PI/2);
      if(type==='thunder')ctx.scale(.62,1);
      drawArt(ctx,art,null,0,0,r,0,entry*(.27-i*.025));ctx.restore();
    }ctx.restore();
  } else if(type==='cold'){
    for(let i=0;i<4;i++){
      const d=trail*(.15+i*.22),offset=Math.sin(q*9+i*2)*g*.12;
      drawArt(ctx,'frost',null,x-ux*d+nx*offset,y-uy*d+ny*offset,g*(.26+i*.035),q*.8+i,entry*.13);
    }
  }
  orbitDetailLayer(ctx,x-ux*g*.12,y-uy*g*.12,g*.42,AURA_FOR_EFFECT[type]||'magic',color,q,entry*.65);
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.beginPath();ctx.rect(-distance,-g*2,distance+g*.12,g*4);ctx.clip();
  const sprite=effectArt(ELEMENTAL_PROJECTILE_ART[type]);
  if(sprite){
    const w=g*3.15,h=w*(sprite.naturalHeight||sprite.height)/(sprite.naturalWidth||sprite.width);
    ctx.globalCompositeOperation=type==='bludgeoning'?'source-over':'lighter';ctx.globalAlpha=entry*.9;ctx.drawImage(sprite,-w*.93,-h/2,w,h);
  }
  ctx.restore();
  ctx.save();ctx.globalCompositeOperation='lighter';
  for(let i=0;i<22;i++){
    // Позади снаряда; ни одна частица не появляется до точки запуска.
    const d=trail*((q*2.2+i*.173)%1),side=Math.sin(i*12.3+q*10)*g*(.10+.025*(i%4));
    const px=x-ux*d+nx*side,py=y-uy*d+ny*side,fade=entry*(1-d/Math.max(trail,1))*(.35+.6*Math.abs(Math.sin(q*12+i)));
    if(type==='cold')drawArt(ctx,'iceShard',null,px,py,g*(.06+.025*(i%3)),angle+i+q*2,fade*.8);
    else if(type==='bludgeoning'){
      ctx.save();ctx.globalCompositeOperation='source-over';drawArt(ctx,'stoneFragment',null,px,py,g*(.07+.03*(i%3)),angle+i+q*3,fade*.8);ctx.restore();
    }
    else if(type==='piercing'||type==='slashing')drawArt(ctx,'metalFragment',null,px,py,g*(.06+.02*(i%3)),angle+i+(type==='slashing'?q*5:q),fade*.65);
    else if(type==='healing'){
      if(i%2===0)drawArt(ctx,'healingLeaf',null,px,py,g*(.08+.025*(i%3)),angle+i+q*3,fade*.75);
      else drawArt(ctx,'petal',null,px,py,g*(.055+.02*(i%3)),angle+i-q*2,fade*.55);
    }
    else if(type==='magic'){
      if(i%2===0)drawArt(ctx,'arcaneFragment',null,px,py,g*(.07+.02*(i%3)),angle+i+q*2,fade*.65);
    }
    else if(type==='acid')drawArt(ctx,'acidDroplet',null,px,py,g*(.055+.022*(i%4)),angle+i+q*2,fade*.9);
    else if(type==='radiant'){
      if(i%3===0)drawArt(ctx,'radiantFeather',null,px,py,g*(.09+.025*(i%3)),angle+i+q*2,fade*.75);
      else {ctx.globalAlpha=clamp01(fade*.75);ctx.strokeStyle=i%2?'#ffe8a0':'#ffffff';ctx.lineWidth=Math.max(.7,g*.008);const size=g*.035;ctx.beginPath();ctx.moveTo(px-size,py);ctx.lineTo(px+size,py);ctx.moveTo(px,py-size);ctx.lineTo(px,py+size);ctx.stroke();}
    }
    else if(type==='force')drawArt(ctx,'forceShard',null,px,py,g*(.06+.025*(i%3)),angle+i+q*3,fade*.7);
    else if(type==='psychic'){
      if(i%3===0)drawArt(ctx,'psychicWisp',null,px,py,g*(.1+.02*(i%3)),angle+Math.sin(q*7+i),fade*.38);
    }
    else if(type==='thunder'){
      if(i%4===0)drawArt(ctx,'thunderWave',null,px,py,g*(.09+.02*(i%3)),angle+q,fade*.35);
    }
    else if(type==='poison'||type==='necrotic'){
      const wisp=type==='poison'?'poisonVapor':'necroticWisp';
      if(i%3===0)drawArt(ctx,wisp,null,px,py,g*(.08+.03*(i%4)),i+q*3,fade*.4);
    }
    else {
      ctx.globalAlpha=clamp01(fade);ctx.strokeStyle=type==='fire'?(i%3?'#ff8b31':'#fff2b0'):(i%3?'#9ddcff':'#ffffff');
      ctx.lineWidth=Math.max(.7,g*.01);ctx.lineCap='round';ctx.beginPath();ctx.moveTo(px-ux*g*.045,py-uy*g*.045);ctx.lineTo(px+ux*g*.02,py+uy*g*.02);ctx.stroke();
    }
  }
  if(type==='lightning'&&trail>g*.1){
    // Ветвление меняется скачками, как электрический разряд.
    const tick=Math.floor(q*42);
    for(let branch=0;branch<3;branch++){
      ctx.strokeStyle=branch?'#87bfff':'#ffffff';ctx.globalAlpha=entry*(branch?.32:.68);ctx.lineWidth=Math.max(.7,g*(branch?.01:.022));ctx.beginPath();ctx.moveTo(x,y);
      for(let j=1;j<=8;j++){const d=trail*j/8,off=Math.sin(j*8.7+branch*5+tick*2.9)*g*.18*(j===8?.2:1);ctx.lineTo(x-ux*d+nx*off,y-uy*d+ny*off);}ctx.stroke();
    }
  }
  ctx.restore();
  glow(ctx,x,y,g*(type==='fire'?.34:.28),color,entry*(type==='lightning'?.48:type==='necrotic'||type==='bludgeoning'?.13:.28));
  ctx.restore();
}
// Взрыв начинается в центре попадания: фронт только расходится наружу,
// а не летает вокруг области. Каждый слой имеет собственную фазу и размер.
export function fireExplosionState(phase) {
  const p=clamp01(phase),expand=t=>1-Math.pow(1-clamp01(t),3);
  return {radius:.08+.92*expand(p/.55),frontRadius:.08+.92*expand((p-.035)/.65),
    coreAlpha:smooth(p/.08)*(1-smooth((p-.34)/.50)),
    frontAlpha:smooth((p-.04)/.13)*(1-smooth((p-.57)/.43)),
    smokeAlpha:smooth((p-.32)/.24)*(1-smooth((p-.78)/.22))};
}
export function fireExplosionFrontState(index,phase) {
  const p=clamp01(phase),angle=index*Math.PI/4;
  return {angle,offset:.025*Math.sin(p*13+index*2.2),
    rotation:.09*Math.sin(p*10+index*1.7),
    flicker:.45+.55*Math.sin(p*9+index*1.4)**2};
}
export function fireExplosionEmberState(index,phase) {
  const p=clamp01(phase),angle=index*2.39996323,reach=(.65+(index%5)*.07)*smooth(p/.75);
  return {x:Math.cos(angle)*reach,y:Math.sin(angle)*reach,
    alpha:smooth(p/.12)*(1-smooth((p-.48)/.40))*(.55+.45*Math.sin(index*2.1+p*12)**2)};
}
function drawFireExplosion(ctx,x,y,r,phase) {
  const v=fireExplosionState(phase);if(phase<=0||phase>=1)return;
  ctx.save();ctx.globalCompositeOperation='lighter';
  // Вспышка освещает центр до появления фронта, не вводя дополнительной геометрии области.
  const light=ctx.createRadialGradient(x,y,0,x,y,Math.max(1,r*v.radius));
  light.addColorStop(0,'#fff5ba');light.addColorStop(.28,'#ff9c28');light.addColorStop(1,'#ff450000');
  ctx.save();ctx.globalAlpha=v.coreAlpha*.24;ctx.fillStyle=light;
  ctx.fillRect(x-r*v.radius,y-r*v.radius,r*v.radius*2,r*v.radius*2);ctx.restore();
  drawArt(ctx,'fireExplosionCore',null,x,y,r*v.radius*.9,phase*.10,v.coreAlpha*.86);
  drawArt(ctx,'fireExplosionFront',null,x,y,r*v.frontRadius, -phase*.12,v.frontAlpha*.80);
  // Лепестки фронта вспыхивают и скручиваются независимо, оставаясь
  // в своих радиальных секторах: это не разлетающиеся клубы.
  for(let i=0;i<8;i++){
    const f=fireExplosionFrontState(i,phase),a=f.angle,outer=r*2;
    ctx.save();ctx.beginPath();ctx.moveTo(x,y);
    for(let j=0;j<=4;j++){const theta=a-Math.PI/8+j*Math.PI/16;ctx.lineTo(x+Math.cos(theta)*outer,y+Math.sin(theta)*outer);}
    ctx.closePath();ctx.clip();
    drawArt(ctx,'fireExplosionFront',null,x+Math.cos(a)*r*f.offset,y+Math.sin(a)*r*f.offset,r*v.frontRadius,a+f.rotation,v.frontAlpha*f.flicker*.20);
    ctx.restore();
  }
  // Внутренний огонь движется независимо от ударного фронта.
  drawArt(ctx,'fireExplosionCore',null,x,y,r*v.radius*.58,-phase*.22,v.coreAlpha*.36);
  for(let i=0;i<20;i++){
    const ember=fireExplosionEmberState(i,phase),size=r*(.018+(i%3)*.006);
    drawArt(ctx,'layerEmbers',null,x+r*ember.x,y+r*ember.y,size,i*2.1,ember.alpha*.70);
  }
  ctx.restore();
  if(v.smokeAlpha>0){ctx.save();ctx.globalCompositeOperation='source-over';
    drawArt(ctx,'smoke',null,x,y,r*(.35+.40*v.radius),phase*.08,v.smokeAlpha*.16);ctx.restore();}
}
function impactArt(ctx,x,y,g,color,kind,type,t,detail=true) {
  const phase=clamp01(t), alpha=Math.sin(Math.PI*phase), r=g*(.32+smooth(phase)*1.1);
  if(type==='fire'){drawFireExplosion(ctx,x,y,g*1.35,phase);return;}
  if(type==='radiant'){
    drawHolyGround(ctx,{shape:'sphere',x,y,size:r},phase*4200,n=>n,n=>n,1,alpha);
    glitterLayer(ctx,x,y,r*1.1,phase,color);return;
  }
  if(kind==='fire'||kind==='darkness'||kind==='poison')smokeLayer(ctx,x,y,r*1.55,phase,alpha*(kind==='fire'?.95:.55));
  orbitDetailLayer(ctx,x,y,r*1.2,kind,color,phase,alpha);
  glow(ctx,x,y,r*1.6,color,alpha*.24);
  if(detail){drawTokenAura(ctx,x,y,r*.85,kind,color,phase*2100,null,{opacity:alpha*.28});drawRoundField(ctx,x,y,r*.9,type,kind,color,phase,alpha);}
  const unique=kind==='fire'?'fire':kind==='frost'?'frost':kind==='darkness'||kind==='poison'?'death':'burst';
  drawArt(ctx,unique,color,x,y,r*(1.15+phase*.25),phase*.35,alpha*.32);
  if(unique!=='burst')drawArt(ctx,'burst',color,x,y,r*.85,-phase*.7,alpha*.10);
  drawArt(ctx,'portal',color,x,y,r*.95,-phase*1.1,alpha*.10);
  sparks(ctx,x,y,r*1.25,color,phase,32);
  if(kind==='fire')emberLayer(ctx,x,y,r*1.35,phase);
  if(kind==='radiance'||kind==='nature'||kind==='magic')glitterLayer(ctx,x,y,r*1.35,phase,color);
}
export const ATTACK_WEAPONS={sword:'slashing',spear:'piercing',hammer:'bludgeoning',arrow:'piercing'};
// Спрайт стрелы занимает квадрат 2.1 клетки: остриё находится на
// правом краю, а x/y спрайта — его центр.
export function arrowFlightPosition(sx,sy,ex,ey,q,g) {
  const dx=ex-sx,dy=ey-sy,len=Math.hypot(dx,dy),ux=len?dx/len:1,uy=len?dy/len:0;
  const tipX=sx+dx*q,tipY=sy+dy*q;
  return {tipX,tipY,x:tipX-ux*g*1.01,y:tipY-uy*g*1.01,ux,uy};
}
// Физический удар — самостоятельная анимация; аура только оформление и не
// меняет тип урона оружия или правила попадания.
function drawWeaponAttack(ctx,effect,t,gx,gy,g) {
  const a=effect.attack,weapon=a.weapon,range=a.range,aura=a.aura;
  const color=EFFECT_TYPES.find(e=>e.id===aura)?.color,kind=AURA_FOR_EFFECT[aura]||'magic';
  const sx=gx(effect.source.x),sy=gy(effect.source.y);
  const elapsed=t*actionEffectDuration(effect);
  for(const target of effect.targets){
    const ex=gx(target.x),ey=gy(target.y),dx=ex-sx,dy=ey-sy,angle=Math.atan2(dy,dx),len=Math.hypot(dx,dy)||1;
    if(range==='ranged'){
      const arrival=projectileArrival(effect.source,target),q=projectileProgress(effect.source,target,elapsed),{tipX,tipY,x,y,ux,uy}=arrowFlightPosition(sx,sy,ex,ey,q,g),
        visible=clamp01((elapsed-PROJECTILE_START)/80);
      if(elapsed>=PROJECTILE_START && elapsed<arrival){
        ctx.save();ctx.lineCap='round';ctx.strokeStyle=color||'#ddd1ad';ctx.globalAlpha=visible*(color?.36:.24);ctx.lineWidth=Math.max(1,g*.035);
        ctx.beginPath();ctx.moveTo(tipX-ux*g*1.15,tipY-uy*g*1.15);ctx.lineTo(tipX,tipY);ctx.stroke();ctx.restore();
        if(color){drawTokenAura(ctx,tipX,tipY,g*.32,kind,color,t*2300,null,{opacity:visible*.48});orbitDetailLayer(ctx,tipX,tipY,g*.20,kind,color,q,visible*.5);sparks(ctx,tipX,tipY,g*.24,color,q*.55,10);}
        ctx.save();ctx.globalCompositeOperation='source-over';drawArt(ctx,'arrow',null,x,y,g*1.05,angle,visible);ctx.restore();
      }
    } else {
      const swing=smooth((t-.12)/.34),fade=t<.58?Math.min(1,t/.12):Math.max(0,1-(t-.58)/.18);
      const reach=Math.min(len*.5,g*.8),x=sx+dx/len*reach*(.65+swing*.35),y=sy+dy/len*reach*(.65+swing*.35);
      const rotation=angle+(weapon==='sword'?(-.8+1.6*swing):weapon==='hammer'?(-.65+1.0*swing):0);
      if(fade>0){
        if(color){drawTokenAura(ctx,x,y,g*.9,kind,color,t*2300,null,{opacity:fade*.62});orbitDetailLayer(ctx,x,y,g*.45,kind,color,t,fade*.6);if(aura==='fire')smokeLayer(ctx,x,y,g*.8,t,fade*.55);}
        if(weapon!=='spear' && t>.17&&t<.55){ctx.save();ctx.strokeStyle=color||'#d6d9dc';ctx.globalAlpha=.28*fade;ctx.lineWidth=Math.max(1,g*.045);ctx.beginPath();ctx.arc(sx,sy,g*.9,angle-.8,angle-.8+1.6*swing);ctx.stroke();ctx.restore();}
        ctx.save();ctx.globalCompositeOperation='source-over';drawArt(ctx,weapon,null,x,y,g*1.25,rotation,fade);ctx.restore();
      }
    }
    const hitStart=range==='ranged'?projectileArrival(effect.source,target):ACTION_DURATION*.58;
    const hitPhase=(elapsed-hitStart)/(range==='ranged'?650:ACTION_DURATION*.3);
    if(hitPhase>0&&hitPhase<1){const p=hitPhase;if(color){glow(ctx,ex,ey,g*.55,color,Math.sin(Math.PI*p)*.35);orbitDetailLayer(ctx,ex,ey,g*.5,kind,color,p,Math.sin(Math.PI*p));sparks(ctx,ex,ey,g*.6,color,p,12);}else sparks(ctx,ex,ey,g*.3,'#d7d1c3',p,7);}
  }
}
// Проекция куба — именно квадрат, а не круг, обрезанный прямоугольником.
// Две текстуры и частицы движутся отдельно, не поворачивая саму область.
function drawCubeField(ctx,x,y,side,color,kind,phase,opacity,lingering=false) {
  const art=kind==='fire'?'coneVolumeFire':kind==='frost'?'coneVolumeIce':kind==='poison'?'coneToxicDetail':kind==='darkness'?'necroticWisp':'coneVolumeMagic';
  const image=effectArt(art,art==='coneVolumeMagic'?color:null);
  const spread=lingering?1:(.52+.48*smooth(phase/.35)), size=side*spread;
  // Нежная подложка сохраняет читаемую квадратную область; самостоятельные
  // полупрозрачные клубы движутся поверх неё и не повторяют сетку.
  const base=effectArt(kind==='fire'?'cubeFire':kind==='frost'?'cubeFrost':'cubeArcane',kind==='fire'||kind==='frost'?null:color);
  ctx.save();ctx.globalCompositeOperation='lighter';
  if(base){ctx.globalAlpha=clamp01(opacity*(lingering?.09:.16));ctx.drawImage(base,x-size/2,y-size/2,size,size);}
  if(image)for(let i=0;i<14;i++){
    const u=((i*.61803399+.11)%1-.5)*.80,v=((i*.75487767+.37)%1-.5)*.80;
    const wave=Math.sin(phase*Math.PI*2+i*1.7),patch=size*(.31+.06*(i%3)+.02*wave);
    const px=x+size*(u+wave*.025),py=y+size*(v+Math.cos(phase*Math.PI*2+i)*.025);
    ctx.save();ctx.translate(px,py);ctx.rotate(i*2.4+Math.sin(phase*Math.PI*2+i)*.25);
    ctx.globalAlpha=clamp01(opacity*(lingering?.21:.35)*(.8+.2*wave));
    ctx.drawImage(image,-patch/2,-patch/2,patch,patch);ctx.restore();
  }
  ctx.restore();
  // Частицы равномерно распределены по площади, а не по окружности.
  ctx.save();ctx.globalCompositeOperation='lighter';
  for(let i=0;i<12;i++){
    const wave=Math.sin(phase*7+i*2.4),u=((i*.61803399+.17)%1-.5)*.84,v=((i*.75487767+.29)%1-.5)*.84;
    const px=x+u*size+wave*size*.025,py=y+v*size+Math.cos(phase*6+i)*size*.025;
    const particle=kind==='fire'?'fire':kind==='frost'?'iceShard':kind==='poison'?'poisonVapor':kind==='darkness'?'necroticWisp':'arcaneFragment';
    const flicker=(.45+.55*Math.abs(Math.sin(phase*8+i*1.7)))*opacity;
    drawArt(ctx,particle,null,px,py,size*(kind==='fire'?.07:.045),i+phase*(i%2?2:-2),flicker*(lingering?.32:.45));
  }
  ctx.restore();
}
// Конус растёт от вершины в выбранном направлении; никакие центральные
// круглые вспышки или снаряды не добавляются автоматически.
export const CONE_ART={fire:'coneFire',cold:'coneFrost',magic:'coneArcane',lightning:'coneLightning',thunder:'coneThunder',acid:'coneAcid',poison:'conePoison',necrotic:'coneNecrotic',radiant:'coneRadiant',force:'coneForce',psychic:'conePsychic',bludgeoning:'coneBludgeoning',piercing:'conePiercing',slashing:'coneSlashing',healing:'coneHealing'};
const CONE_PARTICLE={fire:'fire',cold:'iceShard',magic:'arcaneFragment',lightning:'boltStorm',thunder:'thunderWave',acid:'acidDroplet',poison:'poisonVapor',necrotic:'necroticWisp',radiant:'radiantFeather',force:'forceShard',psychic:'psychicWisp',bludgeoning:'stoneFragment',piercing:'metalFragment',slashing:'metalFragment',healing:'healingLeaf'};
// Струи не зависят от FPS: каждая проходит свой путь от вершины к краю,
// появляется и исчезает плавно. Для некоторых стихий используются только
// хвосты их иллюстраций, без летящих снарядов.
const CONE_FLOW={fire:'coneLayerFlames',cold:'coneLayerFrost',lightning:'boltStorm',thunder:'coneLayerEnergy',acid:'boltAcid',poison:'coneLayerEnergy',necrotic:'coneLayerEnergy',radiant:'coneLayerEnergy',force:'boltForce',psychic:'psychicWisp',bludgeoning:'coneLayerEnergy',piercing:'boltPiercing',slashing:'boltSlashing',healing:'coneLayerEnergy',magic:'coneLayerEnergy'};
export function coneStreamState(index,phase) {
  const cycle=(phase*(index%3===0?1:2)+index*.173)%1, spread=(index-3)*.115;
  return {cycle,life:Math.sin(Math.PI*cycle),pos:.1+cycle*.84,spread,
    drift:Math.sin(phase*Math.PI*4+index*2.3)*.035,
    width:.32+.08*Math.sin(phase*Math.PI*2+index),angle:Math.atan(spread)+Math.sin(phase*Math.PI*2+index)*.07};
}
function drawConeStreams(ctx,length,type,color,phase,opacity,lingering) {
  const id=CONE_FLOW[type]||'coneLayerEnergy',image=effectArt(id,id==='coneLayerEnergy'?color:null);
  if(!image)return;
  const iw=image.naturalWidth||image.width,ih=image.naturalHeight||image.height;if(!iw||!ih)return;
  const tail=id.startsWith('bolt'),sw=iw*(tail?.58:1);
  ctx.save();ctx.globalCompositeOperation='lighter';
  for(let i=0;i<7;i++){
    const state=coneStreamState(i,phase),px=length*state.pos,py=length*state.pos*(state.spread+state.drift);
    const width=length*state.width,height=length*(.14+state.pos*.14);
    ctx.save();ctx.translate(px,py);ctx.rotate(state.angle);
    if(i%2)ctx.scale(1,-1);
    ctx.globalAlpha=clamp01(opacity*state.life*(lingering?.22:.38));
    ctx.drawImage(image,0,0,sw,ih,-width*.5,-height*.5,width,height);ctx.restore();
  }
  ctx.restore();
}
// Отдельные разноскоростные клубы и блики, а не ещё одна плоская копия поля.
const CONE_DETAIL={fire:'coneSparkDetail',cold:'coneSparkDetail',lightning:'coneSparkDetail',thunder:'thunderWave',acid:'coneToxicDetail',poison:'coneToxicDetail',necrotic:'necroticWisp',radiant:'coneSparkDetail',force:'forceShard',psychic:'psychicWisp',bludgeoning:'coneDustDetail',piercing:'metalFragment',slashing:'metalFragment',healing:'healingLeaf',magic:'coneSparkDetail'};
export function coneDetailState(index,phase) {
  const speed=index%2?2:1,age=(phase*speed+index*.271828)%1;
  const p=.14+age*.79,side=((index*.61803399)%1-.5)*.72;
  return {age,p,side,alpha:Math.sin(Math.PI*age),angle:Math.sin(phase*Math.PI*2+index*2)*.22};
}
function drawConeDetails(ctx,length,type,color,phase,opacity,lingering) {
  const id=CONE_DETAIL[type]||'coneSparkDetail';
  for(let i=0;i<6;i++){
    const v=coneDetailState(i,phase),size=length*(.045+v.p*.065)*(i%3===0?1.45:1);
    ctx.save();if(type==='bludgeoning')ctx.globalCompositeOperation='source-over';
    drawArt(ctx,id,id==='coneSparkDetail'?color:null,length*v.p,length*v.p*(v.side+Math.sin(phase*Math.PI*2+i)*.035),size,v.angle+i*.45,opacity*v.alpha*(lingering?.30:.48));ctx.restore();
  }
}
// Объём строится из отдельных клубов: они перекрываются на разных
// расстояниях и движутся с разными фазами. Никакой треугольной подложки.
const CONE_VOLUME={fire:'coneVolumeFire',cold:'coneVolumeIce',lightning:'boltStorm',thunder:'coneVolumeMagic',acid:'coneToxicDetail',poison:'coneToxicDetail',necrotic:'necroticWisp',radiant:'coneVolumeMagic',force:'coneVolumeMagic',psychic:'psychicWisp',bludgeoning:'coneDustDetail',piercing:'metalFragment',slashing:'metalFragment',healing:'coneVolumeMagic',magic:'coneVolumeMagic'};
export function coneVolumeState(index,phase) {
  const age=(phase+(index*.61803399)%1)%1;
  const along=.16+age*.70;
  const side=((index* .754877666)%1-.5)*.58;
  return {age,along,side,alpha:Math.sin(Math.PI*age),
    sway:Math.sin(phase*Math.PI*2+index*1.7)*.045,
    angle:side*.35+Math.sin(phase*Math.PI*2+index)*.10};
}
function drawConeVolume(ctx,length,type,color,phase,opacity,lingering) {
  const id=CONE_VOLUME[type]||'coneVolumeMagic';
  const image=effectArt(id,id==='coneVolumeMagic'?color:null);if(!image)return;
  for(let i=0;i<12;i++){
    const v=coneVolumeState(i,phase),w=length*(.34+v.along*.26),h=length*(.14+v.along*.24);
    ctx.save();ctx.translate(length*v.along,length*v.along*(v.side+v.sway));ctx.rotate(v.angle);
    if(i%2)ctx.scale(1,-1);
    ctx.globalCompositeOperation=type==='bludgeoning'?'source-over':'lighter';
    ctx.globalAlpha=clamp01(opacity*v.alpha*(lingering?.30:.48));
    ctx.drawImage(image,-w/2,-h/2,w,h);ctx.restore();
  }
}
function drawConeField(ctx,area,gx,gy,g,color,type,kind,phase,opacity,lingering=false) {
  const growth=lingering?1:smooth(phase/.48),length=Math.min(3600,area.size*g)*growth;
  if(length<=.01||opacity<=0)return;
  ctx.save();ctx.translate(gx(area.x),gy(area.y));ctx.rotate(area.angle||0);
  // Не выпускать даже частицы за текущий фронт или границы конуса.
  ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(length,-length*.5);ctx.lineTo(length,length*.5);ctx.closePath();ctx.clip();
  ctx.globalCompositeOperation='lighter';
  // Художественная основа каждой стихии удерживает форму и направление;
  // струи, отдельные частицы и блики поверх неё движутся самостоятельно.
  const body=effectArt(CONE_ART[type]||'coneArcane');
  if(body){
    const breath=.86+.14*Math.sin(phase*Math.PI*2);
    const iw=body.naturalWidth||body.width,ih=body.naturalHeight||body.height;
    if(iw&&ih)for(let i=0;i<8;i++){
      const wave=Math.sin(phase*Math.PI*2+i*1.7);
      ctx.save();ctx.globalAlpha=clamp01(opacity*(lingering?.49:.60)*breath*(.78+.22*wave));
      ctx.drawImage(body,iw*i/8,0,iw/8,ih,length*i/8,-length*.72+wave*length*.012,length/8+.5,length*1.44);ctx.restore();
    }
  }
  if(type==='poison'||type==='necrotic'||type==='bludgeoning')
    drawConeVolume(ctx,length,type,color,phase,opacity*.24,lingering);
  drawConeStreams(ctx,length,type,color,phase,opacity,lingering);
  drawConeDetails(ctx,length,type,color,phase,opacity,lingering);
  const particle=CONE_PARTICLE[type]||'arcaneFragment';
  for(let i=0;i<18;i++){
    const age=(phase+i*.61803399)%1,p=.12+.82*age,side=Math.sin(i*9.2+phase*Math.PI*2)*p*.39;
    const fade=Math.sin(Math.PI*age)*opacity*(.45+.55*Math.abs(Math.sin(phase*Math.PI*2+i)));
    ctx.save();if(type==='bludgeoning')ctx.globalCompositeOperation='source-over';
    drawArt(ctx,particle,null,length*p,length*side,length*(kind==='fire'?.04:.025),i+Math.sin(phase*Math.PI*2)*.8,fade*(lingering?.35:.55));ctx.restore();
  }
  ctx.restore();
}
// Каждая стихия имеет непрерывное тело вдоль всей линии, а не набор
// отдельных летящих вспышек. Цветные версии магического луча кешируются.
export const LINE_ART={fire:'lineFire',cold:'lineFrost',lightning:'lineLightning',thunder:'lineArcane',acid:'lineToxic',poison:'lineToxic',necrotic:'lineArcane',radiant:'lineArcane',force:'lineArcane',psychic:'lineArcane',bludgeoning:'linePhysical',piercing:'linePhysical',slashing:'linePhysical',healing:'lineArcane',magic:'lineArcane'};
// Непрерывный жиловой разряд меняет форму по времени, но всегда соединяет
// начало и текущий фронт. Сегменты ограничены независимо от размера карты.
export function lineLightningPoints(length,width,phase,g) {
  const n=Math.max(8,Math.min(64,Math.ceil(length/Math.max(8,g*.30))));
  return Array.from({length:n+1},(_,i)=>{
    const x=length*i/n,envelope=Math.sin(Math.PI*i/n),t=phase*Math.PI*2;
    const offset=(Math.sin(i*2.31+t*3)*.55+Math.sin(i*4.91-t*5)*.45)*Math.min(width*.30,g*.28)*envelope;
    return {x,y:offset};
  });
}
function drawLineLightning(ctx,length,width,g,phase,opacity) {
  const points=lineLightningPoints(length,width,phase,g);
  const path=()=>{ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);for(const p of points.slice(1))ctx.lineTo(p.x,p.y);};
  ctx.save();ctx.globalCompositeOperation='lighter';ctx.lineJoin='round';ctx.lineCap='round';
  for(const [stroke,thickness,alpha] of [['#528cff',.13,.22],['#a9d8ff',.055,.6],['#ffffff',.017,.85]]){
    ctx.strokeStyle=stroke;ctx.lineWidth=Math.max(.5,Math.min(width*thickness,g*thickness));ctx.globalAlpha=clamp01(opacity*alpha);path();ctx.stroke();
  }
  ctx.strokeStyle='#a9d8ff';ctx.lineWidth=Math.max(.5,Math.min(width*.018,g*.025));ctx.globalAlpha=clamp01(opacity*.42);
  for(let i=2;i<points.length-2;i+=4){
    const p=points[i],next=points[Math.min(i+2,points.length-1)],sign=i%8===2?1:-1;
    ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo((p.x+next.x)/2,p.y+sign*width*.13);ctx.lineTo(next.x,p.y+sign*width*.29);ctx.stroke();
  }
  ctx.restore();
}
// Направленный эффект действительно занимает прямоугольную полосу: фронт
// растёт от начала, а текстура, жилы и частицы движутся вдоль оси линии.
function drawLineField(ctx,area,gx,gy,g,color,type,phase,opacity,lingering=false) {
  const length=Math.min(3600,Math.max(0,area.size*g))*(lingering?1:smooth(phase/.48));
  const width=Math.min(3600,Math.max(0,area.width*g));if(length<=.01||width<=.01||opacity<=0)return;
  ctx.save();ctx.translate(gx(area.x),gy(area.y));ctx.rotate(area.angle||0);
  ctx.beginPath();ctx.rect(0,-width/2,length,width);ctx.clip();ctx.globalCompositeOperation='lighter';
  const grad=ctx.createLinearGradient(0,-width/2,0,width/2);
  grad.addColorStop(0,color+'00');grad.addColorStop(.25,color+'55');grad.addColorStop(.5,color+'aa');grad.addColorStop(.75,color+'55');grad.addColorStop(1,color+'00');
  ctx.globalAlpha=clamp01(opacity*(lingering?.18:.32));ctx.fillStyle=grad;ctx.fillRect(0,-width/2,length,width);
  const id=LINE_ART[type]||'lineArcane',image=effectArt(id,id==='lineArcane'?color:null);
  if(image){
    // Умеренно перекрывающиеся отрезки с разными скоростями, вместо
    // растягивания одной картинки на длину всей области. Полоса остаётся
    // непрерывной за счёт подложки и перекрытия; число отрезков ограничено.
    const iw=image.naturalWidth||image.width,ih=image.naturalHeight||image.height;
    if(iw&&ih){
      const tile=Math.max(width*2.8,length/14),step=tile*.7,n=Math.min(24,Math.ceil(length/step)+2);
      const h=tile*ih/iw;
      for(let layer=0;layer<2;layer++)for(let i=-1;i<n;i++){
        const offset=(phase*(layer?2:1)%1)*step,x=i*step+offset;
        const wobble=Math.sin(phase*Math.PI*2+i*1.7+layer)*width*.04;
        ctx.save();ctx.translate(x,wobble);if(layer)ctx.scale(1,-1);
        const flicker=.78+.22*Math.sin(phase*Math.PI*2+i*1.6+layer);
        ctx.globalAlpha=clamp01(opacity*(lingering?(layer?.10:.36):(layer?.16:.58))*flicker);
        ctx.drawImage(image,0,-h/2,tile,h);ctx.restore();
      }
    }
  }
  if(type==='lightning')drawLineLightning(ctx,length,width,g,phase,opacity*(lingering?.72:1));
  const particle=CONE_PARTICLE[type]||'arcaneFragment';
  for(let i=0;i<12;i++){
    const age=(phase+i*.61803399)%1,side=((i*.75487767)%1-.5)*.74;
    const size=Math.min(width*.12,g*.12),fade=Math.sin(Math.PI*age)*opacity;
    drawArt(ctx,particle,null,length*age,width*side,size,Math.sin(phase*Math.PI*2+i)*.5,fade*(lingering?.3:.5));
  }
  ctx.restore();
}
// Круглые области состоят из распределённых по площади клубов и отдельных
// частиц стихии; это не одна круглая вспышка, перекрашенная для всех типов.
export function roundFieldParticleState(index,phase) {
  const angle=index*2.39996+Math.sin(phase*Math.PI*2+index)*.22;
  const radius=Math.sqrt((index+.5)/16)*(.78+.06*Math.sin(phase*Math.PI*2+index*1.3));
  return {x:Math.cos(angle)*radius,y:Math.sin(angle)*radius,
    rotation:index*1.7+Math.sin(phase*Math.PI*2+index*.7)*.4,
    flicker:.72+.28*Math.sin(phase*Math.PI*2+index*2.1)};
}
function drawRoundField(ctx,x,y,r,type,kind,color,phase,opacity,lingering=false) {
  const cloudId=CONE_VOLUME[type]||'coneVolumeMagic',particle=CONE_PARTICLE[type]||'arcaneFragment';
  const cloud=effectArt(cloudId,cloudId==='coneVolumeMagic'?color:null);
  ctx.save();ctx.globalCompositeOperation='lighter';
  if(cloud)for(let i=0;i<12;i++){
    const v=roundFieldParticleState(i,phase),s=r*(.28+.04*(i%3));
    ctx.save();ctx.translate(x+r*v.x,y+r*v.y);ctx.rotate(v.rotation);
    ctx.globalAlpha=clamp01(opacity*v.flicker*(lingering?.38:.55));
    ctx.drawImage(cloud,-s,-s,s*2,s*2);ctx.restore();
  }
  for(let i=0;i<16;i++){
    const v=roundFieldParticleState(i,phase),s=r*(.045+.018*(i%3));
    drawArt(ctx,particle,null,x+r*v.x,y+r*v.y,s,v.rotation,opacity*v.flicker*(lingering?.50:.75));
  }
  ctx.restore();
}
export function drawActionEffect(ctx, effect, progress, gx, gy, g) {
  const elapsed=clamp01(progress)*actionEffectDuration(effect),t=elapsed/ACTION_DURATION;if(effect.attack){drawWeaponAttack(ctx,effect,clamp01(progress),gx,gy,g);return;}
  if(effect.missiles){drawArcaneMissiles(ctx,effect,elapsed,gx,gy,g);return;}
  const color=EFFECT_TYPES.find(t=>t.id===effect.type)?.color || '#b8a3ff',kind=AURA_FOR_EFFECT[effect.type]||'magic';
  const sx=gx(effect.source.x),sy=gy(effect.source.y);
  ctx.save();ctx.globalCompositeOperation='lighter';
  const castAlpha=Math.sin(Math.PI*clamp01(t/.3));
  if(t<.3){const sigilColor=effect.type==='magic'||effect.type==='radiant'?'#ffd78a':color;drawMagicSigil(ctx,sx,sy,g*.85,t/.3,sigilColor,1);glow(ctx,sx,sy,g*.65,sigilColor,castAlpha*.10);}
  effect.targets.forEach((target,i)=>{
    const ex=gx(target.x),ey=gy(target.y),arrival=projectileArrival(effect.source,target);
    if(effect.projectile!==false && elapsed>=PROJECTILE_START && elapsed<arrival){
      const q=projectileProgress(effect.source,target,elapsed);
      if(ELEMENTAL_PROJECTILE_ART[effect.type])elementalProjectile(ctx,sx,sy,ex,ey,q,g,color,effect.type);
      else lightTrail(ctx,sx,sy,ex,ey,q,g,color,effect.type);
    }
    const impactStart=effect.projectile!==false?arrival:ACTION_DURATION*.32;
    const impactPhase=(elapsed-impactStart)/PROJECTILE_IMPACT_DURATION;
    if(!effect.area && !(effect.type==='fire'&&effect.areas?.[i]) && impactPhase>0 && impactPhase<1)impactArt(ctx,ex,ey,g,color,kind,effect.type,impactPhase,i<12);
  });
  const areas=[...(effect.area?[{area:effect.area,target:effect.targets[0]}]:[]),...(effect.areas||[]).map((area,i)=>({area,target:effect.targets[i]}))];
  for(const {area,target} of areas){
    const directional=area.shape==='line'||area.shape==='cone';
    const start=effect.projectile!==false&&target?projectileArrival(effect.source,target):ACTION_DURATION*(directional?.08:.30);
    const duration=ACTION_DURATION*(directional?.92:.70),phase=clamp01((elapsed-start)/duration),alpha=Math.sin(Math.PI*phase);if(!phase||!alpha)continue;
    ctx.save();traceActionArea(ctx,area,gx,gy,g);ctx.clip();
    const r=Math.min(1800,Math.max(g*.6,area.size*g*(directional?.55:area.shape==='cube'?.7:1)));
    if(effect.type==='fire'&&area.shape!=='cone'&&area.shape!=='line'){
      drawFireExplosion(ctx,gx(area.x),gy(area.y),area.shape==='cube'?r*1.02:r,phase);
    } else if(effect.type==='radiant'&&area.shape!=='cone'&&area.shape!=='line'){
      drawHolyGround(ctx,area,phase*4200,gx,gy,g,alpha);
    } else if(area.shape==='cone'){
      drawConeField(ctx,area,gx,gy,g,color,effect.type,kind,phase,alpha);
    } else if(area.shape==='cube'){
      drawCubeField(ctx,gx(area.x),gy(area.y),Math.min(3600,area.size*g),color,kind,phase,alpha);
    } else if(area.shape==='line'){
      drawLineField(ctx,area,gx,gy,g,color,effect.type,phase,alpha);
    } else {
      const x=gx(area.x),y=gy(area.y);
      if(kind==='fire'||kind==='darkness'||kind==='poison')smokeLayer(ctx,x,y,r*.9,phase,alpha*.32);
      drawTokenAura(ctx,x,y,r*.75,kind,color,phase*2300,null,{opacity:alpha*.22});
      drawRoundField(ctx,x,y,r,effect.type,kind,color,phase,alpha);
      orbitDetailLayer(ctx,x,y,r*.65,kind,color,phase,alpha*.6);
      if(kind==='radiance'||kind==='nature'||kind==='magic')glitterLayer(ctx,x,y,r*.8,phase,color);
    }
    ctx.restore();
    if(effect.boundary!==false){ctx.save();traceActionArea(ctx,area,gx,gy,g);ctx.strokeStyle=color;ctx.lineWidth=Math.max(.6,g*.012);ctx.globalAlpha=alpha*.13;ctx.stroke();ctx.restore();}
  }
  ctx.restore();
}

// Горящая поверхность: угли остаются на месте, языки пламени и искры
// мерцают независимо. Сетка ограничена по размеру для очень больших областей.
export function groundFireState(index,phase) {
  const a=phase*Math.PI*2;
  return {flicker:.72+.16*Math.sin(a+index*2.17)+.12*Math.sin(2*a+index*.81),
    sway:.035*Math.sin(a+index*1.31),rise:.025*Math.sin(2*a+index*.73)};
}
function drawBurningGround(ctx,area,time,gx,gy,g) {
  const directional=area.shape==='cone'||area.shape==='line';
  const length=Math.min(3600,Math.max(1,area.size*g));
  const width=directional?(area.shape==='cone'?length:Math.max(1,area.width*g)):area.shape==='cube'?length:length*2;
  const height=directional?length:width;
  const step=Math.max(g*3.5,Math.max(width,height)/8,1);
  const cols=Math.max(1,Math.ceil(width/step)),rows=Math.max(1,Math.ceil(height/step));
  const tileW=width/cols,tileH=height/rows,phase=((time%4200)+4200)%4200/4200;
  const embers=effectArt('groundEmbers'),flames=effectArt('groundFlames');
  ctx.save();ctx.translate(gx(area.x),gy(area.y));
  if(directional){ctx.rotate((area.angle||0)-Math.PI/2);ctx.translate(-width/2,0);}
  else ctx.translate(-width/2,-height/2);
  for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
    const i=row*cols+col,state=groundFireState(i,phase),x=(col+.5+.12*Math.sin(i*4.1))*tileW,y=(row+.5+.12*Math.cos(i*3.7))*tileH;
    const w=tileW*1.6,h=tileH*1.6;
    if(embers){ctx.save();ctx.globalAlpha=.82;ctx.drawImage(embers,x-w/2,y-h/2,w,h);ctx.restore();}
    if(flames){ctx.save();ctx.globalCompositeOperation='lighter';ctx.globalAlpha=state.flicker*.82;
      ctx.translate(x+state.sway*tileW,y+state.rise*tileH);ctx.scale((i%2?-1:1)*(1+state.sway),1-state.rise);
      ctx.drawImage(flames,-w/2,-h/2,w,h);ctx.restore();}
    // Небольшие искры не вращают и не перемещают саму поверхность.
    const age=(phase+i*.17320508)%1,life=Math.sin(Math.PI*age);
    ctx.save();ctx.globalCompositeOperation='lighter';ctx.globalAlpha=life*.7;
    ctx.fillStyle=i%3?'#ff8c28':'#ffe6a2';
    ctx.fillRect(x+Math.sin(i*2.4)*tileW*.28,y+tileH*(.15-age*.45),Math.max(1,g*.025),Math.max(1,g*.035));ctx.restore();
  }
  ctx.restore();
}

// Святое сияние не использует облака дыма или перекрашенные клубы.
// Орнамент, лучи и отдельные частицы движутся с разными фазами.
function drawHolyGround(ctx,area,time,gx,gy,g,opacity=1) {
  const directional=area.shape==='line'||area.shape==='cone';
  const length=Math.min(3600,Math.max(1,area.size*g));
  const width=directional?(area.shape==='cone'?length:Math.max(1,area.width*g)):area.shape==='cube'?length:length*2;
  const height=directional?length:width,phase=((time%4200)+4200)%4200/4200,t=phase*Math.PI*2;
  const art=effectArt('holyGround'),spark=effectArt('sigilSpark');
  ctx.save();ctx.translate(gx(area.x),gy(area.y));
  if(directional){ctx.rotate((area.angle||0)-Math.PI/2);ctx.translate(0,height/2);}
  ctx.globalCompositeOperation='lighter';
  if(art){ctx.save();ctx.globalAlpha=opacity*(.40+.07*Math.sin(t));ctx.rotate(.12*Math.sin(t));ctx.drawImage(art,-width*.58,-height*.58,width*1.16,height*1.16);ctx.restore();}
  if(spark)for(let i=0;i<16;i++){
    const a=i*2.39996+t*(i%2?.18:-.14),r=Math.sqrt((i+.5)/16)*.44;
    const pulse=Math.pow(Math.max(0,Math.sin(t+i*1.8)),2),size=Math.min(width,height)*(.025+.025*pulse);
    ctx.save();ctx.translate(Math.cos(a)*width*r,Math.sin(a)*height*r);ctx.rotate(-t+i);
    ctx.globalAlpha=opacity*(.2+.6*pulse);ctx.drawImage(spark,-size,-size,size*2,size*2);ctx.restore();
  }
  ctx.restore();
}

// Самостоятельные тематические подложки и отдельные подвижные детали.
// Рисунок ограничен геометрией области, а компоненты движутся независимо.
export const LINGERING_GROUND_ART={cold:'lastingFrost',lightning:'lastingLightning',healing:'lastingNature',acid:'lastingAcid',poison:'lastingPoison',necrotic:'lastingNecrotic',thunder:'lastingThunder',force:'lastingForce',psychic:'lastingPsychic',magic:'lastingMagic',bludgeoning:'lastingBludgeoning',piercing:'lastingPiercing',slashing:'lastingSlashing'};
export function lingeringGroundParticleState(index,phase) {
  const t=phase*Math.PI*2,angle=index*2.39996;
  return {x:Math.cos(angle)*(.12+(index%5)*.075)+.025*Math.sin(t+index),
    y:Math.sin(angle)*(.12+(index%5)*.075)+.025*Math.cos(t+index*1.3),
    rotation:angle+.3*Math.sin(t+index*.9),
    alpha:.35+.45*(.5+.5*Math.sin(t*2+index*1.9))};
}
function drawElementalGround(ctx,area,type,time,gx,gy,g) {
  const side=Math.min(3600,Math.max(1,area.size*g))*(area.shape==='cube'?1:2);
  const phase=((time%4200)+4200)%4200/4200,t=phase*Math.PI*2;
  const image=effectArt(LINGERING_GROUND_ART[type]);
  const particle={cold:'iceShard',lightning:'layerCrystals',healing:'healingLeaf',acid:'acidDroplet',poison:'poisonVapor',necrotic:'necroticWisp',thunder:'thunderWave',force:'forceShard',psychic:'psychicWisp',magic:'arcaneFragment',bludgeoning:'stoneFragment',piercing:'metalFragment',slashing:'metalFragment'}[type];
  const physical=['bludgeoning','piercing','slashing'].includes(type);
  const detail=effectArt(particle),accent=effectArt(physical?particle:type==='cold'||type==='lightning'?'layerCrystals':'sigilSpark');
  ctx.save();ctx.translate(gx(area.x),gy(area.y));ctx.globalCompositeOperation='lighter';
  // Куб заполняется четырьмя меньшими участками, без круглой дырки по углам.
  const count=area.shape==='cube'?2:1;
  for(let row=0;row<count;row++)for(let col=0;col<count;col++){
    const i=row*count+col,x=(col+.5-count/2)*side/count,y=(row+.5-count/2)*side/count;
    const size=side/count*(count===1?1.12:1.8);
    if(image){ctx.save();if(physical)ctx.globalCompositeOperation='source-over';ctx.translate(x,y);if(i%2)ctx.scale(-1,1);
      ctx.globalAlpha=type==='lightning'?.72+.20*Math.sin(t*3+i*2):.53+.06*Math.sin(t+i);
      ctx.drawImage(image,-size/2,-size/2,size,size);ctx.restore();}
  }
  if(type==='lightning')for(let i=0;i<6;i++){
    const a=i*Math.PI/3,reach=side*(.28+.04*Math.sin(t+i));
    ctx.save();ctx.rotate(a);ctx.translate(side*.025,0);
    drawLineLightning(ctx,reach,Math.min(side*.16,g*.6),g,phase+i*.17,.36+.28*(.5+.5*Math.sin(t*3+i*2)));
    ctx.restore();
  }
  // Несколько независимых пульсирующих слоёв: звуковые волны,
  // кристаллы поля, нити мысли и магические искры.
  const special={thunder:'thunderWave',force:'forceShard',psychic:'psychicWisp',magic:'arcaneFragment'}[type];
  if(special)for(let i=0;i<6;i++){
    const v=lingeringGroundParticleState(i+19,phase),size=side*(.08+.025*Math.sin(t+i));
    drawArt(ctx,special,null,side*v.x,side*v.y,size,v.rotation,.28+.24*Math.sin(t+i*2));
  }
  // Малые разряды, кристаллы или листья имеют индивидуальную фазу.
  for(let i=0;i<18;i++){
    const v=lingeringGroundParticleState(i,phase),size=side*(type==='lightning'?.045:.035)*(1+(i%3)*.18);
    if(detail){ctx.save();if(type==='bludgeoning')ctx.globalCompositeOperation='source-over';ctx.translate(v.x*side,v.y*side);ctx.rotate(v.rotation);
      ctx.globalAlpha=v.alpha*(type==='lightning'?.55:.8);ctx.drawImage(detail,-size,-size,size*2,size*2);ctx.restore();}
    if(accent&&i%3===0){const glow=size*(.45+.3*Math.sin(t+i));ctx.save();ctx.translate(v.x*side,v.y*side);
      ctx.globalAlpha=v.alpha*.5;ctx.drawImage(accent,-glow,-glow,glow*2,glow*2);ctx.restore();}
  }
  ctx.restore();
}

// Радиус измеряется от центра исполнителя в клетках карты.
export function drawCastRange(ctx,source,range,gx,gy,g) {
  if(!source||!Number.isFinite(range)||range<=0)return;
  ctx.save();ctx.beginPath();ctx.arc(gx(source.x),gy(source.y),range*g,0,Math.PI*2);
  ctx.fillStyle='#80c7ff';ctx.globalAlpha=.06;ctx.fill();ctx.globalAlpha=.65;
  ctx.strokeStyle='#9ed9ff';ctx.lineWidth=Math.max(1,g*.025);ctx.setLineDash([Math.max(4,g*.16),Math.max(3,g*.10)]);ctx.stroke();ctx.restore();
}
// Контур показывается до запуска, отдельно от параметра границ анимации.
export function drawActionPreview(ctx,effect,gx,gy,g) {
  const color=EFFECT_TYPES.find(t=>t.id===effect.type)?.color||'#b8a3ff';
  ctx.save();ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=Math.max(1.5,g*.035);ctx.setLineDash([6,4]);
  for(const area of [effect.area,...(effect.areas||[])].filter(Boolean)){
    traceActionArea(ctx,area,gx,gy,g);ctx.globalAlpha=.12;ctx.fill();ctx.globalAlpha=.8;ctx.stroke();
  }
  if(!effect.area)for(const p of effect.targets){ctx.beginPath();ctx.arc(gx(p.x),gy(p.y),g*.55,0,Math.PI*2);ctx.globalAlpha=.8;ctx.stroke();}
  ctx.restore();
}
export function drawLingeringEffect(ctx,item,time,gx,gy,g) {
  if(!item?.area||!EFFECT_TYPES.some(t=>t.id===item.type))return;
  const area=item.area,color=EFFECT_TYPES.find(t=>t.id===item.type).color,kind=AURA_FOR_EFFECT[item.type]||'magic';
  const phase=(time%4200)/4200, pulse=.72+.12*Math.sin(time/700);
  const length=Math.min(3600,area.size*g);
  ctx.save();traceActionArea(ctx,area,gx,gy,g);ctx.clip();
  if(item.type==='fire'){drawBurningGround(ctx,area,time,gx,gy,g);ctx.restore();return;}
  if(item.type==='radiant'){drawHolyGround(ctx,area,time,gx,gy,g);ctx.restore();return;}
  if(LINGERING_GROUND_ART[item.type]&&area.shape!=='cone'&&area.shape!=='line'){drawElementalGround(ctx,area,item.type,time,gx,gy,g);ctx.restore();return;}
  if(area.shape==='cone'){drawConeField(ctx,area,gx,gy,g,color,item.type,kind,phase,pulse,true);ctx.restore();return;}
  if(area.shape==='line'){drawLineField(ctx,area,gx,gy,g,color,item.type,phase,pulse,true);ctx.restore();return;}
  if(area.shape==='cube'){drawCubeField(ctx,gx(area.x),gy(area.y),length,color,kind,phase,pulse,true);ctx.restore();return;}
  const x=gx(area.x),y=gy(area.y),r=Math.min(1800,Math.max(g*.6,length));
  if(kind==='fire'||kind==='darkness'||kind==='poison')smokeLayer(ctx,x,y,r*.8,.5+.5*Math.sin(phase*Math.PI*2),pulse*.25);
  ctx.save();ctx.globalCompositeOperation='lighter';
  drawTokenAura(ctx,x,y,r*.7,kind,color,time,null,{opacity:pulse*.20});
  drawRoundField(ctx,x,y,r,item.type,kind,color,phase,pulse,true);
  orbitDetailLayer(ctx,x,y,r*.6,kind,color,phase,pulse*.5);
  ctx.restore();
  ctx.restore();
}

// Бестиарий хранит сопротивления как текст; не угадываем условия применения.
const DAMAGE_WORDS = {
  fire:/\bfire\b|огн[яеёиюь]|огон|огнен/i, cold:/\bcold\b|холод/i,
  lightning:/\blightning\b|молни|электрич/i, thunder:/\bthunder\b|звук/i,
  acid:/\bacid\b|кислот/i, poison:/\bpoison\b|(?:^|[^а-яё])яд(?:а|ом|у|ов|ы)?(?=$|[^а-яё])/i,
  necrotic:/\bnecrotic\b|некрот/i, radiant:/\bradiant\b|излучени|лучист/i,
  force:/\bforce\b|силов/i, psychic:/\bpsychic\b|психическ/i,
  bludgeoning:/\bbludgeoning\b|дробящ/i, piercing:/\bpiercing\b|колющ/i,
  slashing:/\bslashing\b|рубящ/i,
};
export const DAMAGE_TYPES = EFFECT_TYPES.filter(x=>DAMAGE_WORDS[x.id]);
export function resistanceForType(type, ...sources) {
  const pattern=DAMAGE_WORDS[type];if(!pattern)return {status:'unknown',text:''};
  let conditional=[];
  for(const source of sources) {
    const value=Array.isArray(source)?source.join(', '):typeof source==='string'?source:'';
    for(const part of value.split(/[;\n]+/).map(x=>x.trim()).filter(Boolean)) {
      if(!pattern.test(part))continue;
      // Условия могут распространяться на весь список после точки с запятой.
      if(/\b(from|while|unless|except|nonmagical|magical|if|when)\b|немагичес|магическ|от атак|от оруж|если|когда|кроме|пока|только|серебр|адамант|форм[аеуы]|состояни/i.test(part)) conditional.push(part);
      else return {status:'yes',text:part};
    }
  }
  return conditional.length ? {status:'conditional',text:conditional.join('; ')} : {status:'no',text:''};
}
export function calculateActionDamage(full, result, resistance) {
  const raw=Math.max(0,Math.floor(Number(full)||0));
  const afterResult=result==='none'?0:result==='half'?Math.floor(raw/2):raw;
  return resistance?Math.floor(afterResult/2):afterResult;
}

export const TELEPORT_STYLES = [
  {id:'mist',label:'Туман',color:'#b6d7e8'}, {id:'flowers',label:'Цветы и лепестки',color:'#ff9fcf'},
  {id:'lightning',label:'Молния',color:'#a1d8ff'}, {id:'arcane',label:'Магический портал',color:'#bd8fff'},
  {id:'shadow',label:'Тень',color:'#9a91c7'}, {id:'starlight',label:'Звёздная пыль',color:'#ffe5a1'},
];
export function drawTeleportEffect(ctx, animation, progress, gx, gy, g) {
  const style=TELEPORT_STYLES.find(x=>x.id===animation.style)||TELEPORT_STYLES[0];
  const t=clamp01(progress),destination=t>=.5,phase=destination?(t-.5)*2:t*2;
  const point=destination?animation.destination:animation.source,x=gx(point.x),y=gy(point.y);
  const r=g*Math.max(.65,animation.cells*.8),pulse=Math.sin(Math.PI*phase),kind=TELEPORT_AURA[style.id]||'magic';
  ctx.save();ctx.globalCompositeOperation='lighter';
  glow(ctx,x,y,r*1.8,style.color,pulse*(style.id==='arcane'?.12:.42));
  drawTokenAura(ctx,x,y,r*.92,kind,style.color,(destination?1-phase:phase)*1800,null,{opacity:pulse*(style.id==='arcane'?.20:.75)});
  orbitDetailLayer(ctx,x,y,r,kind,style.color,phase,pulse,destination);
  if(style.id==='arcane')drawMagicSigil(ctx,x,y,r*1.35,phase,'#ffd78a',1,destination);
  else drawArt(ctx,'portal',style.color,x,y,r*1.35,(destination?-1:1)*phase*.9,pulse*(style.id==='flowers'?.25:.15));
  const detail=style.id==='mist'?'teleportMistDetail':style.id==='shadow'?'teleportShadowDetail':style.id==='starlight'?'teleportStarlightDetail':null;
  if(detail)for(let i=0;i<8;i++){const v=orbitDetailState(i,phase,destination),dist=r*(.25+v.age*.85),size=r*(.22+.035*(i%3));drawArt(ctx,detail,null,x+Math.cos(v.angle)*dist,y+Math.sin(v.angle)*dist,size,v.rotation,pulse*v.life*.6);}
  if(style.id==='flowers'){
    drawArt(ctx,'flowers',null,x,y,r*1.8,phase*(destination?-1:1)*.55,pulse*.35);
    petalLayer(ctx,x,y,r*1.25,phase,destination);glitterLayer(ctx,x,y,r*1.8,phase,style.color);
  }
  else {
    if(style.id==='mist'||style.id==='shadow')smokeLayer(ctx,x,y,r*1.5,phase,pulse*.75);
    if(style.id!=='arcane')drawArt(ctx,'burst',style.color,x,y,r*(.65+phase*.5),phase*.9,pulse*(style.id==='shadow'?.24:.43));
    if(style.id==='starlight'||style.id==='arcane')glitterLayer(ctx,x,y,r*1.7,phase,style.color);
  }
  sparks(ctx,x,y,r*1.65,style.color,destination?1-phase:phase,style.id==='starlight'?42:24);
  if(style.id==='lightning'){
    for(let i=0;i<4;i++){
      const angle=i*Math.PI/2+phase*.5;
      ctx.save();ctx.translate(x,y);ctx.rotate(angle);drawLineLightning(ctx,r*1.5,r*.35,g*.5,phase,pulse*.75);ctx.restore();
    }
  }
  ctx.restore();
}

// Only a small, transient, validated visual event crosses the player boundary.
export function sanitizeMapEffect(value) {
  if(!value||typeof value!=='object'||typeof value.mapId!=='string'||!value.mapId||value.mapId.length>128)return null;
  const point=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.abs(p.x)<=10000&&Math.abs(p.y)<=10000?{x:p.x,y:p.y}:null;
  const area=a=>{
    if(!a||!AREA_SHAPES.some(s=>s.id===a.shape)||!point(a)||!Number.isFinite(a.size)||a.size<=0||a.size>2000||!Number.isFinite(a.width)||a.width<0||a.width>1000||!Number.isFinite(a.angle))return null;
    return {shape:a.shape,x:a.x,y:a.y,size:a.size,width:a.width,angle:a.angle};
  };
  if(value.kind==='preview-clear'||value.kind==='range-clear')return {mapId:value.mapId,kind:value.kind};
  if(value.kind==='range'){const source=point(value.effect?.source),range=value.effect?.range,tokenId=value.effect?.tokenId;if(!source||!Number.isFinite(range)||range<=0||range>2000||typeof tokenId!=='string'||!tokenId||tokenId.length>128)return null;return {mapId:value.mapId,kind:'range',effect:{source,range,tokenId}};}
  const e=value.effect;if(!e||typeof e!=='object')return null;
  const source=point(e.source);if(!source)return null;
  if(value.kind==='teleport'){
    const destination=point(e.destination);
    if(!destination||!TELEPORT_STYLES.some(s=>s.id===e.style)||typeof e.tokenId!=='string'||!e.tokenId||e.tokenId.length>128||!Number.isFinite(e.cells)||e.cells<=0||e.cells>100)return null;
    return {mapId:value.mapId,kind:'teleport',effect:{source,destination,style:e.style,tokenId:e.tokenId,cells:e.cells}};
  }
  if(!['action','preview'].includes(value.kind)||!EFFECT_TYPES.some(t=>t.id===e.type)||!Array.isArray(e.targets)||e.targets.length<1||e.targets.length>100)return null;
  const targets=e.targets.map(point);if(targets.some(p=>!p))return null;
  if(e.projectile!==undefined&&typeof e.projectile!=='boolean'||e.boundary!==undefined&&typeof e.boundary!=='boolean')return null;
  if(e.missiles!==undefined && (e.missiles!==true || e.type!=='force' || targets.length<3 || targets.length>20 || e.area || e.areas?.length || e.attack || e.projectile===false))return null;
  const effect={source,targets,type:e.type};
  if(e.missiles)effect.missiles=true;
  if(e.projectile!==undefined)effect.projectile=e.projectile;
  if(e.boundary!==undefined)effect.boundary=e.boundary;
  if(e.attack!==undefined){
    const a=e.attack;
    if(!a||!['melee','ranged'].includes(a.range)||!Object.hasOwn(ATTACK_WEAPONS,a.weapon)||(a.range==='ranged')!==(a.weapon==='arrow')||!(a.aura===''||DAMAGE_TYPES.some(t=>t.id===a.aura)))return null;
    effect.attack={range:a.range,weapon:a.weapon,aura:a.aura};
  }
  if(e.area){effect.area=area(e.area);if(!effect.area)return null;}
  if(e.areas){if(!Array.isArray(e.areas)||e.areas.length>100)return null;effect.areas=e.areas.map(area);if(effect.areas.some(a=>!a))return null;}
  return {mapId:value.mapId,kind:value.kind,effect};
}
