// WWDC · «чем» в чек-листе наряда (jobtools.js, 0.16): режим печати «функции + средства».
// Как лист «Печать_средства» в AppSheet: по пункту — материалы детали (или «только <материал>»),
// по каждому материалу — функции пункта и средства к ним. Отличия от AppSheet:
//   * средства — с МОЕЙ ПОЛКИ (в наличии, кол-во > 0); нет на полке — «на полке нет · в базе: …»;
//   * лестница (CLN в салоне и багажнике) — по полке: ступень без средства пропускается,
//     на её место — замена «если нет» / «простая» с полки, с пометкой «вместо …»;
//   * «нельзя» — средства полки с функцией пункта, которым этот материал / поверхность запрещены;
//   * кожа «крайний случай» — из ограничений «осторожно» с «не крепче 1:N»;
//   * материалы с одинаковой строкой сливаются: «пластик, винил — …».
// Чистые функции: данные приходят готовыми (каталог из app.js + справочники из jobprint.js).

const FN_ORDER = ['RW','WW','DA','QDE','QDI','GL','CL','APC','PW','DEC','PREP','CLN','DRS','PROT','POL','MF','ODR'];
export const UPHOLSTERY = ['кожа', 'ткань', 'алькантара'];   // отсеиваются по машине, как в AppSheet («Материалы салона»)
const LADDER_ZONES = ['Салон', 'Багажник'];
const STD_COND = 'не справляется → следующая ступень';
const SUB_KINDS = ['если нет', 'простая'];

export const shortName = n => String(n || '').replace(/\s*\([^)]*\)/g, '').trim();
const r1 = n => n === 0 ? 'без разб.' : '1:' + n;
export function ratioText(a) {
  if (a.ratio_note) return a.ratio_note;
  if (a.is_rtu) return 'без разб.';                  // на бумаге — как в AppSheet, не «RTU»
  const w = a.ratio_weak, s = a.ratio_strong;
  if (w == null && s == null) return '';
  if (w == null) return 'до ' + r1(s);
  if (s == null || w === s) return r1(w);
  return r1(w) + '–' + r1(s);                       // от слабой к крепкой
}

// ref: { db (каталог: list, surfaces), items: Map(schedule_item_id → {zone_id, part_id, only_material_id}),
//        partMats: Map(part_id → [material_id…]), ladders: [{id, mats:Set(material_id), steps:[…]}],
//        subs: [{product_id, substitute_id, kind}], carMats: Set(material_id) | null,
//        zoneName: Map, matName: Map }
export function makeTools(ref) {
  const prods = ref.db.list.filter(p => !p.archived_at);
  const byId = new Map(prods.map(p => [p.id, p]));
  const surfOf = (zid, mid) => ref.db.surfaces.find(s => s.zone?.id === zid && s.material?.id === mid);
  const onShelf = p => !!p?.onShelf;

  // ступень лестницы → средство с полки (само или замена)
  function stepProduct(pid) {
    const p = byId.get(pid);
    if (onShelf(p)) return { p };
    const s = ref.subs.filter(x => x.product_id === pid && SUB_KINDS.includes(x.kind))
      .map(x => byId.get(x.substitute_id)).find(onShelf);
    return s ? { p: s, instead: p } : null;
  }

  function ladderText(lad, mid) {
    const steps = [...lad.steps].sort((a, b) => a.step_no - b.step_no);
    const used = new Set(), parts = [], notes = new Set(), seenStep = new Set();
    let prev = null;
    for (const st of steps) {
      const sp = stepProduct(st.product_id);
      if (!sp) continue;
      const dup = sp.p.id + '@' + st.ratio;                      // замена уже стоит с этой пропорцией — ступень не повторять
      if (seenStep.has(dup)) continue;
      seenStep.add(dup); used.add(sp.p.id);
      const key = sp.p.id + '|' + (sp.instead?.id || '');
      const r = st.ratio != null ? r1(st.ratio) : '';
      parts.push(key === prev ? r : `${shortName(sp.p.name)}${sp.instead ? ` (вместо ${shortName(sp.instead.name)})` : ''}${r ? ' ' + r : ''}`);
      prev = key;
      for (let c of String(st.condition || '').split(';').map(x => x.trim()).filter(Boolean)) {
        if (c === STD_COND || /^замена(\s|$)/i.test(c)) continue;       // замену уже сделала полка
        notes.add(c);
      }
    }
    // крайний случай: «осторожно» с «не крепче 1:N» на этот материал — у средств полки
    const ext = prods.filter(p => onShelf(p) && !used.has(p.id))
      .map(p => [p, p.restr.find(r => r.kind === 'осторожно' && r.max_strength && r.material?.id === mid)]).filter(x => x[1]);
    let t = parts.length ? 'лестница ' + parts.join(' → ') + (notes.size ? ` (${[...notes].join('; ')})` : '') : '';
    if (ext.length) {
      const mx = Math.max(...ext.map(x => x[1].max_strength));
      t += (t ? ' · ' : '') + `крайний случай: ${ext.map(x => shortName(x[0].name)).join(' / ')} не крепче 1:${mx}`;
    }
    return { text: t, used };
  }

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
        let ladUsed = new Set();
        const lad = fn === 'CLN' && LADDER_ZONES.includes(zone) ? ref.ladders.find(l => l.mats.has(mid)) : null;
        if (lad) { const lt = ladderText(lad, mid); if (lt.text) bits.push(lt.text); ladUsed = lt.used; }
        const apps = surf ? prods.flatMap(p => p.apps
          .filter(a => a.function_code === fn && a.surface_id === surf.id && (a.role === 'основной' || a.role === 'допустимый'))
          .map(a => ({ p, a }))) : [];
        const mine = apps.filter(x => onShelf(x.p) && !ladUsed.has(x.p.id))
          .sort((x, y) => (x.a.role === 'допустимый') - (y.a.role === 'допустимый') || x.p.name.localeCompare(y.p.name, 'ru'));
        const seen = new Set();
        for (const { p, a } of mine) {
          const r = ratioText(a), k = p.id + '|' + r;
          if (seen.has(k)) continue; seen.add(k);
          const care = p.restr.find(x => x.kind === 'осторожно' && x.max_strength && (x.material?.id === mid || x.surface?.id === surf?.id));
          bits.push(`${shortName(p.name)}${r ? ' ' + r : ''}${a.role === 'допустимый' ? ' (доп.)' : ''}${care ? `, не крепче 1:${care.max_strength}` : ''}`);
        }
        if (!bits.length) {
          const base = [...new Set(apps.map(x => x.p))].filter(p => !onShelf(p));
          if (!base.length) continue;                                  // в базе нет — функцию не пишем
          const names = base.map(p => shortName(p.name)).sort((a, b) => a.localeCompare(b, 'ru'));
          bits.push(`на полке нет · в базе: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` и ещё ${names.length - 3}` : ''}`);
        }
        fparts.push(`${fn}: ${bits.join(' · ')}`);
      }
      // нельзя: средства полки с функцией пункта, которым этот материал / поверхность запрещены
      const no = prods.filter(p => onShelf(p) && p.codes?.some(c => fns.includes(c)) &&
        p.restr.some(r => r.kind === 'нельзя' && (r.material?.id === mid || (surf && r.surface?.id === surf.id))))
        .map(p => shortName(p.name)).sort((a, b) => a.localeCompare(b, 'ru'));
      if (!fparts.length && !no.length) { out.push({ mat: mname, text: 'средств в базе нет' }); continue; }
      out.push({ mat: mname, text: fparts.join('; '), no });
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
