// WWDC · стена (wall.js): правила сборки листов из базы. Чистая функция — без DOM и без Supabase.
// На входе — связанный каталог (как loadCatalog в app.js), на выходе — листы с текстом.
import { t, rz, rm, rsurf, txp } from './i18n.js';   // 0.47; 0.51 — справочники

export const FN_ORDER = ['RW','WW','DA','QDE','QDI','GL','CL','APC','PW','DEC','PREP','CLN','DRS','PROT','POL','MF','ODR'];

// Цвет плашек кода — как на стене 09.12 (решение о цвете — перед сезоном).
// DEC, PROT, POL, ODR на стене не было — кандидаты из «Передачи», вопрос 5, вариант (1).
export const FN_COLOR = {
  RW:'#FFF200', WW:'#3FE0E0', DA:'#FF7AD1', QDE:'#6CF56C', QDI:'#D4C000', GL:'#6CCACA', CL:'#B8B8B8',
  PW:'#9CCBFF', APC:'#FFB352', CLN:'#CDB0FF', DRS:'#DDBB94', PREP:'#FF9A9A', MF:'#E2E2E2',
  DEC:'#A8B880', PROT:'#8F9BFF', POL:'#B0F0D0', ODR:'#C8E68A'
};

// Функции-задачи: строка подписана задачей («Без смывания: 1:200»).
// Остальные (APC, CLN, DRS, MF) — по месту: строка подписана зоной («Салон, багажник: 1:20 … 1:5»).
const TASK = {
  RW:'без смывания', WW:'безводная', DA:'помощь при сушке', QDE:'квик-детейлер', QDI:'квик-детейлер салона',
  GL:'стекло', CL:'лубрикант для глины', PW:'предмойка', DEC:'деконтаминация',
  PREP:'подготовка перед покрытием', POL:'полировка', PROT:'защита', ODR:'запахи'
};

// Лист средства — по функциям его ОСНОВНЫХ строк, первый подходящий.
export const SHEETS = [
  { key:'wash',  title:'Мойка без воды и без смывания', fns:['RW','WW'] },
  { key:'clean', title:'Очистка',                       fns:['PW','APC','CLN'] },
  { key:'other', title:'Защита и прочее',               fns:null }
];

export const ALWAYS = 'Всё — не на горячее, не на солнце, не давать высохнуть';

const r1 = n => n === 0 ? t('без разбавления') : '1:' + n;
const idx = (a, v) => { const i = a.indexOf(v); return i < 0 ? 999 : i; };
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
export const shortName = n => n.replace(/\s*\([^)]*\)/g, '').trim();   // «Koch MZR (Mehrzweckreiniger)» → «Koch MZR»

export function ratioOf(a) {                          // от слабой к крепкой
  if (a.ratio_note) return txp(a, 'ratio_note');   // 0.52
  const w = a.ratio_weak, s = a.ratio_strong;
  if (w == null && s == null) return a.is_rtu ? t('без разбавления') : null;
  if (w == null || s == null || w === s) return r1(w ?? s);
  return r1(w) + ' … ' + r1(s);
}

// острота 3 (крайний случай; до 0.21 — «замена») на стену не идёт
const dilutes = a => a.strength !== 3 && (a.ratio_note || a.ratio_weak > 0 || a.ratio_strong > 0);

// На стене: средство на полке (в наличии) и есть что разводить — хоть одна строка с пропорцией.
export function wallProducts(list, { shelfOnly = true } = {}) {
  return list.filter(p => !p.archived_at && (!shelfOnly || p.onShelf) && p.apps.some(dilutes));
}

function linesOf(p, zoneOrder) {
  // 1) строки применения (без остроты 3) → место × материал; пропорции одного материала
  //    у разных функций сливаются в один диапазон (MZR: APC 1:50…1:5 и CLN 1:20…1:5 → 1:50 … 1:5)
  const groups = new Map();                          // ключ — задача или зона
  for (const a of p.apps) {
    if (a.strength === 3) continue;
    if (!ratioOf(a)) continue;
    const z = a.surface?.zone?.name || '';
    const task = TASK[a.function_code] && t(TASK[a.function_code]);
    const key = task || z;
    if (!groups.has(key)) groups.set(key, {
      label: task || (z === 'Инвентарь' ? '' : rz(z).toLowerCase()), byMat: z === 'Инвентарь',
      order: task ? idx(FN_ORDER, a.function_code) : 100 + idx(zoneOrder, z), mats: new Map() });
    const g = groups.get(key);
    const m = a.surface?.material?.name || '';
    if (!g.mats.has(m)) g.mats.set(m, { w: null, s: null, notes: [], rtu: false });
    const M = g.mats.get(m);
    if (a.ratio_note) { const rn = txp(a, 'ratio_note'); if (!M.notes.includes(rn)) M.notes.push(rn); }   // 0.52
    else if (a.ratio_weak == null && a.ratio_strong == null) M.rtu = true;
    else {
      const w = a.ratio_weak ?? a.ratio_strong, s = a.ratio_strong ?? a.ratio_weak;
      M.w = M.w == null ? w : Math.max(M.w, w);
      M.s = M.s == null ? s : Math.min(M.s, s);
    }
  }
  // 2) у материалов зоны разные пропорции — зона делится: «Салон (кожа): 1:5 … 1:1».
  //    В общий диапазон не сливаем: алькантара 1:10 спряталась бы в «1:10 … без разбавления».
  const parts = [];
  for (const g of groups.values()) {
    const byRatio = new Map();
    for (const [m, M] of g.mats) {
      const nums = M.w == null ? null : ratioOf({ ratio_weak: M.w, ratio_strong: M.s });
      const r = [...M.notes, nums, M.rtu && !nums && !M.notes.length ? t('без разбавления') : null].filter(Boolean).join('; ');
      if (!byRatio.has(r)) byRatio.set(r, []);
      if (m) byRatio.get(r).push(rm(m));
    }
    const split = byRatio.size > 1 || g.byMat;
    let i = 0;
    for (const [ratio, mats] of byRatio) {
      const label = !split ? g.label : g.byMat ? mats.join(', ') : `${g.label} (${mats.join(', ')})`;
      parts.push({ label, ratio, order: g.order + (i++) / 100 });
    }
  }
  // 3) одинаковая пропорция — одна строка: «Предмойка, проёмы дверей, колёса: 1:30 … 1:5»
  const out = new Map();
  for (const x of parts.sort((a, b) => a.order - b.order)) {
    if (!out.has(x.ratio)) out.set(x.ratio, { labels: [], ratio: x.ratio, order: x.order });
    out.get(x.ratio).labels.push(x.label);
  }
  return [...out.values()].sort((a, b) => a.order - b.order)
    .map(x => ({ label: cap(x.labels.join(', ')), ratio: x.ratio }));
}

const targetOf = r => r.surface ? rsurf(r.surface.zone?.name, r.surface.material?.name) : rm(r.material?.name || '');

export function buildWall(db, opts = {}) {
  const shelfOnly = opts.shelfOnly ?? true;
  const zoneOrder = db.zoneOrder || [];
  const sheets = SHEETS.map(s => ({ ...s, title: t(s.title), items: [] }));
  for (const p of wallProducts(db.list, { shelfOnly })) {
    const main = new Set(p.apps.filter(a => a.role === 'основной').map(a => a.function_code));
    const sh = sheets.find(s => !s.fns || s.fns.some(f => main.has(f)));
    sh.items.push({ product: p, name: shortName(p.name), codes: p.codes, lines: linesOf(p, zoneOrder) });
  }
  for (const s of sheets) {
    s.items.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    s.changed = maxDate(s.items.map(i => i.product.changed_on));
  }

  // «Нельзя»: со ВСЕХ средств полки, RTU тоже. Цель → средства.
  const pool = db.list.filter(p => !p.archived_at && (!shelfOnly || p.onShelf));
  const targets = new Map(), careful = new Map();
  for (const p of pool) for (const r of p.restr) {
    const tg = targetOf(r);
    const rn = r.note ? txp(r, 'note') : '';          // 0.52: пояснение — по-английски, если есть
    if (r.kind === 'осторожно') {
      const lim = r.max_strength && !(r.note || '').includes('1:' + r.max_strength) ? t('не крепче 1:{n}', { n: r.max_strength }) : '';
      const tail = [rn, lim].filter(Boolean).join(', ');
      const k = tg + '|' + tail;
      if (!careful.has(k)) careful.set(k, { target: cap(tg || rn), prods: [], tail: tg ? tail : '' });
      careful.get(k).prods.push(shortName(p.name));
      continue;
    }
    const key = tg || rn;
    if (!targets.has(key)) targets.set(key, { target: key, prods: [] });
    const nm = shortName(p.name) + (tg && rn ? ` (${rn})` : '');
    if (!targets.get(key).prods.includes(nm)) targets.get(key).prods.push(nm);
  }
  // цели с одинаковым набором средств — в одну строку; поверхности одной зоны — через запятую
  const bySet = new Map();
  for (const T of targets.values()) {
    const k = [...T.prods].sort().join('|');
    if (!bySet.has(k)) bySet.set(k, { targets: [], prods: T.prods });
    bySet.get(k).targets.push(T.target);
  }
  const no = [...bySet.values()].map(x => ({ target: joinTargets(x.targets), prods: x.prods }));
  no.sort((a, b) => b.prods.length - a.prods.length || a.target.localeCompare(b.target, 'ru'));
  const noSheet = {
    key: 'no', title: t('Нельзя'),
    no: no.map(x => ({ target: x.target, prods: x.prods.join(', ') })),
    careful: [...careful.values()].map(c => ({ target: c.target, text: c.prods.join(', ') + (c.tail ? ' — ' + c.tail : '') })),
    always: t(ALWAYS),
    changed: maxDate(pool.filter(p => p.restr.length).map(p => p.changed_on))
  };
  return [...sheets.filter(s => s.items.length), noSheet];
}

function joinTargets(ts) {           // «Салон: ткань», «Салон: ковролин» → «Салон: ткань, ковролин»
  const zones = new Map(), rest = [];
  for (const x of ts) {
    const m = x.match(/^([^:]+): (.+)$/);
    if (m) { if (!zones.has(m[1])) zones.set(m[1], []); zones.get(m[1]).push(m[2]); }
    else rest.push(x);
  }
  return cap([...[...zones].map(([z, ms]) => `${z.toLowerCase()}: ${ms.join(', ')}`), ...rest].join('; '));
}

function maxDate(ds) {
  const v = ds.filter(Boolean).sort();
  return v.length ? v[v.length - 1] : null;
}
