// Builds Part_C_D_E_report.docx from working_lines_part_c_d_e.txt and figure_part_c_d_e.png.
// The text is taken as written by pof_analysis.py (every number there is checked); this script only lays it out.
// Run after pof_analysis.py:  node make_word_part_c_d_e.js
const fs = require("fs");
const path = require("path");
const {
  Document, Packer, Paragraph, TextRun, ImageRun, HeadingLevel, AlignmentType,
} = require("docx");

const HERE = __dirname;
const text = fs.readFileSync(path.join(HERE, "working_lines_part_c_d_e.txt"), "utf8");
const figure = fs.readFileSync(path.join(HERE, "figure_part_c_d_e.png"));
const FONT = "Arial";

// subscripts: w1, w2, r1, r2, rf, rORP, rMVP, σ1, σ2, σORP, σ²MVP, ρ12 (letters before the base are not allowed,
// so words such as "perform" are untouched)
const SUB = /(?<![A-Za-z])(w|r|σ²?|ρ)(12|1|2|ORP|MVP|f|p)(?![A-VX-Za-vx-z0-9])/g; // a following w is allowed, for 2w1w2
function runs(line, opts = {}) {
  const out = [];
  let last = 0;
  for (const m of line.matchAll(SUB)) {
    if (m.index > last) out.push(new TextRun({ text: line.slice(last, m.index), font: FONT, ...opts }));
    out.push(new TextRun({ text: m[1], font: FONT, ...opts }));
    out.push(new TextRun({ text: m[2], font: FONT, subScript: true, ...opts }));
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push(new TextRun({ text: line.slice(last), font: FONT, ...opts }));
  return out;
}

const PARTS = {
  "PART C": "Part c: Risk-free rate and the optimal risky portfolio (ORP)",
  "PART D": "Part d: Weights of the minimum-variance portfolio (MVP)",
  "PART E": "Part e: Expected return and standard deviation of the MVP, and the efficient frontier",
};
const SUBHEADS = [
  /^Risk-free rate$/, /^Weights of the /, /^Calculation of the expected return/, /^Expected return and standard deviation of/,
];
const EQUATION = /^(\s+=|P = |rf = |w[12] = |E\(r|σ|Inputs from part a)/;
const SKIP = [/^In-text citation:/, /^Word count of the report text/, /^=+$/];

const body = [];
const para = (children, extra = {}) => body.push(new Paragraph({ children, spacing: { after: 120 }, ...extra }));
let inAppendix = false;

for (const raw of text.split("\n")) {
  const line = raw.replace(/\s+$/, "");
  if (!line || SKIP.some((re) => re.test(line))) continue;
  const part = Object.keys(PARTS).find((k) => line.startsWith(k + " - WORKING"));
  if (part) {
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: PARTS[part], font: FONT })] }));
    continue;
  }
  if (line.startsWith("APPENDIX FOR PARTS C TO E")) {
    inAppendix = true;
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true,
      children: [new TextRun({ text: "Appendix: supporting checks for parts c to e", font: FONT })] }));
    continue;
  }
  if (inAppendix && line.startsWith("Reference list entries")) {
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_2,
      children: [new TextRun({ text: "References (add to the group's reference list)", font: FONT })] }));
    continue;
  }
  if (!inAppendix && SUBHEADS.some((re) => re.test(line))) {
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: runs(line) }));
    continue;
  }
  if (line === "Comment:" || line === "Graph:") {
    para([new TextRun({ text: line.slice(0, -1), font: FONT, bold: true })], { keepNext: true, spacing: { before: 120, after: 60 } });
    continue;
  }
  if (inAppendix && /^\s{2}\S/.test(line)) {              // a reference entry: hanging indent
    para(runs(line.trim()), { indent: { left: 567, hanging: 567 } });
    continue;
  }
  if (EQUATION.test(line)) {
    para(runs(line.trim()), { indent: { left: 360 }, spacing: { after: 60 } });
    continue;
  }
  para(runs(line));
  if (line.startsWith("The ORP and the MVP are marked and labelled")) {   // part e graph paragraph: the figure
    body.push(new Paragraph({
      alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 120, after: 60 },
      children: [new ImageRun({ type: "png", data: figure, transformation: { width: 600, height: 406 },
        altText: { title: "Investment opportunity set", name: "Figure X",
          description: "Investment opportunity set of MAR and SO with the efficient frontier, ORP and MVP labelled" } })],
    }));
    para([new TextRun({ text: "Figure X: Investment opportunity set of MAR and SO, with the efficient frontier, the "
      + "optimal risky portfolio (ORP) and the minimum-variance portfolio (MVP). Source: own calculations from "
      + "Yahoo Finance (2026) data.", font: FONT, italics: true, size: 18 })], { alignment: AlignmentType.CENTER });
  }
}

const doc = new Document({
  creator: "FIN2002S group",
  title: "FIN2002S group assignment: parts c, d and e",
  styles: {
    default: { document: { run: { font: FONT, size: 22 } } },
    paragraphStyles: [
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: FONT, size: 28, bold: true }, paragraph: { spacing: { before: 360, after: 160 }, keepNext: true, outlineLevel: 0 } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: FONT, size: 23, bold: true }, paragraph: { spacing: { before: 240, after: 100 }, keepNext: true, outlineLevel: 1 } },
    ],
  },
  sections: [{
    properties: { page: { margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },  // A4, 1 inch margins
    children: [
      new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: "FIN2002S Principles of Finance: group assignment",
        font: FONT, bold: true, size: 32 })] }),
      new Paragraph({ spacing: { after: 240 }, children: [new TextRun({ text: "Parts c, d and e. Stock 1 = Marriott "
        + "International (MAR), stock 2 = The Southern Company (SO).", font: FONT, size: 22, color: "555555" })] }),
      ...body,
    ],
  }],
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(path.join(HERE, "Part_C_D_E_report.docx"), buf);
  console.log("Wrote Part_C_D_E_report.docx");
});
