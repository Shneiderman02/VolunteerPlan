"""Test the WSGI HTTPS boundary independently of a hosting account."""
from contextlib import closing
from io import BytesIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from wsgiref.util import setup_testing_defaults
from wsgiref.validate import validator

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import connect
from domain import save_user
from hosted import create_application

ORIGIN = "https://volunteerplan.example"
HOST = "volunteerplan.example"
ACCOUNT = {"name": "Координатор", "login": "organizer", "password": "example-test-only-123"}


def request(path, method="GET", data=None, *, cookie="", origin=ORIGIN, scheme="https", host=HOST):
    environ = {}
    setup_testing_defaults(environ)
    body = json.dumps(data if data is not None else {}).encode()
    environ.update(PATH_INFO=path, QUERY_STRING="", REQUEST_METHOD=method, CONTENT_TYPE="application/json",
                   CONTENT_LENGTH=str(len(body)) if method != "GET" else "0",
                   HTTP_HOST=host, HTTP_COOKIE=cookie, HTTP_ORIGIN=origin,
                   REMOTE_ADDR="192.0.2.1", HTTP_X_REAL_IP="192.0.2.2")
    environ["wsgi.input"] = BytesIO(body)
    environ["wsgi.url_scheme"] = scheme
    details = []

    def receive(status, headers, exc_info=None):
        details.extend((int(status.split()[0]), dict(headers)))
        return lambda _: None

    output = app(environ, receive)
    try:
        raw = b"".join(output)
    finally:
        output.close()
    status, headers = details
    if raw and headers["Content-Type"].startswith("application/json"):
        raw = json.loads(raw)
    return status, headers, raw


with TemporaryDirectory() as folder:
    database = Path(folder) / "state" / "volunteerplan.sqlite3"
    config = dict(origin=ORIGIN, database=database, time_zone="UTC", client_ip_header="HTTP_X_REAL_IP")
    app = validator(create_application(**config))
    status, headers, raw = request("/")
    assert status == 200 and b"VolunteerPlan" in raw and "Strict-Transport-Security" in headers
    status, headers, _ = request("/", scheme="http")
    assert status == 308 and headers["Location"] == ORIGIN + "/"
    assert request("/api/session")[2] == {"setup": False, "user": None}
    assert request("/api/setup", "POST", ACCOUNT)[0] == 403
    assert request("/api/login", "POST", ACCOUNT, origin="https://example.invalid")[0] == 403
    assert request("/api/login", "POST", ACCOUNT, origin="")[0] == 403
    assert request("/api/login", "POST", ACCOUNT, scheme="http")[0] == 403
    assert request("/api/session", host="example.invalid")[0] == 400
    with closing(connect(database)) as db, db:
        save_user(db, ACCOUNT, "coordinator")
    status, headers, _ = request("/api/login", "POST", ACCOUNT)
    cookie = headers["Set-Cookie"].split(";", 1)[0]
    assert status == 200 and cookie.startswith("__Host-volunteerplan=")
    assert {"Secure", "HttpOnly", "Path=/", "SameSite=Strict"}.issubset(
        {item.strip() for item in headers["Set-Cookie"].split(";")})
    assert request("/api/session", cookie=cookie)[2]["user"]["role"] == "coordinator"
    assert request("/api/session", cookie=cookie.removeprefix("__Host-"))[2]["user"] is None
    assert request("/api/actions", "POST", {"title": "Сбор помощи"}, cookie=cookie)[0] == 200
    app = validator(create_application(**config))
    assert request("/api/overview", cookie=cookie)[2]["actions"][0]["title"] == "Сбор помощи"
    assert request("/api/logout", "POST", cookie=cookie)[0] == 200
    assert request("/api/overview", cookie=cookie)[0] == 401
    for _ in range(12):
        assert request("/api/login", "POST", dict(ACCOUNT, password="incorrect"))[0] == 401
    assert request("/api/login", "POST", ACCOUNT)[0] == 429
print("HTTPS WSGI smoke test passed")

