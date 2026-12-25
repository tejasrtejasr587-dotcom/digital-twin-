<div align="center">

# 🧬 AURA TWIN // HOLOGRAPHIC OS

### **Your Local-First, Glass-Box Personal Human Digital Twin**

*Turn daily health telemetry into a living 3D holographic body, inspect the exact physiology math behind your readiness, catch biometric drift early, and simulate "What-If" lifestyle choices 48 hours ahead — with **zero cloud**, **zero subscriptions**, and **zero API keys**.*

<br/>

[![Python](https://img.shields.io/badge/Python-3.11+-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Backend-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React 18](https://img.shields.io/badge/React_18-TypeScript-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![Three.js](https://img.shields.io/badge/React_Three_Fiber-GLSL_3D-000000?style=for-the-badge&logo=three.js&logoColor=white)](https://docs.pmnd.rs/react-three-fiber)
[![SQLite](https://img.shields.io/badge/SQLite-Local--First-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![Tests](https://img.shields.io/badge/Pytest-64_Passed-22C55E?style=for-the-badge&logo=pytest&logoColor=white)](#-testing--verification)

<br/>

[✨ Why AURA Twin](#-why-aura-twin) •
[🧠 Physiology Engines](#-glass-box-physiology-engines) •
[🖥️ Interface Tour](#️-interface-tour) •
[🚀 Quick Start](#-quick-start) •
[📡 API Reference](#-api-reference)

</div>

---

<!-- Optional: Drop a screenshot or 10-second GIF of the 3D hologram here once recorded!
<div align="center">
  <img src="docs/aura-twin-demo.gif" alt="AURA Twin Holographic 3D Interface" width="90%" />
</div>
-->

## ⚡ Why AURA Twin?

Most health apps are **rear-view mirrors trapped in someone else's cloud**—they collect your most intimate biometrics, compute a mysterious readiness score behind a black box, and charge a monthly fee to tell you that you slept poorly yesterday.

**AURA Twin flips that model completely:**
- **🔮 Simulate the Future, Not Just the Past:** Drag sliders for sleep, bedtime, caffeine timing, workouts, calories, and stress to preview how your body responds over the next **48 hours**—while your 3D twin shifts into **Violet Simulation Mode**.
- **🔬 Radical Math Transparency ("Glass-Box"):** Every readiness score, injury-risk zone, and anomaly alert is powered by deterministic, unit-tested physiological equations. Click **Inspect Math** on any alert to see the exact rolling mean ($\mu$), standard deviation ($\sigma$), and $z$-score.
- **🔒 100% Private & Local-First:** Everything—SQLite database, physiology engines, offline Copilot, and 3D HUD—runs locally on your own machine. No cloud sync, no LLM API keys, no data leaving your device.
- **⚡ Works in 10 Seconds:** On first startup, AURA Twin auto-seeds **30 days of realistic, physiologically correlated telemetry**, so you can explore live trends, anomalies, and simulations immediately.

---

## 🆚 How AURA Twin Compares

| Capability | Consumer Wearables *(Oura / WHOOP / Apple)* | Clinical Digital Twins *(Enterprise / Cloud)* | Open-Source Health Logs | **🧬 AURA Twin** |
|---|:---:|:---:|:---:|:---:|
| **100% Local-First (No Cloud / No Keys)** | ❌ | ❌ | ⚠️ Partial | ✅ **Yes** |
| **Transparent, Inspectable Physiology Math** | ❌ Black-box | ❌ Proprietary | ❌ Raw logs only | ✅ **Glass-box ($\mu, \sigma, z$)** |
| **Interactive 48h "What-If" Simulator** | ❌ | ⚠️ Clinician-only | ❌ | ✅ **Live Sliders & Presets** |
| **Reactive 3D Holographic Body + Live ECG** | ❌ 2D charts | ⚠️ Static scans | ❌ Tables/Charts | ✅ **GLSL 3D + 2D Fallback** |
| **Offline Copilot → 3D Simulator Bridge** | ❌ Cloud AI | ❌ Cloud AI | ❌ | ✅ **1-Click Simulation** |
| **Zero-Cost Self-Hosted Setup** | ❌ Hardware + Sub | ❌ Clinical plan | ✅ | ✅ **Single Command** |

---

## 🖥️ Interface Tour

| Module | What You Experience |
|---|---|
| **🌌 3D Holographic Twin** | Sculpted ~40-part human model rendered with a custom **GLSL Fresnel glass shader**, orbital scan rings, gyro base, floating particles, and **5 pulsing organ-system nodes** (CNS, Cardiovascular, Respiratory, Metabolic, Musculoskeletal). The heart pulses at your live resting HR. Includes an automatic **2D SVG fallback** if WebGL is unavailable. |
| **📈 Left Telemetry Rail** | Real-time **Lead-II ECG oscilloscope** and live biomarker cards synced to your latest state. |
| **🧪 What-If Lab** | Interactive sliders *(sleep duration, bedtime, workout load, caffeine dose/timing, calories, stress)* plus one-click stress presets like **"All-Nighter Crunch"** that morph the twin into **Violet Preview Mode** and project a 48-hour forecast. |
| **📡 Anomaly Radar** | Rolling 14-day statistical drift detector with an interactive **Math Drawer** showing $\mu$, $\sigma$, and exact $z$-score deviations. |
| **🤖 Offline Copilot** | Rule-based assistant grounded strictly in your live local database—with quick queries and one-click **"Apply to 3D Simulator"** actions. |
| **🗄️ Telemetry Vault** | Full 30-day history table, editable biometric profile, quick daily log-entry modal, and **CSV/JSON export + JSON import**. |
| **📱 Mobile-Ready & Accessible** | Responsive bottom navigation, PWA manifest support, smooth boot sequence, spring-animated counters, optional **procedural sci-fi Web Audio** (muted by default), and **Reduced-Motion** mode. |

---

## 🧠 Glass-Box Physiology Engines

All domain logic lives in pure, deterministic, unit-tested Python modules inside `backend/engines/`:

| Engine | Core Scientific Model | What It Computes |
|---|---|---|
| `metabolic.py` | **Mifflin-St Jeor + METs** | Basal Metabolic Rate (BMR), active exercise burn, TDEE, and daily energy balance |
| `circadian.py` | **Two-Process Sleep Model** | Sleep pressure (Process S), circadian rhythm (Process C), and **caffeine half-life** alertness curves |
| `training.py` | **Banister CTL / ATL & ACWR** | Chronic vs. acute training load, fatigue balance, and Acute:Chronic Workload Ratio injury-risk zones |
| `anomaly.py` | **Rolling 14-Day Z-Score** | Statistical biometric drift detection with full explainable math ($\mu, \sigma, z$) |
| `twin_state.py` | **Multi-System Synthesis** | Composite readiness score (0–100) and health states across all 5 holographic body-system nodes |
| `whatif.py` | **Counterfactual Engine** | Baseline vs. modified scenario comparison with 48-hour readiness & alertness projection |
| `copilot.py` | **Offline Telemetry Reasoner** | Deterministic natural-language Q&A tied to live metrics and simulator presets |

---

## 🏗️ System Architecture

```text
┌──────────────────────────────────────────────────────────────────────────┐
│                        FRONTEND (React 18 + Vite)                        │
│  React Three Fiber (GLSL Fresnel Twin) • Recharts • Zustand • Tailwind   │
│  Live ECG Canvas • What-If Lab • Math Drawer • Offline Copilot • PWA     │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │ HTTP / JSON (/api/v1/*)
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│                 SINGLE-PROCESS SERVER (FastAPI + Uvicorn)                │
│  Serves static frontend/dist + REST API (/api/v1) + OpenAPI (/docs)      │
│                                                                          │
│  ┌──────────────────────┐  ┌──────────────────────────────────────────┐  │
│  │  Routers & Services  │─▶│       Deterministic Physiology Engines   │  │
│  │  meta / telemetry /  │  │  metabolic • circadian • training •      │  │
│  │  twin / copilot      │  │  anomaly • twin_state • whatif • copilot │  │
│  └──────────┬───────────┘  └──────────────────────────────────────────┘  │
└─────────────┼────────────────────────────────────────────────────────────┘
              ▼
┌──────────────────────────────────────────────────────────────────────────┐
│                   LOCAL SQLITE VAULT (aura_twin.db)                      │
│  user_profile • telemetry_days (30d auto-seed) • simulation_history •    │
│  copilot_messages                                                        │
└──────────────────────────────────────────────────────────────────────────┘
