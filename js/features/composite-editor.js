import { el, uid, deepClone, imageToDataURL } from '../core/util.js';
import { btn, field, input, select, openModal, toast } from '../core/ui.js';
import { defaultComposite, validateComposite } from '../core/composite-npc.js';

export function openCompositeEditor(npc, onSave) {
  const draft=deepClone(npc.composite || defaultComposite());
  let selected=draft.parts[0].id,modal;
  const host=el('div',{class:'stack-2 composite-editor'});
  // Стили редактора поставляются вместе с модулем: старый кэш общей CSS
  // не должен ломать размеры фишек после обновления приложения.
  const editorStyles=`
    .composite-editor .composite-grid{display:grid;gap:2px;width:min(100%,360px);margin:0 auto;background:#3c3029;border:1px solid #3c3029;box-sizing:border-box}
    .composite-editor .composite-cell{min-width:0;min-height:0;width:100%;aspect-ratio:1;border:0;border-radius:0;padding:0;background:#211b18;cursor:pointer}
    .composite-editor .composite-cell:hover{background:#49382c}
    .composite-editor .composite-piece{position:relative;z-index:1;display:grid;place-items:center;min-width:0;min-height:0;width:100%;height:100%;padding:0;box-sizing:border-box;border:2px solid #81654b;border-radius:50%;overflow:hidden;background:radial-gradient(circle at 34% 30%,#654b41,#2d2323 72%);color:#fff;cursor:pointer}
    .composite-editor .composite-piece.main{border:3px solid #e2b05b}
    .composite-editor .composite-piece.selected{outline:2px solid #75e5d3;outline-offset:-5px}
    .composite-editor .composite-piece img{position:absolute;inset:0;display:block;width:100%;height:100%;max-width:none;object-fit:cover;border:0;border-radius:50%}
    .composite-editor .composite-piece span{position:relative;z-index:1;display:block;max-width:90%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:2px 4px;border-radius:4px;background:rgba(17,14,14,.8);color:#fff;font-size:11px;line-height:1.2}
  `;
  function draw(){
    let part=draft.parts.find(p=>p.id===selected)||draft.parts[0];selected=part.id;
    const options=(items,value,label,fn)=>select(items,value,{'aria-label':label,onchange:e=>{fn(e.target.value);draw();}});
    // Клетки — фон и точки размещения; каждая часть рисуется отдельно,
    // одним элементом поверх всего своего размера, а не по кружку на клетку.
    const left=Math.min(-4,...draft.parts.map(p=>p.x)),top=Math.min(-4,...draft.parts.map(p=>p.y));
    const right=Math.max(4,...draft.parts.map(p=>p.x+p.cells-1)),bottom=Math.max(4,...draft.parts.map(p=>p.y+p.cells-1));
    const cols=right-left+1;
    const grid=el('div',{class:'composite-grid',role:'grid','aria-label':'Расположение частей',style:{gridTemplateColumns:`repeat(${cols}, minmax(0, 1fr))`}});
    for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
      grid.append(el('button',{type:'button',class:'composite-cell',style:{gridColumn:String(x-left+1),gridRow:String(y-top+1)},title:`${x}, ${y}`,'aria-label':`Клетка ${x}, ${y}`,onclick:()=>{part.x=x;part.y=y;draw();}}));
    }
    for(const p of draft.parts){
      const image=p.image||(p.id===draft.mainPartId?(npc.tokenImage||npc.portrait||''):'');
      const piece=el('button',{type:'button',class:'composite-piece'+(p.id===selected?' selected':'')+(p.id===draft.mainPartId?' main':''),
        style:{gridColumn:`${p.x-left+1} / span ${p.cells}`,gridRow:`${p.y-top+1} / span ${p.cells}`},
        title:`${p.name} · ${p.cells} × ${p.cells}`,'aria-label':`Часть: ${p.name}`,onclick:()=>{selected=p.id;draw();}},
        image?el('img',{src:image,alt:''}):null,el('span',{},p.name));
      grid.append(piece);
    }
    const name=input(part.name,{'aria-label':'Название части',onchange:e=>{part.name=e.target.value;draw();}}),hp=input(String(part.hp),{type:'number',min:1,max:99999,step:1,'aria-label':'Хиты части',onchange:e=>{part.hp=Number(e.target.value);draw();}});
    const size=options([1,2,3,4].map(x=>({value:String(x),label:`${x} × ${x}`})),String(part.cells),'Размер части',v=>{part.cells=Number(v);});
    const upload=el('input',{type:'file',accept:'image/*',hidden:true,'aria-label':'Изображение части',onchange:async e=>{try{const file=e.target.files?.[0];if(file){part.image=await imageToDataURL(file,640);draw();}}catch{toast('Не удалось загрузить изображение.',{type:'warn'});}}});
    const hpMode=options([{value:'parts-main',label:'Хиты каждой части + основные хиты'},{value:'shared',label:'Только общие хиты'},{value:'separate',label:'Раздельные хиты, без переноса урона'}],draft.hpMode,'Режим хитов',v=>draft.hpMode=v);
    const totalMode=options([{value:'sum',label:'Сумма хитов всех частей'},{value:'manual',label:'Задать вручную'}],draft.totalMode,'Расчёт основных хитов',v=>draft.totalMode=v);
    const area=options([{value:'once',label:'Один раз — наибольший итоговый урон'},{value:'each',label:'За каждую задетую часть'}],draft.areaDamage,'Урон области',v=>draft.areaDamage=v);
    const partDeath=options([{value:'dead',label:'Часть повержена'},{value:'stay',label:'Остаётся действовать — решает мастер'}],draft.partDeath,'При нуле хитов части',v=>draft.partDeath=v);
    const mainDeath=options([{value:'all',label:'Все части повержены'},{value:'detach',label:'Части становятся самостоятельными'},{value:'stay',label:'Ничего автоматически — решает мастер'}],draft.mainDeath,'При нуле хитов тела',v=>draft.mainDeath=v);
    const total=input(String(draft.totalHp),{type:'number',min:1,max:99999,step:1,'aria-label':'Основные хиты вручную',onchange:e=>{draft.totalHp=Number(e.target.value);draw();}});
    const sum=draft.parts.reduce((n,p)=>n+(Number(p.hp)||0),0);
    host.replaceChildren(el('style',{},editorStyles),el('p',{class:'tiny muted'},'Выберите часть, затем укажите пустую клетку для её перемещения. Основная часть отмечена золотой рамкой. При размещении на карте все части появятся вместе.'),grid,
      el('div',{class:'row tight'},...draft.parts.map(p=>btn(p.name+(p.id===draft.mainPartId?' · основная':''),{size:'sm',cls:p.id===selected?'primary':'',onClick:()=>{selected=p.id;draw();}})),btn('＋ Часть',{size:'sm',onClick:()=>{if(draft.parts.length>=20){toast('Не больше 20 частей.',{type:'warn'});return;}const occupied=new Set();for(const p of draft.parts)for(let dx=0;dx<p.cells;dx++)for(let dy=0;dy<p.cells;dy++)occupied.add((p.x+dx)+','+(p.y+dy));let x=-4,y=-4;outer:for(y=-4;y<=4;y++)for(x=-4;x<=4;x++)if(!occupied.has(x+','+y))break outer;const p={id:uid('part_'),name:'Новая часть',x,y,cells:1,hp:10,image:''};draft.parts.push(p);selected=p.id;draw();}})),
      el('div',{class:'grid cols-2'},field('Название части',name),field('Хиты части',hp),field('Размер',size),el('div',{class:'field'},el('label',{},'Основная часть'),btn(part.id===draft.mainPartId?'Основная ✓':'Сделать основной',{size:'sm',onClick:()=>{draft.mainPartId=part.id;draw();}}))),
      el('div',{class:'row tight'},upload,btn(part.image?'Заменить изображение':'Изображение части',{size:'sm',onClick:()=>upload.click()}),part.image?btn('Убрать картинку',{size:'sm',onClick:()=>{part.image='';draw();}}):null,btn('Удалить часть',{size:'sm',cls:'danger',onClick:()=>{if(draft.parts.length<=2){toast('Нужно минимум две части.',{type:'warn'});return;}draft.parts=draft.parts.filter(p=>p.id!==part.id);if(draft.mainPartId===part.id)draft.mainPartId=draft.parts[0].id;selected=draft.parts[0].id;draw();}})),
      el('div',{class:'divider'}),field('Как считаются хиты',hpMode),field('Максимум основных хитов',totalMode),draft.totalMode==='manual'?field('Основные хиты',total):el('p',{class:'tiny muted'},`Сумма частей: ${sum} хитов. Основная фишка показывает весь этот запас.`),
      field('Если несколько частей попали под одну область',area),field('Когда хиты части равны нулю',partDeath),field('Когда хиты основной части равны нулю',mainDeath),
      el('p',{class:'tiny muted'},'При варианте «один раз» отдельные части получают свой урон, а основной запас — только наибольший итоговый урон из попавших частей. Лечение части при связанных хитах также восстанавливает основной запас. Правила применяются к новым экземплярам; уже размещённые не изменятся.'));
  }
  draw();modal=openModal({title:'Редактор составного существа',sub:'Части, их расположение и правила',size:'md',body:host,foot:[btn('Отмена',{onClick:()=>modal.close()}),btn('Сохранить',{cls:'primary',onClick:()=>{const error=validateComposite(draft);if(error){toast(error,{type:'warn'});return;}npc.composite=deepClone(draft);onSave?.();modal.close();}})]});
}
