// WWDC · наряды (jobs.js, 0.14): мои наряды — список, карточка, новый, правка, удалить; сборка пунктов.
// Своё: каждый видит только свои наряды (RLS «только сам»). Как было в AppSheet — «Справочник», «наряд на бумаге».
// Сборка — функция базы build_job (12_jobs.sql), одним вызовом: уровень = max(сезонный → 3, уровень недели
// цикла, мин. уровень машины); неделя — по выходным (пт–вс, неделя вт–пн) от последнего отсчёта не позже даты
// наряда; пункты: регламент машины на уровень → сезонные → хвосты («перенесено» из прежних нарядов того же цикла;
// хвост пункта, который и так есть, прицепляется к нему). Текст пунктов — снимком. Пересобрать — пока нет отметок.
// 0.14: отметки на телефоне и закрытие (13_jobs_close.sql): перенос сразу уходит хвостом в следующий собранный
// наряд; «остальные — сделано» и «Завершить» — с пятницы выходных; сезонный при закрытии ставит отсчёт
// «весна» / «осень»; «Вернуть в работу» его снимает.
// 0.15: печать — jobprint.js (#/jobs/N/print): кнопка «Печать» в карточке; «схемы осмотра» — внизу списка.
import { cycleNow, LEVEL_NAME, wkend, label } from './sched.js';
import { t, rs, rw, ri } from './i18n.js';   // 0.47; 0.51 — справочники

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const DAY = 86400000;
const atNoon = s => new Date(s + 'T12:00:00');
const iso = d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const ruDate = s => atNoon(s).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
const dm = s => atNoon(s).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
const wdDate = s => t(WD[atNoon(s).getDay()]) + ' ' + ruDate(s);
const weekOf = s => { const d = atNoon(s); return new Date(d.getTime() - ((d.getDay() + 5) % 7) * DAY); };   // вторник недели
const MARK = { get 'обязательно'() { return `<i class="mk-m" title="${t('обязательно')}"></i>`; }, get 'по необходимости'() { return `<i class="mk-o" title="${t('по необходимости')}"></i>`; } };
const SEASONS = [['нет', 'нет'], ['весна', 'весна'], ['осень', 'осень']];
const STATUSES = ['план', 'в работе', 'отменён'];          // «завершён» — кнопкой «Завершить» в наряде
const ITEM_ST = { 'выполнено': '✓ сделано', 'не требовалось': '— не нужно', 'перенесено': '→ перенос', 'не выполнено': '✗ не сделано' };

const ctx = { sb: null, all: null, go: h => { location.hash = h; } };
export function setJobsCtx(c) { Object.assign(ctx, c); }

let ref = null;                       // справочное: способы мойки, коды осмотра пунктов — один раз за вход
export function jobsReset() { ref = null; }

// по умолчанию — суббота этой недели (вт–пн); в вс и пн — сегодня (те же выходные)
export function defaultDate(now = new Date()) {
  const d = now.getDay();
  return d === 0 || d === 1 ? iso(now) : iso(new Date(now.getTime() + (6 - d) * DAY));
}

async function loadRef() {
  const [wm, codes, insp] = await Promise.all([
    ctx.all('wash_methods', 'id, name'), ctx.all('schedule_item_codes', 'item_id, code'), ctx.all('inspection_codes', 'code, meaning')]);
  const I = new Map(insp.map(c => [c.code, c.meaning]));
  const byItem = new Map();
  for (const c of codes) { if (!byItem.has(c.item_id)) byItem.set(c.item_id, []); byItem.get(c.item_id).push({ code: c.code, meaning: I.get(c.code) || '' }); }
  ref = { wash: wm.sort((a, b) => a.id - b.id), wm: new Map(wm.map(w => [w.id, w.name])), codes: byItem };
  return ref;
}

async function loadBase() {
  const sb = ctx.sb;
  const [cars, counters, settings, jobs, items] = await Promise.all([
    sb.from('cars').select('id, code, name, min_level, body_type').order('code'),
    sb.from('counters').select('id, car_id, date, reason, job_id').order('date', { ascending: false }).order('id', { ascending: false }),
    sb.from('member_settings').select('cycle_weeks').maybeSingle(),
    sb.from('jobs').select('*').order('date', { ascending: false }).order('id', { ascending: false }),
    ctx.all('job_items', 'job_id, mandatory, status, carried_from_id'),
  ]);
  for (const r of [cars, counters, settings, jobs]) if (r.error) throw new Error(r.error.message);
  if (!ref) await loadRef();
  const carList = cars.data.sort((a, b) => a.code.localeCompare(b.code, 'ru', { numeric: true }));
  const car = new Map(carList.map(c => [c.id, Object.assign(c, { counters: counters.data.filter(n => n.car_id === c.id) })]));
  const stat = new Map();
  for (const i of items) {
    const s = stat.get(i.job_id) || stat.set(i.job_id, { n: 0, m: 0, o: 0, marked: 0, carried: 0 }).get(i.job_id);
    s.n++; i.mandatory === 'обязательно' ? s.m++ : s.o++;
    if (i.status) s.marked++;
    if (i.carried_from_id) s.carried++;
  }
  for (const j of jobs.data) { j.car = car.get(j.car_id); j.st = stat.get(j.id) || { n: 0, m: 0, o: 0, marked: 0, carried: 0 }; }
  return { cars: carList, car, cycle: settings.data?.cycle_weeks || 4, jobs: jobs.data };
}

// последний отсчёт машины не позже даты (поздняя дата, при равной — позже внесённый)
const counterAt = (c, date) => c.counters.find(n => n.date <= date) || null;

// что даст сборка на эту дату: неделя, уровень (как build_job)
export function planFor(c, date, seasonal, cycle) {
  const cnt = counterAt(c, date);
  const cyc = cnt ? cycleNow(cnt, cycle, c.min_level, atNoon(date)) : null;
  const wk = cyc && !cyc.future ? cyc : null;
  const level = Math.max(seasonal !== 'нет' ? 3 : 1, wk ? wk.now.level : 1, c.min_level);
  return { cnt, week: wk?.week ?? null, weekObj: wk?.now ?? null, level, noStart: !cnt && seasonal === 'нет' };
}
const levelText = (lv, week) => `${t('«{lv}»', { lv: t(LEVEL_NAME[lv]) })}${week ? ' · ' + t('неделя {w} цикла', { w: week }) : ''}`;
const wkendOf = date => wkend({ from: weekOf(date) });

async function withBase($view, fn) {
  $view.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  let b;
  try { b = await loadBase(); } catch (e) {
    $view.innerHTML = `<div class="notice"><h2>${t('Наряды не загрузились')}</h2><p class="muted">${esc(e.message)}</p></div>`;
    return;
  }
  fn(b);
}

// ---------------------------------------------------------------- список
export function showJobList($view) {
  withBase($view, ({ cars, jobs }) => {
    const thisWeek = weekOf(iso(new Date())).getTime();
    const open = jobs.filter(j => j.status === 'план' || j.status === 'в работе').sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    const done = jobs.filter(j => !open.includes(j));
    const li = j => {
      const late = (j.status === 'план' || j.status === 'в работе') && weekOf(j.date).getTime() < thisWeek;
      const meta = [
        j.level ? levelText(j.level, j.cycle_week) : t('не собран'),
        j.st.n ? t('пунктов {n}', { n: j.st.n }) + (j.st.carried ? ' ' + t('(хвостов {n})', { n: j.st.carried }) : '') : '',
        j.st.marked ? t('отмечено {m} из {n}', { m: j.st.marked, n: j.st.n }) : '',
        j.wash_method_id ? rw(ref.wm.get(j.wash_method_id)) : '',
      ].filter(Boolean).join(' · ');
      return `<li><a href="#/jobs/${j.id}">
        <div class="name"><span class="pcode">${esc(j.car?.code || '?')}</span>${esc(wdDate(j.date))}
          ${j.seasonal !== 'нет' ? `<span class="tag mine">${esc(t(j.seasonal))}</span>` : ''}
          <span class="tag">${esc(t(j.status))}</span>${late ? `<span class="tag">${t('прошёл')}</span>` : ''}</div>
        <div class="meta">${esc(meta)}</div></a></li>`;
    };
    $view.innerHTML = `
      <div class="tools">
        <div class="count"><span>${jobs.length ? t('Наряды: {n}', { n: jobs.length }) : t('Нарядов пока нет.')}</span>
          <span class="links">${cars.length ? `<a class="link" href="#/jobs/new">${t('новый наряд')}</a>` : ''}</span></div>
      </div>
      ${open.length ? `<h2 class="jhead">${t('Впереди и в работе')}</h2><ul class="list">${open.map(li).join('')}</ul>` : ''}
      ${done.length ? `<h2 class="jhead">${t('Завершённые и отменённые')}</h2><ul class="list">${done.map(li).join('')}</ul>` : ''}
      ${!cars.length ? `<p>${t('Наряд собирается по машине — сначала машина.')}</p><a class="btn" href="#/cars/new">${t('Добавить машину')}</a>`
        : !jobs.length ? `<p class="muted">${t('Наряд — что делать на эти выходные: пункты регламента машины на уровень недели цикла, сезонные, перенесённое с прошлого раза.')}</p>
          <a class="btn" href="#/jobs/new">${t('Новый наряд')}</a>` : ''}
      <p class="muted" style="font-size:13px;margin-top:24px">${t('Наряды видите только вы.')} · <a class="link" href="#/jobs/vif">${t('схемы осмотра')}</a></p>`;
  });
}

// ---------------------------------------------------------------- карточка
// 0.14: отметки (✓ — → ✗, снять — нажать ещё раз), комментарий, «остальные — сделано» и «Завершить» —
// с пятницы выходных; «Вернуть в работу». Всё — функциями базы (13_jobs_close.sql).
// 0.14.1: «Снять все отметки» на панели; «Вернуть в работу» спрашивает — с отметками или снять все
// (clear_job_marks, 14_jobs_clear.sql). Комментарии остаются, ушедшие хвосты снимаются.
const MARKS = [['выполнено', '✓', 'сделано'], ['не требовалось', '—', 'не нужно'], ['перенесено', '→', 'перенос'], ['не выполнено', '✗', 'не сделано']];
const friday = date => iso(new Date(weekOf(date).getTime() + 3 * DAY));          // пятница выходных наряда
const need13 = m => /mark_job_item|mark_rest_done|close_job|reopen_job|function .* does not exist|schema cache|base_mandatory/i.test(m);
async function rpc(fn, args) {
  const { data, error } = await ctx.sb.rpc(fn, args);
  if (!error) return { data };
  const m = error.message || String(error);
  if (fn === 'clear_job_marks' && /clear_job_marks|function .* does not exist|schema cache/i.test(m))
    return { error: t('В базе нет функции снятия отметок — запустите 14_jobs_clear.sql в SQL Editor.') };
  return { error: need13(m) ? t('В базе нет функций отметок — запустите 13_jobs_close.sql в SQL Editor.') : m };
}
let flash = '';                       // строка «Собран: …» / «Завершён: …» — показать в карточке один раз
let hideMarked = false;               // «скрыть отмеченные» — держится между нарядами за вход
export function showJobCard($view, id, note = '') {
  if (!note && flash) { note = flash; flash = ''; }
  withBase($view, async b => {
    const j = b.jobs.find(x => x.id === +id);
    if (!j) { $view.innerHTML = `<a class="back" href="#/jobs">${t('← Наряды')}</a><p>${t('Такого наряда нет (удалён?).')}</p>`; return; }
    const r = await ctx.sb.from('job_items').select('*').eq('job_id', j.id);
    if (r.error) { $view.innerHTML = `<div class="notice"><h2>${t('Пункты не загрузились')}</h2><p class="muted">${esc(r.error.message)}</p></div>`; return; }
    const items = r.data;
    // хвосты: откуда пришли (дата наряда-источника)
    const srcIds = items.map(i => i.carried_from_id).filter(Boolean);
    const from = new Map();
    if (srcIds.length) {
      const s = await ctx.sb.from('job_items').select('id, job_id').in('id', srcIds);
      if (!s.error) for (const x of s.data) { const sj = b.jobs.find(q => q.id === x.job_id); if (sj) from.set(x.id, sj.date); }
    }
    const c = j.car;
    const plan = planFor(c, j.date, j.seasonal, b.cycle);
    const open = j.status === 'план' || j.status === 'в работе';
    const marked = () => items.filter(i => i.status).length;
    const canBuild = () => open && !marked();
    const stale = j.built_at && (plan.level !== j.level || (plan.week ?? null) !== (j.cycle_week ?? null));
    const fri = friday(j.date), fromFri = iso(new Date()) >= fri;
    const counter = j.status === 'завершён' && j.seasonal !== 'нет' ? c.counters.find(n => n.job_id === j.id) : null;

    const stages = new Map();
    for (const i of [...items].sort((a, b2) => a.stage.localeCompare(b2.stage, 'ru', { numeric: true }) || a.sort - b2.sort || a.id - b2.id)) {
      if (!stages.has(i.stage)) stages.set(i.stage, []);
      stages.get(i.stage).push(i);
    }
    const nM = items.filter(i => i.mandatory === 'обязательно').length, nO = items.length - nM, nC = srcIds.length;
    const facts = [
      ['Дата', `${wdDate(j.date)} · ${t('выходные {w}', { w: wkendOf(j.date) })}`],
      ['Наряд', j.level ? levelText(j.level, j.cycle_week) + (j.seasonal !== 'нет' ? ` + ${t(j.seasonal)}` : '') : t('не собран')],
      ['Отсчёт', plan.cnt ? `${ruDate(plan.cnt.date)} · ${t(plan.cnt.reason)}` : t('нет — график не начат')],
      ['Мойка кузова', j.wash_method_id ? rw(ref.wm.get(j.wash_method_id)) : '—'],
      ['Статус', t(j.status) + (counter ? ' · ' + t('поставлен отсчёт «{r}» {d}', { r: t(counter.reason), d: ruDate(counter.date) }) : '')],
    ];

    $view.innerHTML = `
      <a class="back" href="#/jobs">${t('← Наряды')}</a>
      <article class="card job${hideMarked && open ? ' hide-marked' : ''}" id="j-card">
        <div class="pcodebig">${esc(c.code)}</div>
        <h1>${t('Наряд')} · ${esc(c.name)}</h1>
        <dl class="facts">${facts.map(([k, v]) => `<dt>${esc(t(k))}</dt><dd${k === 'Статус' ? ' id="j-st"' : ''}>${esc(v)}</dd>`).join('')}</dl>
        ${j.note ? `<h2>${t('Заметка')}</h2><div class="text">${esc(j.note)}</div>` : ''}
        ${note ? `<div class="jnote">${esc(note)}</div>` : ''}
        ${stale && open ? `<div class="jwarn" id="j-stale">${t('Собран на {a}, а по графику сейчас — {b} (поменяли дату или отсчёты?).', { a: esc(levelText(j.level, j.cycle_week)), b: esc(levelText(plan.level, plan.week)) })}
          <span id="j-stale-t">${canBuild() ? t('Пересоберите.') : t('Пересобрать нельзя: есть отметки.')}</span></div>` : ''}
        ${!j.built_at && open ? `<div class="jwarn">${t('Пункты не собраны.')}${plan.noStart ? ' ' + t('График {c} на эту дату не начат — поставьте «старт» в <a href="{h}">карточке машины</a>.', { c: esc(c.code), h: '#/cars/' + c.id }) : ''}</div>` : ''}
        <div class="err" id="j-err"></div>
        ${j.status === 'завершён' ? `<div class="jask" id="j-ask" hidden>
          <p>${t('Вернуть наряд в работу?')}${counter ? ' ' + t('Отсчёт «{r}» {d} этого наряда удалится — цикл пойдёт от прежнего отсчёта; наряды, собранные после, покажут «Пересобрать».', { r: esc(t(counter.reason)), d: esc(ruDate(counter.date)) }) : ''}</p>
          <div class="actions">
            <button class="btn ghost" type="button" id="j-ro-keep">${t('С отметками')}</button>
            <button class="btn ghost" type="button" id="j-ro-clear">${t('Снять все отметки')}</button>
            <button class="link" type="button" id="j-ro-no">${t('отмена')}</button></div>
          <p class="muted small">${t('С отметками — поправить пару пунктов. Снять все — пройти наряд заново; комментарии останутся.')}</p></div>` : ''}
        <div class="actions">
          ${open ? `<button class="btn${j.built_at && !stale ? ' ghost' : ''}" type="button" id="j-build"${canBuild() ? '' : ' hidden'}>${j.built_at ? t('Пересобрать') : t('Собрать')}</button>` : ''}
          ${j.status === 'завершён' ? `<button class="btn ghost" type="button" id="j-reopen">${t('Вернуть в работу')}</button>` : ''}
          <a class="btn ghost" href="#/jobs/${j.id}/print">${t('Печать')}</a>
          <a class="btn ghost" href="#/jobs/${j.id}/edit">${t('Править')}</a>
          <a class="btn ghost" href="#/sched/${c.id}">${t('Регламент')}</a>
        </div>
        ${items.length ? `
          <h2>${t('Пункты')} · ${items.length}</h2>
          <div class="legend">${MARK['обязательно']} ${t('обязательно')} ${nM} · ${MARK['по необходимости']} ${t('по необходимости')} ${nO} ${t('(← коды с листа осмотра)')}${nC ? ' · ' + t('хвостов {n} («· с дд.мм» — откуда пришёл)', { n: nC }) : ''}
            ${open ? '<br>' + t('Отметки: ✓ сделано · — не нужно · → перенос (уйдёт в следующий наряд) · ✗ не сделано; нажать ещё раз — снять.') : ''}</div>
          ${[...stages].map(([st, list]) => `<section class="jst">
            <div class="stage">${esc(rs(st))}</div>
            <table class="sched one jitems"><tbody>${list.map(i => itemRow(i, from, open)).join('')}</tbody></table></section>`).join('')}`
          : j.built_at ? `<p class="empty">${t('В наряде пунктов нет.')}</p>` : ''}
        ${open && j.built_at ? `<div class="sebar jbar">
          <span class="jprog" id="j-prog"></span>
          ${items.length ? `<label class="check"><input type="checkbox" id="j-hide"${hideMarked ? ' checked' : ''}> ${t('скрыть отмеченные')}</label>` : ''}
          <span class="jbtns">
            ${items.length ? `<button class="btn ghost small" type="button" id="j-clear" hidden>${t('Снять все отметки')}</button>` : ''}
            ${items.length ? `<button class="btn ghost small" type="button" id="j-rest" hidden>${t('Остальные — сделано')}</button>` : ''}
            <button class="btn small" type="button" id="j-close">${t('Завершить')}</button></span>
          <div class="jmsg small" id="j-msg"></div>
        </div>` : ''}
      </article>`;

    const $ = x => document.getElementById(x);
    const $msg = $('j-msg'), $err = $('j-err');
    const say = (s, bad = false) => { if ($msg) { $msg.textContent = s; $msg.classList.toggle('bad', bad); } else if (bad) $err.textContent = s; };

    // строка прогресса и кнопки внизу; этапы, где всё отмечено, — прячутся вместе с отмеченными
    const bar = () => {
      const n = marked(), left = items.length - n;
      if ($('j-prog')) $('j-prog').textContent = items.length ? t('Отмечено {m} из {n}', { m: n, n: items.length }) : t('Пунктов нет');
      if ($('j-clear')) $('j-clear').hidden = !n;
      if ($('j-rest')) { $('j-rest').hidden = !left || !fromFri; $('j-rest').textContent = t('Остальные — ✓ ({n})', { n: left }); }
      const $c = $('j-close');
      if ($c) {
        $c.disabled = !!left || !fromFri;
        $c.title = left ? t('Не отмечено пунктов: {n}', { n: left }) : !fromFri ? t('Завершить — с пятницы {d}', { d: dm(fri) }) : '';
        $c.textContent = !fromFri ? t('Завершить — с пт {d}', { d: dm(fri) }) : t('Завершить');
      }
      for (const sec of document.querySelectorAll('#j-card .jst'))
        sec.classList.toggle('allmarked', !sec.querySelector('tr:not(.marked)'));
      if ($('j-build')) $('j-build').hidden = !canBuild();
      if ($('j-stale-t')) $('j-stale-t').textContent = canBuild() ? t('Пересоберите.') : t('Пересобрать нельзя: есть отметки.');
    };
    bar();

    if ($('j-hide')) $('j-hide').onchange = e => { hideMarked = e.target.checked; $('j-card').classList.toggle('hide-marked', hideMarked); };

    // отметки
    for (const $m of document.querySelectorAll('#j-card .jm')) {
      const i = items.find(x => x.id === +$m.dataset.id);
      const $row = $m.closest('tr');
      for (const $btn of $m.querySelectorAll('button[data-st]')) $btn.onclick = async () => {
        const want = i.status === $btn.dataset.st ? null : $btn.dataset.st;
        $m.classList.add('busy'); say('');
        const res = await rpc('mark_job_item', { p_item: i.id, p_status: want });
        $m.classList.remove('busy');
        if (res.error) { say(t('Не отмечено: {e}', { e: res.error }), true); return; }
        i.status = want;
        for (const x of $m.querySelectorAll('button[data-st]')) x.classList.toggle('on', x.dataset.st === want);
        $row.classList.toggle('marked', !!want);
        const d = res.data, out = [];
        if (d.released_date) out.push(t('Хвост в наряде {d} снят.', { d: wdDate(d.released_date) }));
        if (want === 'перенесено') out.push(d.target_date ? t('→ ушёл в наряд {d}.', { d: wdDate(d.target_date) }) : t('→ уйдёт в следующий наряд при сборке.'));
        say(out.join(' '));
        if (d.job_status && d.job_status !== j.status) { j.status = d.job_status; $('j-st').textContent = t(j.status); }
        bar();
      };
      const $cb = $m.querySelector('.jc'), $cm = $row.querySelector('.jcm');
      $cb.onclick = () => { $cm.hidden = false; $cb.hidden = true; $cm.focus(); };
      $cm.oninput = () => { $cm.style.height = 'auto'; $cm.style.height = $cm.scrollHeight + 2 + 'px'; };
      $cm.onchange = async () => {
        const v = $cm.value.trim() || null;
        const { error } = await ctx.sb.from('job_items').update({ comment: v }).eq('id', i.id);
        if (error) { say(t('Комментарий не сохранился: {e}', { e: error.message }), true); return; }
        i.comment = v; say(t('Комментарий сохранён.'));
        if (!v) { $cm.hidden = true; $cb.hidden = false; }
      };
    }

    const $b = $('j-build');
    if ($b) $b.onclick = async () => {
      $b.disabled = true; $b.textContent = t('Собираю…');
      const res = await build(j.id);
      if (res.error) { $b.disabled = false; $b.textContent = j.built_at ? t('Пересобрать') : t('Собрать'); $err.textContent = res.error; return; }
      showJobCard($view, j.id, res.text);
    };
    if ($('j-rest')) $('j-rest').onclick = async () => {
      const left = items.length - marked();
      if (!confirm(t('Отметить «✓ сделано» оставшиеся пункты ({n})?', { n: left }))) return;
      $('j-rest').disabled = true;
      const res = await rpc('mark_rest_done', { p_job: j.id });
      if (res.error) { $('j-rest').disabled = false; say(res.error, true); return; }
      showJobCard($view, j.id, t('Отмечено «сделано»: {n}.', { n: res.data }));
    };
    // снять все отметки (комментарии остаются; ушедшие хвосты снимаются — отказ, если там уже отмечены)
    const cleared = d => t('Отметки сняты: {n}.', { n: d.cleared }) + (d.tails_released ? ' ' + t('Хвостов снято из следующих нарядов: {n}.', { n: d.tails_released }) : '')
      + (d.counters_removed ? ' ' + t('Отсчёт наряда удалён.') : '');
    if ($('j-clear')) $('j-clear').onclick = async () => {
      const lines = [t('Снять отметки у всех пунктов ({n})? Комментарии останутся.', { n: marked() })];
      const gone = items.filter(i => i.status === 'перенесено' && i.carried_on).length;
      if (gone) lines.push(t('Переносы, уже ушедшие в следующий наряд ({n}), оттуда снимутся.', { n: gone }));
      if (!confirm(lines.join('\n'))) return;
      $('j-clear').disabled = true;
      const res = await rpc('clear_job_marks', { p_job: j.id });
      if (res.error) { $('j-clear').disabled = false; say(t('Отметки не сняты: {e}', { e: res.error }), true); return; }
      showJobCard($view, j.id, cleared(res.data));
    };
    if ($('j-close')) $('j-close').onclick = async () => {
      const lines = [t('Завершить наряд {c} · {d}?', { c: c.code, d: wdDate(j.date) })];
      const cd = j.date <= iso(new Date()) ? j.date : iso(new Date());
      if (j.seasonal !== 'нет') lines.push(t('Поставится отсчёт «{r}» {d} — цикл {c} пойдёт от него (неделя 1).', { r: t(j.seasonal), d: ruDate(cd), c: c.code }));
      const tails = items.filter(i => i.status === 'перенесено').length;
      if (tails) lines.push(t('Переносы ({n}) остаются хвостами — уйдут в следующий наряд того же цикла.', { n: tails }));
      lines.push(t('Отметки после этого закрыты (вернуть — «Вернуть в работу»).'));
      if (!confirm(lines.join('\n'))) return;
      $('j-close').disabled = true;
      const res = await rpc('close_job', { p_job: j.id });
      if (res.error) { $('j-close').disabled = false; say(res.error, true); return; }
      flash = t('Завершён.') + (res.data.reason ? ' ' + t('Отсчёт «{r}» {d} — цикл отсюда.', { r: t(res.data.reason), d: ruDate(res.data.counter) }) : '');
      ctx.go('#/jobs/' + j.id);
    };
    if ($('j-reopen')) {
      const $ask = $('j-ask'), btns = ['j-reopen', 'j-ro-keep', 'j-ro-clear'];
      const lock = v => btns.forEach(x => { $(x).disabled = v; });
      $('j-reopen').onclick = () => { $ask.hidden = false; $('j-reopen').hidden = true; $err.textContent = ''; };
      $('j-ro-no').onclick = () => { $ask.hidden = true; $('j-reopen').hidden = false; };
      $('j-ro-keep').onclick = async () => {
        lock(true);
        const res = await rpc('reopen_job', { p_job: j.id });
        if (res.error) { lock(false); $err.textContent = res.error; return; }
        flash = t('Снова в работе, отметки на месте.') + (res.data.counters_removed ? ' ' + t('Отсчёт наряда удалён.') : '');
        ctx.go('#/jobs/' + j.id);
      };
      $('j-ro-clear').onclick = async () => {
        lock(true);
        const res = await rpc('clear_job_marks', { p_job: j.id, p_reopen: true });
        if (res.error) { lock(false); $err.textContent = t('Не вернули: {e}', { e: res.error }) + ' ' + t('Наряд остался завершённым.'); return; }
        flash = t('Снова в работе.') + ' ' + cleared(res.data);
        ctx.go('#/jobs/' + j.id);
      };
    }
    window.scrollTo(0, 0);
  });
}

function itemRow(i, from, editable = false) {
  const lb = label(i);
  const codes = i.mandatory === 'по необходимости' && i.schedule_item_id ? ref.codes.get(i.schedule_item_id) || [] : [];
  const meta = [
    i.functions ? i.functions.split(', ').map(f => `<span class="code">${esc(f)}</span>`).join('') : '',
    codes.length ? `<span class="icodes" title="${esc(codes.map(c => c.code + ' — ' + ri(c.code, c.meaning)).join('; '))}">← ${codes.map(c => esc(c.code)).join(', ')}</span>` : '',
    i.carried_from_id ? `<span class="tag mine">· ${t('с')} ${from.has(i.carried_from_id) ? dm(from.get(i.carried_from_id)) : '?'}</span>` : '',
    i.status && !editable ? `<span class="tag">${esc(t(ITEM_ST[i.status]))}</span>` : '',
  ].filter(Boolean).join(' ');
  return `<tr${i.status ? ' class="marked"' : ''}><td class="mk">${MARK[i.mandatory]}</td><td class="it">
    <div class="nm">${lb.zone ? `<span class="z">${esc(lb.zone)}</span>` : ''}${esc(lb.text)}</div>
    ${meta ? `<div class="meta">${meta}</div>` : ''}
    ${editable ? `<div class="jm" data-id="${i.id}"><span class="seg">${MARKS.map(([v, sym, mt]) =>
        `<button type="button" data-st="${v}" title="${t(mt)}"${i.status === v ? ' class="on"' : ''}>${sym}<span class="jl"> ${t(mt)}</span></button>`).join('')}</span>
        <button type="button" class="link jc"${i.comment ? ' hidden' : ''}>${t('коммент.')}</button></div>
      <textarea class="jcm" rows="1" placeholder="${t('комментарий — сохранится, когда уйдёте из поля')}"${i.comment ? '' : ' hidden'}>${esc(i.comment || '')}</textarea>`
      : i.comment ? `<div class="sub">${esc(i.comment)}</div>` : ''}</td></tr>`;
}

// собрать: { text } или { error }
async function build(jobId) {
  const { data, error } = await ctx.sb.rpc('build_job', { p_job: jobId });
  if (error) {
    const m = error.message || String(error);
    return { error: /build_job|function .* does not exist|schema cache/i.test(m)
      ? t('В базе нет функции сборки — запустите 12_jobs.sql в SQL Editor.') : t('Не собрался: {e}', { e: m }) };
  }
  const parts = [t('регламент {n}', { n: data.regular }), data.seasonal ? t('сезонных {n}', { n: data.seasonal }) : '',
    data.carried ? t('хвостов {n}', { n: data.carried }) + (data.merged ? ' ' + t('(к пунктам наряда — {n})', { n: data.merged }) : '') : ''].filter(Boolean);
  return { text: t('Собран: {lv} — {p}.', { lv: levelText(data.level, data.week), p: parts.join(', ') }), data };
}

// ---------------------------------------------------------------- новый / правка
let dirty = () => false;
export function jobsCanLeave() {
  if (!dirty()) return true;
  if (!confirm(t('Наряд не сохранён. Уйти и потерять правку?'))) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

export function showJobEdit($view, id, carId = null) {
  withBase($view, async b => {
    const isNew = id == null;
    const j = isNew ? null : b.jobs.find(x => x.id === +id);
    if (!isNew && !j) { $view.innerHTML = `<a class="back" href="#/jobs">${t('← Наряды')}</a><p>${t('Такого наряда нет (удалён?).')}</p>`; return; }
    if (!b.cars.length) { $view.innerHTML = `<a class="back" href="#/jobs">${t('← Наряды')}</a><p>${t('Сначала машина.')}</p><a class="btn" href="#/cars/new">${t('Добавить машину')}</a>`; return; }
    if (isNew && !carId) { try { carId = +sessionStorage.getItem('wwdc.sched.car') || null; } catch {} }
    const f = {
      car_id: j?.car_id || (b.car.has(carId) ? carId : b.cars[0].id),
      date: j?.date || defaultDate(), seasonal: j?.seasonal || 'нет',
      wash_method_id: j?.wash_method_id || '', status: j?.status || 'план', note: j?.note || '',
    };
    const snap = () => JSON.stringify(f);
    const first = snap();
    dirty = () => snap() !== first;
    const back = isNew ? '#/jobs' : '#/jobs/' + j.id;
    const closed = j && !STATUSES.includes(j.status);       // завершён — статус меняет «Вернуть в работу»
    const mine = new Map();                                // my_schedule по машине — для числа пунктов
    const loadMine = async cid => {
      if (mine.has(cid)) return mine.get(cid);
      const { data, error } = await ctx.sb.from('my_schedule').select('kind, enabled, mandatory_from, optional_from, seasonal_mandatory').eq('car_id', cid);
      const rows = error ? null : data;
      mine.set(cid, rows);
      return rows;
    };

    $view.innerHTML = `
      <a class="back" href="${back}">← ${isNew ? t('Наряды') : t('Наряд') + ' ' + esc(j.car.code) + ' · ' + esc(wdDate(j.date))}</a>
      <form class="pedit" id="jf" autocomplete="off">
        <div class="pcodebig">${isNew ? t('Новый наряд') : t('Наряд')}</div>
        <div class="two">
          <div><label for="j-car">${t('Машина')}</label><select id="j-car" class="full"${isNew ? '' : ' disabled'}>${b.cars.map(c =>
            `<option value="${c.id}"${c.id === f.car_id ? ' selected' : ''}>${esc(c.code)} · ${esc(c.name)}</option>`).join('')}</select></div>
          <div><label for="j-date">${t('Дата')}</label><input type="date" id="j-date" value="${esc(f.date)}" required></div>
        </div>
        <label for="j-season">${t('Сезонный')}</label>
        <select id="j-season">${SEASONS.map(([v, st]) => `<option value="${v}"${v === f.seasonal ? ' selected' : ''}>${t(st)}</option>`).join('')}</select>
        <div class="hint">${t('Сезонный наряд — регламент месяца плюс весенние или осенние пункты.')}</div>
        <div class="jplan" id="j-plan"></div>
        <label for="j-wash">${t('Мойка кузова')}</label>
        <select id="j-wash" class="full"><option value="">${t('— решу по погоде и осмотру')}</option>${ref.wash.map(w =>
          `<option value="${w.id}"${w.id === +f.wash_method_id ? ' selected' : ''}>${esc(rw(w.name))}</option>`).join('')}</select>
        <div class="hint">${t('Всё после мойки — сам.')}</div>
        ${isNew ? '' : closed ? `<label>${t('Статус')}</label><div>${esc(t(j.status))}</div>` : `<label for="j-status">${t('Статус')}</label>
          <select id="j-status">${STATUSES.map(s => `<option value="${s}"${s === f.status ? ' selected' : ''}>${t(s)}</option>`).join('')}</select>
          <div class="hint">${t('«Завершён» — кнопкой «Завершить» в наряде, когда отмечены все пункты.')}</div>`}
        <label for="j-note">${t('Заметка')}</label>
        <textarea id="j-note" rows="2" placeholder="${t('важное с листа осмотра, где мою, что купить')}">${esc(f.note)}</textarea>
        <div class="actions">
          <button class="btn" type="submit" id="j-save">${isNew ? t('Создать и собрать') : t('Сохранить')}</button>
          <a class="btn ghost" href="${back}">${t('Отмена')}</a>
          ${isNew ? '' : `<button class="btn ghost right danger" type="button" id="j-del">${t('Удалить')}</button>`}
        </div>
        <div class="err" id="j-err"></div>
      </form>`;

    const $ = i => document.getElementById(i);
    const fit = t => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; };
    fit($('j-note'));
    const marked = j ? j.st.marked : 0;
    const dupe = () => b.jobs.filter(x => x.id !== j?.id && x.car_id === +f.car_id && x.status !== 'отменён'
      && weekOf(x.date).getTime() === weekOf(f.date).getTime());

    let seq = 0;
    const plan = async () => {
      const my = ++seq, c = b.car.get(+f.car_id), $p = $('j-plan');
      if (!f.date) { $p.innerHTML = ''; return; }
      const p = planFor(c, f.date, f.seasonal, b.cycle);
      const lines = [t('Выходные {w}.', { w: wkendOf(f.date) })];
      if (p.noStart) lines.push(`<span class="cwarn">${t('График {c} на эту дату не начат — нечего собирать. Поставьте «старт» в <a href="{h}">карточке машины</a> или выберите сезонный.', { c: esc(c.code), h: '#/cars/' + c.id })}</span>`);
      else {
        let s0 = `${t('Наряд')} <b>${esc(levelText(p.level, p.week))}</b>`;
        if (f.seasonal !== 'нет' && (!p.weekObj || p.weekObj.level < 3)) s0 += ` <span class="muted">${t('— сезонный = месяц')}</span>`;
        else if (p.weekObj?.raised) s0 += ` <span class="muted">${t('— по мин. уровню машины')}</span>`;
        lines.push(s0 + ' ' + (p.cnt ? t('(от отсчёта {d}, {r})', { d: ruDate(p.cnt.date), r: esc(t(p.cnt.reason)) }) : t('(графика нет — только сезонный)')) + '.');
        const rows = await loadMine(c.id);
        if (my !== seq) return;
        if (rows) {
          const has = (v, l) => v != null && v > 0 && v <= l;          // null <= 1 в JS — истина; пусто = «нет»
          const reg = rows.filter(r => r.kind === 'регулярный' && r.enabled && (has(r.mandatory_from, p.level) || has(r.optional_from, p.level)));
          const m = reg.filter(r => has(r.mandatory_from, p.level)).length;
          let s = t('Пунктов регламента — {n}', { n: reg.length }) + `: ${MARK['обязательно']} ${m}, ${MARK['по необходимости']} ${reg.length - m}`;
          if (f.seasonal !== 'нет') s += `; ${t(f.seasonal)} — ${rows.filter(r => r.kind === f.seasonal && r.enabled).length}`;
          lines.push(s + '; ' + t('плюс перенесённое с прошлых нарядов.'));
        }
      }
      const d = dupe();
      if (d.length) lines.push(`<span class="cwarn">${t('На эти выходные у {c} уже есть наряд:', { c: esc(c.code) })} ${d.map(x => `<a href="#/jobs/${x.id}">${esc(wdDate(x.date))}</a>`).join(', ')}.</span>`);
      if (!isNew && j.built_at && (f.date !== j.date || f.seasonal !== j.seasonal)) lines.push(marked
        ? `<span class="cwarn">${t('В наряде есть отметки — пункты останутся как собраны ({lv}).', { lv: esc(levelText(j.level, j.cycle_week)) })}</span>`
        : t('После сохранения пункты пересоберутся.'));
      $p.innerHTML = lines.map(l => `<div>${l}</div>`).join('');
    };
    $('j-car').onchange = e => { f.car_id = +e.target.value; plan(); };
    $('j-date').oninput = e => { f.date = e.target.value; plan(); };
    $('j-season').onchange = e => { f.seasonal = e.target.value; plan(); };
    $('j-wash').onchange = e => { f.wash_method_id = e.target.value ? +e.target.value : ''; };
    if ($('j-status')) $('j-status').onchange = e => { f.status = e.target.value; };
    $('j-note').oninput = e => { f.note = e.target.value; fit(e.target); };
    plan();

    $('jf').onsubmit = async ev => {
      ev.preventDefault();
      const $err = $('j-err'), $b = $('j-save');
      if (!f.date) { $err.textContent = t('Нет даты.'); return; }
      const c = b.car.get(+f.car_id);
      const p = planFor(c, f.date, f.seasonal, b.cycle);
      if (isNew && p.noStart) { $err.textContent = t('График {c} на {d} не начат — нечего собирать.', { c: c.code, d: ruDate(f.date) }); return; }
      if (!isNew && !dirty()) { location.hash = back; return; }
      $b.disabled = true; $b.textContent = t('Сохраняю…'); $err.textContent = '';
      const row = { date: f.date, seasonal: f.seasonal, wash_method_id: f.wash_method_id || null, note: f.note.trim() || null };
      if (!isNew && !closed) row.status = f.status;
      let jobId = j?.id;
      if (isNew) {
        const { data, error } = await ctx.sb.from('jobs').insert({ car_id: c.id, ...row }).select('id').single();
        if (error) { $b.disabled = false; $b.textContent = t('Создать и собрать'); $err.textContent = t('Не сохранилось: {e}', { e: error.message }); return; }
        jobId = data.id;
      } else {
        const { error } = await ctx.sb.from('jobs').update(row).eq('id', jobId);
        if (error) { $b.disabled = false; $b.textContent = t('Сохранить'); $err.textContent = t('Не сохранилось: {e}', { e: error.message }); return; }
      }
      dirty = () => false;
      // собрать: новый — всегда; правка — если сменились дата / сезон, отметок нет и наряд открыт
      const rebuild = isNew || (j.built_at && !marked && (f.date !== j.date || f.seasonal !== j.seasonal)
        && STATUSES.slice(0, 2).includes(row.status ?? j.status));
      let msg = '';
      if (rebuild) {
        const res = await build(jobId);
        msg = res.error ? (isNew ? t('Наряд создан, но {e}', { e: res.error[0].toLowerCase() + res.error.slice(1) }) : t('Сохранено, но {e}', { e: res.error[0].toLowerCase() + res.error.slice(1) })) : res.text;
      }
      flash = msg;
      ctx.go('#/jobs/' + jobId);
    };

    const del = $('j-del');
    if (del) del.onclick = async () => {
      const tailsOut = await ctx.sb.from('job_items').select('id', { count: 'exact', head: true }).eq('job_id', j.id).eq('carried_on', true);
      const lines = [t('Удалить наряд {c} · {d}?', { c: j.car.code, d: wdDate(j.date) })];
      if (j.st.n) lines.push(t('Вместе с ним — пункты ({n})', { n: j.st.n }) + (marked ? ', ' + t('из них с отметками {n}', { n: marked }) : '') + '.');
      if (j.st.carried) lines.push(t('Пришедшие в него хвосты ({n}) освободятся и уйдут в следующий собранный наряд.', { n: j.st.carried }));
      if (tailsOut.count) lines.push(t('Его переносы, уже забранные другим нарядом ({n}), там останутся.', { n: tailsOut.count }));
      if (!confirm(lines.join('\n'))) return;
      del.disabled = true;
      const { error } = await ctx.sb.from('jobs').delete().eq('id', j.id);
      if (error) { del.disabled = false; $('j-err').textContent = t('Не удалилось: {e}', { e: error.message }); return; }
      dirty = () => false;
      ctx.go('#/jobs');
    };
    window.scrollTo(0, 0);
  });
}
