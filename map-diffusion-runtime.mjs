// Experimental local Stable Diffusion CLI adapter. Not exposed over HTTP until
// an engine and model have been selected, packaged, licensed and tested.
import { spawn as spawnChild } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_OUTPUT = 16 * 1024 * 1024;

// Validate structure and checksums, rather than accepting a PNG header as an
// image. The decoder remains responsible for validating compressed pixels.
const CRC_TABLE = Uint32Array.from({length:256}, (_, index) => {
  let n = index;
  for (let i=0; i<8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function isPng(data, width, height) {
  if (!Buffer.isBuffer(data) || data.length < 57 || data.length > MAX_OUTPUT || !data.subarray(0,8).equals(PNG_SIGNATURE)) return false;
  let offset=8, sawHeader=false, sawData=false;
  while (offset + 12 <= data.length) {
    const length=data.readUInt32BE(offset), end=offset+12+length;
    if (end > data.length) return false;
    const type=data.toString('ascii',offset+4,offset+8);
    let crc=0xffffffff;
    for(let i=offset+4; i<offset+8+length; i++) crc=CRC_TABLE[(crc ^ data[i]) & 255] ^ (crc >>> 8);
    if (((crc ^ 0xffffffff) >>> 0) !== data.readUInt32BE(offset+8+length)) return false;
    if (!sawHeader) {
      if (type !== 'IHDR' || length !== 13 || data.readUInt32BE(offset+8) !== width || data.readUInt32BE(offset+12) !== height) return false;
      sawHeader=true;
    } else if (type === 'IHDR') return false;
    if (type === 'IDAT') sawData=true;
    if (type === 'IEND') return length === 0 && sawData && end === data.length;
    offset=end;
  }
  return false;
}

function validateOptions(options) {
  if (!options || typeof options.prompt !== 'string' || !options.prompt.trim() || options.prompt.length > 2000 || options.prompt.includes('\0')) throw new Error('Укажите описание карты (до 2000 символов).');
  const { width = 512, height = 512, steps = 20, seed = -1 } = options;
  if (![width, height].every(n => Number.isInteger(n) && n >= 256 && n <= 1024 && n % 64 === 0)) throw new Error('Размер должен быть от 256 до 1024 пикселей и кратен 64.');
  if (!Number.isInteger(steps) || steps < 1 || steps > 50) throw new Error('Число шагов должно быть от 1 до 50.');
  if (!Number.isInteger(seed) || seed < -1 || seed > 2147483647) throw new Error('Некорректное значение seed.');
  return { prompt: options.prompt.trim(), width, height, steps, seed };
}

/**
 * Fixed executable and model paths belong to trusted application configuration,
 * never to an HTTP request. One generation at a time to limit resource usage.
 * `spawn` and `tempRoot` are injectable for isolated tests.
 */
export function createMapDiffusionRuntime({ executable, model, spawn = spawnChild, tempRoot = tmpdir(), timeoutMs = 30 * 60 * 1000 } = {}) {
  if (!path.isAbsolute(executable || '') || !path.isAbsolute(model || '')) throw new Error('Требуются абсолютные пути к движку и модели.');
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1) throw new Error('Некорректное время ожидания.');
  let busy = false;
  return {
    get busy() { return busy; },
    generate(options, control) { return run(options, control); },
    edit(options, control) { return run(options, control, true); },
  };

  async function run(options, { signal } = {}, editing = false) {
      const { prompt, width, height, steps, seed } = validateOptions(options);
      let source, mask, strength;
      if (editing) {
        ({ strength = 0.8 } = options);
        if (typeof strength !== 'number' || !Number.isFinite(strength) || strength <= 0 || strength > 1) throw new Error('Сила изменения должна быть больше 0 и не более 1.');
        if (!isPng(options.source, width, height) || !isPng(options.mask, width, height)) throw new Error('Изображение и маска должны быть PNG одного размера.');
        source = Buffer.from(options.source); mask = Buffer.from(options.mask);
      }
      if (busy) throw new Error('Генерация уже выполняется.');
      if (signal?.aborted) throw new Error('Генерация отменена.');
      busy = true;
      let dir;
      try {
        const [engineInfo, modelInfo] = await Promise.all([stat(executable), stat(model)]);
        if (!engineInfo.isFile() || !modelInfo.isFile() || !modelInfo.size) throw new Error('Движок или модель недоступны.');
        if (signal?.aborted) throw new Error('Генерация отменена.');
        dir = await mkdtemp(path.join(tempRoot, 'emberkeeper-map-ai-'));
        const output = path.join(dir, 'map.png');
        const args = ['--model', model, '--prompt', prompt, '--width', String(width), '--height', String(height), '--steps', String(steps), '--seed', String(seed), '--output', output];
        if (editing) {
          const inputPath=path.join(dir, 'input.png'), maskPath=path.join(dir, 'mask.png');
          await writeFile(inputPath, source, {mode:0o600});
          await writeFile(maskPath, mask, {mode:0o600});
          if (signal?.aborted) throw new Error('Генерация отменена.');
          args.push('--init-img', inputPath, '--mask', maskPath, '--strength', String(strength));
        }
        await new Promise((resolve, reject) => {
          let child, reason, timer, killTimer, settled = false;
          const stop = why => {
            if (reason) return;
            reason = why;
            child?.kill();
            killTimer = setTimeout(() => child?.kill('SIGKILL'), 3000);
            killTimer.unref?.();
          };
          const abort = () => stop('Генерация отменена.');
          const finish = (error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer); clearTimeout(killTimer);
            signal?.removeEventListener('abort', abort);
            if (reason) reject(new Error(reason));
            else if (error) reject(error);
            else resolve();
          };
          try {
            // No shell and no user-supplied executable, model, or output paths.
            child = spawn(executable, args, { cwd: dir, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'], shell: false });
            child.once('error', finish);
            child.once('close', code => finish(code === 0 ? null : new Error('Локальный движок завершился с ошибкой.')));
            signal?.addEventListener('abort', abort, { once: true });
            if (signal?.aborted) abort();
            timer = setTimeout(() => stop('Превышено время ожидания генерации.'), timeoutMs);
            timer.unref?.();
          } catch (error) { finish(error); }
        });
        const info = await stat(output);
        if (!info.isFile() || info.size < 33 || info.size > MAX_OUTPUT) throw new Error('Движок вернул некорректное изображение.');
        const image = await readFile(output);
        if (!isPng(image, width, height)) throw new Error('Движок вернул некорректное изображение.');
        return image;
      } finally {
        try { if (dir) await rm(dir, { recursive: true, force: true }); }
        finally { busy = false; }
      }
  }
}
