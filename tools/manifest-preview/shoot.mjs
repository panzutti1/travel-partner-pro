// Screenshots + layout checks of the preview harness (CI only). Writes preview-shots/*.png and
// preview-shots/report.json. Playwright comes from PW_DIR (installed by the workflow, not a repo dep).
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";

const require = createRequire(`${process.env.PW_DIR ?? "/tmp/pw"}/package.json`);
const { chromium } = require("playwright");
const base = process.env.PREVIEW_URL ?? "http://localhost:4173/";
const out = "preview-shots";
mkdirSync(out, { recursive: true });

const report = [];
const browser = await chromium.launch();

async function open(theme, w, h, extra = "") {
  const page = await browser.newPage({
    viewport: { width: w, height: h },
    deviceScaleFactor: w < 500 ? 2 : 1,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${base}?theme=${theme}${extra}`);
  await page
    .waitForSelector("table, [role=alert], .border-dashed, .text-bad", { timeout: 15000 })
    .catch(() => errors.push("no table / alert / empty state after 15s"));
  await page.waitForTimeout(700);
  return { page, errors };
}

const metrics = (page) =>
  page.evaluate(() => {
    const t = document.querySelector("table");
    const rows = [...document.querySelectorAll("tbody tr")];
    const count = document.querySelector('section[aria-label="الحجوزات"] p')?.textContent ?? "";
    return {
      pageOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      tableTop: t ? Math.round(t.getBoundingClientRect().top) : null,
      rowsFullyVisible: rows.filter((r) => r.getBoundingClientRect().bottom <= innerHeight).length,
      count: count.trim(),
    };
  });

for (const theme of ["light", "dark"]) {
  for (const [w, h] of [
    [1440, 900],
    [1600, 900],
    [1280, 800],
    [1024, 768],
    [390, 844],
  ]) {
    const { page, errors } = await open(theme, w, h);
    await page.screenshot({ path: `${out}/${theme}-${w}x${h}.png` });
    const m = await metrics(page);
    const entry = { theme, viewport: `${w}x${h}`, ...m, errors: [...errors] };
    if (w === 1440) {
      await page.screenshot({ path: `${out}/${theme}-${w}-fullpage.png`, fullPage: true });
      // a status card filters the list, «الكل» brings it back
      const cards = page.locator('section[aria-label="حالة الحجوزات"]');
      await cards.getByRole("button", { name: /اتنفذ|اتسكن/ }).first().click();
      await page.waitForTimeout(200);
      entry.afterCardIn = (await metrics(page)).count;
      await page.screenshot({ path: `${out}/${theme}-${w}-card-in.png` });
      await cards.getByRole("button", { name: /الكل/ }).first().click();
      // the kind tabs (owner 2026-11-25): each with its words and columns
      const tabs = page.getByRole("navigation", { name: "نوع الخدمة" });
      for (const [name, file] of [
        ["فنادق", "tab-hotels"],
        ["نقل", "tab-transport"],
        ["طيران", "tab-flights"],
      ]) {
        await tabs.getByRole("button", { name: new RegExp(name) }).click();
        await page.waitForTimeout(300);
        entry[file] = (await metrics(page)).count;
        await page.screenshot({ path: `${out}/${theme}-${w}-${file}.png` });
      }
      await tabs.getByRole("button", { name: /الكل/ }).click();
      // search
      await page.getByPlaceholder(/اسم ضيف/).fill("خارجي");
      await page.waitForTimeout(200);
      entry.afterSearch = (await metrics(page)).count;
      await page.getByPlaceholder(/اسم ضيف/).fill("");
      // date mode + preset
      await page.getByRole("radio", { name: "موجودين في الفترة" }).click();
      await page.waitForTimeout(600);
      entry.afterStayMode = (await metrics(page)).count;
      await page.getByRole("radio", { name: "الوصول في الفترة" }).click();
      await page.getByLabel("فترة سريعة").selectOption({ label: "النهارده" });
      await page.waitForTimeout(800);
      entry.afterToday = (await metrics(page)).count;
      await page.getByLabel("فترة سريعة").selectOption({ label: "7 أيام" });
      await page.waitForTimeout(800);
      // advanced filters panel
      await page.getByRole("button", { name: /فلاتر متقدمة/ }).click();
      await page.waitForTimeout(200);
      await page.screenshot({ path: `${out}/${theme}-${w}-advanced.png` });
      await page.getByRole("button", { name: /فلاتر متقدمة/ }).click();
      // the «…» menu of the first row that has one
      const more = page.getByRole("button", { name: /إجراءات تانية للحجز/ }).first();
      if (await more.count()) {
        await more.click();
        await page.waitForTimeout(300);
        entry.menuItems = await page.getByRole("menuitem").allTextContents();
        await page.screenshot({ path: `${out}/${theme}-${w}-menu.png` });
        await page.keyboard.press("Escape");
        await page.waitForTimeout(400);
      }
      // quick «تم التسكين» on the first row that offers it
      const quick = page.getByRole("button", { name: /تم التسكين|تم التنفيذ/ }).first();
      if (await quick.count()) {
        await quick.click();
        await page.waitForTimeout(1200);
        entry.afterQuick = await page.locator("[data-sonner-toast]").allTextContents();
        entry.dialogOpen = await page.getByRole("dialog").count();
        await page.screenshot({ path: `${out}/${theme}-${w}-quick.png` });
        await page.keyboard.press("Escape");
      }
      entry.errors = [...errors];
    }
    report.push(entry);
    await page.close();
  }
  // the other screens that share the component, the empty and the error states
  for (const [extra, name] of [
    ["&phase=running", "running"],
    ["&phase=done", "done"],
    ["&empty=1", "empty"],
    ["&error=1", "error"],
  ]) {
    const { page, errors } = await open(theme, 1440, 900, extra);
    await page.screenshot({ path: `${out}/${theme}-1440-${name}.png` });
    report.push({ theme, viewport: "1440x900", state: name, ...(await metrics(page)), errors });
    await page.close();
  }
}

await browser.close();
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
