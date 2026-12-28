import { inputs, type Input } from "./input.ts";
export { submission, type Input } from "./input.ts";
import PDFDocument from "pdfkit";
import sharp from "sharp";
import { parse } from "csv-parse/sync";
import { setTimeout as delay } from "node:timers/promises";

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
      const x = inputs.report.parse(payload);
      return { mime: "application/pdf", data: await pdf(x.title, x.lines, id) };
    }
    default:
      throw Error("Unknown job type");
  }
}
