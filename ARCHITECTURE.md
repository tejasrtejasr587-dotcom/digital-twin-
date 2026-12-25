# AURA Twin — Architecture

**AURA Twin** is a local-first physiological digital twin: a FastAPI + SQLite simulation backend behind a React + Three.js (react-three-fiber) + Recharts clinical web client. A procedural 3D human body is driven in real time by explainable, deterministic physiology engines.

> Note on scope: the source notes were truncated after Example 1 (telemetry day record). The engine formulas and contracts for twin state, what-if simulation, anomalies, presets and copilot below are the project's own definitions and are implemented + tested as written here.

## 1. Folder structure

```
.
├── ARCHITECTURE.md
├── README.md
├── backend/
│   ├── __init__.py
│   ├── config.py            # env-driven settings (AURA_DB_PATH, AURA_SEED, optional LLM hook)
│   ├── db.py                # sqlite3 connection helper, WAL pragma, schema DDL
│   ├── repository.py        # data-access layer (parameterized queries only)
│   ├── schemas.py           # Pydantic v2 contracts (strict DayRecord, profile, what-if, copilot)
│   ├── seed.py              # deterministic 30-day correlated telemetry generator
│   ├── main.py              # create_app(), CORS, router mounting, static frontend serving
│   ├── routers/             # telemetry, twin, simulate, insights, copilot, profile
│   ├── engines/
│   │   ├── metabolic.py     # Mifflin-St Jeor BMR, TDEE, net activity burn, adaptive TDEE
│   │   ├── circadian.py     # Process S / Process C, caffeine PK, alertness curve
│   │   ├── training.py      # Banister CTL/ATL EWMA, ACWR zones
│   │   ├── anomaly.py       # rolling 14-day z-score baseline drift with provenance
│   │   ├── twin_state.py    # composite readiness, 5 node states, layers, biomarkers
│   │   ├── whatif.py        # baseline vs simulated scenario orchestrator + presets
│   │   └── copilot.py       # deterministic tool-calling engine + optional LLM phrasing hook
│   └── data/                # runtime SQLite database (git-ignored)
├── tests/                   # pytest suite (engines, seed, API, copilot)
└── frontend/                # Vite + React 18 + TypeScript + Tailwind + R3F
    └── src/
        ├── components/      # TopBar, LeftRail, CenterViewport, TwinScene, TimelineScrubber, WhatIfTab, InsightsTab, CopilotTab, DataVault, LogEntryModal, ...
        ├── store/           # Zustand store (scrub index, mode, layer, selection, data)
        └── lib/             # typed API client, types, formatters
```

## 2. Data model & storage

SQLite (`backend/data/aura_twin.db`, WAL journal mode, foreign keys on, parameterized queries in `repository.py`). Tables:

```sql
CREATE TABLE user_profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL, sex TEXT NOT NULL CHECK (sex IN ('male','female','other')),
  age_years INTEGER NOT NULL, height_cm REAL NOT NULL, weight_kg REAL NOT NULL,
  wake_hour REAL NOT NULL DEFAULT 7.0,
  updated_at TEXT NOT NULL
);

CREATE TABLE telemetry_days (
  date TEXT PRIMARY KEY,                        -- ISO YYYY-MM-DD
  resting_hr_bpm INTEGER NOT NULL, hrv_rmssd_ms REAL NOT NULL,
  spo2_pct REAL NOT NULL, respiratory_rate_rpm REAL NOT NULL,
  sleep_duration_hours REAL NOT NULL, sleep_efficiency_pct REAL NOT NULL, bedtime_hour REAL NOT NULL,
  steps INTEGER NOT NULL, workout_minutes INTEGER NOT NULL, workout_met REAL NOT NULL,
  training_load_au REAL NOT NULL,
  calories_in REAL NOT NULL, protein_g REAL NOT NULL, hydration_l REAL NOT NULL,
  caffeine_mg REAL NOT NULL, last_caffeine_hour REAL NOT NULL,
  deep_work_hours REAL NOT NULL, screen_time_hours REAL NOT NULL, self_reported_stress_1_10 INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',        -- seed | manual | import
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX idx_telemetry_days_date ON telemetry_days(date);

CREATE TABLE copilot_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content TEXT NOT NULL, tool_calls_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
```

On first startup the database is created and seeded (31 rows: Day −30 … Today) if `telemetry_days` is empty. Seed data is deterministic (`random.Random(20261220)`) and physiologically correlated: prior-day training load and same-night stress/late caffeine raise next-day resting HR and suppress HRV; late caffeine lowers sleep efficiency; the last three days contain a deliberate accumulated-strain drift so anomaly detection has something real to show.

## 3. Physiology engines (all deterministic, pure functions)

### metabolic.py
- BMR (Mifflin-St Jeor): `10·kg + 6.25·cm − 5·age + s`, with `s = +5` (male), `−161` (female), `−78` (other).
- Net activity burn: `(MET − 1) · kg · duration_h / 60…` → `(MET − 1) · kg · (minutes / 60)` (clamped ≥ 0).
- Walking NEAT: `0.0005 · kg · steps` kcal.
- Daily TDEE: `subtotal = BMR + NEAT + EAT`, `TEF = 0.10 · subtotal`, `TDEE = subtotal + TEF`.
- Energy balance: `calories_in − TDEE`.
- Adaptive TDEE: EWMA of daily TDEE estimates with 7-day half-life (`α = 1 − 2^(−1/7)`), used for the 7-day rolling caloric balance trend.

### circadian.py (two-process model + caffeine PK)
- Process S ∈ [0.15, 1.0] (`S_L = 0.15`, `S_U = 1.0`):
  - awake: `S ← S_U − (S_U − S)·exp(−dt / 18.2)`
  - asleep: `S ← S_L + (S − S_L)·exp(−dt / τ)`, `τ = 4.5·85 / clip(efficiency, 60, 100)` (better sleep efficiency clears pressure faster).
  - S at wake-up is initialized from the fixed point of three prior wake/sleep cycles.
- Process C (clock hour `h`, 0–24): `C_raw(h) = cos(2π(h − 14.5)/24) + 0.5·cos(2π(h − 8.5)/12)`, normalized `C_norm = C_raw / 1.5 ∈ [−1, 0.5]` (global minimum 02:30, local minimum 14:30, global maximum 18:30), mapped `C01 = (C_norm + 1)/2`.
- Caffeine PK: remaining `mg(t) = mg · 2^(−Δt/5.0)` (half-life 5.0 h). Alertness mask: `+18 · (mg/200) · 2^(−Δt/5)` points after ingestion.
- Sleep-onset penalty when caffeine is taken < 6 h before bedtime: `residual = mg · 2^(−Δ/5)`, `penalty_pp = min(25, 0.08 · residual)` points of sleep efficiency, bedtime delayed by `min(60, 0.12 · residual)` minutes.
- Alertness: `100 · clip(0.62·C01(h) + 0.38·(1 − S_norm), 0, 1) + caffeine_mask`, clipped to 0–100; `S_norm = (S − 0.15)/0.85`.

### training.py
- `CTL_t = CTL_{t−1} + (load_t − CTL_{t−1})·(1 − e^(−1/42))` (fitness, 42-day)
- `ATL_t = ATL_{t−1} + (load_t − ATL_{t−1})·(1 − e^(−1/7))` (fatigue, 7-day); series initialized at the first day's load.
- `ACWR = ATL / max(CTL, 1.0)`; zones: optimal `0.8 ≤ ACWR ≤ 1.3`, caution `0.5 ≤ ACWR < 0.8` or `1.3 < ACWR ≤ 1.5`, overload `< 0.5` or `> 1.5`.
- `training_load_au = workout_minutes · workout_met` (computed in the telemetry schema when omitted).

### anomaly.py
- For the evaluated day, baseline = the **14 calendar days immediately preceding it** (never including the day itself); needs ≥ 5 samples.
- `μ = mean(window)`, `σ = population std (ddof=0)`, `z = (value − μ) / max(σ, 1e−6)`.
- Metrics: resting HR (bpm), HRV rMSSD (ms), sleep duration (h). `|z| ≥ 1.5` → Caution, `|z| ≥ 2.2` → Overload. Direction (`above`/`below`) carries the physiological interpretation.
- Every flagged alert carries full provenance: value, μ, σ, z, window dates, sample count, thresholds, rendered formula, explanation, reasoning, recommended action.

### twin_state.py
Each day maps to five node scores (0–100; status: ≥ 75 Optimal, ≥ 55 Caution, else Overload):

| Component | Formula |
|---|---|
| Sleep score | `0.55·100·clip(dur/8,0,1) + 0.45·100·clip((eff−60)/35,0,1)` |
| Autonomic score | mean of `clip(50 + 16·z_hrv, 0, 100)` and `clip(50 − 16·z_rhr, 0, 100)` (z = 0 when no 14-day baseline) |
| Load score | 100 inside ACWR [0.8, 1.3]; below: `100 − (0.8−a)/0.8·70`; above: `100 − (a−1.3)/0.3·60`; clipped 0–100 |
| Stress score | `clip(100 − (stress − 1)·8, 0, 100)` |
| Respiratory score | `0.65·100·clip((SpO2−92)/6,0,1) + 0.35·clip(100 − 20·max(0,|RR−14|−2), 0, 100)` |
| Energy-balance score | `clip(100 − max(0,|balance|−250)/10, 0, 100)` |
| Hydration score | `100·clip((hydration−1.5)/1.5, 0, 1)` |

- `cns = 0.40·sleep + 0.30·stress + 0.30·autonomic` (Brain/CNS)
- `cardiovascular = 0.65·autonomic + 0.35·load` (Heart)
- `respiratory = respiratory score` (Lungs)
- `metabolic = 0.50·energy_balance + 0.25·hydration + 0.25·load` (Core/Metabolic)
- `musculoskeletal = 0.50·load + 0.30·sleep + 0.20·autonomic` (Legs/Musculoskeletal)
- `readiness = 0.20·cns + 0.20·cardiovascular + 0.10·respiratory + 0.15·metabolic + 0.15·musculoskeletal + 0.20·sleep`
- Cognitive Load Index (0–100): `100·(0.45·(stress−1)/9 + 0.30·clip(screen/10,0,1) + 0.25·clip((8−sleep)/8,0,1))`; ≤ 40 optimal, ≤ 65 caution, else overload.
- Physiological layer toggles map: Cardiovascular → heart node, CNS/Cognitive → brain, Metabolic → core, Musculoskeletal → legs, Circadian/Sleep → brain node with sleep score.

### whatif.py
Simulated overrides on the latest (or requested) day: planned sleep hours, bedtime shift, RPE → `MET = 2.0 + 0.9·RPE` (RPE 5 → 6.5), workout minutes (`load = min · MET`), caloric delta, caffeine mg + clock hour, work stress. Baseline = the day's actual values. Both sides run through the same circadian + metabolic + training + twin_state engines; the 48 h (default) alertness series is hourly. Autonomic z-scores are held at baseline (no HRV response model is specified). Presets: `all_nighter`, `peak_race_prep`, `recovery_deload`.

## 4. API contracts (`/api/v1`, JSON)

- `GET /health` → `{status, version, database, records, today}`
- `GET /profile`, `PUT /profile` → profile row (`name, sex, age_years, height_cm, weight_kg, wake_hour, updated_at`).
- `GET /telemetry/history?start=&end=` → `DayRecord[]` ascending. DayRecord is **exactly** Example 1's shape (extra keys forbidden; `training_load_au` may be omitted on input and is computed).
- `GET /telemetry/{date}` → DayRecord (404 if absent).
- `POST /telemetry` → body DayRecord, upsert (201 created / 200 updated), validates bounds (422 on error).
- `POST /telemetry/import` → body `DayRecord[]` or `{records: DayRecord[]}`; atomic (422 lists every invalid index), returns `{imported, dates}`.
- `GET /export` → `{exported_at, profile, records: DayRecord[]}`.
- `GET /twin/state?date=` → `{date, is_latest, readiness:{score,status,label}, nodes:{cns,cardiovascular,respiratory,metabolic,musculoskeletal → {key,label,status,score,primary_metric,explanation}}, layers:{cardiovascular,cns,metabolic,musculoskeletal,circadian → {key,label,status,score,node}}, biomarkers:{resting_hr,hrv,sleep_efficiency,energy_balance,acwr,cognitive_load → {key,label,value,unit,baseline_14d,delta_vs_14d,spark,higher_is_better,status,node,precision}}, anomalies:[AnomalyRecord], profile}`.
- `GET /twin/timeline` → `{today, range:{start,end,days}, days:[{date, day_offset, label:"Day −30"…"Today", readiness, status, nodes:{node:{status,score}}}], forecast:[{ts, hour_offset (+1…+72), label:"+1h", clock_hour, alertness, process_s, caffeine_mg_remaining, readiness, status, nodes}]}`. Forecast projects today's baseline circadian alertness over 72 h: `readiness_t = clip(base_readiness + 0.15·(alertness_t − mean_alertness), 0, 100)` and node scores shift by `w_node·(readiness_t − base)` with weights cns 1.2, metabolic 0.8, cardiovascular 0.6, musculoskeletal 0.6, respiratory 0.4.
- `GET /insights/anomalies?date=` → `{date, alerts:[AnomalyRecord], checked:[{metric,label,value,baseline_mean,baseline_std,z_score,flagged,severity}], summary}`.
- `GET /simulate/presets` → `{presets:[{id,name,description,params}]}`.
- `POST /simulate/what-if` → body `{date?, params:{sleep_hours?, sleep_onset_shift_hours?, workout_intensity?, workout_minutes?, caloric_delta_kcal?, caffeine_mg?, caffeine_time_hour?, work_stress_load?, horizon_hours?}}` → `{date, params (resolved), baseline, simulated, deltas, series}` where each side has `{sleep_hours, sleep_efficiency_pct, bedtime_hour, caffeine_mg, caffeine_time_hour, workout_intensity, workout_minutes, workout_met, training_load_au, caloric_delta_kcal, calories_in, work_stress_load, caffeine_at_bedtime_mg, caffeine_sleep_penalty_pp, tdee_kcal, energy_balance_kcal, ctl, atl, acwr, readiness:{score,status,label}, nodes, alertness:{mean, peak, trough, peak_hour_offset}}`, `deltas = simulated − baseline`, and `series[]` hourly `{hour_offset, clock_hour, label, baseline_alertness, simulated_alertness, baseline_process_s, simulated_process_s, baseline_process_c, simulated_process_c, baseline_caffeine_mg, simulated_caffeine_mg}`.
- `POST /copilot/chat` → body `{message}` → `{reply, tool_calls:[{tool, arguments, summary}], suggestions:[...]}` (persisted in SQLite). Tools: `get_twin_state`, `get_biomarkers`, `list_anomalies`, `get_training_load`, `get_telemetry_day`, `run_what_if`. Optional LLM hook: if `AURA_LLM_API_KEY` (+ `AURA_LLM_BASE_URL`, `AURA_LLM_MODEL`) is set, the deterministic reply is rephrased by an OpenAI-compatible chat-completions endpoint; any failure falls back to the deterministic reply.
- `GET /copilot/history`, `DELETE /copilot/history`.

## 5. Frontend architecture

- **Zustand store** (`store/useTwinStore.ts`): mode (`live | whatif | vault`), inspector tab, scrub index (31 days + 72 hourly forecast steps), active physiological layer, selected 3D node, scenario params, API data with loading/error state.
- **API client** (`lib/api.ts`): typed `fetch` wrappers for every endpoint; Vite dev proxy `/api → 127.0.0.1:8000`; in production the built `frontend/dist` is served by FastAPI at `/`.
- **Layout**: Top bar 56px (app mark, readiness pill, Live Twin / What-If Lab / Data Vault switcher, Log Entry / Import JSON). Left rail 300px (layer toggles + 6 biomarker cards with delta + sparkline). Center viewport (R3F procedural clay human + wireframe, three-point studio lights, radial floor grid, HTML status-ring hotspots, stress rings, floating node inspector card, frosted timeline scrubber). Right inspector 360px (What-If Simulator, Insights & Anomaly Log, Twin Copilot). Below 1024px the panes stack vertically.
- **Design tokens** (Tailwind + CSS variables): `canvas #F7F8FA`, `surface #FFFFFF`, `line #E4E7EC`, `ink #101828`, `ink-2 #475467`, `muted #98A2B3`, `optimal #15803D`, `caution #B45309`, `overload #BE123C`, `sim #1D4ED8`; Inter UI font, JetBrains Mono numerics; 16px card radius, 12px controls, subtle layered shadow; frosted overlays.
- **3D twin**: procedural geometry built in code (lathe torso, capsules, ellipsoids; no external model files), alabaster clay material + translucent wireframe mesh, drei `Html` hotspots with SVG status rings (score arc, pulse on caution/overload), rotating stress rings, spring hover/selection transitions, OrbitControls limited to orbit/zoom.

## 6. Test plan (`tests/`, pytest)

- **test_metabolic.py**: Mifflin values per sex, net activity burn, walking NEAT, TDEE arithmetic, adaptive EWMA convergence.
- **test_circadian.py**: Process C local minimum at 14:30, maximum at 18:30, global min 02:30; Process S rises when awake and decays faster with higher efficiency; caffeine half-life at 5 h; sleep penalty gated at 6 h; alertness bounds and caffeine masking; curve monotonic inside sleep.
- **test_training.py**: EWMA step response, ACWR zone boundaries, load replacement changes ACWR.
- **test_anomaly.py**: z-score exact arithmetic, baseline excludes evaluated day, minimum sample rule, threshold boundaries, provenance fields.
- **test_twin_state.py**: component math, status thresholds, node composition, readiness bounds.
- **test_whatif.py**: caffeine late reduces efficiency & sleep score, ACWR delta matches training engine, presets resolve, deltas equal simulated − baseline.
- **test_seed.py**: deterministic, 31 rows, all records pass schema, correlations & today's anomaly present.
- **test_api.py**: CRUD/upsert/validation/import atomicity, twin state, timeline lengths, what-if, anomalies, export, copilot chat + persistence (httpx TestClient against an isolated temp database).

## 7. Addendum — "AURA Twin // Holographic OS" redesign (frontend)

This addendum supersedes the light-mode frontend details in section 5. The backend routers, SQLite schema and engine formulas are unchanged.

### 7.1 Directory map (frontend)
```
frontend/src/
  App.tsx                    boot sequence, Atmosphere, 3-pane grid, modals, toast, loading/error screens
  main.tsx, index.css        entry + Tailwind layers, CSS variables, glass/glow/slider/scrollbar utilities
  types.ts                   API/UI types (NodeKey, TwinState, WhatIfResult, ChatReply, SimulationPreview, …)
  store/useTwinStore.ts      Zustand store: mode, tab, timeline (days + forecast steps), selectedNode, whatIf,
                             anomalies, chat, sfx, motion, wireframe, autoRotate, cameraPreset, resetSignal
  lib/api.ts                 typed fetch client for the contract routes
  lib/derive.ts              view-model helpers
  lib/format.ts              HOLO_COLOR, SIM_COLOR, STATUS_COLOR/STATUS_BG/STATUS_GLOW, formatClock, signed, …
  lib/ProceduralAudio.ts     Web Audio oscillator SFX (muted by default)
  components/
    TopBar.tsx               A//T monogram, radial ReadinessPill, mode plasma switcher, Log / Import-Export / SFX / Motion
    LeftRail.tsx             system filter pills, EcgWidget (EcgOscilloscope), 6 BiomarkerCards with glow sparklines
    TwinViewport3D.tsx       R3F holographic twin + overlays (ModeChip, ViewportControls, NodeInspector, QuantumScrubber)
    RightInspector.tsx       plasma tab bar → WhatIfPanel | InsightsPanel | CopilotPanel
    WhatIfPanel.tsx          8 sliders, 4 presets, ReadinessCompare, KpiCards, NodeDeltas, AlertnessChart, Reset
    InsightsPanel.tsx        alert cards + "Inspect Math" accordion, checked metrics, empty-optimal state
    CopilotPanel.tsx         starter chips, chat thread, MetricPills, SimulationPreviewCard → Apply to 3D Simulator
    VaultView.tsx            profile card (BMR/TDEE), searchable/sortable 30-day table, CSV/JSON export, import
    BootSequence.tsx         1.4 s skippable calibration intro
    AnimatedNumber.tsx       framer-motion spring counter
    EcgOscilloscope.tsx      60 fps canvas P-QRS-T trace paced to live HR / HRV
    Atmosphere.tsx           vignette, drifting grid, depth particles
    LogEntryModal.tsx, ImportModal.tsx, MathDrawer.tsx   dark-glass overlays
    TwinViewport.tsx         legacy light-mode viewport, no longer imported (dead code)
```

### 7.2 Design tokens (Tailwind `theme.extend` + CSS variables)
- Canvas `#030712`, radial centre glow `#0B162C`; glass panel `rgba(10,18,34,0.72)`, `backdrop-filter: blur(20px)`, hairline `rgba(56,189,248,0.22)`, inset top highlight `rgba(255,255,255,0.08)`.
- Text: `#F8FAFC` primary, `#94A3B8` secondary, `#64748B` muted.
- Status spectrum: `optimal #2DD4BF`, `primary_holo #38BDF8`, `caution #F59E0B`, `overload #F43F5E`, `simulated #A78BFA`.
- Fonts: Space Grotesk / Inter headers, JetBrains Mono with `tabular-nums` for all numerics. Reduced motion: `html.motion-reduced` class + `@media (prefers-reduced-motion)`.

### 7.3 3D hologram architecture (`TwinViewport3D.tsx`)
- **Geometry**: `BODY_PARTS` (~40 sculpted `sphere` / `capsule` / `cylinder` / `lathe` / `box` parts, mirrored for limbs; lathe-revolved ribcage/waist from `TORSO_PROFILE`), built once via `buildGeometry`.
- **Shader**: `HOLO_VERTEX` + `HOLO_FRAGMENT` custom GLSL — Fresnel rim (`dot(N, V)`), scrolling micro-scanlines, head-to-toe scan pulse, `AdditiveBlending`, `DoubleSide`, `depthWrite: false`. `paletteFor(status, isWhatIf)` picks core and edge colours: live cyan/teal, what-if violet with amber/crimson edges.
- **Effects**: `ScanRings` (3 oscillating tori), `ProjectionBeams` (cone + beams), `GyroBase` (counter-rotating rings + ticks), `BioParticles` (170 deterministic particles, drift/turbulence scaled by strain), `LungGlow`.
- **Nodes** anchored at `NODE_POS`: `cns [0,1.39,0.15]`, `cardiovascular [-0.06,0.7,0.22]`, `respiratory [0,0.9,0.13]`, `metabolic [0,0.22,0.19]`, `musculoskeletal [0.19,-0.55,0.12]`. `NodeMarker` draws a billboard status ring; cardiovascular pulses lub-dub at live resting HR, respiratory expands with respiratory rate, CNS halo, metabolic swirl, musculoskeletal aura from ACWR. Hover shows a drei `Html` callout; click selects the node and `CameraRig` eases the camera to a preset (`full` / `neurocardiac`) or the node.
- **Overlays**: `ModeChip`, `ViewportControls` (Reset, Full Body, Neuro/Cardiac, Wireframe, Auto-Orbit), `NodeInspector`, `QuantumScrubber` (days → `+24h` / `+48h` forecast steps).
- **Fallback**: `CanvasErrorBoundary` renders `SvgHologram` (animated silhouette, scan beam, pulsing nodes, keyboard-accessible node buttons) when WebGL is unavailable (`detectWebGL()`) or context creation throws.

### 7.4 Motion & audio
- `framer-motion`: `layoutId` plasma pills (`mode-plasma-pill`, `inspector-plasma-pill`), spring counters (`AnimatedNumber`), boot sequence (`BootSequence`), accordion height animation, card hover lift, sonar alert dots.
- `ProceduralAudio.ts`: oscillator click / hover tick / success / alert chimes and scan hum; muted until `SFX: ON`.

### 7.5 API surface used by the frontend
Contract routes: `GET /health`, `GET/PUT /profile`, `GET /telemetry/history`, `POST /telemetry/log`, `POST /telemetry/import`, `GET /telemetry/export`, `GET /twin/state`, `GET /twin/timeline`, `POST /simulate`, `GET /anomalies`, `POST /copilot/query`, `GET/DELETE /copilot/history`, plus `GET /simulate/presets` (legacy alias, no contract-named equivalent).
Copilot response is normalised as `answer ?? reply`; `simulation_preview` drives the "Apply to 3D Simulator" action.

### 7.6 Verification status
Sections 1–6 describe the backend and the earlier light-mode frontend. The holographic frontend passed the full check suite on the final code: TypeScript `--noEmit` (0 errors), Vite production build (clean), Tailwind dark/glass CSS bundle verified in `dist/assets`, backend `pytest` (64 passed) and the live smoke test `scripts/verify_live_demo.py` (14 passed, 0 failed; browser e2e skipped — Playwright not installed). See `MORNING_REPORT.md` for details.
