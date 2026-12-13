// Builds Part_C_D_E_calculations.docx: every calculation step of parts c, d and e, as in the workbook
// (step, result, working with the numbers), plus the opportunity-set table and the figure.
//   python3 calc_to_json.py | node make_word_calculations.js
const fs = require("fs");
const path = require("path");
const {
  Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, ShadingType,
  AlignmentType, HeadingLevel, PageOrientation, BorderStyle,
} = require("docx");

const HERE = __dirname;
const blocks = JSON.parse(fs.readFileSync(0, "utf8"));
const FONT = "Arial";
const PAGE_W = 16838 - 2 * 1080;                       // A4 landscape, 0.75 inch margins: 14678 DXA

// subscripts as in the report: w1, r1, rf, rORP, σ2, σ²MVP, ρ12 ...
const SUB = /(?<![A-Za-z])(w|r|σ²?|ρ)(12|1|2|ORP|MVP|f|p)(?![A-VX-Za-vx-z0-9])/g; // a following w is allowed, for 2w1w2
function runs(text, opts = {}) {
  const out = [];
  let last = 0;
  for (const m of String(text).matchAll(SUB)) {
    if (m.index > last) out.push(new TextRun({ text: text.slice(last, m.index), font: FONT, ...opts }));
    out.push(new TextRun({ text: m[1], font: FONT, ...opts }));
    out.push(new TextRun({ text: m[2], font: FONT, subScript: true, ...opts }));
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(new TextRun({ text: text.slice(last), font: FONT, ...opts }));
  return out;
}

const border = { style: BorderStyle.SINGLE, size: 4, color: "B7C3D0" };
const borders = { top: border, bottom: border, left: border, right: border };
function cell(text, width, { head = false, key = false, align = AlignmentType.LEFT, pad = 40, keep = false } = {}) {
  return new TableCell({
    width: { size: width, type: WidthType.DXA }, borders,
    shading: head ? { fill: "D9E1F2", type: ShadingType.CLEAR, color: "auto" }
      : key ? { fill: "FFF2CC", type: ShadingType.CLEAR, color: "auto" } : undefined,
    margins: { top: pad, bottom: pad, left: 80, right: 80 },
    children: [new Paragraph({ alignment: align, keepNext: keep, children: runs(text, { size: 19, bold: head || key }) })],
  });
}
function table(head, rows, widths, opts = {}) {
  const n = rows.length;
  return new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: widths,
    rows: [
      new TableRow({ tableHeader: true, children: head.map((h, j) => cell(h, widths[j], { head: true, align: AlignmentType.CENTER, pad: opts.pad, keep: true })) }),
      ...rows.map((r, i) => new TableRow({ cantSplit: true, children: r.cells.map((t, j) => cell(t, widths[j],
        { key: r.key || (opts.boldLast && i >= n - opts.boldLast), align: (opts.align || [])[j] || AlignmentType.LEFT,
          pad: opts.pad, keep: !!opts.together && i < n - 1 })) })),
    ],
  });
}

const body = [
  new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: "FIN2002S Principles of Finance: parts c, d and e, calculation process", font: FONT, bold: true, size: 32 })] }),
  new Paragraph({ spacing: { after: 80 }, children: runs("Stock 1 = Marriott International (MAR), stock 2 = The Southern Company (SO). Inputs: the annualised results of part a (group table, 61 month-end prices from 30 Nov 2021 to 30 Nov 2026). rf = 4.249%: 13-week US Treasury bill, 30 Nov 2026 (Yahoo Finance ^IRX 4.147%, converted to a yield).", { size: 20, color: "444444" }) }),
  new Paragraph({ spacing: { after: 200 }, children: runs("Every result comes from the live formulas in Part_C_D_E_ORP_MVP.xlsx. The 'Working' column writes each step out with the numbers, so it can be checked by hand; highlighted rows are the key results.", { size: 20, color: "444444" }) }),
];
const W3 = [4300, 1900, PAGE_W - 4300 - 1900];
for (const b of blocks) {
  if (b.type === "heading") {
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: runs(b.text) }));
  } else if (b.type === "formula") {
    body.push(new Paragraph({ spacing: { before: 80, after: 100 }, keepNext: true, children: runs(b.text, { bold: true, size: 20 }) }));
  } else if (b.type === "note") {
    body.push(new Paragraph({ spacing: { before: 100, after: 100 }, keepNext: true, children: runs(b.text, { italics: true, size: 19, color: "444444" }) }));
  } else if (b.type === "steps" && b.rows.length) {
    body.push(table(["Step", "Result", "Working with the numbers"],
      b.rows.map((r) => ({ cells: [r.step, r.value, r.work], key: r.key })), W3,
      { align: [AlignmentType.LEFT, AlignmentType.RIGHT, AlignmentType.LEFT] }));
  } else if (b.type === "grid") {
    const k = b.head.length;
    const widths = k === 8 ? [1100, 1300, 1300, 1400, 1400, 2100, 3678, 2400]
      : k === 4 ? [7478, 2400, 2400, 2400] : [5078, 2400, 2400, 2400, 2400];
    body.push(table(b.head, b.rows.map((r) => ({ cells: r })), widths,
      { boldLast: b.bold_last, pad: 25, together: b.rows.length <= 6, align: b.head.map((_, j) => (j === 0 && k !== 8) || (k === 8 && j >= 6) ? AlignmentType.LEFT : AlignmentType.CENTER) }));
    body.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
  } else if (b.type === "figure") {
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: runs("Graph: investment opportunity set with the efficient frontier, ORP and MVP") }));
    body.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ type: "png",
      data: fs.readFileSync(path.join(HERE, "figure_part_c_d_e.png")), transformation: { width: 830, height: 561 },
      altText: { title: "Investment opportunity set", name: "Figure", description: "Investment opportunity set of MAR and SO with the efficient frontier, ORP and MVP" } })] }));
  }
}

const doc = new Document({
  creator: "FIN2002S group", title: "Parts c, d and e: calculation process",
  styles: {
    default: { document: { run: { font: FONT, size: 20 } } },
    paragraphStyles: [{ id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true,
      run: { font: FONT, size: 24, bold: true, color: "1F3864" }, paragraph: { spacing: { before: 280, after: 120 }, keepNext: true, outlineLevel: 0 } }],
  },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838, orientation: PageOrientation.LANDSCAPE },
      margin: { top: 1080, bottom: 1080, left: 1080, right: 1080 } } },
    children: body,
  }],
});
Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(path.join(HERE, "Part_C_D_E_calculations.docx"), buf);
  console.log("Wrote Part_C_D_E_calculations.docx");
});
