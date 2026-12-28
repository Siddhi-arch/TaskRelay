# Local queue benchmark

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
