# Verification guide

Install dependencies with npm ci. Run npm run build, npm test, npm run browser and npm run bench sequentially. Test and browser commands use API port 3417. Each run initializes a separate disposable PostgreSQL directory inside .local and generates fresh credentials. They override DATABASE_URL. Do not point TEST_REDIS_URL at a shared production service. CI uses a new Redis service. Local tests use in-memory counters by default.

## Automated coverage

| Scenario | Assertion |
|---|---|
| Input and delay | Reject arbitrary kind, bad priority and wrong payload. Check bounded exponential delays |
| Handlers | Verify PDF headers, CSV record count, PNG dimensions and simulated receipt |
| Contention | Fifteen same-key submissions yield one ID. Twenty claim calls compete through the pool. Only one wins and cancellation fences it |
| Priority and schedule | Higher priority wins, future work waits, recurrence creates a successor and renewal extends the lease |
| Lease expiry | Two recovery calls transition one expired job. Reject old tokens before and after reassignment and reject repeat completion |
| Dead letters | Exhaust one attempt, manually retry and complete |
| HTTP and socket | Require login, deny viewer writes, validate inputs, receive change, revoke session, enforce rate limits |
| Process crash | Kill a worker after observing running on a simulated email. A second process reclaims after expiry, producing two attempts, one expiry event and one artifact |

The pool defaults to ten PostgreSQL connections. Twenty simultaneous claim requests queue through that pool. The four-process benchmark separately checks participation by counting distinct worker IDs in start events.

The browser script uses headless Microsoft Edge on Windows. Elsewhere install Chromium with npx playwright install --with-deps chromium. It exercises login, live connection, PDF submission and download, chart rendering, viewport width, navigation and logout. Screenshots are saved under .local/. The build serves the bundled dashboard, so rebuild before browser runs.

## Redis and Compose verification on Windows

| Check | Observed outcome |
|---|---|
| npm run build | Passed TypeScript and Vite |
| npm test with TEST_REDIS_URL | 9 passed, 0 failed, 32.26 seconds of reported test time |
| npm test without Redis | 8 passed, 0 failed, 30.06 seconds of reported test time |
| Redis 7.4.11 | PONG, shared count of 12, positive TTL at most 60 seconds, counter reset to 1 after expiry |
| Compose v5.8.1 config | Base, cloud and isolated test files passed. Cloud publishes only ports 80 and 443. Test API binds loopback with a dynamic port |
| npm run test:compose | Exited 1 at Docker Engine preflight. The Docker named pipe was unavailable. No container build, startup or result assertions ran |

The test used the [Redis 7.4.11 Windows community port](https://github.com/redis-windows/redis-windows/releases/tag/7.4.11), x64 Cygwin without a service. Its ZIP matched the published SHA-256 digest `835999942bbef27e2b01f4a36955522cf19fff6511e67bbfe3fee322f6586705`. The process bound only to loopback, used no disk persistence and shut down after testing. The Redis container image remains untested locally.

To repeat against a dedicated disposable Redis server on port 6379, run these PowerShell commands from TaskRelay.

```powershell
$env:TEST_REDIS_URL = 'redis://127.0.0.1:6379'
try { npm.cmd test } finally { Remove-Item Env:TEST_REDIS_URL }
```

The additional test starts API processes on 3418 and 3419. It alternates 12 simultaneous invalid JSON-object login attempts between them. Ten reached input validation (400) and two were rate limited (429). The test inspects Redis directly, verifies the initial TTL, shortens only its unique key's remaining lifetime to 100 ms, waits for expiry and verifies a fresh request reaches validation. It does not wait a full minute. The two processes share a random RATE_LIMIT_PREFIX so repeated runs cannot consume one another's limits.

Run `npm run test:compose` with a working Linux Docker engine. It validates configurations, uses a randomly named project, generates temporary credentials and checks Redis PING, API health, login counter expiry metadata, two online workers, a submitted CSV job and its downloaded two-record analysis. Cleanup targets the temporary project and its volumes. The normal TaskRelay data volume is separate.

## Known gaps

No multi-host partition test, failover drill, sustained soak, external email integration, accessibility audit or Docker execution was performed locally. Report measurements separately from guarantees. See [benchmarks](BENCHMARKS.md) and [development log](DEVELOPMENT_LOG.md).
