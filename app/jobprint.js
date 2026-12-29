// WWDC · печать наряда (jobprint.js, 0.15): лист осмотра (кузов; салон — кроме мотоцикла) + чек-лист, A4 белым.
// Как было в AppSheet — «Справочник», «Наряд на бумаге»: стр. 1 — осмотр «кузов», стр. 2 — «салон», дальше чек-лист.
// Схемы осмотра — картинки Autogeek без шапки (wwdc_vif_<схема>_body.png / _interior.png, 1500×1967) в закрытом
// хранилище Supabase «vif» (15_vif_storage.sql): читают участники, загружает владелец — #/jobs/vif.
// 0.15.1: «только <материал>» у пункта (R027 резина / R028 ткань), как в регламенте.
// 0.16: режим чек-листа «функции + средства» (jobtools.js) — средства с полки по функции и материалу пункта,
// лестницы (0.21 — по остроте строк «Применения»), «нельзя». Режим наряда — jobs.print_mode (выбор на странице печати сохраняется в наряд),
// пусто — личный по умолчанию member_settings.print_mode.
import { LEVEL_NAME, wkend, label } from './sched.js';
import { t, rm, rs, rw, ri } from './i18n.js';   // 0.47; 0.51 — справочники
import { makeTools } from './jobtools.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const DAY = 86400000;
const atNoon = s => new Date(s + 'T12:00:00');
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const ruDate = s => atNoon(s).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
const dm = s => atNoon(s).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
const wdDate = s => t(WD[atNoon(s).getDay()]) + ' ' + ruDate(s);
const weekOf = s => { const d = atNoon(s); return new Date(d.getTime() - ((d.getDay() + 5) % 7) * DAY); };
const today = () => new Date().toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
const MARK = { 'обязательно': '<i class="mk-m"></i>', 'по необходимости': '<i class="mk-o"></i>' };
const ST_SYM = { 'выполнено': '✓', 'не требовалось': '—', 'перенесено': '→', 'не выполнено': '✗' };

// тип кузова → схема (как Схема_кузова / Схема_салона в AppSheet)
const SCHEME = { 'легковой': 'car', 'компакт': 'compact-car', 'купе': 'coupe', 'SUV': 'suv', 'минивэн': 'van', 'пикап': 'truck', 'мотоцикл': 'motorcycle' };
export const VIF_FILES = Object.entries(SCHEME).flatMap(([bt, s]) =>
  [{ name: `wwdc_vif_${s}_body.png`, bt, part: 'кузов' }, ...(s === 'motorcycle' ? [] : [{ name: `wwdc_vif_${s}_interior.png`, bt, part: 'салон' }])]);
const vifFor = bt => { const s = SCHEME[bt] || 'car'; return { body: `wwdc_vif_${s}_body.png`, interior: s === 'motorcycle' ? null : `wwdc_vif_${s}_interior.png` }; };

const ctx = { sb: null, all: null, role: '', db: () => null };
const MODES = ['функции', 'функции + средства'];
export function setPrintCtx(c) { Object.assign(ctx, c); }

const BUCKET = 'vif';
const urls = new Map();                     // имя → blob: URL (за вход)
export function printReset() { for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear(); }
const noBucket = m => /bucket not found|not found|does not exist/i.test(m || '');

async function vifUrl(name) {
  if (urls.has(name)) return { url: urls.get(name) };
  const { data, error } = await ctx.sb.storage.from(BUCKET).download(name);
  if (error) return { error: error.message || String(error) };
  const u = URL.createObjectURL(data);
  urls.set(name, u);
  return { url: u };
}

// ---------------------------------------------------------------- печать наряда
let opts = { vif: true };                   // «лист осмотра» — держится за вход
export async function showJobPrint($view, id) {
  $view.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  const sb = ctx.sb;
  const jr = await sb.from('jobs').select('*').eq('id', +id).maybeSingle();
  if (jr.error) { $view.innerHTML = `<div class="notice"><h2>${t('Наряд не загрузился')}</h2><p class="muted">${esc(jr.error.message)}</p></div>`; return; }
  const j = jr.data;
  if (!j) { $view.innerHTML = `<a class="back" href="#/jobs">${t('← Наряды')}</a><p>${t('Такого наряда нет (удалён?).')}</p>`; return; }
  let cr, ir, wr, codes, insp, siRows, mats, zones, pmRows, carMats, ms;
  try {
    [cr, ir, wr, codes, insp, siRows, mats, zones, pmRows, carMats, ms] = await Promise.all([
      sb.from('cars').select('id, code, name, body_type').eq('id', j.car_id).maybeSingle(),
      sb.from('job_items').select('*').eq('job_id', j.id),
      j.wash_method_id ? sb.from('wash_methods').select('name').eq('id', j.wash_method_id).maybeSingle() : Promise.resolve({ data: null }),
      ctx.all('schedule_item_codes', 'item_id, code'), ctx.all('inspection_codes', 'code, meaning'),
      ctx.all('schedule_items', 'id, zone_id, part_id, only_material_id'), ctx.all('materials', 'id, name'), ctx.all('zones', 'id, name'),
      ctx.all('part_materials', 'part_id, material_id'),
      ctx.all('car_interior_materials', 'material_id', q => q.eq('car_id', j.car_id)),
      sb.from('member_settings').select('print_mode').maybeSingle(),
    ]);
  } catch (e) { $view.innerHTML = `<div class="notice"><h2>${t('Не загрузилось')}</h2><p class="muted">${esc(e.message || e)}</p></div>`; return; }
  for (const r of [cr, ir]) if (r.error) { $view.innerHTML = `<div class="notice"><h2>${t('Не загрузилось')}</h2><p class="muted">${esc(r.error.message)}</p></div>`; return; }
  const c = cr.data, items = ir.data;
  const I = new Map(insp.map(x => [x.code, x.meaning]));
  const M = new Map(mats.map(x => [x.id, x.name]));
  const only = new Map(siRows.filter(x => x.only_material_id).map(x => [x.id, M.get(x.only_material_id)]).filter(x => x[1]));   // «только резина» — как в регламенте
  // «чем»: средства с полки по функции и материалу пункта (режим «функции + средства»)
  const partMats = new Map();
  for (const x of pmRows) { if (!partMats.has(x.part_id)) partMats.set(x.part_id, []); partMats.get(x.part_id).push(x.material_id); }
  for (const l of partMats.values()) l.sort((a, b) => a - b);
  const db = ctx.db();
  const toolsFor = db ? makeTools({
    db, partMats, matName: M, zoneName: new Map(zones.map(z => [z.id, z.name])),
    items: new Map(siRows.map(x => [x.id, x])),
    carMats: carMats.length ? new Set(carMats.map(x => x.material_id)) : null,
  }) : () => [];
  let mode = MODES.includes(j.print_mode) ? j.print_mode : MODES.includes(ms.data?.print_mode) ? ms.data.print_mode : 'функции';
  const codesOf = new Map();
  for (const x of codes) { if (!codesOf.has(x.item_id)) codesOf.set(x.item_id, []); codesOf.get(x.item_id).push(x.code); }
  for (const l of codesOf.values()) l.sort((a, b) => a.localeCompare(b, 'ru'));
  // хвосты: дата наряда-источника
  const from = new Map(), srcIds = items.map(i => i.carried_from_id).filter(Boolean);
  if (srcIds.length) {
    const s = await sb.from('job_items').select('id, job_id').in('id', srcIds);
    const jids = [...new Set((s.data || []).map(x => x.job_id))];
    const sj = jids.length ? await sb.from('jobs').select('id, date').in('id', jids) : { data: [] };
    const D = new Map((sj.data || []).map(x => [x.id, x.date]));
    for (const x of s.data || []) if (D.has(x.job_id)) from.set(x.id, D.get(x.job_id));
  }

  const v = vifFor(c.body_type);
  const head = `${esc(wdDate(j.date))} · <b>${esc(c.code)}</b> ${esc(c.name)}`;
  const lvl = j.level ? `${t('«{lv}»', { lv: t(LEVEL_NAME[j.level]) })}${j.cycle_week ? ' · ' + t('неделя {w} цикла', { w: j.cycle_week }) : ''}${j.seasonal !== 'нет' ? ' + ' + t(j.seasonal) : ''}` : t('не собран');
  const foot = t('WWDC · наряд {c} · {d} · напечатано {p}', { c: esc(c.code), d: esc(ruDate(j.date)), p: today() });

  const stages = new Map();
  for (const i of [...items].sort((a, b) => a.stage.localeCompare(b.stage, 'ru', { numeric: true }) || a.sort - b.sort || a.id - b.id)) {
    if (!stages.has(i.stage)) stages.set(i.stage, []);
    stages.get(i.stage).push(i);
  }
  const nM = items.filter(i => i.mandatory === 'обязательно').length;
  const toolsHtml = i => {
    const tl = toolsFor(i);
    return tl.length ? `<div class="ptools">${tl.map(x => `<div><b>${esc(x.mat)}</b> — ${esc(x.text)}${x.no?.length
      ? `${x.text ? ' · ' : ''}<span class="pno">${t('нельзя: {p}', { p: x.no.map(esc).join(', ') })}</span>` : ''}</div>`).join('')}</div>` : '';
  };
  const row = i => {
    const lb = label(i);
    const ic = i.mandatory === 'по необходимости' && i.schedule_item_id ? codesOf.get(i.schedule_item_id) || [] : [];
    const meta = [
      only.has(i.schedule_item_id) ? `<span class="pon">${t('только {m}', { m: esc(rm(only.get(i.schedule_item_id))) })}</span>` : '',
      i.functions ? i.functions.split(', ').map(f => `<span class="pc">${esc(f)}</span>`).join(' ') : '',
      ic.length ? `<span class="pic">← ${ic.map(esc).join(', ')}</span>` : '',
      i.carried_from_id ? `<span class="ptl">· ${t('с')} ${from.has(i.carried_from_id) ? dm(from.get(i.carried_from_id)) : '?'}</span>` : '',
    ].filter(Boolean).join(' ');
    return `<tr><td class="mk">${MARK[i.mandatory]}</td>
      <td class="it"><span class="nm">${lb.zone ? `<span class="z">${esc(lb.zone)}</span>` : ''}${esc(lb.text)}</span>${meta ? ` <span class="pm">${meta}</span>` : ''}
        ${toolsHtml(i)}
        ${i.comment ? `<div class="pcm">${esc(i.comment)}</div>` : ''}</td>
      <td class="box">${i.status ? ST_SYM[i.status] : ''}</td></tr>`;
  };
  // коды осмотра, которые встречаются в наряде, — расшифровка внизу
  const used = [...new Set(items.flatMap(i => i.mandatory === 'по необходимости' && i.schedule_item_id ? codesOf.get(i.schedule_item_id) || [] : []))]
    .sort((a, b) => a.localeCompare(b, 'ru'));

  const vifPage = (part, name) => `<section class="jp-vif" data-vif="${esc(name)}">
      <div class="jp-h"><span>WWDC · ${t('Лист осмотра')} — ${t(part)}</span><span>${head}</span></div>
      <div class="jp-img"><p class="muted">${t('Загрузка схемы…')}</p></div></section>`;

  $view.innerHTML = `
    <div class="jp-tools no-print">
      <a class="back" href="#/jobs/${j.id}">← ${t('Наряд')} ${esc(c.code)} · ${esc(wdDate(j.date))}</a>
      <div class="jp-row">
        <button class="btn" type="button" id="jp-print" disabled>${t('Печать')}</button>
        <label class="check"><input type="checkbox" id="jp-vif"${opts.vif ? ' checked' : ''}> ${t('лист осмотра')} (${v.interior ? t('кузов и салон') : t('кузов')})</label>
        <span class="muted small" id="jp-state"></span>
      </div>
      <div class="jp-row jp-mode">${t('Чек-лист:')}
        ${MODES.map(m => `<label class="check"><input type="radio" name="jp-mode" value="${esc(m)}"${m === mode ? ' checked' : ''}> ${m === 'функции' ? t('только функции') : t('функции + средства с полки')}</label>`).join('')}
        <span class="muted small" id="jp-msave"></span>
      </div>
      <div class="muted small">${t('Печать — A4, 100 %; PDF — «Сохранить как PDF» в окне печати (имя предложится {f}).', { f: `WWDC_${esc(j.date)}_${esc(c.code)}` })}
        ${t('Средства — с вашей полки (в наличии); режим запоминается в наряде.')}</div>
      ${!j.built_at ? `<div class="jwarn">${t('Пункты не собраны — чек-лист будет пустым.')}</div>` : ''}
    </div>
    <div class="jp${opts.vif ? '' : ' novif'}${mode === 'функции' ? '' : ' tools'}" id="jp">
      ${vifPage('кузов', v.body)}
      ${v.interior ? vifPage('салон', v.interior) : ''}
      <section class="jp-list">
        <div class="jp-h"><span>WWDC · ${t('Наряд')}</span><span>${head}</span></div>
        <div class="jp-sub">Weekend Warrior Data Center</div>
        <div class="jp-facts">
          <div>${esc(lvl)} · ${t('выходные {w}', { w: esc(wkend({ from: weekOf(j.date) })) })}${wr.data ? ' · ' + t('мойка кузова: {m}', { m: esc(rw(wr.data.name)) }) : ''}</div>
          ${j.note ? `<div class="jp-note">${esc(j.note)}</div>` : ''}
        </div>
        <div class="jp-leg">${MARK['обязательно']} ${t('обязательно')} ${nM} · ${MARK['по необходимости']} ${t('по необходимости')} ${items.length - nM} ${t('(← коды с листа осмотра)')}
          · ${t('отметки: ✓ сделано · — не нужно · → перенос · ✗ не сделано')}
          <span class="jp-legt"><br>${t('Средства — с полки на {d}; пропорции от слабой к крепкой; › — следующий черёд; «крайний случай» — сначала всё, что выше; (доп.) — допустимый, не основной.', { d: today() })}</span></div>
        ${[...stages].map(([st, list]) => `<div class="jp-st">${esc(rs(st))}</div>
          <table class="jp-t"><tbody>${list.map(row).join('')}</tbody></table>`).join('')}
        ${used.length ? `<div class="jp-codes"><b>${t('Коды:')}</b> ${used.map(k => `${esc(k)} — ${esc(ri(k, I.get(k) || ''))}`).join(' · ')}</div>` : ''}
        <div class="jp-lines"><div class="jp-lt">${t('Заметки')}</div>${'<div class="ln"></div>'.repeat(5)}</div>
        <div class="jp-foot">${foot}</div>
      </section>
    </div>`;

  const $ = x => document.getElementById(x);
  const $state = $('jp-state');
  $('jp-vif').onchange = e => { opts.vif = e.target.checked; $('jp').classList.toggle('novif', !opts.vif); };
  // режим чек-листа: сразу на экране, в наряд — тихо (ошибка — строкой рядом)
  document.querySelectorAll('input[name="jp-mode"]').forEach(r => r.onchange = async () => {
    mode = r.value;
    $('jp').classList.toggle('tools', mode !== 'функции');
    const $s = $('jp-msave'); $s.textContent = '';
    const { error } = await sb.from('jobs').update({ print_mode: mode }).eq('id', j.id);
    if (document.body.contains($s)) $s.textContent = error ? t('Не запомнилось: {e}', { e: error.message }) : t('запомнено в наряде');
  });
  // имя PDF — как в AppSheet: WWDC_ГГГГ-ММ-ДД_<код> (заголовок ставит app.js перед печатью, и для Ctrl+P)
  window.wwdcPrintName = window.wwdcPrintFile?.(c.code, j.date);
  $('jp-print').onclick = () => window.print();

  // схемы: грузим, ждём, пока картинки встанут, — потом «Печать»
  const secs = [...document.querySelectorAll('.jp-vif')];
  let missing = 0;
  await Promise.all(secs.map(async sec => {
    const name = sec.dataset.vif, $box = sec.querySelector('.jp-img');
    const r = await vifUrl(name);
    if (r.error) {
      missing++;
      $box.innerHTML = `<div class="jp-miss">${t('Схемы {n} нет в хранилище', { n: esc(name) })}${noBucket(r.error) ? '' : ` (${esc(r.error)})`}.<br>
        ${ctx.role === 'владелец' ? t('Загрузить — <a href="#/jobs/vif">«Схемы осмотра»</a>.') : t('Загружает владелец.')}
        <br>${t('Без схемы печатается пустая страница с шапкой — коды и отметки рисуются от руки.')}</div>`;
      return;
    }
    const img = new Image();
    img.alt = t('Схема осмотра — {n}', { n: name });
    await new Promise(res => { img.onload = img.onerror = res; img.src = r.url; });
    $box.innerHTML = ''; $box.appendChild(img);
  }));
  if (!document.body.contains($state)) return;          // ушли со страницы, пока грузилось
  $('jp-print').disabled = false;
  $state.textContent = missing ? t('Схем не хватает: {n}.', { n: missing }) : '';
}

// ---------------------------------------------------------------- схемы осмотра: что есть, загрузка (владелец)
export async function showVif($view) {
  const owner = ctx.role === 'владелец';
  $view.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  const { data, error } = await ctx.sb.storage.from(BUCKET).list('', { limit: 100 });
  const have = new Map((data || []).map(f => [f.name, f]));
  const err = error ? (noBucket(error.message) ? t('Хранилища схем нет — запустите 15_vif_storage.sql в SQL Editor.') : error.message) : '';
  const n = VIF_FILES.filter(f => have.has(f.name)).length;
  $view.innerHTML = `
    <a class="back" href="#/jobs">${t('← Наряды')}</a>
    <article class="card">
      <div class="pcodebig">${t('Схемы осмотра')}</div>
      <h1>${t('Лист осмотра — картинки')}</h1>
      <p class="muted">${t('Схемы Autogeek по типу кузова (как в AppSheet): {n} файлов, у мотоцикла только кузов.', { n: VIF_FILES.length })}
        ${t('Хранятся в закрытом хранилище — видят участники, загружает владелец. Есть: <b id="vif-n">{h}</b> из {n}.', { h: n, n: VIF_FILES.length })}</p>
      ${err ? `<div class="jwarn">${esc(err)}</div>` : ''}
      <table class="sched one"><tbody>${VIF_FILES.map(f => `<tr><td class="mk">${have.has(f.name) ? '✓' : '—'}</td>
        <td class="it"><div class="nm">${esc(t(f.bt))} · ${t(f.part)}</div><div class="meta">${esc(f.name)}</div></td></tr>`).join('')}</tbody></table>
      ${owner ? `
        <h2>${t('Загрузить')}</h2>
        <p class="muted small">${t('Выберите файлы из Мой диск › WWDC › Content (можно все 13 разом; сначала скачать их с Диска на компьютер).\n          Берутся только файлы с именами из списка; такой же файл в хранилище заменяется.')}</p>
        <input type="file" id="vif-f" accept="image/png" multiple${err && noBucket(error?.message) ? ' disabled' : ''}>
        <div class="jmsg small" id="vif-msg"></div>` : `<p class="muted small">${t('Загружает владелец.')}</p>`}
    </article>`;
  const $f = document.getElementById('vif-f');
  if (!$f) return;
  $f.onchange = async () => {
    const $m = document.getElementById('vif-msg');
    const files = [...$f.files];
    const known = new Set(VIF_FILES.map(f => f.name));
    const ok = [], skip = [], bad = [];
    $f.disabled = true;
    for (const file of files) {
      if (!known.has(file.name)) { skip.push(file.name); continue; }
      $m.textContent = t('Загружаю {f}…', { f: file.name });
      const { error: e } = await ctx.sb.storage.from(BUCKET).upload(file.name, file, { upsert: true, contentType: 'image/png', cacheControl: '3600' });
      if (e) bad.push(`${file.name}: ${e.message}`); else { ok.push(file.name); if (urls.has(file.name)) { URL.revokeObjectURL(urls.get(file.name)); urls.delete(file.name); } }
    }
    const out = [t('Загружено: {n}.', { n: ok.length })];
    if (skip.length) out.push(t('Пропущено (имя не из списка): {f}.', { f: skip.join(', ') }));
    if (bad.length) out.push(t('Не загрузились: {f}.', { f: bad.join('; ') }));
    await showVif($view);
    const $m2 = document.getElementById('vif-msg');
    if ($m2) { $m2.textContent = out.join(' '); $m2.classList.toggle('bad', !!bad.length); }
  };
}
