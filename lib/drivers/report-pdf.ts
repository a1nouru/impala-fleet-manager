// Driver Records as a designed A4 report, drawn as vectors with jsPDF.
import type { jsPDF } from "jspdf";
import type { UserOptions } from "jspdf-autotable";
import { format, parseISO } from "date-fns";
import { COMPONENTS, COMPONENT_COLORS, MIN_DAYS_DRIVEN, TIERS, pointsLost, type DriverScore, type Tier } from "./score";

export interface DriverReport {
  company: { name: string; logo: string | null; accent: string };
  range: { from: string; to: string };
  /** Every driver, in ranking order (unranked last). */
  scores: DriverScore[];
  kpis: { title: string; value: number; note: string }[];
  medianScore: number;
  note: string | null;
}

const PAGE = { w: 210, h: 297 };
const M = 16;
const TOP = 30;
const BOTTOM = PAGE.h - 18;
const W = PAGE.w - 2 * M;
const BAR_ROW = 5.6;
const LIST_ROW = 6.4;

const INK = "#1c1c1f";
const BODY = "#4b4b52";
const MUTED = "#7a7a82";
const LINE = "#e7e7ea";
const SOFT = "#f4f4f5";

const TIER: Record<Tier, { label: string; color: string }> = {
  raise: { label: "Raise-eligible", color: "#1c8049" },
  good: { label: "Good", color: "#84b84a" },
  watch: { label: "Watch", color: "#e0a526" },
  insufficient: { label: "Not enough data", color: "#c4c4c8" },
};

type Font = "helvetica" | "times" | "courier";
type TextOpts = { font?: Font; bold?: boolean; align?: "left" | "right" | "center"; charSpace?: number };

const aoa = (n: number) => `AOA ${Math.round(n).toLocaleString("en-US")}`;
const num = (n: number) => Math.round(n).toLocaleString("en-US");
const day = (d: string) => format(parseISO(d), "d MMM yyyy");
const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** The executive summary, written from the numbers. */
function summary(report: DriverReport, ranked: DriverScore[]) {
  const raise = ranked.filter((s) => s.tier === "raise");
  const sum = (f: (s: DriverScore) => number) => report.scores.reduce((a, s) => a + f(s), 0);
  const out = [
    `${ranked.length} of ${report.scores.length} drivers drove ${MIN_DAYS_DRIVEN} or more days in this period and were scored. ` +
      (raise.length
        ? `${raise.length === 1 ? "One driver is" : `${raise.length} drivers are`} raise-eligible (score ${TIERS.raise}+): ${list(raise.map((s) => `${s.name} (${s.score})`))}. `
        : `No driver reached the raise threshold of ${TIERS.raise}. `) +
      `The median score is ${report.medianScore}.`,
  ];
  if (ranked.length > 1) {
    const low = ranked.reduce((a, s) => (s.score! < a.score! ? s : a));
    const why = pointsLost(low).slice(0, 2).map((c) => c.label.toLowerCase());
    out.push(`The top score is ${ranked[0].name} (${ranked[0].score}). The lowest is ${low.name} (${low.score}), who loses most points on ${list(why)}.`);
  }
  out.push(
    `Across all drivers the period used ${sum((s) => s.tires)} tires, ${sum((s) => s.clutches)} clutch discs, ${sum((s) => s.brakes)} brake parts and ` +
      `${sum((s) => s.wearParts)} other spare parts (oil, filters and silicone excluded), for ${aoa(sum((s) => s.maintenanceCost))} of maintenance.`,
  );
  if (report.note) out.push(report.note);
  return out;
}

export async function downloadDriverReport(report: DriverReport) {
  const [{ jsPDF }, { default: autoTable }, logo] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
    report.company.logo ? loadImage(report.company.logo) : null,
  ]);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const accent = report.company.accent;
  const ranked = report.scores.filter((s) => s.score !== null);
  const unranked = report.scores.filter((s) => s.score === null);
  let y = TOP + 4;

  const ensure = (h: number) => { if (y + h > BOTTOM) { doc.addPage(); y = TOP; } };
  const text = (t: string, x: number, ty: number, size: number, color = INK, o: TextOpts = {}) => {
    doc.setFont(o.font ?? "helvetica", o.bold ? "bold" : "normal").setFontSize(size).setTextColor(color);
    doc.text(t, x, ty, { baseline: "middle", align: o.align, charSpace: o.charSpace });
  };
  const label = (t: string, x: number, ty: number, color = MUTED, size = 7, align?: TextOpts["align"]) =>
    text(t.toUpperCase(), x, ty, size, color, { font: "courier", charSpace: align === "right" ? 0 : 0.5, align });
  const fit = (t: string, maxW: number, size: number) => {
    doc.setFont("helvetica", "normal").setFontSize(size);
    if (doc.getTextWidth(t) <= maxW) return t;
    while (t.length > 1 && doc.getTextWidth(`${t}...`) > maxW) t = t.slice(0, -1);
    return `${t.trimEnd()}...`;
  };
  const section = (title: string, minBody: number) => {
    ensure(12 + minBody);
    y += 4;
    label(title, M, y, accent, 8);
    y += 7;
  };
  const table = (opts: UserOptions) => {
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M, top: TOP, bottom: PAGE.h - BOTTOM },
      theme: "plain",
      ...opts,
      styles: { font: "helvetica", fontSize: 8, textColor: INK, cellPadding: { top: 2.2, bottom: 2.2, left: 2.5, right: 2.5 }, valign: "middle", ...opts.styles },
      headStyles: { font: "courier", fontSize: 6.5, textColor: MUTED, fillColor: SOFT },
      alternateRowStyles: { fillColor: "#fafafa" },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  };

  // Title
  text("Driver Records Report", M, y, 24, INK, { font: "times", bold: true });
  y += 8;
  label(`Reporting period  ·  ${day(report.range.from)} to ${day(report.range.to)}  ·  Generated ${format(new Date(), "d MMM yyyy")}`, M, y);
  y += 6;

  section("Executive summary", 20);
  for (const p of summary(report, ranked)) {
    const lines = doc.setFont("helvetica", "normal").setFontSize(9.5).splitTextToSize(p, W) as string[];
    ensure(lines.length * 4.6);
    doc.setTextColor(BODY).text(lines, M, y, { baseline: "middle", lineHeightFactor: 1.45 });
    y += lines.length * 4.6 + 2.5;
  }

  // Key figures: an open row split by hairlines
  section("Key figures", 22);
  const cw = W / report.kpis.length;
  doc.setDrawColor(LINE).setLineWidth(0.25).line(M, y - 3, M + W, y - 3).line(M, y + 17, M + W, y + 17);
  report.kpis.forEach((k, i) => {
    const x = M + i * cw;
    const pad = i ? 3.5 : 0;
    if (i) doc.line(x, y - 3, x, y + 17);
    text(String(k.value), x + pad, y + 4.5, 20, INK, { font: "times", bold: true });
    text(fit(k.title, cw - pad - 2, 7.5), x + pad, y + 10.5, 7.5, INK, { bold: true });
    text(fit(k.note, cw - pad - 2, 6.5), x + pad, y + 14, 6.5, MUTED);
  });
  y += 22;

  if (ranked.length) {
    section("Driver ranking", 3 * LIST_ROW);
    for (const [i, s] of ranked.entries()) {
      ensure(LIST_ROW);
      doc.setFillColor(TIER[s.tier].color).circle(M + 1.3, y, 1.3, "F");
      text(`${i + 1}.`, M + 5, y, 8.5, MUTED);
      text(s.name, M + 11, y, 9);
      label(`${TIER[s.tier].label}  ·  ${s.daysDriven} days`, M + W - 12, y, MUTED, 6.5, "right");
      text(String(s.score), M + W, y, 10, INK, { font: "times", bold: true, align: "right" });
      doc.setDrawColor("#f1f1f3").setLineWidth(0.2).line(M, y + 3.2, M + W, y + 3.2);
      y += LIST_ROW;
    }

    section("Score breakdown", 8 + ranked.length * BAR_ROW);
    let lx = M;
    for (const c of COMPONENTS) {
      const t = `${c.label} (${c.weight})`;
      doc.setFillColor(COMPONENT_COLORS[c.key]).circle(lx + 1, y, 1, "F");
      text(t, lx + 2.6, y, 6.5, MUTED);
      lx += 2.6 + doc.getTextWidth(t) + 3.5;
    }
    y += 6;
    const nameW = 40, barW = W - nameW - 10;
    for (const s of ranked) {
      text(fit(s.name, nameW - 3, 7.5), M + nameW - 3, y, 7.5, MUTED, { align: "right" });
      let bx = M + nameW;
      for (const c of COMPONENTS) {
        const w = (s.points![c.key] / 100) * barW;
        if (w > 0.05) doc.setFillColor(COMPONENT_COLORS[c.key]).rect(bx, y - 1.8, w, 3.6, "F");
        bx += w;
      }
      text(String(s.score), bx + 2, y, 7.5, INK, { bold: true });
      y += BAR_ROW;
    }

    section("Where the lowest scorers lose points", 30);
    table({
      head: [["DRIVER", "SCORE", "POINTS LOST (OF WEIGHT)", "MAINTENANCE"]],
      body: [...ranked].sort((a, b) => a.score! - b.score!).slice(0, 5).map((s) => [
        s.name,
        String(s.score),
        pointsLost(s).slice(0, 3).map((c) => `${c.label} -${c.lost}/${c.weight}`).join("\n"),
        `${s.maintenanceEvents} logged\n${aoa(s.maintenanceCost)}`,
      ]),
      columnStyles: { 0: { cellWidth: 52 }, 1: { cellWidth: 16, fontStyle: "bold" }, 3: { cellWidth: 34 } },
    });

    section("Ranked drivers", 30);
    table({
      head: [["#", "DRIVER", "TIER", "SCORE", "DAYS", "REV/DAY", "TIRES", "CLUTCH", "BRAKES", "PARTS", "MAINT.", "DAMAGES"]],
      body: ranked.map((s, i) => [
        String(i + 1), s.name, TIER[s.tier].label, String(s.score),
        s.estimatedDays ? `${s.daysDriven} (${s.estimatedDays} est.)` : String(s.daysDriven),
        num(s.revenuePerDay), String(s.tires), String(s.clutches), String(s.brakes), String(s.wearParts),
        num(s.maintenanceCost), s.damageCount ? `${s.damageCount}\n${num(s.damageCost)}` : "0",
      ]),
      styles: { fontSize: 7, cellPadding: { top: 2, bottom: 2, left: 1.5, right: 1.5 } },
      columnStyles: {
        0: { textColor: MUTED, cellWidth: 6 }, 1: { cellWidth: 36 }, 2: { cellWidth: 19 }, 3: { fontStyle: "bold", cellWidth: 11 },
        4: { cellWidth: 19 }, 5: { cellWidth: 15 }, 6: { cellWidth: 10 }, 7: { cellWidth: 11 }, 8: { cellWidth: 11 }, 9: { cellWidth: 10 }, 10: { cellWidth: 14 },
      },
      didParseCell: ({ section: part, column, row, cell }) => {
        if (column.index >= 3) cell.styles.halign = "right";
        if (part === "body" && column.index === 2) cell.styles.textColor = TIER[ranked[row.index].tier].color;
      },
    });
    label("Money in AOA. Est. = days attributed from maintenance records.", M, y - 2, MUTED, 6);
    y += 2;
  }

  if (unranked.length) {
    section(`Not ranked: under ${MIN_DAYS_DRIVEN} days driven`, 30);
    table({
      head: [["DRIVER", "DAYS", "REV / DAY", "TIRES", "PARTS", "MAINT. COST"]],
      body: unranked.map((s) => [
        s.name, s.estimatedDays ? `${s.daysDriven} (${s.estimatedDays} est.)` : String(s.daysDriven),
        aoa(s.revenuePerDay), String(s.tires), String(s.wearParts), aoa(s.maintenanceCost),
      ]),
      columnStyles: { 0: { cellWidth: 62 } },
      didParseCell: ({ column, cell }) => { if (column.index >= 1) cell.styles.halign = "right"; },
    });
  }

  drawFrame(doc, report, logo);
  doc.save(`Driver-Records_${report.range.from}_${report.range.to}.pdf`);
}

/** Header (logo, report name) and footer (company, period, page x of y) on every page. */
function drawFrame(doc: jsPDF, report: DriverReport, logo: { data: string; ratio: number } | null) {
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    if (logo) doc.addImage(logo.data, "PNG", M, 10, 9 * logo.ratio, 9);
    else doc.setFont("times", "bold").setFontSize(12).setTextColor(INK).text(report.company.name, M, 14.5, { baseline: "middle" });
    doc.setFont("courier", "normal").setFontSize(7).setTextColor(MUTED)
      .text("DRIVER RECORDS", PAGE.w - M, 14.5, { align: "right", baseline: "middle", charSpace: 0.5 });
    doc.setDrawColor(LINE).setLineWidth(0.3).line(M, 23, PAGE.w - M, 23).line(M, PAGE.h - 13, PAGE.w - M, PAGE.h - 13);
    doc.setFontSize(6.5);
    doc.text(report.company.name, M, PAGE.h - 9, { baseline: "middle" });
    doc.text(`${day(report.range.from)} to ${day(report.range.to)}`.toUpperCase(), PAGE.w / 2, PAGE.h - 9, { align: "center", baseline: "middle" });
    doc.text(`PAGE ${p} OF ${pages}`, PAGE.w - M, PAGE.h - 9, { align: "right", baseline: "middle" });
  }
}

async function loadImage(src: string): Promise<{ data: string; ratio: number } | null> {
  try {
    const blob = await (await fetch(src)).blob();
    const data = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
    const { naturalWidth, naturalHeight } = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = data;
    });
    return { data, ratio: naturalWidth / naturalHeight };
  } catch {
    return null;
  }
}
