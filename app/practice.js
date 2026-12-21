// WWDC · «Практика» (practice.js, 0.44; 0.45 — письмо о новом дополнении автору записи и дополнившим): «Знания › Практика» (#/practice) — записями, «типа блог».
// Нужен 34_practice.sql (practice_posts, practice_links; функции save_practice, delete_practice).
// Решено с пользователем 20.12:
//   * пишут ВСЕ участники; запись — заголовок, текст, дата, автор;
//   * метки — свободные, подсказки из уже введённых (как группа у инструментов);
//   * новое к старой записи — ДОПОЛНЕНИЕМ (своя запись под исходной, дата, автор); исходник не переписывается;
//   * опечатки в своей записи / дополнении правит автор; убрать — автор или владелец / модераторы;
//     чужой текст не правит никто (и владелец тоже) — держит база;
//   * связь со средством / инструментом / процедурой — у записи; в их карточках — «Практика» (mountPracticeRefs);
//   * документ «Практика WWDC» перенесён по записи на раздел, как есть, с исходными датами (это делает 34).
// Решено Claude по умолчанию:
//   * список — по последнему событию (новое дополнение поднимает запись), поиск — по заголовку, тексту,
//     меткам, дополнениям и связям; метки сверху кнопками (выбранные — все сразу, как коды в «Средствах»);
//   * метки и связи правит автор записи (в форме записи), у дополнения их нет;
//   * автор убирает свою запись, только если под ней нет чужих дополнений (иначе — владелец или модератор);
//   * текст — как написан: абзацы и «- » сохраняются, ссылки https://… кликабельны; разметки нет;
//   * участника удалили — его записи остаются, подпись «участник удалён».

import { notify } from './notify.js';   // 0.45: письмо о дополнении
import { t, pl } from './i18n.js';        // 0.49: двуязычность, «Знания»

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const norm = s => String(s ?? '').toLowerCase().replace(/ё/g, 'е');
const lc = s => String(s ?? '').trim().toLowerCase();
const ruDate = d => { if (!d) return ''; const x = new Date(d); return isNaN(x) ? '' : x.toLocaleDateString('ru-RU', { timeZone: 'Europe/Riga' }); };
const shortDate = d => { if (!d) return ''; const x = new Date(d); return isNaN(x) ? '' : x.toLocaleDateString('ru-RU', { timeZone: 'Europe/Riga', day: '2-digit', month: '2-digit' }); };
const cleanTag = s => String(s ?? '').trim().replace(/\s+/g, ' ');
const plural = (n, ru, en) => n + ' ' + pl(n, ru, en);   // 0.49: через pl() из i18n.js
// текст: экранировать, ссылки — кликабельны (хвостовая точка / запятая / скобка — не часть ссылки)
const textHtml = s => esc(s).replace(/https?:\/\/[^\s<]+/g, u => {
  const m = u.match(/^(.*?)([.,;:!?)»]*)$/); const url = m[1], tail = m[2];
  return `<a href="${url}" target="_blank" rel="noopener">${url.replace(/^https?:\/\/(www\.)?/i, '')}</a>${tail}`;
});
const TAG_MAX = 12, TAG_LEN = 40;
const KIND = { p: ['product_id', 'средство'], e: ['equipment_id', 'инструмент'], r: ['procedure_id', 'процедура'] };

const ctx = { sb: null, all: null, role: '', uid: '', db: () => null, go: h => { location.hash = h; } };
export function setPracticeCtx(c) { Object.assign(ctx, c); }
const isEditor = () => ctx.role === 'владелец' || ctx.role === 'модератор';
const whoName = id => id ? (ctx.db()?.who?.get(id) || '—') : t('участник удалён');

// ---------------------------------------------------------------- несохранённое
let dirty = () => false;
export function practiceCanLeave() {
  if (!dirty()) return true;
  if (!confirm(t('Текст не сохранён. Уйти и потерять его?'))) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

let flash = '';
const need34 = () => `<div class="cwarn">${t('В базе ещё нет «Практики»: владельцу — запустить <b>34_practice.sql</b> (SQL Editor, роль postgres). Он же перенесёт шесть разделов документа «Практика WWDC».')}</div>`;
const autogrow = el => { if (!el) return; const f = () => { el.style.height = 'auto'; el.style.height = el.scrollHeight + 2 + 'px'; }; el.addEventListener('input', f); f(); };

// ---------------------------------------------------------------- данные
// Без 34: таблиц нет — null (экран говорит, что запустить).
async function load() {
  let posts, links;
  try { [posts, links] = await Promise.all([ctx.all('practice_posts'), ctx.all('practice_links')]); }
  catch (e) { if (/practice_|does not exist|schema cache|relation/i.test(e.message)) return null; throw e; }
  const eqs = await ctx.all('equipment', 'id, name, archived_at').catch(() => []);
  const db = ctx.db();
  const prodById = new Map((db?.list || []).map(p => [p.id, p]));
  const procById = new Map([...(db?.proc?.list || []), ...(db?.proc?.archived || [])].map(p => [p.id, p]));
  const eqById = new Map(eqs.map(e => [e.id, e]));
  const top = posts.filter(p => p.parent_id == null);
  const byId = new Map(top.map(p => [p.id, Object.assign(p, { adds: [], links: [], tags: p.tags || [] })]));
  const addParent = new Map();
  for (const a of posts) if (a.parent_id != null) { byId.get(a.parent_id)?.adds.push(a); addParent.set(a.id, a.parent_id); }
  for (const l of links) {
    const p = byId.get(l.post_id); if (!p) continue;
    if (l.product_id) { const x = prodById.get(l.product_id); p.links.push({ k: 'p', id: l.product_id, name: x?.name || t('средство №{n}', { n: l.product_id }), href: x ? '#/p/' + x.code : '' }); }
    else if (l.equipment_id) { const x = eqById.get(l.equipment_id); p.links.push({ k: 'e', id: l.equipment_id, name: x?.name || t('инструмент №{n}', { n: l.equipment_id }), href: '#/eq/' + l.equipment_id }); }
    else if (l.procedure_id) { const x = procById.get(l.procedure_id); p.links.push({ k: 'r', id: l.procedure_id, name: x ? `${x.code} ${x.name}` : t('процедура №{n}', { n: l.procedure_id }), href: x ? '#/proc/' + x.code : '' }); }
  }
  for (const p of byId.values()) {
    p.adds.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || a.id - b.id);
    p.links.sort((a, b) => 'per'.indexOf(a.k) - 'per'.indexOf(b.k) || a.name.localeCompare(b.name, 'ru'));
    p.last = [p.created_at, ...p.adds.map(a => a.created_at)].sort().at(-1);
    p.hay = norm([p.title, p.body, ...p.tags, ...p.adds.map(a => a.body), ...p.links.map(l => l.name), whoName(p.author_id)].join(' '));
  }
  const list = [...byId.values()].sort((a, b) => String(b.last).localeCompare(String(a.last)) || b.id - a.id);
  // метки: число записей; написание — самое частое (первое попавшееся при равенстве)
  const tagMap = new Map();
  for (const p of list) for (const t of p.tags) {
    const k = lc(t); if (!tagMap.has(k)) tagMap.set(k, { t, n: 0 }); tagMap.get(k).n++;
  }
  const tags = [...tagMap.values()].sort((a, b) => b.n - a.n || a.t.localeCompare(b.t, 'ru'));
  return { list, byId, addParent, tags, eqs: eqs.filter(e => !e.archived_at).sort((a, b) => a.name.localeCompare(b.name, 'ru')) };
}

// ---------------------------------------------------------------- список (#/practice)
let filt = { q: '', tags: [] };
try { const f = JSON.parse(sessionStorage.getItem('wwdc.prf')); if (f) filt = { ...filt, ...f }; } catch {}
const saveFilt = () => { try { sessionStorage.setItem('wwdc.prf', JSON.stringify(filt)); } catch {} };

export async function showPracticeList($v) {
  dirty = () => false;
  $v.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  let d;
  try { d = await load(); } catch (e) { $v.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
  if (!d) { $v.innerHTML = `<div class="prpage"><h1 class="ph">${t('Практика')}</h1>${need34()}</div>`; return; }
  filt.tags = filt.tags.filter(t => d.tags.some(x => lc(x.t) === lc(t)));
  $v.innerHTML = `<div class="prpage">
    <h1 class="ph">${t('Практика')} <span class="muted">· ${d.list.length}</span></h1>
    <p class="muted prlead">${t('Знания и советы для работы руками: чем отмерять, на чём печатать, как не ошибиться. Пишут все; новое к чужой записи — дополнением под ней.')}</p>
    ${flash ? `<div class="flash">${esc(flash)}</div>` : ''}
    <div class="tools">
      <input type="search" id="pr-q" placeholder="${t('Заголовок, текст, метка, средство')}" value="${esc(filt.q)}" autocomplete="off">
      ${d.tags.length ? `<div class="codes" id="pr-tags">${d.tags.map(x => `<button type="button" class="code${filt.tags.some(t => lc(t) === lc(x.t)) ? ' on' : ''}" data-t="${esc(x.t)}">${esc(x.t)} · ${x.n}</button>`).join('')}</div>` : ''}
      <div class="count"><span id="pr-n"></span><span class="links"><button type="button" class="link" id="pr-reset">${t('сбросить')}</button><a class="link" href="#/practice/new">${t('новая запись')}</a></span></div>
    </div>
    <ul class="list prlist" id="pr-list"></ul>
  </div>`;
  flash = '';
  const $q = $v.querySelector('#pr-q');
  $q.oninput = () => { filt.q = $q.value; saveFilt(); draw(); };
  const $tags = $v.querySelector('#pr-tags');
  if ($tags) $tags.onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    const t = b.dataset.t;
    filt.tags = filt.tags.some(x => lc(x) === lc(t)) ? filt.tags.filter(x => lc(x) !== lc(t)) : [...filt.tags, t];
    b.classList.toggle('on'); saveFilt(); draw();
  };
  $v.querySelector('#pr-reset').onclick = () => { filt = { q: '', tags: [] }; saveFilt(); showPracticeList($v); };
  draw();
  window.scrollTo(0, 0);

  function draw() {
    const words = norm(filt.q).split(/\s+/).filter(Boolean);
    const rows = d.list.filter(p => words.every(w => p.hay.includes(w)) && filt.tags.every(t => p.tags.some(x => lc(x) === lc(t))));
    $v.querySelector('#pr-n').textContent = t('{a} из {b}', { a: rows.length, b: d.list.length });
    $v.querySelector('#pr-list').innerHTML = rows.length ? rows.map(p => {
      const meta = [ruDate(p.created_at), whoName(p.author_id),
        p.adds.length ? plural(p.adds.length, ['дополнение', 'дополнения', 'дополнений'], ['addition', 'additions']) + (p.last !== p.created_at ? t(' · последнее {d}', { d: shortDate(p.last) }) : '') : '',
        p.links.length ? p.links.map(l => l.name).join(', ') : ''].filter(Boolean).join(' · ');
      const snip = p.body.replace(/\s+/g, ' ').slice(0, 160);
      return `<li><a href="#/practice/${p.id}">
        <div class="name">${esc(p.title)}${p.author_id === ctx.uid ? `<span class="tag mine">${t('моё')}</span>` : ''}</div>
        <div class="meta">${esc(meta)}</div>
        <div class="prsnip">${esc(snip)}${p.body.length > 160 ? '…' : ''}</div>
        ${p.tags.length ? `<div class="codes" style="margin:0">${p.tags.map(t => `<span class="code">${esc(t)}</span>`).join('')}</div>` : ''}
      </a></li>`;
    }).join('') : `<li class="empty">${d.list.length ? t('Ничего не нашлось.') : t('Записей пока нет — «новая запись».')}</li>`;
  }
}

// ---------------------------------------------------------------- карточка (#/practice/<id>)
export async function showPracticeCard($v, id) {
  dirty = () => false;
  $v.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  let d;
  try { d = await load(); } catch (e) { $v.innerHTML = `<a class="back" href="#/practice">← ${t('Практика')}</a><div class="err">${esc(e.message)}</div>`; return; }
  if (!d) { $v.innerHTML = `<a class="back" href="#/practice">← ${t('Практика')}</a>${need34()}`; return; }
  const p = d.byId.get(id);
  if (!p && d.addParent.has(id)) { ctx.go('#/practice/' + d.addParent.get(id)); return; }   // адрес дополнения — к его записи
  if (!p) {
    $v.innerHTML = `<a class="back" href="#/practice">← ${t('Практика')}</a><p>${t('Такой записи нет (убрана?).')}</p>`; return;
  }
  const mine = p.author_id === ctx.uid;
  const canDel = mine || isEditor();
  const stamp = x => [ruDate(x.created_at), whoName(x.author_id), x.edited_at ? t('поправлено {d}', { d: shortDate(x.edited_at) }) : ''].filter(Boolean).join(' · ');
  const addHtml = a => `<div class="pradd" data-a="${a.id}">
      <div class="muted prmeta">${esc(stamp(a))}</div>
      <div class="text prtext">${textHtml(a.body)}</div>
      ${a.author_id === ctx.uid || isEditor() ? `<div class="practs">${a.author_id === ctx.uid ? `<button type="button" class="link pr-aed">${t('править')}</button>` : ''}<button type="button" class="link pr-adel">${t('убрать')}</button></div>` : ''}
    </div>`;
  $v.innerHTML = `<a class="back" href="#/practice">← ${t('Практика')}</a>
    ${flash ? `<div class="flash">${esc(flash)}</div>` : ''}
    <article class="card prcard">
      <h1>${esc(p.title)}</h1>
      <div class="muted prmeta">${esc(stamp(p))}</div>
      ${p.tags.length ? `<div class="codes prtags">${p.tags.map(x => `<button type="button" class="code" data-t="${esc(x)}" title="${t('все записи с меткой')}">${esc(x)}</button>`).join('')}</div>` : ''}
      ${p.links.length ? `<div class="prlinks">${t('К чему:')} ${p.links.map(l => `${t(KIND[l.k][1])} ${l.href ? `<a href="${esc(l.href)}">${esc(l.name)}</a>` : esc(l.name)}`).join(' · ')}</div>` : ''}
      <div class="text prtext prbody">${textHtml(p.body)}</div>
      ${mine || canDel ? `<div class="actions no-print">${mine ? `<a class="btn ghost small" href="#/practice/${p.id}/edit">${t('Править')}</a>` : ''}${canDel ? `<button type="button" class="btn ghost small danger" id="pr-del">${t('Убрать')}</button>` : ''}</div>` : ''}
      <div class="err" id="pr-err"></div>
      <h2>${t('Дополнения')}${p.adds.length ? ` <span class="muted">· ${p.adds.length}</span>` : ''}</h2>
      <div id="pr-adds">${p.adds.length ? p.adds.map(addHtml).join('') : `<p class="muted">${t('Пока нет.')}</p>`}</div>
      <form class="pedit no-print" id="pr-addf" autocomplete="off">
        <label for="pr-add">${t('Дополнить')} <span class="muted">${t('— своё, под записью; исходный текст не меняется')}</span></label>
        <textarea id="pr-add" rows="3" placeholder="${t('Что узнали нового, где купили, что не сработало…')}"></textarea>
        <div class="actions"><button class="btn small" type="submit" id="pr-addb">${t('Добавить')}</button></div>
        <div class="err" id="pr-adderr"></div>
      </form>
    </article>`;
  flash = '';
  const $ = s => $v.querySelector(s);
  const $add = $('#pr-add');
  autogrow($add);
  let editing = null;                       // { id, el, start }
  dirty = () => !!$add.value.trim() || (editing && editing.el.value.trim() !== editing.start);

  $v.querySelectorAll('.prtags button').forEach(b => b.onclick = () => { filt = { q: '', tags: [b.dataset.t] }; saveFilt(); ctx.go('#/practice'); });

  $('#pr-addf').onsubmit = async ev => {
    ev.preventDefault();
    const body = $add.value.trim(), $err = $('#pr-adderr'), $b = $('#pr-addb');
    if (!body) { $err.textContent = t('Нечего добавлять.'); return; }
    $b.disabled = true; $b.textContent = t('Сохраняю…'); $err.textContent = '';
    const { data, error } = await ctx.sb.rpc('save_practice', { p: { parent_id: p.id, body } });
    if (error) { $b.disabled = false; $b.textContent = t('Добавить'); $err.textContent = errText(error); return; }
    dirty = () => false;
    // 0.45: письмо автору записи и прочим дополнившим (не ушло — дополнение всё равно сохранено)
    const n = data?.id ? await notify(ctx.sb, 'practice_reply', { id: data.id }) : null;
    flash = t('Дополнение добавлено.') + (n ? (n.ok ? (n.sent ? ' ' + n.msg : '') : ' ' + n.msg) : '');
    showPracticeCard($v, id);
  };

  const $del = $('#pr-del');
  if ($del) $del.onclick = async () => {
    const foreign = p.adds.filter(a => a.author_id !== ctx.uid).length;
    if (!isEditor() && foreign) { $('#pr-err').textContent = t('Под записью есть чужие дополнения ({n}) — убрать её может владелец или модератор. Исправить — «Править».', { n: foreign }); return; }
    const q = p.adds.length ? t('Убрать запись «{a}» вместе с {k}{f}?', { a: p.title, k: plural(p.adds.length, ['дополнением', 'дополнениями', 'дополнениями'], ['addition', 'additions']), f: foreign ? t(' (чужих: {n})', { n: foreign }) : '' })
      : t('Убрать запись «{a}»?', { a: p.title });
    if (!confirm(q + '\n' + t('Вернуть будет нельзя.') + (mine ? ' ' + t('Опечатку лучше исправить — «Править».') : ''))) return;
    $del.disabled = true;
    const { error } = await ctx.sb.rpc('delete_practice', { p_id: p.id });
    if (error) { $del.disabled = false; $('#pr-err').textContent = errText(error); return; }
    dirty = () => false;
    flash = t('Запись «{a}» убрана.', { a: p.title });
    ctx.go('#/practice');
  };

  $('#pr-adds').onclick = async ev => {
    const box = ev.target.closest('.pradd'); if (!box) return;
    const a = p.adds.find(x => x.id === +box.dataset.a); if (!a) return;
    if (ev.target.closest('.pr-adel')) {
      if (!confirm(t('Убрать дополнение ({d}, {w})?', { d: ruDate(a.created_at), w: whoName(a.author_id) }) + '\n' + t('Вернуть будет нельзя.'))) return;
      const { error } = await ctx.sb.rpc('delete_practice', { p_id: a.id });
      if (error) { box.insertAdjacentHTML('beforeend', `<div class="err">${esc(errText(error))}</div>`); return; }
      flash = t('Дополнение убрано.');
      showPracticeCard($v, id);
    } else if (ev.target.closest('.pr-aed')) {
      if (editing) return;
      box.innerHTML = `<div class="muted prmeta">${esc(stamp(a))}</div>
        <div class="pedit"><textarea class="pr-aedt" rows="3">${esc(a.body)}</textarea>
        <div class="hint">${t('Опечатки и формулировки. Новое по сути — новым дополнением: так видно, когда и кто.')}</div>
        <div class="actions"><button type="button" class="btn small pr-asave">${t('Сохранить')}</button><button type="button" class="btn ghost small pr-acancel">${t('Отмена')}</button></div>
        <div class="err pr-aerr"></div></div>`;
      const el = box.querySelector('.pr-aedt');
      autogrow(el); el.focus();
      editing = { id: a.id, el, start: a.body };
      box.querySelector('.pr-acancel').onclick = () => { editing = null; box.outerHTML = addHtml(a); };
      box.querySelector('.pr-asave').onclick = async ev2 => {
        const body = el.value.trim(), $b = ev2.target;
        if (!body) { box.querySelector('.pr-aerr').textContent = t('Пустым не сохранить — убрать можно кнопкой «убрать».'); return; }
        if (body === a.body) { editing = null; box.outerHTML = addHtml(a); return; }
        $b.disabled = true;
        const { error } = await ctx.sb.rpc('save_practice', { p: { id: a.id, body, updated_at: a.updated_at } });
        if (error) { $b.disabled = false; box.querySelector('.pr-aerr').textContent = errText(error); return; }
        editing = null; dirty = () => false;
        flash = t('Дополнение поправлено.');
        showPracticeCard($v, id);
      };
    }
  };
  window.scrollTo(0, 0);
}

function errText(error) {
  const m = error?.message || String(error);
  return /save_practice|delete_practice|schema cache|does not exist/i.test(m) && !/Записи нет/.test(m)
    ? t('В базе нет «Практики» — владельцу: запустить 34_practice.sql.') : m;
}

// ---------------------------------------------------------------- форма записи (#/practice/new, #/practice/<id>/edit)
// pre — привязка из карточки: { k: 'p'|'e'|'r', id }
export async function showPracticeEdit($v, id, pre = null) {
  dirty = () => false;
  $v.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  let d;
  try { d = await load(); } catch (e) { $v.innerHTML = `<a class="back" href="#/practice">← ${t('Практика')}</a><div class="err">${esc(e.message)}</div>`; return; }
  if (!d) { $v.innerHTML = `<a class="back" href="#/practice">← ${t('Практика')}</a>${need34()}`; return; }
  const p = id ? d.byId.get(id) : null;
  if (id && !p) { $v.innerHTML = `<a class="back" href="#/practice">← ${t('Практика')}</a><p>${t('Такой записи нет (убрана?).')}</p>`; return; }
  if (p && p.author_id !== ctx.uid) {
    $v.innerHTML = `<a class="back" href="#/practice/${p.id}">← ${esc(p.title)}</a><p>${t('Править можно только своё: чужой текст не правит никто. Добавить к записи — «Дополнить» в её карточке.')}</p>`; return;
  }
  const db = ctx.db();
  const prods = (db?.list || []).filter(x => !x.archived_at);
  const procs = db?.proc?.list || [];
  const nameOf = (k, i) => k === 'p' ? db?.list?.find(x => x.id === i)?.name : k === 'e' ? d.eqs.find(x => x.id === i)?.name
    : (x => x ? `${x.code} ${x.name}` : '')(procs.find(x => x.id === i));
  const f = {
    title: p?.title || '', body: p?.body || '', tags: [...(p?.tags || [])],
    links: p ? p.links.map(l => ({ k: l.k, id: l.id, name: l.name })) : [],
  };
  if (pre && !f.links.some(l => l.k === pre.k && l.id === pre.id)) {
    const n = nameOf(pre.k, pre.id); if (n) f.links.push({ k: pre.k, id: pre.id, name: n });
  }
  const snap = () => JSON.stringify([f.title, f.body, f.tags, f.links.map(l => l.k + l.id)]);
  const start = snap();                     // новая из карточки — с подставленной связью, это ещё не правка
  dirty = () => snap() !== start || !!$('pr-tin')?.value.trim();
  const back = p ? '#/practice/' + p.id : pre ? { p: () => '#/p/' + (db?.list?.find(x => x.id === pre.id)?.code || ''), e: () => '#/eq/' + pre.id,
    r: () => '#/proc/' + (procs.find(x => x.id === pre.id)?.code || '') }[pre.k]() : '#/practice';

  $v.innerHTML = `<a class="back" href="${esc(back)}">← ${p ? esc(p.title) : pre ? t('Назад') : t('Практика')}</a>
    <form class="pedit prform" id="pf" autocomplete="off">
      <h1>${t(p ? 'Правка записи' : 'Новая запись')}</h1>
      ${p ? `<div class="hint pintro">${t('Опечатки и формулировки. Новое по сути — лучше дополнением в карточке записи: так видно, когда и кто. Прежний текст останется в журнале правок.')}</div>`
        : `<div class="hint pintro">${t('Одна запись — одна тема: «Шприцы», «Печать этикеток на HP». Видят все участники; к вашей записи другие смогут дописывать дополнения.')}</div>`}
      <label for="pr-title">${t('Заголовок')}</label>
      <input type="text" id="pr-title" maxlength="200" value="${esc(f.title)}" placeholder="${t('напр. Губки для колёсных арок')}">
      <label for="pr-body">${t('Текст')}</label>
      <textarea id="pr-body" rows="10" placeholder="${t('Как есть, своими словами.')}">${esc(f.body)}</textarea>
      <div class="hint">${t('Абзацы — пустой строкой, пункты — с «- » в начале строки; ссылки https://… станут кликабельными.')}</div>
      <label for="pr-tin">${t('Метки')} <span class="muted">${t('— выберите из уже введённых или впишите свою; Enter — добавить')}</span></label>
      <div class="chips" id="pr-tchips"></div>
      <input type="text" id="pr-tin" list="pr-tlist" maxlength="${TAG_LEN}" placeholder="${t('отмеривание, этикетки, колёса…')}">
      <datalist id="pr-tlist">${d.tags.map(x => `<option value="${esc(x.t)}">`).join('')}</datalist>
      <label>${t('К чему относится')} <span class="muted">${t('— необязательно; запись появится в карточке средства, инструмента, процедуры')}</span></label>
      <div class="chips" id="pr-lchips"></div>
      <div class="prlsel">
        <select id="pr-lp"><option value="">${t('+ средство…')}</option>${prods.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select>
        <select id="pr-le"><option value="">${t('+ инструмент…')}</option>${d.eqs.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select>
        <select id="pr-lr"><option value="">${t('+ процедура…')}</option>${procs.map(x => `<option value="${x.id}">${esc(x.code + ' ' + x.name)}</option>`).join('')}</select>
      </div>
      <div class="actions">
        <button class="btn small" type="submit" id="pr-save">${t(p ? 'Сохранить' : 'Опубликовать')}</button>
        <a class="btn ghost small" href="${esc(back)}">${t('Отмена')}</a>
      </div>
      <div class="err" id="pr-ferr"></div>
    </form>`;
  const $ = i => document.getElementById(i);
  autogrow($('pr-body'));
  const drawTags = () => {
    $('pr-tchips').innerHTML = f.tags.map((x, i) => `<span class="chip">${esc(x)}<button type="button" data-i="${i}" title="${t('убрать')}">✕</button></span>`).join('');
  };
  const drawLinks = () => {
    $('pr-lchips').innerHTML = f.links.map((l, i) => `<span class="chip"><i>${t(KIND[l.k][1])}</i> ${esc(l.name)}<button type="button" data-i="${i}" title="${t('убрать')}">✕</button></span>`).join('');
  };
  // метка: написание — как у уже введённой (без учёта регистра), иначе как вписано
  const addTag = raw => {
    const err = $('pr-ferr');
    for (const part of String(raw).split(',')) {
      let tg = cleanTag(part); if (!tg) continue;
      if (tg.length > TAG_LEN) { err.textContent = t('Метка длиннее {n} знаков.', { n: TAG_LEN }); return false; }
      tg = d.tags.find(x => lc(x.t) === lc(tg))?.t || tg;
      if (f.tags.some(x => lc(x) === lc(tg))) continue;
      if (f.tags.length >= TAG_MAX) { err.textContent = t('Меток больше {n} — оставьте главные.', { n: TAG_MAX }); return false; }
      f.tags.push(tg);
    }
    err.textContent = '';
    drawTags();
    return true;
  };
  drawTags(); drawLinks();
  $('pr-title').oninput = () => { f.title = $('pr-title').value; };
  $('pr-body').oninput = () => { f.body = $('pr-body').value; };
  $('pr-tin').onkeydown = ev => {
    if (ev.key === 'Enter' || ev.key === ',') { ev.preventDefault(); if (addTag($('pr-tin').value)) $('pr-tin').value = ''; }
  };
  // выбор из подсказок (datalist) — сразу меткой
  $('pr-tin').oninput = ev => {
    const v = $('pr-tin').value;
    if (ev.inputType === 'insertReplacementText' || (!ev.inputType && d.tags.some(x => x.t === v))) { if (addTag(v)) $('pr-tin').value = ''; }
  };
  $('pr-tchips').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; f.tags.splice(+b.dataset.i, 1); drawTags(); };
  $('pr-lchips').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; f.links.splice(+b.dataset.i, 1); drawLinks(); };
  for (const [sel, k] of [['pr-lp', 'p'], ['pr-le', 'e'], ['pr-lr', 'r']]) {
    $(sel).onchange = () => {
      const i = +$(sel).value; $(sel).value = '';
      if (!i || f.links.some(l => l.k === k && l.id === i)) return;
      f.links.push({ k, id: i, name: nameOf(k, i) || '?' }); drawLinks();
    };
  }

  $('pf').onsubmit = async ev => {
    ev.preventDefault();
    const $err = $('pr-ferr'), $b = $('pr-save');
    if ($('pr-tin').value.trim()) { if (!addTag($('pr-tin').value)) return; $('pr-tin').value = ''; }
    if (!f.title.trim()) { $err.textContent = t('Нужен заголовок.'); $('pr-title').focus(); return; }
    if (!f.body.trim()) { $err.textContent = t('Нужен текст.'); $('pr-body').focus(); return; }
    const twin = d.list.find(x => x.id !== p?.id && lc(x.title) === lc(f.title));
    if (twin && !confirm(t('Запись «{a}» уже есть. Может, лучше дополнить её?', { a: twin.title }) + '\n' + t('«ОК» — всё равно сохранить отдельной записью.'))) return;
    if (p && !dirty()) { ctx.go('#/practice/' + p.id); return; }
    const body = { title: f.title.trim(), body: f.body, tags: f.tags, links: f.links.map(l => ({ [KIND[l.k][0]]: l.id })) };
    if (p) { body.id = p.id; body.updated_at = p.updated_at; }
    const label0 = $b.textContent;
    $b.disabled = true; $b.textContent = t('Сохраняю…'); $err.textContent = '';
    const { data, error } = await ctx.sb.rpc('save_practice', { p: body });
    if (error) { $b.disabled = false; $b.textContent = label0; $err.textContent = errText(error); return; }
    dirty = () => false;
    flash = t(p ? 'Сохранено.' : 'Запись опубликована.');
    ctx.go('#/practice/' + data.id);
  };
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- «Практика» в карточке средства / инструмента / процедуры
// key — 'product_id' | 'equipment_id' | 'procedure_id'. Записей нет или нет 34 — ничего не показывает.
export async function mountPracticeRefs($box, key, id) {
  if (!$box || !ctx.sb || !id) return;
  const k = { product_id: 'p', equipment_id: 'e', procedure_id: 'r' }[key];
  try {
    const { data: ls, error } = await ctx.sb.from('practice_links').select('post_id').eq(key, id);
    if (error || !ls?.length) return;
    const { data: ps, error: e2 } = await ctx.sb.from('practice_posts').select('id, title, created_at').in('id', [...new Set(ls.map(l => l.post_id))]);
    if (e2 || !ps?.length || !$box.isConnected) return;
    ps.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    $box.innerHTML = `<h2>${t('Практика')} <a class="h2link" href="#/practice/new/${k}${id}">${t('написать')}</a></h2>
      <ul class="eq">${ps.map(x => `<li><a href="#/practice/${x.id}">${esc(x.title)}</a> <span class="muted">· ${esc(ruDate(x.created_at))}</span></li>`).join('')}</ul>`;
  } catch {}
}
