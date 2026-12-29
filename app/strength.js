// WWDC · острота и шаг (strength.js; 0.21, переписан в 0.56, слово «шаг» — 0.57). Решено с пользователем 28–29.12:
//   ОСТРОТА (●○○ / ●●○ / ●●●) — пропорции ОДНОГО средства, только APC и CLN. В базе её нет, считается здесь:
//     ●○○ — «начинать с»; ●●● — крепкий предел строки; ●●○ — середина. Разница меньше чем вдвое — две ступени
//     (1:15 → 1:10); предел «без разбавления» — через 1:1; одна пропорция или RTU — без знаков.
//     Ступени крепче «осторожно … не крепче 1:N» на этом месте не показываются. Разные средства знаками не сравниваются.
//   ШАГ (в 0.56 — «черёд») — порядок РАЗНЫХ средств на одном месте (салон, багажник): applications.strength, 1 — начать,
//     2 — если не справилось, 3 — крайний случай; пусто — не задан, считается как 1 и знака не получает.
//   POL — ни того, ни другого: класс словами производителя, Cut / Gloss с этикетки (products.pol_*, 47_pol_class.sql).
import { t } from './i18n.js';   // 0.48
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

// ---------------------------------------------------------------- шаг
export const STR_NAME = { 1: 'начать', 2: 'если не справилось', 3: 'крайний случай' };
export const ORDER_FNS = ['APC', 'CLN'];                     // где шаг ставится в форме
export const strOf = a => a?.strength || 1;
export const strHtml = s => s ? `<span class="str s${s}" title="${esc(t('шаг {s} из 3 — {n}', { s, n: t(STR_NAME[s]) }))}">${esc(t('шаг {s}', { s }))}</span>` : '';

// ---------------------------------------------------------------- острота
export const SHARP_MARK = ['●○○', '●●○', '●●●'];
export const SHARP_FNS = ['APC', 'CLN'];
const r1 = n => n === 0 ? t('без разб.') : '1:' + n;

// r: { fn, rtu, w, s, start }; max — «не крепче 1:N» на этом месте. → [n1, n2(, n3)] от слабой к крепкой или []
export function sharpSteps({ fn, rtu, w, s, start }, max = null) {
  if (!SHARP_FNS.includes(fn) || rtu || w == null || s == null || isNaN(w) || isNaN(s) || w <= s) return [];
  const m = String(start || '').trim().match(/^1\s*:\s*(\d+)$/);
  const b = m && +m[1] <= w && +m[1] >= s ? +m[1] : w;      // «начинать с» не числом — от самой слабой
  if (b <= s) return [];
  const mid = s === 0 ? (b > 1 ? 1 : null) : b / s < 2 ? null : Math.round((b + s) / 2);
  const steps = [b, ...(mid != null && mid < b && mid > s ? [mid] : []), s];
  const ok = max ? steps.filter(n => n >= max) : steps;
  return ok.length > 1 ? ok : [];
}
// строка «Применения» средства p (своя пропорция не в счёт — ступени по базе)
export function sharpOf(p, a) {
  const b = a.base || a, mid = a.surface?.material?.id;
  const lim = (p.restr || []).filter(r => r.kind === 'осторожно' && r.max_strength
    && (r.surface_id ? r.surface_id === a.surface_id : r.material_id === mid)).map(r => r.max_strength);
  return sharpSteps({ fn: a.function_code, rtu: b.is_rtu, w: b.ratio_weak, s: b.ratio_strong, start: a.start_hint }, lim.length ? Math.max(...lim) : null);
}
export const sharpHtml = steps => steps.length ? `<span class="sharp" title="${esc(t('острота: насколько крепко развести это средство'))}">${
  steps.map((n, i) => `<span><i>${SHARP_MARK[i]}</i> ${esc(r1(n))}</span>`).join(' ')}</span>` : '';

// ---------------------------------------------------------------- POL
export const noClass = c => /^[-–—]$/.test(String(c ?? '').trim());   // «-» — производитель класса не даёт
const n1 = n => String(n).replace('.', ',');
export function polText(p) {
  if (!p?.pol_class) return '';
  const nums = [p.pol_cut != null ? `Cut ${n1(p.pol_cut)}` : '', p.pol_gloss != null ? `Gloss ${n1(p.pol_gloss)}` : ''].filter(Boolean).join(' / ');
  return [noClass(p.pol_class) ? '' : p.pol_class, nums].filter(Boolean).join(' · ') || '—';
}
