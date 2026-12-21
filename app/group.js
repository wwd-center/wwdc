// WWDC · общий заказ на группу (group.js, 0.45): «Клуб › Общий заказ» (#/group), новый сбор (#/group/new),
// сбор (#/group/<id>). Нужен 35_group_orders.sql; письма — функция notify (group_open, group_received).
// Решено с пользователем 21.12:
//   * сбор открывает ЛЮБОЙ участник (организатор): магазин, «принимаю до» (необязательно), заметка словами
//     (как забирать, как платить); всем, кроме него, уходит письмо;
//   * каждый добавляет свои строки — средство или инструмент, объём, сколько; цена — снимок из базы на этот
//     магазин; строку можно взять из своего «Докупить» или найти; пока идёт сбор — свои правит и убирает сам;
//   * видно всем: строки с именами, суммы, общая сумма против порога бесплатной доставки;
//   * сбор → заказан → получен двигает организатор; закрытый сбор строки замораживает; чужую строку убирает
//     только организатор (товара нет); срок сам ничего не закрывает — после даты «срок прошёл»;
//   * доставка: при «заказан» организатор МОЖЕТ вписать сумму — ПОРОВНУ между участниками; не вписал — не
//     считается; «оплатил» у участника отмечает организатор;
//   * «получен»: письмо участникам «забирайте»; у своих строк — «снова есть» (на полку), как в личном заказе;
//     ручные строки «Докупить» с тем же закрываются сами (база).
// Решено Claude по умолчанию: одна строка на товар × объём у человека (добавить ещё раз — прибавится «сколько»);
// без цены в этом магазине строку не добавить (цена — снимок; «+ цена» в карточке); магазин после открытия
// не меняется; удалить сбор может организатор (вопрос называет чужие строки), брошенный — владелец группы;
// число у «Общего заказа» — сколько идёт сборов.
import { volText } from './kb.js';
import { volKey } from './shelf.js';
import { loadBuy, restock } from './buy.js';
import { notify } from './notify.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const norm = s => String(s ?? '').toLowerCase().replace(/ё/g, 'е');
const eur = n => n == null ? '' : Number(n).toFixed(2).replace('.', ',') + ' €';
const ruDate = d => { if (!d) return ''; const x = new Date(d); return isNaN(x) ? '' : x.toLocaleDateString('ru-RU', { timeZone: 'Europe/Riga' }); };
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Riga' });     // ГГГГ-ММ-ДД по Риге
const dayText = d => { if (!d) return ''; const x = new Date(d + 'T12:00:00Z');
  return ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'][x.getUTCDay()] + ' ' + x.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', timeZone: 'UTC' }); };
const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return n + ' ' + (m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c); };
const lineSum = l => l.price_eur == null ? 0 : +l.price_eur * l.qty;

const ctx = { sb: null, all: null, uid: '', role: '', db: () => null, reloadShelf: async () => {}, onCount: () => {}, go: h => { location.hash = h; } };
export function setGroupCtx(c) { Object.assign(ctx, c); }
const whoName = id => ctx.db()?.who?.get(id) || 'участник удалён';

// ---------------------------------------------------------------- несохранённое
let dirty = () => false;
export function groupCanLeave() {
  if (!dirty()) return true;
  if (!confirm('Правка не сохранена. Уйти и потерять её?')) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

let flash = '';
const need35 = () => `<div class="cwarn">В базе ещё нет общего заказа: владельцу — запустить <b>35_group_orders.sql</b> (SQL Editor, роль postgres).</div>`;
const isMissing = e => /group_order|does not exist|schema cache|relation/i.test(e?.message || '');

// число у «Общего заказа» (и у «Клуба», и на плитке): сколько идёт сборов. Нет 35 — null (молча).
export async function groupCount() {
  try {
    const { count, error } = await ctx.sb.from('group_orders').select('id', { count: 'exact', head: true }).eq('status', 'сбор');
    return error ? null : count || 0;
  } catch { return null; }
}
const recount = () => groupCount().then(n => ctx.onCount(n)).catch(() => {});

// ---------------------------------------------------------------- данные
async function loadAll() {
  let orders, lines;
  try { [orders, lines] = await Promise.all([ctx.all('group_orders'), ctx.all('group_order_lines')]); }
  catch (e) { if (isMissing(e)) return null; throw e; }
  const sups = await ctx.all('suppliers');
  const supById = new Map(sups.map(s => [s.id, s]));
  const byId = new Map(orders.map(o => [o.id, Object.assign(o, { lines: [], sup: supById.get(o.supplier_id) || null })]));
  for (const l of lines) byId.get(l.order_id)?.lines.push(l);
  return { orders: [...byId.values()], byId, sups, supById };
}
const people = o => [...new Set(o.lines.map(l => l.owner_id))];
const total = o => o.lines.reduce((n, l) => n + lineSum(l), 0);
const share = o => o.delivery_eur != null && people(o).length ? +o.delivery_eur / people(o).length : null;

function shipHtml(sup, sum) {
  const thr = sup?.free_shipping_from;
  if (thr == null) return '<span class="muted">порог бесплатной доставки не указан</span>';
  return sum >= +thr - 1e-9 ? `<span>бесплатная доставка ✓ <span class="muted">(от ${esc(eur(thr))})</span></span>`
    : `<span>до бесплатной доставки не хватает <b>${esc(eur(+thr - sum))}</b> <span class="muted">(от ${esc(eur(thr))})</span></span>`;
}
const untilHtml = o => !o.until_date ? '' : o.status === 'сбор' && o.until_date < today()
  ? `<b>срок прошёл</b> (${esc(dayText(o.until_date))})` : `принимает до ${esc(dayText(o.until_date))}`;

// ---------------------------------------------------------------- список (#/group)
export async function showGroupList($v) {
  dirty = () => false;
  $v.innerHTML = '<p class="muted pad">Загрузка…</p>';
  let d;
  try { d = await loadAll(); } catch (e) { $v.innerHTML = `<div class="notice"><h2>Не загрузилось</h2><p class="muted">${esc(e.message)}</p></div>`; return; }
  const row = o => {
    const n = people(o).length, sum = total(o);
    const mine = o.lines.filter(l => l.owner_id === ctx.uid).length;
    return `<li><a href="#/group/${o.id}">
      <div class="name">${esc(o.sup?.name || 'магазин')} <span class="tag${o.status === 'получен' ? '' : ' mine'}">${esc(o.status)}</span>${mine ? '<span class="tag">я участвую</span>' : ''}</div>
      <div class="meta">${esc(o.organizer_id === ctx.uid ? 'собираю я' : 'собирает ' + whoName(o.organizer_id))}${o.status === 'сбор' && o.until_date ? ' · ' + untilHtml(o) : ''} · ${esc(plural(n, 'участник', 'участника', 'участников'))} · ${esc(eur(sum))}</div>
      ${o.status === 'сбор' ? `<div class="meta">${shipHtml(o.sup, sum)}</div>` : ''}
    </a></li>`;
  };
  const sorted = d ? d.orders.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))) : [];
  const open = sorted.filter(o => o.status === 'сбор'), ord = sorted.filter(o => o.status === 'заказан'), got = sorted.filter(o => o.status === 'получен');
  $v.innerHTML = `<div class="shelfpage grouppage">
    <h1 class="ptitle">Общий заказ</h1>
    ${d ? '' : need35()}
    ${flash ? `<div class="flash">${esc(flash)}</div>` : ''}
    <div class="hint muted">Один собирает заказ в магазине, остальные добавляют своё — вместе проще дойти до бесплатной доставки. Открыть сбор может любой; всем уйдёт письмо.</div>
    ${d ? '<div class="actions"><a class="btn small" href="#/group/new">Открыть сбор</a></div>' : ''}
    <h2>Идёт сбор · ${open.length}</h2>
    ${open.length ? `<ul class="list">${open.map(row).join('')}</ul>` : '<div class="muted">Сейчас никто не собирает.</div>'}
    ${ord.length ? `<h2>Заказаны · ${ord.length}</h2><ul class="list">${ord.map(row).join('')}</ul>` : ''}
    ${got.length ? `<details class="buydone"><summary>Полученные · ${got.length}</summary><ul class="list">${got.map(row).join('')}</ul></details>` : ''}
  </div>`;
  flash = '';
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- новый сбор (#/group/new)
export async function showGroupNew($v) {
  dirty = () => false;
  $v.innerHTML = '<p class="muted pad">Загрузка…</p>';
  let d;
  try { d = await loadAll(); } catch (e) { $v.innerHTML = `<a class="back" href="#/group">← Общий заказ</a><div class="err">${esc(e.message)}</div>`; return; }
  if (!d) { $v.innerHTML = `<a class="back" href="#/group">← Общий заказ</a>${need35()}`; return; }
  const sups = d.sups.filter(s => !s.archived_at).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  $v.innerHTML = `<a class="back" href="#/group">← Общий заказ</a>
    <form class="pedit cform" id="g-f" autocomplete="off">
      <h1>Открыть сбор</h1>
      <label for="g-sup">Магазин</label>
      <select id="g-sup" required><option value="">— выбрать —</option>${sups.map(s => `<option value="${s.id}">${esc(s.name)}${s.free_shipping_from != null ? ` · бесплатно от ${esc(eur(s.free_shipping_from))}` : ''}</option>`).join('')}</select>
      <div class="hint" id="g-same"></div>
      <label for="g-until">Принимаю до <span class="muted">— необязательно; сбор сам не закроется</span></label>
      <input type="date" id="g-until" min="${today()}">
      <label for="g-note">Заметка <span class="muted">— как забирать, как платить</span></label>
      <textarea id="g-note" maxlength="500" placeholder="напр. забирать у меня в гараже; деньги — Revolut"></textarea>
      <div class="hint">После открытия всем участникам (кроме вас) уйдёт письмо «собирает заказ в …». Магазин потом не меняется.</div>
      <div class="actions"><button class="btn small" type="submit" id="g-save">Открыть сбор</button><a class="btn ghost small" href="#/group">Отмена</a></div>
      <div class="err" id="g-err"></div>
    </form>`;
  const $ = id => $v.querySelector('#' + id);
  const read = () => JSON.stringify([$('g-sup').value, $('g-until').value, $('g-note').value.trim()]);
  const first = read();
  dirty = () => read() !== first;
  $('g-sup').onchange = () => {
    const same = d.orders.filter(o => o.status === 'сбор' && String(o.supplier_id) === $('g-sup').value);
    $('g-same').innerHTML = same.length ? `В этом магазине уже идёт сбор: ${same.map(o => `<a href="#/group/${o.id}">${esc(whoName(o.organizer_id))}</a>`).join(', ')} — может, добавиться туда?` : '';
  };
  $('g-f').onsubmit = async ev => {
    ev.preventDefault();
    const sid = +$('g-sup').value, $err = $('g-err'), $b = $('g-save');
    if (!sid) { $err.textContent = 'Выберите магазин.'; return; }
    $b.disabled = true; $b.textContent = 'Открываю…'; $err.textContent = '';
    const { data, error } = await ctx.sb.from('group_orders')
      .insert({ supplier_id: sid, until_date: $('g-until').value || null, note: $('g-note').value.trim() || null }).select('id');
    if (error) { $b.disabled = false; $b.textContent = 'Открыть сбор'; $err.textContent = 'Не открылся: ' + error.message; return; }
    dirty = () => false;
    const n = await notify(ctx.sb, 'group_open', { id: data[0].id });
    flash = 'Сбор открыт. ' + (n.ok ? (n.sent ? `Письмо ушло участникам: ${n.sent}. ` : '') : n.msg + ' ') + 'Добавьте своё — ниже.';
    recount();
    ctx.go('#/group/' + data[0].id);
  };
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- сбор (#/group/<id>)
export async function showGroupCard($v, id) {
  dirty = () => false;
  $v.innerHTML = '<p class="muted pad">Загрузка…</p>';
  const back = '<a class="back" href="#/group">← Общий заказ</a>';
  let d, o, prices, eqs, buy, myEq;
  const load = async () => {
    d = await loadAll();
    if (!d) return;
    o = d.byId.get(id);
    if (!o) return;
    [prices, eqs, myEq] = await Promise.all([
      ctx.all('prices', '*', q => q.eq('supplier_id', o.supplier_id)),
      ctx.all('equipment', 'id, name, kind, archived_at'),
      ctx.all('my_equipment', '*', q => q.eq('owner_id', ctx.uid)).catch(() => []),
    ]);
    buy = o.status === 'сбор' ? await loadBuy().catch(() => null) : null;   // «из моего Докупить»
  };
  try { await load(); } catch (e) { $v.innerHTML = `${back}<div class="err">${esc(e.message)}</div>`; return; }
  if (!d) { $v.innerHTML = back + need35(); return; }

  const db = ctx.db();
  const prodById = new Map(db.list.map(p => [p.id, p]));
  const item = l => l.product_id ? prodById.get(l.product_id) : eqs.find(e => e.id === l.equipment_id);
  const href = l => l.product_id ? '#/p/' + (prodById.get(l.product_id)?.code || '') : '#/eq/' + l.equipment_id;
  const unitOf = l => l.unit || (l.equipment_id ? 'шт' : 'мл');
  let q = '';

  const draw = (msg = '') => {
    o = d.byId.get(id);
    if (!o) { $v.innerHTML = `${back}<p>Такого сбора нет (удалён?).</p>`; return; }
    const org = o.organizer_id === ctx.uid, owner = ctx.role === 'владелец', boss = org || owner;
    const open = o.status === 'сбор', got = o.status === 'получен';
    const sum = total(o), ppl = people(o), sh = share(o);
    // участники: я — первым, потом по имени
    const blocks = ppl.sort((a, b) => (b === ctx.uid) - (a === ctx.uid) || whoName(a).localeCompare(whoName(b), 'ru')).map(u => {
      const ls = o.lines.filter(l => l.owner_id === u).map(l => ({ l, it: item(l) })).sort((a, b) => String(a.it?.name).localeCompare(String(b.it?.name), 'ru'));
      const s = ls.reduce((n, x) => n + lineSum(x.l), 0), me = u === ctx.uid, paid = (o.paid || []).includes(u);
      return `<div class="buyshop gpart${me ? ' gme' : ''}">
        <div class="bsh"><b>${esc(whoName(u))}${me ? ' <span class="muted">· вы</span>' : ''}${u === o.organizer_id ? ' <span class="muted">· собирает</span>' : ''}</b>
          <span class="bsum">${esc(eur(s))}${sh != null ? ` <span class="muted">+ ${esc(eur(sh))} = </span>${esc(eur(s + sh))}` : ''}</span></div>
        <ul class="kb-prices">${ls.map(({ l, it }) => `<li class="kb-pr">
          <span class="kb-ps">${it ? `<a href="${esc(href(l))}">${esc(it.name)}</a>` : '(удалено)'}</span>
          <span>${esc(volText(l.volume_ml, unitOf(l)))}</span>
          ${me && open ? `<span class="bqty"><button type="button" class="link" data-dq="${l.id}" aria-label="меньше">−</button> ${l.qty} <button type="button" class="link" data-iq="${l.id}" aria-label="больше">+</button></span>` : `<span>× ${l.qty}</span>`}
          <b>${l.price_eur == null ? '<span class="muted">без цены</span>' : esc(eur(lineSum(l)))}</b>
          ${(me && open) || (org && !me && !got) ? `<button type="button" class="link kb-ped" data-rl="${l.id}">убрать</button>` : ''}
          ${me && got && it ? (needsRestock(l, it) ? `<button type="button" class="link kb-ped" data-rs="${l.id}">${l.equipment_id ? 'есть' : 'снова есть'}</button>` : '<span class="muted kb-ped">на полке ✓</span>') : ''}
        </li>`).join('')}</ul>
        ${!open ? `<div class="gpaid">${paid ? '<b>оплатил ✓</b>' : '<span class="muted">не оплачено</span>'}${org && !me ? ` <button type="button" class="link" data-pay="${u}">${paid ? 'снять' : 'оплатил'}</button>` : ''}</div>` : ''}
      </div>`;
    }).join('');

    $v.innerHTML = `${back}
      ${flash ? `<div class="flash">${esc(flash)}</div>` : ''}
      <article class="card buyorder grouporder">
        <div><span class="badge">${esc(o.status)}</span></div>
        <h1>Общий заказ · ${o.sup ? `<a href="#/kb/s/${o.sup.id}">${esc(o.sup.name)}</a>` : 'магазин'}</h1>
        <div class="muted">${esc(org ? 'собираю я' : 'собирает ' + whoName(o.organizer_id))} · открыт ${esc(ruDate(o.created_at))}${o.ordered_on ? ' · заказан ' + esc(ruDate(o.ordered_on)) : ''}${o.received_on ? ' · получен ' + esc(ruDate(o.received_on)) : ''}${open && o.until_date ? ' · ' + untilHtml(o) : ''}${o.sup?.url ? ` · <a href="${esc(o.sup.url)}" target="_blank" rel="noopener">сайт магазина</a>` : ''}</div>
        ${o.note ? `<div class="gnote">${esc(o.note)}</div>` : ''}
        ${msg ? `<div class="err">${esc(msg)}</div>` : ''}
        <div class="buytot">Итого <b>${esc(eur(sum))}</b> · ${esc(plural(ppl.length, 'участник', 'участника', 'участников'))} · строк ${o.lines.length} <span class="muted">· цены на день добавления</span></div>
        ${o.sup ? `<div class="bship">${shipHtml(o.sup, sum)}</div>` : ''}
        ${o.delivery_eur != null ? `<div class="bship">доставка ${esc(eur(o.delivery_eur))}${ppl.length ? ` — поровну, по ${esc(eur(sh))} на участника` : ''}</div>` : ''}

        <h2>Строки</h2>
        ${blocks || `<div class="muted">Пока пусто.${open ? ' Добавьте своё — ниже.' : ''}</div>`}
        ${got ? '<div class="hint muted">Полку «получен» не трогает. У своих строк — «снова есть»: на полку тот объём, что в заказе, «заканчивается» снимается.</div>' : ''}
        ${open ? addHtml() : ''}

        ${boss ? orgHtml(org) : open ? '<div class="hint muted">Свои строки правите сами, пока идёт сбор. Закрывает сбор и заказывает организатор.</div>' : ''}
      </article>`;
    flash = '';
    bind();
  };

  // на полку уже встало? средство — объём из строки в наличии и не «заканчивается»; инструмент — «есть»
  const needsRestock = (l, it) => {
    if (l.equipment_id) return myEq.find(m => m.equipment_id === l.equipment_id)?.state !== 'есть';
    const vt = volKey(volText(l.volume_ml, unitOf(l)));
    return !(it.mine || []).some(s => s.status === 'в наличии' && s.qty > 0 && !s.running_low && volKey(s.volume) === vt);
  };

  // ---- добавить своё: из «Докупить» (есть цена в этом магазине) и поиском по ценам магазина
  const offersHere = () => {
    const rows = [];
    for (const r of prices) {
      if (r.price_eur == null || !r.volume_ml || r.stock === 'нет вообще' || r.stock === 'нет сейчас') continue;
      const l = { product_id: r.product_id || null, equipment_id: r.equipment_id || null };
      const it = item(l);
      if (!it || it.archived_at) continue;
      rows.push({ r, it, k: (r.product_id ? 'p' + r.product_id : 'e' + r.equipment_id), hay: norm(it.name + ' ' + (it.hay || '')) });
    }
    return rows.sort((a, b) => a.it.name.localeCompare(b.it.name, 'ru') || a.r.volume_ml - b.r.volume_ml);
  };
  const mineHas = (k, vol) => o.lines.some(l => l.owner_id === ctx.uid && (l.product_id ? 'p' + l.product_id : 'e' + l.equipment_id) === k && l.volume_ml === vol);
  const fromBuy = () => !buy ? [] : buy.list.filter(L => !L.open && L.offers.has(o.supplier_id))
    .map(L => ({ L, r: L.offers.get(o.supplier_id).r }));
  const offerLi = (k, it, r, qty = 1, why = '') => `<li><span>${esc(it.name)} <span class="muted">· ${esc(volText(r.volume_ml, r.unit || (k[0] === 'e' ? 'шт' : 'мл')))}${qty > 1 ? ' × ' + qty : ''} · ${esc(eur(+r.price_eur * qty))}${why ? ' · ' + esc(why) : ''}</span></span>
      ${mineHas(k, r.volume_ml) ? '<span class="muted">уже у вас — «+» выше</span>' : `<button type="button" class="link" data-add="${r.id}" data-qty="${qty}">добавить</button>`}</li>`;
  const addHtml = () => {
    const fb = fromBuy();
    return `<h2>Добавить своё</h2>
      ${fb.length ? `<div class="hint muted">Из вашего «Докупить» — то, что есть в этом магазине:</div>
        <ul class="buyfind">${fb.map(({ L, r }) => offerLi(L.k, L.it, r, L.qty, L.reason || 'руками')).join('')}</ul>` : ''}
      <div class="buyadd"><input type="search" id="g-q" placeholder="Найти средство или инструмент" autocomplete="off" value="${esc(q)}"><ul class="buyfind" id="g-find"></ul></div>
      <div class="hint muted">Нет нужного объёма или цены — внесите цену в карточке («Где купить» › «+ цена»), потом добавьте.</div>`;
  };
  const findHtml = () => {
    const w = norm(q).split(/\s+/).filter(Boolean);
    if (!w.length) return '';
    const hits = offersHere().filter(x => w.every(t => x.hay.includes(t))).slice(0, 12);
    if (hits.length) return hits.map(x => offerLi(x.k, x.it, x.r)).join('');
    // нет цены в этом магазине — подсказать, где внести
    const pool = [...db.list.filter(p => !p.archived_at).map(p => ({ name: p.name, h: '#/p/' + p.code, hay: p.hay || norm(p.name) })),
      ...eqs.filter(e => !e.archived_at).map(e => ({ name: e.name, h: '#/eq/' + e.id, hay: norm(e.name) }))];
    const miss = pool.filter(x => w.every(t => x.hay.includes(t))).slice(0, 5);
    return miss.length ? miss.map(x => `<li><span>${esc(x.name)} <span class="muted">· цены в этом магазине нет</span></span><a class="link" href="${esc(x.h)}">+ цена</a></li>`).join('')
      : '<li class="muted">Ничего не нашлось.</li>';
  };

  // ---- организатор
  const orgHtml = org => {
    const open = o.status === 'сбор', ord = o.status === 'заказан', others = o.lines.filter(l => l.owner_id !== o.organizer_id).length;
    return `<h2>${org ? 'Вы собираете' : 'Владелец группы'}</h2>
      ${open ? `<form class="pedit" id="g-nf" autocomplete="off">
          <div class="two"><div><label for="g-note">Заметка</label><textarea id="g-note" maxlength="500">${esc(o.note || '')}</textarea></div>
          <div><label for="g-until">Принимаю до</label><input type="date" id="g-until" value="${esc(o.until_date || '')}"></div></div>
          <div class="actions"><button class="btn ghost small" type="submit" id="g-nsave" hidden>Сохранить</button></div></form>` : ''}
      ${ord ? `<form class="pedit" id="g-df" autocomplete="off">
          <label for="g-del">Доставка, € <span class="muted">— если не бесплатная; делится поровну. Пусто — не считается</span></label>
          <input type="text" id="g-del" inputmode="decimal" value="${o.delivery_eur != null ? esc(String(o.delivery_eur).replace('.', ',')) : ''}" style="max-width:8em">
          <div class="actions"><button class="btn ghost small" type="submit" id="g-dsave" hidden>Сохранить</button></div>
          <div class="err" id="g-derr"></div></form>
        <form class="pedit" id="g-nf" autocomplete="off"><label for="g-note">Заметка <span class="muted">— номер заказа, трек, где забирать</span></label>
          <textarea id="g-note" maxlength="500">${esc(o.note || '')}</textarea>
          <div class="actions"><button class="btn ghost small" type="submit" id="g-nsave" hidden>Сохранить</button></div></form>` : ''}
      <div class="actions">
        ${open ? `<button type="button" class="btn small" data-st="заказан"${o.lines.length ? '' : ' disabled'}>Закрыть сбор — заказан</button>
          <button type="button" class="btn ghost small danger" id="g-delo">Удалить сбор</button>` : ''}
        ${ord ? `<button type="button" class="btn small" data-st="получен">Получен</button><button type="button" class="btn ghost small" data-st="сбор">← снова сбор</button>` : ''}
        ${o.status === 'получен' ? `<button type="button" class="btn ghost small" data-st="заказан">← ещё не получен</button>` : ''}
      </div>
      ${open ? `<div class="hint muted">Закрыть сбор — строки заморозятся, оформляйте заказ на сайте магазина${others ? `; строк у других: ${others}` : ''}.</div>` : ''}
      ${ord ? '<div class="hint muted">«Получен» — участникам уйдёт письмо «забирайте». Чужую строку, которой не оказалось, можно убрать («убрать» у строки).</div>' : ''}`;
  };

  const after = async ({ error }, m = '') => {
    if (error) return draw('Не сохранилось: ' + error.message);
    try { await load(); } catch (e) { return draw('Перечитать не вышло: ' + e.message); }
    flash = m; draw();
  };
  const lock = () => $v.querySelectorAll('button, input[type=checkbox]').forEach(b => b.disabled = true);
  const line = lid => o.lines.find(l => l.id === lid);

  const bind = () => {
    const $ = s => $v.querySelector('#' + s);
    dirty = () => false;
    $v.querySelectorAll('[data-dq]').forEach(b => b.onclick = async () => {
      const l = line(+b.dataset.dq); if (l.qty <= 1) return; lock();
      after(await ctx.sb.from('group_order_lines').update({ qty: l.qty - 1 }).eq('id', l.id).select('id').then(chk0));
    });
    $v.querySelectorAll('[data-iq]').forEach(b => b.onclick = async () => {
      const l = line(+b.dataset.iq); lock();
      after(await ctx.sb.from('group_order_lines').update({ qty: l.qty + 1 }).eq('id', l.id).select('id').then(chk0));
    });
    $v.querySelectorAll('[data-rl]').forEach(b => b.onclick = async () => {
      const l = line(+b.dataset.rl), it = item(l);
      if (l.owner_id !== ctx.uid && !confirm(`Убрать строку «${it?.name || '—'}» у ${whoName(l.owner_id)}? Например, если товара не оказалось.`)) return;
      lock();
      after(await ctx.sb.from('group_order_lines').delete().eq('id', l.id).select('id').then(chk0), 'Строка убрана.');
    });
    $v.querySelectorAll('[data-add]').forEach(b => b.onclick = async () => {
      const r = prices.find(x => x.id === +b.dataset.add), qty = +b.dataset.qty || 1;
      lock();
      after(await addLine(r, qty), `«${item(r)?.name}» — в сборе.`);
    });
    $v.querySelectorAll('[data-pay]').forEach(b => b.onclick = async () => {
      const u = b.dataset.pay, paid = (o.paid || []).includes(u);
      lock();
      after(await ctx.sb.from('group_orders').update({ paid: paid ? o.paid.filter(x => x !== u) : [...(o.paid || []), u] }).eq('id', o.id).select('id').then(chk0));
    });
    $v.querySelectorAll('[data-rs]').forEach(b => b.onclick = async () => {
      const l = line(+b.dataset.rs), it = item(l);
      lock();
      const r = await restock({ l, it, k: l.product_id ? 'p' + l.product_id : 'e' + l.equipment_id });
      if (!r.error) { try { await ctx.reloadShelf(); } catch {} }
      after(r, r.error ? '' : `«${it.name}» — на полке.`);
    });
    $v.querySelectorAll('[data-st]').forEach(b => b.onclick = async () => {
      const s = b.dataset.st;
      const others = o.lines.filter(l => l.owner_id !== ctx.uid).length;
      if (s === 'заказан' && o.status === 'сбор' && !confirm(`Закрыть сбор? Строки заморозятся${others ? ` (у других — ${others})` : ''}; добавлять и править больше нельзя.\nДальше — оформить заказ на сайте магазина.`)) return;
      if (s === 'получен' && !confirm('Заказ получен? Участникам уйдёт письмо «забирайте». Полку это не меняет.')) return;
      if (s === 'сбор' && !confirm('Вернуть сбор? Участники снова смогут добавлять и править свои строки. Доставка и «оплатил» остаются.')) return;
      lock();
      const { error } = await ctx.sb.from('group_orders').update({ status: s }).eq('id', o.id).select('id').then(chk0);
      if (error) return draw('Не сохранилось: ' + error.message);
      let m = s === 'заказан' ? 'Сбор закрыт. Оформите заказ на сайте; доставку, если платная, впишите ниже.' : s === 'сбор' ? 'Сбор снова открыт.' : '';
      if (s === 'получен') { const n = await notify(ctx.sb, 'group_received', { id: o.id }); m = 'Получен. ' + (n.ok ? (n.sent ? `Письмо ушло участникам: ${n.sent}.` : '') : n.msg); }
      recount();
      after({ error: null }, m);
    });
    const $delo = $('g-delo');
    if ($delo) $delo.onclick = async () => {
      const others = o.lines.filter(l => l.owner_id !== ctx.uid);
      const who = [...new Set(others.map(l => whoName(l.owner_id)))].join(', ');
      if (!confirm(others.length ? `Удалить сбор? Строки участников (${others.length}: ${who}) уйдут вместе с ним. Писем об этом не будет — предупредите сами.` : 'Удалить сбор?')) return;
      lock();
      const { error } = await ctx.sb.from('group_orders').delete().eq('id', o.id).select('id').then(chk0);
      if (error) return draw('Не удалился: ' + error.message);
      flash = 'Сбор удалён.'; recount(); ctx.go('#/group');
    };
    // заметка и срок (организатор)
    const $nf = $('g-nf'), $n = $('g-note'), $u = $('g-until'), $ns = $('g-nsave');
    const $df = $('g-df'), $dl = $('g-del'), $ds = $('g-dsave');
    const nDirty = () => !!$nf && ($n.value.trim() !== (o.note || '') || ($u ? $u.value !== (o.until_date || '') : false));
    const dVal = () => { const t = ($dl?.value || '').trim().replace(',', '.'); return t === '' ? null : t; };
    const dDirty = () => !!$df && String(dVal() ?? '') !== String(o.delivery_eur ?? '') && !(dVal() != null && o.delivery_eur != null && +dVal() === +o.delivery_eur);
    dirty = () => nDirty() || dDirty();
    if ($nf) {
      const f = () => { $ns.hidden = !nDirty(); };
      $n.oninput = f; if ($u) $u.oninput = f;
      $nf.onsubmit = async ev => {
        ev.preventDefault(); if (!nDirty()) return; lock();
        const patch = { note: $n.value.trim() || null }; if ($u) patch.until_date = $u.value || null;
        after(await ctx.sb.from('group_orders').update(patch).eq('id', o.id).select('id').then(chk0), 'Сохранено.');
      };
    }
    if ($df) {
      $dl.oninput = () => { $ds.hidden = !dDirty(); };
      $df.onsubmit = async ev => {
        ev.preventDefault(); if (!dDirty()) return;
        const v = dVal();
        if (v != null && !(/^\d+(\.\d{1,2})?$/.test(v))) { $('g-derr').textContent = 'Сумма в евро: 4,90 — или пусто.'; return; }
        lock();
        after(await ctx.sb.from('group_orders').update({ delivery_eur: v == null ? null : +v }).eq('id', o.id).select('id').then(chk0), v == null ? 'Доставка убрана.' : 'Доставка — поровну между участниками.');
      };
    }
    const $q = $('g-q'), $find = $('g-find');
    if ($q) {
      const f = () => {
        q = $q.value; $find.innerHTML = findHtml();
        $find.querySelectorAll('[data-add]').forEach(b => b.onclick = async () => {
          const r = prices.find(x => x.id === +b.dataset.add); lock();
          after(await addLine(r, 1), `«${item(r)?.name}» — в сборе.`);
        });
      };
      $q.oninput = f; if (q) f();
    }
  };

  // строка в сбор; такая (товар × объём) у меня уже есть — прибавить «сколько»
  const addLine = async (r, qty) => {
    const k = { product_id: r.product_id || null, equipment_id: r.equipment_id || null };
    const same = o.lines.find(l => l.owner_id === ctx.uid && l.product_id === k.product_id && l.equipment_id === k.equipment_id && l.volume_ml === r.volume_ml);
    if (same) return ctx.sb.from('group_order_lines').update({ qty: same.qty + qty }).eq('id', same.id).select('id').then(chk0);
    return ctx.sb.from('group_order_lines').insert({ order_id: o.id, ...k, volume_ml: r.volume_ml,
      unit: r.unit || (k.equipment_id ? 'шт' : 'мл'), qty, price_eur: r.price_eur });
  };

  draw();
  window.scrollTo(0, 0);
}

// правка, которую база молча не пустила (0 строк, RLS), — не выдавать за успех
function chk0(res) {
  if (!res.error && Array.isArray(res.data) && !res.data.length)
    return { ...res, error: { message: 'база не дала — сбор уже закрыт или это не ваше. Откройте сбор заново.' } };
  return res;
}
