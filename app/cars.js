// WWDC · машины (cars.js, 0.7): мои машины — список, карточка, правка, новая, удалить.
// Своё: каждый видит и правит только свои машины (RLS «только сам» в базе), роль не важна.
// Таблицы: cars, car_interior_materials, counters. Как было в AppSheet — «Справочник», «учёт машин».
// 0.10: отсчёты графика правятся в карточке машины — новый (весна / осень / вручную), правка, удаление.
// Цикл регламента идёт от последнего отсчёта (по дате, при равной — позже внесённый).
// Отсчёт — факт: дата не позже сегодня (планирование — в нарядах, решено 18.12). Неделя цикла — по выходным
// (пт–вс; неделя вт–пн, sched.js): отсчёт с пятницы по понедельник относится к одним выходным.
// Правила: «старт» — один, самый ранний (ставится у машины без отсчётов;
// удалить — только последним); остальные не раньше старта. Сезонный наряд сам ставить «весну» / «осень»
// будет с нарядами (в AppSheet — бот «Обнуление цикла»); пока — руками.
// 0.13: внизу карточки — «Новый наряд» (#/jobs/new/<id машины>).
import { cycleNow, LEVEL_NAME, wkend } from './sched.js';
import { t, rm } from './i18n.js';   // 0.47; 0.51 — материалы по-английски

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const ruDate = d => d ? new Date(d + (String(d).length === 10 ? 'T00:00:00' : '')).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

export const LEVELS = { 1: 'Еженедельно', 2: 'Раз в 2 недели', 3: 'Раз в месяц' };
// схемы листа осмотра — как в AppSheet (Тип кузова → wwdc_vif_<схема>)
export const BODY_TYPES = [
  ['легковой', 'седан, хэтчбек, лифтбек'],
  ['компакт', 'маленький хэтчбек'],
  ['купе', 'одна дверь на борт; кабриолеты, родстеры'],
  ['SUV', 'кроссоверы, внедорожники, универсалы'],
  ['минивэн', 'минивэн, фургон'],
  ['пикап', ''],
  ['мотоцикл', 'только лист «кузов», салона нет'],
];
const isMoto = c => c.body_type === 'мотоцикл';
const FIRST_MATS = ['кожа', 'ткань', 'алькантара'];   // в AppSheet «Материалы салона» были только эти
const CODE_RE = /^[\p{L}\p{N}][\p{L}\p{N}-]{0,11}$/u;   // идёт в имя PDF наряда: WWDC_2026-12-20_508.pdf

const ctx = { sb: null, db: null, userId: null, go: h => { location.hash = h; } };
export function setCarsCtx(c) { Object.assign(ctx, c); }

let cache = null;                                     // { list, byId }
export function carsReset() { cache = null; }

async function load() {
  const [cars, mats, counters, settings] = await Promise.all([
    ctx.sb.from('cars').select('*').order('code'),
    ctx.sb.from('car_interior_materials').select('car_id, material_id'),
    ctx.sb.from('counters').select('id, car_id, date, reason, note, job_id').order('date', { ascending: false }).order('id', { ascending: false }),
    ctx.sb.from('member_settings').select('cycle_weeks').maybeSingle(),
  ]);
  for (const r of [cars, mats, counters, settings]) if (r.error) throw new Error(r.error.message);
  const matName = new Map((ctx.db?.surfaces || []).map(s => [s.material?.id, s.material?.name]));
  const list = cars.data.map(c => Object.assign(c, { mats: [], counters: [] }));
  const byId = new Map(list.map(c => [c.id, c]));
  for (const m of mats.data) byId.get(m.car_id)?.mats.push({ id: m.material_id, name: matName.get(m.material_id) || '#' + m.material_id });
  for (const n of counters.data) byId.get(n.car_id)?.counters.push(n);
  for (const c of list) c.mats.sort((a, b) => matOrder(a.name) - matOrder(b.name) || a.name.localeCompare(b.name, 'ru'));
  list.sort((a, b) => a.code.localeCompare(b.code, 'ru', { numeric: true }));
  cache = { list, byId, cycle: settings.data?.cycle_weeks || 4 };
  return cache;
}
const matOrder = n => { const i = FIRST_MATS.indexOf(n); return i < 0 ? 99 : i; };

// материалы салона на выбор: материалы поверхностей зоны «Салон» (не в архиве)
function interiorMaterials() {
  const m = new Map();
  for (const s of ctx.db?.surfaces || []) {
    if (s.archived || s.zone?.name !== 'Салон' || !s.material) continue;
    m.set(s.material.id, s.material);
  }
  return [...m.values()].sort((a, b) => matOrder(a.name) - matOrder(b.name) || a.name.localeCompare(b.name, 'ru'));
}

async function withCars($view, fn) {
  if (!cache) {
    $view.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
    try { await load(); } catch (e) {
      $view.innerHTML = `<div class="notice"><h2>${t('Машины не загрузились')}</h2><p class="muted">${esc(e.message)}</p></div>`;
      return;
    }
  }
  fn(cache);
}

const startText = c => {
  const n = latest(c.counters);
  return n ? `${ruDate(n.date)} · ${t(n.reason)}` : t('не начат');
};

// ---------------------------------------------------------------- список
export function showCarList($view) {
  withCars($view, ({ list }) => {
    $view.innerHTML = `
      <div class="tools">
        <div class="count"><span>${list.length ? t('Мои машины: {n}', { n: list.length }) : t('Машин пока нет.')}</span>
          <span class="links"><a class="link" href="#/cars/new">${t('новая машина')}</a></span></div>
      </div>
      <ul class="list">${list.map(c => `
        <li><a href="#/cars/${c.id}">
          <div class="name"><span class="pcode">${esc(c.code)}</span>${esc(c.name)}</div>
          <div class="meta">${esc([t(c.body_type), t(LEVELS[c.min_level]), c.mats.map(m => rm(m.name)).join(', '), t('график: {s}', { s: startText(c) })].filter(Boolean).join(' · '))}</div>
        </a></li>`).join('')}</ul>
      ${list.length ? '' : `<p class="muted">${t('Машина нужна для регламента и нарядов: у каждой свой тип кузова (лист осмотра), материалы салона (подбор средств) и начало графика.')}</p>
        <a class="btn" href="#/cars/new">${t('Добавить машину')}</a>`}
      <p class="muted" style="font-size:13px;margin-top:24px">${t('Машины видите только вы.')}</p>`;
  });
}

// ---------------------------------------------------------------- карточка
export function showCarCard($view, id, keepScroll) {
  withCars($view, ({ byId, cycle }) => {
    const c = byId.get(+id);
    if (!c) { $view.innerHTML = `<a class="back" href="#/cars">← ${t('Машины')}</a><p>${t('Такой машины нет (удалена?).')}</p>`; return; }
    const bt = BODY_TYPES.find(b => b[0] === c.body_type);
    const facts = [
      [t('Код'), c.code],
      [t('Тип кузова'), t(c.body_type) + (bt?.[1] ? ` · ${t(bt[1])}` : '')],
      [t('Мин. уровень'), t(LEVELS[c.min_level])],
      [t(isMoto(c) ? 'Материал сиденья' : 'Материалы салона'), c.mats.length ? c.mats.map(m => rm(m.name)).join(', ') : '—'],
      [t('В гараже с'), c.in_garage_since ? ruDate(c.in_garage_since) : '—'],
    ].filter(Boolean);
    $view.innerHTML = `
      <a class="back" href="#/cars">← ${t('Машины')}</a>
      <article class="card">
        <div class="pcodebig">${esc(c.code)}</div>
        <h1>${esc(c.name)}</h1>
        <dl class="facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
        ${c.note ? `<h2>${t('Заметка')}</h2><div class="text">${esc(c.note)}</div>` : ''}
        <h2>${t('Отсчёты графика')}</h2>
        <div id="cnt"></div>
        <div class="actions"><a class="btn ghost" href="#/cars/${c.id}/edit">${t('Править машину')}</a>
          <a class="btn ghost" href="#/sched/${c.id}">${t('Регламент')}</a>
          <a class="btn ghost" href="#/jobs/new/${c.id}">${t('Новый наряд')}</a></div>
      </article>`;
    counters($view, c, cycle);
    if (!keepScroll) window.scrollTo(0, 0);
  });
}

// ---------------------------------------------------------------- отсчёты (0.10)
const REASONS = ['весна', 'осень', 'вручную'];
const newer = (a, b) => a.date > b.date || (a.date === b.date && a.id > b.id);   // a позже b?
const latest = rows => rows.reduce((m, n) => !m || newer(n, m) ? n : m, null);
const cycleText = (rows, c, cycle) => {
  const n = latest(rows);
  if (!n) return t('график станет «не начат» — без отсчёта регламент не знает, какая неделя.');
  const cyc = cycleNow(n, cycle, c.min_level);
  return t('цикл от <b>{d}</b> ({r}), неделя {w} (выходные {we}): наряд «{lv}».', { d: ruDate(n.date), r: esc(t(n.reason)), w: cyc.week, we: wkend(cyc.now), lv: t(LEVEL_NAME[cyc.now.level]) });
};

function counters($view, c, cycle) {
  const $box = document.getElementById('cnt');
  let ed = null;                                            // null · 'new' · id отсчёта
  const start = () => c.counters.find(n => n.reason === 'старт');
  const draw = () => {
    dirty = () => false;
    const last = latest(c.counters);
    const rows = c.counters.map(n => ed === n.id ? `<li class="on">${formHtml(n)}</li>` : `
      <li${n === last ? ' class="last"' : ''}>
        <span class="cd">${ruDate(n.date)}</span>
        <span class="cr">${esc(t(n.reason))}${n === last ? ` <span class="tag">${t('цикл отсюда')}</span>` : ''}${n.job_id ? ` <span class="muted">· ${t('из наряда')}</span>` : ''}</span>
        ${n.note ? `<span class="cn">${esc(n.note)}</span>` : ''}
        ${ed ? '' : `<span class="cb"><button type="button" class="link" data-ed="${n.id}">${t('править')}</button>
          <button type="button" class="link" data-del="${n.id}">${t('удалить')}</button></span>`}
      </li>`).join('');
    $box.innerHTML = `
      ${c.counters.length ? `<ul class="cnt">${rows}</ul>` : `<div class="muted">${t('Отсчёта нет — график не начат.')}</div>`}
      ${ed === 'new' ? formHtml(null) : ed ? '' : `<div class="cntadd"><button type="button" class="btn ghost small" id="n-add">${c.counters.length ? t('Новый отсчёт') : t('Поставить «старт»')}</button></div>`}
      <div class="hint muted cnthint">${c.counters.length ? t('Сейчас') + ' ' + cycleText(c.counters, c, cycle)
        + ' ' + t('Новый отсчёт ставится по факту и начинает цикл заново с этих выходных (пт–вс; сделано в понедельник — тоже к ним): «весна» и «осень» — после сезонного наряда, «вручную» — когда график сбился (отпуск, ремонт).') : ''}</div>`;
    if (ed) bindForm(); else {
      $box.querySelector('#n-add').onclick = () => { ed = 'new'; draw(); $box.querySelector('#n-date')?.focus(); };
      $box.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => { ed = +b.dataset.ed; draw(); });
      $box.querySelectorAll('[data-del]').forEach(b => b.onclick = () => del(+b.dataset.del));
    }
  };

  const formHtml = n => {
    const isStart = n ? n.reason === 'старт' : !c.counters.length;
    const reasons = isStart ? ['старт'] : REASONS;
    return `<form class="pedit cform" id="n-form" autocomplete="off">
      <div class="three">
        <div><label for="n-date">${t('Дата')}</label><input type="date" id="n-date" value="${esc(n?.date || today())}" max="${today()}" required></div>
        <div><label for="n-reason">${t('Отсчёт')}</label><select id="n-reason"${isStart ? ' disabled' : ''}>${reasons.map(r =>
          `<option value="${r}"${r === (n?.reason || reasons[reasons.length - 1]) ? ' selected' : ''}>${t(r)}</option>`).join('')}</select></div>
      </div>
      <label for="n-note">${t('Заметка')} <span class="muted">${t('— необязательно')}</span></label>
      <input type="text" id="n-note" value="${esc(n?.note || '')}" placeholder="${isStart ? t('начало графика') : t('напр. после весеннего наряда; вернулся из отпуска')}">
      <div class="hint" id="n-prev"></div>
      <div class="actions">
        <button class="btn small" type="submit" id="n-save">${t('Сохранить')}</button>
        <button class="btn ghost small" type="button" id="n-cancel">${t('Отмена')}</button>
      </div>
      <div class="err" id="n-err"></div>
    </form>`;
  };

  const bindForm = () => {
    const $ = i => document.getElementById(i);
    const cur = ed === 'new' ? null : c.counters.find(n => n.id === ed);
    const val = () => ({ date: $('n-date').value, reason: $('n-reason').value, note: $('n-note').value.trim() });
    const first = JSON.stringify(val());
    dirty = () => !!$('n-date') && JSON.stringify(val()) !== first;   // 0.47: форма ушла со страницы — не мешает уходу
    const check = v => {
      if (!v.date) return t('Нет даты.');
      if (v.date > today()) return t('Дата позже сегодняшней: отсчёт ставится по факту. Запланировать — будет в нарядах.');
      const st = start();
      if (v.reason === 'старт') {
        const early = c.counters.filter(n => n !== cur && n.date < v.date);
        if (early.length) return t('«Старт» — самый ранний отсчёт, а есть {d} ({r}).', { d: ruDate(early[early.length - 1].date), r: t(early[early.length - 1].reason) });
      } else if (st && st !== cur && v.date < st.date) return t('Раньше старта графика ({d}).', { d: ruDate(st.date) });
      return '';
    };
    const prev = () => {
      const v = val(), e = check(v);
      $('n-err').textContent = '';
      if (e) { $('n-prev').innerHTML = `<span class="cwarn">${esc(e)}</span>`; return; }
      const after = c.counters.filter(n => n !== cur).concat({ id: cur?.id ?? Infinity, ...v });
      $('n-prev').innerHTML = t('После сохранения — {x}', { x: cycleText(after, c, cycle) });
    };
    ['n-date', 'n-reason', 'n-note'].forEach(i => { $(i).oninput = prev; $(i).onchange = prev; });
    prev();
    $('n-cancel').onclick = () => { ed = null; draw(); };
    $('n-form').onsubmit = async ev => {
      ev.preventDefault();
      const v = val(), e = check(v);
      if (e) { $('n-err').textContent = e; return; }
      if (cur && !dirty()) { ed = null; draw(); return; }
      const $b = $('n-save'); $b.disabled = true; $b.textContent = t('Сохраняю…');
      const row = { date: v.date, reason: v.reason, note: v.note || null };
      const { error } = cur
        ? await ctx.sb.from('counters').update(row).eq('id', cur.id)
        : await ctx.sb.from('counters').insert({ car_id: c.id, ...row });
      if (error) { $b.disabled = false; $b.textContent = t('Сохранить'); $('n-err').textContent = t('Не сохранилось: {e}', { e: error.message }); return; }
      dirty = () => false;
      cache = null;
      showCarCard($view, c.id, true);
    };
  };

  const del = async id => {
    const n = c.counters.find(x => x.id === id);
    if (n.reason === 'старт' && c.counters.length > 1) {
      alert(t('«Старт» удаляется последним: сначала остальные отсчёты. Если дата старта неверная — «править».'));
      return;
    }
    const rest = c.counters.filter(x => x !== n);
    const matters = n === latest(c.counters);
    if (!confirm(t('Удалить отсчёт {d} · {r}?', { d: ruDate(n.date), r: t(n.reason) }) + '\n' + (matters
      ? t('После удаления — {x}', { x: cycleText(rest, c, cycle).replace(/<[^>]+>/g, '') })
      : t('Цикл не изменится.')))) return;
    const { error } = await ctx.sb.from('counters').delete().eq('id', id);
    if (error) { $box.querySelector('.cnthint').innerHTML = `<span class="cwarn">${esc(t('Не удалилось: {e}', { e: error.message }))}</span>`; return; }
    cache = null;
    showCarCard($view, c.id, true);
  };

  draw();
}

// ---------------------------------------------------------------- правка / новая
let dirty = () => false;
export function carsCanLeave() {
  if (!dirty()) return true;
  if (!confirm(t('Правка не сохранена. Уйти и потерять её?'))) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

export function showCarEdit($view, id) {
  withCars($view, ({ byId, list }) => {
    const isNew = id == null;
    const c = isNew ? null : byId.get(+id);
    if (!isNew && !c) { $view.innerHTML = `<a class="back" href="#/cars">← ${t('Машины')}</a><p>${t('Такой машины нет (удалена?).')}</p>`; return; }
    const noStart = isNew || !c.counters.length;
    const f = {
      code: c?.code || '', name: c?.name || '', body_type: c?.body_type || 'легковой',
      min_level: c?.min_level || 1, in_garage_since: c?.in_garage_since || '', note: c?.note || '',
      mats: c ? c.mats.map(m => m.id).sort((a, b) => a - b) : [],
      start: isNew ? today() : '',
    };
    const snap = () => JSON.stringify({ ...f, mats: [...f.mats].sort((a, b) => a - b) });
    const start = snap();
    dirty = () => snap() !== start;
    const back = isNew ? '#/cars' : '#/cars/' + c.id;
    const allMats = interiorMaterials();
    const known = new Set(allMats.map(m => m.id));
    const first = allMats.filter(m => FIRST_MATS.includes(m.name));
    const more = allMats.filter(m => !FIRST_MATS.includes(m.name));
    const strayMats = (c?.mats || []).filter(m => !known.has(m.id));   // материал уже не в «Салоне» — оставить видимым
    const box = m => `<label class="check"><input type="checkbox" data-m="${m.id}"${f.mats.includes(m.id) ? ' checked' : ''}> ${esc(rm(m.name))}</label>`;

    $view.innerHTML = `
      <a class="back" href="${back}">← ${isNew ? t('Машины') : esc(c.code) + ' ' + esc(c.name)}</a>
      <form class="pedit" id="cf" autocomplete="off">
        <div class="pcodebig">${isNew ? t('Новая машина') : esc(c.code)}</div>
        <div class="two">
          <div><label for="c-name">${t('Название')}</label><input type="text" id="c-name" value="${esc(f.name)}" placeholder="${t('Peugeot 508 II, серый')}" required></div>
          <div><label for="c-code">${t('Код')} <span class="muted">${t('— коротко')}</span></label><input type="text" id="c-code" value="${esc(f.code)}" placeholder="508" maxlength="12" required></div>
        </div>
        <div class="hint">${t('Код — в списках, в шапке наряда и в имени PDF ({f}): буквы, цифры, дефис, до 12 знаков.', { f: `WWDC_2026-12-20_${esc(f.code || '508')}.pdf` })}</div>

        <label for="c-body">${t('Тип кузова')} <span class="muted">${t('— какой лист осмотра печатать')}</span></label>
        <select id="c-body" class="full">${BODY_TYPES.map(([v, h]) => `<option value="${esc(v)}"${v === f.body_type ? ' selected' : ''}>${esc(t(v))}${h ? ' — ' + esc(t(h)) : ''}</option>`).join('')}</select>

        <label for="c-level">${t('Минимальный уровень наряда')}</label>
        <select id="c-level" class="full">${[1, 2, 3].map(l => `<option value="${l}"${l === f.min_level ? ' selected' : ''}>${t(LEVELS[l])}</option>`).join('')}</select>
        <div class="hint">${t('Наряд не ниже этого уровня, даже если по циклу неделя. «Раз в месяц» — каждый наряд полный.')}</div>

        <div id="c-matbox">
          <h2 id="c-math"></h2>
          <div class="covmats" id="c-mats">${first.map(box).join('')}${strayMats.length ? `<span class="covmats" data-car>${strayMats.map(box).join('')}</span>` : ''}${first.length + strayMats.length ? '' : `<span class="muted">${t('В базе нет поверхностей зоны «Салон».')}</span>`}</div>
          ${more.length ? `<details class="more" data-car${more.some(m => f.mats.includes(m.id)) ? ' open' : ''}><summary>${t('ещё материалы')}</summary>
            <div class="covmats">${more.map(box).join('')}</div></details>` : ''}
          <div class="hint">${t('По ним подбираются средства и правила: алькантара — без APC и MZR, кожа — сначала Pol Star или средства для кожи. Пластик есть почти у всех — отмечать необязательно.')}</div>
        </div>

        <div class="two">
          <div><label for="c-since">${t('В гараже с')} <span class="muted">${t('— необязательно')}</span></label><input type="date" id="c-since" value="${esc(f.in_garage_since)}"></div>
          ${noStart ? `<div><label for="c-start">${t('Старт графика')}</label><input type="date" id="c-start" value="${esc(f.start)}"></div>` : '<div></div>'}
        </div>
        ${noStart ? `<div class="hint">${isNew ? t('С этой даты пойдёт цикл (4 недели). Пусто — график начнёте позже.') : t('Отсчёта ещё нет. Дата — поставить «старт»; пусто — не ставить.')}</div>` : ''}

        <label for="c-note">${t('Заметка')}</label>
        <textarea id="c-note" rows="2">${esc(f.note)}</textarea>

        <div class="actions">
          <button class="btn" type="submit" id="c-save">${t('Сохранить')}</button>
          <a class="btn ghost" href="${back}">${t('Отмена')}</a>
          ${isNew ? '' : `<button class="btn ghost right danger" type="button" id="c-del">${t('Удалить')}</button>`}
        </div>
        <div class="err" id="c-err"></div>
      </form>`;

    const $ = i => document.getElementById(i);
    const fit = t => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; };
    fit($('c-note'));
    $('c-name').oninput = e => { f.name = e.target.value; };
    $('c-code').oninput = e => { f.code = e.target.value; };
    $('c-level').onchange = e => { f.min_level = +e.target.value; };
    $('c-since').oninput = e => { f.in_garage_since = e.target.value; };
    $('c-note').oninput = e => { f.note = e.target.value; fit(e.target); };
    if ($('c-start')) $('c-start').oninput = e => { f.start = e.target.value; };
    // 0.55: у мотоцикла — «Материал сиденья»: те же кожа, ткань, алькантара; остальное про салон скрыто
    const matHint = $('c-math').parentElement.querySelector('.hint').innerHTML;
    const moto = () => {
      const m = isMoto(f), box = $('c-matbox');
      $('c-math').textContent = t(m ? 'Материал сиденья' : 'Материалы салона');
      box.querySelectorAll('[data-car]').forEach(x => { x.hidden = m; });
      box.querySelector('.hint').innerHTML = m ? t('По нему в наряде подбираются средства для сиденья. Кожзам — «кожа». Не отмечено — в наряде будут все три.') : matHint;
    };
    $('c-body').onchange = e => { f.body_type = e.target.value; moto(); };
    moto();
    $('c-matbox').onchange = e => {
      const m = +e.target.dataset.m; if (!m) return;
      f.mats = e.target.checked ? [...new Set([...f.mats, m])] : f.mats.filter(x => x !== m);
    };

    $('cf').onsubmit = async ev => {
      ev.preventDefault();
      const $err = $('c-err'), $b = $('c-save');
      const code = f.code.trim(), name = f.name.trim();
      if (!name) { $err.textContent = t('Нет названия.'); return; }
      if (!CODE_RE.test(code)) { $err.textContent = t('Код: буквы, цифры, дефис, до 12 знаков, без пробелов.'); return; }
      if (list.some(x => x.code.toLowerCase() === code.toLowerCase() && x.id !== c?.id)) { $err.textContent = t('Код «{c}» уже занят другой машиной.', { c: code }); return; }
      if (!isNew && !dirty()) { location.hash = back; return; }
      $b.disabled = true; $b.textContent = t('Сохраняю…'); $err.textContent = '';
      const seat = new Set(first.map(m => m.id));
      const mats = isMoto(f) ? f.mats.filter(m => seat.has(m)) : f.mats;   // салонное у мотоцикла снимается
      const row = { code, name, body_type: f.body_type, min_level: f.min_level,
        in_garage_since: f.in_garage_since || null, note: f.note.trim() || null };
      try {
        let carId = c?.id;
        if (isNew) {
          const { data, error } = await ctx.sb.from('cars').insert(row).select('id').single();
          if (error) throw error;
          carId = data.id;
        } else {
          const { error } = await ctx.sb.from('cars').update(row).eq('id', carId);
          if (error) throw error;
        }
        // материалы: убрать снятые, добавить отмеченные
        const had = new Set(c ? c.mats.map(m => m.id) : []);
        const drop = [...had].filter(m => !mats.includes(m)), add = mats.filter(m => !had.has(m));
        if (drop.length) {
          const { error } = await ctx.sb.from('car_interior_materials').delete().eq('car_id', carId).in('material_id', drop);
          if (error) throw error;
        }
        if (add.length) {
          const { error } = await ctx.sb.from('car_interior_materials').insert(add.map(m => ({ car_id: carId, material_id: m })));
          if (error) throw error;
        }
        if (noStart && f.start) {
          const { error } = await ctx.sb.from('counters').insert({ car_id: carId, date: f.start, reason: 'старт' });
          if (error) throw error;
        }
        dirty = () => false;
        cache = null;
        ctx.go('#/cars/' + carId);
      } catch (e) {
        $b.disabled = false; $b.textContent = t('Сохранить');
        const m = e?.message || String(e);
        $err.textContent = /cars_owner_id_code_key|duplicate key/i.test(m) ? t('Код «{c}» уже занят другой машиной.', { c: code })
          : t('Не сохранилось: {e}', { e: m }) + (isNew ? '' : ' ' + t('(часть могла лечь — откройте машину заново и проверьте).'));
        if (isNew) cache = null;                       // машина могла создаться без материалов
      }
    };

    const del = $('c-del');
    if (del) del.onclick = async () => {
      const counts = await Promise.all(['jobs', 'counters', 'schedule_overrides'].map(tb =>
        ctx.sb.from(tb).select('id', { count: 'exact', head: true }).eq('car_id', c.id)));
      const [jobs, cnt, ovr] = counts.map(r => r.count ?? 0);
      const lost = [jobs && t('нарядов: {n}', { n: jobs }), cnt && t('отсчётов: {n}', { n: cnt }), ovr && t('поправок регламента: {n}', { n: ovr })].filter(Boolean);
      const typed = prompt(t('Удалить {c} · {n} насовсем?', { c: c.code, n: c.name }) +
        (lost.length ? '\n' + t('Вместе с ней удалятся {x}.', { x: lost.join(', ') }) : '') +
        '\n' + t('Вернуть будет нельзя (только из воскресного бэкапа). Для подтверждения введите код машины: {c}', { c: c.code }));
      if (typed == null) return;
      if (typed.trim() !== c.code) { $('c-err').textContent = t('Код не совпал — не удалено.'); return; }
      del.disabled = true;
      const { error } = await ctx.sb.from('cars').delete().eq('id', c.id);
      if (error) { del.disabled = false; $('c-err').textContent = t('Не удалилось: {e}', { e: error.message }); return; }
      dirty = () => false;
      cache = null;
      ctx.go('#/cars');
    };
    window.scrollTo(0, 0);
  });
}
