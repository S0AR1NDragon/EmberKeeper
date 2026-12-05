// Real Windows Edge integration test: activation first, then revoke while open.
// This generates a throwaway issuer key and never uses the owner's private key.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { webcrypto, createHash } from 'node:crypto';
import { chromium } from 'playwright';

const PORT = 18983;
const base = `http://127.0.0.1:${PORT}`;
const server = spawn(process.execPath, ['server.mjs','--port',String(PORT),'--quiet','--host'], { stdio: ['ignore','pipe','pipe'] });
let log = ''; server.stdout.on('data', x => log+=x); server.stderr.on('data', x => log+=x);
let browser;
try {
  let device;
  for (let i=0;i<100;i++) {
    try { const res=await fetch(base+'/api/license-device');const info=await res.json();if(info.code){device=info.code;break} } catch { }
    await new Promise(r=>setTimeout(r,100));
  }
  assert.match(device || '',/^EK1-W-[0-9A-F]{32}$/,`Windows ID unavailable: ${log}`);
  const pair=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const jwk=await webcrypto.subtle.exportKey('jwk',pair.publicKey);
  const pub='04'+Buffer.from(jwk.x,'base64url').toString('hex')+Buffer.from(jwk.y,'base64url').toString('hex');
  const encode=b=>Buffer.from(b).toString('base64url');
  const signed=async prefix=>encode(await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,Buffer.from(prefix)));
  const prefix='EKL1.'+encode(JSON.stringify({v:1,product:'EmberKeeper',device}));
  const token=prefix+'.'+await signed(prefix);
  const makeList=async (revoked,issuedAt)=>{const payload=encode(JSON.stringify({v:1,product:'EmberKeeper',issuedAt,revoked}));return JSON.stringify({format:'EKR1',payload,signature:await signed('EKR1.'+payload)});};
  const initial=await makeList([],1700000000), revoked=await makeList([createHash('sha256').update(token).digest('hex')],1700000001);
  let current=initial, requests=0;
  browser=await chromium.launch({channel:'msedge',headless:true});
  const context=await browser.newContext();
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/js/core/license-config.js',route=>route.fulfill({status:200,contentType:'text/javascript',body:`export const LICENSE_ENABLED = true; export const LICENSE_PUBLIC_KEY = '${pub}';`}));
  await page.route('https://raw.githubusercontent.com/**',route=>{requests++;return route.fulfill({status:200,headers:{'access-control-allow-origin':'*','content-type':'application/json'},body:current});});
  await page.route('https://api.github.com/repos/S0AR1NDragon/EmberKeeper/contents/license-revocations.json**',route=>{requests++;return route.fulfill({status:200,headers:{'access-control-allow-origin':'*','content-type':'application/json'},body:current});});
  await page.addInitScript(()=>{const native=window.setTimeout;window.setTimeout=(fn,delay,...args)=>native(fn,delay===60000?1000:delay,...args);});
  await page.goto(base+'/?licenseDesktop=1',{waitUntil:'domcontentloaded'});
  await page.locator('.license-overlay').waitFor({state:'visible',timeout:20000});
  assert.equal(await page.locator('.license-code').inputValue(),device);
  await page.locator('.license-card textarea').fill(token);
  await page.locator('.license-submit').click();
  await page.locator('.license-overlay').waitFor({state:'hidden',timeout:20000});
  await page.waitForFunction(()=>document.body.dataset.booted==='1',null,{timeout:30000});
  current=revoked;
  await page.locator('.license-overlay').waitFor({state:'visible',timeout:15000});
  assert.match(await page.locator('.license-error').textContent(),/отозвана/i);
  assert.ok(requests>=2,'expected refresh after activation');
  assert.equal(await page.evaluate(()=>localStorage.getItem('emberkeeper.license.token')),token);
  console.log('OK: real Edge activated, then automatically blocked the revoked key without restart');
  assert.equal(errors.length,0,errors.join('\n'));
  await context.close();
} finally { await browser?.close();server.kill(); }
