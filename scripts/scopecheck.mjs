#!/usr/bin/env node
// ============================================================
// Проверка неразрешённых идентификаторов в ES-модулях EmberKeeper.
//   NODE_PATH=/tmp/lint/node_modules node scripts/scopecheck.mjs
// В отличие от `node --check`, ловит обращения к имени, которого
// нет в области видимости (частая беда после чистки импортов).
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// acorn и acorn-walk не входят в проект: /tmp/lint для локального прогона,
// локальный node_modules — когда установлены (CI ставит их как devDependencies)
const LIBS = process.env.EMBERKEEPER_TEST_DEPS
  || (fs.existsSync('/tmp/lint/node_modules/acorn') ? '/tmp/lint/node_modules' : path.join(ROOT, 'node_modules'));
const acorn = require(`${LIBS}/acorn`);
const walk = require(`${LIBS}/acorn-walk`);

const GLOBALS = new Set([
  'window', 'document', 'console', 'Math', 'JSON', 'Object', 'Array', 'String', 'Number', 'Boolean',
  'Date', 'Promise', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Symbol', 'Error', 'TypeError', 'RangeError',
  'RegExp', 'Function', 'Intl', 'Reflect', 'Proxy', 'BigInt', 'parseInt', 'parseFloat', 'isNaN', 'isFinite',
  'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI', 'structuredClone', 'queueMicrotask',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame',
  'fetch', 'Request', 'Response', 'Headers', 'URL', 'URLSearchParams', 'FormData', 'Blob', 'File', 'FileReader',
  'Image', 'Audio', 'HTMLElement', 'HTMLCanvasElement', 'HTMLImageElement', 'HTMLInputElement', 'CustomEvent',
  'Event', 'Node', 'Element', 'NodeList', 'DOMParser', 'MutationObserver', 'ResizeObserver', 'IntersectionObserver',
  'BroadcastChannel', 'WebSocket', 'AbortController', 'AbortSignal', 'TextEncoder', 'TextDecoder',
  'indexedDB', 'IDBKeyRange', 'localStorage', 'sessionStorage', 'navigator', 'location', 'history', 'screen',
  'performance', 'crypto', 'btoa', 'atob', 'alert', 'confirm', 'prompt', 'getComputedStyle', 'matchMedia',
  'devicePixelRatio', 'innerWidth', 'innerHeight', 'scrollTo', 'open', 'close', 'self', 'globalThis', 'global',
  'process', 'module', 'exports', 'require', '__dirname', '__filename', 'arguments', 'undefined', 'NaN',
  'Infinity', 'caches', 'Response', 'Notification', 'ClipboardItem', 'CanvasRenderingContext2D', 'OffscreenCanvas',
  'Uint8Array', 'Uint8ClampedArray', 'Uint16Array', 'Uint32Array', 'Int8Array', 'Int16Array', 'Int32Array', 'Float32Array', 'Float64Array',
  'ArrayBuffer', 'DataView', 'Set', 'WeakRef', 'FinalizationRegistry', 'AudioContext', 'ImageData', 'Path2D',
  'FontFace', 'CSS', 'Option', 'ImageBitmap', 'createImageBitmap', 'reportError', 'addEventListener',
  'removeEventListener', 'postMessage', 'onmessage', 'fetch', 'XMLHttpRequest', 'Worker', 'SharedWorker',
  'MessageChannel', 'MessagePort', 'performance', 'Intl', 'Temporal', 'PointerEvent', 'MouseEvent', 'KeyboardEvent',
  'DragEvent', 'TouchEvent', 'WheelEvent', 'FocusEvent', 'InputEvent', 'UIEvent', 'StorageEvent',
  'Buffer', 'URLPattern', 'Iterator', 'ReadableStream', 'WritableStream', 'TransformStream',
]);

// Проверяем только исходники приложения. Оболочки сборки (packaging/)
// содержат сгенерированный код Capacitor/Electron и node_modules —
// туда не лезем, иначе проверка «падает» на чужом коде.
const SKIP_DIRS = new Set(['packaging', 'dist', 'site', 'node_modules']);
const files = [];
(function walkDir(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walkDir(f);
    else if (f.endsWith('.js') || f.endsWith('.mjs')) files.push(f);
  }
})(ROOT);

let bad = 0;

for (const file of files) {
  if (file.includes(`${path.sep}assets${path.sep}vendor${path.sep}`)) continue; // сторонняя библиотека, не исходник приложения
  if (file.includes(`${path.sep}scripts${path.sep}`)) continue;
  if (file.includes(`${path.sep}tests${path.sep}`)) continue;   // тесты живут в Node и сами себе хозяева
  const src = fs.readFileSync(file, 'utf8');
  let ast;
  try {
    ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module', locations: true, allowHashBang: true });
  } catch (e) {
    console.log(`\x1b[31m✗ синтаксис\x1b[0m ${path.relative(ROOT, file)}: ${e.message}`);
    bad++;
    continue;
  }

  const declared = new Set();
  const used = new Map(); // name → [line...]

  function declare(name, loc) { if (name) declared.add(name); }

  walk.simple(ast, {
    ImportDeclaration(n) {
      for (const s of n.specifiers) declare(s.local.name);
    },
    VariableDeclarator(n) {
      if (n.id.type === 'Identifier') declare(n.id.name);
      else collectPattern(n.id);
    },
    Function(n) {
      if (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression') declare(n.id?.name);
      for (const prm of n.params) collectPattern(prm);
    },
    ArrowFunctionExpression(n) { for (const prm of n.params) collectPattern(prm); },
    ClassDeclaration(n) { declare(n.id?.name); },
    ClassExpression(n) { declare(n.id?.name); },
    CatchClause(n) { if (n.param?.type === 'Identifier') declare(n.param.name); },
    Identifier(n) {
      if (n.__skip) return;
      used.set(n.name, [...(used.get(n.name) || []), n.loc.start.line]);
    },
    ExportNamedDeclaration(n) {
      // export { x as y } — x должен существовать
      for (const s of n.specifiers || []) {
        if (!n.source) used.set(s.local.name, [...(used.get(s.local.name) || []), s.loc.start.line]);
      }
    },
  });

  function collectPattern(p) {
    if (!p) return;
    if (p.type === 'Identifier') declare(p.name);
    else if (p.type === 'ObjectPattern') for (const pr of p.properties) collectPattern(pr.type === 'RestElement' ? pr.argument : pr.value);
    else if (p.type === 'ArrayPattern') for (const el of p.elements) collectPattern(el);
    else if (p.type === 'AssignmentPattern') collectPattern(p.left);
    else if (p.type === 'RestElement') collectPattern(p.argument);
  }

  // точечные имена свойств не считаем обращениями: acorn-walk отдаёт их как Identifier внутри MemberExpression.property
  // поэтому убираем "property"-позиции
  const props = new Set();
  walk.full(ast, (n) => {
    if (n.type === 'MemberExpression' && !n.computed && n.property.type === 'Identifier') props.add(n.property);
    if ((n.type === 'Property' || n.type === 'MethodDefinition' || n.type === 'PropertyDefinition') && n.key?.type === 'Identifier' && !n.computed) props.add(n.key);
    if (n.type === 'LabeledStatement' || n.type === 'BreakStatement' || n.type === 'ContinueStatement') { if (n.label) props.add(n.label); }
    if (n.type === 'ImportSpecifier' || n.type === 'ImportDefaultSpecifier' || n.type === 'ImportNamespaceSpecifier') props.add(n.local);
    if (n.type === 'ExportSpecifier') props.add(n.exported);
  });

  const missing = [];
  const seen = new Set();
  for (const [name, lines] of used) {
    if (declared.has(name) || GLOBALS.has(name) || seen.has(name)) continue;
    // был ли идентификатор только свойством?
    seen.add(name);
    // найдём реальные узлы
    let isPropOnly = true;
    walk.full(ast, (n) => {
      if (n.type === 'Identifier' && n.name === name && !props.has(n)) isPropOnly = false;
    });
    if (isPropOnly) continue;
    // объектный литерал: { key: value } — key не обращение; проверка выше это покрывает
    missing.push(`${name} (стр. ${[...new Set(lines)].slice(0, 4).join(', ')})`);
  }

  if (missing.length) {
    bad += missing.length;
    console.log(`\x1b[31m✗ ${path.relative(ROOT, file)}\x1b[0m`);
    for (const m of missing) console.log('    ' + m);
  }
}

console.log(bad ? `\nвсего неразрешённых имён: ${bad}` : '\n✓ все идентификаторы разрешены');
process.exitCode = bad ? 1 : 0;
