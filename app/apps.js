// WWDC · правка «Применения» средства (apps.js, 0.20; 0.21 — острота вместо «замены») — владелец и модераторы. #/p/<код>/apps
// Сохранение — одной функцией базы save_applications (17_applications_edit.sql): все строки средства разом,
// список становится ровно таким, как в форме; кто-то правил за это время — отказ.
// Правила (план 18.12, шаг 2; решено Claude по умолчанию 19.12):
//   * в форме строки сгруппированы, как на карточке: одна «строка» = функция, роль, пропорция, «начинать с»,
//     комментарий — и галочки материалов зоны; в базе это по строке на материал (A…);
//   * на одном месте (функция × поверхность) — одна строка: основной или допустимый (0.21: «замены» нет);
//   * черёд (0.56; до того «острота», столбец strength): 1 — начать, 2 — если не справилось, 3 — крайний случай;
//     порядок средств внутри места, пусто — не задан (как 1). Острота — пропорции одного средства (strength.js);
//   * POL (0.56): класс, Cut, Gloss — у средства, save_pol ДО save_applications (47_pol_class.sql);
//   * материал, перенесённый из одной строки в другую, сохраняет свою запись (код A…, «свои пропорции»);
//   * строку, на которой у кого-то «своя пропорция», база убрать не даст (поправить — можно);
//   * источник и «проверено» — служебное; если у материалов строки они разные и их не трогали — не трогаются;
//   * «мл на 1 л» убран из базы (18_drop_ml_per_l.sql); таблицы замен и лестниц — тоже (19_strength.sql).
// 0.29 (формы внесения, 19.12): «Взять строки у похожего средства» — функция → средство → «взять»:
//   его строки этой функции встают в форму новыми строками (зоны, материалы, роль, пропорция, «словами»);
//   острота, «начинать с», комментарий, источник, «проверено» — не берутся (это про то средство);
//   места, где у этой функции строка уже есть, пропускаются; у RTU-средства строки ставятся RTU,
//   у концентрата из RTU-образца — пропорция пустая. Блок открыт, пока «Применения» нет.
//   Заявка «новое средство» с тем же названием — её текст сверху формы (чтобы не держать во вкладке).
// 0.39 (29_forms.sql, пользователь 20.12): галочки «проверено» больше нет (как в паспорте, 26) — вместо неё
//   строка сверки (checked_*, только показ). Источник — текст / в процессе / без источника (source_none).
//   В заявке «новое средство» друг может дать «где и как» (функция, зона, материалы, пропорция) —
//   «взять строки из заявки» ставит их в форму (роль «основной», острота пустая — решает редактор).
// 0.53 (двуязычность, шаг 4, часть 2): под «пропорцией словами», «начинать с» и комментарием — поля «EN» (38_texts_en.sql).
//   Сохраняются после save_applications функцией save_texts_en: строка базы — по функции × поверхности (на месте одна).
//   Правка только английского — save_applications не зовётся. «Копия» строки берёт и английское; образец и заявка — нет.

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const ruDate = d => d ? new Date(d).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const FN_ORDER = ['RW','WW','DA','QDE','QDI','GL','CL','APC','PW','DEC','PREP','CLN','DRS','PROT','POL','MF','ODR'];
import { STR_NAME, ORDER_FNS, SHARP_MARK, sharpSteps, sharpHtml, noClass } from './strength.js';   // 0.56: острота — пропорции, черёд — порядок средств
import { t, rz, rm, rf, rsurf, enRow, enNo, enItem, enOrphan, saveTextsEn, enDone, enFail } from './i18n.js';   // 0.48; 0.51 — справочники; 0.53 — английские поля
const ROLES = ['основной', 'допустимый'];
const ROLE_ORDER = { 'основной': 0, 'допустимый': 1 };
const MIXED = Symbol('разное');
const fnIdx = c => { const i = FN_ORDER.indexOf(c); return i < 0 ? 99 : i; };

const ctx = { sb: null, role: '', db: () => null, reload: async () => {}, flash: () => {}, go: h => { location.hash = h; } };
export function setAppsCtx(c) { Object.assign(ctx, c); }
const isEditor = () => ctx.role === 'владелец' || ctx.role === 'модератор';

let dirty = () => false;
export function appsCanLeave() {
  if (!dirty()) return true;
  if (!confirm(t('«Применение» не сохранено. Уйти и потерять правку?'))) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

// 1:N → «1:N», 0 → «без разб.»; от слабой к крепкой
const r1 = n => n === 0 ? t('без разб.') : '1:' + n;
export function ratioPreview(g) {
  if (g.rtu) return g.note.trim() || 'RTU';
  const [w, s] = nums(g);
  const r = w == null && s == null ? '' : w == null || s == null || w === s ? r1(w ?? s) : r1(w) + ' … ' + r1(s);
  return g.note.trim() || r;
}
// поле пропорции: «20», «1:20», «0», «без» → число; пусто → null; иначе NaN
function num(v) {
  const x = String(v ?? '').trim().toLowerCase();
  if (!x) return null;
  if (/^(без|undil)/.test(x)) return 0;
  const m = x.match(/^(?:1\s*:\s*)?(\d+)$/);
  return m ? +m[1] : NaN;
}
function nums(g) {
  let w = num(g.w), s = num(g.s);
  if (w != null && s != null && !isNaN(w) && !isNaN(s) && w < s) [w, s] = [s, w];   // от слабой к крепкой — сами
  return [w, s];
}

// ---------------------------------------------------------------- форма
export function showAppsEdit($view, code) {
  const db = ctx.db();
  const p = db.byCode.get(code);
  const back = '#/p/' + code;
  if (!p) { $view.innerHTML = `<a class="back" href="#/cat">${t('← Средства')}</a><p>${t('Средства с кодом «{c}» нет.', { c: esc(code) })}</p>`; return; }
  if (!isEditor()) { $view.innerHTML = `<a class="back" href="${back}">← ${esc(p.name)}</a><p>${t('Править «Применение» могут владелец и модераторы. Предложить правку — «Заявки».')}</p>`; return; }
  if (p.archived_at) { location.hash = back; return; }

  const surfById = new Map(db.surfaces.map(s => [s.id, s]));
  const zoneId = new Map();                                   // имя зоны → id (по поверхностям)
  for (const s of db.surfaces) if (s.zone) zoneId.set(s.zone.name, s.zone.id);
  const zoneName = id => [...zoneId].find(([, v]) => v === id)?.[0] || '—';
  const zoneRank = id => { const i = db.zoneOrder.indexOf(zoneName(id)); return i < 0 ? 99 : i; };
  const used = new Set(p.apps.map(a => a.surface_id));
  const zoneSurfs = zid => db.surfaces.filter(s => s.zone?.id === zid && (!s.archived || used.has(s.id)))
    .sort((a, b) => a.material.name.localeCompare(b.material.name, 'ru'));
  const fns = [...db.fn.values()].sort((a, b) => fnIdx(a.code) - fnIdx(b.code) || a.code.localeCompare(b.code));

  // строки базы → группы, как на карточке
  let seq = 0;
  const groups = [];
  const byKey = new Map();
  const sorted = [...p.apps].sort((a, b) => (a.code || '').localeCompare(b.code || ''));
  for (const a0 of sorted) {
    const a = a0.base ? { ...a0, ...a0.base } : a0;           // 0.25: правим базу, а не свою пропорцию
    const zid = a.surface?.zone?.id ?? 0;
    const key = [zid, a.function_code, a.role, a.strength ?? '', a.is_rtu, a.ratio_weak ?? '', a.ratio_strong ?? '',
      a.ratio_note ?? '', a.start_hint ?? '', a.comment ?? '', a.ratio_note_en ?? '', a.start_hint_en ?? '', a.comment_en ?? ''].join('|');
    let g = byKey.get(key);
    if (!g) {
      g = { k: ++seq, zid, fn: a.function_code, role: a.role, str: a.strength ? String(a.strength) : '',
        rtu: !!a.is_rtu, w: a.ratio_weak != null ? String(a.ratio_weak) : '', s: a.ratio_strong != null ? String(a.ratio_strong) : '',
        note: a.ratio_note || '', start: a.start_hint || '', comment: a.comment || '',
        noteEn: a.ratio_note_en || '', startEn: a.start_hint_en || '', commentEn: a.comment_en || '',
        src: a.source || '', sn: !!a.source_none, chk: a.checked_at || '', chkAll: !!a.checked_at, surf: new Map() };
      byKey.set(key, g); groups.push(g);
    } else {
      if (g.src !== MIXED && g.src !== (a.source || '')) g.src = MIXED;
      if (g.sn !== MIXED && g.sn !== !!a.source_none) g.sn = MIXED;
      if (a.checked_at && a.checked_at > g.chk) g.chk = a.checked_at;
      if (!a.checked_at) g.chkAll = false;
    }
    g.surf.set(a.surface_id, a.id);                          // поверхность → запись базы
  }
  const ord = (a, b) => zoneRank(a.zid) - zoneRank(b.zid) || ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || fnIdx(a.fn) - fnIdx(b.fn);
  groups.sort(ord);
  const hasPol = 'pol_class' in p;                            // 0.56: 47_pol_class.sql
  const n1 = v => v == null ? '' : String(v).replace('.', ',');
  const f = { groups, substantive: false, pol: { c: p.pol_class || '', cut: n1(p.pol_cut), gloss: n1(p.pol_gloss) } };
  const isPol = () => f.groups.some(g => g.fn === 'POL');
  const polSnap = () => JSON.stringify([f.pol.c, f.pol.cut, f.pol.gloss].map(x => x.trim()));
  const polStart = polSnap();
  const polDirty = () => hasPol && isPol() && polSnap() !== polStart;
  const snapG = g => ({ ...g, k: 0, t: 0, chk: 0, chkAll: 0, srcText: 0, src: g.src === MIXED ? '~' : g.src, sn: g.sn === MIXED ? '~' : g.sn, surf: [...g.surf.keys()].sort() });
  const snap = () => JSON.stringify(f.groups.map(snapG).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
  const start = snap();
  dirty = () => snap() !== start || polDirty();
  // 0.53: английские поля — если в базе есть 38 (столбцы _en)
  const hasEn = 'description_en' in p;
  const snapMain = () => JSON.stringify(f.groups.map(g => ({ ...snapG(g), noteEn: 0, startEn: 0, commentEn: 0 })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
  const startMain = snapMain();
  const known = p.apps.map(a => ({ id: a.id, updated_at: a.updated_at }));
  const anyApp = db.list.flatMap(x => x.apps)[0];
  const no19 = !!anyApp && !('strength' in anyApp);           // база без 19_strength.sql: острота не сохранится
  const mainFn = (() => {
    const c = new Map(); for (const a of p.apps) c.set(a.function_code, (c.get(a.function_code) || 0) + 1);
    return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] || p.codes?.[0] || fns[0]?.code;
  })();
  const isRtuProd = p.form === 'Готов к применению (RTU)' || p.dilutable === false;
  const newGroup = (zid, from = null) => from
    ? { ...from, k: ++seq, surf: new Map([...from.surf.keys()].map(sid => [sid, null])),
        src: from.src === MIXED ? '' : from.src, sn: from.sn === MIXED ? false : from.sn, chk: '', chkAll: false }
    : { k: ++seq, zid, fn: mainFn, role: 'основной', str: '', rtu: isRtuProd, w: '', s: '', note: '', start: '', comment: '',
        noteEn: '', startEn: '', commentEn: '', src: '', sn: false, chk: '', chkAll: false, surf: new Map() };

  const usedZones = () => [...new Set(f.groups.map(g => g.zid))].sort((a, b) => zoneRank(a) - zoneRank(b));
  const allZones = [...new Set(db.surfaces.filter(s => !s.archived && s.zone).map(s => s.zone.id))].sort((a, b) => zoneRank(a) - zoneRank(b));

  $view.innerHTML = `
    <a class="back" href="${back}">← ${esc(p.name)}</a>
    <form class="pedit appsedit" id="af" autocomplete="off">
      <div class="pcodebig">${esc(p.name)} <span class="muted">${t('· Применение')}</span></div>
      <div class="hint">${t('Строка — функция, роль и пропорция; галочки — материалы зоны, где так. Разные пропорции на разных материалах — разные строки («копия»).\n        На одном месте (функция × материал зоны) — одна строка. Пропорции — от слабой к крепкой: 1:30 … 1:5; 0 — без разбавления.\n        Острота {m1} {m2} {m3} считается сама по пропорциям APC и CLN: от «начинать с» до самой крепкой.\n        Черёд — порядок разных средств на одном месте: 1 — начать, 2 — если не справилось, 3 — крайний случай; пусто — не задан.', { m1: SHARP_MARK[0], m2: SHARP_MARK[1], m3: SHARP_MARK[2] })}</div>
      ${hasEn ? '' : enNo()}
      ${no19 ? `<div class="cwarn">${t('В базе ещё нет черёда — сначала запустить 19_strength.sql, потом править.')}</div>` : ''}
      <div id="a-req"></div>
      <details class="tmpl" id="a-tmpl"${p.apps.length ? '' : ' open'}>
        <summary>${t('Взять строки у похожего средства')}</summary>
        <div class="hint">${t('Функция → средство → «взять»: его строки этой функции встанут в форму — зоны, материалы, роль, пропорция. Черёд, «начинать с», комментарий, источник не берутся. Пропорции проверить по своей бутылке.')}</div>
        <div class="codes" id="t-fns"></div>
        <ul class="list tlist" id="t-list"></ul>
        <div class="flash" id="t-done" hidden></div>
      </details>
      <div class="polbox" id="a-pol" hidden>
        <div class="zone">${t('POL — место в полировке')}</div>
        ${hasPol ? `<div class="pol3">
          <label>${t('Класс — словами производителя')}<input type="text" id="pol-c" list="pol-list" maxlength="80" value="${esc(f.pol.c)}" placeholder="finishing polish, medium cut…"></label>
          <label>Cut<input type="text" id="pol-cut" inputmode="decimal" maxlength="5" value="${esc(f.pol.cut)}"></label>
          <label>Gloss<input type="text" id="pol-gloss" inputmode="decimal" maxlength="5" value="${esc(f.pol.gloss)}"></label>
        </div>
        <datalist id="pol-list">${[...new Set(db.list.map(x => x.pol_class).filter(x => x && !noClass(x)))].sort((a, b) => a.localeCompare(b)).map(x => `<option value="${esc(x)}"></option>`).join('')}</datalist>
        <div class="hint">${t('Одно на средство, с этикетки. Класса у производителя нет — поставьте «-». Cut и Gloss — если указаны; шкалы у брендов разные, между собой не сравниваются.')}</div>`
        : `<div class="cwarn">${t('В базе ещё нет класса полироли — запустить 47_pol_class.sql.')}</div>`}
      </div>
      <div class="asum muted" id="a-sum"></div>
      <div id="a-zones"></div>
      <div class="aadd">
        <select id="a-zone" aria-label="${esc(t('Зона'))}"><option value="">${t('+ строка в зону…')}</option>${allZones.map(z => `<option value="${z}">${esc(rz(zoneName(z)))}</option>`).join('')}</select>
      </div>
      <label class="check sub"><input type="checkbox" id="a-subst"><span>${t('Правка по существу — дата «ред.» на печатной карточке станет сегодняшней, карточку перепечатать')}
        <span class="muted">(${t('сейчас: {d}', { d: p.changed_on ? t('ред. {d}', { d: ruDate(p.changed_on) }) : t('без даты') })})</span></span></label>
      <div class="actions">
        <button class="btn" type="submit" id="a-save">${t('Сохранить')}</button>
        <a class="btn ghost" href="${back}">${t('Отмена')}</a>
      </div>
      <div class="err" id="a-err"></div>
    </form>`;

  const $ = id => document.getElementById(id);
  const form = $('af');
  const restrHit = g => {
    const out = [];
    const sids = [...g.surf.keys()];
    const mids = new Set(sids.map(id => surfById.get(id)?.material?.id));
    const [, s] = nums(g);
    for (const r of p.restr) {
      const hit = r.surface_id ? sids.includes(r.surface_id) : r.material_id ? mids.has(r.material_id) : false;
      if (!hit) continue;
      const where = r.surface ? rsurf(r.surface.zone?.name, r.surface.material?.name) : rm(r.material?.name);
      if (r.kind === 'нельзя') out.push(t('у средства «Не на: {w}»', { w: where }));
      else if (r.max_strength && !g.rtu && s != null && !isNaN(s) && s < r.max_strength)
        out.push(t('крепче, чем «осторожно: {w} — не крепче 1:{n}»', { w: where, n: r.max_strength }));
    }
    return out;
  };
  const dupes = () => {
    const seen = new Map(), out = new Set();
    for (const g of f.groups) for (const sid of g.surf.keys()) {
      const k = g.fn + '|' + sid;
      if (seen.has(k) && seen.get(k) !== g.k) out.add(k); else seen.set(k, g.k);
    }
    return out;
  };

  // 0.56: ступени остроты — живьём; «не крепче 1:N» — самое строгое из отмеченных материалов
  const sharpG = g => {
    const [w, s] = nums(g), sids = [...g.surf.keys()], mids = new Set(sids.map(id => surfById.get(id)?.material?.id));
    const lim = p.restr.filter(r => r.kind === 'осторожно' && r.max_strength
      && (r.surface_id ? sids.includes(r.surface_id) : mids.has(r.material_id))).map(r => r.max_strength);
    return sharpHtml(sharpSteps({ fn: g.fn, rtu: g.rtu, w, s, start: g.start }, lim.length ? Math.max(...lim) : null));
  };
  function groupHtml(g, dup) {
    const ss = zoneSurfs(g.zid);
    const warn = restrHit(g);
    const myDup = [...g.surf.keys()].filter(sid => dup.has(g.fn + '|' + sid)).map(sid => rm(surfById.get(sid)?.material?.name));
    return `<div class="rrow arow" data-k="${g.k}">
      <div class="rtop">
        <select data-f="fn" aria-label="${esc(t('Функция'))}">${fns.map(x => `<option value="${esc(x.code)}"${x.code === g.fn ? ' selected' : ''}>${esc(x.code)}${x.name && x.name !== x.code ? ' — ' + esc(rf(x.code, x.name)) : ''}</option>`).join('')}</select>
        <span class="seg">${ROLES.map(r => `<button type="button" data-role="${r}" class="${g.role === r ? 'on' : ''}">${t(r)}</button>`).join('')}</span>
        <span class="abtn"><button type="button" class="acopy" title="${esc(t('копия — для другой пропорции на других материалах'))}">${t('копия')}</button><button type="button" class="rdel" title="${esc(t('убрать строку'))}" aria-label="${esc(t('убрать строку'))}">✕</button></span>
      </div>
      ${ORDER_FNS.includes(g.fn) || g.str ? `<div class="astr"><span class="muted">${t('черёд')}</span> <span class="seg">${['', '1', '2', '3'].map(v => `<button type="button" data-str="${v}" class="${g.str === v ? 'on' : ''}" title="${esc(v ? t(STR_NAME[v]) : t('не задан (как первый)'))}">${v || '—'}</button>`).join('')}</span>${g.str ? ` <span class="muted">${esc(t(STR_NAME[g.str]))}</span>` : ''}</div>` : ''}
      <div class="covmats">${ss.map(s => `<label class="check"><input type="checkbox" data-s="${s.id}"${g.surf.has(s.id) ? ' checked' : ''}> ${esc(rm(s.material.name))}${s.archived ? ` <span class="muted">${t('(в архиве)')}</span>` : ''}</label>`).join('')}</div>
      <div class="aratio">
        <span class="seg"><button type="button" data-rtu="0" class="${g.rtu ? '' : 'on'}">${t('разбавляется')}</button><button type="button" data-rtu="1" class="${g.rtu ? 'on' : ''}">RTU</button></span>
        ${g.rtu ? '' : `<span class="anum">1:<input type="text" data-f="w" inputmode="numeric" value="${esc(g.w)}" placeholder="30" aria-label="${esc(t('самая слабая 1:N'))}"> … 1:<input type="text" data-f="s" inputmode="numeric" value="${esc(g.s)}" placeholder="5" aria-label="${esc(t('самая крепкая 1:N'))}"></span>`}
        <span class="aprev" data-prev>${esc(ratioPreview(g))}</span>
        <span data-sharp>${sharpG(g)}</span>
      </div>
      <input type="text" data-f="note" value="${esc(g.note)}" placeholder="${esc(t('пропорция словами — если в числа не укладывается (1:20 → 1:15 → 1:10 → 1:5); на карточке — вместо чисел'))}">
      ${hasEn ? enRow('data-f="noteEn"', g.noteEn, { area: false }) : ''}
      ${hasEn ? `<div class="two">
        <div><input type="text" data-f="start" value="${esc(g.start)}" placeholder="${esc(t('начинать с (1:30, при сильной грязи крепче)'))}">${enRow('data-f="startEn"', g.startEn, { area: false })}</div>
        <div><input type="text" data-f="comment" value="${esc(g.comment)}" placeholder="${esc(t('комментарий'))}">${enRow('data-f="commentEn"', g.commentEn, { area: false })}</div>
      </div>` : `<div class="two">
        <input type="text" data-f="start" value="${esc(g.start)}" placeholder="${esc(t('начинать с (1:30, при сильной грязи крепче)'))}">
        <input type="text" data-f="comment" value="${esc(g.comment)}" placeholder="${esc(t('комментарий'))}">
      </div>`}
      <details class="more"><summary>${t('источник — {s}', { s: esc(srcSum(g)) })}</summary>
        <span class="seg" data-srcst>${[['text', 'текст'], ['wip', 'в процессе'], ['none', 'без источника']].map(([v, w]) =>
          `<button type="button" data-srcst="${v}" class="${srcSt(g) === v ? 'on' : ''}">${t(w)}</button>`).join('')}</span>
        ${srcSt(g) === 'text' || srcSt(g) === MIXED ? `<input type="text" data-f="src" value="${g.src === MIXED ? '' : esc(g.src)}" placeholder="${esc(srcSt(g) === MIXED ? t('у материалов разное — не трогать или вписать одно на все') : t('откуда: производитель, опыт, ссылка'))}">` : ''}
        <div class="hint">${g.chk ? `${t('Сверено с производителем {d}', { d: esc(ruDate(g.chk)) })}${g.chkAll ? '' : t(' (не все материалы строки)')}` : t('С производителем не сверено')} ${t('— сверку ставит отчёт сверки, не форма.')}</div>
      </details>
      ${myDup.length ? `<div class="cwarn">${t('Дважды одно место: {f} × {m} — уже в другой строке (на месте — одна строка). Оставьте в одной.', { f: esc(g.fn), m: esc(myDup.join(', ')) })}</div>` : ''}
      ${!g.surf.size ? `<div class="cwarn">${t('Не отмечено ни одного материала — строка не сохранится.')}</div>` : ''}
      ${warn.map(w => `<div class="cwarn">⚠ ${esc(w)}</div>`).join('')}
    </div>`;
  }

  function srcSt(g) {                                         // текст / в процессе / без источника; MIXED — у материалов разное
    if (g.sn === MIXED || g.src === MIXED) return MIXED;
    return g.sn ? 'none' : g.src.trim() ? 'text' : g.srcText ? 'text' : 'wip';
  }
  const srcSum = g => ({ text: g.src === MIXED ? t('разное') : g.src.trim() || t('текст'), wip: t('в процессе'), none: t('без источника') })[srcSt(g)] || t('у материалов разное');
  function draw() {
    const dup = dupes();
    const zs = usedZones();
    $('a-zones').innerHTML = zs.length ? zs.map(z => `
      <section class="azone" data-z="${z}">
        <div class="zone">${esc(rz(zoneName(z)))}</div>
        ${f.groups.filter(g => g.zid === z).map(g => groupHtml(g, dup)).join('')}
        <button class="btn ghost small" type="button" data-addz="${z}">${t('+ строка — {z}', { z: esc(rz(zoneName(z))) })}</button>
      </section>`).join('') : `<p class="muted">${t('«Применения» нет. Добавьте строку — выберите зону ниже.')}</p>`;
    summary();
  }
  function summary() {
    $('a-pol').hidden = !isPol();
    const rows = f.groups.reduce((n, g) => n + g.surf.size, 0);
    $('a-sum').textContent = t('Строк в форме: {g} · мест (функция × материал): {r} · было {b}', { g: f.groups.length, r: rows, b: p.apps.length });
  }
  const G = el => f.groups.find(g => g.k === +el.closest('.arow')?.dataset.k);
  const redrawRow = g => {
    if (!document.body.contains(form)) return;                // ушли со страницы, пока ждал таймер
    const el = $('a-zones').querySelector(`.arow[data-k="${g.k}"]`);
    const keep = document.activeElement && el?.contains(document.activeElement) ? document.activeElement.dataset.f : null;
    draw();
    const inp = keep && $('a-zones').querySelector(`.arow[data-k="${g.k}"] [data-f="${keep}"]`);
    if (inp) { inp.focus(); if (inp.setSelectionRange) { const n = inp.value.length; inp.setSelectionRange(n, n); } }
  };

  $('a-zones').onclick = e => {
    const add = e.target.closest('[data-addz]');
    if (add) { const g = newGroup(+add.dataset.addz); f.groups.push(g); f.groups.sort(ord); draw(); focusRow(g); return; }
    const g = G(e.target); if (!g) return;
    const rb = e.target.closest('[data-role]');
    if (rb) { g.role = rb.dataset.role; f.groups.sort(ord); draw(); return; }
    const sb = e.target.closest('[data-str]');
    if (sb) { g.str = sb.dataset.str; draw(); return; }
    const ss = e.target.closest('button[data-srcst]');
    if (ss) {
      const v = ss.dataset.srcst;
      if (g.src === MIXED) g.src = '';
      g.sn = v === 'none'; g.srcText = v === 'text';
      if (v !== 'text') g.src = '';
      draw();
      const row = $('a-zones').querySelector(`.arow[data-k="${g.k}"]`);
      if (row) { row.querySelector('details.more').open = true; if (v === 'text') row.querySelector('[data-f=src]')?.focus(); }
      return;
    }
    const tb = e.target.closest('[data-rtu]');
    if (tb) { g.rtu = tb.dataset.rtu === '1'; draw(); return; }
    if (e.target.closest('.acopy')) {
      const c = newGroup(g.zid, g); c.surf = new Map();
      f.groups.splice(f.groups.indexOf(g) + 1, 0, c); draw(); focusRow(c); return;
    }
    if (e.target.closest('.rdel')) {
      const has = [...g.surf.values()].some(Boolean);
      if (has && !confirm(t('Убрать строку {f} · {r} ({m})?', { f: g.fn, r: t(g.role), m: [...g.surf.keys()].map(s => rm(surfById.get(s)?.material?.name)).join(', ') }))) return;
      f.groups.splice(f.groups.indexOf(g), 1); draw();
    }
  };
  $('a-zones').onchange = e => {
    const g = G(e.target); if (!g) return;
    const sid = e.target.dataset.s;
    if (sid) { e.target.checked ? g.surf.set(+sid, null) : g.surf.delete(+sid); draw(); return; }
    const k = e.target.dataset.f;
    if (k === 'fn') { g.fn = e.target.value; if (!ORDER_FNS.includes(g.fn)) g.str = ''; f.groups.sort(ord); draw(); return; }
  };
  $('a-zones').oninput = e => {
    const g = G(e.target); const k = e.target.dataset.f; if (!g || !k) return;
    if (['w', 's', 'note', 'start', 'comment', 'src', 'noteEn', 'startEn', 'commentEn'].includes(k)) g[k] = e.target.value;
    if (k === 'w' || k === 's' || k === 'start') e.target.closest('.arow').querySelector('[data-sharp]').innerHTML = sharpG(g);
    if (k === 'w' || k === 's' || k === 'note') {
      e.target.closest('.arow').querySelector('[data-prev]').textContent = ratioPreview(g);
      clearTimeout(g.t); g.t = setTimeout(() => redrawRow(g), 600);   // предупреждения «не крепче» — после паузы
    }
  };
  $('a-zone').onchange = e => {
    const z = +e.target.value; e.target.value = ''; if (!z) return;
    const g = newGroup(z); f.groups.push(g); f.groups.sort(ord); draw(); focusRow(g);
  };
  if (hasPol) for (const [id, k] of [['pol-c', 'c'], ['pol-cut', 'cut'], ['pol-gloss', 'gloss']]) $(id).oninput = e => { f.pol[k] = e.target.value; };
  $('a-subst').onchange = e => { f.substantive = e.target.checked; };
  function focusRow(g) {
    const el = $('a-zones').querySelector(`.arow[data-k="${g.k}"]`);
    el?.scrollIntoView({ block: 'center' }); el?.querySelector('select')?.focus();
  }
  draw();

  // ---------------------------------------------------------------- образец: строки похожего средства
  const others = db.list.filter(x => x !== p && !x.archived_at && x.apps.length);
  const fnCount = new Map();
  for (const x of others) for (const c of new Set(x.apps.map(a => a.function_code))) fnCount.set(c, (fnCount.get(c) || 0) + 1);
  let tFn = p.apps.length ? '' : (p.codes?.[0] || '');
  const appGroups = (x, fn) => {                                // строки средства по функции → как на карточке
    const m = new Map();
    for (const a0 of x.apps.filter(a => a.function_code === fn)) {
      const a = a0.base ? { ...a0, ...a0.base } : a0;
      const zid = a.surface?.zone?.id ?? 0;
      const key = [zid, a.role, a.is_rtu, a.ratio_weak ?? '', a.ratio_strong ?? '', a.ratio_note ?? ''].join('|');
      if (!m.has(key)) m.set(key, { zid, role: a.role, rtu: !!a.is_rtu, w: a.ratio_weak, s: a.ratio_strong, note: a.ratio_note || '', sids: [] });
      m.get(key).sids.push(a.surface_id);
    }
    return [...m.values()].sort((a, b) => zoneRank(a.zid) - zoneRank(b.zid) || ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);
  };
  const tShort = g => `${rz(zoneName(g.zid))}: ${g.sids.map(sid => surfById.get(sid)?.material?.name).filter(Boolean).map(rm).join(', ')} — ${
    g.rtu ? (g.note || 'RTU') : ratioPreview({ rtu: false, w: g.w ?? '', s: g.s ?? '', note: g.note })}${g.role === 'допустимый' ? ' ' + t('(доп.)') : ''}`;
  function drawTmpl() {
    $('t-fns').innerHTML = [...fnCount].sort((a, b) => fnIdx(a[0]) - fnIdx(b[0])).map(([c, n]) =>
      `<button type="button" class="code${c === tFn ? ' on' : ''}" data-tf="${esc(c)}" title="${esc(rf(c, db.fn.get(c)?.name || ''))}">${esc(c)} · ${n}</button>`).join('');
    if (!tFn) { $('t-list').innerHTML = `<li class="empty">${t('Выберите функцию.')}</li>`; return; }
    const same = x => (x.form === p.form ? 0 : 1);
    const list = others.filter(x => x.apps.some(a => a.function_code === tFn))
      .sort((a, b) => same(a) - same(b) || a.name.localeCompare(b.name, 'ru'));
    $('t-list').innerHTML = list.map(x => `<li class="trow">
        <div><div class="name">${esc(x.name)}${x.form !== p.form ? ` <span class="muted small">· ${x.form === 'Концентрат' ? t('концентрат') : 'RTU'}</span>` : ''}</div>
          <div class="meta">${appGroups(x, tFn).map(g => esc(tShort(g))).join('<br>')}</div></div>
        <button type="button" class="btn ghost small" data-take="${x.id}">${t('взять')}</button></li>`).join('');
  }
  $('t-fns').onclick = e => { const b = e.target.closest('[data-tf]'); if (!b) return; tFn = b.dataset.tf === tFn ? '' : b.dataset.tf; drawTmpl(); };
  $('t-list').onclick = e => {
    const b = e.target.closest('[data-take]'); if (!b) return;
    const x = others.find(o => o.id === +b.dataset.take); if (!x) return;
    const taken = new Set(f.groups.filter(g => g.fn === tFn).flatMap(g => [...g.surf.keys()]));
    let n = 0, skipped = 0;
    for (const tg of appGroups(x, tFn)) {
      const sids = tg.sids.filter(sid => !taken.has(sid) && !surfById.get(sid)?.archived);
      skipped += tg.sids.length - sids.length;
      if (!sids.length) continue;
      const rtu = isRtuProd;                                 // у RTU-средства — RTU, у концентрата — пропорция
      const fromRtu = !isRtuProd && tg.rtu;
      const g = { k: ++seq, zid: tg.zid, fn: tFn, role: tg.role, str: '', rtu,
        w: rtu || fromRtu || tg.w == null ? '' : String(tg.w), s: rtu || fromRtu || tg.s == null ? '' : String(tg.s),
        note: rtu || fromRtu ? '' : tg.note, start: '', comment: '', noteEn: '', startEn: '', commentEn: '', src: '', sn: false, chk: '', chkAll: false, surf: new Map(sids.map(sid => [sid, null])) };
      f.groups.push(g); sids.forEach(sid => taken.add(sid)); n++;
    }
    f.groups.sort(ord); draw();
    const $d = $('t-done'); $d.hidden = false;
    $d.textContent = n ? t('Взято из «{x}»: {f}, строк {n}', { x: x.name, f: tFn, n }) + (skipped ? t('; {k} мест пропущено — у {f} там строка уже есть', { k: skipped, f: tFn }) : '') + t('. Проверьте пропорции и материалы, потом «Сохранить».')
      : t('Ничего не взято: у {f} все эти места уже есть в форме.', { f: tFn });
  };
  drawTmpl();

  // ---------------------------------------------------------------- заявка с тем же названием — её текст сверху
  (async () => {
    const lc = v => String(v || '').trim().toLowerCase();
    const { data } = await ctx.sb.from('requests').select('id, status, body, payload').eq('kind', 'новое средство');
    if (!data || !document.body.contains(form)) return;
    const names = new Set([lc(p.name), lc(p.title)].filter(Boolean));
    const r = data.filter(q => q.id === p.request_id || q.payload && (names.has(lc(q.payload.name)) || names.has(lc(`${q.payload.maker || ''} ${q.payload.name || ''}`))))
      .sort((a, b) => (a.status === 'на рассмотрении' ? 0 : 1) - (b.status === 'на рассмотрении' ? 0 : 1) || b.id - a.id)[0];
    if (!r) return;
    const rApps = (r.payload?.apps || []).filter(x => x.fn && db.fn.has(x.fn) && (x.sids || []).some(sid => surfById.has(+sid)));
    $('a-req').innerHTML = `<div class="flash reqbox"><a href="#/req/${r.id}">${t('Заявка № {n}', { n: r.id })}</a> <span class="muted">· ${esc(t(r.status))}</span>
      <div class="rqtext">${esc(r.body)}</div>${r.payload?.functions?.length ? `<div class="muted small">${t('Функции из заявки: {f}', { f: esc(r.payload.functions.join(', ')) })}</div>` : ''}${r.payload?.url ? `<div class="muted small">${esc(r.payload.url)}</div>` : ''}
      ${rApps.length ? `<div class="muted small">${t('Где и как (из заявки):')} ${rApps.map(x => esc(reqAppText(x))).join('; ')}</div>
        <div class="actions"><button type="button" class="btn ghost small" id="a-reqtake">${t('взять строки из заявки')}</button></div>` : ''}</div>`;
    const tk = $('a-reqtake');
    if (tk) tk.onclick = () => {
      let n = 0, skipped = 0;
      for (const x of rApps) {
        const taken = new Set(f.groups.filter(g => g.fn === x.fn).flatMap(g => [...g.surf.keys()]));
        const sids = x.sids.map(Number).filter(sid => surfById.has(sid) && !surfById.get(sid).archived && !taken.has(sid));
        skipped += x.sids.length - sids.length;
        if (!sids.length) continue;
        const zid = surfById.get(sids[0]).zone.id;
        f.groups.push({ k: ++seq, zid, fn: x.fn, role: 'основной', str: '', rtu: isRtuProd || !!x.rtu,
          w: isRtuProd || x.rtu ? '' : String(x.w ?? ''), s: isRtuProd || x.rtu ? '' : String(x.s ?? ''), note: x.note || '',
          start: '', comment: '', noteEn: '', startEn: '', commentEn: '', src: '', sn: false, chk: '', chkAll: false, surf: new Map(sids.map(sid => [sid, null])) });
        n++;
      }
      f.groups.sort(ord); draw();
      tk.disabled = true;
      tk.insertAdjacentHTML('afterend', `<span class="muted small"> ${t('взято строк: {n}', { n })}${skipped ? t('; пропущено мест: {k} (уже есть в форме)', { k: skipped }) : ''}${t('. Роль и черёд поставьте сами.')}</span>`);
    };
  })();
  function reqAppText(x) {
    const ms = x.sids.map(sid => surfById.get(+sid)).filter(Boolean);
    const z = ms[0]?.zone?.name ? rz(ms[0].zone.name) : '—';
    return `${x.fn} · ${z}: ${ms.map(m => rm(m.material.name)).join(', ')} — ${x.rtu ? (x.note || 'RTU') : ratioPreview({ rtu: false, w: String(x.w ?? ''), s: String(x.s ?? ''), note: x.note || '' }) || t('пропорция не указана')}`;
  }

  $('af').onsubmit = async ev => {
    ev.preventDefault();
    const $err = $('a-err'), $b = $('a-save');
    const gs = f.groups.filter(g => g.surf.size);
    let err = '';
    for (const g of gs) {
      const [w, s] = nums(g);
      const where = `${g.fn} · ${rz(zoneName(g.zid))}`;
      if (!g.rtu && (isNaN(w) || isNaN(s))) { err = t('{w}: пропорция — число N из 1:N (0 — без разбавления).', { w: where }); break; }
      if (!g.rtu && w == null && s == null) { err = t('{w}: нужна пропорция — или RTU.', { w: where }); break; }
    }
    if (!err && dupes().size) err = t('Одно и то же место в двух строках — см. красное.');
    if (!err && no19) err = t('В базе ещё нет черёда — запустить 19_strength.sql.');
    if (!err && hasEn) for (const g of gs) {
      if (enOrphan(g.note, g.noteEn) || enOrphan(g.start, g.startEn) || enOrphan(g.comment, g.commentEn)) {
        err = t('{w}: английский текст без русского — впишите русский или сотрите английский.', { w: `${g.fn} · ${rz(zoneName(g.zid))}` }); break; }
    }
    const pol = hasPol && gs.some(g => g.fn === 'POL');
    if (!err && pol && !f.pol.c.trim()) { err = t('POL: нужен класс словами производителя (нет — «-»).'); $('pol-c').focus(); }
    if (!err && pol) for (const [n, v] of [['Cut', f.pol.cut], ['Gloss', f.pol.gloss]])
      if (v.trim() && !(/^\d{1,3}([.,]\d)?$/.test(v.trim()) && +v.trim().replace(',', '.') <= 100)) { err = t('{n} — число с этикетки, от 0 до 100, или пусто.', { n }); break; }
    if (err) { $err.textContent = err; return; }
    if (!dirty()) { location.hash = back; return; }
    const polCh = pol && polDirty();
    if (polCh) {                                                // 0.56: класс — ДО строк: без него база строку POL не примет
      $b.disabled = true; $b.textContent = t('Сохраняю…'); $err.textContent = '';
      let { error } = await ctx.sb.rpc('save_pol', { p: { product_id: p.id, pol_class: f.pol.c.trim(), pol_cut: f.pol.cut.trim(), pol_gloss: f.pol.gloss.trim() } });
      if (!error && f.substantive && snapMain() === startMain) {   // строки не тронуты — «ред.» ставим сами
        const d = new Date(), z = n => String(n).padStart(2, '0');
        ({ error } = await ctx.sb.from('products').update({ changed_on: `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}` }).eq('id', p.id));
      }
      if (error) { $b.disabled = false; $b.textContent = t('Сохранить'); $err.textContent = error.message; return; }
      if (snap() === start) {
        dirty = () => false;
        await ctx.reload();
        ctx.flash(t('«Применение» сохранено') + '.');
        ctx.go(back); return;
      }
    }
    if (hasEn && snapMain() === startMain) {                    // правка только английского — save_applications не зовётся
      $b.disabled = true; $b.textContent = t('Сохраняю…'); $err.textContent = '';
      const r = await saveEn(gs);
      if (!r.ok) { $b.disabled = false; $b.textContent = t('Сохранить'); $err.textContent = r.msg; return; }
      dirty = () => false;
      await ctx.reload();
      ctx.flash(t('«Применение» сохранено') + '.' + enDone(r.n));
      ctx.go(back); return;
    }

    // группы → строки базы; материал, переехавший в другую строку, сохраняет свою запись
    const rows = [];
    for (const g of gs) {
      const [w, s] = nums(g);
      for (const [sid, id] of g.surf) {
        const r = { id, function_code: g.fn, surface_id: sid, role: g.role, strength: g.str ? +g.str : null,
          is_rtu: g.rtu, ratio_weak: g.rtu ? null : w, ratio_strong: g.rtu ? null : s,
          ratio_note: g.note, start_hint: g.start, comment: g.comment };
        if (g.src !== MIXED && g.sn !== MIXED) { r.source = g.sn ? '' : g.src; r.source_none = g.sn; }
        else if (g.src !== MIXED) r.source = g.src;          // «без источника» у материалов разное — его не трогаем
        rows.push(r);
      }
    }
    const kept = new Set(rows.map(r => r.id).filter(Boolean));
    const orphan = new Map();                                   // поверхность → освободившаяся запись
    for (const a of p.apps) if (!kept.has(a.id)) orphan.set(a.surface_id, [...(orphan.get(a.surface_id) || []), a]);
    for (const r of rows) if (!r.id && orphan.get(r.surface_id)?.length) {
      const list = orphan.get(r.surface_id);
      const i = Math.max(0, list.findIndex(a => a.function_code === r.function_code));   // сначала та же функция
      r.id = list.splice(i, 1)[0].id;
    }

    $b.disabled = true; $b.textContent = t('Сохраняю…'); $err.textContent = '';
    const { data, error } = await ctx.sb.rpc('save_applications', { p: { product_id: p.id, known, rows, substantive: f.substantive } });
    if (error) {
      $b.disabled = false; $b.textContent = t('Сохранить');
      $err.textContent = /save_applications|function .* does not exist|schema cache/i.test(error.message)
        ? t('В базе нет функции сохранения — запустить 17_applications_edit.sql.')
        : /strength|«вместо» бывает|у «замены»/i.test(error.message) ? t('В базе ещё нет черёда — запустить 19_strength.sql.') : error.message;
      return;
    }
    const en = hasEn ? await saveEn(gs) : { ok: true, n: 0 };   // сбой английского — основное уже легло: сказать
    dirty = () => false;
    await ctx.reload();
    const bits = [data.added ? t('добавлено {n}', { n: data.added }) : '', data.changed ? t('изменено {n}', { n: data.changed }) : '', data.removed ? t('убрано {n}', { n: data.removed }) : '']
      .filter(Boolean).join(', ');
    ctx.flash(`${t('«Применение» сохранено')}${bits ? ': ' + bits : ''}${data.codes?.length ? ` (${data.codes.join(', ')})` : ''}.` + (en.ok ? enDone(en.n) : ' ' + esc(enFail(en.msg))));
    ctx.go(back);
  };
  // 0.53: английское — после save_applications; строка базы — по функции × поверхности
  async function saveEn(gs) {
    const { data: rows, error } = await ctx.sb.from('applications')
      .select('id, function_code, surface_id, ratio_note_en, start_hint_en, comment_en').eq('product_id', p.id);
    if (error) return { ok: false, msg: error.message };
    const list = [];
    for (const g of gs) for (const sid of g.surf.keys()) {
      const row = rows.find(x => x.function_code === g.fn && x.surface_id === sid);
      if (row) list.push(enItem({ table: 'applications', id: row.id }, row, { ratio_note_en: g.noteEn, start_hint_en: g.startEn, comment_en: g.commentEn }));
    }
    return saveTextsEn(ctx.sb, list);
  }
  window.scrollTo(0, 0);
}
