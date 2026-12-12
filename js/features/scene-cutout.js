import { el } from '../core/util.js';
import { btn, openModal, toastWarn } from '../core/ui.js';
import { removeConnectedColor } from '../core/scene-cutout.js';

// Все правки находятся в памяти до нажатия «Применить».
export function openSceneCutout(src, onApply, originalSrc = src) {
  const img=new Image();
  img.onload=()=>{
    if (originalSrc && originalSrc !== src) {
      const base = new Image();
      base.onload = () => init(base);
      base.onerror = () => { toastWarn('Оригинал не удалось открыть — покажем текущую картинку.'); init(img); };
      base.src = originalSrc;
    } else init(img);
  };
  function init(base) {
    const scale=Math.min(1,1400/Math.max(img.width,img.height));
    const canvas=el('canvas',{class:'scene-cutout-canvas',width:Math.max(1,Math.round(img.width*scale)),height:Math.max(1,Math.round(img.height*scale))});
    const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,canvas.width,canvas.height);
    let original,working;
    try { working=ctx.getImageData(0,0,canvas.width,canvas.height);ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(base,0,0,canvas.width,canvas.height);original=ctx.getImageData(0,0,canvas.width,canvas.height);ctx.putImageData(working,0,0); } catch { toastWarn('Невозможно обработать это изображение. Сначала загрузите файл.');return; }
    let mode='magic',history=[],painting=false,last=null,worker=null,busy=false,closed=false,showOriginal=false;
    const tolerance=el('input',{type:'range',min:'0',max:'150',value:'35','aria-label':'Допуск цвета'});
    const size=el('input',{type:'range',min:'4',max:'120',value:'30','aria-label':'Размер кисти'});
    const info=el('div',{class:'tiny muted',role:'status'},'Автоматическое выделение работает на устройстве. При необходимости восстановите детали или сотрите остатки фона.');
    const buttons=[];
    const cursor=el('span',{class:'scene-brush-cursor','aria-hidden':'true',hidden:true});
    const canvasWrap=el('div',{class:'scene-cutout-image'},canvas,cursor);
    let pointer=null;
    function updateCursor() {
      const active=!!pointer && !busy && !showOriginal && (mode==='erase'||mode==='restore');
      canvas.classList.toggle('brush-active',!busy&&!showOriginal&&(mode==='erase'||mode==='restore'));
      cursor.hidden=!active;if(!active)return;
      const r=canvas.getBoundingClientRect(),parent=canvasWrap.getBoundingClientRect();
      if(!r.width||!r.height){cursor.hidden=true;return;}
      const x=pointer.x-r.left,y=pointer.y-r.top;
      if(x<0||y<0||x>r.width||y>r.height){cursor.hidden=true;return;}
      Object.assign(cursor.style,{left:(pointer.x-parent.left)+'px',top:(pointer.y-parent.top)+'px',width:(Number(size.value)*r.width/canvas.width)+'px',height:(Number(size.value)*r.height/canvas.height)+'px'});
    }
    size.addEventListener('input',updateCursor);
    const setMode=m=>{mode=m;buttons.forEach(b=>b.classList.toggle('primary',b.dataset.mode===m));updateCursor();};
    for(const [id,label] of [['magic','Волшебная палочка'],['erase','Стереть'],['restore','Восстановить']]){const b=btn(label,{size:'sm',onClick:()=>setMode(id)});b.dataset.mode=id;buttons.push(b);}
    const save=()=>{history.push(working.data.slice());if(history.length>12)history.shift();};
    const render=()=>ctx.putImageData(working,0,0);
    function point(e){const r=canvas.getBoundingClientRect();return {x:Math.max(0,Math.min(canvas.width-1,(e.clientX-r.left)*canvas.width/r.width)),y:Math.max(0,Math.min(canvas.height-1,(e.clientY-r.top)*canvas.height/r.height))};}
    function brush(a,b){const radius=Number(size.value)/2,dist=Math.hypot(b.x-a.x,b.y-a.y),steps=Math.max(1,Math.ceil(dist/(radius/2)));for(let n=0;n<=steps;n++){const x=a.x+(b.x-a.x)*n/steps,y=a.y+(b.y-a.y)*n/steps;for(let yy=Math.max(0,Math.floor(y-radius));yy<=Math.min(canvas.height-1,Math.ceil(y+radius));yy++)for(let xx=Math.max(0,Math.floor(x-radius));xx<=Math.min(canvas.width-1,Math.ceil(x+radius));xx++)if((xx-x)**2+(yy-y)**2<=radius**2){const p=(yy*canvas.width+xx)*4;working.data[p+3]=mode==='erase'?0:original.data[p+3];}}render();}
    canvas.addEventListener('pointerenter',e=>{pointer={x:e.clientX,y:e.clientY};updateCursor();});
    canvas.addEventListener('pointerleave',()=>{pointer=null;updateCursor();});
    canvas.addEventListener('pointerdown',e=>{pointer={x:e.clientX,y:e.clientY};updateCursor();if(busy||showOriginal)return;e.preventDefault();save();const p=point(e);if(mode==='magic'){removeConnectedColor(working.data,canvas.width,canvas.height,p.x,p.y,Number(tolerance.value));render();return;}painting=true;last=p;canvas.setPointerCapture?.(e.pointerId);brush(p,p);});
    canvas.addEventListener('pointermove',e=>{pointer={x:e.clientX,y:e.clientY};updateCursor();if(!painting)return;const p=point(e);brush(last,p);last=p;});
    for(const evt of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(evt,()=>{painting=false;last=null;});
    const automatic=btn('Выделить объект',{size:'sm',cls:'primary',onClick:runAutomatic});
    const apply=btn('Применить',{cls:'primary',onClick:()=>{if(!busy){onApply(canvas.toDataURL('image/png'));m.close();}}});
    const compare=btn('Показать оригинал',{size:'sm',onClick:()=>{showOriginal=!showOriginal;compare.textContent=showOriginal?'Показать результат':'Показать оригинал';compare.setAttribute('aria-pressed',String(showOriginal));if(showOriginal)ctx.putImageData(original,0,0);else render();setBusy(busy);}});
    compare.setAttribute('aria-pressed','false');
    const zoom=el('input',{type:'range',min:'100',max:'300',step:'25',value:'100','aria-label':'Масштаб изображения',oninput:e=>{canvas.style.width=e.target.value+'%';canvas.style.maxWidth='none';updateCursor();}});
    const undo=btn('Отменить шаг',{size:'sm',onClick:()=>{if(busy)return;const prev=history.pop();if(prev){working.data.set(prev);render();}}});
    const reset=btn('Сбросить',{size:'sm',onClick:()=>{if(busy)return;save();working.data.set(original.data);render();}});
    function setBusy(value){busy=value;const locked=value||showOriginal;automatic.disabled=locked;apply.disabled=locked;undo.disabled=locked;reset.disabled=locked;compare.disabled=value;buttons.forEach(b=>{b.disabled=locked;});updateCursor();}
    function runAutomatic(){
      if(busy||closed)return;
      if(typeof Worker==='undefined'){info.textContent='Автоматическое выделение недоступно в этом браузере. Используйте ручные инструменты.';return;}
      try {
        setBusy(true);info.textContent='Подготовка изображения…';
        const preview=el('canvas',{width:1024,height:1024}),pc=preview.getContext('2d');pc.drawImage(base,0,0,1024,1024);
        const pixels=pc.getImageData(0,0,1024,1024).data;
        worker=new Worker(new URL('./scene-cutout-worker.js',import.meta.url));
        worker.onerror=()=>{worker?.terminate();worker=null;setBusy(false);info.textContent='Автоматическое выделение недоступно. Исходное изображение сохранено; попробуйте ручные инструменты.';};
        worker.onmessage=event=>{
          if(closed)return;
          const data=event.data;
          if(data.status){info.textContent=data.status;return;}
          if(data.error){worker.terminate();worker=null;setBusy(false);info.textContent='Не удалось автоматически выделить объект. Исходное изображение сохранено; можно использовать ручные инструменты.';return;}
          try {
            const mask=new Uint8Array(data.mask), small=el('canvas',{width:data.size,height:data.size}),sc=small.getContext('2d');
            const maskPixels=sc.createImageData(data.size,data.size);
            for(let i=0;i<mask.length;i++)maskPixels.data[i*4+3]=mask[i];sc.putImageData(maskPixels,0,0);
            const full=el('canvas',{width:canvas.width,height:canvas.height}),fc=full.getContext('2d');fc.imageSmoothingEnabled=true;fc.imageSmoothingQuality='high';fc.drawImage(small,0,0,canvas.width,canvas.height);
            const alpha=fc.getImageData(0,0,canvas.width,canvas.height).data;save();
            for(let i=0;i<working.data.length;i+=4){working.data[i]=original.data[i];working.data[i+1]=original.data[i+1];working.data[i+2]=original.data[i+2];working.data[i+3]=Math.round(original.data[i+3]*alpha[i+3]/255);}
            render();info.textContent='Объект выделен. При необходимости используйте кисти: «Стереть» или «Восстановить». Можно отменить шаг.';setMode('restore');
          } catch {info.textContent='Не удалось применить маску. Используйте ручные инструменты.';}
          worker.terminate();worker=null;setBusy(false);
        };
        worker.postMessage({pixels:pixels.buffer},[pixels.buffer]);
      } catch {worker?.terminate();worker=null;setBusy(false);info.textContent='Автоматическое выделение недоступно. Можно использовать ручные инструменты.';}
    }
    const body=el('div',{class:'stack-2'},el('div',{class:'row tight scene-wrap'},automatic,compare,...buttons,undo,reset),el('div',{class:'row tight scene-wrap'},el('label',{},'Допуск цвета ',tolerance),el('label',{},'Размер кисти ',size),el('label',{},'Масштаб ',zoom)),info,el('div',{class:'scene-cutout-area'},canvasWrap));
    const m=openModal({title:'Удаление фона',size:'lg',body,onClose:()=>{closed=true;worker?.terminate();worker=null;},foot:[btn('Отмена',{onClick:()=>m.close()}),apply]});setMode('magic');if(originalSrc === src)runAutomatic();
  }
  img.onerror=()=>toastWarn('Не удалось открыть изображение.');img.src=src;
}
