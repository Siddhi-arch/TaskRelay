import { z } from "zod";
const line = z.string().trim().min(1).max(120);
const report = z.strictObject({ title: line, lines: z.array(line).max(100) });
export const inputs = {
  report,
  scheduled_report: report,
  invoice: z.strictObject({
    customer: line,
    cents: z.number().int().positive().max(1e9),
  }),
  email: z.strictObject({ to: z.email().max(254), subject: line }),
  csv: z.strictObject({ csv: z.string().min(1).max(50000) }),
  image: z.strictObject({
    base64: z.base64().min(4).max(700000),
    width: z.number().int().min(1).max(2048),
  }),
};
export const submission = z
  .strictObject({
    kind: z.enum([
      "report",
      "scheduled_report",
      "invoice",
      "email",
      "csv",
      "image",
    ]),
    payload: z.record(z.string(), z.unknown()),
    priority: z.number().int().min(0).max(9).default(5),
    maxAttempts: z.number().int().min(1).max(8).default(3),
    due: z.iso.datetime().optional(),
    periodSeconds: z.number().int().min(60).max(31536000).optional(),
  })
  .superRefine((x, ctx) => {
    if (!inputs[x.kind].safeParse(x.payload).success)
      ctx.addIssue({
        code: "custom",
        message: "Invalid " + x.kind + " payload",
      });
    if (x.kind === "scheduled_report" && !x.due && !x.periodSeconds)
      ctx.addIssue({
        code: "custom",
        message: "Set a date or repeat interval",
      });
  });
export type Input = z.output<typeof submission>;
