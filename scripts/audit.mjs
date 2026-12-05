#!/usr/bin/env node
// ============================================================
// Статическая проверка связности модулей EmberKeeper.
//   node scripts/audit.mjs
// Ловит: импорт несуществующего имени, битые пути, дубли
// экспортов, обращения к несуществующим id в index.html,
// упоминания отсутствующих файлов ассетов.
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const problems = [];
const notes = [];

const read = (p) => fs.readFileSync(p, 'utf8');
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
// на Windows разделитель другой, а регистр может отличаться —
// ключи карты экспортов должны совпадать при любом варианте
const norm = (p) => path.resolve(p).split(path.sep).join('/').toLowerCase();

function walk(dir, filter, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.') ||
        e.name === 'packaging' || e.name === 'dist' || e.name === 'site') continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, filter, out);
    else if (filter(full)) out.push(full);
  }
  return out;
}

const jsFiles = [
  ...walk(path.join(ROOT, 'js'), (f) => f.endsWith('.js')),
  path.join(ROOT, 'sw.js'),
].filter(fs.existsSync);

// ---------- 1. собрать экспорты ----------
const exportsMap = new Map();
const importsMap = new Map();

for (const file of jsFiles) {
  const src = read(file);
  const exps = new Set();
  const res = new Set();

  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) exps.add(m[1]);
  for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const part of m[1].split(',')) {
      const t = part.trim();
      if (!t) continue;
      const as = t.split(/\s+as\s+/);
      exps.add((as[1] || as[0]).trim());
    }
  }
  for (const m of src.matchAll(/^export\s+\*\s+from\s+['"]([^'"]+)['"]/gm)) {
    notes.push(`${rel(file)}: re-export * from ${m[1]} (не проверяется)`);
  }
  if (/^export\s+default/m.test(src)) exps.add('default');

  exportsMap.set(norm(file), { exps, src });
  exportsMap.set(file, { exps, src });

  // импорты
  const list = [];
  for (const m of src.matchAll(/import\s+([^;]*?)\s+from\s+['"]([^'"]+)['"]/g)) {
    const clause = m[1].trim();
    const spec = m[2];
    const named = [];
    let defaultName = null;
    let ns = null;

    const braces = clause.match(/\{([^}]*)\}/);
    if (braces) {
      for (const part of braces[1].split(',')) {
        const t = part.trim();
        if (!t) continue;
        const as = t.split(/\s+as\s+/);
        named.push(as[0].trim());
      }
    }
    const pre = clause.replace(/\{[^}]*\}/, '').replace(/,/g, ' ').trim();
    if (pre.startsWith('* as')) ns = pre.slice(4).trim();
    else if (pre) defaultName = pre.split(/\s+/)[0].trim();

    list.push({ spec, named, defaultName, ns, raw: m[0] });
  }
  for (const m of src.matchAll(/import\s+['"]([^'"]+)['"]/g)) {
    if (!/^\s*import\s*['"]/.test(m[0])) continue;
    list.push({ spec: m[1], named: [], defaultName: null, ns: null, raw: m[0], bare: true });
  }
  importsMap.set(file, list);
}

// ---------- 2. сверить импорты с экспортами ----------
const resolved = new Map();
function resolveSpec(from, spec) {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(from), spec);
  for (const cand of [base, base + '.js', path.join(base, 'index.js'), base.replace(/\.js$/, '') + '.js']) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
  }
  return null;
}

for (const [file, list] of importsMap) {
  for (const imp of list) {
    if (!imp.spec.startsWith('.')) continue;
    const target = resolveSpec(file, imp.spec);
    if (!target) {
      problems.push(`✗ ${rel(file)}: не найден модуль «${imp.spec}»`);
      continue;
    }
    if (!exportsMap.has(target)) continue; // html или не-js — пропускаем
    if (imp.bare) continue;
    const { exps } = exportsMap.get(target);
    for (const name of imp.named) {
      if (!exps.has(name)) {
        problems.push(`✗ ${rel(file)}: «${name}» не экспортируется из ${rel(target)}`);
      }
    }
    if (imp.defaultName && !exps.has('default')) {
      problems.push(`✗ ${rel(file)}: default-импорт, но ${rel(target)} не имеет export default`);
    }
    resolved.set(rel(file) + ' → ' + rel(target), true);
  }
}

// ---------- 3. неиспользуемые импорты (мягко) ----------
for (const [file, list] of importsMap) {
  const src = read(file);
  for (const imp of list) {
    for (const name of imp.named) {
      const body = src.replace(imp.raw, '');
      const re = new RegExp(`\\b${name.replace(/[$]/g, '\\$')}\\b`);
      if (!re.test(body)) notes.push(`· ${rel(file)}: импорт «${name}» не используется`);
    }
  }
}

// ---------- 4. index.html ↔ файлы ----------
const html = read(path.join(ROOT, 'index.html'));
const appHtml = fs.existsSync(path.join(ROOT, 'app.html')) ? read(path.join(ROOT, 'app.html')) : '';
// символы иконок есть в двух оболочках: у мастера и у игрока
const appSymbols = new Set([...appHtml.matchAll(/<symbol[^>]*id="([^"]+)"/g)].map((m) => m[1]));
const isPlayerApp = (file) => /player-app\.js$/.test(file);
for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
  const p = m[1];
  if (/^(https?:|data:|#|mailto:)/.test(p)) continue;
  const full = path.join(ROOT, p.replace(/^\.\//, '').split(/[?#]/)[0]);
  if (!fs.existsSync(full)) problems.push(`✗ index.html ссылается на отсутствующий файл: ${p}`);
}

// иконки спрайта: использующиеся #i-xxx должны быть объявлены
const declared = new Set([...html.matchAll(/<symbol[^>]*id="([^"]+)"/g)].map(m => m[1]));
for (const [file, { src }] of exportsMap) {
  for (const m of src.matchAll(/icon\(['"]([a-z0-9-]+)['"]/g)) {
    const set = isPlayerApp(file) ? appSymbols : declared;
    if (!set.has('i-' + m[1])) {
      problems.push(`✗ ${rel(file)}: иконка «${m[1]}» отсутствует в ${isPlayerApp(file) ? 'app.html' : 'index.html'}`);
    }
  }
}

// ---------- 5. ассеты, упомянутые в коде ----------
for (const [file, { src }] of exportsMap) {
  for (const m of src.matchAll(/['"](assets\/[^'"]+\.(?:png|jpe?g|svg|webp|ttf|ogg|mp3))['"]/g)) {
    const full = path.join(ROOT, m[1]);
    if (!fs.existsSync(full)) problems.push(`✗ ${rel(file)}: нет ассета ${m[1]}`);
  }
}

// ---------- 6. window.EmberKeeper / __emberModel контракт ----------
const main = exportsMap.get(path.join(ROOT, 'js/main.js'))?.src || '';
const modelKeys = [...main.matchAll(/__emberModel\s*=\s*\{([\s\S]*?)\n\};/g)]
  .flatMap(m => [...m[1].matchAll(/([A-Za-z_$][\w$]*)\s*[,:]/g)].map(x => x[1]));
if (modelKeys.length) notes.push(`· __emberModel: ${modelKeys.join(', ')}`);
for (const [file, { src }] of exportsMap) {
  for (const m of src.matchAll(/__emberModel\.([A-Za-z_$][\w$]*)/g)) {
    if (modelKeys.length && !modelKeys.includes(m[1])) {
      problems.push(`✗ ${rel(file)}: __emberModel.${m[1]} не определён в main.js`);
    }
  }
  for (const m of src.matchAll(/EmberKeeper\.([A-Za-z_$][\w$]*)/g)) {
    if (!new RegExp(`\\b${m[1]}\\b`).test(main)) notes.push(`· ${rel(file)}: EmberKeeper.${m[1]} — нет в main.js (проверьте)`);
  }
}

// ---------- 7. классы разметки против CSS ----------
const cssText = ['css/app.css', 'css/views.css']
  .map((f) => path.join(ROOT, f))
  .filter(fs.existsSync)
  .map((f) => read(f))
  .join('\n');
const cssDefined = new Set([...cssText.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]));
const usedClasses = new Map();
const addClass = (c, where) => {
  if (!/^[a-zA-Z][\w-]*$/.test(c)) return;         // отбрасываем «===», «?», «||»
  if (!usedClasses.has(c)) usedClasses.set(c, new Set());
  usedClasses.get(c).add(where);
};
for (const [file, { src }] of exportsMap) {
  const where = rel(file);
  for (const m of src.matchAll(/class:\s*['"`]([^'"`$]+)['"`]/g)) for (const c of m[1].split(/\s+/)) addClass(c, where);
  for (const m of src.matchAll(/class="([^"$]+)"/g)) for (const c of m[1].split(/\s+/)) addClass(c, where);
  for (const m of src.matchAll(/classList\.(?:add|remove|toggle)\(([^)]*)\)/g)) {
    // берём только одиночные строковые литералы: add('x'), toggle('y', bool)
    for (const q of m[1].matchAll(/(?:^|,)\s*['"]([\w-]+)['"]/g)) addClass(q[1], where);
  }
}
for (const f of ['index.html', 'player.html', 'app.html']) {
  if (!fs.existsSync(path.join(ROOT, f))) continue;
  const src = read(path.join(ROOT, f));
  for (const m of src.matchAll(/class="([^"$]+)"/g)) for (const c of m[1].split(/\s+/)) addClass(c, f);
  for (const m of src.matchAll(/classList\.(?:add|remove|toggle)\(([^)]*)\)/g)) {
    for (const q of m[1].matchAll(/(?:^|,)\s*['"]([\w-]+)['"]/g)) addClass(q[1], f);
  }
}
// классы, которым стили не нужны (строятся инлайново или это имена утилит ядра)
const CSS_OK = new Set(['prop-pick', 'note']); // стили заданы инлайново
// стили приложения игрока живут в css/player-app.css
const paCssPath = path.join(ROOT, 'css/player-app.css');
const paCss = fs.existsSync(paCssPath) ? read(paCssPath) : '';
const paDefined = new Set([...paCss.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]));
const isOnlyPlayer = ([c]) => {
  const where = [...usedClasses.get(c)];
  return where.length && where.every((w) => /player-app\.js$|app\.html$/.test(w));
};
const unstyled = [...usedClasses].filter(([c]) => {
  if (isOnlyPlayer([c]) && paDefined.has(c)) return false;
  return !cssDefined.has(c) && !CSS_OK.has(c);
});
if (unstyled.length) {
  problems.push(`✗ классы без стилей (${unstyled.length}): ` + unstyled.map(([c, w]) => `${c} (${[...w][0]})`).join(', '));
} else {
  notes.push(`· разметка: ${usedClasses.size} классов, все описаны в CSS`);
}

// ---------- 8. маршруты: все переходы ведут на смонтированные разделы ----------
const mounted = new Set([...main.matchAll(/mount\(['"]([\w-]+)['"]/g)].map((m) => m[1]));
if (mounted.size) {
  const targets = new Set();
  for (const [, { src }] of exportsMap) {
    for (const m of src.matchAll(/(?:Router\.go|navigate)\s*\(\s*['"]([\w-]+)['"]/g)) targets.add(m[1]);
  }
  const dead = [...targets].filter((t) => !mounted.has(t));
  if (dead.length) problems.push('✗ переходы на несмонтированные разделы: ' + dead.join(', '));
  else notes.push(`· маршруты: ${mounted.size} смонтировано, ${targets.size} переходов — все живые`);
}

// ---------- 9. доступность: кнопки-иконки без подписи ----------
const a11y = [];
for (const [file, { src }] of exportsMap) {
  // el('button', { ... icon('x') ... }) без title/aria-label/текста
  for (const m of src.matchAll(/el\('button',\s*\{([\s\S]{0,400}?)\}\)?/g)) {
    const attrs = m[1];
    const hasLabel = /aria-label|title\s*:/.test(attrs);
    const hasText = /,\s*['"][^'"]{2,}['"]/.test(m[0]);
    const iconOnly = /icon\(/.test(attrs) || /btn\([^)]*iconOnly/.test(m[0]);
    if (iconOnly && !hasLabel && !hasText) a11y.push(`${rel(file)}: кнопка-иконка без подписи`);
  }
}
if (a11y.length) notes.push(`· доступность: ${a11y.length} кнопок без подписи (не критично)`);

// ---------- 10. ловушки DOM: пустые классы и т.п. ----------
for (const [file, { src }] of exportsMap) {
  const lines = src.split('\n');
  lines.forEach((line, i) => {
    if (/classList\.(add|remove|toggle)\([^)]*\?\s*'[^']*'\s*:\s*''/.test(line)) {
      problems.push(`✗ ${rel(file)}:${i + 1}: classList с возможной пустой строкой (бросает исключение)`);
    }
    if (/classList\.add\(\s*''\s*\)/.test(line)) {
      problems.push(`✗ ${rel(file)}:${i + 1}: classList.add('')`);
    }
  });
}

// ---------- вывод ----------
console.log(`модулей: ${jsFiles.length}`);
console.log(`связей: ${resolved.size}`);
if (notes.length) {
  console.log('\nзамечания:');
  for (const n of notes) console.log('  ' + n);
}
if (problems.length) {
  console.log(`\nпроблемы (${problems.length}):`);
  for (const p of problems) console.log('  ' + p);
  process.exitCode = 1;
} else {
  console.log('\n✓ импорты согласованы');
}
