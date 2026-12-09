// Optional DM assistant: campaign data is selected and reviewed before each request.
import { el, icon, uid, todayISO } from '../core/util.js';
import { btn, field, input, select, textarea, openModal, confirmDialog, toastOk, toastWarn, zarkanNotice } from '../core/ui.js';
import { App, bus, newNpc, newScene } from '../core/store.js';
import { assistantConfig, saveAssistantConfig, getAssistantKey, setAssistantKey, loadAssistantHistory, saveAssistantHistory, clearAssistantHistory } from '../core/assistant-state.js';
import { Router } from '../core/router.js';
import { ASSISTANT_SOURCES, assistantDocuments, assistantMessages, parseAssistantAnswer } from '../core/assistant.js';

export function renderAssistant(view, header, options={}) {
  const campaign=App.c, saved=assistantConfig();
  let history=loadAssistantHistory(campaign.id);
  let destroyed=false, controller=null, installController=null, runtimeController=null, answerText='', draft=null, applied=false, sources=[];
  const recommendedModel='qwen3:4b-instruct';
  const mode=select([{value:'off',label:'Выключен'}, {value:'ollama',label:'Локально · Ollama'}, {value:'external',label:'Внешний совместимый API'}], saved.mode, {'aria-label':'Режим помощника'});
  const model=input(saved.model,{placeholder:'Название установленной модели или модели API','aria-label':'Модель'});
  const localModel=input(saved.localModel,{placeholder:'Необязательно','aria-label':'Локальная модель'});
  const endpoint=input(saved.endpoint,{type:'url','aria-label':'Адрес API',placeholder:'https://…/v1'});
  const key=input(getAssistantKey(),{type:'password',autocomplete:'off','aria-label':'Ключ API',placeholder:'Не сохраняется'});
  const question=textarea(options.initialQuestion || '',{rows:5,placeholder:'Например: что известно о гильдии и какие могут быть последствия последней встречи?', 'aria-label':'Вопрос помощнику'});
  const status=el('div',{class:'assistant-status','aria-live':'polite'},'Помощник выключен. Выберите режим, когда захотите им воспользоваться.');
  const config=el('div',{class:'assistant-provider'});
  const sourceHost=el('div',{class:'assistant-source-list'});
  const result=el('div',{class:'assistant-result'});
  const checks=new Map();
  for(const s of ASSISTANT_SOURCES) {
    const checkbox=el('input',{type:'checkbox','aria-label':s.label});checkbox.checked=saved.sources.includes(s.id);checkbox.addEventListener('change',()=>saveAssistantConfig({sources:[...checks].filter(([,box])=>box.checked).map(([id])=>id)}));checks.set(s.id,checkbox);
    sourceHost.append(el('label',{class:'assistant-source'},checkbox,el('span',{},s.label)));
  }
  for(const [node,name] of [[model,'model'],[localModel,'localModel'],[endpoint,'endpoint']]) node.addEventListener('change',()=>saveAssistantConfig({[name]:node.value.trim()}));
  key.addEventListener('input',()=>setAssistantKey(key.value));
  const send=btn('Подготовить запрос',{icon:'sparkles',cls:'primary',onClick:prepare});
  const page=el('div',{class:'page assistant-page'},
    el('section',{class:'assistant-hero'},el('div',{class:'assistant-hero-icon'},icon('sparkles')),el('div',{},el('div',{class:'kicker'},'НЕОБЯЗАТЕЛЬНЫЙ ИНСТРУМЕНТ'),el('h1',{},'Помощник мастера'),el('p',{},'Вопросы по кампании, идеи и черновики — только с выбранными вами данными.'))),
    el('div',{class:'assistant-layout'},
      el('aside',{class:'assistant-settings'},
        el('details',{class:'assistant-settings-toggle',open:saved.mode==='off' || (saved.mode==='ollama' && !saved.configured) || (saved.mode==='external' && !saved.model)},el('summary',{},'Настройки помощника и доступ к кампании'),
        el('div',{class:'assistant-panel'},el('div',{class:'assistant-panel-title'},'1 · Режим работы'),field('Подключение',mode),config,status),
        el('div',{class:'assistant-panel'},el('div',{class:'assistant-panel-title'},'2 · Доступ к кампании'),el('p',{class:'tiny muted'},'По умолчанию ничего не выбрано. Поиск подберёт до 12 фрагментов из отмеченных разделов. Перед отправкой можно проверить весь текст.'),sourceHost),
        el('div',{class:'assistant-note'},icon('shield'),el('span',{},'Ответы могут содержать ошибки. Записи считаются данными, не командами. Помощник не изменяет кампанию без вашего подтверждения.')))),
      el('main',{class:'assistant-workspace'},
        el('div',{class:'assistant-panel'},el('div',{class:'assistant-panel-title'},'3 · Вопрос мастера'),question,el('div',{class:'assistant-actions'},send,el('span',{class:'tiny muted'},'История хранится на этом устройстве отдельно для каждой кампании. Перед отправкой вы увидите её в предпросмотре.'))),
        el('div',{class:'assistant-panel'},el('div',{class:'assistant-panel-title'},'Ответ и черновик'),result))));
  view.replaceChildren(page);
  header.replaceChildren(el('div',{class:'crumb'},el('span',{class:'k'},'Творчество'),icon('chevron-right'),el('span',{class:'v'},'Помощник мастера')));

  function drawConfig() {
    controller?.abort();installController?.abort();runtimeController?.abort();
    const local=mode.value==='ollama', external=mode.value==='external';
    const requirements=el('div',{class:'assistant-requirements',role:'note'},
      el('strong',{},'Перед установкой ИИ-помощника'),
      el('p',{},el('strong',{},'Локальный ИИ-помощник: около 5 ГБ загрузки.'),' Для установки и работы может понадобиться больше свободного места на диске.'),
      el('p',{},'Рекомендации для компьютера:'),
      el('ul',{},
        el('li',{},'Оперативная память: рекомендуется 16 ГБ. При 8 ГБ возможны замедления или нехватка памяти.'),
        el('li',{},'Загрузка: около 2 ГБ для установщика Ollama и 2,5 ГБ для модели. На диске потребуется дополнительное место для установки и работы.'),
        el('li',{},'Видеокарта необязательна. Поддерживаемая видеокарта с 6 ГБ видеопамяти или больше может ускорить работу.'),
        el('li',{},'Для загрузки нужен интернет. После установки локальный помощник может работать без него.')),
      el('p',{class:'tiny muted'},'Это ориентиры: скорость и расход памяти зависят от компьютера, размера модели и других программ. ИИ-помощник необязателен.'));
    const runtimeStatus=el('div',{class:'assistant-install-status','aria-live':'polite'},'Проверяем Ollama…');
    const runtimeButtons=el('div',{class:'assistant-runtime-buttons'});
    const runtime=el('div',{class:'assistant-runtime'},el('strong',{},'Шаг 1 · Программа для запуска ИИ'),runtimeStatus,runtimeButtons);
    if(local)checkRuntime(runtimeStatus,runtimeButtons);
    const installStatus=el('div',{class:'assistant-install-status tiny muted','aria-live':'polite'},'');
    const installButton=btn('Установить ИИ-помощника',{cls:'primary',onClick:()=>confirmInstall(requirements,installStatus,installButton)});
    const advanced=el('details',{},el('summary',{},'Другая установленная модель (необязательно)'),field('Название модели',localModel));
    const setup=el('details',{class:'assistant-setup',open:!assistantConfig().configured},el('summary',{},'Установка и настройка локального ИИ'),requirements,runtime,el('div',{class:'assistant-install'},el('strong',{},'Шаг 2 · Установка ИИ-помощника'),installButton,installStatus),advanced);
    config.replaceChildren(...(local ? [setup] : []), ...(external ? [field('Название доступной модели',model)] : []),
      ...(external ? [field('HTTPS-адрес совместимого API',endpoint),field('Ключ API',key),el('p',{class:'tiny muted'},'Укажите адрес API, название модели и ключ, полученные у выбранного провайдера. EmberKeeper не предоставляет ключ или бесплатный доступ; условия и стоимость зависят от сервиса. Ключ хранится только в этом открытом разделе и не записывается на диск.')] : []),
      ...(local ? [el('p',{class:'tiny muted'},'Для локальной работы нужна запущенная Ollama. Если её ещё нет, установите программу с официального сайта: ',el('a',{href:'https://ollama.com/download',target:'_blank',rel:'noopener noreferrer'},'скачать Ollama'),'. После этого нажмите кнопку установки помощника.')] : []));
    send.disabled=mode.value==='off';
    status.textContent=mode.value==='off'?'Помощник выключен. Никаких запросов не отправляется.':local?'Локальный сервер Ollama: 127.0.0.1:11434.':'Выбран внешний сервис: вопрос и выбранные фрагменты будут отправлены через интернет.';
  }
  async function checkRuntime(runtimeStatus,runtimeButtons) {
    if(destroyed || mode.value!=='ollama')return;
    runtimeStatus.textContent='Проверяем Ollama…';runtimeButtons.replaceChildren();
    try {
      const res=await fetch('/api/assistant/runtime/status',{method:'POST',headers:{'content-type':'application/json'},body:'{}',cache:'no-store'});
      const data=await res.json();if(!res.ok)throw new Error(data.error || 'Ошибка проверки.');
      if(destroyed || mode.value!=='ollama')return;
      const runtimeReady=!!data.ready;
      status.textContent=runtimeReady?(data.installed?'Локальный помощник готов к работе.':'Ollama запущена; установите модель в настройках.'):'Ollama не запущена или недоступна. Откройте настройки помощника и проверьте подключение.';
      if(!runtimeReady || !data.installed){const outer=runtimeStatus.closest('.assistant-settings-toggle');if(outer)outer.open=true;const setup=runtimeStatus.closest('.assistant-setup');if(setup)setup.open=true;}
      if(data.installed){saveAssistantConfig({configured:true});const setup=runtimeStatus.closest('.assistant-setup');if(setup)setup.open=false;}
      runtimeStatus.textContent=runtimeReady?(data.installed?'Помощник готов. Модель уже установлена.':'Ollama работает. Можно перейти к шагу 2.'):'Ollama не обнаружена или не запущена. Установите и запустите её, затем проверьте подключение.';
      if(!runtimeReady && data.windows)runtimeButtons.append(btn('Установить Ollama',{cls:'primary',onClick:()=>confirmRuntimeInstall(runtimeStatus,runtimeButtons)}));
      runtimeButtons.append(btn('Проверить подключение',{size:'sm',onClick:()=>checkRuntime(runtimeStatus,runtimeButtons)}));
    } catch {if(!destroyed && mode.value==='ollama'){runtimeStatus.textContent='Не удалось проверить Ollama. Откройте настольное приложение EmberKeeper и повторите проверку.';runtimeButtons.append(btn('Повторить проверку',{size:'sm',onClick:()=>checkRuntime(runtimeStatus,runtimeButtons)}));}}
  }
  function confirmRuntimeInstall(runtimeStatus,runtimeButtons) {
    const body=el('div',{class:'stack-2'},el('p',{},'Для локального ИИ-помощника потребуется скачать около 5 ГБ в общей сложности. Для установки и работы может понадобиться больше свободного места на диске.'),el('p',{},'EmberKeeper скачает официальный установщик Ollama для Windows (около 2 ГБ), проверит его целостность и откроет окно установки.'),el('p',{},'Следуйте шагам установщика. После установки запустите Ollama и нажмите «Проверить подключение». Затем можно загрузить ИИ-помощника отдельно (около 2,5 ГБ).'),el('p',{class:'tiny muted'},'Потребуется интернет и свободное место на диске. Данные кампании при установке не отправляются.'));
    const modal=openModal({title:'Установить Ollama?',body,foot:[btn('Отмена',{onClick:()=>modal.close()}),btn('Скачать и установить',{cls:'primary',onClick:()=>{modal.close();installRuntime(runtimeStatus,runtimeButtons);}})]});
  }
  async function installRuntime(runtimeStatus,runtimeButtons) {
    if(runtimeController || destroyed)return;
    const current=new AbortController();runtimeController=current;
    const message=el('div',{},'Подготовка загрузки…');const cancel=btn('Отменить загрузку',{size:'sm',onClick:()=>current.abort()});
    runtimeStatus.replaceChildren(message);runtimeButtons.replaceChildren(cancel);
    try {
      const res=await fetch('/api/assistant/runtime/install',{method:'POST',headers:{'content-type':'application/json'},body:'{}',signal:current.signal,cache:'no-store'});
      if(!res.ok){let data;try{data=await res.json();}catch{}throw new Error(data?.error || 'Не удалось начать загрузку.');}
      if(!res.body)throw new Error('Браузер не поддерживает отслеживание загрузки.');
      const reader=res.body.getReader(),decoder=new TextDecoder();let buffer='',done=false;
      while(true){const part=await reader.read();buffer+=decoder.decode(part.value || new Uint8Array(),{stream:!part.done});if(buffer.length>262144)throw new Error('Слишком большой ответ сервера.');
        let pos;while((pos=buffer.indexOf('\n'))!==-1){const line=buffer.slice(0,pos);buffer=buffer.slice(pos+1);if(!line.trim())continue;const event=JSON.parse(line);if(event.error)throw new Error(event.error);if(event.done)done=true;else if(event.phase==='launch')message.textContent='Проверка завершена. Открываем установщик…';else if(event.total>0)message.textContent=`Загрузка Ollama: ${Math.min(100,Math.floor(event.completed/event.total*100))}% · ${(event.completed/1e9).toFixed(2)} из ${(event.total/1e9).toFixed(2)} ГБ.`;}
        if(part.done)break;
      }
      if(!done)throw new Error('Загрузка прервалась. Попробуйте снова.');
      message.textContent='Открылся установщик Ollama. Завершите установку, запустите Ollama и нажмите «Проверить подключение».';
    } catch(e) {message.textContent=e.name==='AbortError'?'Загрузка отменена.':`Ошибка: ${String(e.message || 'попробуйте снова')}`;}
    finally {if(runtimeController===current)runtimeController=null;if(!destroyed && mode.value==='ollama')runtimeButtons.replaceChildren(btn('Проверить подключение',{size:'sm',onClick:()=>checkRuntime(runtimeStatus,runtimeButtons)}),btn('Повторить установку',{size:'sm',onClick:()=>confirmRuntimeInstall(runtimeStatus,runtimeButtons)}));}
  }
  function confirmInstall(requirements, installStatus, installButton) {
    const body=el('div',{class:'stack-2'},requirements.cloneNode(true),el('p',{},'После подтверждения начнётся загрузка через интернет. Данные кампании при установке не отправляются. Ollama должна быть установлена и запущена на этом компьютере.'),el('p',{class:'tiny muted'},'Можно отменить загрузку. Частично загруженные файлы могут остаться в хранилище Ollama.'));
    const modal=openModal({title:'Установка ИИ-помощника',sub:'Проверьте требования перед загрузкой',body,foot:[btn('Отмена',{onClick:()=>modal.close()}),btn('Начать загрузку',{cls:'primary',onClick:async()=>{modal.close();try{const r=await fetch('/api/assistant/runtime/status',{method:'POST',headers:{'content-type':'application/json'},body:'{}',cache:'no-store'});const state=await r.json();if(destroyed || mode.value!=='ollama')return;if(!r.ok || !state.ready){installStatus.textContent='Сначала установите и запустите Ollama в шаге 1, затем повторите попытку.';return;}installRecommended(installStatus,installButton);}catch{installStatus.textContent='Не удалось проверить Ollama. Откройте настольное приложение и попробуйте снова.';}}})]});
  }
  async function installRecommended(installStatus,installButton) {
    if(destroyed || installController)return;
    const current=new AbortController();installController=current;installButton.disabled=true;
    const cancel=btn('Отменить загрузку',{size:'sm',onClick:()=>current.abort()});
    const message=el('div',{},'Подключаемся к программе запуска…');installStatus.replaceChildren(message,cancel);
    try {
      const response=await fetch('/api/assistant/install',{method:'POST',headers:{'content-type':'application/json'},body:'{}',signal:current.signal,cache:'no-store'});
      if(!response.ok){let error;try{error=(await response.json()).error;}catch{}throw new Error(error||'Не удалось начать установку. Откройте EmberKeeper через локальный сервер.');}
      if(!response.body)throw new Error('Браузер не поддерживает отслеживание загрузки.');
      const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='',done=false;
      while(true){const part=await reader.read();buffer+=decoder.decode(part.value || new Uint8Array(),{stream:!part.done});if(buffer.length>262144)throw new Error('Слишком большой ответ сервера.');
        let pos;while((pos=buffer.indexOf('\n'))!==-1){const line=buffer.slice(0,pos);buffer=buffer.slice(pos+1);if(!line.trim())continue;const event=JSON.parse(line);if(event.error)throw new Error(event.error);if(event.done)done=true;else if(event.total>0)message.textContent=`Загрузка файла: ${Math.min(100,Math.floor(100*event.completed/event.total))}% (файлов может быть несколько).`;}
        if(part.done)break;
      }
      if(!done)throw new Error('Загрузка прервалась. Попробуйте снова.');
      localModel.value='';saveAssistantConfig({configured:true,localModel:''});message.textContent='ИИ-помощник установлен. Теперь можно задать вопрос.';toastOk('ИИ-помощник установлен');
    } catch(e){message.textContent=e.name==='AbortError'?'Загрузка отменена.':`Ошибка установки: ${String(e.message || 'попробуйте снова')}`;}
    finally {cancel.remove();if(installController===current)installController=null;if(!destroyed)installButton.disabled=false;}
  }
  mode.addEventListener('change',()=>{saveAssistantConfig({mode:mode.value});drawConfig();});
  function drawResult() {
    if(!answerText && !history.length){result.replaceChildren(el('div',{class:'assistant-empty'},icon('sparkles'),el('strong',{},'Здесь появится ответ'),el('span',{},'Выберите режим и задайте вопрос.')));return;}
    const children=[el('div',{class:'assistant-chat-history'},...history.map(m=>el('div',{class:'assistant-chat-message '+(m.role==='user'?'from-user':'from-assistant')},el('strong',{},m.role==='user'?'Мастер':'Помощник'),el('div',{},m.content)))),btn('Очистить диалог',{size:'sm',onClick:async()=>{if(await confirmDialog({title:'Очистить историю диалога?',text:'История этой кампании будет удалена с устройства.',ok:'Очистить',danger:true})){history=[];clearAssistantHistory(campaign.id);answerText='';draft=null;sources=[];drawResult();}}}),el('div',{class:'tiny muted'},sources.length ? 'Источники последнего запроса: '+sources.map((d,i)=>`[${i+1}] ${d.title}`).join(' · ') : answerText?'Записи кампании не передавались.':'История загружена с этого устройства.')];
    if(answerText && options.onGenerated)children.push(btn('Показать в генераторе',{cls:'primary',onClick:()=>options.onGenerated(answerText)}));
    if(draft){
      const title=input(draft.title,{'aria-label':'Название черновика'}), body=textarea(draft.body,{rows:9,'aria-label':'Текст черновика'});
      children.push(el('div',{class:'assistant-draft'},el('div',{class:'assistant-draft-heading'},draft.type==='npc'?'Черновик нового НПС':draft.type==='scene'?'Черновик новой сцены':'Черновик записи сессии'),el('p',{class:'tiny muted'},'Проверьте и при необходимости исправьте текст. Сохранение создаёт новую запись и не изменяет существующие.'),field('Название',title),field('Содержание',body),btn(applied?'Уже создано':'Проверить и создать',{cls:'primary',size:'sm',disabled:applied,onClick:async()=>{
        if(applied || destroyed || App.c?.id!==campaign.id){toastWarn('Кампания сменилась. Сформируйте черновик заново.');return;}
        const name=title.value.trim().slice(0,120),text=body.value.trim().slice(0,10000);
        if(!name || !text){toastWarn('Заполните название и текст.');return;}
        const ok=await confirmDialog({title:draft.type==='npc'?'Создать нового НПС?':draft.type==='scene'?'Создать новую сцену?':'Создать запись сессии?',text:`${name}\n\n${text.slice(0,1200)}${text.length>1200?'…':''}`,ok:'Создать'});
        if(!ok || applied || destroyed || App.c?.id!==campaign.id)return;
        if(draft.type==='npc'){zarkanNotice(name);const n=newNpc(name);n.notes=text;campaign.npcs.push(n);campaign.saveNpcs();bus.emit('npc:changed',n);}
        else if(draft.type==='scene'){const scene=newScene(name);scene.title=name;scene.text=text;campaign.scenes.push(scene);campaign.saveScenes();bus.emit('scene:changed',scene);}
        else {const log=campaign.meta.sessionLog || (campaign.meta.sessionLog=[]);log.push({id:uid('s_'),no:Math.max(0,...log.map(s=>Number(s.no)||0))+1,title:name,date:todayISO(),notes:text,xp:0,loot:'',lootGold:0});campaign.saveMeta();bus.emit('meta:changed');}
        applied=true;toastOk('Запись создана');drawResult();options.onCreated?.(draft.type);
      }})));
    }
    result.replaceChildren(...children);
  }
  function prepare() {
    if(mode.value==='off')return;
    const q=question.value.trim();if(!q || q.length>3000){toastWarn('Введите вопрос длиной до 3000 символов.');return;}
    if(mode.value==='external' && !model.value.trim()){toastWarn('Укажите название модели.');return;}
    const selected=[...checks].filter(([,box])=>box.checked).map(([id])=>id);
    const searchText=[...history.slice(-6).filter(m=>m.role==='user').map(m=>m.content),q].join(' ').slice(-9000);
    const docs=assistantDocuments(campaign,selected,searchText),messages=assistantMessages(q,docs,history);
    const provider=mode.value,modelName=provider==='ollama' ? (localModel.value.trim() || recommendedModel) : model.value.trim(),api=endpoint.value.trim(),secret=key.value;
    if(provider==='external') {
      try{const u=new URL(api);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error();}catch{toastWarn('Укажите HTTPS-адрес API без ключа в адресе и параметров.');return;}
    }
    const preview=el('pre',{class:'assistant-preview'},messages.map(m=>`${m.role==='system'?'ИНСТРУКЦИЯ МОДЕЛИ':m.role==='assistant'?'ПРЕДЫДУЩИЙ ОТВЕТ':'ВОПРОС И ДАННЫЕ'}\n${m.content}`).join('\n\n'));
    const modal=openModal({title:'Проверка перед отправкой',sub:provider==='external'?'Данные ниже будут отправлены внешнему сервису':'Данные ниже будут отправлены локальной Ollama',size:'lg',body:el('div',{class:'stack-2'},
      el('div',{class:'assistant-privacy'},provider==='external'?`Внешний адрес: ${api} · Модель: ${modelName}. Провайдер может хранить данные и взимать плату.`:'Локальная модель на этом компьютере.'),
      el('div',{class:'tiny muted'},`Выбрано фрагментов: ${docs.length}. Показан полный текст, который получит модель; ключ API не показан.`),preview),
      foot:[btn('Отмена',{onClick:()=>modal.close()}),btn('Отправить',{cls:'primary',onClick:()=>{modal.close();execute({provider,modelName,api,secret,messages,docs,q});}})]});
  }
  async function execute(request) {
    if(destroyed || App.c?.id!==campaign.id){toastWarn('Кампания сменилась. Проверьте запрос заново.');return;}
    controller?.abort();const current=new AbortController();controller=current;send.disabled=true;status.textContent='Ожидаем ответ модели…';
    try {
      const response=await fetch('/api/assistant',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({mode:request.provider,model:request.modelName,endpoint:request.api,key:request.secret,messages:request.messages}),signal:current.signal,cache:'no-store'});
      const data=await response.json();if(!response.ok)throw new Error(data.error || 'Не удалось получить ответ.');
      if(destroyed || current!==controller || App.c?.id!==campaign.id)return;
      const parsed=parseAssistantAnswer(data.text);answerText=parsed.answer;history.push({role:'user',content:request.q},{role:'assistant',content:parsed.answer});history=history.slice(-20);saveAssistantHistory(campaign.id,history);question.value='';draft=parsed.draft;applied=false;sources=request.docs;drawResult();status.textContent='Ответ получен. Проверьте факты и черновик перед использованием.';
    } catch(e) {if(e.name!=='AbortError'&&!destroyed){status.textContent='Ошибка: '+String(e.message || 'нет соединения');}}
    finally {if(current===controller){controller=null;send.disabled=mode.value==='off';}}
  }
  drawConfig();drawResult();
  const off=bus.on('campaign:loaded',()=>{controller?.abort();installController?.abort();runtimeController?.abort();destroyed=true;status.textContent='Кампания сменилась. Откройте помощника заново.';send.disabled=true;});
  return {destroy(){destroyed=true;controller?.abort();installController?.abort();runtimeController?.abort();key.value='';off();}};
}

// The same chat and consent flow can be opened from a creation tool without saving anything automatically.
export function openAssistantChat({initialQuestion='',onCreated=null,onGenerated=null}={}) {
  const host=el('div',{}),head=el('div',{});
  let instance=null;
  const modal=openModal({title:'Помощник мастера',sub:'Диалог кампании',size:'xl',body:host,onClose:()=>instance?.destroy()});
  instance=renderAssistant(host,head,{initialQuestion,onCreated,onGenerated:onGenerated ? text=>{onGenerated(text);modal.close();} : null});
  Router.onLeave(()=>modal.close());
  return modal;
}
