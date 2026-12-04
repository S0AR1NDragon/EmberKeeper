#!/usr/bin/env node
// Инструмент владельца. Секретный ключ создаётся только по явной команде
// и никогда не включается в приложение или сборочные артефакты.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateKeyPairSync, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { createInterface } from 'node:readline/promises';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const mode = args.shift();
const get = name => { const i = args.indexOf(name); return i < 0 ? '' : args[i + 1] || ''; };
const has = name => args.includes(name);
const help = `Офлайн-лицензии EmberKeeper
  node scripts/license-admin.mjs setup --private <путь-вне-проекта/owner-private.pem> [--public-out <файл>]
  node scripts/license-admin.mjs issue --private <owner-private.pem> [--device <код>] [--expires YYYY-MM-DD]

setup создаёт секретный ключ за пределами проекта и записывает публичный ключ в js/core/license-config.js.
Повторная настройка с другим ключом делает ранее выданные лицензии недействительными.
issue без --device запрашивает код в терминале. Без --expires ключ бессрочный.`;
function fail(message) { throw new Error(message); }
function requireArg(s, name) { if (!s) fail(`Укажите ${name}.\n${help}`); return s; }
function ensureOutsideRoot(file) {
  const dir = fs.realpathSync(path.dirname(file));
  const root = fs.realpathSync(ROOT);
  const resolved = path.join(dir, path.basename(file));
  const relative = path.relative(root, resolved);
  if (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative)) fail('Секретный ключ должен находиться вне каталога проекта.');
}
function configFor(publicKey) {
  const jwk = publicKey.export({ format: 'jwk' });
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256') fail('Нужен ключ P-256.');
  return '04' + Buffer.from(jwk.x, 'base64url').toString('hex') + Buffer.from(jwk.y, 'base64url').toString('hex');
}
async function main() {
  if (!mode || mode === '--help' || mode === 'help') { console.log(help); return; }
  const privateFile = path.resolve(requireArg(get('--private'), '--private'));
  ensureOutsideRoot(privateFile);
  if (mode === 'setup') {
    const out = path.resolve(get('--public-out') || path.join(ROOT, 'js/core/license-config.js'));
    if (fs.existsSync(privateFile)) fail('Секретный файл уже существует — не перезаписываю.');
    if (fs.existsSync(out) && /LICENSE_ENABLED\s*=\s*true/.test(fs.readFileSync(out, 'utf8')) && !has('--replace-public')) fail('Публичный ключ уже настроен. Замена отключит старые лицензии; при осознанной смене используйте --replace-public.');
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
    fs.writeFileSync(privateFile, pem, { flag: 'wx', mode: 0o600 });
    const config = `// Публичный ключ лицензирования. Секретный ключ хранится только у владельца.\nexport const LICENSE_ENABLED = true;\nexport const LICENSE_PUBLIC_KEY = '${configFor(publicKey)}';\n`;
    fs.writeFileSync(out, config, 'utf8');
    console.log(`Секретный ключ сохранён: ${privateFile}\nПубличная конфигурация: ${out}\nСоздайте резервную копию секретного файла и не отправляйте его пользователям.`);
    return;
  }
  if (mode !== 'issue') fail(help);
  let device = get('--device');
  if (!device) {
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    try { device = await prompt.question('Код устройства клиента: '); } finally { prompt.close(); }
  }
  device = device.trim().toUpperCase();
  if (!/^EK1-[WAB]-[0-9A-F]{32}$/.test(device)) fail('Неверный код устройства.');
  const date = get('--expires');
  let expires = null;
  if (date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('Дата должна быть в формате YYYY-MM-DD.');
    const ms = Date.parse(`${date}T00:00:00Z`);
    if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== date) fail('Несуществующая дата.');
    expires = Math.floor(ms / 1000) + 86400;
    if (expires <= Math.floor(Date.now() / 1000)) fail('Дата окончания уже прошла.');
  }
  const privateKey = createPrivateKey(fs.readFileSync(privateFile));
  configFor(createPublicKey(privateKey));
  const data = { v: 1, product: 'EmberKeeper', device, ...(expires ? { expires } : {}) };
  const prefix = 'EKL1.' + Buffer.from(JSON.stringify(data)).toString('base64url');
  const signature = sign('sha256', Buffer.from(prefix), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  console.log(`Ключ для ${device}:\n${prefix}.${signature}`);
}
try { await main(); } catch (error) { console.error('Ошибка:', error.message); process.exitCode = 1; }
