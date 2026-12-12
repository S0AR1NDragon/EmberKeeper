// Encounter maps only use the party and the campaign's own bestiary.
import { newMap, newToken } from './store.js';

export const ENCOUNTER_TERRAINS = [
  {id:'street',label:'Городская улица',background:'assets/img/encounters/city-street.jpg',cols:30,rows:20,anchor:[15,10],rects:[[0,7,30,13],[12,0,18,20]]},
  {id:'alley',label:'Подворотня',background:'assets/img/encounters/alley.jpg',cols:30,rows:20,anchor:[12,8],rects:[[0,7,30,10],[11,0,15,20],[15,11,24,16]]},
  {id:'sewer',label:'Канализация',background:'assets/img/encounters/sewer.jpg',cols:30,rows:20,anchor:[14,7],rects:[[11,5,17,9],[17,8,19,13],[14,12,20,18],[20,5,24,9],[22,8,24,13],[5,9,11,11]]},
  {id:'forest',label:'Лесная дорога',background:'assets/battlemaps/forest-1.jpg',cols:30,rows:20,anchor:[18,11],rects:[[7,9,29,13],[15,7,22,16],[4,7,12,11]]},
  {id:'field',label:'Дорога в поле',background:'assets/battlemaps/field-1.jpg',cols:20,rows:20,anchor:[10,10],rects:[[3,3,17,17]]},
];
export const ENCOUNTER_FORMATIONS = [
  {id:'surround',label:'Окружили'}, {id:'pursuit',label:'Преследуют'},
  {id:'block',label:'Преградили путь'}, {id:'ambush',label:'Засада'},
];
const XP_THRESHOLDS={1:[25,50,75,100],2:[50,100,150,200],3:[75,150,225,400],4:[125,250,375,500],5:[250,500,750,1100],6:[300,600,900,1400],7:[350,750,1100,1700],8:[450,900,1400,2100],9:[550,1100,1600,2400],10:[600,1200,1900,2400],11:[800,1600,2400,3600],12:[1000,2000,3000,4500],13:[1100,2200,3400,5100],14:[1250,2500,3800,5700],15:[1400,2800,4300,6400],16:[1600,3200,4800,7200],17:[2000,3900,5900,8800],18:[2100,4200,6300,9500],19:[2400,4900,7300,10900],20:[2800,5700,8500,12700]};
const pick=(arr,random)=>arr[Math.min(arr.length-1,Math.floor(random()*arr.length))];
const sizeOf=record=>({'Большой':2,'Огромный':3,'Громадный':4}[record.size] || 1);
const open=(t,x,y)=>t.rects.some(([x1,y1,x2,y2])=>x>=x1 && x<x2 && y>=y1 && y<y2);
export function planEncounterMap(c,{terrain='random',formation='random',difficulty='random',partyLevel=3,xpForCr,random=Math.random}={}) {
  const heroes=(c.heroes || []).filter(h=>h.inParty!==false && h.id);
  if(!heroes.length)throw new Error('В партии нет героев. Сначала добавьте героев в раздел «Герои».');
  if(heroes.length>12)throw new Error('Для автоматической расстановки поддерживается до 12 героев в партии.');
  const terrains=ENCOUNTER_TERRAINS.filter(t=>t.id===terrain);
  const template=terrain==='random'?pick(ENCOUNTER_TERRAINS,random):terrains[0];
  if(!template)throw new Error('Неизвестный тип местности.');
  const formations=ENCOUNTER_FORMATIONS.filter(f=>f.id===formation);
  const layout=formation==='random'?pick(ENCOUNTER_FORMATIONS,random):formations[0];
  if(!layout)throw new Error('Неизвестный тип стычки.');
  const difficultyIndex=difficulty==='random'?Math.floor(random()*4):Number(difficulty);
  if(!Number.isInteger(difficultyIndex) || difficultyIndex<0 || difficultyIndex>3)throw new Error('Неизвестная сложность.');
  const level=Math.max(1,Math.min(20,Number(partyLevel)||3));
  const target=XP_THRESHOLDS[Math.round(level)][difficultyIndex]*heroes.length;
  const records=(c.homebrew || []).filter(m=>m.id && (m.n||m.name)).map(m=>({record:m,xp:Number(m.xp)>0?Number(m.xp):Number(xpForCr?.(m.cr))||0})).filter(m=>m.xp>0);
  if(!records.length)throw new Error('В личном бестиарии нет существ с известным ОП. Добавьте существ в «Бестиарий» и повторите.');
  const pool=records.filter(m=>m.xp<=target*1.1);
  if(!pool.length)throw new Error('В личном бестиарии нет подходящих существ для этого бюджета. Понизьте ОП существ или выберите более высокую сложность.');
  const selected=[];let spent=0;
  const adjusted=(xp,count)=>{
    const multipliers=[1,1.5,2,2.5,3,4];
    let index=count<=1?0:count===2?1:count<=6?2:count<=10?3:count<=14?4:5;
    if(heroes.length<3)index=Math.min(5,index+1);else if(heroes.length>5)index=Math.max(0,index-1);
    return xp*multipliers[index];
  };
  while(selected.length<16 && adjusted(spent,selected.length)<target*.85){
    const eligible=pool.filter(m=>adjusted(spent+m.xp,selected.length+1)<=target*1.1);
    if(!eligible.length)break;
    const m=pick(eligible,random);selected.push(m);spent+=m.xp;
  }
  if(!selected.length)throw new Error('Не удалось подобрать врагов по бюджету.');
  const occupied=new Set(), positions=[];
  const center={x:template.anchor[0],y:template.anchor[1]};
  function place(size,role,index) {
    const candidates=[];
    for(let y=0;y<=template.rows-size;y++)for(let x=0;x<=template.cols-size;x++){
      let valid=true;
      for(let dy=0;dy<size && valid;dy++)for(let dx=0;dx<size;dx++)if(!open(template,x+dx,y+dy)||occupied.has(`${x+dx},${y+dy}`)){valid=false;break;}
      if(!valid)continue;
      const dx=x+size/2-center.x,dy=y+size/2-center.y, distance=Math.hypot(dx,dy);
      let score;
      if(role==='hero') score=-distance;
      else if(layout.id==='surround'){const angle=index*2.399963;score=(dx*Math.cos(angle)+dy*Math.sin(angle))*1.5-distance*.15;}
      else if(layout.id==='pursuit') score=-dx-Math.abs(dy)*.5;
      else if(layout.id==='block') score=dx-Math.abs(dy)*.5;
      else score=(index%2===0?dy:-dy)*1.5-distance*.2;
      candidates.push({x,y,score:score+random()*.8});
    }
    candidates.sort((a,b)=>b.score-a.score);
    const chosen=candidates[0];if(!chosen)throw new Error('Недостаточно свободного места для существ на этой карте. Попробуйте другую местность или уменьшите сложность.');
    for(let dy=0;dy<size;dy++)for(let dx=0;dx<size;dx++)occupied.add(`${chosen.x+dx},${chosen.y+dy}`);
    positions.push({x:chosen.x,y:chosen.y,size});return chosen;
  }
  const placements=heroes.map((record,i)=>({record,kind:'player',point:place(1,'hero',i)}));
  selected.forEach(({record},i)=>placements.push({record,kind:'mob',point:place(sizeOf(record),'mob',i)}));
  return {template,layout,difficultyIndex,level,target,spent,adjustedXp:adjusted(spent,selected.length),heroes,selected,placements,positions};
}
export function mapFromEncounter(plan,{monsterImage=()=>''}={}) {
  const m=newMap(`Стычка · ${plan.template.label}`,{cols:plan.template.cols,rows:plan.template.rows,background:plan.template.background});
  m.fogOn=false;m.visionMode=false;
  m.notes=`${plan.layout.label} · уровень ${plan.level} · скорректированный опыт ${plan.adjustedXp}/${plan.target}. Подбор приблизительный; проверьте баланс и расстановку.`;
  m.tokens=plan.placements.map(({record,kind,point})=>{
    const player=kind==='player', hp=Number(record.hp ?? record.maxHp ?? 10);
    return newToken({x:point.x,y:point.y,cells:player?1:sizeOf(record),type:kind,refId:record.id,name:record.name||record.n,hp:Number.isFinite(hp)?hp:10,maxHp:player?(Number(record.maxHp)||10):(Number.isFinite(hp)?hp:10),ac:Number(record.ac)||10,init:Number(record.initiative||record.init)||0,color:record.color || (player?'#d99b4a':'#7c2a2c'),image:player?(record.tokenImage||record.portrait||''):monsterImage(record),visionFt:Number(record.darkvision)||0,hidden:!player && plan.layout.id==='ambush'});
  });
  return m;
}
