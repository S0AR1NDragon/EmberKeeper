// Manual compatibility probe for a pinned local engine and model. This does
// not install a model, fetch anything or modify the supplied inputs. Output is
// a single diagnostic PNG; two sampling steps are not a quality benchmark.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createMapDiffusionRuntime } from '../map-diffusion-runtime.mjs';
import { normalizeSafetensorsModel } from '../map-model-conversion.mjs';

const names=['engine','model','source','mask','output'];
const args=process.argv.slice(2), options={};
for(let i=0;i<args.length;i+=2) {
  const name=args[i]?.replace(/^--/,'');
  if(!names.includes(name) || !args[i+1] || options[name]) throw new Error('Expected --engine --model --source --mask --output.');
  options[name]=path.resolve(args[i+1]);
}
if(names.some(name=>!options[name])) throw new Error('Expected --engine --model --source --mask --output.');
if([options.engine,options.model,options.source,options.mask].includes(options.output)) throw new Error('Output must be separate from all inputs.');
await mkdir(path.dirname(options.output),{recursive:true});
const work=await mkdtemp(path.join(path.dirname(options.output),'image-ai-probe-'));
const started=Date.now();
try {
  const model=path.join(work,'prepared.safetensors');
  console.log('Preparing a copy of the model...');
  await normalizeSafetensorsModel({source:options.model,destination:model});
  const engine=createMapDiffusionRuntime({executable:options.engine,model,timeoutMs:20*60*1000,tempRoot:work});
  const result=await engine.edit({prompt:'overhead fantasy battle map, a wooden table',width:256,height:256,steps:2,seed:42,
    source:await readFile(options.source),mask:await readFile(options.mask)});
  await writeFile(options.output,result,{flag:'wx'});
  console.log(`Inference produced a validated 256x256 PNG in ${((Date.now()-started)/1000).toFixed(1)} seconds including preparation.`);
} finally {
  await rm(work,{recursive:true,force:true});
}
