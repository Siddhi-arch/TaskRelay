# Interview review

**Why does the API return 202?** It confirms committed acceptance. The caller can inspect the returned ID while workers run separately.

**What if the network drops after submission?** Retry with the same key and identical body. The unique index serializes competing inserts from the same creator. Different keys may create different jobs.

**Why release the row lock before the handler runs?** A long transaction would hold database resources across expensive work and block cancellation. A token checks ownership when the result returns.

**What if the original worker wakes up after recovery?** Its old token cannot update the replacement claim. Both computations might have happened. The artifact row and successful state are committed together.

**Why do we need both heartbeats and leases?** A heartbeat reports process activity. The job lease governs publication rights. A stale worker row alone cannot authorize a retry.

**What happens to a permanently invalid image?** Its processing errors consume attempts. The job becomes dead. Inspect the input, correct it and submit a new job. Manual retry preserves the old input.

**Where could capacity run out?** The queue shares the database with reads, notifications, worker updates and binary results. Watch connection count, write latency, table growth and backlog age. Test with realistic payload sizes before adding workers.

**How would you support actual email?** Use a provider that accepts a durable deduplication key. Store intent and reconcile uncertain sends by job ID. A database transaction alone cannot prevent duplicate remote side effects.
