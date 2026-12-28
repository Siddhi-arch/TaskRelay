import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

const secret = () => randomBytes(18).toString("hex");
const project = "taskrelay-check-" + secret().slice(0, 12);
const hosted = process.argv.includes("--hosted");
const env = {
  ...process.env,
  POSTGRES_PASSWORD: secret(),
  ADMIN_PASSWORD: secret(),
  VIEWER_PASSWORD: secret(),
  ADMIN_EMAIL: "admin@taskrelay.local",
  VIEWER_EMAIL: "viewer@taskrelay.local",
  DOMAIN: "test.example.org",
  TASKRELAY_IMAGE: "taskrelay:check",
};
function docker(args, capture = false) {
  return execFileSync("docker", args, {
    env,
    encoding: "utf8",
    stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
  })?.trim();
}
const compose = (args, capture = false) =>
  docker(
    [
      "compose",
      "-p",
      project,
      ...(hosted
        ? ["-f", "test/hosted.yaml"]
        : ["-f", "compose.yaml", "-f", "test/compose.yaml"]),
      ...args,
    ],
    capture,
  );
for (const file of ["compose.cloud.yaml", "test/compose.yaml"]) {
  docker(["compose", "-f", "compose.yaml", "-f", file, "config", "--quiet"]);
}
docker(["compose", "-f", "compose.yaml", "config", "--quiet"]);
compose(["config", "--quiet"]);
console.log("Base, cloud and test configurations validated");
try {
  docker(["version", "--format", "{{.Server.Version}}"]);
} catch {
  console.error(
    "Docker Engine is unavailable. Start Docker with Linux containers, then retry npm run test:compose.",
  );
  process.exit(1);
}
try {
  compose(["up", "-d", "--build", "--wait", "--wait-timeout", "180"]);
  const address = compose(["port", "api", "3000"], true);
  assert.match(address, /^127\.0\.0\.1:\d+$/);
  const origin = "http://" + address;
  const redis = (...args) =>
    compose(["exec", "-T", "redis", "redis-cli", "--raw", ...args], true);
  assert.equal(redis("PING"), "PONG");
  let cookie = "";
  const request = (path, data) =>
    fetch(origin + path, {
      method: data ? "POST" : "GET",
      headers: {
        cookie,
        "Content-Type": "application/json",
        ...(hosted ? { Origin: "https://test.example.org" } : {}),
      },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(10000),
    });
  assert.equal((await request("/health")).status, 200);
  const login = await request("/api/login", {
    email: env.ADMIN_EMAIL,
    password: env.ADMIN_PASSWORD,
  });
  assert.equal(login.status, 204);
  if (hosted) assert.match(login.headers.get("set-cookie"), /; Secure/i);
  cookie = login.headers.get("set-cookie").split(";")[0];
  const loginKey = redis("--scan", "--pattern", "relay:*:true");
  assert.equal(redis("GET", loginKey), "1");
  const ttl = Number(redis("TTL", loginKey));
  assert(ttl > 0 && ttl <= 60);
  console.log("Redis PONG, login counter and expiry verified");
  const response = await request("/api/jobs", {
    kind: "csv",
    payload: { csv: "item,count\napple,4\npear,2" },
  });
  assert.equal(response.status, 202);
  const { id } = await response.json();
  const deadline = Date.now() + 60000;
  for (;;) {
    const { workers } = await (await request("/api/metrics")).json();
    const { state } = await (await request("/api/jobs/" + id)).json();
    if (state === "succeeded" && workers.filter((w) => w.online).length === 2)
      break;
    assert(
      Date.now() < deadline,
      "Timed out waiting for two workers and CSV completion",
    );
    await sleep(500);
  }
  const result = await request("/api/jobs/" + id + "/result");
  assert.equal(result.status, 200);
  assert.equal((await result.json()).records, 2);
  console.log("Two online workers and downloaded CSV analysis verified");
} finally {
  // This invocation owns only its randomly named verification project.
  compose(["down", "--volumes"]);
}
