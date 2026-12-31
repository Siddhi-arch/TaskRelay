# Do four workers finish faster?

Run `npm run bench` inside TaskRelay. [The benchmark](../test/bench.ts) uses a disposable embedded PostgreSQL cluster. It starts one Node process, waits for registration, submits 500 two-row CSV jobs in batches of ten and waits for completion. It stops that worker and repeats with four processes and a separate batch identifier.

| Workers that claimed jobs | Successes | Attempts | Wall time | Jobs/s | P95 latency |
|---:|---:|---:|---:|---:|---:|
| 1 | 500 | 500 | 2.751 s | 181.73 | 1,803 ms |
| 4 | 500 | 500 | 2.008 s | 249.03 | 748 ms |

One local Windows run with Node 24.16. Throughput includes submission, handling, database writes and completion polling every 25 ms. Startup and HTTP are excluded. P95 means about 95% of jobs finished within that duration from creation. Four workers achieved 1.37 times the throughput in this run. The second trial may benefit from warm caches. Repeat and alternate order before drawing general conclusions.

## Explain the result aloud

**How do workers avoid taking the same job?** [claim](../src/queue.ts) locks a ready row and skips locked rows. The update assigns an owner, a temporary right to work called a lease, and a fresh token. The worker processes the job outside the transaction.

**What if a worker freezes?** Heartbeats stop renewing its lease. Recovery makes the job eligible again. The old worker cannot publish with a stale token. Execution can repeat. The [crash test](../test/test.ts) checks recovery separately from this benchmark.

**Why less than four times faster?** The producer and PostgreSQL are shared. Small jobs still pay for claiming, event logging and saving results. To identify the bottleneck, compare a larger CSV at the same worker counts and measure database time and CPU.

**Practice.** Calculate 500 divided by each wall time. Explain how throughput could improve while some jobs still wait. Point to the two assertions checking active workers and attempts. The public browser demo uses simulated workers.

## Archived four-worker results

A completed Windows run of npm run bench used Node 24.16.0, embedded PostgreSQL 18.7, four independently spawned workers and a local producer. The producer awaited batches of ten transactions until 500 two-record CSVs were inserted. The database started empty. Timing began after all worker registrations and ended when polling observed all 500 successes. Poll interval was 50 ms.

| Observed metric | Result |
|---|---:|
| Submission phase | 3.335 s |
| Total wall time including submission | 3.988 s |
| Completed jobs per second | 125.38 |
| Job latency P50 | 414.88 ms |
| Job latency P95 | 1028.29 ms |
| Job latency P99 | 1079.52 ms |
| Attempts | 500 |
| Distinct claiming processes | 4 |

## Repeat after CSV counting refactor

The same command on revision 2c575a2 processed 500 successes with 500 attempts and four distinct claiming workers. Submission took 1.412 s and total wall time was 2.059 s, or 242.80 jobs/s. P50 was 394.93 ms, P95 was 596.40 ms and P99 was 611.61 ms. Other machine activity was uncontrolled. The two measurements cannot isolate the effect of the code change.

## Interpretation

Latency is PostgreSQL creation through recorded finish. Throughput is 500 divided by elapsed seconds. Handlers, SQL state changes, logs and result writes are included. Both runs exclude HTTP, authentication, Redis, browser, remote networks and startup. No production capacity, speedup or saturation threshold can be inferred. Keep the same payload, worker count, hardware and database durability settings for comparisons. Repeat runs and report variability before sizing a deployment.
