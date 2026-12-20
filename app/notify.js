// WWDC · письма (notify.js, 0.36): зов серверной функции notify (Supabase Edge Function, исходник —
// документ «Серверная функция notify»). Письмо — дело второе: заявка, решение, вход уже сохранены;
// не ушло — приложение говорит об этом строкой и не мешает работе.
const FN = 'notify';

// → { ok, sent, skipped, msg } ; msg — строка для экрана (пусто, если сказать нечего)
export async function notify(sb, action, body = {}) {
  try {
    const { data, error } = await sb.functions.invoke(FN, { body: { action, ...body } });
    if (error) {
      let m = error.message || String(error);
      try { const j = await error.context?.json?.(); if (j?.error) m = j.error; } catch {}
      if (/Failed to send|non-2xx|404|not found|FunctionsFetchError|FunctionsRelayError/i.test(m) && !/Нет секретов|Сбой функции/.test(m))
        m = 'серверная функция notify не отвечает (не развёрнута?)';
      return { ok: false, sent: 0, skipped: 0, msg: 'Письмо не ушло: ' + m };
    }
    const sent = data?.sent || 0, skipped = data?.skipped || 0;
    return { ok: true, sent, skipped, msg: sent ? `Писем ушло: ${sent}.` : '' };
  } catch (e) {
    return { ok: false, sent: 0, skipped: 0, msg: 'Письмо не ушло: ' + (e.message || e) };
  }
}
