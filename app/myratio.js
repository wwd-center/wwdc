// WWDC · «Мои пропорции» (0.25). Своя пропорция поверх строки «Применения» (средство × функция × поверхность).
// Таблица my_ratios — «только сам» (02_access), SQL не нужен. Решено с пользователем 19.12:
//   * одно число, диапазон — по желанию; пусто = как в базе;
//   * своя действует ВЕЗДЕ: карточка, «Подбор», «Чем», чек-лист наряда, стена — подменой при загрузке
//     (applyMyRatios: a.ratio_* ← своя, база — в a.base); где показ на экране — «моя …» крупно, «база …» мелко;
//   * правка — в карточке средства (#/p/<код>/my): строка на каждую запись «Применения» + «всем пустым: 1:N»;
//     обзор — в Профиле (mountMyList).
// Решено Claude по умолчанию: «без разбавления» своей быть не может (в базе check > 0) — только 1:N, N ≥ 1;
// у RTU-строки своей нет; крепче базы / крепче «осторожно … не крепче 1:N» / место в «Не на» — предупреждение,
// сохранить не мешает; заметка (note) из старых данных сохраняется как была.

const ctx = {};
export function setMyCtx(c) { Object.assign(ctx, c); }

const FN_ORDER = ['RW','WW','DA','QDE','QDI','GL','CL','APC','PW','DEC','PREP','CLN','DRS','PROT','POL','MF','ODR'];
const fnIdx = c => { const i = FN_ORDER.indexOf(c); return i < 0 ? 999 : i; };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const r1 = n => n === 0 ? 'без разб.' : '1:' + n;

export function ratioText(a) {
  if (!a) return '';
  if (a.ratio_note) return a.ratio_note;
  if (a.is_rtu) return 'RTU';
  const w = a.ratio_weak, s = a.ratio_strong;
  if (w == null && s == null) return '—';
  if (w == null || s == null || w === s) return r1(w ?? s);
  return r1(w) + ' … ' + r1(s);
}

// ---------------------------------------------------------------- подмена при загрузке каталога
export function applyMyRatios(apps, mine) {
  const by = new Map((mine || []).map(r => [r.application_id, r]));
  for (const a of apps) {
    const r = by.get(a.id);
    if (!r) continue;
    a.my = r;
    if (a.is_rtu) continue;                                  // у RTU своей нет — запись видна только в правке
    const has = r.ratio_weak != null || r.ratio_strong != null;
    if (!has && !r.note) continue;
    a.base = { is_rtu: a.is_rtu, ratio_weak: a.ratio_weak, ratio_strong: a.ratio_strong, ratio_note: a.ratio_note };
    if (has) {
      a.ratio_weak = r.ratio_weak ?? r.ratio_strong;
      a.ratio_strong = r.ratio_strong ?? r.ratio_weak;
      a.ratio_note = null;
    } else a.ratio_note = r.note;                            // старое: только словами
  }
}

// ---------------------------------------------------------------- несохранённое
let dirty = () => false;
export function myCanLeave() {
  if (!dirty()) return true;
  if (!confirm('Свои пропорции не сохранены. Уйти и потерять правку?')) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

// ---------------------------------------------------------------- разбор и проверка
const num = v => { v = String(v ?? '').trim(); return v === '' ? null : /^\d+$/.test(v) ? +v : NaN; };

// поля строки → { w, s } (w ≥ s), null — пусто, или { err }
export function parseRow(wv, sv) {
  let w = num(wv), s = num(sv);
  if (Number.isNaN(w) || Number.isNaN(s)) return { err: 'только целое число: 1:N' };
  if (w == null && s == null) return null;
  if (w === 0 || s === 0) return { err: '1:0 нельзя — своя только 1:N, N от 1' };
  if (w == null) w = s; if (s == null) s = w;
  if (w < s) [w, s] = [s, w];                                 // от слабой к крепкой — переставим сами
  return { w, s };
}

// предупреждения к своей пропорции строки (не блокируют)
export function warnings(p, a, v) {
  if (!v || v.err) return [];
  const out = [];
  const b = a.base || a;
  const bs = b.ratio_strong ?? b.ratio_weak, bw = b.ratio_weak ?? b.ratio_strong;
  if (!b.ratio_note && !b.is_rtu && bs != null) {
    if (v.s < bs && bs !== 0) out.push({ hard: true, t: `крепче базы (база до ${r1(bs)})` });
    else if (bw != null && bw !== 0 && v.w > bw) out.push({ hard: false, t: `слабее базы (база от ${r1(bw)})` });
  }
  const matId = a.surface?.material?.id;
  const hits = r => (r.surface_id != null && r.surface_id === a.surface_id) || (r.material_id != null && r.material_id === matId);
  for (const r of p.restr || []) {
    if (!hits(r)) continue;
    if (r.kind === 'нельзя') out.push({ hard: true, t: 'это место у средства в «Не на»' });
    else if (r.max_strength && v.s < r.max_strength) out.push({ hard: true, t: `осторожно: не крепче 1:${r.max_strength}` });
  }
  return out;
}

const place = (a, db) => {
  const z = a.surface?.zone?.name || '—';
  return { z, zr: (i => i < 0 ? 99 : i)(db.zoneOrder.indexOf(z)), m: a.surface?.material?.name || '' };
};

// ---------------------------------------------------------------- форма (#/p/<код>/my)
export function showMyRatios($view, code) {
  const db = ctx.db();
  const p = db.byCode.get(code);
  const back = '#/p/' + code;
  if (!p) { $view.innerHTML = `<a class="back" href="#/cat">← Средства</a><p>Средства с кодом «${esc(code)}» нет.</p>`; return; }
  if (!p.apps.length) { $view.innerHTML = `<a class="back" href="${back}">← ${esc(p.name)}</a><p>У средства нет «Применения» — своей пропорции не к чему привязаться.</p>`; return; }

  const rows = p.apps.map(a => {
    const pl = place(a, db), my = a.my;
    const mw = my?.ratio_weak ?? my?.ratio_strong, ms = my?.ratio_strong ?? my?.ratio_weak;
    return { a, ...pl, rtu: !!(a.base || a).is_rtu, my,
      w: mw != null ? String(mw) : '', s: ms != null && ms !== mw ? String(ms) : '', clear: false };
  }).sort((x, y) => x.zr - y.zr || x.z.localeCompare(y.z, 'ru') || fnIdx(x.a.function_code) - fnIdx(y.a.function_code)
    || x.m.localeCompare(y.m, 'ru'));
  rows.forEach((r, i) => r.i = i);
  const snap = () => JSON.stringify(rows.map(r => [r.w.trim(), r.s.trim(), r.clear]));
  const start = snap();
  dirty = () => snap() !== start;

  const zones = [];
  for (const r of rows) { if (zones.at(-1)?.z !== r.z) zones.push({ z: r.z, rows: [] }); zones.at(-1).rows.push(r); }

  $view.innerHTML = `
    <a class="back" href="${back}">← ${esc(p.name)}</a>
    <div class="card pedit myedit">
      <h1>Мои пропорции</h1>
      <p class="muted">${esc(p.name)}. Пусто — как в базе. Своя действует везде: карточка, «Подбор», «Чем», чек-лист наряда, стена. Видна только вам.</p>
      <div class="myall">
        <span>всем пустым: 1:</span><input type="text" inputmode="numeric" id="my-all" placeholder="15">
        <button class="btn small ghost" type="button" id="my-fill">вписать</button>
        <button class="btn small ghost right" type="button" id="my-clr">очистить все</button>
      </div>
      ${zones.map(z => `<h2>${esc(z.z)}</h2><div class="mylist">${z.rows.map(rowHtml).join('')}</div>`).join('')}
      <div class="actions"><button class="btn" id="my-save">Сохранить</button><a class="btn ghost" href="${back}">Отмена</a></div>
      <div class="err" id="my-err"></div>
    </div>`;

  function rowHtml(r) {
    const a = r.a;
    const head = `<div class="myh"><span class="code">${esc(a.function_code)}</span> <b>${esc(r.m)}</b>
      <span class="muted">· ${esc(a.role)}</span></div>`;
    if (r.rtu) return `<div class="myrow" data-i="${r.i}">${head}<div class="myb muted">база RTU — своей нет${r.my ? `
      · <span class="cwarn">есть старая запись своей</span> <button class="link" type="button" data-clear="${r.i}">${r.clear ? 'вернуть' : 'убрать'}</button>` : ''}</div></div>`;
    return `<div class="myrow" data-i="${r.i}">${head}
      <div class="myb"><span class="muted">база ${esc(ratioText(a.base || a))}</span>${a.start_hint ? ` <span class="muted">· начинать с ${esc(a.start_hint)}</span>` : ''}</div>
      <div class="myin"><span>моя 1:</span><input type="text" inputmode="numeric" data-w="${r.i}" value="${esc(r.w)}" aria-label="своя, 1:N">
        <span class="muted">… 1:</span><input type="text" inputmode="numeric" data-s="${r.i}" value="${esc(r.s)}" placeholder="—" aria-label="крепче, по желанию">
        ${r.my?.note ? `<span class="muted small">заметка: ${esc(r.my.note)}</span>` : ''}</div>
      <div class="mywarn" id="my-w${r.i}"></div></div>`;
  }

  const $ = id => document.getElementById(id);
  const vals = r => parseRow(r.w, r.s);
  function warnRow(r) {
    const el = $('my-w' + r.i); if (!el) return;
    const v = vals(r);
    if (v?.err) { el.innerHTML = `<span class="cwarn">${esc(v.err)}</span>`; return; }
    el.innerHTML = warnings(p, r.a, v).map(x => `<span class="${x.hard ? 'cwarn' : 'muted'}">${esc(x.t)}</span>`).join(' · ');
  }
  rows.forEach(warnRow);

  $view.querySelector('.myedit').addEventListener('input', ev => {
    const t = ev.target, i = t.dataset.w ?? t.dataset.s;
    if (i == null) return;
    const r = rows[+i];
    if (t.dataset.w != null) r.w = t.value; else r.s = t.value;
    warnRow(r);
  });
  $view.querySelector('.myedit').addEventListener('click', ev => {
    const b = ev.target.closest('[data-clear]'); if (!b) return;
    const r = rows[+b.dataset.clear]; r.clear = !r.clear;
    b.textContent = r.clear ? 'вернуть' : 'убрать';
  });
  $('my-fill').onclick = () => {
    const v = parseRow($('my-all').value, '');
    if (!v || v.err) { $('my-err').textContent = v?.err ? 'Всем: ' + v.err : 'Всем: впишите число N в «1:N».'; return; }
    $('my-err').textContent = '';
    let n = 0;
    for (const r of rows) if (!r.rtu && !r.w.trim() && !r.s.trim()) {
      r.w = String(v.w); n++;
      $view.querySelector(`[data-w="${r.i}"]`).value = r.w; warnRow(r);
    }
    if (!n) $('my-err').textContent = 'Пустых строк нет — вписано ничего.';
  };
  $('my-clr').onclick = () => {
    for (const r of rows) if (!r.rtu) {
      r.w = r.s = '';
      $view.querySelector(`[data-w="${r.i}"]`).value = ''; $view.querySelector(`[data-s="${r.i}"]`).value = ''; warnRow(r);
    }
  };

  $('my-save').onclick = async () => {
    const bad = rows.filter(r => !r.rtu && vals(r)?.err);
    if (bad.length) { $('my-err').textContent = `Не число в строках: ${bad.map(r => `${r.a.function_code} ${r.m}`).join(', ')}.`; return; }
    const up = [], del = [];
    for (const r of rows) {
      if (r.rtu) { if (r.clear && r.my) del.push(r.my.id); continue; }
      const v = vals(r), my = r.my;
      if (!v) { if (my) del.push(my.id); continue; }
      if (my && my.ratio_weak === v.w && my.ratio_strong === v.s) continue;
      up.push({ owner_id: ctx.uid, application_id: r.a.id, ratio_weak: v.w, ratio_strong: v.s, note: my?.note ?? null });
    }
    if (!up.length && !del.length) { dirty = () => false; location.hash = back; return; }
    const $b = $('my-save'); $b.disabled = true; $b.textContent = 'Сохраняю…'; $('my-err').textContent = '';
    try {
      if (del.length) { const { error } = await ctx.sb.from('my_ratios').delete().in('id', del); if (error) throw error; }
      if (up.length) {
        const { error } = await ctx.sb.from('my_ratios').upsert(up, { onConflict: 'owner_id,application_id' });
        if (error) throw error;
      }
    } catch (e) {
      $b.disabled = false; $b.textContent = 'Сохранить';
      $('my-err').textContent = 'Не сохранилось: ' + (e.message || e) + (del.length && up.length ? ' (часть могла записаться — откройте заново)' : '');
      return;
    }
    dirty = () => false;
    await ctx.reload();
    const n = rows.filter(r => !r.rtu && vals(r)).length;
    ctx.flash(n ? `Свои пропорции сохранены: ${n} из ${rows.length} строк.` : 'Свои пропорции убраны — везде база.');
    ctx.go(back);
  };
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- обзор в Профиле
export function mountMyList(el) {
  const db = ctx.db();
  if (!el || !db) return;
  const items = db.list.map(p => ({ p, apps: p.apps.filter(a => a.base) })).filter(x => x.apps.length);
  const sec = document.createElement('section');
  sec.className = 'mylistp';
  sec.innerHTML = `<h2>Мои пропорции</h2>${items.length ? items.map(({ p, apps }) => {
    const rows = apps.map(a => ({ a, ...place(a, db) }))
      .sort((x, y) => x.zr - y.zr || fnIdx(x.a.function_code) - fnIdx(y.a.function_code) || x.m.localeCompare(y.m, 'ru'));
    return `<div class="mypp"><div><a href="#/p/${esc(p.code)}"><b>${esc(p.name)}</b></a>
      <a class="h2link" href="#/p/${esc(p.code)}/my">править</a></div>
      <ul>${rows.map(r => `<li><span class="code">${esc(r.a.function_code)}</span> ${esc(r.z)}: ${esc(r.m)} —
        <b>${esc(ratioText(r.a))}</b> <span class="muted">· база ${esc(ratioText(r.a.base))}</span></li>`).join('')}</ul></div>`;
  }).join('') : '<p class="muted">Пока нет. Своя пропорция ставится в карточке средства: «Применение» › «мои пропорции».</p>'}`;
  el.appendChild(sec);
}
