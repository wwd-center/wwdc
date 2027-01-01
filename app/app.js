// WWDC · приложение для группы. Шаг 1: каркас, вход, каталог средств. Шаг 2: стена. Шаг 3: процедуры (proc.js) и связи с ними.
// 0.5: правка процедур (владелец и модераторы) — proc.js, функция базы save_procedure.
// 0.6: в редакторе — привязка функция × поверхность (save_procedure из 09).
// 0.7: машины (cars.js) — свои у каждого: список, карточка, правка, новая со «стартом графика», удалить.
// 0.8: регламент (sched.js) — мой регламент по машине, только чтение: неделя цикла, уровни, весна/осень, печать.
// 0.9: «Править набор» — свой набор пунктов у каждой машины поверх эталона (нужен 10_schedule_none.sql).
// 0.10: отсчёты графика в карточке машины — новый (весна / осень / вручную), правка, удаление.
// 0.10.1: неделя цикла — по выходным (пт–вс; неделя вт–пн); отсчёт — только по факту.
// 0.11: общий перечень пунктов регламента (items.js) — правят владелец и модераторы (нужен 11_schedule_items_edit.sql).
// 0.12: правка своей полки (shelf.js) — в карточке средства и экран «Полка» (#/shelf).
// 0.13: наряды (jobs.js, #/jobs) — список, карточка, новый, правка, удалить; сборка пунктов (нужен 12_jobs.sql).
// 0.17: «Главная» (#/) — плитки разделов, старт везде; каталог средств переехал на #/cat.
// 0.15: печать наряда (jobprint.js, #/jobs/N/print) — лист осмотра + чек-лист «только функции»; схемы — #/jobs/vif (нужен 15_vif_storage.sql).
// 0.16: чек-лист «функции + средства» (jobtools.js) — средства с полки по функции и материалу пункта, лестницы, «нельзя».
// 0.18: заявки (req.js, #/req) — друг предлагает, владелец и модераторы разбирают; заявка — записка (SQL не нужен).
// 0.19: правка средств (prod.js) — паспорт и ограничения, новое, в архив, удалить (нужен 16_products_edit.sql).
// 0.20: правка «Применения» (apps.js, #/p/<код>/apps) — строки по зонам, добавить / убрать (нужен 17_applications_edit.sql).
// 0.21: острота у строки «Применения» (strength.js) вместо замен и лестниц; лестница в чек-листе — сортировка по остроте (нужен 19_strength.sql).
// 0.22: «Подбор» (pick.js, #/pick) — зона × материал (× функция) → средства по остроте с моей полки и полок группы, «в базе», «нельзя».
// 0.23: участники (members.js, #/members — владелец) без своей почты: заводит владелец через серверную функцию members-admin; «Профиль» (#/me) — сменить пароль.
// 0.24: отзывы (rev.js) — свои в карточке средства.
// 0.25: «Мои пропорции» (myratio.js, #/p/<код>/my) — своя пропорция поверх строки «Применения»; действует везде (карточка, «Подбор», «Чем», чек-лист, стена), список — в Профиле.
// 0.32: «Знания» (kb.js, #/kb) — производители, магазины, каналы и сайты, цены; «Где купить» в карточке средства (нужен 24_knowledge.sql).
// 0.34: плитки по схеме — 4 группы (Гараж · База · Знания · Клуб), у всех ролей одинаковые; в шапке группы + вторая строка разделов; адреса не менялись.
// 0.33: «Забыли пароль?» на входе — письмо со ссылкой (своя SMTP в Supabase); ссылка открывает форму нового пароля.
// 0.38: «Первые шаги» на «Главной» (подсказка: профиль, машина, полка — пока не скрыта) и «Помощь» (#/help, Клуб) — help.js;
//       своё имя (ник) в «Профиле» (нужен 27_my_name.sql).
// 0.41: инструменты (eq.js, #/eq — «База › Инструменты»): список по группам, карточка, «есть / хочу» (и на «Полке»),
//       цены инструментов, заявка «новый инструмент» (нужен 30_equipment.sql).
// 0.42: бренд у инструмента, как у средства — обязателен (нужен 31_equipment_brands.sql).
// 0.43: «Докупить» и заказы (buy.js, #/buy — «Гараж › Докупить»): список с полки и руками, галочки, три раскладки,
//       заказы по магазинам; на «Полке» — «−1» (нужен 33_orders.sql).
// 0.44: «Практика» (practice.js, #/practice — «Знания › Практика»): записи, дополнения, метки, связи со средством /
//       инструментом / процедурой и показ в их карточках; перенос документа «Практика WWDC» (нужен 34_practice.sql).
// 0.45: общий заказ (group.js, #/group — «Клуб › Общий заказ»): сбор у одного, строки у всех, порог доставки,
//       доставка поровну, письма «открыт сбор» / «получен»; в «Докупить» — «в общий заказ» (нужен 35_group_orders.sql).
// 0.48: двуязычность, шаг 2 «База» — средства, инструменты, процедуры, «Подбор» по-английски (i18n.js).
// 0.49: двуязычность, шаг 2 «Знания» — kb.js, practice.js, notify.js по-английски (i18n.js; tc() — слово с двумя смыслами).
// 0.50: двуязычность, шаг 2 «Клуб» — req.js, group.js, help.js, members.js и карточка заявки на инструмент (eq.js) по-английски.
// 0.51: двуязычность, шаг 3 — справочники: зоны, материалы, детали, действия, этапы, способы мойки, коды осмотра, названия
//       функций — английские названия из базы (нужен 37_ref_en.sql; без него — по-русски), loadRef / rz… в i18n.js.
// 0.52: двуязычность, шаг 4 — тексты базы (38_texts_en.sql): описание, способ, меры, примечание средства; «начинать с»,
//   комментарий, пропорция словами; пояснения ограничений; процедуры (название, нужно, время, внимание, уточнение, шаги);
//   примечания пунктов регламента; пояснения функций; «для чего» инструментов. Нет английского — русский с пометкой
//   «not translated» (короткая — «ru», простым текстом — «[ru]»), и на бумаге. Поиск — по обоим языкам. Без 38 — то же, ошибок нет.
// 0.53: двуязычность, шаг 4, часть 2 — английские поля под русскими в формах редакторов (средство и ограничения, «Применение»,
//   процедура и шаги, пункт перечня, инструмент); сохранение — save_texts_en (38), только изменённое. SQL не нужен.
// 0.54: «Знания › Справочники» (refs.js, #/ref/<список>, #/ref/zones/<id>) — функции, зоны с материалами и деталями,
//   материалы, действия, коды осмотра, способы мойки, этапы; у редакторов (нужен 45_refs.sql).
// 0.58: «Клуб › Журнал» (log.js, #/log) — кто и что менял в общем, у редакторов; читает audit_log, SQL не нужен.
// 0.59: «История правок» внизу карточки средства (#/log/p/<код>) — тот же журнал по одному средству; у редакторов.
// 0.61: «История правок» — и у процедуры, пункта регламента и инструмента: #/log/proc/<код>, #/log/item/<код>, #/log/eq/<id>.
// 0.46: двуязычность, шаг 1 — i18n.js (t(), словарь RU→EN), язык в «Профиле» (member_settings.lang, нужен 36_lang.sql);
//       переведены вход, шапка, «Главная», «Профиль»; остальное — по-русски до следующих шагов.
// 0.14: наряды — отметки пунктов, «остальные — сделано», «Завершить», «Вернуть в работу» (нужен 13_jobs_close.sql).
// Данные — Supabase (схема — документы «Схема SQL — NN_….sql», начинать с «Карта SQL WWDC»); кто что видит, решает RLS в базе.
import { createClient } from './vendor/supabase.js';
import { t, lang, setLang, vol, loadRef, rz, rm, rf, rsurf, refAlt, txh, txp } from './i18n.js';   // 0.46; 0.51 — справочники; 0.52 — тексты базы
import { SUPABASE_URL, SUPABASE_KEY, APP_VERSION } from './config.js';
import { buildWall, FN_COLOR } from './wall.js';
import { loadProcedures, showProcList, showProcCard, showProcAll, showProcEdit, showProcPropose, showProcIntake, setProcCtx, procCanLeave } from './proc.js';
import { showCarList, showCarCard, showCarEdit, setCarsCtx, carsCanLeave, carsReset } from './cars.js';
import { showSched, showSchedEdit, setSchedCtx, schedReset, schedCanLeave } from './sched.js';
import { showItems, showItemEdit, showItemPropose, showItemIntake, setItemsCtx, itemsReset, itemsCanLeave } from './items.js';
import { mountShelfEditor, showShelf, setShelfCtx, shelfCanLeave } from './shelf.js';
import { showJobList, showJobCard, showJobEdit, setJobsCtx, jobsReset, jobsCanLeave } from './jobs.js';
import { showJobPrint, showVif, setPrintCtx, printReset } from './jobprint.js';
import { showReqList, showReqCard, showReqEdit, setReqCtx, reqReset, reqCanLeave, reqCount } from './req.js';
import { showProdEdit, setProdCtx, prodCanLeave, prodFlash, setProdFlash, cardActions, bindCardActions, phText } from './prod.js';
import { showAppsEdit, setAppsCtx, appsCanLeave } from './apps.js';
import { strHtml, sharpOf, sharpHtml, polText } from './strength.js';   // 0.56
import { productTodo, todoHtml, todoLine, fieldState, naOf, isRtu } from './gaps.js';
import { showPick } from './pick.js';
import { mountReviews, setRevCtx, revCanLeave } from './rev.js';
import { showMembers, showProfile, setMembersCtx, membersCanLeave, isTempPassword, needsPassword, LINK_TEXT } from './members.js';
import { showMyRatios, mountMyList, setMyCtx, myCanLeave, applyMyRatios, applyGroupExp, expLine, myMark } from './myratio.js';
import { showKb, mountPrices, setKbCtx, kbCanLeave } from './kb.js';
import { showRefs, setRefCtx, refsCanLeave } from './refs.js';   // 0.54
import { showLog, setLogCtx } from './log.js';   // 0.58
import { notify } from './notify.js';     // 0.36: письма (серверная функция notify)
import { showHelp, mountFirstSteps, setHelpCtx, saveMeta } from './help.js';   // 0.38
import { mountNews, versionLine, setNewsCtx } from './news.js';   // 0.63: «Что нового»
import { showBuy, showOrder, setBuyCtx, buyCanLeave } from './buy.js';   // 0.43
import { showPracticeList, showPracticeCard, showPracticeEdit, setPracticeCtx, practiceCanLeave, mountPracticeRefs } from './practice.js';   // 0.44
import { showGroupList, showGroupNew, showGroupCard, setGroupCtx, groupCanLeave, groupCount } from './group.js';   // 0.45
import { showEqList, showEqCard, showEqEdit, showEqPropose, showEqIntake, mountEqShelf, setEqCtx, eqCanLeave } from './eq.js';   // 0.41

const FN_ORDER = ['RW','WW','DA','QDE','QDI','GL','CL','APC','PW','DEC','PREP','CLN','DRS','PROT','POL','MF','ODR'];
const ROLE_ORDER = { 'основной': 0, 'допустимый': 1 };

const $view = document.getElementById('view');
const $top = document.getElementById('top');
const $me = document.getElementById('me');

const st = { sb: null, user: null, me: null, db: null, filter: loadFilter(), wallAll: false };

// ---------------------------------------------------------------- утилиты
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const norm = s => String(s ?? '').toLowerCase().replace(/ё/g, 'е');
const byFn = (a, b) => idx(FN_ORDER, a) - idx(FN_ORDER, b) || String(a).localeCompare(String(b));
const idx = (arr, v) => { const i = arr.indexOf(v); return i < 0 ? 999 : i; };
const ruDate = d => d ? new Date(d).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const r1 = n => n === 0 ? t('без разб.') : '1:' + n;

function ratioText(a) {
  if (a.ratio_note) return txp(a, 'ratio_note');   // 0.52: словами — по-английски, если есть
  if (a.is_rtu) return 'RTU';
  const w = a.ratio_weak, s = a.ratio_strong;
  if (w == null && s == null) return '—';
  if (w == null || s == null || w === s) return r1(w ?? s);
  return r1(w) + ' … ' + r1(s);               // от слабой к крепкой
}

function loadFilter() {
  try { const f = JSON.parse(sessionStorage.getItem('wwdc.filter')); if (f) return f; } catch {}
  return { q: '', codes: [], shelf: false };
}
// ---------------------------------------------------------------- имя PDF (0.28)
// Окно печати берёт имя файла из заголовка страницы. Каждый экран, который печатается,
// ставит своё имя через window.wwdcPrintName; переход на другой экран его сбрасывает.
// Работает и для кнопки «Печать», и для Ctrl+P. Схема: WWDC_<ГГГГ-ММ-ДД>_<что> —
// как у наряда со времён AppSheet (WWDC_2026-12-19_508).
const isoDay = d => { const x = d ? new Date(d) : new Date(); return new Date(x.getTime() - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
window.wwdcPrintFile = (what, day) => `WWDC_${day ? String(day).slice(0, 10) : isoDay()}_${String(what).replace(/[\\/:*?"<>|\s]+/g, '-')}`;
let titleBeforePrint = null;
addEventListener('beforeprint', () => { if (window.wwdcPrintName) { titleBeforePrint = document.title; document.title = window.wwdcPrintName; } });
addEventListener('afterprint', () => { if (titleBeforePrint != null) { document.title = titleBeforePrint; titleBeforePrint = null; } });

function saveFilter() { try { sessionStorage.setItem('wwdc.filter', JSON.stringify(st.filter)); } catch {} }

// ---------------------------------------------------------------- запуск
boot();

// уход со страницы правки с несохранённым — спросить; «нет» — вернуть адрес, страницу не трогать
let lastHash = location.hash, skipHash = false;
function onHash() {
  if (skipHash) { skipHash = false; lastHash = location.hash; return; }
  if (!procCanLeave() || !carsCanLeave() || !schedCanLeave() || !itemsCanLeave() || !shelfCanLeave() || !jobsCanLeave() || !reqCanLeave() || !prodCanLeave() || !appsCanLeave() || !membersCanLeave() || !revCanLeave() || !myCanLeave() || !kbCanLeave() || !eqCanLeave() || !buyCanLeave() || !practiceCanLeave() || !groupCanLeave() || !refsCanLeave()) { skipHash = true; location.hash = lastHash; return; }
  lastHash = location.hash;
  route();
}

async function boot() {
  if (!SUPABASE_KEY || SUPABASE_KEY.startsWith('ВСТАВИТЬ')) {
    $view.innerHTML = `<div class="notice"><h2>${t('Нет ключа')}</h2><p>${t('В <code>config.js</code> не вписан publishable key Supabase.')}</p></div>`;
    return;
  }
  // Ссылка из письма «сбросить пароль» возвращает сюда с #access_token=…&type=recovery, приглашение (0.37) —
  // с type=invite (неявный поток — работает и если письмо открыто на другом устройстве). Разбирает её
  // supabase-js при создании клиента и сам чистит адрес; здесь только запоминаем, что это было. Ссылка
  // устарела / уже нажата — в адресе #error=…: чистим сами и говорим по-человечески на экране входа.
  const hp = new URLSearchParams(location.hash.replace(/^#/, ''));
  const recovery = hp.get('type') === 'recovery' && hp.has('access_token');
  const invite = hp.get('type') === 'invite' && hp.has('access_token');
  let linkErr = '';
  if (hp.has('error') || hp.has('error_code') || hp.has('error_description')) {
    linkErr = /expired|invalid/i.test(hp.get('error_code') + ' ' + hp.get('error_description'))
      ? t('Ссылка из письма устарела или уже использована. Приглашение — попросите владельца прислать ещё раз; пароль — запросите новую ссылку: «Забыли пароль?».')
      : t('Ссылка из письма не сработала: {e}. Запросите новую.', { e: hp.get('error_description') || hp.get('error') });
    history.replaceState(history.state, '', location.pathname + location.search);
  }
  st.sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  document.getElementById('logout').onclick = logout;
  paintChrome();
  window.addEventListener('hashchange', onHash);
  // высота шапки — для липких панелей (на телефоне шапка в две строки)
  if ('ResizeObserver' in window) new ResizeObserver(() =>
    document.documentElement.style.setProperty('--hdr', $top.offsetHeight + 'px')).observe($top);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  const { data } = await st.sb.auth.getSession();
  if (!data.session) return showLogin(
    recovery ? t('Ссылка из письма не сработала. Запросите новую — «Забыли пароль?».')
    : invite ? t('Ссылка-приглашение не сработала. Попросите владельца прислать её ещё раз.') : linkErr);
  st.user = data.session.user;
  // приглашён письмом и пароля ещё нет (в т. ч. закрыл форму и вернулся) — сначала пароль
  if (recovery || invite || needsPassword(st.user)) return showNewPassword(invite || needsPassword(st.user));
  await enter();
}

async function enter() {
  $view.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  const { data: me, error } = await st.sb.from('members').select('user_id, role, display_name, joined_at').eq('user_id', st.user.id).maybeSingle();
  if (error) return showError(error);
  if (!me) {
    $top.hidden = true;
    $view.innerHTML = `<div class="notice"><h2>${t('Нет доступа')}</h2>
      <p>${t('Вход выполнен ({email}), но этого адреса нет среди участников WWDC. Нужно приглашение владельца.', { email: esc(st.user.email) })}</p>
      <button class="btn ghost" id="out">${t('Выйти')}</button></div>`;
    document.getElementById('out').onclick = logout;
    return;
  }
  st.me = me;
  await loadLang();                                  // 0.46: язык из базы — до первой отрисовки
  paintMe();
  navRole = me.role;
  markNav('');
  setMembersCtx({ sb: st.sb, me, user: st.user, go: h => { if (location.hash === h) route(); else location.hash = h; },
    onPassword: u => { if (u) st.user = u; },
    onName: n => {                                   // 0.38: своё имя — в шапке и в подписях группы
      me.display_name = n;
      paintMe();
      st.db?.who.set(st.user.id, n);
    },
    onLang: l => { setLang(l); paintChrome(); paintMe(); markNav(navKey); route(); } });   // 0.46
  $top.hidden = false;
  setProcCtx({ sb: st.sb, role: me.role, uid: st.user.id, db: () => st.db, reload: reloadProcedures,
    go: h => { if (location.hash === h) route(); else location.hash = h; } });
  try {
    await loadRef(st.sb);                            // 0.51: английские названия справочников (без 37 — пусто, всё по-русски)
    const db = await loadCatalog();                  // st.db — только целиком: смена адреса во время загрузки не видит полу-базу
    db.proc = await loadProcedures(all, db);
    st.db = db;
  } catch (e) { return showError(e); }
  carsReset(); schedReset(); itemsReset(); jobsReset();
  setCarsCtx({ sb: st.sb, db: st.db, go: h => { if (location.hash === h) route(); else location.hash = h; } });
  setSchedCtx({ sb: st.sb, all, role: me.role, go: h => { if (location.hash === h) route(); else location.hash = h; } });
  setItemsCtx({ sb: st.sb, all, role: me.role, uid: st.user.id, db: () => st.db, go: h => { if (location.hash === h) route(); else location.hash = h; } });
  setShelfCtx({ sb: st.sb, db: st.db, reload: reloadShelf });
  setRevCtx({ sb: st.sb, uid: st.user.id, role: me.role, db: () => st.db, reload: reloadReviews });
  setJobsCtx({ sb: st.sb, all, role: me.role, go: h => { if (location.hash === h) route(); else location.hash = h; } });
  printReset(); setPrintCtx({ sb: st.sb, all, role: me.role, db: () => st.db });
  setProdCtx({ sb: st.sb, role: me.role, uid: st.user.id, db: () => st.db, reload: reloadCatalog, targetText,
    go: h => { if (location.hash === h) route(); else location.hash = h; } });
  setAppsCtx({ sb: st.sb, role: me.role, db: () => st.db, reload: reloadCatalog, flash: setProdFlash,
    go: h => { if (location.hash === h) route(); else location.hash = h; } });
  setMyCtx({ sb: st.sb, uid: st.user.id, db: () => st.db, reload: reloadCatalog, flash: setProdFlash,
    go: h => { if (location.hash === h) route(); else location.hash = h; } });
  setKbCtx({ sb: st.sb, all, role: me.role, db: () => st.db, reloadCatalog,
    go: h => { if (location.hash === h) route(); else location.hash = h; } });
  setLogCtx({ sb: st.sb, all, role: me.role });   // 0.58
  setRefCtx({ sb: st.sb, all, role: me.role, reload: reloadRefs,   // 0.54
    go: h => { if (location.hash === h) route(); else location.hash = h; } });
  setEqCtx({ sb: st.sb, all, role: me.role, uid: st.user.id, db: () => st.db, reload: reloadCatalog,   // 0.42: и список брендов
    go: h => { if (location.hash === h) route(); else location.hash = h; } });
  setBuyCtx({ sb: st.sb, all, uid: st.user.id, db: () => st.db, reloadShelf,   // 0.43
    go: h => { if (location.hash === h) route(); else location.hash = h; } });
  setPracticeCtx({ sb: st.sb, all, role: me.role, uid: st.user.id, db: () => st.db,   // 0.44
    go: h => { if (location.hash === h) route(); else location.hash = h; } });
  setGroupCtx({ sb: st.sb, all, uid: st.user.id, role: me.role, db: () => st.db, reloadShelf, onCount: setGroupBadge,   // 0.45
    go: h => { if (location.hash === h) route(); else location.hash = h; } });
  setHelpCtx({ sb: st.sb, user: () => st.user, me, db: () => st.db, fnOrder: FN_ORDER,
    onUser: u => { st.user = u; setMembersCtx({ user: u }); } });
  setNewsCtx({ sb: st.sb, me, user: () => st.user, who: () => st.db?.who, saveMeta, version: APP_VERSION });   // 0.63
  reqReset(); setReqCtx({ sb: st.sb, all, role: me.role, uid: st.user.id, db: () => st.db, onCount: setReqBadge,
    go: h => { if (location.hash === h) route(); else location.hash = h; } });
  route();
  reqCount().then(setReqBadge).catch(() => {});
  groupCount().then(setGroupBadge).catch(() => {});
  greet();
}

// 0.36: первый вход — письмо группе «новый участник» (один раз: members.greeted_at, ставит функция notify).
// Нет столбца (26 не запущен) или функции — молча: здороваться не обязательно.
async function greet() {
  if (isTempPassword() || needsPassword(st.user)) return;   // сначала свой пароль — потом «здрасте»
  try {
    const { data, error } = await st.sb.from('members').select('greeted_at').eq('user_id', st.user.id).maybeSingle();
    if (error || !data || data.greeted_at) return;
    await notify(st.sb, 'joined');
  } catch {}
}

// ---------------------------------------------------------------- вход / выход
function showLogin(msg = '', email = '') {
  $top.hidden = true;
  $view.innerHTML = `
    <form class="login" id="f" autocomplete="on">
      <h1>WWDC</h1>
      <p class="sub">Weekend Warrior<br>Data Center</p>
      <label for="e">${t('Почта')}</label>
      <input type="email" id="e" name="email" autocomplete="username" required value="${esc(email)}">
      <label for="p">${t('Пароль')}</label>
      <input type="password" id="p" name="password" autocomplete="current-password" required>
      <button class="btn" type="submit">${t('Войти')}</button>
      <div class="err" id="err">${esc(msg)}</div>
      <p class="forgot"><button type="button" class="link" id="forgot">${t('Забыли пароль?')}</button></p>
      <p class="forgot">${langLinks()}</p>
      <p class="muted" style="font-size:12px;margin-top:32px">${esc(APP_VERSION)}</p>
    </form>`;
  const f = document.getElementById('f');
  document.getElementById('forgot').onclick = () => showForgot(f.e.value.trim());
  bindLangLinks(f, () => showLogin(document.getElementById('err').textContent, f.e.value.trim()));
  f.onsubmit = async ev => {
    ev.preventDefault();
    const btn = f.querySelector('button'); btn.disabled = true; btn.textContent = t('Вход…');
    const { data, error } = await st.sb.auth.signInWithPassword({ email: f.e.value.trim(), password: f.p.value });
    if (!error && needsPassword(data.user)) { st.user = data.user; return showNewPassword(true); }
    if (error) {
      btn.disabled = false; btn.textContent = t('Войти');
      document.getElementById('err').textContent =
        /invalid login/i.test(error.message) ? t('Неверная почта или пароль.') :
        /email not confirmed/i.test(error.message) ? t('Почта не подтверждена.') :
        t('Не вышло: {e}', { e: error.message });
      return;
    }
    st.user = data.user;
    await enter();
  };
}

// «Забыли пароль?» → письмо. Ответ одинаковый, есть адрес среди участников или нет (Supabase не говорит —
// и правильно). Ссылка ведёт сюда же: адрес должен стоять в Supabase › Authentication › URL Configuration.
function showForgot(email = '') {
  $top.hidden = true;
  $view.innerHTML = `
    <form class="login" id="f" autocomplete="on">
      <h1>WWDC</h1>
      <p class="sub">${t('Забыли пароль')}</p>
      <p class="hint">${t('Впишите почту, с которой входите. Придёт письмо со ссылкой (на английском — так задумано); по ссылке — новый пароль. Ссылка действует {link}.', { link: t(LINK_TEXT) })}</p>
      <label for="e">${t('Почта')}</label>
      <input type="email" id="e" name="email" autocomplete="username" required value="${esc(email)}">
      <button class="btn" type="submit">${t('Прислать ссылку')}</button>
      <div class="err" id="err"></div>
      <p class="forgot"><button type="button" class="link" id="back">${t('← Ко входу')}</button></p>
    </form>`;
  const f = document.getElementById('f');
  document.getElementById('back').onclick = () => showLogin('', f.e.value.trim());
  f.onsubmit = async ev => {
    ev.preventDefault();
    const addr = f.e.value.trim();
    const btn = f.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = t('Отправляю…');
    document.getElementById('err').textContent = '';
    const { error } = await st.sb.auth.resetPasswordForEmail(addr, { redirectTo: location.origin + location.pathname });
    if (error) {
      btn.disabled = false; btn.textContent = t('Прислать ссылку');
      const sec = (error.message.match(/after (\d+) seconds?/i) || [])[1];
      document.getElementById('err').textContent =
        sec ? t('Письмо только что ушло. Повторно — через {n} с.', { n: sec })
        : /rate limit/i.test(error.message) ? t('Писем ушло слишком много. Попробуйте через час.')
        : /fetch|network/i.test(error.message) ? t('База не ответила. Проверьте связь и попробуйте ещё раз.')
        : t('Не отправилось: {e}', { e: error.message });
      return;
    }
    f.innerHTML = `<h1>WWDC</h1>
      <p class="sub">${t('Забыли пароль')}</p>
      <div class="okmsg">${t('Если <b>{addr}</b> есть среди участников, письмо придёт в ближайшие минуты, тема «Reset Your Password». Нет во «Входящих» — загляните в «Спам».', { addr: esc(addr) })}</div>
      <p class="hint">${t('Ссылку открывайте один раз: повторно она уже не сработает. Письма нет — можно запросить ещё раз через минуту.')}</p>
      <p class="forgot"><button type="button" class="link" id="back">${t('← Ко входу')}</button></p>`;
    document.getElementById('back').onclick = () => showLogin('', addr);
  };
}

// Пришли по ссылке из письма: вход уже выполнен (временный, на сброс). Сначала новый пароль, потом — внутрь.
// 0.37: welcome — пришли по приглашению (или приглашены и пароля ещё нет): «Задайте пароль».
async function showNewPassword(welcome = false) {
  $top.hidden = true;
  let name = '';
  if (welcome) {
    $view.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
    try { name = (await st.sb.from('members').select('display_name').eq('user_id', st.user.id).maybeSingle()).data?.display_name || ''; } catch {}
  }
  $view.innerHTML = `
    <form class="login" id="f" autocomplete="on">
      <h1>WWDC</h1>
      <p class="sub">${welcome ? t('Добро пожаловать') + (name ? ', ' + esc(name) : '') : t('Новый пароль')}</p>
      ${welcome ? `<p class="hint">${t('Вас пригласили в WWDC. Задайте себе пароль — им будете входить с почтой <b>{email}</b>.', { email: esc(st.user.email) })}</p>`
        : `<p class="hint">${esc(st.user.email)}</p>`}
      <input type="text" name="username" autocomplete="username" value="${esc(st.user.email)}" hidden>
      <label for="p1">${t('Новый пароль')} <span class="muted">${t('— не короче 8 знаков')}</span></label>
      <input type="password" id="p1" autocomplete="new-password" required>
      <label for="p2">${t('Ещё раз')}</label>
      <input type="password" id="p2" autocomplete="new-password" required>
      <button class="btn" type="submit">${t('Сохранить и войти')}</button>
      <div class="err" id="err"></div>
      <p class="forgot"><button type="button" class="link" id="cancel">${welcome ? t('Позже — выйти') : t('Отмена — выйти')}</button></p>
      ${welcome ? `<p class="hint">${t('Ссылка из письма второй раз не сработает. Вышли без пароля — потом на входе «Забыли пароль?».')}</p>` : ''}
    </form>`;
  const f = document.getElementById('f'), $err = document.getElementById('err');
  document.getElementById('cancel').onclick = logout;
  f.onsubmit = async ev => {
    ev.preventDefault();
    const p1 = f.p1.value, p2 = f.p2.value;
    const e = p1.length < 8 ? t('Не короче 8 знаков.') : p1.length > 72 ? t('Не длиннее 72 знаков.')
      : /\s/.test(p1) ? t('Без пробелов.') : p1 !== p2 ? t('Пароли не совпадают.') : '';
    if (e) { $err.textContent = e; return; }
    const btn = f.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = t('Сохраняю…'); $err.textContent = '';
    const { data, error } = await st.sb.auth.updateUser({ password: p1, data: { temp_password: false, need_password: false } });
    if (error) {
      btn.disabled = false; btn.textContent = t('Сохранить и войти');
      if (/different|same/i.test(error.message)) {
        $err.innerHTML = `${t('Это и есть ваш нынешний пароль — менять нечего.')} <button type="button" class="link" id="go">${t('Войти')}</button>`;
        document.getElementById('go').onclick = () => enter();
        return;
      }
      $err.textContent = /weak|short|characters/i.test(error.message) ? t('Пароль слишком простой: {e}', { e: error.message })
        : /session|jwt|expired|missing/i.test(error.message) ? t('Сеанс по ссылке истёк. Запросите новое письмо — «Забыли пароль?».')
        : t('Не сохранился: {e}', { e: error.message });
      return;
    }
    if (data?.user) st.user = data.user;
    await enter();
  };
}

async function logout() {
  await st.sb.auth.signOut();
  st.user = st.me = st.db = null;
  carsReset(); schedReset(); itemsReset(); jobsReset(); printReset(); reqReset(); grpN = null; setReqBadge(null);
  location.hash = '#/';
  showLogin();
}

// ---------------------------------------------------------------- язык (0.46)
// Постоянные надписи шапки (они в index.html) — заново при смене языка.
function paintChrome() {
  document.getElementById('logout').textContent = t('Выйти');
  $me.title = t('Профиль, сменить пароль');
  // по id, а не $groups/$sects: boot() зовёт это до того, как модуль дочитан до их объявления
  document.getElementById('groups').setAttribute('aria-label', t('Разделы'));
  document.getElementById('sects').setAttribute('aria-label', t('Подразделы'));
}
function paintMe() {
  if (st.me) $me.innerHTML = `<span>${esc(st.me.display_name)}</span><span class="rl"> · ${esc(t(st.me.role))}</span>`;
}
// Язык из базы (member_settings.lang). Нет столбца (36 не запущен) или строки — остаётся язык устройства.
async function loadLang() {
  try {
    const { data, error } = await st.sb.from('member_settings').select('lang').eq('owner_id', st.user.id).maybeSingle();
    if (!error && data?.lang && data.lang !== lang()) { setLang(data.lang); paintChrome(); }
  } catch {}
}
// На экране входа — до входа базы нет: выбор запоминает только устройство; после входа — «Профиль».
function langLinks() {
  return `<span class="langs">${[['ru', 'Русский'], ['en', 'English']].map(([k, n]) => k === lang()
    ? `<b>${n}</b>` : `<button type="button" class="link" data-lang="${k}">${n}</button>`).join(' · ')}</span>`;
}
function bindLangLinks(root, redraw) {
  root.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => { setLang(b.dataset.lang); paintChrome(); redraw(); });
}

function showError(e) {
  const m = e?.message || String(e);
  const paused = /fetch|network|failed/i.test(m);
  $view.innerHTML = `<div class="notice"><h2>${t('База не ответила')}</h2>
    <p class="muted">${esc(m)}</p>
    ${paused ? `<p>${t('Если так долго — проект Supabase мог уснуть: панель › Resume project.')}</p>` : ''}
    <button class="btn ghost" id="again">${t('Повторить')}</button></div>`;
  document.getElementById('again').onclick = enter;
}

// после сохранения процедуры: перечитать процедуры (и связи «Процедуры» в карточках средств)
async function reloadProcedures() {
  try { st.db.proc = await loadProcedures(all, st.db); } catch (e) { showError(e); }
  return st.db.proc;
}

// после правки средства: перечитать каталог и связи с процедурами; st.db — тот же объект
// (машины, полка держат на него ссылку), меняется содержимое
async function reloadCatalog() {
  try {
    const fresh = await loadCatalog();
    fresh.proc = await loadProcedures(all, fresh);
    Object.assign(st.db, fresh);
  } catch (e) { showError(e); }
}

// 0.54: после правки справочника — английские названия, каталог и кэши разделов, где стоят старые названия
async function reloadRefs() {
  await loadRef(st.sb);
  await reloadCatalog();
  carsReset(); schedReset(); itemsReset(); jobsReset(); printReset();
}

// ---------------------------------------------------------------- данные
async function all(table, cols = '*', tweak = q => q) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await tweak(st.sb.from(table).select(cols)).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

async function loadCatalog() {
  const [products, apps, restr, fns, zones, mats, surfs, shelf, reviews, members, myr, brands] = await Promise.all([
    all('products'), all('applications'), all('restrictions'), all('functions'),
    all('zones', 'id, name'), all('materials', 'id, name'), all('surfaces', 'id, zone_id, material_id, archived_at'),
    all('shelf'), all('reviews'), all('members', 'user_id, display_name'), all('my_ratios'),
    all('brands').catch(() => null)                  // 0.26: нет таблицы (21_brands.sql не запущен) — работаем как раньше
  ]);
  const brand = new Map((brands || []).map(b => [b.id, b]));
  const zone = new Map(zones.map(z => [z.id, z]));
  const mat = new Map(mats.map(m => [m.id, m]));
  const surf = new Map(surfs.map(s => [s.id, { id: s.id, zone: zone.get(s.zone_id), material: mat.get(s.material_id), archived: !!s.archived_at }]));
  const fn = new Map(fns.map(f => [f.code, f]));
  const who = new Map(members.map(m => [m.user_id, m.display_name]));
  // p.maker — полное имя производителя под названием (Koch-Chemie); у бренда без полного имени — пусто (бренд и так в названии)
  const prod = new Map(products.map(p => [p.id, Object.assign(p, { apps: [], restr: [], mine: [], group: [], reviews: [],
    brand: brand.get(p.brand_id) || null, maker: brands ? brand.get(p.brand_id)?.full_name || '' : p.maker })]));

  for (const a of apps) {
    const p = prod.get(a.product_id); if (!p) continue;
    a.surface = surf.get(a.surface_id);
    p.apps.push(a);
  }
  applyMyRatios(apps, myr, st.user.id);              // 0.25: своя пропорция подменяет базовую (база — в a.base); 0.35: только своя
  applyGroupExp(apps, myr, who, st.user.id);         // 0.35: опыт группы — a.exp (чужие строки, не «только себе»)
  for (const r of restr) {
    const p = prod.get(r.product_id); if (!p) continue;
    r.surface = surf.get(r.surface_id); r.material = mat.get(r.material_id);
    p.restr.push(r);
  }
  applyShelf([...prod.values()], shelf, who);        // 0.21: массив — итератор prod.values() второй цикл видел пустым (onShelf не ставился до первой правки полки)
  applyReviews([...prod.values()], reviews, who);
  for (const p of prod.values()) {
    p.codes = [...new Set(p.apps.map(a => a.function_code))].sort(byFn);
    const words = [p.name, p.maker, p.code, p.pol_class, ...p.codes,
      ...p.apps.flatMap(a => [a.surface?.zone?.name, a.surface?.material?.name]),
      ...p.apps.flatMap(a => [...refAlt(a.surface?.zone?.name), ...refAlt(a.surface?.material?.name)])];   // 0.51: и по-английски
    p.hay = norm(words.filter(Boolean).join(' '));
  }
  const list = [...prod.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  const usedCodes = [...new Set(list.flatMap(p => p.codes))].sort(byFn);
  const zoneOrder = [...zones].sort((a, b) => a.id - b.id).map(z => z.name);
  const brandList = brands ? [...brands].sort((a, b) => a.name.localeCompare(b.name, 'ru')) : null;
  return { list, byCode: new Map(list.map(p => [p.code, p])), fn, usedCodes, zoneOrder, surfaces: [...surf.values()], materials: mats, who, brands: brandList, loadedAt: new Date() };
}

// полка: мои строки → p.mine, чужие «показывать группе» → p.group; «на полке» = в наличии и кол-во > 0
function applyShelf(prods, shelf, who) {
  const byId = new Map();
  for (const p of prods) { p.mine = []; p.group = []; byId.set(p.id, p); }
  for (const s of shelf) {
    const p = byId.get(s.product_id); if (!p) continue;
    if (s.owner_id === st.user.id) p.mine.push(s);
    else if (s.show_to_group) p.group.push({ ...s, who: who.get(s.owner_id) || '—' });
  }
  for (const p of prods) p.onShelf = p.mine.some(s => s.status === 'в наличии' && s.qty > 0);
}

function applyReviews(prods, reviews, who) {
  const byId = new Map();
  for (const p of prods) { p.reviews = []; byId.set(p.id, p); }
  for (const r of reviews) {
    const p = byId.get(r.product_id); if (!p) continue;
    p.reviews.push({ ...r, who: who.get(r.author_id) || '—', own: r.author_id === st.user.id });
  }
}

// после правки отзыва: перечитать только отзывы
async function reloadReviews() {
  applyReviews(st.db.list, await all('reviews'), st.db.who);
}

// после правки полки: перечитать только полку (каталог, стена, «Чем» берут её из st.db)
async function reloadShelf() {
  applyShelf(st.db.list, await all('shelf'), st.db.who);
}

// ---------------------------------------------------------------- маршруты
function route() {
  if (!st.db) return;
  const h = location.hash.replace(/^#/, '') || '/';
  const m = h.match(/^\/p\/([a-z0-9-]+)/);
  const logOf = h.match(/^\/log\/(p|proc|item|eq)\/([A-Za-z0-9-]+)\/?$/);   // 0.59: история одного средства; 0.61: и процедуры, пункта, инструмента
  const sect = logOf || /^\/log\/?$/.test(h) ? 'log' : /^\/ref(\/|$)/.test(h) ? 'ref' : /^\/group(\/|$)/.test(h) ? 'group' : /^\/practice(\/|$)/.test(h) ? 'practice' : /^\/buy(\/|$)/.test(h) ? 'buy' : /^\/eq(\/|$)/.test(h) ? 'eq' : h.startsWith('/help') ? 'help' : h.startsWith('/kb') ? 'kb' : h.startsWith('/members') ? 'members' : /^\/me\/?$/.test(h) ? 'me' : h.startsWith('/wall') ? 'wall' : h.startsWith('/proc') ? 'proc' : h.startsWith('/cars') ? 'cars'
    : h.startsWith('/shelf') ? 'shelf' : h.startsWith('/pick') ? 'pick' : h.startsWith('/jobs') ? 'jobs' : h.startsWith('/req') ? 'req'
    : h.startsWith('/sched') || h.startsWith('/items') ? 'sched'
    : h.startsWith('/cat') || m ? 'catalog' : 'home';
  const kbCard = h.match(/^\/kb\/([bsc])\/(\d+)\/?$/);                 // 0.40: карточка производителя / магазина / канала
  const kbSub = kbCard ? { b: '', s: 'shops', c: 'channels' }[kbCard[1]] : (h.match(/^\/kb\/(shops|channels|prices)/) || [])[1];
  markNav(logOf ? { p: 'catalog', proc: 'proc', item: 'sched', eq: 'eq' }[logOf[1]] : sect === 'kb' && kbSub ? 'kb-' + kbSub : sect);
  leaveWall();
  window.wwdcPrintName = null;
  document.body.classList.remove('jpmode');
  // Каждый переход — свой новый контейнер: запоздалая отрисовка прежнего раздела
  // (данные пришли после ухода) пишет в отцепленный элемент и экран не затирает.
  const $v = document.createElement('div');
  $view.replaceChildren($v);
  if (sect === 'home') return showHome();
  if (sect === 'members') return showMembers($v);
  if (sect === 'help') return showHelp($v, (h.match(/^\/help\/([a-z]+)/) || [])[1] || '');
  if (sect === 'kb') return showKb($v, kbSub || '', kbCard ? { k: kbCard[1], id: +kbCard[2] } : null);
  if (sect === 'log') return showLog($v, logOf && { k: logOf[1], key: /^(proc|item)$/.test(logOf[1]) ? logOf[2].toUpperCase() : logOf[2] });   // 0.58: журнал; 0.59, 0.61: и по одному предмету
  if (sect === 'ref') {                                             // 0.54: справочники
    const rf = h.match(/^\/ref(?:\/([a-z_]+)(?:\/(\d+))?)?\/?$/) || [];
    return showRefs($v, rf[1] || 'functions', rf[2] ? +rf[2] : null);
  }
  if (sect === 'me') { showProfile($v); mountMyList($v.querySelector('.mbpage') || $v); return; }
  if (sect === 'wall') return showWall();
  if (sect === 'shelf') { showShelf($v); const $eq = document.createElement('div'); $eq.className = 'shelfpage eqshelf'; $v.append($eq); return mountEqShelf($eq); }
  if (sect === 'buy') {                                             // 0.43: «Докупить» и заказы
    const bo = h.match(/^\/buy\/o\/(\d+)\/?$/);
    return bo ? showOrder($v, +bo[1]) : showBuy($v);
  }
  if (sect === 'group') {                                           // 0.45: общий заказ
    if (/^\/group\/new\/?$/.test(h)) return showGroupNew($v);
    const gc = h.match(/^\/group\/(\d+)\/?$/);
    return gc ? showGroupCard($v, +gc[1]) : showGroupList($v);
  }
  if (sect === 'practice') {                                        // 0.44: «Практика»
    const pn = h.match(/^\/practice\/new(?:\/([per])(\d+))?\/?$/);
    if (pn) return showPracticeEdit($v, null, pn[1] ? { k: pn[1], id: +pn[2] } : null);
    const pc = h.match(/^\/practice\/(\d+)(\/edit)?\/?$/);
    if (pc && pc[2]) return showPracticeEdit($v, +pc[1]);
    if (pc) return showPracticeCard($v, +pc[1]);
    return showPracticeList($v);
  }
  if (sect === 'eq') {                                              // 0.41: инструменты
    const ep = h.match(/^\/eq\/propose(?:\/(\d+))?\/?$/);
    if (ep) return showEqPropose($v, ep[1] ? +ep[1] : null);
    const ei = h.match(/^\/eq\/new\/(\d+)\/?$/);
    if (ei) return showEqIntake($v, +ei[1]);
    if (/^\/eq\/new\/?$/.test(h)) return showEqEdit($v, null);
    const ec = h.match(/^\/eq\/(\d+)(\/edit)?\/?$/);
    if (ec && ec[2]) return showEqEdit($v, +ec[1]);
    if (ec) return showEqCard($v, +ec[1]);
    return showEqList($v);
  }
  if (sect === 'pick') {
    const pp = h.match(/^\/pick(?:\/(\d+)(?:\/(\d+)(?:\/([A-Z]{1,5}))?)?)?\/?$/) || [];
    return showPick($v, st.db, pp[1] ? [+pp[1], pp[2] ? +pp[2] : null, pp[3] || null] : []);
  }
  if (sect === 'req') {
    const rm = h.match(/^\/req\/(new|\d+)(\/edit)?\/?$/);
    if (rm && rm[1] === 'new') return showReqEdit($v, null);
    if (rm && rm[2]) return showReqEdit($v, +rm[1]);
    if (rm) return showReqCard($v, +rm[1]);
    return showReqList($v);
  }
  if (sect === 'jobs') {
    if (/^\/jobs\/vif\/?$/.test(h)) return showVif($v);
    const pm = h.match(/^\/jobs\/(\d+)\/print\/?$/);
    if (pm) { document.body.classList.add('jpmode'); $view.classList.add('wide'); return showJobPrint($v, pm[1]); }
    const jm = h.match(/^\/jobs\/(?:new(?:\/(\d+))?|(\d+)(\/edit)?)\/?$/);
    if (jm && /^\/jobs\/new/.test(h)) return showJobEdit($v, null, jm[1] ? +jm[1] : null);
    if (jm && jm[3]) return showJobEdit($v, jm[2]);
    if (jm) return showJobCard($v, jm[2]);
    return showJobList($v);
  }
  if (sect === 'sched' && h.startsWith('/items')) {
    const ip = h.match(/^\/items\/propose(?:\/(\d+))?\/?$/);       // 0.39: предложить пункт (заявка)
    if (ip) return showItemPropose($v, ip[1] ? +ip[1] : null);
    const ii = h.match(/^\/items\/new\/(\d+)\/?$/);                 // 0.39: «Проверить и внести»
    if (ii) return showItemIntake($v, +ii[1]);
    const im = h.match(/^\/items(?:\/(new|[A-Za-z]{1,2}\d+))?(?:\/(spring|autumn))?\/?$/);
    if (im?.[1] === 'new') return showItemEdit($v, null, im[2] || '');
    if (im?.[1] && !['spring', 'autumn'].includes(im[1])) return showItemEdit($v, im[1].toUpperCase());
    return showItems($v, im?.[2] || (h.match(/^\/items\/(spring|autumn)/)?.[1]) || '');
  }
  if (sect === 'sched') {
    const sm = h.match(/^\/sched(?:\/(\d+))?(?:\/(spring|autumn))?(\/edit)?\/?$/);
    if (sm?.[1] && sm[3]) return showSchedEdit($v, +sm[1], sm[2] || '');
    return showSched($v, sm?.[1] ? +sm[1] : null, sm?.[2] || '');
  }
  if (sect === 'cars') {
    const cm = h.match(/^\/cars\/(new|\d+)(\/edit)?$/);
    if (cm && cm[1] === 'new') return showCarEdit($v, null);
    if (cm && cm[2]) return showCarEdit($v, cm[1]);
    if (cm) return showCarCard($v, cm[1]);
    return showCarList($v);
  }
  if (sect === 'proc') {
    const pp = h.match(/^\/proc\/propose(?:\/(\d+))?\/?$/);        // 0.39: предложить процедуру (заявка)
    if (pp) return showProcPropose($v, st.db.proc, pp[1] ? +pp[1] : null);
    const pi = h.match(/^\/proc\/new\/(\d+)\/?$/);                  // 0.39: «Проверить и внести»
    if (pi) return showProcIntake($v, st.db.proc, +pi[1]);
    const pc = h.match(/^\/proc\/([A-Za-z0-9]+)/);
    if (pc && pc[1] === 'all') return showProcAll($v, st.db.proc);
    if (pc && pc[1] === 'new') return showProcEdit($v, st.db.proc, null);
    if (pc && /\/edit$/.test(h)) return showProcEdit($v, st.db.proc, pc[1].toUpperCase());
    if (pc) return showProcCard($v, st.db.proc, pc[1].toUpperCase());
    return showProcList($v, st.db.proc);
  }
  if (/^\/cat\/new(\/\d+)?\/?$/.test(h)) return showProdEdit($v, null, +(h.match(/^\/cat\/new\/(\d+)/)?.[1] || 0) || null);
  if (/^\/cat\/propose(\/\d+)?\/?$/.test(h)) return showProdEdit($v, null, +(h.match(/^\/cat\/propose\/(\d+)/)?.[1] || 0) || null, 'propose');
  if (m && /^\/p\/[a-z0-9-]+\/edit\/?$/.test(h)) return showProdEdit($v, m[1]);
  if (m && /^\/p\/[a-z0-9-]+\/apps\/?$/.test(h)) return showAppsEdit($v, m[1]);
  if (m && /^\/p\/[a-z0-9-]+\/my\/?$/.test(h)) return showMyRatios($v, m[1]);
  if (m) return showCard(m[1]);
  showList();
}

// ---------------------------------------------------------------- шапка и «Главная» (0.34)
// Схема (20.12, пользователь): «Гараж» — всё моё, «База» — всё общее; 4 группы у всех ролей одинаковые,
// по роли меняется только содержимое (Участники — у владельца). Адреса разделов прежние.
// Новый раздел — строкой сюда: появится и в шапке, и на плитке.
const NAV = [
  { k: 'garage', t: 'Гараж', items: [['jobs', '#/jobs', 'Наряды'], ['cars', '#/cars', 'Машины'], ['sched', '#/sched', 'Регламент'],
    ['shelf', '#/shelf', 'Полка'], ['wall', '#/wall', 'Стена'], ['buy', '#/buy', 'Докупить']] },
  { k: 'base', t: 'База', items: [['catalog', '#/cat', 'Средства'], ['eq', '#/eq', 'Инструменты'], ['proc', '#/proc', 'Процедуры'], ['pick', '#/pick', 'Подбор']] },
  { k: 'kb', t: 'Знания', items: [['kb', '#/kb', 'Производители'], ['kb-shops', '#/kb/shops', 'Магазины'], ['kb-prices', '#/kb/prices', 'Цены'],
    ['kb-channels', '#/kb/channels', 'Каналы и сайты'], ['practice', '#/practice', 'Практика'], ['ref', '#/ref', 'Справочники', 'editor'], ['calc', '../calc/', 'Калькулятор ↗', 'ext']] },
  { k: 'club', t: 'Клуб', items: [['req', '#/req', 'Заявки'], ['group', '#/group', 'Общий заказ'], ['log', '#/log', 'Журнал', 'editor'], ['help', '#/help', 'Помощь'], ['members', '#/members', 'Участники', 'owner']] },
];
let navRole = '', navKey = '', reqN = null, grpN = null;   // grpN — сколько идёт сборов (0.45)
const $groups = document.getElementById('groups'), $sects = document.getElementById('sects');
const navItems = g => g.items.filter(i => i[3] === 'owner' ? navRole === 'владелец' : i[3] === 'editor' ? ['владелец', 'модератор'].includes(navRole) : true);
const itemLabel = i => i[0] === 'req' && reqN?.n ? `${t(i[2])} · ${reqN.n}` : i[0] === 'group' && grpN ? `${t(i[2])} · ${grpN}` : t(i[2]);
const clubN = () => (reqN?.n || 0) + (grpN || 0);
const groupLabel = g => g.k === 'club' && clubN() ? `${t(g.t)} · ${clubN()}` : t(g.t);
const itemLink = (i, cls = '') => `<a href="${esc(i[1])}"${i[3] === 'ext' ? ' target="_blank" rel="noopener"' : ''}${cls ? ` class="${cls}"` : ''}${i[0] === 'req' && reqN?.n ? ` title="${esc(reqTitle())}"` : i[0] === 'group' && grpN ? ` title="${esc(t('идёт сборов: {n}', { n: grpN }))}"` : ''}>${esc(itemLabel(i))}</a>`;
const reqTitle = () => [reqN?.pend ? t('на рассмотрении: {n}', { n: reqN.pend }) : '', reqN?.news ? t('новые решения по моим: {n}', { n: reqN.news }) : ''].filter(Boolean).join('; ');
// вкладка группы ведёт в раздел, где был последний раз (в этой вкладке браузера); иначе — в первый
function groupHref(g) {
  let h = ''; try { h = sessionStorage.getItem('wwdc.grp.' + g.k) || ''; } catch {}
  return navItems(g).some(i => i[1] === h) ? h : navItems(g)[0][1];
}
function markNav(key) {
  navKey = key;
  const g = NAV.find(x => x.items.some(i => i[0] === key));
  if (g) { const i = g.items.find(x => x[0] === key); try { sessionStorage.setItem('wwdc.grp.' + g.k, i[1]); } catch {} }
  $groups.innerHTML = NAV.map(x => `<a href="${esc(groupHref(x))}"${x === g ? ' class="on"' : ''}>${esc(groupLabel(x))}</a>`).join('');
  $sects.hidden = !g;
  $sects.innerHTML = g ? navItems(g).map(i => itemLink(i, i[0] === key ? 'on' : '')).join('') : '';
  // 0.43: на телефоне разделы листаются вбок — текущий (напр. «Докупить», последний) должен быть виден
  const on = $sects.querySelector('a.on');
  if (on && $sects.scrollWidth > $sects.clientWidth) $sects.scrollLeft = Math.max(0, on.offsetLeft + on.offsetWidth - $sects.clientWidth + 16);
}

// число у «Заявок» (и у «Клуба», и на плитке): у редакторов — на рассмотрении, у всех — новые решения по своим
function setReqBadge(c) {
  reqN = c || null;
  markNav(navKey);
  if (!location.hash.replace(/^#/, '').replace(/^\/$/, '')) showHome();     // на «Главной» — обновить плитку
}

// 0.45: число у «Общего заказа» — сколько идёт сборов (null — 35 не запущен)
function setGroupBadge(n) {
  grpN = n || null;
  markNav(navKey);
  if (!location.hash.replace(/^#/, '').replace(/^\/$/, '')) showHome();
}

// «Главная» — 4 плитки: название ведёт в группу, ниже разделы мелкими ссылками (один тап). Сводки нет.
function showHome() {
  const tiles = NAV.map(g => `<div class="tile">
      <a class="tt" href="${esc(groupHref(g))}">${esc(groupLabel(g))}</a>
      <div class="ts">${navItems(g).map(i => itemLink(i)).join('')}</div>
    </div>`).join('');
  $view.innerHTML = (isTempPassword() ? `<a class="cwarn tempwarn" href="#/me">${t('Пароль временный — нажмите здесь и смените на свой.')}</a>` : '')
    + `<div id="steps"></div><div id="news"></div><nav class="tiles" aria-label="${esc(t('Разделы'))}">${tiles}</nav>${versionLine()}`;
  mountFirstSteps(document.getElementById('steps'));
  mountNews(document.getElementById('news'));         // 0.63
}

// ---------------------------------------------------------------- список
function showList() {
  const f = st.filter, db = st.db;
  // 0.32: из «Знаний» (средств бренда) — поиск по бренду, прочие фильтры сброшены
  try { const q = sessionStorage.getItem('wwdc.catq'); if (q != null) { sessionStorage.removeItem('wwdc.catq'); Object.assign(f, { q, codes: [], shelf: false, gaps: false }); saveFilter(); } } catch {}
  // 0.27: «в работе» — у средства что-то «в процессе» или нет «Применения»; видят все
  for (const p of db.list) p.todo = productTodo(p);
  const nWip = db.list.filter(p => p.todo.length).length;
  $view.innerHTML = `
    <div class="tools">
      <input type="search" id="q" placeholder="${esc(t('Название, бренд, зона, материал'))}" value="${esc(f.q)}" autocomplete="off">
      <div class="codes" id="codes">
        ${db.usedCodes.map(c => `<button type="button" class="code${f.codes.includes(c) ? ' on' : ''}" data-c="${esc(c)}" title="${esc(rf(c, db.fn.get(c)?.name || ''))}">${esc(c)}</button>`).join('')}
        <button type="button" class="code toggle${f.shelf ? ' on' : ''}" id="shelf">${t('моя полка')}</button>
        <button type="button" class="code toggle${f.gaps ? ' on' : ''}" data-g="wip" title="${esc(t('что-то ещё «в процессе»: «Применение», меры безопасности, описание, способ применения, pH или ограничения'))}">${t('в работе · {n}', { n: nWip })}</button>
      </div>
      <div class="count"><span id="n"></span><span class="links"><button type="button" class="link" id="reset">${t('сбросить')}</button>${st.me.role === 'владелец' || st.me.role === 'модератор' ? `<a class="link" href="#/cat/new">${t('новое средство')}</a>` : `<a class="link" href="#/cat/propose">${t('предложить средство')}</a>`}</span></div>
    </div>
    <ul class="list" id="list"></ul>`;
  const q = document.getElementById('q');
  q.oninput = () => { f.q = q.value; saveFilter(); draw(); };
  document.getElementById('codes').onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.id === 'shelf') f.shelf = !f.shelf;
    else if (b.dataset.g) f.gaps = f.gaps ? '' : 'wip';      // «в работе»
    else { const c = b.dataset.c; f.codes = f.codes.includes(c) ? f.codes.filter(x => x !== c) : [...f.codes, c]; }
    b.classList.toggle('on'); saveFilter(); draw();
  };
  document.getElementById('reset').onclick = () => { st.filter = { q: '', codes: [], shelf: false, gaps: '' }; saveFilter(); showList(); };
  draw();

  function draw() {
    const words = norm(f.q).split(/\s+/).filter(Boolean);
    const rows = db.list.filter(p =>
      words.every(w => p.hay.includes(w)) &&
      f.codes.every(c => p.codes.includes(c)) &&           // все выбранные коды сразу
      (!f.shelf || p.onShelf) &&
      (!f.gaps || p.todo.length > 0));
    document.getElementById('n').textContent = t('{n} из {m}', { n: rows.length, m: db.list.length });
    document.getElementById('list').innerHTML = rows.length ? rows.map(p => `
      <li><a href="#/p/${esc(p.code)}">
        <div class="name">${esc(p.name)}${p.onShelf ? `<span class="tag mine">${t('на полке')}</span>` : ''}${p.discontinued ? `<span class="tag">${t('снято')}</span>` : ''}${p.archived_at ? `<span class="tag">${t('в архиве')}</span>` : ''}${p.todo.length ? `<span class="tag wip">${t('в работе')}</span>` : ''}</div>
        <div class="meta">${esc([p.form === 'Концентрат' ? t('концентрат') : 'RTU', phText(p) ? 'pH ' + phText(p) : '', p.maker_ratio].filter(Boolean).join(' · '))}</div>
        <div class="codes" style="margin:0">${p.codes.map(c => `<span class="code">${esc(c)}</span>`).join('')}</div>
        ${f.gaps ? todoLine(p.todo) : ''}
      </a></li>`).join('') : `<li class="empty">${t('Ничего не нашлось.')}</li>`;
  }
}


// ---------------------------------------------------------------- карточка
function targetText(r) {
  const tg = r.surface ? rsurf(r.surface.zone?.name, r.surface.material?.name) : r.material ? rm(r.material.name) : '';
  const bits = [];
  if (r.note) bits.push(txp(r, 'note'));            // 0.52
  if (r.max_strength && !(r.note || '').includes('1:' + r.max_strength)) bits.push(t('не крепче 1:{n}', { n: r.max_strength }));
  return tg ? (bits.length ? `${tg} — ${bits.join(', ')}` : tg) : bits.join(', ');
}

// 0.36: откуда сведения — источник, сверка с производителем, по чьей заявке
function originHtml(p) {
  const src = p.source?.trim();
  const isUrl = /^https?:\/\/\S+$/i.test(src || '');
  const srcHtml = src ? (isUrl ? `<a href="${esc(src)}" target="_blank" rel="noopener">${esc(src.replace(/^https?:\/\/(www\.)?/i, '').slice(0, 60))}</a>` : esc(src))
    : `<span class="state">${esc(fieldState(p, 'source') === 'na' ? naOf('source') : t('в процессе'))}</span>`;
  const chk = p.checked_at
    ? `${t('сверено с производителем {d}', { d: esc(ruDate(p.checked_at)) })}${p.checked_by ? ' · ' + esc(p.checked_by) : ''}${p.checked_url ? ` · <a href="${esc(p.checked_url)}" target="_blank" rel="noopener">${t('ссылка')}</a>` : ''}${p.changed_on && p.changed_on > p.checked_at ? ` · <b>${t('изменено после сверки')}</b>` : ''}`
    : t('с производителем не сверено');
  const by = p.request_id ? `${t('по заявке')} ${['владелец', 'модератор'].includes(st.me?.role) || p.proposed_by === st.user?.id ? `<a class="no-print" href="#/req/${p.request_id}">№ ${p.request_id}</a><span class="print-only">№ ${p.request_id}</span>` : '№ ' + p.request_id}${p.proposed_by ? ' · ' + esc(st.db.who.get(p.proposed_by) || '—') : ''}` : '';
  return `<div class="origin"><span>${t('Источник:')} ${srcHtml}</span><span>${chk}</span>${by ? `<span>${by}</span>` : ''}</div>`;
}

function showCard(code) {
  const p = st.db.byCode.get(code);
  if (!p) { $view.innerHTML = `<a class="back" href="#/cat">${t('← Средства')}</a><p>${t('Средства с кодом «{c}» нет.', { c: esc(code) })}</p>`; return; }
  const fn = st.db.fn;
  const no = p.restr.filter(r => r.kind === 'нельзя');
  const careful = p.restr.filter(r => r.kind === 'осторожно');

  // применение: по зонам; одинаковые строки разных материалов — в одну
  const zones = new Map();
  for (const a of p.apps) {
    const z = a.surface?.zone; const zk = z ? z.id : 0;
    if (!zones.has(zk)) zones.set(zk, { name: z?.name || '—', id: zk, rows: new Map() });
    const sharp = sharpOf(p, a);                      // 0.56
    const key = [a.function_code, a.role, a.strength ?? '', sharp.join(), ratioText(a), a.base ? ratioText(a.base) : '', a.start_hint, a.comment, a.start_hint_en, a.comment_en, myMark(a), expLine(a)].join('|');
    const rows = zones.get(zk).rows;
    if (!rows.has(key)) rows.set(key, { ...a, sharp, mats: [] });
    const m = a.surface?.material?.name; if (m && !rows.get(key).mats.includes(m)) rows.get(key).mats.push(m);
  }
  const zoneHtml = [...zones.values()].sort((a, b) => a.id - b.id).map(z => {
    const rows = [...z.rows.values()].sort((a, b) =>
      ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || byFn(a.function_code, b.function_code) || (a.strength || 1) - (b.strength || 1));
    const cls = [rows.some(a => a.start_hint) ? '' : 'no-start', rows.some(a => a.comment) ? '' : 'no-comment'].filter(Boolean).join(' ');
    return `<div class="zone">${esc(rz(z.name))}</div>
      <table class="apps${cls ? ' ' + cls : ''}"><thead><tr><th>${t('Функция')}</th><th>${t('Материал')}</th><th>${t('Роль')}</th><th>${t('Пропорция')}</th><th class="c-start">${t('Начинать с')}</th><th class="c-comment">${t('Комментарий')}</th></tr></thead><tbody>
      ${rows.map(a => `<tr class="role-${esc(a.role)}">
        <td><span class="code">${esc(a.function_code)}</span></td>
        <td>${esc(a.mats.map(rm).join(', '))}</td>
        <td>${esc(t(a.role))}${a.strength ? ' ' + strHtml(a.strength) : ''}</td>
        <td class="r">${a.base ? `<span class="my">${t('моя {r}', { r: esc(ratioText(a)) })}</span><span class="base">${t('база {r}', { r: esc(ratioText(a.base)) })}</span>` : esc(ratioText(a))}${sharpHtml(a.sharp)}${myMark(a) ? `<span class="xp mine">${esc(myMark(a))}</span>` : ''}${expLine(a) ? `<span class="xp no-print">${esc(expLine(a))}</span>` : ''}${a.start_hint ? `<span class="sub">${t('начинать с {s}', { s: txh(a, 'start_hint', esc, true) })}</span>` : ''}${a.comment ? `<span class="sub">${txh(a, 'comment', esc, true)}</span>` : ''}</td>
        <td class="c-start">${txh(a, 'start_hint', esc, true)}</td>
        <td class="c-comment">${txh(a, 'comment', esc, true)}</td></tr>`).join('')}
      </tbody></table>`;
  }).join('');

  // 0.27: поля с тремя состояниями — текст / «в процессе» / «не применимо» (gaps.js); видят все, и на бумаге
  const todo = productTodo(p);
  const stateText = k => fieldState(p, k) === 'na' ? naOf(k) : t('в процессе');
  const facts = [
    [t('Форма'), t(p.form)],
    [t('Пропорция производителя'), p.maker_ratio || (isRtu(p) ? '' : stateText('maker_ratio')), !p.maker_ratio],   // у RTU пустая — не показываем
    ['pH', phText(p) || stateText('ph'), !phText(p)],
    [t('Класс полироли'), p.codes.includes('POL') ? polText(p) : ''],   // 0.56
    [t('Код'), p.code],
  ].filter(([, v]) => v);
  const textSec = (k, h) => p[k]?.trim() ? `<h2>${t(h)}</h2><div class="text">${txh(p, k)}</div>`
    : `<h2>${t(h)}</h2><div class="text state">${esc(stateText(k))}</div>`;

  const groupHtml = p.group.length
    ? `<div class="muted" style="margin-top:10px">${t('Есть у:')} ${p.group.map(s => esc(s.who + (s.volume ? ` (${vol(s.volume)})` : ''))).join(', ')}</div>` : '';


  const msg = prodFlash();
  const canEdit = ['владелец', 'модератор'].includes(st.me?.role) && !p.archived_at;
  $view.innerHTML = `
    <a class="back" href="#/cat">${t('← Средства')}</a>
    ${msg ? `<div class="flash no-print">${msg}</div>` : ''}
    <article class="card">
      <div>${p.discontinued ? `<span class="badge">${t('снято с производства')}</span>` : ''}${p.archived_at ? `<span class="badge">${t('в архиве')}</span>` : ''}${todo.length && !p.archived_at ? `<span class="badge">${t('в работе')}</span>` : ''}</div>
      <h1>${esc(p.name)}</h1>
      ${p.maker ? `<p class="maker">${esc(p.maker)}</p>` : ''}
      <div class="fn">${p.codes.map(c => `<span class="code">${esc(c)}</span><span>${esc(rf(c, fn.get(c)?.name || ''))}</span>`).join('')}</div>
      <dl class="facts">${facts.map(([k, v, st]) => `<dt>${esc(k)}</dt><dd${st ? ' class="state"' : ''}>${esc(v)}</dd>`).join('')}</dl>
      ${no.length ? `<div class="no"><b>${t('Не на:')}</b> ${no.map(r => esc(targetText(r))).join('; ')}</div>` : ''}
      ${careful.map(r => `<div class="careful">${t('Осторожно:')} ${esc(targetText(r))}</div>`).join('')}
      ${p.restr.length ? '' : `<div class="rstate">${t('Ограничения:')} <span class="state">${esc(stateText('restrictions'))}</span></div>`}
      ${p.note ? `<p class="text">${txh(p, 'note')}</p>` : ''}
      ${todo.length && !p.archived_at ? todoHtml(todo, { links: canEdit, why: p.apps.length ? '' : '«Подбор», стена и чек-лист наряда покажут средство, когда будет внесено «Применение».' }) : ''}
      <div class="actions no-print"><button class="btn ghost" onclick="window.print()">${t('Печать A4')}</button>${cardActions(p)}</div>
      <div class="err no-print" id="p-err" style="margin-top:4px"></div>

      ${p.apps.length ? `<h2>${t('Применение')} <a class="h2link no-print" href="#/p/${esc(p.code)}/my">${t('мой опыт')}</a>${canEdit ? ` <a class="h2link no-print" href="#/p/${esc(p.code)}/apps">${t('править базу')}</a>` : ''}</h2>${zoneHtml}`
        : `<h2>${t('Применение')}${canEdit ? ` <a class="h2link no-print" href="#/p/${esc(p.code)}/apps">${t('добавить')}</a>` : ''}</h2><div class="text state">${t('в процессе')}</div>`}
      ${p.procs?.length ? `<h2>${t('Процедуры')}</h2><ul class="eq">${p.procs.map(x =>
        `<li><a href="#/proc/${esc(x.code)}">${esc(x.code)}</a> ${txh(x, 'name', esc, true)}${x.status === 'TBA' ? ' <span class="muted">· TBA</span>' : ''}</li>`).join('')}</ul>` : ''}
      <div class="no-print" id="practbox"></div>
      ${textSec('description', 'Описание')}
      ${textSec('usage', 'Способ применения')}
      ${textSec('safety', 'Меры безопасности')}
      ${originHtml(p)}

      <div class="no-print">
        <h2>${t('Где купить')} <a class="h2link" href="#/kb/prices">${t('все цены')}</a></h2><div id="pricebox"></div>
        <h2>${t('Моя полка')} <a class="h2link" href="#/shelf">${t('вся полка')}</a></h2><div id="shelfbox"></div>${groupHtml}
        <h2>${t('Отзывы')}</h2><div id="revbox"></div>
        ${['владелец', 'модератор'].includes(st.me?.role) ? `<p class="small" style="margin-top:28px"><a class="muted" id="p-hist" href="#/log/p/${esc(p.code)}">${t('История правок')}</a></p>` : ''}
      </div>
      <div class="printfoot">WWDC · ${esc(p.name)} · ${p.changed_on ? t('ред. {d}', { d: ruDate(p.changed_on) }) : t('напечатано {d}', { d: ruDate(new Date()) })}</div>
    </article>`;
  window.wwdcPrintName = wwdcPrintFile(p.code, p.changed_on);       // WWDC_<ред.>_koch-green-star
  mountShelfEditor(document.getElementById('shelfbox'), p);
  mountReviews(document.getElementById('revbox'), p);
  mountPrices(document.getElementById('pricebox'), p);
  mountPracticeRefs(document.getElementById('practbox'), 'product_id', p.id);   // 0.44
  bindCardActions(p, document.getElementById('p-err'));
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- стена
// Те же 4 листа A4, что на холсте 09.12, но собранные из базы: средства — с моей полки,
// пропорции — из «Применения», «Нельзя» — из ограничений. Правила сборки — wall.js.
const SHEET_W = 794;
let wallResize = null;

function leaveWall() {
  document.body.classList.remove('wallmode');
  $view.classList.remove('wide');
  document.getElementById('wallpage')?.remove();
  if (wallResize) { window.removeEventListener('resize', wallResize); wallResize = null; }
}

async function showWall() {
  document.body.classList.add('wallmode');
  $view.classList.add('wide');
  if (!document.getElementById('wallpage')) {
    const s = document.createElement('style'); s.id = 'wallpage';
    s.textContent = '@page { size: A4; margin: 0; }';      // лист сам держит поля
    document.head.appendChild(s);
  }
  const sheets = buildWall(st.db, { shelfOnly: !st.wallAll });
  const prodCount = sheets.reduce((n, s) => n + (s.items?.length || 0), 0);
  $view.innerHTML = `
    <div class="walltools no-print">
      <button class="btn" id="wprint" type="button">${t('Печать')}</button>
      <label class="check"><input type="checkbox" id="wall-all"${st.wallAll ? ' checked' : ''}> ${t('вся база, не только моя полка')}</label>
      <div class="hint">${prodCount ? (st.wallAll ? t('Средств с разбавлением: {n} · «Нельзя» — со всех средств базы.', { n: prodCount }) : t('Средств с разбавлением: {n} · «Нельзя» — со всех средств полки.', { n: prodCount })) + ' ' : ''}${t('Печать — масштаб 100 %, поля — «по умолчанию» (лист держит поля сам); один лист — «Страницы» в окне печати.')}</div>
    </div>
    <div class="sheets" id="sheets"></div>`;
  window.wwdcPrintName = wwdcPrintFile(st.wallAll ? t('Стена_вся-база') : t('Стена'));
  document.getElementById('wprint').onclick = () => window.print();
  document.getElementById('wall-all').onchange = ev => { st.wallAll = ev.target.checked; showWall(); };

  const $s = document.getElementById('sheets');
  if (!prodCount && !sheets.at(-1).no.length) {
    $s.innerHTML = `<p class="empty">${t('На полке нет средств с разбавлением. Поставить на полку — в карточке средства («Моя полка» › «На полку»), или включить «вся база».')}</p>`;
    return;
  }
  try { await document.fonts.ready; } catch {}
  layoutWall($s, sheets);
  wallResize = () => fitSheets($s);
  window.addEventListener('resize', wallResize);
  fitSheets($s);
}

function fitSheets($s) {
  const k = Math.min(1, ($s.clientWidth || SHEET_W) / SHEET_W);
  $s.querySelectorAll('.sheet').forEach(el => { el.style.zoom = k; });
}

// Раскладка: блоки кладутся в лист, пока влезают; не влез — новый лист «(продолжение)».
function layoutWall($s, sheets) {
  const pages = [];
  const newPage = (title, changed, cls = '') => {
    const box = document.createElement('div'); box.className = 'sheetbox';
    box.innerHTML = `<div class="sheet"><h1>${esc(title)}</h1><div class="body ${cls}"></div>
      <div class="foot"><span>${t('1:20 = 1 часть средства + 20 частей воды · объёмы — калькулятор')}</span><span class="pg"></span></div></div>`;
    $s.appendChild(box);
    const page = { body: box.querySelector('.body'), pg: box.querySelector('.pg'), changed };
    pages.push(page);
    return page;
  };
  const over = b => b.scrollHeight > b.clientHeight + 1;
  const place = (sheet, blocks, cls) => {
    // 1) всё на один лист; не влезло — шрифт мельче, но не меньше 20 px (85 %)
    let page = newPage(sheet.title, sheet.changed, cls);
    page.body.innerHTML = blocks.join('');
    for (const k of [1, 0.95, 0.9, 0.85]) {
      page.body.parentElement.style.setProperty('--k', k);
      if (!over(page.body)) return;
    }
    // 2) и так не влезло — обычный кегль и продолжение на следующем листе
    page.body.parentElement.style.setProperty('--k', 1);
    page.body.innerHTML = '';
    let first = true;
    for (const html of blocks) {
      page.body.insertAdjacentHTML('beforeend', html);
      if (over(page.body) && !first) {
        page.body.lastElementChild.remove();
        page = newPage(sheet.title + ' ' + t('(продолжение)'), sheet.changed, cls);
        page.body.insertAdjacentHTML('beforeend', html);
      }
      first = false;
    }
  };
  for (const s of sheets) {
    if (s.items) place(s, s.items.map(prodBlock));
    else place(s, [
      ...s.no.map(x => `<div class="ln"><span class="t">${esc(x.target)}</span> — ${esc(x.prods)}</div>`),
      ...s.careful.map(x => `<div class="ln"><span class="tc">${t('Осторожно')} · ${esc(x.target)}</span> — ${esc(x.text)}</div>`),
      `<div class="ln"><span class="t">${esc(s.always.split(' — ')[0])}</span> — ${esc(s.always.split(' — ')[1])}</div>`
    ], 'nolist');
  }
  const today = ruDate(new Date());
  pages.forEach((p, i) => {
    p.pg.textContent = `WWDC · ${t('стена')} ${i + 1}/${pages.length} · ${p.changed ? t('ред. {d}', { d: ruDate(p.changed) }) : t('печать {d}', { d: today })}`;
  });
}

function prodBlock(it) {
  return `<div class="prod">
    <div class="head"><span class="nm">${esc(it.name)}</span>
      <span class="fns">${it.codes.map(c => `<span class="fc" style="background:${FN_COLOR[c] || '#E2E2E2'}">${esc(c)}</span>`).join('')}</span></div>
    ${it.lines.map(l => `<div class="ln">${esc(l.label)}: <b>${esc(l.ratio)}</b></div>`).join('')}
  </div>`;
}
