// Группы привязаны к карте и используют id фишек, а не имена или записи бестиария.
export function mapGroups(map) { return Array.isArray(map?.tokenGroups) ? map.tokenGroups : []; }
export function groupMembers(map, group) {
  const ids=new Set(group?.tokenIds||[]);
  return (map?.tokens||[]).filter(t=>ids.has(t.id));
}
export function playerGroup(map) { return (map?.tokens||[]).filter(t=>t.type==='player'); }
export function compositeForToken(map,tokenId) { return mapGroups(map).find(g=>g.kind==='composite' && g.tokenIds?.includes(tokenId)) || null; }
// Общие хиты уменьшаются на итоговый фактический урон по части; лечение части
// возвращает те же хиты общему запасу. Прямое изменение общего запаса не лечит части.
export function applyCompositeDelta(map,token,oldHp,amountDelta = null, options = {}) {
  const group=compositeForToken(map,token?.id);if(!group)return null;
  const delta=amountDelta==null?(Number(token.hp)||0)-(Number(oldHp)||0):amountDelta;
  if(group.version!==2){group.hp=Math.max(0,Math.min(Number(group.maxHp)||1,(Number(group.hp)||0)+delta));return group;}
  const main=(map.tokens||[]).find(t=>t.id===group.mainTokenId);if(!main)return group;
  const isMain=main.id===token.id;
  if(isMain&&options.suppressMain) main.hp=Number(oldHp)||0;
  else if(!isMain && !options.suppressMain && group.hpMode!=='separate') main.hp=Math.max(0,Math.min(main.maxHp,(Number(main.hp)||0)+delta));
  if(!isMain && group.hpMode!=='shared' && group.partDeath==='dead')token.dead=token.hp<=0;
  if(!isMain && group.partDeath==='stay')token.dead=false;
  group.hp=main.hp;group.maxHp=main.maxHp;
  if(group.hpMode==='shared')for(const part of groupMembers(map,group)){if(part===main)continue;part.hp=main.hp;part.maxHp=main.maxHp;}
  if(main.hp<=0){
    main.dead=group.mainDeath!=='stay';
    if(group.mainDeath==='all')for(const part of groupMembers(map,group)){if(part!==main&&!part.dead){part.dead=true;part.deadByMain=true;}}
    if(group.mainDeath==='detach'){group.kind='group';group.detached=true;}
  }else {
    main.dead=false;
    for(const part of groupMembers(map,group))if(part.deadByMain){part.deadByMain=false;part.dead=part.hp<=0&&group.partDeath==='dead';}
  }
  return group;
}
// Перемещение сохраняет взаимное расположение и ограничивается границами всех фишек.
export function groupTranslation(map, origins, dx, dy) {
  if(!origins.length)return {dx:0,dy:0};
  const minX=Math.max(...origins.map(o=>-o.x)), maxX=Math.min(...origins.map(o=>map.cols-o.cells-o.x));
  const minY=Math.max(...origins.map(o=>-o.y)), maxY=Math.min(...origins.map(o=>map.rows-o.cells-o.y));
  return {dx:Math.max(minX,Math.min(maxX,dx)) || 0,dy:Math.max(minY,Math.min(maxY,dy)) || 0};
}

// При отделении частей общий ход распадается на независимые строки, если он существовал.
export function syncCompositeInitiative(c,map,group,makeId) {
  if(!group)return;
  if(group.detached){
    const rows=(c.initiative||[]).filter(cb=>cb.groupId===group.id&&cb.groupMapId===map.id);
    const members=groupMembers(map,group).filter(t=>t.id!==group.mainTokenId&&!t.dead);
    const existing=new Set((c.initiative||[]).map(cb=>cb.tokenId).filter(Boolean));
    const additions=rows.length?members.filter(t=>!existing.has(t.id)).map(t=>({id:makeId('cb_'),name:t.name,init:rows[0].init||0,bonus:t.init||0,hp:t.hp,maxHp:t.maxHp,ac:t.ac,isPc:false,tokenId:t.id,conditions:[...(t.conditions||[])],notes:'Отделившаяся часть'})):[];
    c.initiative=(c.initiative||[]).filter(cb=>!rows.includes(cb));c.initiative.push(...additions);
    if(rows.some(cb=>cb.id===c.meta?.activeCombatantId)){c.meta.activeCombatantId=additions[0]?.id||c.initiative[0]?.id||null;c.saveMeta?.();}
    map.tokenGroups=mapGroups(map).filter(g=>g!==group);
  } else {
    for(const cb of c.initiative||[]){
      if(cb.groupId===group.id&&cb.groupMapId===map.id){cb.hp=group.hp;cb.maxHp=group.maxHp;cb.groupKind=group.kind;}
      const part=group.version===2&&group.tokenIds.includes(cb.tokenId)&&map.tokens.find(t=>t.id===cb.tokenId);
      if(part){cb.hp=part.hp;cb.maxHp=part.maxHp;}
    }
  }
  c.saveInitiative?.();
}
