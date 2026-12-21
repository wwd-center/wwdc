// WWDC · участники (members.js, 0.23; 0.37 — приглашение письмом). Участника заводит владелец прямо в
// приложении: почта, имя, роль и способ → серверная функция members-admin (Supabase Edge Function, секретный
// ключ только там); база сама делает его участником (триггер приглашений, 02 — раздел 7).
// Способы: ПИСЬМОМ (0.37, по умолчанию) — Supabase шлёт приглашение через свою SMTP (Gmail), ссылка открывает
// приложение с формой «Задайте пароль» (user_metadata.need_password, пока не задал); ВРЕМЕННЫЙ ПАРОЛЬ —
// запасной путь (спам, не та почта): адрес и пароль владелец пересылает мессенджером (готовый текст —
// «Скопировать»); временный помечен (user_metadata.temp_password) — «смените пароль», пока не сменит.
// #/members — только владелец: список (имя, роль, почта, входил ли, пароль временный), «править» (имя, роль —
// друг / модератор; прямо в members, права владельца уже в базе), «новый пароль», «удалить» (аккаунт и всё
// личное — каскадом; перед этим функция называет, что уйдёт). Невостребованные приглашения — «отменить».
// #/me — у всех: кто я, «Сменить пароль».
import { notify } from './notify.js';
import { t, lang, setLang, LANGS } from './i18n.js';   // 0.46: «Профиль» и язык; 0.50: «Участники», тексты для мессенджера — на языке владельца     // 0.36.1: пробное письмо владельцу
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const ruDate = d => d ? new Date(d).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const FN = 'members-admin';
const APP_URL = 'https://wwd-center.github.io/wwdc/app/';
const ROLE_ORD = { 'владелец': 0, 'модератор': 1, 'друг': 2 };
// срок ссылок из писем (приглашение, «Забыли пароль?») — Supabase › Authentication › Sign In / Providers ›
// Email › Email OTP expiration = 86400 (сутки; по умолчанию — час). Поменяли там — поменять и тут.
export const LINK_TEXT = 'сутки', LINK_MS = 24 * 3600e3;
const ruDT = d => d ? new Date(d).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

const ctx = { sb: null, me: null, user: null, go: h => { location.hash = h; }, onPassword: () => {} };
export function setMembersCtx(c) { Object.assign(ctx, c); }
let flash = null;          // {text, msg?} — после заведения / нового пароля: текст для мессенджера

// ---------------------------------------------------------------- несохранённое
let dirty = () => false;
const isDirty = () => { try { return dirty(); } catch { return false; } };
export function membersCanLeave() {
  if (!isDirty()) return true;
  if (!confirm(t('Форма не сохранена. Уйти?'))) return false;
  dirty = () => false;
  return true;
}

// ---------------------------------------------------------------- пароль и текст для мессенджера
// 10 знаков без похожих (0/O, 1/l/I): читается с экрана и диктуется
export function genPassword() {
  const A = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const r = crypto.getRandomValues(new Uint32Array(10));
  let p = [...r].map(x => A[x % A.length]).join('');
  if (!/\d/.test(p)) p = p.slice(0, 9) + '7';     // хоть одна цифра
  return p;
}
export function messengerText(email, pw, fresh) {
  return [
    fresh ? t('Привет! Это WWDC — наш справочник по автохимии, регламентам и нарядам.') : t('Новый пароль для WWDC.'),
    t('Адрес: {u}', { u: APP_URL }),
    t('Почта: {e}', { e: email }),
    t('Пароль (временный): {p}', { p: pw }),
    t('После входа смените пароль: имя вверху справа (на телефоне — рядом с «Выйти») › «Сменить пароль».'),
    fresh ? t('На телефоне удобно поставить как приложение: Chrome › меню ⋮ › «Установить приложение».') : '',
  ].filter(Boolean).join('\n');
}
// 0.37: к письму-приглашению — предупредить мессенджером (пароля в тексте нет)
export function inviteText(email, again) {
  return [
    again ? t('Прислал приглашение в WWDC ещё раз.') : t('Привет! Это WWDC — наш справочник по автохимии, регламентам и нарядам.'),
    t('На {e} ушло письмо-приглашение — на английском, тема «You have been invited». Нет во «Входящих» — загляни в «Спам» и пометь «не спам».', { e: email }),
    t('В письме ссылка «Accept the invite»: откроется WWDC, там задашь себе пароль. Ссылка действует {link} и срабатывает один раз.', { link: t(LINK_TEXT) }),
    t('Адрес приложения на потом: {u}', { u: APP_URL }),
    again ? '' : t('На телефоне удобно поставить как приложение: Chrome › меню ⋮ › «Установить приложение».'),
  ].filter(Boolean).join('\n');
}

// ---------------------------------------------------------------- вызов серверной функции
async function call(action, body = {}) {
  let res;
  try { res = await ctx.sb.functions.invoke(FN, { body: { action, ...body } }); }
  catch (e) { return { error: t('Функция не ответила: {e}', { e: e?.message || e }), missing: true }; }
  if (!res.error) return res.data || {};
  const e = res.error, st = e.context?.status;
  let msg = '';
  try { msg = (await e.context.json())?.error || ''; } catch {}
  if (st === 404) return { error: t('Серверной функции {f} нет — её нужно один раз создать в панели Supabase.', { f: FN }), missing: true };
  if (!st) return { error: t('Серверная функция {f} не отвечает (не создана или выключена проверка?).', { f: FN }), missing: true };
  if (/Неизвестное действие: (invite|reinvite)/.test(msg))
    return { error: t('Серверная функция {f} старая — письмом не умеет. Замените её текст на «members-admin.ts» 0.37 (Edge Functions › {f} › Code › Deploy). Временным паролем — можно и так.', { f: FN }) };
  return { error: msg || t('Сбой функции ({s})', { s: st }) };
}

async function copy(text, $btn) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch {}
  if (!ok) {
    const ta = document.getElementById('mb-msg');
    if (ta) { ta.select(); try { ok = document.execCommand('copy'); } catch {} }
  }
  if ($btn) { const was = $btn.textContent; $btn.textContent = ok ? t('Скопировано') : t('Выделите и скопируйте сами'); setTimeout(() => { $btn.textContent = was; }, 2000); }
}

// ---------------------------------------------------------------- список (#/members)
export async function showMembers($view) {
  dirty = () => false;
  if (ctx.me?.role !== 'владелец') {
    $view.innerHTML = `<div class="card"><h1>${t('Участники')}</h1><p class="muted">${t('Участников заводит владелец.')}</p></div>`;
    return;
  }
  $view.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  let mem, inv, users = null, fnErr = '';
  try {
    const [m, i] = await Promise.all([
      ctx.sb.from('members').select('user_id, role, display_name, joined_at'),
      ctx.sb.from('invitations').select('*').order('created_at', { ascending: false }),
    ]);
    if (m.error) throw m.error;
    if (i.error) throw i.error;
    mem = m.data; inv = i.data;
  } catch (e) { $view.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
  const r = await call('list');
  if (r.error) fnErr = r.error; else users = new Map(r.users.map(u => [u.id, u]));
  // почта: из аккаунта (функция) или из принятого приглашения
  const mail = new Map(inv.filter(x => x.accepted_user).map(x => [x.accepted_user, x.email]));
  mem.sort((a, b) => ROLE_ORD[a.role] - ROLE_ORD[b.role] || a.display_name.localeCompare(b.display_name, 'ru'));
  const open = inv.filter(x => !x.accepted_at);
  const f = flash; flash = null;

  const row = m => {
    const u = users?.get(m.user_id), self = m.user_id === ctx.user.id;
    const email = u?.email || mail.get(m.user_id) || '';
    const st = u ? status(u) : null, seen = st ? st.text : '';
    return `<li class="mbrow" data-id="${esc(m.user_id)}">
      <div class="name">${esc(m.display_name)} <span class="muted">· ${esc(t(m.role))}${self ? ' · ' + t('это вы') : ''}</span></div>
      <div class="meta">${esc(email)}${email ? ' · ' : ''}${t('с {d}', { d: ruDate(m.joined_at) })}${seen ? ' · ' + seen : ''}${u?.temp ? ' · ' + t('пароль временный') : ''}</div>
      ${self ? '' : `<div class="actions mbact">
        ${st?.re ? `<button type="button" class="btn small" data-a="re">${t('Прислать ещё раз')}</button>` : ''}
        <button type="button" class="btn ghost small" data-a="edit">${t('Править')}</button>
        <button type="button" class="btn ghost small" data-a="pw"${users ? '' : ' disabled'}>${t('Новый пароль')}</button>
        <button type="button" class="btn ghost small danger" data-a="del"${users ? '' : ' disabled'}>${t('Удалить')}</button>
      </div>`}
      <div class="mbedit"></div></li>`;
  };

  $view.innerHTML = `<div class="card mbpage">
    <h1>${t('Участники')} · ${mem.length}</h1>
    <p class="muted">${t('Новый участник: почта, имя, роль. Письмом — придёт ссылка, пароль он задаст сам. Не дошло письмо (спам, не та почта) — заведите с временным паролем и перешлите сами. Машины, регламент и полку участник заводит себе сам.')}</p>
    ${fnErr ? `<div class="cwarn mbwarn">${esc(fnErr)} ${t('Пока работают список, имя и роль; завести, новый пароль и удалить — после создания функции.')}</div>` : ''}
    ${f ? doneHtml(f) : ''}
    <div class="actions"><button type="button" class="btn small" id="mb-new"${users ? '' : ' disabled'}>${t('Новый участник')}</button></div>
    <div id="mb-form"></div>
    <ul class="list mbl">${mem.map(row).join('')}</ul>
    ${open.length ? `<h2>${t('Приглашения без аккаунта')} · ${open.length}</h2>
      <p class="muted small">${t('Остались с прежних времён: адрес вписан, а аккаунта нет. Заведите человека заново («Новый участник») или отмените.')}</p>
      <ul class="list">${open.map(x => `<li class="mbrow"><div class="name">${esc(x.display_name)} <span class="muted">· ${esc(t(x.role))}</span></div>
        <div class="meta">${esc(x.email)} · ${t('вписано {d}', { d: ruDate(x.created_at) })}</div>
        <div class="actions mbact"><button type="button" class="btn ghost small" data-inv="${x.id}">${t('Отменить')}</button></div></li>`).join('')}</ul>` : ''}
    <div class="err" id="mb-err"></div>
  </div>`;

  const $ = i => document.getElementById(i);
  const err = s => { $('mb-err').textContent = s || ''; };
  if ($('mb-copy')) $('mb-copy').onclick = () => copy($('mb-msg').value, $('mb-copy'));
  $('mb-new').onclick = () => newForm($('mb-form'), mem, err, () => showMembers($view));

  $view.querySelectorAll('.mbrow[data-id]').forEach($li => {
    const id = $li.dataset.id, m = mem.find(x => x.user_id === id);
    const u = users?.get(id), email = u?.email || mail.get(id) || '';
    const $b = a => $li.querySelector(`[data-a="${a}"]`);
    if (!$b('edit')) return;
    $b('edit').onclick = () => editForm($li.querySelector('.mbedit'), m, err, () => showMembers($view));
    if ($b('re')) $b('re').onclick = async () => {
      if (!confirm(t('Прислать {n} письмо-приглашение ещё раз на {e}? Прежняя ссылка перестанет действовать.', { n: m.display_name, e: email }))) return;
      $b('re').disabled = true; $b('re').textContent = t('Отправляю…'); err('');
      const r = await call('reinvite', { user_id: id, redirect: APP_URL });
      if (r.error) { $b('re').disabled = false; $b('re').textContent = t('Прислать ещё раз'); return err(r.error); }
      flash = { text: t('{n}: письмо ушло ещё раз на {e}. Можно предупредить мессенджером:', { n: m.display_name, e: r.email || email }), msg: inviteText(r.email || email, true), invite: true };
      showMembers($view);
    };
    $b('pw').onclick = async () => {
      if (!email) return err(t('Почта не известна — функция не ответила.'));
      if (!confirm(t('Задать {n} новый временный пароль? Старый перестанет работать.', { n: m.display_name }))) return;
      const pw = genPassword();
      $b('pw').disabled = true; err('');
      const r = await call('password', { user_id: id, password: pw });
      if (r.error) { $b('pw').disabled = false; return err(r.error); }
      flash = { text: t('{n}: новый пароль задан. Отправьте ему:', { n: m.display_name }), msg: messengerText(email, pw, !u?.last_sign_in_at || u?.need_pw) };
      showMembers($view);
    };
    $b('del').onclick = async () => {
      err('');
      const p = await call('preview', { user_id: id });
      if (p.error) return err(p.error);
      const c = p.counts, parts = [['машин', c.cars], ['нарядов', c.jobs], ['строк полки', c.shelf], ['отзывов', c.reviews], ['заявок', c.requests]]
        .filter(([, n]) => n).map(([w, n]) => `${t(w)}: ${n}`);
      const typed = prompt(t('Удалить {n} ({e}) совсем?', { n: m.display_name, e: email }) + '\n' +
        t('Уйдёт аккаунт и всё личное: {p}; регламент, отсчёты и настройки тоже. Вернуть нельзя.', { p: parts.length ? parts.join(', ') : t('личного пока нет') }) + '\n\n' +
        t('Чтобы подтвердить, впишите имя: {n}', { n: m.display_name }));
      if (typed === null) return;
      if (typed.trim() !== m.display_name) return err(t('Имя не совпало — ничего не удалено.'));
      $b('del').disabled = true;
      const r = await call('delete', { user_id: id });
      if (r.error) { $b('del').disabled = false; return err(r.error); }
      flash = { text: t('{n} удалён(а).', { n: m.display_name }) };
      showMembers($view);
    };
  });
  $view.querySelectorAll('[data-inv]').forEach(b => b.onclick = async () => {
    if (!confirm(t('Отменить приглашение?'))) return;
    const { error } = await ctx.sb.from('invitations').delete().eq('id', +b.dataset.inv);
    if (error) return err(t('Не отменилось: {e}', { e: error.message }));
    showMembers($view);
  });
  window.scrollTo(0, 0);
}

// статус аккаунта в строке участника (u — из list функции)
function status(u) {
  if (u.need_pw && !u.confirmed) {
    const at = u.invited_at || u.created_at, old = at && Date.now() - new Date(at) > LINK_MS;
    return { re: true, text: t('<b>приглашён письмом {d}</b>, ссылку ещё не открывал', { d: ruDT(at) }) + (old ? t(' — ссылка, скорее всего, устарела') : '') };
  }
  if (u.need_pw) return { text: t('<b>ссылку открыл, пароль ещё не задал</b> (при следующем входе по ссылке или «Забыли пароль?» — задаст)') };
  return { text: u.last_sign_in_at ? t('входил {d}', { d: ruDate(u.last_sign_in_at) }) : t('<b>ещё не входил</b>') };
}

const doneHtml = f => `<div class="okmsg mbdone">${esc(f.text)}${f.msg ? `
    <textarea id="mb-msg" class="mbmsg" rows="7" readonly>${esc(f.msg)}</textarea>
    <div class="actions"><button type="button" class="btn small" id="mb-copy">${t('Скопировать')}</button></div>
    <div class="hint">${f.invite ? t('Пароля в тексте нет — его человек задаст сам. Письмо не пришло и в «Спаме» нет — «Прислать ещё раз» или «Новый пароль» (временный, переслать самому).')
      : t('Пароль больше нигде не показывается — скопируйте сейчас. Потерялся — «Новый пароль».')}</div>` : ''}</div>`;

// ---------------------------------------------------------------- новый участник
function newForm($box, mem, err, reload) {
  if ($box.innerHTML) { $box.innerHTML = ''; dirty = () => false; return; }
  $box.innerHTML = `<form class="pedit cform" id="mb-nf" autocomplete="off">
    <label for="mb-email">${t('Почта')} <span class="muted">${t('— ею он будет входить')}</span></label>
    <input type="text" id="mb-email" inputmode="email" autocapitalize="off" spellcheck="false" placeholder="${esc(t('имя@gmail.com'))}">
    <div class="two">
      <div><label for="mb-name">${t('Имя')} <span class="muted">${t('— так его видит группа')}</span></label><input type="text" id="mb-name" maxlength="60" placeholder="${esc(t('напр. Петя'))}"></div>
      <div><label for="mb-role">${t('Роль')}</label><select id="mb-role">${['друг', 'модератор'].map(x => `<option value="${x}">${t(x)}</option>`).join('')}</select></div>
    </div>
    <div class="hint">${t('Друг — смотрит базу, своя полка, машины, наряды, отзывы, заявки. Модератор — ещё и правит общую базу (не удаляет и не приглашает).')}</div>
    <label>${t('Как')}</label>
    <label class="check"><input type="radio" name="mb-how" value="mail" checked> ${t('письмом')} <span class="muted">${t('— придёт ссылка (на английском), пароль задаст сам; ссылка действует {link}', { link: t(LINK_TEXT) })}</span></label>
    <label class="check"><input type="radio" name="mb-how" value="pw"> ${t('временный пароль')} <span class="muted">${t('— переслать самому мессенджером')}</span></label>
    <div id="mb-pwbox" hidden>
      <label for="mb-pw">${t('Временный пароль')}</label>
      <div class="mbpw"><input type="text" id="mb-pw" value="${esc(genPassword())}" autocapitalize="off" spellcheck="false">
        <button type="button" class="link" id="mb-gen">${t('другой')}</button></div>
    </div>
    <div class="actions"><button class="btn small" type="submit" id="mb-save">${t('Пригласить письмом')}</button>
      <button type="button" class="btn ghost small" id="mb-cancel">${t('Отмена')}</button></div>
  </form>`;
  const $ = i => document.getElementById(i);
  dirty = () => !!($('mb-email').value.trim() || $('mb-name').value.trim());
  $('mb-email').focus();
  $('mb-gen').onclick = () => { $('mb-pw').value = genPassword(); };
  const how = () => $box.querySelector('input[name=mb-how]:checked').value;
  const label = () => how() === 'mail' ? t('Пригласить письмом') : t('Завести');
  $box.querySelectorAll('input[name=mb-how]').forEach(r => r.onchange = () => {
    $('mb-pwbox').hidden = how() === 'mail'; $('mb-save').textContent = label();
  });
  $('mb-cancel').onclick = () => { dirty = () => false; $box.innerHTML = ''; err(''); };
  $('mb-nf').onsubmit = async ev => {
    ev.preventDefault();
    const email = $('mb-email').value.trim().toLowerCase(), name = $('mb-name').value.trim(),
      role = $('mb-role').value, pw = $('mb-pw').value.trim();
    const mail = how() === 'mail';
    const e = !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? t('Почта — целиком, вида имя@домен.')
      : !name ? t('Впишите имя.')
      : mem.some(m => m.display_name.toLowerCase() === name.toLowerCase()) ? t('Такое имя уже есть — сделайте различимым (Петя К.).')
      : mail ? ''
      : pw.length < 8 ? t('Пароль — не короче 8 знаков.') : /\s/.test(pw) ? t('В пароле не должно быть пробелов.') : '';
    if (e) return err(e);
    err('');
    const $b = $('mb-save'); $b.disabled = true; $b.textContent = mail ? t('Отправляю…') : t('Завожу…');
    if (mail) {
      const r = await call('invite', { email, name, role, redirect: APP_URL });
      if (r.error) { $b.disabled = false; $b.textContent = label(); return err(r.error); }
      dirty = () => false;
      flash = { text: t('{n} — {r}: письмо-приглашение ушло на {e}. Можно предупредить мессенджером:', { n: name, r: t(role), e: email }), msg: inviteText(email, false), invite: true };
      return reload();
    }
    const r = await call('create', { email, name, role, password: pw });
    if (r.error) { $b.disabled = false; $b.textContent = label(); return err(r.error); }
    dirty = () => false;
    flash = { text: t('{n} — {r}, заведён(а){x}. Отправьте ему:', { n: name, r: t(role), x: r.existed ? t(' (аккаунт на этот адрес уже был — пароль задан новый)') : '' }),
      msg: messengerText(email, pw, true) };
    reload();
  };
}

// ---------------------------------------------------------------- править: имя и роль (прямо в members)
function editForm($box, m, err, reload) {
  if ($box.innerHTML) { $box.innerHTML = ''; dirty = () => false; return; }
  $box.innerHTML = `<form class="pedit cform" autocomplete="off">
    <div class="two">
      <div><label>${t('Имя')}</label><input type="text" name="n" maxlength="60" value="${esc(m.display_name)}"></div>
      <div><label>${t('Роль')}</label><select name="r">${['друг', 'модератор'].map(x => `<option value="${x}"${x === m.role ? ' selected' : ''}>${t(x)}</option>`).join('')}</select></div>
    </div>
    <div class="actions"><button class="btn small" type="submit">${t('Сохранить')}</button>
      <button type="button" class="btn ghost small" data-x>${t('Отмена')}</button></div></form>`;
  const $f = $box.querySelector('form');
  dirty = () => $f.n.value.trim() !== m.display_name || $f.r.value !== m.role;
  $f.querySelector('[data-x]').onclick = () => { dirty = () => false; $box.innerHTML = ''; };
  $f.onsubmit = async ev => {
    ev.preventDefault();
    const n = $f.n.value.trim(), r = $f.r.value;
    if (!n) return err(t('Имя не может быть пустым.'));
    if (!dirty()) { $box.innerHTML = ''; return; }
    const { data, error } = await ctx.sb.from('members').update({ display_name: n, role: r }).eq('user_id', m.user_id).select();
    if (error || !data?.length) return err(t('Не сохранилось: {e}', { e: error?.message || t('нет прав') }));
    dirty = () => false;
    reload();
  };
}

// ---------------------------------------------------------------- профиль (#/me)
export function isTempPassword() { return !!ctx.user?.user_metadata?.temp_password; }
// 0.37: приглашён письмом, пароля ещё нет — сначала «Задайте пароль»
export const needsPassword = u => !!u?.user_metadata?.need_password;

// 0.36: письма WWDC (заявки, решения, новые участники) — галочка; member_settings.email_notify (26_entry.sql)
async function mountMail(el) {
  const { data, error } = await ctx.sb.from('member_settings').select('email_notify').eq('owner_id', ctx.me.user_id).maybeSingle();
  if (!el.isConnected) return;
  if (error || !data || !('email_notify' in data)) { el.innerHTML = ''; return; }
  el.innerHTML = `<h2>${t('Письма')}</h2>
    <label class="check"><input type="checkbox" id="mb-mailon"${data.email_notify ? ' checked' : ''}> ${t('Получать письма WWDC')} <span class="muted">${t('— на {email}', { email: esc(ctx.user.email) })}</span></label>
    <div class="hint">${['владелец', 'модератор'].includes(ctx.me.role) ? t('Новые заявки; ') : ''}${t('решения по вашим заявкам; новые участники группы.')}</div>
    ${ctx.me.role === 'владелец' ? `<div class="actions"><button type="button" class="btn ghost small" id="mb-test">${t('Пробное письмо себе')}</button></div>
      <div class="hint">${t('Проверка функции notify и её секретов (SMTP_USER, SMTP_PASS): письмо придёт на {email}, может — в «Спам».', { email: esc(ctx.user.email) })}</div>` : ''}
    <div class="muted small" id="mb-mailmsg"></div>`;
  const tb = el.querySelector('#mb-test');
  if (tb) tb.onclick = async () => {
    tb.disabled = true; tb.textContent = t('Отправляю…');
    const n = await notify(ctx.sb, 'test');
    tb.disabled = false; tb.textContent = t('Пробное письмо себе');
    el.querySelector('#mb-mailmsg').innerHTML = n.ok && n.sent
      ? t('Письмо ушло — проверьте почту (и «Спам»).') : `<span class="cwarn">${esc(n.msg || t('Письмо не ушло.'))}</span>`;
  };
  const cb = el.querySelector('#mb-mailon'), msg = el.querySelector('#mb-mailmsg');
  cb.onchange = async () => {
    cb.disabled = true; msg.textContent = '';
    const { data: d, error: e } = await ctx.sb.from('member_settings').update({ email_notify: cb.checked }).eq('owner_id', ctx.me.user_id).select('email_notify');
    cb.disabled = false;
    if (e || !d?.length) { cb.checked = !cb.checked; msg.textContent = t('Не сохранилось: {e}', { e: e?.message || t('нет строки настроек') }); return; }
    msg.textContent = cb.checked ? t('Письма включены.') : t('Письма выключены.');
  };
}

// 0.46: язык интерфейса — member_settings.lang (36_lang.sql), следует за человеком на всех устройствах.
// Нет столбца (36 не запущен) — язык всё равно меняется, но только на этом устройстве, и об этом сказано.
// Перерисовку (шапка, эта страница) делает app.js — ctx.onLang. В заголовке — слово и на другом языке: потерявшийся найдёт.
let langNote = '';
function mountLang(el) {
  el.innerHTML = `<h2>${t('Язык')} <span class="muted">· ${lang() === 'en' ? 'Язык' : 'Language'}</span></h2>
    <div class="langpick">${LANGS.map(([k, n]) => `<label class="check"><input type="radio" name="mb-lang" value="${k}"${k === lang() ? ' checked' : ''}> ${n}</label>`).join('')}</div>
    ${lang() === 'en' ? `<div class="hint">${t('Переведено пока не всё: где перевода нет — по-русски.')}</div>` : ''}
    <div class="muted small" id="mb-langmsg">${langNote}</div>`;
  langNote = '';
  el.querySelectorAll('input[name=mb-lang]').forEach(r => r.onchange = async () => {
    const l = r.value;
    el.querySelectorAll('input').forEach(i => { i.disabled = true; });
    const { data, error } = await ctx.sb.from('member_settings').update({ lang: l }).eq('owner_id', ctx.me.user_id).select('lang');
    setLang(l);                                       // до перерисовки: подсказка ниже — уже на новом языке
    if (error && /lang|column|schema cache|PGRST204/i.test(error.message + ' ' + (error.code || ''))) langNote = `<span class="cwarn">${t('Язык пока не сохраняется в базе — действует на этом устройстве. Владельцу — запустить 36_lang.sql.')}</span>`;
    else if (error || !data?.length) langNote = `<span class="cwarn">${esc(t('Не сохранилось: {e}', { e: error?.message || t('нет строки настроек') }))}</span>`;
    ctx.onLang ? ctx.onLang(l) : showProfile(document.getElementById('view'));
  });
}

export function showProfile($view) {
  dirty = () => false;
  const temp = isTempPassword();
  $view.innerHTML = `<div class="card mbpage">
    <h1>${esc(ctx.me.display_name)}</h1>
    <p class="muted">${esc(t(ctx.me.role))} · ${esc(ctx.user.email)}</p>
    ${temp ? `<div class="cwarn mbwarn">${t('Пароль временный — его знает тот, кто вас заводил. Смените на свой.')}</div>` : ''}
    <form class="pedit" id="mb-nf" autocomplete="off">
      <h2>${t('Имя в группе')}</h2>
      <label for="mb-n">${t('Так вас видят остальные — в отзывах, опыте, ценах, заявках. Можно ник.')}</label>
      <input type="text" id="mb-n" maxlength="30" value="${esc(ctx.me.display_name)}">
      <div class="actions"><button class="btn small" type="submit" id="mb-ns">${t('Сохранить имя')}</button></div>
      <div class="err" id="mb-nerr"></div>
    </form>
    <form class="pedit" id="mb-pf" autocomplete="on">
      <h2>${t('Сменить пароль')}</h2>
      <input type="text" name="username" autocomplete="username" value="${esc(ctx.user.email)}" hidden>
      <label for="mb-p1">${t('Новый пароль')} <span class="muted">${t('— не короче 8 знаков')}</span></label>
      <input type="password" id="mb-p1" autocomplete="new-password">
      <label for="mb-p2">${t('Ещё раз')}</label>
      <input type="password" id="mb-p2" autocomplete="new-password">
      <div class="actions"><button class="btn small" type="submit" id="mb-ps">${t('Сменить пароль')}</button></div>
      <div class="err" id="mb-perr"></div>
    </form>
    <div id="mb-lang" class="pedit"></div>
    <div id="mb-mail"></div>
    <p class="muted small" style="margin-top:28px">${t('Забыли пароль — на экране входа «Забыли пароль?» (придёт письмо) или попросите владельца задать временный.')}</p>
  </div>`;
  const $ = i => document.getElementById(i);
  const nameNow = () => $('mb-n').value.trim().replace(/\s+/g, ' ');
  dirty = () => !!$('mb-p1').value || nameNow() !== ctx.me.display_name;
  mountLang($('mb-lang'));
  mountMail($('mb-mail'));
  // 0.38: своё имя (ник) — функция базы set_my_name (27_my_name.sql); правила имени держит база
  $('mb-nf').onsubmit = async ev => {
    ev.preventDefault();
    const n = nameNow(), $e = $('mb-nerr'), $b = $('mb-ns');
    if (n === ctx.me.display_name) { $e.textContent = t('Имя то же самое.'); return; }
    $b.disabled = true; $b.textContent = t('Сохраняю…'); $e.textContent = '';
    const { data, error } = await ctx.sb.rpc('set_my_name', { p_name: n });
    $b.disabled = false; $b.textContent = t('Сохранить имя');
    if (error) {
      $e.textContent = /set_my_name|schema cache|PGRST202|does not exist/i.test(error.message + ' ' + (error.code || ''))
        ? t('Своё имя пока не сохраняется: владельцу — запустить 27_my_name.sql.') : error.message;
      return;
    }
    ctx.me.display_name = data || n;
    $('mb-n').value = ctx.me.display_name;
    $view.querySelector('h1').textContent = ctx.me.display_name;
    ctx.onName?.(ctx.me.display_name);
    $e.innerHTML = `<span class="muted">${t('Имя сохранено.')}</span>`;
  };
  $('mb-pf').onsubmit = async ev => {
    ev.preventDefault();
    const p1 = $('mb-p1').value, p2 = $('mb-p2').value;
    const e = p1.length < 8 ? t('Не короче 8 знаков.') : p1.length > 72 ? t('Не длиннее 72 знаков.')
      : /\s/.test(p1) ? t('Без пробелов.') : p1 !== p2 ? t('Пароли не совпадают.') : '';
    if (e) { $('mb-perr').textContent = e; return; }
    const $b = $('mb-ps'); $b.disabled = true; $b.textContent = t('Меняю…'); $('mb-perr').textContent = '';
    const { data, error } = await ctx.sb.auth.updateUser({ password: p1, data: { temp_password: false, need_password: false } });
    if (error) {
      $b.disabled = false; $b.textContent = t('Сменить пароль');
      $('mb-perr').textContent = /different|same/i.test(error.message) ? t('Новый пароль совпадает со старым.')
        : /weak|short|characters/i.test(error.message) ? t('Пароль слишком простой: {e}', { e: error.message })
        : /reauth/i.test(error.message) ? t('Supabase просит войти заново: выйдите, войдите и смените ещё раз.')
        : t('Не сменился: {e}', { e: error.message });
      return;
    }
    dirty = () => false;
    if (data?.user) ctx.user = data.user;
    ctx.onPassword(data?.user);
    $view.querySelector('#mb-pf').outerHTML = `<div class="okmsg">${t('Пароль сменён. В следующий раз входите с новым.')}</div>`;
    $view.querySelector('.mbwarn')?.remove();
  };
  window.scrollTo(0, 0);
}
