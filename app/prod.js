// WWDC · правка средств (prod.js, 0.19): паспорт и ограничения — владелец и модераторы.
// Сохранение — одной функцией базы save_product (16_products_edit.sql): поля паспорта и ограничения
// («Не на» / «осторожно») разом; список ограничений становится ровно таким, как в форме.
// Правила (план 18.12, шаг 1):
//   * код средства задаётся при создании (предлагается из названия) и потом не меняется — на нём адрес карточки и QR;
//   * модератор: правит, вносит, «в архив» / «вернуть»; удалить — только владелец, только из архива,
//     с причиной и только если средство никто не держит (полка, отзывы, свои пропорции…) — проверяет база;
//   * «Применение» — отдельной страницей (apps.js, 0.20); острота и лестница — в «Применении» (0.21), здесь не трогаются;
//   * цены и поставщики — не трогать, пока не попросит пользователь.
// Новое средство из заявки друга: #/cat/new/<№ заявки> — название, бренд и ссылка подставляются.
// 0.26 (21_brands.sql): бренд — из списка (или новый), название — без бренда; полное имя
// (бренд + название) собирает база. pH — число, диапазон «12–14» или «нейтральный» (neutral).
// Код из формы убран в строку «адрес: … · изменить» — собирается из бренда и названия.
// 0.36 (решено с пользователем 20.12, нужен 26_entry.sql): ОДНА ФОРМА ВНЕСЕНИЯ В ДВУХ РЕЖИМАХ.
//   * друг (и любой участник) — #/cat/propose: та же карточка, всё по желанию, кроме названия и «для чего»
//     словами; + функции чипами; уходит ЗАЯВКОЙ «новое средство» (payload v2 — форма целиком), письмо
//     редакторам (notify). Своя заявка на рассмотрении правится там же: #/cat/propose/<№>;
//   * редактор — #/cat/new/<№>: «Проверить и внести» — паспорт заполнен из заявки; «Внести» = save_product
//     с request_id: заявка сама «принято», у средства — «по заявке №N · автор», автору — письмо;
//   * «в процессе» — ещё пропорция производителя (у RTU — «не применимо» сама) и источник;
//   * «проверено» руками больше не ставится — это сверка с производителем (checked_*), только показ.
// 0.53 (двуязычность, шаг 4, часть 2): у редактора под описанием, способом, мерами, примечанием и словами ограничения —
//   поле «EN» (38_texts_en.sql). Сохраняется после save_product функцией save_texts_en — только изменённое;
//   новые строки ограничений находятся по виду, цели и словам. Правка только английского — save_product не зовётся
//   (дата, журнал, «кто правил» у паспорта не меняются). Поле скрыто «в процессе» / «не применимо» — английское стирается.

import { NA_FIELDS, fieldState, naOf, isRtu } from './gaps.js';
import { notify } from './notify.js';
import { setReqFlash } from './req.js';
import { t, rz, rm, rf, enRow, enNo, enItem, enOrphan, saveTextsEn, enDone, enFail } from './i18n.js';   // 0.48; 0.51 — справочники; 0.53 — английские поля

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const ruDate = d => d ? new Date(d).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const FORMS = ['Концентрат', 'Готов к применению (RTU)'];
const KINDS = [['нельзя', 'Нельзя'], ['осторожно', 'Осторожно']];

const ctx = { sb: null, role: '', uid: '', db: () => null, reload: async () => {}, targetText: () => '', go: h => { location.hash = h; } };
export function setProdCtx(c) { Object.assign(ctx, c); }
const isEditor = () => ctx.role === 'владелец' || ctx.role === 'модератор';
const isOwner = () => ctx.role === 'владелец';

let flash = '';                      // сообщение на карточке после сохранения / архива
export function prodFlash() { const m = flash; flash = ''; return m; }
export function setProdFlash(m) { flash = m; }

// несохранённое: app.js спрашивает перед уходом со страницы
let dirty = () => false;
export function prodCanLeave() {
  if (!dirty()) return true;
  if (!confirm(t('Средство не сохранено. Уйти и потерять правку?'))) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

// код из названия: без скобок, латиницей, через дефис — «Koch Green Star (GS)» → koch-green-star
const TR = { а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'c',ч:'ch',ш:'sh',щ:'sch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya' };
export function slug(name) {
  let s = String(name || '').replace(/\([^)]*\)/g, ' ').replace(/№/g, ' ')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[а-яё]/g, c => TR[c] ?? '');
  s = s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s.slice(0, 60).replace(/-+$/, '');
}
// pH из поля: '' → пусто; «нейтральный» / «нейтр» / «neutral» → нейтральный; 7 / 5,5 / «pH 12–14»
export function parsePh(raw) {
  const v = String(raw || '').trim().replace(/^ph\s*/i, '').trim();
  if (!v) return { ph: null, ph_high: null, ph_neutral: false };
  if (/^(нейтр|neutr)/i.test(v)) return { ph: null, ph_high: null, ph_neutral: true };
  const num = x => /^\d{1,2}([.,]\d)?$/.test(x) ? +x.replace(',', '.') : NaN;
  const m = v.match(/^(\S+?)\s*[–—-]\s*(\S+)$/);
  const lo = num(m ? m[1] : v), hi = m ? num(m[2]) : null;
  if (Number.isNaN(lo) || Number.isNaN(hi) || lo > 14 || hi > 14)
    return { err: t('pH — число от 0 до 14 (один знак после запятой), диапазон «12–14» или «нейтральный».') };
  if (hi != null && hi <= lo) return { err: t('pH диапазоном — сначала меньшее: «12–14».') };
  return { ph: lo, ph_high: hi, ph_neutral: false };
}
export function phText(p) {
  if (!p) return '';
  if (p.ph_neutral) return t('нейтральный');
  if (p.ph == null) return '';
  const f = v => String(+v).replace('.', ',');
  return p.ph_high != null ? `${f(p.ph)}–${f(p.ph_high)}` : f(p.ph);
}
const lc = s => String(s || '').trim().toLowerCase();
// название начинается с бренда («Koch Green Star») — убрать бренд
function stripBrand(title, brand) {
  const s = String(title || '').trim(), b = String(brand || '').trim();
  return b && lc(s).startsWith(lc(b) + ' ') ? s.slice(b.length).trim() : s;
}

function freeCode(base, taken) {
  if (!base) return '';
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(base + '-' + i)) return base + '-' + i;
}

// ---------------------------------------------------------------- правка / новое
export async function showProdEdit($view, code, reqId = null, mode = '') {
  const db = ctx.db();
  const isNew = !code;
  const propose = mode === 'propose';                // заявка «новое средство» — та же форма
  const p = isNew ? null : db.byCode.get(code);
  const back = reqId ? '#/req/' + reqId : propose ? '#/req' : isNew ? '#/cat' : '#/p/' + code;
  if (!propose && !isEditor()) { $view.innerHTML = `<a class="back" href="${back}">← ${isNew ? t('Средства') : t('Карточка')}</a><p>${t('Вносить и править средства могут владелец и модераторы. Предложить новое средство — <a href="#/cat/propose">заполнить карточку</a> (уйдёт заявкой); правку — «Заявки».')}</p>`; return; }
  if (!isNew && !p) { $view.innerHTML = `<a class="back" href="#/cat">${t('← Средства')}</a><p>${t('Средства с кодом «{c}» нет.', { c: esc(code) })}</p>`; return; }
  if (p?.archived_at) { location.hash = '#/p/' + p.code; return; }

  let req = null;
  if (isNew && reqId) {
    $view.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
    const { data } = await ctx.sb.from('requests').select('id, kind, payload, body, status, author_id').eq('id', reqId).maybeSingle();
    req = data;
    if (propose && (!req || req.author_id !== ctx.uid || req.status !== 'на рассмотрении' || req.kind !== 'новое средство')) {
      $view.innerHTML = `<a class="back" href="#/req">${t('← Заявки')}</a><p>${t('Править можно только свою заявку «новое средство», пока она на рассмотрении.')}</p>`; return;
    }
  }
  const intake = isNew && !propose && !!req;         // «Проверить и внести»
  const pl = req?.payload || {};
  const v2 = pl.v === 2;
  const brands = db.brands;                         // null — 21_brands.sql не запущен
  const brandById = new Map((brands || []).map(b => [b.id, b]));
  // из заявки: бренд — по имени или полному имени; нет такого — новый
  let b0 = p?.brand_id ? brandById.get(p.brand_id) : v2 && pl.brand_id ? brandById.get(+pl.brand_id) || null : null;
  if (!p && brands && !b0 && (pl.maker || pl.brand_name || pl.name)) {
    pl.maker = pl.maker || pl.brand_name;
    b0 = brands.find(b => pl.maker && (lc(b.name) === lc(pl.maker) || lc(b.full_name) === lc(pl.maker)))
      || brands.filter(b => lc(pl.name).startsWith(lc(b.name) + ' ')).sort((a, c) => c.name.length - a.name.length)[0] || null;
  }
  const f = {
    code: '', codeTouched: false,
    brand: b0 ? String(b0.id) : (!p && pl.maker ? 'new' : ''),
    newBrand: !b0 && !p && pl.maker ? String(pl.maker).trim() : '',
    brandFull: b0?.full_name || '',
    title: p ? (p.title ?? p.name) : stripBrand(pl.name || '', b0?.name || pl.maker || ''),
    form: p?.form || 'Концентрат', dilutable: p ? !!p.dilutable : true,
    maker_ratio: p?.maker_ratio || '', ph: phText(p),
    discontinued: !!p?.discontinued,
    description: p?.description || '', usage: p?.usage || '', safety: p?.safety || '', note: p?.note || '',
    description_en: p?.description_en || '', usage_en: p?.usage_en || '', safety_en: p?.safety_en || '', note_en: p?.note_en || '',
    source: p?.source || pl.url || '',
    restr: (p?.restr || []).map(r => ({ id: r.id, kind: r.kind,
      t: r.surface_id ? 's:' + r.surface_id : r.material_id ? 'm:' + r.material_id : '',
      max: r.max_strength ? String(r.max_strength) : '', note: r.note || '', note_en: r.note_en || '' })),
    substantive: false,
    // 0.27: текст / в процессе / не применимо (gaps.js; «не применимо» — products.na, 22_not_applicable.sql)
    st: Object.fromEntries(NA_FIELDS.map(x => [x.k, p ? fieldState(p, x.k) : 'wip'])),
    fns: [], body: propose && req ? req.body || '' : '',
    apps: [],                                        // 0.39: «где и как» в заявке — строки будущего «Применения»
  };
  if (v2) Object.assign(f, {                         // заявка 0.36 — форма целиком
    brandFull: pl.brand_full ?? f.brandFull, title: pl.title ?? f.title, form: pl.form || f.form,
    dilutable: pl.dilutable ?? f.dilutable, maker_ratio: pl.maker_ratio || '', ph: pl.ph || '',
    discontinued: !!pl.discontinued, description: pl.description || '', usage: pl.usage || '', safety: pl.safety || '',
    note: pl.note || '', source: pl.source || '',
    restr: (pl.restr || []).map(r => ({ id: null, kind: r.kind || 'нельзя', t: r.t || '', max: r.max || '', note: r.note || '', note_en: '' })),
    st: { ...f.st, ...Object.fromEntries(Object.entries(pl.st || {}).filter(([k]) => NA_FIELDS.some(x => x.k === k))) },
    fns: Array.isArray(pl.functions) ? pl.functions : [],
    apps: (pl.apps || []).map((a, i) => ({ k: i + 1, fn: a.fn || '', zid: a.zid || '', sids: (a.sids || []).map(Number),
      w: a.w ?? '', s: a.s ?? '', note: a.note || '' })),
  });
  if (isNew && f.st.maker_ratio === 'wip' && isRtu(f) && !f.maker_ratio) f.st.maker_ratio = 'na';
  const hasNa = (p && 'na' in p) || db.list.some(x => 'na' in x);
  const taken = new Set(db.list.map(x => x.code));
  const brandName = () => f.brand === 'new' ? f.newBrand.trim() : brandById.get(+f.brand)?.name || '';
  const fullName = () => [brandName(), f.title.trim()].filter(Boolean).join(' ');
  if (isNew && !propose) f.code = freeCode(slug(fullName()), taken);
  const snap = () => JSON.stringify({ ...f, codeTouched: 0, substantive: 0 });
  const start = snap();
  dirty = () => snap() !== start;
  // 0.53: английские поля — у редактора и только если в базе есть 38 (столбцы _en)
  const hasEn = !propose && (p ? 'description_en' in p : db.list.some(x => 'description_en' in x));
  const EN_KEYS = ['description_en', 'usage_en', 'safety_en', 'note_en'];
  const snapMain = () => JSON.stringify({ ...f, codeTouched: 0, substantive: 0, ...Object.fromEntries(EN_KEYS.map(k => [k, 0])),
    restr: f.restr.map(r => ({ ...r, note_en: 0 })) });
  const startMain = snapMain();
  const en = (id, k, o) => hasEn ? enRow(`id="${id}"`, f[k], o) : '';

  // цели ограничений: материал «везде» и поверхности по зонам; архивные — только если уже стоят
  const used = new Set(f.restr.map(r => r.t));
  const mats = [...db.materials].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  const zones = db.zoneOrder.map(z => ({ z, ss: db.surfaces.filter(s => s.zone?.name === z && (!s.archived || used.has('s:' + s.id)))
    .sort((a, b) => a.material.name.localeCompare(b.material.name, 'ru')) })).filter(g => g.ss.length);
  const targetOpts = sel => `<option value=""${sel === '' ? ' selected' : ''}>${t('— словами (без поверхности)')}</option>
    <optgroup label="${esc(t('Материал — везде'))}">${mats.map(m => `<option value="m:${m.id}"${sel === 'm:' + m.id ? ' selected' : ''}>${t('{m} — везде', { m: esc(rm(m.name)) })}</option>`).join('')}</optgroup>
    ${zones.map(g => `<optgroup label="${esc(rz(g.z))}">${g.ss.map(s => `<option value="s:${s.id}"${sel === 's:' + s.id ? ' selected' : ''}>${esc(rz(g.z))}: ${esc(rm(s.material.name))}</option>`).join('')}</optgroup>`).join('')}`;
  const asRestr = r => {
    const [k, id] = r.t ? r.t.split(':') : ['', ''];
    const out = { kind: r.kind, note: r.note.trim() || null, max_strength: /^\d+$/.test(r.max.trim()) ? +r.max.trim() : null };
    if (k === 's') { out.surface = db.surfaces.find(s => s.id === +id); out.surface_id = +id; }
    if (k === 'm') { out.material = db.materials.find(m => m.id === +id); out.material_id = +id; }
    return out;
  };

  // шапка поля с переключателем: текст / в процессе / не применимо
  function stHead(k, title, forId, note = '') {
    const first = k === 'ph' ? t('значение') : k === 'restrictions' ? t('есть') : t('текст');
    const opts = [['text', first], ['wip', t('в процессе')], ['na', naOf(k)]];
    return `<div class="sthead">${title ? `<label${forId ? ` for="${forId}"` : ''}>${t(title)}${note ? ` <span class="muted">— ${t(note)}</span>` : ''}</label>` : ''}
      <span class="seg st" data-st="${k}">${opts.map(([v, w]) => `<button type="button" data-v="${v}" class="${f.st[k] === v ? 'on' : ''}">${w}</button>`).join('')}</span></div>`;
  }
  $view.innerHTML = `
    <a class="back" href="${back}">← ${propose ? (req ? t('Заявка') : t('Заявки')) : intake ? t('Заявка') : isNew ? t('Средства') : esc(p.name)}</a>
    <form class="pedit prodedit" id="pf" autocomplete="off">
      <div class="pcodebig">${propose ? (req ? t('Заявка № {n} — новое средство', { n: req.id }) : t('Предложить новое средство')) : isNew ? (intake ? t('Проверить и внести') : t('Новое средство')) : esc(p.code) + ` <span class="muted">${t('· код не меняется')}</span>`}</div>
      ${propose ? `<div class="hint pintro">${t('Та же карточка, что у средств в базе. Заполните, что знаете — остальное оставьте «в процессе»: обязательны только название и «для чего». Уйдёт заявкой; внесёт владелец или модератор, ответ придёт письмом.')}</div>` : ''}
      ${intake ? `<div class="flash">${t('Заявка')} <a href="#/req/${req.id}">№ ${req.id}</a> · ${esc(ctx.db()?.who?.get(req.author_id) || '—')}${req.body ? ': ' + esc(req.body.split('\n')[0].slice(0, 140)) : ''}${f.fns.length ? `<div class="muted small">${t('Функции: {f} — для «Применения» после внесения.', { f: esc(f.fns.join(', ')) })}</div>` : ''}<div class="muted small">${t('Проверьте и поправьте; «Внести» — заявка сама станет «принято», автору уйдёт письмо.')}</div></div>` : ''}
      ${brands ? '' : `<div class="flash">${t('В базе нет списка брендов — сначала запустить 21_brands.sql (SQL Editor, роль postgres). До этого средство не сохранится.')}</div>`}
      <div class="two">
        <div><label for="f-brand">${t('Бренд')}</label>
          <select id="f-brand" class="full">
            <option value=""${f.brand === '' ? ' selected' : ''}>${t('— выбрать')}</option>
            ${(brands || []).filter(b => !b.archived_at || +f.brand === b.id).map(b =>
              `<option value="${b.id}"${String(b.id) === f.brand ? ' selected' : ''}>${esc(b.name)}${b.full_name ? ' · ' + esc(b.full_name) : ''}</option>`).join('')}
            <option value="new"${f.brand === 'new' ? ' selected' : ''}>${t('+ новый бренд…')}</option>
          </select>
          <div id="f-newb"${f.brand === 'new' ? '' : ' hidden'}>
            <label for="f-nbname">${t('Новый бренд')} <span class="muted">${t('— полностью, как пишет производитель')}</span></label>
            <input type="text" id="f-nbname" value="${esc(f.newBrand)}" placeholder="Auto Finesse" maxlength="40">
          </div></div>
        <div hidden><input type="text" id="f-bfull" value="${esc(f.brandFull)}"></div>
      </div>
      <div class="hint" id="f-bfullh"></div>
      <label for="f-title">${t('Название')} <span class="muted">${t('— без бренда, как на этикетке')}</span></label>
      <input type="text" id="f-title" value="${esc(f.title)}" placeholder="Green Star (GS)" required>
      <div class="hint" id="f-nameh"></div>
      ${isNew && !propose ? `<div id="f-codew" hidden>
        <label for="f-code">${t('Адрес карточки и QR')} <span class="muted">${t('— латиницей; потом не меняется')}</span></label>
        <input type="text" id="f-code" value="${esc(f.code)}" spellcheck="false" autocapitalize="off"></div>` : ''}
      ${hasNa ? '' : `<div class="flash">${t('«Не применимо» у полей сохранится только после 22_not_applicable.sql (SQL Editor, роль postgres).')}</div>`}
      <div class="two">
        <div><label for="f-form">${t('Форма')}</label><select id="f-form" class="full">${FORMS.map(x => `<option value="${esc(x)}"${x === f.form ? ' selected' : ''}>${esc(t(x))}</option>`).join('')}</select></div>
        <div></div>
      </div>
      ${stHead('maker_ratio', 'Пропорция производителя', 'f-ratio', 'текстом, как на бутылке')}
      <div data-stbody="maker_ratio"${f.st.maker_ratio === 'text' ? '' : ' hidden'}><input type="text" id="f-ratio" value="${esc(f.maker_ratio)}" placeholder="1:5 – 1:50"></div>
      <div class="hint">${propose ? t('Для чего и в какой пропорции по зонам — словами внизу и функциями.') : t('Пропорции по зонам — в «Применении» (с карточки: «Применение» › «править»).')}</div>
      ${stHead('ph', 'pH', '')}
      <div data-stbody="ph"${f.st.ph === 'text' ? '' : ' hidden'}>
        <input type="text" id="f-ph" value="${esc(f.ph)}" placeholder="${esc(t('12,5 · 12–14 · нейтральный'))}" aria-label="pH">
        <div class="hint" id="f-phh"></div>
      </div>
      <div class="covmats">
        <label class="check"><input type="checkbox" id="f-dil"${f.dilutable ? ' checked' : ''}> ${t('разбавляется водой')}</label>
        <label class="check"><input type="checkbox" id="f-disc"${f.discontinued ? ' checked' : ''}> ${t('снято с производства')}</label>
      </div>

      <h2>${t('Ограничения')}</h2>
      ${stHead('restrictions', '', '')}
      <div data-stbody="restrictions"${f.st.restrictions === 'text' ? '' : ' hidden'}>
        <div class="hint" style="margin:0 0 10px">${t('«Нельзя» — на розовом («Не на»), на этикетке и стене. «Осторожно» — жирным строкой. Поверхность — зона и материал; материал — везде; словами — когда ни то ни другое («поликарбонат», «весь салон»).')}</div>
        <div id="f-restr"></div>
        <button class="btn ghost small" type="button" id="f-radd">${t('+ ограничение')}</button>
        <div class="rprev" id="f-rprev"></div>
      </div>

      <h2>${t('Тексты')}</h2>
      ${!propose && !hasEn ? enNo() : ''}
      ${stHead('description', 'Описание', 'f-desc')}
      <div data-stbody="description"${f.st.description === 'text' ? '' : ' hidden'}><textarea id="f-desc" rows="2">${esc(f.description)}</textarea>${en('f-desc-en', 'description_en')}</div>
      ${stHead('usage', 'Способ применения', 'f-usage')}
      <div data-stbody="usage"${f.st.usage === 'text' ? '' : ' hidden'}><textarea id="f-usage" rows="2">${esc(f.usage)}</textarea>${en('f-usage-en', 'usage_en')}</div>
      ${stHead('safety', 'Меры безопасности / СИЗ', 'f-safety', 'текст производителя целиком')}
      <div data-stbody="safety"${f.st.safety === 'text' ? '' : ' hidden'}><textarea id="f-safety" rows="2">${esc(f.safety)}</textarea>${en('f-safety-en', 'safety_en', { safety: true })}</div>
      <label for="f-note">${t('Примечание')} <span class="muted">${t('— общее, видно всем на карточке')}</span></label><textarea id="f-note" rows="1">${esc(f.note)}</textarea>${en('f-note-en', 'note_en')}
      ${stHead('source', 'Источник', 'f-src', 'откуда сведения: сайт или паспорт производителя, ссылка')}
      <div data-stbody="source"${f.st.source === 'text' ? '' : ' hidden'}><input type="text" id="f-src" value="${esc(f.source)}" placeholder="${esc(t('https://… · паспорт производителя'))}"></div>
      ${p ? `<div class="hint">${p.checked_at ? `${t('Сверено с производителем {d}', { d: esc(ruDate(p.checked_at)) })}${p.checked_by ? ' · ' + esc(p.checked_by) : ''}${p.checked_url ? ` · <a href="${esc(p.checked_url)}" target="_blank" rel="noopener">${t('ссылка')}</a>` : ''}` : t('С производителем не сверено')} ${t('— сверку ставит отчёт сверки, не форма.')}</div>` : ''}

      ${propose ? `<h2>${t('Для чего')}</h2>
        <label>${t('Функции')} <span class="muted">${t('— по желанию')}</span></label>
        <div class="chips pfns" id="f-fns">${[...db.fn.keys()].map(c => `<button type="button" class="code${f.fns.includes(c) ? ' on' : ''}" data-fn="${esc(c)}" title="${esc(rf(c, db.fn.get(c)?.name || ''))}">${esc(c)}</button>`).join('')}</div>
        <label>${t('Где и как')} <span class="muted">${t('— по желанию: функция, зона, материалы, пропорция; редактор возьмёт строки в «Применение»')}</span></label>
        <div id="f-apps" class="appsedit"></div>
        <button class="btn ghost small" type="button" id="f-aadd">${t('+ строка')}</button>
        <label for="f-body">${t('Словами')} <span class="muted">${t('— обязательно: для чего, где, в какой пропорции, чем лучше того, что есть')}</span></label>
        <textarea id="f-body" rows="3">${esc(f.body)}</textarea>` : ''}

      ${isNew ? '' : `<label class="check sub"><input type="checkbox" id="f-subst"><span>${t('Правка по существу — дата «ред.» на печатной карточке станет сегодняшней, карточку перепечатать')}
        <span class="muted">(${t('сейчас: {d}', { d: p.changed_on ? t('ред. {d}', { d: ruDate(p.changed_on) }) : t('без даты') })})</span></span></label>`}

      <div class="actions">
        <button class="btn" type="submit" id="f-save">${propose ? (req ? t('Сохранить заявку') : t('Отправить заявкой')) : isNew ? t('Внести') : t('Сохранить')}</button>
        <a class="btn ghost" href="${back}">${t('Отмена')}</a>
        ${isNew ? '' : `<button class="btn ghost right" type="button" id="f-arch">${t('В архив')}</button>`}
      </div>
      <div class="err" id="f-err"></div>
    </form>`;

  const $ = id => document.getElementById(id);
  const fit = el => { el.style.height = 'auto'; el.style.height = el.scrollHeight + 2 + 'px'; };
  const bindText = (id, key) => { const el = $(id); if (el.tagName === 'TEXTAREA') fit(el); el.oninput = () => { f[key] = el.value; if (el.tagName === 'TEXTAREA') fit(el); }; };
  bindText('f-ratio', 'maker_ratio');
  bindText('f-desc', 'description'); bindText('f-usage', 'usage'); bindText('f-safety', 'safety'); bindText('f-note', 'note'); bindText('f-src', 'source');
  if (hasEn) { bindText('f-desc-en', 'description_en'); bindText('f-usage-en', 'usage_en'); bindText('f-safety-en', 'safety_en'); bindText('f-note-en', 'note_en'); }
  function setSt(k, v) {
    f.st[k] = v;
    document.querySelectorAll(`#pf .seg.st[data-st="${k}"] button`).forEach(x => x.classList.toggle('on', x.dataset.v === v));
    const body = document.querySelector(`#pf [data-stbody="${k}"]`); if (body) body.hidden = v !== 'text';
  }
  document.querySelectorAll('#pf .seg.st').forEach(seg => seg.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const k = seg.dataset.st, v = b.dataset.v;
    if (k === 'restrictions' && v !== 'text' && f.restr.some(r => r.t || r.note.trim())
        && !confirm(t('Строки ограничений уберутся при сохранении. Дальше?'))) return;
    f.st[k] = v;
    seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    const body = document.querySelector(`#pf [data-stbody="${k}"]`);
    body.hidden = v !== 'text';
    if (v === 'text') { const el = body.querySelector('textarea, input'); if (el) { if (el.tagName === 'TEXTAREA') fit(el); el.focus(); } }
  });

  // бренд, название, адрес: строка под названием показывает, как средство будет называться
  let stripped = '', lastHint = '';
  function nameHint() {
    const n = fullName(), c = f.code.trim();
    const dup = n && db.list.some(x => x !== p && lc(x.name) === lc(n));
    const codeBad = isNew && c && (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c) || taken.has(c));
    const html = [
      !brandName() ? (propose ? `<span class="muted">${t('бренд — если знаете')}</span>` : `<span class="cwarn">${t('Выберите бренд.')}</span>`) : '',
      n ? `${t('На карточке:')} <b>${esc(n)}</b>` : '',
      dup ? `<span class="cwarn">${t('такое средство уже есть')}</span>` : '',
      propose ? '' : isNew ? (c ? `${t('адрес:')} <span class="${codeBad ? 'cwarn' : ''}">${esc(c)}</span>${codeBad ? (taken.has(c) ? t(' — занят') : t(' — только латинские строчные, цифры, дефис')) : ''}` : '')
              + (c || f.codeTouched ? ` · <a href="#" id="f-codeedit">${f.codeTouched ? t('вернуть из названия') : t('изменить')}</a>` : '')
            : t('адрес: {c} — не меняется', { c: esc(p.code) }),
      stripped ? `<span class="muted">${t('бренд «{b}» убран из названия — он добавится сам', { b: esc(stripped) })}</span>` : '',
    ].filter(Boolean).join(' · ');
    // тот же текст — не перерисовывать: иначе клик по «изменить» сразу после ввода названия
    // теряется (уход из поля перерисовывает строку между нажатием и отпусканием кнопки мыши)
    if (html === lastHint) return;
    lastHint = html; $('f-nameh').innerHTML = html;
    const ce = $('f-codeedit');
    if (ce) ce.onclick = ev => {
      ev.preventDefault();
      if (f.codeTouched) { f.codeTouched = false; $('f-codew').hidden = true; recode(); }
      else { f.codeTouched = true; $('f-codew').hidden = false; $('f-code').focus(); nameHint(); }
    };
  }
  function recode() {
    if (isNew && !propose && !f.codeTouched) { f.code = freeCode(slug(fullName()), taken); $('f-code').value = f.code; }
    nameHint();
  }
  // бренд в начале названия: выбран бренд — убрать его; не выбран — узнать по списку и выбрать
  function tidyTitle() {
    let tt = f.title.trim();
    if (!f.brand && brands) {
      const b = brands.filter(x => !x.archived_at && lc(tt).startsWith(lc(x.name) + ' ')).sort((a, c) => c.name.length - a.name.length)[0];
      if (b) { f.brand = String(b.id); $('f-brand').value = f.brand; f.brandFull = b.full_name || ''; $('f-bfull').value = f.brandFull; }
    }
    const bn = brandName(), t2 = stripBrand(tt, bn);
    if (t2 !== tt && t2) { stripped = bn; f.title = t2; $('f-title').value = t2; }
    recode(); fullHint();
  }
  function fullHint() {
    const b = brandById.get(+f.brand);
    $('f-bfullh').textContent = b && lc(f.brandFull) !== lc(b.full_name) ? t('Полное имя поменяется у бренда {b} — у всех его средств.', { b: b.name }) : '';
  }
  $('f-brand').onchange = e => {
    f.brand = e.target.value;
    $('f-newb').hidden = f.brand !== 'new';
    f.brandFull = f.brand === 'new' ? '' : brandById.get(+f.brand)?.full_name || '';
    $('f-bfull').value = f.brandFull;
    if (f.brand === 'new') $('f-nbname').focus();
    tidyTitle();
  };
  $('f-nbname').oninput = e => { f.newBrand = e.target.value; recode(); };
  $('f-nbname').onchange = () => tidyTitle();
  $('f-bfull').oninput = e => { f.brandFull = e.target.value; fullHint(); };
  $('f-title').oninput = e => { f.title = e.target.value; stripped = ''; recode(); };
  $('f-title').onchange = () => tidyTitle();
  if (isNew && !propose) $('f-code').oninput = e => { f.code = e.target.value.trim().toLowerCase(); nameHint(); };
  $('f-ph').oninput = e => {
    f.ph = e.target.value;
    const r = parsePh(f.ph);
    $('f-phh').innerHTML = r.err ? `<span class="cwarn">${esc(r.err)}</span>` : r.ph_neutral ? t('На карточке: pH нейтральный') : '';
  };
  if (isNew && f.title) tidyTitle(); else { nameHint(); fullHint(); }
  $('f-form').onchange = e => {
    f.form = e.target.value; f.dilutable = f.form === 'Концентрат'; $('f-dil').checked = f.dilutable;
    // у RTU пропорции производителя нет: пустая «в процессе» → «не применимо» (и обратно у концентрата)
    if (!f.maker_ratio.trim()) setSt('maker_ratio', isRtu(f) ? (f.st.maker_ratio === 'wip' ? 'na' : f.st.maker_ratio) : (f.st.maker_ratio === 'na' ? 'wip' : f.st.maker_ratio));
  };
  $('f-dil').onchange = e => { f.dilutable = e.target.checked; };
  $('f-disc').onchange = e => { f.discontinued = e.target.checked; };
  const $fns = $('f-fns');
  if ($fns) $fns.onclick = e => {
    const b = e.target.closest('[data-fn]'); if (!b) return;
    const c = b.dataset.fn, on = !f.fns.includes(c);
    f.fns = on ? [...f.fns, c] : f.fns.filter(x => x !== c);
    b.classList.toggle('on', on);
  };
  // 0.39: «где и как» (только в заявке)
  const $apps = $('f-apps');
  const aZones = [...new Map(db.surfaces.filter(x => !x.archived && x.zone).map(x => [x.zone.id, x.zone])).values()]
    .sort((a, b) => db.zoneOrder.indexOf(a.name) - db.zoneOrder.indexOf(b.name));
  let aseq = f.apps.length;
  function drawApps() {
    const rtu = isRtu(f);
    $apps.innerHTML = f.apps.map(a => `<div class="rrow arow" data-k="${a.k}">
      <div class="rtop">
        <select data-a="fn" aria-label="${esc(t('Функция'))}"><option value="">${t('— функция')}</option>${[...db.fn.values()].map(x => `<option value="${esc(x.code)}"${x.code === a.fn ? ' selected' : ''}>${esc(x.code)}${x.name && x.name !== x.code ? ' — ' + esc(rf(x.code, x.name)) : ''}</option>`).join('')}</select>
        <select data-a="zid" aria-label="${esc(t('Зона'))}"><option value="">${t('— зона')}</option>${aZones.map(z => `<option value="${z.id}"${z.id === +a.zid ? ' selected' : ''}>${esc(rz(z.name))}</option>`).join('')}</select>
        <span class="abtn"><button type="button" class="rdel" data-adel title="${esc(t('убрать строку'))}" aria-label="${esc(t('убрать строку'))}">✕</button></span>
      </div>
      <div class="covmats">${a.zid ? db.surfaces.filter(x => x.zone?.id === +a.zid && !x.archived).sort((x, y) => x.material.name.localeCompare(y.material.name, 'ru'))
        .map(x => `<label class="check"><input type="checkbox" data-sid="${x.id}"${a.sids.includes(x.id) ? ' checked' : ''}> ${esc(rm(x.material.name))}</label>`).join('') : `<span class="muted">${t('сначала зона')}</span>`}</div>
      ${rtu ? '' : `<div class="aratio"><span class="anum">1:<input type="text" data-a="w" inputmode="numeric" value="${esc(a.w)}" placeholder="30" aria-label="${esc(t('самая слабая 1:N'))}"> … 1:<input type="text" data-a="s" inputmode="numeric" value="${esc(a.s)}" placeholder="5" aria-label="${esc(t('самая крепкая 1:N'))}"></span></div>`}
      <input type="text" data-a="note" value="${esc(a.note)}" placeholder="${esc(rtu ? t('как применять — словами, если нужно') : t('пропорция словами — если в числа не укладывается'))}">
    </div>`).join('');
  }
  if ($apps) {
    drawApps();
    $('f-aadd').onclick = () => { f.apps.push({ k: ++aseq, fn: f.fns[0] || '', zid: '', sids: [], w: '', s: '', note: '' }); drawApps(); };
    const A = el => f.apps.find(a => a.k === +el.closest('.arow')?.dataset.k);
    $apps.onclick = e => { if (!e.target.closest('[data-adel]')) return; const a = A(e.target); f.apps.splice(f.apps.indexOf(a), 1); drawApps(); };
    $apps.onchange = e => {
      const a = A(e.target); if (!a) return;
      if (e.target.dataset.sid) { const id = +e.target.dataset.sid; a.sids = e.target.checked ? [...a.sids, id] : a.sids.filter(x => x !== id); return; }
      if (e.target.dataset.a === 'fn') a.fn = e.target.value;
      if (e.target.dataset.a === 'zid') { a.zid = e.target.value ? +e.target.value : ''; a.sids = []; drawApps(); }
    };
    $apps.oninput = e => { const a = A(e.target), k = e.target.dataset.a; if (a && ['w', 's', 'note'].includes(k)) a[k] = e.target.value; };
    $('f-form').addEventListener('change', drawApps);
  }
  if ($('f-body')) { fit($('f-body')); $('f-body').oninput = e => { f.body = e.target.value; fit(e.target); }; }
  const subst = $('f-subst');
  if (subst) subst.onchange = () => { f.substantive = subst.checked; };

  // ограничения
  function drawRestr() {
    $('f-restr').innerHTML = f.restr.length ? f.restr.map((r, i) => `
      <div class="rrow" data-i="${i}">
        <div class="rtop">
          <span class="seg">${KINDS.map(([k, w]) => `<button type="button" data-k="${k}" class="${r.kind === k ? 'on' : ''}">${t(w)}</button>`).join('')}</span>
          <button type="button" class="rdel" title="${esc(t('убрать'))}" aria-label="${esc(t('убрать'))}">✕</button>
        </div>
        <select class="full" data-f="t" aria-label="${esc(t('Где'))}">${targetOpts(r.t)}</select>
        <div class="rbot">
          <input type="text" data-f="note" value="${esc(r.note)}" placeholder="${esc(r.t ? t('уточнение — необязательно (крайний случай…)') : t('словами — обязательно'))}">
          <span class="rmax">${t('не крепче 1:')}<input type="text" data-f="max" inputmode="numeric" value="${esc(r.max)}" placeholder="—" aria-label="${esc(t('не крепче 1:N'))}"></span>
        </div>
        ${hasEn ? enRow('data-f="note_en"', r.note_en, { area: false }) : ''}
      </div>`).join('') : `<p class="muted">${t('Ограничений нет.')}</p>`;
    drawPrev();
  }
  function drawPrev() {
    const rs = f.restr.filter(r => r.t || r.note.trim()).map(asRestr);
    const no = rs.filter(r => r.kind === 'нельзя'), care = rs.filter(r => r.kind === 'осторожно');
    $('f-rprev').innerHTML = rs.length ? `<div class="muted small">${t('Так на карточке:')}</div>
      ${no.length ? `<div class="no"><b>${t('Не на:')}</b> ${no.map(r => esc(ctx.targetText(r))).join('; ')}</div>` : ''}
      ${care.map(r => `<div class="careful">${t('Осторожно:')} ${esc(ctx.targetText(r))}</div>`).join('')}` : '';
  }
  $('f-restr').onclick = e => {
    const row = e.target.closest('.rrow'); if (!row) return;
    const i = +row.dataset.i;
    const k = e.target.closest('.seg button');
    if (k) { f.restr[i].kind = k.dataset.k; row.querySelectorAll('.seg button').forEach(b => b.classList.toggle('on', b === k)); drawPrev(); return; }
    if (e.target.closest('.rdel')) {
      const r = f.restr[i];
      if ((r.t || r.note.trim()) && !confirm(t('Убрать это ограничение?'))) return;
      f.restr.splice(i, 1); drawRestr();
    }
  };
  $('f-restr').oninput = e => {
    const row = e.target.closest('.rrow'), k = e.target.dataset.f; if (!row || !k) return;
    const r = f.restr[+row.dataset.i];
    r[k] = e.target.value;
    if (k === 't') row.querySelector('[data-f=note]').placeholder = r.t ? t('уточнение — необязательно (крайний случай…)') : t('словами — обязательно');
    drawPrev();
  };
  $('f-radd').onclick = () => {
    f.restr.push({ id: null, kind: 'нельзя', t: '', max: '', note: '', note_en: '' });
    drawRestr();
    $('f-restr').querySelector('.rrow:last-child select')?.focus();
  };
  drawRestr();

  $('pf').onsubmit = async ev => {
    ev.preventDefault();
    const $err = $('f-err'), $b = $('f-save');
    const title = f.title.trim(), name = fullName();
    const on = k => f.st[k] === 'text';
    const ph = on('ph') ? parsePh(f.ph) : { ph: null, ph_high: null, ph_neutral: false };
    const na = NA_FIELDS.map(x => x.k).filter(k => f.st[k] === 'na');
    const restrErr = on('restrictions') && f.restr.some(r => !r.t && !r.note.trim()) ? t('В ограничении без поверхности и материала нужны слова (или уберите строку).')
      : on('restrictions') && f.restr.some(r => r.max.trim() && !/^[1-9]\d*$/.test(r.max.trim())) ? t('«Не крепче 1:N» — N целое больше нуля.') : '';
    const label0 = $b.textContent;

    // «где и как»: пустые строки (без функции и материалов) выбрасываются; число — N из 1:N, 0 — без разбавления
    const n1 = v => { const x = String(v ?? '').trim().toLowerCase(); if (!x) return null; if (/^(без|undil)/.test(x)) return 0;
      const m = x.match(/^(?:1\s*:\s*)?(\d+)$/); return m ? +m[1] : NaN; };
    function appsErr() {
      for (const a of f.apps) {
        if (!a.fn && !a.sids.length) continue;
        if (!a.fn) return t('«Где и как»: у строки нет функции.');
        if (!a.sids.length) return t('«Где и как», {f}: отметьте материалы зоны.', { f: a.fn });
        if (!isRtu(f) && (Number.isNaN(n1(a.w)) || Number.isNaN(n1(a.s)))) return t('«Где и как», {f}: пропорция — число N из 1:N (или словами ниже).', { f: a.fn });
      }
      return '';
    }
    function appsOut() {
      return f.apps.filter(a => a.fn && a.sids.length).map(a => {
        let w = isRtu(f) ? null : n1(a.w), s2 = isRtu(f) ? null : n1(a.s);
        if (w != null && s2 != null && w < s2) [w, s2] = [s2, w];
        return { fn: a.fn, zid: +a.zid, sids: a.sids, rtu: isRtu(f), w, s: s2, note: a.note.trim() };
      });
    }

    // ---- заявка: та же форма целиком → requests.payload (v2); обязательны название и «для чего»
    if (propose) {
      const err = !title ? t('Нет названия.')
        : f.brand === 'new' && !f.newBrand.trim() ? t('Впишите новый бренд — или выберите «— выбрать», если не знаете.')
        : db.list.some(x => lc(x.name) === lc(name)) ? t('«{n}» уже есть в базе — заявка не нужна (правку — заявкой «правка»).', { n: name })
        : ph.err ? ph.err : restrErr
        || appsErr()
        || (!f.body.trim() ? t('Напишите словами, для чего средство (внизу формы).') : '');
      if (err) { $err.textContent = err; return; }
      if (req && !dirty()) { ctx.go('#/req/' + req.id); return; }
      const bid = f.brand && f.brand !== 'new' ? +f.brand : null;
      const pload = {
        v: 2, name, title, brand_id: bid, brand_name: brandName() || null, brand_full: f.brandFull.trim() || null,
        form: f.form, dilutable: f.dilutable, maker_ratio: on('maker_ratio') ? f.maker_ratio.trim() : '', ph: on('ph') ? f.ph.trim() : '',
        description: on('description') ? f.description.trim() : '', usage: on('usage') ? f.usage.trim() : '', safety: on('safety') ? f.safety.trim() : '',
        note: f.note.trim(), source: on('source') ? f.source.trim() : '', discontinued: f.discontinued,
        restr: on('restrictions') ? f.restr.filter(r => r.t || r.note.trim()).map(({ kind, t, max, note }) => ({ kind, t, max: max.trim(), note: note.trim() })) : [],
        st: f.st, functions: f.fns, apps: appsOut(),
        ...(/^https?:\/\//i.test(f.source.trim()) ? { url: f.source.trim() } : {}),
        maker: brandName() || null,                 // для старого показа заявки (до 0.36)
      };
      $b.disabled = true; $b.textContent = t('Отправляю…'); $err.textContent = '';
      const row = { kind: 'новое средство', target_table: 'products', target_code: null, payload: pload, body: f.body.trim() };
      const q = req ? ctx.sb.from('requests').update(row).eq('id', req.id) : ctx.sb.from('requests').insert(row);
      const { data, error } = await q.select('id').maybeSingle();
      if (error || !data) { $b.disabled = false; $b.textContent = label0; $err.textContent = t('Не отправилось: {e}', { e: error?.message || t('заявку уже разобрали — откройте заново') }); return; }
      dirty = () => false;
      let msg = req ? t('Заявка поправлена.') : t('Заявка отправлена.');
      if (!req) { const n = await notify(ctx.sb, 'request_new', { id: data.id }); msg += ' ' + (n.ok ? (n.sent ? t('Редакторам ушло письмо.') : '') : n.msg); }
      setReqFlash(msg);
      ctx.go('#/req/' + data.id);
      return;
    }

    const err = !brands ? t('В базе нет списка брендов — запустить 21_brands.sql.')
      : !f.brand ? t('Выберите бренд (или «+ новый бренд…»).')
      : f.brand === 'new' && !f.newBrand.trim() ? t('Впишите новый бренд — полностью, как пишет производитель.')
      : !title ? t('Нет названия.')
      : isNew && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.code.trim()) ? t('Адрес — латинские строчные, цифры и дефис (koch-green-star): «изменить» под названием.')
      : isNew && taken.has(f.code.trim()) ? t('Такой адрес уже есть — «изменить» под названием.')
      : db.list.some(x => x !== p && lc(x.name) === lc(name)) ? t('«{n}» уже есть в базе.', { n: name })
      : ph.err ? ph.err
      : na.length && !hasNa ? t('«Не применимо» сохранится только после 22_not_applicable.sql — запустить его (или выбрать «в процессе»).')
      : restrErr
      || enErr();
    if (err) { $err.textContent = err; return; }
    if (!isNew && !dirty()) { location.hash = back; return; }
    $b.disabled = true; $b.textContent = t('Сохраняю…'); $err.textContent = '';
    if (!isNew && hasEn && snapMain() === startMain) return onlyEn();   // правка только английского — паспорт не трогается
    const payload = {
      title, form: f.form, dilutable: f.dilutable, maker_ratio: on('maker_ratio') ? f.maker_ratio : '',
      ph: ph.ph, ph_high: ph.ph_high, ph_neutral: ph.ph_neutral,
      ...(f.brand === 'new' ? { brand: { name: f.newBrand.trim(), full_name: null } }   // 0.39: «полностью» не ведётся — бренд и так полностью
        : { brand_id: +f.brand }),
      description: on('description') ? f.description : '', usage: on('usage') ? f.usage : '', safety: on('safety') ? f.safety : '',
      note: f.note, source: on('source') ? f.source : '',
      discontinued: f.discontinued, substantive: f.substantive,
      ...(hasNa ? { na } : {}),
      ...(intake ? { request_id: req.id } : {}),
      restrictions: (on('restrictions') ? f.restr : []).map(r => {
        const [k, id] = r.t ? r.t.split(':') : ['', ''];
        return { id: r.id, kind: r.kind, surface_id: k === 's' ? +id : null, material_id: k === 'm' ? +id : null,
          max_strength: r.max.trim() ? +r.max.trim() : null, note: r.note };
      }),
    };
    if (isNew) payload.code = f.code.trim(); else { payload.id = p.id; payload.updated_at = p.updated_at; }
    const { data, error } = await ctx.sb.rpc('save_product', { p: payload });
    if (error) {
      $b.disabled = false; $b.textContent = label0;
      $err.textContent = /save_product|function .* does not exist|schema cache/i.test(error.message)
        ? t('В базе нет функции сохранения — запустить 21_brands.sql.')
        : /^Нет названия/.test(error.message) ? t('В базе ещё старая функция сохранения (до 21) — запустить 21_brands.sql.')
        : /Не применимо.*бывает у/i.test(error.message) || /products_na_check/.test(error.message)
          ? t('«Не применимо» у пропорции производителя и источника — после 26_entry.sql (SQL Editor, роль postgres).') : error.message;
      return;
    }
    const en = hasEn ? await saveEn(data.id) : { ok: true, n: 0 };   // сбой английского — основное уже легло: сказать на карточке
    dirty = () => false;
    await ctx.reload();
    if (intake) {
      if (data.request_id) {
        const n = await notify(ctx.sb, 'request_decided', { id: req.id });
        flash = t('Внесено по заявке <a href="#/req/{id}">№ {id}</a> — она «принято»', { id: req.id }) + (n.ok && n.sent ? t(', автору ушло письмо') : '') + '.' + (n.ok ? '' : ' ' + esc(n.msg)) + ' ' + t('Теперь «Применение»: <a href="#/p/{c}/apps">заполнить</a>.', { c: data.code });
      } else flash = t('Внесено. В базе ещё нет 26_entry.sql — <a href="#/req/{id}">заявку № {id}</a> закройте руками.', { id: req.id });
    } else flash = isNew ? t('Внесено. Теперь «Применение» по зонам: <a href="#/p/{c}/apps">заполнить</a>.', { c: data.code }) : t('Сохранено.');
    flash += en.ok ? enDone(en.n) : ' ' + esc(enFail(en.msg));
    ctx.go('#/p/' + data.code);
  };

  // ---- 0.53: английское — проверка, запись после save_product, «только английское»
  function enErr() {
    if (!hasEn) return '';
    const on = k => f.st[k] === 'text';
    const lab = { description: 'Описание', usage: 'Способ применения', safety: 'Меры безопасности / СИЗ' };
    for (const k of ['description', 'usage', 'safety']) if (on(k) && enOrphan(f[k], f[k + '_en'])) return t('«{f}»: английский текст без русского — впишите русский или сотрите английский.', { f: t(lab[k]) });
    if (enOrphan(f.note, f.note_en)) return t('«{f}»: английский текст без русского — впишите русский или сотрите английский.', { f: t('Примечание') });
    if (on('restrictions') && f.restr.some(r => enOrphan(r.note, r.note_en))) return t('Ограничение: английские слова без русских — впишите русские или сотрите английские.');
    return '';
  }
  async function saveEn(pid) {
    const on = k => f.st[k] === 'text';
    const [a, b] = await Promise.all([
      ctx.sb.from('products').select('id, description_en, usage_en, safety_en, note_en').eq('id', pid).maybeSingle(),
      ctx.sb.from('restrictions').select('id, kind, surface_id, material_id, note, note_en').eq('product_id', pid)]);
    if (a.error || b.error || !a.data) return { ok: false, msg: (a.error || b.error)?.message || t('средства нет') };
    const list = [enItem({ table: 'products', id: pid }, a.data, {
      description_en: on('description') ? f.description_en : null, usage_en: on('usage') ? f.usage_en : null,
      safety_en: on('safety') ? f.safety_en : null, note_en: f.note_en })];
    // ограничения: свои — по id; новые — по виду, цели и словам (id им дала база)
    const rows = b.data || [], free = rows.filter(x => !f.restr.some(r => r.id === x.id));
    for (const r of on('restrictions') ? f.restr.filter(r => r.t || r.note.trim()) : []) {
      let row = r.id ? rows.find(x => x.id === r.id) : null;
      if (!row) {
        const [k, id] = r.t ? r.t.split(':') : ['', ''];
        const i = free.findIndex(x => x.kind === r.kind && (x.surface_id ?? null) === (k === 's' ? +id : null)
          && (x.material_id ?? null) === (k === 'm' ? +id : null) && String(x.note ?? '').trim() === r.note.trim());
        if (i >= 0) row = free.splice(i, 1)[0];
      }
      if (row) list.push(enItem({ table: 'restrictions', id: row.id }, row, { note_en: r.note_en }));
    }
    return saveTextsEn(ctx.sb, list);
  }
  async function onlyEn() {
    const $err = $('f-err'), $b = $('f-save');
    const r = await saveEn(p.id);
    if (!r.ok) { $b.disabled = false; $b.textContent = t('Сохранить'); $err.textContent = r.msg; return; }
    dirty = () => false;
    await ctx.reload();
    flash = t('Сохранено.') + enDone(r.n);
    ctx.go('#/p/' + p.code);
  }

  const arch = $('f-arch');
  if (arch) arch.onclick = async () => {
    if (!confirm(t('«{n}» — в архив? Друзья перестанут его видеть (и у себя на полке тоже); вернуть можно с карточки.\nЕсли средство просто больше не выпускается — лучше галочка «снято с производства».', { n: p.name }))) return;
    arch.disabled = true;
    const { error } = await ctx.sb.from('products').update({ archived_at: new Date().toISOString() }).eq('id', p.id);
    if (error) { arch.disabled = false; $('f-err').textContent = t('Не вышло: {e}', { e: error.message }); return; }
    dirty = () => false;
    await ctx.reload();
    flash = t('В архиве — друзья его не видят.');
    ctx.go('#/p/' + p.code);
  };
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- кнопки на карточке
export function cardActions(p) {
  if (!isEditor()) return '';
  if (!p.archived_at) return `<a class="btn ghost" href="#/p/${esc(p.code)}/edit">${t('Править')}</a>`;
  return `<button class="btn ghost" type="button" id="p-unarch">${t('Вернуть из архива')}</button>
    ${isOwner() ? `<button class="btn ghost danger" type="button" id="p-del">${t('Удалить навсегда')}</button>` : ''}`;
}
export function bindCardActions(p, $err) {
  const un = document.getElementById('p-unarch');
  if (un) un.onclick = async () => {
    un.disabled = true;
    const { error } = await ctx.sb.from('products').update({ archived_at: null }).eq('id', p.id);
    if (error) { un.disabled = false; $err.textContent = t('Не вышло: {e}', { e: error.message }); return; }
    await ctx.reload();
    flash = t('Возвращено из архива.');
    ctx.go('#/p/' + p.code);
  };
  const del = document.getElementById('p-del');
  if (del) del.onclick = async () => {
    const with_ = [p.apps.length ? t('строк «Применения» — {n}', { n: p.apps.length }) : '', p.restr.length ? t('ограничений — {n}', { n: p.restr.length }) : '']
      .filter(Boolean).join(', ');
    const why = prompt(t('Удалить «{n}» насовсем?', { n: p.name }) + (with_ ? ' ' + t('Вместе уйдут: {w}.', { w: with_ }) : '') + ' ' + t('Код {c} больше не займётся.', { c: p.code }) + '\n' +
      t('Можно, только если средство никто не держит (полка, отзывы, свои пропорции…) — иначе база откажет и скажет почему.\nПричина (пойдёт в журнал):'));
    if (why == null) return;
    if (!why.trim()) { $err.textContent = t('Без причины не удаляется.'); return; }
    del.disabled = true;
    const { error } = await ctx.sb.rpc('delete_product', { p_code: p.code, p_reason: why.trim() });
    if (error) {
      del.disabled = false;
      $err.textContent = /delete_product|function .* does not exist|schema cache/i.test(error.message)
        ? t('В базе нет функции удаления — запустить 16_products_edit.sql.') : error.message;
      return;
    }
    await ctx.reload();
    ctx.go('#/cat');
  };
}
