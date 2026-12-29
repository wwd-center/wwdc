// WWDC · общий перечень пунктов регламента (items.js, 0.11): список и правка — владелец и модераторы.
// Сохранение — одной функцией базы save_schedule_item (11_schedule_items_edit.sql): поля, функции, способы
// мойки, коды осмотра разом. Правила (решено с пользователем 17.12):
//   * новый пункт ни у кого сам не включается — у всех он в «можно добавить»;
//   * уровни по умолчанию задним числом не меняются: у кого пункт включён и идёт по эталону, база сама
//     записывает прежние уровни поправкой машины (чужие поправки видит только функция);
//   * архива нет — ошибку исправляют правкой; удалить — только владелец, с причиной, если пункт не включён ни у кого;
//   * вид пункта (регулярный / весна / осень) после создания не меняется.
// 0.39 (29_forms.sql, пользователь 20.12): ОДНА ФОРМА В ДВУХ РЕЖИМАХ, как у средства (0.36).
//   * друг (и любой участник) — #/items/propose: та же форма, всё по желанию, кроме «словами: что и зачем»;
//     места в этапе нет (решает редактор), уровни — «как вы бы делали»; уходит ЗАЯВКОЙ «новый пункт»
//     (payload v2 — форма целиком + имена зоны / детали / материала для показа), письмо редакторам.
//     Своя заявка на рассмотрении правится там же: #/items/propose/<№>;
//   * редактор — «Проверить и внести» (#/items/new/<№>): форма заполнена из заявки; save_schedule_item
//     с request_id — заявка сама «принято», у пункта — автор; автору — письмо.
// 0.53 (двуязычность, шаг 4, часть 2): у редактора под примечанием — поле «EN» (38_texts_en.sql); сохраняется после
//   save_schedule_item функцией save_texts_en. Правка только английского — save_schedule_item не зовётся.
// 0.55 (46_for_vehicle.sql, 28.12): «Для кого» — все / автомобиль / мотоцикл: форма, заявка, фильтр и пометка в списке.
//   Мотоцикл — по типу кузова машины; отбор делает база (my_schedule), здесь только правка.
import { schedReset, label as itemLabel } from './sched.js';
import { notify } from './notify.js';
import { setReqFlash } from './req.js';
import { t, pl, rz, rp, ra, rm, rs, rw, rf, ri, txh, enRow, enNo, enItem, enOrphan, saveTextsEn, enDone, enFail } from './i18n.js';   // 0.47; 0.51 — справочники; 0.53 — английское примечание

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const norm = s => String(s ?? '').toLowerCase().replace(/ё/g, 'е');
const FN_ORDER = ['RW','WW','DA','QDE','QDI','GL','CL','APC','PW','DEC','PREP','CLN','DRS','PROT','POL','MF','ODR'];
const fnIdx = f => { const i = FN_ORDER.indexOf(f); return i < 0 ? 99 : i; };
const KINDS = [['', 'регулярный', 'Регулярный'], ['spring', 'весна', 'Весна'], ['autumn', 'осень', 'Осень']];
const MARK = { get m() { return `<i class="mk-m" title="${t('обязательно')}"></i>`; }, get o() { return `<i class="mk-o" title="${t('по необходимости')}"></i>`; } };
const FOR = ['все', 'автомобиль', 'мотоцикл'];                     // schedule_items.for_vehicle
const forOf = i => i.for_vehicle || 'все';
const LV3 = [[0, '—'], [1, 'Нед'], [2, '2 нед'], [3, 'Мес']];
const lvTxt = l => t({ 1: 'нед', 2: '2 нед', 3: 'мес' }[l]);

const ctx = { sb: null, all: null, role: '', uid: '', db: () => null, go: h => { location.hash = h; } };
export function setItemsCtx(c) { Object.assign(ctx, c); }
const isEditor = () => ctx.role === 'владелец' || ctx.role === 'модератор';
const isOwner = () => ctx.role === 'владелец';

let data = null;                 // справочники и пункты — один раз, после сохранения заново
let flash = '';                  // сообщение после сохранения / удаления
export function itemsReset() { data = null; }

async function load() {
  const all = ctx.all;
  const [items, fns, meths, codes, zones, parts, acts, mats, funcs, wm, insp] = await Promise.all([
    all('schedule_items'), all('schedule_item_functions'), all('schedule_item_methods'), all('schedule_item_codes'),
    all('zones', 'id, name'), all('parts', 'id, zone_id, name'), all('actions', 'id, name'), all('materials', 'id, name'),
    all('functions', 'code, name'), all('wash_methods', 'id, name'), all('inspection_codes', 'code, meaning'),
  ]);
  const Z = new Map(zones.map(r => [r.id, r])), P = new Map(parts.map(r => [r.id, r])),
        A = new Map(acts.map(r => [r.id, r])), M = new Map(mats.map(r => [r.id, r]));
  const byId = new Map(items.map(i => [i.id, Object.assign(i, {
    zone: Z.get(i.zone_id)?.name || '', part: P.get(i.part_id)?.name || '', action: A.get(i.action_id)?.name || '',
    only: M.get(i.only_material_id)?.name || '', fns: [], methods: [], codes: [] })]));
  for (const f of fns) byId.get(f.item_id)?.fns.push(f.function_code);
  for (const m of meths) byId.get(m.item_id)?.methods.push(m.wash_method_id);
  for (const c of codes) byId.get(c.item_id)?.codes.push(c.code);
  for (const i of byId.values()) i.fns.sort((a, b) => fnIdx(a) - fnIdx(b));
  const order = (a, b) => a.stage.localeCompare(b.stage, 'ru', { numeric: true }) || a.sort - b.sort || a.code.localeCompare(b.code);
  data = {
    items: [...byId.values()].sort(order), byCode: new Map(items.map(i => [i.code, i])),
    zones: zones.sort((a, b) => a.id - b.id), parts: parts.sort((a, b) => a.name.localeCompare(b.name, 'ru')),
    actions: acts.map(a => a.name).sort((a, b) => a.localeCompare(b, 'ru')),
    mats: mats.sort((a, b) => a.name.localeCompare(b.name, 'ru')),
    funcs: funcs.sort((a, b) => fnIdx(a.code) - fnIdx(b.code)), wm: wm.sort((a, b) => a.id - b.id),
    insp: insp.sort((a, b) => a.code.localeCompare(b.code, 'ru')),
  };
  return data;
}

// fresh — перечитать (список открывается всегда свежим: пункты правят несколько человек)
async function withData($view, fn, fresh = false, anyone = false) {
  if (!isEditor() && !anyone) { $view.innerHTML = `<a class="back" href="#/sched">${t('← Регламент')}</a><p>${t('Общий перечень правят владелец и модераторы. Свой набор пунктов — «Править набор» в регламенте.')}</p>`; return; }
  if (!data || fresh) {
    $view.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
    try { await load(); } catch (e) {
      $view.innerHTML = `<div class="notice"><h2>${t('Перечень не загрузился')}</h2><p class="muted">${esc(e.message)}</p></div>`; return;
    }
  }
  fn(data);
}

const levelsText = i => i.kind === 'регулярный'
  ? [i.mandatory_from ? MARK.m + ' ' + t('с') + ' ' + lvTxt(i.mandatory_from) : '', i.optional_from ? MARK.o + ' ' + t('с') + ' ' + lvTxt(i.optional_from) : ''].filter(Boolean).join(' · ')
  : (i.seasonal_mandatory ? MARK.m + ' ' + t('обязательно') : MARK.o + ' ' + t('по состоянию'));
const labelHtml = i => { const lb = itemLabel(i); return `${lb.zone ? `<span class="z">${esc(lb.zone)}</span>` : ''}${esc(lb.text)}`; };

// ---------------------------------------------------------------- список
let q = '', who4 = '';           // поиск; для кого ('' — не отбирать)
export function showItems($view, kindKey = '') {
  withData($view, d => {
    const kind = KINDS.find(k => k[0] === kindKey) || KINDS[0];
    const msg = flash; flash = '';
    $view.innerHTML = `
      <a class="back" href="#/sched">${t('← Регламент')}</a>
      <div class="tools">
        <div class="count"><span><b>${t('Общий перечень пунктов')}</b> ${t('— из него каждый собирает набор своей машины')}</span>
          <span class="links"><a class="link" href="#/items/new${kind[0] ? '/' + kind[0] : ''}">${t('новый пункт')}</a></span></div>
        <div class="kinds" style="margin-top:10px">${KINDS.map(k => `<a class="kind${k === kind ? ' on' : ''}" href="#/items${k[0] ? '/' + k[0] : ''}">${t(k[2])} · ${d.items.filter(i => i.kind === k[1]).length}</a>`).join('')}</div>
        <input type="search" id="iq" placeholder="${t('Код, зона, деталь, действие, функция')}" value="${esc(q)}" autocomplete="off" style="margin-top:10px">
        <div class="codes" id="ifor"></div>
      </div>
      ${msg ? `<div class="flash">${msg}</div>` : ''}
      <div id="il"></div>
      <p class="muted small" style="margin-top:20px">${t('Новый пункт ни у кого сам не включается — у всех он появится в «можно добавить». Уровни по умолчанию — эталон для тех, кто добавит пункт; у кого пункт уже включён, прежние уровни сохранятся.')}</p>`;
    const $q = document.getElementById('iq');
    $q.oninput = () => { q = $q.value; draw(); };
    document.getElementById('ifor').onclick = e => { const b = e.target.closest('button'); if (!b) return; who4 = b.dataset.v; draw(); };
    draw();
    function draw() {
      const words = norm(q).split(/\s+/).filter(Boolean);
      const found = d.items.filter(i => i.kind === kind[1] &&
        words.every(w => norm([i.code, i.zone, i.part, i.action, i.only, i.note, i.note_en, ...i.fns, rz(i.zone), rp(i.part), ra(i.action), rm(i.only)].join(' ')).includes(w)));
      document.getElementById('ifor').innerHTML = [['', 'все пункты'], ['все', 'для всех'], ['автомобиль', 'автомобиль'], ['мотоцикл', 'мотоцикл']].map(([v, lb]) =>
        `<button type="button" class="code toggle${who4 === v ? ' on' : ''}" data-v="${v}">${t(lb)} · ${v ? found.filter(i => forOf(i) === v).length : found.length}</button>`).join('');
      const rows = who4 ? found.filter(i => forOf(i) === who4) : found;
      const stages = new Map();
      for (const i of rows) { if (!stages.has(i.stage)) stages.set(i.stage, []); stages.get(i.stage).push(i); }
      document.getElementById('il').innerHTML = stages.size ? [...stages].map(([st, list]) => `
        <div class="stage">${esc(rs(st))}</div>
        <ul class="list ilist">${list.map(i => `<li><a href="#/items/${esc(i.code)}">
          <div class="name"><span class="pcode">${esc(i.code)}</span>${labelHtml(i)}${forOf(i) === 'все' ? '' : `<span class="tag">${t(forOf(i))}</span>`}</div>
          <div class="meta">${levelsText(i)}${i.fns.length ? ' · ' + i.fns.map(f => `<span class="code">${esc(f)}</span>`).join(' ') : ''}${i.only ? ` · ${t('только {m}', { m: esc(rm(i.only)) })}` : ''}${i.note ? ` · ${txh(i, 'note', esc, true)}` : ''}</div>
        </a></li>`).join('')}</ul>`).join('') : `<p class="empty">${t('Ничего не нашлось.')}</p>`;
    }
  }, true);
}

// ---------------------------------------------------------------- правка / новый
let dirty = () => false;
export function itemsCanLeave() {
  if (!dirty()) return true;
  if (!confirm(t('Пункт не сохранён. Уйти и потерять правку?'))) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

// 0.39: предложить (заявка) и «Проверить и внести» — та же форма
export const showItemPropose = ($view, reqId) => showItemEdit($view, null, '', false, { mode: 'propose', reqId });
export const showItemIntake = ($view, reqId) => showItemEdit($view, null, '', false, { mode: 'intake', reqId });

export function showItemEdit($view, code, kindKey = '', retried = false, opt = {}) {
  const propose = opt.mode === 'propose', intake = opt.mode === 'intake';
  withData($view, async d => {
    if (code && !d.byCode.has(code) && !retried) { data = null; return showItemEdit($view, code, kindKey, true); }   // мог появиться у другого
    const isNew = !code;
    const it = isNew ? null : d.byCode.get(code);
    if (!isNew && !it) { $view.innerHTML = `<a class="back" href="#/items">${t('← Общий перечень')}</a><p>${t('Пункта «{c}» нет (удалён?).', { c: esc(code) })}</p>`; return; }
    let req = null;
    if (opt.reqId) {
      const { data: rq } = await ctx.sb.from('requests').select('id, kind, payload, body, status, author_id').eq('id', opt.reqId).maybeSingle();
      req = rq;
      if (!req || req.kind !== 'новый пункт' || req.status !== 'на рассмотрении' || (propose && req.author_id !== ctx.uid)) {
        $view.innerHTML = `<a class="back" href="#/req${req ? '/' + req.id : ''}">← ${req ? t('Заявка') : t('Заявки')}</a><p>${propose
          ? t('Править можно только свою заявку «новый пункт», пока она на рассмотрении.')
          : t('Внести можно только заявку «новый пункт», пока она на рассмотрении.')}</p>`; return;
      }
    }
    const pl = req?.payload?.v === 2 ? req.payload : null;
    const f = {
      kind: it?.kind || (KINDS.find(k => k[0] === kindKey) || KINDS[0])[1],
      stage: it?.stage || '', sort: it ? String(it.sort) : '',
      // 0.31: место — «^» в начало, код пункта — после него, '' — в конец; у правки — где стоит сейчас
      after: '', newStage: false,
      zone_id: it?.zone_id || '', part_id: it?.part_id || '', action: it?.action || '', only_material_id: it?.only_material_id || '',
      m: it?.mandatory_from || 0, o: it?.optional_from || 0, s: it ? !!it.seasonal_mandatory : true,
      fns: it ? [...it.fns] : [], methods: it ? [...it.methods] : [], codes: it ? [...it.codes] : [], note: it?.note || '',
      note_en: it?.note_en || '', fv: it ? forOf(it) : 'все',
      body: propose && req ? req.body || '' : '',
    };
    if (pl) {                                                     // из заявки: то, что заполнил автор (чего уже нет в справочнике — пусто)
      const has = (list, id) => list.some(x => x.id === +id);
      Object.assign(f, {
        kind: KINDS.some(k => k[1] === pl.kind) ? pl.kind : f.kind, stage: pl.stage || '',
        zone_id: has(d.zones, pl.zone_id) ? +pl.zone_id : '', part_id: has(d.parts, pl.part_id) ? +pl.part_id : '',
        action: pl.action || '', only_material_id: has(d.mats, pl.only_material_id) ? +pl.only_material_id : '',
        m: +pl.m || 0, o: +pl.o || 0, s: pl.s ?? true,
        fns: (pl.functions || []).filter(c => d.funcs.some(x => x.code === c)),
        methods: (pl.methods || []).filter(w => has(d.wm, w)).map(Number),
        codes: (pl.codes || []).filter(c => d.insp.some(x => x.code === c)), note: pl.note || '',
        fv: FOR.includes(pl.for_vehicle) ? pl.for_vehicle : 'все',
      });
    }
    let place0 = '';                                               // где пункт стоит сейчас (после drawPlace)
    const snap = () => JSON.stringify({ ...f, after: 0, newStage: 0, moved: f.after !== place0,
      fns: [...f.fns].sort(), methods: [...f.methods].sort(), codes: [...f.codes].sort() });
    const start = snap();
    dirty = () => snap() !== start;
    // 0.53: английское примечание — у редактора и только если в базе есть 38 (note_en)
    const hasEn = !propose && (it ? 'note_en' in it : d.items.some(i => 'note_en' in i));
    const snapMain = () => JSON.stringify({ ...JSON.parse(snap()), note_en: 0 });
    const startMain = snapMain();
    // 0.31.1: #/items/R012 — это сама форма; «Отмена» и «Сохранить» без правок ведут в список (раньше — на себя же)
    const backList = '#/items' + ((KINDS.find(k => k[1] === f.kind) || KINDS[0])[0] ? '/' + KINDS.find(k => k[1] === f.kind)[0] : '');
    const back = propose ? (req ? '#/req/' + req.id : '#/sched') : intake ? '#/req/' + req.id : backList;
    const who = id => ctx.db()?.who?.get(id) || '—';

    $view.innerHTML = `
      <a class="back" href="${back}">← ${propose ? (req ? t('Заявка') : t('Регламент')) : intake ? t('Заявка') : t('Общий перечень')}</a>
      <form class="pedit iedit" id="if" autocomplete="off">
        <div class="pcodebig">${propose ? (req ? t('Заявка № {n} — новый пункт', { n: req.id }) : t('Предложить новый пункт'))
          : intake ? `${t('Проверить и внести')} <span class="muted">· ${t('код — следующий свободный')}</span>`
          : isNew ? `${t('Новый пункт')} <span class="muted">· ${t('код — следующий свободный')}</span>` : esc(it.code) + ` <span class="muted">· ${esc(t(it.kind))}</span>`}</div>
        ${propose ? `<div class="hint pintro">${t('Та же форма, что у пунктов общего перечня. Заполните, что знаете; обязательно только «словами» внизу. Уйдёт заявкой; внесёт владелец или модератор, ответ придёт письмом. Если пункт примут, ни у кого сам не включится — у всех появится в «можно добавить».')}</div>` : ''}
        ${intake ? `<div class="flash">${t('Заявка')} <a href="#/req/${req.id}">№ ${req.id}</a> · ${esc(who(req.author_id))}${req.body ? ': ' + esc(req.body.split('\n')[0].slice(0, 140)) : ''}<div class="muted small">${t('Проверьте и поправьте; «Внести» — заявка сама станет «принято», автору уйдёт письмо.')}</div></div>` : ''}
        ${isNew ? `<label>${t('Вид')}</label><span class="seg" id="i-kind">${KINDS.map(k => `<button type="button" data-k="${k[1]}" class="${f.kind === k[1] ? 'on' : ''}">${t(k[2])}</button>`).join('')}</span>
          <div class="hint">${t('После сохранения вид не меняется.')}</div>` : ''}
        <div class="iprev" id="i-prev"></div>
        <div class="two">
          <div><label for="i-stagesel">${t('Этап')}</label><select id="i-stagesel" class="full"></select>
            <input type="text" id="i-stage" value="${esc(f.stage)}" placeholder="${t('7. Новый этап — номер и название')}" hidden></div>
          <div${propose ? ' hidden' : ''}><label for="i-after">${t('Место в этапе')}</label><select id="i-after" class="full"></select></div>
        </div>
        <div class="two">
          <div><label for="i-zone">${t('Зона')}</label><select id="i-zone" class="full"><option value="">${t('— без зоны')}</option>${d.zones.map(z => `<option value="${z.id}"${z.id === f.zone_id ? ' selected' : ''}>${esc(rz(z.name))}</option>`).join('')}</select></div>
          <div><label for="i-part">${t('Деталь')}</label><select id="i-part" class="full"></select></div>
        </div>
        <div class="two">
          <div><label for="i-act">${t('Действие')}</label><input type="text" id="i-act" list="i-acts" value="${esc(f.action)}" placeholder="${t('очистить')}"${propose ? '' : ' required'}>
            <datalist id="i-acts">${d.actions.map(a => `<option value="${esc(a)}">`).join('')}</datalist></div>
          <div><label for="i-only">${t('Только материал')}</label><select id="i-only" class="full"><option value="">${t('— любой')}</option>${d.mats.map(m => `<option value="${m.id}"${m.id === f.only_material_id ? ' selected' : ''}>${esc(rm(m.name))}</option>`).join('')}</select></div>
        </div>
        <div class="hint">${t('Нового действия нет в списке — заведётся при сохранении. Деталей — только из справочника.')}</div>

        <label>${t('Для кого')}</label><div id="i-for"></div>
        <div class="hint" id="i-forh"></div>

        <h2>${propose ? `${t('Уровни')} <span class="muted" style="text-transform:none;letter-spacing:0">${t('— как вы бы делали; решает редактор')}</span>` : `${t('Уровни по умолчанию')} <span class="muted" style="text-transform:none;letter-spacing:0">${t('— эталон')}</span>`}</h2>
        <div id="i-lv"></div>
        <div class="hint" id="i-lvh"></div>

        <h2>${t('Функции')}</h2>
        <div class="codes" id="i-fns">${d.funcs.map(x => `<button type="button" class="code${f.fns.includes(x.code) ? ' on' : ''}" data-f="${esc(x.code)}" title="${esc(rf(x.code, x.name))}">${esc(x.code)}</button>`).join('')}</div>

        <h2>${t('Способы мойки')}</h2>
        <div class="covmats" id="i-wm">${d.wm.map(w => `<label class="check"><input type="checkbox" data-w="${w.id}"${f.methods.includes(w.id) ? ' checked' : ''}> ${esc(rw(w.name))}</label>`).join('')}</div>
        <div class="hint">${t('Для пунктов мойки кузова — какими способами можно. Остальным не нужно.')}</div>

        <h2>${t('Коды листа осмотра')}</h2>
        <div class="covmats" id="i-ic">${d.insp.map(c => `<label class="check" title="${esc(ri(c.code, c.meaning))}"><input type="checkbox" data-c="${esc(c.code)}"${f.codes.includes(c.code) ? ' checked' : ''}> ${esc(c.code)} <span class="muted">${esc(ri(c.code, c.meaning))}</span></label>`).join('')}</div>
        <div class="hint">${t('Отметка в листе осмотра, при которой этот пункт нужен.')}</div>

        <label for="i-note">${t('Примечание')}</label>
        <textarea id="i-note" rows="2">${esc(f.note)}</textarea>
        ${propose ? '' : hasEn ? enRow('id="i-note-en"', f.note_en) : enNo()}
        ${propose ? `<label for="i-body">${t('Словами')} <span class="muted">${t('— обязательно: что делать и зачем, чего не хватает в регламенте')}</span></label>
          <textarea id="i-body" rows="3">${esc(f.body)}</textarea>` : ''}

        <div class="actions">
          <button class="btn" type="submit" id="i-save">${propose ? (req ? t('Сохранить заявку') : t('Отправить заявкой')) : intake ? t('Внести') : t('Сохранить')}</button>
          <a class="btn ghost" href="${back}">${t('Отмена')}</a>
          ${!isNew && isOwner() ? `<button class="btn ghost right danger" type="button" id="i-del">${t('Удалить')}</button>` : ''}
        </div>
        <div class="err" id="i-err"></div>
        ${it ? `<p class="small" style="margin-top:28px"><a class="muted" id="i-hist" href="#/log/item/${esc(it.code)}">${t('История правок')}</a></p>` : ''}
      </form>`;

    const $ = id => document.getElementById(id);
    const fit = t => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; };
    fit($('i-note'));
    if (propose) { fit($('i-body')); $('i-body').oninput = e => { f.body = e.target.value; fit(e.target); }; }

    const stagesOf = k => [...new Set(d.items.filter(i => i.kind === k).map(i => i.stage))].sort((a, b) => a.localeCompare(b, 'ru', { numeric: true }));
    const txt = i => { const lb = itemLabel(i); return lb.zone + lb.text; };   // zone уже с « · »
    const inStage = () => d.items.filter(i => i.kind === f.kind && i.stage === f.stage.trim() && i !== it)
      .sort((a, b) => a.sort - b.sort || a.code.localeCompare(b.code));
    // где пункт стоит сейчас: после соседа сверху (или в начале) — чтобы «не трогали» не двигало соседей
    const placeNow = () => {
      if (!it || it.kind !== f.kind || it.stage !== f.stage.trim()) return '';
      const prev = inStage().filter(i => i.sort < it.sort || (i.sort === it.sort && i.code < it.code)).pop();
      return prev ? prev.code : '^';
    };
    function drawStage() {
      const ss = stagesOf(f.kind);
      if (f.stage && !ss.includes(f.stage.trim())) f.newStage = true;
      $('i-stagesel').innerHTML = (f.stage || f.newStage ? '' : `<option value="" selected>${t('— выбрать')}</option>`)
        + ss.map(x => `<option value="${esc(x)}"${!f.newStage && x === f.stage ? ' selected' : ''}>${esc(rs(x))}</option>`).join('')
        + `<option value="\u0000new"${f.newStage ? ' selected' : ''}>${t('+ новый этап…')}</option>`;
      $('i-stage').hidden = !f.newStage;
      drawPlace();
    }
    function drawPlace() {
      const same = inStage();
      place0 = placeNow();
      if (f.after === undefined || f.after === null) f.after = '';
      if (f.after && f.after !== '^' && !same.some(i => i.code === f.after)) f.after = '';
      $('i-after').innerHTML = !f.stage.trim() ? `<option value="">${t('— сначала этап')}</option>`
        : `<option value="^"${f.after === '^' ? ' selected' : ''}>${t('в начало')}</option>`
          + same.map(i => `<option value="${esc(i.code)}"${f.after === i.code ? ' selected' : ''}>${t('после: {c}', { c: esc(i.code) })} · ${esc(txt(i))}</option>`).join('')
          + `<option value=""${f.after === '' ? ' selected' : ''}>${t('в конец')}${same.length ? '' : ' ' + t('(этап пуст)')}</option>`;
      $('i-after').disabled = !f.stage.trim();
    }
    function drawParts() {
      const ps = d.parts.filter(p => String(p.zone_id) === String(f.zone_id));
      if (f.part_id && !ps.some(p => p.id === +f.part_id)) f.part_id = '';
      $('i-part').innerHTML = `<option value="">${t('— вся зона / без детали')}</option>` + ps.map(p => `<option value="${p.id}"${p.id === +f.part_id ? ' selected' : ''}>${esc(rp(p.name))}</option>`).join('');
      $('i-part').disabled = !f.zone_id;
    }
    function drawPrev() {
      const z = d.zones.find(x => x.id === +f.zone_id)?.name || '', p = d.parts.find(x => x.id === +f.part_id)?.name || '';
      const lb = itemLabel({ zone: z, part: p, action: f.action.trim() || '…' });
      $('i-prev').innerHTML = `${lb.zone ? `<span class="z">${esc(lb.zone)}</span>` : ''}${esc(lb.text)}${f.only_material_id ? ` <span class="tag">${t('только {m}', { m: esc(rm(d.mats.find(m => m.id === +f.only_material_id)?.name)) })}</span>` : ''}`;
    }
    const seg = key => `<span class="seg" data-k="${key}">${LV3.map(([v, lt]) => {
      const off = key === 'o' && v && f.m && v >= f.m;
      const was = it && it.kind === 'регулярный' && (key === 'm' ? it.mandatory_from || 0 : it.optional_from || 0) === v;
      return `<button type="button" data-v="${v}" class="${f[key] === v ? 'on' : ''}${was ? ' std' : ''}"${off ? ' disabled' : ''}>${t(lt)}</button>`;
    }).join('')}</span>`;
    function drawLv() {
      if (f.kind === 'регулярный') {
        $('i-lv').innerHTML = `<div class="lvls" style="margin-left:0"><span class="lvl">${MARK.m} ${t('с')} ${seg('m')}</span><span class="lvl">${MARK.o} ${t('с')} ${seg('o')}</span></div>`;
      } else {
        $('i-lv').innerHTML = `<div class="lvls" style="margin-left:0"><span class="seg" data-k="s"><button type="button" data-v="1" class="${f.s ? 'on' : ''}${it && it.seasonal_mandatory ? ' std' : ''}">${MARK.m} ${t('обязательно')}</button><button type="button" data-v="0" class="${!f.s ? 'on' : ''}${it && !it.seasonal_mandatory ? ' std' : ''}">${MARK.o} ${t('по состоянию')}</button></span></div>`;
      }
      const changed = it && (f.kind === 'регулярный' ? (f.m !== (it.mandatory_from || 0) || f.o !== (it.optional_from || 0)) : f.s !== !!it.seasonal_mandatory);
      $('i-lvh').innerHTML = propose ? t('☐ — делать всегда с этого уровня, ◯ — по состоянию. Не знаете — оставьте «—».')
        : f.kind === 'регулярный' && !f.m && !f.o ? `<span class="cwarn">${t('Нужен хотя бы один уровень.')}</span>`
        : changed ? t('<b>Уровни меняются.</b> У кого пункт уже включён и идёт по эталону, останутся прежние — база запишет их поправкой его машины. Новые уровни — для тех, кто добавит пункт потом. <span class="stdmark">Жирным с чертой</span> — как было.')
        : isNew ? t('Предложение для тех, кто добавит пункт к себе. ◯ может стоять раньше ☐.') : t('<span class="stdmark">Жирным с чертой</span> — как сейчас.');
    }

    function drawFor() {
      const was = it ? forOf(it) : f.fv;
      $('i-for').innerHTML = `<span class="seg">${FOR.map(v => `<button type="button" data-v="${v}" class="${f.fv === v ? 'on' : ''}${it && was === v ? ' std' : ''}">${t(v)}</button>`).join('')}</span>`;
      $('i-forh').innerHTML = f.fv !== was
        ? t('<b>Меняется, для кого пункт.</b> Регламенты поменяются сразу, наряды — со следующей сборки; уже собранные останутся как есть.')
        : t('Мотоцикл — по типу кузова машины, остальные типы — автомобиль. Чужой пункт в регламенте и наряде не виден.');
    }
    $('i-for').onclick = e => { const b = e.target.closest('button'); if (!b) return; f.fv = b.dataset.v; drawFor(); };

    const kindBox = $('i-kind');
    if (kindBox) kindBox.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      f.kind = b.dataset.k; kindBox.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      drawStage(); drawLv();
    };
    $('i-stagesel').onchange = e => {
      const v = e.target.value;
      f.newStage = v === '\u0000new';
      f.stage = f.newStage ? '' : v; $('i-stage').value = f.stage;
      f.after = it && !f.newStage && v === it.stage && it.kind === f.kind ? placeNow() : '';
      drawStage(); if (f.newStage) $('i-stage').focus();
    };
    $('i-stage').oninput = e => { f.stage = e.target.value; f.after = ''; drawPlace(); };
    $('i-after').onchange = e => { f.after = e.target.value; };
    $('i-zone').onchange = e => { f.zone_id = e.target.value ? +e.target.value : ''; drawParts(); drawPrev(); };
    $('i-part').onchange = e => { f.part_id = e.target.value ? +e.target.value : ''; drawPrev(); };
    $('i-act').oninput = e => { f.action = e.target.value; drawPrev(); };
    $('i-only').onchange = e => { f.only_material_id = e.target.value ? +e.target.value : ''; drawPrev(); };
    $('i-note').oninput = e => { f.note = e.target.value; fit(e.target); };
    if (hasEn) { fit($('i-note-en')); $('i-note-en').oninput = e => { f.note_en = e.target.value; fit(e.target); }; }
    $('i-lv').onclick = e => {
      const b = e.target.closest('.seg button'); if (!b || b.disabled) return;
      const k = b.closest('.seg').dataset.k, v = +b.dataset.v;
      if (k === 's') f.s = v === 1; else { f[k] = v; if (k === 'm' && v && f.o >= v) f.o = 0; }
      drawLv();
    };
    $('i-fns').onclick = e => {
      const b = e.target.closest('button[data-f]'); if (!b) return;
      const c = b.dataset.f; f.fns = f.fns.includes(c) ? f.fns.filter(x => x !== c) : [...f.fns, c]; b.classList.toggle('on');
    };
    $('i-wm').onchange = e => { const w = +e.target.dataset.w; f.methods = e.target.checked ? [...f.methods, w] : f.methods.filter(x => x !== w); };
    $('i-ic').onchange = e => { const c = e.target.dataset.c; f.codes = e.target.checked ? [...f.codes, c] : f.codes.filter(x => x !== c); };
    if (it) f.after = placeNow();                                 // правка: «где стоит сейчас»
    drawStage(); drawParts(); drawPrev(); drawLv(); drawFor();

    $('if').onsubmit = async ev => {
      ev.preventDefault();
      const $err = $('i-err'), $b = $('i-save');
      if (propose) return sendRequest($err, $b);
      if (!f.stage.trim()) { $err.textContent = t('Нет этапа.'); return; }
      if (!f.action.trim()) { $err.textContent = t('Нет действия.'); return; }

      if (f.kind === 'регулярный' && !f.m && !f.o) { $err.textContent = t('Нужен хотя бы один уровень: ☐ или ◯.'); return; }
      if (hasEn && enOrphan(f.note, f.note_en)) { $err.textContent = t('«{f}»: английский текст без русского — впишите русский или сотрите английский.', { f: t('Примечание') }); return; }
      if (!isNew && !dirty()) { location.hash = back; return; }
      $b.disabled = true; $b.textContent = t('Сохраняю…'); $err.textContent = '';
      if (!isNew && hasEn && snapMain() === startMain) {          // правка только английского — save_schedule_item не зовётся
        const r = await saveEn(it.code);
        if (!r.ok) { $b.disabled = false; $b.textContent = t('Сохранить'); $err.textContent = r.msg; return; }
        dirty = () => false;
        data = null; schedReset();
        flash = `${esc(it.code)} — ${t('сохранён')}.` + enDone(r.n);
        ctx.go(backList); return;
      }
      // место: не трогали (тот же этап, то же место) — прежний порядок; иначе «в начало» / «после» / в конец
      const keep = it && it.kind === f.kind && it.stage === f.stage.trim() && f.after === place0;
      const p = { kind: f.kind, stage: f.stage.trim(), sort: keep ? String(it.sort) : '', zone_id: f.zone_id || null, part_id: f.part_id || null,
        action: f.action.trim(), only_material_id: f.only_material_id || null, note: f.note,
        functions: f.fns, methods: f.methods, codes: f.codes, for_vehicle: f.fv };
      if (f.kind === 'регулярный') { p.mandatory_from = f.m; p.optional_from = f.o; } else p.seasonal_mandatory = f.s;
      if (!isNew) { p.id = it.id; p.updated_at = it.updated_at; }
      if (intake) p.request_id = req.id;
      const at = !keep && f.after;                                    // «в начало» / «после» — через 23
      if (at) p.after = f.after;
      const { data: res, error } = await ctx.sb.rpc(at ? 'save_schedule_item_at' : 'save_schedule_item', { p });
      if (error) {
        $b.disabled = false; $b.textContent = t('Сохранить');
        $err.textContent = /save_schedule_item_at/i.test(error.message) && /does not exist|schema cache|Could not find/i.test(error.message)
          ? t('В базе нет функции «место в этапе» — запустить 23_schedule_place.sql (или поставить «в конец»).')
          : /save_schedule_item|function .* does not exist|schema cache/i.test(error.message)
          ? t('В базе нет функции сохранения — запустить 11_schedule_items_edit.sql.') : error.message;
        return;
      }
      const en = hasEn ? await saveEn(res.code) : { ok: true, n: 0 };   // сбой английского — основное уже легло: сказать
      dirty = () => false;
      data = null; schedReset();
      flash = `${esc(res.code)} — ${isNew ? t('добавлен; у всех он в «можно добавить»') : t('сохранён')}.` +
        (res.frozen ? ' ' + t('У {n} {cars} пункт уже был включён — прежние уровни сохранены поправкой.', { n: res.frozen, cars: pl(res.frozen, ['машины', 'машин', 'машин'], ['car', 'cars']) }) : '');
      if (intake) {
        if (res.request_id) {
          const n = await notify(ctx.sb, 'request_decided', { id: req.id });
          flash += ' ' + t('Внесён по заявке <a href="{h}">№ {n}</a> — она «принято»', { h: '#/req/' + req.id, n: req.id }) + `${n.ok && n.sent ? ', ' + t('автору ушло письмо') : ''}.${n.ok ? '' : ' ' + esc(n.msg)}`;
        } else flash += ' ' + t('В базе ещё нет 29_forms.sql — <a href="{h}">заявку № {n}</a> закройте руками.', { h: '#/req/' + req.id, n: req.id });
      }
      flash += en.ok ? enDone(en.n) : ' ' + esc(enFail(en.msg));
      ctx.go(backList);
    };
    // 0.53: примечание по-английски — после save_schedule_item (у нового id даёт база — ищем по коду)
    async function saveEn(code) {
      const { data: row, error } = await ctx.sb.from('schedule_items').select('id, note_en').eq('code', code).maybeSingle();
      if (error || !row) return { ok: false, msg: error?.message || t('пункта нет') };
      return saveTextsEn(ctx.sb, [enItem({ table: 'schedule_items', id: row.id }, row, { note_en: f.note.trim() ? f.note_en : null })]);
    }

    // ---- заявка: та же форма целиком → requests.payload (v2); обязательны только «словами»
    async function sendRequest($err, $b) {
      if (!f.body.trim()) { $err.textContent = t('Напишите словами, что делать и зачем (внизу формы).'); return; }
      if (req && !dirty()) { ctx.go('#/req/' + req.id); return; }
      const name = (list, id) => list.find(x => x.id === +id)?.name || '';
      const pload = { v: 2, kind: f.kind, stage: f.stage.trim(), zone_id: f.zone_id || null, part_id: f.part_id || null,
        zone_name: name(d.zones, f.zone_id), part_name: name(d.parts, f.part_id), action: f.action.trim(),
        only_material_id: f.only_material_id || null, only_name: name(d.mats, f.only_material_id),
        m: f.kind === 'регулярный' ? f.m : 0, o: f.kind === 'регулярный' ? f.o : 0, s: f.kind === 'регулярный' ? null : f.s,
        functions: [...f.fns].sort((a, b) => fnIdx(a) - fnIdx(b)), methods: f.methods, method_names: f.methods.map(w => name(d.wm, w)),
        codes: f.codes, note: f.note.trim(), for_vehicle: f.fv };
      const label0 = $b.textContent;
      $b.disabled = true; $b.textContent = t('Отправляю…'); $err.textContent = '';
      const row = { kind: 'новый пункт', target_table: null, target_code: null, payload: pload, body: f.body.trim() };
      const q = req ? ctx.sb.from('requests').update(row).eq('id', req.id) : ctx.sb.from('requests').insert(row);
      const { data: rq, error } = await q.select('id').maybeSingle();
      if (error || !rq) { $b.disabled = false; $b.textContent = label0; $err.textContent = t('Не отправилось: {e}', { e: error?.message || t('заявку уже разобрали — откройте заново') }); return; }
      dirty = () => false;
      let msg = req ? t('Заявка поправлена.') : t('Заявка отправлена.');
      if (!req) { const n = await notify(ctx.sb, 'request_new', { id: rq.id }); msg += ' ' + (n.ok ? (n.sent ? t('Редакторам ушло письмо.') : '') : n.msg); }
      setReqFlash(msg);
      ctx.go('#/req/' + rq.id);
    }

    const del = $('i-del');
    if (del) del.onclick = async () => {
      const why = prompt(t('Удалить {c} насовсем? Можно, только если пункт ни у кого не включён (тестовая строка, точный дубль). Код {c} больше не займётся.', { c: it.code }) + '\n' + t('Причина (пойдёт в журнал):'));
      if (why == null) return;
      if (!why.trim()) { $('i-err').textContent = t('Без причины не удаляется.'); return; }
      del.disabled = true;
      const { error } = await ctx.sb.rpc('delete_schedule_item', { p_code: it.code, p_reason: why.trim() });
      if (error) { del.disabled = false; $('i-err').textContent = error.message; return; }
      dirty = () => false;
      data = null; schedReset();
      flash = t('{c} удалён.', { c: esc(it.code) });
      ctx.go(backList);
    };
    window.scrollTo(0, 0);
  }, false, propose);
}
const plural = (n, one, few, many) => n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many;
