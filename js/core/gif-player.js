// Canvas draws the first frame of HTMLImageElement GIFs, so maps need a decoder.
// Frames are decompressed on demand and composed according to GIF disposal rules.
import gifuct from '../../assets/vendor/gifuct/gifuct.js';

export async function createGifPlayer(src) {
  const response=await fetch(src,{credentials:'omit'});
  if(!response.ok)throw new Error('GIF недоступен');
  const data=await response.arrayBuffer();
  if(data.byteLength>20*1024*1024)throw new Error('GIF слишком большой для карты');
  const gif=gifuct.parseGIF(data),width=gif.lsd.width,height=gif.lsd.height,frames=gif.frames.filter(f=>f.image);
  if(!width||!height||width*height>4000000||!frames.length||frames.length>1000)throw new Error('Слишком большой или повреждённый GIF');
  for(const f of frames){const d=f.image.descriptor;if(!d.width||!d.height||d.width*d.height>4000000||d.left+d.width>width||d.top+d.height>height)throw new Error('Неверные размеры GIF');}
  const loopExt=gif.frames.find(f=>f.application?.id==='NETSCAPE2.0'||f.application?.id==='ANIMEXTS1.0');
  const loopData=loopExt?.application?.blocks, repeats=loopData?.length>=3?(loopData[1]|loopData[2]<<8):0;
  const infinite=!!loopData && repeats===0, maxCycles=loopData ? repeats+1 : 1;
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  // Map rendering reads naturalWidth/naturalHeight from its image source.
  canvas.naturalWidth=width;canvas.naturalHeight=height;
  const ctx=canvas.getContext('2d'),patchCanvas=document.createElement('canvas'),patchCtx=patchCanvas.getContext('2d');
  let index=-1,cycles=0,next=0,prior=null,restore=null,finished=false;
  function draw(i){
    if(prior?.disposalType===2)ctx.clearRect(prior.dims.left,prior.dims.top,prior.dims.width,prior.dims.height);
    else if(prior?.disposalType===3 && restore)ctx.putImageData(restore,0,0);
    const f=gifuct.decompressFrame(frames[i],gif.gct,true),d=f.dims;
    restore=f.disposalType===3?ctx.getImageData(0,0,width,height):null;
    patchCanvas.width=d.width;patchCanvas.height=d.height;
    const pixels=patchCtx.createImageData(d.width,d.height);pixels.data.set(f.patch);patchCtx.putImageData(pixels,0,0);ctx.drawImage(patchCanvas,d.left,d.top);
    prior=f;return Math.max(20,f.delay || 100);
  }
  return { frame(now=Date.now()) {
    if(index<0){index=0;next=now+draw(0);return canvas;}
    let steps=0;
    while(!finished&&now>=next&&steps++<50){
      if(index===frames.length-1){cycles++;if(!infinite&&cycles>=maxCycles){finished=true;break;}index=0;}else index++;
      next+=draw(index);
    }
    // After a long pause avoid decoding thousands of historical frames.
    if(steps>=50 && now>=next)next=now+Math.max(20,prior?.delay||100);
    return canvas;
  }};
}
