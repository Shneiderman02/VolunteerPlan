"""HTTPS WSGI entry point, with an offline command to create the first coordinator."""
import argparse
from contextlib import closing
from datetime import timezone
from getpass import getpass
from hashlib import sha256
from http import HTTPStatus
from pathlib import Path
import ipaddress
import json
import logging
import time
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

import domain
from app import ROOT, STATIC, connect, dispatch
from domain import Problem, get, require, save_user


MAX_REQUEST = 900_000
LOGIN_WINDOW = 600
LOGIN_FAILURES = 12
METHODS = {"GET", "HEAD", "POST", "PUT", "DELETE"}


def initialize_database(database):
    database.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with closing(connect(database)) as db:
        db.executescript((ROOT / "schema.sql").read_text(encoding="utf-8"))
        db.execute("""CREATE TABLE IF NOT EXISTS web_login_failures (
                         client TEXT PRIMARY KEY,
                         expires INTEGER NOT NULL,
                         failures INTEGER NOT NULL
                     )""")


def parse_body(environ):
    content_type = environ.get("CONTENT_TYPE", "").split(";", 1)[0].strip().lower()
    require(content_type == "application/json", "Ожидаются данные JSON.", 415)
    length = environ.get("CONTENT_LENGTH", "")
    require(length.isascii() and length.isdecimal() and len(length) <= 6 and int(length) <= MAX_REQUEST,
            "Слишком большой или некорректный запрос.", 413)
    try:
        data = json.loads(environ["wsgi.input"].read(int(length)), parse_constant=lambda _: None)
    except (ValueError, RecursionError):
        raise Problem("Не удалось прочитать запрос.") from None
    require(isinstance(data, dict), "Ожидается объект JSON.")
    return data


def client_key(environ, client_ip_header):
    address = environ.get(client_ip_header) if client_ip_header else environ.get("REMOTE_ADDR")
    try:
        ip = ipaddress.ip_address(address)
        client = (str(ipaddress.ip_network((ip, 64), strict=False)) if ip.version == 6 else str(ip))
    except ValueError:
        client = "unknown"
    return sha256(client.encode()).hexdigest()


def hosted_request(database, environ, method, path, data, client_ip_header):
    with closing(connect(database)) as db, db:
        db.execute("BEGIN" if method == "GET" else "BEGIN IMMEDIATE")
        client = None
        if path == "/api/login" and method == "POST":
            client = client_key(environ, client_ip_header)
            current = int(time.time())
            db.execute("DELETE FROM web_login_failures WHERE expires<=?", (current,))
            failures = get(db, "SELECT failures FROM web_login_failures WHERE client=?", (client,))
            require(not failures or failures["failures"] < LOGIN_FAILURES,
                    "Слишком много попыток входа. Повторите через несколько минут.", 429)
        try:
            payload, cookie = dispatch(db, method, path, data, environ.get("HTTP_COOKIE", ""),
                                       environ.get("HTTP_X_REQUEST_ID"), secure=True)
        except Problem as error:
            if client is None or error.status != 401:
                raise
            db.execute("""INSERT INTO web_login_failures(client,expires,failures) VALUES(?,?,1)
                          ON CONFLICT(client) DO UPDATE SET failures=failures+1""",
                       (client, current + LOGIN_WINDOW))
            return error.status, {"error": str(error)}, None
        return 200, payload, cookie


def create_application(*, origin, database, time_zone="Europe/Moscow", client_ip_header=None):
    url = urlsplit(origin)
    if (url.scheme != "https" or not url.hostname or url.username or url.password
            or url.path or url.query or url.fragment or url.netloc != url.netloc.lower()):
        raise ValueError("origin must have the form https://example.com with no trailing slash")
    database = Path(database).resolve()
    initialize_database(database)
    domain.shift_timezone = timezone.utc if time_zone == "UTC" else ZoneInfo(time_zone)

    def application(environ, start_response):
        method = environ.get("REQUEST_METHOD", "")
        path = environ.get("PATH_INFO", "")
        headers = [
            ("Cache-Control", "no-store"),
            ("X-Content-Type-Options", "nosniff"),
            ("Referrer-Policy", "no-referrer"),
            ("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"),
            ("X-Robots-Tag", "noindex, nofollow"),
        ]
        status = 200
        mime = "application/json"
        cookie = None
        try:
            require(environ.get("HTTP_HOST", "").lower() == url.netloc, "Недопустимый адрес сервера.", 400)
            require(method in METHODS, "Этот метод запроса недоступен.", 405)
            if environ["wsgi.url_scheme"] != "https":
                require(method in ("GET", "HEAD"), "Для этой операции требуется HTTPS.", 403)
                status, body = 308, b""
                headers.append(("Location", origin + "/"))
            elif method in ("GET", "HEAD") and path in STATIC:
                filename, mime = STATIC[path]
                body = (ROOT / "static" / filename).read_bytes()
            else:
                require(path.startswith("/api/") and method != "HEAD", "Страница не найдена.", 404)
                data = {}
                if method != "GET":
                    require(environ.get("HTTP_ORIGIN") == origin, "Запрос из другого источника запрещён.", 403)
                    data = parse_body(environ)
                status, payload, cookie = hosted_request(database, environ, method, path, data, client_ip_header)
                body = json.dumps(payload, ensure_ascii=False).encode()
        except Problem as error:
            status = error.status
            body = json.dumps({"error": str(error)}, ensure_ascii=False).encode()
        except Exception:
            logging.exception("VolunteerPlan request failed")
            status = 500
            body = json.dumps({"error": "Не удалось выполнить операцию. Попробуйте ещё раз."},
                              ensure_ascii=False).encode()
        if environ.get("wsgi.url_scheme") == "https":
            headers.append(("Strict-Transport-Security", "max-age=31536000"))
        if cookie:
            headers.append(("Set-Cookie", cookie))
        headers.extend((("Content-Type", f"{mime}; charset=utf-8"), ("Content-Length", str(len(body)))))
        start_response(f"{status} {HTTPStatus(status).phrase}", headers)
        return [b"" if method == "HEAD" else body]

    return application


def main():
    parser = argparse.ArgumentParser(description="Подготовка базы VolunteerPlan для веб-сервера")
    parser.add_argument("command", choices=["init"])
    parser.add_argument("database", type=Path)
    args = parser.parse_args()
    initialize_database(args.database)
    with closing(connect(args.database)) as db:
        if get(db, "SELECT id FROM users WHERE role='coordinator' LIMIT 1"):
            parser.exit(0, "Координатор уже создан.\n")
        name = input("Имя координатора: ")
        login = input("Логин координатора: ")
        password = getpass("Пароль координатора: ")
        if password != getpass("Повторите пароль: "):
            parser.exit(1, "Пароли не совпали.\n")
        try:
            with db:
                db.execute("BEGIN IMMEDIATE")
                require(not get(db, "SELECT id FROM users WHERE role='coordinator' LIMIT 1"),
                        "Координатор уже создан.")
                save_user(db, {"name": name, "login": login, "password": password}, "coordinator")
        except Problem as error:
            parser.exit(1, f"{error}\n")
    print("Координатор создан.")


if __name__ == "__main__":
    main()

