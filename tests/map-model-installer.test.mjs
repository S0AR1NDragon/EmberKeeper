import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createMapModelInstaller } from '../map-model-installer.mjs';

const content = Buffer.from('test model data — not real weights');
const spec = {url:'https://models.example/model',allowedHosts:['models.example','cdn.example'],bytes:content.length,sha256:createHash('sha256').update(content).digest('hex')};
async function setup(t, fetch) {
  const directory = await mkdtemp(path.join(tmpdir(),'ek-model-test-'));
  t.after(() => rm(directory,{recursive:true,force:true}));
  return {directory, installer:createMapModelInstaller({directory,trustedSpecs:{'test-v1':spec},fetch})};
}

test('модель не загружается при создании загрузчика без явной установки', async t => {
  let requests=0;
  const {directory,installer}=await setup(t,async()=>{requests++;return new Response(content);});
  assert.equal(installer.busy,false);
  assert.equal(requests,0);
  assert.deepEqual(await readdir(directory),[]);
  await installer.install('test-v1');
  assert.equal(requests,1);
});

test('загрузка с проверкой размера и хеша, повторное использование без сети', async t => {
  let requests=0; const progress=[];
  const {directory,installer} = await setup(t,async()=>{requests++;return new Response(content,{headers:{'content-length':String(content.length)}});});
  const result=await installer.install('test-v1',{onProgress:p=>progress.push(p)});
  assert.equal(result.downloaded,true); assert.deepEqual(await readFile(result.path),content);
  assert.equal(progress.at(-1).received,content.length);
  assert.equal((await installer.install('test-v1')).downloaded,false); assert.equal(requests,1);
  assert.deepEqual(await readdir(directory),['test-v1.safetensors']);
});

test('ошибка проверки не заменяет существующую модель и не оставляет временный файл', async t => {
  const {directory,installer} = await setup(t,async()=>new Response(Buffer.alloc(content.length,42)));
  const file=path.join(directory,'test-v1.safetensors'); await writeFile(file,'old');
  await assert.rejects(installer.install('test-v1'),/целостности/);
  assert.equal(await readFile(file,'utf8'),'old'); assert.deepEqual(await readdir(directory),['test-v1.safetensors']);
  assert.equal(installer.busy,false);
});

test('проверяет размер заголовка и потока', async t => {
  for(const data of [new Response(content,{headers:{'content-length':'2'}}),new Response(Buffer.alloc(content.length+1))]) {
    const {directory,installer} = await setup(t,async()=>data);
    await assert.rejects(installer.install('test-v1'),/Размер модели/);
    assert.deepEqual(await readdir(directory),[]);
  }
});

test('разрешает только проверенные HTTPS перенаправления', async t => {
  const calls=[];
  const {installer} = await setup(t,async url=>{calls.push(url);return calls.length===1?new Response(null,{status:302,headers:{location:'https://cdn.example/weights'}}):new Response(content);});
  await installer.install('test-v1'); assert.deepEqual(calls,['https://models.example/model','https://cdn.example/weights']);
  const blocked=await setup(t,async()=>new Response(null,{status:302,headers:{location:'http://127.0.0.1/secrets'}}));
  await assert.rejects(blocked.installer.install('test-v1'),/Недопустимый источник/);
  assert.deepEqual(await readdir(blocked.directory),[]);
});

test('отмена и параллельный запрос не оставляют временных файлов', async t => {
  let started; const startedPromise=new Promise(resolve=>{started=resolve;});
  const {directory,installer}=await setup(t,async(url,{signal})=>{started();return await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true}));});
  const controller=new AbortController(); const job=installer.install('test-v1',{signal:controller.signal});
  await startedPromise; await assert.rejects(installer.install('test-v1'),/уже выполняется/);
  controller.abort(); await assert.rejects(job,/отменена/);
  assert.equal(installer.busy,false); assert.deepEqual(await readdir(directory),[]);
});

test('отмена во время загрузки удаляет частичный файл', async t => {
  let received; const progressed=new Promise(resolve=>{received=resolve;});
  const stream=new ReadableStream({start(controller){controller.enqueue(content.subarray(0,4));}});
  const {directory,installer}=await setup(t,async()=>new Response(stream));
  const controller=new AbortController();
  const job=installer.install('test-v1',{signal:controller.signal,onProgress:received});
  await progressed; controller.abort(); await assert.rejects(job,/отменена/);
  assert.deepEqual(await readdir(directory),[]); assert.equal(installer.busy,false);
});

test('отклоняет произвольные идентификаторы и неверные конфигурации', async t => {
  const {directory,installer}=await setup(t,async()=>{throw new Error('network should not be used');});
  await assert.rejects(installer.install('../model'),/Неизвестная модель/);
  assert.throws(()=>createMapModelInstaller({directory,trustedSpecs:{x:{...spec,url:'https://other.example/file'}}}),/Недопустимый источник/);
  assert.throws(()=>createMapModelInstaller({directory,trustedSpecs:{x:{...spec,sha256:'no'}}}),/Некорректное описание/);
});
