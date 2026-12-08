// IS-Net runs locally, in a worker so the editor remains responsive.
let session;
self.onmessage = async event => {
  try {
    const base = new URL('../../assets/vendor/scene-cutout/', self.location.href);
    if (!session) {
      self.postMessage({status:'Загрузка инструмента…'});
      self.importScripts(new URL('ort.min.js', base).href);
      const ort = self.ort;
      ort.env.wasm.wasmPaths = base.href;
      ort.env.wasm.numThreads = 1;
      session = await ort.InferenceSession.create(new URL('isnet-q8.onnx',base).href,{executionProviders:['wasm']});
    }
    self.postMessage({status:'Выделяем объект…'});
    const size=1024, pixels=new Uint8Array(event.data.pixels), count=size*size;
    if (!pixels || pixels.length!==count*4) throw new Error('Неверные размеры изображения');
    const input=new Float32Array(count*3);
    for(let i=0;i<count;i++) for(let channel=0;channel<3;channel++) input[channel*count+i]=pixels[i*4+channel]/255-0.5;
    const feeds={};feeds[session.inputNames[0]]=new self.ort.Tensor('float32',input,[1,3,size,size]);
    const result=await session.run(feeds), matte=result[session.outputNames[0]].data;
    if(matte.length<count)throw new Error('Модель вернула неверную маску');
    let min=Infinity,max=-Infinity;
    for(let i=0;i<count;i++){const v=matte[i];if(!Number.isFinite(v))throw new Error('Модель вернула некорректную маску');min=Math.min(min,v);max=Math.max(max,v);}
    if(max-min<0.000001)throw new Error('Не удалось выделить объект');
    const mask=new Uint8Array(count);
    for(let i=0;i<count;i++)mask[i]=Math.round(Math.max(0,Math.min(1,(matte[i]-min)/(max-min)))*255);
    self.postMessage({mask:mask.buffer,size},[mask.buffer]);
  } catch(error) {self.postMessage({error:error?.message || 'Ошибка обработки'});}
};
