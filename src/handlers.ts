import { z } from "zod";
import PDFDocument from "pdfkit";
import sharp from "sharp";
import { parse } from "csv-parse/sync";
import { setTimeout as delay } from "node:timers/promises";

const line = z.string().trim().min(1).max(120);
const report = z.strictObject({ title: line, lines: z.array(line).max(100) });
const inputs = {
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
function pdf(title: string, lines: string[], id: string) {
  const doc = new PDFDocument({ margin: 52 });
  const chunks: Buffer[] = [];
  return new Promise<Buffer>((resolve, reject) => {
    doc
      .on("data", (b) => chunks.push(b))
      .on("error", reject)
      .on("end", () => resolve(Buffer.concat(chunks)));
    doc
      .fillColor("#5144cd")
      .fontSize(15)
      .text("TASKRELAY")
      .moveDown(2)
      .fillColor("#172235")
      .fontSize(24)
      .text(title)
      .moveDown();
    for (const line of lines) doc.fontSize(13).text(line).moveDown(0.4);
    doc.moveDown(2).fontSize(9).fillColor("#687183").text(id);
    doc.end();
  });
}
export async function handle(job: {
  kind: Input["kind"];
  payload: unknown;
  id: string;
}) {
  const { kind, payload, id } = job;
  const json = (x: unknown) => ({
    mime: "application/json",
    data: Buffer.from(JSON.stringify(x, null, 2)),
  });
  switch (kind) {
    case "email":
      await delay(500);
      return json({
        ...inputs.email.parse(payload),
        simulated: true,
        receipt: id,
      });
    case "csv": {
      const rows: string[][] = parse(inputs.csv.parse(payload).csv, {
        skip_empty_lines: true,
        bom: true,
      });
      if (!rows.length) throw Error("Missing CSV header");
      const nonEmpty = rows[0].map(() => 0);
      for (const row of rows.slice(1))
        row.forEach((cell, index) => {
          if (cell.trim()) nonEmpty[index]++;
        });
      return json({ headers: rows[0], records: rows.length - 1, nonEmpty });
    }
    case "image": {
      const { base64, width } = inputs.image.parse(payload);
      const b = Buffer.from(base64, "base64");
      if (
        !["89504e470d0a1a0a", "ffd8ff"].some((x) =>
          b.subarray(0, 8).toString("hex").startsWith(x),
        )
      )
        throw Error("Expected PNG or JPEG");
      const img = sharp(b, { limitInputPixels: 12000000 });
      const m = await img.metadata();
      if (!m.height || !m.width || (m.height * width) / m.width > 4096)
        throw Error("Invalid output dimensions");
      return {
        mime: "image/png",
        data: await img.resize(width).png().toBuffer(),
      };
    }
    case "invoice": {
      const x = inputs.invoice.parse(payload);
      return {
        mime: "application/pdf",
        data: await pdf(
          "Invoice",
          [
            "Bill to " + x.customer,
            "Total due USD " + (x.cents / 100).toFixed(2),
          ],
          id,
        ),
      };
    }
    case "report":
    case "scheduled_report": {
      const x = report.parse(payload);
      return { mime: "application/pdf", data: await pdf(x.title, x.lines, id) };
    }
    default:
      throw Error("Unknown job type");
  }
}
