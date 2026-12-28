import { db } from "./db.ts";
export async function metrics() {
  const [counts, stats, hourly, workers] = await Promise.all([
    db.query("SELECT state,count(*)::int n FROM jobs GROUP BY state"),
    db.query(`SELECT count(*)::int total,
 count(*) FILTER(WHERE state='succeeded')::int ok,
 count(*) FILTER(WHERE state='succeeded' AND finished>now()-interval '1 hour')::int throughput,
 round(percentile_cont(.95) WITHIN GROUP(ORDER BY extract(epoch from finished-created)*1000))::bigint latency
 FROM jobs WHERE state IN ('dead','succeeded') AND finished>now()-interval '24 hours'`),
    db.query(`SELECT date_trunc('hour',finished,'UTC') bucket,count(*) FILTER(WHERE state='succeeded')::int ok,
 count(*) FILTER(WHERE state='dead')::int dead FROM jobs
 WHERE finished>=date_trunc('hour',now(),'UTC')-interval '23 hours' GROUP BY 1 ORDER BY 1`),
    db.query(
      `SELECT w.id,seen,seen>now()-interval '15 seconds' online,j.id job,j.kind FROM workers w LEFT JOIN jobs j ON j.owner=w.id WHERE seen>now()-interval '1 day' ORDER BY seen DESC`,
    ),
  ]);
  return {
    counts: Object.fromEntries(counts.rows.map((x) => [x.state, x.n])),
    ...stats.rows[0],
    hourly: hourly.rows,
    workers: workers.rows,
  };
}
