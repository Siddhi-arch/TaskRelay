# Progress

## Worker comparison

The local default remains one worker. Run npm run bench with Node 24 for a disposable PostgreSQL comparison. Build and eight tests passed, including worker process termination and recovery. The benchmark observed 181.73 and 249.03 jobs/s with one and four workers. All 500 jobs in each trial completed on their first attempt. See [method and limitations](BENCHMARKS.md).

## Earlier simplified local build · December 2026

The local launcher and Compose run one worker by default. Recovery runs before claiming a job. The database still checks the current token and expiry on completion. In-memory limits apply to a single API. Removed the hosted service variants, image release job and four-worker benchmark command.

Node 24 build, eight PostgreSQL tests, browser smoke and Pages smoke passed. The forced worker crash test completed on a replacement process. The browser demo retains two simulated workers. Compose configuration validated locally. Container startup and remote deployment were not tested.

## Earlier versions

Created an isolated Git repository in the empty TaskRelay directory. Node 24 is available. Docker, psql and redis-server were absent from PATH.

## Implemented and checked locally

- Durable PostgreSQL queue, workers, leases, retries, recurring schedules, cancellation and dead letters.
- Six handlers, execution events, artifact downloads, session authentication, roles and rate limits.
- REST endpoints, WebSocket invalidation, responsive React dashboard and metrics.
- TypeScript and Vite build passed. All eight automated tests passed. Edge desktop and mobile smoke checks passed, including an hourly chart regression assertion.
- Two completed 500-job benchmarks with four worker processes. See BENCHMARKS.md.

## Redis and Compose follow-up

- The production build passed. With a temporary Redis 7.4.11 server, all nine tests passed, including shared throttling across two independent API processes. The separate eight-test fallback run passed too.
- Docker Desktop 4.103.0, CLI 29.10.2 and Compose v5.8.1 were already installed per user. Base, cloud and test configurations passed Compose validation.
- After Windows restarted, Docker Engine 29.10.2 ran on WSL 2. The isolated Compose test passed with Redis 7.4.12, PostgreSQL 18.7, Node 24.24.0 and two workers. It verified the login counter, expiry and downloaded CSV analysis. Cleanup removed the test containers, network and volume.
- This PC has 4 GB of RAM, below Docker Desktop's published 8 GB requirement. The verification run used COMPOSE_PARALLEL_LIMIT=1.

## GitHub and cloud deployment

- Published [Siddhi-arch/TaskRelay](https://github.com/Siddhi-arch/TaskRelay) with its reviewed history. Local secrets and test databases remain ignored.
- [GitHub Actions run 52290954387](https://github.com/Siddhi-arch/TaskRelay/actions/runs/52290954387) passed both verification and image publication. The workflow inspected the published Linux image in GitHub Container Registry.
- The Render Blueprint passed Render's JSON schema. The 512 MB hosted application layout passed on Windows Docker Desktop and GitHub's Linux runner with two live workers and a downloaded CSV analysis.
- [The public demo](https://siddhi-arch.github.io/TaskRelay/) uses GitHub Pages and runs jobs in the browser. Render is optional for a separate hosted server deployment. No Render resources were provisioned.
