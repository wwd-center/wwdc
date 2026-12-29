// WWDC · инструменты (eq.js, 0.41): «База › Инструменты» (#/eq) — список по группам, карточка, правка;
// своё «есть / хочу» — в карточке и на «Полке». Нужен 30_equipment.sql.
// Решено с пользователем 20.12:
//   * инструменты — общее: вносят и правят владелец и модераторы, удаляет владелец, в архив — они же;
//   * друг новый инструмент предлагает заявкой («новый инструмент») — та же форма (#/eq/propose),
//     у редактора «Проверить и внести» (#/eq/new/<№>), заявка закрывается сама (как средство, процедура);
//   * вид — инструмент / оборудование / расходник, обязателен; группа (аппликаторы, щётки…) — текстом,
//     с подсказками из уже введённых;
//   * «есть / хочу» — своё, с «показывать группе» (пылесос, распылитель, полотенце — у кого одолжить);
//   * цены — в общей таблице цен, у инструмента «шт» (kb.js, mountPrices).
// Связь с процедурами задаётся в форме процедуры (как было); здесь — только показ.
// Решено Claude по умолчанию: у новой отметки «показывать группе» включено (как у полки); отметку
// «нет» — строка удаляется; одно название на базу без учёта регистра (держит база).
// 0.42 (31_equipment_brands.sql, пользователь 20.12): бренд у инструмента — как у средства: из списка
// производителей или новый, ОБЯЗАТЕЛЕН (безымянное — «NoName», «AliExpress», «Temu»); название — без бренда,
// полное имя собирает база. Инструмент без бренда (до 31 или заведён формой процедуры) — «бренд не указан».
// 0.53 (двуязычность, шаг 4, часть 2): у редактора под «Для чего» — поле «EN» (38_texts_en.sql, purpose_en);
//   сохраняется после save_equipment функцией save_texts_en; правка только английского — save_equipment не зовётся.
import { mountPrices } from './kb.js';
import { t, txh, txs, txAll, enRow, enNo, enItem, enOrphan, saveTextsEn, enDone, enFail } from './i18n.js';   // 0.47; 0.52 — «для чего» по-английски; 0.53 — английское поле в форме
import { notify } from './notify.js';
import { setReqFlash } from './req.js';
import { mountPracticeRefs } from './practice.js';   // 0.44

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const norm = s => String(s ?? '').toLowerCase().replace(/ё/g, 'е');
const eur = n => n == null ? '' : Number(n).toFixed(2).replace('.', ',') + ' €';
const fixUrl = s => { const t = String(s ?? '').trim(); return !t ? null : /^https?:\/\//i.test(t) ? t : 'https://' + t.replace(/^\/+/, ''); };
const okUrl = s => !s || /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(s);
const shortUrl = u => String(u).replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '').slice(0, 60);
const GLOBE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>';

export const KINDS = ['инструмент', 'оборудование', 'расходник'];
const NO_KIND = 'вид не указан';
const NO_GRP = 'без группы';
// подсказки группы, пока в базе своих нет
const GRP_HINTS = ['аппликаторы', 'щётки', 'бутылки и триггеры', 'распылители', 'губки и мочалки', 'микрофибра', 'вёдра', 'пылесосы'];
const PENDING = 'на рассмотрении';
const lc = s => String(s || '').trim().toLowerCase();
const stripBrand = (t, b) => { t = String(t || '').trim(); b = String(b || '').trim(); return b && lc(t).startsWith(lc(b) + ' ') ? t.slice(b.length).trim() : t; };

const ctx = { sb: null, all: null, role: '', uid: '', db: () => null, reload: async () => {}, go: h => { location.hash = h; } };
export function setEqCtx(c) { Object.assign(ctx, c); }
const isEditor = () => ctx.role === 'владелец' || ctx.role === 'модератор';
const isOwner = () => ctx.role === 'владелец';
const who = id => ctx.db()?.who?.get(id) || '—';

// ---------------------------------------------------------------- несохранённое
let dirty = () => false;
export function eqCanLeave() {
  if (!dirty()) return true;
  if (!confirm(t('Правка не сохранена. Уйти и потерять её?'))) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

let flash = '';

// ---------------------------------------------------------------- данные
async function load() {
  const soft = p => p.catch(() => null);
  const [eqs, links, procs, mine, prices] = await Promise.all([
    ctx.all('equipment'), ctx.all('equipment_products'), ctx.all('equipment_procedures'), ctx.all('my_equipment'),
    soft(ctx.all('prices', 'id, equipment_id, price_eur, stock', q => q.not('equipment_id', 'is', null)))
  ]);
  const has30 = !!prices && (eqs.length ? 'grp' in eqs[0] : true);
  const has31 = has30 && (eqs.length ? 'brand_id' in eqs[0] : true);
  const db = ctx.db();
  const prodById = new Map((db?.list || []).map(p => [p.id, p]));
  const procById = new Map([...(db?.proc?.list || []), ...(db?.proc?.archived || [])].map(p => [p.id, p]));
  const byId = new Map(eqs.map(e => [e.id, Object.assign(e, { prods: [], procs: [], my: null, group: [], prices: [] })]));
  for (const l of links) { const e = byId.get(l.equipment_id), p = prodById.get(l.product_id); if (e && p) e.prods.push(p); }
  for (const l of procs) { const e = byId.get(l.equipment_id), p = procById.get(l.procedure_id); if (e && p) e.procs.push(p); }
  for (const m of mine) {
    const e = byId.get(m.equipment_id); if (!e) continue;
    if (m.owner_id === ctx.uid) e.my = m; else if (m.show_to_group) e.group.push({ ...m, who: who(m.owner_id) });
  }
  for (const r of prices || []) byId.get(r.equipment_id)?.prices.push(r);
  for (const e of byId.values()) {
    e.prods.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    e.procs.sort((a, b) => String(a.code).localeCompare(String(b.code), 'ru', { numeric: true }));
    const pr = e.prices.filter(r => r.price_eur != null && r.stock !== 'нет вообще').map(r => +r.price_eur);
    e.from = pr.length ? Math.min(...pr) : null;
    e.hay = norm([e.name, e.kind, e.grp, ...txAll(e, 'purpose'), ...e.prods.map(p => p.name)].filter(Boolean).join(' '));
  }
  const list = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  const grps = [...new Set(list.map(e => e.grp?.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
  const brands = (db?.brands || []);
  return { list, byId, grps, has30, has31, brands, brandById: new Map(brands.map(b => [b.id, b])) };
}

const need31 = () => `<div class="cwarn">${t('В базе ещё нет бренда у инструментов: владельцу — запустить <b>31_equipment_brands.sql</b> (SQL Editor, роль postgres). До этого инструменты не правятся.')}</div>`;
const noBrand = e => !e.brand_id ? `<span class="tag wip">${t('бренд не указан')}</span>` : '';
const need30 = () => `<div class="cwarn">${t('В базе ещё нет инструментов в новом виде: владельцу — запустить <b>30_equipment.sql</b> (SQL Editor, роль postgres). До этого — только просмотр.')}</div>`;
const myTag = e => e.my ? `<span class="tag mine">${esc(t(e.my.state))}</span>` : '';

// ---------------------------------------------------------------- список (#/eq)
let filt = { q: '', kind: '', mine: '' };
try { const f = JSON.parse(sessionStorage.getItem('wwdc.eqf')); if (f) filt = { ...filt, ...f }; } catch {}
const saveFilt = () => { try { sessionStorage.setItem('wwdc.eqf', JSON.stringify(filt)); } catch {} };

export async function showEqList($v) {
  dirty = () => false;
  $v.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  let d;
  try { d = await load(); } catch (e) { $v.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
  const live = d.list.filter(e => !e.archived_at), arch = d.list.filter(e => e.archived_at);
  const nk = k => live.filter(e => (e.kind || NO_KIND) === k).length;
  $v.innerHTML = `<div class="eqpage">
    <h1 class="ph">${t('Инструменты')} <span class="muted">· ${live.length}</span></h1>
    ${d.has30 ? (d.has31 ? '' : need31()) : need30()}
    ${flash ? `<div class="flash">${esc(flash)}</div>` : ''}
    <div class="tools">
      <input type="search" id="eq-q" placeholder="${esc(t('Название, группа, для чего, средство'))}" value="${esc(filt.q)}" autocomplete="off">
      <div class="codes" id="eq-f">
        ${[...KINDS, NO_KIND].filter(k => k !== NO_KIND || nk(k)).map(k => `<button type="button" class="code${filt.kind === k ? ' on' : ''}" data-k="${esc(k)}">${esc(t(k))} · ${nk(k)}</button>`).join('')}
        <button type="button" class="code toggle${filt.mine === 'есть' ? ' on' : ''}" data-m="есть">${t('есть у меня')}</button>
        <button type="button" class="code toggle${filt.mine === 'хочу' ? ' on' : ''}" data-m="хочу">${t('хочу')}</button>
        ${d.has31 && live.some(e => !e.brand_id) ? `<button type="button" class="code toggle${filt.mine === 'nobrand' ? ' on' : ''}" data-m="nobrand">${t('бренд не указан')} · ${live.filter(e => !e.brand_id).length}</button>` : ''}
      </div>
      <div class="count"><span id="eq-n"></span><span class="links"><button type="button" class="link" id="eq-reset">${t('сбросить')}</button>${d.has30
        ? (isEditor() ? `<a class="link" href="#/eq/new">${t('новый инструмент')}</a>` : `<a class="link" href="#/eq/propose">${t('предложить инструмент')}</a>`) : ''}</span></div>
    </div>
    <div id="eq-list"></div>
    ${isEditor() && arch.length ? `<details class="eqarch"><summary>${t('В архиве · {n}', { n: arch.length })}</summary><ul class="list">${arch.map(row).join('')}</ul></details>` : ''}
  </div>`;
  flash = '';
  const $q = $v.querySelector('#eq-q');
  $q.oninput = () => { filt.q = $q.value; saveFilt(); draw(); };
  $v.querySelector('#eq-f').onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.k) filt.kind = filt.kind === b.dataset.k ? '' : b.dataset.k;
    if (b.dataset.m) filt.mine = filt.mine === b.dataset.m ? '' : b.dataset.m;
    $v.querySelectorAll('#eq-f button').forEach(x => x.classList.toggle('on', x.dataset.k ? x.dataset.k === filt.kind : x.dataset.m === filt.mine));
    saveFilt(); draw();
  };
  $v.querySelector('#eq-reset').onclick = () => { filt = { q: '', kind: '', mine: '' }; saveFilt(); showEqList($v); };
  draw();
  window.scrollTo(0, 0);

  function row(e) {
    const meta = [esc(t(e.kind || NO_KIND)), txh(e, 'purpose', esc, true), e.from != null ? esc(t('от {p}', { p: eur(e.from) })) : ''].filter(Boolean).join(' · ');   // 0.52: HTML
    return `<li><a href="#/eq/${e.id}">
      <div class="name">${esc(e.name)}${myTag(e)}${d.has31 ? noBrand(e) : ''}${e.archived_at ? `<span class="tag">${t('в архиве')}</span>` : ''}</div>
      <div class="meta">${meta}</div></a></li>`;
  }
  function draw() {
    const words = norm(filt.q).split(/\s+/).filter(Boolean);
    const rows = live.filter(e => words.every(w => e.hay.includes(w))
      && (!filt.kind || (e.kind || NO_KIND) === filt.kind)
      && (!filt.mine || (filt.mine === 'nobrand' ? d.has31 && !e.brand_id : e.my?.state === filt.mine)));
    $v.querySelector('#eq-n').textContent = t('{n} из {m}', { n: rows.length, m: live.length });
    const g = new Map();
    for (const e of rows) { const k = e.grp?.trim() || NO_GRP; if (!g.has(k)) g.set(k, []); g.get(k).push(e); }
    const keys = [...g.keys()].sort((a, b) => (a === NO_GRP) - (b === NO_GRP) || a.localeCompare(b, 'ru'));
    $v.querySelector('#eq-list').innerHTML = rows.length
      ? keys.map(k => `<h2 class="eqg">${esc(k === NO_GRP ? t(k) : k)} <span class="muted">· ${g.get(k).length}</span></h2><ul class="list">${g.get(k).map(row).join('')}</ul>`).join('')
      : `<p class="muted">${live.length ? t('Ничего не нашлось.') : t('Инструментов пока нет.')}</p>`;
  }
}

// ---------------------------------------------------------------- карточка (#/eq/<id>)
export async function showEqCard($v, id) {
  dirty = () => false;
  $v.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  let d;
  try { d = await load(); } catch (e) { $v.innerHTML = `<a class="back" href="#/eq">${t('← Инструменты')}</a><div class="err">${esc(e.message)}</div>`; return; }
  const e = d.byId.get(id);
  if (!e) { $v.innerHTML = `<a class="back" href="#/eq">${t('← Инструменты')}</a><p>${t('Такого инструмента нет (удалён или в архиве).')}</p>`; return; }
  const ed = isEditor() && d.has31;
  const br = d.brandById.get(e.brand_id);
  const by = e.request_id ? `${t('по заявке')} ${isEditor() || e.proposed_by === ctx.uid ? `<a href="#/req/${e.request_id}">№ ${e.request_id}</a>` : '№ ' + e.request_id}${e.proposed_by ? ' · ' + esc(who(e.proposed_by)) : ''}` : '';
  $v.innerHTML = `<a class="back" href="#/eq">${t('← Инструменты')}</a>
    ${flash ? `<div class="flash">${esc(flash)}</div>` : ''}
    <article class="card eqcard">
      <div><span class="badge">${esc(t(e.kind || NO_KIND))}</span>${e.grp ? `<span class="badge muted-b">${esc(e.grp)}</span>` : ''}${e.archived_at ? `<span class="badge">${t('в архиве')}</span>` : ''}</div>
      <h1>${esc(e.name)}</h1>
      ${d.has31 ? `<div class="muted eqbrand">${br ? `${t('Производитель:')} <a href="#/kb/b/${br.id}">${esc(br.name)}</a>` : t('Бренд не указан') + (ed ? t(' — «Править»') : '')}</div>` : ''}
      ${e.url ? `<div class="kb-site"><a href="${esc(e.url)}" target="_blank" rel="noopener">${GLOBE} ${esc(shortUrl(e.url))}</a></div>` : ''}
      ${e.purpose ? `<p class="text">${txh(e, 'purpose')}</p>` : `<p class="muted">${t('Для чего — не указано.')}</p>`}
      ${by ? `<div class="origin"><span>${by}</span></div>` : ''}
      ${ed ? `<div class="actions">${e.archived_at ? '' : `<a class="btn ghost small" href="#/eq/${e.id}/edit">${t('Править')}</a>`}
        <button type="button" class="btn ghost small" id="eq-arch">${e.archived_at ? t('Вернуть из архива') : t('В архив')}</button>
        ${isOwner() ? `<button type="button" class="btn ghost small danger" id="eq-del">${t('Удалить')}</button>` : ''}</div>` : ''}
      <div class="err" id="eq-err"></div>

      <h2>${t('Моё')}</h2><div id="eq-my"></div>
      ${e.group.length ? `<div class="muted eqhave">${t('Есть у:')} ${e.group.filter(m => m.state === 'есть').map(m => esc(m.who)).join(', ') || '—'}${
        e.group.some(m => m.state === 'хочу') ? ` · ${t('хотят:')} ${e.group.filter(m => m.state === 'хочу').map(m => esc(m.who)).join(', ')}` : ''}</div>` : ''}
      ${e.prods.length ? `<h2>${t('Со средствами')}</h2><ul class="eq">${e.prods.map(p => `<li><a href="#/p/${esc(p.code)}">${esc(p.name)}</a></li>`).join('')}</ul>` : ''}
      ${e.procs.length ? `<h2>${t('В процедурах')}</h2><ul class="eq">${e.procs.map(p => `<li><a href="#/proc/${esc(p.code)}">${esc(p.code)}</a> ${txh(p, 'name', esc, true)}</li>`).join('')}</ul>` : ''}
      <div id="eq-pract"></div>
      <h2>${t('Где купить')} <a class="h2link" href="#/kb/prices">${t('все цены')}</a></h2><div id="eq-prices"></div>
      ${isEditor() ? `<p class="small" style="margin-top:28px"><a class="muted" id="eq-hist" href="#/log/eq/${e.id}">${t('История правок')}</a></p>` : ''}
    </article>`;
  flash = '';
  mountMine($v.querySelector('#eq-my'), e, d.has30, () => showEqCard($v, id));
  mountPrices($v.querySelector('#eq-prices'), { id: e.id, name: e.name, eq: true });
  mountPracticeRefs($v.querySelector('#eq-pract'), 'equipment_id', e.id);   // 0.44
  const $err = $v.querySelector('#eq-err');
  const $arch = $v.querySelector('#eq-arch');
  if ($arch) $arch.onclick = async () => {
    const back = !!e.archived_at;
    if (!back && !confirm(t('«{n}» — в архив? Друзья перестанут его видеть; вернуть можно из списка «В архиве».', { n: e.name }))) return;
    $arch.disabled = true;
    const { data, error } = await ctx.sb.from('equipment').update({ archived_at: back ? null : new Date().toISOString() }).eq('id', e.id).select('id');
    if (error || !data?.length) { $arch.disabled = false; $err.textContent = t('Не вышло: {e}', { e: error?.message || t('база не дала') }); return; }
    await ctx.reload();
    flash = back ? t('Возвращён из архива.') : t('В архиве.');
    if (back) showEqCard($v, id); else ctx.go('#/eq');
  };
  const $del = $v.querySelector('#eq-del');
  if ($del) $del.onclick = async () => {
    const bits = [e.prices.length ? t('цены ({n})', { n: e.prices.length }) : '', e.procs.length ? t('связи с процедурами ({p})', { p: e.procs.map(p => p.code).join(', ') }) : '',
      e.prods.length ? t('связи со средствами ({n})', { n: e.prods.length }) : '', t('отметки «есть / хочу» у всех участников')].filter(Boolean);
    if (!confirm(t('Удалить «{n}» совсем?\nУйдут вместе с ним: {b}.\nЕсли просто не нужен — лучше «В архив».', { n: e.name, b: bits.join(', ') }))) return;
    $del.disabled = true;
    const { data, error } = await ctx.sb.from('equipment').delete().eq('id', e.id).select('id');
    if (error || !data?.length) { $del.disabled = false; $err.textContent = /order_lines/.test(error?.message || '') ? t('Инструмент есть в чьих-то заказах — удалить нельзя, только «В архив».') : t('Не удалилось: {e}', { e: error?.message || t('база не дала') }); return; }
    await ctx.reload();
    flash = t('«{n}» удалён.', { n: e.name });
    ctx.go('#/eq');
  };
  window.scrollTo(0, 0);
}

// своё «есть / хочу» в карточке: нет · есть · хочу, заметка, показывать группе
function mountMine($box, e, has30, redraw) {
  let state = e.my?.state || '';
  const draw = (msg = '') => {
    $box.innerHTML = `<form class="pedit eqmy" autocomplete="off">
      <div class="seg" id="m-st">${[['', 'нет'], ['есть', 'есть'], ['хочу', 'хочу']].map(([k, w]) => `<button type="button" data-s="${k}"${k === state ? ' class="on"' : ''}>${t(w)}</button>`).join('')}</div>
      <div id="m-more"${state ? '' : ' hidden'}>
        <label class="check sub"${has30 ? '' : ' hidden'}><input type="checkbox" id="m-group"${!e.my || e.my.show_to_group ? ' checked' : ''}> ${t('показывать группе — друзья видят в карточке «Есть у: …»')}</label>
        <label for="m-note">${t('Заметка')} <span class="muted">${t('— необязательно')}</span></label>
        <input type="text" id="m-note" maxlength="200" value="${esc(e.my?.note || '')}" placeholder="${esc(t('напр. 2 шт.; в гараже; взять с запасом'))}">
      </div>
      <div class="actions"><button class="btn small" type="submit" id="m-save" hidden>${t('Сохранить')}</button></div>
      ${msg ? `<div class="okmsg">${esc(msg)}</div>` : ''}
      <div class="err" id="m-err"></div>
    </form>`;
    const $f = $box.querySelector('form'), $ = i => $f.querySelector('#' + i);
    const read = () => ({ state, note: $('m-note').value.trim() || null, show_to_group: $('m-group').checked });
    const first = JSON.stringify({ state: e.my?.state || '', note: e.my?.note || null, show_to_group: e.my ? !!e.my.show_to_group : true });
    const changed = () => JSON.stringify(read()) !== first;
    dirty = changed;
    const upd = () => { $('m-more').hidden = !state; $('m-save').hidden = !changed(); };
    $f.querySelectorAll('#m-st button').forEach(b => b.onclick = () => {
      state = b.dataset.s;
      $f.querySelectorAll('#m-st button').forEach(x => x.classList.toggle('on', x.dataset.s === state)); upd();
    });
    $f.oninput = upd; $f.onchange = upd;
    $f.onsubmit = async ev => {
      ev.preventDefault();
      const v = read(), $b = $('m-save');
      $b.disabled = true; $b.textContent = t('Сохраняю…');
      let error;
      if (!v.state) ({ error } = await ctx.sb.from('my_equipment').delete().eq('owner_id', ctx.uid).eq('equipment_id', e.id));
      else {
        const row = { owner_id: ctx.uid, equipment_id: e.id, state: v.state, note: v.note };
        if (has30) row.show_to_group = v.show_to_group;
        ({ error } = await ctx.sb.from('my_equipment').upsert(row, { onConflict: 'owner_id,equipment_id' }));
      }
      if (error) { $b.disabled = false; $b.textContent = t('Сохранить'); $('m-err').textContent = t('Не сохранилось: {e}', { e: error.message }); return; }
      dirty = () => false;
      redraw();
    };
  };
  draw();
}

// ---------------------------------------------------------------- «Полка» — блок «Инструменты»
export async function mountEqShelf($box) {
  if (!$box) return;
  const draw = async (msg = '') => {
    let d;
    try { d = await load(); } catch (e) { $box.innerHTML = `<h2>${t('Инструменты')}</h2><div class="err">${esc(e.message)}</div>`; return; }
    const mine = d.list.filter(e => e.my);
    const hidden = mine.filter(e => !e.my.show_to_group);
    const li = e => `<li>
        <a class="sp" href="#/eq/${e.id}">${esc(e.name)}</a>
        <span class="sv">${esc(e.kind || '')}${d.has30 && !e.my.show_to_group ? ` · <span class="muted">${t('скрыто')}</span>` : ''}${e.archived_at ? ` · <span class="muted">${t('в архиве')}</span>` : ''}</span>
        ${e.my.note ? `<span class="sn">${esc(e.my.note)}</span>` : ''}
        <span class="sb"><button type="button" class="link" data-sw="${e.id}">${e.my.state === 'есть' ? t('в «хочу»') : t('купил — есть')}</button>
          <button type="button" class="link" data-rm="${e.id}">${t('убрать')}</button></span>
      </li>`;
    const sect = (st, ht) => { const l = mine.filter(e => e.my.state === st); return l.length ? `<h3 class="eqsh">${t(ht)} · ${l.length}</h3><ul class="shl">${l.map(li).join('')}</ul>` : ''; };
    $box.innerHTML = `<h2 id="eq-shelf">${t('Инструменты')} <a class="h2link" href="#/eq">${t('все инструменты')}</a></h2>
      <div class="muted shelfsum">${mine.length ? t('есть {h} · хочу {w}', { h: mine.filter(e => e.my.state === 'есть').length, w: mine.filter(e => e.my.state === 'хочу').length }) + (d.has30 ? ' · ' + t('группе видно {n}', { n: mine.length - hidden.length }) : '') : t('Отметок пока нет.')}
        ${d.has30 && hidden.length ? ` · <button type="button" class="link" id="eq-allshow">${t('показать группе всё ({n})', { n: hidden.length })}</button>` : ''}</div>
      <div class="hint muted">${t('Отметить — в карточке инструмента («База» › «Инструменты» › инструмент › «Моё»).')}</div>
      ${msg ? `<div class="err">${esc(msg)}</div>` : ''}
      ${sect('есть', 'Есть')}${sect('хочу', 'Хочу')}`;
    const lock = () => $box.querySelectorAll('button').forEach(b => b.disabled = true);
    const done = async ({ error }) => { if (error) return draw(t('Не сохранилось: {e}', { e: error.message })); draw(); };
    $box.querySelectorAll('[data-sw]').forEach(b => b.onclick = async () => {
      const e = d.byId.get(+b.dataset.sw); lock();
      done(await ctx.sb.from('my_equipment').update({ state: e.my.state === 'есть' ? 'хочу' : 'есть' }).eq('owner_id', ctx.uid).eq('equipment_id', e.id));
    });
    $box.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => {
      const e = d.byId.get(+b.dataset.rm);
      if (!confirm(t('Убрать отметку «{s}» у «{n}»?', { s: t(e.my.state), n: e.name }))) return;
      lock(); done(await ctx.sb.from('my_equipment').delete().eq('owner_id', ctx.uid).eq('equipment_id', e.id));
    });
    const $all = $box.querySelector('#eq-allshow');
    if ($all) $all.onclick = async () => {
      if (!confirm(t('Показать группе все отметки ({n})? Друзья увидят в карточках инструментов «Есть у: …».', { n: hidden.length }))) return;
      lock(); done(await ctx.sb.from('my_equipment').update({ show_to_group: true }).eq('owner_id', ctx.uid).in('equipment_id', hidden.map(e => e.id)));
    };
  };
  await draw();
}

// ---------------------------------------------------------------- форма: новый, правка, заявка, «Проверить и внести»
export const showEqPropose = ($v, reqId) => showEqEdit($v, null, { mode: 'propose', reqId });
export const showEqIntake = ($v, reqId) => showEqEdit($v, null, { mode: 'intake', reqId });

export async function showEqEdit($v, id, opt = {}) {
  const propose = opt.mode === 'propose', intake = opt.mode === 'intake';
  dirty = () => false;
  $v.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  let d;
  try { d = await load(); } catch (e) { $v.innerHTML = `<a class="back" href="#/eq">${t('← Инструменты')}</a><div class="err">${esc(e.message)}</div>`; return; }
  const e = id ? d.byId.get(id) : null;
  if (!isEditor() && !propose) { $v.innerHTML = `<a class="back" href="#/eq">${t('← Инструменты')}</a><p>${t('Вносят и правят инструменты владелец и модераторы; друг — «предложить инструмент».')}</p>`; return; }
  if (id && !e) { $v.innerHTML = `<a class="back" href="#/eq">${t('← Инструменты')}</a><p>${t('Такого инструмента нет.')}</p>`; return; }
  if (e?.archived_at) { ctx.go('#/eq/' + e.id); return; }
  if (!d.has30) { $v.innerHTML = `<a class="back" href="#/eq">${t('← Инструменты')}</a>${need30()}`; return; }
  if (!d.has31) { $v.innerHTML = `<a class="back" href="#/eq">${t('← Инструменты')}</a>${need31()}`; return; }
  let req = null;
  if (opt.reqId) {
    const { data } = await ctx.sb.from('requests').select('id, kind, payload, body, status, author_id').eq('id', opt.reqId).maybeSingle();
    req = data;
    if (!req || req.kind !== 'новый инструмент' || req.status !== PENDING || (propose && req.author_id !== ctx.uid)) {
      $v.innerHTML = `<a class="back" href="#/req${req ? '/' + req.id : ''}">← ${req ? t('Заявка') : t('Заявки')}</a><p>${propose
        ? t('Править можно только свою заявку «новый инструмент», пока она на рассмотрении.')
        : t('Внести можно только заявку «новый инструмент», пока она на рассмотрении.')}</p>`; return;
    }
  }
  const pl = req?.payload?.v === 2 ? req.payload : null;
  const prodById = new Map((ctx.db()?.list || []).map(p => [p.id, p]));
  // бренд: у инструмента; из заявки — по номеру или по имени (нет в списке — «новый», имя подставлено)
  const live = d.brands.filter(b => !b.archived_at || b.id === e?.brand_id);
  let b0 = e?.brand_id ? d.brandById.get(e.brand_id) : pl?.brand_id ? d.brandById.get(+pl.brand_id) : null;
  if (!b0 && pl?.brand_name) b0 = d.brands.find(b => lc(b.name) === lc(pl.brand_name)) || null;
  let title0 = e ? (e.title || e.name) : pl ? (pl.title || pl.name || '') : '';
  if (!b0 && !e?.brand_id && title0) {                 // без бренда: узнать его в начале названия
    b0 = live.filter(b => lc(title0).startsWith(lc(b.name) + ' ')).sort((a, c) => c.name.length - a.name.length)[0] || null;
  }
  if (b0) title0 = stripBrand(title0, b0.name);
  const f = {
    brand: b0 ? String(b0.id) : pl?.brand_name ? 'new' : '', newBrand: !b0 && pl?.brand_name ? pl.brand_name : '',
    name: title0, kind: e?.kind || pl?.kind || '', grp: e?.grp || pl?.grp || '',
    purpose: e?.purpose || pl?.purpose || '', url: e?.url || pl?.url || '',
    purpose_en: e?.purpose_en || '',
    prods: e ? e.prods.map(p => p.id) : (pl?.products || []).filter(x => prodById.has(x)),
    body: propose && req ? req.body || '' : '',
  };
  const snap = () => JSON.stringify(f);
  const start = snap();
  dirty = () => snap() !== start;
  // 0.53: «для чего» по-английски — у редактора и только если в базе есть 38 (purpose_en); после save_equipment — save_texts_en
  const hasEn = !propose && (e ? 'purpose_en' in e : d.list.some(x => 'purpose_en' in x));
  const snapMain = () => JSON.stringify({ ...f, purpose_en: 0 });
  const startMain = snapMain();
  const back = req ? '#/req/' + req.id : e ? '#/eq/' + e.id : '#/eq';
  const grps = [...new Set([...d.grps, ...GRP_HINTS])];

  $v.innerHTML = `<a class="back" href="${back}">← ${req ? t('Заявка') : e ? esc(e.name) : t('Инструменты')}</a>
    <form class="pedit" id="ef" autocomplete="off">
      <h1>${propose ? (req ? t('Заявка № {n} — новый инструмент', { n: req.id }) : t('Предложить инструмент')) : intake ? t('Проверить и внести') : e ? t('Инструмент') : t('Новый инструмент')}</h1>
      ${propose ? `<div class="hint pintro">${t('Та же форма, что у инструментов в базе. Обязательны бренд, название, вид и «словами» внизу. Уйдёт заявкой; внесёт владелец или модератор, ответ придёт письмом.')}</div>` : ''}
      ${intake ? `<div class="flash">${t('Заявка')} <a href="#/req/${req.id}">№ ${req.id}</a> · ${esc(who(req.author_id))}${req.body ? ': ' + esc(req.body.split('\n')[0].slice(0, 140)) : ''}<div class="muted small">${t('Проверьте и поправьте; «Внести» — заявка сама станет «принято», автору уйдёт письмо.')}</div></div>` : ''}
      <label for="e-brand">${t('Бренд')} <span class="muted">${t('— безымянное: «NoName», «AliExpress», «Temu»')}</span></label>
      <select id="e-brand" class="full">
        <option value=""${f.brand === '' ? ' selected' : ''}>${t('— выбрать')}</option>
        ${live.map(b => `<option value="${b.id}"${String(b.id) === f.brand ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
        <option value="new"${f.brand === 'new' ? ' selected' : ''}>${t('+ новый бренд…')}</option>
      </select>
      <div id="e-newb"${f.brand === 'new' ? '' : ' hidden'}>
        <label for="e-nb">${t('Новый бренд')} <span class="muted">${t('— как пишет производитель или продавец; встанет и в «Знания › Производители»')}</span></label>
        <input type="text" id="e-nb" maxlength="40" value="${esc(f.newBrand)}" placeholder="MAXSHINE">
      </div>
      <label for="e-name">${t('Название')} <span class="muted">${t('— без бренда')}</span></label>
      <input type="text" id="e-name" maxlength="120" value="${esc(f.name)}" placeholder="${esc(t('напр. помповый распылитель 2 л'))}" required>
      <div class="hint" id="e-full"></div>
      <div class="hint" id="e-twin"></div>
      <label>${t('Вид')}</label>
      <div class="seg" id="e-kind">${KINDS.map(k => `<button type="button" data-k="${k}"${k === f.kind ? ' class="on"' : ''}>${t(k)}</button>`).join('')}</div>
      <div class="hint">${t('инструмент — работает много раз (щётка, триггер); оборудование — крупное (пылесос, ведро, распылитель); расходник — изнашивается или кончается (аппликатор, микрофибра, губка).')}</div>
      <label for="e-grp">${t('Группа')} <span class="muted">${t('— для списка; выберите или впишите свою')}</span></label>
      <input type="text" id="e-grp" list="e-grps" maxlength="60" value="${esc(f.grp)}" placeholder="${esc(t('аппликаторы, щётки…'))}">
      <datalist id="e-grps">${grps.map(g => `<option value="${esc(g)}">`).join('')}</datalist>
      <label for="e-purpose">${t('Для чего')}</label>
      <textarea id="e-purpose" rows="2" placeholder="${esc(t('напр. нанесение воска; колёсные арки'))}">${esc(f.purpose)}</textarea>
      ${propose ? '' : hasEn ? enRow('id="e-purpose-en"', f.purpose_en) : enNo()}
      <label for="e-url">${t('Ссылка')} <span class="muted">${t('— производитель или товар; необязательно')}</span></label>
      <input type="text" id="e-url" maxlength="500" value="${esc(f.url)}" inputmode="url">
      <label for="e-prod">${t('Со средствами')} <span class="muted">${t('— необязательно; напр. аппликатор CeriGlass — CarPro CeriGlass')}</span></label>
      <div class="chips" id="e-chips"></div>
      <select id="e-prod" class="full"><option value="">${t('+ средство…')}</option>${(ctx.db()?.list || []).filter(p => !p.archived_at)
        .map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
      ${e && e.procs.length ? `<div class="hint">${t('В процедурах: {p} — правится в форме процедуры.', { p: e.procs.map(p => esc(p.code)).join(', ') })}</div>` : ''}
      ${propose ? `<label for="e-body">${t('Словами')} <span class="muted">${t('— зачем он в базе, чем хорош')}</span></label>
        <textarea id="e-body" rows="3">${esc(f.body)}</textarea>` : ''}
      ${intake ? `<label for="e-com">${t('Ответ автору')} <span class="muted">${t('— необязательно')}</span></label><textarea id="e-com" rows="2"></textarea>` : ''}
      <div class="actions">
        <button class="btn small" type="submit" id="e-save">${propose ? (req ? t('Сохранить заявку') : t('Отправить заявку')) : intake ? t('Внести') : t('Сохранить')}</button>
        <a class="btn ghost small" href="${back}">${t('Отмена')}</a>
      </div>
      <div class="err" id="e-err"></div>
    </form>`;
  const $ = i => document.getElementById(i);
  const drawChips = () => {
    $('e-chips').innerHTML = f.prods.map((pid, i) => `<span class="chip">${esc(prodById.get(pid)?.name || '?')}<button type="button" data-i="${i}" title="${esc(t('убрать'))}">✕</button></span>`).join('');
  };
  const brandName = () => f.brand === 'new' ? f.newBrand.trim() : d.brandById.get(+f.brand)?.name || '';
  const fullName = () => [brandName(), f.name.trim()].filter(Boolean).join(' ');
  const twin = () => {
    if (!brandName()) return null;
    const n = norm(fullName());
    return n ? d.list.find(x => x.id !== e?.id && norm(x.name.trim()) === n) : null;
  };
  const showTwin = () => {
    const tw = twin(), bn = brandName();
    $('e-full').innerHTML = bn && f.name.trim() ? `${t('В базе:')} <b>${esc(fullName())}</b>` : '';
    $('e-twin').innerHTML = tw ? `<span class="cwarn">${t('Уже есть:')} <a href="#/eq/${tw.id}">${esc(tw.name)}</a>${tw.archived_at ? ' ' + t('(в архиве)') : ''}.</span>` : '';
  };
  drawChips(); showTwin();
  $('e-chips').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; f.prods.splice(+b.dataset.i, 1); drawChips(); };
  $('e-prod').onchange = () => { const v = +$('e-prod').value; if (v && !f.prods.includes(v)) f.prods.push(v); $('e-prod').value = ''; drawChips(); };
  $('e-kind').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; f.kind = f.kind === b.dataset.k ? '' : b.dataset.k;
    $('e-kind').querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.k === f.kind)); $('e-err').textContent = ''; };
  $('e-name').oninput = () => { f.name = $('e-name').value; showTwin(); };
  // бренд в начале названия: выбран бренд — убрать его; не выбран — узнать по списку
  $('e-name').onchange = () => {
    let nm = f.name.trim();
    if (!f.brand) {
      const b = live.filter(x => lc(nm).startsWith(lc(x.name) + ' ')).sort((a, c) => c.name.length - a.name.length)[0];
      if (b) { f.brand = String(b.id); $('e-brand').value = f.brand; }
    }
    const t2 = stripBrand(nm, brandName());
    if (t2 && t2 !== nm) { f.name = t2; $('e-name').value = t2; }
    showTwin();
  };
  $('e-brand').onchange = () => { f.brand = $('e-brand').value; $('e-newb').hidden = f.brand !== 'new'; if (f.brand === 'new') $('e-nb').focus(); $('e-err').textContent = ''; showTwin(); };
  $('e-nb').oninput = () => { f.newBrand = $('e-nb').value; showTwin(); };
  $('e-grp').oninput = () => { f.grp = $('e-grp').value; };
  $('e-purpose').oninput = () => { f.purpose = $('e-purpose').value; };
  if (hasEn) $('e-purpose-en').oninput = () => { f.purpose_en = $('e-purpose-en').value; };
  $('e-url').oninput = () => { f.url = $('e-url').value; };
  if ($('e-body')) $('e-body').oninput = () => { f.body = $('e-body').value; };

  $('ef').onsubmit = async ev => {
    ev.preventDefault();
    const $err = $('e-err'), $b = $('e-save'), url = fixUrl(f.url);
    if (!f.brand) { $err.textContent = t('Выберите бренд (безымянное — «NoName», или «+ новый бренд…»).'); return; }
    if (f.brand === 'new' && !f.newBrand.trim()) { $err.textContent = t('Впишите новый бренд.'); return; }
    if (f.brand === 'new' && d.brands.some(b => lc(b.name) === lc(f.newBrand))) {
      const b = d.brands.find(x => lc(x.name) === lc(f.newBrand)); f.brand = String(b.id); $('e-brand').value = f.brand; $('e-newb').hidden = true; }
    if (!f.name.trim()) { $err.textContent = t('Нужно название.'); return; }
    if (lc(f.name).startsWith(lc(brandName()) + ' ')) { f.name = stripBrand(f.name, brandName()); $('e-name').value = f.name; }
    if (!f.kind) { $err.textContent = t('Выберите вид: инструмент, оборудование или расходник.'); return; }
    const tw = twin();
    if (tw) { $err.innerHTML = t('Такой уже есть: {a} — откройте его.', { a: `<a href="#/eq/${tw.id}">${esc(tw.name)}</a>` }); return; }
    if (!okUrl(url)) { $err.textContent = t('Ссылка не похожа на адрес сайта.'); return; }
    if (propose) return sendRequest($err, $b, url);
    if (hasEn && enOrphan(f.purpose, f.purpose_en)) { $err.textContent = t('«{f}»: английский текст без русского — впишите русский или сотрите английский.', { f: t('Для чего') }); return; }
    if (e && !dirty()) { ctx.go('#/eq/' + e.id); return; }
    if (e && hasEn && snapMain() === startMain) {               // правка только английского — save_equipment не зовётся
      $b.disabled = true; $err.textContent = '';
      const r = await saveEn(e.id);
      if (!r.ok) { $b.disabled = false; $err.textContent = r.msg; return; }
      dirty = () => false;
      flash = t('Сохранено.') + enDone(r.n);
      ctx.go('#/eq/' + e.id); return;
    }
    const p = { title: f.name.trim(), ...(f.brand === 'new' ? { brand: { name: f.newBrand.trim() } } : { brand_id: +f.brand }), kind: f.kind, grp: f.grp.trim(), purpose: f.purpose.trim(), url, products: f.prods };
    if (e) { p.id = e.id; p.updated_at = e.updated_at; }
    if (intake) { p.request_id = req.id; p.review_comment = $('e-com').value.trim(); }
    const label0 = $b.textContent;
    $b.disabled = true; $b.textContent = t('Сохраняю…'); $err.textContent = '';
    const { data, error } = await ctx.sb.rpc('save_equipment', { p });
    if (error) {
      $b.disabled = false; $b.textContent = label0;
      $err.textContent = /save_equipment|schema cache|does not exist/i.test(error.message) ? t('В базе нет функции сохранения — владельцу: запустить 30_equipment.sql.')
        : /Нет названия/.test(error.message) ? t('В базе ещё старая функция сохранения — владельцу: запустить 31_equipment_brands.sql.') : error.message;
      return;
    }
    const en = hasEn ? await saveEn(data.id) : { ok: true, n: 0 };   // сбой английского — основное уже легло: сказать
    const enMsg = en.ok ? enDone(en.n) : ' ' + enFail(en.msg);
    dirty = () => false;
    await ctx.reload();                                  // процедуры — названия инструментов; список брендов — новый бренд
    if (intake) {
      const n = await notify(ctx.sb, 'request_decided', { id: req.id });
      setReqFlash(t('«{n}» внесён — заявка «принято»', { n: data.name }) + (n.ok && n.sent ? t(', автору ушло письмо') : '') + '.' + (n.ok ? '' : ' ' + n.msg) + enMsg);
      ctx.go('#/req/' + req.id); return;
    }
    flash = (e ? t('Сохранено.') : t('«{n}» внесён.', { n: data.name })) + enMsg;
    ctx.go('#/eq/' + data.id);
  };
  async function saveEn(eid) {
    const { data: row, error } = await ctx.sb.from('equipment').select('id, purpose_en').eq('id', eid).maybeSingle();
    if (error || !row) return { ok: false, msg: error?.message || t('инструмента нет') };
    return saveTextsEn(ctx.sb, [enItem({ table: 'equipment', id: eid }, row, { purpose_en: f.purpose.trim() ? f.purpose_en : null })]);
  }

  // заявка: та же форма → requests.payload (v2); обязательны название, вид и «словами»
  async function sendRequest($err, $b, url) {
    if (!f.body.trim()) { $err.textContent = t('Напишите словами, зачем этот инструмент в базе (внизу формы).'); return; }
    if (req && !dirty()) { ctx.go('#/req/' + req.id); return; }
    const payload = { v: 2, name: fullName(), title: f.name.trim(), brand_id: f.brand && f.brand !== 'new' ? +f.brand : null, brand_name: brandName(), kind: f.kind, grp: f.grp.trim(), purpose: f.purpose.trim(), url,
      products: f.prods, product_names: f.prods.map(x => prodById.get(x)?.name).filter(Boolean) };
    const row = { kind: 'новый инструмент', target_table: null, target_code: null, payload, body: f.body.trim() };
    const label0 = $b.textContent;
    $b.disabled = true; $b.textContent = t('Отправляю…'); $err.textContent = '';
    const q = req ? ctx.sb.from('requests').update(row).eq('id', req.id) : ctx.sb.from('requests').insert(row);
    const { data: rq, error } = await q.select('id').maybeSingle();
    if (error || !rq) {
      $b.disabled = false; $b.textContent = label0;
      $err.textContent = /requests_kind_check/.test(error?.message || '') ? t('В базе ещё нет вида «новый инструмент» — владельцу: запустить 30_equipment.sql.')
        : t('Не отправилось: {e}', { e: error?.message || t('заявку уже разобрали — откройте заново') }); return;
    }
    dirty = () => false;
    let msg = req ? t('Заявка поправлена.') : t('Заявка отправлена.');
    if (!req) { const n = await notify(ctx.sb, 'request_new', { id: rq.id }); msg += ' ' + (n.ok ? (n.sent ? t('Редакторам ушло письмо.') : '') : n.msg); }
    setReqFlash(msg);
    ctx.go('#/req/' + rq.id);
  }
  window.scrollTo(0, 0);
}

// заявка «новый инструмент» — как её заполнил автор (для req.js)
export function eqRequestHtml(p) {
  const rows = [];
  const put = (k, v) => { if (v) rows.push(`<dt>${esc(t(k))}</dt><dd>${esc(v)}</dd>`); };   // 0.50: «Клуб» — карточка заявки
  put('Бренд', p.brand_name ? p.brand_name + (p.brand_id ? '' : ' ' + t('(новый)')) : ''); put('Вид', p.kind && t(p.kind)); put('Группа', p.grp); put('Для чего', p.purpose); put('Со средствами', (p.product_names || []).join(', '));
  return `<div class="rqprod"><b>${esc(p.name || '')}</b>${p.url ? ` · <a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(shortUrl(p.url))}</a>` : ''}
    <dl class="facts">${rows.join('')}</dl></div>`;
}
