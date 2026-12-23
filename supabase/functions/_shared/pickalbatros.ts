export type TextItem = { text: string; x: number; y: number; w: number };
export type Page = { page: number; items: TextItem[] };
export type Rule = {
  page: number; text: string; kind: "commission" | "gala" | "child" | "occupancy" | "term";
  status: "explicit" | "review"; hotel?: string | undefined; room?: string | undefined;
  percent?: number | undefined; amount?: number | undefined; minAge?: number | undefined; maxAge?: number | undefined; child?: number | undefined;
  basis?: string | undefined; reason?: string | undefined; from?: string | undefined; to?: string | undefined;
};
export type Rate = {
  page: number; hotel: string; room: string; from: string; to: string;
  amount: number; currency: string; meal: string | null; unit: "DBL_OR_UNIT";
  commission: number | null; status: "explicit" | "review"; source: string;
};
export type Contract = { template: "pickalbatros-hrg"; hotels: string[]; rates: Rate[]; rules: Rule[]; issues: string[] };

const datePattern = /^\d{2}-\d{2}-\d{2}$/;
const amountPattern = /^([\d,]+\.\d{2})\s*(EGP)$/i;
const center = (item: TextItem) => item.x + item.w / 2;
const ordered = (items: TextItem[]) => [...items].sort((a, b) => a.y - b.y || a.x - b.x);
const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

function iso(value: string) {
  const [day, month, year] = value.split("-");
  const date = "20" + year + "-" + month + "-" + day;
  const check = new Date(date + "T00:00:00Z");
  return Number.isFinite(check.valueOf()) && check.toISOString().slice(0, 10) === date ? date : null;
}

function alignedLines(items: TextItem[]) {
  const rows: TextItem[][] = [];
  for (const item of ordered(items)) {
    const last = rows.at(-1);
    if (last && Math.abs(last[0]!.y - item.y) <= 2.5) last.push(item);
    else rows.push([item]);
  }
  return rows.map((row) => ({
    y: row[0]!.y, x: Math.min(...row.map((i) => i.x)),
    text: tidy(row.sort((a, b) => a.x - b.x).map((i) => i.text).join(" ")),
  }));
}

function hotelNames(items: TextItem[]) {
  const groups: { start: number; name: string }[] = [];
  let lines: TextItem[] = [];
  for (const item of ordered(items)) {
    if (/^\*{3,}$/.test(item.text)) {
      if (lines.length) groups.push({ start: lines[0]!.y, name: tidy(lines.map((i) => i.text).join(" ")) });
      lines = [];
    } else lines.push(item);
  }
  if (lines.length) groups.push({ start: lines[0]!.y, name: tidy(lines.map((i) => i.text).join(" ")) });
  return groups;
}

function readTable(page: Page, issues: string[], rules: Rule[]) {
  const { items, page: number } = page;
  const header = items.find((i) => i.text === "Hotel Name");
  if (!header) return [];
  const roomHeader = items.find((i) => /^Room(?: Type)?$/.test(i.text) && Math.abs(i.y - header.y) < 12);
  const gala = items.find((i) => i.text === "Gala Dinner" && Math.abs(i.y - header.y) < 42);
  const dateHeader = items.filter((i) => /^(From|Till)$/.test(i.text) && Math.abs(i.y - header.y) < 50)
    .sort((a, b) => a.x - b.x);
  if (!roomHeader || !gala || !dateHeader.length || dateHeader.length % 2 ||
      dateHeader.some((i, k) => i.text !== (k % 2 ? "Till" : "From"))) {
    issues.push("صفحة " + number + ": رأس جدول غير مدعوم.");
    return [];
  }

  const datesByAnchor = dateHeader.map(() => [] as TextItem[]);
  for (const date of items.filter((i) => datePattern.test(i.text) && i.y > dateHeader[0]!.y && i.y < header.y + 55 && i.x < gala.x)) {
    const nearest = dateHeader.reduce((best, anchor, index) =>
      Math.abs(center(anchor) - center(date)) < Math.abs(center(dateHeader[best]!) - center(date)) ? index : best, 0);
    datesByAnchor[nearest]!.push(date);
  }
  const bands = [];
  for (let i = 0; i < dateHeader.length; i += 2) {
    const starts = ordered(datesByAnchor[i]!);
    const ends = ordered(datesByAnchor[i + 1]!);
    const periods = starts.map((start, j) => ({
      from: iso(start.text), to: iso(ends[j]?.text ?? ""), evidence: start.text + " → " + (ends[j]?.text ?? ""),
    }));
    const valid = starts.length > 0 && starts.length === ends.length &&
      periods.every((p) => p.from && p.to && p.from <= p.to);
    if (!valid) issues.push("صفحة " + number + ": تواريخ عمود " + (i / 2 + 1) + " تحتاج مراجعة.");
    bands.push({ x: (center(dateHeader[i]!) + center(dateHeader[i + 1]!)) / 2, periods: valid ? periods : [] });
  }

  const firstDataY = Math.max(header.y, ...datesByAnchor.flat().map((i) => i.y)) + 2;
  const end = items.filter((i) => i.y > firstDataY && /^(Terms & Conditions|Supplements of|Children Policy)/i.test(i.text))
    .sort((a, b) => a.y - b.y)[0]?.y ?? Infinity;
  const hotelEdge = center(roomHeader) - 27;
  const table = items.filter((i) => i.y > firstDataY && i.y < end);
  const names = hotelNames(table.filter((i) => center(i) < hotelEdge && !/^▪/.test(i.text)));
  const priceItems = table.filter((i) => i.x > dateHeader[0]!.x - 14 && i.x < gala.x - 22 && amountPattern.test(i.text));
  const lines: TextItem[][] = [];
  for (const item of ordered(priceItems)) {
    const row = lines.at(-1);
    if (row && Math.abs(row[0]!.y - item.y) <= 2.5) row.push(item);
    else lines.push([item]);
  }

  const roomLabels = lines.map(() => [] as TextItem[]);
  for (const label of table.filter((i) => center(i) >= hotelEdge && center(i) < dateHeader[0]!.x - 8 && !amountPattern.test(i.text))) {
    if (!lines.length) break;
    const nearest = lines.reduce((best, row, index) =>
      Math.abs(row[0]!.y - label.y) < Math.abs(lines[best]![0]!.y - label.y) ? index : best, 0);
    if (Math.abs(lines[nearest]![0]!.y - label.y) < 18) roomLabels[nearest]!.push(label);
  }

  const allText = alignedLines(items).map((line) => line.text);
  const commissionLine = allText.find((line) => /commissionable\s+\d+(?:\.\d+)?%\s+for travel agents/i.test(line));
  const commission = commissionLine ? Number(commissionLine.match(/commissionable\s+(\d+(?:\.\d+)?)/i)![1]) : null;
  const defaultMeal = commissionLine?.match(/based on (.+?) basis/i)?.[1] ?? null;
  if (commissionLine) rules.push({ page: number, text: commissionLine, kind: "commission", percent: commission!, status: "explicit" });

  const rates: Rate[] = [];
  for (const [index, line] of lines.entries()) {
    const y = line[0]!.y;
    const group = names.filter((g) => g.start <= y + 3).at(-1) ?? names[0];
    const room = tidy(ordered(roomLabels[index]!).map((i) => i.text).join(" "));
    if (!group || !room) {
      issues.push("صفحة " + number + ": تعذّر ربط صف " + (index + 1) + " بالفندق أو الغرفة: " + line.map((i) => i.text).join(" | "));
      continue;
    }
    const hotel = group.name;
    const meal = /Ultra All-Inclusive/i.test(hotel) ? "Ultra All-Inclusive" : defaultMeal;
    const seen = new Set<number>();
    for (const price of line) {
      const bandIndex = bands.reduce((best, band, j) =>
        Math.abs(band.x - center(price)) < Math.abs(bands[best]!.x - center(price)) ? j : best, 0);
      if (seen.has(bandIndex)) {
        issues.push("صفحة " + number + ": سعر إضافي محتاج مطابقة في " + hotel + " / " + room + ": " + price.text);
        continue;
      }
      seen.add(bandIndex);
      const hit = amountPattern.exec(price.text)!;
      for (const p of bands[bandIndex]!.periods) rates.push({
        page: number, hotel, room, from: p.from!, to: p.to!, amount: Number(hit[1]!.replace(/,/g, "")),
        currency: hit[2]!.toUpperCase(), unit: "DBL_OR_UNIT", meal, commission,
        status: commission === null || !meal ? "review" : "explicit",
        source: hotel + " | " + room + " | " + p.evidence + " | " + price.text,
      });
    }
    if (seen.size !== bands.length) issues.push("صفحة " + number + ": أعمدة أسعار ناقصة أو غير واضحة في " + hotel + " / " + room + ".");
  }

  const galaLines = alignedLines(table.filter((i) => i.x >= gala.x - 22));
  const galaAmounts = galaLines.map((line) => ({
    ...line, text: line.text.replace(/(?<=\d)\s+(?=[\d.])/g, ""),
  })).filter((line) => amountPattern.test(line.text));
  for (const price of galaAmounts) {
    const hotel = names.filter((g) => g.start <= price.y + 3).at(-1)?.name ?? names[0]?.name;
    const labels = table.filter((i) => i.x >= gala.x - 22 && i.y <= price.y && /MASS|N.Year|New Year/i.test(i.text));
    const event = ordered(labels).at(-1)?.text;
    rules.push({ page: number, hotel, kind: "gala", amount: Number(amountPattern.exec(price.text)![1]!.replace(/,/g, "")),
      percent: 0, basis: "EGP/person · Net / Non-Commissionable", status: event ? "explicit" : "review",
      text: (event ? event + " | " : "") + price.text,
      ...(!event ? { reason: "تاريخ أو مناسبة العشاء تحتاج مراجعة." } : {}),
    });
  }
  return rates;
}

export function parsePickalbatros(pages: Page[]): Contract {
  const issues: string[] = [];
  const rules: Rule[] = [];
  const rates = pages.flatMap((p) => readTable(p, issues, rules));
  if (!rates.length || !rates.some((r) => /albatros/i.test(r.hotel))) {
    throw new Error("تعذّر قراءة قالب باتروس. الملف محتاج نسخة PDF نصية بنفس تنسيق العقد.");
  }
  const hotels = [...new Set(rates.map((r) => r.hotel))];
  for (const page of pages) {
    const localHotels = [...new Set(rates.filter((row) => row.page === page.page).map((row) => row.hotel))];
    const local = localHotels.length === 1 ? localHotels[0] : undefined;
    for (const { text } of alignedLines(page.items)) {
      const percentage = text.match(/(?:commission(?:able)?(?:\s+(?:is|of|at))?\s*(\d+(?:\.\d+)?)\s*%|(\d+(?:\.\d+)?)\s*%\s+commission)/i);
      if (!percentage || rules.some((rule) => rule.kind === "commission" && rule.page === page.page && rule.text === text)) continue;
      const hotel = hotels.find((name) => text.toLowerCase().includes(name.toLowerCase())) ?? local;
      const matches = [...new Set(rates.filter((row) => row.hotel === hotel &&
        text.toUpperCase().includes(row.room.toUpperCase())).map((row) => row.room))];
      // Substring room labels (e.g. STD SV inside Deluxe STD SV) must not widen an exception.
      const room = matches.length === 1 ? matches[0] : undefined;
      const dates = [...text.matchAll(/\b\d{2}-\d{2}-\d{2}\b/g)].map((match) => iso(match[0]));
      const from = dates.length === 2 ? dates[0] ?? undefined : undefined;
      const to = dates.length === 2 ? dates[1] ?? undefined : undefined;
      const percent = Number(percentage[1] ?? percentage[2]);
      rules.push({ page: page.page, text, kind: "commission", hotel, room, from, to, percent,
        status: "review", reason: "عمولة خاصة تحتاج اعتماد النطاق قبل استخدامها في الحساب." });
    }
  }
  for (const page of pages) {
    const lines = alignedLines(page.items);
    for (const [i, line] of lines.entries()) {
      if (line.x > 55 || !/^(▪|•|DBL Family Room|TPL Family Room|Quadruple Family Room)/i.test(line.text) || /commissionable\s+\d+/i.test(line.text)) continue;
      let text = line.text;
      for (let j = i + 1; j < lines.length; j++) {
        const next = lines[j]!;
        if (next.x < 49 || next.x > 60 || /^(▪|•|Hotel Name)/.test(next.text) || next.y - lines[j - 1]!.y > 16) break;
        text += " " + next.text;
      }
      const kind = /child|infant/i.test(text) ? "child" : /single supplement|adult reduction|family room charge|maximum|duplex|capacity|adult[s ]+only/i.test(text) ? "occupancy" : null;
      if (!kind) continue;
      const hotelHeader = page.items.find((item) => item.text === "Hotel Name");
      const local = hotelHeader && line.y > hotelHeader.y
        ? [...new Set(rates.filter((r) => r.page === page.page).map((r) => r.hotel))]
        : [];
      const explicitHotel = /Jungle Aqua Park &|& Pickalbatros/i.test(text) ? undefined
        : /Pickalbatros Jungle Aqua Park/i.test(text) ? hotels.find((hotel) => /Jungle Aqua Park/i.test(hotel))
        : /Pickalbatros Water Valley/i.test(text) ? hotels.find((hotel) => /Water Valley/i.test(hotel))
        : undefined;
      const roomPattern = /Premium Family Suite/i.test(text) ? /Premium Family Suite/i
        : /Bungalow adult rate/i.test(text) ? /Bungalow/i : null;
      const explicitRoom = explicitHotel && roomPattern
        ? rates.find((r) => r.hotel === explicitHotel && roomPattern.test(r.room))?.room : undefined;
      const age = text.match(/from\s+(\d+(?:\.\d+)?)\s+till\s+(\d+(?:\.\d+)?)/i);
      const child = text.match(/\b([123])(?:st|nd|rd)\s+Child/i);
      const percent = text.match(/(\d+(?:\.\d+)?)\s*%/);
      const basis = /free of charge/i.test(text) ? "free"
        : /half twin/i.test(text) ? "half-twin" : /adult rate/i.test(text) ? "adult-rate" : undefined;
      rules.push({ page: page.page, text, kind, status: explicitRoom ? "explicit" : "review",
        hotel: explicitHotel ?? (local.length === 1 ? local[0] : undefined), room: explicitRoom,
        minAge: age ? Number(age[1]) : undefined, maxAge: age ? Number(age[2]) : undefined,
        child: child ? Number(child[1]) : undefined, percent: percent ? Number(percent[1]) : undefined, basis,
        ...(!explicitRoom ? { reason: "نطاق الغرف أو الاستثناءات يحتاج اعتماد قبل الحساب." } : {}),
      });
    }
  }
  return { template: "pickalbatros-hrg", hotels, rates, rules, issues };
}
