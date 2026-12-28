import { parse } from "csv-parse/browser/esm/sync";
import { inputs, type Input } from "./input.ts";

async function render({ kind, payload, id }: Input & { id: string }) {
  const json = (value: unknown) =>
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  switch (kind) {
    case "email":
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
        row.forEach((cell, i) => {
          if (cell.trim()) nonEmpty[i]++;
        });
      return json({ headers: rows[0], records: rows.length - 1, nonEmpty });
    }
    case "image": {
      const { base64, width } = inputs.image.parse(payload);
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      if (!base64.startsWith("iVBORw0KGgo") && !base64.startsWith("/9j/"))
        throw Error("Expected a PNG or JPEG image");
      const bitmap = await createImageBitmap(new Blob([bytes]));
      try {
        const height = Math.max(
          1,
          Math.round((bitmap.height * width) / bitmap.width),
        );
        if (height > 4096 || bitmap.height * bitmap.width > 12000000)
          throw Error("Image dimensions exceed demo limits");
        const canvas = new OffscreenCanvas(width, height);
        canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
        return canvas.convertToBlob({ type: "image/png" });
      } finally {
        bitmap.close();
      }
    }
    case "invoice":
    case "report":
    case "scheduled_report": {
      const { PDFDocument, rgb } = await import("pdf-lib");
      const doc = await PDFDocument.create();
      const invoice = kind === "invoice" ? inputs.invoice.parse(payload) : null;
      const { title, lines } = invoice
        ? {
            title: "Invoice",
            lines: [
              "Bill to " + invoice.customer,
              "Total due USD " + (invoice.cents / 100).toFixed(2),
            ],
          }
        : inputs.report.parse(payload);
      let page = doc.addPage(),
        y = 780;
      function line(value: string, size: number, accent = false) {
        for (const part of value.match(
          new RegExp(".{1," + Math.floor(490 / size) + "}", "g"),
        ) || []) {
          if (y < 55) {
            page = doc.addPage();
            y = 780;
          }
          page.drawText(part, {
            x: 48,
            y,
            size,
            color: accent ? rgb(0.35, 0.3, 0.87) : rgb(0.1, 0.15, 0.23),
          });
          y -= size + 9;
        }
      }
      line("TASKRELAY    /    BROWSER DEMO", 12, true);
      y -= 25;
      line(title, 23);
      y -= 16;
      for (const entry of lines) line(entry, 13);
      y -= 20;
      line(id, 9, true);
      return new Blob([new Uint8Array(await doc.save())], {
        type: "application/pdf",
      });
    }
  }
}
self.onmessage = async ({ data }) => {
  try {
    const blob = await render(data);
    self.postMessage({ id: data.id, blob });
  } catch (e) {
    self.postMessage({ id: data.id, error: (e as Error).message });
  }
};
