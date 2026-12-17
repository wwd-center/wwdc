// WWDC · процедуры (proc.js): список, карточка, печать. Только чтение.
// Данные: procedures, procedure_steps, equipment + equipment_procedures, howtos.
// Привязки «функция × поверхность» (procedure_coverage) пока нет — «Покрывает» текстом (covers).

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const norm = s => String(s ?? '').toLowerCase().replace(/ё/g, 'е');
const ruDate = d => d ? new Date(d).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const num = code => parseInt(String(code).slice(1), 10) || 0;
const isTBA = p => p.status === 'TBA';

// P07, P33 в тексте — ссылкой на процедуру (если такая есть); остальное экранируется.
function linkify(text, known) {
  return esc(text).replace(/\bP\d{2,}\b/g, c => known.has(c) ? `<a class="pref" href="#/proc/${c}">${c}</a>` : c);
}

export async function loadProcedures(all) {
  const [procs, steps, eq, eqp, howtos] = await Promise.all([
    all('procedures'), all('procedure_steps'), all('equipment'), all('equipment_procedures'), all('howtos')
  ]);
  const byId = new Map(procs.map(p => [p.id, Object.assign(p, { steps: [], equipment: [], howtos: [] })]));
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
  return { list, byCode: new Map(list.map(p => [p.code, p])) };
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
