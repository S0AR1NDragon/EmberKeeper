import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { checkRevocation, verifyRevocationList, OFFLINE_GRACE_MS } from '../js/core/revocation.js';
import { deviceCode, requireLicense, removeLicense } from '../js/core/license.js';

function setup() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  const pub = '04' + Buffer.from(jwk.x,'base64url').toString('hex') + Buffer.from(jwk.y,'base64url').toString('hex');
  const manifest = (revoked, issuedAt = 1700000000) => {
    const payload = Buffer.from(JSON.stringify({v:1,product:'EmberKeeper',issuedAt,revoked})).toString('base64url');
    const signature = sign('sha256',Buffer.from('EKR1.'+payload),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
    return JSON.stringify({format:'EKR1',payload,signature});
  };
  const map = new Map(), storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  const online = text => async () => ({ok:true,headers:{get:()=>null},text:async()=>text});
  const offline = async () => { throw Error('offline'); };
  return { privateKey, pub, manifest, storage, online, offline, map };
}

test('подписанный отзыв, 72 часа, повторная проверка и защита от повреждённого и старого списка', async () => {
  const {pub,manifest,storage,online,offline,map}=setup(), t=1800000000000, token='EKL1.test.signature';
  const run=(now,fetcher)=>checkRevocation(token,{publicKey:pub,url:'https://example.invalid/list',storage,now,fetcher});
  assert.equal((await run(t,offline)).status,'never-checked');
  assert.equal((await run(t,online(manifest([])))).status,'online');
  assert.equal((await run(t+OFFLINE_GRACE_MS-1,offline)).status,'offline');
  assert.equal((await run(t+OFFLINE_GRACE_MS,offline)).status,'offline-expired');
  assert.equal((await run(t+OFFLINE_GRACE_MS,online(manifest([])))).status,'online');
  const hash=createHash('sha256').update(token).digest('hex');
  assert.equal((await run(t+OFFLINE_GRACE_MS+1,online(manifest([hash],1700000001)))).status,'revoked');
  assert.equal((await run(t+OFFLINE_GRACE_MS+2,offline)).status,'revoked');
  assert.equal((await run(t+OFFLINE_GRACE_MS+3,online(manifest([],1700000000)))).status,'revoked');
  assert.equal((await run(t+OFFLINE_GRACE_MS+4,online('{}'))).status,'revoked');
  assert.equal(verifyRevocationList(manifest([]).replace('EKR1','OTHER'),pub),null);
  map.set('emberkeeper.license.revocation.v1','invalid');
  assert.equal((await run(t+OFFLINE_GRACE_MS+5,offline)).status,'never-checked');
});

test('отозванный ключ блокируется и другой действительный ключ допускается', async () => {
  const {privateKey,pub,manifest,online}=setup();
  const dom=new JSDOM('<body></body>',{url:'https://example.invalid/'});
  const names=['document','localStorage','location','fetch'];const previous=Object.fromEntries(names.map(n=>[n,Object.getOwnPropertyDescriptor(globalThis,n)]));
  try {
    Object.defineProperty(globalThis,'document',{value:dom.window.document,configurable:true});
    Object.defineProperty(globalThis,'localStorage',{value:dom.window.localStorage,configurable:true});
    Object.defineProperty(globalThis,'location',{value:dom.window.location,configurable:true});
    Object.defineProperty(globalThis,'fetch',{value:async()=>({ok:false}),configurable:true});
    const id='0123456789abcdef0123456789abcdef';localStorage.setItem('emberkeeper.license.installation',id);
    const device=deviceCode('B',id);
    function token(extra) {const prefix='EKL1.'+Buffer.from(JSON.stringify({v:1,product:'EmberKeeper',device,...extra})).toString('base64url');return prefix+'.'+sign('sha256',Buffer.from(prefix),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');}
    const bad=token({}),good=token({expires:4102444800}), hash=createHash('sha256').update(bad).digest('hex');
    localStorage.setItem('emberkeeper.license.token',bad);
    const run=requireLicense({publicKey:pub,revocationOptions:{url:'https://example.invalid',fetcher:online(manifest([hash]))}});
    await new Promise(r=>setTimeout(r,40));
    assert.match(document.querySelector('.license-error').textContent,/отозвана/);
    document.querySelector('textarea').value=bad;
    await document.querySelector('.license-submit').onclick();
    assert.match(document.querySelector('.license-error').textContent,/отозвана/);
    document.querySelector('textarea').value=good;
    await document.querySelector('.license-submit').onclick();
    await run;
    assert.equal(localStorage.getItem('emberkeeper.license.token'),good);
    assert.equal(document.querySelector('.license-overlay'),null);
  } finally {dom.window.close();for(const n of names){if(previous[n])Object.defineProperty(globalThis,n,previous[n]);else delete globalThis[n];}}
});

test('при первом запуске без сети нужен повтор после восстановления подключения', async () => {
  const {privateKey,pub,manifest,online,offline}=setup();
  const dom=new JSDOM('<body></body>',{url:'https://example.invalid/'});
  const names=['document','localStorage','location','fetch'];const previous=Object.fromEntries(names.map(n=>[n,Object.getOwnPropertyDescriptor(globalThis,n)]));
  try {
    Object.defineProperty(globalThis,'document',{value:dom.window.document,configurable:true});
    Object.defineProperty(globalThis,'localStorage',{value:dom.window.localStorage,configurable:true});
    Object.defineProperty(globalThis,'location',{value:dom.window.location,configurable:true});
    Object.defineProperty(globalThis,'fetch',{value:async()=>({ok:false}),configurable:true});
    const id='0123456789abcdef0123456789abcdef';localStorage.setItem('emberkeeper.license.installation',id);
    const device=deviceCode('B',id), prefix='EKL1.'+Buffer.from(JSON.stringify({v:1,product:'EmberKeeper',device})).toString('base64url');
    const token=prefix+'.'+sign('sha256',Buffer.from(prefix),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
    localStorage.setItem('emberkeeper.license.token',token);
    let connected=false;
    const fetcher=(...args)=>connected?online(manifest([]))(...args):offline();
    const pending=requireLicense({publicKey:pub,revocationOptions:{url:'https://example.invalid',fetcher}});
    await new Promise(r=>setTimeout(r,40));
    assert.match(document.querySelector('.license-error').textContent,/подключитесь к интернету/i);
    connected=true;await document.querySelector('.license-retry').onclick();await pending;
    assert.equal(document.querySelector('.license-overlay'),null);
  } finally {dom.window.close();for(const n of names){if(previous[n])Object.defineProperty(globalThis,n,previous[n]);else delete globalThis[n];}}
});

test('резервный API получает более свежий отзыв и не опрашивается каждую минуту', async () => {
  const {pub,manifest,storage}=setup(), t=1800000000000, token='EKL1.token.signature';
  const hash=createHash('sha256').update(token).digest('hex');let apiCalls=0;
  const fetcher=async (url,opts)=>{
    const api=url.startsWith('https://api.example/');
    if(api){apiCalls++;assert.equal(opts.headers.Accept,'application/vnd.github.raw+json');}
    const text=api ? manifest([hash],1700000001) : manifest([],1700000000);
    return {ok:true,headers:{get:()=>null},text:async()=>text};
  };
  const opts={publicKey:pub,url:'https://raw.example/list',apiUrl:'https://api.example/list?ref=x',storage,fetcher};
  assert.equal((await checkRevocation(token,{...opts,now:t})).status,'revoked');
  assert.equal(apiCalls,1);
  assert.equal((await checkRevocation(token,{...opts,now:t+60000})).status,'revoked');
  assert.equal(apiCalls,1);
  assert.equal((await checkRevocation(token,{...opts,now:t+300000})).status,'revoked');
  assert.equal(apiCalls,2);
});

test('после отзыва открытое приложение автоматически показывает блокировку без действий игрока', async () => {
  const {privateKey,pub,manifest,online}=setup(), dom=new JSDOM('<body></body>',{url:'https://example.invalid/'});
  const names=['document','localStorage','location','fetch'];const previous=Object.fromEntries(names.map(n=>[n,Object.getOwnPropertyDescriptor(globalThis,n)]));
  try {
    Object.defineProperty(globalThis,'document',{value:dom.window.document,configurable:true});
    Object.defineProperty(globalThis,'localStorage',{value:dom.window.localStorage,configurable:true});
    Object.defineProperty(globalThis,'location',{value:dom.window.location,configurable:true});
    Object.defineProperty(globalThis,'fetch',{value:async()=>({ok:false}),configurable:true});
    const id='0123456789abcdef0123456789abcdef';localStorage.setItem('emberkeeper.license.installation',id);
    const device=deviceCode('B',id);
    function issue(extra={}) { const prefix='EKL1.'+Buffer.from(JSON.stringify({v:1,product:'EmberKeeper',device,...extra})).toString('base64url');return prefix+'.'+sign('sha256',Buffer.from(prefix),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url'); }
    const original=issue(), replacement=issue({expires:4102444800});
    localStorage.setItem('emberkeeper.license.token',original);
    localStorage.setItem('campaign-test','saved');
    let current=manifest([]);
    const fetcher=(...args)=>online(current)(...args);
    await requireLicense({publicKey:pub,revocationOptions:{url:'https://example.invalid',fetcher},monitorIntervalMs:30});
    assert.equal(document.querySelector('.license-overlay'),null);
    current=manifest([createHash('sha256').update(original).digest('hex')],1700000001);
    for(let i=0;i<40&&!document.querySelector('.license-overlay');i++)await new Promise(r=>setTimeout(r,20));
    assert.match(document.querySelector('.license-error')?.textContent || '',/отозвана/);
    assert.equal(localStorage.getItem('campaign-test'),'saved');
    document.querySelector('textarea').value=replacement;
    await document.querySelector('.license-submit').onclick();
    assert.equal(document.querySelector('.license-overlay'),null);
    assert.equal(localStorage.getItem('emberkeeper.license.token'),replacement);
    await new Promise(r=>setTimeout(r,10));removeLicense();
  } finally {dom.window.close();for(const n of names){if(previous[n])Object.defineProperty(globalThis,n,previous[n]);else delete globalThis[n];}}
});
