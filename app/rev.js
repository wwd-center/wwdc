// WWDC · отзывы (rev.js, 0.24): блок «Отзывы» в карточке средства.
// SQL не нужен: reviews и права — 02, раздел 5 (читают участники, кроме «только себе» чужих;
// пишет и правит автор; удаляет автор или владелец); один отзыв на средство у человека (unique).
// Сверху — «Мой отзыв»: написать / править / удалить; ниже — отзывы группы, свежие сверху.
// Решено Claude по умолчанию: оценка 1–5 звёздами, можно без оценки (тогда нужен текст);
// у нового отзыва «только себе» выключено (как решено 17.12 — по умолчанию виден группе);
// владелец может удалить чужой отзыв (право в базе есть) — с подтверждением, править чужой не может.

import { t } from './i18n.js';   // 0.48

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const ruDate = d => { const x = new Date(d); return isNaN(x) ? '' : x.toLocaleDateString('ru-RU', { timeZone: 'Europe/Riga' }); };
const stars = n => n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '';

const ctx = { sb: null, uid: null, role: null, db: () => null, reload: async () => {} };
export function setRevCtx(c) { Object.assign(ctx, c); }

// ---------------------------------------------------------------- несохранённое
let dirty = () => false;
export function revCanLeave() {
  if (!dirty()) return true;
  if (!confirm(t('Отзыв не сохранён. Уйти и потерять правку?'))) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

// ---------------------------------------------------------------- в карточке
// $box — пустой div в карточке; p — средство из каталога (p.reviews: {..., who, own})
export function mountReviews($box, p) {
  let editing = false;
  dirty = () => false;

  const draw = (msg = '') => {
    const mine = p.reviews.find(r => r.own);
    const others = p.reviews.filter(r => !r.own)
      .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
    const rated = p.reviews.filter(r => r.rating);
    const avg = rated.length ? (rated.reduce((s, r) => s + r.rating, 0) / rated.length) : 0;
    const isOwner = ctx.role === 'владелец';

    const one = (r, own) => `<div class="review${own ? ' mine' : ''}">
      <div class="who">${own ? t('Мой отзыв') : esc(r.who)}${r.rating ? ` · <span class="stars">${stars(r.rating)}</span>` : ''}${r.private ? ' · ' + t('только себе') : ''} · ${ruDate(r.updated_at)}</div>
      ${r.body ? `<div class="text">${esc(r.body)}</div>` : ''}
      ${own ? `<div class="rb"><button type="button" class="link" id="r-ed">${t('править')}</button>
                <button type="button" class="link" id="r-del">${t('удалить')}</button></div>`
        : isOwner ? `<div class="rb"><button type="button" class="link" data-odel="${r.id}">${t('удалить')}</button></div>` : ''}
    </div>`;

    $box.innerHTML = `
      ${rated.length > 1 ? `<div class="muted revsum">${t('Средняя {a} из 5 · оценок {n}', { a: String(avg.toFixed(1)).replace('.', ','), n: rated.length })}</div>` : ''}
      ${editing ? formHtml(mine) : mine ? one(mine, true)
        : `<div class="cntadd"><button type="button" class="btn ghost small" id="r-new">${t('Написать отзыв')}</button></div>`}
      ${others.length ? others.map(r => one(r, false)).join('')
        : !mine && !editing ? `<div class="muted" style="margin-top:8px">${t('Отзывов группы пока нет.')}</div>` : ''}
      <div class="err" id="r-msg">${esc(msg)}</div>`;

    if (editing) return bindForm(mine);
    const $ = i => $box.querySelector('#' + i);
    if ($('r-new')) $('r-new').onclick = () => { editing = true; draw(); };
    if ($('r-ed')) $('r-ed').onclick = () => { editing = true; draw(); };
    if ($('r-del')) $('r-del').onclick = async () => {
      if (!confirm(t('Удалить мой отзыв о «{n}»?', { n: p.name }))) return;
      const { error } = await ctx.sb.from('reviews').delete().eq('id', mine.id);
      if (error) return draw(t('Не удалилось: {e}', { e: error.message }));
      await refresh();
    };
    $box.querySelectorAll('[data-odel]').forEach(b => b.onclick = async () => {
      const r = others.find(x => x.id === +b.dataset.odel);
      if (!confirm(t('Удалить отзыв участника «{w}» о «{n}»?\nАвтор его больше не увидит; вернуть нельзя.', { w: r.who, n: p.name }))) return;
      const { data, error } = await ctx.sb.from('reviews').delete().eq('id', r.id).select('id');
      if (error) return draw(t('Не удалилось: {e}', { e: error.message }));
      if (!data?.length) return draw(t('База не дала удалить (удаляет автор или владелец).'));
      await refresh();
    });
  };

  const formHtml = r => `<form class="pedit cform rform" id="r-form" autocomplete="off">
      <label>${t('Оценка')}</label>
      <div class="rstars" id="r-stars" role="radiogroup" aria-label="${esc(t('Оценка'))}">
        ${[1, 2, 3, 4, 5].map(n => `<button type="button" class="rs" data-n="${n}" aria-label="${esc(t('{n} из 5', { n }))}">★</button>`).join('')}
        <button type="button" class="link" id="r-clear">${t('без оценки')}</button>
      </div>
      <label for="r-body">${t('Текст')} <span class="muted">${t('— что понравилось, что нет, на чём и как пробовал')}</span></label>
      <textarea id="r-body" rows="4" maxlength="4000">${esc(r?.body || '')}</textarea>
      <label class="check sub"><input type="checkbox" id="r-priv"${r?.private ? ' checked' : ''}> ${t('только себе — группа этот отзыв не увидит')}</label>
      <div class="hint" id="r-hint"></div>
      <div class="actions">
        <button class="btn small" type="submit" id="r-save">${t('Сохранить')}</button>
        <button class="btn ghost small" type="button" id="r-cancel">${t('Отмена')}</button>
      </div>
      <div class="err" id="r-err"></div>
    </form>`;

  const bindForm = cur => {
    const $ = i => $box.querySelector('#' + i);
    let rating = cur?.rating || 0;
    const paint = () => $box.querySelectorAll('.rs').forEach(b => b.classList.toggle('on', +b.dataset.n <= rating));
    const val = () => ({ rating: rating || null, body: $('r-body').value.trim() || null, private: $('r-priv').checked });
    const first = JSON.stringify(val());
    dirty = () => JSON.stringify(val()) !== first;
    const check = v => !v.rating && !v.body ? t('Поставьте оценку или напишите текст.') : '';
    const hint = () => {
      $('r-err').textContent = '';
      $('r-hint').textContent = rating ? t('{n} из 5', { n: rating }) : t('Без оценки — тогда нужен текст.');
    };
    $('r-stars').onclick = ev => {
      const b = ev.target.closest('.rs'); if (!b) return;
      rating = +b.dataset.n; paint(); hint();
    };
    $('r-clear').onclick = () => { rating = 0; paint(); hint(); };
    $('r-body').oninput = hint;
    paint(); hint();
    $('r-body').focus();
    $('r-cancel').onclick = () => { dirty = () => false; editing = false; draw(); };
    $('r-form').onsubmit = async ev => {
      ev.preventDefault();
      const v = val(), e = check(v);
      if (e) { $('r-err').textContent = e; return; }
      if (cur && !dirty()) { dirty = () => false; editing = false; draw(); return; }
      const $b = $('r-save'); $b.disabled = true; $b.textContent = t('Сохраняю…');
      const { error } = cur
        ? await ctx.sb.from('reviews').update(v).eq('id', cur.id)
        : await ctx.sb.from('reviews').insert({ product_id: p.id, ...v });
      if (error) {
        $b.disabled = false; $b.textContent = t('Сохранить');
        $('r-err').textContent = error.code === '23505'
          ? t('Мой отзыв об этом средстве уже есть (с другого устройства?) — обновите страницу.')
          : t('Не сохранилось: {e}', { e: error.message });
        return;
      }
      dirty = () => false;
      editing = false;
      await refresh();
    };
  };

  const refresh = async () => {
    try { await ctx.reload(); } catch (e) { return draw(t('Перечитать не вышло: {e}', { e: e.message })); }
    const fresh = ctx.db()?.byCode.get(p.code);
    if (fresh) p = fresh;
    draw();
  };

  draw();
}
