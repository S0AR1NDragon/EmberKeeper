import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { zipSync, unzipSync, strToU8 } from '../assets/vendor/fflate/fflate.js';
import { importPptx, MAX_PPTX_BYTES } from '../js/core/pptx-import.js';

globalThis.DOMParser = new JSDOM().window.DOMParser;
const source=readFileSync(new URL('./fixtures/import-presentation.pptx',import.meta.url));
const create=name=>({name,elements:[],drawings:[]});

test('PPTX imports slides in order, background, editable text and picture, including inherited placeholder positions',()=>{
 const {scenes,warnings}=importPptx(source,create);
 assert.equal(scenes.length,2);assert.equal(scenes[0].name,'Тест PowerPoint');assert.equal(scenes[0].backgroundColor,'#172D43');
 const [text,picture]=scenes[0].elements;assert.equal(text.text,'Тест PowerPoint');assert.equal(text.x,12.5);assert.equal(text.w,37.5);assert.equal(text.color,'#FF6414');assert.equal(text.fontWeight,'700');
 assert.equal(picture.kind,'image');assert.ok(picture.src.startsWith('data:image/png;base64,'));assert.equal(picture.x,56.25);
 assert.equal(scenes[1].name,'Второй слайд');assert.ok(scenes[1].elements.some(e=>e.text==='Описание'&&e.w>0));
 assert.ok(warnings.some(s=>s.includes('анимации')));
});

test('PPTX rejects invalid, unsafe and missing presentations without returning partial scenes',()=>{
 assert.throws(()=>importPptx(new Uint8Array([1,2,3]),create));
 assert.throws(()=>importPptx(zipSync({'../evil.xml':strToU8('bad')}),create),/структура/);
 assert.throws(()=>importPptx(zipSync({'ppt/presentation.xml':strToU8('<!DOCTYPE x><x/>')}),create),/XML/);
 assert.throws(()=>importPptx(zipSync({'other':strToU8('x')}),create),/отсутствует/);
});


test('PPTX permits files above the old 40 MiB limit and rejects files above 100 MiB',()=>{
 const files=unzipSync(source);files['ppt/media/unused-padding.bin']=new Uint8Array(41*1024*1024);
 const large=zipSync(files,{level:0});assert.ok(large.length>40*1024*1024);assert.equal(importPptx(large,create).scenes.length,2);
 assert.equal(MAX_PPTX_BYTES,100*1024*1024);
 const tooLarge=new Uint8Array(MAX_PPTX_BYTES+1);tooLarge[0]=0x50;tooLarge[1]=0x4b;
 assert.throws(()=>importPptx(tooLarge,create),/100 МиБ/);
});
