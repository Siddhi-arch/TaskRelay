# Queue semantics

```mermaid
stateDiagram-v2
 [*] --> queued
 queued --> running: atomic claim
 retrying --> running: due
 running --> retrying: error or expired lease
 running --> dead: attempts exhausted
 dead --> queued: manual retry
 running --> succeeded: fenced publish
 running --> cancelled
 queued --> cancelled
 retrying --> cancelled
```

**At-least-once attempt model with finite retries.** Once the submit transaction commits, an eligible job can be delivered again after a crash. Execution can overlap if an old process resumes after a pause. Attempts count claims, including a crash before handler entry. Exhaustion can therefore produce a dead letter without any completed handler. Progress assumes a working database, available workers and an eventual share of capacity.

1. A producer may supply an Idempotency-Key. The database enforces uniqueness per creator. Conflicts read the stored request fingerprint, returning the existing ID or HTTP 409. The hash uses JSON.stringify after outer validation. Keep payload key order stable on retries. Keys are retained with jobs.
2. A short transaction takes the highest priority eligible row (9 first, then due time, creation and ID). [FOR UPDATE SKIP LOCKED](https://www.postgresql.org/docs/18/sql-select.html) lets competitors bypass locked candidates. It updates the state, increments attempts, assigns a fresh token and 15-second expiry, logs the attempt and commits. Execution runs outside the transaction. Strict priority can starve low-priority jobs.
3. On first claim of a recurring job, the same transaction creates one successor due one interval after the actual claim and clears the current interval. Retries cannot fork the chain. Missed intervals coalesce. Long jobs may overlap. Cancel the pending successor to stop future runs. Cancelling the running occurrence alone leaves that successor intact.
4. Every four seconds the worker updates its liveness row and extends only an unexpired matching claim. The completion transaction locks the row only for its current, unexpired token. The artifact primary key and atomic commit bound published output to one per ID. PDF bytes may change between computations. Simulated email publishes a receipt only. A real external provider would require a stable provider-side idempotency key and reconciliation of ambiguous responses.
5. Errors and expired claims consume the same retry budget. Delay in seconds is min(300, 2^(attempt−1)). With the API maximum of eight attempts the longest automatic delay is 64 seconds. Idle or newly free workers sweep up to 25 expired rows roughly every two seconds. Recovery time depends on worker availability. Manual retry resets attempts on a dead row and retains events.
6. Cancellation of queued, retrying or running rows atomically clears ownership. An in-flight computation may finish locally. Its publication will be rejected. The first terminal update to acquire the row wins. A conflicting control action returns 409. There is no forced interruption of CPU work or reversal of external effects.

Worker liveness is advisory. A worker is offline after 15 seconds without a beat and disappears from the dashboard after 24 hours. Lease expiry is evaluated on the database clock. An indefinitely hung asynchronous handler that still renews needs an external watchdog. Production hardening should include execution deadlines and resource limits.
