// Free web hosting has one container. Keep API and worker processes independent.
import { spawn } from "node:child_process";
import { once } from "node:events";

const env = { ...process.env };
env.ORIGIN ||= env.RENDER_EXTERNAL_URL;
if (
  !env.ORIGIN?.startsWith("https://") ||
  !env.ADMIN_PASSWORD ||
  !env.VIEWER_PASSWORD
)
  throw Error("Hosted mode needs an HTTPS origin and both account secrets");

const children = new Set();
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill("SIGTERM");
  setTimeout(() => {
    for (const child of children) child.kill("SIGKILL");
  }, 8000).unref();
}
process.on("SIGTERM", () => stop(0));
process.on("SIGINT", () => stop(0));
function run(name) {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "src/" + name + ".ts"],
    {
      env,
      stdio: "inherit",
    },
  );
  children.add(child);
  child.once("exit", () => {
    children.delete(child);
    if (!stopping && name !== "init") {
      console.error(
        name + " exited unexpectedly. Restarting the hosted group is required.",
      );
      stop(1);
    }
  });
  child.on("error", () => stop(1));
  return child;
}
const [status] = await once(run("init"), "exit");
if (!stopping && status !== 0) throw Error("Database initialization failed");
delete env.ADMIN_PASSWORD;
delete env.VIEWER_PASSWORD;
if (!stopping) {
  run("server");
  run("worker");
  run("worker");
}
