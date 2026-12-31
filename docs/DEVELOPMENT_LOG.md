# Building TaskRelay from an empty folder

This is the implementation order, reconstructed from the work session and Git history. The first commits group related files. Read the files alongside this log. Use `git show --stat 4a6776e` to see a checkpoint or `git show 90f74ff:src/queue.ts` to read an earlier version of one file.

## 1. Set up an isolated project

I created TaskRelay in the placement workspace, initialized Git on main and created package.json with npm. Node 24 and Git were available. Docker, PostgreSQL command line tools and Redis were missing from PATH. I chose embedded PostgreSQL for local runs so competing sessions would exercise genuine database locks. The production stack uses separate containers.

I added .gitignore before generating secrets, AGENTS.md to preserve the queue rules, tsconfig.json for strict type checking and docs/PROGRESS.md. npm first failed to resolve its registry from the sandbox. An approved installation succeeded. The initial npm default for the PostgreSQL wrapper pointed at version 19. I inspected published tags and pinned embedded-postgres 18.7.0-beta.19, a prerelease wrapper shipping PostgreSQL 18.7. The lockfile records the resolved dependency graph.

## 2. Define data and allowed work (4a6776e)

I started with src/schema.sql because the API and workers need to agree on what a job means. A job row represents a logical request across attempts. Events record transitions. Artifacts hold final bytes. Sessions and accounts are separate from job ownership. The notification trigger supplies a refresh signal after changes.

In src/db.ts, db is the connection pool. tx checks out one connection for BEGIN, operations and COMMIT, rolls back on errors and releases in finally. A transaction must stay on one connection. migrate applies the schema under an advisory lock. HttpError carries expected HTTP failures.

In src/handlers.ts, submission validates the outer fields and selects a strict payload validator by kind. handle dispatches a fixed switch. PDFKit builds reports and invoices in memory. csv-parse reads CSV and the handler counts records and non-empty cells. Sharp checks input dimensions and resizes PNG or JPEG. Email waits briefly and returns a JSON receipt. The worker never interprets input as a shell command or executable. Handlers return bytes to the queue so publishing them can share a transaction with the successful state.

## 3. Build the queue before the HTTP interface (90f74ff)

In src/queue.ts, submit stores the job and its first event. An optional per-account key lets a client repeat a request after losing the response. PostgreSQL serializes competing inserts. A fingerprint detects conflicting reuse.

claim selects a due row in priority order with FOR UPDATE SKIP LOCKED. The same SQL statement writes a fresh owner, random lease token, expiry and incremented attempt. The transaction also schedules the next recurring occurrence when applicable. Only a successfully committed claim reaches handle. Keeping expensive computation outside this transaction frees the connection and allows cancellation.

heartbeat refreshes worker visibility and a live lease. finish checks the lease again under lock. On success it inserts a single artifact, records completion and clears ownership. On handler error failed computes the delay with backoff and either makes the job retryable or records a dead letter. recover runs the same logic for expired claims. control handles cancellation and manual retry with a conditional update to prevent invalid transitions.

In src/worker.ts the loop checks recovery, claims one job, calls handle and passes its result to finish. An independent interval renews the lease. A second process runs exactly the same program against the same tables. No JavaScript variable is shared across workers. PostgreSQL coordinates them.

## 4. Expose the system (90f74ff)

src/auth.ts provisions accounts and implements login and session lookup. The database stores a salted password hash and a digest of each random session token. src/init.ts runs migrate and provisions configured accounts without changing existing users. src/metrics.ts queries states, percentiles, hourly outcomes and worker health.

src/server.ts wires Express to a Node HTTP server and attaches Socket.IO. Request order is origin and content-type checks, rate limits, JSON parsing, session and role checks, route-specific validation and database work. Login runs before the session requirement. Unexpected server errors return a generic message. Shared Redis counters use one atomic Lua operation. Local mode has a memory fallback when Redis is unconfigured.

I selected PostgreSQL notifications because a job transaction can announce its own committed state change. The API broadcasts a small change event. The browser requests fresh authorized data. This avoids maintaining a second queue in Redis. See ARCHITECTURE.md for the comparison with BullMQ. Vite and Tailwind configuration and index.html prepared the browser entry point.

## 5. Get real processes running (90f74ff and ae17d39)

scripts/local.ts initializes a development cluster or creates a disposable test cluster. It starts src/init.ts as a separate process before starting the application. The first Windows probes exposed a shutdown issue with the wrapper's taskkill command. An abandoned probe occupied the benchmark port. I stopped the verified probe processes, added a Windows pg_ctl shutdown path and changed test database ports to randomly chosen high ports. The Windows adapter depends on the pinned wrapper's internal process handle. Recheck it during upgrades. The two commits share a subject because an earlier command completed late. ae17d39 is the small port adjustment.

## 6. Prove failure behavior before polishing the UI (eb11b10)

test/bench.ts starts four actual workers, waits for registration, submits 500 small CSV jobs and computes timings. test/test.ts uses Node's test runner and strict assertions. The tests race duplicate submissions and claims, manipulate short leases and verify stale publication is rejected. The process test kills a real worker while a simulated email is running. It waits for the next process to recover the job and checks the attempt count, expiry event and artifact count.

One run under concurrent startup load timed out waiting for the HTTP process after 20 seconds. The readiness allowance was extended to 60 seconds. A Socket.IO client has its own event interface, so the tests use an explicit timeout promise for socket events. Two full runs passed all eight tests. The later test runner reported 50.37 seconds, excluding cluster initialization. The initial complete benchmark recorded 500 successes in 3.988 seconds. See BENCHMARKS.md for scope and reruns.

## 7. Connect the dashboard (eb11b10)

src/ui.tsx contains App for sign-in, Dashboard for queries and navigation, Chart and Workers for monitoring, and Modal and Create for details and submission. React state tracks filters, pagination and the selected job. The create form supplies editable payload examples and generates a request key retained across retries until an input changes. src/ui.css adds the responsive layout to Tailwind. I formatted the sources with Prettier, expanded type checking to the launcher and simplified CSV counting to a single row traversal.

test/browser.ts drives a built dashboard with Playwright. The sandbox prevented Edge from launching its temporary profile. An approved headless run passed sign-in, live connection, report creation, download, desktop and mobile checks and logout.

## 8. Package and check deployment (0e76440)

Dockerfile builds the frontend and runs Node as a non-root user. compose.yaml starts the database, Redis, one-shot schema initialization, API and two workers. compose.cloud.yaml adds a Caddy HTTPS proxy and production settings. scripts/env.mjs generates secrets without overwriting an existing file. The GitHub Actions workflow verifies changes and publishes a commit-tagged image after a passing main push. No remote repository or cloud host was connected. Container and Redis checks remain for CI.

## 9. Correct the time-zone discrepancy (2c575a2)

The first desktop screenshot showed a successful download and an empty chart. The server truncated hours in a half-hour-offset zone while JavaScript matched whole UTC hours. src/metrics.ts now groups by UTC hour. Chart converts each boundary to the actual local time, including minutes. test/browser.ts waits for a visible bar for one success. The rebuild and updated Edge run passed.

## 10. Verify Redis and prepare container checks (423bc5f)

The original shell could not find Docker. Inspecting the user installation revealed Docker Desktop 4.103.0, CLI 29.10.2 and Compose v5.8.1. I used the existing binaries and generated the ignored .env once. Firmware virtualization was enabled, but the hypervisor was inactive. WSL reported its VM could not start. I enabled Windows Virtual Machine Platform with the no-restart option. Windows returned 3010. The computer has 4 GB physical memory, below Docker Desktop's listed 8 GB minimum.

I verified a portable Redis 7.4.11 archive against the release digest and ran the server locally on a temporary loopback port. The original HTTP test could pass with in-memory throttling. To prove shared state, I added a test in test/test.ts that starts two separate servers, distributes twelve requests across them, reads the counter directly from Redis and exercises expiry. src/server.ts accepts a shared RATE_LIMIT_PREFIX. The production default remains relay. Tests use a unique prefix per scenario to avoid counters left by previous runs.

The build passed. The Redis suite passed 9/9 in 32.26 seconds and the fallback suite passed 8/8 in 30.06 seconds. The portable Redis process shut down cleanly. No Windows Redis service was installed.

In compose.yaml I gave the shared application image a single build definition on migrate. The API and workers reuse that image. test/compose.yaml gives verification a dynamic loopback port. scripts/compose-check.mjs validates all configurations and checks for an engine before creating an isolated project. The GitHub Actions workflow now runs this same command. All three configurations validated. The engine probe failed because the Docker named pipe was absent. The next checkpoint after a Windows restart is npm run test:compose. The native Redis result covers the application integration only.

## 11. Run the container stack after restart

After Windows restarted, HypervisorPresent was true and docker-desktop ran as a WSL 2 distribution. Docker Desktop spent several minutes initializing its disk before Engine 29.10.2 responded. I used COMPOSE_PARALLEL_LIMIT=1 to reduce concurrent Compose operations on the 4 GB host.

I ran npm run test:compose against revision 7a242ca. Compose v5.8.1 validated the base, cloud and test configurations. The Dockerfile installed dependencies and completed npm run build, including TypeScript and the Vite bundle. The isolated project ran Node 24.24.0, PostgreSQL 18.7 and Redis 7.4.12. The migration command finished successfully, then the API and two worker processes came online.

The script authenticated through the API and read the resulting Redis counter directly. It observed PONG, count 1 and a positive expiry within 60 seconds. It submitted a two-record CSV, observed two live worker heartbeats and a successful job, then downloaded the analysis and verified its record count. The command exited 0. I checked the project label after cleanup and found no remaining containers, volumes or networks. The separate native npm test run passed 8/8 in 33.93 seconds, including worker crash recovery.

The restart resolved the original engine failure. No runtime code change was required after reboot. The test used a temporary loopback port and fresh credentials. The public cloud overlay was validated without deploying a public service.

## 12. Publish and test the hosted layout (16f922c)

I reviewed tracked paths and historical secret-pattern matches before publishing. The PostgreSQL URL matches in early launcher revisions were expressions that use random credentials at runtime. The actual secrets and temporary test databases stayed outside Git. After explicit approval for public history, I created [Siddhi-arch/TaskRelay](https://github.com/Siddhi-arch/TaskRelay) and pushed main.

The free web plan has no separate free worker service. In src/hosted.mjs, the launcher takes the provider's HTTPS URL as the allowed origin, waits for database initialization, removes bootstrap account passwords from the child environment and starts the API and two separate workers. A child failure terminates the group so the hosting platform can restart it. This preserves the database claim algorithm but ties worker availability to the web service's lifecycle. Scheduled work pauses during sleep.

render.yaml specifies free plans for the web service, Postgres and Key Value. The two data services use private connections. I checked the manifest against Render's published schema. test/hosted.yaml and scripts/compose-check.mjs replicate this process layout locally with a 512 MB application memory limit. Both local Docker and GitHub Actions passed the hosted test.

## 13. Diagnose and verify the image release (1c53414)

[Run 52290279084](https://github.com/Siddhi-arch/TaskRelay/actions/runs/52290279084) passed the verification job but the registry denied final publication after uploading layers. I changed .github/workflows/ci.yml to publish via Buildx with repository and revision labels and inspect the resulting registry manifest. [Run 52290954387](https://github.com/Siddhi-arch/TaskRelay/actions/runs/52290954387) passed both jobs. Its published image digest was `sha256:9d5e667e9d8ecc8433f2e0e864b378d82d8f21e6472031fc55cb849cfa92bf2b`. The registry did not identify which change resolved the denial.

The Render deployment uses source from GitHub. Provisioning still requires workspace authorization and a free-plan review. No public application endpoint was available for testing at this checkpoint.

## 14. Publish an interactive GitHub Pages demo

The original deployment needed another account for a public server. The requested portfolio approach uses GitHub Pages. I moved request validation to src/input.ts and kept the existing Node handlers for the full service. A separate Vite pages mode in src/ui.tsx chooses a local adapter instead of HTTP and WebSockets. src/demo.ts seeds illustrative history, orders eligible jobs by priority and assigns them to two Web Workers. src/demo-worker.ts creates the downloadable artifacts with browser libraries. The demo makes retries visible and includes a one-click failure scenario. The database, authentication, Redis and leases remain in the server deployment.

scripts/test-pages.mjs caught a timing issue when switching from the overview to dead letters. I cleared stale rows on navigation and made the test wait for a dead row. The full Edge run then passed all six downloads, the automatic retry scenario, manual retry, cancellation of a recurring successor and mobile width checks. The native suite passed 8/8 in 31.21 seconds. GitHub Actions builds the demo, runs its Chromium test and publishes only the static artifact to the github-pages environment.

## Follow one request through the code

```mermaid
sequenceDiagram
 participant B as Browser
 participant A as API
 participant D as PostgreSQL
 participant W as Worker
 B->>A: POST /api/jobs with cookie and key
 A->>D: submit and log in one transaction
 D-->>A: Committed UUID
 A-->>B: 202 accepted
 W->>D: claim due row and commit token
 W->>W: handle typed payload
 W->>D: finish with token and result
 D-->>A: Committed state change
 A-->>B: Socket.IO change
 B->>A: GET job and result
 A->>D: Read committed output
 A-->>B: Attachment
```

When studying the failure path, trace the same sequence until claim. Skip finish, let the lease expire, then follow recover, failed, backoff and another claim. Notice why a token belongs to one attempt and the job UUID survives all attempts. A single published artifact does not imply exactly-once computation.

## Remaining boundaries

Run tests sequentially because the HTTP checks share a port. Local counters reset on restart. Sessions, jobs and artifacts share one workspace. The dashboard measures current outcomes, and manual retry changes historical aggregates. Recurrence is interval-based, with a pending successor created on claim. Scheduled reports render supplied lines. No external mail is delivered. PostgreSQL and host failover, real provider deduplication, retention and large-file object storage are future work.

## Simplified local build · December 2026

The local launcher and Compose run one worker by default. Recovery runs before claiming a job. The database still checks the current token and expiry on completion. In-memory limits apply to a single API. Removed the hosted service variants, image release job and four-worker benchmark command.

Node 24 build, eight PostgreSQL tests, browser smoke and Pages smoke passed. The forced worker crash test completed on a replacement process. The browser demo retains two simulated workers. Compose configuration validated locally. Container startup and remote deployment were not tested.

## Worker comparison

The local default remains one worker. Run npm run bench with Node 24 for a disposable PostgreSQL comparison. Build and eight tests passed, including worker process termination and recovery. The benchmark observed 181.73 and 249.03 jobs/s with one and four workers. All 500 jobs in each trial completed on their first attempt. See [method and limitations](BENCHMARKS.md).

## Placement portfolio release

Rebuilt the main and browser bundles. All eight local tests passed. The walkthrough compares the recorded one-worker and four-worker runs and labels local browser processing separately.
