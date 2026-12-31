import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { db } from "./db.ts";
import { heartbeat, claim, finish, recover } from "./queue.ts";
import { handle } from "./handlers.ts";
const id = randomUUID();
let stop = false,
  token: string | undefined;
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => {
    stop = true;
  });
const beat = () => heartbeat(id, token).catch((e) => console.error(e.message));
await beat();
console.log("Worker online", id);
const timer = setInterval(beat, 4000);
// Recover abandoned jobs before taking the next ready job.
while (!stop) {
  try {
    await recover();
    const job = await claim(id);
    if (!job) {
      await sleep(300);
      continue;
    }
    token = job.token;
    const result = await handle(job).catch((e: Error) =>
      e.message.slice(0, 240),
    );
    await finish(job.id, job.token, result);
  } catch (e) {
    console.error(e);
    await sleep(1000);
  } finally {
    token = undefined;
  }
}
clearInterval(timer);
await db.end();
