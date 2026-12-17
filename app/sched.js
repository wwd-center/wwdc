// WWDC · регламент (sched.js, 0.8): мой регламент по машине — только чтение, печать A4.
// Общие пункты — schedule_items (+ функции, способы мойки, коды осмотра); мой регламент по машине —
// представление базы my_schedule (поправка машины → поправка человека → общее; «новое» само не включается).
// Неделя цикла и уровень наряда — как в AppSheet: от последнего отсчёта машины (старт / весна / осень / вручную);
// неделя 2 → «Раз в 2 недели», последняя неделя цикла → «Раз в месяц», остальные → «Еженедельно»;
// не ниже мин. уровня машины. Уровни накопительные: пункт «обязательно с 2 недель» есть и в месячном наряде.
// Поправки (вкл/выкл, свои уровни) и новые отсчёты — следующие шаги; правка общих пунктов — потом.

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

const ctx = { sb: null, all: null, go: h => { location.hash = h; } };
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
    sb.from('cars').select('id, code, name, min_level').order('code'),
    sb.from('counters').select('car_id, date, reason').order('date', { ascending: false }).order('id', { ascending: false }),
    sb.from('member_settings').select('cycle_weeks').maybeSingle(),
    carId ? sb.from('my_schedule').select('*').eq('car_id', carId) : Promise.resolve({ data: [] }),
  ]);
  for (const r of [cars, counters, settings, mine]) if (r.error) throw new Error(r.error.message);
  const list = cars.data.sort((a, b) => a.code.localeCompare(b.code, 'ru', { numeric: true }));
  for (const c of list) c.counter = counters.data.find(n => n.car_id === c.id) || null;   // последний
  return { cars: list, cycle: settings.data?.cycle_weeks || 4, mine: mine.data };
}

// ---------------------------------------------------------------- цикл
// Неделя цикла на сегодня от последнего отсчёта; уровень недели — как в AppSheet (при цикле 4: 1, 2, 1, 3).
export const weekLevel = (w, cycle) => w === cycle ? 3 : w % 2 === 0 ? 2 : 1;

export function cycleNow(counter, cycle, minLevel, today = new Date()) {
  if (!counter) return null;
  const start = atNoon(counter.date);
  const days = Math.floor((atNoon(iso(today)) - start) / DAY);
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
const MARK = { 'о': '<i class="mk-m" title="обязательно"></i>', 'н': '<i class="mk-o" title="по необходимости"></i>', '': '' };

// подпись пункта: «Колёса · диски — очистить»; зону не повторять («кузов», «весь салон», «проёмы»)
function label(i) {
  const z = norm(i.zone), p = norm(i.part);
  const zone = !i.zone || !i.part || p.includes(z) || z.includes(p) ? '' : i.zone + ' · ';
  return { zone, text: (i.part || i.zone) + ' — ' + i.action };
}

// ---------------------------------------------------------------- страница
let last = null;                      // последняя загрузка: фильтр и галочка перерисовывают без запроса

export async function showSched($view, carId, kindKey = '', keep = false) {
  if (keep && last && last.carId === carId) return render($view, carId, kindKey, last.data);
  $view.innerHTML = '<p class="muted pad">Загрузка…</p>';
  if (!carId) { try { carId = +sessionStorage.getItem('wwdc.sched.car') || null; } catch {} }
  let data;
  try {
    if (!common) await loadCommon();
    data = await loadMine(carId);
    if (!data.cars.length) {
      $view.innerHTML = `<div class="tools"><div class="count"><span>Регламент</span></div></div>
        <p>Регламент собирается по машине: у каждой своё начало цикла и мин. уровень.</p>
        <a class="btn" href="#/cars/new">Добавить машину</a>`;
      return;
    }
    if (!data.cars.some(c => c.id === carId)) {
      carId = data.cars[0].id;
      data = await loadMine(carId);
    }
  } catch (e) {
    $view.innerHTML = `<div class="notice"><h2>Регламент не загрузился</h2><p class="muted">${esc(e.message)}</p></div>`;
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
      <div class="kinds">${KINDS.map(k => `<a class="kind${k === kind ? ' on' : ''}" href="#/sched/${carId}${k[0] ? '/' + k[0] : ''}">${k[2]}</a>`).join('')}</div>
      ${isReg ? `<div class="codes levels" id="lv">
        <button type="button" class="code toggle${!L ? ' on' : ''}" data-l="0">все</button>
        ${[1, 2, 3].map(l => `<button type="button" class="code toggle${L === l ? ' on' : ''}" data-l="${l}">${LEVEL_SHORT[l]} · ${counts[l - 1]}${l === nowLv ? ' ←' : ''}</button>`).join('')}
      </div>` : ''}
    </div>
    <div class="schedhead print-only">
      <h1>WWDC · Регламент · ${esc(car.code)} ${esc(car.name)}</h1>
      <div>${isReg ? (L ? `Наряд «${LEVEL_NAME[L]}» — что входит` : 'Регулярный: неделя → 2 недели → месяц, уровни накопительные')
                   : `${kind[2]} — сезонный наряд`}</div>
    </div>
    ${isReg ? cycleHtml(car, cyc, data.cycle) : ''}
    <div class="legend">${MARK['о']} обязательно · ${MARK['н']} по необходимости${isReg ? ' · уровни накопительные: месяц включает 2 недели и неделю' : ''}</div>
    ${stages.size ? [...stages].map(([st, list]) => `
      <div class="stage">${esc(st)}</div>
      <table class="sched${isReg && !L ? '' : ' one'}">
        ${isReg && !L ? `<thead><tr><th>Пункт</th>${[1, 2, 3].map(l => `<th class="lv${l === nowLv ? ' now' : ''}">${['Нед', '2 нед', 'Мес'][l - 1]}</th>`).join('')}</tr></thead>` : ''}
        <tbody>${list.map(r => rowHtml(r, isReg, L, nowLv)).join('')}</tbody>
      </table>`).join('') : `<p class="empty">${ofKind.length ? 'В этом наряде пунктов нет.' : 'Пунктов нет.'}</p>`}
    ${!isReg && seasonCount ? `<p class="muted small">Обязательных ${seasonCount.m}, по необходимости ${seasonCount.o}.</p>` : ''}
    <div class="no-print schedmore">
      ${off.length ? `<label class="check"><input type="checkbox" id="showoff"${view.off ? ' checked' : ''}> показать выключенные у меня (${off.length})</label>` : ''}
      ${fresh.length ? `<h2>Новое в общем перечне — можно добавить (${fresh.length})</h2>
        <ul class="eq">${fresh.map(r => { const lb = label(r.i); return `<li><span class="pcode">${esc(r.code)}</span>${esc(lb.zone + lb.text)}${r.i.fns.length ? ' · ' + r.i.fns.map(esc).join(', ') : ''}${r.i.note ? ` <span class="muted">— ${esc(r.i.note)}</span>` : ''}</li>`; }).join('')}</ul>
        <div class="muted small">Новые пункты сами не включаются. Добавить к себе — следующим шагом.</div>` : ''}
      <div class="actions"><button class="btn ghost" type="button" id="sprint">Печать A4</button></div>
    </div>
    <div class="printfoot">WWDC · регламент ${esc(car.code)} · ${isReg ? (L ? LEVEL_NAME[L] : 'регулярный') : kind[2].toLowerCase()} · напечатано ${ruDate(new Date())}</div>`;

  const lv = document.getElementById('lv');
  if (lv) lv.onclick = ev => { const b = ev.target.closest('button'); if (!b) return; view.level = +b.dataset.l; showSched($view, carId, kindKey, true); };
  const so = document.getElementById('showoff');
  if (so) so.onchange = () => { view.off = so.checked; showSched($view, carId, kindKey, true); };
  document.getElementById('sprint').onclick = () => window.print();
  window.scrollTo(0, 0);
}

function cycleHtml(car, cyc, cycle) {
  if (!car.counter) return `<div class="cycle"><b>График не начат.</b> Поставить «старт» — в <a href="#/cars/${car.id}/edit">машине</a>.</div>`;
  if (cyc.future) return `<div class="cycle">Отсчёт ${ruDate(car.counter.date)} (${esc(car.counter.reason)}) ещё не наступил.</div>`;
  const n = cyc.now;
  return `<div class="cycle">
    <div>Цикл ${cycle} нед. от <b>${ruDate(car.counter.date)}</b> (${esc(car.counter.reason)}). Сейчас — неделя ${cyc.week} (${dm(n.from)}–${dm(n.to)}): наряд <b>«${LEVEL_NAME[n.level]}»</b>${n.raised ? ' <span class="muted">— по мин. уровню машины</span>' : ''}.</div>
    <div class="weeks">${cyc.weeks.map(w => `<span class="wk${w.w === cyc.week ? ' now' : ''}">
      <span class="wn">${w.w}</span> ${dm(w.from)} · ${LEVEL_SHORT[w.level]}</span>`).join('')}</div>
  </div>`;
}

function rowHtml(r, isReg, L, nowLv) {
  const i = r.i, lb = label(i);
  const meta = [
    i.fns.length ? i.fns.map(f => `<span class="code">${esc(f)}</span>`).join('') : '',
    i.only ? `<span class="tag">только ${esc(i.only)}</span>` : '',
    i.codes.length ? `<span class="icodes" title="${esc(i.codes.map(c => c.code + ' — ' + c.meaning).join('; '))}">← ${i.codes.map(c => esc(c.code)).join(', ')}</span>` : '',
    !r.enabled ? '<span class="tag">выключен у меня</span>' : '',
    r.own ? '<span class="tag mine">свои уровни</span>' : '',
  ].filter(Boolean).join(' ');
  const sub = [
    i.methods.length ? 'способ: ' + i.methods.join(', ') : '',
    i.note || '',
  ].filter(Boolean).map(esc).join(' · ');
  const cell = `<td class="it">
      <div class="nm">${lb.zone ? `<span class="z">${esc(lb.zone)}</span>` : ''}${esc(lb.text)}</div>
      ${meta ? `<div class="meta">${meta}</div>` : ''}
      ${sub ? `<div class="sub">${sub}</div>` : ''}
      ${r.my_note ? `<div class="sub mine">моё: ${esc(r.my_note)}</div>` : ''}
    </td>`;
  if (!isReg) return `<tr class="${r.enabled ? '' : 'off'}"><td class="mk">${MARK[r.seasonal_mandatory ? 'о' : 'н']}</td>${cell}</tr>`;
  if (L) return `<tr class="${r.enabled ? '' : 'off'}"><td class="mk">${MARK[at(r, L)] || '·'}</td>${cell}</tr>`;
  return `<tr class="${r.enabled ? '' : 'off'}">${cell}${[1, 2, 3].map(l => `<td class="lv${l === nowLv ? ' now' : ''}">${MARK[at(r, l)]}</td>`).join('')}</tr>`;
}
