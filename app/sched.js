// WWDC · регламент (sched.js, 0.8): мой регламент по машине — только чтение, печать A4.
// Общие пункты — schedule_items (+ функции, способы мойки, коды осмотра); мой регламент по машине —
// представление базы my_schedule (поправка машины → поправка человека → общее; «новое» само не включается).
// Неделя цикла и уровень наряда — как в AppSheet: от последнего отсчёта машины (старт / весна / осень / вручную);
// неделя 2 → «Раз в 2 недели», последняя неделя цикла → «Раз в месяц», остальные → «Еженедельно»;
// не ниже мин. уровня машины. Уровни накопительные: пункт «обязательно с 2 недель» есть и в месячном наряде.
// 0.9: «Править набор» — у каждой машины свой набор поверх эталона (уровни по умолчанию общих пунктов):
// галочка «в наборе», ☐ с / ◯ с уровня (◯ раньше ☐), весна/осень — ☐ или ◯. Хранится поправкой машины
// (schedule_overrides с car_id); совпало с эталоном — поправка удаляется. 0 в поправке — «нет» (10_schedule_none.sql).
// 0.10: отсчёты (старт / весна / осень / вручную) — в карточке машины (cars.js); здесь ссылка.
// 0.10.1: неделя цикла — по выходным (пт, сб, вс; решено 18.12): неделя вт–пн, отсчёт с пятницы по понедельник
// относится к одним выходным, следующая неделя — следующие выходные, как бы ни сдвинулся день.
// 0.11: «Общий перечень» (items.js) — правка общих пунктов владельцем и модераторами; ссылка внизу регламента.
// 0.55: пункты не для этого типа кузова (schedule_items.for_vehicle) отсеивает my_schedule (46_for_vehicle.sql).
import { t, rz, rp, ra, rs, rm, rw, ri, txh } from './i18n.js';   // 0.47; 0.51 — справочники

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const norm = s => String(s ?? '').toLowerCase().replace(/ё/g, 'е');
const DAY = 86400000;
const iso = d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const atNoon = s => new Date(s + 'T12:00:00');                      // дата без часового пояса
const dm = d => d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
const ruDate = d => (typeof d === 'string' ? atNoon(d) : d).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });

export const LEVEL_NAME = { 1: 'Еженедельно', 2: 'Раз в 2 недели', 3: 'Раз в месяц' };
const LEVEL_SHORT = { 1: 'Неделя', 2: '2 недели', 3: 'Месяц' };
const FN_ORDER = ['RW','WW','DA','QDE','QDI','GL','CL','APC','PW','DEC','PREP','CLN','DRS','PROT','POL','MF','ODR'];
const fnIdx = f => { const i = FN_ORDER.indexOf(f); return i < 0 ? 99 : i; };
const KINDS = [['', 'регулярный', 'Регулярный'], ['spring', 'весна', 'Весна'], ['autumn', 'осень', 'Осень']];

const ctx = { sb: null, all: null, role: '', go: h => { location.hash = h; } };
export function setSchedCtx(c) { Object.assign(ctx, c); }

let common = null;                    // общие пункты — один раз за вход
let view = { level: 0, off: false };  // фильтр уровня (0 — все), показывать выключенные
export function schedReset() { common = null; last = null; view = { level: 0, off: false }; }

// ---------------------------------------------------------------- данные
async function loadCommon() {
  const all = ctx.all;
  const [items, fns, meths, codes, parts, acts, zones, mats, insp, wm] = await Promise.all([
    all('schedule_items'), all('schedule_item_functions'), all('schedule_item_methods'), all('schedule_item_codes'),
    all('parts', 'id, name'), all('actions', 'id, name'), all('zones', 'id, name'), all('materials', 'id, name'),
    all('inspection_codes', 'code, meaning'), all('wash_methods', 'id, name')
  ]);
  const by = rows => new Map(rows.map(r => [r.id, r]));
  const P = by(parts), A = by(acts), Z = by(zones), M = by(mats), W = by(wm);
  const I = new Map(insp.map(c => [c.code, c.meaning]));
  const map = new Map(items.map(i => [i.id, Object.assign(i, {
    zone: Z.get(i.zone_id)?.name || '', part: P.get(i.part_id)?.name || '', action: A.get(i.action_id)?.name || '',
    only: M.get(i.only_material_id)?.name || '', fns: [], methods: [], codes: [] })]));
  for (const f of fns) map.get(f.item_id)?.fns.push(f.function_code);
  for (const m of meths) { const w = W.get(m.wash_method_id); if (w) map.get(m.item_id)?.methods.push(w); }
  for (const c of codes) map.get(c.item_id)?.codes.push({ code: c.code, meaning: I.get(c.code) || '' });
  for (const i of map.values()) {          // способы — по порядку справочника (сам → сервис)
    i.fns.sort((a, b) => fnIdx(a) - fnIdx(b)); i.methods = i.methods.sort((a, b) => a.id - b.id).map(w => w.name);
  }
  common = map;
  return map;
}

async function loadMine(carId) {
  const sb = ctx.sb;
  const [cars, counters, settings, mine] = await Promise.all([
    sb.from('cars').select('id, code, name, min_level, body_type').order('code'),
    sb.from('counters').select('car_id, date, reason').order('date', { ascending: false }).order('id', { ascending: false }),
    sb.from('member_settings').select('cycle_weeks, schedule_since').maybeSingle(),
    carId ? sb.from('my_schedule').select('*').eq('car_id', carId) : Promise.resolve({ data: [] }),
  ]);
  for (const r of [cars, counters, settings, mine]) if (r.error) throw new Error(r.error.message);
  const list = cars.data.sort((a, b) => a.code.localeCompare(b.code, 'ru', { numeric: true }));
  for (const c of list) c.counter = counters.data.find(n => n.car_id === c.id) || null;   // последний
  return { cars: list, cycle: settings.data?.cycle_weeks || 4, since: settings.data?.schedule_since || null, mine: mine.data };
}

// ---------------------------------------------------------------- цикл
// Неделя цикла на сегодня от последнего отсчёта; уровень недели — как в AppSheet (при цикле 4: 1, 2, 1, 3).
export const weekLevel = (w, cycle) => w === cycle ? 3 : w % 2 === 0 ? 2 : 1;

// неделя цикла — вторник…понедельник; её выходные — пт, сб, вс. Отсчёт привязывается к своей неделе.
const weekStart = d => new Date(d.getTime() - ((d.getDay() + 5) % 7) * DAY);   // вторник на этой неделе или раньше
export const wkend = w => {                                                     // «18–20.12» (пт–вс)
  const f = new Date(w.from.getTime() + 3 * DAY), s = new Date(w.from.getTime() + 5 * DAY);
  return (f.getMonth() === s.getMonth() ? String(f.getDate()).padStart(2, '0') : dm(f)) + '–' + dm(s);
};

export function cycleNow(counter, cycle, minLevel, today = new Date()) {
  if (!counter) return null;
  const start = weekStart(atNoon(counter.date));
  const days = Math.round((weekStart(atNoon(iso(today))) - start) / DAY);
  if (days < 0) return { future: true, start };
  const n = Math.floor(days / 7);
  const cycleStart = new Date(start.getTime() + Math.floor(n / cycle) * cycle * 7 * DAY);
  const weeks = [];
  for (let w = 1; w <= cycle; w++) {
    const from = new Date(cycleStart.getTime() + (w - 1) * 7 * DAY);
    const lv = weekLevel(w, cycle);
    weeks.push({ w, from, to: new Date(from.getTime() + 6 * DAY), level: Math.max(lv, minLevel), raised: minLevel > lv });
  }
  const week = n % cycle + 1;
  return { start, week, weeks, now: weeks[week - 1], cycleNo: Math.floor(n / cycle) + 1 };
}

// что пункт в наряде уровня L: 'о' — обязательно, 'н' — по необходимости, '' — нет
const at = (r, L) => r.mandatory_from && r.mandatory_from <= L ? 'о' : r.optional_from && r.optional_from <= L ? 'н' : '';
// знаки рисуются CSS: в Inter нет ◯, запасной шрифт даёт его вдвое крупнее ☐
const MARK = { get 'о'() { return `<i class="mk-m" title="${t('обязательно')}"></i>`; }, get 'н'() { return `<i class="mk-o" title="${t('по необходимости')}"></i>`; }, '': '' };

// подпись пункта: «Колёса · диски — очистить»; зону не повторять («кузов», «весь салон», «проёмы»)
export function label(i) {
  const z = norm(i.zone), p = norm(i.part);
  // 0.51: решение «повторять ли зону» — по-русски, вывод — на языке экрана
  const zone = !i.zone || !i.part || p.includes(z) || z.includes(p) ? '' : rz(i.zone) + ' · ';
  return { zone, text: (i.part ? rp(i.part) : rz(i.zone)) + ' — ' + ra(i.action) };
}

// ---------------------------------------------------------------- страница
let last = null;                      // последняя загрузка: фильтр и галочка перерисовывают без запроса

export async function showSched($view, carId, kindKey = '', keep = false) {
  if (keep && last && last.carId === carId) return render($view, carId, kindKey, last.data);
  $view.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  if (!carId) { try { carId = +sessionStorage.getItem('wwdc.sched.car') || null; } catch {} }
  let data;
  try {
    if (!common) await loadCommon();
    data = await loadMine(carId);
    if (!data.cars.length) {
      $view.innerHTML = `<div class="tools"><div class="count"><span>${t('Регламент')}</span></div></div>
        <p>${t('Регламент собирается по машине: у каждой своё начало цикла и мин. уровень.')}</p>
        <a class="btn" href="#/cars/new">${t('Добавить машину')}</a>`;
      return;
    }
    if (!data.cars.some(c => c.id === carId)) {
      carId = data.cars[0].id;
      data = await loadMine(carId);
    }
  } catch (e) {
    $view.innerHTML = `<div class="notice"><h2>${t('Регламент не загрузился')}</h2><p class="muted">${esc(e.message)}</p></div>`;
    return;
  }
  try { sessionStorage.setItem('wwdc.sched.car', carId); } catch {}
  last = { carId, data };
  render($view, carId, kindKey, data);
}

function render($view, carId, kindKey, data) {
  const car = data.cars.find(c => c.id === carId);
  const kind = KINDS.find(k => k[0] === kindKey) || KINDS[0];
  const cyc = cycleNow(car.counter, data.cycle, car.min_level);

  // мой регламент этой машины + общие подробности
  const rows = data.mine.map(r => {
    const i = common.get(r.item_id);
    return i ? { ...r, i, own: r.mandatory_from !== i.mandatory_from || r.optional_from !== i.optional_from
                               || r.seasonal_mandatory !== i.seasonal_mandatory } : null;
  }).filter(Boolean);
  const ofKind = rows.filter(r => r.kind === kind[1]);
  const fresh = ofKind.filter(r => r.is_new);
  const off = ofKind.filter(r => !r.enabled && !r.is_new);
  const shown = ofKind.filter(r => r.enabled || (view.off && !r.is_new));
  const isReg = kind[1] === 'регулярный';
  const L = isReg ? view.level : 0;
  const inList = shown.filter(r => !L || !r.enabled || at(r, L));
  const nowLv = cyc?.now?.level;

  // этапы — по порядку номера в названии («2. Мойка»), внутри — sort, код
  const stages = new Map();
  for (const r of [...inList].sort((a, b) => a.stage.localeCompare(b.stage, 'ru', { numeric: true }) || a.sort - b.sort || a.code.localeCompare(b.code))) {
    if (!stages.has(r.stage)) stages.set(r.stage, []);
    stages.get(r.stage).push(r);
  }
  const counts = isReg ? [1, 2, 3].map(l => ofKind.filter(r => r.enabled && at(r, l)).length) : null;
  const seasonCount = !isReg ? { m: shown.filter(r => r.enabled && r.seasonal_mandatory).length, o: shown.filter(r => r.enabled && !r.seasonal_mandatory).length } : null;

  $view.innerHTML = `
    <div class="tools sched-tools">
      <div class="carpick">${data.cars.map(c => `<a class="code${c.id === carId ? ' on' : ''}" href="#/sched/${c.id}${kind[0] ? '/' + kind[0] : ''}" title="${esc(c.name)}">${esc(c.code)}</a>`).join('')}
        <span class="carname">${esc(car.name)}</span></div>
      <div class="kinds">${KINDS.map(k => `<a class="kind${k === kind ? ' on' : ''}" href="#/sched/${carId}${k[0] ? '/' + k[0] : ''}">${t(k[2])} · ${rows.filter(r => r.kind === k[1] && r.enabled).length}</a>`).join('')}</div>
      ${isReg ? `<div class="codes levels" id="lv">
        <button type="button" class="code toggle${!L ? ' on' : ''}" data-l="0">${t('все')}</button>
        ${[1, 2, 3].map(l => `<button type="button" class="code toggle${L === l ? ' on' : ''}" data-l="${l}">${t(LEVEL_SHORT[l])} · ${counts[l - 1]}${l === nowLv ? ' ←' : ''}</button>`).join('')}
      </div>` : ''}
    </div>
    <div class="schedhead print-only">
      <h1>WWDC · ${t('Регламент')} · ${esc(car.code)} ${esc(car.name)}</h1>
      <div>${isReg ? (L ? t('Наряд «{lv}» — что входит', { lv: t(LEVEL_NAME[L]) }) : t('Регулярный: неделя → 2 недели → месяц, уровни накопительные'))
                   : t('{k} — сезонный наряд', { k: t(kind[2]) })}</div>
    </div>
    ${isReg ? cycleHtml(car, cyc, data.cycle) : ''}
    <div class="legend">${MARK['о']} ${t('обязательно')} · ${MARK['н']} ${t('по необходимости')}${isReg ? ' · ' + t('уровни накопительные: месяц включает 2 недели и неделю') : ''}</div>
    ${stages.size ? [...stages].map(([st, list]) => `
      <div class="stage">${esc(rs(st))}</div>
      <table class="sched${isReg && !L ? '' : ' one'}">
        ${isReg && !L ? `<thead><tr><th>${t('Пункт')}</th>${[1, 2, 3].map(l => `<th class="lv${l === nowLv ? ' now' : ''}">${t(['Нед', '2 нед', 'Мес'][l - 1])}</th>`).join('')}</tr></thead>` : ''}
        <tbody>${list.map(r => rowHtml(r, isReg, L, nowLv)).join('')}</tbody>
      </table>`).join('') : `<p class="empty">${ofKind.length ? t('В этом наряде пунктов нет.') : t('Пунктов нет.')}</p>`}
    ${!isReg && seasonCount ? `<p class="muted small">${t('Обязательных {m}, по необходимости {o}.', seasonCount)}</p>` : ''}
    <div class="no-print schedmore">
      ${off.length ? `<label class="check"><input type="checkbox" id="showoff"${view.off ? ' checked' : ''}> ${t('показать выключенные у меня ({n})', { n: off.length })}</label>` : ''}
      ${fresh.length ? `<h2>${t('Новое в общем перечне — можно добавить ({n})', { n: fresh.length })}</h2>
        <ul class="eq">${fresh.map(r => { const lb = label(r.i); return `<li><span class="pcode">${esc(r.code)}</span>${esc(lb.zone + lb.text)}${r.i.fns.length ? ' · ' + r.i.fns.map(esc).join(', ') : ''}${r.i.note ? ` <span class="muted">— ${txh(r.i, 'note', esc, true)}</span>` : ''}</li>`; }).join('')}</ul>
        <div class="muted small">${t('Новые пункты сами не включаются. Добавить — в «Править набор».')}</div>` : ''}
      <div class="actions"><button class="btn ghost" type="button" id="sprint">${t('Печать A4')}</button>
        <a class="btn ghost" href="#/sched/${carId}${kind[0] ? '/' + kind[0] : ''}/edit">${t('Править набор')}</a>
        ${ctx.role === 'владелец' || ctx.role === 'модератор' ? `<a class="btn ghost" href="#/items${kind[0] ? '/' + kind[0] : ''}">${t('Общий перечень')}</a>` : `<a class="btn ghost" href="#/items/propose">${t('Предложить пункт')}</a>`}</div>
    </div>
    <div class="printfoot">${t('WWDC · регламент {c} · {k} · напечатано {d}', { c: esc(car.code), k: isReg ? (L ? t(LEVEL_NAME[L]) : t('регулярный')) : t(kind[2]).toLowerCase(), d: ruDate(new Date()) })}</div>`;

  const lv = document.getElementById('lv');
  if (lv) lv.onclick = ev => { const b = ev.target.closest('button'); if (!b) return; view.level = +b.dataset.l; showSched($view, carId, kindKey, true); };
  const so = document.getElementById('showoff');
  if (so) so.onchange = () => { view.off = so.checked; showSched($view, carId, kindKey, true); };
  // WWDC_<сегодня>_Регламент_508 (весна / осень — _Весна / _Осень)
  window.wwdcPrintName = window.wwdcPrintFile?.(`${t('Регламент')}_${car.code}${isReg ? '' : '_' + t(kind[2])}`);
  document.getElementById('sprint').onclick = () => window.print();
  window.scrollTo(0, 0);
}

function cycleHtml(car, cyc, cycle) {
  if (!car.counter) return `<div class="cycle">${t('<b>График не начат.</b> Поставить «старт» — в <a href="{h}">машине</a>.', { h: '#/cars/' + car.id })}</div>`;
  if (cyc.future) return `<div class="cycle">${t('Отсчёт {d} ({r}) ещё не наступил.', { d: ruDate(car.counter.date), r: esc(t(car.counter.reason)) })}</div>`;
  const n = cyc.now;
  return `<div class="cycle">
    <div>${t('Цикл {c} нед. от <b>{d}</b> ({r}; <a class="no-print" href="{h}">отсчёты</a>). Сейчас — неделя {w} (выходные {we}): наряд <b>«{lv}»</b>', { c: cycle, d: ruDate(car.counter.date), r: esc(t(car.counter.reason)), h: '#/cars/' + car.id, w: cyc.week, we: wkend(n), lv: t(LEVEL_NAME[n.level]) })}${n.raised ? ` <span class="muted">${t('— по мин. уровню машины')}</span>` : ''}.</div>
    <div class="weeks">${cyc.weeks.map(w => `<span class="wk${w.w === cyc.week ? ' now' : ''}">
      <span class="wn">${w.w}</span> ${wkend(w)} · ${t(LEVEL_SHORT[w.level])}</span>`).join('')}</div>
  </div>`;
}

function rowHtml(r, isReg, L, nowLv) {
  const i = r.i, lb = label(i);
  const meta = [
    i.fns.length ? i.fns.map(f => `<span class="code">${esc(f)}</span>`).join('') : '',
    i.only ? `<span class="tag">${t('только {m}', { m: esc(rm(i.only)) })}</span>` : '',
    i.codes.length ? `<span class="icodes" title="${esc(i.codes.map(c => c.code + ' — ' + ri(c.code, c.meaning)).join('; '))}">← ${i.codes.map(c => esc(c.code)).join(', ')}</span>` : '',
    !r.enabled ? `<span class="tag">${t('выключен у меня')}</span>` : '',
    r.own ? `<span class="tag mine">${t('не как в эталоне')}</span>` : '',
  ].filter(Boolean).join(' ');
  const sub = [
    i.methods.length ? esc(t('способ: {m}', { m: i.methods.map(rw).join(', ') })) : '',
    txh(i, 'note', esc, true),                        // 0.52: примечание — по-английски, если есть
  ].filter(Boolean).join(' · ');
  const cell = `<td class="it">
      <div class="nm">${lb.zone ? `<span class="z">${esc(lb.zone)}</span>` : ''}${esc(lb.text)}</div>
      ${meta ? `<div class="meta">${meta}</div>` : ''}
      ${sub ? `<div class="sub">${sub}</div>` : ''}
      ${r.my_note ? `<div class="sub mine">${t('моё: {n}', { n: esc(r.my_note) })}</div>` : ''}
    </td>`;
  if (!isReg) return `<tr class="${r.enabled ? '' : 'off'}"><td class="mk">${MARK[r.seasonal_mandatory ? 'о' : 'н']}</td>${cell}</tr>`;
  if (L) return `<tr class="${r.enabled ? '' : 'off'}"><td class="mk">${MARK[at(r, L)] || '·'}</td>${cell}</tr>`;
  return `<tr class="${r.enabled ? '' : 'off'}">${cell}${[1, 2, 3].map(l => `<td class="lv${l === nowLv ? ' now' : ''}">${MARK[at(r, l)]}</td>`).join('')}</tr>`;
}

// ---------------------------------------------------------------- правка набора машины (0.9)
// Состояние пункта: регулярный — { in, m, o } (уровни 1–3, 0 — нет), сезонный — { in, s } (☐ / ◯).
// База (без поправки машины) = поправка человека, если есть, иначе эталон; «новое» в базе не входит.
// Сохраняются только изменённые пункты: поправка машины удаляется и, если итог ≠ базе, пишется заново.
let dirty = () => false;
export function schedCanLeave() {
  if (!dirty()) return true;
  if (!confirm(t('Набор не сохранён. Уйти и потерять правку?'))) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

const LV3 = [[0, '—'], [1, 'Нед'], [2, '2 нед'], [3, 'Мес']];
const isReg = i => i.kind === 'регулярный';
const same = (a, b, reg) => a.in === b.in && (!a.in || (reg ? a.m === b.m && a.o === b.o : a.s === b.s));
const lvTxt = l => t({ 1: 'нед', 2: '2 нед', 3: 'мес' }[l]);
function stdText(st, reg) {
  if (reg) return [st.m ? t('☐ с {l}', { l: lvTxt(st.m) }) : '', st.o ? t('◯ с {l}', { l: lvTxt(st.o) }) : ''].filter(Boolean).join(' · ') || t('без уровня');
  return st.s ? '☐' : '◯';
}

export async function showSchedEdit($view, carId, kindKey = '') {
  $view.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  let data, own;
  try {
    if (!common) await loadCommon();
    data = await loadMine(carId);
    const r = await ctx.sb.from('schedule_overrides').select('item_id, car_id, enabled, mandatory_from, optional_from, seasonal_mandatory');
    if (r.error) throw new Error(r.error.message);
    own = r.data;
  } catch (e) {
    $view.innerHTML = `<div class="notice"><h2>${t('Набор не загрузился')}</h2><p class="muted">${esc(e.message)}</p></div>`;
    return;
  }
  const car = data.cars.find(c => c.id === carId);
  if (!car) { $view.innerHTML = `<a class="back" href="#/sched">← ${t('Регламент')}</a><p>${t('Такой машины нет (удалена?).')}</p>`; return; }
  const since = data.since ? new Date(data.since) : null;
  const person = new Map(own.filter(o => o.car_id == null).map(o => [o.item_id, o]));
  const lv = v => v == null ? null : +v;

  // пункты: эталон, база, как сейчас, правка
  const items = [];
  for (const r of data.mine) {
    const i = common.get(r.item_id); if (!i) continue;
    const reg = isReg(i), op = person.get(i.id);
    const std = { in: !(since && new Date(i.added_at) > since), m: i.mandatory_from || 0, o: i.optional_from || 0, s: !!i.seasonal_mandatory };
    const base = {
      in: op?.enabled ?? std.in,
      m: lv(op?.mandatory_from) ?? std.m, o: lv(op?.optional_from) ?? std.o, s: op?.seasonal_mandatory ?? std.s };
    const now = { in: !!r.enabled, m: r.mandatory_from || 0, o: r.optional_from || 0, s: !!r.seasonal_mandatory };
    items.push({ i, reg, isNew: r.is_new, std, base, now, f: { ...now } });
  }
  const byId = new Map(items.map(x => [x.i.id, x]));
  const changed = () => items.filter(x => !same(x.f, x.now, x.reg));
  dirty = () => changed().length > 0;

  let kind = KINDS.find(k => k[0] === kindKey) || KINDS[0];
  let show = 'all';
  const FILTERS = [['all', 'все'], ['in', 'в наборе'], ['out', 'не в наборе'], ['diff', 'не как в эталоне'], ['new', 'новое']];   // подписи — через t() при выводе
  const back = `#/sched/${carId}${kind[0] ? '/' + kind[0] : ''}`;

  $view.innerHTML = `
    <a class="back" href="${back}">← ${t('Регламент')} ${esc(car.code)}</a>
    <div class="sedit">
      <h1 class="setitle">${t('Набор пунктов')} · ${esc(car.code)} <span class="muted">${esc(car.name)}</span></h1>
      <div class="hint">${t('Отметь, что входит в регламент этой машины, и с какого уровня: {m} — обязательно, {o} — по состоянию, загрязнению.', { m: MARK['о'], o: MARK['н'] })}
        ${t('Уровни накопительные: месяц включает 2 недели и неделю. {o} может стоять раньше {m} — что не понадобилось или не сделано по необходимости, дальше становится обязательным.', { m: MARK['о'], o: MARK['н'] })}
        ${t('<b class="stdmark">Жирным с чертой</b> — эталон (общий стандарт); выбирать можно всё.')}${car.min_level > 1 ? ' ' + t('У машины регулярность «{lv}» — пункты более частых уровней войдут в её наряды.', { lv: t(LEVEL_NAME[car.min_level]) }) : ''}${car.body_type === 'мотоцикл' ? ' ' + t('Пункты «автомобиль» у мотоцикла не показаны.') : ''}</div>
      <div class="kinds" id="se-k"></div>
      <div class="codes" id="se-f"></div>
      <div id="se-list"></div>
      <div class="sebar">
        <button class="btn" type="button" id="se-save">${t('Сохранить')}</button>
        <a class="btn ghost" href="${back}">${t('Отмена')}</a>
        <span class="muted small" id="se-n"></span>
        <button class="link right" type="button" id="se-std">${t('весь набор — к эталону')}</button>
      </div>
      <div class="err" id="se-err"></div>
    </div>`;
  const $ = id => document.getElementById(id);

  function vis(x) {
    if (x.i.kind !== kind[1]) return false;
    if (show === 'in') return x.f.in;
    if (show === 'out') return !x.f.in;
    if (show === 'diff') return !same(x.f, x.std, x.reg) || (x.isNew && x.f.in);
    if (show === 'new') return x.isNew;
    return true;
  }
  const seg = (x, key) => `<span class="seg" data-k="${key}">${LV3.map(([v, lt]) => {
      const off = key === 'o' && v && x.f.m && v >= x.f.m;           // ◯ не позже ☐
      return `<button type="button" data-v="${v}" class="${x.f[key] === v ? 'on' : ''}${x.std[key] === v ? ' std' : ''}"${off ? ' disabled' : ''}>${t(lt)}</button>`;
    }).join('')}</span>`;

  function rowHtml(x) {
    const i = x.i, lb = label(i), f = x.f;
    const diff = f.in && !same(f, x.std, x.reg);
    const empty = x.reg && f.in && !f.m && !f.o;
    const tags = [
      i.fns.map(c => `<span class="code">${esc(c)}</span>`).join(''),
      i.only ? `<span class="tag">${t('только {m}', { m: esc(rm(i.only)) })}</span>` : '',
      x.isNew ? `<span class="tag mine">${t('новое')}</span>` : '',
      diff ? `<span class="tag mine">${t('не как в эталоне')}</span>` : '',
    ].filter(Boolean).join(' ');
    return `<div class="erow${f.in ? ' on' : ''}${empty ? ' bad' : ''}" data-id="${i.id}">
      <label class="echk"><input type="checkbox"${f.in ? ' checked' : ''}>
        <span class="nm">${lb.zone ? `<span class="z">${esc(lb.zone)}</span>` : ''}${esc(lb.text)}</span></label>
      ${tags ? `<div class="meta">${tags}</div>` : ''}
      ${f.in ? (x.reg
        ? `<div class="lvls"><span class="lvl">${MARK['о']} ${t('с')} ${seg(x, 'm')}</span><span class="lvl">${MARK['н']} ${t('с')} ${seg(x, 'o')}</span>
            ${diff ? `<button type="button" class="link" data-reset>${t('к эталону')}</button>` : ''}</div>
            ${empty ? `<div class="err small">${t('Нужен хотя бы один уровень — или сними галочку.')}</div>` : ''}`
        : `<div class="lvls"><span class="seg" data-k="s"><button type="button" data-v="1" class="${f.s ? 'on' : ''}${x.std.s ? ' std' : ''}">${MARK['о']} ${t('обязательно')}</button><button type="button" data-v="0" class="${!f.s ? 'on' : ''}${!x.std.s ? ' std' : ''}">${MARK['н']} ${t('по состоянию')}</button></span>
            ${diff ? `<button type="button" class="link" data-reset>${t('к эталону')}</button>` : ''}</div>`)
        : `<div class="sub">${t('эталон: {s}', { s: esc(stdText(x.std, x.reg)) })}${x.isNew ? ' · ' + t('в общем перечне новый, сам не включается') : ''}</div>`}
    </div>`;
  }

  function draw() {
    $('se-k').innerHTML = KINDS.map(k => `<a href="#" class="kind${k === kind ? ' on' : ''}" data-k="${k[0]}">${t(k[2])} · ${items.filter(x => x.i.kind === k[1] && x.f.in).length}</a>`).join('');
    $('se-f').innerHTML = FILTERS.map(([k, ft]) => {
      const n = items.filter(x => { const s0 = show; show = k; const v = vis(x); show = s0; return v; }).length;
      return `<button type="button" class="code toggle${show === k ? ' on' : ''}" data-f="${k}">${t(ft)} · ${n}</button>`;
    }).join('');
    const list = items.filter(vis).sort((a, b) => a.i.stage.localeCompare(b.i.stage, 'ru', { numeric: true }) || a.i.sort - b.i.sort || a.i.code.localeCompare(b.i.code));
    const stages = new Map();
    for (const x of list) { if (!stages.has(x.i.stage)) stages.set(x.i.stage, []); stages.get(x.i.stage).push(x); }
    $('se-list').innerHTML = stages.size ? [...stages].map(([st, xs]) => `<div class="stage">${esc(rs(st))}</div>${xs.map(rowHtml).join('')}`).join('')
      : `<p class="empty">${t('Здесь пусто.')}</p>`;
    const n = changed().length;
    $('se-n').textContent = n ? t('изменено пунктов: {n}', { n }) : '';
  }

  $('se-k').onclick = e => { const a = e.target.closest('a[data-k]'); if (!a) return; e.preventDefault(); kind = KINDS.find(k => k[0] === a.dataset.k); draw(); };
  $('se-f').onclick = e => { const b = e.target.closest('button[data-f]'); if (!b) return; show = b.dataset.f; draw(); };
  $('se-list').onclick = e => {
    const row = e.target.closest('.erow'); if (!row) return;
    const x = byId.get(+row.dataset.id), f = x.f;
    if (e.target.matches('input[type=checkbox]')) {
      f.in = e.target.checked;
      if (f.in && x.reg && !f.m && !f.o) { f.m = x.std.m; f.o = x.std.o; if (!f.m && !f.o) f.m = Math.max(1, car.min_level); }
      return draw();
    }
    if (e.target.closest('[data-reset]')) { Object.assign(f, x.std, { in: true }); return draw(); }
    const b = e.target.closest('.seg button'); if (!b || b.disabled) return;
    const k = b.closest('.seg').dataset.k, v = +b.dataset.v;
    if (k === 's') f.s = v === 1;
    else { f[k] = v; if (k === 'm' && v && f.o >= v) f.o = 0; }
    draw();
  };
  $('se-std').onclick = () => {
    if (!confirm(t('Вернуть весь набор этой машины к эталону? Все отличия (и добавленные новые пункты) пропадут после «Сохранить».'))) return;
    for (const x of items) x.f = { ...x.base };
    draw();
  };

  $('se-save').onclick = async () => {
    const $err = $('se-err'), $b = $('se-save');
    const bad = items.filter(x => x.reg && x.f.in && !x.f.m && !x.f.o);
    if (bad.length) { $err.textContent = t('Без уровня: {c} — поставь ☐ или ◯, или сними галочку.', { c: bad.map(x => x.i.code).join(', ') }); return; }
    const ch = changed();
    if (!ch.length) { location.hash = back; return; }
    $b.disabled = true; $b.textContent = t('Сохраняю…'); $err.textContent = '';
    const rows = ch.filter(x => !same(x.f, x.base, x.reg)).map(x => x.f.in
      ? (x.reg ? { car_id: carId, item_id: x.i.id, enabled: true, mandatory_from: x.f.m, optional_from: x.f.m && x.f.o >= x.f.m ? 0 : x.f.o }
               : { car_id: carId, item_id: x.i.id, enabled: true, seasonal_mandatory: x.f.s })
      : { car_id: carId, item_id: x.i.id, enabled: false });
    // удалить старые поправки изменённых пунктов → записать новые; запись не прошла — вернуть старые
    const ids = ch.map(x => x.i.id);
    const prev = own.filter(o => o.car_id === carId && ids.includes(o.item_id));
    let deleted = false;
    try {
      const d = await ctx.sb.from('schedule_overrides').delete().eq('car_id', carId).in('item_id', ids);
      if (d.error) throw d.error;
      deleted = true;
      if (rows.length) {
        const ins = await ctx.sb.from('schedule_overrides').insert(rows);
        if (ins.error) throw ins.error;
      }
    } catch (e) {
      let back_ok = !deleted || !prev.length;
      if (deleted && prev.length) back_ok = !(await ctx.sb.from('schedule_overrides').insert(prev)).error;
      $b.disabled = false; $b.textContent = t('Сохранить');
      const m = e?.message || String(e);
      $err.textContent = (/check constraint|mandatory_from_check|optional_from_check/i.test(m)
        ? t('База не принимает «—» у уровня: запустить 10_schedule_none.sql.') : t('Не сохранилось: {e}', { e: m }) + '.')
        + ' ' + (back_ok ? t('В базе ничего не изменилось, правка — на экране.') : t('Часть могла лечь — откройте набор заново и проверьте.'));
      return;
    }
    dirty = () => false;
    last = null;
    ctx.go(back);
  };
  draw();
  window.scrollTo(0, 0);
}
