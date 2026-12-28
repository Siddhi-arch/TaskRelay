import express, { type ErrorRequestHandler } from "express";
import helmet from "helmet";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { createClient } from "redis";
import { z } from "zod";
import { db, HttpError } from "./db.ts";
import { login, readToken, session, digest } from "./auth.ts";
import { submission } from "./handlers.ts";
import { submit, control } from "./queue.ts";
import { metrics } from "./metrics.ts";

const prod = process.env.NODE_ENV === "production";
const port = Number(process.env.PORT || 3000);
const origin = process.env.ORIGIN || "http://localhost:" + port;
if (prod && (!origin.startsWith("https://") || !process.env.REDIS_URL))
  throw Error("Production needs HTTPS ORIGIN and REDIS_URL");
const redis = process.env.REDIS_URL
  ? createClient({ url: process.env.REDIS_URL, disableOfflineQueue: true })
  : null;
redis?.on("error", (e) => console.error(e.message));
await redis?.connect();
const app = express(),
  http = createServer(app);
if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: { "upgrade-insecure-requests": prod ? [] : null },
    },
  }),
);
app.get("/health", async (_, res) => {
  await db.query("select 1");
  await redis?.ping();
  res.json({ ok: true });
});
const local = new Map<string, number>();
setInterval(() => local.clear(), 60000).unref();
const api = express.Router();
app.use("/api", api);
api.use(async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (
    req.method !== "GET" &&
    ((req.headers.origin && req.headers.origin !== origin) ||
      !req.is("application/json"))
  )
    throw new HttpError(403, "Use same-origin JSON");
  const auth = req.path.toLowerCase().replaceAll("/", "") === "login";
  const key =
    (process.env.RATE_LIMIT_PREFIX || "relay") + ":" + req.ip + ":" + auth;
  const n = redis
    ? Number(
        await redis.eval(
          "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",
          { keys: [key] },
        ),
      )
    : (local.get(key) || 0) + 1;
  if (!redis) local.set(key, n);
  if (n > (auth ? 10 : 600)) throw new HttpError(429, "Too many requests");
  next();
});
api.use(express.json({ limit: "800kb" }));
api.post("/login", async (req, res) => {
  const token = await login(req.body);
  res
    .cookie("relay", token, {
      httpOnly: true,
      sameSite: "strict",
      secure: prod,
      maxAge: 28800000,
    })
    .sendStatus(204);
});
api.use(async (req, res, next) => {
  res.locals.user = await session(readToken(req.headers.cookie));
  if (
    req.method !== "GET" &&
    req.path !== "/logout" &&
    res.locals.user.role !== "admin"
  )
    throw new HttpError(403, "Admin required");
  next();
});
api.post("/logout", async (req, res) => {
  const hash = digest(readToken(req.headers.cookie));
  await db.query("DELETE FROM sessions WHERE digest=$1", [hash]);
  io.in(hash).disconnectSockets();
  res.clearCookie("relay").sendStatus(204);
});
api.get("/me", (_, res) => res.json(res.locals.user));
api.get("/metrics", async (_, res) => res.json(await metrics()));
api.post("/jobs", async (req, res) => {
  const key = z
    .string()
    .regex(/^[\w.:-]{1,128}$/)
    .optional()
    .parse(req.get("Idempotency-Key"));
  const id = await submit(
    submission.parse(req.body),
    res.locals.user.email,
    key,
  );
  res.status(202).json({ id });
});
api.get("/jobs", async (req, res) => {
  const { state, q, offset } = z
    .object({
      state: z.string().max(16).default(""),
      q: z.string().max(80).default(""),
      offset: z.coerce.number().int().min(0).max(1000000).default(0),
    })
    .parse(req.query);
  const { rows } = await db.query(
    `SELECT id,kind,state,priority,attempts,max_attempts,due,created,started,finished,period_seconds FROM jobs
 WHERE ($1='' OR state=$1) AND ($2='' OR strpos(id::text,$2)>0 OR strpos(kind,lower($2))>0)
 ORDER BY created DESC,id LIMIT 25 OFFSET $3`,
    [state, q, offset],
  );
  res.json(rows);
});
api.get("/jobs/:id", async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const {
    rows: [job],
  } = await db.query(
    "SELECT id,kind,payload,state,priority,attempts,max_attempts,due,created,started,finished,owner,series,period_seconds,error FROM jobs WHERE id=$1",
    [id],
  );
  if (!job) throw new HttpError(404, "Job missing");
  res.json({
    ...job,
    events: (
      await db.query(
        "SELECT at,message FROM events WHERE job=$1 ORDER BY seq",
        [id],
      )
    ).rows,
  });
});
api.get("/jobs/:id/result", async (req, res) => {
  const {
    rows: [file],
  } = await db.query("SELECT * FROM artifacts WHERE job=$1", [
    z.uuid().parse(req.params.id),
  ]);
  if (!file) throw new HttpError(404, "Result unavailable");
  res
    .attachment(file.job + "." + file.mime.split("/")[1])
    .type(file.mime)
    .send(file.data);
});
api.post("/jobs/:id/:action", async (req, res) => {
  await control(
    z.uuid().parse(req.params.id),
    z.enum(["retry", "cancel"]).parse(req.params.action),
    res.locals.user.email,
  );
  res.sendStatus(204);
});
api.use((_, res) => res.status(404).json({ error: "Unknown route" }));
app.use(express.static("dist"));
app.use(((err, req, res, next) => {
  const status = err instanceof z.ZodError ? 400 : err.status || 500;
  if (status >= 500) console.error(err.message);
  res.status(status).json({
    error:
      err instanceof z.ZodError
        ? err.issues[0].message
        : err instanceof HttpError
          ? err.message
          : status < 500
            ? "Invalid request"
            : "Service error",
  });
}) as ErrorRequestHandler);
const io = new Server(http, {
  transports: ["websocket"],
  allowRequest: (req, cb) => cb(null, req.headers.origin === origin),
});
io.use(async (socket, next) => {
  try {
    const token = readToken(socket.request.headers.cookie);
    const user = await session(token);
    socket.join(digest(token));
    const timer = setTimeout(
      () => socket.disconnect(true),
      Math.max(1, user.expires.getTime() - Date.now()),
    );
    socket.once("disconnect", () => clearTimeout(timer));
    next();
  } catch {
    next(new Error("Unauthorized"));
  }
});
async function listen() {
  const c = await db.connect();
  let pending = false;
  c.on("notification", () => {
    if (pending) return;
    pending = true;
    setTimeout(() => {
      pending = false;
      io.emit("change");
    }, 1000);
  });
  c.on("error", () => {
    c.release(true);
    setTimeout(connect, 1500);
  });
  await c.query("LISTEN relay");
}
function connect() {
  listen().catch(() => setTimeout(connect, 1500));
}
connect();
http.listen(port, process.env.HOST || "127.0.0.1", () =>
  console.log("TaskRelay", origin),
);
