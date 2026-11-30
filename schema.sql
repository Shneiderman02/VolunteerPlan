PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    login TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('coordinator', 'volunteer')),
    contact TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    has_history INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS shifts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action_id INTEGER NOT NULL REFERENCES actions(id) ON DELETE CASCADE,
    start TEXT NOT NULL,
    end TEXT NOT NULL CHECK (end > start),
    place TEXT NOT NULL,
    capacity INTEGER NOT NULL CHECK (capacity > 0),
    cancelled INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    shift_id INTEGER NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    state TEXT NOT NULL CHECK (state IN ('booked', 'waiting')),
    attendance TEXT CHECK (attendance IN ('present', 'absent')),
    half_hours INTEGER CHECK (half_hours >= 0),
    UNIQUE(shift_id, user_id),
    CHECK ((attendance IS NULL AND half_hours IS NULL) OR
           (attendance IS 'present' AND half_hours IS NOT NULL) OR
           (attendance IS 'absent' AND half_hours IS 0))
);

CREATE INDEX IF NOT EXISTS booking_user ON bookings(user_id);
CREATE INDEX IF NOT EXISTS shift_start ON shifts(start);

CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    created TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS notification_user ON notifications(user_id, id);

CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK (kind IN ('reference', 'certificate')),
    name TEXT NOT NULL,
    scope TEXT NOT NULL,
    half_hours INTEGER NOT NULL,
    shift_count INTEGER NOT NULL,
    created TEXT NOT NULL,
    request_id TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS one_certificate ON documents(user_id) WHERE kind = 'certificate';
CREATE UNIQUE INDEX IF NOT EXISTS document_request ON documents(user_id, request_id) WHERE request_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS requests (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    path TEXT NOT NULL,
    key TEXT NOT NULL,
    response TEXT NOT NULL,
    PRIMARY KEY (user_id, path, key)
);
