// WWDC · полка (shelf.js, 0.12): своя полка — правка в карточке средства и экран «Полка» (#/shelf).
// Своё: каждый видит и правит только свою полку (RLS «только сам»); строки с «показывать группе»
// видны остальным участникам только для чтения («Есть у: …» в карточке средства).
// Таблица shelf: средство, объём (текст), кол-во, статус, заканчивается, показывать группе, заметка;
// одна строка на средство и объём (unique owner + product + volume).
// Решено 18.12: у новой строки «показывать группе» включено (пользователь); объём — выбор из списка + «другое»;
// удалить строку — для ошибок; кончилось — статусом «закончилось» (строка остаётся, видно, что было).
// «На полке» (фильтр каталога, стена, «Чем» в процедурах) = статус «в наличии» и кол-во > 0 — как было.
// 0.43: на «Полке» — «−1» (одна упаковка пустая: 2 → 1, последняя — «закончилось»), ссылка в «Докупить».

import { t, vol } from './i18n.js';   // 0.47

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

export const STATUSES = ['в наличии', 'хочу попробовать', 'пробник', 'закончилось', 'не использую'];
export const VOLUMES = ['100 мл', '150 мл', '250 мл', '500 мл', '750 мл', '1 л', '2 л', '5 л', '10 л', '20 л'];
const OTHER = 'другое';

const ctx = { sb: null, db: null, reload: async () => {}, go: h => { location.hash = h; } };
export function setShelfCtx(c) { Object.assign(ctx, c); }

export const volKey = v => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ').replace(',', '.');
const volSort = v => {                                // для порядка строк: в мл
  const m = String(v ?? '').replace(',', '.').match(/([\d.]+)\s*(мл|л)?/i);
  if (!m) return 1e9;
  return parseFloat(m[1]) * (/^л/i.test(m[2] || '') ? 1000 : 1);
};
export const shelfLine = s => [s.volume ? vol(s.volume) : t('объём не указан'), s.qty !== 1 ? '× ' + s.qty : ''].filter(Boolean).join(' ');
const isIn = s => s.status === 'в наличии' && s.qty > 0;

// ---------------------------------------------------------------- несохранённое
let dirty = () => false;
export function shelfCanLeave() {
  if (!dirty()) return true;
  if (!confirm(t('Правка полки не сохранена. Уйти и потерять её?'))) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

// ---------------------------------------------------------------- в карточке средства
// $box — пустой div в карточке; p — средство из каталога (p.mine — мои строки полки)
export function mountShelfEditor($box, p) {
  let ed = null;                                          // null · 'new' · id строки
  const rows = () => [...p.mine].sort((a, b) => volSort(a.volume) - volSort(b.volume) || a.id - b.id);

  const draw = () => {
    dirty = () => false;
    const list = rows();
    const li = s => ed === s.id ? `<li class="on">${formHtml(s)}</li>` : `
      <li class="${isIn(s) ? '' : 'off'}">
        <span class="sv">${esc(shelfLine(s))}</span>
        <span class="ss">${esc(t(s.status))}${s.running_low ? ` · <b>${t('заканчивается')}</b>` : ''}${s.show_to_group ? '' : ` · <span class="muted">${t('скрыто от группы')}</span>`}</span>
        ${s.note ? `<span class="sn">${esc(s.note)}</span>` : ''}
        ${ed ? '' : `<span class="sb"><button type="button" class="link" data-ed="${s.id}">${t('править')}</button>
          <button type="button" class="link" data-del="${s.id}">${t('убрать')}</button></span>`}
      </li>`;
    $box.innerHTML = `
      ${list.length ? `<ul class="shl">${list.map(li).join('')}</ul>` : `<div class="muted">${t('Нет на моей полке.')}</div>`}
      ${ed === 'new' ? formHtml(null) : ed ? '' : `<div class="cntadd"><button type="button" class="btn ghost small" id="s-add">${list.length ? t('Ещё объём') : t('На полку')}</button></div>`}
      <div class="err" id="s-msg"></div>`;
    if (ed) bindForm(); else {
      $box.querySelector('#s-add').onclick = () => { ed = 'new'; draw(); $box.querySelector('#s-vol')?.focus(); };
      $box.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => { ed = +b.dataset.ed; draw(); });
      $box.querySelectorAll('[data-del]').forEach(b => b.onclick = () => del(+b.dataset.del));
    }
  };

  const formHtml = s => {
    const v = s?.volume || '';
    const inList = !v || VOLUMES.includes(v);
    return `<form class="pedit cform sform" id="s-form" autocomplete="off">
      <div class="three">
        <div><label for="s-vol">${t('Объём')}</label><select id="s-vol">
          <option value=""${!v ? ' selected' : ''}>${t('— не указан')}</option>
          ${VOLUMES.map(x => `<option value="${x}"${x === v ? ' selected' : ''}>${vol(x)}</option>`).join('')}
          <option value="${OTHER}"${!inList ? ' selected' : ''}>${t('другое…')}</option></select></div>
        <div><label for="s-qty">${t('Сколько')}</label><input type="number" id="s-qty" min="0" step="1" inputmode="numeric" value="${s ? s.qty : 1}" required></div>
      </div>
      <div id="s-otherbox"${inList ? ' hidden' : ''}><label for="s-other">${t('Объём словами')}</label>
        <input type="text" id="s-other" value="${esc(inList ? '' : v)}" placeholder="${t('напр. 4,7 л; 946 мл')}" maxlength="20"></div>
      <label for="s-status">${t('Статус')}</label>
      <select id="s-status">${STATUSES.map(x => `<option value="${x}"${x === (s?.status || 'в наличии') ? ' selected' : ''}>${t(x)}</option>`).join('')}</select>
      <label class="check sub"><input type="checkbox" id="s-low"${s?.running_low ? ' checked' : ''}> ${t('заканчивается — пора докупить')}</label>
      <label class="check sub tight"><input type="checkbox" id="s-group"${!s || s.show_to_group ? ' checked' : ''}> ${t('показывать группе — друзья видят в карточке «Есть у: …»')}</label>
      <label for="s-note">${t('Заметка')} <span class="muted">${t('— необязательно')}</span></label>
      <input type="text" id="s-note" value="${esc(s?.note || '')}" placeholder="${t('напр. открыт 12.2026; в гараже')}">
      <div class="hint" id="s-hint"></div>
      <div class="actions">
        <button class="btn small" type="submit" id="s-save">${t('Сохранить')}</button>
        <button class="btn ghost small" type="button" id="s-cancel">${t('Отмена')}</button>
      </div>
      <div class="err" id="s-err"></div>
    </form>`;
  };

  const bindForm = () => {
    const $ = i => document.getElementById(i);
    const cur = ed === 'new' ? null : p.mine.find(s => s.id === ed);
    const val = () => {
      const sel = $('s-vol').value;
      return {
        volume: (sel === OTHER ? $('s-other').value.trim() : sel) || null,
        qty: $('s-qty').value === '' ? NaN : Number($('s-qty').value),
        status: $('s-status').value,
        running_low: $('s-low').checked,
        show_to_group: $('s-group').checked,
        note: $('s-note').value.trim() || null,
      };
    };
    const first = JSON.stringify(val());
    dirty = () => !!$('s-vol') && JSON.stringify(val()) !== first;   // 0.47: форма ушла со страницы — не мешает уходу
    const check = v => {
      if (!Number.isInteger(v.qty) || v.qty < 0) return t('Сколько — целое число, 0 и больше.');
      if ($('s-vol').value === OTHER && !v.volume) return t('Впишите объём словами или выберите из списка.');
      const twin = p.mine.find(s => s !== cur && volKey(s.volume) === volKey(v.volume));
      if (twin) return (v.volume ? t('Объём «{v}»', { v: vol(v.volume) }) : t('Строка без объёма')) + ' ' + t('уже есть на полке — правьте её (сколько штук — числом).');
      return '';
    };
    const hint = () => {
      const v = val(), e = check(v);
      $('s-err').textContent = '';
      $('s-otherbox').hidden = $('s-vol').value !== OTHER;
      $('s-hint').innerHTML = e ? `<span class="cwarn">${esc(e)}</span>`
        : v.status === 'в наличии' && v.qty === 0 ? t('Сколько — 0: в «моей полке», на стене и в «Чем» не считается. Кончилось — статус «закончилось».')
        : v.status !== 'в наличии' ? t('«{s}» — в «моей полке», на стене и в «Чем» не считается; в списке «Полка» — своей группой.', { s: esc(t(v.status)) })
        : '';
    };
    ['s-vol', 's-qty', 's-other', 's-status', 's-low', 's-group', 's-note'].forEach(i => { $(i).oninput = hint; $(i).onchange = hint; });
    hint();
    $('s-cancel').onclick = () => { ed = null; draw(); };
    $('s-form').onsubmit = async ev => {
      ev.preventDefault();
      const v = val(), e = check(v);
      if (e) { $('s-err').textContent = e; return; }
      if (cur && !dirty()) { ed = null; draw(); return; }
      const $b = $('s-save'); $b.disabled = true; $b.textContent = t('Сохраняю…');
      const { error } = cur
        ? await ctx.sb.from('shelf').update(v).eq('id', cur.id)
        : await ctx.sb.from('shelf').insert({ product_id: p.id, ...v });
      if (error) {
        $b.disabled = false; $b.textContent = t('Сохранить');
        $('s-err').textContent = error.code === '23505' ? t('Такой объём этого средства уже на полке — обновите страницу.') : t('Не сохранилось: {e}', { e: error.message });
        return;
      }
      dirty = () => false;
      ed = null;
      await refresh();
    };
  };

  const del = async id => {
    const s = p.mine.find(x => x.id === id);
    if (!confirm(t('Убрать с полки: {p}, {l}?', { p: p.name, l: shelfLine(s) }) + '\n' + t('Строка удалится совсем. Если просто кончилось — лучше «править» › статус «закончилось».'))) return;
    const { error } = await ctx.sb.from('shelf').delete().eq('id', id);
    if (error) { $box.querySelector('#s-msg').textContent = t('Не удалилось: {e}', { e: error.message }); return; }
    await refresh();
  };

  const refresh = async () => {
    try { await ctx.reload(); } catch (e) { $box.querySelector('#s-msg') && ($box.querySelector('#s-msg').textContent = t('Перечитать не вышло: {e}', { e: e.message })); return; }
    const fresh = ctx.db.byCode.get(p.code);
    if (fresh) p = fresh;
    draw();
  };

  draw();
}

// ---------------------------------------------------------------- экран «Полка» (#/shelf)
const GROUPS = [
  ['в наличии', 'В наличии'], ['пробник', 'Пробники'], ['хочу попробовать', 'Хочу попробовать'],
  ['закончилось', 'Закончилось'], ['не использую', 'Не использую'],
];

export function showShelf($page) {
  dirty = () => false;
  const $view = document.createElement('div');            // 0.41: своё место — ниже «Полки» блок «Инструменты» (eq.js)
  $page.replaceChildren($view);
  const draw = (msg = '') => {
    const all = ctx.db.list.flatMap(p => p.mine.map(s => ({ s, p })));
    all.sort((a, b) => a.p.name.localeCompare(b.p.name, 'ru') || volSort(a.s.volume) - volSort(b.s.volume));
    const low = all.filter(x => x.s.running_low && x.s.status === 'в наличии');
    const hidden = all.filter(x => !x.s.show_to_group);
    const row = ({ s, p }) => `<li class="${s.status === 'в наличии' && !s.qty ? 'off' : ''}">
        <a class="sp" href="#/p/${esc(p.code)}">${esc(p.name)}</a>
        <span class="sv">${esc(shelfLine(s))}${s.running_low ? ` · <b>${t('заканчивается')}</b>` : ''}${s.show_to_group ? '' : ` · <span class="muted">${t('скрыто')}</span>`}</span>
        ${s.note ? `<span class="sn">${esc(s.note)}</span>` : ''}
        <span class="sb">${p.apps.length ? `<a class="link" href="#/p/${esc(p.code)}/my">${t('мой опыт')}</a>` : ''}${s.status === 'в наличии'
          ? `<button type="button" class="link" data-dec="${s.id}" title="${t('одна упаковка пустая: {x}', { x: s.qty > 1 ? t('станет {n}', { n: s.qty - 1 }) : t('последняя — «закончилось»') })}">−1</button>
             <button type="button" class="link" data-low="${s.id}">${s.running_low ? t('не заканчивается') : t('заканчивается')}</button>
             <button type="button" class="link" data-out="${s.id}">${t('закончилось')}</button>`
          : s.status === 'закончилось' ? `<button type="button" class="link" data-in="${s.id}">${t('снова есть')}</button>` : ''}</span>
      </li>`;
    $view.innerHTML = `
      <div class="shelfpage">
        <h1 class="ptitle">${t('Моя полка')}</h1>
        <div class="muted shelfsum">${all.length
          ? t('{n} в наличии · строк {r} · группе видно {g}', { n: all.filter(x => x.s.status === 'в наличии').length, r: all.length, g: all.length - hidden.length })
          : t('Полка пуста.')}
          ${hidden.length ? ` · <button type="button" class="link" id="all-show">${t('показать группе всё ({n})', { n: hidden.length })}</button>` : ''}</div>
        <div class="hint muted">${t('Добавить средство — в его карточке («Средства» › средство › «Моя полка» › «На полку»). Там же — объём, статус, заметка. «−1» — одна упаковка пустая (последняя — «закончилось»). Что купить — «Докупить».')}</div>
        ${msg ? `<div class="err">${esc(msg)}</div>` : ''}
        ${low.length ? `<h2>${t('Заканчивается')} <a class="h2link" href="#/buy">${t('докупить')}</a></h2><ul class="shl">${low.map(row).join('')}</ul>` : ''}
        ${GROUPS.map(([k, gt]) => {
          const g = all.filter(x => x.s.status === k);
          return g.length ? `<h2>${t(gt)} · ${g.length}</h2><ul class="shl">${g.map(row).join('')}</ul>` : '';
        }).join('')}
      </div>`;
    const find = id => all.find(x => x.s.id === id).s;
    const upd = async (id, patch) => {
      $view.querySelectorAll('.sb button, #all-show').forEach(b => b.disabled = true);
      const { error } = await ctx.sb.from('shelf').update(patch).eq('id', id);
      if (error) return draw(t('Не сохранилось: {e}', { e: error.message }));
      try { await ctx.reload(); } catch (e) { return draw(t('Перечитать не вышло: {e}', { e: e.message })); }
      draw();
    };
    $view.querySelectorAll('[data-low]').forEach(b => b.onclick = () => { const s = find(+b.dataset.low); upd(s.id, { running_low: !s.running_low }); });
    // 0.43: «−1» — одна упаковка пустая: 2 → 1; последняя — «закончилось»
    $view.querySelectorAll('[data-dec]').forEach(b => b.onclick = () => {
      const s = find(+b.dataset.dec);
      upd(s.id, s.qty > 1 ? { qty: s.qty - 1 } : { status: 'закончилось', running_low: false });
    });
    $view.querySelectorAll('[data-out]').forEach(b => b.onclick = () => upd(+b.dataset.out, { status: 'закончилось', running_low: false }));
    $view.querySelectorAll('[data-in]').forEach(b => b.onclick = () => {
      const s = find(+b.dataset.in); upd(s.id, { status: 'в наличии', qty: s.qty || 1 });
    });
    const $all = document.getElementById('all-show');
    if ($all) $all.onclick = async () => {
      if (!confirm(t('Показать группе все строки полки ({n})? Друзья увидят в карточках «Есть у: …». Скрыть отдельную — «править» в карточке средства.', { n: hidden.length }))) return;
      $all.disabled = true;
      const { error } = await ctx.sb.from('shelf').update({ show_to_group: true }).in('id', hidden.map(x => x.s.id));
      if (error) return draw(t('Не сохранилось: {e}', { e: error.message }));
      try { await ctx.reload(); } catch (e) { return draw(t('Перечитать не вышло: {e}', { e: e.message })); }
      draw();
    };
  };
  draw();
  window.scrollTo(0, 0);
}
