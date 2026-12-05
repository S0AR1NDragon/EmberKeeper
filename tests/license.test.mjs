import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { deviceCode, verifyLicense, currentDevice, requireLicense, licenseInfo, createLicensePanel, licenseFingerprint } from '../js/core/license.js';

const cli = path.resolve('scripts/license-admin.mjs');

test('выпуск, проверка подписи, устройство, срок и смена ключа', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ek-license-'));
  try {
    const secret = path.join(dir, 'secret.pem');
    const config = path.join(dir, 'config.js');
    execFileSync(process.execPath, [cli, 'setup', '--private', secret, '--public-out', config]);
    const key = fs.readFileSync(config, 'utf8').match(/LICENSE_PUBLIC_KEY = '([^']+)'/)[1];
    const device = deviceCode('W', 'test-machine');
    const issue = (...args) => execFileSync(process.execPath, [cli, 'issue', '--private', secret, '--device', device, ...args], { encoding: 'utf8' }).trim().split('\n').at(-1);
    const token = issue();
    assert.equal(verifyLicense(token, device, key).ok, true);
    assert.equal(verifyLicense(token, deviceCode('W', 'other'), key).ok, false);
    const parts = token.split('.'); parts[1] = Buffer.from(JSON.stringify({ v: 1, product: 'EmberKeeper', device: deviceCode('W', 'other') })).toString('base64url');
    assert.equal(verifyLicense(parts.join('.'), device, key).ok, false);
    const dated = issue('--expires', '2099-12-31');
    assert.equal(verifyLicense(dated, device, key, Date.parse('2099-12-31T23:59:59Z')).ok, true);
    assert.equal(verifyLicense(dated, device, key, Date.parse('2100-01-01T00:00:00Z')).ok, false);
    assert.notEqual(spawnSync(process.execPath, [cli, 'issue', '--private', secret, '--device', device, '--expires', '2099-02-30']).status, 0);
    assert.notEqual(spawnSync(process.execPath, [cli, 'setup', '--private', secret, '--public-out', config]).status, 0);
    const secret2 = path.join(dir, 'other.pem'), config2 = path.join(dir, 'other.js');
    execFileSync(process.execPath, [cli, 'setup', '--private', secret2, '--public-out', config2]);
    const key2 = fs.readFileSync(config2, 'utf8').match(/LICENSE_PUBLIC_KEY = '([^']+)'/)[1];
    assert.equal(verifyLicense(token, device, key2).ok, false);
    assert.notEqual(spawnSync(process.execPath, [cli, 'setup', '--private', path.resolve('secret-test.pem')]).status, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Android использует идентификатор устройства, отключённая лицензия не блокирует', async () => {
  globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { Device: { getId: async () => ({ identifier: 'android-test' }) } } };
  try {
    assert.equal(await currentDevice(), deviceCode('A', 'android-test'));
    await requireLicense({ enabled: false });
    delete globalThis.Capacitor.Plugins.Device;
    await assert.rejects(currentDevice(), /Android/);
  } finally { delete globalThis.Capacitor; }
});

test('Windows оболочка не переключается на браузерный код при сбое API', async () => {
  const previous = { location: globalThis.location, fetch: globalThis.fetch };
  Object.defineProperty(globalThis, 'location', { value: { search: '?licenseDesktop=1' }, configurable: true, writable: true });
  globalThis.fetch = async () => { throw new Error('network failure'); };
  try { await assert.rejects(currentDevice(), /код Windows/); }
  finally {
    globalThis.fetch = previous.fetch;
    if (previous.location === undefined) delete globalThis.location;
    else globalThis.location = previous.location;
  }
});

test('экран активации отвергает плохой ключ, сохраняет верный и пропускает при повторном запуске', async () => {
  const { JSDOM } = await import('jsdom');
  const { generateKeyPairSync, sign } = await import('node:crypto');
  const dom = new JSDOM('<body></body>', { url: 'http://example.test/' });
  const names = ['document', 'localStorage', 'location', 'fetch'];
  const previous = Object.fromEntries(names.map(n => [n, Object.getOwnPropertyDescriptor(globalThis, n)]));
  try {
    Object.defineProperty(globalThis, 'document', { value: dom.window.document, configurable: true });
    Object.defineProperty(globalThis, 'localStorage', { value: dom.window.localStorage, configurable: true });
    Object.defineProperty(globalThis, 'location', { value: dom.window.location, configurable: true });
    Object.defineProperty(globalThis, 'fetch', { value: async () => ({ ok: false }), configurable: true });
    const installation = '0123456789abcdef0123456789abcdef';
    localStorage.setItem('emberkeeper.license.installation', installation);
    const device = deviceCode('B', installation);
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const jwk = publicKey.export({ format: 'jwk' });
    const pub = '04' + Buffer.from(jwk.x, 'base64url').toString('hex') + Buffer.from(jwk.y, 'base64url').toString('hex');
    const prefix = 'EKL1.' + Buffer.from(JSON.stringify({ v: 1, product: 'EmberKeeper', device })).toString('base64url');
    const token = prefix + '.' + sign('sha256', Buffer.from(prefix), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    const pending = requireLicense({ enabled: true, publicKey: pub, revocationEnabled: false });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(document.querySelector('.license-code').value, device);
    document.querySelector('textarea').value = 'плохой ключ';
    await document.querySelector('.license-submit').onclick();
    assert.ok(document.querySelector('.license-error').textContent);
    assert.ok(document.querySelector('.license-overlay'));
    document.querySelector('textarea').value = token;
    document.querySelector('.license-submit').click();
    await pending;
    assert.equal(localStorage.getItem('emberkeeper.license.token'), token);
    assert.equal(document.querySelector('.license-overlay'), null);
    await requireLicense({ enabled: true, publicKey: pub, revocationEnabled: false });
    assert.equal(document.querySelector('.license-overlay'), null);

    const info = await licenseInfo({ enabled: true, publicKey: pub });
    assert.equal(info.ok, true);
    assert.equal(info.device, device);
    localStorage.setItem('campaign-test', 'campaign remains');
    let confirm = false, saved = false;
    const panel = createLicensePanel({ enabled: true, publicKey: pub, revocationEnabled: false, confirmRemove: async () => confirm, beforeRemove: async () => { saved = true; } });
    document.body.append(panel);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.match(panel.textContent, /Активна/);
    assert.match(panel.textContent, /Бессрочно/);
    assert.ok(panel.textContent.includes(licenseFingerprint(token)));
    assert.ok(panel.textContent.includes('Проверить сейчас'));
    assert.match(panel.textContent, /Установка браузера/);
    assert.ok(panel.textContent.includes(device));
    await panel.querySelector('.danger').onclick();
    assert.equal(localStorage.getItem('emberkeeper.license.token'), token);
    confirm = true;
    const removed = panel.querySelector('.danger').onclick();
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(saved, true);
    assert.equal(localStorage.getItem('emberkeeper.license.token'), null);
    assert.equal(localStorage.getItem('emberkeeper.license.installation'), installation);
    assert.equal(localStorage.getItem('campaign-test'), 'campaign remains');
    assert.ok(document.querySelector('.license-overlay'));
    document.querySelector('.license-overlay textarea').value = token;
    document.querySelector('.license-overlay .license-submit').click();
    await removed;
    assert.equal(localStorage.getItem('emberkeeper.license.token'), token);
    assert.match(panel.textContent, /Активна/);
  } finally {
    dom.window.close();
    for (const name of names) {
      if (previous[name]) Object.defineProperty(globalThis, name, previous[name]);
      else delete globalThis[name];
    }
  }
});
