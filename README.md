# TaskRelay

[Watch the walkthrough](docs/media/TaskRelay.mp4) · [Compare one worker with four](docs/BENCHMARKS.md) · [Interview guide](docs/INTERVIEW_QA.md)

**[Launch the interactive demo](https://siddhi-arch.github.io/TaskRelay/)** · [How it works](docs/QUEUE_DESIGN.md) · [Test evidence](docs/TESTING.md)

[![Verify and release](https://github.com/Siddhi-arch/TaskRelay/actions/workflows/ci.yml/badge.svg)](https://github.com/Siddhi-arch/TaskRelay/actions/workflows/ci.yml)

Submit a background job over HTTP, follow it live in React and download the result. PostgreSQL holds jobs, leases, events and results. Independent Node processes claim work. The API limits requests in memory.

**How much does parallelism help?** In a local 500-job CSV trial, one worker completed 181.73 jobs/s and four completed 249.03 jobs/s. P95 latency fell from 1,803 ms to 748 ms. The [benchmark](test/bench.ts) includes submission and processing and excludes HTTP and startup. A separate crash test kills a worker and checks that its replacement publishes a single result.

[![TaskRelay interactive dashboard with sample history](docs/demo-desktop.png)](https://siddhi-arch.github.io/TaskRelay/)

### Try it without signing in

1. Choose **Try auto-retry** to watch a simulated delivery failure and a successful second attempt.
2. Open **New job**, submit the default PDF report and download the result.
3. Open **Dead letters**, select a sample job and choose **Retry job**.

GitHub Pages serves the React dashboard with sample history. Two Web Workers process your new jobs locally. Reloading clears the session. The full application runs the Express API, PostgreSQL queue and one Node worker by default. See [desktop](docs/desktop.png) and [mobile](docs/mobile.png) screenshots of the full stack.

## Trace a job

Find submit in [server.ts](src/server.ts). Read [worker.ts](src/worker.ts) from top to bottom. In [queue.ts](src/queue.ts), follow claim, finish and failed. The worker must still hold the current unexpired token to publish. Test this by reading the expired lease case in [test.ts](test/test.ts).

## Run locally

Use Node 24 as a regular user. On Windows, run these commands in PowerShell from the cloned repository. On Linux or macOS use npm in place of npm.cmd.

```powershell
npm.cmd ci
npm.cmd run dev
```

Wait for the API and one worker. Open [localhost:3000](http://localhost:3000) using that hostname for the WebSocket origin. A first start initializes PostgreSQL 18 on loopback port 55432. In a second terminal in this folder, read the generated password with `(Get-Content .local/credentials.json -Raw | ConvertFrom-Json).admin`. Sign in as **admin@taskrelay.local**. The **viewer@taskrelay.local** password is the viewer field. Keep this file private. Local jobs persist in .local/pg. Stop with Ctrl+C. Restart after source edits.

Select **New job**, leave PDF report selected, submit and download the finished PDF. For a retry demo, select CSV analysis, submit `{"csv":"a,b\n1"}` and watch the inconsistent row fail. Inspect Dead letters after the final attempt. Manual retry keeps the same input. Submit a corrected job to fix the data.

## Commands

| Command | Purpose |
|---|---|
| npm run build | Type-check frontend, server, tooling and tests, then bundle with Vite |
| npm run demo:build | Build the separate GitHub Pages dashboard in demo-dist |
| npm run demo:test | Run the interactive demo checks against that build |
| npm test | Start disposable PostgreSQL and run queue, process and API checks |
| npm run bench | Compare one and four real Node workers against disposable PostgreSQL |
| npm run test:compose | Validate Compose files and test a disposable container stack with one worker |
| npm run browser | Test built UI with Edge on Windows or Playwright Chromium elsewhere |
| node scripts/env.mjs | Generate private Compose settings once |
| docker compose up --build -d | Run with PostgreSQL in containers |
| docker compose up -d --scale worker=4 | Set worker count to four |

The local launcher enables per-process throttling. Counters reset on restart. Use a single API instance. Production requires HTTPS. The demo is one shared workspace. Viewers can inspect all payloads, logs and outputs. Use sample data.

## Project guide

Start with the [development log](docs/DEVELOPMENT_LOG.md), [architecture](docs/ARCHITECTURE.md), [queue guarantees](docs/QUEUE_DESIGN.md) and [schema](docs/DATABASE_SCHEMA.md). See the [API](docs/API_DOCUMENTATION.md), [tests](docs/TESTING.md), [deployment runbook](docs/DEPLOYMENT.md), [status](docs/PROGRESS.md) and [interview notes](docs/INTERVIEW_QA.md).
