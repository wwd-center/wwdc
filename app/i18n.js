// WWDC · двуязычность (i18n.js, 0.46). Второй язык — английский (решено 20.12).
// Ключ словаря — сам русский текст: t('Войти') → 'Sign in' в английском режиме, 'Войти' в русском.
// Нет перевода — остаётся русский (ничего не ломается; модули переводятся по шагам).
// Подстановки — {имя}: t('Повторно — через {n} с.', { n: 30 }). Даты — всегда дд.мм.гггг (решено 21.12).
// Язык хранится в базе (member_settings.lang, 36_lang.sql) и следует за человеком; на устройстве —
// только копия, чтобы экран входа и загрузка до входа говорили на последнем выбранном языке.
// Проверка покрытия: в английском режиме непереведённые строки копятся в window.wwdcI18nMissing (Set).

const EN = {
  // ---- общее
  'Загрузка…': 'Loading…',
  'Выйти': 'Sign out',
  'Разделы': 'Sections',
  'Подразделы': 'Subsections',
  'Профиль, сменить пароль': 'Profile, change password',
  'Форма не сохранена. Уйти?': 'The form is not saved. Leave anyway?',
  'Сохраняю…': 'Saving…',
  'Отправляю…': 'Sending…',
  'Повторить': 'Retry',
  // ---- роли
  'владелец': 'owner',
  'модератор': 'moderator',
  'друг': 'friend',
  // ---- группы и разделы (NAV)
  'Гараж': 'Garage',
  'База': 'Base',
  'Знания': 'Knowledge',
  'Клуб': 'Club',
  'Наряды': 'Jobs',
  'Машины': 'Cars',
  'Регламент': 'Schedule',
  'Полка': 'Shelf',
  'Стена': 'Wall',
  'Докупить': 'To buy',
  'Средства': 'Products',
  'Инструменты': 'Tools',
  'Процедуры': 'Procedures',
  'Подбор': 'Finder',
  'Производители': 'Manufacturers',
  'Магазины': 'Shops',
  'Цены': 'Prices',
  'Каналы и сайты': 'Channels & sites',
  'Практика': 'Practice',
  'Калькулятор ↗': 'Calculator ↗',
  'Заявки': 'Requests',
  'Общий заказ': 'Group order',
  'Помощь': 'Help',
  'Участники': 'Members',
  'идёт сборов: {n}': 'orders being collected: {n}',
  'на рассмотрении: {n}': 'under review: {n}',
  'новые решения по моим: {n}': 'new decisions on mine: {n}',
  // ---- «Главная» и «Первые шаги»
  'Пароль временный — нажмите здесь и смените на свой.': 'Your password is temporary — tap here and set your own.',
  'Первые шаги': 'First steps',
  '— если интересно': '— if you like',
  'помощь': 'help',
  'скрыть': 'hide',
  'Не скрылось: {e}': 'Could not hide: {e}',
  'Профиль': 'Profile',
  'Машина': 'Car',
  'Имя в группе (можно ник), свой пароль, письма WWDC — получать или нет.':
    'Your name in the group (a nickname is fine), your password, WWDC emails — on or off.',
  '«Машины» › «Новая машина»: тип кузова, материалы салона, регулярность. Регламент машины начнётся с эталона — поправить можно потом.':
    '“Cars” › “New car”: body type, interior materials, frequency. The car’s schedule starts from the standard one — you can adjust it later.',
  'Что стоит дома: карточка средства › «Моя полка» › «На полку». По полке работают «Подбор» и чек-лист наряда.':
    'What you have at home: product card › “My shelf” › “To shelf”. The Finder and the job checklist work from your shelf.',
  // ---- вход
  'Нет ключа': 'No key',
  'В <code>config.js</code> не вписан publishable key Supabase.': 'The Supabase publishable key is missing from <code>config.js</code>.',
  'Почта': 'Email',
  'Пароль': 'Password',
  'Войти': 'Sign in',
  'Вход…': 'Signing in…',
  'Забыли пароль?': 'Forgot password?',
  'Неверная почта или пароль.': 'Wrong email or password.',
  'Почта не подтверждена.': 'Email not confirmed.',
  'Не вышло: {e}': 'Did not work: {e}',
  'Ссылка из письма устарела или уже использована. Приглашение — попросите владельца прислать ещё раз; пароль — запросите новую ссылку: «Забыли пароль?».':
    'The link from the email has expired or was already used. Invitation — ask the owner to send it again; password — request a new link: “Forgot password?”.',
  'Ссылка из письма не сработала: {e}. Запросите новую.': 'The link from the email did not work: {e}. Request a new one.',
  'Ссылка из письма не сработала. Запросите новую — «Забыли пароль?».': 'The link from the email did not work. Request a new one — “Forgot password?”.',
  'Ссылка-приглашение не сработала. Попросите владельца прислать её ещё раз.': 'The invitation link did not work. Ask the owner to send it again.',
  'Нет доступа': 'No access',
  'Вход выполнен ({email}), но этого адреса нет среди участников WWDC. Нужно приглашение владельца.':
    'You are signed in ({email}), but this address is not among WWDC members. You need an invitation from the owner.',
  // ---- «Забыли пароль»
  'Забыли пароль': 'Forgot password',
  'сутки': '24 hours',
  'Впишите почту, с которой входите. Придёт письмо со ссылкой (на английском — так задумано); по ссылке — новый пароль. Ссылка действует {link}.':
    'Enter the email you sign in with. You will get an email with a link; the link opens a form for a new password. The link is valid for {link}.',
  'Прислать ссылку': 'Send link',
  '← Ко входу': '← Back to sign in',
  'Письмо только что ушло. Повторно — через {n} с.': 'An email has just been sent. Try again in {n} s.',
  'Писем ушло слишком много. Попробуйте через час.': 'Too many emails sent. Try again in an hour.',
  'База не ответила. Проверьте связь и попробуйте ещё раз.': 'The database did not respond. Check your connection and try again.',
  'Не отправилось: {e}': 'Not sent: {e}',
  'Если <b>{addr}</b> есть среди участников, письмо придёт в ближайшие минуты, тема «Reset Your Password». Нет во «Входящих» — загляните в «Спам».':
    'If <b>{addr}</b> is among the members, an email will arrive within minutes, subject “Reset Your Password”. Not in your inbox — check Spam.',
  'Ссылку открывайте один раз: повторно она уже не сработает. Письма нет — можно запросить ещё раз через минуту.':
    'Open the link once: it will not work a second time. No email — you can request another in a minute.',
  // ---- новый пароль / приглашение
  'Добро пожаловать': 'Welcome',
  'Новый пароль': 'New password',
  'Вас пригласили в WWDC. Задайте себе пароль — им будете входить с почтой <b>{email}</b>.':
    'You have been invited to WWDC. Set a password — you will sign in with it and the email <b>{email}</b>.',
  '— не короче 8 знаков': '— at least 8 characters',
  'Ещё раз': 'Repeat',
  'Сохранить и войти': 'Save and sign in',
  'Позже — выйти': 'Later — sign out',
  'Отмена — выйти': 'Cancel — sign out',
  'Ссылка из письма второй раз не сработает. Вышли без пароля — потом на входе «Забыли пароль?».':
    'The link from the email will not work twice. If you leave without a password — use “Forgot password?” at sign-in later.',
  'Не короче 8 знаков.': 'At least 8 characters.',
  'Не длиннее 72 знаков.': 'No more than 72 characters.',
  'Без пробелов.': 'No spaces.',
  'Пароли не совпадают.': 'Passwords do not match.',
  'Это и есть ваш нынешний пароль — менять нечего.': 'That is your current password — nothing to change.',
  'Пароль слишком простой: {e}': 'Password too weak: {e}',
  'Сеанс по ссылке истёк. Запросите новое письмо — «Забыли пароль?».': 'The link session has expired. Request a new email — “Forgot password?”.',
  'Не сохранился: {e}': 'Not saved: {e}',
  // ---- ошибка базы
  'База не ответила': 'The database did not respond',
  'Если так долго — проект Supabase мог уснуть: панель › Resume project.': 'If it takes this long, the Supabase project may be paused: dashboard › Resume project.',
  // ---- «Профиль»
  'Пароль временный — его знает тот, кто вас заводил. Смените на свой.': 'Your password is temporary — the person who added you knows it. Set your own.',
  'Имя в группе': 'Name in the group',
  'Так вас видят остальные — в отзывах, опыте, ценах, заявках. Можно ник.': 'This is how others see you — in reviews, experience, prices, requests. A nickname is fine.',
  'Сохранить имя': 'Save name',
  'Имя то же самое.': 'The name is the same.',
  'Своё имя пока не сохраняется: владельцу — запустить 27_my_name.sql.': 'Names cannot be saved yet: the owner needs to run 27_my_name.sql.',
  'Имя сохранено.': 'Name saved.',
  'Сменить пароль': 'Change password',
  'Меняю…': 'Changing…',
  'Новый пароль совпадает со старым.': 'The new password is the same as the old one.',
  'Supabase просит войти заново: выйдите, войдите и смените ещё раз.': 'Supabase asks you to sign in again: sign out, sign in and change it again.',
  'Не сменился: {e}': 'Not changed: {e}',
  'Пароль сменён. В следующий раз входите с новым.': 'Password changed. Use the new one next time.',
  'Забыли пароль — на экране входа «Забыли пароль?» (придёт письмо) или попросите владельца задать временный.':
    'Forgot your password — use “Forgot password?” on the sign-in screen (you will get an email) or ask the owner to set a temporary one.',
  'Язык': 'Language',
  'Язык пока не сохраняется в базе — действует на этом устройстве. Владельцу — запустить 36_lang.sql.':
    'The language is not saved in the database yet — it applies on this device only. The owner needs to run 36_lang.sql.',
  'Не сохранилось: {e}': 'Not saved: {e}',
  'Переведено пока не всё: где перевода нет — по-русски.': 'Not everything is translated yet: where there is no translation, the text stays in Russian.',
  // ---- «Профиль» › письма
  'Письма': 'Emails',
  'Получать письма WWDC': 'Receive WWDC emails',
  '— на {email}': '— to {email}',
  'Новые заявки; ': 'New requests; ',
  'решения по вашим заявкам; новые участники группы.': 'decisions on your requests; new group members.',
  'Пробное письмо себе': 'Test email to myself',
  'Проверка функции notify и её секретов (SMTP_USER, SMTP_PASS): письмо придёт на {email}, может — в «Спам».':
    'Checks the notify function and its secrets (SMTP_USER, SMTP_PASS): the email goes to {email}, possibly to Spam.',
  'Письмо ушло — проверьте почту (и «Спам»).': 'Email sent — check your mail (and Spam).',
  'Письмо не ушло.': 'Email not sent.',
  'нет строки настроек': 'no settings row',
  'Письма включены.': 'Emails on.',
  'Письма выключены.': 'Emails off.',
};

let cur = 'ru';
try { if (localStorage.getItem('wwdc.lang') === 'en') cur = 'en'; } catch {}
document.documentElement.lang = cur;

export const lang = () => cur;
export const LANGS = [['ru', 'Русский'], ['en', 'English']];

export function setLang(l) {
  cur = l === 'en' ? 'en' : 'ru';
  try { localStorage.setItem('wwdc.lang', cur); } catch {}
  document.documentElement.lang = cur;
}

export function t(s, v) {
  let r = s;
  if (cur === 'en') {
    if (EN[s] != null) r = EN[s];
    else { (window.wwdcI18nMissing ||= new Set()).add(s); }
  }
  if (v) r = r.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));
  return r;
}
