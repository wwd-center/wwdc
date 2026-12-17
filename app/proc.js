// WWDC · процедуры (proc.js): список, карточка, печать. Только чтение.
// Данные: procedures, procedure_steps, equipment + equipment_procedures, howtos, procedure_coverage.
// Привязка — функция × поверхность (не бутылка): «Чем» в карточке процедуры — средства, у которых
// в «Применении» есть та же функция на той же поверхности (не замена); сначала с моей полки.
// В карточку средства (app.js) кладётся p.procs — процедуры, где средство подходит.

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const norm = s => String(s ?? '').toLowerCase().replace(/ё/g, 'е');
const ruDate = d => d ? new Date(d).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const num = code => parseInt(String(code).slice(1), 10) || 0;
const isTBA = p => p.status === 'TBA';

// P07, P33 в тексте — ссылкой на процедуру (если такая есть); остальное экранируется.
function linkify(text, known) {
  return esc(text).replace(/\bP\d{2,}\b/g, c => known.has(c) ? `<a class="pref" href="#/proc/${c}">${c}</a>` : c);
}

const FN_ORDER = ['RW','WW','DA','QDE','QDI','GL','CL','APC','PW','DEC','PREP','CLN','DRS','PROT','POL','MF','ODR'];
const ROLE_ORDER = { 'основной': 0, 'допустимый': 1 };
const fnIdx = f => { const i = FN_ORDER.indexOf(f); return i < 0 ? 99 : i; };
const r1 = n => n === 0 ? 'без разб.' : '1:' + n;
function ratioText(a) {                              // как в карточке средства: от слабой к крепкой
  if (a.ratio_note) return a.ratio_note;
  if (a.is_rtu) return 'RTU';
  const w = a.ratio_weak, s = a.ratio_strong;
  if (w == null && s == null) return '—';
  if (w == null || s == null || w === s) return r1(w ?? s);
  return r1(w) + ' … ' + r1(s);
}

export async function loadProcedures(all, cat) {
  const [procs, steps, eq, eqp, howtos, cov] = await Promise.all([
    all('procedures'), all('procedure_steps'), all('equipment'), all('equipment_procedures'), all('howtos'),
    all('procedure_coverage')
  ]);
  const byId = new Map(procs.map(p => [p.id, Object.assign(p, { steps: [], equipment: [], howtos: [], cov: [] })]));
  for (const c of cov) byId.get(c.procedure_id)?.cov.push(c);
  for (const s of steps) byId.get(s.procedure_id)?.steps.push(s);
  const eqById = new Map(eq.map(e => [e.id, e]));
  for (const l of eqp) { const p = byId.get(l.procedure_id), e = eqById.get(l.equipment_id); if (p && e) p.equipment.push(e); }
  for (const h of howtos) byId.get(h.procedure_id)?.howtos.push(h);
  const list = [...byId.values()].filter(p => !p.archived_at).sort((a, b) => num(a.code) - num(b.code));
  for (const p of list) {
    p.steps.sort((a, b) => a.step_no - b.step_no);
    p.equipment.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    p.hay = norm([p.code, p.name, p.covers, p.needs, p.attention, ...p.steps.map(s => s.body),
      ...p.equipment.map(e => e.name)].filter(Boolean).join(' '));
  }
  // «Чем»: функция × поверхность процедуры → строки «Применения» (без замен)
  const appsByKey = new Map();
  for (const prod of cat?.list || []) {
    if (prod.archived_at) continue;
    prod.procs = [];
    for (const a of prod.apps) {
      if (a.role === 'замена') continue;
      const k = a.function_code + '|' + a.surface_id;
      if (!appsByKey.has(k)) appsByKey.set(k, []);
      appsByKey.get(k).push({ prod, a });
    }
  }
  for (const p of list) {
    const fns = new Map();                           // функция → средство → строки
    for (const c of p.cov) {
      for (const { prod, a } of appsByKey.get(c.function_code + '|' + c.surface_id) || []) {
        if (!fns.has(c.function_code)) fns.set(c.function_code, new Map());
        const m = fns.get(c.function_code);
        if (!m.has(prod)) m.set(prod, []);
        m.get(prod).push(a);
        if (!prod.procs.includes(p)) prod.procs.push(p);
      }
    }
    p.fns = [...new Set(p.cov.map(c => c.function_code))].sort((a, b) => fnIdx(a) - fnIdx(b));
    p.using = p.fns.map(fn => ({ fn, items: [...(fns.get(fn) || new Map())].map(([prod, apps]) => ({ prod, apps,
      role: Math.min(...apps.map(a => ROLE_ORDER[a.role] ?? 9)) })) }));
    for (const u of p.using) u.items.sort((a, b) => a.role - b.role || a.prod.name.localeCompare(b.prod.name, 'ru'));
  }
  for (const prod of cat?.list || []) prod.procs?.sort((a, b) => num(a.code) - num(b.code));
  return { list, byCode: new Map(list.map(p => [p.code, p])), fnName: f => cat?.fn?.get(f)?.name || '' };
}

// Строка средства в «Чем»: одна пропорция — просто она; разные — по зонам:
// «моторный отсек, проёмы дверей 1:20; колёса 1:10». Зона делится на материалы, только если
// у её материалов пропорции разные: «колёса (резина) 1:5; колёса (ЛКП, металл) 1:10».
function usingLine(it) {
  const by = new Map(), zoneRatios = new Map();
  for (const a of it.apps) {
    const r = ratioText(a), z = a.surface?.zone?.name || '', m = a.surface?.material?.name || '';
    if (!by.has(r)) by.set(r, new Map());
    const zm = by.get(r);
    if (!zm.has(z)) zm.set(z, []);
    if (m && !zm.get(z).includes(m)) zm.get(z).push(m);
    if (!zoneRatios.has(z)) zoneRatios.set(z, new Set());
    zoneRatios.get(z).add(r);
  }
  const ratio = by.size === 1 ? [...by.keys()][0]
    : [...by].map(([r, zm]) => [...zm].map(([z, ms]) =>
        zoneRatios.get(z).size > 1 ? `${z.toLowerCase()} (${ms.join(', ')})` : z.toLowerCase()).join(', ') + ' ' + r).join('; ');
  return `<a href="#/p/${esc(it.prod.code)}">${esc(it.prod.name)}</a> — <b>${esc(ratio)}</b>${it.role ? ' <span class="muted">· допустимый</span>' : ''}`;
}

function usingHtml(p, db) {
  if (!p.fns.length) return '';
  return `<h2>Чем</h2>${p.using.map(u => {
    const mine = u.items.filter(i => i.prod.onShelf), rest = u.items.filter(i => !i.prod.onShelf);
    return `<div class="using"><div class="ufn"><span class="code">${esc(u.fn)}</span> ${esc(db.fnName(u.fn))}</div>
      ${mine.length ? `<ul class="eq">${mine.map(i => `<li>${usingLine(i)}</li>`).join('')}</ul>`
        : `<div class="muted">${u.items.length ? 'На полке нет.' : 'В базе пока нет средств с этой функцией на этих поверхностях.'}</div>`}
      ${rest.length ? `<div class="muted urest no-print">${mine.length ? 'В базе ещё' : 'В базе'}: ${rest.map(i =>
        `<a href="#/p/${esc(i.prod.code)}">${esc(i.prod.name)}</a>`).join(', ')}</div>` : ''}
    </div>`; }).join('')}`;
}

// ---------------------------------------------------------------- список
let q = '';
try { q = sessionStorage.getItem('wwdc.procq') || ''; } catch {}

export function showProcList($view, db) {
  const n = db.list.length, tba = db.list.filter(isTBA).length;
  $view.innerHTML = `
    <div class="tools">
      <input type="search" id="pq" placeholder="Код, название, шаг, оборудование" value="${esc(q)}" autocomplete="off">
      <div class="count"><span id="pn"></span><a class="link" href="#/proc/all">печать всех</a></div>
    </div>
    <ul class="list" id="pl"></ul>`;
  const $q = document.getElementById('pq');
  $q.oninput = () => { q = $q.value; try { sessionStorage.setItem('wwdc.procq', q); } catch {} draw(); };
  draw();

  function draw() {
    const words = norm(q).split(/\s+/).filter(Boolean);
    const rows = db.list.filter(p => words.every(w => p.hay.includes(w)));
    document.getElementById('pn').textContent = `${rows.length} из ${n}` + (tba ? ` · TBA ${tba}` : '');
    document.getElementById('pl').innerHTML = rows.length ? rows.map(p => `
      <li><a href="#/proc/${esc(p.code)}">
        <div class="name"><span class="pcode">${esc(p.code)}</span>${esc(p.name)}${isTBA(p) ? '<span class="tag">TBA</span>' : ''}${p.status === 'проверено' ? '<span class="tag mine">проверено</span>' : ''}</div>
        ${p.covers ? `<div class="meta">${esc(p.covers)}</div>` : ''}
      </a></li>`).join('') : '<li class="empty">Ничего не нашлось.</li>';
  }
}

// ---------------------------------------------------------------- карточка
function cardHtml(p, db) {
  const known = db.byCode;
  const facts = [['Покрывает', p.covers], ['Нужно', p.needs], ['Время', p.duration]].filter(([, v]) => v);
  const tba = isTBA(p);
  return `<article class="card proc">
      <div class="pcodebig">${esc(p.code)}${tba ? ' <span class="badge">TBA — текста пока нет</span>' : ''}${p.status === 'черновик' ? ' <span class="badge muted-b no-print">черновик</span>' : ''}</div>
      <h1>${esc(p.name)}</h1>
      ${facts.length ? `<dl class="facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${linkify(v, known)}</dd>`).join('')}</dl>` : ''}
      ${p.attention ? (tba
        ? `<div class="todo"><b>Что заполнить:</b> ${linkify(p.attention, known)}</div>`
        : `<div class="careful">Внимание: ${linkify(p.attention, known)}</div>`) : ''}
      ${p.steps.length ? `<h2>Шаги</h2><ol class="steps">${p.steps.map(s => `<li value="${s.step_no}">${linkify(s.body, known)}</li>`).join('')}</ol>` : ''}
      ${usingHtml(p, db)}
      ${p.equipment.length ? `<h2>Оборудование</h2><ul class="eq">${p.equipment.map(e =>
        `<li>${esc(e.name)}${e.purpose ? ` <span class="muted">— ${esc(e.purpose)}</span>` : ''}</li>`).join('')}</ul>` : ''}
      ${p.howtos.map(h => `<h2>${esc(h.title)}</h2><div class="text">${linkify(h.body, known)}</div>`).join('')}
      <div class="printfoot">WWDC · ${esc(p.code)} · ${p.changed_on ? 'ред. ' + ruDate(p.changed_on) : 'напечатано ' + ruDate(new Date())}</div>
    </article>`;
}

export function showProcCard($view, db, code) {
  const p = db.byCode.get(code);
  if (!p) { $view.innerHTML = `<a class="back" href="#/proc">← Процедуры</a><p>Процедуры «${esc(code)}» нет.</p>`; return; }
  const i = db.list.indexOf(p), prev = db.list[i - 1], next = db.list[i + 1];
  $view.innerHTML = `
    <a class="back" href="#/proc">← Процедуры</a>
    ${cardHtml(p, db)}
    <div class="actions"><button class="btn ghost" type="button" onclick="window.print()">Печать A4</button></div>
    <nav class="pnav no-print">
      ${prev ? `<a href="#/proc/${prev.code}">← ${esc(prev.code)} ${esc(prev.name)}</a>` : '<span></span>'}
      ${next ? `<a href="#/proc/${next.code}">${esc(next.code)} ${esc(next.name)} →</a>` : '<span></span>'}
    </nav>`;
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- печать всех
// Каждая процедура — со своего листа (правка → перепечатка одного листа). TBA — по галочке.
let withTBA = false;

export function showProcAll($view, db) {
  const rows = db.list.filter(p => withTBA || !isTBA(p));
  const tba = db.list.filter(isTBA).length;
  $view.innerHTML = `
    <a class="back" href="#/proc">← Процедуры</a>
    <div class="walltools no-print">
      <button class="btn" id="pprint" type="button">Печать</button>
      ${tba ? `<label class="check"><input type="checkbox" id="ptba"${withTBA ? ' checked' : ''}> и TBA (${tba})</label>` : ''}
      <div class="hint">${rows.length} процедур, каждая — с нового листа A4. Одну перепечатать — «Страницы» в окне печати или из её карточки.</div>
    </div>
    <div class="procall">${rows.map(p => cardHtml(p, db)).join('')}</div>`;
  document.getElementById('pprint').onclick = () => window.print();
  const t = document.getElementById('ptba');
  if (t) t.onchange = () => { withTBA = t.checked; showProcAll($view, db); };
  window.scrollTo(0, 0);
}
