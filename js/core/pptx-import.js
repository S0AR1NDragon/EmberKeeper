// Offline, bounded import of the editable subset of Office Open XML presentations.
import { Unzip, UnzipInflate } from '../../assets/vendor/fflate/fflate.js';

export const MAX_PPTX_BYTES = 100 * 1024 * 1024;
const MAX_ENTRY = 100 * 1024 * 1024, MAX_TOTAL = 300 * 1024 * 1024, MAX_ENTRIES = 2000, MAX_SLIDES = 200;
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const children = (node, name, ns) => Array.from(node?.children || []).filter(n => n.localName === name && (!ns || n.namespaceURI === ns));
const child = (node, name, ns) => children(node, name, ns)[0];
const descendants = (node, name, ns) => Array.from(node?.getElementsByTagNameNS(ns || '*', name) || []);
const attr = (node, name) => node?.getAttribute(name) || '';

function readArchive(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 22 || bytes.length > MAX_PPTX_BYTES || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('Выберите файл PPTX размером до 100 МиБ.');
  const files = new Map(); let total = 0, entries = 0, failure;
  const zip = new Unzip(file => {
    if (++entries > MAX_ENTRIES) throw new Error('Слишком много файлов в презентации.');
    const name = file.name.replace(/\\/g, '/');
    if (name.startsWith('/') || name.split('/').includes('..') || files.has(name)) throw new Error('Недопустимая структура PPTX.');
    let size = 0, chunks = [];
    file.ondata = (err, data, final) => {
      if (err) { failure = err; return; }
      size += data.length; total += data.length;
      if (size > MAX_ENTRY || total > MAX_TOTAL) throw new Error('Распакованная презентация слишком велика: не более 100 МиБ на файл и 300 МиБ всего.');
      chunks.push(data);
      if (final) { const result = new Uint8Array(size); let offset=0; for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length;} files.set(name,result);chunks=[]; }
    };
    file.start();
  });
  zip.register(UnzipInflate);
  try { for(let pos=0;pos<bytes.length;pos+=8192) {zip.push(bytes.subarray(pos,Math.min(pos+8192,bytes.length)),pos+8192>=bytes.length);if(failure)throw failure;} }
  catch(e) { throw new Error('Не удалось прочитать PPTX: '+(e.message || 'повреждённый архив')); }
  return files;
}
function xml(files, path, required=false) {
  const data=files.get(path);
  if(!data){if(required)throw new Error('В презентации отсутствует '+path);return null;}
  const text=new TextDecoder('utf-8').decode(data);
  if(/<!DOCTYPE/i.test(text))throw new Error('Недопустимый XML в презентации.');
  const doc=new DOMParser().parseFromString(text,'application/xml');
  if(doc.getElementsByTagName('parsererror').length)throw new Error('Повреждён XML презентации.');
  return doc;
}
function resolve(base, target) {
  if(!target || target.includes('\\') || /^[a-z][a-z\d+.-]*:/i.test(target) || target.startsWith('//') || /[?#]/.test(target))return null;
  const parts=(target.startsWith('/') ? target.slice(1) : base.slice(0,base.lastIndexOf('/')+1)+target).split('/');
  const result=[];for(const part of parts){if(!part||part==='.')continue;if(part==='..'){if(!result.length)return null;result.pop();}else result.push(part);}return result.join('/');
}
function rels(files, path) {
  const i=path.lastIndexOf('/'), doc=xml(files,path.slice(0,i+1)+'_rels/'+path.slice(i+1)+'.rels');
  const map=new Map(); for(const r of descendants(doc,'Relationship')) {
    if(attr(r,'TargetMode').toLowerCase()==='external')continue;
    const dest=resolve(path,attr(r,'Target'));if(dest)map.set(attr(r,'Id'),{path:dest,type:attr(r,'Type')});
  }return map;
}
function imageData(files,path) {
  const ext=path?.split('.').pop().toLowerCase();const mime={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp'}[ext];
  const bytes=files.get(path);if(!mime||!bytes)return '';
  let binary='';for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return 'data:'+mime+';base64,'+btoa(binary);
}
function color(node, fallback='') {
  const solid=child(node,'solidFill',A), rgb=child(solid,'srgbClr',A), value=attr(rgb,'val');
  if(/^[\da-f]{6}$/i.test(value))return '#'+value;
  const scheme=attr(child(solid,'schemeClr',A),'val');
  return ({lt1:'#ffffff',dk1:'#000000',lt2:'#eeeeee',dk2:'#222222',accent1:'#4472c4',accent2:'#ed7d31',accent3:'#a5a5a5',accent4:'#ffc000',accent5:'#5b9bd5',accent6:'#70ad47',tx1:'#000000',bg1:'#ffffff'})[scheme] || fallback;
}
function geometry(shape, sw, sh) {
  const xfrm=descendants(child(shape,'spPr',P),'xfrm',A)[0] || descendants(child(shape,'spPr',P),'xfrm')[0];
  const off=child(xfrm,'off',A), ext=child(xfrm,'ext',A);
  if(!off||!ext)return null;
  const [x,y,w,h]=[attr(off,'x'),attr(off,'y'),attr(ext,'cx'),attr(ext,'cy')].map(Number);
  if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0)return null;
  return {x:x/sw*100,y:y/sh*100,w:w/sw*100,h:h/sh*100,rotate:(Number(attr(xfrm,'rot'))||0)/60000};
}
function placeholder(shape) { const ph=descendants(shape,'ph',P)[0];return ph ? {idx:attr(ph,'idx')||'0',type:attr(ph,'type')||'body'} : null; }
function inheritedGeometry(shape, layout, master, sw, sh) {
  const own=geometry(shape,sw,sh);if(own)return own;
  const p=placeholder(shape);if(!p)return null;
  for(const doc of [layout,master]) {
    const candidates=descendants(doc,'sp',P);
    const match=candidates.find(s=>{const q=placeholder(s);return q && q.idx===p.idx;}) || candidates.find(s=>placeholder(s)?.type===p.type);
    const g=match && geometry(match,sw,sh);if(g)return g;
  }return null;
}
function shapeImage(shape) {
  const props=child(shape,'spPr',P),preset=attr(child(props,'prstGeom',A),'prst');
  if(!['rect','roundRect','ellipse'].includes(preset))return null;
  const fill=color(props,child(props,'noFill',A)?'none':'');
  const line=child(props,'ln',A),stroke=color(line,'none');
  if((!fill || fill==='none') && stroke==='none')return null;
  const safeFill=fill || 'none';
  const primitive=preset==='ellipse'?`<ellipse cx="500" cy="500" rx="495" ry="495" fill="${safeFill}" stroke="${stroke}" stroke-width="8"/>`:`<rect x="4" y="4" width="992" height="992" rx="${preset==='roundRect'?120:0}" fill="${safeFill}" stroke="${stroke}" stroke-width="8"/>`;
  return 'data:image/svg+xml;base64,'+btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" preserveAspectRatio="none">${primitive}</svg>`);
}
function textInfo(shape, sw) {
  const body=child(shape,'txBody',P);if(!body)return null;
  const paragraphs=children(body,'p',A);
  const text=paragraphs.map(p=>Array.from(p.children).map(n=>n.localName==='br'?'\n':n.localName==='r'||n.localName==='fld'?child(n,'t',A)?.textContent || '':'').join('')).join('\n');
  if(!text.trim())return null;
  const run=descendants(body,'rPr',A)[0] || descendants(body,'defRPr',A)[0] || descendants(body,'endParaRPr',A)[0];
  const points=(Number(attr(run,'sz'))||1800)/100;
  const align=attr(child(paragraphs[0],'pPr',A),'algn');
  return {kind:'text',text,size:Math.max(.25,Math.min(30,points/(sw/12700)*100)),color:color(run,'#000000'),fontWeight:attr(run,'b')==='1'?'700':'400',fontStyle:attr(run,'i')==='1'?'italic':'normal',textAlign:({ctr:'center',r:'right',just:'justify'})[align] || 'left'};
}
function rid(node){return node?.getAttributeNS(R,'id') || node?.getAttribute('r:id') || '';}
function slideBackground(doc, relationships, files) {
  const bg=descendants(doc,'bg',P)[0]; if(!bg)return null;
  const prop=child(bg,'bgPr',P), fill=child(prop,'blipFill',A), blip=child(fill,'blip',A);
  const img=blip&&imageData(files,relationships.get(blip.getAttributeNS(R,'embed'))?.path);
  if(img)return {image:img};
  const c=color(prop);return c?{backgroundColor:c}:null;
}

export function importPptx(bytes, makeScene) {
  const files=readArchive(bytes), presentation=xml(files,'ppt/presentation.xml',true), relationships=rels(files,'ppt/presentation.xml');
  const size=descendants(presentation,'sldSz',P)[0],sw=Number(attr(size,'cx')),sh=Number(attr(size,'cy'));
  if(!sw||!sh)throw new Error('Не найден размер слайдов PPTX.');
  const slideRefs=descendants(presentation,'sldId',P);
  if(!slideRefs.length || slideRefs.length>MAX_SLIDES)throw new Error('В презентации нет слайдов или их больше 200.');
  const warnings=new Set(['Сложное оформление, темы, шрифты, анимации, переходы, таблицы, диаграммы и видео могут отличаться или не импортироваться.']);
  if(Math.abs(sw/sh-16/9)>.01)warnings.add('Формат слайдов приведён к кадру 16:9; пропорции могут измениться.');
  const scenes=slideRefs.map((slideRef,index)=>{
    const path=relationships.get(rid(slideRef))?.path;if(!path)throw new Error('Не найдена ссылка на слайд '+(index+1));
    const doc=xml(files,path,true), slideRels=rels(files,path);
    const layoutPath=[...slideRels.values()].find(r=>r.type.endsWith('/slideLayout'))?.path,layout=layoutPath?xml(files,layoutPath):null,layoutRels=layoutPath?rels(files,layoutPath):new Map();
    const masterPath=[...layoutRels.values()].find(r=>r.type.endsWith('/slideMaster'))?.path,master=masterPath?xml(files,masterPath):null,masterRels=masterPath?rels(files,masterPath):new Map();
    const scene=makeScene('Слайд '+(index+1));scene.title='';scene.backgroundColor='#ffffff';
    Object.assign(scene,slideBackground(doc,slideRels,files)||slideBackground(layout,layoutRels,files)||slideBackground(master,masterRels,files)||{});
    const tree=descendants(doc,'spTree',P)[0]; if(!tree)throw new Error('Не найдено содержимое слайда '+(index+1));
    for(const item of Array.from(tree.children)) {
      if(item.namespaceURI!==P)continue;
      if(item.localName==='pic') {
        const g=geometry(item,sw,sh),blip=descendants(item,'blip',A)[0],src=imageData(files,slideRels.get(blip?.getAttributeNS(R,'embed'))?.path);
        if(g&&src)scene.elements.push({kind:'image',...g,src});else warnings.add('Некоторые изображения не удалось импортировать.');
        if(descendants(item,'srcRect',A).length)warnings.add('Обрезка некоторых изображений может отличаться.');
      } else if(item.localName==='sp') {
        const g=inheritedGeometry(item,layout,master,sw,sh), text=textInfo(item,sw),shape=shapeImage(item);
        if(shape&&g)scene.elements.push({kind:'image',...g,src:shape,fit:'fill'});
        if(text&&g)scene.elements.push({...text,...g});else if(text)warnings.add('Некоторые текстовые блоки не имеют положения и пропущены.');
        const spPr=child(item,'spPr',P);if(child(spPr,'gradFill',A) || ((child(spPr,'solidFill',A)||child(spPr,'ln',A))&&!shape))warnings.add('Некоторые фигуры и их оформление пропущены.');
      } else if(['graphicFrame','grpSp','cxnSp'].includes(item.localName))warnings.add('Некоторые сгруппированные объекты, фигуры или таблицы пропущены.');
    }
    const title=scene.elements.find(e=>e.kind==='text'&&e.text.trim());if(title)scene.name=title.text.trim().split('\n')[0].slice(0,80)||scene.name;
    return scene;
  });
  return {scenes,warnings:[...warnings]};
}
