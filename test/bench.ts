import { db } from "../src/db.ts";
import { submit } from "../src/queue.ts";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";

const count = 500;
async function trial(size: number) {
  const creator = "bench-" + size;
  const before = (await db.query("SELECT * FROM workers")).rowCount!;
  const workers = Array.from({ length: size }, () =>
    spawn(process.execPath, ["--import", "tsx", "src/worker.ts"], {
      stdio: "inherit",
    }),
  );
  const exits = workers.map((w) => once(w, "exit"));
  const deadline = Date.now() + 120000;
  async function wait() {
    assert(Date.now() < deadline, "benchmark timed out");
    assert(
      workers.every((w) => w.exitCode === null && !w.signalCode),
      "worker stopped",
    );
    await sleep(25);
  }
  try {
    while ((await db.query("SELECT * FROM workers")).rowCount !== before + size)
      await wait();
    const start = performance.now();
    for (let i = 0; i < count; i += 10) {
      await Promise.all(
        Array.from({ length: 10 }, () =>
          submit(
            {
              kind: "csv",
              payload: { csv: "name,qty\napple,4\npear,2" },
              priority: 5,
              maxAttempts: 3,
            },
            creator,
          ),
        ),
      );
    }
    while (
      (
        await db.query(
          "SELECT id FROM jobs WHERE creator=$1 AND state='succeeded'",
          [creator],
        )
      ).rowCount !== count
    )
      await wait();
    const seconds = (performance.now() - start) / 1000;
    const {
      rows: [stats],
    } = await db.query(
      `
      SELECT sum(attempts)::int attempts,
      percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM finished-created)*1000) p95_ms,
      (SELECT count(distinct split_part(message,' on ',2))::int FROM events JOIN jobs ON jobs.id=events.job
       WHERE creator=$1 AND message LIKE 'Attempt % started on %') active
      FROM jobs WHERE creator=$1`,
      [creator],
    );
    assert.equal(stats.attempts, count);
    assert.equal(stats.active, size);
    return {
      workers: size,
      count,
      seconds,
      jobsPerSecond: count / seconds,
      ...stats,
    };
  } finally {
    workers.forEach((w) => w.kill());
    await Promise.all(exits);
  }
}
try {
  const single = await trial(1);
  const parallel = await trial(4);
  console.table([single, parallel]);
  console.log(
    "Throughput ratio",
    parallel.jobsPerSecond / single.jobsPerSecond,
  );
} finally {
  await db.end();
}
