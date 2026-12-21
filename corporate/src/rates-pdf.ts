import { jsPDF } from "jspdf";
import {
  dayLabel,
  money,
  type SiteHotel,
  type SitePeriod,
  type SitePerson,
} from "../../src/features/corporate/model";
import { COMPANY_LOGO, photoUrl } from "./api";
import type { Lang } from "./i18n";
import { cur, destName } from "./parts";

type RateGroup = { h: SiteHotel; periods: SitePeriod[] };
type HotelBlock = RateGroup & { showDestination: boolean; continuation: boolean };

const WIDTH = 620;
const HEIGHT = 877;
const MARGIN = 28;
const CONTENT = WIDTH - 2 * MARGIN;
const TOP = 91;
const SECTION = 34;
const HOTEL_HEAD = 29;
const TABLE_HEAD = 20;
const ROW = 35;
const GAP = 9;
const INK = "#0b283e";
const TEAL = "#087567";
const LINE = "#d9e5ea";
const SITE = "system.alocation.com.eg/corporate";
const OCCUPANCIES = ["sgl", "dbl", "tpl", "quad"] as const;

function paginate(groups: RateGroup[], bottom: number) {
  const pages: HotelBlock[][] = [[]];
  let y = TOP;
  let destination: string | undefined;
  for (const group of groups) {
    let offset = 0;
    while (offset < group.periods.length) {
      let showDestination = destination !== group.h.destination;
      const overhead = HOTEL_HEAD + TABLE_HEAD + GAP;
      if (y + overhead + ROW + (showDestination ? SECTION : 0) > bottom) {
        pages.push([]);
        y = TOP;
        showDestination = true;
      }
      const available = Math.floor((bottom - y - overhead - (showDestination ? SECTION : 0)) / ROW);
      const periods = group.periods.slice(offset, offset + available);
      pages[pages.length - 1]!.push({
        h: group.h, periods, showDestination, continuation: offset > 0,
      });
      y += overhead + ROW * periods.length + (showDestination ? SECTION : 0);
      destination = group.h.destination;
      offset += periods.length;
    }
  }
  return pages;
}

async function image(url: string): Promise<HTMLImageElement | null> {
  if (!url) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timeout = window.setTimeout(() => resolve(null), 5000);
    const finish = (value: HTMLImageElement | null) => {
      window.clearTimeout(timeout);
      resolve(value);
    };
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = url;
  });
}

function paintPhoto(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number, y: number, w: number, h: number,
) {
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
}

function paintBadge(ctx: CanvasRenderingContext2D, logo: HTMLImageElement, x: number, y: number, size: number) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2 - 1, 0, 2 * Math.PI);
  ctx.clip();
  paintPhoto(ctx, logo, x, y, size, size);
  ctx.restore();
}

function contactColumns(people: SitePerson[], lang: Lang) {
  const titles = {
    reservation: "Reservation Team",
    management: lang === "ar" ? "الإدارة" : "Management",
    financial: lang === "ar" ? "الحسابات" : "Accounts",
  };
  type Kind = keyof typeof titles;
  const limit = Math.max(4, Math.ceil(people.length / 3));
  return (Object.keys(titles) as Kind[]).flatMap((kind) => {
    const contacts = people.filter((p) => p.kind === kind && p.phone);
    const columns = [];
    for (let i = 0; i < contacts.length; i += limit) {
      columns.push({ title: titles[kind], contacts: contacts.slice(i, i + limit) });
    }
    return columns;
  });
}

function pageCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * 2;
  canvas.height = HEIGHT * 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("PDF canvas unavailable");
  ctx.scale(2, 2);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.textBaseline = "middle";
  return { canvas, ctx };
}

function label(
  ctx: CanvasRenderingContext2D, value: string, x: number, y: number,
  { size = 12, weight = 600, color = INK, align = "left", direction = "ltr", width = CONTENT }:
    { size?: number; weight?: number; color?: string; align?: CanvasTextAlign; direction?: CanvasDirection; width?: number } = {},
) {
  ctx.font = `${weight} ${size}px Cairo, sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.direction = direction;
  ctx.fillText(value, x, y, width);
}

function rect(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

export async function downloadRatesPdf(
  rows: RateGroup[], lang: Lang, selection: string, coverUrl: string, fallbackLogo: string,
  people: SitePerson[],
) {
  if (!rows.length) return;
  const rtl = lang === "ar";
  const direction = rtl ? "rtl" : "ltr";
  const align = rtl ? "right" : "left";
  const edge = rtl ? WIDTH - MARGIN : MARGIN;
  const title = rtl ? "أسعار الفنادق للشركات" : "Corporate hotel rates";
  const groups = new Map<string, RateGroup[]>();
  for (const row of rows) {
    const group = groups.get(row.h.destination) ?? [];
    group.push(row);
    groups.set(row.h.destination, group);
  }
  const contacts = contactColumns(people, lang);
  const contactRows = Math.max(0, ...contacts.map((column) => column.contacts.length));
  const contactRowHeight = contactRows > 6 ? 13 : 15;
  const footerTop = contacts.length ? 831 - 24 - contactRows * contactRowHeight : 840;
  const pages = paginate([...groups.values()].flat(), footerTop - 10);
  const [cover, logo] = await Promise.all([
    image(coverUrl),
    image(COMPANY_LOGO).then((img) => img ?? image(fallbackLogo)),
    document.fonts.load("600 14px Cairo", "أسعار الفنادق"),
    document.fonts.load("800 14px Cairo", "أسعار الفنادق"),
  ]);
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4", compress: true });
  doc.setProperties({ title: "Location Travel - Corporate hotel rates" });
  const writePage = (canvas: HTMLCanvasElement, index: number) => {
    if (index) doc.addPage();
    doc.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0,
      doc.internal.pageSize.getWidth(), doc.internal.pageSize.getHeight(), undefined, "FAST");
    canvas.width = canvas.height = 0;
  };
  const footer = (ctx: CanvasRenderingContext2D, number: number, dark = false) => {
    const color = dark ? "#fff" : INK;
    if (contacts.length) {
      rect(ctx, dark ? "#123950" : "#edf5f6", MARGIN, footerTop, CONTENT, 839 - footerTop);
      const columnWidth = CONTENT / contacts.length;
      contacts.forEach((column, i) => {
        const x = MARGIN + (rtl ? contacts.length - i - 1 : i) * columnWidth;
        if (i) {
          rect(ctx, dark ? "#416172" : LINE, rtl ? x + columnWidth : x, footerTop + 7, 1, 825 - footerTop);
        }
        label(ctx, column.title, x + columnWidth / 2, footerTop + 11,
          { align: "center", direction, color: dark ? "#a6ede1" : TEAL, size: 10, weight: 800, width: columnWidth - 10 });
        column.contacts.forEach((p, row) => {
          const y = footerTop + 25 + row * contactRowHeight;
          label(ctx, p.name, x + columnWidth - 6, y,
            { align: "right", direction, color, size: 9, width: columnWidth * 0.60 - 8 });
          label(ctx, p.phone, x + 6, y,
            { color, size: 9, weight: 800, width: columnWidth * 0.40 - 6 });
        });
      });
    }
    rect(ctx, TEAL, MARGIN, 844, CONTENT, 1);
    label(ctx, SITE, MARGIN, 858, { color, size: 10 });
    label(ctx, `${number} / ${pages.length + 1}`, WIDTH - MARGIN, 858, { color, align: "right", size: 10 });
  };

  const first = pageCanvas();
  rect(first.ctx, INK, 0, 0, WIDTH, HEIGHT);
  if (cover) paintPhoto(first.ctx, cover, 0, 0, WIDTH, HEIGHT);
  const fade = first.ctx.createLinearGradient(0, 0, 0, 408);
  fade.addColorStop(0, "#071e35");
  fade.addColorStop(0.48, "rgba(7,30,53,.89)");
  fade.addColorStop(1, "rgba(7,30,53,0)");
  first.ctx.fillStyle = fade;
  first.ctx.fillRect(0, 0, WIDTH, 408);
  if (logo) paintBadge(first.ctx, logo, (WIDTH - 90) / 2, 43, 90);
  label(first.ctx, "Location Travel", WIDTH / 2, 150,
    { color: "#fff", align: "center", size: 20, weight: 800 });
  rect(first.ctx, "#22cfb6", WIDTH / 2 - 21, 171, 42, 3);
  label(first.ctx, title, WIDTH / 2, 216,
    { color: "#fff", align: "center", direction, size: 36, weight: 800 });
  label(first.ctx, destName(selection, lang), WIDTH / 2, 257,
    { color: "#b7f2e6", align: "center", direction, size: 16 });

  first.ctx.beginPath();
  first.ctx.moveTo(0, footerTop - 11);
  first.ctx.quadraticCurveTo(WIDTH * 0.64, footerTop - 13, WIDTH, footerTop - 60);
  first.ctx.lineTo(WIDTH, HEIGHT);
  first.ctx.lineTo(0, HEIGHT);
  first.ctx.closePath();
  first.ctx.fillStyle = INK;
  first.ctx.fill();
  footer(first.ctx, 1, true);
  writePage(first.canvas, 0);

  for (const [index, blocks] of pages.entries()) {
    const photos = await Promise.all(blocks.map(({ h }) => image(photoUrl(h.card || h.hero))));
    const { canvas, ctx } = pageCanvas();
    rect(ctx, INK, 0, 0, WIDTH, 70);
    if (logo) paintBadge(ctx, logo, rtl ? MARGIN : WIDTH - MARGIN - 43, 13, 43);
    label(ctx, title, edge, 35, { color: "#fff", direction, align, size: 23, weight: 800, width: CONTENT - 56 });
    let y = TOP;
    for (const [blockIndex, block] of blocks.entries()) {
      const { h, periods, showDestination, continuation } = block;
      if (showDestination) {
        rect(ctx, TEAL, MARGIN, y, CONTENT, 26);
        label(ctx, destName(h.destination, lang) || (rtl ? "فنادق أخرى" : "Other hotels"),
          edge + (rtl ? -10 : 10), y + 13, { color: "#fff", direction, align, size: 15, weight: 800 });
        y += SECTION;
      }
      const name = continuation ? `${h.name} ${rtl ? "(تابع)" : "(continued)"}` : h.name;
      label(ctx, name, edge, y + 13, { direction, align, size: 16, weight: 800, width: CONTENT * 0.59 });
      label(ctx, h.meal_plan, rtl ? MARGIN : WIDTH - MARGIN, y + 13,
        { direction, align: rtl ? "left" : "right", color: TEAL, size: 11, width: CONTENT * 0.38 });
      y += HOTEL_HEAD;

      const photo = photos[blockIndex];
      const tableWidth = CONTENT - (photo ? 86 : 0);
      const start = rtl ? MARGIN : WIDTH - MARGIN - tableWidth;
      if (photo) paintPhoto(ctx, photo, rtl ? WIDTH - MARGIN - 76 : MARGIN, y, 76, Math.min(72, TABLE_HEAD + ROW * periods.length));
      const columns = OCCUPANCIES.filter((k) => block.periods.some((p) => p[k] != null));
      const dateWidth = columns.length ? tableWidth * 0.49 : tableWidth;
      const priceWidth = (tableWidth - dateWidth) / Math.max(columns.length, 1);
      const dateCenter = rtl ? start + tableWidth - dateWidth / 2 : start + dateWidth / 2;
      const priceCenter = (i: number) =>
        rtl ? start + tableWidth - dateWidth - priceWidth * (i + 0.5) : start + dateWidth + priceWidth * (i + 0.5);
      rect(ctx, "#e8f1f4", start, y, tableWidth, TABLE_HEAD);
      label(ctx, rtl ? "الفترة" : "Period", dateCenter, y + TABLE_HEAD / 2, { align: "center", direction, size: 11 });
      columns.forEach((k, i) => label(ctx, k.toUpperCase(), priceCenter(i), y + TABLE_HEAD / 2, { align: "center", size: 11 }));
      y += TABLE_HEAD;
      for (const period of periods) {
        rect(ctx, LINE, start, y, tableWidth, 1);
        label(ctx, `${dayLabel(period.from)} – ${dayLabel(period.to)}`, dateCenter, y + 11,
          { align: "center", size: 10, width: dateWidth - 6 });
        const meta = [period.room, period.meal === h.meal_plan ? "" : period.meal, cur(period.currency, lang)].filter(Boolean);
        label(ctx, meta.join(" · "), dateCenter, y + 24, { direction, align: "center", size: 9, color: "#415967", width: dateWidth - 6 });
        columns.forEach((k, i) =>
          label(ctx, money(period[k]), priceCenter(i), y + ROW / 2,
            { align: "center", size: 12, weight: 800, color: TEAL, width: priceWidth - 4 }));
        y += ROW;
      }
      rect(ctx, LINE, start, y, tableWidth, 1);
      y += GAP;
    }
    footer(ctx, index + 2);
    writePage(canvas, index + 1);
  }
  doc.save("location-travel-corporate-rates.pdf");
}
