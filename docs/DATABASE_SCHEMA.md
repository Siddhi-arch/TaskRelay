# PostgreSQL data model

The executable definition is [src/schema.sql](../src/schema.sql). The init command runs it in a transaction under an advisory lock. Re-running initializes missing objects and replaces the notification trigger. Use versioned migrations for future column changes.

```mermaid
erDiagram
 accounts ||--o{ sessions : authenticates
 jobs ||--o{ events : records
 jobs ||--o| artifacts : publishes
 workers |o..o{ jobs : owns
 jobs |o..o{ jobs : schedules
```

| Table | Keys and data |
|---|---|
| accounts | Email primary key, salted password hash, admin or viewer |
| sessions | Token digest primary key, cascading account reference, expiry |
| jobs | UUID, validated kind and JSONB input, creator, deduplication key and fingerprint, state, priority, due and lifecycle timestamps, attempts, budget, token, owner, expiry, error, interval and series root |
| events | Ordered bigserial sequence, job foreign key, clock timestamp and message |
| artifacts | One bytea result and MIME type per job primary key |
| workers | Process UUID and last seen timestamp |

Owner, creator and series are logical references. Worker records may disappear independently. Jobs retain audit text. Artifacts and events cascade with job deletion. Partial ready and expired indexes target polling. Other indexes support history, completion windows and event lookup. JSON payload search is intentionally excluded.

The metrics endpoint uses current job rows. Throughput counts successful jobs in a rolling hour. The success denominator is succeeded plus dead in 24 hours. P95 includes schedule delay and retries from creation to terminal finish. The activity chart uses the current hour and 23 prior clock hours. Manual retries can change historical totals. Events retain the prior outcomes. Data retention and partitioning are manual.
