// WWDC · «Докупить» и заказы (buy.js, 0.43; 0.45 — строки в общий заказ, баннер идущих сборов): «Гараж › Докупить» (#/buy), заказ (#/buy/o/<id>). Нужен 33_orders.sql.
// Решено с пользователем 20.12 (21:40–22:05):
//   * три слоя: ПОЛКА — что есть; «ДОКУПИТЬ» — что купить; ГАЛОЧКИ — что идёт в ближайший заказ;
//   * список собирается сам (не копия — смотрит на полку): с полки «закончилось», «заканчивается»,
//     «хочу попробовать»; инструменты «хочу»; плюс руками любое средство / инструмент базы (to_buy);
//   * две части: «Нужно» (закончилось, заканчивается, руками) и «Хочу» (хочу попробовать, инструменты — свёрнуто);
//     галочка «в заказ» запоминается; по умолчанию «Нужно» — да, но «заканчивается» при 2+ упаковках — нет;
//     «Хочу» — нет. Отдельной «не сейчас» нет — её роль у снятой галочки;
//   * цены — только из базы: «есть» или не отмечено; объём не задан — упаковка с самым дешёвым литром;
//     без цены — блок «цены нет» (карточка, сайт производителя); цена старше полугода — выделена;
//   * раскладки: дешевле всего / меньше магазинов / бесплатная доставка (только порог магазина —
//     стоимость доставки не хранится, бывает разной);
//   * «Собрать заказы» — черновик на магазин (в уже открытый черновик того же магазина — дописывается),
//     строки со снимком цены; черновик → заказан → получен; строка в открытом заказе в раскладки не идёт;
//   * «получен» полку не трогает; ручная строка закрывается сама (база, триггер); у строк заказа —
//     «снова есть» в один тап.
// Решено Claude по умолчанию: строка «Докупить» = средство (все объёмы полки сводятся) или инструмент;
// «закончилось» не попадает, если другой объём того же средства в наличии и не «заканчивается»;
// «меньше магазинов» и «бесплатная доставка» — перебор наборов магазинов (их немного), в каждом наборе
// строка идёт в самый дешёвый магазин набора; «бесплатная доставка» — меньше всего магазинов, где сумма
// ниже порога (порог не указан — считается «платно»), при равенстве — дешевле; «снова есть» — на полку
// тот объём, что в заказе (есть строка — штук прибавится, нет — заведётся), «заканчивается» у средства
// снимается; у инструмента — «есть»; отметки к строкам, которые ушли с полки, убираются сами.
import { volText } from './kb.js';
import { volKey } from './shelf.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const norm = s => String(s ?? '').toLowerCase().replace(/ё/g, 'е');
const eur = n => n == null ? '' : Number(n).toFixed(2).replace('.', ',') + ' €';
const ruDate = d => { if (!d) return ''; const x = new Date(d); return isNaN(x) ? '' : x.toLocaleDateString('ru-RU', { timeZone: 'Europe/Riga' }); };
const today = () => { const x = new Date(); return new Date(x.getTime() - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const OLD_DAYS = 183;
const isOld = d => d && (Date.now() - new Date(d).getTime()) / 864e5 > OLD_DAYS;
const NEED = ['закончилось', 'заканчивается'];
const OPEN = ['черновик', 'заказан'];
const LAYOUTS = [['cheap', 'Дешевле всего'], ['few', 'Меньше магазинов'], ['free', 'Бесплатная доставка']];

const ctx = { sb: null, all: null, uid: '', db: () => null, reloadShelf: async () => {}, go: h => { location.hash = h; } };
export function setBuyCtx(c) { Object.assign(ctx, c); }

// ---------------------------------------------------------------- несохранённое
let dirty = () => false;
export function buyCanLeave() {
  if (!dirty()) return true;
  if (!confirm('Правка не сохранена. Уйти и потерять её?')) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

let flash = '';
const ss = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch {} return null; };

// ---------------------------------------------------------------- данные
async function load() {
  const db = ctx.db();
  const soft = p => p.catch(() => null);
  const [eqs, myEq, prices, sups, tb, orders, olines, gords, glines] = await Promise.all([
    ctx.all('equipment', 'id, name, kind, brand_id, url, archived_at'),
    ctx.all('my_equipment', '*', q => q.eq('owner_id', ctx.uid)),
    ctx.all('prices'), ctx.all('suppliers'),
    soft(ctx.all('to_buy')), ctx.all('orders'), ctx.all('order_lines'),
    soft(ctx.all('group_orders')), soft(ctx.all('group_order_lines'))   // 0.45: общий заказ (нет 35 — без него)
  ]);
  const has33 = !!tb;
  const eqById = new Map(eqs.map(e => [e.id, e]));
  const myEqById = new Map(myEq.map(m => [m.equipment_id, m]));
  const supById = new Map(sups.map(s => [s.id, s]));
  const brandById = new Map((db.brands || []).map(b => [b.id, b]));
  const prodById = new Map(db.list.map(p => [p.id, p]));
  const keyOf = r => r.product_id ? 'p' + r.product_id : 'e' + r.equipment_id;
  const tbByKey = new Map((tb || []).map(r => [keyOf(r), r]));
  const pricesByKey = new Map();
  for (const r of prices) { const k = keyOf(r); if (!pricesByKey.has(k)) pricesByKey.set(k, []); pricesByKey.get(k).push(r); }
  // заказы
  const ordById = new Map(orders.map(o => [o.id, Object.assign(o, { lines: [], sup: supById.get(o.supplier_id) || null })]));
  for (const l of olines) { const o = ordById.get(l.order_id); if (o) o.lines.push(l); }
  const openByKey = new Map();
  for (const o of ordById.values()) if (OPEN.includes(o.status)) for (const l of o.lines) openByKey.set(keyOf(l), o);
  // 0.45: моя строка в общем заказе (сбор / заказан) — тоже «уже в заказе»; идущие сборы — для кнопки «в общий заказ»
  const groups = (gords || []).map(g => ({ ...g, group: true, sup: supById.get(g.supplier_id) || null }));
  const gById = new Map(groups.map(g => [g.id, g]));
  for (const l of glines || []) {
    const g = gById.get(l.order_id);
    if (g && l.owner_id === ctx.uid && g.status !== 'получен' && !openByKey.has(keyOf(l))) openByKey.set(keyOf(l), g);
  }
  const openGroups = groups.filter(g => g.status === 'сбор').sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const item = k => k[0] === 'p' ? prodById.get(+k.slice(1)) : eqById.get(+k.slice(1));
  const itemHref = k => k[0] === 'p' ? '#/p/' + (item(k)?.code || '') : '#/eq/' + k.slice(1);

  // строки «Докупить»
  const lines = new Map();
  const put = (k, reason, extra = {}) => lines.set(k, { k, reason, ...extra });
  for (const p of db.list) {
    const rows = p.mine || []; if (!rows.length) continue;
    const inSt = rows.filter(s => s.status === 'в наличии' && s.qty > 0);
    const reason = inSt.some(s => s.running_low) ? 'заканчивается'
      : !inSt.length && rows.some(s => s.status === 'закончилось') ? 'закончилось'
      : !inSt.length && rows.some(s => s.status === 'хочу попробовать') ? 'хочу попробовать' : null;
    if (reason) put('p' + p.id, reason, { pack: inSt.reduce((n, s) => n + s.qty, 0),
      shelfText: inSt.map(s => `${s.qty} × ${s.volume || 'объём не указан'}`).join(', ') });
  }
  for (const m of myEq) if (m.state === 'хочу' && eqById.has(m.equipment_id)) put('e' + m.equipment_id, 'хочу');
  const stale = [];
  for (const r of tb || []) {
    const k = keyOf(r);
    if (!item(k)) continue;
    if (r.manual) { if (!lines.has(k)) put(k, null); }
    else if (!lines.has(k)) stale.push(r.id);
  }
  if (stale.length) await ctx.sb.from('to_buy').delete().in('id', stale);   // отметка к строке, которой на полке больше нет
  for (const L of lines.values()) {
    const it = item(L.k), t = tbByKey.get(L.k);
    Object.assign(L, {
      kind: L.k[0], id: +L.k.slice(1), it, name: it.name, href: itemHref(L.k), tb: t && !stale.includes(t.id) ? t : null,
      manual: !!t?.manual, archived: !!it.archived_at, open: openByKey.get(L.k) || null,
    });
    L.part = L.manual || NEED.includes(L.reason) ? 'need' : 'want';
    L.defPick = L.part === 'need' && !(L.reason === 'заканчивается' && L.pack >= 2);
    L.pick = L.tb?.pick ?? L.defPick;
    L.qty = L.tb?.qty || 1;
    L.vol = L.tb?.volume_ml || null;
    L.note = L.tb?.note || '';
    // цены: «нет вообще» и «нет сейчас» — не в счёт; объём задан — только он
    const all = (pricesByKey.get(L.k) || []).filter(r => !supById.get(r.supplier_id)?.archived_at);
    L.vols = [...new Set(all.filter(r => r.volume_ml != null && r.stock !== 'нет вообще').map(r => r.volume_ml))].sort((a, b) => a - b);
    L.unit = all.find(r => r.unit)?.unit || (L.kind === 'e' ? 'шт' : 'мл');
    L.nowOut = [...new Set(all.filter(r => r.stock === 'нет сейчас' && (!L.vol || r.volume_ml === L.vol)).map(r => supById.get(r.supplier_id)?.name).filter(Boolean))];
    const best = new Map();
    for (const r of all) {
      if (r.price_eur == null || !r.volume_ml || r.stock === 'нет вообще' || r.stock === 'нет сейчас') continue;
      if (L.vol && r.volume_ml !== L.vol) continue;
      const per = r.price_eur / r.volume_ml, cur = best.get(r.supplier_id);
      if (!cur || per < cur.per - 1e-9 || (Math.abs(per - cur.per) < 1e-9 && r.volume_ml < cur.r.volume_ml)) best.set(r.supplier_id, { r, per });
    }
    L.offers = new Map([...best].map(([s, o]) => [s, { r: o.r, cost: +o.r.price_eur * L.qty }]));
    L.from = L.offers.size ? [...L.offers.values()].sort((a, b) => a.cost - b.cost)[0] : null;
    const br = L.kind === 'p' ? it.brand : brandById.get(it.brand_id);
    L.site = br?.url || (L.kind === 'e' ? it.url : null) || null;
  }
  const list = [...lines.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  return { has33, list, supById, ordById, eqById, myEqById, prodById, item, itemHref, keyOf, openGroups };
}

export { load as loadBuy };   // 0.45: «из моего Докупить» в общем заказе (group.js)

// ---------------------------------------------------------------- раскладки
// lines — отмеченные, не в открытом заказе, с ценой. Возвращает { shops: [{sup, rows:[{L, o}], sum}], total }
function assign(lines, set) {
  const shops = new Map();
  for (const L of lines) {
    let bestS = null, bestO = null;
    for (const s of set) {
      const o = L.offers.get(s); if (!o) continue;
      if (!bestO || o.cost < bestO.cost - 1e-9) { bestS = s; bestO = o; }
    }
    if (bestS == null) return null;
    if (!shops.has(bestS)) shops.set(bestS, []);
    shops.get(bestS).push({ L, o: bestO });
  }
  return shops;
}
function layout(lines, kind, supById) {
  if (!lines.length) return null;
  const sids = [...new Set(lines.flatMap(L => [...L.offers.keys()]))].sort((a, b) =>
    String(supById.get(a)?.name).localeCompare(String(supById.get(b)?.name), 'ru'));
  const score = shops => {
    let total = 0, paid = 0;
    for (const [s, rows] of shops) {
      const sum = rows.reduce((n, x) => n + x.o.cost, 0); total += sum;
      const thr = supById.get(s)?.free_shipping_from;
      if (thr == null || sum < +thr - 1e-9) paid++;
    }
    return { total, paid, n: shops.size };
  };
  let best = null;
  const consider = shops => {
    if (!shops) return;
    const sc = score(shops);
    const key = kind === 'cheap' ? [sc.total, sc.n] : kind === 'few' ? [sc.n, sc.total] : [sc.paid, sc.total, sc.n];
    if (!best || cmp(key, best.key) < 0) best = { shops, key, ...sc };
  };
  if (kind === 'cheap' || sids.length > 14) consider(assign(lines, sids));   // 14+ магазинов — перебор не нужен, их столько нет
  else for (let m = 1; m < (1 << sids.length); m++) consider(assign(lines, sids.filter((_, i) => m & (1 << i))));
  if (!best) return null;
  const shops = [...best.shops].map(([s, rows]) => ({ sup: supById.get(s), sid: s, rows: rows.sort((a, b) => a.L.name.localeCompare(b.L.name, 'ru')),
    sum: rows.reduce((n, x) => n + x.o.cost, 0) })).sort((a, b) => b.sum - a.sum);
  return { shops, total: best.total, paid: best.paid };
}
const cmp = (a, b) => { for (let i = 0; i < a.length; i++) { if (Math.abs(a[i] - b[i]) > 1e-9) return a[i] - b[i]; } return 0; };

function shipHtml(sup, sum) {
  const thr = sup?.free_shipping_from;
  if (thr == null) return '<span class="muted">порог бесплатной доставки не указан</span>';
  return sum >= +thr - 1e-9 ? `<span>бесплатная доставка ✓ <span class="muted">(от ${esc(eur(thr))})</span></span>`
    : `<span>до бесплатной доставки не хватает <b>${esc(eur(+thr - sum))}</b> <span class="muted">(от ${esc(eur(thr))})</span></span>`;
}
const dateHtml = d => d ? `<span class="${isOld(d) ? 'bold-old' : 'muted'}" title="${isOld(d) ? 'цена старше полугода — проверьте на сайте' : 'дата цены'}">${isOld(d) ? 'цена от ' : ''}${esc(ruDate(d))}</span>` : '<span class="muted">без даты</span>';
const unitOf = (L, r) => r?.unit || L.unit;

// ---------------------------------------------------------------- экран «Докупить» (#/buy)
export async function showBuy($v) {
  dirty = () => false;
  $v.innerHTML = '<p class="muted pad">Загрузка…</p>';
  let d;
  try { d = await load(); } catch (e) { $v.innerHTML = `<div class="notice"><h2>Не загрузилось</h2><p class="muted">${esc(e.message)}</p></div>`; return; }
  let ed = null;                                      // ключ строки в правке
  let lay = ss('wwdc.buylay') || 'cheap';
  if (!LAYOUTS.some(x => x[0] === lay)) lay = 'cheap';

  const draw = (msg = '') => {
    dirty = () => false;
    const need = d.list.filter(L => L.part === 'need'), want = d.list.filter(L => L.part === 'want');
    const go = d.list.filter(L => L.pick && !L.open);
    const priced = go.filter(L => L.offers.size), noPrice = go.filter(L => !L.offers.size);
    const res = layout(priced, lay, d.supById);
    const orders = [...d.ordById.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.id - a.id);
    const openO = orders.filter(o => OPEN.includes(o.status)), doneO = orders.filter(o => o.status === 'получен');
    const wantOpen = ss('wwdc.buywant') === '1';
    $v.innerHTML = `<div class="shelfpage buypage">
      <h1 class="ptitle">Докупить</h1>
      ${d.has33 ? '' : `<div class="cwarn">В базе ещё нет «Докупить»: владельцу — запустить <b>33_orders.sql</b> (SQL Editor, роль postgres). До этого — только просмотр.</div>`}
      ${flash ? `<div class="flash">${esc(flash)}</div>` : ''}
      ${msg ? `<div class="err">${esc(msg)}</div>` : ''}
      <div class="muted shelfsum">${d.list.length ? `в заказ: ${go.length}${noPrice.length ? ` · без цены: ${noPrice.length}` : ''}${d.list.some(L => L.open) ? ` · уже в заказах: ${d.list.filter(L => L.open).length}` : ''}` : 'Пока покупать нечего.'}</div>
      ${d.openGroups.length ? `<div class="gbanner">${d.openGroups.map(g => `<a href="#/group/${g.id}">Общий заказ: <b>${esc(g.organizer_id === ctx.uid ? 'вы собираете' : (ctx.db().who?.get(g.organizer_id) || '—') + ' собирает')}</b> в ${esc(g.sup?.name || 'магазине')}${g.until_date ? ' до ' + esc(ruDate(g.until_date)) : ''} →</a>`).join('')}</div>` : ''}
      <div class="hint muted">Список собирается с полки сам: «закончилось», «заканчивается», «хочу попробовать», инструменты «хочу». Раскладки считают только строки с галочкой.</div>
      ${d.has33 ? `<div class="buyadd"><input type="search" id="b-q" placeholder="Добавить руками: средство или инструмент" autocomplete="off"><ul class="buyfind" id="b-find"></ul></div>` : ''}
      <h2>Нужно · ${need.length}</h2>
      ${need.length ? `<ul class="shl buyl">${need.map(row).join('')}</ul>` : '<div class="muted">Ничего не закончилось и не заканчивается.</div>'}
      <details class="buywant" id="b-want"${wantOpen ? ' open' : ''}><summary><h2>Хочу · ${want.length}</h2></summary>
        ${want.length ? `<ul class="shl buyl">${want.map(row).join('')}</ul>` : '<div class="muted">Хотелок нет: «хочу попробовать» на полке, «хочу» у инструмента.</div>'}</details>

      <h2>Раскладки</h2>
      <div class="seg buyseg" id="b-lay">${LAYOUTS.map(([k, t]) => `<button type="button" data-l="${k}"${k === lay ? ' class="on"' : ''}>${t}</button>`).join('')}</div>
      <div class="hint muted">${lay === 'cheap' ? 'Каждая строка — туда, где она дешевле.' : lay === 'few' ? 'Как можно меньше магазинов; при равенстве — дешевле.' : 'Как можно меньше магазинов, где сумма ниже порога бесплатной доставки; при равенстве — дешевле. Стоимость доставки в базе не хранится.'}</div>
      ${res ? `<div class="buytot">Итого <b>${esc(eur(res.total))}</b> · магазинов ${res.shops.length}${res.paid ? ` · ниже порога: ${res.paid}` : ''}</div>
        ${res.shops.map(shopBlock).join('')}
        ${d.has33 ? '<div class="actions"><button type="button" class="btn small" id="b-build">Собрать заказы</button></div>' : ''}`
        : `<div class="muted">${go.length ? 'У отмеченных строк нет цен — смотрите блок ниже.' : 'Отметьте строки галочкой — здесь появится расчёт.'}</div>`}

      ${noPrice.length ? `<h2>Цены нет · ${noPrice.length}</h2>
        <div class="hint muted">Программа по магазинам не ходит. Посмотрите на сайте и внесите цену — в карточке («Где купить» › «+ цена»).</div>
        <ul class="shl">${noPrice.map(L => `<li><a class="sp" href="${esc(L.href)}">${esc(L.name)}</a>
          <span class="ss">${L.nowOut.length ? 'нет сейчас: ' + esc(L.nowOut.join(', ')) : L.vol ? 'нет цены на ' + esc(volText(L.vol, L.unit)) : 'цен нет'}</span>
          <span class="sb">${L.site ? `<a class="link" href="${esc(L.site)}" target="_blank" rel="noopener">сайт производителя</a>` : ''}<a class="link" href="${esc(L.href)}">+ цена</a></span></li>`).join('')}</ul>` : ''}

      <h2>Заказы${openO.length ? ' · ' + openO.length : ''}</h2>
      ${openO.length ? `<ul class="list">${openO.map(orderRow).join('')}</ul>` : '<div class="muted">Открытых заказов нет.</div>'}
      ${doneO.length ? `<details class="buydone"><summary>Полученные · ${doneO.length}</summary><ul class="list">${doneO.map(orderRow).join('')}</ul></details>` : ''}
    </div>`;
    flash = '';
    bind();
  };

  const row = L => {
    if (ed === L.k) return `<li class="on" data-k="${L.k}">${formHtml(L)}</li>`;
    const why = L.reason === 'заканчивается' ? `заканчивается${L.shelfText ? ' · на полке ' + esc(L.shelfText) : ''}`
      : L.reason === 'хочу' ? 'хочу · инструмент' : L.reason ? esc(L.reason) : 'добавлено руками';
    const extra = [L.qty > 1 ? '× ' + L.qty : '', L.vol ? esc(volText(L.vol, L.unit)) : ''].filter(Boolean).join(' · ');
    const price = L.open ? `<a class="link bpr" href="${L.open.group ? '#/group/' : '#/buy/o/'}${L.open.id}">${L.open.group ? 'в общем заказе' : 'в заказе'} · ${esc(L.open.sup?.name || 'магазин')} · ${esc(L.open.status)}</a>`
      : L.from ? `<span class="muted bpr">от ${esc(eur(L.from.cost))}</span>` : '<span class="bpr"><span class="tag wip">цены нет</span></span>';
    return `<li class="${L.open ? 'off' : ''}" data-k="${L.k}">
      <label class="bpick"><input type="checkbox" data-pick="${L.k}"${L.pick && !L.open ? ' checked' : ''}${L.open || !d.has33 ? ' disabled' : ''} aria-label="в заказ"></label>
      <a class="sp" href="${esc(L.href)}">${esc(L.name)}${L.archived ? '<span class="tag">в архиве</span>' : ''}${L.manual && L.reason ? '<span class="tag">руками</span>' : ''}</a>
      <span class="ss">${why}${extra ? ' · <b>' + extra + '</b>' : ''}</span>
      ${price}
      ${L.note ? `<span class="sn">${esc(L.note)}</span>` : ''}
      ${d.has33 && !ed && !L.open ? `<span class="sb"><button type="button" class="link" data-ed="${L.k}">править</button>${L.manual ? `<button type="button" class="link" data-rm="${L.k}">убрать</button>` : ''}${d.openGroups.filter(g => L.offers.has(g.supplier_id)).map(g => `<button type="button" class="link" data-grp="${g.id}" data-gk="${L.k}" title="${esc(eur(L.offers.get(g.supplier_id).cost))}">в общий заказ · ${esc(g.sup?.name || 'магазин')}</button>`).join('')}</span>` : ''}
    </li>`;
  };

  const formHtml = L => `<form class="pedit cform" id="b-form" autocomplete="off">
      <div class="bfh"><b>${esc(L.name)}</b></div>
      <div class="three">
        <div><label for="b-qty">Сколько упаковок</label><input type="number" id="b-qty" min="1" step="1" inputmode="numeric" value="${L.qty}" required></div>
        <div><label for="b-vol">Объём</label><select id="b-vol">
          <option value="">любой — самый дешёвый литр</option>
          ${[...new Set([...L.vols, ...(L.vol ? [L.vol] : [])])].sort((a, b) => a - b).map(v => `<option value="${v}"${v === L.vol ? ' selected' : ''}>${esc(volText(v, L.unit))}</option>`).join('')}
        </select></div>
      </div>
      <label for="b-note">Заметка <span class="muted">— необязательно</span></label>
      <input type="text" id="b-note" maxlength="200" value="${esc(L.note)}" placeholder="напр. брать с запасом; только у CarCare">
      <div class="actions"><button class="btn small" type="submit" id="b-save">Сохранить</button><button class="btn ghost small" type="button" id="b-cancel">Отмена</button></div>
      <div class="err" id="b-err"></div>
    </form>`;

  const shopBlock = s => `<div class="buyshop">
      <div class="bsh"><a href="#/kb/s/${s.sid}"><b>${esc(s.sup?.name || '—')}</b></a> <span class="bsum">${esc(eur(s.sum))}</span></div>
      <ul class="kb-prices">${s.rows.map(({ L, o }) => `<li class="kb-pr">
        <span class="kb-ps"><a href="${esc(L.href)}">${esc(L.name)}</a></span>
        <span>${esc(volText(o.r.volume_ml, unitOf(L, o.r)))}${L.qty > 1 ? ' × ' + L.qty : ''}</span>
        <b>${esc(eur(o.cost))}</b>
        ${dateHtml(o.r.price_date)}
        ${o.r.url ? `<a class="muted" href="${esc(o.r.url)}" target="_blank" rel="noopener">ссылка</a>` : ''}
      </li>`).join('')}</ul>
      <div class="bship">${shipHtml(s.sup, s.sum)}</div>
    </div>`;

  const orderRow = o => {
    const sum = o.lines.reduce((n, l) => n + (l.price_eur == null ? 0 : +l.price_eur * l.qty), 0);
    return `<li><a href="#/buy/o/${o.id}"><div class="name">${esc(o.sup?.name || 'магазин не указан')} <span class="tag${o.status === 'получен' ? '' : ' mine'}">${esc(o.status)}</span></div>
      <div class="meta">${esc(ruDate(o.date))} · строк ${o.lines.length} · ${esc(eur(sum))}</div></a></li>`;
  };

  // запись строки «Докупить» (отметка или правка): есть — update, нет — insert
  const save = async (L, patch) => {
    const q = L.tb ? ctx.sb.from('to_buy').update(patch).eq('id', L.tb.id)
      : ctx.sb.from('to_buy').insert({ [L.kind === 'p' ? 'product_id' : 'equipment_id']: L.id, ...patch });
    const { error } = await q;
    return error;
  };
  const refresh = async (msg = '') => {
    try { d = await load(); } catch (e) { return draw('Перечитать не вышло: ' + e.message); }
    draw(msg);
  };
  const byK = k => d.list.find(L => L.k === k);
  const lock = () => $v.querySelectorAll('button, input[type=checkbox]').forEach(b => b.disabled = true);

  const bind = () => {
    const $ = id => $v.querySelector('#' + id);
    $v.querySelectorAll('[data-pick]').forEach(c => c.onchange = async () => {
      const L = byK(c.dataset.pick); lock();
      const err = await save(L, { pick: c.checked });
      refresh(err ? 'Не сохранилось: ' + err.message : '');
    });
    $v.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => { ed = b.dataset.ed; draw(); $('b-qty')?.focus(); });
    // 0.45: строку — в идущий общий заказ (цена этого магазина, снимок; такая уже есть — прибавится)
    $v.querySelectorAll('[data-grp]').forEach(b => b.onclick = async () => {
      const L = byK(b.dataset.gk), g = d.openGroups.find(x => x.id === +b.dataset.grp), r = L.offers.get(g.supplier_id).r;
      lock();
      const k = { product_id: L.kind === 'p' ? L.id : null, equipment_id: L.kind === 'e' ? L.id : null };
      const { error } = await ctx.sb.from('group_order_lines').insert({ order_id: g.id, ...k, volume_ml: r.volume_ml,
        unit: unitOf(L, r), qty: L.qty, price_eur: r.price_eur });
      if (!error) flash = `«${L.name}» — в общем заказе (${g.sup?.name || 'магазин'}).`;
      refresh(error ? (/duplicate|unique/i.test(error.message) ? 'Этот объём уже в общем заказе — поправьте «сколько» там.' : 'Не добавилось: ' + error.message) : '');
    });
    $v.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => {
      const L = byK(b.dataset.rm);
      if (!confirm(L.reason ? `«${L.name}» добавлено руками. Убрать отметку «руками»? С полки строка останется («${L.reason}»).` : `Убрать «${L.name}» из «Докупить»?`)) return;
      lock();
      const { error } = L.reason ? await ctx.sb.from('to_buy').update({ manual: false }).eq('id', L.tb.id) : await ctx.sb.from('to_buy').delete().eq('id', L.tb.id);
      refresh(error ? 'Не вышло: ' + error.message : '');
    });
    const $want = $('b-want');
    if ($want) $want.ontoggle = () => ss('wwdc.buywant', $want.open ? '1' : '0');
    $v.querySelectorAll('#b-lay button').forEach(b => b.onclick = () => { lay = b.dataset.l; ss('wwdc.buylay', lay); draw(); });
    const $f = $('b-form');
    if ($f) {
      const L = byK(ed);
      const read = () => ({ qty: Number($('b-qty').value), volume_ml: $('b-vol').value ? +$('b-vol').value : null, note: $('b-note').value.trim() || null });
      const first = JSON.stringify(read());
      dirty = () => JSON.stringify(read()) !== first;
      $('b-cancel').onclick = () => { ed = null; draw(); };
      $f.onsubmit = async ev => {
        ev.preventDefault();
        const v = read();
        if (!Number.isInteger(v.qty) || v.qty < 1) { $('b-err').textContent = 'Сколько — целое число, 1 и больше.'; return; }
        if (!dirty()) { ed = null; draw(); return; }
        $('b-save').disabled = true; $('b-save').textContent = 'Сохраняю…';
        const err = await save(L, v);
        if (err) { $('b-save').disabled = false; $('b-save').textContent = 'Сохранить'; $('b-err').textContent = 'Не сохранилось: ' + err.message; return; }
        dirty = () => false; ed = null; refresh();
      };
    }
    // добавить руками
    const $q = $('b-q'), $find = $('b-find');
    if ($q) {
      const db = ctx.db();
      const pool = [...db.list.filter(p => !p.archived_at).map(p => ({ k: 'p' + p.id, name: p.name, sub: 'средство', hay: p.hay || norm(p.name) })),
        ...[...d.eqById.values()].filter(e => !e.archived_at).map(e => ({ k: 'e' + e.id, name: e.name, sub: e.kind || 'инструмент', hay: norm(e.name) }))];
      $q.oninput = () => {
        const w = norm($q.value).split(/\s+/).filter(Boolean);
        const hits = w.length ? pool.filter(x => w.every(t => x.hay.includes(t))).slice(0, 8) : [];
        $find.innerHTML = hits.map(x => {
          const L = byK(x.k);
          return `<li><span>${esc(x.name)} <span class="muted">· ${esc(x.sub)}</span></span>${L?.manual ? '<span class="muted">уже в списке</span>'
            : `<button type="button" class="link" data-add="${x.k}">${L ? 'отметить «руками»' : 'добавить'}</button>`}</li>`;
        }).join('') || (w.length ? '<li class="muted">Ничего не нашлось.</li>' : '');
        $find.querySelectorAll('[data-add]').forEach(b => b.onclick = async () => {
          const k = b.dataset.add, L = byK(k); lock();
          const { error } = L?.tb ? await ctx.sb.from('to_buy').update({ manual: true }).eq('id', L.tb.id)
            : await ctx.sb.from('to_buy').insert({ [k[0] === 'p' ? 'product_id' : 'equipment_id']: +k.slice(1), manual: true });
          refresh(error ? 'Не добавилось: ' + error.message : '');
        });
      };
    }
    const $b = $('b-build');
    if ($b) $b.onclick = async () => {
      const go = d.list.filter(L => L.pick && !L.open && L.offers.size);
      const res = layout(go, lay, d.supById);
      if (!res) return;
      if (!confirm(`Собрать заказы — ${res.shops.map(s => `${s.sup?.name} (${s.rows.length}, ${eur(s.sum)})`).join('; ')}?\nЦены — сегодняшние из базы, в заказе останутся снимком. Уже открытый черновик того же магазина дополнится.`)) return;
      lock();
      try {
        for (const s of res.shops) {
          let o = [...d.ordById.values()].find(x => x.status === 'черновик' && x.supplier_id === s.sid);
          if (!o) {
            const { data, error } = await ctx.sb.from('orders').insert({ supplier_id: s.sid, status: 'черновик', date: today() }).select('id');
            if (error) throw error;
            o = { id: data[0].id };
          }
          const rows = s.rows.map(({ L, o: of }) => ({ order_id: o.id, [L.kind === 'p' ? 'product_id' : 'equipment_id']: L.id,
            volume_ml: of.r.volume_ml, unit: unitOf(L, of.r), qty: L.qty, price_eur: of.r.price_eur }));
          const { error } = await ctx.sb.from('order_lines').insert(rows);
          if (error) throw error;
        }
      } catch (e) { return refresh('Собралось не всё: ' + (e.message || e) + '. Проверьте «Заказы» ниже.'); }
      flash = `Черновики собраны: ${res.shops.map(s => s.sup?.name).join(', ')}. Дальше — в заказе: «Заказан», когда оформите на сайте.`;
      refresh();
    };
  };

  draw();
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- заказ (#/buy/o/<id>)
export async function showOrder($v, id) {
  dirty = () => false;
  $v.innerHTML = '<p class="muted pad">Загрузка…</p>';
  let d;
  try { d = await load(); } catch (e) { $v.innerHTML = `<a class="back" href="#/buy">← Докупить</a><div class="err">${esc(e.message)}</div>`; return; }
  const draw = (msg = '') => {
    const o = d.ordById.get(id);
    if (!o) { $v.innerHTML = `<a class="back" href="#/buy">← Докупить</a><p>Такого заказа нет (удалён?).</p>`; return; }
    const draft = o.status === 'черновик', got = o.status === 'получен';
    const sum = o.lines.reduce((n, l) => n + (l.price_eur == null ? 0 : +l.price_eur * l.qty), 0);
    const lines = o.lines.map(l => {
      const k = d.keyOf(l), it = d.item(k);
      return { l, k, it, name: it?.name || '(удалено)', href: it ? d.itemHref(k) : '', L: d.list.find(x => x.k === k) };
    }).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    $v.innerHTML = `<a class="back" href="#/buy">← Докупить</a>
      ${flash ? `<div class="flash">${esc(flash)}</div>` : ''}
      <article class="card buyorder">
        <div><span class="badge">${esc(o.status)}</span></div>
        <h1>Заказ · ${o.sup ? `<a href="#/kb/s/${o.sup.id}">${esc(o.sup.name)}</a>` : 'магазин не указан'}</h1>
        <div class="muted">${draft ? 'собран' : o.status === 'заказан' ? 'заказан' : 'заказан · получен'} ${esc(ruDate(o.date))}${o.sup?.url ? ` · <a href="${esc(o.sup.url)}" target="_blank" rel="noopener">сайт магазина</a>` : ''}</div>
        ${msg ? `<div class="err">${esc(msg)}</div>` : ''}
        <ul class="kb-prices buyol">${lines.map(x => `<li class="kb-pr">
          <span class="kb-ps">${x.href ? `<a href="${esc(x.href)}">${esc(x.name)}</a>` : esc(x.name)}</span>
          <span>${esc(volText(x.l.volume_ml, x.l.unit || (x.k[0] === 'e' ? 'шт' : 'мл')))}</span>
          ${draft ? `<span class="bqty"><button type="button" class="link" data-dq="${x.l.id}" aria-label="меньше">−</button> ${x.l.qty} <button type="button" class="link" data-iq="${x.l.id}" aria-label="больше">+</button></span>` : `<span>× ${x.l.qty}</span>`}
          <b>${x.l.price_eur == null ? '<span class="muted">без цены</span>' : esc(eur(+x.l.price_eur * x.l.qty))}</b>
          ${draft ? `<button type="button" class="link kb-ped" data-rl="${x.l.id}">убрать</button>` : ''}
          ${got && x.it && needsRestock(x) ? `<button type="button" class="link kb-ped" data-rs="${x.l.id}">${x.k[0] === 'e' ? 'есть' : 'снова есть'}</button>` : ''}
          ${got && x.it && !needsRestock(x) ? '<span class="muted kb-ped">на полке ✓</span>' : ''}
        </li>`).join('') || '<li class="muted">Строк нет.</li>'}</ul>
        <div class="buytot">Сумма <b>${esc(eur(sum))}</b> <span class="muted">· цены на день сборки</span></div>
        ${o.sup ? `<div class="bship">${shipHtml(o.sup, sum)}</div>` : ''}
        ${got ? '<div class="hint muted">Полку «получен» не трогает. «Снова есть» — на полку тот объём, что в заказе, «заканчивается» снимается.</div>' : ''}
        <form class="pedit" id="o-nf" autocomplete="off"><label for="o-note">Заметка <span class="muted">— номер заказа, трек, что не пришло</span></label>
          <input type="text" id="o-note" maxlength="300" value="${esc(o.note || '')}">
          <div class="actions"><button class="btn ghost small" type="submit" id="o-nsave" hidden>Сохранить заметку</button></div></form>
        <div class="actions">
          ${draft ? `<button type="button" class="btn small" data-st="заказан">Заказан</button><button type="button" class="btn ghost small danger" id="o-del">Удалить черновик</button>` : ''}
          ${o.status === 'заказан' ? `<button type="button" class="btn small" data-st="получен">Получен</button><button type="button" class="btn ghost small" data-st="черновик">← в черновик</button>` : ''}
          ${got ? `<button type="button" class="btn ghost small" data-st="заказан">← ещё не получен</button>` : ''}
        </div>
      </article>`;
    flash = '';
    const lock = () => $v.querySelectorAll('button').forEach(b => b.disabled = true);
    const after = async ({ error }, m = '') => {
      if (error) return draw('Не сохранилось: ' + error.message);
      try { d = await load(); } catch (e) { return draw('Перечитать не вышло: ' + e.message); }
      flash = m; draw();
    };
    const line = lid => o.lines.find(l => l.id === lid);
    $v.querySelectorAll('[data-dq]').forEach(b => b.onclick = async () => {
      const l = line(+b.dataset.dq); if (l.qty <= 1) return; lock();
      after(await ctx.sb.from('order_lines').update({ qty: l.qty - 1 }).eq('id', l.id));
    });
    $v.querySelectorAll('[data-iq]').forEach(b => b.onclick = async () => {
      const l = line(+b.dataset.iq); lock();
      after(await ctx.sb.from('order_lines').update({ qty: l.qty + 1 }).eq('id', l.id));
    });
    $v.querySelectorAll('[data-rl]').forEach(b => b.onclick = async () => {
      lock(); after(await ctx.sb.from('order_lines').delete().eq('id', +b.dataset.rl), 'Строка убрана — снова в «Докупить».');
    });
    $v.querySelectorAll('[data-st]').forEach(b => b.onclick = async () => {
      const s = b.dataset.st;
      if (s === 'получен' && !confirm('Заказ получен?\nПолку это не меняет — у строк будет «снова есть». Строки, добавленные в «Докупить» руками, оттуда уйдут.')) return;
      lock();
      const patch = { status: s };
      if (s === 'заказан' && draft) patch.date = today();
      after(await ctx.sb.from('orders').update(patch).eq('id', o.id), s === 'получен' ? 'Получен. Отметьте, что встало на полку.' : '');
    });
    const $del = $v.querySelector('#o-del');
    if ($del) $del.onclick = async () => {
      if (!confirm(`Удалить черновик (${o.lines.length} строк)? Строки вернутся в «Докупить».`)) return;
      lock();
      const { error } = await ctx.sb.from('orders').delete().eq('id', o.id);
      if (error) return draw('Не удалилось: ' + error.message);
      flash = 'Черновик удалён.'; dirty = () => false; ctx.go('#/buy');
    };
    const $nf = $v.querySelector('#o-nf'), $n = $v.querySelector('#o-note'), $ns = $v.querySelector('#o-nsave');
    dirty = () => $n.value.trim() !== (o.note || '');
    $n.oninput = () => { $ns.hidden = !dirty(); };
    $nf.onsubmit = async ev => { ev.preventDefault(); if (!dirty()) return; lock(); after(await ctx.sb.from('orders').update({ note: $n.value.trim() || null }).eq('id', o.id)); };
    $v.querySelectorAll('[data-rs]').forEach(b => b.onclick = async () => {
      const x = lines.find(y => y.l.id === +b.dataset.rs); lock();
      const r = await restock(x);
      if (!r.error) { try { await ctx.reloadShelf(); } catch {} }
      after(r, r.error ? '' : `«${x.name}» — на полке.`);
    });
  };
  // на полку уже встало? средство — в «Докупить» его больше нет по причине полки; инструмент — уже «есть»
  const needsRestock = x => {
    if (x.k[0] === 'e') return d.myEqById.get(x.it.id)?.state !== 'есть';
    const vt = volKey(volText(x.l.volume_ml, x.l.unit || 'мл'));
    return !!x.L?.reason || !(x.it.mine || []).some(s => s.status === 'в наличии' && s.qty > 0 && volKey(s.volume) === vt);
  };
  draw();
  window.scrollTo(0, 0);
}

// «снова есть»: средство — объём из заказа на полку (есть строка — прибавить / вернуть в наличие, нет — завести),
// «заканчивается» у средства снимается; инструмент — «есть»
export async function restock(x) {   // 0.45: и для общего заказа
  const { l, it } = x;
  if (x.k[0] === 'e') {
    const { data } = await ctx.sb.from('my_equipment').select('owner_id').eq('owner_id', ctx.uid).eq('equipment_id', it.id);
    return data?.length ? ctx.sb.from('my_equipment').update({ state: 'есть' }).eq('owner_id', ctx.uid).eq('equipment_id', it.id)
      : ctx.sb.from('my_equipment').insert({ owner_id: ctx.uid, equipment_id: it.id, state: 'есть', show_to_group: true });
  }
  const vt = volText(l.volume_ml, l.unit || 'мл');
  const same = (it.mine || []).find(s => volKey(s.volume) === volKey(vt));
  let r;
  if (same) {
    const patch = same.status === 'в наличии' && same.qty > 0 ? { qty: same.qty + l.qty, running_low: false } : { status: 'в наличии', qty: l.qty, running_low: false };
    r = await ctx.sb.from('shelf').update(patch).eq('id', same.id);
  } else r = await ctx.sb.from('shelf').insert({ product_id: it.id, volume: vt, qty: l.qty, status: 'в наличии', show_to_group: true });
  if (r.error) return r;
  const low = (it.mine || []).filter(s => s.running_low && s !== same).map(s => s.id);
  if (low.length) r = await ctx.sb.from('shelf').update({ running_low: false }).in('id', low);
  return r;
}
