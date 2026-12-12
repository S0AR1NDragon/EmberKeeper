// Prepare a local, trusted safetensors checkpoint for stable-diffusion.cpp.
// The input is never overwritten; tensor bytes are copied verbatim.
import { createReadStream, createWriteStream } from 'node:fs';
import { link, open, rm, stat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const MAX_HEADER_BYTES = 16 * 1024 * 1024;

export async function normalizeSafetensorsModel({ source, destination, signal } = {}) {
  if (!path.isAbsolute(source || '') || !path.isAbsolute(destination || '') || path.resolve(source) === path.resolve(destination)) throw new Error('Нужны разные абсолютные пути модели.');
  if (signal?.aborted) throw new Error('Подготовка модели отменена.');
  const input = await open(source, 'r');
  let temp;
  try {
    const info = await input.stat();
    if (!info.isFile() || info.size < 10) throw new Error('Некорректный файл модели.');
    const lengthBuffer=Buffer.alloc(8);
    if ((await input.read(lengthBuffer,0,8,0)).bytesRead !== 8) throw new Error('Некорректный заголовок модели.');
    const length64=lengthBuffer.readBigUInt64LE();
    if (length64 < 2n || length64 > BigInt(MAX_HEADER_BYTES) || length64 > BigInt(info.size - 8)) throw new Error('Некорректный размер заголовка модели.');
    const length=Number(length64), dataStart=8+length;
    const bytes=Buffer.alloc(length);
    if ((await input.read(bytes,0,length,8)).bytesRead !== length) throw new Error('Некорректный заголовок модели.');
    let header;
    try { header=JSON.parse(bytes.toString('utf8')); } catch { throw new Error('Некорректный заголовок модели.'); }
    if (!header || typeof header !== 'object' || Array.isArray(header)) throw new Error('Некорректный заголовок модели.');
    const entries=Object.entries(header).filter(([name])=>name!=='__metadata__');
    if (!entries.length) throw new Error('Модель не содержит весов.');
    // Only a uniformly prefixed checkpoint can be unambiguously transformed.
    if (!entries.every(([name])=>name.startsWith('state_dict.') && name.length>'state_dict.'.length)) throw new Error('Неподдерживаемые имена весов модели.');
    const output=Object.create(null);
    if (Object.hasOwn(header,'__metadata__')) output.__metadata__=header.__metadata__;
    const spans=[];
    for (const [name,tensor] of entries) {
      const renamed=name.slice('state_dict.'.length);
      if (renamed==='__metadata__' || Object.hasOwn(output,renamed) || !tensor || typeof tensor!=='object' || !Array.isArray(tensor.data_offsets) || tensor.data_offsets.length!==2) throw new Error('Некорректные веса модели.');
      const [start,end]=tensor.data_offsets;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start<0 || end<start || end>info.size-dataStart) throw new Error('Некорректные смещения весов модели.');
      spans.push([start,end]); output[renamed]=tensor;
    }
    spans.sort((a,b)=>a[0]-b[0]);
    let end=0; for (const [start,stop] of spans) { if (start!==end) throw new Error('Некорректная структура весов модели.'); end=stop; }
    if (end!==info.size-dataStart) throw new Error('Некорректная длина весов модели.');
    const json=Buffer.from(JSON.stringify(output),'utf8');
    const padded=Buffer.alloc(Math.ceil(json.length/8)*8,0x20); json.copy(padded);
    if (padded.length > MAX_HEADER_BYTES) throw new Error('Слишком большой заголовок модели.');
    const prefix=Buffer.alloc(8); prefix.writeBigUInt64LE(BigInt(padded.length));
    // Reject existing outputs rather than overwriting data. The temporary file is
    // in the same directory so the final rename does not cross filesystems.
    try { await stat(destination); throw new Error('Файл назначения уже существует.'); }
    catch (error) { if (error.code!=='ENOENT') throw error; }
    temp=path.join(path.dirname(destination),`.model-${randomBytes(12).toString('hex')}.part`);
    const file=await open(temp,'wx',0o600);
    try { await file.writeFile(Buffer.concat([prefix,padded])); } finally { await file.close(); }
    if (signal?.aborted) throw new Error('Подготовка модели отменена.');
    await pipeline(createReadStream(source,{start:dataStart}),createWriteStream(temp,{flags:'a'}),{signal});
    // Recheck to avoid replacing an existing file in normal operation.
    // link() provides an atomic, no-overwrite publish even with concurrent jobs.
    await link(temp,destination);
    await rm(temp,{force:true}); temp=undefined;
    return {path:destination,tensors:entries.length};
  } catch (error) {
    if (signal?.aborted) throw new Error('Подготовка модели отменена.');
    throw error;
  } finally {
    await input.close();
    if (temp) await rm(temp,{force:true});
  }
}
