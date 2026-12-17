// WWDC · машины (cars.js, 0.7): мои машины — список, карточка, правка, новая, удалить.
// Своё: каждый видит и правит только свои машины (RLS «только сам» в базе), роль не важна.
// Таблицы: cars, car_interior_materials, counters (отсчёты; здесь — только «старт» новой машины
// и просмотр; правка отсчётов — вместе с регламентом). Как было в AppSheet — «Справочник», «учёт машин».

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
const FIRST_MATS = ['кожа', 'ткань', 'алькантара'];   // в AppSheet «Материалы салона» были только эти
const CODE_RE = /^[\p{L}\p{N}][\p{L}\p{N}-]{0,11}$/u;   // идёт в имя PDF наряда: WWDC_2026-12-20_508.pdf

const ctx = { sb: null, db: null, userId: null, go: h => { location.hash = h; } };
export function setCarsCtx(c) { Object.assign(ctx, c); }

let cache = null;                                     // { list, byId }
export function carsReset() { cache = null; }

async function load() {
  const [cars, mats, counters] = await Promise.all([
    ctx.sb.from('cars').select('*').order('code'),
    ctx.sb.from('car_interior_materials').select('car_id, material_id'),
    ctx.sb.from('counters').select('id, car_id, date, reason, note, job_id').order('date', { ascending: false }).order('id', { ascending: false }),
  ]);
  for (const r of [cars, mats, counters]) if (r.error) throw new Error(r.error.message);
  const matName = new Map((ctx.db?.surfaces || []).map(s => [s.material?.id, s.material?.name]));
  const list = cars.data.map(c => Object.assign(c, { mats: [], counters: [] }));
  const byId = new Map(list.map(c => [c.id, c]));
  for (const m of mats.data) byId.get(m.car_id)?.mats.push({ id: m.material_id, name: matName.get(m.material_id) || '#' + m.material_id });
  for (const n of counters.data) byId.get(n.car_id)?.counters.push(n);
  for (const c of list) c.mats.sort((a, b) => matOrder(a.name) - matOrder(b.name) || a.name.localeCompare(b.name, 'ru'));
  list.sort((a, b) => a.code.localeCompare(b.code, 'ru', { numeric: true }));
  cache = { list, byId };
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
    $view.innerHTML = '<p class="muted pad">Загрузка…</p>';
    try { await load(); } catch (e) {
      $view.innerHTML = `<div class="notice"><h2>Машины не загрузились</h2><p class="muted">${esc(e.message)}</p></div>`;
      return;
    }
  }
  fn(cache);
}

const lastCounter = c => c.counters[0];
const startText = c => {
  const n = lastCounter(c);
  return n ? `${ruDate(n.date)} · ${n.reason}` : 'не начат';
};

// ---------------------------------------------------------------- список
export function showCarList($view) {
  withCars($view, ({ list }) => {
    $view.innerHTML = `
      <div class="tools">
        <div class="count"><span>${list.length ? 'Мои машины: ' + list.length : 'Машин пока нет.'}</span>
          <span class="links"><a class="link" href="#/cars/new">новая машина</a></span></div>
      </div>
      <ul class="list">${list.map(c => `
        <li><a href="#/cars/${c.id}">
          <div class="name"><span class="pcode">${esc(c.code)}</span>${esc(c.name)}</div>
          <div class="meta">${esc([c.body_type, LEVELS[c.min_level], c.mats.map(m => m.name).join(', '), 'график: ' + startText(c)].filter(Boolean).join(' · '))}</div>
        </a></li>`).join('')}</ul>
      ${list.length ? '' : `<p class="muted">Машина нужна для регламента и нарядов: у каждой свой тип кузова (лист осмотра), материалы салона (подбор средств) и начало графика.</p>
        <a class="btn" href="#/cars/new">Добавить машину</a>`}
      <p class="muted" style="font-size:13px;margin-top:24px">Машины видите только вы.</p>`;
  });
}

// ---------------------------------------------------------------- карточка
export function showCarCard($view, id) {
  withCars($view, ({ byId }) => {
    const c = byId.get(+id);
    if (!c) { $view.innerHTML = `<a class="back" href="#/cars">← Машины</a><p>Такой машины нет (удалена?).</p>`; return; }
    const bt = BODY_TYPES.find(b => b[0] === c.body_type);
    const facts = [
      ['Код', c.code],
      ['Тип кузова', c.body_type + (bt?.[1] ? ` · ${bt[1]}` : '')],
      ['Мин. уровень', LEVELS[c.min_level]],
      c.body_type === 'мотоцикл' ? null : ['Материалы салона', c.mats.length ? c.mats.map(m => m.name).join(', ') : '—'],
      ['В гараже с', c.in_garage_since ? ruDate(c.in_garage_since) : '—'],
    ].filter(Boolean);
    $view.innerHTML = `
      <a class="back" href="#/cars">← Машины</a>
      <article class="card">
        <div class="pcodebig">${esc(c.code)}</div>
        <h1>${esc(c.name)}</h1>
        <dl class="facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
        ${c.note ? `<h2>Заметка</h2><div class="text">${esc(c.note)}</div>` : ''}
        <h2>Отсчёты графика</h2>
        ${c.counters.length ? `<ul class="eq">${c.counters.map(n =>
          `<li>${ruDate(n.date)} · ${esc(n.reason)}${n.note ? ` <span class="muted">— ${esc(n.note)}</span>` : ''}</li>`).join('')}</ul>`
          : '<div class="muted">Отсчёта нет — график не начат. Поставить «старт» — в правке машины.</div>'}
        <div class="hint muted" style="font-size:13px;margin-top:6px">Цикл считается от последнего отсчёта. Новые отсчёты (весна, осень, вручную) — вместе с регламентом.</div>
        <div class="actions"><a class="btn ghost" href="#/cars/${c.id}/edit">Править</a></div>
      </article>`;
    window.scrollTo(0, 0);
  });
}

// ---------------------------------------------------------------- правка / новая
let dirty = () => false;
export function carsCanLeave() {
  if (!dirty()) return true;
  if (!confirm('Правка не сохранена. Уйти и потерять её?')) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

export function showCarEdit($view, id) {
  withCars($view, ({ byId, list }) => {
    const isNew = id == null;
    const c = isNew ? null : byId.get(+id);
    if (!isNew && !c) { $view.innerHTML = `<a class="back" href="#/cars">← Машины</a><p>Такой машины нет (удалена?).</p>`; return; }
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
    const box = m => `<label class="check"><input type="checkbox" data-m="${m.id}"${f.mats.includes(m.id) ? ' checked' : ''}> ${esc(m.name)}</label>`;

    $view.innerHTML = `
      <a class="back" href="${back}">← ${isNew ? 'Машины' : esc(c.code) + ' ' + esc(c.name)}</a>
      <form class="pedit" id="cf" autocomplete="off">
        <div class="pcodebig">${isNew ? 'Новая машина' : esc(c.code)}</div>
        <div class="two">
          <div><label for="c-name">Название</label><input type="text" id="c-name" value="${esc(f.name)}" placeholder="Peugeot 508 II, серый" required></div>
          <div><label for="c-code">Код <span class="muted">— коротко</span></label><input type="text" id="c-code" value="${esc(f.code)}" placeholder="508" maxlength="12" required></div>
        </div>
        <div class="hint">Код — в списках, в шапке наряда и в имени PDF (WWDC_2026-12-20_${esc(f.code || '508')}.pdf): буквы, цифры, дефис, до 12 знаков.</div>

        <label for="c-body">Тип кузова <span class="muted">— какой лист осмотра печатать</span></label>
        <select id="c-body" class="full">${BODY_TYPES.map(([v, h]) => `<option value="${esc(v)}"${v === f.body_type ? ' selected' : ''}>${esc(v)}${h ? ' — ' + esc(h) : ''}</option>`).join('')}</select>

        <label for="c-level">Минимальный уровень наряда</label>
        <select id="c-level" class="full">${[1, 2, 3].map(l => `<option value="${l}"${l === f.min_level ? ' selected' : ''}>${LEVELS[l]}</option>`).join('')}</select>
        <div class="hint">Наряд не ниже этого уровня, даже если по циклу неделя. «Раз в месяц» — каждый наряд полный.</div>

        <div id="c-matbox">
          <h2>Материалы салона</h2>
          <div class="covmats" id="c-mats">${[...first, ...strayMats].map(box).join('') || '<span class="muted">В базе нет поверхностей зоны «Салон».</span>'}</div>
          ${more.length ? `<details class="more"${more.some(m => f.mats.includes(m.id)) ? ' open' : ''}><summary>ещё материалы</summary>
            <div class="covmats">${more.map(box).join('')}</div></details>` : ''}
          <div class="hint">По ним подбираются средства и правила: алькантара — без APC и MZR, кожа — лестница только до Pol Star. Пластик есть почти у всех — отмечать необязательно.</div>
        </div>

        <div class="two">
          <div><label for="c-since">В гараже с <span class="muted">— необязательно</span></label><input type="date" id="c-since" value="${esc(f.in_garage_since)}"></div>
          ${noStart ? `<div><label for="c-start">Старт графика</label><input type="date" id="c-start" value="${esc(f.start)}"></div>` : '<div></div>'}
        </div>
        ${noStart ? `<div class="hint">${isNew ? 'С этой даты пойдёт цикл (4 недели). Пусто — график начнёте позже.' : 'Отсчёта ещё нет. Дата — поставить «старт»; пусто — не ставить.'}</div>` : ''}

        <label for="c-note">Заметка</label>
        <textarea id="c-note" rows="2">${esc(f.note)}</textarea>

        <div class="actions">
          <button class="btn" type="submit" id="c-save">Сохранить</button>
          <a class="btn ghost" href="${back}">Отмена</a>
          ${isNew ? '' : '<button class="btn ghost right danger" type="button" id="c-del">Удалить</button>'}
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
    const moto = () => { $('c-matbox').hidden = f.body_type === 'мотоцикл'; };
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
      if (!name) { $err.textContent = 'Нет названия.'; return; }
      if (!CODE_RE.test(code)) { $err.textContent = 'Код: буквы, цифры, дефис, до 12 знаков, без пробелов.'; return; }
      if (list.some(x => x.code.toLowerCase() === code.toLowerCase() && x.id !== c?.id)) { $err.textContent = `Код «${code}» уже занят другой машиной.`; return; }
      if (!isNew && !dirty()) { location.hash = back; return; }
      $b.disabled = true; $b.textContent = 'Сохраняю…'; $err.textContent = '';
      const mats = f.body_type === 'мотоцикл' ? [] : f.mats;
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
        $b.disabled = false; $b.textContent = 'Сохранить';
        const m = e?.message || String(e);
        $err.textContent = /cars_owner_id_code_key|duplicate key/i.test(m) ? `Код «${code}» уже занят другой машиной.`
          : 'Не сохранилось: ' + m + (isNew ? '' : ' (часть могла лечь — откройте машину заново и проверьте).');
        if (isNew) cache = null;                       // машина могла создаться без материалов
      }
    };

    const del = $('c-del');
    if (del) del.onclick = async () => {
      const counts = await Promise.all(['jobs', 'counters', 'schedule_overrides'].map(t =>
        ctx.sb.from(t).select('id', { count: 'exact', head: true }).eq('car_id', c.id)));
      const [jobs, cnt, ovr] = counts.map(r => r.count ?? 0);
      const lost = [jobs && `нарядов: ${jobs}`, cnt && `отсчётов: ${cnt}`, ovr && `поправок регламента: ${ovr}`].filter(Boolean);
      const typed = prompt(`Удалить ${c.code} · ${c.name} насовсем?` +
        (lost.length ? `\nВместе с ней удалятся ${lost.join(', ')}.` : '') +
        `\nВернуть будет нельзя (только из воскресного бэкапа). Для подтверждения введите код машины: ${c.code}`);
      if (typed == null) return;
      if (typed.trim() !== c.code) { $('c-err').textContent = 'Код не совпал — не удалено.'; return; }
      del.disabled = true;
      const { error } = await ctx.sb.from('cars').delete().eq('id', c.id);
      if (error) { del.disabled = false; $('c-err').textContent = 'Не удалилось: ' + error.message; return; }
      dirty = () => false;
      cache = null;
      ctx.go('#/cars');
    };
    window.scrollTo(0, 0);
  });
}
