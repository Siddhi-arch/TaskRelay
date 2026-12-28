# System architecture

```mermaid
flowchart LR
  U[React dashboard] -->|HTTP JSON| A[Express]
  P[API producer] --> A
  A -->|IP counters| R[(Redis)]
  A -->|sessions and commands| D[(PostgreSQL)]
  D -->|LISTEN / NOTIFY| A
  A -->|Socket.IO invalidation| U
  W1[Worker A] <-->|claim renew publish| D
  W2[Worker B] <-->|claim renew publish| D
  W1 --> H[Local allowlisted handlers]
  W2 --> H
```

## Responsibilities

The API validates and records work. Workers poll every 300 ms when idle. Each worker has a process UUID and handles one job at a time. Run more processes to increase parallelism. There is no central worker leader. A worker periodically scans expired claims before taking more work.

Every API replica holds a PostgreSQL LISTEN connection. A trigger sends a constant change signal on committed inserts or state transitions. Each replica coalesces signals over one second. Authorized clients fetch current rows, with a six-second poll for missed events and worker health. No payloads travel in socket notifications. Lost notifications affect freshness only. Heartbeats themselves do not emit signals.

Credentials use salted scrypt. An opaque HttpOnly, SameSite Strict session cookie maps to a SHA-256 digest with an eight-hour expiry. Production adds Secure. JSON mutation routes check supplied Origin. Helmet sets security headers. SQL values are parameterized. Two shared-workspace roles cover reads and operations. A viewer may read sensitive results. No arbitrary plugin, URL, filesystem path or executable is accepted from a job.

## Why this queue

| Choice | Benefit | Cost |
|---|---|---|
| TaskRelay on PostgreSQL | One commit for result, state and history. SQL inspection and recovery | Application owns scheduling, polling, retention and lease correctness |
| Standard Redis-backed [BullMQ](https://docs.bullmq.io/) | Existing Node worker, scheduling, retry and [stalled-job handling](https://docs.bullmq.io/guide/jobs/stalled) | Keeping a separate PostgreSQL job ledger consistent would need coordination or reconciliation |

Redis is useful here for atomic shared rate counters. Losing Redis can disrupt API access, while workers continue using PostgreSQL. A failed PostgreSQL primary interrupts the platform. Use managed failover, backups and a tested restore procedure before accepting business-critical data. High job volume would call for dedicated object storage, retention, aggregate metrics, a connection budget and load testing across hosts.
