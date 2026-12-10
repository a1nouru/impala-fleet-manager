// Driver Records as a designed A4-landscape PDF, drawn as vectors with jsPDF.
import type { jsPDF } from "jspdf";
import { format, parseISO } from "date-fns";
import { COMPONENTS, COMPONENT_COLORS, MIN_DAYS_DRIVEN, pointsLost, type DriverScore, type Tier } from "./score";

export interface DriverReport {
  company: { name: string; logo: string | null };
  range: { from: string; to: string };
  /** Every driver, in ranking order (unranked last). */
  scores: DriverScore[];
  kpis: { title: string; value: number; note: string }[];
  note: string | null;
}

const PAGE = { w: 297, h: 210 };
const M = 14;
const TOP = 26;
const BOTTOM = PAGE.h - 16;
const W = PAGE.w - 2 * M;
const ROW = 5.6;
const MIN_ROW = 4.8;

const INK = "#18181b";
const MUTED = "#71717a";
const LINE = "#e4e4e7";
const SOFT = "#f4f4f5";

const TIER: Record<Tier, { label: string; fill: string; text: string }> = {
  raise: { label: "Raise-eligible", fill: "#059669", text: "#ffffff" },
  good: { label: "Good", fill: "#e4e4e7", text: INK },
  watch: { label: "Watch", fill: "#fef3c7", text: "#78350f" },
  insufficient: { label: "Not enough data", fill: "#ffffff", text: MUTED },
};

const WEAR = [
  { key: "tires", label: "Tires", value: (s: DriverScore) => s.per30.tires, color: COMPONENT_COLORS.tires },
  { key: "clutch", label: "Clutch discs", value: (s: DriverScore) => s.per30.clutches, color: COMPONENT_COLORS.clutch },
  { key: "brakes", label: "Brakes", value: (s: DriverScore) => s.per30.brakes, color: COMPONENT_COLORS.brakes },
  { key: "parts", label: "Spare parts", value: (s: DriverScore) => s.per30.wearParts, color: COMPONENT_COLORS.parts },
];

const aoa = (n: number) => `AOA ${Math.round(n).toLocaleString("en-US")}`;
const day = (d: string) => format(parseISO(d), "d MMM yyyy");

export async function downloadDriverReport(report: DriverReport) {
  const [{ jsPDF }, { default: autoTable }, logo] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
    report.company.logo ? loadImage(report.company.logo) : null,
  ]);
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const ranked = report.scores.filter((s) => s.score !== null);
  let y = TOP;

  const newPage = () => { doc.addPage(); y = TOP; };
  const ensure = (h: number) => { if (y + h > BOTTOM) newPage(); };
  const text = (t: string, x: number, ty: number, size: number, color = INK, style: "normal" | "bold" = "normal", align: "left" | "right" | "center" = "left") => {
    doc.setFont("helvetica", style).setFontSize(size).setTextColor(color);
    doc.text(t, x, ty, { align, baseline: "middle" });
  };
  const fit = (t: string, maxW: number, size: number) => {
    doc.setFontSize(size);
    if (doc.getTextWidth(t) <= maxW) return t;
    while (t.length > 1 && doc.getTextWidth(`${t}...`) > maxW) t = t.slice(0, -1);
    return `${t.trimEnd()}...`;
  };
  const sectionTitle = (title: string, sub?: string) => {
    text(title, M, y, 12, INK, "bold");
    if (sub) text(sub, M, y + 5.5, 8, MUTED);
    y += sub ? 11 : 7;
  };
  const legend = (items: { label: string; color: string }[], x: number) => {
    for (const i of items) {
      doc.setFillColor(i.color).roundedRect(x, y - 1.2, 2.4, 2.4, 0.5, 0.5, "F");
      text(i.label, x + 3.6, y, 7.5, MUTED);
      x += 3.6 + doc.getTextWidth(i.label) + 5;
    }
    y += 6;
  };
  /** Horizontal bars: name column, then stacked segments scaled to `max`, then an end label. */
  const bars = (x: number, w: number, rows: { name: string; segments: { value: number; color: string }[]; label: string }[], max: number, rowH = ROW) => {
    const nameW = 44, labelW = 24, barW = w - nameW - labelW;
    for (const r of rows) {
      text(fit(r.name, nameW - 3, 7.5), x + nameW - 3, y, 7.5, MUTED, "normal", "right");
      let bx = x + nameW;
      for (const seg of r.segments) {
        const sw = max > 0 ? (seg.value / max) * barW : 0;
        if (sw > 0.05) doc.setFillColor(seg.color).rect(bx, y - 2, sw, 4, "F");
        bx += sw;
      }
      text(r.label, bx + 2, y, 7.5, INK, "bold");
      y += rowH;
    }
  };

  // Title block
  text("Driver Records", M, y + 2, 22, INK, "bold");
  y += 10;
  text(`${day(report.range.from)}  to  ${day(report.range.to)}   ·   ${ranked.length} drivers ranked   ·   ${MIN_DAYS_DRIVEN}+ days driven to be ranked`, M, y, 9, MUTED);
  y += 7;
  if (report.note) {
    const lines = doc.setFontSize(8).splitTextToSize(report.note, W - 8) as string[];
    const h = lines.length * 3.6 + 4;
    doc.setFillColor(SOFT).roundedRect(M, y, W, h, 1.5, 1.5, "F");
    doc.setFont("helvetica", "normal").setTextColor(MUTED).text(lines, M + 4, y + 4.6);
    y += h + 6;
  }

  // KPI cards
  const gap = 4, cw = (W - gap * (report.kpis.length - 1)) / report.kpis.length, ch = 24;
  report.kpis.forEach((k, i) => {
    const x = M + i * (cw + gap);
    doc.setDrawColor(LINE).setLineWidth(0.3).roundedRect(x, y, cw, ch, 2, 2, "S");
    text(k.title, x + 4, y + 5.5, 8.5, MUTED);
    text(String(k.value), x + 4, y + 13.5, 20, INK, "bold");
    text(fit(k.note, cw - 8, 7), x + 4, y + 20, 7, MUTED);
  });
  y += ch + 10;

  if (ranked.length) {
    // Score breakdown: rows tighten to keep the chart on one page; a fleet too big for that spills over.
    const head = 17;
    ensure(head + ranked.length * MIN_ROW);
    const rowH = Math.max(MIN_ROW, Math.min(ROW, (BOTTOM - y - head) / ranked.length));
    sectionTitle("Score breakdown", "Points earned per component out of 100. Longer bars are better.");
    legend(COMPONENTS.map((c) => ({ label: `${c.label} (${c.weight})`, color: COMPONENT_COLORS[c.key] })), M);
    for (const s of ranked) {
      ensure(rowH);
      bars(M, W, [{ name: s.name, segments: COMPONENTS.map((c) => ({ value: s.points![c.key], color: COMPONENT_COLORS[c.key] })), label: String(s.score) }], 100, rowH);
    }
    y += 6;

    // Wear and revenue, side by side
    const half = (W - 8) / 2;
    ensure(18 + ranked.length * ROW);
    const top = y;
    sectionTitle("Wear per 30 days driven");
    legend(WEAR, M);
    const wearMax = Math.max(...ranked.map((s) => WEAR.reduce((a, w) => a + w.value(s), 0)));
    bars(M, half, ranked.map((s) => ({
      name: s.name,
      segments: WEAR.map((w) => ({ value: w.value(s), color: w.color })),
      label: WEAR.reduce((a, w) => a + w.value(s), 0).toFixed(1),
    })), wearMax);
    const leftEnd = y;
    y = top;
    const rx = M + half + 8;
    text("Revenue per day driven", rx, y, 12, INK, "bold");
    y += 13;
    const byRevenue = [...ranked].sort((a, b) => b.revenuePerDay - a.revenuePerDay);
    bars(rx, half, byRevenue.map((s) => ({
      name: s.name,
      segments: [{ value: s.revenuePerDay, color: COMPONENT_COLORS.revenue }],
      label: aoa(s.revenuePerDay),
    })), byRevenue[0].revenuePerDay * 1.08);
    y = Math.max(y, leftEnd) + 6;

    // Fewest points
    const lowest = [...ranked].sort((a, b) => a.score! - b.score!).slice(0, 5);
    ensure(12 + lowest.length * 11);
    sectionTitle("Fewest points: where they lose them", "Points lost per component, out of its weight. Maintenance counts against the driver it was logged on.");
    for (const s of lowest) {
      doc.setDrawColor(LINE).setLineWidth(0.2).line(M, y - 2.5, M + W, y - 2.5);
      text(String(s.score), M, y + 3.5, 16, INK, "bold");
      text(s.name, M + 14, y + 1.5, 9, INK, "bold");
      text(`${s.maintenanceEvents} maintenance logged  ·  ${aoa(s.maintenanceCost)}  ·  ${s.daysDriven} days`, M + 14, y + 6, 7.5, MUTED);
      let cx = M + 110;
      for (const c of pointsLost(s)) {
        const label = `${c.label} -${c.lost}/${c.weight}`;
        doc.setFontSize(7);
        const cwid = doc.getTextWidth(label) + 8;
        if (cx + cwid > M + W) break;
        doc.setDrawColor(LINE).roundedRect(cx, y + 1, cwid, 5, 2.5, 2.5, "S");
        doc.setFillColor(COMPONENT_COLORS[c.key]).circle(cx + 3, y + 3.5, 0.9, "F");
        text(label, cx + 5, y + 3.5, 7, INK);
        cx += cwid + 2;
      }
      y += 11;
    }
    y += 4;
  }

  // All drivers
  ensure(30);
  sectionTitle("All drivers");
  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M, top: TOP, bottom: PAGE.h - BOTTOM },
    head: [["#", "Driver", "Tier", "Score", "Days driven", "Revenue / day", "Tires", "Clutch", "Brakes", "Spare parts", "Maint. cost", "Damages"]],
    body: report.scores.map((s, i) => [
      s.score === null ? "-" : String(i + 1),
      s.name,
      TIER[s.tier].label,
      s.score === null ? "-" : String(s.score),
      s.estimatedDays ? `${s.daysDriven} (${s.estimatedDays} est.)` : String(s.daysDriven),
      aoa(s.revenuePerDay),
      String(s.tires),
      String(s.clutches),
      String(s.brakes),
      String(s.wearParts),
      aoa(s.maintenanceCost),
      s.damageCount ? `${s.damageCount} · ${aoa(s.damageCost)}` : "0",
    ]),
    theme: "plain",
    styles: { font: "helvetica", fontSize: 7.5, textColor: INK, cellPadding: { top: 2, bottom: 2, left: 2, right: 2 }, lineColor: LINE },
    headStyles: { fillColor: SOFT, textColor: MUTED, fontStyle: "bold", fontSize: 7 },
    bodyStyles: { lineWidth: { bottom: 0.2 } },
    columnStyles: Object.fromEntries([3, 4, 5, 6, 7, 8, 9, 10, 11].map((c) => [c, { halign: "right" as const }])),
    didParseCell: ({ section, column, row, cell }) => {
      if (section === "head" && column.index >= 3) cell.styles.halign = "right";
      if (section !== "body") return;
      if (column.index === 1 || column.index === 3) cell.styles.fontStyle = "bold";
      if (column.index === 0) cell.styles.textColor = MUTED;
      if (column.index === 2) cell.styles.textColor = TIER[report.scores[row.index].tier].text;
    },
    willDrawCell: ({ section, column, row, cell, doc: d }) => {
      if (section !== "body" || column.index !== 2) return;
      const tier = TIER[report.scores[row.index].tier];
      d.setFontSize(7);
      const w = d.getTextWidth(tier.label) + 4;
      if (tier.fill === "#ffffff") d.setDrawColor(LINE).setLineDashPattern([0.6, 0.6], 0).roundedRect(cell.x + 1, cell.y + 1.3, w, cell.height - 2.6, 1.2, 1.2, "S").setLineDashPattern([], 0);
      else d.setFillColor(tier.fill).roundedRect(cell.x + 1, cell.y + 1.3, w, cell.height - 2.6, 1.2, 1.2, "F");
      cell.styles.cellPadding = { top: 2, bottom: 2, left: 3, right: 2 };
    },
  });

  drawFrame(doc, report, logo);
  doc.save(`Driver-Records_${report.range.from}_${report.range.to}.pdf`);
}

/** Header (logo, report name) and footer (company, generated date, page x of y) on every page. */
function drawFrame(doc: jsPDF, report: DriverReport, logo: { data: string; ratio: number } | null) {
  const pages = doc.getNumberOfPages();
  const generated = format(new Date(), "d MMM yyyy, HH:mm");
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    if (logo) doc.addImage(logo.data, "PNG", M, 8, 8 * logo.ratio, 8);
    else doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(INK).text(report.company.name, M, 12, { baseline: "middle" });
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(MUTED)
      .text(`DRIVER RECORDS   ·   ${day(report.range.from)} to ${day(report.range.to)}`, PAGE.w - M, 12, { align: "right", baseline: "middle" });
    doc.setDrawColor(LINE).setLineWidth(0.3).line(M, 19, PAGE.w - M, 19);
    doc.line(M, PAGE.h - 11, PAGE.w - M, PAGE.h - 11);
    doc.setFontSize(7);
    doc.text(report.company.name, M, PAGE.h - 7, { baseline: "middle" });
    doc.text(`Generated ${generated}`, PAGE.w / 2, PAGE.h - 7, { align: "center", baseline: "middle" });
    doc.text(`Page ${p} of ${pages}`, PAGE.w - M, PAGE.h - 7, { align: "right", baseline: "middle" });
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
