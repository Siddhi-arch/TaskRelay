import type { PoolClient } from "pg";
import { createHash } from "node:crypto";
import { db, tx, HttpError } from "./db.ts";
import type { Input } from "./handlers.ts";
export const lease = 15000;
export const backoff = (attempt: number) => Math.min(300, 2 ** (attempt - 1));
export const log = (c: PoolClient, id: string, msg: string) =>
  c.query("INSERT INTO events(job,message) VALUES($1,$2)", [id, msg]);
export function submit(x: Input, email: string, key?: string) {
  const hash = createHash("sha256").update(JSON.stringify(x)).digest("hex");
  return tx(async (c) => {
    const {
      rows: [job],
    } = await c.query(
      `INSERT INTO jobs(kind,payload,priority,max_attempts,due,period_seconds,creator,request_key,fingerprint)
 VALUES($1,$2,$3,$4,coalesce($5,now()),$6,$7,$8,$9)
 ON CONFLICT(creator,request_key) DO NOTHING RETURNING id`,
      [
        x.kind,
        x.payload,
        x.priority,
        x.maxAttempts,
        x.due,
        x.periodSeconds,
        email,
        key,
        hash,
      ],
    );
    if (job) {
      await log(c, job.id, "Submitted by " + email);
      return job.id as string;
    }
    const {
      rows: [old],
    } = await c.query(
      "SELECT id,fingerprint FROM jobs WHERE creator=$1 AND request_key=$2",
      [email, key],
    );
    if (old.fingerprint !== hash)
      throw new HttpError(409, "Key already used for another request");
    return old.id as string;
  });
}
export function claim(worker: string, ms = lease) {
  return tx(async (c) => {
    const {
      rows: [j],
    } = await c.query(
      `WITH ready AS (
 SELECT id FROM jobs WHERE state IN ('queued','retrying') AND due<=now()
 ORDER BY priority DESC,due,created,id LIMIT 1 FOR UPDATE SKIP LOCKED)
 UPDATE jobs j SET state='running',attempts=attempts+1,started=clock_timestamp(),owner=$1,token=gen_random_uuid(),
 expires=clock_timestamp()+$2*interval '1 millisecond' FROM ready WHERE j.id=ready.id RETURNING j.*`,
      [worker, ms],
    );
    if (!j) return null;
    await log(c, j.id, "Attempt " + j.attempts + " started on " + worker);
    if (j.period_seconds) {
      const {
        rows: [next],
      } = await c.query(
        `INSERT INTO jobs(kind,payload,priority,max_attempts,due,period_seconds,creator,series)
 SELECT kind,payload,priority,max_attempts,now()+period_seconds*interval '1 second',period_seconds,creator,coalesce(series,id)
 FROM jobs WHERE id=$1 RETURNING id`,
        [j.id],
      );
      await c.query("UPDATE jobs SET period_seconds=null WHERE id=$1", [j.id]);
      await log(c, next.id, "Scheduled from " + j.id);
    }
    return j;
  });
}
export async function heartbeat(worker: string, token?: string) {
  await db.query(
    "INSERT INTO workers(id) VALUES($1) ON CONFLICT(id) DO UPDATE SET seen=now()",
    [worker],
  );
  if (token)
    await db.query(
      `UPDATE jobs SET expires=clock_timestamp()+$3*interval '1 millisecond'
 WHERE owner=$1 AND token=$2 AND state='running' AND expires>clock_timestamp()`,
      [worker, token, lease],
    );
}
const clear = "owner=null,token=null,expires=null";
async function failed(c: PoolClient, j: any, error: string) {
  const dead = j.attempts >= j.max_attempts;
  const wait = backoff(j.attempts);
  await c.query(
    `UPDATE jobs SET ${clear},state=$2,error=$3,due=now()+$4*interval '1 second',
 finished=CASE WHEN $5 THEN now() END WHERE id=$1`,
    [j.id, dead ? "dead" : "retrying", error, wait, dead],
  );
  await log(
    c,
    j.id,
    error + (dead ? " · dead letter" : " · retry in " + wait + "s"),
  );
}
export function recover() {
  return tx(async (c) => {
    const { rows } = await c.query(
      "SELECT id,attempts,max_attempts FROM jobs WHERE state='running' AND expires<=now() LIMIT 25 FOR UPDATE SKIP LOCKED",
    );
    for (const j of rows) await failed(c, j, "Lease expired");
    return rows.length;
  });
}
export function finish(
  id: string,
  token: string,
  result: { mime: string; data: Buffer } | string,
) {
  return tx(async (c) => {
    const {
      rows: [j],
    } = await c.query(
      "SELECT * FROM jobs WHERE id=$1 AND token=$2 AND state='running' AND expires>clock_timestamp() FOR UPDATE",
      [id, token],
    );
    if (!j) return false;
    if (typeof result === "string") await failed(c, j, result);
    else {
      await c.query("INSERT INTO artifacts VALUES($1,$2,$3)", [
        id,
        result.mime,
        result.data,
      ]);
      await c.query(
        `UPDATE jobs SET ${clear},state='succeeded',error=null,finished=clock_timestamp() WHERE id=$1`,
        [id],
      );
      await log(c, id, "Completed · " + result.data.length + " bytes");
    }
    return true;
  });
}
export function control(id: string, action: "cancel" | "retry", email: string) {
  return tx(async (c) => {
    const update =
      action === "cancel"
        ? `${clear},state='cancelled',finished=now() WHERE id=$1 AND state IN ('queued','running','retrying')`
        : "state='queued',attempts=0,due=now(),started=null,finished=null,error=null WHERE id=$1 AND state='dead'";
    if (!(await c.query("UPDATE jobs SET " + update, [id])).rowCount)
      throw new HttpError(409, "Job missing or state changed");
    await log(c, id, action + " by " + email);
  });
}
