import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compositeImageEdit, createImageEditPreview, imageEditRegion, imageMoveOffset } from '../js/core/image-edit.js';

const image = (data, width=2, height=1) => ({width,height,data:new Uint8ClampedArray(data)});

test('пиксели вне маски и оригинал не меняются', () => {
  const src=image([1,2,3,255,20,30,40,255]);
  const edit=image([200,180,160,255,70,80,90,255]);
  const result=compositeImageEdit(src,edit,new Uint8Array([0,255]));
  assert.deepEqual([...result.data],[1,2,3,255,70,80,90,255]);
  assert.deepEqual([...src.data],[1,2,3,255,20,30,40,255]);
});

test('полупрозрачные края смешиваются с учётом альфа-канала', () => {
  const src=image([255,0,0,0,0,0,0,255]);
  const edit=image([0,0,255,255,255,255,255,255]);
  const result=compositeImageEdit(src,edit,new Uint8Array([128,128]));
  assert.deepEqual([...result.data],[0,0,255,128,128,128,128,255]);
});

test('маска и изображения должны совпадать по размеру', () => {
  const src=image([1,2,3,255,1,2,3,255]);
  assert.throws(()=>compositeImageEdit(src,src,new Uint8Array([0])),/размер/i);
  assert.throws(()=>compositeImageEdit(src,{...src,width:1},new Uint8Array(2)),/размер/i);
  assert.throws(()=>compositeImageEdit(src,src,[0,255]),/размер/i);
});

test('область маски обрезается с контекстом без выхода за край изображения', () => {
  const mask=new Uint8ClampedArray(512*512*4);
  const crop=()=>imageEditRegion({mask,width:512,height:512,originalWidth:2048,originalHeight:2048});
  assert.equal(crop(),null);
  mask[(256*512+256)*4+3]=255;
  let r=crop();assert.deepEqual(r,{x:898,y:898,width:256,height:256,modelWidth:512,modelHeight:512});
  mask[(256*512+256)*4+3]=0;mask[3]=255;
  r=crop();assert.equal(r.x,0);assert.equal(r.y,0);assert.equal(r.width,256);assert.equal(r.height,256);
  mask[(511*512+511)*4+3]=255;r=crop();assert.equal(r.x,0);assert.equal(r.y,0);assert.equal(r.width,2048);assert.equal(r.height,2048);
  assert.throws(()=>imageEditRegion({mask,width:1,height:1,originalWidth:1,originalHeight:1}),/маска/i);
});

test('для узкого изображения сохраняется возможность редактировать край', () => {
  const mask=new Uint8ClampedArray(512*256*4);mask[(255*512+511)*4+3]=255;
  const r=imageEditRegion({mask,width:512,height:256,originalWidth:2000,originalHeight:120});
  assert.equal(r.x+r.width,2000);assert.equal(r.y+r.height,120);
  assert.equal(r.modelWidth,512);assert.equal(r.modelHeight,256);
});

test('предпросмотр не меняет источник до применения и предотвращает устаревшие правки', () => {
  let src='original', exists=true, saved=[];
  const create=()=>createImageEditPreview({read:()=>src,exists:()=>exists,write:(value,old)=>{src=value;saved.push(old);}});
  const result='data:image/png;base64,YWJj';
  let preview=create(); preview.setCandidate(result); assert.equal(src,'original'); preview.cancel();
  assert.throws(()=>preview.apply(),/Нет результата/); assert.equal(src,'original');
  preview=create();preview.setCandidate(result);src='new source';assert.throws(()=>preview.apply(),/изменилось/);
  preview=create();preview.setCandidate(result);exists=false;assert.throws(()=>preview.apply(),/удалено/);
  exists=true;preview=create();preview.setCandidate(result);preview.apply();assert.equal(src,result);assert.deepEqual(saved,['new source']);
  assert.throws(()=>preview.apply(),/Нет результата/);
});

test('предупреждение перед загрузкой требует явного согласия и показывает размер', async () => {
  const { JSDOM }=await import('jsdom');
  const dom=new JSDOM('<div id="layer-modals"></div>',{url:'http://localhost/'});
  const oldDocument=globalThis.document, oldRaf=globalThis.requestAnimationFrame;
  globalThis.document=dom.window.document; globalThis.requestAnimationFrame=()=>0;
  try {
    const {confirmImageAiDownload}=await import('../js/features/image-ai-editor.js');
    let downloads=0;
    async function flow(){if(await confirmImageAiDownload({sizeText:'2,13 ГБ'})) downloads++;}
    let job=flow();
    assert.match(document.body.textContent,/производительный компьютер/i);
    assert.match(document.body.textContent,/16 ГБ/);
    assert.match(document.body.textContent,/2,13 ГБ/);
    assert.equal(downloads,0);
    [...document.querySelectorAll('button')].find(b=>b.textContent==='Отмена').click();
    await job; assert.equal(downloads,0);
    job=flow(); document.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    await job; assert.equal(downloads,0);
    job=flow(); [...document.querySelectorAll('button')].find(b=>b.textContent==='Скачать модель').click();
    await job; assert.equal(downloads,1);
    job=confirmImageAiDownload({sizeText:'4,27 ГБ',kind:'generation'});
    assert.match(document.body.textContent,/создания карт с нуля/);assert.match(document.body.textContent,/4,27 ГБ/);
    [...document.querySelectorAll('button')].find(b=>b.textContent==='Отмена').click();assert.equal(await job,false);
    assert.throws(()=>confirmImageAiDownload({sizeText:'1',kind:'other'}),/тип модели/);
    assert.throws(()=>confirmImageAiDownload({sizeText:''}),/размер/);
  } finally {globalThis.document=oldDocument;globalThis.requestAnimationFrame=oldRaf;dom.window.close();}
});

test('загрузка модели обрабатывает прогресс и требует явного завершения', async () => {
  const {downloadImageAiModel}=await import('../js/features/image-ai-editor.js');
  const original=globalThis.fetch;let calls=0;
  try {
    globalThis.fetch=async(url,opts)=>{calls++;assert.equal(url,'/api/image-ai/setup/install');assert.equal(opts.body,'{}');return new Response('{"phase":"download","received":5,"total":10}\n{"phase":"prepare"}\n{"phase":"done"}\n');};
    const events=[];await downloadImageAiModel({onProgress:e=>events.push(e.phase)});assert.equal(calls,1);assert.deepEqual(events,['download','prepare']);
    globalThis.fetch=async(url)=>{assert.equal(url,'/api/image-ai/setup/generation/install');return new Response('{\"phase\":\"done\"}\n');};
    await downloadImageAiModel({kind:'generation'});
    globalThis.fetch=async()=>new Response('{"phase":"download","received":5,"total":10}\n');
    await assert.rejects(downloadImageAiModel(),/не завершена/);
    globalThis.fetch=async()=>new Response('{"error":"Ошибка загрузки"}\n');
    await assert.rejects(downloadImageAiModel(),/Ошибка загрузки/);
    globalThis.fetch=async()=>new Response('x'.repeat(65537));
    await assert.rejects(downloadImageAiModel(),/Некорректный ответ/);
  } finally {globalThis.fetch=original;}
});


test('перемещение переводится из координат предпросмотра в координаты оригинала', () => {
  const dimensions={displayWidth:512,displayHeight:256,originalWidth:2048,originalHeight:512};
  assert.deepEqual(imageMoveOffset({...dimensions,dx:10,dy:-5}),{x:40,y:-10});
  assert.deepEqual(imageMoveOffset({...dimensions,dx:0,dy:0}),{x:0,y:0});
  assert.throws(()=>imageMoveOffset({...dimensions,dx:NaN,dy:0}),/перемещение/i);
  assert.throws(()=>imageMoveOffset({...dimensions,displayWidth:0,dx:1,dy:0}),/перемещение/i);
});
