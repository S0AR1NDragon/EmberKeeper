// Diagnostic text-to-image run with a separately supplied, trusted model.
// The model must already exist; no downloads or changes to inputs occur here.
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { createMapDiffusionRuntime } from '../map-diffusion-runtime.mjs';
const names=['engine','model','output'],args=process.argv.slice(2),options={};
for(let i=0;i<args.length;i+=2){const key=args[i]?.replace(/^--/,'');if(!names.includes(key)||!args[i+1]||options[key])throw new Error('Expected --engine --model --output');options[key]=path.resolve(args[i+1]);}
if(names.some(key=>!options[key]) || options.output===options.engine || options.output===options.model)throw new Error('Expected distinct --engine --model --output paths');
await mkdir(path.dirname(options.output),{recursive:true});
const runtime=createMapDiffusionRuntime({executable:options.engine,model:options.model,timeoutMs:30*60*1000});
const started=Date.now();
const result=await runtime.generate({prompt:'top-down orthographic fantasy tabletop battle map, medieval stone dungeon room, stone walls, wooden tables, crates, detailed painted map, no characters, no text',width:256,height:256,steps:20,seed:42});
await writeFile(options.output,result,{flag:'wx'});
console.log(`Generation produced a validated PNG in ${((Date.now()-started)/1000).toFixed(1)} seconds. Diagnostic only; not a performance benchmark.`);
