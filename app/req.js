// WWDC · заявки (req.js, 0.18): друг предлагает новое средство, правку общего, новый пункт регламента
// или другое; владелец и модераторы разбирают. Таблица requests и права — уже в базе (01, 02 — раздел 6),
// SQL не нужен: подаёт любой участник, видит автор и редакторы; автор правит и отзывает, пока «на рассмотрении»;
// решение ставят владелец и модераторы (кто и когда — штампует база); удалить совсем — владелец.
// Решено 18.12 (пользователь): заявка — ЗАПИСКА. «Принято» ничего в базу само не вносит: редактор вносит
// правку сам (в карточке средства, «Применении», процедуре, общем перечне), потом ставит «принято».
// Подаётся с вкладки «Заявки» (кнопок в карточках нет). Число на вкладке: у редакторов — на рассмотрении,
// у всех — решения по своим заявкам, которых ещё не видел (помнит браузер).
// 0.36 (26_entry.sql, пользователь 20.12): «новое средство» — та же карточка средства (prod.js, #/cat/propose),
// заявка хранит форму целиком (payload v2); у редактора — «Проверить и внести» (#/cat/new/<№>), заявка
// закрывается сама. Письма (notify.js): новая заявка — редакторам, решение — автору.
// 0.39 (29_forms.sql, пользователь 20.12): так же «новый пункт» (items.js, #/items/propose, у редактора
// #/items/new/<№>) и новый вид «новая процедура» (proc.js, #/proc/propose, #/proc/new/<№>) — та же форма,
// заявка хранит её целиком (payload v2), «Внести» закрывает заявку сама. У «правки» и «другого» — ссылка.
// 0.41 (30_equipment.sql, пользователь 20.12): так же «новый инструмент» (eq.js, #/eq/propose, #/eq/new/<№>).
import { label as itemLabel } from './sched.js';
import { notify } from './notify.js';
import { NA_FIELDS } from './gaps.js';
import { eqRequestHtml } from './eq.js';
import { t, rs, rm, rw, rz, rsurf } from './i18n.js';   // 0.50: слова — при отрисовке; вид, статус, «к чему» хранятся по-русски; 0.51 — справочники

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const ruDate = d => d ? new Date(d).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const PENDING = 'на рассмотрении';
const KINDS = ['новое средство', 'правка', 'новый пункт', 'новая процедура', 'новый инструмент', 'другое'];
// 0.39: эти виды — та же форма, что у редактора (propose — друг, intake — «Проверить и внести»)
const FORM = { 'новое средство': ['#/cat/propose', '#/cat/new/'], 'новый пункт': ['#/items/propose', '#/items/new/'],
  'новая процедура': ['#/proc/propose', '#/proc/new/'], 'новый инструмент': ['#/eq/propose', '#/eq/new/'] };
const TARGETS = [['products', 'средство'], ['procedures', 'процедура'], ['schedule_items', 'пункт регламента'], ['', 'общее, без привязки']];
const PH = {   // 0.50: t() — при показе
  'новое средство': 'Что за средство, для чего, пропорции, чем лучше того, что есть. Ссылка на паспорт — в поле выше.',
  'правка': 'Что не так и как правильно. Откуда известно (паспорт, опыт) — ссылку можно в поле выше.',
  'новый пункт': 'Что делать, где (зона, деталь), как часто, обязательно или по необходимости.',
  'новая процедура': 'Что за процедура, для чего, шаги.',
  'новый инструмент': 'Что за инструмент, для чего, чем хорош.',
  'другое': 'Словами.',
};

const ctx = { sb: null, all: null, role: '', uid: '', db: () => null, go: h => { location.hash = h; }, onCount: () => {} };
export function setReqCtx(c) { Object.assign(ctx, c); }
const isEditor = () => ctx.role === 'владелец' || ctx.role === 'модератор';
const isOwner = () => ctx.role === 'владелец';

let items = null;                // пункты регламента для «к чему» — один раз
let flash = '';
export function reqReset() { items = null; }
export function setReqFlash(m) { flash = m; }

// ---------------------------------------------------------------- несохранённое
let dirty = () => false;
const isDirty = () => { try { return dirty(); } catch { return false; } };   // форма уже ушла со страницы — не грязно
export function reqCanLeave() {
  if (!isDirty()) return true;
  if (!confirm(t('Заявка не сохранена. Уйти и потерять её?'))) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } });

// ---------------------------------------------------------------- «видел решения» — браузер помнит (только удобство)
const seenKey = () => 'wwdc.req.seen.' + ctx.uid;
const getSeen = () => { try { return localStorage.getItem(seenKey()) || ''; } catch { return ''; } };
const setSeen = s => { try { localStorage.setItem(seenKey(), s); } catch {} };

// число на вкладке: у редакторов — на рассмотрении; у всех — новые решения по своим
export async function reqCount() {
  const { data, error } = await ctx.sb.from('requests').select('id, author_id, status, reviewed_at').range(0, 999);
  if (error) return null;
  const seen = getSeen();
  const pend = isEditor() ? data.filter(r => r.status === PENDING).length : 0;
  const news = data.filter(r => r.author_id === ctx.uid && r.status !== PENDING && r.reviewed_at && r.reviewed_at > seen).length;
  return { pend, news, n: pend + news };
}
async function recount() { try { ctx.onCount(await reqCount()); } catch {} }

// ---------------------------------------------------------------- данные
async function loadItems() {
  if (items) return items;
  const [it, acts, parts, zones] = await Promise.all([
    ctx.all('schedule_items', 'id, code, kind, stage, sort, zone_id, part_id, action_id'),
    ctx.all('actions', 'id, name'), ctx.all('parts', 'id, name'), ctx.all('zones', 'id, name'),
  ]);
  const A = new Map(acts.map(r => [r.id, r.name])), P = new Map(parts.map(r => [r.id, r.name])), Z = new Map(zones.map(r => [r.id, r.name]));
  for (const i of it) Object.assign(i, { action: A.get(i.action_id) || '', part: P.get(i.part_id) || '', zone: Z.get(i.zone_id) || '' });
  const kindOrd = { 'регулярный': 0, 'весна': 1, 'осень': 2 };
  it.sort((a, b) => kindOrd[a.kind] - kindOrd[b.kind] || a.stage.localeCompare(b.stage, 'ru', { numeric: true }) || a.sort - b.sort || a.code.localeCompare(b.code));
  items = { list: it, byCode: new Map(it.map(i => [i.code, i])) };
  return items;
}
const itemText = i => { const l = itemLabel(i); return l.zone + l.text; };

// «к чему»: подпись и ссылка; удалённое — просто код
function target(r) {
  const db = ctx.db();
  if (r.target_table === 'products' && r.target_code) {
    const p = db?.byCode.get(r.target_code);
    return p ? { t: 'средство', name: p.name, href: '#/p/' + p.code } : { t: 'средство', name: r.target_code };
  }
  if (r.target_table === 'procedures' && r.target_code) {
    const p = db?.proc?.list.find(x => x.code === r.target_code);
    return { t: 'процедура', name: p ? `${p.code} ${p.name}` : r.target_code, href: p ? '#/proc/' + p.code : '' };
  }
  if (r.target_table === 'schedule_items' && r.target_code) {
    const i = items?.byCode.get(r.target_code);
    return { t: 'пункт регламента', name: i ? `${i.code} · ${itemText(i)}` : r.target_code,
             href: i && isEditor() ? '#/items/' + i.code : '' };
  }
  if (r.target_table === 'equipment' && r.target_code) {          // 0.41: номер инструмента; имя — из заявки
    return { t: 'инструмент', name: r.payload?.name || t('№ {n}', { n: r.target_code }), href: '#/eq/' + r.target_code };
  }
  return null;
}
const who = id => ctx.db()?.who.get(id) || '—';
const firstLine = s => { const l = String(s || '').split('\n')[0]; return l.length > 140 ? l.slice(0, 140) + '…' : l; };
const reqTitle = r => r.kind === 'новое средство' ? r.payload?.name || ''
  : r.kind === 'новая процедура' || r.kind === 'новый инструмент' ? r.payload?.name || ''
  : r.kind === 'новый пункт' && r.payload?.v === 2 ? (l => l.zone + l.text)(itemLabel({ zone: r.payload.zone_name || '', part: r.payload.part_name || '', action: r.payload.action || '…' })) : '';
const stTxt = r => t(r.status === PENDING ? 'на рассмотрении' : r.status);

function newProd(r) {
  const p = r.payload || {};
  if (r.kind === 'новый пункт' && p.v === 2) return newItem(p);
  if (r.kind === 'новая процедура' && p.v === 2) return newProc(p);
  if (r.kind === 'новый инструмент' && p.v === 2) return eqRequestHtml(p);
  if (r.kind !== 'новое средство' && p.url) return `<div class="rqprod">${t('Ссылка:')} <a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.url.replace(/^https?:\/\//, '').slice(0, 80))}</a></div>`;
  if (r.kind === 'новое средство' && p.v === 2) return newProd2(p);
  if (r.kind !== 'новое средство' || !(p.name || p.maker || p.url)) return '';
  return `<div class="rqprod"><b>${esc([p.maker, p.name].filter(Boolean).join(' · '))}</b>${p.url
    ? ` · <a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.url.replace(/^https?:\/\//, '').slice(0, 60))}</a>` : ''}</div>`;
}

// 0.39: новый пункт — как его заполнил автор (имена зоны, детали, материала — в заявке, на день подачи)
const LV = { 1: 'нед', 2: '2 нед', 3: 'мес' };
function newItem(p) {
  const l = itemLabel({ zone: p.zone_name || '', part: p.part_name || '', action: p.action || '…' });
  const lv = p.kind === 'регулярный' || !p.kind
    ? [p.m ? t('☐ с {lv}', { lv: t(LV[p.m]) }) : '', p.o ? t('◯ с {lv}', { lv: t(LV[p.o]) }) : ''].filter(Boolean).join(' · ') || t('уровни не указаны')
    : p.s ? t('☐ обязательно') : t('◯ по состоянию');
  const rows = [];
  const put = (k, v) => { if (v) rows.push(`<dt>${esc(t(k))}</dt><dd>${esc(v)}</dd>`); };
  put('Вид', p.kind && t(p.kind)); put('Этап', p.stage && rs(p.stage)); put('Уровни', lv); put('Только материал', p.only_name && rm(p.only_name));
  put('Для кого', p.for_vehicle && t(p.for_vehicle));                 // 0.55; в заявках до 0.55 нет
  put('Функции', (p.functions || []).join(', ')); put('Способы мойки', (p.method_names || []).map(rw).join(', '));
  put('Коды осмотра', (p.codes || []).join(', ')); put('Примечание', p.note);
  return `<div class="rqprod"><b>${esc(l.zone + l.text)}</b><dl class="facts">${rows.join('')}</dl></div>`;
}
// 0.39: новая процедура — как её заполнил автор
function newProc(p) {
  const rows = [];
  const put = (k, v) => { if (v) rows.push(`<dt>${esc(t(k))}</dt><dd>${esc(v)}</dd>`); };
  put('Покрывает', (p.cover_lines || []).join('; ')); put('Уточнение', p.covers); put('Нужно', p.needs); put('Время', p.duration);
  put('Оборудование', (p.equipment || []).join(', '));
  const steps = (p.steps || []).filter(Boolean);
  return `<div class="rqprod"><b>${esc(p.name || '')}</b><dl class="facts">${rows.join('')}</dl>
    ${p.attention ? `<div class="careful">${t('Внимание:')} ${esc(p.attention)}</div>` : ''}
    ${steps.length ? `<ol class="steps">${steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : `<div class="gaps"><b>${t('Шагов нет.')}</b></div>`}</div>`;
}

// заявка 0.36: карточка, как её заполнил автор; незаполненное — строкой «не заполнено»
function newProd2(p) {
  const db = ctx.db();
  const st = k => p.st?.[k] || 'wip';
  const tgt = x => { const [k, id] = String(x || '').split(':');
    if (k === 'm') return rm(db?.materials.find(m => m.id === +id)?.name || '?') + t(' — везде');
    if (k === 's') { const s = db?.surfaces.find(x => x.id === +id); return s ? rsurf(s.zone?.name, s.material?.name) : '?'; }
    return ''; };
  const rows = [];
  const put = (k, v) => { if (v) rows.push(`<dt>${esc(t(k))}</dt><dd>${esc(v)}</dd>`); };
  put('Форма', p.form && t(p.form)); put('Пропорция производителя', p.maker_ratio); put('pH', p.ph);
  put('Функции', (p.functions || []).join(', '));
  for (const k of ['description', 'usage', 'safety']) put(NA_FIELDS.find(x => x.k === k).t, p[k]);
  const no = (p.restr || []).filter(r => r.kind === 'нельзя'), care = (p.restr || []).filter(r => r.kind === 'осторожно');
  const rt = r => [tgt(r.t), r.note, r.max ? t('не крепче 1:{n}', { n: r.max }) : ''].filter(Boolean).join(' — ');
  put('Примечание', p.note); put('Источник', p.source);
  const r1 = n => n === 0 ? t('без разб.') : '1:' + n;
  const appLine = a => { const ss = (a.sids || []).map(id => db?.surfaces.find(x => x.id === +id)).filter(Boolean);
    const rt = a.rtu ? '' : a.w != null && a.s != null && a.w !== a.s ? `${r1(a.w)} … ${r1(a.s)}` : a.w != null || a.s != null ? r1(a.w ?? a.s) : '';
    return `${a.fn} · ${ss[0]?.zone?.name ? rz(ss[0].zone.name) : '—'}: ${ss.map(x => rm(x.material?.name)).join(', ')}${[rt, a.note].filter(Boolean).length ? ' — ' + [rt, a.note].filter(Boolean).join(', ') : ''}`; };
  put('Где и как', (p.apps || []).map(appLine).join('; '));
  const na = NA_FIELDS.filter(x => st(x.k) === 'na').map(x => `${t(x.w)}: ${t(x.na)}`);
  const wip = NA_FIELDS.filter(x => st(x.k) === 'wip' && !(x.k === 'restrictions' && (p.restr || []).length)).map(x => t(x.w));
  return `<div class="rqprod"><b>${esc(p.name || p.title || '')}</b>${p.brand_full ? ` <span class="muted">${esc(p.brand_full)}</span>` : ''}
    ${p.brand_name ? '' : ` <span class="muted">· ${t('бренд не указан')}</span>`}
    <dl class="facts">${rows.join('')}</dl>
    ${no.length ? `<div class="no"><b>${t('Не на:')}</b> ${no.map(r => esc(rt(r))).join('; ')}</div>` : ''}
    ${care.map(r => `<div class="careful">${t('Осторожно:')} ${esc(rt(r))}</div>`).join('')}
    ${na.length ? `<div class="muted small">${esc(na.join(' · '))}</div>` : ''}
    ${wip.length ? `<div class="gaps"><b>${t('Не заполнено:')}</b> ${esc(wip.join(', '))}</div>` : ''}</div>`;
}

// ---------------------------------------------------------------- список (#/req)
export async function showReqList($view) {
  dirty = () => false;
  $view.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  let rows;
  try {
    const [r] = await Promise.all([ctx.all('requests', '*', q => q.order('created_at', { ascending: false })), loadItems()]);
    rows = r;
  } catch (e) { $view.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
  const seen = getSeen();
  const mine = rows.filter(r => r.author_id === ctx.uid);
  const pend = rows.filter(r => r.status === PENDING);
  const done = rows.filter(r => r.status !== PENDING).sort((a, b) => String(b.reviewed_at).localeCompare(String(a.reviewed_at)));
  const row = r => {
    const tg = target(r), fresh = r.author_id === ctx.uid && r.status !== PENDING && r.reviewed_at > seen;
    return `<li><a href="#/req/${r.id}">
      <span class="name">${esc(t(r.kind))}${tg ? ` · <span class="rqt">${esc(tg.name)}</span>` : reqTitle(r) ? ` · <span class="rqt">${esc(reqTitle(r))}</span>` : ''}</span>
      <span class="meta">${esc(who(r.author_id))} · ${ruDate(r.created_at)}${r.status !== PENDING
        ? ` · <b class="rqs ${r.status === 'принято' ? 'yes' : 'no'}">${esc(t(r.status))}</b> ${ruDate(r.reviewed_at)}` : ''}${fresh ? ` · <b>${t('новое')}</b>` : ''}</span>
      <span class="rqb">${esc(firstLine(r.body))}</span></a></li>`;
  };
  const sect = (h, list, empty) => `<h2>${h}${list.length ? ' · ' + list.length : ''}</h2>${list.length
    ? `<ul class="list rql">${list.map(row).join('')}</ul>` : `<p class="muted">${empty}</p>`}`;
  $view.innerHTML = `<div class="card rqpage">
    <h1>${t('Заявки')}</h1>
    <p class="muted rqhint">${isEditor()
      ? t('Друзья предлагают новое средство, новый пункт регламента, новую процедуру, новый инструмент, правку общего. Новое — «Проверить и внести» в заявке: форма уже заполнена, заявка закроется сама. Правка и «другое» — записки: внесите правку сами (в карточке, «Применении», процедуре, перечне), потом поставьте решение.')
      : t('Нет средства в базе, ошибка в пропорции, не хватает пункта регламента — напишите. Разбирают владелец и модераторы; ответ появится здесь.')}</p>
    ${flash ? `<div class="okmsg">${esc(flash)}</div>` : ''}
    <div class="actions"><a class="btn small" href="#/req/new">${t('Новая заявка')}</a></div>
    ${isEditor()
      ? sect(t('На рассмотрении'), pend, t('Нет заявок на рассмотрении.')) + sect(t('Разобранные'), done, t('Пока ни одной.'))
      : sect(t('Мои — на рассмотрении'), mine.filter(r => r.status === PENDING), t('Нет.')) + sect(t('Мои — разобранные'), mine.filter(r => r.status !== PENDING), t('Пока ни одной.'))}
  </div>`;
  flash = '';
  // список открыт — решения по своим заявкам увидены
  const last = mine.map(r => r.reviewed_at || '').filter(Boolean).sort().pop();
  if (last && last > seen) { setSeen(last); recount(); }
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- карточка (#/req/N)
export async function showReqCard($view, id) {
  dirty = () => false;
  $view.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  let r;
  try {
    await loadItems();
    const { data, error } = await ctx.sb.from('requests').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    r = data;
  } catch (e) { $view.innerHTML = `<a class="back" href="#/req">${t('← Заявки')}</a><div class="err">${esc(e.message)}</div>`; return; }
  if (!r) { $view.innerHTML = `<a class="back" href="#/req">${t('← Заявки')}</a><p>${t('Заявки нет (отозвана или удалена).')}</p>`; return; }
  const own = r.author_id === ctx.uid, tg = target(r);
  let deciding = false, pending;
  const draw = (msg = '') => {
    dirty = () => false;
    pending = r.status === PENDING;
    $view.innerHTML = `<a class="back" href="#/req">${t('← Заявки')}</a>
    <div class="card rqcard">
      <div class="muted">${t('Заявка № {n}', { n: r.id })} · ${esc(who(r.author_id))} · ${ruDate(r.created_at)}</div>
      <h1>${esc(t(r.kind))}</h1>
      ${tg ? `<div class="rqto">${esc(t(tg.t))}: ${tg.href ? `<a href="${tg.href}">${esc(tg.name)}</a>` : esc(tg.name)}</div>` : ''}
      ${newProd(r)}
      ${isEditor() && pending && FORM[r.kind] ? `<div class="actions" style="margin-top:8px"><a class="btn small" href="${FORM[r.kind][1]}${r.id}">${t('Проверить и внести')}</a></div>` : ''}
      <div class="rqbody">${esc(r.body)}</div>
      <h2>${t('Решение')}</h2>
      ${pending ? `<p class="muted">${t('На рассмотрении.')}</p>` : `<p><b class="rqs ${r.status === 'принято' ? 'yes' : 'no'}">${esc(t(r.status))}</b>
        · ${esc(who(r.reviewed_by))} · ${ruDate(r.reviewed_at)}</p>
        ${r.review_comment ? `<div class="rqbody">${esc(r.review_comment)}</div>` : ''}`}
      ${isEditor() && (pending || deciding) ? decideHtml() : ''}
      <div class="actions">
        ${own && pending ? `<a class="btn ghost small" href="${FORM[r.kind] ? FORM[r.kind][0] + '/' + r.id : '#/req/' + r.id + '/edit'}">${t('Править')}</a>
          <button type="button" class="btn ghost small" id="rq-del">${t('Отозвать')}</button>` : ''}
        ${isEditor() && !pending && !deciding ? `<button type="button" class="btn ghost small" id="rq-re">${t('Изменить решение')}</button>` : ''}
        ${isOwner() && !(own && pending) ? `<button type="button" class="btn ghost small danger" id="rq-kill">${t('Удалить')}</button>` : ''}
      </div>
      ${msg ? `<div class="${/не ушло|not sent/.test(msg) ? 'cwarn' : 'okmsg'}" id="rq-msg">${esc(msg)}</div>` : ''}
      <div class="err" id="rq-err"></div>
    </div>`;
    bind();
  };
  const decideHtml = () => `<form class="pedit cform" id="rq-dec" autocomplete="off">
      <label for="rq-com">${t('Ответ автору')} <span class="muted">${t('— необязательно; при «отклонено» лучше написать почему')}</span></label>
      <textarea id="rq-com" rows="2">${esc(r.review_comment || '')}</textarea>
      <div class="hint">${FORM[r.kind] && pending ? t('«Проверить и внести» (выше) — внесёт и закроет заявку сама. «Отклонено» — если не вносим (дубль, не то).') : t('«Принято» — когда правка уже внесена: в базу заявка сама ничего не пишет.')} ${t('Автору придёт письмо.')}</div>
      <div class="actions">
        <button class="btn small" type="button" data-st="принято">${t('Принято')}</button>
        <button class="btn ghost small" type="button" data-st="отклонено">${t('Отклонено')}</button>
        ${!pending ? `<button class="btn ghost small" type="button" data-st="на рассмотрении">${t('Снова на рассмотрение')}</button><button class="link" type="button" id="rq-cancel">${t('отмена')}</button>` : ''}
      </div></form>`;
  const bind = () => {
    const $ = i => document.getElementById(i);
    if ($('rq-dec')) {
      const first = $('rq-com').value;
      dirty = () => $('rq-com').value !== first;
      $('rq-dec').querySelectorAll('[data-st]').forEach(b => b.onclick = async () => {
        const status = b.dataset.st, com = $('rq-com').value.trim() || null;
        if (status === r.status && com === (r.review_comment || null)) { deciding = false; return draw(); }
        $('rq-dec').querySelectorAll('button').forEach(x => x.disabled = true);
        const { data, error } = await ctx.sb.from('requests').update({ status, review_comment: com }).eq('id', r.id).select().maybeSingle();
        if (error || !data) { $('rq-dec').querySelectorAll('button').forEach(x => x.disabled = false);
          $('rq-err').textContent = t('Не сохранилось: {e}', { e: error?.message || t('заявки нет или нет прав') }); return; }
        r = data; deciding = false; dirty = () => false;
        recount();
        let msg = '';
        if (status !== PENDING) { const n = await notify(ctx.sb, 'request_decided', { id: r.id }); msg = n.ok ? (n.sent ? t('Автору ушло письмо.') : '') : n.msg; }
        draw(msg);
      });
      if ($('rq-cancel')) $('rq-cancel').onclick = () => { deciding = false; draw(); };
    }
    if ($('rq-re')) $('rq-re').onclick = () => { deciding = true; draw(); $('rq-com')?.focus(); };
    if ($('rq-del')) $('rq-del').onclick = () => del(t('Отозвать заявку? Она удалится совсем.'), t('Заявка отозвана.'));
    if ($('rq-kill')) $('rq-kill').onclick = () => del(t('Удалить заявку № {n} совсем? Автор её больше не увидит.', { n: r.id }), t('Заявка № {n} удалена.', { n: r.id }));
  };
  const del = async (q, done) => {
    if (!confirm(q)) return;
    const { data, error } = await ctx.sb.from('requests').delete().eq('id', r.id).select();
    if (error || !data?.length) { document.getElementById('rq-err').textContent = t('Не удалилось: {e}', { e: error?.message || t('заявку уже разобрали или нет прав') }); return; }
    flash = done; recount();
    ctx.go('#/req');
  };
  draw(flash); flash = '';
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- новая / правка (#/req/new, #/req/N/edit)
export async function showReqEdit($view, id) {
  dirty = () => false;
  $view.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  let r = null;
  try {
    await loadItems();
    if (id) {
      const { data, error } = await ctx.sb.from('requests').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      r = data;
    }
  } catch (e) { $view.innerHTML = `<a class="back" href="#/req">${t('← Заявки')}</a><div class="err">${esc(e.message)}</div>`; return; }
  if (id && (!r || r.author_id !== ctx.uid || r.status !== PENDING)) {
    $view.innerHTML = `<a class="back" href="#/req${r ? '/' + r.id : ''}">${t('← Заявка')}</a><p>${t('Править можно только свою заявку, пока она на рассмотрении.')}</p>`; return;
  }
  if (FORM[r?.kind]) { ctx.go(FORM[r.kind][0] + '/' + r.id); return; }   // 0.36 / 0.39: та же форма, что у редактора
  const db = ctx.db();
  const kind0 = r?.kind || 'правка';
  const tt0 = r?.target_table ?? 'products';
  const opts = tt => {
    const cur = r?.target_table === tt ? r.target_code : '';
    if (tt === 'products') return db.list.filter(p => !p.archived_at)
      .map(p => `<option value="${esc(p.code)}"${p.code === cur ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
    if (tt === 'procedures') return db.proc.list
      .map(p => `<option value="${esc(p.code)}"${p.code === cur ? ' selected' : ''}>${esc(p.code + ' ' + p.name)}</option>`).join('');
    if (tt === 'schedule_items') {
      const g = new Map();
      for (const i of items.list) { const k = (i.kind === 'регулярный' ? '' : t(i.kind) + ' · ') + rs(i.stage); if (!g.has(k)) g.set(k, []); g.get(k).push(i); }
      return [...g].map(([k, l]) => `<optgroup label="${esc(k)}">${l.map(i =>
        `<option value="${esc(i.code)}"${i.code === cur ? ' selected' : ''}>${esc(i.code + ' · ' + itemText(i))}</option>`).join('')}</optgroup>`).join('');
    }
    return '';
  };
  const pay = r?.payload || {};
  if (!r && FORM[kind0]) { ctx.go(FORM[kind0][0]); return; }
  $view.innerHTML = `<a class="back" href="${r ? '#/req/' + r.id : '#/req'}">${r ? t('← Заявка') : t('← Заявки')}</a>
    <form class="pedit" id="rq-form" autocomplete="off">
      <h1>${r ? t('Заявка № {n}', { n: r.id }) : t('Новая заявка')}</h1>
      <label for="rq-kind">${t('Что предлагаете')}</label>
      <select id="rq-kind">${KINDS.map(k => `<option value="${k}"${k === kind0 ? ' selected' : ''}>${t(k)}</option>`).join('')}</select>
      <div id="rq-tbox">
        <label for="rq-tt">${t('К чему')}</label>
        <select id="rq-tt">${TARGETS.map(([v, w]) => `<option value="${v}"${v === tt0 ? ' selected' : ''}>${t(w)}</option>`).join('')}</select>
        <div id="rq-cbox"><label for="rq-code" id="rq-clab"></label><select id="rq-code" class="full"></select></div>
      </div>
      <div id="rq-pbox">
        <label for="rq-url">${t('Ссылка')} <span class="muted">${t('— паспорт, сайт производителя, видео; необязательно')}</span></label>
        <input type="text" id="rq-url" value="${esc(pay.url || '')}" placeholder="https://…" inputmode="url">
      </div>
      <label for="rq-body">${t('Словами')}</label>
      <textarea id="rq-body" rows="5">${esc(r?.body || '')}</textarea>
      <div class="hint" id="rq-hint"></div>
      <div class="actions">
        <button class="btn small" type="submit" id="rq-save">${r ? t('Сохранить') : t('Отправить')}</button>
        <a class="btn ghost small" href="${r ? '#/req/' + r.id : '#/req'}">${t('Отмена')}</a>
      </div>
      <div class="err" id="rq-err"></div>
    </form>`;
  const $ = i => document.getElementById(i);
  const setCodes = () => {
    const tt = $('rq-tt').value;
    $('rq-cbox').hidden = !tt;
    const lab = { products: 'Средство', procedures: 'Процедура', schedule_items: 'Пункт регламента' }[tt];
    $('rq-clab').textContent = lab ? t(lab) : '';
    const keep = $('rq-code').value;
    $('rq-code').innerHTML = tt ? `<option value="">${t('— выбрать')}</option>${opts(tt)}` : '';
    if (keep && [...$('rq-code').options].some(o => o.value === keep)) $('rq-code').value = keep;
  };
  const layout = () => {
    const k = $('rq-kind').value;
    $('rq-tbox').hidden = k !== 'правка';
    $('rq-pbox').hidden = !!FORM[k];
    $('rq-body').placeholder = t(PH[k]);
    $('rq-hint').textContent = '';
  };
  const val = () => {
    const k = $('rq-kind').value, tt = k === 'правка' ? $('rq-tt').value : '';
    const url = $('rq-url').value.trim();
    return {
      kind: k,
      target_table: k === 'правка' ? (tt || null) : null,
      target_code: tt ? ($('rq-code').value || null) : null,
      payload: url ? { ...(r?.payload || {}), url } : r?.payload && !r.payload.url ? r.payload : null,
      body: $('rq-body').value.trim(),
    };
  };
  setCodes(); layout();
  const first = JSON.stringify(val());
  dirty = () => JSON.stringify(val()) !== first;
  $('rq-kind').onchange = () => {
    if (FORM[$('rq-kind').value] && !r) { dirty = () => false; ctx.go(FORM[$('rq-kind').value][0]); return; }   // 0.36 / 0.39: та же форма
    layout(); $('rq-err').textContent = '';
  };
  $('rq-tt').onchange = () => { setCodes(); $('rq-err').textContent = ''; };
  $('rq-form').onsubmit = async ev => {
    ev.preventDefault();
    const v = val();
    const e = v.kind === 'правка' && v.target_table && !v.target_code ? t('Выберите, к чему правка (или «общее, без привязки»).')
      : v.payload?.url && !/^https?:\/\/\S+$/i.test(v.payload.url) ? t('Ссылка — целиком, с https://')
      : !v.body ? t('Напишите словами, что предлагаете.') : '';
    if (e) { $('rq-err').textContent = e; return; }
    if (r && !dirty()) { ctx.go('#/req/' + r.id); return; }
    const $b = $('rq-save'); $b.disabled = true; $b.textContent = r ? t('Сохраняю…') : t('Отправляю…');
    const q = r ? ctx.sb.from('requests').update(v).eq('id', r.id) : ctx.sb.from('requests').insert(v);
    const { data, error } = await q.select().maybeSingle();
    if (error || !data) {
      $b.disabled = false; $b.textContent = r ? t('Сохранить') : t('Отправить');
      $('rq-err').textContent = t('Не сохранилось: {e}', { e: error?.message || t('заявку уже разобрали — откройте заново') });
      return;
    }
    dirty = () => false;
    if (r) flash = '';
    else { const n = await notify(ctx.sb, 'request_new', { id: data.id }); flash = t('Заявка отправлена.') + ' ' + (n.ok ? (n.sent ? t('Редакторам ушло письмо.') + ' ' : '') : n.msg + ' '); }
    recount();
    ctx.go('#/req/' + data.id);
  };
  window.scrollTo(0, 0);
}
