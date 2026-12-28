import { migrate, db } from "./db.ts";
import { provision } from "./auth.ts";
await migrate();
for (const role of ["admin", "viewer"] as const) {
  const prefix = role.toUpperCase();
  const password = process.env[prefix + "_PASSWORD"];
  if (password)
    await provision(
      process.env[prefix + "_EMAIL"] ?? role + "@taskrelay.local",
      password,
      role,
    );
}
await db.end();
