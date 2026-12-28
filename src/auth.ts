import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { db, HttpError } from "./db.ts";
import { z } from "zod";
const derive = promisify(scrypt);
export const credentials = z.strictObject({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(12).max(128),
});
export async function provision(
  email: string,
  password: string,
  role: "viewer" | "admin",
) {
  const user = credentials.parse({ email, password });
  const salt = randomBytes(16).toString("hex");
  const hash = (await derive(password, salt, 64)) as Buffer;
  await db.query(
    "INSERT INTO accounts VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
    [user.email, salt + "." + hash.toString("hex"), role],
  );
}
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export async function login(body: unknown) {
  const { email, password } = credentials.parse(body);
  const {
    rows: [user],
  } = await db.query("SELECT password FROM accounts WHERE email=$1", [email]);
  const [salt, hash] = (user?.password ?? "missing.").split(".");
  const check = (await derive(password, salt, 64)) as Buffer;
  if (!user || !timingSafeEqual(check, Buffer.from(hash, "hex")))
    throw new HttpError(401, "Invalid credentials");
  const token = randomBytes(32).toString("hex");
  await db.query("DELETE FROM sessions WHERE expires<=now()");
  await db.query(
    "INSERT INTO sessions VALUES($1,$2,now()+interval '8 hours')",
    [digest(token), email],
  );
  return token;
}
export const readToken = (cookie = "") =>
  cookie.match(/(?:^|; *)relay=([a-f0-9]{64})(?:;|$)/)?.[1] ?? "";
export async function session(token: string) {
  const {
    rows: [user],
  } = await db.query(
    "SELECT email,role,expires FROM sessions JOIN accounts USING(email) WHERE digest=$1 AND expires>now()",
    [digest(token)],
  );
  if (!user) throw new HttpError(401, "Sign in required");
  return user;
}
