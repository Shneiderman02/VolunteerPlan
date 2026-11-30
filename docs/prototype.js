(() => {
  "use strict";

  const storageKey = "volunteerplan.prototype.v1";
  const actorKey = "volunteerplan.prototype.actor";
  let memory;
  let actorId = 1;
  try {
    const stored = sessionStorage.getItem(actorKey);
    if (stored !== null) actorId = Number(stored);
  } catch {
    // The prototype still works in memory if storage is disabled.
  }

  function stamp(date = new Date()) {
    const pad = (part) => String(part).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  function sampleDate(offset, hour) {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    date.setHours(hour, 0, 0, 0);
    return stamp(date);
  }

  function seed() {
    const people = ["Демо-координатор", "Демо-волонтёр 1", "Демо-волонтёр 2", "Демо-волонтёр 3"];
    const users = people.map((name, index) => ({
      id: index + 1, name, role: index === 0 ? "coordinator" : "volunteer",
      login: index === 0 ? "demo-coordinator" : `demo-volunteer-${index}`, contact: "", note: "",
      has_history: index === 1 || index === 2 ? 1 : 0
    }));
    const actions = [
      { id: 20, title: "Помощь приюту", description: "Сортировка и упаковка вещей для приюта." },
      { id: 21, title: "Чистый парк", description: "Уборка пешеходных дорожек и сбор вторсырья." },
      { id: 22, title: "Книжный обмен", description: "Подготовка книг и помощь посетителям." }
    ];
    const shifts = [
      [30, 20, 1, 10, 13, "Штаб волонтёров", 4],
      [31, 21, 2, 11, 14, "Вход в городской парк", 1],
      [32, 22, 4, 12, 15, "Читальный зал", 6],
      [33, 20, -1, 9, 13, "Штаб волонтёров", 4],
      [34, 22, -5, 9, 15, "Читальный зал", 5]
    ].map(([id, action_id, offset, start, end, place, capacity]) => ({
      id, action_id, start: sampleDate(offset, start), end: sampleDate(offset, end), place, capacity, cancelled: 0
    }));
    const bookings = [
      [40, 30, 2, "booked", null, null],
      [41, 31, 3, "booked", null, null],
      [42, 31, 4, "waiting", null, null],
      [43, 33, 2, "booked", null, null],
      [44, 33, 3, "booked", "absent", 0],
      [45, 34, 2, "booked", "present", 12]
    ].map(([id, shift_id, user_id, state, attendance, half_hours]) => ({
      id, shift_id, user_id, state, attendance, half_hours
    }));
    return {
      next: 100, users, actions, shifts, bookings, documents: [], requests: {},
      notifications: [{ id: 60, user_id: 2, title: "Координатор внёс явку и часы",
        message: "Книжный обмен · 6 ч", created: sampleDate(-4, 17), read: 0 }]
    };
  }

  function write(db) {
    memory = JSON.stringify(db);
    try { localStorage.setItem(storageKey, memory); } catch { /* optional local persistence */ }
  }

  function read() {
    let raw = memory;
    try { raw = localStorage.getItem(storageKey) ?? memory; } catch { /* optional local persistence */ }
    if (raw) {
      try { return JSON.parse(raw); } catch { /* restore invalid storage from the sample */ }
    }
    const db = seed();
    write(db);
    return db;
  }

  function check(condition, message, status = 400) {
    if (!condition) throw Object.assign(new Error(message), { status });
  }

  function field(data, key, label, maximum, required = true) {
    const value = String(data[key] ?? "").trim();
    check((!required || value) && value.length <= maximum, `Проверьте поле «${label}».`);
    return value;
  }

  function entry(list, id) {
    const item = list.find((row) => row.id === id);
    check(item, "Запись не найдена.", 404);
    return item;
  }

  function add(db, collection, values) {
    const item = { id: db.next++, ...values };
    db[collection].push(item);
    return item;
  }

  function actor(db) {
    return db.users.find((user) => user.id === actorId) || null;
  }

  function switchActor(id) {
    actorId = id;
    try { sessionStorage.setItem(actorKey, String(id)); } catch { /* use the in-memory role */ }
  }

  function shiftBookings(db, id) {
    return db.bookings.filter((booking) => booking.shift_id === id);
  }

  function hasAttendance(db, id) {
    return shiftBookings(db, id).some((booking) => booking.attendance);
  }

  function notify(db, user_id, title, message) {
    add(db, "notifications", { user_id, title, message, created: stamp(), read: 0 });
  }

  function shiftLabel(db, shift) {
    return `«${entry(db.actions, shift.action_id).title}» · ${shift.start.slice(0, 10).split("-").reverse().join(".")} в ${shift.start.slice(11, 16)}`;
  }

  function bookedCount(db, id) {
    return shiftBookings(db, id).filter((booking) => booking.state === "booked").length;
  }

  function overlaps(db, user, shift) {
    return db.bookings.some((booking) => {
      if (booking.user_id !== user || booking.shift_id === shift.id) return false;
      const other = entry(db.shifts, booking.shift_id);
      return !other.cancelled && other.start < shift.end && shift.start < other.end;
    });
  }

  function promote(db, shift) {
    if (shift.cancelled || shift.start <= stamp()) return;
    const seats = Math.max(0, shift.capacity - bookedCount(db, shift.id));
    for (const booking of shiftBookings(db, shift.id).filter((row) => row.state === "waiting").slice(0, seats)) {
      booking.state = "booked";
      entry(db.users, booking.user_id).has_history = 1;
      notify(db, booking.user_id, "Вы записаны из листа ожидания", shiftLabel(db, shift));
    }
  }

  function enroll(db, shift, userId, queue, coordinator) {
    const user = entry(db.users, userId);
    check(user.role === "volunteer", "Выберите волонтёра.");
    const duplicate = shiftBookings(db, shift.id).find((row) => row.user_id === userId);
    if (duplicate) return { state: duplicate.state };
    check(!shift.cancelled && shift.start > stamp(), "Запись на эту смену закрыта.", 409);
    check(!overlaps(db, userId, shift), "В это время у волонтёра уже есть запись на другую смену.", 409);
    const available = bookedCount(db, shift.id) < shift.capacity;
    check(available || queue, "Свободных мест уже нет. Обновите смену и встаньте в очередь.", 409);
    const state = available ? "booked" : "waiting";
    add(db, "bookings", { shift_id: shift.id, user_id: userId, state, attendance: null, half_hours: null });
    if (available) user.has_history = 1;
    if (coordinator) notify(db, user.id, available ? "Координатор записал вас на смену" :
      "Координатор добавил вас в лист ожидания", shiftLabel(db, shift));
    return { state };
  }

  function withdraw(db, shift, userId, coordinator) {
    const booking = shiftBookings(db, shift.id).find((row) => row.user_id === userId);
    if (!booking) return {};
    check(!shift.cancelled && !booking.attendance && (shift.start > stamp() || coordinator),
      "Снять запись на эту смену уже нельзя.", 409);
    db.bookings = db.bookings.filter((row) => row.id !== booking.id);
    if (coordinator) notify(db, userId, "Координатор снял вашу запись", shiftLabel(db, shift));
    if (booking.state === "booked") promote(db, shift);
    return {};
  }

  function cancel(db, shift, remove) {
    check(!hasAttendance(db, shift.id), "Смену с внесённой явкой нельзя отменить или удалить.", 409);
    if (!shift.cancelled) {
      for (const booking of shiftBookings(db, shift.id)) {
        notify(db, booking.user_id, "Смена отменена", shiftLabel(db, shift));
      }
    }
    shift.cancelled = 1;
    if (remove) {
      db.shifts = db.shifts.filter((item) => item.id !== shift.id);
      db.bookings = db.bookings.filter((booking) => booking.shift_id !== shift.id);
    }
    return {};
  }

  function shiftDetails(db, data) {
    entry(db.actions, data.action_id);
    const date = (key) => {
      const value = field(data, key, key === "start" ? "Начало" : "Окончание", 16);
      check(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) && Number.isFinite(new Date(value).getTime()),
        "Проверьте дату и время смены.");
      return value + ":00";
    };
    const start = date("start");
    const end = date("end");
    check(end > start, "Окончание должно быть позже начала.");
    check(Number.isInteger(data.capacity) && data.capacity > 0 && data.capacity <= 10000, "Проверьте число мест.");
    return { action_id: data.action_id, start, end, place: field(data, "place", "Место", 250), capacity: data.capacity };
  }

  function participation(db, userId, filter = () => true) {
    const attended = db.bookings.filter((row) => row.user_id === userId && row.attendance === "present" &&
      filter(entry(db.shifts, row.shift_id)));
    return { shift_count: attended.length, half_hours: attended.reduce((total, row) => total + row.half_hours, 0) };
  }

  function documentResult(doc) {
    const prefix = doc.kind === "certificate" ? "СЕР" : "СПР";
    return { ...doc, number: `${prefix}-${doc.created.slice(0, 4)}-${String(doc.id).padStart(6, "0")}` };
  }

  function issueDocument(db, user, kind, scope, stats) {
    return add(db, "documents", { user_id: user.id, kind, scope, name: user.name, ...stats, created: stamp() });
  }

  function reference(db, user, data) {
    let scope;
    let filter;
    if (data.mode === "action") {
      const action = entry(db.actions, data.action_id);
      scope = `Акция «${action.title}»`;
      filter = (shift) => shift.action_id === action.id;
    } else if (data.mode === "all") {
      const dates = db.bookings.filter((row) => row.user_id === user.id && row.attendance === "present")
        .map((row) => entry(db.shifts, row.shift_id).start.slice(0, 10)).sort();
      const format = (value) => value.split("-").reverse().join(".");
      scope = dates.length ? `За всё время (${format(dates[0])} - ${format(dates.at(-1))})` : "За всё время";
    } else {
      check(data.mode === "period" && /^\d{4}-\d{2}-\d{2}$/.test(data.first) &&
        /^\d{4}-\d{2}-\d{2}$/.test(data.last) && data.first <= data.last, "Проверьте даты периода.");
      const format = (date) => date.split("-").reverse().join(".");
      scope = `Период с ${format(data.first)} по ${format(data.last)}`;
      filter = (shift) => data.first <= shift.start.slice(0, 10) && shift.start.slice(0, 10) <= data.last;
    }
    const stats = participation(db, user.id, filter);
    check(stats.half_hours > 0, "За выбранную акцию или период нет подтверждённых часов.", 409);
    return { id: issueDocument(db, user, "reference", scope, stats).id };
  }

  function attendance(db, shift, data) {
    check(!shift.cancelled && shift.end <= stamp(), "Явку можно внести после окончания смены.", 409);
    check(Array.isArray(data.entries) && data.entries.length, "Выберите волонтёров для отметки.");
    const maximum = (new Date(shift.end) - new Date(shift.start)) / 3600000;
    for (const update of data.entries) {
      const booking = shiftBookings(db, shift.id).find((row) => row.user_id === update.user_id && row.state === "booked");
      check(booking, "Волонтёр не записан на смену.", 409);
      const value = Number(update.hours);
      check(["present", "absent"].includes(update.attendance), "Укажите явку.");
      check(value >= 0 && value <= maximum && Number.isInteger(value * 2),
        "Укажите часы кратно 0,5 и в пределах длительности смены.");
      check(update.attendance === "present" || value === 0, "Для отсутствующего волонтёра укажите 0 часов.");
      if (booking.attendance === update.attendance && booking.half_hours === value * 2) continue;
      booking.attendance = update.attendance;
      booking.half_hours = value * 2;
      notify(db, booking.user_id, "Координатор внёс явку и часы",
        `${shiftLabel(db, shift)} · ${value.toLocaleString("ru-RU")} ч`);
      const total = participation(db, booking.user_id);
      if (total.half_hours >= 20 && !db.documents.some((doc) => doc.kind === "certificate" && doc.user_id === booking.user_id)) {
        issueDocument(db, entry(db.users, booking.user_id), "certificate", "За всё время", total);
        notify(db, booking.user_id, "Достигнут порог 10 часов", "Сертификат доступен в разделе «Документы».");
      }
    }
    return {};
  }

  function overview(db, user) {
    const coordinator = user.role === "coordinator";
    const shifts = db.shifts.map((shift) => {
      const list = shiftBookings(db, shift.id);
      const result = { ...shift, title: entry(db.actions, shift.action_id).title, booked: bookedCount(db, shift.id),
        waiting: list.filter((row) => row.state === "waiting").length };
      if (coordinator) result.unmarked = list.filter((row) => row.state === "booked" && !row.attendance).length;
      return result;
    }).sort((a, b) => a.start.localeCompare(b.start));
    const actions = db.actions.map((row) => ({ ...row, shift_count: shifts.filter((shift) => shift.action_id === row.id).length })).reverse();
    if (coordinator) {
      return { user, actions, shifts, now: stamp(), volunteers: db.users.filter((person) => person.role === "volunteer") };
    }
    const bookings = db.bookings.filter((row) => row.user_id === user.id).map((row) => ({ ...row,
      position: row.state === "waiting" ? shiftBookings(db, row.shift_id).filter((item) => item.state === "waiting" && item.id <= row.id).length : null }));
    return { user, actions, shifts, now: stamp(), bookings,
      notifications: db.notifications.filter((row) => row.user_id === user.id).reverse() };
  }


  function run(db, path, method, data) {
    const user = actor(db);
    if (path === "session" && method === "GET") return { user, setup: false };
    check(user, "Выберите демонстрационный аккаунт.", 401);
    if (path === "logout" && method === "POST") {
      switchActor(0);
      return {};
    }
    const coordinator = user.role === "coordinator";
    if (path === "overview" && method === "GET") return overview(db, user);
    if (path === "statistics" && method === "GET") {
      return db.users.filter((person) => person.role === "volunteer" && (coordinator || user.id === person.id))
        .map((person) => ({ id: person.id, name: person.name, ...participation(db, person.id) }))
        .sort((a, b) => b.half_hours - a.half_hours || a.name.localeCompare(b.name, "ru"));
    }
    if (path === "documents" && method === "GET") {
      return db.documents.filter((doc) => coordinator || doc.user_id === user.id).map(documentResult).reverse();
    }
    if (path === "documents" && method === "POST") {
      check(!coordinator, "Справку формирует волонтёр из своего аккаунта.", 403);
      return reference(db, user, data);
    }

    const match = /^(actions|volunteers|shifts|documents|notifications)(?:\/([1-9]\d*))?(?:\/([a-z]+))?$/.exec(path);
    check(match, "Страница не найдена.", 404);
    const [, resource, rawId, operation] = match;
    const id = Number(rawId);
    if (resource === "documents" && id && method === "GET") {
      const doc = entry(db.documents, id);
      check(coordinator || doc.user_id === user.id, "Нет доступа к этому документу.", 403);
      return documentResult(doc);
    }
    if (resource === "notifications" && operation === "read" && method === "POST") {
      const note = db.notifications.find((item) => item.id === id && item.user_id === user.id);
      check(note, "Уведомление не найдено.", 404);
      note.read = 1;
      return {};
    }
    if (resource === "shifts" && id && method === "POST" && ["enroll", "withdraw"].includes(operation)) {
      const shift = entry(db.shifts, id);
      check(coordinator || !Object.hasOwn(data, "user_id"), "Можно управлять только своей записью.", 403);
      const target = coordinator ? data.user_id : user.id;
      return operation === "enroll" ? enroll(db, shift, target, data.queue, coordinator) : withdraw(db, shift, target, coordinator);
    }
    check(coordinator, "Операция доступна только координатору.", 403);

    if (resource === "actions") {
      if (!id && method === "POST" || id && method === "PUT") {
        const values = { title: field(data, "title", "Название", 150), description: field(data, "description", "Описание", 2000, false) };
        return { id: (id ? Object.assign(entry(db.actions, id), values) : add(db, "actions", values)).id };
      }
      if (id && method === "DELETE") {
        entry(db.actions, id);
        const related = db.shifts.filter((shift) => shift.action_id === id);
        check(!related.some((shift) => hasAttendance(db, shift.id)), "В акции уже внесена явка. Удаление недоступно.", 409);
        for (const shift of related) cancel(db, shift, true);
        db.actions = db.actions.filter((action) => action.id !== id);
        return {};
      }
    }

    if (resource === "volunteers") {
      if (!id && method === "POST" || id && method === "PUT") {
        const values = { name: field(data, "name", "Имя", 150), contact: field(data, "contact", "Контакт", 250, false),
          note: field(data, "note", "Примечание", 1500, false) };
        if (id) {
          const person = entry(db.users, id);
          check(person.role === "volunteer", "Выберите волонтёра.");
          Object.assign(person, values);
          return { id };
        }
        const login = field(data, "login", "Логин", 64).toLocaleLowerCase("ru");
        check(login.length >= 3 && !/\s/.test(login), "Логин должен содержать от 3 символов без пробелов.");
        check(!db.users.some((person) => person.login === login), "Этот логин уже занят.", 409);
        return { id: add(db, "users", { ...values, login, role: "volunteer", has_history: 0 }).id };
      }
      if (id && method === "DELETE") {
        const person = entry(db.users, id);
        check(person.role === "volunteer" && !person.has_history, "Волонтёра с историей участия удалить нельзя.", 409);
        db.users = db.users.filter((item) => item.id !== id);
        db.bookings = db.bookings.filter((item) => item.user_id !== id);
        db.notifications = db.notifications.filter((item) => item.user_id !== id);
        return {};
      }
    }

    if (resource === "shifts") {
      if (!id && method === "POST") return { id: add(db, "shifts", { ...shiftDetails(db, data), cancelled: 0 }).id };
      const shift = entry(db.shifts, id);
      if (operation === "roster" && method === "GET") {
        return shiftBookings(db, id).map((row) => {
          const person = entry(db.users, row.user_id);
          return { ...row, name: person.name, contact: person.contact };
        });
      }
      if (operation === "cancel" && method === "POST") return cancel(db, shift, false);
      if (operation === "attendance" && method === "POST") return attendance(db, shift, data);
      if (!operation && method === "DELETE") return cancel(db, shift, true);
      if (!operation && method === "PUT") {
        const values = shiftDetails(db, data);
        const changed = ["start", "end", "place", "action_id"].some((key) => shift[key] !== values[key]);
        check(!shift.cancelled && !hasAttendance(db, id), "Эту смену нельзя изменить.", 409);
        check(values.capacity >= bookedCount(db, id), "Уже записано больше волонтёров.", 409);
        const roster = shiftBookings(db, id);
        check(!roster.some((booking) => overlaps(db, booking.user_id, { ...values, id })),
          "Перенос создаст пересечение смен у волонтёра.", 409);
        Object.assign(shift, values);
        if (changed) {
          for (const booking of roster) notify(db, booking.user_id, "Смена перенесена или изменена", shiftLabel(db, shift));
        }
        promote(db, shift);
        return { id };
      }
    }
    throw Object.assign(new Error("Страница не найдена."), { status: 404 });
  }

  window.volunteerPlanPrototype = {
    request(path, method, data, key = "") {
      const db = read();
      const user = actor(db);
      const duplicateKey = method === "POST" && user && (key || data.request_id) &&
        ["actions", "volunteers", "shifts", "documents"].includes(path)
        ? `${user.id}:${path}:${key || data.request_id}` : "";
      if (duplicateKey && db.requests[duplicateKey]) return db.requests[duplicateKey];
      const result = run(db, path, method, data);
      if (method !== "GET") {
        if (duplicateKey) db.requests[duplicateKey] = result;
        write(db);
      }
      return result;
    },
    actors: () => read().users.map(({ id, name, role }) => ({ id, name, role })),
    switchActor,
    reset() { write(seed()); switchActor(1); }
  };
})();
