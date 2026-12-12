import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createMapDiffusionRuntime } from '../map-diffusion-runtime.mjs';

const fixture = fileURLToPath(new URL('./fixtures/fake-diffusion-cli.cjs', import.meta.url));
async function setup(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'ek-diffusion-test-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const model = path.join(root, 'test model.bin');
  await writeFile(model, 'model');
  let called;
  const runtime = createMapDiffusionRuntime({executable:process.execPath, model, tempRoot:root, timeoutMs:3000,
    spawn:(exe,args,options) => {called={exe,args,options};return spawn(exe,[fixture,...args],options);}});
  return {root, model, runtime, getCalled:() => called};
}

test('передаёт описание как один аргумент без оболочки и удаляет временные файлы', async t => {
  const {root,runtime,getCalled} = await setup(t);
  const prompt = 'Карта; $(это не команда) "таверна"';
  const result = await runtime.generate({prompt,width:512,height:384,steps:4,seed:7});
  assert.equal(result.readUInt32BE(16),512); assert.equal(result.readUInt32BE(20),384);
  const call = getCalled(); assert.equal(call.args[call.args.indexOf('--prompt')+1],prompt);
  assert.equal(call.options.shell,false); assert.equal(runtime.busy,false);
  assert.deepEqual(await readdir(root),['test model.bin']);
});

test('отклоняет опасные и неверные параметры до запуска', async t => {
  const {runtime,getCalled} = await setup(t);
  for(const options of [{prompt:''},{prompt:'ok',width:513},{prompt:'ok',height:4096},{prompt:'ok',steps:51},{prompt:'\0'}]) await assert.rejects(runtime.generate(options));
  assert.equal(getCalled(),undefined);
  assert.throws(() => createMapDiffusionRuntime({executable:'./sd',model:'/model'}));
});

test('редактирование передаёт изображение и маску движку и удаляет временные файлы', async t => {
  const {root,runtime,getCalled} = await setup(t);
  const source=await runtime.generate({prompt:'source'});
  const edited=await runtime.edit({prompt:'edit',source,mask:source,strength:0.65});
  const args=getCalled().args;
  assert.equal(args[args.indexOf('--strength')+1],'0.65');
  assert.equal(edited.readUInt32BE(16),512);
  assert.deepEqual(await readdir(root),['test model.bin']);
});

test('редактирование отклоняет повреждённые изображения, неправильные размеры и силу', async t => {
  const {runtime} = await setup(t);
  const source=await runtime.generate({prompt:'source'});
  const damaged=Buffer.from(source);damaged[damaged.length-1]^=1;
  await assert.rejects(runtime.edit({prompt:'edit',source,mask:damaged}),/маска/);
  await assert.rejects(runtime.edit({prompt:'edit',source,mask:source,width:384}),/маска/);
  await assert.rejects(runtime.edit({prompt:'edit',source,mask:source,strength:2}),/Сила изменения/);
});

test('ошибка движка и неверное изображение не оставляют временных файлов', async t => {
  const {root,runtime} = await setup(t);
  await assert.rejects(runtime.generate({prompt:'fail'}), /ошибкой/);
  await assert.rejects(runtime.generate({prompt:'bad image'}), /некорректное изображение/);
  assert.deepEqual(await readdir(root),['test model.bin']); assert.equal(runtime.busy,false);
});

test('отмена останавливает запущенный процесс, вторая генерация одновременно запрещена', async t => {
  const {root,model} = await setup(t);
  let started; const spawned = new Promise(resolve => { started = resolve; });
  const runtime = createMapDiffusionRuntime({executable:process.execPath,model,tempRoot:root,timeoutMs:3000,
    spawn:(exe,args,opts) => { const child=spawn(exe,[fixture,...args],opts); child.once('spawn',started); return child; }});
  const controller = new AbortController();
  const promise = runtime.generate({prompt:'hang'}, {signal:controller.signal});
  await spawned;
  await assert.rejects(runtime.generate({prompt:'другая'}), /уже выполняется/);
  controller.abort();
  await assert.rejects(promise, /отменена/);
  assert.equal(runtime.busy,false); assert.deepEqual(await readdir(root),['test model.bin']);
});

test('при таймауте освобождает очередь и файлы', async t => {
  const {root,model} = await setup(t);
  const runtime = createMapDiffusionRuntime({executable:process.execPath,model,tempRoot:root,timeoutMs:150,
    spawn:(exe,args,opts)=>spawn(exe,[fixture,...args],opts)});
  await assert.rejects(runtime.generate({prompt:'hang'}),/время ожидания/);
  assert.equal(runtime.busy,false); assert.deepEqual(await readdir(root),['test model.bin']);
});
