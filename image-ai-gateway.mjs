// Experimental, local-only image AI bridge. Paths are trusted process
// configuration, never accepted from an HTTP client. No model is bundled yet.
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { createMapDiffusionRuntime } from './map-diffusion-runtime.mjs';

const MAX_IMAGE_BYTES = 1500000;
function readImage(value) {
  if (typeof value !== 'string' || value.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error('Некорректное изображение.');
  const result=Buffer.from(value,'base64');
  if (!result.length || result.length > MAX_IMAGE_BYTES || result.toString('base64') !== value) throw new Error('Некорректное изображение.');
  return result;
}
async function fileReady(file) {
  if (!file || !path.isAbsolute(file)) return false;
  try {const info=await stat(file);return info.isFile() && info.size>0;} catch {return false;}
}
export function createImageAiGateway({ executable, generationModel, editingModel, makeRuntime = options => createMapDiffusionRuntime(options) } = {}) {
  // These values come only from the process environment/package, not requests.
  const engine = typeof executable === 'string' && path.isAbsolute(executable) ? executable : null;
  let gen = typeof generationModel === 'string' && path.isAbsolute(generationModel) ? generationModel : null;
  let edit = typeof editingModel === 'string' && path.isAbsolute(editingModel) ? editingModel : null;
  let generation = engine && gen ? makeRuntime({executable:engine,model:gen}) : null;
  let editing = engine && edit ? makeRuntime({executable:engine,model:edit}) : null;
  let busy = false;
  async function status() {
    const engineReady=await fileReady(engine);
    const [g,e]=await Promise.all([fileReady(gen),fileReady(edit)]);
    return {generation:!!generation && engineReady && g,editing:!!editing && engineReady && e,busy};
  }
  async function request(action, body, signal) {
    if (!['generate','edit'].includes(action)) throw new Error('Неизвестная операция.');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Некорректный запрос.');
    const allowed = action==='edit' ? ['prompt','width','height','steps','seed','source','mask','strength'] : ['prompt','width','height','steps','seed'];
    if (Object.keys(body).some(key=>!allowed.includes(key))) throw new Error('Некорректный запрос.');
    if (busy) throw new Error('Генерация уже выполняется.');
    const available=await status();
    if (!available[action==='generate'?'generation':'editing']) throw new Error('Локальная модель пока недоступна.');
    // Recheck after awaiting file metadata to avoid overlapping jobs.
    if (busy) throw new Error('Генерация уже выполняется.');
    busy=true;
    try {
      const opts={prompt:body.prompt,width:body.width,height:body.height,steps:body.steps,seed:body.seed};
      if (action==='edit') {opts.source=readImage(body.source);opts.mask=readImage(body.mask);opts.strength=body.strength;}
      const image=await (action==='generate'?generation.generate(opts,{signal}):editing.edit(opts,{signal}));
      return {image:image.toString('base64')};
    } finally {busy=false;}
  }
  function setGenerationModel(model) {
    if (busy) return false;
    if (!engine || typeof model!=='string' || !path.isAbsolute(model)) throw new Error('Некорректный путь модели.');
    gen=model; generation=makeRuntime({executable:engine,model:gen}); return true;
  }
  function setEditingModel(model) {
    if (busy) return false;
    if (!engine || typeof model!=='string' || !path.isAbsolute(model)) throw new Error('Некорректный путь модели.');
    edit=model; editing=makeRuntime({executable:engine,model:edit}); return true;
  }
  return {status,request,setEditingModel,setGenerationModel};
}
