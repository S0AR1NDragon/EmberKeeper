import { el, uid } from './util.js';
import { sceneDrawingLayer } from './drawings.js';
const NS='http://www.w3.org/2000/svg';
function node(tag,attrs){const n=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n;}
// Обводим непрозрачный контур изображения, а не прямоугольник вокруг него.
export function sceneImage(item){
  const img=el('img',{src:item.src,style:{filter:item.blur?`blur(${Number(item.blur)||0}px)`:'',objectFit:item.fit==='fill'?'fill':'contain'}});
  const width=Math.max(0,Math.min(20,Number(item.outlineWidth)||0));
  if(!width)return [img];
  const color=/^#[0-9a-f]{6}$/i.test(item.outlineColor||'')?item.outlineColor:'#ffffff';
  const id='outline-'+uid(''),svg=node('svg',{'aria-hidden':'true',width:0,height:0,style:'position:absolute;pointer-events:none'}),defs=node('defs',{}),filter=node('filter',{id,x:'-50%',y:'-50%',width:'200%',height:'200%','color-interpolation-filters':'sRGB'});
  filter.append(node('feMorphology',{in:'SourceAlpha',operator:'dilate',radius:width,result:'expanded'}),node('feFlood',{'flood-color':color,result:'color'}),node('feComposite',{in:'color',in2:'expanded',operator:'in',result:'outline'}));
  const merge=node('feMerge',{});merge.append(node('feMergeNode',{in:'outline'}),node('feMergeNode',{in:'SourceGraphic'}));filter.append(merge);defs.append(filter);svg.append(defs);
  img.style.filter=`url(#${id})${item.blur?` blur(${Number(item.blur)||0}px)`:''}`;
  return [svg,img];
}

// Same editable text appearance on the editor, tabletop, and player screen.
export function sceneTextStyle(item) {
  return { fontFamily: item.font === 'display' ? 'var(--font-display)' : 'var(--font-body)', fontSize: (item.size || 4) + 'cqw', color: item.color || '#f3e8d6', fontWeight: item.fontWeight || '600', fontStyle: item.fontStyle === 'italic' ? 'italic' : 'normal', textAlign: ['center','right','justify'].includes(item.textAlign) ? item.textAlign : 'left', whiteSpace: 'pre-wrap' };
}

export function sceneThumbnail(s) {
    const stage=el('div',{class:'scene-thumbnail','aria-hidden':'true',style:{background:s.backgroundColor || (s.theme==='dark'?'#141010':'#050403')}});
    if(s.image)stage.append(el('div',{class:'bg',style:{backgroundImage:`url("${s.image}")`}}));
    const title=s.title===undefined?s.name:s.title;
    if(title)stage.append(el('div',{class:'title'},title));
    if(s.subtitle)stage.append(el('div',{class:'subtitle'},s.subtitle));
    if(s.text)stage.append(el('div',{class:'text'},s.text));
    for(const item of s.elements||[]){
      const wrap=el('div',{class:'el',style:{left:item.x+'%',top:item.y+'%',width:item.w+'%',height:item.h+'%',opacity:item.opacity??1,transform:`rotate(${item.rotate||0}deg)`}});
      if(item.kind==='image'&&item.src)wrap.append(...sceneImage(item));
      else if(item.kind==='text')wrap.append(el('div',{style:sceneTextStyle(item)},item.text||''));
      stage.append(wrap);
    }
    if(s.drawings?.length)stage.append(sceneDrawingLayer(s.drawings));
    return stage;
  }
