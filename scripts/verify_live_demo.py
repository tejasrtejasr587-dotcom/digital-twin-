"""Live full-stack smoke test for AURA Twin.

Probes the running FastAPI backend (default http://127.0.0.1:8000) and Vite frontend
(default http://127.0.0.1:5173), asserting every public API contract and that the
frontend serves a clean page. If Playwright is importable it also drives the real UI.

Usage: python scripts/verify_live_demo.py [--api URL] [--frontend URL] [--no-browser]
Exit code 0 means every check passed.
"""
from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.request
from typing import Any


class CheckFailure(AssertionError):
    pass


def _request(method: str, url: str, payload: dict[str, Any] | None = None, timeout: float = 20.0) -> tuple[int, str]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    request = urllib.request.Request(url, data=data, method=method)
    if data is not None:
        request.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, response.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode("utf-8", errors="replace")


def get_json(url: str) -> Any:
    status, text = _request("GET", url)
    if status != 200:
        raise CheckFailure(f"GET {url} -> HTTP {status}: {text[:200]}")
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        raise CheckFailure(f"GET {url} returned non-JSON: {exc}") from exc


def post_json(url: str, payload: dict[str, Any]) -> tuple[int, Any]:
    status, text = _request("POST", url, payload)
    try:
        return status, json.loads(text)
    except json.JSONDecodeError:
        return status, text


class Runner:
    def __init__(self) -> None:
        self.passed = 0
        self.failed: list[str] = []

    def check(self, name: str, fn) -> None:
        try:
            fn()
        except Exception as exc:  # noqa: BLE001 - report every failure, keep going
            self.failed.append(f"{name}: {exc}")
            print(f"FAIL  {name}: {exc}")
        else:
            self.passed += 1
            print(f"PASS  {name}")


def verify_backend(api: str, runner: Runner) -> None:
    def health():
        body = get_json(f"{api}/api/v1/health")
        assert body["status"] == "ok", body
        assert body["db_ok"] is True, body
        assert body["record_count"] >= 30, body
        assert body["version"], body

    def profile():
        body = get_json(f"{api}/api/v1/profile")
        for key in ("name", "sex", "age_years", "height_cm", "weight_kg", "wake_hour"):
            assert key in body, f"missing {key}"

    def history():
        records = get_json(f"{api}/api/v1/telemetry/history?days=30")
        assert isinstance(records, list) and len(records) == 30, f"expected 30 records, got {len(records)}"
        assert records[-1]["date"] == get_json(f"{api}/api/v1/health")["today"]

    def export():
        body = get_json(f"{api}/api/v1/telemetry/export")
        assert len(body["records"]) == 30, len(body["records"])
        assert "profile" in body

    def twin_state():
        body = get_json(f"{api}/api/v1/twin/state")
        assert 0 <= body["readiness"]["score"] <= 100, body["readiness"]
        assert set(body["nodes"]) == {"cns", "cardiovascular", "respiratory", "metabolic", "musculoskeletal"}, body["nodes"].keys()
        assert len(body["biomarkers"]) == 6, body["biomarkers"].keys()

    def timeline():
        body = get_json(f"{api}/api/v1/twin/timeline")
        days = body["days"]
        assert len(days) == 30, len(days)
        assert days[-1]["label"] == "Today"

    def presets():
        body = get_json(f"{api}/api/v1/simulate/presets")
        names = [preset["name"] for preset in body["presets"]]
        assert names == ["Balanced Recovery", "All-Nighter Crunch", "High-Intensity Race Prep", "Late Caffeine + Deficit"], names

    def anomalies():
        body = get_json(f"{api}/api/v1/anomalies")
        assert body["alerts"], "expected at least one detected anomaly in the seeded window"
        alert = body["alerts"][0]
        for field in ("baseline_mean", "baseline_std", "current_value", "z_score", "formula_str", "correlates"):
            assert field in alert, f"missing provenance field {field}"

    def simulate():
        status, body = post_json(
            f"{api}/api/v1/simulate",
            {"params": {"sleep_hours": 5.0, "caffeine_mg": 200, "caffeine_time_hour": 17.0, "workout_met": 9.0, "workout_minutes": 60, "mental_stress_delta": 2.0}},
        )
        assert status == 200, f"HTTP {status}: {str(body)[:200]}"
        assert {"summary", "node_impacts", "hourly_forecast"} <= set(body), body.keys()
        assert len(body["hourly_forecast"]) == 48, len(body["hourly_forecast"])
        assert len(body["node_impacts"]) == 5, len(body["node_impacts"])
        summary = body["summary"]
        assert isinstance(summary["readiness_delta"], (int, float)), summary
        assert summary["projected_acwr"] == body["simulated"]["acwr"], summary
        assert summary["recovery_delay_hours"] == body["simulated"]["recovery_delay_hours"], summary

    def simulate_validation():
        status, _ = post_json(f"{api}/api/v1/simulate", {"params": {"sleep_hours": 99}})
        assert status == 422, f"expected 422, got {status}"
        status, _ = post_json(f"{api}/api/v1/telemetry/log", {"date": "2027-01-01", "sleep": {"duration_hours": -3}})
        assert status == 422, f"expected 422 for invalid telemetry, got {status}"

    def copilot():
        status, body = post_json(f"{api}/api/v1/copilot/query", {"message": "Why did my recovery dip recently?"})
        assert status == 200, status
        assert body["answer"] and body["intent"], body
        assert isinstance(body["supporting_metrics"], list) and body["supporting_metrics"], body["supporting_metrics"]
        status, sim = post_json(f"{api}/api/v1/copilot/query", {"message": "Simulate 5h sleep and 200mg caffeine at 5 PM"})
        assert status == 200, status
        assert sim["intent"] == "run_what_if", sim["intent"]
        assert sim["simulation_preview"] is not None, sim

    def copilot_history():
        body = get_json(f"{api}/api/v1/copilot/history")
        assert body, "expected copilot history after the query checks"

    for name, fn in [
        ("backend health", health),
        ("backend profile", profile),
        ("backend telemetry history?days=30", history),
        ("backend telemetry export", export),
        ("backend twin state", twin_state),
        ("backend twin timeline", timeline),
        ("backend what-if presets", presets),
        ("backend anomalies provenance", anomalies),
        ("backend simulate contract", simulate),
        ("backend validation rejects bad payloads (422)", simulate_validation),
        ("backend copilot query contract", copilot),
        ("backend copilot history", copilot_history),
    ]:
        runner.check(name, fn)


def verify_frontend(frontend: str, runner: Runner) -> None:
    def serves():
        status, html = _request("GET", f"{frontend}/")
        assert status == 200, f"HTTP {status}"
        assert '<div id="root">' in html, "root mount missing"
        assert "/@vite/client" in html or "<script" in html, "no script tags in index.html"
        assert "vite-error-overlay" not in html, "Vite error overlay present"

    def api_proxy():
        status, text = _request("GET", f"{frontend}/api/v1/health")
        assert status == 200, f"frontend proxy /api -> HTTP {status}"
        body = json.loads(text)
        assert body["db_ok"] is True, body

    runner.check("frontend serves index.html", serves)
    runner.check("frontend proxies /api to backend", api_proxy)


def verify_browser(frontend: str, runner: Runner) -> None:
    try:
        from playwright.sync_api import sync_playwright  # type: ignore
    except Exception:  # noqa: BLE001
        print("SKIP  browser e2e: Playwright is not installed (pip install playwright && playwright install chromium)")
        return

    def run_pw():
        console_errors: list[str] = []
        page_errors: list[str] = []
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            page = browser.new_page(viewport={"width": 1280, "height": 900})
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda err: page_errors.append(str(err)))
            page.goto(frontend, wait_until="networkidle")
            page.wait_for_selector("canvas, svg[aria-label*='2D anatomical']", timeout=15000)
            assert page.get_by_text("AURA Twin").first.is_visible()
            page.get_by_role("button", name="What-If Lab").click()
            page.get_by_role("button", name="All-Nighter Crunch").click()
            page.wait_for_timeout(800)
            page.get_by_role("button", name="Insights").click()
            page.get_by_role("button", name="Copilot").click()
            page.get_by_role("button", name="Telemetry Vault").click()
            browser.close()
        assert not page_errors, f"uncaught page errors: {page_errors}"
        assert not console_errors, f"console errors: {console_errors}"

    runner.check("browser e2e (headless, if Playwright present)", run_pw)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--api", default="http://127.0.0.1:8000")
    parser.add_argument("--frontend", default="http://127.0.0.1:5173")
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    api = args.api.rstrip("/")
    frontend = args.frontend.rstrip("/")

    runner = Runner()
    verify_backend(api, runner)
    verify_frontend(frontend, runner)
    if not args.no_browser:
        verify_browser(frontend, runner)

    print(f"\n{runner.passed} checks passed, {len(runner.failed)} failed")
    if runner.failed:
        for failure in runner.failed:
            print(f"  - {failure}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
