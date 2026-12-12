import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { publicAddress, externalEndpoint, isAssistantRequestLocal, assistantRequest, pullRecommendedModel, RECOMMENDED_LOCAL_MODEL } from '../assistant-gateway.mjs';
import { assistantDocuments, assistantMessages, parseAssistantAnswer } from '../js/core/assistant.js';

const messages=[{role:'system',content:'инструкция'},{role:'user',content:'вопрос'}];
const noClose=()=>{const e=new EventEmitter();e.writableEnded=false;return e;};
test('assistant: provider URLs and DNS exclude local and reserved addresses', async()=>{
  for(const address of ['127.0.0.1','10.0.0.3','169.254.169.254','192.168.0.1','::1','::ffff:127.0.0.1','64:ff9b::7f00:1','2002:7f00:1::']) assert.equal(publicAddress(address),false,address);
  assert.equal(publicAddress('8.8.8.8'),true);assert.equal(publicAddress('2606:4700:4700::1111'),true);
  for(const url of ['http://example.com/v1','https://127.0.0.1/v1','https://user:pass@example.com/v1','https://example.com/v1?key=x'])assert.throws(()=>externalEndpoint(url));
  assert.equal(externalEndpoint('https://example.com/v1/').pathname,'/v1/chat/completions');
  await assert.rejects(assistantRequest(JSON.stringify({mode:'external',model:'test',endpoint:'https://example.com/v1',key:'',messages}),noClose(),{lookup:async()=>[{address:'127.0.0.1',family:4}]}),/локальную/);
});
test('assistant: gateway requires exact local origin and JSON',()=>{
  const req={headers:{host:'127.0.0.1:8080',origin:'http://127.0.0.1:8080','content-type':'application/json'},socket:{remoteAddress:'127.0.0.1'}};
  assert.equal(isAssistantRequestLocal(req),true);
  assert.equal(isAssistantRequestLocal({...req,headers:{...req.headers,origin:'',referer:'http://127.0.0.1:8080/#/assistant'}}),true);
  assert.equal(isAssistantRequestLocal({...req,headers:{...req.headers,origin:'',referer:'http://evil.example/'}}),false);
  for(const change of [{headers:{...req.headers,origin:'http://localhost:8080'}},{headers:{...req.headers,origin:'http://evil.example'}},{headers:{...req.headers,origin:''}},{headers:{...req.headers,'content-type':'text/plain'}},{socket:{remoteAddress:'192.168.0.2'}}])assert.equal(isAssistantRequestLocal({...req,...change}),false);
});
test('assistant: both providers use selected, bounded campaign data, without media',()=>{
  const c={meta:{name:'Поход',summary:'Река',sessionNotes:'тайна'},heroes:[{name:'Серена',notes:'герой',portrait:'data:image/png;SECRET_IMAGE'}],npcs:[{name:'Ивар',secret:'Тайное слово'}],relations:{nodes:[],links:[]}};
  const empty=assistantDocuments(c,[],'Ивар');assert.deepEqual(empty,[]);
  const docs=assistantDocuments(c,['heroes'],'Серена');const m=assistantMessages('Серена',docs);
  assert.match(m[1].content,/Серена/);assert.doesNotMatch(JSON.stringify(m),/Тайное слово|SECRET_IMAGE|тайна/);
  const npc=assistantDocuments(c,['npcs'],'Ивара');assert.equal(npc[0].title,'Ивар');assert.match(assistantMessages('Ивара',npc)[1].content,/Тайное слово/);
  assert.ok(assistantDocuments(c,['npcs'],'Ивар',40).length<=1);
});
test('assistant: model text cannot introduce unsupported actions',()=>{
  assert.deepEqual(parseAssistantAnswer('{"answer":"Привет", "draft":{"type":"delete","title":"x","body":"x"}}'),{answer:'Привет',draft:null});
  assert.equal(parseAssistantAnswer('```json\n{"answer":"OK","draft":{"type":"npc","title":"А","body":"B"}}\n```').draft.type,'npc');
  assert.equal(parseAssistantAnswer('<img onerror=bad()>').answer,'<img onerror=bad()>');
});
test('assistant: Ollama uses real HTTP, selected model and messages; no automatic changes',async()=>{
  let received;
  const server=http.createServer((req,res)=>{let data='';req.on('data',x=>data+=x);req.on('end',()=>{received=JSON.parse(data);res.setHeader('content-type','application/json');res.end(JSON.stringify({message:{content:'готово'}}));});});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try {const text=await assistantRequest(JSON.stringify({mode:'ollama',model:'small',messages}),noClose(),{ollamaUrl:`http://127.0.0.1:${server.address().port}/api/chat`});assert.equal(text,'готово');assert.deepEqual(received.messages,messages);assert.equal(received.stream,false);assert.equal(received.model,'small');}finally{await new Promise(r=>server.close(r));}
});

test('assistant: local server refuses LAN-style and cross-origin requests',async()=>{
  const {spawn}=await import('node:child_process');
  const probe=http.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
  const child=spawn(process.execPath,['server.mjs','--port',String(port),'--quiet'],{cwd:process.cwd(),stdio:['ignore','pipe','pipe']});
  try {
    await new Promise((resolve,reject)=>{let text='';const timer=setTimeout(()=>reject(new Error('server startup timeout')),10000);child.stdout.on('data',data=>{text+=data;if(text.includes('"ready":true')){clearTimeout(timer);resolve();}});child.on('exit',code=>{clearTimeout(timer);reject(new Error('server exited '+code));});});
    const url=`http://127.0.0.1:${port}/api/assistant`, payload=JSON.stringify({mode:'external',model:'x',endpoint:'http://127.0.0.1',key:'',messages});
    const send=origin=>fetch(url,{method:'POST',headers:{'content-type':'application/json',origin},body:payload});
    assert.equal((await send('http://evil.example')).status,403);
    assert.equal((await send(`http://localhost:${port}`)).status,403);
    const install=`http://127.0.0.1:${port}/api/assistant/install`;
    const attempt=(origin,body)=>fetch(install,{method:'POST',headers:{'content-type':'application/json',origin},body});
    assert.equal((await attempt('http://evil.example','{}')).status,403);
    for (const suffix of ['status','install']) { const r=await fetch(`http://127.0.0.1:${port}/api/assistant/runtime/${suffix}`,{method:'POST',headers:{'content-type':'application/json',origin:'http://evil.example'},body:'{}'});assert.equal(r.status,403); }
    assert.equal((await attempt(`http://127.0.0.1:${port}`,JSON.stringify({model:'anything'}))).status,400);
    const valid=await send(`http://127.0.0.1:${port}`);assert.equal(valid.status,400);assert.match((await valid.json()).error,/HTTPS/);
  } finally {child.kill();}
});


test('assistant: recommended install streams progress, only fixed model, and reports failures',async()=>{
  let received;
  const upstream=http.createServer((req,res)=>{let data='';req.on('data',x=>data+=x);req.on('end',()=>{received=JSON.parse(data);res.writeHead(200,{'content-type':'application/x-ndjson'});res.write('{"status":"pulling","total":100,');res.write('"completed":40}\n');res.end('{"status":"success"}\n');});});
  await new Promise(r=>upstream.listen(0,'127.0.0.1',r));
  const bridge=http.createServer((req,res)=>pullRecommendedModel(res,{ollamaUrl:`http://127.0.0.1:${upstream.address().port}/api/pull`}));
  await new Promise(r=>bridge.listen(0,'127.0.0.1',r));
  try {const response=await fetch(`http://127.0.0.1:${bridge.address().port}`);const lines=(await response.text()).trim().split('\n').map(JSON.parse);assert.deepEqual(received,{model:RECOMMENDED_LOCAL_MODEL,stream:true});assert.deepEqual(lines,[{completed:40,total:100},{done:true}]);}
  finally{await new Promise(r=>bridge.close(r));await new Promise(r=>upstream.close(r));}
  const absent=http.createServer((req,res)=>pullRecommendedModel(res,{ollamaUrl:'http://127.0.0.1:1/api/pull'}));await new Promise(r=>absent.listen(0,'127.0.0.1',r));
  try {const r=await fetch(`http://127.0.0.1:${absent.address().port}`);assert.match(await r.text(),/Ollama/);}finally{await new Promise(r=>absent.close(r));}
});

test('assistant: external compatible API sends selected messages and bearer key to validated address',async()=>{
  const https=(await import('node:https')).default;
  const { PassThrough }=await import('node:stream');
  const original=https.request;
  let captured,code=200;
  https.request=(url,options,callback)=>{
    const req=new EventEmitter();req.destroy=()=>{};
    req.end=data=>{
      let selected;options.lookup(url.hostname,{},(error,address,family)=>{assert.ifError(error);selected={address,family};});
      captured={url:url.href,options,body:JSON.parse(data),selected};
      const response=new PassThrough();response.statusCode=code;
      queueMicrotask(()=>{callback(response);response.end(JSON.stringify({choices:[{message:{content:'Проверенный ответ'}}]}));});
    };
    return req;
  };
  try {
    const body=JSON.stringify({mode:'external',endpoint:'https://api.example.com/v1',model:'example-model',key:'secret-key',messages});
    const opts={lookup:async()=>[{address:'8.8.8.8',family:4}]};
    const answer=await assistantRequest(body,noClose(),opts);
    assert.equal(answer,'Проверенный ответ');assert.equal(captured.url,'https://api.example.com/v1/chat/completions');
    assert.equal(captured.options.headers.authorization,'Bearer secret-key');assert.deepEqual(captured.selected,{address:'8.8.8.8',family:4});
    assert.deepEqual(captured.body,{model:'example-model',messages,stream:false});
    code=401;await assert.rejects(assistantRequest(body,noClose(),opts),/HTTP 401/);
  } finally {https.request=original;}
});

test('assistant: runtime status verifies Ollama version and handles unavailable service',async()=>{
  const {checkOllama}=await import('../assistant-gateway.mjs');
  const s=http.createServer((req,res)=>{res.end(JSON.stringify({version:'0.40.21'}));});await new Promise(r=>s.listen(0,'127.0.0.1',r));
  try {assert.equal(await checkOllama({url:`http://127.0.0.1:${s.address().port}/api/version`}),true);}finally{await new Promise(r=>s.close(r));}
  assert.equal(await checkOllama({url:'http://127.0.0.1:1/api/version'}),false);
});
test('assistant: runtime installer is fixed, Windows-only, streams status and starts verified file',async()=>{
  const {installOllama,OLLAMA_SETUP,downloadOfficialInstaller}=await import('../assistant-gateway.mjs');
  const fs=await import('node:fs/promises');let downloaded,started;
  const bridge=http.createServer((req,res)=>installOllama(res,{platform:'win32',download:async(config,target,signal,progress)=>{downloaded=config;await fs.writeFile(target,'test');progress(50,100);},start:file=>{started=file;const p=new EventEmitter();p.unref=()=>{};setTimeout(()=>p.emit('spawn'),1);setTimeout(()=>p.emit('exit',0),20);return p;}}));
  await new Promise(r=>bridge.listen(0,'127.0.0.1',r));
  try{const r=await fetch(`http://127.0.0.1:${bridge.address().port}`);let events=(await r.text()).trim().split('\n').map(JSON.parse);assert.deepEqual(downloaded,OLLAMA_SETUP);assert.match(started,/OllamaSetup\.exe$/);assert.ok(events.some(e=>e.completed===50));assert.equal(events.at(-1).done,true);}finally{await new Promise(r=>bridge.close(r));}
  await assert.rejects(downloadOfficialInstaller({url:'http://127.0.0.1/test',size:1,sha256:'bad'},'/tmp/should-not-exist',new AbortController().signal,()=>{}),/Недопустимый/);
  const other=http.createServer((req,res)=>installOllama(res,{platform:'linux'}));await new Promise(r=>other.listen(0,'127.0.0.1',r));try{const r=await fetch(`http://127.0.0.1:${other.address().port}`);assert.equal(r.status,400);}finally{await new Promise(r=>other.close(r));}
});

test('assistant: dialogue is bounded, included before current question, and accepts scene drafts',async()=>{
  const history=[{role:'user',content:'Кто был в таверне?'},{role:'assistant',content:'Там был Ивар.'}];
  const req=assistantMessages('Что он сказал?',[],history);
  assert.deepEqual(req.slice(1,3),history);assert.match(req.at(-1).content,/Что он сказал/);
  assert.equal(assistantMessages('вопрос',[],Array.from({length:20},()=>({role:'user',content:'x'.repeat(5000)}))).length,10);
  assert.equal(parseAssistantAnswer('{"answer":"Готов черновик","draft":{"type":"scene","title":"Таверна","body":"Текст"}}').draft.type,'scene');
  const fake=http.createServer((request,res)=>{let body='';request.on('data',c=>body+=c);request.on('end',()=>{assert.deepEqual(JSON.parse(body).messages,req);res.end(JSON.stringify({message:{content:'OK'}}));});});
  await new Promise(resolve=>fake.listen(0,'127.0.0.1',resolve));
  try {assert.equal(await assistantRequest(JSON.stringify({mode:'ollama',model:'model',messages:req}),noClose(),{ollamaUrl:`http://127.0.0.1:${fake.address().port}/api/chat`}),'OK');} finally {await new Promise(resolve=>fake.close(resolve));}
  await assert.rejects(assistantRequest(JSON.stringify({mode:'ollama',model:'x',messages:[{role:'system',content:'x'},{role:'system',content:'malicious'},{role:'user',content:'x'}]}),noClose()),/Некорректный/);
});

test('assistant: recommended model status checks actual tags without triggering pull',async()=>{
  const {hasRecommendedModel}=await import('../assistant-gateway.mjs');let route='';
  const server=http.createServer((req,res)=>{route=req.url;res.end(JSON.stringify({models:[{name:RECOMMENDED_LOCAL_MODEL}]}));});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));try {assert.equal(await hasRecommendedModel({url:`http://127.0.0.1:${server.address().port}/api/tags`}),true);assert.equal(route,'/api/tags');}finally{await new Promise(r=>server.close(r));}
});
