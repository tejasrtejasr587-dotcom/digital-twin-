from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

from .db import connect

TELEMETRY_COLUMNS = [
    "date",
    "resting_hr_bpm",
    "hrv_rmssd_ms",
    "spo2_pct",
    "respiratory_rate_rpm",
    "sleep_duration_hours",
    "sleep_efficiency_pct",
    "bedtime_hour",
    "steps",
    "workout_minutes",
    "workout_met",
    "training_load_au",
    "calories_in",
    "protein_g",
    "hydration_l",
    "caffeine_mg",
    "last_caffeine_hour",
    "deep_work_hours",
    "screen_time_hours",
    "self_reported_stress_1_10",
    "source",
    "created_at",
    "updated_at",
]

PROFILE_FIELDS = ["name", "sex", "age_years", "height_cm", "weight_kg", "wake_hour"]


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def row_to_record(row: sqlite3.Row) -> dict[str, Any]:
    """Convert a daily_telemetry row into the strict nested DayRecord contract shape."""
    return {
        "date": row["date"],
        "biometrics": {
            "resting_hr_bpm": row["resting_hr_bpm"],
            "hrv_rmssd_ms": row["hrv_rmssd_ms"],
            "spo2_pct": row["spo2_pct"],
            "respiratory_rate_rpm": row["respiratory_rate_rpm"],
        },
        "sleep": {
            "duration_hours": row["sleep_duration_hours"],
            "efficiency_pct": row["sleep_efficiency_pct"],
            "bedtime_hour": row["bedtime_hour"],
        },
        "activity": {
            "steps": row["steps"],
            "workout_minutes": row["workout_minutes"],
            "workout_met": row["workout_met"],
            "training_load_au": row["training_load_au"],
        },
        "nutrition": {
            "calories_in": row["calories_in"],
            "protein_g": row["protein_g"],
            "hydration_l": row["hydration_l"],
            "caffeine_mg": row["caffeine_mg"],
            "last_caffeine_hour": row["last_caffeine_hour"],
        },
        "cognitive": {
            "deep_work_hours": row["deep_work_hours"],
            "screen_time_hours": row["screen_time_hours"],
            "self_reported_stress_1_10": row["self_reported_stress_1_10"],
        },
    }


def record_to_params(record: dict[str, Any], source: str, created_at: str, updated_at: str) -> dict[str, Any]:
    return {
        "date": record["date"],
        "resting_hr_bpm": record["biometrics"]["resting_hr_bpm"],
        "hrv_rmssd_ms": record["biometrics"]["hrv_rmssd_ms"],
        "spo2_pct": record["biometrics"]["spo2_pct"],
        "respiratory_rate_rpm": record["biometrics"]["respiratory_rate_rpm"],
        "sleep_duration_hours": record["sleep"]["duration_hours"],
        "sleep_efficiency_pct": record["sleep"]["efficiency_pct"],
        "bedtime_hour": record["sleep"]["bedtime_hour"],
        "steps": record["activity"]["steps"],
        "workout_minutes": record["activity"]["workout_minutes"],
        "workout_met": record["activity"]["workout_met"],
        "training_load_au": record["activity"]["training_load_au"],
        "calories_in": record["nutrition"]["calories_in"],
        "protein_g": record["nutrition"]["protein_g"],
        "hydration_l": record["nutrition"]["hydration_l"],
        "caffeine_mg": record["nutrition"]["caffeine_mg"],
        "last_caffeine_hour": record["nutrition"]["last_caffeine_hour"],
        "deep_work_hours": record["cognitive"]["deep_work_hours"],
        "screen_time_hours": record["cognitive"]["screen_time_hours"],
        "self_reported_stress_1_10": record["cognitive"]["self_reported_stress_1_10"],
        "source": source,
        "created_at": created_at,
        "updated_at": updated_at,
    }


class Repository:
    def __init__(self, db_path: str | Path) -> None:
        self.db_path = Path(db_path)

    @contextmanager
    def _connection(self) -> Iterator[sqlite3.Connection]:
        conn = connect(self.db_path)
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    # ---- profile -------------------------------------------------------
    def get_profile(self) -> dict[str, Any] | None:
        with self._connection() as conn:
            row = conn.execute("SELECT * FROM user_profile WHERE id = 1").fetchone()
        if row is None:
            return None
        return {
            "name": row["name"],
            "sex": row["sex"],
            "age_years": row["age_years"],
            "height_cm": row["height_cm"],
            "weight_kg": row["weight_kg"],
            "wake_hour": row["wake_hour"],
            "updated_at": row["updated_at"],
        }

    def save_profile(self, profile: dict[str, Any]) -> dict[str, Any]:
        now = utc_now_iso()
        with self._connection() as conn:
            conn.execute(
                """
                INSERT INTO user_profile (id, name, sex, age_years, height_cm, weight_kg, wake_hour, updated_at)
                VALUES (1, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name, sex = excluded.sex, age_years = excluded.age_years,
                    height_cm = excluded.height_cm, weight_kg = excluded.weight_kg,
                    wake_hour = excluded.wake_hour, updated_at = excluded.updated_at
                """,
                (
                    profile["name"],
                    profile["sex"],
                    profile["age_years"],
                    profile["height_cm"],
                    profile["weight_kg"],
                    profile["wake_hour"],
                    now,
                ),
            )
        result = self.get_profile()
        assert result is not None
        return result

    # ---- telemetry -----------------------------------------------------
    def ping(self) -> bool:
        try:
            with self._connection() as conn:
                conn.execute("SELECT 1").fetchone()
            return True
        except sqlite3.Error:
            return False

    def count_days(self) -> int:
        with self._connection() as conn:
            row = conn.execute("SELECT COUNT(*) AS n FROM daily_telemetry").fetchone()
        return int(row["n"])

    def list_days(self, start: str | None = None, end: str | None = None) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if start:
            clauses.append("date >= ?")
            params.append(start)
        if end:
            clauses.append("date <= ?")
            params.append(end)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        sql = f"SELECT * FROM daily_telemetry {where} ORDER BY date ASC"
        with self._connection() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [row_to_record(row) for row in rows]

    def list_dates(self) -> list[str]:
        with self._connection() as conn:
            rows = conn.execute("SELECT date FROM daily_telemetry ORDER BY date ASC").fetchall()
        return [row["date"] for row in rows]

    def latest_date(self) -> str | None:
        with self._connection() as conn:
            row = conn.execute("SELECT MAX(date) AS d FROM daily_telemetry").fetchone()
        return row["d"] if row and row["d"] else None

    def get_day(self, date: str) -> dict[str, Any] | None:
        with self._connection() as conn:
            row = conn.execute("SELECT * FROM daily_telemetry WHERE date = ?", (date,)).fetchone()
        return row_to_record(row) if row is not None else None

    def upsert_day(self, record: dict[str, Any], source: str = "manual") -> bool:
        """Insert or replace one day. Returns True when a new row was created."""
        now = utc_now_iso()
        with self._connection() as conn:
            existing = conn.execute("SELECT created_at FROM daily_telemetry WHERE date = ?", (record["date"],)).fetchone()
            created_at = existing["created_at"] if existing is not None else now
            params = record_to_params(record, source, created_at, now)
            placeholders = ", ".join(["?"] * len(TELEMETRY_COLUMNS))
            updates = ", ".join(f"{col} = excluded.{col}" for col in TELEMETRY_COLUMNS if col not in {"date", "created_at"})
            conn.execute(
                f"INSERT INTO daily_telemetry ({', '.join(TELEMETRY_COLUMNS)}) VALUES ({placeholders}) "
                f"ON CONFLICT(date) DO UPDATE SET {updates}",
                [params[col] for col in TELEMETRY_COLUMNS],
            )
        return existing is None

    def import_days(self, records: list[dict[str, Any]], source: str = "import") -> list[str]:
        """Atomic bulk upsert: either all records land or none do."""
        now = utc_now_iso()
        dates: list[str] = []
        with self._connection() as conn:
            existing_rows = conn.execute("SELECT date, created_at FROM daily_telemetry").fetchall()
            created_map = {row["date"]: row["created_at"] for row in existing_rows}
            placeholders = ", ".join(["?"] * len(TELEMETRY_COLUMNS))
            updates = ", ".join(f"{col} = excluded.{col}" for col in TELEMETRY_COLUMNS if col not in {"date", "created_at"})
            sql = (
                f"INSERT INTO daily_telemetry ({', '.join(TELEMETRY_COLUMNS)}) VALUES ({placeholders}) "
                f"ON CONFLICT(date) DO UPDATE SET {updates}"
            )
            for record in records:
                created_at = created_map.get(record["date"], now)
                params = record_to_params(record, source, created_at, now)
                conn.execute(sql, [params[col] for col in TELEMETRY_COLUMNS])
                dates.append(record["date"])
        return dates

    def export_all(self) -> dict[str, Any]:
        return {
            "exported_at": utc_now_iso(),
            "profile": self.get_profile(),
            "records": self.list_days(),
        }

    # ---- copilot -------------------------------------------------------
    def add_copilot_message(self, role: str, content: str, tool_calls: list[dict[str, Any]] | None = None) -> dict[str, Any]:
        now = utc_now_iso()
        payload = json.dumps(tool_calls or [], ensure_ascii=False)
        with self._connection() as conn:
            cursor = conn.execute(
                "INSERT INTO copilot_messages (role, content, tool_calls_json, created_at) VALUES (?, ?, ?, ?)",
                (role, content, payload, now),
            )
            message_id = cursor.lastrowid
        return {
            "id": int(message_id),
            "role": role,
            "content": content,
            "tool_calls": tool_calls or [],
            "created_at": now,
        }

    def list_copilot_messages(self) -> list[dict[str, Any]]:
        with self._connection() as conn:
            rows = conn.execute("SELECT * FROM copilot_messages ORDER BY id ASC").fetchall()
        messages = []
        for row in rows:
            try:
                tool_calls = json.loads(row["tool_calls_json"])
            except json.JSONDecodeError:
                tool_calls = []
            messages.append(
                {
                    "id": row["id"],
                    "role": row["role"],
                    "content": row["content"],
                    "tool_calls": tool_calls,
                    "created_at": row["created_at"],
                }
            )
        return messages

    def clear_copilot_messages(self) -> None:
        with self._connection() as conn:
            conn.execute("DELETE FROM copilot_messages")

    # ---- simulations ---------------------------------------------------
    def save_simulation(self, base_date: str, params: dict[str, Any], summary: dict[str, Any]) -> dict[str, Any]:
        now = utc_now_iso()
        params_json = json.dumps(params, ensure_ascii=False, sort_keys=True)
        summary_json = json.dumps(summary, ensure_ascii=False, sort_keys=True)
        with self._connection() as conn:
            cursor = conn.execute(
                "INSERT INTO simulation_history (base_date, params_json, summary_json, created_at) VALUES (?, ?, ?, ?)",
                (base_date, params_json, summary_json, now),
            )
            sim_id = cursor.lastrowid
        return {"id": int(sim_id), "base_date": base_date, "params": params, "summary": summary, "created_at": now}

    def list_simulations(self, limit: int = 20) -> list[dict[str, Any]]:
        with self._connection() as conn:
            rows = conn.execute("SELECT * FROM simulation_history ORDER BY id DESC LIMIT ?", (int(limit),)).fetchall()
        return [
            {
                "id": row["id"],
                "base_date": row["base_date"],
                "params": json.loads(row["params_json"]),
                "summary": json.loads(row["summary_json"]),
                "created_at": row["created_at"],
            }
            for row in rows
        ]
