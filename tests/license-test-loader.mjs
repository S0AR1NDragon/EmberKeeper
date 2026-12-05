// Только для теста игрока: подставляем одноразовый тестовый ключ, не ключ владельца.
import { readFileSync } from 'node:fs';
const key = JSON.parse(readFileSync(new URL('./fixtures/license-test-key.json', import.meta.url), 'utf8'));
const pub = '04' + Buffer.from(key.x, 'base64url').toString('hex') + Buffer.from(key.y, 'base64url').toString('hex');
export async function load(url, context, nextLoad) {
  if (url.endsWith('/js/core/revocation.js')) return { format: 'module', shortCircuit: true, source: 'export async function checkRevocation() { return { ok: true, status: "test" }; } export function cachedRevocationInfo() { return null; }' };
  if (url.endsWith('/js/core/license-config.js')) return { format: 'module', shortCircuit: true, source: `export const LICENSE_ENABLED = true; export const LICENSE_PUBLIC_KEY = '${pub}';` };
  return nextLoad(url, context);
}
