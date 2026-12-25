from __future__ import annotations

import sqlite3
from pathlib import Path

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS user_profile (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL,
    sex TEXT NOT NULL CHECK (sex IN ('male', 'female', 'other')),
    age_years INTEGER NOT NULL,
    height_cm REAL NOT NULL,
    weight_kg REAL NOT NULL,
    wake_hour REAL NOT NULL DEFAULT 7.0,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_telemetry (
    date TEXT PRIMARY KEY,
    resting_hr_bpm INTEGER NOT NULL,
    hrv_rmssd_ms REAL NOT NULL,
    spo2_pct REAL NOT NULL,
    respiratory_rate_rpm REAL NOT NULL,
    sleep_duration_hours REAL NOT NULL,
    sleep_efficiency_pct REAL NOT NULL,
    bedtime_hour REAL NOT NULL,
    steps INTEGER NOT NULL,
    workout_minutes INTEGER NOT NULL,
    workout_met REAL NOT NULL,
    training_load_au REAL NOT NULL,
    calories_in REAL NOT NULL,
    protein_g REAL NOT NULL,
    hydration_l REAL NOT NULL,
    caffeine_mg REAL NOT NULL,
    last_caffeine_hour REAL NOT NULL,
    deep_work_hours REAL NOT NULL,
    screen_time_hours REAL NOT NULL,
    self_reported_stress_1_10 INTEGER NOT NULL,
    source TEXT NOT NULL DEFAULT 'manual',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_daily_telemetry_date ON daily_telemetry(date);

CREATE TABLE IF NOT EXISTS simulation_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    base_date TEXT NOT NULL,
    params_json TEXT NOT NULL,
    summary_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (base_date) REFERENCES daily_telemetry(date) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_simulation_history_base_date ON simulation_history(base_date);
CREATE INDEX IF NOT EXISTS idx_simulation_history_created_at ON simulation_history(created_at);

CREATE TABLE IF NOT EXISTS copilot_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    tool_calls_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_copilot_messages_created_at ON copilot_messages(created_at);
"""


def connect(db_path: str | Path) -> sqlite3.Connection:
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA synchronous=NORMAL")
    return conn


def _table_exists(conn: sqlite3.Connection, name: str) -> bool:
    row = conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", (name,)).fetchone()
    return row is not None


def init_db(db_path: str | Path) -> None:
    conn = connect(db_path)
    try:
        # Idempotent migration from the earlier table name.
        if _table_exists(conn, "telemetry_days") and not _table_exists(conn, "daily_telemetry"):
            conn.execute("ALTER TABLE telemetry_days RENAME TO daily_telemetry")
        conn.executescript(SCHEMA_SQL)
        conn.commit()
    finally:
        conn.close()
