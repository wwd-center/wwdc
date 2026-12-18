// WWDC · наряды (jobs.js, 0.13): мои наряды — список, карточка, новый, правка, удалить; сборка пунктов.
// Своё: каждый видит только свои наряды (RLS «только сам»). Как было в AppSheet — «Справочник», «наряд на бумаге».
// Сборка — функция базы build_job (12_jobs.sql), одним вызовом: уровень = max(сезонный → 3, уровень недели
// цикла, мин. уровень машины); неделя — по выходным (пт–вс, неделя вт–пн) от последнего отсчёта не позже даты
// наряда; пункты: регламент машины на уровень → сезонные → хвосты («перенесено» из прежних нарядов того же цикла;
// хвост пункта, который и так есть, прицепляется к нему). Текст пунктов — снимком. Пересобрать — пока нет отметок.
// Отметки, закрытие (сезонный → отсчёт «весна» / «осень») — шаг 2; печать — шаг 3.
import { cycleNow, LEVEL_NAME, wkend, label } from './sched.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const DAY = 86400000;
const atNoon = s => new Date(s + 'T12:00:00');
const iso = d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const ruDate = s => atNoon(s).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
const dm = s => atNoon(s).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
const wdDate = s => WD[atNoon(s).getDay()] + ' ' + ruDate(s);
const weekOf = s => { const d = atNoon(s); return new Date(d.getTime() - ((d.getDay() + 5) % 7) * DAY); };   // вторник недели
const MARK = { 'обязательно': '<i class="mk-m" title="обязательно"></i>', 'по необходимости': '<i class="mk-o" title="по необходимости"></i>' };
const SEASONS = [['нет', 'нет'], ['весна', 'весна'], ['осень', 'осень']];
const STATUSES = ['план', 'в работе', 'отменён'];          // «завершён» — закрытием наряда (шаг 2)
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
    sb.from('counters').select('id, car_id, date, reason').order('date', { ascending: false }).order('id', { ascending: false }),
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
const levelText = (lv, week) => `«${LEVEL_NAME[lv]}»${week ? ` · неделя ${week} цикла` : ''}`;
const wkendOf = date => wkend({ from: weekOf(date) });

async function withBase($view, fn) {
  $view.innerHTML = '<p class="muted pad">Загрузка…</p>';
  let b;
  try { b = await loadBase(); } catch (e) {
    $view.innerHTML = `<div class="notice"><h2>Наряды не загрузились</h2><p class="muted">${esc(e.message)}</p></div>`;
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
        j.level ? levelText(j.level, j.cycle_week) : 'не собран',
        j.st.n ? `пунктов ${j.st.n}` + (j.st.carried ? ` (хвостов ${j.st.carried})` : '') : '',
        j.st.marked ? `отмечено ${j.st.marked} из ${j.st.n}` : '',
        j.wash_method_id ? ref.wm.get(j.wash_method_id) : '',
      ].filter(Boolean).join(' · ');
      return `<li><a href="#/jobs/${j.id}">
        <div class="name"><span class="pcode">${esc(j.car?.code || '?')}</span>${esc(wdDate(j.date))}
          ${j.seasonal !== 'нет' ? `<span class="tag mine">${esc(j.seasonal)}</span>` : ''}
          <span class="tag">${esc(j.status)}</span>${late ? '<span class="tag">прошёл</span>' : ''}</div>
        <div class="meta">${esc(meta)}</div></a></li>`;
    };
    $view.innerHTML = `
      <div class="tools">
        <div class="count"><span>${jobs.length ? 'Наряды: ' + jobs.length : 'Нарядов пока нет.'}</span>
          <span class="links">${cars.length ? '<a class="link" href="#/jobs/new">новый наряд</a>' : ''}</span></div>
      </div>
      ${open.length ? `<h2 class="jhead">Впереди и в работе</h2><ul class="list">${open.map(li).join('')}</ul>` : ''}
      ${done.length ? `<h2 class="jhead">Завершённые и отменённые</h2><ul class="list">${done.map(li).join('')}</ul>` : ''}
      ${!cars.length ? `<p>Наряд собирается по машине — сначала машина.</p><a class="btn" href="#/cars/new">Добавить машину</a>`
        : !jobs.length ? `<p class="muted">Наряд — что делать на эти выходные: пункты регламента машины на уровень недели цикла, сезонные, перенесённое с прошлого раза.</p>
          <a class="btn" href="#/jobs/new">Новый наряд</a>` : ''}
      <p class="muted" style="font-size:13px;margin-top:24px">Наряды видите только вы.</p>`;
  });
}

// ---------------------------------------------------------------- карточка
let flash = '';                       // строка «Собран: …» после сохранения — показать в карточке один раз
export function showJobCard($view, id, note = '') {
  if (!note && flash) { note = flash; flash = ''; }
  withBase($view, async b => {
    const j = b.jobs.find(x => x.id === +id);
    if (!j) { $view.innerHTML = `<a class="back" href="#/jobs">← Наряды</a><p>Такого наряда нет (удалён?).</p>`; return; }
    const r = await ctx.sb.from('job_items').select('*').eq('job_id', j.id);
    if (r.error) { $view.innerHTML = `<div class="notice"><h2>Пункты не загрузились</h2><p class="muted">${esc(r.error.message)}</p></div>`; return; }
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
    const marked = items.filter(i => i.status).length;
    const canBuild = open && !marked;
    const stale = j.built_at && (plan.level !== j.level || (plan.week ?? null) !== (j.cycle_week ?? null));

    const stages = new Map();
    for (const i of [...items].sort((a, b2) => a.stage.localeCompare(b2.stage, 'ru', { numeric: true }) || a.sort - b2.sort || a.id - b2.id)) {
      if (!stages.has(i.stage)) stages.set(i.stage, []);
      stages.get(i.stage).push(i);
    }
    const nM = items.filter(i => i.mandatory === 'обязательно').length, nO = items.length - nM, nC = srcIds.length;
    const facts = [
      ['Дата', `${wdDate(j.date)} · выходные ${wkendOf(j.date)}`],
      ['Наряд', j.level ? levelText(j.level, j.cycle_week) + (j.seasonal !== 'нет' ? ` + ${j.seasonal}` : '') : 'не собран'],
      ['Отсчёт', plan.cnt ? `${ruDate(plan.cnt.date)} · ${plan.cnt.reason}` : 'нет — график не начат'],
      ['Мойка кузова', j.wash_method_id ? ref.wm.get(j.wash_method_id) : '—'],
      ['Статус', j.status],
    ];

    $view.innerHTML = `
      <a class="back" href="#/jobs">← Наряды</a>
      <article class="card job">
        <div class="pcodebig">${esc(c.code)}</div>
        <h1>Наряд · ${esc(c.name)}</h1>
        <dl class="facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
        ${j.note ? `<h2>Заметка</h2><div class="text">${esc(j.note)}</div>` : ''}
        ${note ? `<div class="jnote">${esc(note)}</div>` : ''}
        ${stale ? `<div class="jwarn">Собран на ${esc(levelText(j.level, j.cycle_week))}, а по графику сейчас — ${esc(levelText(plan.level, plan.week))} (поменяли дату или отсчёты?).
          ${canBuild ? 'Пересоберите.' : marked ? 'Пересобрать нельзя: есть отметки.' : ''}</div>` : ''}
        ${!j.built_at && open ? `<div class="jwarn">Пункты не собраны.${plan.noStart ? ` График ${esc(c.code)} на эту дату не начат — поставьте «старт» в <a href="#/cars/${c.id}">карточке машины</a>.` : ''}</div>` : ''}
        <div class="err" id="j-err"></div>
        <div class="actions">
          ${canBuild ? `<button class="btn${j.built_at && !stale ? ' ghost' : ''}" type="button" id="j-build">${j.built_at ? 'Пересобрать' : 'Собрать'}</button>` : ''}
          <a class="btn ghost" href="#/jobs/${j.id}/edit">Править</a>
          <a class="btn ghost" href="#/sched/${c.id}">Регламент</a>
        </div>
        ${items.length ? `
          <h2>Пункты · ${items.length}</h2>
          <div class="legend">${MARK['обязательно']} обязательно ${nM} · ${MARK['по необходимости']} по необходимости ${nO} (← коды с листа осмотра)${nC ? ` · хвостов ${nC} («· с дд.мм» — откуда пришёл)` : ''}</div>
          ${[...stages].map(([st, list]) => `
            <div class="stage">${esc(st)}</div>
            <table class="sched one jitems"><tbody>${list.map(i => itemRow(i, from)).join('')}</tbody></table>`).join('')}`
          : j.built_at ? '<p class="empty">В наряде пунктов нет.</p>' : ''}
      </article>`;
    const $b = document.getElementById('j-build');
    if ($b) $b.onclick = async () => {
      $b.disabled = true; $b.textContent = 'Собираю…';
      const res = await build(j.id);
      if (res.error) { $b.disabled = false; $b.textContent = j.built_at ? 'Пересобрать' : 'Собрать'; document.getElementById('j-err').textContent = res.error; return; }
      showJobCard($view, j.id, res.text);
    };
    window.scrollTo(0, 0);
  });
}

function itemRow(i, from) {
  const lb = label(i);
  const codes = i.mandatory === 'по необходимости' && i.schedule_item_id ? ref.codes.get(i.schedule_item_id) || [] : [];
  const meta = [
    i.functions ? i.functions.split(', ').map(f => `<span class="code">${esc(f)}</span>`).join('') : '',
    codes.length ? `<span class="icodes" title="${esc(codes.map(c => c.code + ' — ' + c.meaning).join('; '))}">← ${codes.map(c => esc(c.code)).join(', ')}</span>` : '',
    i.carried_from_id ? `<span class="tag mine">· с ${from.has(i.carried_from_id) ? dm(from.get(i.carried_from_id)) : '?'}</span>` : '',
    i.status ? `<span class="tag">${esc(ITEM_ST[i.status])}</span>` : '',
  ].filter(Boolean).join(' ');
  return `<tr><td class="mk">${MARK[i.mandatory]}</td><td class="it">
    <div class="nm">${lb.zone ? `<span class="z">${esc(lb.zone)}</span>` : ''}${esc(lb.text)}</div>
    ${meta ? `<div class="meta">${meta}</div>` : ''}
    ${i.comment ? `<div class="sub">${esc(i.comment)}</div>` : ''}</td></tr>`;
}

// собрать: { text } или { error }
async function build(jobId) {
  const { data, error } = await ctx.sb.rpc('build_job', { p_job: jobId });
  if (error) {
    const m = error.message || String(error);
    return { error: /build_job|function .* does not exist|schema cache/i.test(m)
      ? 'В базе нет функции сборки — запустите 12_jobs.sql в SQL Editor.' : 'Не собрался: ' + m };
  }
  const parts = [`регламент ${data.regular}`, data.seasonal ? `${data.seasonal === 1 ? 'сезонный' : 'сезонных'} ${data.seasonal}` : '',
    data.carried ? `хвостов ${data.carried}${data.merged ? ` (к пунктам наряда — ${data.merged})` : ''}` : ''].filter(Boolean);
  return { text: `Собран: ${levelText(data.level, data.week)} — ${parts.join(', ')}.`, data };
}

// ---------------------------------------------------------------- новый / правка
let dirty = () => false;
export function jobsCanLeave() {
  if (!dirty()) return true;
  if (!confirm('Наряд не сохранён. Уйти и потерять правку?')) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

export function showJobEdit($view, id, carId = null) {
  withBase($view, async b => {
    const isNew = id == null;
    const j = isNew ? null : b.jobs.find(x => x.id === +id);
    if (!isNew && !j) { $view.innerHTML = `<a class="back" href="#/jobs">← Наряды</a><p>Такого наряда нет (удалён?).</p>`; return; }
    if (!b.cars.length) { $view.innerHTML = `<a class="back" href="#/jobs">← Наряды</a><p>Сначала машина.</p><a class="btn" href="#/cars/new">Добавить машину</a>`; return; }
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
    const closed = j && !STATUSES.includes(j.status);       // завершён — правка шагом 2
    const mine = new Map();                                // my_schedule по машине — для числа пунктов
    const loadMine = async cid => {
      if (mine.has(cid)) return mine.get(cid);
      const { data, error } = await ctx.sb.from('my_schedule').select('kind, enabled, mandatory_from, optional_from, seasonal_mandatory').eq('car_id', cid);
      const rows = error ? null : data;
      mine.set(cid, rows);
      return rows;
    };

    $view.innerHTML = `
      <a class="back" href="${back}">← ${isNew ? 'Наряды' : 'Наряд ' + esc(j.car.code) + ' · ' + esc(wdDate(j.date))}</a>
      <form class="pedit" id="jf" autocomplete="off">
        <div class="pcodebig">${isNew ? 'Новый наряд' : 'Наряд'}</div>
        <div class="two">
          <div><label for="j-car">Машина</label><select id="j-car" class="full"${isNew ? '' : ' disabled'}>${b.cars.map(c =>
            `<option value="${c.id}"${c.id === f.car_id ? ' selected' : ''}>${esc(c.code)} · ${esc(c.name)}</option>`).join('')}</select></div>
          <div><label for="j-date">Дата</label><input type="date" id="j-date" value="${esc(f.date)}" required></div>
        </div>
        <label for="j-season">Сезонный</label>
        <select id="j-season">${SEASONS.map(([v, t]) => `<option value="${v}"${v === f.seasonal ? ' selected' : ''}>${t}</option>`).join('')}</select>
        <div class="hint">Сезонный наряд — регламент месяца плюс весенние или осенние пункты.</div>
        <div class="jplan" id="j-plan"></div>
        <label for="j-wash">Мойка кузова</label>
        <select id="j-wash" class="full"><option value="">— решу по погоде и осмотру</option>${ref.wash.map(w =>
          `<option value="${w.id}"${w.id === +f.wash_method_id ? ' selected' : ''}>${esc(w.name)}</option>`).join('')}</select>
        <div class="hint">Всё после мойки — сам.</div>
        ${isNew ? '' : closed ? `<label>Статус</label><div>${esc(j.status)}</div>` : `<label for="j-status">Статус</label>
          <select id="j-status">${STATUSES.map(s => `<option${s === f.status ? ' selected' : ''}>${s}</option>`).join('')}</select>
          <div class="hint">«Завершён» — закрытием наряда, когда появятся отметки.</div>`}
        <label for="j-note">Заметка</label>
        <textarea id="j-note" rows="2" placeholder="важное с листа осмотра, где мою, что купить">${esc(f.note)}</textarea>
        <div class="actions">
          <button class="btn" type="submit" id="j-save">${isNew ? 'Создать и собрать' : 'Сохранить'}</button>
          <a class="btn ghost" href="${back}">Отмена</a>
          ${isNew ? '' : '<button class="btn ghost right danger" type="button" id="j-del">Удалить</button>'}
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
      const lines = [`Выходные ${wkendOf(f.date)}.`];
      if (p.noStart) lines.push(`<span class="cwarn">График ${esc(c.code)} на эту дату не начат — нечего собирать. Поставьте «старт» в <a href="#/cars/${c.id}">карточке машины</a> или выберите сезонный.</span>`);
      else {
        let t = `Наряд <b>${esc(levelText(p.level, p.week))}</b>`;
        if (f.seasonal !== 'нет' && (!p.weekObj || p.weekObj.level < 3)) t += ' <span class="muted">— сезонный = месяц</span>';
        else if (p.weekObj?.raised) t += ' <span class="muted">— по мин. уровню машины</span>';
        lines.push(t + (p.cnt ? ` (от отсчёта ${ruDate(p.cnt.date)}, ${esc(p.cnt.reason)})` : ' (графика нет — только сезонный)') + '.');
        const rows = await loadMine(c.id);
        if (my !== seq) return;
        if (rows) {
          const has = (v, l) => v != null && v > 0 && v <= l;          // null <= 1 в JS — истина; пусто = «нет»
          const reg = rows.filter(r => r.kind === 'регулярный' && r.enabled && (has(r.mandatory_from, p.level) || has(r.optional_from, p.level)));
          const m = reg.filter(r => has(r.mandatory_from, p.level)).length;
          let s = `Пунктов регламента — ${reg.length}: ${MARK['обязательно']} ${m}, ${MARK['по необходимости']} ${reg.length - m}`;
          if (f.seasonal !== 'нет') s += `; ${f.seasonal} — ${rows.filter(r => r.kind === f.seasonal && r.enabled).length}`;
          lines.push(s + '; плюс перенесённое с прошлых нарядов.');
        }
      }
      const d = dupe();
      if (d.length) lines.push(`<span class="cwarn">На эти выходные у ${esc(c.code)} уже есть наряд: ${d.map(x => `<a href="#/jobs/${x.id}">${esc(wdDate(x.date))}</a>`).join(', ')}.</span>`);
      if (!isNew && j.built_at && (f.date !== j.date || f.seasonal !== j.seasonal)) lines.push(marked
        ? `<span class="cwarn">В наряде есть отметки — пункты останутся как собраны (${esc(levelText(j.level, j.cycle_week))}).</span>`
        : 'После сохранения пункты пересоберутся.');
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
      if (!f.date) { $err.textContent = 'Нет даты.'; return; }
      const c = b.car.get(+f.car_id);
      const p = planFor(c, f.date, f.seasonal, b.cycle);
      if (isNew && p.noStart) { $err.textContent = `График ${c.code} на ${ruDate(f.date)} не начат — нечего собирать.`; return; }
      if (!isNew && !dirty()) { location.hash = back; return; }
      $b.disabled = true; $b.textContent = 'Сохраняю…'; $err.textContent = '';
      const row = { date: f.date, seasonal: f.seasonal, wash_method_id: f.wash_method_id || null, note: f.note.trim() || null };
      if (!isNew && !closed) row.status = f.status;
      let jobId = j?.id;
      if (isNew) {
        const { data, error } = await ctx.sb.from('jobs').insert({ car_id: c.id, ...row }).select('id').single();
        if (error) { $b.disabled = false; $b.textContent = 'Создать и собрать'; $err.textContent = 'Не сохранилось: ' + error.message; return; }
        jobId = data.id;
      } else {
        const { error } = await ctx.sb.from('jobs').update(row).eq('id', jobId);
        if (error) { $b.disabled = false; $b.textContent = 'Сохранить'; $err.textContent = 'Не сохранилось: ' + error.message; return; }
      }
      dirty = () => false;
      // собрать: новый — всегда; правка — если сменились дата / сезон, отметок нет и наряд открыт
      const rebuild = isNew || (j.built_at && !marked && (f.date !== j.date || f.seasonal !== j.seasonal)
        && STATUSES.slice(0, 2).includes(row.status ?? j.status));
      let msg = '';
      if (rebuild) {
        const res = await build(jobId);
        msg = res.error ? (isNew ? 'Наряд создан, но ' : 'Сохранено, но ') + res.error[0].toLowerCase() + res.error.slice(1) : res.text;
      }
      flash = msg;
      ctx.go('#/jobs/' + jobId);
    };

    const del = $('j-del');
    if (del) del.onclick = async () => {
      const tailsOut = await ctx.sb.from('job_items').select('id', { count: 'exact', head: true }).eq('job_id', j.id).eq('carried_on', true);
      const lines = [`Удалить наряд ${j.car.code} · ${wdDate(j.date)}?`];
      if (j.st.n) lines.push(`Вместе с ним — пункты (${j.st.n})${marked ? `, из них с отметками ${marked}` : ''}.`);
      if (j.st.carried) lines.push(`Пришедшие в него хвосты (${j.st.carried}) освободятся и уйдут в следующий собранный наряд.`);
      if (tailsOut.count) lines.push(`Его переносы, уже забранные другим нарядом (${tailsOut.count}), там останутся.`);
      if (!confirm(lines.join('\n'))) return;
      del.disabled = true;
      const { error } = await ctx.sb.from('jobs').delete().eq('id', j.id);
      if (error) { del.disabled = false; $('j-err').textContent = 'Не удалилось: ' + error.message; return; }
      dirty = () => false;
      ctx.go('#/jobs');
    };
    window.scrollTo(0, 0);
  });
}
