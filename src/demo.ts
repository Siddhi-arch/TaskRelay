import { submission, type Input } from "./input.ts";

type DemoJob = {
  id: string;
  kind: Input["kind"];
  payload: Input["payload"];
  priority: number;
  attempts: number;
  max_attempts: number;
  state: "queued" | "retrying" | "running" | "succeeded" | "cancelled" | "dead";
  created: string;
  due: string;
  period_seconds?: number;
  finished?: number;
  events: { at: string; message: string }[];
  artifact?: Blob;
  failOnce?: boolean;
  sample?: boolean;
};
const jobs: DemoJob[] = [];
const keys = new Map<string, string>();
const iso = (time = Date.now()) => new Date(time).toISOString();
const update = () => window.dispatchEvent(new Event("demo-change"));
function log(j: DemoJob, message: string, time = Date.now()) {
  j.events.push({ at: iso(time), message });
}
function enqueue(x: Input, time = Date.now()) {
  const j: DemoJob = {
    id: crypto.randomUUID(),
    kind: x.kind,
    payload: x.payload,
    priority: x.priority,
    attempts: 0,
    max_attempts: x.maxAttempts,
    state: "queued",
    created: iso(time),
    due: x.due || iso(time),
    period_seconds: x.periodSeconds,
    events: [],
  };
  log(j, "Queued in this browser tab", time);
  jobs.unshift(j);
  return j;
}
const examples = [
  {
    kind: "report",
    payload: {
      title: "Weekly performance",
      lines: ["Orders processed: 128", "New clients: 12"],
    },
  },
  { kind: "csv", payload: { csv: "product,units\nPaper,12\nPens,4" } },
  { kind: "invoice", payload: { customer: "Studio North", cents: 45900 } },
  {
    kind: "email",
    payload: { to: "sample@example.com", subject: "Order confirmation" },
  },
] as const;
// Synthetic history makes the chart and dead-letter inspection usable on first visit.
const now = Date.now();
for (let hour = 23; hour >= 0; hour--) {
  const count = [
    4, 6, 3, 7, 10, 5, 8, 12, 9, 4, 7, 11, 14, 9, 6, 8, 11, 6, 10, 13, 8, 6, 9,
    5,
  ][23 - hour];
  for (let i = 0; i < count; i++) {
    const finished =
      now -
      hour * 3600000 -
      (count - i) * Math.min(120000, Math.floor((now % 3600000) / count));
    const duration = 550 + ((hour * 223 + i * 177) % 1600);
    const dead = i === 0 && [0, 7, 15].includes(hour);
    const j = enqueue(
      submission.parse({
        ...examples[dead ? 3 : (hour + i) % 4],
        priority: 2 + ((hour + i) % 8),
      }),
      finished - duration,
    );
    j.sample = true;
    j.state = dead ? "dead" : "succeeded";
    j.finished = finished;
    j.attempts = dead ? 3 : 1;
    j.events[0].message = "Sample history · " + j.kind;
    log(
      j,
      dead ? "Simulated timeout · retry limit reached" : "Sample job completed",
      finished,
    );
  }
}
function makeWorker() {
  return new Worker(new URL("./demo-worker.ts", import.meta.url), {
    type: "module",
  });
}
function run(worker: Worker, job: DemoJob): Promise<Blob> {
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) =>
      data.error ? reject(Error(data.error)) : resolve(data.blob);
    worker.onerror = () => reject(Error("Browser worker unavailable"));
    worker.postMessage({ kind: job.kind, payload: job.payload, id: job.id });
  });
}
const slots = Array.from({ length: 2 }, () => ({
  id: crypto.randomUUID(),
  worker: makeWorker(),
  job: null as DemoJob | null,
  seen: iso(),
}));
async function claim(slot: (typeof slots)[number], j: DemoJob) {
  slot.job = j;
  j.state = "running";
  j.attempts++;
  log(j, "Attempt " + j.attempts + " on worker-" + slot.id.slice(0, 7));
  if (j.period_seconds) {
    const period = j.period_seconds;
    j.period_seconds = undefined;
    enqueue({
      kind: j.kind,
      payload: j.payload,
      maxAttempts: j.max_attempts,
      priority: j.priority,
      due: iso(Date.now() + period * 1000),
      periodSeconds: period,
    });
  }
  update();
  try {
    await new Promise((resolve) => setTimeout(resolve, 1250));
    if (j.state !== "running") return;
    if (j.failOnce) {
      j.failOnce = false;
      throw Error("Simulated temporary delivery failure");
    }
    const blob = await run(slot.worker, j);
    if (j.state !== "running") return;
    j.artifact = blob;
    j.state = "succeeded";
    j.finished = Date.now();
    log(j, "Completed · " + blob.size + " bytes");
  } catch (e) {
    if (j.state !== "running") return;
    const wait = 2 ** (j.attempts - 1);
    j.state = j.attempts >= j.max_attempts ? "dead" : "retrying";
    if (j.state === "dead") j.finished = Date.now();
    else j.due = iso(Date.now() + wait * 1000);
    log(
      j,
      (e as Error).message +
        " · " +
        (j.state === "dead" ? "dead letter" : "retry in " + wait + "s"),
    );
  } finally {
    slot.job = null;
    update();
  }
}
setInterval(() => {
  const ready = jobs
    .filter(
      (j) =>
        ["queued", "retrying"].includes(j.state) &&
        Date.parse(j.due) <= Date.now(),
    )
    .sort(
      (a, b) =>
        b.priority - a.priority || Date.parse(a.due) - Date.parse(b.due),
    );
  for (const slot of slots) {
    slot.seen = iso();
    if (!slot.job && ready.length) void claim(slot, ready.shift()!);
  }
}, 250);
function metrics() {
  const counts: Record<string, number> = {};
  const buckets = new Map<
    number,
    { bucket: string; ok: number; dead: number }
  >();
  const latency: number[] = [];
  let ok = 0,
    throughput = 0;
  for (const j of jobs) {
    counts[j.state] = (counts[j.state] || 0) + 1;
    if (!j.finished || Date.now() - j.finished >= 86400000) continue;
    const hour = Math.floor(j.finished / 3600000) * 3600000;
    const b = buckets.get(hour) || { bucket: iso(hour), ok: 0, dead: 0 };
    if (j.state === "succeeded") {
      ok++;
      b.ok++;
      if (Date.now() - j.finished < 3600000) throughput++;
    } else if (j.state === "dead") b.dead++;
    else continue;
    buckets.set(hour, b);
    latency.push(j.finished - Date.parse(j.created));
  }
  latency.sort((a, b) => a - b);
  return {
    counts,
    ok,
    total: latency.length,
    throughput,
    latency: latency[Math.ceil(latency.length * 0.95) - 1],
    hourly: [...buckets.values()],
    workers: slots.map((s) => ({
      id: s.id,
      kind: s.job?.kind,
      seen: s.seen,
      online: true,
    })),
  };
}
export async function demoApi(path: string, data?: unknown, key?: string) {
  if (path === "me") return { email: "Browser demo", role: "admin" };
  if (path === "metrics") return metrics();
  if (path === "scenario" || path === "jobs") {
    if (key && keys.has(key)) return { id: keys.get(key) };
    const input = submission.safeParse(
      path === "scenario" ? examples[3] : data,
    );
    if (!input.success) throw Error(input.error.issues[0].message);
    const j = enqueue(input.data);
    j.failOnce = path === "scenario";
    if (key) keys.set(key, j.id);
    update();
    return { id: j.id };
  }
  if (path.startsWith("jobs?")) {
    const params = new URLSearchParams(path.slice(5));
    const q = (params.get("q") || "").toLowerCase(),
      state = params.get("state"),
      offset = Number(params.get("offset"));
    return jobs
      .filter(
        (j) =>
          (!state || state === j.state) &&
          (j.kind.includes(q) || j.id.includes(q)),
      )
      .slice(offset, offset + 25);
  }
  const [, id, action] = path.split("/");
  const j = jobs.find((job) => job.id === id);
  if (!j) throw Error("Job not found");
  if (!action) return { ...j, events: [...j.events] };
  if (action === "retry" && j.state === "dead") {
    j.attempts = 0;
    j.state = "queued";
    j.finished = undefined;
    j.due = iso();
    log(j, "Manual retry requested");
  } else if (
    action === "cancel" &&
    ["queued", "retrying", "running"].includes(j.state)
  ) {
    j.state = "cancelled";
    log(j, "Cancelled · pending output discarded");
  } else if (action === "result" && j.state === "succeeded") {
    // Historical examples render their sample output on demand.
    if (!j.artifact) {
      const worker = makeWorker();
      try {
        j.artifact = await run(worker, j);
      } finally {
        worker.terminate();
      }
    }
    const url = URL.createObjectURL(j.artifact);
    const link = document.createElement("a");
    link.href = url;
    link.download =
      j.kind + "-" + j.id.slice(0, 8) + "." + j.artifact.type.split("/")[1];
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return;
  } else throw Error("Job state changed");
  update();
}
