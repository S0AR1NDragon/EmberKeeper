import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, copyFile, chmod, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { createImageAiGateway } from '../image-ai-gateway.mjs';

async function setup(t) {
  const dir=await mkdtemp(path.join(tmpdir(),'image-ai-gateway-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const model=path.join(dir,'model'),engine=path.join(dir,'engine');
  await writeFile(model,'model');await writeFile(engine,'engine');
  return {dir,model,engine};
}

test('без двигателя и весов функции недоступны', async () => {
  const gateway=createImageAiGateway();
  assert.deepEqual(await gateway.status(),{generation:false,editing:false,busy:false});
  await assert.rejects(gateway.request('generate',{prompt:'tavern'}),/недоступна/);
});

test('запрещает пути клиента, ошибки base64 и параллельную работу', async t => {
  const {model,engine}=await setup(t);
  let unblock,received;const ready=new Promise(resolve=>{unblock=resolve;});
  const gateway=createImageAiGateway({executable:engine,generationModel:model,editingModel:model,
    makeRuntime:()=>({generate:async options=>{received=options;await ready;return Buffer.from('result');},edit:async options=>{received=options;return Buffer.from('edit');}})});
  await assert.rejects(gateway.request('generate',{prompt:'x',model:'/other'}),/Некорректный/);
  await assert.rejects(gateway.request('edit',{prompt:'x',source:'##',mask:'aA=='}),/изображение/);
  const p=gateway.request('generate',{prompt:'safe'});
  // Let asynchronous stat calls and the job start.
  while (!received) await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await gateway.status()).busy,true);
  await assert.rejects(gateway.request('edit',{prompt:'x'}),/уже выполняется/);
  assert.equal(gateway.setEditingModel(model),false);assert.equal(gateway.setGenerationModel(model),false);
  unblock();assert.equal((await p).image,Buffer.from('result').toString('base64'));
  assert.equal(gateway.setEditingModel(model),true);assert.equal(gateway.setGenerationModel(model),true);
  assert.equal((await gateway.status()).busy,false);
  await gateway.request('edit',{prompt:'edit',source:'aA==',mask:'aA=='});
  assert.equal(received.source.toString(),'h');assert.equal(received.mask.toString(),'h');
});

test('HTTP доступен только локальному окну, с изолированным fake CLI', {skip:process.platform==='win32'}, async t => {
  const {dir,model,engine}=await setup(t);
  await copyFile(fileURLToPath(new URL('./fixtures/fake-diffusion-cli.cjs',import.meta.url)),engine);await chmod(engine,0o700);
  const probe=net.createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const child=spawn(process.execPath,['server.mjs','--port',String(port),'--quiet','--host'],{cwd:process.cwd(),env:{...process.env,EMBERKEEPER_IMAGE_ENGINE:engine,EMBERKEEPER_IMAGE_MODEL:model,EMBERKEEPER_IMAGE_EDIT_MODEL:model},stdio:['ignore','pipe','pipe']});
  t.after(()=>child.kill());
  await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(new Error('server timeout')),15000);child.stdout.on('data',chunk=>{log+=chunk;if(log.includes('"ready":true')){clearTimeout(timer);resolve();}});child.once('exit',code=>{clearTimeout(timer);reject(new Error('server exited '+code));});});
  const host=`http://127.0.0.1:${port}`,post=(route,body,origin=host)=>fetch(host+'/api/image-ai/'+route,{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify(body)});
  assert.equal((await post('setup/status',{},'https://evil.example')).status,403);
  assert.equal((await post('setup/install',{})).status,403);
  assert.equal((await post('setup/generation/status',{},'https://evil.example')).status,403);
  assert.equal((await post('setup/generation/install',{})).status,403);
  assert.deepEqual(await (await post('setup/generation/status',{})).json(),{available:false});
  assert.deepEqual(await (await post('setup/status',{})).json(),{available:false});
  assert.equal((await post('status',{},'https://evil.example')).status,403);
  assert.equal((await post('status',{},`http://localhost:${port}`)).status,403);
  let res=await post('status',{});assert.deepEqual(await res.json(),{generation:true,editing:true,busy:false});
  res=await post('generate',{prompt:'real test',width:512,height:512,steps:1});assert.equal(res.status,200);const source=(await res.json()).image;
  res=await post('edit',{prompt:'edit',width:512,height:512,source,mask:source,strength:0.65,steps:1});assert.equal(res.status,200);assert.ok((await res.json()).image);
  assert.equal((await post('generate',{prompt:'x',executable:'/bin/evil'})).status,400);
  assert.deepEqual((await readdir(dir)).sort(),['engine','model']);
});

test('реальный HTTP отменяет загрузку модели и удаляет частичный файл', {skip:process.platform==='win32',timeout:30000}, async t => {
  const home=await mkdtemp(path.join(tmpdir(),'ek-http-setup-'));
  const probe=net.createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const fixture=fileURLToPath(new URL('./fixtures/fake-model-download.mjs',import.meta.url));
  const child=spawn(process.execPath,['--import',fixture,'server.mjs','--port',String(port),'--quiet','--host'],{cwd:process.cwd(),env:{...process.env,HOME:home,EMBERKEEPER_EXPERIMENTAL_IMAGE_SETUP:'1',EMBERKEEPER_IMAGE_ENGINE:process.execPath,EMBERKEEPER_IMAGE_EDIT_MODEL:''},stdio:['ignore','pipe','pipe']});
  t.after(async()=>{if(child.exitCode===null){child.kill();await new Promise(resolve=>child.once('exit',resolve));}await rm(home,{recursive:true,force:true});});
  await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(new Error('server timeout')),15000);child.stdout.on('data',chunk=>{log+=chunk;if(log.includes('"ready":true')){clearTimeout(timer);resolve();}});child.once('exit',code=>{clearTimeout(timer);reject(new Error('server exited '+code));});});
  const host=`http://127.0.0.1:${port}`,headers={'content-type':'application/json',origin:host};
  const status=async()=>await(await fetch(host+'/api/image-ai/setup/status',{method:'POST',headers,body:'{}'})).json();
  assert.equal((await status()).available,true);
  const generationStatus=await (await fetch(host+'/api/image-ai/setup/generation/status',{method:'POST',headers,body:'{}'})).json();
  assert.equal(generationStatus.available,true);assert.equal(generationStatus.installed,false);assert.equal(generationStatus.bytes,4265146304);
  const controller=new AbortController(),res=await fetch(host+'/api/image-ai/setup/install',{method:'POST',headers,body:'{}',signal:controller.signal});assert.equal(res.status,200);
  const reader=res.body.getReader(),decoder=new TextDecoder();let buffer='',received=0;
  while(!received) {const part=await reader.read();assert.equal(part.done,false);buffer+=decoder.decode(part.value,{stream:true});let n;while((n=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,n);buffer=buffer.slice(n+1);const event=JSON.parse(line);if(event.error)throw Error(event.error);if(event.received>0){received=event.received;break;}}}
  controller.abort();try{await reader.cancel();}catch{}
  let state;for(let i=0;i<100;i++){state=await status();if(!state.busy)break;await new Promise(resolve=>setTimeout(resolve,25));}
  assert.equal(state.busy,false);assert.equal(state.installed,false);
  assert.deepEqual(await readdir(path.join(home,'.emberkeeper','image-models')),[]);
});
