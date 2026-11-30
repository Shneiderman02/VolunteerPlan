from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from hashlib import scrypt
from hmac import compare_digest
import re
import secrets

shift_timezone = None


class Problem(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def require(condition, message, status=400):
    if not condition:
        raise Problem(message, status)


def now():
    return datetime.now(shift_timezone).replace(tzinfo=None).isoformat(timespec="seconds")


def get(db, sql, params=()):
    return db.execute(sql, params).fetchone()


def rows(db, sql, params=()):
    return [dict(row) for row in db.execute(sql, params)]


def entry(db, table, key):
    result = get(db, f"SELECT * FROM {table} WHERE id = ?", (key,))
    require(result is not None, "Запись не найдена.", 404)
    return result


def field(data, key, label, maximum=150, required=True):
    value = data.get(key, "")
    require(isinstance(value, str), f"Проверьте поле «{label}».")
    value = value.strip()
    require(not required or value, f"Заполните поле «{label}».")
    require(len(value) <= maximum, f"Поле «{label}» должно содержать до {maximum} символов.")
    return value


def integer(data, key, label, minimum=1, maximum=1000000000):
    value = data.get(key)
    require(type(value) is int and minimum <= value <= maximum, f"Проверьте поле «{label}».")
    return value


def date_field(data, key, label, with_time=False):
    value = field(data, key, label, 16 if with_time else 10)
    try:
        parser = datetime.fromisoformat if with_time else date.fromisoformat
        parsed = parser(value)
        canonical = parsed.isoformat(timespec="minutes") if with_time else parsed.isoformat()
        require(value == canonical, f"Проверьте поле «{label}».")
        return parsed.isoformat(timespec="seconds") if with_time else canonical
    except ValueError:
        raise Problem(f"Проверьте поле «{label}».") from None


def password_hash(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    digest = scrypt(password.encode("utf-8"), salt=salt, n=2**15, r=8, p=1, maxmem=64*1024*1024)
    return f"{salt.hex()}:{digest.hex()}"


def credentials(data):
    login = field(data, "login", "Логин", 64).casefold()
    require(re.fullmatch(r"[\w.@+-]{3,64}", login), "Логин: от 3 до 64 символов, без пробелов.")
    password = data.get("password")
    require(isinstance(password, str) and 8 <= len(password) <= 128,
            "Пароль должен содержать от 8 до 128 символов.")
    return login, password_hash(password)


def verify(password, saved):
    return compare_digest(password_hash(password, bytes.fromhex(saved.split(":")[0])), saved)


def save_user(db, data, role, user_id=None):
    name = field(data, "name", "Имя")
    contact = field(data, "contact", "Контакт", 250, False)
    note = field(data, "note", "Примечание", 1500, False)
    if user_id is not None:
        volunteer(db, user_id)
        db.execute("UPDATE users SET name=?, contact=?, note=? WHERE id=?", (name, contact, note, user_id))
        return user_id
    login, hashed = credentials(data)
    require(not get(db, "SELECT id FROM users WHERE login=?", (login,)), "Этот логин уже занят.", 409)
    return db.execute("INSERT INTO users (login,password,name,role,contact,note) VALUES (?,?,?,?,?,?)",
                      (login, hashed, name, role, contact, note)).lastrowid


def volunteer(db, user_id):
    user = entry(db, "users", user_id)
    require(user["role"] == "volunteer", "Выберите волонтёра.")
    return user


def notify(db, user_id, title, message):
    db.execute("INSERT INTO notifications(user_id,title,message,created) VALUES (?,?,?,?)",
               (user_id, title, message, now()))


def label_shift(db, shift):
    title = entry(db, "actions", shift["action_id"])["title"]
    return f"«{title}», {shift['start'][8:10]}.{shift['start'][5:7]}.{shift['start'][:4]} в {shift['start'][11:16]}"


def conflicts(db, user_id, shift_id, start, end):
    return get(db, """
        SELECT s.id FROM bookings b JOIN shifts s ON s.id=b.shift_id
        WHERE b.user_id=? AND s.id<>? AND s.cancelled=0 AND s.start<? AND s.end>?
        LIMIT 1
    """, (user_id, shift_id, end, start))


def attendance_exists(db, shift_id):
    return get(db, "SELECT id FROM bookings WHERE shift_id=? AND attendance IS NOT NULL LIMIT 1", (shift_id,))


def enroll(db, shift_id, user_id, coordinator, queue=False):
    shift = entry(db, "shifts", shift_id)
    volunteer(db, user_id)
    existing = get(db, "SELECT state FROM bookings WHERE shift_id=? AND user_id=?", (shift_id, user_id))
    if existing:
        return existing["state"]
    require(not shift["cancelled"] and shift["start"] > now(), "Запись на эту смену закрыта.", 409)
    require(not conflicts(db, user_id, shift_id, shift["start"], shift["end"]),
            "В это время у волонтёра уже есть запись или место в очереди на другую смену.", 409)
    count = get(db, "SELECT COUNT(*) FROM bookings WHERE shift_id=? AND state='booked'", (shift_id,))[0]
    require(count < shift["capacity"] or queue, "Свободных мест уже нет. Можно встать в лист ожидания.", 409)
    state = "waiting" if count >= shift["capacity"] else "booked"
    db.execute("INSERT INTO bookings(shift_id,user_id,state) VALUES (?,?,?)", (shift_id, user_id, state))
    if state == "booked":
        db.execute("UPDATE users SET has_history=1 WHERE id=?", (user_id,))
    if coordinator:
        title = "Координатор записал вас на смену" if state == "booked" else "Координатор добавил вас в лист ожидания"
        notify(db, user_id, title, label_shift(db, shift))
    return state


def promote(db, shift):
    if shift["cancelled"] or shift["start"] <= now():
        return
    confirmed = get(db, "SELECT COUNT(*) FROM bookings WHERE shift_id=? AND state='booked'", (shift["id"],))[0]
    for b in db.execute("SELECT id,user_id FROM bookings WHERE shift_id=? AND state='waiting' ORDER BY id",
                        (shift["id"],)).fetchall()[:max(0, shift["capacity"] - confirmed)]:
        db.execute("UPDATE bookings SET state='booked' WHERE id=?", (b["id"],))
        db.execute("UPDATE users SET has_history=1 WHERE id=?", (b["user_id"],))
        notify(db, b["user_id"], "Вы записаны из листа ожидания", label_shift(db, shift))


def withdraw(db, shift_id, user_id, coordinator):
    shift = entry(db, "shifts", shift_id)
    old = get(db, "SELECT * FROM bookings WHERE shift_id=? AND user_id=?", (shift_id, user_id))
    if old is None:
        return
    require(not shift["cancelled"] and old["attendance"] is None and
            (shift["start"] > now() or coordinator), "Снять запись на эту смену уже нельзя.", 409)
    db.execute("DELETE FROM bookings WHERE id=?", (old["id"],))
    if coordinator:
        notify(db, user_id, "Координатор снял вашу запись", label_shift(db, shift))
    if old["state"] == "booked":
        promote(db, shift)


def save_shift(db, data, shift_id=None):
    action_id = integer(data, "action_id", "Акция")
    entry(db, "actions", action_id)
    start = date_field(data, "start", "Начало", True)
    end = date_field(data, "end", "Окончание", True)
    require(end > start, "Окончание должно быть позже начала.")
    place = field(data, "place", "Место", 250)
    capacity = integer(data, "capacity", "Число мест", 1, 10000)

    if shift_id is None:
        return db.execute("INSERT INTO shifts(action_id,start,end,place,capacity) VALUES (?,?,?,?,?)",
                          (action_id, start, end, place, capacity)).lastrowid

    old = entry(db, "shifts", shift_id)
    require(not old["cancelled"], "Отменённую смену нельзя изменить.", 409)
    changed = (action_id, start, end, place) != (old["action_id"], old["start"], old["end"], old["place"])
    if changed or capacity != old["capacity"]:
        require(not attendance_exists(db, shift_id), "Смену с внесённой явкой нельзя изменить.", 409)
    booked = rows(db, """SELECT b.user_id,b.state,u.name FROM bookings b JOIN users u ON u.id=b.user_id
                         WHERE b.shift_id=? ORDER BY b.id""", (shift_id,))
    require(capacity >= sum(b["state"] == "booked" for b in booked), "Уже записано больше волонтёров.", 409)
    if (start, end) != (old["start"], old["end"]):
        for b in booked:
            require(not conflicts(db, b["user_id"], shift_id, start, end),
                    f"Перенос создаст пересечение смен у волонтёра «{b['name']}».", 409)
    db.execute("UPDATE shifts SET action_id=?, start=?, end=?, place=?, capacity=? WHERE id=?",
               (action_id, start, end, place, capacity, shift_id))
    shift = entry(db, "shifts", shift_id)
    if changed:
        for b in booked:
            notify(db, b["user_id"], "Смена перенесена или изменена", f"{label_shift(db, shift)} · {place}")
    promote(db, shift)
    return shift_id


def cancel_shift(db, shift_id, delete=False):
    shift = entry(db, "shifts", shift_id)
    require(not attendance_exists(db, shift_id), "Смену с внесённой явкой нельзя отменить или удалить.", 409)
    if not shift["cancelled"]:
        for b in db.execute("SELECT user_id FROM bookings WHERE shift_id=?", (shift_id,)).fetchall():
            notify(db, b["user_id"], "Смена отменена", label_shift(db, shift))
    if delete:
        db.execute("DELETE FROM shifts WHERE id=?", (shift_id,))
    else:
        db.execute("UPDATE shifts SET cancelled=1 WHERE id=?", (shift_id,))


def record_attendance(db, shift_id, entries):
    shift = entry(db, "shifts", shift_id)
    require(not shift["cancelled"] and shift["end"] <= now(), "Явку можно внести после окончания смены.", 409)
    require(isinstance(entries, list) and 0 < len(entries) <= 10000, "Выберите волонтёров для отметки.")
    seen = set()
    duration = (datetime.fromisoformat(shift["end"]) - datetime.fromisoformat(shift["start"])).total_seconds()
    for item in entries:
        require(isinstance(item, dict), "Проверьте отметки явки.")
        user_id = integer(item, "user_id", "Волонтёр")
        require(user_id not in seen, "Отметка волонтёра повторяется.")
        seen.add(user_id)
        booking = get(db, "SELECT * FROM bookings WHERE shift_id=? AND user_id=? AND state='booked'",
                      (shift_id, user_id))
        require(booking is not None, "Волонтёр не записан на смену.", 409)
        status = item.get("attendance")
        require(status in ("present", "absent"), "Укажите, пришёл ли волонтёр.")
        try:
            value = Decimal(str(item.get("hours", 0)))
            require(value.is_finite() and 0 <= value <= Decimal(duration) / 3600 and value * 2 == int(value * 2),
                    "Укажите часы кратно 0,5 и в пределах длительности смены.")
            require(status == "present" or value == 0, "Для статуса «Не пришёл» укажите 0 часов.")
            half_hours = int(value * 2)
        except (InvalidOperation, ValueError, OverflowError):
            raise Problem("Проверьте число часов.") from None
        if (status, half_hours) == (booking["attendance"], booking["half_hours"]):
            continue
        db.execute("UPDATE bookings SET attendance=?,half_hours=? WHERE id=?", (status, half_hours, booking["id"]))
        hours_text = f"{half_hours / 2:g}".replace(".", ",")
        notify(db, user_id, "Координатор внёс явку и часы", f"{label_shift(db, shift)} · {hours_text} ч")
        total, count = participation(db, user_id)
        if total >= 20:
            user = volunteer(db, user_id)
            cursor = db.execute("""INSERT OR IGNORE INTO documents(user_id,kind,name,scope,half_hours,shift_count,created)
                                   VALUES (?,'certificate',?,'За всё время',?,?,?)""",
                                (user_id, user["name"], total, count, now()))
            if cursor.rowcount:
                notify(db, user_id, "Достигнут порог 10 часов", "Сертификат доступен в разделе «Документы».")


def participation(db, user_id, conditions="", params=()):
    return get(db, f"""SELECT COALESCE(SUM(b.half_hours),0),COUNT(*) FROM bookings b
                       JOIN shifts s ON s.id=b.shift_id WHERE b.user_id=? AND b.attendance='present'
                       AND s.cancelled=0 {conditions}""", (user_id, *params))


def issue_reference(db, user, data):
    request_id = field(data, "request_id", "Идентификатор запроса", 64)
    existing = get(db, "SELECT id FROM documents WHERE user_id=? AND request_id=?", (user["id"], request_id))
    if existing:
        return existing["id"]
    if data.get("mode") == "action":
        action = entry(db, "actions", integer(data, "action_id", "Акция"))
        conditions, params, scope = "AND s.action_id=?", (action["id"],), f"Акция «{action['title']}»"
    elif data.get("mode") == "all":
        conditions, params = "", ()
        first, last = get(db, """SELECT MIN(substr(s.start,1,10)),MAX(substr(s.start,1,10))
                                FROM bookings b JOIN shifts s ON s.id=b.shift_id
                                WHERE b.user_id=? AND b.attendance='present' AND s.cancelled=0""", (user["id"],))
        scope = (f"За всё время ({date.fromisoformat(first):%d.%m.%Y} - {date.fromisoformat(last):%d.%m.%Y})"
                 if first else "За всё время")
    else:
        require(data.get("mode") == "period", "Выберите акцию или период.")
        first = date_field(data, "first", "Начало периода")
        last = date_field(data, "last", "Конец периода")
        require(last >= first, "Конец периода должен быть не раньше начала.")
        conditions, params = "AND substr(s.start,1,10) BETWEEN ? AND ?", (first, last)
        scope = f"Период с {date.fromisoformat(first):%d.%m.%Y} по {date.fromisoformat(last):%d.%m.%Y}"
    total, count = participation(db, user["id"], conditions, params)
    require(total > 0, "За выбранную акцию или период нет подтверждённых часов.", 409)
    return db.execute("""INSERT INTO documents(user_id,kind,name,scope,half_hours,shift_count,created,request_id)
                         VALUES (?,'reference',?,?,?,?,?,?)""",
                      (user["id"], user["name"], scope, total, count, now(), request_id)).lastrowid

