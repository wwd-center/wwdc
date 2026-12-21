// WWDC · полнота (gaps.js, 0.27): что у средства «в процессе», что у процедуры не готово.
// Решено с пользователем 19.12:
//   * пустое поле — не «плохо», а одно из трёх состояний: текст · в процессе (пусто, по
//     умолчанию) · не применимо (выбрано руками; у pH — «не указан производителем», у
//     ограничений — «ограничений нет»). Поля: меры безопасности, описание, способ применения,
//     pH, ограничения. «Не применимо» хранится в products.na (22_not_applicable.sql);
//   * средство, у которого что-то «в процессе» или нет «Применения», — «в работе». Видят ВСЕ
//     (и на бумаге): состав уже заведён, его дооформляют — второй такой же не заводить;
//   * 0.36 (26_entry.sql, пользователь 20.12 — «все до максимума»): + пропорция производителя (у RTU пустая —
//     «не применимо» сама, без отметки) и источник («без источника»). «Проверено» — не в счёт (теперь это
//     сверка с производителем, ставит отчёт сверки);
//     острота — размечается по местам постепенно, не в счёт;
//   * процедура: «не готова» — TBA, нет шагов, нет привязки функция × поверхность («Чем» пусто);
//     видят владелец и модераторы (TBA и так видно всем на карточке).

import { t } from './i18n.js';   // 0.48: слова — при отрисовке

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

// поля с тремя состояниями: k — ключ в products.na; na — как называется «не применимо»
export const NA_FIELDS = [
  { k: 'safety',       t: 'Меры безопасности', w: 'меры безопасности', na: 'не применимо' },
  { k: 'description',  t: 'Описание',          w: 'описание',          na: 'не применимо' },
  { k: 'usage',        t: 'Способ применения', w: 'способ применения', na: 'не применимо' },
  { k: 'ph',           t: 'pH',                w: 'pH',                na: 'не указан производителем' },
  { k: 'restrictions', t: 'Ограничения',       w: 'ограничения',       na: 'ограничений нет' },
  { k: 'maker_ratio',  t: 'Пропорция производителя', w: 'пропорция производителя', na: 'не применимо' },
  { k: 'source',       t: 'Источник',          w: 'источник',          na: 'без источника' },
];
export const isRtu = p => /RTU/.test(String(p?.form || ''));
export const naOf = k => t(NA_FIELDS.find(f => f.k === k)?.na || 'не применимо');   // 0.48: на экран — уже переведено

// 'text' | 'wip' (в процессе) | 'na' (не применимо)
export function fieldState(p, k) {
  const has = k === 'ph' ? (p.ph != null || !!p.ph_neutral)
    : k === 'restrictions' ? !!p.restr?.length
    : !!String(p[k] ?? '').trim();
  if (has) return 'text';
  if ((p.na || []).includes(k)) return 'na';
  return k === 'maker_ratio' && isRtu(p) ? 'na' : 'wip';     // у RTU пропорции нет — «не применимо» само
}

// что «в процессе»: [{ w, href, main }]
export function productTodo(p) {
  if (!p || p.archived_at) return [];
  const out = [];
  if (!p.apps?.length) out.push({ w: '«Применение»', href: `#/p/${p.code}/apps`, main: true });
  for (const f of NA_FIELDS) if (fieldState(p, f.k) === 'wip') out.push({ w: f.w, href: `#/p/${p.code}/edit` });
  return out;
}

export function procGaps(p) {
  if (!p || p.archived_at) return [];
  const edit = `#/proc/${p.code}/edit`, out = [];
  if (p.status === 'TBA') out.push({ w: 'текста (TBA)', href: edit, main: true });
  if (!p.steps?.length) out.push({ w: 'шагов', href: edit, main: true });
  if (!p.cov?.length) out.push({ w: 'привязки функция × поверхность', href: edit, main: true });
  return out;
}

// строка на карточку: links — у редакторов слова ведут туда, где вносится
export function todoHtml(items, { title = 'В процессе:', links = false, why = '', print = true } = {}) {
  if (!items.length) return '';
  const word = g => links ? `<a href="${esc(g.href)}"${g.main ? ' class="main"' : ''}>${esc(t(g.w))}</a>`
    : `<span${g.main ? ' class="main"' : ''}>${esc(t(g.w))}</span>`;
  return `<div class="gaps${print ? '' : ' no-print'}"><b>${esc(t(title))}</b> ${items.map(word).join(', ')}${why ? `<span class="why">${esc(t(why))}</span>` : ''}</div>`;
}

// коротко, для строки списка
export function todoLine(items, head = 'в процессе') {
  return items.length ? `<div class="meta gapsline">${esc(t(head))}: ${items.map(g => esc(t(g.w))).join(', ')}</div>` : '';
}

export const procWhy = p => !p.cov?.length ? 'Без привязки в карточке процедуры не собирается «Чем».' : '';
