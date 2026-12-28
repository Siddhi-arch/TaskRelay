import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import {
  Layers,
  LayoutDashboard,
  ListChecks,
  Server,
  ArchiveX,
  LogOut,
  Plus,
  Activity,
  Timer,
  CheckCheck,
  Boxes,
  Search,
  X,
  ArrowRight,
  ChevronRight,
  FileText,
  Image,
  Mail,
  FileSpreadsheet,
  Receipt,
  Clock,
} from "lucide-react";
import "./ui.css";
const demo = import.meta.env.MODE === "pages";

const types = {
  report: [
    "PDF report",
    FileText,
    {
      title: "Monthly overview",
      lines: ["Orders processed: 128", "New clients: 12"],
    },
  ],
  csv: [
    "CSV analysis",
    FileSpreadsheet,
    { csv: "product,units\nPencil,12\nNotebook,4" },
  ],
  image: ["Resize image", Image, { width: 480, base64: "" }],
  invoice: ["Invoice", Receipt, { customer: "Example Studio", cents: 45000 }],
  email: [
    "Simulated email",
    Mail,
    { to: "hello@example.com", subject: "Weekly update" },
  ],
  scheduled_report: [
    "Scheduled report",
    Clock,
    { title: "Daily summary", lines: ["Operations status"] },
  ],
} as const;
type Kind = keyof typeof types;
type User = { email: string; role: string };
type Job = {
  id: string;
  kind: Kind;
  state: string;
  priority: number;
  attempts: number;
  max_attempts: number;
  created: string;
  due: string;
  period_seconds: number;
  events: { at: string; message: string }[];
  payload: unknown;
};
type Metrics = {
  counts: Record<string, number>;
  total: number;
  ok: number;
  throughput: number;
  latency: string;
  hourly: { bucket: string; ok: number; dead: number }[];
  workers: { id: string; seen: string; online: boolean; kind: Kind }[];
};
const nav = [
  ["Overview", LayoutDashboard],
  ["All jobs", ListChecks],
  ["Workers", Server],
  ["Dead letters", ArchiveX],
] as const;
const format = (v: unknown) => JSON.stringify(v, null, 2);
const date = (v: string) => new Date(v).toLocaleString();
async function api(path: string, data?: unknown, key?: string) {
  if (demo) return (await import("./demo.ts")).demoApi(path, data, key);
  const res = await fetch(
    "/api/" + path,
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(key ? { "Idempotency-Key": key } : {}),
          },
          body: JSON.stringify(data),
        },
  );
  if (res.status === 401) window.dispatchEvent(new Event("signout"));
  if (!res.ok) throw Error((await res.json()).error);
  return res.status === 204 ? null : res.json();
}
const logo = (
  <div className="logo">
    <i>
      <Layers size={22} />
    </i>
    TaskRelay
  </div>
);
function App() {
  const [user, set] = useState<User>(),
    [error, err] = useState(""),
    [loading, busy] = useState(true);
  useEffect(() => {
    const clear = () => set(undefined);
    addEventListener("signout", clear);
    api("me")
      .then(set)
      .catch(() => {})
      .finally(() => busy(false));
    return () => removeEventListener("signout", clear);
  }, []);
  if (loading) return null;
  if (user) return <Dashboard user={user} logout={() => set(undefined)} />;
  return (
    <main className="login">
      <form
        className="card"
        onSubmit={async (e) => {
          e.preventDefault();
          const body = Object.fromEntries(new FormData(e.currentTarget));
          try {
            await api("login", body);
            set(await api("me"));
            err("");
          } catch (x) {
            err((x as Error).message);
          }
        }}
      >
        {logo}
        <h1>Welcome back</h1>
        <p>Sign in to your operations dashboard.</p>
        <label>
          Email
          <input type="email" name="email" autoComplete="username" required />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary w-full">
          Sign in <ArrowRight />
        </button>
      </form>
    </main>
  );
}
function Chart({ m }: { m: Metrics }) {
  const hours = Array.from(
    { length: 24 },
    (_, i) => Math.floor(Date.now() / 3600000) * 3600000 - (23 - i) * 3600000,
  );
  const data = hours.map((h) =>
    m.hourly.find((x) => Date.parse(x.bucket) === h),
  );
  const max = Math.max(1, ...data.map((x) => (x ? x.ok + x.dead : 0)));
  return (
    <section className="card">
      <div className="row">
        <h2>Job activity</h2>
        <small>Last 24 hours</small>
      </div>
      <div className="legend">
        <b />
        Succeeded <b />
        Dead letters
      </div>
      <div className="plot">
        {hours.map((h, i) => {
          const v = data[i],
            a = v?.ok || 0,
            b = v?.dead || 0;
          return (
            <div
              className="bar"
              key={h}
              title={
                date(new Date(h).toISOString()) +
                " · " +
                a +
                " succeeded, " +
                b +
                " dead"
              }
            >
              <div style={{ height: (b / max) * 100 + "%" }} />
              <div style={{ height: (a / max) * 100 + "%" }} />
              {i % 6 === 0 && (
                <small>{new Date(h).toTimeString().slice(0, 5)}</small>
              )}
            </div>
          );
        })}
        {!m.total && <span>Completed jobs will appear here</span>}
        <small className="scale">{max}</small>
      </div>
    </section>
  );
}
function Workers({ m, all = false }: { m: Metrics; all?: boolean }) {
  return (
    <section className="card">
      <div className="row">
        <h2>Worker health</h2>
        <small>{m.workers.filter((w) => w.online).length} online</small>
      </div>
      {m.workers.slice(0, all ? undefined : 4).map((w) => (
        <div key={w.id} className="worker">
          <i>
            <Server />
          </i>
          <div>
            <strong>worker-{w.id.slice(0, 7)}</strong>
            <small>
              {w.online ? (w.kind ? types[w.kind][0] : "Idle") : "Offline"} ·{" "}
              {Math.max(
                0,
                Math.floor((Date.now() - Date.parse(w.seen)) / 1000),
              )}
              s ago
            </small>
          </div>
          <span className={"badge " + (w.online ? "succeeded" : "dead")}>
            {w.online ? "Online" : "Offline"}
          </span>
        </div>
      ))}
      {!m.workers.length && <p className="empty">No recent heartbeats</p>}
    </section>
  );
}
function Dashboard({ user, logout }: { user: User; logout: () => void }) {
  const [page, go] = useState(0),
    [q, search] = useState(""),
    [state, filter] = useState(""),
    [offset, skip] = useState(0);
  const [m, metrics] = useState<Metrics>(),
    [jobs, list] = useState<Job[]>([]),
    [live, online] = useState(false);
  const [error, err] = useState(""),
    [detail, show] = useState<Job>(),
    [newJob, create] = useState(false),
    [tick, refresh] = useState(0);
  const admin = user.role === "admin";
  function navigate(i: number) {
    if (state !== (i === 3 ? "dead" : "") || q || offset) list([]);
    go(i);
    filter(i === 3 ? "dead" : "");
    search("");
    skip(0);
  }
  useEffect(() => {
    if (demo) {
      const update = () => refresh((x) => x + 1);
      window.addEventListener("demo-change", update);
      const timer = setInterval(update, 4000);
      return () => {
        clearInterval(timer);
        window.removeEventListener("demo-change", update);
      };
    }
    const socket = io({ transports: ["websocket"] });
    socket
      .on("connect", () => online(true))
      .on("disconnect", () => online(false))
      .on("change", () => refresh((x) => x + 1));
    const interval = setInterval(() => refresh((x) => x + 1), 6000);
    return () => {
      socket.close();
      clearInterval(interval);
    };
  }, []);
  useEffect(() => {
    let valid = true;
    const timer = setTimeout(
      () =>
        Promise.all([
          api("metrics"),
          api(
            "jobs?" + new URLSearchParams({ q, state, offset: String(offset) }),
          ),
          detail ? api("jobs/" + detail.id) : null,
        ])
          .then(([a, b, d]) => {
            if (valid) {
              metrics(a);
              list(b);
              if (d) show(d);
            }
          })
          .catch((e) => {
            if (valid) err(e.message);
          }),
      120,
    );
    return () => {
      valid = false;
      clearTimeout(timer);
    };
  }, [q, state, offset, tick, detail?.id]);
  async function inspect(id: string) {
    try {
      show(await api("jobs/" + id));
    } catch (e) {
      err((e as Error).message);
    }
  }
  async function change(action: string) {
    try {
      await api("jobs/" + detail!.id + "/" + action, {});
      refresh((x) => x + 1);
    } catch (e) {
      err((e as Error).message);
    }
  }
  const cards = [
    [
      "Waiting",
      (m?.counts.queued || 0) + (m?.counts.retrying || 0),
      Boxes,
      "Includes scheduled",
    ],
    ["Throughput", m?.throughput, Activity, "Succeeded in the last hour"],
    [
      "Success rate",
      m?.total ? ((100 * m.ok) / m.total).toFixed(1) + "%" : "—",
      CheckCheck,
      "Terminal outcomes · 24h",
    ],
    [
      "P95 latency",
      m?.latency ? Number(m.latency).toLocaleString() + " ms" : "—",
      Timer,
      "Submit to finish · 24h",
    ],
  ] as const;
  return (
    <div className="shell">
      <aside>
        {logo}
        <small>WORKSPACE</small>
        <nav>
          {nav.map(([name, Icon], i) => (
            <button
              key={i}
              className={i === page ? "active" : ""}
              onClick={() => navigate(i)}
            >
              <Icon />
              {name}
              {i === 3 && !!m?.counts.dead && <em>{m.counts.dead}</em>}
            </button>
          ))}
        </nav>
        <div className="profile">
          <div>
            <strong>{user.email}</strong>
            <small>{user.role}</small>
          </div>
          {demo ? (
            <a
              href="https://github.com/Siddhi-arch/TaskRelay"
              target="_blank"
              rel="noreferrer"
              aria-label="Source on GitHub"
            >
              <ArrowRight />
            </a>
          ) : (
            <button
              aria-label="Sign out"
              onClick={() =>
                api("logout", {})
                  .then(logout)
                  .catch((e) => err(e.message))
              }
            >
              <LogOut />
            </button>
          )}
        </div>
      </aside>
      <main>
        <header className="row">
          <div>
            <small className="crumb">
              Workspace <ChevronRight /> {nav[page][0]}
            </small>
            <h1>{page === 0 ? "Queue overview" : nav[page][0]}</h1>
          </div>
          <div className="flex items-center gap-4">
            <span
              className={"badge " + (demo ? "queued" : live ? "succeeded" : "")}
            >
              {demo ? "Browser demo" : live ? "Live" : "Polling"}
            </span>
            {admin && (
              <button className="primary" onClick={() => create(true)}>
                <Plus /> New job
              </button>
            )}
          </div>
        </header>
        {demo && (
          <div className="demo-note">
            <div>
              <strong>Interactive demo</strong>
              <p>
                Sample history · Two browser workers process new jobs in this
                tab. Reload to reset.
              </p>
            </div>
            <div>
              <button
                onClick={async () => {
                  const { id } = await api("scenario", {});
                  navigate(0);
                  await inspect(id);
                }}
              >
                <Activity />
                Try auto-retry
              </button>
              <a
                href="https://github.com/Siddhi-arch/TaskRelay"
                target="_blank"
                rel="noreferrer"
              >
                GitHub <ArrowRight />
              </a>
            </div>
          </div>
        )}
        {error && (
          <button role="alert" onClick={() => err("")}>
            {error} <X />
          </button>
        )}
        {page === 0 && (
          <>
            <div className="cards">
              {cards.map(([name, value, Icon, hint]) => (
                <section className="card" key={name}>
                  <div className="row">
                    {name}
                    <i>
                      <Icon />
                    </i>
                  </div>
                  <h3>{value ?? "—"}</h3>
                  <small>{hint}</small>
                </section>
              ))}
            </div>
            {m && (
              <div className="charts">
                <Chart m={m} />
                <Workers m={m} />
              </div>
            )}
          </>
        )}
        {page === 2 ? (
          m && <Workers m={m} all />
        ) : (
          <section className="card tablecard">
            <div className="row tools">
              <h2>
                {page === 0
                  ? "Recent jobs"
                  : page === 3
                    ? "Permanently failed"
                    : "Execution history"}
              </h2>
              <div className="flex gap-2">
                <div className="search">
                  <Search />
                  <input
                    aria-label="Search"
                    placeholder="Search ID or type"
                    value={q}
                    maxLength={80}
                    onChange={(e) => {
                      search(e.target.value);
                      skip(0);
                    }}
                  />
                </div>
                {page !== 3 && (
                  <select
                    aria-label="Status"
                    value={state}
                    onChange={(e) => {
                      filter(e.target.value);
                      skip(0);
                    }}
                  >
                    <option value="">All statuses</option>
                    {[
                      "queued",
                      "running",
                      "retrying",
                      "succeeded",
                      "dead",
                      "cancelled",
                    ].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                )}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table>
                <thead>
                  <tr>
                    {[
                      "Job",
                      "Status",
                      "Priority",
                      "Attempts",
                      "Created",
                      "",
                    ].map((x) => (
                      <th key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((j) => {
                    const [name, Icon] = types[j.kind];
                    return (
                      <tr key={j.id} onClick={() => inspect(j.id)}>
                        <td>
                          <button>
                            <i>
                              <Icon />
                            </i>
                            <div>
                              {name}
                              <small>
                                {j.id.slice(0, 8)}{" "}
                                {j.period_seconds ? "· repeating" : ""}
                              </small>
                            </div>
                          </button>
                        </td>
                        <td>
                          <span className={"badge " + j.state}>
                            {j.state === "queued" &&
                            Date.parse(j.due) > Date.now()
                              ? "scheduled"
                              : j.state}
                          </span>
                        </td>
                        <td>P{j.priority}</td>
                        <td>
                          {j.attempts} / {j.max_attempts}
                        </td>
                        <td>{date(j.created)}</td>
                        <td>
                          <ChevronRight />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!jobs.length && (
              <p className="empty">
                {q || state
                  ? "No matching jobs"
                  : "No jobs yet. Submitted jobs will appear here."}
              </p>
            )}
            <div className="row footer">
              <button disabled={!offset} onClick={() => skip(offset - 25)}>
                Previous
              </button>
              Page {1 + offset / 25}
              <button
                disabled={jobs.length < 25}
                onClick={() => skip(offset + 25)}
              >
                Next
              </button>
            </div>
          </section>
        )}
      </main>
      {newJob && (
        <Create
          close={() => create(false)}
          done={(id) => {
            create(false);
            navigate(0);
            refresh((x) => x + 1);
            inspect(id);
          }}
        />
      )}
      {detail && (
        <Modal close={() => show(undefined)} title={types[detail.kind][0]}>
          <p className="break-all">{detail.id}</p>
          <span className={"badge " + detail.state}>{detail.state}</span>
          {detail.period_seconds > 0 && (
            <p>
              Repeats every {detail.period_seconds}s. Cancel this pending job to
              stop the series.
            </p>
          )}
          {detail.state === "queued" || detail.state === "retrying" ? (
            <p>Due {date(detail.due)}</p>
          ) : null}
          <h2>Execution log</h2>
          {detail.events.map((e, i) => (
            <div className="event" key={i}>
              <small>{date(e.at)}</small>
              {e.message}
            </div>
          ))}
          <details>
            <summary>Request payload</summary>
            <pre>{format(detail.payload)}</pre>
          </details>
          {detail.state === "succeeded" ? (
            demo ? (
              <button
                className="primary"
                onClick={() =>
                  api("jobs/" + detail.id + "/result").catch((e) =>
                    err(e.message),
                  )
                }
              >
                Download result
              </button>
            ) : (
              <a
                className="primary"
                href={"/api/jobs/" + detail.id + "/result"}
              >
                Download result
              </a>
            )
          ) : (
            admin &&
            detail.state !== "cancelled" && (
              <button
                className="primary"
                onClick={() =>
                  change(detail.state === "dead" ? "retry" : "cancel")
                }
              >
                {detail.state === "dead" ? "Retry job" : "Cancel job"}
              </button>
            )
          )}
        </Modal>
      )}
    </div>
  );
}
function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onCancel={close} className="card">
      <div className="row">
        <h2>{title}</h2>
        <button onClick={close} aria-label="Close">
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function Create({
  close,
  done,
}: {
  close: () => void;
  done: (id: string) => void;
}) {
  const [kind, set] = useState<Kind>("report"),
    [data, edit] = useState(format(types.report[2])),
    [error, err] = useState(""),
    [pending, busy] = useState(false);
  const key = useRef(crypto.randomUUID());
  return (
    <Modal title="New job" close={close}>
      <form
        onChange={() => (key.current = crypto.randomUUID())}
        onSubmit={async (e) => {
          e.preventDefault();
          busy(true);
          try {
            const fields = new FormData(e.currentTarget),
              due = String(fields.get("due"));
            const payload = JSON.parse(data);
            if (kind === "image") {
              const file = fields.get("image") as File;
              if (file.size > 520000)
                throw Error("Choose an image under 520 KB");
              payload.base64 = btoa(
                Array.from(new Uint8Array(await file.arrayBuffer()), (x) =>
                  String.fromCharCode(x),
                ).join(""),
              );
            }
            const result = await api(
              "jobs",
              {
                kind,
                payload,
                priority: Number(fields.get("priority")),
                maxAttempts: Number(fields.get("attempts")),
                due: due ? new Date(due).toISOString() : undefined,
                periodSeconds: Number(fields.get("repeat")) || undefined,
              },
              key.current,
            );
            done(result.id);
          } catch (x) {
            err((x as Error).message);
          } finally {
            busy(false);
          }
        }}
      >
        <label>
          Job type
          <select
            value={kind}
            onChange={(e) => {
              const k = e.target.value as Kind;
              set(k);
              edit(format(types[k][2]));
              err("");
            }}
          >
            {Object.entries(types).map(([k, [n]]) => (
              <option key={k} value={k}>
                {n}
              </option>
            ))}
          </select>
        </label>
        {kind === "image" && (
          <label>
            PNG or JPEG
            <input
              name="image"
              type="file"
              accept="image/png,image/jpeg"
              required
            />
          </label>
        )}
        <label>
          Payload · JSON
          <textarea
            value={data}
            onChange={(e) => edit(e.target.value)}
            rows={6}
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label>
            Priority · 9 highest
            <input
              name="priority"
              type="number"
              min="0"
              max="9"
              required
              defaultValue="5"
            />
          </label>
          <label>
            Max attempts
            <input
              name="attempts"
              type="number"
              min="1"
              max="8"
              defaultValue="3"
              required
            />
          </label>
        </div>
        <label>
          Start time · local, blank for now
          <input type="datetime-local" name="due" />
        </label>
        <label>
          Repeat every · seconds, blank for once
          <input
            type="number"
            name="repeat"
            min="60"
            placeholder="Minimum 60"
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button disabled={pending} className="primary w-full">
          Submit job <ArrowRight />
        </button>
      </form>
    </Modal>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
