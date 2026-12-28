import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";
import { io } from "socket.io-client";
import { createClient } from "redis";
import { db } from "../src/db.ts";
import { submission, handle } from "../src/handlers.ts";
import {
  submit,
  claim,
  control,
  finish,
  heartbeat,
  backoff,
  recover,
} from "../src/queue.ts";
const email = "admin@taskrelay.local";
const csv = submission.parse({ kind: "csv", payload: { csv: "a,b\n1,2" } });
const children: ReturnType<typeof spawn>[] = [];
function start(name: string, env: NodeJS.ProcessEnv = process.env) {
  const c = spawn(
    process.execPath,
    ["--import", "tsx", "src/" + name + ".ts"],
    { stdio: ["ignore", "pipe", "inherit"], env },
  );
  children.push(c);
  return c;
}
after(async () => {
  children.forEach((c) => c.kill());
  await db.end();
});
const job = async (id: string) =>
  (await db.query("select * from jobs where id=$1", [id])).rows[0];
async function until(fn: () => Promise<boolean>) {
  const end = Date.now() + 35000;
  while (!(await fn())) {
    assert(Date.now() < end, "timeout");
    await sleep(35);
  }
}
test("strict allowlist and bounded backoff", () => {
  for (const x of [
    { ...csv, kind: "shell" },
    { ...csv, priority: 10 },
    { ...csv, payload: { cmd: "x" } },
  ])
    assert(!submission.safeParse(x).success);
  assert.deepEqual([1, 2, 3, 12].map(backoff), [1, 2, 4, 300]);
});
test("real output for all six handlers", async () => {
  const base64 = (
    await sharp({
      create: { width: 4, height: 4, channels: 3, background: "blue" },
    })
      .png()
      .toBuffer()
  ).toString("base64");
  const run = (kind: typeof csv.kind, payload: unknown) =>
    handle({ kind, payload, id: randomUUID() });
  assert.equal(
    (await sharp((await run("image", { base64, width: 2 })).data).metadata())
      .width,
    2,
  );
  assert.equal(
    JSON.parse((await run("csv", csv.payload)).data.toString()).records,
    1,
  );
  assert(
    JSON.parse(
      (await run("email", { to: email, subject: "Hi" })).data.toString(),
    ).simulated,
  );
  for (const kind of ["invoice", "report", "scheduled_report"] as const)
    assert.equal(
      (
        await run(
          kind,
          kind === "invoice"
            ? { customer: "Acme", cents: 123 }
            : { title: "Sales", lines: [] },
        )
      ).data
        .subarray(0, 4)
        .toString(),
      "%PDF",
    );
});
test("concurrent idempotency and 20 competing consumers", async () => {
  const ids = await Promise.all(
    Array.from({ length: 15 }, () => submit(csv, email, "one")),
  );
  assert.equal(new Set(ids).size, 1);
  await assert.rejects(submit({ ...csv, priority: 1 }, email, "one"));
  const wins = (
    await Promise.all(Array.from({ length: 20 }, () => claim(randomUUID())))
  ).filter(Boolean);
  assert.equal(wins.length, 1);
  await control(ids[0], "cancel", email);
  assert(!(await finish(ids[0], wins[0].token, await handle(wins[0]))));
});
test("priority, delayed jobs, recurrence and renewal", async () => {
  const later = await submit(
    { ...csv, due: new Date(Date.now() + 60000).toISOString() },
    email,
  );
  const low = await submit(csv, email);
  const high = await submit({ ...csv, priority: 9, periodSeconds: 60 }, email);
  const j = await claim(randomUUID());
  assert.equal(j.id, high);
  await sleep(25);
  await heartbeat(j.owner, j.token);
  assert((await job(high)).expires > j.expires);
  await finish(high, j.token, await handle(j));
  assert.equal(
    (await db.query("SELECT * FROM jobs WHERE series=$1", [high])).rowCount,
    1,
  );
  assert.equal((await claim(randomUUID())).id, low);
  assert.equal(await claim(randomUUID()), null);
  for (const id of [low, later]) await control(id, "cancel", email);
});
test("expired lease rejects stale publish, retry succeeds once", async () => {
  const id = await submit(csv, email);
  const old = await claim(randomUUID(), 100);
  await sleep(150);
  assert(!(await finish(id, old.token, await handle(old))));
  assert.equal(
    (await Promise.all([recover(), recover()])).reduce((a, b) => a + b),
    1,
  );
  assert.equal(await claim(randomUUID()), null);
  await sleep(1050);
  const j = await claim(randomUUID());
  assert.equal(j.attempts, 2);
  assert(!(await finish(id, old.token, await handle(old))));
  assert(await finish(id, j.token, await handle(j)));
  assert(!(await finish(id, j.token, await handle(j))));
});
test("dead letter inspection and manual retry", async () => {
  const id = await submit({ ...csv, maxAttempts: 1 }, email);
  const j = await claim(randomUUID());
  await finish(id, j.token, "simulated failure");
  assert.equal((await job(id)).state, "dead");
  await control(id, "retry", email);
  const retry = await claim(randomUUID());
  assert.equal(retry.attempts, 1);
  await finish(id, retry.token, await handle(retry));
});
test("HTTP sessions, viewer denial, validation, authenticated live event and throttling", async () => {
  const server = start("server", {
    ...process.env,
    RATE_LIMIT_PREFIX: randomUUID(),
  });
  await once(server.stdout!, "data", { signal: AbortSignal.timeout(60000) });
  const origin = process.env.ORIGIN!;
  const post = (path: string, data: unknown, cookie = "") =>
    fetch(origin + "/api/" + path, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  const auth = async (email: string, password: string) =>
    (await post("login", { email, password })).headers
      .get("set-cookie")!
      .split(";")[0];
  assert.equal((await post("jobs", csv)).status, 401);
  const viewer = await auth(
    process.env.VIEWER_EMAIL!,
    process.env.VIEWER_PASSWORD!,
  );
  assert.equal((await post("jobs", csv, viewer)).status, 403);
  const cookie = await auth(email, process.env.ADMIN_PASSWORD!);
  assert.equal((await post("jobs", {}, cookie)).status, 400);
  const socket = io(origin, {
    extraHeaders: { cookie, origin },
    transports: ["websocket"],
  });
  try {
    const wait = (event: string) =>
      new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(Error(event + " timeout")), 7000);
        socket.once(event, () => {
          clearTimeout(timer);
          resolve();
        });
      });
    await wait("connect");
    const changed = wait("change");
    const res = await post("jobs", csv, cookie);
    assert.equal(res.status, 202);
    await changed;
    const { id } = await res.json();
    assert.equal(
      (await post("jobs/" + id + "/cancel", {}, cookie)).status,
      204,
    );
    await post("logout", {}, cookie);
    assert.equal((await post("jobs", csv, cookie)).status, 401);
    for (let i = 0; i < 8; i++) await post("login", {});
    assert.equal((await post("login", {})).status, 429);
  } finally {
    socket.close();
    server.kill();
  }
});
if (process.env.TEST_REDIS_URL)
  test("Redis shares the login limit across two APIs and resets it on expiry", async () => {
    const prefix = randomUUID();
    const key = prefix + ":127.0.0.1:true";
    const redis = createClient({
      url: process.env.TEST_REDIS_URL,
      socket: { reconnectStrategy: false },
    });
    await redis.connect();
    const replicas = [3418, 3419].map((PORT) =>
      start("server", {
        ...process.env,
        PORT: String(PORT),
        RATE_LIMIT_PREFIX: prefix,
      }),
    );
    try {
      await Promise.all(
        replicas.map((c) =>
          once(c.stdout!, "data", { signal: AbortSignal.timeout(60000) }),
        ),
      );
      const request = async (port: number) =>
        (
          await fetch("http://127.0.0.1:" + port + "/api/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}",
            signal: AbortSignal.timeout(5000),
          })
        ).status;
      assert.equal(await redis.ping(), "PONG");
      const results = await Promise.all(
        Array.from({ length: 12 }, (_, i) => request(3418 + (i % 2))),
      );
      assert.equal(results.filter((s) => s === 400).length, 10);
      assert.equal(results.filter((s) => s === 429).length, 2);
      assert.equal(await redis.get(key), "12");
      const ttl = await redis.ttl(key);
      assert(ttl > 0 && ttl <= 60);
      await redis.pExpire(key, 100);
      await until(async () => !(await redis.exists(key)));
      assert.equal(await request(3419), 400);
      assert.equal(await redis.get(key), "1");
    } finally {
      replicas.forEach((c) => c.kill());
      redis.destroy();
    }
  });
test("kill actual worker during email, recover on independent process", async () => {
  const id = await submit(
    { ...csv, kind: "email", payload: { to: email, subject: "Recovery" } },
    email,
  );
  const first = start("worker");
  await until(async () => (await job(id)).state === "running");
  first.kill("SIGKILL");
  await once(first, "exit");
  const second = start("worker");
  await until(async () => (await job(id)).state === "succeeded");
  assert.equal((await job(id)).attempts, 2);
  assert.equal(
    (await db.query("select * from artifacts where job=$1", [id])).rowCount,
    1,
  );
  assert.equal(
    (
      await db.query(
        "select * from events where job=$1 and message like 'Lease expired%'",
        [id],
      )
    ).rowCount,
    1,
  );
  second.kill();
});
