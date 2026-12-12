// ============================================================
// EmberKeeper · сцены: слайды, заголовки, элементы, показ игрокам
// ============================================================

import { el, icon, uid, deepClone, imageToDataURL, isGifSource } from '../core/util.js';
import { sceneImage, sceneTextStyle, sceneThumbnail } from '../core/scene-image.js';
import { createImageEditPreview } from '../core/image-edit.js';
import { importPptx, MAX_PPTX_BYTES } from '../core/pptx-import.js';
import { SCENE_WIDTH, SCENE_HEIGHT, sceneDrawingLayer, sceneStrokePath, eraseStrokeAt, appendStrokePoint } from '../core/drawings.js';
import { openSceneCutout } from './scene-cutout.js';
import { imageAiStatus, openImageAiEditor } from './image-ai-editor.js';
import { assistantEnabled } from '../core/assistant-state.js';
import { openAssistantChat } from './assistant.js';
import { btn, iconBtn, openModal, confirmDialog, field, input, textarea, select, emptyState, contextMenu, toastErr, toastWarn, promptDialog } from '../core/ui.js';
import { App, bus, newScene } from '../core/store.js';

export function renderScenes(view, header) {
  const c = App.c;
  const groups = () => Array.isArray(c.meta.scenePresentations) ? c.meta.scenePresentations : [];
  const initialId = header.params?.id || c.meta.lastSceneId || (c.meta.lastScenePresentationId ? null : c.scenes[0]?.id) || null;
  const initialScene = c.scenes.find(s => s.id === initialId);
  const state = { id: initialId, presentationId: initialScene ? (initialScene.presentationId || '') : (c.meta.lastScenePresentationId || ''), selected: null, drawTool: 'select', drawColor: '#ffcf67', drawWidth: 8 };
  if(initialScene && c.meta.lastSceneId!==state.id){c.meta.lastSceneId=state.id;c.saveMeta();}
  const groupOptions = () => [{value:'',label:'Без презентации'},...groups().map(g=>({value:g.id,label:g.name}))];
  const visibleScenes = () => c.scenes.filter(s => (s.presentationId || '') === state.presentationId);
  const setPresentation = (id, sceneId = null) => {
    state.presentationId = id || '';state.id = sceneId || visibleScenes()[0]?.id || null;state.selected=null;state.drawTool='select';
    c.meta.lastScenePresentationId=state.presentationId;c.meta.lastSceneId=state.id;c.saveMeta();
    listHost.scrollTop=0;drawPresentationPicker();drawList();revealSelectedScene();drawStage();drawEditor();
  };
  const createPresentation = name => {
    const group={id:uid('presentation_'),name:name.trim().slice(0,120)};
    (c.meta.scenePresentations ||= []).push(group);return group;
  };

  const presentationHost = el('div', { class: 'scene-presentation-picker' });
  const listHost = el('div', { class: 'scene-list', tabindex: '0', role: 'region', 'aria-label': 'Список сцен' });
  const stageHost = el('div', { style: { marginBottom: '12px' } });
  const editorHost = el('div', { class: 'stack-2' });

  const page = el('div', { class: 'page' },
    el('div', { class: 'grid scene-workspace' },
      el('div', {},
        presentationHost,
        el('div', { class: 'row between', style: { marginBottom: '8px' } },
          el('div', { class: 'kicker' }, 'Сцены'),
          btn('＋', { size: 'xs', cls: 'ghost', onClick: () => addScene() }),
        ),
        listHost,
        el('div', { class: 'divider' }),
        el('div', { class: 'tiny muted' }, 'Сцена — это слайд для игроков: заголовок, изображение, текст и элементы. Показывайте её на «Столе».'),
      ),
      el('div', {}, stageHost, editorHost),
    ),
  );
  view.replaceChildren(page);

  header.replaceChildren(
    el('div', { class: 'crumb' }, el('span', { class: 'k' }, 'Сцены'), icon('chevron-right', 'i', { width: '12px', height: '12px' }), el('span', { class: 'v' }, 'слайды для игроков')),
    el('div', { class: 'spacer' }),
    el('div', { class: 'tools' },
      ...(assistantEnabled() ? [btn('Чат ИИ', {icon:'sparkles',size:'sm',onClick:()=>openAssistantChat({initialQuestion:'Помоги создать сцену для игроков. Предложи атмосферное описание и подготовь черновик сцены.',onCreated:type=>{if(type==='scene')setPresentation('',c.scenes.at(-1)?.id);else{drawList();drawStage();drawEditor();}}})})] : []),
      btn('Импорт PowerPoint', { icon: 'upload', size: 'sm', onClick: importPresentation }),
      btn('Стол', { icon: 'screen', size: 'sm', onClick: () => header.navigate('table', { mode: 'scene', id: state.id }) }),
      btn('Показ', { icon: 'play', size: 'sm', cls: 'primary', onClick: () => present() }),
      btn('＋ Сцена', { icon: 'plus', size: 'sm', onClick: () => addScene() }),
    ),
  );

  function drawPresentationPicker() {
    const current=groups().find(g=>g.id===state.presentationId);
    presentationHost.replaceChildren(
      field('Презентация',select(groupOptions(),state.presentationId,{'aria-label':'Выбрать презентацию',onchange:e=>setPresentation(e.target.value)})),
      el('div',{class:'row tight scene-presentation-actions'},
        btn('＋ Презентация',{size:'xs',onClick:async()=>{const name=await promptDialog({title:'Новая презентация',label:'Название',value:'Новая презентация'});if(!name?.trim())return;const group=createPresentation(name);c.saveMeta();setPresentation(group.id);}}),
        current?iconBtn('edit','Переименовать презентацию',async()=>{const name=await promptDialog({title:'Название презентации',label:'Название',value:current.name});if(!name?.trim())return;current.name=name.trim().slice(0,120);c.saveMeta();drawPresentationPicker();}):null,
        current?iconBtn('trash','Удалить презентацию',async()=>{if(!await confirmDialog({title:'Удалить презентацию?',text:'Сцены не удалятся: они будут перемещены в «Без презентации».',danger:true,ok:'Удалить'}))return;for(const s of c.scenes)if(s.presentationId===current.id)delete s.presentationId;c.meta.scenePresentations=groups().filter(g=>g.id!==current.id);c.saveScenes();c.saveMeta();setPresentation('');}):null));
  }

  function importPresentation() {
    const fileInput=el('input',{type:'file',accept:'.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation','aria-label':'Выбрать презентацию PowerPoint'});
    const mode=select([{value:'new',label:'Создать новую презентацию'},{value:'merge',label:'Объединить с существующей'}],'new',{'aria-label':'Как импортировать презентацию'});
    const name=input('',{'aria-label':'Название новой презентации',placeholder:'Название файла, если не указано'});
    const target=select(groupOptions(),state.presentationId,{'aria-label':'Объединить с презентацией'});
    const nameField=field('Название новой презентации',name),targetField=field('Добавить слайды в',target);
    const changeMode=()=>{nameField.style.display=mode.value==='new'?'':'none';targetField.style.display=mode.value==='merge'?'':'none';};mode.addEventListener('change',changeMode);changeMode();
    const status=el('p',{class:'small muted'},'PPTX до 100 МиБ и 200 слайдов. Каждый слайд станет отдельной сценой. Импорт работает без интернета.');
    let closed=false;
    openModal({title:'Импорт PowerPoint',size:'md',onClose:()=>{closed=true;},body:el('div',{class:'stack-2'},
      field('Что сделать с презентацией?',mode),nameField,targetField,status,el('p',{class:'small muted'},'Большие презентации требуют много памяти. Данные кампании для передачи по LAN ограничены 8 МиБ; импорт большой презентации может не передаться игрокам.'),el('p',{class:'small muted'},'Текст и изображения можно будет редактировать. Сложное оформление, анимации, видео, диаграммы, шрифты и переходы могут не сохраниться. Старый формат PPT не поддерживается — сохраните файл как PPTX.'),fileInput)});
    fileInput.addEventListener('change',async()=>{
      const file=fileInput.files?.[0];if(!file)return;
      if(!/\.pptx$/i.test(file.name) || file.size>MAX_PPTX_BYTES){status.textContent='Нужен файл .pptx размером до 100 МиБ.';fileInput.value='';return;}
      const importMode=mode.value,importName=name.value.trim(),importTarget=target.value;
      fileInput.disabled=true;mode.disabled=true;name.disabled=true;target.disabled=true;status.textContent='Читаем презентацию…';
      try {
        const data=await file.arrayBuffer();
        const result=importPptx(new Uint8Array(data),newScene);
        if(closed)return;
        if(App.c!==c){status.textContent='Кампания сменилась. Откройте импорт заново.';return;}
        const destination=importMode==='new'?createPresentation(importName || file.name.replace(/\.pptx$/i,'') || 'Презентация').id:importTarget;
        if(destination && !groups().some(g=>g.id===destination))throw new Error('Выбранная презентация больше не существует.');
        for(const scene of result.scenes)if(destination)scene.presentationId=destination;
        c.scenes.push(...result.scenes);c.saveScenes();setPresentation(destination,result.scenes[0].id);
        status.textContent=`Импортировано сцен: ${result.scenes.length}. `+result.warnings.join(' ');
        fileInput.remove();
      } catch(error) {status.textContent='Импорт не выполнен: '+(error.message||'не удалось прочитать файл.');toastErr(status.textContent);fileInput.value='';}
      finally {fileInput.disabled=false;mode.disabled=false;name.disabled=false;target.disabled=false;}
    });
  }

  function cur() { return visibleScenes().find(s=>s.id===state.id) || visibleScenes()[0] || null; }

  function drawList() {
    const scrollTop = listHost.scrollTop;
    listHost.replaceChildren(...visibleScenes().map(s => el('div', {
      class: 'scene-item' + (cur()?.id === s.id ? ' on' : ''), 'data-scene-id':s.id,
      onclick: () => { state.id = s.id; c.meta.lastSceneId=s.id; c.saveMeta(); state.selected = null; drawList(); drawStage(); drawEditor(); },
      oncontextmenu: (e) => { e.preventDefault(); sceneMenu(e, s); },
    },
      sceneThumbnail(s),
      el('div', { class: 'grow' }, el('div', { style: { fontSize: '12px', fontWeight: '700', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, s.name), s.subtitle ? el('div', { class: 'tiny muted', style: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, s.subtitle) : null),
      iconBtn('more', 'Меню', (e) => { e.stopPropagation(); sceneMenu(e, s); }),
    )));
    if (!visibleScenes().length) {
      listHost.replaceChildren(emptyState({ icon: 'screen', title: 'Нет сцен', text: 'Создайте слайд для игроков.', actions: [btn('＋ Сцена', { cls: 'primary', onClick: () => addScene() })] }));
    }
    listHost.scrollTop = scrollTop;
  }

  function revealSelectedScene() {
    const item = listHost.querySelector('.scene-item.on');
    if (!item) return;
    const top = item.offsetTop, bottom = top + item.offsetHeight;
    if (top < listHost.scrollTop) listHost.scrollTop = top;
    else if (bottom > listHost.scrollTop + listHost.clientHeight) listHost.scrollTop = bottom - listHost.clientHeight;
  }

  function drawStage() {
    const s = cur();
    if (!s) { stageHost.replaceChildren(); return; }
    stageHost.replaceChildren(el('div',{class:'scene-edit-board'},renderSlide(s, { large: true })));
    const row=Array.from(listHost.querySelectorAll('.scene-item')).find(node=>node.dataset.sceneId===s.id);
    row?.querySelector('.scene-thumbnail')?.replaceWith(sceneThumbnail(s));
  }

  function renderSlide(s, { large = false } = {}) {
    const stage = el('div', { class: 'scene-stage', style: { background: s.backgroundColor || (s.theme === 'dark' ? '#141010' : '#050403') } });
    if (s.image) stage.append(el('div', { class: 'bg', style: { backgroundImage: `url("${s.image}")` } }));
    if (s.title === undefined ? s.name : s.title) stage.append(el('div', { class: 'title' }, s.title === undefined ? s.name : s.title));
    if (s.subtitle) stage.append(el('div', { class: 'subtitle' }, s.subtitle));
    if (s.text) stage.append(el('div', { class: 'text' }, s.text));
    for (const e2 of s.elements || []) {
      const wrap = el('div', {
        class: 'el', style: {
          left: e2.x + '%', top: e2.y + '%', width: e2.w + '%', height: e2.h + '%',
          opacity: e2.opacity != null ? e2.opacity : 1,
          transform: `rotate(${e2.rotate || 0}deg)`,
        },
      });
      if (e2.kind === 'image' && e2.src) wrap.append(...sceneImage(e2));
      else if (e2.kind === 'text') wrap.append(el('div', { style: sceneTextStyle(e2) }, e2.text || ''));
      wrap.classList.add('scene-edit-element');
      wrap.classList.toggle('selected', state.selected === e2);
      wrap.setAttribute('tabindex','0'); wrap.setAttribute('aria-label',e2.kind==='image'?'Картинка сцены':'Текст сцены');
      wrap.addEventListener('pointerdown', event => {
        if (event.button !== 0) return; event.preventDefault(); event.stopPropagation();
        const resizing=event.target.classList.contains('scene-resize');
        state.selected=e2;drawEditor();
        stage.querySelectorAll('.scene-edit-element').forEach(node=>node.classList.remove('selected'));
        wrap.classList.add('selected');
        const r=stage.getBoundingClientRect(),startX=event.clientX,startY=event.clientY,initial={x:e2.x,y:e2.y,w:e2.w,h:e2.h};
        if(!r.width||!r.height)return;
        wrap.setPointerCapture?.(event.pointerId);
        const move=ev=>{const dx=(ev.clientX-startX)*100/r.width,dy=(ev.clientY-startY)*100/r.height;
          if(resizing){e2.w=Math.max(2,Math.min(400,initial.w+dx));e2.h=Math.max(2,Math.min(400,initial.h+dy));}
          else{e2.x=Math.max(-400,Math.min(400,initial.x+dx));e2.y=Math.max(-400,Math.min(400,initial.y+dy));}
          Object.assign(wrap.style,{left:e2.x+'%',top:e2.y+'%',width:e2.w+'%',height:e2.h+'%'});
        };
        const end=()=>{wrap.removeEventListener('pointermove',move);wrap.removeEventListener('pointerup',end);wrap.removeEventListener('pointercancel',end);c.saveScenes();drawStage();drawEditor();};
        wrap.addEventListener('pointermove',move);wrap.addEventListener('pointerup',end);wrap.addEventListener('pointercancel',end);
      });
      wrap.append(el('span',{class:'scene-resize',title:'Изменить размер'}));
      stage.append(wrap);
    }
    const drawing=sceneDrawingLayer(s.drawings || [],state.drawTool!=='select');
    if(state.drawTool!=='select'){
      let active=false,last=null,stroke=null,changed=false,pointerId=null;
      const pt=event=>{const r=stage.getBoundingClientRect();return {x:Math.max(0,Math.min(SCENE_WIDTH,(event.clientX-r.left)*SCENE_WIDTH/r.width)),y:Math.max(0,Math.min(SCENE_HEIGHT,(event.clientY-r.top)*SCENE_HEIGHT/r.height))};};
      const redraw=()=>{drawing.replaceChildren(...(s.drawings||[]).map(sceneStrokePath).filter(Boolean));};
      drawing.addEventListener('pointerdown',event=>{if(event.button!==0)return;event.preventDefault();event.stopPropagation();active=true;pointerId=event.pointerId;drawing.setPointerCapture?.(event.pointerId);const p=last=pt(event);s.drawings ||= [];
        if(state.drawTool==='draw'){stroke={id:uid('line_'),color:state.drawColor,width:state.drawWidth,points:[]};appendStrokePoint(stroke,p);s.drawings.push(stroke);changed=true;}
        else changed=eraseStrokeAt(s.drawings,p,p,12);redraw();});
      drawing.addEventListener('pointermove',event=>{if(!active||event.pointerId!==pointerId)return;const p=pt(event);
        if(stroke)appendStrokePoint(stroke,p,1);else changed=eraseStrokeAt(s.drawings,last,p,12)||changed;last=p;redraw();});
      const end=event=>{if(!active||event.pointerId!==pointerId)return;active=false;stroke=null;if(changed){c.saveScenes();const row=Array.from(listHost.querySelectorAll('.scene-item')).find(node=>node.dataset.sceneId===s.id);row?.querySelector('.scene-thumbnail')?.replaceWith(sceneThumbnail(s));}changed=false;};
      drawing.addEventListener('pointerup',end);drawing.addEventListener('pointercancel',end);drawing.addEventListener('lostpointercapture',end);
    }
    stage.append(drawing);
    stage.addEventListener('pointerdown',()=>{state.selected=null;drawStage();drawEditor();});
    return stage;
  }

  async function editSceneImage(s, item = null) {
    const read=()=>item ? item.src : s.image;
    if (isGifSource(read()) && !await confirmDialog({title:'Изменить GIF?',text:'Результат будет статичным изображением. Оригинальный GIF можно будет вернуть.',ok:'Продолжить'})) return;
    openImageAiEditor({read,exists:()=>c.scenes.includes(s) && (!item || (s.elements||[]).includes(item)),write:(result,original)=>{
      if(item){item.originalSrc ||= original;item.src=result;}else{s.originalImage ||= original;s.image=result;}
      c.saveScenes();drawStage();drawEditor();
    }});
  }

  function drawEditor() {
    const s = cur();
    if (!s) { editorHost.replaceChildren(); return; }
    const nameI = input(s.name, { onchange: (e) => { s.name = e.target.value; c.saveScenes(); drawList(); } });
    const subI = input(s.subtitle || '', { onchange: (e) => { s.subtitle = e.target.value; c.saveScenes(); drawStage(); drawList(); } });
    const titleI = input(s.title || '', { onchange: (e) => { s.title = e.target.value; c.saveScenes(); drawStage(); } });
    const textI = textarea(s.text || '', { rows: 4, oninput: (e) => { s.text = e.target.value; c.saveScenes(); drawStage(); } });
    const imgInput = el('input', { type: 'file', accept: 'image/*', class: 'input', style: { padding: '4px' } });
    imgInput.addEventListener('change', async () => {
      const f = imgInput.files?.[0];
      if (!f) return;
      s.image = await imageToDataURL(f, 1600, 0.85);
      delete s.originalImage;
      if(isGifSource(s.image) && f.size>3*1024*1024)toastWarn('Большой GIF может замедлить передачу игрокам; размер всей кампании для LAN ограничен.');
      c.saveScenes(); drawStage(); drawList();
    });

    const selected=state.selected && (s.elements||[]).includes(state.selected) ? state.selected : null;
    const addImage=el('input',{type:'file',accept:'image/*',style:{display:'none'},onchange:async ev=>{const f=ev.target.files?.[0];if(!f)return;const src=await imageToDataURL(f,1400,0.85);if(isGifSource(src)&&f.size>3*1024*1024)toastWarn('Большой GIF может замедлить передачу игрокам; размер всей кампании для LAN ограничен.');const item={kind:'image',x:30,y:25,w:40,h:50,src};(s.elements ||= []).push(item);state.selected=item;state.drawTool='select';c.saveScenes();drawStage();drawEditor();}});
    const update=()=>{c.saveScenes();drawStage();};
    const moveLayer=delta=>{const arr=s.elements,i=arr.indexOf(selected),j=i+delta;if(j<0||j>=arr.length)return;[arr[i],arr[j]]=[arr[j],arr[i]];update();drawEditor();};
    editorHost.replaceChildren(
      el('div',{class:'panel scene-toolbar'},
        el('div',{class:'row tight scene-wrap'},
          ...[['select','Выбрать'],['draw','Рисовать'],['erase','Ластик']].map(([tool,label])=>btn(label,{size:'sm',cls:state.drawTool===tool?'primary':'',onClick:()=>{state.drawTool=tool;state.selected=null;drawStage();drawEditor();}})),
          state.drawTool==='draw'?el('label',{class:'tiny'},'Цвет линии ',el('input',{type:'color',value:state.drawColor,'aria-label':'Цвет линии сцены',oninput:e=>{state.drawColor=e.target.value;}})):null,
          state.drawTool==='draw'?el('label',{class:'tiny'},'Толщина ',el('input',{type:'range',min:'2',max:'40',value:String(state.drawWidth),'aria-label':'Толщина линии сцены',oninput:e=>{state.drawWidth=Number(e.target.value);}})):null,
          btn('＋ Картинка',{size:'sm',onClick:()=>addImage.click()}),addImage,
          btn('＋ Текст',{size:'sm',onClick:()=>{const item={kind:'text',x:10,y:35,w:45,h:20,text:'Новый текст',size:4,color:'#f3e8d6'};(s.elements ||= []).push(item);state.selected=item;state.drawTool='select';update();drawEditor();}}),
          el('label',{class:'tiny'},'Цвет фона ',el('input',{type:'color',value:s.backgroundColor||'#050403',oninput:e=>{s.backgroundColor=e.target.value;update();}})),
          s.image&&state.aiEdit?btn('Изменить фон с ИИ',{size:'sm',onClick:()=>editSceneImage(s)}):null,
          s.originalImage?btn('Вернуть фон',{size:'sm',onClick:()=>{s.image=s.originalImage;delete s.originalImage;update();drawEditor();}}):null,
          s.image?btn('Убрать фон',{size:'sm',onClick:()=>{s.image='';delete s.originalImage;update();drawList();drawEditor();}}):null),
        el('p',{class:'tiny muted'},'Перетащите элемент, в том числе за край кадра. Игрокам видна только часть внутри рамки. Положение можно поправить в настройках выбранного элемента.'),
        selected ? el('div',{class:'stack-2 scene-selected'},
          el('div',{class:'row tight scene-wrap'},el('b',{},selected.kind==='image'?'Картинка':'Текст'),
            btn('Ниже',{size:'sm',onClick:()=>moveLayer(-1)}),btn('Выше',{size:'sm',onClick:()=>moveLayer(1)}),
            btn('Дублировать',{size:'sm',onClick:()=>{const copy=deepClone(selected);copy.x=Math.min(400,copy.x+3);copy.y=Math.min(400,copy.y+3);s.elements.push(copy);state.selected=copy;update();drawEditor();}}),
            btn('Удалить',{size:'sm',cls:'danger',onClick:()=>{s.elements.splice(s.elements.indexOf(selected),1);state.selected=null;update();drawEditor();}}),
            selected.kind==='image'&&selected.src&&state.aiEdit?btn('Изменить с ИИ',{size:'sm',onClick:()=>editSceneImage(s,selected)}):null,
            selected.kind==='image'&&selected.originalSrc?btn('Вернуть оригинал',{size:'sm',onClick:()=>{selected.src=selected.originalSrc;delete selected.originalSrc;update();drawEditor();}}):null,
            selected.kind==='image'&&selected.src?btn('Удалить фон',{size:'sm',onClick:async()=>{if(isGifSource(selected.src) && !await confirmDialog({title:'Удалить фон GIF?',text:'Вырезка сохранит только один кадр. Оригинальный GIF можно будет вернуть.',ok:'Продолжить'}))return;const preview=createImageEditPreview({read:()=>selected.src,exists:()=>c.scenes.includes(s)&&(s.elements||[]).includes(selected),write:(result,original)=>{selected.originalSrc ||= original;selected.src=result;c.saveScenes();drawStage();drawEditor();}});openSceneCutout(preview.original,result=>{try{preview.setCandidate(result);preview.apply();}catch(error){toastWarn(error.message);}},selected.originalSrc || selected.src);}}):null),
          selected.kind==='text'?field('Текст',textarea(selected.text||'',{rows:2,oninput:e=>{selected.text=e.target.value;update();}})):null,
          el('div',{class:'row tight scene-wrap'},
            ...[['x','X, %'],['y','Y, %'],['w','Ширина, %'],['h','Высота, %']].map(([key,label])=>field(label,input(String(selected[key] ?? 0),{type:'number',step:'1','aria-label':label,onchange:e=>{const n=Number(e.target.value);if(Number.isFinite(n)){selected[key]=key==='w'||key==='h'?Math.max(2,Math.min(400,n)):Math.max(-400,Math.min(400,n));e.target.value=String(selected[key]);update();}}}))),
          ),
          el('div',{class:'row tight scene-wrap'},
            selected.kind==='image'?el('label',{class:'tiny'},'Цвет обводки ',el('input',{type:'color',value:selected.outlineColor||'#ffffff','aria-label':'Цвет обводки',oninput:e=>{selected.outlineColor=e.target.value;update();}})):null,
            selected.kind==='image'?field('Обводка',input(String(selected.outlineWidth||0),{type:'number',min:'0',max:'20',step:'1','aria-label':'Толщина обводки',onchange:e=>{selected.outlineWidth=Math.max(0,Math.min(20,Number(e.target.value)||0));update();}})):null,
            selected.kind==='text'?el('label',{class:'tiny'},'Цвет ',el('input',{type:'color',value:selected.color||'#f3e8d6',oninput:e=>{selected.color=e.target.value;update();}})):null,
            selected.kind==='text'?field('Размер текста',input(String(selected.size||4),{type:'number',min:'1',max:'20',step:'0.5',onchange:e=>{selected.size=Math.max(1,Math.min(20,Number(e.target.value)||4));update();}})):null,
            field('Поворот °',input(String(selected.rotate||0),{type:'number',onchange:e=>{selected.rotate=Number(e.target.value)||0;update();}})),
            field('Прозрачность %',input(String(Math.round((selected.opacity??1)*100)),{type:'number',min:'0',max:'100',onchange:e=>{selected.opacity=Math.max(0,Math.min(100,Number(e.target.value)||0))/100;update();}})))
        ):null),
      el('div', { class: 'panel', style: { padding: '14px' } },
        el('div', { class: 'stack-2' },
          el('div', { class: 'grid cols-2' }, field('Название сцены (для мастера)', nameI), field('Подзаголовок на экране', subI)),
          field('Презентация сцены',select(groupOptions(),s.presentationId||'',{'aria-label':'Переместить сцену в презентацию',onchange:e=>{const id=e.target.value;if(id)s.presentationId=id;else delete s.presentationId;c.saveScenes();setPresentation(id,s.id);}})),
          field('Заголовок', titleI),
          field('Текст', textI),
          el('div', { class: 'grid cols-2' }, field('Фон', imgInput), field('Тема', select([{ value: 'ember', label: 'Пепел' }, { value: 'dark', label: 'Тьма' }, { value: 'parchment', label: 'Пергамент' }], s.theme || 'ember', { onchange: (e) => { s.theme = e.target.value; c.saveScenes(); drawStage(); } }))),
          el('div', { class: 'row tight' },
            btn('Элементы', { icon: 'layers', size: 'sm', onClick: () => openElements(s) }),
            btn('Показать игрокам', { icon: 'screen', size: 'sm', cls: 'primary', onClick: () => present() }),
            btn('Копировать', { icon: 'copy', size: 'sm', onClick: () => { const cp = deepClone(s); cp.id = uid('s_'); cp.name += ' (копия)'; c.scenes.push(cp); c.saveScenes(); state.id = cp.id; drawList(); revealSelectedScene(); drawStage(); drawEditor(); } }),
          ),
        ),
      ),
    );
  }

  function openElements(s) {
    s.elements = s.elements || [];
    const host = el('div', { class: 'stack-2' });
    const draw = () => {
      host.replaceChildren(
        ...(s.elements || []).map((e2, i) => el('div', { class: 'sub-card', style: { padding: '10px' } },
          el('div', { class: 'row between' },
            el('b', {}, (e2.kind === 'image' ? 'Картинка' : 'Текст') + ' #' + (i + 1)),
            btn('Выбрать',{size:'sm',onClick:()=>{state.selected=e2;state.drawTool='select';drawStage();drawEditor();m.close();}}),
            iconBtn('trash', 'Удалить', () => { s.elements.splice(i, 1); c.saveScenes(); drawStage(); draw(); }, 'ghost'),
          ),
          el('div', { class: 'grid cols-4', style: { gap: '5px', marginTop: '6px' } },
            ...['x', 'y', 'w', 'h'].map(k => el('div', { class: 'field' },
              el('label', { style: { fontSize: '8px' } }, k.toUpperCase()),
              input(String(e2[k] || 0), { type: 'number', class: 'input xs', onchange: (ev) => { e2[k] = parseFloat(ev.target.value) || 0; c.saveScenes(); drawStage(); } }),
            )),
          ),
          e2.kind === 'text'
            ? el('div', { class: 'stack-2' }, field('Текст', textarea(e2.text || '', { rows: 2, oninput: (ev) => { e2.text = ev.target.value; c.saveScenes(); drawStage(); } })))
            : el('div', { class: 'field' }, el('label', {}, 'Картинка'), el('input', { type: 'file', accept: 'image/*', class: 'input', onchange: async (ev) => { const f = ev.target.files?.[0]; if (f) { e2.src = await imageToDataURL(f, 1400, 0.85); delete e2.originalSrc; c.saveScenes(); drawStage(); draw(); } } })),
        )),
      );
    };
    const m = openModal({
      title: 'Элементы сцены', size: 'md',
      body: el('div', { class: 'stack-2' },
        el('div', { class: 'row tight' },
          btn('＋ Текст', { size: 'sm', onClick: () => { s.elements.push({ kind: 'text', x: 10, y: 60, w: 40, h: 12, text: 'Новый текст', size: 4, color: '#f3e8d6' }); c.saveScenes(); drawStage(); draw(); } }),
          btn('＋ Картинка', { size: 'sm', onClick: () => { s.elements.push({ kind: 'image', x: 30, y: 30, w: 40, h: 40, src: '' }); c.saveScenes(); draw(); } }),
        ),
        host,
        el('div', { class: 'tiny muted' }, 'Координаты в процентах от размера сцены.'),
      ),
      foot: [el('button', { class: 'btn primary', onclick: () => m.close() }, 'Готово')],
    });
    draw();
  }

  function addScene() {
    const s = newScene('Сцена ' + (c.scenes.length + 1));
    if(state.presentationId)s.presentationId=state.presentationId;
    c.scenes.push(s); c.saveScenes();
    state.id = s.id;
    c.meta.lastSceneId=s.id;c.saveMeta();
    drawList(); revealSelectedScene(); drawStage(); drawEditor();
  }

  function sceneMenu(e, s) {
    const r = e.target.getBoundingClientRect();
    contextMenu(r.left, r.bottom + 2, [
      { icon: 'play', label: 'Показ', onClick: () => { state.id = s.id; state.selected = null; drawList(); drawStage(); drawEditor(); present(); } },
      { icon: 'copy', label: 'Дублировать', onClick: () => { const cp = deepClone(s); cp.id = uid('s_'); cp.name += ' (копия)'; c.scenes.push(cp); c.saveScenes(); drawList(); } },
      { icon: 'trash', label: 'Удалить', danger: true, onClick: async () => {
        if (await confirmDialog({ title: 'Удалить сцену?', text: s.name, danger: true })) {
          c.scenes = c.scenes.filter(x => x.id !== s.id); c.saveScenes();
          state.id = visibleScenes()[0]?.id || null; c.meta.lastSceneId=state.id;c.saveMeta(); drawList(); drawStage(); drawEditor();
        }
      } },
    ]);
  }

  function present() {
    const s = cur();
    if (!s) return;
    c.meta.lastSceneId=s.id;
    bus.emit('stage:scene', s);
    c.meta.stageMode = 'scene';
    c.saveMeta();
    header.navigate('table', { mode: 'scene', id: s.id });
  }

  let alive=true;
  drawPresentationPicker(); drawList(); revealSelectedScene(); drawStage(); drawEditor();
  imageAiStatus().then(status=>{if(alive && status.editing){state.aiEdit=true;drawEditor();}});
  return { destroy() {alive=false;} };
}
