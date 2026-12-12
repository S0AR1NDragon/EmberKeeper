// Experimental building block: install a pinned model without launching an
// installer or executing downloaded code. Specs must be shipped by EmberKeeper,
// not supplied by a browser client or a remote manifest.
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const MAX_MODEL_BYTES = 16 * 1024 ** 3;
function checkSpec(spec) {
  if (!spec || typeof spec.url !== 'string' || !/^[a-f0-9]{64}$/.test(spec.sha256 || '') || !Number.isSafeInteger(spec.bytes) || spec.bytes < 1 || spec.bytes > MAX_MODEL_BYTES) throw new Error('Некорректное описание модели.');
  if (!Array.isArray(spec.allowedHosts) || !spec.allowedHosts.length || spec.allowedHosts.some(host => typeof host !== 'string' || !/^[a-z0-9.-]+$/.test(host))) throw new Error('Некорректный список источников модели.');
  return spec;
}
function checkUrl(raw, allowedHosts) {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !allowedHosts.includes(url.hostname)) throw new Error('Недопустимый источник загрузки модели.');
  return url.href;
}
async function isValidFile(file, spec, signal) {
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size !== spec.bytes) return false;
    const hash = createHash('sha256');
    const input = createReadStream(file, { signal });
    for await (const chunk of input) hash.update(chunk);
    return hash.digest('hex') === spec.sha256;
  } catch (error) {
    if (signal?.aborted) throw new Error('Загрузка модели отменена.');
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

/** trustedSpecs: pinned, versioned model metadata compiled into the app. */
export function createMapModelInstaller({ directory, trustedSpecs, fetch: fetchImpl = globalThis.fetch } = {}) {
  if (!path.isAbsolute(directory || '') || !trustedSpecs || typeof trustedSpecs !== 'object' || typeof fetchImpl !== 'function') throw new Error('Некорректная конфигурация загрузчика модели.');
  // Copy the allowlist now so an external caller cannot alter URLs mid-download.
  const specs = new Map(Object.entries(trustedSpecs).map(([id, s]) => {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) throw new Error('Некорректный идентификатор модели.');
    checkSpec(s);
    return [id, {url: checkUrl(s.url, s.allowedHosts), sha256:s.sha256, bytes:s.bytes, allowedHosts:[...s.allowedHosts]}];
  }));
  let busy = false;
  return {
    get busy() { return busy; },
    async install(id, { signal, onProgress } = {}) {
      const spec = specs.get(id);
      if (!spec) throw new Error('Неизвестная модель.');
      if (busy) throw new Error('Загрузка модели уже выполняется.');
      if (signal?.aborted) throw new Error('Загрузка модели отменена.');
      busy = true;
      const dest = path.join(directory, `${id}.safetensors`);
      let partial;
      try {
        await mkdir(directory, {recursive:true});
        if (await isValidFile(dest, spec, signal)) return {path:dest, downloaded:false};
        partial = path.join(directory, `.${id}-${randomBytes(12).toString('hex')}.part`);
        let url = spec.url, response;
        for (let redirects = 0; ; redirects++) {
          if (signal?.aborted) throw new Error('Загрузка модели отменена.');
          response = await fetchImpl(url, {redirect:'manual', signal});
          if ([301,302,303,307,308].includes(response.status)) {
            if (redirects >= 5) throw new Error('Слишком много перенаправлений при загрузке модели.');
            const location = response.headers.get('location');
            await response.body?.cancel();
            if (!location) throw new Error('Некорректное перенаправление загрузки модели.');
            url = checkUrl(new URL(location, url).href, spec.allowedHosts);
            continue;
          }
          break;
        }
        if (!response.ok || !response.body) {
          await response.body?.cancel();
          throw new Error('Не удалось скачать модель.');
        }
        const length = response.headers.get('content-length');
        if (length !== null && (!/^\d+$/.test(length) || Number(length) !== spec.bytes)) {
          await response.body.cancel();
          throw new Error('Размер модели не совпадает с ожидаемым.');
        }
        let received = 0;
        const hash = createHash('sha256');
        const verify = new Transform({transform(chunk, encoding, done) {
          received += chunk.length;
          if (received > spec.bytes) return done(new Error('Размер модели превышает ожидаемый.'));
          hash.update(chunk);
          try { onProgress?.({received,total:spec.bytes}); } catch { /* a display callback cannot break the download */ }
          done(null, chunk);
        }});
        await pipeline(Readable.fromWeb(response.body), verify, createWriteStream(partial, {flags:'wx',mode:0o600}), {signal});
        if (received !== spec.bytes || hash.digest('hex') !== spec.sha256) throw new Error('Проверка целостности модели не пройдена.');
        if (signal?.aborted) throw new Error('Загрузка модели отменена.');
        await rename(partial, dest);
        partial = undefined;
        return {path:dest, downloaded:true};
      } catch (error) {
        if (signal?.aborted) throw new Error('Загрузка модели отменена.');
        throw error;
      } finally {
        try { if (partial) await rm(partial, {force:true}); }
        finally { busy = false; }
      }
    },
  };
}
