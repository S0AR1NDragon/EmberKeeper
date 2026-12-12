// Compositing for image-edit previews. Callers resize the generated image and
// its grayscale mask to the source dimensions before invoking this function.
// Neither input is modified, so cancelling a preview leaves the source intact.
export function compositeImageEdit(source, generated, mask) {
  const { width, height, data } = source || {};
  const pixels = width * height;
  const bytes = value => value instanceof Uint8Array || value instanceof Uint8ClampedArray;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || pixels > 16000000 || !bytes(data) || data.length !== pixels * 4 || generated?.width !== width || generated?.height !== height || !bytes(generated?.data) || generated.data.length !== pixels * 4 || !bytes(mask) || mask.length !== pixels) {
    throw new Error('Размеры изображения и маски не совпадают.');
  }
  const output = new Uint8ClampedArray(data);
  const edited = generated.data;
  for (let p=0; p<pixels; p++) {
    const m=mask[p];
    if (!m) continue; // Preserve every outside pixel byte-for-byte.
    const i=p*4, weight=m/255, a0=data[i+3]/255, a1=edited[i+3]/255;
    const alpha=a0*(1-weight)+a1*weight;
    // Blend in premultiplied alpha to avoid coloured fringes at transparency.
    for(let c=0;c<3;c++) output[i+c]=alpha ? (data[i+c]*a0*(1-weight)+edited[i+c]*a1*weight)/alpha : 0;
    output[i+3]=alpha*255;
  }
  return {width,height,data:output};
}

// Choose a crop around the painted mask, in original image coordinates. Keep
// surrounding context while spending the model's pixels on the selected area.
export function imageEditRegion({ mask, width, height, originalWidth, originalHeight }) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > 16000000 || !Number.isInteger(originalWidth) || !Number.isInteger(originalHeight) || originalWidth < 1 || originalHeight < 1 || originalWidth * originalHeight > 16000000 || !(mask instanceof Uint8ClampedArray || mask instanceof Uint8Array) || mask.length !== width * height * 4) throw new Error('Некорректная маска.');
  let minX=width,minY=height,maxX=-1,maxY=-1;
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) if(mask[(y*width+x)*4+3]) {minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}
  if(maxX<0) return null;
  const x0=minX*originalWidth/width,y0=minY*originalHeight/height;
  const x1=(maxX+1)*originalWidth/width,y1=(maxY+1)*originalHeight/height;
  const side=Math.max(256,Math.ceil(Math.max(x1-x0,y1-y0)*2));
  const cropWidth=Math.min(originalWidth,side),cropHeight=Math.min(originalHeight,side);
  const x=Math.max(0,Math.min(originalWidth-cropWidth,Math.floor((x0+x1-cropWidth)/2)));
  const y=Math.max(0,Math.min(originalHeight-cropHeight,Math.floor((y0+y1-cropHeight)/2)));
  const modelScale=512/Math.max(cropWidth,cropHeight);
  const dim=n=>Math.max(256,Math.min(512,Math.round(n*modelScale/64)*64));
  return {x,y,width:cropWidth,height:cropHeight,modelWidth:dim(cropWidth),modelHeight:dim(cropHeight)};
}

// One preview can be applied only to the exact image it was prepared from.
// Callers retain ownership of the target; no mutation happens before apply().
export function createImageEditPreview({ read, write, exists = () => true }) {
  if (typeof read !== 'function' || typeof write !== 'function' || typeof exists !== 'function') throw new Error('Некорректная цель редактирования.');
  const original = read();
  let candidate = null, closed = false;
  return {
    get original() { return original; },
    setCandidate(value) {
      if (closed) throw new Error('Редактирование уже завершено.');
      if (typeof value !== 'string' || !value.startsWith('data:image/png;base64,') || value.length <= 22) throw new Error('Некорректный результат редактирования.');
      candidate = value;
    },
    apply() {
      if (closed || !candidate) throw new Error('Нет результата для применения.');
      if (!exists() || read() !== original) throw new Error('Изображение изменилось или было удалено. Откройте редактор заново.');
      write(candidate, original);
      closed = true;
    },
    cancel() { candidate = null; closed = true; },
  };
}

// Convert drag coordinates from the displayed editing canvas to the original
// image. The preview is clipped at the image edge, never wrapped or scaled.
export function imageMoveOffset({dx,dy,displayWidth,displayHeight,originalWidth,originalHeight}) {
  if (![dx,dy,displayWidth,displayHeight,originalWidth,originalHeight].every(Number.isFinite) || [displayWidth,displayHeight,originalWidth,originalHeight].some(n=>n<=0)) throw new Error('Некорректное перемещение.');
  return {x:Math.round(dx*originalWidth/displayWidth),y:Math.round(dy*originalHeight/displayHeight)};
}
