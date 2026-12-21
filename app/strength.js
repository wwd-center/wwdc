// WWDC · острота строки «Применения» (strength.js, 0.21). Решено 19.12: замен и лестниц нет —
// у строки места (средство × функция × поверхность) острота 1–3; лестница = сортировка по остроте.
// Пусто — «не оценено», считается как 1 и знака не получает. Знак — временный (решить с дизайном):
// меняется здесь, в одном месте.
export const STR_MARK = { 1: '●○○', 2: '●●○', 3: '●●●' };
export const STR_NAME = { 1: 'мягко', 2: 'сильнее', 3: 'жёстко — крайний случай' };
export const strOf = a => a?.strength || 1;
export const strMark = s => (s ? STR_MARK[s] : '');
import { t } from './i18n.js';   // 0.48
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
export const strHtml = s => s ? `<span class="str s${s}" title="${esc(t('острота {s} из 3 — {n}', { s, n: t(STR_NAME[s]) }))}">${STR_MARK[s]}</span>` : '';
