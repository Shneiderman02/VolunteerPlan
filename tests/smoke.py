from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from time import perf_counter
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import json
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import app
import domain

clock = "2035-05-01T09:00:00"
app.now = domain.now = lambda: clock
timings = []


class Client:
    def __init__(self):
        self.cookie = ""

    def call(self, path, method="GET", data=None, status=200, key=None):
        headers = {"Cookie": self.cookie}
        if method != "GET":
            headers["Content-Type"] = "application/json"
        if key:
            headers["X-Request-Id"] = key
        start = perf_counter()
        demand = Request(base + path, json.dumps(data or {}).encode() if method != "GET" else None,
                         headers, method=method)
        try:
            response = urlopen(demand, timeout=6)
        except HTTPError as error:
            response = error
        with closing(response):
            if "Set-Cookie" in response.headers:
                self.cookie = response.headers["Set-Cookie"].split(";", 1)[0]
            output = response.read()
            timings.append(perf_counter() - start)
            assert response.status == status, (path, method, status, response.status, output)
            return json.loads(output) if path.startswith("/api/") else output

    def add(self, path, data, key=None):
        return self.call(path, "POST", data, key=key)["id"]


def start(db):
    server = app.ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
    server.database = db
    Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_port}"


with TemporaryDirectory() as folder:
    database = Path(folder) / "volunteerplan.sqlite3"
    with closing(app.connect(database)) as db:
        db.executescript((app.ROOT / "schema.sql").read_text(encoding="utf-8"))
    server, base = start(database)
    admin = Client()
    assert b"VolunteerPlan" in admin.call("/")
    assert admin.call("/api/session")["setup"]
    admin.call("/api/overview", status=401)
    assert b"Usage" not in admin.call("/app.js")
    login = {"name": "Мария", "login": "organizer", "password": "sample-password-123"}
    admin.call("/api/setup", "POST", login)
    Client().call("/api/setup", "POST", login, 409)
    ids, users = [], []
    for n in range(3):
        record = dict(login, name=f"Волонтёр {n}", login=f"vol{n}", contact="Контакт", note="Примечание")
        ids.append(admin.add("/api/volunteers", record))
        user = Client()
        user.call("/api/login", "POST", record)
        users.append(user)
    Client().call("/api/login", "POST", {"login": "unknown", "password": "sample-password-123"}, 401)
    action = admin.add("/api/actions", {"title": "Акция", "description": "Подробности"}, "a"*32)
    assert admin.add("/api/actions", {"title": "Акция", "description": "Подробности"}, "a"*32) == action
    shift_data = {"action_id": action, "start": "2035-05-02T10:00", "end": "2035-05-02T20:30",
                  "place": "Сбор", "capacity": 1}
    sid = admin.add("/api/shifts", shift_data)
    path = f"/api/shifts/{sid}"
    for user in users:
        user.call("/api/actions", "POST", {"title": "Запрет"}, 403)
        user.call(path + "/roster", status=403)
        user.call(path + "/enroll", "POST", {"user_id": ids[0]}, 403)
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda user: user.call(path + "/enroll", "POST", {"queue": True})["state"], users[:2]))
    assert sorted(results) == ["booked", "waiting"], results
    booked, first = results.index("booked"), results.index("waiting")
    assert users[booked].call(path + "/enroll", "POST", {"queue": True})["state"] == "booked"
    admin.call(path + "/enroll", "POST", {"user_id": ids[2], "queue": True})
    overlapping = admin.add("/api/shifts", dict(shift_data, start="2035-05-02T13:00"))
    users[first].call(f"/api/shifts/{overlapping}/enroll", "POST", {}, 409)
    admin.call(path + "/withdraw", "POST", {"user_id": ids[booked]})
    roster = admin.call(path + "/roster")
    assert [(p["user_id"], p["state"]) for p in roster] == [(ids[first], "booked"), (ids[2], "waiting")], roster
    admin.call(f"/api/volunteers/{ids[booked]}", "DELETE", status=409)
    admin.call(path, "PUT", dict(shift_data, capacity=2, place="Новое место"))
    assert len([p for p in admin.call(path + "/roster") if p["state"] == "booked"]) == 2
    before = users[first].call("/api/overview")
    assert len(before["notifications"]) == 2 and "volunteers" not in before
    assert any("перенесена" in n["title"] for n in before["notifications"])
    note = before["notifications"][0]["id"]
    users[booked].call(f"/api/notifications/{note}/read", "POST", status=404)
    users[first].call(f"/api/notifications/{note}/read", "POST")
    assert users[first].call("/api/overview")["notifications"][0]["read"]
    admin.call(f"/api/shifts/{overlapping}/cancel", "POST")
    users[booked].call(f"/api/shifts/{overlapping}/enroll", "POST", {}, 409)
    admin.call(f"/api/shifts/{overlapping}", "DELETE")
    clock = "2035-05-03T09:00:00"
    assert admin.call("/api/overview")["shifts"][0]["unmarked"] == 2
    endpoint = path + "/attendance"
    entry = {"user_id": ids[first], "attendance": "present"}
    for value in (11, 10.3):
        admin.call(endpoint, "POST", {"entries": [dict(entry, hours=value)]}, 400)
    assert admin.call("/api/overview")["shifts"][0]["unmarked"] == 2
    admin.call(endpoint, "POST", {"entries": [dict(entry, hours=10)]})
    assert admin.call("/api/overview")["shifts"][0]["unmarked"] == 1
    admin.call(endpoint, "POST", {"entries": [dict(entry, hours=10.5),
                                               {"user_id": ids[2], "attendance": "absent", "hours": 0}]})
    admin.call(endpoint, "POST", {"entries": [dict(entry, hours=10.5)]})
    assert admin.call("/api/overview")["shifts"][0]["unmarked"] == 0
    admin.call(f"/api/actions/{action}", "DELETE", status=409)
    admin.call(path + "/cancel", "POST", status=409)
    admin.call(path, "DELETE", status=409)
    assert len(admin.call("/api/statistics")) == 3
    assert users[first].call("/api/statistics")[0]["half_hours"] == 21
    docs = users[first].call("/api/documents")
    assert len(docs) == 1 and docs[0]["kind"] == "certificate" and docs[0]["half_hours"] == 20
    args = {"mode": "action", "action_id": action, "request_id": "reference-action"}
    ref = users[first].add("/api/documents", args)
    assert users[first].add("/api/documents", args) == ref
    args = {"mode": "period", "first": "2035-05-02", "last": "2035-05-02", "request_id": "reference-period"}
    ref2 = users[first].add("/api/documents", args)
    assert ref2 != ref and len(admin.call("/api/documents")) == 3
    users[booked].call(f"/api/documents/{ref}", status=403)
    assert admin.call(f"/api/documents/{ref}")["half_hours"] == 21
    full = users[first].add("/api/documents", {"mode": "all", "request_id": "reference-all"})
    assert users[first].call(f"/api/documents/{full}")["scope"] == "За всё время (02.05.2035 - 02.05.2035)"
    assert users[first].call(f"/api/documents/{full}")["half_hours"] == 21
    assert len([n for n in users[first].call("/api/overview")["notifications"] if "порог" in n["title"]]) == 1
    with closing(app.connect(database)) as db:
        secret = db.execute("SELECT password FROM users ORDER BY id").fetchall()
        assert len({row[0] for row in secret}) == 4 and all(login["password"] not in row[0] for row in secret)
        assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    server.shutdown()
    server.server_close()
    server, base = start(database)
    assert len(admin.call("/api/documents")) == 4
    users[first].call("/api/logout", "POST")
    users[first].call("/api/overview", status=401)
    server.shutdown()
    server.server_close()
print(f"OK: {len(timings)} HTTP requests; max {max(timings):.3f} s")

