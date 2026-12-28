import EmbeddedPostgres from "embedded-postgres";
import {
  mkdirSync,
  existsSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
class LocalPostgres extends EmbeddedPostgres {
  override async stop() {
    if (process.platform !== "win32") return super.stop();
    // Pinned embedded-postgres exposes no public process handle for pg_ctl shutdown.
    const child = this["process"];
    if (!child || child.exitCode !== null || child.signalCode) return;
    const stopped = once(child, "exit");
    const ctl = resolve(
      "node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe",
    );
    if (
      spawnSync(ctl, ["stop", "-D", databaseDir, "-m", "fast", "-t", "10"])
        .status !== 0
    )
      child.kill();
    await stopped;
    if (
      !dev &&
      databaseDir.startsWith(resolve(".local/run-")) &&
      databaseDir === resolve(folder, "pg")
    )
      rmSync(databaseDir, { recursive: true, force: true, maxRetries: 5 });
  }
}
import { resolve } from "node:path";
import { once } from "node:events";
const mode = process.argv[2];
const dev = !mode;
mkdirSync(".local", { recursive: true });
const folder = dev ? ".local" : mkdtempSync(".local/run-");
const file = folder + "/credentials.json";
const secret = () => randomBytes(18).toString("hex");
if (!existsSync(file))
  writeFileSync(
    file,
    JSON.stringify({ db: secret(), admin: secret(), viewer: secret() }),
    { mode: 0o600 },
  );
const creds = JSON.parse(readFileSync(file, "utf8"));
const port = dev ? 55432 : 40000 + Math.floor(Math.random() * 9000);
const databaseDir = resolve(folder, "pg");
const pg = new LocalPostgres({
  databaseDir,
  port,
  user: "postgres",
  password: creds.db,
  persistent: dev,
  authMethod: "scram-sha-256",
  onLog: (msg) => {
    if (msg.includes("FATAL")) console.error(msg);
  },
});
Object.assign(process.env, {
  DATABASE_URL:
    "postgres://postgres:" + creds.db + "@127.0.0.1:" + port + "/postgres",
  ADMIN_PASSWORD: creds.admin,
  VIEWER_PASSWORD: creds.viewer,
  ADMIN_EMAIL: "admin@taskrelay.local",
  VIEWER_EMAIL: "viewer@taskrelay.local",
  HOST: "127.0.0.1",
  NODE_ENV: "development",
  PORT: dev ? "3000" : "3417",
  ORIGIN: dev ? "http://localhost:3000" : "http://127.0.0.1:3417",
  REDIS_URL: process.env.TEST_REDIS_URL || "",
});
const run = (name: string) =>
  spawn(process.execPath, ["--import", "tsx", name], { stdio: "inherit" });
const children: ReturnType<typeof run>[] = [];
try {
  if (!existsSync(databaseDir + "/PG_VERSION")) await pg.initialise();
  await pg.start();
  if ((await once(run("src/init.ts"), "exit"))[0] !== 0)
    throw Error("Initialization failed");
  if (dev) {
    console.log(
      "Local login details in .local/credentials.json · admin@taskrelay.local or viewer@taskrelay.local",
    );
    children.push(
      run("src/server.ts"),
      run("src/worker.ts"),
      run("src/worker.ts"),
    );
    await Promise.race([
      once(process, "SIGINT"),
      once(process, "SIGTERM"),
      ...children.map((c) => once(c, "exit")),
    ]);
  } else if (mode === "test" || mode === "bench" || mode === "browser") {
    const child = run("test/" + mode + ".ts");
    process.exitCode = (await once(child, "exit"))[0] ?? 1;
  }
} finally {
  children.forEach((c) => c.kill());
  await pg.stop();
}
