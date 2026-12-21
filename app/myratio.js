// WWDC · «Мой опыт» (0.35; было «Мои пропорции», 0.25). Своя пропорция поверх строки «Применения» (средство × функция × поверхность).
// 0.35 (решено с пользователем 20.12, нужен 25_prices_experience.sql): опыт виден группе, кроме «только себе»
//   (my_ratios.private, один переключатель на средство); у строки — галочка «использую», пропорция по желанию;
//   строка без чисел = «использую здесь по базе»; у RTU — только галочка. Чужой опыт — строкой «опыт: Петя 1:15 ·
//   Янис по базе» (applyGroupExp → a.exp) в карточке и «Подборе»; подменяет пропорцию только своё.
// Решено с пользователем 19.12 (0.25):
//   * одно число, диапазон — по желанию; пусто = как в базе;
//   * своя действует ВЕЗДЕ: карточка, «Подбор», «Чем», чек-лист наряда, стена — подменой при загрузке
//     (applyMyRatios: a.ratio_* ← своя, база — в a.base); где показ на экране — «моя …» крупно, «база …» мелко;
//   * правка — в карточке средства (#/p/<код>/my): строка на каждую запись «Применения» + «всем пустым: 1:N»;
//     обзор — в Профиле (mountMyList).
// Решено Claude по умолчанию: «без разбавления» своей быть не может (в базе check > 0) — только 1:N, N ≥ 1;
// у RTU-строки своей нет; крепче базы / крепче «осторожно … не крепче 1:N» / место в «Не на» — предупреждение,
// сохранить не мешает; заметка (note) из старых данных сохраняется как была.

import { t, rz, rm, txp, txh } from './i18n.js';   // 0.48; 0.51 — справочники

const ctx = {};
export function setMyCtx(c) { Object.assign(ctx, c); }

const FN_ORDER = ['RW','WW','DA','QDE','QDI','GL','CL','APC','PW','DEC','PREP','CLN','DRS','PROT','POL','MF','ODR'];
const fnIdx = c => { const i = FN_ORDER.indexOf(c); return i < 0 ? 999 : i; };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const r1 = n => n === 0 ? t('без разб.') : '1:' + n;

export function ratioText(a) {
  if (!a) return '';
  if (a.ratio_note) return txp(a, 'ratio_note');             // 0.52: словами — по-английски, если есть
  if (a.is_rtu) return 'RTU';
  const w = a.ratio_weak, s = a.ratio_strong;
  if (w == null && s == null) return '—';
  if (w == null || s == null || w === s) return r1(w ?? s);
  return r1(w) + ' … ' + r1(s);
}

// ---------------------------------------------------------------- подмена при загрузке каталога
// 0.35: в my_ratios теперь и чужие строки (видимые группе) — сюда только свои
export function applyMyRatios(apps, mine, uid) {
  const by = new Map((mine || []).filter(r => !uid || r.owner_id === uid).map(r => [r.application_id, r]));
  for (const a of apps) {
    const r = by.get(a.id);
    if (!r) continue;
    a.my = r;
    if (a.is_rtu) continue;                                  // у RTU своей нет — запись видна только в правке
    const has = r.ratio_weak != null || r.ratio_strong != null;
    if (!has && !r.note) continue;
    a.base = { is_rtu: a.is_rtu, ratio_weak: a.ratio_weak, ratio_strong: a.ratio_strong, ratio_note: a.ratio_note, ratio_note_en: a.ratio_note_en };
    a.ratio_note_en = null;                                  // 0.52: своё — словами участника, перевода нет
    if (has) {
      a.ratio_weak = r.ratio_weak ?? r.ratio_strong;
      a.ratio_strong = r.ratio_strong ?? r.ratio_weak;
      a.ratio_note = null;
    } else a.ratio_note = r.note;                            // старое: только словами
  }
}

// опыт словами: «1:15», «1:20 … 1:10», «по базе» (без чисел), у RTU — «использую»
export function expText(r, rtu) {
  if (!r) return '';
  if (r.ratio_weak != null || r.ratio_strong != null) {
    const w = r.ratio_weak ?? r.ratio_strong, s = r.ratio_strong ?? r.ratio_weak;
    return w === s ? r1(w) : r1(w) + ' … ' + r1(s);
  }
  if (r.note) return r.note;
  return rtu ? t('использую') : t('по базе');
}

// чужой опыт: a.exp = [{ who, t }] по имени; uid — я (своё не повторяем)
export function applyGroupExp(apps, rows, who, uid) {
  const by = new Map();
  for (const r of rows || []) {
    if (r.owner_id === uid) continue;
    if (!by.has(r.application_id)) by.set(r.application_id, []);
    by.get(r.application_id).push(r);
  }
  for (const a of apps) {
    const rs = by.get(a.id) || [];
    a.exp = rs.map(r => ({ who: who.get(r.owner_id) || '—', get t() { return expText(r, (a.base || a).is_rtu); } }))   // 0.48: слова — на языке экрана
      .sort((x, y) => x.who.localeCompare(y.who, 'ru'));
  }
}

// строка «опыт: …» и своя отметка без чисел — для карточки и «Подбора»
export const expLine = a => a.exp?.length ? t('опыт:') + ' ' + a.exp.map(e => `${e.who} ${e.t}`).join(' · ') : '';
export const myMark = a => a.my && !a.base ? t('моя:') + ' ' + expText(a.my, (a.base || a).is_rtu) : '';

// ---------------------------------------------------------------- несохранённое
let dirty = () => false;
export function myCanLeave() {
  if (!dirty()) return true;
  if (!confirm(t('Опыт не сохранён. Уйти и потерять правку?'))) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

// ---------------------------------------------------------------- разбор и проверка
const num = v => { v = String(v ?? '').trim(); return v === '' ? null : /^\d+$/.test(v) ? +v : NaN; };

// поля строки → { w, s } (w ≥ s), null — пусто, или { err }
export function parseRow(wv, sv) {
  let w = num(wv), s = num(sv);
  if (Number.isNaN(w) || Number.isNaN(s)) return { err: t('только целое число: 1:N') };
  if (w == null && s == null) return null;
  if (w === 0 || s === 0) return { err: t('1:0 нельзя — своя только 1:N, N от 1') };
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
    if (v.s < bs && bs !== 0) out.push({ hard: true, t: t('крепче базы (база до {r})', { r: r1(bs) }) });
    else if (bw != null && bw !== 0 && v.w > bw) out.push({ hard: false, t: t('слабее базы (база от {r})', { r: r1(bw) }) });
  }
  const matId = a.surface?.material?.id;
  const hits = r => (r.surface_id != null && r.surface_id === a.surface_id) || (r.material_id != null && r.material_id === matId);
  for (const r of p.restr || []) {
    if (!hits(r)) continue;
    if (r.kind === 'нельзя') out.push({ hard: true, t: t('это место у средства в «Не на»') });
    else if (r.max_strength && v.s < r.max_strength) out.push({ hard: true, t: t('осторожно: не крепче 1:{n}', { n: r.max_strength }) });
  }
  return out;
}

const place = (a, db) => {
  const z = a.surface?.zone?.name || '—';
  // 0.51: порядок — по русскому (zoneOrder), подписи — на языке экрана
  return { z: z === '—' ? z : rz(z), zr: (i => i < 0 ? 99 : i)(db.zoneOrder.indexOf(z)), m: rm(a.surface?.material?.name || '') };
};

// ---------------------------------------------------------------- форма (#/p/<код>/my)
export function showMyRatios($view, code) {
  const db = ctx.db();
  const p = db.byCode.get(code);
  const back = '#/p/' + code;
  if (!p) { $view.innerHTML = `<a class="back" href="#/cat">${t('← Средства')}</a><p>${t('Средства с кодом «{c}» нет.', { c: esc(code) })}</p>`; return; }
  if (!p.apps.length) { $view.innerHTML = `<a class="back" href="${back}">← ${esc(p.name)}</a><p>${t('У средства нет «Применения» — опыту не к чему привязаться.')}</p>`; return; }

  const rows = p.apps.map(a => {
    const pl = place(a, db), my = a.my;
    const mw = my?.ratio_weak ?? my?.ratio_strong, ms = my?.ratio_strong ?? my?.ratio_weak;
    return { a, ...pl, rtu: !!(a.base || a).is_rtu, my, used: !!my,
      w: mw != null ? String(mw) : '', s: ms != null && ms !== mw ? String(ms) : '' };
  }).sort((x, y) => x.zr - y.zr || x.z.localeCompare(y.z, 'ru') || fnIdx(x.a.function_code) - fnIdx(y.a.function_code)
    || x.m.localeCompare(y.m, 'ru'));
  rows.forEach((r, i) => r.i = i);
  let priv = rows.some(r => r.my?.private);
  const snap = () => JSON.stringify([priv, rows.map(r => [r.used, r.w.trim(), r.s.trim()])]);
  const start = snap();
  dirty = () => snap() !== start;

  const zones = [];
  for (const r of rows) { if (zones.at(-1)?.z !== r.z) zones.push({ z: r.z, rows: [] }); zones.at(-1).rows.push(r); }

  $view.innerHTML = `
    <a class="back" href="${back}">← ${esc(p.name)}</a>
    <div class="card pedit myedit">
      <h1>${t('Мой опыт')}</h1>
      <p class="muted">${esc(p.name)}. ${t('Отметьте, где используете; пропорция — по желанию (пусто — по базе). Своя пропорция действует у вас везде: карточка, «Подбор», «Чем», чек-лист наряда, стена.')}</p>
      <label class="chk mypriv"><input type="checkbox" id="my-priv"${priv ? ' checked' : ''}> ${t('только себе')} <span class="muted">${t('— группа не увидит опыт по этому средству')}</span></label>
      <div class="myall">
        <button class="btn small ghost" type="button" id="my-on">${t('отметить все')}</button>
        <span>${t('отмеченным без числа: 1:')}</span><input type="text" inputmode="numeric" id="my-all" placeholder="15">
        <button class="btn small ghost" type="button" id="my-fill">${t('вписать')}</button>
        <button class="btn small ghost right" type="button" id="my-clr">${t('снять все')}</button>
      </div>
      ${zones.map(z => `<h2>${esc(z.z)}</h2><div class="mylist">${z.rows.map(rowHtml).join('')}</div>`).join('')}
      <div class="actions"><button class="btn" id="my-save">${t('Сохранить')}</button><a class="btn ghost" href="${back}">${t('Отмена')}</a></div>
      <div class="err" id="my-err"></div>
    </div>`;

  function rowHtml(r) {
    const a = r.a;
    const others = expLine(a);
    const head = `<div class="myh"><label class="chk"><input type="checkbox" data-u="${r.i}"${r.used ? ' checked' : ''}>
      <span class="code">${esc(a.function_code)}</span> <b>${esc(r.m)}</b></label>
      <span class="muted">· ${esc(t(a.role))}</span></div>`;
    const foot = `${others ? `<div class="myb muted small myexp">${esc(others)}</div>` : ''}<div class="mywarn" id="my-w${r.i}"></div>`;
    if (r.rtu) return `<div class="myrow" data-i="${r.i}">${head}<div class="myb muted">${t('база RTU — своей пропорции нет, только отметка «использую»')}${r.my?.note ? ` · ${t('заметка:')} ${esc(r.my.note)}` : ''}</div>${foot}</div>`;
    return `<div class="myrow" data-i="${r.i}">${head}
      <div class="myb"><span class="muted">${t('база {r}', { r: esc(ratioText(a.base || a)) })}</span>${a.start_hint ? ` <span class="muted">· ${t('начинать с {s}', { s: txh(a, 'start_hint', esc, true) })}</span>` : ''}</div>
      <div class="myin"><span>${t('моя 1:')}</span><input type="text" inputmode="numeric" data-w="${r.i}" value="${esc(r.w)}" placeholder="${esc(t('база'))}" aria-label="${esc(t('своя, 1:N'))}">
        <span class="muted">… 1:</span><input type="text" inputmode="numeric" data-s="${r.i}" value="${esc(r.s)}" placeholder="—" aria-label="${esc(t('крепче, по желанию'))}">
        ${r.my?.note ? `<span class="muted small">${t('заметка:')} ${esc(r.my.note)}</span>` : ''}</div>
      ${foot}</div>`;
  }

  const $ = id => document.getElementById(id);
  const vals = r => r.rtu ? null : parseRow(r.w, r.s);
  const setUsed = (r, on) => { r.used = on; const c = $view.querySelector(`[data-u="${r.i}"]`); if (c) c.checked = on; };
  const setNums = (r, w, sv) => {
    r.w = w; r.s = sv;
    const iw = $view.querySelector(`[data-w="${r.i}"]`), is = $view.querySelector(`[data-s="${r.i}"]`);
    if (iw) iw.value = w; if (is) is.value = sv;
  };
  function warnRow(r) {
    const el = $('my-w' + r.i); if (!el) return;
    const v = vals(r);
    if (v?.err) { el.innerHTML = `<span class="cwarn">${esc(v.err)}</span>`; return; }
    el.innerHTML = r.used ? warnings(p, r.a, v).map(x => `<span class="${x.hard ? 'cwarn' : 'muted'}">${esc(x.t)}</span>`).join(' · ') : '';
  }
  rows.forEach(warnRow);

  const $ed = $view.querySelector('.myedit');
  $ed.addEventListener('input', ev => {
    const el = ev.target, i = el.dataset.w ?? el.dataset.s;
    if (i == null) return;
    const r = rows[+i];
    if (el.dataset.w != null) r.w = el.value; else r.s = el.value;
    if ((r.w.trim() || r.s.trim()) && !r.used) setUsed(r, true);       // вписал число — значит, использую
    warnRow(r);
  });
  $ed.addEventListener('change', ev => {
    const el = ev.target;
    if (el.id === 'my-priv') { priv = el.checked; return; }
    if (el.dataset.u == null) return;
    const r = rows[+el.dataset.u];
    r.used = el.checked;
    if (!r.used) setNums(r, '', '');                                     // снял — пропорция уходит вместе с отметкой
    warnRow(r);
  });
  $('my-on').onclick = () => { for (const r of rows) setUsed(r, true); rows.forEach(warnRow); };
  $('my-fill').onclick = () => {
    const v = parseRow($('my-all').value, '');
    if (!v || v.err) { $('my-err').textContent = v?.err ? t('Отмеченным: {e}', { e: v.err }) : t('Отмеченным: впишите число N в «1:N».'); return; }
    $('my-err').textContent = '';
    let n = 0;
    for (const r of rows) if (r.used && !r.rtu && !r.w.trim() && !r.s.trim()) { setNums(r, String(v.w), ''); warnRow(r); n++; }
    if (!n) $('my-err').textContent = t('Отмеченных строк без числа нет — вписано ничего.');
  };
  $('my-clr').onclick = () => { for (const r of rows) { setUsed(r, false); setNums(r, '', ''); warnRow(r); } };

  $('my-save').onclick = async () => {
    const bad = rows.filter(r => r.used && vals(r)?.err);
    if (bad.length) { $('my-err').textContent = t('Не число в строках: {r}.', { r: bad.map(r => `${r.a.function_code} ${r.m}`).join(', ') }); return; }
    const up = [], del = [];
    for (const r of rows) {
      const my = r.my;
      if (!r.used) { if (my) del.push(my.id); continue; }
      const v = vals(r);
      const w = r.rtu ? (my?.ratio_weak ?? null) : v ? v.w : null, sv = r.rtu ? (my?.ratio_strong ?? null) : v ? v.s : null;
      if (my && my.ratio_weak === w && my.ratio_strong === sv && !!my.private === priv) continue;
      up.push({ owner_id: ctx.uid, application_id: r.a.id, ratio_weak: w, ratio_strong: sv, note: my?.note ?? null, private: priv });
    }
    if (!up.length && !del.length) { dirty = () => false; location.hash = back; return; }
    const $b = $('my-save'); $b.disabled = true; $b.textContent = t('Сохраняю…'); $('my-err').textContent = '';
    try {
      if (del.length) { const { error } = await ctx.sb.from('my_ratios').delete().in('id', del); if (error) throw error; }
      if (up.length) {
        const { error } = await ctx.sb.from('my_ratios').upsert(up, { onConflict: 'owner_id,application_id' });
        if (error) throw error;
      }
    } catch (e) {
      $b.disabled = false; $b.textContent = t('Сохранить');
      const old = /private/.test(e.message || '');
      $('my-err').textContent = old ? t('База старая: запустить 25_prices_experience.sql (SQL Editor, роль postgres).')
        : t('Не сохранилось: {e}', { e: e.message || e }) + (del.length && up.length ? t(' (часть могла записаться — откройте заново)') : '');
      return;
    }
    dirty = () => false;
    await ctx.reload();
    const n = rows.filter(r => r.used).length;
    ctx.flash(n ? t('Опыт сохранён: отмечено {n} из {m} строк', { n, m: rows.length }) + (priv ? t(', только себе') : '') + '.' : t('Опыт по средству убран — везде база.'));
    ctx.go(back);
  };
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- обзор в Профиле
export function mountMyList(el) {
  const db = ctx.db();
  if (!el || !db) return;
  const items = db.list.map(p => ({ p, apps: p.apps.filter(a => a.my) })).filter(x => x.apps.length);
  const sec = document.createElement('section');
  sec.className = 'mylistp';
  sec.innerHTML = `<h2>${t('Мой опыт')}</h2>${items.length ? items.map(({ p, apps }) => {
    const rows = apps.map(a => ({ a, ...place(a, db) }))
      .sort((x, y) => x.zr - y.zr || fnIdx(x.a.function_code) - fnIdx(y.a.function_code) || x.m.localeCompare(y.m, 'ru'));
    const priv = apps.some(a => a.my.private);
    return `<div class="mypp"><div><a href="#/p/${esc(p.code)}"><b>${esc(p.name)}</b></a>${priv ? ` <span class="muted">· ${t('только себе')}</span>` : ''}
      <a class="h2link" href="#/p/${esc(p.code)}/my">${t('править')}</a></div>
      <ul>${rows.map(r => `<li><span class="code">${esc(r.a.function_code)}</span> ${esc(r.z)}: ${esc(r.m)} —
        <b>${esc(r.a.base ? ratioText(r.a) : expText(r.a.my, r.a.is_rtu))}</b>${r.a.base ? ` <span class="muted">· ${t('база {r}', { r: esc(ratioText(r.a.base)) })}</span>` : ''}</li>`).join('')}</ul></div>`;
  }).join('') : `<p class="muted">${t('Пока нет. Опыт отмечается в карточке средства: «Применение» › «мой опыт».')}</p>`}`;
  el.appendChild(sec);
}
