import { AlignmentType, BorderStyle, Document, Footer, HeadingLevel, Packer, PageNumber, Paragraph, Table, TableCell, TableRow, TextRun, WidthType, type ParagraphChild } from "docx";
import { KNU_LETTERHEAD, type ProposalDoc } from "./proposal-doc";

/** The same proposal as a Word file: the same ProposalDoc, the same order. Server only. */
const ACCENT = "1F3A5F";
const FONT = "Arial";
const rule = { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" };
const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const p = (children: string | ParagraphChild[], opts: { center?: boolean; after?: number; bullet?: boolean } = {}) =>
  new Paragraph({ alignment: opts.center ? AlignmentType.CENTER : undefined, spacing: { after: opts.after ?? 80 }, ...(opts.bullet ? { bullet: { level: 0 } } : {}), children: typeof children === "string" ? [new TextRun(children)] : children });
const b = (text: string, extra: { size?: number; color?: string } = {}) => new TextRun({ text, bold: true, ...extra });
const h = (text: string) => new Paragraph({ heading: HeadingLevel.HEADING_2, keepNext: true, spacing: { before: 200, after: 80 }, children: [b(text, { color: ACCENT, size: 22 })] });
const titled = (items: { title: string; text: string }[]) => items.map((x) => p([b(x.title), new TextRun(x.text ? `. ${x.text}` : "")]));
const WIDTH = 9936; // letter less 0.8" margins, in twentieths of a point
function table(rows: string[][], widths: number[], boldLast = false): Table {
  const total = widths.reduce((s, x) => s + x, 0);
  const cols = widths.map((w) => Math.round((w / total) * WIDTH));
  return new Table({
    width: { size: WIDTH, type: WidthType.DXA }, columnWidths: cols,
    borders: { top: rule, bottom: rule, left: none, right: none, insideHorizontal: rule, insideVertical: none },
    rows: rows.map((r, i) => new TableRow({ cantSplit: true, children: r.map((t, j) => new TableCell({ width: { size: cols[j], type: WidthType.DXA }, margins: { top: 40, bottom: 40, left: 60, right: 60 }, children: [new Paragraph({ alignment: j === r.length - 1 && j > 0 ? AlignmentType.RIGHT : undefined, children: [new TextRun({ text: t, bold: boldLast && i === rows.length - 1 })] })] })) })),
  });
}

export async function renderBidProposalDocx(d: ProposalDoc): Promise<Buffer> {
  const doc = new Document({
    creator: KNU_LETTERHEAD.company, title: `Bid proposal ${d.number}`,
    styles: { default: { document: { run: { font: FONT, size: 19 } } } },
    sections: [{
      properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 900, bottom: 900, left: 1152, right: 1152 } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ size: 15, color: "64748B", children: [`${KNU_LETTERHEAD.company} · Proposal ${d.number} · Page `, PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES] })] })] }) },
      children: [
        p([b(KNU_LETTERHEAD.company, { size: 34, color: ACCENT })], { center: true, after: 20 }),
        p([b(d.tagline)], { center: true, after: 20 }),
        p([new TextRun({ text: KNU_LETTERHEAD.licenses, size: 16 })], { center: true, after: 0 }),
        p([new TextRun({ text: KNU_LETTERHEAD.address, size: 16 })], { center: true, after: 160 }),
        new Paragraph({ heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [b("BID PROPOSAL", { size: 28, color: "111827" })] }),
        p([b("To: "), ...d.to.map((t, i) => new TextRun({ text: t, break: i ? 1 : 0 }))]),
        p([b(`Proposal ${d.number}`), new TextRun({ text: `${d.date} · ${d.validity}`, break: 1 }), new TextRun({ text: d.trade, break: 1 })]),
        p([b("Project: "), ...d.project.map((t, i) => new TextRun({ text: t, break: i ? 1 : 0 }))], { after: 160 }),
        p(d.greeting), p(d.intro),
        h("Lump sum price"), p([b(d.total, { size: 28 })], { after: 20 }), p(d.totalWords),
        ...(d.introductory ? [h("Introductory discount"), table([["Standard price", d.introductory.standard], ["Introductory discount", d.introductory.discount], ["Price of this proposal", d.introductory.net]], [75, 25], true)] : []),
        ...(d.breakdown.length ? [h("Price breakdown"), table(d.breakdown.map((x) => [x.item, x.amount]), [75, 25], true)] : []),
        h("Scope of work"), ...titled(d.scope),
        h("Included"), ...d.inclusions.map((x) => p(x, { bullet: true, after: 40 })),
        h("Not included"), ...d.exclusions.map((x) => p(x, { bullet: true, after: 40 })),
        ...(d.unitPrices.length ? [h("Unit prices"), table(d.unitPrices.map((u) => [u.item, u.unit, u.price]), [58, 14, 28])] : []),
        ...(d.alternates.length ? [h("Alternates"), ...titled(d.alternates)] : []),
        h("Clarifications"), ...titled(d.clarifications),
        h("Payment schedule"), table(d.payments.map((x) => [x.milestone, x.percent, x.amount]), [66, 12, 22]),
        h("Terms"), p(d.terms), p(d.warranty),
        h("Acceptance"), p("The price, scope and terms above are accepted. KNU is authorized to proceed.", { after: 360 }),
        p("Contractor: ______________________________   Name / title: ____________________   Date: __________", { after: 320 }),
        p("KNU Construction, LLC: ___________________   Name / title: ____________________   Date: __________"),
      ],
    }],
  });
  return Packer.toBuffer(doc);
}
