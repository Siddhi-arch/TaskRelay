# TaskRelay

[![Verify and release](https://github.com/Siddhi-arch/TaskRelay/actions/workflows/ci.yml/badge.svg)](https://github.com/Siddhi-arch/TaskRelay/actions/workflows/ci.yml)

Submit a background job over HTTP, follow it live in React and download the result. PostgreSQL holds jobs, leases, events and results. Independent Node processes claim work. Redis enforces shared API limits in Compose.

![Dashboard after a real PDF job](docs/desktop.png)

[Mobile screenshot](docs/mobile.png)

## Deploy a public demo

[Review the free Render deployment](https://render.com/deploy?repo=https://github.com/Siddhi-arch/TaskRelay) · [Deployment guide](docs/DEPLOYMENT.md#free-render-demo)

The demo runs the API and two workers in one web service with separate PostgreSQL and Key Value services. Use a free workspace without a payment method and confirm all three plans are free. Workers pause when the service sleeps. The free database expires after 30 days. Use sample data only.

## Run locally

Use Node 24 as a regular user. On Windows, run these commands in PowerShell from the cloned repository. On Linux or macOS use npm in place of npm.cmd.

```powershell
npm.cmd ci
npm.cmd run dev
```

Wait for the API and two workers. Open [localhost:3000](http://localhost:3000) using that hostname for the WebSocket origin. A first start initializes PostgreSQL 18 on loopback port 55432. In a second terminal in this folder, read the generated password with `(Get-Content .local/credentials.json -Raw | ConvertFrom-Json).admin`. Sign in as **admin@taskrelay.local**. The **viewer@taskrelay.local** password is the viewer field. Keep this file private. Local jobs persist in .local/pg. Stop with Ctrl+C. Restart after source edits.

Select **New job**, leave PDF report selected, submit and download the finished PDF. For a retry demo, select CSV analysis, submit `{"csv":"a,b\n1"}` and watch the inconsistent row fail. Inspect Dead letters after the final attempt. Manual retry keeps the same input. Submit a corrected job to fix the data.

## Commands

| Command | Purpose |
|---|---|
| npm run build | Type-check frontend, server, tooling and tests, then bundle with Vite |
| npm test | Start disposable PostgreSQL and run queue, process and API checks |
| npm run test:compose | Validate Compose files and test a disposable container stack with Redis and two workers |
| npm run test:hosted | Exercise the single-container API and worker group against isolated PostgreSQL and Redis |
| npm run bench | Process 500 CSV jobs using four workers |
| npm run browser | Test built UI with Edge on Windows or Playwright Chromium elsewhere |
| node scripts/env.mjs | Generate private Compose settings once |
| docker compose up --build -d | Run with Redis and PostgreSQL in containers |
| docker compose up -d --scale worker=4 | Set worker count to four |

The local launcher enables per-process throttling. Production requires Redis and HTTPS. The demo is one shared workspace. Viewers can inspect all payloads, logs and outputs. Use sample data.

Windows verification passed 9 tests with Redis 7.4.11 and 8 with local counters. The separate Docker Compose test built the application and verified Redis 7.4.12, PostgreSQL 18.7, two workers and a downloaded CSV result. See [verification details](docs/TESTING.md) and [startup steps](docs/DEPLOYMENT.md).

## Project guide

Start with the [development log](docs/DEVELOPMENT_LOG.md), [architecture](docs/ARCHITECTURE.md), [queue guarantees](docs/QUEUE_DESIGN.md) and [schema](docs/DATABASE_SCHEMA.md). See the [API](docs/API_DOCUMENTATION.md), [tests](docs/TESTING.md), [measurements](docs/BENCHMARKS.md), [deployment runbook](docs/DEPLOYMENT.md), [status](docs/PROGRESS.md) and [interview notes](docs/INTERVIEW_QA.md).
