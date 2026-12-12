// Explicit, opt-in model setup. Specifications are compiled into the trusted
// server; neither paths nor download URLs are accepted from browser requests.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { createMapModelInstaller } from './map-model-installer.mjs';
import { normalizeSafetensorsModel } from './map-model-conversion.mjs';

export const INPAINT_MODEL = Object.freeze({
  id:'sd15-inpaint-fp16',
  bytes:2132692100,
  sha256:'1a33284f5a9be288d1d97c4b1d66d186b1eda8d3703506318e3358bf05914cee',
  url:'https://huggingface.co/genai-archive/stable-diffusion-v1-5-inpainting/resolve/50450c34c8946e0d4e6d973478d7b4c48387c23a/sd-v1-5-inpainting.fp16.safetensors',
  allowedHosts:Object.freeze(['huggingface.co','cas-bridge.xethub.hf.co','cdn-lfs.huggingface.co','cdn-lfs-us-1.hf.co']),
  convertedBytes:2132679508,
  convertedSha256:'100c27d94d93e962b58e073686322ccc36936867ef91b77f212b1860acb7ca19',
});

async function verify(file, bytes, expected, signal) {
  try {
    const info=await stat(file);
    if(!info.isFile() || info.size!==bytes) return false;
    const hash=createHash('sha256');
    for await(const chunk of createReadStream(file,{signal})) hash.update(chunk);
    return hash.digest('hex')===expected;
  } catch(error) {if(signal?.aborted)throw new Error('Установка модели отменена.');if(error.code==='ENOENT')return false;throw error;}
}

export function createImageModelSetup({directory, spec=INPAINT_MODEL, fetch:fetchImpl=globalThis.fetch, convert=normalizeSafetensorsModel}={}) {
  if(!path.isAbsolute(directory||'') || !spec || !/^[a-z0-9-]+$/.test(spec.id||'') || !Number.isSafeInteger(spec.convertedBytes) || spec.convertedBytes<1 || !/^[a-f0-9]{64}$/.test(spec.convertedSha256||'')) throw new Error('Некорректные настройки модели.');
  const installer=createMapModelInstaller({directory,trustedSpecs:{[spec.id]:spec},fetch:fetchImpl});
  const output=path.join(directory,`${spec.id}-prepared.safetensors`);
  let busy=false, readyPromise=null;
  // A one-time check on process startup; never use a corrupt or partial model.
  async function ready() {
    readyPromise ||= verify(output,spec.convertedBytes,spec.convertedSha256).catch(error=>{readyPromise=null;throw error;});
    return readyPromise;
  }
  return {
    async status() {return {installed:await ready(),busy,bytes:spec.bytes};},
    async modelPath() {return await ready()?output:null;},
    async install({signal,onProgress}={}) {
      if(busy)throw new Error('Установка модели уже выполняется.');
      if(signal?.aborted)throw new Error('Установка модели отменена.');
      busy=true;
      const report=value=>{try{onProgress?.(value);}catch{}};
      try {
        if(await ready())return {path:output,downloaded:false};
        report({phase:'download',received:0,total:spec.bytes});
        const result=await installer.install(spec.id,{signal,onProgress:p=>report({phase:'download',...p})});
        if(signal?.aborted)throw new Error('Установка модели отменена.');
        report({phase:'prepare'});
        // The conversion refuses to overwrite existing data, including corrupt
        // files. An unexpected existing output requires explicit intervention.
        await convert({source:result.path,destination:output,signal});
        try {
          report({phase:'verify'});
          if(!await verify(output,spec.convertedBytes,spec.convertedSha256,signal)) throw new Error('Проверка подготовленной модели не пройдена.');
        } catch(error) { await rm(output,{force:true}); throw error; }
        readyPromise=Promise.resolve(true);
        return {path:output,downloaded:result.downloaded};
      } finally {busy=false;}
    },
  };
}

// Generation needs the ordinary 4-channel checkpoint, not the inpainting
// checkpoint. This pinned file was tested at its native 512px resolution.
export const GENERATION_MODEL = Object.freeze({
  id:'sd15-generation',
  bytes:4265146304,
  sha256:'6ce0161689b3853acaa03779ec93eafe75a02f4ced659bee03f50797806fa2fa',
  url:'https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5/resolve/f03de327dd89b501a01da37fc5240cf4fdba85a1/v1-5-pruned-emaonly.safetensors',
  allowedHosts:Object.freeze(['huggingface.co','cas-bridge.xethub.hf.co','cdn-lfs.huggingface.co','cdn-lfs-us-1.hf.co']),
});

// Separate opt-in service: never invoked by status or by launching the app.
// Inputs are trusted server configuration, never chosen by an HTTP caller.
export function createImageGenerationSetup({directory, spec=GENERATION_MODEL, fetch:fetchImpl=globalThis.fetch}={}) {
  if(!path.isAbsolute(directory||'') || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(spec?.id||'')) throw new Error('Некорректные настройки модели генерации.');
  const installer=createMapModelInstaller({directory,trustedSpecs:{[spec.id]:spec},fetch:fetchImpl});
  const output=path.join(directory,`${spec.id}.safetensors`);
  let busy=false, readyPromise=null;
  async function ready(){
    readyPromise ||= verify(output,spec.bytes,spec.sha256).catch(error=>{readyPromise=null;throw error;});
    return readyPromise;
  }
  return {
    async status(){return {installed:await ready(),busy,bytes:spec.bytes};},
    async modelPath(){return await ready()?output:null;},
    async install({signal,onProgress}={}){
      if(busy)throw new Error('Установка модели уже выполняется.');
      if(signal?.aborted)throw new Error('Установка модели отменена.');
      busy=true;
      try {
        if(await ready())return {path:output,downloaded:false};
        const result=await installer.install(spec.id,{signal,onProgress:p=>{try{onProgress?.({phase:'download',...p});}catch{}}});
        readyPromise=Promise.resolve(true);
        return result;
      } finally {busy=false;}
    },
  };
}
