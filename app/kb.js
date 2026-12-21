// WWDC · «Знания» (kb.js, 0.32): производители, магазины, каналы и сайты, цены. 0.34: вкладки разделов — в шапке.
// Нужен 24_knowledge.sql (channels, kb_links; у brands — url, note; у prices — unit, наличие в магазине).
// Решено с пользователем 19.12:
//   * вносят и правят владелец и модераторы, друг смотрит;
//   * запись — название, ссылка, заметка; под ней «интересное»: коротко + ссылка («ролик про RW — линк»);
//   * производитель = бренд (тот же, что в форме средства), линейки не вносятся;
//   * в «Ценах» — все средства системы; нет цены — «цены нет», работе не мешает;
//   * у цены: единица мл / г (г — «за кг»), наличие в магазине (есть / нет сейчас / нет вообще;
//     у «нет вообще» цены может не быть), артикул необязателен, дата = когда проверены цена и наличие.
// В карточке средства — «Где купить» (mountPrices): от дешёвого литра; «нет вообще» — внизу.
// 0.35 (решено с пользователем 20.12, нужен 25_prices_experience.sql): цены вносит и правит любой участник;
// убирают владелец и модераторы; у строки — дата проверки и кто сохранял последним (updated_by).
// Решено Claude по умолчанию: удалить канал — только владелец (как всё общее); магазин и бренд
// из «Знаний» не удаляются (на них держатся цены, средства, заказы); «интересное» и цены убирают
// и модераторы (права — в 24); ссылка без http(s):// получает https:// сама.
// 0.40 (пользователь 20.12): у производителя, магазина, канала — КАРТОЧКА (#/kb/b|s|c/<id>): в списке
// название ведёт в карточку, сайт — значком-глобусом рядом с названием; в карточке — адрес сайта текстом,
// заметка, средства бренда / цены магазина, «интересное», «Править». Название производителя правится
// (имена его средств база пересоберёт сама; коды и QR те же). «Интересное»: одна запись — одна вещь,
// одна ссылка; записей сколько угодно; текст многострочный, можно только ссылку; после «Добавить»
// форма открывается снова — следующая запись.
// 0.41 (30_equipment.sql, пользователь 20.12): цены и у инструментов — та же таблица prices, у строки либо
// средство, либо инструмент; у инструмента единица «шт» (объём = штук в упаковке, «за штуку»). В «Ценах» —
// отдельным списком под средствами; в карточке магазина — вместе; «Где купить» — и в карточке инструмента.
// 0.42 (31_equipment_brands.sql): у инструмента бренд, как у средства — в карточке производителя «Инструменты · N»,
// в списке производителей — число; переименование бренда меняет имена и его инструментов (держит база).

import { t, tc, pl, vol } from './i18n.js';   // 0.49: двуязычность, «Знания»

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const ruDate = d => { if (!d) return ''; const x = new Date(d); return isNaN(x) ? '' : x.toLocaleDateString('ru-RU', { timeZone: 'Europe/Riga' }); };
const today = () => { const x = new Date(); return new Date(x.getTime() - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const eur = n => n == null ? '' : Number(n).toFixed(2).replace('.', ',') + ' €';
const num = s => { const t = String(s ?? '').trim().replace(',', '.'); return t === '' ? null : Number(t); };
const fixUrl = s => { const t = String(s ?? '').trim(); return !t ? null : /^https?:\/\//i.test(t) ? t : 'https://' + t.replace(/^\/+/, ''); };
const okUrl = s => !s || /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(s);
const KINDS = ['YouTube', 'сайт', 'прочее'];
const STOCK = ['есть', 'нет сейчас', 'нет вообще'];
const SECT = [['', 'Производители'], ['shops', 'Магазины'], ['channels', 'Каналы и сайты'], ['prices', 'Цены']];
const CARD = { b: ['brand', '', 'brands'], s: ['shop', 'shops', 'sups'], c: ['channel', 'channels', 'chans'] };   // буква адреса → вид, раздел, данные
const LETTER = { brand: 'b', shop: 's', channel: 'c' };
const FIELD = { brand: 'brand_id', shop: 'supplier_id', channel: 'channel_id' };
// значок «сайт» — глобус тонкой линией (рисунок Lucide «globe», ISC), цвет — как у текста
const GLOBE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>';

export function volText(v, unit) {
  if (v == null) return '';
  if (unit === 'шт') return v + ' шт.';
  if (unit === 'г') return v >= 1000 && v % 100 === 0 ? String(v / 1000).replace('.', ',') + ' кг' : v + ' г';
  return v >= 1000 && v % 100 === 0 ? String(v / 1000).replace('.', ',') + ' л' : v + ' мл';
}
const perText = r => r.per_l_eur == null || (r.unit === 'шт' && r.volume_ml === 1) ? '' : eur(r.per_l_eur) + t(r.unit === 'г' ? '/кг' : r.unit === 'шт' ? '/шт' : '/л');
const volShow = (v, unit) => vol(volText(v, unit));   // 0.49: на экране — «1 l»; volText (ключ заказов) — как был

const ctx = { sb: null, all: null, role: null, db: () => null, go: h => { location.hash = h; } };
export function setKbCtx(c) { Object.assign(ctx, c); }
const isEditor = () => ['владелец', 'модератор'].includes(ctx.role);
const isMember = () => ['владелец', 'модератор', 'друг'].includes(ctx.role);   // 0.35: цены правят все
const whoName = id => (id && ctx.db()?.who?.get(id)) || '';

// ---------------------------------------------------------------- несохранённое
let dirty = () => false;
export function kbCanLeave() {
  if (!dirty()) return true;
  if (!confirm(t('Правка не сохранена. Уйти и потерять её?'))) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

// ---------------------------------------------------------------- данные
// Без 24_knowledge.sql: нет channels / kb_links — «Знания» показывают производителей и магазины, правка выключена.
async function load() {
  const soft = p => p.catch(() => null);
  const [brands, sups, prices, chans, links, eqs] = await Promise.all([
    ctx.all('brands'), ctx.all('suppliers'), ctx.all('prices'), soft(ctx.all('channels')), soft(ctx.all('kb_links')),
    soft(ctx.all('equipment'))
  ]);
  const has24 = !!chans && !!links && brands.every(b => 'url' in b);
  for (const r of prices) if (!r.unit) r.unit = 'мл';
  // 0.41: без 30_equipment.sql у equipment нет grp — цен инструментов нет
  const has30 = !!eqs && (eqs.length ? 'grp' in eqs[0] : prices.length ? 'equipment_id' in prices[0] : false);
  const eqList = (eqs || []).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  return { brands, sups, prices, chans: chans || [], links: links || [], has24, has30, eqs: eqList, eqById: new Map(eqList.map(e => [e.id, e])) };
}

// цены одного средства: с ценой — по цене за литр (кг), потом «нет вообще»
function sortPrices(rows, supName) {
  return [...rows].sort((a, b) =>
    (a.stock === 'нет вообще') - (b.stock === 'нет вообще') ||
    (a.per_l_eur == null) - (b.per_l_eur == null) ||
    (a.unit === b.unit ? 0 : a.unit === 'мл' ? -1 : 1) ||
    (a.per_l_eur ?? 0) - (b.per_l_eur ?? 0) ||
    String(supName(a)).localeCompare(String(supName(b)), 'ru'));
}

function priceRow(r, label, canEdit) {
  const gone = r.stock === 'нет вообще';
  return `<li class="kb-pr${gone ? ' gone' : ''}" data-pid="${r.id}">
    <span class="kb-ps">${label}</span>
    ${gone ? `<span class="muted">${t('не продаёт')}</span>` : `
      <span>${esc(volShow(r.volume_ml, r.unit))}</span>
      <b>${esc(eur(r.price_eur))}</b>
      <span class="muted">${esc(perText(r))}</span>
      ${r.stock === 'нет сейчас' ? `<span class="kb-st">${tc('нет сейчас', 'наличие')}</span>` : r.stock === 'есть' ? `<span class="muted">${tc('есть', 'наличие')}</span>` : ''}`}
    ${r.sku ? `<span class="muted">${t('арт. {s}', { s: esc(r.sku) })}</span>` : ''}
    ${r.url ? `<a class="muted" href="${esc(r.url)}" target="_blank" rel="noopener">${t('ссылка')}</a>` : ''}
    ${r.price_date || whoName(r.updated_by) ? `<span class="muted kb-who">${esc([ruDate(r.price_date), whoName(r.updated_by)].filter(Boolean).join(' · '))}</span>` : ''}
    ${canEdit ? `<button type="button" class="link kb-ped">${t('править')}</button>` : ''}
  </li>`;
}

// ---------------------------------------------------------------- страница «Знания»
let state = null;           // { data, sect, open: {kind,id} | null, filter }

export async function showKb($v, sect = '', card = null) {
  dirty = () => false;
  $v.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  let data;
  try { data = await load(); }
  catch (e) { $v.innerHTML = `<div class="notice"><h2>${t('Не загрузилось')}</h2><p class="muted">${esc(e.message)}</p></div>`; return; }
  state = { data, sect: card ? CARD[card.k][1] : sect, card, filter: state?.filter || 'all', open: state?.open };
  draw($v);
}

function draw($v, msg = '') {
  const { data, sect } = state;
  const ed = isEditor() && data.has24;
  state.pe = isMember() && data.has24;              // 0.35: цены — все участники
  const counts = { '': data.brands.length, shops: data.sups.filter(s => !s.archived_at).length, channels: data.chans.length,
    prices: (ctx.db()?.list || []).filter(p => !p.archived_at).length };
  // 0.34: разделы «Знаний» — второй строкой шапки (app.js, NAV); здесь — заголовок раздела с числом
  const title = t((SECT.find(([k]) => k === sect) || SECT[0])[1]);
  if (state.card) {
    const [kind, , key] = CARD[state.card.k];
    const row = data[key].find(x => x.id === state.card.id);
    $v.innerHTML = `<div class="kb">
      <a class="back" href="#/kb${sect ? '/' + sect : ''}">← ${title}</a>
      ${!data.has24 ? `<div class="cwarn">${t('В базе ещё нет «Знаний»: запустить <b>24_knowledge.sql</b>.')}</div>` : ''}
      ${msg ? `<div class="flash">${msg}</div>` : ''}
      ${row ? cardHtml(kind, row, ed) : `<p>${t('Такой записи нет (удалена?).')}</p>`}
      <div class="err" id="kb-err"></div>
    </div>`;
    bind($v);
    return;
  }
  const body = sect === 'shops' ? shopsHtml(ed) : sect === 'channels' ? channelsHtml(ed) : sect === 'prices' ? pricesHtml(ed) : brandsHtml(ed);
  $v.innerHTML = `<div class="kb">
    <h1 class="ph">${title} <span class="muted">· ${counts[sect]}</span></h1>
    ${!data.has24 ? `<div class="cwarn">${ctx.role === 'друг' ? t('В базе ещё нет «Знаний»: запустить <b>24_knowledge.sql</b> (SQL Editor, роль postgres). До этого — только просмотр.')
      : t('В базе ещё нет «Знаний»: запустить <b>24_knowledge.sql</b> (SQL Editor, роль postgres). До этого — только просмотр, правка выключена.')}</div>` : ''}
    ${msg ? `<div class="flash">${msg}</div>` : ''}
    ${body}
    <div class="err" id="kb-err"></div>
  </div>`;
  bind($v);
}

// «интересное» под записью
function linksHtml(field, id, ed) {
  const rows = state.data.links.filter(l => l[field] === id).sort((a, b) => a.id - b.id);
  return `<ul class="kb-links">${rows.map(l => `<li>
      ${l.url && l.body === shortUrl(l.url) ? '' : `<span class="kb-lb">${esc(l.body)}</span>`}${l.url ? `${l.body === shortUrl(l.url) ? '' : ' — '}<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(shortUrl(l.url))}</a>` : ''}
      ${ed ? `<button type="button" class="link kb-ldel" data-lid="${l.id}" title="${t('убрать')}">✕</button>` : ''}</li>`).join('')}</ul>
    ${ed ? `<button type="button" class="link kb-ladd" data-f="${field}" data-id="${id}">${t('+ интересное')}</button>` : ''}
    <div class="kb-slot" data-slot="l-${field}-${id}"></div>`;
}
const shortUrl = u => String(u).replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '').slice(0, 60);
const nameLink = (name, url) => url ? `<a class="kb-n" href="${esc(url)}" target="_blank" rel="noopener">${esc(name)}</a>` : `<span class="kb-n">${esc(name)}</span>`;
// 0.40: название → карточка; сайт — значком рядом
const web = url => url ? `<a class="kb-web" href="${esc(url)}" target="_blank" rel="noopener" title="${t('сайт: {u}', { u: esc(shortUrl(url)) })}" aria-label="${t('сайт')}">${GLOBE}</a>` : '';
const entryLink = (kind, row, cls = 'kb-n') => row
  ? `<a class="${cls}" href="#/kb/${LETTER[kind]}/${row.id}">${esc(row.name)}</a>${web(row.url)}` : '<span class="kb-n">—</span>';
const nLinks = (kind, id) => state.data.links.filter(l => l[FIELD[kind]] === id).length;
const linksMeta = (kind, id) => { const n = state.data.has24 ? nLinks(kind, id) : 0; return n ? `<span class="muted">${t('· интересное: {n}', { n })}</span>` : ''; };

function brandsHtml(ed) {
  const prods = ctx.db()?.list || [];
  const list = [...state.data.brands].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  return `${ed ? `<div class="kb-top"><button type="button" class="btn ghost small" id="kb-new" data-kind="brand">${t('+ производитель')}</button><div class="kb-slot" data-slot="new"></div></div>` : ''}
    <ul class="kb-list">${list.map(b => {
      const n = prods.filter(p => p.brand_id === b.id && !p.archived_at).length;
      const ne = state.data.eqs.filter(e => e.brand_id === b.id && !e.archived_at).length;
      return `<li class="kb-e" id="kb-b${b.id}">
        <div class="kb-h">${entryLink('brand', b)}
          <span class="muted">· ${n ? t('средств в базе: {n}', { n }) : t('в базе средств нет')}${ne ? t(' · инструментов: {n}', { n: ne }) : ''}</span>
          ${!b.url ? `<span class="muted">${t('· сайт не указан')}</span>` : ''}${linksMeta('brand', b.id)}</div>
      </li>`; }).join('')}</ul>`;
}

function shopsHtml(ed) {
  const prods = new Map((ctx.db()?.list || []).map(p => [p.id, p]));
  const list = state.data.sups.filter(s => !s.archived_at).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  return `${ed ? `<div class="kb-top"><button type="button" class="btn ghost small" id="kb-new" data-kind="shop">${t('+ магазин')}</button><div class="kb-slot" data-slot="new"></div></div>` : ''}
    ${list.length ? '' : `<p class="muted">${t('Магазинов пока нет.')}</p>`}
    <ul class="kb-list">${list.map(s => {
      const pr = state.data.prices.filter(r => r.supplier_id === s.id && (prods.has(r.product_id) || state.data.eqById.has(r.equipment_id)));
      return `<li class="kb-e" id="kb-s${s.id}">
        <div class="kb-h">${entryLink('shop', s)}
          <span class="muted">${t('· цен: {n}', { n: pr.length })}</span>
          ${s.free_shipping_from != null ? `<span class="muted">${t('· бесплатная доставка от {s}', { s: esc(eur(s.free_shipping_from)) })}</span>` : ''}${linksMeta('shop', s.id)}</div>
      </li>`; }).join('')}</ul>`;
}

function channelsHtml(ed) {
  const list = [...state.data.chans].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.name.localeCompare(b.name, 'ru'));
  return `${ed ? `<div class="kb-top"><button type="button" class="btn ghost small" id="kb-new" data-kind="channel">${t('+ канал или сайт')}</button><div class="kb-slot" data-slot="new"></div></div>` : ''}
    ${list.length ? '' : `<p class="muted">${state.data.has24 ? t('Каналов и сайтов пока нет.') : ''}</p>`}
    <ul class="kb-list">${list.map(c => `<li class="kb-e" id="kb-c${c.id}">
        <div class="kb-h"><span class="badge muted-b">${esc(tc(c.kind, 'вид канала'))}</span>${entryLink('channel', c)}${linksMeta('channel', c.id)}</div>
      </li>`).join('')}</ul>`;
}

// ---------------------------------------------------------------- карточка (0.40)
function cardHtml(kind, row, ed) {
  const L = LETTER[kind];
  let body = '';
  if (kind === 'brand') {
    const ps = (ctx.db()?.list || []).filter(p => p.brand_id === row.id && !p.archived_at).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    const es = state.data.eqs.filter(e => e.brand_id === row.id && !e.archived_at);
    body = `<h2>${t('Средства в базе · {n}', { n: ps.length })}</h2>${ps.length ? `<ul class="kb-plist">${ps.map(p => `<li><a href="#/p/${esc(p.code)}">${esc(p.name)}</a></li>`).join('')}</ul>` : `<p class="muted">${t('Нет.')}</p>`}
      ${es.length ? `<h2>${t('Инструменты · {n}', { n: es.length })}</h2><ul class="kb-plist">${es.map(e => `<li><a href="#/eq/${e.id}">${esc(e.name)}</a></li>`).join('')}</ul>` : ''}`;
  }
  if (kind === 'shop') {
    const prods = new Map((ctx.db()?.list || []).map(p => [p.id, p]));
    const pr = state.data.prices.filter(r => r.supplier_id === row.id && prods.has(r.product_id))
      .sort((a, b) => prods.get(a.product_id).name.localeCompare(prods.get(b.product_id).name, 'ru'));
    const eqs = state.data.eqById;                                       // 0.41: цены инструментов — следом
    const pe = state.data.prices.filter(r => r.supplier_id === row.id && eqs.has(r.equipment_id))
      .sort((a, b) => eqs.get(a.equipment_id).name.localeCompare(eqs.get(b.equipment_id).name, 'ru'));
    body = `${row.free_shipping_from != null ? `<div class="kb-note">${t('Бесплатная доставка от {s}', { s: esc(eur(row.free_shipping_from)) })}</div>` : ''}
      ${row.contact ? `<div class="muted kb-note">${esc(row.contact)}</div>` : ''}
      <div class="kb-e kb-cprices"><h2>${t('Цены · {n}', { n: pr.length + pe.length })}</h2>
        <ul class="kb-prices">${pr.map(r => priceRow(r, `<a href="#/p/${esc(prods.get(r.product_id).code)}">${esc(prods.get(r.product_id).name)}</a>`, state.pe)).join('')}${
          pe.map(r => priceRow(r, `<a href="#/eq/${r.equipment_id}">${esc(eqs.get(r.equipment_id).name)}</a>`, state.pe)).join('')}</ul>
        ${state.pe ? `<button type="button" class="link kb-padd" data-sup="${row.id}">${t('+ цена')}</button>` : ''}
        <div class="kb-slot" data-slot="p-s${row.id}"></div></div>`;
  }
  return `<article class="kb-card" id="kb-${L}${row.id}">
    <h1 class="ph">${kind === 'channel' ? `<span class="badge muted-b">${esc(tc(row.kind, 'вид канала'))}</span> ` : ''}${esc(row.name)}</h1>
    <div class="kb-site">${row.url ? `<a href="${esc(row.url)}" target="_blank" rel="noopener">${GLOBE} ${esc(shortUrl(row.url))}</a>` : `<span class="muted">${t('сайт не указан')}</span>`}</div>
    ${row.note ? `<div class="text kb-note">${esc(row.note)}</div>` : ''}
    ${ed ? `<div class="actions"><button type="button" class="btn ghost small kb-ed" data-kind="${kind}" data-id="${row.id}">${t('Править')}</button></div>` : ''}
    <div class="kb-slot" data-slot="e-${kind}-${row.id}"></div>
    ${body}
    ${state.data.has24 ? `<h2>${t('Интересное · {n}', { n: nLinks(kind, row.id) })}</h2>${linksHtml(FIELD[kind], row.id, ed)}` : ''}
  </article>`;
}

function pricesHtml(ed) {
  const sup = new Map(state.data.sups.map(s => [s.id, s]));
  const by = new Map();
  for (const r of state.data.prices) { if (!by.has(r.product_id)) by.set(r.product_id, []); by.get(r.product_id).push(r); }
  const all = (ctx.db()?.list || []).filter(p => !p.archived_at);
  const none = all.filter(p => !(by.get(p.id) || []).some(r => r.price_eur != null));
  const list = state.filter === 'none' ? none : all;
  const supName = r => sup.get(r.supplier_id)?.name || '—';
  return `<div class="chips kb-f">
      <button type="button" class="code${state.filter === 'all' ? ' on' : ''}" data-flt="all">${t('все · {n}', { n: all.length })}</button>
      <button type="button" class="code${state.filter === 'none' ? ' on' : ''}" data-flt="none">${t('без цен · {n}', { n: none.length })}</button>
      ${state.data.has30 ? `<button type="button" class="code" data-jump="kb-eqh">${t('инструменты ↓')}</button>` : ''}
    </div>
    <ul class="kb-list">${list.map(p => {
      const rows = sortPrices(by.get(p.id) || [], supName);
      return `<li class="kb-e">
        <div class="kb-h"><a class="kb-n" href="#/p/${esc(p.code)}">${esc(p.name)}</a></div>
        ${rows.length ? `<ul class="kb-prices">${rows.map(r => priceRow(r, entryLink('shop', sup.get(r.supplier_id), ''), state.pe)).join('')}</ul>`
          : `<div class="muted kb-note">${t('цены нет')}</div>`}
        ${state.pe ? `<button type="button" class="link kb-padd" data-prod="${p.id}">${t('+ цена')}</button>` : ''}
        <div class="kb-slot" data-slot="p-p${p.id}"></div>
      </li>`; }).join('')}</ul>
    ${eqPricesHtml(sup, supName)}`;
}

// 0.41: инструменты — тем же видом, под средствами
function eqPricesHtml(sup, supName) {
  if (!state.data.has30) return '';
  const by = new Map();
  for (const r of state.data.prices) if (r.equipment_id) { if (!by.has(r.equipment_id)) by.set(r.equipment_id, []); by.get(r.equipment_id).push(r); }
  const all = state.data.eqs.filter(e => !e.archived_at);
  const none = all.filter(e => !(by.get(e.id) || []).some(r => r.price_eur != null));
  const list = state.filter === 'none' ? none : all;
  return `<h2 class="kb-eqh" id="kb-eqh">${t('Инструменты')} <span class="muted">· ${state.filter === 'none' ? t('без цен {n}', { n: none.length }) : all.length}</span></h2>
    ${list.length ? '' : `<p class="muted">${t('Нет.')}</p>`}
    <ul class="kb-list">${list.map(e => {
      const rows = sortPrices(by.get(e.id) || [], supName);
      return `<li class="kb-e">
        <div class="kb-h"><a class="kb-n" href="#/eq/${e.id}">${esc(e.name)}</a></div>
        ${rows.length ? `<ul class="kb-prices">${rows.map(r => priceRow(r, entryLink('shop', sup.get(r.supplier_id), ''), state.pe)).join('')}</ul>`
          : `<div class="muted kb-note">${t('цены нет')}</div>`}
        ${state.pe ? `<button type="button" class="link kb-padd" data-eq="${e.id}">${t('+ цена')}</button>` : ''}
        <div class="kb-slot" data-slot="p-e${e.id}"></div>
      </li>`; }).join('')}</ul>`;
}

// ---------------------------------------------------------------- действия
function bind($v) {
  const $err = $v.querySelector('#kb-err');
  const slot = k => $v.querySelector(`[data-slot="${k}"]`);
  const busy = () => { if (dirty()) { $err.textContent = t('Сначала сохраните или отмените открытую правку.'); return true; } $err.textContent = ''; return false; };
  const after = async (msg, reopen = null) => {
    dirty = () => false; try { state.data = await load(); } catch (e) { $err.textContent = e.message; return; }
    draw($v, msg);
    if (reopen) { const b = $v.querySelector(`.kb-ladd[data-f="${reopen.f}"][data-id="${reopen.id}"]`); b?.click(); }   // следующая запись
  };

  $v.querySelectorAll('[data-flt]').forEach(b => b.onclick = () => { state.filter = b.dataset.flt; draw($v); });
  $v.querySelectorAll('[data-jump]').forEach(b => b.onclick = () => document.getElementById(b.dataset.jump)?.scrollIntoView());
  $v.querySelectorAll('details[data-open]').forEach(d => d.ontoggle = () => { if (d.open) state.open = d.dataset.open; else if (state.open === d.dataset.open) state.open = null; });
  $v.querySelectorAll('.kb-cat').forEach(a => a.onclick = () => { try { sessionStorage.setItem('wwdc.catq', a.dataset.q); } catch {} });

  const $new = $v.querySelector('#kb-new');
  if ($new) $new.onclick = () => { if (busy()) return; entryForm(slot('new'), $new.dataset.kind, null, after); };
  $v.querySelectorAll('.kb-ed').forEach(b => b.onclick = () => {
    if (busy()) return;
    const k = b.dataset.kind, id = +b.dataset.id;
    const row = (k === 'brand' ? state.data.brands : k === 'shop' ? state.data.sups : state.data.chans).find(x => x.id === id);
    entryForm(slot(`e-${k}-${id}`), k, row, after);
  });
  $v.querySelectorAll('.kb-ladd').forEach(b => b.onclick = () => {
    if (busy()) return;
    linkForm(slot(`l-${b.dataset.f}-${b.dataset.id}`), b.dataset.f, +b.dataset.id, after);
  });
  $v.querySelectorAll('.kb-ldel').forEach(b => b.onclick = async () => {
    const l = state.data.links.find(x => x.id === +b.dataset.lid);
    if (!confirm(t('Убрать «{b}»?', { b: l.body.slice(0, 80) }))) return;
    const { data, error } = await ctx.sb.from('kb_links').delete().eq('id', l.id).select('id');
    if (error || !data?.length) { $err.textContent = t('Не убралось: {e}', { e: error?.message || t('база не дала') }); return; }
    after(t('Убрано.'));
  });
  $v.querySelectorAll('.kb-padd').forEach(b => b.onclick = () => {
    if (busy()) return;
    const sup = b.dataset.sup ? +b.dataset.sup : null, prod = b.dataset.prod ? +b.dataset.prod : null, eq = b.dataset.eq ? +b.dataset.eq : null;
    priceForm(slot(sup ? `p-s${sup}` : eq ? `p-e${eq}` : `p-p${prod}`), eq ? { equipment_id: eq, unit: 'шт' } : { supplier_id: sup, product_id: prod }, state.data, after);
  });
  $v.querySelectorAll('.kb-ped').forEach(b => b.onclick = () => {
    if (busy()) return;
    const r = state.data.prices.find(x => x.id === +b.closest('[data-pid]').dataset.pid);
    const $s = b.closest('.kb-e').querySelector('[data-slot^="p-"]');
    priceForm($s, r, state.data, after);
  });
}

// ---------------------------------------------------------------- формы
const val = ($f, id) => $f.querySelector('#' + id)?.value.trim() ?? '';
function watch($f, read) {
  const first = JSON.stringify(read());
  dirty = () => $f.isConnected && JSON.stringify(read()) !== first;
}
function closeForm($slot) { dirty = () => false; $slot.innerHTML = ''; }

function entryForm($slot, kind, row, after) {
  const isNew = !row;
  const title = t({ brand: isNew ? 'Новый производитель' : 'Производитель', shop: isNew ? 'Новый магазин' : 'Магазин', channel: isNew ? 'Новый канал или сайт' : 'Канал или сайт' }[kind]);
  $slot.innerHTML = `<form class="pedit cform kb-form" autocomplete="off">
    <h2>${title}</h2>
    ${kind === 'channel' ? `<label>${t('Вид')}</label><div class="seg" id="f-kind">${KINDS.map(k => `<button type="button" data-k="${k}"${(row?.kind || 'YouTube') === k ? ' class="on"' : ''}>${tc(k, 'вид канала')}</button>`).join('')}</div>` : ''}
    ${true ? `<label for="f-name">${t('Название')}${kind === 'brand' ? ` <span class="muted">${t('— полностью, как пишет производитель; встанет в начало имени его средств')}</span>` : ''}</label><input type="text" id="f-name" maxlength="${kind === 'brand' ? 40 : 120}" value="${esc(row?.name || '')}" placeholder="${kind === 'brand' ? 'Auto Finesse' : kind === 'shop' ? 'CarCare.lv' : 'Pan The Organizer'}">` : `<label>Название</label><div>${esc(row.name)} <span class="muted">— название и «полностью» правятся в форме средства</span></div>`}
    <label for="f-url">${t(kind === 'channel' ? 'Ссылка' : 'Сайт')}</label><input type="text" id="f-url" maxlength="500" value="${esc(row?.url || '')}" placeholder="${kind === 'channel' ? 'youtube.com/@…' : 'example.com'}">
    ${kind === 'shop' ? `<div class="two"><div><label for="f-free">${t('Бесплатная доставка от, €')}</label><input type="text" id="f-free" inputmode="decimal" value="${row?.free_shipping_from ?? ''}" placeholder="50"></div>
      <div><label for="f-cont">${t('Контакт')}</label><input type="text" id="f-cont" maxlength="200" value="${esc(row?.contact || '')}"></div></div>` : ''}
    <label for="f-note">${t('Заметка')}</label><textarea id="f-note" rows="2" maxlength="2000">${esc(row?.note || '')}</textarea>
    <div class="actions"><button class="btn small" type="submit">${t('Сохранить')}</button><button class="btn ghost small" type="button" id="f-cancel">${t('Отмена')}</button>
      ${kind === 'channel' && row && ctx.role === 'владелец' ? `<button class="btn ghost small danger right" type="button" id="f-del">${t('Удалить')}</button>` : ''}</div>
    <div class="err" id="f-err"></div>
  </form>`;
  const $f = $slot.querySelector('form');
  let k = row?.kind || 'YouTube';
  $f.querySelectorAll('#f-kind button').forEach(b => b.onclick = () => { k = b.dataset.k; $f.querySelectorAll('#f-kind button').forEach(x => x.classList.toggle('on', x === b)); });
  const read = () => {
    const o = { url: fixUrl(val($f, 'f-url')), note: val($f, 'f-note') || null };
    o.name = val($f, 'f-name');
    if (kind === 'shop') { o.free_shipping_from = num(val($f, 'f-free')); o.contact = val($f, 'f-cont') || null; }
    if (kind === 'channel') o.kind = k;
    return o;
  };
  watch($f, read);
  // 0.40: название производителя меняет имена его средств — сказать заранее
  const nProd = kind === 'brand' && row ? [...(ctx.db()?.list || []).filter(p => p.brand_id === row.id),
    ...state.data.eqs.filter(e => e.brand_id === row.id)] : [];       // 0.42: и инструменты
  if (nProd.length) {
    $f.querySelector('#f-name').insertAdjacentHTML('afterend', '<div class="hint" id="f-nameh"></div>');
    const ex = nProd.find(p => !p.archived_at) || nProd[0];
    $f.querySelector('#f-name').oninput = e => {
      const v = e.target.value.trim();
      $f.querySelector('#f-nameh').innerHTML = v && v !== row.name
        ? `<span class="cwarn">${t('У {n} средств и инструментов имя поменяется: «{a}» → «{b}». Коды карточек и QR — те же.', { n: nProd.length, a: esc(ex.name), b: esc(v + ' ' + (ex.title || ex.name.slice(row.name.length + 1))) })}</span>` : '';
    };
  }
  ($f.querySelector('#f-name') || $f.querySelector('#f-url')).focus();
  $f.querySelector('#f-cancel').onclick = () => closeForm($slot);
  const $del = $f.querySelector('#f-del');
  if ($del) $del.onclick = async () => {
    const n = state.data.links.filter(l => l.channel_id === row.id).length;
    if (!confirm(n ? t('Удалить «{a}» и его «интересное» ({n})?', { a: row.name, n }) : t('Удалить «{a}»?', { a: row.name }))) return;
    const { data, error } = await ctx.sb.from('channels').delete().eq('id', row.id).select('id');
    if (error || !data?.length) { $f.querySelector('#f-err').textContent = t('Не удалилось: {e}', { e: error?.message || t('база не дала') }); return; }
    dirty = () => false;
    if (state.card) { state.card = null; ctx.go('#/kb/channels'); return; }
    after(t('«{a}» удалён.', { a: esc(row.name) }));
  };
  $f.onsubmit = async ev => {
    ev.preventDefault();
    const o = read(), $e = $f.querySelector('#f-err');
    if ('name' in o && !o.name) { $e.textContent = t('Нужно название.'); return; }
    if (!okUrl(o.url)) { $e.textContent = t('Ссылка не похожа на адрес сайта.'); return; }
    if (kind === 'shop' && (Number.isNaN(o.free_shipping_from) || o.free_shipping_from < 0)) { $e.textContent = t('Доставка — сумма в евро (50 или 49,90).'); return; }
    if (!isNew && !dirty()) return closeForm($slot);
    if (nProd.length && o.name !== row.name && !confirm(t('Переименовать «{a}» в «{b}»? Имена {n} средств поменяются.', { a: row.name, b: o.name, n: nProd.length }))) return;
    const table = { brand: 'brands', shop: 'suppliers', channel: 'channels' }[kind];
    const $b = $f.querySelector('[type=submit]'); $b.disabled = true; $b.textContent = t('Сохраняю…');
    const { error } = isNew ? await ctx.sb.from(table).insert(o) : await ctx.sb.from(table).update(o).eq('id', row.id);
    if (error) {
      $b.disabled = false; $b.textContent = t('Сохранить');
      $e.textContent = error.code === '23505' ? t('«{a}» уже есть.', { a: o.name }) : t('Не сохранилось: {e}', { e: error.message });
      return;
    }
    if (nProd.length && o.name !== row.name) await ctx.reloadCatalog?.();   // имена средств — новые
    after(isNew ? t('«{a}» добавлен.', { a: esc(o.name) }) : t('Сохранено.'));
  };
}

function linkForm($slot, field, id, after) {
  $slot.innerHTML = `<form class="pedit cform kb-form" autocomplete="off">
    <label for="l-body">${t('Что интересного')} <span class="muted">${t('— можно абзацем; одна запись — одна вещь')}</span></label><textarea id="l-body" rows="2" maxlength="2000" placeholder="${t('ролик про RW, разбор лестницы очистки…')}"></textarea>
    <label for="l-url">${t('Ссылка')} <span class="muted">${t('— одна на запись; ещё ссылка — ещё запись')}</span></label><input type="text" id="l-url" maxlength="500" placeholder="youtu.be/…">
    <div class="actions"><button class="btn small" type="submit">${t('Добавить')}</button><button class="btn ghost small" type="button" id="l-cancel">${t('Отмена')}</button></div>
    <div class="err" id="l-err"></div>
  </form>`;
  const $f = $slot.querySelector('form');
  const read = () => ({ body: val($f, 'l-body'), url: fixUrl(val($f, 'l-url')) });
  watch($f, read);
  $f.querySelector('#l-body').focus();
  $f.querySelector('#l-cancel').onclick = () => closeForm($slot);
  $f.onsubmit = async ev => {
    ev.preventDefault();
    const o = read(), $e = $f.querySelector('#l-err');
    if (!o.body && !o.url) { $e.textContent = t('Напишите, что там, или вставьте ссылку.'); return; }
    if (!okUrl(o.url)) { $e.textContent = t('Ссылка не похожа на адрес сайта.'); return; }
    if (!o.body) o.body = shortUrl(o.url);                    // только ссылка — в списке адрес
    const { error } = await ctx.sb.from('kb_links').insert({ ...o, [field]: id });
    if (error) { $e.textContent = t('Не сохранилось: {e}', { e: error.message }); return; }
    after(t('Добавлено. Следующая запись — ниже; не нужна — «Отмена».'), { f: field, id });
  };
}

// цена: из магазина (выбрать средство или инструмент), из средства / инструмента (выбрать магазин) или правка строки
// 0.41: у инструмента единица «шт», объём = штук в упаковке
function priceForm($slot, cur, data, after) {
  const isNew = !cur.id;
  const prods = (ctx.db()?.list || []).filter(p => !p.archived_at || p.id === cur.product_id);
  const eqs = (data.eqs || []).filter(e => !e.archived_at || e.id === cur.equipment_id);
  const sups = data.sups.filter(s => !s.archived_at || s.id === cur.supplier_id).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  const fixTgt = !isNew || cur.product_id || cur.equipment_id, fixSup = !isNew || cur.supplier_id;
  const tName = cur.equipment_id ? eqs.find(e => e.id === cur.equipment_id)?.name : prods.find(p => p.id === cur.product_id)?.name;
  const sName = sups.find(s => s.id === cur.supplier_id)?.name;
  const tgtOpts = `<option value="">${t('— выбрать —')}</option><optgroup label="${t('Средства')}">${prods.map(p => `<option value="p:${p.id}">${esc(p.name)}</option>`).join('')}</optgroup>${
    data.has30 && eqs.length ? `<optgroup label="${t('Инструменты')}">${eqs.map(e => `<option value="e:${e.id}">${esc(e.name)}</option>`).join('')}</optgroup>` : ''}`;
  $slot.innerHTML = `<form class="pedit cform kb-form kb-pform" autocomplete="off">
    <h2>${t(isNew ? 'Новая цена' : 'Цена')}</h2>
    ${fixTgt ? `<div class="muted">${esc(tName || '')}${fixSup ? ' · ' + esc(sName || '') : ''}</div>` : `<label for="p-prod">${t('Средство или инструмент')}</label>
      <select id="p-prod" class="full">${tgtOpts}</select>`}
    ${fixSup && !fixTgt ? `<div class="muted">${esc(sName || '')}</div>` : ''}
    ${!fixSup ? `<label for="p-sup">${t('Магазин')}</label><select id="p-sup"><option value="">${t('— выбрать —')}</option>${sups.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>` : ''}
    <label>${t('Наличие в магазине')}</label>
    <div class="seg" id="p-stock"><button type="button" data-s="">${t('не отмечено')}</button>${STOCK.map(s => `<button type="button" data-s="${s}">${tc(s, 'наличие')}</button>`).join('')}</div>
    <div class="kb-pnum">
      <div><label for="p-vol" id="p-vlab">${t('Объём')}</label><span class="kb-inl"><input type="text" id="p-vol" inputmode="numeric" value="${cur.volume_ml ?? ''}" placeholder="1000">
        <select id="p-unit"><option value="мл"${cur.unit !== 'г' ? ' selected' : ''}>${t('мл')}</option><option value="г"${cur.unit === 'г' ? ' selected' : ''}>${t('г')}</option></select><span id="p-pcs" class="muted" hidden>${t('шт.')}</span></span></div>
      <div><label for="p-price">${t('Цена, €')}</label><input type="text" id="p-price" inputmode="decimal" value="${cur.price_eur != null ? String(cur.price_eur).replace('.', ',') : ''}" placeholder="8,60"></div>
      <div><label for="p-date">${t('Проверено')}</label><input type="date" id="p-date" value="${esc(cur.price_date || (isNew ? today() : ''))}"></div>
    </div>
    <div class="hint" id="p-hint"></div>
    <div class="two"><div><label for="p-sku">${t('Артикул')} <span class="muted">${t('— необязательно')}</span></label><input type="text" id="p-sku" maxlength="80" value="${esc(cur.sku || '')}"></div>
      <div><label for="p-url">${t('Ссылка на товар')}</label><input type="text" id="p-url" maxlength="500" value="${esc(cur.url || '')}"></div></div>
    <div class="actions"><button class="btn small" type="submit">${t('Сохранить')}</button><button class="btn ghost small" type="button" id="p-cancel">${t('Отмена')}</button>
      ${!isNew && isEditor() ? `<button class="btn ghost small danger right" type="button" id="p-del">${t('Убрать цену')}</button>` : ''}</div>
    <div class="err" id="p-err"></div>
  </form>`;
  const $f = $slot.querySelector('form'), $ = id => $f.querySelector('#' + id);
  let stock = cur.stock || '';
  const target = () => {
    if (fixTgt) return { product_id: cur.equipment_id ? null : cur.product_id, equipment_id: cur.equipment_id || null };
    const [k, id] = ($('p-prod').value || ':').split(':');
    return { product_id: k === 'p' ? +id : null, equipment_id: k === 'e' ? +id : null };
  };
  const isEq = () => !!target().equipment_id;
  const layout = () => {                                  // инструмент — штуки; средство — мл / г
    const e = isEq();
    $('p-unit').hidden = e; $('p-pcs').hidden = !e;
    $('p-vlab').textContent = t(e ? 'Штук в упаковке' : 'Объём');
    $('p-vol').placeholder = e ? '1' : '1000';
    if (e && isNew && !$('p-vol').value) $('p-vol').value = '1';
  };
  const paint = () => $f.querySelectorAll('#p-stock button').forEach(b => b.classList.toggle('on', b.dataset.s === stock));
  const read = () => ({
    ...target(),
    supplier_id: fixSup ? cur.supplier_id : +($('p-sup').value) || null,
    stock: stock || null, volume_ml: num(val($f, 'p-vol')), unit: isEq() ? 'шт' : $('p-unit').value, price_eur: num(val($f, 'p-price')),
    price_date: $('p-date').value || null, sku: val($f, 'p-sku') || null, url: fixUrl(val($f, 'p-url'))
  });
  const hint = () => {
    const o = read(); $('p-err').textContent = '';
    $('p-hint').textContent = stock === 'нет вообще' ? t(isEq() ? 'Магазин это не продаёт — цену можно не писать.' : 'Магазин это средство не продаёт — объём и цену можно не писать.')
      : o.price_eur > 0 && o.volume_ml > 0 ? (o.unit === 'шт' ? (o.volume_ml > 1 ? `= ${eur(Math.round(o.price_eur * 100 / o.volume_ml) / 100)}${t('/шт')}` : '')
        : `= ${eur(Math.round(o.price_eur * 100000 / o.volume_ml) / 100)}${t(o.unit === 'г' ? '/кг' : '/л')}`) : '';
  };
  $f.querySelectorAll('#p-stock button').forEach(b => b.onclick = () => { stock = b.dataset.s; paint(); hint(); });
  $f.oninput = hint; $f.onchange = () => { layout(); hint(); };
  layout(); paint(); hint(); watch($f, read);
  ($f.querySelector('select:not([hidden])') || $('p-vol')).focus();
  $('p-cancel').onclick = () => closeForm($slot);
  const $del = $('p-del');
  if ($del) $del.onclick = async () => {
    if (!confirm(t('Убрать эту цену?'))) return;
    const { data: d, error } = await ctx.sb.from('prices').delete().eq('id', cur.id).select('id');
    if (error || !d?.length) { $('p-err').textContent = t('Не убралось: {e}', { e: error?.message || t('база не дала') }); return; }
    after(t('Цена убрана.'));
  };
  $f.onsubmit = async ev => {
    ev.preventDefault();
    const o = read(), $e = $('p-err'), gone = o.stock === 'нет вообще', pcs = o.unit === 'шт';
    if (!o.product_id && !o.equipment_id) { $e.textContent = t('Выберите средство или инструмент.'); return; }
    if (!o.supplier_id) { $e.textContent = t('Выберите магазин.'); return; }
    if (o.volume_ml != null && !(Number.isInteger(o.volume_ml) && o.volume_ml > 0)) { $e.textContent = t(pcs ? 'Штук в упаковке — целое число (1, 5, 10).' : 'Объём — целое число мл или г (1000, 500, 200).'); return; }
    if (o.price_eur != null && !(o.price_eur >= 0 && o.price_eur < 1e6)) { $e.textContent = t('Цена — число в евро (8,60).'); return; }
    if (!gone && (o.volume_ml == null || o.price_eur == null)) { $e.textContent = t(pcs ? 'Нужны цена и число штук (или наличие «нет вообще»).' : 'Нужны объём и цена (или наличие «нет вообще»).'); return; }
    if (!okUrl(o.url)) { $e.textContent = t('Ссылка не похожа на адрес сайта.'); return; }
    if (!isNew && !dirty()) return closeForm($slot);
    if (!pcs) delete o.equipment_id;                     // до 30 столбца нет — у средства его и не шлём
    const $b = $f.querySelector('[type=submit]'); $b.disabled = true; $b.textContent = t('Сохраняю…');
    let { data: saved, error } = isNew ? await ctx.sb.from('prices').insert(o).select('id') : await ctx.sb.from('prices').update(o).eq('id', cur.id).select('id');
    if (!error && !saved?.length) error = { code: '42501', message: t('база не дала записать') };   // правка без прав — 0 строк без ошибки
    if (error) {
      $b.disabled = false; $b.textContent = t('Сохранить');
      $e.textContent = error.code === '23505' ? t(pcs ? 'Такая цена (инструмент, магазин, штук) уже есть — поправьте её.' : 'Такая цена (средство, магазин, объём) уже есть — поправьте её.')
        : pcs && /equipment_id|prices_unit|one_target/.test(error.message) ? t('База старая: запустить 30_equipment.sql.')
        : /unit|stock|prices_need/.test(error.message) ? t('База старая: запустить 24_knowledge.sql.')
        : !isEditor() && (error.code === '42501' || /row-level security/i.test(error.message)) ? t('База ещё не пускает друзей к ценам: владельцу — запустить 25_prices_experience.sql.')
        : t('Не сохранилось: {e}', { e: error.message });
      return;
    }
    after(t('Цена сохранена.'));
  };
}

// ---------------------------------------------------------------- «Где купить» в карточке средства и инструмента
// t — средство из каталога или инструмент ({ id, name, eq: true }) — 0.41
export async function mountPrices($box, tg) {
  const draw = async (msg = '') => {
    let data;
    try { data = await load(); } catch (e) { $box.innerHTML = `<div class="muted">${t('Цены не загрузились: {e}', { e: esc(e.message) })}</div>`; return; }
    const ed = isMember() && data.has24 && (!tg.eq || data.has30);   // 0.35: цены — все участники
    const sup = new Map(data.sups.map(s => [s.id, s]));
    const supName = r => sup.get(r.supplier_id)?.name || '—';
    const rows = sortPrices(data.prices.filter(r => tg.eq ? r.equipment_id === tg.id : r.product_id === tg.id), supName);
    $box.innerHTML = `${msg ? `<div class="flash">${msg}</div>` : ''}
      ${rows.length ? `<ul class="kb-prices">${rows.map(r => priceRow(r, entryLink('shop', sup.get(r.supplier_id), ''), ed)).join('')}</ul>`
        : `<div class="muted">${tg.eq && !data.has30 ? t('Цены инструментов — после 30_equipment.sql.') : t('Цен пока нет.')}</div>`}
      ${ed ? `<button type="button" class="link kb-padd">${t('+ цена')}</button>` : ''}
      <div class="kb-slot"></div>
      <div class="err" id="kb-perr"></div>`;
    const $slot = $box.querySelector('.kb-slot');
    const after = async m => { dirty = () => false; await draw(m); };
    const busy = () => { if (dirty()) { $box.querySelector('#kb-perr').textContent = t('Сначала сохраните или отмените открытую правку.'); return true; } return false; };
    const $add = $box.querySelector('.kb-padd');
    if ($add) $add.onclick = () => { if (!busy()) priceForm($slot, tg.eq ? { equipment_id: tg.id, unit: 'шт' } : { product_id: tg.id }, data, after); };
    $box.querySelectorAll('.kb-ped').forEach(b => b.onclick = () => {
      if (busy()) return;
      priceForm($slot, data.prices.find(x => x.id === +b.closest('[data-pid]').dataset.pid), data, after);
    });
  };
  dirty = () => false;
  await draw();
}
