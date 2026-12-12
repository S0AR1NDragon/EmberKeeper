// Быстрые настройки хранятся в кампании, не заменяя правила заклинаний.
export const BUILTIN_SPELLS = [
  {id:'magic-missile', name:'Волшебная стрела', mode:'target', effect:'force', check:'automatic', range:120, projectile:'yes', missiles:3, description:'Три дротика, +1 за уровень ячейки выше первого. Каждый наносит 1к4 + 1 силового урона; распределение и урон подтверждает мастер.'},
  {id:'fireball',name:'Огненный шар',mode:'area',shape:'sphere',size:20,effect:'fire',range:150,check:'save',pass:'half',projectile:'yes',description:'Сфера радиусом 20 футов; спасбросок Ловкости, 8к6 огнём или половина при успехе.'},
  {id:'lightning-bolt',name:'Молния',mode:'area',shape:'line',size:100,width:5,effect:'lightning',range:100,check:'save',pass:'half',projectile:'no',description:'Линия 100 × 5 футов; спасбросок Ловкости, 8к6 электричеством или половина при успехе.'},
  {id:'burning-hands',name:'Огненные ладони',mode:'area',shape:'cone',size:15,effect:'fire',range:15,check:'save',pass:'half',projectile:'no',description:'Конус 15 футов; спасбросок Ловкости, 3к6 огнём или половина при успехе.'},
  {id:'fire-bolt',name:'Огненный снаряд',mode:'target',effect:'fire',range:120,check:'attack',projectile:'yes',description:'Дальнобойная атака заклинанием; урон зависит от уровня персонажа.'},
  {id:'ray-of-frost',name:'Луч холода',mode:'target',effect:'cold',range:60,check:'attack',projectile:'yes',description:'Дальнобойная атака заклинанием; урон и замедление мастер определяет отдельно.'},
];
export function spellSettings(s={}) {
  return {name:String(s.name||'').slice(0,100),mode:s.mode==='area'?'area':'target',shape:['sphere','cylinder','emanation','cube','cone','line'].includes(s.shape)?s.shape:'sphere',size:Number(s.size)||20,width:Number(s.width)||5,effect:String(s.effect||'fire'),range:Number(s.range)||0,check:['attack','save','automatic'].includes(s.check)?s.check:'save',pass:['half','none','full'].includes(s.pass)?s.pass:'half',projectile:['auto','yes','no'].includes(s.projectile)?s.projectile:'auto',missiles:s.missiles?Math.max(3,Math.min(20,Math.trunc(Number(s.missiles)||3))):0,splash:!!s.splash,lingering:!!s.lingering,boundary:s.boundary!==false,damage:Number.isInteger(s.damage)&&s.damage>=0&&s.damage<=99999?s.damage:null,description:String(s.description||'').slice(0,500)};
}
