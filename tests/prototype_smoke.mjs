import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const prototype = readFileSync(new URL("../docs/prototype.js", import.meta.url), "utf8");
const storage = new Map();
const session = new Map();
const modStorage = (map) => ({ getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) });

function load() {
  const window = {};
  runInNewContext(prototype, { window, localStorage: modStorage(storage), sessionStorage: modStorage(session) });
  return window.volunteerPlanPrototype;
}

let demo = load();
const call = (route, method = "GET", data = {}, key = "") => demo.request(route, method, data, key);

assert.equal(call("session").user.role, "coordinator");
assert.equal(call("overview").shifts.find((shift) => shift.id === 33).unmarked, 1);
const action = call("actions", "POST", { title: "Демо-акция" }, "demo-create");
assert.equal(call("actions", "POST", { title: "Демо-акция" }, "demo-create").id, action.id);
demo.switchActor(2);
assert.equal(call("session").user.role, "volunteer");
assert.throws(() => call("actions", "POST", { title: "Запрет" }), { status: 403 });
assert.equal(call("shifts/31/enroll", "POST", { queue: true }).state, "waiting");
assert.equal(call("overview").bookings.find((item) => item.shift_id === 31).position, 2);
demo.switchActor(1);
call("shifts/31/withdraw", "POST", { user_id: 3 });
assert.equal(call("shifts/31/roster").find((person) => person.user_id === 4).state, "booked");
assert.equal(call("shifts/31/roster").find((person) => person.user_id === 2).state, "waiting");
assert.throws(() => call("shifts/33/attendance", "POST", { entries: [{ user_id: 2, attendance: "present", hours: 4.5 }] }), { status: 400 });
call("shifts/33/attendance", "POST", { entries: [{ user_id: 2, attendance: "present", hours: 4 }] });
assert.throws(() => call("shifts/33", "DELETE"), { status: 409 });
demo.switchActor(2);
assert.equal(call("statistics")[0].half_hours, 20);
assert.equal(call("documents")[0].kind, "certificate");
const doc = call("documents", "POST", { mode: "action", action_id: 20 }, "reference");
assert.equal(call("documents", "POST", { mode: "action", action_id: 20 }, "reference").id, doc.id);
assert.equal(call("documents/" + doc.id).half_hours, 8);
const all = call("documents", "POST", { mode: "all" }, "reference-all");
assert.equal(call("documents/" + all.id).half_hours, 20);
assert.match(call("documents/" + all.id).scope, /^За всё время \(\d{2}\.\d{2}\.\d{4} - \d{2}\.\d{2}\.\d{4}\)$/);
const notification = call("overview").notifications[0].id;
call("notifications/" + notification + "/read", "POST");
demo = load();
assert.equal(call("session").user.id, 2);
assert.equal(call("overview").notifications[0].read, 1);
assert.equal(call("documents").length, 3);
call("logout", "POST");
assert.equal(call("session").user, null);
demo.reset();
assert.equal(call("session").user.id, 1);
assert.equal(call("overview").actions.length, 3);
assert.equal(call("documents").length, 0);
console.log("Prototype smoke test passed");

