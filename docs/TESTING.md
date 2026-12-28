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

## Known gaps

No multi-host partition test, failover drill, sustained soak, external email integration, accessibility audit or Docker execution was performed locally. Report measurements separately from guarantees. See [benchmarks](BENCHMARKS.md) and [development log](DEVELOPMENT_LOG.md).
