import { chromium } from "playwright";
import express from "express";
import { once } from "node:events";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import sharp from "sharp";

let server;
let url = process.env.TASKRELAY_DEMO_URL;
if (!url) {
  const app = express();
  app.use("/TaskRelay", express.static("demo-dist"));
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = "http://127.0.0.1:" + server.address().port + "/TaskRelay/";
}
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    channel: process.platform === "win32" ? "msedge" : undefined,
  });
  const page = await browser.newPage({
    viewport: { width: 1366, height: 900 },
    acceptDownloads: true,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/")) errors.push(r.url());
  });
  page.on("websocket", (ws) => errors.push(ws.url()));
  const response = await page.goto(url);
  assert.equal(response.status(), 200);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const close = () => button("Close").click();
  await page.getByText("2 online", { exact: true }).waitFor();
  await page.locator("tbody tr").first().waitFor();
  if (process.platform === "win32")
    await page.screenshot({ path: ".local/demo-desktop.png" });
  await button("Try auto-retry").click();
  await dialog.getByText(/Simulated temporary delivery failure/).waitFor();
  await dialog.getByText(/Attempt 2/).waitFor();
  await button("Download result").waitFor();
  await close();
  await page.getByRole("button", { name: /Dead letters/ }).click();
  await page.locator("tbody tr .dead").first().click();
  await button("Retry job").click();
  await button("Download result").waitFor();
  await close();
  await button("Overview").click();
  for (const kind of [
    "report",
    "csv",
    "invoice",
    "image",
    "email",
    "scheduled_report",
  ]) {
    await button("New job").click();
    await dialog.locator("select").selectOption(kind);
    if (kind === "image") {
      const buffer = await sharp({
        create: { width: 120, height: 60, channels: 3, background: "teal" },
      })
        .png()
        .toBuffer();
      await dialog
        .locator("input[type=file]")
        .setInputFiles({ name: "test.png", mimeType: "image/png", buffer });
    }
    if (kind === "scheduled_report")
      await dialog.locator("[name=repeat]").fill("60");
    await button("Submit job").click();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      button("Download result").click(),
    ]);
    const bytes = await readFile(await download.path());
    if (kind === "csv") assert.equal(JSON.parse(bytes).records, 2);
    else if (kind === "email") assert.equal(JSON.parse(bytes).simulated, true);
    else if (kind === "image")
      assert.equal((await sharp(bytes).metadata()).width, 480);
    else assert.equal(bytes.subarray(0, 4).toString(), "%PDF");
    await close();
    console.log(kind, "result verified");
  }
  await page
    .locator("tbody tr")
    .filter({ hasText: "repeating" })
    .first()
    .click();
  await button("Cancel job").click();
  await dialog.getByText("cancelled", { exact: true }).waitFor();
  await close();
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  if (process.platform === "win32")
    await page.screenshot({ path: ".local/demo-mobile.png", fullPage: true });
  await button("Workers").click();
  await page.getByText("2 online", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log("Pages smoke passed", url);
} finally {
  await browser?.close();
  server?.close();
}
