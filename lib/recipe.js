// WWDC — рецепт разведения. Правило: «Практика WWDC», раздел 5 (16.12.2026).
// Одна функция на всё: калькулятор, этикетки, «собрать лист».
//
// recipe(n, volume, {foam}) → {conc, water, total, ratio, exact, cap, tools}
//   n      — пропорция 1:n (вода на 1 часть средства)
//   volume — номинал тары, мл
//   foam   — пенная тара: наливать не выше 90 % (дозатор вытесняет)
//
// Правило:
// - Концентрат — целое число мл шприцем; от 20 мл — кратно 5; больше 60 — кратно 10 (стакан 100).
// - Вода до 180 мл — шприцем 60, кратно 5; больше — кувшином 1000, кратно 10.
// - Сумма — наибольшая, не больше номинала (у пены — 90 %); вода = n × средство точно.
// - Если точного рецепта на ≥ 90 % объёма нет (так бывает у RW 1:256), допускается
//   вода, округлённая до шага посуды, с отклонением пропорции до 1 % (у n ≥ 100 — до 3 %).

(function (root) {
  const FOAM_FILL = 0.9;

  const concStep = c => (c > 60 ? 10 : c >= 20 ? 5 : 1);
  const waterStep = w => (w > 180 ? 10 : 5);

  function concTool(c) {
    if (c <= 10) return 'шприц 10';
    if (c <= 20) return 'шприц 20';
    if (c <= 60) return 'шприц 60';
    return c <= 100 ? 'стакан 100' : `стакан 100 × ${Math.ceil(c / 100)}`;
  }

  function waterTool(w) {
    if (w <= 60) return 'шприц 60';
    if (w <= 180) return `шприц 60 × ${Math.ceil(w / 60)}`;
    return w <= 1000 ? 'кувшин 1000' : `кувшин 1000 × ${Math.ceil(w / 1000)}`;
  }

  // Все допустимые сочетания, от большего объёма к меньшему.
  function candidates(n, cap, tol) {
    const out = [];
    for (let c = Math.floor(cap / (n + 1)); c >= 1; c--) {
      if (c % concStep(c)) continue;
      const ideal = n * c;
      const st = waterStep(ideal);
      const ws = new Set([Math.floor(ideal / st) * st, Math.ceil(ideal / st) * st]);
      for (const w of ws) {
        if (w <= 0 || c + w > cap || w % waterStep(w)) continue;
        const dev = Math.abs(w / c - n) / n;
        if (dev <= tol) out.push({ conc: c, water: w, total: c + w, ratio: w / c, exact: w === ideal });
      }
    }
    return out.sort((a, b) => b.total - a.total || Number(b.exact) - Number(a.exact));
  }

  function recipe(n, volume, opts = {}) {
    const cap = Math.floor(opts.foam ? volume * FOAM_FILL : volume);
    const exact = candidates(n, cap, 0);
    let best = exact[0];
    if (!best || best.total < 0.9 * cap) {
      const approx = candidates(n, cap, n >= 100 ? 0.03 : 0.01)[0];
      if (approx && (!best || approx.total > best.total)) best = approx;
    }
    if (!best) return null;
    return { ...best, cap, tools: { conc: concTool(best.conc), water: waterTool(best.water) } };
  }

  // Несколько вариантов поменьше — на случай «не в край» или под удобную посуду.
  function alternatives(n, volume, opts = {}, count = 4) {
    const cap = Math.floor(opts.foam ? volume * FOAM_FILL : volume);
    const seen = new Set();
    return candidates(n, cap, n >= 100 ? 0.03 : 0)
      .filter(r => (seen.has(r.conc) ? false : seen.add(r.conc)))
      .slice(0, count)
      .map(r => ({ ...r, tools: { conc: concTool(r.conc), water: waterTool(r.water) } }));
  }

  const api = { recipe, alternatives, FOAM_FILL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WWDCRecipe = api;
})(this);
