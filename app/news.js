// WWDC · «Что нового» (news.js, 0.63; схема — «да» пользователя 01.01.2027).
// Плашка на «Главной» (под «Первыми шагами») и полный список — «Помощь» › «Что нового», #/help/news.
// Два источника вместе:
//   * программа — PROGRAM ниже: две-три строки при выпуске; ed — то, что касается только редакторов.
//     Мелкое исправление — quiet: true (в списке есть, плашки нет) или не писать вовсе;
//   * база — функция news_base (49_news.sql): средства, процедуры (не TBA), пункты, инструменты с 30.12.2026.
//     Нет функции или сбой — только новости программы.
// «Скрыть» — user_metadata.news_seen = { n: номер новости программы, at: дата последней новости базы }, на всех
//   устройствах. Дата — из самой новости, не с часов устройства. Вошёл впервые — в плашке только то, что
//   появилось после его вступления (members.joined_at); в списке — всё.
// Тексты — по ключу языка (LANGS): новый язык — дописать ключ; нет перевода — первый язык, где текст есть.
import { t, lang, LANGS, ra, rp, rz, txs } from './i18n.js';

// Новое — сверху, n — на единицу больше; on — день выпуска.
const PROGRAM = [
  { n: 2, v: '0.63', on: '2027-01-02',
    text: {
      ru: ['«Что нового»: на «Главной» видно, что появилось в приложении и в общей базе. Весь список — по номеру версии внизу «Главной».'],
      en: ['“What’s new”: Home shows what has appeared in the app and in the shared base. The full list is behind the version number at the bottom of Home.'],
    },
    ed: {
      ru: ['Новое средство, процедура, пункт или инструмент попадает в «Что нового» само, у всей группы; процедура — когда перестаёт быть TBA. Правки новостью не считаются.'],
      en: ['A new product, procedure, item or tool gets into “What’s new” by itself, for the whole group; a procedure — once it is no longer TBA. Edits do not count as news.'],
    } },
  { n: 1, v: '0.62', on: '2026-12-30', quiet: true,
    text: {
      ru: ['В «Помощи» — раздел «Что это такое»: что умеет приложение и с чего начать.'],
      en: ['Help has a “What this is” section: what the app does and where to start.'],
    } },
];

const SHOW = 5;            // строк в плашке
const PAGE = 40;           // строк в списке до «Показать ещё»
const FRESH = 10 * 60e3;   // «Главную» открыли снова позже — спросить базу ещё раз
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const say = o => o?.[lang()] || LANGS.map(([k]) => o?.[k]).find(Boolean) || [];
const day = d => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Europe/Riga' });       // 2027-01-02
const ruDay = s => s.split('-').reverse().join('.');

const ctx = { sb: null, me: null, user: () => null, who: () => null, saveMeta: async () => {}, version: '' };
let base = null, failed = false, loadedAt = 0, busy = null, fresh = null, gen = 0;
export function setNewsCtx(c) { Object.assign(ctx, c); base = null; failed = false; loadedAt = 0; busy = null; fresh = null; gen++; }

const isEditor = () => ['владелец', 'модератор'].includes(ctx.me?.role);
const seen = () => (fresh || ctx.user()?.user_metadata || {}).news_seen || {};

function load() {
  if (busy) return busy;
  if (base && Date.now() - loadedAt < FRESH) return Promise.resolve();
  const g = gen;
  return busy = (async () => {
    // getUser — свежие user_metadata: скрытое на другом устройстве в сохранённом входе появится не сразу
    const [r, u] = await Promise.all([
      Promise.resolve(ctx.sb.rpc('news_base')).catch(error => ({ error })),
      Promise.resolve(ctx.sb.auth.getUser()).catch(() => null)]);
    if (g !== gen) return;
    failed = !!r.error || !Array.isArray(r.data);
    base = failed ? base || [] : r.data;
    fresh = u?.data?.user?.user_metadata || null;
    loadedAt = Date.now(); busy = null;
  })();
}

const KIND = { 'средство': 'Новое средство', 'процедура': 'Новая процедура', 'пункт': 'Новый пункт регламента', 'инструмент': 'Новый инструмент' };
function baseRow(r) {
  // карточка пункта — форма редактора; другу — его «Регламент»: там новый пункт в «можно добавить»
  const href = { 'средство': `#/p/${r.code}`, 'процедура': `#/proc/${r.code}`, 'пункт': isEditor() ? `#/items/${r.code}` : '#/sched', 'инструмент': `#/eq/${r.id}` }[r.kind];
  if (!href) return null;
  const name = r.kind === 'пункт' ? [r.code, [ra(r.action), r.part ? rp(r.part) : rz(r.zone)].filter(Boolean).join(': ')].filter(Boolean).join(' · ')
    : r.kind === 'процедура' ? `${r.code} · ${txs(r, 'name')}` : r.name;
  const by = r.proposed_by && ctx.who()?.get(r.proposed_by);
  return { on: day(r.at), ts: Date.parse(r.at), html: `${esc(t(KIND[r.kind]))}: <a href="${esc(href)}">${esc(name)}</a>${by ? ` <span class="muted">· ${esc(t('по заявке'))}: ${esc(by)}</span>` : ''}` };
}
const progRows = e => [...say(e.text), ...(isEditor() ? say(e.ed) : [])]
  .map(x => ({ on: e.on, prog: true, html: `<span class="muted">${esc(t('Программа {v}', { v: e.v }))}:</span> ${esc(x)}` }));

// ---------------------------------------------------------------- плашка
function unseen() {
  const s = seen(), joined = ctx.me?.joined_at ? Date.parse(ctx.me.joined_at) : 0, joinedDay = joined ? day(joined) : '';
  const from = Math.max(joined, s.at ? Date.parse(s.at) : 0);
  return [...PROGRAM.filter(e => !e.quiet && e.n > (s.n || 0) && e.on > joinedDay).flatMap(progRows),
    ...(base || []).map(baseRow).filter(r => r && r.ts > from)];
}
function paint(el) {
  const rows = unseen();
  if (!rows.length) { el.innerHTML = ''; return; }
  const more = rows.length - SHOW;
  el.innerHTML = `<section class="steps news" aria-label="${esc(t('Что нового'))}">
    <div class="sh"><b>${t('Что нового')}</b>
      <span class="sl"><a href="#/help/news">${t('подробнее')}</a><button type="button" class="link" id="nw-hide">${t('скрыть')}</button></span></div>
    <ul>${rows.slice(0, SHOW).map(r => `<li>${r.html}</li>`).join('')}</ul>
    ${more > 0 ? `<p class="muted">${t('и ещё {n}', { n: more })}</p>` : ''}
    <div class="err" id="nw-err"></div>
  </section>`;
  el.querySelector('#nw-hide').onclick = async ev => {
    ev.target.disabled = true;
    // скрываем показанное и всё, что было до него; базы нет — прежняя отметка базы остаётся
    const last = (base || []).reduce((m, r) => !m || Date.parse(r.at) > Date.parse(m) ? r.at : m, seen().at || null);
    const mark = { n: Math.max(seen().n || 0, ...PROGRAM.map(e => e.n)), at: last };
    try { await ctx.saveMeta({ news_seen: mark }); fresh = { ...(fresh || {}), news_seen: mark }; el.innerHTML = ''; }
    catch (e) { ev.target.disabled = false; el.querySelector('#nw-err').textContent = t('Не скрылось: {e}', { e: e.message || e }); }
  };
}
export function mountNews(el) {
  if (!el) return;
  if (base) paint(el);                                   // уже знаем — без мигания
  load().then(() => { if (el.isConnected) paint(el); }).catch(() => {});
}
export const versionLine = () => `<p class="verline"><a href="#/help/news">${esc(ctx.version)} · ${esc(t('что нового'))}</a></p>`;

// ---------------------------------------------------------------- весь список
export async function mountNewsList(el) {
  if (!el) return;
  el.innerHTML = `<p class="muted">${t('Загрузка…')}</p>`;
  await load();
  if (!el.isConnected) return;
  const rows = [...PROGRAM.flatMap(progRows), ...(base || []).map(baseRow).filter(Boolean)]
    .sort((a, b) => b.on.localeCompare(a.on) || (b.prog ? 1 : 0) - (a.prog ? 1 : 0) || (b.ts || 0) - (a.ts || 0));
  let n = PAGE;
  const draw = () => {
    let on = '', h = '';
    for (const r of rows.slice(0, n)) {
      if (r.on !== on) { h += `${on ? '</ul>' : ''}<h3>${esc(ruDay(r.on))}</h3><ul>`; on = r.on; }
      h += `<li>${r.html}</li>`;
    }
    el.innerHTML = `${failed ? `<p class="muted">${t('Новости базы сейчас не загрузились — ниже то, что есть.')}</p>` : ''}${h}</ul>
      ${rows.length > n ? `<p><button type="button" class="link" id="nw-more">${t('Показать ещё')}</button></p>` : ''}`;
    const b = el.querySelector('#nw-more');
    if (b) b.onclick = () => { n += PAGE; draw(); };
  };
  draw();
}
