#!/usr/bin/env node
// Импорт подготовленного JSON-шаблона. Не скачивает страницы и не обходит защиты.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { cleanArticleText } from '../js/core/library-clean.js';

const fail = message => { throw new Error(message); };
function string(value, label, optional = false) {
  if (optional && value == null) return '';
  if (typeof value !== 'string' || (!optional && !value.trim())) fail(`${label}: требуется непустая строка`);
  return value;
}

export function normalizeClassTemplate(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) fail('Класс должен быть объектом');
  const n = string(record.name, 'name').trim();
  const e = string(record.originalName, 'originalName', true);
  const h = cleanArticleText(string(record.description, 'description'));
  if (!h) fail(`${n}: description не содержит текста статьи`);
  if (!Array.isArray(record.progression) || record.progression.length < 2 || record.progression.some(r => !Array.isArray(r) || r.some(c => typeof c !== 'string'))) fail(`${n}: progression — массив строковых строк таблицы`);
  if (!Array.isArray(record.sections)) fail(`${n}: sections — массив разделов`);
  const subs = record.sections.map((item, i) => ({ n: string(item?.name, `${n}: sections[${i}].name`).trim(), h: cleanArticleText(string(item?.text, `${n}: sections[${i}].text`)) }));
  if (subs.some(x => !x.h)) fail(`${n}: раздел не содержит текста статьи`);
  if (new Set(subs.map(x => x.n)).size !== subs.length) fail(`${n}: одинаковые имена разделов`);
  const source = string(record.source, 'source', true);
  const options = record.options == null ? [] : record.options;
  if (!Array.isArray(options)) fail(`${n}: options — массив вкладок`);
  const normalizedOptions = options.map((o, i) => {
    const name = string(o?.name, `${n}: options[${i}].name`).trim();
    if (o.kind !== 'table' && o.kind !== 'options') fail(`${n}: options[${i}].kind — table или options`);
    if (!Array.isArray(o.items) || !o.items.length) fail(`${n}: options[${i}].items — непустой массив`);
    const items = o.items.map((item, j) => ({ n: string(item?.name, `${name}: items[${j}].name`), h: cleanArticleText(string(item?.text, `${name}: items[${j}].text`)) }));
    if (items.some(item => !item.h)) fail(`${name}: пустой текст`);
    const columns = o.kind === 'table' ? o.columns : undefined;
    if (o.kind === 'table' && (!Array.isArray(columns) || columns.length !== 2 || columns.some(x => typeof x !== 'string' || !x.trim()))) fail(`${name}: columns — два заголовка таблицы`);
    return { name, kind: o.kind, ...(columns ? { columns } : {}), items };
  });
  return { n, e, s: '', h, p: source ? [`Источник: ${source}`] : [], tb: record.progression, subs, ...(normalizedOptions.length ? { options: normalizedOptions } : {}) };
}

export function mergeClassTemplate(library, input) {
  if (!input || input.schemaVersion !== 1) fail('Поддерживается только schemaVersion: 1');
  if (!['2014', '2024'].includes(input.edition)) fail('edition должна быть 2014 или 2024');
  if (!Array.isArray(input.classes) || !input.classes.length) fail('classes должен быть непустым массивом');
  const classes = input.classes.map(normalizeClassTemplate);
  if (new Set(classes.map(x => x.n)).size !== classes.length) fail('В шаблоне есть повторяющиеся классы');
  if (!Array.isArray(library?.editions?.[input.edition]?.classes)) fail('В библиотеке нет выбранной редакции');
  const out = structuredClone(library);
  const list = out.editions[input.edition].classes;
  for (const item of classes) {
    const i = list.findIndex(x => x.n === item.n);
    if (i < 0) list.push(item); else list[i] = item;
  }
  return out;
}

function main() {
  const args = process.argv.slice(2);
  const read = k => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1]; };
  const input = read('--input'), library = read('--library'), output = read('--output');
  if (!input || !library || !output || path.resolve(output) === path.resolve(library)) fail('Использование: node scripts/import-class-template.mjs --input template.json --library data/library.json --output новая-библиотека.json (output должен отличаться от library)');
  const result = mergeClassTemplate(JSON.parse(fs.readFileSync(library, 'utf8')), JSON.parse(fs.readFileSync(input, 'utf8')));
  const tmp = path.resolve(output) + `.tmp-${process.pid}`;
  try { fs.writeFileSync(tmp, JSON.stringify(result)); fs.renameSync(tmp, output); }
  finally { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); }
  console.log(`Библиотека записана: ${output}. Проверьте её перед заменой оригинала.`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { main(); } catch (e) { console.error('Ошибка импорта:', e.message); process.exitCode = 1; }
}
