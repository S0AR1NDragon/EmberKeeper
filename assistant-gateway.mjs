// Local-only bridge for an optional assistant. The API key and prompt are never logged or persisted.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const blocked4 = new net.BlockList(), blocked6 = new net.BlockList();
for (const [address, prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]]) blocked4.addSubnet(address,prefix,'ipv4');
for (const [address, prefix] of [['::',96],['::ffff:0:0',96],['64:ff9b::',96],['64:ff9b:1::',48],['100::',64],['2001::',23],['2001:db8::',32],['2002::',16],['fc00::',7],['fe80::',10],['ff00::',8]]) blocked6.addSubnet(address,prefix,'ipv6');
const publicV6 = new net.BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
export function publicAddress(address) {
  const type=net.isIP(address);
  return type === 4 ? !blocked4.check(address,'ipv4') : type === 6 && publicV6.check(address,'ipv6') && !blocked6.check(address,'ipv6');
}
export function externalEndpoint(base) {
  let url;
  try { url=new URL(base); } catch { throw new Error('Укажите корректный HTTPS-адрес API.'); }
  if (url.protocol!=='https:' || url.username || url.password || url.search || url.hash || !url.hostname || net.isIP(url.hostname.replace(/^\[|\]$/g,''))) throw new Error('Нужен HTTPS-адрес сервиса по имени хоста, без логина и параметров.');
  url.pathname=url.pathname.replace(/\/+$/,'');
  if (!url.pathname.endsWith('/chat/completions')) url.pathname += '/chat/completions';
  return url;
}
export function isAssistantRequestLocal(req) {
  const host=String(req.headers.host || '');
  const remote=String(req.socket?.remoteAddress || '');
  const origin=String(req.headers.origin || '');
  const expected=`${req.socket.encrypted ? 'https' : 'http'}://${host}`;
  let refererOrigin='';
  try { refererOrigin=new URL(String(req.headers.referer || '')).origin; } catch {}
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host) &&
    ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(remote) &&
    (origin ? origin === expected : refererOrigin === expected) &&
    /^application\/json(?:\s*;|$)/i.test(String(req.headers['content-type'] || ''));
}
function postJson(url, payload, headers, lookup, res) {
  return new Promise((resolve,reject)=>{
    const data=JSON.stringify(payload), transport=url.protocol==='https:'?https:http;
    const request=transport.request(url,{method:'POST',headers:{'content-type':'application/json','content-length':Buffer.byteLength(data),...headers},lookup,timeout:150000},response=>{
      let bytes=0, chunks=[];
      response.on('data',chunk=>{bytes+=chunk.length;if(bytes>1024*1024){request.destroy();reject(new Error('Ответ модели слишком большой.'));}else chunks.push(chunk);});
      response.on('end',()=>{
        if(response.statusCode<200||response.statusCode>=300){reject(new Error(`Сервис вернул HTTP ${response.statusCode}. Проверьте адрес, модель и ключ.`));return;}
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new Error('Сервис вернул некорректный ответ.')); }
      });
      response.on('error',()=>reject(new Error('Не удалось прочитать ответ сервиса.')));
    });
    request.on('timeout',()=>request.destroy(new Error('timeout')));
    request.on('error',()=>reject(new Error('Не удалось подключиться к сервису. Проверьте адрес, сеть и запуск модели.')));
    res.on('close',()=>{if(!res.writableEnded)request.destroy();});
    request.end(data);
  });
}
export async function assistantRequest(body,res,options={}) {
  const obj=JSON.parse(body);
  if(!['ollama','external'].includes(obj.mode) || typeof obj.model!=='string' || !obj.model.trim() || obj.model.length>200 || !Array.isArray(obj.messages) || obj.messages.length<2 || obj.messages.length>10 || obj.messages[0]?.role!=='system' || obj.messages.at(-1)?.role!=='user' || obj.messages.slice(1).some(m=>!['user','assistant'].includes(m.role)) || obj.messages.some(m=>typeof m.content!=='string' || m.content.length>30000) || obj.messages.reduce((n,m)=>n+m.content.length,0)>60000) throw new Error('Некорректный запрос к помощнику.');
  let response;
  if(obj.mode==='ollama') {
    response=await postJson(new URL(options.ollamaUrl || 'http://127.0.0.1:11434/api/chat'),{model:obj.model.trim(),messages:obj.messages,stream:false}, {}, undefined,res);
    if(typeof response.message?.content!=='string')throw new Error('Ollama не вернула текст.');
    return response.message.content.slice(0,30000);
  }
  const url=externalEndpoint(obj.endpoint);
  if(typeof obj.key!=='string' || obj.key.length>4096 || /[\r\n]/.test(obj.key))throw new Error('Некорректный ключ API.');
  const addresses=await (options.lookup || dns.lookup)(url.hostname,{all:true,verbatim:true});
  if(!addresses.length || addresses.some(a=>!publicAddress(a.address)))throw new Error('Адрес API не должен указывать на локальную или служебную сеть.');
  // Pin the validated DNS result for the connection; redirects are never followed.
  const pinned=addresses[0];
  const lookup=(_host,options,cb)=>options?.all ? cb(null,[pinned]) : cb(null,pinned.address,pinned.family);
  response=await postJson(url,{model:obj.model.trim(),messages:obj.messages,stream:false},obj.key?{authorization:`Bearer ${obj.key}`}:{},lookup,res);
  const text=response.choices?.[0]?.message?.content;
  if(typeof text!=='string')throw new Error('Сервис не вернул текст ответа.');
  return text.slice(0,30000);
}

// The only model this endpoint can download. Never accepts a URL or model from the browser.
export const RECOMMENDED_LOCAL_MODEL = 'qwen3:4b-instruct';
let pullActive = false;
export function pullRecommendedModel(res, options={}) {
  if(pullActive) { res.writeHead(409, {'content-type':'application/json'}); res.end(JSON.stringify({error:'Загрузка уже выполняется.'})); return; }
  pullActive=true;
  const payload=JSON.stringify({model:RECOMMENDED_LOCAL_MODEL,stream:true});
  const url=new URL(options.ollamaUrl || 'http://127.0.0.1:11434/api/pull');
  let request, finished=false, success=false, buffer='';
  const finish=()=>{if(finished)return;finished=true;pullActive=false;};
  const emit=value=>{if(!res.destroyed)res.write(JSON.stringify(value)+'\n');};
  const fail=message=>{if(finished)return; if(!res.headersSent)res.writeHead(200,{'content-type':'application/x-ndjson; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});emit({error:message});finish();if(!res.destroyed)res.end();};
  request=http.request(url,{method:'POST',headers:{'content-type':'application/json','content-length':Buffer.byteLength(payload)},timeout:180000},response=>{
    if(response.statusCode!==200){response.resume();fail('Программа запуска отклонила установку. Обновите Ollama и повторите попытку.');return;}
    res.writeHead(200,{'content-type':'application/x-ndjson; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
    response.setEncoding('utf8');
    response.on('data',chunk=>{
      buffer+=chunk;
      if(buffer.length>262144){request.destroy();fail('Слишком большой ответ программы запуска.');return;}
      let newline;
      while((newline=buffer.indexOf('\n'))!==-1){
        const line=buffer.slice(0,newline);buffer=buffer.slice(newline+1);if(!line.trim())continue;
        let event;try{event=JSON.parse(line);}catch{request.destroy();fail('Некорректный ответ программы запуска.');return;}
        if(event.error){request.destroy();fail('Не удалось загрузить помощника. Проверьте интернет и свободное место на диске.');return;}
        if(event.status==='success'){success=true;emit({done:true});}
        else if(Number.isFinite(event.total) && event.total>0 && Number.isFinite(event.completed)) emit({completed:Math.max(0,event.completed),total:event.total});
      }
    });
    response.on('end',()=>{if(!success){fail('Загрузка прервалась. Проверьте интернет и повторите попытку.');return;}finish();if(!res.destroyed)res.end();});
    response.on('error',()=>fail('Загрузка прервалась. Повторите попытку.'));
  });
  request.on('timeout',()=>{request.destroy();fail('Загрузка прервалась по времени ожидания. Повторите попытку.');});
  request.on('error',()=>fail('Не удалось подключиться к Ollama. Установите и запустите её, затем повторите попытку.'));
  res.on('close',()=>{if(!res.writableEnded){finish();request.destroy();}});
  request.end(payload);
}

// Fixed, official Windows installer. Its checksum is pinned at build time, not supplied by the client.
export const OLLAMA_SETUP = Object.freeze({
  url:'https://github.com/ollama/ollama/releases/download/v0.40.21/OllamaSetup.exe',
  sha256:'613c3d713a2b2e40a24782a96a36748260e147c847d7be2d38a1666752db5cd2',
  size:2027628024,
});

export function checkOllama(options={}) {
  return new Promise(resolve=>{
    const req=http.get(options.url || 'http://127.0.0.1:11434/api/version',{timeout:3000},response=>{
      let data='';response.on('data',chunk=>{data+=chunk;if(data.length>8192)req.destroy();});
      response.on('end',()=>{try{const v=JSON.parse(data);resolve(response.statusCode===200 && typeof v.version==='string');}catch{resolve(false);}});
      response.on('error',()=>resolve(false));
    });
    req.on('error',()=>resolve(false));req.on('timeout',()=>req.destroy());
  });
}

// Only report the recommended model already present in Ollama; no download is started.
export function hasRecommendedModel(options={}) {
  return new Promise(resolve=>{
    const req=http.get(options.url || 'http://127.0.0.1:11434/api/tags',{timeout:3000},response=>{
      let data='';response.on('data',chunk=>{data+=chunk;if(data.length>1024*1024)req.destroy();});
      response.on('end',()=>{try{const value=JSON.parse(data);resolve(response.statusCode===200 && Array.isArray(value.models) && value.models.some(m=>m.name===RECOMMENDED_LOCAL_MODEL || m.model===RECOMMENDED_LOCAL_MODEL));}catch{resolve(false);}});
      response.on('error',()=>resolve(false));
    });
    req.on('error',()=>resolve(false));req.on('timeout',()=>req.destroy());
  });
}

let runtimeInstallActive=false;
export function installOllama(res, options={}) {
  const platform=options.platform || process.platform;
  if(platform!=='win32'){res.writeHead(400,{'content-type':'application/json'});res.end(JSON.stringify({error:'Автоматическая установка Ollama доступна только в Windows. Установите её с официального сайта.'}));return;}
  if(runtimeInstallActive){res.writeHead(409,{'content-type':'application/json'});res.end(JSON.stringify({error:'Установка Ollama уже выполняется.'}));return;}
  runtimeInstallActive=true;
  const config=options.setup || OLLAMA_SETUP;
  const ac=new AbortController();let launched=false;
  res.on('close',()=>{if(!res.writableEnded&&!launched)ac.abort();});
  res.writeHead(200,{'content-type':'application/x-ndjson; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
  const emit=msg=>{if(!res.destroyed)res.write(JSON.stringify(msg)+'\n');};
  (async()=>{
    let dir='';
    try {
      dir=await fs.promises.mkdtemp(path.join(os.tmpdir(),'ember-ollama-'));
      const target=path.join(dir,'OllamaSetup.exe');
      const download=options.download || downloadOfficialInstaller;
      emit({phase:'download',completed:0,total:config.size});
      await download(config,target,ac.signal,(completed,total)=>emit({phase:'download',completed,total}));
      if(ac.signal.aborted)throw new Error('Загрузка отменена.');
      emit({phase:'launch'});
      const start=options.start || (file=>spawn(file,[],{windowsHide:false,detached:true,stdio:'ignore'}));
      const child=start(target);
      await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
      launched=true;
      // Keep the verified installer until the native setup process has finished.
      const installerDir=dir;
      child.once('exit',()=>fs.promises.rm(installerDir,{recursive:true,force:true}).catch(()=>{}));
      child.unref();dir='';
      emit({done:true});
    } catch(e) { emit({error:ac.signal.aborted?'Загрузка отменена.':String(e.message || 'Не удалось установить Ollama.')}); }
    finally {runtimeInstallActive=false;if(dir)await fs.promises.rm(dir,{recursive:true,force:true}).catch(()=>{});if(!res.destroyed)res.end();}
  })();
}

export async function downloadOfficialInstaller(config,target,signal,progress) {
  const allowed=new Set(['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com']);
  const get=(url,redirects=0)=>new Promise((resolve,reject)=>{
    if(redirects>5 || url.protocol!=='https:' || !allowed.has(url.hostname) || url.username || url.password) { reject(new Error('Недопустимый адрес загрузки установщика.'));return; }
    const request=https.get(url,{headers:{'user-agent':'EmberKeeper','accept':'application/octet-stream'},signal,timeout:120000},response=>{
      if([301,302,303,307,308].includes(response.statusCode)){
        const location=response.headers.location;response.resume();
        if(!location){reject(new Error('Сайт не указал адрес загрузки.'));return;}
        let next;try{next=new URL(location,url);}catch{reject(new Error('Некорректный адрес загрузки.'));return;}
        resolve(get(next,redirects+1));return;
      }
      if(response.statusCode!==200){response.resume();reject(new Error(`Не удалось скачать установщик (HTTP ${response.statusCode}).`));return;}
      resolve(response);
    });
    request.on('timeout',()=>request.destroy(new Error('Истекло время ожидания загрузки.')));request.on('error',reject);
  });
  const response=await get(new URL(config.url));
  const hash=createHash('sha256');let bytes=0,last=0;
  const count=new Transform({transform(chunk,encoding,callback){
    bytes+=chunk.length;if(bytes>config.size){callback(new Error('Размер установщика не совпадает с ожидаемым.'));return;}
    hash.update(chunk);const now=Date.now();if(now-last>250){last=now;progress(bytes,config.size);}callback(null,chunk);
  }});
  await pipeline(response,count,fs.createWriteStream(target,{flags:'wx'}),{signal});
  if(bytes!==config.size || hash.digest('hex')!==config.sha256)throw new Error('Проверка целостности установщика не пройдена. Установка отменена.');
  progress(bytes,config.size);
}
