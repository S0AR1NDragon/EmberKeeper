import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const source=fs.readFileSync(new URL('../js/features/scene-cutout-worker.js',import.meta.url),'utf8');
function worker({flat=false}={}) {
  const messages=[],requests=[];
  const session={inputNames:['input'],outputNames:['output'],async run(feeds){
    assert.deepEqual(Array.from(feeds.input.dims),[1,3,1024,1024]);assert.equal(feeds.input.data[0],0.5);assert.equal(feeds.input.data[1024*1024],-0.5);
    const data=new Float32Array(1024*1024);data[0]=flat?0:1;return {output:{data}};
  }};
  const self={location:{href:'https://example.test/app/js/features/scene-cutout-worker.js'},postMessage:m=>messages.push(m),importScripts:url=>{requests.push(url);self.ort={env:{wasm:{}},InferenceSession:{create:async url=>{requests.push(url);return session;}},Tensor:class {constructor(type,data,dims){Object.assign(this,{type,data,dims});}}};}};
  vm.runInNewContext(source,{self,URL,Float32Array,Uint8Array,Math,Number,Infinity,Error});
  return {self,messages,requests};
}

test('offline cutout worker loads local model and returns a transferable 1024px mask',async()=>{
  const {self,messages,requests}=worker(),pixels=new Uint8Array(1024*1024*4);pixels[0]=255;
  await self.onmessage({data:{pixels:pixels.buffer}});
  assert.deepEqual(requests,['https://example.test/app/assets/vendor/scene-cutout/ort.min.js','https://example.test/app/assets/vendor/scene-cutout/isnet-q8.onnx']);
  const mask=new Uint8Array(messages.at(-1).mask);assert.equal(mask.length,1024*1024);assert.equal(mask[0],255);assert.equal(mask[1],0);
});

test('offline cutout worker reports failure without returning a destructive mask',async()=>{
  const {self,messages}=worker({flat:true}),pixels=new Uint8Array(1024*1024*4);pixels[0]=255;await self.onmessage({data:{pixels:pixels.buffer}});
  assert.match(messages.at(-1).error,/выделить/);assert.equal(messages.at(-1).mask,undefined);
});

test('offline model and runtime are bundled and pre-cached',()=>{
  const root=new URL('../',import.meta.url),model=fs.readFileSync(new URL('assets/vendor/scene-cutout/isnet-q8.onnx',root));
  assert.equal(createHash('sha256').update(model).digest('hex'),'94ecde86a537b719efc825f9904978cd982a3c4ca076143d8d08a467a37047e1');
  const sw=fs.readFileSync(new URL('sw.js',root),'utf8');
  for(const path of ['js/features/scene-cutout-worker.js','assets/vendor/scene-cutout/isnet-q8.onnx','assets/vendor/scene-cutout/ort.min.js','assets/vendor/scene-cutout/ort-wasm-simd-threaded.mjs','assets/vendor/scene-cutout/ort-wasm-simd-threaded.wasm']){assert.ok(fs.existsSync(new URL(path,root)));assert.ok(sw.includes('./'+path));}
});
