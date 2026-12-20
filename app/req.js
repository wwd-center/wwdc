// WWDC · заявки (req.js, 0.18): друг предлагает новое средство, правку общего, новый пункт регламента
// или другое; владелец и модераторы разбирают. Таблица requests и права — уже в базе (01, 02 — раздел 6),
// SQL не нужен: подаёт любой участник, видит автор и редакторы; автор правит и отзывает, пока «на рассмотрении»;
// решение ставят владелец и модераторы (кто и когда — штампует база); удалить совсем — владелец.
// Решено 18.12 (пользователь): заявка — ЗАПИСКА. «Принято» ничего в базу само не вносит: редактор вносит
// правку сам (средства — в карточке средства «Править» / «Внести средство» из заявки; «Применение» — пока SQL; процедуры и пункты регламента — в их редакторах), потом ставит «принято».
// Подаётся с вкладки «Заявки» (кнопок в карточках нет). Число на вкладке: у редакторов — на рассмотрении,
// у всех — решения по своим заявкам, которых ещё не видел (помнит браузер).
// 0.36 (26_entry.sql, пользователь 20.12): «новое средство» — та же карточка средства (prod.js, #/cat/propose),
// заявка хранит форму целиком (payload v2); у редактора — «Проверить и внести» (#/cat/new/<№>), заявка
// закрывается сама. Письма (notify.js): новая заявка — редакторам, решение — автору.
import { label as itemLabel } from './sched.js';
import { notify } from './notify.js';
import { NA_FIELDS } from './gaps.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const ruDate = d => d ? new Date(d).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const PENDING = 'на рассмотрении';
const KINDS = ['новое средство', 'правка', 'новый пункт', 'другое'];
const TARGETS = [['products', 'средство'], ['procedures', 'процедура'], ['schedule_items', 'пункт регламента'], ['', 'общее, без привязки']];
const PH = {
  'новое средство': 'Что за средство, для чего, пропорции, чем лучше того, что есть. Ссылка на паспорт — в поле выше.',
  'правка': 'Что не так и как правильно. Откуда известно (паспорт, опыт).',
  'новый пункт': 'Что делать, где (зона, деталь), как часто, обязательно или по необходимости.',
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
  if (!confirm('Заявка не сохранена. Уйти и потерять её?')) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } });

// ---------------------------------------------------------------- «видел решения» — браузер помнит (только удобство)
const seenKey = () => 'wwdc.req.seen.' + ctx.uid;
const getSeen = () => { try { return localStorage.getItem(seenKey()) || ''; } catch { return ''; } };
const setSeen = t => { try { localStorage.setItem(seenKey(), t); } catch {} };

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
  return null;
}
const who = id => ctx.db()?.who.get(id) || '—';
const firstLine = s => { const l = String(s || '').split('\n')[0]; return l.length > 140 ? l.slice(0, 140) + '…' : l; };
const stTxt = r => r.status === PENDING ? 'на рассмотрении' : r.status;

function newProd(r) {
  const p = r.payload || {};
  if (r.kind === 'новое средство' && p.v === 2) return newProd2(p);
  if (r.kind !== 'новое средство' || !(p.name || p.maker || p.url)) return '';
  return `<div class="rqprod"><b>${esc([p.maker, p.name].filter(Boolean).join(' · '))}</b>${p.url
    ? ` · <a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.url.replace(/^https?:\/\//, '').slice(0, 60))}</a>` : ''}</div>`;
}

// заявка 0.36: карточка, как её заполнил автор; незаполненное — строкой «не заполнено»
function newProd2(p) {
  const db = ctx.db();
  const st = k => p.st?.[k] || 'wip';
  const tgt = t => { const [k, id] = String(t || '').split(':');
    if (k === 'm') return (db?.materials.find(m => m.id === +id)?.name || '?') + ' — везде';
    if (k === 's') { const s = db?.surfaces.find(x => x.id === +id); return s ? `${s.zone?.name}: ${s.material?.name}` : '?'; }
    return ''; };
  const rows = [];
  const put = (t, v) => { if (v) rows.push(`<dt>${esc(t)}</dt><dd>${esc(v)}</dd>`); };
  put('Форма', p.form); put('Пропорция производителя', p.maker_ratio); put('pH', p.ph);
  put('Функции', (p.functions || []).join(', '));
  for (const k of ['description', 'usage', 'safety']) put(NA_FIELDS.find(x => x.k === k).t, p[k]);
  const no = (p.restr || []).filter(r => r.kind === 'нельзя'), care = (p.restr || []).filter(r => r.kind === 'осторожно');
  const rt = r => [tgt(r.t), r.note, r.max ? 'не крепче 1:' + r.max : ''].filter(Boolean).join(' — ');
  put('Примечание', p.note); put('Источник', p.source);
  const na = NA_FIELDS.filter(x => st(x.k) === 'na').map(x => `${x.w}: ${x.na}`);
  const wip = NA_FIELDS.filter(x => st(x.k) === 'wip' && !(x.k === 'restrictions' && (p.restr || []).length)).map(x => x.w);
  return `<div class="rqprod"><b>${esc(p.name || p.title || '')}</b>${p.brand_full ? ` <span class="muted">${esc(p.brand_full)}</span>` : ''}
    ${p.brand_name ? '' : ' <span class="muted">· бренд не указан</span>'}
    <dl class="facts">${rows.join('')}</dl>
    ${no.length ? `<div class="no"><b>Не на:</b> ${no.map(r => esc(rt(r))).join('; ')}</div>` : ''}
    ${care.map(r => `<div class="careful">Осторожно: ${esc(rt(r))}</div>`).join('')}
    ${na.length ? `<div class="muted small">${esc(na.join(' · '))}</div>` : ''}
    ${wip.length ? `<div class="gaps"><b>Не заполнено:</b> ${esc(wip.join(', '))}</div>` : ''}</div>`;
}

// ---------------------------------------------------------------- список (#/req)
export async function showReqList($view) {
  dirty = () => false;
  $view.innerHTML = '<p class="muted pad">Загрузка…</p>';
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
    const t = target(r), fresh = r.author_id === ctx.uid && r.status !== PENDING && r.reviewed_at > seen;
    return `<li><a href="#/req/${r.id}">
      <span class="name">${esc(r.kind)}${t ? ` · <span class="rqt">${esc(t.name)}</span>` : r.kind === 'новое средство' && r.payload?.name ? ` · <span class="rqt">${esc(r.payload.name)}</span>` : ''}</span>
      <span class="meta">${esc(who(r.author_id))} · ${ruDate(r.created_at)}${r.status !== PENDING
        ? ` · <b class="rqs ${r.status === 'принято' ? 'yes' : 'no'}">${esc(r.status)}</b> ${ruDate(r.reviewed_at)}` : ''}${fresh ? ' · <b>новое</b>' : ''}</span>
      <span class="rqb">${esc(firstLine(r.body))}</span></a></li>`;
  };
  const sect = (h, list, empty) => `<h2>${h}${list.length ? ' · ' + list.length : ''}</h2>${list.length
    ? `<ul class="list rql">${list.map(row).join('')}</ul>` : `<p class="muted">${empty}</p>`}`;
  $view.innerHTML = `<div class="card rqpage">
    <h1>Заявки</h1>
    <p class="muted rqhint">${isEditor()
      ? 'Друзья предлагают новое средство, правку общего, новый пункт регламента. «Принято» само ничего не вносит — сначала внесите правку (паспорт и ограничения средства — «Править» в карточке; «Применение» — пока SQL; процедуры и пункты — в их редакторах), потом поставьте решение.'
      : 'Нет средства в базе, ошибка в пропорции, не хватает пункта регламента — напишите. Разбирают владелец и модераторы; ответ появится здесь.'}</p>
    ${flash ? `<div class="okmsg">${esc(flash)}</div>` : ''}
    <div class="actions"><a class="btn small" href="#/req/new">Новая заявка</a></div>
    ${isEditor()
      ? sect('На рассмотрении', pend, 'Нет заявок на рассмотрении.') + sect('Разобранные', done, 'Пока ни одной.')
      : sect('Мои — на рассмотрении', mine.filter(r => r.status === PENDING), 'Нет.') + sect('Мои — разобранные', mine.filter(r => r.status !== PENDING), 'Пока ни одной.')}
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
  $view.innerHTML = '<p class="muted pad">Загрузка…</p>';
  let r;
  try {
    await loadItems();
    const { data, error } = await ctx.sb.from('requests').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    r = data;
  } catch (e) { $view.innerHTML = `<a class="back" href="#/req">← Заявки</a><div class="err">${esc(e.message)}</div>`; return; }
  if (!r) { $view.innerHTML = `<a class="back" href="#/req">← Заявки</a><p>Заявки нет (отозвана или удалена).</p>`; return; }
  const own = r.author_id === ctx.uid, t = target(r);
  let deciding = false, pending;
  const draw = (msg = '') => {
    dirty = () => false;
    pending = r.status === PENDING;
    $view.innerHTML = `<a class="back" href="#/req">← Заявки</a>
    <div class="card rqcard">
      <div class="muted">Заявка № ${r.id} · ${esc(who(r.author_id))} · ${ruDate(r.created_at)}</div>
      <h1>${esc(r.kind)}</h1>
      ${t ? `<div class="rqto">${esc(t.t)}: ${t.href ? `<a href="${t.href}">${esc(t.name)}</a>` : esc(t.name)}</div>` : ''}
      ${newProd(r)}
      ${isEditor() && pending && r.kind === 'новое средство' ? `<div class="actions" style="margin-top:8px"><a class="btn small" href="#/cat/new/${r.id}">Проверить и внести</a></div>` : ''}
      <div class="rqbody">${esc(r.body)}</div>
      <h2>Решение</h2>
      ${pending ? '<p class="muted">На рассмотрении.</p>' : `<p><b class="rqs ${r.status === 'принято' ? 'yes' : 'no'}">${esc(r.status)}</b>
        · ${esc(who(r.reviewed_by))} · ${ruDate(r.reviewed_at)}</p>
        ${r.review_comment ? `<div class="rqbody">${esc(r.review_comment)}</div>` : ''}`}
      ${isEditor() && (pending || deciding) ? decideHtml() : ''}
      <div class="actions">
        ${own && pending ? `<a class="btn ghost small" href="${r.kind === 'новое средство' ? '#/cat/propose/' + r.id : '#/req/' + r.id + '/edit'}">Править</a>
          <button type="button" class="btn ghost small" id="rq-del">Отозвать</button>` : ''}
        ${isEditor() && !pending && !deciding ? '<button type="button" class="btn ghost small" id="rq-re">Изменить решение</button>' : ''}
        ${isOwner() && !(own && pending) ? '<button type="button" class="btn ghost small danger" id="rq-kill">Удалить</button>' : ''}
      </div>
      ${msg ? `<div class="${/не ушло/.test(msg) ? 'cwarn' : 'okmsg'}" id="rq-msg">${esc(msg)}</div>` : ''}
      <div class="err" id="rq-err"></div>
    </div>`;
    bind();
  };
  const decideHtml = () => `<form class="pedit cform" id="rq-dec" autocomplete="off">
      <label for="rq-com">Ответ автору <span class="muted">— необязательно; при «отклонено» лучше написать почему</span></label>
      <textarea id="rq-com" rows="2">${esc(r.review_comment || '')}</textarea>
      <div class="hint">${r.kind === 'новое средство' && pending ? '«Проверить и внести» (выше) — внесёт средство и закроет заявку сама. «Отклонено» — если не вносим (дубль, не то).' : '«Принято» — когда правка уже внесена: в базу заявка сама ничего не пишет.'} Автору придёт письмо.</div>
      <div class="actions">
        <button class="btn small" type="button" data-st="принято">Принято</button>
        <button class="btn ghost small" type="button" data-st="отклонено">Отклонено</button>
        ${!pending ? '<button class="btn ghost small" type="button" data-st="на рассмотрении">Снова на рассмотрение</button><button class="link" type="button" id="rq-cancel">отмена</button>' : ''}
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
          $('rq-err').textContent = 'Не сохранилось: ' + (error?.message || 'заявки нет или нет прав'); return; }
        r = data; deciding = false; dirty = () => false;
        recount();
        let msg = '';
        if (status !== PENDING) { const n = await notify(ctx.sb, 'request_decided', { id: r.id }); msg = n.ok ? (n.sent ? 'Автору ушло письмо.' : '') : n.msg; }
        draw(msg);
      });
      if ($('rq-cancel')) $('rq-cancel').onclick = () => { deciding = false; draw(); };
    }
    if ($('rq-re')) $('rq-re').onclick = () => { deciding = true; draw(); $('rq-com')?.focus(); };
    if ($('rq-del')) $('rq-del').onclick = () => del('Отозвать заявку? Она удалится совсем.', 'Заявка отозвана.');
    if ($('rq-kill')) $('rq-kill').onclick = () => del(`Удалить заявку № ${r.id} совсем? Автор её больше не увидит.`, `Заявка № ${r.id} удалена.`);
  };
  const del = async (q, done) => {
    if (!confirm(q)) return;
    const { data, error } = await ctx.sb.from('requests').delete().eq('id', r.id).select();
    if (error || !data?.length) { document.getElementById('rq-err').textContent = 'Не удалилось: ' + (error?.message || 'заявку уже разобрали или нет прав'); return; }
    flash = done; recount();
    ctx.go('#/req');
  };
  draw(flash); flash = '';
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- новая / правка (#/req/new, #/req/N/edit)
export async function showReqEdit($view, id) {
  dirty = () => false;
  $view.innerHTML = '<p class="muted pad">Загрузка…</p>';
  let r = null;
  try {
    await loadItems();
    if (id) {
      const { data, error } = await ctx.sb.from('requests').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      r = data;
    }
  } catch (e) { $view.innerHTML = `<a class="back" href="#/req">← Заявки</a><div class="err">${esc(e.message)}</div>`; return; }
  if (id && (!r || r.author_id !== ctx.uid || r.status !== PENDING)) {
    $view.innerHTML = `<a class="back" href="#/req${r ? '/' + r.id : ''}">← Заявка</a><p>Править можно только свою заявку, пока она на рассмотрении.</p>`; return;
  }
  if (r?.kind === 'новое средство') { ctx.go('#/cat/propose/' + r.id); return; }   // 0.36: та же карточка средства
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
      for (const i of items.list) { const k = (i.kind === 'регулярный' ? '' : i.kind + ' · ') + i.stage; if (!g.has(k)) g.set(k, []); g.get(k).push(i); }
      return [...g].map(([k, l]) => `<optgroup label="${esc(k)}">${l.map(i =>
        `<option value="${esc(i.code)}"${i.code === cur ? ' selected' : ''}>${esc(i.code + ' · ' + itemText(i))}</option>`).join('')}</optgroup>`).join('');
    }
    return '';
  };
  const pl = r?.payload || {};
  $view.innerHTML = `<a class="back" href="${r ? '#/req/' + r.id : '#/req'}">← ${r ? 'Заявка' : 'Заявки'}</a>
    <form class="pedit" id="rq-form" autocomplete="off">
      <h1>${r ? 'Заявка № ' + r.id : 'Новая заявка'}</h1>
      <label for="rq-kind">Что предлагаете</label>
      <select id="rq-kind">${KINDS.map(k => `<option${k === kind0 ? ' selected' : ''}>${k}</option>`).join('')}</select>
      <div id="rq-tbox">
        <label for="rq-tt">К чему</label>
        <select id="rq-tt">${TARGETS.map(([v, t]) => `<option value="${v}"${v === tt0 ? ' selected' : ''}>${t}</option>`).join('')}</select>
        <div id="rq-cbox"><label for="rq-code" id="rq-clab"></label><select id="rq-code" class="full"></select></div>
      </div>
      <div id="rq-pbox">
        <div class="two">
          <div><label for="rq-name">Название</label><input type="text" id="rq-name" value="${esc(pl.name || '')}" placeholder="напр. Gyeon Q²M Preserve" maxlength="120"></div>
          <div><label for="rq-maker">Бренд</label><input type="text" id="rq-maker" value="${esc(pl.maker || '')}" placeholder="напр. Gyeon" maxlength="60"></div>
        </div>
        <label for="rq-url">Ссылка <span class="muted">— паспорт, магазин; необязательно</span></label>
        <input type="text" id="rq-url" value="${esc(pl.url || '')}" placeholder="https://…" inputmode="url">
      </div>
      <label for="rq-body">Словами</label>
      <textarea id="rq-body" rows="5">${esc(r?.body || '')}</textarea>
      <div class="hint" id="rq-hint"></div>
      <div class="actions">
        <button class="btn small" type="submit" id="rq-save">${r ? 'Сохранить' : 'Отправить'}</button>
        <a class="btn ghost small" href="${r ? '#/req/' + r.id : '#/req'}">Отмена</a>
      </div>
      <div class="err" id="rq-err"></div>
    </form>`;
  const $ = i => document.getElementById(i);
  const setCodes = () => {
    const tt = $('rq-tt').value;
    $('rq-cbox').hidden = !tt;
    $('rq-clab').textContent = { products: 'Средство', procedures: 'Процедура', schedule_items: 'Пункт регламента' }[tt] || '';
    const keep = $('rq-code').value;
    $('rq-code').innerHTML = tt ? `<option value="">— выбрать</option>${opts(tt)}` : '';
    if (keep && [...$('rq-code').options].some(o => o.value === keep)) $('rq-code').value = keep;
  };
  const layout = () => {
    const k = $('rq-kind').value;
    $('rq-tbox').hidden = k !== 'правка';
    $('rq-pbox').hidden = k !== 'новое средство';
    $('rq-body').placeholder = PH[k];
    $('rq-hint').textContent = k === 'новый пункт' ? 'Новый пункт, если его примут, ни у кого сам не включится — у всех появится в «можно добавить».' : '';
  };
  const val = () => {
    const k = $('rq-kind').value, tt = k === 'правка' ? $('rq-tt').value : '';
    const p = { name: $('rq-name').value.trim(), maker: $('rq-maker').value.trim(), url: $('rq-url').value.trim() };
    return {
      kind: k,
      target_table: k === 'правка' ? (tt || null) : k === 'новое средство' ? 'products' : k === 'новый пункт' ? 'schedule_items' : null,
      target_code: tt ? ($('rq-code').value || null) : null,
      payload: k === 'новое средство' && (p.name || p.maker || p.url) ? Object.fromEntries(Object.entries(p).filter(([, v]) => v)) : null,
      body: $('rq-body').value.trim(),
    };
  };
  setCodes(); layout();
  const first = JSON.stringify(val());
  dirty = () => JSON.stringify(val()) !== first;
  $('rq-kind').onchange = () => {
    if ($('rq-kind').value === 'новое средство' && !r) { dirty = () => false; ctx.go('#/cat/propose'); return; }   // 0.36: карточка средства
    layout(); $('rq-err').textContent = '';
  };
  $('rq-tt').onchange = () => { setCodes(); $('rq-err').textContent = ''; };
  $('rq-form').onsubmit = async ev => {
    ev.preventDefault();
    const v = val();
    const e = v.kind === 'правка' && v.target_table && !v.target_code ? 'Выберите, к чему правка (или «общее, без привязки»).'
      : v.kind === 'новое средство' && !v.payload?.name ? 'Впишите название средства.'
      : v.payload?.url && !/^https?:\/\/\S+$/i.test(v.payload.url) ? 'Ссылка — целиком, с https://'
      : !v.body ? 'Напишите словами, что предлагаете.' : '';
    if (e) { $('rq-err').textContent = e; return; }
    if (r && !dirty()) { ctx.go('#/req/' + r.id); return; }
    const $b = $('rq-save'); $b.disabled = true; $b.textContent = r ? 'Сохраняю…' : 'Отправляю…';
    const q = r ? ctx.sb.from('requests').update(v).eq('id', r.id) : ctx.sb.from('requests').insert(v);
    const { data, error } = await q.select().maybeSingle();
    if (error || !data) {
      $b.disabled = false; $b.textContent = r ? 'Сохранить' : 'Отправить';
      $('rq-err').textContent = 'Не сохранилось: ' + (error?.message || 'заявку уже разобрали — откройте заново');
      return;
    }
    dirty = () => false;
    if (r) flash = '';
    else { const n = await notify(ctx.sb, 'request_new', { id: data.id }); flash = 'Заявка отправлена. ' + (n.ok ? (n.sent ? 'Редакторам ушло письмо. ' : '') : n.msg + ' '); }
    recount();
    ctx.go('#/req/' + data.id);
  };
  window.scrollTo(0, 0);
}
