// WWDC · «Знания › Справочники» (refs.js, 0.54). Нужен 45_refs.sql (ref_usage, save_ref, delete_ref).
// Решено с пользователем 27.12:
//   * раздел видят владелец и модераторы; вносят и правят оба, удаляет владелец и только то, что нигде
//     не используется; архива нет (архивная строка скрыта от друзей — у живых средств пропало бы название);
//   * семь списков; поверхность (зона × материал) — галочка в карточке зоны, там же детали;
//     материала в зоне нет — добавится вместе с деталью;
//   * «Салон», «Инвентарь», «кожа», «ткань», «алькантара» — русское название под замком (приложение узнаёт по имени);
//   * коды постоянные; этап переименовывается во всех пунктах регламента, старые наряды — с прежним текстом;
//     новый этап — только из пункта регламента.
// Русское и английское показаны рядом при любом языке: это экран, где их правят.
// Все проверки — в базе; здесь повторено только то, что удобно сказать заранее.

import { t, tc } from './i18n.js';
import { FN_ORDER } from './wall.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const LISTS = [['functions', 'Функции'], ['zones', 'Зоны'], ['materials', 'Материалы'], ['actions', 'Действия'],
  ['inspection_codes', 'Коды осмотра'], ['wash_methods', 'Способы мойки'], ['stages', 'Этапы']];
const ADD = { functions: '+ функция', zones: '+ зона', materials: '+ материал', actions: '+ действие',
  inspection_codes: '+ код осмотра', wash_methods: '+ способ мойки' };
const KINDS = ['сам', 'самообслуживание', 'автомат', 'сервис'];
const LOCKED = { zones: ['Салон', 'Инвентарь'], materials: ['кожа', 'ткань', 'алькантара'] };   // то же — private.ref_locked в 45
// таблица, где строка занята → слово на экране (несколько таблиц с одним словом складываются)
const WHERE = { applications: '«Применение»', restrictions: 'ограничения', schedule_items: 'пункты регламента',
  schedule_item_functions: 'пункты регламента', schedule_item_methods: 'пункты регламента', schedule_item_codes: 'пункты регламента',
  procedure_coverage: 'процедуры', parts: 'детали', part_materials: 'детали', surfaces: 'материалы', action_functions: 'действия',
  car_interior_materials: 'машины', cars: 'машины', jobs: 'наряды', job_items: 'пункты нарядов', practice_links: '«Практика»' };

const ctx = { sb: null, all: null, role: null, reload: async () => {}, go: h => { location.hash = h; } };
export function setRefCtx(c) { Object.assign(ctx, c); }
const isEditor = () => ['владелец', 'модератор'].includes(ctx.role);
const isOwner = () => ctx.role === 'владелец';

let dirty = () => false;
export function refsCanLeave() {
  if (!dirty()) return true;
  if (!confirm(t('Правка не сохранена. Уйти и потерять её?'))) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

// ---------------------------------------------------------------- данные
const ru = (a, b) => a.localeCompare(b, 'ru', { numeric: true });
const fnIdx = c => { const i = FN_ORDER.indexOf(c); return i < 0 ? 99 : i; };
let d = null;
async function load() {
  const names = ['functions', 'zones', 'materials', 'actions', 'inspection_codes', 'wash_methods', 'stages', 'parts', 'surfaces', 'part_materials'];
  const [rows, use] = await Promise.all([Promise.all(names.map(n => ctx.all(n))), ctx.sb.rpc('ref_usage')]);
  const o = Object.fromEntries(names.map((n, i) => [n, rows[i]]));
  o.functions.sort((a, b) => fnIdx(a.code) - fnIdx(b.code) || ru(a.code, b.code));
  o.zones.sort((a, b) => a.id - b.id);
  for (const k of ['materials', 'actions', 'wash_methods', 'stages', 'parts']) o[k].sort((a, b) => ru(a.name, b.name));
  o.inspection_codes.sort((a, b) => ru(a.grp, b.grp) || ru(a.code, b.code));
  o.surfaces = o.surfaces.filter(s => !s.archived_at);
  o.use = use.error ? null : use.data;
  o.useErr = use.error && !/ref_usage|schema cache|does not exist/i.test(use.error.message) ? use.error.message : '';
  d = o;
}
const keyOf = (tb, r) => String(tb === 'functions' || tb === 'inspection_codes' ? r.code : r.id);
const usesOf = (tb, key) => d.use?.[tb]?.[key] || null;
const mainOf = (tb, r) => tb === 'inspection_codes' ? r.meaning : r.name;
const enOf = (tb, r) => tb === 'inspection_codes' ? r.meaning_en : r.name_en;
const isLocked = (tb, r) => !!LOCKED[tb]?.includes(r?.name);
const grpEn = g => d.inspection_codes.find(c => c.grp === g && c.grp_en)?.grp_en || '';
const zoneMats = z => new Set(d.surfaces.filter(s => s.zone_id === z).map(s => s.material_id));
const partMats = p => new Set(d.part_materials.filter(x => x.part_id === p).map(x => x.material_id));
const matName = id => d.materials.find(m => m.id === id)?.name || '?';

function useText(tb, key) {
  if (!d.use) return '';
  const u = usesOf(tb, key);
  if (!u) return t('нигде не используется');
  const sum = new Map();
  for (const [src, n] of Object.entries(u)) {
    if (tb === 'materials' && src === 'surfaces') continue;                // зоны — названиями, ниже
    const w = t(WHERE[src] || src); sum.set(w, (sum.get(w) || 0) + Number(n));
  }
  const out = [...sum].map(([w, n]) => `${w}: ${n}`);
  if (tb === 'materials' && u.surfaces) out.unshift(t('зоны: {z}', { z: d.zones.filter(z => zoneMats(z.id).has(+key)).map(z => z.name).join(', ') || u.surfaces }));
  return out.join(' · ');
}
const enHtml = (tb, r) => enOf(tb, r) ? `<span class="muted" lang="en">${esc(enOf(tb, r))}</span>` : `<span class="muted ref-noen">${t('нет EN')}</span>`;

// ---------------------------------------------------------------- экран
export async function showRefs($v, tb = 'functions', zoneId = null) {
  if (!isEditor()) { $v.innerHTML = `<p class="muted pad">${t('Справочники правят владелец и модераторы.')}</p>`; return; }
  if (!LISTS.some(([k]) => k === tb)) tb = 'functions';
  $v.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  try { await load(); } catch (e) {
    $v.innerHTML = `<div class="notice"><h2>${t('Справочники не загрузились')}</h2><p class="muted">${esc(e.message)}</p></div>`; return;
  }
  draw($v, tb, zoneId);
}

function draw($v, tb, zoneId, msg = '') {
  const can = !!d.use;
  const warn = can ? '' : `<div class="cwarn">${d.useErr ? esc(d.useErr) : t('В базе ещё нет функций справочников: запустить <b>45_refs.sql</b> (SQL Editor, роль postgres). До этого — только просмотр.')}</div>`;
  const flash = msg ? `<div class="flash">${msg}</div>` : '';
  const zone = tb === 'zones' && zoneId ? d.zones.find(z => z.id === zoneId) : null;
  if (tb === 'zones' && zoneId) {
    $v.innerHTML = `<div class="refs"><a class="back" href="#/ref/zones">← ${t('Зоны')}</a>${warn}${flash}
      ${zone ? zoneHtml(zone, can) : `<p>${t('Такой записи нет (удалена?).')}</p>`}<div class="err" id="ref-err"></div></div>`;
  } else {
    const list = d[tb], noEn = list.filter(r => !enOf(tb, r)).length;
    let grp = null;
    $v.innerHTML = `<div class="refs">
      <nav class="ref-tabs" aria-label="${esc(t('Справочники'))}">${LISTS.map(([k, n]) => `<a href="#/ref/${k}"${k === tb ? ' class="on" aria-current="page"' : ''}>${t(n)}</a>`).join('')}</nav>
      <h1 class="ph">${t(LISTS.find(([k]) => k === tb)[1])} <span class="muted">· ${list.length}${noEn ? ' · ' + t('без английского: {n}', { n: noEn }) : ''}</span></h1>
      ${warn}${flash}
      ${tb === 'stages' ? `<p class="muted small">${t('Новый этап заводится в пункте регламента.')}</p>` : can ? `<div class="kb-top"><button type="button" class="btn ghost small" data-new="${tb}">${t(ADD[tb])}</button><div data-slot="new-${tb}"></div></div>` : ''}
      <ul class="kb-list">${list.map(r => {
        const head = tb === 'inspection_codes' && r.grp !== grp ? `<li class="ref-g">${esc(grp = r.grp)}${grpEn(r.grp) ? ` <span lang="en">/ ${esc(grpEn(r.grp))}</span>` : ''}</li>` : '';
        return head + rowHtml(tb, r, can);
      }).join('')}</ul><div class="err" id="ref-err"></div></div>`;
  }
  bind($v, tb, zone, can);
}

function rowHtml(tb, r, can) {
  const key = keyOf(tb, r), code = r.code ? `<span class="code">${esc(r.code)}</span>` : '';
  const name = tb === 'zones' ? `<a class="kb-n" href="#/ref/zones/${r.id}">${esc(r.name)}</a>` : `<span class="kb-n">${esc(mainOf(tb, r))}</span>`;
  const extra = tb === 'functions' ? r.note : tb === 'wash_methods' ? [tc(r.kind, 'вид мойки'), r.suitable_when].filter(Boolean).join(' · ') : '';
  return `<li class="kb-e" data-row="${tb}|${esc(key)}">
    <div class="kb-h">${code}${name}${enHtml(tb, r)}${can && tb !== 'zones' ? `<button type="button" class="link" data-ed="${tb}|${esc(key)}" aria-label="${esc(t('править: {a}', { a: mainOf(tb, r) }))}">${t('править')}</button>` : ''}</div>
    ${extra ? `<div class="kb-note">${esc(extra)}</div>` : ''}
    <div class="muted small ref-use">${esc(useText(tb, key))}</div>
    ${tb === 'parts' ? `<div class="small">${[...partMats(r.id)].map(matName).sort(ru).map(esc).join(', ') || `<span class="muted">${t('материалы не указаны')}</span>`}</div>` : ''}
    <div data-slot="e-${tb}|${esc(key)}"></div></li>`;
}

function zoneHtml(z, can) {
  const has = zoneMats(z.id), parts = d.parts.filter(p => p.zone_id === z.id);
  const inParts = new Set(parts.flatMap(p => [...partMats(p.id)]));
  // деталь с материалом, которого в зоне нет: наряд не подберёт средство
  const lost = parts.flatMap(p => [...partMats(p.id)].filter(m => !has.has(m)).map(m => `${p.name} — ${matName(m)}`));
  const box = m => {
    const s = d.surfaces.find(x => x.zone_id === z.id && x.material_id === m.id);
    const busy = s && (usesOf('surfaces', String(s.id)) || inParts.has(m.id) || !isOwner());
    return `<label class="check"><input type="checkbox" data-m="${m.id}"${s ? ' checked' : ''}${busy || !can ? ' disabled' : ''}> ${esc(m.name)}</label>`;
  };
  return `<h1 class="ph">${esc(z.name)} ${enHtml('zones', z)}</h1>
    <div class="muted small">${esc(useText('zones', String(z.id)))}</div>
    ${can ? `<div class="kb-top ref-zed"><button type="button" class="btn ghost small" data-ed="zones|${z.id}">${t('Править название')}</button><div data-slot="e-zones|${z.id}"></div></div>` : ''}
    <form class="pedit" id="ref-zm"><h2>${t('Материалы зоны')}</h2>
      ${lost.length ? `<div class="cwarn small">${t('У детали есть материал, которого нет в зоне: {l}. Наряд не подберёт для него средство — поставьте галочку.', { l: esc(lost.join('; ')) })}</div>` : ''}
      <div class="covmats">${d.materials.map(box).join('')}</div>
      ${can ? `<div class="hint">${isOwner() ? t('Серая галочка — материал занят: средством, ограничением, процедурой или деталью.') : t('Добавить материал может и модератор, убрать — только владелец.')}</div>
      <div class="actions"><button class="btn small" type="submit" disabled>${t('Сохранить')}</button><button class="btn ghost small" type="button" id="zm-cancel" hidden>${t('Отмена')}</button></div>` : ''}
      <div class="err" id="zm-err"></div></form>
    <h2 class="ref-h">${t('Детали')} <span class="muted">· ${parts.length}</span></h2>
    ${can ? `<div class="kb-top"><button type="button" class="btn ghost small" data-new="parts">${t('+ деталь')}</button><div data-slot="new-parts"></div></div>` : ''}
    <ul class="kb-list">${parts.map(p => rowHtml('parts', p, can)).join('')}</ul>`;
}

function bind($v, tb, zone, can) {
  if (!can) return;
  const $err = $v.querySelector('#ref-err');
  const slot = k => [...$v.querySelectorAll('[data-slot]')].find(x => x.dataset.slot === k);
  const busy = () => { if (dirty()) { $err.textContent = t('Сначала сохраните или отмените открытую правку.'); $err.scrollIntoView({ block: 'nearest' }); return true; }
    $err.textContent = ''; $v.querySelectorAll('[data-slot]').forEach(s => { s.innerHTML = ''; }); return false; };
  const after = async msg => {
    dirty = () => false;
    try { await load(); } catch (e) { $err.textContent = e.message; return; }
    await ctx.reload();                                                   // каталог, английские названия, кэши разделов
    if ($v.isConnected) draw($v, tb, zone?.id || null, msg);
  };
  $v.querySelectorAll('[data-new]').forEach(b => b.onclick = () => { if (!busy()) form(slot('new-' + b.dataset.new), b.dataset.new, null, zone, after); });
  $v.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => {
    if (busy()) return;
    const i = b.dataset.ed.indexOf('|'), k = b.dataset.ed.slice(0, i), key = b.dataset.ed.slice(i + 1);
    form(slot('e-' + b.dataset.ed), k, d[k].find(r => keyOf(k, r) === key), zone, after);
  });

  const $z = $v.querySelector('#ref-zm');
  if (!$z) return;
  const read = () => [...$z.querySelectorAll('[data-m]')].filter(c => c.checked).map(c => +c.dataset.m);
  const first = JSON.stringify(read()), $b = $z.querySelector('[type=submit]'), $c = $z.querySelector('#zm-cancel');
  const changed = () => JSON.stringify(read()) !== first;
  const others = [...$z.querySelectorAll('[data-m]')];
  others.forEach(c => c.onchange = () => {
    if (dirty() && !$z.dataset.on) { c.checked = !c.checked; busy(); return; }       // открыта другая форма
    if (!$z.dataset.on) $v.querySelectorAll('[data-slot]').forEach(s => { s.innerHTML = ''; });   // нетронутая форма рядом — закрыть
    if (changed()) { $z.dataset.on = 1; dirty = () => $z.isConnected && changed(); } else { delete $z.dataset.on; dirty = () => false; }
    $b.disabled = $c.hidden = !changed();
  });
  $c.onclick = () => { const was = JSON.parse(first); others.forEach(c => { c.checked = was.includes(+c.dataset.m); }); delete $z.dataset.on; dirty = () => false; $b.disabled = $c.hidden = true; };
  $z.onsubmit = async ev => {
    ev.preventDefault();
    if (!changed()) return;
    $b.disabled = true; $b.textContent = t('Сохраняю…');
    const { error } = await ctx.sb.rpc('save_ref', { p: { table: 'zones', key: String(zone.id), updated_at: zone.updated_at, values: {}, materials: read() } });
    if (error) { $b.disabled = false; $b.textContent = t('Сохранить'); $z.querySelector('#zm-err').textContent = t('Не сохранилось: {e}', { e: error.message }); return; }
    after(t('Сохранено.'));
  };
}

// ---------------------------------------------------------------- форма строки
function form($slot, tb, row, zone, after) {
  const isNew = !row, coded = tb === 'functions' || tb === 'inspection_codes', insp = tb === 'inspection_codes';
  const key = row ? keyOf(tb, row) : null, used = row && usesOf(tb, key), lock = isLocked(tb, row);
  const inp = (id, label, val, { en = false, max = 120, dis = false, ph = '', list = '' } = {}) => `<label for="${id}">${label}</label>
    <input type="text" id="${id}" maxlength="${max}" value="${esc(val || '')}"${en ? ' lang="en"' : ''}${dis ? ' disabled' : ''}${ph ? ` placeholder="${esc(ph)}"` : ''}${list ? ` list="${list}"` : ''}>`;
  const EN = t('По-английски'), enPh = t('пусто — на экране русское');
  const nItems = tb === 'stages' && used ? Number(used.schedule_items || 0) : 0;
  let mats = '';
  if (tb === 'parts') {
    const mine = row ? partMats(row.id) : new Set(), inZone = zoneMats(zone.id);
    const box = m => `<label class="check"><input type="checkbox" data-pm="${m.id}"${mine.has(m.id) ? ' checked' : ''}> ${esc(m.name)}</label>`;
    const near = d.materials.filter(m => inZone.has(m.id) || mine.has(m.id)), far = d.materials.filter(m => !near.includes(m));
    mats = `<label>${t('Из чего бывает')}</label><div class="covmats">${near.map(box).join('')}</div>
      ${far.length ? `<details class="more"><summary>${t('другие материалы — добавятся и в зону')}</summary><div class="covmats">${far.map(box).join('')}</div></details>` : ''}`;
  }
  $slot.innerHTML = `<form class="pedit cform kb-form" autocomplete="off">
    ${isNew && coded ? inp('r-code', t('Код') + ` <span class="muted">${t('— постоянный, потом не меняется')}</span>`, '', { max: insp ? 6 : 5, ph: insp ? t('до 6 знаков') : t('2–5 латинских букв') }) : ''}
    ${inp('r-main', insp ? t('Значение') : t('Название'), row && mainOf(tb, row), { dis: lock })}
    ${lock ? `<div class="hint">${t('Русское название постоянное: приложение узнаёт эту строку по имени.')}</div>` : ''}
    ${nItems ? `<div class="hint">${t('Название сменится сразу в пунктах регламента ({n}). Старые наряды останутся с прежним.', { n: nItems })}</div>` : ''}
    ${inp('r-en', EN, row && enOf(tb, row), { en: true, ph: enPh })}
    ${insp ? inp('r-grp', t('Группа'), row?.grp, { list: 'r-grps' }) + `<datalist id="r-grps">${[...new Set(d.inspection_codes.map(c => c.grp))].map(g => `<option value="${esc(g)}">`).join('')}</datalist>`
      + inp('r-grpen', t('Группа по-английски — общая для всех её кодов'), row ? grpEn(row.grp) : '', { en: true }) : ''}
    ${tb === 'functions' ? `<label for="r-note">${t('Пояснение')}</label><textarea id="r-note" rows="2" maxlength="1000">${esc(row?.note || '')}</textarea>
      <label for="r-noteen">${t('Пояснение по-английски')}</label><textarea id="r-noteen" lang="en" rows="2" maxlength="1000">${esc(row?.note_en || '')}</textarea>` : ''}
    ${tb === 'wash_methods' ? `<label for="r-kind">${t('Вид')}</label><select id="r-kind">${isNew ? `<option value="">${t('— выбрать')}</option>` : ''}${KINDS.map(k => `<option value="${k}"${row?.kind === k ? ' selected' : ''}>${tc(k, 'вид мойки')}</option>`).join('')}</select>
      <label for="r-when">${t('Когда подходит')}</label><textarea id="r-when" rows="2" maxlength="1000">${esc(row?.suitable_when || '')}</textarea>` : ''}
    ${mats}
    <div class="actions"><button class="btn small" type="submit">${t('Сохранить')}</button><button class="btn ghost small" type="button" id="r-cancel">${t('Отмена')}</button>
      ${row && isOwner() && !used && !lock ? `<button class="btn ghost small danger right" type="button" id="r-del">${t('Удалить')}</button>` : ''}</div>
    <div class="err" id="r-err"></div></form>`;
  const $f = $slot.querySelector('form'), $ = id => $f.querySelector('#' + id), v = id => $(id)?.value.trim() || null;
  const $e = $('r-err');
  const read = () => {
    const o = { values: insp ? { meaning: v('r-main'), meaning_en: v('r-en'), grp: v('r-grp'), grp_en: v('r-grpen') } : { name: v('r-main'), name_en: v('r-en') } };
    if (tb === 'functions') { o.values.note = v('r-note'); o.values.note_en = v('r-noteen'); }
    if (tb === 'wash_methods') { o.values.kind = v('r-kind'); o.values.suitable_when = v('r-when'); }
    if (isNew && coded) o.code = tb === 'functions' ? (v('r-code') || '').toUpperCase() : v('r-code') || '';
    if (tb === 'parts') o.materials = [...$f.querySelectorAll('[data-pm]')].filter(c => c.checked).map(c => +c.dataset.pm);
    return o;
  };
  const first = JSON.stringify(read());
  dirty = () => $f.isConnected && JSON.stringify(read()) !== first;
  const close = () => { dirty = () => false; $slot.innerHTML = ''; };
  if (insp) $('r-grp').oninput = () => { const g = v('r-grp'); if (d.inspection_codes.some(c => c.grp === g)) $('r-grpen').value = grpEn(g); };
  ($('r-code') || (lock ? $('r-en') : $('r-main'))).focus();
  $('r-cancel').onclick = close;
  const name = o => insp ? (o.code || key) : o.values.name;

  if ($('r-del')) $('r-del').onclick = async () => {
    const a = insp || tb === 'functions' ? `${key} · ${mainOf(tb, row)}` : row.name;
    if (!confirm(coded ? t('Удалить «{a}»? Этот код потом нельзя будет завести заново.', { a }) : t('Удалить «{a}»?', { a }))) return;
    const { error } = await ctx.sb.rpc('delete_ref', { p_table: tb, p_key: key });
    if (error) { $e.textContent = t('Не удалилось: {e}', { e: error.message }); return; }
    if (tb === 'zones') { dirty = () => false; await ctx.reload(); ctx.go('#/ref/zones'); return; }
    after(t('«{a}»: удалено.', { a: esc(a) }));
  };
  $f.onsubmit = async ev => {
    ev.preventDefault();
    const o = read();
    if (isNew && coded && !o.code) { $e.textContent = t('Нужен код.'); return; }
    if (insp ? !o.values.meaning : !o.values.name) { $e.textContent = insp ? t('Нужно значение.') : t('Нужно название.'); return; }
    if (insp && !o.values.grp) { $e.textContent = t('Нужна группа.'); return; }
    if (tb === 'wash_methods' && !o.values.kind) { $e.textContent = t('Нужен вид мойки.'); return; }
    if (!isNew && !dirty()) return close();
    const $b = $f.querySelector('[type=submit]'); $b.disabled = true; $b.textContent = t('Сохраняю…');
    const p = { table: tb, key, ...o, ...(isNew ? (tb === 'parts' ? { zone_id: zone.id } : {}) : { updated_at: row.updated_at }) };
    const { data, error } = await ctx.sb.rpc('save_ref', { p });
    if (error) { $b.disabled = false; $b.textContent = t('Сохранить'); $e.textContent = t('Не сохранилось: {e}', { e: error.message }); return; }
    after(isNew ? t('«{a}»: добавлено.', { a: esc(name(o)) })
      : t('Сохранено.') + (data?.items ? ' ' + t('Пунктов регламента с новым названием: {n}.', { n: data.items }) : ''));
  };
}
