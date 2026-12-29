// WWDC · «Подбор» (pick.js, 0.22): место (зона × материал, функция — по желанию) → средства по черёду (0.56; до того «острота»).
// Решено 19.12 (пользователь): замен и лестниц нет — «что чем заменить» видно здесь. Отдельная вкладка (#/pick).
// На месте по каждой функции:
//   1) с полок — моей и группы («показывать группе», в наличии, кол-во > 0): мягкие и сильнее
//      (черёд 1–2; не заданный — как 1, без знака), внутри — черёд, роль, моё раньше, название;
//   2) черта «крайний случай» — то же с черёдом 3;
//   3) «в базе, ни у кого нет» — свёрнуто, по тем же правилам.
// «Осторожно» средства на этом материале / месте — строкой у средства; «нельзя» — ниже на розовом:
// все средства с полок (моей и группы) с запретом на этот материал («везде») или на эту поверхность —
// функция не важна (MultiX на коже: CLN там нет, а запрет знать надо); выбрана функция — только с ней. Запреты словами (без материала и поверхности) не сопоставляются.
// Выбор живёт в адресе: #/pick/<зона>/<материал>/<функция>; без адреса — последний выбор (sessionStorage).

import { strOf, strHtml, STR_NAME, SHARP_MARK, sharpOf, sharpHtml, polText } from './strength.js';
import { expLine, myMark } from './myratio.js';   // 0.35: опыт группы под средством
import { t, vol, rz, rm, rf, txh, txp } from './i18n.js';   // 0.48; 0.51 — справочники

const FN_ORDER = ['RW','WW','DA','QDE','QDI','GL','CL','APC','PW','DEC','PREP','CLN','DRS','PROT','POL','MF','ODR'];
const ROLE = { 'основной': 0, 'допустимый': 1 };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const fnIdx = c => { const i = FN_ORDER.indexOf(c); return i < 0 ? 999 : i; };
const r1 = n => n === 0 ? t('без разб.') : '1:' + n;
const KEY = 'wwdc.pick';

export function ratioText(a) {
  if (a.ratio_note) return txp(a, 'ratio_note');   // 0.52
  if (a.is_rtu) return 'RTU';
  const w = a.ratio_weak, s = a.ratio_strong;
  if (w == null && s == null) return '';
  if (w == null || s == null || w === s) return r1(w ?? s);
  return r1(w) + ' … ' + r1(s);                     // от слабой к крепкой
}

const inStock = s => s.status === 'в наличии' && s.qty > 0;

// ---------------------------------------------------------------- чистая логика (проверяется отдельно)
// db: каталог из app.js (list, surfaces). Возвращает { surf, fns: [{code, shelf, hard, base}], no }
export function pickAt(db, zoneId, matId, fnCode) {
  const surf = db.surfaces.find(s => !s.archived && s.zone?.id === zoneId && s.material?.id === matId);
  if (!surf) return { surf: null, fns: [], no: [] };
  const prods = db.list.filter(p => !p.archived_at);
  const rows = [];
  for (const p of prods) for (const a of p.apps)
    if (a.surface_id === surf.id && (!fnCode || a.function_code === fnCode)) rows.push(mkRow(p, a, surf, matId));
  const codes = [...new Set(rows.map(r => r.a.function_code))].sort((x, y) => fnIdx(x) - fnIdx(y) || x.localeCompare(y));
  const sort = (x, y) => x.str - y.str || (ROLE[x.a.role] ?? 9) - (ROLE[y.a.role] ?? 9)
    || (y.mine ? 1 : 0) - (x.mine ? 1 : 0) || x.p.name.localeCompare(y.p.name, 'ru');
  const fns = codes.map(code => {
    const rs = rows.filter(r => r.a.function_code === code).sort(sort);
    const has = r => r.mine || r.group.length;
    return { code,
      shelf: rs.filter(r => has(r) && r.str < 3),
      hard: rs.filter(r => has(r) && r.str >= 3),
      base: rs.filter(r => !has(r)) };
  });
  // «нельзя»: средства с полок (моей и группы) с запретом сюда; выбрана функция — только с ней
  const no = prods.filter(p => (p.onShelf || p.group.some(inStock)) && (!fnCode || p.codes?.includes(fnCode)))
    .map(p => ({ p, rs: p.restr.filter(r => r.kind === 'нельзя' && (r.surface?.id === surf.id || (!r.surface && r.material?.id === matId))) }))
    .filter(x => x.rs.length)
    .sort((x, y) => x.p.name.localeCompare(y.p.name, 'ru'));
  return { surf, fns, no };
}

function mkRow(p, a, surf, matId) {
  const care = p.restr.filter(r => r.kind === 'осторожно' && (r.surface?.id === surf.id || (!r.surface && r.material?.id === matId)));
  return { p, a, str: strOf(a), mine: !!p.onShelf,
    myVols: p.mine.filter(inStock).map(s => s.volume).filter(Boolean),
    group: p.group.filter(inStock), care };
}

// ---------------------------------------------------------------- экран
export function showPick($v, db, path) {
  const zones = new Map();                                   // зона → [поверхности]
  for (const s of db.surfaces) {
    if (s.archived || !s.zone || !s.material) continue;
    if (!zones.has(s.zone.id)) zones.set(s.zone.id, { z: s.zone, surfs: [] });
    zones.get(s.zone.id).surfs.push(s);
  }
  const live = db.list.filter(p => !p.archived_at);
  const nAt = new Map();                                     // поверхность → число средств (любой функции)
  for (const p of live) for (const sid of new Set(p.apps.map(a => a.surface_id))) nAt.set(sid, (nAt.get(sid) || 0) + 1);
  const zList = [...zones.values()].sort((a, b) => a.z.id - b.z.id);

  // выбор: из адреса, иначе — последний
  let [zid, mid, fn] = path;
  if (zid == null) { try { [zid, mid, fn] = JSON.parse(sessionStorage.getItem(KEY)) || []; } catch {} }
  const sel = { z: zones.has(zid) ? zid : null, m: null, f: null };
  const mats = () => sel.z ? zones.get(sel.z).surfs.slice().sort((a, b) => a.material.name.localeCompare(b.material.name, 'ru')) : [];
  if (sel.z) {
    const ms = mats();
    sel.m = ms.some(s => s.material.id === mid) ? mid : ms.length === 1 ? ms[0].material.id : null;
    sel.f = fn || null;
  }

  const save = () => {
    const h = '#/pick' + (sel.z ? `/${sel.z}` + (sel.m ? `/${sel.m}` + (sel.f ? `/${sel.f}` : '') : '') : '');
    history.replaceState(null, '', h);
    try { sessionStorage.setItem(KEY, JSON.stringify([sel.z, sel.m, sel.f])); } catch {}
  };

  const draw = () => {
    save();
    const ms = mats();
    const res = sel.z && sel.m ? pickAt(db, sel.z, sel.m, null) : null;
    if (res && sel.f && !res.fns.some(f => f.code === sel.f)) sel.f = null, save();
    const shown = res ? (sel.f ? pickAt(db, sel.z, sel.m, sel.f) : res) : null;
    const zName = sel.z ? rz(zones.get(sel.z).z.name) : '', mName = sel.m ? rm(ms.find(s => s.material.id === sel.m)?.material.name) : '';

    $v.innerHTML = `
      <div class="pick">
        <h1 class="ph">${t('Подбор')}</h1>
        <div class="pk-step"><span class="pk-l">${t('Зона')}</span><div class="chips">${zList.map(({ z }) =>
          `<button type="button" class="code${sel.z === z.id ? ' on' : ''}" data-z="${z.id}">${esc(rz(z.name))}</button>`).join('')}</div></div>
        ${sel.z ? `<div class="pk-step"><span class="pk-l">${t('Материал')}</span><div class="chips">${ms.map(s =>
          `<button type="button" class="code${sel.m === s.material.id ? ' on' : ''}${nAt.get(s.id) ? '' : ' none'}" data-m="${s.material.id}"${nAt.get(s.id) ? '' : ` title="${esc(t('средств в базе нет'))}"`}>${esc(rm(s.material.name))}</button>`).join('')}</div></div>` : ''}
        ${res && res.fns.length > 1 ? `<div class="pk-step"><span class="pk-l">${t('Функция')}</span><div class="chips">
          <button type="button" class="code${sel.f ? '' : ' on'}" data-f="">${t('все')}</button>${res.fns.map(f => {
            const n = f.shelf.length + f.hard.length + f.base.length;
            return `<button type="button" class="code${sel.f === f.code ? ' on' : ''}" data-f="${esc(f.code)}" title="${esc(rf(f.code, db.fn.get(f.code)?.name || ''))}">${esc(f.code)} <span class="muted">${n}</span></button>`;
          }).join('')}</div></div>` : ''}
        <div id="pk-out">${!sel.z ? `<p class="muted">${t('Выберите зону и материал.')}</p>`
          : !sel.m ? `<p class="muted">${t('Выберите материал.')}</p>`
          : resultHtml(shown, db, zName, mName)}</div>
      </div>`;
  };

  $v.onclick = ev => {
    const b = ev.target.closest('button[data-z],button[data-m],button[data-f]'); if (!b) return;
    if (b.dataset.z != null) { const z = +b.dataset.z; if (sel.z !== z) { sel.z = z; const ms = mats(); sel.m = ms.length === 1 ? ms[0].material.id : null; sel.f = null; } }
    else if (b.dataset.m != null) { const m = +b.dataset.m; if (sel.m !== m) { sel.m = m; } }
    else sel.f = b.dataset.f || null;
    draw();
  };
  draw();
  window.scrollTo(0, 0);
}

function resultHtml(res, db, zName, mName) {
  const place = `${esc(zName)}: ${esc(mName)}`;
  if (!res.surf) return `<p class="muted">${t('Такой поверхности нет.')}</p>`;
  const all = res.fns.flatMap(f => [...f.shelf, ...f.hard, ...f.base]);
  const legend = [
    all.some(r => r.a.strength) ? `${t('Черёд — с чего начать на этом месте:')} ${[1, 2, 3].map(s => `${s} — ${t(STR_NAME[s])}`).join(' · ')}${t('; без знака — не задан (как первый).')}` : '',
    all.some(r => sharpOf(r.p, r.a).length) ? t('{m} — острота: насколько крепко развести это средство; разные средства по ней не сравниваются.', { m: SHARP_MARK.join(' ') }) : ''
  ].filter(Boolean).map(x => `<p class="hint pk-leg">${x}</p>`).join('');
  const fnsHtml = res.fns.map(f => {
    const name = rf(f.code, db.fn.get(f.code)?.name || '');
    const list = rs => `<ul class="pk-list">${rs.map(rowHtml).join('')}</ul>`;
    return `<section class="pk-fn">
      <h2><span class="code">${esc(f.code)}</span> ${esc(name)}</h2>
      ${f.shelf.length ? list(f.shelf) : f.hard.length ? '' : `<p class="muted pk-empty">${t('На полках нет.')}</p>`}
      ${f.hard.length ? `<div class="pk-line">${t('крайний случай — сначала то, что выше')}</div>${list(f.hard)}` : ''}
      ${f.base.length ? `<details class="pk-base"><summary>${t('В базе, ни у кого нет · {n}', { n: f.base.length })}</summary>${list(f.base)}</details>` : ''}
    </section>`;
  }).join('');
  const noHtml = res.no.length ? `<div class="no pk-no"><b>${t('Нельзя на «{p}»:', { p: place })}</b> ${res.no.map(({ p, rs }) => {
    const bits = rs.flatMap(r => [r.note ? txp(r, 'note') : null, r.max_strength ? t('не крепче 1:{n}', { n: r.max_strength }) : null]).filter(Boolean);
    return `<a href="#/p/${esc(p.code)}">${esc(p.name)}</a>${bits.length ? ` (${esc(bits.join(', '))})` : ''}`;
  }).join('; ')}</div>` : '';
  if (!res.fns.length) return `<p class="muted">${t('На «{p}» в «Применении» средств нет.', { p: place })}</p>${noHtml}`;
  return legend + fnsHtml + noHtml;
}

function rowHtml(r) {
  const { p, a } = r;
  const where = [
    r.mine ? `<span class="tag mine">${t('у меня')}${r.myVols.length ? ' · ' + esc(r.myVols.map(vol).join(', ')) : ''}</span>` : '',
    ...r.group.map(s => `<span class="tag" title="${esc(t('полка участника'))}">${esc(s.who)}${s.volume ? ' · ' + esc(vol(s.volume)) : ''}</span>`)
  ].join('');
  const rt = ratioText(a);
  const care = r.care.map(c => [c.note ? txp(c, 'note') : null, c.max_strength ? t('не крепче 1:{n}', { n: c.max_strength }) : null].filter(Boolean).join(', ')).filter(Boolean);
  return `<li class="pk-row s${r.str}">
    <div class="pk-top"><a href="#/p/${esc(p.code)}" class="pk-n">${esc(p.name)}</a>${a.strength ? ' ' + strHtml(a.strength) : ''}${a.role === 'допустимый' ? ` <span class="muted">· ${t('допустимый')}</span>` : ''}</div>
    <div class="pk-meta">${rt ? `<b>${a.base ? t('моя {r}', { r: esc(rt) }) : esc(rt)}</b>` : ''}${a.base ? ` <span class="muted">· ${t('база {r}', { r: esc(ratioText(a.base) || '—') })}</span>` : ''}${a.start_hint ? ` <span class="muted">· ${t('начинать с {s}', { s: txh(a, 'start_hint', esc, true) })}</span>` : ''}${where ? ` ${where}` : ''}</div>
    ${sharpHtml(sharpOf(p, a))}${a.function_code === 'POL' && polText(p) ? `<div class="muted pk-c">${esc(polText(p))}</div>` : ''}
    ${care.length ? `<div class="careful">${t('Осторожно:')} ${esc(care.join('; '))}</div>` : ''}
    ${myMark(a) || expLine(a) ? `<div class="muted pk-c pk-exp">${esc([myMark(a), expLine(a)].filter(Boolean).join(' · '))}</div>` : ''}
    ${a.comment ? `<div class="muted pk-c">${txh(a, 'comment', esc, true)}</div>` : ''}
  </li>`;
}
