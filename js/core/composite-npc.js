// Шаблон составного существа и его независимые экземпляры на карте.
export function defaultComposite() {
  return {version:2,hpMode:'parts-main',totalMode:'sum',totalHp:100,areaDamage:'once',partDeath:'dead',mainDeath:'all',mainPartId:'body',parts:[
    {id:'body',name:'Тело',x:0,y:0,cells:1,hp:50,image:''},
    {id:'head',name:'Голова',x:1,y:0,cells:1,hp:50,image:''},
  ]};
}
export function validateComposite(spec) {
  if(!spec || !Array.isArray(spec.parts)||spec.parts.length<2||spec.parts.length>20)return 'Нужно от 2 до 20 частей.';
  if(!['shared','parts-main','separate'].includes(spec.hpMode)||!['sum','manual'].includes(spec.totalMode)||!['once','each'].includes(spec.areaDamage)||!['dead','stay'].includes(spec.partDeath)||!['all','detach','stay'].includes(spec.mainDeath))return 'Проверьте правила существа.';
  const ids=new Set();
  for(const p of spec.parts){if(!p.id||ids.has(p.id)||!String(p.name||'').trim()||!Number.isInteger(p.hp)||p.hp<1||p.hp>99999||!Number.isInteger(p.x)||Math.abs(p.x)>8||!Number.isInteger(p.y)||Math.abs(p.y)>8||!Number.isInteger(p.cells)||p.cells<1||p.cells>4)return 'Проверьте названия, размеры, координаты и хиты частей.';ids.add(p.id);}
  if(!ids.has(spec.mainPartId))return 'Выберите основную часть.';
  const points=new Set();for(const p of spec.parts)for(let x=p.x;x<p.x+p.cells;x++)for(let y=p.y;y<p.y+p.cells;y++){const key=x+','+y;if(points.has(key))return 'Части не должны перекрываться.';points.add(key);}
  const max=spec.totalMode==='sum'?spec.parts.reduce((a,p)=>a+p.hp,0):spec.totalHp;
  if(!Number.isInteger(max)||max<1||max>99999)return 'Общие хиты должны быть от 1 до 99999.';
  return '';
}
export function instantiateComposite(spec,npc,map,anchor,makeToken,uid) {
  const error=validateComposite(spec);if(error)throw Error(error);
  const main=spec.parts.find(p=>p.id===spec.mainPartId), max=spec.totalMode==='sum'?spec.parts.reduce((a,p)=>a+p.hp,0):spec.totalHp;
  const groupId=uid('group_');
  const tokens=spec.parts.map(p=>{
    const x=anchor.x+p.x-main.x,y=anchor.y+p.y-main.y;
    if(x<0||y<0||x+p.cells>map.cols||y+p.cells>map.rows)throw Error('Все части должны помещаться на карте. Выберите другое место.');
    const primary=p.id===main.id,shared=spec.hpMode==='shared';
    return makeToken({compositeInstanceId:groupId,compositePartId:p.id,name:primary?npc.name:p.name,type:primary?'npc':'mob',refId:primary?npc.id:'',x,y,cells:p.cells,hp:primary||shared?max:p.hp,maxHp:primary||shared?max:p.hp,ac:npc.ac||10,color:npc.color||'#8fae7d',image:p.image||npc.tokenImage||npc.portrait||''});
  });
  const mainToken=tokens[spec.parts.findIndex(p=>p.id===main.id)];
  return {tokens,group:{id:groupId,name:npc.name,kind:'composite',version:2,mainTokenId:mainToken.id,tokenIds:tokens.map(t=>t.id),hp:max,maxHp:max,hpMode:spec.hpMode,areaDamage:spec.areaDamage,partDeath:spec.partDeath,mainDeath:spec.mainDeath}};
}
