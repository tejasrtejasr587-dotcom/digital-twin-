from __future__ import annotations

from tests.conftest import FIXED_TODAY, make_record

API = "/api/v1"
TODAY = FIXED_TODAY.isoformat()

DAY_KEYS = {"date", "biometrics", "sleep", "activity", "nutrition", "cognitive"}


def test_health(client):
    response = client.get(f"{API}/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["records"] == 30
    assert body["today"] == TODAY


def test_history_is_ascending_and_has_exact_shape(client):
    response = client.get(f"{API}/telemetry/history")
    assert response.status_code == 200
    records = response.json()
    assert len(records) == 30
    dates = [record["date"] for record in records]
    assert dates == sorted(dates)
    assert dates[-1] == TODAY
    for record in records:
        assert set(record) == DAY_KEYS
        assert record["activity"]["training_load_au"] is not None
    ranged = client.get(f"{API}/telemetry/history", params={"start": dates[-3], "end": TODAY}).json()
    assert [record["date"] for record in ranged] == dates[-3:]


def test_get_single_day_and_404(client):
    response = client.get(f"{API}/telemetry/{TODAY}")
    assert response.status_code == 200
    assert response.json()["date"] == TODAY
    missing = client.get(f"{API}/telemetry/1999-01-01")
    assert missing.status_code == 404


def test_post_upsert_create_update_and_persistence(client):
    new_date = "2027-01-05"
    record = make_record(new_date, activity={"workout_minutes": 40, "workout_met": 6.5, "training_load_au": None})
    created = client.post(f"{API}/telemetry", json=record)
    assert created.status_code == 201
    assert created.json()["activity"]["training_load_au"] == 260.0  # 40 * 6.5 computed server-side

    record["sleep"]["duration_hours"] = 8.4
    updated = client.post(f"{API}/telemetry", json=record)
    assert updated.status_code == 200

    read_back = client.get(f"{API}/telemetry/{new_date}")
    assert read_back.status_code == 200
    assert read_back.json()["sleep"]["duration_hours"] == 8.4
    assert len(client.get(f"{API}/telemetry/history").json()) == 31

    # Out-of-bounds and unknown keys are rejected
    bad = make_record("2027-01-06", biometrics={"resting_hr_bpm": 10})
    assert client.post(f"{API}/telemetry", json=bad).status_code == 422
    extra = make_record("2027-01-06")
    extra["unexpected"] = True
    assert client.post(f"{API}/telemetry", json=extra).status_code == 422
    assert client.get(f"{API}/telemetry/2027-01-06").status_code == 404


def test_import_is_atomic(client):
    good = make_record("2027-02-01")
    bad = make_record("2027-02-02", sleep={"efficiency_pct": 10.0})
    response = client.post(f"{API}/telemetry/import", json={"records": [good, bad]})
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert detail["errors"][0]["index"] == 1
    assert client.get(f"{API}/telemetry/2027-02-01").status_code == 404

    ok = client.post(f"{API}/telemetry/import", json=[good, make_record("2027-02-02")])
    assert ok.status_code == 200
    assert ok.json() == {"imported": 2, "dates": ["2027-02-01", "2027-02-02"]}


def test_twin_state_contract(client):
    response = client.get(f"{API}/twin/state")
    assert response.status_code == 200
    state = response.json()
    assert state["date"] == TODAY and state["is_latest"] is True
    assert set(state["readiness"]) == {"score", "status", "label"}
    assert 0.0 <= state["readiness"]["score"] <= 100.0
    assert state["readiness"]["label"] in {"Optimal", "Caution", "Overload"}
    assert set(state["nodes"]) == {"cns", "cardiovascular", "respiratory", "metabolic", "musculoskeletal"}
    assert set(state["layers"]) == {"cardiovascular", "cns", "metabolic", "musculoskeletal", "circadian"}
    assert set(state["biomarkers"]) == {
        "resting_hr",
        "hrv",
        "sleep_efficiency",
        "energy_balance",
        "acwr",
        "cognitive_load",
    }
    for bio in state["biomarkers"].values():
        for key in ("key", "label", "value", "unit", "baseline_14d", "delta_vs_14d", "spark", "higher_is_better", "status", "node", "precision"):
            assert key in bio
        assert len(bio["spark"]) <= 14
    # Seeded strain drift surfaces today
    assert len(state["anomalies"]) >= 1
    metric_names = {alert["metric"] for alert in state["anomalies"]}
    assert "resting_hr_bpm" in metric_names
    assert state["profile"]["name"] == "Alex Morgan"

    historic = client.get(f"{API}/twin/state", params={"date": "2026-12-10"}).json()
    assert historic["date"] == "2026-12-10" and historic["is_latest"] is False
    assert client.get(f"{API}/twin/state", params={"date": "1999-01-01"}).status_code == 404


def test_timeline_contract(client):
    response = client.get(f"{API}/twin/timeline")
    assert response.status_code == 200
    timeline = response.json()
    assert timeline["today"] == TODAY
    assert timeline["range"]["days"] == 30
    assert len(timeline["days"]) == 30
    assert timeline["days"][0]["label"] == "Day −29"
    assert timeline["days"][-1]["label"] == "Today"
    assert [day["day_offset"] for day in timeline["days"]] == list(range(-29, 1))
    for day in timeline["days"]:
        assert set(day["nodes"]) == {"cns", "cardiovascular", "respiratory", "metabolic", "musculoskeletal"}
    assert len(timeline["forecast"]) == 72
    assert [point["hour_offset"] for point in timeline["forecast"]] == list(range(1, 73))
    first, last = timeline["forecast"][0], timeline["forecast"][-1]
    for key in ("ts", "hour_offset", "label", "clock_hour", "alertness", "process_s", "caffeine_mg_remaining", "readiness", "status", "nodes"):
        assert key in first
    assert first["ts"].startswith("2026-12-21T01:00")
    assert last["ts"].startswith("2026-12-24T00:00")
    assert all(0.0 <= point["alertness"] <= 100.0 for point in timeline["forecast"])
    assert all(0.0 <= point["readiness"]["score"] <= 100.0 for point in timeline["forecast"])


def test_anomalies_endpoint(client):
    response = client.get(f"{API}/insights/anomalies")
    assert response.status_code == 200
    body = response.json()
    assert body["date"] == TODAY
    assert len(body["checked"]) == 3
    assert body["alerts"]
    assert body["summary"]


def test_presets_and_what_if(client):
    presets = client.get(f"{API}/simulate/presets").json()["presets"]
    assert [preset["id"] for preset in presets] == [
        "balanced_recovery",
        "all_nighter_crunch",
        "high_intensity_race_prep",
        "late_caffeine_deficit",
    ]
    assert [preset["name"] for preset in presets] == [
        "Balanced Recovery",
        "All-Nighter Crunch",
        "High-Intensity Race Prep",
        "Late Caffeine + Deficit",
    ]
    for preset in presets:
        assert preset["name"] and preset["description"] and preset["params"]["horizon_hours"] == 48

    response = client.post(f"{API}/simulate/what-if", json={"params": presets[0]["params"]})
    assert response.status_code == 200
    body = response.json()
    assert body["date"] == TODAY
    assert set(body) == {"date", "params", "baseline", "simulated", "deltas", "series"}
    for side_key in "baseline", "simulated":
        side = body[side_key]
        for key in (
            "sleep_hours",
            "sleep_efficiency_pct",
            "bedtime_hour",
            "caffeine_mg",
            "caffeine_time_hour",
            "workout_intensity",
            "workout_minutes",
            "workout_met",
            "training_load_au",
            "caloric_delta_kcal",
            "calories_in",
            "work_stress_load",
            "caffeine_at_bedtime_mg",
            "caffeine_sleep_penalty_pp",
            "tdee_kcal",
            "energy_balance_kcal",
            "ctl",
            "atl",
            "acwr",
            "readiness",
            "nodes",
            "alertness",
        ):
            assert key in side, key
        assert set(side["alertness"]) == {"mean", "peak", "trough", "peak_hour_offset"}
    assert len(body["series"]) == 49
    assert set(body["series"][0]) >= {"hour_offset", "clock_hour", "label", "baseline_alertness", "simulated_alertness"}
    assert body["simulated"]["sleep_hours"] == presets[0]["params"]["sleep_hours"]
    assert body["deltas"]["sleep_hours"] == round(presets[0]["params"]["sleep_hours"] - body["baseline"]["sleep_hours"], 2)
    # Invalid params rejected
    assert client.post(f"{API}/simulate/what-if", json={"params": {"sleep_hours": 30}}).status_code == 422
    assert client.post(f"{API}/simulate/what-if", json={"date": "1999-01-01", "params": {}}).status_code == 404


def test_what_if_no_change_has_zero_deltas(client):
    body = client.post(f"{API}/simulate/what-if", json={"params": {}}).json()
    numeric = [value for key, value in body["deltas"].items() if isinstance(value, (int, float))]
    assert all(value == 0.0 for value in numeric)
    assert body["deltas"]["readiness"]["score"] == 0.0


def test_copilot_chat_persists_and_routes(client):
    response = client.post(f"{API}/copilot/chat", json={"message": "Show my anomalies for today"})
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"reply", "tool_calls", "suggestions"}
    assert body["tool_calls"][0]["tool"] == "list_anomalies"
    assert body["tool_calls"][0]["summary"] in body["reply"]
    assert body["suggestions"]

    what_if = client.post(f"{API}/copilot/chat", json={"message": "What if I sleep 6 hours and take 300 mg caffeine at 9 pm?"}).json()
    call = what_if["tool_calls"][0]
    assert call["tool"] == "run_what_if"
    assert call["arguments"]["sleep_hours"] == 6.0
    assert call["arguments"]["caffeine_mg"] == 300.0
    assert call["arguments"]["caffeine_time_hour"] == 21.0

    training_chat = client.post(f"{API}/copilot/chat", json={"message": "How is my training load trending?"}).json()
    assert training_chat["tool_calls"][0]["tool"] == "get_training_load"
    biomarkers_chat = client.post(f"{API}/copilot/chat", json={"message": "What is my HRV today?"}).json()
    assert biomarkers_chat["tool_calls"][0]["tool"] == "get_biomarkers"
    state_chat = client.post(f"{API}/copilot/chat", json={"message": "How am I doing today?"}).json()
    assert state_chat["tool_calls"][0]["tool"] == "get_twin_state"
    day_chat = client.post(f"{API}/copilot/chat", json={"message": "Show me 2026-12-10"}).json()
    assert day_chat["tool_calls"][0]["tool"] == "get_telemetry_day"
    assert day_chat["tool_calls"][0]["arguments"] == {"date": "2026-12-10"}

    history = client.get(f"{API}/copilot/history").json()["messages"]
    assert len(history) == 12  # 6 exchanges persisted
    assert history[0]["role"] == "user" and history[1]["role"] == "assistant"
    assert history[1]["tool_calls"][0]["tool"] == "list_anomalies"
    cleared = client.delete(f"{API}/copilot/history").json()
    assert cleared == {"cleared": True}
    assert client.get(f"{API}/copilot/history").json()["messages"] == []
    assert client.post(f"{API}/copilot/chat", json={"message": ""}).status_code == 422


def test_profile_and_export(client):
    profile = client.get(f"{API}/profile").json()
    assert profile["weight_kg"] == 76.0
    updated = client.put(f"{API}/profile", json={"weight_kg": 80.0, "wake_hour": 7.0})
    assert updated.status_code == 200
    assert updated.json()["weight_kg"] == 80.0 and updated.json()["name"] == "Alex Morgan"
    assert client.put(f"{API}/profile", json={"sex": "alien"}).status_code == 422

    export = client.get(f"{API}/export").json()
    assert try_export_shape(export)
    assert export["profile"]["weight_kg"] == 80.0
    assert len(export["records"]) == 30
    # Profile change persists across reads
    assert client.get(f"{API}/profile").json()["wake_hour"] == 7.0


def try_export_shape(export):
    return {"exported_at", "profile", "records"} <= set(export) and set(export["records"][0]) == DAY_KEYS


def test_empty_database_behaviour(empty_client):
    assert empty_client.get(f"{API}/telemetry/history").json() == []
    assert empty_client.get(f"{API}/twin/state").status_code == 404
    assert empty_client.get(f"{API}/twin/timeline").status_code == 404
    assert empty_client.get(f"{API}/health").json()["records"] == 0
    # Creating the first record makes the twin available
    created = empty_client.post(f"{API}/telemetry", json=make_record(TODAY))
    assert created.status_code == 201
    state = empty_client.get(f"{API}/twin/state").json()
    assert state["date"] == TODAY
    assert state["anomalies"] == []  # no baseline yet
    assert all(bio["baseline_14d"] is None for bio in state["biomarkers"].values())


# ---- mission API contract ---------------------------------------------------


def test_contract_health_and_history_days(client):
    health = client.get(f"{API}/health").json()
    assert health["status"] == "ok"
    assert health["db_ok"] is True
    assert health["record_count"] == 30
    assert health["version"]
    week = client.get(f"{API}/telemetry/history", params={"days": 7}).json()
    assert len(week) == 7
    assert week[-1]["date"] == TODAY
    assert client.get(f"{API}/telemetry/history", params={"days": 0}).status_code == 422


def test_contract_telemetry_log_upserts_and_export_includes_it(client):
    new_date = "2027-01-07"
    created = client.post(f"{API}/telemetry/log", json=make_record(new_date))
    assert created.status_code == 201
    assert created.json()["date"] == new_date
    assert client.get(f"{API}/telemetry/{new_date}").status_code == 200
    assert client.get(f"{API}/health").json()["record_count"] == 31
    exported = client.get(f"{API}/telemetry/export")
    assert exported.status_code == 200
    body = exported.json()
    assert len(body["records"]) == 31
    assert any(record["date"] == new_date for record in body["records"])
    invalid = client.post(f"{API}/telemetry/log", json=make_record(new_date, sleep={"duration_hours": -3}))
    assert invalid.status_code == 422


def test_contract_simulate_summary_node_impacts_and_48h_forecast(client):
    response = client.post(
        f"{API}/simulate",
        json={
            "params": {
                "sleep_hours": 5.0,
                "caffeine_mg": 200,
                "caffeine_time_hour": 17.0,
                "workout_met": 9.0,
                "workout_minutes": 60,
                "mental_stress_delta": 2.0,
            }
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert {"summary", "node_impacts", "hourly_forecast"} <= set(body)
    forecast = body["hourly_forecast"]
    assert len(forecast) == 48
    assert [point["hour_offset"] for point in forecast] == [float(hour) for hour in range(1, 49)]
    assert all("baseline_alertness" in point and "simulated_alertness" in point for point in forecast)
    Impacts = {impact["node"] for impact in body["node_impacts"]}
    assert Impacts == {"cns", "cardiovascular", "respiratory", "metabolic", "musculoskeletal"}
    summary = body["summary"]
    assert summary["base_date"] == TODAY
    assert summary["baseline_readiness"] == body["baseline"]["readiness"]["score"]
    assert summary["simulated_readiness"] == body["simulated"]["readiness"]["score"]
    assert summary["readiness_delta"] == body["deltas"]["readiness"]["score"]
    assert summary["projected_acwr"] == body["simulated"]["acwr"]
    assert summary["recovery_delay_hours"] == body["simulated"]["recovery_delay_hours"]
    saved = client.app.state.service.repo.list_simulations()
    assert saved and saved[0]["base_date"] == TODAY
    assert client.post(f"{API}/simulate", json={"params": {"sleep_hours": 99}}).status_code == 422
    assert client.post(f"{API}/simulate", json={"params": {"workout_met": 15}}).status_code == 422


def test_contract_anomalies_expose_math_provenance(client):
    response = client.get(f"{API}/anomalies")
    assert response.status_code == 200
    body = response.json()
    assert body["date"] == TODAY
    assert len(body["alerts"]) >= 2
    alert = body["alerts"][0]
    for field in ("baseline_mean", "baseline_std", "current_value", "z_score", "formula_str", "correlates"):
        assert field in alert
    assert abs(alert["z_score"]) >= 1.5
    assert abs(alert["z_score"] - (alert["current_value"] - alert["baseline_mean"]) / alert["baseline_std"]) < 0.05
    assert isinstance(alert["correlates"], list)


def test_contract_copilot_query_recovery_and_what_if(client):
    recovery = client.post(f"{API}/copilot/query", json={"message": "Why did my recovery dip recently?"})
    assert recovery.status_code == 200
    body = recovery.json()
    assert body["intent"]
    assert body["answer"]
    assert isinstance(body["supporting_metrics"], list) and body["supporting_metrics"]
    assert body["simulation_preview"] is None
    sim = client.post(f"{API}/copilot/query", json={"message": "Simulate 5h sleep and 200mg caffeine at 5 PM"})
    assert sim.status_code == 200
    sim_body = sim.json()
    assert sim_body["intent"] == "run_what_if"
    assert sim_body["answer"]
    preview = sim_body["simulation_preview"]
    assert isinstance(preview["readiness_delta"], (int, float))
    assert preview["projected_acwr"] is not None
    assert isinstance(preview["node_impacts"], dict) and preview["node_impacts"]
    readiness = [metric for metric in sim_body["supporting_metrics"] if metric["key"] == "readiness"]
    assert readiness and isinstance(readiness[0]["delta"], (int, float))
