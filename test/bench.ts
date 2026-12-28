import { db } from "../src/db.ts";
import { submit } from "../src/queue.ts";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
const count = 500;
const workers = Array.from({ length: 4 }, () =>
  spawn(process.execPath, ["--import", "tsx", "src/worker.ts"], {
    stdio: "inherit",
  }),
);
try {
  const until = Date.now() + 120000;
  while ((await db.query("SELECT * FROM workers")).rowCount !== 4) {
    assert(Date.now() < until);
    await sleep(100);
  }
  const start = performance.now();
  for (let i = 0; i < count; i += 10)
    await Promise.all(
      Array.from({ length: 10 }, () =>
        submit(
          {
            kind: "csv",
            payload: { csv: "name,qty\napple,4\npear,2" },
            priority: 5,
            maxAttempts: 3,
          },
          "bench",
        ),
      ),
    );
  const submitted = performance.now() - start;
  while (
    (await db.query("SELECT count(*) n FROM jobs WHERE state='succeeded'"))
      .rows[0].n != count
  ) {
    assert(Date.now() < until);
    await sleep(50);
  }
  const elapsed = performance.now() - start;
  console.log({
    count,
    submitted,
    elapsed,
    jobsPerSecond: (count * 1000) / elapsed,
    ...(
      await db.query(
        `SELECT percentile_cont(array[0.5,0.95,0.99]) WITHIN GROUP(ORDER BY extract(epoch from finished-created)*1000) latency_ms,sum(attempts) attempts, count(distinct split_part(message,' on ',2)) filter(where message like 'Attempt%') active FROM jobs JOIN events ON events.job=jobs.id WHERE message LIKE 'Attempt%'`,
      )
    ).rows[0],
  });
} finally {
  workers.forEach((w) => w.kill());
  await db.end();
}
