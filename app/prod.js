// WWDC · правка средств (prod.js, 0.19): паспорт и ограничения — владелец и модераторы.
// Сохранение — одной функцией базы save_product (16_products_edit.sql): поля паспорта и ограничения
// («Не на» / «осторожно») разом; список ограничений становится ровно таким, как в форме.
// Правила (план 18.12, шаг 1):
//   * код средства задаётся при создании (предлагается из названия) и потом не меняется — на нём адрес карточки и QR;
//   * модератор: правит, вносит, «в архив» / «вернуть»; удалить — только владелец, только из архива,
//     с причиной и только если средство никто не держит (полка, отзывы, свои пропорции…) — проверяет база;
//   * «Применение» — отдельной страницей (apps.js, 0.20); острота и лестница — в «Применении» (0.21), здесь не трогаются;
//   * цены и поставщики — не трогать, пока не попросит пользователь.
// Новое средство из заявки друга: #/cat/new/<№ заявки> — название, бренд и ссылка подставляются.

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const ruDate = d => d ? new Date(d).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const FORMS = ['Концентрат', 'Готов к применению (RTU)'];
const KINDS = [['нельзя', 'Нельзя'], ['осторожно', 'Осторожно']];

const ctx = { sb: null, role: '', db: () => null, reload: async () => {}, targetText: () => '', go: h => { location.hash = h; } };
export function setProdCtx(c) { Object.assign(ctx, c); }
const isEditor = () => ctx.role === 'владелец' || ctx.role === 'модератор';
const isOwner = () => ctx.role === 'владелец';

let flash = '';                      // сообщение на карточке после сохранения / архива
export function prodFlash() { const m = flash; flash = ''; return m; }
export function setProdFlash(m) { flash = m; }

// несохранённое: app.js спрашивает перед уходом со страницы
let dirty = () => false;
export function prodCanLeave() {
  if (!dirty()) return true;
  if (!confirm('Средство не сохранено. Уйти и потерять правку?')) return false;
  dirty = () => false;
  return true;
}
window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

// код из названия: без скобок, латиницей, через дефис — «Koch Green Star (GS)» → koch-green-star
const TR = { а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'c',ч:'ch',ш:'sh',щ:'sch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya' };
export function slug(name) {
  let s = String(name || '').replace(/\([^)]*\)/g, ' ').replace(/№/g, ' ')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[а-яё]/g, c => TR[c] ?? '');
  s = s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s.slice(0, 60).replace(/-+$/, '');
}
function freeCode(base, taken) {
  if (!base) return '';
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(base + '-' + i)) return base + '-' + i;
}

// ---------------------------------------------------------------- правка / новое
export async function showProdEdit($view, code, reqId = null) {
  const db = ctx.db();
  const isNew = !code;
  const p = isNew ? null : db.byCode.get(code);
  const back = isNew ? '#/cat' : '#/p/' + code;
  if (!isEditor()) { $view.innerHTML = `<a class="back" href="${back}">← ${isNew ? 'Средства' : 'Карточка'}</a><p>Править средства могут владелец и модераторы. Предложить правку — «Заявки».</p>`; return; }
  if (!isNew && !p) { $view.innerHTML = `<a class="back" href="#/cat">← Средства</a><p>Средства с кодом «${esc(code)}» нет.</p>`; return; }
  if (p?.archived_at) { location.hash = '#/p/' + p.code; return; }

  let req = null;
  if (isNew && reqId) {
    $view.innerHTML = '<p class="muted pad">Загрузка…</p>';
    const { data } = await ctx.sb.from('requests').select('id, kind, payload, body').eq('id', reqId).maybeSingle();
    req = data;
  }
  const pl = req?.payload || {};
  const f = {
    code: '', codeTouched: false,
    name: p?.name || pl.name || '', maker: p?.maker || pl.maker || '',
    form: p?.form || 'Концентрат', dilutable: p ? !!p.dilutable : true,
    maker_ratio: p?.maker_ratio || '', ph: p?.ph != null ? String(p.ph).replace('.', ',') : '',
    discontinued: !!p?.discontinued,
    description: p?.description || '', usage: p?.usage || '', safety: p?.safety || '', note: p?.note || '',
    source: p?.source || pl.url || '', verified: !!p?.verified,
    restr: (p?.restr || []).map(r => ({ id: r.id, kind: r.kind,
      t: r.surface_id ? 's:' + r.surface_id : r.material_id ? 'm:' + r.material_id : '',
      max: r.max_strength ? String(r.max_strength) : '', note: r.note || '' })),
    substantive: false,
  };
  const taken = new Set(db.list.map(x => x.code));
  if (isNew) f.code = freeCode(slug(f.name), taken);
  const snap = () => JSON.stringify({ ...f, codeTouched: 0, substantive: 0 });
  const start = snap();
  dirty = () => snap() !== start;

  // цели ограничений: материал «везде» и поверхности по зонам; архивные — только если уже стоят
  const used = new Set(f.restr.map(r => r.t));
  const mats = [...db.materials].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  const zones = db.zoneOrder.map(z => ({ z, ss: db.surfaces.filter(s => s.zone?.name === z && (!s.archived || used.has('s:' + s.id)))
    .sort((a, b) => a.material.name.localeCompare(b.material.name, 'ru')) })).filter(g => g.ss.length);
  const targetOpts = sel => `<option value=""${sel === '' ? ' selected' : ''}>— словами (без поверхности)</option>
    <optgroup label="Материал — везде">${mats.map(m => `<option value="m:${m.id}"${sel === 'm:' + m.id ? ' selected' : ''}>${esc(m.name)} — везде</option>`).join('')}</optgroup>
    ${zones.map(g => `<optgroup label="${esc(g.z)}">${g.ss.map(s => `<option value="s:${s.id}"${sel === 's:' + s.id ? ' selected' : ''}>${esc(g.z)}: ${esc(s.material.name)}</option>`).join('')}</optgroup>`).join('')}`;
  const asRestr = r => {
    const [k, id] = r.t ? r.t.split(':') : ['', ''];
    const out = { kind: r.kind, note: r.note.trim() || null, max_strength: /^\d+$/.test(r.max.trim()) ? +r.max.trim() : null };
    if (k === 's') { out.surface = db.surfaces.find(s => s.id === +id); out.surface_id = +id; }
    if (k === 'm') { out.material = db.materials.find(m => m.id === +id); out.material_id = +id; }
    return out;
  };

  $view.innerHTML = `
    <a class="back" href="${back}">← ${isNew ? 'Средства' : esc(p.name)}</a>
    <form class="pedit prodedit" id="pf" autocomplete="off">
      <div class="pcodebig">${isNew ? 'Новое средство' : esc(p.code) + ' <span class="muted">· код не меняется</span>'}</div>
      ${req ? `<div class="flash">Из заявки № ${req.id}${req.body ? ': ' + esc(req.body.split('\n')[0].slice(0, 140)) : ''}. После сохранения — поставьте решение в заявке.</div>` : ''}
      <label for="f-name">Название <span class="muted">— как на этикетке; бренд — в начале</span></label>
      <input type="text" id="f-name" value="${esc(f.name)}" placeholder="Koch Green Star (GS)" required>
      ${isNew ? `<label for="f-code">Код <span class="muted">— адрес карточки и QR; потом не меняется</span></label>
        <input type="text" id="f-code" value="${esc(f.code)}" placeholder="koch-green-star" spellcheck="false" autocapitalize="off">
        <div class="hint" id="f-codeh"></div>` : ''}
      <div class="two">
        <div><label for="f-maker">Бренд / производитель</label><input type="text" id="f-maker" value="${esc(f.maker)}" placeholder="Koch-Chemie"></div>
        <div><label for="f-ph">pH</label><input type="text" id="f-ph" inputmode="decimal" value="${esc(f.ph)}" placeholder="12,5"></div>
      </div>
      <div class="two">
        <div><label for="f-form">Форма</label><select id="f-form" class="full">${FORMS.map(x => `<option${x === f.form ? ' selected' : ''}>${x}</option>`).join('')}</select></div>
        <div><label for="f-ratio">Пропорция производителя</label><input type="text" id="f-ratio" value="${esc(f.maker_ratio)}" placeholder="1:5 – 1:50"></div>
      </div>
      <div class="hint">Пропорция производителя — текстом, как на бутылке. Пропорции по зонам — в «Применении» (с карточки: «Применение» › «править»).</div>
      <div class="covmats">
        <label class="check"><input type="checkbox" id="f-dil"${f.dilutable ? ' checked' : ''}> разбавляется водой</label>
        <label class="check"><input type="checkbox" id="f-disc"${f.discontinued ? ' checked' : ''}> снято с производства</label>
      </div>

      <h2>Ограничения</h2>
      <div class="hint" style="margin:0 0 10px">«Нельзя» — на розовом («Не на»), на этикетке и стене. «Осторожно» — жирным строкой. Поверхность — зона и материал; материал — везде; словами — когда ни то ни другое («поликарбонат», «весь салон»).</div>
      <div id="f-restr"></div>
      <button class="btn ghost small" type="button" id="f-radd">+ ограничение</button>
      <div class="rprev" id="f-rprev"></div>

      <h2>Тексты</h2>
      <label for="f-desc">Описание</label><textarea id="f-desc" rows="2">${esc(f.description)}</textarea>
      <label for="f-usage">Способ применения</label><textarea id="f-usage" rows="2">${esc(f.usage)}</textarea>
      <label for="f-safety">Меры безопасности / СИЗ <span class="muted">— текст производителя целиком</span></label><textarea id="f-safety" rows="2">${esc(f.safety)}</textarea>
      <label for="f-note">Примечание <span class="muted">— общее, видно всем на карточке</span></label><textarea id="f-note" rows="1">${esc(f.note)}</textarea>

      <details class="more"${f.source || f.verified ? ' open' : ''}><summary>служебное — источник, проверено</summary>
        <label for="f-src">Источник</label><input type="text" id="f-src" value="${esc(f.source)}" placeholder="паспорт производителя, ссылка">
        <div class="covmats"><label class="check"><input type="checkbox" id="f-ver"${f.verified ? ' checked' : ''}> проверено по паспорту</label></div>
      </details>

      ${isNew ? '' : `<label class="check sub"><input type="checkbox" id="f-subst"><span>Правка по существу — дата «ред.» на печатной карточке станет сегодняшней, карточку перепечатать
        <span class="muted">(сейчас: ${p.changed_on ? 'ред. ' + ruDate(p.changed_on) : 'без даты'})</span></span></label>`}

      <div class="actions">
        <button class="btn" type="submit" id="f-save">${isNew ? 'Внести' : 'Сохранить'}</button>
        <a class="btn ghost" href="${back}">Отмена</a>
        ${isNew ? '' : '<button class="btn ghost right" type="button" id="f-arch">В архив</button>'}
      </div>
      <div class="err" id="f-err"></div>
    </form>`;

  const $ = id => document.getElementById(id);
  const fit = t => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; };
  const bindText = (id, key) => { const t = $(id); if (t.tagName === 'TEXTAREA') fit(t); t.oninput = () => { f[key] = t.value; if (t.tagName === 'TEXTAREA') fit(t); }; };
  bindText('f-maker', 'maker'); bindText('f-ph', 'ph'); bindText('f-ratio', 'maker_ratio');
  bindText('f-desc', 'description'); bindText('f-usage', 'usage'); bindText('f-safety', 'safety'); bindText('f-note', 'note'); bindText('f-src', 'source');
  $('f-name').oninput = e => {
    f.name = e.target.value;
    if (isNew && !f.codeTouched) { f.code = freeCode(slug(f.name), taken); $('f-code').value = f.code; codeHint(); }
  };
  function codeHint() {
    const c = f.code.trim();
    $('f-codeh').innerHTML = !c ? 'Код появится из названия; можно вписать свой.'
      : !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c) ? '<span class="cwarn">Только латинские строчные, цифры и дефис между ними.</span>'
      : taken.has(c) ? '<span class="cwarn">Такой код уже есть.</span>'
      : `Адрес карточки: #/p/${esc(c)}`;
  }
  if (isNew) {
    $('f-code').oninput = e => { f.code = e.target.value.trim().toLowerCase(); f.codeTouched = true; codeHint(); };
    codeHint();
  }
  $('f-form').onchange = e => { f.form = e.target.value; f.dilutable = f.form === 'Концентрат'; $('f-dil').checked = f.dilutable; };
  $('f-dil').onchange = e => { f.dilutable = e.target.checked; };
  $('f-disc').onchange = e => { f.discontinued = e.target.checked; };
  $('f-ver').onchange = e => { f.verified = e.target.checked; };
  const subst = $('f-subst');
  if (subst) subst.onchange = () => { f.substantive = subst.checked; };

  // ограничения
  function drawRestr() {
    $('f-restr').innerHTML = f.restr.length ? f.restr.map((r, i) => `
      <div class="rrow" data-i="${i}">
        <div class="rtop">
          <span class="seg">${KINDS.map(([k, t]) => `<button type="button" data-k="${k}" class="${r.kind === k ? 'on' : ''}">${t}</button>`).join('')}</span>
          <button type="button" class="rdel" title="убрать" aria-label="убрать">✕</button>
        </div>
        <select class="full" data-f="t" aria-label="Где">${targetOpts(r.t)}</select>
        <div class="rbot">
          <input type="text" data-f="note" value="${esc(r.note)}" placeholder="${r.t ? 'уточнение — необязательно (крайний случай…)' : 'словами — обязательно'}">
          <span class="rmax">не крепче 1:<input type="text" data-f="max" inputmode="numeric" value="${esc(r.max)}" placeholder="—" aria-label="не крепче 1:N"></span>
        </div>
      </div>`).join('') : '<p class="muted">Ограничений нет.</p>';
    drawPrev();
  }
  function drawPrev() {
    const rs = f.restr.filter(r => r.t || r.note.trim()).map(asRestr);
    const no = rs.filter(r => r.kind === 'нельзя'), care = rs.filter(r => r.kind === 'осторожно');
    $('f-rprev').innerHTML = rs.length ? `<div class="muted small">Так на карточке:</div>
      ${no.length ? `<div class="no"><b>Не на:</b> ${no.map(r => esc(ctx.targetText(r))).join('; ')}</div>` : ''}
      ${care.map(r => `<div class="careful">Осторожно: ${esc(ctx.targetText(r))}</div>`).join('')}` : '';
  }
  $('f-restr').onclick = e => {
    const row = e.target.closest('.rrow'); if (!row) return;
    const i = +row.dataset.i;
    const k = e.target.closest('.seg button');
    if (k) { f.restr[i].kind = k.dataset.k; row.querySelectorAll('.seg button').forEach(b => b.classList.toggle('on', b === k)); drawPrev(); return; }
    if (e.target.closest('.rdel')) {
      const r = f.restr[i];
      if ((r.t || r.note.trim()) && !confirm('Убрать это ограничение?')) return;
      f.restr.splice(i, 1); drawRestr();
    }
  };
  $('f-restr').oninput = e => {
    const row = e.target.closest('.rrow'), k = e.target.dataset.f; if (!row || !k) return;
    const r = f.restr[+row.dataset.i];
    r[k] = e.target.value;
    if (k === 't') row.querySelector('[data-f=note]').placeholder = r.t ? 'уточнение — необязательно (крайний случай…)' : 'словами — обязательно';
    drawPrev();
  };
  $('f-radd').onclick = () => {
    f.restr.push({ id: null, kind: 'нельзя', t: '', max: '', note: '' });
    drawRestr();
    $('f-restr').querySelector('.rrow:last-child select')?.focus();
  };
  drawRestr();

  $('pf').onsubmit = async ev => {
    ev.preventDefault();
    const $err = $('f-err'), $b = $('f-save');
    const name = f.name.trim(), ph = f.ph.trim().replace(',', '.');
    const err = !name ? 'Нет названия.'
      : isNew && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.code.trim()) ? 'Код — латинские строчные, цифры и дефис (koch-green-star).'
      : isNew && taken.has(f.code.trim()) ? 'Такой код уже есть — поправьте.'
      : db.list.some(x => x !== p && x.name.trim().toLowerCase() === name.toLowerCase()) ? `«${name}» уже есть в базе.`
      : ph && !(/^\d+(\.\d)?$/.test(ph) && +ph <= 14) ? 'pH — число от 0 до 14 (один знак после запятой).'
      : f.restr.some(r => !r.t && !r.note.trim()) ? 'В ограничении без поверхности и материала нужны слова (или уберите строку).'
      : f.restr.some(r => r.max.trim() && !/^[1-9]\d*$/.test(r.max.trim())) ? '«Не крепче 1:N» — N целое больше нуля.'
      : '';
    if (err) { $err.textContent = err; return; }
    if (!isNew && !dirty()) { location.hash = back; return; }
    $b.disabled = true; $b.textContent = 'Сохраняю…'; $err.textContent = '';
    const payload = {
      name, maker: f.maker, form: f.form, dilutable: f.dilutable, maker_ratio: f.maker_ratio, ph: ph || null,
      description: f.description, usage: f.usage, safety: f.safety, note: f.note, source: f.source, verified: f.verified,
      discontinued: f.discontinued, substantive: f.substantive,
      restrictions: f.restr.map(r => {
        const [k, id] = r.t ? r.t.split(':') : ['', ''];
        return { id: r.id, kind: r.kind, surface_id: k === 's' ? +id : null, material_id: k === 'm' ? +id : null,
          max_strength: r.max.trim() ? +r.max.trim() : null, note: r.note };
      }),
    };
    if (isNew) payload.code = f.code.trim(); else { payload.id = p.id; payload.updated_at = p.updated_at; }
    const { data, error } = await ctx.sb.rpc('save_product', { p: payload });
    if (error) {
      $b.disabled = false; $b.textContent = isNew ? 'Внести' : 'Сохранить';
      $err.textContent = /save_product|function .* does not exist|schema cache/i.test(error.message)
        ? 'В базе нет функции сохранения — запустить 16_products_edit.sql.' : error.message;
      return;
    }
    dirty = () => false;
    await ctx.reload();
    flash = isNew ? `Внесено.${req ? ` <a href="#/req/${req.id}">Заявка № ${req.id}</a> — поставьте решение.` : ` Теперь «Применение» по зонам: <a href="#/p/${data.code}/apps">заполнить</a>.`}` : 'Сохранено.';
    ctx.go('#/p/' + data.code);
  };

  const arch = $('f-arch');
  if (arch) arch.onclick = async () => {
    if (!confirm(`«${p.name}» — в архив? Друзья перестанут его видеть (и у себя на полке тоже); вернуть можно с карточки.\nЕсли средство просто больше не выпускается — лучше галочка «снято с производства».`)) return;
    arch.disabled = true;
    const { error } = await ctx.sb.from('products').update({ archived_at: new Date().toISOString() }).eq('id', p.id);
    if (error) { arch.disabled = false; $('f-err').textContent = 'Не вышло: ' + error.message; return; }
    dirty = () => false;
    await ctx.reload();
    flash = 'В архиве — друзья его не видят.';
    ctx.go('#/p/' + p.code);
  };
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- кнопки на карточке
export function cardActions(p) {
  if (!isEditor()) return '';
  if (!p.archived_at) return `<a class="btn ghost" href="#/p/${esc(p.code)}/edit">Править</a>`;
  return `<button class="btn ghost" type="button" id="p-unarch">Вернуть из архива</button>
    ${isOwner() ? '<button class="btn ghost danger" type="button" id="p-del">Удалить навсегда</button>' : ''}`;
}
export function bindCardActions(p, $err) {
  const un = document.getElementById('p-unarch');
  if (un) un.onclick = async () => {
    un.disabled = true;
    const { error } = await ctx.sb.from('products').update({ archived_at: null }).eq('id', p.id);
    if (error) { un.disabled = false; $err.textContent = 'Не вышло: ' + error.message; return; }
    await ctx.reload();
    flash = 'Возвращено из архива.';
    ctx.go('#/p/' + p.code);
  };
  const del = document.getElementById('p-del');
  if (del) del.onclick = async () => {
    const with_ = [p.apps.length ? `строк «Применения» — ${p.apps.length}` : '', p.restr.length ? `ограничений — ${p.restr.length}` : '']
      .filter(Boolean).join(', ');
    const why = prompt(`Удалить «${p.name}» насовсем?${with_ ? ' Вместе уйдут: ' + with_ + '.' : ''} Код ${p.code} больше не займётся.\n` +
      `Можно, только если средство никто не держит (полка, отзывы, свои пропорции…) — иначе база откажет и скажет почему.\nПричина (пойдёт в журнал):`);
    if (why == null) return;
    if (!why.trim()) { $err.textContent = 'Без причины не удаляется.'; return; }
    del.disabled = true;
    const { error } = await ctx.sb.rpc('delete_product', { p_code: p.code, p_reason: why.trim() });
    if (error) {
      del.disabled = false;
      $err.textContent = /delete_product|function .* does not exist|schema cache/i.test(error.message)
        ? 'В базе нет функции удаления — запустить 16_products_edit.sql.' : error.message;
      return;
    }
    await ctx.reload();
    ctx.go('#/cat');
  };
}
