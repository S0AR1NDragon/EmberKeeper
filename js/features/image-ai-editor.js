import { el } from '../core/util.js';
import { btn, openModal, toastWarn } from '../core/ui.js';
import { createImageEditPreview, imageEditRegion, imageMoveOffset } from '../core/image-edit.js';

// Called by the future explicit model-download action; this function itself
// never starts a network request. Closing or cancelling always means no consent.
export function confirmImageAiDownload({ sizeText, kind = 'editing' }) {
  if (!['editing','generation'].includes(kind)) throw new Error('Неизвестный тип модели.');
  if (typeof sizeText !== 'string' || !sizeText.trim()) throw new Error('Укажите размер загрузки модели.');
  return new Promise(resolve => {
    let accepted=false;
    const body=el('div',{class:'stack-2'},
      el('p',{},'Для генерации и редактирования изображений нужен производительный компьютер. На слабых устройствах обработка может занять много времени или не запуститься.'),
      el('strong',{},'Ориентировочные рекомендуемые характеристики'),
      el('ul',{},
        el('li',{},'64-битный компьютер с современным многоядерным процессором.'),
        el('li',{},'От 16 ГБ оперативной памяти и SSD; для установки и временных файлов потребуется дополнительное свободное место.'),
        el('li',{},'Дискретная видеокарта с поддерживаемым ускорением может существенно помочь; совместимость и объём видеопамяти ещё проверяются.')),
      el('p',{class:'tiny muted'},'Это предварительные ориентиры, а не проверенные системные требования или гарантия скорости. Поддержка ускорения зависит от устройства и версии приложения.'),
      el('p',{},kind==='generation' ? `Модель для создания карт с нуля: размер загрузки ${sizeText}. Потребуется не менее 4,3 ГБ свободного места. Понадобится интернет; модель устанавливается отдельно от программы и от модели редактирования.` : `Модель для редактирования изображений: размер загрузки ${sizeText}. Для исходного и подготовленного файла потребуется больше 4,3 ГБ свободного места. Понадобится интернет; модель устанавливается отдельно от программы.`),
      el('p',{},kind==='generation'?'Модель SD 1.5 распространяется по лицензии ':'Модель SD 1.5 Inpainting распространяется по лицензии ',el('a',{href:'https://huggingface.co/spaces/CompVis/stable-diffusion-license',target:'_blank',rel:'noopener noreferrer'},'CreativeML OpenRAIL-M'),'. Ознакомьтесь с ограничениями использования перед загрузкой.'),
      el('p',{},'Загрузка начнётся только после подтверждения.'));
    const modal=openModal({title:'Скачать модель для ИИ?',sub:'Проверьте требования перед загрузкой',body,
      foot:[btn('Отмена',{onClick:()=>modal.close()}),btn('Скачать модель',{cls:'primary',onClick:()=>{accepted=true;modal.close();}})],
      onClose:()=>resolve(accepted)});
  });
}

// The endpoint is same-origin and available only to the local master window.
export async function imageAiStatus() {
  try {
    const res=await fetch('/api/image-ai/status',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
    if(!res.ok)return {editing:false};
    return await res.json();
  } catch {return {editing:false};}
}

export async function imageAiSetupStatus(kind='editing') {
  if (!['editing','generation'].includes(kind)) throw new Error('Неизвестный тип модели.');
  try {
    const res=await fetch(kind==='generation'?'/api/image-ai/setup/generation/status':'/api/image-ai/setup/status',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
    return res.ok ? await res.json() : {available:false};
  } catch {return {available:false};}
}

// Only call after the explicit consent modal. Cancelling aborts the HTTP request;
// the server aborts its download and deletes any partial temporary files.
export async function downloadImageAiModel({signal,onProgress=()=>{},kind='editing'}={}) {
  if (!['editing','generation'].includes(kind)) throw new Error('Неизвестный тип модели.');
  const res=await fetch(kind==='generation'?'/api/image-ai/setup/generation/install':'/api/image-ai/setup/install',{method:'POST',headers:{'content-type':'application/json'},body:'{}',signal});
  if(!res.ok || !res.body) throw new Error('Загрузка модели недоступна.');
  const reader=res.body.getReader(),decoder=new TextDecoder();let buffer='',done=false;
  try {
    while(true) {
      const part=await reader.read();if(part.done)break;
      buffer+=decoder.decode(part.value,{stream:true});
      if(buffer.length>65536)throw new Error('Некорректный ответ загрузчика.');
      let index;while((index=buffer.indexOf('\n'))>=0){
        const line=buffer.slice(0,index);buffer=buffer.slice(index+1);if(!line.trim())continue;
        const event=JSON.parse(line);if(event.error)throw new Error(String(event.error));
        if(event.phase==='done')done=true;else onProgress(event);
      }
    }
    if(!done || buffer.trim())throw new Error('Загрузка модели не завершена.');
  } catch(error) {try{await reader.cancel();}catch{}throw error;}
  finally {reader.releaseLock();}
}

export async function openImageAiSetup({onReady=()=>{},isActive=()=>true,kind='editing'}={}) {
  const state=await imageAiSetupStatus(kind);
  if(!isActive())return;
  if(!state.available || !Number.isSafeInteger(state.bytes) || state.bytes<1){toastWarn('Установка модели пока недоступна.');return;}
  if(state.installed){onReady();return;}
  if(state.busy){toastWarn('Модель уже загружается.');return;}
  if(!await confirmImageAiDownload({sizeText:`${(state.bytes/1e9).toFixed(2)} ГБ`,kind}) || !isActive())return;
  const controller=new AbortController();let closed=false,complete=false;
  const status=el('div',{role:'status'},'Начинаем загрузку…');
  const modal=openModal({title:'Загрузка модели для ИИ',body:el('div',{class:'stack-2'},status,el('p',{class:'tiny muted'},'При закрытии окна загрузка отменится. Исходная программа и кампании останутся без изменений.')),foot:[btn('Отменить',{onClick:()=>modal.close()})],onClose:()=>{closed=true;if(!complete)controller.abort();}});
  try {
    await downloadImageAiModel({kind,signal:controller.signal,onProgress:event=>{
      if(closed)return;
      if(event.phase==='download' && Number.isFinite(event.total) && event.total>0 && Number.isFinite(event.received))status.textContent=`Загрузка модели: ${Math.min(100,Math.floor(event.received/event.total*100))}% · ${(event.received/1e9).toFixed(2)} из ${(event.total/1e9).toFixed(2)} ГБ.`;
      else if(event.phase==='prepare')status.textContent='Подготавливаем модель к работе…';
      else if(event.phase==='verify')status.textContent='Проверяем подготовленную модель…';
    }});
    if(closed)return;complete=true;modal.close();onReady();
  } catch(error) {if(!closed)status.textContent=error?.name==='AbortError'?'Загрузка отменена.':`Не удалось установить модель: ${error.message||'попробуйте снова'}`;}
}

// Generation is opt-in: the caller receives an image only after confirmation.
// This is separate from inpainting; a compatible generation model is required.
export function openImageAiGenerator({ apply, exists = () => true }) {
  if (typeof apply !== 'function' || typeof exists !== 'function') throw new Error('Не удалось открыть создание карты.');
  let candidate=null, controller=null, busy=false, closed=false;
  const description=el('textarea',{class:'input',rows:3,placeholder:'Например: вид сверху на заброшенный храм в лесу','aria-label':'Описание карты'});
  const status=el('div',{class:'tiny muted',role:'status'},'Опишите карту. Оригиналы и существующие локации не изменятся.');
  const preview=el('div',{style:{background:'#171316',borderRadius:'8px',textAlign:'center',overflow:'hidden'}});
  const create=btn('Создать карту',{cls:'primary',onClick:()=>{
    if (!candidate || busy || !exists()) {status.textContent='Локация или кампания уже изменилась. Откройте окно снова.';return;}
    try { apply(candidate); modal.close(); } catch(error) {status.textContent=error.message||'Не удалось создать карту.';}
  }});create.disabled=true;
  const generate=btn('Сгенерировать',{size:'sm',cls:'primary',onClick:run});
  description.addEventListener('input',()=>{candidate=null;create.disabled=true;preview.replaceChildren();});
  async function run() {
    if(busy)return;
    if(!description.value.trim()){status.textContent='Опишите карту.';return;}
    busy=true;candidate=null;create.disabled=true;generate.disabled=true;description.disabled=true;preview.replaceChildren();
    const current=new AbortController();controller=current;status.textContent='Создаём предпросмотр на этом устройстве…';
    try {
      const response=await fetch('/api/image-ai/generate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({prompt:description.value.trim(),width:512,height:512}),signal:current.signal});
      if(!response.ok)throw new Error('Не удалось создать изображение. Проверьте локальную модель генерации.');
      const data=await response.json();if(typeof data.image!=='string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(data.image))throw new Error('Модель вернула некорректное изображение.');
      const image=new Image();
      await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('Не удалось открыть изображение.'));image.src='data:image/png;base64,'+data.image;});
      if(closed)return;
      if(image.naturalWidth!==512 || image.naturalHeight!==512)throw new Error('Размер результата не совпадает.');
      candidate=image.src;image.alt='Предпросмотр созданной карты';Object.assign(image.style,{maxWidth:'100%',maxHeight:'50vh',objectFit:'contain'});preview.replaceChildren(image);
      create.disabled=false;status.textContent='Предпросмотр готов. Создайте новую локацию или закройте окно без сохранения.';
    } catch(error) { if(!closed)status.textContent=error?.name==='AbortError'?'Генерация отменена.':(error.message||'Не удалось создать изображение.'); }
    finally {if(controller===current)controller=null;busy=false;if(!closed){generate.disabled=false;description.disabled=false;}}
  }
  const modal=openModal({title:'Создать карту с ИИ',sub:'Новая локация появится только после подтверждения',size:'lg',body:el('div',{class:'stack-2'},description,el('div',{class:'row tight'},generate,status),preview),foot:[btn('Отмена',{onClick:()=>modal.close()}),create],onClose:()=>{closed=true;candidate=null;controller?.abort();}});
}

// Editor is intentionally shown only when the backend reports a configured
// inpainting model. The source stays untouched until the master applies.
export function openImageAiEditor({read,write,exists}) {
  const preview=createImageEditPreview({read,write,exists});
  const image=new Image();
  image.onerror=()=>toastWarn('Не удалось открыть изображение для редактирования.');
  image.onload=()=> {
    const originalW=image.naturalWidth,originalH=image.naturalHeight;
    if(!originalW||!originalH||originalW*originalH>16000000){toastWarn('Изображение слишком большое для редактирования.');return;}
    // Inference works in multiples of 64; output is restored to source size.
    const scale=Math.min(1,512/Math.max(originalW,originalH));
    const w=Math.max(256,Math.min(512,Math.round(originalW*scale/64)*64));
    const h=Math.max(256,Math.min(512,Math.round(originalH*scale/64)*64));
    const source=el('canvas',{width:w,height:h}), mask=el('canvas',{width:w,height:h});
    const sc=source.getContext('2d'),mc=mask.getContext('2d');sc.drawImage(image,0,0,w,h);
    const display=el('canvas',{width:w,height:h,'aria-label':'Выделите кистью область для изменения',style:{width:'100%',height:'auto',touchAction:'none',cursor:'crosshair',display:'block'}});
    const dc=display.getContext('2d');let brushMode='paint',painting=false,pointer=null,last=null,busy=false,closed=false,controller=null,candidateCanvas=null;
    let operation='edit',moving=null,moveBackground=null,moveObject=null,offsetX=0,offsetY=0;
    const status=el('div',{class:'tiny muted',role:'status'},'Закрасьте область, которую нужно изменить, и опишите результат.');
    const prompt=el('textarea',{class:'input',rows:2,placeholder:'Например: добавь каменный камин','aria-label':'Что изменить'});
    const size=el('input',{type:'range',min:'8',max:'128',value:'40','aria-label':'Размер кисти'});
    const editModeBtn=btn('Изменить область',{size:'sm',cls:'primary',onClick:()=>setOperation('edit')});
    const moveModeBtn=btn('Переместить объект',{size:'sm',onClick:()=>setOperation('move')});
    const paintBtn=btn('Кисть',{size:'sm',cls:'primary',onClick:()=>setMode('paint')});
    const eraseBtn=btn('Ластик',{size:'sm',onClick:()=>setMode('erase')});
    const clearBtn=btn('Очистить выделение',{size:'sm',onClick:()=>{mc.clearRect(0,0,w,h);invalidate();redraw();}});
    const apply=btn('Применить',{cls:'primary',onClick:()=>{try{preview.apply();modal.close();}catch(error){status.textContent=error.message;}}});apply.disabled=true;
    const generate=btn('Изменить',{size:'sm',cls:'primary',onClick:run});
    function invalidate(){candidateCanvas=null;moveBackground=null;moveObject=null;offsetX=offsetY=0;apply.disabled=true;}
    function setOperation(value){if(busy)return;operation=value;invalidate();editModeBtn.classList.toggle('primary',value==='edit');moveModeBtn.classList.toggle('primary',value==='move');generate.textContent=value==='move'?'Восстановить фон':'Изменить';prompt.placeholder=value==='move'?'Опишите фон за объектом, например: деревянный пол':'Например: добавь каменный камин';status.textContent=value==='move'?'Закрасьте объект целиком, опишите фон за ним и нажмите «Восстановить фон». Затем перетащите объект.':'Закрасьте область, которую нужно изменить, и опишите результат.';redraw();}
    prompt.addEventListener('input',()=>{invalidate();redraw();});
    const close=btn('Отмена',{onClick:()=>modal.close()});
    function setMode(mode){if(moveBackground){invalidate();status.textContent='Выделение можно исправить. Затем восстановите фон ещё раз.';redraw();}brushMode=mode;paintBtn.classList.toggle('primary',mode==='paint');eraseBtn.classList.toggle('primary',mode==='erase');}
    function redraw(){dc.clearRect(0,0,w,h);dc.drawImage(candidateCanvas||source,0,0,w,h);if(!candidateCanvas){dc.save();dc.globalAlpha=0.45;dc.drawImage(mask,0,0);dc.restore();}}
    function point(e){const r=display.getBoundingClientRect();return {x:Math.max(0,Math.min(w,(e.clientX-r.left)*w/r.width)),y:Math.max(0,Math.min(h,(e.clientY-r.top)*h/r.height))};}
    function line(a,b){mc.save();mc.globalCompositeOperation=brushMode==='erase'?'destination-out':'source-over';mc.strokeStyle='#fff';mc.fillStyle='#fff';mc.lineWidth=Number(size.value);mc.lineCap='round';mc.lineJoin='round';mc.beginPath();mc.moveTo(a.x,a.y);mc.lineTo(b.x,b.y);mc.stroke();mc.beginPath();mc.arc(b.x,b.y,Number(size.value)/2,0,Math.PI*2);mc.fill();mc.restore();invalidate();redraw();}
    function renderMove(commit=false){
      if(!moveBackground||!moveObject)return;
      const next=candidateCanvas||el('canvas',{width:originalW,height:originalH}),ctx=next.getContext('2d');
      const position=imageMoveOffset({dx:offsetX,dy:offsetY,displayWidth:w,displayHeight:h,originalWidth:originalW,originalHeight:originalH});
      ctx.clearRect(0,0,originalW,originalH);ctx.drawImage(moveBackground,0,0);ctx.drawImage(moveObject,position.x,position.y);
      candidateCanvas=next;if(commit){preview.setCandidate(next.toDataURL('image/png'));apply.disabled=false;}else apply.disabled=true;redraw();
    }
    display.addEventListener('pointerdown',e=>{if(busy)return;e.preventDefault();pointer=e.pointerId;last=point(e);display.setPointerCapture?.(pointer);if(operation==='move'&&moveBackground){moving={start:last,x:offsetX,y:offsetY};return;}painting=true;line(last,last);});
    display.addEventListener('pointermove',e=>{if(e.pointerId!==pointer)return;const p=point(e);if(moving){offsetX=moving.x+p.x-moving.start.x;offsetY=moving.y+p.y-moving.start.y;renderMove();return;}if(!painting)return;line(last,p);last=p;});
    for(const event of ['pointerup','pointercancel','lostpointercapture'])display.addEventListener(event,e=>{if(e.pointerId===pointer){if(moving)renderMove(true);painting=false;moving=null;pointer=null;}});
    function setBusy(value){busy=value;generate.disabled=value;editModeBtn.disabled=value;moveModeBtn.disabled=value;paintBtn.disabled=value;eraseBtn.disabled=value;clearBtn.disabled=value;prompt.disabled=value;size.disabled=value;apply.disabled=value||!candidateCanvas;}
    async function loadImage(src){return await new Promise((resolve,reject)=>{const result=new Image();result.onload=()=>resolve(result);result.onerror=()=>reject(new Error('Не удалось открыть результат.'));result.src=src;});}
    async function run(){
      if(busy)return;
      if(!prompt.value.trim()){status.textContent='Опишите, что должно появиться в выделенной области.';return;}
      try {
        const crop=imageEditRegion({mask:mc.getImageData(0,0,w,h).data,width:w,height:h,originalWidth:originalW,originalHeight:originalH});
        if(!crop){status.textContent='Сначала закрасьте область для изменения.';return;}
        const {modelWidth:mw,modelHeight:mh}=crop;
        const modelSource=el('canvas',{width:mw,height:mh}), modelMask=el('canvas',{width:mw,height:mh});
        modelSource.getContext('2d').drawImage(image,crop.x,crop.y,crop.width,crop.height,0,0,mw,mh);
        const mm=modelMask.getContext('2d');mm.fillStyle='#000';mm.fillRect(0,0,mw,mh);
        mm.drawImage(mask,crop.x*w/originalW,crop.y*h/originalH,crop.width*w/originalW,crop.height*h/originalH,0,0,mw,mh);
        const encode=canvas=>canvas.toDataURL('image/png').split(',')[1];
        const sourceData=encode(modelSource),maskData=encode(modelMask);
        if(sourceData.length>2000000||maskData.length>2000000)throw new Error('Изображение слишком сложное для отправки локальному движку.');
        setBusy(true);status.textContent='Изменяем изображение на этом устройстве…';controller=new AbortController();
        const res=await fetch('/api/image-ai/edit',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({prompt:prompt.value.trim(),width:mw,height:mh,source:sourceData,mask:maskData}),signal:controller.signal});
        if(!res.ok)throw new Error('Не удалось изменить изображение. Проверьте локальную модель.');
        const data=await res.json();if(typeof data.image!=='string')throw new Error('Модель вернула некорректный результат.');
        const result=await loadImage('data:image/png;base64,'+data.image);if(closed)return;
        if(result.naturalWidth!==mw||result.naturalHeight!==mh)throw new Error('Размер результата не совпадает.');
        const full=el('canvas',{width:originalW,height:originalH}),fc=full.getContext('2d');fc.drawImage(image,0,0);
        const layer=el('canvas',{width:originalW,height:originalH}),lc=layer.getContext('2d');lc.drawImage(result,crop.x,crop.y,crop.width,crop.height);lc.globalCompositeOperation='destination-in';lc.drawImage(mask,0,0,originalW,originalH);fc.drawImage(layer,0,0);
        if(operation==='move'){
          moveBackground=full;moveObject=el('canvas',{width:originalW,height:originalH});
          const oc=moveObject.getContext('2d');oc.drawImage(image,0,0);oc.globalCompositeOperation='destination-in';oc.drawImage(mask,0,0,originalW,originalH);
          offsetX=offsetY=0;renderMove(true);status.textContent='Фон восстановлен. Перетащите выделенный объект и проверьте результат перед применением.';
        } else {const url=full.toDataURL('image/png');preview.setCandidate(url);candidateCanvas=full;redraw();status.textContent='Предпросмотр готов. Примените результат или измените выделение.';}
      } catch(error) {if(!closed)status.textContent=error?.name==='AbortError'?'Изменение отменено.':error?.name==='SecurityError'?'Нельзя обработать картинку по внешней ссылке. Сначала загрузите её как файл.':(error.message||'Не удалось изменить изображение.');}
      finally {controller=null;if(!closed)setBusy(false);}
    }
    redraw();
    const modal=openModal({title:'Изменить изображение с ИИ',size:'lg',body:el('div',{class:'stack-2'},el('div',{class:'row tight scene-wrap'},editModeBtn,moveModeBtn),el('div',{class:'row tight scene-wrap'},paintBtn,eraseBtn,clearBtn,el('label',{class:'tiny'},'Размер кисти ',size)),el('div',{style:{background:'#171316',borderRadius:'8px',maxHeight:'58vh',overflow:'auto'}},display),prompt,el('div',{class:'row tight'},generate,status)),foot:[close,apply],onClose:()=>{closed=true;controller?.abort();preview.cancel();}});
  };
  image.src=preview.original;
}
