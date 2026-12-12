// ============================================================
// EmberKeeper · хеш-роутер и реестр разделов
// ============================================================

import { bus } from './store.js';

export const routes = new Map();

export function route(path, def) {
  routes.set(path, def);
}

export const Router = {
  current: null,
  params: {},
  go(path, params = {}, { replace = false } = {}) {
    const qs = new URLSearchParams(params).toString();
    const hash = '#/' + path + (qs ? '?' + qs : '');
    if (location.hash === hash) { this.render(); return; }
    if (replace) history.replaceState(null, '', hash);
    else location.hash = hash;
  },
  parse() {
    const raw = location.hash.replace(/^#\/?/, '') || 'home';
    const [path, qs] = raw.split('?');
    return { path: path || 'home', params: Object.fromEntries(new URLSearchParams(qs || '')) };
  },
  _cleaners: [],
  onLeave(fn) {
    if (typeof fn === 'function') this._cleaners.push(fn);
  },
  _leave() {
    const list = this._cleaners;
    this._cleaners = [];
    list.forEach(fn => { try { fn(); } catch (e) { console.warn(e); } });
  },
  start() {
    window.addEventListener('hashchange', () => this.render());
    this.render();
  },
  render() {
    const { path, params } = this.parse();
    const def = routes.get(path) || routes.get('home') || { render: () => {} };
    const prev = this.current;
    this._leave();
    this.current = path;
    this.params = params;
    bus.emit('route', { path, params, prev });
    try { def.render(params); }
    catch (e) { console.error('route render failed', e); bus.emit('route:error', e); }
  },
};
