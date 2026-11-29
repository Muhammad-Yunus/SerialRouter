<div align="center">
  <img src="docs/serialrouter-icon.png" alt="SerialRouter Icon" width="84" height="84" />
  <h1>SerialRouter</h1>
  <p><strong>High-throughput Web Serial CDC & RS485 Modbus RTU Workbench — Stream, Parse, Visualize, and Route Hardware Telemetry in Real Time</strong></p>

  <p>
    <img src="https://img.shields.io/badge/TypeScript-7.0-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=0B1120" alt="React 19" />
    <img src="https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite 8" />
    <img src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
    <img src="https://img.shields.io/badge/Express-4.21-0F172A?style=flat-square&logo=express&logoColor=white" alt="Express" />
    <img src="https://img.shields.io/badge/Web_Serial_API-CDC_%2F_RS485-5B6EE1?style=flat-square" alt="Web Serial API" />
    <img src="https://img.shields.io/badge/Modbus_RTU-CRC--16-10B981?style=flat-square" alt="Modbus RTU" />
    <img src="https://img.shields.io/badge/Gemini_AI-Copilot-818CF8?style=flat-square&logo=googlegemini&logoColor=white" alt="Gemini AI Copilot" />
  </p>
</div>

---

**SerialRouter** is a full-stack hardware telemetry IDE designed for embedded engineers, industrial automation teams, and IoT developers. Connect directly to USB CDC, FTDI, CH340, CP2102, or RS485-to-USB adapters via the browser **Web Serial API**, decode raw text, hex, or CRC-16 Modbus RTU frames without UI bottlenecks, transform streams into structured tabular records using JavaScript or visual parser blocks, plot live waveforms, and fan out payloads through a Node-RED-style pipeline to local databases, HTTP webhooks, or MQTT brokers.

<p align="center">
  <img src="docs/serial-parser-workbench.png" alt="SerialRouter Serial Monitor, Code Parser & AI Copilot Workbench" width="100%" />
</p>
<p align="center">
  <img src="docs/live-telemetry-dashboard.png" alt="SerialRouter Live Telemetry Dashboard" width="49%" />
  <img src="docs/integration-flow-pipeline.png" alt="SerialRouter Node Integration Pipeline & MQTT Publish" width="49%" />
</p>

<div align="center">
  <h3>Video Demo</h3>
  <a href="https://www.youtube.com/watch?v=9DC4ZSVuniw" target="_blank" rel="noopener noreferrer">
    <img src="https://img.youtube.com/vi/9DC4ZSVuniw/maxresdefault.jpg" alt="Watch SerialRouter Video Demo on YouTube" width="75%" />
  </a>
  <p>
    <a href="https://www.youtube.com/watch?v=9DC4ZSVuniw" target="_blank" rel="noopener noreferrer">
      ▶ Watch the SerialRouter Demo on YouTube
    </a>
  </p>
</div>

---

## Key Capabilities

- **Zero-Bottleneck Web Serial Reader**: Ring-buffered `ReadableStream` ingestion with batched UI flushes (~22 FPS) so high-baud streams (`115200`–`2000000` bps) render smoothly without freezing the browser.
- **Hardware Auto-Detect Baudrate**: Automated baud probing (`115200`, `9600`, `57600`, `38400`, `19200`, `230400`, `460800`, `921600`, `4800`, `1200`) scored against Modbus RTU CRC-16 validity, JSON structure, and printable ASCII framing.
- **RS485 Modbus RTU & Multi-Mode TX/RX**: Built-in CRC-16 (`0xA001`) verification, FC `0x01`–`0x10` register/coil decoding, Hex + ASCII dump, and an integrated TX Modbus RTU Poll Builder.
- **Dual-Mode Parser Engine**: Write compiled JavaScript parsers (`(frame, helpers) => object | object[]`, supporting both raw body statements and standalone function declarations) or compose ordered no-code **Block Rules** (`Split Delimiter`, `Key=Value`, `JSON`, `Regex`, `Modbus Map`, `Scale/Offset`, `Threshold Flag`, `1-Line Multi-Target Split`).
- **Dynamic Visualization Dashboard**: High-FPS Canvas **Serial Plotter** (with `ResizeObserver`, channel toggles & freeze frame), SVG **Radial Gauges** with warning/critical thresholds, **Status Indicators**, **KPI Cards**, and **Live Data Tables** — every widget supports drag-to-relocate reordering, column span sizing, and adjustable card height (bottom drag handle or pixel input).
- **Node-Based Integration Pipeline**: Visual drag-and-wire flow canvas with topological **Tidy Layout** auto-arrangement, supporting **1-line Fan-Out / Split**, **Hold & Batch** (count `N`, time window `T ms`, or mean/latest reduction), **Filter**, **Direct DB**, **HTTP Webhook**, and **MQTT Streaming**.
- **Multimodal AI Engineering Copilot**: Uses **OpenAI-Compatible** endpoints (`AI_BASE_URL` / `AI_MODEL` / `AI_SECRET`) as primary connection with automatic **Gemini** (`@google/genai`) fallback and live provider visibility in the Copilot chat UI — generating parser scripts, sketch-to-dashboard layouts, and non-overlapping integration pipelines.

---

## Project Structure

```text
serialrouter/
├── docs/
│   ├── integration-flow-pipeline.png     # Node Integration Pipeline & MQTT publish screenshot
│   ├── live-telemetry-dashboard.png      # Live Telemetry Dashboard screenshot
│   ├── serial-parser-workbench.png       # Serial Monitor, Code Parser & AI Copilot screenshot
│   └── serialrouter-icon.png             # Dual-color SerialRouter icon
├── server/
│   ├── aiAgent.ts                        # OpenAI-Compatible primary + Gemini fallback multimodal AI copilot
│   ├── dbStore.ts                        # Atomic file-backed persistent table store (data/serialrouter-db.json)
│   └── ingestRelay.ts                    # SSRF-hardened HTTP webhook & MQTT publish relay + Echo sink
├── src/
│   ├── components/
│   │   ├── AiCopilotDrawer.tsx           # Multimodal AI chat drawer with live provider/model indicator
│   │   ├── DashboardView.tsx             # Drag-to-relocate, height-resizable Plotter, Gauge, KPI & Table widgets
│   │   ├── DatabaseInspectorView.tsx     # Persisted DB table browser, search, CSV/JSON export & Echo viewer
│   │   ├── FlowPipelineView.tsx          # Node-RED-style canvas with Tidy Layout & SVG Bezier wires
│   │   ├── ParserWorkbenchPane.tsx       # Code script editor, Block Builder & live tabular preview
│   │   ├── SerialMonitorPane.tsx         # High-speed RX/TX console (ASCII / HEX / Modbus) & RTU poll bar
│   │   ├── SerialRouterIcon.tsx          # Dual-color simplified SVG logo mark
│   │   ├── SerialToolbar.tsx             # Baudrate, auto-detect, framing (8N1/7E1), protocol & CSV controls
│   │   └── TopBar.tsx                    # Navigation header, Light/Dark theme switch & USB Connect CTA
│   ├── hooks/
│   │   ├── usePipelineRunner.ts          # Real-time graph traversal, Batch/Hold buffers & sink dispatch
│   │   └── useSerialEngine.ts            # Web Serial API lifecycle, chunk framing, baud scan & ring buffer
│   ├── types/
│   │   └── serial.ts                     # Shared TypeScript interfaces for frames, widgets, blocks & nodes
│   ├── utils/
│   │   ├── baudDetector.ts               # Multi-protocol baudrate confidence scoring engine
│   │   ├── defaults.ts                   # Default dashboard widget & integration flow topology
│   │   ├── flowLayout.ts                 # Topological DAG auto-layout & AI flow graph normalizer
│   │   ├── modbus.ts                     # Modbus RTU CRC-16 calculator, binary decoder & request builder
│   │   └── parserEngine.ts               # Compiled JS parser sandbox, Block executor & protocol presets
│   ├── App.tsx                           # Main IDE workbench shell & state orchestration
│   ├── index.css                         # Tailwind CSS v4 configuration & dual-theme tokens
│   └── main.tsx                          # React 19 root mount
├── .env.example                          # Environment variable template
├── .gitignore
├── index.html                            # Document entry point & typography imports
├── metadata.json                         # Platform capability manifest
├── package.json                          # Dependencies & build/runtime scripts
├── server.ts                             # Express + Vite middleware server entrypoint (port 3000)
├── tsconfig.json
└── vite.config.ts
```

---

## App System Architecture

```mermaid
flowchart LR
    HW["USB CDC / RS485 Hardware"] -->|Web Serial API| SE["useSerialEngine\n(Ring Buffer + Framing)"]
    SE -->|SerialFrame| PE["Parser Engine\n(Compiled JS / Block Rules)"]
    PE -->|ParsedRecord| DASH["DashboardView\n(Canvas Plotter, Gauges, Tables)"]
    PE -->|ParsedRecord| PIPE["usePipelineRunner\n(Split, Filter, Batch/Hold)"]

    PIPE -->|POST /api/ingest/db| DB["server/dbStore.ts\n(Atomic JSON Table Store)"]
    PIPE -->|POST /api/ingest/http| HTTP["server/ingestRelay.ts\n(SSRF-Validated HTTP Relay)"]
    PIPE -->|POST /api/ingest/mqtt| MQTT["server/ingestRelay.ts\n(Pooled MQTT Client)"]

    UI["AiCopilotDrawer\n(Text + Sketch Image)"] -->|POST /api/ai/agent| AI["server/aiAgent.ts\n(OpenAI-Compatible Primary -> Gemini Fallback)"]
```

### Architectural Layers

1. **Browser Hardware Plane (`useSerialEngine`)**: Reads raw `Uint8Array` chunks from `navigator.serial` (`ReadableStream`), frames lines by delimiter or idle gap (`18ms` for binary/Modbus RTU), computes Modbus CRC-16, and writes TX commands through `WritableStream`.
2. **Zero-Bottleneck Parsing Plane (`parserEngine`)**: Compiles user JavaScript once via `new Function` (supporting both body statements and standalone function/arrow wrappers) or evaluates ordered `BlockRule[]` pipelines. Supports 1-to-many record emission (`object[]`) so one serial line can route to multiple targets.
3. **Visualization Plane (`DashboardView`)**: Consumes parsed records directly in an HTML5 `<canvas>` oscilloscope plotter, SVG radial gauges, status indicators, KPI stats, and tabular views, with drag-to-relocate card ordering and adjustable card heights.
4. **Routing & Batching Plane (`usePipelineRunner` + `flowLayout`)**: Traverses the directed node graph on every parsed batch and runs topological DAG auto-layout so AI-generated and manually built graphs never overlap. `batch_hold` nodes buffer records in memory until count `N` or timeout `T ms` triggers an aggregated or array flush.
5. **Server API & Security Plane (`server.ts`)**: Serves the SPA on port `3000` with `Permissions-Policy: serial=*`, routes AI requests through the OpenAI-Compatible primary endpoint with automatic Gemini fallback, persists table records atomically, and enforces strict hostname/DNS/IP SSRF validation on outbound HTTP and MQTT relays.

---

## Tech Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Frontend UI** | React 19, TypeScript 7, Tailwind CSS v4, Lucide Icons | Dual-theme (Soft Cool Light / Deep Slate Dark) IDE workbench |
| **Hardware I/O** | Browser Web Serial API (`navigator.serial`) | Direct USB CDC, FTDI, CH340, CP2102 & RS485 serial access |
| **Visualization** | HTML5 Canvas 2D + Precision SVG | High-FPS multi-channel serial plotter & radial arc gauges |
| **Backend Server** | Node.js, Express 4, `tsx` | API routes, Vite dev middleware, static production serving |
| **AI Copilot** | OpenAI-Compatible Primary + `@google/genai` (`gemini-4-hydrogen`) Fallback | Multimodal sketch-to-dashboard, parser & flow generation with auto-fallback |
| **IoT & Storage** | `mqtt`, File-backed Atomic Store (`data/serialrouter-db.json`) | Live MQTT publishing & persistent tabular storage |

---

## How to Build & Run Locally

> **Browser Requirement**: Native USB Serial access (`navigator.serial`) requires **Google Chrome** or **Microsoft Edge** (desktop) served over `http://localhost` or `HTTPS`.

### 1. Prerequisites

- **Node.js** `^20.19.0 || >= 22.12.0` (required by Vite 8; **Node.js 22 LTS** recommended)
- **npm** `>= 10.x`
- *(Optional)* A Gemini API key if you want to use the **SerialRouter Copilot** chat drawer.

> Verify your runtime versions before installing:
> ```bash
> node -v   # e.g. v22.14.0 (must be >= 20.19.0 or >= 22.12.0)
> npm -v    # e.g. 10.9.x
> ```

### 2. Installation & Environment Setup

```bash
# 1. Clone the repository
git clone <your-repo-url>
cd serialrouter

# 2. Install dependencies
npm install

# 3. Configure environment variables
# macOS / Linux / Git Bash:
cp .env.example .env

# Windows PowerShell:
# Copy-Item .env.example .env
```

Edit `.env` and set your AI credentials (OpenAI-Compatible primary when configured, with automatic fallback to Gemini):

```env
# Primary OpenAI-compatible connection (OpenAI, OpenRouter, Groq, Ollama, LM Studio, vLLM, etc.)
AI_BASE_URL="https://api.openai.com/v1"
AI_SECRET="your_openai_compatible_secret"
AI_MODEL="gpt-4o-mini"

# Automatic fallback AI provider when OpenAI-compatible is unavailable or unset
GEMINI_API_KEY="your_gemini_api_key_here"

APP_URL="http://localhost:3000"
```

### 3. Run in Development

```bash
npm run dev
```

This starts the unified Express + Vite middleware server (`tsx server.ts`) on port `3000`. Open **`http://localhost:3000`** in Chrome or Edge, click **Connect USB**, and select your USB Serial / RS485 device from the browser permission prompt.

### 4. Type Check & Production Build

```bash
# TypeScript static verification
npm run lint

# Build production frontend bundle into dist/
npm run build
```

### 5. Troubleshooting Local Installation

#### `npm error code ERESOLVE` (`vite@8.x` vs `esbuild`)
- **Cause**: Not a broken Node.js or OS issue — `vite@8.4.0` declares `peerOptional esbuild@"^0.27.0 || ^0.28.0"`, which conflicts if `devDependencies` pins an older `esbuild@^0.25.0` or if a stale `package-lock.json` / `node_modules` folder exists locally.
- **Fix**: `package.json` now aligns `esbuild` to `^0.28.0`. If you still see `ERESOLVE` after pulling changes, clear stale install artifacts and reinstall cleanly:

  ```bash
  # macOS / Linux / Git Bash
  rm -rf node_modules package-lock.json
  npm install
  ```

  ```powershell
  # Windows PowerShell
  Remove-Item -Recurse -Force node_modules, package-lock.json -ErrorAction SilentlyContinue
  npm install
  ```

- **Fallback**: If npm still rejects an optional peer version from a mirror or cached registry metadata, run:
  ```bash
  npm install --legacy-peer-deps
  ```

#### Unsupported Node.js Version (`vite` / `tsx` startup failure)
- Vite 8 requires **Node.js `^20.19.0 || >= 22.12.0`**. If `node -v` is older (e.g., Node 18 or Node 20.10), upgrade Node.js via `nvm`, `fnm`, or the official Node.js 22 LTS installer before running `npm install` or `npm run dev`.

---

## How to Deploy

SerialRouter runs as a unified Express + static-bundle Node.js server listening on port `3000`.

### Option A: Direct Node.js / VPS Deployment (behind Nginx or Caddy HTTPS)

Web Serial requires a **secure context (HTTPS)** outside of `localhost`. Always terminate TLS in front of Node.js in production.

```bash
# Build frontend assets
npm run build

# Start production Express server
NODE_ENV=production GEMINI_API_KEY="your_key" npm start
```

If deploying behind Nginx, ensure `Permissions-Policy` and WebSocket/HTTP headers pass through cleanly:

```nginx
server {
    listen 443 ssl http2;
    server_name serial.yourdomain.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        add_header Permissions-Policy "serial=(self)" always;
    }
}
```

### Option B: Container / Cloud Run Deployment

1. Build image with Node 22:
   - Run `npm ci && npm run build` during image build.
   - Start command: `NODE_ENV=production npm start` (binds to `0.0.0.0:3000`).
2. Configure environment variables in your cloud secret manager:
   - `GEMINI_API_KEY`: Required for the AI Copilot backend route (`/api/ai/agent`).
   - `APP_URL`: Public HTTPS origin of your deployed service.
3. Open the deployed `https://...` URL directly in a top-level Chrome/Edge tab (not inside a third-party iframe without `allow="serial"`) to enable native USB Serial hardware access.
