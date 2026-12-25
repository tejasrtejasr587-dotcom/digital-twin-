"""Service layer: joins the pure engines with repository data for routers and the copilot."""
from __future__ import annotations

from datetime import date as date_cls, datetime, timedelta
from typing import Any

from . import seed as seed_module
from .config import Settings
from .engines import anomaly, circadian, copilot, metabolic, training, twin_state, whatif
from .repository import Repository

FORECAST_HOURS = 72
SPARK_DAYS = 14


class NotFoundError(LookupError):
    """Requested date or resource does not exist."""


class TwinService:
    def __init__(self, repo: Repository, settings: Settings | None = None) -> None:
        self.repo = repo
        self.settings = settings

    # ---- shared helpers ---------------------------------------------------
    def _all_days(self) -> list[dict[str, Any]]:
        days = self.repo.list_days()
        if not days:
            raise NotFoundError("No telemetry records exist yet.")
        return days

    def _profile(self) -> dict[str, Any]:
        profile = self.repo.get_profile()
        if profile is None:
            profile = self.repo.save_profile(dict(seed_module.DEFAULT_PROFILE))
        return profile

    def _resolve_index(self, days: list[dict[str, Any]], date: str | None) -> int:
        if date is None:
            return len(days) - 1
        for index, day in enumerate(days):
            if day["date"] == date:
                return index
        raise NotFoundError(f"No telemetry record for {date}.")

    def _balance_series(self, days: list[dict[str, Any]], profile: dict[str, Any]) -> list[float]:
        return [float(metabolic.daily_energy_breakdown(day, profile)["balance_kcal"]) for day in days]

    def _scores_at(
        self,
        days: list[dict[str, Any]],
        index: int,
        profile: dict[str, Any],
        series: list[dict[str, Any]] | None = None,
        balances: list[float] | None = None,
    ) -> dict[str, Any]:
        history = days[: index + 1]
        dates = [str(day["date"]) for day in history]
        if series is None:
            series = training.series_from_days(history)
        if balances is None:
            balances = self._balance_series(history, profile)
        rhr_values = [float(day["biometrics"]["resting_hr_bpm"]) for day in history]
        hrv_values = [float(day["biometrics"]["hrv_rmssd_ms"]) for day in history]
        rhr_stats = anomaly.baseline_stats(rhr_values, index, dates)
        hrv_stats = anomaly.baseline_stats(hrv_values, index, dates)
        z_rhr = anomaly.zscore(rhr_values[index], float(rhr_stats["mean"]), float(rhr_stats["std"])) if rhr_stats else 0.0
        z_hrv = anomaly.zscore(hrv_values[index], float(hrv_stats["mean"]), float(hrv_stats["std"])) if hrv_stats else 0.0
        acwr = float(series[-1]["acwr"])
        state = twin_state.build_state(
            history[index],
            balance_kcal=balances[index],
            z_rhr=z_rhr,
            z_hrv=z_hrv,
            acwr=acwr,
        )
        return {
            "state": state,
            "z_rhr": z_rhr,
            "z_hrv": z_hrv,
            "acwr": acwr,
            "balance_kcal": balances[index],
            "series_row": series[-1],
        }

    def _biomarker_series(self, history: list[dict[str, Any]], profile: dict[str, Any]) -> tuple[list[str], dict[str, list[float]]]:
        dates = [str(day["date"]) for day in history]
        series = training.series_from_days(history)
        balances = self._balance_series(history, profile)
        values: dict[str, list[float]] = {
            "resting_hr": [float(day["biometrics"]["resting_hr_bpm"]) for day in history],
            "hrv": [float(day["biometrics"]["hrv_rmssd_ms"]) for day in history],
            "sleep_efficiency": [float(day["sleep"]["efficiency_pct"]) for day in history],
            "energy_balance": balances,
            "acwr": [float(row["acwr"]) for row in series],
            "cognitive_load": [
                float(
                    twin_state.cognitive_load_index(
                        float(day["cognitive"]["self_reported_stress_1_10"]),
                        float(day["cognitive"]["screen_time_hours"]),
                        float(day["sleep"]["duration_hours"]),
                    )
                )
                for day in history
            ],
        }
        return dates, values

    def _biomarkers_at(self, history: list[dict[str, Any]], index: int, profile: dict[str, Any]) -> dict[str, dict[str, Any]]:
        dates, all_values = self._biomarker_series(history[: index + 1], profile)
        z_rhr = 0.0
        z_hrv = 0.0
        rhr_stats = anomaly.baseline_stats(all_values["resting_hr"], index, dates)
        hrv_stats = anomaly.baseline_stats(all_values["hrv"], index, dates)
        if rhr_stats:
            z_rhr = anomaly.zscore(all_values["resting_hr"][index], float(rhr_stats["mean"]), float(rhr_stats["std"]))
        if hrv_stats:
            z_hrv = anomaly.zscore(all_values["hrv"][index], float(hrv_stats["mean"]), float(hrv_stats["std"]))

        def status_for(key: str, value: float) -> str:
            if key == "resting_hr":
                return twin_state.status_from_score(twin_state.clip(50.0 - 16.0 * z_rhr))
            if key == "hrv":
                return twin_state.status_from_score(twin_state.clip(50.0 + 16.0 * z_hrv))
            if key == "sleep_efficiency":
                return twin_state.status_from_score(100.0 * twin_state.clip((value - 60.0) / 35.0, 0.0, 1.0))
            if key == "energy_balance":
                return twin_state.status_from_score(twin_state.energy_balance_score(value))
            if key == "acwr":
                return twin_state.status_from_score(twin_state.load_score(value))
            return twin_state.cognitive_load_status(value)

        biomarkers: dict[str, dict[str, Any]] = {}
        for definition in twin_state.BIOMARKER_DEFS:
            key = definition["key"]
            precision = int(definition["precision"])
            values = all_values[key]
            value = values[index]
            stats = anomaly.baseline_stats(values, index, dates)
            baseline = round(float(stats["mean"]), 2) if stats else None
            delta = round(value - float(stats["mean"]), 2) if stats else None
            spark = [round(v, precision if precision > 0 else 1) for v in values[max(0, index - SPARK_DAYS + 1) : index + 1]]
            biomarkers[key] = {
                "key": key,
                "label": definition["label"],
                "value": round(value, precision) if precision > 0 else round(value, 1),
                "unit": definition["unit"],
                "baseline_14d": baseline,
                "delta_vs_14d": delta,
                "spark": spark,
                "higher_is_better": definition["higher_is_better"],
                "status": status_for(key, value),
                "node": definition["node"],
                "precision": precision,
            }
        return biomarkers

    # ---- payload builders ---------------------------------------------------
    def twin_state(self, date: str | None = None) -> dict[str, Any]:
        days = self._all_days()
        profile = self._profile()
        index = self._resolve_index(days, date)
        history = days[: index + 1]
        computed = self._scores_at(days, index, profile)
        state = computed["state"]
        return {
            "date": history[index]["date"],
            "is_latest": index == len(days) - 1,
            "readiness": state["readiness"],
            "nodes": state["nodes"],
            "layers": state["layers"],
            "components": state["components"],
            "biomarkers": self._biomarkers_at(history, index, profile),
            "anomalies": anomaly.detect_for_day(history, index)["alerts"],
            "profile": profile,
        }

    def biomarkers(self, date: str | None = None) -> dict[str, Any]:
        days = self._all_days()
        profile = self._profile()
        index = self._resolve_index(days, date)
        return {
            "date": days[index]["date"],
            "biomarkers": self._biomarkers_at(days[: index + 1], index, profile),
        }

    def anomalies(self, date: str | None = None) -> dict[str, Any]:
        days = self._all_days()
        index = self._resolve_index(days, date)
        return anomaly.detect_for_day(days[: index + 1], index)

    def timeline(self) -> dict[str, Any]:
        days = self._all_days()
        profile = self._profile()
        series = training.series_from_days(days)
        balances = self._balance_series(days, profile)
        total = len(days)
        day_rows: list[dict[str, Any]] = []
        last_state: dict[str, Any] = {}
        for index, day in enumerate(days):
            computed = self._scores_at(
                days,
                index,
                profile,
                series=series[: index + 1],
                balances=balances[: index + 1],
            )
            state = computed["state"]
            last_state = state
            day_offset = index - (total - 1)
            label = "Today" if day_offset == 0 else f"Day −{abs(day_offset)}"
            day_rows.append(
                {
                    "date": day["date"],
                    "day_offset": day_offset,
                    "label": label,
                    "readiness": state["readiness"],
                    "status": state["readiness"]["status"],
                    "nodes": {
                        key: {"status": node["status"], "score": node["score"]} for key, node in state["nodes"].items()
                    },
                }
            )

        today = days[-1]
        wake_hour = float(profile["wake_hour"])
        curve = circadian.simulate_alertness_curve(
            sleep_hours=float(today["sleep"]["duration_hours"]),
            sleep_efficiency_pct=float(today["sleep"]["efficiency_pct"]),
            bedtime_hour=float(today["sleep"]["bedtime_hour"]),
            caffeine_mg=float(today["nutrition"]["caffeine_mg"]),
            caffeine_time_hour=float(today["nutrition"]["last_caffeine_hour"]),
            wake_hour=wake_hour,
            horizon_hours=FORECAST_HOURS,
        )
        mean_alertness = circadian.alertness_summary(curve)["mean"]
        base_readiness = float(last_state["readiness"]["score"])
        base_nodes = {key: float(node["score"]) for key, node in last_state["nodes"].items()}
        today_date = date_cls.fromisoformat(today["date"])
        forecast: list[dict[str, Any]] = []
        for point in curve:
            hour_offset = int(round(float(point["hour_offset"])))
            if hour_offset < 1:
                continue
            alertness = float(point["alertness"])
            readiness_t = twin_state.clip(base_readiness + 0.15 * (alertness - mean_alertness), 0.0, 100.0)
            readiness_score = round(readiness_t, 1)
            status = twin_state.status_from_score(readiness_score)
            nodes_t: dict[str, dict[str, Any]] = {}
            for key in twin_state.NODE_KEYS:
                shift = twin_state.NODE_WEIGHTS[key] * (readiness_t - base_readiness)
                score = round(twin_state.clip(base_nodes[key] + shift, 0.0, 100.0), 1)
                node_status = twin_state.status_from_score(score)
                nodes_t[key] = {"status": node_status, "score": score}
            ts = (datetime.combine(today_date, datetime.min.time()) + timedelta(hours=hour_offset)).isoformat(timespec="minutes")
            forecast.append(
                {
                    "ts": ts,
                    "hour_offset": hour_offset,
                    "label": f"+{hour_offset}h",
                    "clock_hour": float(point["clock_hour"]),
                    "alertness": alertness,
                    "process_s": float(point["process_s"]),
                    "process_c": float(point["process_c"]),
                    "caffeine_mg_remaining": float(point["caffeine_mg_remaining"]),
                    "readiness": {"score": readiness_score, "status": status, "label": twin_state.status_label(status)},
                    "status": status,
                    "nodes": nodes_t,
                }
            )

        return {
            "today": today["date"],
            "range": {"start": days[0]["date"], "end": days[-1]["date"], "days": total},
            "days": day_rows,
            "forecast": forecast,
        }

    def what_if(self, date: str | None, params: dict[str, Any]) -> dict[str, Any]:
        days = self._all_days()
        profile = self._profile()
        index = self._resolve_index(days, date)
        return whatif.run_what_if(days[: index + 1], profile, params)

    def training_load(self) -> dict[str, Any]:
        days = self._all_days()
        series = training.series_from_days(days)
        return {"series": series, "latest": series[-1]}

    def telemetry_day(self, date: str | None) -> dict[str, Any] | None:
        if date is None:
            latest = self.repo.latest_date()
            return self.repo.get_day(latest) if latest else None
        return self.repo.get_day(date)

    # ---- copilot --------------------------------------------------------------
    def chat(self, message: str) -> dict[str, Any]:
        provider = {
            "get_twin_state": lambda date=None: self.twin_state(date),
            "get_biomarkers": lambda date=None: self.biomarkers(date),
            "list_anomalies": lambda date=None: self.anomalies(date),
            "get_training_load": lambda: self.training_load(),
            "get_telemetry_day": lambda date=None: self.telemetry_day(date),
            "run_what_if": lambda params: self.what_if(None, params),
        }
        result = copilot.plan(message, provider)
        reply = result["reply"]
        if self.settings is not None and self.settings.llm_api_key:
            rephrased = copilot.rephrase_with_llm(
                reply,
                message,
                api_key=self.settings.llm_api_key,
                base_url=self.settings.llm_base_url,
                model=self.settings.llm_model,
            )
            if rephrased:
                reply = rephrased
        self.repo.add_copilot_message("user", message)
        self.repo.add_copilot_message("assistant", reply, result["tool_calls"])
        return {
            "reply": reply,
            "tool_calls": result["tool_calls"],
            "suggestions": result["suggestions"],
            "intent": result["intent"],
            "supporting_metrics": copilot.supporting_metrics(result["intent"], result["payload"]),
            "simulation_preview": copilot.simulation_preview(result["intent"], result["payload"]),
        }
