// Визуальные состояния фишек. Эффекты не меняют правила боя или поворот токена.
export const CONDITION_VISUALS = {
  'Отравлен':      {color:'#a4f438', art:'condition-poison-bubbles', motion:'rise', symbol:'●'},
  'Испуган':       {color:'#be87e7', art:'teleport-shadow-detail', motion:'tremble', symbol:'!'},
  'Ошеломлён':     {color:'#ffdf82', art:'sigil-spark', motion:'orbit', symbol:'✦'},
  'Сбит с ног':    {color:'#cbb59c', art:'stone-fragment', motion:'settle', symbol:'↷'},
  'Схвачен':       {color:'#e0aa74', art:'metal-fragment', motion:'bind', symbol:'⌁'},
  'Невидим':       {color:'#a0d5e8', art:'layer-ethereal', motion:'fade', symbol:'◌'},
  'Ослеплён':      {color:'#eee2c8', art:'radiant-feather', motion:'blink', symbol:'×'},
  'Замедлен':      {color:'#89c9e8', art:'ice-shard', motion:'slow', symbol:'◷'},
  'Очарован':      {color:'#f4a5ca', art:'petal-sprite', motion:'orbit', symbol:'♥'},
  'Без сознания':  {color:'#b5a4d8', art:'teleport-mist-detail', motion:'sleep', symbol:'z'},
  'Парализован':   {color:'#a8c8f0', art:'bolt-storm', motion:'tremble', symbol:'ϟ'},
  'Окаменел':      {color:'#c0b9ab', art:'stone-fragment', motion:'settle', symbol:'◆'},
  'Истощён':       {color:'#c7a480', art:'smoke-plume', motion:'fade', symbol:'↓'},
  'Глухой':        {color:'#e7c994', art:'thunder-wave', motion:'pulse', symbol:'∿'},
  'Опутан':        {color:'#a9d088', art:'healing-leaf', motion:'bind', symbol:'⌁'},
  'Недеспособен':  {color:'#d2a9bd', art:'psychic-wisp', motion:'slow', symbol:'−'},
};

export function tokenConditions(token) {
  return [...new Set((Array.isArray(token?.conditions) ? token.conditions : []).filter(c => typeof c === 'string' && CONDITION_VISUALS[c]))];
}
export function tokenIsProne(token) { return tokenConditions(token).includes('Сбит с ног'); }
export function tokenIsInvisible(token) { return tokenConditions(token).includes('Невидим'); }

const artCache = new Map();
function getArt(name, onReady) {
  if (typeof Image === 'undefined') return null;
  let entry=artCache.get(name);
  if (entry && !(entry.image instanceof Image)) { artCache.delete(name); entry=null; }
  if (!entry) {
    const image=new Image();entry={image,ready:false,failed:false,listeners:new Set()};artCache.set(name,entry);
    image.onload=()=>{entry.ready=true;for(const fn of entry.listeners)fn();entry.listeners.clear();};
    image.onerror=()=>{entry.failed=true;entry.listeners.clear();};
    image.src=`assets/img/effects/${name}.webp`;
  }
  if(!entry.ready&&!entry.failed&&onReady)entry.listeners.add(onReady);
  return entry.ready ? entry.image : null;
}
function sprite(ctx,img,x,y,w,h,alpha,angle=0) {
  if(!img)return;
  ctx.save();ctx.globalCompositeOperation='screen';ctx.globalAlpha=alpha;ctx.translate(x,y);ctx.rotate(angle);ctx.drawImage(img,-w/2,-h/2,w,h);ctx.restore();
}
// Внешние слои и отдельные частицы живут отдельно от портрета и потому
// остаются видимыми на границе тумана, даже если сама фишка вне обзора.
export function drawTokenConditions(ctx, token, cx, cy, r, time=0, onReady=null, reduced=false) {
  const conditions=tokenConditions(token);if(!conditions.length||r<2)return;
  const t=reduced?0:time/1000;
  ctx.save();
  conditions.forEach((condition,index)=>{
    const cfg=CONDITION_VISUALS[condition], phase=index*1.43, angle=phase+t*(cfg.motion==='slow'?.25:.55);
    const img=getArt(cfg.art,onReady);
    // Большие фактурные слои ограничены тремя первыми состояниями, чтобы
    // множество статусов не перекрывало сам портрет. Остальные всё равно
    // имеют собственные движущиеся частицы и текстовые подписи.
    if(index<3) {
      if(condition==='Отравлен') {
        const rise=(t*.24)%1;
        sprite(ctx,img,cx-r*1.10,cy-r*.06-rise*r*.23,r*1.05,r*2.0,.9,Math.sin(t*.65)*.06);
        sprite(ctx,img,cx+r*1.10,cy+r*.18-((rise+.53)%1)*r*.28,r*.88,r*1.7,.8,-.12);
      } else {
        const wobble=Math.sin(t*1.3+phase)*r*.08;
        sprite(ctx,img,cx+Math.cos(angle)*r*1.17,cy+Math.sin(angle)*r*1.17+wobble,r*1.2,r*1.2,.72,angle);
        sprite(ctx,img,cx-Math.cos(angle)*r*1.17,cy-Math.sin(angle)*r*1.17-wobble,r*.85,r*.85,.55,-angle);
      }
    }
    // Частицы движутся независимо от текстур: пузырьки всплывают, искры
    // вращаются, крошка осыпается, путы покачиваются.
    for(let j=0;j<4;j++) {
      const p=(t*(cfg.motion==='slow'?.12:cfg.motion==='rise'?.30:.22)+j/4+index*.17)%1;
      let x,y;
      if(cfg.motion==='rise'||cfg.motion==='sleep') {x=cx+(j%2?1:-1)*r*(.85+.12*Math.sin(t+j));y=cy+r*(.55-1.45*p);}
      else if(cfg.motion==='settle') {x=cx+r*Math.cos(j*1.7+phase)*(.85+p*.25);y=cy+r*(.45+p*.65);}
      else {const a=j*Math.PI/2+angle;x=cx+Math.cos(a)*r*(1.03+.12*Math.sin(t*1.3+j));y=cy+Math.sin(a)*r*(1.03+.12*Math.sin(t*1.3+j));}
      const size=Math.max(2,Math.min(7,r*(.08+.022*(j%2))));
      ctx.save();ctx.globalAlpha=.45+.4*Math.sin(Math.PI*p);ctx.strokeStyle=cfg.color;ctx.fillStyle=cfg.color;ctx.lineWidth=Math.max(.7,r*.025);
      if(condition==='Отравлен') {ctx.beginPath();ctx.arc(x,y,size*1.45,0,Math.PI*2);ctx.stroke();ctx.beginPath();ctx.arc(x-size*.35,y-size*.4,size*.23,0,Math.PI*2);ctx.fill();}
      else if(j<2) {
        ctx.font=`700 ${Math.max(10,Math.min(22,r*.33))}px sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.shadowColor=cfg.color;ctx.shadowBlur=Math.max(2,r*.12);ctx.fillText(cfg.symbol,x,y);
      } else {ctx.beginPath();ctx.moveTo(x-size,y);ctx.lineTo(x+size,y);ctx.moveTo(x,y-size);ctx.lineTo(x,y+size);ctx.stroke();}
      ctx.restore();
    }
  });
  ctx.restore();
}

export function drawConditionLabels(ctx,token,cx,cy,r) {
  const conditions=tokenConditions(token);if(!conditions.length||r<10)return;
  const labels=conditions.slice(0,3);if(conditions.length>3)labels.push(`+${conditions.length-3}`);
  ctx.save();ctx.font=`700 ${Math.max(8,Math.min(11,r*.27))}px sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';
  let y=cy-r*1.14-(labels.length-1)*12;
  for(const label of labels) {
    const w=ctx.measureText(label).width+10, x=cx-w/2;
    ctx.fillStyle='rgba(12,10,12,.88)';ctx.fillRect(x,y-6,w,12);
    ctx.fillStyle=CONDITION_VISUALS[label]?.color||'#eee1c9';ctx.fillText(label,cx,y);y+=13;
  }
  ctx.restore();
}

// Переносим состояния только между действительно связанными записями;
// одноимённые существа из бестиария остаются независимыми.
export function normalizeConditions(values) {
  return [...new Set((Array.isArray(values) ? values : []).filter(v=>typeof v==='string').map(v=>v.slice(0,80)).filter(Boolean))].slice(0,32);
}
function replaceConditions(target, conditions) {
  if (JSON.stringify(target.conditions || []) === JSON.stringify(conditions)) return false;
  target.conditions=[...conditions];return true;
}
export function applyHeroConditions(c, heroId, values) {
  const list=normalizeConditions(values), result={heroes:false,maps:false,initiative:false};
  if(!c||!heroId)return result;
  const hero=(c.heroes||[]).find(h=>h.id===heroId);
  if(hero)result.heroes=replaceConditions(hero,list);
  const ids=new Set();
  for(const map of c.maps||[])for(const t of map.tokens||[])if(t.type==='player'&&t.refId===heroId){ids.add(t.id);result.maps=replaceConditions(t,list)||result.maps;}
  for(const cb of c.initiative||[])if(cb.heroId===heroId||ids.has(cb.tokenId))result.initiative=replaceConditions(cb,list)||result.initiative;
  return result;
}
export function applyTokenConditions(c, token, values) {
  const list=normalizeConditions(values),result={heroes:false,maps:false,initiative:false};
  if(!c||!token)return result;
  if(token.type==='player'&&token.refId)return applyHeroConditions(c,token.refId,list);
  result.maps=replaceConditions(token,list);
  for(const cb of c.initiative||[])if(cb.tokenId===token.id)result.initiative=replaceConditions(cb,list)||result.initiative;
  return result;
}
