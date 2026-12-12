import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { normalizeSafetensorsModel } from '../map-model-conversion.mjs';

function model(header, payload=Buffer.from([1,2,3,4,5])) {
  const json=Buffer.from(JSON.stringify(header)), len=Buffer.alloc(8);len.writeBigUInt64LE(BigInt(json.length));
  return Buffer.concat([len,json,payload]);
}
const valid={'state_dict.alpha':{dtype:'U8',shape:[2],data_offsets:[0,2]},'state_dict.beta':{dtype:'U8',shape:[3],data_offsets:[2,5]}};
async function setup(t,header=valid) {
  const dir=await mkdtemp(path.join(tmpdir(),'ek-normalize-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const source=path.join(dir,'input.safetensors'),destination=path.join(dir,'output.safetensors');
  await writeFile(source,model(header));return {dir,source,destination};
}
test('убирает префикс только из имён и сохраняет байты весов и исходный файл',async t=>{
  const {source,destination}=await setup(t);const before=await readFile(source);
  const result=await normalizeSafetensorsModel({source,destination});assert.equal(result.tensors,2);
  assert.deepEqual(await readFile(source),before);
  const out=await readFile(destination),n=Number(out.readBigUInt64LE()),header=JSON.parse(out.subarray(8,8+n));
  assert.deepEqual(Object.keys(header),['alpha','beta']);assert.deepEqual(out.subarray(8+n),Buffer.from([1,2,3,4,5]));
});
test('не перезаписывает существующую модель и не оставляет временный файл',async t=>{
  const {dir,source,destination}=await setup(t);await writeFile(destination,'existing');
  await assert.rejects(normalizeSafetensorsModel({source,destination}),/существует/);
  assert.equal(await readFile(destination,'utf8'),'existing');assert.deepEqual((await readdir(dir)).sort(),['input.safetensors','output.safetensors']);
});
test('отклоняет неизвестные имена, неверные смещения и усечённый заголовок',async t=>{
  for (const header of [ {'other':valid['state_dict.alpha']}, {'state_dict.alpha':{data_offsets:[0,6]}}, {'state_dict.alpha':{data_offsets:[1,5]}} ]) {
    const {dir,source,destination}=await setup(t,header);await assert.rejects(normalizeSafetensorsModel({source,destination}));assert.deepEqual(await readdir(dir),['input.safetensors']);
  }
  const {source,destination}=await setup(t);await writeFile(source,Buffer.from([255,255,255,255,255,255,255,127,0,0]));
  await assert.rejects(normalizeSafetensorsModel({source,destination}),/заголовка/);
});
test('отмена не создаёт файл назначения',async t=>{
  const {dir,source,destination}=await setup(t);const controller=new AbortController();controller.abort();
  await assert.rejects(normalizeSafetensorsModel({source,destination,signal:controller.signal}),/отменена/);
  assert.deepEqual(await readdir(dir),['input.safetensors']);
});
