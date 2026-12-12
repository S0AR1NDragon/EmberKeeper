import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createImageModelSetup, createImageGenerationSetup } from '../image-model-setup.mjs';
import { normalizeSafetensorsModel } from '../map-model-conversion.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
async function fixture(t,fetchFactory) {
  const directory=await mkdtemp(path.join(tmpdir(),'ek-setup-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const header=Buffer.from(JSON.stringify({'state_dict.test':{dtype:'U8',shape:[4],data_offsets:[0,4]}}));const size=Buffer.alloc(8);size.writeBigUInt64LE(BigInt(header.length));
  const raw=Buffer.concat([size,header,Buffer.from([1,2,3,4])]);
  const src=path.join(directory,'src'),dst=path.join(directory,'dst');await writeFile(src,raw);await normalizeSafetensorsModel({source:src,destination:dst});const prepared=await readFile(dst);await rm(src);await rm(dst);
  const spec={id:'test',url:'https://models.example/model',allowedHosts:['models.example'],bytes:raw.length,sha256:sha(raw),convertedBytes:prepared.length,convertedSha256:sha(prepared)};
  const fetch=fetchFactory?fetchFactory(raw):async()=>new Response(raw);
  return {directory,raw,prepared,spec,service:createImageModelSetup({directory,spec,fetch})};
}
test('загрузка только по запросу, преобразование, проверка и повторное использование',async t=>{
  let calls=0;const {service,directory,prepared}=await fixture(t,raw=>async()=>{calls++;return new Response(raw)});
  assert.deepEqual(await service.status(),{installed:false,busy:false,bytes:(await service.status()).bytes});assert.equal(calls,0);
  const events=[],result=await service.install({onProgress:e=>events.push(e)});assert.equal(calls,1);assert.equal(result.downloaded,true);assert.deepEqual(await readFile(result.path),prepared);
  assert.deepEqual(events.map(e=>e.phase).filter((v,i,a)=>a.indexOf(v)===i),['download','prepare','verify']);
  assert.equal((await service.status()).installed,true);assert.equal(await service.modelPath(),result.path);
  assert.equal((await service.install()).downloaded,false);assert.equal(calls,1);assert.deepEqual((await readdir(directory)).sort(),['test-prepared.safetensors','test.safetensors']);
});
test('отмена сети и параллельная установка',async t=>{
  let notify;const started=new Promise(r=>{notify=r;});
  const {service,directory}=await fixture(t,()=>async(url,{signal})=>{notify();return await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('abort')),{once:true}));});
  const controller=new AbortController(),job=service.install({signal:controller.signal});await started;assert.equal((await service.status()).busy,true);
  await assert.rejects(service.install(),/уже выполняется/);controller.abort();await assert.rejects(job,/отменена/);
  assert.equal((await service.status()).busy,false);assert.deepEqual(await readdir(directory),[]);
});
test('несовпадение подготовленной модели удаляет её и разрешает повтор',async t=>{
  const {directory,spec,raw}=await fixture(t);const bad={...spec,convertedSha256:'0'.repeat(64)};
  const service=createImageModelSetup({directory,spec:bad,fetch:async()=>new Response(raw)});
  await assert.rejects(service.install(),/подготовленной модели/);
  assert.equal((await service.status()).installed,false);assert.deepEqual(await readdir(directory),['test.safetensors']);
  await assert.rejects(service.install(),/подготовленной модели/);
});
test('повреждённая существующая модель не считается готовой и не перезаписывается',async t=>{
  const {directory,spec,raw}=await fixture(t);const output=path.join(directory,'test-prepared.safetensors');await writeFile(output,'user data');
  const service=createImageModelSetup({directory,spec,fetch:async()=>new Response(raw)});
  assert.equal((await service.status()).installed,false);await assert.rejects(service.install(),/существует/);assert.equal(await readFile(output,'utf8'),'user data');
});


test('отдельная модель генерации загружается только после запроса и проверяется',async t=>{
  const directory=await mkdtemp(path.join(tmpdir(),'ek-gen-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const raw=Buffer.from('trusted generation weights'),spec={id:'generation-test',url:'https://models.example/generation',allowedHosts:['models.example'],bytes:raw.length,sha256:sha(raw)};let calls=0;
  const service=createImageGenerationSetup({directory,spec,fetch:async()=>{calls++;return new Response(raw)}});
  assert.equal((await service.status()).installed,false);assert.equal(calls,0);
  const result=await service.install();assert.equal(calls,1);assert.deepEqual(await readFile(result.path),raw);assert.equal(await service.modelPath(),result.path);
  assert.equal((await service.install()).downloaded,false);assert.equal(calls,1);
  const restarted=createImageGenerationSetup({directory,spec,fetch:async()=>{throw Error('unexpected download')}});
  assert.equal((await restarted.status()).installed,true);
  await writeFile(result.path,'corrupt');
  const fresh=createImageGenerationSetup({directory,spec,fetch:async()=>new Response(raw)});assert.equal((await fresh.status()).installed,false);
});
