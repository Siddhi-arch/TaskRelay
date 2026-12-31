# TaskRelay for SDE interviews

**TaskRelay | TypeScript, Node.js, PostgreSQL, React, Socket.IO**

- Built a background queue with transactional claims, renewable leases, retry delays and dead-letter recovery.
- Tested worker failure by killing a live process and verifying two attempts produced one stored result.
- Compared 500 CSV jobs per trial on a local database. Four workers processed 249 jobs/s versus 182 with one worker.

## A two-minute demonstration

Open the [browser demo](https://siddhi-arch.github.io/TaskRelay/) and select **Try auto-retry**. Show both attempts in the event history, then open a dead letter and retry it manually. Download a PDF result. The public demo uses simulated jobs in browser workers.

For the backend, open [claim and finish](../src/queue.ts). Explain how a row lock prevents two claims at once and why the token must still match when saving the result. Run `npm test` to demonstrate process recovery and `npm run bench` to compare throughput. State the [measurement limits](BENCHMARKS.md) when presenting results. External side effects would require their own idempotency guarantees.
