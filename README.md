# AURA Twin // Holographic OS — Local-First Human Physiology Digital Twin

AURA Twin pairs an animated 3D **holographic** anatomical twin (custom GLSL Fresnel shader, scan
rings, five live organ nodes) with a local SQLite biometric vault, deterministic physiology engines,
a what-if simulator, rolling Z-score anomaly detection and a grounded copilot that runs fully
offline (no API keys required). Deep-obsidian spatial-OS aesthetic, framer-motion choreography, a
live ECG oscilloscope, procedural Web-Audio sci-fi SFX (muted by default) and a Motion
FULL/REDUCED accessibility toggle.

## Quick start

One line (creates `backend/.venv`, installs anything missing, starts both servers, prints the URL):

```powershell
# Windows PowerShell
.\start_demo.ps1
```

```bash
# macOS / Linux
./start_demo.sh
```

Then open **http://localhost:5173** (API docs at http://localhost:8000/docs).

### Manual run

```bash
# Backend (from the repo root)
python -m venv backend/.venv
backend/.venv/Scripts/python -m pip install -r backend/requirements.txt   # Unix: backend/.venv/bin/python
backend/.venv/Scripts/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000

# Frontend (second terminal)
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --strictPort     # http://localhost:5173
```

The SQLite database at `backend/data/aura_twin.db` is created and seeded with 30 days
(Day −29 → Today, seed 42) on first start. It includes a recovery dip and workload spike in the
last days so anomaly detection has findings out of the box. Delete the file to reseed.

## Architecture

- `backend/engines/` — pure, deterministic, unit-tested physiology:
  - `metabolic.py` — Mifflin-St Jeor BMR, exercise MET burn, NEAT/TEF, energy balance, protein adequacy, metabolic score.
  - `circadian.py` — Borbély two-process sleep/alertness model (Process S, Process C, caffeine PK t½ = 5 h, sleep-efficiency penalty).
  - `training.py` — Banister CTL (42-day EWMA) / ATL (7-day EWMA), ACWR zones, `recovery_delay_hours`.
  - `anomaly.py` — 14-day rolling Z-score drift detector with math provenance (`baseline_mean`, `baseline_std`, `current_value`, `z_score`, `formula_str`, `correlates`).
  - `twin_state.py` — composite readiness and 5 anatomical nodes (`cns`, `cardiovascular`, `respiratory`, `metabolic`, `musculoskeletal`).
  - `whatif.py` — scenario orchestrator (baseline vs simulated day through the same engines, 48 h forecast, presets).
  - `copilot.py` — deterministic intent router + grounded reply formatter.
- `backend/db.py` / `repository.py` / `seed.py` — SQLite (WAL) schema: `user_profile`, `daily_telemetry`, `simulation_history`, `copilot_messages`; repository pattern; deterministic 30-day seed.
- `backend/routers/` — FastAPI routers (`meta`, `telemetry`, `twin`, `copilot`); `backend/main.py` builds the app, enables CORS, initialises/seeds the DB and serves `frontend/dist` when built.
- `frontend/src/` — React 18 + TypeScript (strict) + Tailwind + framer-motion + React Three Fiber + Recharts + Zustand + Lucide. Three-pane spatial workspace: TopBar (monogram, radial-gauge readiness pill, plasma mode switcher, SFX/Motion toggles), LeftRail (system filter pills, live ECG oscilloscope, 6 animated biomarker cards), TwinViewport3D (sculpted holographic twin with GLSL Fresnel shader, scan rings, gyroscopic base, 5 animated nodes, quantum timeline scrubber, 2D SVG fallback behind an error boundary), RightInspector (What-If Lab, Anomaly Radar, Copilot) and the Telemetry Vault view.

See `ARCHITECTURE.md` for the full data contracts and equations, and `DECISIONS.md` for engineering decisions.

## API (all under `/api/v1`)

| Method & path | Purpose |
| --- | --- |
| `GET /health` | `{status, db_ok, record_count, version}` plus database path and latest date |
| `GET /profile`, `PUT /profile` | Read/update the user profile |
| `GET /telemetry/history?days=30` | Telemetry records (optionally last N days); also supports `start`/`end` |
| `POST /telemetry/log` | Upsert one day (201 created / 200 updated, 422 on invalid bounds) |
| `POST /telemetry/import` | Import JSON export payload with validation |
| `GET /telemetry/export` | Export profile + all records |
| `GET /twin/state?date=YYYY-MM-DD` | Composite readiness, nodes, layers, biomarkers, anomalies |
| `GET /twin/timeline` | 30-day timeline + +24h/+48h forecast strip |
| `POST /simulate` | What-if: returns `summary`, `node_impacts`, 48-point `hourly_forecast` (+ full result); saved to `simulation_history` |
| `GET /anomalies?date=YYYY-MM-DD` | Alerts with full math provenance |
| `POST /copilot/query` | `{answer, intent, supporting_metrics, simulation_preview}` from live SQLite + engines |
| `GET /copilot/history` | Stored copilot conversation |

The frontend uses these contract routes; the only legacy alias it still calls is `GET /simulate/presets`, which has no contract-named equivalent. Other earlier routes (`/telemetry`, `/export`, `/simulate/what-if`, `/insights/anomalies`, `/copilot/chat`) remain available as compatible aliases.

## Checks

```bash
# Backend unit + API tests (64 tests)
backend/.venv/Scripts/python -m pytest -v            # Unix: backend/.venv/bin/python -m pytest -v

# Frontend type-check + production build
cd frontend && npx tsc --noEmit && npm run build

# Live full-stack smoke test (needs both servers running)
python scripts/verify_live_demo.py
```

Notes:
- `framer-motion` and `lucide-react` are installed and used for UI choreography and icons; a Vitest
  runner is not installed, so there are no frontend unit tests.
- The browser e2e block in `scripts/verify_live_demo.py` runs only when Playwright is installed.
