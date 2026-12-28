import { chromium } from "playwright";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { once } from "node:events";
const server = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], {
  stdio: ["ignore", "pipe", "inherit"],
});
const worker = spawn(process.execPath, ["--import", "tsx", "src/worker.ts"], {
  stdio: "inherit",
});
try {
  await once(server.stdout, "data", { signal: AbortSignal.timeout(60000) });
  const browser = await chromium.launch({
    channel: process.platform === "win32" ? "msedge" : undefined,
    headless: true,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1366, height: 850 },
    });
    page.on("pageerror", console.error);
    await page.goto(process.env.ORIGIN!);
    await page.getByLabel("Email").fill(process.env.ADMIN_EMAIL!);
    await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);
    await page.getByText("Sign in", { exact: true }).click();
    await page.getByText("Live", { exact: true }).waitFor();
    await page.getByText("New job").click();
    await page.getByText("Submit job").click();
    const download = page.waitForEvent("download");
    await page.getByText("Download result").click();
    assert((await download).suggestedFilename().endsWith(".pdf"));
    await page.getByLabel("Close", { exact: true }).click();
    await page.locator("tbody tr").first().waitFor();
    await page.locator('.bar[title*="1 succeeded"] > div:nth-child(2)').waitFor();
    await page.screenshot({ path: ".local/desktop.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: ".local/mobile.png", fullPage: true });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.getByText("Workers", { exact: true }).first().click();
    await page.getByText("Worker health").waitFor();
    await page.getByLabel("Sign out").click();
    await page.getByText("Welcome back").waitFor();
    console.log("Browser smoke passed");
  } finally {
    await browser.close();
  }
} finally {
  server.kill();
  worker.kill();
}
