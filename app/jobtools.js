// WWDC · «чем» в чек-листе наряда (jobtools.js, 0.16; 0.21 — лестница по остроте): режим «функции + средства».
// Как лист «Печать_средства» в AppSheet: по пункту — материалы детали (или «только <материал>»),
// по каждому материалу — функции пункта и средства к ним. Отличия от AppSheet:
//   * средства — с МОЕЙ ПОЛКИ (в наличии, кол-во > 0); нет на полке — «на полке нет · в базе: …»;
//   * лестница (0.21, решено 19.12: замен и таблиц лестниц нет) — строки места по остроте:
//     мягкие · … › сильнее · … › «крайний случай: …» (острота 3); внутри ступени — основной, потом
//     допустимый «(доп.)», по названию; не оценённые — как мягкие;
//   * «нельзя» — средства полки с функцией пункта, которым этот материал / поверхность запрещены;
//   * «осторожно … не крепче 1:N» у средства на этом месте — «, не крепче 1:N»;
//   * материалы с одинаковой строкой сливаются: «пластик, винил — …».
// Чистые функции: данные приходят готовыми (каталог из app.js + справочники из jobprint.js).

import { strOf } from './strength.js';
import { t, rm, txp } from './i18n.js';   // 0.47; 0.51 — материалы по-английски

const FN_ORDER = ['RW','WW','DA','QDE','QDI','GL','CL','APC','PW','DEC','PREP','CLN','DRS','PROT','POL','MF','ODR'];
export const UPHOLSTERY = ['кожа', 'ткань', 'алькантара'];   // отсеиваются по машине, как в AppSheet («Материалы салона»)

export const shortName = n => String(n || '').replace(/\s*\([^)]*\)/g, '').trim();
const r1 = n => n === 0 ? t('без разб.') : '1:' + n;
export function ratioText(a) {
  if (a.ratio_note) return txp(a, 'ratio_note');   // 0.52
  if (a.is_rtu) return t('без разб.');                  // на бумаге — как в AppSheet, не «RTU»
  const w = a.ratio_weak, s = a.ratio_strong;
  if (w == null && s == null) return '';
  if (w == null) return t('до {r}', { r: r1(s) });
  if (s == null || w === s) return r1(w);
  return r1(w) + '–' + r1(s);                       // от слабой к крепкой
}

// ref: { db (каталог: list, surfaces), items: Map(schedule_item_id → {zone_id, part_id, only_material_id}),
//        partMats: Map(part_id → [material_id…]), carMats: Set(material_id) | null,
//        zoneName: Map, matName: Map }
export function makeTools(ref) {
  const prods = ref.db.list.filter(p => !p.archived_at);
  const surfOf = (zid, mid) => ref.db.surfaces.find(s => s.zone?.id === zid && s.material?.id === mid);
  const onShelf = p => !!p?.onShelf;
  const ROLE = { 'основной': 0, 'допустимый': 1 };

  // один пункт наряда → строки по материалам: [{mat, text}] (пусто — у пункта нет функций или материалов)
  return function toolsFor(ji) {
    const fns = String(ji.functions || '').split(',').map(s => s.trim()).filter(Boolean)
      .sort((a, b) => FN_ORDER.indexOf(a) - FN_ORDER.indexOf(b));
    const si = ji.schedule_item_id ? ref.items.get(ji.schedule_item_id) : null;
    if (!fns.length || !si || !si.zone_id) return [];
    const zone = ref.zoneName.get(si.zone_id);
    let mats = si.only_material_id ? [si.only_material_id] : (ref.partMats.get(si.part_id) || []);
    mats = mats.filter(m => !(UPHOLSTERY.includes(ref.matName.get(m)) && ref.carMats && !ref.carMats.has(m)));
    const out = [];
    for (const mid of mats) {
      const mname = ref.matName.get(mid);
      const surf = surfOf(si.zone_id, mid);
      const fparts = [];
      for (const fn of fns) {
        const bits = [];
        const apps = surf ? prods.flatMap(p => p.apps
          .filter(a => a.function_code === fn && a.surface_id === surf.id)
          .map(a => ({ p, a }))) : [];
        const mine = apps.filter(x => onShelf(x.p))
          .sort((x, y) => strOf(x.a) - strOf(y.a) || (ROLE[x.a.role] ?? 9) - (ROLE[y.a.role] ?? 9) || x.p.name.localeCompare(y.p.name, 'ru'));
        const seen = new Set(), steps = new Map();             // острота → [текст…]
        for (const { p, a } of mine) {
          const r = ratioText(a), k = p.id + '|' + r;
          if (seen.has(k)) continue; seen.add(k);
          const care = p.restr.find(x => x.kind === 'осторожно' && x.max_strength && (x.material?.id === mid || x.surface?.id === surf?.id));
          const tx = `${shortName(p.name)}${r ? ' ' + r : ''}${a.role === 'допустимый' ? ' ' + t('(доп.)') : ''}${care ? ', ' + t('не крепче 1:{n}', { n: care.max_strength }) : ''}`;
          const lv = strOf(a);
          if (!steps.has(lv)) steps.set(lv, []);
          steps.get(lv).push(tx);
        }
        const soft = [1, 2].filter(lv => steps.has(lv)).map(lv => steps.get(lv).join(' · '));
        if (soft.length) bits.push(soft.join(' › '));
        if (steps.has(3)) bits.push(`${soft.length ? '› ' : ''}${t('крайний случай: {p}', { p: steps.get(3).join(' · ') })}`);
        if (!bits.length) {
          const base = [...new Set(apps.map(x => x.p))].filter(p => !onShelf(p));
          if (!base.length) continue;                                  // в базе нет — функцию не пишем
          const names = base.map(p => shortName(p.name)).sort((a, b) => a.localeCompare(b, 'ru'));
          bits.push(t('на полке нет · в базе: {p}', { p: names.slice(0, 3).join(', ') }) + (names.length > 3 ? ' ' + t('и ещё {n}', { n: names.length - 3 }) : ''));
        }
        fparts.push(`${fn}: ${bits.join(' ')}`);
      }
      // нельзя: средства полки с функцией пункта, которым этот материал / поверхность запрещены
      const no = prods.filter(p => onShelf(p) && p.codes?.some(c => fns.includes(c)) &&
        p.restr.some(r => r.kind === 'нельзя' && (r.material?.id === mid || (surf && r.surface?.id === surf.id))))
        .map(p => shortName(p.name)).sort((a, b) => a.localeCompare(b, 'ru'));
      if (!fparts.length && !no.length) { out.push({ mat: rm(mname), text: t('средств в базе нет') }); continue; }
      out.push({ mat: rm(mname), text: fparts.join('; '), no });
    }
    // одинаковые строки разных материалов — одной: «пластик, винил — …»
    const merged = [];
    for (const x of out) {
      const k = x.text + '|' + (x.no || []).join(',');
      const m = merged.find(y => y.k === k);
      if (m) m.mat += ', ' + x.mat; else merged.push({ ...x, k });
    }
    return merged.map(({ k, ...x }) => x);
  };
}
