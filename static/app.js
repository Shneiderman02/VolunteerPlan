"use strict";

const app = document.querySelector("#app");
const dialog = document.querySelector("#dialog");
const toast = document.querySelector("#toast");
const browserPrototype = window.volunteerPlanPrototype;
const state = { data: null, page: "home", filter: "active", query: "", action: "", request: 0 };
const icons = {
  home: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  shifts: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18m-12 5 2 2 4-4"/>',
  actions: '<path d="M3 8h4l11-5v14L7 13H3zm4 5 2 7H6l-2-7m17-5v5"/>',
  volunteers: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2m2-15a3 3 0 0 1 0 6m1 3a5 5 0 0 1 3 4v2"/>',
  attendance: '<rect x="5" y="5" width="14" height="16" rx="2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="m9 14 2 2 4-4"/>',
  statistics: '<path d="M4 3v17h17M8 16v-4m5 4V7m5 9v-6"/>',
  documents: '<path d="M13 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9zm0 0v6h6M8 13h8m-8 4h6"/>',
  notifications: '<path d="M18 8a6 6 0 0 0-12 0c0 6-3 7-3 9h18c0-2-3-3-3-9m-8 12a2 2 0 0 0 4 0"/>',
  logout: '<path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5m4-4 4-4-4-4m-5 4h9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  place: '<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  edit: '<path d="m4 16-1 5 5-1L20 8l-4-4Zm10-10 4 4"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  print: '<path d="M7 8V3h10v5M7 17H4V9h16v8h-3m-10-3h10v7H7zM16 11h1"/>',
  trash: '<path d="M4 6h16M9 6V3h6v3m3 0-1 15H7L6 6m4 4v7m4-7v7"/>'
};
const nav = {
  home: "Обзор", shifts: "Смены", actions: "Акции", volunteers: "Волонтёры", attendance: "Явка",
  statistics: "Статистика", documents: "Документы", notifications: "Уведомления"
};
const titles = { home: "Обзор", attendance: "Неполная явка" };
const coordinator = () => state.data?.user.role === "coordinator";
const more = (text, command, id, style = "secondary", glyph = "") =>
  `<button type="button" class="btn ${style}" data-do="${command}"${id ? ` data-id="${id}"` : ""}>${glyph ? icon(glyph) : ""}${text}</button>`;
const icon = (name) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || ""}</svg>`;
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const dateParts = (date) => date.slice(0, 10).split("-");
const dayText = (date) => dateParts(date).reverse().join(".");
const hours = (value) => new Intl.NumberFormat("ru-RU").format((value || 0) / 2);
const time = (value) => value.slice(11, 16);
const isPast = (shift) => shift.end <= state.data.now;
const hasStarted = (shift) => shift.start <= state.data.now;
const myBooking = (id) => state.data.bookings?.find((booking) => booking.shift_id === id);
const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toLocaleUpperCase("ru");
const find = (list, id) => state.data[list].find((item) => item.id === id);
const unread = () => state.data.notifications?.filter((item) => !item.read).length || 0;
const requestId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, "0")).join("");

async function api(path, method = "GET", body = {}, key = "") {
  if (browserPrototype) return browserPrototype.request(path, method, body, key);
  const options = { method, headers: {} };
  if (method !== "GET") {
    options.headers["Content-Type"] = "application/json";
    if (key) options.headers["X-Request-Id"] = key;
    options.body = JSON.stringify(body);
  }
  const response = await fetch(`/api/${path}`, options);
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || "Не удалось выполнить запрос.");
    error.status = response.status;
    throw error;
  }
  return data;
}

let toastTimer;
function flash(message, error = false) {
  clearTimeout(toastTimer);
  const notice = dialog.querySelector(".dialog-notice");
  if (notice) notice.remove();
  toast.textContent = message;
  toast.classList.toggle("error", error);
  if (dialog.open) {
    const feedback = document.createElement("p");
    feedback.className = `dialog-notice${error ? " form-error" : ""}`;
    feedback.setAttribute("role", error ? "alert" : "status");
    feedback.textContent = message;
    dialog.querySelector(".dialog-head").after(feedback);
    feedback.scrollIntoView({ block: "nearest" });
    toast.hidden = true;
    toastTimer = setTimeout(() => feedback.remove(), 4300);
    return;
  }
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4300);
}

function brand() {
  return '<div class="brand"><img src="./mark.svg" width="40" height="40" alt=""><span>Volunteer<span class="brand-plan">Plan</span></span></div>';
}

function demoControls() {
  const actors = browserPrototype.actors().map((actor) => [actor.id,
    `${actor.role === "coordinator" ? "Координатор" : "Волонтёр"} — ${actor.name}`]);
  if (!state.data) actors.unshift(["", "Выберите аккаунт"]);
  return `<div class="demo-bar"><div><strong>Интерактивный прототип</strong><span>Тестовые данные хранятся в этом браузере.</span></div>
    <div class="demo-controls">${select("Аккаунт", "demo-actor", actors, state.data?.user.id || "", 'id="demo-actor"')}
    ${more("Сбросить", "demo-reset", 0, "secondary")}<a class="text-link" href="./VolunteerPlan.zip">Скачать ZIP</a></div></div>`;
}

async function demoSwitch(id) {
  browserPrototype.switchActor(id);
  Object.assign(state, { page: "home", filter: "active", query: "", action: "" });
  history.replaceState(null, "", "#home");
  if (dialog.open) dialog.close();
  await refresh();
}

function login(setup) {
  state.data = null;
  if (dialog.open) dialog.close();
  if (browserPrototype) {
    app.innerHTML = `<main class="content">${heading("VolunteerPlan", "Выберите демонстрационный аккаунт, чтобы продолжить.")}${demoControls()}</main>`;
    return;
  }
  app.innerHTML = `<main class="auth"><div class="auth-art">
      ${brand()}<div class="auth-copy"><div class="auth-art-mark" aria-hidden="true">${icon("shifts")}</div>
      <h1>Добрые дела<br> по расписанию</h1>
      <p>Акции, волонтёрские смены и часы участия в одном месте.</p></div>
      <span class="auth-footer">VolunteerPlan</span>
    </div><div class="auth-panel"><div class="auth-box">
      <h2>${setup ? "Первый запуск" : "Вход в VolunteerPlan"}</h2>
      <p>${setup ? "Создайте аккаунт координатора, чтобы начать работу." : "Введите логин и пароль вашего аккаунта."}</p>
      <form id="auth-form">
        ${setup ? '<label>Имя координатора<input name="name" autocomplete="name" maxlength="150" required autofocus></label>' : ""}
        <label>Логин<input name="login" autocomplete="username" maxlength="64" ${setup ? 'minlength="3"' : "autofocus"} required></label>
        <label>Пароль<input type="password" name="password" autocomplete="${setup ? "new-password" : "current-password"}" maxlength="128" ${setup ? 'minlength="8"' : ""} required></label>
        <p class="form-error" role="alert" hidden></p>
        <button class="btn primary wide">${setup ? "Создать аккаунт" : "Войти"}${icon("arrow")}</button>
      </form>
    </div></div></main>`;
  document.querySelector("#auth-form").addEventListener("submit", (event) => {
    submit(event, async (values) => {
      await api(setup ? "setup" : "login", "POST", values);
      state.page = "home";
      state.filter = "active";
      state.query = "";
      state.action = "";
      history.replaceState(null, "", "#home");
      await refresh();
    });
  });
}

async function init() {
  const session = await api("session");
  if (!session.user) {
    login(session.setup);
    return;
  }
  state.page = location.hash.slice(1) || "home";
  await refresh();
}

function allowed() {
  return coordinator()
    ? ["home", "shifts", "actions", "volunteers", "attendance", "statistics", "documents"]
    : ["home", "shifts", "actions", "statistics", "documents", "notifications"];
}

async function contentData(page) {
  if (page === "documents") {
    const [documents, statistics] = await Promise.all([api("documents"), coordinator() ? [] : api("statistics")]);
    return { documents, participation: statistics[0] };
  }
  return page === "statistics" ? api(page) : null;
}

async function refresh() {
  const result = await api("overview");
  state.data = result;
  await renderPage();
}

async function renderPage() {
  const load = ++state.request;
  if (!allowed().includes(state.page)) state.page = "home";
  const page = state.page;
  const extra = await contentData(page);
  if (load !== state.request) return;
  const role = coordinator() ? "Координатор" : "Волонтёр";
  const label = titles[page] || nav[page];
  const navLink = (item) => `<a href="#${item}" class="nav-link${page === item ? " selected" : ""}" ${page === item ? 'aria-current="page"' : ""}>
    ${icon(item)}<span>${nav[item]}</span>${item === "notifications" && unread() ? `<b class="nav-count">${unread()}</b>` : ""}</a>`;
  const links = allowed().filter((item) => !["statistics", "documents", "notifications"].includes(item));
  const records = allowed().filter((item) => !links.includes(item));
  app.innerHTML = `<div class="shell"><aside class="sidebar" id="sidebar">
      ${brand()}<nav aria-label="Разделы приложения"><p class="nav-heading">Рабочее пространство</p>${links.map(navLink).join("")}
      <p class="nav-heading records-heading">Участие</p>${records.map(navLink).join("")}</nav>
      <div class="sidebar-footer"><div class="profile"><div class="avatar">${esc(initials(state.data.user.name))}</div>
      <div class="profile-text"><strong>${esc(state.data.user.name)}</strong><span>${role}</span></div>
      <button type="button" class="icon-btn logout" title="Выйти" aria-label="Выйти" data-do="logout">${icon("logout")}</button></div></div>
    </aside><div class="workspace">
    <header class="topbar"><div><button type="button" class="icon-btn mobile-menu" data-do="menu" aria-label="Меню" aria-controls="sidebar" aria-expanded="false">${icon("menu")}</button>
      <span class="crumb-app">VolunteerPlan</span><span class="slash">/</span><strong>${label}</strong></div>
      ${coordinator() ? '<span class="top-role">Панель координатора</span>' : `<a class="icon-btn bell" href="#notifications" title="Уведомления" aria-label="Уведомления, непрочитанных ${unread()}">${icon("notifications")}${unread() ? `<b>${unread()}</b>` : ""}</a>`}
    </header>${browserPrototype ? demoControls() : ""}<main class="content" id="main">${pageContent(page, extra)}</main></div></div>`;
}

function heading(title, subtitle, buttons = "") {
  return `<div class="page-heading"><div><h1>${title}</h1><p>${subtitle}</p></div>${buttons ? `<div class="heading-actions">${buttons}</div>` : ""}</div>`;
}

function empty(glyph, title, message, action = "") {
  return `<div class="empty"><span class="empty-icon">${icon(glyph)}</span><h3>${title}</h3><p>${message}</p>${action}</div>`;
}

function metric(label, value, glyph, href, tone, detail) {
  return `<a class="metric" href="#${href}"><span class="metric-label">${label}</span><span class="metric-icon ${tone}">${icon(glyph)}</span>
  <strong>${value}</strong><span class="metric-detail">${detail}</span></a>`;
}

function upcoming() {
  return state.data.shifts.filter((shift) => !shift.cancelled && !hasStarted(shift));
}

function attendancePending() {
  return state.data.shifts.filter((shift) => !shift.cancelled && isPast(shift) && shift.unmarked);
}

function shiftButton(label = "Новая смена", style = "primary") {
  return more(label, "shift-form", 0, style, "plus");
}

function pageContent(page, extra) {
  if (page === "home") return home();
  if (page === "shifts") return shiftsPage();
  if (page === "actions") return actionsPage();
  if (page === "volunteers") return volunteersPage();
  if (page === "attendance") return attendancePage();
  if (page === "statistics") return statsPage(extra);
  if (page === "documents") return documentsPage(extra);
  return notificationsPage();
}

function home() {
  const upcomingShifts = upcoming();
  const localDate = new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long" }).format(new Date(state.data.now));
  const today = localDate[0].toLocaleUpperCase("ru") + localDate.slice(1);
  const pending = attendancePending();
  const bookings = state.data.bookings || [];
  const checked = bookings.reduce((sum, booking) => sum + (booking.half_hours || 0), 0);
  const next = coordinator() ? upcomingShifts : upcomingShifts.filter((shift) => myBooking(shift.id));
  return `<div class="dashboard-date">${icon("shifts")}${esc(today)}</div>
    ${heading("Обзор", coordinator() ? "Управляйте акциями, сменами и участием волонтёров." : "Следите за своими сменами и подтверждёнными часами.",
      coordinator() ? shiftButton() : '<a class="btn primary" href="#shifts">Найти смену</a>')}
    <div class="metrics">
      ${metric("Предстоящие смены", upcomingShifts.length, "shifts", "shifts", "mint", "В расписании")}
      ${coordinator()
        ? metric("Акции", state.data.actions.length, "actions", "actions", "sand", "В каталоге") +
          metric("Волонтёры", state.data.volunteers.length, "volunteers", "volunteers", "lilac", "Зарегистрировано") +
          metric("Неполная явка", pending.length, "attendance", "attendance", "peach", "Требуют отметки")
        : metric("Мои записи", next.length, "attendance", "shifts", "sand", "Включая лист ожидания") +
          metric("Подтверждённые часы", hours(checked), "clock", "statistics", "lilac", "За всё время") +
          metric("Непрочитанные", unread(), "notifications", "notifications", "peach", "В ленте уведомлений")}
    </div>
    <section class="panel schedule-panel"><header class="section-head"><h2>${coordinator() ? "Ближайшие смены" : "Мои ближайшие смены"}</h2>
    <a href="#shifts" class="text-link">Все смены ${icon("arrow")}</a></header>
    ${next.length ? next.slice(0, 5).map((shift) => shiftRow(shift)).join("") :
      empty("shifts", "Предстоящих смен пока нет",
        coordinator() ? "Добавьте смену, чтобы волонтёры могли записаться." : "Запишитесь на подходящую смену в расписании.",
        coordinator() ? shiftButton("Добавить смену", "secondary") : '<a class="btn secondary" href="#shifts">Открыть расписание</a>')}
    </section>
    ${coordinator() && pending.length ? `<section class="panel"><header class="section-head"><h2>Требуют отметки явки</h2>
      <a class="text-link" href="#attendance">К списку ${icon("arrow")}</a></header>
      ${pending.slice(0, 3).map((shift) => shiftRow(shift, true)).join("")}</section>` : ""}`;
}

function shiftStatus(shift, booking) {
  if (shift.cancelled) return '<span class="pill red">Отменена</span>';
  if (booking?.attendance === "present") return `<span class="pill green">Пришёл · ${hours(booking.half_hours)} ч</span>`;
  if (booking?.attendance === "absent") return '<span class="pill gray">Не пришёл</span>';
  if (isPast(shift)) return '<span class="pill gray">Завершена</span>';
  if (hasStarted(shift)) return '<span class="pill green">Идёт сейчас</span>';
  if (booking?.state === "waiting") return `<span class="pill amber">В очереди · № ${booking.position}</span>`;
  if (booking?.state === "booked") return '<span class="pill green">Вы записаны</span>';
  return shift.booked >= shift.capacity ? '<span class="pill amber">Мест нет</span>' : '<span class="pill green">Открыта запись</span>';
}

function shiftRow(shift, pending = false) {
  const booking = myBooking(shift.id);
  const date = new Date(shift.start);
  const month = new Intl.DateTimeFormat("ru-RU", {month: "short"}).format(date).replace(".", "");
  return `<article class="shift-row"><div class="date-tile"><strong>${date.getDate()}</strong><span>${esc(month)}</span></div>
    <div class="shift-main"><h3><button type="button" class="row-title" data-do="shift" data-id="${shift.id}">${esc(shift.title)}</button></h3>
    <div class="shift-meta"><span>${icon("clock")}${time(shift.start)}–${shift.end.slice(0, 10) === shift.start.slice(0, 10) ? time(shift.end) : `${dayText(shift.end)} ${time(shift.end)}`}</span>
    <span>${icon("place")}${esc(shift.place)}</span></div></div>
    <div class="shift-status">${pending ? `<span class="pill amber">Без отметки · ${shift.unmarked}</span>` : shiftStatus(shift, booking)}
    <small>Занято: ${shift.booked} из ${shift.capacity}${coordinator() && shift.waiting ? ` · очередь ${shift.waiting}` : ""}</small></div>
    ${more(pending ? "Отметить явку" : "Открыть", "shift", shift.id, "secondary")}</article>`;
}

function shiftsPage() {
  const tabs = [["active", "Предстоящие"], ["past", "Прошедшие"], ["cancelled", "Отменённые"]];
  if (!coordinator()) tabs.splice(1, 0, ["mine", "Мои записи"]);
  return `${heading("Смены", coordinator() ? "Расписание, записи и лист ожидания." : "Выберите смену и запишитесь на участие.", coordinator() ? shiftButton() : "")}
    <div class="toolbar"><div class="tabs" aria-label="Период">${tabs.map(([key, label]) =>
      `<button type="button" data-do="filter" data-filter="${key}" aria-pressed="${state.filter === key}">${label}</button>`).join("")}</div>
    <label class="compact-label">Акция<select id="action-filter"><option value="">Все акции</option>
      ${state.data.actions.map((action) => `<option value="${action.id}"${String(action.id) === state.action ? " selected" : ""}>${esc(action.title)}</option>`).join("")}
    </select></label></div><section class="panel" aria-label="Список смен">${filteredShifts()}</section>`;
}

function filteredShifts() {
  const list = state.data.shifts.filter((shift) => {
    if (state.action && String(shift.action_id) !== state.action) return false;
    if (state.filter === "mine") return Boolean(myBooking(shift.id));
    if (state.filter === "cancelled") return shift.cancelled;
    return !shift.cancelled && (state.filter === "past" ? isPast(shift) : !isPast(shift));
  });
  if (state.filter === "past" || state.filter === "cancelled") list.reverse();
  return list.length ? list.map((shift) => shiftRow(shift)).join("") :
    empty("shifts", "Смены не найдены", "В этом разделе пока нет смен.");
}

function actionsPage() {
  const cards = state.data.actions.map((action) => `<article class="action-card panel">
    <span class="metric-icon sand">${icon("actions")}</span><h3>${esc(action.title)}</h3>
    ${action.description ? `<p>${esc(action.description)}</p>` : ""}
    <div class="action-foot"><a href="#shifts" class="text-link" data-do="action-shifts" data-id="${action.id}">Смены · ${action.shift_count} ${icon("arrow")}</a>
    ${coordinator() ? more("Изменить", "action-form", action.id, "secondary", "edit") : ""}</div></article>`);
  return `${heading("Акции", "Список волонтёрских акций.", coordinator() ? more("Новая акция", "action-form", 0, "primary", "plus") : "")}
    ${cards.length ? `<section class="cards">${cards.join("")}</section>` :
    `<section class="panel">${empty("actions", "Акций пока нет", coordinator() ? "Создайте акцию, чтобы добавить к ней смены." : "Акции появятся здесь, когда координатор их создаст.")}</section>`}`;
}

function volunteersPage() {
  return `${heading("Волонтёры", "Аккаунты, контакты и примечания.", more("Новый волонтёр", "volunteer-form", 0, "primary", "plus"))}
    <div class="toolbar"><label class="search" aria-label="Поиск волонтёров">${icon("search")}
    <input id="volunteer-search" type="search" placeholder="Поиск по имени, логину или контакту" value="${esc(state.query)}"></label></div>
    <section class="panel" id="volunteer-list">${volunteerList()}</section>`;
}

function volunteerList() {
  const q = state.query.trim().toLocaleLowerCase("ru");
  const list = state.data.volunteers.filter((user) =>
    !q || [user.name, user.login, user.contact].some((value) => value.toLocaleLowerCase("ru").includes(q)));
  if (!list.length) return empty("volunteers", "Волонтёры не найдены", q ? "Попробуйте изменить запрос." : "После создания аккаунта волонтёр сможет войти и записаться на смену.");
  return `<div class="table-wrap"><table><thead><tr><th>Волонтёр</th><th>Контакт</th><th>Примечание</th><th>Действия</th></tr></thead><tbody>
    ${list.map((user) => `<tr><td><div class="person"><span class="avatar">${esc(initials(user.name))}</span>
    <div><strong>${esc(user.name)}</strong><small>${esc(user.login)}</small></div></div></td>
    <td>${esc(user.contact) || "—"}</td><td class="note-cell">${esc(user.note) || "—"}</td>
    <td>${more("Изменить", "volunteer-form", user.id, "secondary", "edit")}</td></tr>`).join("")}</tbody></table></div>`;
}

function attendancePage() {
  const list = attendancePending();
  return `${heading("Неполная явка", "Завершённые смены, в которых остались волонтёры без отметки.")}
    <section class="panel">${list.length ? list.map((shift) => shiftRow(shift, true)).join("") :
      empty("attendance", "Все отметки внесены", "Завершённые смены без неполной явки здесь не отображаются.")}</section>`;
}

function statsPage(data) {
  return `${heading("Статистика", "Подтверждённое участие в сменах за всё время.")
    }<section class="panel">${data.length ? `<div class="table-wrap"><table><thead><tr><th>Волонтёр</th><th>Смены</th><th>Часы</th></tr></thead>
    <tbody>${data.map((row) => `<tr><td><strong>${esc(row.name)}</strong></td><td>${row.shift_count}</td><td>${hours(row.half_hours)}</td></tr>`).join("")}</tbody></table></div>` :
    empty("statistics", "Статистики пока нет", "Данные появятся после добавления волонтёров.")}</section>`;
}

function documentsPage({ documents: data, participation }) {
  const quickDownloads = participation?.half_hours > 0 ? `<section class="panel document-summary" aria-labelledby="participation-summary">
    <div><h2 id="participation-summary">Ваше участие подтверждено</h2><p>Смены: ${participation.shift_count} · Часы: ${hours(participation.half_hours)}</p></div>
    <div class="document-actions">${more("Скачать благодарственное письмо", "download-thanks")}
      ${more("Скачать справку за всё время", "download-all", 0, "primary")}</div></section>` : "";
  return `${heading("Документы", coordinator() ? "Справки об участии и сертификаты." : "Справки об участии, благодарственные письма и сертификаты.",
    coordinator() ? "" : more("Справка за период или акцию", "reference-form", 0, "secondary", "plus"))}
  ${quickDownloads}
  <section class="panel">${data.length ? `<div class="table-wrap"><table><thead><tr><th>Документ</th>${coordinator() ? "<th>Волонтёр</th>" : ""}
    <th>Основание</th><th>Выдан</th><th>Действия</th></tr></thead><tbody>
    ${data.map((doc) => `<tr><td><strong>${doc.kind === "certificate" ? "Сертификат" : "Справка об участии"}</strong><small>${esc(doc.number)}</small></td>
    ${coordinator() ? `<td>${esc(doc.name)}</td>` : ""}<td>${esc(doc.scope)}</td><td>${dayText(doc.created)}</td><td><div class="document-actions">
    ${more("Открыть", "document", doc.id)}${more("Скачать PDF", "download-document", doc.id)}</div></td></tr>`).join("")}
    </tbody></table></div>` : empty("documents", "Выданных справок и сертификатов пока нет",
      coordinator() ? "Здесь появятся сформированные справки и выданные сертификаты." :
      participation?.half_hours > 0 ? "Скачайте готовую справку или выберите акцию или период." : "Справки и благодарственные письма доступны после подтверждения часов.")}</section>`;
}

function notificationsPage() {
  const items = state.data.notifications;
  return `${heading("Уведомления", `Непрочитанных: ${unread()}.`)}
    <section class="panel">${items.length ? items.map((item) => `<article class="notification ${item.read ? "" : "unread"}">
    <span class="metric-icon ${item.read ? "gray" : "mint"}">${icon("notifications")}</span><div><h3>${esc(item.title)}</h3>
    <p>${esc(item.message)}</p><small>${dayText(item.created)} · ${time(item.created)}</small></div>
    ${item.read ? "" : more("Отметить прочитанным", "read", item.id, "secondary", "check")}</article>`).join("") :
    empty("notifications", "Уведомлений пока нет", "Здесь будут сообщения о записях, изменениях смен и подтверждённых часах.")}</section>`;
}


function modal(title, body, wide = false) {
  dialog.classList.toggle("dialog-wide", wide);
  dialog.innerHTML = `<header class="dialog-head"><h2 id="dialog-title">${title}</h2>
  <button class="icon-btn" type="button" data-do="close" aria-label="Закрыть">${icon("close")}</button></header>${body}`;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector("[autofocus]")?.focus();
}

function input(label, name, value = "", attributes = "", type = "text") {
  return `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${attributes}></label>`;
}

function textarea(label, name, value, maximum) {
  return `<label>${label}<textarea name="${name}" maxlength="${maximum}" rows="3">${esc(value)}</textarea></label>`;
}

function select(label, name, options, selected = "", attributes = "") {
  return `<label>${label}<select name="${name}" ${attributes}>${options
    .map(([value, text]) => `<option value="${esc(value)}"${String(selected) === String(value) ? " selected" : ""}>${esc(text)}</option>`).join("")}
    </select></label>`;
}

function form(fields, label, danger = "") {
  return `<form class="dialog-body">${fields}<p class="form-error" role="alert" hidden></p>
    <div class="dialog-actions"><div>${danger}</div><div>${more("Закрыть", "close")}<button class="btn primary">${label}</button></div></div></form>`;
}

async function submit(event, handler) {
  event.preventDefault();
  const node = event.currentTarget;
  if (node.dataset.busy) return;
  const feedback = node.querySelector(".form-error");
  const values = Object.fromEntries(new FormData(node));
  const control = event.submitter || node.querySelector("button:not([type])");
  node.dataset.busy = "1";
  if (control) control.disabled = true;
  if (feedback) feedback.hidden = true;
  try {
    await handler(values);
  } catch (error) {
    if (error.status === 401 && state.data) {
      showError(error);
    } else if (feedback) {
      feedback.textContent = error.message;
      feedback.hidden = false;
      feedback.scrollIntoView({ block: "nearest" });
    } else flash(error.message, true);
  } finally {
    delete node.dataset.busy;
    if (control) control.disabled = false;
  }
}

function attachForm(handler) {
  const node = dialog.querySelector("form");
  const key = requestId();
  node.addEventListener("submit", (event) => submit(event, (values) => handler(values, key, node)));
}

async function finish(message, reopen) {
  if (!reopen && dialog.open) dialog.close();
  await refresh();
  if (reopen) await reopen();
  flash(message);
}

function actionForm(id) {
  const action = id ? find("actions", id) : {};
  modal(id ? "Редактировать акцию" : "Новая акция", form(
    input("Название", "title", action.title, 'maxlength="150" required autofocus') +
    textarea("Описание", "description", action.description, 2000),
    id ? "Сохранить" : "Создать акцию",
    id ? more("Удалить", "delete-action", id, "danger", "trash") : ""));
  attachForm(async (values, key) => {
    await api(id ? `actions/${id}` : "actions", id ? "PUT" : "POST", values, key);
    await finish(id ? "Акция обновлена." : "Акция создана.");
  });
}

function volunteerForm(id) {
  const person = id ? find("volunteers", id) : {};
  modal(id ? "Редактировать волонтёра" : "Новый волонтёр", form(
    input("Имя", "name", person.name, 'maxlength="150" required autofocus') +
    (id ? `<p class="muted">Логин: <strong>${esc(person.login)}</strong></p>` :
      `<div class="form-grid">${input("Логин", "login", "", 'minlength="3" maxlength="64" autocomplete="off" required')}
      ${browserPrototype ? "" : input("Пароль", "password", "", 'minlength="8" maxlength="128" autocomplete="new-password" required', "password")}</div>`) +
    input("Контакт", "contact", person.contact, 'maxlength="250"') +
    textarea("Примечание", "note", person.note, 1500) +
    (person.has_history ? '<p class="muted">Удаление недоступно: у волонтёра есть история участия.</p>' : ""),
    id ? "Сохранить" : "Создать аккаунт",
    id && !person.has_history ? more("Удалить", "delete-volunteer", id, "danger", "trash") : ""));
  attachForm(async (values, key) => {
    await api(id ? `volunteers/${id}` : "volunteers", id ? "PUT" : "POST", values, key);
    await finish(id ? "Данные волонтёра обновлены." : "Аккаунт волонтёра создан.");
  });
}

function shiftForm(id) {
  const actions = state.data.actions;
  if (!actions.length) {
    modal("Добавление смены", `<div class="dialog-body"><p>Сначала создайте акцию, к которой будет относиться смена.</p>
      <div class="button-row">${more("Создать акцию", "action-form", 0, "primary", "plus")}</div></div>`);
    return;
  }
  const shift = id ? find("shifts", id) : {};
  modal(id ? "Редактировать смену" : "Новая смена", form(
    select("Акция", "action_id", actions.map((action) => [action.id, action.title]), shift.action_id || state.action, "required autofocus") +
    `<div class="form-grid">${input("Дата и время начала", "start", shift.start?.slice(0, 16), "required", "datetime-local")}
    ${input("Дата и время окончания", "end", shift.end?.slice(0, 16), "required", "datetime-local")}</div>` +
    input("Место", "place", shift.place, 'maxlength="250" required') +
    input("Число мест", "capacity", shift.capacity || 10, 'required min="1" max="10000" step="1"', "number"),
    id ? "Сохранить" : "Создать смену"));
  const start = dialog.querySelector('[name="start"]');
  const end = dialog.querySelector('[name="end"]');
  start.addEventListener("change", () => { if (!end.value) end.value = start.value; });
  attachForm(async (values, key) => {
    values.action_id = Number(values.action_id);
    values.capacity = Number(values.capacity);
    await api(id ? `shifts/${id}` : "shifts", id ? "PUT" : "POST", values, key);
    await finish(id ? "Смена обновлена." : "Смена создана.");
  });
}

function shiftFacts(shift) {
  const endDate = shift.end.slice(0, 10) === shift.start.slice(0, 10) ? "" : `${dayText(shift.end)} `;
  return `<div class="shift-facts">${shiftStatus(shift, myBooking(shift.id))}
    <span>${icon("shifts")}${dayText(shift.start)}, ${time(shift.start)} — ${endDate}${time(shift.end)}</span>
    <span>${icon("place")}${esc(shift.place)}</span>
    <span>${icon("volunteers")} Занято: ${shift.booked} из ${shift.capacity}</span></div>`;
}

function withdrawButton(shift, person) {
  return `<button type="button" class="btn secondary" data-do="coord-withdraw" data-id="${shift}" data-person="${person}">Снять</button>`;
}

async function openShift(id) {
  const shift = find("shifts", id);
  if (!shift) throw new Error("Смена уже удалена. Обновите список.");
  if (!coordinator()) {
    const booking = myBooking(id);
    const open = !shift.cancelled && !hasStarted(shift);
    const full = shift.booked >= shift.capacity;
    const control = !open ? "" : booking
      ? more(booking.state === "waiting" ? "Выйти из листа ожидания" : "Отменить запись", "self-withdraw", id, "danger")
      : more(full ? "Встать в лист ожидания" : "Записаться", full ? "self-queue" : "self-enroll", id, "primary");
    modal(esc(shift.title), `<div class="dialog-body">${shiftFacts(shift)}
      ${control ? `<div class="button-row">${control}</div>` : ""}</div>`);
    return;
  }

  const roster = await api(`shifts/${id}/roster`);
  const booked = roster.filter((person) => person.state === "booked");
  const waiting = roster.filter((person) => person.state === "waiting");
  const available = state.data.volunteers.filter((person) => !roster.some((item) => item.user_id === person.id));
  const hasAttendance = booked.some((person) => person.attendance);
  const canMark = isPast(shift) && !shift.cancelled;
  const manage = !shift.cancelled && !hasAttendance ? more("Изменить", "shift-form", id, "secondary", "edit") +
    more("Отменить смену", "cancel-shift", id, "danger") : "";
  const enrollForm = (shift.cancelled || hasStarted(shift) || !available.length) ? "" :
    `<form id="enroll-form" class="inline-form">${select("Волонтёр", "user_id", [["", "Выберите волонтёра"], ...available.map((person) => [person.id, person.name])], "", "required")}
    <button class="btn primary">${shift.booked < shift.capacity ? "Записать" : "Добавить в очередь"}</button>
    <p class="form-error" role="alert" hidden></p></form>`;
  const rosterRows = booked.map((person) => `<tr data-user="${person.user_id}"><td><strong>${esc(person.name)}</strong>${person.contact ? `<small>${esc(person.contact)}</small>` : ""}</td>
    <td>${canMark ? `<select class="mark-attendance" aria-label="Явка — ${esc(person.name)}">
      ${[["", "Без отметки"], ["present", "Пришёл"], ["absent", "Не пришёл"]]
        .filter(([value]) => value || !person.attendance).map(([value, label]) =>
        `<option value="${value}"${value === (person.attendance || "") ? " selected" : ""}>${label}</option>`).join("")}</select>` :
      (person.attendance === "present" ? "Пришёл" : person.attendance === "absent" ? "Не пришёл" : "—")}</td>
    <td>${canMark ? `<input class="mark-hours" aria-label="Часы — ${esc(person.name)}" type="number" step="0.5" min="0" required
      value="${(person.half_hours || 0) / 2}" ${person.attendance === "present" ? "" : "disabled"}>` :
      person.attendance ? hours(person.half_hours) : "—"}</td>
    <td>${!shift.cancelled && !person.attendance ? withdrawButton(id, person.user_id) : ""}</td></tr>`).join("");
  modal(esc(shift.title), `<div class="dialog-body">${shiftFacts(shift)}
    ${!hasAttendance ? `<div class="button-row">${manage}${more("Удалить", "delete-shift", id, "danger", "trash")}</div>` : ""}
    ${enrollForm}<h3>Записанные · ${booked.length}</h3>
    ${booked.length ? `<form id="attendance-form"><div class="table-wrap roster-table"><table><thead><tr><th>Волонтёр</th><th>Явка</th><th>Часы</th><th></th></tr></thead>
    <tbody>${rosterRows}</tbody></table></div>${canMark ?
    '<p class="form-error" role="alert" hidden></p><div class="button-row"><button class="btn primary">Сохранить явку</button></div>' : ""}</form>` :
    '<p class="muted">На смену пока никто не записан.</p>'}
    <h3>Лист ожидания · ${waiting.length}</h3>
    ${waiting.length ? `<ol class="wait-list">${waiting.map((person) => `<li><span>${esc(person.name)}${person.contact ? `<small>${esc(person.contact)}</small>` : ""}</span>
      ${shift.cancelled ? "" : withdrawButton(id, person.user_id)}</li>`).join("")}</ol>` : '<p class="muted">В очереди никого нет.</p>'}</div>`, true);
  const eform = dialog.querySelector("#enroll-form");
  if (eform) eform.addEventListener("submit", (event) => submit(event, async (values) => {
    const result = await api(`shifts/${id}/enroll`, "POST", { user_id: Number(values.user_id), queue: shift.booked >= shift.capacity });
    await finish(result.state === "waiting" ? "Волонтёр добавлен в лист ожидания." : "Волонтёр записан.", () => openShift(id));
  }));
  const aform = dialog.querySelector("#attendance-form");
  if (canMark && aform) {
    aform.addEventListener("change", (event) => {
      if (!event.target.matches(".mark-attendance")) return;
      const box = event.target.closest("tr").querySelector(".mark-hours");
      box.disabled = event.target.value !== "present";
      if (box.disabled) box.value = 0;
    });
    aform.addEventListener("submit", (event) => submit(event, async () => {
      const entries = Array.from(aform.querySelectorAll("[data-user]")).map((row) => ({
        user_id: Number(row.dataset.user), attendance: row.querySelector(".mark-attendance").value,
        hours: row.querySelector(".mark-hours").value
      })).filter((item) => item.attendance);
      await api(`shifts/${id}/attendance`, "POST", { entries });
      await finish("Явка сохранена.", () => openShift(id));
    }));
  }
}


function confirmChange(title, message, label, handler, back) {
  modal(title, `<form class="dialog-body"><p>${message}</p><p class="form-error" role="alert" hidden></p>
    <div class="dialog-actions"><div></div><div><button class="btn secondary" type="button" id="confirm-back">Назад</button>
    <button class="btn danger-solid">${label}</button></div></div></form>`);
  dialog.querySelector("#confirm-back").addEventListener("click", () => {
    if (back) Promise.resolve().then(back).catch(showError); else dialog.close();
  });
  attachForm(handler);
}

function referenceForm() {
  modal("Сформировать справку", form(
    select("Выбор данных", "mode", [["period", "За период"], ["action", "По акции"]], "period", "autofocus") +
    `<div id="reference-period" class="form-grid">${input("Начало периода", "first", "", "required", "date")}
    ${input("Конец периода", "last", "", "required", "date")}</div>
    <div id="reference-action" hidden>${select("Акция", "action_id", [["", "Выберите акцию"],
      ...state.data.actions.map((action) => [action.id, action.title])], "", "required disabled")}</div>`,
    "Сформировать"));
  dialog.querySelector('[name="mode"]').addEventListener("change", (event) => {
    const period = event.target.value === "period";
    for (const [key, visible] of [["period", period], ["action", !period]]) {
      const part = dialog.querySelector(`#reference-${key}`);
      part.hidden = !visible;
      part.querySelectorAll("input,select").forEach((control) => { control.disabled = !visible; });
    }
  });
  attachForm(async (values, key) => {
    if (values.action_id) values.action_id = Number(values.action_id);
    const result = await api("documents", "POST", { ...values, request_id: key });
    await finish("Справка сформирована.", () => openDocument(result.id));
  });
}

function documentContents(doc) {
  const certificate = doc.kind === "certificate";
  return {
    title: certificate ? "Сертификат волонтёра" : "Справка об участии",
    issued: `№ ${doc.number} · ${dayText(doc.created)}`,
    description: certificate ? "Подтверждается достижение 10 часов волонтёрской работы." :
      "Подтверждается участие указанного волонтёра в волонтёрских сменах. Ниже указаны смены с подтверждённой явкой и зачтённые часы.",
    name: doc.name, scope: doc.scope, shiftCount: doc.shift_count, confirmedHours: hours(doc.half_hours),
    footer: browserPrototype ? "Демонстрационный документ. Сформирован на тестовых данных." :
      "Документ сформирован в VolunteerPlan. При необходимости реквизиты и подпись добавляет организатор."
  };
}

async function openDocument(id) {
  const doc = await api(`documents/${id}`);
  const contents = documentContents(doc);
  modal(contents.title, `<div class="dialog-body"><article class="printed-document">
    ${brand()}<p class="printed-number">${esc(contents.issued)}</p><h2>${esc(contents.title)}</h2>
    <p>${esc(contents.description)}</p><strong class="printed-name">${esc(contents.name)}</strong><p>${esc(contents.scope)}</p>
    <dl><div><dt>Подтверждённые часы</dt><dd>${contents.confirmedHours}</dd></div><div><dt>Смены с участием</dt><dd>${contents.shiftCount}</dd></div></dl>
    <p class="printed-footer">${esc(contents.footer)}</p></article><div class="button-row">
    ${more("Скачать PDF", "download-document", id, "primary")}${more("Печать", "print", 0, "secondary", "print")}</div></div>`, true);
}

async function downloadDocument(id) {
  const doc = await api(`documents/${id}`);
  const contents = documentContents(doc);
  await window.volunteerPlanPdf(contents, `${contents.title} ${doc.number}.pdf`);
}

async function downloadThanks() {
  const [participation] = await api("statistics");
  if (coordinator() || !(participation?.half_hours > 0)) throw new Error("Благодарность доступна после подтверждения часов.");
  await window.volunteerPlanPdf({
    title: "Благодарственное письмо", issued: `Дата формирования: ${dayText(state.data.now)}`,
    description: "Благодарим за участие в волонтёрских акциях и помощь в проведении смен. Время и работа, которые вы вложили, помогают организаторам и участникам акций.",
    name: participation.name, scope: "Подтверждённое участие за всё время", shiftCount: participation.shift_count,
    confirmedHours: hours(participation.half_hours), footer: browserPrototype ?
      "Демонстрационный документ. Сформирован на тестовых данных." : "Письмо сформировано в VolunteerPlan."
  }, "Благодарственное письмо.pdf");
}

function showError(error) {
  if (error.status === 401) login(false);
  flash(error.message, true);
}

async function command(element) {
  const action = element.dataset.do;
  const id = Number(element.dataset.id || 0);
  if (action === "menu") {
    const open = document.querySelector(".shell").classList.toggle("mobile-open");
    element.setAttribute("aria-expanded", String(open));
  } else if (action === "close") {
    dialog.close();
  } else if (action === "logout") {
    await api("logout", "POST");
    login(false);
  } else if (action === "demo-reset" && browserPrototype) {
    confirmChange("Сбросить тестовые данные?", "Вернутся исходные акции, смены и записи из примера.",
      "Сбросить", async () => { browserPrototype.reset(); await demoSwitch(1); });
  } else if (action === "print") {
    window.print();
  } else if (action === "filter") {
    state.filter = element.dataset.filter;
    renderShiftList();
    document.querySelectorAll("[data-filter]").forEach((tab) => tab.setAttribute("aria-pressed", String(tab === element)));
  } else if (action === "action-shifts") {
    state.action = String(id);
    state.filter = "active";
    location.hash = "shifts";
  } else if (action === "shift") {
    await openShift(id);
  } else if (action === "shift-form") {
    shiftForm(id);
  } else if (action === "action-form") {
    actionForm(id);
  } else if (action === "volunteer-form") {
    volunteerForm(id);
  } else if (action === "reference-form") {
    referenceForm();
  } else if (action === "document") {
    await openDocument(id);
  } else if (action === "download-document") {
    await downloadDocument(id);
  } else if (action === "download-thanks") {
    await downloadThanks();
  } else if (action === "download-all") {
    const result = await api("documents", "POST", { mode: "all", request_id: requestId() });
    await downloadDocument(result.id);
    await refresh();
  } else if (action === "read") {
    await api(`notifications/${id}/read`, "POST");
    await refresh();
  } else if (action === "self-enroll" || action === "self-queue") {
    const result = await api(`shifts/${id}/enroll`, "POST", { queue: action === "self-queue" });
    await finish(result.state === "booked" ? "Вы записаны на смену." : "Вы в листе ожидания.");
  } else if (action === "self-withdraw" || action === "coord-withdraw") {
    const person = Number(element.dataset.person || 0);
    confirmChange("Снять запись", person ? "Снять волонтёра со смены или исключить из очереди?" : "Снять вашу запись на эту смену?",
      "Снять запись", async () => {
        await api(`shifts/${id}/withdraw`, "POST", person ? { user_id: person } : {});
        await finish("Запись снята.", person ? () => openShift(id) : undefined);
      }, () => openShift(id));
  } else if (action === "delete-action") {
    confirmChange("Удалить акцию?", "Акция и все её смены будут удалены. Участники получат уведомление об отмене.",
      "Удалить акцию", async () => {
        await api(`actions/${id}`, "DELETE");
        if (String(id) === state.action) state.action = "";
        await finish("Акция удалена.");
      }, () => actionForm(id));
  } else if (action === "delete-volunteer") {
    confirmChange("Удалить аккаунт?", "Волонтёр потеряет доступ к приложению.",
      "Удалить аккаунт", async () => {
        await api(`volunteers/${id}`, "DELETE");
        await finish("Аккаунт удалён.");
      }, () => volunteerForm(id));
  } else if (action === "delete-shift" || action === "cancel-shift") {
    const remove = action === "delete-shift";
    confirmChange(remove ? "Удалить смену?" : "Отменить смену?", "Записанные волонтёры и участники очереди получат уведомление об отмене.",
      remove ? "Удалить смену" : "Отменить смену", async () => {
        await api(remove ? `shifts/${id}` : `shifts/${id}/cancel`, remove ? "DELETE" : "POST");
        await finish(remove ? "Смена удалена." : "Смена отменена.");
      }, () => openShift(id));
  }
}

function renderShiftList() {
  document.querySelector(".content > .panel").innerHTML = filteredShifts();
}

document.addEventListener("click", async (event) => {
  const element = event.target.closest("[data-do]");
  if (!element) return;
  event.preventDefault();
  if (element.dataset.busy) return;
  element.dataset.busy = "1";
  try { await command(element); }
  catch (error) { showError(error); }
  finally { delete element.dataset.busy; }
});

document.addEventListener("change", (event) => {
  if (event.target.id === "demo-actor" && event.target.value) {
    demoSwitch(Number(event.target.value)).catch(showError);
    return;
  }
  if (event.target.id !== "action-filter") return;
  state.action = event.target.value;
  renderShiftList();
});

document.addEventListener("input", (event) => {
  if (event.target.id !== "volunteer-search") return;
  state.query = event.target.value;
  document.querySelector("#volunteer-list").innerHTML = volunteerList();
});

window.addEventListener("hashchange", () => {
  if (!state.data) return;
  state.page = location.hash.slice(1) || "home";
  refresh().catch(showError);
});

setInterval(async () => {
  if (!state.data || document.hidden || dialog.open || document.activeElement.matches("input,select,textarea")) return;
  const previous = state.data;
  try {
    const result = await api("overview");
    if (state.data !== previous || dialog.open) return;
    const changed = JSON.stringify({ ...previous, now: "" }) !== JSON.stringify({ ...result, now: "" }) ||
      result.shifts.some((shift) => (shift.end <= result.now) !== (shift.end <= previous.now) ||
        (shift.start <= result.now) !== (shift.start <= previous.now));
    state.data = result;
    if (changed) await renderPage();
  } catch (error) {
    if (error.status === 401) showError(error);
  }
}, 15000);

init().catch((error) => {
  app.innerHTML = `<main class="loading"><p>${esc(error.message)}</p><a href="/">Попробовать снова</a></main>`;
});

