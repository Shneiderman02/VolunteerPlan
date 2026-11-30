import argparse
from contextlib import closing
from hashlib import sha256
from http import HTTPStatus
from http.cookies import SimpleCookie, CookieError
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import re
import secrets
import sqlite3
import time
import webbrowser

from domain import (Problem, attendance_exists, cancel_shift, enroll, entry, field, get, integer,
                    issue_reference, now, record_attendance, require, rows, save_shift, save_user,
                    verify, volunteer, withdraw)


ROOT = Path(__file__).resolve().parent
COOKIE = "volunteerplan"
SESSION_LENGTH = 12 * 3600
MISSING_PASSWORD = "00" * 16 + ":" + "00" * 64
STATIC = {"/": ("index.html", "text/html"), "/app.js": ("app.js", "text/javascript"), "/pdf.js": ("pdf.js", "text/javascript"),
          "/styles.css": ("styles.css", "text/css"), "/mark.svg": ("mark.svg", "image/svg+xml")}


def connect(path):
    db = sqlite3.connect(path, timeout=5)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db


def session(db, cookie_header, cookie_name=COOKIE):
    cookies = SimpleCookie()
    try:
        cookies.load(cookie_header)
    except CookieError:
        return None, ""
    token = cookies[cookie_name].value if cookie_name in cookies else ""
    if not token:
        return None, ""
    token_hash = sha256(token.encode()).hexdigest()
    user = get(db, """SELECT u.id,u.name,u.login,u.role FROM users u JOIN sessions s ON s.user_id=u.id
                      WHERE s.token=? AND s.expires>?""", (token_hash, int(time.time())))
    return (dict(user) if user else None), token_hash


def overview(db, user):
    coordinator = user["role"] == "coordinator"
    actions = rows(db, """SELECT a.*, COUNT(s.id) AS shift_count FROM actions a
                          LEFT JOIN shifts s ON s.action_id=a.id GROUP BY a.id ORDER BY a.id DESC""")
    shifts = rows(db, """SELECT s.*, a.title, 
                         (SELECT COUNT(*) FROM bookings b WHERE b.shift_id=s.id AND state='booked') AS booked,
                         (SELECT COUNT(*) FROM bookings b WHERE b.shift_id=s.id AND state='waiting') AS waiting,
                         (SELECT COUNT(*) FROM bookings b WHERE b.shift_id=s.id AND state='booked'
                           AND attendance IS NULL) AS unmarked
                         FROM shifts s JOIN actions a ON s.action_id=a.id ORDER BY s.start,s.id""")
    data = {"user": user, "actions": actions, "shifts": shifts, "now": now()}
    if coordinator:
        data["volunteers"] = rows(db, """SELECT id,name,login,contact,note,has_history FROM users
                                         WHERE role='volunteer' ORDER BY name,id""")
    else:
        for shift in shifts:
            shift.pop("unmarked")
        data["bookings"] = rows(db, """SELECT b.shift_id,b.state,b.attendance,b.half_hours,
                                      CASE WHEN b.state='waiting' THEN (SELECT COUNT(*) FROM bookings q
                                          WHERE q.shift_id=b.shift_id AND q.state='waiting' AND q.id<=b.id) END AS position
                                      FROM bookings b WHERE b.user_id=?""", (user["id"],))
        data["notifications"] = rows(db, """SELECT id,title,message,created,read FROM notifications
                                           WHERE user_id=? ORDER BY id DESC""", (user["id"],))
    return data


def statistics(db, user):
    query = """SELECT u.id,u.name, COUNT(b.id) AS shift_count, COALESCE(SUM(b.half_hours),0) AS half_hours
               FROM users u LEFT JOIN bookings b ON b.user_id=u.id AND b.attendance='present'
               WHERE u.role='volunteer'"""
    if user["role"] == "coordinator":
        return rows(db, query + " GROUP BY u.id ORDER BY half_hours DESC,u.name,u.id")
    return rows(db, query + " AND u.id=? GROUP BY u.id", (user["id"],))


def doc_number(doc):
    prefix = "СЕР" if doc["kind"] == "certificate" else "СПР"
    return f"{prefix}-{doc['created'][:4]}-{doc['id']:06d}"


def format_doc(doc):
    return dict(doc, number=doc_number(doc))


def api(db, method, path, data, user, token_hash, *, secure=False):
    cookie_name = "__Host-" + COOKIE if secure else COOKIE
    cookie_flags = "; Path=/; HttpOnly; SameSite=Strict" + ("; Secure" if secure else "")
    if path == "/api/session" and method == "GET":
        return {"user": user, "setup": not secure and not bool(get(db, "SELECT id FROM users LIMIT 1"))}, None

    if path in ("/api/setup", "/api/login") and method == "POST":
        if path.endswith("/setup"):
            require(not secure, "Первого координатора создаёт администратор сервера.", 403)
            require(not get(db, "SELECT id FROM users LIMIT 1"), "Координатор уже создан.", 409)
            user_id = save_user(db, data, "coordinator")
        else:
            login = field(data, "login", "Логин", 64).casefold()
            password = data.get("password")
            require(isinstance(password, str) and 0 < len(password) <= 128, "Неверный логин или пароль.", 401)
            account = get(db, "SELECT id,password FROM users WHERE login=?", (login,))
            valid = verify(password, account["password"] if account else MISSING_PASSWORD)
            require(valid and account, "Неверный логин или пароль.", 401)
            user_id = account["id"]
        token = secrets.token_urlsafe(32)
        db.execute("DELETE FROM sessions WHERE expires<=? OR token=?", (int(time.time()), token_hash))
        db.execute("INSERT INTO sessions VALUES (?,?,?)",
                   (sha256(token.encode()).hexdigest(), user_id, int(time.time()) + SESSION_LENGTH))
        return {}, f"{cookie_name}={token}{cookie_flags}; Max-Age={SESSION_LENGTH}"

    require(user, "Войдите в приложение.", 401)
    uid, coordinator = user["id"], user["role"] == "coordinator"
    if path == "/api/logout" and method == "POST":
        db.execute("DELETE FROM sessions WHERE token=?", (token_hash,))
        return {}, f"{cookie_name}={cookie_flags}; Max-Age=0"
    if path == "/api/overview" and method == "GET":
        return overview(db, user), None
    if path == "/api/statistics" and method == "GET":
        return statistics(db, user), None
    if path == "/api/documents" and method == "GET":
        base = "SELECT id,user_id,kind,name,scope,half_hours,shift_count,created FROM documents"
        records = (rows(db, base + " ORDER BY id DESC") if coordinator
                   else rows(db, base + " WHERE user_id=? ORDER BY id DESC", (uid,)))
        return [format_doc(doc) for doc in records], None

    match = re.fullmatch(r"/api/(actions|shifts|volunteers|documents|notifications)(?:/([1-9]\d{0,11}))?(?:/([a-z]+))?", path)
    require(match, "Страница не найдена.", 404)
    resource, identifier, operation = match.groups()
    key = int(identifier) if identifier else None

    if resource == "documents":
        if method == "GET" and key and not operation:
            doc = entry(db, "documents", key)
            require(coordinator or doc["user_id"] == uid, "Нет доступа к этому документу.", 403)
            return format_doc(dict(doc)), None
        if method == "POST" and not key and not operation:
            require(not coordinator, "Справку формирует волонтёр из своего аккаунта.", 403)
            return {"id": issue_reference(db, user, data)}, None

    if resource == "notifications" and method == "POST" and key and operation == "read":
        require(not coordinator, "Этот раздел доступен волонтёру.", 403)
        result = db.execute("UPDATE notifications SET read=1 WHERE id=? AND user_id=?", (key, uid))
        require(result.rowcount, "Уведомление не найдено.", 404)
        return {}, None

    if resource == "shifts" and key and operation in ("enroll", "withdraw") and method == "POST":
        require(coordinator or "user_id" not in data, "Можно управлять только своей записью.", 403)
        target = integer(data, "user_id", "Волонтёр") if coordinator else uid
        if operation == "enroll":
            require(type(data.get("queue", False)) is bool, "Проверьте выбор листа ожидания.")
            return {"state": enroll(db, key, target, coordinator, data.get("queue", False))}, None
        withdraw(db, key, target, coordinator)
        return {}, None

    require(coordinator, "Операция доступна только координатору.", 403)
    if resource == "volunteers" and not operation:
        if method == "POST" and not key:
            return {"id": save_user(db, data, "volunteer")}, None
        if method == "PUT" and key:
            return {"id": save_user(db, data, "volunteer", key)}, None
        if method == "DELETE" and key:
            target = volunteer(db, key)
            require(not target["has_history"], "Волонтёра с историей участия удалить нельзя.", 409)
            db.execute("DELETE FROM users WHERE id=?", (key,))
            return {}, None

    if resource == "actions" and not operation:
        if method in ("POST", "PUT") and (method == "PUT") == bool(key):
            title = field(data, "title", "Название")
            description = field(data, "description", "Описание", 2000, False)
            if key:
                entry(db, "actions", key)
                db.execute("UPDATE actions SET title=?,description=? WHERE id=?", (title, description, key))
            else:
                key = db.execute("INSERT INTO actions(title,description) VALUES (?,?)", (title, description)).lastrowid
            return {"id": key}, None
        if method == "DELETE" and key:
            entry(db, "actions", key)
            shift_ids = [row["id"] for row in rows(db, "SELECT id FROM shifts WHERE action_id=?", (key,))]
            require(not any(attendance_exists(db, sid) for sid in shift_ids),
                    "В акции уже внесена явка. Удаление недоступно.", 409)
            for sid in shift_ids:
                cancel_shift(db, sid, delete=True)
            db.execute("DELETE FROM actions WHERE id=?", (key,))
            return {}, None

    if resource == "shifts":
        if not operation and method in ("POST", "PUT") and (method == "PUT") == bool(key):
            return {"id": save_shift(db, data, key)}, None
        if not operation and method == "DELETE" and key:
            cancel_shift(db, key, delete=True)
            return {}, None
        if operation == "cancel" and method == "POST" and key:
            cancel_shift(db, key)
            return {}, None
        if operation == "attendance" and method == "POST" and key:
            record_attendance(db, key, data.get("entries"))
            return {}, None
        if operation == "roster" and method == "GET" and key:
            entry(db, "shifts", key)
            return rows(db, """SELECT b.user_id,b.state,b.attendance,b.half_hours,u.name,u.contact
                               FROM bookings b JOIN users u ON u.id=b.user_id
                               WHERE b.shift_id=? ORDER BY b.id""", (key,)), None
    raise Problem("Страница не найдена.", 404)


def dispatch(db, method, path, data, cookie_header, operation_key, *, secure=False):
    user, token_hash = session(db, cookie_header, "__Host-" + COOKIE if secure else COOKIE)
    deduplicate = user and operation_key and method == "POST" and path in (
        "/api/volunteers", "/api/actions", "/api/shifts")
    if deduplicate:
        require(re.fullmatch(r"[a-f0-9]{32}", operation_key), "Некорректный идентификатор запроса.")
        saved = get(db, "SELECT response FROM requests WHERE user_id=? AND path=? AND key=?",
                    (user["id"], path, operation_key))
        if saved:
            return json.loads(saved["response"]), None
    payload, cookie = api(db, method, path, data, user, token_hash, secure=secure)
    if deduplicate:
        db.execute("INSERT INTO requests VALUES (?,?,?,?)", (user["id"], path, operation_key, json.dumps(payload)))
    return payload, cookie


class Handler(BaseHTTPRequestHandler):
    def reply(self, data, status=200, mime="application/json", cookie=None):
        raw = json.dumps(data, ensure_ascii=False).encode() if mime == "application/json" else data
        self.send_response(int(status))
        self.send_header("Content-Type", f"{mime}; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(raw)

    def handle_request(self):
        request_time = time.perf_counter()
        try:
            host = self.headers.get("Host", "")
            port = self.server.server_port
            require(host in (f"127.0.0.1:{port}", f"localhost:{port}"), "Откройте локальный адрес приложения.", 403)
            path = self.path.split("?", 1)[0]
            if self.command == "GET" and path in STATIC:
                filename, mime = STATIC[path]
                self.reply((ROOT / "static" / filename).read_bytes(), mime=mime)
                return
            require(path.startswith("/api/"), "Страница не найдена.", 404)
            data = {}
            mutation = self.command != "GET"
            if mutation:
                origin = self.headers.get("Origin")
                require(origin is None or origin == f"http://{host}", "Запрос из другого источника запрещён.", 403)
                require(self.headers.get_content_type() == "application/json", "Ожидаются данные JSON.", 415)
                length = self.headers.get("Content-Length", "")
                require(length.isascii() and length.isdecimal() and len(length) <= 6 and int(length) <= 900000,
                        "Слишком большой или некорректный запрос.", 413)
                try:
                    data = json.loads(self.rfile.read(int(length)), parse_constant=lambda _: None)
                except (ValueError, RecursionError):
                    raise Problem("Не удалось прочитать запрос.") from None
                require(isinstance(data, dict), "Ожидается объект JSON.")
            with closing(connect(self.server.database)) as db, db:
                db.execute("BEGIN IMMEDIATE" if mutation else "BEGIN")
                payload, cookie = dispatch(db, self.command, path, data, self.headers.get("Cookie", ""),
                                           self.headers.get("X-Request-Id"))
            self.reply(payload, cookie=cookie)
        except Problem as error:
            self.reply({"error": str(error)}, error.status)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as error:
            self.log_error("%s: %s", type(error).__name__, error)
            self.reply({"error": "Не удалось выполнить операцию. Попробуйте ещё раз."}, HTTPStatus.INTERNAL_SERVER_ERROR)
        finally:
            if time.perf_counter() - request_time > 2:
                self.log_error("Обработка запроса заняла %.2f с", time.perf_counter() - request_time)

    do_GET = do_POST = do_PUT = do_DELETE = handle_request

    def setup(self):
        super().setup()
        self.connection.settimeout(15)


def main():
    parser = argparse.ArgumentParser(description="Локальное веб-приложение VolunteerPlan")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--db", type=Path, default=ROOT / "volunteerplan.sqlite3")
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    with closing(connect(args.db)) as db:
        db.executescript((ROOT / "schema.sql").read_text(encoding="utf-8"))
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    except OSError:
        parser.exit(1, "Не удалось занять порт. Закройте другой экземпляр или укажите свободный --port.\n")
    with server:
        server.database = args.db
        address = f"http://127.0.0.1:{server.server_port}/"
        print(f"VolunteerPlan — {address}\nДля остановки нажмите Ctrl+C.", flush=True)
        if not args.no_browser:
            webbrowser.open(address)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()

