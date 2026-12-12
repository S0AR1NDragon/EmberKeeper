// ============================================================
// EmberKeeper · тесты чистой логики
//   node tests/core.test.mjs
// Без браузера: только функции, которые не трогают DOM
// (кроме тех, что законно живут в Node через заглушки).
// ============================================================

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const moduleUrl = (file) => pathToFileURL(path.join(ROOT, file)).href;

let passed = 0, failed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + String(e.message).split('\n')[0]); }
};

const { isZarkanName } = await import(moduleUrl('js/core/ui.js'));
await test('НПС: Заркан и похожие имена распознаются без совпадений внутри слов',()=>{
 for(const name of ['Заркан',' ZARKAN ', 'Заркан Великий','Zarkan the Great','Зарканн','Zarkаn','Заркон']) assert.equal(isZarkanName(name),true,name);
 for(const name of ['Аркан','Маркан','Зарканович','Бальтазар','Новый НПС','']) assert.equal(isZarkanName(name),false,name);
});

const cutout = await import(moduleUrl('js/core/scene-cutout.js'));
await test('сцены: палочка удаляет только связанный цвет, сохраняет прозрачность и границы',()=>{
 const pixels=new Uint8ClampedArray([255,255,255,255, 250,250,250,255, 0,0,0,255, 255,255,255,255, 0,0,0,255, 255,255,255,255]);
 assert.equal(cutout.removeConnectedColor(pixels,3,2,0,0,10),3);assert.deepEqual([pixels[3],pixels[7],pixels[11],pixels[15],pixels[19],pixels[23]],[0,0,255,0,255,255]);
 assert.equal(cutout.removeConnectedColor(pixels,3,2,-1,0,20),0);assert.equal(cutout.removeConnectedColor(pixels,3,2,0,0,20),0);
 assert.ok(fs.readFileSync(path.join(ROOT,'sw.js'),'utf8').includes('./js/features/scene-cutout.js'));
});

const drawingCore=await import(moduleUrl('js/core/drawings.js'));
await test('рисунки: ластик удаляет целый штрих при касании и пересечении',()=>{
 const a={width:2,points:[{x:0,y:0},{x:10,y:0}]},b={width:2,points:[{x:0,y:5},{x:10,y:5}]},dot={width:2,points:[{x:20,y:20}]},lines=[a,b,dot];
 assert.equal(drawingCore.eraseStrokeAt(lines,{x:5,y:-4},{x:5,y:1},0),true);assert.deepEqual(lines,[b,dot]);
 assert.equal(drawingCore.eraseStrokeAt(lines,{x:4,y:2},{x:9,y:2},0),false);assert.equal(lines.length,2);
 assert.equal(drawingCore.eraseStrokeAt(lines,{x:20,y:20},undefined,0),true);assert.deepEqual(lines,[b]);
 assert.equal(drawingCore.pointSegmentDistance({x:3,y:4},{x:0,y:0},{x:10,y:0}),4);
 const s={points:[]};assert.ok(drawingCore.appendStrokePoint(s,{x:1,y:1}));assert.equal(drawingCore.appendStrokePoint(s,{x:1.01,y:1},.1),false);
 for(let i=0;i<2100;i++)drawingCore.appendStrokePoint(s,{x:i,y:i});assert.equal(s.points.length,2048);
});

const lootCore = await import(moduleUrl('js/core/object-loot.js'));
await test('добыча объекта: точный бюджет, ограничения и формат', () => {
  for (const budget of [1, 2, 10, 100, 5000, 1000000]) for(let i=0;i<100;i++) {
    const result=lootCore.generateObjectLoot(budget);
    assert.equal(result.items.reduce((sum,item)=>sum+item.value,0)+result.gold,budget);
    assert.ok(result.items.every(item=>item.name && item.value>0));
    assert.match(lootCore.formatObjectLoot(result),new RegExp(`оценка: ${budget} ЗМ`));
  }
  for(const invalid of [0,-1,1.5,NaN,1000001]) assert.throws(()=>lootCore.generateObjectLoot(invalid));
  assert.ok(fs.readFileSync(path.join(ROOT,'sw.js'),'utf8').includes('./js/core/object-loot.js'));
});

const groups = await import(moduleUrl('js/core/token-groups.js'));
await test('группы: границы движения и независимые хиты частей',()=>{
 const a={id:'a',x:0,y:1,cells:1,hp:5},b={id:'b',x:3,y:1,cells:2,hp:10},other={id:'c',type:'player'},g={id:'g',kind:'composite',tokenIds:['a','b'],hp:20,maxHp:20};
 const m={cols:6,rows:5,tokens:[a,b,other],tokenGroups:[g]};
 assert.deepEqual(groups.groupTranslation(m,[a,b],5,0),{dx:1,dy:0});assert.deepEqual(groups.groupTranslation(m,[a,b],-3,0),{dx:0,dy:0});
 a.hp=0;groups.applyCompositeDelta(m,a,5,-8);assert.equal(g.hp,12);assert.equal(b.hp,10);assert.deepEqual(groups.playerGroup(m),[other]);
 assert.equal(groups.compositeForToken(m,'c'),null);assert.ok(fs.readFileSync(path.join(ROOT,'sw.js'),'utf8').includes('./js/core/token-groups.js'));
});

const composites=await import(moduleUrl('js/core/composite-npc.js'));
await test('составной НПС: пять голов, тело, режимы урона и смерти',()=>{
 const spec=composites.defaultComposite();spec.parts=[{id:'body',name:'Тело',x:0,y:0,cells:1,hp:50},...Array.from({length:5},(_,i)=>({id:'h'+i,name:'Голова '+i,x:i-2,y:1,cells:1,hp:50}))];
 const map={cols:20,rows:20,tokens:[],tokenGroups:[]},npc={id:'hydra',name:'Гидра'},make=x=>({...x,id:'t'+Math.random()}),uid=x=>x+Math.random();
 assert.equal(composites.validateComposite(spec),'');const {tokens,group}=composites.instantiateComposite(spec,npc,map,{x:5,y:5},make,uid);map.tokens=tokens;map.tokenGroups=[group];const body=tokens[0],head=tokens[1];assert.equal(body.hp,300);assert.equal(head.hp,50);
 let old=head.hp;head.hp=0;groups.applyCompositeDelta(map,head,old,-60);assert.equal(body.hp,240);assert.ok(head.dead);assert.ok(!body.dead);assert.equal(tokens[2].hp,50);
 old=body.hp;body.hp=0;groups.applyCompositeDelta(map,body,old,-240);assert.ok(tokens.every(t=>t.dead));
 old=body.hp;body.hp=40;groups.applyCompositeDelta(map,body,old,40);assert.equal(tokens[2].dead,false);assert.equal(head.dead,true);
 const detached=composites.defaultComposite();detached.mainDeath='detach';const d=composites.instantiateComposite(detached,npc,map,{x:4,y:4},make,uid);const dm={tokens:d.tokens,tokenGroups:[d.group]};d.tokens[0].hp=0;groups.applyCompositeDelta(dm,d.tokens[0],100,-100);assert.equal(d.group.kind,'group');assert.ok(!d.tokens[1].dead);
 const combat={meta:{activeCombatantId:'hydra-turn'},initiative:[{id:'hydra-turn',groupId:d.group.id,groupMapId:'room',init:15}],saveInitiative(){},saveMeta(){}};dm.id='room';groups.syncCompositeInitiative(combat,dm,d.group,()=> 'head-turn');assert.equal(dm.tokenGroups.length,0);assert.equal(combat.initiative.length,1);assert.equal(combat.initiative[0].tokenId,d.tokens[1].id);assert.equal(combat.meta.activeCombatantId,'head-turn');
 const separate=composites.defaultComposite();separate.hpMode='separate';const x=composites.instantiateComposite(separate,npc,map,{x:4,y:4},make,uid),xm={tokens:x.tokens,tokenGroups:[x.group]};x.tokens[1].hp=40;groups.applyCompositeDelta(xm,x.tokens[1],50,-10);assert.equal(x.tokens[0].hp,100);
 const shared=composites.defaultComposite();shared.hpMode='shared';const v=composites.instantiateComposite(shared,npc,map,{x:4,y:4},make,uid),vm={tokens:v.tokens,tokenGroups:[v.group]};v.tokens[1].hp=90;groups.applyCompositeDelta(vm,v.tokens[1],100,-10);assert.equal(v.tokens[0].hp,90);assert.equal(v.tokens[1].hp,90);
 assert.throws(()=>composites.instantiateComposite(spec,npc,map,{x:0,y:0},make,uid));
});

const musicLinks=await import(moduleUrl('js/core/music-links.js'));
await test('музыка НПС: распознавание только безопасных ссылок YouTube',()=>{
 const id='dQw4w9WgXcQ';
 for(const u of [`https://www.youtube.com/watch?v=${id}&t=30`,`https://youtu.be/${id}?si=x`,`https://music.youtube.com/watch?v=${id}`,`https://www.youtube.com/shorts/${id}`,`https://www.youtube.com/live/${id}`,`https://www.youtube-nocookie.com/embed/${id}`])assert.equal(musicLinks.youtubeEmbedUrl(u),`https://www.youtube-nocookie.com/embed/${id}`);
 for(const u of [`https://youtube.com.evil.test/watch?v=${id}`,`https://youtube.com@evil.test/watch?v=${id}`,`http://youtube.com/watch?v=${id}`,`https://youtube.com/playlist?list=123`,`https://youtu.be/${id}/extra`,'https://youtube.com/watch?v=<script>','javascript:alert(1)'])assert.equal(musicLinks.youtubeEmbedUrl(u),null);
 assert.ok(musicLinks.isYoutubeLink('https://youtube.com/playlist?list=123'));assert.equal(musicLinks.isYoutubeLink('https://evil.test/'),false);
 assert.ok(fs.readFileSync(path.join(ROOT,'sw.js'),'utf8').includes('./js/core/music-links.js'));
});

const actionCore = await import(moduleUrl('js/core/map-actions.js'));
await test('волшебные стрелы: разные дуги, скорость, проверка LAN и длительность',()=>{
  const source={x:0,y:0},target={x:8,y:0},effect={source,targets:[target,target,target],type:'force',projectile:true,missiles:true};
  assert.notDeepEqual(actionCore.missilePosition(source,target,0,.5),actionCore.missilePosition(source,target,1,.5));
  assert.deepEqual(actionCore.missilePosition(source,target,0,0),source);
  assert.ok(Math.abs(actionCore.missilePosition(source,target,1,1).y)<1e-10);
  assert.notEqual(actionCore.missileArrival(source,target,0),actionCore.missileArrival(source,target,1));
  assert.ok(actionCore.actionEffectDuration(effect)>=actionCore.missileArrival(source,target,2)+650);
  const p={mapId:'m',kind:'action',effect};assert.equal(actionCore.sanitizeMapEffect(p).effect.missiles,true);
  assert.equal(actionCore.sanitizeMapEffect({...p,effect:{...effect,targets:[target]}}),null);
  assert.equal(actionCore.sanitizeMapEffect({...p,effect:{...effect,type:'fire'}}),null);
  const ctx=new Proxy({}, {get:(_,k)=>k==='createRadialGradient'?()=>({addColorStop(){}}):()=>{},set:()=>true});
  for(const t of [.1,.2,.4,.7])actionCore.drawActionEffect(ctx,effect,t,x=>x*50,y=>y*50,50);
});
await test('действия: все виды урона доступны для каждой формы', () => {
  assert.equal(actionCore.AREA_SHAPES.length,6);
  assert.equal(actionCore.EFFECT_TYPES.length,15);
  assert.equal(actionCore.TELEPORT_STYLES.length,6);
  const ctx=new Proxy({}, {get:(o,k)=>k==='createRadialGradient'?()=>({addColorStop(){}}):()=>{},set:()=>true});
  for(const style of actionCore.TELEPORT_STYLES)for(const t of [.25,.75])actionCore.drawTeleportEffect(ctx,{style:style.id,source:{x:0,y:0},destination:{x:2,y:2},cells:1},t,x=>x*64,y=>y*64,64);
  assert.ok(actionCore.pointInActionArea({shape:'emanation',x:2,y:2,size:3},{x:4,y:2}));
  for (const type of ['fire','cold','lightning','thunder','acid','poison','necrotic','radiant','force','psychic','bludgeoning','piercing','slashing']) assert.ok(actionCore.EFFECT_TYPES.some(t=>t.id===type));
});
await test('снаряды: единая скорость, отдельное попадание и длительность',()=>{
  const source={x:0,y:0},near={x:3,y:0},far={x:15,y:0},effect={source,targets:[near,far],type:'fire',projectile:true};
  assert.equal(actionCore.projectileArrival(source,near),actionCore.PROJECTILE_START+250);
  assert.equal(actionCore.projectileArrival(source,far),actionCore.PROJECTILE_START+1250);
  const time=actionCore.PROJECTILE_START+125;
  assert.equal(actionCore.projectileProgress(source,near,time)*3,actionCore.projectileProgress(source,far,time)*15);
  assert.ok(actionCore.actionEffectDuration(effect)>=actionCore.projectileArrival(source,far)+actionCore.PROJECTILE_IMPACT_DURATION);
  assert.equal(actionCore.projectileProgress(source,source,actionCore.PROJECTILE_START),1);
  const ranged={...effect,attack:{range:'ranged',weapon:'arrow',aura:''}};
  assert.equal(actionCore.actionEffectDuration(ranged),actionCore.actionEffectDuration(effect));
  assert.equal(actionCore.actionEffectDuration({...effect,projectile:false}),actionCore.ACTION_DURATION);
  const calls=[];const ctx=new Proxy({}, {get:(o,k)=>k==='createLinearGradient'?()=>({addColorStop(){}}):k==='createRadialGradient'?(...args)=>{calls.push(['gradient',...args]);return {addColorStop(){}}}:(...args)=>calls.push([k,...args]),set:()=>true});
  const scale=x=>x*10,now=actionCore.projectileArrival(source,near)+100;
  actionCore.drawActionEffect(ctx,effect,now/actionCore.actionEffectDuration(effect),scale,scale,10);
  assert.ok(calls.some(c=>c[0]==='gradient'&&Math.abs(c[1]-30)<1e-9),'ближняя цель уже поражена');
  assert.ok(!calls.some(c=>c[0]==='gradient'&&Math.abs(c[1]-150)<1e-9),'дальняя цель ещё не поражена');
  const area=p=>({shape:'cube',x:p.x,y:p.y,size:2,width:1,angle:0});
  const splash={...effect,areas:[area(near),area(far)]};calls.length=0;
  actionCore.drawActionEffect(ctx,splash,now/actionCore.actionEffectDuration(splash),scale,scale,10);
  assert.ok(calls.some(c=>c[0]==='rect'&&Math.abs(c[1]-20)<1e-9));
  assert.ok(!calls.some(c=>c[0]==='rect'&&Math.abs(c[1]-140)<1e-9),'дальняя область ждёт прилёта');
});

await test('дальность: граница включена, событие ограничено и очищается',()=>{
  const s={x:1,y:1};assert.equal(actionCore.isBeyondCastRange(s,{x:4,y:5},5),false);
  assert.equal(actionCore.isBeyondCastRange(s,{x:4,y:5.01},5),true);
  assert.equal(actionCore.isBeyondCastRange(s,{x:999,y:999},null),false);
  const event={mapId:'m',kind:'range',effect:{source:s,range:4,tokenId:'caster',secret:'no'}};
  assert.deepEqual(actionCore.sanitizeMapEffect(event),{mapId:'m',kind:'range',effect:{source:s,range:4,tokenId:'caster'}});
  for(const range of [0,-1,Infinity,2001])assert.equal(actionCore.sanitizeMapEffect({...event,effect:{...event.effect,range}}),null);
  assert.equal(actionCore.sanitizeMapEffect({...event,effect:{...event.effect,tokenId:''}}),null);
  assert.deepEqual(actionCore.sanitizeMapEffect({mapId:'m',kind:'range-clear'}),{mapId:'m',kind:'range-clear'});
  const calls=[],ctx=new Proxy({}, {get:(o,k)=>(...args)=>calls.push([k,...args]),set:()=>true});
  actionCore.drawCastRange(ctx,s,5,x=>x*10,y=>y*10,10);
  assert.ok(calls.some(c=>c[0]==='arc'&&c[1]===10&&c[2]===10&&c[3]===50));
});

await test('действия: сетевое событие ограничено допустимой геометрией',()=>{
  const payload={mapId:'m1',kind:'action',effect:{source:{x:1,y:2,secret:'x'},targets:[{x:4,y:5}],type:'fire',privateNotes:'secret'}};
  const clean=actionCore.sanitizeMapEffect(payload);
  assert.deepEqual(clean.effect.source,{x:1,y:2});assert.equal(clean.effect.privateNotes,undefined);
  assert.equal(actionCore.sanitizeMapEffect({...payload,effect:{...payload.effect,targets:[{x:Infinity,y:1}]}}),null);
  assert.equal(actionCore.sanitizeMapEffect({...payload,effect:{...payload.effect,type:'unknown'}}),null);
  assert.equal(actionCore.sanitizeMapEffect({...payload,kind:'preview'}).kind,'preview');
  assert.deepEqual(actionCore.sanitizeMapEffect({mapId:'m1',kind:'preview-clear'}),{mapId:'m1',kind:'preview-clear'});
  const attack={range:'melee',weapon:'spear',aura:'fire'};
  assert.deepEqual(actionCore.sanitizeMapEffect({...payload,effect:{...payload.effect,type:'piercing',attack}}).effect.attack,attack);
  assert.equal(actionCore.sanitizeMapEffect({...payload,effect:{...payload.effect,attack:{...attack,range:'ranged'}}}),null);
  assert.equal(actionCore.sanitizeMapEffect({...payload,effect:{...payload.effect,attack:{...attack,aura:'invalid'}}}),null);
  const options=actionCore.sanitizeMapEffect({...payload,effect:{...payload.effect,projectile:false,boundary:false}});
  assert.equal(options.effect.projectile,false);assert.equal(options.effect.boundary,false);
  assert.equal(actionCore.sanitizeMapEffect({...payload,effect:{...payload.effect,projectile:'false'}}),null);
  assert.equal(actionCore.sanitizeMapEffect({mapId:'m1',kind:'teleport',effect:{source:{x:1,y:1},destination:{x:2,y:2},tokenId:'t',cells:1,style:'flowers'}}).kind,'teleport');
});

await test('эффекты: иллюстрации доступны офлайн, все типы и формы рисуются',()=>{
  const sw=fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');
  for(const asset of Object.values(actionCore.EFFECT_ART)){assert.ok(fs.existsSync(path.join(ROOT,asset)));assert.ok(sw.includes(`'./${asset}'`));}
  const calls=[];const ctx=new Proxy({}, {get:(o,k)=>k==='createRadialGradient'||k==='createLinearGradient'?()=>({addColorStop(){}}):(...args)=>calls.push([k,...args]),set:()=>true});
  const gx=x=>x*50,gy=y=>y*50;
  for(const type of actionCore.EFFECT_TYPES)for(const shape of actionCore.AREA_SHAPES){
    calls.length=0;actionCore.drawActionEffect(ctx,{source:{x:1,y:1},targets:[{x:3,y:3}],type:type.id,area:{shape:shape.id,x:3,y:3,size:2,width:1,angle:0}},.6,gx,gy,50);
    assert.ok(calls.some(c=>c[0]==='clip'),`${type.id}/${shape.id}`);
  }
  assert.deepEqual(Object.keys(actionCore.ELEMENTAL_PROJECTILE_ART),['fire','cold','lightning','acid','poison','necrotic','radiant','force','psychic','thunder','bludgeoning','piercing','slashing','healing','magic']);
  assert.deepEqual(new Set(Object.keys(actionCore.ELEMENTAL_PROJECTILE_ART)),new Set(actionCore.EFFECT_TYPES.map(t=>t.id)));
  assert.deepEqual(new Set(Object.keys(actionCore.CONE_ART)),new Set(actionCore.EFFECT_TYPES.map(t=>t.id)));
  assert.equal(new Set(Object.values(actionCore.CONE_ART)).size,actionCore.EFFECT_TYPES.length);
  for(const type of Object.keys(actionCore.ELEMENTAL_PROJECTILE_ART)){
    calls.length=0;const bolt={source:{x:1,y:1},targets:[{x:8,y:1}],type};
    actionCore.drawActionEffect(ctx,bolt,.18,gx,gy,50);assert.ok(calls.some(c=>c[0]==='clip'),`${type}: спрайт ограничен точкой запуска`);
    const first=JSON.stringify(calls);calls.length=0;actionCore.drawActionEffect(ctx,bolt,.28,gx,gy,50);assert.notEqual(JSON.stringify(calls),first,`${type}: отдельные фазы`);
    calls.length=0;actionCore.drawActionEffect(ctx,{...bolt,projectile:false},.18,gx,gy,50);assert.ok(!calls.some(c=>c[0]==='clip'),`${type}: снаряд выключен`);
    actionCore.drawActionEffect(ctx,{...bolt,targets:[bolt.source]},.18,gx,gy,50);
  }
  for(const [weapon,type] of Object.entries(actionCore.ATTACK_WEAPONS))for(const aura of ['',...actionCore.DAMAGE_TYPES.map(x=>x.id)]) {
    const attack={weapon,range:weapon==='arrow'?'ranged':'melee',aura};const payload={mapId:'m1',kind:'action',effect:{source:{x:1,y:1},targets:[{x:3,y:3}],type,attack}};
    assert.ok(actionCore.sanitizeMapEffect(payload));actionCore.drawActionEffect(ctx,payload.effect,.4,gx,gy,50);
  }
  calls.length=0;actionCore.drawActionEffect(ctx,{source:{x:1,y:1},targets:[{x:3,y:3}],type:'fire'},.15,gx,gy,50);const first=JSON.stringify(calls);
  calls.length=0;actionCore.drawActionEffect(ctx,{source:{x:1,y:1},targets:[{x:3,y:3}],type:'fire'},.75,gx,gy,50);assert.notEqual(JSON.stringify(calls),first);
});

await test('куб: квадратная геометрия, отключаемая граница и длительный эффект',()=>{
  const calls=[],ctx=new Proxy({}, {get:(o,k)=>k==='createRadialGradient'||k==='createLinearGradient'?()=>({addColorStop(){}}):(...args)=>calls.push([k,...args]),set:()=>true});
  const area={shape:'cube',x:4,y:5,size:4,width:1,angle:0},gx=x=>x*50;
  const effect={source:{x:1,y:1},targets:[{x:4,y:5}],type:'fire',area,projectile:false,boundary:false};
  actionCore.drawActionEffect(ctx,effect,.6,gx,gx,50);
  assert.ok(calls.some(c=>c[0]==='rect'&&c.slice(1).join(',')==='100,150,200,200'));
  assert.ok(calls.some(c=>c[0]==='clip'));assert.ok(!calls.some(c=>c[0]==='arc'||c[0]==='stroke'));
  calls.length=0;actionCore.drawActionEffect(ctx,{...effect,boundary:true},.6,gx,gx,50);assert.equal(calls.filter(c=>c[0]==='stroke').length,1);
  calls.length=0;actionCore.drawLingeringEffect(ctx,{area,type:'fire'},1200,gx,gx,50);assert.ok(calls.some(c=>c[0]==='clip'));assert.ok(!calls.some(c=>c[0]==='arc'));
  assert.ok(actionCore.pointInActionArea(area,{x:2,y:3}));assert.ok(actionCore.pointInActionArea(area,{x:6,y:7}));assert.ok(!actionCore.pointInActionArea(area,{x:6.01,y:7}));
});

await test('магический знак: независимые кольца, начертание и обратное прибытие',()=>{
  const a=actionCore.sigilLayerState(.2),b=actionCore.sigilLayerState(.5),reverse=actionCore.sigilLayerState(.5,true);
  assert.ok(a.reveal>0&&a.reveal<1);assert.equal(b.reveal,1);
  assert.ok(b.outer>0&&b.inner<0);assert.ok(reverse.outer<0&&reverse.inner>0);
  assert.notEqual(a.square,b.square);assert.notEqual(a.star,b.star);assert.notEqual(a.breath,b.breath);
  for(const id of ['sigilOuter','sigilInner','sigilSpark'])assert.ok(actionCore.EFFECT_ART[id]);
  const calls=[],ctx=new Proxy({}, {get:(o,k)=>(...args)=>calls.push([k,...args]),set:()=>true});
  actionCore.drawMagicSigil(ctx,100,100,50,.4,'#ffd78a',1);
  assert.ok(calls.some(c=>c[0]==='translate'&&c[1]===100&&c[2]===100));
  assert.ok(calls.filter(c=>c[0]==='lineTo').length>=20);assert.ok(calls.filter(c=>c[0]==='stroke').length>=6);
  calls.length=0;actionCore.drawMagicSigil(ctx,100,100,50,0,'#ffd78a',1);assert.equal(calls.length,0);
  calls.length=0;actionCore.drawMagicSigil(ctx,100,100,50,1,'#ffd78a',1);assert.equal(calls.length,0);
});

await test('круглая область: частицы распределены внутри и плавно движутся',()=>{
  const positions=[];
  for(let i=0;i<16;i++){
    const a=actionCore.roundFieldParticleState(i,.2),b=actionCore.roundFieldParticleState(i,.35);
    assert.notDeepEqual(a,b);assert.deepEqual(a,actionCore.roundFieldParticleState(i,.2));
    assert.ok(Math.hypot(a.x,a.y)<.85&&a.flicker>=.44&&a.flicker<=1);positions.push([a.x,a.y]);
    const start=actionCore.roundFieldParticleState(i,0),end=actionCore.roundFieldParticleState(i,1);
    for(const key of ['x','y','rotation','flicker'])assert.ok(Math.abs(start[key]-end[key])<1e-9,`${i}/${key}`);
  }
  assert.ok(new Set(positions.map(p=>p.join(','))).size===16);
  for(const id of ['teleportMistDetail','teleportShadowDetail','teleportStarlightDetail'])assert.ok(actionCore.EFFECT_ART[id]);
});

await test('частицы: слои движутся независимо, детерминированы и учитывают прибытие',()=>{
  for(let i=0;i<7;i++){
    const a=actionCore.orbitDetailState(i,.2),b=actionCore.orbitDetailState(i,.4);
    assert.notDeepEqual(a,b);assert.deepEqual(a,actionCore.orbitDetailState(i,.2));
    assert.ok(a.age>=0&&a.age<1&&a.life>=0&&a.life<=1&&a.distance>=.24&&a.distance<=.96);
    assert.notEqual(a.angle,actionCore.orbitDetailState(i,.2,true).angle);
    const x=actionCore.orbitDetailState(i,0),y=actionCore.orbitDetailState(i,1);
    assert.ok(Math.abs(x.age-y.age)<1e-9&&Math.abs(x.life-y.life)<1e-9);
    assert.ok(Math.abs(Math.sin(x.angle)-Math.sin(y.angle))<1e-9);
  }
  assert.notEqual(actionCore.orbitDetailState(0,.2).age,actionCore.orbitDetailState(1,.2).age);
});

await test('стрела: свечение и траектория привязаны к наконечнику',()=>{
  for(const [ex,ey] of [[200,0],[0,200],[-100,-100],[0,0]]){
    const p=actionCore.arrowFlightPosition(0,0,ex,ey,1,50);
    assert.equal(p.tipX,ex);assert.equal(p.tipY,ey);
    assert.ok(Math.abs(p.x+p.ux*50.5-p.tipX)<1e-8);
    assert.ok(Math.abs(p.y+p.uy*50.5-p.tipY)<1e-8);
    const start=actionCore.arrowFlightPosition(0,0,ex,ey,0,50);assert.equal(start.tipX,0);assert.equal(start.tipY,0);
  }
});

await test('линия: молния непрерывно соединяет начало с фронтом и меняется со временем',()=>{
  assert.deepEqual(new Set(Object.keys(actionCore.LINE_ART)),new Set(actionCore.EFFECT_TYPES.map(t=>t.id)));
  for(const length of [1,250,3600])for(const width of [1,100]){
    const a=actionCore.lineLightningPoints(length,width,.2,50),b=actionCore.lineLightningPoints(length,width,.3,50);
    assert.equal(a[0].x,0);assert.ok(Math.abs(a[0].y)<1e-8);assert.equal(a.at(-1).x,length);assert.ok(Math.abs(a.at(-1).y)<1e-8);
    assert.ok(a.length>=9&&a.length<=65);assert.notDeepEqual(a,b);
    for(let i=1;i<a.length;i++){assert.ok(a[i].x>a[i-1].x);assert.ok(Math.abs(a[i].y)<=width*.3+1e-8);}
    const start=actionCore.lineLightningPoints(length,width,0,50),end=actionCore.lineLightningPoints(length,width,1,50);
    for(let i=0;i<start.length;i++)assert.ok(Math.abs(start[i].y-end[i].y)<1e-8);
  }
  const calls=[],ctx=new Proxy({}, {get:(o,k)=>k==='createRadialGradient'||k==='createLinearGradient'?()=>({addColorStop(){}}):(...args)=>calls.push([k,...args]),set:()=>true});
  const area={shape:'line',x:2,y:4,size:5,width:2,angle:Math.PI/3},scale=x=>x*50;
  const effect={source:{x:2,y:4},targets:[],type:'lightning',area,projectile:false,boundary:false};
  actionCore.drawActionEffect(ctx,effect,.6,scale,scale,50);
  assert.ok(calls.filter(c=>c[0]==='lineTo'&&Math.abs(c[1]-250)<1e-8&&Math.abs(c[2])<1e-8).length>=3);
  calls.length=0;actionCore.drawLingeringEffect(ctx,{type:'lightning',area},1200,scale,scale,50);
  assert.ok(calls.filter(c=>c[0]==='lineTo'&&Math.abs(c[1]-250)<1e-8&&Math.abs(c[2])<1e-8).length>=3);
});

await test('линия: прямоугольный фронт растёт от начала и длится без круглых вспышек',()=>{
  const calls=[],ctx=new Proxy({}, {get:(o,k)=>k==='createRadialGradient'||k==='createLinearGradient'?()=>({addColorStop(){}}):(...args)=>calls.push([k,...args]),set:()=>true});
  const area={shape:'line',x:2,y:4,size:5,width:2,angle:Math.PI/3},scale=x=>x*50;
  const effect={source:{x:2,y:4},targets:[],type:'fire',area,projectile:false,boundary:false};
  actionCore.drawActionEffect(ctx,effect,.3,scale,scale,50);
  let rect=calls.filter(c=>c[0]==='rect').at(-1);assert.equal(rect[1],0);assert.equal(rect[2],-50);assert.equal(rect[4],100);assert.ok(rect[3]>0&&rect[3]<250);
  assert.ok(calls.some(c=>c[0]==='rotate'&&Math.abs(c[1]-area.angle)<1e-9));assert.ok(!calls.some(c=>c[0]==='arc'));
  calls.length=0;actionCore.drawActionEffect(ctx,effect,.6,scale,scale,50);rect=calls.filter(c=>c[0]==='rect').at(-1);assert.equal(rect[3],250);
  calls.length=0;actionCore.drawLingeringEffect(ctx,{area,type:'fire'},1200,scale,scale,50);assert.ok(calls.some(c=>c[0]==='clip'));assert.ok(calls.some(c=>c[0]==='fillRect'));assert.ok(!calls.some(c=>c[0]==='arc'));
});

await test('конус: растёт от вершины, учитывает угол и не рисует круглую вспышку',()=>{
  const calls=[],ctx=new Proxy({}, {get:(o,k)=>k==='createRadialGradient'||k==='createLinearGradient'?()=>({addColorStop(){}}):(...args)=>calls.push([k,...args]),set:()=>true});
  const area={shape:'cone',x:3,y:3,size:4,width:1,angle:Math.PI/3},scale=x=>x*50;
  const effect={source:{x:3,y:3},targets:[{x:5,y:4}],type:'cold',area,projectile:false,boundary:false};
  actionCore.drawActionEffect(ctx,effect,.3,scale,scale,50);
  const lines=calls.filter(c=>c[0]==='lineTo'),early=lines.at(-1)[1];
  assert.ok(early>0&&early<200);assert.ok(calls.some(c=>c[0]==='translate'&&c[1]===150&&c[2]===150));
  assert.ok(calls.some(c=>c[0]==='rotate'&&Math.abs(c[1]-area.angle)<1e-9));assert.ok(!calls.some(c=>c[0]==='arc'||c[0]==='stroke'));
  calls.length=0;actionCore.drawActionEffect(ctx,effect,.6,scale,scale,50);const late=calls.filter(c=>c[0]==='lineTo').at(-1)[1];assert.ok(late>early&&Math.abs(late-200)<1e-8);
  calls.length=0;actionCore.drawLingeringEffect(ctx,{area,type:'cold'},1200,scale,scale,50);assert.ok(calls.some(c=>c[0]==='clip'));assert.ok(!calls.some(c=>c[0]==='arc'));
});

await test('конус: объёмные клубы движутся независимо и плавно повторяются',()=>{
  for(let i=0;i<12;i++){
    const a=actionCore.coneVolumeState(i,.21),b=actionCore.coneVolumeState(i,.32);
    assert.notDeepEqual(a,b);assert.ok(a.along>=.16&&a.along<=.86&&a.alpha>=0&&a.alpha<=1);
    const first=actionCore.coneVolumeState(i,0),last=actionCore.coneVolumeState(i,1);
    for(const key of ['age','along','side','alpha','sway','angle'])assert.ok(Math.abs(first[key]-last[key])<1e-9,`${i}/${key}`);
  }
  assert.notEqual(actionCore.coneVolumeState(0,.2).age,actionCore.coneVolumeState(1,.2).age);
  for(const id of ['coneVolumeFire','coneVolumeIce','coneVolumeMagic'])assert.ok(actionCore.EFFECT_ART[id]);
});

await test('конус: детали разлетаются независимо и не скачут при повторе',()=>{
  for(let i=0;i<6;i++){
    const a=actionCore.coneDetailState(i,.23),b=actionCore.coneDetailState(i,.34);
    assert.notDeepEqual(a,b);assert.ok(a.p>=.14&&a.p<=.93&&a.alpha>=0&&a.alpha<=1);
    const start=actionCore.coneDetailState(i,0),end=actionCore.coneDetailState(i,1);
    for(const key of ['age','p','side','alpha','angle'])assert.ok(Math.abs(start[key]-end[key])<1e-9,`${i}/${key}`);
  }
  assert.notEqual(actionCore.coneDetailState(0,.2).age,actionCore.coneDetailState(1,.2).age);
  for(const id of ['coneDustDetail','coneToxicDetail','coneSparkDetail'])assert.ok(actionCore.EFFECT_ART[id]);
});

await test('конус: независимые струи воспроизводимы, движутся и цикличны',()=>{
  for(let i=0;i<7;i++){
    const first=actionCore.coneStreamState(i,.25),next=actionCore.coneStreamState(i,.4);
    assert.deepEqual(actionCore.coneStreamState(i,.25),first);assert.notDeepEqual(first,next);
    assert.ok(first.pos>=.1&&first.pos<=.94&&first.life>=0&&first.life<=1);
    const start=actionCore.coneStreamState(i,0),end=actionCore.coneStreamState(i,1);
    for(const key of ['cycle','life','pos','drift','width','angle'])assert.ok(Math.abs(start[key]-end[key])<1e-9,`${i}/${key}`);
  }
  assert.notEqual(actionCore.coneStreamState(0,.3).cycle,actionCore.coneStreamState(1,.3).cycle);
});

await test('конус: основание равно высоте при любом направлении',()=>{
  const size=6,scale=x=>x*20;
  for(const angle of [0,Math.PI/2,Math.PI/3,-Math.PI*.75]){
    const area={shape:'cone',x:5,y:7,size,width:1,angle},coords=[];
    const ctx=new Proxy({}, {get:(o,k)=>(...args)=>{if(k==='moveTo'||k==='lineTo')coords.push(args);}});
    actionCore.traceActionArea(ctx,area,scale,scale,20);
    const [tip,left,right]=coords,base=Math.hypot(left[0]-right[0],left[1]-right[1]);
    const mid=[(left[0]+right[0])/2,(left[1]+right[1])/2],height=Math.hypot(mid[0]-tip[0],mid[1]-tip[1]);
    assert.ok(Math.abs(base-size*20)<1e-8&&Math.abs(height-base)<1e-8);
    const ux=Math.cos(angle),uy=Math.sin(angle),nx=-uy,ny=ux;
    assert.ok(actionCore.pointInActionArea(area,{x:area.x+ux*size+nx*size*.5,y:area.y+uy*size+ny*size*.5}));
    assert.ok(!actionCore.pointInActionArea(area,{x:area.x+ux*size*.999+nx*size*.51,y:area.y+uy*size*.999+ny*size*.51}));
  }
});

await test('действия: сопротивление, условия и округление урона', () => {
  const find=actionCore.resistanceForType, damage=actionCore.calculateActionDamage;
  assert.equal(find('fire','огонь, холод').status,'yes');
  assert.equal(find('poison','яд').status,'yes');
  assert.equal(find('lightning','электричество').status,'yes');
  assert.equal(find('fire',['fire','cold']).status,'yes');
  assert.equal(find('slashing','огонь; дробящий, колющий, рубящий от немагических атак').status,'conditional');
  assert.equal(find('fire','огонь; дробящий, колющий, рубящий от немагических атак').status,'yes');
  assert.equal(find('fire','холод').status,'no');
  assert.equal(find('','огонь').status,'unknown');
  assert.equal(damage(11,'full',false),11);
  assert.equal(damage(11,'none',true),0);
  assert.equal(damage(11,'half',false),5);
  assert.equal(damage(11,'half',true),2);
  assert.equal(damage(11,'full',true),5);
});

await test('действия: исходящие области не затрагивают исполнителя, но учитывают соседей',()=>{
  for(const cells of [1,2,4])for(const shape of ['emanation','cone','line'])for(const angle of [0,Math.PI/2,Math.PI*.73]){
    const actor={id:'caster',x:10,y:10,cells},same={id:'other',x:10,y:10,cells},center=actionCore.tokenCenter(actor);
    const area={shape,x:center.x,y:center.y,size:8,width:3,angle};
    const result=actionCore.tokensInActionArea(area,[actor,same],{originatorId:actor.id});
    assert.deepEqual(result.map(t=>t.id),['other'],`${shape}/${cells}/${angle}`);
    assert.ok(actionCore.tokensInActionArea(area,[actor]).length===1,'геометрическая функция без источника не исключает токен');
    const elsewhere={...area,x:center.x-.2,y:center.y};
    assert.ok(actionCore.tokensInActionArea(elsewhere,[actor],{originatorId:actor.id}).length===1,'область из другой точки может затронуть исполнителя');
  }
  const actor={id:'caster',x:1,y:1,cells:1};
  for(const shape of ['sphere','cube','cylinder']){
    const area={shape,x:1.5,y:1.5,size:3,width:1,angle:0};
    assert.deepEqual(actionCore.tokensInActionArea(area,[actor],{originatorId:actor.id}),[actor],shape);
  }
});

await test('действия: формы учитывают размер, направление и габарит токена', () => {
  const hit=actionCore.pointInActionArea;
  assert.ok(hit({shape:'sphere',x:0,y:0,size:4},{x:3,y:0}));
  assert.ok(!hit({shape:'cylinder',x:0,y:0,size:4},{x:5,y:0}));
  assert.ok(hit({shape:'cube',x:0,y:0,size:4},{x:2,y:2}));
  assert.ok(!hit({shape:'cube',x:0,y:0,size:4},{x:2.1,y:0}));
  assert.ok(hit({shape:'cone',x:0,y:0,size:6,angle:Math.PI/2},{x:1,y:4}));
  assert.ok(!hit({shape:'cone',x:0,y:0,size:6,angle:Math.PI/2},{x:4,y:1}));
  assert.ok(hit({shape:'line',x:0,y:0,size:6,width:2,angle:0},{x:5,y:.9}));
  assert.ok(!hit({shape:'line',x:0,y:0,size:6,width:2,angle:0},{x:5,y:1.1}));
  const tokens=[{id:'large',x:3,y:0,cells:2},{id:'far',x:20,y:20,cells:1}];
  assert.deepEqual(actionCore.tokensInActionArea({shape:'sphere',x:0,y:0,size:3.1},tokens).map(t=>t.id),['large']);
});

// ------------------------------------------------------------
// 1. коэффициент модификатора из util
// ------------------------------------------------------------
const util = await import(moduleUrl('js/core/util.js'));

await test('mod(): 10 → 0, 18 → +4, 3 → −4', () => {
  assert.equal(util.mod(10), 0);
  assert.equal(util.mod(11), 0);
  assert.equal(util.mod(18), 4);
  assert.equal(util.mod(3), -4);
  assert.equal(util.mod(8), -1);
});

await test('signed(): положительное число получает «+»', () => {
  assert.equal(util.signed(4), '+4');
  assert.equal(util.signed(-2), '−2'.replace('−', '-'));
  assert.equal(util.signed(0), '0');
});

await test('clamp()', () => {
  assert.equal(util.clamp(5, 0, 10), 5);
  assert.equal(util.clamp(-1, 0, 10), 0);
  assert.equal(util.clamp(11, 0, 10), 10);
});

await test('uid() уникален и начинается с префикса', () => {
  const ids = new Set(Array.from({ length: 500 }, () => util.uid('t_')));
  assert.equal(ids.size, 500);
  assert.ok([...ids][0].startsWith('t_'));
});

await test('pluralizeRu(): формы русского счёта', () => {
  const f = util.pluralizeRu;
  if (typeof f !== 'function') throw new Error('pluralizeRu отсутствует в util.js');
  // сигнатура: pluralizeRu(n, [one, few, many])
  assert.equal(f(1, ['хит', 'хита', 'хитов']), 'хит');
  assert.equal(f(3, ['хит', 'хита', 'хитов']), 'хита');
  assert.equal(f(5, ['хит', 'хита', 'хитов']), 'хитов');
  assert.equal(f(11, ['хит', 'хита', 'хитов']), 'хитов');
  assert.equal(f(21, ['хит', 'хита', 'хитов']), 'хит');
  assert.equal(f(102, ['хит', 'хита', 'хитов']), 'хита');
  assert.equal(f(0, ['хит', 'хита', 'хитов']), 'хитов');
});

// ------------------------------------------------------------
// 2. броски костей
// ------------------------------------------------------------
const dice = await import(moduleUrl('js/features/dice.js'));

await test('parseFormula: 2d6+3', () => {
  const f = dice.parseFormula('2d6+3');
  assert.ok(f, 'формула не разобрана');
  const d = f.terms.filter(t => t.type === 'dice');
  assert.equal(d.length, 1);
  assert.equal(d[0].count, 2);
  assert.equal(d[0].sides, 6);
  const mods = f.terms.filter(t => t.type === 'mod');
  assert.equal(mods.length, 1);
  assert.equal(mods[0].value, 3);
  assert.equal(mods[0].sign, 1);
});

await test('parseFormula: преимущество и помеха', () => {
  assert.equal(dice.parseFormula('d20 adv').mode, 'adv');
  assert.equal(dice.parseFormula('d20 с преимуществом').mode, 'adv');
  assert.equal(dice.parseFormula('d20 dis').mode, 'dis');
  assert.equal(dice.parseFormula('d20').mode, 'normal');
});

await test('parseFormula: 4d6kh3 и отрицательный модификатор', () => {
  const f = dice.parseFormula('4d6kh3-1');
  const p = f.terms.find(x => x.type === 'dice');
  assert.equal(p.count, 4);
  assert.equal(p.keep, 3);
  assert.equal(p.select, 'kh');
  const m = f.terms.find(x => x.type === 'mod');
  assert.equal(m.value, -1 * -1); // отрицание хранится в sign
  assert.equal(m.sign, -1);
});

await test('parseFormula: мусор → null, пустая строка → null', () => {
  assert.equal(dice.parseFormula('ерунда'), null);
  assert.equal(dice.parseFormula(''), null);
  assert.equal(dice.parseFormula('d'), null);
});

await test('3D-кубики используют реальные значения разных костей и преимуществ', async () => {
  const visual = await import('../js/core/dice-visual.js');
  const result = dice.rollFormula('2d6+1d8+3', { rng: () => 0 });
  assert.deepEqual(visual.diceFromResult(result), [{ sides: 6, value: 1 }, { sides: 6, value: 1 }, { sides: 8, value: 1 }]);
  let values = [0.15, 0.80];
  const advantage = dice.rollFormula('d20 adv', { rng: () => values.shift() });
  assert.deepEqual(visual.diceFromResult(advantage), [{ sides: 20, value: 4 }, { sides: 20, value: 17, outcome: 'high' }]);
  assert.equal(advantage.total, 17);
  assert.deepEqual(advantage.parts.filter(p => p.type === 'dice').flatMap(p => p.rolls), [17]);
  assert.deepEqual(visual.validVisualDice([{ sides: 6, value: 7 }, { sides: 20, value: 4 }, { sides: -1, value: 1 }]), [{ sides: 20, value: 4 }]);
  assert.equal(visual.validVisualDice(Array.from({ length: 100 }, () => ({ sides: 6, value: 1 }))).length, 24);
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  for (const file of ['js/core/dice-visual.js', 'js/core/dice-webgl.js', 'assets/vendor/three.module.min.js']) {
    assert.ok(fs.existsSync(path.join(ROOT, file)) && sw.includes(file), file);
  }
});

await test('3D: преимущества и помехи подсвечивают только выбранный бросок', async () => {
  const { diceFromResult } = await import('../js/core/dice-data.js');
  const makeRng = vals => () => vals.shift();
  let r = dice.rollFormula('d20 dis', { rng: makeRng([0.8, 0.15]) });
  assert.equal(r.total, 4);
  assert.deepEqual(diceFromResult(r), [{ sides: 20, value: 17 }, { sides: 20, value: 4, outcome: 'low' }]);
  r = dice.rollFormula('d20 adv', { rng: makeRng([0.4, 0.4]) });
  assert.deepEqual(diceFromResult(r), [{ sides: 20, value: 9, outcome: 'high' }, { sides: 20, value: 9 }]);
  r = dice.rollFormula('2d20kh1+3', { rng: makeRng([0.1, 0.9]) });
  assert.equal(r.total, 22);
  assert.deepEqual(diceFromResult(r), [{ sides: 20, value: 3 }, { sides: 20, value: 19, outcome: 'high' }]);
  r = dice.rollFormula('2d20kl1', { rng: makeRng([0.1, 0.9]) });
  assert.deepEqual(diceFromResult(r), [{ sides: 20, value: 3, outcome: 'low' }, { sides: 20, value: 19 }]);
  r = dice.rollFormula('4d6kh3', { rng: makeRng([0, 0.3, 0.5, 0.9]) });
  assert.ok(diceFromResult(r).every(d => !d.outcome));
});

await test('3D: d100 состоит из десятков и единиц и сохраняет все результаты 1–100', async () => {
  const { percentileDice, visualFaceValue, diceFromResult, validVisualDice } = await import('../js/core/dice-data.js');
  for (let n = 1; n <= 100; n++) {
    const pair = percentileDice(n);
    assert.equal(pair.length, 2);
    assert.equal(pair[0].value + pair[1].value, n);
    assert.equal(pair[0].kind, 'percent-tens');
    assert.equal(pair[1].kind, 'percent-ones');
    assert.equal(pair[0].sides, 10);
    assert.equal(pair[1].sides, 10);
    const numbers = Array.from({ length: 10 }, (_, i) => visualFaceValue(pair[0], i)).sort();
    assert.deepEqual(numbers, ['00','10','20','30','40','50','60','70','80','90']);
    assert.deepEqual(diceFromResult(dice.rollFormula('d100', { rng: () => (n - 0.5) / 100 })), pair);
  }
  assert.deepEqual(percentileDice(54).map(x => x.value), [50, 4]);
  assert.deepEqual(percentileDice(100).map(x => x.value), [90, 10]);
  assert.deepEqual(percentileDice(10).map(x => x.value), [0, 10]);
  assert.deepEqual(validVisualDice([{ sides: 100, value: 54 }]), percentileDice(54));
  assert.equal(validVisualDice([{ sides: 10, value: 17, kind: 'percent-tens' }]).length, 0);
  const many = diceFromResult(dice.rollFormula('13d100', { rng: () => 0.5 }));
  assert.equal(many.length, 24);
  assert.equal(many.at(-1).kind, 'percent-ones');
});

await test('3D: физическая горсть сталкивается, затихает и воспроизводится по общему seed', async () => {
  const { simulateThrow } = await import('../js/core/dice-physics.js');
  const { geometry, faces, winningFaceIndex } = await import('../js/core/dice-webgl.js');
  const THREE = await import('../assets/vendor/three.module.min.js');
  const kinds = [4, 6, 8, 10, 12, 20];
  const shapes = kinds.map(geometry);
  assert.deepEqual(shapes.map(g => faces(g).length), [4, 6, 8, 10, 12, 20]);
  const first = simulateThrow(shapes, 'one-shared-id');
  const second = simulateThrow(shapes, 'one-shared-id');
  const different = simulateThrow(shapes, 'different-id');
  assert.deepEqual(first.frames, second.frames);
  assert.notDeepEqual(first.frames.at(-1), different.frames.at(-1));
  assert.ok(first.impacts > 0, 'кости столкнулись друг с другом');
  const end = first.frames.at(-1), before = first.frames.at(-10);
  end.forEach((p, i) => {
    assert.ok([p.x, p.y, p.z, ...p.q].every(Number.isFinite));
    assert.ok(Math.hypot(p.x - before[i].x, p.y - before[i].y, p.z - before[i].z) < 0.15, 'кость замедлилась');
    const fs = faces(shapes[i]);
    const winning = winningFaceIndex(fs, new THREE.Quaternion(...p.q), kinds[i]);
    assert.ok(winning >= 0 && winning < kinds[i]);
  });
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  for (const file of ['js/core/dice-physics.js', 'assets/vendor/cannon-es.js']) assert.ok(sw.includes(file));
});

await test('3D: увеличенные кости после остановки лежат на грани, включая d10', async () => {
  const { simulateThrow } = await import('../js/core/dice-physics.js');
  const { geometry, faces } = await import('../js/core/dice-webgl.js');
  const THREE = await import('../assets/vendor/three.module.min.js');
  const kinds = [4, 6, 8, 10, 12, 20, 100], shapes = kinds.map(geometry);
  const box = new THREE.Box3().setFromBufferAttribute(shapes[1].attributes.position);
  assert.ok(box.getSize(new THREE.Vector3()).x > 1.7, 'кубик крупнее прежних 1.25');
  const d10faces = faces(shapes[3]);
  assert.equal(d10faces.length, 10);
  assert.ok(d10faces.every(f => d10faces.some(opposite => f.normal.dot(opposite.normal) < -0.999)), 'у d10 есть противоположные грани');
  for (let seed = 0; seed < 6; seed++) {
    const motion = simulateThrow(shapes, `settle-${seed}`), last = motion.frames.at(-1);
    last.forEach((p, i) => {
      const q = new THREE.Quaternion(...p.q), fs = faces(shapes[i]);
      const lowest = Math.min(...fs.map(f => f.normal.clone().applyQuaternion(q).z));
      assert.ok(lowest < -0.99999, `d${kinds[i]} не опирается на грань`);
      const vertices = shapes[i].attributes.position;
      for (let v = 0; v < vertices.count; v++) {
        const z = new THREE.Vector3().fromBufferAttribute(vertices, v).applyQuaternion(q).z + p.z;
        assert.ok(z >= -0.00001, `d${kinds[i]} провалился под стол`);
      }
    });
  }
});

await test('d4: по три числа на каждой грани и результат на верхней вершине', async () => {
  const { geometry, d4VertexMarks } = await import('../js/core/dice-webgl.js');
  const { simulateThrow } = await import('../js/core/dice-physics.js');
  const THREE = await import('../assets/vendor/three.module.min.js');
  const shape = geometry(4);
  for (let value = 1; value <= 4; value++) {
    const state = simulateThrow([shape], `d4-${value}`).frames.at(-1)[0];
    const orientation = new THREE.Quaternion(...state.q);
    const marks = d4VertexMarks(shape, orientation, value);
    assert.equal(marks.length, 12);
    for (let face = 0; face < 4; face++) assert.equal(marks.filter(m => m.faceIndex === face).length, 3);
    for (let vertex = 0; vertex < 4; vertex++) {
      const group = marks.filter(m => m.vertexIndex === vertex);
      assert.equal(group.length, 3);
      assert.ok(group.every(m => m.value === group[0].value));
    }
    const top = marks.reduce((a, b) => a.vertex.clone().applyQuaternion(orientation).z > b.vertex.clone().applyQuaternion(orientation).z ? a : b);
    assert.equal(top.value, value);
    assert.equal(marks.filter(m => m.vertexIndex === top.vertexIndex && m.value === value).length, 3);
  }
});

await test('записи бросков доступны офлайн и содержат атрибуцию CC0', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  for (let i = 1; i <= 4; i++) {
    const file = `assets/audio/dice/wood-${i}.wav`;
    assert.ok(sw.includes(file));
    assert.equal(fs.readFileSync(path.join(ROOT, file)).subarray(0, 4).toString(), 'RIFF');
  }
  assert.match(fs.readFileSync(path.join(ROOT, 'assets/audio/dice/ATTRIBUTION.txt'), 'utf8'), /Wuzzy.*CC0/s);
});

await test('3D: три готовые формы, материалы и проверка цвета', async () => {
  const styles = await import('../js/core/dice-styles.js');
  assert.equal(Object.keys(styles.DICE_MODELS).length, 3);
  assert.equal(new Set(Object.values(styles.DICE_MODELS).map(x => x.font)).size, 3);
  assert.equal(Object.keys(styles.DICE_MATERIALS).length, 3);
  assert.equal(Object.keys(styles.DICE_TEXTURES).length, 8);
  assert.equal(styles.normalizeDiceAppearance({ texture: 'galaxy' }).texture, 'galaxy');
  assert.equal(styles.normalizeDiceAppearance({ texture: '__proto__' }).texture, 'plain');
  assert.equal(styles.normalizeDiceAppearance({ glitter: 'gold', colorMix: 'swirl', color2: '#ABCDEF' }).color2, '#abcdef');
  assert.equal(styles.normalizeDiceAppearance({ glitter: '__proto__', colorMix: 'evil', color2: 'url(evil)' }).glitter, 'none');
  assert.equal(styles.normalizeDiceAppearance({ colorMix: 'evil' }).colorMix, 'single');
  assert.ok(styles.DICE_MATERIALS.transparent.opacity >= .65 && styles.DICE_MATERIALS.transparent.opacity < 1);
  assert.ok(styles.DICE_MATERIALS.transparent.roughness < styles.DICE_MATERIALS.opaque.roughness);
  assert.ok(styles.DICE_MATERIALS.metallic.metalness > 0.7);
  assert.deepEqual(styles.normalizeDiceAppearance({ preset: '__proto__', model: 'fake', material: 'bad', color: 'url(evil)' }), styles.DEFAULT_DICE_STYLE);
  assert.deepEqual(styles.normalizeDiceAppearance({ preset: 'amethyst', model: 'faceted' }), { model: 'faceted', material: 'transparent', color: '#8d32c9', texture: 'plain', glitter: 'none', colorMix: 'single', color2: '#4e62ba', random: false });
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  for (const [name, item] of Object.entries(styles.DICE_TEXTURES)) {
    if (name === 'plain') { assert.equal(item.image, null); continue; }
    const relative = `assets/img/dice-textures/${name}.jpg`;
    assert.ok(item.image.endsWith(relative), `URL текстуры ${name}`);
    assert.ok(fs.statSync(path.join(ROOT, relative)).size > 10000, `изображение текстуры ${name}`);
    assert.ok(sw.includes(relative), `текстура ${name} доступна офлайн`);
  }
  for (const file of ['js/core/dice-styles.js', 'js/core/dice-textures.js', 'js/core/dice-glitter.js', 'js/core/dice-carved.js', 'assets/vendor/FontLoader.js', 'assets/vendor/dice-fonts/helvetiker_regular.js', 'assets/vendor/dice-fonts/gentilis_regular.js', 'assets/vendor/dice-fonts/optimer_bold.js']) assert.ok(sw.includes(file));
});

await test('3D: случайный вид индивидуален, воспроизводим и не меняет настройки', async () => {
  const { diceAppearanceForDie, normalizeDiceAppearance, DICE_MODELS, DICE_MATERIALS, DICE_TEXTURES } = await import('../js/core/dice-styles.js');
  const original = normalizeDiceAppearance({ random: true, model: 'sharp', glitter: 'gold' });
  const results = Array.from({ length: 24 }, (_, i) => diceAppearanceForDie(original, 'roll-123', i));
  assert.deepEqual(results, Array.from({ length: 24 }, (_, i) => diceAppearanceForDie(original, 'roll-123', i)));
  assert.notDeepEqual(results, Array.from({ length: 24 }, (_, i) => diceAppearanceForDie(original, 'roll-456', i)));
  for (const key of ['model', 'material', 'texture', 'color']) assert.ok(new Set(results.map(v => v[key])).size > 1, `${key} не меняется`);
  for (const style of results) { assert.ok(Object.hasOwn(DICE_MODELS, style.model) && Object.hasOwn(DICE_MATERIALS, style.material) && Object.hasOwn(DICE_TEXTURES, style.texture)); assert.match(style.color, /^#[0-9a-f]{6}$/); assert.equal(style.glitter, 'gold'); }
  assert.equal(original.model, 'sharp');
  assert.deepEqual(diceAppearanceForDie({ random: false, model: 'sharp' }, 'seed', 1), normalizeDiceAppearance({ random: false, model: 'sharp' }));
  assert.equal(normalizeDiceAppearance({ random: 'true' }).random, false);
});

await test('3D: цифра вырезана в поверхности и имеет дно и боковые стенки', async () => {
  const { geometry, faces } = await import('../js/core/dice-webgl.js');
  const { carvedDieGeometry } = await import('../js/core/dice-carved.js');
  const THREE = await import('../assets/vendor/three.module.min.js');
  const die = geometry(6), fs = faces(die), index = fs.findIndex(f => f.normal.z > 0.9), face = fs[index];
  const carved = carvedDieGeometry(die, 0.12, [{ faceIndex: index, value: 8, winning: true, center: face.center, size: 0.9 }], 'helvetiker');
  assert.ok(carved.winner.attributes.position.count > 6);
  assert.ok(carved.walls.attributes.position.count > 0, 'у гравировки есть отдельные стенки из материала кубика');
  assert.ok(carved.outlineDark.attributes.position.count > 0 && carved.outlineLight.attributes.position.count > 0, 'у цифры есть двойной контрастный контур');
  assert.equal(carved.outlineDark.attributes.engravingNormal.count, carved.outlineDark.attributes.position.count);
  assert.equal(carved.outlineLight.attributes.engravingNormal.count, carved.outlineLight.attributes.position.count);
  const p = carved.winner.attributes.position;
  const a = new THREE.Vector3().fromBufferAttribute(p, 0), b = new THREE.Vector3().fromBufferAttribute(p, 1), c = new THREE.Vector3().fromBufferAttribute(p, 2);
  const center = a.clone().add(b).add(c).divideScalar(3);
  const ray = new THREE.Raycaster(center.clone().addScaledVector(face.normal, 1), face.normal.clone().negate());
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const shellHits = ray.intersectObject(new THREE.Mesh(carved.shell, mat));
  const bottomHits = ray.intersectObject(new THREE.Mesh(carved.winner, mat));
  assert.ok(bottomHits.length && Math.abs(bottomHits[0].distance - 1) < 0.001);
  assert.ok(!shellHits.length || shellHits[0].distance > 1.07, 'над цифрой не должно быть поверхности');
  const pWall = carved.walls.attributes.position;
  const distances = Array.from({ length: pWall.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pWall, i).sub(face.center).dot(face.normal));
  assert.ok(Math.min(...distances) < -0.07 && Math.max(...distances) > -0.001, 'есть дно и стенки настоящей выемки');
});

await test('3D: высота одно- и двузначных цифр согласована для всех трёх шрифтов', async () => {
  const { geometry, faces } = await import('../js/core/dice-webgl.js');
  const { carvedDieGeometry } = await import('../js/core/dice-carved.js');
  const die = geometry(6), fs = faces(die), index = fs.findIndex(f => f.normal.z > .9);
  for (const font of ['helvetiker', 'gentilis', 'optimer']) {
    const heights = [];
    for (const value of [0, 1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 19, 20, 90]) {
      const geo = carvedDieGeometry(die, .12, [{ faceIndex: index, value, winning: true, center: fs[index].center, size: .7 }], font).winner;
      geo.computeBoundingBox(); heights.push(geo.boundingBox.max.y - geo.boundingBox.min.y);
      assert.ok(geo.boundingBox.max.x - geo.boundingBox.min.x <= .7 * 1.18 + .0001, `${font} ${value} не помещается по ширине`);
    }
    assert.ok(Math.min(...heights) / Math.max(...heights) > .9, `${font}: высота цифр слишком различается`);
  }
});

await test('3D: блёстки — геометрические включения на поверхности и внутри, воспроизводимые по seed', async () => {
  const { geometry } = await import('../js/core/dice-webgl.js');
  const { carvedDieGeometry } = await import('../js/core/dice-carved.js');
  const { glitterGeometry } = await import('../js/core/dice-glitter.js');
  const shell = carvedDieGeometry(geometry(6), .12, [], 'helvetiker').shell;
  const outer = glitterGeometry(shell, 'gold', 14), repeated = glitterGeometry(shell, 'gold', 14), inner = glitterGeometry(shell, 'gold', 14, true);
  assert.equal(outer.attributes.position.count, 270 * 6);
  assert.equal(inner.attributes.position.count, 160 * 6);
  assert.deepEqual(outer.attributes.position.array, repeated.attributes.position.array);
  assert.notDeepEqual(inner.attributes.position.array, outer.attributes.position.array);
  assert.equal(outer.attributes.color.count, outer.attributes.position.count);
});

await test('rollFormula: 10000 бросков d6 в диапазоне, распределение ровное', () => {
  const hist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  for (let i = 0; i < 10000; i++) {
    const r = dice.rollFormula('d6');
    assert.ok(r.total >= 1 && r.total <= 6, 'выход за границы: ' + r.total);
    hist[r.total]++;
  }
  // каждая грань должна встретиться не реже 12% и не чаще 22%
  for (const [face, n] of Object.entries(hist)) {
    assert.ok(n > 1200 && n < 2200, `грань ${face}: ${n} — слишком частый перекос`);
  }
});

await test('rollFormula: 4d6kh3 отбрасывает худший кубик', () => {
  for (let i = 0; i < 300; i++) {
    const r = dice.rollFormula('4d6kh3');
    assert.ok(r.total >= 3 && r.total <= 18);
    const p = r.parts.find(x => x.type === 'dice');
    assert.equal(p.kept.length, 3);
    assert.equal(p.rolls.length, 4);
    const min = Math.min(...p.rolls);
    assert.equal(r.total, p.rolls.reduce((a, b) => a + b, 0) - min);
  }
});

await test('rollFormula: преимущество берёт лучший из двух d20', () => {
  for (let i = 0; i < 300; i++) {
    const r = dice.rollFormula('d20 adv');
    assert.equal(r.mode, 'adv');
    const [hi, lo] = r.modeRolls;
    assert.equal(r.total, Math.max(hi.total, lo.total));
    assert.ok(r.total >= 1 && r.total <= 21);
  }
});

await test('describeRoll() не пустой и упоминает формулу', () => {
  const r = dice.rollFormula('2d8+2');
  const text = dice.describeRoll(r);
  assert.ok(typeof text === 'string' && text.length > 3, 'описание пустое');
});

// ------------------------------------------------------------
// 3. XP и уровни
// ------------------------------------------------------------
const lib = await import(moduleUrl('js/features/library.js'));

await test('xpForCr: ключевые значения', () => {
  const cases = { '0': 10, '1/8': 25, '1/4': 50, '1/2': 100, '1': 200, '5': 1800, '20': 25000, '30': 155000 };
  for (const [cr, xp] of Object.entries(cases)) {
    assert.equal(lib.xpForCr(cr), xp, `CR ${cr}`);
  }
});

await test('crNum: строки и числа', () => {
  assert.equal(lib.crNum('1/2'), 0.5);
  assert.equal(lib.crNum('1/8'), 0.125);
  assert.equal(lib.crNum('5'), 5);
  assert.equal(lib.crNum(3), 3);
});

await test('библиотека: XP монотонно растёт с CR', () => {
  let prev = -1;
  for (let cr = 0; cr <= 20; cr++) {
    const xp = lib.xpForCr(String(cr));
    assert.ok(xp > prev, `CR ${cr}: ${xp} не больше ${prev}`);
    prev = xp;
  }
});

// ------------------------------------------------------------
// 4. данные библиотеки
// ------------------------------------------------------------
await test('library.json: структура и объёмы', () => {
  const file = path.join(ROOT, 'data/library.json');
  assert.ok(fs.existsSync(file), 'нет data/library.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(data.editions['2014'], 'нет издания 2014');
  assert.ok(data.editions['2024'], 'нет издания 2024');
  assert.ok(data.editions['2014'].spells.length >= 500, 'мало заклинаний 2014');
  assert.ok(data.monsters && Object.keys(data.monsters).length >= 3000, 'мало монстров');
});

await test('library.json: у монстров есть ключевые поля', () => {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/library.json'), 'utf8'));
  const sample = Object.entries(data.monsters).slice(0, 300);
  let withHp = 0, withAc = 0;
  for (const [, m] of sample) {
    if (m.hp) withHp++;
    if (m.ac) withAc++;
    assert.ok(m.n, 'у монстра нет имени');
  }
  assert.ok(withHp / sample.length > 0.9, `ХП только у ${withHp}/${sample.length}`);
  assert.ok(withAc / sample.length > 0.9, `КД только у ${withAc}/${sample.length}`);
});

// ------------------------------------------------------------
// 5. генератор энкаунтеров
// ------------------------------------------------------------
const gen = await import(moduleUrl('js/features/generator.js'));

const encounterMap = await import(moduleUrl('js/core/encounter-map.js'));
await test('карта стычки: герои и враги только из базы кампании, без пересечений', () => {
  const c={heroes:[{id:'h1',name:'Герой',hp:10,maxHp:20},{id:'h2',name:'Союзник',inParty:true},{id:'h3',name:'В запасе',inParty:false}],homebrew:[{id:'m1',n:'Волк',cr:'1/4',hp:11,ac:13},{id:'m2',n:'Огр',cr:'2',hp:59,ac:11,size:'Большой'}]};
  for(const t of encounterMap.ENCOUNTER_TERRAINS) for(const f of encounterMap.ENCOUNTER_FORMATIONS) {
    const plan=encounterMap.planEncounterMap(c,{terrain:t.id,formation:f.id,difficulty:1,partyLevel:3,xpForCr:cr=>cr==='2'?450:50,random:()=>0.25});
    const map=encounterMap.mapFromEncounter(plan,{monsterImage:()=>'/wolf.png'}), occupied=new Set();
    assert.equal(map.background,t.background);assert.equal(map.tokens.filter(x=>x.type==='player').length,2);assert.ok(map.tokens.some(x=>x.type==='mob'));
    for(const tok of map.tokens){assert.ok((tok.type==='player'?c.heroes:c.homebrew).some(r=>r.id===tok.refId));assert.notEqual(tok.refId,'h3');assert.ok(tok.x>=0 && tok.y>=0 && tok.x+tok.cells<=map.cols && tok.y+tok.cells<=map.rows);for(let dy=0;dy<tok.cells;dy++)for(let dx=0;dx<tok.cells;dx++){const key=`${tok.x+dx},${tok.y+dy}`;assert.ok(!occupied.has(key));occupied.add(key);assert.ok(t.rects.some(([x1,y1,x2,y2])=>tok.x+dx>=x1&&tok.x+dx<x2&&tok.y+dy>=y1&&tok.y+dy<y2));}if(tok.type==='mob')assert.equal(tok.hidden,f.id==='ambush');}
    assert.equal(map.fogOn,false);assert.equal(c.heroes.length,3);assert.equal(c.homebrew.length,2);
  }
});
await test('карта стычки: отсутствие партии и личного бестиария не создаёт заглушки',()=>{
  assert.throws(()=>encounterMap.planEncounterMap({heroes:[],homebrew:[]},{xpForCr:()=>50}),/партии нет героев/);
  assert.throws(()=>encounterMap.planEncounterMap({heroes:[{id:'a',name:'A'}],homebrew:[]},{xpForCr:()=>50}),/личном бестиарии/);
});

await test('buildEncounter: сложность повышает бюджет (diff 0..3)', () => {
  const easy = gen.buildEncounter({ partySize: 4, partyLevel: 3, diff: 0 });
  const hard = gen.buildEncounter({ partySize: 4, partyLevel: 3, diff: 3 });
  assert.ok(hard.target > easy.target, `hard ${hard.target} ≤ easy ${easy.target}`);
  assert.ok(hard.monsters.length > 0, 'нет монстров в энкаунтере');
  assert.equal(easy.monsters.reduce((a, m) => a + m.n, 0) > 0, true);
});

await test('buildEncounter: больше игроков — больше бюджет', () => {
  const two = gen.buildEncounter({ partySize: 2, partyLevel: 5, diff: 1 });
  const six = gen.buildEncounter({ partySize: 6, partyLevel: 5, diff: 1 });
  assert.ok(six.target > two.target);
});

await test('buildEncounter: потрачено близко к бюджету, не выше 110%', () => {
  const enc = gen.buildEncounter({ partySize: 4, partyLevel: 4, diff: 1 });
  assert.ok(enc.spent >= enc.target * 0.8, `потрачено ${enc.spent} из ${enc.target}`);
  assert.ok(enc.spent <= enc.target * 1.1, `потрачено ${enc.spent} > ${enc.target * 1.1}`);
  const sum = enc.monsters.reduce((a, m) => a + m.xpTotal, 0);
  assert.equal(sum, enc.spent);
});

// ------------------------------------------------------------
// 6. структуры данных кампании (без IndexedDB)
// ------------------------------------------------------------
await test('фабрики: hero/npc/map/scene/token имеют id и дефолты', async () => {
  // фабрики живут в store.js, который тянет db.js; подгружаем только то, что можно
  const src = fs.readFileSync(path.join(ROOT, 'js/core/store.js'), 'utf8');
  for (const name of ['newHero', 'newNpc', 'newMap', 'newScene', 'newToken', 'newWall', 'newProp', 'newTemplate', 'newLight']) {
    assert.ok(new RegExp(`export function ${name}\\b`).test(src), `нет фабрики ${name}`);
  }
});

// ------------------------------------------------------------
// 7. статические инварианты проекта
// ------------------------------------------------------------
await test('иконки: всё, на что ссылается код, объявлено в своей оболочке', () => {
  // у мастера (index.html) и у игрока (app.html) — свои наборы символов
  const declaredIn = (file) => {
    const p = path.join(ROOT, file);
    if (!fs.existsSync(p)) return new Set();
    const html = fs.readFileSync(p, 'utf8');
    return new Set([...html.matchAll(/<symbol[^>]*id="([^"]+)"/g)].map(m => m[1]));
  };
  const dmIcons = declaredIn('index.html');
  const playerIcons = declaredIn('app.html');
  const jsFiles = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (f.endsWith('.js')) jsFiles.push(f);
    }
  })(path.join(ROOT, 'js'));
  const missing = new Set();
  for (const f of jsFiles) {
    const isPlayer = /player-app\.js$/.test(f);
    const declared = isPlayer ? playerIcons : dmIcons;
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/icon\(['"]([a-z0-9-]+)['"]/g)) {
      if (!declared.has('i-' + m[1])) missing.add(`${m[1]} (${path.relative(ROOT, f)})`);
    }
  }
  assert.deepEqual([...missing], [], 'не объявлены: ' + [...missing].join(', '));
});

await test('иконки разделов и генераторов: объявлены и согласованы между оболочками', () => {
  const master = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const player = fs.readFileSync(path.join(ROOT, 'app.html'), 'utf8');
  const generator = fs.readFileSync(path.join(ROOT, 'js/features/generator.js'), 'utf8');
  const library = fs.readFileSync(path.join(ROOT, 'js/features/library.js'), 'utf8');
  const symbols = html => new Map([...html.matchAll(/<symbol id="i-([a-z0-9-]+)"[^>]*>[\s\S]*?<\/symbol>/g)].map(m => [m[1], m[0]]));
  const dm = symbols(master), pa = symbols(player);
  for (const id of ['home', 'scroll', 'dice', 'screen', 'book', 'users', 'skull', 'shield']) {
    assert.ok(dm.has(id) && pa.has(id), id);
    assert.equal(dm.get(id), pa.get(id), `различаются ${id}`);
  }
  const genIcons = [...generator.matchAll(/id: '[^']+', title: '[^']+', icon: '([^']+)'/g)].map(m => m[1]);
  assert.equal(genIcons.length, 15);
  assert.equal(new Set(genIcons).size, genIcons.length, 'у каждого генератора своя пиктограмма');
  for (const id of genIcons) assert.ok(dm.has(id), `генератор: ${id}`);
  const cats = library.slice(library.indexOf('export const CATS'), library.indexOf('export const MTYPES'));
  for (const [, id] of cats.matchAll(/icon: '([^']+)'/g)) assert.ok(dm.has(id), `библиотека: ${id}`);
});

await test('иллюстрированные значки: файлы присутствуют и включены в офлайн-кэш', async () => {
  const { ART_ICONS } = await import('../js/core/util.js');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  for (const name of new Set(Object.values(ART_ICONS))) {
    const file = `assets/img/ui-art/${name}.png`;
    assert.ok(fs.existsSync(path.join(ROOT, file)), file);
    assert.ok(sw.includes(`'./${file}'`), `нет в офлайн-кэше: ${file}`);
  }
});

await test('оформление иллюстраций зависит от темы и не влияет на минималистичные значки', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css/app.css'), 'utf8');
  assert.ok(css.includes('html:not([data-section-icons="minimal"]) .section-icon'));
  assert.ok(css.includes('color-mix(in srgb, var(--accent)'));
  assert.ok(css.includes('[data-theme="palette-light"]):not([data-section-icons="minimal"])'));
  assert.ok(css.includes('mask: var(--art-icon-mask)'));
  assert.ok(css.includes('mix-blend-mode: color'));
  assert.ok(css.includes('grayscale(.25) contrast(1.08)'));
  assert.ok(css.includes('.section-icon:not(.art-icon-missing)::before'));
  assert.ok(css.includes('.section-icon:not(.art-icon-missing)::after'));
  const util = fs.readFileSync(path.join(ROOT, 'js/core/util.js'), 'utf8');
  assert.ok(util.includes("setProperty('--art-icon-mask'"));
});

await test('логотип: дракон используется во всех оболочках и принимает цвет темы', () => {
  const svg = fs.readFileSync(path.join(ROOT, 'assets/img/logo.svg'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'css/app.css'), 'utf8');
  assert.ok(svg.includes('Дракон оберегает пылающий двадцатигранник'));
  assert.ok(css.includes("mask: url('../assets/img/logo.svg')"));
  assert.ok(/\.theme-logo\s*\{[^}]*background:\s*var\(--gold-2\)/s.test(css));
  for (const file of ['index.html', 'app.html', 'player.html']) {
    assert.ok(fs.readFileSync(path.join(ROOT, file), 'utf8').includes('class="theme-logo"'), file);
  }
  for (const file of ['logo-180.png', 'logo-192.png', 'logo-512.png', 'logo-maskable.png', 'logo.ico']) {
    assert.ok(fs.statSync(path.join(ROOT, 'assets/img', file)).size > 0, file);
  }
});

await test('демо: портреты героев доступны офлайн и не затирают свои', async () => {
  const { applyDemoPortraits } = await import('../js/core/store.js');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const heroes = ['Серена Дюбуа', 'Тарн Каменный Флаг', 'Лира Совиный Ветер', 'Олли Гром'].map(name => ({ name, portrait: '' }));
  const demo = { id: 'demo', meta: {}, heroes };
  assert.equal(applyDemoPortraits(demo), true);
  for (const hero of heroes) {
    assert.ok(fs.existsSync(path.join(ROOT, hero.portrait)));
    assert.ok(sw.includes(`'./${hero.portrait}'`));
  }
  heroes[0].portrait = '';
  assert.equal(applyDemoPortraits(demo), false);
  assert.equal(heroes[0].portrait, '');
  const existing = { id: 'demo', meta: {}, heroes: [{ name: 'Серена Дюбуа', portrait: 'data:image/png;base64,custom' }] };
  applyDemoPortraits(existing);
  assert.equal(existing.heroes[0].portrait, 'data:image/png;base64,custom');
  const other = { id: 'other', meta: {}, heroes: [{ name: 'Серена Дюбуа', portrait: '' }] };
  assert.equal(applyDemoPortraits(other), false);
  assert.equal(other.heroes[0].portrait, '');
});

await test('демо: портреты НПС доступны офлайн, свои изображения сохранены', async () => {
  const { applyDemoNpcPortraits } = await import('../js/core/store.js');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const npcs = ['Староста Ивар', 'Бран Бронзовый', 'Мира', 'Сестра Вейн', 'Соловей'].map(name => ({ name, portrait: '' }));
  const demo = { id: 'demo', meta: {}, npcs };
  assert.equal(applyDemoNpcPortraits(demo), true);
  for (const npc of npcs) {
    assert.ok(fs.existsSync(path.join(ROOT, npc.portrait)));
    assert.ok(sw.includes(`'./${npc.portrait}'`));
  }
  npcs[0].portrait = '';
  assert.equal(applyDemoNpcPortraits(demo), false);
  assert.equal(npcs[0].portrait, '');
  const existing = { id: 'demo', meta: {}, npcs: [{ name: 'Мира', portrait: 'data:image/png;base64,custom' }] };
  applyDemoNpcPortraits(existing);
  assert.equal(existing.npcs[0].portrait, 'data:image/png;base64,custom');
  const other = { id: 'other', meta: {}, npcs: [{ name: 'Мира', portrait: '' }] };
  assert.equal(applyDemoNpcPortraits(other), false);
});

await test('бестиарий: типовые портреты существуют и доступны офлайн', async () => {
  const { MTYPES, MONSTER_PORTRAITS, monsterDefaultImage, monsterImageKey } = await import('../js/features/library.js');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  for (const type of MTYPES) {
    const file = monsterDefaultImage({ mt: type });
    assert.ok(fs.existsSync(path.join(ROOT, file)), `${type}: ${file}`);
    assert.ok(sw.includes(`'./${file}'`), `${type}: нет в офлайн-кэше`);
  }
  assert.notEqual(MONSTER_PORTRAITS['Нежить'], MONSTER_PORTRAITS['Аберрация']);
  assert.notEqual(monsterImageKey({ n: 'Имя' }, '2014'), monsterImageKey({ n: 'Имя' }, '2024'));
  assert.notEqual(monsterImageKey({ id: 'a', n: 'Имя' }), monsterImageKey({ id: 'b', n: 'Имя' }));
});

await test('index.html: подключает оба стилевых файла и main.js', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('css/app.css'), 'нет app.css');
  assert.ok(html.includes('css/views.css'), 'нет views.css');
  assert.ok(html.includes('js/main.js'), 'нет main.js');
  assert.ok(html.includes('manifest.json'), 'нет ссылки на манифест');
});

await test('sw.js: список оболочки ссылается на существующие файлы', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const block = sw.match(/const SHELL_FILES = \[([\s\S]*?)\];/)[1];
  const list = [...block.matchAll(/'(\.[^']+)'/g)].map(m => m[1]).filter(p => !p.includes('/api/'));
  // фоны перечислены генератором: разворачиваем его вручную
  const genLine = (sw.match(/\.\.\.\[([^\]]*)\]/) || ['', ''])[1];
  const mapNames = [...genLine.matchAll(/'([a-z0-9-]+)'/g)].map(m => m[1]);
  const expanded = [...list, ...mapNames.map(n => './assets/battlemaps/' + n + '.jpg')];
  const missing = [];
  for (const p of new Set(expanded)) {
    if (p === './') continue;
    if (!fs.existsSync(path.join(ROOT, p.slice(2)))) missing.push(p);
  }
  // допускаем 0 пропусков: оболочка должна быть полной
  assert.deepEqual(missing, [], 'нет файлов: ' + missing.join(', '));
  // фоны подземелий тоже должны быть офлайн
  const maps = fs.readdirSync(path.join(ROOT, 'assets/battlemaps')).filter((f) => f.endsWith('.jpg'));
  assert.ok(expanded.some((p) => p.includes('/battlemaps/')), 'ни одного фона в оболочке');
  assert.ok(sw.includes('.map((n) =>'), 'фоны не перечисляются генератором');
});

await test('sw.js: HTML обновляется по сети, а не из кэша', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const fetchBlock = sw.slice(sw.indexOf("addEventListener('fetch'"));
  const navIdx = fetchBlock.indexOf("req.mode === 'navigate'");
  assert.ok(navIdx > 0, 'нет ветки навигации');
  const navBlock = fetchBlock.slice(navIdx, navIdx + 900);
  const tryIdx = navBlock.indexOf('try {');
  const cacheMatchIdx = navBlock.indexOf('cache.match');
  assert.ok(tryIdx > 0 && cacheMatchIdx > tryIdx, 'HTML должен сначала идти в сеть, кэш — только в catch');
  assert.ok(/const res = await fetch\(req\)/.test(navBlock), 'нет сетевого запроса в ветке навигации');
});

await test('sw.js: все JS-модули входят в оболочку', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const block = sw.match(/const SHELL_FILES = \[([\s\S]*?)\];/)[1];
  const listed = new Set([...block.matchAll(/'(\.[^']+)'/g)].map(m => m[1].replace(/^\.\//, '')));
  const walkDir = (d) => fs.readdirSync(d, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walkDir(path.join(d, e.name)) : [path.join(d, e.name)]));
  const js = walkDir(path.join(ROOT, 'js')).filter((f) => f.endsWith('.js')).map((f) => path.relative(ROOT, f).split(path.sep).join('/'));
  const missing = js.filter((f) => !listed.has(f));
  assert.deepEqual(missing, [], 'нет в оболочке: ' + missing.join(', '));
});

await test('настройки: каждая применяется, а не просто хранится', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/features/settings.js'), 'utf8');
  const apply = src.slice(src.indexOf('export const applySettings'), src.indexOf('const THEMES'));
  for (const key of ['theme', 'density', 'fontScale', 'tableScale', 'honorMotion', 'bodyFont']) {
    assert.ok(new RegExp(`s\\.${key}|settings\\.${key}`).test(apply) || apply.includes(key), `настройка ${key} не применяется`);
  }
  const css = fs.readFileSync(path.join(ROOT, 'css/app.css'), 'utf8');
  assert.ok(css.includes('--ui-scale'), 'масштаб интерфейса не подключён к CSS');
  assert.ok(css.includes('--table-scale'), 'масштаб стола не подключён к CSS');
  assert.ok(/data-reduce/.test(css), 'режим «меньше движения» не подключён к CSS');
  assert.ok(/data-density/.test(css), 'плотность не подключена к CSS');
});

await test('темы: контраст текста не ниже 3.5 : 1', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css/app.css'), 'utf8');
  const lum = (hex) => {
    const h = hex.replace('#', '').trim();
    const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)];
    const [hi, lo] = x > y ? [x, y] : [y, x];
    return (hi + 0.05) / (lo + 0.05);
  };
  const themes = {};
  for (const m of css.matchAll(/\[data-theme="(ember|parchment|obsidian)"\]\s*\{([^}]*)\}/g)) {
    const vars = {};
    for (const v of m[2].matchAll(/--([\w-]+):\s*([^;]+);/g)) vars[v[1]] = v[2].trim();
    themes[m[1]] = vars;
  }
  assert.equal(Object.keys(themes).length, 3, 'не все три темы найдены');
  for (const [name, v] of Object.entries(themes)) {
    assert.ok(v.panel && v.ink && v.muted && v.faint, `${name}: не хватает цветовых переменных`);
    assert.ok(ratio(v.ink, v.panel) >= 7, `${name}: основной текст ${ratio(v.ink, v.panel).toFixed(1)}`);
    assert.ok(ratio(v.muted, v.panel) >= 4.5, `${name}: вторичный текст ${ratio(v.muted, v.panel).toFixed(1)}`);
    assert.ok(ratio(v.faint, v.panel) >= 3.5, `${name}: подписи ${ratio(v.faint, v.panel).toFixed(1)}`);
  }
});

await test('manifest.json — валидный JSON с иконками', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.ok(m.name && m.short_name);
  assert.ok(Array.isArray(m.icons) && m.icons.length >= 2);
  for (const ic of m.icons) assert.ok(fs.existsSync(path.join(ROOT, ic.src)), 'нет иконки ' + ic.src);
});

// ------------------------------------------------------------
await test('тема: своя ширина меню, цвет и подложка применяются', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/features/settings.js'), 'utf8');
  assert.match(src, /railWidth/, 'нет настройки ширины меню');
  assert.match(src, /bgImage/, 'нет настройки подложки');
  assert.match(src, /--bg-art/, 'подложка не попадает в CSS-переменную');
  const css = fs.readFileSync(path.join(ROOT, 'css/app.css'), 'utf8');
  assert.match(css, /--bg-art:\s*none/, 'нет переменной подложки в CSS');
});

await test('портреты: эмблема с символом класса вместо «лица из шариков»', async () => {
  const { portraitDataURL } = await import(moduleUrl('js/core/fx.js'));
  const svg = decodeURIComponent(portraitDataURL('Каэль Тень').split(',')[1]);
  assert.match(svg, /<path d="M80 26c14/, 'нет щита-основы');
  assert.match(svg, /<g stroke=/, 'нет символа класса');
  assert.ok(!/ellipse cx="68" cy="73"/.test(svg), 'остались глазные «шарики» старого портрета');
  // разные имена — разные цвета
  const a = portraitDataURL('Гром');
  const b = portraitDataURL('Лира');
  assert.notEqual(a, b, 'портреты не отличаются');
});

await test('переименование: приложение снова EmberKeeper, старое имя только в миграции', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /<title>EmberKeeper/, 'заголовок не EmberKeeper');
  assert.match(html, /EmberKeeper — рабочий стол мастера/);
  const db = fs.readFileSync(path.join(ROOT, 'js/core/db.js'), 'utf8');
  assert.match(db, /DB_NAME_OLD = 'emberforge'/, 'нет миграции со старого имени базы');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'emberkeeper');
});

await test('интерфейс не может «потемнеть»: нет стеклянных слоёв поверх окна', () => {
  const files = ['css/app.css', 'css/views.css', 'css/player-app.css'];
  for (const f of files) {
    const css = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const bad = [...css.matchAll(/([^\n]*backdrop-filter[^\n]*)/g)].map((m) => m[1].trim());
    assert.equal(bad.length, 0, `${f}: остались слои со стеклом — ${bad[0] || ''}`);
  }
  const app = fs.readFileSync(path.join(ROOT, 'css/app.css'), 'utf8');
  // шапка и панели должны быть непрозрачными
  assert.match(app, /\.header \{[^}]*background: var\(--bg-2\)/, 'шапка должна иметь плотный фон');
  // и текст достаточно контрастным
  assert.match(app, /--ink: #fbf3e6/, 'основной текст должен быть светлее');
});

await test('«тёмный экран»: у html нет прозрачности, кнопки не берут фон браузера', () => {
  const files = ['css/app.css', 'css/views.css', 'css/player-app.css'];
  for (const f of files) {
    const css = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
    // разбираем простые правила и ищем селекторы, накрывающие html целиком
    for (const m of noComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const sels = m[1].split(',').map((x) => x.trim().replace(/\s+/g, ' '));
      const body = m[2];
      const targetsHtml = sels.includes('html') || sels.includes('body');
      if (!targetsHtml) continue;
      const op = body.match(/(?:^|;)\s*opacity\s*:\s*([\d.]+)/i);
      assert.ok(!op || Number(op[1]) >= 1,
        `${f}: прозрачность ${op?.[1]} на ${sels.includes('html') ? 'html' : 'body'} — ${m[1].trim().slice(0, 60)}`);
    }
  }
  const app = fs.readFileSync(path.join(ROOT, 'css/app.css'), 'utf8');
  // кнопки без класса не должны рисоваться светлой заливкой браузера
  assert.match(app, /button \{[^}]*background: none/, 'у «голых» кнопок остаётся фон браузера');
  // тёмные системные формы
  assert.match(app, /color-scheme: dark/, 'нет тёмной схемы для полей и прокрутки');
});

await test('цвета в настройках задаются явно, а не полоской', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/features/settings.js'), 'utf8');
  assert.match(src, /Сбросить/, 'у цветов нет кнопки сброса');
  assert.match(src, /По теме/, 'у акцента нет сброса к теме');
  assert.ok(!/type: 'color', class: 'input', value: settings\.accent/.test(src), 'акцент остался узкой полоской');
});

await test('обновлятор: версии сравниваются правильно', async () => {
  const up = await import(moduleUrl('js/core/updater.js'));
  assert.ok(up.compareVersions('1.10.10', '1.10.9') > 0, '1.10.10 должна быть новее 1.10.9');
  assert.ok(up.compareVersions('1.9', '1.10') < 0, '1.9 должна быть старше 1.10');
  assert.equal(up.compareVersions('emberkeeper-v1.10.2', '1.10.2'), 0, 'тег релиза = версия приложения');
  assert.equal(up.isNewer('1.10.2', '1.10.2'), false, 'та же версия не новая');
  assert.equal(up.isNewer('1.11.0', '1.10.2'), true, '1.11.0 новее');
  assert.equal(up.humanSize(139800000), '133.3 МБ');
});

await test('обновлятор: в браузере установка запрещена, в окне — через свой сервер', async () => {
  const up = await import(moduleUrl('js/core/updater.js'));
  // контекст без сервера: fetch упадёт → браузерный режим
  up.resetContext();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('offline'); };
  const ctx = await up.appContext();
  globalThis.fetch = realFetch;
  assert.equal(ctx.host, false);
  const r = await up.installUpdate({ downloadUrl: 'https://github.com/x/y.exe', latest: '1.11.0' });
  assert.equal(r.ok, false, 'в браузере установка не начинается');
  assert.match(r.error, /настольн|вручную/i);
});

await test('обновлятор: берёт прямой адрес установщика, а не API-ссылку', async () => {
  const up = await import(moduleUrl('js/core/updater.js'));
  const realFetch = globalThis.fetch;
  const store = new Map();
  const realLS = globalThis.localStorage;
  globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  globalThis.window = { __emberVersion: '1.11.0' };
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      tag_name: 'emberkeeper-v1.12.0',
      html_url: 'https://github.com/S0AR1NDragon/EmberKeeper/releases/tag/emberkeeper-v1.12.0',
      assets: [
        { name: 'EmberKeeper-1.12.0-Electron-Setup-x64.exe', url: 'https://api.github.com/x/electron', browser_download_url: 'https://github.com/e.exe', size: 9e7 },
        { name: 'EmberKeeper-1.12.0-Setup-x64.exe', url: 'https://api.github.com/x/setup', browser_download_url: 'https://github.com/S0AR1NDragon/EmberKeeper/releases/download/emberkeeper-v1.12.0/EmberKeeper-1.12.0-Setup-x64.exe', size: 140e6 },
      ],
    }),
  });
  const info = await up.checkForUpdate({ force: true });
  globalThis.fetch = realFetch;
  if (realLS === undefined) delete globalThis.localStorage; else globalThis.localStorage = realLS;
  assert.equal(info.latest, '1.12.0');
  assert.equal(info.newer, true);
  assert.match(info.downloadUrl, /releases\/download\/emberkeeper-v1\.12\.0\/.*Setup-x64\.exe$/, 'ссылка должна вести на файл, а не в API');
  assert.equal(/Electron/.test(info.assetName || info.downloadUrl), false, 'Electron-сборка не должна выбираться');
  assert.equal(up.humanSize(info.sizeBytes), '133.5 МБ');
});

await test('самодиагностика яркости: находит и снимает «пелену» и прозрачность', async () => {
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM(`<!doctype html><html><body><div class="rail"></div></body></html>`, { url: 'http://x/' });
  const prevWindow = globalThis.window, prevDoc = globalThis.document;
  const prevGCS = globalThis.getComputedStyle, prevW = globalThis.innerWidth, prevH = globalThis.innerHeight;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.innerWidth = 1280; globalThis.innerHeight = 800;

  const doc = dom.window.document;
  doc.documentElement.style.opacity = '0.18';
  const veil = doc.createElement('div');
  veil.style.cssText = 'position:fixed;inset:0;background:rgba(6,4,3,0.72);pointer-events:none;z-index:9998';
  doc.body.append(veil);

  const realGcs = dom.window.getComputedStyle.bind(dom.window);
  globalThis.getComputedStyle = (n) => {
    const cs = realGcs(n);
    if (n === doc.documentElement) return { ...cs, opacity: '0.18', filter: 'none', getPropertyValue: () => '' };
    if (n === veil) return { ...cs, position: 'fixed', pointerEvents: 'none', zIndex: '9998', backgroundColor: 'rgba(6, 4, 3, 0.72)' };
    return cs;
  };
  dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 1280, height: 800, top: 0, left: 0 });

  const dim = await import(moduleUrl('js/core/dim.js') + '?t=' + Date.now());
  const d = dim.dimDiagnostics();
  assert.ok(d.fixes.some(f => /html\.opacity/.test(f)), 'прозрачность html не найдена');
  assert.ok(d.fixes.some(f => /слой поверх/.test(f)), 'полноэкранный слой не найден');

  dim.reportDim(d);
  assert.equal(doc.documentElement.style.opacity, '1', 'прозрачность html не снята');
  assert.equal(veil.style.display, 'none', 'пелена не убрана');
  assert.ok(doc.querySelector('.dim-report'), 'пользователю не показали причину');

  globalThis.window = prevWindow; globalThis.document = prevDoc;
  globalThis.getComputedStyle = prevGCS;
  globalThis.innerWidth = prevW; globalThis.innerHeight = prevH;
});

await test('обновление не «залипает»: старый CSS не остаётся после переустановки', () => {
  const main = fs.readFileSync(path.join(ROOT, 'js/main.js'), 'utf8');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  // разрегистрированный service worker перезагружает страницу при смене версии
  assert.match(main, /controllerchange/, 'нет перезагрузки после смены service worker');
  assert.doesNotMatch(main, /sessionStorage\.getItem\('emberkeeper\.swReload'\)/, 'каждое следующее обновление должно перезагружать страницу');
  assert.match(sw, /caches\.open\(SHELL\)\)\.match\(req/, 'предзагруженные изображения доступны офлайн');
  assert.match(main, /skip-waiting/, 'новый service worker не вступает в силу сразу');
  assert.match(main, /reg\.update/, 'sw.js не проверяется на обновление');
  // стили и скрипты берутся из сети раньше, чем из кэша
  const block = sw.slice(sw.indexOf('// скрипты и стили'));
  assert.match(block, /\(await net\) \|\| hit/, 'CSS/JS отдаются из старого кэша вперёд сети');
});

await test('сборка: файл sha256 публикуется рядом с установщиком', () => {
  const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/build-installers.yml'), 'utf8');
  assert.match(wf, /Setup-x64\.sha256/, 'sha256-файл не попадает в артефакт или релиз');
  assert.equal(wf.split('\n').some(l => /artifacts\/EmberKeeper-Setup-x64\/\*\.sha256/.test(l)), true,
    'релиз не берёт sha256-файл');
  // содержимое: 64 hex-символа, два пробела, имя файла — формат sha256sum
  const sample = 'a'.repeat(64) + '  EmberKeeper-1.11.0-Setup-x64.exe';
  assert.match(sample, /^[a-f0-9]{64}\s{2}EmberKeeper-/);
});

await test('обновлятор: контрольная сумма читается из файла релиза и уходит на сервер', async () => {
  const up = await import(moduleUrl('js/core/updater.js'));
  up.resetContext();
  const hash = 'a'.repeat(64);
  assert.equal(up.parseChecksum(`  ${hash}  EmberKeeper-1.11.0-Setup-x64.exe\n`), hash, 'сумма в формате sha256sum');
  assert.equal(up.parseChecksum('мусор'), '', 'мусор не должен считаться суммой');

  // установка: sha256Url с релиза → тело запроса содержит сумму
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.window = { __emberVersion: '1.11.0' };
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), body: opts.body });
    if (String(url) === 'api/context') return { ok: true, json: async () => ({ host: true, canUpdate: true }) };
    if (String(url).endsWith('.sha256')) return { ok: true, text: async () => `${hash}  EmberKeeper-1.11.0-Setup-x64.exe` };
    if (String(url) === 'api/update') return { ok: true, json: async () => ({ ok: true, started: true }) };
    return { ok: false, json: async () => ({}) };
  };
  const r = await up.installUpdate({
    downloadUrl: 'https://github.com/S0AR1NDragon/EmberKeeper/releases/download/emberkeeper-v1.12.0/EmberKeeper-1.12.0-Setup-x64.exe',
    sha256Url: 'https://github.com/S0AR1NDragon/EmberKeeper/releases/download/emberkeeper-v1.12.0/EmberKeeper-1.12.0-Setup-x64.sha256',
    latest: '1.12.0',
  });
  globalThis.fetch = realFetch;
  assert.equal(r.ok, true, 'установка должна запуститься: ' + r.error);
  const sent = JSON.parse(calls.find(c => c.url === 'api/update').body);
  assert.equal(sent.sha256, hash, 'сервер должен получить сумму для проверки файла');
  assert.equal(sent.version, '1.12.0');
});

await test('обновление: уход сервера не выглядит как падение', () => {
  const server = fs.readFileSync(path.join(ROOT, 'server.mjs'), 'utf8');
  const launcher = fs.readFileSync(path.join(ROOT, 'packaging/launcher/Program.cs'), 'utf8');
  // сервер оставляет метку перед выходом на обновление
  assert.match(server, /--stop-flag/, 'сервер не принимает файл-метку');
  assert.match(server, /writeFileSync\(STOP_FLAG/, 'сервер не ставит метку перед выходом');
  // оболочка по метке закрывает окно и не показывает «сервер упал»
  assert.match(launcher, /UpdateInProgress\(\)/, 'лаунчер не отличает обновление от падения');
  assert.match(launcher, /WatchServer/, 'лаунчер не следит за остановкой сервера');
});

await test('модули обновления входят в офлайн-оболочку', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  for (const f of ['./js/core/updater.js', './js/features/updater-ui.js']) {
    assert.equal(sw.includes(f), true, 'нет в оболочке: ' + f);
  }
});

await test('обновление: путь от клика до перезапуска нигде не рвётся', () => {
  const main = fs.readFileSync(path.join(ROOT, 'js/main.js'), 'utf8');
  const server = fs.readFileSync(path.join(ROOT, 'server.mjs'), 'utf8');
  const launcher = fs.readFileSync(path.join(ROOT, 'packaging/launcher/Program.cs'), 'utf8');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

  // 1. в интерфейсе есть и тихая проверка при старте, и ручная кнопка
  const updUi = fs.readFileSync(path.join(ROOT, 'js/features/updater-ui.js'), 'utf8');
  assert.match(main, /updater-ui\.js/, 'main.js не подключает окно обновления');
  assert.match(main, /startAutoUpdates\(\)/, 'нет запуска автоматической проверки');
  assert.match(updUi, /autoCheck\(\)/, 'нет проверки обновлений при запуске');
  assert.match(updUi, /checkForUpdate\(\)/, 'окно не проверяет релиз');
  assert.match(updUi, /installUpdate\(/, 'окно не запускает установку');
  // 2. сервер запускает именно лаунчер с флагом, который тот понимает
  assert.match(server, /--apply-update/, 'сервер не передаёт флаг обновления');
  assert.match(launcher, /--apply-update/, 'лаунчер не понимает флаг обновления');
  assert.match(launcher, /Arg\("--update-sha256"\)/, 'лаунчер не читает контрольную сумму');
  // 3. лаунчер качает, проверяет, ставит и пере-запускает
  assert.match(launcher, /HashData/, 'нет проверки sha256');
  assert.match(launcher, /\/silent \/launch/, 'установщик ставится не тихо или не запускает приложение');
  // 4. оболочка офлайна знает про новый модуль
  assert.match(sw, /js\/core\/updater\.js/, 'updater.js не попал в кэш оболочки');
});

await test('сервер: команда обновления только из окна на этой машине и только для нашего релиза', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server.mjs'), 'utf8');
  // проверка «свой»: режим --host + запрос с этого компьютера (127.0.0.1/localhost/[::1])
  assert.match(src, /!HOST_MODE \|\| !isLocalRequest\(req\)/, 'режим хоста и локальность не проверяются');
  assert.match(src, /function isLocalRequest/, 'нет функции проверки локального запроса');
  assert.match(src, /LOOPBACK/, 'нет шаблона петлевого адреса');
  assert.match(src, /официального релиза/, 'нет проверки, что релиз наш');
  assert.match(src, /--apply-update/, 'обновлятор не запускается');
  assert.match(src, /\/api\/context/, 'нет эндпоинта контекста');
  // секрета в заголовке быть не должно: страница его не знает, из-за этого
  // установка из приложения всегда отвечала «доступно только в приложении»
  assert.doesNotMatch(src, /x-host-token/, 'вернулась проверка заголовка, который клиент не может передать');
  assert.doesNotMatch(src, /HOST_TOKEN/, 'секрет окна больше не нужен серверу');
});

await test('сервер: установка с этой машины проходит, из локальной сети — нет', () => {
  // проверяем саму логику проверки, а не только наличие строк
  const src = fs.readFileSync(path.join(ROOT, 'server.mjs'), 'utf8');
  const all = src.slice(src.indexOf('const LOOPBACK'), src.indexOf('// ---------------- статика ----------------'));
  const loopback = all.slice(0, all.indexOf('\n'));                 // строка с регулярным выражением
  const fnBody = all.slice(all.indexOf('function isLocalRequest'));
  const fn = new Function('req', loopback + '\n' + fnBody + '\nreturn isLocalRequest(req);');
  const ok = (host, origin = '', remote = '127.0.0.1') =>
    fn({ headers: { host, origin }, socket: { remoteAddress: remote } });
  assert.equal(ok('127.0.0.1:8080', 'http://127.0.0.1:8080'), true, 'окно приложения');
  assert.equal(ok('localhost:8080'), true, 'localhost без Origin');
  assert.equal(ok('127.0.0.1:8080', 'https://evil.example'), false, 'чужой сайт в браузере');
  assert.equal(ok('192.168.1.50:8080', 'http://192.168.1.50:8080'), false, 'телефон в локальной сети');
  assert.equal(ok('127.0.0.1:8080', '', '192.168.1.50'), false, 'запрос из сети на петлевой адрес');
});

// ------------------------------------------------------------
// Зрение на карте: круг со стенами и «краешек» у границы
// ------------------------------------------------------------
const mapMod = await import(moduleUrl('js/features/map.js'));

await test('зрение: без стен видно ровно до радиуса, дальше — нет', () => {
  const src = { x: 5, y: 5, radius: 6, segs: [] };
  assert.equal(mapMod.seesPoint(src, 10.9, 5), true, 'внутри радиуса');
  assert.equal(mapMod.seesPoint(src, 11.2, 5), false, 'за радиусом');
  assert.equal(mapMod.seesPoint(src, 5, 11.2), false, 'за радиусом по вертикали');
  assert.equal(mapMod.seesPoint(src, 5, 5), true, 'сам наблюдатель');
});

await test('зрение: стена перекрывает, обход — нет', () => {
  const walls = [{ x1: 7, y1: 0, x2: 7, y2: 10, kind: 'wall' }];
  const src = { x: 5, y: 5, radius: 6, segs: mapMod.visionSegments(walls) };
  assert.equal(mapMod.seesPoint(src, 6.2, 5.5), true, 'перед стеной');
  assert.equal(mapMod.seesPoint(src, 8.2, 5.5), false, 'за стеной');
  assert.equal(mapMod.seesPoint(src, 5, 9), true, 'в обход, сбоку');
});

await test('зрение: открытая дверь не мешает, закрытая — да', () => {
  const open = [{ x1: 7, y1: 0, x2: 7, y2: 10, kind: 'door', open: true }];
  const shut = [{ x1: 7, y1: 0, x2: 7, y2: 10, kind: 'door', open: false }];
  const src = (walls) => ({ x: 5, y: 5, radius: 6, segs: mapMod.visionSegments(walls) });
  assert.equal(mapMod.seesPoint(src(open), 8, 5.5), true, 'дверь открыта');
  assert.equal(mapMod.seesPoint(src(shut), 8, 5.5), false, 'дверь закрыта');
});

await test('зрение: у края токен виден «краешком», за краем — совсем нет', () => {
  const sight = [{ id: 's', x: 5.5, y: 5.5, radius: 6, segs: [] }];
  const whole = mapMod.sightCoverage({ x: 5, y: 5, cells: 1 }, sight);
  const edge = mapMod.sightCoverage({ x: 10.8, y: 5, cells: 1 }, sight);
  const out = mapMod.sightCoverage({ x: 11.6, y: 5, cells: 1 }, sight);
  assert.equal(whole.covered, 1, 'целиком');
  assert.ok(edge.covered > 0 && edge.covered < 1, 'краешек: ' + edge.covered);
  assert.equal(out.any, false, 'вне зрения');
});

await test('зрение: маленькие токены проверяются по своему фактическому центру', () => {
  for(const cells of [.25,.5]) {
    const t={x:4+(1-cells)/2,y:3+(1-cells)/2,cells};
    const coverage=mapMod.sightCoverage(t,[],(x,y)=>Math.abs(x-4.5)<.3&&Math.abs(y-3.5)<.3);
    assert.equal(coverage.covered,1,`размер ${cells} полностью внутри обзора`);
  }
});

await test('зрение: скрытый токен не становится наблюдателем', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/features/map.js'), 'utf8');
  const fn = src.slice(src.indexOf('function sightPolygons'), src.indexOf('function sightToScreen'));
  assert.match(fn, /t\.hidden \|\| t\.dead/, 'наблюдатели пропускают скрытых и мёртвых');
});

await test('карта: изображения привязанных героев и НПС с приоритетом своего токена', async () => {
  const { linkedTokenImage } = await import('../js/core/token-art.js');
  const { applyDemoMapPortraits } = await import('../js/core/store.js');
  const campaign = { heroes: [{ id: 'h', portrait: 'hero-art', tokenImage: '' }], npcs: [{ id: 'n', portrait: 'npc-art' }] };
  assert.equal(linkedTokenImage({ type: 'player', refId: 'h' }, campaign), 'hero-art');
  assert.equal(linkedTokenImage({ type: 'npc', refId: 'n' }, campaign), 'npc-art');
  assert.equal(linkedTokenImage({ type: 'npc', refId: 'n', image: 'custom-token' }, campaign), 'custom-token');
  campaign.heroes[0].tokenImage = 'hero-token';
  assert.equal(linkedTokenImage({ type: 'player', refId: 'h' }, campaign), 'hero-token');
  assert.equal(linkedTokenImage({ type: 'mob', refId: 'h' }, campaign), '');
  const demo = { id: 'demo', meta: {}, maps: [{ tokens: [{ type: 'mob', name: 'Скелет-страж' }, { type: 'mob', name: 'Гигантская крыса', image: 'custom' }] }] };
  assert.equal(applyDemoMapPortraits(demo), true);
  assert.equal(demo.maps[0].tokens[0].image, 'assets/img/bestiary/undead.jpg');
  assert.equal(demo.maps[0].tokens[1].image, 'custom');
  demo.maps[0].tokens[0].image = '';
  assert.equal(applyDemoMapPortraits(demo), false);
  assert.equal(demo.maps[0].tokens[0].image, '');
});

await test('карта: роли задают форму и рамка рисуется многослойно', async () => {
  const { tokenRole, tokenShape, tokenPath, tokenFrame } = await import('../js/core/token-art.js');
  assert.equal(tokenShape({ type: 'player' }), 'hexagon');
  assert.equal(tokenShape({ type: 'mob' }), 'circle');
  assert.equal(tokenShape({ type: 'npc' }), 'octagon');
  assert.equal(tokenShape({ role: 'ally', type: 'mob' }), 'octagon');
  assert.equal(tokenShape({ role: 'object', type: 'mob' }), 'square');
  assert.equal(tokenRole({ role: 'invalid', type: 'npc' }), 'neutral');
  const calls = [];
  const ctx = { beginPath() {}, closePath() {}, moveTo() { calls.push('vertex'); }, lineTo() { calls.push('vertex'); }, arc() { calls.push('arc'); }, save() {}, restore() {}, stroke() { calls.push('stroke'); }, fill() { calls.push('fill'); }, createLinearGradient() { return { addColorStop() {} }; } };
  tokenPath(ctx, 'hexagon', 10, 10, 8); assert.equal(calls.filter(c => c === 'vertex').length, 6);
  calls.length = 0; tokenPath(ctx, 'octagon', 10, 10, 8); assert.equal(calls.length, 8);
  calls.length = 0; tokenPath(ctx, 'square', 10, 10, 8); assert.equal(calls.length, 4);
  calls.length = 0; tokenFrame(ctx, 'circle', 10, 10, 8, '#7b9dd4'); assert.ok(calls.filter(c => c === 'stroke').length >= 5);
  calls.length = 0; tokenFrame(ctx, 'hexagon', 50, 50, 30, '#7b9dd4'); assert.equal(calls.filter(c => c === 'fill').length, 12);
});

await test('особые рамки: только для нужной формы и доступны офлайн', async () => {
  const { SPECIAL_FRAMES, specialFrameOptions, drawSpecialFrame } = await import('../js/core/token-art.js');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  for (const f of SPECIAL_FRAMES.filter(f => f.shape)) {
    const file = `assets/img/frames/${f.value}.png`;
    assert.ok(fs.existsSync(path.join(ROOT, file)));
    assert.ok(sw.includes(`'./${file}'`));
  }
  assert.ok(specialFrameOptions({ type: 'mob' }).some(f => f.value === 'boss-dragon'));
  assert.ok(specialFrameOptions({ type: 'npc' }).some(f => f.value === 'npc-royal'));
  assert.equal(specialFrameOptions({ role: 'enemy' }).filter(f => f.shape).length, 12);
  assert.equal(specialFrameOptions({ role: 'ally' }).filter(f => f.shape).length, 12);
  assert.ok(specialFrameOptions({ role: 'ally' }).some(f => f.value === 'ally-forest'));
  assert.ok(specialFrameOptions({ role: 'enemy' }).some(f => f.value === 'boss-infernal'));
  assert.ok(!specialFrameOptions({ role: 'ally' }).some(f => f.value === 'boss-infernal'));
  assert.equal(specialFrameOptions({ type: 'player' }).length, 1);
  const { specialFramePortraitRadius, specialFrameVisualScale, REMAINS_STYLES, remainsStyle, remainsRotation, remainsFlip } = await import('../js/core/token-art.js');
  for (const f of SPECIAL_FRAMES.filter(f => f.shape)) {
    const t = { role: f.shape === 'circle' ? 'enemy' : 'ally', specialFrame: f.value };
    const radius = specialFramePortraitRadius(t, 40);
    assert.ok(radius >= 28.799 * specialFrameVisualScale(t) && radius <= 40 * specialFrameVisualScale(t), `${f.value}: портрет должен соответствовать отверстию рамки`);
  }
  assert.equal(specialFramePortraitRadius({ type: 'mob' }, 40), 40);
  assert.equal(specialFramePortraitRadius({ role: 'enemy', specialFrame: 'boss-dragon' }, 40), specialFramePortraitRadius({ role: 'enemy', specialFrame: 'boss-glacier' }, 40));
  const beforeImage = globalThis.Image;
  try {
    globalThis.Image = class { set src(value) { this.url = value; this.onload(); } };
    for (const f of SPECIAL_FRAMES.filter(f => f.shape)) {
      let rectangle;
      const ctx = { drawImage(...args) { rectangle = args.slice(1); } };
      const token = { role: f.shape === 'circle' ? 'enemy' : 'ally', specialFrame: f.value };
      assert.equal(drawSpecialFrame(ctx, token, 80, 80, 40), true);
      const size=82*specialFrameVisualScale(token);
      assert.deepEqual(rectangle.map(n => Math.round(n * 1000) / 1000), [80-size/2,80-size/2,size,size].map(n=>Math.round(n*1000)/1000), f.value);
    }
  } finally { if (beforeImage === undefined) delete globalThis.Image; else globalThis.Image = beforeImage; }

  assert.equal(remainsStyle({ id: 'x', cells: 1 }).group, 'medium');
  assert.equal(remainsStyle({ id: 'x', cells: 2 }).group, 'large');
  assert.equal(remainsStyle({ id: 'x', cells: 3 }).group, 'huge');
  assert.equal(remainsStyle({ id: 'x', cells: 1, remainsStyle: 'remains-titan-1' }).group, 'huge');
  assert.equal(remainsStyle({ id: 'x', cells: 2 }).value, remainsStyle({ id: 'x', cells: 2 }).value);
  assert.equal(remainsRotation({ id: 'x' }), remainsRotation({ id: 'x' }));
  assert.equal(remainsRotation({ id: 'x', remainsRotation: 0 }), 0);
  assert.equal(remainsRotation({ id: 'x', remainsRotation: 135 }), 135);
  assert.ok(new Set(Array.from({ length: 20 }, (_, i) => remainsRotation({ id: `token-${i}` }))).size > 1);
  assert.equal(remainsFlip({ id: 'x' }), remainsFlip({ id: 'x' }));
  for (const flip of ['none', 'horizontal', 'vertical', 'both']) assert.equal(remainsFlip({ id: 'x', remainsFlip: flip }), flip);
  assert.ok(new Set(Array.from({ length: 50 }, (_, i) => remainsFlip({ id: `token-${i}` }))).size > 1);
  assert.equal(remainsFlip({ id: 'x', remainsFlip: 'bad' }), remainsFlip({ id: 'x' }));
  for (const entry of REMAINS_STYLES) {
    assert.ok(fs.existsSync(path.join(ROOT, `assets/img/props/${entry.value}.png`)));
    assert.ok(sw.includes(`'./assets/img/props/${entry.value}.png'`));
  }

  let draws = 0; drawSpecialFrame({ drawImage() { draws++; } }, { type: 'player', specialFrame: 'boss-dragon' }, 0, 0, 30);
  assert.equal(draws, 0, 'чужая форма не показывает рамку');
});

await test('рамки и иллюстрированные ауры: ресурсы, анимация и загрузка', async () => {
  const { FRAME_STYLES, AURA_STYLES, AURA_IMAGES, AURA_LAYERS, AURA_GROUNDS, AURA_COLORS, tokenFrame, drawTokenAura, auraMotion, auraSuggestedColor } = await import('../js/core/token-art.js');
  assert.deepEqual(FRAME_STYLES.map(x => x.value), ['metal', 'solid', 'wood', 'stone', 'crystal']);
  assert.ok(['darkness', 'tentacles', 'fire', 'mist', 'fill', 'bubble', 'barrier'].every(id => AURA_STYLES.some(x => x.value === id)));
  assert.equal(auraSuggestedColor('magic', '#70a3a2', 'fire'), '#f07522');
  assert.equal(auraSuggestedColor('magic', '#123456', 'fire'), '#123456');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  for (const [kind, id] of Object.entries(AURA_GROUNDS)) {
    assert.ok(fs.existsSync(path.join(ROOT, AURA_IMAGES[id])), kind);
    assert.ok(sw.includes(`'./${AURA_IMAGES[id]}'`), kind);
  }
  assert.equal(new Set(Object.values(AURA_GROUNDS)).size, Object.keys(AURA_GROUNDS).length);
  assert.ok(AURA_LAYERS.bubble[0].alpha >= .9 && AURA_LAYERS.barrier[0].alpha >= .85);
  assert.ok(AURA_LAYERS.bubble[0].scale > 1, 'край пузыря совмещён с радиусом');
  for (const style of AURA_STYLES) {
    assert.ok(style.value === 'fill' || AURA_LAYERS[style.value].length >= 2);
    for (const layer of AURA_LAYERS[style.value]) {
      assert.ok(fs.existsSync(path.join(ROOT, AURA_IMAGES[layer.id])));
      assert.ok(sw.includes(`'./${AURA_IMAGES[layer.id]}'`));
    }
    assert.notDeepEqual(auraMotion(0, style.value), auraMotion(800, style.value));
  }
  let ops = [];
  const ctx = new Proxy({}, { get: (_, key) => key === 'createLinearGradient' || key === 'createRadialGradient'
    ? () => ({ addColorStop() {} }) : (...args) => { if (key === 'drawImage') ops.push(args); }, set: () => true });
  for (const style of FRAME_STYLES) for (const shape of ['circle', 'hexagon', 'octagon', 'square']) tokenFrame(ctx, shape, 60, 60, 30, '#5588aa', style.value);
  const oldImage = globalThis.Image;
  try {
    globalThis.Image = class { constructor() { this.width = this.naturalWidth = 640; this.height = this.naturalHeight = 640; } set src(value) { this.url = value; queueMicrotask(() => this.onload()); } };
    let loaded = false;
    drawTokenAura(ctx, 80, 80, 60, 'fire', AURA_COLORS.fire, 0, () => { loaded = true; });
    await Promise.resolve();
    assert.ok(loaded);
    drawTokenAura(ctx, 80, 80, 60, 'fire', AURA_COLORS.fire, 800);
    assert.ok(ops.some(args => args[0].url === AURA_IMAGES[AURA_GROUNDS.fire]), 'рисуется детализированная подложка');
    assert.ok(ops.some(args => args[0].url === AURA_IMAGES.fire), 'рисуется иллюстрация, а не только контур');
    assert.ok(ops.some(args => args[0].url === AURA_IMAGES['layer-fire']), 'рисуется отдельный слой огня');
    assert.equal(AURA_LAYERS.radiance.length, 3);
    assert.ok(auraMotion(800, 'radiance', 0).rotation * auraMotion(800, 'radiance', 1).rotation < 0);
    drawTokenAura(ctx, 80, 80, 60, 'tentacles', AURA_COLORS.tentacles, 0);
    await Promise.resolve(); ops = [];
    drawTokenAura(ctx, 80, 80, 60, 'tentacles', AURA_COLORS.tentacles, 0);
    const first = ops.filter(args => args.length === 9).map(args => args[5]);
    ops = []; drawTokenAura(ctx, 80, 80, 60, 'tentacles', AURA_COLORS.tentacles, 700);
    assert.ok(first.length >= 32, 'щупальца искажаются по полосам');
    assert.notDeepEqual(ops.filter(args => args.length === 9).map(args => args[5]), first);
    let dashes = 0, fills = 0;
    const outlineCtx = new Proxy({}, { get: (_, key) => key === 'createRadialGradient' ? () => ({ addColorStop() {} })
      : (...args) => { if (key === 'setLineDash' && args[0].length) dashes++; if (key === 'fill') fills++; }, set: () => true });
    drawTokenAura(outlineCtx, 80, 80, 60, 'fill', '#ff0033', 0, null, { dashed: true });
    assert.equal(dashes, 1); assert.ok(fills, 'заливка рисует всю область');
    for (const { value } of AURA_STYLES) {
      let clips = 0, outlineRadius = null;
      const freeCtx = new Proxy({}, { get: (_, key) => key === 'createRadialGradient' ? () => ({ addColorStop() {} })
        : (...args) => { if (key === 'clip') clips++; if (key === 'arc') outlineRadius = args[2]; }, set: () => true });
      drawTokenAura(freeCtx, 80, 80, 60, value, AURA_COLORS[value], 300, null, { dashed: true });
      assert.equal(clips, 0, `${value}: иллюстрация не обрезается по кругу`);
      assert.equal(outlineRadius, 58.5, `${value}: пунктир соответствует заданному радиусу`);
    }

    const alphas = [];
    const alphaCtx = new Proxy({}, { get: (_, key) => key === 'createRadialGradient' ? () => ({ addColorStop() {} })
      : () => {}, set: (_, key, value) => { if (key === 'globalAlpha') alphas.push(value); return true; } });
    drawTokenAura(alphaCtx, 80, 80, 60, 'fire', AURA_COLORS.fire, 0, null, { opacity: 0, dashOpacity: 0, dashed: true });
    assert.ok(alphas.length > 0 && alphas.every(v => v === 0), 'нулевая непрозрачность скрывает все слои и пунктир');
    alphas.length = 0;
    drawTokenAura(alphaCtx, 80, 80, 60, 'fire', AURA_COLORS.fire, 0, null, { opacity: 0, dashOpacity: .5, dashed: true });
    assert.ok(alphas.some(v => v === .475), 'пунктир виден независимо от прозрачности ауры');
    assert.ok(Math.abs(auraMotion(Date.now(), 'radiance', 1).rotation) <= Math.PI * 2, 'угол ограничен даже при текущем времени');
    // Сравниваем фактические команды отрисовки двух кадров каждого вида,
    // а не только расчёт скорости отдельного слоя.
    for (const { value } of AURA_STYLES) drawTokenAura(ctx, 80, 80, 60, value, AURA_COLORS[value], 0);
    await Promise.resolve();
    for (const { value } of AURA_STYLES) {
      const capture = time => {
        const commands = [];
        const c = new Proxy({}, {
          get: (_, key) => key === 'createRadialGradient' ? (...args) => { commands.push([key, ...args]); return { addColorStop() {} }; }
            : (...args) => { if (key === 'rotate' || key === 'arc') commands.push([key, ...args]); },
          set: (_, key, value) => { if (key === 'globalAlpha') commands.push([key, value]); return true; },
        });
        drawTokenAura(c, 80, 80, 60, value, AURA_COLORS[value], time);
        return commands;
      };
      assert.notDeepEqual(capture(0), capture(700), `${value}: кадры должны отличаться`);
    }

  } finally { if (oldImage === undefined) delete globalThis.Image; else globalThis.Image = oldImage; }
});

await test('анимация игрока ограничена видимой областью и нужной картой',async()=>{
  const old={window:globalThis.window,document:globalThis.document,ResizeObserver:globalThis.ResizeObserver,Image:globalThis.Image,getComputedStyle:globalThis.getComputedStyle,requestAnimationFrame:globalThis.requestAnimationFrame,cancelAnimationFrame:globalThis.cancelAnimationFrame};
  try {
    const ops=[],context=new Proxy({}, {get:(o,k)=>k==='createRadialGradient'||k==='createLinearGradient'?()=>({addColorStop(){}}):(...args)=>ops.push([k,...args]),set:()=>true});
    globalThis.window={devicePixelRatio:1};globalThis.document={documentElement:{},createElement:()=>({getContext:()=>context})};globalThis.ResizeObserver=class{observe(){} disconnect(){}};globalThis.Image=class{};globalThis.getComputedStyle=()=>({getPropertyValue:()=>''});globalThis.requestAnimationFrame=()=>1;globalThis.cancelAnimationFrame=()=>{};
    const canvas={getContext:()=>context,getBoundingClientRect:()=>({width:800,height:600})};
    const doc={id:'m1',cols:20,rows:20,gridSize:64,feetPerCell:5,fogOn:true,visionMode:false,fog:{'1,1':true},tokens:[],walls:[],props:[],templates:[],lights:[]};
    const {createMapRenderer}=await import('../js/features/map.js');const renderer=createMapRenderer(canvas,{doc,view:{zoom:1,ox:0,oy:0},asPlayer:true});
    const effect={mapId:'m1',kind:'action',effect:{source:{x:1,y:1},targets:[{x:1.5,y:1.5}],type:'fire'}};
    ops.length=0;assert.equal(renderer.playSharedEffect(effect),true);assert.ok(ops.some(op=>op[0]==='clip'&&op[1]==='nonzero'));
    assert.equal(renderer.playSharedEffect({...effect,mapId:'other'}),false);
    doc.tokens=[{id:'caster',x:1,y:1,cells:1}];doc.layers={tokens:false};
    const range={mapId:'m1',kind:'range',effect:{source:{x:1.5,y:1.5},range:5,tokenId:'caster'}};
    ops.length=0;assert.equal(renderer.playSharedEffect(range),true);
    assert.ok(ops.some(op=>op[0]==='clip'&&op[1]==='nonzero'));
    assert.ok(ops.some(op=>op[0]==='arc'&&op[3]===320),'дальность видна у открытого источника');
    doc.fog={};ops.length=0;renderer.paint();assert.ok(ops.some(op=>op[0]==='arc'&&op[3]===320) && ops.some(op=>op[0]==='clip'&&op[1]==='nonzero'),'окружность обрезана по видимой области даже при источнике в тумане');
    doc.fog={'1,1':true};doc.tokens[0].hidden=true;ops.length=0;renderer.paint();assert.ok(!ops.some(op=>op[0]==='arc'&&op[3]===320),'скрытый токен не раскрывается');
    doc.tokens[0].hidden=false;doc.tokens[0].x=2;ops.length=0;renderer.paint();assert.ok(!ops.some(op=>op[0]==='arc'&&op[3]===320),'старый центр не остаётся виден после движения');
    doc.tokens[0].x=1;ops.length=0;assert.equal(renderer.playSharedEffect({mapId:'m1',kind:'range-clear'}),true);assert.ok(!ops.some(op=>op[0]==='arc'&&op[3]===320));
    renderer.destroy();
  } finally {Object.assign(globalThis,old);}
});

await test('иллюстрации предметов: встроенные арты, замена и офлайн', async () => {
  const { PROP_ART, PROPS, propImageSrc } = await import('../js/core/fx.js');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  assert.equal(Object.keys(PROP_ART).length, 16);
  for (const id of ['rune', 'crystal', 'skeleton', 'portal', 'quest', 'note']) assert.ok(PROP_ART[id], id);
  assert.ok(fs.existsSync(path.join(ROOT, 'assets/img/props/remains.png')));
  assert.ok(sw.includes("'./assets/img/props/remains.png'"));
  for (const [id, src] of Object.entries(PROP_ART)) {
    assert.ok(PROPS[id]); assert.ok(fs.existsSync(path.join(ROOT, src)), id);
    assert.ok(sw.includes(`'./${src}'`), id);
    assert.equal(propImageSrc({ icon: id }), src);
  }
  assert.equal(propImageSrc({ icon: 'chest', image: 'data:image/png;base64,test' }), 'data:image/png;base64,test');
  assert.equal(propImageSrc({ icon: 'unknown' }), '');
});

await test('сеть: карта уходит игрокам, но без заметок мастера', async () => {
  const room = await import(moduleUrl('server-room.mjs'));
  const exposed = room.buildExposure({
    meta: { name: 'Тест' },
    maps: [{
      id: 'm1', name: 'Подземелье', cols: 20, rows: 14, gridSize: 40, feetPerCell: 5,
      fogOn: true, visionMode: true, playerLight: 27, walls: [{ x1: 1, y1: 1, x2: 5, y2: 1, kind: 'wall' }],
      fog: { '1,1': true }, explored: { '2,2': true },
      tokens: [{ id: 't1', name: 'Гоблин', type: 'npc', role: 'enemy', frameColor: '#123456', frameStyle: 'wood', specialFrame: 'boss-skull', remainsStyle: 'remains-titan-1', remainsFlip: 'horizontal', remainsRotation: 0, auraOn: true, auraAnimated: false, auraDashed: true, auraDashOpacity: 0, auraOpacity: 0, auraStyle: 'fire', auraColor: '#e45a11', auraFt: 15, x: 3, y: 3, cells: 1, hidden: false }, { id: 'secret', name: 'Тайный', type: 'npc', x: 4, y: 3, cells: 1, hidden: true, visionFt: 60 }],
      props: [{ id: 'p1', x: 1, y: 1 }, { id: 'p2', x: 2, y: 2, alwaysVisible: true, image: 'data:image/png;base64,custom', frameColor: '#abcdef', notes: 'тайна' }, { id: 'p3', hidden: true, alwaysVisible: true }],
      notes: 'секрет мастера',
      templates: [{ id: 'tm1', kind: 'circle', x: 2, y: 2, sizeFt: 20, hidden: false }],
    }],
    activeMapId: 'm1',
  });
  assert.equal(exposed.maps.length, 1, 'карта доехала до игроков');
  const m = exposed.maps[0];
  assert.equal(m.id, 'm1');
  assert.equal(m.visionMode, true);
  assert.equal(m.walls.length, 1, 'стены нужны — по ним считается зрение');
  assert.equal(m.fog['1,1'], true, 'открытое мастерителем видно');
  assert.equal(m.tokens.length, 1, 'токены доехали');
  assert.ok(!('notes' in m), 'заметки мастера не уходят');
  assert.equal(m.tokens[0].role, 'enemy');
  assert.equal(m.tokens[0].frameColor, '#123456');
  assert.equal(m.tokens[0].frameStyle, 'wood');
  assert.equal(m.tokens[0].specialFrame, 'boss-skull');
  assert.equal(m.tokens[0].remainsStyle, 'remains-titan-1');
  assert.equal(m.tokens[0].remainsRotation, 0);
  assert.equal(m.tokens[0].remainsFlip, 'horizontal');
  assert.equal(m.tokens[0].auraStyle, 'fire');
  assert.equal(m.tokens[0].auraColor, '#e45a11');
  assert.equal(m.tokens[0].auraFt, 15);
  assert.equal(m.tokens[0].auraOn, true);
  assert.equal(m.tokens[0].auraDashed, true);
  assert.equal(m.tokens[0].auraAnimated, false);
  assert.equal(room.buildExposure({ maps: [{ tokens: [{ id: 'old', auraOn: true }] }] }).maps[0].tokens[0].auraAnimated, true);
  assert.equal(m.tokens.find(t => t.id === 'secret')?.auraAnimated, undefined);
  assert.equal(m.tokens[0].auraOpacity, 0);
  assert.equal(m.tokens[0].auraDashOpacity, 0);
  assert.equal(m.props.find(p => p.id === 'p2')?.image, 'data:image/png;base64,custom');
  assert.equal(m.props.find(p => p.id === 'p2')?.notes, undefined);
  assert.equal(m.props.length, 1, 'передаются только явно открытые предметы');
  assert.equal(m.props[0].frameColor, '#abcdef');
  assert.ok(!('notes' in m.props[0]));
  assert.equal(exposed.activeMapId, 'm1');
});

await test('раскладка карты: лента — полоса над картой, а не колонка слева', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/features/map.js'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'css/views.css'), 'utf8');
  // ленту кладут в .map-page рядом с .map-stage, а не внутрь горизонтальной .map-stage
  assert.match(src, /page\.append\(ribbon, stage\)/, 'лента кладётся над картой');
  assert.doesNotMatch(src, /stage\.insertBefore\(ribbon/, 'лента не вставляется внутрь карты');
  // в CSS лента занимает всю ширину и не сжимается
  const rule = css.slice(css.indexOf('.map-ribbon {'), css.indexOf('.map-ribbon .rtools'));
  assert.match(rule, /width:\s*100%/, 'лента во всю ширину');
  assert.match(rule, /flex:\s*0 0 auto/, 'лента не сжимается');
  // холст не выталкивает панель за экран
  const wrapRule = css.slice(css.indexOf('.map-canvas-wrap {'), css.indexOf('.map-canvas-wrap canvas'));
  assert.match(wrapRule, /min-width:\s*0/, 'холст ужимается');
});

await test('карта «по размеру»: подгонка по обоим измерениям и повтор при ресайзе', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/features/map.js'), 'utf8');
  const fitFn = src.slice(src.indexOf('function fit()'), src.indexOf('function zoomAt'));
  assert.match(fitFn, /Math\.min\(zx, zy\)/, 'выбирается меньший масштаб: карта влезает целиком');
  assert.match(fitFn, /v\.fitted = true/, 'подгонка помечается');
  assert.match(src, /if \(v\.fitted\) fit\(\)/, 'при смене размера окна подгонка повторяется');
});

await test('фон карты масштабируется вместе с сеткой и сохраняет старые смещения', async () => {
  const old = { window: globalThis.window, document: globalThis.document, ResizeObserver: globalThis.ResizeObserver, Image: globalThis.Image, getComputedStyle: globalThis.getComputedStyle };
  try {
    globalThis.window = { devicePixelRatio: 1 };
    globalThis.document = { documentElement: {} };
    globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
    globalThis.ResizeObserver = class { observe() {} disconnect() {} };
    globalThis.Image = class {};
    const calls = [];
    const ctx = new Proxy({}, { get: (t, p) => p in t ? t[p] : (...args) => { if (p === 'drawImage') calls.push(args); }, set: (t, p, v) => (t[p] = v, true) });
    const canvas = { getContext: () => ctx, getBoundingClientRect: () => ({ width: 800, height: 600 }) };
    const doc = { cols: 20, rows: 20, gridSize: 64, bgCellPx: 40, bgOffsetX: 0.5, bgOffsetY: -1, gridVisible: false, layers: {}, tokens: [], walls: [], props: [], templates: [], lights: [] };
    const view = { zoom: 1, ox: 10, oy: 20 };
    const { createMapRenderer } = await import('../js/features/map.js');
    const renderer = createMapRenderer(canvas, { doc, view });
    renderer.state.bgImage = { width: 400, height: 200 };
    renderer.paint();
    assert.deepEqual(calls.at(-1).slice(1), [42, -44, 640, 320]);
    view.zoom = 2; renderer.paint();
    assert.deepEqual(calls.at(-1).slice(1), [74, -108, 1280, 640]);
    doc.bgCellPx = 0; doc.bgScale = 0.5; renderer.paint();
    assert.deepEqual(calls.at(-1).slice(1), [74, -108, 400, 200]);
    renderer.destroy();
  } finally { Object.assign(globalThis, old); }
});

await test('карта: неизменные стены и сетка кэшируются, а правки сразу перерисовываются', async () => {
  const old={window:globalThis.window,document:globalThis.document,ResizeObserver:globalThis.ResizeObserver,Image:globalThis.Image,getComputedStyle:globalThis.getComputedStyle};
  try {
    const ops=[];
    const context=label=>new Proxy({}, {get:(o,k)=>k==='createRadialGradient'||k==='createLinearGradient'?()=>({addColorStop(){}}):(...args)=>{if(label==='base')ops.push([k,...args]);},set:(o,k,v)=>(o[k]=v,true)});
    const main=context('main'),base=context('base');
    globalThis.window={devicePixelRatio:1};globalThis.document={documentElement:{},createElement:()=>({width:0,height:0,getContext:()=>base})};
    globalThis.ResizeObserver=class{observe(){} disconnect(){}};globalThis.Image=class{};globalThis.getComputedStyle=()=>({getPropertyValue:()=>''});
    const canvas={getContext:()=>main,getBoundingClientRect:()=>({width:800,height:600})};
    const doc={id:'cache',cols:10,rows:10,gridSize:64,feetPerCell:5,gridVisible:true,fogOn:false,layers:{},tokens:[],walls:[{x1:2,y1:1,x2:2,y2:4,kind:'door',open:false}],props:[],templates:[],lights:[]};
    const view={zoom:1,ox:0,oy:0};const {createMapRenderer}=await import('../js/features/map.js');const r=createMapRenderer(canvas,{doc,view,master:true});
    ops.length=0;r.paint();assert.equal(ops.length,0,'повторный кадр использует кэш');
    doc.walls[0].open=true;r.paint();assert.ok(ops.length>0,'дверь инвалидирует кэш');
    ops.length=0;doc.gridVisible=false;r.paint();assert.ok(ops.length>0,'переключение сетки инвалидирует кэш');
    ops.length=0;view.ox=30;r.paint();assert.ok(ops.length>0,'перемещение камеры инвалидирует кэш');
    ops.length=0;r.paint();assert.equal(ops.length,0,'последующие кадры снова используют кэш');
    r.destroy();
  } finally {Object.assign(globalThis,old);}
});

await test('туман мастера полупрозрачен, под всеми токенами и не меняет туман игроков', async () => {
  const old={window:globalThis.window,document:globalThis.document,ResizeObserver:globalThis.ResizeObserver,Image:globalThis.Image,getComputedStyle:globalThis.getComputedStyle};
  try {
    const mainOps=[],layerOps=[];let id=0;
    function context(ops) {return new Proxy({}, {get:(o,k)=>k in o?o[k]:k==='measureText'?()=>({width:20}):k==='createRadialGradient'||k==='createLinearGradient'?()=>({addColorStop(){}}):(...args)=>ops.push([k,...args]),set:(o,k,v)=>(o[k]=v,ops.push(['set',k,v]),true)});}
    const main=context(mainOps);
    globalThis.window={devicePixelRatio:1,matchMedia:()=>({matches:true})};
    globalThis.document={documentElement:{},createElement:()=>{const ops=[];layerOps.push(ops);const ctx=context(ops);return {id:++id,width:0,height:0,getContext:()=>ctx};}};
    globalThis.ResizeObserver=class{observe(){} disconnect(){}};globalThis.Image=class{};globalThis.getComputedStyle=()=>({getPropertyValue:()=>''});
    const canvas={getContext:()=>main,getBoundingClientRect:()=>({width:800,height:600})};
    const doc={id:'fog-master',cols:6,rows:4,gridSize:64,feetPerCell:5,gridVisible:false,fogOn:true,visionMode:false,fog:{'0,0':true},explored:{},layers:{},tokens:[{id:'secret',name:'Скрытый враг',type:'npc',hidden:true,x:4,y:1,cells:1}],walls:[],props:[],templates:[],lights:[]};
    const {createMapRenderer}=await import('../js/features/map.js');const r=createMapRenderer(canvas,{doc,view:{zoom:1,ox:0,oy:0},master:true});
    mainOps.length=0;r.paint();const tint=mainOps.findIndex(x=>x[0]==='set'&&x[1]==='globalAlpha'&&x[2]===0.45),token=mainOps.findIndex(x=>x[0]==='fillText'&&x[1]==='Скрытый враг');
    assert.ok(tint>=0&&token>tint,'полупрозрачный туман рисуется перед скрытым токеном мастера');
    doc.fogOn=false;mainOps.length=0;r.paint();assert.ok(!mainOps.some(x=>x[0]==='set'&&x[1]==='globalAlpha'&&x[2]===0.45),'нет тумана при выключенном режиме');
    doc.fogOn=true;doc.visionMode=true;doc.tokens.push({id:'hero',name:'Герой',type:'player',x:1,y:1,cells:1,visionFt:5});mainOps.length=0;r.paint();
    assert.ok(layerOps.some(ops=>ops.some(x=>x[0]==='set'&&x[1]==='globalCompositeOperation'&&x[2]==='destination-out')),'границы зрения вырезаны из отдельного слоя тумана');
    assert.ok(!mainOps.some(x=>x[0]==='set'&&x[1]==='globalCompositeOperation'&&x[2]==='destination-out'),'основной холст не вырезается');
    r.destroy();mainOps.length=0;const player=createMapRenderer(canvas,{doc,view:{zoom:1,ox:0,oy:0},asPlayer:true});mainOps.length=0;player.paint();
    assert.ok(!mainOps.some(x=>x[0]==='set'&&x[1]==='globalAlpha'&&x[2]===0.45),'прозрачность мастера не применяется игрокам');
    assert.ok(!mainOps.some(x=>x[0]==='fillText'&&x[1]==='Скрытый враг'),'скрытый токен не показан игрокам');player.destroy();
  } finally {Object.assign(globalThis,old);}
});

await test('зрение вырезается из слоя тумана, а не из карты; обычный герой видит на 30 футов', async () => {
  const old = { window: globalThis.window, document: globalThis.document, ResizeObserver: globalThis.ResizeObserver, Image: globalThis.Image, getComputedStyle: globalThis.getComputedStyle };
  try {
    const ops = { main: [], fog: [] };
    function context(name) {
      return new Proxy({}, {
        get(t, p) {
          if (p in t) return t[p];
          if (p === 'createRadialGradient') return () => ({ addColorStop() {} });
          return (...args) => { ops[name].push([p, ...args]); };
        },
        set(t, p, value) { t[p] = value; ops[name].push(['set', p, value]); return true; },
      });
    }
    const main = context('main'), fog = context('fog');
    const layer = { width: 0, height: 0, getContext: () => fog };
    globalThis.window = { devicePixelRatio: 1 };
    globalThis.document = { documentElement: {}, createElement: () => layer };
    globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
    globalThis.ResizeObserver = class { observe() {} disconnect() {} };
    globalThis.Image = class {};
    const canvas = { getContext: () => main, getBoundingClientRect: () => ({ width: 800, height: 600 }) };
    const doc = { cols: 20, rows: 20, gridSize: 64, feetPerCell: 5, fogOn: true, visionMode: true, gridVisible: false, layers: { tokens: false }, tokens: [{ id: 'hero', type: 'player', x: 3, y: 3, cells: 1, visionFt: 0 }], walls: [], props: [], templates: [], lights: [] };
    const { createMapRenderer, seesPoint } = await import('../js/features/map.js');
    const renderer = createMapRenderer(canvas, { doc, view: { zoom: 1, ox: 0, oy: 0 } });
    assert.equal(renderer.state.sight[0].radius, 6);
    assert.ok(seesPoint(renderer.state.sight[0], 8, 3.5));
    assert.ok(ops.fog.some(x => x[0] === 'set' && x[1] === 'globalCompositeOperation' && x[2] === 'destination-out'));
    assert.ok(!ops.main.some(x => x[0] === 'set' && x[1] === 'globalCompositeOperation' && x[2] === 'destination-out'));
    assert.ok(ops.main.some(x => x[0] === 'drawImage' && x[1] === layer));
    doc.walls.push({ kind: 'wall', x1: 5, y1: 0, x2: 5, y2: 10 });
    renderer.paint();
    assert.equal(seesPoint(renderer.state.sight[0], 8, 3.5), false);
    doc.tokens[0].x = 6; renderer.paint();
    assert.equal(seesPoint(renderer.state.sight[0], 8, 3.5), true);
    renderer.destroy();
  } finally { Object.assign(globalThis, old); }
});

await test('аура видна в обзоре независимо от видимости токена, но не раскрывает скрытых токенов', async () => {
  const old = { window: globalThis.window, document: globalThis.document, ResizeObserver: globalThis.ResizeObserver, Image: globalThis.Image, getComputedStyle: globalThis.getComputedStyle };
  try {
    const calls = [];
    const context = new Proxy({}, { get(t, p) {
      if (p in t) return t[p];
      if (p === 'createRadialGradient' || p === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (p === 'measureText') return () => ({ width: 20 });
      return (...args) => { calls.push([p, ...args]); };
    }, set(t, p, v) { t[p] = v; return true; } });
    globalThis.window = { devicePixelRatio: 1, matchMedia: () => ({ matches: true }) };
    globalThis.document = { documentElement: {}, createElement: () => ({ width: 0, height: 0, getContext: () => context, toDataURL: () => '' }) };
    globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
    globalThis.ResizeObserver = class { observe() {} disconnect() {} };
    globalThis.Image = class { constructor() { this.complete = false; } };
    const canvas = { getContext: () => context, getBoundingClientRect: () => ({ width: 800, height: 600 }) };
    const { createMapRenderer, sightCoverage } = await import('../js/features/map.js');
    for (const asPlayer of [false, true]) {
      const enemy = { id: 'enemy', name: 'Враг', type: 'npc', x: 10, y: 2, cells: 1, auraOn: true, auraAnimated: false, auraStyle: 'fill', auraColor: '#ff0000', auraFt: 20 };
      const doc = { cols: 20, rows: 15, gridSize: 40, feetPerCell: 5, fogOn: true, visionMode: true, gridVisible: false, layers: {}, tokens: [{ id: 'hero', name: 'Герой', type: 'player', x: 2, y: 2, cells: 1, visionFt: 30 }, enemy], walls: [], props: [], templates: [], lights: [] };
      const renderer = createMapRenderer(canvas, { doc, asPlayer, view: { zoom: 1, ox: 0, oy: 0 } });
      assert.equal(sightCoverage(enemy, renderer.state.sight).any, false);
      calls.length = 0; renderer.paint();
      assert.ok(calls.some(([name, x, y]) => name === 'translate' && x === 420 && y === 100), 'аура рисуется, хотя фишка вне обзора');
      assert.ok(calls.some(([name]) => name === 'clip'), 'аура ограничена полем зрения');
      if (asPlayer) {
        enemy.hidden = true; calls.length = 0; renderer.paint();
        assert.ok(!calls.some(([name, x, y]) => name === 'translate' && x === 420 && y === 100), 'скрытая мастером фишка не раскрывается');
      }
      renderer.destroy();
    }
  } finally { Object.assign(globalThis, old); }
});

await test('ночное зрение открывает ручной туман у мастера и игрока, но не проходит сквозь стены', async () => {
  const old = { window: globalThis.window, document: globalThis.document, ResizeObserver: globalThis.ResizeObserver, Image: globalThis.Image, getComputedStyle: globalThis.getComputedStyle };
  try {
    const ops = { main: [], fog: [] };
    function context(name) {
      return new Proxy({}, { get(t, p) {
        if (p in t) return t[p];
        if (p === 'createRadialGradient') return () => ({ addColorStop() {} });
        return (...args) => { ops[name].push([p, ...args]); };
      }, set(t, p, value) { t[p] = value; ops[name].push(['set', p, value]); return true; } });
    }
    const main = context('main'), fog = context('fog');
    const layer = { width: 0, height: 0, getContext: () => fog };
    globalThis.window = { devicePixelRatio: 1 };
    globalThis.document = { documentElement: {}, createElement: () => layer };
    globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
    globalThis.ResizeObserver = class { observe() {} disconnect() {} };
    globalThis.Image = class {};
    const { createMapRenderer, seesPoint, sightCoverage } = await import('../js/features/map.js');
    for (const asPlayer of [false, true]) {
      ops.main.length = 0; ops.fog.length = 0;
      const canvas = { getContext: () => main, getBoundingClientRect: () => ({ width: 800, height: 600 }) };
      const doc = { cols: 20, rows: 20, gridSize: 40, feetPerCell: 5, fogOn: true, visionMode: false, fog: { '15,15': true }, gridVisible: false, layers: { tokens: false }, tokens: [{ id: 'hero', type: 'player', x: 2, y: 2, cells: 1, visionFt: 30 }], walls: [{ kind: 'wall', x1: 5, y1: 0, x2: 5, y2: 10 }], props: [], templates: [], lights: [] };
      const renderer = createMapRenderer(canvas, { doc, asPlayer, view: { zoom: 1, ox: 0, oy: 0 } });
      assert.equal(renderer.state.sight[0].radius, 6);
      assert.equal(seesPoint(renderer.state.sight[0], 4, 2.5), true);
      assert.equal(seesPoint(renderer.state.sight[0], 7, 2.5), false);
      assert.ok(ops.fog.some(x => x[0] === 'set' && x[1] === 'globalCompositeOperation' && x[2] === 'destination-out'));
      assert.ok(!ops.main.some(x => x[0] === 'set' && x[1] === 'globalCompositeOperation' && x[2] === 'destination-out'));
      assert.equal(sightCoverage({ x: 15, y: 15, cells: 1 }, renderer.state.sight, (x, y) => x >= 15 && x < 16 && y >= 15 && y < 16).covered, 1);
      doc.tokens[0].x = 6; renderer.paint();
      assert.equal(seesPoint(renderer.state.sight[0], 7, 2.5), true);
      doc.tokens[0].visionFt = 0; renderer.paint();
      assert.equal(renderer.state.sight.length, 0);
      renderer.destroy();
    }
  } finally { Object.assign(globalThis, old); }
});

await test('классы: таблицы сохраняют 20 уровней и корректные шапки', async () => {
  const { classProgression, removeFlattenedClassTable } = await import('../js/features/library.js');
  const db = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/library.json'), 'utf8'));
  for (const ed of ['2014', '2024']) for (const entry of db.editions[ed].classes) {
    const table = classProgression(entry);
    assert.equal(table.length, 21, `${ed} ${entry.n}: 20 уровней`);
    assert.equal(table[0].length, table[1].length, `${ed} ${entry.n}: шапка соответствует строкам`);
    for (let level = 1; level <= 20; level++) assert.equal(Number(table[level][0]), level);
    const cleaned = removeFlattenedClassTable(entry.h);
    assert.ok(!cleaned.includes('1+2') || !entry.h.includes('20+6') || !/^УровеньБонус/m.test(entry.h), `${ed} ${entry.n}: склеенная таблица`);
  }
  const wizard = db.editions['2014'].classes.find(e => e.n === 'Волшебник');
  const head = classProgression(wizard)[0];
  assert.deepEqual(head.slice(-9), Array.from({length: 9}, (_, i) => `Ячейки: ${i+1}`));
  const fighter = db.editions['2024'].classes.find(e => e.n === 'Воин');
  assert.match(classProgression(fighter)[1][2], /Второе дыхание/);
  assert.match(removeFlattenedClassTable(fighter.h), /Владение спасбросками/);
  assert.match(removeFlattenedClassTable(fighter.h), /Уровень 20: Три дополнительные атаки/);
});

await test('кости в тексте: одна кнопка на полную формулу и правильная сумма', async () => {
  const { diceExpressions } = await import('../js/features/library.js');
  const found = diceExpressions('Урон 3d6, затем (5 + 2к6 + 1d4 − 3) и 1d8.');
  assert.deepEqual(found.map(x => x.formula), ['3d6', '5+2d6+1d4-3', '1d8']);
  const result = dice.rollFormula(found[1].formula, { rng: () => 0 });
  assert.equal(result.total, 5 + 2 + 1 - 3);
  assert.equal(result.parts.filter(p => p.type === 'dice').length, 2);
  assert.equal(diceExpressions('урон 4d6kh3')[0].formula, '4d6kh3');
  assert.equal(diceExpressions('10 футов и 5 единиц').length, 0);
  assert.equal(diceExpressions('5к4×10 зм и 3к4 × 10 зм').length, 0);
  assert.equal(diceExpressions('1к8 + модификатор').length, 0);
});

await test('кости в описании: кнопка бросает целое выражение', async () => {
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<!doctype html><div id="layer-toasts"></div>');
  const old = { document: globalThis.document, window: globalThis.window };
  try {
    globalThis.document = dom.window.document; globalThis.window = dom.window;
    const { inlineFormat } = await import('../js/features/library.js');
    const node = inlineFormat('урон 2d6 + 1d4 + 3');
    const buttons = node.querySelectorAll('button.rollcode');
    assert.equal(buttons.length, 1);
    assert.equal(buttons[0].textContent, '2d6 + 1d4 + 3');
    dice.clearHistory();
    buttons[0].click();
    assert.equal(dice.rollHistory()[0].formula, '2d6+1d4+3');
    assert.ok(dice.rollHistory()[0].total >= 6 && dice.rollHistory()[0].total <= 19);
  } finally { Object.assign(globalThis, old); dom.window.close(); }
});

await test('подклассы 2024: проверенные границы и сохранение умений', async () => {
  const { splitClassSubclasses, parseClassFeatures } = await import('../js/features/library.js');
  const db = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/library.json'), 'utf8'));
  for (const name of ['Воин', 'Варвар', 'Артефактор']) {
    const entry = db.editions['2024'].classes.find(e => e.n === name);
    const parts = splitClassSubclasses(entry, '2024');
    assert.equal(parts.subclasses.length, 6, name);
    assert.ok(parseClassFeatures({ h: parts.base }).some(x => x.level === 20));
    assert.ok(!parts.base.includes(parts.subclasses[0].text.slice(0, 40)));
    for (const sub of parts.subclasses) assert.ok(parseClassFeatures({ h: sub.text }).length, `${name}: ${sub.name}`);
  }
  for (const entry of db.editions['2024'].classes) {
    const parsed = splitClassSubclasses(entry, '2024');
    assert.ok(parsed.subclasses.length > 0, entry.n);
    assert.ok(parsed.base.length < entry.h.length, `${entry.n}: базовый текст отделён от подклассов`);
  }
  const fighter = db.editions['2024'].classes.find(e => e.n === 'Воин');
  const parts = splitClassSubclasses(fighter, '2024');
  const master = parts.subclasses.find(s => s.name === 'Мастер боя');
  assert.match(master.text, /Боевое превосходство/);
  assert.doesNotMatch(master.text, /Связь с оружием/);
  const barbarian = db.editions['2014'].classes.find(e => e.n === 'Варвар');
  const oldParts = splitClassSubclasses(barbarian, '2014');
  assert.ok(oldParts.subclasses.some(s => s.name === 'Путь берсерка'));
  const berserker = oldParts.subclasses.find(s => s.name === 'Путь берсерка');
  assert.ok(parseClassFeatures({ h: berserker.text }).some(f => f.level === 3));
  const modified = { ...fighter, h: 'Изменённый текст' };
  assert.equal(splitClassSubclasses(modified, '2024').base, modified.h);
});

await test('страница класса: выбор подкласса и заголовки уровней', async () => {
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<!doctype html><main id="view"></main><header id="header"></header>');
  const old = { document: globalThis.document, window: globalThis.window };
  const mod = await import('../js/features/library.js');
  const prev = { data: mod.default.data, index: mod.default.index };
  try {
    globalThis.document = dom.window.document; globalThis.window = dom.window;
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/library.json'), 'utf8'));
    mod.default.data = data;
    mod.default.index = new Map(Object.entries(data.editions).flatMap(([ed, cats]) => Object.entries(cats).flatMap(([cat, entries]) => entries.map(e => [`${ed}|${cat}|${e.n}`, e]))));
    const view = document.querySelector('#view');
    mod.renderLibrary(view, document.querySelector('#header'), { cat: 'classes', edition: '2024' });
    await Promise.resolve();
    const fighterButton = [...view.querySelectorAll('.lib-item')].find(n => n.querySelector('.t')?.textContent === 'Воин');
    fighterButton.click();
    const picker = view.querySelector('select[aria-label="Подкласс или раздел"]');
    assert.ok(picker);
    assert.ok(view.querySelector('.class-feature-heading'));
    assert.ok(!view.textContent.includes('Боевое превосходство'));
    picker.value = '0'; picker.dispatchEvent(new dom.window.Event('change'));
    assert.match(view.querySelector('.class-subsection').textContent, /Боевое превосходство/);
    assert.doesNotMatch(view.querySelector('.class-subsection').textContent, /Связь с оружием/);
    const picker2 = view.querySelector('select[aria-label="Подкласс или раздел"]');
    picker2.value = '1'; picker2.dispatchEvent(new dom.window.Event('change'));
    assert.match(view.querySelector('.class-subsection').textContent, /Связь с оружием/);
    assert.doesNotMatch(view.querySelector('.class-subsection').textContent, /Боевое превосходство/);
  } finally { mod.default.data = prev.data; mod.default.index = prev.index; Object.assign(globalThis, old); dom.window.close(); }
});

await test('библиотека: поиск, категории, возврат к списку и прокрутка таблицы', async () => {
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<!doctype html><main id="view"></main><header id="header"></header>');
  const old = { document: globalThis.document, window: globalThis.window };
  const mod = await import('../js/features/library.js');
  const prev = { data: mod.default.data, index: mod.default.index };
  try {
    globalThis.document = dom.window.document; globalThis.window = dom.window;
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/library.json'), 'utf8'));
    mod.default.data = data;
    mod.default.index = new Map(Object.entries(data.editions).flatMap(([ed, cats]) => Object.entries(cats).flatMap(([cat, entries]) => entries.map(e => [`${ed}|${cat}|${e.n}`, e]))));
    const view = document.querySelector('#view');
    mod.renderLibrary(view, document.querySelector('#header'), { cat: 'classes', edition: '2024' });
    await Promise.resolve();
    assert.equal(view.querySelectorAll('.lib-cats .lib-cat').length, 7);
    assert.equal(view.querySelector('.lib-cats .on').textContent.includes('Классы'), true);
    const search = view.querySelector('input[aria-label="Поиск по библиотеке"]');
    search.value = 'Колдун'; search.dispatchEvent(new dom.window.Event('input'));
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.ok([...view.querySelectorAll('.lib-item')].some(x => x.querySelector('.t')?.textContent === 'Колдун'));
    [...view.querySelectorAll('.lib-item')].find(x => x.querySelector('.t')?.textContent === 'Колдун').click();
    assert.ok(view.querySelector('.lib-page').classList.contains('is-reading'));
    assert.match(view.querySelector('.detail-title').textContent, /Колдун/);
    const table = view.querySelector('.class-table-wrap');
    let amount = null; table.scrollBy = opts => { amount = opts.left; };
    view.querySelector('button[aria-label="Прокрутить таблицу вправо"]').click();
    assert.equal(amount, 300);
    view.querySelector('.lib-back').click();
    assert.ok(!view.querySelector('.lib-page').classList.contains('is-reading'));
    search.value = 'несуществующий запрос 73495'; search.dispatchEvent(new dom.window.Event('input'));
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.match(view.querySelector('.lib-list').textContent, /Ничего не найдено/);
    assert.ok(!view.querySelector('.detail-title'), 'скрыта не соответствующая поиску статья');
    search.value = ''; search.dispatchEvent(new dom.window.Event('input'));
    await new Promise(resolve => setTimeout(resolve, 200));
    [...view.querySelectorAll('.lib-cats button')].find(x => x.textContent.includes('Предметы')).click();
    assert.match(view.querySelector('.lib-list-title').textContent, /Предметы/);
  } finally { mod.default.data = prev.data; mod.default.index = prev.index; Object.assign(globalThis, old); dom.window.close(); }
});

await test('все классы 2024 используют общий шаблон атрибутов, таблицы и подклассов', async () => {
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<!doctype html><main id="view"></main><header id="header"></header>');
  const old = { document: globalThis.document, window: globalThis.window };
  const mod = await import('../js/features/library.js');
  const prev = { data: mod.default.data, index: mod.default.index };
  try {
    globalThis.document = dom.window.document; globalThis.window = dom.window;
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/library.json'), 'utf8'));
    mod.default.data = data;
    mod.default.index = new Map(Object.entries(data.editions).flatMap(([ed, cats]) => Object.entries(cats).flatMap(([cat, entries]) => entries.map(e => [`${ed}|${cat}|${e.n}`, e]))));
    const view = document.querySelector('#view');
    mod.renderLibrary(view, document.querySelector('#header'), { cat: 'classes', edition: '2024' });
    await Promise.resolve();
    for (const entry of data.editions['2024'].classes) {
      const button = [...view.querySelectorAll('.lib-item')].find(n => n.querySelector('.t')?.textContent === entry.n);
      assert.ok(button, entry.n); button.click();
      assert.equal(view.querySelectorAll('.class-table tbody tr').length, 20, entry.n);
      assert.ok(view.querySelector('select[aria-label="Подкласс или раздел"]'), entry.n);
      assert.ok(view.querySelectorAll('.class-attribute').length >= 8, entry.n);
      const attributes = view.querySelector('.class-attributes').textContent;
      assert.match(attributes, /Владение спасбросками/);
      assert.match(attributes, /Начальное снаряжение/);
      assert.ok(view.querySelector('.class-attributes .rollcode'), entry.n);
      assert.match(view.querySelector('.detail-body').textContent, /Уровень 1:/);
      assert.ok(!view.querySelector('.class-subsection'), entry.n);
    }
  } finally { mod.default.data = prev.data; mod.default.index = prev.index; Object.assign(globalThis, old); dom.window.close(); }
});

await test('все классы 2014 используют тот же шаблон, отсутствующие сведения не выдуманы', async () => {
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<!doctype html><main id="view"></main><header id="header"></header>');
  const old = { document: globalThis.document, window: globalThis.window };
  const mod = await import('../js/features/library.js');
  const prev = { data: mod.default.data, index: mod.default.index };
  try {
    globalThis.document = dom.window.document; globalThis.window = dom.window;
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/library.json'), 'utf8'));
    mod.default.data = data;
    mod.default.index = new Map(Object.entries(data.editions).flatMap(([ed, cats]) => Object.entries(cats).flatMap(([cat, entries]) => entries.map(e => [`${ed}|${cat}|${e.n}`, e]))));
    const view = document.querySelector('#view');
    mod.renderLibrary(view, document.querySelector('#header'), { cat: 'classes', edition: '2014' });
    await Promise.resolve();
    for (const entry of data.editions['2014'].classes) {
      const button = [...view.querySelectorAll('.lib-item')].find(n => n.querySelector('.t')?.textContent === entry.n);
      assert.ok(button, entry.n); button.click();
      assert.equal(view.querySelectorAll('.class-table tbody tr').length, 20, entry.n);
      const attrs = view.querySelector('.class-attributes');
      if (attrs) {
        assert.match(attrs.textContent, /Спасброски/, entry.n);
        assert.match(attrs.textContent, /Начальное снаряжение/, entry.n);
        assert.ok(attrs.querySelector('.rollcode'), entry.n);
      } else assert.match(view.querySelector('.detail-body').textContent, /Ключевые атрибуты не выделены/, entry.n);
      assert.ok([...view.querySelectorAll('.lib-tabs button')].some(n => n.textContent === 'Умения'));
    }
    const artificer = data.editions['2014'].classes.find(e => e.n === 'Изобретатель');
    const attr = mod.splitClassAttributes(mod.removeFlattenedClassTable(artificer.h), '2014');
    assert.ok(attr.attributes.some(x => /огнестрельное оружие/.test(x.value)), 'дополнительные правила сохранены');
    const monk = data.editions['2014'].classes.find(e => e.n === 'Монах');
    assert.ok(mod.parseClassFeatures(monk).some(f => f.name === 'Боевые искусства' && f.level === 1));
  } finally { mod.default.data = prev.data; mod.default.index = prev.index; Object.assign(globalThis, old); dom.window.close(); }
});

await test('атрибуты класса: безопасный fallback для неизвестного шаблона', async () => {
  const { splitClassAttributes } = await import('../js/features/library.js');
  const input = 'Ключевые атрибуты класса\nНеизвестное поле\nЗначение\nУровень 1: Умение\nОписание';
  assert.equal(splitClassAttributes(input, '2024').before, input);
  assert.equal(splitClassAttributes(input, '2014').before, input);
});

await test('классовые разделы сохранены по редакциям и не содержат мусор', async () => {
  const { classOptions } = await import('../js/features/library.js');
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/library.json'), 'utf8'));
  const get = (ed, n) => classOptions(data.editions[ed].classes.find(e => e.n === n), ed);
  assert.ok(get('2024', 'Колдун').find(o => o.name === 'Воззвания').items.some(i => i.n === 'Мучительный взрыв'));
  const meta = get('2024', 'Чародей').find(o => o.name === 'Метамагия');
  assert.ok(meta.items.some(i => i.n === 'Ускоренное заклинание'));
  assert.doesNotMatch(meta.items.find(i => i.n === 'Ускоренное заклинание').h, /Всплесков дикой магии/);
  const shots = get('2024', 'Воин').find(o => o.name === 'Чародейные выстрелы');
  assert.ok(get('2024', 'Воин').some(o => o.name === 'Боевые приёмы'));
  assert.doesNotMatch(shots.items.find(i => i.n === 'Лозовой боеприпас').h, /Заготовленный выстрел|<span|commentsAccess/);
  assert.match(get('2014', 'Колдун').find(o => o.name === 'Воззвания').text, /ВЕДЬМАЧИЙ ВЗОР/);
  assert.match(get('2014', 'Чародей').find(o => o.name === 'Метамагия').text, /Удвоенное заклинание/);
  assert.match(get('2014', 'Изобретатель').find(o => o.name === 'Инфузии').text, /ВОЗВРАЩАЮЩЕЕСЯ ОРУЖИЕ/);
});

await test('таблица класса учитывает выбранный подкласс без изменения исходника', async () => {
  const { classProgression, splitClassSubclasses } = await import('../js/features/library.js');
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/library.json'), 'utf8'));
  const entry = data.editions['2024'].classes.find(e => e.n === 'Воин');
  const before = JSON.stringify(entry.tb);
  const parts = splitClassSubclasses(entry, '2024');
  const master = classProgression(entry, parts.subclasses.find(s => s.name === 'Мастер боя'));
  const knight = classProgression(entry, parts.subclasses.find(s => s.name === 'Мистический рыцарь'));
  assert.match(master[3][2], /Боевое превосходство/);
  assert.doesNotMatch(master[3][2], /Связь с оружием/);
  assert.match(knight[3][2], /Связь с оружием/);
  assert.equal(JSON.stringify(entry.tb), before);
});

await test('вкладки вариантов класса открываются и сохраняют броски', async () => {
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<!doctype html><main id="view"></main><header id="header"></header>');
  const old = { document: globalThis.document, window: globalThis.window };
  const mod = await import('../js/features/library.js');
  const prev = { data: mod.default.data, index: mod.default.index };
  try {
    globalThis.document = dom.window.document; globalThis.window = dom.window;
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/library.json'), 'utf8'));
    mod.default.data = data;
    mod.default.index = new Map(Object.entries(data.editions).flatMap(([ed, cats]) => Object.entries(cats).flatMap(([cat, entries]) => entries.map(e => [`${ed}|${cat}|${e.n}`, e]))));
    const view = document.querySelector('#view');
    mod.renderLibrary(view, document.querySelector('#header'), { cat: 'classes', edition: '2024' });
    await Promise.resolve();
    [...view.querySelectorAll('.lib-item')].find(n => n.querySelector('.t')?.textContent === 'Чародей').click();
    const tab = [...view.querySelectorAll('.lib-tabs button')].find(n => n.textContent === 'Метамагия');
    assert.ok(tab); tab.click();
    assert.match(view.querySelector('.class-option-content').textContent, /Ускоренное заклинание/);
    const diceTab = [...view.querySelectorAll('.lib-tabs button')].find(n => n.textContent === 'Дикая магия');
    diceTab.click();
    assert.ok(view.querySelector('.class-option-content .rollcode'));
    assert.ok(view.querySelector('select[aria-label="Подкласс или раздел"]'));
  } finally { mod.default.data = prev.data; mod.default.index = prev.index; Object.assign(globalThis, old); dom.window.close(); }
});

await test('импорт шаблона классов: валидация и сохранение других редакций', async () => {
  const { mergeClassTemplate } = await import('../scripts/import-class-template.mjs');
  const data = { editions: { '2014': { classes: [{ n: 'Другой' }] }, '2024': { classes: [{ n: 'Пример класса', h: 'старый текст' }], spells: [{ n: 'Заклинание' }] } } };
  const template = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/class-import-template.json'), 'utf8'));
  const result = mergeClassTemplate(data, template);
  assert.equal(result.editions['2024'].classes[0].subs[0].n, 'Пример подкласса');
  assert.equal(result.editions['2024'].spells[0].n, 'Заклинание');
  assert.equal(result.editions['2014'].classes[0].n, 'Другой');
  assert.equal(data.editions['2024'].classes[0].h, 'старый текст');
  assert.throws(() => mergeClassTemplate(data, { ...template, edition: '2020' }));
  assert.throws(() => mergeClassTemplate(data, { ...template, classes: [{ ...template.classes[0], sections: [{ name: 'Ошибка' }] }] }));
});

await test('библиотека: все статьи проверены на служебные хвосты и пустые описания', () => {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/library.json'), 'utf8'));
  const noise = /document\.addEventListener\(['"]DOMContentLoaded|window\.commentsAccess\s*=|const\s+COMPENDIUM\s*=|<script\b|<!--[\s\S]*?-->/i;
  for (const [ed, cats] of Object.entries(data.editions)) for (const [cat, entries] of Object.entries(cats)) {
    for (const entry of entries) {
      assert.doesNotMatch(JSON.stringify(entry), noise, `${ed}: ${cat}: ${entry.n}`);
      if (cat !== 'bestiary') assert.ok(entry.h?.trim(), `${ed}: ${cat}: ${entry.n} — нет описания`);
    }
  }
  for (const m of Object.values(data.monsters)) assert.doesNotMatch(JSON.stringify(m), noise, m.n);
  const aasimar = data.editions['2024'].races.find(e => e.n === 'Аасимар');
  assert.match(aasimar.h, /Небесное откровение/);
  assert.match(aasimar.h, /Аасимары — это смертные/);
});

await test('очистка импорта удаляет код, не удаляя игровые правила', async () => {
  const { cleanArticleText } = await import('../js/core/library-clean.js');
  assert.equal(cleanArticleText('До<script>опасный код()</script>После<!-- сайт -->'), 'ДоПосле');
  const trailer = "document.addEventListener('DOMContentLoaded', () => {}); window.commentsAccess = {}; Комментарии\nwindow.gallery_access = 'user';";
  assert.equal(cleanArticleText('Умение. Игровой текст.\n\n' + trailer), 'Умение. Игровой текст.');
  assert.equal(cleanArticleText('Правила о комментариях и галерее остаются.'), 'Правила о комментариях и галерее остаются.');
});

await test('образцы статей: метаданные, текст и броски', async () => {
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<!doctype html><main id="view"></main><header id="header"></header>');
  const old = { document: globalThis.document, window: globalThis.window };
  const mod = await import('../js/features/library.js');
  const prev = { data: mod.default.data, index: mod.default.index };
  try {
    globalThis.document = dom.window.document; globalThis.window = dom.window;
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/library.json'), 'utf8'));
    mod.default.data = data;
    mod.default.index = new Map(Object.entries(data.editions).flatMap(([ed, cats]) => Object.entries(cats).flatMap(([cat, entries]) => entries.map(e => [`${ed}|${cat}|${e.n}`, e]))));
    for (const [cat, name, expected] of [['spells', 'Адское возмездие', 'Время сотворения'], ['items', 'Адамантиновый доспех', 'Рекомендованная стоимость'], ['feats', 'Аберрантная метка', 'Аберрантная стойкость'], ['races', 'Аасимар', 'Небесное откровение'], ['backgrounds', 'Аберрантный наследник', 'Характеристики']]) {
      const view = document.querySelector('#view');
      mod.renderLibrary(view, document.querySelector('#header'), { cat, edition: '2024' });
      await Promise.resolve();
      const button = [...view.querySelectorAll('.lib-item')].find(n => n.querySelector('.t')?.textContent === name);
      assert.ok(button, name); button.click();
      const detail = view.querySelector('.detail');
      assert.match(detail.textContent, new RegExp(expected));
      if (cat === 'spells' || cat === 'feats') assert.ok(detail.querySelector('.rollcode'), name);
      if (cat === 'feats') assert.match(detail.textContent, /Требован|Черта/i);
      assert.doesNotMatch(detail.textContent, /document\.addEventListener|const COMPENDIUM/);
    }
  } finally { mod.default.data = prev.data; mod.default.index = prev.index; Object.assign(globalThis, old); dom.window.close(); }
});

await test('модульное подземелье: стартовые формы, открытые проходы и стены без пересечений', async () => {
  const { DUNGEON_MODULES, createDungeonMap, attachDungeonModule, dungeonBounds } = await import(moduleUrl('js/core/dungeon.js'));
  assert.ok(DUNGEON_MODULES.length >= 16);
  assert.ok(DUNGEON_MODULES.find(m => m.id === 'boss').cells.length >= 100);
  for (const m of DUNGEON_MODULES) {
    const map = createDungeonMap(m.id);
    assert.equal(map.dungeon.rooms.length, 1);
    assert.equal(map.dungeon.exits.length, m.exits.length);
    assert.ok(map.walls.length > 0);
    assert.ok(dungeonBounds(map.dungeon));
    const exit = map.dungeon.exits[0], before = map.dungeon.cells.length;
    assert.equal(attachDungeonModule(map, exit.id, 'small', { random: () => .5 }).ok, true);
    assert.equal(map.dungeon.rooms.length, 2);
    const edge = [
      [exit.x, exit.y, exit.x + 1, exit.y], [exit.x + 1, exit.y, exit.x + 1, exit.y + 1],
      [exit.x, exit.y + 1, exit.x + 1, exit.y + 1], [exit.x, exit.y, exit.x, exit.y + 1],
    ][exit.dir];
    assert.ok(!map.walls.some(w => [w.x1,w.y1,w.x2,w.y2].every((v,i)=>v===edge[i])), 'соединение не перекрыто стеной');
    assert.equal(map.dungeon.exits.length, m.exits.length - 1 + 3);
    assert.equal(map.dungeon.cells.length, before + DUNGEON_MODULES.find(m=>m.id==='small').cells.length);
    assert.equal(new Set(map.dungeon.cells.map(c => c.join(','))).size, map.dungeon.cells.length);
    assert.equal(attachDungeonModule(map, exit.id).ok, false);
    assert.ok(map.dungeon.cells.every(([x,y]) => map.fog[`${x},${y}`]));
    assert.ok(map.tokens.every(t => map.dungeon.cells.some(([x,y]) => t.x === x && t.y === y)));
    assert.ok(map.props.every(t => map.dungeon.cells.some(([x,y]) => t.x === x && t.y === y)));
    assert.deepEqual(JSON.parse(JSON.stringify(map)).dungeon, map.dungeon);
  }
});

await test('изображения модулей сохраняют собственный контур и поворачиваются с комнатой', async () => {
  const { DUNGEON_MODULES, createDungeonMap, attachDungeonModule } = await import(moduleUrl('js/core/dungeon.js'));
  for (const mod of DUNGEON_MODULES) {
    assert.ok(fs.existsSync(path.join(ROOT, 'assets/img/dungeon/shaped', `${mod.art}.webp`)), mod.id);
    const map=createDungeonMap(mod.id), room=map.dungeon.rooms[0];
    assert.equal(room.art.name, mod.art); assert.equal(room.art.size, mod.artSize);
    assert.equal(room.art.rotation, 0);
    assert.ok(room.cells.every(([x,y]) => x >= room.art.cx-room.art.size/2 && x+1 <= room.art.cx+room.art.size/2 && y >= room.art.cy-room.art.size/2 && y+1 <= room.art.cy+room.art.size/2), mod.id);
    assert.deepEqual(JSON.parse(JSON.stringify(map)).dungeon.rooms[0].art,room.art);
  }
  const seen=new Set();
  for (const value of [0, .26, .51, .76]) {
    const map=createDungeonMap('boss'), exit=map.dungeon.exits[0];
    const added=attachDungeonModule(map,exit.id,'small',{populate:false,random:()=>value});
    assert.equal(added.ok,true);
    const art=map.dungeon.rooms.at(-1).art;
    seen.add(art.rotation);
    assert.ok(map.dungeon.rooms.at(-1).cells.every(([x,y]) => x >= art.cx-art.size/2 && x+1 <= art.cx+art.size/2 && y >= art.cy-art.size/2 && y+1 <= art.cy+art.size/2));
  }
  assert.ok(seen.size>=2,'при размещении сохраняется поворот изображения');
});

await test('коридоры имеют только два прохода, перекрёстки и тупики отличаются по устройству', async () => {
  const { createDungeonMap, attachDungeonModule } = await import(moduleUrl('js/core/dungeon.js'));
  for (const id of ['short','corridor','corner']) {
    const map=createDungeonMap('small'), exit=map.dungeon.exits[0], count=map.dungeon.exits.length;
    assert.equal(attachDungeonModule(map,exit.id,id,{populate:false,random:()=>0}).ok,true);
    assert.equal(map.dungeon.exits.length,count, 'один вход и один выход');
    assert.equal(map.dungeon.exits.filter(e=>e.roomId===map.dungeon.rooms.at(-1).id).length,1);
  }
  const map=createDungeonMap('small'), exit=map.dungeon.exits[0];
  assert.equal(attachDungeonModule(map,exit.id,'cross',{populate:false,random:()=>0}).ok,true);
  assert.equal(map.dungeon.exits.filter(e=>e.roomId===map.dungeon.rooms.at(-1).id).length,3);
  const last=createDungeonMap('small'); last.dungeon.exits=[last.dungeon.exits[0]];
  const only=last.dungeon.exits[0];
  assert.equal(attachDungeonModule(last,only.id,'deadend',{populate:false,random:()=>0}).ok,false);
  assert.equal(last.dungeon.exits[0].id,only.id);
  const branching=createDungeonMap('small'), entry=branching.dungeon.exits[0];
  assert.equal(attachDungeonModule(branching,entry.id,'deadend',{populate:false,random:()=>0}).ok,true);
  assert.equal(branching.dungeon.exits.length,3);
});

await test('настройки существ и сундуков, безопасные комнаты и расположение у стен', async () => {
  const { createDungeonMap, attachDungeonModule, dungeonSettings }=await import(moduleUrl('js/core/dungeon.js'));
  const map=createDungeonMap('small');
  map.dungeon.settings=dungeonSettings({ creatures:true,chests:true,minCreatures:2,maxCreatures:2,creatureList:[{refId:'hb_guard',name:'Страж',hp:137,ac:18,image:'custom.png'}] });
  const result=attachDungeonModule(map,map.dungeon.exits[0].id,'workshop',{random:()=>.99});
  assert.equal(result.ok,true); assert.equal(map.tokens.length,2); assert.ok(map.props.length>0);
  assert.ok(map.tokens.every(t=>t.refId==='hb_guard' && t.name==='Страж' && t.hp===137 && t.maxHp===137 && t.ac===18 && t.image==='custom.png'));
  const room=map.dungeon.rooms.at(-1), cells=new Set(room.cells.map(c=>c.join(',')));
  for (const p of map.props) assert.ok([[0,-1],[1,0],[0,1],[-1,0]].some(([dx,dy])=>!cells.has(`${p.x+dx},${p.y+dy}`)), 'сундук расположен у границы');
  const before=map.tokens.length;
  assert.equal(attachDungeonModule(map,map.dungeon.exits[0].id,'refuge',{random:()=>.99}).ok,true);
  assert.equal(map.tokens.length,before); assert.equal(map.dungeon.rooms.at(-1).safe,true);
  map.dungeon.settings=dungeonSettings({creatures:false,chests:false,minCreatures:4,maxCreatures:4});
  const objects=map.props.length;
  assert.equal(attachDungeonModule(map,map.dungeon.exits[0].id,'small',{random:()=>.99}).ok,true);
  assert.equal(map.tokens.length,before); assert.equal(map.props.length,objects);
  assert.deepEqual(JSON.parse(JSON.stringify(map)).dungeon.settings,map.dungeon.settings);
  assert.equal(dungeonSettings({creatureList:[]}).creatureList.length,0);
});

await test('единый декор остаётся внутри повёрнутых комнат и не занимает проходы или существ', async () => {
  const { DUNGEON_MODULES, createDungeonMap, attachDungeonModule, dungeonDecor } = await import(moduleUrl('js/core/dungeon.js'));
  for (const mod of DUNGEON_MODULES) for (const value of [0,.26,.51,.76]) {
    const map=createDungeonMap('boss');
    map.dungeon.settings={ creatures:true, chests:true, minCreatures:3, maxCreatures:3, creatureList:[{refId:'hb_guard',name:'Страж',hp:10,ac:10}] };
    const result=attachDungeonModule(map,map.dungeon.exits[0].id,mod.id,{random:()=>value});
    if (!result.ok) continue;
    const room=map.dungeon.rooms.at(-1), cells=new Set(room.cells.map(c=>c.join(','))), decor=dungeonDecor(room);
    assert.deepEqual(decor,dungeonDecor(JSON.parse(JSON.stringify(room))));
    for (const item of decor) for(let y=item.y;y<item.y+item.size;y++) for(let x=item.x;x<item.x+item.size;x++) {
      assert.ok(cells.has(`${x},${y}`),mod.id);
      if(item.solid) {
        assert.ok(Number.isInteger(item.side) && item.side >= 0 && item.side < 4, 'мебель привязана к стене');
        assert.ok(!map.dungeon.exits.some(e=>e.x===x&&e.y===y),mod.id);
        assert.ok(!map.tokens.some(t=>t.x===x&&t.y===y),mod.id);
        assert.ok(!map.props.some(t=>t.x===x&&t.y===y),mod.id);
      }
    }
  }
});

await test('декорации различаются по назначению комнат, фонтаны стоят у стены', async () => {
  const { createDungeonMap, dungeonDecor }=await import(moduleUrl('js/core/dungeon.js'));
  for (const [id,expected] of [['boss',['statue','fountain','skeleton','web']], ['crypt',['sarcophagus','skeleton','web']], ['refuge',['bedroll']], ['workshop',['workbench','library']]]) {
    const room=createDungeonMap(id).dungeon.rooms[0], decor=dungeonDecor(room), cells=new Set(room.cells.map(c=>c.join(',')));
    for (const name of expected) assert.ok(decor.some(d=>d.name===name),`${id}: ${name}`);
    for (const skeleton of decor.filter(d=>d.name==='skeleton')) assert.equal(skeleton.size,2, 'скелет в человеческом масштабе');
    for (const d of decor) {
      assert.ok(fs.existsSync(path.join(ROOT,'assets/img/dungeon/decor',`${d.name}.webp`)),d.name);
      if (d.name==='fountain') {
        const [dx,dy]=[[0,-1],[1,0],[0,1],[-1,0]][d.side];
        const edge=d.side===0 ? [[d.x,d.y],[d.x+1,d.y]] : d.side===1 ? [[d.x+1,d.y],[d.x+1,d.y+1]] : d.side===2 ? [[d.x,d.y+1],[d.x+1,d.y+1]] : [[d.x,d.y],[d.x,d.y+1]];
        assert.ok(edge.every(([x,y])=>!cells.has(`${x+dx},${y+dy}`)));
      }
    }
  }
});

await test('статуи поворачиваются внутрь и близкие пары смотрят друг на друга', async () => {
  const {createDungeonMap,dungeonDecor}=await import(moduleUrl('js/core/dungeon.js'));
  const angles=new Set(); let pairs=0;
  for (const id of ['shrine','boss','crypt','large','hall']) for(let variant=0;variant<5;variant++) {
    const room={...createDungeonMap(id).dungeon.rooms[0],variant}, decor=dungeonDecor(room), statues=decor.filter(d=>d.name==='statue');
    const cells=new Set(room.cells.map(c=>c.join(',')));
    assert.deepEqual(decor,dungeonDecor(JSON.parse(JSON.stringify(room))));
    for(const s of statues) {
      assert.equal(s.angle%45,0); angles.add(s.angle);
      const rad=s.angle*Math.PI/180, dx=-Math.sin(rad),dy=Math.cos(rad),x=s.x+s.size/2,y=s.y+s.size/2;
      assert.ok(cells.has(`${Math.floor(x+dx*s.size*.75)},${Math.floor(y+dy*s.size*.75)}`),`${id}: статуя обращена к стене`);
      const peer=statues.find(t=>t!==s && Math.hypot(t.x-s.x,t.y-s.y)<=5);
      if(peer) { const tx=peer.x-s.x,ty=peer.y-s.y; assert.ok((dx*tx+dy*ty)/Math.hypot(tx,ty)>.7,`${id}: пара не обращена друг к другу`); pairs++; }
    }
  }
  assert.ok(angles.size>=4); assert.ok(pairs>=2);
});

await test('пять воспроизводимых вариантов, тюрьма и большой зал босса', async () => {
  const { DUNGEON_MODULES,createDungeonMap,dungeonDecor }=await import(moduleUrl('js/core/dungeon.js'));
  for (const mod of DUNGEON_MODULES) {
    const map=createDungeonMap(mod.id), room=map.dungeon.rooms[0];
    assert.ok(Number.isInteger(room.variant)&&room.variant>=0&&room.variant<5);
    const variants=Array.from({length:5},(_,variant)=>JSON.stringify(dungeonDecor({...room,variant})));
    assert.equal(new Set(variants).size,5,mod.id);
    assert.deepEqual(dungeonDecor(room),dungeonDecor(JSON.parse(JSON.stringify(room))));
  }
  const boss=createDungeonMap('boss').dungeon.rooms[0], xs=boss.cells.map(c=>c[0]), ys=boss.cells.map(c=>c[1]);
  assert.equal(Math.max(...xs)-Math.min(...xs)+1,30);
  assert.equal(Math.max(...ys)-Math.min(...ys)+1,20);
  assert.ok(dungeonDecor(createDungeonMap('prison').dungeon.rooms[0]).some(d=>d.name==='cage'));
});

await test('следы на полу разнообразны, воспроизводимы и не блокируют перемещение', async () => {
  const { createDungeonMap,dungeonDecor }=await import(moduleUrl('js/core/dungeon.js'));
  const room=createDungeonMap('boss').dungeon.rooms[0], marks=dungeonDecor(room).filter(d=>['blood','puddle','cracks','moss'].includes(d.name));
  assert.ok(['blood','cracks','puddle'].every(name=>marks.some(d=>d.name===name)));
  assert.deepEqual(marks,dungeonDecor(JSON.parse(JSON.stringify(room))).filter(d=>['blood','puddle','cracks','moss'].includes(d.name)));
  assert.ok(marks.every(d=>!d.solid && fs.existsSync(path.join(ROOT,'assets/img/dungeon/decor',`${d.name}.webp`))));
});

await test('варианты пола стабильны после сохранения и передачи игрокам', async () => {
  const {createDungeonMap,dungeonFloor}=await import(moduleUrl('js/core/dungeon.js'));
  const {buildExposure}=await import(moduleUrl('server-room.mjs'));
  const map=createDungeonMap('small'), room=map.dungeon.rooms[0];
  const sw=fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');
  const floors=new Set(Array.from({length:4},(_,variant)=>dungeonFloor({...room,variant})));
  assert.equal(floors.size,4);
  for(const floor of floors) { assert.ok(fs.existsSync(path.join(ROOT,'assets/img/dungeon',`${floor}.jpg`))); assert.ok(sw.includes(`'./assets/img/dungeon/${floor}.jpg'`)); }
  assert.ok(sw.includes("'./assets/img/dungeon/path-worn.jpg'"));
  assert.equal(dungeonFloor(room),dungeonFloor(JSON.parse(JSON.stringify(room))));
  const snapshot=buildExposure({maps:[map],activeMapId:map.id});
  const published=snapshot.maps.find(m=>m.id===map.id).dungeon.rooms[0];
  assert.equal(published.variant,room.variant);
  assert.equal(dungeonFloor(published),dungeonFloor(room));
  assert.equal(dungeonFloor({module:'crypt'}),dungeonFloor({module:'crypt'}));
});

await test('тропы связывают реальные проходы и доходят до центра тупика', async () => {
  const { createDungeonMap,attachDungeonModule,dungeonPaths }=await import(moduleUrl('js/core/dungeon.js'));
  const map=createDungeonMap('small');
  const exit=map.dungeon.exits[0];
  assert.equal(attachDungeonModule(map,exit.id,'deadend',{populate:false,random:()=>0}).ok,true);
  for(const room of map.dungeon.rooms) {
    const paths=dungeonPaths(room,map.walls), cells=new Set(room.cells.map(c=>c.join(',')));
    assert.equal(paths.length,room.module==='deadend'?1:4);
    assert.ok(paths.every(p=>p.slice(1).every(([x,y])=>cells.has(`${Math.floor(x)},${Math.floor(y)}`))));
    assert.ok(paths.every(p=>JSON.stringify(p.at(-1))===JSON.stringify(paths[0].at(-1))));
    assert.deepEqual(paths,dungeonPaths(JSON.parse(JSON.stringify(room)),JSON.parse(JSON.stringify(map.walls))));
  }
  const room=map.dungeon.rooms.at(-1), path=dungeonPaths(room,map.walls)[0];
  const [bx,by]=path[0], [ix,iy]=path[1];
  const wall=bx!==ix ? {kind:'wall',x1:bx,x2:bx,y1:iy-.5,y2:iy+.5} : {kind:'wall',x1:ix-.5,x2:ix+.5,y1:by,y2:by};
  assert.equal(dungeonPaths(room,[...map.walls,wall]).length,0,'закрытый проход больше не рисуется');
});

await test('объекты подземелья имеют верхние изображения и доступны офлайн', async () => {
  const { DUNGEON_PROP_ART,propImageSrc }=await import('../js/core/fx.js');
  const sw=fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');
  for (const id of ['chest','rune','portal','stairs','door','trap','barrel','crystal','bed','fire','grave','skeleton']) {
    const src=DUNGEON_PROP_ART[id]; assert.ok(fs.existsSync(path.join(ROOT,src)),id); assert.ok(sw.includes(`'./${src}'`),id);
  }
  assert.equal(propImageSrc({icon:'rune',image:'custom.png'}),'custom.png');
});

await test('случайная комната вписывается в выделенную область и не затрагивает карту при отказе', async () => {
  const {createDungeonMap,addDungeonRoomInArea}=await import(moduleUrl('js/core/dungeon.js'));
  const chosen=new Set();
  for(const n of [0,.2,.4,.6,.8,.99]) {
    const map=createDungeonMap('small'), old=map.dungeon.cells.map(c=>c.join(','));
    map.dungeon.settings={creatures:false,chests:false};
    const result=addDungeonRoomInArea(map,{x:3,y:3},{x:20,y:20},{random:()=>n});
    assert.equal(result.ok,true,result.reason); chosen.add(result.module);
    const room=map.dungeon.rooms.at(-1);
    assert.ok(room.cells.every(([x,y])=>x>=3 && x<20 && y>=3 && y<20));
    assert.deepEqual([Math.min(...room.cells.map(c=>c[0])),Math.min(...room.cells.map(c=>c[1])),Math.max(...room.cells.map(c=>c[0]))+1,Math.max(...room.cells.map(c=>c[1]))+1],[3,3,20,20]);
    assert.ok(old.every(k=>map.dungeon.cells.some(c=>c.join(',')===k)));
    assert.equal(new Set(map.dungeon.cells.map(c=>c.join(','))).size,map.dungeon.cells.length);
    assert.equal(map.tokens.length,0); assert.equal(map.props.length,0);
    assert.deepEqual(JSON.parse(JSON.stringify(map)).dungeon,map.dungeon);
  }
  assert.ok(chosen.size>=3,'формы выбираются случайно');
  const map=createDungeonMap('small'), before=JSON.stringify(map);
  assert.equal(addDungeonRoomInArea(map,{x:1,y:1},{x:2,y:2},{random:()=>0}).ok,false);
  assert.equal(JSON.stringify(map),before);
  const box=map.dungeon.rooms[0].cells; const x=Math.min(...box.map(c=>c[0])),y=Math.min(...box.map(c=>c[1]));
  assert.equal(addDungeonRoomInArea(map,{x,y},{x:x+4,y:y+4},{random:()=>0}).ok,false);
  assert.equal(JSON.stringify(map),before);
});

await test('масштабированная случайная комната касается всех четырёх сторон области', async () => {
  const {createDungeonMap,addDungeonRoomInArea}=await import(moduleUrl('js/core/dungeon.js'));
  for(const [w,h] of [[4,4],[16,7],[7,16],[25,20]]) for(const n of [0,.16,.34,.51,.68,.84,.99]) {
    const map=createDungeonMap('small'), result=addDungeonRoomInArea(map,{x:3+w,y:3+h},{x:3,y:3},{random:()=>n,populate:false});
    assert.ok(result.ok, `${w}×${h}: ${result.reason}`);
    const room=map.dungeon.rooms.at(-1), cells=new Set(room.cells.map(c=>c.join(',')));
    assert.deepEqual([Math.min(...room.cells.map(c=>c[0])),Math.min(...room.cells.map(c=>c[1])),Math.max(...room.cells.map(c=>c[0]))+1,Math.max(...room.cells.map(c=>c[1]))+1],[3,3,3+w,3+h]);
    assert.ok(room.cells.every(([x,y])=>x>=3&&x<3+w&&y>=3&&y<3+h));
    assert.ok(map.dungeon.exits.filter(e=>e.roomId===room.id).every(e=>cells.has(`${e.x},${e.y}`)));
    const queue=[room.cells[0]],seen=new Set([queue[0].join(',')]);
    for(let i=0;i<queue.length;i++) for(const [dx,dy] of [[0,-1],[1,0],[0,1],[-1,0]]) { const x=queue[i][0]+dx,y=queue[i][1]+dy,k=`${x},${y}`; if(cells.has(k)&&!seen.has(k)) {seen.add(k);queue.push([x,y]);} }
    assert.equal(seen.size,cells.size);
  }
});

await test('факел направлен внутрь, а паутина крепится в углу комнаты', async () => {
  const {createDungeonMap,dungeonDecor,dungeonSconceNormal}=await import(moduleUrl('js/core/dungeon.js'));
  const set=new Set(['3,3']);
  assert.deepEqual(dungeonSconceNormal({kind:'wall',x1:3,y1:3,x2:4,y2:3},set),[0,1]);
  assert.deepEqual(dungeonSconceNormal({kind:'wall',x1:3,y1:3,x2:3,y2:4},set),[1,0]);
  assert.deepEqual(dungeonSconceNormal({kind:'wall',x1:4,y1:3,x2:4,y2:4},set),[-1,0]);
  assert.equal(dungeonSconceNormal({kind:'wall',x1:5,y1:3,x2:5,y2:4},set),null);
  let found=0;
  for(const id of ['boss','crypt','prison','shrine','small']) {
    const room=createDungeonMap(id).dungeon.rooms[0], cells=new Set(room.cells.map(c=>c.join(',')));
    for(const web of dungeonDecor(room).filter(d=>d.name==='web')) {
      found++; const {x,y}=web;
      const corner=[[x,y,0,-1,-1,0],[x+1,y,0,-1,1,0],[x+1,y+1,0,1,1,0],[x,y+1,0,1,-1,0]][web.angle/90];
      assert.ok(corner); const [cx,cy,dx,dy,ex,ey]=corner;
      assert.ok(!cells.has(`${cx+dx},${cy+dy}`)&&!cells.has(`${cx+ex},${cy+ey}`),id);
    }
  }
  assert.ok(found>=3);
});

await test('ручной проход открывает внешнюю стену и позволяет присоединить модуль', async () => {
  const {createDungeonMap,addDungeonExit,attachDungeonModule,dungeonPaths}=await import(moduleUrl('js/core/dungeon.js'));
  const map=createDungeonMap('large'), initial=map.dungeon.exits.length;
  let added;
  for(const [x,y] of map.dungeon.cells) { for(let dir=0;dir<4;dir++) { const result=addDungeonExit(map,x,y,dir); if(result.ok) {added=result.exit;break;} } if(added) break; }
  assert.ok(added); assert.equal(map.dungeon.exits.length,initial+1);
  assert.equal(addDungeonExit(map,added.x,added.y,added.dir).ok,false);
  assert.ok(dungeonPaths(map.dungeon.rooms[0],map.walls).some(p=>Math.abs(p[0][0]-(added.x+.5+[[0,-1],[1,0],[0,1],[-1,0]][added.dir][0]*.5))<.01 && Math.abs(p[0][1]-(added.y+.5+[[0,-1],[1,0],[0,1],[-1,0]][added.dir][1]*.5))<.01));
  assert.equal(attachDungeonModule(map,added.id,'short',{populate:false,random:()=>0}).ok,true);
  assert.ok(!map.dungeon.exits.some(e=>e.id===added.id));
  assert.deepEqual(JSON.parse(JSON.stringify(map.dungeon)),map.dungeon);
  const corridor=createDungeonMap('corridor');
  assert.equal(addDungeonExit(corridor,...corridor.dungeon.cells[0],0).ok,false);
});

await test('новые малые колонны включены в предметы и офлайн-кеш', async () => {
  const {DUNGEON_PROP_ART,PROPS}=await import('../js/core/fx.js'), sw=fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');
  for(const id of ['pillar_square','pillar_round','pillar_broken']) {
    assert.ok(PROPS[id]); const src=DUNGEON_PROP_ART[id];
    assert.ok(fs.existsSync(path.join(ROOT,src))); assert.ok(sw.includes(`'./${src}'`));
  }
});

await test('обвал закрывает непроходимый выход и сохраняет стены и старые комнаты', async () => {
  const { createDungeonMap, attachDungeonModule, capDungeonExit } = await import(moduleUrl('js/core/dungeon.js'));
  for (const length of [0,1,2]) {
    const map=createDungeonMap('small'), exit=map.dungeon.exits.find(e=>e.dir===1);
    const before=map.dungeon.cells.length, walls=map.walls.length;
    // Make the cell immediately after the desired stub occupied, without
    // changing existing rooms, so zero/one/two-cell cases are deterministic.
    const blockerX=exit.x + length + 1;
    if (length<2) map.dungeon.cells.push([blockerX,exit.y]);
    const result=capDungeonExit(map,exit.id);
    assert.equal(result.ok,true); assert.equal(result.length,length);
    assert.equal(map.dungeon.exits.some(e=>e.id===exit.id),false);
    assert.equal(map.dungeon.cells.length,before + length + (length<2 ? 1 : 0));
    assert.ok(map.walls.length>walls);
    assert.equal(map.dungeon.collapses.length,1);
    const end=map.dungeon.collapses[0];
    assert.equal(end.x,exit.x + length); assert.equal(end.y,exit.y);
    assert.ok(map.walls.some(w=>w.x1===end.x+1 && w.x2===end.x+1 && w.y1===end.y && w.y2===end.y+1), 'завал блокирует зрение стеной');
    assert.deepEqual(JSON.parse(JSON.stringify(map)).dungeon,map.dungeon);
  }
  const full=createDungeonMap('small'), exit=full.dungeon.exits[0];
  for (let y=1;y<full.rows-1;y++) for (let x=1;x<full.cols-1;x++) {
    if (!full.dungeon.cells.some(c=>c[0]===x && c[1]===y)) full.dungeon.cells.push([x,y]);
  }
  const result=attachDungeonModule(full,exit.id,null,{random:()=>0});
  assert.equal(result.capped,true); assert.equal(result.length,0);
});

await test('непоместившийся зал босса не закрывает проход, если есть место для коридора', async () => {
  const { createDungeonMap, attachDungeonModule } = await import(moduleUrl('js/core/dungeon.js'));
  const map=createDungeonMap('small'), exit=map.dungeon.exits[0];
  // Limit vertical room: the smaller corridor can fit, the boss hall cannot.
  map.rows=20;
  const offset=map.dungeon.cells.reduce((a,c)=>Math.min(a,c[1]),Infinity)-7;
  for (const cell of map.dungeon.cells) cell[1]-=offset;
  for (const e of map.dungeon.exits) e.y-=offset;
  for (const w of map.walls) { w.y1-=offset; w.y2-=offset; }
  const result=attachDungeonModule(map,exit.id,'boss');
  assert.equal(result.ok,false);
  assert.ok(map.dungeon.exits.some(e=>e.id===exit.id));
});

await test('активное подземелье передаётся по LAN даже после восьмой карты', async () => {
  const { buildExposure } = await import(moduleUrl('server-room.mjs'));
  const maps = Array.from({length: 10}, (_, i) => ({ id:`m${i}`, tokens:[], props:[], templates:[], dungeon: i === 9 ? { cells:[[3,4]], rooms:[{ module:'boss', cells:[[3,4]], art:{name:'boss',size:13,cx:3,cy:4,rotation:1}, notes:'секрет' }], collapses:[{x:3,y:4,dir:1}], exits:[{id:'secret-exit'}] } : null }));
  const exposed = buildExposure({ maps, activeMapId:'m9' });
  assert.equal(exposed.maps.length, 8);
  assert.deepEqual(exposed.maps.find(m=>m.id==='m9').dungeon, { cells:[[3,4]], rooms:[{ module:'boss', cells:[[3,4]], art:{name:'boss',size:13,cx:3,cy:4,rotation:1} }], collapses:[{x:3,y:4,dir:1}] });
  assert.equal(exposed.activeMapId, 'm9');
});

await test('экран игроков получает публичный снимок без скрытых данных', async () => {
  const { projectionSnapshot } = await import(moduleUrl('js/features/live.js'));
  const result = projectionSnapshot({
    meta: { name: 'Игра', handouts: [{ id: 'open', shared: true }, { id: 'secret', text: 'тайна' }], clocks: [] },
    heroes: [{ id: 'h', name: 'Герой', hp: 8, notes: 'секрет листа' }],
    initiative: [{ id: 'a', name: 'Открытый' }, { id: 'b', name: 'Скрытый', hidden: true }],
    maps: [{ id: 'm', tokens: [{ id: 't', x: 2, image: 'image', notes: 'тайна' }, { id: 'hidden', hidden: true }], props: [{ id: 'p', alwaysVisible: true }, { id: 'secret-prop', hidden: true }], templates: [] }],
    scenes: [], activeMapId: 'm',
  });
  assert.deepEqual(result.meta.handouts.map(h => h.id), ['open']);
  assert.equal(result.heroes[0].notes, undefined);
  assert.deepEqual(result.initiative.map(x => x.id), ['a']);
  assert.deepEqual(result.maps[0].tokens.map(t => t.id), ['t']);
  assert.equal(result.maps[0].tokens[0].notes, undefined);
  assert.equal(result.maps[0].tokens[0].image, 'image');
  assert.deepEqual(result.maps[0].props.map(p => p.id), ['p']);
});

await test('библиотека предметов разбита на группы и доступна офлайн', async () => {
  const { PROPS, PROP_GROUPS, DUNGEON_PROP_ART } = await import('../js/core/fx.js');
  const items = PROP_GROUPS.flatMap(g => g.items);
  assert.equal(new Set(items).size, items.length);
  assert.deepEqual([...items].sort(), Object.keys(PROPS).sort());
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  for (const id of ['dining_table','chains','statue','fountain','blood','crates']) {
    const src = DUNGEON_PROP_ART[id];
    assert.ok(fs.existsSync(path.join(ROOT, src)), id);
    assert.ok(sw.includes(`'./${src}'`), id);
  }
});

await test('старые фишки получают записи кампании без потери и без повторного создания', async () => {
  const {linkLegacyMapTokens, hasMapToken} = await import('../js/core/store.js');
  const c={heroes:[],npcs:[],homebrew:[],maps:[{tokens:[{type:'mob',name:'Скелет',hp:9,ac:13},{type:'mob',name:'Скелет',hp:8},{type:'npc',name:'Ивар',hp:11},{type:'player',name:'Арина',hp:5,maxHp:10}]}]};
  assert.equal(linkLegacyMapTokens(c), true);
  assert.equal(c.homebrew.length,1); assert.equal(c.npcs.length,1); assert.equal(c.heroes.length,1);
  for (const t of c.maps[0].tokens) assert.ok(hasMapToken(c,t.type,t.refId));
  assert.equal(c.maps[0].tokens[0].refId,c.maps[0].tokens[1].refId);
  assert.equal(linkLegacyMapTokens(c),false);
});
await test('генератор не создаёт существ без записи бестиария', async () => {
  const {createDungeonMap,attachDungeonModule,dungeonSettings}=await import('../js/core/dungeon.js');
  const m=createDungeonMap(); m.dungeon.settings=dungeonSettings({minCreatures:2,maxCreatures:2,creatureList:[{name:'Без записи'}]});
  assert.ok(attachDungeonModule(m,m.dungeon.exits[0].id,'small',{random:()=>.5}).ok);
  assert.equal(m.tokens.length,0);
});

await test('ручная калибровка сохраняет индекс отмеченной клетки и отклоняет неверный размер', async () => {
  const {manualGridTransform}=await import('../js/features/map.js');
  const v=manualGridTransform({x:150,y:90,size:50,col:4,row:3});
  assert.deepEqual(v,{bgCellPx:50,bgScale:0,bgOffsetX:1,bgOffsetY:1.2});
  assert.equal(v.bgOffsetX+150/v.bgCellPx,4);
  assert.equal(v.bgOffsetY+90/v.bgCellPx,3);
  assert.equal(manualGridTransform({x:0,y:0,size:0,col:0,row:0}),null);
  assert.equal(manualGridTransform({x:NaN,y:0,size:50,col:0,row:0}),null);
});

await test('изменение сетки сохраняет изображение и положение объектов, не обрезая фон', async () => {
  const {regridPreservingBackground}=await import('../js/features/map.js');
  for (const cfg of [{bgScale:0,bgCellPx:0},{bgScale:.75,bgCellPx:0},{bgScale:0,bgCellPx:40}]) {
    const m={cols:20,rows:15,gridSize:64,bgOffsetX:-.4,bgOffsetY:.3,...cfg, fog:{'2,2':true},explored:{},tokens:[{x:3,y:4,cells:1}],props:[{x:8,y:7,cells:2}],walls:[{x1:1,y1:2,x2:4,y2:2}],lights:[{x:7,y:2}],templates:[],pins:[]};
    const scale=m.bgScale || (m.bgCellPx ? m.gridSize/m.bgCellPx : Math.min(m.cols*m.gridSize/1000,m.rows*m.gridSize/600));
    const before={bx:m.bgOffsetX*m.gridSize,by:m.bgOffsetY*m.gridSize,px:(m.tokens[0].x+.5)*m.gridSize, py:(m.tokens[0].y+.5)*m.gridSize,ps:m.props[0].cells*m.gridSize,wx:m.walls[0].x1*m.gridSize};
    const r=regridPreservingBackground(m,1000,600,37,100,70);assert.ok(r.ok);
    const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
    near(m.bgScale,scale); near(r.originX+m.bgOffsetX*m.gridSize,before.bx);near(r.originY+m.bgOffsetY*m.gridSize,before.by);
    near(r.originX+(m.tokens[0].x+.5)*m.gridSize,before.px);near(r.originY+(m.tokens[0].y+.5)*m.gridSize,before.py);assert.equal(m.tokens[0].cells,1);near(m.props[0].cells*m.gridSize,before.ps);near(r.originX+m.walls[0].x1*m.gridSize,before.wx);
    assert.ok(m.bgOffsetX>=0 && m.bgOffsetY>=0);assert.ok(m.bgOffsetX*m.gridSize+1000*scale<=m.cols*m.gridSize+1e-6);assert.ok(m.bgOffsetY*m.gridSize+600*scale<=m.rows*m.gridSize+1e-6);
  }
});
await test('размеры существ остаются в клетках при увеличении и уменьшении сетки', async () => {
  const {regridPreservingBackground}=await import('../js/features/map.js');
  for (const size of [32, 128]) {
    const m={cols:30,rows:30,gridSize:64,bgScale:1,tokens:[{x:10,y:8,cells:1},{x:15,y:12,cells:3},{x:0,y:0,cells:1}],props:[{x:4,y:5,cells:2}]};
    const centres=m.tokens.slice(0,2).map(t=>[(t.x+t.cells/2)*64,(t.y+t.cells/2)*64]);
    const r=regridPreservingBackground(m,1920,1920,size); assert.ok(r.ok);
    assert.deepEqual(m.tokens.map(t=>t.cells),[1,3,1]);
    for (let i=0;i<2;i++) {
      assert.ok(Math.abs(r.originX+(m.tokens[i].x+m.tokens[i].cells/2)*size-centres[i][0])<1e-7);
      assert.ok(Math.abs(r.originY+(m.tokens[i].y+m.tokens[i].cells/2)*size-centres[i][1])<1e-7);
    }
    assert.ok(m.tokens[2].x>=0 && m.tokens[2].y>=0);
    assert.equal(m.props[0].cells*size,128);
  }
});
await test('слишком мелкая сетка и модульное подземелье не меняют карту', async () => {
  const {regridPreservingBackground}=await import('../js/features/map.js');
  for(const dungeon of [null,{}]) {const m={cols:20,rows:20,gridSize:64,dungeon,tokens:[],props:[],walls:[],fog:{}};const before=JSON.stringify(m);assert.equal(regridPreservingBackground(m,1000,1000,1).ok,false);assert.equal(JSON.stringify(m),before);}
});

await test('иерархия связей: вложенность, независимые и общие объекты без циклов', async () => {
  const {relationParents, relationHierarchy}=await import('../js/core/relations-hierarchy.js');
  const nodes=[{id:'s1',kind:'state'},{id:'s2',kind:'state'},
    {id:'o1',kind:'organization',parentIds:['s1']},{id:'shared',kind:'organization',parentIds:['s1','s2']},
    {id:'g',kind:'group',parentIds:['o1']},{id:'hero',kind:'hero',parentIds:['g','g','missing']},
    {id:'free',kind:'npc'},{id:'invalid',kind:'state',parentIds:['g']},
    {id:'state-group',kind:'group',parentIds:['s2']}];
  const tree=relationHierarchy(nodes);
  assert.deepEqual(tree.children.get('s1').map(n=>n.id),['o1']);
  assert.deepEqual(tree.children.get('o1').map(n=>n.id),['g']);
  assert.deepEqual(tree.children.get('s2').map(n=>n.id),['state-group']);
  assert.deepEqual(tree.children.get('g').map(n=>n.id),['hero']);
  assert.ok(tree.roots.some(n=>n.id==='shared') && tree.roots.some(n=>n.id==='free'));
  assert.deepEqual(relationParents(nodes[3],nodes).map(n=>n.id),['s1','s2']);
  assert.deepEqual(relationParents(nodes[7],nodes),[]);
});

await test('горящая земля: независимое мерцание с бесшовным циклом во всех формах',()=>{
  for(let i=0;i<12;i++){
    const a=actionCore.groundFireState(i,0),b=actionCore.groundFireState(i,.25),c=actionCore.groundFireState(i,1);
    assert.notDeepEqual(a,b);assert.ok(Math.abs(a.flicker-c.flicker)<1e-9);assert.ok(Math.abs(a.sway-c.sway)<1e-9);
  }
  const calls=[],ctx=new Proxy({}, {get:()=> (...args)=>calls.push(args),set:()=>true}),scale=x=>x*50;
  for(const {id} of actionCore.AREA_SHAPES){calls.length=0;actionCore.drawLingeringEffect(ctx,{type:'fire',area:{shape:id,x:2,y:3,size:4,width:2,angle:.5}},1000,scale,scale,50);assert.ok(calls.length>5,id);}
});

await test('длительные стихии: отдельные слои и бесшовное движение',()=>{
  assert.deepEqual(Object.keys(actionCore.LINGERING_GROUND_ART),['cold','lightning','healing','acid','poison','necrotic','thunder','force','psychic','magic','bludgeoning','piercing','slashing']);
  for(let i=0;i<18;i++){
    const a=actionCore.lingeringGroundParticleState(i,0),b=actionCore.lingeringGroundParticleState(i,.25),c=actionCore.lingeringGroundParticleState(i,1);
    assert.notDeepEqual(a,b);
    for(const key of ['x','y','rotation','alpha'])assert.ok(Math.abs(a[key]-c[key])<1e-9);
  }
  const calls=[],ctx=new Proxy({}, {get:(_,k)=>(...args)=>calls.push([k,...args]),set:()=>true}),scale=x=>x*50;
  for(const type of Object.keys(actionCore.LINGERING_GROUND_ART))for(const shape of ['sphere','cube','cylinder','emanation']){
    calls.length=0;actionCore.drawLingeringEffect(ctx,{type,area:{shape,x:4,y:4,size:4,width:2,angle:0}},1300,scale,scale,50);
    assert.ok(calls.some(c=>c[0]==='clip'),type+'/'+shape);
  }
});

await test('огненный взрыв: единый фронт расходится из центра и затухает',()=>{
  let core=0,front=0;
  for(let i=0;i<=100;i++){
    const p=i/100,v=actionCore.fireExplosionState(p);
    assert.ok(v.radius>=core-1e-9&&v.frontRadius>=front-1e-9);
    assert.ok(v.radius<=1&&v.frontRadius<=1);
    for(const alpha of [v.coreAlpha,v.frontAlpha,v.smokeAlpha])assert.ok(alpha>=0&&alpha<=1);
    core=v.radius;front=v.frontRadius;
  }
  assert.equal(actionCore.fireExplosionState(0).coreAlpha,0);
  assert.equal(actionCore.fireExplosionState(1).frontAlpha,0);
  for(let i=0;i<20;i++){
    const layer=actionCore.fireExplosionFrontState(i%8,.2),later=actionCore.fireExplosionFrontState(i%8,.6);
    assert.equal(layer.angle,later.angle);assert.notEqual(layer.flicker,later.flicker);
    const early=actionCore.fireExplosionEmberState(i,.2),late=actionCore.fireExplosionEmberState(i,.6);
    assert.ok(Math.abs(early.x*late.y-early.y*late.x)<1e-9,'искры движутся по прямым лучам');
    assert.ok(Math.hypot(late.x,late.y)>=Math.hypot(early.x,early.y));
  }
});

await test('длительные эффекты: свои ресурсы для каждого типа и формы с обрезкой',async()=>{
  const prior=globalThis.Image;
  globalThis.Image=class {constructor(){this.width=this.naturalWidth=768;this.height=this.naturalHeight=768;} set src(value){this.url=value;this.onload?.();}};
  try {
    const isolated=await import(moduleUrl('js/core/map-actions.js')+'?ground-assets-test');
    isolated.primeEffectArt();
    const calls=[],ctx=new Proxy({}, {get:(_,k)=>k==='createRadialGradient'||k==='createLinearGradient'?()=>({addColorStop(){}}):(...args)=>calls.push([k,...args]),set:()=>true}),scale=x=>x*40;
    for(const [type,asset] of Object.entries(isolated.LINGERING_GROUND_ART))for(const shape of ['sphere','cube','cylinder','emanation']) {
      calls.length=0;isolated.drawLingeringEffect(ctx,{type,area:{shape,x:5,y:5,size:3,width:2,angle:0}},1200,scale,scale,40);
      assert.ok(calls.some(c=>c[0]==='clip'),`${type}/${shape}: область ограничена`);
      assert.ok(calls.some(c=>c[0]==='drawImage'&&c[1]?.url===isolated.EFFECT_ART[asset]),`${type}/${shape}: своя основа`);
      assert.ok(calls.filter(c=>c[0]==='drawImage').length>2,`${type}/${shape}: есть отдельные слои`);
    }
    // Отдельное попадание и область рисуют один взрыв, после достижения цели.
    const source={x:1,y:1},target={x:5,y:5},area={shape:'sphere',x:5,y:5,size:3,width:1,angle:0};
    const payload={source,targets:[target],areas:[area],type:'fire',projectile:true,boundary:false};
    const duration=isolated.actionEffectDuration(payload),arrival=isolated.projectileArrival(source,target);
    calls.length=0;isolated.drawActionEffect(ctx,payload,(arrival+250)/duration,scale,scale,40);
    assert.equal(calls.filter(c=>c[0]==='drawImage'&&c[1]?.url===isolated.EFFECT_ART.fireExplosionFront).length,9,'один основной фронт и восемь независимых секторов, без повторного попадания');
    calls.length=0;isolated.drawActionEffect(ctx,payload,(arrival-20)/duration,scale,scale,40);
    assert.ok(!calls.some(c=>c[0]==='drawImage'&&c[1]?.url===isolated.EFFECT_ART.fireExplosionFront),'взрыв ждёт снаряд');
    calls.length=0;isolated.drawActionEffect(ctx,{...payload,areas:[]},(arrival+250)/duration,scale,scale,40);
    assert.equal(calls.filter(c=>c[0]==='drawImage'&&c[1]?.url===isolated.EFFECT_ART.fireExplosionFront).length,9,'один фронт и восемь секторов при прямом попадании');
  } finally {if(prior===undefined)delete globalThis.Image;else globalThis.Image=prior;}
});

await test('рамка героя: проверка значений и применение только к связанным фишкам',async()=>{
  const {heroFrameSettings,applyHeroFrameToTokens,sanitizeHeroFramePatch,FRAME_STYLES}=await import('../js/core/token-art.js');
  const {sanitizeHeroPatch,buildExposure,Room}=await import('../server-room.mjs');
  const hero={id:'heroA',color:'#aabbcc'},maps=[{id:'one',tokens:[{type:'player',refId:'heroA',frameColor:'#123456',frameStyle:'wood'}, {type:'player',refId:'heroB',frameStyle:'stone'}, {type:'npc',refId:'heroA',frameStyle:'stone'}]},{id:'two',tokens:[{type:'player',refId:'heroA',frameStyle:'metal'}]}];
  assert.deepEqual(heroFrameSettings(hero,maps),{frameColor:'#123456',frameStyle:'wood'});
  assert.deepEqual(sanitizeHeroFramePatch({frameColor:'red',frameStyle:'invalid'}),{});
  assert.deepEqual(sanitizeHeroPatch({frameColor:'#abcdef',frameStyle:'crystal',id:'other'}),{frameColor:'#abcdef',frameStyle:'crystal'});
  assert.deepEqual(sanitizeHeroPatch({frameColor:'url(evil)',frameStyle:'url(evil)'}),{});
  assert.equal(FRAME_STYLES.length,5);
  assert.equal(applyHeroFrameToTokens(maps,'heroA',{frameStyle:'crystal'}),true);
  assert.equal(maps[0].tokens[0].frameColor,'#123456');assert.equal(maps[1].tokens[0].frameStyle,'crystal');
  assert.equal(maps[0].tokens[1].frameStyle,'stone');assert.equal(maps[0].tokens[2].frameStyle,'stone');
  assert.equal(applyHeroFrameToTokens(maps,'heroA',{frameStyle:'crystal'}),false);
  const exposure=buildExposure({heroes:[hero],maps});assert.equal(exposure.heroes[0].frameColor,'#123456');assert.equal(exposure.heroes[0].frameStyle,'crystal');
  const room=new Room(()=>{});room.campaign={heroes:[hero],maps};
  assert.ok(room.applyHeroPatch('heroA',{frameColor:'#abcdef'}));assert.equal(maps[1].tokens[0].frameColor,'#abcdef');
  assert.equal(room.applyHeroPatch('missing',{frameColor:'#000000'}),false);
});

await test('объекты: типы, хиты, препятствия зрения и безопасная передача', async () => {
  const {objectKind,objectVisionWalls,objectBlocksVision} = await import('../js/core/map-objects.js');
  const {newProp} = await import('../js/core/store.js');
  const {visionField,seesPoint} = await import('../js/features/map.js');
  const {buildExposure} = await import('../server-room.mjs');
  const chest=newProp({icon:'chest',inventory:'секрет',notes:'сокровища'}), column=newProp({icon:'pillar_round',x:4,y:2}), door=newProp({icon:'door',x:6,y:2});
  assert.equal(chest.hp,1);assert.equal(chest.maxHp,1);assert.equal(objectKind(chest),'interactive');assert.equal(objectKind(column),'decoration');
  assert.equal(objectKind({...column,objectKind:'interactive'}),'interactive');
  assert.equal(objectBlocksVision(column),true);assert.equal(objectBlocksVision(door),true);assert.equal(objectBlocksVision({...door,open:true}),false);
  const wall=objectVisionWalls([column]), f=visionField({ox:2.5,oy:2.5,radius:10,walls:wall});
  assert.equal(wall.length,4);assert.equal(seesPoint({x:2.5,y:2.5,radius:10,segs:wall.map(w=>({a:{x:w.x1,y:w.y1},b:{x:w.x2,y:w.y2}}))},7,2.5),false);
  assert.ok(f.pts.length>0);assert.notDeepEqual(objectVisionWalls([{...door,rotation:45}]),objectVisionWalls([door]));
  const area={id:'fx',label:'пламя',type:'fire',area:{shape:'sphere',x:2,y:2,size:1},enabled:true};
  const exposed=buildExposure({activeMapId:'m',maps:[{id:'m',props:[chest,{...column,hidden:true}],visionWalls:wall,lingeringEffects:[area,{...area,id:'secret',hidden:true}]}]}).maps[0];
  assert.equal(exposed.props.length,1);assert.equal(exposed.props[0].hp,1);assert.equal(exposed.props[0].inventory,undefined);assert.equal(exposed.props[0].notes,undefined);
  assert.equal(exposed.visionWalls.length,4);assert.deepEqual(exposed.lingeringEffects.map(x=>x.id),['fx']);
  const {createDungeonMap}=await import('../js/core/dungeon.js');
  const {dungeonRoomDecor,dungeonObjectVisionWalls}=await import('../js/core/map-objects.js');
  const dungeon=createDungeonMap('boss').dungeon, room=dungeon.rooms[0], decorations=dungeonRoomDecor(room);
  const index=decorations.findIndex(item=>item.name==='column-whole');assert.ok(index>=0);
  const before=dungeonObjectVisionWalls(dungeon).length;room.removedDecor=[index];assert.equal(dungeonObjectVisionWalls(dungeon).length,before-4);
  const snap=buildExposure({maps:[{id:'d',dungeon,props:[],tokens:[]}]}).maps[0];assert.deepEqual(snap.dungeon.rooms[0].removedDecor,[index]);
});

await test('состояния: все эффекты, движение, положение и синхронизация', async () => {
  const {ACTION_CONDITIONS}=await import('../js/core/map-actions.js');
  const {CONDITION_VISUALS,drawTokenConditions,tokenIsProne,tokenIsInvisible,applyHeroConditions,applyTokenConditions}=await import('../js/core/token-conditions.js');
  assert.deepEqual([...ACTION_CONDITIONS].sort(),Object.keys(CONDITION_VISUALS).sort());
  const draw=(time,reduced=false)=>{const ops=[];const ctx=new Proxy({}, {get:(_,k)=>k==='measureText'?()=>({width:20}):(...args)=>ops.push([k,...args]),set:()=>true});drawTokenConditions(ctx,{conditions:['Отравлен','Ошеломлён']},50,50,40,time,null,reduced);return ops;};
  assert.notDeepEqual(draw(100),draw(1100),'частицы движутся независимо');
  assert.deepEqual(draw(100,true),draw(1100,true),'уменьшение движения фиксирует кадр');
  assert.equal(tokenIsProne({conditions:['Сбит с ног']}),true);assert.equal(tokenIsInvisible({conditions:['Невидим']}),true);
  const a={id:'a',type:'player',refId:'h',conditions:[]}, b={id:'b',type:'player',refId:'h',conditions:[]}, other={id:'x',type:'npc',refId:'h',conditions:[]};
  const c={heroes:[{id:'h',conditions:[]}],maps:[{tokens:[a,other]},{tokens:[b]}],initiative:[{heroId:'h',conditions:[]},{tokenId:'x',conditions:[]}]};
  const changed=applyHeroConditions(c,'h',['Отравлен','Сбит с ног']);assert.equal(changed.maps,true);assert.deepEqual(a.conditions,b.conditions);assert.deepEqual(c.initiative[0].conditions,a.conditions);assert.deepEqual(other.conditions,[]);
  applyTokenConditions(c,other,['Испуган']);assert.deepEqual(other.conditions,['Испуган']);assert.deepEqual(c.initiative[1].conditions,['Испуган']);assert.deepEqual(a.conditions,['Отравлен','Сбит с ног']);
  const {Room,buildExposure,sanitizeHeroPatch}=await import('../server-room.mjs');const room=new Room(()=>{});room.campaign=c;room.applyHeroPatch('h',sanitizeHeroPatch({conditions:['Невидим',{},3]}));
  assert.deepEqual(a.conditions,['Невидим']);assert.deepEqual(b.conditions,['Невидим']);
  const exposed=buildExposure({maps:[{tokens:[a,{id:'hidden',hidden:true,conditions:['Отравлен']}]}]}).maps[0];
  assert.deepEqual(exposed.tokens[0].conditions,['Невидим']);assert.equal(exposed.tokens.length,1);
  const sw=fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');assert.ok(sw.includes('./js/core/token-conditions.js')&&sw.includes('./assets/img/effects/condition-poison-bubbles.webp'));
});

console.log(`\n${failed ? '✗' : '✓'} ${passed} прошло, ${failed} провалилось`);
process.exit(failed ? 1 : 0);
