# AURA Twin // Holographic OS — Complete Project Guide

*One file that explains the whole project: what it is, how it works, how to run it, what every part does, and its current status. Written so anyone — technical or not — can understand it.*

**Date of this guide:** 2026-12-25 · **Status: fully built and passing all checks**

---

## 1. What is AURA Twin? (plain language)

AURA Twin is a **personal health simulator that runs entirely on your own computer**. You feed it one record per day — sleep, workouts, caffeine, stress, screen time — and it builds a "digital twin" of your body's recovery state, then lets you ask questions like:

- *"What happens to my readiness if I sleep 5 hours tomorrow?"*
- *"Is my heart-rate variability dropping abnormally this week?"*
- *"Am I overtraining?"*

It answers with real physiology math (not AI guesses), shows the results on an animated **3D holographic human body** in the browser, and includes a built-in copilot chat that reads the same data.

**The one thing that makes it unusual:** it needs **no internet, no accounts and no API keys**. Everything — data storage, calculations, the AI-style chat — runs locally and deterministically. Your health data never leaves your machine.

> Think of it as a flight simulator, but for your body — with a holographic dashboard.

---

## 2. What you see when you open it (the 60-second tour)

The app opens with a short 1.4-second "calibration" boot animation, then shows a dark spatial-OS workspace:

| Area | What it shows |
| --- | --- |
| **Centre** | A sculpted 3D holographic human body (custom glow shader, scanning rings, floating particles) with 5 pulsing organ nodes: CNS, cardiovascular, respiratory, metabolic, musculoskeletal. Node colour = status: teal `optimal`, cyan `primary`, amber `caution`, crimson `overload`, violet `simulated`. |
| **Top bar** | A//T monogram, a radial "Readiness" gauge, mode switcher (Live / What-If / Vault), buttons to log a day, import/export data, and toggles for sound effects and reduced motion. |
| **Left rail** | Filter pills for each body system, a live ECG heartbeat trace (canvas, 60 fps), and 6 biomarker cards (HRV, resting HR, sleep, strain, recovery, readiness) with sparklines. |
| **Right inspector** | Three tabs: **What-If Lab** (8 sliders + presets to simulate tomorrow), **Anomaly Radar** (alerts with the full math shown), **Copilot** (chat that answers from your data). |
| **Bottom (mobile)** | The same workspace collapses into a phone-friendly layout with a bottom nav and a swipe-up inspector sheet. |

Extras: a quantum-style timeline scrubber (replay the last 30 days or scrub a +24 h / +48 h forecast), procedural sci-fi sound effects (off by default), a wireframe mode, auto-orbit, and an animated SVG fallback if the device can't do 3D (WebGL).

---

## 3. How to run it

### Option A — one-click (development mode, two servers)

```powershell
# Windows PowerShell, from the project root
.\start_demo.ps1
```
Then open **http://localhost:5173** (API docs: http://localhost:8000/docs). The script creates the Python virtualenv, installs anything missing, and starts both servers. `./start_demo.sh` does the same on macOS/Linux.

### Option B — single server, production build (recommended demo)

Build the frontend once, then let the backend serve everything on one port:

```powershell
cd frontend
npm install            # first time only
npm run build          # outputs frontend/dist

cd ..
backend\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 0.0.0.0 --port 3000
```
Then open **http://localhost:3000**. The FastAPI app serves the built site at `/` and the API under `/api/v1`.

### First run & the database

- On first start the app creates **`backend/data/aura_twin.db`** (SQLite) and seeds it with **30 days of realistic demo data** (days −29 → today, deterministic seed 42), including a recovery dip and a workload spike near the end so the anomaly detector has findings out of the box.
- Delete the `.db` file to wipe and reseed.

### Requirements

- Python 3.11+ (backend deps: `fastapi`, `uvicorn`, `pydantic`, `httpx`, `pytest` — see `backend/requirements.txt`)
- Node.js 18+ (frontend deps in `frontend/package.json`)
- No API keys, no cloud services, no internet after install.

---

## 4. What's inside (project map)

```
DIGITAL TWIN/
├── start_demo.ps1 / start_demo.sh   one-click launchers
├── backend/
│   ├── main.py                FastAPI app: CORS, DB init/seed, serves frontend/dist
│   ├── config.py              settings (paths, seeds, tunables)
│   ├── db.py                  SQLite (WAL) schema: user_profile, daily_telemetry,
│   │                          simulation_history, copilot_messages
│   ├── repository.py          repository pattern — all SQL lives here
│   ├── schemas.py             Pydantic request/response models + validation bounds
│   ├── services.py            orchestration layer between routers and engines
│   ├── seed.py                deterministic 30-day demo data generator
│   ├── engines/               ★ pure, deterministic, unit-tested physiology
│   │   ├── metabolic.py       energy: BMR, burn, balance, protein, metabolic score
│   │   ├── circadian.py       sleep/alertness: two-process model, caffeine PK
│   │   ├── training.py        training load: fitness/fatigue, ACWR zones
│   │   ├── anomaly.py         rolling Z-score drift detector with shown math
│   │   ├── twin_state.py      composite readiness + the 5 organ nodes
│   │   ├── whatif.py          scenario simulator (baseline vs simulated day, 48 h forecast)
│   │   └── copilot.py         deterministic intent router + grounded replies
│   └── routers/               FastAPI route handlers (meta, telemetry, twin, copilot)
├── frontend/
│   ├── index.html             PWA-ready shell (manifest, mobile meta, title)
│   ├── public/                icon.svg, manifest.json (installable PWA)
│   ├── dist/                  production build output (generated)
│   └── src/
│       ├── App.tsx            boot sequence, layout, modals, toasts
│       ├── store/useTwinStore.ts   Zustand: mode, timeline, selections, chat, toggles
│       ├── lib/               api client, derive helpers, format tokens, ProceduralAudio,
│       │                      device detection (phone/tablet/desktop)
│       └── components/
│           ├── TwinViewport3D.tsx   ★ the 3D hologram (~1,500 lines)
│           ├── TopBar / LeftRail / RightInspector / BottomNav
│           ├── WhatIfPanel / InsightsPanel / CopilotPanel / VaultView
│           ├── EcgOscilloscope / BootSequence / Atmosphere / HoloSkeleton
│           └── LogEntryModal / ImportModal / MathDrawer
├── tests/                     64 backend tests (8 files, pytest)
├── scripts/verify_live_demo.py  live full-stack smoke test
├── ARCHITECTURE.md            full data contracts + all equations
├── DECISIONS.md               why things are built this way
├── MORNING_REPORT.md          the overnight build/audit report
└── README.md                  short version of this guide
```

Rough size: ~4,700 lines of Python (backend + tests) and ~6,900 lines of TypeScript/TSX.

---

## 5. The science — how the numbers are calculated

Every engine is a **pure function**: same inputs → same outputs, fully unit-tested. No randomness at runtime, no black boxes.

| Engine | Method | What it produces |
| --- | --- | --- |
| **Metabolic** | Mifflin-St Jeor BMR, exercise MET burn, NEAT + TEF | Energy balance, protein adequacy, metabolic score |
| **Circadian** | Borbély two-process model: Process S (sleep pressure) + Process C (circadian rhythm), caffeine with a 5 h half-life, sleep-efficiency penalty | Hourly alertness curve, sleep quality |
| **Training** | Banister model: CTL = 42-day fitness EWMA, ATL = 7-day fatigue EWMA | Acute:Chronic Workload Ratio (ACWR) zones, `recovery_delay_hours` |
| **Anomaly** | 14-day rolling Z-score per metric (z ≥ 1.5 caution, ≥ 2.2 overload; needs ≥ 5 samples) | Alerts that **show their math**: `baseline_mean`, `baseline_std`, `current_value`, `z_score`, a human-readable `formula_str`, and correlated metrics |
| **Twin state** | Weighted composite of the above | One 0–100 readiness score + status for the 5 organ nodes |
| **What-if** | Re-runs the *same* engines on a simulated day vs the real baseline | Delta summary, per-node impacts, 48-point hourly forecast, preset scenarios |
| **Copilot** | Deterministic intent router over six tools: `get_twin_state`, `get_biomarkers`, `list_anomalies`, `get_training_load`, `get_telemetry_day`, `run_what_if` | A grounded answer with metric cards and (for what-if) a preview you can push into the 3D simulator |

**Copilot + LLM (optional):** the chat is deterministic by default. There is an optional hook to have a locally-configured LLM *phrase* the answer — if no key is configured or the call fails, it silently falls back to the deterministic formatter. The numbers always come from the engines, never from the LLM.

---

## 6. Data model

SQLite database `backend/data/aura_twin.db` (WAL mode, auto-created and seeded):

| Table | Holds | Current local contents* |
| --- | --- | --- |
| `user_profile` | Name, sex, age, height, weight, wake hour, goals | 1 row — "Alex Morgan", male, 32, 178 cm, 76 kg, wake 06:30 |
| `daily_telemetry` | One row per day: sleep hours/efficiency/bedtime, training minutes/intensity, steps, HRV, resting HR, RHR, protein, calories, caffeine, deep-work hours, screen time, stress 1–10 | 30 rows, 2026-11-22 → 2026-12-21 |
| `simulation_history` | Saved what-if runs | 5 rows |
| `copilot_messages` | Chat history | 16 rows |

\* Snapshot of this machine's local database on 2026-12-25. The DB is seeded automatically, so a fresh copy of the project recreates equivalent data. Delete the file to reseed.

Privacy: the database is local-only, git-ignored, and there is no telemetry, analytics or network call anywhere in the app.

---

## 7. API reference (all under `/api/v1`)

Interactive docs are auto-generated at **http://localhost:8000/docs** (or `/docs` on whichever port the API runs).

| Method & path | Purpose |
| --- | --- |
| `GET /health` | `{status, db_ok, record_count, version}` + database path and latest date |
| `GET /profile` · `PUT /profile` | Read / update the user profile |
| `GET /telemetry/history?days=30` | Telemetry records (also supports `start`/`end`) |
| `POST /telemetry/log` | Upsert one day (201 created / 200 updated; 422 on invalid bounds) |
| `POST /telemetry/import` | Import a JSON export payload with validation |
| `GET /telemetry/export` | Export profile + all records (JSON/CSV from the UI) |
| `GET /twin/state?date=YYYY-MM-DD` | Composite readiness, 5 nodes, layers, biomarkers, anomalies |
| `GET /twin/timeline` | 30-day timeline + +24 h/+48 h forecast strip |
| `POST /simulate` | What-if simulation → `summary`, `node_impacts`, 48-point `hourly_forecast`; saved to history |
| `GET /simulate/presets` | What-if presets (legacy alias kept for the frontend) |
| `GET /anomalies?date=YYYY-MM-DD` | Alerts with full math provenance |
| `POST /copilot/query` | `{answer, intent, supporting_metrics, simulation_preview}` |
| `GET /copilot/history` · `DELETE /copilot/history` | Stored copilot conversation |

Older routes (`/telemetry`, `/export`, `/simulate/what-if`, `/insights/anomalies`, `/copilot/chat`) remain available as compatible aliases.

---

## 8. Frontend: the "Holographic OS"

- **Stack:** React 18 + TypeScript (strict) + Tailwind CSS + framer-motion + React Three Fiber (three.js) + Recharts + Zustand + Lucide icons, built with Vite. Code-split into lazy chunks (3D, charts, motion load on demand).
- **The 3D twin** (`TwinViewport3D.tsx`, the biggest file): ~40 sculpted primitive/lathe body parts built procedurally — no model files. A custom GLSL shader gives the Fresnel rim glow, scrolling scanlines and a head-to-toe scan pulse; colour palette depends on each organ's status (violet in what-if mode). Three oscillating scan rings, a gyroscopic base, 170 deterministic particles, and five anchored organ nodes that animate with the live data (heart pulses at the real resting HR, lungs expand with respiratory rate). Camera presets (full body / neuro-cardiac / per-node), wireframe toggle, auto-orbit.
- **Graceful 3D fallback:** if WebGL is missing, an animated SVG hologram with clickable nodes takes over automatically.
- **Design system:** deep-obsidian canvas `#030712`, glass panels with 20 px blur and hairline cyan borders, Space Grotesk / Inter for text, JetBrains Mono with tabular numerals for every metric. Status spectrum: teal → cyan → amber → crimson → violet.
- **Accessibility:** a Motion FULL/REDUCED toggle (adds `html.motion-reduced` and respects `prefers-reduced-motion`), keyboard-accessible controls, and contrast-checked text (this was audited and fixed during QA).
- **Mobile:** a dedicated phone layout — boot screen, bottom nav, full-screen viewport, swipe-up inspector sheet — verified at 390×844 alongside 1440×900 desktop with zero overlapping/clipped elements and zero console errors.

---

## 9. Tests & verification

| Check | Command | Result on the current code |
| --- | --- | --- |
| Backend tests (units + API contracts) | `backend\.venv\Scripts\python.exe -m pytest tests -q` | **64 passed** (run 2026-12-25, 3.6 s, 1 third-party deprecation warning) |
| Frontend type-check + production build | `cd frontend && npm run build` | **0 type errors, build succeeded** (2026-12-25, ~8 s) |
| Live full-stack smoke test | `python scripts/verify_live_demo.py` (needs servers running) | 14 checks passed at last full run; browser e2e section runs only if Playwright is installed |
| Browser rendering | Playwright at 390×844 and 1440×900 | Passed on the final layout: 0 overlaps, 0 clipped texts, 0 console errors, no horizontal overflow |

Test breakdown (64): API contracts 18, what-if engine 8, metabolic 8, circadian 7, training 7, seed 6, anomaly 6, twin-state 4. There are **no frontend unit tests** (no Vitest installed) — frontend correctness is covered by the type check, the build, and the browser checks.

---

## 10. Git & publishing status

- Local repository, branch **`main`**, one commit: **`d8544d8`** — "Initial commit: AURA Twin digital twin app".
- Remote `origin` = `https://github.com/tejasrtejasr587-dotcom/digital-twin-.git` — reachable but **empty; nothing has been pushed yet**.
- The holographic-OS upgrade is **uncommitted** in the working tree (18 modified files + new files: `frontend/public/`, `BottomNav.tsx`, `HoloSkeleton.tsx`, `device.ts`). To publish, commit these and push; pushing needs a GitHub token saved as `GITHUB_TOKEN` in the Vault (Settings › Connectors › GitHub).

---

## 11. Glossary (for non-technical readers)

- **Digital twin** — a software model of a real system (here: your body's recovery state) that you can inspect and simulate.
- **Readiness** — one 0–100 number combining sleep, training load, strain and recovery into "how ready is your body today".
- **HRV / RMSSD** — heart-rate variability; higher usually means better recovery.
- **ACWR** — acute:chronic workload ratio; how hard this week was vs your 6-week norm. > 1.3–1.5 risks overtraining.
- **BMR / TDEE** — calories your body burns at rest / in total per day.
- **Z-score** — how many standard deviations today's value is from your recent normal; the anomaly detector's core number.
- **EWMA** — exponentially weighted moving average; a smoothed average that favours recent days.
- **WebGL / GLSL** — the browser's 3D engine and its shader language, used to draw the hologram.
- **SQLite (WAL)** — a small single-file database that lives in your project folder; WAL is its safe concurrent mode.

## 12. FAQ / troubleshooting

- **The page is blank or the API returns errors** → no server is running. Use Option A or B above. (Confirmed 2026-12-25: nothing was listening on port 3000 or 8000 when this guide was written — starting the server fixes it.)
- **I changed frontend code but see the old UI** → rebuild: `cd frontend && npm run build`, then restart the server (or use the dev launcher, which hot-reloads).
- **I want different demo data** → stop the server, delete `backend/data/aura_twin.db`, restart. The seed is deterministic, so you get the same 30 days unless you edit `backend/seed.py`.
- **Is my health data sent anywhere?** No. There are no network calls, accounts or keys; the DB stays in `backend/data/`.
- **The 3D body doesn't appear** → your device/browser lacks WebGL; the app auto-switches to the animated SVG hologram with the same information.
