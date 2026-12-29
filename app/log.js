// WWDC · «Клуб › Журнал» (log.js, 0.58): кто и что менял в общем. SQL не нужен: audit_log пишет база (02), читают редакторы.
// Решено с пользователем 29.12:
//   * видят владелец и модераторы; только просмотр — кнопки «вернуть как было» нет;
//   * одно сохранение — одна запись: у строк одной транзакции общее changed_at;
//   * правки без автора — «через SQL»; массовая — одна свёрнутая запись;
//   * сохранения, где по существу ничего не изменилось, не показываются;
//   * удалённая запись «Практики» — только факт: текст скрыт и у прежних её правок (в базе он редакторам доступен).
// 0.59: история одного средства (#/log/p/<код>, ссылка внизу карточки) — паспорт, «Применение», ограничения; по id, не по названию; без цен.
// 0.61: то же у процедуры, пункта регламента и инструмента — #/log/proc/<код>, #/log/item/<код>, #/log/eq/<id>; что входит — в SOLO.
// Незнакомая таблица или столбец показываются под именем из базы — новое не потеряется, а подпись дописать в TB / F.

import { t, tc, rz, rm, rp, ra, rs, rw, rf, rsurf } from './i18n.js';
import { NA_FIELDS } from './gaps.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const ctx = { sb: null, all: null, role: null };
export function setLogCtx(c) { Object.assign(ctx, c); }

const PAGE = 500, SHOW = 30, MANY = 3;          // строк за запрос; записей за раз; больше стольких предметов — массовая
const SECTS = [['products', 'Средства'], ['sched', 'Регламент'], ['proc', 'Процедуры'], ['eq', 'Инструменты'], ['kb', 'Знания'], ['ref', 'Справочники']];
// таблица → раздел и слово
const TB = {
  products: ['products', 'средство'], applications: ['products', '«Применение»'], restrictions: ['products', 'ограничения'],
  schedule_items: ['sched', 'пункт регламента'], schedule_item_functions: ['sched', 'функции'], schedule_item_methods: ['sched', 'способы мойки'], schedule_item_codes: ['sched', 'коды осмотра'],
  procedures: ['proc', 'процедура'], procedure_steps: ['proc', 'шаги'], procedure_coverage: ['proc', 'привязка'],
  equipment: ['eq', 'инструмент'], equipment_procedures: ['eq', 'инструменты и процедуры'], equipment_products: ['eq', 'средства'],
  brands: ['kb', 'производитель'], suppliers: ['kb', 'магазин'], prices: ['kb', 'цена'], channels: ['kb', 'канал или сайт'], kb_links: ['kb', '«Интересное»'],
  practice_posts: ['kb', '«Практика»'], practice_links: ['kb', 'к чему относится'],
  functions: ['ref', 'функция'], zones: ['ref', 'зона'], materials: ['ref', 'материал'], surfaces: ['ref', 'материалы зоны'], parts: ['ref', 'деталь'],
  part_materials: ['ref', 'материалы детали'], actions: ['ref', 'действие'], action_functions: ['ref', 'функции действия'],
  inspection_codes: ['ref', 'код осмотра'], wash_methods: ['ref', 'способ мойки'], stages: ['ref', 'этап'],
  label_sizes: ['ref', 'размер этикетки'], container_types: ['ref', 'вид тары'],
};
const word = tb => TB[tb] ? t(TB[tb][1]) : tb;
// столбец → подпись (порядок — как показывать)
const F = {
  code: 'Код', brand_id: 'Бренд', title: 'Название', name: 'Название', full_name: 'Полное название', meaning: 'Значение', grp: 'Группа',
  kind: 'Вид', status: 'Статус', form: 'Форма', function_code: 'Функция', zone_id: 'Зона', part_id: 'Деталь', material_id: 'Материал', surface_id: 'Место', action_id: 'Действие',
  stage: 'Этап', only_material_id: 'Только материал', for_vehicle: 'Для кого', mandatory_from: '☐ обязательно с', optional_from: '◯ по необходимости с', seasonal_mandatory: 'Обязательно (сезонный)', sort: 'Порядок',
  role: 'Роль', is_rtu: 'RTU', ratio: 'Пропорция', ratio_note: 'Пропорция словами', max_strength: 'Не крепче', strength: 'Шаг', start_hint: 'Начинать с', comment: 'Комментарий',
  dilutable: 'Разводится', maker_ratio: 'Пропорция производителя', ph: 'pH', ph_high: 'pH до', ph_neutral: 'pH нейтральный',
  pol_class: 'Класс полироли', pol_cut: 'Cut', pol_gloss: 'Gloss',
  description: 'Описание', usage: 'Способ применения', safety: 'Меры безопасности', purpose: 'Назначение', covers: 'Что охватывает', needs: 'Что нужно', duration: 'Время', attention: 'Внимание',
  step_no: 'Шаг №', body: 'Текст', tags: 'Метки', suitable_when: 'Когда подходит', note: 'Заметка', na: 'Не применимо',
  source: 'Источник', source_none: 'Без источника', discontinued: 'Снято с производства',
  product_id: 'Средство', equipment_id: 'Инструмент', procedure_id: 'Процедура', supplier_id: 'Магазин', channel_id: 'Канал или сайт',
  volume_ml: 'Объём', unit: 'Единица', price_eur: 'Цена, €', stock: 'Наличие', sku: 'Артикул', price_date: 'Дата цены', free_shipping_from: 'Бесплатная доставка от, €', contact: 'Контакт', url: 'Ссылка',
  parent_id: 'Дополнение к записи', changed_on: 'Изменено по существу', checked_at: 'Сверено с производителем', checked_url: 'Сверено по', checked_by: 'Кто сверял',
  request_id: 'По заявке №', proposed_by: 'Предложил', author_id: 'Автор', archived_at: 'В архиве',
};
const ORD = Object.keys(F);
const SKIP = new Set(['id', 'updated_at', 'updated_by', 'created_at', 'edited_at', 'added_at', 'per_l_eur', 'post_id', 'item_id']);
const DICT = new Set(['kind', 'status', 'form', 'for_vehicle', 'role', 'unit']);         // значения-списки: переводятся на экране
const DATES = new Set(['changed_on', 'checked_at', 'price_date']);
const LEVEL = { 1: 'неделя', 2: '2 недели', 3: 'месяц' };
const label = k => /_en$/.test(k) && F[k.slice(0, -3)] ? `${t(F[k.slice(0, -3)])} (EN)` : F[k] ? t(F[k]) : k;
const ordOf = k => { const i = ORD.indexOf(k.replace(/_en$/, '')); return i < 0 ? 999 : i + (/_en$/.test(k) ? .5 : 0); };

const pad = n => String(n).padStart(2, '0');
const day = d => { const x = new Date(d); return isNaN(x) ? String(d) : `${pad(x.getDate())}.${pad(x.getMonth() + 1)}.${x.getFullYear()}`; };
const hm = d => { const x = new Date(d); return `${pad(x.getHours())}:${pad(x.getMinutes())}`; };

// ---------------------------------------------------------------- названия вместо номеров
let N = null;           // таблица → Map(ключ → строка); живые
let gone = null;        // то же для удалённых — из журнала
const keyCol = tb => tb === 'functions' || tb === 'inspection_codes' ? 'code' : 'id';
async function loadNames() {
  const want = { products: 'id, code, name', brands: 'id, name', functions: 'code, name', zones: 'id, name', materials: 'id, name', surfaces: 'id, zone_id, material_id',
    parts: 'id, name, zone_id', actions: 'id, name', wash_methods: 'id, name', inspection_codes: 'code, meaning', stages: 'id, name', suppliers: 'id, name', channels: 'id, name',
    equipment: 'id, name', procedures: 'id, code, name', schedule_items: 'id, code, zone_id, part_id, action_id', practice_posts: 'id, title, parent_id', members: 'user_id, display_name' };
  const ks = Object.keys(want), got = await Promise.all(ks.map(k => ctx.all(k, want[k]).catch(() => [])));
  const n = {};
  ks.forEach((k, i) => { n[k] = new Map(got[i].map(r => [String(k === 'members' ? r.user_id : r[keyCol(k)]), r])); });
  const g = {};
  const del = await ctx.all('audit_log', 'id, table_name, old_row', q => q.eq('op', 'DELETE').in('table_name', ks.filter(k => k !== 'practice_posts' && k !== 'members')).order('id'));
  for (const r of del) if (r.old_row) (g[r.table_name] ||= new Map()).set(String(r.old_row[keyCol(r.table_name)]), r.old_row);
  N = n; gone = g;
}
const live = (tb, id) => N[tb]?.get(String(id));
const find = (tb, id) => live(tb, id) || gone[tb]?.get(String(id));
const no = id => `№ ${id}`;
const nameOf = (tb, id) => find(tb, id)?.name || no(id);
const surfOf = id => { const s = find('surfaces', id); return s ? rsurf(nameOf('zones', s.zone_id), nameOf('materials', s.material_id)) : `${t('место')} ${no(id)}`; };
const fnOf = c => `${c} ${rf(c, find('functions', c)?.name || '')}`.trim();
const who = id => id ? live('members', id)?.display_name || t('бывший участник') : t('через SQL');
const itemName = r => { const s = find('schedule_items', r.id) || {}; const x = { ...s, ...r };
  return [x.code, [x.action_id ? ra(nameOf('actions', x.action_id)) : '', x.part_id ? rp(nameOf('parts', x.part_id)) : x.zone_id ? rz(nameOf('zones', x.zone_id)) : ''].filter(Boolean).join(': ')].filter(Boolean).join(' · '); };
const hiddenPost = id => !live('practice_posts', id);        // записи нет — её текст не показываем нигде

const REFV = {        // столбец-ссылка → название
  brand_id: v => nameOf('brands', v), zone_id: v => rz(nameOf('zones', v)), part_id: v => rp(nameOf('parts', v)), material_id: v => rm(nameOf('materials', v)),
  only_material_id: v => rm(nameOf('materials', v)), surface_id: surfOf, action_id: v => ra(nameOf('actions', v)), function_code: fnOf, stage: v => rs(v),
  product_id: v => nameOf('products', v), equipment_id: v => nameOf('equipment', v), procedure_id: v => procName(v), supplier_id: v => nameOf('suppliers', v),
  channel_id: v => nameOf('channels', v), wash_method_id: v => rw(nameOf('wash_methods', v)), proposed_by: v => who(v), author_id: v => who(v),
  parent_id: v => live('practice_posts', v)?.title || no(v),
};
const procName = id => { const p = find('procedures', id); return p ? [p.code, p.name].filter(Boolean).join(' · ') : no(id); };
const one = n => Number(n) === 0 ? t('без разбавления') : `1:${n}`;
const empty = v => v == null || v === '' || (Array.isArray(v) && !v.length);
function show(k, v) {
  if (k === 'archived_at') return v ? t('да') : tc('нет', 'журнал');
  if (empty(v)) return '—';
  if (REFV[k]) return REFV[k](v);
  if (typeof v === 'boolean') return v ? t('да') : tc('нет', 'журнал');
  if (k === 'mandatory_from' || k === 'optional_from') return LEVEL[v] ? t(LEVEL[v]) : String(v);
  if (k === 'max_strength') return one(v);
  if (k === 'na') return v.map(x => t(NA_FIELDS.find(f => f.k === x)?.t || x)).join(', ');
  if (DATES.has(k)) return day(String(v).length === 10 ? v + 'T00:00:00' : v);
  if (k === 'stock') return tc(String(v), 'наличие');
  if (DICT.has(k)) return t(String(v));
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return typeof v === 'number' ? String(v).replace('.', ',') : String(v);
}

// строка из журнала → поля для сравнения: пропорция — одним полем, служебное убрано
function flat(tb, r) {
  if (!r) return {};
  const o = { ...r };
  for (const k of SKIP) delete o[k];
  if ('ratio_weak' in o || 'ratio_strong' in o) {
    const w = o.ratio_weak, s = o.ratio_strong;
    o.ratio = w == null && s == null ? null : w == null || s == null || w === s ? one(w ?? s) : `${one(w)} – ${one(s)}`;
    delete o.ratio_weak; delete o.ratio_strong;
  }
  return o;
}
const same = (a, b) => (empty(a) && empty(b)) || JSON.stringify(a) === JSON.stringify(b);
function diff(tb, a, b) {
  const x = flat(tb, a), y = flat(tb, b);
  // столбца в одном из снимков нет вовсе — это менялось устройство базы, а не запись
  let ks = Object.keys(x).filter(k => k in y && !same(x[k], y[k]));
  if (ks.includes('name') && (ks.includes('title') || ks.includes('brand_id'))) ks = ks.filter(k => k !== 'name');   // полное имя собирает база
  return ks.sort((p, q) => ordOf(p) - ordOf(q)).map(k => [k, x[k], y[k]]);
}

// ---------------------------------------------------------------- строки одного сохранения → предметы
const canon = r => { const o = { ...r }; for (const k of SKIP) if (k !== 'post_id' && k !== 'item_id') delete o[k]; return JSON.stringify(Object.entries(o).sort(([a], [b]) => a < b ? -1 : 1)); };
// правка, где сменился только порядок
const onlySort = r => r.op === 'UPDATE' && r.d?.length === 1 && r.d[0][0] === 'sort';
const stepKey = r => r.table_name === 'procedure_steps' && `${(r.old_row || r.new_row)?.procedure_id}|${(r.old_row || r.new_row)?.step_no}`;
function squash(rows) {
  rows = [...rows].sort((a, b) => a.id - b.id).map(r => ({ ...r }));
  // одна строка тронута несколько раз — было из первой, стало из последней
  const out = [], by = new Map();
  for (const r of rows) {
    const src = r.op === 'DELETE' ? r.old_row : r.new_row, id = src?.id ?? src?.code, k = id == null ? null : `${r.table_name}|${id}`;
    const p = k && by.get(k);
    if (p && !p.off && p.op !== 'DELETE') {
      if (r.op === 'UPDATE') { p.new_row = r.new_row; continue; }
      if (r.op === 'DELETE') { if (p.op === 'INSERT') { p.off = true; continue; } p.op = 'DELETE'; p.new_row = r.new_row; continue; }
    }
    if (k) by.set(k, r);
    out.push(r);
  }
  // переписано заново (удалить + внести то же) — не правка; шаг с тем же номером — правка шага
  const ins = out.filter(r => r.op === 'INSERT' && !r.off);
  for (const r of out) {
    if (r.op !== 'DELETE' || r.off || !r.old_row) continue;
    const c = canon(r.old_row), twin = ins.find(i => !i.off && !i.used && i.table_name === r.table_name && canon(i.new_row) === c);
    if (twin) { twin.off = r.off = true; continue; }
    const sk = stepKey(r), st = sk && ins.find(i => !i.off && !i.used && stepKey(i) === sk);
    if (st) { st.used = true; st.op = 'UPDATE'; st.old_row = r.old_row; r.off = true; }
  }
  let res = out.filter(r => !r.off).filter(r => r.op !== 'UPDATE' || (r.d = diff(r.table_name, r.old_row, r.new_row)).length);
  // сдвиг порядка у соседей при вставке пункта — не правка этих пунктов
  if (res.some(r => !onlySort(r))) res = res.filter(r => !onlySort(r));
  return res;
}
function rootOf(r, procs) {
  const x = (r.op === 'DELETE' ? r.old_row : r.new_row) || {}, tb = r.table_name;
  switch (tb) {
    case 'applications': case 'restrictions': return ['products', x.product_id];
    case 'schedule_item_functions': case 'schedule_item_methods': case 'schedule_item_codes': return ['schedule_items', x.item_id];
    case 'procedure_steps': case 'procedure_coverage': return ['procedures', x.procedure_id];
    case 'equipment_products': return ['equipment', x.equipment_id];
    case 'equipment_procedures': return procs.has(String(x.procedure_id)) ? ['procedures', x.procedure_id] : ['equipment', x.equipment_id];
    case 'kb_links': return x.brand_id ? ['brands', x.brand_id] : x.supplier_id ? ['suppliers', x.supplier_id] : ['channels', x.channel_id];
    case 'practice_links': return ['practice_posts', x.post_id];
    case 'surfaces': return ['zones', x.zone_id];
    case 'part_materials': return ['parts', x.part_id];
    case 'action_functions': return ['actions', x.action_id];
    case 'prices': return ['prices', x.product_id ? 'p' + x.product_id : 'e' + x.equipment_id];
    default: return [tb, x[keyCol(tb)] ?? r.row_key];
  }
}
function build(rows, solo) {
  const list = squash(rows), objs = new Map();
  const procs = new Set(rows.filter(r => r.table_name === 'procedures').map(r => String((r.new_row?.id != null ? r.new_row : r.old_row)?.id)));
  for (const r of list) {
    const [tb, id] = solo ? [solo.tb, solo.id] : rootOf(r, procs), k = `${tb}|${id}`;
    let o = objs.get(k);
    if (!o) objs.set(k, o = { tb, id, sect: TB[tb]?.[0] || '', main: null, kids: [] });
    if (r.table_name === tb && tb !== 'prices') o.main = r; else o.kids.push(r);
  }
  for (const o of objs.values()) {
    const s = o.main && { ...(o.main.old_row || {}), ...(o.main.op === 'DELETE' ? {} : o.main.new_row) };
    o.title = titleOf(o, s || {});
    o.find = [o.title, o.main?.old_row?.name, o.main?.new_row?.name].filter(Boolean).join(' ').toLowerCase();
    if (o.tb === 'practice_posts' && hiddenPost(o.id)) o.find = '';
    o.href = hrefOf(o);
    o.verb = verbOf(o);
  }
  return [...objs.values()];
}
function titleOf(o, s) {
  const { tb, id } = o;
  if (tb === 'practice_posts') {
    if (hiddenPost(id)) return t('запись удалена, текст скрыт');
    const p = live('practice_posts', id), up = p.parent_id && live('practice_posts', p.parent_id);
    return p.title || (up?.title ? t('дополнение к «{a}»', { a: up.title }) : no(id));
  }
  if (tb === 'prices') return id[0] === 'p' ? nameOf('products', id.slice(1)) : nameOf('equipment', id.slice(1));
  if (tb === 'schedule_items') return itemName({ id, ...pick(s, ['code', 'zone_id', 'part_id', 'action_id']) }) || no(id);
  if (tb === 'procedures') return s.name ? [s.code, s.name].filter(Boolean).join(' · ') : procName(id);
  if (tb === 'functions') return fnOf(String(id));
  if (tb === 'inspection_codes') return [id, s.meaning || find(tb, id)?.meaning].filter(Boolean).join(' · ');
  const nm = s.name || find(tb, id)?.name;
  if (!nm) return no(id);
  return tb === 'zones' ? rz(nm) : tb === 'materials' ? rm(nm) : tb === 'parts' ? rp(nm) : tb === 'actions' ? ra(nm) : tb === 'wash_methods' ? rw(nm) : tb === 'stages' ? rs(nm) : nm;
}
const pick = (o, ks) => Object.fromEntries(ks.filter(k => o[k] != null).map(k => [k, o[k]]));
function hrefOf({ tb, id }) {
  if (tb === 'prices') return live(id[0] === 'p' ? 'products' : 'equipment', id.slice(1)) ? '#/kb/prices' : '';
  const r = live(tb, id);
  if (!r) return '';
  switch (tb) {
    case 'products': return `#/p/${r.code}`;
    case 'procedures': return `#/proc/${r.code}`;
    case 'schedule_items': return `#/items/${r.code}`;
    case 'equipment': return `#/eq/${id}`;
    case 'practice_posts': return `#/practice/${r.parent_id || id}`;
    case 'brands': return `#/kb/b/${id}`;
    case 'suppliers': return `#/kb/s/${id}`;
    case 'channels': return `#/kb/c/${id}`;
    case 'zones': return `#/ref/zones/${id}`;
    case 'parts': return r.zone_id ? `#/ref/zones/${r.zone_id}` : '';
    default: return `#/ref/${tb}`;
  }
}
function verbOf(o) {
  const m = o.main, only = op => !m && o.kids.length && o.kids.every(r => r.op === op);
  if (m?.op === 'INSERT' || (o.tb === 'prices' && only('INSERT'))) return 'внесение';
  if (m?.op === 'DELETE' || (o.tb === 'prices' && only('DELETE'))) return 'удаление';
  const a = m?.d?.find(x => x[0] === 'archived_at');
  if (a && !!a[1] !== !!a[2]) return a[2] ? 'в архив' : 'из архива';
  return 'правка';
}
// что изменилось — одной строкой
function brief(o) {
  const out = [];
  if (o.main?.op === 'UPDATE') out.push(...[...new Set(o.main.d.filter(x => x[0] !== 'archived_at').map(x => label(x[0])))]);
  if (o.tb === 'prices' && o.kids.length === 1) return kidTitle(o.kids[0], o)[0];
  const by = new Map();
  for (const r of o.kids) { const c = by.get(r.table_name) || by.set(r.table_name, { INSERT: 0, UPDATE: 0, DELETE: 0 }).get(r.table_name); c[r.op]++; }
  for (const [tb, c] of by) {
    const n = [c.INSERT && `+${c.INSERT}`, c.DELETE && `−${c.DELETE}`, c.UPDATE && t('правок {n}', { n: c.UPDATE })].filter(Boolean).join(', ');
    out.push(o.tb === 'prices' ? n : `${word(tb)}: ${n}`);
  }
  return out.join(' · ');
}

// ---------------------------------------------------------------- подробности
// отличие внутри длинного текста: общее начало и конец — обычным, середина — выделена
function marked(a, b) {
  const x = a.split(/(\s+)/), y = b.split(/(\s+)/);
  let i = 0, j = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++;
  if (!i && !j) return [esc(a), esc(b)];
  const w = z => { const mid = z.slice(i, z.length - j).join(''); return esc(z.slice(0, i).join('')) + (mid.trim() ? `<b class="lg-m">${esc(mid)}</b>` : esc(mid)) + esc(j ? z.slice(-j).join('') : ''); };
  return [w(x), w(y)];
}
function diffHtml(d) {
  return `<dl class="lg-d">${d.map(([k, a, b]) => {
    const [x, y] = marked(show(k, a), show(k, b));
    return `<dt>${esc(label(k))}</dt><dd><span class="lg-t">${t('было')}</span><span class="lg-v muted">${x}</span><span class="lg-t">${t('стало')}</span><span class="lg-v">${y}</span></dd>`;
  }).join('')}</dl>`;
}
function fieldsHtml(tb, row, skip = []) {
  const f = flat(tb, row);
  const ks = Object.keys(f).filter(k => !skip.includes(k) && !empty(f[k]) && f[k] !== false && !(k === 'name' && f.title)).sort((a, b) => ordOf(a) - ordOf(b));
  return ks.length ? `<dl class="lg-d">${ks.map(k => `<dt>${esc(label(k))}</dt><dd><span class="lg-v lg-one">${esc(show(k, f[k]))}</span></dd>`).join('')}</dl>` : '';
}
// подпись вложенной строки и столбцы, которые в ней уже сказаны
function kidTitle(r, o) {
  const x = (r.op === 'DELETE' ? r.old_row : r.new_row) || {};
  switch (r.table_name) {
    case 'applications': case 'procedure_coverage': return [`${fnOf(x.function_code)} · ${surfOf(x.surface_id)}`, ['function_code', 'surface_id', 'product_id', 'procedure_id', 'code']];
    case 'restrictions': return [[t(x.kind || ''), x.surface_id ? surfOf(x.surface_id) : x.material_id ? rm(nameOf('materials', x.material_id)) : ''].filter(Boolean).join(' · '), ['kind', 'surface_id', 'material_id', 'product_id']];
    case 'procedure_steps': return [t('шаг {n}', { n: x.step_no }), ['step_no', 'procedure_id']];
    case 'schedule_item_functions': case 'action_functions': return [fnOf(x.function_code), ['function_code', 'action_id']];
    case 'schedule_item_methods': return [rw(nameOf('wash_methods', x.wash_method_id)), ['wash_method_id']];
    case 'schedule_item_codes': return [[x.code, find('inspection_codes', x.code)?.meaning].filter(Boolean).join(' · '), ['code']];
    case 'equipment_products': return [nameOf('products', x.product_id), ['product_id', 'equipment_id']];
    case 'equipment_procedures': return [o.tb === 'procedures' ? nameOf('equipment', x.equipment_id) : procName(x.procedure_id), ['procedure_id', 'equipment_id']];
    case 'surfaces': case 'part_materials': return [rm(nameOf('materials', x.material_id)), ['material_id', 'zone_id', 'part_id']];
    case 'prices': return [[nameOf('suppliers', x.supplier_id), x.volume_ml ? `${x.volume_ml} ${t(x.unit || 'мл')}` : ''].filter(Boolean).join(' · '), ['supplier_id', 'volume_ml', 'unit', 'product_id', 'equipment_id']];
    case 'practice_links': return [x.product_id ? nameOf('products', x.product_id) : x.equipment_id ? nameOf('equipment', x.equipment_id) : x.procedure_id ? procName(x.procedure_id) : '', ['product_id', 'equipment_id', 'procedure_id']];
    case 'kb_links': return ['', ['brand_id', 'supplier_id', 'channel_id']];
    default: return [no(x.id ?? r.row_key), []];
  }
}
function objBody(o) {
  if (o.tb === 'practice_posts' && hiddenPost(o.id)) return `<p class="muted small">${t('Запись убрали из «Практики» — её текст здесь не показывается.')}</p>`;
  const m = o.main, out = [];
  if (m?.op === 'DELETE' && m.new_row?.['причина']) out.push(`<p>${t('Причина')}: ${esc(m.new_row['причина'])}</p>`);
  if (m) out.push(m.op === 'UPDATE' ? diffHtml(m.d) : fieldsHtml(m.table_name, m.op === 'DELETE' ? m.old_row : m.new_row));
  let last = '';
  for (const r of [...o.kids].sort((a, b) => a.table_name < b.table_name ? -1 : a.table_name > b.table_name ? 1 : a.id - b.id)) {
    if (r.table_name !== last) { last = r.table_name; if (o.tb !== 'prices') out.push(`<h4>${esc(word(last))}</h4>`); }
    const [ttl, skip] = kidTitle(r, o), sign = { INSERT: '+', DELETE: '−', UPDATE: '' }[r.op];
    out.push(`<div class="lg-k"><div class="lg-kt">${sign ? `<b>${sign}</b> ` : ''}${esc(ttl)}</div>${r.op === 'UPDATE' ? diffHtml(r.d) : fieldsHtml(r.table_name, r.op === 'DELETE' ? r.old_row : r.new_row, skip)}</div>`);
  }
  return out.join('');
}
const linkHtml = o => o.href ? `<p class="lg-go"><a href="${esc(o.href)}">${t('Открыть: {a}', { a: esc(o.title) })}</a></p>` : '';
const headHtml = (o, solo) => `<span class="lg-w">${tc(o.verb, 'журнал')}</span>${solo ? '' : ` <span class="muted">· ${esc(word(o.tb))} ·</span> <b>${esc(o.title)}</b>`}${brief(o) ? ` <span class="muted lg-b">${esc(brief(o))}</span>` : ''}`;
function entryHtml(e, i, solo) {
  const many = e.objs.length > MANY;
  let what;
  if (many) {
    const c = new Map(); for (const o of e.objs) c.set(o.tb, (c.get(o.tb) || 0) + 1);
    what = `<div><span class="lg-w">${t('массовая правка')}</span> <span class="muted">${[...c].map(([tb, n]) => `${esc(word(tb))}: ${n}`).join(' · ')} · ${t('строк {n}', { n: e.objs.reduce((a, o) => a + o.kids.length + (o.main ? 1 : 0), 0) })}</span></div>`;
  } else what = e.objs.map(o => `<div>${headHtml(o, solo)}</div>`).join('');
  return `<li><details class="lg-e" data-i="${i}"><summary><span class="lg-h">${hm(e.at)}</span><span class="lg-who">${esc(who(e.by))}</span><div class="lg-what">${what}</div></summary><div class="lg-x"></div></details></li>`;
}
function openEntry(el, e, solo) {
  const $x = el.querySelector('.lg-x');
  if ($x.dataset.on) return;
  $x.dataset.on = 1;
  if (e.objs.length <= MANY) { $x.innerHTML = e.objs.map(o => `${e.objs.length > 1 ? `<h3>${esc(o.title)}</h3>` : ''}${objBody(o)}${solo ? '' : linkHtml(o)}`).join(''); return; }
  $x.innerHTML = e.objs.map((o, j) => `<details class="lg-o" data-j="${j}"><summary>${headHtml(o)}</summary><div></div></details>`).join('');
  $x.querySelectorAll('.lg-o').forEach(d => d.addEventListener('toggle', ev => {
    ev.stopPropagation();
    const $b = d.lastElementChild, o = e.objs[+d.dataset.j];
    if (d.open && !$b.dataset.on) { $b.dataset.on = 1; $b.innerHTML = objBody(o) + linkHtml(o); }
  }));
}

// ---------------------------------------------------------------- чтение ленты порциями
const flt = { who: '', sect: '', q: '' };       // живёт, пока открыта вкладка
const tablesOf = s => Object.keys(TB).filter(k => TB[k][0] === s).concat(s === 'proc' ? ['equipment_procedures'] : s === 'eq' ? ['procedures'] : []);
// история одного предмета: его таблица, чем он назван в адресе, вложенные таблицы и их столбец-ссылка, карточка, что входит, что сказать, если его нет.
// equipment_procedures — и у процедуры, и у инструмента: относится к тому, чья история открыта.
const SOLO = {
  p: { tb: 'products', key: 'code', col: 'product_id', kids: ['applications', 'restrictions'], href: r => `#/p/${r.code}`, title: r => r.name,
    about: 'Паспорт, «Применение» и ограничения этого средства. Цены — в общем журнале.', list: ['#/cat', '← Средства'], none: 'Средства с кодом «{c}» нет.' },
  proc: { tb: 'procedures', key: 'code', col: 'procedure_id', kids: ['procedure_steps', 'procedure_coverage', 'equipment_procedures'], href: r => `#/proc/${r.code}`, title: r => procName(r.id),
    about: 'Паспорт, шаги, привязка и инструменты этой процедуры.', list: ['#/proc', '← Процедуры'], none: 'Процедуры «{c}» нет.' },
  item: { tb: 'schedule_items', key: 'code', col: 'item_id', kids: ['schedule_item_functions', 'schedule_item_methods', 'schedule_item_codes'], href: r => `#/items/${r.code}`, title: r => itemName(r),
    about: 'Паспорт, функции, способы мойки и коды осмотра этого пункта.', list: ['#/items', '← Общий перечень'], none: 'Пункта «{c}» нет (удалён?).' },
  eq: { tb: 'equipment', key: 'id', col: 'equipment_id', kids: ['equipment_products', 'equipment_procedures'], href: r => `#/eq/${r.id}`, title: r => r.name,
    about: 'Паспорт, средства и процедуры этого инструмента. Цены — в общем журнале.', list: ['#/eq', '← Инструменты'], none: 'Такого инструмента нет.' },
};
// всё о предмете: его строка и вложенные (в удалённых — по прежнему снимку)
const ofSolo = ({ tb, id, col, kids }) => { const eq = k => `or(new_row->>${k}.eq.${id},old_row->>${k}.eq.${id})`;
  return `and(table_name.eq.${tb},${eq('id')}),and(table_name.in.(${kids}),${eq(col)})`; };
function reader(solo) {
  let last = null, end = false, buf = [];
  const f = solo ? { who: '', sect: '', q: '' } : { ...flt }, q = f.q.trim().toLowerCase();   // отборы общего журнала к одному предмету не относятся
  const page = async () => {
    let r = ctx.sb.from('audit_log').select('*').order('id', { ascending: false }).limit(PAGE);
    if (last != null) r = r.lt('id', last);
    if (solo) r = r.or(ofSolo(solo));
    if (f.who) r = f.who === 'sql' ? r.is('changed_by', null) : r.eq('changed_by', f.who);
    if (f.sect) r = r.in('table_name', tablesOf(f.sect));
    const { data, error } = await r;
    if (error) throw new Error(error.message);
    if (data.length) last = data[data.length - 1].id;
    if (data.length < PAGE) end = true;
    buf.push(...data);
  };
  const keyOf = r => `${r.changed_at}|${r.changed_by || ''}`;
  const queue = [];
  // у предмета сменился только порядок: если в том же сохранении правили что-то ещё — его лишь подвинули (общий журнал такое тоже не показывает)
  const shifted = async r => squash((await ctx.all('audit_log', '*', q => q.eq('changed_at', r.changed_at).order('id'))).filter(x => keyOf(x) === keyOf(r))).some(x => !onlySort(x));
  return {
    get done() { return end && !buf.length && !queue.length; },
    async next(n) {
      while (queue.length < n && !(end && !buf.length)) {
        if (!end) await page();
        if (!buf.length) break;
        // последнее сохранение порции могло прийти не целиком — ждёт следующей
        const tail = end ? null : keyOf(buf[buf.length - 1]), by = new Map(), rest = [];
        for (const r of buf) { const k = keyOf(r); if (k === tail) { rest.push(r); continue; } (by.get(k) || by.set(k, []).get(k)).push(r); }
        const fresh = [];
        for (const rows of by.values()) {
          let objs = build(rows, solo);
          if (solo && objs[0]?.main && !objs[0].kids.length && onlySort(objs[0].main) && await shifted(rows[0])) continue;
          if (f.sect) objs = objs.filter(o => o.sect === f.sect);
          if (q) objs = objs.filter(o => o.find.includes(q));
          if (objs.length) fresh.push({ at: rows[0].changed_at, by: rows[0].changed_by, objs });
        }
        buf = rest; queue.push(...fresh);            // только целиком: при обрыве связи «Повторить» ничего не потеряет
      }
      return queue.splice(0, n);
    },
  };
}

// ---------------------------------------------------------------- экран
// one — { k: вид из SOLO, key: код или id из адреса }; без него — общий журнал
export async function showLog($v, one = null) {
  if (!['владелец', 'модератор'].includes(ctx.role)) { $v.innerHTML = `<p class="muted pad">${t('Журнал видят владелец и модераторы.')}</p>`; return; }
  $v.innerHTML = `<p class="muted pad">${t('Загрузка…')}</p>`;
  const fail = e => `<div class="notice"><h2>${t('Журнал не загрузился')}</h2><p class="muted">${esc(e.message)}</p></div>`;
  try { await loadNames(); } catch (e) { $v.innerHTML = fail(e); return; }
  let solo = null;
  if (one) {
    const S = SOLO[one.k], r = [...N[S.tb].values()].find(x => String(x[S.key]) === one.key);
    if (!r) { $v.innerHTML = `<a class="back" href="${S.list[0]}">${t(S.list[1])}</a><p>${t(S.none, { c: esc(one.key) })}</p>`; return; }
    solo = { ...S, id: r.id, row: r };
  }
  const people = [...N.members.values()].sort((a, b) => a.display_name.localeCompare(b.display_name, 'ru'));
  if (flt.who && flt.who !== 'sql' && !N.members.has(flt.who)) flt.who = '';
  const opt = (v, n, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(n)}</option>`;
  $v.innerHTML = `<div class="logpage">${solo ? `<a class="back" href="${esc(solo.href(solo.row))}">← ${esc(solo.title(solo.row))}</a><h1 class="ph">${t('История правок')}</h1>
    <p class="muted small">${t(solo.about)} <a href="#/log">${t('весь журнал')}</a></p>` : `<h1 class="ph">${t('Журнал')}</h1>
    <p class="muted small">${t('Кто и что менял в общем. Записывает база сама; править — в карточке.')}</p>
    <div class="pedit lg-f">
      <select id="lg-who" aria-label="${esc(t('Кто'))}">${opt('', t('все люди'), flt.who)}${people.map(m => opt(m.user_id, m.display_name, flt.who)).join('')}${opt('sql', t('через SQL'), flt.who)}</select>
      <select id="lg-sect" aria-label="${esc(t('Раздел'))}">${opt('', t('все разделы'), flt.sect)}${SECTS.map(([k, n]) => opt(k, t(n), flt.sect)).join('')}</select>
      <input type="search" id="lg-q" placeholder="${esc(t('название или код'))}" aria-label="${esc(t('Поиск по названию'))}" value="${esc(flt.q)}">
    </div>`}
    <div id="lg-list"></div><div class="lg-more"><button type="button" class="btn ghost small" id="lg-more" hidden>${t('ещё')}</button></div>
    <div class="err" id="lg-err" role="alert"></div></div>`;
  const $l = $v.querySelector('#lg-list'), $m = $v.querySelector('#lg-more'), $e = $v.querySelector('#lg-err');
  let run = 0, rd = null, list = [], lastDay = '';
  async function more(me) {
    $m.disabled = true; $m.textContent = t('Загрузка…'); $e.textContent = '';
    let got;
    try { got = await rd.next(SHOW); } catch (e) { if (me === run) { $e.textContent = t('Журнал не загрузился') + ': ' + e.message; $m.disabled = false; $m.textContent = t('Повторить'); $m.hidden = false; $l.querySelector('.lg-wait')?.remove(); } return; }
    if (me !== run || !$v.isConnected) return;
    if (!list.length) $l.innerHTML = got.length ? '' : `<p class="muted pad">${t(!solo && (flt.who || flt.sect || flt.q.trim()) ? 'По этому отбору записей нет.' : 'Записей пока нет.')}</p>`;
    for (const e of got) {
      const d = day(e.at);
      if (d !== lastDay) { lastDay = d; $l.insertAdjacentHTML('beforeend', `<h2 class="lg-day">${d}</h2><ul class="lg-l"></ul>`); }
      list.push(e);
      $l.lastElementChild.insertAdjacentHTML('beforeend', entryHtml(e, list.length - 1, !!solo));
      const el = $l.lastElementChild.lastElementChild.firstElementChild;
      el.addEventListener('toggle', () => { if (el.open) openEntry(el, e, !!solo); });
    }
    $m.disabled = false; $m.textContent = t('ещё'); $m.hidden = rd.done;
  }
  const restart = () => { run++; rd = reader(solo); list = []; lastDay = ''; $m.hidden = true; $l.innerHTML = `<p class="muted pad lg-wait">${t('Загрузка…')}</p>`; return more(run); };
  $m.onclick = () => more(run);
  if (solo) { window.scrollTo(0, 0); return restart(); }
  $v.querySelector('#lg-who').onchange = ev => { flt.who = ev.target.value; restart(); };
  $v.querySelector('#lg-sect').onchange = ev => { flt.sect = ev.target.value; restart(); };
  let tm; $v.querySelector('#lg-q').oninput = ev => { flt.q = ev.target.value; clearTimeout(tm); tm = setTimeout(restart, 300); };
  await restart();
}
