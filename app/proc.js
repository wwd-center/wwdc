// WWDC · процедуры (proc.js): список, карточка, печать; правка — владелец и модераторы (0.5).
// Сохранение — одной функцией базы save_procedure (09_procedures_coverage_edit.sql): поля, шаги,
// оборудование и привязка функция × поверхность — разом (0.6; до 0.6 привязка правилась только SQL). В архив / вернуть — редакторы, удалить — владелец.
// Данные: procedures, procedure_steps, equipment + equipment_procedures, procedure_coverage.
// 0.41: оборудование в карточке — ссылкой на карточку инструмента (#/eq/<id>).
// 0.32: howtos убрана (24_knowledge.sql) — её заменило «интересное» в «Знаниях» (kb.js).
// Привязка — функция × поверхность (не бутылка): «Чем» в карточке процедуры — средства, у которых
// в «Применении» есть та же функция на той же поверхности; сначала с моей полки, по остроте (0.21).
// В карточку средства (app.js) кладётся p.procs — процедуры, где средство подходит.

import { strHtml } from './strength.js';
import { procGaps, todoHtml, todoLine, procWhy } from './gaps.js';
import { notify } from './notify.js';
import { setReqFlash } from './req.js';
import { mountPracticeRefs } from './practice.js';   // 0.44
import { t, rz, rm, rf, rsurf, refAlt, txs, txh, txp, txAll, enRow, enNo, enItem, enOrphan, saveTextsEn, enDone, enFail } from './i18n.js';   // 0.48; 0.51 — справочники; 0.53 — английские поля
// 0.39 (29_forms.sql, пользователь 20.12): ОДНА ФОРМА В ДВУХ РЕЖИМАХ, как у средства (0.36).
//   * друг (и любой участник) — #/proc/propose: та же форма, обязательны название и «словами: зачем»;
//     статуса и «по существу» нет; уходит ЗАЯВКОЙ «новая процедура» (payload v2 — форма целиком), письмо редакторам;
//     своя заявка на рассмотрении правится там же: #/proc/propose/<№>;
//   * редактор — «Проверить и внести» (#/proc/new/<№>): форма заполнена из заявки, статус «черновик»;
//     save_procedure с request_id — заявка сама «принято», у процедуры — автор; автору — письмо.
// 0.53 (двуязычность, шаг 4, часть 2): у редактора под названием, уточнением, «Нужно», временем, «Внимание» и каждым
//   шагом — поле «EN» (38_texts_en.sql). Сохраняется после save_procedure функцией save_texts_en — только изменённое.
//   Шаг в базе живёт на своём номере, поэтому английское шлётся по номерам после сохранения: шаг переехал (↑ ↓ ✕) —
//   его английское едет с ним. Правка только английского — save_procedure не зовётся (дата, журнал не меняются).

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const norm = s => String(s ?? '').toLowerCase().replace(/ё/g, 'е');
const ruDate = d => d ? new Date(d).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const num = code => parseInt(String(code).slice(1), 10) || 0;
const isTBA = p => p.status === 'TBA';

// P07, P33 в тексте — ссылкой на процедуру (если такая есть); остальное экранируется.
function linkify(text, known) {
  return esc(text).replace(/\bP\d{2,}\b/g, c => known.has(c) ? `<a class="pref" href="#/proc/${c}">${c}</a>` : c);
}

const FN_ORDER = ['RW','WW','DA','QDE','QDI','GL','CL','APC','PW','DEC','PREP','CLN','DRS','PROT','POL','MF','ODR'];
const ROLE_ORDER = { 'основной': 0, 'допустимый': 1 };
const fnIdx = f => { const i = FN_ORDER.indexOf(f); return i < 0 ? 99 : i; };

// 0.30: «Покрывает» — из привязки функция × поверхность (решено 19.12): строка на функцию,
// «QDI — Салон: пластик, кожа; Багажник: пластик»; текст covers — только уточнение словами.
export function coverLines(keys, surfaces, zoneOrder) {
  const surf = new Map(surfaces.map(x => [x.id, x]));
  const zi = z => { const i = zoneOrder.indexOf(z); return i < 0 ? 999 : i; };
  const by = new Map();
  for (const k of keys) {
    const [fn, sid] = k.split('|'); const x = surf.get(+sid); if (!x) continue;
    if (!by.has(fn)) by.set(fn, new Map());
    const z = x.zone?.name || '—'; const m = by.get(fn);
    if (!m.has(z)) m.set(z, []);
    m.get(z).push(rm(x.material?.name || '?'));
  }
  return [...by].sort((a, b) => fnIdx(a[0]) - fnIdx(b[0])).map(([fn, m]) => ({ fn,
    text: [...m].sort((a, b) => zi(a[0]) - zi(b[0])).map(([z, ms]) => `${z === '—' ? z : rz(z)}: ${ms.sort((a, b) => a.localeCompare(b, 'ru')).join(', ')}`).join('; ') }));
}
const r1 = n => n === 0 ? t('без разб.') : '1:' + n;
function ratioText(a) {                              // как в карточке средства: от слабой к крепкой
  if (a.ratio_note) return txp(a, 'ratio_note');   // 0.52
  if (a.is_rtu) return 'RTU';
  const w = a.ratio_weak, s = a.ratio_strong;
  if (w == null && s == null) return '—';
  if (w == null || s == null || w === s) return r1(w ?? s);
  return r1(w) + ' … ' + r1(s);
}

export async function loadProcedures(all, cat) {
  const [procs, steps, eq, eqp, cov] = await Promise.all([
    all('procedures'), all('procedure_steps'), all('equipment'), all('equipment_procedures'),
    all('procedure_coverage')
  ]);
  const byId = new Map(procs.map(p => [p.id, Object.assign(p, { steps: [], equipment: [], cov: [] })]));
  for (const c of cov) byId.get(c.procedure_id)?.cov.push(c);
  for (const s of steps) byId.get(s.procedure_id)?.steps.push(s);
  const eqById = new Map(eq.map(e => [e.id, e]));
  for (const l of eqp) { const p = byId.get(l.procedure_id), e = eqById.get(l.equipment_id); if (p && e) p.equipment.push(e); }
  const list = [...byId.values()].filter(p => !p.archived_at).sort((a, b) => num(a.code) - num(b.code));
  const archived = [...byId.values()].filter(p => p.archived_at).sort((a, b) => num(a.code) - num(b.code));
  for (const p of archived) { p.steps.sort((a, b) => a.step_no - b.step_no); p.fns = []; p.using = []; }
  // 0.51: «Покрывает» — считается при отрисовке (язык меняется на ходу), не при загрузке
  for (const p of [...list, ...archived]) Object.defineProperty(p, 'cover', { configurable: true, enumerable: true,
    get: () => coverLines(p.cov.map(c => c.function_code + '|' + c.surface_id), cat?.surfaces || [], cat?.zoneOrder || []) });
  const surfById = new Map((cat?.surfaces || []).map(x => [x.id, x]));
  for (const p of list) {
    p.steps.sort((a, b) => a.step_no - b.step_no);
    p.equipment.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    const alt = p.cov.flatMap(c => { const x = surfById.get(c.surface_id); return x ? [...refAlt(x.zone?.name), ...refAlt(x.material?.name), x.zone?.name, x.material?.name] : []; });
    p.hay = norm([p.code, ...txAll(p, 'name', 'covers', 'needs', 'attention'), ...p.cover.map(c => c.fn + ' ' + c.text), ...alt,
      ...p.steps.flatMap(s => txAll(s, 'body')), ...p.equipment.map(e => e.name)].filter(Boolean).join(' '));   // 0.52: тексты — оба языка
  }
  // «Чем»: функция × поверхность процедуры → строки «Применения»
  const appsByKey = new Map();
  for (const prod of cat?.list || []) {
    if (prod.archived_at) continue;
    prod.procs = [];
    for (const a of prod.apps) {
      const k = a.function_code + '|' + a.surface_id;
      if (!appsByKey.has(k)) appsByKey.set(k, []);
      appsByKey.get(k).push({ prod, a });
    }
  }
  for (const p of list) {
    const fns = new Map();                           // функция → средство → строки
    for (const c of p.cov) {
      for (const { prod, a } of appsByKey.get(c.function_code + '|' + c.surface_id) || []) {
        if (!fns.has(c.function_code)) fns.set(c.function_code, new Map());
        const m = fns.get(c.function_code);
        if (!m.has(prod)) m.set(prod, []);
        m.get(prod).push(a);
        if (!prod.procs.includes(p)) prod.procs.push(p);
      }
    }
    p.fns = [...new Set(p.cov.map(c => c.function_code))].sort((a, b) => fnIdx(a) - fnIdx(b));
    p.using = p.fns.map(fn => ({ fn, items: [...(fns.get(fn) || new Map())].map(([prod, apps]) => ({ prod, apps,
      role: Math.min(...apps.map(a => ROLE_ORDER[a.role] ?? 9)), str: Math.max(...apps.map(a => a.strength || 1)),
      rated: Math.max(0, ...apps.map(a => a.strength || 0)) })) }));
    for (const u of p.using) u.items.sort((a, b) => a.str - b.str || a.role - b.role || a.prod.name.localeCompare(b.prod.name, 'ru'));
  }
  for (const prod of cat?.list || []) prod.procs?.sort((a, b) => num(a.code) - num(b.code));
  const eqNames = eq.filter(e => !e.archived_at).map(e => e.name).sort((a, b) => a.localeCompare(b, 'ru'));
  // для редактора привязки: сколько средств базы даёт пара функция × поверхность
  const pairCount = k => new Set((appsByKey.get(k) || []).map(x => x.prod)).size;
  return { list, archived, eqNames, byCode: new Map([...list, ...archived].map(p => [p.code, p])),
    fnName: f => rf(f, cat?.fn?.get(f)?.name || ''), pairCount,
    fnCodes: [...(cat?.fn?.keys() || [])].sort((a, b) => fnIdx(a) - fnIdx(b)),
    surfaces: cat?.surfaces || [], zoneOrder: cat?.zoneOrder || [] };
}

// Строка средства в «Чем»: одна пропорция — просто она; разные — по зонам:
// «моторный отсек, проёмы дверей 1:20; колёса 1:10». Зона делится на материалы, только если
// у её материалов пропорции разные: «колёса (резина) 1:5; колёса (ЛКП, металл) 1:10».
function ratioLine(apps, rt) {
  const by = new Map(), zoneRatios = new Map();
  for (const a of apps) {
    const r = rt(a), z = a.surface?.zone?.name || '', m = a.surface?.material?.name || '';
    if (!by.has(r)) by.set(r, new Map());
    const zm = by.get(r);
    if (!zm.has(z)) zm.set(z, []);
    if (m && !zm.get(z).includes(rm(m))) zm.get(z).push(rm(m));
    if (!zoneRatios.has(z)) zoneRatios.set(z, new Set());
    zoneRatios.get(z).add(r);
  }
  const ratio = by.size === 1 ? [...by.keys()][0]
    : [...by].map(([r, zm]) => [...zm].map(([z, ms]) =>
        zoneRatios.get(z).size > 1 ? `${rz(z).toLowerCase()} (${ms.join(', ')})` : rz(z).toLowerCase()).join(', ') + ' ' + r).join('; ');
  return ratio;
}
// 0.25: своя пропорция — жирным, база (если отличается) — мелко
function usingLine(it) {
  const ratio = ratioLine(it.apps, ratioText);
  const base = it.apps.some(a => a.base) ? ratioLine(it.apps, a => ratioText(a.base || a)) : '';
  return `<a href="#/p/${esc(it.prod.code)}">${esc(it.prod.name)}</a> — <b>${esc(ratio)}</b>${base && base !== ratio ? ` <span class="muted">· ${t('база {r}', { r: esc(base) })}</span>` : ''}${it.role ? ` <span class="muted">· ${t('допустимый')}</span>` : ''}${it.rated ? ' ' + strHtml(it.rated) : ''}`;
}

function usingHtml(p, db) {
  if (!p.fns.length) return '';
  return `<h2>${t('Чем')}</h2>${p.using.map(u => {
    const mine = u.items.filter(i => i.prod.onShelf), rest = u.items.filter(i => !i.prod.onShelf);
    return `<div class="using"><div class="ufn"><span class="code">${esc(u.fn)}</span> ${esc(db.fnName(u.fn))}</div>
      ${mine.length ? `<ul class="eq">${mine.map(i => `<li>${usingLine(i)}</li>`).join('')}</ul>`
        : `<div class="muted">${u.items.length ? t('На полке нет.') : t('В базе пока нет средств с этой функцией на этих поверхностях.')}</div>`}
      ${rest.length ? `<div class="muted urest no-print">${mine.length ? t('В базе ещё') : t('В базе')}: ${rest.map(i =>
        `<a href="#/p/${esc(i.prod.code)}">${esc(i.prod.name)}</a>`).join(', ')}</div>` : ''}
    </div>`; }).join('')}`;
}

// ---------------------------------------------------------------- список
let q = '';
let onlyGaps = (() => { try { return sessionStorage.getItem('wwdc.procgaps') === '1'; } catch { return false; } })();
try { q = sessionStorage.getItem('wwdc.procq') || ''; } catch {}

export function showProcList($view, db) {
  const n = db.list.length, tba = db.list.filter(isTBA).length, ed = isEditor();
  // 0.27: полнота — только у владельца и модераторов
  for (const p of db.list) p.gaps = ed ? procGaps(p) : [];
  const nGaps = db.list.filter(p => p.gaps.length).length;
  if (!ed) onlyGaps = false;
  $view.innerHTML = `
    <div class="tools">
      <input type="search" id="pq" placeholder="${esc(t('Код, название, шаг, оборудование'))}" value="${esc(q)}" autocomplete="off">
      ${ed ? `<div class="codes"><button type="button" class="code toggle${onlyGaps ? ' on' : ''}" id="pgaps" title="${esc(t('TBA, без шагов или без привязки функция × поверхность (тогда «Чем» пусто)'))}">${t('не готовы · {n}', { n: nGaps })}</button></div>` : ''}
      <div class="count"><span id="pn"></span><span class="links">${ed ? `<a class="link" href="#/proc/new">${t('новая процедура')}</a>` : `<a class="link" href="#/proc/propose">${t('предложить процедуру')}</a>`}<a class="link" href="#/proc/all">${t('печать всех')}</a></span></div>
    </div>
    <ul class="list" id="pl"></ul>
    ${ed && db.archived.length ? `<details class="arch"><summary>${t('В архиве: {n}', { n: db.archived.length })}</summary><ul class="list">${db.archived.map(p => `
      <li><a href="#/proc/${esc(p.code)}"><div class="name"><span class="pcode">${esc(p.code)}</span>${txh(p, 'name', esc, true)}<span class="tag">${t('в архиве')}</span></div></a></li>`).join('')}</ul></details>` : ''}`;
  const $q = document.getElementById('pq');
  $q.oninput = () => { q = $q.value; try { sessionStorage.setItem('wwdc.procq', q); } catch {} draw(); };
  const $g = document.getElementById('pgaps');
  if ($g) $g.onclick = () => { onlyGaps = !onlyGaps; $g.classList.toggle('on', onlyGaps); try { sessionStorage.setItem('wwdc.procgaps', onlyGaps ? '1' : ''); } catch {} draw(); };
  draw();

  function draw() {
    const words = norm(q).split(/\s+/).filter(Boolean);
    const rows = db.list.filter(p => words.every(w => p.hay.includes(w)) && (!onlyGaps || p.gaps.length));
    document.getElementById('pn').textContent = t('{n} из {m}', { n: rows.length, m: n }) + (tba ? ` · TBA ${tba}` : '');
    document.getElementById('pl').innerHTML = rows.length ? rows.map(p => `
      <li><a href="#/proc/${esc(p.code)}">
        <div class="name"><span class="pcode">${esc(p.code)}</span>${txh(p, 'name', esc, true)}${isTBA(p) ? '<span class="tag">TBA</span>' : ''}${p.status === 'проверено' ? `<span class="tag mine">${t('проверено')}</span>` : ''}</div>
        ${p.cover?.length ? `<div class="meta">${p.cover.map(c => esc(c.fn + ' — ' + c.text)).join(' · ')}</div>` : p.covers ? `<div class="meta">${txh(p, 'covers', esc, true)}</div>` : ''}
        ${onlyGaps ? todoLine(p.gaps, 'не готово') : ''}
      </a></li>`).join('') : `<li class="empty">${t('Ничего не нашлось.')}</li>`;
  }
}

// ---------------------------------------------------------------- карточка
function cardHtml(p, db) {
  const known = db.byCode;
  const lk = s => linkify(s, known);                  // 0.52: тексты — txh(p, поле, lk): английский или русский с пометкой
  // «Покрывает»: строки из привязки (функция — зона: материалы), под ними — уточнение словами
  const coverHtml = (p.cover || []).map(c => `<div><span class="code">${esc(c.fn)}</span> ${esc(c.text)}</div>`).join('')
    + (p.covers ? `<div class="${p.cover?.length ? 'covnote' : ''}">${txh(p, 'covers', lk)}</div>` : '');
  const facts = [[t('Покрывает'), coverHtml], [t('Нужно'), txh(p, 'needs', lk)], [t('Время'), txh(p, 'duration', lk)]].filter(([, v]) => v);
  const tba = isTBA(p);
  return `<article class="card proc">
      <div class="pcodebig">${esc(p.code)}${p.archived_at ? ` <span class="badge no-print">${t('в архиве')}</span>` : ''}${tba ? ` <span class="badge">${t('TBA — текста пока нет')}</span>` : ''}${p.status === 'черновик' ? ` <span class="badge muted-b no-print">${t('черновик')}</span>` : ''}</div>
      <h1>${txh(p, 'name')}</h1>
      ${facts.length ? `<dl class="facts">${facts.map(([k, v], i) => `<dt>${esc(k)}</dt><dd${i === 0 ? ' class="cover"' : ''}>${v}</dd>`).join('')}</dl>` : ''}
      ${p.attention ? (tba
        ? `<div class="todo"><b>${t('Что заполнить:')}</b> ${txh(p, 'attention', lk)}</div>`
        : `<div class="careful">${t('Внимание:')} ${txh(p, 'attention', lk)}</div>`) : ''}
      ${p.steps.length ? `<h2>${t('Шаги')}</h2><ol class="steps">${p.steps.map(s => `<li value="${s.step_no}">${txh(s, 'body', lk)}</li>`).join('')}</ol>` : ''}
      ${usingHtml(p, db)}
      ${p.equipment.length ? `<h2>${t('Оборудование')}</h2><ul class="eq">${p.equipment.map(e =>
        `<li><a href="#/eq/${e.id}">${esc(e.name)}</a>${e.purpose ? ` <span class="muted">— ${txh(e, 'purpose', esc, true)}</span>` : ''}</li>`).join('')}</ul>` : ''}
      <div class="printfoot">WWDC · ${esc(p.code)} · ${p.changed_on ? t('ред. {d}', { d: ruDate(p.changed_on) }) : t('напечатано {d}', { d: ruDate(new Date()) })}</div>
    </article>`;
}

export function showProcCard($view, db, code) {
  const p = db.byCode.get(code);
  if (!p) { $view.innerHTML = `<a class="back" href="#/proc">${t('← Процедуры')}</a><p>${t('Процедуры «{c}» нет.', { c: esc(code) })}</p>`; return; }
  const i = db.list.indexOf(p), prev = i < 0 ? null : db.list[i - 1], next = i < 0 ? null : db.list[i + 1];
  const ed = isEditor();
  setTimeout(() => { procFlash = ''; });               // 0.53: сообщение после сохранения — один раз
  $view.innerHTML = `
    <a class="back" href="#/proc">${t('← Процедуры')}</a>
    ${procFlash ? `<div class="flash no-print">${esc(procFlash)}</div>` : ''}
    ${cardHtml(p, db)}
    ${ed ? todoHtml(procGaps(p), { title: 'Не готово:', links: true, why: procWhy(p), print: false }) : ''}
    <div class="actions no-print">
      <button class="btn ghost" type="button" onclick="window.print()">${t('Печать A4')}</button>
      ${ed && !p.archived_at ? `<a class="btn ghost" href="#/proc/${esc(p.code)}/edit">${t('Править')}</a>` : ''}
      ${ed && p.archived_at ? `<button class="btn ghost" type="button" id="unarch">${t('Вернуть из архива')}</button>` : ''}
      ${p.archived_at && isOwner() ? `<button class="btn ghost danger" type="button" id="del">${t('Удалить навсегда')}</button>` : ''}
    </div>
    <div class="err" id="perr"></div>
    <div class="no-print prrefs" id="pr-pract"></div>
    <nav class="pnav no-print">
      ${prev ? `<a href="#/proc/${prev.code}">← ${esc(prev.code)} ${esc(txs(prev, 'name'))}</a>` : '<span></span>'}
      ${next ? `<a href="#/proc/${next.code}">${esc(next.code)} ${esc(txs(next, 'name'))} →</a>` : '<span></span>'}
    </nav>
    ${ed ? `<p class="small no-print" style="margin-top:28px"><a class="muted" id="pr-hist" href="#/log/proc/${esc(p.code)}">${t('История правок')}</a></p>` : ''}`;
  window.wwdcPrintName = window.wwdcPrintFile?.(p.code, p.changed_on);   // WWDC_<ред.>_P21
  mountPracticeRefs(document.getElementById('pr-pract'), 'procedure_id', p.id);   // 0.44
  const $err = document.getElementById('perr');
  const un = document.getElementById('unarch');
  if (un) un.onclick = async () => {
    un.disabled = true;
    const { error } = await ctx.sb.from('procedures').update({ archived_at: null }).eq('id', p.id);
    if (error) { un.disabled = false; $err.textContent = t('Не вышло: {e}', { e: error.message }); return; }
    await ctx.reload(); ctx.go('#/proc/' + p.code);
  };
  const del = document.getElementById('del');
  if (del) del.onclick = async () => {
    if (prompt(t('Удалить {c} «{n}» навсегда — вместе с шагами и привязкой? Код {c} больше не займётся. Для подтверждения впишите код:', { c: p.code, n: p.name })) !== p.code) return;
    del.disabled = true;
    const { data, error } = await ctx.sb.from('procedures').delete().eq('id', p.id).select('id');
    if (error || !data?.length) { del.disabled = false; $err.textContent = t('Не вышло: {e}', { e: error?.message || t('нет права') }); return; }
    await ctx.reload(); ctx.go('#/proc');
  };
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- печать всех
// Каждая процедура — со своего листа (правка → перепечатка одного листа). TBA — по галочке.
let withTBA = false;

export function showProcAll($view, db) {
  const rows = db.list.filter(p => withTBA || !isTBA(p));
  const tba = db.list.filter(isTBA).length;
  $view.innerHTML = `
    <a class="back" href="#/proc">${t('← Процедуры')}</a>
    <div class="walltools no-print">
      <button class="btn" id="pprint" type="button">${t('Печать')}</button>
      ${tba ? `<label class="check"><input type="checkbox" id="ptba"${withTBA ? ' checked' : ''}> ${t('и TBA ({n})', { n: tba })}</label>` : ''}
      <div class="hint">${t('{n} процедур, каждая — с нового листа A4. Одну перепечатать — «Страницы» в окне печати или из её карточки.', { n: rows.length })}</div>
    </div>
    <div class="procall">${rows.map(p => cardHtml(p, db)).join('')}</div>`;
  window.wwdcPrintName = window.wwdcPrintFile?.(t('Процедуры') + (withTBA ? t('_с-TBA') : ''));
  document.getElementById('pprint').onclick = () => window.print();
  const cb = document.getElementById('ptba');
  if (cb) cb.onchange = () => { withTBA = cb.checked; showProcAll($view, db); };
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- правка (владелец и модераторы)
// Права решает база (save_procedure проверяет роль сама); здесь — только что показывать.
const ctx = { sb: null, role: '', uid: '', db: () => null, reload: async () => {}, go: h => { location.hash = h; } };
let procFlash = '';                                  // 0.53: после сохранения — «По-английски изменено строк: N.»
export function setProcCtx(c) { Object.assign(ctx, c); }
const isEditor = () => ctx.role === 'владелец' || ctx.role === 'модератор';
const isOwner = () => ctx.role === 'владелец';

// несохранённое: app.js спрашивает перед уходом со страницы
let dirty = () => false;
export function procCanLeave() {
  if (!dirty()) return true;
  if (!confirm(t('Правка не сохранена. Уйти и потерять её?'))) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

const STATUSES = ['TBA', 'черновик', 'проверено'];

export const showProcPropose = ($view, db, reqId) => showProcEdit($view, db, null, { mode: 'propose', reqId });
export const showProcIntake = ($view, db, reqId) => showProcEdit($view, db, null, { mode: 'intake', reqId });

export async function showProcEdit($view, db, code, opt = {}) {
  const propose = opt.mode === 'propose', intake = opt.mode === 'intake';
  const isNew = !code;
  const p = isNew ? null : db.byCode.get(code);
  if (!isEditor() && !propose) { $view.innerHTML = `<a class="back" href="#/proc">${t('← Процедуры')}</a><p>${t('Править процедуры могут владелец и модераторы.')}</p>`; return; }
  if (!isNew && !p) { $view.innerHTML = `<a class="back" href="#/proc">${t('← Процедуры')}</a><p>${t('Процедуры «{c}» нет.', { c: esc(code) })}</p>`; return; }
  if (p?.archived_at) { location.hash = '#/proc/' + p.code; return; }
  let req = null;
  if (opt.reqId) {
    $view.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
    const { data } = await ctx.sb.from('requests').select('id, kind, payload, body, status, author_id').eq('id', opt.reqId).maybeSingle();
    req = data;
    if (!req || req.kind !== 'новая процедура' || req.status !== 'на рассмотрении' || (propose && req.author_id !== ctx.uid)) {
      $view.innerHTML = `<a class="back" href="#/req${req ? '/' + req.id : ''}">← ${req ? t('Заявка') : t('Заявки')}</a><p>${propose
        ? t('Править можно только свою заявку «новая процедура», пока она на рассмотрении.')
        : t('Внести можно только заявку «новая процедура», пока она на рассмотрении.')}</p>`; return;
    }
  }
  const pl = req?.payload?.v === 2 ? req.payload : null;

  const f = {
    name: p?.name || '', status: p?.status || 'TBA', covers: p?.covers || '', needs: p?.needs || '',
    duration: p?.duration || '', attention: p?.attention || '',
    steps: p ? p.steps.map(s => s.body) : [], equipment: p ? p.equipment.map(e => e.name) : [],
    name_en: p?.name_en || '', covers_en: p?.covers_en || '', needs_en: p?.needs_en || '', duration_en: p?.duration_en || '',
    attention_en: p?.attention_en || '', stepsEn: p ? p.steps.map(s => s.body_en || '') : [],
    cov: p ? p.cov.map(c => c.function_code + '|' + c.surface_id) : [],     // «APC|12»
    substantive: false
  };
  if (propose || intake) { f.status = 'черновик'; f.body = propose && req ? req.body || '' : ''; }
  if (pl) {                                           // из заявки: то, что заполнил автор
    const sids = new Set(db.surfaces.map(x => x.id));
    Object.assign(f, { name: pl.name || '', covers: pl.covers || '', needs: pl.needs || '', duration: pl.duration || '',
      attention: pl.attention || '', steps: (pl.steps || []).filter(Boolean), equipment: pl.equipment || [],
      cov: (pl.cov || []).filter(k => { const [fn, sid] = String(k).split('|'); return db.fnCodes.includes(fn) && sids.has(+sid); }) });
    f.stepsEn = f.steps.map(() => '');
  }
  const snap = () => JSON.stringify({ ...f, steps: f.steps.map(s => s.trim()).filter(Boolean), cov: [...f.cov].sort() });
  const start = snap();
  dirty = () => snap() !== start;
  // 0.53: английские поля — у редактора и только если в базе есть 38 (столбцы _en)
  const hasEn = !propose && (p ? 'name_en' in p : db.list.some(x => 'name_en' in x));
  const EN_KEYS = ['name_en', 'covers_en', 'needs_en', 'duration_en', 'attention_en'];
  const stepPairs = () => f.steps.map((s, i) => ({ ru: s.trim(), en: f.stepsEn[i] || '' })).filter(x => x.ru);
  const snapMain = () => JSON.stringify({ ...f, ...Object.fromEntries(EN_KEYS.map(k => [k, 0])), stepsEn: 0,
    steps: f.steps.map(s => s.trim()).filter(Boolean), cov: [...f.cov].sort() });
  const startMain = snapMain();
  const en = (id, k, o) => hasEn ? enRow(`id="${id}"`, f[k], o) : '';
  const back = req ? '#/req/' + req.id : isNew ? '#/proc' : '#/proc/' + p.code;

  $view.innerHTML = `
    <a class="back" href="${back}">← ${req ? t('Заявка') : isNew ? t('Процедуры') : esc(p.code) + ' ' + esc(p.name)}</a>
    <form class="pedit" id="pf" autocomplete="off">
      <div class="pcodebig">${propose ? (req ? t('Заявка № {n} — новая процедура', { n: req.id }) : t('Предложить новую процедуру'))
        : intake ? `${t('Проверить и внести')} <span class="muted">${t('· код — следующий свободный')}</span>`
        : isNew ? `${t('Новая процедура')} <span class="muted">${t('· код — следующий свободный')}</span>` : esc(p.code)}</div>
      ${propose ? `<div class="hint pintro">${t('Та же форма, что у процедур в базе. Заполните, что знаете; обязательны название и «словами» внизу. Уйдёт заявкой; внесёт владелец или модератор, ответ придёт письмом.')}</div>` : ''}
      ${intake ? `<div class="flash">${t('Заявка')} <a href="#/req/${req.id}">№ ${req.id}</a> · ${esc(ctx.db()?.who?.get(req.author_id) || '—')}${req.body ? ': ' + esc(req.body.split('\n')[0].slice(0, 140)) : ''}<div class="muted small">${t('Проверьте и поправьте; «Внести» — заявка сама станет «принято», автору уйдёт письмо.')}</div></div>` : ''}
      <label for="f-name">${t('Название')}</label>
      <input type="text" id="f-name" value="${esc(f.name)}" required>
      ${en('f-name-en', 'name_en', { area: false })}
      <div${propose ? ' hidden' : ''}><label for="f-status">${t('Статус')}</label>
      <select id="f-status">${STATUSES.map(s => `<option value="${esc(s)}"${s === f.status ? ' selected' : ''}>${esc(t(s))}</option>`).join('')}</select>
      <div class="hint">${t('TBA — текста нет; черновик — написано, руками не проверено; проверено — сделано по тексту, работает.')}</div></div>
      <label>${t('Покрывает')} <span class="muted">${t('— собирается из привязки функция × поверхность (внизу формы)')}</span></label>
      <div class="covauto" id="f-covauto"></div>
      <label for="f-covers">${t('Уточнение словами')} <span class="muted">${t('— необязательно; то, чего привязка не скажет («только сильно загрязнённые», «кроме перфорации»)')}</span></label>
      <textarea id="f-covers" rows="2">${esc(f.covers)}</textarea>
      ${en('f-covers-en', 'covers_en')}
      <div class="hint" id="f-covdup" hidden>${t('Если текст только повторяет строки привязки (перенесён из AppSheet) — его можно стереть: на карточке он встаёт уточнением под ними.')}</div>
      <div class="two">
        <div><label for="f-needs">${t('Нужно')}</label><textarea id="f-needs" rows="2">${esc(f.needs)}</textarea>${en('f-needs-en', 'needs_en')}</div>
        <div><label for="f-duration">${t('Время')}</label><input type="text" id="f-duration" value="${esc(f.duration)}" placeholder="${esc(t('40–60 мин'))}">${en('f-duration-en', 'duration_en', { area: false })}</div>
      </div>
      <label for="f-att" id="f-att-l"></label>
      <textarea id="f-att" rows="2">${esc(f.attention)}</textarea>
      ${en('f-att-en', 'attention_en')}
      <div class="hint" id="f-att-h"></div>

      <h2>${t('Шаги')}</h2>
      ${!propose && !hasEn ? enNo() : ''}
      <ol class="esteps" id="f-steps"></ol>
      <button class="btn ghost small" type="button" id="f-add">${t('+ шаг')}</button>
      <div class="hint">${t('Пустой шаг при сохранении выбрасывается. P07, P33 в тексте станут ссылками.')}</div>

      <h2>${t('Оборудование')}</h2>
      <div class="chips" id="f-eq"></div>
      <div class="eqadd">
        <input type="text" id="f-eqin" list="f-eqlist" placeholder="${esc(t('Название из списка или новое'))}">
        <button class="btn ghost small" type="button" id="f-eqbtn">${t('добавить')}</button>
      </div>
      <datalist id="f-eqlist">${db.eqNames.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <div class="hint">${t('Нового названия нет в списке — заведётся в «Оборудовании» при сохранении.')}</div>

      <h2>${t('Привязка — функция × поверхность')}</h2>
      <div class="hint" style="margin:0 0 10px">${t('Из неё считается «Чем»: средства, у которых в «Применении» та же функция на той же поверхности. Число — сколько таких средств в базе; 0 — пунктиром.')}</div>
      <div class="cov" id="f-cov"></div>
      <div class="covadd">
        <select id="f-cf" aria-label="${esc(t('Функция'))}">${db.fnCodes.map(c => `<option value="${esc(c)}">${esc(c)} — ${esc(db.fnName(c))}</option>`).join('')}</select>
        <select id="f-cz" aria-label="${esc(t('Зона'))}"></select>
      </div>
      <div class="covmats" id="f-cm"></div>

      ${propose ? `<label for="f-body">${t('Словами')} <span class="muted">${t('— обязательно: для чего процедура, откуда (опыт, видео, производитель)')}</span></label>
        <textarea id="f-body" rows="3">${esc(f.body)}</textarea>` : ''}
      ${isNew ? '' : `<label class="check sub"><input type="checkbox" id="f-subst"><span>${t('Правка по существу — дата «ред.» станет сегодняшней, процедуру перепечатать')}
        <span class="muted">(${t('сейчас: {d}', { d: p.changed_on ? t('ред. {d}', { d: ruDate(p.changed_on) }) : t('без даты') })})</span></span></label>`}

      <div class="actions">
        <button class="btn" type="submit" id="f-save">${propose ? (req ? t('Сохранить заявку') : t('Отправить заявкой')) : intake ? t('Внести') : t('Сохранить')}</button>
        <a class="btn ghost" href="${back}">${t('Отмена')}</a>
        ${isNew ? '' : `<button class="btn ghost right" type="button" id="f-arch">${t('В архив')}</button>`}
      </div>
      <div class="err" id="f-err"></div>
    </form>`;

  const $ = id => document.getElementById(id);
  const fit = el => { el.style.height = 'auto'; el.style.height = el.scrollHeight + 2 + 'px'; };
  if (propose) { const el = $('f-body'); fit(el); el.oninput = () => { f.body = el.value; fit(el); }; }
  ['f-covers', 'f-needs', 'f-att'].forEach(id => { const el = $(id); fit(el); el.addEventListener('input', () => fit(el)); });
  $('f-name').oninput = e => { f.name = e.target.value; };
  $('f-covers').oninput = e => { f.covers = e.target.value; fit(e.target); covAuto(); };
  $('f-needs').oninput = e => { f.needs = e.target.value; fit(e.target); };
  $('f-duration').oninput = e => { f.duration = e.target.value; };
  $('f-att').oninput = e => { f.attention = e.target.value; fit(e.target); };
  const subst = $('f-subst');
  if (subst) subst.onchange = () => { f.substantive = subst.checked; };
  if (hasEn) for (const [id, k] of [['f-name-en', 'name_en'], ['f-covers-en', 'covers_en'], ['f-needs-en', 'needs_en'], ['f-duration-en', 'duration_en'], ['f-att-en', 'attention_en']]) {
    const el = $(id); if (el.tagName === 'TEXTAREA') fit(el);
    el.oninput = () => { f[k] = el.value; if (el.tagName === 'TEXTAREA') fit(el); };
  }

  const wasTBA = p?.status === 'TBA';
  function att() {
    const tba = f.status === 'TBA';
    $('f-att-l').textContent = tba ? t('Что заполнить') : t('Внимание');
    $('f-att-h').textContent = tba ? t('У TBA это поле — список того, чего не хватает (на карточке — в пунктирной рамке).')
      : wasTBA ? t('Было «Что заполнить» — теперь это «Внимание» (жирным на карточке). Список недостающего уберите или замените предупреждением.')
      : t('Жирным на карточке и на бумаге.');
  }
  $('f-status').onchange = e => {
    f.status = e.target.value; att();
    if (wasTBA && f.status !== 'TBA' && subst && !subst.checked) { subst.checked = true; f.substantive = true; }
  };
  att();

  // шаги
  function drawSteps(focus) {
    $('f-steps').innerHTML = f.steps.map((s, i) => `
      <li data-i="${i}"><span class="sn">${i + 1}</span>
        ${hasEn ? `<div><textarea rows="1" data-i="${i}">${esc(s)}</textarea>${enRow(`data-ie="${i}"`, f.stepsEn[i])}</div>` : `<textarea rows="1" data-i="${i}">${esc(s)}</textarea>`}
        <span class="sbtn">
          <button type="button" data-a="up" data-i="${i}" title="${esc(t('выше'))}"${i ? '' : ' disabled'}>↑</button>
          <button type="button" data-a="down" data-i="${i}" title="${esc(t('ниже'))}"${i < f.steps.length - 1 ? '' : ' disabled'}>↓</button>
          <button type="button" data-a="del" data-i="${i}" title="${esc(t('убрать шаг'))}">✕</button>
        </span></li>`).join('') || `<li class="muted none">${t('Шагов пока нет.')}</li>`;
    $('f-steps').querySelectorAll('textarea[data-i]').forEach(el => {
      fit(el);
      el.oninput = () => { f.steps[+el.dataset.i] = el.value; fit(el); };
    });
    $('f-steps').querySelectorAll('textarea[data-ie]').forEach(el => {
      fit(el);
      el.oninput = () => { f.stepsEn[+el.dataset.ie] = el.value; fit(el); };
    });
    if (focus != null) $('f-steps').querySelector(`textarea[data-i="${focus}"]`)?.focus();
  }
  $('f-steps').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const i = +b.dataset.i, a = b.dataset.a, st = f.steps, se = f.stepsEn;   // английское шага едет вместе с ним
    if (a === 'up' && i > 0) { [st[i - 1], st[i]] = [st[i], st[i - 1]]; [se[i - 1], se[i]] = [se[i], se[i - 1]]; drawSteps(i - 1); }
    if (a === 'down' && i < st.length - 1) { [st[i + 1], st[i]] = [st[i], st[i + 1]]; [se[i + 1], se[i]] = [se[i], se[i + 1]]; drawSteps(i + 1); }
    if (a === 'del' && ((!st[i].trim() && !String(se[i] || '').trim()) || confirm(t('Убрать шаг {n}?', { n: i + 1 })))) { st.splice(i, 1); se.splice(i, 1); drawSteps(); }
  };
  $('f-add').onclick = () => { f.steps.push(''); f.stepsEn.push(''); drawSteps(f.steps.length - 1); };
  drawSteps();

  // оборудование
  function drawEq() {
    $('f-eq').innerHTML = f.equipment.map((n, i) => `<span class="chip${db.eqNames.includes(n) ? '' : ' new'}">${esc(n)}${db.eqNames.includes(n) ? '' : ` <i>${t('новое')}</i>`}<button type="button" data-i="${i}" title="${esc(t('убрать'))}">✕</button></span>`).join('')
      || `<span class="muted">${t('Нет.')}</span>`;
  }
  $('f-eq').onclick = e => { const b = e.target.closest('button'); if (!b) return; f.equipment.splice(+b.dataset.i, 1); drawEq(); };
  function addEq() {
    const v = $('f-eqin').value.trim(); if (!v) return;
    const known = db.eqNames.find(n => n.toLowerCase() === v.toLowerCase()) || v;   // регистр — как в списке
    if (!f.equipment.some(n => n.toLowerCase() === known.toLowerCase())) f.equipment.push(known);
    $('f-eqin').value = ''; drawEq();
  }
  $('f-eqbtn').onclick = addEq;
  $('f-eqin').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addEq(); } };
  drawEq();

  // привязка функция × поверхность: выше — что есть (по функциям), ниже — функция, зона и галочки материалов
  const surfById = new Map(db.surfaces.map(s => [s.id, s]));
  const zoneIdx = z => { const i = db.zoneOrder.indexOf(z); return i < 0 ? 999 : i; };
  const byMat = (a, b) => String(a?.material?.name).localeCompare(String(b?.material?.name), 'ru');
  const sName = s => s ? rsurf(s.zone?.name, s.material?.name) : t('поверхность удалена');
  const zones = [...new Set(db.surfaces.filter(s => !s.archived).map(s => s.zone?.name).filter(Boolean))]
    .sort((a, b) => zoneIdx(a) - zoneIdx(b));
  $('f-cz').innerHTML = zones.map(z => `<option value="${esc(z)}">${esc(rz(z))}</option>`).join('');
  function pick(k) {                                 // поставить функцию и зону пары в выбор ниже
    const [fn, sid] = k.split('|'), s = surfById.get(+sid);
    $('f-cf').value = fn; if (s?.zone) $('f-cz').value = s.zone.name;
  }
  if (f.cov.length) pick(f.cov[0]); else if (db.fnCodes.includes('APC')) $('f-cf').value = 'APC';

  function drawCov() {
    const by = new Map();
    for (const k of f.cov) { const [fn, sid] = k.split('|'); if (!by.has(fn)) by.set(fn, []); by.get(fn).push(+sid); }
    $('f-cov').innerHTML = by.size ? [...by.keys()].sort((a, b) => fnIdx(a) - fnIdx(b)).map(fn => {
      const ids = by.get(fn).sort((a, b) => {
        const A = surfById.get(a), B = surfById.get(b);
        return zoneIdx(A?.zone?.name) - zoneIdx(B?.zone?.name) || byMat(A, B);
      });
      return `<div class="covfn"><span class="code" title="${esc(db.fnName(fn))}">${esc(fn)}</span><span class="chips">${ids.map(id => {
        const k = fn + '|' + id, n = db.pairCount(k);
        return `<span class="chip${n ? '' : ' new'}"><button type="button" class="pick" data-pick="${esc(k)}" title="${esc(t('выбрать ниже'))}">${esc(sName(surfById.get(id)))}</button><i>${n}</i><button type="button" data-k="${esc(k)}" title="${esc(t('убрать'))}">✕</button></span>`;
      }).join('')}</span></div>`;
    }).join('') : `<div class="muted">${t('Привязки нет — «Чем» в карточке не будет.')}</div>`;

    const fn = $('f-cf').value, z = $('f-cz').value;
    const ss = db.surfaces.filter(s => s.zone?.name === z && (!s.archived || f.cov.includes(fn + '|' + s.id))).sort(byMat);
    $('f-cm').innerHTML = ss.map(s => {
      const k = fn + '|' + s.id, n = db.pairCount(k);
      return `<label class="check"><input type="checkbox" data-k="${esc(k)}"${f.cov.includes(k) ? ' checked' : ''}> ${esc(rm(s.material?.name))} <span class="muted">· ${n}</span></label>`;
    }).join('') || `<span class="muted">${t('В этой зоне поверхностей нет.')}</span>`;
    covAuto();
  }
  $('f-cov').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.pick) pick(b.dataset.pick);
    else f.cov = f.cov.filter(k => k !== b.dataset.k);
    drawCov();
  };
  $('f-cm').onchange = e => {
    const k = e.target.dataset.k; if (!k) return;
    f.cov = e.target.checked ? [...f.cov.filter(x => x !== k), k] : f.cov.filter(x => x !== k);
    drawCov();
  };
  function covAuto() {
    const ls = coverLines(f.cov, db.surfaces, db.zoneOrder);
    $('f-covauto').innerHTML = ls.length ? ls.map(c => `<div><span class="code">${esc(c.fn)}</span> ${esc(c.text)}</div>`).join('')
      : `<span class="muted">${t('Привязки нет — внизу формы: функция → зона → материалы.')}</span>`;
    $('f-covdup').hidden = !(ls.length && f.covers.trim());
  }
  $('f-cf').onchange = drawCov;
  $('f-cz').onchange = drawCov;
  drawCov();

  // сохранить
  $('pf').onsubmit = async ev => {
    ev.preventDefault();
    const $err = $('f-err'), $b = $('f-save');
    if ($('f-eqin').value.trim()) addEq();                     // вписал, но не нажал «добавить»
    if (!f.name.trim()) { $err.textContent = t('Нет названия.'); return; }
    if (propose) return sendRequest($err, $b);
    const e2 = enErr(); if (e2) { $err.textContent = e2; return; }
    if (!isNew && !dirty()) { location.hash = back; return; }  // ничего не менялось
    const label0 = $b.textContent;
    $b.disabled = true; $b.textContent = t('Сохраняю…'); $err.textContent = '';
    if (!isNew && hasEn && snapMain() === startMain) {         // правка только английского — save_procedure не зовётся
      const r = await saveEn(p.code);
      if (!r.ok) { $b.disabled = false; $b.textContent = label0; $err.textContent = r.msg; return; }
      dirty = () => false;
      await ctx.reload();
      procFlash = t('Сохранено.') + enDone(r.n);
      ctx.go('#/proc/' + p.code); return;
    }
    const payload = { ...f, steps: f.steps.map(s => s.trim()).filter(Boolean),
      coverage: f.cov.map(k => { const [fn, s] = k.split('|'); return { f: fn, s: +s }; }) };
    delete payload.cov; delete payload.body; delete payload.stepsEn;
    for (const k of EN_KEYS) delete payload[k];
    if (!isNew) { payload.id = p.id; payload.updated_at = p.updated_at; }
    if (intake) payload.request_id = req.id;
    const { data, error } = await ctx.sb.rpc('save_procedure', { p: payload });
    if (error) {
      $b.disabled = false; $b.textContent = label0;
      $err.textContent = /save_procedure|function .* does not exist|schema cache/i.test(error.message)
        ? t('В базе нет функции сохранения — запустить 08_procedures_edit.sql.') : error.message;
      return;
    }
    const en = hasEn ? await saveEn(data) : { ok: true, n: 0 };   // сбой английского — основное уже легло: сказать
    dirty = () => false;
    if (intake) {
      const { data: rq } = await ctx.sb.from('requests').select('status').eq('id', req.id).maybeSingle();
      if (rq?.status === 'принято') {
        const n = await notify(ctx.sb, 'request_decided', { id: req.id });
        setReqFlash(t('{c} внесена — заявка «принято»', { c: data }) + (n.ok && n.sent ? t(', автору ушло письмо') : '') + '.' + (n.ok ? '' : ' ' + n.msg));
      } else alert(t('{c} внесена. В базе ещё нет 29_forms.sql — заявку № {n} закройте руками.', { c: data, n: req.id }));
    }
    const fresh = await ctx.reload();
    // старая функция (08) молча пропускает привязку — сверить, что легло
    const got = fresh?.byCode?.get(data)?.cov.map(c => c.function_code + '|' + c.surface_id).sort().join();
    if (got != null && got !== [...f.cov].sort().join())
      alert(t('Процедура сохранена, а привязка — нет: в базе ещё старая функция сохранения. Запустить 09_procedures_coverage_edit.sql и поправить привязку заново.'));
    if (!en.ok) alert(enFail(en.msg)); else if (!intake) procFlash = enDone(en.n).trim();
    ctx.go(intake ? '#/req/' + req.id : '#/proc/' + data);   // из заявки — к заявке: там «внесена» и ссылка на процедуру
  };

  // ---- 0.53: английское — проверка и запись после save_procedure (по коду: у новой id даёт база)
  function enErr() {
    if (!hasEn) return '';
    const lab = { name: 'Название', covers: 'Уточнение словами', needs: 'Нужно', duration: 'Время', attention: f.status === 'TBA' ? 'Что заполнить' : 'Внимание' };
    for (const k of Object.keys(lab)) if (enOrphan(f[k], f[k + '_en'])) return t('«{f}»: английский текст без русского — впишите русский или сотрите английский.', { f: t(lab[k]) });
    const i = f.steps.findIndex((s, j) => enOrphan(s, f.stepsEn[j]));
    return i >= 0 ? t('Шаг {n}: английский текст без русского — впишите русский или сотрите английский.', { n: i + 1 }) : '';
  }
  async function saveEn(code) {
    const { data: pr, error } = await ctx.sb.from('procedures').select('id, name_en, covers_en, needs_en, duration_en, attention_en').eq('code', code).maybeSingle();
    if (error || !pr) return { ok: false, msg: error?.message || t('процедуры нет') };
    const { data: ss, error: e2 } = await ctx.sb.from('procedure_steps').select('step_no, body_en').eq('procedure_id', pr.id);
    if (e2) return { ok: false, msg: e2.message };
    const list = [enItem({ table: 'procedures', id: pr.id }, pr, Object.fromEntries(EN_KEYS.map(k => [k, f[k]])))];
    stepPairs().forEach((x, i) => {
      const row = (ss || []).find(s => s.step_no === i + 1);
      if (row) list.push(enItem({ table: 'procedure_steps', procedure_id: pr.id, step_no: i + 1 }, row, { body_en: x.en }));
    });
    return saveTextsEn(ctx.sb, list);
  }

  // ---- заявка: та же форма целиком → requests.payload (v2); обязательны название и «словами»
  async function sendRequest($err, $b) {
    if (!f.body.trim()) { $err.textContent = t('Напишите словами, для чего процедура (внизу формы).'); return; }
    if (req && !dirty()) { ctx.go('#/req/' + req.id); return; }
    const pload = { v: 2, name: f.name.trim(), covers: f.covers.trim(), needs: f.needs.trim(), duration: f.duration.trim(),
      attention: f.attention.trim(), steps: f.steps.map(x => x.trim()).filter(Boolean), equipment: f.equipment, cov: f.cov,
      cover_lines: coverLines(f.cov, db.surfaces, db.zoneOrder).map(c => `${c.fn} — ${c.text}`) };
    const label0 = $b.textContent;
    $b.disabled = true; $b.textContent = t('Отправляю…'); $err.textContent = '';
    const row = { kind: 'новая процедура', target_table: null, target_code: null, payload: pload, body: f.body.trim() };
    const q = req ? ctx.sb.from('requests').update(row).eq('id', req.id) : ctx.sb.from('requests').insert(row);
    const { data: rq, error } = await q.select('id').maybeSingle();
    if (error || !rq) {
      $b.disabled = false; $b.textContent = label0;
      $err.textContent = /requests_kind_check/.test(error?.message || '') ? t('В базе ещё нет вида «новая процедура» — владельцу: запустить 29_forms.sql.')
        : t('Не отправилось: {e}', { e: error?.message || t('заявку уже разобрали — откройте заново') }); return;
    }
    dirty = () => false;
    let msg = req ? t('Заявка поправлена.') : t('Заявка отправлена.');
    if (!req) { const n = await notify(ctx.sb, 'request_new', { id: rq.id }); msg += ' ' + (n.ok ? (n.sent ? t('Редакторам ушло письмо.') : '') : n.msg); }
    setReqFlash(msg);
    ctx.go('#/req/' + rq.id);
  }

  const arch = $('f-arch');
  if (arch) arch.onclick = async () => {
    if (!confirm(t('{c} — в архив? Друзья перестанут её видеть; вернуть можно из списка «В архиве».', { c: p.code }))) return;
    arch.disabled = true;
    const { error } = await ctx.sb.from('procedures').update({ archived_at: new Date().toISOString() }).eq('id', p.id);
    if (error) { arch.disabled = false; $('f-err').textContent = t('Не вышло: {e}', { e: error.message }); return; }
    dirty = () => false;
    await ctx.reload(); ctx.go('#/proc');
  };
  window.scrollTo(0, 0);
}
